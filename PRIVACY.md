# Privacy

Effective date: 10 November 2026

Jarvis is an open-source desktop app made by an individual developer. This page says, in plain words, what
data Jarvis handles and where it goes.

## The short version

- The developer runs no servers and collects nothing from you.
- There is no analytics or telemetry.
- Data leaves your computer only to services you choose to use, listed below.

## What leaves your computer, and where it goes

**The AI provider you sign in to** (Anthropic via Claude Code, OpenAI/ChatGPT, or a provider you add with an API
key) receives:

- your messages and the conversation so far
- a "live state" block: the date and time, your time zone, the name or title of the app and window in front,
  and the facts and commitments Jarvis has saved in memory
- screenshots or window text, when Jarvis looks at your screen to answer

**Fish Audio** or **Google** (Gemini), whichever you pick as the voice, receives the text of each reply to speak it, only if spoken replies are on. It uses your own key for that service (for Gemini, the Gemini key you added for the AI is used unless you save a separate one for the voice).

**GitHub** is used to check for and download updates, and to download a skill when you ask Jarvis to install one
(the link you gave, or the page it found for it). If you give it a key for a private page, that key is kept in the encrypted
store and sent only to GitHub.

**Grade Melon** (or your own copy of it), only if you use it, opens in a window of its own where you sign in yourself. That
site and its server handle your school password; Jarvis never sees or keeps it, and only takes the gradebook the site shows.
**Canvas**, only if you link it, receives the token you typed. Both are only read and kept on your computer. The AI gets
them only when you ask it something about school.

**The browser** in the dashboard goes to the sites you open, like any browser, and to the search engine you pick for what you
search. The small site pictures beside the tabs come from those sites too. It keeps its own sign-ins and history on your
computer, apart from everything else of Jarvis', and "Clear everything and sign out" in its settings removes them. Its ad blocker, uBlock Origin Lite, works on
your computer and sends nothing anywhere. Passwords you choose
to save are kept by the browser part of Windows (WebView2), encrypted for your Windows account; Jarvis can't read them. Sign-ins
that a site would drop when a browser closes are kept for a month. Jarvis doesn't look at what you browse: only when you ask him
about the page that's open does its text go to your AI provider, once, with that question. "Group for me" sends it the titles and
sites of the tabs that aren't in a group, never their full addresses or what's on them.

**Your webcam** is off until you switch it on, and runs only while the dashboard is open. Noticing that someone sat down
happens on your computer. A picture leaves it only when you ask Jarvis to look at something: that one goes to your AI
provider with the question. No pictures are kept.

**Your phone**, only if you switch it on under Settings, Phone. What you say on it goes to this PC through your own Tailscale
network, encrypted between the two devices, and is turned into text here; the recording is deleted as soon as it's read. Answers
come back the same way. Tailscale runs the network, so it knows which of your devices are connected, but not what is said. The
server listens on this PC only, refuses anyone Tailscale doesn't name, and answers only phones paired with a code. The phone keeps
the page itself, its pairing and whether his voice is on, and nothing that was said.

**Other screens**, only if you switch them on, get what you pick (schedule, to-dos, weather, lights; grades and the email count
are off to begin with) straight from your computer. It answers only devices on your home network that were paired with a code
shown on your computer, and you can remove one any time. The connection isn't encrypted, so use it on a network you trust.

**Virus scans** are done by Microsoft Defender on your computer. Jarvis only starts them and shows the result.

**Your lights** (Kasa) are switched directly over your own network. If you give your Kasa sign-in, it's kept with your other
keys and used only with the lights themselves.

**News** (the News tab, and the headline on Home when the dashboard opens) fetches public headline feeds from the outlets it lists, and from Google News for outlets without one, for
subjects you follow and for your town. When you open a story, its headlines and first lines go to your AI provider to be
compared (there's a switch under Sources). What you follow and have read stays on your computer; which side it leans is never
kept.

**The Edit tab** works on copies on your computer. A picture of what you're editing goes to your AI provider only when you ask
for something the app can't do by itself. The video maker (FFmpeg) is downloaded once from npm, the first time you need it.

**The world map** asks Wikipedia about a town when you click it.

**The Watch tab** opens streaming sites and JustWatch in your browser, with the title you typed. When you look for a film or
show, that title goes to Wikipedia and TVmaze, and covers load from them. Your lists, ratings and notes stay in
`Data/films.json` on your computer. Only when you ask for a pick do your ratings, the notes with them, your list and the mood
you typed go to your AI provider, and the titles it picks are looked up the same way. Adding a whole
series sends the name you typed, and sorting your list into categories sends the titles on it.

**The World view**, only if you download it, fetches public map, flight, ship, weather and camera data from the sources
it lists, and so shows them the places you look at.

**Hugging Face** is used once, on Windows and Linux, to download the speech model. The model that learns your voice comes from
**GitHub**, when you teach it. What it learns is a list of numbers in `Data/my-voice.json`, never a recording, and stays on
your computer; **Forget my voice** deletes it.

**Wikipedia** is used to fetch photos for photo cards, and websites' `favicon.ico` is fetched for source cards.

**Websites** that you or the agent open or fetch (for example with its `web_fetch` tool) receive the usual
request a browser would send.

**Search engines**: when the agent searches the web (its `web_search` tool) on a model from Anthropic, Anthropic
runs the search. On other providers, or when that search fails, the search words go to DuckDuckGo and, if it
doesn't answer, to Brave, Bing or Google.

**Connected apps and services (MCP servers)**: only the ones you ask Jarvis to connect, and only after you say yes.
When the agent uses one, it receives what that call needs (for example the text of an issue to create, or the
words to search for), plus any key you gave it. A remote server is run by that service; one that runs on your
computer can reach the internet like any program. Jarvis itself never sends your conversation, memory or files
to them on its own.

Each provider's own privacy policy applies to what is sent to it.

## Speech, microphone and screen

- **macOS:** speech is turned into text on your Mac by Apple's on-device recognizer. On Macs where on-device
  recognition isn't available, Apple's recognizer may use Apple's servers, under Apple's terms.
- **Windows and Linux:** speech is turned into text on your computer (Parakeet).
- The microphone is used only while you hold the talk keys (or, on Linux with Wayland, from your talk shortcut
  until you press it again or pause).
- **Wake word (macOS, off by default):** when you turn it on, the microphone stays open so Jarvis can hear
  "Hey Jarvis", and macOS shows its microphone dot the whole time. That audio is turned into text only on your Mac
  (it never starts on a Mac that would need Apple's servers). Nothing is kept or sent anywhere until you say the phrase;
  the log notes only when it heard speech and how close that came to the phrase, never what was said.
- **Memory sync (off by default):** if you choose a sync folder, Jarvis writes your reminders, commitments and
  remembered facts to `Jarvis Sync/<random id>.json` in it, so your other computer can read them. Everything in that
  folder is encrypted (AES-256-GCM) with a key made from a passphrase you type on each computer; the key is kept in
  your Keychain (macOS), with DPAPI (Windows) or in your keyring (Linux), and the passphrase itself isn't stored. Your
  sync service sees only encrypted files and random file names. Conversations, sign-ins and keys are never written
  there. Stop syncing in the panel to remove the key from this computer; the folder copy stays until you delete it.
- The screen is captured only when Jarvis answers something about your screen, or when you mark an area. On Linux
  with Wayland it's taken through your desktop's screenshot portal; the copy the portal saves is deleted right away.

## What's stored on your computer

Everything lives in one **Jarvis** folder in your home folder (`~/Roamies`, on Windows `%USERPROFILE%\Roamies`)
and stays on your computer:

| File or folder           | What's in it                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `Data/settings.json`     | your settings                                                                       |
| `Data/memory.json`       | facts Jarvis learned and your commitments                                          |
| `Data/sessions/`         | conversations (the newest 60 are kept)                                              |
| `Data/logs/`             | activity logs: tool names, timings, errors and short snippets of tool results (such as a line of window or page text); text you type into apps or files is reduced to its length; kept 7 days. The app's own logs (`sidekick.log`, `sidekick-voice.log`, `sidekick-guide.log`) are here too |
| `Data/usage.jsonl`       | token counts and timings only, never content                                       |
| `Data/jobs.json`         | your scheduled jobs (never synced to another computer)                             |
| `Data/mcp.json`          | your connections; their keys and tokens are kept with your other keys, not here   |
| `Data/models/`           | the speech model, on Linux (on Windows it's in `%LOCALAPPDATA%\Roamies\models`)    |
| `Skills/`                | the skills Jarvis learned or you installed, one folder each with its `SKILL.md`   |
| `Agents/`                | what background agents made                                                         |

Your AI sign-ins are in `~/.gg/auth.json` (on Windows, `%USERPROFILE%\.gg\auth.json`), shared with GG Coder.

Older versions kept Jarvis' data in `~/.gg/sidekick` and `~/.gg/sidekick.json`. The first launch after
updating copies it into `~/Roamies/Data` and leaves the old copy where it was, with a `MOVED.txt` note. You can
delete the old copy once you're happy everything came across.

**Save Diagnostics** (the panel's About page, or the tray icon's menu) writes one `roamies-diagnostics-….log` file to
your Downloads folder, only when you ask. It holds the logs above, your system and screen details, your microphones and
permission states, and your settings. Keys, tokens, email addresses, names, your home folder and user name are removed
first. Nothing is uploaded: it stays on your computer unless you choose to send it (for example by attaching it to a
GitHub issue).

Your Fish Audio key, your Gemini voice key and the keys for your connections are kept in the macOS Keychain, encrypted with DPAPI on Windows, or in your desktop's keyring
(through the Secret Service) on Linux.

You can see what Jarvis remembers on the panel's **Memory** page, and remove it with **Forget** or
**Forget Everything**. Learned skills, connections and scheduled jobs are on the **Abilities** page, under its
**Skills**, **Connections** and **Routines** tabs, each with **Remove**.

## Deleting everything

Follow the [Uninstall](README.md#uninstall) steps in the README.

## Children

Jarvis isn't made for children under 13 (or the minimum age in their country), and it doesn't ask about age.
Parents should supervise any use by children.

## Changes

Changes to this notice are made in this file on GitHub, so its history shows what changed and when.

## Questions

[Open an issue](https://github.com/jarvack/jarvis-0.2/issues).
