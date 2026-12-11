/* ─── sky.js — a physical sky with the sun in it. window.Sky
 *
 *   The Preetham daylight model (the same maths as three.js' Sky shader, which
 *   the erichlof path tracing demos also use): Rayleigh scattering for the
 *   blue, Mie scattering for haze and the bright halo around the sun, the
 *   atmosphere's extinction for the warm low sun — plus a sun disc of real
 *   angular size with a soft corona, and the ground below the horizon lit in
 *   its albedo.
 *
 *   Baked on the CPU into equirectangular textures, cached per sky setting:
 *     texture(THREE, site, { kind: 'hdr' | 'ldr', sun: true|false })
 *       hdr → FloatType (path tracer, SSGI environment/background)
 *       ldr → sRGB bytes, tone mapped (the fast view's background)
 *       sun:false leaves the disc out (for lighting, when a DirectionalLight
 *       already carries the sun and it must not count twice).
 *   light(site) → { color, skyColor, groundColor } matching the sky, for lights.
 *
 *   site (model.site, see sun.js) adds: sky 'atmosphere' (default: Rayleigh, Mie and ozone
 *   in real units, js/render/atmosphere.js) | 'physical' (Preetham, legacy) | 'gradient';
 *   Preetham: turbidity, rayleigh, mie, mieG, sunSize (degrees), corona, albedo (#hex).
 *   daylight(site) → sun / sky irradiance in the sky texture's own units (atmosphere only):
 *   renderers light the sun with K × sunIntensity and the environment with K, so their ratio is real.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';

  const PI = Math.PI;
  const DEF = { sky: 'atmosphere', turbidity: 2.5, rayleigh: 1.2, mie: 0.005, mieG: 0.8, sunSize: 0.9, corona: 1, albedo: '#8a8478' };
  const totalRayleigh = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
  const MieConst = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14];
  const SCALE = 0.35;                       // Preetham radiance → our exposure

  const params = (site) => Object.assign({}, DEF, site || {});
  const hex = (s) => { const n = parseInt(String(s || '#808080').slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((c) => Math.pow(c, 2.2)); };

  // Unit vector towards the sun in three.js world space (y up, north = −z when north = 0).
  function sunVector(site) {
    const d = root.Sun.direction(site);
    const L = Math.hypot(d.x, d.z, d.y) || 1;
    return [d.x / L, d.z / L, -d.y / L];
  }

  const isAtmosphere = (site) => params(site).sky === 'atmosphere' && !!root.Atmosphere;
  // Radiance of the sky in direction dir (unit, y up) — linear RGB.
  function makeShader(site, withSun) {
    if (isAtmosphere(site)) return root.Atmosphere.shader(site, withSun);
    const p = params(site);
    const s = sunVector(site);
    const cutoffAngle = 1.6110731556870734, steepness = 1.5, EE = 1000;
    const sunE = EE * Math.max(0, 1 - Math.exp(-((cutoffAngle - Math.acos(Math.max(-1, Math.min(1, s[1])))) / steepness)));
    const betaR = totalRayleigh.map((v) => v * p.rayleigh);
    const c = 0.2 * p.turbidity * 10e-18;
    const betaM = MieConst.map((v) => 0.434 * c * v * p.mie);
    const g = p.mieG, g2 = g * g;
    const hg = (cosT, gg) => { const gg2 = gg * gg; return (1 / (4 * PI)) * ((1 - gg2) / Math.pow(1 - 2 * gg * cosT + gg2, 1.5)); };
    const sunR = (p.sunSize / 2) * PI / 180, cosSun = Math.cos(sunR), cosSoft = Math.cos(sunR * 1.25);
    const albedo = hex(p.albedo);
    const horizonK = Math.min(1, Math.max(0, Math.pow(1 - s[1], 5)));
    // Sky colour just above the horizon under the sun, to light the ground with.
    const out = [0, 0, 0];
    function above(dx, dy, dz, sunDisc) {
      const y = Math.min(1, Math.max(0, dy));
      const zen = Math.acos(y);
      const inv = 1 / (Math.cos(zen) + 0.15 * Math.pow(93.885 - (zen * 180) / PI, -1.253));
      const sR = 8.4e3 * inv, sM = 1.25e3 * inv;
      const cosT = dx * s[0] + dy * s[1] + dz * s[2];
      const rPhase = (3 / (16 * PI)) * (1 + Math.pow(cosT * 0.5 + 0.5, 2));
      const mPhase = hg(cosT, g);
      for (let i = 0; i < 3; i++) {
        const Fex = Math.exp(-(betaR[i] * sR + betaM[i] * sM));
        const ratio = (betaR[i] * rPhase + betaM[i] * mPhase) / (betaR[i] + betaM[i]);
        let Lin = Math.pow(sunE * ratio * (1 - Fex), 1.5);
        Lin *= 1 + (Math.pow(sunE * ratio * Fex, 0.5) - 1) * horizonK;
        let v = (Lin + 0.1 * Fex) * 0.04 + (i === 1 ? 0.0003 : i === 2 ? 0.00075 : 0);
        if (sunDisc) {
          // The disc, softened at its rim, and a tight corona around it.
          const disc = cosT >= cosSun ? 1 : cosT > cosSoft ? (cosT - cosSoft) / (cosSun - cosSoft) : 0;
          const sunL = Math.min(sunE * Fex, 80);
          v += disc * 760 * sunL;
          v += p.corona * sunL * 0.02 * hg(cosT, 0.995) * (1 - disc);
        }
        out[i] = v * SCALE;
      }
      return out;
    }
    const hz = above(-s[0], 0.02, -s[2], false).slice(), hz2 = above(s[0], 0.02, s[2], false).slice(), zenith = above(0, 1, 0, false).slice();
    // Lambertian ground: sky light plus the sun's irradiance (a 0.53° disc) through the air.
    const sunT = (() => { const y = Math.min(1, Math.max(0.01, s[1])), zen = Math.acos(y);
      const inv = 1 / (Math.cos(zen) + 0.15 * Math.pow(93.885 - (zen * 180) / PI, -1.253));
      return [0, 1, 2].map((i) => Math.exp(-(betaR[i] * 8.4e3 * inv + betaM[i] * 1.25e3 * inv))); })();
    const groundLight = [0, 1, 2].map((i) => (hz[i] + hz2[i] + zenith[i] * 2) / 4 + Math.max(0, s[1]) * Math.min(sunE * sunT[i], 80) * 760 * SCALE * 6.7e-5 / PI);
    radianceFn.transmittance = function (dy) {
      const y = Math.min(1, Math.max(0.01, dy)), zen = Math.acos(y);
      const inv = 1 / (Math.cos(zen) + 0.15 * Math.pow(93.885 - (zen * 180) / PI, -1.253));
      return [0, 1, 2].map((i) => Math.exp(-(betaR[i] * 8.4e3 * inv + betaM[i] * 1.25e3 * inv)));
    };
    return radianceFn;
    function radianceFn(dx, dy, dz) {
      if (dy >= 0) return above(dx, dy, dz, withSun);
      // Below the horizon: the ground in its albedo, fading from the horizon haze.
      const hzc = above(dx, 0, dz, false);
      const t = Math.min(1, -dy / 0.06);
      for (let i = 0; i < 3; i++) out[i] = hzc[i] * (1 - t) + albedo[i] * groundLight[i] * t;
      return out;
    }
  }

  // ── baked textures ────────────────────────────────────────────────────────
  const cache = new Map();                 // key → { data, w, h }
  function bake(site, kind, withSun, W, H, scale, live) {
    const p = params(site), sun = root.Sun.position(site);
    const atmo = isAtmosphere(site);
    // An atmosphere sky is in sun units (≈ 0.05 for blue sky): LDR previews brighten it.
    const gain = (scale || 1) * (atmo && kind !== 'hdr' ? 9 : 1);
    const key = JSON.stringify([kind, withSun, W, H, gain, atmo ? root.Atmosphere.params(site) : 0, p.sky, (site && site.altitude) || 0, p.turbidity, p.rayleigh, p.mie, p.mieG, p.sunSize, p.corona, p.albedo, Math.round(sun.azimuth * 10), Math.round(sun.altitude * 10), (site && site.north) || 0, (site && site.skyIntensity) || 1,
      atmo && root.Moon ? [site && site.night || null, site && site.date, site && site.time, site && site.latitude, site && site.longitude, site && site.utcOffset] : 0,
      atmo ? (site && site.clouds) || null : 0,                        // the cloud layer (render/clouds.js)
      atmo && root.CloudVol && root.CloudVol.on(site) ? 'vol' : 0,     // … or the volume (render/cloudvol.js)
      atmo && root.CloudField ? root.CloudField.time(site) : 0,        // drifted this far (render/cloudfield.js time)
      root.Stars ? root.Stars.version : 0, root.MoonMap ? root.MoonMap.version : 0]);   // the real stars / moon loaded since   // the night: moon and stars move with the hour
    if (cache.has(key)) return cache.get(key);
    const k = (site && site.skyIntensity != null ? site.skyIntensity : 1) * gain;
    const hdr = kind === 'hdr';
    // volumetric clouds: the GPU panorama read back — the very sky (and clouds) the live view shows (ONE sky component)
    // (live: the view's stand-in while the GPU panorama's shader links — never waits for it; that answer is the CPU sky, not kept)
    const volW = atmo && H * 2 === W && root.CloudVol && root.CloudVol.on(site) && root.SkyGPU;
    const V = volW ? root.SkyGPU.data(site, W, { scale: gain, final: true, live: !!live }) : null;
    const keep = !(volW && live);
    if (!keep && !V && cache.has(key + '|live')) return cache.get(key + '|live');   // (the stand-in: its own entry and texture, made once)
    if (V) { const rec = bakeVol(site, kind, withSun, V, k, key); if (cache.size > 12) cache.delete(cache.keys().next().value); cache.set(key, rec); return rec; }
    const f = makeShader(site, withSun);
    const data = hdr ? new Float32Array(W * H * 4) : new Uint8Array(W * H * 4);
    for (let j = 0; j < H; j++) {
      const el = ((j + 0.5) / H - 0.5) * PI, cy = Math.sin(el), ce = Math.cos(el);
      // DataTextures are not flipped: row 0 is the bottom (v = 0).
      const row = (hdr ? j : j) * W;
      for (let i = 0; i < W; i++) {
        const a = ((i + 0.5) / W - 0.5) * 2 * PI;
        const c = f(Math.cos(a) * ce, cy, Math.sin(a) * ce);
        const o = (row + i) * 4;
        if (hdr) { data[o] = c[0] * k; data[o + 1] = c[1] * k; data[o + 2] = c[2] * k; data[o + 3] = 1; }
        else {
          for (let n = 0; n < 3; n++) {
            const x = c[n] * k * 1.1, t = x / (1 + x);                     // Reinhard
            data[o + n] = Math.round(255 * Math.min(1, Math.pow(t, 1 / 2.2)));
          }
          data[o + 3] = 255;
        }
      }
    }
    const rec = { data, w: W, h: H, key: keep ? key : key + '|live' };
    if (cache.size > 12) cache.delete(cache.keys().next().value);
    cache.set(rec.key, rec);
    return rec;
  }

  // the panorama from the GPU + the sun's disc (clear-sky disc × the volume's transmittance towards it), as bake() lays it out
  function bakeVol(site, kind, withSun, V, k, key) {
    const W = V.w, H = V.h, hdr = kind === 'hdr', f32 = V.data.slice();
    if (withSun) {
      const clear = Object.assign({}, site, { clouds: null }), fS = root.Atmosphere.shader(clear, true), f0 = root.Atmosphere.shader(clear, false);
      // a disc (the sun's, the moon's): the clear sky's disc there, × the volume's transmittance towards it
      const addDisc = (s, rr) => {
        if (!s || s[1] < -0.05) return;
        const Ts = root.CloudVol.veil(site, s), cr = Math.cos(rr), elS = Math.asin(Math.max(-1, Math.min(1, s[1])));
        const j0 = Math.max(0, Math.floor(((elS - rr) / PI + 0.5) * H)), j1 = Math.min(H - 1, Math.ceil(((elS + rr) / PI + 0.5) * H));
        for (let j = j0; j <= j1; j++) {
          const el = ((j + 0.5) / H - 0.5) * PI, cy = Math.sin(el), ce = Math.cos(el);
          for (let i = 0; i < W; i++) {
            const a = ((i + 0.5) / W - 0.5) * 2 * PI, dx = Math.cos(a) * ce, dz = Math.sin(a) * ce;
            if (dx * s[0] + cy * s[1] + dz * s[2] < cr) continue;
            const c1 = fS(dx, cy, dz).slice(), c0 = f0(dx, cy, dz), o = (j * W + i) * 4, t = (Ts == null ? 1 : Ts) * k;
            for (let n = 0; n < 3; n++) f32[o + n] += Math.max(0, c1[n] - c0[n]) * t;
          }
        }
      };
      addDisc(sunVector(site), Math.max(2 * sunSize(site) * PI / 180, 2.5 * PI / H));
      // the moon (render/moonmap.js: the real one, its artistic size) — it was missing from the volume's sky (S2)
      const N = root.Moon && root.Moon.night(site);
      if (N && N.moon) addDisc(root.Moon.position(site).dir, Math.max(0.4 * PI / 180 * (root.MoonMap ? root.MoonMap.size(site) : 1), 2.5 * PI / H));
    }
    if (hdr) return { data: f32, w: W, h: H, key, vol: true };
    const data = new Uint8Array(W * H * 4);
    for (let q = 0; q < W * H; q++) { for (let n = 0; n < 3; n++) { const x = f32[q * 4 + n] * 1.1, t = x / (1 + x); data[q * 4 + n] = Math.round(255 * Math.min(1, Math.pow(t, 1 / 2.2))); } data[q * 4 + 3] = 255; }
    return { data, w: W, h: H, key, vol: true };
  }

  const texCache = new WeakMap();          // THREE → Map(key → texture)
  function texture(THREE, site, opts) {
    opts = opts || {};
    const kind = opts.kind || 'hdr', withSun = opts.sun !== false;
    const W = opts.width || (kind === 'hdr' ? 1024 : 1024), H = W / 2;
    const b = bake(site, kind, withSun, W, H, opts.scale, opts.live);
    let m = texCache.get(THREE); if (!m) { m = new Map(); texCache.set(THREE, m); }
    let t = m.get(b.key + (opts.tag || ''));
    if (t) return t;
    let halfData = null;
    if (kind === 'hdr' && opts.half && THREE.DataUtils) {
      halfData = new Uint16Array(b.data.length);
      for (let i = 0; i < b.data.length; i++) halfData[i] = THREE.DataUtils.toHalfFloat(Math.min(65000, b.data[i]));
    }
    t = halfData ? new THREE.DataTexture(halfData, b.w, b.h, THREE.RGBAFormat, THREE.HalfFloatType)
      : kind === 'hdr'
      ? new THREE.DataTexture(b.data, b.w, b.h, THREE.RGBAFormat, THREE.FloatType)
      : new THREE.DataTexture(b.data, b.w, b.h, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.wrapS = THREE.RepeatWrapping;
    if (kind !== 'hdr' && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    if (m.size > 8) { const first = m.keys().next().value; const old = m.get(first); m.delete(first); if (old && old.dispose) old.dispose(); }
    m.set(b.key + (opts.tag || ''), t);
    return t;
  }

  // Sun colour through the atmosphere, and sky / ground colours for ambient lights.
  function light(site) {
    if (isAtmosphere(site)) { const D = root.Atmosphere.daylight(site); return { sunColor: D.sunColor, skyColor: D.skyColor, groundColor: D.groundColor }; }
    const f = makeShader(site, false), s = sunVector(site);
    const sunC = f.transmittance(s[1]);
    const m = Math.max(sunC[0], sunC[1], sunC[2]) || 1;
    const zen = f(0, 1, 0).slice(), gm = hex(params(site).albedo);
    const toHex = (c, scale) => '#' + c.map((v) => Math.round(255 * Math.min(1, Math.pow(Math.max(0, v * scale), 1 / 2.2))).toString(16).padStart(2, '0')).join('');
    const zm = Math.max(zen[0], zen[1], zen[2]) || 1;
    return { sunColor: toHex(sunC, 1 / m), skyColor: toHex(zen, 1 / zm), groundColor: toHex(gm, 1) };
  }

  const isPhysical = (site) => params(site).sky !== 'gradient';

  const daylight = (site) => (isAtmosphere(site) ? root.Atmosphere.daylight(site) : null);
  // A fixed "sunny day" camera for the physical sky: every renderer multiplies its sun
  // constant by this, and lights its environment at the same scale.
  const DAY_GAIN = 2.5;
  // Auto exposure (fx.autoEv): EV that brings this hour's daylight to a clear 45° sun's level,
  // adapting 85 % (a dusk still looks like dusk). 0 when the sky is not the atmosphere.
  function autoEv(site) {
    const D = daylight(site); if (!D) return 0;
    // (the night ambient is a fill for the eye: it lightens the shadows without pulling the exposure down)
    const E = D.sunIntensity * Math.max(0, D.dir[1]) * (site && site.sunIntensity != null ? site.sunIntensity : 1) + Math.max(0, D.skyIntensity - (D.ambient || 0)) * (site && site.skyIntensity != null ? site.skyIntensity : 1)
      + (D.moon ? D.moon.intensity * Math.max(0, D.moon.dir[1]) : 0);
    // the eye adapts only partly at night: a moonlit scene stays darker than day, a moonless one dark
    let ev = Math.max(-3, Math.min(8 + 2 * (D.night || 0), Math.log2(0.71 / Math.max(1e-6, E)) * (0.85 - 0.1 * (D.night || 0))));
    // ... and never so far that the night sky (its ambient) turns from blue to grey: ~7 % of white at most
    if (D.ambient > 0) ev = Math.min(ev, Math.log2(0.07 / (4.75 * D.ambient / Math.PI)));
    return ev;
  }
  // ── the sun disc as a sprite ───────────────────────────────────────────────
  // Baked into an equirect sky, a 0.5° sun is two or three texels: stretched over a 70° view it turns
  // into a blocky blob. The raster views leave it out of the sky (texture sun:false) and draw it as a
  // camera-facing disc instead: limb-darkened, anti-aliased, the site's size, behind the model.
  const sunSize = (site) => (isAtmosphere(site) ? root.Atmosphere.params(site).sunSize : params(site).sunSize) || 0.53;
  // How bright the sun is now: ≈ 1 for a clear high sun, less low in the sky, × the site's sun strength.
  function sunBrightness(site) {
    const k = site && site.sunIntensity != null ? +site.sunIntensity : 1, D = daylight(site);
    if (D) return D.sunIntensity * k;
    const L = root.Sun && root.Sun.lighting(site);
    return L ? L.sunStrength : k;
  }
  const discs = new WeakMap();
  function sunDisc(THREE) {
    let m = discs.get(THREE);
    if (m) return m;
    // 256 px: the disc to r = 80, then a tight aureole fading out to the edge
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d'), img = g.createImageData(N, N), R = 80;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const r = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2);
      let v;
      if (r <= R) { const mu = Math.sqrt(Math.max(0, 1 - (r / R) * (r / R))); v = 1 - 0.55 * (1 - mu); }  // limb darkening
      else v = 0;
      const edge = Math.max(0, Math.min(1, R + 0.75 - r));                     // ~1.5 px anti-aliased rim
      const aur = r > R ? 0.035 * Math.exp(-(r - R) / 14) : 0;
      const a = Math.max(v * edge, aur);
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    m.frustumCulled = false; m.renderOrder = -1; m.userData.discFrac = 2 * R / N;
    discs.set(THREE, m);
    return m;
  }
  // Put the disc where the sun is for `camera` (drawn at least ~5 px across on a view h px tall).
  // gain: the view's sun scale (its colour is multiplied up so tone mapping keeps it white-hot).
  function placeSunDisc(m, site, camera, h, gain) {
    const v = sunVector(site);
    if (v[1] < -0.03) { m.visible = false; return; }
    m.visible = true;
    const D = camera.far * 0.8, fov = (camera.fov || 45) * Math.PI / 180;
    const r = Math.max(sunSize(site) / 2 * Math.PI / 180, fov / Math.max(1, h) * 2.5);
    m.position.set(camera.position.x + v[0] * D, camera.position.y + v[1] * D, camera.position.z + v[2] * D);
    m.quaternion.copy(camera.quaternion);
    m.scale.setScalar(2 * D * Math.tan(r) / m.userData.discFrac);
    const D2 = daylight(site), col = D2 ? D2.sunColor : light(site).sunColor;
    // behind a cloud the disc goes (its light is already veiled: D.cloudVeil)
    const veil = D2 && D2.cloudVeil != null ? Math.pow(Math.max(0, (D2.cloudVeil - 0.1) / 0.9), 2) : 1;
    m.material.color.set(col).multiplyScalar(Math.max(4, 60 * sunBrightness(site) * (gain || 1)) * veil);
    m.visible = veil > 0.01;
    m.updateMatrixWorld();
  }


  // ── the moon's disc as a sprite, with its phase ────────────────────────────
  // Lit side towards +x in the texture; placeMoonDisc turns it towards the sun on screen.
  const moonTex = new Map();
  function moonDisc(THREE, phase, site) {
    let m = moonTex.get(THREE); if (!m) { m = { mesh: null, tex: new Map() }; moonTex.set(THREE, m); }
    // the REAL moon (render/moonmap.js) when its maps are in: lit by the true sun in the disc's own frame (north up the sky)
    const MM = root.MoonMap, mo = site && MM && MM.ready() && root.Moon ? root.Moon.position(site) : null;
    if (mo) {
      const sun = root.Sky.sunVector(site), F = MM.frame(mo.dir, root.Moon.equatorial(site)), s = MM.sunIn(F, mo.dir, sun);
      const key = 'real:' + MM.version + ':' + s.map((x) => Math.round(x * 40)).join(',');
      let tex = m.tex.get(key);
      if (!tex) {
        tex = new THREE.CanvasTexture(MM.canvas(s, 256));
        tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        if (m.tex.size > 24) { const k0 = m.tex.keys().next().value; m.tex.get(k0).dispose(); m.tex.delete(k0); }
        m.tex.set(key, tex);
      }
      if (!m.mesh) {
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: true });
        m.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
        m.mesh.frustumCulled = false; m.mesh.renderOrder = -1;
      }
      m.mesh.userData.discFrac = 0.75; m.mesh.userData.real = true; m.mesh.userData.frame = F;
      if (m.mesh.material.map !== tex) { m.mesh.material.map = tex; m.mesh.material.needsUpdate = true; }
      return m.mesh;
    }
    const q = Math.round(phase / 3) * 3, key = q;
    let tex = m.tex.get(key);
    if (!tex) {
      const N = 128, R = 48, cv = document.createElement('canvas'); cv.width = cv.height = N;
      const g = cv.getContext('2d'), img = g.createImageData(N, N), ph = q * Math.PI / 180;
      const sx = Math.sin(ph), sz = Math.cos(ph);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const px = (x + 0.5 - N / 2) / R, py = (y + 0.5 - N / 2) / R, rr = px * px + py * py, i = (y * N + x) * 4;
        const edge = Math.max(0, Math.min(1, (1 - Math.sqrt(rr)) * R + 0.5));
        if (rr >= 1.02) { img.data[i + 3] = 0; continue; }
        const nz = Math.sqrt(Math.max(0, 1 - rr));
        const lit = px * sx + nz * sz;
        const k = Math.max(0.03, Math.min(1, lit * 5 + 0.5));
        // the maria: soft darker patches (not a map, just the moon's familiar mottling)
        const mar = 0.82 + 0.18 * Math.sin(px * 5.1 + 1.3) * Math.sin(py * 4.3 - 0.7) - 0.12 * Math.exp(-((px + 0.25) ** 2 + (py + 0.2) ** 2) * 6);
        const v = Math.round(255 * Math.min(1, k * mar));
        img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = Math.min(255, v + 4); img.data[i + 3] = Math.round(255 * edge * Math.min(1, 0.25 + k));
      }
      g.putImageData(img, 0, 0);
      tex = new THREE.CanvasTexture(cv);
      tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
      if (m.tex.size > 24) { const k0 = m.tex.keys().next().value; m.tex.get(k0).dispose(); m.tex.delete(k0); }
      m.tex.set(key, tex);
    }
    if (!m.mesh) {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: true });
      m.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      m.mesh.frustumCulled = false; m.mesh.renderOrder = -1; m.mesh.userData.discFrac = 96 / 128;
    }
    m.mesh.userData.real = false; m.mesh.userData.discFrac = 96 / 128;
    if (m.mesh.material.map !== tex) { m.mesh.material.map = tex; m.mesh.material.needsUpdate = true; }
    return m.mesh;
  }
  // Place it where the moon is, lit side towards the sun on screen; exposure: the view's multiplier.
  function placeMoonDisc(m, site, camera, h, exposure) {
    const D = daylight(site), mo = D && D.moon;
    if (!mo || mo.dir[1] < -0.02) { m.visible = false; return; }
    m.visible = true;
    const v = mo.dir, far = camera.far * 0.8, fov = (camera.fov || 45) * Math.PI / 180;
    const r = Math.max(0.26 * Math.PI / 180 * (root.MoonMap ? root.MoonMap.size(site) : 1), fov / Math.max(1, h) * 3);   // × the artistic size
    m.position.set(camera.position.x + v[0] * far, camera.position.y + v[1] * far, camera.position.z + v[2] * far);
    m.quaternion.copy(camera.quaternion);
    // turn the lit limb towards where the sun is on screen
    const s = D.dir, inv = camera.quaternion.clone().invert();
    const toCam = (a) => { const q = new m.position.constructor(a[0], a[1], a[2]); q.applyQuaternion(inv); return q; };
    const ms = toCam(v), ss = toCam(s);
    const ang = Math.atan2(ss.y - ms.y * (ss.z / Math.min(-1e-3, ms.z)), ss.x - ms.x * (ss.z / Math.min(-1e-3, ms.z)));
    if (m.userData.real && m.userData.frame) {
      // the real moon: its texture is in the disc's frame — turned so lunar north points up the sky (celestial north on screen)
      const q = toCam(m.userData.frame.up), th = Math.atan2(-q.x, q.y);
      m.rotateZ(isFinite(th) ? th : 0);
    } else m.rotateZ(isFinite(ang) ? ang : 0);
    m.scale.setScalar(2 * far * Math.tan(r) / m.userData.discFrac);
    // as bright as a full moon's disc looks at night (grey against a day sky), whatever the exposure
    const f = root.Atmosphere && root.Atmosphere.shader(site, false), CP = f && f.clouds;
    const VT = root.CloudVol ? root.CloudVol.veil(site, v) : null;                                  // behind a cloud: the volume, else the 2D layer
    const hide = VT != null ? 1 - VT : CP && root.Clouds ? root.Clouds.shade(CP, v[0], v[1], v[2], [0, 0, 0]) : 0;
    const b = Math.min(1, 0.25 + D.night) * 2.2 / Math.max(1e-3, exposure || 1) * (1 - hide);
    m.material.color.set(mo.color).multiplyScalar(b * (m.userData.real ? 1.6 : 1));          // (the real texture is stored ÷ 1.6: headroom)
    m.updateMatrixWorld();
  }

  // The key light now: the sun, or at night the moon when it outshines what is left of the sun.
  // { dir [x,y,z] world, color, intensity (daylight units), radius (rad, the disc's angular radius), moon }
  function keyLight(site) {
    const D = daylight(site);
    if (!D) return null;
    const sunOn = D.sunIntensity * Math.max(0, D.dir[1]), mo = D.moon;
    if (mo && D.night > 0 && mo.intensity * Math.max(0, mo.dir[1]) > sunOn) return { dir: mo.dir, color: mo.color, intensity: mo.intensity, radius: 0.26 * Math.PI / 180, moon: true };
    return { dir: D.dir, color: D.sunColor, intensity: D.sunIntensity, radius: sunSize(site) / 2 * Math.PI / 180, moon: false };
  }
  // A shadow map's filter radius (texels) for a disc of angular radius r: the penumbra it casts
  // ~3 m behind an occluder (architecture's usual distance), in texels of a map `span` m wide.
  const shadowRadius = (r, span, mapSize) => Math.max(1, Math.min(14, 3 * Math.tan(r) / (span / mapSize)));

  // THE SKY'S LOOK (owner 2026-11-26: "tune the look" — broken cumulus read flat white): the sky's light is right (sunlit cloud
  // ≈ 3 × its base, 2–6 × the clear sky, measured in HDR) but an exposure for the ground puts the clouds in the tone curve's shoulder,
  // where that contrast is lost. Like a photographer's graduated ND filter: the sky SEEN (the background, a camera ray that ends in the
  // sky) takes site.skyLook.ev stops (default −0.5, −3 … +1) — never the sky's light on the scene. lookK(site) → the factor
  const LOOK_EV = -0.5;
  const lookEv = (site) => { const L = site && site.skyLook; return L && L.ev != null && isFinite(+L.ev) ? Math.max(-3, Math.min(1, +L.ev)) : LOOK_EV; };
  const lookK = (site) => Math.pow(2, lookEv(site));
  root.Sky = { DAY_GAIN, LOOK_EV, lookEv, lookK, autoEv, keyLight, shadowRadius, DEF, params, makeShader, bake, texture, light, isPhysical, isAtmosphere, daylight, sunVector, sunSize, sunBrightness, sunDisc, placeSunDisc, moonDisc, placeMoonDisc };
})(typeof window !== 'undefined' ? window : globalThis);
