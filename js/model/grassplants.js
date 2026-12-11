/* ─── model/grassplants.js — the grass types as plants of the tree system: a real tuft for `tree` and `scatter`. window.GrassPlants
 *
 *   The grasses (model/frondform.js GRASSES: tussock, ryegrass … pampas, reed, cattail, papyrus) are species of the high-resolution builder
 *   (model/treehires.js level 0: every blade a folded strip, the culms, the heads). Here they become species of TREES (model/tree.js), so the
 *   single plant, the scatter system, the plan, every renderer, the levels and the far impostor take them like any other plant:
 *     TREES.grow asks grow(e, lod, o) → { bark, solids: [{ m, id, mat }], tips } — REAL geometry in millimetres (no leaf cards), sorted by its
 *     own colour into a few shared two-sided materials (MATS: three greens, straw, plume, spike).
 *   LEVELS (triangles a level, LEVELS[lod]): a tuft under the budget is the builder's level 0 as it is (14 of the 19); a big one (a
 *   pampas is 0.36 M triangles) stands with fewer tillers, culms and head branches, each blade wider (never more than × 2): the tree
 *   system keeps its shapes as JS meshes (~80 bytes a triangle) and draws level 0 for every plant near the eye. Levels 1 and 2 the
 *   same rule, lighter; past them the tree system's impostor photographs level 0.
 *   rule(species, lod, full) → { k, suckers, stems, stand, head, strands } (pure) · plan(species, lod) → the triangles it aims at ·
 *   FULL = level 0's triangles a species, measured (tests/test_grassplants.js holds it to the builder) · FIT = k's measured correction.
 *   A PLUME (a head with `fluff`) wears STRANDS, not the builder's silk strips: slivers of one triangle (sort). Every vertex knows
 *   the FOOT of its blade (piv): the live view sways each blade on its own and keeps a strand a pixel wide.   docs/ROADMAP-trees-hires.md §6n
 */
(function (root) {
  'use strict';
  const TH = () => root.TreeHires, FF = () => root.FrondForm;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lin = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });

  // the materials every model gets (FAMILIES.BUILTIN_MATERIALS): a tuft's triangles go to the nearest by their own colour
  const mat = (id, name, surface, rough) => ({ id, name, priority: 105, surface, roughness: rough, metalness: 0, opacity: 1, twoSided: true, cutFill: { pattern: 'none', spacing: 0, angle: 0, pen: 1 } });
  const MATS = [mat('mat-hierba-paja', 'Grass straw', '#b3a56e', 0.7), mat('mat-hierba-verde', 'Grass blade', '#4c8732', 0.5), mat('mat-hierba-oscura', 'Grass blade, deep', '#2f6a26', 0.5),
    mat('mat-hierba-azul', 'Grass blade, blue', '#7f9a90', 0.55), mat('mat-hierba-clara', 'Grass blade, pale', '#8fa860', 0.55), mat('mat-hierba-pluma', 'Grass plume', '#d6cdb2', 0.8), mat('mat-hierba-espiga', 'Grass spike', '#6a4a30', 0.75)];
  const PAL = MATS.map((m) => lin(m.surface).map(Math.sqrt));          // (compared in a gamma-2 space: closer to what the eye separates)
  const nearest = (r, g, b) => { const x = Math.sqrt(Math.max(0, r)), y = Math.sqrt(Math.max(0, g)), z = Math.sqrt(Math.max(0, b)); let best = 0, bd = Infinity;
    for (let i = 0; i < PAL.length; i++) { const p = PAL[i], d = (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y) + (p[2] - z) * (p[2] - z); if (d < bd) { bd = d; best = i; } } return best; };

  // level 0's triangles a species at its own height (blades + young wood; the hair-thin leaf stalks are not drawn here; a plume's
  // silk as its strands — feathergrass, pampas, miscanthus, reed: as grow() makes them without a budget, seed 3)
  const FULL = { tussock: 21964, ryegrass: 6804, bluegrass: 6018, fescue: 9288, bermuda: 9390, meadowgrass: 26468, timothy: 37476, wildoat: 11090, bluefescue: 47826, fountaingrass: 73350,
    feathergrass: 132838, pampas: 321514, miscanthus: 85499, beachgrass: 39114, reed: 85952, cattail: 14206, rush: 32868, sedge: 22958, papyrus: 33180 };
  // (the tree system's own plants are ~20 000 · 7 000 · 4 000 triangles a level, and it holds level 0 to ~16 m for a plant under 2 m)
  const LEVELS = [{ tris: 60000 }, { tris: 10000 }, { tris: 2500 }];
  // (a level's triangles do not follow k in a straight line — a culm's own leaves are not thinned, counts have floors: FIT = the
  //  measured correction of k a species and level, so a level lands on its budget; dev: tests/test_grassplants.js holds the budgets)
  const FIT = { tussock: [1, 0.93, 0.72], ryegrass: [1, 1, 0.88], bluegrass: [1, 1, 1.12], bermuda: [1, 1, 0.87], meadowgrass: [1, 0.9, 0.63], timothy: [1, 1.26, 1.03], wildoat: [1, 1, 0.66], bluefescue: [1, 0.79, 1],
    fountaingrass: [1.11, 1.17, 1], feathergrass: [1, 1.13, 1], pampas: [1.12, 1, 1], miscanthus: [0.87, 0.61, 1], beachgrass: [1, 0.88, 0.82], reed: [0.86, 0.51, 1], cattail: [1, 1, 0.2], rush: [1, 0.43, 0.25], sedge: [1, 0.91, 0.74], papyrus: [1, 1, 0.78] };
  const ids = () => (FF() && FF().GRASSES ? FF().GRASSES.filter((k) => TH() && TH().SPECIES[k]) : []);
  const covers = (sp) => !!(FULL[sp] && FF() && TH() && FF().SPECIES[sp] && FF().SPECIES[sp].grass && TH().SPECIES[sp]);

  // how a level differs from the builder's level 0 (pure): k = the share of the tillers kept
  function rule(sp, lod, full) {
    const C = (FF().SPECIES[sp] || {}).cluster || {}, f = clamp(+full || 1, 0.3, 2.5), cap = (LEVELS[lod | 0] || LEVELS[2]).tris;
    const k = clamp(cap * ((FIT[sp] || [])[Math.min(2, lod | 0)] || 1) / (FULL[sp] || cap), 0.06, 1), kf = k * f;
    // A PLUME'S SILK (a head with `fluff`; 2026-12-07) is drawn as STRANDS (sort): hair-fine slivers of ONE triangle, three from a
    // point of a branch — not the builder's own silk strips (8 triangles each, 2 cm wide) and wisps (hair-thin tubes, 12 triangles
    // each: 60 % of a pampas plume), which read as folded paper however they were lit. strands = [a branch part's strands, a
    // strand's width at its foot (m), its length × the part's]; the far levels keep few, wider (the view holds them to a pixel).
    const H0 = (FF().SPECIES[sp] || {}).head, SN = H0 && H0.fluff ? Math.round(10 * H0.fluff + 4 * (H0.hairs || 0)) : 0;
    const strands = SN ? [Math.max(2, Math.round(SN * [1, 0.3, 0.15][Math.min(2, lod | 0)])), 0.003 * [1, 2.5, 4][Math.min(2, lod | 0)], H0.hairLen ? clamp(H0.hairLen / ((H0.len || 0.2) * (H0.branch || 0.3) / 3), 0.5, 1.6) : 1] : null;
    if (Math.abs(kf - 1) < 0.02) return { k: 1, suckers: C.suckers || 0, stems: C.stems, stand: 1, head: null, strands };
    const q = Math.pow(k, lod ? 0.5 : 0.35), st = Array.isArray(C.stems) ? C.stems.map((v) => Math.max(1, Math.round(v * q * Math.min(1.5, Math.sqrt(f))))) : C.stems;
    const stand = k < 1 ? Math.min(4, 1 / k) : 1;                        // (a blade's width × √stand)
    // the HEAD the same way: fewer branches / joints / awns (a plume is most of a pampas's triangles)
    let head = null;
    if (H0 && k < 1) { head = Object.assign({}, H0); const cut = (key, lo, e) => { if (H0[key] > lo) head[key] = Math.max(lo, Math.round(H0[key] * (e || q))); };
      cut('levels', 4); cut('per', 2); cut('segs', 6); cut('awns', 8, k); cut('n', 5); }
    return { k, suckers: C.suckers ? Math.max(3, Math.round(C.suckers * kf)) : 0, stems: st, stand, head, strands };
  }
  const plan = (sp, lod) => Math.round((FULL[sp] || 0) * rule(sp, lod, 1).k);

  // the builder's buffers (metres, z up, a colour a vertex) → one mesh a material (mm)
  // + piv, four numbers a vertex — THE BLADE IT BELONGS TO (the live view's own sway of a blade, and a plume's soft light):
  //   (x, y, z) from its blade's FOOT to the vertex (mm), w = 0 the stems and what is rigid on them · a random 0 … 1 a blade (its
  //   midrib too) · 2 + a random a plume's strand (from the strand's own foot). A blade = a chain of the builder's nodes with a leaf (ls > 0).
  // S = rule().strands: a plume's silk as STRANDS — the builder's silk strips left out, and on every part of a plume's branch (a node
  //   with `silk`) S[0] slivers of one triangle, three sharing a foot on the branch: along it, splayed, drooping a little, the node's
  //   own colour; + nrm from vertex nrm0 on: a strand's SOFT normal (out from the plume's axis — the plume is lit as one soft body).
  function sort(b, S) {
    const B = MATS.map(() => ({ verts: [], faces: [], col: [], piv: [], nrm: [], nrm0: -1 })), tips = [], colOf = new Map();
    const X = b.nodes || [], foot = new Int32Array(X.length).fill(-1), first = new Int32Array(X.length).fill(-1), silk = new Uint8Array(X.length);
    for (let i = 0; i < X.length; i++) {                                // (a parent comes before its children)
      const n = X[i], p = n.parent, pin = p >= 0 && p < i && foot[p] >= 0;
      if (n.ls > 0) { foot[i] = pin ? foot[p] : p >= 0 ? p : i; first[i] = pin ? first[p] : i; silk[i] = n.silk ? 1 : pin ? silk[p] : 0; }
      else if (pin) { foot[i] = foot[p]; first[i] = first[p]; silk[i] = silk[p]; }
    }
    const rnd = (i) => { const s = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return 0.02 + 0.96 * (s - Math.floor(s)); };
    const take = (pos, col, idx, n, nodeOf, leaves) => {
      if (!pos || !idx || !n) return;
      const nv = pos.length / 3, bucket = new Uint8Array(nv), at = MATS.map(() => null);
      for (let v = 0; v < nv; v++) bucket[v] = col ? nearest(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]) : 1;
      for (let i = 0; i < n; i += 3) {
        if (S && leaves && nodeOf) { const v = idx[i], nd = nodeOf(v); if (nd >= 0 && nd < X.length && X[nd].silk) { if (col && !colOf.has(nd)) colOf.set(nd, [col[v * 3], col[v * 3 + 1], col[v * 3 + 2]]); continue; } }   // (the silk's strip: strands instead)
        const q = bucket[idx[i]], M = B[q], map = at[q] || (at[q] = new Int32Array(nv).fill(-1)), f = [0, 0, 0];
        for (let c = 0; c < 3; c++) { const v = idx[i + c]; let w = map[v]; if (w < 0) { w = map[v] = M.verts.length; M.verts.push({ x: pos[v * 3] * 1000, y: pos[v * 3 + 1] * 1000, z: pos[v * 3 + 2] * 1000 });
            const nd = nodeOf ? nodeOf(v) : -1, ft = nd >= 0 && nd < X.length ? foot[nd] : -1;
            if (ft >= 0 && !(S && silk[nd])) { const F = X[ft]; M.piv.push((pos[v * 3] - F.x) * 1000, (pos[v * 3 + 1] - F.y) * 1000, (pos[v * 3 + 2] - F.z) * 1000, (silk[nd] ? 2 : 0) + rnd(first[nd])); } else M.piv.push(0, 0, 0, 0);
            if (col) M.col.push(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]); else M.col.push(1, 1, 1); } f[c] = w; }
        M.faces.push(f);
      }
      for (let v = 0; v < nv; v += 5) tips.push({ x: pos[v * 3] * 1000, y: pos[v * 3 + 1] * 1000, z: pos[v * 3 + 2] * 1000 });
    };
    const W = b.wind || {}, bn = W.barkNode, lw = W.leafWood, lnv = lw && lw.length ? b.leaf.pos.length / 3 / lw.length : 0;
    take(b.bark.pos, b.bark.col, b.bark.idx, b.bark.idx.length, bn ? (v) => bn[v] : null);
    take(b.leaf.pos, b.leaf.col, b.leaf.idx, b.leaf.idx.length, lnv ? (v) => lw[Math.floor(v / lnv)] : null, true);
    if (S) {
      let sd = 0; const R = () => { sd = (sd + 0x6D2B79F5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const PL = lin(MATS[5].surface), nS = Math.max(1, S[0] | 0), wS = (S[1] || 0.0022) * 1000, lk = S[2] || 1;
      for (let i = 0; i < X.length; i++) {
        const n = X[i]; if (!n.silk || n.parent < 0) continue;
        const a = X[n.parent], sx = n.x - a.x, sy = n.y - a.y, sz = n.z - a.z, Ls = Math.hypot(sx, sy, sz); if (!(Ls > 1e-5)) continue;
        const F = X[foot[i] >= 0 ? foot[i] : n.parent], c = colOf.get(i) || PL, M = B[nearest(c[0], c[1], c[2])], dx = sx / Ls, dy = sy / Ls, dz = sz / Ls;
        if (M.nrm0 < 0) M.nrm0 = M.verts.length;
        sd = Math.imul(i + 1, 2654435761) | 0;
        for (let left = nS; left > 0;) {
          const t = R(), bx = (a.x + sx * t) * 1000, by = (a.y + sy * t) * 1000, bz = (a.z + sz * t) * 1000, tn = Math.min(3, left), sh = 0.86 + 0.28 * R(); left -= tn;
          let nx = bx - F.x * 1000, ny = by - F.y * 1000, nz = (bz - F.z * 1000) * 0.3 + 0.25 * Math.hypot(nx, ny); const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz = nl > 1e-6 ? nz / nl : 1;
          // (across the branch, any way round it)
          let ux = R() - 0.5, uy = R() - 0.5, uz = R() - 0.5, px = dy * uz - dz * uy, py = dz * ux - dx * uz, pz = dx * uy - dy * ux; const pl = Math.hypot(px, py, pz) || 1, hw = wS * (0.7 + 0.6 * R()) / 2 / pl; px *= hw; py *= hw; pz *= hw;
          const v0 = M.verts.length, w = 2 + 0.02 + 0.96 * R();
          const put = (x, y, z) => { M.verts.push({ x: bx + x, y: by + y, z: bz + z }); M.col.push(c[0] * sh, c[1] * sh, c[2] * sh); M.piv.push(x, y, z, w); M.nrm.push(nx, ny, nz); };
          put(-px, -py, -pz); put(px, py, pz);
          for (let j = 0; j < tn; j++) {
            ux = dx + (R() - 0.5) * 1.6; uy = dy + (R() - 0.5) * 1.6; uz = dz + (R() - 0.5) * 1.6 - 0.3 * R(); const ul = Math.hypot(ux, uy, uz) || 1, L = Ls * 1000 * lk * (0.6 + 0.8 * R()) / ul;
            put(ux * L, uy * L, uz * L); M.faces.push([v0, v0 + 1, v0 + 2 + j]);
          }
        }
      }
    }
    return { B, tips };
  }

  // TREES.grow's grower: e = the element (species, seed …), lod 0 … 2, o { S, seed, H (mm), full, age (0 … 1) }
  function grow(e, lod, o) {
    const sp = o.speciesId || e.species; if (!covers(sp)) return null;
    const r = rule(sp, lod, o.full), row = FF().SPECIES[sp], over = {};
    if (r.k < 1 || r.suckers !== (row.cluster.suckers || 0)) over.cluster = Object.assign({}, row.cluster, { suckers: r.suckers, stems: r.stems });
    if (r.head) over.head = r.head;
    if (r.strands) over.head = Object.assign({}, over.head || row.head, { hairs: 0 });   // (a plume: no wisps from the builder — the strands are its silk)
    if (o.age != null && row.years) over.age = Math.max(1, Math.round(clamp(+o.age, 0.05, 1) * row.years * 10) / 10);
    const b = TH().build({ species: sp, seed: o.seed || 1, H: Math.max(0.02, (+o.H || row.H * 1000) / 1000), stand: r.stand > 1 ? r.stand : undefined, grow: Object.keys(over).length ? over : undefined });
    const { B, tips } = sort(b, r.strands), solids = [];
    for (const m of B) { m.col = new Float32Array(m.col); m.piv = new Float32Array(m.piv); m.nrm = new Float32Array(m.nrm);   // (a colour a vertex, linear: the live view's — the other renderers take the material)
      let lo = Infinity, hi = -Infinity; for (const p of m.verts) { if (p.z < lo) lo = p.z; if (p.z > hi) hi = p.z; } m.pivH = hi > lo ? hi - lo : 0; }   // (the mesh's own height: what piv is scaled by, with the plant)
    for (let i = 1; i < MATS.length; i++) if (B[i].faces.length) solids.push({ m: B[i], id: '#g' + i, mat: MATS[i].id });
    const none = { verts: [], faces: [] };
    return { bark: B[0], leafA: none, leafB: none, solids, tips, tris: B.reduce((t, m) => t + m.faces.length, 0) };
  }

  // the species rows TREES takes (H in mm; grassPlant: grown here; r0: the plan's foot dot)
  function species() {
    const out = {};
    for (const id of ids()) if (covers(id)) out[id] = { name: FF().SPECIES[id].name, H: Math.round(TH().SPECIES[id].H * 1000), grassPlant: true, evergreen: true, r0: 0.0025, bark: MATS[0].id, leaf: 0.02, leaves: 0 };
    return out;
  }
  // into the tree system (it loads first: the builder needs the grower's tables)
  function register() {
    const T = root.TREES; if (!T || !T.SPECIES || !ids().length) return false;
    const S = species(); for (const id in S) if (!T.SPECIES[id]) T.SPECIES[id] = S[id];
    const F = root.FAMILIES && root.FAMILIES.BUILTIN_MATERIALS;
    if (F) for (const m of MATS) if (!F.some((x) => x.id === m.id)) F.push(m);
    return true;
  }

  const api = { MATS, FULL, LEVELS, FIT, get IDS() { return ids(); }, covers, rule, plan, grow, sort, species, register };
  root.GrassPlants = api;
  register();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
