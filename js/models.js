/**
 * GOD WARS: ASGARD ROYALE (APEX LEGENDS EDITION - 10-BATCH FULL UPGRADE)
 * High-Detail Procedural 3D Models & PBR Rune Canvas Textures:
 * - 6 Mythological Heroes with 3D Knockdown Shield domes & Heirloom Melee Weapons
 * - 6 Divine Custom Firearms (P90, Kriss, M4A1, Uzi, AK47, Magnum) with Rune Damascus Texture,
 *   Ammo Digital Counter, Holographic Reticle, Shell Ejection Port & Mythic Gold Glow
 * - Odin Care Package Drop Pod (Apex Triangular Pod + Sky Beacon)
 * - Golden Viking Bifrost Dropship
 */

window.ModelFactory = {
  _texCache: {},
  _glbCache: {},
  _glbLoading: {},
  _loader: null,

  initGLBPreload() {
    if (typeof THREE === 'undefined' || !THREE.GLTFLoader) return;
    if (!this._loader) this._loader = new THREE.GLTFLoader();
    // On-demand progressive loading: prevents 34 simultaneous HTTP requests & RAM spikes on iPhone Safari!
  },

  // Weapons are on screen the whole match but were only requested on first use, queued behind every
  // world GLB the match start asks for: the player held the box placeholder gun for seconds. Warm
  // them (and the chosen hero) one at a time while the lobby is idle.
  warmCoreAssets() {
    if (this._warmed) return;
    this._warmed = true;
    const list = ['viewmodel_arm', 'weapon_m4a1', 'weapon_ak47', 'weapon_kriss', 'weapon_shotgun', 'weapon_sniper', 'weapon_p90', 'weapon_uzi', 'weapon_magnum', 'weapon_bazooka',
      // then what pops in right after the drop: dropship, building shells, forests, boulders (~1.7 MB)
      'ship_titan', 'bldg_valhalla_pavilion', 'bldg_forge_foundry', 'bldg_skydocks_hangar', 'bldg_helheim_bastion',
      'prop_tree_lite', 'prop_pine_tree', 'prop_asgard_tree', 'rock_boulder_0', 'rock_boulder_1', 'rock_boulder_2', 'prop_yggdrasil_tree'];
    const next = () => {
      const g = window.GAME;
      if (g && g.matchActive) { setTimeout(next, 4000); return; }   // never compete with a live match's loads
      const name = list.shift();
      if (!name) return;
      if (this._glbCache[name]) { next(); return; }
      if (!this._glbLoading[name]) this._loadSingleGLB(name);
      const wait = this._glbLoading[name];
      if (wait) wait.push(() => setTimeout(next, 120)); else setTimeout(next, 120);
    };
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
    setTimeout(() => idle(next), 2500);
  },

  _loadSingleGLB(assetName) {
    if (!this._loader) this.initGLBPreload();
    if (!this._loader || this._glbCache[assetName] || this._glbLoading[assetName]) return;
    this._glbLoading[assetName] = [];
    const ver = window.GW_ASSET_VER || '20261224b';
    this._loader.load(
      `assets/models/${assetName}.glb?v=${ver}`,
      (gltf) => {
        this._glbCache[assetName] = { scene: gltf.scene, animations: gltf.animations || [] };
        const callbacks = this._glbLoading[assetName] || [];
        delete this._glbLoading[assetName];
        callbacks.forEach(cb => cb(this._glbCache[assetName]));
      },
      undefined,
      () => {
        const callbacks = this._glbLoading[assetName] || [];
        delete this._glbLoading[assetName];
        callbacks.forEach(cb => { if (cb.length === 0) cb(); });   // warm-chain continuations only
      }
    );
  },

  // Object3D.clone() keeps SkinnedMeshes bound to the ORIGINAL bones, so every bot would share one
  // skeleton. Re-bind each cloned SkinnedMesh to the cloned bones by name (what SkeletonUtils.clone does).
  _cloneSkinned(source) {
    const clone = source.clone(true);
    const srcSkinned = [], dstSkinned = [];
    source.traverse(o => { if (o.isSkinnedMesh) srcSkinned.push(o); });
    if (!srcSkinned.length) return clone;
    const bonesByName = {};
    clone.traverse(o => { if (o.isSkinnedMesh) dstSkinned.push(o); if (o.isBone) bonesByName[o.name] = o; });
    dstSkinned.forEach((mesh, i) => {
      const src = srcSkinned[i];
      if (!src || !src.skeleton) return;
      const bones = src.skeleton.bones.map(b => bonesByName[b.name] || b);
      mesh.bind(new THREE.Skeleton(bones, src.skeleton.boneInverses.map(m => m.clone())), src.bindMatrix.clone());
      // r128 culls skinned meshes by their bind-pose bounds. Hero clips are in-place, so a padded
      // bind-pose sphere is safe and lets off-screen heroes (~15k tris each) skip rendering entirely.
      const g = mesh.geometry;
      if (!g.userData.gwPaddedBounds) {
        g.computeBoundingSphere();
        g.boundingSphere.radius = Math.max(g.boundingSphere.radius * 1.6, 1.4);
        g.userData.gwPaddedBounds = true;
      }
      mesh.frustumCulled = true;
    });
    return clone;
  },

  attachBlenderGLB(assetName, targetGroup, onLoadedTransform = null, fallbackToHide = null) {
    if (typeof THREE === 'undefined' || !THREE.GLTFLoader) return false;
    this.initGLBPreload();
    if (!this._glbCache[assetName] && !this._glbLoading[assetName]) {
      this._loadSingleGLB(assetName);
    }

    const applyClone = (cached) => {
      const clonedScene = this._cloneSkinned(cached.scene);
      if (onLoadedTransform) onLoadedTransform(clonedScene);
      if (fallbackToHide) {
        // Flag them so per-frame visibility toggles (holster, etc.) never resurrect the placeholder.
        const hide = m => { if (m) { m.visible = false; m.userData.gwReplacedByGLB = true; } };
        if (Array.isArray(fallbackToHide)) fallbackToHide.forEach(hide);
        else hide(fallbackToHide);
      }
      targetGroup.add(clonedScene);

      // P0-1 FIXED: Attach real THREE.AnimationMixer for Skeletal-Rigged Blender GLB Heroes!
      if (cached.animations && cached.animations.length > 0 && typeof THREE.AnimationMixer === 'function') {
        const mixer = new THREE.AnimationMixer(clonedScene);
        const actions = {};
        cached.animations.forEach(clip => {
          actions[clip.name] = mixer.clipAction(clip);
        });
        targetGroup.userData.mixer = mixer;
        targetGroup.userData.actions = actions;
        targetGroup.userData.currentAnim = null;
        targetGroup.userData.playAnim = (animName) => {
          const next = actions[animName] || actions.Idle || Object.values(actions)[0];
          if (!next || targetGroup.userData.currentAnim === next) return;
          if (targetGroup.userData.currentAnim) {
            targetGroup.userData.currentAnim.fadeOut(0.16);
          }
          next.reset().fadeIn(0.16).play();
          targetGroup.userData.currentAnim = next;
        };
        targetGroup.userData.playAnim('Idle');
      }
    };

    if (this._glbCache[assetName]) {
      applyClone(this._glbCache[assetName]);
      return true;
    }
    if (this._glbLoading[assetName]) {
      this._glbLoading[assetName].push(applyClone);
      return false;
    }
    return false;
  },

  // White star/cross muzzle card (tinted by material colour). Thin long spikes, small hot core, no blob.
  getMuzzleFlashTexture() {
    if (this._texCache._muzzle) return this._texCache._muzzle;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.globalCompositeOperation = 'lighter';
    const spike = (ang, len, w, a) => {
      g.save(); g.translate(64, 64); g.rotate(ang);
      const sp = g.createLinearGradient(0, 0, len, 0);
      sp.addColorStop(0, `rgba(255,255,255,${a})`); sp.addColorStop(0.6, `rgba(255,255,255,${a * 0.35})`); sp.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sp; g.beginPath(); g.moveTo(0, -w); g.lineTo(len, 0); g.lineTo(0, w); g.closePath(); g.fill();
      g.restore();
    };
    // 4 main prongs (uneven lengths so the random roll reads as a different flash each shot)
    [62, 50, 60, 46].forEach((l, i) => spike(i * Math.PI / 2, l, 6, 1));
    // 4 thin diagonal flickers
    [30, 24, 34, 22].forEach((l, i) => spike(Math.PI / 4 + i * Math.PI / 2, l, 2.5, 0.75));
    const core = g.createRadialGradient(64, 64, 0, 64, 64, 20);
    core.addColorStop(0, 'rgba(255,255,255,1)'); core.addColorStop(0.45, 'rgba(255,255,255,0.5)'); core.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = core; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    this._texCache._muzzle = t;
    return t;
  },

  // Flame-tongue gradient for the muzzle cone / side blasts (hot at v=1 = barrel end).
  getMuzzleConeTexture() {
    if (this._texCache._muzzleCone) return this._texCache._muzzleCone;
    const c = document.createElement('canvas'); c.width = 64; c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 128, 0, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 128);
    // streaks around the circumference so the cone reads as flame tongues, not a solid funnel
    // (mask built on its own canvas: destination-in applies to the whole target)
    const mc = document.createElement('canvas'); mc.width = 64; mc.height = 128;
    const mg = mc.getContext('2d');
    for (let x = 0; x < 64; x += 8) {
      const w = mg.createLinearGradient(x, 0, x + 8, 0);
      w.addColorStop(0, 'rgba(0,0,0,0.2)'); w.addColorStop(0.5, 'rgba(0,0,0,1)'); w.addColorStop(1, 'rgba(0,0,0,0.2)');
      mg.fillStyle = w; mg.fillRect(x, 0, 8, 128);
    }
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(mc, 0, 0);
    const t = new THREE.CanvasTexture(c);
    this._texCache._muzzleCone = t;
    return t;
  },

  getRuneTexture(hexColor = '#fbbf24', bgHex = '#111827') {
    const key = `${hexColor}_${bgHex}`;
    if (this._texCache[key]) return this._texCache[key];

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 256, 256);

    // Metallic brushed Damascus lines
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y + (y % 16 === 0 ? 4 : -4));
      ctx.stroke();
    }

    // Glowing Norse / Olympian Runic Circuitry
    ctx.strokeStyle = hexColor;
    ctx.lineWidth = 3;
    ctx.shadowColor = hexColor;
    ctx.shadowBlur = 8;

    // Border geometric lines
    ctx.strokeRect(12, 12, 232, 232);

    // Runic glyphs
    const runes = ['ᚠ', 'ᚢ', 'ᚦ', 'ᚨ', 'ᚱ', 'ᚲ', 'ᚷ', 'ᚹ', 'ᛏ', 'ᛉ', '⚡', '✦'];
    ctx.fillStyle = hexColor;
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < 6; i++) {
      ctx.fillText(runes[i], 36 + i * 36, 64);
      ctx.fillText(runes[i + 6], 36 + i * 36, 198);
    }

    // Center diamond circuit
    ctx.beginPath();
    ctx.moveTo(20, 128);
    ctx.lineTo(95, 128);
    ctx.lineTo(128, 96);
    ctx.lineTo(161, 128);
    ctx.lineTo(236, 128);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    this._texCache[key] = tex;
    return tex;
  },

  // =========================================================================
  // EUPHORIA-INSPIRED 4-CHANNEL FBM DETAIL TEXTURE & PAINTED PBR SURFACES
  // Generated in memory at load time (zero network downloads, high-res detail!)
  // =========================================================================
  getDetailTexture() {
    if (this._texCache._euphoriaDetail) return this._texCache._euphoriaDetail;
    const S = 128;
    const data = new Uint8Array(S * S * 4);
    const hash = (x, y, seed) => {
      const n = Math.sin(x * 12.9898 + y * 78.233 + seed * 43.12) * 43758.5453;
      return n - Math.floor(n);
    };
    const smoothNoise = (x, y, per, seed) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      const fx = x - xi, fy = y - yi;
      const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const m = (n) => ((n % per) + per) % per;
      const a = hash(m(xi), m(yi), seed), b = hash(m(xi + 1), m(yi), seed);
      const c = hash(m(xi), m(yi + 1), seed), d = hash(m(xi + 1), m(yi + 1), seed);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    const fbm = (x, y, base, oct, seed) => {
      let val = 0, amp = 0.5, freq = base / S, tot = 0;
      for (let o = 0; o < oct; o++) {
        val += smoothNoise(x * freq, y * freq, base << o, seed + o * 17) * amp;
        tot += amp;
        amp *= 0.5;
        freq *= 2;
      }
      return val / tot;
    };
    const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4;
        const g = fbm(x, y, 16, 3, 11);
        const s = fbm(x, y, 8, 3, 23);
        const r = fbm(x, y, 8, 4, 37);
        const w = fbm(x, y, 12, 3, 53);
        data[i]     = clampByte((g - 0.5) * 2.2 + 0.52); // R: grass micro-grain
        data[i + 1] = clampByte((s - 0.5) * 2.1 + 0.50); // G: cloud & soil FBM
        data[i + 2] = clampByte((r - 0.5) * 2.3 + 0.52); // B: rock & cliff strata
        data[i + 3] = clampByte((w - 0.5) * 2.0 + 0.50); // A: marble & water ripple
      }
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    // Mipmaps are essential: without them the bump derivatives alias at distance and blow surfaces out to white.
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this._texCache._euphoriaDetail = tex;
    return tex;
  },

  /**
   * Blender-baked seamless PBR set (tools/blender_bake_textures.py): {map, normalMap}.
   * Repeat stays 1 — world-space UVs (AsgardWorld._worldUV) give constant texel density.
   * Phones get the 512² copies to keep GPU memory sane.
   */
  // First-person bare fist (no weapon): a real closed fist in camera space. Knuckles face -Z (forward),
  // fingers curled under, thumb across the middle phalanges on the inner side, glove + cuff + sleeve
  // running back toward the bottom screen corner. (The old rig twisted the gun-grip hand and showed
  // an upturned open palm.) Origin = centre of the fist.
  buildFistArm(side, heroId) {
    const hData = (window.GODWARS_DATA.HEROES || {})[heroId] || { hexColor: 0x38bdf8, hexAccent: 0xfde047 };
    if (!this._fpTex) this.createWeaponModel('m4a1', heroId, true);   // builds the shared fp textures/geometry once
    const FT = this._fpTex || {}, FG = this._fpGeo;
    const leather = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x5a4232).convertSRGBToLinear(), roughness: 0.6, metalness: 0, normalMap: FT.leatherN || null });
    if (leather.normalMap) leather.normalScale.set(0.22, 0.22);
    const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2a2420).convertSRGBToLinear(), roughness: 0.7, metalness: 0, normalMap: FT.leatherN || null });
    const sleeve = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2b2d31).lerp(new THREE.Color(hData.hexColor), 0.1).convertSRGBToLinear(), roughness: 0.9, metalness: 0.05, map: FT.fabricC || null, normalMap: FT.fabricN || null });
    if (sleeve.normalMap) sleeve.normalScale.set(0.55, 0.55);
    // hero-colour bracer / knuckle guard: dark tempered metal with a hint of the hero colour (a bright
    // metallic plate mirrored the sky and lit up as a cyan plank along the whole forearm)
    const plate = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x26282d).lerp(new THREE.Color(hData.hexColor), 0.22).convertSRGBToLinear(), metalness: 0.3, roughness: 0.55, envMapIntensity: 0.35 });
    const knuck = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x3a2b21).convertSRGBToLinear(), roughness: 0.66, metalness: 0, normalMap: FT.leatherN || null });
    if (knuck.normalMap) knuck.normalScale.set(0.22, 0.22);
    const glow = new THREE.MeshBasicMaterial({ color: hData.hexAccent });
    const sph = this._fistSph || (this._fistSph = new THREE.SphereGeometry(1, 14, 10));
    const cyl = this._fistCyl || (this._fistCyl = new THREE.CylinderGeometry(1, 1, 1, 10));
    const g = new THREE.Group();
    const hand = new THREE.Group();            // children[0]: hand anchor (anim reads its position)
    g.add(hand);
    hand.scale.setScalar(1.32);               // read as a fist at phone resolution next to the sleeve
    const add = (geo, mat, p, sc, rot) => { const m = new THREE.Mesh(geo, mat); m.position.set(p[0], p[1], p[2]); m.scale.set(sc[0], sc[1], sc[2]); if (rot) m.rotation.set(rot[0], rot[1], rot[2]); hand.add(m); return m; };
    const inner = -side;                      // toward the screen centre
    add(sph, leather, [0, 0.004, 0.006], [0.044, 0.036, 0.05]);                       // back of hand / palm mass
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.0205 * -inner;                                            // index finger on the inner side
      add(sph, knuck, [x, 0.016, -0.04], [0.0112, 0.0122, 0.013]);                     // knuckles (darker: fingers separate)
      add(cyl, leather, [x, -0.006, -0.046], [0.0093, 0.03, 0.0098], [0, 0, 0]);       // proximal phalanx (front face, vertical)
      add(sph, leather, [x, -0.022, -0.04], [0.0097, 0.0105, 0.0112]);                 // curled middle phalanx
    }
    add(cyl, leather, [inner * 0.006, -0.028, -0.03], [0.012, 0.05, 0.012], [0, 0, Math.PI / 2]);  // thumb across
    add(sph, leather, [inner * 0.034, -0.024, -0.026], [0.014, 0.013, 0.016]);                     // thumb base
    add(sph, plate, [side * 0.004, 0.032, -0.008], [0.03, 0.007, 0.034]);                          // knuckle guard plate
    add(cyl, dark, [0, -0.004, 0.05], [0.036, 0.03, 0.034], [Math.PI / 2, 0, 0]);                  // cuff
    add(cyl, glow, [0, 0.03, 0.05], [0.004, 0.032, 0.004], [Math.PI / 2, 0, 0]);                   // rune strip
    // forearm sleeve toward the lower screen corner
    const dir = new THREE.Vector3(side * 0.22, -0.42, 0.88).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    if (FG && FG.sleeve) {
      const sl = new THREE.Mesh(FG.sleeve, sleeve); sl.position.set(0, -0.006, 0.085); sl.quaternion.copy(q); g.add(sl);
      if (FG.bracer) { const br = new THREE.Mesh(FG.bracer, plate); br.position.set(0, -0.006, 0.085).addScaledVector(dir, 0.03); br.quaternion.copy(q); br.rotateY(side > 0 ? 0.4 : Math.PI - 0.4); g.add(br); }
    }
    g.traverse(m => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; m.material = this._fpLit(m.material); } });
    if (window.GWPerf) window.GWPerf.mergeRigid(g, true);
    g.userData.fdir = dir;
    return g;
  },

  // ---------------------------------------------------------------------------------------------
  // Rigged first-person arm (tools/blender_generate_fp_arm.py -> viewmodel_arm.glb). One skinned
  // right forearm + hand: wrist at the origin, elbow at +Z 0.32, fingers along -Z, palm down (-Y),
  // thumb on -X. 17 bones (forearm, hand, 5 x 3 finger joints) posed procedurally by ViewAnim.
  // The left arm is the same rig under a mirror group (scale.x = -1). Returns null until the GLB
  // has loaded (ViewAnim keeps the old fist arms meanwhile).
  buildRiggedArm(heroId) {
    const src = this._glbCache.viewmodel_arm;
    if (!src) { this._loadSingleGLB('viewmodel_arm'); return null; }
    const hData = (window.GODWARS_DATA.HEROES || {})[heroId] || { hexColor: 0x38bdf8, hexAccent: 0xfde047 };
    if (!this._fpTex) this.createWeaponModel('m4a1', heroId, true);
    const FT = this._fpTex || {};
    const root = this._cloneSkinned(src.scene);
    const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
    // dark tactical leather glove (a tan glove read as bare skin at phone size)
    const glove = new THREE.MeshStandardMaterial({ color: lin(0x3a2e26), roughness: 0.58, metalness: 0, skinning: true });
    glove.userData.gwEnv = 0.55;
    const cuff = new THREE.MeshStandardMaterial({ color: lin(0x1f1b18), roughness: 0.66, metalness: 0, skinning: true });
    cuff.userData.gwEnv = 0.45;
    const sleeve = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2b2d31).lerp(new THREE.Color(hData.hexColor), 0.12).convertSRGBToLinear(), roughness: 0.92, metalness: 0.04, map: FT.fabricC || null, normalMap: FT.fabricN || null, skinning: true });
    if (sleeve.normalMap) sleeve.normalScale.set(0.5, 0.5);
    const plate = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2a2c31).lerp(new THREE.Color(hData.hexColor), 0.18).convertSRGBToLinear(), metalness: 0.4, roughness: 0.48, side: THREE.DoubleSide });
    plate.userData.gwEnv = 0.35;          // the viewmodel rig's 1.25x sky env turned a metal bracer into a cyan tube
    const glow = new THREE.MeshBasicMaterial({ color: hData.hexAccent });
    const byName = { arm_glove: glove, arm_cuff: cuff, arm_sleeve: sleeve };
    const bones = {};
    let skinned = null;
    root.traverse(o => {
      if (o.isBone) bones[o.name] = o;
      if (o.isMesh) {
        const swap = (m) => this._fpLit(byName[(m.name || '').replace(/\.\d+$/, '')] || glove);
        o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
        o.castShadow = false; o.receiveShadow = false;
        o.frustumCulled = false;          // camera-attached: bind-pose bounds are wrong once posed
        if (o.isSkinnedMesh) skinned = o;
      }
    });
    if (!skinned || !bones.hand) return null;
    // rest frames in arm space (root at identity) -> per-bone local axes for curl / spread
    root.updateMatrixWorld(true);
    const rootInvQ = new THREE.Quaternion();
    root.getWorldQuaternion(rootInvQ).invert();
    const rest = {}, worldQ = {}, armPos = {};
    const tq = new THREE.Quaternion(), tv = new THREE.Vector3();
    for (const n in bones) {
      const b = bones[n];
      rest[n] = b.quaternion.clone();
      worldQ[n] = rootInvQ.clone().multiply(b.getWorldQuaternion(tq));
      armPos[n] = root.worldToLocal(b.getWorldPosition(tv.set(0, 0, 0)).clone());
    }
    const toLocal = (n, axis) => axis.clone().applyQuaternion(worldQ[n].clone().invert()).normalize();
    const palmN = new THREE.Vector3(0, -1, 0);
    const axes = {};
    for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      for (let k = 1; k <= 3; k++) {
        const n = `${f}_${k}`;
        if (!bones[n]) continue;
        const tip = armPos[`${f}_${k + 1}`] || null;
        let dir;
        if (tip) dir = tip.clone().sub(armPos[n]).normalize();
        else dir = armPos[n].clone().sub(armPos[`${f}_${k - 1}`] || armPos.hand).normalize();
        const toward = f === 'thumb' ? new THREE.Vector3(0.75, -0.66, 0).normalize() : palmN;
        const curl = new THREE.Vector3().crossVectors(dir, toward).normalize();
        axes[n] = { curl: toLocal(n, curl), spread: toLocal(n, palmN) };
      }
    }
    axes.hand = { flex: toLocal('hand', new THREE.Vector3(-1, 0, 0)), dev: toLocal('hand', new THREE.Vector3(0, 1, 0)) };
    if (bones.forearm) axes.forearm = { twist: toLocal('forearm', new THREE.Vector3(0, 0, 1)) };
    // attach rigid gear to a bone, authored in arm space at rest
    const attach = (boneName, mesh, pos, quat) => {
      const b = bones[boneName];
      const inv = new THREE.Matrix4().copy(b.matrixWorld).invert().multiply(root.matrixWorld);
      const m = new THREE.Matrix4().compose(pos, quat || new THREE.Quaternion(), mesh.scale.clone());
      m.premultiply(inv);
      m.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.material = this._fpLit(mesh.material);
      mesh.castShadow = false; mesh.frustumCulled = false;
      b.add(mesh);
      return mesh;
    };
    const sph = this._fistSph || (this._fistSph = new THREE.SphereGeometry(1, 14, 10));
    // knuckle guard: hero-tinted plate over the back of the hand
    const kp = new THREE.Mesh(sph, plate); kp.scale.set(0.034, 0.0065, 0.026);
    attach('hand', kp, new THREE.Vector3(0, 0.0175, -0.058));
    // bracer on the forearm + rune strip
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.041, 0.1, 18, 1, true), plate);
    br.scale.set(1.13, 1, 0.97);
    attach('forearm', br, new THREE.Vector3(0, 0.002, 0.125), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));
    const rs = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.0025, 0.085), glow);
    attach('forearm', rs, new THREE.Vector3(0, 0.0395, 0.125));
    return { root, bones, rest, axes, skinned, worldQ, armPos };
  },

  // Pose helper: finger curl / spread per joint, wrist flex / deviation, forearm twist. `pose`:
  // { curl: {index:[a,b,c], ...thumb}, spread: {index: s, ...}, flex, dev, twist }
  poseRiggedArm(R, pose) {
    const q = this._armQ || (this._armQ = new THREE.Quaternion());
    const q2 = this._armQ2 || (this._armQ2 = new THREE.Quaternion());
    for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
      const c = (pose.curl && pose.curl[f]) || [0, 0, 0];
      const s = (pose.spread && pose.spread[f]) || 0;
      for (let k = 1; k <= 3; k++) {
        const n = `${f}_${k}`, b = R.bones[n], ax = R.axes[n];
        if (!b || !ax) continue;
        b.quaternion.copy(R.rest[n]).multiply(q.setFromAxisAngle(ax.curl, c[k - 1] || 0));
        if (k === 1 && s) b.quaternion.multiply(q2.setFromAxisAngle(ax.spread, s));
      }
    }
    const h = R.bones.hand;
    h.quaternion.copy(R.rest.hand).multiply(q.setFromAxisAngle(R.axes.hand.flex, pose.flex || 0)).multiply(q2.setFromAxisAngle(R.axes.hand.dev, pose.dev || 0));
    if (R.bones.forearm && R.axes.forearm) R.bones.forearm.quaternion.copy(R.rest.forearm).multiply(q.setFromAxisAngle(R.axes.forearm.twist, pose.twist || 0));
  },

  /** 256px engraved rune plate (map + matching emissive mask) for the Mjolnir faces; cached. */
  _runeFaceTex() {
    if (this._runeTex) return this._runeTex;
    const S = 256, mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
    const cm = mk(), cg = mk(), a = cm.getContext('2d'), b = cg.getContext('2d');
    // brushed steel base: fine horizontal streaks
    a.fillStyle = '#8d949d'; a.fillRect(0, 0, S, S);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 900; i++) { const y = rnd() * S, l = 20 + rnd() * 120, x = rnd() * S; a.strokeStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '20,24,30'},${0.05 + rnd() * 0.08})`; a.lineWidth = 1; a.beginPath(); a.moveTo(x, y); a.lineTo(x + l, y); a.stroke(); }
    // bevel frame
    a.strokeStyle = 'rgba(15,18,22,0.85)'; a.lineWidth = 10; a.strokeRect(9, 9, S - 18, S - 18);
    a.strokeStyle = 'rgba(230,236,244,0.55)'; a.lineWidth = 3; a.strokeRect(17, 17, S - 34, S - 34);
    b.fillStyle = '#000'; b.fillRect(0, 0, S, S);
    const both = (fn, glowW) => { a.strokeStyle = 'rgba(12,14,18,0.95)'; fn(a); b.strokeStyle = '#fff'; b.lineWidth = glowW; fn(b); };
    const C = S / 2;
    // knot ring with rune ticks
    both((x) => { x.lineWidth = x === a ? 9 : 4; x.beginPath(); x.arc(C, C, 92, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(C, C, 74, 0, Math.PI * 2); x.stroke(); }, 4);
    both((x) => { x.lineWidth = x === a ? 6 : 3; for (let i = 0; i < 16; i++) { const t = i / 16 * Math.PI * 2, t2 = t + (i % 2 ? 0.22 : -0.22); x.beginPath(); x.moveTo(C + Math.cos(t) * 76, C + Math.sin(t) * 76); x.lineTo(C + Math.cos(t2) * 90, C + Math.sin(t2) * 90); x.stroke(); } }, 3);
    // thurisaz: stave + thorn
    both((x) => { x.lineWidth = x === a ? 16 : 8; x.lineCap = 'square'; x.beginPath(); x.moveTo(C - 18, C - 52); x.lineTo(C - 18, C + 52); x.moveTo(C - 18, C - 26); x.lineTo(C + 26, C); x.lineTo(C - 18, C + 26); x.stroke(); }, 8);
    const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; };
    this._runeTex = { map: tex(cm, true), glow: tex(cg, true) };
    return this._runeTex;
  },

  // First-person hero melee weapon, held in the rigged hand. Origin = centre of the grip, +Y = toward
  // the head / blade (out of the thumb side of the fist). Bevelled extrusions instead of raw boxes.

  /** Tall rune-etched blade texture (map + emissive mask), cached per hero + tone. u = across, v = along. */
  _bladeTex(heroId, dark) {
    const key = heroId + (dark ? 'd' : 'l');
    this._bladeTexC = this._bladeTexC || {};
    if (this._bladeTexC[key]) return this._bladeTexC[key];
    const W = 128, H = 512, mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    const cm = mk(), cg = mk(), a = cm.getContext('2d'), b = cg.getContext('2d');
    let seed = 0; for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647; seed = seed || 9;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // across the blade: bright honed edges -> mid flat -> dark fuller groove in the centre
    const g = a.createLinearGradient(0, 0, W, 0);
    const E = dark ? '#7d838c' : '#f4f7fb', M = dark ? '#2f343b' : '#a7aeb8', F = dark ? '#16191e' : '#6c737d';
    g.addColorStop(0, E); g.addColorStop(0.14, M); g.addColorStop(0.4, M); g.addColorStop(0.44, F); g.addColorStop(0.56, F); g.addColorStop(0.6, M); g.addColorStop(0.86, M); g.addColorStop(1, E);
    a.fillStyle = g; a.fillRect(0, 0, W, H);
    for (let i = 0; i < 500; i++) { const x = rnd() * W, y = rnd() * H, l = 20 + rnd() * 90; a.strokeStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.04 + rnd() * 0.07})`; a.lineWidth = 1; a.beginPath(); a.moveTo(x, y); a.lineTo(x, y + l); a.stroke(); }
    b.fillStyle = '#000'; b.fillRect(0, 0, W, H);
    // dark blades (Hela / Hades) also glow faintly along the edge
    if (dark) { const eg = b.createLinearGradient(0, 0, W, 0); eg.addColorStop(0, 'rgba(255,255,255,0.75)'); eg.addColorStop(0.07, 'rgba(255,255,255,0)'); eg.addColorStop(0.93, 'rgba(255,255,255,0)'); eg.addColorStop(1, 'rgba(255,255,255,0.75)'); b.fillStyle = eg; b.fillRect(0, H * 0.04, W, H * 0.92); }
    // a column of elder-futhark-like glyphs down the fuller
    const cx = W / 2, cell = 34;
    for (let y = H * 0.07; y < H * 0.78; y += cell) {
      const strokes = [[0, -0.5, 0, 0.5]];
      const kinds = Math.floor(rnd() * 5);
      if (kinds === 0) strokes.push([0, -0.5, 0.42, -0.15], [0, -0.1, 0.42, 0.25]);
      else if (kinds === 1) strokes.push([0, -0.2, 0.4, -0.5], [0, -0.2, -0.4, -0.5]);
      else if (kinds === 2) strokes.push([0, -0.5, 0.4, -0.2], [0.4, -0.2, 0, 0.1]);
      else if (kinds === 3) strokes.push([-0.4, -0.35, 0.4, 0.35], [0.4, -0.35, -0.4, 0.35]);
      else strokes.push([0, 0, 0.4, -0.4], [0, 0, 0.4, 0.4]);
      for (const [ctx, w, col] of [[a, 5, 'rgba(8,10,12,0.95)'], [b, 3, '#fff']]) {
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath();
        for (const st of strokes) { ctx.moveTo(cx + st[0] * cell * 0.55, y + st[1] * cell * 0.7); ctx.lineTo(cx + st[2] * cell * 0.55, y + st[3] * cell * 0.7); }
        ctx.stroke();
      }
    }
    const tex = (c) => { const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; };
    return (this._bladeTexC[key] = { map: tex(cm), glow: tex(cg) });
  },

  createFPMeleeWeapon(heroId) {
    const h = (window.GODWARS_DATA.HEROES || {})[heroId] || { hexColor: 0x38bdf8, hexAccent: 0xfde047 };
    const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
    const FT = this._fpTex || {};
    const steel = new THREE.MeshStandardMaterial({ color: lin(0xb9c0c8), metalness: 0.9, roughness: 0.28 });
    const dsteel = new THREE.MeshStandardMaterial({ color: lin(0x535a64), metalness: 0.85, roughness: 0.36 });
    const gold = new THREE.MeshStandardMaterial({ color: lin(0xc9973a), metalness: 0.9, roughness: 0.3 });
    const wrap = new THREE.MeshStandardMaterial({ color: lin(0x3a2a1f), roughness: 0.75, metalness: 0, normalMap: FT.leatherN || null });
    const glowC = new THREE.Color(h.hexColor);
    const glow = new THREE.MeshStandardMaterial({ color: lin(0x111111), emissive: glowC, emissiveIntensity: 1.6, roughness: 0.4 });
    const g = new THREE.Group();
    const add = (geo, mat, p, r, s) => { const m = new THREE.Mesh(geo, mat); if (p) m.position.set(p[0], p[1], p[2]); if (r) m.rotation.set(r[0], r[1], r[2]); if (s) m.scale.set(s[0], s[1], s[2]); g.add(m); return m; };
    // bevelled blade from a 2D outline (x = width, y = length), extruded thin along Z
    // engraved = the flat faces get a rune-etched steel texture (UVs remapped to the outline's bbox)
    const engr = (dark) => {
      const T = this._bladeTex(heroId, dark);
      const m = new THREE.MeshStandardMaterial({ color: lin(dark ? 0x9aa0a8 : 0xe2e6ec), map: T.map, emissive: glowC, emissiveMap: T.glow, emissiveIntensity: 1.5, metalness: 0.85, roughness: dark ? 0.38 : 0.26 });
      m.userData.gwEnv = 0.9;
      return m;
    };
    const blade = (pts, depth, bevel, mat, y0, engraved) => {
      const sh = new THREE.Shape();
      sh.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
      const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 2, curveSegments: 4 });
      if (engraved) {
        let x0 = 1e9, x1 = -1e9, ya = 1e9, yb = -1e9;
        for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); ya = Math.min(ya, q[1]); yb = Math.max(yb, q[1]); }
        const uv = geo.attributes.uv, cap = geo.groups[0];
        for (let i = cap.start; i < cap.start + cap.count; i++) uv.setXY(i, (uv.getX(i) - x0) / (x1 - x0), (uv.getY(i) - ya) / (yb - ya));
      }
      geo.translate(0, y0 || 0, -depth / 2);
      geo.computeVertexNormals();
      return add(geo, engraved ? [engraved, mat] : mat);
    };
    const grip = (len, r) => {
      add(new THREE.CylinderGeometry(r, r * 1.05, len, 12), wrap);
      for (let i = 0; i < 4; i++) add(new THREE.TorusGeometry(r * 1.02, r * 0.18, 5, 12), wrap, [0, -len / 2 + (i + 0.5) * len / 4, 0], [Math.PI / 2, 0, 0.3]);
    };
    if (heroId === 'thor') {
      // Mjolnir: short wrapped haft, rune-cut head with bevelled faces
      grip(0.13, 0.0135);
      add(new THREE.CylinderGeometry(0.016, 0.016, 0.05, 10), gold, [0, 0.09, 0]);
      add(new THREE.SphereGeometry(0.02, 12, 8), gold, [0, -0.075, 0]);
      const hd = new THREE.Shape();
      const w = 0.062, hh = 0.045, c = 0.012;
      hd.moveTo(-w + c, -hh); hd.lineTo(w - c, -hh); hd.lineTo(w, -hh + c); hd.lineTo(w, hh - c); hd.lineTo(w - c, hh); hd.lineTo(-w + c, hh); hd.lineTo(-w, hh - c); hd.lineTo(-w, -hh + c);
      const hg = new THREE.ExtrudeGeometry(hd, { depth: 0.075, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.007, bevelSegments: 2 });
      hg.translate(0, 0, -0.0375); hg.computeVertexNormals();
      // caps (the broad sides facing the camera) get the engraved plate too: remap their shape-space UVs to 0..1
      const rt = this._runeFaceTex(), huv = hg.attributes.uv, cap = hg.groups[0];
      for (let i = cap.start; i < cap.start + cap.count; i++) huv.setXY(i, (huv.getX(i) + w) / (2 * w), (huv.getY(i) + hh) / (2 * hh));
      const face = new THREE.MeshStandardMaterial({ color: lin(0xb4bbc4), map: rt.map, emissive: glowC, emissiveMap: rt.glow, emissiveIntensity: 1.25, metalness: 0.75, roughness: 0.42 });
      face.userData.gwEnv = 0.9;
      add(hg, [face, dsteel], [0, 0.155, 0], [0, Math.PI / 2, 0]);
      add(new THREE.BoxGeometry(0.097, 0.006, 0.139), glow, [0, 0.155, 0]);
      for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.1, 0.1, 0.008), gold, [0, 0.155, sz * 0.058], null, [1, 1, 1]).scale.set(1.02, 1.02, 1);
      // face plates (striking ends): same engraved steel -- Thor's rune (thurisaz) in a knot ring, faint storm glow
      for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.076, 0.076, 0.012), [dsteel, dsteel, dsteel, dsteel, face, face], [0, 0.155, sz * 0.066]);
    } else if (heroId === 'loki') {
      // Frost dagger: curved leaf blade, gold crossguard
      grip(0.1, 0.012);
      add(new THREE.BoxGeometry(0.075, 0.013, 0.022), gold, [0, 0.058, 0]);
      add(new THREE.SphereGeometry(0.016, 10, 8), gold, [0, -0.06, 0]);
      blade([[-0.017, 0], [0.017, 0], [0.024, 0.07], [0.012, 0.16], [-0.004, 0.215], [-0.012, 0.12], [-0.02, 0.05]], 0.004, 0.0025, steel, 0.064, engr(false));
      // serpent-horn guard + frost gem pommel
      for (const sx of [-1, 1]) add(new THREE.TorusGeometry(0.02, 0.0035, 5, 10, Math.PI * 0.55), gold, [sx * 0.03, 0.068, 0], [0, sx < 0 ? Math.PI : 0, -0.25]);
      add(new THREE.OctahedronGeometry(0.011, 0), glow, [0, -0.074, 0], null, [1, 1.5, 1]);
    } else if (heroId === 'hades') {
      // Stygian bident, choked up: shaft runs back past the fist
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.46, 10), dsteel, [0, 0.06, 0]);
      grip(0.1, 0.0135);
      add(new THREE.BoxGeometry(0.09, 0.016, 0.02), gold, [0, 0.29, 0]);
      const tineM = engr(true);
      for (const sx of [-1, 1]) blade([[-0.008, 0], [0.008, 0], [0.004, 0.14], [0, 0.17], [-0.004, 0.14]], 0.006, 0.002, dsteel, 0.295, tineM).position.x = sx * 0.034;
      // barbs on the tines' outer edge, gold collars down the shaft, soul orb in a gold cage
      for (const sx of [-1, 1]) add(new THREE.ConeGeometry(0.005, 0.03, 4), dsteel, [sx * 0.046, 0.33, 0], [0, 0, sx * 0.55]);
      for (const y of [0.25, 0.2, -0.1]) add(new THREE.TorusGeometry(0.0135, 0.0028, 5, 12), gold, [0, y, 0], [Math.PI / 2, 0, 0]);
      add(new THREE.SphereGeometry(0.016, 10, 8), glow, [0, 0.29, 0]);
      add(new THREE.TorusGeometry(0.019, 0.0022, 4, 14), gold, [0, 0.29, 0], [0, 0, 0]);
      add(new THREE.TorusGeometry(0.019, 0.0022, 4, 14), gold, [0, 0.29, 0], [0, Math.PI / 2, 0]);
    } else if (heroId === 'zeus') {
      // Master bolt: jagged gold-and-light thunderbolt held at its waist
      grip(0.08, 0.0135);
      const bolt = [[-0.012, 0], [0.016, 0], [0.004, 0.06], [0.026, 0.06], [-0.006, 0.17], [0.002, 0.095], [-0.02, 0.095]];
      blade(bolt, 0.012, 0.003, glow, 0.045);
      const low = blade(bolt, 0.012, 0.003, glow, 0.045); low.rotation.z = Math.PI;
      // gold casing a little wider than the light core: reads as a forged bolt, not a flat neon sticker
      const rim = bolt.map(q => [q[0] * 1.32, q[1] * 1.05 - 0.004]);
      blade(rim, 0.006, 0.002, gold, 0.045);
      const rlow = blade(rim, 0.006, 0.002, gold, 0.045); rlow.rotation.z = Math.PI;
      for (const sy of [-1, 1]) add(new THREE.OctahedronGeometry(0.009, 0), glow, [0, sy * 0.012, 0.009], null, [1, 1, 0.6]);
      add(new THREE.TorusGeometry(0.02, 0.005, 6, 14), gold, [0, 0.045, 0], [Math.PI / 2, 0, 0]);
      add(new THREE.TorusGeometry(0.02, 0.005, 6, 14), gold, [0, -0.045, 0], [Math.PI / 2, 0, 0]);
    } else if (heroId === 'hela') {
      // Necroblade: long black sword, green edge
      grip(0.12, 0.0125);
      add(new THREE.BoxGeometry(0.11, 0.015, 0.026), dsteel, [0, 0.067, 0]);
      add(new THREE.SphereGeometry(0.017, 10, 8), dsteel, [0, -0.07, 0]);
      add(new THREE.ConeGeometry(0.008, 0.03, 5), dsteel, [0, -0.095, 0], [Math.PI, 0, 0]);
      // antler-spike crossguard tips and a green gem in the guard
      for (const sx of [-1, 1]) add(new THREE.ConeGeometry(0.006, 0.045, 5), dsteel, [sx * 0.062, 0.082, 0], [0, 0, -sx * 0.5]);
      add(new THREE.OctahedronGeometry(0.01, 0), glow, [0, 0.067, 0.014], null, [1, 1.3, 0.6]);
      add(new THREE.OctahedronGeometry(0.01, 0), glow, [0, 0.067, -0.014], null, [1, 1.3, 0.6]);
      blade([[-0.022, 0], [0.022, 0], [0.018, 0.3], [0, 0.37], [-0.018, 0.3]], 0.006, 0.003, dsteel, 0.074, engr(true));
    } else {
      // Valkyrie: winged short spear, leaf blade
      add(new THREE.CylinderGeometry(0.011, 0.011, 0.42, 10), dsteel, [0, 0.05, 0]);
      grip(0.1, 0.0135);
      add(new THREE.CylinderGeometry(0.016, 0.012, 0.04, 10), gold, [0, 0.27, 0]);
      // swept gold wing guard: three tapered feathers a side
      const feather = [[0, -0.004], [0.006, 0.004], [0.004, 0.05], [0, 0.056], [-0.004, 0.05], [-0.006, 0.004]];
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
        const f = blade(feather.map(q => [q[0], q[1] * (1 - k * 0.2)]), 0.004, 0.0012, gold, 0);
        f.position.set(sx * 0.012, 0.268 - k * 0.006, 0); f.rotation.z = -sx * (0.85 + k * 0.32);
      }
      blade([[-0.02, 0], [0.02, 0], [0.026, 0.06], [0, 0.17], [-0.026, 0.06]], 0.005, 0.003, steel, 0.29, engr(false));
      for (const y of [0.0, 0.11]) add(new THREE.TorusGeometry(0.0125, 0.0025, 5, 12), gold, [0, y, 0], [Math.PI / 2, 0, 0]);
    }
    // reach: how far the head / blade sticks out of the fist (long weapons are angled away from the crosshair)
    g.userData.reach = { thor: 0.2, loki: 0.28, hades: 0.47, zeus: 0.22, hela: 0.45 }[heroId] || 0.46;
    g.traverse(m => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false; m.material = this._fpLit(m.material); } });
    // blades are held edge-forward, which hid their etched flats from the camera: roll them part-way
    // toward the viewer inside an outer group (ViewAnim drives the outer group's transform)
    const roll = { loki: 0.85, hela: 0.8, valkyrie: 0.75, hades: 0.6, zeus: 0.7 }[heroId] || 0;
    if (!roll) return g;
    const outer = new THREE.Group();
    outer.userData = g.userData; g.userData = {};
    g.rotation.y = roll; outer.add(g);
    return outer;
  },

  // Glide wings (deployed below 68 m): two feathered wings, 3 rows of tapered feathers merged into one
  // mesh per wing, root-gold -> hero-colour gradient, additive glow. Hinged at the shoulder blades so
  // they unfold on deploy, beat slowly and tilt with banking (see animateGlideWings).
  buildGlideWings(heroHex) {
    if (!this._featherGeo) {
      // tapered feather blade along +X, 1 m long
      const sh = new THREE.Shape();
      sh.moveTo(0, -0.05); sh.quadraticCurveTo(0.45, -0.13, 1.0, 0.0); sh.quadraticCurveTo(0.45, 0.1, 0, 0.05); sh.lineTo(0, -0.05);
      this._featherGeo = new THREE.ShapeGeometry(sh, 6).toNonIndexed();
    }
    const base = this._featherGeo;
    const gold = new THREE.Color(0xffe6a0), hero = new THREE.Color(heroHex || 0x7dd3fc), tipC = new THREE.Color(0xffffff);
    const mkWing = (side) => {
      const pos = [], col = [];
      const v = new THREE.Vector3(), c = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      const rows = [
        { n: 9, len: [2.3, 1.25], spread: [0.55, -0.55], z: -0.06, y: 0.0, w: 1.5 },   // primaries
        { n: 8, len: [1.35, 0.85], spread: [0.5, -0.45], z: -0.03, y: 0.06, w: 1.25 }, // secondaries
        { n: 6, len: [0.8, 0.55], spread: [0.45, -0.3], z: 0.0, y: 0.1, w: 1.1 }       // coverts
      ];
      const pa = base.attributes.position;
      rows.forEach((r, ri) => {
        for (let i = 0; i < r.n; i++) {
          const f = i / (r.n - 1);
          const len = r.len[0] + (r.len[1] - r.len[0]) * f;
          const ang = r.spread[0] + (r.spread[1] - r.spread[0]) * f;    // fan: up-and-out to down-and-back
          e.set(0, side * (0.25 + f * 0.35), side * ang);
          q.setFromEuler(e);
          m.compose(new THREE.Vector3(side * 0.05 * f, r.y - f * 0.05, r.z - f * 0.08), q, new THREE.Vector3(side * len, r.w * (0.9 + 0.2 * (1 - f)), 1));
          for (let k = 0; k < pa.count; k++) {
            v.fromBufferAttribute(pa, k);
            const along = v.x;                                         // 0 root .. 1 tip
            v.applyMatrix4(m);
            pos.push(v.x, v.y, v.z);
            c.copy(gold).lerp(hero, Math.min(1, along * 1.25)).lerp(tipC, Math.max(0, along - 0.85) * 2).multiplyScalar((0.35 + 0.4 * (1 - ri * 0.3)) * (0.55 + 0.45 * along));
            col.push(c.r, c.g, c.b);
          }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeBoundingSphere();
      return g;
    };
    if (!this._wingMat) this._wingMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true });
    const root = new THREE.Group();
    root.position.set(0, 1.42, -0.2);      // between the shoulder blades (character faces +Z)
    const wings = [];
    for (const side of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(side * 0.12, 0, 0);
      const mesh = new THREE.Mesh(mkWing(side), this._wingMat);
      mesh.frustumCulled = false;
      hinge.add(mesh);
      hinge.userData.side = side;
      root.add(hinge);
      wings.push(hinge);
    }
    root.userData.wings = wings;
    root.userData.open = 0;
    root.visible = false;
    return root;
  },

  animateGlideWings(root, t, dt, bank = 0) {
    if (!root || !root.userData.wings) return;
    const u = root.userData;
    u.open = Math.min(1, u.open + dt * 3.2);                   // unfold over ~0.3 s
    const o = 1 - Math.pow(1 - u.open, 3);
    const beat = Math.sin(t * 3.4) * 0.16 + Math.sin(t * 7.1) * 0.03;
    for (const w of u.wings) {
      const sd = w.userData.side;
      w.rotation.set(0.1, sd * (1.1 - 0.85 * o), sd * (beat - bank * sd * 0.18 + (1 - o) * -0.9));
      w.scale.setScalar(0.25 + 0.75 * o);
    }
  },

  // First-person "viewmodel light rig": the gun and hands sit in the camera's own shadow and the world
  // sun is often behind the player, so they rendered as black silhouettes. Every FPS lights its
  // viewmodel separately; here a camera-space key + rim term is injected into a clone of the material
  // (world materials are untouched, no extra scene lights -> no extra cost elsewhere).
  /**
   * Leaf-card foliage (tools/blender_generate_trees_v2.py: <id>_foliage / <id>_core materials).
   * - keeps the baked OUTWARD normal on back faces (three flips it for DoubleSide, which turned half
   *   the cards black and made the crown flicker as the camera moved),
   * - wind: slow per-tree sway + leaf flutter, phase from the instance position,
   * - alpha-cut shadow (customDepthMaterial) instead of square card shadows,
   * - meshes are flagged in userData so the static batcher leaves them (it would drop the depth material).
   */
  foliagePass(root) {
    if (!root) return;
    const U = this._windU || (this._windU = { value: 0 });
    const tick = () => { U.value = performance.now() * 0.001; };
    root.traverse(m => {
      if (!m.isMesh || !m.material) return;
      const mat = m.material, n = mat.name || '';
      const isLeaf = /_foliage$/.test(n), isCore = /_core$/.test(n);
      if (!isLeaf && !isCore) return;
      m.userData.gwFoliage = true;
      if (isLeaf) {
        if (!mat.userData.gwFoliage) {
          mat.userData.gwFoliage = true;
          mat.side = THREE.DoubleSide;
          mat.alphaTest = mat.alphaTest || 0.5;
          mat.transparent = false;
          mat.envMapIntensity = 0.35;
          const nfb = THREE.ShaderChunk.normal_fragment_begin.replace('normal = normal * faceDirection;', '');
          mat.onBeforeCompile = (sh) => {
            sh.uniforms.gwTime = U;
            sh.vertexShader = 'uniform float gwTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
              #ifdef USE_INSTANCING
                vec3 gwIp = instanceMatrix[3].xyz;
              #else
                vec3 gwIp = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
              #endif
              float gwH = clamp(transformed.y * 0.14, 0.0, 1.4);
              float gwSway = sin(gwTime * 1.3 + gwIp.x * 0.13 + gwIp.z * 0.11) * 0.09 * gwH;
              float gwFl = sin(gwTime * 4.7 + dot(transformed, vec3(1.9, 2.3, 1.3))) * 0.035 * gwH;
              transformed.x += gwSway + gwFl;
              transformed.z += gwSway * 0.55 - gwFl * 0.7;
              transformed.y += gwFl * 0.5;`);
            sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', nfb);
          };
          mat.customProgramCacheKey = () => 'gwFoliage';
          mat.needsUpdate = true;
          mat.userData.gwDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: 0.5 });
        }
        m.customDepthMaterial = mat.userData.gwDepth;
        m.onBeforeRender = tick;
      } else if (!mat.userData.gwFoliage) {
        mat.userData.gwFoliage = true;
        mat.envMapIntensity = 0.25;
      }
    });
  },

  _fpLit(mat) {
    if (Array.isArray(mat)) return mat.map(x => this._fpLit(x));
    if (!mat || !mat.isMeshStandardMaterial || mat.userData.gwFpLit) return mat;
    this._fpLitCache = this._fpLitCache || new Map();
    let m = this._fpLitCache.get(mat.uuid);
    if (m) return m;
    m = mat.clone();
    m.userData.gwFpLit = true;
    // rough fabric / leather barely reflects: at 1.25x the sky env rimmed every sleeve in glowing cyan
    m.envMapIntensity = mat.userData.gwEnv != null ? mat.userData.gwEnv : ((m.roughness || 0) > 0.8 ? 0.4 : Math.max(m.envMapIntensity || 1, 1.25));
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 gwN = geometry.normal;
          vec3 gwKey = normalize(vec3(-0.45, 0.75, 0.55));      // camera space: upper-left, toward viewer
          float gwNd = max(dot(gwN, gwKey), 0.0);
          vec3 gwHv = normalize(gwKey + geometry.viewDir);
          float gwSh = exp2(mix(9.0, 2.5, material.specularRoughness)) ;
          float gwSp = pow(max(dot(gwN, gwHv), 0.0), gwSh) * (gwSh + 2.0) / 8.0;
          vec3 gwC = vec3(1.0, 0.96, 0.9) * 1.15;
          reflectedLight.directDiffuse += gwC * gwNd * BRDF_Diffuse_Lambert(material.diffuseColor);
          reflectedLight.directSpecular += gwC * gwNd * gwSp * material.specularColor * 0.6;
          float gwRim = pow(1.0 - max(dot(gwN, geometry.viewDir), 0.0), 3.0);  // edge separation
          reflectedLight.directSpecular += vec3(0.55, 0.62, 0.75) * gwRim * 0.35 * (material.specularColor + 0.1);
        }`);
    };
    m.customProgramCacheKey = () => 'gwFpLit';
    this._fpLitCache.set(mat.uuid, m);
    return m;
  },

  getPBR(name) {
    const key = `pbr_${name}`;
    if (this._texCache[key]) return this._texCache[key];
    const low = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || /lowtex/.test(location.search);
    const dir = low ? 'assets/textures/512/' : 'assets/textures/';
    const loader = new THREE.TextureLoader();
    if (location.protocol === 'file:') loader.crossOrigin = undefined; // anonymous CORS blocks file:// images
    const prep = (t, srgb) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = low ? 4 : 8;
      if (srgb) t.encoding = THREE.sRGBEncoding;
      return t;
    };
    const set = {
      map: prep(loader.load(`${dir}${name}_albedo.jpg`), true),
      normalMap: prep(loader.load(`${dir}${name}_normal.jpg`), false)
    };
    this._texCache[key] = set;
    return set;
  },

  getSurfaceTexture(type = 'marble_wall', repeatX = 4, repeatY = 4) {
    const key = `surf_${type}_${repeatX}_${repeatY}`;
    if (this._texCache[key]) return this._texCache[key];

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    // Shared helpers for the procedural PBR-ish surfaces (seeded so every session looks identical).
    let seed = type.length * 7919 + 17;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const speckle = (count, alpha, light) => {
      for (let i = 0; i < count; i++) {
        const v = light ? 255 : 0;
        ctx.fillStyle = `rgba(${v},${v},${v},${(rnd() * alpha).toFixed(3)})`;
        const sz = 1 + rnd() * 2.2;
        ctx.fillRect(rnd() * canvas.width, rnd() * canvas.height, sz, sz);
      }
    };
    const grime = (alpha) => {
      for (let i = 0; i < 18; i++) {
        const x = rnd() * canvas.width, y = rnd() * canvas.height, r = 30 + rnd() * 90;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(60,50,38,${alpha})`); g.addColorStop(1, 'rgba(60,50,38,0)');
        ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    };
    const crack = (n) => {
      ctx.strokeStyle = 'rgba(40,34,28,0.45)'; ctx.lineWidth = 1;
      for (let i = 0; i < n; i++) {
        let x = rnd() * canvas.width, y = rnd() * canvas.height;
        ctx.beginPath(); ctx.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 26; y += (rnd() - 0.5) * 26; ctx.lineTo(x, y); }
        ctx.stroke();
      }
    };

    if (['marble_wall', 'marble_floor', 'asgard_stone', 'metal_panel', 'basalt', 'rock'].includes(type)) {
      canvas.width = 512; canvas.height = 512;
    }

    if (type === 'marble_wall') {
      // Weathered limestone ashlar: staggered courses, per-block tone, recessed mortar, rain streaks.
      ctx.fillStyle = '#5d564c'; // mortar
      ctx.fillRect(0, 0, 512, 512);
      const rows = 8, rh = 512 / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 3 + (r % 2);
        const bw = 512 / cols;
        const off = (r % 2) * bw * 0.5;
        for (let c = -1; c <= cols; c++) {
          const x = c * bw + off, y = r * rh;
          const t = 0.82 + rnd() * 0.18;
          const base = [222 * t, 210 * t, 188 * t].map(v => v | 0);
          ctx.fillStyle = `rgb(${base})`;
          ctx.fillRect(x + 3, y + 3, bw - 6, rh - 6);
          // top bevel highlight + bottom AO inside each block
          ctx.fillStyle = 'rgba(255,250,235,0.22)'; ctx.fillRect(x + 3, y + 3, bw - 6, 3);
          ctx.fillStyle = 'rgba(40,32,24,0.22)'; ctx.fillRect(x + 3, y + rh - 7, bw - 6, 4);
        }
      }
      grime(0.16);
      // vertical rain streaks
      for (let i = 0; i < 40; i++) {
        const x = rnd() * 512, len = 40 + rnd() * 160, y = rnd() * 300;
        const g = ctx.createLinearGradient(x, y, x, y + len);
        g.addColorStop(0, 'rgba(70,60,48,0.18)'); g.addColorStop(1, 'rgba(70,60,48,0)');
        ctx.fillStyle = g; ctx.fillRect(x, y, 2 + rnd() * 4, len);
      }
      crack(10);
      speckle(5000, 0.12, false);
      speckle(2500, 0.10, true);
      // single gilded frieze band (kept from the original Asgard look, subtler)
      ctx.fillStyle = 'rgba(196,150,60,0.85)';
      ctx.fillRect(0, 0, 512, 7);
    } else if (type === 'marble_floor') {
      // Large worn paving flags with irregular tones, dark grout, dirt in the joints and scuffs.
      ctx.fillStyle = '#4a443b';
      ctx.fillRect(0, 0, 512, 512);
      const n = 4, sz = 512 / n;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const t = 0.78 + rnd() * 0.22;
          const warm = rnd() * 14;
          ctx.fillStyle = `rgb(${(200 * t + warm) | 0},${(192 * t + warm * 0.6) | 0},${(176 * t) | 0})`;
          ctx.fillRect(c * sz + 3, r * sz + 3, sz - 6, sz - 6);
          // edge darkening toward the grout
          const g = ctx.createLinearGradient(c * sz, r * sz, c * sz, r * sz + sz);
          g.addColorStop(0, 'rgba(255,255,255,0.08)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(30,24,18,0.18)');
          ctx.fillStyle = g; ctx.fillRect(c * sz + 3, r * sz + 3, sz - 6, sz - 6);
        }
      }
      grime(0.22);
      crack(14);
      speckle(7000, 0.14, false);
      speckle(3000, 0.08, true);
    } else if (type === 'asgard_stone') {
      // Rough quarried cliff stone: irregular blocks, cool-grey with moss creeping in the joints.
      ctx.fillStyle = '#3a3a36';
      ctx.fillRect(0, 0, 512, 512);
      for (let r = 0; r < 10; r++) {
        let x = -rnd() * 40;
        const h = 51;
        while (x < 512) {
          const w = 50 + rnd() * 70;
          const t = 0.7 + rnd() * 0.3;
          ctx.fillStyle = `rgb(${(150 * t) | 0},${(146 * t) | 0},${(136 * t) | 0})`;
          ctx.beginPath();
          ctx.moveTo(x + 3 + rnd() * 4, r * h + 3 + rnd() * 3);
          ctx.lineTo(x + w - 3 - rnd() * 4, r * h + 2 + rnd() * 3);
          ctx.lineTo(x + w - 2 - rnd() * 4, r * h + h - 3 - rnd() * 3);
          ctx.lineTo(x + 2 + rnd() * 4, r * h + h - 2 - rnd() * 3);
          ctx.closePath(); ctx.fill();
          x += w;
        }
      }
      for (let i = 0; i < 30; i++) {
        const x = rnd() * 512, y = rnd() * 512, rr = 10 + rnd() * 34;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
        g.addColorStop(0, 'rgba(78,104,52,0.45)'); g.addColorStop(1, 'rgba(78,104,52,0)');
        ctx.fillStyle = g; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      }
      crack(16);
      speckle(8000, 0.18, false);
      speckle(4000, 0.10, true);
    } else if (type === 'metal_panel') {
      // Painted industrial plating: riveted panels, seams, chipped edges, oil grime. Matte, not a mirror.
      ctx.fillStyle = '#2a2d31';
      ctx.fillRect(0, 0, 512, 512);
      const pw = 128, ph = 256;
      for (let y = 0; y < 512; y += ph) for (let x = 0; x < 512; x += pw) {
        const t = 0.85 + rnd() * 0.15;
        ctx.fillStyle = `rgb(${(170 * t) | 0},${(174 * t) | 0},${(178 * t) | 0})`;
        ctx.fillRect(x + 2, y + 2, pw - 4, ph - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(x + 2, y + 2, pw - 4, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 2, y + ph - 5, pw - 4, 3);
        ctx.fillStyle = 'rgba(30,30,32,0.75)';
        for (const [rx, ry] of [[8, 8], [pw - 12, 8], [8, ph - 12], [pw - 12, ph - 12], [8, ph / 2], [pw - 12, ph / 2]]) {
          ctx.beginPath(); ctx.arc(x + rx + 2, y + ry + 2, 2.6, 0, Math.PI * 2); ctx.fill();
        }
      }
      // hazard stripe band, like a working foundry
      ctx.save(); ctx.beginPath(); ctx.rect(0, 470, 512, 34); ctx.clip();
      for (let i = -2; i < 20; i++) { ctx.fillStyle = i % 2 ? '#c9a227' : '#24262a'; ctx.beginPath(); ctx.moveTo(i * 32, 504); ctx.lineTo(i * 32 + 32, 470); ctx.lineTo(i * 32 + 64, 470); ctx.lineTo(i * 32 + 32, 504); ctx.fill(); }
      ctx.restore();
      grime(0.22);
      speckle(6000, 0.16, false);
      speckle(2500, 0.12, true);
    } else if (type === 'basalt') {
      // Dark volcanic basalt blocks with faint teal mineral veins (Helheim / obsidian surfaces).
      ctx.fillStyle = '#121416';
      ctx.fillRect(0, 0, 512, 512);
      for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) {
        const t = 0.75 + rnd() * 0.25;
        ctx.fillStyle = `rgb(${(78 * t) | 0},${(80 * t) | 0},${(86 * t) | 0})`;
        const off = (r % 2) * 64;
        ctx.fillRect(c * 128 + off - 64 + 3, r * 85 + 3, 122, 79);
        ctx.fillRect(c * 128 + off + 64 + 3, r * 85 + 3, 122, 79);
      }
      ctx.strokeStyle = 'rgba(45,212,191,0.28)'; ctx.lineWidth = 1.4;
      for (let i = 0; i < 9; i++) { let x = rnd() * 512, y = rnd() * 512; ctx.beginPath(); ctx.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (rnd() - 0.5) * 50; y += rnd() * 30; ctx.lineTo(x, y); } ctx.stroke(); }
      speckle(9000, 0.22, false);
      speckle(3000, 0.10, true);
    } else if (type === 'rock') {
      // Natural cliff rock: layered strata + noise blotches, no bricks (boulders used to look tiled).
      const g0 = ctx.createLinearGradient(0, 0, 0, 512);
      g0.addColorStop(0, '#8f8a80'); g0.addColorStop(1, '#77736b');
      ctx.fillStyle = g0; ctx.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 22; i++) {
        const y = rnd() * 512, h = 6 + rnd() * 26, t = rnd();
        ctx.fillStyle = t > 0.5 ? `rgba(60,56,50,${0.10 + rnd() * 0.15})` : `rgba(200,192,176,${0.08 + rnd() * 0.12})`;
        ctx.beginPath(); ctx.moveTo(0, y);
        for (let x = 0; x <= 512; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 6 + (rnd() - 0.5) * 4);
        ctx.lineTo(512, y + h); ctx.lineTo(0, y + h); ctx.fill();
      }
      for (let i = 0; i < 60; i++) {
        const x = rnd() * 512, y = rnd() * 512, rr = 8 + rnd() * 40;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
        const dark = rnd() > 0.45;
        g.addColorStop(0, dark ? 'rgba(45,42,38,0.30)' : 'rgba(215,208,192,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      }
      for (let i = 0; i < 18; i++) {
        const x = rnd() * 512, y = rnd() * 512, rr = 10 + rnd() * 26;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
        g.addColorStop(0, 'rgba(84,110,56,0.35)'); g.addColorStop(1, 'rgba(84,110,56,0)');
        ctx.fillStyle = g; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      }
      crack(22);
      speckle(10000, 0.18, false);
      speckle(5000, 0.12, true);
    } else if (type === 'lush_grass') {
      // Euphoria-Style Sunlit Emerald-Olive Fantasy Meadow Texture
      // Neutral light-olive mottled meadow; hue comes from terrain vertex paint (multiplied).
      // Seeded random (no modulo lattice) so tiling reads as natural turf, not diagonal stripes.
      let seed = 1337;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
      ctx.fillStyle = '#b4c08a';
      ctx.fillRect(0, 0, 256, 256);
      const blot = (x, y, r, col, a) => {
        for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
          const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          g.addColorStop(0, col.replace('A', a)); g.addColorStop(1, col.replace('A', 0));
          ctx.fillStyle = g; ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        }
      };
      for (let i = 0; i < 26; i++) blot(rnd() * 256, rnd() * 256, 30 + rnd() * 60, i % 3 === 0 ? 'rgba(214,206,140,A)' : i % 3 === 1 ? 'rgba(120,150,90,A)' : 'rgba(160,175,110,A)', 0.55);
      const blades = ['rgba(90,120,60,0.55)', 'rgba(140,165,95,0.5)', 'rgba(205,215,150,0.45)', 'rgba(70,95,50,0.5)'];
      ctx.lineCap = 'round';
      for (let i = 0; i < 2600; i++) {
        const x = rnd() * 256, y = rnd() * 256, len = 2 + rnd() * 5, ang = -Math.PI / 2 + (rnd() - 0.5) * 1.2;
        ctx.strokeStyle = blades[(rnd() * blades.length) | 0];
        ctx.lineWidth = 0.8 + rnd() * 0.9;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); ctx.stroke();
      }
    } else if (type === 'wood_gold') {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = '#92400e';
      for (let y = 0; y < 256; y += 32) ctx.fillRect(0, y + 3, 256, 26);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(0, 120, 256, 14);
    } else if (type === 'molten_lava') {
      ctx.fillStyle = '#450a0a';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 7;
      for (let i = 0; i < 10; i++) {
        ctx.beginPath();
        ctx.moveTo(0, i * 28);
        ctx.lineTo(128, i * 28 + 18);
        ctx.lineTo(256, i * 28 - 6);
        ctx.stroke();
      }
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(24, 24, 208, 208);
    }

    const tex = new THREE.CanvasTexture(canvas);
    if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8; // keeps floors/roads crisp at grazing angles instead of smearing to grey
    this._texCache[key] = tex;
    return tex;
  },

  // P0-2: Euphoria-Style Painted Alpha-Cutout Grass Blades & Leaf Cluster Textures (NO pyramid cones!)
  getFoliageTexture(type = 'grass_blades') {
    const key = `foliage_${type}`;
    if (this._texCache[key]) return this._texCache[key];

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);

    if (type === 'grass_blades') {
      const greens = ['#15803d', '#16a34a', '#22c55e', '#4ade80', '#84cc16'];
      for (let i = 0; i < 24; i++) {
        const bx = 18 + (i / 23) * 220;
        const lean = ((i % 5) - 2) * 18;
        const h = 140 + (i % 4) * 28;
        ctx.fillStyle = greens[i % greens.length];
        ctx.beginPath();
        ctx.moveTo(bx - 7, 256);
        ctx.quadraticCurveTo(bx + lean * 0.5, 256 - h * 0.55, bx + lean, 256 - h);
        ctx.quadraticCurveTo(bx + lean * 0.5 + 8, 256 - h * 0.55, bx + 7, 256);
        ctx.closePath();
        ctx.fill();
      }
      // Subtle golden flower tips on 3 blades
      ctx.fillStyle = '#fde047';
      [62, 134, 198].forEach((fx, idx) => {
        ctx.beginPath();
        ctx.arc(fx, 86 + idx * 14, 7, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (type === 'leaf_cluster') {
      const leafCols = ['#15803d', '#16a34a', '#22c55e', '#4ade80', '#eab308'];
      for (let i = 0; i < 42; i++) {
        const a = (i * 2.39996);
        const r = Math.sqrt(i / 42) * 96;
        const lx = 128 + Math.cos(a) * r;
        const ly = 128 + Math.sin(a) * r;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(a);
        ctx.fillStyle = leafCols[i % (i % 7 === 0 ? 5 : 4)];
        ctx.beginPath();
        ctx.ellipse(0, 0, 24, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    this._texCache[key] = tex;
    return tex;
  },

  createHeirloomMeleeMesh(heroId = 'thor') {
    const group = new THREE.Group();
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.92, roughness: 0.18 });
    const silverMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 });
    const h = window.GODWARS_DATA.HEROES[heroId] || window.GODWARS_DATA.HEROES.thor;
    const glowMat = new THREE.MeshBasicMaterial({ color: h.hexColor });

    if (heroId === 'thor') {
      // Mjölnir Hammer
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.34, 8), goldMat);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.26), silverMat);
      head.position.set(0, 0.18, 0);
      const runeCore = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.04, 0.27), glowMat);
      runeCore.position.set(0, 0.18, 0);
      group.add(handle, head, runeCore);
    } else if (heroId === 'loki') {
      // Twin Frost Dagger
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.16, 8), goldMat);
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.32, 4), glowMat);
      blade.position.set(0, 0.22, 0);
      group.add(handle, blade);
    } else if (heroId === 'hades') {
      // Stygian Bident
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 8), goldMat);
      const prongL = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.22, 5), glowMat);
      prongL.position.set(-0.045, 0.28, 0);
      const prongR = prongL.clone();
      prongR.position.x = 0.045;
      group.add(shaft, prongL, prongR);
    } else if (heroId === 'zeus') {
      // Olympian Master Thunderbolt
      const bolt1 = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.36, 5), glowMat);
      bolt1.position.y = 0.16;
      const bolt2 = bolt1.clone();
      bolt2.rotation.x = Math.PI;
      bolt2.position.y = -0.16;
      group.add(bolt1, bolt2);
    } else if (heroId === 'hela') {
      // Obsidian Necroblade
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.48, 0.08), glowMat);
      blade.position.y = 0.15;
      group.add(blade);
    } else {
      // Valkyrie Dragonfang Spear
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.48, 8), goldMat);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.24, 6), glowMat);
      tip.position.y = 0.32;
      group.add(shaft, tip);
    }
    return group;
  },

  createWeaponModel(weaponId, heroId = 'thor', isFirstPerson = true, isMythicGold = false) {
    const group = new THREE.Group();
    const wData = window.GODWARS_DATA.WEAPONS[weaponId] || window.GODWARS_DATA.WEAPONS.m4a1;
    const hData = window.GODWARS_DATA.HEROES[heroId] || window.GODWARS_DATA.HEROES.thor;

    const runeTex = this.getRuneTexture(isMythicGold ? '#fde047' : wData.color, '#161f30');
    const darkMetal = new THREE.MeshStandardMaterial({
      color: isMythicGold ? 0xf59e0b : 0x1e2430,
      map: runeTex,
      metalness: 0.88,
      roughness: 0.22
    });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.94, roughness: 0.16 });
    const silverMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.18 });
    const glowMat = new THREE.MeshBasicMaterial({ color: isMythicGold ? 0xfde047 : wData.hexColor });

    if (weaponId === 'p90') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.14, 0.52), darkMetal);
      group.add(body);

      const frontGrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.08), goldMat);
      frontGrip.position.set(0, -0.09, -0.14);
      const rearGrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.07), darkMetal);
      rearGrip.position.set(0, -0.09, 0.06);
      group.add(frontGrip, rearGrip);

      const topMagMat = new THREE.MeshStandardMaterial({
        color: isMythicGold ? 0xfde047 : 0x38bdf8,
        emissive: isMythicGold ? 0xd97706 : 0x0284c7,
        emissiveIntensity: 0.95,
        transparent: true,
        opacity: 0.9
      });
      const topMag = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.04, 0.34), topMagMat);
      topMag.position.set(0, 0.088, -0.02);
      group.add(topMag);
      group.userData.magMesh = topMag;

      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.052, 0.28), goldMat);
      wingL.position.set(-0.047, 0.02, -0.06);
      const wingR = wingL.clone();
      wingR.position.x = 0.047;
      group.add(wingL, wingR);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.19, 12), silverMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, -0.32);
      group.add(barrel);

    } else if (weaponId === 'kriss') {
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.092, 0.46), darkMetal);
      upper.position.set(0, 0.03, 0);
      const superV = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.15, 0.14), darkMetal);
      superV.position.set(0, -0.06, -0.12);
      group.add(upper, superV);

      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.24, 0.056), glowMat);
      mag.position.set(0, -0.17, -0.13);
      mag.rotation.x = 0.22;
      group.add(mag);
      group.userData.magMesh = mag;

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.13, 0.06), darkMetal);
      grip.position.set(0, -0.07, 0.11);
      grip.rotation.x = -0.2;
      group.add(grip);

      const fangL = new THREE.Mesh(new THREE.ConeGeometry(0.023, 0.15, 6), glowMat);
      fangL.rotation.x = -Math.PI / 2;
      fangL.position.set(-0.036, 0.01, -0.27);
      const fangR = fangL.clone();
      fangR.position.x = 0.036;
      group.add(fangL, fangR);

      const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 12), goldMat);
      suppressor.rotation.x = Math.PI / 2;
      suppressor.position.set(0, 0.03, -0.31);
      group.add(suppressor);

    } else if (weaponId === 'm4a1') {
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.11, 0.36), darkMetal);
      const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.086, 0.28), goldMat);
      handguard.position.set(0, 0.01, -0.3);
      group.add(receiver, handguard);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.28, 12), silverMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.015, -0.49);
      const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.07, 8), goldMat);
      muzzle.rotation.x = Math.PI / 2;
      muzzle.position.set(0, 0.015, -0.62);
      group.add(barrel, muzzle);

      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.21, 0.075), goldMat);
      mag.position.set(0, -0.14, -0.05);
      mag.rotation.x = 0.16;
      group.add(mag);
      group.userData.magMesh = mag;

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.13, 0.06), darkMetal);
      grip.position.set(0, -0.11, 0.11);
      grip.rotation.x = -0.25;
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.22), darkMetal);
      stock.position.set(0, -0.01, 0.26);
      const runeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.083, 0.022, 0.42), glowMat);
      runeStrip.position.set(0, 0.025, -0.12);
      group.add(grip, stock, runeStrip);

    } else if (weaponId === 'uzi') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.1, 0.34), goldMat);
      body.position.set(0, 0.03, -0.04);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.16, 0.07), darkMetal);
      grip.position.set(0, -0.08, 0.01);
      group.add(body, grip);

      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.24, 0.054), glowMat);
      mag.position.set(0, -0.17, 0.01);
      group.add(mag);
      group.userData.magMesh = mag;

      const wingGeo = new THREE.BoxGeometry(0.014, 0.062, 0.22);
      const wingL = new THREE.Mesh(wingGeo, glowMat);
      wingL.position.set(-0.046, 0.05, -0.05);
      wingL.rotation.z = 0.35;
      const wingR = wingL.clone();
      wingR.position.x = 0.046;
      wingR.rotation.z = -0.35;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 10), silverMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.03, -0.26);
      group.add(wingL, wingR, barrel);

    } else if (weaponId === 'ak47') {
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.105, 0.38), darkMetal);
      const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.08, 0.24), glowMat);
      handguard.position.set(0, 0.005, -0.29);
      group.add(receiver, handguard);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.32, 10), darkMetal);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.0, -0.52);
      const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8), goldMat);
      gasTube.rotation.x = Math.PI / 2;
      gasTube.position.set(0, 0.04, -0.46);
      group.add(barrel, gasTube);

      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.08), glowMat);
      mag.position.set(0, -0.15, -0.08);
      mag.rotation.x = 0.36;
      group.add(mag);
      group.userData.magMesh = mag;

      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.24), darkMetal);
      stock.position.set(0, -0.03, 0.27);
      stock.rotation.x = -0.12;
      group.add(stock);

    } else if (weaponId === 'magnum') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.09, 0.22), goldMat);
      frame.position.set(0, 0.01, -0.02);
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.095, 8), glowMat);
      cyl.rotation.x = Math.PI / 2;
      cyl.position.set(0, 0.02, -0.03);
      group.add(frame, cyl);
      group.userData.magMesh = cyl;
      group.userData.isRevolver = true;

      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.085, 0.28), silverMat);
      barrel.position.set(0, 0.025, -0.24);
      const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.09, 4), goldMat);
      spearTip.rotation.x = -Math.PI / 2;
      spearTip.position.set(0, -0.02, -0.39);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.14, 0.065), darkMetal);
      grip.position.set(0, -0.09, 0.08);
      grip.rotation.x = -0.32;
      group.add(barrel, spearTip, grip);

    } else if (weaponId === 'shotgun') {
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.105, 0.36), darkMetal);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.56, 10), silverMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.025, -0.44);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.48, 10), darkMetal);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, -0.025, -0.40);
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.065, 0.22), glowMat);
      pump.position.set(0, -0.025, -0.34);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.11, 0.28), darkMetal);
      stock.position.set(0, -0.03, 0.28);
      stock.rotation.x = -0.14;
      group.add(receiver, barrel, tube, pump, stock);
      group.userData.magMesh = pump;

    } else if (weaponId === 'sniper') {
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.10, 0.42), darkMetal);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.78, 10), silverMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, -0.58);
      const railGlow = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.018, 0.62), glowMat);
      railGlow.position.set(0, 0.052, -0.42);
      const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.32, 12), darkMetal);
      scopeTube.rotation.x = Math.PI / 2;
      scopeTube.position.set(0, 0.11, -0.06);
      const scopeLens = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 12), glowMat);
      scopeLens.rotation.x = Math.PI / 2;
      scopeLens.position.set(0, 0.11, -0.22);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.15, 0.095), goldMat);
      mag.position.set(0, -0.12, -0.04);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.11, 0.30), darkMetal);
      stock.position.set(0, -0.015, 0.32);
      group.add(receiver, barrel, railGlow, scopeTube, scopeLens, mag, stock);
      group.userData.magMesh = mag;

    } else if (weaponId === 'dual_kriss') {
      // Akimbo Twin Kriss Vectors side-by-side!
      const offsets = isFirstPerson ? [-0.28, 0.02] : [-0.10, 0.10];
      offsets.forEach((ox) => {
        const sub = new THREE.Group();
        sub.position.set(ox, 0, 0);
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.11, 0.34), darkMetal);
        const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.14, 0.16), glowMat);
        shroud.position.set(0, -0.05, -0.14);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8), silverMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(0, 0.01, -0.24);
        const mag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.24, 0.048), goldMat);
        mag.position.set(0, -0.18, -0.12);
        mag.rotation.x = 0.25;
        sub.add(body, shroud, barrel, mag);
        group.add(sub);
      });

    } else if (weaponId === 'bazooka') {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.095, 1.05, 14), darkMetal);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, 0.05, -0.14);
      const frontBell = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.088, 0.16, 14), goldMat);
      frontBell.rotation.x = Math.PI / 2;
      frontBell.position.set(0, 0.05, -0.68);
      const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.20, 10), glowMat);
      warhead.rotation.x = -Math.PI / 2;
      warhead.position.set(0, 0.05, -0.78);
      const rearExhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.118, 0.16, 14), goldMat);
      rearExhaust.rotation.x = Math.PI / 2;
      rearExhaust.position.set(0, 0.05, 0.42);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, 0.07), darkMetal);
      grip.position.set(0, -0.10, -0.06);
      group.add(tube, frontBell, warhead, rearExhaust, grip);
      group.userData.magMesh = warhead;
    }

    // Divine Holographic Rune Reflex Sight
    const sightGroup = new THREE.Group();
    const sightBase = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.018, 0.09), goldMat);
    sightBase.position.set(0, 0.095, 0.01);
    const sightFrame = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.0045, 8, 22), goldMat);
    sightFrame.position.set(0, 0.132, 0.01);
    const reticleDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.0055, 8, 8),
      new THREE.MeshBasicMaterial({ color: isMythicGold ? 0xfde047 : wData.hexColor })
    );
    reticleDot.position.set(0, 0.132, 0.01);
    sightGroup.add(sightBase, sightFrame, reticleDot);
    group.add(sightGroup);

    // P0-1 FIXED: Collect fallback gun body meshes so Blender GLB cleanly replaces them (ZERO double-mesh Z-fighting!)
    const weaponFallbackMeshes = [...group.children];
    const gunmetalPass = (glbScene) => {
      glbScene.scale.set(1.02, 1.02, 1.02);
      glbScene.traverse((c) => {
        if (!c.isMesh) return;
        c.castShadow = true; c.receiveShadow = true;
        // Gunmetal pass: the pale chrome read lavender under the sky env. Shared cached mats -> tune once.
        const m = c.material;
        if (m && !m.userData.gwGunmetal && m.color) {
          m.userData.gwGunmetal = true;
          const n = (m.name || '').toLowerCase();
          // sRGB-authored -> linear (r128 hex is linear; 0x2c3038 raw read as pale lavender-grey)
          if (n.includes('metal')) { m.color.setHex(0x34383f).convertSRGBToLinear(); m.roughness = 0.38; m.metalness = 0.8; }
          else if (n.includes('silver')) { m.color.setHex(0x7a8089).convertSRGBToLinear(); m.roughness = 0.3; m.metalness = 0.85; }
        }
        if (isFirstPerson && c.material) c.material = this._fpLit(c.material);
      });
    };
    if (weaponId === 'dual_kriss') {
      // Akimbo: a real Fenrir Fang GLB in each hand (there is no separate dual GLB).
      const subs = group.children.filter(c => c.isGroup && c !== sightGroup);
      sightGroup.visible = false;
      sightGroup.userData.gwReplacedByGLB = true;
      subs.forEach(sub => this.attachBlenderGLB('weapon_kriss', sub, gunmetalPass, [...sub.children]));
    } else {
      this.attachBlenderGLB(`weapon_${weaponId}`, group, gunmetalPass, weaponFallbackMeshes);
    }

    // First-person God Gauntlet / Hands + 3D Shield Battery Heal Prop + Heirloom Melee Mesh
    if (isFirstPerson) {
      const armMat = new THREE.MeshStandardMaterial({ color: hData.hexColor, metalness: 0.78, roughness: 0.22 });
      const cuffMat = new THREE.MeshStandardMaterial({ color: hData.hexAccent, metalness: 0.92, roughness: 0.18 });
      const gloveMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.65, roughness: 0.35 });

      // First-person hands that actually hold the weapon: palm + curled fingers + thumb on the grip,
      // armored cuff and a tapered forearm running off the bottom of the screen.
      // Grip anchors measured from each weapon GLB (pistol grip / handguard centres).
      const GRIPS = {
        m4a1:   { r: [0, -0.11, 0.11], l: [0, -0.02, -0.29] },
        ak47:   { r: [0, -0.10, 0.11], l: [0, -0.03, -0.29] },
        p90:    { r: [0, -0.09, 0.05], l: [0, -0.09, -0.14] },
        kriss:  { r: [0, -0.07, 0.11], l: [0, -0.05, -0.27] },
        uzi:    { r: [0, -0.08, 0.01], l: [0, -0.16, -0.03] },
        magnum: { r: [0, -0.09, 0.08], l: [-0.02, -0.12, 0.09] },
        shotgun: { r: [0, -0.11, 0.11], l: [0, -0.035, -0.29] },
        sniper:  { r: [0, -0.11, 0.11], l: [0, -0.04, -0.33] },
        bazooka: { r: [0, -0.11, 0.11], l: [0, -0.08, -0.27] },
        // akimbo: each hand on its own Fenrir's pistol grip (sub-guns sit at x -0.28 / +0.02). The m4a1
        // fallback put the left hand on the right gun's handguard and left the other gun floating.
        dual_kriss: { r: [0.02, -0.07, 0.11], l: [-0.28, -0.07, 0.11], akimbo: true }
      };
      const grip = GRIPS[weaponId] || GRIPS.m4a1;
      // NOTE: r128 treats hex colours as linear; author these in sRGB and convert, or dark cloth renders pastel.
      const sleeveMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2b2d31).lerp(new THREE.Color(hData.hexColor), 0.1).convertSRGBToLinear(), metalness: 0.05, roughness: 0.9 });
      // dark tempered metal with a hint of hero colour (a bright metallic hero-colour shell mirrored the sky: cyan plank on the forearm)
      const plateMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x26282d).lerp(new THREE.Color(hData.hexColor), 0.22).convertSRGBToLinear(), metalness: 0.3, roughness: 0.55, envMapIntensity: 0.35, side: THREE.DoubleSide });
      // tan tactical leather: reads against the dark gunmetal (black gloves vanished into the gun)
      const leatherMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x6a5644).convertSRGBToLinear(), metalness: 0.0, roughness: 0.72 });

      // Procedural surface detail (no extra downloads): woven fabric for the sleeve, pebbled grain for the
      // leather. The flat-shaded arms were the one thing always on screen that read as untextured plastic.
      if (!this._fpTex) {
        const mk = (size, draw, srgb) => {
          const c = document.createElement('canvas'); c.width = c.height = size;
          const x = c.getContext('2d'); draw(x, size);
          const t = new THREE.CanvasTexture(c);
          t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
          if (srgb) t.encoding = THREE.sRGBEncoding;
          return t;
        };
        // height -> tangent-space normal map
        const toNormal = (h, size, k) => mk(size, (x) => {
          const img = x.createImageData(size, size);
          for (let yy = 0; yy < size; yy++) for (let xx = 0; xx < size; xx++) {
            const at = (a, b) => h[((b + size) % size) * size + ((a + size) % size)];
            const dx = (at(xx + 1, yy) - at(xx - 1, yy)) * k, dy = (at(xx, yy + 1) - at(xx, yy - 1)) * k;
            const l = Math.hypot(dx, dy, 1), i = (yy * size + xx) * 4;
            img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
            img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
          }
          x.putImageData(img, 0, 0);
        }, false);
        const S = 128, weave = new Float32Array(S * S), grain = new Float32Array(S * S);
        let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) {
          const u = xx / S * 32 * Math.PI, v = yy / S * 32 * Math.PI;   // 16 threads per tile
          const over = (Math.floor(xx / 4) + Math.floor(yy / 4)) % 2;   // plain weave over/under
          weave[yy * S + xx] = (over ? Math.abs(Math.sin(u)) : Math.abs(Math.sin(v))) * 0.8 + rnd() * 0.2;
        }
        for (let i = 0; i < 900; i++) {                                 // leather pebbles
          const cx = rnd() * S, cy = rnd() * S, r = 1.5 + rnd() * 2.5;
          for (let yy = -4; yy <= 4; yy++) for (let xx = -4; xx <= 4; xx++) {
            const d = Math.hypot(xx, yy) / r; if (d >= 1) continue;
            const id = (((Math.floor(cy) + yy) + S) % S) * S + (((Math.floor(cx) + xx) + S) % S);
            grain[id] = Math.max(grain[id], Math.sqrt(1 - d * d));
          }
        }
        const fabricCol = mk(S, (x, n) => {
          x.fillStyle = '#ffffff'; x.fillRect(0, 0, n, n);
          for (let i = 0; i < 1400; i++) { const g = 200 + Math.floor(rnd() * 55); x.fillStyle = `rgba(${g},${g},${g},0.5)`; x.fillRect(rnd() * n, rnd() * n, 1 + rnd() * 3, 1); }
          x.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < n; i += 32) x.fillRect(0, i, n, 1); // seams
        }, true);
        this._fpTex = { fabricN: toNormal(weave, S, 2.2), fabricC: fabricCol, leatherN: toNormal(grain, S, 1.6) };
        this._fpTex.fabricN.repeat.set(8, 15); this._fpTex.fabricC.repeat.set(2, 4);   // ~3 mm threads: at 3x6 the weave read as rope this._fpTex.leatherN.repeat.set(2, 2);
      }

      // Shared smooth primitives for the hands (built once per session).
      if (!this._fpGeo) {
        const sleeveProfile = [[0.0, 0.0], [0.036, 0.0], [0.04, 0.04], [0.052, 0.14], [0.06, 0.26], [0.066, 0.4], [0.074, 0.58], [0.078, 0.8], [0.0, 0.8]].map(([r, y]) => new THREE.Vector2(r, y));
        const bracerProfile = [[0.043, 0.0], [0.05, 0.012], [0.058, 0.13], [0.054, 0.15]].map(([r, y]) => new THREE.Vector2(r, y));
        this._fpGeo = {
          sleeve: new THREE.LatheGeometry(sleeveProfile, 16),
          bracer: new THREE.LatheGeometry(bracerProfile, 16, -Math.PI * 0.15, Math.PI * 1.3),
          palm: new THREE.SphereGeometry(1, 14, 10),
          seg: new THREE.CylinderGeometry(0.0088, 0.0098, 1, 8),
          knuckle: new THREE.SphereGeometry(0.0098, 8, 6),
          strip: new THREE.BoxGeometry(0.006, 0.1, 0.004)
        };
      }
      const FG = this._fpGeo;
      const FT = this._fpTex;
      sleeveMat.map = FT.fabricC; sleeveMat.normalMap = FT.fabricN; sleeveMat.normalScale.set(0.55, 0.55);
      leatherMat.normalMap = FT.leatherN; leatherMat.normalScale.set(0.6, 0.6); leatherMat.roughness = 0.62;
      plateMat.normalMap = FT.leatherN; plateMat.normalScale.set(0.15, 0.15);
      const glowMat = new THREE.MeshBasicMaterial({ color: hData.hexAccent });

      const buildHand = (side, anchor, forearmDir, support = false) => {
        const g = new THREE.Group();
        const hand = new THREE.Group();
        hand.position.set(anchor[0] + side * 0.04, anchor[1], anchor[2]);
        // palm: rounded ellipsoid wrapping the side of the grip (a 2 cm sliver vanished behind the handguard)
        const palm = new THREE.Mesh(FG.palm, leatherMat);
        palm.scale.set(0.027, 0.048, 0.042);
        hand.add(palm);
        // knuckle plate in hero accent colour
        const plate = new THREE.Mesh(FG.palm, plateMat);
        plate.scale.set(0.008, 0.04, 0.03);
        plate.position.set(side * 0.017, 0.004, -0.012);
        hand.add(plate);
        // four fingers: proximal + distal phalanx with rounded knuckles, curled around the grip
        for (let f = 0; f < 4; f++) {
          const finger = new THREE.Group();
          finger.position.set(-side * 0.004, 0.03 - f * 0.02, -0.03);
          const k1 = new THREE.Mesh(FG.knuckle, leatherMat);
          const p1 = new THREE.Mesh(FG.seg, leatherMat);
          p1.scale.set(1, 0.03, 1); p1.rotation.z = Math.PI / 2; p1.position.x = -side * 0.016;
          const k2 = new THREE.Mesh(FG.knuckle, leatherMat); k2.position.x = -side * 0.032;
          const p2 = new THREE.Mesh(FG.seg, leatherMat);
          p2.scale.set(0.9, 0.024, 0.9); p2.rotation.set(Math.PI / 2, 0, 0); p2.position.set(-side * 0.034, 0, 0.013);
          const tip = new THREE.Mesh(FG.knuckle, leatherMat); tip.scale.setScalar(0.9); tip.position.set(-side * 0.034, 0, 0.026);
          finger.add(k1, p1, k2, p2, tip);
          hand.add(finger);
        }
        // thumb hooked over the top of the grip
        const thumb = new THREE.Group();
        thumb.position.set(-side * 0.012, 0.045, 0.0);
        thumb.rotation.set(0.35, 0, side * 0.9);
        const t1 = new THREE.Mesh(FG.seg, leatherMat); t1.scale.set(1.1, 0.034, 1.1); t1.position.y = 0.017;
        const t2 = new THREE.Mesh(FG.knuckle, leatherMat); t2.position.y = 0.036;
        thumb.add(t1, t2);
        hand.add(thumb);
        if (support) {
          // support hand on the handguard: a touch bigger and out on the near/lower side so the back of
          // the glove and the thumb read from the camera instead of hiding behind the rail
          hand.scale.setScalar(1.25);
          hand.position.x += side * 0.01;
          hand.position.y -= 0.008;
        }
        g.add(hand);

        // forearm: smooth tapered sleeve (lathe), armoured bracer shell + glowing rune strip
        const wrist = new THREE.Vector3(hand.position.x + side * 0.006, hand.position.y - 0.03, hand.position.z + 0.04);
        const dir = new THREE.Vector3(...forearmDir).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        const sleeve = new THREE.Mesh(FG.sleeve, sleeveMat);
        sleeve.position.copy(wrist); sleeve.quaternion.copy(q);
        const bracer = new THREE.Mesh(FG.bracer, plateMat);
        bracer.position.copy(wrist.clone().addScaledVector(dir, 0.03)); bracer.quaternion.copy(q);
        bracer.rotateY(side > 0 ? 0.4 : Math.PI - 0.4);
        const strip = new THREE.Mesh(FG.strip, glowMat);
        strip.position.copy(wrist.clone().addScaledVector(dir, 0.09)); strip.quaternion.copy(q);
        strip.translateX(side * 0.056);
        const cuffRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 6, 16), leatherMat);
        cuffRing.position.copy(wrist.clone().addScaledVector(dir, 0.012)); cuffRing.quaternion.copy(q); cuffRing.rotateX(Math.PI / 2);
        // fabric straps / elbow pad so the sleeve reads as a geared arm, not a tube
        if (!this._fpStrapMat) this._fpStrapMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x17181b).convertSRGBToLinear(), roughness: 0.8 });
        for (const [tt, rr] of [[0.22, 0.0605], [0.52, 0.0715]]) {
          const strap = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.004, 5, 20), this._fpStrapMat);
          strap.position.copy(wrist.clone().addScaledVector(dir, tt)); strap.quaternion.copy(q); strap.rotateX(Math.PI / 2);
          g.add(strap);
        }
        const pad = new THREE.Mesh(FG.palm, plateMat);
        pad.scale.set(0.05, 0.07, 0.03);
        pad.position.copy(wrist.clone().addScaledVector(dir, 0.62)); pad.quaternion.copy(q); pad.translateX(side * 0.065);
        g.add(sleeve, bracer, strip, cuffRing, pad);
        g.traverse(m => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; m.material = this._fpLit(m.material); } });
        return g;
      };

      const rightArmGroup = buildHand(1, grip.r, [0.35, -0.55, 0.75]);
      group.add(rightArmGroup);
      // akimbo left arm mirrors the right one (pistol grip from below), not the support-hand reach
      const leftArmGroup = buildHand(-1, grip.l, grip.akimbo ? [-0.35, -0.55, 0.75] : [-0.72, -0.52, 0.46], !grip.akimbo);
      group.add(leftArmGroup);
      // ~31 tiny meshes per arm (finger segments, straps) -> one mesh per material (~5 draw calls/arm).
      // children[0] (the hand anchor) stays: js/anim.js reads its position for reload/heal poses.
      if (window.GWPerf) { window.GWPerf.mergeRigid(rightArmGroup, true); window.GWPerf.mergeRigid(leftArmGroup, true); }

      // NOTE: the 'viewmodel_god_arms' GLB rendered as a box-on-a-pole dead centre of the screen,
      // blocking the crosshair. The procedural gauntlets above read correctly, so the GLB is not attached.

      // P1-1: 3D First-Person Shield Battery / Medkit Healing Prop (visible while healing!)
      const healGroup = new THREE.Group();
      const batCore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.22, 14),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      const batCapTop = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.04, 14), cuffMat);
      batCapTop.position.y = 0.11;
      const batCapBot = batCapTop.clone();
      batCapBot.position.y = -0.11;
      const batRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.078, 0.008, 8, 20),
        new THREE.MeshBasicMaterial({ color: 0xfde047 })
      );
      batRing.rotation.x = Math.PI / 2;
      healGroup.add(batCore, batCapTop, batCapBot, batRing);
      this.attachBlenderGLB('item_shield_battery', healGroup, (glbBat) => {
        glbBat.scale.set(0.65, 0.65, 0.65);
      });
      healGroup.position.set(-0.22, -0.05, -0.28);
      healGroup.visible = false;
      group.add(healGroup);

      group.userData.leftArmGroup = leftArmGroup;
      group.userData.rightArmGroup = rightArmGroup;
      group.userData.healMesh = healGroup;
      group.userData.healCore = batCore;
      group.userData.healRing = batRing;

      // Muzzle flash. main.js drives `flash.material.opacity` (1 on shot, fades ~22/s) and rolls
      // flash.rotation.z each shot. The driver material itself is invisible; each layer maps that
      // value through a hard curve so the flash is only on screen for ~1-2 frames.
      const flashMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, visible: false });
      const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), flashMat);
      const wHex = isMythicGold ? 0xfde047 : wData.hexColor;
      const tint = new THREE.Color(isMythicGold ? 0xffe27a : 0xffc483).lerp(new THREE.Color(wHex), 0.3);
      const mkLayer = (geo, tex, color, k, order) => {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
          map: tex, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
          depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false
        }));
        m.renderOrder = order;
        m.userData.k = k;
        m.visible = false;
        flash.add(m);
        return m;
      };
      const starTex = this.getMuzzleFlashTexture();
      const coneTex = this.getMuzzleConeTexture();
      // 1) tinted star/cross card facing the camera
      mkLayer(new THREE.PlaneGeometry(0.24, 0.24), starTex, tint, 1.0, 20);
      // 2) tiny white-hot core (same star texture, smaller, so the centre never becomes a blob)
      const core = mkLayer(new THREE.PlaneGeometry(0.085, 0.085), starTex, new THREE.Color(0xfff4e0), 0.9, 21);
      core.rotation.z = Math.PI / 4;
      // 3) short open cone of flame tongues pushed out of the barrel (apex at the muzzle)
      const coneGeo = new THREE.ConeGeometry(0.038, 0.16, 10, 1, true);
      coneGeo.rotateX(Math.PI / 2); coneGeo.translate(0, 0, -0.08);
      mkLayer(coneGeo, coneTex, tint, 0.75, 19);
      // 4) two crossed side-blast cards along the barrel axis (read when the gun swings / strafes)
      const sideGeo = new THREE.PlaneGeometry(0.07, 0.2);
      sideGeo.rotateX(Math.PI / 2); sideGeo.translate(0, 0, -0.09);
      const sideA = mkLayer(sideGeo, coneTex, tint, 0.5, 19);
      const sideB = mkLayer(sideGeo, coneTex, tint, 0.5, 19);
      sideB.rotation.z = Math.PI / 2;
      void sideA;
      flash.renderOrder = 5;
      // Runs every frame during scene.updateMatrixWorld (before culling): layers are only
      // visible -> only cost draw calls on the 1-2 frames the flash is actually on screen.
      flash.updateMatrixWorld = function (force) {
        const o = flashMat.opacity;
        const f = o > 0.75 ? 1 : o > 0.4 ? 0.45 : 0;
        for (const c of this.children) {
          c.visible = f > 0;
          if (f > 0) c.material.opacity = f * c.userData.k;
        }
        THREE.Mesh.prototype.updateMatrixWorld.call(this, force);
      };
      const MUZZLE_Z = { m4a1: -0.665, ak47: -0.69, p90: -0.425, kriss: -0.42, uzi: -0.34, magnum: -0.465 };
      flash.position.set(0, 0.012, MUZZLE_Z[weaponId] || -0.5);
      group.add(flash);
      group.userData.muzzleFlash = flash;

      // Attached Heirloom Melee Weapon for Quick Melee [V]
      const meleeMesh = this.createHeirloomMeleeMesh(heroId);
      meleeMesh.position.set(-0.18, -0.06, -0.25);
      meleeMesh.visible = false;
      group.add(meleeMesh);
      group.userData.meleeMesh = meleeMesh;
    }

    return group;
  },

  createHeroModel(heroId = 'thor') {
    const h = window.GODWARS_DATA.HEROES[heroId] || window.GODWARS_DATA.HEROES.thor;
    const root = new THREE.Group();

    const runeTex = this.getRuneTexture(h.color, '#111827');
    const armorMat = new THREE.MeshStandardMaterial({
      color: h.hexColor,
      map: runeTex,
      metalness: 0.8,
      roughness: 0.24
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: h.hexAccent,
      metalness: 0.92,
      roughness: 0.16
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      metalness: 0.65,
      roughness: 0.4
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: heroId === 'hades' ? 0xcbd5e1 : 0xf1c27d,
      roughness: 0.5
    });
    const glowMat = new THREE.MeshBasicMaterial({ color: h.hexColor });

    // Legs & Knee Guards
    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.85, 0.24), darkMat);
    leftLeg.position.set(-0.18, 0.425, 0);
    const rightLeg = leftLeg.clone();
    rightLeg.position.x = 0.18;
    const kneeL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.27), accentMat);
    kneeL.position.set(-0.18, 0.48, 0.02);
    const kneeR = kneeL.clone();
    kneeR.position.x = 0.18;
    root.add(leftLeg, rightLeg, kneeL, kneeR);

    // Torso & Glowing Divine Core
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.82, 0.36), armorMat);
    torso.position.set(0, 1.24, 0);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), glowMat);
    core.position.set(0, 1.32, 0.19);
    root.add(torso, core);

    // Pauldrons & Arms
    const pauldronL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.42), accentMat);
    pauldronL.position.set(-0.46, 1.54, 0);
    pauldronL.rotation.z = 0.25;
    const pauldronR = pauldronL.clone();
    pauldronR.position.x = 0.46;
    pauldronR.rotation.z = -0.25;

    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.22), darkMat);
    leftArm.position.set(-0.46, 1.15, 0);
    const rightArm = leftArm.clone();
    rightArm.position.x = 0.46;
    rightArm.position.z = 0.15;
    rightArm.rotation.x = -0.6;
    root.add(pauldronL, pauldronR, leftArm, rightArm);

    // Head & Glowing Eyes
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.88, 0);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.42, 0.38), skinMat);
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.04), glowMat);
    eyeL.position.set(-0.09, 0.04, 0.19);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.09;
    const helm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.42), accentMat);
    helm.position.set(0, 0.14, -0.01);
    headGroup.add(head, eyeL, eyeR, helm);

    if (heroId === 'loki') {
      const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.52, 8), accentMat);
      hornL.position.set(-0.16, 0.42, 0.08);
      hornL.rotation.z = 0.28;
      hornL.rotation.x = -0.25;
      const hornR = hornL.clone();
      hornR.position.x = 0.16;
      hornR.rotation.z = -0.28;
      headGroup.add(hornL, hornR);
    } else if (heroId === 'thor') {
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.24), accentMat);
      wingL.position.set(-0.23, 0.18, 0);
      wingL.rotation.x = 0.35;
      const wingR = wingL.clone();
      wingR.position.x = 0.23;
      headGroup.add(wingL, wingR);

      const capeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6, side: THREE.DoubleSide });
      const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 1.25), capeMat);
      cape.position.set(0, 1.05, -0.22);
      cape.rotation.x = 0.12;
      root.add(cape);
    } else if (heroId === 'hades') {
      for (let i = -1; i <= 1; i += 2) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.44, 6), glowMat);
        spike.position.set(i * 0.14, 0.4, 0);
        headGroup.add(spike);
      }
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.03, 8, 20), glowMat);
      halo.position.set(0, 1.45, -0.22);
      root.add(halo);
    } else if (heroId === 'zeus') {
      for (let a = -2; a <= 2; a++) {
        const ray = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.32, 5), accentMat);
        ray.position.set(a * 0.09, 0.36, 0.04);
        ray.rotation.z = -a * 0.22;
        headGroup.add(ray);
      }
      const thunderRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.035, 8, 24), accentMat);
      thunderRing.position.set(0, 1.5, -0.2);
      root.add(thunderRing);
    } else if (heroId === 'hela') {
      const blackHornMat = new THREE.MeshStandardMaterial({ color: 0x090d16, metalness: 0.9, roughness: 0.15 });
      [-2, -1, 1, 2].forEach(idx => {
        const antler = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.56, 6), blackHornMat);
        antler.position.set(idx * 0.12, 0.42, 0);
        antler.rotation.z = -idx * 0.35;
        headGroup.add(antler);
      });
    } else if (heroId === 'valkyrie') {
      for (let side of [-1, 1]) {
        const wingGroup = new THREE.Group();
        wingGroup.position.set(side * 0.25, 1.42, -0.22);
        for (let f = 0; f < 4; f++) {
          const feather = new THREE.Mesh(
            new THREE.BoxGeometry(0.65 - f * 0.1, 0.11, 0.04),
            f % 2 === 0 ? accentMat : glowMat
          );
          feather.position.set(side * (0.35 - f * 0.04), 0.15 - f * 0.16, 0);
          feather.rotation.z = side * (0.32 - f * 0.12);
          wingGroup.add(feather);
        }
        root.add(wingGroup);
      }
    }

    root.add(headGroup);

    // 3D Apex Knockdown Shield Frontal Dome (Visible when contender is knocked down / DBNO!)
    const kdShieldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide
    });
    const kdShield = new THREE.Mesh(
      new THREE.SphereGeometry(1.05, 16, 12, -Math.PI * 0.42, Math.PI * 0.84, 0.2, Math.PI * 0.55),
      kdShieldMat
    );
    kdShield.rotation.y = Math.PI / 2;
    kdShield.position.set(0, 0.55, 0.25);
    kdShield.visible = false;
    root.add(kdShield);

    root.userData = {
      headGroup,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      torso,
      core,
      kdShield,
      heroId
    };

    const defaultWep = h.defaultWeapons ? h.defaultWeapons[0] : 'm4a1';
    const gun = this.createWeaponModel(defaultWep, heroId, false);
    root.userData.gun = gun;             // js/anim.js re-parents & drives it (two-hand IK hold)
    root.userData.gunWeaponId = defaultWep;
    gun.scale.set(1.15, 1.15, 1.15);
    gun.position.set(0.46, 1.12, 0.38);
    root.add(gun);

    // Grounded Contact Shadow Disc under Hero feet (makes 3D characters look anchored on floors!)
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.03;
    root.add(shadowDisc);

    // P0-1 FIXED: Hide fallback blocky hero meshes when Blender GLB loads (ZERO double-mesh Z-fighting!) + Enable Shadows!
    const heroFallbackMeshes = root.children.filter(ch => ch !== kdShield && ch !== shadowDisc && ch !== gun);
    heroFallbackMeshes.forEach(m => {
      m.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
    });
    this.attachBlenderGLB(`hero_${heroId}`, root, (glbScene) => {
      glbScene.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
      // Put the carried gun in the right hand: barrel forward (+Z, the hero's facing), grip at the
      // HandR bone in rest pose, then re-parent to the bone (attach keeps the world transform) so
      // run/idle arm motion carries the weapon instead of it floating beside the hip.
      let hand = null;
      glbScene.traverse(c => { if (!hand && c.isBone && /^HandR$/i.test(c.name)) hand = c; });
      if (hand) {
        // Measure the hand in the IDLE pose (rest pose is an A-pose; measuring there left the gun vertical).
        // The mixer is created right after this callback, so defer one frame and pose it explicitly.
        const seat = () => {
          if (root.userData.gwRig) return; // procedural rig (js/anim.js) owns the weapon now
          const ud = root.userData, mixer = ud && ud.mixer;
          if (mixer) {
            const idle = ud.actions && (ud.actions.Idle || Object.values(ud.actions)[0]);
            if (idle) { mixer.stopAllAction(); idle.reset().setEffectiveWeight(1).play(); ud.currentAnim = idle; }
            mixer.update(0.0001);
          }
          const parentNow = gun.parent;
          if (parentNow && parentNow !== root) root.attach(gun);
          root.updateMatrixWorld(true);
          const hp = root.worldToLocal(hand.getWorldPosition(new THREE.Vector3()));
          const k = 1.15 * 1.02;
          gun.rotation.set(0.08, Math.PI, 0);
          gun.position.set(hp.x, hp.y + 0.11 * k, hp.z - 0.11 * k);
          gun.scale.setScalar(1.15);
          root.updateMatrixWorld(true);
          hand.attach(gun);
        };
        (window.requestAnimationFrame || setTimeout)(seat);
      }
    }, heroFallbackMeshes);

    return root;
  },

  createCarePackageModel() {
    // Apex Legends Triangular Odin Drop Pod + Sky Beacon Beam
    const group = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.92, roughness: 0.18 });
    const redGlow = new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.45 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.45, 2.8, 3), hullMat);
    body.position.y = 1.4;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.25, 1.1, 3), goldMat);
    cap.position.y = 3.35;
    group.add(body, cap);

    // 3 Glowing Loot Doors
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.1, 0.12), goldMat);
      strip.position.set(Math.sin(a) * 0.95, 1.4, Math.cos(a) * 0.95);
      strip.rotation.y = a;
      group.add(strip);
    }

    const podFallbacks = [...group.children];
    this.attachBlenderGLB('prop_carepackage', group, (glb) => {
      glb.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
    }, podFallbacks);

    // Sky-Piercing Beacon Beam
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 120, 12, 1, true), redGlow);
    beam.position.y = 60;
    group.add(beam);
    group.userData.beam = beam;

    return group;
  },

  createDropshipModel() {
    const ship = new THREE.Group();
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.9, roughness: 0.2 });
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.35 });
    const bifrostMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const hull = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.8, 18), hullMat);
    const prow = new THREE.Mesh(new THREE.ConeGeometry(2.8, 6, 6), goldMat);
    prow.rotation.x = Math.PI / 2;
    prow.position.set(0, 1.2, 11.5);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(16, 0.35, 4.2), goldMat);
    wings.position.set(0, 1.4, 0);

    const engineL = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 4.5, 12), bifrostMat);
    engineL.rotation.x = Math.PI / 2;
    engineL.position.set(-5.2, 0.5, -7.5);
    const engineR = engineL.clone();
    engineR.position.x = 5.2;

    ship.add(hull, prow, wings, engineL, engineR);
    const shipFallbacks = [...ship.children];
    this.attachBlenderGLB('prop_dropship', ship, null, shipFallbacks);
    return ship;
  },

  createTitanWarshipModel() {
    const ship = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x1a1026, metalness: 0.78, roughness: 0.34 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd99b32, metalness: 0.92, roughness: 0.24 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xc066ff, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false });

    // Minimal fallback while GLB loads
    const fbHull = new THREE.Mesh(new THREE.BoxGeometry(24, 12, 76), hullMat);
    const fbWings = new THREE.Mesh(new THREE.BoxGeometry(68, 2.2, 18), goldMat);
    fbWings.position.set(0, -1, -8);
    ship.add(fbHull, fbWings);
    const fallbacks = [fbHull, fbWings];

    // Load colossal Blender Thanos-style Titan Warship (ship_titan.glb: nose +Z, rear hangar -Z)
    const glbRoot = new THREE.Group();
    glbRoot.scale.setScalar(0.56);
    ship.add(glbRoot);
    this.attachBlenderGLB('ship_titan', glbRoot, null, fallbacks);

    // Animated violet plasma thruster cones behind the 6 rear nacelles
    const plumeGeo = new THREE.ConeGeometry(2.4, 15, 10, 1, true);
    plumeGeo.rotateX(-Math.PI / 2);
    const plumeOffsets = [
      [-15.1, -1.7, -45.5], [15.1, -1.7, -45.5],
      [-22.4, -2.2, -43.0], [22.4, -2.2, -43.0],
      [-7.0, 6.2, -44.2],   [7.0, 6.2, -44.2]
    ];
    ship.userData.plumes = [];
    plumeOffsets.forEach(([px, py, pz]) => {
      const plume = new THREE.Mesh(plumeGeo, glowMat);
      plume.position.set(px, py, pz);
      ship.add(plume);
      ship.userData.plumes.push(plume);
    });
    return ship;
  }
};
