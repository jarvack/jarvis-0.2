// Voice helper for Jarvis on Windows and Linux: the twin of voice/main.swift, with the same JSON lines in and out.
// Watches the talk chord (GetAsyncKeyState on Windows, the X server on Linux X11 sessions; neither needs a
// permission), records the default microphone and
// transcribes on this PC with NVIDIA Parakeet TDT 0.6B v3 (int8 ONNX via parakeet-rs). Parakeet isn't a
// streaming model, so live text comes from re-reading the take about once a second.
// Hold the chord = push-to-talk (release sends). Quick tap = hands-free (ends on a pause or another tap).
// While the chord is held, moving the cursor round something circles it (ink.rs); the circled area goes out with
// what was said, as on macOS (Windows only). On Wayland no app can watch the keyboard, so there {"cmd":"toggle"}
// (sent for `roamies --talk`, which people bind to a key) starts a take, and sends it when it comes again or on a
// pause. With the wake word on, the mic stays open between takes and each thing said is read once, on this PC, for
// "Hey Jarvis" (wake.rs); hearing it starts a hands-free take. Exits when stdin closes.
//
// roamies-voice --model <dir> [--chord control,option]   normal use (Jarvis starts it)
// roamies-voice … --ort <library>                          ONNX Runtime to load (default: the one beside this helper,
//                                                         or ORT_DYLIB_PATH; fetch-onnxruntime.sh puts it in place)
// roamies-voice --test-ort                                loads ONNX Runtime and runs a tiny model: {"type":"ort",…}
// roamies-voice --perms                                   prints {"type":"perms","mic":…}
// roamies-voice --devices                                 prints {"type":"devices",…}: every mic, the default, formats
// roamies-voice --model <dir> --transcribe <wav>          dev: transcribe a file and exit
// roamies-voice --model <dir> --test-audio <wav>          dev: a file stands in for the mic ({"cmd":"listen"} starts)
// roamies-voice --model <dir> --test-audio <wav> --wake   dev: the same with the wake word on, so "Hey Jarvis" starts
//                                                         a take (tests/wake_e2e.rs runs it on a spoken recording)

mod audio;
mod barge;
mod boost;
mod ink;
mod keys;
mod onnx;
mod wake;
mod whois;

use audio::{MicError, Sink, Source};
use parakeet_rs::{ExecutionConfig, ParakeetTDT, Transcriber};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

pub const RATE: u32 = 16_000;

pub fn emit(v: Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{v}");
    let _ = out.flush();
}

pub fn log(s: &str) {
    eprintln!("[voice] {s}");
}

/// The error the app shows when the microphone can't be used; `reason` picks what the Jarvis says.
fn mic_error(e: &MicError) -> Value {
    json!({ "type": "error", "code": "no_input", "reason": e.reason, "message": e.detail })
}

pub enum Ev {
    Cmd(Value),
    StdinClosed,
    Level(f64),
    AudioFailed(MicError),
    Text { take: u64, text: String, last: bool, wake: bool },
    EngineFailed(String),
}

// ---------- transcription (its own thread: loading and reading never stall the hotkey loop) ----------

struct Job {
    take: u64,
    audio: Vec<f32>,
    last: bool,
    /// A read of something said while listening for the wake phrase.
    wake: bool,
    /// A recording from elsewhere (the phone): its words go straight back under this name, and no take is touched.
    ask: Option<String>,
}

fn model_present(dir: &Path) -> bool {
    dir.join("vocab.txt").is_file() && dir.join("encoder-model.int8.onnx").is_file() && dir.join("decoder_joint-model.int8.onnx").is_file()
}

fn load_model(dir: &Path) -> Result<ParakeetTDT, String> {
    // Half the cores: quick enough to read a minute of speech in a second or two, without starving the PC.
    let threads = thread::available_parallelism().map(|n| n.get() / 2).unwrap_or(2).clamp(1, 8);
    let t0 = Instant::now();
    let env = onnx::environment()?;
    let config = ExecutionConfig::new().with_environment(env).with_intra_threads(threads);
    let mut asr = ParakeetTDT::from_pretrained(dir, Some(config)).map_err(|e| e.to_string())?;
    // One short warm-up run, so the first real request doesn't pay for ONNX Runtime's setup.
    let _ = asr.transcribe_samples(vec![0.0; RATE as usize / 2], RATE, 1, None);
    log(&format!("model ready in {:.1}s ({threads} threads)", t0.elapsed().as_secs_f64()));
    Ok(asr)
}

fn transcribe(asr: &mut ParakeetTDT, audio: Vec<f32>) -> String {
    if audio.len() < RATE as usize / 5 {
        return String::new();
    }
    match asr.transcribe_samples(audio, RATE, 1, None) {
        Ok(r) => r.text.split_whitespace().collect::<Vec<_>>().join(" "),
        Err(e) => {
            log(&format!("transcribe: {e}"));
            String::new()
        }
    }
}

fn spawn_engine(dir: PathBuf, tx: Sender<Ev>, who: Arc<Mutex<whois::WhoIs>>) -> (Sender<Job>, thread::JoinHandle<()>) {
    let (jtx, jrx) = mpsc::channel::<Job>();
    let handle = thread::spawn(move || {
        let mut asr = match load_model(&dir) {
            Ok(a) => a,
            Err(e) => {
                log(&format!("model failed to load: {e}"));
                let _ = tx.send(Ev::EngineFailed(e));
                return;
            }
        };
        while let Ok(first) = jrx.recv() {
            // Only the newest live read matters; a closing read always runs.
            let mut jobs = vec![first];
            jobs.extend(jrx.try_iter());
            let (asked, mut jobs): (Vec<Job>, Vec<Job>) = jobs.into_iter().partition(|j| j.ask.is_some());
            let answer = |asr: &mut ParakeetTDT, l: Vec<Job>| {
                for j in l {
                    let text = transcribe(asr, j.audio);
                    emit(json!({ "type": "read", "id": j.ask, "text": text }));
                }
            };
            if jobs.is_empty() {
                answer(&mut asr, asked);
                continue;
            }
            let job = match jobs.iter().rposition(|j| j.last) {
                Some(i) => jobs.swap_remove(i),
                None => jobs.pop().expect("at least one job"),
            };
            if job.last {
                let mut w = who.lock().unwrap();
                if w.wanted() {
                    w.look(job.take, &job.audio);
                }
            }
            let text = transcribe(&mut asr, job.audio);
            if tx.send(Ev::Text { take: job.take, text, last: job.last, wake: job.wake }).is_err() {
                return;
            }
            // The room's own talk first, then the phone's.
            answer(&mut asr, asked);
        }
    });
    (jtx, handle)
}

// ---------- the talk session (port of the Voice class in voice/main.swift) ----------

#[derive(Clone, Copy, PartialEq, Debug)]
enum Phase {
    Idle,
    // Listening quietly for the wake phrase (nothing shown); hearing it turns into a hands-free take.
    Wake,
    Armed,
    Holding,
    HandsFree,
    Finishing,
}

const TAP_LIMIT: f64 = 0.25;
// A release must last this long to count, so one glitchy frame of key state can't end a session.
const RELEASE_DEBOUNCE: f64 = 0.09;
// How long a quiet stretch ends a hands-free take. The panel's "Wait after I speak" setting changes it ({"cmd":"pause_ends"}).
const DEFAULT_PAUSE_ENDS: f64 = 1.5;
const MIN_PAUSE_ENDS: f64 = 0.3;
// With "answer sooner" on, a sentence that sounds finished waits only this long (never longer than the setting).
const SOON_ENDS: f64 = 0.8;
/// After "stop": how long more words still make it the start of something.
const HUSH_GRACE: f64 = 1.1;
// This much quiet after a voice, and what was said is read at once instead of at the next turn: the words are then in
// before the pause is over.
const LULL: f64 = 0.25;
const MAX_PAUSE_ENDS: f64 = 30.0;
const MAX_SESSION: f64 = 60.0;
// Keep the mic open a moment after release so a word said while letting go isn't clipped.
const TAIL: f64 = 0.3;
const FINAL_TIMEOUT: f64 = 30.0;
const READ_EVERY: f64 = 0.8;
// Parakeet makes up words ("Thank you.") from silence, so a take is only read once the mic heard a voice:
// about -49 dBFS, above room noise and below quiet speech.
const SPEECH_LEVEL: f64 = 0.15;
// A take the app opened itself (auto-listen) counts as speech only once a voice stays up this long without a break: a
// click, tap or bump is shorter, and Parakeet heard those as "Yeah", which was answered and listened after again (#131).
const VOICE_ONSET: f64 = 0.15;
// Hands-free, a take also ends once this much more sound came in without new words: steady noise or a voice in the
// background can keep the level up, but it doesn't keep adding to what was said (#64).
const STALE_ENDS: f64 = 4.0;
// Wake listening keeps this much sound while nobody talks, and starts what's said this far before the voice was heard.
const WAKE_KEEP: f64 = 0.5;
const WAKE_PREROLL: f64 = 0.3;
// Something said is read once for the phrase: at its first pause, or this long after it started (the phrase has to
// come first, so a longer read wouldn't find it anyway).
const WAKE_PAUSE: f64 = 0.7;
const WAKE_LONGEST: f64 = 2.5;
const WAKE_COOLDOWN: f64 = 2.0;

/// The room's steady noise on the level scale, so background noise (a fan, a TV, a busy room) doesn't count as talking
/// and keep a hands-free take open (#64). It starts at the take's first reading, falls almost at once to a quieter
/// level and rises slowly to a louder one: speech dips between words, so it barely moves the floor, while noise that
/// stays up soon becomes it.
#[derive(Default)]
struct NoiseFloor {
    level: f64,
    at: Option<f64>,
    /// The sensitivity setting: the bars below are multiplied by it (boost.rs bar). None: as they are.
    bar: Option<f64>,
}

impl NoiseFloor {
    const FALL: f64 = 0.05;
    const RISE: f64 = 4.0;
    // A voice is at least this far above the floor (0.25 is 10 dB) and above the old fixed bar.
    const ABOVE: f64 = 0.25;
    const VOICE: f64 = 0.2;

    /// Takes the next level reading; true when it's loud enough over the room to be someone talking.
    fn is_voice(&mut self, v: f64, now: f64) -> bool {
        let bar = self.bar.unwrap_or(1.0);
        let Some(at) = self.at.replace(now) else {
            self.level = v;
            return v > Self::VOICE * bar;
        };
        let dt = (now - at).clamp(0.0, 1.0);
        let voice = v > (Self::VOICE * bar).max(self.level + Self::ABOVE * bar);
        let tau = if v < self.level { Self::FALL } else { Self::RISE };
        self.level += (v - self.level) * (dt / tau).min(1.0);
        voice
    }
}

/// What was said, ignoring case and punctuation: a re-read that only moves a comma isn't new words.
/// Whether a sentence could end here. The recogniser puts a full stop after nearly everything, so it's the last word that
/// tells: "turn on the" goes on, and so does anything left on a comma.
fn sounds_finished(text: &str) -> bool {
    const MORE: [&str; 62] = [
        "a", "an", "the", "and", "or", "but", "so", "because", "cause", "if", "when", "while", "that", "than", "then", "to", "for", "of", "with", "from", "in", "at", "by", "about", "into", "as", "like", "my", "your", "his", "her", "their", "our", "its", "this", "is", "are", "was", "were", "am", "be",
        "um", "uh", "uhm", "hmm", "er", "well", "also", "plus", "maybe", "i", "we", "they", "he", "she", "im", "can", "could", "would", "should", "will", "called",
    ];
    let t = text.trim_end();
    if t.is_empty() || t.ends_with([',', ':', ';', '-', '…']) || t.ends_with("..") {
        return false;
    }
    let all = words(t);
    all.split_whitespace().last().is_some_and(|w| !MORE.contains(&w.replace('\'', "").as_str()))
}

fn words(text: &str) -> String {
    text.chars().filter(|c| c.is_alphanumeric() || c.is_whitespace()).flat_map(char::to_lowercase).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

struct Voice {
    phase: Phase,
    chord: u8,
    chord_at: f64,
    listen_at: f64,
    /// How long a hands-free take waits for words before giving up (auto-listen's setting; 8 s otherwise).
    nothing_wait: f64,
    /// How long a quiet stretch ends a hands-free take (the "Wait after I speak" setting).
    pause_ends: f64,
    /// Ends a take sooner when the words sound finished.
    soon: bool,
    /// The sensitivity setting, as what the loudness bars are multiplied by.
    bar: f64,
    /// The panel shows the mic's level: it stays open for it, even with the wake word off.
    meter: bool,
    meter_at: f64,
    /// Jarvis is speaking and may be talked over (barge.rs): how many words it takes, and what he's saying.
    barge: Option<usize>,
    said: String,
    barge_read_at: f64,
    /// They only said "stop": he's quiet already, and for this long more, words after it still count ("stop, what about…").
    hush_until: Option<f64>,
    /// This take began by talking over him, so his own words are taken off the front of it.
    over: bool,
    heard_at: f64,
    voice_at: f64,
    floor: NoiseFloor,
    level_at: f64,
    released_at: Option<f64>,
    blocked: bool,
    prev_chord: bool,
    report_empty: bool,
    spoke: bool,
    /// Opened by the app, not by a key (auto-listen): only a sustained voice starts reading (VOICE_ONSET).
    needs_voice: bool,
    /// How long the voice has been up without a break, and when the last level reading came in.
    voice_run: f64,
    last_level: f64,
    best: String,
    // Each session gets a new take number; results for older takes are ignored.
    take: u64,
    buf: Arc<Mutex<Vec<f32>>>,
    source: Option<Source>,
    engine: Option<Sender<Job>>,
    engine_error: Option<String>,
    reading: bool,
    read_at: f64,
    read_len: usize,
    // How much of the take had come in when its words last changed.
    heard_len: usize,
    tail_until: Option<f64>,
    final_until: Option<f64>,
    test_audio: Option<PathBuf>,
    ink: ink::Ink,
    // Wake word: on in settings; held off while Jarvis answers and speaks; resting just after a take.
    wake_on: bool,
    wake_hold: bool,
    wake: wake::WakeWord,
    wake_cooldown_until: f64,
    wake_retry_at: f64,
    wake_started_at: f64,
    wake_check_at: Option<f64>,
    wake_drops: usize,
    // What's being said while listening for the phrase: where it starts in the buffer, when, whether it was read.
    utter: Option<usize>,
    utter_at: f64,
    utter_read: bool,
    wake_reading: bool,
    // This take was started by the phrase, which took this many words: they aren't part of what was said.
    woke: bool,
    wake_words: usize,
    /// Whose voice it is (whois.rs), and whether this take is a sample for learning it.
    who: Arc<Mutex<whois::WhoIs>>,
    learning: bool,
    /// Started without a key, so it may be anyone.
    open: bool,
    tx: Sender<Ev>,
    t0: Instant,
}

impl Voice {
    fn new(engine: Option<Sender<Job>>, test_audio: Option<PathBuf>, tx: Sender<Ev>) -> Voice {
        Voice {
            phase: Phase::Idle,
            chord: keys::mask(&["control".into(), "option".into()]).expect("default chord"),
            chord_at: 0.0,
            listen_at: 0.0,
            nothing_wait: 8.0,
            pause_ends: DEFAULT_PAUSE_ENDS,
            soon: true,
            bar: 1.0,
            meter: false,
            meter_at: 0.0,
            barge: None,
            said: String::new(),
            barge_read_at: 0.0,
            hush_until: None,
            over: false,
            heard_at: 0.0,
            voice_at: 0.0,
            floor: NoiseFloor::default(),
            level_at: 0.0,
            released_at: None,
            blocked: false,
            prev_chord: false,
            report_empty: false,
            spoke: false,
            needs_voice: false,
            voice_run: 0.0,
            last_level: 0.0,
            best: String::new(),
            take: 0,
            buf: Arc::new(Mutex::new(Vec::new())),
            source: None,
            engine,
            engine_error: None,
            reading: false,
            read_at: 0.0,
            read_len: 0,
            heard_len: 0,
            tail_until: None,
            final_until: None,
            test_audio,
            ink: ink::Ink::default(),
            wake_on: false,
            wake_hold: false,
            wake: wake::WakeWord::default(),
            wake_cooldown_until: 0.0,
            wake_retry_at: 0.0,
            wake_started_at: 0.0,
            wake_check_at: None,
            wake_drops: 0,
            utter: None,
            utter_at: 0.0,
            utter_read: false,
            wake_reading: false,
            woke: false,
            wake_words: 0,
            who: Arc::default(),
            learning: false,
            open: false,
            tx,
            t0: Instant::now(),
        }
    }

    fn now(&self) -> f64 {
        self.t0.elapsed().as_secs_f64()
    }

    fn set_chord(&mut self, names: &[String]) {
        let Some(m) = keys::mask(names) else { return log(&format!("ignored chord {names:?}")) };
        if self.phase == Phase::Wake {
            self.stop_wake();
        } else if self.phase != Phase::Idle {
            self.cancel();
        }
        self.chord = m;
        self.blocked = true;
        log(&format!("talk chord: {}", names.join("+")));
    }

    fn tick(&mut self) {
        let now = self.now();
        self.tick_keys(now, keys::held());
        self.ink.set_armed(matches!(self.phase, Phase::Armed | Phase::Holding), now);
        self.ink.follow(now);
        match self.phase {
            Phase::Holding | Phase::HandsFree => self.maybe_read(now),
            Phase::Wake => self.tick_wake(now),
            Phase::Finishing => {
                if self.tail_until.is_some_and(|t| now >= t) {
                    self.tail_until = None;
                    self.close_take(now);
                } else if self.final_until.is_some_and(|t| now >= t) {
                    log("final read timed out");
                    self.finalize();
                }
            }
            _ => {}
        }
    }

    fn tick_keys(&mut self, now: f64, f: keys::Held) {
        let held = f.mods & self.chord;
        let down = held == self.chord; // once talking, a stray extra modifier doesn't count as letting go
        let extra = f.mods & !self.chord != 0 || f.altgr;
        let chord = down && !extra;
        let prev = self.prev_chord;
        self.prev_chord = chord;
        if held == 0 {
            self.blocked = false;
        }
        let released = if down {
            self.released_at = None;
            false
        } else {
            let at = *self.released_at.get_or_insert(now);
            now - at >= RELEASE_DEBOUNCE
        };

        match self.phase {
            Phase::Idle => {
                if chord && !prev && !self.blocked {
                    self.arm(now);
                } else if self.wake_allowed(now) {
                    self.start_wake(now);
                }
            }
            Phase::Wake => {
                if chord && !prev && !self.blocked {
                    self.stop_wake();
                    self.arm(now);
                } else if !self.wants_mic() {
                    self.stop_wake();
                }
            }
            Phase::Armed => {
                // Only the first moment decides shortcut vs. talk: the chord plus a key or another modifier is a shortcut.
                if down && (extra || keys::other_key_down()) {
                    log("not a talk: the chord was part of a shortcut");
                    self.cancel();
                    self.blocked = true;
                } else if released {
                    self.phase = Phase::HandsFree;
                    self.show_listening("handsfree", now);
                } else if down && now - self.chord_at >= TAP_LIMIT {
                    self.phase = Phase::Holding;
                    self.show_listening("hold", now);
                }
            }
            Phase::Holding => {
                if released {
                    self.end("released", now);
                    self.finish();
                } else if now - self.listen_at > MAX_SESSION {
                    self.end("max length", now);
                    self.finish();
                }
            }
            Phase::HandsFree => {
                // Pressing again switches to push-to-talk; letting go then sends.
                if chord && !prev && !self.blocked {
                    self.phase = Phase::Holding;
                    self.released_at = None;
                    return;
                }
                // Words read after the voice stopped are all there is, so the pause counts from the voice itself, not from
                // when the reading came back.
                let settled = self.settled();
                let quiet = now - if settled { self.voice_at } else { self.heard_at.max(self.voice_at) };
                let wait = if settled && self.soon && sounds_finished(&self.best) { self.pause_ends.min(SOON_ENDS) } else { self.pause_ends };
                let stale = self.read_len.saturating_sub(self.heard_len) as f64 / RATE as f64;
                if !self.best.is_empty() && quiet > wait {
                    self.end("pause", now);
                    // Nothing was said since the last reading: a second one of the same sound would only add to the wait.
                    // Teaching the voice and checking whose it is need that reading, so they keep it.
                    let done = settled && !self.open && !self.learning;
                    self.finish();
                    if done {
                        self.finalize();
                    } else if self.tail_until.is_some() {
                        self.tail_until = Some(now); // already quiet: no last word to wait for
                    }
                } else if !self.best.is_empty() && stale > STALE_ENDS {
                    self.end("no new words", now);
                    self.finish();
                } else if self.best.is_empty() && !self.reading && now - self.listen_at > self.nothing_wait && now - self.voice_at > self.pause_ends {
                    self.end("nothing heard", now);
                    self.cancel();
                } else if now - self.listen_at > MAX_SESSION {
                    self.end("max length", now);
                    self.finish();
                }
            }
            Phase::Finishing => {}
        }
    }

    /// The latest reading began after the voice had stopped, and it's back.
    fn settled(&self) -> bool {
        !self.reading && !self.best.is_empty() && self.read_len > 0 && self.read_at >= self.voice_at + LULL * 0.8
    }

    fn end(&self, why: &str, now: f64) {
        log(&format!("session end: {why} after {:.1}s", now - self.listen_at));
    }

    fn arm(&mut self, now: f64) {
        self.phase = Phase::Armed;
        self.nothing_wait = 8.0;
        self.chord_at = now;
        self.best.clear();
        self.spoke = false;
        self.needs_voice = false;
        self.voice_run = 0.0;
        self.last_level = now;
        self.take += 1;
        self.reading = false;
        self.read_len = 0;
        self.heard_len = 0;
        // Start the mic now so the first word isn't lost (a shortcut cancels it a moment later).
        if self.engine.is_some() && keys::mic_allowed() {
            self.start_audio();
        }
    }

    fn show_listening(&mut self, mode: &str, now: f64) {
        self.listen_at = now;
        self.heard_at = now;
        self.voice_at = now;
        self.read_at = now;
        if self.engine.is_none() {
            let code = if self.engine_error.is_some() { "recognition" } else { "model_missing" };
            emit(json!({ "type": "error", "code": code, "message": self.engine_error.clone().unwrap_or_default() }));
            return self.cancel();
        }
        if !keys::mic_allowed() {
            emit(json!({ "type": "error", "code": "permission", "what": "microphone" }));
            return self.cancel();
        }
        if self.source.is_none() {
            self.start_audio();
            if self.phase == Phase::Idle {
                return;
            }
        }
        emit(json!({ "type": "state", "state": "listening", "mode": mode }));
        if !self.best.is_empty() {
            emit(json!({ "type": "partial", "text": self.best }));
        }
    }

    fn open_audio(&mut self) -> Result<(), MicError> {
        self.buf.lock().unwrap().clear();
        self.floor = NoiseFloor { bar: Some(self.bar), ..Default::default() };
        let sink = Sink::new(self.buf.clone(), self.tx.clone());
        let started = match &self.test_audio {
            Some(p) => audio::play_file(p, sink).map_err(|e| MicError::new("failed", e)),
            None => audio::open_mic(sink),
        };
        self.source = Some(started?);
        Ok(())
    }

    fn start_audio(&mut self) {
        if let Err(e) = self.open_audio() {
            log(&format!("audio: {} ({})", e.detail, e.reason));
            emit(mic_error(&e));
            self.cancel();
        }
    }

    fn stop_audio(&mut self) {
        self.source = None;
    }

    // While listening: re-read the whole take now and then, for live text and pause detection.
    fn maybe_read(&mut self, now: f64) {
        let Some(engine) = &self.engine else { return };
        if !self.spoke || self.reading {
            return;
        }
        let lull = now - self.voice_at >= LULL && self.read_at < self.voice_at + LULL * 0.8;
        if !lull && now - self.read_at < READ_EVERY {
            return;
        }
        let audio = self.buf.lock().unwrap().clone();
        if audio.len() < RATE as usize / 2 || (!lull && audio.len() < self.read_len + RATE as usize * 3 / 10) {
            return;
        }
        self.read_at = now;
        self.read_len = audio.len();
        self.reading = engine.send(Job { take: self.take, audio, last: false, wake: false, ask: None }).is_ok();
    }

    fn finish(&mut self) {
        if !matches!(self.phase, Phase::Armed | Phase::Holding | Phase::HandsFree) {
            return;
        }
        let shown = self.phase != Phase::Armed;
        self.report_empty = shown;
        self.phase = Phase::Finishing;
        self.ink.capture(self.now());
        if shown {
            emit(json!({ "type": "state", "state": "processing" }));
        }
        if self.source.is_none() {
            return self.finalize();
        }
        self.tail_until = Some(self.now() + TAIL);
    }

    // Mic off, then one last read of the whole take; its result ends the session.
    fn close_take(&mut self, now: f64) {
        self.stop_audio();
        let audio = std::mem::take(&mut *self.buf.lock().unwrap());
        match &self.engine {
            Some(engine) if self.spoke && engine.send(Job { take: self.take, audio, last: true, wake: false, ask: None }).is_ok() => self.final_until = Some(now + FINAL_TIMEOUT),
            _ => self.finalize(),
        }
    }

    fn on_text(&mut self, take: u64, text: String, last: bool) {
        if take != self.take {
            return;
        }
        if !last {
            self.reading = false;
        }
        let text = if self.over { barge::strip(&text, &self.said) } else { text };
        // A take started by the wake phrase: the phrase itself isn't part of what was said.
        let text = if self.woke && !text.is_empty() { self.wake.match_rest(&text).unwrap_or_else(|| wake::dropping(self.wake_words, &text)) } else { text };
        // A closing read that came back empty keeps whatever the live reads heard.
        if !text.is_empty() && text != self.best {
            if words(&text) != words(&self.best) {
                self.heard_at = self.now();
                if !last {
                    self.heard_len = self.read_len;
                }
            }
            self.best = text;
            if !matches!(self.phase, Phase::Idle | Phase::Armed) {
                emit(json!({ "type": "partial", "text": self.best }));
            }
        }
        if last && self.phase == Phase::Finishing {
            self.finalize();
        }
    }

    fn on_level(&mut self, v: f64) {
        let now = self.now();
        self.level_reading(v, now);
    }

    fn level_reading(&mut self, v: f64, now: f64) {
        let dt = (now - self.last_level).clamp(0.0, 0.1);
        self.last_level = now;
        if self.phase == Phase::Wake && self.floor.at.is_none() {
            log("wake: receiving audio");
        }
        let voice = self.floor.is_voice(v, now);
        self.voice_run = if voice { self.voice_run + dt } else { 0.0 };
        if voice {
            self.voice_at = now;
            if self.phase == Phase::Wake && self.utter.is_none() {
                let len = self.buf.lock().unwrap().len();
                self.utter = Some(len.saturating_sub((WAKE_PREROLL * RATE as f64) as usize));
                self.utter_at = now;
                self.utter_read = false;
            }
        }
        // With the mic boosted the room's own noise can pass the fixed bar, so then it must stand out from the room as well.
        let speech = if self.needs_voice { self.voice_run >= VOICE_ONSET } else { v > SPEECH_LEVEL * self.bar && (voice || boost::get() <= 1.01) };
        if self.meter && now - self.meter_at >= 0.06 {
            self.meter_at = now;
            let two = |x: f64| (x * 100.0).round() / 100.0;
            emit(json!({ "type": "meter", "v": two(v), "floor": two(self.floor.level), "voice": voice }));
        }
        if speech && !matches!(self.phase, Phase::Idle | Phase::Wake) {
            self.spoke = true;
        }
        if !matches!(self.phase, Phase::Holding | Phase::HandsFree) || now - self.level_at < 0.05 {
            return;
        }
        self.level_at = now;
        emit(json!({ "type": "level", "v": (v * 100.0).round() / 100.0 }));
    }

    fn finalize(&mut self) {
        if self.phase != Phase::Finishing {
            return;
        }
        self.stop_audio();
        self.tail_until = None;
        self.final_until = None;
        self.take += 1;
        self.phase = Phase::Idle;
        self.woke = false;
        self.over = false;
        self.wake_cooldown_until = self.now() + WAKE_COOLDOWN;
        let mut text = self.best.trim().to_string();
        let area = self.ink.take();
        let took = self.take - 1;
        if std::mem::take(&mut self.learning) {
            emit(self.who.lock().unwrap().learn(took));
            emit(json!({ "type": "state", "state": "idle", "cancelled": true }));
            self.report_empty = false;
            return;
        }
        // "Stop" is anyone's to say.
        if std::mem::take(&mut self.open) && !text.is_empty() && !matches!(words(&text).as_str(), "stop" | "wait" | "quiet" | "be quiet" | "cancel" | "enough") {
            if let Some((score, bar)) = self.who.lock().unwrap().score(took) {
                log(&format!("whose voice: {score:.2} against {bar:.2}"));
                if score < bar {
                    emit(json!({ "type": "stranger" }));
                    text.clear();
                    self.report_empty = false;
                }
            }
        }
        if !text.is_empty() {
            // What was circled on screen while talking rides along with the words.
            let mut msg = json!({ "type": "final", "text": text });
            if let Some(a) = area {
                msg["area"] = a;
                log("sent what was said, with the circled area");
            }
            emit(msg);
        } else if let Some(f) = area.as_ref().and_then(|a| a["file"].as_str()) {
            // Circled something but said nothing: drop it quietly (no "I didn't hear you").
            let _ = std::fs::remove_file(f);
            log("nothing said, dropped the circled area");
            self.report_empty = false;
        }
        emit(json!({ "type": "state", "state": "idle" }));
        // Listened but got no words: say so instead of closing silently.
        if text.is_empty() && self.report_empty {
            emit(json!({ "type": "error", "code": "nothing_heard", "spoke": self.voice_at > self.listen_at + 0.05 }));
        }
        self.report_empty = false;
    }

    fn cancel(&mut self) {
        self.stop_audio();
        self.buf.lock().unwrap().clear();
        self.tail_until = None;
        self.final_until = None;
        self.take += 1;
        self.reading = false;
        self.phase = Phase::Idle;
        self.report_empty = false;
        let now = self.now();
        self.woke = false;
        self.over = false;
        self.open = false;
        if std::mem::take(&mut self.learning) {
            emit(self.who.lock().unwrap().learn(u64::MAX));
        }
        self.wake_cooldown_until = now + WAKE_COOLDOWN;
        self.ink.clear(now);
        emit(json!({ "type": "state", "state": "idle", "cancelled": true }));
    }

    /// Start listening hands-free without a key press (after an area snap). Ends on a pause or a tap.
    fn listen_now(&mut self, wait: Option<f64>) {
        self.stop_wake();
        if self.phase != Phase::Idle {
            return;
        }
        let now = self.now();
        self.arm(now);
        self.nothing_wait = wait.unwrap_or(8.0).clamp(3.0, 15.0);
        self.phase = Phase::HandsFree;
        self.blocked = true; // the snap shortcut's keys may still be held: don't read them as a tap
        self.show_listening("handsfree", now);
    }

    /// The talk shortcut where the keys can't be watched (`roamies --talk`): the first one starts listening
    /// hands-free, the next one sends what was said (so does a pause).
    fn toggle(&mut self) {
        match self.phase {
            Phase::Idle | Phase::Wake => self.listen_now(None),
            Phase::Armed | Phase::Holding | Phase::HandsFree => {
                let now = self.now();
                self.end("toggled", now);
                self.finish();
            }
            Phase::Finishing => {}
        }
    }

    /// Jarvis saw its show/hide shortcut: that chord press was a shortcut, not a request to talk.
    fn external_cancel(&mut self) {
        if matches!(self.phase, Phase::Armed | Phase::Holding | Phase::HandsFree) {
            self.cancel();
        }
        self.blocked = true;
    }

    // ---------- wake word ----------

    fn set_wake(&mut self, on: bool) {
        if on == self.wake_on {
            return;
        }
        self.wake_on = on;
        if on {
            self.wake_drops = 0;
            self.wake_retry_at = 0.0;
        }
        log(&format!("wake word {}", if on { "on" } else { "off" }));
        if !self.wants_mic() {
            self.stop_wake();
        }
    }

    /// Something wants the mic open between takes: the wake word, being talked over, or the panel's level meter.
    fn wants_mic(&self) -> bool {
        self.meter || self.barge.is_some() || (self.wake_on && !self.wake_hold)
    }

    /// Jarvis started or stopped speaking (None: stopped, or talking over him is off), or said more.
    fn set_barge(&mut self, need: Option<usize>, said: &str) {
        if need.is_none() && self.hush_until.is_some() {
            return; // he's stopped because they said so: tick_barge ends it in a moment
        }
        self.hush_until = None;
        let was = self.barge.is_some();
        self.barge = need;
        if !said.is_empty() {
            self.said = said.to_string();
        }
        if was != need.is_some() && self.phase == Phase::Wake {
            // What was heard until now belongs to the other kind of listening.
            self.utter = None;
            self.utter_read = false;
            self.wake_reading = false;
            self.take += 1;
            self.buf.lock().unwrap().clear();
        }
        if !self.wants_mic() {
            self.stop_wake();
        }
    }

    /// Reads the last few seconds about once a second while someone may be talking over him.
    fn tick_barge(&mut self, now: f64) {
        const KEEP: usize = 6 * RATE as usize;
        const EVERY: f64 = 0.4;
        if self.hush_until.is_some_and(|t| now >= t) && !self.wake_reading {
            self.hush_until = None;
            return self.set_barge(None, "");
        }
        let audio = {
            let mut buf = self.buf.lock().unwrap();
            if buf.len() > KEEP + RATE as usize {
                let cut = buf.len() - KEEP;
                buf.drain(..cut);
            }
            if self.wake_reading || now - self.barge_read_at < EVERY || now - self.voice_at > 1.2 || buf.len() < RATE as usize * 45 / 100 {
                return;
            }
            buf.clone()
        };
        self.barge_read_at = now;
        if let Some(engine) = &self.engine {
            self.wake_reading = engine.send(Job { take: self.take, audio, last: false, wake: true, ask: None }).is_ok();
        }
    }

    /// Words heard while he speaks: enough of someone else's starts a take with what they've said so far.
    fn on_barge_text(&mut self, need: usize, text: &str) {
        if barge::starts(text, &self.said, need).is_none() {
            return;
        }
        let now = self.now();
        if barge::only_stop(&barge::strip(text, &self.said)) {
            // Quiet at once, with no "listening" to follow: there's nothing more to wait for.
            if self.hush_until.is_none() {
                log("told to stop");
                self.hush_until = Some(now + HUSH_GRACE);
                emit(json!({ "type": "hush" }));
            }
            return;
        }
        log("talked over: listening");
        self.hush_until = None;
        self.barge = None;
        self.over = true;
        self.phase = Phase::HandsFree;
        self.nothing_wait = 8.0;
        self.chord_at = now;
        self.take += 1;
        self.spoke = true;
        self.needs_voice = false;
        self.reading = false;
        self.read_len = 0;
        self.heard_len = 0;
        self.utter = None;
        self.best = barge::strip(text, &self.said);
        self.open = true;
        self.show_listening("barge", now);
    }

    fn set_wake_hold(&mut self, on: bool) {
        if self.wake_on && on != self.wake_hold {
            log(if on { "wake: paused while Jarvis answers" } else { "wake: resumed" });
        }
        self.wake_hold = on;
        if on && !self.wants_mic() {
            self.stop_wake();
        }
    }

    // Never asks for anything: wake listening starts only once the model is there and the mic is allowed.
    fn wake_allowed(&mut self, now: f64) -> bool {
        if !self.wants_mic() || (self.engine.is_none() && !self.meter) || now < self.wake_cooldown_until || now < self.wake_retry_at {
            return false;
        }
        if !keys::mic_allowed() {
            self.wake_retry_at = now + 5.0;
            return false;
        }
        true
    }

    fn start_wake(&mut self, now: f64) {
        self.wake_started_at = now;
        self.wake_check_at = Some(now + 10.0);
        self.phase = Phase::Wake;
        self.take += 1;
        self.best.clear();
        self.woke = false;
        self.over = false;
        self.utter = None;
        self.utter_read = false;
        self.wake_reading = false;
        self.voice_at = now;
        self.heard_at = now;
        match self.open_audio() {
            Ok(()) => log("wake: listening"),
            Err(e) => {
                log(&format!("wake: couldn't open the mic: {} ({})", e.detail, e.reason));
                self.stop_wake();
                self.back_off_wake(now);
            }
        }
    }

    // Wake listening that stops soon after starting, again and again: wait longer each time (5 s, 30 s, 2 min, 10 min).
    fn back_off_wake(&mut self, now: f64) {
        self.wake_drops = if now - self.wake_started_at < 20.0 { self.wake_drops + 1 } else { 1 };
        let wait = [5.0, 30.0, 120.0, 600.0][(self.wake_drops - 1).min(3)];
        self.wake_retry_at = now + wait;
        if self.wake_drops > 1 {
            log(&format!("wake: stopped again soon after starting: next try in {wait} s"));
        }
    }

    fn stop_wake(&mut self) {
        if self.phase != Phase::Wake {
            return;
        }
        self.stop_audio();
        self.buf.lock().unwrap().clear();
        self.phase = Phase::Idle;
        self.take += 1; // a wake read still running is dropped
        self.utter = None;
        self.wake_reading = false;
        self.best.clear();
    }

    // Reads each thing said once, and keeps only the last moment of sound while nobody talks.
    fn tick_wake(&mut self, now: f64) {
        if self.barge.is_some() {
            return self.tick_barge(now);
        }
        if self.wake_check_at.is_some_and(|at| now >= at) {
            self.wake_check_at = None;
            if self.utter.is_none() {
                log(if self.floor.at.is_none() { "wake: no audio frames after 10 s" } else { "wake: audio arriving, no speech detected in 10 s" });
            }
        }
        let quiet = now - self.voice_at >= WAKE_PAUSE;
        if let Some(start) = self.utter {
            if !self.utter_read && !self.wake_reading && (quiet || now - self.utter_at >= WAKE_LONGEST) {
                self.utter_read = true;
                self.wake_check_at = None;
                let audio = {
                    let buf = self.buf.lock().unwrap();
                    buf[start.min(buf.len())..].to_vec()
                };
                if let Some(engine) = &self.engine {
                    self.wake_reading = engine.send(Job { take: self.take, audio, last: false, wake: true, ask: None }).is_ok();
                }
                return;
            }
            if self.utter_read && !self.wake_reading && quiet {
                self.utter = None;
            }
        }
        // Read and not the phrase (or nothing being said): the start of it is no longer needed.
        if self.utter.is_none() || (self.utter_read && !self.wake_reading) {
            let keep = (WAKE_KEEP * RATE as f64) as usize;
            let mut buf = self.buf.lock().unwrap();
            if buf.len() > keep + RATE as usize / 10 {
                let cut = buf.len() - keep;
                buf.drain(..cut);
            }
        }
    }

    fn on_wake_text(&mut self, take: u64, text: String) {
        if take != self.take || self.phase != Phase::Wake {
            return;
        }
        self.wake_reading = false;
        if let Some(need) = self.barge {
            return self.on_barge_text(need, &text);
        }
        // Only the panel's meter has the mic open: nothing is listened for.
        if !self.wake_on || self.wake_hold {
            self.utter = None;
            return;
        }
        let scan = self.wake.scan(&text);
        let Some(rest) = scan.rest else {
            if text.is_empty() {
                // Repeated background peaks can prevent a full pause forever after an empty read.
                self.utter = None;
                log("wake: no words in audio, listening again");
            } else {
                log(&format!("wake: heard {} words, not the phrase", wake::tokens(&text).len()));
            }
            return;
        };
        log(&format!("wake: heard the phrase (distance {})", scan.distance.unwrap_or(0)));
        let now = self.now();
        // Same mic, same buffer from where the phrase began: the rest of the sentence is already the take's start.
        let start = self.utter.take().unwrap_or(0);
        {
            let mut buf = self.buf.lock().unwrap();
            let cut = start.min(buf.len());
            buf.drain(..cut);
        }
        self.woke = true;
        self.wake_words = wake::tokens(&text).len().saturating_sub(wake::tokens(&rest).len());
        self.phase = Phase::HandsFree;
        self.nothing_wait = 8.0;
        self.chord_at = now;
        self.take += 1;
        self.spoke = true;
        self.reading = false;
        self.read_len = 0;
        self.heard_len = 0;
        self.best = rest;
        self.open = true;
        self.show_listening("wake", now);
    }

    /// Returns true when Jarvis has gone (stdin closed) and the helper should exit.
    fn handle(&mut self, ev: Ev) -> bool {
        match ev {
            Ev::Cmd(msg) => match msg.get("cmd").and_then(Value::as_str) {
                Some("cancel") => self.external_cancel(),
                Some("listen") => {
                    self.listen_now(msg.get("wait").and_then(Value::as_f64));
                    self.needs_voice = true;
                    self.open = true;
                }
                Some("voiceid") => {
                    let mut w = self.who.lock().unwrap();
                    match msg.get("do").and_then(Value::as_str) {
                        Some("begin") => w.begin(),
                        Some("keep") => emit(w.keep(msg.get("add").and_then(Value::as_bool) == Some(true))),
                        Some("forget") => w.forget(),
                        // Listen for one sentence and keep how it sounds.
                        Some("learn") => {
                            w.learning = true;
                            drop(w);
                            if self.phase == Phase::HandsFree || self.phase == Phase::Holding {
                                self.cancel();
                            }
                            self.learning = true;
                            self.listen_now(Some(12.0));
                            self.needs_voice = true;
                        }
                        _ => w.set(&msg),
                    }
                }
                Some("toggle") => self.toggle(),
                // The panel's mic picker: the list, and a pick (a name from it; none or "" is the default), used from the
                // next time the mic opens.
                Some("mics") => emit(audio::mics()),
                Some("mic") => {
                    let id = msg.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned);
                    log(&format!("mic: {}", id.as_deref().unwrap_or("default")));
                    let mut chosen = audio::CHOSEN.lock().unwrap();
                    if *chosen != id {
                        *chosen = id;
                        drop(chosen);
                        self.stop_wake();
                    }
                }
                // A recording made somewhere else, read here: {"cmd":"read","id":…,"file":…}.
                Some("read") => {
                    let id = msg.get("id").and_then(Value::as_str).unwrap_or("").to_owned();
                    let sound = msg.get("file").and_then(Value::as_str).ok_or_else(|| "no file".to_owned()).and_then(|f| audio::read_wav(Path::new(f)));
                    let why = match (sound, &self.engine) {
                        (Err(e), _) => Some(e),
                        (_, None) => Some("model_missing".to_owned()),
                        (Ok((audio, _)), Some(engine)) => engine.send(Job { take: 0, audio, last: false, wake: false, ask: Some(id.clone()) }).is_err().then(|| "stopped".to_owned()),
                    };
                    if let Some(why) = why {
                        emit(json!({ "type": "read", "id": id, "error": why }));
                    }
                }
                Some("soon") => self.soon = msg.get("on").and_then(Value::as_bool) != Some(false),
                Some("pause_ends") => {
                    let secs = msg.get("seconds").and_then(Value::as_f64).filter(|s| s.is_finite()).unwrap_or(DEFAULT_PAUSE_ENDS);
                    self.pause_ends = secs.clamp(MIN_PAUSE_ENDS, MAX_PAUSE_ENDS);
                    log(&format!("pause ends a take after {:.1} s", self.pause_ends));
                }
                // Mic boost (1 is the mic as it is, up to 8) and sensitivity (0 to 100, 50 is normal).
                Some("gain") => {
                    let g = boost::set(msg.get("gain").and_then(Value::as_f64).unwrap_or(1.0));
                    self.bar = boost::bar(msg.get("sensitivity").and_then(Value::as_f64).unwrap_or(50.0));
                    self.floor.bar = Some(self.bar);
                    log(&format!("mic boost {g:.2}, loudness bar x{:.2}", self.bar));
                }
                Some("meter") => {
                    self.meter = msg.get("on").and_then(Value::as_bool) == Some(true);
                    if !self.wants_mic() {
                        self.stop_wake();
                    }
                }
                Some("barge") => {
                    let on = msg.get("on").and_then(Value::as_bool) == Some(true);
                    let need = msg.get("words").and_then(Value::as_u64).unwrap_or(3).min(20) as usize;
                    self.set_barge(on.then_some(need), msg.get("said").and_then(Value::as_str).unwrap_or(""));
                }
                Some("wake") => self.set_wake(msg.get("on").and_then(Value::as_bool) == Some(true)),
                Some("wake_name") => {
                    // Every name and phrase, or (an older app core) just the one.
                    let all: Vec<String> = msg.get("words").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect()).unwrap_or_default();
                    let ok = if all.is_empty() { self.wake.set_name(msg.get("word").and_then(Value::as_str)) } else { self.wake.set_names(&all, msg.get("bare").and_then(Value::as_bool) == Some(true)) };
                    log(if !ok { "wake name refused" } else if self.wake.custom().is_some() { "wake name: custom" } else { "wake name: Jarvis" });
                }
                // Jarvis is answering or speaking: don't listen for the phrase (it mustn't wake itself).
                Some("wake_hold") => self.set_wake_hold(msg.get("on").and_then(Value::as_bool) == Some(true)),
                Some("chord") => {
                    let mods: Vec<String> = msg.get("mods").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect()).unwrap_or_default();
                    self.set_chord(&mods);
                }
                // Muting the speakers while listening is macOS-only for now.
                _ => {}
            },
            Ev::StdinClosed => return true,
            Ev::Level(v) => self.on_level(v),
            Ev::AudioFailed(e) => {
                log(&format!("audio stream: {} ({})", e.detail, e.reason));
                if self.phase == Phase::Wake {
                    // Wake listening never bothers the user: it tries again later.
                    self.stop_wake();
                    let now = self.now();
                    self.back_off_wake(now);
                } else if matches!(self.phase, Phase::Armed | Phase::Holding | Phase::HandsFree) {
                    emit(mic_error(&e));
                    self.cancel();
                }
            }
            Ev::Text { take, text, wake: true, .. } => self.on_wake_text(take, text),
            Ev::Text { take, text, last, wake: false } => self.on_text(take, text, last),
            Ev::EngineFailed(e) => {
                self.engine = None;
                self.engine_error = Some(e);
            }
        }
        false
    }
}

fn arg(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--perms") {
        emit(json!({ "type": "perms", "mic": if keys::mic_allowed() { "granted" } else { "denied" }, "input": audio::has_input() }));
        return;
    }
    if args.iter().any(|a| a == "--devices") {
        let mut v = audio::devices();
        v["mic_allowed"] = json!(keys::mic_allowed());
        emit(v);
        return;
    }
    onnx::set_path(arg(&args, "--ort").map(PathBuf::from));
    if args.iter().any(|a| a == "--test-ort") {
        match onnx::self_check() {
            Ok(v) => emit(v),
            Err(e) => {
                emit(json!({ "type": "ort", "ok": false, "error": e }));
                std::process::exit(1);
            }
        }
        if let Some(m) = arg(&args, "--test-who") {
            match whois::WhoIs::self_check(&m) {
                Ok(512) => emit(json!({ "type": "who", "ok": true })),
                r => {
                    emit(json!({ "type": "who", "ok": false, "error": format!("{r:?}") }));
                    std::process::exit(1);
                }
            }
        }
        return;
    }
    let model = arg(&args, "--model").map(PathBuf::from);
    // Cursor positions and captures in real pixels on every monitor (ink.rs turns them into screen points).
    #[cfg(windows)]
    // SAFETY: a plain call at startup, before any window or thread exists.
    unsafe {
        windows_sys::Win32::UI::HiDpi::SetProcessDpiAwarenessContext(windows_sys::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }

    if let Some(wav) = arg(&args, "--transcribe") {
        let dir = model.expect("--transcribe needs --model <dir>");
        let mut asr = load_model(&dir).unwrap_or_else(|e| panic!("model: {e}"));
        let (samples, rate) = audio::read_wav(Path::new(&wav)).unwrap_or_else(|e| panic!("{wav}: {e}"));
        let t0 = Instant::now();
        let text = transcribe(&mut asr, samples.clone());
        emit(json!({ "text": text, "seconds": (t0.elapsed().as_secs_f64() * 100.0).round() / 100.0, "audio": samples.len() as f64 / rate as f64 }));
        return;
    }

    let (tx, rx): (Sender<Ev>, Receiver<Ev>) = mpsc::channel();
    let who: Arc<Mutex<whois::WhoIs>> = Arc::default();
    let (engine, engine_thread) = match &model {
        Some(dir) if model_present(dir) => {
            let (jobs, handle) = spawn_engine(dir.clone(), tx.clone(), who.clone());
            (Some(jobs), Some(handle))
        }
        _ => {
            log("speech model not downloaded yet");
            (None, None)
        }
    };
    let mut voice = Voice::new(engine, arg(&args, "--test-audio").map(PathBuf::from), tx.clone());
    voice.who = who;
    if args.iter().any(|a| a == "--wake") {
        voice.set_wake(true);
    }
    if let Some(c) = arg(&args, "--chord") {
        voice.set_chord(&c.split(',').map(str::to_owned).collect::<Vec<_>>());
    }

    let stdin_tx = tx.clone();
    thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                let _ = stdin_tx.send(Ev::Cmd(v));
            }
        }
        let _ = stdin_tx.send(Ev::StdinClosed);
    });

    emit(json!({ "type": "ready", "engine": "parakeet", "model": voice.engine.is_some() }));
    loop {
        let quit = match rx.recv_timeout(Duration::from_millis(16)) {
            Ok(ev) => {
                let mut quit = voice.handle(ev);
                while let Ok(ev) = rx.try_recv() {
                    quit |= voice.handle(ev);
                }
                quit
            }
            Err(RecvTimeoutError::Timeout) => false,
            Err(RecvTimeoutError::Disconnected) => true,
        };
        if quit {
            break;
        }
        voice.tick();
    }
    // Let the engine thread finish (a model still loading included) before exiting: tearing ONNX Runtime
    // down under it crashes.
    drop(voice);
    if let Some(h) = engine_thread {
        let _ = h.join();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // A Voice with a stand-in engine (the test reads its jobs) and a short WAV in place of the microphone.
    fn voice() -> (Voice, Receiver<Job>, PathBuf) {
        static N: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        let wav = std::env::temp_dir().join(format!("roamies-voice-test-{}-{}.wav", std::process::id(), N.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
        let spec = hound::WavSpec { channels: 1, sample_rate: RATE, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
        let mut w = hound::WavWriter::create(&wav, spec).expect("test wav");
        for i in 0..RATE / 2 {
            w.write_sample(((i as f32 * 0.2).sin() * 8000.0) as i16).expect("sample");
        }
        w.finalize().expect("wav written");
        let (jobs, jrx) = mpsc::channel();
        let (tx, _events) = mpsc::channel();
        (Voice::new(Some(jobs), Some(wav.clone()), tx), jrx, wav)
    }

    #[test]
    fn toggle_starts_a_take_and_the_next_one_sends_it() {
        let (mut v, jobs, wav) = voice();
        v.toggle();
        assert_eq!(v.phase, Phase::HandsFree, "the first toggle listens hands-free");
        assert!(v.source.is_some(), "the microphone is on");
        v.on_level(0.5);
        v.on_text(v.take, "hello there".into(), false);
        v.toggle();
        assert_eq!(v.phase, Phase::Finishing, "the second toggle ends the take");
        v.toggle();
        assert_eq!(v.phase, Phase::Finishing, "a third one while it finishes changes nothing");
        // The mic's tail is over: the whole take goes for one last read.
        v.tail_until = Some(0.0);
        v.tick();
        let job = jobs.try_recv().expect("a closing read");
        assert!(job.last && job.take == v.take);
        assert!(v.source.is_none(), "the microphone is off");
        v.on_text(job.take, "hello there friend".into(), true);
        assert_eq!(v.phase, Phase::Idle);
        assert_eq!(v.best, "hello there friend");
        // And it's ready to go again.
        v.toggle();
        assert_eq!(v.phase, Phase::HandsFree);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn steady_background_noise_stops_counting_as_a_voice() {
        // Regression (#64): a fan or TV at a steady level kept a hands-free take open until its 60 s limit.
        let mut f = NoiseFloor::default();
        let mut t = 0.0;
        let mut voiced = 0;
        for i in 0..400 {
            t += 0.01;
            if f.is_voice(0.45 + if i % 2 == 0 { 0.03 } else { -0.03 }, t) && i > 4 {
                voiced += 1;
            }
        }
        assert_eq!(voiced, 0, "steady noise is the floor, not a voice");
        assert!(f.is_voice(0.8, t + 0.01), "speech well above the noise still counts");
        // Speech in a quiet room: from the first dip between words, every word counts.
        let mut q = NoiseFloor::default();
        let mut t = 0.0;
        let (mut spoken, mut voiced) = (0, 0);
        for i in 0..300 {
            t += 0.01;
            let v = if i % 30 < 22 { 0.6 } else { 0.05 };
            let voice = q.is_voice(v, t);
            if i >= 30 && v > 0.5 {
                spoken += 1;
                voiced += voice as u32;
            }
        }
        assert_eq!(voiced, spoken, "a voice over a quiet room counts throughout");
        assert!(!NoiseFloor::default().is_voice(0.19, 0.0), "never below the old fixed bar");
    }

    #[test]
    fn a_hands_free_take_ends_when_no_new_words_come() {
        let (mut v, _jobs, wav) = voice();
        v.toggle();
        v.on_level(0.5);
        v.read_len = RATE as usize * 2;
        v.on_text(v.take, "turn on the".into(), false);
        assert_eq!(v.heard_len, RATE as usize * 2);
        // More sound, but a re-read that only changes punctuation or case isn't new words.
        v.read_len = RATE as usize * 5;
        v.on_text(v.take, "Turn on the.".into(), false);
        assert_eq!(v.heard_len, RATE as usize * 2);
        v.voice_at = v.now();
        v.heard_at = v.now();
        v.tick();
        assert_eq!(v.phase, Phase::HandsFree, "3 s without new words: still listening");
        v.read_len = RATE as usize * 7;
        v.tick();
        assert_eq!(v.phase, Phase::Finishing, "5 s of sound without new words ends it, noise or not");
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn a_finished_sentence_is_answered_sooner() {
        for t in ["Turn on the lights.", "What's the weather?", "Stop.", "Turn it on"] {
            assert!(sounds_finished(t), "{t}");
        }
        for t in ["", "Turn on the.", "Remind me to", "Lights off, ", "And then...", "I'm", "What's the weather in."] {
            assert!(!sounds_finished(t), "{t}");
        }
        // The voice stopped at 10.0 and the reading that began at 10.25 is back.
        let start = |text: &str| {
            let (mut v, jobs, wav) = voice();
            v.toggle();
            (v.voice_at, v.heard_at, v.read_at, v.read_len, v.best) = (10.0, 10.6, 10.25, 32000, text.into());
            v.listen_at = 8.0;
            v.spoke = true;
            (v, jobs, wav)
        };
        let up = || keys::Held::default();
        let (mut v, jobs, _w) = start("Turn on the lights.");
        v.tick_keys(10.7, up());
        assert_eq!(v.phase, Phase::HandsFree, "a breath isn't the end");
        v.tick_keys(10.85, up());
        assert_eq!(v.phase, Phase::Idle, "sent, with no second reading");
        assert!(jobs.try_recv().is_err());
        let (mut v, _jobs, _w) = start("Turn on the");
        v.tick_keys(11.3, up());
        assert_eq!(v.phase, Phase::HandsFree, "an unfinished one gets the whole pause");
        v.tick_keys(11.55, up());
        assert_eq!(v.phase, Phase::Idle);
        let (mut v, _jobs, _w) = start("Turn on the lights.");
        v.soon = false;
        v.tick_keys(11.3, up());
        assert_eq!(v.phase, Phase::HandsFree, "switched off: the setting as it is");
        // Still talking after the last reading, or whose voice it is has to be checked: the closing reading stays.
        let (mut v, _jobs, _w) = start("Turn on the lights.");
        v.open = true;
        v.tick_keys(10.85, up());
        assert_eq!(v.phase, Phase::Finishing);
        let (mut v, _jobs, _w) = start("Turn on the lights.");
        v.read_at = 9.5;
        v.tick_keys(11.0, up());
        assert_eq!(v.phase, Phase::HandsFree);
    }

    #[test]
    fn a_sentence_read_out_reaches_the_voice_model_and_is_answered() {
        let (mut v, jobs, wav) = voice();
        v.handle(Ev::Cmd(json!({ "cmd": "voiceid", "do": "begin" })));
        v.handle(Ev::Cmd(json!({ "cmd": "voiceid", "do": "learn" })));
        assert_eq!(v.phase, Phase::HandsFree);
        assert!(v.learning && v.who.lock().unwrap().wanted());
        // A quiet moment, then a voice.
        for i in 0..40 {
            let now = i as f64 * 0.05;
            v.level_reading(if i < 10 { 0.03 } else { 0.6 }, now);
        }
        v.finish();
        v.tail_until = Some(0.0);
        v.tick();
        let job = jobs.try_recv().expect("a closing read");
        assert!(job.last && job.take == v.take, "read under the take's own number");
        v.on_text(job.take, "good morning jarvis".into(), true);
        assert_eq!(v.phase, Phase::Idle);
        assert!(!v.learning, "answered, and nothing goes to the AI");
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn the_mic_list_names_each_mic_once() {
        let names = ["USB Mic", "Built-in", "USB Mic", "", "Headset"].map(String::from);
        assert_eq!(audio::unique(names), ["USB Mic", "Built-in", "Headset"]);
    }

    #[test]
    fn words_ignores_case_and_punctuation() {
        assert_eq!(words("Turn on the, lights."), "turn on the lights");
        assert_eq!(words("  Hello   there "), words("hello there!"));
        assert_ne!(words("hello there"), words("hello there friend"));
    }

    #[test]
    fn the_pause_that_ends_a_take_is_set_by_command_and_kept_in_range() {
        let (tx, _events) = mpsc::channel();
        let mut v = Voice::new(None, None, tx);
        assert_eq!(v.pause_ends, DEFAULT_PAUSE_ENDS);
        for (secs, want) in [(2.0, 2.0), (0.05, MIN_PAUSE_ENDS), (500.0, MAX_PAUSE_ENDS), (12.5, 12.5)] {
            v.handle(Ev::Cmd(json!({ "cmd": "pause_ends", "seconds": secs })));
            assert_eq!(v.pause_ends, want, "{secs} seconds");
        }
        v.handle(Ev::Cmd(json!({ "cmd": "pause_ends" })));
        assert_eq!(v.pause_ends, DEFAULT_PAUSE_ENDS, "a missing number is the default");
    }

    #[test]
    fn toggle_without_a_speech_model_stays_idle() {
        let (tx, _events) = mpsc::channel();
        let mut v = Voice::new(None, None, tx);
        v.toggle();
        assert_eq!(v.phase, Phase::Idle);
        assert!(v.source.is_none());
    }

    #[test]
    fn a_click_while_auto_listening_is_not_speech() {
        // Regression (#131): one loud blip opened the take for reading, Parakeet made "Yeah" of it, and that was
        // answered and listened after again, round and round.
        let (mut v, _jobs, wav) = voice();
        v.handle(Ev::Cmd(json!({ "cmd": "listen", "wait": 8 })));
        assert_eq!(v.phase, Phase::HandsFree);
        assert!(v.needs_voice, "the app opened this take, not a key");
        let mut t = v.last_level;
        let mut play = |v: &mut Voice, level: f64, n: usize| {
            for _ in 0..n {
                t += 0.01;
                v.level_reading(level, t);
            }
        };
        play(&mut v, 0.05, 30); // a quiet room
        play(&mut v, 0.9, 5); // a 50 ms click
        play(&mut v, 0.05, 30);
        play(&mut v, 0.9, 5); // and another
        play(&mut v, 0.05, 30);
        assert!(!v.spoke, "clicks aren't speech, so nothing is read");
        play(&mut v, 0.7, 25); // a word
        assert!(v.spoke, "a voice that stays up is");
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn a_toggled_take_with_nothing_said_ends_without_a_read() {
        let (mut v, jobs, wav) = voice();
        v.toggle();
        v.toggle();
        v.tail_until = Some(0.0);
        v.tick();
        assert!(jobs.try_recv().is_err(), "silence isn't read (Parakeet makes words up from it)");
        assert_eq!(v.phase, Phase::Idle);
        let _ = std::fs::remove_file(wav);
    }

    fn wake_cmd(v: &mut Voice, cmd: &str, on: bool) {
        v.handle(Ev::Cmd(json!({ "cmd": cmd, "on": on })));
    }

    // Wake listening with something said: the voice starts, then it's been going long enough to be read.
    fn heard_something(v: &mut Voice, jobs: &Receiver<Job>) -> Job {
        v.floor = NoiseFloor::default(); // a quiet room
        v.on_level(0.6);
        assert!(v.utter.is_some(), "a voice marks the start of what's said");
        v.utter_at -= WAKE_LONGEST;
        v.tick();
        let job = jobs.try_recv().expect("one wake read");
        assert!(job.wake && !job.last);
        v.tick();
        assert!(jobs.try_recv().is_err(), "one read per thing said, and one at a time");
        job
    }

    /// Reading for the phone leaves whatever the mic is doing alone.
    #[test]
    fn a_recording_from_the_phone_is_read_on_its_own() {
        let (mut v, jobs, _wav) = voice();
        v.tick();
        let file = std::env::temp_dir().join(format!("roamies-phone-{}.wav", std::process::id()));
        let spec = hound::WavSpec { channels: 1, sample_rate: 16_000, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
        let mut w = hound::WavWriter::create(&file, spec).unwrap();
        (0..16_000).for_each(|i| w.write_sample((i % 200) as i16 * 50).unwrap());
        w.finalize().unwrap();
        let (phase, take) = (v.phase, v.take);
        v.handle(Ev::Cmd(json!({ "cmd": "read", "id": "p1", "file": file.to_str() })));
        let job = jobs.try_recv().expect("one read");
        assert_eq!(job.ask.as_deref(), Some("p1"));
        assert!((job.audio.len() as i64 - 16_000).abs() < 200, "{}", job.audio.len());
        assert_eq!((v.phase, v.take), (phase, take));
        v.handle(Ev::Cmd(json!({ "cmd": "read", "id": "p2", "file": "/nowhere.wav" })));
        assert!(jobs.try_recv().is_err(), "a missing file is an error, not a read");
        let _ = std::fs::remove_file(file);
    }

    #[test]
    fn the_wake_phrase_starts_a_hands_free_take_without_itself() {
        let (mut v, jobs, wav) = voice();
        v.tick();
        assert_eq!(v.phase, Phase::Idle, "the wake word is off: the mic stays closed");
        assert!(v.source.is_none());
        wake_cmd(&mut v, "wake", true);
        v.tick();
        assert_eq!(v.phase, Phase::Wake);
        assert!(v.source.is_some(), "the mic is open for the phrase");
        let job = heard_something(&mut v, &jobs);
        v.handle(Ev::Text { take: job.take, text: "Hey Roamies, what time".into(), last: false, wake: true });
        assert_eq!(v.phase, Phase::HandsFree);
        assert!(v.woke);
        assert_eq!(v.best, "what time");
        assert!(v.source.is_some(), "the same mic carries on into the take");
        // Live reads cover the phrase too; it comes off, also when a later reading of it no longer matches.
        v.on_text(v.take, "Hey Roamies, what time is it".into(), false);
        assert_eq!(v.best, "what time is it");
        v.toggle();
        v.tail_until = Some(0.0);
        v.tick();
        let last = jobs.try_recv().expect("a closing read");
        assert!(last.last && !last.wake);
        v.on_text(last.take, "Hey Romy's, what time is it?".into(), true);
        assert_eq!(v.phase, Phase::Idle);
        assert_eq!(v.best, "what time is it?", "the final text is only the request");
        assert!(!v.woke);
        v.tick();
        assert_eq!(v.phase, Phase::Idle, "a short rest after a take before listening again");
        v.wake_cooldown_until = 0.0;
        v.tick();
        assert_eq!(v.phase, Phase::Wake);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn other_talk_keeps_listening_for_the_phrase() {
        let (mut v, jobs, wav) = voice();
        wake_cmd(&mut v, "wake", true);
        v.tick();
        let job = heard_something(&mut v, &jobs);
        v.handle(Ev::Text { take: job.take, text: "so I told him hey Roamies".into(), last: false, wake: true });
        assert_eq!(v.phase, Phase::Wake, "not at the start: no take");
        assert!(!v.wake_reading);
        // Once it's quiet, the next thing said gets its own read; meanwhile only the last moment of sound is kept.
        v.voice_at -= WAKE_PAUSE;
        v.buf.lock().unwrap().extend(vec![0.0; RATE as usize * 3]);
        v.tick();
        assert!(v.utter.is_none());
        assert!(v.buf.lock().unwrap().len() <= (WAKE_KEEP * RATE as f64) as usize + RATE as usize / 10);
        heard_something(&mut v, &jobs);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn a_noisy_empty_read_cannot_block_the_next_wake_phrase() {
        let (mut v, jobs, wav) = voice();
        wake_cmd(&mut v, "wake", true);
        v.tick();
        let take = v.take;
        v.handle(Ev::Cmd(json!({ "cmd": "mic", "id": "" })));
        assert_eq!(v.phase, Phase::Wake, "restoring the same mic must not restart the stream");
        assert_eq!(v.take, take);
        let job = heard_something(&mut v, &jobs);
        v.on_wake_text(job.take, String::new());
        v.level_reading(0.52, 1.0);
        v.level_reading(0.91, 1.25);
        v.tick_wake(2.0);
        let next = jobs.try_recv().expect("a new voice gets a read without a prior quiet gap");
        v.on_wake_text(next.take, "Hey Roamies, what time is it".into());
        assert_eq!(v.phase, Phase::HandsFree);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn holding_the_wake_word_closes_the_mic_and_drops_its_read() {
        let (mut v, jobs, wav) = voice();
        wake_cmd(&mut v, "wake", true);
        v.tick();
        let job = heard_something(&mut v, &jobs);
        wake_cmd(&mut v, "wake_hold", true);
        assert_eq!(v.phase, Phase::Idle);
        assert!(v.source.is_none(), "the mic is off while Jarvis answers");
        v.handle(Ev::Text { take: job.take, text: "Hey Roamies".into(), last: false, wake: true });
        v.tick();
        assert_eq!(v.phase, Phase::Idle, "the read that was under way doesn't wake it");
        wake_cmd(&mut v, "wake_hold", false);
        v.tick();
        assert_eq!(v.phase, Phase::Wake);
        wake_cmd(&mut v, "wake", false);
        assert_eq!(v.phase, Phase::Idle);
        assert!(v.source.is_none());
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn the_talk_chord_during_wake_listening_starts_a_normal_take() {
        let (mut v, _jobs, wav) = voice();
        wake_cmd(&mut v, "wake", true);
        v.tick();
        assert_eq!(v.phase, Phase::Wake);
        let now = v.now();
        v.tick_keys(now, keys::Held { mods: v.chord, altgr: false });
        assert_eq!(v.phase, Phase::Armed);
        assert!(v.source.is_some(), "the mic opened again for the take");
        assert!(!v.woke);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn wake_listening_backs_off_when_the_mic_keeps_failing() {
        let (mut v, _jobs, wav) = voice();
        let waits: Vec<f64> = (0..5)
            .map(|_| {
                v.wake_started_at = 100.0;
                v.back_off_wake(101.0);
                v.wake_retry_at - 101.0
            })
            .collect();
        assert_eq!(waits, [5.0, 30.0, 120.0, 600.0, 600.0]);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn a_mic_error_tells_the_app_why() {
        let v = mic_error(&MicError::new("busy", "device in use"));
        assert_eq!(v["code"], "no_input", "the code older app builds already handle");
        assert_eq!(v["reason"], "busy");
        assert_eq!(v["message"], "device in use");
    }

    #[test]
    fn losing_the_mic_mid_take_ends_it_and_idle_ignores_it() {
        let (mut v, _jobs, wav) = voice();
        v.handle(Ev::AudioFailed(MicError::new("lost", "unplugged")));
        assert_eq!(v.phase, Phase::Idle, "nothing to end while idle");
        v.toggle();
        assert_eq!(v.phase, Phase::HandsFree);
        v.handle(Ev::AudioFailed(MicError::new("lost", "unplugged")));
        assert_eq!(v.phase, Phase::Idle, "the take ends");
        assert!(v.source.is_none(), "the microphone is off");
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn talking_over_him_starts_a_take_but_his_own_voice_does_not() {
        let (mut v, jobs, wav) = voice();
        v.set_wake_hold(true);
        v.set_barge(Some(3), "The weather tomorrow looks clear, sir.");
        assert!(v.wants_mic(), "the mic opens while he speaks, wake word or not");
        v.start_wake(1.0);
        assert_eq!(v.phase, Phase::Wake);
        v.on_wake_text(v.take, "the weather tomorrow looks".into());
        assert_eq!(v.phase, Phase::Wake, "his own voice in the mic");
        v.on_wake_text(v.take, "tomorrow looks clear what about on friday".into());
        assert_eq!(v.phase, Phase::HandsFree, "someone else's words");
        assert_eq!(v.best, "what about on friday");
        v.on_text(v.take, "weather tomorrow looks clear what about on friday then".into(), false);
        assert_eq!(v.best, "what about on friday then");
        drop(jobs);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn stop_alone_silences_him_and_opens_nothing() {
        let (mut v, jobs, wav) = voice();
        v.set_wake_hold(true);
        v.set_barge(Some(3), "The weather tomorrow looks clear, sir.");
        v.start_wake(1.0);
        v.on_wake_text(v.take, "tomorrow looks clear stop".into());
        assert_eq!(v.phase, Phase::Wake, "no take to wait on");
        assert!(v.hush_until.is_some());
        v.set_barge(None, "");
        assert!(v.barge.is_some(), "what follows right after still counts");
        v.on_wake_text(v.take, "looks clear stop what about on friday".into());
        assert_eq!(v.phase, Phase::HandsFree, "they went on");
        assert_eq!(v.best, "stop what about on friday");
        v.cancel();
        v.set_barge(Some(3), "The weather tomorrow looks clear, sir.");
        v.start_wake(1.0);
        v.on_wake_text(v.take, "stop".into());
        let later = v.hush_until.unwrap() + 0.1;
        v.tick_barge(later);
        assert!(v.barge.is_none() && v.hush_until.is_none(), "over: back to the wake word");
        drop(jobs);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn the_meter_alone_opens_the_mic_and_listens_for_nothing() {
        let (mut v, _jobs, wav) = voice();
        assert!(!v.wants_mic());
        v.handle(Ev::Cmd(json!({ "cmd": "meter", "on": true })));
        assert!(v.wants_mic());
        v.start_wake(1.0);
        v.on_wake_text(v.take, "hey jarvis open notepad".into());
        assert_eq!(v.phase, Phase::Wake);
        v.handle(Ev::Cmd(json!({ "cmd": "meter", "on": false })));
        assert_eq!(v.phase, Phase::Idle);
        let _ = std::fs::remove_file(wav);
    }

    #[test]
    fn sensitivity_moves_what_counts_as_a_voice() {
        let quiet = 0.17;
        assert!(!NoiseFloor { bar: Some(1.0), ..Default::default() }.is_voice(quiet, 1.0));
        assert!(NoiseFloor { bar: Some(0.5), ..Default::default() }.is_voice(quiet, 1.0));
    }
}
