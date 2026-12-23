// Whose voice it is. A small speaker model (WeSpeaker CAM++, run on this PC) turns a stretch of speech into 512 numbers
// that are close together for the same person. The user's own are saved once ("Learn my voice") as a handful of samples;
// a hands-free take that is clearly someone else's is then left alone. It decides who he listens to, nothing more: it is
// set loose on purpose, too short a take is never judged, and holding the talk keys always works.
use crate::{onnx, RATE};
use parakeet_rs::ort::{self, session::Session, value::Tensor};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const MELS: usize = 80;
const FFT: usize = 512;
const FRAME: usize = 400; // 25 ms
const HOP: usize = 160; // 10 ms
/// Less speech than this can't be told apart, so it's never judged.
pub const ENOUGH: f64 = 1.5;
const MOST_SAMPLES: usize = 24;

/// Log mel energies the way the model was trained on (Kaldi's: Hamming window, 0.97 pre-emphasis), less their mean.
pub fn features(audio: &[f32]) -> Vec<f32> {
    if audio.len() < FRAME {
        return vec![];
    }
    let window: Vec<f32> = (0..FRAME).map(|i| 0.54 - 0.46 * (2.0 * std::f32::consts::PI * i as f32 / (FRAME - 1) as f32).cos()).collect();
    let mel = |hz: f32| 1127.0 * (1.0 + hz / 700.0).ln();
    let (low, high) = (mel(20.0), mel(RATE as f32 / 2.0));
    let step = (high - low) / (MELS + 1) as f32;
    let banks: Vec<Vec<(usize, f32)>> = (0..MELS)
        .map(|m| {
            let (l, c, r) = (low + m as f32 * step, low + (m + 1) as f32 * step, low + (m + 2) as f32 * step);
            (0..FFT / 2).filter_map(|k| {
                let f = mel(k as f32 * RATE as f32 / FFT as f32);
                (f > l && f < r).then(|| (k, if f <= c { (f - l) / (c - l) } else { (r - f) / (r - c) }))
            }).collect()
        })
        .collect();
    let frames = 1 + (audio.len() - FRAME) / HOP;
    let mut out = Vec::with_capacity(frames * MELS);
    let (mut re, mut im) = (vec![0f32; FFT], vec![0f32; FFT]);
    for t in 0..frames {
        let x = &audio[t * HOP..t * HOP + FRAME];
        let mean = x.iter().sum::<f32>() / FRAME as f32 * 32768.0;
        re.fill(0.0);
        im.fill(0.0);
        for i in 0..FRAME {
            re[i] = x[i] * 32768.0 - mean;
        }
        for i in (1..FRAME).rev() {
            re[i] -= 0.97 * re[i - 1];
        }
        re[0] -= 0.97 * re[0];
        for i in 0..FRAME {
            re[i] *= window[i];
        }
        fft(&mut re, &mut im);
        for b in &banks {
            let e: f32 = b.iter().map(|&(k, w)| w * (re[k] * re[k] + im[k] * im[k])).sum();
            out.push(e.max(f32::EPSILON).ln());
        }
    }
    for m in 0..MELS {
        let mean = (0..frames).map(|t| out[t * MELS + m]).sum::<f32>() / frames as f32;
        (0..frames).for_each(|t| out[t * MELS + m] -= mean);
    }
    out
}

/// In-place radix-2 FFT; the length is a power of two.
fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let a = -2.0 * std::f64::consts::PI / len as f64;
        for k in 0..len / 2 {
            let (s, c) = (a * k as f64).sin_cos();
            let (c, s) = (c as f32, s as f32);
            for i in (k..n).step_by(len) {
                let h = i + len / 2;
                let (x, y) = (re[h] * c - im[h] * s, re[h] * s + im[h] * c);
                (re[h], im[h]) = (re[i] - x, im[i] - y);
                re[i] += x;
                im[i] += y;
            }
        }
        len <<= 1;
    }
}

/// The part of a take with sound in it: long silences say nothing about whose voice it is.
pub fn voiced(audio: &[f32]) -> Vec<f32> {
    let block = RATE as usize / 20;
    let loud: Vec<f32> = audio.chunks(block).map(|c| (c.iter().map(|v| v * v).sum::<f32>() / c.len() as f32).sqrt()).collect();
    let mut order = loud.clone();
    order.sort_by(f32::total_cmp);
    let top = order.get(order.len() * 95 / 100).copied().unwrap_or(0.0);
    let bar = (top * 0.08).max(0.0004);
    // A block next to a loud one stays, so words keep their beginnings and ends.
    audio.chunks(block).enumerate().filter(|(i, _)| (i.saturating_sub(2)..=i + 2).any(|k| loud.get(k).is_some_and(|&v| v > bar))).flat_map(|(_, c)| c.iter().copied()).collect()
}

fn like(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// How close is close enough, from how alike the user's own samples are to each other: someone whose voice varies gets
/// more room. loose: 0 (strict) to 100 (very loose).
pub fn bar(samples: &[Vec<f32>], loose: f64) -> f32 {
    let own: Vec<f32> = samples.iter().enumerate().map(|(i, a)| samples.iter().enumerate().filter(|(j, _)| *j != i).map(|(_, b)| like(a, b)).fold(-1.0, f32::max)).collect();
    let typical = if own.len() > 1 { own.iter().sum::<f32>() / own.len() as f32 } else { 0.7 };
    let share = 0.80 - 0.48 * (loose.clamp(0.0, 100.0) / 100.0) as f32;
    (typical * share).clamp(0.12, 0.6)
}

#[derive(Default)]
pub struct WhoIs {
    session: Option<Session>,
    model: PathBuf,
    file: PathBuf,
    pub on: bool,
    /// Samples being taken: the next take's voice is kept instead of answered.
    pub learning: bool,
    loose: f64,
    samples: Vec<Vec<f32>>,
    fresh: Vec<Vec<f32>>,
    /// The last take looked at: its number, its voice, and how many seconds of speech it had.
    last: Option<(u64, Vec<f32>, f64)>,
    /// Why the last take couldn't be read, when it couldn't: ours to fix, not something they said wrong.
    broken: Option<String>,
}

impl WhoIs {
    pub fn set(&mut self, m: &Value) {
        let path = |k: &str| m.get(k).and_then(Value::as_str).map(PathBuf::from);
        if let Some(p) = path("model") {
            if p != self.model {
                self.session = None;
            }
            self.model = p;
        }
        if let Some(f) = path("file") {
            self.samples = std::fs::read_to_string(&f).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|v| serde_json::from_value(v["samples"].clone()).ok()).unwrap_or_default();
            self.file = f;
        }
        self.loose = m.get("loose").and_then(Value::as_f64).unwrap_or(55.0);
        self.on = m.get("on").and_then(Value::as_bool) == Some(true) && !self.samples.is_empty();
    }
    pub fn wanted(&self) -> bool {
        self.on || self.learning
    }
    fn voice_of(&mut self, audio: &[f32]) -> Result<Vec<f32>, String> {
        if self.session.is_none() {
            let env = onnx::environment()?;
            self.session = Some(Session::builder(&env).map_err(|e| e.to_string())?.commit_from_file(Path::new(&self.model)).map_err(|e| e.to_string())?);
        }
        let f = features(audio);
        let t = f.len() / MELS;
        let input = Tensor::from_array(([1, t, MELS], f)).map_err(|e| e.to_string())?;
        let out = self.session.as_mut().expect("made above").run(ort::inputs!["feats" => input]).map_err(|e| e.to_string())?;
        let (_, v) = out["embs"].try_extract_tensor::<f32>().map_err(|e| e.to_string())?;
        let n = v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);
        Ok(v.iter().map(|x| x / n).collect())
    }
    /// Takes in a finished take (on the reading thread).
    pub fn look(&mut self, take: u64, audio: &[f32]) {
        let sound = voiced(audio);
        let secs = sound.len() as f64 / RATE as f64;
        self.last = None;
        self.broken = None;
        if secs < 0.6 {
            return;
        }
        match self.voice_of(&sound[..sound.len().min(RATE as usize * 12)]) {
            Ok(v) => self.last = Some((take, v, secs)),
            Err(e) => {
                crate::log(&format!("whose voice: {e}"));
                self.broken = Some(e);
            }
        }
    }
    /// How alike that take is to the user, and the bar. None: not judged (off, too short, or it couldn't be read).
    pub fn score(&self, take: u64) -> Option<(f32, f32)> {
        let (t, v, secs) = self.last.as_ref()?;
        if !self.on || *t != take || *secs < ENOUGH {
            return None;
        }
        Some((self.samples.iter().map(|s| like(s, v)).fold(-1.0, f32::max), bar(&self.samples, self.loose)))
    }
    /// One sentence for learning. → what to tell the app.
    pub fn learn(&mut self, take: u64) -> Value {
        self.learning = false;
        match self.last.take() {
            Some((t, v, secs)) if t == take && secs >= 1.0 => {
                self.fresh.push(v);
                json!({ "type": "voiceid", "ok": true, "n": self.fresh.len(), "secs": (secs * 10.0).round() / 10.0 })
            }
            other => json!({ "type": "voiceid", "ok": false, "n": self.fresh.len(), "secs": other.map(|(_, _, s)| (s * 10.0).round() / 10.0), "broken": self.broken.take() }),
        }
    }
    pub fn begin(&mut self) {
        self.fresh.clear();
    }
    /// Keeps what was just learned: instead of the old samples, or beside them (a morning voice).
    pub fn keep(&mut self, add: bool) -> Value {
        if self.fresh.is_empty() {
            return json!({ "type": "voiceid", "saved": false });
        }
        if !add {
            self.samples.clear();
        }
        self.samples.append(&mut self.fresh);
        let extra = self.samples.len().saturating_sub(MOST_SAMPLES);
        self.samples.drain(..extra);
        let saved = std::fs::write(&self.file, json!({ "samples": self.samples }).to_string()).map_err(|e| crate::log(&format!("whose voice: couldn't save: {e}"))).is_ok();
        json!({ "type": "voiceid", "saved": saved, "count": self.samples.len() })
    }
    /// --test-who <model>: reads a made-up sound beside a running speech runtime, as the app does. → how many numbers came out.
    pub fn self_check(model: &str) -> Result<usize, String> {
        let _speech = onnx::environment()?;
        let mut w = WhoIs { model: PathBuf::from(model), ..Default::default() };
        let sound: Vec<f32> = (0..RATE as usize * 3).map(|i| (i as f32 * 0.05).sin() * (i as f32 * 0.0007).sin() * 0.3).collect();
        w.voice_of(&sound).map(|v| v.len())
    }
    pub fn forget(&mut self) {
        self.samples.clear();
        self.on = false;
        let _ = std::fs::remove_file(&self.file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fft_finds_a_tone() {
        let (mut re, mut im): (Vec<f32>, Vec<f32>) = ((0..512).map(|i| (2.0 * std::f32::consts::PI * 32.0 * i as f32 / 512.0).cos()).collect(), vec![0.0; 512]);
        fft(&mut re, &mut im);
        let big = (0..256).max_by(|&a, &b| (re[a].hypot(im[a])).total_cmp(&re[b].hypot(im[b]))).unwrap();
        assert_eq!(big, 32);
        assert!((re[32] - 256.0).abs() < 0.1);
    }

    #[test]
    fn a_varied_voice_gets_more_room() {
        let near = |a: f32| vec![a.cos(), a.sin()];
        let steady = bar(&[near(0.0), near(0.1), near(0.2)], 65.0);
        let varied = bar(&[near(0.0), near(1.0), near(2.0)], 65.0);
        assert!(varied < steady);
        assert!(bar(&[near(0.0), near(0.1)], 100.0) < bar(&[near(0.0), near(0.1)], 0.0));
        assert!(steady <= 0.6 && varied >= 0.12);
    }

    #[test]
    fn short_or_unread_takes_are_never_judged() {
        let mut w = WhoIs { on: true, samples: vec![vec![1.0, 0.0]], loose: 65.0, ..Default::default() };
        assert!(w.score(1).is_none());
        w.last = Some((1, vec![0.0, 1.0], 0.9));
        assert!(w.score(1).is_none());
        w.last = Some((1, vec![0.0, 1.0], 3.0));
        let (s, b) = w.score(1).unwrap();
        assert!(s < b);
        assert!(w.score(2).is_none());
        w.on = false;
        assert!(w.score(1).is_none());
    }

    #[test]
    fn silence_is_cut_but_words_stay() {
        let mut a = vec![0.0; RATE as usize * 3];
        (RATE as usize..RATE as usize * 2).for_each(|i| a[i] = (i as f32 * 0.3).sin() * 0.3);
        let v = voiced(&a).len() as f64 / RATE as f64;
        assert!((1.0..1.4).contains(&v), "{v}");
    }

    /// Against real voices: WHOIS_MODEL=<onnx> WHOIS_DIR=<folder with enroll/ and test/> (not in the repository).
    #[test]
    fn real_voices() {
        let (Ok(model), Ok(dir)) = (std::env::var("WHOIS_MODEL"), std::env::var("WHOIS_DIR")) else { return };
        onnx::set_path(None);
        // As in the app: the speech reader has made its own environment and session first, and keeps them.
        let first = onnx::environment().expect("first");
        let read = |p: String| crate::audio::read_wav(Path::new(&p)).unwrap().0;
        let who = |name: &str, n: usize| -> Vec<Vec<f32>> { (1..=n).map(|i| read(format!("{dir}/enroll/{name}-sr-{i}.wav"))).collect() };
        let mut w = WhoIs::default();
        w.set(&json!({ "model": model, "file": "/tmp/whois-test.json" }));
        for a in who("fangjun", 3) {
            w.look(1, &a);
            w.learn(1);
        }
        assert_eq!(w.keep(false)["count"], 3);
        w.set(&json!({ "model": model, "file": "/tmp/whois-test.json", "on": true }));
        let mut strangers = 0;
        for (n, me) in [("fangjun-test-sr-1", true), ("fangjun-test-sr-2", true), ("leijun-test-sr-1", false), ("leijun-test-sr-2", false), ("liudehua-test-sr-1", false), ("liudehua-test-sr-2", false)] {
            w.look(7, &read(format!("{dir}/test/{n}.wav")));
            let (s, b) = w.score(7).unwrap();
            println!("{n}: {s:.2} against {b:.2}");
            // The user always gets in. A stranger who sounds much alike may too: it's loose on purpose.
            assert!(!me || s >= b, "{n}");
            strangers += usize::from(!me && s < b);
        }
        drop(first);
        assert!(strangers >= 3, "{strangers} of 4 told apart");
    }
}
