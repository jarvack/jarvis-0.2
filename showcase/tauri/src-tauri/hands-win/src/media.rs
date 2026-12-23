// Music and volume: `roamies-hands media <word> [app]` and `roamies-hands volume <word> [app]`.
// Players are the ones Windows itself lists (the same list as the media keys and the volume pop-up): Spotify, browsers,
// Apple Music and most others. Nothing is clicked, and no window comes forward.
use crate::sound::{is_player, pick, volume as wanted};
use crate::win::proc_names;
use serde_json::{json, Value};
use std::thread::sleep;
use std::time::{Duration, Instant};
use windows::core::Interface;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eConsole, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDevice, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
};

fn playing(s: &Session) -> bool {
    s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).is_ok_and(|p| p == Status::Playing)
}

fn sessions() -> Result<(Vec<Session>, Option<usize>), String> {
    let m = Manager::RequestAsync().and_then(|a| a.join()).map_err(|e| format!("Windows didn't list the music players: {e}"))?;
    let list = m.GetSessions().map_err(|e| e.to_string())?;
    let all: Vec<Session> = (0..list.Size().unwrap_or(0)).filter_map(|i| list.GetAt(i).ok()).collect();
    let id = |s: &Session| s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default();
    let current = m.GetCurrentSession().ok().map(|c| id(&c)).and_then(|c| all.iter().position(|s| id(s) == c));
    Ok((all, current))
}

fn about(s: &Session) -> Value {
    let id = s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default();
    let mut o = json!({ "app": id, "playing": playing(s) });
    if let Ok(p) = s.TryGetMediaPropertiesAsync().and_then(|a| a.join()) {
        o["title"] = p.Title().map(|h| h.to_string()).unwrap_or_default().into();
        o["artist"] = p.Artist().map(|h| h.to_string()).unwrap_or_default().into();
    }
    o
}

/// The keyboard's own media key, for a player that isn't in Windows' list (or was only just opened).
fn key(vk: VIRTUAL_KEY) {
    let one = |up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, dwFlags: if up { KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP } else { KEYEVENTF_EXTENDEDKEY }, ..Default::default() } },
    };
    unsafe { SendInput(&[one(false), one(true)], std::mem::size_of::<INPUT>() as i32) };
}

/// status, play, pause, toggle, next, previous. wait: seconds to give a player that's still opening.
pub fn media(word: &str, app: Option<&str>, wait: u64) -> Result<Value, String> {
    let until = Instant::now() + Duration::from_secs(wait);
    let (all, hits) = loop {
        let (all, current) = sessions()?;
        let players: Vec<(String, bool)> = all.iter().map(|s| (s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default(), playing(s))).collect();
        let hits = pick(word, app, &players, current);
        if !hits.is_empty() || word == "status" || word == "pause" || Instant::now() >= until {
            break (all, hits);
        }
        sleep(Duration::from_millis(400));
    };
    if word == "status" {
        return Ok(json!({ "ok": true, "players": all.iter().filter(|s| app.is_none_or(|a| s.SourceAppUserModelId().is_ok_and(|h| is_player(&h.to_string(), a)))).map(about).collect::<Vec<_>>() }));
    }
    if hits.is_empty() {
        return match (word, app) {
            ("pause", _) => Ok(json!({ "ok": true, "action": word, "quiet": true })),
            // Just opened with nothing on: the play key reaches it once it's up.
            ("play", Some(a)) => {
                key(VK_MEDIA_PLAY_PAUSE);
                sleep(Duration::from_millis(1500));
                let now = sessions()?.0.iter().find(|s| playing(s) && s.SourceAppUserModelId().is_ok_and(|h| is_player(&h.to_string(), a))).map(about);
                now.map(|n| json!({ "ok": true, "action": "play", "now": n })).ok_or_else(|| format!("{a} is open, but it has nothing ready to play. Give me a playlist link and I'll start that."))
            }
            (_, Some(a)) => Err(format!("{a} isn't playing anything Windows can control. Open something in it first.")),
            // No player listed: the media key wakes the last one used, where that player supports it.
            (w, None) => {
                key(if w == "next" { VK_MEDIA_NEXT_TRACK } else if w == "previous" { VK_MEDIA_PREV_TRACK } else { VK_MEDIA_PLAY_PAUSE });
                sleep(Duration::from_millis(900));
                let now = sessions()?.0.iter().find(|s| playing(s)).map(about);
                now.map(|n| json!({ "ok": true, "action": w, "now": n })).ok_or_else(|| "No music player is open.".into())
            }
        };
    }
    let mut done = false;
    for &i in &hits {
        let s = &all[i];
        // Already playing: leave it alone (toggling would pause it).
        let r = match word {
            "play" if playing(s) => Ok(true),
            "play" => s.TryPlayAsync().and_then(|a| a.join()),
            "pause" => s.TryPauseAsync().and_then(|a| a.join()),
            "toggle" => s.TryTogglePlayPauseAsync().and_then(|a| a.join()),
            "next" => s.TrySkipNextAsync().and_then(|a| a.join()),
            "previous" => s.TrySkipPreviousAsync().and_then(|a| a.join()),
            _ => return Err(format!("I don't know the music action \"{word}\".")),
        };
        done |= r.unwrap_or(false);
    }
    if !done {
        return Err("The player didn't take that.".into());
    }
    if word == "play" {
        for _ in 0..10 {
            if playing(&all[hits[0]]) {
                break;
            }
            sleep(Duration::from_millis(150));
        }
        if !playing(&all[hits[0]]) {
            return Err("The player has nothing ready to play.".into());
        }
    } else {
        sleep(Duration::from_millis(350)); // a new track's name takes a moment
    }
    Ok(json!({ "ok": true, "action": word, "now": about(&all[hits[0]]) }))
}

fn speakers() -> windows::core::Result<IMMDevice> {
    unsafe {
        let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        e.GetDefaultAudioEndpoint(eRender, eConsole)
    }
}

/// One app's own volume, as in Windows' volume mixer.
fn app_volumes(name: &str) -> windows::core::Result<Vec<ISimpleAudioVolume>> {
    let mut out = vec![];
    unsafe {
        let m: IAudioSessionManager2 = speakers()?.Activate(CLSCTX_ALL, None)?;
        let list = m.GetSessionEnumerator()?;
        for i in 0..list.GetCount()? {
            let Ok(s) = list.GetSession(i) else { continue };
            let pid = s.cast::<IAudioSessionControl2>().and_then(|c| c.GetProcessId()).unwrap_or(0);
            if pid == 0 {
                continue;
            }
            let (app, exe) = proc_names(pid);
            if is_player(&app, name) || is_player(&exe, name) {
                out.push(s.cast()?);
            }
        }
    }
    Ok(out)
}

/// get, mute, unmute, or a level: "40", "+10", "-10" (0 to 100). With an app: that app's own.
pub fn volume(word: &str, app: Option<&str>) -> Result<Value, String> {
    let bad = |e: windows::core::Error| format!("I couldn't reach the speakers: {e}");
    let none = std::ptr::null();
    let pct = |v: f32| (v * 100.0).round() as i32;
    unsafe {
        if let Some(a) = app {
            let list = app_volumes(a).map_err(bad)?;
            let Some(first) = list.first() else { return Err(format!("{a} isn't making any sound, so it has no volume to change yet.")) };
            let now = pct(first.GetMasterVolume().map_err(bad)?);
            let level = match word {
                "get" => now,
                "mute" | "unmute" => {
                    for v in &list {
                        v.SetMute(word == "mute", none).map_err(bad)?;
                    }
                    now
                }
                w => {
                    let Some(n) = wanted(w, now) else { return Err("That isn't a volume.".into()) };
                    for v in &list {
                        v.SetMute(false, none).and_then(|()| v.SetMasterVolume(n as f32 / 100.0, none)).map_err(bad)?;
                    }
                    n
                }
            };
            return Ok(json!({ "ok": true, "app": a, "volume": level, "was": now, "muted": first.GetMute().is_ok_and(|m| m.as_bool()) }));
        }
        let v: IAudioEndpointVolume = speakers().and_then(|d| d.Activate(CLSCTX_ALL, None)).map_err(bad)?;
        let now = pct(v.GetMasterVolumeLevelScalar().map_err(bad)?);
        let level = match word {
            "get" => now,
            "mute" | "unmute" => {
                v.SetMute(word == "mute", none).map_err(bad)?;
                now
            }
            w => {
                let Some(n) = wanted(w, now) else { return Err("That isn't a volume.".into()) };
                if n > 0 {
                    v.SetMute(false, none).map_err(bad)?;
                }
                v.SetMasterVolumeLevelScalar(n as f32 / 100.0, none).map_err(bad)?;
                n
            }
        };
        Ok(json!({ "ok": true, "volume": level, "was": now, "muted": v.GetMute().is_ok_and(|m| m.as_bool()) }))
    }
}

/// Turns what's playing down while they talk, each app by itself in Windows' mixer. → what to put back, for `unduck`.
/// Only apps Windows lists as playing music or video: never a call, a game or Jarvis' own voice.
pub fn duck(share: f32) -> Result<Value, String> {
    let ids: Vec<String> = sessions()?.0.iter().filter(|s| playing(s)).filter_map(|s| s.SourceAppUserModelId().ok()).map(|h| h.to_string()).collect();
    let mut saved = vec![];
    if !ids.is_empty() {
        each_session(|pid, app, exe, v| unsafe {
            if ids.iter().any(|id| crate::sound::plays(id, &app, &exe)) {
                let now = v.GetMasterVolume().unwrap_or(1.0);
                if now > 0.02 && v.SetMasterVolume(now * share, std::ptr::null()).is_ok() {
                    saved.push(json!([pid, now]));
                }
            }
        })
        .map_err(|e| e.to_string())?;
    }
    Ok(json!({ "ok": true, "saved": saved }))
}

/// Puts back what duck turned down, unless the user has moved it themselves since.
pub fn unduck(saved: &str, share: f32) -> Result<Value, String> {
    let list: Vec<(u32, f32)> = serde_json::from_str(saved).map_err(|e| e.to_string())?;
    each_session(|pid, _, _, v| unsafe {
        if let Some((_, was)) = list.iter().find(|(p, _)| *p == pid) {
            let now = v.GetMasterVolume().unwrap_or(1.0);
            if (now - was * share).abs() < 0.03 {
                let _ = v.SetMasterVolume(was.clamp(0.0, 1.0), std::ptr::null());
            }
        }
    })
    .map_err(|e| e.to_string())?;
    Ok(json!({ "ok": true }))
}

fn each_session(mut f: impl FnMut(u32, String, String, ISimpleAudioVolume)) -> windows::core::Result<()> {
    unsafe {
        let m: IAudioSessionManager2 = speakers()?.Activate(CLSCTX_ALL, None)?;
        let list = m.GetSessionEnumerator()?;
        for i in 0..list.GetCount()? {
            let Ok(s) = list.GetSession(i) else { continue };
            let pid = s.cast::<IAudioSessionControl2>().and_then(|c| c.GetProcessId()).unwrap_or(0);
            if pid != 0 {
                let (app, exe) = proc_names(pid);
                f(pid, app, exe, s.cast()?);
            }
        }
    }
    Ok(())
}
