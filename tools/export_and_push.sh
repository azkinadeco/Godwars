#!/bin/bash
set -e
cd "/Users/apple/Documents/CODING/God Wars"

echo "1/4 Exporting upgraded 5v5 map_classic_arena.glb in Blender 3.6..."
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender_generate_classic_arena.py

echo "2/4 Checking JS syntax..."
for f in js/ai.js js/anim.js js/audio.js js/combat.js js/data.js js/lobby.js js/main.js js/models.js js/world.js sw.js; do
  node --check "$f"
done

echo "3/4 Staging & committing..."
git add AGENTS.md .agents/skills/god-wars-dev/SKILL.md css/style.css index.html sw.js js/ai.js js/anim.js js/audio.js js/combat.js js/data.js js/lobby.js js/main.js js/models.js js/world.js tools/blender_generate_classic_arena.py tools/export_and_push.sh assets/models/map_classic_arena.glb
git commit -m "feat(apex): Divine Wings parachute, 4 new weapons (Shotgun/Sniper/Dual Kriss/Bazooka), melee-only Survival drop, +10%HP/+15%Shield kill restore, and 5v5 TDM Blender arena"

echo "4/4 Pushing to origin main..."
git push origin main
echo "DONE!"
