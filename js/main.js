/**
 * GOD WARS: ASGARD ROYALE — COMPLETE APEX LEGENDS ENGINE (LOBBY TO ENDGAME)
 * - Full-Screen 3D Trio Squad Lobby Stage (Your Hero + 2 Allied Squadmates on 3D Valhalla Pedestals)
 * - Game Modes: Trios Squad Royale (3v3 Squads with 2 AI Allied Teammates), Solos Royale (16P FFA), Firing Range
 * - 3rd-Person Skydive Camera with Glowing Bifrost Dive Trails -> Seamless 1st-Person FPS Combat Camera
 * - 4-Slot Weapon Attachment System (Barrel, Extended Mag, Optic Sight, Divine Hop-Up) + Fire Mode Toggle [B]
 * - Gold Auto-Loader Mag Holstered Reload + Digital Threat Optic Highlight
 * - Squadmate Live Status HUD, 3D Projected Ally Nameplates, Teammate Revives & First-Person Knockdown Shield
 * - Center-Screen Cast Progress Bar for Shield Cells/Batteries/Medkits/Phoenix Kits & Interactive Backpack [I]
 */

// Pointer lock throws (or returns a rejecting promise) on touch devices, iframes and file://.
// Never let that abort the click handler that is starting a match.
window.gwSafePointerLock = function (el) {
  if (!el || !el.requestPointerLock) return;
  try {
    const r = el.requestPointerLock();
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch (e) { /* unsupported here; mouse-look falls back to drag */ }
};

class GodWarsGame {
  constructor() {
    this.selectedHeroId = 'thor';
    this.selectedLoadout = ['m4a1', 'p90'];
    this.selectedGrenadeId = 'solar_bomb';
    this.selectedHealId = 'shield_battery';
    this.gameMode = 'trios'; // 'trios' | 'solos' | 'firing_range'
    this.forceMobileUI = this.detectMobile();
    this.qualityPreset = this.forceMobileUI ? 'mobile' : 'balanced';
    this.fov = parseInt(localStorage.getItem('godwars_fov') || '84', 10);
    this.selectedWeaponSkin = localStorage.getItem('godwars_skin') || 'divine_default';
    this.rangeSettings = { movingDummies: true, combatDummies: false };
    this.activePerkOffer = null;
    this.lookSensitivity = 1.0;
    this.mobileAutoFire = false;
    this.mobileAimAssist = true;
    this.mobileAutoLoot = true;
    // Accessibility aid (not an Apex default): on for touch players, opt-in on desktop. Persisted.
    this.visualSoundRadar = (() => { try { const v = localStorage.getItem('godwars_sound_radar'); return v === null ? this.detectMobile() : v === '1'; } catch (e) { return false; } })();
    this.mobileGyroEnabled = false;
    this.mobileHaptics = true;
    this.autoSprintLocked = false;
    this.portraitDismissed = false;
    this.lobbyOrbitYaw = 0;
    this.lobbyDragActive = false;
    this.lobbyDragLastX = 0;
    this.thirdPersonMode = false;
    this.comboHits = 0;
    this.comboDmg = 0;
    this.comboTimer = 0;
    this.slowMoTimer = 0;
    this.fovKick = 0;
    this.camShake = 0;
    this.multiKillCount = 0;
    this.lastKillTimestamp = 0;
    this.prevPlayerYaw = 0;
    this.prevPlayerPitch = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.gyroLastBeta = null;
    this.gyroLastGamma = null;
    this.touchScale = parseFloat(localStorage.getItem('godwars_touch_scale') || '1.0');

    this.matchActive = false;
    this.isFiringRange = false;
    this.matchTime = 0;
    this.carePackageTimer = 30;
    this.bots = [];
    this.allies = [];
    this.killLeader = null;
    this.activePing = null;
    this.lastHitTarget = null;
    this.lastHitTime = 0;
    this.spectateIndex = 0;
    this.isSpectating = false;

    this.keys = {};
    this.mouseDown = false;
    this.rightMouseDown = false;

    this.touchMove = { active: false, id: null, startX: 0, startY: 0, dx: 0, dy: 0 };
    this.touchLook = { active: false, id: null, lastX: 0, lastY: 0 };
    this.touchFiring = false;

    this.loadCareerStats();
    this.initGameRenderer();
    this.initLobby3DStage();
    this.initLobbyUI();
    this.initInputHandlers();
    this.initMobileCompatibilitySystem();
    this.initLobbyMusicAutoUnlock();

    this.lastTime = performance.now();
    this.fpsFrames = 0;
    this.fpsTimer = 0;
    requestAnimationFrame((t) => this.loop(t));
  }

  initLobbyMusicAutoUnlock() {
    window.SFX.initLobbyMusic();
    window.SFX.playLobbyMusic();

    const unlock = () => {
      window.SFX.init();
      if (!this.matchActive && window.SFX.musicEnabled) {
        window.SFX.playLobbyMusic();
      }
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  detectMobile() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints && navigator.maxTouchPoints > 1 && window.innerWidth <= 1024);
  }

  // =========================================================================
  // PERSISTENT CAREER STATS & ASGARD PREDATOR RANK
  // =========================================================================
  loadCareerStats() {
    try {
      const raw = localStorage.getItem('godwars_career_v2');
      this.career = raw ? JSON.parse(raw) : { matches: 0, wins: 0, kills: 0, maxDmg: 0, rp: 160 };
    } catch (e) {
      this.career = { matches: 0, wins: 0, kills: 0, maxDmg: 0, rp: 160 };
    }
    this.updateCareerLobbyUI();
  }

  saveCareerStats(isWin, kills, dmg) {
    if (this.isFiringRange) return;
    this.career.matches++;
    if (isWin) this.career.wins++;
    this.career.kills += kills;
    if (dmg > this.career.maxDmg) this.career.maxDmg = Math.round(dmg);
    this.career.rp += (isWin ? 130 : 18) + kills * 24 + Math.floor(dmg / 45);
    try {
      localStorage.setItem('godwars_career_v2', JSON.stringify(this.career));
    } catch (e) {}
    this.updateCareerLobbyUI();
  }

  getRankInfo(rp) {
    if (rp >= 1500) return { name: 'ASGARD PREDATOR', icon: '👑', color: '#f43f5e' };
    if (rp >= 950)  return { name: 'VALHALLA MASTER', icon: '💎', color: '#a855f7' };
    if (rp >= 550)  return { name: 'BIFROST DIAMOND', icon: '💠', color: '#38bdf8' };
    if (rp >= 280)  return { name: 'OLYMPIAN GOLD',   icon: '🏆', color: '#fbbf24' };
    return { name: 'EINHERJAR SILVER', icon: '⚔️', color: '#94a3b8' };
  }

  updateCareerLobbyUI() {
    const rank = this.getRankInfo(this.career.rp);
    const elRank = document.getElementById('career-rank-badge');
    if (elRank) {
      elRank.innerHTML = `${rank.icon} <span style="color:${rank.color}">${rank.name}</span> <b>${this.career.rp} RP</b> • 🏆 ${this.career.wins} WINS • ☠️ ${this.career.kills} KILLS`;
    }
  }

  // =========================================================================
  // FULL-SCREEN 3D APEX LEGENDS TRIO SQUAD LOBBY STAGE
  // =========================================================================
  initLobby3DStage() {
    // Warm the Blender PBR texture cache while the player sits in the lobby (match start is instant).
    if (window.ModelFactory && window.ModelFactory.getPBR) ['grass', 'rock', 'dirt', 'concrete', 'marble', 'stone_tiles', 'metal_panel', 'basalt', 'roof'].forEach(n => window.ModelFactory.getPBR(n));
    // Showcase stage: dusk vista over Asgard's peaks, stone dais, warm key + cool rim lights.
    this.lobbyScene = new THREE.Scene();
    this.lobbyScene.matrixAutoUpdate = false;
    if (window.ModelFactory && window.ModelFactory.warmCoreAssets) window.ModelFactory.warmCoreAssets();
    const HORIZON = 0xd9a777;
    this.lobbyScene.background = new THREE.Color(0x1b2a44);
    this.lobbyScene.fog = new THREE.Fog(0x3a4660, 9, 60);
    if (this.pmremEnvTexture) this.lobbyScene.environment = this.pmremEnvTexture;

    this.lobbyCamera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);
    this.lobbyCamera.position.set(0, 1.55, 5.4);
    this.lobbyCamera.lookAt(0, 1.15, 0);

    // sky dome: deep blue zenith -> amber horizon with a soft sun glow behind the squad
    const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x14223d) }, mid: { value: new THREE.Color(0x4a5a7a) }, hor: { value: new THREE.Color(HORIZON) }, linearOut: window.GW_LINEAR_OUT || { value: 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform float linearOut; varying vec3 vD;
        void main(){ float y = clamp(vD.y, -0.2, 1.0);
          vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, y)); c = mix(c, top, smoothstep(0.18, 0.7, y));
          vec3 sd = normalize(vec3(0.15, 0.08, -1.0)); float g = max(dot(normalize(vD), sd), 0.0);
          c += vec3(1.0, 0.72, 0.42) * (pow(g, 48.0) * 0.9 + pow(g, 6.0) * 0.25);
          if (linearOut > 0.5) c = pow(max(c, vec3(0.0)), vec3(2.2)) * 1.08;
          gl_FragColor = vec4(c, 1.0); }`
    }));
    sky.renderOrder = -10;
    this.lobbyScene.add(sky);

    // three layers of jagged mountain silhouettes (fog does the aerial perspective)
    const ridgeLayer = (dist, height, color, seed) => {
      const pts = [], W = dist * 2.4, N = 48;
      for (let i = 0; i <= N; i++) {
        const t = i / N, x = -W / 2 + t * W;
        const n = Math.sin(t * 13.1 + seed) * 0.35 + Math.sin(t * 31.7 + seed * 2.3) * 0.18 + Math.sin(t * 5.3 + seed * 0.7) * 0.47;
        pts.push(x, height * (0.55 + n * 0.45));
      }
      const shape = new THREE.Shape();
      shape.moveTo(-W / 2, -20);
      for (let i = 0; i < pts.length; i += 2) shape.lineTo(pts[i], pts[i + 1]);
      shape.lineTo(W / 2, -20);
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, fog: true }));
      m.position.set(0, -1, -dist);
      this.lobbyScene.add(m);
    };
    ridgeLayer(85, 26, 0x5a5f78, 1.3);
    ridgeLayer(55, 17, 0x353b52, 4.1);
    ridgeLayer(34, 9, 0x1d2234, 7.7);

    const hemi = new THREE.HemisphereLight(0xb9c8e6, 0x2a2018, 0.5);
    const keyLight = new THREE.DirectionalLight(0xffe2c0, 1.25);
    keyLight.position.set(3.5, 6, 6);
    const rimL = new THREE.DirectionalLight(0x9ec9ff, 1.6);
    rimL.position.set(-5, 4, -6);
    const rimR = new THREE.DirectionalLight(0xffb27a, 1.2);
    rimR.position.set(5, 3, -6);
    this.lobbyScene.add(hemi, keyLight, rimL, rimR);

    // center hero spotlight casts soft shadow (1 shadow map instead of 3 simultaneous 1024x1024 maps!)
    const stageFx = new THREE.Group();
    [[-1.95, 0.7, 0xcfe6ff], [0, 1.0, 0xfff1d6], [1.95, 0.7, 0xffd9b0]].forEach(([sx, k, col]) => {
      const spot = new THREE.SpotLight(col, 2.2 * k, 14, 0.38, 0.6, 1.4);
      spot.position.set(sx * 0.9, 7.2, 2.6);
      spot.target.position.set(sx, 0.4, sx === 0 ? 0 : -0.85);
      if (sx === 0) {
        spot.castShadow = true;
        spot.shadow.mapSize.set(512, 512);
        spot.shadow.bias = -0.0006;
      }
      stageFx.add(spot, spot.target);
      const shaft = new THREE.Mesh(
        new THREE.ConeGeometry(1.2, 7.2, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
      );
      (this.lobbyShafts = this.lobbyShafts || []).push(shaft);
      shaft.position.set(sx * 0.95, 3.6, 1.3);
      shaft.lookAt(sx, 7.2 + 3.6, 2.6 + 1.3);
      shaft.rotateX(Math.PI / 2);
      stageFx.add(shaft);
    });
    // broken marble colonnade framing the stage left and right
    const P = window.ModelFactory.getPBR ? (n) => window.ModelFactory.getPBR(n) : null;
    const marble = new THREE.MeshStandardMaterial(Object.assign({ color: 0x9a9690, roughness: 0.55 }, P ? { map: P('marble').map, normalMap: P('marble').normalMap } : {}));
    const bronze = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.38, metalness: 0.85 });
    [[-5.2, -3.2, 6.8], [-6.6, -5.6, 4.2], [5.2, -3.2, 5.4], [6.8, -6, 7.4]].forEach(([x, z, h]) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, h, 20), marble);
      col.position.set(x, h / 2, z);
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.35, 1.25), marble);
      base.position.set(x, 0.17, z);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 20), bronze);
      band.position.set(x, 0.42, z);
      stageFx.add(col, base, band);
    });
    const moteGeo = new THREE.BufferGeometry();
    const moteN = 220, motePos = new Float32Array(moteN * 3);
    for (let i = 0; i < moteN; i++) { motePos[i * 3] = (Math.random() - 0.5) * 12; motePos[i * 3 + 1] = Math.random() * 6; motePos[i * 3 + 2] = (Math.random() - 0.5) * 7 - 1; }
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    this.lobbyMotes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ color: 0xffc98a, size: 0.03, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }));
    stageFx.add(this.lobbyMotes);
    this.lobbyScene.add(stageFx);

    // stone stage: flagstone disc with a bronze lip, fading into the dusk
    const floorMat = new THREE.MeshStandardMaterial(Object.assign({ color: 0x6d6a66, roughness: 0.42, metalness: 0.1 }, P ? { map: P('stone_tiles').map, normalMap: P('stone_tiles').normalMap } : {}));
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.4, 0.3, 64), floorMat);
    floor.position.y = -0.15;
    const fuv = floor.geometry.attributes.uv; for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * 4, fuv.getY(i) * 4);
    this.lobbyScene.add(floor);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(9.05, 0.06, 6, 96), bronze);
    lip.rotation.x = Math.PI / 2; lip.position.y = 0.0;
    this.lobbyScene.add(lip);

    // squad pedestals: hex stone dais + bronze band + thin emissive team ring
    const pedMat = new THREE.MeshStandardMaterial(Object.assign({ color: 0x8c8780, roughness: 0.5 }, P ? { map: P('marble').map, normalMap: P('marble').normalMap } : {}));
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
    this.lobbyPedestals = [];
    [
      [0, 0, 0, 1.05],
      [-1.95, 0, -0.85, 0.88],
      [1.95, 0, -0.85, 0.88]
    ].forEach(([px, py, pz, scale]) => {
      const pedGroup = new THREE.Group();
      pedGroup.position.set(px, py, pz);
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.95 * scale, 1.1 * scale, 0.16, 6), pedMat);
      cyl.position.y = 0.08;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1.0 * scale, 1.0 * scale, 0.04, 6), bronze);
      band.position.y = 0.165;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86 * scale, 0.012, 6, 48), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.19;
      pedGroup.add(cyl, band, ring);
      this.lobbyScene.add(pedGroup);

      const charMount = new THREE.Group();
      charMount.position.set(px, 0.18, pz);
      this.lobbyScene.add(charMount);
      this.lobbyPedestals.push({ pedGroup, charMount, ring });
    });

    // distant bifrost beam on the horizon (replaces the flat gold ring behind the squad)
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 120, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    beam.position.set(-14, 50, -70);
    this.lobbyScene.add(beam);
    this.lobbyStargate = null;

    this.updateLobby3DSquad();
  }

  getSquadAllyHeroes() {
    const allKeys = Object.keys(window.GODWARS_DATA.HEROES).filter(k => k !== this.selectedHeroId);
    return [allKeys[0] || 'loki', allKeys[4] || 'valkyrie'];
  }

  updateLobby3DSquad(inspectWeaponId = null) {
    if (!this.lobbyPedestals) return;

    // Clear existing pedestal mounts
    this.lobbyPedestals.forEach(p => {
      while (p.charMount.children.length > 0) {
        p.charMount.remove(p.charMount.children[0]);
      }
    });

    if (inspectWeaponId) {
      // Weapon 3D Showcase on Center Pedestal
      const wep = window.ModelFactory.createWeaponModel(inspectWeaponId, this.selectedHeroId, false, true);
      wep.scale.set(3.6, 3.6, 3.6);
      wep.position.set(0, 1.25, 0);
      this.lobbyPedestals[0].charMount.add(wep);
      this.lobbyPedestals[1].pedGroup.visible = false;
      this.lobbyPedestals[2].pedGroup.visible = false;
      return;
    }

    // Center Pedestal: Player Selected Hero
    const centerHero = window.ModelFactory.createHeroModel(this.selectedHeroId);
    this.lobbyPedestals[0].charMount.add(centerHero);

    // Side Pedestals: 2 Allied Squadmates (visible in Trios mode)
    const showSquad = this.gameMode === 'trios';
    const [ally1Id, ally2Id] = this.getSquadAllyHeroes();
    [ally1Id, ally2Id].forEach((aId, idx) => {
      const ped = this.lobbyPedestals[idx + 1];
      ped.pedGroup.visible = showSquad;
      ped.charMount.visible = showSquad;
      if (showSquad) {
        const allyMesh = window.ModelFactory.createHeroModel(aId);
        allyMesh.scale.set(0.92, 0.92, 0.92);
        allyMesh.rotation.y = idx === 0 ? 0.28 : -0.28;
        ped.charMount.add(allyMesh);
      }
    });

    // Update 2D Squad Nameplates in Lobby PLAY screen
    const hCenter = window.GODWARS_DATA.HEROES[this.selectedHeroId];
    const hAlly1 = window.GODWARS_DATA.HEROES[ally1Id];
    const hAlly2 = window.GODWARS_DATA.HEROES[ally2Id];
    const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
    setTxt('stage-player-name', hCenter.name);
    setTxt('stage-player-role', hCenter.role);
    setTxt('stage-ally1-name', showSquad ? hAlly1.name : '');
    setTxt('stage-ally2-name', showSquad ? hAlly2.name : '');
    const a1Box = document.getElementById('stage-tag-ally1');
    const a2Box = document.getElementById('stage-tag-ally2');
    if (a1Box) a1Box.classList.toggle('hidden', !showSquad);
    if (a2Box) a2Box.classList.toggle('hidden', !showSquad);
  }

  // =========================================================================
  // APEX LEGENDS LOBBY UI & NAVIGATION
  // =========================================================================
  initLobbyUI() {
    // Populate Quick Hero Bar on PLAY Tab + Full Hero Roster on LEGENDS Tab
    const renderHeroCards = (containerId, isCompact = false) => {
      const el = document.getElementById(containerId);
      if (!el) return;
      el.innerHTML = '';
      Object.values(window.GODWARS_DATA.HEROES).forEach(h => {
        const btn = document.createElement('button');
        btn.className = `hero-card ${isCompact ? 'compact' : ''} ${h.id === this.selectedHeroId ? 'active' : ''}`;
        btn.dataset.hid = h.id;
        btn.style.setProperty('--hero-color', h.color);
        btn.innerHTML = isCompact
          ? `<span class="hc-icon">${h.classIcon}</span><span class="hc-name">${h.name}</span>`
          : `<div class="hero-card-role">${h.classIcon} ${h.role}</div>
             <div class="hero-card-name">${h.name}</div>
             <div class="hero-card-title">${h.title}</div>`;
        btn.addEventListener('click', () => {
          window.SFX.playHitmarker(false, true, false);
          this.selectHero(h.id, true);
        });
        el.appendChild(btn);
      });
    };

    renderHeroCards('play-quick-heroes', true);
    renderHeroCards('hero-roster', false);

    // Mode Selector Buttons (Trios / Solos / Firing Range)
    document.querySelectorAll('.mode-pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-pill-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.gameMode = btn.dataset.mode;
        const onlineFields = document.getElementById('online-arena-fields');
        if (onlineFields) onlineFields.classList.toggle('hidden', this.gameMode !== 'online');
        const nameEl = document.getElementById('online-name');
        if (nameEl && !nameEl.value) { try { nameEl.value = localStorage.getItem('godwars_online_name') || ''; } catch (e) {} }
        window.SFX.playReload();
        this.updateLobby3DSquad();
      });
    });

    // Populate Armory Weapon Selector Cards
    const weaponGridEl = document.getElementById('armory-weapon-grid');
    if (weaponGridEl) {
      weaponGridEl.innerHTML = '';
      Object.values(window.GODWARS_DATA.WEAPONS).forEach(w => {
        const item = document.createElement('div');
        item.className = `armory-card ${this.selectedLoadout.includes(w.id) ? 'equipped' : ''}`;
        item.dataset.wid = w.id;
        item.style.setProperty('--wep-color', w.color);
        item.innerHTML = `
          <div class="armory-base-tag">BASE: ${w.baseName} • ${w.ammoType}</div>
          <div class="armory-divine-name">${w.divineName}</div>
          <div class="armory-stats">
            <span>DMG <b>${w.damage}</b></span>
            <span>HEAD <b>${Math.round(w.damage * w.headshotMult)}</b></span>
            <span>RPM <b>${w.rpm}</b></span>
            <span>MAG <b>${w.magSize}</b></span>
          </div>
          <div class="armory-desc">${w.desc}</div>
          <div class="armory-actions">
            <button class="btn-slot1" data-slot="0" data-wid="${w.id}">SLOT 1</button>
            <button class="btn-slot2" data-slot="1" data-wid="${w.id}">SLOT 2</button>
            <button class="btn-preview-wep" data-wid="${w.id}">3D STAGE VIEW</button>
          </div>
        `;
        weaponGridEl.appendChild(item);
      });

      weaponGridEl.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const wid = btn.dataset.wid;
        if (btn.dataset.slot !== undefined) {
          const slotIdx = parseInt(btn.dataset.slot, 10);
          const otherIdx = slotIdx === 0 ? 1 : 0;
          if (this.selectedLoadout[otherIdx] === wid) {
            this.selectedLoadout[otherIdx] = this.selectedLoadout[slotIdx];
          }
          this.selectedLoadout[slotIdx] = wid;
          this.updateLoadoutBadges();
          this.updateLobby3DSquad(wid);
          window.SFX.playReload();
        } else if (btn.classList.contains('btn-preview-wep')) {
          this.updateLobby3DSquad(wid);
          window.SFX.playHitmarker(false, true, false);
        }
      });
    }

    const bombGridEl = document.getElementById('armory-bomb-grid');
    if (bombGridEl) {
      bombGridEl.innerHTML = '';
      Object.values(window.GODWARS_DATA.GRENADES).forEach(g => {
        const bCard = document.createElement('div');
        bCard.className = 'bomb-card';
        bCard.style.setProperty('--bomb-color', g.color);
        bCard.innerHTML = `
          <div class="bomb-icon">${g.icon}</div>
          <div class="bomb-info">
            <div class="bomb-type">${g.baseType}</div>
            <div class="bomb-name">${g.name}</div>
            <div class="bomb-desc">${g.desc}</div>
          </div>
        `;
        bombGridEl.appendChild(bCard);
      });
    }

    // Lobby Top Navigation Tabs
    document.querySelectorAll('.lobby-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.lobby-tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.lobby-tab-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        const targetId = btn.dataset.target;
        const panel = document.getElementById(targetId);
        if (panel) panel.classList.add('active');
        if (targetId === 'tab-play' || targetId === 'tab-legends') {
          this.updateLobby3DSquad(null);
        }
      });
    });

    // Main READY / DEPLOY Buttons -> Opens Apex Legend Select Screen first!
    const startBtn = document.getElementById('btn-start-match');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        window.SFX.init();
        window.SFX.playAbility('ultimate');
        if (this.gameMode === 'online' && window.NET) {
          const nameEl = document.getElementById('online-name');
          const roomEl = document.getElementById('online-room');
          const name = (nameEl && nameEl.value.trim()) || `GOD${Math.floor(Math.random() * 900 + 100)}`;
          try { localStorage.setItem('godwars_online_name', name); } catch (e) {}
          window.NET.startArena(name, (roomEl && roomEl.value.trim()) || 'ASGARD');
        } else if (this.gameMode === 'firing_range') {
          this.startBattleRoyaleMatch(true, true);
        } else if (this.gameMode === 'classic') {
          this.startBattleRoyaleMatch(true, false);
        } else {
          this.openLegendSelectSequence();
        }
      });
    }

    const lockInBtn = document.getElementById('btn-legend-lockin');
    if (lockInBtn) {
      lockInBtn.addEventListener('click', () => {
        this.confirmLegendSelectAndLaunch();
      });
    }

    // Lobby Music Mute/Unmute & Volume Controls (ZHU - Villain)
    const musicBtn = document.getElementById('btn-lobby-music');
    if (musicBtn) {
      musicBtn.addEventListener('click', () => {
        window.SFX.init();
        const isOn = window.SFX.toggleLobbyMusic();
        musicBtn.textContent = isOn ? '🎵 ZHU - VILLAIN' : '🔇 BGM MUTED';
        musicBtn.classList.toggle('muted', !isOn);
      });
    }

    const musicVol = document.getElementById('slider-music-volume');
    if (musicVol) {
      musicVol.addEventListener('input', (e) => {
        window.SFX.setLobbyMusicVolume(parseFloat(e.target.value));
      });
    }

    // Apex 4-Quadrant Radial Heal Wheel Buttons
    document.querySelectorAll('.radial-heal-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const hid = btn.dataset.heal;
        this.selectedHealId = hid;
        document.getElementById('heal-wheel-modal').classList.add('hidden');
        if (!this.forceMobileUI) {
          const canvas = document.getElementById('game-canvas');
          window.gwSafePointerLock(canvas);
        }
        this.startHealing();
      });
    });

    // Death Box Quick Armor Swap & Loot All Buttons
    const btnArmorSwap = document.getElementById('btn-db-armor-swap');
    const btnLootAll = document.getElementById('btn-db-loot-all');
    const btnCloseDb = document.getElementById('btn-db-close');
    if (btnArmorSwap) {
      btnArmorSwap.addEventListener('click', () => {
        if (!this.activeDeathBox || !this.player) return;
        const loot = this.activeDeathBox.loot;
        if (loot.shieldTier > this.player.shieldTier) {
          this.player.shieldTier = loot.shieldTier;
          this.player.maxShield = window.GODWARS_DATA.EVO_TIERS[loot.shieldTier].maxShield;
        }
        this.player.shield = this.player.maxShield;
        window.SFX.playArmorSwap();
        this.closeDeathBoxModal();
        this.showBanner(`⚡ INSTANT ARMOR SWAP COMPLETE (100% LV${this.player.shieldTier} SHIELD)!`, '#38bdf8');
      });
    }
    if (btnLootAll) {
      btnLootAll.addEventListener('click', () => {
        if (!this.activeDeathBox) return;
        this.applyLootPackage(this.activeDeathBox.loot, `DEATH BOX (${this.activeDeathBox.victimName})`);
        this.activeDeathBox.opened = true;
        this.closeDeathBoxModal();
      });
    }
    if (btnCloseDb) {
      btnCloseDb.addEventListener('click', () => this.closeDeathBoxModal());
    }

    const quickDropBtn = document.getElementById('btn-instant-drop');
    if (quickDropBtn) {
      quickDropBtn.addEventListener('click', () => {
        window.SFX.init();
        window.SFX.playAbility('tactical');
        this.startBattleRoyaleMatch(true, this.gameMode === 'firing_range');
      });
    }

    const touchToggle = document.getElementById('toggle-mobile-hud');
    if (touchToggle) {
      touchToggle.checked = this.forceMobileUI;
      touchToggle.addEventListener('change', (e) => {
        this.forceMobileUI = e.target.checked;
        document.body.classList.toggle('mobile-mode', this.forceMobileUI);
        this.syncMobileHUDVisibility();
      });
    }

    const autoFireToggle = document.getElementById('toggle-auto-fire');
    if (autoFireToggle) {
      autoFireToggle.checked = this.mobileAutoFire;
      autoFireToggle.addEventListener('change', (e) => {
        this.mobileAutoFire = e.target.checked;
      });
    }

    // BATCH 6, 7, 8, 9: Mobile Aim Assist, Gyroscope, Haptics & Touch Scale
    const aimAssistToggle = document.getElementById('toggle-aim-assist');
    if (aimAssistToggle) {
      aimAssistToggle.checked = this.mobileAimAssist;
      aimAssistToggle.addEventListener('change', (e) => {
        this.mobileAimAssist = e.target.checked;
      });
    }

    const autoLootToggle = document.getElementById('toggle-auto-loot');
    if (autoLootToggle) {
      autoLootToggle.checked = this.mobileAutoLoot;
      autoLootToggle.addEventListener('change', (e) => {
        this.mobileAutoLoot = e.target.checked;
      });
    }

    const soundRadarToggle = document.getElementById('toggle-sound-radar');
    if (soundRadarToggle) {
      soundRadarToggle.checked = this.visualSoundRadar;
      soundRadarToggle.addEventListener('change', (e) => {
        this.visualSoundRadar = e.target.checked;
        try { localStorage.setItem('godwars_sound_radar', this.visualSoundRadar ? '1' : '0'); } catch (err) {}
        const r = document.getElementById('visual-sound-radar');
        if (r && !this.visualSoundRadar) r.innerHTML = '';
      });
    }

    // BATCH 1: In-Match Quick Settings Gear Drawer, 1st/3rd Person Camera Toggle (🎥) & Tactical Utility Tray (⋯)
    const camToggleBtn = document.getElementById('btn-hud-cam-toggle');
    if (camToggleBtn) {
      camToggleBtn.addEventListener('click', () => this.toggleThirdPersonCamera());
    }
    const tacTrayBtn = document.getElementById('btn-hud-tac-tray');
    const tacTray = document.getElementById('mobile-tac-tray');
    if (tacTrayBtn && tacTray) {
      tacTrayBtn.addEventListener('click', () => {
        tacTray.classList.toggle('hidden');
        this.vibrate(10);
      });
    }
    const qsGearBtn = document.getElementById('btn-hud-quick-settings');
    if (qsGearBtn) qsGearBtn.addEventListener('click', () => this.toggleQuickSettings());
    const qsCloseBtn = document.getElementById('btn-qs-close');
    if (qsCloseBtn) qsCloseBtn.addEventListener('click', () => this.toggleQuickSettings());
    const qsFsBtn = document.getElementById('btn-qs-fullscreen');
    if (qsFsBtn) qsFsBtn.addEventListener('click', () => this.requestMobileFullscreenLandscape());
    const qsLobbyBtn = document.getElementById('btn-qs-lobby');
    if (qsLobbyBtn) qsLobbyBtn.addEventListener('click', () => {
      document.getElementById('quick-settings-modal').classList.add('hidden');
      this.returnToLobby();
    });

    const bindQs = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    bindQs('qs-sensitivity', 'input', (e) => { this.lookSensitivity = parseFloat(e.target.value); });
    bindQs('qs-touch-scale', 'input', (e) => {
      this.touchScale = parseFloat(e.target.value);
      document.documentElement.style.setProperty('--touch-scale', String(this.touchScale));
      try { localStorage.setItem('godwars_touch_scale', String(this.touchScale)); } catch (err) {}
    });
    bindQs('qs-touch-opacity', 'input', (e) => {
      this.touchOpacity = parseFloat(e.target.value);
      document.documentElement.style.setProperty('--touch-opacity', String(this.touchOpacity));
      try { localStorage.setItem('godwars_touch_opacity', String(this.touchOpacity)); } catch (err) {}
    });
    bindQs('qs-aim-assist', 'change', (e) => { this.mobileAimAssist = e.target.checked; });
    bindQs('qs-auto-fire', 'change', (e) => { this.mobileAutoFire = e.target.checked; });
    bindQs('qs-auto-loot', 'change', (e) => { this.mobileAutoLoot = e.target.checked; });
    bindQs('qs-sound-radar', 'change', (e) => {
      this.visualSoundRadar = e.target.checked;
      const r = document.getElementById('visual-sound-radar');
      if (r && !this.visualSoundRadar) r.innerHTML = '';
    });
    bindQs('qs-gyro', 'change', (e) => { this.mobileGyroEnabled = e.target.checked; });

    // P1-1 FIXED: Interactive 3D Lobby Hero Drag-to-Rotate ONLY on empty stage/canvas (never hijacks scroll/sliders!)
    const lobbyCanvas = document.getElementById('game-canvas');
    if (lobbyCanvas) {
      const canOrbit = (target) => !this.matchActive && target && (target.id === 'game-canvas' || target.id === 'tab-play');
      const startOrbit = (x, target) => { if (canOrbit(target)) { this.lobbyDragActive = true; this.lobbyDragLastX = x; } };
      const moveOrbit = (x) => {
        if (!this.matchActive && this.lobbyDragActive) {
          this.lobbyOrbitYaw += (x - this.lobbyDragLastX) * 0.012;
          this.lobbyDragLastX = x;
        }
      };
      const endOrbit = () => { this.lobbyDragActive = false; };
      window.addEventListener('mousedown', (e) => startOrbit(e.clientX, e.target));
      window.addEventListener('mousemove', (e) => moveOrbit(e.clientX));
      window.addEventListener('mouseup', endOrbit);
      window.addEventListener('touchstart', (e) => { if (e.touches.length === 1) startOrbit(e.touches[0].clientX, e.target); }, { passive: true });
      window.addEventListener('touchmove', (e) => { if (e.touches.length === 1) moveOrbit(e.touches[0].clientX); }, { passive: true });
      window.addEventListener('touchend', endOrbit);
    }

    const gyroToggle = document.getElementById('toggle-gyro-aim');
    if (gyroToggle) {
      gyroToggle.checked = this.mobileGyroEnabled;
      gyroToggle.addEventListener('change', async (e) => {
        if (e.target.checked && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
          try {
            const perm = await DeviceOrientationEvent.requestPermission();
            this.mobileGyroEnabled = (perm === 'granted');
            e.target.checked = this.mobileGyroEnabled;
          } catch (err) {
            this.mobileGyroEnabled = false;
            e.target.checked = false;
          }
        } else {
          this.mobileGyroEnabled = e.target.checked;
        }
        this.gyroLastBeta = null;
        this.gyroLastGamma = null;
      });
    }

    const hapticsToggle = document.getElementById('toggle-haptics');
    if (hapticsToggle) {
      hapticsToggle.checked = this.mobileHaptics;
      hapticsToggle.addEventListener('change', (e) => {
        this.mobileHaptics = e.target.checked;
        if (this.mobileHaptics) this.vibrate(25);
      });
    }

    const touchScaleSlider = document.getElementById('slider-touch-scale');
    const touchScaleLabel = document.getElementById('touch-scale-label');
    if (touchScaleSlider) {
      touchScaleSlider.value = this.touchScale;
      if (touchScaleLabel) touchScaleLabel.textContent = `${Math.round(this.touchScale * 100)}%`;
      document.documentElement.style.setProperty('--touch-scale', String(this.touchScale));
      touchScaleSlider.addEventListener('input', (e) => {
        this.touchScale = parseFloat(e.target.value);
        if (touchScaleLabel) touchScaleLabel.textContent = `${Math.round(this.touchScale * 100)}%`;
        document.documentElement.style.setProperty('--touch-scale', String(this.touchScale));
        try { localStorage.setItem('godwars_touch_scale', String(this.touchScale)); } catch (err) {}
      });
    }

    const sensSlider = document.getElementById('slider-sensitivity');
    if (sensSlider) {
      sensSlider.addEventListener('input', (e) => {
        this.lookSensitivity = parseFloat(e.target.value);
      });
    }

    // BATCH 10: Apex FOV Slider & Armory Weapon Skin Selector
    const fovSlider = document.getElementById('slider-fov');
    const fovLabel = document.getElementById('fov-value-label');
    if (fovSlider) {
      fovSlider.value = this.fov;
      if (fovLabel) fovLabel.textContent = `${this.fov}°`;
      fovSlider.addEventListener('input', (e) => {
        this.fov = parseInt(e.target.value, 10);
        if (fovLabel) fovLabel.textContent = `${this.fov}°`;
        if (this.camera) {
          this.camera.fov = this.fov;
          this.camera.updateProjectionMatrix();
        }
        try { localStorage.setItem('godwars_fov', String(this.fov)); } catch (err) {}
      });
    }

    const skinRow = document.getElementById('armory-skin-row');
    if (skinRow && window.GODWARS_DATA.WEAPON_SKINS) {
      skinRow.innerHTML = Object.values(window.GODWARS_DATA.WEAPON_SKINS).map(sk => `
        <button class="skin-chip-btn ${sk.id === this.selectedWeaponSkin ? 'active' : ''}" data-skin="${sk.id}" style="--skin-c:${sk.color}">
          ✨ ${sk.name}
        </button>
      `).join('');
      skinRow.querySelectorAll('.skin-chip-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          this.selectedWeaponSkin = btn.dataset.skin;
          try { localStorage.setItem('godwars_skin', this.selectedWeaponSkin); } catch (err) {}
          skinRow.querySelectorAll('.skin-chip-btn').forEach(b => b.classList.toggle('active', b === btn));
          window.SFX.playReload();
          this.updateLobby3DSquad(null);
        });
      });
    }

    // BATCH 1: Ping Wheel Buttons
    document.querySelectorAll('.radial-ping-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pType = btn.dataset.ping;
        document.getElementById('ping-wheel-modal').classList.add('hidden');
        if (!this.forceMobileUI) {
          const canvas = document.getElementById('game-canvas');
          window.gwSafePointerLock(canvas);
        }
        this.triggerApexPing(pType);
      });
    });

    // BATCH 5: Divine Ordnance Wheel Buttons
    document.querySelectorAll('.radial-ord-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectedGrenadeId = btn.dataset.ord;
        document.getElementById('ordnance-wheel-modal').classList.add('hidden');
        if (!this.forceMobileUI) {
          const canvas = document.getElementById('game-canvas');
          window.gwSafePointerLock(canvas);
        }
        const gData = window.GODWARS_DATA.GRENADES[this.selectedGrenadeId];
        if (gData) this.showBanner(`EQUIPPED ORDNANCE: ${gData.name}`, gData.color);
        window.SFX.playReload();
      });
    });

    // BATCH 7: Firing Range Live Control Buttons
    const btnRangeStrafe = document.getElementById('btn-range-strafe');
    const btnRangeCombat = document.getElementById('btn-range-combat');
    const btnRangeReset = document.getElementById('btn-range-reset');
    if (btnRangeStrafe) {
      btnRangeStrafe.addEventListener('click', () => {
        this.rangeSettings.movingDummies = !this.rangeSettings.movingDummies;
        btnRangeStrafe.classList.toggle('active', this.rangeSettings.movingDummies);
        btnRangeStrafe.textContent = `🏃 STRAFE: ${this.rangeSettings.movingDummies ? 'ON' : 'OFF'}`;
      });
    }
    if (btnRangeCombat) {
      btnRangeCombat.addEventListener('click', () => {
        this.rangeSettings.combatDummies = !this.rangeSettings.combatDummies;
        btnRangeCombat.classList.toggle('active', this.rangeSettings.combatDummies);
        btnRangeCombat.textContent = `🔥 COMBAT: ${this.rangeSettings.combatDummies ? 'ON' : 'OFF'}`;
      });
    }
    if (btnRangeReset) {
      btnRangeReset.addEventListener('click', () => {
        this.bots.forEach(b => {
          b.alive = true;
          b.knocked = false;
          b.hp = b.maxHp;
          b.shield = b.maxShield;
          if (b.mesh) b.mesh.visible = true;
        });
        if (this.player) {
          this.player.shotsFired = 0;
          this.player.shotsHit = 0;
          this.player.headshotsLanded = 0;
        }
        window.SFX.playEvoUpgrade();
        this.showBanner('🎯 FIRING RANGE DUMMIES & SHIELDS RESET!', '#10b981');
      });
    }

    const qualitySelect = document.getElementById('select-quality');
    if (qualitySelect) {
      qualitySelect.value = this.qualityPreset;
      qualitySelect.addEventListener('change', (e) => {
        this.qualityPreset = e.target.value;
        this.applyQualityPreset();
      });
    }

    const fullscreenBtn = document.getElementById('btn-fullscreen');
    if (fullscreenBtn) {
      fullscreenBtn.addEventListener('click', () => this.toggleFullscreen());
    }

    this.selectHero(this.selectedHeroId);
  }

  selectHero(heroId, playVoice = false) {
    this.selectedHeroId = heroId;
    const h = window.GODWARS_DATA.HEROES[heroId];
    if (!h) return;
    if (window.SFX && window.SFX.preloadHeroVoices) window.SFX.preloadHeroVoices(heroId);
    if (playVoice && window.SFX && window.SFX.playHeroLine) {
      window.SFX.playHeroLine(heroId, 'lobby_select', { force: true });
    }

    this.selectedLoadout = [...h.defaultWeapons];

    document.querySelectorAll('.hero-card').forEach(el => {
      el.classList.toggle('active', el.dataset.hid === heroId);
    });

    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    setTxt('info-hero-name', `${h.classIcon} ${h.name}`);
    setTxt('info-hero-title', `${h.title} • ${h.role}`);
    setTxt('info-hero-quote', h.quote);
    setTxt('info-hero-lore', h.lore);
    setTxt('info-passive-name', `${h.passiveName} • Melee: ${h.meleeName}`);
    setTxt('info-passive-desc', h.passiveDesc);
    setTxt('info-tactical-name', `${h.tacticalName} (${h.tacticalCooldown}s CD)`);
    setTxt('info-tactical-desc', h.tacticalDesc);
    setTxt('info-ult-name', `${h.ultimateName} • Finisher: ${h.finisherName}`);
    setTxt('info-ult-desc', h.ultimateDesc);

    // Also update compact Play tab ability preview
    setTxt('play-passive-pill', `PASSIVE: ${h.passiveName}`);
    setTxt('play-tactical-pill', `Q: ${h.tacticalName}`);
    setTxt('play-ult-pill', `Z: ${h.ultimateName}`);

    const badge = document.getElementById('info-hero-pantheon');
    if (badge) {
      badge.textContent = h.pantheon;
      badge.style.borderColor = h.color;
      badge.style.color = h.color;
    }

    this.updateLoadoutBadges();
    this.updateLobby3DSquad(null);
  }

  updateLoadoutBadges() {
    const w1 = window.GODWARS_DATA.WEAPONS[this.selectedLoadout[0]];
    const w2 = window.GODWARS_DATA.WEAPONS[this.selectedLoadout[1]];
    const el1 = document.getElementById('lobby-slot1-name');
    const el2 = document.getElementById('lobby-slot2-name');
    if (el1 && w1) el1.textContent = w1.divineName;
    if (el2 && w2) el2.textContent = w2.divineName;

    document.querySelectorAll('.armory-card').forEach(c => {
      c.classList.toggle('equipped', this.selectedLoadout.includes(c.dataset.wid));
    });
  }

  initGameRenderer() {
    const canvas = document.getElementById('game-canvas');
    this.scene = new THREE.Scene();
    // The scene root never moves. Left on auto-update it re-flags itself every frame and three.js then
    // forces a world-matrix multiply on EVERY descendant, which made GWPerf.freezeStatic useless
    // (multiplyMatrices + updateMatrixWorld were ~17% of frame CPU).
    this.scene.matrixAutoUpdate = false;
    this.camera = new THREE.PerspectiveCamera(this.fov, window.innerWidth / window.innerHeight, 0.08, 900);
    this.camera.rotation.order = 'YXZ';

    this.viewmodelHolder = new THREE.Group();
    this.camera.add(this.viewmodelHolder);
    this.scene.add(this.camera);
    if (!this.forceMobileUI) {
      // muzzle light lives on the camera for the whole session (created once -> no per-shot shader recompiles)
      this.muzzleLight = new THREE.PointLight(0xffb060, 0, 7, 2);
      this.muzzleLight.position.set(0.12, -0.08, -0.9);
      this.camera.add(this.muzzleLight);
    }

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.wantAntialias ? this.wantAntialias() : !this.detectMobile(),
      powerPreference: 'high-performance'
    });
    // Euphoria Adventure High-Resolution Color Grading: ACES Filmic Tone Mapping + sRGB Output!
    if (THREE.ACESFilmicToneMapping !== undefined) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.86;
    }
    if (THREE.sRGBEncoding !== undefined) {
      this.renderer.outputEncoding = THREE.sRGBEncoding;
    }
    // P0-3 FIXED: Enable Real-Time Crisp Sun Shadows (Follow-Player 1024x1024 PCFSoftShadowMap!)
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.initPMREMEnvironment();
    this.post = window.PostFX ? new window.PostFX(this.renderer) : null;
    if (this.post) this.post.params.exposure = 0.86;
    this.applyQualityPreset();

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      if (this.lobbyCamera) {
        this.lobbyCamera.aspect = window.innerWidth / window.innerHeight;
        this.lobbyCamera.updateProjectionMatrix();
      }
      this.applyQualityPreset();
    });
  }

  applyQualityPreset() {
    if (!this.renderer) return;
    let dpr = window.devicePixelRatio || 1;
    if (this.qualityPreset === 'mobile') dpr = Math.min(dpr, 1.15);
    else if (this.qualityPreset === 'balanced') dpr = Math.min(dpr, 1.65);
    else dpr = Math.min(dpr, 2.25);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (this.post) {
      this.post.setEnabled(this.qualityPreset !== 'mobile' && !this.detectMobile() && !this.forceMobileUI && !this.disablePostFX);
    }
  }

  // =========================================================================
  // P0-2 FIXED: PROCEDURAL PMREM HDRI ENVIRONMENT MAP (TRUE GLEAMING AAA PBR!)
  // Gives metallic gold, steel weapons, hero armor & marble realistic sky reflections!
  // =========================================================================
  initPMREMEnvironment() {
    if (!this.renderer || typeof THREE.PMREMGenerator !== 'function') return;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x8b98aa); // muted daylight sky, not saturated navy

      // Warm Golden Sun Panel + Cool Azure Sky Panel + Emerald Ground Bounce
      const sunPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(32, 32),
        new THREE.MeshBasicMaterial({ color: 0xfff3c4, side: THREE.DoubleSide })
      );
      sunPanel.position.set(18, 22, 16);
      sunPanel.lookAt(0, 0, 0);
      envScene.add(sunPanel);

      const skyPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(45, 45),
        new THREE.MeshBasicMaterial({ color: 0xa9bfd8, side: THREE.DoubleSide })
      );
      skyPanel.position.set(-20, 26, -15);
      skyPanel.lookAt(0, 0, 0);
      envScene.add(skyPanel);

      const rimPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(28, 16),
        new THREE.MeshBasicMaterial({ color: 0xd8b77a, side: THREE.DoubleSide })
      );
      rimPanel.position.set(0, 8, -24);
      rimPanel.lookAt(0, 0, 0);
      envScene.add(rimPanel);

      const groundBounce = new THREE.Mesh(
        new THREE.PlaneGeometry(50, 50),
        new THREE.MeshBasicMaterial({ color: 0x5a4f3e, side: THREE.DoubleSide })
      );
      groundBounce.position.set(0, -16, 0);
      groundBounce.rotation.x = -Math.PI / 2;
      envScene.add(groundBounce);

      // Keep the env map as a reflection source, not a second sun: dim every panel so
      // diffuse IBL doesn't double the ambient term and wash the world out.
      envScene.traverse(o => { if (o.isMesh && o.material.color) o.material.color.multiplyScalar(0.42); });
      envScene.background.multiplyScalar(0.5);
      const rt = pmrem.fromScene(envScene, 0.04);
      this.pmremEnvTexture = rt.texture;
      this.scene.environment = this.pmremEnvTexture;
      if (this.lobbyScene) this.lobbyScene.environment = this.pmremEnvTexture;
      pmrem.dispose();
    } catch (e) {}
  }

  // =========================================================================
  // 10-BATCH MOBILE PHONE COMPATIBILITY SYSTEM (ORIENTATION, GYRO, HAPTICS, AIM ASSIST)
  // =========================================================================
  initMobileCompatibilitySystem() {
    document.body.classList.toggle('mobile-mode', this.forceMobileUI);
    document.documentElement.style.setProperty('--touch-scale', String(this.touchScale));
    // Touch buttons were hard to find on bright terrain at 48% opacity; default 80%, player adjustable.
    let op = NaN;
    try { op = parseFloat(localStorage.getItem('godwars_touch_opacity')); } catch (err) {}
    this.touchOpacity = isFinite(op) ? Math.min(1, Math.max(0.35, op)) : 0.8;
    document.documentElement.style.setProperty('--touch-opacity', String(this.touchOpacity));

    // Mandatory Landscape Guidance for iPhone 16 Plus & Mobile Phones
    const checkOrientation = () => {
      const rotOverlay = document.getElementById('rotate-landscape-overlay');
      if (!rotOverlay) return;
      const isPortrait = window.innerHeight > window.innerWidth;
      if (this.forceMobileUI && isPortrait) {
        rotOverlay.classList.remove('hidden');
      } else {
        rotOverlay.classList.add('hidden');
        // Smoothly hide iOS Safari address bar when rotated to landscape
        if (this.forceMobileUI) window.scrollTo(0, 1);
      }
    };
    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', () => setTimeout(checkOrientation, 180));

    const btnForceLand = document.getElementById('btn-force-landscape');
    if (btnForceLand) {
      btnForceLand.addEventListener('click', () => {
        this.requestMobileFullscreenLandscape();
        window.scrollTo(0, 1);
        checkOrientation();
      });
    }

    // Batch 7: Mobile Gyroscope Aim Listener
    window.addEventListener('deviceorientation', (e) => {
      if (!this.mobileGyroEnabled || !this.matchActive || !this.player || !this.player.alive) return;
      if (e.beta === null || e.gamma === null) return;
      if (this.gyroLastBeta === null) {
        this.gyroLastBeta = e.beta;
        this.gyroLastGamma = e.gamma;
        return;
      }
      const dBeta = e.beta - this.gyroLastBeta;
      const dGamma = e.gamma - this.gyroLastGamma;
      this.gyroLastBeta = e.beta;
      this.gyroLastGamma = e.gamma;

      // In landscape, beta controls yaw and gamma controls pitch
      const isLandscape = window.innerWidth >= window.innerHeight;
      const gSens = 0.011 * this.lookSensitivity * (this.player.isADS ? 0.65 : 1.0);
      if (isLandscape) {
        if (Math.abs(dBeta) < 12) this.player.yaw -= dBeta * gSens;
        if (Math.abs(dGamma) < 12) this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch + dGamma * gSens));
      } else {
        if (Math.abs(dGamma) < 12) this.player.yaw -= dGamma * gSens;
        if (Math.abs(dBeta) < 12) this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch + dBeta * gSens));
      }
    });
  }

  requestMobileFullscreenLandscape() {
    const elem = document.documentElement;
    const fsReq = elem.requestFullscreen || elem.webkitRequestFullscreen;
    if (fsReq) {
      try {
        const p = fsReq.call(elem);
        if (p && p.then) {
          p.then(() => {
            if (screen.orientation && screen.orientation.lock) {
              screen.orientation.lock('landscape').catch(() => {});
            }
          }).catch(() => {});
        }
      } catch (e) {}
    } else if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('landscape').catch(() => {});
    }
  }

  vibrate(ms = 12) {
    if (!this.mobileHaptics || !this.forceMobileUI) return;
    if (navigator && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(ms); } catch (e) {}
    }
  }

  toggleQuickSettings() {
    const modal = document.getElementById('quick-settings-modal');
    if (!modal) return;
    const opening = modal.classList.contains('hidden');
    if (opening) {
      if (document.exitPointerLock) document.exitPointerLock();
      const setVal = (id, v, isCheck = false) => { const el = document.getElementById(id); if (el) { if (isCheck) el.checked = v; else el.value = v; } };
      setVal('qs-sensitivity', this.lookSensitivity);
      setVal('qs-touch-scale', this.touchScale);
      setVal('qs-touch-opacity', this.touchOpacity || 0.8);
      setVal('qs-aim-assist', this.mobileAimAssist, true);
      setVal('qs-auto-fire', this.mobileAutoFire, true);
      setVal('qs-auto-loot', this.mobileAutoLoot, true);
      setVal('qs-sound-radar', this.visualSoundRadar, true);
      setVal('qs-gyro', this.mobileGyroEnabled, true);
      modal.classList.remove('hidden');
    } else {
      modal.classList.add('hidden');
      if (!this.forceMobileUI) {
        const canvas = document.getElementById('game-canvas');
        window.gwSafePointerLock(canvas);
      }
    }
  }

  // BATCH 2 & 5: Apex Mobile Smart Auto-Loot Pickup & Auto-Open Doors on Approach
  updateMobileAutoLootAndDoors() {
    if (!this.mobileAutoLoot || !this.player || !this.player.alive || this.player.knocked || this.player.skydiving) return;
    const p = this.player;

    // Auto-open nearby closed doors on approach
    if (this.world && this.world.doors) {
      for (const door of this.world.doors) {
        if (!door.open && !door.destroyed) {
          const dist = Math.hypot(p.position.x - door.x, p.position.z - door.z);
          if (dist < 2.35 && Math.abs(p.position.y - door.y) < 2.2) {
            this.world.toggleDoor(door, false);
          }
        }
      }
    }

    // Auto-pickup consumables from nearby loot (ammo, heals, grenades, better armor). Weapons stay manual.
    const tryAuto = (src) => {
      let took = false;
      for (const it of this.lootItemsOf(src)) {
        if (it.taken || it.kind === 'weapon') continue;
        if (it.kind === 'armor' && it.tier <= p.shieldTier) continue;
        this.takeLootItem(it);
        took = true;
      }
      if (took && this.activeLootSource === src) this.renderLootPanel();
      if (this.isLootSourceEmpty(src)) this.markLootSourceEmpty(src);
      return took;
    };
    // Bins / death boxes always stay manual (pick in the loot menu); only floor loot is vacuumed on phones.
    if (!this.forceMobileUI) return;
    this._autoLootT = (this._autoLootT || 0) + 1;
    if (this._autoLootT % 3 !== 0) return;
    const pools = (this.world && this.world.groundLoot) ? this.world.groundLoot.filter(g => !g.pickedUp && g !== this.activeLootSource) : [];
    for (const src of pools) {
      const dist = Math.hypot(p.position.x - src.x, p.position.z - src.z);
      if (dist < 2.6 && (src.y === undefined || Math.abs(p.position.y - src.y) < 1.8)) {
        if (tryAuto(src)) break;
      }
    }
  }

  // BATCH 3: Apex Mobile 360° Visual Sound Radar (Footsteps, Gunfire & Grenades)
  updateVisualSoundRadar() {
    const radar = document.getElementById('visual-sound-radar');
    if (!radar || !this.player || !this.player.alive) return;
    if (!this.visualSoundRadar) {
      if (radar.innerHTML !== '') radar.innerHTML = '';
      return;
    }

    const p = this.player;
    const arcs = [];

    for (const bot of this.bots) {
      if (!bot.alive || bot.inDropship || bot.isAlly) continue;
      const dx = bot.position.x - p.position.x;
      const dz = bot.position.z - p.position.z;
      const dist = Math.hypot(dx, dz);
      const isShooting = bot.fireTimer > 0 && bot.fireTimer < 0.25;
      if (dist < 26 || (isShooting && dist < 68)) {
        const angleToBot = Math.atan2(dx, -dz);
        const relAngle = angleToBot + p.yaw;
        arcs.push({
          angle: relAngle,
          color: isShooting ? '#f43f5e' : '#f97316',
          icon: isShooting ? '🔫' : '👣'
        });
      }
    }

    if (this.combat && this.combat.grenades) {
      for (const g of this.combat.grenades) {
        const dx = g.mesh.position.x - p.position.x;
        const dz = g.mesh.position.z - p.position.z;
        if (Math.hypot(dx, dz) < 16) {
          const relAngle = Math.atan2(dx, -dz) + p.yaw;
          arcs.push({ angle: relAngle, color: '#fde047', icon: '💥' });
        }
      }
    }

    radar.innerHTML = arcs.slice(0, 5).map(a => `
      <div class="radar-arc" style="--arc-color:${a.color};transform:rotate(${a.angle}rad)">
        <span class="radar-arc-icon">${a.icon}</span>
      </div>
    `).join('');
  }

  // BATCH 6: Smart Context Heal Suggestion for Mobile
  updateSmartHealSuggestion() {
    const p = this.player;
    if (!p || !p.alive || p.healingTimer > 0) return;
    const shieldMissing = p.maxShield - p.shield;
    const hpMissing = p.maxHp - p.hp;
    const bestHeal = this.bestHealItem();

    if (bestHeal && (p.heals[bestHeal] || 0) > 0) {
      this.selectedHealId = bestHeal;
    }
    const healBtn = document.getElementById('btn-touch-heal');
    if (healBtn) {
      const needsHeal = (shieldMissing >= 25 || hpMissing >= 30) && (p.heals[this.selectedHealId] || 0) > 0;
      healBtn.classList.toggle('smart-glow', needsHeal);
    }
  }

  // Batch 6: Apex Mobile Magnetic Aim Assist (gently tracks enemy torso when aiming/firing on HP)
  applyMobileAimAssist(dt) {
    if (!this.forceMobileUI || !this.mobileAimAssist || !this.player || !this.player.alive || this.player.skydiving) return;
    const p = this.player;
    const camPos = this.camera.position;
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    let bestTarget = null;
    let bestDot = p.isADS ? 0.982 : 0.968;
    for (const bot of this.bots) {
      if (!bot.alive || bot.inDropship || bot.isAlly) continue;
      const aimPt = new THREE.Vector3(bot.position.x, bot.position.y + 1.32, bot.position.z);
      const dist = camPos.distanceTo(aimPt);
      if (dist > 85) continue;
      const toBot = aimPt.sub(camPos).normalize();
      const dot = lookDir.dot(toBot);
      if (dot > bestDot) {
        bestDot = dot;
        bestTarget = { dir: toBot };
      }
    }

    if (bestTarget && (this.touchFiring || p.isADS || this.touchLook.active)) {
      const desiredYaw = Math.atan2(-bestTarget.dir.x, -bestTarget.dir.z);
      const desiredPitch = Math.asin(Math.max(-0.98, Math.min(0.98, bestTarget.dir.y)));
      let yawDiff = desiredYaw - p.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      const pull = Math.min(1, dt * (this.touchFiring ? 7.5 : 4.2));
      p.yaw += yawDiff * pull;
      p.pitch += (desiredPitch - p.pitch) * pull;
    }
  }

  // =========================================================================
  // APEX PRE-MATCH LEGEND SELECT SEQUENCE + HEAL WHEEL + DEATH BOX ARMOR SWAP
  // =========================================================================
  openLegendSelectSequence() {
    const modal = document.getElementById('legend-select-overlay');
    const roster = document.getElementById('legend-select-grid');
    if (!modal || !roster) {
      this.startBattleRoyaleMatch(false, false);
      return;
    }

    roster.innerHTML = '';
    Object.values(window.GODWARS_DATA.HEROES).forEach(h => {
      const tile = document.createElement('button');
      tile.className = `ls-hero-tile ${h.id === this.selectedHeroId ? 'active' : ''}`;
      tile.style.setProperty('--hero-color', h.color);
      tile.innerHTML = `<div class="ls-icon">${h.classIcon}</div><div class="ls-name">${h.name}</div><div class="ls-role">${h.role.split('/')[0]}</div>`;
      tile.addEventListener('click', () => {
        window.SFX.playHitmarker(true, true, false);
        this.selectHero(h.id, true);
        roster.querySelectorAll('.ls-hero-tile').forEach(t => t.classList.remove('active'));
        tile.classList.add('active');
        this.updateLegendSelectBanner();
      });
      roster.appendChild(tile);
    });

    this.updateLegendSelectBanner();
    modal.classList.remove('hidden');
    if (window.SFX && window.SFX.playHeroLine) {
      window.SFX.playHeroLine(this.selectedHeroId, 'lobby_select', { force: true });
    }

    let countdown = 6;
    const timerEl = document.getElementById('ls-timer-count');
    if (timerEl) timerEl.textContent = `${countdown}s`;
    clearInterval(this.lsInterval);
    this.lsInterval = setInterval(() => {
      countdown--;
      if (timerEl) timerEl.textContent = `${countdown}s`;
      if (countdown <= 0) {
        this.confirmLegendSelectAndLaunch();
      }
    }, 1000);
  }

  updateLegendSelectBanner() {
    const h = window.GODWARS_DATA.HEROES[this.selectedHeroId];
    const [a1, a2] = this.getSquadAllyHeroes();
    const elQuote = document.getElementById('ls-hero-quote');
    const elSquad = document.getElementById('ls-squad-picks');
    if (elQuote) elQuote.textContent = `${h.name}: ${h.quote}`;
    if (elSquad) {
      elSquad.innerHTML = this.gameMode === 'trios'
        ? `<span>PICK 1: <b>YOU (${h.name})</b></span><span>PICK 2: <b>ALLY (${a1.toUpperCase()})</b></span><span>PICK 3: <b>ALLY (${a2.toUpperCase()})</b></span>`
        : `<span>SOLO CONTENDER: <b>YOU (${h.name})</b> • 16 PLAYERS FFA</span>`;
    }
  }

  confirmLegendSelectAndLaunch() {
    clearInterval(this.lsInterval);
    const modal = document.getElementById('legend-select-overlay');
    if (modal) modal.classList.add('hidden');
    if (window.SFX && window.SFX.playHeroLine) {
      window.SFX.playHeroLine(this.selectedHeroId, 'lobby_ready', { force: true });
    }
    this.startBattleRoyaleMatch(false, false);
  }

  toggleHealWheel() {
    const modal = document.getElementById('heal-wheel-modal');
    if (!modal || !this.player) return;
    const opening = modal.classList.contains('hidden');
    if (opening) {
      if (document.exitPointerLock) document.exitPointerLock();
      Object.keys(window.GODWARS_DATA.HEAL_ITEMS).forEach(hid => {
        const el = document.getElementById(`wheel-cnt-${hid}`);
        if (el) el.textContent = `x${this.player.heals[hid] || 0}`;
      });
      modal.classList.remove('hidden');
    } else {
      modal.classList.add('hidden');
      if (!this.forceMobileUI) {
        const canvas = document.getElementById('game-canvas');
        window.gwSafePointerLock(canvas);
      }
    }
  }

  openDeathBoxModal(bin) {
    this.openLootPanel(bin, bin.victimName || 'DEATH BOX');
  }

  closeDeathBoxModal() {
    this.activeDeathBox = null;
    const modal = document.getElementById('deathbox-modal');
    if (modal) modal.classList.add('hidden');
    if (!this.forceMobileUI) {
      const canvas = document.getElementById('game-canvas');
      window.gwSafePointerLock(canvas);
    }
  }

  // =========================================================================
  // START 16-PLAYER ASGARD BATTLE ROYALE (TRIOS / SOLOS / FIRING RANGE)
  // =========================================================================
  startBattleRoyaleMatch(instantGroundDrop = false, isFiringRange = false) {
    // Any non-arena start tears the online session down (NET.startArena sets isOnline first).
    if (!this.isOnline && window.NET && window.NET.connected) window.NET.leave();
    const loadOverlay = document.getElementById('asgard-loading-overlay');
    const loadFill = document.getElementById('loading-bar-fill');
    if (loadOverlay) {
      loadOverlay.classList.remove('hidden');
      if (loadFill) loadFill.style.width = '75%';
      clearTimeout(this._loadFailsafeTimer);
      this._loadFailsafeTimer = setTimeout(() => {
        loadOverlay.classList.add('hidden');
      }, 2200);
    }
    window.SFX.fadeOutLobbyMusic(1100);
    this.isFiringRange = isFiringRange;
    this.isSpectating = false;
    this._squadSpectate = false;
    this._deathEndPending = false;
    this.killLeader = null;
    this.activePing = null;
    this.lastHitTarget = null;
    this.carePackageTimer = window.GODWARS_DATA.MATCH_CONFIG.carePackageInterval;

    // Cleanly release static batch / terrain buffers from previous match to prevent VRAM leaks
    this._minimapStatic = null;
    this._hudTxtCache = Object.create(null);
    this._hudElCache = Object.create(null);
    this._adaptiveLevel = 0;
    this._lowFpsStreak = 0;
    this._adaptiveShadowStride = 0;
    this._gov = null; this._govDetail = 1; // performance governor restarts at full quality each match
    if (window.GWPerf) window.GWPerf._lod = null; // drop references into the discarded scene
    // Free the previous match's GPU buffers (every match leaked ~1,200 geometries before).
    const oldChildren = this.scene.children.slice();
    const keepTex = window.GWPerf ? window.GWPerf._sharedTextures() : null;
    oldChildren.forEach(ch => {
      this.scene.remove(ch);
      if (ch === this.camera) return;
      if (window.GWPerf) window.GWPerf.disposeTree(ch, keepTex);
      else if (ch && ch.name === 'static_batch' && ch.geometry) { try { ch.geometry.dispose(); } catch (e) {} }
    });
    this.scene.add(this.camera);

    this.isClassicMode = (this.gameMode === 'classic' && !isFiringRange);
    this.classicScore = { blue: 0, red: 0, target: 40 };
    const csHud = document.getElementById('hud-classic-score');
    if (csHud) {
      csHud.classList.toggle('hidden', !this.isClassicMode);
      const bEl = document.getElementById('cs-blue-val'), rEl = document.getElementById('cs-red-val');
      if (bEl) bEl.textContent = '0';
      if (rEl) rEl.textContent = '0';
    }

    this.world = new window.AsgardWorld(this.scene);
    try {
      this.world.build(this.isClassicMode ? 'classic' : 'survival');
    } catch (e) {
      console.error('World build error:', e);
    }
    if (window.StaticBatcher) {
      try { window.StaticBatcher.batch(this.scene, this.world); } catch (e) { console.warn('StaticBatcher failed', e); }
      const batchWorld = this.world;
      window.StaticBatcher.batchWhenGLBReady(this.scene, this.world,
        () => this.world === batchWorld,
        () => [this.bots, this.allies, this.player, this.combat, this.dropship, this.camera, this.fpKnockShield, this.muzzleLight, this.activePing, this.viewmodelHolder]);
    }
    this.combat = new window.CombatManager(this);

    const hData = window.GODWARS_DATA.HEROES[this.selectedHeroId];
    const startTier = isFiringRange ? 4 : 2;
    const tierInfo = window.GODWARS_DATA.EVO_TIERS[startTier];
    const startAttLevel = isFiringRange ? 3 : 1;

    this.player = {
      isPlayer: true,
      teamId: 0,
      name: `YOU (${hData.name})`,
      heroId: this.selectedHeroId,
      alive: true,
      knocked: false,
      knockedHp: 85,
      knockdownShieldHp: 120,
      reviveProgress: 0,
      usedSelfRevive: false,
      inDropship: !instantGroundDrop && !isFiringRange && !this.isClassicMode,
      skydiving: false,
      ziplining: false,
      activeZipline: null,
      ziplineT: 0,
      ziplineDir: 1,
      finisherTimer: 0,
      inspectTimer: 0,
      meleeTimer: 0,
      revivingAllyTimer: 0,
      revivingTarget: null,
      holsteredReloadTimer: 0,
      maxHp: hData.maxHp,
      hp: hData.maxHp,
      shieldTier: startTier,
      maxShield: tierInfo.maxShield,
      shield: tierInfo.maxShield,
      kills: 0,
      damageDealt: isFiringRange ? 500 : 0,
      position: new THREE.Vector3(
        this.isClassicMode ? 0 : instantGroundDrop ? 22 : 0,
        this.isClassicMode ? 1.5 : (instantGroundDrop || isFiringRange) ? 3.5 : window.GODWARS_DATA.MATCH_CONFIG.dropshipHeight,
        this.isClassicMode ? 27 : instantGroundDrop ? 42 : isFiringRange ? 26 : -175
      ),
      velocity: new THREE.Vector3(),
      yaw: this.isClassicMode ? 0 : instantGroundDrop ? Math.atan2(22, 42) : 0,
      pitch: 0,
      onGround: false,
      isSprinting: false,
      isSliding: false,
      slideTimer: 0,
      slideCooldown: 0,
      isADS: false,
      jetpackFuel: 100,
      thunderCharge: 0,
      tacticalCooldown: 0,
      ultCharge: isFiringRange ? 100 : 35,
      ultBuffTimer: 0,
      cloakTimer: 0,
      slowTimer: 0,
      flashBlindTimer: 0,
      ampedWallBonus: false,
      heals: {
        shield_cell: 6,
        shield_battery: 3,
        syringe: 4,
        medkit: 2,
        phoenix_kit: 1
      },
      healTimer: 0,
      healDuration: 0,
      healingType: null,
      grenadeCounts: {
        solar_bomb: 3,
        apollo_flash: 2,
        yggdrasil_arc: 2
      },
      activeSlot: 0,
      unarmed: (!isFiringRange && !this.isClassicMode),
      holstered: (!isFiringRange && !this.isClassicMode),
      weapons: this.selectedLoadout.map(wid => {
        const w = window.GODWARS_DATA.WEAPONS[wid];
        const magMult = window.GODWARS_DATA.ATTACHMENTS.mag.tiers[startAttLevel].capMult;
        const maxMag = Math.round(w.magSize * magMult);
        return {
          id: wid,
          data: w,
          mag: maxMag,
          maxMag,
          reserve: w.reserveAmmo,
          fireModeIndex: 0,
          burstRemaining: 0,
          isMythicGold: isFiringRange,
          attachments: {
            barrel: startAttLevel,
            mag: startAttLevel,
            optic: startAttLevel,
            hopup: startAttLevel
          },
          reloading: false,
          reloadTimer: 0
        };
      }),
      fireCooldown: 0
    };

    // 3rd-Person Hero Mesh for Titan Warship Bay, Skydiving & Knocked Down Camera!
    this.player.thirdPersonMesh = window.ModelFactory.createHeroModel(this.selectedHeroId);
    const diveTrail = new THREE.Group();
    const outerTrail = new THREE.Mesh(
      // the chase camera looks down the trail: a thick opaque cone read as a white pillar mid-screen
      new THREE.CylinderGeometry(0.08, 0.42, 8.5, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: hData.hexColor, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    outerTrail.position.set(0, 4.5, 0);
    const innerTrail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.16, 7, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: hData.hexAccent || 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    innerTrail.position.set(0, 3.8, 0);
    const auraRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.06, 8, 20),
      new THREE.MeshBasicMaterial({ color: hData.hexColor, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    auraRing.rotation.x = Math.PI / 2;
    auraRing.position.set(0, 1.2, 0);
    diveTrail.add(outerTrail, innerTrail, auraRing);
    diveTrail.visible = false;
    this.player.thirdPersonMesh.add(diveTrail);
    this.player.diveTrail = diveTrail;

    // 3D Divine God-Wings + Radiant Halo Canopy (deploys below 68m like PUBG parachute in mythological God style!)
    const divineWings = window.ModelFactory.buildGlideWings(hData.hexColor);
    this.player.thirdPersonMesh.add(divineWings);
    this.player.divineWings = divineWings;
    this.player.chuteDeployed = false;

    this.player.thirdPersonMesh.visible = false;
    this.scene.add(this.player.thirdPersonMesh);

    // First-Person Knockdown Shield Frontal Mesh attached to Camera
    this.fpKnockShield = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 1.5),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    this.fpKnockShield.position.set(0, -0.1, -0.75);
    this.fpKnockShield.visible = false;
    this.camera.add(this.fpKnockShield);

    // Build Colossal Thanos-Style Titan Warship Dropship (Blender ship_titan.glb)
    this.dropship = window.ModelFactory.createTitanWarshipModel
      ? window.ModelFactory.createTitanWarshipModel()
      : window.ModelFactory.createDropshipModel();
    this.dropship.position.set(-165, window.GODWARS_DATA.MATCH_CONFIG.dropshipHeight, -175);
    this.dropshipDir = new THREE.Vector3(165, 0, 175).normalize();
    this.dropship.rotation.y = Math.atan2(this.dropshipDir.x, this.dropshipDir.z);
    this.scene.add(this.dropship);

    // Spawn AI Contenders & Allied Trio Squadmates
    this.bots = [];
    this.allies = [];
    // Nameplate DOM nodes belong to the previous match's allies: drop them or old squadmates' tags
    // (e.g. 5v5 teammates) keep floating on screen in the next match.
    { const tl = document.getElementById('ally-nameplates-layer'); if (tl) tl.innerHTML = ''; this._squadHtmlCache = null; }
    const heroKeys = Object.keys(window.GODWARS_DATA.HEROES);
    const weaponKeys = Object.keys(window.GODWARS_DATA.WEAPONS);
    const botNames = window.GODWARS_DATA.BOT_NAMES;
    const [ally1Hero, ally2Hero] = this.getSquadAllyHeroes();

    if (isFiringRange) {
      const dummyCoords = [[-10, 8], [0, 8], [10, 8], [-14, -6], [0, -8], [14, -6]];
      dummyCoords.forEach(([dx, dz], i) => {
        const bHero = heroKeys[i % heroKeys.length];
        const bWep = weaponKeys[i % weaponKeys.length];
        const dummy = new window.AIContender(i, `DUMMY_${bHero.toUpperCase()}`, bHero, bWep, this, true, i + 1, false);
        dummy.dropTarget.set(dx, 0, dz);
        dummy.position.set(dx, this.world.getGroundHeight(dx, dz, 0), dz);
        dummy.mesh.position.copy(dummy.position);
        dummy.mesh.visible = true;
        this.bots.push(dummy);
      });
    } else if (this.isClassicMode) {
      // CLASSIC 5 vs 5 TDM: 4 Allied Asgard Gods (South Base, teamId=0) + Player vs 5 Enemy Helheim Gods (North Base, teamId=1)
      const tdmWeapons = ['m4a1', 'shotgun', 'sniper', 'dual_kriss', 'ak47', 'bazooka', 'p90', 'kriss', 'magnum'];
      for (let i = 0; i < 9; i++) {
        const isAlly = i < 4;
        const teamId = isAlly ? 0 : 1;
        const laneIdx = isAlly ? i : (i - 4);
        const bHero = heroKeys[i % heroKeys.length];
        const bWep = tdmWeapons[i % tdmWeapons.length];
        const bName = isAlly ? `ASGARD_${botNames[i] || ('GOD_' + (i + 1))}` : `HELHEIM_${botNames[i] || ('FOE_' + (i - 3))}`;
        const bot = new window.AIContender(i, bName, bHero, bWep, this, false, teamId, isAlly);
        bot.inDropship = false;
        bot.skydiving = false;
        const sx = -24 + laneIdx * 12 + (Math.random() - 0.5) * 2.0;
        const sz = isAlly ? (25 + Math.random() * 3.5) : (-25 - Math.random() * 3.5);
        bot.position.set(sx, 0, sz);
        bot.dropTarget.set((Math.random() - 0.5) * 40, 0, (Math.random() - 0.5) * 24);
        bot.mesh.position.copy(bot.position);
        bot.mesh.visible = true;
        this.bots.push(bot);
        if (isAlly) this.allies.push(bot);
      }
    } else {
      // SURVIVAL ROYALE: 16 TOTAL CONTENDERS (1 Player + 15 AI Gods!)
      const isTrios = this.gameMode === 'trios';
      const botCount = Math.max(15, (window.GODWARS_DATA.MATCH_CONFIG.totalPlayers || 16) - 1);
      for (let i = 0; i < botCount; i++) {
        const isAlly = isTrios && (i === 0 || i === 1);
        const teamId = isAlly ? 0 : isTrios ? (Math.floor((i - 2) / 3) + 1) : (i + 1);
        const bHero = isAlly ? (i === 0 ? ally1Hero : ally2Hero) : heroKeys[i % heroKeys.length];
        const bWep = weaponKeys[i % weaponKeys.length];
        const bName = isAlly ? `ALLY_${bHero.toUpperCase()}` : (botNames[i] || `GOD_CONTENDER_${i + 1}`);

        const bot = new window.AIContender(i, bName, bHero, bWep, this, false, teamId, isAlly);
        if (instantGroundDrop) {
          bot.inDropship = false;
          bot.skydiving = false;
          if (isAlly) {
            bot.position.set(this.player.position.x + (i === 0 ? -5 : 5), 0, this.player.position.z + 4);
          } else {
            bot.position.set(bot.dropTarget.x, this.world.getGroundHeight(bot.dropTarget.x, bot.dropTarget.z, 0), bot.dropTarget.z);
          }
          bot.mesh.position.copy(bot.position);
          bot.mesh.visible = true;
        }
        this.bots.push(bot);
        if (isAlly) this.allies.push(bot);
      }
    }

    this.ringPhaseIndex = 0;
    this.ringState = 'waiting';
    this.ringTimer = window.GODWARS_DATA.MATCH_CONFIG.ringPhases[0].waitTime;
    this.ringRadius = window.GODWARS_DATA.MATCH_CONFIG.islandRadius;
    this.ringStartRadius = this.ringRadius;
    this.ringTargetRadius = window.GODWARS_DATA.MATCH_CONFIG.ringPhases[0].targetRadius;
    this.ringCenter = { x: (Math.random() - 0.5) * 35, z: (Math.random() - 0.5) * 35 };
    this.ringDamagePerSec = window.GODWARS_DATA.MATCH_CONFIG.ringPhases[0].damagePerSec;

    this.equipViewmodelWeapon();

    // Initialize Batch 2/3/4/6/7 Match State
    this.player.perks = {};
    this.player.shotsFired = 0;
    this.player.shotsHit = 0;
    this.player.headshotsLanded = 0;
    this.player.skydiveEmoteTimer = 0;
    this.player.recoilShotIndex = 0;
    this.player.recoilAccumPitch = 0;
    this.player.camRoll = 0;
    this.player.landingDip = 0;
    this.firstBloodTriggered = false;
    this.activePerkOffer = null;
    const perkBar = document.getElementById('hud-perk-upgrade-bar');
    if (perkBar) perkBar.classList.add('hidden');
    const rangePanel = document.getElementById('hud-range-controls');
    if (rangePanel) rangePanel.classList.toggle('hidden', !isFiringRange);

    // BATCH 4: Real-Time Dynamic Muzzle Flash PointLight attached to Camera
    if (!this.muzzleLight) {
      this.muzzleLight = new THREE.PointLight(0xfbbf24, 0, 14);
      this.muzzleLight.position.set(0.25, -0.1, -1.2);
      this.camera.add(this.muzzleLight);
    }

    document.getElementById('lobby-screen').classList.add('hidden');
    document.getElementById('hud-screen').classList.remove('hidden');
    document.getElementById('match-end-modal').classList.add('hidden');
    document.getElementById('spectate-bar').classList.add('hidden');
    document.getElementById('inventory-modal').classList.add('hidden');
    document.getElementById('kill-feed').innerHTML = '';

    this.syncMobileHUDVisibility();
    document.body.classList.toggle('mobile-mode', this.forceMobileUI);
    // Pre-compile WebGL shaders behind the loading overlay to prevent first-look/first-shot stutter!
    if (this.renderer && typeof this.renderer.compile === 'function') {
      try { this.renderer.compile(this.scene, this.camera); } catch (e) {}
    }
    if (loadOverlay) {
      if (loadFill) loadFill.style.width = '100%';
      setTimeout(() => loadOverlay.classList.add('hidden'), 240);
    }
    this.matchActive = true;
    this.matchTime = 0;

    if (this.forceMobileUI) {
      this.requestMobileFullscreenLandscape();
    } else {
      const canvas = document.getElementById('game-canvas');
      window.gwSafePointerLock(canvas);
    }

    if (window.SFX) {
      if (window.SFX.preloadAnnouncer) window.SFX.preloadAnnouncer();
      if (window.SFX.preloadHeroVoices) window.SFX.preloadHeroVoices(this.selectedHeroId);
    }

    if (!isFiringRange && !instantGroundDrop) {
      this.triggerChampionIntroOverlay();
    } else if (isFiringRange) {
      this.showBanner('FIRING RANGE ACTIVE • TEST ALL WEAPONS, ATTACHMENTS, ZIPLINES & HERO SKILLS', '#10b981');
      window.SFX.announce('Welcome to the Asgard Firing Range.');
    } else {
      this.showBanner(`WELCOME TO ASGARD ROYALE (${this.gameMode.toUpperCase()})`, '#fbbf24');
      window.SFX.announce('quick_drop');
    }
  }

  triggerChampionIntroOverlay() {
    const overlay = document.getElementById('champion-intro-overlay');
    if (!overlay) return;
    const hData = window.GODWARS_DATA.HEROES[this.selectedHeroId];
    const champNameEl = document.getElementById('intro-champ-name');
    const champSubEl = document.getElementById('intro-champ-sub');
    if (champNameEl) champNameEl.textContent = `${hData.classIcon} YOU (${hData.name}) & SQUAD`;
    if (champSubEl) champSubEl.textContent = `MODE: ${this.gameMode.toUpperCase()} ROYALE • ${(window.GODWARS_DATA.MATCH_CONFIG.totalPlayers || 16)} CONTENDERS • ASGARD ISLAND`;

    overlay.classList.remove('hidden');
    window.SFX.announce('This is your Champion Squad. Prepare for Bifrost launch.');
    setTimeout(() => {
      overlay.classList.add('hidden');
    }, 2800);
  }

  equipViewmodelWeapon() {
    while (this.viewmodelHolder.children.length > 0) {
      this.viewmodelHolder.remove(this.viewmodelHolder.children[0]);
    }
    const currentWep = this.player.weapons[this.player.activeSlot];
    this.player.weaponId = currentWep.id;
    this.activeViewmodel = window.ModelFactory.createWeaponModel(
      currentWep.id,
      this.player.heroId,
      true,
      currentWep.isMythicGold
    );
    this.applyWeaponSkinToMesh(this.activeViewmodel);
    this.activeViewmodel.position.set(0.24, -0.22, -0.45);
    this.viewmodelHolder.add(this.activeViewmodel);
  }

  syncMobileHUDVisibility() {
    const mobileControls = document.getElementById('mobile-touch-controls');
    if (mobileControls) {
      mobileControls.classList.toggle('hidden', !this.forceMobileUI);
    }
  }

  // =========================================================================
  // DESKTOP & MOBILE MULTI-TOUCH INPUT HANDLERS
  // =========================================================================
  initInputHandlers() {
    const canvas = document.getElementById('game-canvas');

    canvas.addEventListener('click', () => {
      window.SFX.init();
      if (this.activeLootSource && !this.forceMobileUI) this.closeLootPanel(false);
      const invOpen = !document.getElementById('inventory-modal').classList.contains('hidden');
      const mapOpen = !document.getElementById('fullmap-modal').classList.contains('hidden');
      if (this.matchActive && !this.forceMobileUI && !invOpen && !mapOpen && document.pointerLockElement !== canvas) {
        window.gwSafePointerLock(canvas);
      }
    });

    window.addEventListener('mousemove', (e) => {
      // HUD v4: while a desktop wheel is held, the mouse steers the wheel instead of the camera
      if (this.radial && this.radial.mode === 'mouse') {
        this.radial.vx = Math.max(-140, Math.min(140, this.radial.vx + (e.movementX || 0)));
        this.radial.vy = Math.max(-140, Math.min(140, this.radial.vy + (e.movementY || 0)));
        this.updateRadialVector(this.radial.vx, this.radial.vy);
        return;
      }
      if (!this.matchActive || document.pointerLockElement !== canvas || !this.player) return;
      const sens = 0.0021 * this.lookSensitivity * (this.player.isADS ? 0.56 : 1.0);
      this.player.yaw -= e.movementX * sens;
      this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch - e.movementY * sens));
    });

    canvas.addEventListener('mousedown', (e) => {
      if (!this.matchActive || this.forceMobileUI) return;
      if (e.button === 0) {
        this.mouseDown = true;
        if (this.player && this.player.inDropship) this.launchFromDropship();
      } else if (e.button === 1) {
        e.preventDefault();
        this.triggerApexPing();
      } else if (e.button === 2) {
        this.rightMouseDown = true;
        if (this.player) this.player.isADS = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) {
        this.rightMouseDown = false;
        if (this.player) this.player.isADS = false;
      }
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('wheel', () => {
      if (!this.matchActive || !this.player || !this.player.alive) return;
      this.swapWeapon();
    });

    window.addEventListener('keydown', (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return; // typing a name/room must not fire game binds
      const code = e.code;
      this.keys[code] = true;
      if (!this.matchActive || !this.player || !this.player.alive) return;

      if (this.activeLootSource) {
        const dm = /^Digit([1-9])$/.exec(code);
        if (dm) { this.takeLootByKey(parseInt(dm[1], 10)); return; }
        if (code === 'Escape') { this.closeLootPanel(false); return; }
      }

      if (code === 'Space') {
        if (this.player.inDropship) this.launchFromDropship();
        else if (this.player.skydiving) this.triggerSkydiveEmote();
        else if (this.player.ziplining) this.detachFromZipline(true);
        else this.triggerJump();
      } else if (code === 'KeyE') {
        if (this.player.inDropship) this.launchFromDropship();
        else this.handleContextInteract();
      } else if (code === 'KeyF') {
        this.triggerApexPing();
      } else if (code === 'KeyT') {
        if (!e.repeat) this.radialKeyDown(code);
      } else if (code === 'KeyY') {
        this.dropHoloSpray();
      } else if (code === 'KeyP') {
        this.toggleThirdPersonCamera();
      } else if (code === 'Digit7') {
        this.selectLegendPerk(0);
      } else if (code === 'Digit8') {
        this.selectLegendPerk(1);
      } else if (code === 'KeyV') {
        this.triggerQuickMelee();
      } else if (code === 'KeyN') {
        this.triggerWeaponInspect();
      } else if (code === 'KeyB') {
        this.toggleFireMode();
      } else if (code === 'KeyI' || code === 'Tab') {
        e.preventDefault();
        this.toggleInventoryModal();
      } else if (code === 'KeyC' || code === 'ControlLeft') {
        this.triggerSlideOrCrouch();
      } else if (code === 'KeyR') {
        this.startReload();
      } else if (code === 'Digit1') {
        if (this.player.unarmed) { this.showBanner('MELEE ONLY • LOOT A WEAPON ON THE MAP FIRST!', '#fbbf24'); return; }
        this.player.holstered = false;
        this.selectWeaponSlot(0);
      } else if (code === 'Digit2') {
        if (this.player.unarmed) { this.showBanner('MELEE ONLY • LOOT A WEAPON ON THE MAP FIRST!', '#fbbf24'); return; }
        this.player.holstered = false;
        this.selectWeaponSlot(1);
      } else if (code === 'Digit3') {
        this.toggleHolsterWeapon();
      } else if (code === 'KeyQ') {
        this.useTacticalAbility();
      } else if (code === 'KeyZ') {
        this.useUltimateAbility();
      } else if (code === 'KeyG') {
        this.throwEquippedGrenade();
      } else if (code === 'KeyX') {
        if (!e.repeat) this.radialKeyDown(code);
      } else if (code === 'KeyH') {
        this.startHealing();
      } else if (code === 'Digit4') {
        if (!e.repeat) this.radialKeyDown(code);
      } else if (code === 'KeyM') {
        e.preventDefault();
        if (!e.repeat) this.setFullMapVisible(true);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      // HUD v4: map peek and radial wheels are hold-to-show
      if (e.code === 'KeyM') this.setFullMapVisible(false);
      if (e.code === 'Digit4' || e.code === 'KeyX' || e.code === 'KeyT') this.radialKeyUp(e.code);
    });

    this.initMobileTouchControls();
  }

  initMobileTouchControls() {
    const joyZone = document.getElementById('touch-joystick-zone');
    const joyBase = document.getElementById('joystick-base');
    const joyKnob = document.getElementById('joystick-knob');
    const lookZone = document.getElementById('touch-look-zone');

    if (joyZone) {
      const sprintLockEl = document.getElementById('joystick-sprint-lock');
      joyZone.addEventListener('touchstart', (e) => {
        e.preventDefault();
        window.SFX.init();
        const t = e.changedTouches[0];
        this.touchMove.active = true;
        this.touchMove.id = t.identifier;
        this.autoSprintLocked = false;
        if (sprintLockEl) sprintLockEl.classList.add('hidden');

        // BATCH 5: Floating Dynamic Joystick teleports right under left thumb!
        const zoneRect = joyZone.getBoundingClientRect();
        const localX = Math.max(54, Math.min(zoneRect.width - 54, t.clientX - zoneRect.left));
        const localY = Math.max(54, Math.min(zoneRect.height - 54, t.clientY - zoneRect.top));
        if (joyBase) {
          joyBase.style.left = `${localX}px`;
          joyBase.style.top = `${localY}px`;
          joyBase.style.bottom = 'auto';
          joyBase.style.transform = 'translate(-50%, -50%)';
        }
        this.touchMove.startX = zoneRect.left + localX;
        this.touchMove.startY = zoneRect.top + localY;
        this.updateJoystick(t.clientX, t.clientY, joyKnob);
      }, { passive: false });

      joyZone.addEventListener('touchmove', (e) => {
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (t.identifier === this.touchMove.id) {
            this.updateJoystick(t.clientX, t.clientY, joyKnob);
            if (this.touchMove.dy < -0.92 && Math.abs(this.touchMove.dx) < 0.38) {
              this.autoSprintLocked = true;
              if (sprintLockEl) sprintLockEl.classList.remove('hidden');
            } else if (this.touchMove.dy > -0.45) {
              this.autoSprintLocked = false;
              if (sprintLockEl) sprintLockEl.classList.add('hidden');
            }
          }
        }
      }, { passive: false });

      const endJoy = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this.touchMove.id) {
            this.touchMove.active = false;
            this.touchMove.dx = 0;
            this.touchMove.dy = 0;
            if (joyKnob) joyKnob.style.transform = `translate(-50%, -50%)`;
          }
        }
      };
      joyZone.addEventListener('touchend', endJoy);
      joyZone.addEventListener('touchcancel', endJoy);
    }

    if (lookZone) {
      lookZone.addEventListener('touchstart', (e) => {
        e.preventDefault();
        window.SFX.init();
        const t = e.changedTouches[0];
        this.touchLook.active = true;
        this.touchLook.id = t.identifier;
        this.touchLook.lastX = t.clientX;
        this.touchLook.lastY = t.clientY;
      }, { passive: false });

      lookZone.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!this.player) return;
        for (const t of e.changedTouches) {
          if (t.identifier === this.touchLook.id) {
            const dx = t.clientX - this.touchLook.lastX;
            const dy = t.clientY - this.touchLook.lastY;
            this.touchLook.lastX = t.clientX;
            this.touchLook.lastY = t.clientY;

            const onTargetSlow = (this.mobileAimAssist && this.isCrosshairOnEnemy()) ? 0.62 : 1.0;
            const sens = 0.0044 * this.lookSensitivity * (this.player.isADS ? 0.6 : 1.0) * onTargetSlow;
            this.player.yaw -= dx * sens;
            this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch - dy * sens));
          }
        }
      }, { passive: false });

      const endLook = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this.touchLook.id) {
            this.touchLook.active = false;
          }
        }
      };
      lookZone.addEventListener('touchend', endLook);
      lookZone.addEventListener('touchcancel', endLook);
    }

    const bindHoldBtn = (id, onDown, onUp, onLongPress = null) => {
      const el = document.getElementById(id);
      if (!el) return;
      let lpTimer = null;
      let lpFired = false;
      let btnTouchId = null;
      let lastX = 0, lastY = 0;
      const triggerRipple = () => {
        el.classList.add('ripple-active');
        setTimeout(() => el.classList.remove('ripple-active'), 180);
      };
      el.addEventListener('touchstart', (e) => {
        e.preventDefault();
        window.SFX.init();
        triggerRipple();
        const t = e.changedTouches[0];
        btnTouchId = t.identifier;
        lastX = t.clientX;
        lastY = t.clientY;
        lpFired = false;
        if (onLongPress) {
          lpTimer = setTimeout(() => {
            lpFired = true;
            this.vibrate(22);
            onLongPress();
          }, 360);
        } else {
          onDown();
        }
      }, { passive: false });
      // P1-1 FIXED: Allow dragging right thumb on ADS/JUMP/SLIDE/SKILL/ULT to smoothly rotate camera!
      el.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!this.player) return;
        for (const t of e.changedTouches) {
          if (t.identifier === btnTouchId) {
            const dx = t.clientX - lastX;
            const dy = t.clientY - lastY;
            lastX = t.clientX;
            lastY = t.clientY;
            if (Math.abs(dx) + Math.abs(dy) > 3 && lpTimer) {
              clearTimeout(lpTimer);
              lpTimer = null;
            }
            const onTargetSlow = (this.mobileAimAssist && this.isCrosshairOnEnemy()) ? 0.62 : 1.0;
            const sens = 0.0042 * this.lookSensitivity * (this.player.isADS ? 0.6 : 1.0) * onTargetSlow;
            this.player.yaw -= dx * sens;
            this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch - dy * sens));
          }
        }
      }, { passive: false });
      el.addEventListener('touchend', (e) => {
        e.preventDefault();
        btnTouchId = null;
        if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
        if (onLongPress && !lpFired) onDown();
        if (onUp) onUp();
      }, { passive: false });
      el.addEventListener('mousedown', (e) => { e.preventDefault(); triggerRipple(); onDown(); });
      el.addEventListener('mouseup', (e) => { e.preventDefault(); if (onUp) onUp(); });
    };

    ['btn-touch-fire', 'btn-touch-fire-left'].forEach(btnId => {
      const fireEl = document.getElementById(btnId);
      if (!fireEl) return;
      let fireTouchId = null;
      let lastX = 0, lastY = 0;

      fireEl.addEventListener('touchstart', (e) => {
        e.preventDefault();
        window.SFX.init();
        const t = e.changedTouches[0];
        fireTouchId = t.identifier;
        lastX = t.clientX;
        lastY = t.clientY;
        this.touchFiring = true;
        if (this.player && this.player.inDropship) this.launchFromDropship();
      }, { passive: false });

      fireEl.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!this.player) return;
        for (const t of e.changedTouches) {
          if (t.identifier === fireTouchId) {
            const dx = t.clientX - lastX;
            const dy = t.clientY - lastY;
            lastX = t.clientX;
            lastY = t.clientY;
            const sens = 0.004 * this.lookSensitivity * (this.player.isADS ? 0.6 : 1.0);
            this.player.yaw -= dx * sens;
            this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch - dy * sens));
          }
        }
      }, { passive: false });

      const stopFire = (e) => {
        e.preventDefault();
        this.touchFiring = false;
        fireTouchId = null;
      };
      fireEl.addEventListener('touchend', stopFire, { passive: false });
      fireEl.addEventListener('touchcancel', stopFire, { passive: false });
    });

    bindHoldBtn('btn-touch-ads', () => {
      if (this.player) this.player.isADS = !this.player.isADS;
    });

    bindHoldBtn('btn-touch-jump', () => {
      if (!this.player) return;
      this.keys['Space'] = true;
      if (this.player.inDropship) this.launchFromDropship();
      else if (this.player.ziplining) this.detachFromZipline(true);
      else this.triggerJump();
    }, () => {
      this.keys['Space'] = false;
    });

    bindHoldBtn('btn-touch-slide', () => this.triggerSlideOrCrouch());
    bindHoldBtn('btn-touch-reload', () => this.startReload());
    bindHoldBtn('btn-touch-tactical', () => this.useTacticalAbility());
    bindHoldBtn('btn-touch-ult', () => this.useUltimateAbility());
    bindHoldBtn('btn-touch-melee', () => this.triggerQuickMelee());
    bindHoldBtn('btn-touch-inspect', () => this.triggerWeaponInspect());
    bindHoldBtn('btn-touch-holster', () => this.toggleHolsterWeapon());
    bindHoldBtn('btn-touch-emote', () => this.dropHoloSpray());
    bindHoldBtn('btn-touch-bag', () => this.toggleInventoryModal());
    bindHoldBtn('btn-touch-loot', () => this.handleContextInteract());
    bindHoldBtn('btn-dropship-launch', () => this.launchFromDropship());
    // HUD v4: SVG glyphs + hold-drag radial wheels for heal / ordnance / ping, hold-to-peek map
    this.initHudV4();

    const wSlot1 = document.getElementById('hud-weapon-slot-0');
    const wSlot2 = document.getElementById('hud-weapon-slot-1');
    if (wSlot1) wSlot1.addEventListener('click', () => this.selectWeaponSlot(0));
    if (wSlot2) wSlot2.addEventListener('click', () => this.selectWeaponSlot(1));
    if (wSlot1) wSlot1.addEventListener('touchstart', (e) => { e.preventDefault(); this.selectWeaponSlot(0); });
    if (wSlot2) wSlot2.addEventListener('touchstart', (e) => { e.preventDefault(); this.selectWeaponSlot(1); });

    const hudTac = document.getElementById('hud-tactical-box');
    const hudUlt = document.getElementById('hud-ult-box');
    const hudHeal = document.getElementById('hud-heal-box');
    const hudBomb = document.getElementById('hud-bomb-box');
    const hudBag = document.getElementById('hud-bag-box');
    if (hudTac) hudTac.addEventListener('click', () => this.useTacticalAbility());
    if (hudUlt) hudUlt.addEventListener('click', () => this.useUltimateAbility());
    // HUD v4: click = use best heal / cycle ordnance (hold 4 or X for the wheel at the crosshair)
    if (hudHeal) hudHeal.addEventListener('click', () => this.startHealing());
    if (hudBomb) hudBomb.addEventListener('click', () => this.cycleGrenadeType());
    if (hudBag) hudBag.addEventListener('click', () => this.toggleInventoryModal());

    // minimap press-and-hold → full map peek is bound in initHudV4()

    const btnReplay = document.getElementById('btn-play-again');
    const btnLobby = document.getElementById('btn-back-lobby');
    const btnSpec = document.getElementById('btn-spectate-match');
    const btnSpecNext = document.getElementById('btn-spectate-next');
    const btnSpecExit = document.getElementById('btn-spectate-exit');

    if (btnReplay) btnReplay.addEventListener('click', () => this.startBattleRoyaleMatch(false, this.isFiringRange));
    if (btnLobby) btnLobby.addEventListener('click', () => this.returnToLobby());
    if (btnSpec) btnSpec.addEventListener('click', () => this.enterSpectatorMode());
    if (btnSpecNext) btnSpecNext.addEventListener('click', () => { this.spectateIndex++; });
    if (btnSpecExit) btnSpecExit.addEventListener('click', () => this.returnToLobby());
  }

  // =========================================================================
  // HUD v4 — crisp SVG glyphs, hold-drag radial wheels, hold-to-peek map,
  // weapon silhouettes. Everything here is non-blocking: wheels and the map
  // are pointer-events:none overlays and track touches by identifier so the
  // joystick and fire thumb keep working underneath.
  // =========================================================================
  hudIcon(name) {
    if (!this._hudIconCache) this._hudIconCache = {};
    if (this._hudIconCache[name]) return this._hudIconCache[name];
    const S = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    // gear outline is generated (8 rounded teeth) so it stays crisp at any size
    const gear = (() => {
      const pts = [];
      for (let i = 0; i < 16; i++) {
        const a0 = (i / 16) * Math.PI * 2 - Math.PI / 16 * 0.55;
        const a1 = (i / 16) * Math.PI * 2 + Math.PI / 16 * 0.55;
        const r = i % 2 === 0 ? 9.6 : 7.2;
        pts.push([12 + Math.cos(a0) * r, 12 + Math.sin(a0) * r], [12 + Math.cos(a1) * r, 12 + Math.sin(a1) * r]);
      }
      return 'M' + pts.map(p => p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join('L') + 'Z';
    })();
    const P = {
      fire: `<circle cx="12" cy="12" r="6.5" ${S}/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5" ${S}/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>`,
      ads: `<circle cx="12" cy="12" r="8.5" ${S}/><circle cx="12" cy="12" r="3" ${S}/><path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4" ${S} stroke-width="1.6"/>`,
      jump: `<path d="M6 13l6-6 6 6M6 19l6-6 6 6" ${S}/>`,
      slide: `<path d="M4 18h16" ${S}/><path d="M5 8l5 2.5 3-3 6 7" ${S}/><circle cx="15.5" cy="5" r="1.8" fill="currentColor"/>`,
      reload: `<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" ${S}/><path d="M20 4.5v4.2h-4.2" ${S}/>`,
      tactical: `<path d="M13.5 2.5L5 13.5h6l-1 8 9-11.5h-6z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>`,
      ult: `<path d="M3.5 8.5l4.5 4 4-7 4 7 4.5-4-1.8 10H5.3z" ${S}/><path d="M6 21h12" ${S}/>`,
      heal: `<path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z" ${S}/>`,
      grenade: `<circle cx="11" cy="14.5" r="6.2" ${S}/><path d="M9 8.5V6h4v2.5M13 6l3-2.5 3 1.5" ${S}/>`,
      melee: `<path d="M21 3l-1.2 5.2-8.6 8.6-4-4 8.6-8.6z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/><path d="M5.5 11.5l7 7M8.6 15.4L4 20" ${S} stroke-width="2.2"/>`,
      ping: `<path d="M12 21s-6.2-6-6.2-11a6.2 6.2 0 0 1 12.4 0c0 5-6.2 11-6.2 11z" ${S}/><circle cx="12" cy="10" r="2.2" fill="currentColor"/>`,
      bag: `<path d="M6 9a6 6 0 0 1 12 0v10.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19.5z" ${S}/><path d="M9.5 4.5V3h5v1.5M9 14h6v4H9z" ${S}/>`,
      swap: `<path d="M5 8h13M14.5 4.5L18 8l-3.5 3.5M19 16H6M9.5 12.5L6 16l3.5 3.5" ${S}/>`,
      camera: `<rect x="3" y="7" width="12" height="10" rx="2" ${S}/><path d="M15 10.5l6-3v9l-6-3z" ${S}/>`,
      more: `<circle cx="5.5" cy="12" r="1.9" fill="currentColor"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/><circle cx="18.5" cy="12" r="1.9" fill="currentColor"/>`,
      gear: `<path d="${gear}" ${S} stroke-width="1.7"/><circle cx="12" cy="12" r="3" ${S} stroke-width="1.7"/>`,
      holster: `<path d="M4 12h13M12 6l6 6-6 6" ${S}/>`,
      holo: `<path d="M12 3l2 6.5L20.5 12 14 14.5 12 21l-2-6.5L3.5 12 10 9.5z" ${S}/>`,
      inspect: `<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" ${S}/><circle cx="12" cy="12" r="2.6" ${S}/>`,
      close: `<path d="M6 6l12 12M18 6L6 18" ${S}/>`,
      enemy: `<path d="M12 3.5l9 16H3z" ${S}/><path d="M12 10v4.5" ${S}/><circle cx="12" cy="17.3" r="1.1" fill="currentColor"/>`,
      go: `<path d="M12 21s-6.2-6-6.2-11a6.2 6.2 0 0 1 12.4 0c0 5-6.2 11-6.2 11z" ${S}/><circle cx="12" cy="10" r="2.2" fill="currentColor"/>`,
      defend: `<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.4-7.5 9.5-4.3-1.1-7.5-4.9-7.5-9.5V6z" ${S}/>`,
      loot: `<path d="M3.5 8L12 4l8.5 4v8.5L12 20.5 3.5 16.5z" ${S}/><path d="M3.5 8L12 12l8.5-4M12 12v8.5" ${S}/>`,
      flash: `<circle cx="12" cy="12" r="4" ${S}/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" ${S}/>`,
      arc: `<circle cx="12" cy="12" r="7.5" ${S} stroke-dasharray="3 2.6"/><path d="M13 6.5L9.5 12.5h3.5l-1.5 5" ${S}/>`
    };
    const svg = `<svg class="hv4-ico" viewBox="0 0 24 24" aria-hidden="true">${P[name] || P.more}</svg>`;
    this._hudIconCache[name] = svg;
    return svg;
  }

  // Small filled side-view silhouette per weapon (viewBox 64x22). Falls back by category text.
  weaponSilhouette(wData) {
    if (!wData) return '';
    const S = {
      ar: 'M2 8h9l1-1.5h27V8h4V7h17v2.6H44v1.4h-4.2V13H33l2.2 7h-5.2L28 13h-5.4l-1.8 6.5h-4.6L18 13h-6l-1.8 3.5H2z M22 4.2h8v2h-8z',
      ak: 'M1.5 9.5l10-2.2V7h28v1h5V7.2h15.5v2.4H44.5V11H40v2h-6.5c1.4 2.4 2.5 5 3 7.6l-4.8.9c-.6-2.9-1.6-5.6-3.2-8.5h-5.2l-1.8 6.4h-4.6L19.2 13h-7.4L2 15.5z M16 4.8h4v2h-4z',
      smg: 'M3 12.5C3 8 6 5.5 11 5.5h28l5 2.6h12v2.6H45.5l-4 3.3H31l-1.4 6.5h-5.2L25 14H15.5l-3 3H5.5C4 17 3 15.4 3 12.5z M20 3.2h11v2.3H20z',
      vector: 'M3 7h10V5.5h28V7h6v2.5h13V12H47v1.5h-7l-3.5 7.5h-5.5l3-7.5h-5.2l-2.3 6h-4.8L24 13.5H13v-2H3z',
      uzi: 'M8 6h34v2.5h10V11H42v2.5H31l-1.2 8h-6L25 13.5h-6l-1 3H8z M14 3.5h6V6h-6z',
      pistol: 'M10 6.5h32v2h3.5V11H33.5l-1.5 2h-6l-3.5 8h-7l3.2-8.5H10z M30 4.5h3v2h-3z',
      sniper: 'M1 10l11-2.6h24V7h27v2.2H36v2H31l-1.5 5h-4.5l1-5H18l-1.5 4H12L2 13.5z M18 3.6h14v2.6H18z',
      shotgun: 'M2 10.5l10-2.8h12V7h37v2.8H40v2H26.5l-2.5 6.5h-5l1.5-6.5H12L2 14z',
      lmg: 'M1.5 9l10-2h28V6h21v3H46v3h-6v2h-4l-1 6h-5l1-6h-5l-6 5h-6l2-5H11.5L1.5 15z M20 12h8l-1 5h-6z',
      launcher: 'M6 6.5h50l4 2v5l-4 2H6z M20 15.5h5l-1.5 5h-4z M30 3h8v3.5h-8z'
    };
    const id = String(wData.id || '').toLowerCase();
    const cat = String(wData.category || '').toLowerCase();
    let k = 'ar';
    if (id === 'ak47') k = 'ak';
    else if (id === 'kriss') k = 'vector';
    else if (id === 'uzi') k = 'uzi';
    else if (id === 'p90') k = 'smg';
    else if (id === 'magnum' || /pistol|handcannon|revolver/.test(cat)) k = 'pistol';
    else if (/sniper|marksman/.test(cat)) k = 'sniper';
    else if (/shotgun/.test(cat)) k = 'shotgun';
    else if (/lmg|light machine/.test(cat)) k = 'lmg';
    else if (/launcher|cannon/.test(cat)) k = 'launcher';
    else if (/smg|submachine/.test(cat)) k = 'smg';
    return `<svg class="hv4-sil" viewBox="0 0 64 22" aria-hidden="true"><path d="${S[k]}" fill="currentColor"/></svg>`;
  }

  initHudV4() {
    if (this._hudV4Ready) return;
    this._hudV4Ready = true;
    const setIco = (id, ico, label) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = this.hudIcon(ico) + (label ? `<span class="hv4-lbl">${label}</span>` : '');
      el.classList.add('hv4-btn');
    };
    setIco('btn-touch-fire', 'fire');
    setIco('btn-touch-fire-left', 'fire');
    setIco('btn-touch-ads', 'ads');
    setIco('btn-touch-jump', 'jump');
    setIco('btn-touch-slide', 'slide');
    setIco('btn-touch-reload', 'reload');
    setIco('btn-touch-tactical', 'tactical');
    setIco('btn-touch-ult', 'ult');
    setIco('btn-touch-heal', 'heal');
    setIco('btn-touch-grenade', 'grenade');
    setIco('btn-touch-melee', 'melee');
    setIco('btn-touch-ping', 'ping');
    setIco('btn-touch-bag', 'bag');
    setIco('btn-touch-holster', 'holster');
    setIco('btn-touch-emote', 'holo');
    setIco('btn-touch-inspect', 'inspect');
    // live badges (count / cooldown) on consumable + ability buttons
    [['btn-touch-heal', 'hv4-cnt-heal'], ['btn-touch-grenade', 'hv4-cnt-bomb'], ['btn-touch-tactical', 'hv4-cd-tac'], ['btn-touch-ult', 'hv4-cd-ult']].forEach(([bid, cid]) => {
      const b = document.getElementById(bid);
      if (b && !document.getElementById(cid)) b.insertAdjacentHTML('beforeend', `<b id="${cid}" class="hv4-badge"></b>`);
    });

    // Melee lives right next to FIRE now (moved out of the ⋯ tray).
    const melee = document.getElementById('btn-touch-melee');
    const controls = document.getElementById('mobile-touch-controls');
    if (melee && controls && melee.parentNode !== controls) {
      controls.insertBefore(melee, document.getElementById('mobile-tac-tray'));
      melee.classList.remove('tray-item');
    }

    // Top-right: compact glass icon buttons
    const cam = document.getElementById('btn-hud-cam-toggle');
    if (cam) cam.innerHTML = this.hudIcon('camera') + `<i class="hv4-cam-tag">${this.thirdPersonMode ? '3P' : '1P'}</i>`;
    const tray = document.getElementById('btn-hud-tac-tray');
    if (tray) tray.innerHTML = this.hudIcon('more');
    const gear = document.getElementById('btn-hud-quick-settings');
    if (gear) gear.innerHTML = this.hudIcon('gear');
    [cam, tray, gear].forEach(b => b && b.classList.add('hv4-top-btn'));

    // Weapon cards: add a silhouette slot + a tiny swap glyph
    [0, 1].forEach(i => {
      const card = document.getElementById(`hud-weapon-slot-${i}`);
      if (card && !document.getElementById(`hud-wep-sil-${i}`)) {
        card.insertAdjacentHTML('afterbegin', `<div id="hud-wep-sil-${i}" class="hv4-wep-sil"></div>`);
      }
    });
    const right = document.querySelector('.hud-bottom-right');
    if (right && !right.querySelector('.hv4-swap-tag')) right.insertAdjacentHTML('beforeend', `<span class="hv4-swap-tag">${this.hudIcon('swap')}</span>`);

    // Full map canvas: higher backing resolution for the big peek overlay
    const fm = document.getElementById('fullmap-canvas');
    if (fm && fm.width < 560) { fm.width = 560; fm.height = 560; }
    const fmModal = document.getElementById('fullmap-modal');
    if (fmModal) { fmModal.removeAttribute('onclick'); fmModal.classList.add('hv4-map-peek'); }

    // Inventory: no full-screen backdrop; clicking empty space is ignored by CSS (pointer-events none)
    const inv = document.getElementById('inventory-modal');
    if (inv) inv.classList.add('hv4-side-panel');

    // Radial root (purely visual, never takes pointer events)
    if (!document.getElementById('hv4-radial')) {
      const r = document.createElement('div');
      r.id = 'hv4-radial';
      r.className = 'hidden';
      document.body.appendChild(r);
    }

    // Hold-drag-release wheels on touch buttons
    this.bindRadialHoldBtn('btn-touch-heal', 'heal', () => this.startHealing());
    this.bindRadialHoldBtn('btn-touch-grenade', 'ordnance', () => this.throwEquippedGrenade());
    this.bindRadialHoldBtn('btn-touch-ping', 'ping', () => this.triggerApexPing());

    // Hold the minimap to peek the full island map (touch: by identifier; mouse: press & hold)
    const mm = document.getElementById('minimap-container');
    if (mm) {
      let mapTouchId = null;
      mm.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (mapTouchId !== null) return;
        mapTouchId = e.changedTouches[0].identifier;
        this.setFullMapVisible(true);
      }, { passive: false });
      const endMap = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === mapTouchId) {
            mapTouchId = null;
            this.setFullMapVisible(false);
          }
        }
      };
      mm.addEventListener('touchend', endMap);
      mm.addEventListener('touchcancel', endMap);
      mm.addEventListener('mousedown', (e) => {
        if (this.forceMobileUI) return;
        e.preventDefault();
        this.setFullMapVisible(true);
        const up = () => { this.setFullMapVisible(false); window.removeEventListener('mouseup', up); };
        window.addEventListener('mouseup', up);
      });
    }
  }

  setFullMapVisible(show) {
    const modal = document.getElementById('fullmap-modal');
    if (!modal) return;
    modal.classList.toggle('hidden', !show);
    this.fullMapPeek = show;
    if (show) this.drawMinimap();
  }

  healHelps(id) {
    const p = this.player;
    const h = window.GODWARS_DATA.HEAL_ITEMS[id];
    if (!p || !h) return false;
    return (h.shieldRestore > 0 && p.shield < p.maxShield - 0.5) || (h.hpRestore > 0 && p.hp < p.maxHp - 0.5);
  }

  radialItems(kind) {
    const D = window.GODWARS_DATA;
    const p = this.player;
    if (kind === 'heal') {
      const order = ['shield_battery', 'shield_cell', 'syringe', 'medkit', 'phoenix_kit'];
      const ico = { shield_cell: 'shield_cell', shield_battery: 'shield_battery', syringe: 'syringe', medkit: 'medkit', phoenix_kit: 'phoenix_kit' };
      const lbl = { shield_cell: 'CELL', shield_battery: 'BATTERY', syringe: 'SYRINGE', medkit: 'MEDKIT', phoenix_kit: 'NECTAR' };
      return order.filter(k => D.HEAL_ITEMS[k]).map(k => ({
        id: k, label: lbl[k], color: D.HEAL_ITEMS[k].color, svg: this.lootIcon(ico[k]),
        count: p ? (p.heals[k] || 0) : 0, sub: D.HEAL_ITEMS[k].shieldRestore > 0 && D.HEAL_ITEMS[k].hpRestore > 0 ? 'BOTH' : D.HEAL_ITEMS[k].shieldRestore > 0 ? 'SHIELD' : 'HP',
        dim: !p || (p.heals[k] || 0) <= 0 || !this.healHelps(k)
      }));
    }
    if (kind === 'ordnance') {
      const ico = { solar_bomb: 'grenade', apollo_flash: 'flash', yggdrasil_arc: 'arc' };
      return Object.values(D.GRENADES).map(g => ({
        id: g.id, label: g.shortName.split(' ').pop(), color: g.color, svg: this.hudIcon(ico[g.id] || 'grenade'),
        count: p ? (p.grenadeCounts[g.id] || 0) : 0, dim: !p || (p.grenadeCounts[g.id] || 0) <= 0,
        active: g.id === this.selectedGrenadeId
      }));
    }
    // ping
    return ['enemy', 'go', 'defend', 'loot'].filter(k => D.PING_TYPES[k]).map(k => ({
      id: k, label: { enemy: 'ENEMY', go: 'GO', defend: 'DEFEND', loot: 'LOOT' }[k], color: D.PING_TYPES[k].color, svg: this.hudIcon(k)
    }));
  }

  openRadial(kind, cx, cy, mode) {
    const root = document.getElementById('hv4-radial');
    if (!root || !this.player) return;
    const items = this.radialItems(kind);
    const mobile = this.forceMobileUI;
    const R = mobile ? 62 : 92;
    const pad = R + 30;
    const vw = window.innerWidth, vh = window.innerHeight;
    const x = Math.max(pad, Math.min(vw - pad, cx));
    const y = Math.max(pad, Math.min(vh - pad, cy));
    root.style.left = `${x}px`;
    root.style.top = `${y}px`;
    root.style.setProperty('--hv4-r', `${R}px`);
    root.className = `hv4-radial ${mobile ? 'mob' : 'desk'}`;
    const n = items.length;
    root.innerHTML = `<div class="hv4-ring"></div>` + items.map((it, i) => {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      const ix = Math.cos(a) * R, iy = Math.sin(a) * R;
      return `<div class="hv4-ri ${it.dim ? 'dim' : ''} ${it.active ? 'cur' : ''}" data-i="${i}" style="--c:${it.color};transform:translate(calc(-50% + ${ix.toFixed(1)}px), calc(-50% + ${iy.toFixed(1)}px))">
        <span class="hv4-ri-ico">${it.svg}</span>${it.count !== undefined ? `<b>${it.count}</b>` : ''}</div>`;
    }).join('') + `<div class="hv4-rc"><span id="hv4-rc-lbl">${kind === 'heal' ? 'HEAL' : kind === 'ping' ? 'PING' : 'ORDNANCE'}</span><small id="hv4-rc-sub">${mobile ? 'drag · release' : 'move · release'}</small></div>`;
    this.radial = { kind, items, sel: -1, mode, vx: 0, vy: 0 };
  }

  updateRadialVector(dx, dy) {
    const r = this.radial;
    if (!r) return;
    const dead = r.mode === 'mouse' ? 30 : 20;
    let sel = -1;
    if (Math.hypot(dx, dy) > dead) {
      const n = r.items.length;
      let a = Math.atan2(dy, dx) + Math.PI / 2; // 0 = up
      a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      sel = Math.round(a / (Math.PI * 2 / n)) % n;
    }
    if (sel === r.sel) return;
    r.sel = sel;
    const root = document.getElementById('hv4-radial');
    if (!root) return;
    root.querySelectorAll('.hv4-ri').forEach(el => el.classList.toggle('sel', Number(el.dataset.i) === sel));
    const lbl = document.getElementById('hv4-rc-lbl');
    const sub = document.getElementById('hv4-rc-sub');
    if (sel >= 0) {
      const it = r.items[sel];
      if (lbl) { lbl.textContent = it.label; lbl.style.color = it.color; }
      if (sub) sub.textContent = it.sub || (it.count !== undefined ? `x${it.count}` : 'release');
      this.vibrate(8);
    } else {
      if (lbl) { lbl.textContent = r.kind === 'heal' ? 'HEAL' : r.kind === 'ping' ? 'PING' : 'ORDNANCE'; lbl.style.color = ''; }
      if (sub) sub.textContent = 'cancel';
    }
  }

  closeRadial(commit) {
    const r = this.radial;
    this.radial = null;
    const root = document.getElementById('hv4-radial');
    if (root) { root.className = 'hidden'; root.innerHTML = ''; }
    if (!r || !commit || r.sel < 0) return;
    const it = r.items[r.sel];
    const D = window.GODWARS_DATA;
    if (r.kind === 'heal') {
      if ((this.player.heals[it.id] || 0) <= 0) { this.showBanner(`NO ${it.label} LEFT`, '#f43f5e'); return; }
      if (!this.healHelps(it.id)) {
        const h = D.HEAL_ITEMS[it.id];
        this.showBanner(h.hpRestore > 0 && h.shieldRestore <= 0 ? 'HEALTH FULL' : h.shieldRestore > 0 && h.hpRestore <= 0 ? 'SHIELD FULL' : 'ALREADY FULL', '#94a3b8');
        return;
      }
      this.selectedHealId = it.id;
      this.startHealing(it.id);
    } else if (r.kind === 'ordnance') {
      this.selectedGrenadeId = it.id;
      window.SFX.playReload();
      if (this.forceMobileUI && (this.player.grenadeCounts[it.id] || 0) > 0) this.throwEquippedGrenade();
      else this.showBanner(`EQUIPPED: ${D.GRENADES[it.id].shortName}`, it.color);
    } else {
      this.triggerApexPing(it.id);
    }
  }

  // Touch: tap = default action; hold (or drag) = wheel around the button; release on an item uses it.
  bindRadialHoldBtn(id, kind, onTap) {
    const el = document.getElementById(id);
    if (!el) return;
    let tid = null, sx = 0, sy = 0, timer = null, opened = false;
    const open = () => {
      if (opened || tid === null) return;
      opened = true;
      clearTimeout(timer); timer = null;
      const rc = el.getBoundingClientRect();
      this.openRadial(kind, rc.left + rc.width / 2, rc.top + rc.height / 2, 'touch');
      this.vibrate(16);
    };
    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      window.SFX.init();
      if (tid !== null) return;
      const t = e.changedTouches[0];
      tid = t.identifier; sx = t.clientX; sy = t.clientY; opened = false;
      el.classList.add('hv4-down');
      timer = setTimeout(open, 230);
    }, { passive: false });
    el.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier !== tid) continue;
        const dx = t.clientX - sx, dy = t.clientY - sy;
        if (!opened && Math.hypot(dx, dy) > 16) open();
        if (opened) this.updateRadialVector(dx, dy);
      }
    }, { passive: false });
    const end = (e, cancel) => {
      let mine = false;
      for (const t of e.changedTouches) if (t.identifier === tid) mine = true;
      if (!mine) return;
      e.preventDefault();
      clearTimeout(timer); timer = null;
      tid = null;
      el.classList.remove('hv4-down');
      if (opened) this.closeRadial(!cancel);
      else if (!cancel) onTap();
      opened = false;
    };
    el.addEventListener('touchend', (e) => end(e, false), { passive: false });
    el.addEventListener('touchcancel', (e) => end(e, true), { passive: false });
    el.addEventListener('mousedown', (e) => { e.preventDefault(); onTap(); });
  }

  // Desktop: hold 4 / X / T to show the wheel at the crosshair, steer with the mouse, release to pick.
  radialKeyDown(code) {
    const kind = code === 'Digit4' ? 'heal' : code === 'KeyX' ? 'ordnance' : 'ping';
    if (this._radialKey) return;
    this._radialKey = { code, kind, timer: setTimeout(() => {
      if (!this._radialKey || this._radialKey.code !== code) return;
      this._radialKey.opened = true;
      this.openRadial(kind, window.innerWidth / 2, window.innerHeight / 2, 'mouse');
    }, 180) };
  }

  radialKeyUp(code) {
    const k = this._radialKey;
    if (!k || k.code !== code) return;
    clearTimeout(k.timer);
    this._radialKey = null;
    if (k.opened) { this.closeRadial(true); return; }
    if (k.kind === 'heal') this.cycleHealType();
    else if (k.kind === 'ordnance') this.cycleGrenadeType();
    else this.triggerApexPing();
  }

  // 10 Hz: icon badges, weapon silhouettes, live bag refresh
  updateHudV4Badges() {
    const p = this.player;
    if (!p) return;
    const setB = (id, txt, cls) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.textContent !== txt) el.textContent = txt;
      if (cls !== undefined) el.className = `hv4-badge ${cls}`;
    };
    const healId = this.bestHealItem() || this.selectedHealId;
    const healCnt = Object.values(p.heals).reduce((a, b) => a + (b || 0), 0);
    setB('hv4-cnt-heal', p.healTimer > 0 ? `${p.healTimer.toFixed(1)}` : `${healCnt}`, healCnt <= 0 ? 'empty' : '');
    const hb = document.getElementById('btn-touch-heal');
    if (hb) hb.style.setProperty('--hv4-accent', (window.GODWARS_DATA.HEAL_ITEMS[healId] || {}).color || '#34d399');
    setB('hv4-cnt-bomb', `${p.grenadeCounts[this.selectedGrenadeId] || 0}`, (p.grenadeCounts[this.selectedGrenadeId] || 0) <= 0 ? 'empty' : '');
    setB('hv4-cd-tac', p.tacticalCooldown > 0 ? `${Math.ceil(p.tacticalCooldown)}` : '', p.tacticalCooldown > 0 ? 'cd' : 'hidden');
    setB('hv4-cd-ult', p.ultCharge >= 100 ? '' : `${Math.floor(p.ultCharge)}%`, p.ultCharge >= 100 ? 'hidden' : 'cd');
    const tb = document.getElementById('btn-touch-tactical');
    if (tb) tb.classList.toggle('hv4-cooling', p.tacticalCooldown > 0);
    const ub = document.getElementById('btn-touch-ult');
    if (ub) ub.classList.toggle('hv4-ready', p.ultCharge >= 100);

    p.weapons.forEach((w, i) => {
      const sil = document.getElementById(`hud-wep-sil-${i}`);
      if (!sil || !w || !w.data) return;
      if (p.unarmed) {
        if (sil.dataset.k !== 'unarmed') {
          sil.dataset.k = 'unarmed';
          sil.innerHTML = '';
        }
        return;
      }
      const key = `${w.data.id}${w.isMythicGold ? 'g' : ''}`;
      if (sil.dataset.k !== key) {
        sil.dataset.k = key;
        sil.innerHTML = this.weaponSilhouette(w.data);
      }
    });

    const inv = document.getElementById('inventory-modal');
    if (inv && !inv.classList.contains('hidden')) {
      const sig = JSON.stringify([p.heals, p.grenadeCounts, p.weapons.map(w => [w.data.id, w.mag, w.reserve, w.attachments]), p.activeSlot, this.selectedGrenadeId]);
      if (sig !== this._invSig) this.renderInventoryModal();
    }
  }

  updateJoystick(clientX, clientY, knobEl) {
    const maxRadius = 52;
    let dx = clientX - this.touchMove.startX;
    let dy = clientY - this.touchMove.startY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    this.touchMove.dx = dx / maxRadius;
    this.touchMove.dy = dy / maxRadius;
    if (knobEl) {
      knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    }
  }

  // =========================================================================
  // APEX PING SYSTEM [F / MIDDLE-CLICK / T PING WHEEL / MOBILE PING]
  // =========================================================================
  togglePingWheel() {
    const modal = document.getElementById('ping-wheel-modal');
    if (!modal || !this.player) return;
    const opening = modal.classList.contains('hidden');
    if (opening) {
      if (document.exitPointerLock) document.exitPointerLock();
      modal.classList.remove('hidden');
    } else {
      modal.classList.add('hidden');
      if (!this.forceMobileUI) {
        const canvas = document.getElementById('game-canvas');
        window.gwSafePointerLock(canvas);
      }
    }
  }

  toggleOrdnanceWheel() {
    const modal = document.getElementById('ordnance-wheel-modal');
    if (!modal || !this.player) return;
    const opening = modal.classList.contains('hidden');
    if (opening) {
      if (document.exitPointerLock) document.exitPointerLock();
      modal.classList.remove('hidden');
    } else {
      modal.classList.add('hidden');
      if (!this.forceMobileUI) {
        const canvas = document.getElementById('game-canvas');
        window.gwSafePointerLock(canvas);
      }
    }
  }

  applyWeaponSkinToMesh(mesh) {
    if (!mesh || !window.GODWARS_DATA.WEAPON_SKINS) return;
    const skin = window.GODWARS_DATA.WEAPON_SKINS[this.selectedWeaponSkin];
    if (!skin || !skin.hex) return;
    mesh.traverse((child) => {
      if (child.isMesh && child.material && child.material.color) {
        child.material = child.material.clone();
        child.material.color.lerp(new THREE.Color(skin.hex), 0.55);
        if (child.material.emissive && skin.emissive) {
          child.material.emissive = new THREE.Color(skin.emissive);
          child.material.emissiveIntensity = Math.max(0.28, child.material.emissiveIntensity || 0);
        }
      }
    });
  }

  // BATCH 2: Apex Legend Upgrade Perk Offer & Selection
  offerLegendPerkUpgrade(evoLevel) {
    if (!this.player || !window.GODWARS_DATA.LEGEND_PERKS) return;
    const heroPerks = window.GODWARS_DATA.LEGEND_PERKS[this.player.heroId];
    if (!heroPerks || !heroPerks[evoLevel]) return;
    const choices = heroPerks[evoLevel];
    this.activePerkOffer = { evoLevel, choices };

    const bar = document.getElementById('hud-perk-upgrade-bar');
    const row = document.getElementById('perk-choices-row');
    if (!bar || !row) return;
    row.innerHTML = choices.map((pk, idx) => `
      <button class="perk-choice-btn" data-pk-idx="${idx}" title="${pk.desc}">
        ${this.forceMobileUI ? '' : `<kbd>${idx === 0 ? '7' : '8'}</kbd>`}
        <span class="pk-name">${pk.name}</span>
        <span class="pk-desc">${pk.desc}</span>
      </button>
    `).join('');
    row.querySelectorAll('.perk-choice-btn').forEach(btn => {
      btn.addEventListener('click', () => this.selectLegendPerk(parseInt(btn.dataset.pkIdx, 10)));
    });
    bar.classList.remove('hidden');
    window.SFX.playPerkUnlock();
  }

  selectLegendPerk(choiceIndex) {
    if (!this.activePerkOffer || !this.player) return;
    const pk = this.activePerkOffer.choices[choiceIndex];
    if (!pk) return;
    this.player.perks = Object.assign(this.player.perks || {}, pk.effect);
    this.activePerkOffer = null;
    const bar = document.getElementById('hud-perk-upgrade-bar');
    if (bar) bar.classList.add('hidden');
    window.SFX.playPerkUnlock();
    this.showBanner(`⚡ LEGEND PERK ACTIVATED: ${pk.name} (${pk.desc})`, '#38bdf8');
  }

  // BATCH 8: Drop 3D Floating Asgard God Holo-Spray + Hero Quip
  dropHoloSpray() {
    const p = this.player;
    if (!p || !p.alive || p.inDropship || p.skydiving) return;
    const hs = (window.GODWARS_DATA.HOLO_SPRAYS && window.GODWARS_DATA.HOLO_SPRAYS[p.heroId]) || {
      icon: '⚡', text: 'ASGARD CHAMPION', color: '#fbbf24', quip: '"Bow before the Gods!"'
    };
    const forward = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const spawnPos = p.position.clone().addScaledVector(forward, 2.4);
    const groundY = this.world.getGroundHeight(spawnPos.x, spawnPos.z, p.position.y);

    const group = new THREE.Group();
    const colorHex = new THREE.Color(hs.color).getHex();
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.95, 0.1, 16),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.72 })
    );
    group.add(disc);
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true })
    );
    crystal.position.y = 1.0;
    group.add(crystal);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.05, 8, 24),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.95;
    group.add(ring);

    group.position.set(spawnPos.x, groundY + 0.12, spawnPos.z);
    this.scene.add(group);
    this.combat.vfxList.push({ type: 'holospray', mesh: group, baseY: groundY + 0.12, age: 0, maxAge: 28.0 });

    window.SFX.playHoloSpray();
    if (window.SFX.playHeroLine) window.SFX.playHeroLine(p.heroId, 'holospray', { force: true });
    this.showBanner(`${hs.icon} HOLO-SPRAY: ${hs.text} — ${hs.quip}`, hs.color);
  }

  // BATCH 6: Mid-Air Skydive Emote Spin!
  triggerSkydiveEmote() {
    if (!this.player || !this.player.skydiving) return;
    this.player.skydiveEmoteTimer = 1.8;
    window.SFX.playHoloSpray();
    this.showBanner('🪽 SKYDIVE EMOTE ACTIVE!', '#fde047');
  }

  triggerApexPing(overrideType = null) {
    if (!this.player || !this.player.alive) return;
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const ray = new THREE.Ray(origin, dir);

    let bestDist = 240;
    let pingPos = origin.clone().addScaledVector(dir, 60);
    const ptCfg = window.GODWARS_DATA.PING_TYPES || {};
    let pingType = overrideType || 'go';
    let pingLabel = (ptCfg[pingType] && `${ptCfg[pingType].icon} ${ptCfg[pingType].label}`) || '📍 MOVING HERE';
    let pingColor = (ptCfg[pingType] && ptCfg[pingType].color) || '#38bdf8';

    if (dir.y < -0.01) {
      const t = -origin.y / dir.y;
      if (t > 0 && t < bestDist) {
        bestDist = t;
        pingPos = origin.clone().addScaledVector(dir, t);
      }
    }

    for (const c of this.world.colliders) {
      if (c.isDoor && !c.active) continue;
      const pt = new THREE.Vector3();
      if (ray.intersectBox(new THREE.Box3(new THREE.Vector3(c.minX, c.minY, c.minZ), new THREE.Vector3(c.maxX, c.maxY, c.maxZ)), pt)) {
        const d = origin.distanceTo(pt);
        if (d < bestDist) {
          bestDist = d;
          pingPos.copy(pt);
        }
      }
    }

    if (!overrideType) {
      for (const bin of this.world.supplyBins) {
        const bPos = new THREE.Vector3(bin.x, 0.8, bin.z);
        const pt = new THREE.Vector3();
        if (ray.intersectSphere(new THREE.Sphere(bPos, 2.2), pt)) {
          const d = origin.distanceTo(pt);
          if (d < bestDist + 2) {
            bestDist = d;
            pingPos.copy(bPos);
            pingType = 'loot';
            const wName = window.GODWARS_DATA.WEAPONS[bin.loot.weaponId].divineName;
            pingLabel = bin.isCarePackage ? `★ MYTHIC CARE PACKAGE HERE!` : `📦 SUPPLY BIN: ${wName}`;
            pingColor = '#fbbf24';
          }
        }
      }

      for (const bot of this.bots) {
        if (!bot.alive || bot.inDropship || bot.isAlly) continue;
        const bMin = new THREE.Vector3(bot.position.x - 0.8, bot.position.y, bot.position.z - 0.8);
        const bMax = new THREE.Vector3(bot.position.x + 0.8, bot.position.y + 2.3, bot.position.z + 0.8);
        const pt = new THREE.Vector3();
        if (ray.intersectBox(new THREE.Box3(bMin, bMax), pt)) {
          const d = origin.distanceTo(pt);
          if (d < bestDist + 3) {
            bestDist = d;
            pingPos.copy(bot.position).add(new THREE.Vector3(0, 1.4, 0));
            pingType = 'enemy';
            pingLabel = `⚠️ HOSTILE SPOTTED: ${bot.name} (${bot.heroId.toUpperCase()})`;
            pingColor = '#f43f5e';
          }
        }
      }
    }

    window.SFX.playPing(pingType);
    const pingVoiceKey = pingType === 'enemy' ? 'ping_enemy' : pingType === 'loot' ? 'ping_loot' : pingType === 'defend' ? 'ping_defend' : 'ping_go';
    if (window.SFX.playHeroLine) {
      window.SFX.playHeroLine(this.player.heroId, pingVoiceKey, { cooldownMs: 1200 });
    }
    this.activePing = {
      position: pingPos,
      type: pingType,
      label: pingLabel,
      color: pingColor,
      ttl: 7.5
    };

    // BATCH 1: Allied Squadmate Voice Callout Reply!
    const livingAlly = this.allies && this.allies.find(a => a.alive);
    if (livingAlly) {
      const calloutEl = document.getElementById('hud-ally-callout');
      const reply = (ptCfg[pingType] && ptCfg[pingType].allyReply) || 'Copy that, moving to your ping!';
      if (calloutEl) {
        calloutEl.textContent = `🎙️ ${livingAlly.name}: "${reply}"`;
        calloutEl.style.borderColor = pingColor;
        calloutEl.classList.remove('hidden');
        clearTimeout(this.allyCalloutTimeout);
        this.allyCalloutTimeout = setTimeout(() => calloutEl.classList.add('hidden'), 2800);
      }
      if (window.SFX.playHeroLine) {
        const allyHero = livingAlly.heroId;
        setTimeout(() => {
          if (this.matchActive && livingAlly.alive) {
            window.SFX.playHeroLine(allyHero, pingVoiceKey, { channel: 'ally', vol: 0.78, force: true });
          }
        }, 1250);
      }
    }
  }

  // =========================================================================
  // CONTEXT INTERACT [E] (REVIVE ALLY / SELF-REVIVE / FINISHER / ZIPLINE / DOOR / LOOT)
  // =========================================================================
  handleContextInteract() {
    const p = this.player;
    if (!p || !p.alive) return;

    // 1. Self-Revive if Player is Knocked Down with Gold/Red Evo Shield!
    if (p.knocked) {
      if (p.shieldTier >= 4 && !p.usedSelfRevive) {
        p.usedSelfRevive = true;
        this.combat.completeRevive(p, p);
        this.showBanner('ALLFATHER GUARDIAN ANGEL RESURRECTION COMPLETE!', '#fbbf24');
      }
      return;
    }

    // Loot menu open: E / loot button takes everything useful and closes
    if (this.activeLootSource) {
      this.takeAllLoot();
      return;
    }

    // 2. Detach if currently riding Zipline
    if (p.ziplining) {
      this.detachFromZipline(true);
      return;
    }

    // 3. Revive Knocked Allied Squadmate!
    if (this.nearestKnockedAlly) {
      this.combat.completeRevive(p, this.nearestKnockedAlly);
      return;
    }

    // 4. Execute Mythic Finisher on nearby Knocked Down enemy!
    if (this.nearestKnockedBot) {
      this.executeMythicFinisher(this.nearestKnockedBot);
      return;
    }

    // 5. Ride Valhalla Jump Tower (Redeploy Balloon)
    if (this.nearJumpTower) {
      window.SFX.playJumpPad();
      p.position.set(this.world.jumpTower.x, this.world.jumpTower.topY, this.world.jumpTower.z);
      p.skydiving = true;
      this.showBanner('VALHALLA JUMP TOWER: AERIAL SKYDIVE REDEPLOY!', '#f43f5e');
      return;
    }

    // 6. Ride Bifrost Zipline
    if (this.nearestZipline) {
      this.attachToZipline(this.nearestZipline);
      return;
    }

    // 7. Open / Close Interactive Apex Building Door
    if (this.nearestDoor) {
      this.world.toggleDoor(this.nearestDoor, false);
      return;
    }

    // 8. Pick up 3D Ground Loot inside Buildings
    if (this.nearestGroundLoot) {
      this.pickupGroundLoot(this.nearestGroundLoot);
      return;
    }

    // 9. Craft at Dwarven Replicator Terminal
    if (this.nearestReplicator) {
      this.useReplicator(this.nearestReplicator);
      return;
    }

    // 10. Scan Map at Rooftop Recon Survey Beacon
    if (this.nearestBeacon) {
      this.useSurveyBeacon(this.nearestBeacon);
      return;
    }

    // 10b. Respawn Fallen Squadmate at Green Respawn Beacon!
    if (this.nearestRespawnBeacon) {
      this.useRespawnBeacon(this.nearestRespawnBeacon);
      return;
    }

    // 11. Open Divine Supply Bin / Care Package / Death Box
    if (this.nearestBin) {
      this.interactWithLootBin();
    }
  }

  useRespawnBeacon(beacon) {
    const fallenAllies = this.allies.filter(a => !a.alive);
    if (fallenAllies.length === 0) {
      this.showBanner('ALL SQUADMATES ARE STILL ALIVE!', '#10b981');
      return;
    }
    beacon.used = true;
    if (beacon.beam) beacon.beam.visible = false;
    window.SFX.playAbility('ultimate');
    window.SFX.announce('Dropship inbound. Squadmate respawned.');

    fallenAllies.forEach((ally, idx) => {
      ally.alive = true;
      ally.knocked = false;
      ally.hp = ally.maxHp;
      ally.shield = ally.maxShield;
      ally.inDropship = false;
      ally.skydiving = true;
      ally.position.set(beacon.x + (idx - 0.5) * 6, 65, beacon.z);
      ally.dropTarget.set(beacon.x + (idx - 0.5) * 6, 0, beacon.z);
      if (ally.mesh) {
        ally.mesh.visible = true;
        ally.mesh.scale.y = 1.0;
        if (ally.mesh.userData.kdShield) ally.mesh.userData.kdShield.visible = false;
      }
      if (ally.diveTrail) ally.diveTrail.visible = true;
    });

    this.showBanner(`⚡ BIFROST DROPSHIP RESPAWNED ${fallenAllies.length} SQUADMATE(S)!`, '#10b981');
  }

  pickupGroundLoot(item) {
    if (!item || item.pickedUp) return;
    this.openLootPanel(item, 'LOOT');
  }

  useReplicator(rep) {
    const p = this.player;
    if (!p) return;
    // Was: unlimited, free, instant Mythic gold gun + all Lv4 attachments + Evo jump + 150 fake damage.
    // One craft per replicator per match: +1 attachment tier (max Lv3, gold stays a care-package
    // reward), a full shield recharge and 2 batteries. Evo armour still levels only by dealing damage.
    if (!rep.usedBy) rep.usedBy = new Set();
    if (rep.usedBy.has('player')) { this.showBanner('REPLICATOR ALREADY USED • FIND ANOTHER ONE', '#94a3b8'); return; }
    if (p.unarmed) { this.showBanner('REPLICATOR NEEDS A WEAPON TO UPGRADE • LOOT ONE FIRST', '#fbbf24'); return; }
    const curWep = p.weapons[p.activeSlot];
    if (!curWep) return;
    rep.usedBy.add('player');
    window.SFX.playEvoUpgrade();
    const att = curWep.attachments || (curWep.attachments = { barrel: 0, mag: 0, optic: 0, hopup: 0 });
    let raised = 0;
    for (const k of ['barrel', 'mag', 'optic', 'hopup']) {
      if ((att[k] || 0) < 3) { att[k] = (att[k] || 0) + 1; raised++; }
    }
    this.recalcWeaponAttachmentStats(curWep);
    curWep.reserve += curWep.maxMag * 2;
    p.shield = p.maxShield;
    p.heals.shield_battery = (p.heals.shield_battery || 0) + 2;
    this.equipViewmodelWeapon();
    this.showBanner(raised ? `REPLICATOR: ${curWep.data.baseName} ATTACHMENTS +1 TIER • SHIELDS RECHARGED` : `REPLICATOR: SHIELDS RECHARGED • +2 BATTERIES`, '#2dd4bf');
  }

  useSurveyBeacon(beacon) {
    const p = this.player;
    if (!p) return;
    window.SFX.playPing('enemy');
    p.beaconScanTimer = 15.0;
    this.showBanner(`📡 ${beacon.name.toUpperCase()}: ALL HOSTILES SCANNED ON MAP (15s)!`, '#38bdf8');
    window.SFX.announce('Survey beacon activated. All hostiles scanned.');
  }

  recalcWeaponAttachmentStats(wepObj) {
    const magTier = window.GODWARS_DATA.ATTACHMENTS.mag.tiers[wepObj.attachments.mag || 0];
    wepObj.maxMag = Math.round(wepObj.data.magSize * magTier.capMult);
    if (wepObj.mag > wepObj.maxMag) wepObj.mag = wepObj.maxMag;
  }

  toggleFireMode() {
    if (!this.player || !this.player.alive) return;
    const wep = this.player.weapons[this.player.activeSlot];
    const modes = wep.data.modes || ['AUTO'];
    wep.fireModeIndex = ((wep.fireModeIndex || 0) + 1) % modes.length;
    const newMode = modes[wep.fireModeIndex];
    window.SFX.playReload();
    this.showBanner(`FIRE MODE: ${newMode}`, wep.data.color);
  }

  toggleInventoryModal() {
    const modal = document.getElementById('inventory-modal');
    if (!modal || !this.player) return;
    const isOpening = modal.classList.contains('hidden');
    if (isOpening) {
      if (document.exitPointerLock) document.exitPointerLock();
      this.renderInventoryModal();
      modal.classList.remove('hidden');
    } else {
      modal.classList.add('hidden');
      if (!this.forceMobileUI) {
        const canvas = document.getElementById('game-canvas');
        window.gwSafePointerLock(canvas);
      }
    }
  }

  renderInventoryModal() {
    const p = this.player;
    const container = document.getElementById('inventory-content');
    if (!container || !p) return;
    const D = window.GODWARS_DATA;
    const attCfg = D.ATTACHMENTS;
    const S = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    const attIco = {
      barrel: `<svg viewBox="0 0 24 24"><path d="M3 12h13M16 9v6M19 10.5v3" ${S}/></svg>`,
      mag: `<svg viewBox="0 0 24 24"><path d="M8 4h8l-1 16H9z" ${S}/><path d="M9 9h6" ${S}/></svg>`,
      optic: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" ${S}/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>`,
      hopup: `<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" ${S}/><path d="M9 3v3M15 3v3M9 18v3M15 18v3" ${S}/></svg>`
    };
    const tier = D.EVO_TIERS[p.shieldTier] || D.EVO_TIERS[2];
    let html = `<div class="iv-vitals"><span style="color:${tier.color}">${this.lootIcon('armor')}</span><b style="color:${tier.color}">${tier.name}</b><em>${Math.ceil(p.shield)}/${p.maxShield} · HP ${Math.ceil(p.hp)}/${p.maxHp}</em></div>`;
    html += `<div class="iv-sec">WEAPONS</div>`;
    if (p.unarmed) {
      html += `<div class="iv-wep" style="--c:#fbbf24;opacity:0.85;cursor:default">
        <span class="iv-wep-txt"><b>MELEE ONLY (UNARMED)</b><small>Loot a weapon on the map to arm your slots</small></span>
      </div>`;
    } else {
      p.weapons.forEach((w, idx) => {
        const mode = (w.data.modes || ['AUTO'])[w.fireModeIndex || 0];
        const col = w.isMythicGold ? '#fde047' : w.data.color;
        html += `<button class="iv-wep ${idx === p.activeSlot ? 'on' : ''}" data-slot="${idx}" style="--c:${col}">
          <span class="iv-wep-sil">${this.weaponSilhouette(w.data)}</span>
          <span class="iv-wep-txt"><b>${idx + 1} · ${w.data.baseName}</b><small>${mode} · ${w.mag}/${w.reserve}</small></span>
          <span class="iv-atts">${['barrel', 'mag', 'optic', 'hopup'].map(cat => {
            const tInfo = attCfg[cat].tiers[w.attachments[cat] || 0];
            return `<i title="${cat}: ${tInfo.name}" style="color:${tInfo.color}">${attIco[cat]}</i>`;
          }).join('')}</span>
        </button>`;
      });
    }
    html += `<div class="iv-sec">HEALS <small>tap to use</small></div><div class="iv-grid">`;
    ['shield_cell', 'shield_battery', 'syringe', 'medkit', 'phoenix_kit'].forEach(k => {
      const h = D.HEAL_ITEMS[k];
      if (!h) return;
      const cnt = p.heals[k] || 0;
      const lbl = { shield_cell: 'CELL', shield_battery: 'BATTERY', syringe: 'SYRINGE', medkit: 'MEDKIT', phoenix_kit: 'NECTAR' }[k];
      html += `<button class="iv-it ${cnt <= 0 ? 'dim' : ''}" data-heal="${k}" style="--c:${h.color}"><span>${this.lootIcon(k)}</span><b>${cnt}</b><small>${lbl}</small></button>`;
    });
    html += `</div><div class="iv-sec">ORDNANCE <small>tap to equip</small></div><div class="iv-grid">`;
    const gIco = { solar_bomb: 'grenade', apollo_flash: 'flash', yggdrasil_arc: 'arc' };
    Object.values(D.GRENADES).forEach(g => {
      const cnt = p.grenadeCounts[g.id] || 0;
      html += `<button class="iv-it ${cnt <= 0 ? 'dim' : ''} ${g.id === this.selectedGrenadeId ? 'on' : ''}" data-bomb="${g.id}" style="--c:${g.color}"><span>${this.hudIcon(gIco[g.id] || 'grenade')}</span><b>${cnt}</b><small>${g.shortName.split(' ').pop()}</small></button>`;
    });
    html += `</div>`;

    container.innerHTML = html;
    this._invSig = JSON.stringify([p.heals, p.grenadeCounts, p.weapons.map(w => [w.data.id, w.mag, w.reserve, w.attachments]), p.activeSlot, this.selectedGrenadeId]);
    container.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (btn.dataset.heal) {
          const k = btn.dataset.heal;
          if ((p.heals[k] || 0) <= 0) return;
          if (!this.healHelps(k)) { this.showBanner(D.HEAL_ITEMS[k].hpRestore > 0 && !D.HEAL_ITEMS[k].shieldRestore ? 'HEALTH FULL' : 'SHIELD FULL', '#94a3b8'); return; }
          this.selectedHealId = k;
          this.startHealing(k);
        } else if (btn.dataset.bomb) {
          this.selectedGrenadeId = btn.dataset.bomb;
          window.SFX.playReload();
        } else if (btn.dataset.slot) {
          if (this.player.unarmed) { this.showBanner('MELEE ONLY • LOOT A WEAPON ON THE MAP FIRST!', '#fbbf24'); return; }
          this.player.holstered = false;
          this.selectWeaponSlot(parseInt(btn.dataset.slot, 10));
        }
        this.renderInventoryModal();
      });
    });
  }

  attachToZipline(zipInfo) {
    const p = this.player;
    window.SFX.playZiplineAttach();
    p.ziplining = true;
    p.activeZipline = zipInfo.zip;
    p.ziplineT = zipInfo.t;
    p.ziplineDir = zipInfo.dir;
    p.isSliding = false;
    this.showBanner(`RIDING BIFROST ZIPLINE (${zipInfo.zip.name}) • [SPACE] TO SUPER-JUMP`, '#fde047');
  }

  detachFromZipline(superJump = true) {
    const p = this.player;
    if (!p || !p.ziplining) return;
    p.ziplining = false;
    p.activeZipline = null;
    if (superJump) {
      p.velocity.y = 12.8;
      p.onGround = false;
      window.SFX.playJumpPad();
    }
  }

  executeMythicFinisher(victimBot) {
    const p = this.player;
    if (!p || !victimBot || !victimBot.alive) return;

    const hData = window.GODWARS_DATA.HEROES[p.heroId];
    p.finisherTimer = 1.65;
    window.SFX.playAbility('ultimate');
    this.showBanner(`EXECUTING MYTHIC FINISHER: ${hData.finisherName.toUpperCase()}...`, '#fbbf24');

    this.combat.spawnLightningBolt(
      victimBot.position.clone().add(new THREE.Vector3(0, 18, 0)),
      victimBot.position.clone(),
      hData.hexColor,
      1.1
    );
    this.combat.spawnExplosionVFX(victimBot.position.clone().add(new THREE.Vector3(0, 1, 0)), 5.5, hData.hexColor, 1.2);

    setTimeout(() => {
      if (!this.matchActive || !p.alive) return;
      p.shield = p.maxShield;
      window.SFX.playEvoUpgrade();
      this.combat.handleElimination(p, victimBot, `FINISHER: ${hData.finisherName}`);
      this.showBanner('FINISHER COMPLETE: 100% RUNE ARMOR RESTORED!', '#38bdf8');
    }, 1450);
  }

  triggerQuickMelee() {
    const p = this.player;
    if (!p || !p.alive || p.inDropship || p.meleeTimer > 0) return;
    this.cancelHealing();
    const eyePos = this.camera.position.clone();
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    this.combat.performMelee(p, eyePos, lookDir);
    const dur = (p.meleeComboStep === 3) ? 0.46 : 0.34;
    p._meleeDur = dur;
    p.meleeTimer = dur;
    this.fovKick = Math.max(this.fovKick || 0, p.meleeComboStep === 3 ? 8 : 4);
  }

  triggerWeaponInspect() {
    const p = this.player;
    if (!p || !p.alive || p.inDropship) return;
    p.inspectTimer = 2.4;
    const wep = p.weapons[p.activeSlot];
    this.showBanner(`INSPECTING: ${wep.data.divineName} (BASE: ${wep.data.baseName})`, wep.data.color);
  }

  launchFromDropship() {
    if (!this.player || !this.player.inDropship) return;
    this.player.inDropship = false;
    this.player.skydiving = true;
    this.player._skydiveLaunchT = 0;
    // Exit directly out of the Titan Warship's open rear hangar ramp!
    this.player.position.set(
      this.dropship.position.x - this.dropshipDir.x * 38,
      this.dropship.position.y - 5.2,
      this.dropship.position.z - this.dropshipDir.z * 38
    );
    this.player.yaw = Math.atan2(-this.dropshipDir.x, -this.dropshipDir.z);
    this.player.pitch = -0.35;
    if (this.player.diveTrail) this.player.diveTrail.visible = true;
    this.fovKick = 16;
    this.camShake = 0.25;
    window.SFX.playJumpPad();
    if (window.SFX.playHeroLine) {
      window.SFX.playHeroLine(this.player.heroId, 'lobby_ready', { force: true });
    }
    this.showBanner('DROPPING FROM TITAN WARSHIP • PITCH DOWN TO DIVE FASTER!', '#fbbf24');
  }

  toggleHolsterWeapon() {
    if (!this.player || !this.player.alive) return;
    if (this.player.unarmed) {
      this.showBanner('MELEE ONLY • LOOT A WEAPON ON THE MAP FIRST!', '#fbbf24');
      return;
    }
    this.player.holstered = !this.player.holstered;
    if (this.player.holstered) {
      this.player.isADS = false;
      this.showBanner('WEAPON HOLSTERED (+15% UNARMED SPRINT SPEED • HEIRLOOM OUT)', '#38bdf8');
    } else {
      window.SFX.playReload();
    }
  }

  triggerJump() {
    const p = this.player;
    if (!p || !p.alive || p.knocked) return;
    const forwardVec = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));

    if (p.onGround) {
      p.velocity.y = 10.4;
      p.onGround = false;
      if (window.SFX && window.SFX.playJump) window.SFX.playJump(this.world.surfaceAt(p.position.x, p.position.z, p.position.y));
      if (window.SFX && window.SFX.playVoice && Math.random() < 0.7) window.SFX.playVoice('jump', { hero: p.heroId });
      if (window.ViewAnim) window.ViewAnim.jump();
      // Apex Slide-Jump Momentum Burst!
      if (p.isSliding) {
        p.momentumBoost = 15.2;
        p.momentumDir = forwardVec.clone();
        p.isSliding = false;
      }
    } else if (p.wallContactNormal && p.wallJumpCd <= 0) {
      // Apex Wall-Bounce (Wall-Jump off any wall in mid-air!)
      p.velocity.y = 11.4;
      p.momentumBoost = 13.5;
      p.momentumDir = p.wallContactNormal.clone().addScaledVector(forwardVec, 0.5).normalize();
      p.wallJumpCd = 0.55;
      window.SFX.playWallBounce();
      this.showBanner('⚡ WALL-BOUNCE!', '#38bdf8');
    } else if (p.heroId === 'valkyrie' && p.jetpackFuel > 10) {
      p.velocity.y = 8.5;
    }
  }

  /** Stride-based footsteps for the player + spatialised steps of nearby bots (audio cue like Apex). */
  updateFootsteps(dt) {
    const p = this.player;
    if (!p || !window.SFX || !window.SFX.playFootstep || !this.world.surfaceAt) return;
    if (!p._lastStepPos) p._lastStepPos = p.position.clone();
    const moved = Math.hypot(p.position.x - p._lastStepPos.x, p.position.z - p._lastStepPos.z);
    p._lastStepPos.copy(p.position);
    if (p.onGround && !p.isSliding && !p.ziplining && p.alive && moved < 2) {
      p._stepAcc = (p._stepAcc || 0) + moved;
      const stride = p.isSprinting ? 2.25 : p.isADS ? 1.5 : 1.8;
      if (p._stepAcc >= stride) {
        p._stepAcc = 0;
        const inten = p.knocked ? 0.3 : p.isSprinting ? 0.95 : p.isADS ? 0.4 : 0.6;
        window.SFX.playFootstep(this.world.surfaceAt(p.position.x, p.position.z, p.position.y), inten);
      }
    }
    // enemies / allies within earshot: positional steps (max 4 per frame window)
    if (!this.bots || !this.camera) return;
    const cam = this.camera.position;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    let budget = 4;
    for (const b of this.bots) {
      if (!b.alive || !b.position || b.inDropship || b.skydiving || budget <= 0) continue;
      const dx = b.position.x - cam.x, dz = b.position.z - cam.z, dist = Math.hypot(dx, dz);
      if (dist > 30) { b._lastStepPos = null; continue; }
      if (!b._lastStepPos) { b._lastStepPos = b.position.clone(); b._stepAcc = 0; continue; }
      const mv = Math.hypot(b.position.x - b._lastStepPos.x, b.position.z - b._lastStepPos.z);
      b._lastStepPos.copy(b.position);
      if (mv > 2 || Math.abs(b.position.y - this.world.getGroundHeight(b.position.x, b.position.z, b.position.y)) > 0.3) continue;
      b._stepAcc = (b._stepAcc || 0) + mv;
      const sprint = mv / Math.max(dt, 0.001) > 6;
      if (b._stepAcc >= (sprint ? 2.25 : 1.8)) {
        b._stepAcc = 0;
        const pan = dist > 0.1 ? (dx * right.x + dz * right.z) / dist : 0;
        window.SFX.playFootstep(this.world.surfaceAt(b.position.x, b.position.z, b.position.y), (sprint ? 0.9 : 0.6) * (b.isAlly ? 0.6 : 1), pan * 0.85, dist);
        budget--;
      }
    }
  }

  triggerSlideOrCrouch() {
    if (!this.player || !this.player.alive || !this.player.onGround || this.player.knocked) return;
    if (this.player.slideCooldown <= 0 && !this.player.isSliding) {
      this.player.isSliding = true;
      this.player.slideTimer = 0.88;
      if (window.SFX && window.SFX.playSlide) { const pp = this.player.position; window.SFX.playSlide(this.world.surfaceAt(pp.x, pp.z, pp.y), 0.85); }
      this.player.slideCooldown = 1.05;

      // Euphoria-Inspired PERFECT SLIDE DODGE when sliding under active enemy gunfire!
      const underFire = this.bots.some(b => b.alive && !b.isAlly && b.currentEnemy === this.player && b.fireTimer < 0.32 && b.position.distanceTo(this.player.position) < 42);
      if (underFire) {
        this.slowMoTimer = 0.38;
        this.fovKick = 11;
        this.player.shield = Math.min(this.player.maxShield, this.player.shield + 18);
        this.player.ultCharge = Math.min(100, (this.player.ultCharge || 0) + 12);
        this.combat.spawnExplosionVFX(this.player.position.clone().add(new THREE.Vector3(0, 0.3, 0)), 3.8, 0x38bdf8, 0.38);
        window.SFX.playArmorSwap();
        this.vibrate(22);
        this.showBanner('⚡ PERFECT SLIDE DODGE! (+18 SHIELD • +12% ULT)', '#38bdf8');
      }
    } else {
      this.player.isSliding = false;
    }
  }

  swapWeapon() {
    this.selectWeaponSlot(this.player.activeSlot === 0 ? 1 : 0);
  }

  selectWeaponSlot(slotIdx) {
    if (!this.player) return;
    if (this.player.unarmed) {
      this.player.holstered = true;
      this.showBanner('MELEE ONLY • LOOT A WEAPON ON THE MAP FIRST!', '#fbbf24');
      return;
    }
    // BATCH 7: Tapping already-active weapon card on HP toggles Fire Mode (AUTO / BURST / SINGLE)!
    if (this.player.activeSlot === slotIdx) {
      this.toggleFireMode();
      return;
    }
    this.cancelHealing();
    this.player.activeSlot = slotIdx;
    this.player.isADS = false;
    this.player.inspectTimer = 0;
    this.player.holsteredReloadTimer = 0;
    this.equipViewmodelWeapon();
    window.SFX.playReload();
  }

  startReload() {
    if (!this.player || !this.player.alive) return;
    const wep = this.player.weapons[this.player.activeSlot];
    const maxMag = wep.maxMag || wep.data.magSize;
    if (wep.reloading || wep.mag >= maxMag || wep.reserve <= 0) return;
    wep.reloading = true;
    const magReloadMult = window.GODWARS_DATA.ATTACHMENTS.mag.tiers[wep.attachments.mag || 0].reloadMult;
    let mult = (this.player.heroId === 'zeus' ? 0.8 : 1.0) * magReloadMult;
    if (wep.isMythicGold) mult *= 0.85;
    wep.reloadTimer = wep.data.reloadTime * mult;
    wep._rlTotal = wep.reloadTimer;
    window.SFX.playReload();
  }

  useTacticalAbility() {
    if (!this.player || !this.player.alive || this.player.inDropship || this.player.knocked) return;
    if (this.player.tacticalCooldown > 0) return;

    const hData = window.GODWARS_DATA.HEROES[this.player.heroId];
    const cdMult = (this.player.perks && this.player.perks.tacCdMult) || 1.0;
    this.player.tacticalCooldown = (this.isFiringRange && !this.isOnline ? 2.5 : hData.tacticalCooldown) * cdMult;
    this.fovKick = 6;

    const eyePos = this.camera.position.clone();
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    if (window.SFX && window.SFX.playHeroLine) {
      window.SFX.playHeroLine(this.player.heroId, 'tactical', { force: true });
    }
    this.combat.triggerHeroTactical(this.player, eyePos, lookDir);
  }

  useUltimateAbility() {
    if (!this.player || !this.player.alive || this.player.inDropship || this.player.knocked) return;
    if (this.player.ultCharge < 100) {
      this.showBanner(`ULTIMATE CHARGING (${Math.floor(this.player.ultCharge)}%)`, '#94a3b8');
      return;
    }
    this.player.ultCharge = this.isFiringRange ? 100 : 0;

    // Euphoria-Inspired Ultimate Burst Cut-In Banner + Cinematic Micro Slow-Mo & FOV Kick!
    const hData = window.GODWARS_DATA.HEROES[this.player.heroId];
    this.slowMoTimer = 0.42;
    this.fovKick = 14;
    this.vibrate(40);
    const cutinEl = document.getElementById('hud-burst-cutin');
    if (cutinEl && hData) {
      const ic = document.getElementById('cutin-hero-icon');
      const nm = document.getElementById('cutin-hero-name');
      const sk = document.getElementById('cutin-skill-name');
      if (ic) ic.textContent = hData.classIcon;
      if (nm) nm.textContent = `${hData.name} • ${hData.title.toUpperCase()}`;
      if (sk) sk.textContent = hData.ultimateName.toUpperCase();
      cutinEl.style.setProperty('--cutin-c', hData.color);
      cutinEl.classList.remove('hidden');
      clearTimeout(this._cutinTimer);
      this._cutinTimer = setTimeout(() => cutinEl.classList.add('hidden'), 1350);
    }

    const eyePos = this.camera.position.clone();
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    if (window.SFX && window.SFX.playHeroLine) {
      window.SFX.playHeroLine(this.player.heroId, 'ultimate', { force: true });
    }
    this.combat.triggerHeroUltimate(this.player, eyePos, lookDir);
  }

  // =========================================================================
  // EUPHORIA-INSPIRED 1ST/3RD-PERSON ACTION CAMERA TOGGLE & LIVE COMBO RANK
  // =========================================================================
  toggleThirdPersonCamera() {
    this.thirdPersonMode = !this.thirdPersonMode;
    const btn = document.getElementById('btn-hud-cam-toggle');
    if (btn) btn.innerHTML = this.hudIcon('camera') + `<i class="hv4-cam-tag">${this.thirdPersonMode ? '3P' : '1P'}</i>`;
    this.vibrate(14);
    this.showBanner(
      this.thirdPersonMode ? '🎥 3RD-PERSON ACTION CAMERA ACTIVE' : '🎥 1ST-PERSON FPS CAMERA ACTIVE',
      '#38bdf8'
    );
  }

  // BATCH 9: Apex Multi-Kill Streak Announcer + Micro Camera Shake!
  registerMultiKillStreak() {
    const now = performance.now();
    if (now - (this.lastKillTimestamp || 0) <= 8500) {
      this.multiKillCount = (this.multiKillCount || 1) + 1;
    } else {
      this.multiKillCount = 1;
    }
    this.lastKillTimestamp = now;
    this.camShake = Math.max(this.camShake || 0, 0.22);
    if (this.multiKillCount === 2) {
      this.showBanner('🔥 DOUBLE KILL! UNSTOPPABLE!', '#f97316');
      window.SFX.announce('Double kill.');
    } else if (this.multiKillCount === 3) {
      this.showBanner('⚡ TRIPLE KILL! GOD OF WAR!', '#fbbf24');
      window.SFX.announce('Triple kill.');
    } else if (this.multiKillCount >= 4) {
      this.showBanner(`👑 ${this.multiKillCount}X ASGARD RAMPAGE! GODLIKE!`, '#f43f5e');
      window.SFX.announce('Godlike rampage.');
    }
  }

  getComboStyleRank(hits) {
    if (hits >= 32) return 'SSS';
    if (hits >= 22) return 'SS';
    if (hits >= 14) return 'S';
    if (hits >= 8)  return 'A';
    if (hits >= 4)  return 'B';
    return 'C';
  }

  registerComboHit(dmg, isHeadshot = false, shieldBroken = false) {
    this.comboHits = (this.comboHits || 0) + (isHeadshot ? 2 : 1);
    this.comboDmg = (this.comboDmg || 0) + dmg;
    this.comboTimer = 3.6;
    if (shieldBroken || isHeadshot) {
      this.fovKick = Math.max(this.fovKick || 0, 5.5);
    }

    const meter = document.getElementById('hud-combo-meter');
    const rankBadge = document.getElementById('combo-rank-badge');
    const cntEl = document.getElementById('combo-hit-count');
    const dmgEl = document.getElementById('combo-total-dmg');
    if (meter && rankBadge && cntEl && dmgEl) {
      meter.classList.remove('hidden');
      meter.classList.add('pop');
      clearTimeout(this._comboPopTimer);
      this._comboPopTimer = setTimeout(() => meter.classList.remove('pop'), 110);

      const rank = this.getComboStyleRank(this.comboHits);
      rankBadge.textContent = rank;
      rankBadge.className = `combo-rank r-${rank.toLowerCase()}`;
      cntEl.textContent = String(this.comboHits);
      dmgEl.textContent = `${Math.round(this.comboDmg)} DMG`;
    }
  }

  updateComboMeter(realDt) {
    if (this.fovKick > 0) {
      this.fovKick = Math.max(0, this.fovKick - realDt * 22);
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= realDt;
      const fill = document.getElementById('combo-timer-fill');
      if (fill) fill.style.width = `${Math.max(0, (this.comboTimer / 3.6) * 100)}%`;
      if (this.comboTimer <= 0) {
        this.comboHits = 0;
        this.comboDmg = 0;
        const meter = document.getElementById('hud-combo-meter');
        if (meter) meter.classList.add('hidden');
      }
    }
  }

  throwEquippedGrenade() {
    if (!this.player || !this.player.alive || this.player.inDropship || this.player.knocked) return;
    const count = this.player.grenadeCounts[this.selectedGrenadeId] || 0;
    if (count <= 0) {
      this.cycleGrenadeType();
      const nextCount = this.player.grenadeCounts[this.selectedGrenadeId] || 0;
      if (nextCount <= 0) {
        this.showBanner('NO DIVINE BOMBS LEFT • LOOT SUPPLY BINS!', '#f43f5e');
        return;
      }
    }
    if (!this.isFiringRange) {
      this.player.grenadeCounts[this.selectedGrenadeId]--;
    }
    const eyePos = this.camera.position.clone();
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    this.combat.throwGrenade(this.player, eyePos, lookDir, this.selectedGrenadeId);
    window.SFX.playAbility('tactical');
  }

  cycleGrenadeType() {
    const keys = Object.keys(window.GODWARS_DATA.GRENADES);
    const idx = keys.indexOf(this.selectedGrenadeId);
    this.selectedGrenadeId = keys[(idx + 1) % keys.length];
    const g = window.GODWARS_DATA.GRENADES[this.selectedGrenadeId];
    this.showBanner(`EQUIPPED ORDNANCE: ${g.name.toUpperCase()}`, g.color);
  }

  cycleHealType() {
    const keys = Object.keys(window.GODWARS_DATA.HEAL_ITEMS);
    const idx = keys.indexOf(this.selectedHealId);
    this.selectedHealId = keys[(idx + 1) % keys.length];
    const h = window.GODWARS_DATA.HEAL_ITEMS[this.selectedHealId];
    this.showBanner(`SELECTED HEAL ITEM: ${h.name.toUpperCase()} [PRESS H]`, h.color);
  }

  // HUD v4: health and shield are separate pools. Shield items (cell/battery) only refill shield,
  // health items (syringe/medkit) only refill HP; the nectar kit does both. Never waste an item
  // on a full pool: if the chosen item can't help, fall back to the best one that can.
  bestHealItem(preferred = null) {
    const p = this.player;
    if (!p) return null;
    const H = window.GODWARS_DATA.HEAL_ITEMS;
    const have = (k) => (p.heals[k] || 0) > 0 && H[k];
    const sMiss = p.maxShield - p.shield;
    const hMiss = p.maxHp - p.hp;
    const helps = (k) => have(k) && ((H[k].shieldRestore > 0 && sMiss > 0.5) || (H[k].hpRestore > 0 && hMiss > 0.5));
    if (preferred && helps(preferred)) return preferred;
    if (sMiss >= 50 && hMiss >= 40 && have('phoenix_kit')) return 'phoenix_kit';
    // Apex habit: top up shields first, then health.
    if (sMiss > 0.5) {
      if (sMiss > 25 && have('shield_battery')) return 'shield_battery';
      if (have('shield_cell')) return 'shield_cell';
      if (have('shield_battery')) return 'shield_battery';
    }
    if (hMiss > 0.5) {
      if (hMiss > 40 && have('medkit')) return 'medkit';
      if (have('syringe')) return 'syringe';
      if (have('medkit')) return 'medkit';
    }
    if (helps('phoenix_kit')) return 'phoenix_kit';
    return null;
  }

  startHealing(preferredId = null) {
    const p = this.player;
    if (!p || !p.alive || p.healTimer > 0 || p.knocked) return;

    const anyLeft = Object.keys(p.heals).some(k => p.heals[k] > 0);
    if (!anyLeft) {
      this.showBanner('NO HEALING ITEMS LEFT', '#f43f5e');
      return;
    }
    const itemKey = this.bestHealItem(preferredId || this.selectedHealId);
    if (!itemKey) {
      this.showBanner(p.shield >= p.maxShield && p.hp >= p.maxHp ? 'HEALTH & SHIELD FULL' : 'NO USEFUL HEAL ITEM', '#94a3b8');
      return;
    }

    const hItem = window.GODWARS_DATA.HEAL_ITEMS[itemKey];
    if (!hItem || (p.heals[itemKey] || 0) <= 0) {
      this.showBanner('NO HEALING ITEMS LEFT • OPEN SUPPLY BINS!', '#f43f5e');
      return;
    }

    this.selectedHealId = itemKey;
    p.healingType = itemKey;
    p.healTimer = hItem.castTime;
    p.healDuration = hItem.castTime;
    if (window.SFX && window.SFX.healStart) {
      if (this._healSfx) window.SFX.healCancel(this._healSfx);
      this._healSfx = window.SFX.healStart(itemKey, hItem.castTime);
    }
    if (window.SFX && window.SFX.playHeroLine) {
      window.SFX.playHeroLine(p.heroId, 'heal', { cooldownMs: 4500 });
    }
  }

  interactWithLootBin() {
    if (!this.player || !this.player.alive || !this.nearestBin) return;
    const bin = this.nearestBin;
    const title = bin.isCarePackage ? 'CARE PACKAGE' : bin.isDeathBox ? (bin.victimName || 'DEATH BOX') : 'SUPPLY BIN';
    this.openLootPanel(bin, title);
  }

  // =========================================================================
  // APEX-STYLE LOOT MENU: pick individual items from bins / boxes / ground loot
  // =========================================================================
  lootIcon(kind) {
    const P = {
      armor: '<path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5z" fill="currentColor" opacity=".9"/><path d="M12 6v12M8 9h8" stroke="#0b1220" stroke-width="1.4" fill="none"/>',
      weapon: '<path d="M2 10h13l2-2h4v3h-3l-1 2H11l-1 4H7l1-4H2z" fill="currentColor"/>',
      ammo: '<path d="M5 9c0-3 1.2-5 2-5s2 2 2 5v11H5zM10.5 9c0-3 1.2-5 2-5s2 2 2 5v11h-4zM16 9c0-3 1.2-5 2-5s2 2 2 5v11h-4z" fill="currentColor"/>',
      shield_cell: '<path d="M12 3l7 4v10l-7 4-7-4V7z" fill="currentColor" opacity=".9"/><path d="M12 8v8" stroke="#0b1220" stroke-width="1.6"/>',
      shield_battery: '<rect x="6" y="4" width="12" height="17" rx="2" fill="currentColor"/><rect x="9" y="2" width="6" height="3" rx="1" fill="currentColor"/><path d="M13 7l-3 5h3l-2 5" stroke="#0b1220" stroke-width="1.5" fill="none"/>',
      syringe: '<path d="M15 3l6 6M17 5l-9.5 9.5-1 4 4-1L20 8M9 13l2 2M11 11l2 2" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M6.5 17.5L3 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
      medkit: '<rect x="3" y="6" width="18" height="14" rx="2" fill="currentColor"/><path d="M12 9v8M8 13h8" stroke="#0b1220" stroke-width="2.2"/><path d="M9 6V4h6v2" stroke="currentColor" stroke-width="1.5" fill="none"/>',
      phoenix_kit: '<path d="M12 2c1 4 6 6 6 12a6 6 0 01-12 0c0-3 2-4 2-7 2 1 3 3 3 5 1-3 0-7 1-10z" fill="currentColor"/>',
      note: '<circle cx="12" cy="12" r="4" fill="currentColor"/>',
      grenade: '<circle cx="12" cy="14" r="7" fill="currentColor"/><rect x="10" y="3" width="4" height="5" fill="currentColor"/><path d="M14 5h4" stroke="currentColor" stroke-width="1.6"/>'
    };
    return `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true">${P[kind] || P.ammo}</svg>`;
  }

  buildLootItems(loot) {
    const D = window.GODWARS_DATA;
    const items = [];
    const wData = D.WEAPONS[loot.weaponId];
    const isMythic = Boolean(loot.isMythicGold);
    const attTier = isMythic ? 4 : Math.min(4, loot.attachmentTier || loot.shieldTier || 2);
    const tierCol = ['#94a3b8', '#e2e8f0', '#38bdf8', '#a855f7', '#fbbf24', '#f43f5e'];
    if (loot.shieldTier) {
      const t = D.EVO_TIERS[loot.shieldTier];
      items.push({ kind: 'armor', tier: loot.shieldTier, n: 1, name: `ARMOR ${loot.shieldTier}`, color: t ? t.color : '#38bdf8' });
    }
    if (wData) items.push({ kind: 'weapon', id: loot.weaponId, attTier, mythic: isMythic, n: 1, name: wData.baseName, color: isMythic ? '#fde047' : tierCol[attTier] });
    items.push({ kind: 'ammo', n: 2, name: 'AMMO', color: '#cbd5e1' });
    items.push({ kind: 'heal', id: 'shield_battery', n: loot.shieldBattery || 2, name: 'BATTERY', color: '#38bdf8' });
    items.push({ kind: 'heal', id: 'shield_cell', n: 3, name: 'CELL', color: '#7dd3fc' });
    items.push({ kind: 'heal', id: 'syringe', n: loot.syringe || 2, name: 'SYRINGE', color: '#34d399' });
    if (loot.medkit) items.push({ kind: 'heal', id: 'medkit', n: loot.medkit, name: 'MEDKIT', color: '#34d399' });
    if (loot.phoenixKit) items.push({ kind: 'heal', id: 'phoenix_kit', n: loot.phoenixKit, name: 'NECTAR', color: '#c084fc' });
    if (loot.grenadeId && D.GRENADES[loot.grenadeId]) {
      const g = D.GRENADES[loot.grenadeId];
      items.push({ kind: 'grenade', id: loot.grenadeId, n: 2, name: g.shortName.split(' ').pop(), color: g.color });
    }
    return items;
  }

  lootItemsOf(source) {
    if (!source.lootItems) source.lootItems = this.buildLootItems(source.loot || {});
    return source.lootItems;
  }

  // Apply ONE loot item to the player. Returns a short feed label or null if nothing changed.
  takeLootItem(item) {
    const p = this.player;
    const D = window.GODWARS_DATA;
    if (!p || !item || item.taken) return null;
    let label = null;
    if (item.kind === 'armor') {
      if (item.tier > p.shieldTier) {
        p.shieldTier = item.tier;
        p.maxShield = D.EVO_TIERS[item.tier].maxShield;
        window.SFX.playEvoUpgrade();
      } else {
        window.SFX.playArmorSwap();
      }
      p.shield = p.maxShield;
      label = `ARMOR LV${p.shieldTier}`;
    } else if (item.kind === 'weapon') {
      const wData = D.WEAPONS[item.id];
      const hasIdx = p.weapons.findIndex(w => w && w.id === item.id);
      if (hasIdx >= 0) {
        const wep = p.weapons[hasIdx];
        ['barrel', 'mag', 'optic', 'hopup'].forEach(cat => { wep.attachments[cat] = Math.max(wep.attachments[cat] || 1, item.attTier); });
        this.recalcWeaponAttachmentStats(wep);
        wep.reserve += wep.maxMag * 2;
        wep.mag = wep.maxMag;
        if (item.mythic) wep.isMythicGold = true;
      } else {
        const newWep = {
          id: item.id, data: wData, mag: wData.magSize, maxMag: wData.magSize, reserve: wData.reserveAmmo,
          fireModeIndex: 0, burstRemaining: 0, isMythicGold: item.mythic,
          attachments: { barrel: item.attTier, mag: item.attTier, optic: item.attTier, hopup: item.attTier },
          reloading: false, reloadTimer: 0
        };
        this.recalcWeaponAttachmentStats(newWep);
        newWep.mag = newWep.maxMag;
        p.weapons[p.activeSlot] = newWep;
      }
      p.unarmed = false;
      p.holstered = false;
      this.equipViewmodelWeapon();
      window.SFX.playReload();
      label = `${item.mythic ? '★ ' : ''}${wData.baseName} +LV${item.attTier}`;
    } else if (item.kind === 'ammo') {
      p.weapons.forEach(w => { if (w) w.reserve += w.maxMag * item.n; });
      window.SFX.playReload();
      label = 'AMMO';
    } else if (item.kind === 'heal') {
      p.heals[item.id] = (p.heals[item.id] || 0) + item.n;
      label = `${item.name} ×${item.n}`;
    } else if (item.kind === 'grenade') {
      p.grenadeCounts[item.id] = (p.grenadeCounts[item.id] || 0) + item.n;
      label = `${item.name} ×${item.n}`;
    }
    item.taken = true;
    this.vibrate(10);
    if (label) this.pushPickupFeed(item, label);
    return label;
  }

  isLootSourceEmpty(source) {
    return this.lootItemsOf(source).every(it => it.taken);
  }

  markLootSourceEmpty(source) {
    source.emptied = true;
    if ('pickedUp' in source) {
      source.pickedUp = true;
      if (source.mesh) source.mesh.visible = false;
    }
    if (source.strip && source.strip.material && source.strip.material.color && !source.isDeathBox) {
      try { source.strip.material = source.strip.material.clone(); source.strip.material.color.set(0x334155); } catch (e) {}
    }
  }

  openLootPanel(source, title) {
    if (!source) return;
    const panel = document.getElementById('loot-panel');
    if (!panel) { this.lootItemsOf(source).forEach(it => this.takeLootItem(it)); this.markLootSourceEmpty(source); return; }
    if (this.activeLootSource === source) { this.takeAllLoot(); return; }
    this.activeLootSource = source;
    this.activeLootTitle = title;
    if (!source.opened) {
      source.opened = true;
      if (!source.isDeathBox && !source.isCarePackage && source.lid && source.lid !== source.mesh) {
        source.lid.position.y = 1.65; source.lid.position.z = -0.55; source.lid.rotation.x = -1.1;
      }
    }
    if (!this.forceMobileUI && document.exitPointerLock) document.exitPointerLock();
    this.renderLootPanel();
    panel.classList.remove('hidden');
    window.SFX.playUIClick && window.SFX.playUIClick();
  }

  renderLootPanel() {
    const panel = document.getElementById('loot-panel');
    const src = this.activeLootSource;
    if (!panel || !src) return;
    const items = this.lootItemsOf(src);
    const p = this.player;
    const keyHint = this.forceMobileUI ? '' : '<span class="lp-keys"><kbd>E</kbd> ALL <kbd>ESC</kbd></span>';
    let idx = 0;
    const tiles = items.map((it, i) => {
      if (it.taken) return '';
      idx++;
      const iconKind = it.kind === 'heal' ? it.id : it.kind;
      let note = '';
      if (it.kind === 'armor' && p) note = it.tier > p.shieldTier ? '▲' : (it.tier === p.shieldTier ? '' : '▼');
      if (it.kind === 'weapon' && p && p.weapons.some(w => w && w.id === it.id)) note = '▲';
      return `<button class="lp-tile" data-li="${i}" style="--lc:${it.color}">
        <span class="lp-ico">${this.lootIcon(iconKind)}</span>
        ${it.n > 1 ? `<span class="lp-n">${it.n}</span>` : ''}
        ${note ? `<span class="lp-up${note === '▼' ? ' dn' : ''}">${note}</span>` : ''}
        ${this.forceMobileUI ? '' : `<span class="lp-k">${idx}</span>`}
        <span class="lp-name">${it.name}</span>
      </button>`;
    }).join('');
    panel.innerHTML = `<div class="lp-head"><span class="lp-title">${this.activeLootTitle || 'LOOT'}</span>${keyHint}</div>
      <div class="lp-grid">${tiles}</div>
      <button class="lp-all">TAKE ALL</button>`;
    panel.querySelectorAll('.lp-tile').forEach(btn => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        this.takeLootIndex(parseInt(btn.dataset.li, 10));
      });
    });
    const all = panel.querySelector('.lp-all');
    if (all) all.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.takeAllLoot(); });
  }

  takeLootIndex(i) {
    const src = this.activeLootSource;
    if (!src) return;
    const it = this.lootItemsOf(src)[i];
    if (!it || it.taken) return;
    this.takeLootItem(it);
    if (this.isLootSourceEmpty(src)) this.closeLootPanel(true);
    else this.renderLootPanel();
  }

  // Number key N while panel open -> Nth remaining tile
  takeLootByKey(n) {
    const src = this.activeLootSource;
    if (!src) return false;
    const items = this.lootItemsOf(src);
    let c = 0;
    for (let i = 0; i < items.length; i++) {
      if (items[i].taken) continue;
      c++;
      if (c === n) { this.takeLootIndex(i); return true; }
    }
    return true;
  }

  takeAllLoot() {
    const src = this.activeLootSource;
    if (!src) return;
    const p = this.player;
    for (const it of this.lootItemsOf(src)) {
      if (it.taken) continue;
      // Take-all skips downgrades: lower armor and a weapon that would replace your current gun
      if (it.kind === 'armor' && p && it.tier < p.shieldTier) continue;
      if (it.kind === 'weapon' && p && !p.weapons.some(w => w && w.id === it.id) && !it.mythic) continue;
      this.takeLootItem(it);
    }
    this.closeLootPanel(true);
  }

  closeLootPanel(fromGesture = false) {
    const src = this.activeLootSource;
    this.activeLootSource = null;
    const panel = document.getElementById('loot-panel');
    if (panel) panel.classList.add('hidden');
    if (src && this.isLootSourceEmpty(src)) this.markLootSourceEmpty(src);
    if (fromGesture && !this.forceMobileUI && this.matchActive) {
      const canvas = document.getElementById('game-canvas');
      window.gwSafePointerLock(canvas);
    }
  }

  updateLootPanelRange() {
    const src = this.activeLootSource;
    if (!src || !this.player) return;
    const p = this.player;
    const d = Math.hypot(p.position.x - src.x, p.position.z - src.z);
    if (d > 4.8 || !p.alive || p.knocked) this.closeLootPanel(false);
  }

  // Small Apex-style pickup feed (bottom-right of crosshair) instead of big banners
  pushPickupFeed(item, label) {
    const feed = document.getElementById('pickup-feed');
    if (!feed) return;
    const iconKind = item ? (item.kind === 'heal' ? item.id : item.kind) : 'ammo';
    // Per-frame callers (an ally reviving you, auto-loot) repeat the same text: extend the last row
    // instead of stacking four identical lines.
    const last = feed.lastElementChild;
    if (last && last._gwLabel === label && !last.classList.contains('out')) {
      clearTimeout(last._gwT1); clearTimeout(last._gwT2);
      last._gwT1 = setTimeout(() => last.classList.add('out'), 2200);
      last._gwT2 = setTimeout(() => last.remove(), 2600);
      return;
    }
    const row = document.createElement('div');
    row._gwLabel = label;
    row.className = 'pf-row';
    row.style.setProperty('--lc', (item && item.color) || '#e2e8f0');
    row.innerHTML = `<span class="pf-ico">${this.lootIcon(iconKind)}</span><span>${label}</span>`;
    feed.appendChild(row);
    while (feed.children.length > 4) feed.removeChild(feed.firstChild);
    row._gwT1 = setTimeout(() => row.classList.add('out'), 2200);
    row._gwT2 = setTimeout(() => row.remove(), 2600);
  }

  // Minor notice: tiny text line, no box (used for door/fire-mode/equip chatter)
  pushMinorNotice(text, color = '#e2e8f0') {
    this.pushPickupFeed({ kind: 'note', color }, text);
  }

  applyLootPackage(loot, sourceLabel = 'LOOTED') {
    // Legacy path (take everything at once) now routes through per-item looting
    this.buildLootItems(loot).forEach(it => this.takeLootItem(it));
  }

  updateKillLeader(candidate) {
    if (!candidate || candidate.kills < 2) return;
    if (!this.killLeader || candidate.kills > this.killLeader.kills) {
      const isNew = this.killLeader !== candidate;
      this.killLeader = candidate;
      const hData = window.GODWARS_DATA.HEROES[candidate.heroId] || window.GODWARS_DATA.HEROES.thor;
      this.world.updateChampionBanners(candidate.name, hData.name, candidate.kills);

      if (isNew) {
        this.showBanner(`👑 NEW KILL LEADER: ${candidate.name} (${candidate.kills} KILLS)`, '#fbbf24');
        if (candidate.isPlayer) {
          window.SFX.announce('Attention. You are the new Kill Leader.');
        }
      }
    }
  }

  toggleFullMap() {
    const modal = document.getElementById('fullmap-modal');
    if (modal) modal.classList.toggle('hidden');
  }

  toggleFullscreen() {
    const elem = document.documentElement;
    if (!document.fullscreenElement) {
      if (elem.requestFullscreen) elem.requestFullscreen().catch(() => {});
    } else {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
  }

  returnToLobby() {
    if (this.isOnline && window.NET) { window.NET.leave(); }
    this.isOnline = false;
    this.matchActive = false;
    this.isSpectating = false;
    this._squadSpectate = false;
    if (document.exitPointerLock) document.exitPointerLock();
    document.getElementById('hud-screen').classList.add('hidden');
    document.getElementById('match-end-modal').classList.add('hidden');
    document.getElementById('spectate-bar').classList.add('hidden');
    document.getElementById('inventory-modal').classList.add('hidden');
    document.getElementById('heal-wheel-modal').classList.add('hidden');
    document.getElementById('deathbox-modal').classList.add('hidden');
    this.setFullMapVisible(false);
    this.closeRadial(false);
    document.getElementById('lobby-screen').classList.remove('hidden');
    this.updateLobby3DSquad(null);
    window.SFX.playLobbyMusic();
  }

  // =========================================================================
  // MAIN GAME LOOP (60 FPS)
  // =========================================================================
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    const realDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    let dt = realDt;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - realDt);
      dt = realDt * 0.42;
    }
    this.updateComboMeter(realDt);

    this.fpsFrames++;
    this.fpsTimer += realDt;
    if (this.fpsTimer >= 0.5) {
      const fps = Math.round(this.fpsFrames / this.fpsTimer);
      if (!this._fpsEl) this._fpsEl = document.getElementById('hud-fps');
      if (this._fpsEl) this._fpsEl.textContent = `${fps} FPS`;
      // Keep full visual quality (PostFX & shadows intact); only cap extreme mobile DPR if needed
      // (Resolution is owned by the governor in lobby.js. A second override here fought it: every 2 s
      // the canvas was resized between two pixel ratios = the screen flickered on slower phones.)
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }

    // Render Full-Screen 3D Trio Squad Lobby Stage + Music Beat Visualizer when in Lobby!
    if (!this.matchActive) {
      if (!this._lobbyVizBars) this._lobbyVizBars = document.querySelectorAll('#lobby-music-viz span');
      const vizBars = this._lobbyVizBars;
      if (vizBars && vizBars.length > 0) {
        const spec = window.SFX.getMusicSpectrum();
        for (let i = 0; i < vizBars.length; i++) {
          const val = spec ? (spec[i * 2 + 1] / 255) : (window.SFX.musicEnabled ? (0.25 + Math.abs(Math.sin(now * 0.005 + i)) * 0.5) : 0.1);
          vizBars[i].style.height = `${Math.max(15, Math.round(val * 100))}%`;
        }
      }
      if (this.lobbyScene && this.lobbyCamera) {
        if (this.lobbyStargate) this.lobbyStargate.rotation.z += dt * 0.45;
        if (this.lobbyPedestals) {
          this.lobbyPedestals.forEach((ped, idx) => {
            if (idx === 0) ped.charMount.rotation.y = this.lobbyOrbitYaw + Math.sin(now * 0.0008) * 0.25;
            ped.charMount.children.forEach(ch => {
              if (ch.userData && ch.userData.mixer) ch.userData.mixer.update(dt);
              // squad on the pedestals holds their guns in the idle rifle stance (breathing, bladed
              // hips) instead of standing in the GLB's stiff bind pose; centre = your primary
              if (window.HeroAnim && window.HeroAnim.findRig(ch)) {
                const lo = this.selectedLoadout || [];
                const wid = idx === 0 ? (lo[0] || 'm4a1') : (idx === 1 ? 'ak47' : 'kriss');
                window.HeroAnim.drive(ch, { grounded: true, reload: -1, melee: -1, weaponId: wid === 'dual_kriss' ? 'kriss' : wid }, dt);
              }
            });
          });
        }
        if (this.lobbyMotes) { this.lobbyMotes.rotation.y += 0.0009; this.lobbyMotes.position.y = Math.sin(now * 0.0003) * 0.15; }
        // heroes/GLBs attach asynchronously: refresh shadow flags only on early boot ticks instead of forever
        this._lobbyShadowTick = (this._lobbyShadowTick || 0) + 1;
        if (this._lobbyShadowTick === 1 || this._lobbyShadowTick === 30 || this._lobbyShadowTick === 90 || this._lobbyShadowTick === 180) {
          this.lobbyScene.traverse(o => { if (o.isMesh && o.material && !o.material.transparent) { o.castShadow = true; o.receiveShadow = true; } });
        }
        if (this.post) { if (this.applyLobbyGrade) this.applyLobbyGrade(); else { this.post.params.exposure = 0.64; this.post.params.bloom = 0.4; } if (this.lobbyShafts) this.lobbyShafts.forEach(sh => { sh.material.opacity = this.post.enabled ? 0.012 : 0.035; }); this.post.render(this.lobbyScene, this.lobbyCamera); } else this.renderer.render(this.lobbyScene, this.lobbyCamera);
      }
      return;
    }

    this.matchTime += dt;
    this.updateDropship(dt);

    if (!this.isFiringRange && !this.isClassicMode) {
      this.carePackageTimer -= dt;
      if (this.carePackageTimer <= 0 && this.world.carePackages.length < 4) {
        this.carePackageTimer = window.GODWARS_DATA.MATCH_CONFIG.carePackageInterval;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * (this.ringRadius * 0.65);
        const cx = this.ringCenter.x + Math.cos(a) * r;
        const cz = this.ringCenter.z + Math.sin(a) * r;
        this.world.spawnCarePackage(cx, cz);
        this.showBanner('📦 ODIN CARE PACKAGE INCOMING (MYTHIC LV5 RED RUNE & GOLD WEAPON)!', '#f43f5e');
        window.SFX.announce('Care package incoming.');
      }
    }

    if (this.isSpectating) {
      this.updateSpectatorCamera(dt);
    } else {
      this.updatePlayer(dt);
    }

    if (window.GWPerf && this.world && ((this._gwCullTick = (this._gwCullTick || 0) + 1) % 10 === 0)) {
      const LOOT_RANGE = { low: 55, medium: 70, high: 95, ultra: 130 };
      window.GWPerf.cullInteractables(this.world, this.camera.position, LOOT_RANGE[this.qualityPreset] || 95);
      window.GWPerf.botShadowLOD(this.bots, this.camera.position);
      const DETAIL = { low: 75, medium: 110, high: 150, ultra: 220 }; // small props pop at <6 px on a phone screen
      const fogFar = this.scene.fog && this.scene.fog.far ? this.scene.fog.far : this.camera.far;
      window.GWPerf.updateDetailLOD(this.scene, this.camera.position, (DETAIL[this.qualityPreset] || 140) * (this._govDetail || 1), fogFar * 1.02);
    }
    this.bots.forEach(bot => bot.update(dt, this.matchTime));
    if (window.HeroAnim) window.HeroAnim.updateActors(this, dt); // procedural bodies, vocals, death falls
    this.combat.update(dt);
    if (!this.isFiringRange && !this.isClassicMode) {
      this.updateStormRing(dt);
    } else if (this.isFiringRange) {
      this.world.updateRingVisual(0, 0, this.world.islandRadius, this.matchTime, dt);
    }
    if (this.world && this.world.updateNearGrass && this.camera) this.world.updateNearGrass(this.camera.getWorldPosition(this._ngCam || (this._ngCam = new THREE.Vector3())), this.matchTime);
    // P0-3: Follow Player with Texel-Snapped Tight Directional Sun Shadow Camera (Crisp, Zero Shadow Shimmer!)
    if (this.world && this.world.sunLight && this.player) {
      const pp = this.player.position;
      const sx = Math.round(pp.x * 0.5) * 2;
      const sy = Math.round(pp.y * 0.5) * 2;
      const sz = Math.round(pp.z * 0.5) * 2;
      if (this._sunSnapX !== sx || this._sunSnapY !== sy || this._sunSnapZ !== sz) {
        this._sunSnapX = sx; this._sunSnapY = sy; this._sunSnapZ = sz;
        this.world.sunLight.position.set(sx + 55, sy + 92, sz + 48);
        this.world.sunLight.target.position.set(sx, sy, sz);
        this.world.sunLight.target.updateMatrixWorld();
      }
    }
    this.updateHUD(dt);
    // Throttle 2D Canvas minimap redraw to 15Hz (66ms) — saves ~75% Canvas 2D main-thread work!
    if (!this._lastMinimapDraw || now - this._lastMinimapDraw >= 66) {
      this._lastMinimapDraw = now;
      this.drawMinimap();
    }

    if (this.post) { this.post.params.exposure = 0.88; this.post.params.bloom = 0.55; this.post.render(this.scene, this.camera); } else this.renderer.render(this.scene, this.camera);
  }

  updateSpectatorCamera(dt) {
    this.updateSquadRespawn();
    if (!this.isSpectating) return;
    const aliveBots = this.bots.filter(b => b.alive && (!this._squadSpectate || b.isAlly));
    if (aliveBots.length === 0) return;
    const target = aliveBots[this.spectateIndex % aliveBots.length];
    const camPos = target.position.clone().add(new THREE.Vector3(0, 3.6, 6.5));
    this.camera.position.lerp(camPos, Math.min(1, dt * 8));
    this.camera.lookAt(target.position.clone().add(new THREE.Vector3(0, 1.4, 0)));
    this.viewmodelHolder.visible = false;

    const specNameEl = document.getElementById('spectate-target-name');
    if (specNameEl) {
      const respawnTxt = this._squadSpectate && specNameEl.dataset.respawn ? ` • ${specNameEl.dataset.respawn}` : '';
      const specTxt = `SPECTATING: ${target.name} (${target.heroId.toUpperCase()}) • ${target.kills} KILLS${respawnTxt}`;
      if (specNameEl.textContent !== specTxt) specNameEl.textContent = specTxt;
    }
  }

  updateDropship(dt) {
    if (!this.dropship) return;
    const speed = window.GODWARS_DATA.MATCH_CONFIG.dropshipSpeed;
    this.dropship.position.addScaledVector(this.dropshipDir, speed * dt);

    // Pulse the Titan Warship's 6 plasma engine plumes
    if (this.dropship.userData && this.dropship.userData.plumes) {
      const pulse = 0.88 + Math.sin(this.matchTime * 18) * 0.16;
      for (const pl of this.dropship.userData.plumes) {
        pl.scale.set(1, 1, pulse);
      }
    }

    if (this.player && this.player.inDropship) {
      // Position hero standing inside the open rear hangar bay ramp looking out over Asgard!
      const rampX = this.dropship.position.x - this.dropshipDir.x * 34;
      const rampY = this.dropship.position.y - 3.9;
      const rampZ = this.dropship.position.z - this.dropshipDir.z * 34;
      this.player.position.set(rampX, rampY, rampZ);

      if (this.player.thirdPersonMesh) {
        this.player.thirdPersonMesh.visible = true;
        this.player.thirdPersonMesh.position.set(rampX, rampY, rampZ);
        this.player.thirdPersonMesh.rotation.set(0, Math.atan2(-this.dropshipDir.x, -this.dropshipDir.z), 0);
        if (this.player.diveTrail) this.player.diveTrail.visible = false;
        if (window.HeroAnim) window.HeroAnim.drive(this.player.thirdPersonMesh, { grounded: true, noGun: true, reload: -1, melee: -1 }, dt);
      }

      // Cinematic third-person camera behind & above the open Titan Warship hangar bay
      const camBack = 58;
      const camUp = 15;
      this.camera.position.set(
        this.dropship.position.x - this.dropshipDir.x * camBack,
        this.dropship.position.y + camUp,
        this.dropship.position.z - this.dropshipDir.z * camBack
      );
      this.camera.lookAt(
        this.dropship.position.x + this.dropshipDir.x * 18,
        this.dropship.position.y - 8,
        this.dropship.position.z + this.dropshipDir.z * 18
      );
      this.viewmodelHolder.visible = false;

      if (Math.hypot(this.dropship.position.x, this.dropship.position.z) > 265 && this.matchTime > 11) {
        this.launchFromDropship();
      }
    } else if (!this.isSpectating) {
      this.viewmodelHolder.visible = !!(this.player && this.player.alive && !this.player.skydiving && !this.player.knocked);
    }
  }

  /** Interrupt an in-progress heal (shooting, swapping, melee, knocked, death). */
  cancelHealing() {
    const p = this.player;
    if (!p || !(p.healTimer > 0)) return;
    p.healTimer = 0;
    p.healingType = null;
    if (window.SFX && window.SFX.healCancel && this._healSfx) window.SFX.healCancel(this._healSfx);
    this._healSfx = null;
  }

  /** Feed the procedural third-person body (js/anim.js) from the player's state. */
  driveThirdPersonBody(dt) {
    const p = this.player, m = p && p.thirdPersonMesh;
    if (!m) return;
    m.visible = true;
    if (p.diveTrail) p.diveTrail.visible = false;
    m.position.copy(p.position);
    m.rotation.set(0, p.yaw + Math.PI, 0);
    m.scale.set(1, 1, 1);
    const wep = p.weapons && p.weapons[p.activeSlot];
    const rl = wep && wep.reloading ? Math.max(0, Math.min(1, 1 - wep.reloadTimer / Math.max(0.1, wep._rlTotal || wep.data.reloadTime || 2))) : -1;
    const healing = p.healTimer > 0 && p.healingType;
    const firingNow = !!(this.isFiring || (p._lastShotAt && (performance.now() - p._lastShotAt) < 380));
    if (window.HeroAnim) {
      window.HeroAnim.drive(m, {
        heroId: p.heroId,
        grounded: p.onGround || p.ziplining,
        sprint: p.isSprinting && !firingNow, slide: p.isSliding, crouch: p.isCrouching, ads: p.isADS,
        knocked: p.knocked, reload: rl,
        heal: healing ? p.healingType : null,
        healT: healing ? Math.max(0, Math.min(1, 1 - p.healTimer / Math.max(0.1, p.healDuration || 1))) : 0,
        melee: p.meleeTimer > 0 ? 1 - p.meleeTimer / (p._meleeDur || 0.36) : -1,
        aimPitch: p.pitch, noGun: !!p.holstered, weaponId: wep && wep.id, fired: !!this._tpFired, firing: firingNow
      }, dt);
    }
    this._tpFired = false;
  }

  /** Damage vocals, knock scream, heal-cancel on knock, and death-state reset after a respawn. */
  updatePlayerBodyEvents(dt) {
    const p = this.player;
    if (p._deathCamT != null) {
      // respawned (online arena) -> stand the body back up
      p._deathCamT = null;
      if (window.HeroAnim && p.thirdPersonMesh) window.HeroAnim.resetDeath(p.thirdPersonMesh);
    }
    const hpNow = (p.hp || 0) + (p.shield || 0) + (p.knocked ? (p.knockedHp || 0) : 0);
    if (p.knocked && !p._vKnocked) {
      this.cancelHealing();
      if (window.SFX && window.SFX.playVoice) window.SFX.playVoice('knock', { hero: p.heroId });
      p._vAt = performance.now() * 0.001;
    } else if (p._vHp != null && hpNow < p._vHp - 0.5) {
      const now = performance.now() * 0.001, dmg = p._vHp - hpNow;
      if (window.SFX && window.SFX.playVoice && now - (p._vAt || 0) > 0.7 && (dmg >= 4 || Math.random() < 0.2)) {
        p._vAt = now;
        window.SFX.playVoice(dmg > 30 ? 'hurtBig' : 'hurt', { hero: p.heroId, vol: 0.7 });
      }
      const rig = p.thirdPersonMesh && p.thirdPersonMesh.userData.gwRig;
      if (rig) { rig.st.flinchV += 4 + Math.min(6, dmg * 0.15); rig.st.flinchDir = 1; }
    }
    p._vKnocked = !!p.knocked;
    p._vHp = hpNow;
  }

  /** Player eliminated: third-person body falls, camera pulls back and slowly orbits it. */
  updateDeathCamera(dt) {
    const p = this.player, m = p.thirdPersonMesh;
    if (!m) return;
    if (p._deathCamT == null) {
      p._deathCamT = 0;
      this.cancelHealing();
      m.position.copy(p.position);
      m.rotation.set(0, p.yaw + Math.PI, 0);
      m.visible = true;
      if (window.HeroAnim) window.HeroAnim.startDeath(p);
      if (window.SFX && window.SFX.playVoice) window.SFX.playVoice('death', { hero: p.heroId });
      this._deathOrbit = p.yaw;
      if (this.mouseDown) this.mouseDown = false;
    }
    p._deathCamT += dt;
    m.visible = true;
    if (window.HeroAnim) window.HeroAnim.drive(m, { grounded: true, noGun: true, reload: -1, melee: -1 }, dt);
    if (this.viewmodelHolder) this.viewmodelHolder.visible = false;
    if (this.fpKnockShield) this.fpKnockShield.visible = false;
    if (window.ViewAnim && window.ViewAnim.st && window.ViewAnim.st.heal) window.ViewAnim.st.heal.root.visible = false;
    this._deathOrbit += dt * 0.32;
    const k = Math.min(1, p._deathCamT / 1.4);
    const ease = k * k * (3 - 2 * k);
    const dist = 2.6 + ease * 2.2, h = 1.5 + ease * 1.6;
    const desired = new THREE.Vector3(
      p.position.x + Math.sin(this._deathOrbit) * dist,
      p.position.y + h,
      p.position.z + Math.cos(this._deathOrbit) * dist
    );
    if (p._deathCamT < dt * 1.5) this.camera.position.copy(desired);
    else this.camera.position.lerp(desired, Math.min(1, dt * 4));
    this.camera.lookAt(p.position.x, p.position.y + 0.45, p.position.z);
  }

  updatePlayer(dt) {
    const p = this.player;
    if (p && !p.alive && !p.inDropship) { this.updateDeathCamera(dt); return; }
    if (!p || !p.alive || p.inDropship) return;
    this.updatePlayerBodyEvents(dt);

    if (p.tacticalCooldown > 0) p.tacticalCooldown = Math.max(0, p.tacticalCooldown - dt);
    if (p.slideCooldown > 0) p.slideCooldown = Math.max(0, p.slideCooldown - dt);
    if (p.ultBuffTimer > 0) p.ultBuffTimer = Math.max(0, p.ultBuffTimer - dt);
    if (p.cloakTimer > 0) p.cloakTimer = Math.max(0, p.cloakTimer - dt);
    if (p.slowTimer > 0) p.slowTimer = Math.max(0, p.slowTimer - dt);
    if (p.flashBlindTimer > 0) p.flashBlindTimer = Math.max(0, p.flashBlindTimer - dt);
    if (p.finisherTimer > 0) p.finisherTimer = Math.max(0, p.finisherTimer - dt);
    if (p.inspectTimer > 0) p.inspectTimer = Math.max(0, p.inspectTimer - dt);
    if (p.meleeTimer > 0) p.meleeTimer = Math.max(0, p.meleeTimer - dt);

    p.ultCharge = Math.min(100, p.ultCharge + dt * (this.isFiringRange && !this.isOnline ? 15 : 1.6));

    // Lv4 Gold Extended Mag Automatic Holstered Weapon Reload!
    const holsteredIdx = p.activeSlot === 0 ? 1 : 0;
    const holsteredWep = p.weapons[holsteredIdx];
    if (holsteredWep && holsteredWep.attachments.mag >= 4 && holsteredWep.mag < holsteredWep.maxMag && holsteredWep.reserve > 0) {
      p.holsteredReloadTimer += dt;
      if (p.holsteredReloadTimer >= 3.5) {
        p.holsteredReloadTimer = 0;
        const need = holsteredWep.maxMag - holsteredWep.mag;
        const take = Math.min(need, holsteredWep.reserve);
        holsteredWep.mag += take;
        holsteredWep.reserve -= take;
        window.SFX.playReload();
        this.showBanner(`GOLD MAG AUTO-RELOADED: ${holsteredWep.data.divineName}`, '#fbbf24');
      }
    }

    // Complete 4-Tier Apex Healing Cast
    if (p.healTimer > 0) {
      p.healTimer -= dt;
      if (p.healTimer <= 0) {
        const hItem = window.GODWARS_DATA.HEAL_ITEMS[p.healingType];
        if (hItem && (p.heals[p.healingType] > 0 || this.isFiringRange)) {
          if (!this.isFiringRange || this.isOnline) p.heals[p.healingType]--;
          if (hItem.shieldRestore > 0) {
            p.shield = Math.min(p.maxShield, p.shield + hItem.shieldRestore);
          }
          if (hItem.hpRestore > 0) {
            p.hp = Math.min(p.maxHp, p.hp + hItem.hpRestore);
          }
          if (window.SFX.healFinish && this._healSfx) window.SFX.healFinish(this._healSfx); else window.SFX.playEvoUpgrade();
          this._healSfx = null;
          this.showBanner(`${hItem.name.toUpperCase()} COMPLETE!`, hItem.color);
        }
        p.healingType = null;
      }
    }

    let moveForward = 0;
    let moveRight = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) moveForward += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) moveForward -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) moveRight += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) moveRight -= 1;

    if (this.touchMove.active) {
      moveRight += this.touchMove.dx;
      moveForward -= this.touchMove.dy;
    } else if (this.autoSprintLocked) {
      moveForward = 1;
    }

    // BATCH 6: Apex Mobile Magnetic Aim Assist
    this.applyMobileAimAssist(dt);

    const inputLen = Math.hypot(moveForward, moveRight);
    if (inputLen > 1) {
      moveForward /= inputLen;
      moveRight /= inputLen;
    }

    const forwardVec = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const rightVec = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const wishDir = new THREE.Vector3()
      .addScaledVector(forwardVec, moveForward)
      .addScaledVector(rightVec, moveRight);

    // 1. Bifrost Zipline Riding Physics
    if (p.ziplining && p.activeZipline) {
      const z = p.activeZipline;
      const totalLen = z.start.distanceTo(z.end);
      const zipSpeed = 24 / Math.max(1, totalLen);
      p.ziplineT += p.ziplineDir * zipSpeed * dt;

      if (p.ziplineT >= 1 || p.ziplineT <= 0) {
        this.detachFromZipline(true);
      } else {
        p.position.lerpVectors(z.start, z.end, p.ziplineT);
        p.position.y -= 1.65;
      }
    } else if (p.skydiving) {
      // 2. Apex Legends-Style 3rd-Person Skydive + Mythological Divine Wings Parachute Slowdown (< 68m!)
      p._skydiveLaunchT = (p._skydiveLaunchT || 0) + dt;
      const lookDir = new THREE.Vector3(-Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch)).normalize();
      const diveFactor = Math.max(0, -lookDir.y);
      const groundY = this.world.getGroundHeight(p.position.x, p.position.z, p.position.y);
      const altAboveGround = Math.max(0, p.position.y - groundY);

      // Auto-deploy Divine God Wings at 68m altitude (or manual Space below 115m) for PUBG-style slow controlled landing!
      if (!p.chuteDeployed && (altAboveGround <= 68 || (altAboveGround <= 115 && this.keys['Space']))) {
        p.chuteDeployed = true;
        if (p.divineWings) { p.divineWings.visible = true; p.divineWings.userData.open = 0; }
        if (window.SFX && window.SFX.playJumpPad) window.SFX.playJumpPad();
        this.showBanner('DIVINE WINGS DEPLOYED • GLIDE TO YOUR LANDING ZONE', '#fde047');
      }

      const flareK = p.chuteDeployed ? 0.92 : (altAboveGround < 22 ? (1 - altAboveGround / 22) : 0);
      const horizSpeed = p.chuteDeployed ? (13.5 + diveFactor * 4.5) : ((24 + diveFactor * 20) * (1 - flareK * 0.45));
      const fallSpeed = p.chuteDeployed ? (6.2 + diveFactor * 2.2) : ((10.5 + diveFactor * 16.5) * (1 - flareK * 0.42));
      p.position.x += lookDir.x * horizSpeed * dt;
      p.position.z += lookDir.z * horizSpeed * dt;
      p.position.y -= fallSpeed * dt;
      const airSpeed = Math.hypot(horizSpeed, fallSpeed);

      if (p.thirdPersonMesh) {
        p.thirdPersonMesh.visible = true;
        p.thirdPersonMesh.position.copy(p.position);
        const targetPitch = p.chuteDeployed ? 0.14 : ((0.82 + diveFactor * 0.42) * (1 - flareK * 0.72));
        const bankRoll = (moveRight || 0) * (p.chuteDeployed ? -0.22 : -0.45);
        if (p.skydiveEmoteTimer > 0 && !p.chuteDeployed) {
          p.skydiveEmoteTimer -= dt;
          p.thirdPersonMesh.rotation.set(targetPitch + p.skydiveEmoteTimer * 5.2, p.yaw + Math.PI + p.skydiveEmoteTimer * 7.5, p.skydiveEmoteTimer * 4.0);
        } else {
          p.thirdPersonMesh.rotation.set(targetPitch, p.yaw + Math.PI, bankRoll);
        }
        if (p.diveTrail) {
          p.diveTrail.visible = !p.chuteDeployed && flareK < 0.75;
          const pulse = 0.85 + Math.sin(this.matchTime * 24) * 0.22;
          p.diveTrail.scale.set(1, (0.75 + diveFactor * 0.65) * pulse, 1);
        }
        if (p.divineWings && p.chuteDeployed) {
          p.divineWings.visible = true;
          window.ModelFactory.animateGlideWings(p.divineWings, this.matchTime, dt, moveRight || 0);
        }
        if (window.HeroAnim) {
          window.HeroAnim.drive(p.thirdPersonMesh, { heroId: p.heroId, skydive: !p.chuteDeployed, glide: !!p.chuteDeployed, skyBank: moveRight || 0, grounded: false, noGun: true, reload: -1, melee: -1 }, dt);
        }
      }

      // Live Apex Skydive Altimeter & Airspeed HUD
      const skyHud = document.getElementById('hud-skydive-telemetry');
      if (skyHud) {
        skyHud.classList.remove('hidden');
        const altEl = document.getElementById('sky-alt-val');
        const spdEl = document.getElementById('sky-spd-val');
        if (altEl) altEl.textContent = `${Math.max(0, Math.round(altAboveGround))}m${p.chuteDeployed ? ' 🪽' : ''}`;
        if (spdEl) spdEl.textContent = `${Math.round(airSpeed * 4.2)} km/h`;
      }

      if (p.position.y <= groundY) {
        p.position.y = groundY;
        p.skydiving = false;
        p.chuteDeployed = false;
        p.onGround = true;
        p.velocity.set(0, 0, 0);
        if (p.diveTrail) p.diveTrail.visible = false;
        if (p.divineWings) p.divineWings.visible = false;
        if (p.thirdPersonMesh) p.thirdPersonMesh.visible = false;
        if (skyHud) skyHud.classList.add('hidden');
        if (window.SFX && window.SFX.playLand) window.SFX.playLand('stone', 0.85);
      }
    } else if (p.finisherTimer <= 0) {
      if (p.thirdPersonMesh) p.thirdPersonMesh.visible = false;
      const skyHud = document.getElementById('hud-skydive-telemetry');
      if (skyHud && !skyHud.classList.contains('hidden')) skyHud.classList.add('hidden');

      // 3. Ground / Air / Slide / Valkyrie Jetpack Movement + Batch 2 Perk Modifiers
      const hData = window.GODWARS_DATA.HEROES[p.heroId];
      p.isCrouching = !p.knocked && !p.isSliding && p.onGround && !!(this.keys['KeyC'] || this.keys['ControlLeft']);
      p.isSprinting = !p.knocked && !p.isCrouching && !(p.healTimer > 0) && (this.keys['ShiftLeft'] || this.touchMove.dy < -0.75 || this.autoSprintLocked) && moveForward > 0.3 && !p.isADS;

      const perkSpeed = 1 + ((p.perks && p.perks.speedBonus) || 0);
      let speed = (p.knocked ? 2.2 : 7.8) * (hData.speedMult || 1.0) * perkSpeed;
      if (p.isSprinting) speed *= 1.38;
      if (p.isADS) speed *= 0.72;
      if (p.isCrouching) speed *= 0.55;
      if (p.healTimer > 0) speed *= 0.55; // can move while healing, just slower
      if (p.cloakTimer > 0) speed *= 1.3;
      if (p.slowTimer > 0) speed *= 0.6;

      if (p.isSliding) {
        p.slideTimer -= dt;
        const perkSlide = 1 + ((p.perks && p.perks.slideBoostBonus) || 0);
        const slideMult = (p.heroId === 'loki' ? 1.78 : 1.58) * perkSlide;
        speed = 8.2 * slideMult;
        if (p.slideTimer <= 0) p.isSliding = false;
      }

      if (p.heroId === 'thor' && (p.isSprinting || p.isSliding)) {
        p.thunderCharge = Math.min(100, p.thunderCharge + 35 * dt);
      }

      if (p.wallJumpCd && p.wallJumpCd > 0) p.wallJumpCd = Math.max(0, p.wallJumpCd - dt);
      if (p.momentumBoost && p.momentumBoost > 0) {
        p.position.x += p.momentumDir.x * p.momentumBoost * dt;
        p.position.z += p.momentumDir.z * p.momentumBoost * dt;
        p.momentumBoost = Math.max(0, p.momentumBoost - (p.onGround ? 26 : 9) * dt);
      }

      if (p.holstered) speed *= 1.16;

      p.position.x += wishDir.x * speed * dt;
      p.position.z += wishDir.z * speed * dt;

      if (p.heroId === 'valkyrie' && !p.onGround && this.keys['Space'] && p.jetpackFuel > 0) {
        p.velocity.y = Math.min(9.5, p.velocity.y + 38 * dt);
        p.jetpackFuel = Math.max(0, p.jetpackFuel - 34 * dt);
      } else if (p.onGround) {
        p.jetpackFuel = Math.min(100, p.jetpackFuel + 28 * dt);
      }

      p.velocity.y -= 25 * dt;
      p.position.y += p.velocity.y * dt;

      const preX = p.position.x;
      const preZ = p.position.z;
      const col = this.world.resolveHorizontalCollision(p.position.x, p.position.z, p.position.y, 0.48);
      const pushX = col.x - preX;
      const pushZ = col.z - preZ;
      if (Math.hypot(pushX, pushZ) > 0.004) {
        p.wallContactNormal = new THREE.Vector3(pushX, 0, pushZ).normalize();
      } else {
        p.wallContactNormal = null;
      }
      p.position.x = col.x;
      p.position.z = col.z;

      // Apex Ledge Mantle / Wall-Climb + Super-Glide Physics
      if (!p.onGround && moveForward > 0.25 && (this.keys['Space'] || p.velocity.y > -6)) {
        const ledgeY = this.world.findClimbableLedge(p.position.x, p.position.y, p.position.z, forwardVec);
        if (ledgeY !== null && p.position.y < ledgeY) {
          p.position.y = Math.min(ledgeY, p.position.y + 11.5 * dt);
          p.velocity.y = Math.max(0, p.velocity.y);
          if (Math.abs(p.position.y - ledgeY) < 0.35) {
            p.position.y = ledgeY;
            if (window.SFX && window.SFX.playMantle) window.SFX.playMantle(this.world.surfaceAt(p.position.x, p.position.z, ledgeY));
            p.position.x += forwardVec.x * 0.55;
            p.position.z += forwardVec.z * 0.55;
            p.onGround = true;
            // Apex Super-Glide burst if holding Crouch/Slide at top of mantle!
            if (this.keys['KeyC'] || this.keys['ShiftLeft']) {
              p.momentumBoost = 16.0;
              p.momentumDir = forwardVec.clone();
            }
          }
        }
      }

      const groundY = this.world.getGroundHeight(p.position.x, p.position.z, p.position.y);
      if (p.position.y <= groundY) {
        if (!p.onGround && p.velocity.y < -5.5) {
          p.landingDip = Math.min(0.18, Math.abs(p.velocity.y) * 0.011);
        }
        if (!p.onGround && p.velocity.y < -3 && !p.skydiving && window.SFX && window.SFX.playLand) {
          window.SFX.playLand(this.world.surfaceAt(p.position.x, p.position.z, groundY), Math.min(1, (-p.velocity.y - 3) / 18));
          if (p.velocity.y < -15 && window.SFX.playVoice) window.SFX.playVoice('land', { hero: p.heroId });
          p._stepAcc = 0;
        }
        if (p.isSliding && groundY < (p.prevGroundY || 0) - 0.01) {
          p.slideTimer = Math.min(1.1, p.slideTimer + dt * 0.8);
        }
        p.prevGroundY = groundY;
        p.position.y = groundY;
        p.velocity.y = 0;
        p.onGround = true;
      } else {
        p.onGround = false;
      }
      if (p.landingDip > 0) {
        p.landingDip = Math.max(0, p.landingDip - dt * 0.85);
      }
      this.updateFootsteps(dt);
      this.updateLootPanelRange();

      for (const pad of this.world.jumpPads) {
        if (Math.hypot(p.position.x - pad.x, p.position.z - pad.z) < pad.radius && p.position.y < 1.5) {
          p.velocity.y = 21.5;
          p.onGround = false;
          window.SFX.playJumpPad();
          this.showBanner('BIFROST JUMP PAD LAUNCH!', '#38bdf8');
        }
      }
    }

    // First-Person Knockdown Shield Visibility when Player is Knocked & Holding ADS!
    if (this.fpKnockShield) {
      const showKd = p.knocked && p.isADS && p.knockdownShieldHp > 0;
      // knocked always uses the third-person camera now -> show the shield dome on the body
      const kdBody = p.thirdPersonMesh && p.thirdPersonMesh.userData.kdShield;
      this.fpKnockShield.visible = showKd && !kdBody;
      if (kdBody) kdBody.visible = showKd;
      if (showKd) {
        const tierInfo = window.GODWARS_DATA.EVO_TIERS[p.shieldTier] || window.GODWARS_DATA.EVO_TIERS[2];
        this.fpKnockShield.material.color.setHex(tierInfo.hex);
        if (kdBody) kdBody.material.color.setHex(tierInfo.hex);
      }
    }

    const speedLinesEl = document.getElementById('speed-lines-overlay');
    if (speedLinesEl) {
      const highSpeed = p.skydiving || p.isSliding || p.ziplining || Math.abs(p.velocity.y) > 13;
      speedLinesEl.classList.toggle('active', highSpeed);
    }

    // Camera Positioning: 3rd-Person Skydive / 3rd-Person Over-The-Shoulder Action Mode / 1st-Person FPS!
    if (p.skydiving) {
      // (trail visibility is owned by the skydive update: forcing it on here drew the dive trail as a
      // vertical light pillar through the body once the wings were out)
      const camBack = new THREE.Vector3(Math.sin(p.yaw) * 6.2, 3.2, Math.cos(p.yaw) * 6.2);
      this.camera.position.copy(p.position).add(camBack);
      this.camera.rotation.set(p.pitch - 0.18, p.yaw, 0, 'YXZ');
      this.viewmodelHolder.visible = false;
    } else if (this.thirdPersonMode || p.knocked) {
      // 3rd-person over-the-shoulder camera. Knocked (DBNO) always forces it so you see the
      // crawling body; the chosen mode (thirdPersonMode) is untouched, so revive returns to it.
      this.driveThirdPersonBody(dt);
      const kn = p.knocked ? 1 : 0;
      p._tpPivot = (p._tpPivot == null ? 1.75 : p._tpPivot) + (((kn ? 0.95 : p.isSliding ? 1.2 : p.isCrouching ? 1.35 : 1.75)) - (p._tpPivot == null ? 1.75 : p._tpPivot)) * Math.min(1, dt * 8);
      const shoulderDist = kn ? 2.45 : p.isADS ? 2.15 : 3.35;
      const headPivot = new THREE.Vector3(p.position.x, p.position.y + p._tpPivot, p.position.z);
      const sideK = kn ? 0.42 : 0.68;
      const rightOff = new THREE.Vector3(Math.cos(p.yaw) * sideK, 0, -Math.sin(p.yaw) * sideK);
      const backOff = new THREE.Vector3(Math.sin(p.yaw) * shoulderDist, (kn ? 0.55 : p.isSliding ? 0.15 : 0.32) - p.pitch * 1.1, Math.cos(p.yaw) * shoulderDist);
      const desiredCam = headPivot.clone().add(rightOff).add(backOff);

      // P1-1 FIXED: O(1) DDA Spatial-Grid 3rd-Person Camera Wall-Collision (0 allocations vs 4,500 Box3 allocs/frame!)
      const camDir = desiredCam.clone().sub(headPivot);
      let camDist = camDir.length();
      if (camDist > 0.1) {
        camDir.normalize();
        const hitDist = this.world.raycastSolids(headPivot.x, headPivot.y, headPivot.z, camDir.x, camDir.y, camDir.z, camDist);
        if (hitDist < camDist) camDist = Math.max(0.55, hitDist - 0.35);
        desiredCam.copy(headPivot).addScaledVector(camDir, camDist);
      }
      this.camera.position.copy(desiredCam);
      const targetRoll = p.isSliding ? -0.08 : 0;
      p.camRoll = (p.camRoll || 0) + (targetRoll - (p.camRoll || 0)) * Math.min(1, dt * 14);
      this.camera.rotation.set(p.pitch * 0.85, p.yaw, p.camRoll, 'YXZ');
      this.viewmodelHolder.visible = false;
    } else {
      if (p.thirdPersonMesh) p.thirdPersonMesh.visible = false;
      const eyeTarget = p.knocked ? 0.65 : p.isSliding ? 0.92 : p.isCrouching ? 1.2 : 1.68;
      p._eyeH = p._eyeH == null ? eyeTarget : p._eyeH + (eyeTarget - p._eyeH) * Math.min(1, dt * 12);
      const eyeHeight = p._eyeH - (p.landingDip || 0);
      const targetRoll = p.isSliding ? -0.115 : (p.wallJumpCd > 0.3 ? 0.095 : 0);
      p.camRoll = (p.camRoll || 0) + (targetRoll - (p.camRoll || 0)) * Math.min(1, dt * 14);
      // BATCH 9: Dynamic Micro Camera Shake on Explosions/Kills/Hits
      let shakeX = 0, shakeY = 0;
      if (this.camShake > 0.002) {
        shakeX = (Math.random() - 0.5) * this.camShake * 0.25;
        shakeY = (Math.random() - 0.5) * this.camShake * 0.25;
        this.camShake = Math.max(0, this.camShake - dt * 1.4);
      }
      this.camera.position.set(p.position.x + shakeX, p.position.y + eyeHeight + shakeY, p.position.z);
      this.camera.rotation.set(p.pitch, p.yaw, p.camRoll, 'YXZ');
      this.viewmodelHolder.visible = !p.knocked;

      // BATCH 7: Glowing Slide Friction Sparks behind boots when Apex Sliding!
      if (p.isSliding && Math.random() < 0.35 && this.combat) {
        this.combat.spawnImpactSparks(p.position.clone().add(new THREE.Vector3(0, 0.15, 0)), 0x38bdf8, 1);
      }
    }

    // Apply Optic Attachment Zoom Multiplier + Euphoria Style FOV Kick!
    const wep = p.weapons[p.activeSlot];
    const opticTier = window.GODWARS_DATA.ATTACHMENTS.optic.tiers[wep.attachments.optic || 0];
    const adsTargetFov = (wep.data.adsFov || 55) * opticTier.zoomMult;
    const baseTargetFov = p.isADS && !p.knocked ? adsTargetFov : (p.isSprinting || p.isSliding || p.ziplining || p.skydiving ? this.fov + 10 : this.fov);
    const targetFov = baseTargetFov + (this.fovKick || 0);
    const nextFov = this.camera.fov + (targetFov - this.camera.fov) * Math.min(1, dt * 14);
    if (Math.abs(nextFov - this.camera.fov) > 0.015) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    // Scoped sniper ADS: full-screen scope reticle instead of staring down the inside of the tube.
    const scoped = !!(p.isADS && !p.knocked && wep.id === 'sniper' && !this.thirdPersonMode && this.camera.fov < adsTargetFov + 8);
    if (scoped !== this._scopedADS) {
      this._scopedADS = scoped;
      let sc = document.getElementById('hud-scope-overlay');
      if (!sc) {
        sc = document.createElement('div');
        sc.id = 'hud-scope-overlay';
        sc.setAttribute('aria-hidden', 'true');
        sc.innerHTML = '<div class="scope-lens"><i class="scope-h"></i><i class="scope-v"></i><i class="scope-dot"></i></div>';
        const hud = document.getElementById('hud-screen');
        (hud || document.body).prepend(sc); // first child: the rest of the HUD paints over the scope
      }
      sc.classList.toggle('on', scoped);
      document.body.classList.toggle('gw-scoped', scoped);
    }
    if (scoped) this.viewmodelHolder.visible = false;

    // First-person viewmodel motion (js/anim.js ViewAnim): spring-driven bob, sprint carry, jump/land,
    // slide tilt, ADS, look sway, recoil, reload w/ magazine, melee, inspect + first-person healing hands.
    if (this.activeViewmodel && !p.skydiving) {
      const vud = this.activeViewmodel.userData;
      const flash = vud.muzzleFlash;
      if (flash && flash.material.opacity > 0) {
        flash.material.opacity = Math.max(0, flash.material.opacity - dt * 22);
      }
      // Hide gun body meshes when holstered so only spinning Heirloom shows!
      this.activeViewmodel.children.forEach(ch => {
        if (ch !== vud.meleeMesh && ch !== vud.healMesh && !ch.userData.gwReplacedByGLB && !ch.userData.gwAnimProp) {
          ch.visible = !p.holstered;
        }
      });
      if (vud.healMesh) vud.healMesh.visible = false; // replaced by ViewAnim's heal hands
      if (window.ViewAnim) {
        window.ViewAnim.update(this, p, wep, dt, { inputLen, moveF: moveForward, moveR: moveRight });
      }
    }

    if (wep.reloading) {
      wep.reloadTimer -= dt;
      if (wep.reloadTimer <= 0) {
        wep.reloading = false;
        const maxMag = wep.maxMag || wep.data.magSize;
        const needed = maxMag - wep.mag;
        const take = Math.min(needed, wep.reserve);
        wep.mag += take;
        if (!this.isFiringRange || this.isOnline) wep.reserve -= take;
      }
    }

    // Weapon Firing (with Attachment Multipliers, Fire Mode & Dynamic Muzzle Flash PointLight)
    if (p.fireCooldown > 0) p.fireCooldown -= dt;
    if (this.muzzleLight && this.muzzleLight.intensity > 0) {
      this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 38);
    }

    let wantsToFire = (this.mouseDown || this.touchFiring) && !p.knocked && !p.skydiving && p.finisherTimer <= 0;
    if (wantsToFire && p.unarmed) {
      // Survival Hot-Drop: Melee-only until player loots a firearm from the map!
      p.holstered = true;
      p.isADS = false;
      this.triggerQuickMelee();
      wantsToFire = false;
    }
    if (wantsToFire && p.healTimer > 0) this.cancelHealing(); // shooting interrupts the heal
    if (wantsToFire && p.holstered) {
      p.holstered = false;
    }
    if (!wantsToFire && !p.unarmed && this.mobileAutoFire && !p.knocked && !p.skydiving && this.isCrosshairOnEnemy()) {
      wantsToFire = true;
    }

    if (wantsToFire && !wep.reloading && p.fireCooldown <= 0) {
      if (wep.mag > 0) {
        p.inspectTimer = 0;
        if (this.muzzleLight) {
          this.muzzleLight.color.setHex(wep.isMythicGold ? 0xfde047 : wep.data.hexColor);
          this.muzzleLight.intensity = 4.2;
        }
        this.vibrate(8);
        const helaUltActive = p.heroId === 'hela' && p.ultBuffTimer > 0;
        if (!helaUltActive) {
          wep.mag--;
        }

        const barrelTier = window.GODWARS_DATA.ATTACHMENTS.barrel.tiers[wep.attachments.barrel || 0];
        const hopupTier = window.GODWARS_DATA.ATTACHMENTS.hopup.tiers[wep.attachments.hopup || 0];
        const mode = (wep.data.modes || ['AUTO'])[wep.fireModeIndex || 0];

        const fireInterval = (60 / (wep.data.rpm * hopupTier.rpmMult)) * (helaUltActive ? 0.75 : 1.0);
        p.fireCooldown = fireInterval;

        if (mode === 'SINGLE' && !this.mobileAutoFire) {
          this.mouseDown = false;
          this.touchFiring = false;
        }

        window.SFX.playGunshot(wep.id, 0, wep.isMythicGold);
        this._tpFired = true;
        p._lastShotAt = performance.now();
        if (this.activeViewmodel) {
          if (window.ViewAnim) window.ViewAnim.kick(wep); else this.activeViewmodel.position.z += 0.042;
          const mf = this.activeViewmodel.userData.muzzleFlash;
          if (mf) {
            mf.material.opacity = 1.0;
            mf.rotation.z = Math.random() * Math.PI * 2;
            const sc = 0.8 + Math.random() * 0.55;
            mf.scale.set(sc, sc, 0.8 + Math.random() * 0.6);
          }
          if (this.activeViewmodel.userData.isRevolver && this.activeViewmodel.userData.magMesh) {
            this.activeViewmodel.userData.magMesh.rotation.z += Math.PI / 3;
          }
        }

        const shellOrigin = this.camera.position.clone()
          .addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion), 0.45)
          .addScaledVector(rightVec, 0.22);
        this.combat.spawnShellCasing(shellOrigin, rightVec);

        let spread = (p.isADS ? wep.data.adsSpread : wep.data.spread) * barrelTier.spreadMult;
        if (wep.isMythicGold) spread *= 0.65;

        const shootDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
        shootDir.x += (Math.random() - 0.5) * spread;
        shootDir.y += (Math.random() - 0.5) * spread;
        shootDir.z += (Math.random() - 0.5) * spread;
        shootDir.normalize();

        this.combat.fireWeapon(p, this.camera.position.clone(), shootDir, wep.data, wep.isMythicGold, hopupTier.dmgMult);

        // P1-2: Learnable Weapon Recoil Pattern + Camera Kick Recovery
        const recMult = (p.isADS ? 0.65 : 1.0) * barrelTier.recoilMult * (wep.isMythicGold ? 0.65 : 1.0);
        const pat = wep.data.recoilPattern;
        let dPitch = wep.data.recoilPitch * recMult;
        let dYaw = (Math.random() - 0.5) * wep.data.recoilYaw * recMult;
        if (pat && pat.length > 0) {
          const step = pat[(p.recoilShotIndex || 0) % pat.length];
          dPitch = step[0] * recMult;
          dYaw = step[1] * recMult;
          p.recoilShotIndex = (p.recoilShotIndex || 0) + 1;
        }
        p.pitch = Math.min(1.42, p.pitch + dPitch);
        p.yaw += dYaw;
        p.recoilAccumPitch = Math.min(0.18, (p.recoilAccumPitch || 0) + dPitch * 0.45);

        if (wep.mag === 0 && wep.reserve > 0) {
          this.startReload();
        }
      } else if (wep.reserve > 0) {
        this.startReload();
      }
    } else if (!wantsToFire) {
      p.recoilShotIndex = 0;
      if (p.recoilAccumPitch > 0.001) {
        const recover = Math.min(p.recoilAccumPitch, dt * 0.28);
        p.pitch = Math.max(-1.42, p.pitch - recover);
        p.recoilAccumPitch -= recover;
      }
    }

    if (p.beaconScanTimer && p.beaconScanTimer > 0) {
      p.beaconScanTimer = Math.max(0, p.beaconScanTimer - dt);
    }

    // Proximity Scan: Knocked Ally for Revive, Knocked Enemy for Finisher, Zipline, Jump Tower, Door, Ground Loot, Replicator, Beacon, Bin
    this.nearestKnockedAlly = null;
    for (const ally of this.allies) {
      if (ally.alive && ally.knocked && ally.position.distanceTo(p.position) < 3.6) {
        this.nearestKnockedAlly = ally;
        break;
      }
    }

    this.nearestKnockedBot = null;
    for (const bot of this.bots) {
      if (bot.alive && bot.knocked && !bot.isAlly && bot.position.distanceTo(p.position) < 3.6) {
        this.nearestKnockedBot = bot;
        break;
      }
    }

    this.nearJumpTower = false;
    if (this.world.jumpTower && Math.hypot(p.position.x - this.world.jumpTower.x, p.position.z - this.world.jumpTower.z) < 4.2) {
      this.nearJumpTower = true;
    }

    this.nearestZipline = null;
    if (!p.ziplining) {
      for (const z of this.world.ziplines) {
        const dStart = Math.hypot(p.position.x - z.start.x, p.position.z - z.start.z);
        const dEnd = Math.hypot(p.position.x - z.end.x, p.position.z - z.end.z);
        if (dStart < 4.5) {
          this.nearestZipline = { zip: z, t: 0.04, dir: 1 };
          break;
        } else if (dEnd < 4.5) {
          this.nearestZipline = { zip: z, t: 0.96, dir: -1 };
          break;
        }
      }
    }

    this.nearestDoor = null;
    let bestDoorDist = 3.2;
    for (const door of (this.world.doors || [])) {
      if (door.broken) continue;
      const d = Math.hypot(p.position.x - door.closedX, p.position.z - door.closedZ);
      if (d < bestDoorDist && Math.abs(p.position.y - door.y) < 2.5) {
        bestDoorDist = d;
        this.nearestDoor = door;
      }
    }

    this.nearestGroundLoot = null;
    let bestGroundDist = 3.0;
    for (const gl of (this.world.groundLoot || [])) {
      if (gl.pickedUp) continue;
      const d = Math.hypot(p.position.x - gl.x, p.position.z - gl.z);
      if (d < bestGroundDist && Math.abs(p.position.y - gl.y) < 2.2) {
        bestGroundDist = d;
        this.nearestGroundLoot = gl;
      }
    }
    // Doors auto-slide on approach, so when loot is the closer target, E/the prompt must take the loot
    // (previously loot placed beside a doorway could not be picked up: E kept closing the door).
    if (this.nearestDoor && this.nearestGroundLoot && bestGroundDist <= bestDoorDist) this.nearestDoor = null;

    this.nearestReplicator = null;
    for (const rep of (this.world.replicators || [])) {
      if (Math.hypot(p.position.x - rep.x, p.position.z - rep.z) < 3.8) {
        this.nearestReplicator = rep;
        break;
      }
    }

    this.nearestBeacon = null;
    for (const b of (this.world.surveyBeacons || [])) {
      if (Math.hypot(p.position.x - b.x, p.position.z - b.z) < 3.6 && Math.abs(p.position.y - b.y) < 2.5) {
        this.nearestBeacon = b;
        break;
      }
    }

    this.nearestRespawnBeacon = null;
    for (const rb of (this.world.respawnBeacons || [])) {
      if (!rb.used && Math.hypot(p.position.x - rb.x, p.position.z - rb.z) < 4.0) {
        this.nearestRespawnBeacon = rb;
        break;
      }
    }

    this.nearestBin = null;
    let bestBinDist = 4.2;
    for (const bin of this.world.supplyBins) {
      if (bin.emptied) continue;
      const d = Math.hypot(p.position.x - bin.x, p.position.z - bin.z);
      if (d < bestBinDist) {
        bestBinDist = d;
        this.nearestBin = bin;
      }
    }
  }

  isCrosshairOnEnemy() {
    if (!this.player || !this.player.alive) return false;
    const origin = this.camera.position;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const ray = new THREE.Ray(origin, dir);
    const pt = new THREE.Vector3();

    for (const bot of this.bots) {
      if (!bot.alive || bot.inDropship || bot.isAlly) continue;
      const bMin = new THREE.Vector3(bot.position.x - 0.55, bot.position.y, bot.position.z - 0.55);
      const bMax = new THREE.Vector3(bot.position.x + 0.55, bot.position.y + 2.15, bot.position.z + 0.55);
      if (ray.intersectBox(new THREE.Box3(bMin, bMax), pt)) {
        if (origin.distanceTo(pt) < 75) return true;
      }
    }
    return false;
  }

  // =========================================================================
  // RAGNAROK SHRINKING STORM RING
  // =========================================================================
  updateStormRing(dt) {
    const phases = window.GODWARS_DATA.MATCH_CONFIG.ringPhases;
    const currentPhase = phases[Math.min(this.ringPhaseIndex, phases.length - 1)];
    this.ringDamagePerSec = currentPhase.damagePerSec;

    this.ringTimer -= dt;
    if (this.ringState === 'waiting') {
      if (this.ringTimer <= 0) {
        this.ringState = 'shrinking';
        this.ringTimer = currentPhase.shrinkTime;
        this.ringStartRadius = this.ringRadius;
        this.ringTargetRadius = currentPhase.targetRadius;
        this.showBanner(`WARNING: RAGNAROK RING ROUND ${currentPhase.round} CLOSING!`, '#f43f5e');
        window.SFX.announce(`Ring round ${currentPhase.round} closing.`);
      }
    } else if (this.ringState === 'shrinking') {
      const progress = 1 - Math.max(0, this.ringTimer) / currentPhase.shrinkTime;
      this.ringRadius = this.ringStartRadius + (this.ringTargetRadius - this.ringStartRadius) * progress;

      if (this.ringTimer <= 0) {
        this.ringPhaseIndex = Math.min(phases.length - 1, this.ringPhaseIndex + 1);
        const nextP = phases[this.ringPhaseIndex];
        this.ringState = 'waiting';
        this.ringTimer = nextP.waitTime;
      }
    }

    this.world.updateRingVisual(this.ringCenter.x, this.ringCenter.z, this.ringRadius, this.matchTime, dt);

    if (this.player && this.player.alive && !this.player.inDropship) {
      const dist = Math.hypot(
        this.player.position.x - this.ringCenter.x,
        this.player.position.z - this.ringCenter.z
      );
      const outOfRing = dist > this.ringRadius;
      const ringVignette = document.getElementById('storm-vignette');
      if (ringVignette) ringVignette.classList.toggle('active', outOfRing);

      if (outOfRing) {
        this.playerRingAccum = (this.playerRingAccum || 0) + this.ringDamagePerSec * dt;
        if (this.playerRingAccum >= 2) {
          const dmg = Math.floor(this.playerRingAccum);
          this.playerRingAccum -= dmg;
          this.combat.applyDamage(null, this.player, dmg, 'Ragnarok Storm Ring');
        }
      }
    }
  }

  // =========================================================================
  // APEX LEGENDS HUD, SQUADMATE BARS, CAST PROGRESS RING & WEAPON ATTACHMENTS
  // =========================================================================
  updateHUD(dt = 0.016) {
    const p = this.player;
    if (!p) return;

    const elCache = this._hudElCache || (this._hudElCache = Object.create(null));
    const txtCache = this._hudTxtCache || (this._hudTxtCache = Object.create(null));
    const getEl = (id) => (id in elCache ? elCache[id] : (elCache[id] = document.getElementById(id)));
    const setTxt = (id, val) => {
      const s = String(val);
      if (txtCache[id] === s) return;
      txtCache[id] = s;
      const el = getEl(id);
      if (el) el.textContent = s;
    };
    const hudVec = this._hudVec || (this._hudVec = new THREE.Vector3());

    // Throttle match-wide counters & compass to ~12Hz (80ms) to eliminate 60Hz DOM/Set/innerHTML thrashing
    const nowMs = performance.now();
    if (!this._lastHudSlowTick || nowMs - this._lastHudSlowTick >= 80) {
      this._lastHudSlowTick = nowMs;
      let aliveBots = 0;
      const livingTeams = this._livingTeamsSet || (this._livingTeamsSet = new Set());
      livingTeams.clear();
      if (p.alive) livingTeams.add(p.teamId);
      for (let i = 0; i < this.bots.length; i++) {
        const b = this.bots[i];
        if (b.alive) { aliveBots++; livingTeams.add(b.teamId); }
      }
      const totalAlive = this.isFiringRange ? 6 : aliveBots + (p.alive ? 1 : 0);
      const totalCap = this.isClassicMode ? 10 : (window.GODWARS_DATA.MATCH_CONFIG.totalPlayers || 16);
      // 5v5 TDM has no squads to count and respawns everyone: show the team score instead.
      const tdm = this.isClassicMode && this.classicScore;
      const lblMode = tdm ? 'tdm' : 'br';
      if (this._counterLblMode !== lblMode) {
        this._counterLblMode = lblMode;
        const l1 = document.getElementById('hud-squads-count'), l2 = document.getElementById('hud-alive-count');
        if (l1 && l1.previousElementSibling) l1.previousElementSibling.textContent = tdm ? 'ASGARD' : 'SQUADS';
        if (l2 && l2.previousElementSibling) l2.previousElementSibling.textContent = tdm ? 'HELHEIM' : 'ALIVE';
        if (l1) l1.style.color = tdm ? '#38bdf8' : '';
        if (l2) l2.style.color = tdm ? '#f43f5e' : '';
      }
      if (tdm) {
        setTxt('hud-squads-count', `${this.classicScore.blue}`);
        setTxt('hud-alive-count', `${this.classicScore.red}/${this.classicScore.target}`);
      } else {
        setTxt('hud-squads-count', this.isFiringRange ? '1' : `${livingTeams.size}`);
        setTxt('hud-alive-count', this.isOnline && window.NET ? `${window.NET.remotes.size + 1} ONLINE` : this.isFiringRange ? 'TRAINING' : `${totalAlive}/${totalCap}`);
      }
      const airborne = !!(p.alive && (p.inDropship || p.skydiving || this.player.inDropship));
      if (this._airborneCls !== airborne) { this._airborneCls = airborne; document.body.classList.toggle('gw-airborne', airborne); }
      setTxt('hud-kills-count', p.kills);
      setTxt('hud-damage-count', Math.round(p.damageDealt));
      setTxt('hud-kill-leader', this.killLeader ? `👑 ${this.killLeader.name} (${this.killLeader.kills})` : `👑 NONE`);

      const mins = Math.floor(Math.max(0, this.ringTimer) / 60);
      const secs = Math.floor(Math.max(0, this.ringTimer) % 60).toString().padStart(2, '0');
      setTxt(
        'hud-ring-timer',
        this.isClassicMode
          ? `⚔️ 5v5 TDM • FIRST TO ${(this.classicScore && this.classicScore.target) || 40}`
          : this.isFiringRange
            ? (this.isOnline && window.NET ? `🌐 ARENA ${window.NET.room} • K ${this.player.kills || 0}` : '🎯 FIRING RANGE • UNLIMITED PRACTICE')
            : `RING ${this.ringPhaseIndex + 1} ${this.ringState === 'shrinking' ? 'CLOSING' : ''} ${mins}:${secs}`
      );
    }

    // 360° Top Compass Ribbon (dirty-checked by integer degree — ZERO innerHTML when heading unchanged!)
    const deg = ((Math.round((-p.yaw * 180) / Math.PI) % 360) + 360) % 360;
    if (this._lastCompassDeg !== deg) {
      this._lastCompassDeg = deg;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      const cardinal = dirs[Math.round(deg / 45) % 8];
      const compassTrack = getEl('compass-ribbon-track');
      if (compassTrack) {
        const prevDeg = ((deg - 30 + 360) % 360);
        const nextDeg = ((deg + 30) % 360);
        compassTrack.innerHTML = `<span>${prevDeg}°</span><span>•</span><b>${cardinal} ${deg}°</b><span>•</span><span>${nextDeg}°</span>`;
      }
    }

    const dropBtn = getEl('btn-dropship-launch');
    if (dropBtn) dropBtn.classList.toggle('hidden', !p.inDropship);

    // Center-Screen Healing Cast Progress Overlay
    const castBox = getEl('hud-cast-box');
    if (castBox) {
      if (p.healTimer > 0 && p.healingType) {
        const hItem = window.GODWARS_DATA.HEAL_ITEMS[p.healingType];
        castBox.classList.remove('hidden');
        const pct = Math.min(100, Math.max(0, ((p.healDuration - p.healTimer) / p.healDuration) * 100));
        setTxt('cast-box-title', `USING ${hItem.name.toUpperCase()}`);
        setTxt('cast-box-timer', `${p.healTimer.toFixed(1)}s`);
        const fill = getEl('cast-box-fill');
        if (fill) {
          fill.style.width = `${pct.toFixed(1)}%`;
          fill.style.background = hItem.color;
        }
      } else {
        castBox.classList.add('hidden');
      }
    }

    // Update Bottom-Left Allied Squadmates Live Status Bars + 3D Projected Ally Nameplates!
    const squadHudEl = getEl('hud-squadmates-list');
    const allyTagsLayer = getEl('ally-nameplates-layer');
    // P1-3 FIXED: Zero 60fps innerHTML Thrashing! Squadmate HUD throttled to 10Hz & 3D Nameplates reuse cached DOM nodes!
    if (squadHudEl) {
      if (this.allies.length === 0) {
        if (squadHudEl.innerHTML !== '') squadHudEl.innerHTML = '';
        if (allyTagsLayer && allyTagsLayer.innerHTML !== '') allyTagsLayer.innerHTML = '';
      } else {
        const nowSquadMs = performance.now();
        if (!this._lastSquadDomTick || nowSquadMs - this._lastSquadDomTick >= 100) {
          this._lastSquadDomTick = nowSquadMs;
          const squadHtml = this.allies.map(a => {
            const sPct = a.alive ? (a.shield / a.maxShield) * 100 : 0;
            const hPct = a.alive ? ((a.knocked ? a.knockedHp : a.hp) / a.maxHp) * 100 : 0;
            const status = !a.alive ? 'DOWN' : a.knocked ? 'KNOCKED' : ''; // only states that need action
            return `
              <div class="ally-hud-row ${a.knocked ? 'knocked' : ''}">
                <div class="ally-row-top"><span>${String(a.name).replace(/^ALLY_/, '')}</span>${status ? `<b>${status}</b>` : ''}</div>
                <div class="ally-mini-track"><div style="width:${sPct}%;background:#38bdf8;height:100%"></div></div>
                <div class="ally-mini-track"><div style="width:${hPct}%;background:${a.knocked ? '#f59e0b' : '#10b981'};height:100%"></div></div>
              </div>
            `;
          }).join('');
          if (squadHtml !== this._squadHtmlCache) { this._squadHtmlCache = squadHtml; squadHudEl.innerHTML = squadHtml; }
        }

        // Reuse persistent DOM nodes for 3D Floating Teammate Nameplates (0 createElement/innerHTML per frame!)
        if (allyTagsLayer) {
          this.allies.forEach(a => {
            if (!a._domTag || a._domTag.parentNode !== allyTagsLayer) {
              const tag = document.createElement('div');
              tag.className = 'ally-3d-tag';
              allyTagsLayer.appendChild(tag);
              a._domTag = tag;
            }
            if (!a.alive || a.inDropship) {
              a._domTag.style.display = 'none';
              return;
            }
            hudVec.set(a.position.x, a.position.y + 2.45, a.position.z);
            const proj = hudVec.project(this.camera);
            const tagDist = p.position.distanceTo(a.position);
            // only on-screen, not right on top of us, and not past 180 m (stops tags piling onto the squad HUD)
            const sx = Math.round((proj.x * 0.5 + 0.5) * window.innerWidth);
            const sy = Math.round((-proj.y * 0.5 + 0.5) * window.innerHeight);
            if (!this._squadRect || nowSquadMs - (this._squadRectAt || 0) > 500) { this._squadRect = squadHudEl.getBoundingClientRect(); this._squadRectAt = nowSquadMs; }
            const R = this._squadRect;
            const overSquadHud = R && R.width > 0 && sx < R.right + 90 && sy > R.top - 14 && sy < R.bottom + 14;
            if (proj.z <= 1 && Math.abs(proj.x) < 0.92 && Math.abs(proj.y) < 0.9 && tagDist > 3 && tagDist < 180 && !overSquadHud) {
              const dist = Math.round(tagDist);
              if (a._domTag.style.display !== 'block') a._domTag.style.display = 'block';
              const cls = a.knocked ? 'ally-3d-tag knocked' : 'ally-3d-tag';
              if (a._domTag.className !== cls) a._domTag.className = cls;
              if (a._domTag._lx !== sx) { a._domTag._lx = sx; a._domTag.style.left = `${sx}px`; }
              if (a._domTag._ly !== sy) { a._domTag._ly = sy; a._domTag.style.top = `${sy}px`; }
              const txt = `${a.knocked ? '⚠️ REVIVE ' : ''}${String(a.name).replace(/^(ALLY_|ASGARD_)/, '')} · ${dist}m`;
              if (a._domTag._txt !== txt) { a._domTag._txt = txt; a._domTag.textContent = txt; }
            } else if (a._domTag.style.display !== 'none') {
              a._domTag.style.display = 'none';
            }
          });
        }
      }
    }

    // P2-2: Low-HP Crimson Heartbeat Vignette
    const lowHpEl = document.getElementById('low-hp-vignette');
    if (lowHpEl) {
      lowHpEl.classList.toggle('active', p.alive && (p.hp < 38 || p.knocked));
    }

    // Player Segmented 25-HP Evo Shield Cells & Health Card
    const hData = window.GODWARS_DATA.HEROES[p.heroId];
    const tierInfo = window.GODWARS_DATA.EVO_TIERS[p.shieldTier] || window.GODWARS_DATA.EVO_TIERS[2];
    setTxt('hud-hero-name', `${hData.classIcon} ${hData.name}`);
    setTxt('hud-hp-text', p.knocked ? `BLEEDOUT ${Math.ceil(p.knockedHp)}` : `${Math.ceil(p.hp)}/${p.maxHp}`);
    setTxt('hud-shield-text', `${Math.ceil(p.shield)}/${p.maxShield}`);
    setTxt('hud-shield-tier', tierInfo.name);
    const tierEl = document.getElementById('hud-shield-tier');
    if (tierEl) tierEl.style.color = tierInfo.color;

    const cellsContainer = document.getElementById('hud-shield-cells');
    if (cellsContainer) {
      const totalCells = tierInfo.cells;
      if (cellsContainer.children.length !== totalCells) {
        cellsContainer.innerHTML = '';
        for (let i = 0; i < totalCells; i++) {
          const cell = document.createElement('div');
          cell.className = 'shield-cell-segment';
          cell.innerHTML = '<div class="shield-cell-fill"></div>';
          cellsContainer.appendChild(cell);
        }
      }
      for (let i = 0; i < totalCells; i++) {
        const cellFill = cellsContainer.children[i].querySelector('.shield-cell-fill');
        const cellAmount = Math.max(0, Math.min(25, p.shield - i * 25));
        cellFill.style.width = `${(cellAmount / 25) * 100}%`;
        cellFill.style.background = tierInfo.color;
        cellFill.style.boxShadow = cellAmount > 0 ? `0 0 8px ${tierInfo.color}` : 'none';
      }
    }

    if (tierInfo.nextThreshold) {
      const rem = Math.max(0, Math.ceil(tierInfo.nextThreshold - p.damageDealt));
      setTxt('hud-next-evo', `NEXT RUNE: ${rem} DMG`);
    } else {
      setTxt('hud-next-evo', `★ MAX MYTHIC RUNE ★`);
    }

    const hpFill = document.getElementById('hud-hp-fill');
    if (hpFill) {
      const pct = p.knocked ? (p.knockedHp / 85) * 100 : (p.hp / p.maxHp) * 100;
      hpFill.style.width = `${pct}%`;
      hpFill.style.background = p.knocked ? '#f59e0b' : 'linear-gradient(90deg, #10b981, #34d399)';
    }

    // Tactical (Q) & Ultimate (Z)
    setTxt('hud-tactical-name', hData.tacticalName);
    setTxt('hud-tactical-cd', p.tacticalCooldown > 0 ? `${p.tacticalCooldown.toFixed(1)}s` : 'READY');
    const tacBox = document.getElementById('hud-tactical-box');
    if (tacBox) tacBox.classList.toggle('ready', p.tacticalCooldown <= 0);

    setTxt('hud-ult-name', hData.ultimateName);
    setTxt('hud-ult-pct', p.ultCharge >= 100 ? 'READY' : `${Math.floor(p.ultCharge)}%`);
    const ultBox = document.getElementById('hud-ult-box');
    if (ultBox) ultBox.classList.toggle('ready', p.ultCharge >= 100);

    const curHeal = window.GODWARS_DATA.HEAL_ITEMS[this.selectedHealId];
    setTxt('hud-heal-title', curHeal.shortName);
    setTxt('hud-heal-count', p.healTimer > 0 ? `${p.healTimer.toFixed(1)}s...` : `${curHeal.icon} ${p.heals[this.selectedHealId] || 0}`);

    const gData = window.GODWARS_DATA.GRENADES[this.selectedGrenadeId];
    const gCount = p.grenadeCounts[this.selectedGrenadeId] || 0;
    setTxt('hud-bomb-name', gData.shortName);
    setTxt('hud-bomb-count', `${gData.icon} ${gCount}`);

    // Dual Weapon Slots + 4 Colored Attachment Slot Pips + Fire Mode Badge
    const attCfg = window.GODWARS_DATA.ATTACHMENTS;
    p.weapons.forEach((w, idx) => {
      const slotEl = document.getElementById(`hud-weapon-slot-${idx}`);
      if (!slotEl) return;
      if (p.unarmed) {
        slotEl.classList.toggle('active', idx === 0);
        slotEl.style.setProperty('--slot-color', '#fbbf24');
        setTxt(`hud-wep-name-${idx}`, idx === 0 ? 'MELEE ONLY' : 'EMPTY SLOT');
        setTxt(`hud-wep-base-${idx}`, idx === 0 ? 'FISTS' : 'LOOT GUN');
        setTxt(`hud-wep-ammo-${idx}`, idx === 0 ? 'LOOT WEAPON' : '-- / --');
        const pipsEl = document.getElementById(`hud-wep-atts-${idx}`);
        if (pipsEl && pipsEl.innerHTML !== '') pipsEl.innerHTML = '';
        const silEl = document.getElementById(`hud-wep-sil-${idx}`);
        if (silEl && silEl.innerHTML !== '') { silEl.innerHTML = ''; silEl.dataset.k = 'unarmed'; }
        return;
      }
      slotEl.classList.toggle('active', idx === p.activeSlot);
      slotEl.style.setProperty('--slot-color', w.isMythicGold ? '#fde047' : w.data.color);
      const mode = (w.data.modes || ['AUTO'])[w.fireModeIndex || 0];
      setTxt(`hud-wep-name-${idx}`, `${w.isMythicGold ? '★ MYTHIC ' : ''}${w.data.divineName}`);
      setTxt(`hud-wep-base-${idx}`, mode);
      setTxt(`hud-wep-ammo-${idx}`, w.reloading ? 'RELOADING...' : `${w.mag} / ${w.reserve}`);

      const pipsEl = getEl(`hud-wep-atts-${idx}`);
      if (pipsEl) {
        const pipKey = `${w.attachments.barrel || 0}|${w.attachments.mag || 0}|${w.attachments.optic || 0}|${w.attachments.hopup || 0}`;
        if (pipsEl.dataset.pipKey !== pipKey) {
          pipsEl.dataset.pipKey = pipKey;
          pipsEl.innerHTML = ['barrel', 'mag', 'optic', 'hopup'].map(cat => {
            const c = attCfg[cat].tiers[w.attachments[cat] || 0].color;
            return `<span class="att-pip" style="background:${c}" title="${cat.toUpperCase()}"></span>`;
          }).join('');
        }
      }
    });

    const activeWep = p.weapons[p.activeSlot];
    setTxt('crosshair-ammo', p.unarmed ? 'MELEE' : activeWep.reloading ? 'RLD' : `${activeWep.mag}`);
    const chAmmoEl = getEl('crosshair-ammo');
    if (chAmmoEl) {
      const lowAmmo = !p.unarmed && !activeWep.reloading && activeWep.mag <= Math.ceil((activeWep.maxMag || 30) * 0.25);
      chAmmoEl.classList.toggle('low-ammo-pulse', lowAmmo);
    }

    // P0-3 FIXED: Throttle Visual Sound Radar & Heavy Mobile Checks to 10 Hz (100ms) instead of 60fps DOM thrashing!
    if (!this._lastMobileHudTick || nowMs - this._lastMobileHudTick >= 100) {
      this._lastMobileHudTick = nowMs;
      this.updateMobileAutoLootAndDoors();
      this.updateVisualSoundRadar();
      this.updateSmartHealSuggestion();
      this.updateHudV4Badges();

      // Apex-style POI Zone Entry Callout (with Loot Tier badge, zero overhead at 10Hz)
      if (!this.isClassicMode && !this.isFiringRange && !p.inDropship && !p.skydiving && window.GODWARS_DATA && window.GODWARS_DATA.POIS) {
        let curPoi = null;
        for (let i = 0; i < window.GODWARS_DATA.POIS.length; i++) {
          const poi = window.GODWARS_DATA.POIS[i];
          const dx = p.position.x - poi.x, dz = p.position.z - poi.z;
          if (dx * dx + dz * dz <= poi.radius * poi.radius) { curPoi = poi; break; }
        }
        const curId = curPoi ? curPoi.id : null;
        if (curId && curId !== this._lastPoiZoneId) {
          this._lastPoiZoneId = curId;
          const highTier = curPoi.id === 'valhalla' || curPoi.id === 'forge' || curPoi.id === 'bifrost';
          this.showBanner(`📍 ${curPoi.name.toUpperCase()} • ${highTier ? 'HIGH-TIER LOOT' : 'MID-TIER LOOT'}`, curPoi.color || '#fbbf24');
        } else if (!curId) {
          this._lastPoiZoneId = null;
        }
      }
    }

    // BATCH 7: Live Firing Range Accuracy & Headshot Stat Update
    if (this.isFiringRange) {
      const acc = p.shotsFired > 0 ? Math.round((p.shotsHit / p.shotsFired) * 100) : 0;
      setTxt('range-accuracy-stat', `ACC: ${acc}% • HS: ${p.headshotsLanded || 0} • DMG: ${Math.round(p.damageDealt)}`);
    }

    // Crosshair Reload Progress Bar
    const rldWrap = document.getElementById('crosshair-reload-bar');
    const rldFill = document.getElementById('crosshair-reload-fill');
    if (rldWrap && rldFill) {
      if (activeWep.reloading) {
        rldWrap.classList.remove('hidden');
        const totalRld = activeWep.data.reloadTime || 2.0;
        const pct = Math.min(100, Math.max(0, (1 - activeWep.reloadTimer / totalRld) * 100));
        rldFill.style.width = `${pct}%`;
      } else {
        rldWrap.classList.add('hidden');
      }
    }

    // Dynamic Velocity & Recoil Crosshair Bloom (dirty-checked so style isn't written 60Hz when idle!)
    const chWrap = getEl('crosshair-wrapper');
    if (chWrap) {
      let chSize = 36;
      if (p.isADS) chSize = 20;
      else if (!p.onGround) chSize = 54;
      else if (p.isSprinting) chSize = 48;
      else if (p.isSliding) chSize = 30;
      if (p.fireCooldown > 0) chSize += 10;
      if (this._lastChSize !== chSize) {
        this._lastChSize = chSize;
        chWrap.style.width = `${chSize}px`;
        chWrap.style.height = `${chSize}px`;
      }
    }

    const adsOverlay = document.getElementById('ads-optic-overlay');
    if (adsOverlay) {
      adsOverlay.classList.toggle('active', p.isADS && !p.knocked);
      adsOverlay.style.setProperty('--optic-color', activeWep.isMythicGold ? '#fde047' : activeWep.data.color);
      const opticLabelEl = document.getElementById('ads-optic-label');
      if (opticLabelEl) {
        opticLabelEl.textContent = attCfg.optic.tiers[activeWep.attachments.optic || 0].label;
      }
    }

    // Context Interact Prompt
    const lootPrompt = document.getElementById('hud-loot-prompt');
    const mobileLootBtn = document.getElementById('btn-touch-loot');
    let promptHtml = '';
    let mobileBtnText = '';

    const K = this.forceMobileUI ? '' : '<kbd>E</kbd> ';
    const pr = (txt, col) => `${K}<span style="color:${col || '#f1f5f9'}">${txt}</span>`;
    if (this.activeLootSource) {
      promptHtml = '';
      mobileBtnText = 'ALL';
    } else if (p.knocked) {
      if (p.shieldTier >= 4 && !p.usedSelfRevive) {
        promptHtml = pr('Self-revive', '#fbbf24');
        mobileBtnText = 'REVIVE';
      } else {
        promptHtml = `<span style="color:#7dd3fc">Hold ADS: knock shield</span>`;
      }
    } else if (this.nearestKnockedAlly) {
      promptHtml = pr(`Revive ${String(this.nearestKnockedAlly.name).replace(/^ALLY_/, '')}`, '#34d399');
      mobileBtnText = 'REVIVE';
    } else if (this.nearestKnockedBot) {
      promptHtml = pr('Finisher', '#fb7185');
      mobileBtnText = 'FINISH';
    } else if (this.nearJumpTower) {
      promptHtml = pr('Jump tower');
      mobileBtnText = 'LAUNCH';
    } else if (this.nearestZipline) {
      promptHtml = pr('Zipline');
      mobileBtnText = 'ZIP';
    } else if (this.nearestDoor) {
      promptHtml = pr(this.nearestDoor.open ? 'Close' : 'Open');
      mobileBtnText = this.nearestDoor.open ? 'CLOSE' : 'OPEN';
    } else if (this.nearestGroundLoot) {
      const glWep = window.GODWARS_DATA.WEAPONS[this.nearestGroundLoot.loot.weaponId];
      promptHtml = pr(`Loot <b style="color:${glWep.color}">${glWep.baseName}</b>`);
      mobileBtnText = 'LOOT';
    } else if (this.nearestReplicator) {
      const used = this.nearestReplicator.usedBy && this.nearestReplicator.usedBy.has('player');
      promptHtml = used ? pr('Replicator used', '#94a3b8') : pr(this.player.unarmed ? 'Craft (needs weapon)' : 'Craft upgrade', '#5eead4');
      mobileBtnText = used ? 'USED' : 'CRAFT';
    } else if (this.nearestBeacon) {
      promptHtml = pr('Scan beacon', '#7dd3fc');
      mobileBtnText = 'SCAN';
    } else if (this.nearestRespawnBeacon) {
      promptHtml = pr('Respawn squad', '#34d399');
      mobileBtnText = 'RESPAWN';
    } else if (this.nearestBin) {
      const nb = this.nearestBin;
      const title = nb.isCarePackage ? 'Care package' : nb.isDeathBox ? 'Death box' : 'Supply bin';
      promptHtml = pr(title, nb.isCarePackage ? '#fde047' : '#f1f5f9');
      mobileBtnText = 'LOOT';
    }

    if (lootPrompt) {
      lootPrompt.classList.toggle('hidden', !promptHtml);
      if (promptHtml && this._lastPromptHtml !== promptHtml) { lootPrompt.innerHTML = promptHtml; this._lastPromptHtml = promptHtml; }
    }
    if (mobileLootBtn) {
      mobileLootBtn.classList.toggle('hidden', !mobileBtnText);
      if (mobileBtnText && mobileLootBtn.textContent !== mobileBtnText) mobileLootBtn.textContent = mobileBtnText;
    }

    // 3D-to-2D Projected Apex Ping Diamond Marker (zero clone + dirty-checked innerHTML)
    const pingMarkerEl = getEl('apex-ping-marker');
    if (this.activePing && pingMarkerEl) {
      this.activePing.ttl -= dt;
      if (this.activePing.ttl <= 0) {
        this.activePing = null;
        pingMarkerEl.classList.add('hidden');
      } else {
        hudVec.copy(this.activePing.position);
        const proj = hudVec.project(this.camera);
        if (proj.z > 1) {
          pingMarkerEl.classList.add('hidden');
        } else {
          pingMarkerEl.classList.remove('hidden');
          const sx = Math.round((proj.x * 0.5 + 0.5) * window.innerWidth);
          const sy = Math.round((-proj.y * 0.5 + 0.5) * window.innerHeight);
          const distM = Math.round(p.position.distanceTo(this.activePing.position));
          if (pingMarkerEl._lx !== sx) { pingMarkerEl._lx = sx; pingMarkerEl.style.left = `${sx}px`; }
          if (pingMarkerEl._ly !== sy) { pingMarkerEl._ly = sy; pingMarkerEl.style.top = `${sy}px`; }
          const pingKey = `${this.activePing.color}|${this.activePing.label}|${distM}`;
          if (pingMarkerEl._key !== pingKey) {
            pingMarkerEl._key = pingKey;
            pingMarkerEl.style.borderColor = this.activePing.color;
            pingMarkerEl.style.color = this.activePing.color;
            pingMarkerEl.innerHTML = `<div class="ping-diamond"></div><div class="ping-label">${this.activePing.label} (${distM}m)</div>`;
          }
        }
      }
    } else if (pingMarkerEl) {
      pingMarkerEl.classList.add('hidden');
    }

    // Projected Enemy Overhead Evo Shield & HP Bar (zero clone + dirty-checked innerHTML)
    const enemyBarEl = getEl('enemy-overhead-bar');
    if (enemyBarEl) {
      if (this.lastHitTarget && this.lastHitTarget.alive && (this.matchTime - this.lastHitTime < 3.5)) {
        const t = this.lastHitTarget;
        hudVec.set(t.position.x, t.position.y + 2.35, t.position.z);
        const proj = hudVec.project(this.camera);
        if (proj.z <= 1) {
          enemyBarEl.classList.remove('hidden');
          const sx = Math.round((proj.x * 0.5 + 0.5) * window.innerWidth);
          const sy = Math.round((-proj.y * 0.5 + 0.5) * window.innerHeight);
          if (enemyBarEl._lx !== sx) { enemyBarEl._lx = sx; enemyBarEl.style.left = `${sx}px`; }
          if (enemyBarEl._ly !== sy) { enemyBarEl._ly = sy; enemyBarEl.style.top = `${sy}px`; }
          const tTier = window.GODWARS_DATA.EVO_TIERS[t.shieldTier] || window.GODWARS_DATA.EVO_TIERS[2];
          const sPct = Math.round((t.shield / t.maxShield) * 100);
          const hPct = Math.round(((t.knocked ? t.knockedHp : t.hp) / t.maxHp) * 100);
          const eoKey = `${t.id}|${t.knocked ? 1 : 0}|${sPct}|${hPct}|${tTier.color}`;
          if (enemyBarEl._key !== eoKey) {
            enemyBarEl._key = eoKey;
            enemyBarEl.innerHTML = `
              <div class="eo-name">${t.name} ${t.knocked ? '[KNOCKED]' : ''}</div>
              <div class="eo-track"><div class="eo-fill" style="width:${sPct}%;background:${tTier.color}"></div></div>
              <div class="eo-track"><div class="eo-fill" style="width:${hPct}%;background:#10b981"></div></div>
            `;
          }
        } else {
          enemyBarEl.classList.add('hidden');
        }
      } else {
        enemyBarEl.classList.add('hidden');
      }
    }
  }

  _getMinimapStaticLayer(idx, w, h, scale, mk) {
    if (!this._minimapStatic) this._minimapStatic = [null, null];
    const wsLen = (this.world.walkableSurfaces || []).length;
    const cur = this._minimapStatic[idx];
    if (cur && cur.w === w && cur.h === h && cur.wsLen === wsLen) return cur.canvas;
    const off = document.createElement('canvas');
    off.width = w; off.height = h;
    const ctx = off.getContext('2d');
    const cx = w / 2, cy = h / 2;

    ctx.fillStyle = '#0b1526';
    ctx.beginPath();
    ctx.arc(cx, cy, this.world.islandRadius * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#d97706';
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.lineWidth = idx === 1 ? 5 : 3;
    window.GODWARS_DATA.POIS.forEach(poi => {
      if (poi.id === 'valhalla') return;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + poi.x * scale, cy + poi.z * scale);
      ctx.stroke();
    });

    ctx.fillStyle = 'rgba(226, 232, 240, 0.24)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
    ctx.lineWidth = 1;
    (this.world.walkableSurfaces || []).forEach(s => {
      const bw = (s.maxX - s.minX) * scale;
      const bd = (s.maxZ - s.minZ) * scale;
      if (bw < 3) return;
      const bx = cx + s.minX * scale;
      const bz = cy + s.minZ * scale;
      ctx.fillRect(bx, bz, bw, bd);
      ctx.strokeRect(bx, bz, bw, bd);
    });

    (this.world.replicators || []).forEach(rep => {
      ctx.fillStyle = '#2dd4bf';
      ctx.fillRect(cx + rep.x * scale - 3, cy + rep.z * scale - 3, 6, 6);
    });

    ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
    ctx.lineWidth = 1.4;
    this.world.ziplines.forEach(z => {
      ctx.beginPath();
      ctx.moveTo(cx + z.start.x * scale, cy + z.start.z * scale);
      ctx.lineTo(cx + z.end.x * scale, cy + z.end.z * scale);
      ctx.stroke();
    });

    window.GODWARS_DATA.POIS.forEach(poi => {
      const px = cx + poi.x * scale;
      const py = cy + poi.z * scale;
      ctx.fillStyle = poi.color + '33';
      ctx.beginPath();
      ctx.arc(px, py, poi.radius * scale * 0.65, 0, Math.PI * 2);
      ctx.fill();
      if (idx === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = `800 ${Math.round(11 * mk)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.shadowColor = 'rgba(0,0,0,0.9)';
        ctx.shadowBlur = 4 * mk;
        ctx.fillText(poi.name.split(' ')[0], px, py + 4 * mk);
        ctx.shadowBlur = 0;
      }
    });

    this._minimapStatic[idx] = { canvas: off, w, h, wsLen };
    return off;
  }

  drawMinimap() {
    const canvases = [
      document.getElementById('minimap-canvas'),
      document.getElementById('fullmap-canvas')
    ];

    canvases.forEach((canvas, idx) => {
      if (!canvas) return;
      if (idx === 1 && document.getElementById('fullmap-modal').classList.contains('hidden')) return;

      const ctx = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const scale = (w * 0.44) / this.world.islandRadius;
      const mk = idx === 1 ? w / 300 : 1; // HUD v4: marker scale on the hi-res peek map

      ctx.clearRect(0, 0, w, h);
      const staticLayer = this._getMinimapStaticLayer(idx, w, h, scale, mk);
      ctx.drawImage(staticLayer, 0, 0);

      this.world.carePackages.forEach(pkg => {
        if (pkg.opened) return;
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(cx + pkg.x * scale, cy + pkg.z * scale, idx === 1 ? 5.5 : 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.stroke();
      });

      if (this.activePing) {
        ctx.fillStyle = this.activePing.color;
        ctx.beginPath();
        ctx.arc(cx + this.activePing.position.x * scale, cy + this.activePing.position.z * scale, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw Next Safe Zone White Circle (Exact Apex Legends Ring Preview!)
      if (!this.isFiringRange) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.6 * mk;
        ctx.beginPath();
        ctx.arc(
          cx + this.ringCenter.x * scale,
          cy + this.ringCenter.z * scale,
          Math.max(2, this.ringTargetRadius * scale),
          0,
          Math.PI * 2
        );
        ctx.stroke();

        // Dotted Rotation Guide Line from Player to Next Safe Zone Center (if outside next ring!)
        if (this.player) {
          const distToNext = Math.hypot(
            this.player.position.x - this.ringCenter.x,
            this.player.position.z - this.ringCenter.z
          );
          if (distToNext > this.ringTargetRadius) {
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cx + this.player.position.x * scale, cy + this.player.position.z * scale);
            ctx.lineTo(cx + this.ringCenter.x * scale, cy + this.ringCenter.z * scale);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Draw Current Ragnarok Red Storm Ring: crimson wash over everything outside it + a bold edge
      {
        const rx = cx + this.ringCenter.x * scale, ry = cy + this.ringCenter.z * scale;
        const rr = Math.max(2, this.ringRadius * scale);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.arc(rx, ry, rr, 0, Math.PI * 2, true);
        ctx.fillStyle = 'rgba(190, 18, 40, 0.34)';
        ctx.fill('evenodd');
        ctx.beginPath();
        ctx.arc(rx, ry, rr, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(20, 0, 4, 0.75)';
        ctx.lineWidth = 4.6 * mk;
        ctx.stroke();
        ctx.strokeStyle = '#ff2d4a';
        ctx.lineWidth = 2.6 * mk;
        ctx.stroke();
        ctx.restore();
      }

      // Draw Allied Squadmates (Green/Cyan Dots) & Detected Enemies (Red Dots)
      const p = this.player;
      const scanActive = p && (
        (p.heroId === 'valkyrie' && p.ultBuffTimer > 0) ||
        (p.beaconScanTimer && p.beaconScanTimer > 0) ||
        p.heroId === 'loki' ||
        this.isFiringRange
      );

      this.bots.forEach(b => {
        if (!b.alive || b.inDropship) return;
        if (b.isAlly) {
          ctx.fillStyle = b.knocked ? '#fbbf24' : '#10b981';
          ctx.beginPath();
          ctx.arc(cx + b.position.x * scale, cy + b.position.z * scale, idx === 1 ? 5 * mk : 3.5, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        const distToPlayer = p ? p.position.distanceTo(b.position) : 999;
        if (scanActive || distToPlayer < 48 || b.fireTimer > 0.05) {
          ctx.fillStyle = b.knocked ? '#fbbf24' : '#ef4444';
          ctx.beginPath();
          ctx.arc(cx + b.position.x * scale, cy + b.position.z * scale, idx === 1 ? 4.5 * mk : 3, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      if (p) {
        const px = cx + p.position.x * scale;
        const py = cy + p.position.z * scale;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(-p.yaw);
        if (mk !== 1) ctx.scale(mk, mk);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5, 6);
        ctx.lineTo(0, 3);
        ctx.lineTo(-5, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    });
  }

  spawnFloatingDamageNumber(worldPos, amount, isHeadshot, hitShield, shieldBroken, shieldTier = 2, targetEntity = null) {
    if (targetEntity) {
      // Apex Legends Stacking Damage Counter (accumulates burst damage on the same target within 1.1s!)
      if (this.lastHitTarget === targetEntity && (this.matchTime - this.lastHitTime) < 1.15) {
        this.stackedDamage = (this.stackedDamage || 0) + amount;
      } else {
        this.stackedDamage = amount;
      }
      this.lastHitTarget = targetEntity;
      this.lastHitTime = this.matchTime;
    } else {
      this.stackedDamage = amount;
    }

    const container = document.getElementById('damage-numbers-layer');
    if (!container) return;

    const proj = worldPos.clone().project(this.camera);
    if (proj.z > 1) return;

    const x = (proj.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 18;
    const y = (-proj.y * 0.5 + 0.5) * window.innerHeight - 24;

    // Remove previous stacking element for clean Apex live-incrementing number!
    if (this._activeStackEl && this._activeStackEl.parentNode) {
      this._activeStackEl.remove();
    }

    const el = document.createElement('div');
    el.className = `dmg-float ${isHeadshot ? 'headshot' : ''}`;
    const shieldColors = { 1: '#f8fafc', 2: '#38bdf8', 3: '#c084fc', 4: '#fbbf24', 5: '#f43f5e' };
    const color = isHeadshot
      ? '#fde047'
      : hitShield
        ? (shieldColors[shieldTier] || '#38bdf8')
        : '#fb7185';

    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = color;
    el.innerHTML = `${this.stackedDamage}${shieldBroken ? '<span class="dmg-brk">BREAK</span>' : ''}`;
    container.appendChild(el);
    this._activeStackEl = el;

    const hm = document.getElementById('crosshair-hitmarker');
    if (hm) {
      hm.style.setProperty('--hm', color);
      hm.classList.toggle('hs', !!isHeadshot);
      hm.classList.remove('active'); void hm.offsetWidth;   // restart the pop on rapid hits
      hm.classList.add('active');
      clearTimeout(this.hmTimeout);
      this.hmTimeout = setTimeout(() => hm.classList.remove('active'), 170);
    }

    setTimeout(() => el.remove(), 750);
  }

  triggerDamageIndicator(attackerPos) {
    const ind = document.getElementById('damage-direction-indicator');
    if (!ind || !this.player) return;

    const dx = attackerPos.x - this.player.position.x;
    const dz = attackerPos.z - this.player.position.z;
    const angleToAttacker = Math.atan2(dx, -dz);
    const relAngle = angleToAttacker + this.player.yaw;

    ind.style.transform = `translate(-50%, -50%) rotate(${relAngle}rad)`;
    ind.classList.add('active');
    clearTimeout(this.dmgIndTimeout);
    this.dmgIndTimeout = setTimeout(() => ind.classList.remove('active'), 650);
  }

  triggerFlashbangOverlay(intensity = 1) {
    const flashEl = document.getElementById('flashbang-overlay');
    if (!flashEl) return;
    flashEl.style.opacity = Math.min(0.95, intensity);
    setTimeout(() => {
      flashEl.style.opacity = '0';
    }, 1800 * intensity);
  }

  triggerShieldBreakFlash() {
    const el = document.getElementById('shield-break-flash');
    if (!el) return;
    el.classList.add('active');
    this.vibrate(28);
    clearTimeout(this._sbFlashTimer);
    this._sbFlashTimer = setTimeout(() => el.classList.remove('active'), 420);
  }

  showBanner(text, color = '#fbbf24') {
    // Compact Apex-style notice: strip emoji, parentheticals, key hints and secondary clauses.
    let t = String(text || '');
    try { t = t.replace(/\p{Extended_Pictographic}️?/gu, ''); } catch (e) {}
    t = t.replace(/\s*\([^)]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '').split(/\s+•\s+/)[0];
    t = t.replace(/!+/g, '').replace(/\s{2,}/g, ' ').trim();
    if (!t) return;
    // Your own ability casts already have VFX + the slim ult strip: no extra banner.
    if (/^(ULTIMATE:|LOKI:|THOR:|HADES:|ZEUS:|HELA:|VALKYRIE:)/.test(t)) return;
    const minor = /^(KNOCKED DOWN|REVIVE COMPLETE|SOUL SIPHON|PERK SIPHON|RUNE ARMOR UPGRADED|ARC RUNE|DOOR SMASHED|3-HIT|SQUADMATE .* REVIVING|LEGEND PERK|EQUIPPED|SELECTED|FIRE MODE|INSPECTING|WEAPON HOLSTERED|3RD-PERSON|1ST-PERSON|RIDING|DOOR|GOLD MAG|WALL-BOUNCE|ULTIMATE CHARGING|PERFECT SLIDE|SKYDIVE EMOTE|HOLO-SPRAY|AUTO-|.*COMPLETE$|NO .* LEFT)/i;
    if (minor.test(t)) {
      this.pushMinorNotice(t.length > 30 ? t.slice(0, 29) + '…' : t, color);
      return;
    }
    if (t.length > 36) t = t.slice(0, 35) + '…';
    const banner = document.getElementById('hud-event-banner');
    if (!banner) return;
    banner.textContent = t;
    banner.style.setProperty('--bc', color);
    banner.classList.add('visible');
    clearTimeout(this.bannerTimeout);
    this.bannerTimeout = setTimeout(() => banner.classList.remove('visible'), 2200);
  }

  showEliminationPopup(victimName, victimHeroId, totalKills) {
    const pop = document.getElementById('hud-elimination-popup');
    if (!pop) return;
    pop.innerHTML = `ELIMINATED <b>${String(victimName).replace(/^ALLY_/, '')}</b>`;
    pop.classList.add('visible');
    clearTimeout(this.elimTimeout);
    this.elimTimeout = setTimeout(() => pop.classList.remove('visible'), 1800);
  }

  addKillFeed(killer, victim, weaponName) {
    const feed = document.getElementById('kill-feed');
    if (!feed) return;
    const item = document.createElement('div');
    item.className = 'kill-feed-item';
    const nm = (n) => { const t = String(n == null ? '' : n).replace(/^ALLY_/, '').replace(/[<>&]/g, ''); return t.length > 12 ? t.slice(0, 11) + '…' : t; };
    const wp = String(weaponName == null ? '' : weaponName).replace(/[<>&]/g, '');
    item.innerHTML = `<span class="kf-killer">${nm(killer)}</span><span class="kf-weapon">${wp}</span><span class="kf-victim">${nm(victim)}</span>`;
    feed.prepend(item);
    const maxItems = document.body.classList.contains('mobile-mode') ? 3 : 5;
    while (feed.children.length > maxItems) {
      feed.removeChild(feed.lastChild);
    }
    setTimeout(() => item.remove(), 6000);
  }

  checkMatchState() {
    if (this.isOnline || this.isClassicMode) return; // online & classic 10v10 use respawn/score win rules
    if (!this.matchActive || this.isFiringRange) return;
    const aliveEnemies = this.bots.filter(b => b.alive && !b.isAlly).length;
    const aliveAllies = this.bots.filter(b => b.alive && b.isAlly).length;

    // Trios: your squad is still in it. Spectate them; they bring you back (Apex banner -> respawn drop).
    if (this._squadSpectate) {
      if (aliveEnemies === 0) { this._endSquadSpectate(); this.endMatch(true, 1); }
      else if (aliveAllies === 0) { this._endSquadSpectate(); this.endMatch(false, aliveEnemies + 1); }
      return;
    }
    if (!this.player.alive && !this.isSpectating && this.gameMode === 'trios' && aliveAllies > 0) {
      if (this._deathEndPending) return;
      this._deathEndPending = true;
      const deadPlayer = this.player;
      setTimeout(() => {
        this._deathEndPending = false;
        if (this.player !== deadPlayer || !this.matchActive || this.player.alive) return;
        if (this.bots.some(b => b.alive && b.isAlly)) this.beginSquadSpectate();
        else this.endMatch(false, this.bots.filter(b => b.alive && !b.isAlly).length + 1);
      }, 2300);
      return;
    }

    if (!this.player.alive && !this.isSpectating) {
      const rank = aliveEnemies + 1;
      // let the death fall + pull-back camera play before the results screen
      if (this._deathEndPending) return;
      this._deathEndPending = true;
      const deadPlayer = this.player;
      setTimeout(() => {
        this._deathEndPending = false;
        if (this.player === deadPlayer && this.matchActive && !this.player.alive && !this.isSpectating) this.endMatch(false, rank);
      }, 2300);
    } else if (aliveEnemies === 0 && this.player.alive) {
      this.endMatch(true, 1);
    } else if (this.isSpectating && aliveEnemies <= 1) {
      this.isSpectating = false;
      this.endMatch(false, 2);
    }
  }

  // ---- Trios squad spectate + banner respawn (2026-12) -------------------------------------
  beginSquadSpectate() {
    const RESPAWN_S = 20;
    this.isSpectating = true;
    this._squadSpectate = true;
    this.spectateIndex = 0;
    this._respawnAt = this.matchTime + RESPAWN_S;
    const bar = document.getElementById('spectate-bar');
    if (bar) bar.classList.remove('hidden');
    this.showBanner(`YOUR SQUAD HAS YOUR BANNER • RESPAWN IN ${RESPAWN_S}s`, '#10b981');
  }

  _endSquadSpectate() {
    this._squadSpectate = false;
    this.isSpectating = false;
    const bar = document.getElementById('spectate-bar');
    if (bar) bar.classList.add('hidden');
  }

  respawnPlayerFromBanner(ally) {
    const p = this.player;
    this._endSquadSpectate();
    const ax = ally.position.x + 3, az = ally.position.z + 3;
    const gy = this.world && this.world.getGroundHeight ? this.world.getGroundHeight(ax, az, 0) : 0;
    p.alive = true; p.knocked = false; p.reviveProgress = 0;
    p.hp = p.maxHp; p.shield = 0;           // Apex respawn: full health, no shield, no gear
    p.unarmed = true; p.holstered = false; p.isADS = false;
    p.velocity.set(0, 0, 0);
    p.position.set(ax, gy + 85, az);
    p.inDropship = false; p.skydiving = true; p._skydiveLaunchT = 0; p.pitch = -0.4;
    if (p.diveTrail) p.diveTrail.visible = true;
    this.fovKick = 12;
    if (window.SFX && window.SFX.playJumpPad) window.SFX.playJumpPad();
    this.showBanner(`RESPAWNED BY ${String(ally.name).replace(/^(ALLY_|ASGARD_)/, '')} • LOOT UP FAST!`, '#10b981');
  }

  updateSquadRespawn() {
    if (!this._squadSpectate || !this.matchActive) return;
    const left = Math.max(0, Math.ceil(this._respawnAt - this.matchTime));
    const ally = this.bots.find(b => b.isAlly && b.alive && !b.knocked);
    const el = document.getElementById('spectate-target-name');
    if (el) {
      const txt = ally ? `SQUAD RESPAWN IN ${left}s` : 'SQUADMATES DOWN — WAITING FOR A REVIVE';
      if (el._gwRespawnTxt !== txt) { el._gwRespawnTxt = txt; el.dataset.respawn = txt; }
    }
    if (left <= 0 && ally) this.respawnPlayerFromBanner(ally);
  }

  enterSpectatorMode() {
    const aliveBots = this.bots.filter(b => b.alive);
    if (aliveBots.length === 0) return;
    document.getElementById('match-end-modal').classList.add('hidden');
    document.getElementById('spectate-bar').classList.remove('hidden');
    this.isSpectating = true;
    this.matchActive = true;
  }

  endMatch(isChampion, placement) {
    this.matchActive = false;
    if (document.exitPointerLock) document.exitPointerLock();

    this.saveCareerStats(isChampion, this.player.kills, this.player.damageDealt);

    const modal = document.getElementById('match-end-modal');
    const title = document.getElementById('match-end-title');
    const subtitle = document.getElementById('match-end-subtitle');
    const stats = document.getElementById('match-end-stats');
    const specBtn = document.getElementById('btn-spectate-match');

    if (modal && title && subtitle && stats) {
      modal.classList.remove('hidden');
      const totalContenders = this.isClassicMode ? 10 : (window.GODWARS_DATA.MATCH_CONFIG.totalPlayers || 16);
      if (isChampion) {
        title.textContent = this.isClassicMode ? 'ASGARD VICTORY (5v5)' : 'CHAMPION OF ASGARD';
        title.style.color = '#fbbf24';
        subtitle.textContent = this.isClassicMode
          ? `FINAL SCORE: ASGARD ${this.classicScore.blue} — ${this.classicScore.red} HELHEIM`
          : `YOUR SQUAD CONQUERED THE GOD WARS BATTLE ROYALE (#1 / ${totalContenders})`;
        window.SFX.playAbility('ultimate');
        window.SFX.announce('You are the Champion of Asgard.');
        const winHero = this.player.heroId;
        setTimeout(() => {
          if (window.SFX && window.SFX.playHeroLine) {
            window.SFX.playHeroLine(winHero, 'victory', { force: true });
          }
        }, 2300);
        if (specBtn) specBtn.classList.add('hidden');
      } else {
        title.textContent = this.isClassicMode ? 'HELHEIM WINS (5v5)' : 'SQUAD ELIMINATED';
        title.style.color = '#f43f5e';
        subtitle.textContent = this.isClassicMode
          ? `FINAL SCORE: ASGARD ${this.classicScore.blue} — ${this.classicScore.red} HELHEIM`
          : `PLACEMENT: #${placement} OF ${totalContenders} CONTENDERS`;
        window.SFX.announce('squad_eliminated');
        if (specBtn) specBtn.classList.toggle('hidden', this.isClassicMode || this.bots.filter(b => b.alive).length === 0);
      }

      const hData = window.GODWARS_DATA.HEROES[this.player.heroId];
      const rankInfo = this.getRankInfo(this.career.rp);
      const acc = this.player.shotsFired > 0 ? Math.round((this.player.shotsHit / this.player.shotsFired) * 100) : 0;

      // BATCH 3: Apex Death Recap Card
      const recapEl = document.getElementById('match-death-recap');
      if (recapEl) {
        if (!isChampion && this.player.lastDamageSource) {
          const src = this.player.lastDamageSource;
          recapEl.classList.remove('hidden');
          recapEl.innerHTML = `<b>☠️ DEATH RECAP:</b> Eliminated by <span style="color:#fde047">${src.attackerName}</span> using <b>${src.weaponName}</b> (Final Hit: ${src.amount} DMG) • Accuracy: ${acc}% • Headshots: ${this.player.headshotsLanded || 0}`;
        } else {
          recapEl.classList.add('hidden');
        }
      }

      stats.innerHTML = `
        <div class="end-stat-box"><span>HERO</span><b>${hData.name}</b></div>
        <div class="end-stat-box"><span>PLACEMENT</span><b>#${placement} / ${totalContenders}</b></div>
        <div class="end-stat-box"><span>ELIMINATIONS</span><b>${this.player.kills}</b></div>
        <div class="end-stat-box"><span>DAMAGE DEALT</span><b>${Math.round(this.player.damageDealt)}</b></div>
        <div class="end-stat-box"><span>ACCURACY / HS</span><b>${acc}% (${this.player.headshotsLanded || 0} HS)</b></div>
        <div class="end-stat-box"><span>CAREER RANK</span><b style="color:${rankInfo.color}">${rankInfo.name}</b></div>
      `;

      // BATCH 3: Animated Match XP & Account Level Progress Bar
      const xpBox = document.getElementById('match-xp-progress');
      if (xpBox) {
        const survivalXp = Math.round(this.matchTime * 4);
        const killXp = this.player.kills * 150;
        const dmgXp = Math.round(this.player.damageDealt * 0.6);
        const winXp = isChampion ? 600 : 120;
        const totalXpGain = survivalXp + killXp + dmgXp + winXp;
        this.career.xp = (this.career.xp || 0) + totalXpGain;
        const acctLevel = Math.floor(this.career.xp / 1000) + 1;
        const levelPct = Math.round(((this.career.xp % 1000) / 1000) * 100);
        try { localStorage.setItem('godwars_career_v2', JSON.stringify(this.career)); } catch (e) {}
        xpBox.innerHTML = `
          <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:900;">
            <span style="color:#fbbf24">ASGARD PASS LV.${acctLevel}</span>
            <span style="color:#38bdf8">+${totalXpGain} MATCH XP (Surv: ${survivalXp} • Kills: ${killXp} • Dmg: ${dmgXp})</span>
          </div>
          <div class="xp-bar-track"><div class="xp-bar-fill" style="width:${levelPct}%"></div></div>
        `;
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.GAME = new GodWarsGame();
});
