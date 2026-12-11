/* ─── model/plantgrow.js — the ANNUAL plant grower — a plant grown year by year from a seedling: light in a voxel shade grid, energy routed through the branch graph, shaded limbs shed, pipe-model thickening, the loaded (sagged) rest pose; one engine for trees, conifers, palms, shrubs, hedges, bamboo. window.PlantGrow
 *
 *   docs/ROADMAP-treegen.md §10. The sandbox contract (docs/SANDBOX-CONTRACT.md): plain data in, plain arrays out; deterministic from the seed;
 *   plan() = what mesh() builds. Metres, z up, the foot at the origin. Written for EX3D from published ideas (no code taken):
 *     shadow propagation + bud fate + Borchert–Honda vigour — Palubicki et al. 2009 ("Self-organizing tree models", the light variant)
 *     the 26-direction perception of free space — after Runions, Lane & Prusinkiewicz 2007 (space colonisation's perception cone)
 *     resource allocation (two passes: light base-ward, vigour tip-ward, λ apical control) — Borchert & Honda 1984
 *     pipe model — Shinozaki 1964; elastic similarity / sag — McMahon 1973; loaded rest pose for wind — Habel 2009
 *   Each year: (1) every bud reads its light from the shade grid (cells of one voxel, 12.5 cm or one metamer, whichever is larger — a
 *   pyramid of shade under every live metamer); (2) light summed base-ward, vigour sent back tip-ward, more to brighter forks (λ);
 *   (3) branches whose light per metamer stays under the survival threshold are shed (the crown hollows, the crown base rises);
 *   (4) buds with vigour ≥ 1 grow shoots that steer to the brightest of 26 directions, turning up in open sky (tropisms, plagiotropy, weeping);
 *   (5) radii by the pipe model (wood never shrinks); (6) the new load bends the limbs (sag is set into the wood each year: the rest pose
 *   is the loaded shape, new shoots grow up from it).
 *
 *   grow(p)         → T { nodes:[{ x,y,z, parent, main, lat:[], order, r, born, q, v }], H, p, years, natH, spots, LOD, debug, ms }
 *                      p = { species, seed, years, H, … any key of DEF } (model/plantpresets.js)
 *   mesh(T, lod)    → { bark, leaves, tips }   lod 0 · 1 (~30 % of the triangles) · 2 (~5–7 %), the SAME branches (the lab's sotree.js builds the tubes; the app's: model/treeannual.js)
 *   plan(T, lod)    → what mesh() builds        metrics(T) → sotree's realism numbers
 *   dbh(T)          → { dbh, flare } from the skeleton (trunk Ø at 1.3 m, Ø at 0.1 m ÷ DBH)
 */
(function (root) {
  'use strict';
  // (the lab's self-organising grower — dev/treegen-lab/sotree.js — lends the lab its tube mesher, LOD tuning and crown envelope; the app needs none of them)
  const SO = root.SOTree || null, PRE = root.PlantPresets || require('./plantpresets.js');
  function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const norm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return { x: x / L, y: y / L, z: z / L }; };
  const crs = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
  const perp = (d) => { const c = Math.abs(d.z) < 0.9 ? crs(d, { x: 0, y: 0, z: 1 }) : crs(d, { x: 1, y: 0, z: 0 }); return norm(c.x, c.y, c.z); };
  const rotAxis = (ax, t) => { const c = Math.cos(t), s = Math.sin(t), C = 1 - c, { x, y, z } = ax; return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C]; };
  const mul3 = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
  const ap3 = (m, v) => ({ x: m[0] * v.x + m[1] * v.y + m[2] * v.z, y: m[3] * v.x + m[4] * v.y + m[5] * v.z, z: m[6] * v.x + m[7] * v.y + m[8] * v.z });
  const D26 = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (i || j || k) D26.push(norm(i, j, k));
  const GOLD = 137.508 * Math.PI / 180;

  // every key (× H for lengths unless named): growth · light · shedding · form · wood · leaves
  const DEF = {
    kind: 'tree', H: 15, years: 60, seed: 1,
    seg: 1 / 60, maxShoot: 3, vmin: 0.15, alpha: 2.2, vmax: 90, mature: 30,  // metamer length; metamers a shoot a year; the least vigour that may grow; vigour per unit of light; a year's cap (water, nutrients); vigour falls with age
    lambda: 0.52, lambda1: 0.5, trunkL: 0.7, trunkL1: 0.5,                   // apical control young → old, in the branches and on the trunk (young trees are excurrent; decurrent crowns lose the leader with age)
    voxel: 0.125, reach: 0.85, shadeA: 1, shadeB: 2, shadeD: 5, shadeK: 0.3, cone: 75, look: 2,  // the shade grid (m), its pyramid, light = 1 − K·shade, perception
    shed: 0.15, shedYears: 2, shedAge: 3, budLife: 4,                       // a branch dies when its light per metamer stays under `shed`; dormant buds die after budLife
    phyllo: 'spiral', whorl: 0, inter: 0, disti: false, ang: 45,            // bud arrangement: spiral (137.5°) · opposite (decussate) · whorl (n at a shoot's end, + interwhorl odds); distichous laterals
    up0: 0.4, up: 0.1, plagio: 0.2, weep: 0, weepFrom: 2, wLight: 0.6, gnarl: 0.12, fork: 0, cap: 1, capK: 0.12, reachPath: 1.2, latK: 1, latK2: 1, latSeg: 1, excurrent: 0, coneK: 6, share: false, ground: 0.35,  // tropisms; sympodial forks; the height the leader slows at (capK: the light it still draws there), the longest water path (root → tip); latK / latK2: a limb's / its side shoots' elongation vs the leader's; latSeg: a limb's metamer vs the trunk's (short shoots)
    stems: 1, clump: 0, sucker: 0, clip: null, clipEvery: 1,                // shrubs: stems from the base, new basal shoots, a sheared box (× H)
    pipe: 2.4, twig: 0.0011, flare: 0.6, lobes: 5,                          // wood
    sag: 1, sag0: false, sagStep: 0.03, sagMax: 0.12, leafLoad: 6,          // bending; a joint's most (rad) — a limb's droop is the sum of its joints'; sag0: the stems bend too (shrubs, bamboo)
    leaves: 6, leaf: 0.03, leafYears: 2, leafMin: 0.12, leafInner: 0.5, density: 1,
    stand: 0, standTop: 0.85,                                                // open-grown (0) … forest-grown (1): neighbours' shade, deepest at the ground, gone at standTop × the plant's height this year
    profile: null, base: 0, top: null, obstacles: null                      // an optional crown envelope (sotree's) and boxes of shade { x0,y0,z0,x1,y1,z1 } (m): walls, neighbours
  };
  // (life: the span the age schedules run over — the preset's years; `years` only says when to stop, so year 30 of a 60-year run is the same tree)
  const params = (p) => { const sp = (p && p.species) || 'broadleaf', pre = PRE.resolve(sp); return Object.assign({}, DEF, pre, { life: pre.years || DEF.years }, p || {}, { species: sp }); };

  // ── the shade grid: a pyramid of shade under each live metamer (Palubicki's shadow propagation) ─────────────────────────
  function shadeGrid(P, H, seg) {
    const R = P.reach * H, z1 = H * 1.25;
    let cell = Math.max(P.voxel, seg * 0.999);
    while ((2 * R / cell) * (2 * R / cell) * (z1 / cell) > 1.6e6) cell *= 1.1;   // (a cap on memory: ~6 MB)
    const nx = Math.ceil(2 * R / cell) + 2, nz = Math.ceil(z1 / cell) + P.shadeD + 3, ox = -nx * cell / 2, oz = -2 * cell;
    const g = new Float32Array(nx * nx * nz), W = []; for (let q = 0; q <= P.shadeD; q++) W.push(P.shadeA * Math.pow(P.shadeB, -q));
    const S = {
      g, nx, ny: nx, nz, cell, ox, oy: ox, oz, W,
      add(x, y, z, sign) {
        const ci = Math.floor((x - ox) / cell), cj = Math.floor((y - ox) / cell), ck = Math.floor((z - oz) / cell);
        for (let q = 0; q <= P.shadeD; q++) {
          const k = ck - q; if (k < 0) break; if (k >= nz) continue;
          const w = W[q] * sign, kk = k * nx * nx;
          for (let j = Math.max(0, cj - q), j1 = Math.min(nx - 1, cj + q); j <= j1; j++) { const r = kk + j * nx; for (let i = Math.max(0, ci - q), i1 = Math.min(nx - 1, ci + q); i <= i1; i++) g[r + i] += w; }
        }
      },
      at(x, y, z) {
        const i = Math.floor((x - ox) / cell), j = Math.floor((y - ox) / cell), k = Math.floor((z - oz) / cell);
        if (i < 0 || j < 0 || i >= nx || j >= nx || k >= nz) return 0; if (k < 0) return 99;   // (under the ground: no light)
        return g[(k * nx + j) * nx + i];
      }
    };
    if (P.obstacles) for (const b of P.obstacles) for (let z = b.z0; z <= b.z1; z += cell * 0.9) for (let y = b.y0; y <= b.y1; y += cell * 0.9) for (let x = b.x0; x <= b.x1; x += cell * 0.9) {
      const i = Math.floor((x - ox) / cell), j = Math.floor((y - ox) / cell), k = Math.floor((z - oz) / cell); if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < nx && k < nz) g[(k * nx + j) * nx + i] = 99;
    }
    return S;
  }

  // ── growth ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  function grow(p0) {
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    const P = params(p0), H = P.H, seg = P.seg * H, R = rng(P.seed * 7919 + 29), S = shadeGrid(P, H, seg), tip = P.twig * H;
    const env = P.profile ? { H, base: P.base || 0, profile: P.profile, top: P.top } : null;
    const nodes = [], shedSegs = [], cosCone = Math.cos(P.cone * Math.PI / 180), ang = P.ang * Math.PI / 180;
    const zEnv = env ? env.base * H : 0; let standTop = 0, curTop = 0;   // (a same-age stand: the neighbours are as tall as the plant this year)
    const light = (x, y, z) => { if (env && SO && z > zEnv && !SO.insideP(env, x, y, z)) return 0;   // (an envelope bounds the crown; the bole below it grows)
      if (z < 0) return 0;
      const st = P.stand && z < standTop ? P.stand * 3 * Math.pow(1 - z / standTop, 1.5) : 0;   // (a stand: neighbours' crowns shade the lower part)
      return Math.max(0, Math.min(1, 1 - P.shadeK * (Math.max(0, S.at(x, y, z) - P.shadeA) + st))); };
    const node = (x, y, z, d, parent, order, born, phi) => {
      const n = { x, y, z, d, parent, main: -1, lat: [], order, born, phi, r: tip, alive: true, term: false, ax: [], def: 0, sagA: 0, q: 0, v: 0, i: nodes.length, fixR: 0,
        sx: x, sy: y, sz: z, w: 1, li: 0, len: 0, path: parent >= 0 ? nodes[parent].path + Math.hypot(x - nodes[parent].x, y - nodes[parent].y, z - nodes[parent].z) : 0, culmH: 0, culmDie: 0, qT: 0, qm: 0, ql: 0, Q: 0, cnt: 0, vv: 0, scar: false, frond: null, fs: 0 };   // (every field up front: one hidden class)
      if (parent >= 0) n.w = Math.min(1.5, Math.hypot(x - nodes[parent].x, y - nodes[parent].y, z - nodes[parent].z) / seg);   // (shade by size: a short shoot casts less)
      nodes.push(n); S.add(x, y, z, n.w);
      if (parent >= 0) { const pn = nodes[parent]; if (order === pn.order && pn.main < 0) pn.main = n.i; else pn.lat.push(n.i); }
      return n;
    };
    // the direction to the most light: 26 cells round `at`, inside the cone round d (shade − the bud's own)
    const perceive = (x, y, z, d) => {
      const L = S.cell * P.look; let ax = 0, ay = 0, az = 0;
      for (const u of D26) {
        if (u.x * d.x + u.y * d.y + u.z * d.z < cosCone) continue;
        const l = light(x + u.x * L, y + u.y * L, z + u.z * L), w = l * l * l * l; ax += u.x * w; ay += u.y * w; az += u.z * w;
      }
      return ax * ax + ay * ay + az * az > 1e-12 ? norm(ax, ay, az) : d;
    };
    // a lateral bud: the axis turned by `ang` at azimuth phi round it (distichous: in the branch's own plane, left / right)
    const budDir = (d, phi, order) => {
      if (P.disti && order >= 0 && Math.abs(d.z) < 0.97) { const s = Math.cos(phi) >= 0 ? 1 : -1, u = norm(-d.y, d.x, 0); return norm(d.x * Math.cos(ang) + u.x * s * Math.sin(ang), d.y * Math.cos(ang) + u.y * s * Math.sin(ang), d.z * Math.cos(ang) + 0.15 * Math.sin(ang)); }
      const u = perp(d), w = crs(d, u), s = { x: u.x * Math.cos(phi) + w.x * Math.sin(phi), y: u.y * Math.cos(phi) + w.y * Math.sin(phi), z: u.z * Math.cos(phi) + w.z * Math.sin(phi) };
      return norm(d.x * Math.cos(ang) + s.x * Math.sin(ang), d.y * Math.cos(ang) + s.y * Math.sin(ang), d.z * Math.cos(ang) + s.z * Math.sin(ang));
    };
    const addBuds = (n, last, y) => {
      if (P.kind === 'palm') return;
      const o = n.order, lat = o > 0;
      if (P.phyllo === 'whorl') {
        if (last) { const k = lat ? 2 : P.whorl; for (let i = 0; i < k; i++) { const phi = n.phi + i * 2 * Math.PI / k + (R() - 0.5) * 0.5; n.ax.push({ d: budDir(n.d, lat ? (i ? Math.PI : 0) : phi, lat ? o : -1), age: 0, q: 0, v: 0 }); } }
        else if (R() < P.inter) n.ax.push({ d: budDir(n.d, n.phi, lat ? o : -1), age: 0, q: 0, v: 0 });
      } else if (P.phyllo === 'opposite') { for (const k of [0, Math.PI]) n.ax.push({ d: budDir(n.d, n.phi + k, lat ? o : -1), age: 0, q: 0, v: 0 }); }
      else n.ax.push({ d: budDir(n.d, n.phi, lat ? o : -1), age: 0, q: 0, v: 0 });
      if (P.kind === 'bamboo' && o === 0 && n.z < n.culmH * 0.35) n.ax.length = 0;
    };
    // a shoot of ⌊v⌋ metamers from a bud, steered each metamer to the light and by the tropisms
    const shoot = (from, d0, v, lateral, y) => {
      const k = Math.min(P.maxShoot, Math.floor(v)); if (k < 1) return 0;
      const order = from.order + (lateral ? 1 : 0); let at = from, d = d0;
      if (!lateral) from.term = false;
      for (let s = 0; s < k; s++) {
        const V = perceive(at.x + d.x * seg * 0.5, at.y + d.y * seg * 0.5, at.z + d.z * seg * 0.5, d), q = light(at.x, at.y, at.z);
        const upW = order === 0 ? P.up0 : P.up * (0.4 + 0.6 * q);                    // (turning up where it finds open sky)
        let wz = upW; if (order >= P.weepFrom && P.weep) wz -= P.weep * Math.min(1, 0.4 + (at.len || 0) / (8 * seg));
        let nx = d.x + V.x * P.wLight + (R() - 0.5) * P.gnarl, ny = d.y + V.y * P.wLight + (R() - 0.5) * P.gnarl, nz = d.z + V.z * P.wLight + wz + (R() - 0.5) * P.gnarl * 0.5;
        if (order > 0 && P.plagio) nz *= (1 - P.plagio);
        const nd = norm(nx, ny, nz);
        const phi = P.phyllo === 'opposite' ? at.phi + Math.PI / 2 : at.phi + GOLD + (R() - 0.5) * 0.2;
        const L = order ? seg * P.latSeg : seg, nn = node(at.x + nd.x * L, at.y + nd.y * L, at.z + nd.z * L, nd, at.i, order, y, phi);
        nn.len = (s === 0 && lateral ? 0 : (at.len || 0)) + 1; nn.culmH = at.culmH;
        addBuds(nn, s === k - 1, y);
        at = nn; d = nd;
      }
      at.term = true;
      if (P.fork && order <= 2 && R() < P.fork) { at.term = false; for (const k2 of [0, Math.PI]) at.ax.push({ d: budDir(at.d, at.phi + k2, order), age: 0, q: 0, v: 0 }); }   // sympodial: the tip flowers, two buds below take over
      return k;
    };
    // a new stem from the base (a shrub's sucker, a bamboo culm)
    const stem = (y, culm) => {
      const a = R() * 2 * Math.PI, rr = P.clump * H * Math.sqrt(R()) * (culm ? Math.min(1, 0.3 + y / P.life) : 1), tilt = P.stems > 1 || culm ? 0.12 + 0.25 * R() : 0;
      const x = Math.cos(a) * rr, yy = Math.sin(a) * rr, d = norm(Math.cos(a) * tilt, Math.sin(a) * tilt, 1);
      const n = node(x, yy, 0, d, -1, 0, y, R() * 6.28); n.term = true; n.len = 0;
      if (culm) {   // a culm: its full height this year, never thicker (bamboo)
        const hc = H * (0.4 + 0.6 * Math.min(1, y / (P.life * 0.6))) * (0.85 + 0.3 * R()), m = Math.max(3, Math.round(hc / seg));
        n.culmH = hc; n.fixR = P.r0 * hc; n.term = false; let at = n;
        for (let s = 0; s < m; s++) { const nd = norm(at.d.x + (R() - 0.5) * 0.02, at.d.y + (R() - 0.5) * 0.02, at.d.z + 0.05), nn = node(at.x + nd.x * hc / m, at.y + nd.y * hc / m, at.z + nd.z * hc / m, nd, at.i, 0, y, at.phi + Math.PI * 0.9);
          nn.culmH = hc; nn.fixR = P.r0 * hc * (1 - 0.45 * s / m); nn.len = s; addBuds(nn, false, y); at = nn; }
        n.culmDie = y + P.culmLife;
      }
      return n;
    };

    // seedlings
    if (P.kind === 'palm') return palm(P, t0, S, nodes, node, perceive, R, light);
    if (P.kind === 'bamboo') stem(0, true); else for (let s = 0; s < Math.max(1, P.stems); s++) stem(0, false);
    let year = 0;
    const kSag = 3e-5 * P.sag * (H / 15), latKo = [1, P.latK, P.latK * P.latK2, P.latK * P.latK2];   // (epinastic control: a limb elongates at latK of the leader's vigour, its side shoots at latK·latK2)
    // the live metamers in creation order (parents before children): every pass walks this, never the dead
    let live = [], seen = 0;
    const refresh = () => { const o = []; for (const n of live) if (n.alive) o.push(n); for (; seen < nodes.length; seen++) if (nodes[seen].alive) o.push(nodes[seen]); for (let j = 0; j < o.length; j++) o[j].li = j; live = o; };
    let M = new Float64Array(0), Sx = M, Sy = M, OX = M, OY = M, OZ = M, Racc = [];
    for (year = 1; year <= P.years; year++) {
      refresh();
      { let top = 0; for (const n of live) if (n.z > top) top = n.z; standTop = top * P.standTop; curTop = top; }
      const age = Math.min(1, year / P.life), N = live.length, lamB = P.lambda + (P.lambda1 - P.lambda) * age, lamT = P.trunkL + (P.trunkL1 - P.trunkL) * age, h0 = seg * 0.5;
      // 1. light at every bud (a leader past the height cap gives way to its laterals); dormant buds age and die
      for (let j = 0; j < N; j++) {
        const n = live[j];
        n.qT = n.term ? light(n.x + n.d.x * h0, n.y + n.d.y * h0, n.z + n.d.z * h0) : 0;
        if (n.term && n.order === 0 && n.z > P.cap * H) n.qT *= P.capK;
        const A = n.ax; if (!A.length) continue;
        let w = 0; for (let k = 0; k < A.length; k++) { const b = A[k]; if (++b.age > P.budLife) continue; b.q = light(n.x + b.d.x * h0, n.y + b.d.y * h0, n.z + b.d.z * h0); A[w++] = b; } A.length = w;
      }
      // 2. light base-ward: Q of a node = its buds + its children's
      for (let j = N - 1; j >= 0; j--) {
        const n = live[j], m = n.main >= 0 ? nodes[n.main] : null, ml = m && m.alive;
        n.qm = n.qT + (ml ? m.Q : 0); let cnt = 1 + (ml ? m.cnt : 0), ql = 0;
        for (const b of n.ax) ql += b.q; for (const c of n.lat) { const k = nodes[c]; if (k.alive) { ql += k.Q; cnt += k.cnt; } }
        n.ql = ql; n.Q = n.qm + ql; n.cnt = cnt;
      }
      // 3. shedding: a branch whose light per metamer stays under the threshold dies (its shade goes with it); culms die of age
      for (let j = 0; j < N; j++) {
        const n = live[j]; if (!n.alive) continue;
        if (n.culmDie && year >= n.culmDie) { kill(n, year); continue; }
        if (n.parent < 0 || n.order === nodes[n.parent].order || year - n.born < P.shedAge) continue;
        if (n.Q / n.cnt < P.shed) { if (++n.def >= P.shedYears) kill(n, year); } else n.def = 0;
      }
      // 4. vigour tip-ward from the roots (one shared root system), split by λ at every node, and by light among laterals
      let QR = 0; for (let j = 0; j < N; j++) { const n = live[j]; if (n.alive && n.parent < 0) QR += n.Q; }
      const vTot = P.alpha * QR * P.mature / (P.mature + year);
      for (let j = 0; j < N; j++) { const n = live[j]; if (n.alive && n.parent < 0) n.v = QR > 0 ? vTot * n.Q / QR : 0; }
      const grows = [];
      for (let j = 0; j < N; j++) {
        const n = live[j]; if (!n.alive) continue;
        const lam = n.order === 0 ? lamT : lamB, v = n.v || 0, den = lam * n.qm + (1 - lam) * n.ql, vm = den > 0 ? v * lam * n.qm / den : 0, vl = v - vm;
        const m = n.main >= 0 ? nodes[n.main] : null;
        if (m && m.alive) { m.v = n.qm > 0 ? vm * m.Q / n.qm : 0; if (n.term && n.qT > 0) grows.push(n, null, vm * n.qT / n.qm); }
        else if (n.term && n.qT > 0) grows.push(n, null, vm);
        if (n.ql > 0) { for (const c of n.lat) { const k = nodes[c]; if (k.alive) k.v = vl * k.Q / n.ql; } for (const b of n.ax) if (b.q > 0) grows.push(n, b, vl * b.q / n.ql); }
        n.vv = v; n.v = 0;
      }
      // 5. growth (+ suckers, culms)
      //    (stochastic rounding: v = 0.4 grows one metamer with odds 0.4 — the year's growth stays α·Q however many buds share it;
      //     water limits a shoot's growth near the plant's height and at the end of a long path: hyd = 1 / (1 + (z / cap·H)^24 + (path / reachPath·H)^8))
      //    a limb tip at the ground (under `ground` m) grows no more: grazed, trodden, rotting — it does not run along the soil
      //    excurrent (conifers): a limb tip slows as it reaches excurrent × its depth below the leader (apical control of the whole crown — limbs younger the higher they sit)
      //    the year's budget (vmax metamers: water, nutrients) goes to the strongest sinks first; the weakest buds wait
      const cand = [];
      for (let g = 0; g < grows.length; g += 3) { const n = grows[g], o = n.order + (grows[g + 1] ? 1 : 0), ex = P.excurrent && o ? 1 / (1 + Math.pow(Math.hypot(n.x, n.y) / (P.excurrent * Math.max(0, curTop - n.z) + 0.03 * H), P.coneK)) : 1,
          v = ex * grows[g + 2] * (o ? latKo[Math.min(o, 3)] : 1) / (1 + Math.pow(n.z / (P.cap * H), 24) + Math.pow(n.path / (P.reachPath * H), 8)); if (v >= P.vmin && n.z < P.cap * H * 1.04 && (!o || n.z > P.ground)) cand.push(g, v); }
      let budget = 0; for (let c = 1; c < cand.length; c += 2) budget += Math.min(P.maxShoot, cand[c]);
      let vCut = 0, vK = 1;
      if (budget > P.vmax && P.share) vK = P.vmax / budget;   // (share: every bud gets its fair part of a short year — no whorl starves above a greedy one)
      else if (budget > P.vmax) { const vs = []; for (let c = 1; c < cand.length; c += 2) vs.push(cand[c]); vs.sort((a, b) => b - a); let acc = 0; for (const v of vs) { acc += Math.min(P.maxShoot, v); if (acc > P.vmax) { vCut = v; break; } } }
      let grew = 0;
      for (let c = 0; c < cand.length; c += 2) {
        const g = cand[c], n = grows[g], b = grows[g + 1], v = cand[c + 1] * vK; if (v <= vCut) continue;
        const k = Math.floor(v) + (R() < v - Math.floor(v) ? 1 : 0); if (!k) continue;
        if (b) { if (shoot(n, b.d, k, true, year)) { n.ax.splice(n.ax.indexOf(b), 1); grew++; } }
        else if (shoot(n, n.d, k, false, year)) grew++;
      }
      if (P.kind === 'bamboo') for (let c = 0; c < P.culms; c++) stem(year, true);
      else if (P.sucker && R() < P.sucker) stem(year, false);
      // 6. clipping (a hedge's shearing: cut tips wake the buds below)
      if (P.clip && year % P.clipEvery === 0) {
        const c = P.clip, out = (n) => Math.abs(n.x) > c.w * H / 2 || Math.abs(n.y) > c.d * H / 2 || n.z > c.h * H;
        for (let i = 0; i < nodes.length; i++) { const n = nodes[i]; if (n.alive && n.parent >= 0 && out(n) && !out(nodes[n.parent])) { kill(n, year, true); nodes[n.parent].term = false; } }
      }
      // 7. thicken (pipe model; wood never shrinks) and 8. sag (this year's added load bends the wood, and stays)
      refresh(); thicken();
      if (P.sag) sag();
      if (P.trace) { let top = 0; for (const n of live) top = Math.max(top, n.z); P.trace({ year, live: live.length, all: nodes.length, top, QR, vTot, grew, shed: shedSegs.length / 7 }); }
    }
    function kill(n, y, quiet) {
      const st = [n.i];
      while (st.length) {
        const k = nodes[st.pop()]; if (!k.alive) continue; k.alive = false; S.add(k.sx, k.sy, k.sz, -k.w);
        if (!quiet && k.parent >= 0) { const pa = nodes[k.parent]; shedSegs.push(pa.x, pa.y, pa.z, k.x, k.y, k.z, y); }
        if (k.main >= 0) st.push(k.main); for (const c of k.lat) st.push(c);
      }
    }
    function thicken() {
      const e = P.pipe, te = Math.pow(tip, e);
      for (let j = live.length - 1; j >= 0; j--) {
        const n = live[j];
        if (n.fixR) { n.r = n.fixR; continue; }
        let s = 0, kids = 0; const m = n.main >= 0 ? nodes[n.main] : null;
        if (m && m.alive) { s += Math.pow(m.r, e); kids++; }
        for (const c of n.lat) { const k = nodes[c]; if (k.alive) { s += Math.pow(k.r, e); kids++; } }
        if (!kids || n.term) s += te;
        const r = Math.pow(s, 1 / e); if (r > n.r) n.r = r;
      }
    }
    function sag() {
      const N = live.length, lt = P.leafLoad * seg * tip * tip, cell = S.cell;
      if (M.length < N) { const c = Math.ceil(N * 1.5); M = new Float64Array(c); Sx = new Float64Array(c); Sy = new Float64Array(c); OX = new Float64Array(c); OY = new Float64Array(c); OZ = new Float64Array(c); Racc = new Array(c); }
      M.fill(0, 0, N); Sx.fill(0, 0, N); Sy.fill(0, 0, N);
      for (let j = N - 1; j >= 0; j--) {
        const n = live[j]; OX[j] = n.x; OY[j] = n.y; OZ[j] = n.z;
        const m = (seg * n.w) * (n.r * n.r + ((year - n.born) < P.leafYears ? lt / seg : 0));
        M[j] += m; Sx[j] += m * n.x; Sy[j] += m * n.y;
        if (n.parent >= 0) { const pj = nodes[n.parent].li; M[pj] += M[j]; Sx[pj] += Sx[j]; Sy[pj] += Sy[j]; }
      }
      for (let j = 0; j < N; j++) {
        const n = live[j], pj = n.parent >= 0 ? nodes[n.parent].li : -1, pr = pj >= 0 ? Racc[pj] : null;
        if (pr) {
          const pa = nodes[n.parent], q = ap3(pr, { x: OX[j] - OX[pj], y: OY[j] - OY[pj], z: OZ[j] - OZ[pj] });
          n.x = pa.x + q.x; n.y = pa.y + q.y; n.z = Math.max(0.01 * H, pa.z + q.z); n.d = ap3(pr, n.d);   // (a limb comes to rest on the ground)
          if (Math.abs(n.x - n.sx) + Math.abs(n.y - n.sy) + Math.abs(n.z - n.sz) > cell * 0.5) { S.add(n.sx, n.sy, n.sz, -n.w); S.add(n.x, n.y, n.z, n.w); n.sx = n.x; n.sy = n.y; n.sz = n.z; }   // (its shade follows it)
        }
        let local = null;
        if ((n.order > 0 || P.sag0) && pj >= 0 && !n.fixR) {
          const mx = Sx[j] - M[j] * OX[j], my = Sy[j] - M[j] * OY[j], arm = Math.hypot(mx, my);
          if (arm > 1e-12) {
            const r2 = n.r * n.r, t = Math.min(P.sagMax, kSag * arm / (r2 * r2)), dt = Math.min(P.sagStep, t - n.sagA);
            if (dt > 1e-4) { n.sagA += dt; local = rotAxis({ x: -my / arm, y: mx / arm, z: 0 }, dt); }
          }
        }
        const Rn = pr ? (local ? mul3(pr, local) : pr) : local;
        Racc[j] = Rn;
        if (Rn) for (const b of n.ax) b.d = ap3(Rn, b.d);
      }
    }
    return finish(P, t0, S, nodes, shedSegs, year - 1, light);
  }

  // ── palms: one apical meristem, a trunk that leans and straightens by light, fronds by phyllotaxis, the fallen fronds' scars ──
  function palm(P, t0, S, nodes, node, perceive, R, light) {
    const H = P.H, seg = P.seg * H, years = P.years, crownH = P.frondLen * H * 0.35;
    const rate = Math.max(0, H - crownH) / Math.max(1, P.life - P.estab);
    const a0 = R() * 2 * Math.PI, lean = P.lean * (0.5 + R());
    let apex = node(0, 0, 0, norm(Math.cos(a0) * lean, Math.sin(a0) * lean, 1), -1, 0, 0, 0); apex.fixR = 0;
    const fronds = []; let fi = 0, grown = 0;
    for (let y = 1; y <= years; y++) {
      // the trunk: this year's height, steered to the light (26 directions) and back up (gravitropism): leans, then curves up
      grown += y > P.estab ? rate * Math.min(1, (y - P.estab) / 4) : 0;
      while (grown >= seg) {
        grown -= seg;
        const V = perceive(apex.x, apex.y, apex.z + seg, apex.d), d = norm(apex.d.x + V.x * P.wLight * 0.12 + (R() - 0.5) * 0.02, apex.d.y + V.y * P.wLight * 0.12 + (R() - 0.5) * 0.02, apex.d.z + P.up0 * 0.12);
        apex = node(apex.x + d.x * seg, apex.y + d.y * seg, apex.z + d.z * seg, d, apex.i, 0, y, 0);
      }
      // this year's fronds, at the golden angle; the oldest die (a scar ring each)
      const young = Math.min(1, 0.35 + y / (P.estab * 2));
      for (let k = 0; k < P.perYear; k++) fronds.push({ at: apex.i, az: (fi++) * GOLD, born: y + k / P.perYear, len: P.frondLen * H * young * (0.9 + 0.2 * R()), ids: [] });
      for (const f of fronds) if (!f.dead && y - f.born > P.frondLife) { f.dead = true; nodes[f.at].scar = true; for (const i of f.ids) { nodes[i].alive = false; S.add(nodes[i].sx, nodes[i].sy, nodes[i].sz, -nodes[i].w); } }
    }
    // the live fronds' rachises: rising when young, arching then drooping with age (the loaded pose of a leaf), curling at the tip
    for (const f of fronds) {
      if (f.dead) continue;
      const age = Math.max(0, Math.min(1, (years - f.born) / P.frondLife)), base = nodes[f.at], m = P.frondSeg, L = f.len / m;
      let el = (P.rise - (P.rise + P.droop * 0.4) * Math.pow(age, 1.3)) * Math.PI / 180, at = base;
      const bendStep = (P.curl + 0.8 * age) * 1.2 / m;
      for (let s = 0; s < m; s++) {
        const d = norm(Math.cos(f.az) * Math.cos(el), Math.sin(f.az) * Math.cos(el), Math.sin(el));
        const nn = node(at.x + d.x * L, at.y + d.y * L, at.z + d.z * L, d, at.i, 1, f.born, f.az);
        nn.frond = f; nn.fs = (s + 1) / m; nn.fixR = Math.max(P.twig * H * 1.6, P.r0 * H * 0.22 * (1 - 0.8 * nn.fs)); f.ids.push(nn.i);
        at = nn; el -= bendStep * (s > m * 0.2 ? 1 : 0.2);
      }
    }
    // the trunk's radius: a swollen base (bottle palms more), leaf scars as rings, the crownshaft's bulge
    const r0 = P.r0 * H, top = apex.z;
    for (const n of nodes) {
      if (n.order !== 0) continue;
      const h = n.z / Math.max(1e-6, top);
      let r = r0 * (1 + P.swell * Math.exp(-h * 5) + 0.12 * Math.exp(-n.z / (0.03 * H)));
      if (P.shaft && n.z > top - P.shaft * H) r *= 1.12;
      if (n.scar) r *= 1 + P.scar;
      n.fixR = r; n.r = r;
    }
    for (const n of nodes) if (n.order) n.r = n.fixR;
    return finish(P, t0, S, nodes, [], years, light);
  }

  // ── the result: live nodes only (sotree's format), leaf spots, LOD steps tuned to the chain's targets ─────────────────────
  function finish(P, t0, S, all, shedSegs, years, light) {
    const map = new Int32Array(all.length).fill(-1), nodes = [];
    for (const n of all) if (n.alive) { map[n.i] = nodes.length; nodes.push(n); }
    const out = nodes.map((n, i) => ({ x: n.x, y: n.y, z: n.z, d: n.d, parent: n.parent >= 0 ? map[n.parent] : -1, main: n.main >= 0 ? map[n.main] : -1, lat: n.lat.map((c) => map[c]).filter((c) => c >= 0),
      order: n.order, r: n.r, born: n.born, q: light(n.x, n.y, n.z), v: n.vv || 0, i, frond: n.frond, fs: n.fs, term: n.term }));
    for (const n of out) if (n.main >= 0 && out[n.main].parent !== n.i) n.main = -1;   // (a continuation whose link died)
    const H = P.H, natH = out.reduce((m, n) => Math.max(m, n.z), 0);
    const T = { nodes: out, H, p: P, years, natH, spots: null, LOD: null, debug: { shade: S, shed: shedSegs } };
    T.spots = spots(T); if (SO) T.LOD = tuneLOD(T);
    T.ms = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
    return T;
  }

  // leaves where the light is: lit shoot ends and young lit wood (broadleaf: this year's and last year's; conifers keep needles for years); palms' leaflets
  function spots(T) {
    const P = T.p, H = T.H, N = T.nodes, out = [], up = { x: 0, y: 0, z: 1 };
    for (const n of N) {
      if (n.frond) {   // a frond: leaflets both sides (a feather palm) or one fan at the petiole's end
        if (P.fan) { if (n.fs === 1) out.push({ n, k: P.leaflets, frame: fanFrame(n, P) }); continue; }
        if (n.fs < 0.25) continue;
        out.push({ n, k: P.leaflets * 2, frame: leafletFrame(n, N, P) }); continue;
      }
      // (every live shoot end flushes leaves each spring — at its height limit too, without growing; young wood keeps its short shoots)
      const end = n.main < 0 && !n.lat.length; if ((!end && T.years - n.born >= P.leafYears) || n.q < P.leafMin) continue;
      const k = Math.round(P.leaves * Math.sqrt(n.q) * (end ? 1 : P.leafInner));
      if (k > 0) out.push(P.phyllo === 'whorl' && n.order > 0 ? { n, k, frame: sprayFrame(n, P) } : { n, k });
    }
    return out;
  }
  // a conifer's needle spray: cards lying along the shoot, nearly level
  const sprayFrame = (n, P) => (i, Rl, size) => {
    const d = n.d, u = norm(-d.y, d.x, 0), s = size * (0.7 + 0.6 * Rl()), back = Rl() * P.seg * P.H, side = (Rl() - 0.5) * 0.8;
    const ax = norm(d.x + u.x * side, d.y + u.y * side, d.z * 0.4), w = norm(-ax.y, ax.x, (Rl() - 0.5) * 0.3);
    return { c: { x: n.x - d.x * back + (Rl() - 0.5) * s * 0.4, y: n.y - d.y * back + (Rl() - 0.5) * s * 0.4, z: n.z - d.z * back + (Rl() - 0.5) * s * 0.3 }, a: { x: ax.x * s * 1.6, y: ax.y * s * 1.6, z: ax.z * s * 1.6 }, b: { x: w.x * s, y: w.y * s, z: w.z * s } };
  };
  // a feather palm's leaflets: pairs off the rachis, angled forward, in a shallow V, shorter towards both ends
  const leafletFrame = (n, N, P) => (i, Rl, size) => {
    const pa = N[n.parent], t = norm(n.x - pa.x, n.y - pa.y, n.z - pa.z), side = i % 2 ? 1 : -1, f = ((i >> 1) + 0.5) / (P.leaflets);
    const u = norm(-t.y, t.x, 0), L = size * 2.2 * Math.sin(Math.PI * Math.min(1, n.fs * 0.85 + 0.1)) * (0.85 + 0.3 * Rl());
    const dir = norm(t.x * 0.55 + u.x * side, t.y * 0.55 + u.y * side, t.z * 0.55 - 0.35 + (Rl() - 0.5) * 0.2), w = crs(dir, t);
    const c0 = { x: pa.x + (n.x - pa.x) * f, y: pa.y + (n.y - pa.y) * f, z: pa.z + (n.z - pa.z) * f };
    return { c: { x: c0.x + dir.x * L * 0.5, y: c0.y + dir.y * L * 0.5, z: c0.z + dir.z * L * 0.5 }, a: { x: dir.x * L, y: dir.y * L, z: dir.z * L }, b: { x: w.x * L * 0.16, y: w.y * L * 0.16, z: w.z * L * 0.16 } };
  };
  // a fan leaf: segments radiating from the petiole's end over ±80°, in a plane facing up and out
  const fanFrame = (n, P) => (i, Rl, size) => {
    const t = n.d, u = norm(-t.y, t.x, 0), a = ((i + 0.5) / P.leaflets - 0.5) * 2.8, L = size * 3 * (0.85 + 0.2 * Rl());
    const dir = norm(t.x * Math.cos(a) + u.x * Math.sin(a), t.y * Math.cos(a) + u.y * Math.sin(a), t.z * Math.cos(a) + 0.25 - 0.15 * Math.abs(a)), w = crs(dir, { x: 0, y: 0, z: 1 });
    return { c: { x: n.x + dir.x * L * 0.5, y: n.y + dir.y * L * 0.5, z: n.z + dir.z * L * 0.5 }, a: { x: dir.x * L, y: dir.y * L, z: dir.z * L }, b: { x: w.x * L * 0.12, y: w.y * L * 0.12, z: w.z * L * 0.12 + 0.02 * L } };
  };

  // LOD steps per plant: level 1 ≈ 30 % of level 0's triangles, level 2 ≈ 6 % (tests/test_lodchain.js targets): thin twigs dropped, fewer bigger cards
  function tuneLOD(T) {
    const tris = (L, lod) => { T.LOD = L; const p = SO.plan(T, lod); return p.barkTris + p.leafTris; };
    const L = [{ sides: 1, drop: 0, cards: 1, size: 1 }, { sides: 0.6, drop: 1.6, cards: 0.3, size: 1.8 }, { sides: 0.4, drop: 4, cards: 0.06, size: 3.6 }];
    const t0 = tris(L, 0);
    // (level 1: the largest twig drop that keeps ≥ 15 % — a plant of thin stems (a shrub) would lose everything at once — then fewer, bigger cards, then fewer sides)
    let keep = 1.2; for (const dr of [1.2, 1.6, 2.2, 3, 3.6, 4.5, 5.5, 7]) { L[1].drop = dr; const r = tris(L, 1) / t0; if (r < 0.15) break; keep = dr; if (r <= 0.34) break; }
    L[1].drop = keep;
    for (const cf of [0.3, 0.24, 0.18, 0.13]) { L[1].cards = cf; L[1].size = 1.8 * Math.sqrt(0.3 / cf); const r = tris(L, 1) / t0; if (r <= 0.34) break; }
    if (tris(L, 1) / t0 > 0.4) L[1].sides = 0.4;
    let k2 = L[1].drop; for (const dr of [4, 6, 9, 14, 22, 40].filter((x) => x >= k2)) { L[2].drop = dr; L[2].sides = dr > 9 ? 0.3 : 0.4; const r = tris(L, 2) / t0; if (r < 0.02) break; k2 = dr; if (r <= 0.065) break; }   // (never an empty level: the plant must not vanish)
    L[2].drop = k2; L[2].sides = k2 > 9 ? 0.3 : 0.4;
    for (const rg of [2, 3, 4]) { if (tris(L, 2) / t0 <= 0.065) break; L[2].ring = rg; }   // (a clump of equal culms: no twigs to drop, so fewer rings along them)
    for (const cf of [0.06, 0.045, 0.03]) { L[2].cards = cf; L[2].size = 3.6 * Math.sqrt(0.06 / cf); if (tris(L, 2) / t0 <= 0.065) break; }
    return L;
  }

  // ── trunk numbers from the skeleton (not from sparse bark vertices) ───────────────────────────────────────────────────────
  function dbh(T, at) {
    const N = T.nodes, z = at || 1.3, r0 = N.find((k) => k.parent < 0); let n = r0, best = null;
    while (n) { if (n.z >= z) { best = n; break; } let t = null; for (const c of [n.main, ...n.lat]) if (c >= 0 && (!t || N[c].r > t.r)) t = N[c]; n = t; }   // (the trunk = the thickest path)
    if (!best) return { dbh: 0, flare: 0 };
    const P = T.p, fl = 1 + P.flare * Math.exp(-0.1 / (0.025 * T.H));
    return { dbh: 2 * best.r, flare: +(fl * r0.r / best.r).toFixed(2) };
  }

  const api = { grow, mesh: SO && SO.mesh, plan: SO && SO.plan, metrics: SO && SO.metrics, dbh, params, DEF, PRESETS: PRE.SPECIES, HABITS: PRE.HABITS, D26, rng };
  root.PlantGrow = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
