/* ─── render/grasscards.js — grass BILLBOARDS for the live view's far ring, generated from the grass settings. window.GrassCards
 *
 *   texture(THREE) → a 256 × 1024 canvas texture, 8 rows of 256 × 128: rows 0–3 (texture v 0–½) four SIDE views, each a strip of blades drawn the way
 *   render/grass.js shapes a tuft — 'grass.blades' blades a tuft, the same bend (0.15–0.5 of the height, growing with t²), the same
 *   taper (to 15 % at the tip), heights 0.7–1.2 — packed side by side across a card 3 heights wide. Near-white, alpha = the blade:
 *   the shader multiplies the tuft's colour (the terrain's green, dry, painted colour) and the root-to-tip ramp over it, exactly as on
 *   a real tuft, so a card and the blades in front of it are the same grass; rows 4–7 the same grass seen FROM ABOVE (tufts as stars of
 *   leaning blades, square cells — a card lies flat seen from above: render/grassfield.js). Rebuilt when the blade settings change (sig()).
 *   The far ring (level 2) draws ONE camera-facing card (2 triangles) per tuft place (render/grassfield.js card mode: gfB.w < 0)
 *   instead of a 3-blade tuft: fuller at a distance, fewer triangles. The path tracer keeps real blades (cards are a viewport trick).
 */
(function (root) {
  'use strict';
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  const W = 256, H = 128, V = 4, ROWS = 8;
  const TEX = new WeakMap();
  const sig = () => [Q('grass.blades', 5), Q('grass.cardBlades', 26)].join('/');
  function draw(cv) {
    const x = cv.getContext('2d'), R = root.TREES ? root.TREES.rng(4242) : Math.random;
    x.clearRect(0, 0, W, H * ROWS);
    const perTuft = Math.max(1, Math.round(Q('grass.blades', 5))), tufts = Math.max(4, Math.round(Q('grass.cardBlades', 26) / perTuft * 2));
    // from above (canvas rows 0–3: flipY puts them at texture rows 4–7): each tuft a star of blades leaning out of its centre, a cell
    // 3 heights square drawn into its 256 × 128 row (the card is stretched to square), denser than the side view (the cover from above)
    for (let v = 0; v < V; v++) {
      const top = v * H;
      for (let t = 0; t < tufts * 2.2; t++) {
        const cx = 6 + R() * (W - 12), cy = top + 4 + R() * (H - 8);
        for (let k = 0; k < perTuft; k++) {
          const a = R() * 6.283, len = (6 + 10 * R()) * (W / 256), w = 1.2 + 1.2 * R(), g = 0.72 + 0.28 * R(), c = Math.round(255 * g);
          const ex = cx + Math.cos(a) * len, ey = cy + Math.sin(a) * len * 0.5, nx = -Math.sin(a) * w, ny = Math.cos(a) * w * 0.5;
          x.fillStyle = 'rgb(' + c + ',' + c + ',' + Math.round(c * 0.97) + ')';
          x.beginPath(); x.moveTo(cx + nx, cy + ny); x.lineTo(ex, ey); x.lineTo(cx - nx, cy - ny); x.closePath(); x.fill();
        }
      }
    }
    for (let v = 0; v < V; v++) {
      const y0 = (V + v + 1) * H;                                     // a side row's bottom = the roots (texture v = 0 at the bottom: flipY)
      for (let t = 0; t < tufts; t++) {
        const cx = 8 + R() * (W - 16);
        for (let k = 0; k < perTuft; k++) {
          // one blade as in grass.js tuftGeo: height 0.7–1.2, bend 0.15–0.5 (∝ t²), width tapering to 15 %, a lean either way
          const h = (0.55 + 0.45 * R()) * (H - 6), bend = (0.15 + 0.35 * R()) * h * (R() < 0.5 ? -1 : 1), w = (2.1 + 1.8 * R()) * (W / 256), ox = cx + (R() - 0.5) * 10;   // (a little wider: they survive the mips)
          const g = 0.82 + 0.18 * R(), c = Math.round(255 * g);
          x.fillStyle = 'rgb(' + c + ',' + c + ',' + Math.round(c * 0.97) + ')';
          x.beginPath();
          const N = 6;
          for (let i = 0; i <= N; i++) { const s = i / N, px = ox + bend * s * s - w * (1 - 0.85 * s), py = y0 - s * h; if (i) x.lineTo(px, py); else x.moveTo(px, py); }
          for (let i = N; i >= 0; i--) { const s = i / N, px = ox + bend * s * s + w * (1 - 0.85 * s), py = y0 - s * h; x.lineTo(px, py); }
          x.closePath(); x.fill();
        }
      }
    }
  }

  // ── IMPOSTORS: the card rows BAKED from the real tufts (owner 2026-11-11: "zooming on a patch of grass shows a jump between grass
  //    types" — the cards were strokes drawn in white, the blades near them photographed strips: two kinds of grass). Once the blade
  //    atlas has loaded (render/grassfield.js blades), a small renderer of its own draws tufts shaped as render/grass.js tuftGeo makes
  //    them, textured with the atlas's colour ratio (² — display → linear, as the blade shader does) × the root-to-tip ramp
  //    (0.3 → 1, × 1, 1.02, 0.92), side views into rows 4–7 and views from above into rows 0–3. Stored at HALF (a ratio × ramp reaches ~1.3):
  //    the card shader (render/grass.js) then uses the texel × 2 instead of its own ramp and its rough tone (× 0.66 / 0.58).
  //    Row v draws blade slot SLOTS[v] (the card row is the tuft's slot mod 4 — a short lawn's slots 0 1 6 7). Until then, or with no
  //    WebGL: the drawn cards above. baked(THREE) = whether a texture holds impostors (the shader's switch, gfCardsBaked).
  const SLOTS = [0, 1, 6, 7];
  const BAKED = new WeakMap();
  function bake(THREE, T, img) {
    const doc = root.document; if (!doc || !THREE.WebGLRenderer || !img) return false;
    const cv = doc.createElement('canvas'); cv.width = W; cv.height = H * ROWS;
    let r = null;
    try {
      r = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
      r.setPixelRatio(1); r.setSize(W, H * ROWS, false); r.setClearColor(0x000000, 0); r.autoClear = false; r.clear();
      if ('outputColorSpace' in r) r.outputColorSpace = THREE.LinearSRGBColorSpace || 'srgb-linear';
      const atlas = new THREE.Texture(img); atlas.needsUpdate = true; atlas.flipY = true;
      if ('colorSpace' in atlas) atlas.colorSpace = THREE.NoColorSpace != null ? THREE.NoColorSpace : '';
      const mat = new THREE.ShaderMaterial({
        uniforms: { atlas: { value: atlas } }, side: THREE.DoubleSide, transparent: false,
        vertexShader: 'attribute vec3 bt; varying vec3 vbt; void main() { vbt = bt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // bt = (across 0…1, height t 0…1, slot): the blade's own texel of the atlas (render/grass.js: slots side by side, insets 0.04)
        fragmentShader: 'uniform sampler2D atlas; varying vec3 vbt; void main() { vec2 u = vec2((vbt.z + clamp(vbt.x, 0.04, 0.96)) / 8.0, clamp(vbt.y, 0.002, 0.998));'
          + ' vec3 ratio = texture2D(atlas, u).rgb * 2.0; float g = 0.3 + 0.7 * vbt.y;'
          + ' gl_FragColor = vec4(min(vec3(1.0), ratio * ratio * vec3(g, g * 1.02, g * 0.92) * 0.5), 1.0); }',
      });
      const R = root.TREES ? root.TREES.rng(4243) : Math.random;
      // (realism pass 2026-11-12: the cards were baked from tufts of the OLD wide blades — 0.1 × their height — so far grass was coarser than
      //  near grass: a jump on zooming. Now the blades of a lawn's real width (render/grass.js bladeK, ≈ 0.4 on a lawn: Quality
      //  'grass.cardBladeK') and as many more as the live tufts have — the same cover, finer)
      const BK = Math.max(0.05, Math.min(1, Q('grass.cardBladeK', 0.8))), base = Math.max(1, Math.round(Q('grass.blades', 5)));   // (0.8: the 7 mm blades, 2026-11-12)
      const perTuft = Math.max(1, Math.round(base * Q('grass.bladeShare', 0.45) * Math.min(Q('grass.bladeMore', 2.2), 1 / Math.sqrt(BK / 2)))), tufts = Math.max(4, Math.round(Q('grass.cardBlades', 26) / base * 2));
      // one tuft as render/grass.js tuftGeo makes a level-0 tuft (3 segments, the same bend, taper and spread), scaled to stay in the card
      const tuft = (pos, bt, slot, cx, cz, s) => {
        for (let k = 0; k < perTuft; k++) {
          const a = (k / perTuft) * Math.PI * 2 + R() * 0.8, ca = Math.cos(a), sa = Math.sin(a);
          const r0 = perTuft > 1 ? 0.12 * R() : 0, ox = Math.cos(a + 1.3) * r0, oz = Math.sin(a + 1.3) * r0;
          const h = (0.7 + 0.5 * R()) * s, bend = (0.15 + 0.35 * R()) * s, w = 0.05 * (0.8 + 0.4 * R()) * s * BK, segs = 3;
          const row = [];
          for (let q = 0; q <= segs; q++) {
            const t = q / segs, y = t * h, f = bend * t * t, ww = w * (1 - t * 0.85);
            const pts = q === segs ? [[0, 0.5]] : [[-ww, 0], [ww, 1]];
            row.push(pts.map(([u, side]) => [cx + ox + u * ca - f * sa, y, cz + oz + u * sa + f * ca, side, t]));
          }
          for (let q = 0; q < segs; q++) {
            const A = row[q], B = row[q + 1], tri = (p0, p1, p2) => { for (const v of [p0, p1, p2]) { pos.push(v[0], v[1], v[2]); bt.push(v[3], v[4], slot); } };
            if (q === segs - 1) tri(A[0], A[1], B[0]);
            else { tri(A[0], A[1], B[1]); tri(A[0], B[1], B[0]); }
          }
        }
      };
      const draw = (geo, cam, y0) => {
        const scene = new THREE.Scene(), mesh = new THREE.Mesh(geo, mat); scene.add(mesh);
        // the canvas's row y0 (from the top) is the texture row ROWS − 1 − y0 / H after the canvas texture's flip
        r.setViewport(0, H * ROWS - y0 - H, W, H); r.setScissor(0, H * ROWS - y0 - H, W, H); r.setScissorTest(true);
        r.render(scene, cam); geo.dispose();
      };
      const make = (fn) => { const pos = [], bt = []; fn(pos, bt); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('bt', new THREE.Float32BufferAttribute(bt, 3)); return g; };
      for (let v = 0; v < V; v++) {
        const slot = SLOTS[v];
        // SIDE (canvas rows V…2V−1 → texture rows 0…3): the card is 3 tuft heights wide, 1 high, the roots on its bottom edge
        const side = new THREE.OrthographicCamera(-1.5, 1.5, 1, 0, -10, 10); side.position.set(0, 0, 5); side.lookAt(0, 0, 0);
        draw(make((pos, bt) => { for (let t = 0; t < tufts; t++) tuft(pos, bt, slot, -1.35 + 2.7 * R(), (R() - 0.5) * 0.6, 0.82); }), side, (V + v) * H);
        // FROM ABOVE (canvas rows 0…V−1 → texture rows 4…7): a cell 3 heights square, denser (the cover seen from above)
        const top = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, -10, 10); top.position.set(0, 5, 0); top.up.set(0, 0, -1); top.lookAt(0, 0, 0);
        draw(make((pos, bt) => { for (let t = 0; t < Math.round(tufts * 2.2); t++) tuft(pos, bt, slot, (R() - 0.5) * 2.8, (R() - 0.5) * 2.8, 0.82); }), top, v * H);
      }
      r.setScissorTest(false);
      const out = T.cv.getContext('2d'); out.clearRect(0, 0, W, H * ROWS); out.drawImage(cv, 0, 0);
      atlas.dispose(); mat.dispose();
      return true;
    } catch (e) { return false; }
    finally { if (r) { r.dispose(); if (r.forceContextLoss) r.forceContextLoss(); } }
  }
  // the bake, as soon as the blade atlas is there (render/grassfield.js blades: its texture's image)
  function bakeWhenReady(THREE, T) {
    const B = root.GrassField && root.GrassField.blades ? root.GrassField.blades(THREE) : null;
    const img = B && B.col.value && B.col.value.image;
    if (!img || !(img.naturalWidth || img.width) || img.width === 1) { setTimeout(() => { if (TEX.get(THREE) === T) bakeWhenReady(THREE, T); }, 400); return; }
    if (Q('grass.cardBake', true) === false || !bake(THREE, T, img)) return;
    T.tex.needsUpdate = true; BAKED.set(THREE, true); if (T.flag) T.flag.value = 1;
    if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); if (root.Scene) root.Scene.requestRender();
  }
  // the shader's switch: 1 once the texture holds impostors
  const FLAGS = new WeakMap();
  function bakedFlag(THREE) { let f = FLAGS.get(THREE); if (!f) { f = { value: BAKED.get(THREE) ? 1 : 0 }; FLAGS.set(THREE, f); } return f; }
  function texture(THREE) {
    let T = TEX.get(THREE);
    if (T && T.sig === sig()) return T.uni;
    const doc = root.document; if (!doc || !THREE.CanvasTexture) return (T && T.uni) || { value: null };
    const cv = (T && T.cv) || doc.createElement('canvas'); cv.width = W; cv.height = H * ROWS; draw(cv);
    const tx = new THREE.CanvasTexture(cv);
    if ('colorSpace' in tx) tx.colorSpace = THREE.NoColorSpace != null ? THREE.NoColorSpace : '';
    tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping; tx.anisotropy = 1; tx.needsUpdate = true;
    if (T && T.tex) T.tex.dispose();
    const uni = (T && T.uni) || { value: null }; uni.value = tx;
    const flag = bakedFlag(THREE); flag.value = 0; BAKED.delete(THREE);
    const rec = { sig: sig(), cv, tex: tx, uni, flag };
    TEX.set(THREE, rec);
    bakeWhenReady(THREE, rec);
    return uni;
  }
  // the card: one quad 3 tuft-heights wide (x −1.5…1.5, y 0…1), facing +z; 'pw' packed like a blade (render/grass.js PK_HEAD):
  // w = (k × 3 + side) × 8 + angle, k 0 / 6 = root / top, side 0 / 1 = left / right; angle 0 → the normal (0, 0.93, 0.35): up, a little
  // towards the viewer (the card turns to face the camera)
  const GEO = new WeakMap();
  function geometry(THREE) {
    if (GEO.has(THREE)) return GEO.get(THREE);
    const P = [[-1.5, 0, 0, 0], [1.5, 0, 1, 0], [-1.5, 1, 0, 6], [1.5, 1, 1, 6]], pos = [], pw = [];
    for (const [x, y, side, k] of P) { pos.push(x, y, 0); pw.push(x, y, 0, (k * 3 + side) * 8); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('pw', new THREE.Float32BufferAttribute(pw, 4));
    g.setIndex([0, 1, 3, 0, 3, 2]);
    GEO.set(THREE, g); return g;
  }
  root.GrassCards = { texture, geometry, sig, W, H, V, bakedFlag, baked: (THREE) => !!BAKED.get(THREE) };
})(typeof window !== 'undefined' ? window : globalThis);
