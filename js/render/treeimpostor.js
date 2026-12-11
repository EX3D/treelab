/* ─── render/treeimpostor.js — far trees and scatter plants as baked view-grid impostors (one quad each). window.TreeImpostor
 *
 *   Per tree SHAPE (species, height, seed, season, density … + its materials: TREES.shape's keys) a small offscreen renderer of its
 *   own photographs the real geometry (level 'trees.impLevel', the live materials: photographed leaves, bark, crown tint) from N × N
 *   directions on a HEMI-OCTAHEDRAL grid (the upper hemisphere folded into a square: foliage needs side views more than views from
 *   below) into two atlases of N × N frames, each 'trees.impRes' px:
 *     albedo  rgb = the surface colour (sRGB), a = coverage
 *     normal  rg = the surface normal in the plant's frame (octahedral 2D), b = depth along the frame's view (the bounding sphere
 *             −R…R → 0…1), a = coverage
 *   then empty texels are filled with their neighbours' colour (so mip maps don't darken the leaves' edges).
 *   Drawing (the live Fast view, WebGL): ONE quad per plant facing the camera, a MeshStandardMaterial patched so it lights, shadows
 *   and fogs like the rest. The vertex picks the grid cell around the view direction and its 3 frames with barycentric weights; the
 *   fragment reprojects each frame by its depth (one parallax step: the ray through the pixel meets the frame's surface where its depth
 *   says) and blends the 3 by weight × coverage — no ghosting between frames, no snap when the view moves. Alpha-tested: its shadow
 *   (a depth twin, the frames seen from the sun) follows the crown. No wind on impostors (they are far).
 *   The SWITCH is a dither crossfade over 'trees.impBand' (a fraction of 'trees.impDist' below it): the geometry level discards the
 *   screen pixels that the impostor keeps (one interleaved-noise threshold, complementary) — no pop, no transparency sorting.
 *   Bakes run one shape a tick, after the shape's photos have arrived; until a shape is baked its plants keep their geometry.
 *   A cache of baked shapes within 'trees.impMB' (least recently used out first; a shape over budget stays geometry).
 *   The path tracer never sees impostors (render/treelod.js traceGroup uses real levels).
 *   COMPRESSED (2026-12-06, docs/ROADMAP-impostors.md): where the live view reads DXT5 (desktop WebGL 2 + s3tc + s3tc_srgb) the two atlases
 *   are block-compressed off the page (render/impatlas.js in render/impatlasworker.js): 1 byte a texel instead of 4, a quarter of the
 *   memory, so the budget holds 4 × the shapes (a shape over it stays GEOMETRY). The normal atlas then carries depth in its alpha
 *   (the precise block) and coverage is read from the albedo's alpha (define IMP_BC). Quality 'trees.impCompress' (on; false = RGBA8).
 *   Memory ledger 'impostors' (render/memledger.js).
 *   FRAMES CROPPED TO THE PLANT (2026-12-06, docs/ROADMAP-impostors.md §11): each frame's camera was the bounding sphere's square (±R) —
 *   a tree seen from the side fills ~0.6 × 1 of it, from above ~0.6 × 0.6: ~90 % of the atlas empty. Now each frame photographs the
 *   plant's own projected box (+ 2.5 texels): frameRects → 4 bytes a frame (its edges, rounded OUTWARD to 1/255 of R, so the bake and
 *   the draw use the very same rectangle), an N × N texture the vertex reads (no new varyings: the rectangle is an affine map of the
 *   frame's coordinates and their parallax terms); a point outside a frame's rectangle has no coverage there. Same atlas, more texels
 *   on the plant. Quality 'trees.impCrop' (on; false = the full square, as before).
 *   A SHAPE'S OWN GRID (2026-12-07): shapeRec(…, { grid }) — a grass tuft (model/grassplants.js) is photographed on three quarters of the grid: 56 %
 *   of the memory a shape (the frames keep their size: it switches at the same size on screen as a tree).
 *   Pure parts (node tests, test_treeimpostor): octaEncode / octaDecode / frameDir / frameBasis / cellOf / frameUV / frameRects / rectOf / makeCache.
 */
(function (root) {
  'use strict';
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  const webgl = (THREE) => !!(THREE && THREE.WebGLRenderer && !THREE.WebGPURenderer);
  const on = (THREE) => !!Q('trees.imp', true) && webgl(THREE) && typeof document !== 'undefined';

  // ── the grid: hemi-octahedral (z up, the plant's frame) ─────────────────────────────────────────────────────────
  // a direction (z ≥ 0; below the horizon folds onto it) → (u, v) in −1…1: |x|+|y|+|z| = 1, then turned 45° so the hemisphere fills the square
  function octaEncode(d) {
    const x = d[0], y = d[1], z = Math.max(0, d[2]), s = Math.abs(x) + Math.abs(y) + z || 1, a = x / s, b = y / s;
    return [a + b, a - b];
  }
  function octaDecode(u, v) {
    const a = (u + v) / 2, b = (u - v) / 2, z = Math.max(0, 1 - Math.abs(a) - Math.abs(b)), L = Math.hypot(a, b, z) || 1;
    return [a / L, b / L, z / L];
  }
  // frame (i, j) of N × N: its view direction (from the plant towards the camera)
  const frameDir = (i, j, N) => octaDecode(-1 + 2 * i / (N - 1), -1 + 2 * j / (N - 1));
  // the frame's image axes: T (right), B (up) — B = the plant's up seen from F (straight above: +y); T = B × F (three's lookAt)
  function frameBasis(F) {
    let B = [-F[0] * F[2], -F[1] * F[2], 1 - F[2] * F[2]], L = Math.hypot(B[0], B[1], B[2]);
    if (L < 1e-4) { B = [0, 1, 0]; L = 1; }
    B = [B[0] / L, B[1] / L, B[2] / L];
    const T = [B[1] * F[2] - B[2] * F[1], B[2] * F[0] - B[0] * F[2], B[0] * F[1] - B[1] * F[0]];
    return { T, B };
  }
  // the view direction → the 3 frames around it and their weights (they sum to 1)
  function cellOf(d, N) {
    const uv = octaEncode(d), M = N - 1;
    const gx = Math.min(M - 1e-4, Math.max(0, (uv[0] * 0.5 + 0.5) * M)), gy = Math.min(M - 1e-4, Math.max(0, (uv[1] * 0.5 + 0.5) * M));
    const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
    if (fx + fy < 1) return { frames: [[i, j], [i + 1, j], [i, j + 1]], w: [1 - fx - fy, fx, fy] };
    return { frames: [[i + 1, j + 1], [i + 1, j], [i, j + 1]], w: [fx + fy - 1, 1 - fy, 1 - fx] };
  }
  // a point of the plant (its frame, relative to the sphere's centre C, radius R) in frame (i, j): (u, v) 0…1 inside the frame,
  // depth −1…1 (towards that frame's camera); atlas = the atlas's (u, v)
  function frameUV(P, C, R, i, j, N) {
    const F = frameDir(i, j, N), { T, B } = frameBasis(F), q = [P[0] - C[0], P[1] - C[1], P[2] - C[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const u = dot(q, T) / R * 0.5 + 0.5, v = dot(q, B) / R * 0.5 + 0.5;
    return { u, v, depth: dot(q, F) / R, atlas: [(i + u) / N, (j + v) / N] };
  }
  // each frame's rectangle (FRAMES CROPPED above): pts = the plant's points (x, y, z flat), C / R its sphere, pad = how far the bake may
  // push a surface out (the trunk's widening) → Uint8Array(N × N × 4): u0, v0, u1, v1 (−1…1 of R → 0…255, rounded outward), frame k = j × N + i
  function frameRects(pts, C, R, N, res, pad, full) {
    const out = new Uint8Array(N * N * 4), lo = (x) => Math.max(0, Math.floor((x + 1) / 2 * 255)), hi = (x) => Math.min(255, Math.ceil((x + 1) / 2 * 255));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = (j * N + i) * 4;
      if (full || !pts || pts.length < 3) { out[k] = 0; out[k + 1] = 0; out[k + 2] = 255; out[k + 3] = 255; continue; }
      const F = frameDir(i, j, N), { T, B } = frameBasis(F);
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (let p = 0; p + 2 < pts.length; p += 3) {
        const x = pts[p] - C[0], y = pts[p + 1] - C[1], z = pts[p + 2] - C[2], u = (x * T[0] + y * T[1] + z * T[2]) / R, v = (x * B[0] + y * B[1] + z * B[2]) / R;
        if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
      }
      // (2.5 texels of the cropped frame + the widening: the dilation and the bilinear filter read a little past the edge)
      const mu = 2.5 * Math.max(0.02, u1 - u0) / res + (pad || 0) / R, mv = 2.5 * Math.max(0.02, v1 - v0) / res + (pad || 0) / R;
      out[k] = lo(u0 - mu); out[k + 1] = lo(v0 - mv); out[k + 2] = Math.max(out[k] + 2, hi(u1 + mu)); out[k + 3] = Math.max(out[k + 1] + 2, hi(v1 + mv));
    }
    return out;
  }
  // frame (i, j)'s rectangle in R units (exactly the shader's decode): [u0, v0, u1, v1]
  const rectOf = (bytes, i, j, N) => { const k = (j * N + i) * 4; return [bytes[k] / 255 * 2 - 1, bytes[k + 1] / 255 * 2 - 1, bytes[k + 2] / 255 * 2 - 1, bytes[k + 3] / 255 * 2 - 1]; };

  // ── bake bookkeeping: shapes → records, one bake a step, a memory budget (least recently used out first) ─────────────
  // makeCache({ mb: () => budget MB, bake(rec) → true | false | 'wait' (textures not in yet) | 'pending' (read back, not arrived) }) — rec = { key, state: queued | ready | failed, mb, gen, ... }
  function makeCache(o) {
    const recs = new Map(), queue = [];
    let gen = 0;
    // the memory baked shapes hold — and the shapes queued for a bake reserve theirs (a first build asks for all of them at once)
    const used = () => { let s = 0; for (const r of recs.values()) if (r.state !== 'failed') s += r.mb || 0; return s; };
    const evict = (need, keepGen) => {                      // free room for `need` MB: the oldest generations first, never this build's
      const list = [...recs.values()].filter((r) => r.state !== 'failed' && r.gen < keepGen).sort((a, b) => a.gen - b.gen);
      while (used() + need > o.mb() && list.length) { const r = list.shift(); if (o.drop) o.drop(r); recs.delete(r.key); }
      return used() + need <= o.mb();
    };
    return {
      recs, queue,
      // a new build of the trees (objects()): what it asks for is "this generation"
      begin() { return ++gen; },
      // the record of a shape, made (and queued) on first ask; null = no room in the budget
      want(key, make, mbOf) {
        let r = recs.get(key);
        if (r) { r.gen = gen; return r.state === 'failed' ? null : r; }
        const mb = mbOf ? mbOf() : 0;
        if (used() + mb > o.mb() && !evict(mb, gen)) return null;
        r = Object.assign({ key, state: 'queued', mb, gen, tries: 0 }, make ? make() : {});
        recs.set(key, r); queue.push(r);
        return r;
      },
      // bake the next queued shape → the record, or null when nothing is waiting
      step() {
        while (queue.length) {
          const r = queue.shift();
          if (recs.get(r.key) !== r || r.state !== 'queued') continue;
          let ok; try { ok = o.bake(r); } catch (e) { ok = false; r.error = String((e && e.message) || e); }
          if (ok === 'pending') { queue.unshift(r); return r; }             // (its atlases on their way back from the GPU: looked at again next tick)
          if (ok === 'wait' && ++r.tries < (o.maxTries || 60)) { queue.push(r); return r; }
          r.state = ok === true ? 'ready' : 'failed';
          return r;
        }
        return null;
      },
      used, clear() { for (const r of recs.values()) if (o.drop) o.drop(r); recs.clear(); queue.length = 0; },
    };
  }

  // ── GLSL: the grid, the 3 frames, the blend ────────────────────────────────────────────────────────────────────
  const GLSL_GRID = `
  vec2 impOctEnc(vec3 d) { d.z = max(d.z, 0.0); float s = abs(d.x) + abs(d.y) + d.z; vec2 a = d.xy / max(s, 1e-5); return vec2(a.x + a.y, a.x - a.y); }
  vec3 impOctDec(vec2 uv) { vec2 a = vec2(uv.x + uv.y, uv.x - uv.y) * 0.5; return normalize(vec3(a, max(0.0, 1.0 - abs(a.x) - abs(a.y)))); }
  vec3 impFrameDir(vec2 ij) { return impOctDec(-1.0 + 2.0 * ij / (uImpN - 1.0)); }
  void impBasis(vec3 F, out vec3 T, out vec3 B) { B = vec3(-F.x * F.z, -F.y * F.z, 1.0 - F.z * F.z); float L = length(B); B = L < 1e-4 ? vec3(0.0, 1.0, 0.0) : B / L; T = cross(B, F); }`;
  // full-sphere octahedral normal encoding (the normals of a frame point anywhere)
  const GLSL_NRM = `
  vec2 impNEnc(vec3 n) { n /= (abs(n.x) + abs(n.y) + abs(n.z)); vec2 p = n.xy; if (n.z < 0.0) p = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0); return p; }
  vec3 impNDec(vec2 p) { vec3 n = vec3(p, 1.0 - abs(p.x) - abs(p.y)); if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0); return normalize(n); }`;
  const GLSL_HASH = 'float impHash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }';
  // the vertex part: camera direction in the plant's frame (the plant's frame is the world turned: (x, y, z) ↔ world (x, z, −y)),
  // the quad, the 3 frames and per frame: (u, v) in the frame + parallax (dot(V,T)/dot(V,F), dot(V,B)/dot(V,F)) and the plane's depth
  const VERT_HEAD = `uniform vec3 uImpC; uniform float uImpR; uniform float uImpN; uniform sampler2D uImpRect;
  vec4 impRect(vec2 ij) { vec4 r = texture2D(uImpRect, (ij + 0.5) / uImpN) * 2.0 - 1.0; return vec4((r.xy + r.zw) * 0.5, max(vec2(1e-3), (r.zw - r.xy) * 0.5)); }
  varying vec2 vImpYaw; varying vec4 vImpA; varying vec4 vImpB; varying vec4 vImpC; varying vec3 vImpI; varying vec3 vImpJ; varying vec3 vImpZ; varying vec3 vImpW; varying float vImpD; varying vec3 vImpK; varying vec3 vImpP; varying vec3 vImpV; varying vec3 vImpPW; varying vec3 vImpTW; varying float vImpDz; varying float vImpF;
  #ifdef IMP_INST
  attribute vec2 aImpB; uniform float uImpS;
  #endif
  ${GLSL_GRID}`;
  const VERT_MAIN = `
  #ifdef USE_INSTANCING
    mat4 impM = modelMatrix * instanceMatrix;                         // (a wood's plant: render/treebatch.js, one draw per shape)
  #else
    mat4 impM = modelMatrix;
  #endif
    vec3 impCW = (impM * vec4(uImpC, 1.0)).xyz;
    bool impOrtho = projectionMatrix[3][3] > 0.5;
    vec3 impVW = impOrtho ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : cameraPosition - impCW;
  #ifdef USE_INSTANCING
    vec2 impYaw = normalize(instanceMatrix[0].xy + vec2(1e-9, 0.0));   // (the plant's OWN TURN about its trunk, 2026-12-10: the view and the light go into its frame — a turned plant shows the photograph of the side that faces the eye; its size is the matrix's)
  #else
    vec2 impYaw = vec2(1.0, 0.0);
  #endif
    vImpYaw = impYaw;
    vec3 impV = normalize(vec3(impVW.x, -impVW.z, impVW.y)); impV = vec3(impYaw.x * impV.x + impYaw.y * impV.y, impYaw.x * impV.y - impYaw.y * impV.x, impV.z);
    vec3 impRt = cross(vec3(0.0, 0.0, 1.0), impV); impRt = length(impRt) < 1e-4 ? vec3(1.0, 0.0, 0.0) : normalize(impRt);
    vec3 impUp = cross(impV, impRt);
    vec3 impQ = (position.x * impRt + position.y * impUp) * uImpR, impP = uImpC + impQ;
    vImpD = distance(cameraPosition, impM[3].xyz); vImpP = impQ / uImpR; vImpV = impV;
    {
      float M = uImpN - 1.0; vec2 g = clamp((impOctEnc(impV) * 0.5 + 0.5) * M, vec2(0.0), vec2(M - 1e-3)); vec2 c = floor(g), f = g - c;
      vec2 a, b, e; vec3 w;
      if (f.x + f.y < 1.0) { a = c; b = c + vec2(1.0, 0.0); e = c + vec2(0.0, 1.0); w = vec3(1.0 - f.x - f.y, f.x, f.y); }
      else { a = c + vec2(1.0); b = c + vec2(1.0, 0.0); e = c + vec2(0.0, 1.0); w = vec3(f.x + f.y - 1.0, 1.0 - f.y, 1.0 - f.x); }
      vImpI = vec3(a.x, b.x, e.x); vImpJ = vec3(a.y, b.y, e.y); vImpW = w;
      vec3 F, T, B; float k;
      F = impFrameDir(a); impBasis(F, T, B); k = 1.0 / max(0.2, dot(impV, F)); vImpA = vec4(dot(impQ, T), dot(impQ, B), dot(impV, T) * k, dot(impV, B) * k); vImpZ.x = dot(impQ, F); vImpK.x = k;
      F = impFrameDir(b); impBasis(F, T, B); k = 1.0 / max(0.2, dot(impV, F)); vImpB = vec4(dot(impQ, T), dot(impQ, B), dot(impV, T) * k, dot(impV, B) * k); vImpZ.y = dot(impQ, F); vImpK.y = k;
      F = impFrameDir(e); impBasis(F, T, B); k = 1.0 / max(0.2, dot(impV, F)); vImpC = vec4(dot(impQ, T), dot(impQ, B), dot(impV, T) * k, dot(impV, B) * k); vImpZ.z = dot(impQ, F); vImpK.z = k;
      vImpA.xy /= uImpR; vImpB.xy /= uImpR; vImpC.xy /= uImpR; vImpZ /= uImpR;
      // each frame's own rectangle (FRAMES CROPPED): centre + half size → the frame's coordinates and its parallax per unit of depth
      vec4 r = impRect(a); vImpA.xy = (vImpA.xy - r.xy) / r.zw; vImpA.zw /= r.zw;
      r = impRect(b); vImpB.xy = (vImpB.xy - r.xy) / r.zw; vImpB.zw /= r.zw;
      r = impRect(e); vImpC.xy = (vImpC.xy - r.xy) / r.zw; vImpC.zw /= r.zw;
    }
    { float impSc = length(impM[0].xyz) * uImpR; vImpPW = (impM * vec4(impP, 1.0)).xyz; vImpTW = normalize(impVW) * impSc; vImpDz = impOrtho ? 0.5 * projectionMatrix[2][2] * impSc : 0.0;
      vImpF = 1.0;
  #ifdef IMP_INST
      vImpF = clamp((vImpD / max(uImpS, 1e-4) - aImpB.x) / max(1e-3, aImpB.y - aImpB.x), 0.0, 1.0);
      if (vImpF < 1.0 && !impOrtho) { float impRw = impSc, impDd = max(vImpD, impRw * 1.5); impP = uImpC + impQ * ((impDd - impRw) / impDd) + impV * uImpR; }
  #endif
    }`;
  // the fragment part: per frame one parallax step on its depth, then the blend — or, 'trees.impMarch' > 0 (uImpMarch.x steps), the DEPTH
  // MARCH: the eye's ray walked through each frame's depth from the near side to the far (uv(s) = l + (s − z) · parallax), the first place
  // it goes behind the frame's surface by no more than uImpMarch.y (a leaf is a sheet, not a solid: a ray that passes BEHIND one goes on),
  // refined by halving; the three hits blended, the nearest to the eye favoured by uImpSharp (frames that saw different leaves do not
  // ghost). uImpMarch.z = a debug view: 1 albedo · 2 normal · 3 depth of the hit · 4 the frames' weights · 5 coverage.
  // IMP_FLAT (the shadow's depth material): always the one step.
  // SELF-SHADOW (uImpSh.x > 0, with the march): the photograph taken from nearest the SUN is the plant's own shadow map — the hit's place
  // (vImpP + vImpV · the hit's distance) laid into it: behind that photograph's surface by more than uImpSh.y = in the crown's shade
  // (4 taps, uImpSh.z texels apart). The sun turns, the shade turns with it: nothing baked for one sun.
  const FRAG_HEAD = `uniform vec3 uImpMarch; uniform float uImpSharp; uniform vec3 uImpSh; uniform vec2 uImpShB; uniform sampler2D uImpRect; vec4 impDbg; float impTau = -9.0;
  uniform sampler2D uImpAlb; uniform sampler2D uImpNrm; uniform float uImpN; uniform float uImpRes; uniform vec2 uImpFade; uniform float uImpCut;
  varying vec2 vImpYaw; varying vec4 vImpA; varying vec4 vImpB; varying vec4 vImpC; varying vec3 vImpI; varying vec3 vImpJ; varying vec3 vImpZ; varying vec3 vImpW; varying float vImpD; varying vec3 vImpK; varying vec3 vImpP; varying vec3 vImpV; varying vec3 vImpPW; varying vec3 vImpTW; varying float vImpDz; varying float vImpF;
  ${GLSL_NRM}
  ${GLSL_HASH}
  ${GLSL_GRID}
  vec2 impAt(vec2 ij, vec2 l) { float h = 0.5 / uImpRes; return (ij + clamp(l, vec2(h), vec2(1.0 - h))) / uImpN; }
  float impTauK = 0.0;
  void impFrame(vec2 ij, vec4 f, float z, float kf, float w, inout vec4 acc, inout vec3 nacc) {
    vec2 l = f.xy * 0.5 + 0.5;
    if (any(lessThan(l, vec2(0.0))) || any(greaterThan(l, vec2(1.0)))) return;   // (outside the frame's rectangle: none of the plant there)
    vec4 n0 = texture2D(uImpNrm, impAt(ij, l));
  #ifdef IMP_BC
    float s = texture2D(uImpAlb, impAt(ij, l)).a > 0.5 ? n0.a * 2.0 - 1.0 : z;   // (DXT5: depth in the alpha block, coverage in the albedo's)
  #else
    float s = n0.a > 0.5 ? n0.b * 2.0 - 1.0 : z;                         // empty: no shift
  #endif
    l -= clamp((z - s) * 0.5 * f.zw, vec2(-0.25), vec2(0.25));            // the ray meets the frame's surface at its depth
    if (any(lessThan(l, vec2(0.0))) || any(greaterThan(l, vec2(1.0)))) return;
    vec4 c = texture2D(uImpAlb, impAt(ij, l)); vec4 n = texture2D(uImpNrm, impAt(ij, l));
    float k = w * c.a; acc += vec4(c.rgb * k, k); nacc += impNDec(n.rg * 2.0 - 1.0) * k; impTauK += k * (s - z) * kf;
  }
  #if __VERSION__ >= 300
    #define IMP_LOD0(t, uv) textureLod(t, uv, 0.0)
    #define IMP_GRAD(t, uv, dx, dy) textureGrad(t, uv, dx, dy)
  #else
    #define IMP_LOD0(t, uv) texture2D(t, uv)
    #define IMP_GRAD(t, uv, dx, dy) texture2D(t, uv)
  #endif
  float impDepthAt(vec2 ij, vec2 l, out float cov) {
    l = (floor(l * uImpRes) + 0.5) / uImpRes;                           // (the texel's own depth: between a near leaf and a far one there is no surface)
    vec4 n0 = IMP_LOD0(uImpNrm, impAt(ij, l));
  #ifdef IMP_BC
    cov = IMP_LOD0(uImpAlb, impAt(ij, l)).a; return n0.a * 2.0 - 1.0;
  #else
    cov = n0.a; return n0.b * 2.0 - 1.0;
  #endif
  }
  bool impTrace(vec2 ij, vec4 f, float z, float kf, out vec2 l, out float tau) {
    vec2 l0 = f.xy * 0.5 + 0.5, g = 0.5 * f.zw; l = l0; tau = -9.0;
    float n = uImpMarch.x, ds = 2.0 / n, th = max(uImpMarch.y, ds * 1.01), sA = 1.0, sB = -1.0; bool hit = false;
    for (int i = 0; i < 48; i++) {
      if (float(i) >= n) break;
      float s = 1.0 - (float(i) + 1.0) * ds; vec2 p = l0 + (s - z) * g;
      if (all(greaterThanEqual(p, vec2(0.0))) && all(lessThanEqual(p, vec2(1.0)))) {
        float cov; float d = impDepthAt(ij, p, cov);
        if (cov > 0.5 && d >= s && d - s <= th) { sB = s; hit = true; break; }
      }
      sA = s;
    }
    if (!hit) return false;
    for (int j = 0; j < 4; j++) {
      float sm = 0.5 * (sA + sB); vec2 p = l0 + (sm - z) * g; float cov; float d = impDepthAt(ij, p, cov);
      if (cov > 0.5 && d >= sm && d - sm <= th) sB = sm; else sA = sm;
    }
    l = clamp(l0 + (sB - z) * g, vec2(0.0), vec2(1.0)); tau = (sB - z) * kf; return true;
  }
  void impTake(vec2 ij, vec2 l, vec2 l0, float w, inout vec4 acc, inout vec3 nacc) {
    vec2 uv = impAt(ij, l), u0 = impAt(ij, l0), dx = dFdx(u0) * 0.6, dy = dFdy(u0) * 0.6;   // (the mip of the frame's own footprint, a little finer: a far crown keeps its grain)
    vec4 c = IMP_GRAD(uImpAlb, uv, dx, dy); vec4 n = IMP_GRAD(uImpNrm, uv, dx, dy);
    float k = w * c.a; acc += vec4(c.rgb * k, k); nacc += impNDec(n.rg * 2.0 - 1.0) * k;
  }
  float impSample(out vec3 col, out vec3 nrm) {
    vec4 acc = vec4(0.0); vec3 nacc = vec3(0.0); impDbg = vec4(0.0);
  #ifndef IMP_FLAT
    if (uImpMarch.x > 0.5) {
      vec2 la, lb, lc; float ta, tb, tc;
      bool ha = impTrace(vec2(vImpI.x, vImpJ.x), vImpA, vImpZ.x, vImpK.x, la, ta);
      bool hb = impTrace(vec2(vImpI.y, vImpJ.y), vImpB, vImpZ.y, vImpK.y, lb, tb);
      bool hc = impTrace(vec2(vImpI.z, vImpJ.z), vImpC, vImpZ.z, vImpK.z, lc, tc);
      vec3 w = vec3(ha ? vImpW.x : 0.0, hb ? vImpW.y : 0.0, hc ? vImpW.z : 0.0); float w0 = w.x + w.y + w.z, tn = max(ta, max(tb, tc));
      if (uImpSharp > 0.0 && w0 > 0.0) { w *= exp(-(vec3(tn) - vec3(ta, tb, tc)) * uImpSharp); w *= w0 / max(w.x + w.y + w.z, 1e-5); }
      impTake(vec2(vImpI.x, vImpJ.x), la, vImpA.xy * 0.5 + 0.5, w.x, acc, nacc);
      impTake(vec2(vImpI.y, vImpJ.y), lb, vImpB.xy * 0.5 + 0.5, w.y, acc, nacc);
      impTake(vec2(vImpI.z, vImpJ.z), lc, vImpC.xy * 0.5 + 0.5, w.z, acc, nacc);
      impDbg = vec4(w0 > 0.0 ? clamp(tn * 0.5 + 0.5, 0.0, 1.0) : 0.0, w); if (w0 > 0.0) impTau = tn;
      col = acc.rgb / max(acc.a, 1e-4); nrm = normalize(nacc + vec3(0.0, 0.0, 1e-4));
      return acc.a / max(w0, 1e-4) * smoothstep(0.0, 0.15, w0);          // (a hit in ANY photograph is the plant: the others did not see that leaf from where they stood)
    }
  #endif
    impDbg = vec4(0.5, vImpW);
    impFrame(vec2(vImpI.x, vImpJ.x), vImpA, vImpZ.x, vImpK.x, vImpW.x, acc, nacc);
    impFrame(vec2(vImpI.y, vImpJ.y), vImpB, vImpZ.y, vImpK.y, vImpW.y, acc, nacc);
    impFrame(vec2(vImpI.z, vImpJ.z), vImpC, vImpZ.z, vImpK.z, vImpW.z, acc, nacc);
    col = acc.rgb / max(acc.a, 1e-4); nrm = normalize(nacc + vec3(0.0, 0.0, 1e-4)); if (acc.a > 1e-4) impTau = impTauK / acc.a;
    return acc.a;
  }
  float impSunShade(vec3 L) {
    if (uImpSh.x <= 0.0 || impTau < -8.0) return 1.0;
    vec3 P = vImpP + vImpV * impTau; L.z = max(L.z, 0.03); L = normalize(L);
    float M = uImpN - 1.0; vec2 ij = floor(clamp((impOctEnc(L) * 0.5 + 0.5) * M, vec2(0.0), vec2(M)) + 0.5);
    vec3 F = impFrameDir(ij), T, B; impBasis(F, T, B);
    vec4 r = texture2D(uImpRect, (ij + 0.5) / uImpN) * 2.0 - 1.0; vec2 rc = (r.xy + r.zw) * 0.5, rh = max(vec2(1e-3), (r.zw - r.xy) * 0.5);
    vec2 l = ((vec2(dot(P, T), dot(P, B)) - rc) / rh) * 0.5 + 0.5; float zp = dot(P, F) + uImpSh.y, lit = 0.0, e = uImpSh.z / uImpRes;
    for (int i = 0; i < 4; i++) {
      vec2 q = l + e * vec2(i == 0 || i == 3 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0);
      if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)))) { lit += 1.0; continue; }
      float cov; float d = impDepthAt(ij, q, cov); lit += cov > 0.5 && d > zp ? 0.0 : 1.0;
    }
    return mix(1.0, lit * 0.25, uImpSh.x);
  }
  float impFadeT() {
  #ifdef IMP_INST
    return vImpF;
  #elif defined(IMP_NOFADE)
    return 1.0;
  #else
    return clamp((vImpD - uImpFade.x) / max(1e-3, uImpFade.y - uImpFade.x), 0.0, 1.0);
  #endif
  }`;

  // ── the uniforms shared by every impostor and every faded geometry level of one three.js build ───────────────────────
  const FADE = new WeakMap();
  function fadeUniform(THREE) { let u = FADE.get(THREE); if (!u) { u = { value: new THREE.Vector2(1e9, 1e9 + 1) }; FADE.set(THREE, u); } return u; }
  // (U: a shape's own fade (rec.fade) — the switch is screen-space, so it sits at another distance for every tree height; 2026-11-12)
  // a WOOD's plants (render/treebatch.js): each instance carries its own band (aImpB, reference metres); the view's scale is one uniform
  const VIEWK = new WeakMap();
  function viewUniform(THREE) { let u = VIEWK.get(THREE); if (!u) { u = { value: 1 }; VIEWK.set(THREE, u); } return u; }
  function setView(THREE, s) { viewUniform(THREE).value = s > 0 ? s : 1; }
  function setFade(THREE, start, end, U) { (U || fadeUniform(THREE)).value.set(start, Math.max(start + 0.01, end)); }

  // the geometry level just before the impostor: a clone of its (wind-patched) material that discards the pixels the impostor keeps
  const FADED = new WeakMap();
  function fadePatch(THREE, mat, U0) {
    if (!mat || Array.isArray(mat)) return Array.isArray(mat) ? mat.map((m) => fadePatch(THREE, m, U0)) : mat;
    const U = U0 || fadeUniform(THREE);
    let byU = FADED.get(mat); if (!byU) { byU = new Map(); FADED.set(mat, byU); }
    const c = byU.get(U); if (c) return c;
    const m = mat.clone(), prev = mat.onBeforeCompile;
    m.userData = Object.assign({}, mat.userData);                        // (clone() round-trips userData through JSON: keep the depth twin itself)
    if (mat.userData && mat.userData.windDepth) Object.defineProperty(m.userData, 'windDepth', { value: mat.userData.windDepth, enumerable: false, configurable: true, writable: true });
    m.onBeforeCompile = (sh, r) => {
      if (prev) prev.call(m, sh, r);
      sh.uniforms.uImpFade = U;
      sh.vertexShader = 'varying float vImpD;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vImpD = distance(cameraPosition, modelMatrix[3].xyz);');
      sh.fragmentShader = 'uniform vec2 uImpFade;\nvarying float vImpD;\n' + GLSL_HASH + '\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\n if (impHash(gl_FragCoord.xy) < clamp((vImpD - uImpFade.x) / max(1e-3, uImpFade.y - uImpFade.x), 0.0, 1.0)) discard;');
    };
    const key = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
    m.customProgramCacheKey = () => key + '|imp-fade';
    byU.set(U, m);
    return m;
  }

  // ── the impostor's materials (one per shape) ─────────────────────────────────────────────────────────────────────
  function materials(THREE, rec) {
    const U = { uImpC: { value: new THREE.Vector3(rec.C[0], rec.C[1], rec.C[2]) }, uImpR: { value: rec.R }, uImpN: { value: rec.N }, uImpRes: { value: rec.res },
      uImpAlb: { value: rec.alb }, uImpNrm: { value: rec.nrm }, uImpRect: { value: rec.rect }, uImpFade: rec.fade || fadeUniform(THREE), uImpS: viewUniform(THREE), uImpCut: { value: Q('trees.impCut', 0.4) },
      uImpMarch: { value: new THREE.Vector3(Q('trees.impMarch', 0), Q('trees.impThick', 0.15), 0) }, uImpSharp: { value: Q('trees.impSharp', 0) }, uImpSh: { value: new THREE.Vector3(Q('trees.impSelf', 0), Q('trees.impSelfBias', 0.04), 0.75) }, uImpShB: { value: new THREE.Vector2(Q('trees.impShadowBias', 0.3), Q('trees.impSat', 1.2)) } };   // (x: the shadow lookup's lift towards the sun, in crown radii · y: the picture's saturation — mip-averaged leaves read greyer than the leaves, measured ~0.8 on the bench 2026-12-11)
    const vert = (sh, normals) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = VERT_HEAD + '\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', normals ? VERT_MAIN + '\n vec3 objectNormal = impV;' : '#include <beginnormal_vertex>')
        .replace('#include <begin_vertex>', (normals ? '' : VERT_MAIN) + '\n vec3 transformed = impP;');
    };
    // tone: the real crowns shade themselves (leaves in the shadow of leaves) where a baked card cannot — measured on Farnsworth at a
    // 40 m switch the cards read ~8 % brighter than the geometry they replace
    const tone = Q('trees.impTone', 1);   // (was 0.92 while the picture had no shade of its own; it now reads the sun's map at its true depth — measured against the geometry on the bench, 2026-12-11)
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(tone, tone, tone), roughness: Q('trees.impRough', 0.78), metalness: 0, side: THREE.FrontSide });
    mat.shadowSide = THREE.DoubleSide; mat.userData.nsOff = true;       // (the near shadow maps are looked up per pixel of the sheet: the same slab — the sun's map, at the lifted place, is its shadow)
    mat.onBeforeCompile = (sh) => {
      vert(sh, true);
      // THE SCENE'S SHADOW AT THE PIXEL'S TRUE PLACE (2026-12-11, owner: "the impostors look nothing like the real deal"): the sheet is
      // flat, the crown is not — looked up on the sheet, half of every crown lay in the plant's own cast shadow (a dark slab with a straight
      // edge) and nothing shaded leaf by leaf. Each pixel knows its depth in the crown (impTau): the sun's map is read THERE, and the
      // impostor casts from there too (the depth material below) — leaves shade leaves through the same map the geometry uses.
      sh.fragmentShader = FRAG_HEAD + '\n' + sh.fragmentShader
        .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
#ifndef EX_DSM_DECLARED
  uniform highp mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
  #define EX_DSM_DECLARED
#endif
  vec4 impShC[ NUM_DIR_LIGHT_SHADOWS ];
  void impShFill() {
    for (int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i++) impShC[ i ] = vDirectionalShadowCoord[ i ];
    if (impTau > -8.0) { mat4 m = directionalShadowMatrix[ 0 ]; vec3 sd = -normalize(vec3(m[ 0 ][ 2 ], m[ 1 ][ 2 ], m[ 2 ][ 2 ]));
      impShC[ 0 ] = m * vec4(vImpPW + vImpTW * impTau + sd * (uImpShB.x * length(vImpTW)), 1.0); }
  }
  #define vDirectionalShadowCoord impShC
#endif`)
        .replace('#include <map_fragment>', `vec3 impCol, impNrm; float impA = impSample(impCol, impNrm);
          if (impA < uImpCut || impHash(gl_FragCoord.xy) >= impFadeT()) discard;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          impShFill();
#endif
          diffuseColor.rgb *= max(vec3(0.0), mix(vec3(dot(impCol, vec3(0.299, 0.587, 0.114))), impCol, uImpShB.y));`)
        // the baked normal (plant frame) → world (x, z, −y) → view
        .replace('#include <normal_fragment_maps>', '{ vec3 impNw = vec3(vImpYaw.x * impNrm.x - vImpYaw.y * impNrm.y, vImpYaw.y * impNrm.x + vImpYaw.x * impNrm.y, impNrm.z); normal = normalize(mat3(viewMatrix) * vec3(impNw.x, impNw.z, -impNw.y)); }')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\n { vec3 impLw = directionalLights[ 0 ].direction * mat3(viewMatrix); vec3 impLp = vec3(impLw.x, -impLw.z, impLw.y); float impS = impSunShade(vec3(vImpYaw.x * impLp.x + vImpYaw.y * impLp.y, vImpYaw.x * impLp.y - vImpYaw.y * impLp.x, impLp.z)); reflectedLight.directDiffuse *= impS; reflectedLight.directSpecular *= impS; }\n#endif')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n if (uImpMarch.z > 0.5) gl_FragColor = vec4(uImpMarch.z < 1.5 ? impCol : uImpMarch.z < 2.5 ? impNrm * 0.5 + 0.5 : uImpMarch.z < 3.5 ? vec3(impDbg.x) : uImpMarch.z < 4.5 ? impDbg.yzw : vec3(impA), 1.0);');
    };
    mat.customProgramCacheKey = function () { return 'tree-impostor8' + (this.defines && this.defines.IMP_BC !== undefined ? '-bc' : ''); };
    // its shadow: the frames seen from the sun (the shadow camera's own direction), cut out by coverage — no fade (the sun sees one)
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    depth.onBeforeCompile = (sh) => {
      vert(sh, false);
      sh.fragmentShader = '#define IMP_FLAT\n' + FRAG_HEAD + '\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', 'vec3 impCol, impNrm; if (impSample(impCol, impNrm) < uImpCut) discard;')
        .replace('float fragCoordZ = 0.5 * vHighPrecisionZW[0] / vHighPrecisionZW[1] + 0.5;', 'float fragCoordZ = 0.5 * vHighPrecisionZW[0] / vHighPrecisionZW[1] + 0.5; if (impTau > -8.0) { fragCoordZ = clamp(fragCoordZ + impTau * vImpDz, 0.0, 1.0); gl_FragDepth = fragCoordZ; } else gl_FragDepth = fragCoordZ;');   // (the shadow is cast from the crown's own depth, not from the flat sheet)
    };
    depth.customProgramCacheKey = function () { return 'tree-impostor-depth2' + (this.defines && this.defines.IMP_BC !== undefined ? '-bc' : ''); };
    return { mat, depth, U };
  }
  // the quad: 4 corners (the vertex shader turns it to the camera); its bounds = the plant's sphere (culling)
  function quad(THREE, rec) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(rec.C[0], rec.C[1], rec.C[2]), rec.R);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(rec.C[0] - rec.R, rec.C[1] - rec.R, rec.C[2] - rec.R), new THREE.Vector3(rec.C[0] + rec.R, rec.C[1] + rec.R, rec.C[2] + rec.R));
    return g;
  }

  // ── the bake: the shape's level group (still: no wind) photographed N × N times ───────────────────────────────────────
  let BR = null, BRtimer = 0;                               // the bake renderer (one, kept while bakes come; dropped 120 s after the last)
  function bakeRenderer(THREE) {
    // (2026-11-26: was 5 s — every new burst of bakes made a new context and compiled its shaders again, waiting for the driver: 0.2–1.9 s
    //  stalls on the cottage's first visit; a context + a dozen small programs is cheap to keep)
    clearTimeout(BRtimer); BRtimer = setTimeout(() => { if (BR) { if (BR.warm) BR.warm.mats.forEach((m) => m.dispose()); BR.r.dispose(); if (BR.r.forceContextLoss) BR.r.forceContextLoss(); BR = null; } }, Q('trees.impKeepMs', 120000));
    if (BR && BR.THREE === THREE) return BR.r;
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const r = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: false, preserveDrawingBuffer: false, premultipliedAlpha: false });
    r.setPixelRatio(1); r.autoClear = false;
    if ('outputColorSpace' in r) r.outputColorSpace = THREE.LinearSRGBColorSpace || 'srgb-linear';
    BR = { THREE, r };
    return r;
  }
  // TRUNKS NEVER VANISH (owner 2026-11-22, the floating palm crowns): a solid part (trunk, stalk — not a cut-out leaf card) is pushed out
  // along its normals by `widen` for the photograph only, as far as it is thinner than 'trees.impTrunkPx' (1.5) frame pixels: a 0.3 m palm
  // trunk in a 48-px frame of a 20 m palm was < 1 px — missed by the bake, the crown floating. The live geometry is never touched.
  const BAKE_VERT = `uniform mat3 uvT; uniform float widen; varying vec3 vN; varying vec3 vP; varying vec2 vUv; varying vec3 vC;
    #ifdef HAS_COL
    attribute vec3 color;
    #endif
    void main() { vN = normal; vec3 pos = position + (widen > 0.0 ? normalize(normal) * widen : vec3(0.0)); vP = pos;
      #ifdef HAS_UV
      vUv = (uvT * vec3(uv, 1.0)).xy;
      #else
      vUv = vec2(0.5);
      #endif
      #ifdef HAS_COL
      vC = color;
      #else
      vC = vec3(1.0);
      #endif
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0); }`;
  const BAKE_FRAG = `uniform sampler2D map; uniform float hasMap; uniform float alphaT; uniform float mode; uniform vec3 col; uniform vec3 C; uniform vec3 F; uniform float R;
    varying vec3 vN; varying vec3 vP; varying vec2 vUv; varying vec3 vC;
    ${GLSL_NRM}
    void main() {
      vec4 t = hasMap > 0.5 ? texture2D(map, vUv) : vec4(1.0);
      if (t.a < alphaT) discard;
      if (mode < 0.5) { vec3 a = clamp(t.rgb * col * vC, 0.0, 1.0); gl_FragColor = vec4(pow(a, vec3(1.0 / 2.2)), 1.0); }
      else { vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0); gl_FragColor = vec4(impNEnc(n) * 0.5 + 0.5, clamp(dot(vP - C, F) / R * 0.5 + 0.5, 0.0, 1.0), 1.0); }
    }`;
  // empty texels take the mean of their filled neighbours inside the same frame (coverage stays 0): mip maps keep the colour
  const DILATE_FRAG = `uniform sampler2D src; uniform vec2 px; uniform float res; varying vec2 vUv;
    void main() { vec4 c = texture2D(src, vUv); if (c.a > 0.0) { gl_FragColor = c; return; }
      vec2 cell = floor(vUv / px / res); vec3 s = vec3(0.0); float n = 0.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 q = vUv + vec2(float(x), float(y)) * px; if (floor(q / px / res) != cell) continue;
        vec4 o = texture2D(src, q); float k = o.a > 0.0 ? 1.0 : (dot(o.rgb, vec3(1.0)) > 0.0 ? 0.5 : 0.0); s += o.rgb * k; n += k; }
      gl_FragColor = vec4(n > 0.0 ? s / n : vec3(0.0), 0.0); }`;

  // every texture the shape's materials need, loaded? (photos arrive late; a bake waits for them)
  function texturesReady(group) {
    let ok = true;
    group.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { const t = m && m.map; if (t && !(t.image && (t.image.width || t.image.naturalWidth || (t.image.data && t.image.width)))) ok = false; } });
    return ok;
  }
  // the bounding sphere of a group's geometry (its own frame): the box's centre, the farthest vertex
  function sphereOf(group) {
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const each = (fn) => group.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) fn(p.getX(i), p.getY(i), p.getZ(i)); });
    each((x, y, z) => { lo = [Math.min(lo[0], x), Math.min(lo[1], y), Math.min(lo[2], z)]; hi = [Math.max(hi[0], x), Math.max(hi[1], y), Math.max(hi[2], z)]; });
    const C = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]; let R = 1e-3;   // (was 1: every plant under 2 m — a tuft, a fern, a dandelion — was photographed as a speck in the middle of a 2 m frame)
    each((x, y, z) => { R = Math.max(R, Math.hypot(x - C[0], y - C[1], z - C[2])); });
    return { C, R: R * 1.02 };
  }

  // a tube's mean radius: its surface area over 2π × its length (the longest side of its box) — the trunk's girth without its rings
  function meanRadius(g) {
    const P = g.attributes.position, I = g.index; if (!P || !P.array) return Infinity;
    const a = P.array, n = I ? I.count : P.count; let area = 0;
    for (let k = 0; k + 2 < n; k += 3) {
      const i0 = (I ? I.getX(k) : k) * 3, i1 = (I ? I.getX(k + 1) : k + 1) * 3, i2 = (I ? I.getX(k + 2) : k + 2) * 3;
      const ux = a[i1] - a[i0], uy = a[i1 + 1] - a[i0 + 1], uz = a[i1 + 2] - a[i0 + 2], vx = a[i2] - a[i0], vy = a[i2 + 1] - a[i0 + 1], vz = a[i2 + 2] - a[i0 + 2];
      area += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    }
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, L = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) || 1;
    return area / (2 * Math.PI * L);
  }
  // ASYNC READBACK (2026-11-26, the cottage walk — docs/PERF-walk-cottage-2026-11-25.md: one bake tick was 3.4 s while the scene loaded —
  // readRenderTargetPixels waits for the GPU to finish everything queued, and during a load that is the live view's shader compiles).
  // WebGL2: each atlas is read into a pixel-pack buffer and a fence set; the bake returns 'pending' and the next ticks only look at the
  // fence (no wait) until the GPU has it. WebGL1: read at once, as before. Quality 'trees.impAsync' (on).
  function readAsync(r, rt, S) {
    const gl = r.getContext(), buf = gl.createBuffer();
    r.setRenderTarget(rt);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf); gl.bufferData(gl.PIXEL_PACK_BUFFER, S * S * 4, gl.STREAM_READ);
    gl.readPixels(0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return buf;
  }
  function takeAsync(r, buf, S) {
    const gl = r.getContext(), px = new Uint8Array(S * S * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(buf);
    return px;
  }
  // THE BAKE'S OWN SHADERS, LINKED IN THE BACKGROUND (2026-11-26, the cottage's first visit: a bake's first draw compiled its programs and
  // waited for the driver — behind the live view's own compiles during a load: 0.2–1.9 s): one material per variant (HAS_UV × HAS_COL ×
  // side) + the dilation, compiled with a render target bound (a bake's pass) and KEPT (their programs stay cached for every bake's own
  // materials of the same key). With KHR_parallel_shader_compile a bake waits ('pending', no try counted) until they have all linked.
  function warmReady(THREE, r) {
    if (!BR || BR.r !== r) return true;
    if (!BR.warm) {
      const mats = [], defs = [{}, { HAS_UV: 1 }, { HAS_COL: 1 }, { HAS_UV: 1, HAS_COL: 1 }];
      const uni = () => ({ map: { value: null }, hasMap: { value: 0 }, uvT: { value: new THREE.Matrix3() }, alphaT: { value: 0 }, mode: { value: 0 }, col: { value: new THREE.Color(1, 1, 1) },
        C: { value: new THREE.Vector3() }, F: { value: new THREE.Vector3() }, R: { value: 1 }, widen: { value: 0 } });
      for (const d of defs) for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) mats.push(new THREE.ShaderMaterial({ defines: Object.assign({}, d), vertexShader: BAKE_VERT, fragmentShader: BAKE_FRAG, side, uniforms: uni() }));
      mats.push(dilateMaterial(THREE, 1));
      const scene = new THREE.Scene(), geo = new THREE.PlaneGeometry(1, 1), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 4);
      for (const m of mats) { const me = new THREE.Mesh(geo, m); me.frustumCulled = false; scene.add(me); }
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType });
      try { r.setRenderTarget(rt); r.compile(scene, cam); } catch (e) { /* drawn as before */ } finally { r.setRenderTarget(null); rt.dispose(); }
      BR.warm = { mats, par: !!(r.extensions && r.extensions.has && r.extensions.has('KHR_parallel_shader_compile')), t0: performance.now() };
    }
    const W = BR.warm;
    if (!W.par || W.ok || performance.now() - W.t0 > 20000) return true;            // (no background linking, or a driver that never says)
    for (const m of W.mats) { const pr = r.properties.get(m), g = pr && pr.currentProgram; if (g && g.isReady && !g.isReady()) return false; }
    return (W.ok = true);
  }
  // SUPERSAMPLED CAPTURE (2026-12-11, 'trees.impSS' 2): each frame is drawn SS × SS times finer and resolved by COVERAGE — colour and normal
  // the mean of the covered samples, coverage their share (a leaf's edge and a small gap between leaves are fractions, no longer all or
  // nothing), depth the NEAREST covered sample (the mean of a near leaf and a far one is no surface). mode 1 = the normal + depth atlas.
  const RESOLVE_FRAG = `uniform sampler2D src; uniform float S; uniform float mode; varying vec2 vUv;
    void main() { vec3 acc = vec3(0.0); float a = 0.0, zn = 0.0;
      for (int i = 0; i < IMP_SS; i++) for (int j = 0; j < IMP_SS; j++) {
        vec4 c = texture2D(src, vUv + ((vec2(float(i), float(j)) + 0.5) / float(IMP_SS) - 0.5) / S);
        a += c.a; acc += c.rgb * c.a; if (c.a > 0.5) zn = max(zn, c.b); }
      if (a <= 0.0) { gl_FragColor = vec4(0.0); return; }
      vec3 rgb = acc / a; if (mode > 0.5) rgb.b = zn;
      gl_FragColor = vec4(rgb, a / float(IMP_SS * IMP_SS)); }`;
  function dilateMaterial(THREE, S, res) {
    return new THREE.ShaderMaterial({ uniforms: { src: { value: null }, px: { value: new THREE.Vector2(1 / S, 1 / S) }, res: { value: res || 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: DILATE_FRAG, depthTest: false, depthWrite: false });
  }
  function bake(THREE, rec) {
    if (rec.enc) return encFinish(THREE, rec);
    if (rec.job) return bakeFinish(THREE, rec);
    if (!warmReady(THREE, bakeRenderer(THREE))) return 'pending';
    const group = rec.build();                                          // the level's meshes, still, live materials
    if (!texturesReady(group) && rec.tries < 40) return 'wait';
    const t0 = performance.now(), N = rec.N, res = rec.res, S = N * res, { C, R } = sphereOf(group);
    rec.C = C; rec.R = R;
    const r = bakeRenderer(THREE);
    const mk = () => new THREE.WebGLRenderTarget(S, S, { depthBuffer: true, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.UnsignedByteType });
    const rtA = mk(), rtN = mk(), rtT = mk();
    const maxT = (r.capabilities && r.capabilities.maxTextureSize) || 4096, SS = Math.max(1, Math.min(4, Math.round(rec.ss || 1), Math.floor(maxT / S)));
    const rtB = SS > 1 ? new THREE.WebGLRenderTarget(S * SS, S * SS, { depthBuffer: true, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.UnsignedByteType }) : null;
    const rsm = SS > 1 ? new THREE.ShaderMaterial({ defines: { IMP_SS: SS }, uniforms: { src: { value: rtB.texture }, S: { value: S }, mode: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: RESOLVE_FRAG, depthTest: false, depthWrite: false }) : null;
    const rsMesh = rsm ? new THREE.Mesh(new THREE.PlaneGeometry(2, 2), rsm) : null, rsScene = rsm ? new THREE.Scene() : null; if (rsMesh) { rsMesh.frustumCulled = false; rsScene.add(rsMesh); }
    const scene = new THREE.Scene(), mats = [], px = 2 * R / res, minR = 0.5 * px * Math.max(0, +Q('trees.impTrunkPx', 1.5)), pts = []; let pad = 0, nv = 0;
    group.traverse((o) => { if (o.isMesh && o.geometry.attributes.position) nv += o.geometry.attributes.position.count; });
    const stride = Math.max(1, Math.ceil(nv / 24000));                  // (≤ 24 000 points × N² frames for the rectangles: a few ms)
    group.traverse((o) => {
      if (!o.isMesh) return;
      const m0 = [].concat(o.material)[0] || {}, g = o.geometry, map = m0.map || null;
      if (map && map.updateMatrix) map.updateMatrix();
      const defines = {}; if (g.attributes.uv && map) defines.HAS_UV = 1; if (g.attributes.color && m0.vertexColors) defines.HAS_COL = 1;
      const bm = new THREE.ShaderMaterial({ defines, vertexShader: BAKE_VERT, fragmentShader: BAKE_FRAG, side: m0.side != null ? m0.side : THREE.FrontSide,
        uniforms: { map: { value: map }, hasMap: { value: map && defines.HAS_UV ? 1 : 0 }, uvT: { value: map ? map.matrix : new THREE.Matrix3() }, alphaT: { value: map ? (m0.alphaTest || 0.01) : 0 },
          mode: { value: 0 }, col: { value: (m0.color || new THREE.Color(1, 1, 1)).clone() }, C: { value: new THREE.Vector3(C[0], C[1], C[2]) }, F: { value: new THREE.Vector3() }, R: { value: R },
          widen: { value: o.userData && o.userData.trunk && !(m0.alphaTest > 0.02) && g.attributes.normal ? Math.max(0, minR - meanRadius(g)) : 0 } } });   // (the TRUNK only, and only as far as it is thinner than 'trees.impTrunkPx' frame pixels)
      mats.push(bm); pad = Math.max(pad, bm.uniforms.widen.value);
      { const P = g.attributes.position; for (let i = 0; i < P.count; i += stride) pts.push(P.getX(i), P.getY(i), P.getZ(i)); }
      const mesh = new THREE.Mesh(g, bm); mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; scene.add(mesh);
    });
    const cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.01 * R, 4 * R);
    const rects = frameRects(pts, C, R, N, res, pad, Q('trees.impCrop', true) === false); rec.rectBytes = rects;
    const pass = (rt0, mode) => {
      for (const m of mats) m.uniforms.mode.value = mode;
      const rt = rtB || rt0, res = rec.res * SS, S = rec.N * res;        // (supersampled: drawn into the fine target, resolved into rt0 below)
      rt.scissorTest = false; rt.viewport.set(0, 0, S, S); r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(true, true, false);
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const F = frameDir(i, j, N), { B } = frameBasis(F);
        cam.position.set(C[0] + F[0] * 2 * R, C[1] + F[1] * 2 * R, C[2] + F[2] * 2 * R); cam.up.set(B[0], B[1], B[2]); cam.lookAt(C[0], C[1], C[2]); cam.updateMatrixWorld();
        { const q = rectOf(rects, i, j, N); cam.left = q[0] * R; cam.bottom = q[1] * R; cam.right = q[2] * R; cam.top = q[3] * R; cam.updateProjectionMatrix(); }
        for (const m of mats) m.uniforms.F.value.set(F[0], F[1], F[2]);
        rt.viewport.set(i * res, j * res, res, res); rt.scissor.set(i * res, j * res, res, res); rt.scissorTest = true;
        r.setRenderTarget(rt); r.clear(false, true, false); r.render(scene, cam);
      }
      rt.scissorTest = false; rt.viewport.set(0, 0, S, S);
      if (rtB) { rsm.uniforms.mode.value = mode; rt0.scissorTest = false; rt0.viewport.set(0, 0, rec.N * rec.res, rec.N * rec.res); r.setRenderTarget(rt0); r.setClearColor(0x000000, 0); r.clear(true, true, false); r.render(rsScene, cam); }
    };
    const r2 = !!(r.capabilities && r.capabilities.isWebGL2) && Q('trees.impAsync', true) !== false;
    let out = null, asyncJob = null;
    try {
      pass(rtA, 0); pass(rtN, 1);
      // fill the empty texels (a few rounds of ping-pong) and read both atlases back
      const dm = dilateMaterial(THREE, S, res);
      const fs = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), dm); fs.frustumCulled = false;
      const fsScene = new THREE.Scene(); fsScene.add(fs);
      const read = (rt) => {
        let a = rt, b = rtT;
        for (let k = 0; k < Q('trees.impDilate', 4); k++) { dm.uniforms.src.value = a.texture; r.setRenderTarget(b); r.render(fsScene, cam); [a, b] = [b, a]; }
        // (async: the read is queued in order — the next atlas's dilation may draw into rtT after it, the GPU still reads this one first)
        if (r2) return { buf: readAsync(r, a, S) };
        const px = new Uint8Array(S * S * 4); r.readRenderTargetPixels(a, 0, 0, S, S, px);
        return { px, swapped: a !== rt, other: b };
      };
      const A = read(rtA); const Nr = read(rtN);
      if (r2) {
        const gl = r.getContext(); asyncJob = { bufA: A.buf, bufN: Nr.buf, fence: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), S, C, R, t0, ms: 0, polls: 0 };
        gl.flush(); fs.geometry.dispose(); dm.dispose();
      } else {
      out = finishTextures(THREE, rec, A.px, Nr.px, S);
      fs.geometry.dispose(); dm.dispose();
      }
    } finally {
      r.setRenderTarget(null);
      for (const m of mats) m.dispose(); rtA.dispose(); rtN.dispose(); rtT.dispose(); if (rtB) { rtB.dispose(); rsm.dispose(); rsMesh.geometry.dispose(); }     // (async: the queued reads keep what they read)
    }
    if (asyncJob) { asyncJob.ms = performance.now() - t0; rec.job = asyncJob; return 'pending'; }
    return place(rec, out, C, R, performance.now() - t0);
  }
  // phase 2: the fence passed → the pixels, the textures; not yet → 'pending' (looked at again next tick, nothing waited for)
  function bakeFinish(THREE, rec) {
    const j = rec.job, r = bakeRenderer(THREE), gl = r.getContext();       // (asking for the renderer keeps it alive while a read is out)
    const t1 = performance.now();
    let st; try { st = gl.getSyncParameter(j.fence, gl.SYNC_STATUS); } catch (e) { st = null; }
    if (st !== gl.SIGNALED && !(gl.isContextLost && gl.isContextLost())) { if (++j.polls < 600) return 'pending'; }
    gl.deleteSync(j.fence); rec.job = null;
    if (gl.isContextLost && gl.isContextLost()) return false;
    const pxA = takeAsync(r, j.bufA, j.S), pxN = takeAsync(r, j.bufN, j.S);
    if (encodeAsync(THREE, rec, pxA, pxN, j.S, j.C, j.R, j.ms + performance.now() - t1)) return 'pending';
    const out = finishTextures(THREE, rec, pxA, pxN, j.S);
    return place(rec, out, j.C, j.R, j.ms + performance.now() - t1);
  }

  // ── block compression (render/impatlas.js) off the page ───────────────────────────────────────────────────────────
  const SRC = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  const STAMP = SRC.indexOf('?') >= 0 ? SRC.slice(SRC.indexOf('?')) : '';
  let ENC = null, encN = 0; const ENCQ = new Map();
  const liveRenderer = () => (root.View3D && root.View3D._boardRenderer ? root.View3D._boardRenderer() : null);
  // does the renderer that draws them read DXT5 (sRGB for the albedo)? decided once per renderer
  const BCOK = new WeakMap();
  function compressOK(THREE) {
    if (Q('trees.impCompress', true) === false || ENC === false || !root.ImpAtlas || typeof Worker === 'undefined' || !THREE.CompressedTexture) return false;
    if (typeof location === 'undefined' || !/^https?:/.test(location.protocol)) return false;
    const VR = liveRenderer(); if (!VR || !VR.capabilities || !VR.capabilities.isWebGL2 || !VR.extensions) return false;
    let ok = BCOK.get(VR);
    if (ok == null) { ok = !!(VR.extensions.has('WEBGL_compressed_texture_s3tc') && VR.extensions.has('WEBGL_compressed_texture_s3tc_srgb')); BCOK.set(VR, ok); }
    return ok;
  }
  function encoder() {
    if (ENC) return ENC;
    try {
      ENC = new Worker('js/render/impatlasworker.js' + STAMP);
      ENC.onmessage = (e) => { const j = ENCQ.get(e.data.id); if (j) { ENCQ.delete(e.data.id); j.res = e.data; } };
      // (no worker after all: every shape in flight is baked again, uncompressed)
      ENC.onerror = () => { try { ENC.terminate(); } catch (e) { /* gone */ } ENC = false; for (const j of ENCQ.values()) j.res = { error: 'worker' }; ENCQ.clear(); };
      return ENC;
    } catch (e) { ENC = false; return null; }
  }
  function encodeAsync(THREE, rec, pxA, pxN, S, C, R, ms) {
    if (!compressOK(THREE)) return false;
    const w = encoder(); if (!w) return false;
    let filled = 0; for (let k = 3; k < pxA.length; k += 16) if (pxA[k]) filled++;
    const id = ++encN, job = { res: null }; ENCQ.set(id, job);
    rec.enc = { job, S, C, R, ms, t0: performance.now(), coverage: filled / (pxA.length / 16) };
    w.postMessage({ id, alb: pxA, nrm: pxN, S }, [pxA.buffer, pxN.buffer]);
    return true;
  }
  // the encoded levels arrived → compressed textures (uploaded at once: their CPU copies go), the define, the record placed
  function encFinish(THREE, rec) {
    const E = rec.enc, res = E.job.res;
    if (!res) return 'pending';
    rec.enc = null;
    if (res.error) { console.warn('[impostors] compression failed, baking uncompressed:', res.error); ENC = false; return 'pending'; }   // (the next tick bakes it again)
    const tex = (levels, srgb) => {
      const t = new THREE.CompressedTexture(levels, E.S, E.S, THREE.RGBA_S3TC_DXT5_Format, THREE.UnsignedByteType);
      if (srgb && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
      t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.flipY = false;
      t.onUpdate = () => { t.mipmaps = levels.map((l) => ({ data: null, width: l.width, height: l.height })); };   // (uploaded: the blocks leave the page)
      t.needsUpdate = true; t.userData.impBytes = levels.reduce((b, l) => b + l.data.byteLength, 0); return t;
    };
    const out = { alb: tex(res.alb, true), nrm: tex(res.nrm, false) };
    { const VR = liveRenderer(); if (VR && VR.initTexture) for (const t of [out.alb, out.nrm]) { try { VR.initTexture(t); } catch (e) { /* drawn later: uploaded then */ } } }
    rec.coverage = E.coverage; rec.bc = true; rec.bytes = res.bytes;
    for (const m of [rec.mat, rec.depth, rec.batchMat]) if (m) { m.defines = Object.assign({}, m.defines || {}, { IMP_BC: '' }); m.needsUpdate = true; }
    return place(rec, out, E.C, E.R, E.ms + performance.now() - E.t0);
  }
  // the atlases' pixels → the record's textures (uploaded to the live view at once) + the coverage number
  function finishTextures(THREE, rec, pxA, pxN, S) {
      const tex = (px, srgb) => {
        const t = new THREE.DataTexture(px, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
        if (srgb && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
        t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.flipY = false;
        // (its pixels leave the page's memory once on the GPU — 2026-11-20, the beach cottage: 1.16 GB of these copies stayed alive, the
        //  cache's budget counts the GPU side only; nothing reads them again — a new bake makes new textures)
        t.onUpdate = () => { if (t.image && t.image.data) t.image = { data: null, width: S, height: S }; };
        t.needsUpdate = true; return t;
      };
      const out = { alb: tex(pxA, true), nrm: tex(pxN, false) };
      // (uploaded to the live view's renderer at once, so their CPU copies go now — not when the shape is first drawn: 910 MB of shapes
      //  baked but not yet in view stayed on the page, 2026-11-20)
      { const VR = root.View3D && root.View3D._boardRenderer && root.View3D._boardRenderer(); if (VR && VR.initTexture) for (const t of [out.alb, out.nrm]) { try { VR.initTexture(t); } catch (e) { /* drawn later: uploaded then */ } } }
      // coverage (the share of frame texels a crown fills): the bake's sanity number
      let filled = 0; for (let k = 3; k < pxA.length; k += 16) if (pxA[k]) filled++;
      rec.coverage = filled / (pxA.length / 16);
      return out;
  }
  // the record's textures were placeholders: fill them in (every plant of the shape shares them)
  function place(rec, out, C, R, ms) {
    rec.U.uImpAlb.value = out.alb; rec.U.uImpNrm.value = out.nrm;
    rec.U.uImpC.value.set(C[0], C[1], C[2]); rec.U.uImpR.value = R;
    if (rec.rect && rec.rectBytes) { rec.rect.image.data.set(rec.rectBytes); rec.rect.needsUpdate = true; }
    rec.geo.boundingSphere.center.set(C[0], C[1], C[2]); rec.geo.boundingSphere.radius = R;
    rec.alb = out.alb; rec.nrm = out.nrm; rec.ms = Math.round(ms);
    return true;
  }

  // ── per three.js build: the cache, the bake loop ─────────────────────────────────────────────────────────────────
  const CACHES = new WeakMap();
  const mbOf = (N, res, THREE) => (root.ImpAtlas ? root.ImpAtlas.mbOf({ N, res, format: THREE && compressOK(THREE) ? 'dxt5' : 'rgba8' }) : (N * res) * (N * res) * 4 * 2 * 1.34 / 1048576);   // two atlases + mips
  function cacheOf(THREE) {
    let c = CACHES.get(THREE);
    if (!c) {
      c = makeCache({ mb: () => Q('trees.impMB', 384), bake: (rec) => bake(THREE, rec),
        // (its pixels too: an evicted record stays referenced by the plants' LODs, and its DataTextures kept their CPU copies — ~89 atlases
        //  alive on the beach cottage for a budget of ~22, 1.16 GB, 2026-11-20)
        drop: (rec) => { for (const t of [rec.alb, rec.nrm]) if (t && t.dispose) { t.dispose(); if (t.image && t.image.data) t.image = { data: null, width: t.image.width, height: t.image.height }; } rec.rect && rec.rect.dispose(); rec.geo && rec.geo.dispose(); rec.mat && rec.mat.dispose(); rec.depth && rec.depth.dispose(); } });
      c.timer = 0;
      CACHES.set(THREE, c);
    }
    return c;
  }
  // one bake a tick until the queue is empty; each finished shape redraws the view
  function pump(THREE) {
    const c = cacheOf(THREE); if (c.timer) return;
    c.timer = setTimeout(() => {
      c.timer = 0;
      let r = null;
      r = c.step();
      if (r && r.error) console.warn('[impostors] bake failed:', r.error);
      if (r && r.state === 'ready') { if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); if (root.Scene && root.Scene.requestRender) root.Scene.requestRender(); }
      if (c.queue.length) pump(THREE);
    }, c.queue.length && c.queue[0].tries ? 300 : 16);
  }
  const blank = (THREE) => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; };
  /* The impostor record of a shape (made + queued on first ask): key = the shape's identity (its level's mesh keys + materials),
   *   build() → the level group to photograph (still: no wind). null = impostors off / over the budget. */
  let LAST = null;                                          // the last three.js build asked (stats() / the lab without one)
  // (o.grid: this shape's own N — a grass tuft looks much the same from every side: three quarters of the grid, 56 % of the atlas; render/treelod.js impostorOf)
  function shapeRec(THREE, key, build, o) {
    if (!on(THREE)) return null;
    LAST = THREE;
    const N = Math.max(4, Math.round((o && o.grid) || Q('trees.impGrid', 12))), res = Math.max(16, Math.round(+Q('trees.impRes', 0) || Math.max(16, +Q('trees.handPx', 100) || 100)));   // (R1: a frame's pixels = the hand-over size — the picture is never magnified; Quality 'trees.impRes' overrides)
    const c = cacheOf(THREE), ss = Math.max(1, Math.min(4, Math.round(+Q('trees.impSS', 2) || 1)));
    const rec = c.want(key + '|' + N + 'x' + res + (ss > 1 ? '|ss' + ss : '') + (Q('trees.impCrop', true) === false ? '|full' : ''), () => {   // (cropped or not: baked apart)
      const r = { N, res, ss, C: [0, 0, 0], R: 1, build, alb: blank(THREE), nrm: blank(THREE), fade: { value: new THREE.Vector2(1e9, 1e9 + 1) } };
      { const d = frameRects(null, null, 1, N, res, 0, true), t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);   // (each frame's rectangle: the full square until baked)
        t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true; r.rect = t; }
      r.geo = quad(THREE, r); const M = materials(THREE, r); r.mat = M.mat; r.depth = M.depth; r.U = M.U;
      return r;
    }, () => mbOf(N, res, THREE));
    if (rec && rec.state === 'queued') pump(THREE);
    return rec;
  }
  // one plant's impostor: a mesh of the shape's quad and materials
  // the shape's material for a WOOD's instanced impostors (render/treebatch.js). THE WOOD'S CROSS-FADE (2026-12-11, owner: "a fade in system
  // that softens the pop from geometry to impostor" — a wood switched each plant WHOLE): through the band below the hand-over the plant
  // keeps its geometry and its impostor dithers in over it (IMP_INST: aImpB = the plant's own band, the sheet stood in front of the crown
  // meanwhile so it is not hidden by the leaves it replaces); at the hand-over only the geometry behind a complete picture goes.
  function batchMaterial(rec) {
    if (!rec || !rec.mat) return null;
    if (rec.batchMat) return rec.batchMat;
    const m = rec.mat.clone(); m.onBeforeCompile = rec.mat.onBeforeCompile; m.customProgramCacheKey = rec.mat.customProgramCacheKey;
    m.defines = Object.assign({}, rec.mat.defines || {}, { IMP_INST: '' }); m.shadowSide = rec.mat.shadowSide;   // (IMP_BC comes along: the define is set before the record is ready)
    rec.batchMat = m; return m;
  }
  function mesh(THREE, rec, shadows) {
    const m = new THREE.Mesh(rec.geo, rec.mat);
    m.customDepthMaterial = rec.depth; m.castShadow = !!shadows; m.receiveShadow = true;
    m.userData = { type: 'tree', impostor: true, shared: true };
    return m;
  }
  const stats = (THREE) => { const c = CACHES.get(THREE || LAST); if (!c) return { shapes: 0, ready: 0, queued: 0, mb: 0 };
    const v = [...c.recs.values()]; return { shapes: v.length, ready: v.filter((r) => r.state === 'ready').length, queued: c.queue.length, failed: v.filter((r) => r.state === 'failed').length,
      mb: Math.round(c.used()), bakeMs: v.reduce((s, r) => s + (r.ms || 0), 0), compressed: v.filter((r) => r.bc).length, coverage: v.length ? +(v.reduce((s, r) => s + (r.coverage || 0), 0) / v.length).toFixed(3) : 0,
      coverageBy: Object.fromEntries(['crop', 'full'].map((k) => { const w = v.filter((r) => r.coverage != null && /\|full$/.test(r.key) === (k === 'full')); return [k, w.length ? +(w.reduce((s, r) => s + r.coverage, 0) / w.length).toFixed(3) : null]; })) }; };
  // the memory ledger (render/memledger.js): the atlases on the GPU — a compressed shape its blocks, an RGBA8 one its texels + mips
  if (root.MemLedger && root.MemLedger.register) root.MemLedger.register('impostors', () => {
    const c = LAST && CACHES.get(LAST); if (!c) return { heap: 0 };
    let gpu = 0; for (const r of c.recs.values()) if (r.state === 'ready') gpu += r.bc ? (r.bytes || 0) : (r.N * r.res) * (r.N * r.res) * 4 * 2 * 1.34;
    return { gpu: Math.round(gpu), heap: 0 };
  });
  const clear = (THREE) => { const c = CACHES.get(THREE || LAST); if (c) c.clear(); };

  root.TreeImpostor = { batchMaterial, setView, keys: () => { const c = LAST && CACHES.get(LAST); return c ? [...c.recs.keys()] : []; }, on, octaEncode, octaDecode, frameDir, frameBasis, cellOf, frameUV, frameRects, rectOf, makeCache, mbOf, shapeRec, mesh, fadePatch, fadeUniform, setFade, cacheOf, stats, clear };
})(typeof window !== 'undefined' ? window : globalThis);
