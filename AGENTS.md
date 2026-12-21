# God Wars: Asgard Royale — Workspace Agent Rules

## Project Overview
- **Stack:** Vanilla JS + Three.js (`js/vendor/three.min.js` r128) + GLTFLoader + WebAudio + Offline-First PWA (`sw.js`, `manifest.json`).
- **Design Target:** Apex Legends-inspired 3D FPS Battle Royale (32-player Survival: `trios` / `solos`) + tight 3-lane `classic` 10v10 TDM (PB/CF/COD feel) + `firing_range`.
- **Language Policy:** All in-game UI, HUD, subtitles, and voiceovers MUST be **100% English (native UK/US/AU accents, no Indonesian accent)**.

## Critical Technical Guardrails (Never Violate)
1. **Blender 3.6 Binary Path on macOS:**
   - NEVER run `/Users/apple/.local/bin/blender` symlink (breaks bundled Python `encodings`).
   - ALWAYS invoke `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/<script>.py`.
   - Coordinate conversion: Blender `(X, Y, Z)` → glTF `(X, Z, -Y)` (`world (wx, wy, wz) = Blender (wx, -wz, wy)`).
2. **Voice Lab TTS Policy (`/Users/apple/Documents/CODING/Voice Lab`):**
   - Priority 1: ElevenLabs (if `ELEVENLABS_API_KEY` is configured and has quota).
   - Priority 2: Voice Lab Edge Neural (`msedge-tts` — free, zero watermark, native English UK/US/AU).
   - **FORBIDDEN:** Never use Gemini TTS, FreeTTS API, browser `speechSynthesis`, or robotic formant synthesis for human voices.
3. **Collision & Map Safety (`js/world.js`):**
   - Never let `addGLBColliders()` turn wide decorative structures (`w > 7.5 && d > 7.5`) into solid invisible cubes.
   - Always declare `roofY` before scaling building GLBs; keep `wallT >= 0.68` and 2-pass spatial-grid `_sg` resolution in `resolveHorizontalCollision()`.
   - Keep `addApexDoor` auto-sliding on approach (`< 2.8m`) so players/bots never get trapped outside buildings.
   - Keep **1 dynamic POI `PointLight`** (never 6 simultaneous global PointLights) and 2× MSAA / 1.25× DPR on High mode for 60 FPS.
4. **Animation Rig (`js/anim.js`):**
   - `HeroAnim.drive()` uses 2-bone arm IK (`TGT_T` / `TGT_S`) AFTER FK bones — any skydive/custom arm pose MUST set IK targets in the `W.sky` block inside `if (W.nogun > 0.001)`.
   - Firing (`p._lastShotAt`) must always override sprint carry tilt in both `ViewAnim` and `HeroAnim`.
5. **Render Perf Passes (`js/perf.js` / `js/batcher.js`):**
   - Anything that moves/animates/gets picked up MUST be reachable from game state (`world.*` arrays, `game.bots/player/combat`) or an object's `userData`; unreachable meshes are merged, instanced (`GWPerf.instanceRepeats`) or frozen (`GWPerf.freezeStatic`).
   - Consumed loot must set `pickedUp` (player) or `taken` (bots) so distance culling never resurrects it.
6. **UI Modals & PWA Cache:**
   - Place global modals (like `#pwa-install-modal`, `#asgard-loading-overlay`) at top-level `<body>`, NEVER inside `#hud-screen` (which is `.hidden` during Lobby).
   - Whenever exporting new `.glb` assets, bump the `GW_ASSET_VER` fallback string in `ModelFactory._loadSingleGLB` (`js/models.js`) and `CACHE_NAME` in `sw.js`.
7. **Verification Before Commit:**
   - Always run `node --check` on every edited JS file and verify CSS `{` / `}` brace balance.
   - Detailed workflows live in `.agents/skills/god-wars-dev/SKILL.md`; module map + debt list in `docs/ARCHITECTURE.md`.
