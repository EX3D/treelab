/* ─── render/pt/kernel.js — the EX3D tracer's WGSL: the path-tracing compute kernel and the display pass. window.PTKernel
 *
 *   TRACE (compute, 8 × 8): one invocation = one pixel of a band of rows (Pass.y0 … + rows), Pass.spp samples,
 *   added to the accumulation buffer (radiance, first-hit albedo, first-hit normal — the denoiser's guides).
 *   Scene = TWO LEVELS: a TLAS over instances (64 B each: world→object 3 × 4 + BLAS root, material table
 *   offset, an RGBA8 tint, flags) and one BLAS per shared shape — a lawn of 500 k tufts holds a handful of
 *   tuft shapes. Nodes, triangles and vertices of every BLAS live in shared buffers (render/pt/scene.js).
 *   Light: the sun (a cone of its disc, next-event estimated), up to 32 lamps (one picked per bounce), the sky
 *   as an equirect HDR (three.js' equirect convention, row 0 = straight down) met by BSDF rays, an emissive
 *   surface by any ray, an infinite ground plane.
 *   Surfaces (render/pt/bsdf.js, spliced in): GGX (VNDF sampling, Heitz 2018, anisotropic) + Lambert under a coat and
 *   fuzz (OpenPBR layers), smooth dielectric glass (thin or solid), thin translucent sheets (leaves, curtains: diffuse
 *   light through), alpha-tested cut-outs (leaf cards), vertex colours, per-instance tint, normal maps (triangle tangent
 *   frame), roughness / metalness maps, shader bevel. Samples: Sobol / Z-Sobol (Owen-scrambled) or PCG (Pass.pattern).
 *   Shadow rays pass glass (tinted) and surfaces that cast none (the live look of grass), are cut by
 *   cut-outs where the alpha says so.
 *   THE AIR (owner 2026-11-26, render/airrays.js): the camera's first segment crosses the haze and the ground fog as the live view's
 *   materials do (closed form: e^(−τ) and the haze's horizon light), plus ONE point on it lit by the sun through a shadow ray and the
 *   clouds — the god rays, signed as the live pass (the sky loses its shaded air, bounded by its share; surfaces gain the shaded glow).
 *   Film: 3 planes of vec4 — light (rgb, n), first-hit albedo (rgb, Σ luminance² of the light: its variance, for JNLM),
 *   first-hit normal (rgb, n).
 *   DISPLAY (render pipeline): average → exposure → AgX (three.js r159 numbers) or linear → sRGB; views of the
 *   guides for debugging.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';

  const B = root.PTBsdf;
  const TRACE = /* wgsl */`
const PI = 3.14159265358979;
const INF = 1e30;
const NONE = 0xffffffffu;
const F_DOUBLE = 1u; const F_VCOL = 2u; const F_THIN = 4u; const F_NOSHADOW = 8u; const F_ALPHA = 16u; const F_GLASS = 32u; const F_LAYER = 64u;
const MAT_STRIDE = 9u;

struct Light { pos: vec3f, kind: f32, dir: vec3f, cosOuter: f32, col: vec3f, cosInner: f32, size: vec4f };
struct Uni {
  camPos: vec3f, tanHalf: f32,
  camRight: vec3f, aspect: f32,
  camUp: vec3f, lensR: f32,
  camFwd: vec3f, focus: f32,
  sunDir: vec3f, sunCos: f32,
  sunCol: vec3f, envK: f32,
  groundCol: vec3f, groundY: f32,
  width: u32, height: u32, bounces: u32, tlasRoot: u32,
  nLights: u32, flags: u32, clampInd: f32, groundMat: u32,
  sunDiscK: f32, minRough: f32, envSum: f32, castRoot: u32,          // castRoot: the shadow TLAS (casters only)
  fullW: u32, fullH: u32, offX: u32, offY: u32,          // a tile: the film is width × height at (offX, offY) of the full frame
  bgCol: vec3f, bgOn: f32,                               // bgOn > 0: what the camera sees directly of the sky is this colour (paper-white plans / sections)
  cloudA: vec4f, cloudB: vec4f,                          // the clouds' shadow map (render/cloudshadow.js tracerMap): centre km, 1/size, on · sun slope x, z, 1/veil
  airA: vec4f, airB: vec4f, airC: vec4f, airD: vec4f,    // the air (render/pt/fromapp.js air): Mie σs σa /m, H m, g · Rayleigh rgb /m, H m · haze light rgb, rays gain · haze σ /m, k /m, altitude m, top m
  fogA: vec4f, fogB: vec4f, fogC: vec4f,                 // the ground fog: σ /m, k /m, floor m, g · its sun (× albedo), on · its ambient, the rays' reach into the sky m
  airE: vec4f,                                           // the humid layer under the clouds: × (render/airrays.js), the sky's look (× the sky seen: render/sky.js lookK; 0 = 1), –, –
  lights: array<Light, 32>,
};
struct Pass { y0: u32, rows: u32, frame: u32, spp: u32, pattern: u32, logSpp: u32, seed: u32, pad: u32 };   // frame: the samples traced before this pass

@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var<uniform> P: Pass;
@group(0) @binding(2) var<storage, read> nodes: array<vec4u>;
@group(0) @binding(3) var<storage, read> inst: array<vec4u>;
@group(0) @binding(4) var<storage, read> tris: array<vec4u>;
@group(0) @binding(5) var<storage, read> verts: array<vec4u>;
@group(0) @binding(6) var<storage, read> vattr: array<u32>;
@group(0) @binding(7) var<storage, read> mats: array<vec4f>;
@group(0) @binding(8) var<storage, read> matTable: array<u32>;
@group(0) @binding(9) var<storage, read_write> accum: array<vec4f>;
@group(0) @binding(10) var texArr: texture_2d_array<f32>;
@group(0) @binding(11) var texSamp: sampler;
@group(0) @binding(12) var envTex: texture_2d<f32>;
@group(0) @binding(13) var envSamp: sampler;
@group(0) @binding(14) var envCdf: texture_2d<f32>;
@group(0) @binding(16) var cloudTex: texture_2d<f32>;              // the sun's transmittance through the clouds on the ground grid
@group(0) @binding(15) var<uniform> LUT: array<vec4f, 1024>;      // the base GGX's albedo E(μ, roughness): PTBsdf.specLUT()      // rows 0…h−1: each row's CDF; row h: the rows' CDF

// ── random numbers: PCG4D (Jarzynski & Olano 2020) ─────────────────────────
var<private> rng: vec4u;
fn pcg4d(a: vec4u) -> vec4u {
  var v = a * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v = v ^ (v >> vec4u(16u));
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return v;
}
fn rand4() -> vec4f { rng.w += 1u; return vec4f(pcg4d(rng) >> vec4u(8u)) * (1.0 / 16777216.0); }
${B.SAMPLING}

// ── scene access ───────────────────────────────────────────────────────────
fn vpos(i: u32) -> vec3f { return bitcast<vec3f>(verts[i].xyz); }
fn octDecode(p: u32) -> vec3f {
  let e = unpack2x16snorm(p);
  var n = vec3f(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
  let t = max(-n.z, 0.0);
  n.x += select(t, -t, n.x >= 0.0); n.y += select(t, -t, n.y >= 0.0);
  return normalize(n);
}
fn vuv(i: u32) -> vec2f { return vec2f(bitcast<f32>(vattr[i * 3u]), bitcast<f32>(vattr[i * 3u + 1u])); }
fn vcol(i: u32) -> vec4f { return unpack4x8unorm(vattr[i * 3u + 2u]); }
fn matOf(instIdx: u32, tri: vec4u) -> u32 {
  if (instIdx == NONE) { return U.groundMat; }
  return matTable[inst[instIdx * 4u + 3u].y + (tri.w & 0xffffu)];
}
fn mflags(m: u32) -> u32 { return u32(mats[m * MAT_STRIDE + 3u].w); }
fn srgbToLinear(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)); }
fn texAt(layer: f32, uv: vec2f) -> vec4f { return textureSampleLevel(texArr, texSamp, uv, i32(layer), 0.0); }
fn uvXf(m: u32, uv: vec2f) -> vec2f { let x = mats[m * MAT_STRIDE + 4u]; return uv * x.xy + x.zw; }

// the cut-out's alpha at a triangle point (leaf cards): only materials flagged F_ALPHA ask
fn alphaPass(m: u32, tri: vec4u, b: vec2f) -> bool {
  let m0 = mats[m * MAT_STRIDE]; let m2 = mats[m * MAT_STRIDE + 2u]; let m3 = mats[m * MAT_STRIDE + 3u];
  var a = m0.w;
  if (m3.x >= 0.0) {
    let uv = vuv(tri.x) * (1.0 - b.x - b.y) + vuv(tri.y) * b.x + vuv(tri.z) * b.y;
    a *= texAt(m3.x, uvXf(m, uv)).a;
  }
  return a >= m2.w;
}

// ── traversal ──────────────────────────────────────────────────────────────
struct Hit { t: f32, b: vec2f, tri: u32, inst: u32 };

fn boxT(n: u32, ro: vec3f, inv: vec3f, tmax: f32) -> f32 {
  let a = nodes[n * 2u]; let c = nodes[n * 2u + 1u];
  let t0 = (bitcast<vec3f>(a.xyz) - ro) * inv; let t1 = (bitcast<vec3f>(c.xyz) - ro) * inv;
  let tn = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), max(min(t0.z, t1.z), 0.0));
  let tf = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), min(max(t0.z, t1.z), tmax));
  return select(INF, tn, tn <= tf);
}
// one BLAS: closest hit (shadow = false) or any blocking hit with the light passed through glass (shadow = true)
// returns true when a shadow ray is fully blocked
fn traceBLAS(rootN: u32, ro: vec3f, rd: vec3f, instIdx: u32, hit: ptr<function, Hit>, shadow: bool, T: ptr<function, vec3f>) -> bool {
  let inv = 1.0 / select(vec3f(1e-20), rd, abs(rd) > vec3f(1e-20));
  var stack: array<u32, 40>;
  var sp = 0u;
  var n = rootN;
  if (boxT(n, ro, inv, (*hit).t) == INF) { return false; }
  var guard = 0u;   // (a malformed tree costs time, never a hung GPU: 2026-11-26, an empty TLAS looped on itself)
  loop {
    guard++; if (guard > 65536u) { break; }
    let a = nodes[n * 2u]; let c = nodes[n * 2u + 1u];
    if (c.w > 0u) {
      for (var i = a.w; i < a.w + c.w; i++) {
        let tri = tris[i];
        let p0 = vpos(tri.x);
        let e1 = vpos(tri.y) - p0; let e2 = vpos(tri.z) - p0;
        let pv = cross(rd, e2); let det = dot(e1, pv);
        if (abs(det) < 1e-14) { continue; }
        let id = 1.0 / det; let s = ro - p0;
        let u = dot(s, pv) * id;
        if (u < 0.0 || u > 1.0) { continue; }
        let q = cross(s, e1); let v = dot(rd, q) * id;
        if (v < 0.0 || u + v > 1.0) { continue; }
        let t = dot(e2, q) * id;
        if (t <= 1e-6 || t >= (*hit).t) { continue; }
        let m = matTable[inst[instIdx * 4u + 3u].y + (tri.w & 0xffffu)];
        let fl = mflags(m);
        if ((fl & F_ALPHA) != 0u && !alphaPass(m, tri, vec2f(u, v))) { continue; }
        if (shadow) {
          if ((fl & F_NOSHADOW) != 0u) { continue; }
          if ((fl & F_GLASS) != 0u) {
            let m0 = mats[m * MAT_STRIDE]; let m2 = mats[m * MAT_STRIDE + 2u];
            // what the face lets through at this angle: ONE interface, 1 − R (4 % back at normal incidence, 9 % at 60°) — the app's
            // panes are closed boxes, two faces = the two surfaces of real glass; the colour once, entering (as sampleBSDF does)
            // the angle in WORLD space (panes are thin scaled boxes): rd here is the object-space ray (world → object W, the world
            // ray of length 1), so cos = |n · rd| / |Wᵀ n|
            let n = cross(e1, e2);
            let w0 = bitcast<vec4f>(inst[instIdx * 4u]).xyz; let w1 = bitcast<vec4f>(inst[instIdx * 4u + 1u]).xyz; let w2 = bitcast<vec4f>(inst[instIdx * 4u + 2u]).xyz;
            let ci = abs(dot(n, rd)) / max(length(w0 * n.x + w1 * n.y + w2 * n.z), 1e-20);
            let R = fresnelDielectric(max(ci, 1e-4), 1.0 / max(m2.z, 1.0001));
            *T *= select(vec3f(1.0), m0.rgb, dot(n, rd) < 0.0) * (m2.y * (1.0 - R));
            if (max((*T).x, max((*T).y, (*T).z)) < 1e-3) { return true; }
            continue;
          }
          return true;
        }
        (*hit).t = t; (*hit).b = vec2f(u, v); (*hit).tri = i; (*hit).inst = instIdx;
      }
      if (sp == 0u) { break; }
      sp--; n = stack[sp];
      continue;
    }
    let l = a.w; let r = a.w + 1u;
    var dl = boxT(l, ro, inv, (*hit).t); var dr = boxT(r, ro, inv, (*hit).t);
    var near = l; var far = r;
    if (dr < dl) { near = r; far = l; let t = dl; dl = dr; dr = t; }
    if (dl == INF) { if (sp == 0u) { break; } sp--; n = stack[sp]; continue; }
    n = near;
    if (dr != INF && sp < 40u) { stack[sp] = far; sp++; }
  }
  return false;
}

// the whole scene: ground plane, then the TLAS; shadow rays return their transmittance in T (0 = blocked)
fn trace(ro: vec3f, rd: vec3f, tmax: f32, shadow: bool, T: ptr<function, vec3f>) -> Hit {
  var hit: Hit; hit.t = tmax; hit.inst = NONE; hit.tri = NONE;
  if ((U.flags & 1u) != 0u && rd.y < 0.0 && ro.y > U.groundY) {
    let t = (U.groundY - ro.y) / rd.y;
    if (t < hit.t) {
      if (shadow) { *T = vec3f(0.0); return hit; }
      hit.t = t; hit.tri = NONE - 1u;
    }
  }
  let inv = 1.0 / select(vec3f(1e-20), rd, abs(rd) > vec3f(1e-20));
  var stack: array<u32, 48>;
  var sp = 0u;
  var n = select(U.tlasRoot, U.castRoot, shadow);
  if (boxT(n, ro, inv, hit.t) == INF) { return hit; }
  var guard = 0u;   // (a malformed tree costs time, never a hung GPU: 2026-11-26, an empty TLAS looped on itself)
  loop {
    guard++; if (guard > 65536u) { break; }
    let a = nodes[n * 2u]; let c = nodes[n * 2u + 1u];
    if (c.w > 0u) {
      for (var i = a.w; i < a.w + c.w; i++) {
        let r0 = bitcast<vec4f>(inst[i * 4u]); let r1 = bitcast<vec4f>(inst[i * 4u + 1u]); let r2 = bitcast<vec4f>(inst[i * 4u + 2u]);
        let lo = vec3f(dot(r0.xyz, ro) + r0.w, dot(r1.xyz, ro) + r1.w, dot(r2.xyz, ro) + r2.w);
        let ld = vec3f(dot(r0.xyz, rd), dot(r1.xyz, rd), dot(r2.xyz, rd));
        if (traceBLAS(inst[i * 4u + 3u].x, lo, ld, i, &hit, shadow, T)) { *T = vec3f(0.0); return hit; }
      }
      if (sp == 0u) { break; }
      sp--; n = stack[sp];
      continue;
    }
    let l = a.w; let r = a.w + 1u;
    var dl = boxT(l, ro, inv, hit.t); var dr = boxT(r, ro, inv, hit.t);
    var near = l; var far = r;
    if (dr < dl) { near = r; far = l; let t = dl; dl = dr; dr = t; }
    if (dl == INF) { if (sp == 0u) { break; } sp--; n = stack[sp]; continue; }
    n = near;
    if (dr != INF && sp < 48u) { stack[sp] = far; sp++; }
  }
  return hit;
}

// ── sky ────────────────────────────────────────────────────────────────────
fn envAt(d: vec3f) -> vec3f {
  let uv = vec2f(atan2(d.z, d.x) * (0.5 / PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5);
  return textureSampleLevel(envTex, envSamp, uv, 0.0).rgb * U.envK;
}

// SKY IMPORTANCE SAMPLING: texels by luminance × cos(elevation) (their solid angle), a 2D CDF (render/pt/tracer.js
// builds it). pdf over directions = p(texel) × texels / (2π² cos elevation).
fn envLum(t: vec2u) -> f32 { return dot(textureLoad(envTex, t, 0).rgb, vec3f(0.2126, 0.7152, 0.0722)); }
fn envPdf(d: vec3f) -> f32 {
  let sz = textureDimensions(envTex);
  let uv = vec2f(atan2(d.z, d.x) * (0.5 / PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5);
  let t = min(vec2u(uv * vec2f(sz)), sz - 1u);
  let ce = cos((uv.y - 0.5) * PI); let cc = cos(((f32(t.y) + 0.5) / f32(sz.y) - 0.5) * PI);
  return envLum(t) * cc / max(U.envSum, 1e-12) / (2.0 * PI * PI * max(ce, 1e-4));
}
struct EnvSample { d: vec3f, pdf: f32 };
fn findRow(row: u32, n: u32, u: f32) -> u32 {
  var lo = 0u; var hi = n - 1u;
  loop { if (lo >= hi) { break; } let m = (lo + hi) / 2u; if (textureLoad(envCdf, vec2u(m, row), 0).r < u) { lo = m + 1u; } else { hi = m; } }
  return lo;
}
fn sampleEnv(u: vec4f) -> EnvSample {
  let sz = textureDimensions(envTex);
  let y = findRow(sz.y, sz.y, u.x); let x = findRow(y, sz.x, u.y);
  let uv = vec2f((f32(x) + u.z) / f32(sz.x), (f32(y) + u.w) / f32(sz.y));
  let az = (uv.x - 0.5) * 2.0 * PI; let el = (uv.y - 0.5) * PI;
  var e: EnvSample;
  e.d = vec3f(cos(el) * cos(az), sin(el), cos(el) * sin(az));
  e.pdf = envPdf(e.d);
  return e;
}

${B.SURFACES}
fn spotK(l: Light, toL: vec3f) -> f32 {
  if (l.kind < 0.5) { return 1.0; }
  let c = dot(-toL, l.dir);
  return smoothstep(l.cosOuter, l.cosInner, c);
}

// the clouds' shadow at a point: the map where the point's own sun ray meets the ground, over the veil the sun colour already carries
// (the same map as the live views: render/cloudshadow.js) — outside it, as at the site
fn cloudT(p: vec3f) -> f32 {
  if (U.cloudA.w < 0.5) { return 1.0; }
  let uv = ((p.xz - U.cloudB.xy * p.y) * 0.001 - U.cloudA.xy) * U.cloudA.z + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { return 1.0; }
  return clamp(textureSampleLevel(cloudTex, envSamp, uv, 0.0).r * U.cloudB.z, 0.0, U.cloudB.z);
}

// ── THE AIR on the camera's first segment (render/fog.js exFogSeg + render/airrays.js, in one) ──
fn airTau(s0: f32, k: f32, y0: f32, oy: f32, dy: f32, L: f32) -> f32 {
  if (s0 <= 0.0 || L <= 0.0) { return 0.0; }
  if (abs(dy) < 1e-5) { return select(s0 * exp(-k * (oy - y0)) * L, s0 * L, oy < y0); }
  let ts = (y0 - oy) / dy;
  var t1 = 0.0; var t2 = L; var below = 0.0;
  if (dy > 0.0) { let b = clamp(ts, 0.0, L); below = b; t1 = b; } else { let a = clamp(ts, 0.0, L); below = L - a; t2 = a; }
  var o = s0 * below;
  if (t2 > t1) { let y1 = oy + dy * t1; let y2 = oy + dy * t2; o += s0 * (exp(-k * (y1 - y0)) - exp(-k * (y2 - y0))) / (k * dy); }
  return o;
}
fn hgA(g: f32, c: f32) -> f32 { let g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(max(1e-4, 1.0 + g2 - 2.0 * g * c), 1.5)); }
struct Air { T: f32, add: vec3f };
// tHit: the surface's distance (sky: < 0); skyC: the sky's light there (the shaded air's share is bounded by it)
fn airOf(ro: vec3f, rd: vec3f, tHit: f32, skyC: vec3f) -> Air {
  var A: Air; A.T = 1.0; A.add = vec3f(0.0);
  let sky = tHit < 0.0; let fogOn = U.fogB.w > 0.5 && U.fogA.x > 0.0;
  if (U.airD.x <= 0.0 && !fogOn) { return A; }
  // the closed form (as the live view's materials): the fog, and the haze before a surface (the sky holds its own)
  let L = select(tHit, 1e7, sky);
  let tf = select(0.0, airTau(U.fogA.x, U.fogA.y, U.fogA.z, ro.y, rd.y, L), fogOn);
  let th = select(airTau(U.airD.x, U.airD.y, 0.0, ro.y, rd.y, L), 0.0, sky);
  let t = tf + th; A.T = exp(-t); let a = 1.0 - A.T; let wf = select(0.0, tf / max(t, 1e-9), t > 0.0);
  let c = dot(rd, U.sunDir);
  A.add = a * (wf * U.fogC.xyz + (1.0 - wf) * U.airC.xyz) + a * wf * U.fogB.xyz * hgA(U.fogA.w, c);
  // the god rays: one point of the way, lit through a shadow ray × the clouds
  if (U.airC.w <= 0.0 || U.sunCol.x + U.sunCol.y + U.sunCol.z <= 0.0 || U.sunDir.y <= 0.0) { return A; }
  var Lr = select(tHit, U.fogC.w, sky);
  if (rd.y > 1e-4) { Lr = min(Lr, max(0.0, (U.airD.w - ro.y) / rd.y)); }
  if (rd.y < -1e-4) { Lr = min(Lr, max(0.0, (ro.y - U.groundY) / -rd.y)); }
  if (Lr <= 0.0) { return A; }
  let ts = rand4().x * Lr; let p = ro + rd * ts;
  let hh = max(p.y, 0.0) + U.airD.z;
  let sM = U.airA.x * exp(-hh / U.airA.z); let sR = U.airB.xyz * exp(-hh / U.airB.w);
  let sF = select(0.0, U.fogA.x * select(exp(-U.fogA.y * (p.y - U.fogA.z)), 1.0, p.y < U.fogA.z), fogOn);
  let Tt = exp(-(airTau(U.fogA.x, U.fogA.y, U.fogA.z, ro.y, rd.y, ts) * select(0.0, 1.0, fogOn) + airTau(U.airD.x, U.airD.y, 0.0, ro.y, rd.y, ts)));
  var Ts = vec3f(1.0);
  _ = trace(p, U.sunDir, INF, true, &Ts);
  let V = Ts * cloudT(p);                                  // relative to the view's sun (cloudT holds the site's 1 / veil)
  let inv = select(1.0, U.cloudB.z, U.cloudA.w > 0.5);
  let pM = hgA(U.airA.w, c); let pR = 0.0596831 * (1.0 + c * c);
  let Lh = U.sunCol * (sM * pM + sR * pR);
  let sH = sM * U.airE.x * smoothstep(0.5 * U.airD.w, U.airD.w, p.y);      // the humid layer under the clouds (render/airrays.js)
  let W = Lr * Tt * U.airC.w;
  var r = vec3f(0.0);
  if (sky) {
    let D = W * Lh * (V - vec3f(inv));
    let Us = W * dot(Lh, vec3f(0.2126, 0.7152, 0.0722)) * inv;
    r = D * min(1.0, dot(skyC, vec3f(0.2126, 0.7152, 0.0722)) / max(Us, 1e-9));
  } else {
    r = W * (Lh * V - U.sunCol * (sM + dot(sR, vec3f(0.3333))) * 0.0795775);
  }
  r += W * U.fogB.xyz * sF * hgA(U.fogA.w, c) * (V - vec3f(1.0)) * select(0.0, 1.0, fogOn);
  r += W * U.sunCol * sH * pM * V;                         // … lit where the sun reaches it: the beams
  A.add += r;
  return A;
}

// direct light at a surface: the sun (a point of its disc) and one lamp picked at random
fn direct(s: Surf, wo: vec3f) -> vec3f {
  var L = vec3f(0.0);
  let po = s.p + s.ng * (1e-4 + 2e-5 * max(abs(s.p.x), max(abs(s.p.y), abs(s.p.z))));
  let pb = s.p - s.ng * (1e-4 + 2e-5 * max(abs(s.p.x), max(abs(s.p.y), abs(s.p.z))));
  if (U.sunCol.x + U.sunCol.y + U.sunCol.z > 0.0) {
    let u = s2(dimBase + D_SUN);
    // uniform in the cone of the sun's disc
    let ct = mix(1.0, U.sunCos, u.x); let st = sqrt(max(0.0, 1.0 - ct * ct)); let ph = 2.0 * PI * u.y;
    let wi = normalize(frame(U.sunDir) * vec3f(st * cos(ph), st * sin(ph), ct));
    let f = evalOpaque(s, wo, wi);
    if (max(f.x, max(f.y, f.z)) > 0.0) {
      var T = vec3f(1.0);
      let o = select(pb, po, dot(wi, s.ng) > 0.0);
      _ = trace(o, wi, INF, true, &T);
      L += U.sunCol * f * T * cloudT(s.p);
    }
  }
  if (U.nLights > 0u) {
    let u = s2r(dimBase + D_LAMP);
    let k = min(u32(u.x * f32(U.nLights)), U.nLights - 1u);
    let l = U.lights[k];
    var lp = l.pos;
    if (l.size.x > 0.0) { lp += (vec3f(u.y, u.z, u.w) * 2.0 - 1.0) * l.size.x; }      // a soft lamp: a point in its bulb
    let dv = lp - s.p; let d2 = max(dot(dv, dv), 1e-4); let d = sqrt(d2); let wi = dv / d;
    var K = spotK(l, wi) / d2;
    if (l.size.y > 0.0) { let x = d / l.size.y; K *= clamp(1.0 - x * x * x * x, 0.0, 1.0); }    // range
    let f = evalOpaque(s, wo, wi);
    if (K > 0.0 && max(f.x, max(f.y, f.z)) > 0.0) {
      var T = vec3f(1.0);
      let o = select(pb, po, dot(wi, s.ng) > 0.0);
      _ = trace(o, wi, d * 0.999, true, &T);
      L += l.col * f * (K * f32(U.nLights)) * T;
    }
  }
  // the sky, importance-sampled; weighed against the BSDF's own rays (power heuristic)
  if ((U.flags & 2u) != 0u) {
    let e = sampleEnv(s2r(dimBase + D_SKY));
    if (e.pdf > 0.0) {
      let f = evalOpaque(s, wo, e.d);
      if (max(f.x, max(f.y, f.z)) > 0.0) {
        var T = vec3f(1.0);
        let o = select(pb, po, dot(e.d, s.ng) > 0.0);
        _ = trace(o, e.d, INF, true, &T);
        if (max(T.x, max(T.y, T.z)) > 0.0) {
          let pb2 = pdfBSDF(s, wo, e.d);
          let w = e.pdf * e.pdf / (e.pdf * e.pdf + pb2 * pb2);
          L += envAt(e.d) * f * T * (w / e.pdf);
        }
      }
    }
  }
  return L;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let px = gid.x; let py = P.y0 + gid.y;
  if (px >= U.width || gid.y >= P.rows || py >= U.height) { return; }
  let idx = py * U.width + px; let npx = U.width * U.height;
  var sumL = vec3f(0.0); var sumA = vec3f(0.0); var sumN = vec3f(0.0); var sumL2 = 0.0; var sumF = 0.0;
  for (var k = 0u; k < P.spp; k++) {
    sampleInit(vec2u(px + U.offX, py + U.offY), P.frame + k);
    let j = s4(D_PIXEL);
    // the camera: a pinhole, or a thin lens focused at U.focus
    let ndc = vec2f((f32(px + U.offX) + j.x) / f32(U.fullW) * 2.0 - 1.0, 1.0 - (f32(py + U.offY) + j.y) / f32(U.fullH) * 2.0);
    var rd = normalize(U.camFwd + U.camRight * (ndc.x * U.tanHalf * U.aspect) + U.camUp * (ndc.y * U.tanHalf));
    var ro = U.camPos;
    if (U.tanHalf < 0.0) {
      // orthographic: tanHalf = −(half the picture plane's height, m); parallel rays along the view direction
      rd = U.camFwd;
      ro = U.camPos + U.camRight * (ndc.x * -U.tanHalf * U.aspect) + U.camUp * (ndc.y * -U.tanHalf);
    } else if (U.tanHalf > 1.0e8) {
      // the 360° panorama (tanHalf = 1e9): equirectangular — the frame's width = all round, its height = pole to pole
      let lon = ndc.x * PI; let lat = ndc.y * PI * 0.5;
      rd = normalize(cos(lat) * (sin(lon) * U.camRight + cos(lon) * U.camFwd) + sin(lat) * U.camUp);
    } else if (U.lensR > 0.0) {
      let fp = ro + rd * (U.focus / dot(rd, U.camFwd));
      let r = sqrt(j.z) * U.lensR; let ph = 2.0 * PI * j.w;
      ro += U.camRight * (r * cos(ph)) + U.camUp * (r * sin(ph));
      rd = normalize(fp - ro);
    }
    var thr = vec3f(1.0); var L = vec3f(0.0); var spec = true; var prevPdf = 0.0;
    var guideA = vec3f(0.0); var guideN = vec3f(0.0); var guided = false;
    // the guides FOLLOW a sharp reflection (coat, polished metal, α < 0.08), tinted by what it reflects: a lacquer's black
    // albedo under a mirror-sharp reflection told the denoiser the reflected detail was noise on a flat surface (Cycles does the same)
    var gTint = vec3f(1.0); var gAny = false; var gFol = false;     // gFol: this sample's guides followed a reflection
    var med = vec3f(0.0);                                          // the volume the ray is in: its absorption σ / m (water), 0 = air
    for (var depth = 0u; depth <= U.bounces; depth++) {
      dimBase = D_BOUNCE + depth * D_STRIDE;
      var T = vec3f(1.0);
      let h = trace(ro, rd, INF, false, &T);
      if (h.tri == NONE) {
        var sky = envAt(rd);
        if (depth == 0u && U.bgOn > 0.0) { sky = U.bgCol; }
        if (depth == 0u && U.bgOn <= 0.0 && U.airE.y > 0.0) { sky *= U.airE.y; }   // the sky SEEN takes its look (render/sky.js lookK), not its light
        // after a diffuse / glossy bounce the sky was also sampled directly: MIS weight
        var w = 1.0;
        if (!spec && (U.flags & 2u) != 0u) { let pe = envPdf(rd); w = prevPdf * prevPdf / (prevPdf * prevPdf + pe * pe); }
        // the sun's disc itself: seen directly or in a mirror / through glass (the light sampling covers the rest)
        var c = thr * sky * w;
        if (spec && dot(rd, U.sunDir) >= U.sunCos) { c += thr * U.sunCol * U.sunDiscK; }
        if (depth == 0u && U.bgOn <= 0.0) { let A = airOf(ro, rd, -1.0, c); c = max(c * A.T + thr * A.add, c * A.T * 0.25); }   // the air before the sky
        if (depth > 1u) { c = min(c, vec3f(U.clampInd)); }
        L += c;
        if (!guided) { guideA = gTint * sky / max(1e-3, max(sky.x, max(sky.y, sky.z))); if (!gAny) { guideN = -rd; } guided = true; }
        if (depth == 0u) { gFol = true; }                  // the sky seen directly: exact already, no texture-detail step there
        break;
      }
      if (med.x + med.y + med.z > 0.0) { thr *= exp(-med * h.t); }   // Beer–Lambert: what the water took on the way here
      if (depth == 0u && U.bgOn <= 0.0) { let A = airOf(ro, rd, h.t, vec3f(0.0)); L += thr * max(A.add, vec3f(0.0)); thr *= A.T; }   // the air before the first surface (its light: the haze's + the shaded glow, never below 0)
      var s = surface(h, rd);
      s.p = ro + rd * h.t;
      let wo = -rd;
      // shader bevel: rounded edges, seen directly (MuTracer's choice too: the probes cost a BLAS walk each)
      if (depth == 0u && s.bevel > 0.0 && h.tri != NONE - 1u) {
        s.ns = bevelNormal(h, s);
        if (dot(s.ns, wo) < 0.0) { s.ns = normalize(s.ns + wo * (1e-3 - dot(s.ns, wo))); }
      }
      if (max(s.emit.x, max(s.emit.y, s.emit.z)) > 0.0) {
        var c = thr * s.emit;
        if (depth > 1u) { c = min(c, vec3f(U.clampInd)); }
        L += c;
      }
      var follow = false;
      if (!guided && s.trans < 0.5) { guideA = gTint * s.base; guideN = s.ns; guided = true; gAny = true; follow = depth < 2u; }
      // the visible surface reflects sharply (a clear coat or a polished base, α < 0.08): the texture-detail step keeps off it —
      // marked by the SURFACE, not by the lobe a sample picked (on a lacquer few samples take the coat, yet they carry the reflection)
      if (depth == 0u && s.trans < 0.5) { let al0 = baseAlpha(s); if ((s.coat > 0.0 && s.coatRough * s.coatRough < 0.08) || max(al0.x, al0.y) < 0.08) { gFol = true; } }
      if (depth == U.bounces) { break; }
      // light from the sun and the lamps (glass is all specular: none)
      if (s.trans < 0.999) {
        var c = thr * direct(s, wo);
        if (depth > 0u) { c = min(c, vec3f(U.clampInd)); }
        L += c;
      }
      let b = sampleBSDF(s, wo);
      if (!b.ok) { break; }
      // through a volume's face (not a thin pane): in = its absorption, out = air
      if (s.trans > 0.5 && b.specular && !b.through && dot(b.d, s.ng) < 0.0 && h.tri != NONE - 1u) {
        if (s.front) { let mi = matTable[inst[h.inst * 4u + 3u].y + (tris[h.tri].w & 0xffffu)]; med = mats[mi * MAT_STRIDE + 8u].yzw; } else { med = vec3f(0.0); }
      }
      if (follow && b.specular && !b.through) { guided = false; gFol = true; gTint *= clamp(b.w, vec3f(0.0), vec3f(1.0)); }
      thr *= b.w;
      if (!b.through) { spec = b.specular; prevPdf = select(pdfBSDF(s, wo, b.d), 0.0, spec); }
      let off = 1e-4 + 2e-5 * max(abs(s.p.x), max(abs(s.p.y), abs(s.p.z)));
      ro = s.p + s.ng * select(-off, off, dot(b.d, s.ng) > 0.0);
      rd = b.d;
      // Russian roulette after three bounces
      if (depth >= 3u) {
        let q = clamp(max(thr.x, max(thr.y, thr.z)), 0.05, 0.95);
        if (rand4().x > q) { break; }
        thr /= q;
      }
      if (max(thr.x, max(thr.y, thr.z)) <= 0.0) { break; }
    }
    if (!guided && !gAny) { guideN = vec3f(0.0); }
    let Lc = select(L, vec3f(0.0), L != L);          // a NaN never reaches the picture
    sumL += Lc; sumL2 += lum(Lc) * lum(Lc);
    sumA += guideA; sumN += guideN; sumF += select(0.0, 1.0, gFol);
  }
  let n = f32(P.spp);
  accum[idx] += vec4f(sumL, n);
  accum[npx + idx] += vec4f(sumA, sumL2);
  // plane 2's w: how many samples' guides followed a sharp reflection (the texture-detail step stays off there); the count is plane 0's
  accum[2u * npx + idx] += vec4f(sumN, sumF);
}
`;

  const DISPLAY = /* wgsl */`
struct D { width: u32, height: u32, mode: u32, tone: u32, exposure: f32, sat: f32, power: f32, pad: f32 };
@group(0) @binding(0) var<storage, read> accum: array<vec4f>;
@group(0) @binding(1) var<uniform> Dp: D;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
fn agxContrast(x: vec3f) -> vec3f {
  let x2 = x * x; let x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
// three.js AgXToneMapping (r159+), the same matrices and curve
fn agx(c0: vec3f) -> vec3f {
  let toRec2020 = mat3x3f(vec3f(0.6274, 0.0691, 0.0164), vec3f(0.3293, 0.9195, 0.0880), vec3f(0.0433, 0.0113, 0.8956));
  let toSRGB = mat3x3f(vec3f(1.6605, -0.1246, -0.0182), vec3f(-0.5876, 1.1329, -0.1006), vec3f(-0.0728, -0.0083, 1.1187));
  let inset = mat3x3f(vec3f(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3f(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3f(0.0482516061458583, 0.101439036467562, 0.811302368396859));
  let outset = mat3x3f(vec3f(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3f(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3f(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
  var c = inset * (toRec2020 * c0);
  c = max(c, vec3f(1e-10));
  c = clamp((log2(c) + 12.47393) / (4.026069 + 12.47393), vec3f(0.0), vec3f(1.0));
  c = agxContrast(c);
  // the look (power, saturation): EX3D's 'AgX Photographic' = power 1.15, saturation 1.3
  c = pow(max(c, vec3f(0.0)), vec3f(Dp.power));
  let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  c = l + (c - l) * Dp.sat;
  c = outset * c;
  c = pow(max(vec3f(0.0), c), vec3f(2.2));
  return clamp(toSRGB * c, vec3f(0.0), vec3f(1.0));
}
fn toSRGB(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let x = min(u32(pos.x), Dp.width - 1u); let y = min(u32(pos.y), Dp.height - 1u);
  let i = y * Dp.width + x; let n = Dp.width * Dp.height;
  let a = accum[i + n * min(Dp.mode, 2u)];
  let cnt = select(a.w, accum[i].w, Dp.mode >= 1u);                // the count is plane 0's (1's w: Σ luminance², 2's: reflections followed)
  var c = a.rgb / max(cnt, 1.0);
  if (Dp.mode == 1u) { return vec4f(toSRGB(clamp(c, vec3f(0.0), vec3f(1.0))), 1.0); }
  if (Dp.mode == 2u) { return vec4f(c * 0.5 + 0.5, 1.0); }
  c *= Dp.exposure;
  if (Dp.tone == 0u) { c = agx(c); } else { c = clamp(c, vec3f(0.0), vec3f(1.0)); }
  return vec4f(toSRGB(c), 1.0);
}
`;

  root.PTKernel = { TRACE, DISPLAY };
})(typeof window !== 'undefined' ? window : globalThis);
