/* ─── render/pt/fromapp.js — the app's 3D view as the EX3D tracer's neutral scene (shapes once, copies as instances). window.PTFromApp
 *
 *   await collect(board, opts) → { desc (PTScene), textures [{ name, canvas, alpha }], env { w, h, data }, light, view, meta }
 *   Reads exactly what the path tracer reads (render/pathscene.js) — but never builds the old tracer:
 *     solids (MODEL.solids, the visible layers) · trees (TreeLOD.traceGroup: shared shapes → instances) ·
 *     imported models (MatLib.imports) · lights + glowing shapes (MatLib.lights, path units) · the LAWN
 *     (GRASS chunks for the camera: every tuft an instance of a few tuft shapes, its colour the tint) ·
 *     the sun, sky (Sky.texture, no sun disc) / HDRI, ground, camera, exposure.
 *   opts: { grass: { budget tufts, density ×, range × }, trees: { near, far }, texMax px (1024), height px, lod / lodPx (else Quality
 *         'path.lod' / 'path.lodPx': automatic detail — render/clusterlod.js — each SHAPE the finest level any of its instances needs, so
 *         the BVH never grows; lodPerInstance: each instance its own level instead (fewer triangles traced, a BLAS per level); off = full) }
 *   A geometry shared by several meshes becomes ONE shape; every mesh an instance with its world matrix.
 *   Units: metres, y up (the tracer's world = every three.js view of the app).
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';
  const MM = 0.001;
  const BUNDLE = 'vendor/three-r186/render-path.js?v=pt0024-2';
  const Qv = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };

  function bundle() {
    if (root.EX3DPath) return Promise.resolve(root.EX3DPath);
    return new Promise((ok, bad) => {
      const s = document.createElement('script'); s.src = BUNDLE;
      s.onload = () => (root.EX3DPath ? ok(root.EX3DPath) : bad(new Error('no bundle')));
      s.onerror = () => bad(new Error('Could not load ' + BUNDLE));
      document.head.appendChild(s);
    });
  }

  // a typed array that grows by doubling
  function grow(T) {
    let a = new T(1024), n = 0;
    const room = (k) => { if (n + k <= a.length) return; let m = a.length * 2; while (m < n + k) m *= 2; const b = new T(m); b.set(a.subarray(0, n)); a = b; };
    return { push(v) { room(1); a[n++] = v; }, put(v) { room(v.length); a.set(v, n); n += v.length; }, done: () => a.slice(0, n) };
  }

  // ── the builder: shapes, materials, textures, instances ────────────────────
  function Builder(THREE, opts) {
    const meshes = [], meshOf = new Map(), materials = [], matOf = new Map(), textures = [], texOf = new Map();
    // instances in growable typed arrays: millions of tufts never become millions of JS numbers
    const I = { mesh: grow(Uint32Array), xf: grow(Float32Array), mats: grow(Uint32Array), tint: grow(Uint32Array) }, matTable = [], tables = new Map();
    const texMax = opts.texMax || 1024;
    let tris = 0;

    function texture(t, alpha) {
      if (!t || !t.image) return -1;
      const key = t.uuid + (alpha ? 'a' : '');
      if (texOf.has(key)) return texOf.get(key);
      const im = t.image;
      let w = im.videoWidth || im.naturalWidth || im.width, h = im.videoHeight || im.naturalHeight || im.height;
      if (!w || !h) return -1;
      const k = Math.min(1, ((t.userData && t.userData.texMax) || texMax) / Math.max(w, h)), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));   // (a baked ground asks for more: userData.texMax)
      const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
      const g = cv.getContext('2d');
      // three's flipY: uv (0, 0) is the image's BOTTOM-left — flip into the file so the tracer reads it as is
      if (t.flipY !== false) { g.translate(0, ch); g.scale(1, -1); }
      try {
        if (im.data && !(im instanceof HTMLElement)) {
          const d = im.data, n = w * h, id = new ImageData(w, h);
          const ch4 = d.length / n, k8 = d instanceof Float32Array ? 255 : 1;      // float data: 0…1
          for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) id.data[i * 4 + c] = (ch4 >= 3 ? d[i * ch4 + c] : d[i * ch4]) * k8; id.data[i * 4 + 3] = ch4 === 4 ? d[i * 4 + 3] * k8 : 255; }
          const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h; tmp.getContext('2d').putImageData(id, 0, 0);
          g.drawImage(tmp, 0, 0, cw, ch);
        } else g.drawImage(im, 0, 0, cw, ch);
      } catch (e) { console.warn('[pt capture] texture', t.name, e.message); return -1; }
      const i = textures.length; textures.push({ name: t.name || 'tex' + i, canvas: cv, alpha: !!alpha });
      texOf.set(key, i); return i;
    }
    function material(m, over) {
      const key = m.uuid + (over ? JSON.stringify(over) : '');
      if (matOf.has(key)) return matOf.get(key);
      const c = m.color || { r: 0.8, g: 0.8, b: 0.8 }, em = m.emissive ? [m.emissive.r, m.emissive.g, m.emissive.b].map((x) => x * (m.emissiveIntensity == null ? 1 : m.emissiveIntensity)) : [0, 0, 0];
      const trans = +m.transmission || 0, rough = m.roughness == null ? 0.8 : m.roughness;
      // a smooth see-through pane without transmission is glass in the tracer too (MatLib's rule)
      const pane = !trans && m.transparent && m.opacity < 0.6 && rough < 0.4;
      const glass = (trans > 0 && rough < 0.3 && !m.alphaTest) || pane ? Math.max(trans, pane ? 1 : 0) : 0;
      const mapT = m.map || (m.userData && m.userData.traceMap) || null, rep = mapT ? [mapT.repeat.x, mapT.repeat.y, mapT.offset.x, mapT.offset.y] : [1, 1, 0, 0];
      const d = Object.assign({
        name: m.name || m.type, color: [c.r, c.g, c.b], opacity: glass ? 1 : (m.opacity == null ? 1 : m.opacity),
        emissive: em, roughness: rough, metalness: m.metalness || 0, glass, ior: m.ior || 1.5,
        alphaTest: m.alphaTest || 0, map: texture(mapT, !!m.alphaTest || (m.transparent && !glass)),
        normalMap: texture(m.normalMap), ormMap: texture(m.roughnessMap || m.metalnessMap), emissiveMap: em.some((x) => x > 0) ? texture(m.emissiveMap) : -1,
        uv: rep, normalScale: m.normalScale ? m.normalScale.x : 1,
        translucency: glass ? 0 : trans || +(m.userData && m.userData.translucency) || 0, specular: m.specularIntensity == null ? 1 : m.specularIntensity,
        // a closed VOLUME of glass (water: render/water.js traceVolume) — refracts, and absorbs along the way (σ / m per channel)
        thin: m.userData && m.userData.volume ? false : undefined, absorb: (m.userData && m.userData.absorb) || null,
        vertexColors: !!m.vertexColors, castShadow: m.castShadow !== false,
        // the OpenPBR layers MuTracer renders (render/mu/mubridge.js); the EX3D kernel reads what it knows and skips the rest
        coat: m.clearcoat || 0, coatRoughness: m.clearcoatRoughness || 0, sheen: m.sheen || 0, sheenRoughness: m.sheenRoughness == null ? 1 : m.sheenRoughness,
        sheenColor: m.sheenColor ? [m.sheenColor.r, m.sheenColor.g, m.sheenColor.b] : null, anisotropy: m.anisotropy || 0, iridescence: m.iridescence || 0,
        subsurface: (m.userData && m.userData.pbr && m.userData.pbr.subsurface) || 0, bevel: (m.userData && m.userData.pbr && m.userData.pbr.bevel) || 0,
        thickness: m.thickness || 0, attenuation: m.attenuationColor ? [m.attenuationColor.r, m.attenuationColor.g, m.attenuationColor.b] : null, attenuationDistance: m.attenuationDistance || 0,
        // a thin sheet's two sides (render/treehires3d.js: a leaf's front + its underside) and the tint of the light it lets through
        back: m.userData && m.userData.back ? material(m.userData.back, over) : -1, transTint: (m.userData && m.userData.transTint) || null,
      }, over || {});
      const i = materials.length; materials.push(d); matOf.set(key, i); return i;
    }
    // (a film — js/anim/ptanim.js: a geometry's arrays made in an earlier frame are taken as they are)
    const FS = root.PTAnim && root.PTAnim.shapes ? root.PTAnim.shapes() : null;
    function shape(geo) {
      if (meshOf.has(geo)) return meshOf.get(geo);
      if (FS && FS.has(geo)) { const c = FS.get(geo), r = { i: meshes.length, slots: c.slots, tris: c.tris }; meshes.push(c.entry); meshOf.set(geo, r); return r; }
      const a = geo.attributes, pos = a.position; if (!pos || !pos.count) return null;
      // only the vertices its index uses (a lighter level of automatic detail shares the full vertex buffers: render/clusterlod.js)
      let src = null, n = pos.count, idx = geo.index ? Uint32Array.from(geo.index.array.subarray(0, Math.min(geo.index.count, geo.drawRange && isFinite(geo.drawRange.count) ? geo.drawRange.count : Infinity))) : Uint32Array.from({ length: n - n % 3 }, (_, i) => i);
      if (geo.index) {
        const map = new Int32Array(n).fill(-1); let m = 0;
        for (let i = 0; i < idx.length; i++) { const v = idx[i]; if (map[v] < 0) map[v] = m++; }
        if (m < n * 0.9) { src = new Uint32Array(m); for (let v = 0; v < n; v++) if (map[v] >= 0) src[map[v]] = v; for (let i = 0; i < idx.length; i++) idx[i] = map[idx[i]]; n = m; }
      }
      const at = (i) => (src ? src[i] : i);
      const P = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const j = at(i); P[i * 3] = pos.getX(j); P[i * 3 + 1] = pos.getY(j); P[i * 3 + 2] = pos.getZ(j); }
      let N = null; if (a.normal) { N = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const j = at(i); N[i * 3] = a.normal.getX(j); N[i * 3 + 1] = a.normal.getY(j); N[i * 3 + 2] = a.normal.getZ(j); } }
      let UV = null; if (a.uv) { UV = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const j = at(i); UV[i * 2] = a.uv.getX(j); UV[i * 2 + 1] = a.uv.getY(j); } }
      let C = null; if (a.color) { const s = a.color.itemSize; C = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const j = at(i); C[i * 4] = a.color.getX(j); C[i * 4 + 1] = a.color.getY(j); C[i * 4 + 2] = a.color.getZ(j); C[i * 4 + 3] = s > 3 ? a.color.getW(j) : 1; } }
      const nt = idx.length / 3, slot = new Uint16Array(nt);
      for (const gr of geo.groups || []) for (let t = Math.floor(gr.start / 3); t < Math.min(nt, Math.floor((gr.start + gr.count) / 3)); t++) slot[t] = gr.materialIndex || 0;
      const r = { i: meshes.length, slots: Math.max(1, ...(geo.groups || []).map((g) => (g.materialIndex || 0) + 1)), tris: nt };
      const entry = { name: geo.name || 'shape' + r.i, pos: P, nrm: N, uv: UV, col: C, index: idx, slot, src: geo };   // (src: a film's frames reuse its BVH — PTScene.pack blasCache)
      meshes.push(entry); if (FS) FS.set(geo, { entry, slots: r.slots, tris: r.tris });
      meshOf.set(geo, r); return r;
    }
    function table(ids) {
      const k = ids.join(',');
      if (!tables.has(k)) { tables.set(k, matTable.length); matTable.push(...ids); }
      return tables.get(k);
    }
    const E = new Float32Array(12);
    function m34(m4) { const e = m4.elements; E.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]]); return E; }
    // one placed copy: a shape, its materials (one per slot), its world matrix, a tint
    function add(geo, mats, m4, tint, over) {
      const s = shape(geo); if (!s) return;
      const list = Array.isArray(mats) ? mats : [mats];
      const ids = []; for (let k = 0; k < s.slots; k++) ids.push(material(list[k] || list[0], over));
      I.mesh.push(s.i); I.xf.put(m34(m4)); I.mats.push(table(ids)); I.tint.push(tint == null ? 0xffffffff : tint);
      tris += s.tris;
    }
    // automatic detail (render/clusterlod.js, Quality 'path.lod'): a copy's whole level for this camera — copies at one level share a shape
    const lodOf = (geo, u, m4) => (opts.lodView && root.ClusterLOD ? root.ClusterLOD.traceGeometry(THREE, geo, u || {}, m4, opts.lodView) : geo);
    function addObject(obj, over) {
      obj.updateMatrixWorld(true);
      obj.traverseVisible((o) => {
        if (!o.isMesh || !o.geometry) return;
        const ov = o.userData && o.userData.textured ? null : over;              // photographed details keep their own material (render/greenery.js)
        if (o.isInstancedMesh) {
          const m = new THREE.Matrix4(), c = new THREE.Color();
          // copies of a shape with no automatic detail (grass tufts …): its shape and materials once, then only the copies' matrices and tints
          // (each copy asked for its materials — a JSON key per copy — was most of a lawn's 80 k tufts)
          if (!(opts.lodView && root.ClusterLOD && root.ClusterLOD.kindOf && root.ClusterLOD.kindOf(o.userData || {}))) {
            const s = shape(o.geometry); if (!s) return;
            const list = Array.isArray(o.material) ? o.material : [o.material], ids = []; for (let k = 0; k < s.slots; k++) ids.push(material(list[k] || list[0], ov));
            const tb = table(ids), e = m.elements;
            for (let i = 0; i < o.count; i++) {
              o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); let t = 0xffffffff; if (o.instanceColor) { o.getColorAt(i, c); t = rgba8(c.r, c.g, c.b); }
              E[0] = e[0]; E[1] = e[4]; E[2] = e[8]; E[3] = e[12]; E[4] = e[1]; E[5] = e[5]; E[6] = e[9]; E[7] = e[13]; E[8] = e[2]; E[9] = e[6]; E[10] = e[10]; E[11] = e[14];
              I.mesh.push(s.i); I.xf.put(E); I.mats.push(tb); I.tint.push(t); tris += s.tris;
            }
            return;
          }
          for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); let t = null; if (o.instanceColor) { o.getColorAt(i, c); t = rgba8(c.r, c.g, c.b); } add(lodOf(o.geometry, o.userData, m), o.material, m, t, ov); }
        } else add(lodOf(o.geometry, o.userData, o.matrixWorld), o.material, o.matrixWorld, null, ov);
      });
    }
    const rgba8 = (r, g, b) => ((Math.min(255, Math.round(r * 255)) | (Math.min(255, Math.round(g * 255)) << 8) | (Math.min(255, Math.round(b * 255)) << 16) | (255 << 24)) >>> 0);
    function result() {
      return {
        desc: { meshes, instances: { mesh: I.mesh.done(), xf: I.xf.done(), mats: I.mats.done(), tint: I.tint.done() }, matTable: Uint32Array.from(matTable), materials },
        textures, tris,
      };
    }
    return { add, addObject, lodOf, material, texture, result, get tris() { return tris; } };
  }

  // ── THE AIR for the tracer's camera rays (kernel airOf): the live view's haze + fog (render/fog.js values, in the tracer's units:
  // its sky scale K, its sun) and the god rays' medium (render/airrays.js params: the site's atmosphere) — or null (no haze, no fog)
  function air(site, D, K, sun, dir) {
    if (!root.Fog || !root.Fog.params || !root.Atmosphere) return null;
    const FP = root.Fog.params(site, D, root.Atmosphere.shader(site, false));
    if (!FP) return null;
    const V = root.Fog.values(FP, K, sun, dir), P = root.AirRays ? root.AirRays.params(site) : null;
    const fogOn = FP.s0 > 0 ? 1 : 0, gain = P && (root.Quality ? root.Quality.get('rays.final') !== false : true) ? P.gain : 0;
    return {
      A: [P ? P.mie : 0, P ? P.mieA : 0, P ? P.mieH : 1200, P ? P.mieG : 0.8], B: (P ? P.ray : [0, 0, 0]).concat([P ? P.rayH : 8000]),
      C: V.haze.concat([gain]), D: [V.H[0], V.H[1], P ? P.alt : 0, P ? P.top : 3000],
      E: [P && gain > 0 ? P.humid || 0 : 0, 0, 0, 0],
      fogA: [V.M[0], V.M[1], V.M[2], V.H[2]], fogB: V.sun.concat([fogOn]), fogC: V.amb.concat([root.Quality ? +root.Quality.get('rays.len') || 10000 : 10000]),
    };
  }
  // ── the sky and the sun, as render/pathscene.js sets them ──────────────────
  function lighting(THREE, model, board) {
    const site = root.Sun ? root.Sun.siteOf(model) : null, L = root.Sun ? root.Sun.lighting(site) : null;
    const out = { sunDir: [0.4, 0.8, 0.3], sunColor: [3, 3, 3], sunRadius: 0.0047, envK: 1, env: null, ground: { on: true, y: -0.002, color: [0.81, 0.8, 0.76] }, kind: 'gradient' };
    if (!L) return out;
    const d = L.dir; out.sunDir = [d.x, Math.max(0.02, d.z), -d.y];
    const sunI = 3.2 * L.sunStrength, sc = new THREE.Color(L.sunColor);
    out.sunColor = [sc.r * sunI, sc.g * sunI, sc.b * sunI];
    const envOf = (tex) => {
      if (!tex || !tex.image || !tex.image.data) return null;
      const im = tex.image, n = im.width * im.height, src = im.data, data = new Float32Array(n * 4);
      const half = src instanceof Uint16Array, ch = src.length / n;
      const f16 = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * m * 5.960464477539063e-8 : e === 31 ? (m ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + m / 1024); };
      for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = c < ch ? (half ? f16(src[i * ch + c]) : src[i * ch + c]) : 1;
      return { w: im.width, h: im.height, data };
    };
    const hdriNow = root.HDRI && root.HDRI.active(site);
    if (hdriNow && root.HDRI.ready(hdriNow)) {
      const t = root.HDRI.texture(THREE, hdriNow, { rotation: site.hdriRotation, intensity: site.hdriIntensity == null ? 1 : site.hdriIntensity });
      out.env = envOf(t); out.envK = 1; out.kind = 'hdri';
      if (!site.hdriSun) out.sunColor = [0, 0, 0];
    } else if (root.Sky && root.Sky.isAtmosphere(site)) {
      const D = root.Sky.daylight(site), K = 1.9 * root.Sky.DAY_GAIN, si = site.sunIntensity == null ? 1 : site.sunIntensity, c = new THREE.Color(D.sunColor);
      out.sunColor = [c.r, c.g, c.b].map((x) => x * K * D.sunIntensity * si);
      const key = root.Sky.keyLight(site);
      if (key && key.moon) { const mc = new THREE.Color(key.color); out.sunDir = [key.dir[0], Math.max(0.05, key.dir[1]), key.dir[2]]; out.sunColor = [mc.r, mc.g, mc.b].map((x) => x * K * key.intensity); }
      out.env = envOf(root.Sky.texture(THREE, site, { kind: 'hdr', sun: false, width: 1024, tag: 'pt' })); out.envK = K; out.kind = 'atmosphere';
      const al = new THREE.Color(root.Atmosphere.params(site).albedo); out.ground.color = [al.r, al.g, al.b];
      // the clouds' shadows: the live view's map (render/cloudshadow.js), around the camera (km; the tracer's world = three's)
      const cv = board && board.view && board.view.camera, step = root.CloudShadow ? root.CloudShadow.SIZE / 8 : 1;
      if (root.CloudShadow && !(key && key.moon)) out.cloud = root.CloudShadow.tracerMap(site, cv ? Math.round(cv.x * 1e-6 / step) * step : 0, cv ? Math.round(-cv.y * 1e-6 / step) * step : 0);
      out.air = air(site, D, K, out.sunColor, out.sunDir);
      out.skyK = root.Sky.lookK ? root.Sky.lookK(site) : 1;               // the sky seen: its look (render/sky.js)
    } else if (root.Sky && root.Sky.isPhysical(site)) {
      const c = new THREE.Color(root.Sky.light(site).sunColor); out.sunColor = [c.r, c.g, c.b].map((x) => x * sunI);
      out.env = envOf(root.Sky.texture(THREE, site, { kind: 'hdr', sun: false, width: 1024, tag: 'pt' })); out.envK = 0.8; out.kind = 'physical';
      const al = new THREE.Color(root.Sky.params(site).albedo); out.ground.color = [al.r, al.g, al.b];
    } else {
      // the gradient sky: top / horizon colours, the strength of the hour
      const top = new THREE.Color(L.skyColor), hor = new THREE.Color(L.horizonColor), k = 0.9 * L.skyStrength, w = 256, h = 128, data = new Float32Array(w * h * 4);
      for (let y = 0; y < h; y++) { const el = (y + 0.5) / h * 2 - 1, t = Math.pow(Math.max(0, el), 0.7); for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; data[o] = (hor.r + (top.r - hor.r) * t) * k; data[o + 1] = (hor.g + (top.g - hor.g) * t) * k; data[o + 2] = (hor.b + (top.b - hor.b) * t) * k; data[o + 3] = 1; } }
      out.env = { w, h, data }; out.envK = 1;
    }
    const key = root.Sky && root.Sky.keyLight ? root.Sky.keyLight(site) : null;
    out.sunRadius = key ? key.radius : root.Sky ? root.Sky.sunSize(site) / 2 * Math.PI / 180 : 0.0047;
    const w = board && board.view && board.view.world;
    if (w && w.ground === 'none') out.ground.on = false;
    if (w && w.ground === 'solid' && w.groundColor) { const gc = new THREE.Color(w.groundColor); out.ground.color = [gc.r, gc.g, gc.b]; }
    return out;
  }

  // the page answers between the steps — every ~12 ms of work, through a message (setTimeout(0) is ≥ 4 ms nested and far longer in a hidden
  // tab: ~500 of them were 5–6 s of a final's scene, 2026-11-26 A6); wait() = a real pause, where workers must deliver (the lawn's chunks)
  let lastBreath = 0;
  const breath = () => (performance.now() - lastBreath < 12 ? Promise.resolve() : new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { lastBreath = performance.now(); r(); }; ch.port2.postMessage(0); }));
  const wait = () => new Promise((r) => setTimeout(r, 0));
  // a film's frames bake the painted ground once (js/anim/ptanim.js memo: kept while the film is made — the ground does not move)
  const groundMesh = (T, lw, o) => (root.PTAnim && root.PTAnim.memo ? root.PTAnim.memo('ground:' + ((lw.e && lw.e.id) || '') + ':' + (o ? o.uuid : 'paint'), () => root.TerrainGround.traceMesh(T, lw, o)) : root.TerrainGround.traceMesh(T, lw, o));

  async function collect(board, opts) {
    opts = opts || {};
    const P = await bundle(), THREE = P.THREE, S = root.Store, model = S.state.model, M = root.MatLib;
    const report = (s) => { if (opts.onProgress) opts.onProgress(s); };
    const t0 = performance.now(), times = {};
    // every texture the materials use, loaded on this THREE first (as the path tracer does)
    report('textures');
    if (root.TreeLOD && root.TreeLOD.photoReady) { try { await root.TreeLOD.photoReady(model); } catch (e) { /* procedural then */ } }
    for (const m of model.materials || []) if (m.maps && Object.keys(m.maps).length) { try { M.material(THREE, model, m.id); } catch (e) { /* plain */ } }
    if (M.texturesPending && M.texturesPending(THREE)) await M.texturesReady(THREE);
    times.textures = Math.round(performance.now() - t0);

    const c = board.view.camera, aspect = opts.aspect || 16 / 9;
    const cam = new THREE.PerspectiveCamera(c.fov || 45, aspect, 0.05, 5000);
    cam.position.set(c.x * MM, c.z * MM, -c.y * MM); cam.lookAt(c.tx * MM, c.tz * MM, -c.ty * MM); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    // automatic detail in the final: off by default (full detail); on → each instance its cluster level for THIS camera and picture height
    const CL = root.ClusterLOD, lodOn = !!CL && !board.view.ortho && (opts.lod != null ? !!opts.lod : !!Qv('path.lod', false));
    const lodView = lodOn ? { eye: [cam.position.x, cam.position.y, cam.position.z], ppu: (opts.height || 1080) / (2 * Math.tan((c.fov || 45) * Math.PI / 360)), px: opts.lodPx || Qv('path.lodPx', 0.5),
      plan: opts.lodPerInstance ? null : new Map() } : null;          // (one level per shape: render/clusterlod.js plan)
    const ready = async (geo, u) => { if (lodOn) { report('levels'); await CL.ensure(geo, u); } };
    // the levels a group's shapes take: every instance seen first, each shape the finest any of them needs
    const planOf = (obj) => { if (!lodView || !lodView.plan) return; obj.updateMatrixWorld(true); const M4 = new THREE.Matrix4();
      obj.traverseVisible((o) => { if (!o.isMesh || !o.geometry) return; if (o.isInstancedMesh) { for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, M4); M4.premultiply(o.matrixWorld); CL.plan(o.geometry, o.userData, M4, lodView); } } else CL.plan(o.geometry, o.userData, o.matrixWorld, lodView); }); };
    const B = Builder(THREE, Object.assign({}, opts, { lodView }));

    // a 3D cutout (section / elevation / plan range, render/cutout.js): the triangles are cut for real, caps added
    const CO = root.Cutout, cutPl = CO ? CO.planesOf(board) : null, cutB = cutPl ? board : null;
    // solids: model mm, z up → the world (−90° about x, × 0.001)
    report('model');
    let t = performance.now();
    const W = new THREE.Matrix4().set(MM, 0, 0, 0, 0, 0, MM, 0, 0, -MM, 0, 0, 0, 0, 0, 1);
    const trees = !!(root.TreeLOD && root.TreeLOD.traceGroup && root.TREES);
    let solids = root.MODEL.solids(model, { render: true });
    if (root.Layers) { const byId = new Map(model.elements.map((e) => [e.id, e])); solids = solids.filter((s) => { const e = byId.get(s.ownerId || s.id); return !e || root.Layers.isVisible(e); }); }
    if (trees) solids = solids.filter((s) => !s.liveLOD);
    for (const s of solids) {
      // water: a closed volume of index 1.333 with the waves as a normal map (render/water.js traceVolume) — real refraction and depth
      if (s.type === 'water' && s.water && root.Water && root.Water.traceVolume && !cutPl) { const V = root.Water.traceVolume(THREE, s); if (V) { B.add(V.geo, V.mat, W); { const F = root.Water.traceFoam && root.Water.traceFoam(THREE, s); if (F) B.add(F.geo, F.mat, W); }   // (the sea's solver: its foam — render/water.js)
        continue; } }
      // (a film: the model's shapes made once for all its frames — the same solid, the same geometry, so its BVH is kept too: js/anim/ptanim.js)
      let g = !cutPl && root.PTAnim && root.PTAnim.memoSync && root.SceneCore ? root.PTAnim.memoSync('solid:' + root.SceneCore.solidKey(s), () => M.geometry(THREE, s)) : M.geometry(THREE, s);
      if (cutPl) { const cg = CO.clipGeometry(THREE, g, cutPl, 'model'); g.dispose(); if (!cg.attributes.position.count) continue; g = cg; }
      const u = { id: s.ownerId || s.id, type: s.type };
      if (lodOn && CL.kindOf(u)) { await ready(g, u); g = B.lodOf(g, u, W); }
      // (afloat — render/buoyancy.js: where its modifier holds it on the water now)
      const BD = root.Buoyancy && root.Buoyancy.modelDelta ? root.Buoyancy.modelDelta(s.ownerId || s.id) : null;
      B.add(g, M.materialsFor(THREE, model, s), BD ? W.clone().multiply(new THREE.Matrix4().fromArray(BD)) : W);
    }
    if (cutB) { const caps = CO.capGroup(THREE, model, cutB); if (caps) B.addObject(caps); }
    const modelTris = B.tris; times.model = Math.round(performance.now() - t);
    await breath();

    // imported models, lights and their glowing shapes
    t = performance.now();
    // (built first, then their images waited for: the builder copies the pixels as it adds — a first trace had them still decoding)
    const imps = M.imports(THREE, model);
    if (M.texturesPending && M.texturesPending(THREE)) { report('textures'); await M.texturesReady(THREE); }
    if (lodOn) for (const g of imps) { const ms = []; g.traverse((o) => { if (o.isMesh && o.geometry) ms.push(o); }); for (const o of ms) await ready(o.geometry, o.userData); }
    for (const g of imps) planOf(g);                     // (copies of a model: each its own group — the plan sees them all first)
    for (const g of imps) {
      const c = cutB ? CO.bakeClipped(THREE, g, cutB) : g; if (c.children && !c.children.length) continue;
      B.addObject(c);
    }
    const lights = [];
    for (const o of M.lights(THREE, model, { k: 0.05, path: true })) {
      o.updateMatrixWorld && o.updateMatrixWorld(true);
      if (o.isPointLight || o.isSpotLight || o.isRectAreaLight) {
        const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), col = o.color, I = o.intensity;
        if (o.isRectAreaLight) {
          // a panel: a soft half-space lamp along its normal, its intensity = luminance × area
          const n = new THREE.Vector3(0, 0, -1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
          lights.push({ kind: 'spot', pos: p.toArray(), dir: n.toArray(), color: [col.r, col.g, col.b].map((x) => x * I * o.width * o.height), angle: Math.PI / 2 * 0.999, penumbra: 1, radius: Math.min(o.width, o.height) / 2 });
        } else if (o.isSpotLight) {
          o.target.updateMatrixWorld(true);
          const d = new THREE.Vector3().setFromMatrixPosition(o.target.matrixWorld).sub(p).normalize();
          lights.push({ kind: 'spot', pos: p.toArray(), dir: d.toArray(), color: [col.r * I, col.g * I, col.b * I], angle: o.angle, penumbra: o.penumbra, radius: o.radius || 0, range: o.distance || 0 });
        } else lights.push({ kind: 'point', pos: p.toArray(), color: [col.r * I, col.g * I, col.b * I], range: o.distance || 0 });
      } else if (o.isMesh) B.addObject(o, { castShadow: false });
    }
    times.imports = Math.round(performance.now() - t);
    await breath();

    // trees for this camera (the live view's own level distances)
    t = performance.now();
    let treeInfo = null;
    if (trees) {
      const T = root.TreeLOD.traceGroup(THREE, model, cam, { near: (opts.trees && opts.trees.near) || (board.view.ortho ? 1e5 : Qv('trees.lod1', 35)), far: (opts.trees && opts.trees.far) || (board.view.ortho ? 1e6 : Qv('trees.lod2', 100)), hidden: true, keep: cutB ? CO.keepFn(cutB) : null });
      if (lodOn) { const ms = []; T.group.traverse((o) => { if (o.isMesh && o.geometry) ms.push(o); }); for (const o of ms) await ready(o.geometry, o.userData); }
      planOf(T.group);
      if (root.PTAnim) root.PTAnim.trees(THREE, T.group);              // (a film: the trees bent by the wind at its time — js/anim/ptanim.js)
      const before = B.tris; B.addObject(T.group); treeInfo = { levels: T.levels, tris: B.tris - before };
    }
    times.trees = Math.round(performance.now() - t);
    await breath();

    // the LAWN: every tuft an instance (deliberately dense when asked: opts.grass)
    t = performance.now();
    let grassInfo = null;
    const G = root.GRASS;
    if (G && G.mode && G.mode() !== 'off' && opts.grass !== false && !cutB) {
      const go = opts.grass || {};
      // (a film: the tracer's lawn made once — its chunks stay, the camera's next frame builds only what it newly sees: js/anim/ptanim.js)
      if (root.PTAnim && root.PTAnim.memoSync) root.PTAnim.memoSync('grass:lawns', () => { G.objects(THREE, model, { plain: true }); return 1; }); else G.objects(THREE, model, { plain: true });
      // the chunks a few at a time (the live view's own pace), the page answering between them
      const gopt = { budget: go.budget || Qv('grass.still', 800000), dmul: go.density || 1, ring: go.range || 1 };
      for (let k = 0; k < 400 && G.tick(THREE, cam, gopt); k++) { report('grass'); await wait(); }
      const before = B.tris, n0 = 0;
      const gm = { name: 'grass', color: [1, 1, 1], roughness: Qv('grass.traceRough', 0.85), metalness: 0, vertexColors: true, translucency: Qv('grass.traceTrans', 0) || 0.2, castShadow: !!Qv('grass.traceShadows', false) };
      let tufts = 0;
      for (const lw of G.live(THREE)) {
        lw.group.updateMatrixWorld(true);
        lw.group.traverse((o) => { if (o.isInstancedMesh) tufts += o.count; });
        // the painted ground: its shader has no tracer twin — baked into one picture over the terrain (render/terrainground.js)
        const grounds = []; lw.group.traverse((o) => { if (o.userData && o.userData.ground && o.visible) grounds.push(o); });
        if (root.TerrainGround && root.TerrainGround.traceMesh) {
          if (!grounds.length && ((root.GrassField.fielded && root.GrassField.fielded(lw.e)) || (root.Earthworks && root.Earthworks.on(lw.e).length))) { const tm = await groundMesh(THREE, lw, null); if (tm) B.addObject(tm); }     // (this three has no live ground: made from the paint)
          for (const o of grounds) { const tm = await groundMesh(THREE, lw, o); if (tm) B.addObject(tm); o.visible = false; await breath(); }
        }
        // its blades as the live view draws them (render/bladetex.js): the lawn's blade types, a column a blade, their gloss as a
        // roughness map and their light through — a real blade: waxy where the strip says so, ~30 % of the light passing on
        const bt = root.BladeTex ? await root.BladeTex.forLawn(THREE, lw) : null;
        const gmL = bt ? Object.assign({}, gm, { map: B.texture(bt.map), ormMap: bt.orm ? B.texture(bt.orm) : -1, color: [bt.k, bt.k, bt.k], roughness: bt.rough,
          translucency: Qv('grass.traceTrans', 0) || bt.transl }) : gm;
        for (const ch of lw.group.children.slice()) { const un = root.PTAnim ? root.PTAnim.grass(THREE, ch) : null; B.addObject(ch, gmL); if (un) un(); await breath(); }   // (un: a film's sway undone — js/anim/ptanim.js)
        for (const o of grounds) o.visible = true;
      }
      grassInfo = { tufts, tris: B.tris - before };
      void n0;
      // (a film: the lawn's traced chunks stay for its next frame — only what the camera newly needs is built; let go when the film ends)
      if (root.PTAnim && root.PTAnim.atReset && root.SimClock && root.SimClock.filming) root.PTAnim.atReset('grass', () => G.forget(THREE)); else G.forget(THREE);
    }
    times.grass = Math.round(performance.now() - t);

    report('sky');
    const lt = lighting(THREE, model, board);
    const ortho = board.view.ortho || null;             // { h: half the picture plane's height (m), up: [x, y, z] (model), paper: true → the sky seen directly is white }
    if (ortho && ortho.paper) lt.bg = [200, 200, 200];
    const wg = root.World3D ? root.World3D.finalGround(board, solids) : null;            // World: ground off / level / colour or material
    if (wg) { lt.ground.on = wg.on; lt.ground.y = wg.y; if (wg.color) { const gc = new THREE.Color(wg.color); lt.ground.color = [gc.r, gc.g, gc.b]; } }
    // the ground: an analytic plane, its own material
    const groundMat = B.material({ uuid: 'ground', color: { r: lt.ground.color[0], g: lt.ground.color[1], b: lt.ground.color[2] }, roughness: 1 });
    const fx = M.fxOf ? M.fxOf(board) : { ev: 0, tone: 'agx' };
    const r = B.result();
    return Object.assign(r, {
      env: lt.env,
      light: { bg: lt.bg || null, sunDir: lt.sunDir, sunColor: lt.sunColor, sunRadius: lt.sunRadius, envK: lt.envK, lights, cloud: lt.cloud || null, air: lt.air || null, skyK: lt.skyK || 0, ground: { on: lt.ground.on, y: lt.ground.y, mat: groundMat } },
      view: { pos: [c.x * MM, c.z * MM, -c.y * MM], target: [c.tx * MM, c.proj === 'pano' ? c.z * MM : c.tz * MM, -c.ty * MM], up: ortho && ortho.up ? [ortho.up[0], ortho.up[2], -ortho.up[1]] : [0, 1, 0], fov: c.fov || 45,
        ortho: ortho ? ortho.h : c.proj === 'iso' ? Math.hypot(c.x - c.tx, c.y - c.ty, c.z - c.tz) * MM * Math.tan((c.fov || 45) * Math.PI / 360) : 0, pano: c.proj === 'pano' },   // (the view's isometric / 360° camera)
      meta: { lod: lodView ? { px: lodView.px, ppu: Math.round(lodView.ppu) } : null, board: board.name, sky: lt.kind, exposure: Math.pow(2, fx.ev || 0), tone: fx.tone, modelTris, trees: treeInfo, grass: grassInfo, lights: lights.length, ms: Object.assign(times, { total: Math.round(performance.now() - t0) }) },
    });
  }

  // builder / bundle: the same conversion for a three.js group of one's own (dev/pt-lab/labscene.js: a GLB as a benchmark scene)
  root.PTFromApp = { collect, lighting, builder: (THREE, opts) => Builder(THREE, opts || {}), bundle };
})(typeof window !== 'undefined' ? window : globalThis);
