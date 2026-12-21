---
name: god-wars-dev
description: >-
  Complete development runbook for God Wars: Asgard Royale (Three.js 3D FPS + Blender 3.6 GLB pipeline + Voice Lab English TTS + 60 FPS optimization + PWA offline deployment). Read before editing maps, Blender scripts, audio/voices, animations, HUD, or pushing releases.
---

# God Wars: Asgard Royale — Development Runbook

## 1. Repository Map
- `index.html` — Lobby v4, HUD, top-level modals (`#pwa-install-modal`, `#asgard-loading-overlay`, `#champion-intro-overlay`, `#legend-select-overlay`, `#match-end-modal`).
- `css/style.css` — All styles (Lobby v4, Mobile HUD ergonomic layout, Classic 10v10 scoreboard, WCAG `prefers-reduced-motion`, voice subtitle ticker).
- `js/data.js` — `MATCH_CONFIG` (`totalPlayers: 32`, `dropshipHeight: 215`, `dropshipSpeed: 28`), 6 Heroes (`loki`, `thor`, `hades`, `zeus`, `hela`, `valkyrie`), 6 Weapons, 31 `BOT_NAMES`, POIs, Perks, Skins.
- `js/world.js` — `AsgardWorld`: `build('survival')` (6 POIs + 4 Blender modular building archetypes) and `build('classic')` (tight 3-lane 10v10 PB/CF/COD arena loading `map_classic_arena.glb`). Uses 1 dynamic POI `PointLight`, 2-pass spatial-grid (`_sg`) collision, auto-sliding doors, and `±72m` sun shadow frustum.
- `js/models.js` — `ModelFactory`: progressive GLB loader (`?v=${GW_ASSET_VER}`), `createTitanWarshipModel()` (`ship_titan.glb` + 6 pulsing engine plumes), heroes, weapons.
- `js/anim.js` — `HeroAnim` (3rd-person FK + 2-bone arm IK, per-hero Apex skydive IK poses with wind flutter & `skyBank`) and `ViewAnim` (1st-person springs, sprint-shoot snap straighten, Point Blank 3-hit melee combo).
- `js/audio.js` — `SoundEngine`: WebAudio procedural SFX + Voice Lab studio MP3 playback (`assets/audio/announcer/*.mp3` and `assets/audio/heroes/<hero>/*.mp3`), spatial panning, non-overlapping channels, and WCAG `#hud-voice-subtitle` captions.
- `js/ai.js` — `AIContender`: 32P normalized `dropDelay`, dynamic `dropshipHeight`, Classic 10v10 3-lane aggressive waypoints, storm ring check disabled in Classic mode.
- `js/combat.js` — Ballistics, PB 3-hit melee lunge, eliminations, Classic 10v10 TDM scoring (first to 60 kills) & 3-second auto-respawn.
- `js/main.js` — `GodWarsGame`: game loop, Titan Warship launch bay sequence, 12–16s Apex skydive physics, input, HUD updates.
- `js/lobby.js` — Lobby v4 stage, 360° drag-to-rotate hero showcase, camera choreography, High-mode 2-frame shadow throttle (`dpr: 1.25`, `shadows: 1536`), and iPhone/Desktop PWA install + offline HD asset downloader.
- `js/perf.js` — `GWPerf`: map-wide instancing of repeated static props, transform freezing, first-person arm merge, loot/bot-shadow distance LOD, match teardown disposal (see `docs/ARCHITECTURE.md`).
- `js/post.js` — HDR bloom + ACES tone mapping + unsharp mask (`sceneRT.samples = 2`, cached `_sizeVec`).
- `sw.js` & `manifest.json` — Offline-first PWA (`CACHE_NAME = 'godwars-asgard-v13'`), Cache-First for `.glb/.mp3/.webp/.jpg/.png`, Network-First for HTML/JS/CSS.

## 2. Blender 3.6 Asset Pipeline
Always invoke the full app binary (never the `~/.local/bin/blender` symlink):
```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/<script>.py
```
Key generator scripts in `tools/`:
- `tools/blender_generate_titan_ship.py` → `assets/models/ship_titan.glb` (pass `-- --no-render` to skip Cycles preview)
- `tools/blender_generate_apex_buildings.py` → `bldg_valhalla_pavilion.glb`, `bldg_forge_foundry.glb`, `bldg_skydocks_hangar.glb`, `bldg_helheim_bastion.glb`
- `tools/blender_generate_classic_arena.py` → `assets/models/map_classic_arena.glb` (no UVs: `AsgardWorld._dressClassicArena` box-projects UVs + PBR at load)
- `tools/blender_generate_weapons_v2.py [ids… --out DIR]` → `weapon_{m4a1,ak47,p90,kriss,uzi,magnum,shotgun,sniper,bazooka}.glb` (`dual_kriss` = two kriss GLBs); keep grip anchors in sync with `GRIPS` in `js/anim.js` and `js/models.js`
- `tools/blender_render_ui_thumbs.py -- weapons [ids…]` → `assets/ui/wep_*.webp`

### Blender Conventions
- Unified PBR Material Bible: warm marble, dark slate, obsidian, brushed gold, dark steel, and emissive accents (`glow_gold`, `glow_lava`, `glow_cyan`, `glow_hel`, `glow_blue`, `glow_red`). Avoid flat toon vertex-painted red roofs.
- Export with `export_format='GLB', export_yup=True, export_apply=True, use_selection=True, export_normals=True`.
- After exporting any GLB, bump `window.GW_ASSET_VER` in `js/models.js` and `CACHE_NAME` in `sw.js`.

## 3. Voice Lab Studio Audio Pipeline
- Voice Lab app path: `/Users/apple/Documents/CODING/Voice Lab`
- Generator script: `tools/generate_voices_voicelab.mjs` (138 MP3 clips in `assets/audio/`).
- Engine priority:
  1. ElevenLabs Multilingual v2 (only if `ELEVENLABS_API_KEY` exists and has quota)
  2. Voice Lab Edge Neural (`msedge-tts`, 100% free, zero watermark)
  3. **NEVER** use Gemini TTS, FreeTTS API, or browser `speechSynthesis`.
- Distinct English voice casting:
  - Announcer: `en-GB-SoniaNeural`
  - Loki: `en-GB-ThomasNeural`
  - Thor: `en-GB-RyanNeural`
  - Hades: `en-US-ChristopherNeural`
  - Zeus: `en-US-RogerNeural`
  - Hela: `en-AU-NatashaNeural`
  - Valkyrie: `en-US-AriaNeural`

## 4. Verification & Release Workflow
Before pushing any change:
1. Run syntax check on all modified JS files:
   ```bash
   for f in js/*.js sw.js; do node --check "$f" || exit 1; done
   ```
2. Verify CSS brace balance (`{` count === `}` count) and `manifest.json` JSON validity.
3. Verify new GLB headers start with `glTF`.
4. Helper release script available at `tools/export_and_push.sh`.
