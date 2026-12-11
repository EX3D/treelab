/* ─── dev/pt-lab/labscene.js — any GLB as a benchmark scene, any HDRI as its light. window.PTLabScene
 *
 *   glb(files, opts) → { desc, textures, env, light, view, meta } (the shape PTSynth / PTFile give the compare harness):
 *     our own reader (js/render/gltf.js) → a three.js group (y up, metres) → the app's scene builder (PTFromApp.builder,
 *     the same conversion a final render uses) → a camera framing it from the front-right, the ground under it, a sun + sky.
 *   hdri(fileOrUrl, { rotation deg, intensity }) → env { w, h, data } (Radiance .hdr, HDRI.decode); light(sc, hdri, opts)
 *     puts it on a scene (the sun off unless opts.sun).
 *   find() → { glb: [names], hdr: [names] } — the files in dev/pt-lab/scenes/ (gitignored) read from the dev server's
 *     directory listing, so a file dropped in that folder shows up in the lists.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';
  const DIR = 'dev/pt-lab/scenes/';

  async function find() {
    try {
      const html = await (await fetch(DIR, { cache: 'no-store' })).text();
      const names = [...html.matchAll(/href="([^"?#]+)"/g)].map((m) => decodeURIComponent(m[1]));
      return { glb: names.filter((n) => /\.glb$/i.test(n)), hdr: names.filter((n) => /\.hdr$/i.test(n)) };
    } catch (e) { return { glb: [], hdr: [] }; }
  }
  const asFile = async (f) => {
    if (typeof f !== 'string') return f;
    const r = await fetch(f); if (!r.ok) throw new Error('Could not load ' + f);
    return new File([await r.blob()], f.split('/').pop());
  };

  // the lab's sky without an HDRI: PTSynth's gradient + sun halo
  const sunFrom = (el, az) => { el *= Math.PI / 180; az *= Math.PI / 180; return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]; };

  async function glb(files, opts) {
    opts = opts || {};
    const t0 = performance.now(), list = await Promise.all([].concat(files).map(asFile));
    const P = await root.PTFromApp.bundle(), THREE = P.THREE;
    const desc = await root.GLTF.parse(list);
    const group = root.GLTF.build(THREE, desc, 'lab:' + list.map((f) => f.name + f.size).join('|'));
    // units: a model hundreds of metres across was exported in mm or cm
    let box = new THREE.Box3().setFromObject(group), size = box.getSize(new THREE.Vector3()), span = Math.max(size.x, size.y, size.z);
    const k = opts.unit === 'm' ? 1 : span > 500 ? 0.001 : span > 30 && opts.cm !== false ? 0.01 : 1;
    if (k !== 1) { group.scale.setScalar(k); group.updateMatrixWorld(true); box = new THREE.Box3().setFromObject(group); size = box.getSize(new THREE.Vector3()); span = Math.max(size.x, size.y, size.z); }
    // the file's pictures decode after build(): wait for them, or the scene is traced without a single texture
    for (let i = 0; i < 600 && root.GLTF.pending(THREE); i++) await new Promise((ok) => setTimeout(ok, 50));
    const B = root.PTFromApp.builder(THREE, { texMax: opts.texMax || 2048 });
    B.addObject(group);
    const r = B.result();
    // the tracer takes ImageBitmaps (as PTSynth gives them); the builder hands { name, canvas, alpha }
    r.textures = await Promise.all(r.textures.map((t) => (t && t.canvas ? createImageBitmap(t.canvas, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) : t)));
    const c = box.getCenter(new THREE.Vector3()), fov = 40, dist = (span * 0.62) / Math.tan(fov * Math.PI / 360);
    const dir = sunFrom(18, 35);                                              // the camera: front-right, a little above
    const sunDir = sunFrom(40, 215);
    return {
      desc: r.desc, textures: r.textures,
      env: root.PTSynth.sky(sunDir),
      light: { sunDir, sunColor: [6.5, 6.1, 5.4], sunRadius: 0.0047, envK: 1, lights: [], ground: { on: opts.ground !== false, y: box.min.y - 0.001, color: [0.55, 0.55, 0.53] } },
      view: { pos: [c.x + dir[0] * dist, c.y + dir[1] * dist, c.z + dir[2] * dist], target: [c.x, c.y, c.z], up: [0, 1, 0], fov },
      meta: { exposure: 1, name: list[0].name, tris: r.tris, unit: k === 1 ? 'm' : k === 0.01 ? 'cm' : 'mm', size: [size.x, size.y, size.z].map((v) => +v.toFixed(2)), ms: Math.round(performance.now() - t0) },
    };
  }

  const hdrCache = new Map();
  async function hdri(src, opts) {
    opts = opts || {};
    const key = typeof src === 'string' ? src : src.name + ':' + src.size;
    if (!hdrCache.has(key)) hdrCache.set(key, (async () => root.HDRI.decode(await (await asFile(src)).arrayBuffer()))());
    const img = await hdrCache.get(key), { w, h } = img;
    // rotation turns the panorama about the vertical, intensity scales it (the same loop as HDRI.texture)
    const shift = Math.round((((opts.rotation || 0) % 360 + 360) % 360) / 360 * w), k = opts.intensity == null ? 1 : +opts.intensity;
    const data = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = (y * w + ((x + shift) % w)) * 4, o = (y * w + x) * 4;
      data[o] = img.data[s] * k; data[o + 1] = img.data[s + 1] * k; data[o + 2] = img.data[s + 2] * k; data[o + 3] = 1;
    }
    return { w, h, data };
  }
  // an HDRI on a scene: its light instead of the sky (the sun off unless asked — the panorama has its own)
  async function light(sc, src, opts) {
    opts = opts || {};
    sc.env = await hdri(src, opts);
    sc.light = Object.assign({}, sc.light, { envK: 1 });
    if (!opts.sun) sc.light.sunColor = [0, 0, 0];
    sc.meta = Object.assign({}, sc.meta, { hdri: typeof src === 'string' ? src.split('/').pop() : src.name });
    return sc;
  }

  root.PTLabScene = { find, glb, hdri, light, DIR };
})(typeof window !== 'undefined' ? window : globalThis);
