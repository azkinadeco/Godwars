/**
 * GOD WARS — RENDER PERFORMANCE PASSES (GWPerf)
 *
 * Runs after StaticBatcher. StaticBatcher merges *neighbouring* static meshes per 64 m cell,
 * which cannot help props that repeat across the whole island (sandbags, crates, lamps, trees,
 * barriers…): each copy ended up as its own draw call (~400 calls/frame measured).
 *
 *  - instanceRepeats(): every static mesh that shares geometry + material with >= 3 others is
 *    collapsed into one THREE.InstancedMesh (one draw call per prop part for the whole map).
 *  - mergeRigid(): bakes a rigid sub-tree (first-person arms) into one mesh per material.
 *  - freezeStatic(): turns off per-frame matrix recomposition for objects that never move.
 *  - disposeTree(): frees GPU buffers of a discarded match scene (geometry leak between matches).
 *
 * Safety rules mirror StaticBatcher: never touch anything referenced from world/game state,
 * anything carrying userData (interactive), skinned/instanced/transparent meshes, or hidden parents.
 */
(function () {
  'use strict';

  function collectDynamic(root, out, depth, seen) {
    if (!root || depth > 4) return;
    if (root.isObject3D) { out.add(root); return; }
    if (typeof root !== 'object' || seen.has(root)) return;
    seen.add(root);
    if (Array.isArray(root)) { for (let i = 0; i < root.length; i++) collectDynamic(root[i], out, depth + 1, seen); return; }
    if ((typeof HTMLElement !== 'undefined' && root instanceof HTMLElement) || root.isMaterial || root.isTexture || root.isBufferGeometry) return;
    for (const k in root) {
      if (k === 'scene' || k === 'mats' || k === 'renderer' || k === 'world') continue;
      const v = root[k];
      if (v && typeof v === 'object') collectDynamic(v, out, depth + 1, seen);
    }
  }

  function dynamicSet(roots) {
    const dyn = new Set();
    const seen = new Set();
    (roots || []).forEach(r => collectDynamic(r, dyn, 0, seen));
    return dyn;
  }

  function onlyNameKeys(ud) {
    for (const k in ud) if (k !== 'name' && k !== 'staticBatch') return false;
    return true;
  }

  // A mesh is "static decor" when nothing in game state can reach it or its ancestors.
  function isStaticDecor(o, scene, dyn) {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return false;
    if (!o.visible || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return false;
    if (Array.isArray(o.material) || !o.material || o.material.transparent || o.material.isShaderMaterial) return false;
    if (o.morphTargetInfluences) return false;
    if (!onlyNameKeys(o.userData)) return false;
    let q = o;
    while (q && q !== scene) {
      if (dyn.has(q)) return false;
      if (q !== o && (!q.visible || q.isBone || q.isCamera || !onlyNameKeys(q.userData))) return false;
      q = q.parent;
    }
    return q === scene;
  }

  const _sphere = new THREE.Sphere();

  window.GWPerf = {
    dynamicSet,

    // cell: metres per spatial bucket. Measured on the survival map (avg of 4 viewpoints):
    // map-wide = 481 calls/frame, 200 m = 583, 120 m = 626, with only ~5–7% fewer triangles for the
    // culled variants — draw calls are the bottleneck, so the default is one bucket for the map.
    instanceRepeats(scene, dynRoots, minCount = 3, cell = 1e9) {
      const t0 = performance.now();
      const dyn = dynamicSet(dynRoots);
      dyn.delete(scene);
      scene.traverse(o => { if (o.isLight && o.target) dyn.add(o.target); });
      const buckets = new Map();
      scene.updateMatrixWorld(true);
      scene.traverse(o => {
        if (!isStaticDecor(o, scene, dyn)) return;
        const e = o.matrixWorld.elements;
        const key = o.geometry.uuid + '|' + o.material.uuid + '|' + Math.floor(e[12] / cell) + ',' + Math.floor(e[14] / cell);
        let b = buckets.get(key);
        if (!b) { b = { geo: o.geometry, mat: o.material, list: [], cast: 0 }; buckets.set(key, b); }
        b.list.push(o);
        if (o.castShadow) b.cast++;
      });
      let made = 0, removed = 0;
      const dropped = [];
      const tmp = new THREE.Matrix4();
      buckets.forEach(b => {
        if (b.list.length < minCount) return;
        // own geometry wrapper (shares the GPU buffers) so we can give it a map-wide bounding sphere:
        // r128 frustum-culls an InstancedMesh with the base geometry bounds only.
        const g = new THREE.BufferGeometry();
        for (const name in b.geo.attributes) g.setAttribute(name, b.geo.attributes[name]);
        if (b.geo.index) g.setIndex(b.geo.index);
        b.geo.groups.forEach(gr => g.addGroup(gr.start, gr.count, gr.materialIndex));
        if (!b.geo.boundingSphere) b.geo.computeBoundingSphere();
        const inst = new THREE.InstancedMesh(g, b.mat, b.list.length);
        const box = new THREE.Box3();
        b.list.forEach((m, i) => {
          tmp.copy(m.matrixWorld);
          inst.setMatrixAt(i, tmp);
          _sphere.copy(b.geo.boundingSphere).applyMatrix4(tmp);
          box.expandByPoint(_sphere.center.clone().addScalar(_sphere.radius));
          box.expandByPoint(_sphere.center.clone().subScalar(_sphere.radius));
        });
        inst.instanceMatrix.needsUpdate = true;
        g.boundingBox = box;
        g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        inst.castShadow = b.cast * 2 >= b.list.length;
        inst.receiveShadow = true;
        inst.name = 'gw_instanced';
        inst.matrixAutoUpdate = false;
        inst.updateMatrix();
        scene.add(inst);
        b.list.forEach(m => { m.parent.remove(m); removed++; dropped.push(m.geometry); });
        made++;
      });
      // drop the GLB wrapper groups that are now empty
      const empties = [];
      scene.traverse(o => { if (o !== scene && o.type !== 'Mesh' && !o.isLight && !o.isCamera && o.children.length === 0 && !dyn.has(o) && onlyNameKeys(o.userData) && (o.type === 'Group' || o.type === 'Object3D')) empties.push(o); });
      empties.forEach(o => o.parent && o.parent.remove(o));
      this.disposeUnreferenced(scene, dropped);
      const ms = (performance.now() - t0).toFixed(0);
      console.info(`[GWPerf] instanced ${removed} meshes -> ${made} InstancedMesh in ${ms}ms`);
      return { removed, made };
    },

    // Skip per-frame matrix recomposition for transforms nothing can reach.
    //  - actorRoots (bots, player, FX pools, camera…): their whole sub-trees are left alone (rigs, bones).
    //  - worldRoots (loot, bins, doors, ring…): the referenced object itself keeps updating, but its
    //    unreferenced children (static parts, hidden GLB placeholders) are frozen; three.js still
    //    re-multiplies their world matrix whenever the parent moves, so they follow correctly.
    //  - anything referenced from any object's userData (rig parts, magazines, arm groups) stays live.
    freezeStatic(scene, worldRoots, actorRoots) {
      const dynW = dynamicSet(worldRoots);
      const dynA = dynamicSet(actorRoots);
      dynW.delete(scene); dynA.delete(scene);
      const udRefs = new Set();
      const scanUD = (v, d) => {
        if (!v || typeof v !== 'object' || d > 3) return;
        if (v.isObject3D) { udRefs.add(v); return; }
        if (v.isMaterial || v.isTexture || v.isBufferGeometry) return;
        if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) scanUD(v[i], d + 1); return; }
        for (const k in v) scanUD(v[k], d + 1);
      };
      scene.traverse(o => {
        for (const k in o.userData) scanUD(o.userData[k], 0);
        if (o.isLight && o.target) udRefs.add(o.target); // the sun target is moved every frame to follow the player
      });
      const okKeys = (ud) => { for (const k in ud) if (k !== 'name' && k !== 'staticBatch' && k !== 'gwReplacedByGLB') return false; return true; };
      let n = 0;
      const visit = (o) => {
        if (dynA.has(o) || o.isCamera || o.isBone || o.isSkinnedMesh || o.userData.mixer || o.userData.gwRig) return;
        if (o.matrixAutoUpdate && !dynW.has(o) && !udRefs.has(o) && !o.isLight && !o.isPoints && !o.isLine && okKeys(o.userData)) {
          o.updateMatrix(); o.matrixAutoUpdate = false; n++;
        }
        for (let i = 0; i < o.children.length; i++) visit(o.children[i]);
      };
      for (let i = 0; i < scene.children.length; i++) visit(scene.children[i]);
      return n;
    },

    // Bake a rigid sub-tree into one mesh per material (children[0] kept as an empty anchor if asked).
    mergeRigid(root, keepFirstChildAnchor = false) {
      if (!root || !window.StaticBatcher) return 0;
      root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const buckets = new Map();
      root.traverse(o => {
        if (!o.isMesh || o === root || Array.isArray(o.material) || !o.visible) return;
        const sig = ['position', 'normal', 'uv'].filter(a => o.geometry.attributes[a]).join('|');
        const key = o.material.uuid + '|' + sig;
        if (!buckets.has(key)) buckets.set(key, { mat: o.material, sig, list: [] });
        buckets.get(key).list.push(o);
      });
      let merged = 0;
      const anchor = keepFirstChildAnchor ? root.children[0] : null;
      buckets.forEach(b => {
        if (b.list.length < 2) return;
        const geo = new THREE.BufferGeometry();
        const attrs = b.sig.split('|');
        const sizes = { position: 3, normal: 3, uv: 2 };
        let vCount = 0, iCount = 0;
        b.list.forEach(m => { vCount += m.geometry.attributes.position.count; iCount += m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count; });
        const arr = {}; attrs.forEach(a => { arr[a] = new Float32Array(vCount * sizes[a]); });
        const index = new (vCount > 65535 ? Uint32Array : Uint16Array)(iCount);
        const v = new THREE.Vector3(), nm = new THREE.Matrix3(), mw = new THREE.Matrix4();
        let vo = 0, io = 0;
        b.list.forEach(m => {
          mw.multiplyMatrices(inv, m.matrixWorld);
          nm.getNormalMatrix(mw);
          const g = m.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
          for (let i = 0; i < P.count; i++) {
            v.fromBufferAttribute(P, i).applyMatrix4(mw);
            arr.position[(vo + i) * 3] = v.x; arr.position[(vo + i) * 3 + 1] = v.y; arr.position[(vo + i) * 3 + 2] = v.z;
            if (arr.normal) { v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); arr.normal[(vo + i) * 3] = v.x; arr.normal[(vo + i) * 3 + 1] = v.y; arr.normal[(vo + i) * 3 + 2] = v.z; }
            if (arr.uv) { arr.uv[(vo + i) * 2] = U.getX(i); arr.uv[(vo + i) * 2 + 1] = U.getY(i); }
          }
          if (g.index) { for (let i = 0; i < g.index.count; i++) index[io + i] = g.index.getX(i) + vo; io += g.index.count; }
          else { for (let i = 0; i < P.count; i++) index[io + i] = vo + i; io += P.count; }
          vo += P.count;
        });
        attrs.forEach(a => geo.setAttribute(a, new THREE.BufferAttribute(arr[a], sizes[a])));
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, b.mat);
        mesh.castShadow = b.list[0].castShadow;
        mesh.receiveShadow = b.list[0].receiveShadow;
        mesh.renderOrder = b.list[0].renderOrder;
        mesh.frustumCulled = b.list[0].frustumCulled;
        mesh.name = 'gw_rigid_merged';
        b.list.forEach(m => m.parent.remove(m));
        root.add(mesh);
        merged += b.list.length;
      });
      // empty helper groups left behind (fingers, thumbs) — keep the anchor used by animation code
      const empties = [];
      root.traverse(o => { if (o !== root && o !== anchor && !o.isMesh && o.children.length === 0) empties.push(o); });
      empties.forEach(o => o.parent && o.parent.remove(o));
      return merged;
    },

    // Interactive loot props (ground loot, bins, replicators, beacons) are 3–10 draw calls each and
    // were drawn map-wide. Hide them past `range` metres; restore only what this pass hid itself, and
    // never resurrect picked-up loot.
    cullInteractables(world, camPos, range = 95) {
      if (!world || !camPos) return;
      const r2 = range * range;
      const lists = [world.groundLoot, world.supplyBins, world.replicators, world.respawnBeacons, world.surveyBeacons];
      for (let l = 0; l < lists.length; l++) {
        const list = lists[l];
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          const obj = e && e.mesh;
          if (!obj || e.isCarePackage || !obj.isObject3D) continue;
          const p = obj.position;
          const dx = p.x - camPos.x, dy = p.y - camPos.y, dz = p.z - camPos.z;
          const far = dx * dx + dy * dy + dz * dz > r2;
          if (far) {
            if (obj.visible) { obj.visible = false; e._gwCulled = true; }
          } else if (e._gwCulled) {
            e._gwCulled = false;
            if (!e.pickedUp && !e.taken) obj.visible = true;
          }
        }
      }
    },

    // Each bot is ~12 draw calls and was drawn a second time into the sun shadow map at any range.
    // Past `range` metres the shadow is a few texels: stop casting it (restored when they come close).
    // Procedural placeholders that a GLB replaced (flagged gwReplacedByGLB, hidden for good) still sat in
    // the graph: ~52 of a bot's ~87 nodes, each re-multiplied every frame. Detach them.
    pruneReplaced(root) {
      if (!root) return 0;
      const dead = [];
      root.traverse(o => { if (o !== root && o.userData.gwReplacedByGLB && !o.visible && o.parent) dead.push(o); });
      // detached nodes are out of reach of the match-teardown disposal: free their buffers now
      // (dispose only drops GPU copies; a shared geometry re-uploads if it is drawn again)
      for (const o of dead) { o.parent.remove(o); this.disposeTree(o); }
      return dead.length;
    },

    botShadowLOD(bots, camPos, range = 55) {
      if (!bots || !camPos) return;
      const r2 = range * range;
      const now = performance.now();
      for (let i = 0; i < bots.length; i++) {
        const b = bots[i], m = b && b.mesh;
        if (!m || !b.position) continue;
        // weapons are swapped on loot, so re-check every few seconds (a traverse of ~40 nodes)
        if (!(m.userData._gwPruneAt > now)) { m.userData._gwPruneAt = now + 3000; this.pruneReplaced(m); }
        const dx = b.position.x - camPos.x, dz = b.position.z - camPos.z;
        const far = dx * dx + dz * dz > r2;
        if (b._gwShadowFar === far) continue;
        b._gwShadowFar = far;
        m.traverse(o => {
          if (!o.isMesh) return;
          if (o.userData._gwCast === undefined) o.userData._gwCast = o.castShadow;
          o.castShadow = far ? false : o.userData._gwCast;
        });
      }
    },

    // Distance LOD for static scenery. Snapshot every frozen mesh (static by construction: nothing in
    // game state moves it) with its world bounding sphere, then hide it past a range that grows with
    // its size: small clutter drops out first, big blocks only past the fog where they are invisible.
    // Hidden via layers (mask 0), never `visible`, so game code that toggles visibility is unaffected.
    buildDetailLOD(scene, actorRoots) {
      const prev = this._lod;
      if (prev) for (const it of prev.items) { it.o.layers.mask = 1; it.o._gwLodHid = false; }
      const dynA = dynamicSet(actorRoots || []);
      const items = [];
      const visit = (o) => {
        if (dynA.has(o) || o.isCamera) return;
        if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.frustumCulled !== false && !o.matrixAutoUpdate && o.geometry) {
          const g = o.geometry;
          if (!g.boundingSphere) g.computeBoundingSphere();
          if (g.boundingSphere && isFinite(g.boundingSphere.radius)) {
            _sphere.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
            items.push({ o, x: _sphere.center.x, y: _sphere.center.y, z: _sphere.center.z, r: _sphere.radius });
          }
        }
        for (let i = 0; i < o.children.length; i++) visit(o.children[i]);
      };
      for (let i = 0; i < scene.children.length; i++) visit(scene.children[i]);
      this._lod = { scene, items };
      return items.length;
    },

    // detail: metres at which ~1 m clutter disappears; far: hard limit for everything (fog end).
    updateDetailLOD(scene, camPos, detail, far) {
      const L = this._lod;
      if (!L || L.scene !== scene || !camPos) return 0;
      let hidden = 0;
      const items = L.items;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const dx = it.x - camPos.x, dy = it.y - camPos.y, dz = it.z - camPos.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - it.r;
        const r = it.r;
        const lim = r < 1.5 ? detail : r < 4 ? detail * 1.8 : r < 12 ? detail * 3 : far;
        const hide = d > lim;
        if (hide) hidden++;
        if (it.o._gwLodHid !== hide) { it.o._gwLodHid = hide; it.o.layers.mask = hide ? 0 : 1; }
      }
      return hidden;
    },

    // Free GPU buffers of a discarded match scene. Shared GLB-cache geometry is fine to dispose:
    // three.js re-uploads it on next use. Textures are kept (cached & reused across matches).
    // Free GPU copies of geometries a pass took out of the scene (merged/instanced originals, and
    // earlier static batches re-merged by the 7 s sweep: ~400 orphaned buffers per match before).
    disposeUnreferenced(scene, geos) {
      if (!geos || !geos.length) return 0;
      const used = new Set();
      scene.traverse(o => { if (o.geometry) used.add(o.geometry); });
      let n = 0;
      for (const g of new Set(geos)) if (g && !used.has(g)) { try { g.dispose(); n++; } catch (e) {} }
      return n;
    },

    // Textures owned by long-lived caches (PBR sets, GLB library, model factory) survive teardown.
    _sharedTextures() {
      const keep = new Set(), MF = window.ModelFactory;
      const add = (v, d) => {
        if (!v || d > 2) return;
        if (v.isTexture) { keep.add(v); return; }
        if (typeof v === 'object' && !v.isObject3D) for (const k in v) add(v[k], d + 1);
      };
      if (MF) {
        add(MF._texCache, 0);
        for (const k in (MF._glbCache || {})) {
          const c = MF._glbCache[k];
          if (c && c.scene) c.scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { for (const p in m) if (m[p] && m[p].isTexture) keep.add(m[p]); }); });
        }
      }
      return keep;
    },

    // Free GPU buffers of a discarded match scene: geometries, materials and the per-match textures
    // (canvas skies, banners, lava…: +~118 per match before). Disposing something still in use only
    // costs a re-upload, never breaks rendering.
    disposeTree(root, keepTextures) {
      const geos = new Set(), mats = new Set(), skels = new Set();
      root.traverse(o => {
        if (o.geometry) geos.add(o.geometry);
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => mats.add(m));
        if (o.isInstancedMesh && o.dispose) { try { o.dispose(); } catch (e) {} }
        // each bot rig owns a bone DataTexture, each shadow-casting light a depth render target
        if (o.isSkinnedMesh && o.skeleton && !skels.has(o.skeleton)) { skels.add(o.skeleton); try { o.skeleton.dispose(); } catch (e) {} }
        if (o.isLight && o.shadow && o.shadow.map) { try { o.shadow.map.dispose(); } catch (e) {} o.shadow.map = null; }
      });
      geos.forEach(g => { try { g.dispose(); } catch (e) {} });
      if (keepTextures) {
        mats.forEach(m => {
          for (const p in m) { const t = m[p]; if (t && t.isTexture && !keepTextures.has(t)) { try { t.dispose(); } catch (e) {} } }
        });
      }
      mats.forEach(m => { try { m.dispose(); } catch (e) {} });
      return geos.size;
    }
  };
})();
