/* ─── render/grass.js — thick grass on lawns for the live views: chunked, culled, thinned with distance. window.GRASS
 *
 *   Every lawn (model/lawn.js) is cut into square chunks (Quality 'grass.chunk' m). A chunk is an
 *   InstancedMesh of tufts with its own bounding sphere, so three.js frustum-culls it; it exists only
 *   within 'grass.far' of the camera and draws one of three levels by distance:
 *     L0 ≤ near   'grass.density' tufts per m², tufts of 'grass.blades' curved blades (3 segments)
 *     L1 ≤ mid    ¼ of them, half the blades (2 segments), a little wider
 *     L2 ≤ far    1/16, 3 single-triangle blades, wider still — the lawn keeps its colour, not its cost
 *   Tufts come from one seeded sequence per chunk, so a coarser level is a prefix of a finer one
 *   (no popping of positions, only of count). Blades lean with the mower: + in one stripe band, −
 *   in the next, so the stripes read in the light as on a real lawn; colour from the band's green,
 *   darker at the root. The total is held under 'grass.budget' ('grass.ssgi' for SSGI): over it, the
 *   farthest chunks first step down a level (never out), then every chunk thins by the same halving
 *   step — density falls off smoothly instead of ending in an edge.
 *   tick(THREE, camera, { all }) before each render: builds / drops / re-levels chunks — a few per
 *   frame in the fast view (returns true while more work waits), everything at once for SSGI.
 *   Wind ('grass.wind', fast view): the blade tips sway in the vertex shader (WebGL only) — as much, as fast and leaning the way
 *   the project's wind says (render/wind.js: World › Wind; off = the grass at rest).
 *   Frustum: only chunks inside the camera's view (+ 'grass.margin' m) are built or counted; built
 *   chunks that leave the view are kept (turning back is free) until they are past 1.4 × far. The
 *   rings are on-screen sizes (pixels per radian × the lawn's height — screen space only, 2026-11-12).
 *   SSGI / path tracer: mode() — 'overlay' draws dense blades over their finished frame
 *   (render/grassoverlay.js, tick { still }), 'gi' puts chunks in the SSGI scene, 'off'.
 *   PLACEMENT = render/grassfield.js (one for every renderer): the lawn's field map + the tuft hash. In the live view (WebGL,
 *   'grass.gpu') a chunk is ONE mesh placed by its vertex shader (no per-tuft CPU work; thinning = instanceCount); the path
 *   tracer and SSGI's WebGPU build get the same tufts on the CPU (GrassField.tuft) as instance matrices.
 */
(function (root) {
  'use strict';
  const MMm = 0.001;
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  const LIVE = new Map();          // THREE → [{ lawn, group, chunks: Map }]
  let epoch = 0, t0 = performance.now(), warned = false;
  const gT = () => (root.SimClock ? root.SimClock.sec() : (performance.now() - t0) / 1000);   // the ONE animation clock (js/anim/clock.js): a film's frames sway the same live and in finals

  const inside = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  const rng = (s) => (root.TREES ? root.TREES.rng(s) : Math.random);

  // ── tuft geometries per level (per three.js build) ─────────────────────────
  const GEO = new WeakMap();
  // level 0 blades bend in 3 segments near the camera, 2 further on, 1 (a straight triangle) beyond
  // 'grass.curveMid': a few pixels tall there, the curve does not show but its vertices cost (the
  // grass is vertex-bound)
  // REAL BLADE WIDTH (owner 2026-11-12: "the grass looks very cartoony … make sure the scale of the grass is correct"): a tuft is ONE
  // unit shape scaled evenly by its height, so its blades were 0.1 × the height wide — 5.5–9.5 mm on a lawn, ~36 mm on a meadow
  // (× 4 its blade height), where real leaves are 2–4 mm (lawn) and 3–8 mm (tall grasses). bladeK(lw, hMm) = the blade-width factor
  // of a terrain's tufts so their blades are Quality 'grass.bladeW' mm (3.5) × (its mean height / 80 mm)^0.3 wide — a lawn 3.5 mm,
  // meadow grass ~5.7 mm — whatever its height; the shape is built with it (cached per 1/20 step: every renderer — live, SSGI,
  // tracer — takes its tufts from here). Its bend and the tuft's spread stay as they were (they scale with the height, as they should).
  function bladeK(lw, hMm) {
    // (owner 2026-11-12: "twice as thick by default … fewer blades are better to manage": 3.5 → 7 mm at 80 mm tall)
    const H = Math.max(10, +hMm || 70), wmm = Q('grass.bladeW', 7) * Math.pow(H / 80, 0.3);
    const k = wmm / (2 * 0.05 * H * (lw && lw.slim ? lw.slim : 1));
    return Math.max(0.05, Math.min(1, Math.round(k * 20) / 20));
  }
  function tuftGeo(THREE, level, segs, wk) {
    wk = wk > 0 && wk < 1 ? wk : 1;
    let m = GEO.get(THREE); if (!m) { m = new Map(); GEO.set(THREE, m); }
    // (narrower blades, more of them: the cover a real lawn has — × 1 / √(width factor), at most × 'grass.bladeMore' (2.2): a lawn
    //  5 → 8 blades a tuft. Measured 2026-11-12, RTX 5090, Farnsworth lawn close up: 4.8 → 4.2 ms a frame, 23 → 35 M triangles — the
    //  thin blades cover fewer pixels, so the shading costs less than the extra vertices; a phone is vertex-bound: its tier caps it)
    // (2026-11-12, owner: blades twice as thick, 50–60 % of them; then "realism AND speed — the best combination": a sweep (dev/bench.js
    //  sweep, docs/HANDOFF-rendering.md) found 0.45 looks the same as 0.55 and 0.8 and saves ~0.5 ms → 'grass.bladeShare' (0.45; phone 0.35) × what blades of the 3.5 mm
    //  reference width had — × 1 / √(width factor), at most × 'grass.bladeMore' (phone 1.3, vertex-bound))
    const wRef = Math.max(0.01, wk * 3.5 / Math.max(0.5, Q('grass.bladeW', 7)));
    const more = Q('grass.bladeShare', 0.45) * Math.min(Q('grass.bladeMore', 2.2), 1 / Math.sqrt(wRef));
    const blades = level === 0 ? Math.max(1, Math.round(Q('grass.blades', 5) * more)) : level === 1 ? Math.max(1, Math.round(Q('grass.blades', 5) / 2)) : Math.max(1, Math.round(Q('grass.bladesFar', 3)));
    segs = level === 0 ? (segs || 3) : level === 1 ? (segs === 1 ? 1 : 2) : 1;
    // the path tracer finds the tuft's own shade: its blades keep a light gradient (the live views' dark
    // roots stand in for the occlusion a rasterizer cannot see - baked in, the tracer darkened them twice)
    // (only the physical look - Quality 'grass.traceShadows' - does that: by default the tracer draws the live view's grass)
    // a tracer's tufts (PLAIN): each blade its own column of the lawn's blade sheet (render/bladetex.js: 4 blade types side by side)
    const pk = packed(THREE), plain = PLAIN.has(THREE), traced = plain && !!Q('grass.traceShadows', false), key = level + '/' + blades + '/' + segs + (pk ? '/p' : '') + (traced ? '/t' : '') + (plain ? '/u4' : '') + '/w' + wk + '/n' + NK() + '/L' + Q('grass.bladeLen', 1.1) + '/s' + (Q('grass.bladeShape', true) !== false ? 1 : 0) + '/h' + HERO() + '/ss' + Q('grass.shapeSegs', 3);
    if (m.has(key)) return m.get(key);
    const pos = [], col = [], nor = [], pw = [], uv = [], idx = [], R = rng(911 + blades);
    // BLADE SHAPE (realism pass 2026-11-12): each row three vertices — left edge, MIDRIB, right edge — the midrib pushed forward along the
    // face (a shallow V: a real leaf is folded, its two halves catch the light differently); the blade TWISTS up to ±0.35 rad root → tip
    // (each vertex keeps its own angle: the packed shader's normal follows); taller, narrower blades DROOP at the tip. Quality
    // 'grass.bladeShape' false = the flat two-vertex ribbon of before. Length × 'grass.bladeLen' (1.1).
    // (the fold only where it shows: near tufts of 3 segments — the mid / far rings draw 1-segment tufts, a fold there is a pixel: flat)
    const shape = Q('grass.bladeShape', true) !== false && level === 0 && segs >= Math.max(1, Q('grass.shapeSegs', 3)), LEN = Q('grass.bladeLen', 1.1);
    // HERO BLADE (realism pass 2026-11-12, owner: "sparse, uncommon greener grass blades that are more curved, with a couple more
    // subdivisions"): near tufts (packed, shaped) carry ONE more blade of 5 segments — longer, curving further, drooping — flagged
    // in pw.w (+256); the shader shows it in Quality 'grass.heroShare' (6 %) of the adult tufts, greener, and collapses it to a point
    // everywhere else (no pixels). Quality 'grass.heroBlades' false (the phone tier): none in the shape at all.
    const hero = pk && shape && HERO() > 0;
    for (let k = 0; k < blades + (hero ? 1 : 0); k++) {
      const isHero = k === blades, sg = isHero ? 5 : segs;
      const a = (k / blades) * Math.PI * 2 + R() * 0.8;
      const r0 = blades > 1 && !isHero ? 0.12 * R() : 0, ox = Math.cos(a + 1.3) * r0, oz = Math.sin(a + 1.3) * r0;
      const h = (isHero ? 1.15 + 0.3 * R() : 0.7 + 0.5 * R()) * LEN, bend = isHero ? 0.5 + 0.35 * R() : 0.15 + 0.35 * R(), w = (level === 2 ? 0.11 : level === 1 ? 0.075 : 0.05) * (0.8 + 0.4 * R()) * wk * (isHero ? 1.1 : 1);
      const tw = shape ? (R() - 0.5) * 0.7 : 0, droop = shape ? (isHero ? 0.12 + 0.18 * R() : (1 - wk) * 0.3 * R()) : 0, fold = shape ? 0.6 : 0;
      const base = pos.length / 3, rowN = [];
      for (let s = 0; s <= sg; s++) {
        const t = s / sg, y = t * h - droop * h * t * t * t, f = bend * t * t, ww = w * (1 - t * 0.85);
        const at = Math.max(0, a + tw * t), ca = Math.cos(at), sa = Math.sin(at);
        // the row: its edges (and the midrib, folded forward by 0.6 × the half-width); the tip one vertex
        const pts = s === sg ? [[0, y, f, 2]] : shape ? [[-ww, y, f, 0], [0, y, f + ww * fold, 2], [ww, y, f, 1]] : [[-ww, y, f, 0], [ww, y, f, 1]];
        rowN.push(pts.length);
        for (const [u, yy, ff, side] of pts) {
          pos.push(ox + u * ca - ff * sa, yy, oz + u * sa + ff * ca);
          const g = traced ? 0.85 + 0.15 * t : 0.45 + 0.55 * t; col.push(g, g * 1.02, g * 0.92);       // dark at the root: the tuft shades itself (live views)
          // BLADE NORMALS (2026-11-12): a blend (NK, Quality 'grass.normals') of the old mostly-up normal and the blade's own face normal,
          // its edges turned ±25° about its axis (the fold's shading); the midrib and the tip the face normal itself
          { const kk = NK(), sd = side === 0 ? -1 : side === 1 ? 1 : 0, ax = -sa + ca * sd * 0.45, ay = 0.25 + 0.6 * t, az = ca + sa * sd * 0.45, al = Math.hypot(ax, ay, az);
            const nx = -sa * 0.35 * (1 - kk) + ax / al * kk, ny = 0.93 * (1 - kk) + ay / al * kk, nz = ca * 0.35 * (1 - kk) + az / al * kk, nl = Math.hypot(nx, ny, nz); nor.push(nx / nl, ny / nl, nz / nl); }
          // w = (k × 3 + side) × 8 + a: k = 6 × the height step, side 0 / 1 = the blade's edges, 2 = its midrib or tip; a = its angle there
          pw.push(ox + u * ca - ff * sa, yy, oz + u * sa + ff * ca, (Math.round(t * 6) * 3 + side) * 8 + at + (isHero ? 256 : 0));
          const across = side === 2 ? 0.5 : side;
          uv.push(plain ? ((k % 4) + 0.04 + across * 0.92) / 4 : across, t);       // (inset: a column never bleeds into the next)
        }
      }
      // the triangles, row by row (the same turn as before: left → right, up)
      let r = base;
      for (let s = 0; s < sg; s++) {
        const n0 = rowN[s], n1 = rowN[s + 1], q = r + n0;
        if (n1 === 1) { for (let i = 0; i + 1 < n0; i++) idx.push(r + i, r + i + 1, q); }
        else for (let i = 0; i + 1 < n0; i++) idx.push(r + i, r + i + 1, q + i + 1, r + i, q + i + 1, q + i);
        r = q;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (pk) g.setAttribute('pw', new THREE.Float32BufferAttribute(pw, 4));          // position + (height step, blade angle): one stream
    else { g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); }
    g.setIndex(idx);
    m.set(key, g);
    return g;
  }
  // The blades are vertex-bound: every vertex stream costs (~0.5-1 ms a frame each at ultra). In the
  // fast view (WebGL) a blade vertex is ONE vec4 'pw': xyz the position, w = k·8 + a with k = 6 × the
  // height step (0…6) and a the blade's angle (0…7.1 rad). The shader rebuilds the very same normal
  // (−sin a·0.35, 0.93, cos a·0.35) and grey (0.3 + 0.7·k/6) the plain attributes held. SSGI's WebGPU
  // build keeps plain attributes. Quality 'grass.packed' off: plain everywhere.
  const PK_HEAD = 'attribute vec4 pw;\n#define position pw.xyz\n';
  const PLAIN = new WeakSet();           // THREE builds that need plain attributes (the path tracer: GrassTrace)
  const packed = (THREE) => !!(THREE.WebGLRenderer && !THREE.WebGPURenderer && !PLAIN.has(THREE) && Q('grass.packed', true));
  // the live view's chunks placed on the GPU (render/grassfield.js): WebGL with packed blades
  const gpu = (THREE) => packed(THREE) && !!root.GrassField && Q('grass.gpu', true) !== false;
  // the blade material: vertex colours × instance colour, both sides; wind in the fast view (WebGL)
  const MAT = new WeakMap();
  // the blade normals' blend (render: tuftGeo + the packed shader): 0 = the old mostly-up normals, 1 = each blade's own face normal
  const NK = () => Math.max(0, Math.min(1, +Q('grass.normals', 0.5)));
  // the hero blades' share of the adult tufts (0 = none in the shape): Quality 'grass.heroShare' (0.06), 'grass.heroBlades' (true)
  const HERO = () => (Q('grass.heroBlades', true) === false ? 0 : Math.max(0, Math.min(1, +Q('grass.heroShare', 0.06))));
  // the canopy AO's strength (Quality 'grass.ao'; 0 = off: the old root ramp darkens all light instead)
  const AOK = () => Math.max(0, +Q('grass.ao', 1.6));
  const CT = () => { const t = Q('grass.cardTint', null); return Array.isArray(t) && t.length === 3 ? t.map(Number) : [0.92, 0.74, 0.4]; };
  const GF_DIRLINE = 'getDirectionalLightInfo( directionalLight, directLight );';     // (three's light loop: the sun's line)
  function material(THREE) {
    let mt = MAT.get(THREE);
    const pk = packed(THREE), gf = gpu(THREE), tex = gf && Q('grass.bladeTex', true) !== false;     // tex: the blade maps (Quality 'grass.bladeTex')
    const bl = (Q('grass.backlit', 1) ? 1 : 0) + (Q('grass.canopy', 0.3) > 0 ? 2 : 0) + Math.round(NK() * 100) * 4 + Math.round(HERO() * 1000) * 1000 + Math.round(AOK() * 100) * 1e6 + Math.round(Q('grass.cardSky', 0.7) * 100) * 1e9 + '|' + CT().join(',');
    if (mt && mt.userData.wind === !!Q('grass.wind', false) && mt.userData.packed === pk && mt.userData.gf === gf && mt.userData.tex === tex && mt.userData.backlit === bl) return mt;
    mt = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: Q('grass.rough', 0.6), metalness: 0 });   // (a waxy leaf: its sheen of sky, 2026-11-12 dialling — was 0.85, matte)
    mt.userData.wind = !!Q('grass.wind', false); mt.userData.packed = pk; mt.userData.gf = gf; mt.userData.tex = tex; mt.userData.backlit = bl;
    mt.userData.gloss = { value: Q('grass.gloss', 1) }; mt.userData.trans = { value: Q('grass.through', 0.6) }; mt.userData.texNear = { value: Q('grass.texNear', 25) };
    // (screen space: the blade maps while the tuft stands at least 'grass.texPx' px tall — 3 ≈ an 8 cm tuft at 25 m in a 1080-px view; 2026-11-12)
    mt.userData.texPx = { value: Q('grass.texPx', 3) };
    const webgl = THREE.WebGLRenderer && !THREE.WebGPURenderer;
    if ((mt.userData.wind || pk) && webgl) {
      mt.userData.time = { value: 0 };
      // wind sways the tip in the tuft's own space; a GPU tuft is placed after it (its root: gfM's translation)
      // (uWind: x, y = the world direction it blows to, z = the amount, w = the pace — render/wind.js; the lean is turned into the
      // tuft's own space by its matrix M, so every tuft leans the same world way)
      const sway = `float wy2 = transformed.y * transformed.y, wp = uTime * uWind.w;
        float sway = (sin(wp * 1.7 + ph) * 0.6 + sin(wp * 3.1 + ph * 2.3) * 0.25) * wy2 * uWind.z;
        float lean = uWind.z * (0.55 + 0.45 * sin(wp * 0.6 + ph * 0.4)) * 0.3 * wy2;
        vec3 wl = transpose(mat3(M)) * vec3(uWind.x, 0.0, uWind.y); wl.y = 0.0; wl = length(wl) > 1e-5 ? normalize(wl) : vec3(1.0, 0.0, 0.0);
        transformed.x += sway * 0.22 + wl.x * lean; transformed.z += sway * 0.12 + wl.z * lean;`;
      const wind = !mt.userData.wind ? '' : gf ? `\n  { float ph = gfM[3].x * 0.35 + gfM[3].z * 0.27; mat4 M = gfM; ${sway} }` : `
        #ifdef USE_INSTANCING
        { vec4 wq = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float ph = wq.x * 0.35 + wq.z * 0.27; mat4 M = instanceMatrix;
        ${sway} }
        #endif`;
      // the vertex code as builders — the visible pass AND the shadow pass (depthMaterial) place, size, lay and sway a blade alike
      const MAIN = (tex) => 'void main() {\n  float pk_h = step(255.5, pw.w), pk_w = pw.w - pk_h * 256.0, pk_q = floor(pk_w / 8.0), pk_a = pk_w - pk_q * 8.0, pk_k = floor(pk_q / 3.0), pk_s = pk_q - pk_k * 3.0, pk_g = ' + (AOK() > 0 ? '0.75 + 0.25' : '0.45 + 0.55') + ' * (pk_k / 6.0);'
              + (gf ? '\n  mat4 gfM; vec3 gfCol; gfTuft(gfM, gfCol);\n  vGfCard = vec4(pk_s, pk_k / 6.0, mod(gfSlotOut, 4.0), gfCardOut);' + (tex ? '\n  vGfUv = vec2(pk_s > 1.5 ? 0.5 : pk_s, pk_k / 6.0); vGfSlot = gfSlotOut; vGfTexK = gfLod4.w > 0.5 ? smoothstep(gfTexPx * 0.7, gfTexPx, gfHhOut * gfLod4.x / max(distance(gfM[3].xyz, cameraPosition), 0.05)) : 1.0 - smoothstep(gfTexNear * 0.7, gfTexNear, distance(gfM[3].xyz, cameraPosition));' : '') : '');
      const BEGIN = () => '#include <begin_vertex>'
          // BLADE LENGTHS (realism pass 2026-11-12, owner: long blades and short ones): every blade of every tuft its own length, 0.55 … 1.45
          // (more short than long), from its angle in the tuft × the tuft's seed — the tufts are one shared shape, so they repeated
          + (gf ? '\n  if (pk_h > 0.5 && (gfAgeOut > 0.5 || gfCardOut > 0.5 || fract(gfSeedOut * 3.71) >= ' + HERO().toFixed(4) + ')) transformed = vec3(0.0);' : '')
          + (gf ? '\n  if (gfC.z >= 2.0 && gfCardOut < 0.5) { float gfL = fract(sin(pk_a * 91.7 + gfSeedOut * 13.1) * 43758.5453), gfLk = 0.55 + 0.9 * gfL * sqrt(gfL); transformed *= vec3(mix(1.0, gfLk, 0.5), gfLk, mix(1.0, gfLk, 0.5));'
          // (a short clump's blades LIE: each turned outwards about its root, in the plane of its bend, by up to gfLod2.w rad — grassfield.js gfFlatOut)
          + ' if (gfFlatOut > 0.0) { float th = gfFlatOut * gfLod2.w * (0.7 + 0.6 * fract(gfL * 7.31)), cs = cos(th), sn = sin(th); vec2 bd = vec2(-sin(pk_a), cos(pk_a)); float u = dot(transformed.xz, bd), u2 = u * cs + transformed.y * sn; transformed.y = -u * sn + transformed.y * cs; transformed.xz += bd * (u2 - u); } }' : '')
          // CANOPY AO (realism pass 2026-11-12, owner: "an AO solution"): the sky reaching a point inside a canopy falls off with the leaf
          // mass above it (Beer–Lambert): exp(−k · density · depth), depth = 1 − the blade's height (a lying blade counts as higher: it lies in
          // the open), floor 0.2. The SKY only (indirect diffuse and its reflections, in the fragment): the sun has real shadows now.
          // Quality 'grass.ao' (k, 1.6; 0 = off)
          + (gf ? '\n  vGfAge = gfAgeOut;' : '')
          + (gf ? '\n  vGfAO = gfCardOut > 0.5 ? 1.0 : max(0.2, exp(-' + AOK().toFixed(3) + ' * gfDensOut * (1.0 - max(pk_k / 6.0, gfFlatOut * 0.7))));' : '')
          + wind + (gf ? '\n  vGfPatch = gfShadeOut < -0.5 ? 1.0 : (gfCardOut > 0.5 ? clamp(1.0 - gfShadeOut / max(gfHhOut, 1e-4), 0.0, 1.0) : smoothstep(gfShadeOut - 0.015, gfShadeOut + 0.025, transformed.y * gfHhOut));'
          + '\n  if (gfC.z >= 2.0) transformed = (gfM * vec4(transformed, 1.0)).xyz;\n  vGfFleck = fract(sin(dot(floor(transformed.xz * 25.0), vec2(12.9898, 78.233))) * 43758.5453);' : '');
      mt.userData.vertex = { MAIN, BEGIN };
      const gfHook = (sh) => {
        if (pk) {
          sh.vertexShader = PK_HEAD + (gf ? root.GrassField.GLSL : '') + sh.vertexShader
            .replace('void main() {', MAIN(tex))
            .replace('#include <beginnormal_vertex>', 'float pk_sd = pk_s > 1.5 ? 0.0 : pk_s * 2.0 - 1.0, pk_t = pk_k / 6.0; vec3 objectNormal = normalize(mix(vec3(-sin(pk_a) * 0.35, 0.93, cos(pk_a) * 0.35), '
              + 'normalize(vec3(-sin(pk_a) + cos(pk_a) * pk_sd * 0.45, 0.25 + 0.6 * pk_t, cos(pk_a) + sin(pk_a) * pk_sd * 0.45)), ' + NK().toFixed(3) + '));' + (gf
              ? '\n  if (gfFlatOut > 0.0) objectNormal = normalize(objectNormal + vec3(0.0, gfFlatOut * 1.2, 0.0));   // (a lying blade faces the sky more)'
              + '\n  { mat3 gm = mat3(gfM); objectNormal /= max(vec3(dot(gm[0], gm[0]), dot(gm[1], gm[1]), dot(gm[2], gm[2])), vec3(1e-12)); objectNormal = gm * objectNormal; }' : ''))
            .replace('#include <color_vertex>', /* (vColor is a vec4 in newer three.js builds, a vec3 - a vec4 only with vertex alpha - in the app's: the test read 'vec4' in the app's chunk too and broke every grass shader there, 2026-12-11) */ (/vColor\s*=\s*vec3/.test(THREE.ShaderChunk.color_vertex || '') ? '\n#ifdef USE_COLOR_ALPHA\n  vColor = vec4(1.0);\n#endif\n  ' : 'vColor = vec4(1.0); ') + `vColor.xyz = vec3(pk_g, pk_g * 1.02, pk_g * 0.92) * (pk_h > 0.5 ? vec3(0.88, 1.12, 0.78) : vec3(1.0));   // (a hero blade: a fresher green)
          #ifdef USE_INSTANCING_COLOR
          vColor.xyz *= instanceColor.xyz;
          #endif` + (gf ? '\n  vColor.xyz *= gfCol;\n  if (gfCardOut < 0.5) vColor.xyz = gfBlade(vColor.xyz, pk_a, pk_k / 6.0);' : ''));
          if (gf) {
            Object.assign(sh.uniforms, root.GrassField.uniforms(THREE));
            // billboard cards (the far ring: render/grasscards.js): their blades' alpha cuts the quad, their grey × the tuft's colour
            if (root.GrassCards) sh.uniforms.gfCards = root.GrassCards.texture(THREE);
            if (root.GrassCards && root.GrassCards.bakedFlag) sh.uniforms.gfCardsBaked = root.GrassCards.bakedFlag(THREE);
            sh.vertexShader = 'varying vec4 vGfCard;\nvarying float vGfFleck;\nvarying float vGfPatch;\nvarying float vGfAO;\nvarying float vGfAge;\n' + sh.vertexShader.replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n  if (gfCardOut > 0.5) transformedNormal = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));');
            sh.fragmentShader = 'uniform sampler2D gfCards;\nuniform float gfCardsBaked;\nvarying vec4 vGfCard;\nvarying float vGfAO;\nvarying float vGfAge;\n#define GF_RAMP0 ' + (AOK() > 0 ? '0.75' : '0.45') + '\n' + sh.fragmentShader
              .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n  reflectedLight.indirectDiffuse *= clamp(vGfAO, 0.2, 1.0); reflectedLight.indirectSpecular *= clamp(vGfAO, 0.2, 1.0);'
                // CARDS MATCH THE BLADES (2026-11-12, owner: "from this angle the zoom is not seamless"): a card is a flat quad facing up — it
                // mirrored the blue sky (measured far off: cards rgb 26 57 44 against the blades' 61 76 10). A card stands for a canopy seen
                // from afar: its sky light × the canopy's mean visibility (Quality 'grass.cardSky', 0.7), its sky reflection × 0.25
                + '\n  if (vGfCard.w > 0.5) { reflectedLight.indirectDiffuse *= ' + Number(Q('grass.cardSky', 0.7)).toFixed(3) + '; reflectedLight.indirectSpecular *= 0.25; }')
              .replace('#include <color_fragment>', `#include <color_fragment>
  if (vGfCard.w > 0.5) {
    vec2 gfCu = vec2(clamp(vGfCard.x, 0.01, 0.99), floor(vGfCard.z + 0.5) + clamp(vGfCard.y, 0.01, 0.99));
    float gfTop = smoothstep(0.35, 0.8, vGfCard.w - 1.0);                // the camera's elevation over the card: the view from above
    vec4 gfCd = texture2D(gfCards, vec2(gfCu.x, gfCu.y / 8.0));
    if (gfTop > 0.0) gfCd = mix(gfCd, texture2D(gfCards, vec2(gfCu.x, (gfCu.y + 4.0) / 8.0)), gfTop);
    // MIP-AWARE ALPHA: a far card's thin blades average below the cut and the ground showed through (owner 2026-10-30: the billboards
    // looked see-through and pale beside the blades) — the alpha grows with the mip level, so a card covers like the blades it stands for
    vec2 gfTs = vec2(256.0, 1024.0), gfDx = dFdx(vec2(gfCu.x, gfCu.y / 8.0) * gfTs), gfDy = dFdy(vec2(gfCu.x, gfCu.y / 8.0) * gfTs);
    float gfMip = max(0.0, 0.5 * log2(max(dot(gfDx, gfDx), dot(gfDy, gfDy))));
    if (gfCd.a * (1.0 + 0.35 * gfMip) < 0.45) discard;
    // a card is lit flat-on where real blades tilt and shade each other: its tone brought to the blades' (× 0.66 level, × 0.58 from above)
    // drawn cards: their tone brought to the blades' by hand; BAKED cards (render/grasscards.js impostors) carry the blades' own colour
    // ratio and root-to-tip ramp (stored at half): the card's own vertex ramp divided out, the texel × 2 in its place
    // (only the ramp — vColor also holds the tuft's colour: the ramp rebuilt from the card's height, vGfCard.y, as the vertex made it)
    if (gfCardsBaked > 0.5) { float gfG = GF_RAMP0 + (1.0 - GF_RAMP0) * clamp(vGfCard.y, 0.0, 1.0); diffuseColor.rgb = diffuseColor.rgb / vec3(gfG, gfG * 1.02, gfG * 0.92) * gfCd.rgb * 2.0 * vec3(${CT().map((v) => v.toFixed(3)).join(', ')}); }   // (× grass.cardTint: what a flat sunlit card lacks — the canopy's self-shadow, calibrated against the blades)
    else diffuseColor.rgb *= gfCd.rgb * mix(0.66, 0.58, gfTop);
  }`);
          }
          if (tex) {
            // the blade's own maps (render/grassfield.js blades): colour ratio × the tuft's colour, gloss, light through
            const B = root.GrassField.blades(THREE);
            sh.uniforms.gfCanopyK = { value: Q('grass.canopy', 0.3) };
            sh.uniforms.gfBlades = B.col; sh.uniforms.gfBladeMat = B.mat; sh.uniforms.gfGloss = mt.userData.gloss; sh.uniforms.gfTrans = mt.userData.trans; sh.uniforms.gfTexNear = mt.userData.texNear; sh.uniforms.gfTexPx = mt.userData.texPx;
            sh.vertexShader = 'uniform float gfTexNear;\nuniform float gfTexPx;\nvarying vec2 vGfUv;\nvarying float vGfSlot;\nvarying float vGfTexK;\n' + sh.vertexShader;
            // the maps only where they show (measured: fetched on every blade they cost 4.4 ms of 10 on the Farnsworth meadow); a far
            // blade takes the atlas's mean: ratio 1, some gloss, the light through a green blade
            sh.fragmentShader = 'uniform sampler2D gfBlades;\nuniform sampler2D gfBladeMat;\nuniform float gfGloss;\nuniform float gfTrans;\nvarying vec2 vGfUv;\nvarying float vGfSlot;\nvarying float vGfTexK;\n' + sh.fragmentShader
              .replace('#include <color_fragment>', `#include <color_fragment>
  vec3 gfMat = vec3(0.35, 0.55, 0.0);
  if (vGfTexK > 0.004 && vGfCard.w < 0.5) {                            // (a card has its own blades)
    vec2 gfBu = vec2((floor(vGfSlot + 0.5) + clamp(vGfUv.x, 0.04, 0.96)) / 8.0, clamp(vGfUv.y, 0.002, 0.998));
    // (no 'flat': ANGLE on D3D11 emulates it by un-indexing the mesh — measured +4.4 ms on 20 M blade triangles)
    vec3 gfR = texture2D(gfBlades, gfBu).rgb * 2.0;
    diffuseColor.rgb *= mix(vec3(1.0), gfR * gfR, vGfTexK);              // the ratio, display → linear (γ 2: one multiply)
    gfMat = mix(gfMat, texture2D(gfBladeMat, gfBu).rgb, vGfTexK);
  }`)
              .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.3, gfMat.r * gfGloss);'
                // (gloss by age, 2026-11-12: young blades waxier × 0.8, old dried ones matte ≥ 0.85)
                + '\n  if (vGfCard.w > 0.5) roughnessFactor = 0.95;'
                + '\n  roughnessFactor = vGfAge > 1.5 ? max(roughnessFactor, 0.85) : vGfAge > 0.5 ? roughnessFactor * 0.8 : roughnessFactor;')
              // light THROUGH the blade: the sun behind it, as much as reaches this blade (directLight = the last sun, shadowed)
              // CANOPY SHADOW (realism pass 2026-11-12): the sun reaching depth d inside the grass falls off with the canopy above it
              // along the sun's slant — exp(−k · d / sin(sun height)): a low sun lights the tips only, a high one reaches the base; sun
              // FLECKS (a 4 cm hash on the ground) let some through the gaps. The sun only: the sky's share stays the root ramp (vColor).
              // Inside three's light loop (each directional light), so the light through the blade below follows. Quality 'grass.canopy'.
              // (measured 2026-11-12, RTX 5090 ultra, the bench's meadow scene: ~0.9 ms a frame with the fleck hashed per pixel → per vertex)
              .replace('void main() {', `uniform float gfCanopyK;
  varying float vGfFleck;
  varying float vGfPatch;
  float gfCanopy(vec3 L) {
    float se = max(dot(L, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), 0.06);
    // FIREFLIES (owner 2026-11-28, measured: 15–25 clipped-white specks a megapixel, flickering as the blades sway): with MSAA a pixel a
    // thin blade only grazes is shaded at its CENTRE, outside the triangle — the varyings are EXTRAPOLATED there (a tip's height past 1,
    // a fleck below 0) and exp() of them ran up to white. Every input clamped to its true range: 0 specks, the same mean (dev/grass-lab)
    float gfY = clamp(vGfCard.y, 0.0, 1.0), gfFl = clamp(vGfFleck, 0.0, 1.0);
    return (vGfCard.w > 0.5 ? 1.0 : exp(-gfCanopyK * (1.0 - gfY) / se * (0.35 + 1.3 * gfFl))) * clamp(vGfPatch, 0.0, 1.0);
  }
void main() {`)
              .replace('#include <lights_fragment_begin>', (root.THREE && THREE.ShaderChunk && THREE.ShaderChunk.lights_fragment_begin && THREE.ShaderChunk.lights_fragment_begin.indexOf(GF_DIRLINE) >= 0
                ? THREE.ShaderChunk.lights_fragment_begin.split(GF_DIRLINE).join(GF_DIRLINE + ' directLight.color *= gfCanopy(directLight.direction);')
                : '#include <lights_fragment_begin>') + `
  #if NUM_DIR_LIGHTS > 0
  #ifdef GF_BACKLIT
  // BACK-LIGHT (realism pass 2026-11-12, owner: light and shadow): light through a thin leaf leaves it a more saturated yellow-green
  // than it reflects (the blue is absorbed in the leaf); it scatters FORWARD — a bright peak towards the sun and a broad glow round
  // it — and the tips, thin and above the canopy, pass the most while the roots sit in the canopy's shade (the blade's height, 0 … 1).
  // Dead (straw) blades keep their own warm colour: backlit dry grass glows gold.
  { float gfC = saturate(dot(directLight.direction, -geometryViewDir));
    float gfC2 = gfC * gfC, gfLobe = (0.65 * gfC2 * gfC + 0.35) * gfC2;          // 0.65 · cos⁵ + 0.35 · cos² (multiplies, no pow)
    float gfH = 0.3 + 0.7 * clamp(vGfCard.y, 0.0, 1.0);                    // (clamped: MSAA extrapolates past a blade's tip — see gfCanopy)
    vec3 gfTint = diffuseColor.rgb * vec3(1.3, 1.2, 0.55);
    reflectedLight.directDiffuse += directLight.color * gfTint * gfMat.g * gfTrans * gfLobe * gfH * 1.6;
    // DIFFUSE TRANSMISSION (2026-11-12, owner: "translucency"): a thin leaf passes about as much light as it reflects, scattered on its
    // far side — so a blade whose face is turned AWAY from the sun glows softly from any view (Lambert on its back: −N·L), tinted by
    // the leaf, as much as its map lets through; old dried blades pass a third of it. Shadowed light (directLight.color) only.
    float gfNL = dot(normal, directLight.direction);
    reflectedLight.directDiffuse += directLight.color * gfTint * gfMat.g * gfTrans * max(-gfNL, 0.0) * (vGfAge > 1.5 ? 0.35 : 1.0) * 1.5 * RECIPROCAL_PI; }
  #else
  reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * gfMat.g * gfTrans * pow(saturate(dot(directLight.direction, -geometryViewDir)), 2.0);
  #endif
  #endif`);
            if (bl & 1) sh.fragmentShader = '#define GF_BACKLIT\n' + sh.fragmentShader;
          }
        }
        if (mt.userData.wind) { sh.uniforms.uTime = mt.userData.time; sh.uniforms.uWind = root.Wind ? root.Wind.uniform(THREE) : { value: new THREE.Vector4(1, 0, 1, 1) }; sh.vertexShader = 'uniform float uTime;\nuniform vec4 uWind;\n' + sh.vertexShader; }
        sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', BEGIN());
      };
      // (gfRaw: the hook itself, before any other module wraps it — render/grassringlive.js builds its ring copies on it)
      mt.onBeforeCompile = gfHook; mt.userData.gfRaw = gfHook;
      mt.customProgramCacheKey = () => 'ex3d-grass' + (mt.userData.wind ? '-wind' : '') + (pk ? '-packed' : '') + (gf ? '-gf5' : '') + (tex ? '-tex' : '') + (bl ? '-bl' + bl : '');
    }
    MAT.set(THREE, mt);
    return mt;
  }


  // GRASS SHADOWS (realism pass 2026-11-12, owner: "an AO and shadow solution that makes the grass project shadows — no amount of
  // geometry will fake that"): the near blades draw into the sun's shadow map with THIS depth material — the grass material's own vertex
  // code (MAIN / BEGIN: the tuft's place, its blades' lengths, lie, wind), so the shadows fall where the blades stand. Far cards are clipped
  // out (a card is a quad: it would cast a rectangle). The shadow map frames the whole model (view3d.js): on a 5 × 5 m patch a texel is
  // 2–3 mm (blades shade blades), on a site of 90 m ~4 cm (clumps shade their neighbours). Quality 'grass.castShadow' (true).
  const DEPTH = new WeakMap();
  function depthMaterial(THREE) {
    const mt = material(THREE), V = mt.userData.vertex; if (!V || !packed(THREE) || !gpu(THREE)) return null;
    let d = DEPTH.get(THREE); if (d && d.userData.of === mt) return d;
    d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    d.userData.of = mt;
    const dHook = (sh) => {
      Object.assign(sh.uniforms, root.GrassField.uniforms(THREE));
      if (mt.userData.wind) { sh.uniforms.uTime = mt.userData.time; sh.uniforms.uWind = root.Wind ? root.Wind.uniform(THREE) : { value: new THREE.Vector4(1, 0, 1, 1) }; }
      sh.vertexShader = PK_HEAD + root.GrassField.GLSL + 'varying vec4 vGfCard;\nvarying float vGfFleck;\nvarying float vGfPatch;\nvarying float vGfAO;\nvarying float vGfAge;\n' + (mt.userData.wind ? 'uniform float uTime;\nuniform vec4 uWind;\n' : '')
        + sh.vertexShader.replace('void main() {', V.MAIN(false)).replace('#include <begin_vertex>', V.BEGIN())
          .replace('#include <project_vertex>', '#include <project_vertex>\n  if (gfCardOut > 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
    };
    d.onBeforeCompile = dHook; d.userData.gfRaw = dHook;                    // (gfRaw: as the material's — render/grassringlive.js)
    d.customProgramCacheKey = () => 'ex3d-grass-depth' + (mt.userData.wind ? '-wind' : '') + '-' + (mt.userData.backlit || 0);
    DEPTH.set(THREE, d);
    return d;
  }
  // a chunk's mesh casts (near: its blades resolve in the map), with the depth material
  // (every level casts — 2026-11-12, owner: "from this angle the zoom is not seamless": only the near level cast, and past it the canopy
  // lost its self-shadow and turned bright along the chunks' staircase. Quality 'grass.castLevels' (2) = the farthest level that casts)
  const castOf = (THREE, level) => (level <= Q('grass.castLevels', 2) && Q('grass.castShadow', true) !== false ? depthMaterial(THREE) : null);

  // ── lawns → chunk descriptors ───────────────────────────────────────────────
  // (+ the endless terrain's grass band round the project, a virtual terrain: render/overflow.js)
  function lawnsOf(model) { const L = ((model && model.elements) || []).filter((e) => e.type === 'lawn' && e.grass !== 'none' && Array.isArray(e.pts) && e.pts.length >= 3), V = root.Overflow ? root.Overflow.lawn(model) : null; return V ? L.concat([V]) : L; }
  // Live grass for this model: one Group per lawn, chunks filled in by tick(). For the fast view and SSGI.
  // what stands on (or at the edge of) a lawn: walls and slab edges as segments, columns and tree trunks as circles (mm), near its box
  function obstaclesOf(model, lw) {
    const P = lw.e.pts; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const M = 600, near = (ax, ay, bx, by) => Math.max(ax, bx) > x0 - M && Math.min(ax, bx) < x1 + M && Math.max(ay, by) > y0 - M && Math.min(ay, by) < y1 + M, out = [];
    for (const e of model.elements || []) {
      if (e.type === 'wall' && e.a && e.b) { if (near(e.a.x, e.a.y, e.b.x, e.b.y)) out.push({ x1: Math.round(e.a.x), y1: Math.round(e.a.y), x2: Math.round(e.b.x), y2: Math.round(e.b.y) }); }
      else if (e.type === 'slab' && e.pts && e.pts.length > 2) e.pts.forEach((a, i) => { const b = e.pts[(i + 1) % e.pts.length]; if (near(a.x, a.y, b.x, b.y)) out.push({ x1: Math.round(a.x), y1: Math.round(a.y), x2: Math.round(b.x), y2: Math.round(b.y) }); });
      else if (e.type === 'column' && near(e.x, e.y, e.x, e.y)) out.push({ x: Math.round(e.x), y: Math.round(e.y), r: Math.round(Math.max(+e.w || 300, +e.d || 300) / 2) });
    }
    for (const t of lw.trees || []) if (near(t.x, t.y, t.x, t.y)) out.push({ x: Math.round(t.x), y: Math.round(t.y), r: 150 });
    return out;
  }
  // where the trees stand and how wide they are (fallen leaves heap under them) — their level-2 shapes' crowns (prepTasks grows them ahead)
  function crownsOf(model) {
    const crowns = [];
    if (root.TreeLOD && root.TREES) for (const p of root.TreeLOD.plantsOf(model, {})) { const sh = root.TREES.shape(p.spec, 2); crowns.push({ x: p.x, y: p.y, r: Math.max(...sh.crown) * p.s, autumn: p.spec.season === 'autumn' }); }
    return crowns;
  }
  // one lawn's live record: its chunks, colours, greenery settings, its group (objects() — and prepTasks, for its map)
  function lawnRec(THREE, model, e, st, crowns) {
    const find = (m) => (model.materials || []).find((x) => x.id === m);
    const c1 = new THREE.Color((find(e.materialId || 'mat-cesped') || { surface: '#5a8738' }).surface), c2 = new THREE.Color((find(e.stripeMaterialId || 'mat-cesped-2') || { surface: '#679242' }).surface);
    const group = new THREE.Group(); group.userData = { id: e.id, grass: true };
    // (owner 2026-11-19: "reducing scale to 0.5 makes a sparser, non-consistent grass") — the CHUNK scales with the grass: tufts per chunk
    // = density / s² × C², so at a fixed C a small scale ran into the 60 000-a-chunk cap and the budget's chunk steps (sparse, patchy).
    // C ∝ s keeps every chunk's count (and so the LOD, budget and build cost per chunk) what it is at the reference scale 0.75
    const gsE = GS() * Math.max(0.25, Math.min(2, +e.gscale || 1));
    const C = Math.max(1500, Q('grass.chunk', 8) * 1000 * Math.min(1, gsE / 0.75));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of e.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    // LAZY CHUNKS (2026-11-26, a 2 km meadow: a record for every 8 m cell of the whole lawn — 62 k records, 23 MB, every one walked by each
    // tick; 10 km would be 1.5 M): a chunk's record is made when the camera comes within its far ring (tick → nearCells) and forgotten once
    // it is far again with nothing built — the records follow the camera, not the lawn's area. Whether a cell is on the lawn is asked once
    // (lw.off keeps the cells that are not, cleared when it grows).
    const chunks = new Map(), off = new Set();
    const cellOf = (ix, iy) => {
      const k = ix + ',' + iy; let ch = chunks.get(k); if (ch) return ch; if (off.has(k)) return null;
      const cx = (ix + 0.5) * C, cy = (iy + 0.5) * C;
      // any part of the chunk on the lawn (its centre, a corner, or a lawn corner inside it)
      const hit = inside(e.pts, cx, cy) || [[0, 0], [1, 0], [0, 1], [1, 1]].some(([u, v]) => inside(e.pts, ix * C + u * C, iy * C + v * C)) || e.pts.some((p) => p.x >= ix * C && p.x <= (ix + 1) * C && p.y >= iy * C && p.y <= (iy + 1) * C);
      // (a chunk wholly inside one of its holes grows nothing: none — the endless terrain's band is mostly hole)
      const inHole = hit && Array.isArray(e.holes) && e.holes.some((h) => h.length >= 3 && [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]].every(([u, v]) => inside(h, ix * C + u * C, iy * C + v * C)) && !e.pts.some((p) => inside(h, p.x, p.y)));
      if (hit && !inHole) { ch = { ix, iy, cx, cy, mesh: null, level: -1 }; chunks.set(k, ch); return ch; }
      off.add(k); return null;
    };
    const chunkBox = { i0: Math.floor(x0 / C), i1: Math.ceil(x1 / C) - 1, j0: Math.floor(y0 / C), j1: Math.ceil(y1 / C) - 1 };
    const lw = { e, top: st.elevation + (+e.z || 0), C, c1, c2, group, chunks, cellOf, off, chunkBox, stripes: e.stripes !== false,
      a: (+e.stripeAngle || 0) * Math.PI / 180, w: Math.max(200, +e.stripeW || 1100), H: (+e.bladeH || 70) * (e.grass === 'meadow' ? 4 : e.grass === 'wild' ? 2.5 : 1) * gsE, slim: e.grass === 'wild' ? 0.63 : 1, tufts: e.scatter === false ? 0 : (+e.tufts || 60) / (gsE * gsE), gs: gsE,
      // the greenery maker (render/greenery.js)
      dry: +e.dry || 0, dryScale: +e.dryScale || 9000, bumps: +e.bumps || 0, clump: +e.clump || 0, clover: +e.clover || 0, leaves: +e.leaves || 0, weeds: +e.weeds || 0, dandelions: +e.dandelions || 0, flowers: +e.flowers || 0,
      tussocks: +e.tussocks || 0, seedheads: +e.seedheads || 0, ferns: +e.ferns || 0, herbs: +e.herbs || 0, sedges: +e.sedges || 0, shrubs: +e.shrubs || 0, hue: e.hue != null ? +e.hue : 0, yellow: new THREE.Color('#8e9a44'),
      // (the species mix and how evenly it spreads — 2026-11-12: missing here, so no terrain type's own flowers ever reached the live view)
      flowerMix: e.flowerMix || '', flowerSpread: +e.flowerSpread || 0,
      flowerColor: e.flowerColor || '#8a6fd1', seed: +e.seed || 1, inside, trees: crowns, autumn: crowns.some((c) => c.autumn), straw: new THREE.Color('#b9a263') };
    // is (x, y) on the grass? the outline minus the holes (cut-outs and any water on it): blades, leaves, weeds and flowers all ask this
    // (render/grassfield.js bindLawn: the same questions the details worker asks — render/greenjobs.js)
    if (root.GrassField && root.GrassField.bindLawn) root.GrassField.bindLawn(lw); else {
    const onLand = (x, y) => (root.CARVE ? root.CARVE.contains(e.pts, lw.holes || (lw.holes = root.CARVE.holesOf(root.Store && root.Store.state && root.Store.state.model, e)), x, y) : inside(e.pts, x, y));
    // … and not under its painted water: the relief there is below the water level (leaves, dandelions, weeds, flowers keep out)
    const GFw = root.GrassField, lvlW = (e.waterLevel != null ? +e.waterLevel : -150) + 30;
    const nearW = (x, y) => [[0, 0], [250, 0], [-250, 0], [0, 250], [0, -250]].some(([dx, dy]) => GFw.groundAt(lw, x + dx, y + dy) === GFw.WATER_G);   // (in it or on its shore)
    lw.onLand = onLand; lw.waterZ = e.waterLevel != null ? +e.waterLevel : -150;          // (water lilies: on the outline, at the water's surface)
    lw.waterAt = (x, y) => { const l = GFw && GFw.waterLevelAt ? GFw.waterLevelAt(e, x, y) : null; return l == null ? lw.waterZ : l; };   // (its own pond's level)
    lw.on = (x, y) => onLand(x, y) && !(lw.gf && GFw && GFw.hasWater && GFw.hasWater(lw.e) && GFw.heightAt(lw, x, y) < (GFw.waterLevelAt ? (GFw.waterLevelAt(e, x, y) ?? lvlW - 30) + 30 : lvlW) && nearW(x, y));
    }
    lw.turf = [(c1.r + c2.r) / 2, (c1.g + c2.g) / 2, (c1.b + c2.b) / 2];      // the turf's colour: the overlay's reference
    lw.types = root.GrassField ? (root.GrassField.TYPES[e.grass] || root.GrassField.TYPES.short) : [0];   // its blade types (atlas slots)
    lw.group = group;
    return lw;
  }
  // PREPARATION TASKS (2026-11-26, the beach cottage — docs/PERF-walk-cottage-2026-11-25.md: the grass's build task was ONE 1.7 s frame —
  // ~1.1 s growing every plant's level-2 shape for the fallen leaves' crowns, ~0.5 s baking the lawn's field map): View3D's progressive build
  // runs these before objects(): one task per crown shape not grown yet, then each lawn's map in bands (GrassField.bakeSteps, stored where
  // map() finds it). Quality 'grass.bakeSteps' (32 bands a phase). objects() then finds both ready.
  function prepTasks(THREE, model, opts) {
    opts = opts || {};
    const out = [], GF = root.GrassField;
    if (!THREE.InstancedMesh) return out;
    // (grass OFF: no crowns to heap leaves under — but the lawn's map is still baked: the painted ground reads it, below)
    if (Q('grass.on', true) && root.TreeLOD && root.TREES && root.TREES.keyOf && root.TREES.has) {
      const seen = new Set(), seenSpec = new Set();                     // (a wood's plants share their spec objects: each asked once)
      for (const p of root.TreeLOD.plantsOf(model, {})) {
        if (seenSpec.has(p.spec)) continue; seenSpec.add(p.spec);
        const k = root.TREES.keyOf(p.spec, 2); if (seen.has(k) || root.TREES.has(p.spec, 2)) continue; seen.add(k);
        out.push(() => { root.TREES.shape(p.spec, 2); });
      }
    }
    if (!GF || !GF.bakeSteps || !GF.mapReady) return out;
    const stories = new Map((model.stories || []).map((s) => [s.id, s])), n = Math.max(1, Q('grass.bakeSteps', 32) | 0);
    for (const e of lawnsOf(model)) {
      if (opts.storyIds && opts.storyIds.indexOf(e.storyId) === -1) continue;
      if (root.Layers && !root.Layers.isVisible(e)) continue;
      const st = stories.get(e.storyId); if (!st) continue;
      // the record (no crowns: the map's noise does not read them) and its holes, made by the first task; done already → nothing
      let steps = null;
      const first = () => {
        const lw = lawnRec(THREE, model, e, st, []);
        lw.holes = root.CARVE ? root.CARVE.holesOf(model, e) : [];
        steps = GF.mapReady(lw) ? [] : GF.bakeSteps(lw, n, { store: true });
      };
      const N = 3 * n + 2;
      for (let i = 0; i < N; i++) out.push(() => { if (i === 0) first(); if (steps && steps[i]) steps[i](); });
    }
    return out;
  }
  function objects(THREE, model, opts) {
    opts = opts || {};
    if (opts.plain) PLAIN.add(THREE);
    const out = [], list = [];
    const LK = opts.key || THREE;                                     // (the live state's key: a sandbox has its own — js/brushmaker.js)
    if (!THREE.InstancedMesh) { LIVE.set(LK, list); return out; }
    // GRASS OFF (Quality 'grass.on' false: the minimal tier, a view's preset Off) = no BLADES, not no ground: the lawns, their map and
    // their painted ground (beds, sand, gravel, verges: render/terrainground.js) are built as ever, tick() draws no tufts. (It returned
    // here: the whole terrain bare turf — the rivers' beds, the beach, the sea floor green under the water, owner 2026-12-06)
    const blades = Q('grass.on', true) !== false && !opts.noBlades;            // (noBlades: refused by the memory budget — js/view3d.js)
    const stories = new Map((model.stories || []).map((s) => [s.id, s]));
    // (the crowns only when there is a lawn to heap leaves on — 2026-11-26, a 1 000 000-tree wood without one: 715 ms for nothing)
    const lawns = lawnsOf(model), crowns = lawns.length && blades ? crownsOf(model) : [];
    for (const e of lawns) {
      if (opts.storyIds && opts.storyIds.indexOf(e.storyId) === -1) continue;
      if (root.Layers && !root.Layers.isVisible(e)) continue;
      const st = stories.get(e.storyId); if (!st) continue;
      const lw = lawnRec(THREE, model, e, st, crowns); lw.noBlades = !blades;
      list.push(lw); out.push(lw.group);
    }

    if (root.GrassField) {
      for (const lw of list) { if (!lw.holes) lw.holes = root.CARVE ? root.CARVE.holesOf(model, lw.e) : []; lw.gf = root.GrassField.map(lw); root.GrassField.paintFill(lw); }
      // EDGES: taller grass along what the mower cannot reach — walls, slab edges, columns, tree trunks (GrassField.growAround)
      if (blades && root.GrassField.growAround && Q('grass.edgeGrow', 0.6) > 0) for (const lw of list) root.GrassField.growAround(THREE, lw, obstaclesOf(model, lw), Q('grass.edgeBand', 350), Q('grass.edgeGrow', 0.6));   // (the CPU tufts read the paint too)
      if (gpu(THREE)) {
        root.GrassField.prepare(THREE, opts.packWith ? opts.packWith.filter((l) => !list.includes(l)).concat(list) : list);   // (packWith: a sandbox's terrain after the view's — js/brushmaker.js)
        // the painted ground (dirt, leaves, gravel …: render/terrainground.js), in the terrain's own group
        if (root.TerrainGround) for (const lw of list) { const me = root.TerrainGround.mesh(THREE, lw); if (me) lw.group.add(me); }
        // the terrain lines in 3D (render/terrainheight.js)
        if (root.TerrainHeight) for (const lw of list) { const ln = root.TerrainHeight.lines3d(THREE, lw); if (ln) { ln.userData.lines = true; lw.group.add(ln); } }
      }
    }
    { const old = LIVE.get(LK); if (old && root.GrassRingLive) for (const l of old) if (!list.includes(l)) root.GrassRingLive.release(l); }
    LIVE.set(LK, list);
    epoch++;
    return out;
  }

  // One chunk at one level: count = density × area / 4^level (its share of the budget: the first n), clipped to the lawn —
  // placed on the GPU in the live view, on the CPU for the path tracer / SSGI's WebGPU build (the same tufts: render/grassfield.js)
  // (the counts alone: the details worker's jobs ask them too — render/greenjobs.js)
  function countsOf(lw, level, frac) {
    // (no tufts where the terrain grows no grass, or while its paint is still coming — render/grassfield.js grassy; its details still build)
    const GFg = root.GrassField, grows = !GFg || !GFg.grassy || GFg.grassy(lw.e) === true;
    const P = root.GrassPrefs, dens = (grows ? 1 : 0) * Q('grass.density', 260) * (P ? P.lawnK(lw, 'density') : 1) * (lw.tufts / 60) / Math.pow(4, level), C = lw.C, area = (C / 1000) * (C / 1000);
    const full = Math.min(60000, Math.round(dens * area)), n = Math.round(full * Math.min(1, frac || 1));
    const wide = level === 0 ? 1 : level === 1 ? 1.5 : 2.4, hk = Q('grass.height', 1) * (P ? P.lawnK(lw, 'height') : 1);
    lw.detailsK = P ? P.lawnK(lw, 'details') : 1;                       // render/greenery.js: weeds, flowers, leaves ×
    const full0 = Math.min(60000, Math.round(dens * Math.pow(4, level) * area));        // the level-0 count: the continuous LOD's rank
    // (slim: wild grass is 2.5 × as tall but stays as slender as mown grass — a tuft's width scales with its height otherwise: ribbons)
    return { full, n, wide, hk, full0 };
  }
  function buildChunk(THREE, lw, ch, level, frac, segs, det, bare) {
    const { full, n, wide, hk, full0 } = countsOf(lw, level, frac);
    return gpu(THREE) ? gpuChunk(THREE, lw, ch, level, segs, full, n, lw.slim || 1, lw.H * hk, full0, det, bare) : cpuChunk(THREE, lw, ch, level, segs, bare ? 0 : n, wide * (lw.slim || 1), hk, n / Math.max(1, full));
  }
  // the chunk's tufts into S × S InstancedMeshes (each its own bounding sphere: a chunk half in view draws only its cells in view)
  function cellMeshes(THREE, lw, ch, level, segs, frac, S, cw, M, CO, cell, per, k) {
    const C = lw.C;
    const g = new THREE.Group(), geo = tuftGeo(THREE, level, segs, bladeK(lw, lw.H * Q('grass.height', 1))), mat = material(THREE), cy = lw.top * MMm;
    // the tufts by cell in ONE pass (a counting sort; each cell keeps the random order, so its first n are an even thinning)
    const at = new Uint32Array(S * S + 1); for (let c = 0; c < S * S; c++) at[c + 1] = at[c] + per[c];
    const order = new Uint32Array(Math.max(1, k)), fill = at.slice(0, S * S);
    for (let i = 0; i < k; i++) order[fill[cell[i]]++] = i;
    for (let c = 0; c < S * S; c++) {
      if (!per[c] && (c || k)) continue;
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, per[c]));
      const IM = im.instanceMatrix.array, IC = new Float32Array(Math.max(1, per[c]) * 3);
      for (let j = 0; j < per[c]; j++) {
        const i = order[at[c] + j], a = i * 16, b = j * 16;
        for (let t = 0; t < 16; t++) IM[b + t] = M[a + t];
        IC[j * 3] = CO[i * 3]; IC[j * 3 + 1] = CO[i * 3 + 1]; IC[j * 3 + 2] = CO[i * 3 + 2];
      }
      im.instanceColor = new THREE.InstancedBufferAttribute(IC, 3);
      im.count = per[c];
      im.instanceMatrix.needsUpdate = true;
      // frustum culling per cell: a sphere round it
      const cx = (ch.ix * C + ((c % S) + 0.5) * cw) * MMm, cz = -(ch.iy * C + (Math.floor(c / S) + 0.5) * cw) * MMm;
      im.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), (cw * 0.75 + lw.H * 3) * MMm);
      im.frustumCulled = true;
      { const dm = castOf(THREE, level); im.castShadow = !!dm; if (dm) im.customDepthMaterial = dm; } im.receiveShadow = true;
      im.userData = { grass: true, id: lw.e.id, kind: 'tuft', turf: lw.turf, packed: packed(THREE), full: per[c] };
      im.matrixAutoUpdate = false;                                        // placed in world metres, never moves
      g.add(im);
    }
    g.matrixAutoUpdate = false;
    if (root.GREENERY) for (const d of root.GREENERY.chunk(THREE, lw, ch, level, frac)) { d.userData.turf = lw.turf; d.matrixAutoUpdate = false; g.add(d); }
    g.userData = { tufts: k };
    return g;
  }
  // the live view's chunk: S × S cell meshes, the level's tuft shared, each cell's list of tuft numbers; the vertex shader
  // places every tuft (render/grassfield.js). No matrices: 4 bytes a tuft instead of 76.
  // (det: the chunk's details already built — by the details worker, render/greenjobs.js; else built here)
  // (bare: the tufts are drawn by rings — render/grassringlive.js, 'grass.rings' — the chunk holds its details only)
  function gpuChunk(THREE, lw, ch, level, segs, full, n, wide, hMm, full0, det, bare) {
    // blades near, blades + billboard cards through the mid ring (the cards fade in as the blades thin: no steps), cards only far
    // (render/grasscards.js; Quality 'grass.cards'); a card's 'wide' < 0 says so to the shader
    const only = !!Q('grass.cardsOnly', false) && !!root.GrassCards;                 // the Billboards preset: cards in every ring (render/grassprefs.js)
    const cards = (level >= 1 || only) && root.GrassCards && Q('grass.cards', true) !== false && !tickNoCards;
    const kinds = bare ? [] : only ? ['card'] : level === 0 || !cards ? ['blade'] : level === 1 ? ['blade', 'card'] : ['card'];
    const C = lw.C, S = splitOf(level, C), cw = C / S, cy = lw.top * MMm, mat = material(THREE);
    const lists = root.GrassField.cellLists(lw, ch, full, S), g = new THREE.Group();
    let tufts = 0;
    for (let c = 0; c < S * S; c++) for (const kind of kinds) {
      const list = lists[c]; if (!list.length) continue;
      // with the smooth LOD every level draws the NEAR tuft (its blades, fewer segments far): a level's own tuft (2 / 3 blades, wider)
      // changed the cover and the colour chunk by chunk — squares from above (owner 2026-10-28); the shader widens what thins
      const smooth = Q('grass.smoothLod', true) !== false;
      const wk = bladeK(lw, hMm), base = kind === 'card' ? root.GrassCards.geometry(THREE) : smooth ? tuftGeo(THREE, 0, level === 0 ? segs : 1, wk) : tuftGeo(THREE, level, segs, wk), geo = new THREE.InstancedBufferGeometry();
      geo.index = base.index; for (const k of Object.keys(base.attributes)) geo.setAttribute(k, base.attributes[k]);
      root.GrassField.attrs(THREE, geo, lw, ch, kind === 'card' ? -Q('grass.cardWide', 1) : wide, hMm, list, full0);
      geo.instanceCount = root.GrassField.drawn(list, n); tufts += geo.instanceCount;
      const cx = (ch.ix * C + ((c % S) + 0.5) * cw) * MMm, cz = -(ch.iy * C + (Math.floor(c / S) + 0.5) * cw) * MMm;
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), (cw * 0.75 + lw.H * 3) * MMm);
      geo.boundingBox = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(cx, cy, cz), new THREE.Vector3(cw * MMm, lw.H * 6 * MMm, cw * MMm));
      const mesh = new THREE.Mesh(geo, mat);
      // (a CARD casts nothing — the depth material puts it off screen, gfCardOut — so it is not drawn in the shadow pass at all: the same
      //  shadows, ~1 100 fewer draws a redraw on the beach cottage, 2026-11-20)
      mesh.frustumCulled = true; { const dm = kind === 'card' ? null : castOf(THREE, level); mesh.castShadow = !!dm; if (dm) mesh.customDepthMaterial = dm; } mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
      mesh.raycast = () => {};                                           // the blades are no surface to pick (the lawn is)
      mesh.userData = { grass: true, id: lw.e.id, kind: 'tuft', turf: lw.turf, packed: true, gpu: true, full, full0, base, list, card: kind === 'card' };
      g.add(mesh);
    }
    g.matrixAutoUpdate = false;
    // the details (weeds, flowers, litter, twigs …): a failure there is reported once and the grass still draws — one bad detail
    // must never take the whole view down (an exception in the render loop left it black)
    try { if (root.GREENERY) for (const d of (det || root.GREENERY.chunk(THREE, lw, ch, level, full > 0 ? n / full : 1))) { d.userData.turf = lw.turf; d.matrixAutoUpdate = false; g.add(d); } }
    catch (err) { if (!warned) { warned = true; console.warn('grass details failed (the blades still draw):', err); } }
    g.userData = { tufts };
    return g;
  }
  // cull cells per chunk, never smaller than Quality 'grass.cellMin' (4 m: 2026-11-20, the beach cottage — the chunk shrinks with the terrain
  // scale (C ∝ s) and the 4 × 4 split stayed, ~1 m cells: 1 700 blade draws in a view, as many again in the shadow pass; one draw a few
  // metres across costs the GPU next to nothing more, the CPU one draw instead of 16)
  const splitOf = (level, C) => Math.max(1, Math.min(Math.round(Q(level === 0 ? 'grass.split' : level === 1 ? 'grass.split1' : 'grass.split2', level === 0 ? 4 : level === 1 ? 2 : 1)),
    C ? Math.floor(C / Math.max(500, Q('grass.cellMin', 4000))) : 99));
  // the same tufts on the CPU (the path tracer, SSGI's WebGPU build): instance matrices, S × S cells
  function cpuChunk(THREE, lw, ch, level, segs, n, wide, hk, frac) {
    const C = lw.C, S = splitOf(level, C), cw = C / S;
    const M = new Float32Array(Math.max(1, n) * 16), CO = new Float32Array(Math.max(1, n) * 3), cell = new Uint16Array(Math.max(1, n)), per = new Uint32Array(S * S);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const seed = root.GrassField.seedOf(lw, ch), t = {}, MK = [1, 1, 1];
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (!root.GrassField.tuft(lw, seed, ch, i, t)) continue;
      eul.set(t.lean * Math.cos(lw.a), t.turn, -t.lean * Math.sin(lw.a), 'YXZ'); q.setFromEuler(eul);
      const h = lw.H * hk * t.hk * t.hmul * MMm;
      s.set(h * wide, h, h * wide); p.set(t.x * MMm, (lw.top + t.bump) * MMm, -t.y * MMm);
      m4.compose(p, q, s).toArray(M, k * 16);
      col.copy(lw.stripes && t.odd ? lw.c2 : lw.c1).lerp(lw.straw, t.dry * 0.85).multiplyScalar(0.8 + 0.4 * t.r4);
      if (t.hue > 0) col.lerp(lw.yellow, t.hue * 0.45); else if (t.hue < 0) col.multiplyScalar(1 + t.hue * 0.35);
      if (t.tint) { col.r *= t.tint[0]; col.g *= t.tint[1]; col.b *= t.tint[2]; }
      { const mk = root.GrassField.macroTint(t.x * MMm, -t.y * MMm, MK); col.r *= mk[0]; col.g *= mk[1]; col.b *= mk[2]; }   // (the meadow's large-scale colour: gfMacroTint's twin)
      col.toArray(CO, k * 3);
      const c = Math.min(S - 1, Math.floor((t.x - ch.ix * C) / cw)) + S * Math.min(S - 1, Math.floor((t.y - ch.iy * C) / cw));
      cell[k] = c; per[c]++; k++;
    }
    return cellMeshes(THREE, lw, ch, level, segs, frac, S, cw, M, CO, cell, per, k);
  }
  // a thinner chunk without a rebuild: its cells draw their first share of tufts (random order = an even thinning)
  const thin = (g, k) => { for (const o of g.children) {
    if (o.userData.gpu) o.geometry.instanceCount = root.GrassField.drawn(o.userData.list, Math.round(o.userData.full * Math.min(1, k)));
    else if (o.isInstancedMesh && o.userData.full != null) o.count = Math.max(o.userData.full ? 1 : 0, Math.round(o.userData.full * Math.min(1, k)));
  } };
  const dropChunk = (g) => { g.traverse((o) => { if (o.userData && o.userData.gpu) root.GrassField.freeGeo(o.geometry, o.userData.base); else if (o.isInstancedMesh) o.dispose(); else if (o.userData && o.userData.merged) o.geometry.dispose(); }); };

  // Before a render: chunks IN VIEW get their level by distance; nothing is built outside the camera's
  // frustum (+ 'grass.margin' m). true = more to do (the fast view builds a few chunks a frame).
  //   opts.all    everything at once (SSGI in 'gi' mode) · opts.still  a dense still for the overlay
  //               (render/grassoverlay.js): its own budget, density ×, rings ×; strictly in view
  const FR = new WeakMap();
  // GLOBAL TERRAIN SCALE (owner 2026-11-13: everything looked too big; 2026-11-19: still ~2× too big → 0.4): Quality 'grass.scale' — tufts,
  // cards and the plants that grow with them smaller, more of them (chunks shrink with it: see C above). Real-sized things — stones, sticks,
  // leaf litter, water lilies — keep their own size (render/greenery.js REAL)
  // GRASS IN THE SHADE OF TREES (owner 2026-11-23, the forest: realism and speed): a chunk under crowns draws fewer tufts — grass thins
  // where the sky does not reach (render/canopyshade.js skyAt, the chunk's centre and four quarter points): × 0.3 under a closed canopy,
  // × 1 in the open (Quality 'grass.shadeThin' 0.7 = how much it thins; 0 = off). A prefix of the chunk's tufts: no position pops.
  function shadeK(lw, ch) {
    const CS = root.CanopyShade, k = Q('grass.shadeThin', 0.7); if (!CS || !CS.skyAt || !(k > 0)) return 1;
    if (ch.cnV === CS.version && ch.cnT === k) return ch.cnK;
    const h = (lw.C || 4000) / 4, z = lw.top || 0; let s = 0;
    for (const [dx, dy] of [[0, 0], [-h, -h], [h, -h], [-h, h], [h, h]]) s += CS.skyAt(ch.cx + dx, ch.cy + dy, z);
    ch.cnV = CS.version; ch.cnT = k; ch.cnK = 1 - k + k * Math.pow(s / 5, 0.7);
    return ch.cnK;
  }
  // KEEP WHAT LEAVES THE VIEW? (owner 2026-11-23: "a big PC can keep it in RAM, a small phone needs the memory — a balancing act"). Measured
  // (dev/memprobe.js --turn, the cottage's wood, 3 turns round on the spot): keeping the built chunks out of view costs ~40 MB on a laptop
  // or a big PC (2 – 3 %) and nothing on a phone (its grass is light), and saves 2.5 – 4 × the block rebuilds while turning; the hitches
  // were the same. So 'grass.keep' 'auto' keeps them while the app's memory (render/memledger.js) is under 'grass.keepBelow' (70 %) of
  // the device's budget and lets them go above it — the tier no longer guesses the project's size. true / false force it. Sampled 3 s.
  let keepAt = -1e9, keepWas = true;
  function keepNow() {
    const k = Q('grass.keep', 'auto');
    if (k === true || k === false) return k;
    const t = typeof performance !== 'undefined' ? performance.now() : Date.now(), ML = root.MemLedger;
    if (t - keepAt < 3000 || !ML || !ML.report || !ML.budget) return keepWas;
    keepAt = t;
    // (the count walks the scene: ~20 ms on the cottage — never inside a frame: in the browser's idle time, the frame reads the last answer)
    const look = () => { try { const r = ML.report(), bu = ML.budget(); const used = r && r.MB ? (+r.MB.total || (+r.MB.js || 0) + (+r.MB.gpu || 0)) : 0; keepWas = !(bu > 0) || used < bu * Math.max(0.1, Math.min(1, +Q('grass.keepBelow', 0.7))); } catch (e) { /* keep the last answer */ } };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(look, { timeout: 5000 }); else setTimeout(look, 0);
    return keepWas;
  }
  // a chunk HIDDEN by the terrain: the line from the eye to the chunk's near edge (its tuft tops) passes under the ground somewhere —
  // 7 samples of the lawn's own relief (GrassField.heightAt: what the tufts stand on), 0.3 m of grace. cam: three units (m, y up)
  function hidden(lw, ch, cam) {
    const GF = root.GrassField; if (!GF || !GF.heightAt || !lw.gf || !lw.gf.ph) return false;
    const ex = cam.x / MMm, ey = -cam.z / MMm, ez = cam.y / MMm, dx = ex - ch.cx, dy = ey - ch.cy, L = Math.hypot(dx, dy) || 1, hc = lw.C * 0.5;
    if (L <= lw.C) return false;                                                           // (the eye over it)
    const tx = ch.cx + dx / L * hc, ty = ch.cy + dy / L * hc, tz = lw.top + GF.heightAt(lw, tx, ty) + Math.max(100, (+lw.H || 70) * 1.5);
    for (let k = 1; k < 8; k++) { const t = k / 8, x = tx + (ex - tx) * t, y = ty + (ey - ty) * t, z = tz + (ez - tz) * t; if (lw.top + GF.heightAt(lw, x, y) > z + 300) return true; }
    return false;
  }
  function GS() { return Math.max(0.25, Math.min(2, +Q('grass.scale', 0.4) || 0.4)); }
  // the lawn's cells within r mm (on its plane) of (mx, my) mm get their records (lawnRec cellOf) — LAZY CHUNKS
  function nearCells(lw, mx, my, r) {
    const B = lw.chunkBox, C = lw.C; if (!B || !lw.cellOf || !(r > 0)) return;
    const i0 = Math.max(B.i0, Math.floor((mx - r) / C)), i1 = Math.min(B.i1, Math.floor((mx + r) / C)), j0 = Math.max(B.j0, Math.floor((my - r) / C)), j1 = Math.min(B.j1, Math.floor((my + r) / C));
    const r2 = Math.pow(r + C * 0.71, 2);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const dx = (i + 0.5) * C - mx, dy = (j + 0.5) * C - my; if (dx * dx + dy * dy <= r2) lw.cellOf(i, j); }
    if (lw.off.size > 200000) lw.off.clear();
  }
  // (opts.noCards: no far cards this tick - the lawn's far grass is its photographs: render/grassfar.js)
  let tickNoCards = false;
  function tick(THREE, camera, opts) {
    tickNoCards = !!(opts && opts.noCards);
    opts = opts || {};
    const list = LIVE.get(opts.key || THREE); if (!list || !list.length || !camera) return false;
    if (Q('grass.on', true) === false || list.every((l) => l.noBlades)) return false;   // (grass off / refused: the lawns and their ground, no tufts — objects())
    const still = !!opts.still;
    const cam = camera.position, ring = opts.ring || (still ? Q('grass.stillRange', 1.5) : 1);
    // SCREEN SPACE ONLY (owner 2026-11-12: "no more distance-based LODs for anything — only screen-space solutions"): the rings are on-screen
    // sizes. A ring's metres (the tier rows: grass.near / mid / far, curve*) are where an 8 cm tuft has that size in a 1080-px-tall, 60° view;
    // here they scale with the view's pixels per radian (its resolution AND lens) and, chunk by chunk, with the lawn's own height — so a
    // tuft gets the same detail whenever it is the same size on screen. (Was: metres × a lens factor, the resolution ignored.)
    const BRr = root.View3D && root.View3D._boardRenderer ? root.View3D._boardRenderer() : null, vpH0 = (BRr && BRr.domElement && BRr.domElement.height) || 1080;
    const lensK = camera.fov ? (vpH0 / (2 * Math.tan(camera.fov * Math.PI / 360))) / (1080 / (2 * Math.tan(Math.PI / 6))) : 1;
    const hK = (lw) => Math.min(6, Math.max(0.5, (+lw.H || 80) / 80));      // (the lawn's height against the 8 cm reference)
    const cNear = Q('grass.curveNear', 8) * ring * lensK, cMid = Math.max(cNear, Q('grass.curveMid', 16) * ring * lensK), cFar = Math.max(cMid, Q('grass.curveFar', 1000) * ring * lensK);
    const near = Q('grass.near', 10) * ring * lensK, mid = Math.max(near, Q('grass.mid', 24) * ring * lensK), far = Math.max(mid, Q('grass.far', 60) * ring * lensK);
    const budget = opts.budget || (still ? Q('grass.still', 800000) : opts.all ? Q('grass.ssgi', 60000) : Q('grass.budget', 150000));
    const dmul = opts.dmul || (still ? Q('grass.stillDensity', 1.5) : 1), dens = Q('grass.density', 260) * dmul, margin = Q('grass.margin', 2);
    // the camera's frustum (with the margin): what is not in it is not built
    let F = FR.get(THREE); if (!F) { F = { fr: new THREE.Frustum(), m: new THREE.Matrix4(), s: new THREE.Sphere(new THREE.Vector3(), 1) }; FR.set(THREE, F); }
    camera.updateMatrixWorld(); F.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); F.fr.setFromProjectionMatrix(F.m);
    // the camera MOVING (it changed since the last live tick): only missing chunks are built — a finer, coarser or denser one
    // waits until it stops (rebuilds while orbiting were ~20 ms a frame on the Farnsworth lawn, dev/bench.js Bench.profile)
    const live = !still && !opts.all, mw = camera.matrixWorld.elements, moving = live && !!F.last && mw.some((x, i) => x !== F.last[i]);
    // RINGS ('grass.rings', ON by default since 2026-11-27 — owner's go after docs/SANDBOX-CONTRACT.md's third round; false = the chunks' own tufts):
    // the tufts of the live view drawn by rings (render/grassringlive.js), the chunks bare (details only). SSGI / the tracers MATCH it
    // (owner 2026-11-28): the grass overlay's frames (its all-at-once smooth ticks) draw the same rings; a plain three.js (the path
    // tracer's blades, SSGI's GI build) gets the same tufts from the CPU twin (rgCPU: GrassRingLive.cpu, the live view's LOD)
    const ringsOn = !!root.GrassRingLive && !!root.GrassRings && Q('grass.rings', true) !== false;
    const rg = ringsOn && gpu(THREE) && (live || (!!opts.all && opts.smooth === true)), rgCPU = ringsOn && !gpu(THREE) && !!opts.all && opts.rings !== false, bareNow = rg || rgCPU;
    if (live) F.last = mw.slice();
    // NOTHING CHANGED (optimization 2026-11-21, the owner's island bench: ~0.7 ms a frame — every chunk's distance, frustum test and the
    // instance counts of ~800 cells redone for the same picture): the same camera, view size, lens, settings and lawns, the last tick built
    // all it wanted → only the wind's clock moves
    if (!live) F.settled = false;                                      // (a still / final tick may change the same cells' counts: the live view looks again)
    const quiet = live && !moving && !opts.budget && !opts.dmul && !opts.ring && !opts.bladeEnd && !opts.steady;
    const qsig = quiet ? epoch + '|' + list.length + '|' + vpH0 + '|' + camera.fov + '|' + (root.Quality && root.Quality.sig ? root.Quality.sig() : '') : null;
    if (quiet && F.qsig === qsig && F.settled) {
      const mt0 = MAT.get(THREE); if (mt0 && mt0.userData.time) mt0.userData.time.value = gT();
      if (root.GREENERY && root.GREENERY.WIND_T) root.GREENERY.WIND_T.value = gT();
      return false;
    }
    const want = [], pre = [];                                          // pre: chunks round the view to build ahead (prefetch below)
    let inView = 0;
    // LAZY CHUNKS: the records within reach of the far ring (a chunk is built only while d ≤ far: d = (distance − 0.7 C) ÷ hK)
    for (const lw of list) { const R = (far * hK(lw) + lw.C * MMm * 0.7) * 1.05, dh = cam.y - lw.top * MMm; if (R > Math.abs(dh)) nearCells(lw, cam.x / MMm, -cam.z / MMm, Math.sqrt(R * R - dh * dh) / MMm); }
    for (const lw of list) for (const [ck, ch] of lw.chunks) {
      const x = ch.cx * MMm, z = -ch.cy * MMm, y = lw.top * MMm, dr = Math.hypot(x - cam.x, z - cam.z, y - cam.y);
      // (… and forgotten when far past the ring with nothing built or asked: it is made again if the camera comes back)
      if (!ch.mesh && !ch.job && ch.level < 0 && dr > (far * 1.4 * hK(lw) + lw.C * MMm) * 1.1) { lw.chunks.delete(ck); continue; }
      // a lawn's own distance × (its Rendering: Custom) stretches its rings: the same as being that much closer
      let d = Math.max(0, dr - lw.C * MMm * 0.7) / hK(lw);   // (a lawn's own 'distance ×' is gone: screen space only, 2026-11-12)
      // hysteresis: a built chunk keeps the distance it was built at until it is 10 % (≥ 1 m) off it — no flipping on a ring's edge
      if (ch.mesh && ch.d != null && Math.abs(d - ch.d) < Math.max(1, ch.d * 0.1)) d = ch.d;
      F.s.center.set(x, y, z); F.s.radius = (lw.C * 0.75 + lw.H * 3) * MMm + margin;
      const seen = F.fr.intersectsSphere(F.s);
      let lv = d <= near ? 0 : d <= mid ? 1 : d <= far ? 2 : -1;
      if (!seen) {
        // out of view: nothing is built for it. A still skips it; a live view keeps what it has
        // (turning back costs nothing) and drops it only once it is far behind.
        if (!still && ch.mesh && (d > far * 1.4 || !keepNow())) want.push({ lw, ch, d, lv: -1, n: 0 });   // 'grass.keep' off: memory first ('auto': by the headroom)
        else if (live && !ch.mesh && lv >= 0 && d <= mid) pre.push({ lw, ch, d, lv, sg: d <= cNear ? 3 : d <= cMid ? 2 : 1, sg1: d <= cFar ? 2 : 1 });
        continue;
      }
      inView++;
      // HIDDEN behind the terrain (a ridge, a hill between it and the eye — owner 2026-11-27: "no need to load occluded stuff first"):
      // built last, and only once the camera stops (as the prefetch round the view)
      const occ = live && lv >= 0 ? hidden(lw, ch, cam) : false;
      want.push({ lw, ch, d, lv, occ, sg: d <= cNear ? 3 : d <= cMid ? 2 : 1, sg1: d <= cFar ? 2 : 1, n: lv < 0 ? 0 : dens * (lw.tufts / 60) * Math.pow(lw.C / 1000, 2) / Math.pow(4, lv) });
    }
    // over the budget: 1) the farthest chunks step down a level (never out) — the near grass keeps its
    // density; 2) still over: every chunk thins alike (halving steps: a chunk rebuilds only when its step changes)
    want.sort((a, b) => ((a.occ ? 1 : 0) - (b.occ ? 1 : 0)) || a.d - b.d);              // (what is seen first, nearest first; the hidden after)
    let total = want.reduce((t, w) => t + w.n, 0);
    // SMOOTH LOD (the live view's GPU grass): over the budget, the density CURVE is scaled — its near — until what it shows fits;
    // never a chunk stepped down a level: that was a chunk-shaped step in the cover (the owner's squares, 2026-10-28)
    // (opts.smooth with opts.all: every chunk built NOW but as the live view has them — render/grassoverlay.js; without it `all` stepped
    //  levels instead, so the overlay and the view it copies kept rebuilding each other's chunks: 50–70 builds an orbit, ~140 ms an edit)
    const smooth = gpu(THREE) && !still && (!opts.all || opts.smooth === true) && Q('grass.smoothLod', true) !== false;
    // SCREEN-SPACE LOD (render/grassfield.js gfLod4): the ring where a lawn of mean height H is full on screen — H × pixels per radian ÷
    // the full-density height (px) — stands in for 'near' in the budget; squeezed, the full-density height grows in proportion
    const pxOn = Q('grass.lodPx', true) !== false && camera.fov, BR = root.View3D && root.View3D._boardRenderer ? root.View3D._boardRenderer() : null;
    const vpH = (BR && BR.domElement && BR.domElement.height) || 1080, ppr = camera.fov ? vpH / (2 * Math.tan(camera.fov * Math.PI / 360)) : 1000;
    // (opts.fullPx: the size on screen a lawn keeps every tuft down to, before the budget; opts.steady: see the squeeze below - it
    //  rescaled the whole curve with what is in view, so tufts came and went everywhere as the eye walked or turned: owner 2026-12-11.
    //  No squeeze at all = 50 M triangles on a pasture: measured, not an option)
    const pxFull = +opts.fullPx || Q('grass.lodPxFull', 60), H0 = list.reduce((m, lw) => Math.max(m, (+lw.H || 70) * 0.001), 0.07);
    const near0 = pxOn ? 2 * H0 * ppr / pxFull : near;
    let nearEff = near0;
    if (smooth) {
      // (the shader's own curve: render/grassfield.js gfTuft — linear by default, a floor)
      const fp = Q('grass.fadePow', 1), ff = Q('grass.fadeFloor', 0.12);
      const curve = (d, nr) => { const kn = nr / 2; return d <= kn ? 1 : Math.max(ff, Math.pow(kn / d, fp)); };
      const shown = (nr) => want.reduce((t, w) => t + (w.lv < 0 ? 0 : w.n * Math.pow(4, w.lv) * curve(Math.max(0, w.d), nr)), 0);
      for (let k = 0; k < 8 && shown(nearEff) > budget && nearEff > 1; k++) nearEff *= Math.max(0.5, Math.sqrt(budget / shown(nearEff)));
      // (opts.steady: the squeeze only ever tightens - the tightest it has been for this view key - so once the eye has looked round, the
      //  curve stands still; an analytic squeeze over the whole disc would not need the look round: to do)
      if (opts.steady) { if (F.steadyEp !== epoch) { F.steadyEp = epoch; F.steadyNear = Infinity; } F.steadyNear = Math.min(F.steadyNear, nearEff); nearEff = F.steadyNear; }   // (a changed lawn starts again)
      total = 0;                                                       // (no level stepping, no global thinning below)
    }
    // (the widening of thinned tufts: none when the turf wears the grass's colour — render/turfmatch.js; Quality 'grass.widen' overrides)
    // (2026-11-12: thinned tufts widen again, × 2.2 — the owner's "bigger, sparser patches" before the cards; the turf still wears their colour)
    // (2026-12-11: x 4 at most, by every thinning rule - render/grassfield.js gfKp; 'grass.widenOld' = the rule before, x 2.2)
    // (opts.widen: 1 = no widening - a tuft's width then never follows the eye; measured the largest source of change while walking)
    const widen = opts.widen != null ? +opts.widen : Q('grass.widen', null) != null ? Q('grass.widen', 4) : (Q('grass.widenOld', true) ? 2.2 : 4);
    if (root.GrassField && gpu(THREE) && root.GrassField.setEye) root.GrassField.setEye(THREE, cam);
    if (root.GrassField && gpu(THREE)) root.GrassField.setLod(THREE, pxOn ? near : nearEff, Q('grass.cardCover', 2.5), smooth, !!Q('grass.cardsOnly', false), widen,
      pxOn ? { ppr, full: pxFull * near0 / Math.max(1e-3, nearEff), card: Q('grass.cardPx', 10) } : null);
    for (let i = want.length - 1; i >= 0 && total > budget; i--) {
      const w = want[i]; if (w.lv < 0 || w.lv >= 2 || w.d <= near * 0.5) continue;
      total -= w.n * 0.75; w.n /= 4; w.lv++; i++;
    }
    let frac = 1; while (total * frac > budget && frac > 1 / 64) frac /= 2;
    const fk = frac * dmul;
    let builds = 0, more = false, upgrades = 0;
    // per frame: a count and a time budget (a still frame finishes the deferred work in a few frames); moving: one missing chunk
    // the details worker (render/greenjobs.js): the live view's chunks — not SSGI's / the tracer's (all), not the dense still
    const GJ = live && !opts.all && !still && root.GreenJobs && gpu(THREE) ? root.GreenJobs : null;
    const cap = opts.all || still ? Infinity : moving ? (GJ ? Math.max(1, Q('grass.movingBuilds', 3)) : 1) : Math.max(1, Q('grass.perFrame', 3)), msCap = live ? Q('grass.frameMs', 8) : Infinity, tB = performance.now();
    for (const w of want) {
      const { lw, ch } = w;
      const sg = w.lv === 0 ? w.sg : w.lv === 1 ? w.sg1 : 0;
      if (w.occ && !ch.mesh && moving) { more = true; continue; }                       // (hidden: not while the camera moves)
      // NO FLAPPING (2026-11-27, dev/grass-lab: the rings scale with the render's pixel height, and one board is drawn at several — the live
      // loop × the sheet zoom × the pixel ratio, split view, a sheet's 3D viewport, the AI's look, a thumbnail: every chunk near a ring edge
      // flipped level each frame, ~27 rebuilds a second on a STILL view and the super-chunk blocks dropped as fast): in the live view a BUILT
      // chunk changes (level, segments, density, dropped) only once the same new choice was asked 'grass.settleTicks' (3) ticks in a row; a
      // missing chunk is built at once, a still / SSGI tick (all at once) is not held
      const same = ch.mesh && !ch.stale && w.lv === ch.level && ch.segs === sg && fk <= ch.bf && !!ch.bare === bareNow;
      if (live && ch.mesh && !ch.stale && !same) {
        const wk = w.lv + '/' + sg + '/' + fk + (bareNow ? '/r' : '');
        if (ch.wk !== wk) { ch.wk = wk; ch.wn = 0; }
        if (++ch.wn < Math.max(1, Q('grass.settleTicks', 3))) { more = true; continue; }
      } else ch.wk = null;
      if (w.lv < 0) { ch.job = null; if (ch.level < 0) continue; if (ch.mesh) { lw.group.remove(ch.mesh); dropChunk(ch.mesh); ch.mesh = null; } ch.level = -1; epoch++; continue; }
      // the same level and segments, no denser than built: thinner is only a count
      if (same) { if (ch.frac !== fk) { thin(ch.mesh, fk / ch.bf); ch.frac = fk; } continue; }
      // it has grass: the better one waits for the camera to stop — EXCEPT a chunk the camera is walking INTO (2026-11-26, the cottage walk,
      // docs/PERF-walk-cottage-2026-11-25.md: 31–37 % of the blade ring stayed thinned / cards while walking, the "banners" filling in only
      // after a stop): FINER only (a finer level, more blade segments — never coarser, never denser), the nearest first ('want' is sorted),
      // 'grass.movingUpgrades' a frame through the details worker as any build
      if (ch.mesh && moving) {
        const finer = !ch.stale && (w.lv < ch.level || (w.lv === ch.level && sg > ch.segs)) && fk <= ch.bf * 1.001;
        if (!finer || upgrades >= Q('grass.movingUpgrades', 1)) { more = true; continue; }
        upgrades++;
      }
      // THE DETAILS WORKER: asked for this chunk's details first (its own thread); the chunk is built here once they are back — till then
      // the chunk keeps what it shows. (null: this lawn's details are built here — render/greenjobs.js usable; 'full': too many asked)
      let det;
      if (GJ) {
        const j = ch.job;
        if (!(j && j.lw === lw && j.lv === w.lv && j.fk === fk)) {
          const cn = countsOf(lw, w.lv, fk), nj = GJ.request(lw, ch, w.lv, cn.full > 0 ? cn.n / cn.full : 1);
          if (nj === 'full') { more = true; continue; }
          ch.job = nj ? Object.assign(nj, { lv: w.lv, fk }) : null;
          if (nj) { more = true; continue; }
        } else if (!j.done) { more = true; continue; }
      }
      if (builds >= cap || (builds && performance.now() - tB > msCap)) { more = true; continue; }
      // (2026-11-23: a still / all-at-once tick (SSGI's grass overlay) has no GJ, but the live view's finished job can sit on the chunk:
      //  GJ.take of null threw and stopped SSGI's first frame — the module's own take reads it)
      if (ch.job && ch.job.done && (GJ || root.GreenJobs)) { const r = (GJ || root.GreenJobs).take(THREE, ch.job); ch.job = null; if (r === 'stale') { more = true; continue; } det = r || undefined; }   // (null: failed — built here; stale: asked again)
      const mesh = buildChunk(THREE, lw, ch, w.lv, fk, sg, det, bareNow);
      if (ch.mesh) { lw.group.remove(ch.mesh); dropChunk(ch.mesh); }
      ch.mesh = mesh; ch.level = w.lv; ch.frac = ch.bf = fk; ch.segs = sg; ch.d = w.d; ch.stale = false; ch.bare = bareNow; mesh.visible = !dbg; lw.group.add(mesh); builds++; epoch++;
    }
    // each chunk draws only the tufts the curve can reach at its nearest point (a prefix: the lists ascend) — the budget is real work
    if (smooth) {
      const kn = nearEff / 2, cover = Q('grass.cardCover', 2.5);
      F.n = (F.n || 0) + 1;
      for (const w of want) {
        const ch = w.ch; if (!ch.mesh || w.lv < 0) continue;
        const d = Math.max(0, w.d), t = (d <= kn ? 1 : Math.max(0.0625, (kn * kn) / (d * d))) * shadeK(w.lw, ch);
        ch.t = t; ch.tF = F.n;                                             // (render/grassblocks.js: a block draws its nearest chunk's reach)
        for (const o of ch.mesh.children) if (o.userData.gpu) {
          const f0 = o.userData.full0 || o.userData.full, reach = o.userData.card ? Math.ceil(f0 * t / cover) + 1 : Math.ceil(f0 * t) + 1;
          o.geometry.instanceCount = root.GrassField.drawn(o.userData.list, Math.min(o.userData.full, reach));
        }
      }
    }
    // SUPER-CHUNKS (render/grassblocks.js): blocks of same-level chunks drawn as one mesh per kind — the live view only
    if (live && root.GrassBlocks) for (const lw of list) root.GrassBlocks.update(THREE, lw, { dbg, smooth, cover: Q('grass.cardCover', 2.5), moving, frame: F.n, epoch });
    // the rings: every live tick (a pure function of this camera and render size — two sizes of one board each get their own, nothing kept)
    if (root.GrassRingLive) {
      // (opts.bladeEnd m: the blades END there - the far pictures' hand-over - with the range, the cap and the levels as they are; shrinking
      //  the whole range (opts.ring) thinned the grass from the feet, and it changed with every step: owner 2026-12-11)
      const ringCtx = { vpH, near, mid, far, cNear, cMid, kn: nearEff / 2, hK, bladeEnd: +opts.bladeEnd || 0, noCards: !!opts.noCards, tuftFade: opts.tuftFade != null ? +opts.tuftFade : Q('grass.tuftFade', 0), bladeFade: +opts.bladeFade || 0,   // (bladeFade: the width of the band the blades thin out over, a share of bladeEnd - 0.3 by default)
        info: (lw) => { const c = countsOf(lw, 0, 1), hk = Q('grass.height', 1) * (root.GrassPrefs ? root.GrassPrefs.lawnK(lw, 'height') : 1), hMm = lw.H * hk, A = Math.pow(lw.C / 1000, 2), cell = Math.max(0.25, +Q('grass.ringCell', 1));
          return { N: Math.round(c.full0 / A * cell * cell), cell, hMm, wide: lw.slim || 1, wk: bladeK(lw, hMm), material: material(THREE), depth: castOf(THREE, 0) }; } };
      if (rg && !dbg) root.GrassRingLive.update(THREE, camera, list, ringCtx);
      else if (live) root.GrassRingLive.hide(list);
      // (the CPU twin: the LIVE view's LOD — its uniforms and its budget-squeezed near — so the tracer keeps the tufts the live view shows)
      if (rgCPU) { const LT = root.THREE, ln = LT && last.get(LT); root.GrassRingLive.cpu(THREE, camera, list, Object.assign(ringCtx, { U: root.GrassField.uniforms(LT || THREE), kn: ((ln && (ln.nearX || ln.near)) || nearEff) / 2 })); }
    }
    const mt = MAT.get(THREE);
    if (mt && mt.userData.time) mt.userData.time.value = gT();
    if (root.GREENERY && root.GREENERY.WIND_T) root.GREENERY.WIND_T.value = gT();     // (the tall weeds sway in the same wind)
    last.set(THREE, { inView, chunks: want.length, budget, frac, near: +nearEff.toFixed(1), nearX: nearEff });   // (nearX: exact — the rings' CPU twin)
    // PREFETCH (2026-11-20, target 120 fps: a chunk that comes into view while the camera turns cost ~30 ms of building — a hitch): once the
    // view has all it wants and the camera stands, the nearest chunk OUTSIDE the view (within the mid ring) is built in the browser's idle
    // time, one at a time, at the level it would have — so a turn finds it ready. Quality 'grass.prefetch' (on)
    if (live && !moving && !more && pre.length && !PF.busy && Q('grass.prefetch', true) !== false && typeof requestIdleCallback === 'function') {
      pre.sort((a, b) => a.d - b.d); const w = pre[0], fkP = fk; PF.busy = true;
      requestIdleCallback(() => {
        PF.busy = false;
        const { lw, ch } = w; if (ch.mesh || !lw.group.parent) return;
        const sg = w.lv === 0 ? w.sg : w.lv === 1 ? w.sg1 : 0;
        const mesh = buildChunk(THREE, lw, ch, w.lv, fkP, sg, undefined, bareNow);
        ch.mesh = mesh; ch.level = w.lv; ch.frac = ch.bf = fkP; ch.segs = sg; ch.d = w.d; ch.stale = false; ch.bare = bareNow; mesh.visible = !dbg; lw.group.add(mesh); epoch++;
        if (root.Scene && root.Scene.requestRender) root.Scene.requestRender();     // (the next tick sees it settled again, and asks for the next)
      }, { timeout: 1000 });
    }
    if (live) { F.settled = !more && !pre.length; F.qsig = quiet ? epoch + '|' + list.length + '|' + vpH0 + '|' + camera.fov + '|' + (root.Quality && root.Quality.sig ? root.Quality.sig() : '') : null; }
    return more;
  }
  const last = new WeakMap(), PF = { busy: false };
  // Drop every built chunk (after a still: its dense blades leave memory; a live view rebuilds lazily)
  function release(THREE, key) { const list = LIVE.get(key || THREE) || []; if (root.GrassRingLive) for (const lw of list) root.GrassRingLive.release(lw); if (root.GrassBlocks) for (const lw of list) root.GrassBlocks.release(lw); for (const lw of list) for (const ch of lw.chunks.values()) { if (ch.mesh) { lw.group.remove(ch.mesh); dropChunk(ch.mesh); ch.mesh = null; } ch.level = -1; ch.frac = ch.bf = ch.d = null; } epoch++; }
  // THE HOLES of the lawns changed and nothing else of them (view3d.js: a column moved, a wall drawn across the grass): each lawn's map
  // patched where a hole came or went (GrassField.rehole), the taller grass along the edges again, the chunks there STALE — they keep
  // drawing until tick has built their new ones. Before: every chunk of every lawn dropped and the maps baked again (~0.3 s on the
  // Farnsworth lawn, the blades gone meanwhile). → false when a lawn cannot be patched (the caller builds the grass as before).
  function reholes(model) {
    const GF = root.GrassField; if (!root.CARVE || !GF || !GF.rehole || !model) return false;
    const band = Q('grass.edgeBand', 350), grow = Q('grass.edgeGrow', 0.6);
    for (const [THREE, list] of LIVE) for (const lw of list) {
      const live = (model.elements || []).find((x) => x.id === lw.e.id && x.type === 'lawn'); if (!live) return false;
      lw.e = live;
      const nh = root.CARVE.holesOf(model, lw.e) || [], a = (lw.holes || []).map((h) => JSON.stringify(h)), b = nh.map((h) => JSON.stringify(h)), sa = new Set(a), sb = new Set(b);
      let box = null;
      const add = (h) => { for (const p of h || []) { if (!box) box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; else { box.x0 = Math.min(box.x0, p.x); box.y0 = Math.min(box.y0, p.y); box.x1 = Math.max(box.x1, p.x); box.y1 = Math.max(box.y1, p.y); } } };
      (lw.holes || []).forEach((h, i) => { if (!sb.has(a[i])) add(h); }); nh.forEach((h, i) => { if (!sa.has(b[i])) add(h); });
      if (!box) continue;
      const M = band + 200; box = { x0: box.x0 - M, y0: box.y0 - M, x1: box.x1 + M, y1: box.y1 + M };
      if (!lw.gf || !GF.rehole(THREE, lw, nh, box)) return false;
      if (GF.growAround && grow > 0) GF.growAround(THREE, lw, obstaclesOf(model, lw), band, grow);
      for (const ch of lw.chunks.values()) {
        if (ch.cx + lw.C / 2 < box.x0 || ch.cx - lw.C / 2 > box.x1 || ch.cy + lw.C / 2 < box.y0 || ch.cy - lw.C / 2 > box.y1) continue;
        if (ch.mesh) ch.stale = true; else { ch.level = -1; ch.frac = ch.bf = ch.d = null; }
      }
    }
    epoch++; if (root.Scene) root.Scene.requestRender();
    return true;
  }
  // one terrain's chunks again (its painted ground changed: twigs, litter, pebbles are built with the chunks — render/greenery.js)
  // a terrain's paint changed: its chunks in box (mm { x0, y0, x1, y1 }; none = all) go STALE — each keeps drawing until tick has
  // built its new one, then they swap (seamless: no chunk is ever missing). relief: its painted ground and terrain lines are remade
  function refresh(id, box, relief) {
    for (const [THREE, list] of LIVE) for (const lw of list) {
      if (lw.e.id !== id) continue;
      if (box) lw.paintT = performance.now();                                    // (a brush stroke — it passes its box: the details stay on the page a while, render/greenjobs.js; a load's refresh is no stroke)
      const live = root.Store && root.Store.state && root.Store.state.model && (root.Store.state.model.elements || []).find((x) => x.id === id && x.type === 'lawn');
      if (live) lw.e = live;                                                     // (read live: the model may have been replaced)
      for (const ch of lw.chunks.values()) {
        if (box && (ch.cx + lw.C / 2 < box.x0 || ch.cx - lw.C / 2 > box.x1 || ch.cy + lw.C / 2 < box.y0 || ch.cy - lw.C / 2 > box.y1)) continue;
        if (ch.mesh) ch.stale = true; else { ch.level = -1; ch.frac = ch.bf = ch.d = null; }
      }
      if (relief && gpu(THREE)) {
        for (const o of lw.group.children.slice()) if (o.userData && (o.userData.ground || o.userData.lines)) { lw.group.remove(o); if (o.geometry) o.geometry.dispose(); }
        if (root.TerrainGround) { const me = root.TerrainGround.mesh(THREE, lw); if (me) lw.group.add(me); }
        if (root.TerrainHeight) { const ln = root.TerrainHeight.lines3d(THREE, lw); if (ln) { ln.userData.lines = true; lw.group.add(ln); } }
      }
    }
    epoch++; if (root.Scene) root.Scene.requestRender();
  }
  // the false-colour view (modeler/terrainpaint.js): the blades hidden, the painted map shows (render/terrainground.js)
  let dbg = false;
  function debug(on) { dbg = !!on; for (const list of LIVE.values()) for (const lw of list) for (const ch of lw.chunks.values()) if (ch.mesh) ch.mesh.visible = !dbg; if (root.Scene) root.Scene.requestRender(); }
  const windy = () => !!Q('grass.wind', false) && (!root.Wind || root.Wind.active()) && [...LIVE.values()].some((l) => l.length);   // (calm: no frames for it)
  const stats = (THREE) => { const list = LIVE.get(THREE) || []; let chunks = 0, tufts = 0; for (const lw of list) for (const ch of lw.chunks.values()) if (ch.mesh) { chunks++; tufts += ch.mesh.userData.tufts || 0; } return Object.assign({ lawns: list.length, built: chunks, tufts }, last.get(THREE) || {}); };
  // how SSGI and the path tracer draw grass: 'overlay' (dense, lit by their frame) | 'gi' (in the GI, fewer) | 'off'
  const mode = () => (root.Quality ? root.Quality.get('grass.mode') : 'overlay') || 'overlay';

  root.GRASS = { prepTasks, keepNow, PK_HEAD, bladeK, _tuftGeo: tuftGeo, material, depthMaterial, objects, tick, release, refresh, reholes, debug, windy, stats, mode, live: (THREE) => LIVE.get(THREE) || [], forget: (THREE) => { release(THREE); LIVE.delete(THREE); }, get epoch() { return epoch; } };
})(typeof window !== 'undefined' ? window : globalThis);
