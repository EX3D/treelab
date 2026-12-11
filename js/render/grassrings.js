/* ─── render/grassrings.js — STATELESS grass: one tile of blades repeated round the camera in screen-space rings, placed, thinned and culled on the GPU. window.GrassRings
 *
 *   Why (owner 2026-11-27, after measuring an open WebGPU lawn demo against render/grass.js on the same RTX 5090: the same GPU time
 *   for 5 × our near density, ~4 draws to our 480, no CPU work per frame): a system that keeps NO state between frames can be
 *   sandboxed, tested without a GPU and carried to another renderer. Lab: dev/grass-lab/ · tests: node dev/test.js grassrings.
 *   Not loaded by the app yet — the lab measures it first (dev/grass-lab/inapp.js puts it in the studio's own frame).
 *   TILE    N = density × tile² blade roots in a unit square in a PROGRESSIVE blue-noise order (best candidate, toroidal): the first n
 *           are an even thinning of the tile for every n, so the LOD is a prefix — nothing pops but the last blade's size.
 *   COPIES  the ground is a grid of world-anchored cells; each cell is a COPY of the tile, turned (× 4), flipped and shifted by its
 *           cell hash, so the repeat never lines up. A blade's looks (height, lean, facing, colour) hash cell + rank, not the tile.
 *   RINGS   square rings of copies round the eye's cell (Chebyshev distance a ≤ c < b), each `ratio` (√2) wider than the last. A ring
 *           draws, per copy, the blades its NEAREST copy can need: per = N × share(dmin). SCREEN SPACE (owner 2026-11-12):
 *           share(d) = min(1, (d0 / d)²), d0 = fpx / (pitchPx × √density) — blades stay `pitchPx` pixels apart on screen whatever the
 *           resolution or lens; a blade fades out under `endPx` pixels tall. The shader thins each blade by its own distance (rank vs
 *           N × share) and widens the survivors (1 / √share) so the cover holds; segments per ring by the blade's height in pixels.
 *   CULL    on the CPU, per ring, ≤ 4 RECTANGLES of copies: the ring's square minus its hole, cut to the box of the view frustum's
 *           footprint on the ground slab — nothing behind the camera or inside the inner ring is submitted (the demo's whole square
 *           grid of copies spends most of its vertices on blades it then culls). The shader culls the rest per blade.
 *   COST    plan(P, view) is a pure function (P.keep / P.segsAt / P.reach / P.fixedN: a caller's own LOD; P.bounds / P.slab: the lawn's box
 *           and height range — render/grassringlive.js)
 *           — and the very one the draws use: rings, rects, instances, vertices, draws. Over
 *           `maxInstances` the pitch widens (instances ∝ 1 / pitch²) — a budget that does not depend on the resolution.
 *   FIELD   the lawn as a texture over a world box: R 0 = no grass · G dryness · B clump (height × 0.35 + B × 1.6) · A hue drift —
 *           the layout of render/grassfield.js's field map.
 *   API     DEF · hash · tile(n, seed) · params(p) · viewOf(camera, heightPx) · plan(P, view) · place(P, cell, rank) (JS twin of the
 *           shader's root) · create(THREE, { params, field, box }) → { group, uniforms, update(camera, heightPx, t) → plan, set(p),
 *           setField(tex, box), dispose() } · GLSL { vertex, fragment, common }
 */
(function (root) {
  'use strict';
  const GOLD = 0x9E3779B9, CX = 0x8da6b343, CZ = 0xd8163841, OFF = 1048576, TW = 64;
  const DEF = {
    density: 40000,      // blades / m² where the share is 1
    tile: 0.25,          // m, a copy's side (N = density × tile²)
    pitchPx: 2,          // on-screen spacing of the blades beyond d0 (px)
    endPx: 1.5,          // a blade under this many pixels tall has faded out (fade from 2 ×)
    ratio: Math.SQRT2,   // each ring this much wider than the last (overhead ≈ 4 (r² − 1) / 8 ln r: √2 → 1.44)
    height: 0.06,        // m, a blade before clump / random
    width: 0.003,        // m, at the root
    maxWiden: 4,         // the survivors of a thinned sward widen up to this
    maxInstances: 6e6,   // blades submitted per frame, all rings (over it: the pitch widens)
    maxRings: 12,
    segPx: [48, 14],     // a blade this many px tall (at its ring's nearest copy) gets 4 segments, then 2, else 1
    seed: 1,
    ground: 0,           // m, the lawn's top (flat; relief: a height field later)
    clumpMax: 1.95,      // the field's tallest clump (0.35 + 1.6)
  };

  // ── the hash: lowbias32, the same u32 maths as the GLSL (and render/grassfield.js) ──
  function hash(x) {
    x >>>= 0; x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
    return x >>> 0;
  }
  const cellHash = (cx, cz, seed) => hash((Math.imul(cx + OFF, CX) ^ Math.imul(cz + OFF, CZ) ^ seed) >>> 0);

  // ── the tile: n points in [0, 1)², progressive blue noise (Mitchell's best candidate, 12 candidates, toroidal, grid-accelerated) ──
  const TILES = new Map();
  function tile(n, seed) {
    n = Math.max(1, n | 0); seed = (seed | 0) >>> 0;
    const key = n + ':' + seed; if (TILES.has(key)) return TILES.get(key);
    const out = new Float32Array(n * 2), G = Math.max(1, Math.floor(Math.sqrt(n / 2))), cells = Array.from({ length: G * G }, () => []);
    let s = hash(seed ^ 0x5bd1e995);
    const rnd = () => { s = hash((s + GOLD) >>> 0); return s / 4294967296; };
    const wrap = (i) => ((i % G) + G) % G, rMax = (G >> 1) + 1;
    function nearest(x, y) {
      const cx = Math.floor(x * G), cy = Math.floor(y * G);
      let best = Infinity;
      for (let r = 0; r <= rMax; r++) {
        if (r > 0) { const lim = (r - 1) / G; if (best <= lim * lim) break; }
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          for (const j of cells[wrap(cy + dy) * G + wrap(cx + dx)]) {
            let ex = Math.abs(x - out[2 * j]), ey = Math.abs(y - out[2 * j + 1]);
            if (ex > 0.5) ex = 1 - ex; if (ey > 0.5) ey = 1 - ey;
            const d = ex * ex + ey * ey; if (d < best) best = d;
          }
        }
      }
      return best;
    }
    for (let i = 0; i < n; i++) {
      let bx = 0, by = 0, bd = -1;
      for (let c = 0, k = i ? 12 : 1; c < k; c++) {
        const x = rnd(), y = rnd(), d = i ? nearest(x, y) : 1;
        if (d > bd) { bd = d; bx = x; by = y; }
      }
      out[2 * i] = bx; out[2 * i + 1] = by;
      cells[Math.min(G - 1, Math.floor(by * G)) * G + Math.min(G - 1, Math.floor(bx * G))].push(i);
    }
    TILES.set(key, out);
    return out;
  }

  function params(p) {
    const P = Object.assign({}, DEF, p || {});
    P.N = P.fixedN || Math.max(16, Math.min(TW * 256, Math.round(P.density * P.tile * P.tile)));
    return P;
  }

  // ── the camera as plain numbers: eye, the 4 corner rays (forward depth 1), pixels per radian ──
  function viewOf(camera, heightPx) {
    camera.updateMatrixWorld();
    const m = camera.matrixWorld.elements, tY = Math.tan(camera.fov * Math.PI / 360), tX = tY * camera.aspect, corners = [];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corners.push([m[0] * sx * tX + m[4] * sy * tY - m[8], m[1] * sx * tX + m[5] * sy * tY - m[9], m[2] * sx * tX + m[6] * sy * tY - m[10]]);
    }
    return { eye: [m[12], m[13], m[14]], corners, fpx: heightPx / 2 / tY };
  }

  // the box (x0, z0, x1, z1) of the view pyramid (apex = eye, base at depth D) cut by the slab y0 ≤ y ≤ y1 — null when they miss
  function footprint(view, D, y0, y1) {
    const e = view.eye, V = [e], pts = [];
    for (const c of view.corners) V.push([e[0] + c[0] * D, e[1] + c[1] * D, e[2] + c[2] * D]);
    const inS = (p) => p[1] >= y0 && p[1] <= y1;
    for (const p of V) if (inS(p)) pts.push(p);
    const edges = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [2, 3], [3, 4], [4, 1]];
    for (const [i, j] of edges) {
      const a = V[i], b = V[j];
      for (const y of [y0, y1]) {
        const da = a[1] - y, db = b[1] - y;
        if ((da < 0) !== (db < 0) && da !== db) { const t = da / (da - db); pts.push([a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]); }
      }
    }
    if (!pts.length) return null;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
    return [x0, z0, x1, z1];
  }

  // a ring's copies: the square [-b+1, b) minus the hole [-a+1, a), cut to F (half-open, in cells from the eye's) → ≤ 4 [x0, z0, w, h]
  function rects(a, b, F) {
    const X0 = Math.max(F[0], -b + 1), Z0 = Math.max(F[1], -b + 1), X1 = Math.min(F[2], b), Z1 = Math.min(F[3], b), out = [];
    const add = (x0, z0, x1, z1) => { if (x1 > x0 && z1 > z0) out.push([x0, z0, x1 - x0, z1 - z0]); };
    if (X1 <= X0 || Z1 <= Z0) return out;
    if (a <= 0) { add(X0, Z0, X1, Z1); return out; }
    const h0 = -a + 1, h1 = a;
    add(X0, Math.max(Z0, h1), X1, Z1);                                   // beyond the hole in +z
    add(X0, Z0, X1, Math.min(Z1, h0));                                   // beyond it in −z
    add(X0, Math.max(Z0, h0), Math.min(X1, h0), Math.min(Z1, h1));       // beside it in −x
    add(Math.max(X0, h1), Math.max(Z0, h0), X1, Math.min(Z1, h1));       // beside it in +x
    return out;
  }

  const shareAt = (P, d0, d) => Math.min(1, (d0 / d) * (d0 / d));
  const fadeAt = (P, fpx, H, d) => { const px = H * fpx / d, t = Math.max(0, Math.min(1, (px - P.endPx) / P.endPx)); return t * t * (3 - 2 * t); };
  const vertsOf = (segs) => 2 * segs + 1;   // (this module's own blade; a caller's tuft has its own count)

  // ── the plan: everything a frame draws, from plain numbers (the cost model IS the draw) ──
  function plan(P, view, pitch) {
    if (!P.N) P = params(P);
    pitch = pitch || P.pitchPx;
    const T = P.tile, N = P.N, fpx = view.fpx, e = view.eye;
    const d0 = fpx / (pitch * Math.sqrt(P.density)), Hmax = P.height * 1.3 * P.clumpMax, dEnd = P.reach != null ? P.reach : Hmax * fpx / P.endPx;
    // (a caller's own LOD — render/grass.js tufts: P.keep(d) = the share its shader keeps at d, P.segsAt(d) = the segments, P.reach = where it ends)
    const keepAt = P.keep || ((d) => shareAt(P, d0, d) * fadeAt(P, fpx, Hmax, d));
    // (P.slab [lo, hi] m: the ground's height range — a terrain's relief; P.bounds [x0, z0, x1, z1] m: the lawn — no cell off it is submitted)
    const m = Hmax + 0.1, lo = P.slab ? P.slab[0] - m : P.ground - m, hi = P.slab ? P.slab[1] + Hmax + m : P.ground + Hmax + m;
    const hEye = P.slab ? Math.max(0, e[1] - (P.slab[1] + Hmax), P.slab[0] - e[1]) : Math.abs(e[1] - P.ground);
    const ex = Math.floor(e[0] / T), ez = Math.floor(e[2] / T);
    const out = { d0, dEnd, pitch, N, eyeTile: [ex, ez], rings: [], instances: 0, verts: 0, tris: 0, draws: 0, footprint: null };
    let fb = footprint(view, dEnd + m + (P.slab ? P.slab[1] - P.slab[0] : 0), lo, hi);
    if (fb && P.bounds) { const B = P.bounds; fb = [Math.max(fb[0], B[0] - m), Math.max(fb[1], B[1] - m), Math.min(fb[2], B[2] + m), Math.min(fb[3], B[3] + m)]; if (fb[2] <= fb[0] || fb[3] <= fb[1]) fb = null; }
    if (!fb) return out;
    out.footprint = fb;
    const F = [Math.floor((fb[0] - m) / T) - ex, Math.floor((fb[1] - m) / T) - ez, Math.ceil((fb[2] + m) / T) - ex, Math.ceil((fb[3] + m) / T) - ez];
    let a = 0, b = Math.max(2, Math.ceil(Math.max(d0, 2 * T) / T));
    for (let k = 0; k < P.maxRings; k++) {
      const near = Math.max(0, (a - 1) * T), dmin = Math.max(0.05, Math.hypot(near, hEye));
      if (near > dEnd) break;
      // (a caller's keep may RISE outwards — cards fading in: the ring's count covers its whole span, near, middle and far corner)
      const dfar = Math.hypot(b * T * Math.SQRT2, hEye), per = Math.min(N, Math.ceil(N * (P.keep ? Math.max(keepAt(dmin), keepAt((dmin + dfar) / 2), keepAt(dfar)) : keepAt(dmin))));
      if (per <= 0) { if (!P.keep) break; a = b; b = Math.max(a + 1, Math.ceil(a * P.ratio)); continue; }   // (a caller's keep may start further out: cards)
      const hpx = P.height * fpx / dmin, segs = P.segsAt ? P.segsAt(dmin) : hpx >= P.segPx[0] ? 4 : hpx >= P.segPx[1] ? 2 : 1;
      const R = rects(a, b, F), cells = R.reduce((s, r) => s + r[2] * r[3], 0);
      if (cells) {
        const inst = cells * per;
        out.rings.push({ a, b, dmin, per, segs, rects: R, cells, instances: inst, verts: inst * vertsOf(segs) });
        out.instances += inst; out.verts += inst * vertsOf(segs); out.tris += inst * (2 * segs - 1); out.draws++;
      }
      a = b; b = Math.max(a + 1, Math.ceil(a * P.ratio));
    }
    if (!P.keep && out.instances > P.maxInstances && pitch < P.pitchPx * 64) return plan(P, view, pitch * Math.sqrt(out.instances / P.maxInstances) * 1.02);
    return out;
  }

  // ── the JS twin of the shader's root: cell [cx, cz] (world cells), rank → { x, z, ch, s } ──
  function place(P, cell, rank) {
    if (!P.N) P = params(P);
    const tl = tile(P.N, P.seed), ch = cellHash(cell[0], cell[1], P.seed >>> 0);
    let x = tl[2 * rank], y = tl[2 * rank + 1];
    if (ch & 4) x = 1 - x;
    const rot = ch & 3;
    if (rot === 1) [x, y] = [1 - y, x]; else if (rot === 2) [x, y] = [1 - x, 1 - y]; else if (rot === 3) [x, y] = [y, 1 - x];
    const fr = (v) => v - Math.floor(v);
    x = fr(x + ((ch >>> 8) & 255) / 256); y = fr(y + ((ch >>> 16) & 255) / 256);
    return { x: (cell[0] + x) * P.tile, z: (cell[1] + y) * P.tile, ch, s: hash((ch ^ Math.imul(rank, GOLD)) >>> 0) };
  }

  // ── GLSL (WebGL2 / GLSL ES 3.0 through three.js ShaderMaterial) ──
  const COMMON = `
uint grHash(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float grR(inout uint s) { s = grHash(s + 0x9E3779B9u); return float(s >> 8) * (1.0 / 16777216.0); }
vec3 grTone(vec3 c) { c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14); return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }
`;
  const VERTEX = `
precision highp float;
precision highp int;
#define GR_TW ${TW}
uniform highp sampler2D grTile;
uniform sampler2D grField;
uniform ivec4 grRect[4];
uniform ivec4 grPre;
uniform ivec4 grRing;
uniform int grSeed;
uniform vec4 grEye;
uniform vec4 grLod;
uniform vec4 grShape;
uniform vec4 grFieldBox;
uniform vec4 grWind;
uniform vec4 grMisc;
varying vec3 vN;
varying vec3 vCol;
varying vec3 vW;
varying float vT;
varying float vAO;
${COMMON}
void grCull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vN = vec3(0.0, 1.0, 0.0); vCol = vec3(0.0); vW = vec3(0.0); vT = 0.0; vAO = 0.0; }
void main() {
  int per = grRing.x;
  int copy = gl_InstanceID / per;
  int rank = gl_InstanceID - copy * per;
  int r = copy < grPre.x ? 0 : (copy < grPre.y ? 1 : (copy < grPre.z ? 2 : 3));
  int base = r == 0 ? 0 : (r == 1 ? grPre.x : (r == 2 ? grPre.y : grPre.z));
  ivec4 R = grRect[r];
  int k = copy - base;
  ivec2 cell = grRing.zw + ivec2(R.x + k % R.z, R.y + k / R.z);
  uint ch = grHash((uint(cell.x + ${OFF}) * 0x${CX.toString(16)}u) ^ (uint(cell.y + ${OFF}) * 0x${CZ.toString(16)}u) ^ uint(grSeed));
  vec2 p = texelFetch(grTile, ivec2(rank % GR_TW, rank / GR_TW), 0).xy;
  if ((ch & 4u) != 0u) p.x = 1.0 - p.x;
  uint rot = ch & 3u;
  p = rot == 1u ? vec2(1.0 - p.y, p.x) : (rot == 2u ? vec2(1.0) - p : (rot == 3u ? vec2(p.y, 1.0 - p.x) : p));
  p = fract(p + vec2(float((ch >> 8) & 255u), float((ch >> 16) & 255u)) * (1.0 / 256.0));
  vec2 rt = (vec2(cell) + p) * grShape.z;
  vec3 R3 = vec3(rt.x, grMisc.x, rt.y);
  vec2 fu = (rt - grFieldBox.xy) * grFieldBox.zw;
  vec4 f = (fu.x >= 0.0 && fu.y >= 0.0 && fu.x < 1.0 && fu.y < 1.0) ? textureLod(grField, fu, 0.0) : vec4(0.0);
  float d = max(distance(R3, grEye.xyz), 0.05);
  float sh = min(1.0, (grLod.x / d) * (grLod.x / d));
  uint s = grHash(ch ^ (uint(rank) * 0x9E3779B9u));
  float r1 = grR(s), r2 = grR(s), r3 = grR(s), r4 = grR(s), r5 = grR(s), r6 = grR(s), r7 = grR(s);
  float H = grShape.x * (0.35 + f.b * 1.6) * (r1 < 0.05 ? 1.3 : 0.75 + 0.5 * r6);
  float fade = smoothstep(grLod.z, 2.0 * grLod.z, H * grLod.y / d);
  float dens = (f.r > 0.0 && r7 >= f.g * 0.45) ? 1.0 : 0.0;
  float shrink = clamp(sh * fade * dens * grShape.w - float(rank), 0.0, 1.0);
  if (shrink <= 0.0) { grCull(); return; }
  vec4 cc = projectionMatrix * viewMatrix * vec4(R3 + vec3(0.0, H * 0.5, 0.0), 1.0);
  float rad = H * max(projectionMatrix[0][0], projectionMatrix[1][1]);
  if (cc.w < -H || abs(cc.x) > cc.w + rad || abs(cc.y) > cc.w + rad) { grCull(); return; }
  float widen = min(grLod.w, inversesqrt(max(sh, 1e-4)));
  H *= mix(0.4, 1.0, shrink);
  float W = grShape.y * widen * shrink;
  float face = r2 * 6.2831853, la = r3 * 6.2831853;
  vec2 bend = vec2(cos(la), sin(la)) * (0.12 + 0.38 * r4);
  float ph = grEye.w * grWind.w + dot(rt, grWind.xy) * 0.7 + r6 * 1.7;
  bend += grWind.xy * (grWind.z * (0.55 + 0.45 * sin(ph)) * (0.7 + 0.3 * sin(ph * 2.7 + 1.3)));
  float t = position.y, side = position.x, bl = dot(bend, bend);
  vec3 across = vec3(cos(face), 0.0, sin(face)), bd = vec3(bend.x, 0.0, bend.y);
  vec3 c = R3 + vec3(0.0, H * t * (1.0 - 0.35 * bl * t), 0.0) + bd * (H * t * t);
  vec3 tang = normalize(vec3(0.0, H * (1.0 - 0.7 * bl * t), 0.0) + bd * (2.0 * H * t));
  vec3 pos = c + across * (side * W * (1.0 - 0.8 * t) * 0.5);
  vN = normalize(cross(across, tang) + across * side * 0.4);
  float dry = clamp(f.g * 1.2 + (r5 - 0.5) * 0.3, 0.0, 1.0);
  vec3 col = mix(mix(vec3(0.16, 0.34, 0.06), vec3(0.10, 0.24, 0.04), r6), vec3(0.50, 0.44, 0.22), dry * dry);
  vCol = col * (0.85 + 0.3 * r1) * (vec3(1.0) + (f.a * 2.0 - 1.0) * vec3(0.10, 0.04, -0.12));
  vW = pos; vT = t;
  vAO = mix(0.25 + 0.5 * (1.0 - sh), 1.0, pow(t, 0.8));
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}
`;
  const FRAGMENT = `
precision highp float;
uniform vec4 grEye;
uniform vec4 grMisc;
uniform vec3 grSun;
uniform vec3 grSunCol;
uniform vec3 grSkyCol;
uniform vec3 grGndCol;
uniform float grK;
varying vec3 vN;
varying vec3 vCol;
varying vec3 vW;
varying float vT;
varying float vAO;
${COMMON}
void main() {
  vec3 n = normalize(vN), V = normalize(grEye.xyz - vW);
  if (dot(n, V) < 0.0) n = -n;
  float ao = vAO, ndl = max(dot(n, grSun), 0.0);
  vec3 amb = mix(grGndCol, grSkyCol, 0.5 + 0.5 * n.y);
  float back = pow(max(dot(-V, grSun), 0.0), 3.0) * 0.6 + 0.2;
  vec3 c = vCol * (amb * ao + grSunCol * (ndl * ao * ao + back * vT * 0.5 * ao));
  c += grSunCol * pow(max(dot(reflect(-grSun, n), V), 0.0), 24.0) * 0.06 * ao;
  if (grMisc.z > 0.0) c = mix(c, 0.5 + 0.5 * cos(6.2831853 * (grK * 0.17 + vec3(0.0, 0.33, 0.67))), 0.6);
  gl_FragColor = vec4(grTone(c), 1.0);
}
`;

  // ── the draws: one instanced mesh per ring, no instance buffers (gl_InstanceID), uniforms only ──
  function bladeGeo(THREE, segs) {
    const pos = [], idx = [];
    for (let j = 0; j < segs; j++) pos.push(-1, j / segs, 0, 1, j / segs, 0);
    pos.push(0, 1, 0);
    for (let j = 0; j < segs; j++) {
      const a = 2 * j, tip = 2 * segs;
      if (j < segs - 1) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else idx.push(a, a + 1, tip);
    }
    return { pos: new THREE.Float32BufferAttribute(pos, 3), index: new THREE.Uint16BufferAttribute(idx, 1) };
  }

  function create(THREE, o) {
    o = o || {};
    let P = params(o.params);
    const V3 = (x, y, z) => ({ value: new THREE.Vector3(x, y, z) }), V4 = () => ({ value: new THREE.Vector4() });
    const blank = new THREE.DataTexture(new Uint8Array([255, 0, 128, 128]), 1, 1); blank.needsUpdate = true;
    const U = {
      grTile: { value: null }, grField: { value: o.field || blank }, grSeed: { value: P.seed | 0 },
      grEye: V4(), grLod: V4(), grShape: V4(), grWind: { value: new THREE.Vector4(1, 0, 0, 0) }, grMisc: V4(),
      grFieldBox: { value: new THREE.Vector4(-1e5, -1e5, 5e-6, 5e-6) },
      grSun: V3(0.45, 0.62, 0.64), grSunCol: V3(2.6, 2.45, 2.2), grSkyCol: V3(0.35, 0.45, 0.6), grGndCol: V3(0.12, 0.13, 0.06),
    };
    if (o.box) U.grFieldBox.value.set(o.box[0], o.box[1], 1 / o.box[2], 1 / o.box[3]);
    U.grSun.value.normalize();
    let tileTex = null;
    function makeTile() {
      if (tileTex) tileTex.dispose();
      const tl = tile(P.N, P.seed), th = Math.ceil(P.N / TW), data = new Float32Array(TW * th * 2);
      data.set(tl);
      tileTex = new THREE.DataTexture(data, TW, th, THREE.RGFormat, THREE.FloatType);
      tileTex.minFilter = tileTex.magFilter = THREE.NearestFilter; tileTex.needsUpdate = true;
      U.grTile.value = tileTex;
    }
    makeTile();
    const base = { 1: bladeGeo(THREE, 1), 2: bladeGeo(THREE, 2), 4: bladeGeo(THREE, 4) };
    const group = new THREE.Group(); group.name = 'GrassRings';
    const slots = [];
    for (let k = 0; k < 16; k++) {
      const own = { grRect: { value: new Int32Array(16) }, grPre: { value: new Int32Array(4) }, grRing: { value: new Int32Array(4) }, grK: { value: k } };
      const mat = new THREE.ShaderMaterial({ uniforms: Object.assign({}, U, own), vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide });
      const geos = {};
      for (const sg of [1, 2, 4]) { const g = new THREE.InstancedBufferGeometry(); g.setIndex(base[sg].index); g.setAttribute('position', base[sg].pos); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9); geos[sg] = g; }
      const mesh = new THREE.Mesh(geos[1], mat); mesh.frustumCulled = false; mesh.visible = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = -1;
      group.add(mesh); slots.push({ mesh, own, geos });
    }
    let last = null;
    function update(camera, heightPx, t) {
      const view = viewOf(camera, heightPx), pl = plan(P, view);
      U.grEye.value.set(view.eye[0], view.eye[1], view.eye[2], t || 0);
      U.grLod.value.set(pl.d0, view.fpx, P.endPx, P.maxWiden);
      U.grShape.value.set(P.height, P.width, P.tile, P.N);
      U.grMisc.value.x = P.ground;
      for (let k = 0; k < slots.length; k++) {
        const S = slots[k], ring = pl.rings[k];
        if (!ring) { S.mesh.visible = false; continue; }
        const rc = S.own.grRect.value, pre = S.own.grPre.value; rc.fill(0);
        let acc = 0;
        for (let i = 0; i < 4; i++) { const q = ring.rects[i]; if (q) { rc.set(q, i * 4); acc += q[2] * q[3]; } pre[i] = q ? acc : 1 << 30; }
        S.own.grRing.value.set([ring.per, ring.segs, pl.eyeTile[0], pl.eyeTile[1]]);
        S.mesh.geometry = S.geos[ring.segs]; S.mesh.geometry.instanceCount = ring.instances; S.mesh.visible = true;
      }
      last = pl;
      return pl;
    }
    function set(p) { const n0 = P.N, s0 = P.seed; P = params(Object.assign({}, P, p)); U.grSeed.value = P.seed | 0; if (P.N !== n0 || P.seed !== s0) makeTile(); return P; }
    function setField(tex, box) { U.grField.value = tex || blank; if (box) U.grFieldBox.value.set(box[0], box[1], 1 / box[2], 1 / box[3]); }
    function dispose() { if (tileTex) tileTex.dispose(); blank.dispose(); for (const S of slots) { S.mesh.material.dispose(); for (const g of Object.values(S.geos)) g.dispose(); } group.clear(); }
    const api = { group, uniforms: U, update, set, setField, dispose, get params() { return P; }, get plan() { return last; } };
    if (root.MemLedger && root.MemLedger.register) root.MemLedger.register('grass rings', () => ({ heap: P.N * 8 + (tileTex ? TW * Math.ceil(P.N / TW) * 8 : 0) }));
    return api;
  }

  root.GrassRings = { DEF, hash, cellHash, tile, params, viewOf, footprint, rects, plan, place, vertsOf, create, GLSL: { vertex: VERTEX, fragment: FRAGMENT, common: COMMON } };
})(typeof window !== 'undefined' ? window : globalThis);
