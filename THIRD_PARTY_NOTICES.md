# Third-party notices

Jarvis is a modified version of [Roamies](https://github.com/KenKaiii/Roamies) by Ken Kai (changed December 2026) and is licensed under [AGPL-3.0](LICENSE). It builds on the components below, each under its own license.

| Component | How it's used | License |
| --------- | ------------- | ------- |
| [Tauri](https://tauri.app) 2 (`tauri`, `tauri-build`) and plugins `tauri-plugin-single-instance`, `tauri-plugin-updater` | desktop shell, see `showcase/tauri/src-tauri/Cargo.toml` | MIT OR Apache-2.0 |
| [Node.js](https://nodejs.org) v24.22.2 | bundled runtime for the sidecar (version in `showcase/tauri/sidecar/fetch-node.sh`) | MIT |
| [@kenkaiiii/gg-agent](https://github.com/KenKaiii/gg-framework), gg-ai, gg-core, gg-engine 8.3.0 | agent framework in the sidecar | AGPL-3.0-only |
| [zod](https://zod.dev) 4.6.7 | schema validation in the sidecar | MIT |
| [@anthropic-ai/claude-agent-sdk](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) 0.3.337 | Claude sign-in support in the sidecar | Proprietary: "© Anthropic PBC. All rights reserved. Use is subject to the Legal Agreements outlined here: https://code.claude.com/docs/en/legal-and-compliance." (not open source) |
| Claude Code | downloaded at sign-in with Claude, not bundled | Anthropic's terms |
| [Saira](https://github.com/Omnibus-Type/Saira) and [Michroma](https://github.com/googlefonts/Michroma-font) fonts | text on the dashboard, the panel and the phone page | SIL Open Font License 1.1, texts in `showcase/dashboard/fonts/` |
| [Doto](https://github.com/oliverlalan/Doto), [Martian Mono](https://github.com/evilmartians/mono) and [Readex Pro](https://github.com/ThomasJockin/readexpro) (its Arabic letters, for replies in Arabic) fonts | text in the app | SIL Open Font License 1.1, texts in `showcase/onboarding/fonts/` |
| [Natural Earth](https://www.naturalearthdata.com) 1:110m countries | country outlines for map cards (`showcase/roamies/world.js`) and their names (`showcase/tauri/sidecar/countries.mjs`) | Public domain |
| [NVIDIA Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), [ONNX export by istupakov](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx) | Windows speech model, downloaded at setup, not bundled | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Microsoft Visual C++ runtime (`msvcp140.dll`, `msvcp140_1.dll`, `vcruntime140.dll`, `vcruntime140_1.dll`) | installed beside the Windows helpers, which need it | Microsoft Visual Studio redistributable code terms |
| [parakeet-rs](https://github.com/altunenes/parakeet-rs) 0.4.4 | runs the speech model in the Windows voice helper | MIT OR Apache-2.0 |
| [ONNX Runtime](https://onnxruntime.ai) 1.31.0, Microsoft's build (`onnxruntime.dll`, `libonnxruntime.so`, from the `Microsoft.ML.OnnxRuntime` NuGet package; version in `showcase/tauri/fetch-onnxruntime.sh`) | bundled on Windows and Linux; the voice helper loads it to run the speech model | MIT, © Microsoft Corporation |
| [three.js](https://threejs.org) r169 | the dashboard's 3D, in `showcase/dashboard/vendor/` | MIT |
| [MapLibre GL JS](https://maplibre.org) 4.7.1 | the dashboard's map, in `showcase/dashboard/vendor/` | BSD-3-Clause |
| [OpenFreeMap](https://openfreemap.org), [OpenMapTiles](https://openmaptiles.org), [OpenStreetMap](https://www.openstreetmap.org/copyright) | map tiles, fetched when the map is open | ODbL data; credited on the map |
| [world-atlas](https://github.com/topojson/world-atlas) 2.0.2 (Natural Earth) | the globe's outlines | ISC; data public domain |
| [mendeleev](https://github.com/lmmentel/mendeleev), [RDKit](https://www.rdkit.org) | worked out the element figures and molecule shapes in `showcase/dashboard/data/` | MIT; BSD-3-Clause |
| [WeSpeaker](https://github.com/wenet-e2e/wespeaker) CAM++ (VoxCeleb), [packaged by sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | tells the user's voice from others, on this PC; downloaded when they teach it, not bundled | Apache-2.0 code, CC BY 4.0 model |
| [@vladmandic/face-api](https://github.com/vladmandic/face-api) 1.7.15, with its tiny face detector and TensorFlow.js | notices someone sitting down, on this PC, in `showcase/dashboard/vendor/face/` | MIT; TensorFlow.js Apache-2.0 |
| [python-kasa](https://github.com/python-kasa/python-kasa) | its notes on how Kasa devices talk; no code from it is included | GPL-3.0 |
| [uBlock Origin Lite](https://github.com/uBlockOrigin/uBOL-home) 2026.1223.54 by Raymond Hill, with the filter lists it carries | blocks ads in the browser: bundled unmodified, with its license inside (`ublock/`); fetched by `showcase/tauri/fetch-ublock.sh` | GPL-3.0 |
| [FFmpeg](https://ffmpeg.org) 4.1, [packaged by @ffmpeg-installer](https://www.npmjs.com/package/@ffmpeg-installer/win32-x64) | makes edited videos; downloaded the first time, run as its own program, not bundled | GPL-3.0 |
| [AllSides Media Bias Ratings](https://www.allsides.com/media-bias) | each outlet's lean on the News tab, noncommercial use with credit | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) |
| [Wikipedia](https://en.wikipedia.org) | what a town is known for, looked up when it's clicked | CC BY-SA 4.0 |
| [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) 0.4.0 by Bilawal Sidhu, with CesiumJS and its other parts | the World tab: built unmodified by `showcase/world/pack.mjs`, downloaded when asked for, with its own license, notices and data sources inside | MIT; CesiumJS Apache-2.0 |
| [connect](https://github.com/senchalabs/connect) 3.7.0 | serves it on this PC | MIT |
| [Open-Meteo](https://open-meteo.com) | weather and town lookup | CC BY 4.0 data |
| [TVmaze](https://www.tvmaze.com) | show titles and covers in the Watch tab | CC BY-SA 4.0 data |
| [Wikipedia](https://en.wikipedia.org) | film titles in the Watch tab; covers belong to their owners and are only linked to | CC BY-SA 4.0 text |
| [ImapFlow](https://imapflow.com) 2.12.2 | reads the inbox | MIT |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 by Kazuhiko Arase | draws the code the iPhone scans | MIT |
| [ical.js](https://github.com/kewisch/ical.js) 2.2.1 | reads calendar links | MPL-2.0 |

## Full dependency list

These are the main components. To see every dependency, including indirect ones:

```bash
cd showcase/tauri/sidecar && npm ls --all
cd showcase/tauri/src-tauri && cargo tree
cd showcase/tauri/src-tauri/voice-win && cargo tree
```
