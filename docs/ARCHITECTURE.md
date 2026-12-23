# God Wars: Asgard Royale — Architecture

Plain browser game: no bundler, no framework. `index.html` loads classic scripts in a fixed
order and every module publishes one global. Read this before adding a file or a feature.

## Load order and ownership

| # | File | Global | Owns |
|---|------|--------|------|
| 1 | `js/vendor/three.min.js`, `GLTFLoader.js` | `THREE` | Three.js r128 (bundled for offline play) |
| 2 | `js/data.js` | `GODWARS_DATA` | All tuning data: match config, heroes, weapons, attachments, POIs, perks |
| 3 | `js/audio.js` | `SFX` | WebAudio SFX, Voice Lab MP3 voice lines, subtitles |
| 4 | `js/models.js` | `ModelFactory` | GLB cache/loader (`attachBlenderGLB`), weapons, heroes, viewmodel hands, PBR textures |
| 5 | `js/anim.js` | `HeroAnim`, `ViewAnim` | 3rd-person rig (FK + arm IK) and 1st-person viewmodel motion; `GRIPS` anchors per weapon |
| 6 | `js/world.js` | `AsgardWorld` | Map build (survival island / classic arena), colliders, loot, doors, ring visual |
| 7 | `js/post.js` | `PostFX` | Bloom + ACES tone mapping |
| 8 | `js/batcher.js` | `StaticBatcher` | Merges neighbouring static meshes per 64 m cell; schedules the perf passes |
| 9 | `js/perf.js` | `GWPerf` | Instancing of repeated props, transform freezing, rigid merges, distance culling, scene disposal |
| 10 | `js/combat.js` | `CombatManager` | Ballistics, damage, knock/revive, eliminations, grenades, FX pools |
| 11 | `js/ai.js` | `AIContender` | Bot brains (looting, fighting, dropping, classic lanes) |
| 12 | `js/net.js` | `NET` | Optional online arena (talks to `server/server.js`) |
| 13 | `js/main.js` | `GodWarsGame` → `window.GAME` | Game loop, input, player, HUD, match flow |
| 14 | `js/lobby.js` | — | **Patches `GodWarsGame.prototype`** (Lobby v4, quality presets, frame cap, drop zones) |

`lobby.js` wraps methods such as `loop`, `startBattleRoyaleMatch`, `initLobbyUI` by saving the
original (`const oStart = P.startBattleRoyaleMatch`) and replacing it. When a behaviour seems to
come from nowhere, search `lobby.js` for `P.<method>` first.

## Frame (in match)

`lobby.js` frame cap + performance governor (Auto quality: pixel ratio / shadow refresh / clutter
distance follow measured frame time) + shadow throttle → `GodWarsGame.loop`:
dropship → player (or spectator / squad respawn) → `GWPerf` culling every 10 frames → bots →
`HeroAnim.updateActors` → combat → ring → sun follows player → HUD → minimap (15 Hz) → PostFX render.

## Match start pipeline

1. Old scene is torn down and its GPU buffers freed (`GWPerf.disposeTree`).
2. `AsgardWorld.build()` creates geometry and requests GLBs (async).
3. `StaticBatcher.batch()` merges what exists now.
4. `StaticBatcher.batchWhenGLBReady()` waits for GLBs, then runs the deep merge,
   `GWPerf.instanceRepeats` and `GWPerf.freezeStatic`; it sweeps once more 7 s later for late loads.

### Teardown / GPU memory
`GWPerf.disposeTree(root, GWPerf._sharedTextures())` frees geometries, materials, per-match textures,
skeleton bone textures and light shadow maps. Anything a pass removes from the graph (merged or
instanced originals, re-merged batches, pruned GLB placeholders) must be disposed at that moment via
`GWPerf.disposeUnreferenced` / `disposeTree`: teardown can no longer reach it. Check with a 5-match
loop: `renderer.info.memory.geometries` must stay flat.

### Rules for code that touches the scene
- Anything that moves, animates, opens or gets picked up **must be reachable from game state**
  (`world.*` arrays, `game.bots/player/combat`, or an object's `userData`). The perf passes treat
  unreachable meshes as static: they get merged, instanced or frozen.
- Mark interactive meshes with `userData` keys (any key except `name`) to keep them out of the passes.
- `world.groundLoot / supplyBins / replicators / respawnBeacons / surveyBeacons` entries are hidden past
  95 m by `GWPerf.cullInteractables`; set `pickedUp`/`taken` when an item is consumed.

## Assets
- Blender scripts in `tools/` generate every GLB (`blender_generate_weapons_v2.py`: all 9 weapon GLBs;
  `dual_kriss` reuses `weapon_kriss.glb` twice). Run Blender with the full app binary (see `AGENTS.md`).
- Hero textures: `tools/blender_bake_hero_textures.py [heroes…] [--out DIR] [--preview DIR]` bakes the rigged
  `hero_*.glb` (vertex-colour sources) into one textured body material (col + ORM JPEGs) + the emissive glow.
  It needs the UN-baked source GLB (the vertex colours are dropped on export; it refuses baked input), so
  re-run from `git show <commit-before-bake>:assets/models/hero_X.glb` when the hero meshes change.
- Prop textures: `tools/blender_bake_prop_textures.py [names…]` (default: every `kit_*` / `int_*`) joins each
  prop's non-glow meshes and bakes role-based surfaces (chipped paint, brushed metal, concrete, wood, cloth)
  into one col + ORM material; glow meshes stay as-is. Re-run `blender_generate_props.py` /
  `blender_generate_interiors.py` first (it skips GLBs that already have textures).
- Trees: `tools/blender_generate_trees_v2.py [lite pine asgard ygg]` (leaf-card canopies with outward
  custom normals + painted alpha textures). Runtime: `ModelFactory.foliagePass(root)` (wind, back-face
  normal fix, alpha shadows); `_instanceGLB` adds per-tree tint. Old `blender_generate_trees.py` is superseded.
- Rocks: `tools/blender_generate_rocks.py` -> `rock_boulder_{0,1,2}.glb`; `AsgardWorld._buildRocks()` draws every
  boulder as 3 InstancedMeshes (procedural fallback, swapped to the GLB on load).
- Surface textures (no Blender): `python3 tools/gen_terrain_textures.py` (grass / dirt albedo) and
  `python3 tools/gen_building_textures.py` (marble, stone_tiles, metal_panel, concrete, roof: albedo + normal),
  tileable numpy paintings written as 1024 + 512 JPEGs. Albedo means are matched to the previous files so
  material tints stay valid; `--preview out.jpg` renders a contact sheet instead of writing.
- First-person arms: `tools/blender_generate_fp_arm.py` -> `viewmodel_arm.glb` (skinned right forearm + hand,
  17 bones: forearm, hand, 3 per finger / thumb; rest pose palm down, fingers -Z, wrist at origin). Runtime:
  `ModelFactory.buildRiggedArm(hero)` (per-joint curl / spread axes from the rest pose, gear on bones),
  `poseRiggedArm(R, pose)`, `createFPMeleeWeapon(hero)`; `ViewAnim._updateMeleeHands` drives holstered /
  unarmed and quick-melee (left arm = same rig under a scale.x = -1 mirror). Poses live in `ViewAnim.MELEE`
  as `[x, y, z, pitch, yaw, roll, wristFlex, wristDev]`. The old fist arms are the loading fallback.
- Map dressing: `AsgardWorld._ensureTrails()` / `_trailDist()` (ring dirt trails, blended into the terrain and
  drawn as a ribbon by `buildTrailsAndLake()`), `_lakeE()` (lake depression inside `terrainHeightAt`, water
  plane at y = -0.3). `isBlockedForNature` keeps trees / rocks / grass off both.
- Asset warm-up: `ModelFactory.warmCoreAssets()` (called once at boot) loads the 9 weapons, then the dropship,
  building shells, forests and boulders one at a time while the lobby is idle (paused during a match), so the
  player never holds the procedural placeholder gun. Add new always-visible GLBs to its list.
- Near grass: `AsgardWorld.buildNearGrass()` / `updateNearGrass(camPos, time)` (called from the main loop):
  one InstancedMesh of tufts within ~21 m (phone) / 28 m, refilled after 3 m of camera movement, points made
  lazily per 6 m cell (max 2 new cells / frame). Uses `_terrainGrid` (terrain vertex colours + blend weights).
- Phone colour grade: `js/post.js` patches `THREE.ShaderChunk.tonemapping_fragment` (only active when the
  renderer tone-maps, i.e. PostFX off); the CSS `#gw-vignette` hides under `body.gw-post-on`.
- After exporting a GLB: bump the version string in `ModelFactory._loadSingleGLB` (`GW_ASSET_VER`
  fallback) and `CACHE_NAME` in `sw.js`, and add the file to `HD_ASSET_MANIFEST`.
- Lobby thumbnails: `tools/blender_render_ui_thumbs.py -- weapons [ids…]`.

## Known debt (in priority order)
1. `js/main.js` is a ~6k-line class: input, HUD, player physics, loot UI and match flow live together.
   Extract one concern at a time into its own file with a narrow API (HUD first: `updateHUD` +
   minimap are pure read-only consumers of game state).
2. `lobby.js` prototype patching hides control flow; new code should call explicit hooks instead.
3. No automated tests in the repo. The headless smoke flow used for this audit (boot → each mode →
   win/death/respawn → return to lobby, plus draw-call benchmark) should become `tools/smoke.mjs`.
4. Bots are ~12 draw calls each (6 hero materials + 5 gun materials); an atlas per hero would halve it.
