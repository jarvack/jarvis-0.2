// Talking over Jarvis. While he speaks, the mic hears him too (through the speakers), and rooms are noisy, so loudness
// alone must never stop him. Instead what's heard is read as words, the words he is saying himself are taken out, and he
// stops only once enough words of someone else's are left (the "Words before he stops" setting), or one that means stop.

/// Lower-case words, letters and digits only.
pub fn tokens(text: &str) -> Vec<String> {
    text.split_whitespace()
        .map(|w| w.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect::<String>())
        .filter(|w| !w.is_empty())
        .collect()
}

/// The same word, allowing one letter's difference in longer ones (the recogniser mishears speakers a little).
fn alike(a: &str, b: &str) -> bool {
    if a == b {
        return true;
    }
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    if a.len().min(b.len()) < 4 || a.len().abs_diff(b.len()) > 1 {
        return false;
    }
    let same = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let tail = a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x == y).count();
    same + tail + 1 >= a.len().max(b.len())
}

/// Which heard words are his own: they come next to each other in what he's saying, too.
fn echo(heard: &[String], said: &[String]) -> Vec<bool> {
    let mut out = vec![false; heard.len()];
    for i in 0..heard.len().saturating_sub(1) {
        if said.windows(2).any(|s| alike(&heard[i], &s[0]) && alike(&heard[i + 1], &s[1])) {
            out[i] = true;
            out[i + 1] = true;
        }
    }
    // One odd word between his own words is his too, misheard; so is a lone word he does say.
    for i in 0..heard.len() {
        let near = |j: Option<usize>| j.and_then(|j| out.get(j)).copied();
        let (before, after) = (near(i.checked_sub(1)), near(Some(i + 1)));
        if !out[i] && ((before == Some(true) && after == Some(true)) || (heard.len() == 1 && said.iter().any(|s| alike(&heard[i], s)))) {
            out[i] = true;
        }
    }
    out
}

const STOP: &[&str] = &["stop", "jarvis", "wait", "enough", "quiet", "pause", "silence"];

/// Where in the heard words someone else starts talking for `need` words in a row, or says a stop word. `need` 0: only a
/// stop word counts.
pub fn starts(heard: &str, said: &str, need: usize) -> Option<usize> {
    let (h, s) = (tokens(heard), tokens(said));
    let mine = echo(&h, &s);
    let mut run = 0;
    for i in 0..h.len() {
        if mine[i] {
            run = 0;
            continue;
        }
        run += 1;
        if STOP.contains(&h[i].as_str()) && !s.iter().any(|w| alike(w, &h[i])) {
            return Some(i + 1 - run);
        }
        if need > 0 && run >= need {
            return Some(i + 1 - run);
        }
    }
    None
}

/// What was heard without his own words at the front of it.
pub fn strip(heard: &str, said: &str) -> String {
    let (h, s) = (tokens(heard), tokens(said));
    let mine = echo(&h, &s);
    let Some(last) = mine.iter().rposition(|&m| m) else { return heard.to_string() };
    // Only as far as his words reach in one go from the front: later matches are them quoting him.
    let first_other = mine.windows(2).position(|w| !w[0] && !w[1]).unwrap_or(mine.len());
    let cut = mine[..first_other.min(last + 1)].iter().rposition(|&m| m).map_or(0, |i| i + 1);
    let mut n = 0;
    heard
        .split_whitespace()
        .filter(|w| {
            if w.chars().any(char::is_alphanumeric) {
                n += 1;
            }
            n > cut
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    const SAID: &str = "Good evening, sir. The weather tomorrow looks clear, with a high of fifty two degrees.";

    #[test]
    fn his_own_voice_never_stops_him() {
        for heard in ["good evening sir the weather tomorrow", "Weather tomorow looks clear with a hi of fifty two", "sir the feather tomorrow looks clear", "evening", ""] {
            assert_eq!(starts(heard, SAID, 2), None, "{heard}");
        }
    }

    #[test]
    fn someone_talking_over_him_does() {
        assert_eq!(starts("the weather tomorrow what about on friday", SAID, 3), Some(3));
        assert_eq!(starts("actually never mind that", SAID, 3), Some(0));
        assert_eq!(starts("uh huh", SAID, 3), None, "too few words");
    }

    #[test]
    fn a_stop_word_is_enough() {
        assert_eq!(starts("the weather tomorrow stop", SAID, 5), Some(3));
        assert_eq!(starts("jarvis", SAID, 0), Some(0));
        assert_eq!(starts("tell me about something else please", SAID, 0), None, "0: stop words only");
        assert_eq!(starts("please wait a moment", "One moment, please wait a moment.", 0), None, "his own wait");
    }

    #[test]
    fn what_they_said_comes_without_his_words() {
        assert_eq!(strip("The weather tomorrow looks clear, what about Friday?", SAID), "what about Friday?");
        assert_eq!(strip("What about Friday?", SAID), "What about Friday?");
        assert_eq!(strip("looks clear with", SAID), "");
    }
}
