# Jarvis

A Borman Industries build: a voice assistant for Windows with a holographic dashboard. He talks, listens for his name, runs your windows and routines, and keeps an eye on your calendar, email and reminders.

## Get it

1. Open **Releases** on the right and download the newest `-setup.exe`.
2. If you have Roamies installed, quit it and uninstall it first (your settings, keys and memory stay in the `Roamies` folder in your home folder).
3. Run the installer. Windows may say it doesn't know the publisher: **More info**, then **Run anyway**.

After that he updates himself: dashboard, Settings, Updates.

## Say

- "Hey Jarvis, minimize Opera GX" · "put Discord on the left" · "minimize everything"
- "When I say daddy's home, open Spotify and Opera GX side by side and welcome me back"
- "Open the dashboard" · "show me the solar system" · "brief me" · "stop"

## Changing him

Every push to `main` builds, tests and releases a new version (`.github/workflows/build.yml`). It needs one repository secret, `TAURI_SIGNING_PRIVATE_KEY`. Keep the key file safe: without it, installed copies can't update.

To build on your own PC you need Rust, Node 24 and Git Bash: `cd showcase/tauri/sidecar && npm ci && npm test`, then `cd .. && ./build.sh`. [AGENTS.md](AGENTS.md) explains the code.

## Credit and license

Built on [Roamies](https://github.com/KenKaiii/Roamies) by [Ken Kai](https://www.youtube.com/@kenkaidoesai), who made the desktop buddy, voice and agent underneath. [AGPL-3.0](LICENSE), like the original; if you share copies, share the source too. Other components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Not affiliated with or endorsed by Marvel, Disney or Anthropic.
