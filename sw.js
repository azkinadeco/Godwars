/**
 * GOD WARS: ASGARD ROYALE — Offline-First Native-Speed PWA Service Worker (iPhone & Desktop)
 * - Cache-First for heavy 3D GLBs, PBR textures, UI art, and Voice Lab MP3s -> instant local playback!
 * - Network-First with cache fallback for HTML/JS/CSS so code updates apply cleanly while staying offline-playable.
 * - Supports CACHE_ALL_ASSETS pre-download command from the Lobby Install App modal.
 */
const CACHE_NAME = 'godwars-asgard-v40';
const CORE_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/vendor/three.min.js',
  './js/vendor/GLTFLoader.js',
  './js/data.js',
  './js/audio.js',
  './js/models.js',
  './js/anim.js',
  './js/batcher.js',
  './js/perf.js',
  './js/post.js',
  './js/world.js',
  './js/combat.js',
  './js/ai.js',
  './js/net.js',
  './js/main.js',
  './js/lobby.js',
];

const HD_ASSET_MANIFEST = [
  'assets/models/map_classic_arena.glb',
  'assets/models/ship_titan.glb',
  'assets/models/bldg_valhalla_pavilion.glb',
  'assets/models/bldg_forge_foundry.glb',
  'assets/models/bldg_skydocks_hangar.glb',
  'assets/models/bldg_helheim_bastion.glb',
  'assets/models/hero_thor.glb',
  'assets/models/hero_loki.glb',
  'assets/models/hero_hades.glb',
  'assets/models/hero_zeus.glb',
  'assets/models/hero_hela.glb',
  'assets/models/hero_valkyrie.glb',
  'assets/models/weapon_m4a1.glb',
  'assets/models/weapon_ak47.glb',
  'assets/models/weapon_p90.glb',
  'assets/models/weapon_kriss.glb',
  'assets/models/weapon_uzi.glb',
  'assets/models/weapon_magnum.glb',
  'assets/models/weapon_shotgun.glb',
  'assets/models/weapon_sniper.glb',
  'assets/models/weapon_bazooka.glb',
  'assets/models/viewmodel_arm.glb',
  'assets/models/viewmodel_god_arms.glb',
  'assets/models/prop_dropship.glb',
  'assets/models/prop_bifrost_gate.glb',
  'assets/models/prop_forge_anvil.glb',
  'assets/models/prop_yggdrasil_tree.glb',
  'assets/models/prop_tree_lite.glb',
  'assets/models/prop_pine_tree.glb',
  'assets/models/prop_asgard_tree.glb',
  'assets/models/rock_boulder_0.glb',
  'assets/models/rock_boulder_1.glb',
  'assets/models/rock_boulder_2.glb',
  'assets/models/prop_jumppad.glb',
  'assets/models/prop_supplybin.glb',
  'assets/models/prop_carepackage.glb',
  'assets/models/prop_replicator.glb',
  'assets/models/prop_respawn_beacon.glb',
  'assets/models/prop_survey_beacon.glb',
  'assets/models/loot_evoshield.glb',
  'assets/ui/hero_thor.webp',
  'assets/ui/hero_loki.webp',
  'assets/ui/hero_hades.webp',
  'assets/ui/hero_zeus.webp',
  'assets/ui/hero_hela.webp',
  'assets/ui/hero_valkyrie.webp',
  'assets/ui/map_island.webp',
  'assets/audio/announcer/champion_squad.mp3',
  'assets/audio/announcer/quick_drop.mp3',
  'assets/audio/announcer/first_blood.mp3',
  'assets/audio/announcer/double_kill.mp3',
  'assets/audio/announcer/triple_kill.mp3',
  'assets/audio/announcer/champion.mp3',
  'assets/audio/announcer/ring_1.mp3',
  'assets/audio/announcer/ring_2.mp3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_SHELL).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data || (event.data.type !== 'CACHE_ALL_ASSETS' && event.data.type !== 'FORCE_DOWNLOAD_UPDATE')) return;
  const forceFresh = event.data.type === 'FORCE_DOWNLOAD_UPDATE';
  const source = event.source;
  const list = [...CORE_SHELL, ...HD_ASSET_MANIFEST];
  event.waitUntil((async () => {
    if (forceFresh) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    }
    const cache = await caches.open(CACHE_NAME);
    let done = 0;
    let bytes = 0;
    for (const url of list) {
      try {
        const hit = forceFresh ? null : await cache.match(url);
        if (!hit) {
          const res = await fetch(url, forceFresh ? { cache: 'reload' } : undefined);
          if (res && res.ok) {
            const blob = await res.clone().blob();
            bytes += blob.size || 0;
            await cache.put(url, res);
          }
        } else {
          const blob = await hit.clone().blob();
          bytes += blob.size || 0;
        }
      } catch {}
      done++;
      if (source) {
        source.postMessage({ type: 'CACHE_PROGRESS', done, total: list.length, bytes, forceFresh });
      }
    }
    if (source) source.postMessage({ type: 'CACHE_COMPLETE', total: list.length, bytes, forceFresh, cacheName: CACHE_NAME });
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-First for heavy static game assets (3D GLBs, textures, UI images, MP3 audio) -> zero network wait on iPhone/Desktop!
  const isHeavyAsset = /\.(glb|mp3|webp|jpg|jpeg|png|woff2)$/i.test(url.pathname);
  if (isHeavyAsset) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // Network-First with cache fallback for HTML/JS/CSS
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
