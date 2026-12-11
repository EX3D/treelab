/* ─── render/wind.js — the project's WIND: one control for the grass and the water of the live views. window.Wind
 *
 *   model.wind = { on, speed (m/s), dir (deg in plan: where it blows TO, 0 = +x, counter-clockwise) } — saved with the project.
 *   Grass (render/grass.js): the blades sway faster and wider with the speed and lean downwind (uniform uWind: dir x, dir z, amount,
 *   pace). Water (render/water.js): the waves run with the wind's direction, their height and pace scale with its speed — a look's
 *   own values are what a moderate 6 m/s breeze gives; still water (no waves) stays still. Nothing is rebuilt: the uniforms
 *   follow every frame (tick). World panel (js/world3d.js) › Wind holds it. Off = the looks as they are, the grass at rest.
 *
 *   THE AIR FIELD (owner 2026-11-20: all systems connected) — field(model): where the wind blows, the same for physics and looks.
 *   Open air = the project's wind. INDOORS = within a slab's outline and a story's height above or below it: still air, for cloth and
 *   plants alike — unless a door / window in a wall is OPEN (el.ajar 0 shut … 1 open, or shut with its Glass switched off / no infill at
 *   all — an empty frame is a hole): its DRAFT blows into the room across the
 *   opening, from the side the wind comes from (weaker on the lee side), widening and fading over about its width (gone at twice that). A shut window = nothing,
 *   however hard it blows. at(p, t) = the air (m/s) at a point (mm, z up: the cloth's / solids' frame) — ClothSim.airAt is the one
 *   evaluator (it also runs in the cloth worker). Cloth: the Cloth modifier's Air (Live: the cloth is dragged by it). Plants: a plan MAP
 *   of the field (mapUniforms: a small texture over the building, ~0.25 m cells) that the trees' sway reads at their root
 *   (render/treelod.js) — a plant by an open window sways in its draft, one deeper in the room stands still, outdoors the wind.
 *   GUSTS (wind.gusts 0 steady … 1 in drafts, wind.seed): the wind comes and goes — seeded chaos (ClothSim.gust: value noise, gust
 *   fronts travelling downwind), the SAME envelope for the cloth (per point, as the front passes), the plants and the grass (uGust).
 */
(function (root) {
  'use strict';
  const DEF = { on: true, speed: 4, dir: 30, gusts: 0, seed: 1 };   // gusts 0 = steady … 1 = it comes and goes in drafts, lulls between
  const REF = 6;                                                         // m/s: a look's own waves (model/water.js LOOKS)
  const get = () => { const m = root.Store && root.Store.state && root.Store.state.model, w = Object.assign({}, DEF, (m && m.wind) || {}); return root.AnimPose && root.AnimPose.wind ? root.AnimPose.wind(w) : w; };   // (a film's layers: js/anim/player.js)
  const active = () => { const w = get(); return !!w.on && w.speed > 0; };
  // 0 … 5: how much a 6 m/s breeze the wind is (owner 2026-11-21: "let me set the wind up to 30 m/s and adjust all animations" — was ≤ 2.5)
  const k = () => { const w = get(); return w.on ? Math.max(0, Math.min(5, w.speed / REF)) : 0; };
  // the world direction it blows to (three: x, z = −plan y)
  const dir = () => { const a = (get().dir || 0) * Math.PI / 180; return { x: Math.cos(a), z: -Math.sin(a), rad: a }; };
  // the GUST ENVELOPE now (× the speed; 1 = steady): ClothSim.gust — the one seeded gust function (the cloth worker runs it too)
  const T0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const envNow = () => { const w = get(); return root.ClothSim && root.ClothSim.gust ? root.ClothSim.gust(+w.gusts || 0, +w.seed || 1, (root.SimClock ? root.SimClock.sec() : ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - T0) / 1000), 0, 0) : 1; };
  const GU = new WeakMap();
  function gustUniform(THREE) { let u = GU.get(THREE); if (!u) { u = { value: 1 }; GU.set(THREE, u); } return u; }
  const U = new WeakMap();
  // the grass's shared uniform: x, z = the direction, z = the sway amount, w = its pace (1 = the old fixed sway)
  function uniform(THREE) {
    let u = U.get(THREE); if (!u) { u = { value: new THREE.Vector4(1, 0, 1, 1) }; U.set(THREE, u); set(u); }
    return u;
  }
  function set(u) {
    const d = dir(), kk = k() * envNow(), k0 = k();
    // (A STORM: past a strong breeze (15 m/s) the plants bend further but it levels off — a palm bows, it does not fold — and the flutter
    //  quickens: amount 2 at 15 m/s → 2.6 at 30; pace 1.4 → 1.85)
    u.value.set(d.x, d.z, kk > 0 ? (0.35 + 0.65 * Math.min(2.5, kk) + 0.25 * Math.max(0, kk - 2.5)) * Math.min(1, kk / 0.15) : 0, 0.6 + 0.4 * Math.min(2, k0) + 0.15 * Math.max(0, k0 - 2));
  }
  // before a live frame: the uniforms follow the project's wind
  function tick(THREE) { const u = U.get(THREE); if (u) set(u); return active(); }
  // World panel › Wind (js/world3d.js; K = the panel kit)
  function panel(K) {
    const w = get(), put = (p) => { const m = root.Store.state.model; m.wind = Object.assign({}, get(), p); if (root.Scene) root.Scene.requestRender(); };
    K.group('Wind', 'project');
    K.check('Wind', () => w.on, (on) => { root.Store.snapshot(); put({ on }); });
    K.slider('Speed', 0, 30, 0.5, () => w.speed, (v) => put({ speed: v }), (v) => v.toFixed(1) + ' m/s' + (v < 1 ? ' · calm' : v < 4 ? ' · light air' : v < 8 ? ' · breeze' : v < 11 ? ' · fresh breeze' : v < 14 ? ' · strong breeze' : v < 17 ? ' · near gale' : v < 21 ? ' · gale' : v < 25 ? ' · strong gale' : ' · storm'));
    K.slider('Direction', 0, 359, 1, () => w.dir, (v) => put({ dir: v }), (v) => v + '°');
    K.slider('Gusts', 0, 1, 0.05, () => +w.gusts || 0, (v) => put({ gusts: v }), (v) => (v < 0.05 ? 'steady' : v < 0.4 ? 'a little gusty' : v < 0.75 ? 'gusty' : 'in drafts, calm between'));
    K.slider('Gust seed', 1, 99, 1, () => +w.seed || 1, (v) => put({ seed: Math.round(v) }), (v) => String(Math.round(v)));
    K.hint('One wind for the whole project: the grass sways and leans with it, the water’s waves run with it, plants and cloth (Live) move in it. Indoors (within a slab, a story up or down) the air is still — an OPEN window (its Open 0…1) blows a draft in. Still water stays still.');
  }
  // ── THE AIR FIELD ──
  const MM = () => root.MODEL, FAM = () => root.FAMILIES;
  function sigOf(model) {
    const w = get(), out = [w.on, w.speed, w.dir];
    for (const e of (model && model.elements) || []) {
      if (e.type === 'slab') out.push('s', e.id, e.storyId, e.topOffset || 0, e.thickness || 0, (e.pts || []).length, e.pts && e.pts[0] ? e.pts[0].x + ',' + e.pts[0].y : '');
      else if (root.PLACE && root.PLACE.hosted(e)) out.push('o', e.id, e.ajar || 0, e.t, e.wallId, e.familyId, JSON.stringify(e.params || null));
      else if (e.type === 'wall' && e.a && e.b) out.push('w', e.id, e.a.x, e.a.y, e.b.x, e.b.y, e.height || 0, e.baseOffset || 0);   // (walls decide what is walled in: enclosed())
    }
    for (const st of (model && model.stories) || []) out.push(st.id, st.elevation || 0, st.height || 0);
    return out.join('|');
  }
  let cache = { sig: null, F: null };
  function field(model) {
    model = model || (root.Store && root.Store.state.model); if (!model) return null;
    const sig = sigOf(model); if (cache.sig === sig) return cache.F;
    const w = get(), a = (w.dir || 0) * Math.PI / 180, sp = w.on ? Math.max(0, +w.speed || 0) : 0, wind = [Math.cos(a) * sp, Math.sin(a) * sp];
    const storyOf = (id) => (model.stories || []).find((q) => q.id === id) || { elevation: 0, height: 3000 };
    const shel = [];
    for (const e of model.elements || []) {
      if (e.type !== 'slab' || !Array.isArray(e.pts) || e.pts.length < 3) continue;
      const st = storyOf(e.storyId), H = +st.height || 3000, top = (+st.elevation || 0) + (+e.topOffset || 0), bot = top - (+e.thickness || 200);
      const P = []; for (const q of e.pts) P.push(+q.x, +q.y);                         // (model mm, y up — the solids' / cloth's frame)
      shel.push({ P, lo: bot - H, hi: top + H });
    }
    // walled in? 8 plan rays from a point, each must meet a wall (of its story's height band) within 25 m — 7 of 8 = a room
    const segs = []; for (const e of model.elements || []) if (e.type === 'wall' && e.a && e.b) { const st = storyOf(e.storyId), z0 = (+st.elevation || 0) + (+e.baseOffset || 0); segs.push([+e.a.x, +e.a.y, +e.b.x, +e.b.y, z0, z0 + (+e.height || +st.height || 3000)]); }
    const enclosed = (p) => {
      let hits = 0;
      for (let k = 0; k < 8; k++) {
        const a2 = k * Math.PI / 4 + 0.2, dx = Math.cos(a2), dy = Math.sin(a2); let hit = false;
        for (const g of segs) {
          if (p[2] < g[4] - 200 || p[2] > g[5] + 200) continue;
          const ex = g[2] - g[0], ey = g[3] - g[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue;
          const wx = g[0] - p[0], wy = g[1] - p[1], t = (wx * ey - wy * ex) / den, u = (wx * dy - wy * dx) / den;
          if (t > 0 && t < 25000 && u >= 0 && u <= 1) { hit = true; break; }
        }
        if (hit) hits++;
      }
      return hits >= 7;
    };
    const CS = root.ClothSim, F = { wind, shel, drafts: [], gusts: Math.max(0, Math.min(1, +w.gusts || 0)), seed: +w.seed || 1 };
    for (const e of model.elements || []) {
      if (!(root.PLACE && root.PLACE.hosted(e)) || !FAM()) continue;
      const wall = (model.elements || []).find((x) => x.type === 'wall' && x.id === e.wallId); if (!wall) continue;
      const fam = FAM().familyOf(model, e.familyId), E = FAM().env(fam, e, { WT: wall.thickness }) || {}, Wd = +E.W || 0, Hd = +E.H || 0; if (!(Wd > 0 && Hd > 0)) continue;
      // how OPEN it is: its ajar; shut, an opening with no infill on (glass switched off, an empty frame) is still a hole the air goes through
      const on = (q) => q.when == null || (Object.prototype.hasOwnProperty.call(E, q.when) ? +E[q.when] !== 0 : +q.when !== 0);
      const infill = ((fam && fam.parts) || []).some((q) => (q.slot === 'glass' || q.slot === 'leaf') && on(q));
      const open = e.ajar > 0 ? Math.min(1, +e.ajar) : infill ? 0 : 1; if (!(open > 0)) continue;
      const fr = FAM().wallFrame(wall, e.t, false, false), st = storyOf(e.storyId);
      const o = [fr.o.x, fr.o.y, (+st.elevation || 0) + (+wall.baseOffset || 0) + (+E.SILL || 0) + Hd / 2], u = [fr.u.x, fr.u.y], n = [-u[1], u[0]];
      const off = (+wall.thickness || 200) / 2 + 250, pA = [o[0] + n[0] * off, o[1] + n[1] * off, o[2]], pB = [o[0] - n[0] * off, o[1] - n[1] * off, o[2]];
      let inA = CS && CS.sheltered(F, pA), inB = CS && CS.sheltered(F, pB);
      // (2026-11-24, the beach cottage's open French door: its porch is a DECK — a slab — so both sides counted as indoors and no air came
      //  in.) Both over a slab: the side WALLED IN all round is the room, an open side (a porch, a deck, a loggia) is outdoors
      if (inA && inB) { const eA = enclosed(pA), eB = enclosed(pB); if (eA !== eB) { inA = eA; inB = eB; } }
      if (inA === inB) continue;                                                       // both sides indoors (an inner door) or both out: no draft
      const nin = inA ? n : [-n[0], -n[1]], face = sp > 0 ? (wind[0] * nin[0] + wind[1] * nin[1]) / sp : 0;
      const s2 = sp * open * (0.35 + 0.65 * Math.max(0, face));   // the windward side blows in hardest; a lee window still draws a little
      if (s2 > 0) F.drafts.push({ id: e.id, o, n: nin, u, hw: Wd / 2, hh: Hd / 2, reach: Math.max(700, Wd), s: s2 });
    }
    cache = { sig, F }; mapDirty = true;
    return F;
  }
  const at = (p, t, model) => (root.ClothSim ? root.ClothSim.airAt(field(model), p, t) : [0, 0, 0]);
  // the field for a cloth that may reach `box` (solids mm): only the drafts near it (the worker gets plain data)
  function clothAir(model, box) {
    const F = field(model); if (!F) return null;
    const near = (D) => !box || (D.o[0] > box[0] - D.reach * 2.5 && D.o[0] < box[3] + D.reach * 2.5 && D.o[1] > box[1] - D.reach * 2.5 && D.o[1] < box[4] + D.reach * 2.5);
    return { wind: F.wind, shel: F.shel, drafts: F.drafts.filter(near), gusts: F.gusts, seed: F.seed };
  }

  // the plants' MAP of the field (plan, over the indoors + the drafts' reach): RG = the air as "how much a 6 m/s breeze" each way
  // (128 ± 50 per unit), B = 255 inside the map; outside it the shaders keep the project's wind
  const MAPS = new WeakMap(); let mapDirty = true, mapSig = null;
  function mapUniforms(THREE) {
    let M2 = MAPS.get(THREE);
    if (!M2) { const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat); tex.needsUpdate = true; M2 = { tex: { value: tex }, rect: { value: new THREE.Vector4(0, 0, 0, 0) } }; MAPS.set(THREE, M2); mapDirty = true; }
    return M2;
  }
  function buildMap(THREE) {
    const M2 = MAPS.get(THREE); if (!M2) return;
    const F = field(); if (!F) return; const sig = cache.sig; if (!mapDirty && sig === mapSig) return; mapDirty = false; mapSig = sig;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const S of F.shel) for (let i = 0; i < S.P.length; i += 2) { x0 = Math.min(x0, S.P[i]); x1 = Math.max(x1, S.P[i]); y0 = Math.min(y0, S.P[i + 1]); y1 = Math.max(y1, S.P[i + 1]); }
    if (!isFinite(x0)) { M2.rect.value.set(0, 0, 0, 0); return; }
    x0 -= 3000; y0 -= 3000; x1 += 3000; y1 += 3000;
    const cell = Math.max(250, Math.max(x1 - x0, y1 - y0) / 256), w = Math.max(2, Math.ceil((x1 - x0) / cell)), h = Math.max(2, Math.ceil((y1 - y0) / cell)), data = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const px = x0 + (i + 0.5) * cell, py = y0 + (j + 0.5) * cell, v = root.ClothSim.airAt(F, [px, py, 0], null, true), q = (j * w + i) * 4;   // plan: no height test
      data[q] = Math.max(0, Math.min(255, Math.round(128 + 50 * v[0] / REF))); data[q + 1] = Math.max(0, Math.min(255, Math.round(128 + 50 * v[1] / REF))); data[q + 2] = 255; data[q + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    const old = M2.tex.value; M2.tex.value = tex; if (old && old.dispose) old.dispose();
    M2.rect.value.set(x0 * 0.001, -y1 * 0.001, (x1 - x0) * 0.001, (y1 - y0) * 0.001);   // three: x, z = −y (metres) — the map's corner + size
  }
  // GLSL for a shader that sways with the wind: uWindL = the air at the plant's root (the map, else the project's uWind)
  const MAP_GLSL = `vec4 uWindL = uWind; { vec2 mu = (modelMatrix[3].xz - uWMap.xy) / max(uWMap.zw, vec2(1e-4));
    if (uWMap.z > 0.0 && mu.x >= 0.0 && mu.y >= 0.0 && mu.x <= 1.0 && mu.y <= 1.0) { vec4 tw = texture2D(uWindTex, vec2(mu.x, 1.0 - mu.y)); vec2 v = (tw.rg * 255.0 - 128.0) / 50.0; v.y = -v.y; float a = length(v);
      a *= uGust; uWindL = vec4(a > 1e-3 ? v / max(length(v), 1e-4) : uWind.xy, a > 1e-3 ? (0.35 + 0.65 * min(2.5, a)) * min(1.0, a / 0.15) : 0.0, uWind.w); } }
`;
  const tickBase = tick;
  root.Wind = { DEF, REF, get, active, k, dir, uniform, tick: (THREE) => { const r = tickBase(THREE); const gu = GU.get(THREE); if (gu) gu.value = envNow(); try { if (MAPS.get(THREE)) buildMap(THREE); } catch (e) { /* no model yet */ } return r; }, panel,
    field, at, clothAir, mapUniforms, gustUniform, envNow, MAP_GLSL, sig: (model) => { field(model); return cache.sig; } };
})(typeof window !== 'undefined' ? window : globalThis);
