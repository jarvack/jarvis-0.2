# AGENTS.md

Roamies: a Tauri 2 desktop app (Rust shell in `showcase/tauri/src-tauri`), a Node sidecar that runs the
agent (`showcase/tauri/sidecar`), shared browser JS in `showcase/roamies`, macOS Swift helpers built by
`src-tauri/build.rs`, and two Windows helpers built by `build.sh` for Windows targets: voice
(`src-tauri/voice-win`, Rust + Parakeet; `--transcribe <wav>` and `--test-audio <wav>` test speech without a
Windows PC, see the top of its `main.rs`) and hands (`src-tauri/hands-win`, the twin of `hands/main.swift`: same
commands and JSON, over Win32, UI Automation and Windows OCR). Only hands-win's `logic.rs` builds off Windows, so
`cargo test` there runs its checks anywhere; `roamies-hands --smoke` drives Notepad on a real Windows desktop (CI).
From a Mac, `cargo xwin check --target x86_64-pc-windows-msvc` type-checks the Windows code with the real SDK.

Linux (beta) uses the same voice helper (`voice-win` builds for Linux too: ALSA mic, talk keys over X11, and a
`toggle` command for `roamies --talk` on Wayland). Its hands helper, `src-tauri/hands-linux/roamies-hands`, is a
Python script for Hyprland only (Hyprland, AT-SPI, ydotool; its README lists what it needs): the sidecar offers its
tools only when `HYPRLAND_INSTANCE_SIGNATURE` is set, and `roamies-hands selftest-safety` (run in CI) checks its
`HANDS_OFF` list. The shell code is `src-tauri/src/linux.rs`: every window is an X11 window (`GDK_BACKEND=x11` on
Wayland, through XWayland), the overlay lets clicks through by region (the page reports its click areas, `host.js` →
`set_hit_rects`) instead of following the cursor, and screenshots, copying, Open at Login and AppImage-only updates
live there. On a Wayland compositor with layer-shell (Hyprland, not GNOME) the overlay runs instead in
`roamies-overlay` (`src-tauri/src/bin/roamies-overlay.rs`), a GTK layer-shell host that loads the same
`dist/desktop.html` and talks to the app over stdin/stdout. The app falls back to the X11 overlay when the host or
`dist` is missing, the compositor has no layer-shell, or the host fails three times. The host covers one monitor,
and Esc-to-hide isn't wired there yet. Debug aids: `ROAMIES_TRACE=1` prints the overlay's click areas, and in debug
builds `ROAMIES_TEST_AUDIO=<wav>` stands in for the microphone.

## Commands

```sh
cd showcase/tauri/sidecar && npm ci     # install sidecar deps
npm test                                # sidecar tests (reply stream, storage, pointing, safety, voice model download)
npm run build                           # bundle the sidecar into dist/
cd .. && ./build.sh dev                 # web files + sidecar + debug `cargo build`
./build.sh                              # release bundle for this OS (signs on macOS if a Developer ID is in the keychain)
```

There is no linter configured yet.

Releases: every push to `main` runs `.github/workflows/build.yml` (Windows only): tests, a signed installer, a silent
install, and a published release with `latest.json`, versioned 0.5.<run number>. The update address is set there too.

## This fork (Jarvis)

- `showcase/world`: God's Eye View for the World tab. `upstream.json` pins the commit; `pack.mjs` builds it, `server.mjs` runs it, `publish.mjs` puts it on its own release. To update it, change the commit and push. The app takes only the file whose SHA-256 the build wrote (`sidecar/world.json`, never committed).
- School is `sidecar/grades.mjs` (the sums and recommendations, tested), `studentvue.mjs` (reads a gradebook), `canvas.mjs` and
  `school.mjs`. Grades come from the window in `src-tauri/src/grades.rs`, where the user signs in to Grade Melon: only the
  gradebook is taken, never what they type. Everything there is read only and stays so.
- `sidecar/kasa.mjs`: lights (home addresses only). `notices.mjs`: what he brings up himself, by rules, no AI. `pcstatus.mjs`.
  `voice-win/src/whois.rs`: whose voice it is; prefer letting a stranger through to turning the user away.
- The phone: `sidecar/phone.mjs` (listens on 127.0.0.1 only, reached through Tailscale Serve; requests must carry Tailscale's login
  header, so Funnel stays refused; keep both), `phone/` (the page), `dashboard/phone.js` (the setup). A phone request runs inside
  `asker` (AsyncLocalStorage) in sidekick.mjs, which is how `ui()` knows to send its answer there. Its sound is read by the voice
  helper's `read` command.
- Other screens: `sidecar/hub.mjs` (home network only, paired by code, view only; keep it so), `hubdb.mjs` (its SQLite file: add a
  step to `STEPS`, never change an old one), `screen/index.html` (the page) and `dashboard/screens.js` (the settings).
- `sidecar/protect.mjs`: Microsoft Defender, by fixed scripts; paths go in the environment. `address.mjs`: what he calls the
  user; app lines say ", sir" and it fills in the rest. `wakename.mjs` and `voice-win/src/wake.rs`: names that wake him.
- News is `sidecar/news.mjs` with `dashboard/news.js`. Keep as many left-leaning outlets as right-leaning ones, take leans only
  from a published rating, and never let lean affect the order (both are tested). `edits.mjs` (what an edit is, and the FFmpeg
  command), `studio.mjs` (files and a local server for the page) and `dashboard/edit.js`: originals are never written to.
- `dashboard/camera.js`: the webcam, off by default, never recorded. `dashboard/watch.js`: links to licensed services only. Music is `music.mjs` with `hands-win/src/media.rs`; modes are `modes.mjs`.
- `showcase/dashboard`: the dashboard window. `app.js` (tabs), `home.js` (Home: glass sheets that are dragged about) round `mind.js` (the mind, its own WebGL canvas), `scenes.js` (the other 3D), `map.js`, `logo.js`. Its look is settled with the user: near black with a little blue light, rounded surfaces with a soft shine from above (`glass.css`, loaded last), Saira with Michroma for headings and big figures, cyan and white, no orange, his own boot logo. He finds it congested easily: few surfaces, lots of room, nothing boxed inside a box. Cut corners, thick 3D blocks and a hard reflection line were all tried and turned down. Don't restyle it unasked. It only draws; the
  sidecar sends `{type:'dash'}` state and checks every action in `onDash` (sidekick.mjs). `dash.mjs` lists the settings.
- The browser: `dashboard/tabs.js` (tabs and groups, only data, tested), `dashboard/browser.js` (draws them) and `src-tauri/src/web.rs`: each open tab is a child window of the dashboard's with its own data folder, laid over `.web-stage`, so nothing of ours can be drawn over a page: put it beside. Web pages must never reach a command (Tauri refuses outside addresses; `web` also checks who calls). Only `web_page` reads a page, when he's asked. The ad blocker is uBlock Origin Lite, unmodified, at the commit in `fetch-ublock.sh` (bump it for fresh lists); `shield` in `web.rs` sets it. Saved passwords are WebView2's own (never read, log or pass them on). `sidecar/tabsort.mjs` is "Group for me". His own calendar events repeat by `store.mjs`' rules (`times` in `calendar.mjs`). `JARVIS_WEB_TEST` is CI's check of it on a real Windows (build.yml).
- `dashboard/pages.css` is where things go on each tab; `dash.css` is the base and `glass.css` the finish. Every tab fills the window and scrolls inside its columns.
- Updates from a private repository: `sidecar/source.mjs` finds the release files with the user's read-only key (encrypted store, sent only to api.github.com) and `update()` in `main.rs` uses them; without a key it's the public page as before. CI checks for an update with a key on every build: never ship with that failing.
- The Watch tab: `sidecar/films.mjs` (want list, the log where every viewing is kept and the first is never overwritten, lookups on Wikipedia for films and TVmaze for shows, picks, whole series and sorting into categories as one small model call each; a title is in one category at most, and a series keeps both its release and its story order), `dashboard/watch.js`. Covers may only come from those two hosts. CI's "Film lookup" note says when a lookup changed.
- The 3D printer section: `sidecar/printer.mjs` (copies of models, filament, the log), served by `studio.mjs`'s local server; `dashboard/mesh.js` reads STL, OBJ and 3MF in the page and measures them, `print.js` shows them. It opens the user's slicer and never talks to a printer. `scenes.js`'s `model` has `turn` and `zoom` for moving it by hand gestures later.
- `sidecar/wit.mjs`: the sarcasm meter (one line of the prompt). Told only to stop, he goes quiet and nothing listens (`only_stop` in `barge.rs`, `voice_hush`); "wait" keeps listening (`justWait` in `live.mjs`).
- `sidecar/quick.mjs` (commands done without the AI), `routines.mjs`, `lists.mjs`, `calendar.mjs`, `mail.mjs`,
  `weather.mjs`, `costs.mjs`; tested in `test/jarvis.test.mjs`. Update `costs.mjs` when Claude's prices change.
- `hands-win/src/manage.rs` and `place.rs`: window control. `voice-win/src/boost.rs`: mic boost. `barge.rs`: talking over him.
- The data folder, program names and `com.kenkai.roamies` keep their old names so existing settings carry over.

## Rules

- Every tool that touches files, commands, URLs or other apps goes through `showcase/tauri/sidecar/safety.mjs`
  (tested in `test/safety.test.mjs`); the hands helpers also refuse to type or click in the apps in `HANDS_OFF`
  (by bundle id in `hands/main.swift`, by program name in `hands-win/src/logic.rs`, by program or window class in
  `hands-linux/roamies-hands`).
  Add a test case with every rule change.
- In-app updates read `latest.json` from the newest published release, signed with the key in the
  `TAURI_SIGNING_PRIVATE_KEY` secret. Keep `plugins.updater.pubkey` in `tauri.conf.json` matching it.

- CI lives in `.github/workflows/build.yml` and must stay green.
- Never commit with `--no-verify`.
- Never commit experiments (prototypes, test pages, design tools). They stay local and are listed in `.git/info/exclude`; check `git status` before every commit.
- Never commit secrets (Apple ID passwords, certificates, `~/.gg/auth.json`); signing credentials go in GitHub Actions secrets.
