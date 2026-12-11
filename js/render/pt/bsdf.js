/* ─── render/pt/bsdf.js — the EX3D tracer's WGSL for surfaces and samples (spliced into render/pt/kernel.js's TRACE). window.PTBsdf
 *
 *   SAMPLING  s2(dim) — a 2D sample of the path's dimension `dim`: Owen-scrambled Sobol (Burley 2020, "Practical Hash-based
 *             Owen Scrambling", JCGT 9(4)), Z-Sobol (pbrt-v4 ZSobolSampler, Apache-2.0: blue-noise error between pixels)
 *             or the old PCG4D white noise — Pass.pattern 1 / 2 / 0. Ported from MuTracer 0.1.1 (MIT, vendor/mutracer).
 *             Dimensions: 0 pixel, 1 lens, 2…5 bevel probes, then 8 per bounce (see D_* below).
 *   SURFACES  surface(hit) → Surf; the OpenPBR layers our materials carry, after MuTracer's openPbrBsdf (Adobe openpbr-bsdf):
 *               base   Lambert + GGX, ANISOTROPIC (OpenPBR's αx = α·√(2 / (1 + (1 − a)²)), αy = (1 − a)·αx along the uv tangent);
 *                      ENERGY-CONSERVING like OpenPBR (MuTracer): the dielectric's Lambert keeps what the GGX does not reflect,
 *                      (1 − E(μo))(1 − E(μi)) / (1 − Ē) (Kulla-Conty albedo scaling, reciprocal), metals get the multiple
 *                      scattering back (Turquin 2019: × 1 + F0 (1 / E(μo) − 1)); E from specLUT() (μ × roughness, 32 × 32, uniform 15).
 *                      Before: Lambert × (1 − F(μo)) lost 3–15 % a bounce (most at grazing views), −27 % on rough metal.
 *               coat   a GGX dielectric (IOR 1.5) over the base: its own roughness, the base dimmed by (1 − coat · E(cosθ))
 *               fuzz   (three's sheen: velvet, bouclé, rugs) over everything: OpenPBR's analytic fuzz albedo, the rest × (1 − fuzz · E)
 *             evalOpaque / pdfBSDF / sampleBSDF pick a lobe by its expected energy; each lobe is an unbiased one-lobe estimate.
 *   BEVEL     bevelNormal(): rounded edges without geometry (material.bevel, m) — probes of nearby surface of the SAME instance
 *             on three axes, weighted by a cubic falloff (MuTracer's getBevelNormal, after Cycles' bevel node). First hits only.
 *   Materials: MAT_STRIDE vec4 per material (render/pt/scene.js packMaterials):
 *     0 colour, opacity · 1 emissive, roughness · 2 metal, glass, ior, alphaTest · 3 map, normalMap, ormMap, flags ·
 *     4 uv xform · 5 normalScale, translucency, specular, bevel (m) · 6 coat, coatRoughness, sheen, sheenRoughness · 7 sheenColor, anisotropy ·
 *     8 emissiveMap (a glTF light / screen: emissive × the map — without it a lamp lens glowed white all over)
 *     (6, 7 and the bevel are read only when the flags say F_LAYER: plain materials cost what they did)
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';

  // ZSobol digit permutations (pbrt-v4 samplers.h, Apache-2.0): 24 base-4 permutations, four 8-bit ones a word
  const PERMS = [
    [0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 1, 3], [0, 2, 3, 1], [0, 3, 2, 1], [0, 3, 1, 2], [1, 0, 2, 3], [1, 0, 3, 2], [1, 2, 0, 3], [1, 2, 3, 0], [1, 3, 2, 0], [1, 3, 0, 2],
    [2, 1, 0, 3], [2, 1, 3, 0], [2, 0, 1, 3], [2, 0, 3, 1], [2, 3, 0, 1], [2, 3, 1, 0], [3, 1, 2, 0], [3, 1, 0, 2], [3, 2, 1, 0], [3, 2, 0, 1], [3, 0, 2, 1], [3, 0, 1, 2],
  ].map((p) => p.reduce((v, d, i) => v | (d << (2 * i)), 0));
  const PACKED = Array.from({ length: 6 }, (_, w) => PERMS.slice(w * 4, w * 4 + 4).reduce((a, p, b) => a | (p << (b * 8)), 0) >>> 0);

  const SAMPLING = /* wgsl */`
const D_PIXEL = 0u; const D_LENS = 1u; const D_BEVEL = 2u; const BEVEL_N = 4u;
const D_BOUNCE = 6u; const D_STRIDE = 5u;
// per bounce: sun disc, lamp (pick, x), sky (row, column), lobe (glass / translucency / layer pick, Fresnel), direction —
// what is left (a lamp's y z, the sky texel's jitter, Russian roulette) is PCG: it hardly shapes the noise
const D_SUN = 0u; const D_LAMP = 1u; const D_SKY = 2u; const D_LOBE = 3u; const D_DIR = 4u;
var<private> sPix: vec2u;           // the pixel in the full frame
var<private> sIdx: u32;             // its sample number
var<private> sSeed: u32;            // the pixel's scramble
var<private> dimBase: u32;          // D_BOUNCE + depth × D_STRIDE

fn shash(v: u32) -> u32 {
  var x = v;
  x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu;
  return x ^ (x >> 16u);
}
fn lkPermute(v: u32, seed: u32) -> u32 {
  var x = v + seed;
  x ^= x * 0x6c50b47cu; x ^= x * 0xb82f1e52u; x ^= x * 0xc7afe638u; x ^= x * 0x8d22f6e6u;
  return x;
}
fn owen(x: u32, seed: u32) -> u32 { return reverseBits(lkPermute(reverseBits(x), seed)); }
// Sobol's second dimension: v ^= v >> 1 over all direction bits, as a butterfly
fn sobolD1(v: u32) -> u32 {
  var r = reverseBits(v);
  r ^= (r << 1u) & 0xaaaaaaaau; r ^= (r << 2u) & 0xccccccccu; r ^= (r << 4u) & 0xf0f0f0f0u;
  r ^= (r << 8u) & 0xff00ff00u; r ^= (r << 16u) & 0xffff0000u;
  return r;
}
fn morton2(p: vec2u) -> u32 {
  var v = p & vec2u(255u);
  v = (v | (v << vec2u(4u))) & vec2u(0x0f0fu);
  v = (v | (v << vec2u(2u))) & vec2u(0x3333u);
  v = (v | (v << vec2u(1u))) & vec2u(0x5555u);
  return v.x | (v.y << 1u);
}
${PACKED.map((v, i) => 'const Z_PERM_' + i + ' = ' + v + 'u;').join('\n')}
fn zPerm(perm: u32) -> u32 {
  let g = perm >> 2u;
  var w = Z_PERM_5;
  ${[0, 1, 2, 3, 4].map((i) => 'w = select(w, Z_PERM_' + i + ', g == ' + i + 'u);').join(' ')}
  return (w >> ((perm & 3u) * 8u)) & 255u;
}
fn zSobolIndex(morton: u32, dim: u32, logSpp: u32) -> u32 {
  let odd = logSpp & 1u;
  let digits = 8u + ((logSpp + 1u) >> 1u);
  var r = 0u;
  for (var d = i32(digits) - 1; d >= i32(odd); d--) {
    let sh = 2u * u32(d) - odd;
    var higher = 0u;
    if (sh < 30u) { higher = morton >> (sh + 2u); }
    let perm = (shash(higher ^ (0x55555555u * dim)) >> 24u) % 24u;
    r |= ((zPerm(perm) >> (2u * ((morton >> sh) & 3u))) & 3u) << sh;
  }
  if (odd != 0u) { r |= (morton & 1u) ^ (shash((morton >> 1u) ^ (0x55555555u * dim)) & 1u); }
  return r;
}
fn s2(dim: u32) -> vec2f {
  if (P.pattern == 0u) { return rand4().xy; }
  var idx = sIdx;
  var seed = shash(sSeed + dim * 0x9e3779b9u);
  if (P.pattern == 2u) {
    // Z-Sobol: the pixels of a 256² tile share one sequence in Morton order, each a slice of it
    var logS = P.logSpp; var i = sIdx;
    if (i == 0u) { logS = 0u; } else { i -= 1u; }
    var block = i >> logS;
    if (sIdx != 0u) { block += 1u; }
    idx = zSobolIndex((morton2(sPix) << logS) | (i & ((1u << logS) - 1u)), dim, logS);
    let tile = sPix >> vec2u(8u);
    seed = shash(shash(dim ^ P.seed) ^ shash(tile.x * 0x8da6b343u + tile.y * 0xd8163841u) ^ shash(block + 0x632be5abu));
  }
  let i = owen(idx, seed);
  let x = reverseBits(lkPermute(i, seed ^ 0xa511e9b3u));
  let y = owen(sobolD1(i), seed ^ 0x63d83595u);
  return min(vec2f(vec2u(x, y) >> vec2u(8u)) * (1.0 / 16777216.0), vec2f(0.99999994));
}
fn s4(dim: u32) -> vec4f { return vec4f(s2(dim), s2(dim + 1u)); }
fn s2r(dim: u32) -> vec4f { return vec4f(s2(dim), rand4().xy); }      // a structured pair + two PCG numbers
fn sampleInit(px: vec2u, index: u32) {
  sPix = px; sIdx = index;
  sSeed = shash((px.x + px.y * 0x10000u) ^ shash(P.seed));
  rng = vec4u(px.x, px.y, index, 0x9e3779b9u ^ P.seed);
}
`;

  const SURFACES = /* wgsl */`
struct Surf {
  p: vec3f, ng: vec3f, ns: vec3f, nv: vec3f, tg: vec3f, base: vec3f, emit: vec3f, sheenCol: vec3f, tcol: vec3f,
  rough: f32, metal: f32, trans: f32, ior: f32, transl: f32, spec: f32, flags: u32, front: bool,
  coat: f32, coatRough: f32, sheen: f32, sheenRough: f32, aniso: f32, bevel: f32,
};

fn frame(n: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z); let b = n.x * n.y * a;
  return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}
fn cosHemi(n: vec3f, u: vec2f) -> vec3f {
  let r = sqrt(u.x); let ph = 2.0 * PI * u.y;
  return normalize(frame(n) * vec3f(r * cos(ph), r * sin(ph), sqrt(max(0.0, 1.0 - u.x))));
}
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn schlick(f0: vec3f, c: f32) -> vec3f { let m = clamp(1.0 - c, 0.0, 1.0); let m2 = m * m; return f0 + (1.0 - f0) * (m2 * m2 * m); }
fn schlick1(f0: f32, c: f32) -> f32 { let m = clamp(1.0 - c, 0.0, 1.0); let m2 = m * m; return f0 + (1.0 - f0) * (m2 * m2 * m); }
fn G1(nv: f32, a2: f32) -> f32 { return 2.0 * nv / (nv + sqrt(a2 + (1.0 - a2) * nv * nv)); }
fn Dggx(nh: f32, a2: f32) -> f32 { let d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
// anisotropic GGX in the tangent frame (x tangent, y bitangent, z normal)
fn Daniso(h: vec3f, ax: f32, ay: f32) -> f32 { let e = vec3f(h.x / ax, h.y / ay, h.z); let d = dot(e, e); return 1.0 / (PI * ax * ay * d * d); }
fn G1aniso(v: vec3f, ax: f32, ay: f32) -> f32 {
  let z = abs(v.z); if (z <= 1e-8) { return 0.0; }
  let r = vec2f(ax * v.x, ay * v.y);
  return 2.0 / (1.0 + sqrt(1.0 + dot(r, r) / (z * z)));
}
fn fresnelDielectric(ci: f32, eta: f32) -> f32 {
  let st2 = eta * eta * (1.0 - ci * ci);
  if (st2 >= 1.0) { return 1.0; }
  let ct = sqrt(1.0 - st2);
  let rs = (ci - eta * ct) / (ci + eta * ct); let rp = (eta * ci - ct) / (eta * ci + ct);
  return 0.5 * (rs * rs + rp * rp);
}
// OpenPBR's fuzz directional albedo (Adobe openpbr-bsdf's fit, as MuTracer has it)
fn fuzzAlbedo(c: f32, r: f32) -> f32 {
  let x = clamp(c, 0.0, 1.0); let y = clamp(r, 0.01, 1.0);
  let sc = y * (0.0206607 + 1.58491 * y) / (0.0379424 + y * (1.32227 + y));
  let mean = y * (-0.193854 + y * (-1.14885 + y * (1.7932 - 0.95943 * y * y))) / (0.046391 + y);
  let off = y * (0.000654023 + (-0.0207818 + 0.119681 * y) * y) / (1.26264 + y * (-1.92021 + y));
  let z = (x - mean) / sc;
  return max(exp(-0.5 * z * z) / (sc * 2.5066283) + off, 0.0);
}

fn surface(h: Hit, rd: vec3f) -> Surf {
  var s: Surf;
  s.p = vec3f(0.0); s.emit = vec3f(0.0); s.trans = 0.0; s.transl = 0.0; s.ior = 1.5; s.spec = 1.0;
  s.coat = 0.0; s.coatRough = 0.0; s.sheen = 0.0; s.sheenRough = 1.0; s.sheenCol = vec3f(0.0); s.aniso = 0.0; s.bevel = 0.0;
  if (h.tri == NONE - 1u) {
    let m = U.groundMat; let m0 = mats[m * MAT_STRIDE]; let m1 = mats[m * MAT_STRIDE + 1u];
    s.ng = vec3f(0.0, 1.0, 0.0); s.ns = s.ng; s.nv = s.ng; s.tg = vec3f(1.0, 0.0, 0.0); s.base = m0.rgb; s.rough = m1.w; s.metal = 0.0; s.flags = 0u; s.front = true;
    return s;
  }
  let tri = tris[h.tri];
  let w = vec3f(1.0 - h.b.x - h.b.y, h.b.x, h.b.y);
  let r0 = bitcast<vec4f>(inst[h.inst * 4u]); let r1 = bitcast<vec4f>(inst[h.inst * 4u + 1u]); let r2 = bitcast<vec4f>(inst[h.inst * 4u + 2u]);
  let W2O = mat3x3f(r0.xyz, r1.xyz, r2.xyz);            // columns = rows of world→object: this is its transpose (normals)
  let p0 = vpos(tri.x); let e1 = vpos(tri.y) - p0; let e2 = vpos(tri.z) - p0;
  var ng = normalize(W2O * cross(e1, e2));
  var ns = ng;
  if ((tri.w & 0x10000u) != 0u) {
    ns = normalize(W2O * (octDecode(verts[tri.x].w) * w.x + octDecode(verts[tri.y].w) * w.y + octDecode(verts[tri.z].w) * w.z));
  }
  var nv = ns;
  var m = matOf(h.inst, tri);
  // a sheet's BACK material (a leaf's underside): flags bits 8…23 = its index + 1 (PTScene.packMaterials, m.back)
  { let bk = (u32(mats[m * MAT_STRIDE + 3u].w) >> 8u) & 0xffffu; if (bk > 0u && dot(ng, rd) > 0.0) { m = bk - 1u; } }
  let mb = m * MAT_STRIDE;
  let m0 = mats[mb]; let m1 = mats[mb + 1u]; let m2 = mats[mb + 2u]; let m3 = mats[mb + 3u]; let m5 = mats[mb + 5u];
  s.flags = u32(m3.w);
  var base = m0.rgb;
  let uv0 = vuv(tri.x); let uv1 = vuv(tri.y); let uv2 = vuv(tri.z);
  let uv = uvXf(m, uv0 * w.x + uv1 * w.y + uv2 * w.z);
  if (m3.x >= 0.0) { base *= srgbToLinear(texAt(m3.x, uv).rgb); }
  if ((s.flags & F_VCOL) != 0u) { base *= (vcol(tri.x) * w.x + vcol(tri.y) * w.y + vcol(tri.z) * w.z).rgb; }
  let tint = unpack4x8unorm(inst[h.inst * 4u + 3u].z);
  base *= tint.rgb;
  s.rough = m1.w; s.metal = m2.x;
  if (m3.z >= 0.0) { let o = texAt(m3.z, uv); s.rough *= o.g; s.metal *= o.b; }
  var m7 = vec4f(0.0); var m6 = vec4f(0.0, 0.0, 0.0, 1.0);
  if ((s.flags & F_LAYER) != 0u) { m6 = mats[mb + 6u]; m7 = mats[mb + 7u]; }
  s.aniso = m7.w;
  var tg = vec3f(0.0);                // the uv tangent (anisotropy); none: specFrame() takes frame(ns)
  // a tangent frame from the triangle's uv derivatives: normal maps, and the direction of anisotropic highlights
  if (m3.y >= 0.0 || s.aniso > 0.0) {
    let d1 = uv1 - uv0; let d2 = uv2 - uv0; let det = d1.x * d2.y - d1.y * d2.x;
    if (abs(det) > 1e-12) {
      // object → world for directions = inverse of W2O: solve by the adjugate
      let A = transpose(W2O);
      let tObj = (e1 * d2.y - e2 * d1.y) / det;
      let adj = mat3x3f(cross(A[1], A[2]), cross(A[2], A[0]), cross(A[0], A[1]));   // rows of inverse × det(A)
      var tW = transpose(adj) * tObj;
      tW = tW - ns * dot(ns, tW);
      if (dot(tW, tW) > 1e-20) {
        tW = normalize(tW); tg = tW;
        if (m3.y >= 0.0) {
          let bW = cross(ns, tW) * select(-1.0, 1.0, det > 0.0);
          let nm = texAt(m3.y, uv).xyz * 2.0 - 1.0;
          let k = m5.x;
          ns = normalize(tW * nm.x * k + bW * nm.y * k + ns * nm.z);
        }
      }
    }
  }
  s.base = base; s.emit = m1.rgb;
  if (max(m1.r, max(m1.g, m1.b)) > 0.0) { let m8 = mats[mb + 8u]; if (m8.x >= 0.0) { s.emit *= srgbToLinear(texAt(m8.x, uv).rgb); } }
  s.trans = m2.y; s.ior = max(1.0001, m2.z); s.transl = m5.y; s.spec = m5.z; s.bevel = select(0.0, m5.w, (s.flags & F_LAYER) != 0u);
  // the light a thin translucent sheet lets through: its colour × a tint (a leaf's is yellower and brighter than its reflection; m8.yzw, unused when not glass)
  s.tcol = base; if (s.transl > 0.0 && (s.flags & F_GLASS) == 0u) { let tt = mats[mb + 8u].yzw; if (max(tt.x, max(tt.y, tt.z)) > 0.0) { s.tcol = base * tt; } }
  s.coat = m6.x; s.coatRough = m6.y; s.sheen = m6.z; s.sheenRough = m6.w; s.sheenCol = m7.rgb;
  s.front = dot(ng, rd) < 0.0;
  if (!s.front) { ng = -ng; ns = -ns; nv = -nv; }
  // a shading normal that points away from the viewer bends back to the horizon (no black facets)
  if (dot(ns, -rd) < 0.0) { ns = normalize(ns - rd * (dot(ns, -rd) - 1e-3)); }
  s.ng = ng; s.ns = ns; s.nv = nv; s.tg = tg;
  return s;
}

// ── shader bevel: the normal of the surface within s.bevel of p, from probes of the same instance ──
fn bevelCubicSample(r: f32, xi: f32) -> vec2f {
  var x = 0.25;
  for (var it = 0; it < 10; it++) {
    let x2 = x * x; let x3 = x2 * x; let om = 1.0 - x;
    let v = 10.0 * x2 - 20.0 * x3 + 15.0 * x2 * x2 - 4.0 * x2 * x3 - xi;
    let dv = 20.0 * x * om * om * om;
    if (abs(v) < 1e-6 || dv == 0.0) { break; }
    x = clamp(x - v / dv, 0.0, 1.0);
  }
  let dr = x * r;
  return vec2f(dr, sqrt(max(r * r - dr * dr, 0.0)));
}
fn bevelCubicPdf(r: f32, d: f32) -> f32 { if (d >= r) { return 0.0; } let f = r - d; return f * f * f; }
fn bevelNormal(h: Hit, s: Surf) -> vec3f {
  let r = s.bevel;
  let F = frame(s.ng);
  let r0 = bitcast<vec4f>(inst[h.inst * 4u]); let r1 = bitcast<vec4f>(inst[h.inst * 4u + 1u]); let r2 = bitcast<vec4f>(inst[h.inst * 4u + 2u]);
  let W2O = mat3x3f(r0.xyz, r1.xyz, r2.xyz);
  let rootN = inst[h.inst * 4u + 3u].x;
  let flip = select(-1.0, 1.0, s.front);
  var sum = vec3f(0.0);
  for (var k = 0u; k < BEVEL_N; k++) {
    let u = s2(D_BEVEL + k);
    var ax = u.x; var dn = F[2]; var dt = F[0]; var db = F[1];
    var pn = 0.5; var pt = 0.25; var pb = 0.25;
    if (ax < 0.5) { ax *= 2.0; }
    else if (ax < 0.75) { dn = F[0]; dt = F[2]; pn = 0.25; pt = 0.5; ax = (ax - 0.5) * 4.0; }
    else { dn = F[1]; db = F[2]; pn = 0.25; pb = 0.5; ax = (ax - 0.75) * 4.0; }
    let ds = bevelCubicSample(r, u.y);
    let ph = 2.0 * PI * ax;
    let ro = s.p + dn * ds.y + ds.x * (cos(ph) * dt + sin(ph) * db);
    let rd = -dn;
    let lo = vec3f(dot(r0.xyz, ro) + r0.w, dot(r1.xyz, ro) + r1.w, dot(r2.xyz, ro) + r2.w);
    let ld = vec3f(dot(r0.xyz, rd), dot(r1.xyz, rd), dot(r2.xyz, rd));
    var hh: Hit; hh.t = max(2.0 * ds.y, 1e-6); hh.tri = NONE; hh.inst = NONE;
    var T = vec3f(1.0);
    _ = traceBLAS(rootN, lo, ld, h.inst, &hh, false, &T);
    if (hh.tri == NONE) { continue; }
    let tri = tris[hh.tri];
    let p0 = vpos(tri.x);
    let fN = normalize(W2O * cross(vpos(tri.y) - p0, vpos(tri.z) - p0));
    var vN = fN;
    if ((tri.w & 0x10000u) != 0u) {
      let w = vec3f(1.0 - hh.b.x - hh.b.y, hh.b.x, hh.b.y);
      vN = normalize(W2O * (octDecode(verts[tri.x].w) * w.x + octDecode(verts[tri.y].w) * w.y + octDecode(verts[tri.z].w) * w.z));
    }
    let qn = pn * abs(dot(dn, fN)); let qt = pt * abs(dot(dt, fN)); let qb = pb * abs(dot(db, fN));
    var wt = qn / max(qn * qn + qt * qt + qb * qb, 1e-8);
    wt *= bevelCubicPdf(r, distance(ro + rd * hh.t, s.p)) / max(bevelCubicPdf(r, ds.x), 1e-8);
    sum += wt * vN * flip;
  }
  if (dot(sum, sum) <= 1e-12) { return s.ns; }
  let n = s.ns + normalize(sum) - s.nv;
  if (dot(n, n) <= 1e-12) { return s.ns; }
  return normalize(n);
}

// ── the layered opaque surface ──
// the GGX roughness of the base: αx, αy (anisotropic along s.tg)
fn baseAlpha(s: Surf) -> vec2f {
  let a = max(s.rough * s.rough, U.minRough);
  if (s.aniso <= 0.0) { return vec2f(a); }
  let ax = min(a * sqrt(2.0 / (1.0 + (1.0 - s.aniso) * (1.0 - s.aniso))), 1.0);
  return vec2f(ax, max(ax * (1.0 - s.aniso), U.minRough));
}
fn specFrame(s: Surf) -> mat3x3f {
  if (s.aniso <= 0.0 || dot(s.tg, s.tg) < 0.5) { return frame(s.ns); }
  let t = normalize(s.tg - s.ns * dot(s.ns, s.tg));
  return mat3x3f(t, cross(s.ns, t), s.ns);
}
// the base GGX: D × G1(wo) / (4 nv) [the VNDF pdf] and G1(wi), isotropic fast path
struct Ggx { dv: f32, gl: f32 };
fn ggxBase(s: Surf, al: vec2f, wo: vec3f, wi: vec3f, h: vec3f) -> Ggx {
  var g: Ggx;
  let nv = max(dot(s.ns, wo), 1e-4);
  if (s.aniso <= 0.0) {
    let a2 = al.x * al.x;
    g.dv = G1(nv, a2) * Dggx(max(dot(s.ns, h), 0.0), a2) / (4.0 * nv); g.gl = G1(max(dot(s.ns, wi), 1e-4), a2);
    return g;
  }
  let F = transpose(specFrame(s));
  g.dv = G1aniso(F * wo, al.x, al.y) * Daniso(F * h, al.x, al.y) / (4.0 * nv); g.gl = G1aniso(F * wi, al.x, al.y);
  return g;
}
// the lobes' shares, from the view side: fuzz on top of all, the coat over the base
struct Layers { fz: f32, cb: f32, af: f32, ec: f32, pF: f32, pC: f32, pB: f32 };
// the base GGX's directional albedo E(μ, roughness), Schlick split (render/pt/bsdf.js specLUT): x = ∫(1 − c⁵)f, y = ∫c⁵f
// (F = 1: x + y), z, w = their cosine-weighted hemisphere means Ē; bilinear in the 32 × 32 table
fn specE(mu: f32, r: f32) -> vec4f {
  let fu = clamp(mu, 0.0, 1.0) * 31.0; let fr = clamp(r, 0.0, 1.0) * 31.0;
  let iu = min(u32(fu), 30u); let ir = min(u32(fr), 30u); let tu = fu - f32(iu); let tr = fr - f32(ir);
  let a = mix(LUT[ir * 32u + iu], LUT[ir * 32u + iu + 1u], tu);
  let b = mix(LUT[ir * 32u + 32u + iu], LUT[ir * 32u + 33u + iu], tu);
  return mix(a, b, tr);
}
fn lutR(al: vec2f) -> f32 { return sqrt(sqrt(al.x * al.y)); }
// the base's Fresnel: the dielectric (F0 0.04 × specular) and the metal (F0 = colour, its multiple scattering back: kms)
fn baseF(s: Surf, c: f32, kms: vec3f) -> vec3f { return mix(vec3f(s.spec * schlick1(0.04, c)), schlick(s.base, c) * kms, s.metal); }
fn metalKms(s: Surf, eo: vec4f) -> vec3f { return 1.0 + s.base * (1.0 / max(eo.x + eo.y, 0.05) - 1.0); }
// what of the dielectric's light the Lambert under it gets, from μo to μi (Kulla-Conty albedo scaling: reciprocal, the furnace stays 1)
fn dielKd(s: Surf, eo: vec4f, ei: vec4f) -> f32 {
  let k = min(s.spec, 1.0);
  let so = min(k * (0.04 * eo.x + eo.y), 0.999); let si = min(k * (0.04 * ei.x + ei.y), 0.999); let sa = min(k * (0.04 * eo.z + eo.w), 0.999);
  return (1.0 - so) * (1.0 - si) / (1.0 - sa);
}

fn layers(s: Surf, nv: f32, Fv: vec3f) -> Layers {
  var L: Layers;
  L.af = select(0.0, fuzzAlbedo(nv, s.sheenRough), s.sheen > 0.0);
  L.fz = 1.0 - s.sheen * L.af;
  L.ec = s.coat * schlick1(0.04, nv);
  L.cb = 1.0 - L.ec;
  let wF = s.sheen * lum(s.sheenCol) * max(L.af, 0.02);
  let wC = L.fz * L.ec;
  let wB = L.fz * L.cb * max(lum(Fv) + lum(s.base) * (1.0 - s.metal) * (1.0 - lum(Fv)), 0.05);
  let t = max(wF + wC + wB, 1e-6);
  L.pF = wF / t; L.pC = wC / t; L.pB = 1.0 - L.pF - L.pC;
  return L;
}

// the opaque part's BSDF × cosine toward wi (lamps and the sun): Lambert + GGX, under a coat and fuzz; thin translucency behind
fn evalOpaque(s: Surf, wo: vec3f, wi: vec3f) -> vec3f {
  let n = s.ns; let nl = dot(n, wi); let nv = max(dot(n, wo), 1e-4);
  let opq = 1.0 - s.trans;
  if (nl <= 0.0) {
    if (s.transl > 0.0 && dot(s.ng, wi) < 0.0) { return s.tcol * (s.transl * opq * (1.0 - s.metal) / PI) * (-nl); }
    return vec3f(0.0);
  }
  let al = baseAlpha(s);
  let h = normalize(wo + wi);
  let r0 = lutR(al); let eo = specE(nv, r0);
  let kms = metalKms(s, eo);
  let F = baseF(s, dot(wi, h), kms);
  let g = ggxBase(s, al, wo, wi, h);
  let spec = F * (g.dv * g.gl);
  let diff = s.base * ((1.0 - s.metal) * (1.0 - s.transl) / PI) * nl * dielKd(s, eo, specE(nl, r0));
  var r = diff + spec;
  if (s.coat > 0.0 || s.sheen > 0.0) {
    let L = layers(s, nv, baseF(s, nv, kms));
    var coat = vec3f(0.0);
    if (s.coat > 0.0) {
      let ca2 = max(s.coatRough * s.coatRough, U.minRough); let c2 = ca2 * ca2;
      coat = vec3f(s.coat * schlick1(0.04, dot(wi, h)) * G1(nv, c2) * Dggx(max(dot(n, h), 0.0), c2) * G1(nl, c2) / (4.0 * nv));
    }
    r = (r * L.cb + coat) * L.fz + s.sheenCol * (s.sheen * L.af / PI * nl);
  }
  return r * opq;
}

// the density with which sampleBSDF picks wi (its non-specular lobes; glass is a delta: none) — for MIS
fn pdfBSDF(s: Surf, wo: vec3f, wi: vec3f) -> f32 {
  let opq = 1.0 - s.metal; let pt = s.transl * opq; let keep = 1.0 - s.trans;
  let nl = dot(s.ns, wi);
  if (dot(s.ng, wi) < 0.0) { return keep * pt * max(-dot(s.ng, wi), 0.0) / PI; }
  if (nl <= 0.0) { return 0.0; }
  let al = baseAlpha(s);
  let nv = max(dot(s.ns, wo), 1e-4);
  let Fv = baseF(s, nv, metalKms(s, specE(nv, lutR(al))));
  let ps = clamp(lum(Fv) / max(1e-4, lum(Fv) + lum(s.base) * opq * (1.0 - lum(Fv))), 0.05, 0.95);
  let h = normalize(wo + wi);
  let g = ggxBase(s, al, wo, wi, h);
  var p = ps * g.dv + (1.0 - ps) * nl / PI;
  if (s.coat > 0.0 || s.sheen > 0.0) {
    let L = layers(s, nv, Fv);
    let ca2 = max(s.coatRough * s.coatRough, U.minRough); let c2 = ca2 * ca2;
    p = L.pB * p + L.pC * G1(nv, c2) * Dggx(max(dot(s.ns, h), 0.0), c2) / (4.0 * nv) + L.pF * nl / PI;
  }
  return keep * (1.0 - pt) * p;
}

struct Bounce { d: vec3f, w: vec3f, specular: bool, ok: bool, through: bool };

// GGX visible normals (Heitz 2018), anisotropic: wl the view in the frame, al (αx, αy), v the 2D sample
fn vndf(wl: vec3f, al: vec2f, v: vec2f) -> vec3f {
  let Vh = normalize(vec3f(al.x * wl.x, al.y * wl.y, max(wl.z, 1e-4)));
  let ls = Vh.x * Vh.x + Vh.y * Vh.y;
  let T1 = select(vec3f(1.0, 0.0, 0.0), vec3f(-Vh.y, Vh.x, 0.0) / sqrt(ls), ls > 0.0);
  let T2 = cross(Vh, T1);
  let r = sqrt(v.x); let ph = 2.0 * PI * v.y;
  let t1 = r * cos(ph); let sw = 0.5 * (1.0 + Vh.z);
  let t2 = (1.0 - sw) * sqrt(max(0.0, 1.0 - t1 * t1)) + sw * r * sin(ph);
  let Nh = t1 * T1 + t2 * T2 + sqrt(max(0.0, 1.0 - t1 * t1 - t2 * t2)) * Vh;
  return normalize(vec3f(al.x * Nh.x, al.y * Nh.y, max(0.0, Nh.z)));
}

// A reflection built on the SMOOTHED normal can point under the real (flat) triangle at grazing angles — on low-poly curved
// pieces that ended the path: a black band along every rim. Mirror it back above the triangle's plane instead.
fn underFlip(wi: vec3f, ng: vec3f) -> vec3f {
  let d = dot(wi, ng);
  if (d >= 0.0) { return wi; }
  return normalize(wi - ng * (2.0 * d) + ng * 1e-4);
}
fn sampleBSDF(s: Surf, wo: vec3f) -> Bounce {
  var b: Bounce; b.ok = true; b.specular = false; b.through = false;
  let u = s2(dimBase + D_LOBE);
  let dir = s2(dimBase + D_DIR);
  // glass: reflect by Fresnel, else through (a thin pane keeps the direction)
  if (u.x < s.trans) {
    b.specular = true;
    let thin = (s.flags & F_THIN) != 0u;
    let eta = select(s.ior, 1.0 / s.ior, s.front || thin);
    let ci = max(dot(s.ns, wo), 1e-4);
    // each face one interface (the app's panes are closed boxes: two faces = real glass's two surfaces), the colour once, entering
    let F = select(fresnelDielectric(ci, eta), fresnelDielectric(ci, 1.0 / s.ior), thin);
    if (u.y < F) { b.d = reflect(-wo, s.ns); b.w = vec3f(1.0); return b; }
    if (thin) { b.d = -wo; b.w = select(vec3f(1.0), s.base, s.front); b.through = true; return b; }      // straight through: for MIS the pane is not there
    let r = refract(-wo, s.ns, eta);
    if (dot(r, r) < 1e-6) { b.d = reflect(-wo, s.ns); b.w = vec3f(1.0); return b; }
    b.d = normalize(r); b.w = select(vec3f(1.0), s.base, s.front);    // colour once, on the way in
    return b;
  }
  // thin translucency (leaves): light through, diffusely
  let opq = 1.0 - s.metal;
  let pt = s.transl * opq;
  if (u.y < pt) { b.d = cosHemi(-s.ng, dir); b.w = s.tcol; return b; }
  // the rest of u.y picks the reflecting lobe (stratified within what is left)
  var pick = clamp((u.y - pt) / max(1.0 - pt, 1e-6), 0.0, 0.99999994);
  let al = baseAlpha(s);
  let nv = max(dot(s.ns, wo), 1e-4);
  let r0 = lutR(al); let eo = specE(nv, r0);
  let kms = metalKms(s, eo);
  let Fv = baseF(s, nv, kms);
  // the layers: fuzz, coat or the base, by their share of the view's energy
  var scale = 1.0 / max(1e-3, 1.0 - pt);
  if (s.coat > 0.0 || s.sheen > 0.0) {
    let L = layers(s, nv, Fv);
    if (pick < L.pF) {
      b.d = cosHemi(s.ns, dir);
      if (dot(s.ng, b.d) <= 0.0) { b.ok = false; return b; }
      b.w = s.sheenCol * (s.sheen * L.af * scale / L.pF);
      return b;
    }
    pick -= L.pF;
    if (pick < L.pC) {
      let ca = max(s.coatRough * s.coatRough, U.minRough);
      let F3 = frame(s.ns);
      let h = F3 * vndf(transpose(F3) * wo, vec2f(ca), dir);
      let wi = underFlip(reflect(-wo, h), s.ng);
      let nl = dot(s.ns, wi);
      if (nl <= 0.0 || dot(s.ng, wi) <= 0.0) { b.ok = false; return b; }
      b.d = wi; b.w = vec3f(L.fz * s.coat * schlick1(0.04, dot(wo, h)) * G1(nl, ca * ca) * scale / L.pC);
      b.specular = ca < 0.08;
      return b;
    }
    pick = clamp((pick - L.pC) / max(L.pB, 1e-6), 0.0, 0.99999994);
    scale *= L.fz * L.cb / max(L.pB, 1e-6);
  }
  let ps = clamp(lum(Fv) / max(1e-4, lum(Fv) + lum(s.base) * opq * (1.0 - lum(Fv))), 0.05, 0.95);
  if (pick < ps) {
    let F3 = specFrame(s);
    let h = F3 * vndf(transpose(F3) * wo, al, dir);
    let wi = underFlip(reflect(-wo, h), s.ng);
    let nl = dot(s.ns, wi);
    if (nl <= 0.0 || dot(s.ng, wi) <= 0.0) { b.ok = false; return b; }
    var gl = 0.0;
    if (s.aniso <= 0.0) { gl = G1(nl, al.x * al.x); } else { gl = G1aniso(transpose(F3) * wi, al.x, al.y); }
    b.d = wi; b.w = baseF(s, dot(wo, h), kms) * (gl * scale / ps);
    b.specular = max(al.x, al.y) < 0.08;
    return b;
  }
  b.d = cosHemi(s.ns, dir);
  if (dot(s.ng, b.d) <= 0.0) { b.ok = false; return b; }
  b.w = s.base * (opq * (1.0 - s.transl) * dielKd(s, eo, specE(dot(s.ns, b.d), r0)) * scale / (1.0 - ps));
  return b;
}
`;

  // E(μ, roughness) of the base GGX as the kernel samples it (VNDF, separable Smith: weight F · G1(l)), Schlick split
  // F = F0 (1 − c⁵) + c⁵: x = E[(1 − c⁵) G1], y = E[c⁵ G1]; z, w = 2∫x μ dμ, 2∫y μ dμ (of the piecewise-linear table, as the kernel
  // reads it). 32 roughness rows (r = √α, α ≥ 4e-4 like minRough) × 32 μ, 32 × 32 strata each → Float32Array(4096), ~30 ms once.
  let lutCache = null;
  function specLUT() {
    if (lutCache) return lutCache;
    const N = 32, S = 32, out = new Float32Array(N * N * 4);
    for (let j = 0; j < N; j++) {
      const r = j / (N - 1), a = Math.max(r * r, 4e-4), a2 = a * a;
      for (let i = 0; i < N; i++) {
        const mu = Math.max(i / (N - 1), 1e-3), vx = Math.sqrt(1 - mu * mu), vz = mu;
        let hx = a * vx, hz = vz; const hl = Math.hypot(hx, hz); hx /= hl; hz /= hl;     // Vh; T1 = (0, 1, 0), T2 = Vh × T1
        const sw = 0.5 * (1 + hz);
        let X = 0, Y = 0;
        for (let p = 0; p < S; p++) for (let q = 0; q < S; q++) {
          const u1 = (p + 0.5) / S, u2 = (q + 0.5) / S, rr = Math.sqrt(u1), ph = 2 * Math.PI * u2;
          const t1 = rr * Math.cos(ph), t2 = (1 - sw) * Math.sqrt(Math.max(0, 1 - t1 * t1)) + sw * rr * Math.sin(ph);
          const t3 = Math.sqrt(Math.max(0, 1 - t1 * t1 - t2 * t2));
          // Nh = t1·(0,1,0) + t2·(−hz, 0, hx) + t3·(hx, 0, hz)
          let nx = a * (-t2 * hz + t3 * hx), ny = a * t1, nz = Math.max(0, t2 * hx + t3 * hz);
          const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
          const vh = vx * nx + vz * nz, lz = 2 * vh * nz - vz;
          if (lz <= 0 || vh <= 0) continue;
          const g = 2 * lz / (lz + Math.sqrt(a2 + (1 - a2) * lz * lz)), m = Math.min(1, Math.max(0, 1 - vh)), c5 = m * m * m * m * m;
          X += (1 - c5) * g; Y += c5 * g;
        }
        const o = (j * N + i) * 4; out[o] = X / (S * S); out[o + 1] = Y / (S * S);
      }
      for (const k of [0, 1]) {
        let avg = 0;
        for (let i = 0; i < N - 1; i++) { const x0 = i / (N - 1), x1 = (i + 1) / (N - 1), f0 = out[(j * N + i) * 4 + k], f1 = out[(j * N + i + 1) * 4 + k]; avg += (x1 - x0) / 6 * (f0 * (2 * x0 + x1) + f1 * (x0 + 2 * x1)); }
        for (let i = 0; i < N; i++) out[(j * N + i) * 4 + 2 + k] = 2 * avg;
      }
    }
    return (lutCache = out);
  }

  root.PTBsdf = { SAMPLING, SURFACES, specLUT };
})(typeof window !== 'undefined' ? window : globalThis);
