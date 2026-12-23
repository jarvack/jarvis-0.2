// Modes: how Jarvis behaves for a while. Study helps him work things out and guards the time; Game keeps out of the way;
// Quiet says nothing out loud. One at a time, by voice ("study mode", "exit game mode") or from the Routines tab, and
// each can also start one of the user's routines.
export const MODES = {
  study: { name: 'Study', on: 'Study mode, sir. I’ll keep the distractions in check.', off: 'Study mode off. Well done.', about: 'Keeps an eye on distractions for 45 minutes, holds back news, and coaches you to the answer instead of handing it over.', line: "Study mode is on: act as a patient tutor. For schoolwork, guide them one step at a time with a hint or a question, check their working, and give the whole answer only when they ask for it outright or have tried. Keep them on task." },
  game: { name: 'Game', on: 'Game mode. Good hunting, sir.', off: 'Game mode off. Welcome back.', about: 'One-line answers, no news, the dashboard closed and its effects off, so the PC is all for the game.', line: 'Game mode is on: they are playing. Answer in one short sentence unless asked for more, draw nothing on screen, and start nothing that would take focus from the game.' },
  quiet: { name: 'Quiet', on: 'Quiet mode. Not a word.', off: 'Speaking again, sir.', about: 'Nothing out loud, only text, and no news. For films, calls and late nights.', line: 'Quiet mode is on: keep replies short; they are shown, not spoken.' },
  edit: { name: 'Editing', on: 'Editing mode, sir. Tell me what to change.', off: 'Editing mode off.', about: 'Just you and the picture: the rest of the dashboard steps aside, news waits, and whatever you say is taken as an edit.', line: 'Editing mode is on: they are working on a photo or video in the Edit tab. Take what they say as edits unless it clearly is not, make them with the edit tool, and say what you did in a few words.' },
};
const ALIAS = { edit: 'edit', editing: 'edit', editor: 'edit', 'photo editing': 'edit', 'video editing': 'edit', study: 'study', studying: 'study', homework: 'study', focus: 'study', school: 'study', game: 'game', gaming: 'game', games: 'game', quiet: 'quiet', silent: 'quiet', movie: 'quiet', film: 'quiet', 'do not disturb': 'quiet' };
const NAMES = Object.keys(ALIAS).sort((a, b) => b.length - a.length).join('|');

/** Plain words → { do: 'mode', mode: 'study' | null }, or null. */
export function modeCommand(t) {
  let m = new RegExp(`^(?:(?:turn on|start|enter|switch to|go (?:in)?to|activate|enable|begin) )?(?:the )?(${NAMES}) mode(?: on)?$`).exec(t);
  if (m) return { do: 'mode', mode: ALIAS[m[1]] };
  m = new RegExp(`^(?:turn off|stop|exit|leave|end|disable|deactivate|quit|get out of) (?:the )?(?:(?:${NAMES}) )?mode$|^(?:the )?(?:${NAMES}) mode off$|^(?:normal|regular|default) mode$|^back to normal$`).exec(t);
  if (m) return { do: 'mode', mode: null };
  if (/^(?:i'm|i am) (?:going to |about to |gonna )?(?:study|do(?:ing)? (?:my )?homework|studying)(?: now)?$/.test(t)) return { do: 'mode', mode: 'study' };
  return null;
}
/** What he says about things by himself (a new grade, an update) waits while a mode is on. */
export const holdsNews = (mode) => mode in MODES;
