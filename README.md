<img src="docs/borman-industries.svg" alt="Borman Industries" width="420">

# Jarvis

A Borman Industries build: a voice assistant for Windows with a holographic dashboard. He talks, listens for his name, runs your windows and routines, and keeps an eye on your calendar, email and reminders.

## Get it

1. Open **Releases** on the right and download the newest `-setup.exe`.
2. If you have Roamies installed, quit it and uninstall it first (your settings, keys and memory stay in the `Roamies` folder in your home folder).
3. Run the installer. Windows may say it doesn't know the publisher: **More info**, then **Run anyway**.

After that he updates himself: dashboard, Settings, Updates.

## Say

- "Hey Jarvis, minimize Opera GX" · "put Discord on the left" · "minimize everything"
- "When I say daddy's home, play my evening playlist, open Opera GX and welcome me back"
- "Pause" · "next song" · "turn it down" · "study mode"
- "What do I need on a 50 point all-task to get an A in Gov?" · "what's due this week?"
- "Text Mauricio I'm on my way" · "summarize my texts" · "scan for viruses" · "call me boss"
- "Lights off" · "turn on the desk lamp" · "what am I holding?"
- "What's the news?" · "editing mode", then "crop it to a square", "cut the first five seconds", "make it warmer"
- "Show me flights over Tokyo" · resting your mouse on something: "explain this"
- "Open the dashboard" · "show me the solar system" · "brief me" · "stop"

## Texts and calls

Apple lets no Windows app into Messages, so this works through Microsoft Phone Link (Windows 11, Bluetooth). Open Phone Link, choose iPhone and pair it. On the iPhone, under Settings, Bluetooth, the ⓘ beside the PC, turn on Show Notifications, Sync Contacts and Share System Notifications. Then switch it on in the Texts tab. One person at a time: no group chats, photos or older texts.

## Changing him

Every push to `main` builds, tests and releases a new version (`.github/workflows/build.yml`). It needs one repository secret, `TAURI_SIGNING_PRIVATE_KEY`. Keep the key file safe: without it, installed copies can't update.

To build on your own PC you need Rust, Node 24 and Git Bash: `cd showcase/tauri/sidecar && npm ci && npm test`, then `cd .. && ./build.sh`. [AGENTS.md](AGENTS.md) explains the code.

## Credit and license

Built on [Roamies](https://github.com/KenKaiii/Roamies) by [Ken Kai](https://www.youtube.com/@kenkaidoesai), who made the desktop buddy, voice and agent underneath. [AGPL-3.0](LICENSE), like the original; if you share copies, share the source too. The World tab runs [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) by Bilawal Sidhu (MIT), unmodified. Other components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Not affiliated with or endorsed by Marvel, Disney or Anthropic.
