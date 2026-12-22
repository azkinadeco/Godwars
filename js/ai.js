/**
 * GOD WARS: ASGARD ROYALE — SMART SQUAD & CONTENDER AI ENGINE
 * - Supports Trios Squad Royale (2 Allied AI God Squadmates on Player's Team 0 + Rival 3-God Squads!)
 * - Supports Solos Free-For-All (16 Independent Contenders) & Firing Range Combat Dummies
 * - Allied Squadmates follow Player & Player Pings [F], focus-fire hostiles, and REVIVE Knocked Player/Teammates!
 * - 3D Glowing Bifrost Skydive Trails during aerial drop
 */

const _aiV1 = new THREE.Vector3();
const _aiV2 = new THREE.Vector3();
const _aiV3 = new THREE.Vector3();
const _aiV4 = new THREE.Vector3();

class AIContender {
  constructor(id, name, heroId, weaponId, game, isDummy = false, teamId = null, isAlly = false) {
    this.id = id;
    this.name = name;
    this.heroId = heroId;
    this.weaponId = weaponId;
    this.game = game;
    this.isPlayer = false;
    this.isDummy = isDummy;
    this.teamId = teamId !== null ? teamId : (id + 1);
    this.isAlly = isAlly;

    const hData = window.GODWARS_DATA.HEROES[heroId] || window.GODWARS_DATA.HEROES.thor;
    this.maxHp = hData.maxHp || 100;
    this.hp = this.maxHp;
    this.shieldTier = isDummy ? ((id % 4) + 2) : isAlly ? 2 : ((id % 3) + 1);
    const tierInfo = window.GODWARS_DATA.EVO_TIERS[this.shieldTier] || window.GODWARS_DATA.EVO_TIERS[2];
    this.maxShield = tierInfo.maxShield;
    this.shield = this.maxShield;

    this.alive = true;
    this.knocked = false;
    this.knockedHp = 80;
    this.knockdownShieldHp = 100;
    this.bleedoutTimer = 24.0;
    this.reviveProgress = 0;
    this.inDropship = !isDummy;
    this.skydiving = false;
    this.chuteDeployed = false;
    this.unarmed = !isDummy && !(game && (game.isClassicMode || game.isFiringRange));
    this.holstered = this.unarmed;
    this._groundUnarmedTime = 0;
    this._meleeTimer = 0;
    this.kills = 0;
    this.damageDealt = 0;
    this.ultCharge = 35;

    const pois = window.GODWARS_DATA.POIS;
    // Squads drop together at the same POI!
    const poiIndex = isAlly ? 0 : (this.teamId % pois.length);
    const poi = pois[poiIndex];
    const angle = (id * 2.1) % (Math.PI * 2);
    const dist = 6 + (id % 3) * 7;
    this.dropTarget = new THREE.Vector3(
      poi.x + Math.cos(angle) * dist,
      0,
      poi.z + Math.sin(angle) * dist
    );
    this.dropDelay = isAlly ? 1.5 : (2.2 + ((this.teamId % 10) / 10) * 6.5);

    const dropH = (window.GODWARS_DATA.MATCH_CONFIG && window.GODWARS_DATA.MATCH_CONFIG.dropshipHeight) || 215;
    this.position = new THREE.Vector3(this.dropTarget.x, isDummy ? 0 : dropH, this.dropTarget.z);
    this.velocity = new THREE.Vector3();
    this.moveTarget = this.dropTarget.clone();

    this.fireTimer = 0;
    this.tacticalTimer = 6 + Math.random() * 7;
    this.retargetTimer = 0;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.flashBlindTimer = 0;
    this.slowTimer = 0;
    this.cloakTimer = 0;
    this.ultBuffTimer = 0;

    this.mesh = window.ModelFactory.createHeroModel(heroId);
    this.mesh.position.copy(this.position);
    this.mesh.visible = isDummy;

    // 3D Skydive Trail Ribbon attached to Hero
    const trailGeo = new THREE.CylinderGeometry(0.08, 0.45, 7.5, 8);
    const trailMat = new THREE.MeshBasicMaterial({
      color: isAlly ? 0x38bdf8 : hData.hexColor,
      transparent: true,
      opacity: 0.65
    });
    this.diveTrail = new THREE.Mesh(trailGeo, trailMat);
    this.diveTrail.position.set(0, 4.2, 0);
    this.diveTrail.visible = false;
    this.mesh.add(this.diveTrail);

    // Lightweight 3D Divine God-Wings + Halo Canopy for PUBG-style slow mythological descent
    const wings = new THREE.Group();
    const wMat = new THREE.MeshBasicMaterial({ color: isAlly ? 0x38bdf8 : hData.hexColor, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false });
    const gMat = new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    const leftWing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 0.06), wMat);
    leftWing.position.set(-1.3, 1.55, -0.35);
    leftWing.rotation.z = 0.28;
    const rightWing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 0.06), wMat);
    rightWing.position.set(1.3, 1.55, -0.35);
    rightWing.rotation.z = -0.28;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.06, 6, 18), gMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, 2.55, 0);
    wings.add(leftWing, rightWing, halo);
    wings.userData = { leftWing, rightWing, halo };
    wings.visible = false;
    this.mesh.add(wings);
    this.divineWings = wings;

    this.game.scene.add(this.mesh);
  }

  update(dt, elapsedMatchTime) {
    if (!this.alive) return;

    if (this.isDummy) {
      const rs = this.game.rangeSettings || { movingDummies: true, combatDummies: false };
      if (rs.movingDummies) {
        const amp = this.id % 2 === 1 ? 7.5 : 4.5;
        const spd = this.id % 2 === 1 ? 2.1 : 1.4;
        this.position.x = this.dropTarget.x + Math.sin(elapsedMatchTime * spd + this.id) * amp;
      }
      this.position.y = this.game.world.getGroundHeight(this.position.x, this.position.z, this.position.y);
      this.mesh.position.copy(this.position);
      if (this.game.player && this.game.player.alive) {
        const toP = this.game.player.position.clone().sub(this.position);
        this.mesh.rotation.y = Math.atan2(toP.x, toP.z);
        if (rs.combatDummies && toP.length() < 42) {
          this.fireTimer -= dt;
          if (this.fireTimer <= 0) {
            this.fireTimer = 0.85 + Math.random() * 0.45;
            const origin = this.position.clone().add(new THREE.Vector3(0, 1.5, 0));
            const dir = this.game.player.position.clone().add(new THREE.Vector3(0, 1.2, 0)).sub(origin).normalize();
            dir.x += (Math.random() - 0.5) * 0.14;
            dir.y += (Math.random() - 0.5) * 0.12;
            dir.z += (Math.random() - 0.5) * 0.14;
            this.game.combat.fireWeapon(this, origin, dir.normalize(), this.weaponId, false);
          }
        }
      }
      return;
    }

    // Handle Knocked Down (DBNO) Crawling & Bleedout
    if (this.knocked) {
      this.bleedoutTimer -= dt;
      // Crawl slowly toward nearest living teammate
      const ally = this.findNearestLivingTeammate();
      if (ally) {
        const toAlly = ally.position.clone().sub(this.position);
        toAlly.y = 0;
        if (toAlly.length() > 2.2) {
          toAlly.normalize();
          this.position.x += toAlly.x * 1.6 * dt;
          this.position.z += toAlly.z * 1.6 * dt;
          this.position.y = this.game.world.getGroundHeight(this.position.x, this.position.z, this.position.y);
          this.mesh.position.copy(this.position);
        }
      }
      if (this.game.player) {
        const toP = this.game.player.position.clone().sub(this.position);
        this.mesh.rotation.y = Math.atan2(toP.x, toP.z);
      }
      if (this.bleedoutTimer <= 0) {
        const kb = this.knockedBy && this.knockedBy.alive ? this.knockedBy : null;
        this.game.combat.handleElimination(kb, this, 'Bleedout');
      }
      return;
    }

    if (this.flashBlindTimer > 0) this.flashBlindTimer -= dt;
    if (this.slowTimer > 0) this.slowTimer -= dt;
    if (this.cloakTimer > 0) this.cloakTimer -= dt;
    if (this.ultBuffTimer > 0) this.ultBuffTimer -= dt;
    if (this.hitFlinchTimer > 0) {
      this.hitFlinchTimer -= dt;
      if (this.mesh && this.mesh.userData.torso) {
        this.mesh.userData.torso.rotation.x = -Math.sin((this.hitFlinchTimer / 0.22) * Math.PI) * 0.36;
      }
    } else if (this.mesh && this.mesh.userData.torso) {
      this.mesh.userData.torso.rotation.x = 0;
    }
    this.ultCharge = Math.min(100, this.ultCharge + dt * 1.4);

    // 1. Dropship & Skydive Phase
    if (this.inDropship) {
      // Allied Squadmates wait for Player to jump (or jump with Player!)
      const playerJumped = this.game.player && !this.game.player.inDropship;
      const shouldJump = this.isAlly ? playerJumped : (elapsedMatchTime >= this.dropDelay);

      if (shouldJump && this.game.dropship) {
        this.inDropship = false;
        this.skydiving = true;
        this.position.copy(this.game.dropship.position);
        this.position.x += (Math.random() - 0.5) * 7;
        this.position.z += (Math.random() - 0.5) * 7;
        this.mesh.visible = true;
        if (this.diveTrail) this.diveTrail.visible = true;
      } else {
        return;
      }
    }

    if (this.skydiving) {
      // Allied Squadmates follow the Player's landing spot during skydive!
      if (this.isAlly && this.game.player) {
        const offsetAngle = this.id * 2.4;
        this.dropTarget.set(
          this.game.player.position.x + Math.cos(offsetAngle) * 7,
          0,
          this.game.player.position.z + Math.sin(offsetAngle) * 7
        );
      }

      const groundY = this.game.world.getGroundHeight(this.position.x, this.position.z, this.position.y);
      const heightAbove = this.position.y - groundY;

      // Auto-deploy Divine God-Wings below 68m just like the player so everyone glides down slowly together!
      if (!this.chuteDeployed && heightAbove <= 68) {
        this.chuteDeployed = true;
      }
      if (this.divineWings) {
        this.divineWings.visible = this.chuteDeployed;
        if (this.chuteDeployed) {
          const flap = Math.sin(performance.now() * 0.007 + this.id) * 0.16;
          this.divineWings.userData.leftWing.rotation.z = 0.28 + flap;
          this.divineWings.userData.rightWing.rotation.z = -0.28 - flap;
          this.divineWings.userData.halo.rotation.z += dt * 1.4;
        }
      }
      if (this.diveTrail) this.diveTrail.visible = !this.chuteDeployed;

      const toDrop = this.dropTarget.clone().sub(this.position);
      toDrop.y = 0;
      const horizSpeed = this.chuteDeployed ? 12.5 : 26.0;
      if (toDrop.length() > 2) {
        toDrop.normalize();
        this.position.x += toDrop.x * horizSpeed * dt;
        this.position.z += toDrop.z * horizSpeed * dt;
        this.mesh.rotation.y = Math.atan2(toDrop.x, toDrop.z);
      }
      const fallSpeed = this.chuteDeployed ? 6.4 : 22.0;
      this.position.y -= fallSpeed * dt;
      if (this.position.y <= groundY) {
        this.position.y = groundY;
        this.skydiving = false;
        this.chuteDeployed = false;
        if (this.diveTrail) this.diveTrail.visible = false;
        if (this.divineWings) this.divineWings.visible = false;
      }
      this.mesh.position.copy(this.position);
      return;
    }

    if (this.diveTrail && this.diveTrail.visible) this.diveTrail.visible = false;
    if (this.divineWings && this.divineWings.visible) this.divineWings.visible = false;
    if (this._meleeTimer > 0) this._meleeTimer = Math.max(0, this._meleeTimer - dt);

    // Survival Hot-Drop: Bots stay unarmed (melee-only) until they physically loot a weapon on the map!
    if (this.unarmed) {
      this._groundUnarmedTime = (this._groundUnarmedTime || 0) + dt;
      this._lootScanTimer = (this._lootScanTimer || 0) - dt;
      if (this._lootScanTimer <= 0 || !this._cachedLootTarget) {
        this._lootScanTimer = 0.45 + (this.id % 5) * 0.06;
        this._cachedLootTarget = this.findNearestWeaponLoot();
      }
      const lootTarget = this._cachedLootTarget;
      if (lootTarget) {
        if ((lootTarget.kind === 'ground' && lootTarget.ref && lootTarget.ref.taken) ||
            (lootTarget.kind === 'bin' && lootTarget.ref && lootTarget.ref.emptied)) {
          this._cachedLootTarget = null;
        } else {
          this.moveTarget.set(lootTarget.x, 0, lootTarget.z);
          const dLoot = Math.hypot(this.position.x - lootTarget.x, this.position.z - lootTarget.z);
          if (dLoot < 3.4) {
            this.unarmed = false;
            this.holstered = false;
            this._cachedLootTarget = null;
            if (lootTarget.weaponId && window.GODWARS_DATA.WEAPONS[lootTarget.weaponId]) {
              this.weaponId = lootTarget.weaponId;
            }
            if (lootTarget.kind === 'ground' && lootTarget.ref) {
              lootTarget.ref.taken = true;
              if (lootTarget.ref.mesh) lootTarget.ref.mesh.visible = false;
            } else if (lootTarget.kind === 'bin' && lootTarget.ref) {
              lootTarget.ref.emptied = true;
              if (lootTarget.ref.lid) lootTarget.ref.lid.rotation.x = -1.15;
            }
          }
        }
      } else if (this._groundUnarmedTime > 20) {
        this.unarmed = false;
        this.holstered = false;
        this.weaponId = (this.id % 2 === 0) ? 'uzi' : 'magnum';
      }
    }

    // 2. Check Ragnarok Storm Ring Damage (skipped in Classic 10v10 TDM!)
    const distToRingCenter = this.game.isClassicMode ? 0 : Math.hypot(
      this.position.x - this.game.ringCenter.x,
      this.position.z - this.game.ringCenter.z
    );
    if (!this.game.isClassicMode && distToRingCenter > this.game.ringRadius) {
      this.ringDmgAccum = (this.ringDmgAccum || 0) + this.game.ringDamagePerSec * dt;
      if (this.ringDmgAccum >= 2) {
        const dmg = Math.floor(this.ringDmgAccum);
        this.ringDmgAccum -= dmg;
        this.game.combat.applyDamage(null, this, dmg, 'Ragnarok Storm Ring');
        if (!this.alive) return;
      }
    }

    // 3. Squad Revive Behaviour: Check if a Teammate (or Player!) is Knocked Down nearby! (Throttled to 2.5Hz)
    this._reviveScanTimer = (this._reviveScanTimer || 0) - dt;
    if (this._reviveScanTimer <= 0) {
      this._reviveScanTimer = 0.38 + (this.id % 4) * 0.05;
      this._cachedKnockedTeammate = this.findKnockedTeammate();
    }
    const knockedTeammate = (this._cachedKnockedTeammate && this._cachedKnockedTeammate.alive && this._cachedKnockedTeammate.knocked)
      ? this._cachedKnockedTeammate : null;
    if (knockedTeammate && (!this.currentEnemy || this.position.distanceTo(knockedTeammate.position) < 22)) {
      const distToKnocked = this.position.distanceTo(knockedTeammate.position);
      if (distToKnocked > 2.2) {
        const dir = _aiV1.subVectors(knockedTeammate.position, this.position).normalize();
        this.position.x += dir.x * 7.4 * dt;
        this.position.z += dir.z * 7.4 * dt;
        this.mesh.rotation.y = Math.atan2(dir.x, dir.z);
      } else {
        // Perform Revive!
        knockedTeammate.reviveProgress = (knockedTeammate.reviveProgress || 0) + dt;
        if (knockedTeammate.isPlayer) {
          this.game.showBanner(`SQUADMATE ${this.name} REVIVING YOU (${Math.min(100, Math.round((knockedTeammate.reviveProgress / 3.0) * 100))}%)...`, '#10b981');
        }
        if (knockedTeammate.reviveProgress >= 3.0) {
          knockedTeammate.reviveProgress = 0;
          this.game.combat.completeRevive(this, knockedTeammate);
        }
      }
      this.updatePhysicsAndGround(dt);
      return;
    }

    // 4. Target Acquisition & Squad Following
    this.retargetTimer -= dt;
    if (this.retargetTimer <= 0) {
      this.retargetTimer = 0.55 + Math.random() * 0.35;
      this.currentEnemy = this.findBestTarget();

      if (this.game.isClassicMode) {
        // Classic 10v10 PB/COD 3-Lane Aggressive Waypoints (West Foundry / Center Valhalla / East Hangar)
        const lane = this.id % 3;
        const lx = lane === 0 ? -28 : lane === 1 ? 0 : 28;
        const pushZ = this.teamId === 0 ? (-10 - Math.random() * 14) : (10 + Math.random() * 14);
        this.moveTarget.set(lx + (Math.random() - 0.5) * 10, 0, pushZ);
      } else if (distToRingCenter > this.game.ringRadius * 0.85) {
        const angle = Math.atan2(
          this.game.ringCenter.z - this.position.z,
          this.game.ringCenter.x - this.position.x
        ) + (Math.random() - 0.5) * 0.4;
        const step = Math.min(35, distToRingCenter * 0.5);
        this.moveTarget.set(
          this.position.x + Math.cos(angle) * step,
          0,
          this.position.z + Math.sin(angle) * step
        );
      } else if (this.isAlly && this.game.player && this.game.player.alive) {
        // Allied Squadmates follow Player's Active Ping or stay in squad formation around Player!
        if (this.game.activePing && this.game.activePing.ttl > 0) {
          this.moveTarget.copy(this.game.activePing.position);
        } else {
          const formAngle = this.id * 2.2 + this.game.player.yaw;
          this.moveTarget.set(
            this.game.player.position.x + Math.sin(formAngle) * 8.5,
            this.game.player.position.y,
            this.game.player.position.z + Math.cos(formAngle) * 8.5
          );
        }
      } else if (!this.currentEnemy && Math.hypot(this.position.x - this.moveTarget.x, this.position.z - this.moveTarget.z) < 5) {
        // (horizontal: waypoints sit at y = 0, so a 3D check never fired on upper floors and bots idled there)
        const r = Math.random() * (this.game.ringRadius * 0.72);
        const a = Math.random() * Math.PI * 2;
        this.moveTarget.set(
          this.game.ringCenter.x + Math.cos(a) * r,
          0,
          this.game.ringCenter.z + Math.sin(a) * r
        );
      }

      if (Math.random() < 0.35) this.strafeDir *= -1;
    }

    // 5. Movement & Tactical Cover / Shield Battery Retreat Physics (P1-4)
    let speed = this.isAlly ? 7.2 : 6.5;
    if (this.slowTimer > 0) speed *= 0.55;
    if (this.cloakTimer > 0) speed *= 1.25;
    if (this.batteryCooldown > 0) this.batteryCooldown -= dt;

    // Trigger Apex Tactical Shield Battery Retreat when Shield cracks in combat!
    if (!this.isHealingBattery && this.shield <= 0 && this.hp < 85 && (this.batteryCooldown || 0) <= 0 && this.currentEnemy) {
      this.isHealingBattery = true;
      this.batteryTimer = 2.6;
      this.batteryCooldown = 14.0;
      if (!this.batteryAura) {
        this.batteryAura = new THREE.Mesh(
          new THREE.TorusGeometry(0.85, 0.06, 8, 24),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 })
        );
        this.batteryAura.rotation.x = Math.PI / 2;
        this.batteryAura.position.y = 1.05;
        this.mesh.add(this.batteryAura);
      }
      this.batteryAura.visible = true;
      if (this.game.player) {
        const dx = this.position.x - this.game.player.position.x;
        const dz = this.position.z - this.game.player.position.z;
        const rel = Math.atan2(dx, -dz) + this.game.player.yaw;
        window.SFX.playShieldBatteryHum(Math.sin(rel));
      }
    }

    if (this.isHealingBattery) {
      this.batteryTimer -= dt;
      speed *= 0.85;
      if (this.batteryAura) {
        this.batteryAura.position.y = 0.45 + ((2.6 - this.batteryTimer) / 2.6) * 1.35;
      }
      if (this.batteryTimer <= 0) {
        this.isHealingBattery = false;
        this.shield = this.maxShield;
        if (this.batteryAura) this.batteryAura.visible = false;
      }
    }

    const moveVec = _aiV1.set(0, 0, 0);
    if (!this.unarmed && this.currentEnemy && distToRingCenter <= this.game.ringRadius * 0.95) {
      const toEnemy = _aiV2.subVectors(this.currentEnemy.position, this.position);
      const dist = toEnemy.length();
      toEnemy.y = 0;
      if (toEnemy.lengthSq() > 0.001) toEnemy.normalize();

      this.mesh.rotation.y = Math.atan2(toEnemy.x, toEnemy.z);

      const strafe = _aiV3.set(-toEnemy.z * this.strafeDir, 0, toEnemy.x * this.strafeDir);
      if (this.isHealingBattery) {
        moveVec.addScaledVector(toEnemy, -0.95);
        moveVec.addScaledVector(strafe, 0.85);
      } else {
        moveVec.addScaledVector(strafe, 0.75);
        if (dist > 26) moveVec.addScaledVector(toEnemy, 0.75);
        else if (dist < 11) moveVec.addScaledVector(toEnemy, -0.65);
      }
    } else {
      const toWay = _aiV2.subVectors(this.moveTarget, this.position);
      toWay.y = 0;
      if (toWay.length() > 2.2) {
        toWay.normalize();
        moveVec.copy(toWay);
        this.mesh.rotation.y = Math.atan2(toWay.x, toWay.z);
      }
    }

    // Bots have no navmesh: inside a building, wall-sliding toward a far waypoint can pin them to an
    // inner wall for minutes. Progress watchdog -> walk out through the nearest door (doors auto-open).
    this._updateStuckEscape(dt, moveVec);

    // P0-4 FIXED: Smart Wall-Sliding & Obstacle Steering so bots never get stuck on building walls!
    if (this.wallAvoidTimer > 0 && this.wallAvoidDir) {
      this.wallAvoidTimer -= dt;
      moveVec.lerp(this.wallAvoidDir, 0.85);
    }

    if (moveVec.lengthSq() > 0.01) {
      moveVec.normalize();
      this.position.x += moveVec.x * speed * dt;
      this.position.z += moveVec.z * speed * dt;

      if (this.mesh.userData.mixer) {
        this.mesh.userData.mixer.update(dt);
        if (this.mesh.userData.playAnim) this.mesh.userData.playAnim('Run');
      } else if (this.mesh.userData.leftLeg) {
        const runCycle = performance.now() * 0.01;
        this.mesh.userData.leftLeg.rotation.x = Math.sin(runCycle + this.id) * 0.65;
        this.mesh.userData.rightLeg.rotation.x = -Math.sin(runCycle + this.id) * 0.65;
      }
    } else if (this.mesh.userData.mixer) {
      this.mesh.userData.mixer.update(dt);
      if (this.mesh.userData.playAnim) this.mesh.userData.playAnim('Idle');
    }

    this.updatePhysicsAndGround(dt);

    // 6. Combat Firing & Hero Abilities (Paused while popping Shield Battery!)
    if (this.currentEnemy && this.flashBlindTimer <= 0 && !this.isHealingBattery) {
      const eyeOrigin = _aiV1.set(this.position.x, this.position.y + 1.55, this.position.z);
      const targetCenter = _aiV2.set(this.currentEnemy.position.x, this.currentEnemy.position.y + 1.25, this.currentEnemy.position.z);
      const dist = eyeOrigin.distanceTo(targetCenter);

      if (this.unarmed) {
        // Unarmed Survival hot-drop: melee punch only if enemy is within 3.2m!
        this.fireTimer -= dt;
        if (dist <= 3.2 && this.fireTimer <= 0) {
          this.fireTimer = 0.72;
          this._meleeTimer = 0.36;
          this.game.combat.applyDamage(this, this.currentEnemy, 26, 'Divine Melee');
        }
      } else if (dist <= 70) {
        // Cache LOS raycast for 0.22s per bot (cuts 31-bot ballistic raycasts by ~85%!)
        this._losTimer = (this._losTimer || 0) - dt;
        if (this._losTimer <= 0 || this._losTarget !== this.currentEnemy) {
          this._losTimer = 0.22 + (this.id % 5) * 0.03;
          this._losTarget = this.currentEnemy;
          this._losOk = this.hasLineOfSight(eyeOrigin, targetCenter);
        }
        if (this._losOk) {
        this.fireTimer -= dt;
        const wData = window.GODWARS_DATA.WEAPONS[this.weaponId] || window.GODWARS_DATA.WEAPONS.m4a1;
        const fireInterval = Math.max(0.14, (60 / wData.rpm) * 1.8);

        if (this.fireTimer <= 0) {
          this.fireTimer = fireInterval + Math.random() * 0.11;
          const aimDir = _aiV3.subVectors(targetCenter, eyeOrigin).normalize();
          const spreadAmt = this.isAlly ? 0.048 : 0.068;
          aimDir.x += (Math.random() - 0.5) * spreadAmt;
          aimDir.y += (Math.random() - 0.5) * spreadAmt;
          aimDir.z += (Math.random() - 0.5) * spreadAmt;
          aimDir.normalize();

          const distToPlayer = this.game.player ? this.position.distanceTo(this.game.player.position) : 50;
          let pan = 0;
          if (this.game.player) {
            const dx = this.position.x - this.game.player.position.x;
            const dz = this.position.z - this.game.player.position.z;
            pan = Math.sin(Math.atan2(dx, -dz) + this.game.player.yaw);
          }
          window.SFX.playGunshot(this.weaponId, distToPlayer, false, pan);
          this.game.combat.fireWeapon(this, eyeOrigin, aimDir, wData);
        }

        this.tacticalTimer -= dt;
        if (this.tacticalTimer <= 0 && dist < 36) {
          this.tacticalTimer = 14 + Math.random() * 6;
          const aimDir = _aiV4.subVectors(targetCenter, eyeOrigin).normalize();
          if (this.ultCharge >= 100 && Math.random() < 0.45) {
            this.ultCharge = 0;
            this.game.combat.triggerHeroUltimate(this, eyeOrigin, aimDir);
          } else {
            this.game.combat.triggerHeroTactical(this, eyeOrigin, aimDir);
          }
        }

        // BATCH 8: Smart Tactical Bot Grenade Throwing (Solar Bomb / Arc Star!)
        this.grenadeTimer = (this.grenadeTimer === undefined) ? (8 + Math.random() * 9) : (this.grenadeTimer - dt);
        if (this.grenadeTimer <= 0 && dist > 10 && dist < 32) {
          this.grenadeTimer = 15 + Math.random() * 8;
          const aimDir = _aiV4.subVectors(targetCenter, eyeOrigin).normalize();
          const gType = Math.random() < 0.5 ? 'solar_bomb' : 'yggdrasil_arc';
          this.game.combat.throwGrenade(this, eyeOrigin, aimDir, gType);
        }
        }
      }
    } else if (this.hp < this.maxHp * 0.7 || this.shield < this.maxShield * 0.6) {
      this.shield = Math.min(this.maxShield, this.shield + 5 * dt);
      this.hp = Math.min(this.maxHp, this.hp + 3 * dt);
    }
  }

  _updateStuckEscape(dt, moveVec) {
    const fighting = this.currentEnemy && !this.unarmed;
    if (this._escT > 0) {
      if (fighting) { this._escT = 0; return; }
      this._escT -= dt;
      const dx = this._escTarget.x - this.position.x, dz = this._escTarget.z - this.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.6) {
        if (this._escStage === 1 && this._escOut) { this._escTarget.copy(this._escOut); this._escStage = 2; }
        else this._escT = 0;
      } else {
        moveVec.set(dx / d, 0, dz / d);
        this.mesh.rotation.y = Math.atan2(dx, dz);
      }
      return;
    }
    if (fighting || moveVec.lengthSq() < 0.01) { this._wdT = 0; return; }
    this._wdT = (this._wdT || 0) + dt;
    if (this._wdT < 1.6) return;
    this._wdT = 0;
    // progress = getting closer to the goal (moving around, e.g. a failed door detour, does not count)
    const goal = this.moveTarget;
    const dGoal = Math.hypot(goal.x - this.position.x, goal.z - this.position.z);
    const newGoal = !this._wdGoal || Math.hypot(goal.x - this._wdGoal.x, goal.z - this._wdGoal.z) > 6;
    (this._wdGoal || (this._wdGoal = new THREE.Vector3())).copy(goal);
    const prev = this._wdDist;
    this._wdDist = dGoal;
    if (newGoal || prev === undefined || dGoal < prev - 1.0) { this._stuckStrikes = 0; return; }
    this._stuckStrikes = (this._stuckStrikes || 0) + 1;
    this._escTarget = this._escTarget || new THREE.Vector3();
    // Upper floors / roofs (bots land there from the drop) have no door and bots cannot take stairs.
    // After ~6 s of no progress, and only where the player cannot see it, set the bot down outside.
    if (this._stuckStrikes >= 4 && this._unstickOutside()) { this._stuckStrikes = 0; return; }
    let best = null, bd = 30;
    for (const door of (this.game.world.doors || [])) {
      if (door.broken || door === this._lastEscDoor || Math.abs((door.y || 0) - this.position.y) > 2.5) continue;
      const d = Math.hypot(door.closedX - this.position.x, door.closedZ - this.position.z);
      if (d < bd) { bd = d; best = door; }
    }
    if (best) {
      this._lastEscDoor = best;
      this._escTarget.set(best.closedX, 0, best.closedZ);
      const ox = best.closedX - this.position.x, oz = best.closedZ - this.position.z, ol = Math.hypot(ox, oz) || 1;
      this._escOut = (this._escOut || new THREE.Vector3()).set(best.closedX + ox / ol * 4, 0, best.closedZ + oz / ol * 4);
      this._escStage = 1; this._escT = 6;
    } else {
      const a = Math.random() * Math.PI * 2;
      this._escTarget.set(this.position.x + Math.cos(a) * 12, 0, this.position.z + Math.sin(a) * 12);
      this._escOut = null; this._escStage = 2; this._escT = 2.5;
    }
  }

  _unstickOutside() {
    const P = this.game.player;
    if (P && P.alive && Math.hypot(P.position.x - this.position.x, P.position.z - this.position.z) < 45) return false;
    const W = this.game.world;
    const bld = (W.buildings || []).find(b => Math.abs(this.position.x - b.cx) < b.width / 2 + 1 && Math.abs(this.position.z - b.cz) < b.depth / 2 + 1);
    let x = this.position.x, z = this.position.z;
    if (bld) {
      // nearest outer face, 3 m clear of it
      const dx = this.position.x - bld.cx, dz = this.position.z - bld.cz;
      const ex = bld.width / 2 - Math.abs(dx), ez = bld.depth / 2 - Math.abs(dz);
      if (ex < ez) x = bld.cx + Math.sign(dx || 1) * (bld.width / 2 + 3);
      else z = bld.cz + Math.sign(dz || 1) * (bld.depth / 2 + 3);
    } else {
      const a = Math.random() * Math.PI * 2;
      x += Math.cos(a) * 4; z += Math.sin(a) * 4;
    }
    const y = W.getGroundHeight(x, z, 0);
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    if (this.mesh) this.mesh.position.copy(this.position);
    this._escT = 0;
    return true;
  }

  updatePhysicsAndGround(dt) {
    this.velocity.y -= 24 * dt;
    this.position.y += this.velocity.y * dt;

    const preX = this.position.x;
    const preZ = this.position.z;
    const col = this.game.world.resolveHorizontalCollision(this.position.x, this.position.z, this.position.y, 0.48);
    const pushX = col.x - preX;
    const pushZ = col.z - preZ;
    this.position.x = col.x;
    this.position.z = col.z;

    // P0-4: If pushed by a building wall, steer tangentially around the corner & vault low cover!
    const pushMag = Math.hypot(pushX, pushZ);
    if (pushMag > 0.015) {
      const side = (this.id % 2 === 0) ? 1 : -1;
      if (!this.wallAvoidDir) this.wallAvoidDir = new THREE.Vector3();
      this.wallAvoidDir.set(-pushZ * side, 0, pushX * side).normalize();
      this.wallAvoidTimer = 0.72;
      this.stuckCounter = (this.stuckCounter || 0) + dt;
      if (this.stuckCounter > 0.45 && this.velocity.y === 0) {
        this.velocity.y = 10.2; // Auto-jump over low cover/walls
        this.stuckCounter = 0;
      }
    } else {
      this.stuckCounter = 0;
    }

    const groundY = this.game.world.getGroundHeight(this.position.x, this.position.z, this.position.y);
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      this.velocity.y = 0;
    }

    for (const pad of this.game.world.jumpPads) {
      if (Math.hypot(this.position.x - pad.x, this.position.z - pad.z) < pad.radius && this.position.y < 1.2) {
        this.velocity.y = 18.5;
      }
    }

    this.mesh.position.copy(this.position);
  }

  hasLineOfSight(origin, targetPos) {
    // Same ballistic grid as bullets: walls/slabs/props/rocks/closed doors/hills block sight,
    // window and doorway gaps don't. Stops 0.6 m short so the target's own cover lip doesn't count.
    const W = this.game.world;
    const dx = targetPos.x - origin.x, dy = targetPos.y - origin.y, dz = targetPos.z - origin.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1.5) return true;
    const reach = dist - 0.6;
    if (W.raycastSolids(origin.x, origin.y, origin.z, dx / dist, dy / dist, dz / dist, reach) < reach) return false;
    return !W._terrainBlocks(origin.x, origin.y, origin.z, targetPos.x, targetPos.y, targetPos.z);
  }

  findKnockedTeammate() {
    const bots = this.game.bots;
    for (let i = 0; i < bots.length; i++) {
      const t = bots[i];
      if (t !== this && t.alive && t.knocked && t.teamId === this.teamId && !t.inDropship) {
        if (this.position.distanceToSquared(t.position) < 1764) return t;
      }
    }
    const p = this.game.player;
    if (p && p !== this && p.alive && p.knocked && p.teamId === this.teamId && !p.inDropship) {
      if (this.position.distanceToSquared(p.position) < 1764) return p;
    }
    return null;
  }

  findNearestLivingTeammate() {
    const bots = this.game.bots;
    let best = null;
    let bestDSq = 999 * 999;
    for (let i = 0; i < bots.length; i++) {
      const t = bots[i];
      if (t !== this && t.alive && !t.knocked && t.teamId === this.teamId) {
        const dSq = this.position.distanceToSquared(t.position);
        if (dSq < bestDSq) { bestDSq = dSq; best = t; }
      }
    }
    const p = this.game.player;
    if (p && p !== this && p.alive && !p.knocked && p.teamId === this.teamId) {
      const dSq = this.position.distanceToSquared(p.position);
      if (dSq < bestDSq) { bestDSq = dSq; best = p; }
    }
    return best;
  }

  findNearestWeaponLoot() {
    const world = this.game && this.game.world;
    if (!world) return null;
    let best = null;
    let bestD = 95;
    if (world.groundLoot) {
      for (const gl of world.groundLoot) {
        if (!gl || gl.taken || gl.type !== 'weapon') continue;
        const d = Math.hypot(this.position.x - gl.x, this.position.z - gl.z);
        if (d < bestD) {
          bestD = d;
          best = { kind: 'ground', x: gl.x, z: gl.z, weaponId: gl.weaponId, ref: gl };
        }
      }
    }
    if (world.supplyBins) {
      for (const bin of world.supplyBins) {
        if (!bin || bin.emptied) continue;
        const d = Math.hypot(this.position.x - bin.x, this.position.z - bin.z);
        if (d < bestD) {
          bestD = d;
          best = { kind: 'bin', x: bin.x, z: bin.z, weaponId: bin.loot && bin.loot.weaponId, ref: bin };
        }
      }
    }
    return best;
  }

  findBestTarget() {
    for (const decoy of this.game.combat.decoys) {
      if (decoy.owner && decoy.owner.teamId !== this.teamId && decoy.position.distanceTo(this.position) < 38) {
        return { position: decoy.position, alive: true, isDecoy: true };
      }
    }

    let best = null;
    let bestScoreSq = 75 * 75;

    const bots = this.game.bots;
    for (let i = 0; i < bots.length; i++) {
      const t = bots[i];
      if (!t.alive || t.knocked || t === this || t.inDropship) continue;
      if (t.teamId === this.teamId) continue;
      const dSq = this.position.distanceToSquared(t.position);
      if (dSq >= bestScoreSq) continue;
      if (t.cloakTimer && t.cloakTimer > 0 && dSq > 49) continue;
      bestScoreSq = dSq;
      best = t;
    }
    const p = this.game.player;
    if (p && p.alive && !p.knocked && !p.inDropship && p.teamId !== this.teamId) {
      const dSq = this.position.distanceToSquared(p.position);
      if (dSq < bestScoreSq && !(p.cloakTimer && p.cloakTimer > 0 && dSq > 49)) {
        best = p;
      }
    }
    return best;
  }
}

window.AIContender = AIContender;
