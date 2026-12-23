// Which player and how loud: the plain parts of media.rs, tested without Windows.

/// Letters and digits only, lower case: "Opera GX" and "OperaSoftware.OperaGXWebBrowser.123" meet in the middle.
fn flat(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// Whether a player (its app id, as Windows gives it) is the one they named.
pub fn is_player(id: &str, name: &str) -> bool {
    let (id, name) = (flat(id), flat(name));
    let name = name.strip_suffix("exe").unwrap_or(&name);
    name.len() > 1 && (id.contains(name) || (name == "edge" && id.contains("msedge")))
}

/// Whether an app making sound is the one behind a player Windows lists. Never Jarvis' own voice (WebView2 plays it).
pub fn plays(id: &str, app: &str, exe: &str) -> bool {
    let stem = exe.rsplit(['\\', '/']).next().unwrap_or(exe);
    let stem = stem.strip_suffix(".exe").unwrap_or(stem);
    if stem.eq_ignore_ascii_case("msedgewebview2") || stem.to_lowercase().starts_with("roamies") {
        return false;
    }
    is_player(id, stem) || is_player(id, app)
}

/// Which players a word acts on. players: (id, playing, can). Pausing means everything that's playing; anything else
/// goes to one: the named one, else the one playing, else the one Windows calls current, else the first.
pub fn pick(word: &str, app: Option<&str>, players: &[(String, bool)], current: Option<usize>) -> Vec<usize> {
    let mine: Vec<usize> = (0..players.len()).filter(|&i| app.is_none_or(|a| is_player(&players[i].0, a))).collect();
    let playing: Vec<usize> = mine.iter().copied().filter(|&i| players[i].1).collect();
    if word == "pause" || word == "stop" {
        return playing;
    }
    playing.first().copied().or(current.filter(|c| mine.contains(c))).or(mine.first().copied()).into_iter().collect()
}

/// "40", "+10" or "-15" from where it is now (both 0 to 100). None: not a volume.
pub fn volume(word: &str, now: i32) -> Option<i32> {
    let n: i32 = word.trim_start_matches('+').parse().ok()?;
    Some(if word.starts_with(['+', '-']) { now + n } else { n }.clamp(0, 100))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn players_by_name() {
        assert!(is_player("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Spotify"));
        assert!(is_player("Spotify.exe", "spotify"));
        assert!(is_player("OperaSoftware.OperaGXWebBrowser.1", "Opera GX"));
        assert!(is_player("MSEdge", "edge"));
        assert!(!is_player("Chrome", "Spotify"));
        assert!(!is_player("Spotify.exe", ""));
    }

    #[test]
    fn only_what_plays_is_turned_down() {
        assert!(plays("Spotify.exe", "Spotify", "Spotify.exe"));
        assert!(plays("OperaSoftware.OperaGXWebBrowser.1", "Opera GX Internet Browser", "C:\\x\\opera.exe"));
        assert!(!plays("Spotify.exe", "Discord", "Discord.exe"));
        assert!(!plays("MSEdge", "Microsoft Edge WebView2", "msedgewebview2.exe"));
    }

    #[test]
    fn the_right_player() {
        let p = vec![("Chrome".to_string(), false), ("Spotify.exe".to_string(), true), ("VLC".to_string(), true)];
        assert_eq!(pick("pause", None, &p, Some(0)), vec![1, 2]);
        assert_eq!(pick("next", None, &p, Some(0)), vec![1]);
        assert_eq!(pick("play", Some("chrome"), &p, Some(1)), vec![0]);
        assert_eq!(pick("next", Some("tidal"), &p, Some(0)), Vec::<usize>::new());
        let quiet = vec![("Chrome".to_string(), false), ("Spotify.exe".to_string(), false)];
        assert_eq!(pick("play", None, &quiet, Some(1)), vec![1]);
        assert_eq!(pick("play", None, &quiet, None), vec![0]);
        assert!(pick("pause", None, &quiet, Some(1)).is_empty());
    }

    #[test]
    fn volumes() {
        assert_eq!(volume("40", 10), Some(40));
        assert_eq!(volume("+10", 95), Some(100));
        assert_eq!(volume("-15", 10), Some(0));
        assert_eq!(volume("250", 10), Some(100));
        assert_eq!(volume("loud", 10), None);
    }
}
