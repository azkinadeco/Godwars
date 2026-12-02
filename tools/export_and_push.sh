#!/bin/bash
set -e
cd "/Users/apple/Documents/CODING/God Wars"

echo "1/3 Checking JS syntax..."
for f in js/ai.js js/anim.js js/audio.js js/combat.js js/data.js js/lobby.js js/main.js js/models.js js/world.js sw.js; do
  node --check "$f"
done

echo "2/3 Staging & committing..."
git add index.html sw.js js/ai.js js/anim.js js/lobby.js js/main.js js/models.js js/world.js tools/export_and_push.sh
git commit -m "fix(gameplay): 5v5 entry & arena drop guard, bot Divine Wings skydive & unarmed loot AI, hide unarmed HUD gun icons, and device-storage Update Pack downloader"

echo "3/3 Pushing to origin main..."
git push origin main
echo "DONE!"
