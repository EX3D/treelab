/* ─── dev/pt-lab/synth.js — the lab's stress scene: a Farnsworth-like glass pavilion on a DENSE lawn. window.PTSynth
 *
 *   materials() — the OpenPBR layers, each without | with (coat, fuzz, anisotropy, bevel), for the tracer compare.
 *   meadow({ tufts, trees, seed, grassShadows }) → { desc (PTScene's neutral scene), textures (ImageBitmaps),
 *   env { w, h, data }, light, view } — metres, y up, the same frame as the app's 3D views (x east, −z north).
 *   Grass = a few TUFT SHAPES (16 curved blades, dark root → light tip, vertex colours) placed as hundreds of
 *   thousands of instances, a random turn / size / tint each; trees = trunk + boughs + alpha-cut leaf cards
 *   (a canvas leaf atlas), four shapes; the pavilion = one unit box instanced as slabs, columns, panes.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // a growing mesh
  function Mesh(name) { return { name, P: [], N: [], UV: [], C: [], I: [], S: [] }; }
  function finish(m) {
    return { name: m.name, pos: new Float32Array(m.P), nrm: new Float32Array(m.N), uv: new Float32Array(m.UV), col: m.C.length ? new Float32Array(m.C) : null, index: new Uint32Array(m.I), slot: new Uint16Array(m.S) };
  }
  function vert(m, p, n, uv, c) { m.P.push(p[0], p[1], p[2]); m.N.push(n[0], n[1], n[2]); m.UV.push(uv[0], uv[1]); if (c) m.C.push(c[0], c[1], c[2], 1); return m.P.length / 3 - 1; }
  function tri(m, a, b, c, slot) { m.I.push(a, b, c); m.S.push(slot || 0); }
  const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  function unitBox() {
    const m = Mesh('box');
    const F = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
    for (const [n, u, v] of F) {
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => vert(m, [n[0] * 0.5 + u[0] * a * 0.5 + v[0] * b * 0.5, n[1] * 0.5 + u[1] * a * 0.5 + v[1] * b * 0.5, n[2] * 0.5 + u[2] * a * 0.5 + v[2] * b * 0.5], n, [(a + 1) / 2, (b + 1) / 2]));
      tri(m, q[0], q[1], q[2]); tri(m, q[0], q[2], q[3]);
    }
    return finish(m);
  }
  // a tuft: 16 curved blades, 4 segments + a tip each (9 verts, 7 triangles a blade)
  function tuft(rnd, name) {
    const m = Mesh(name);
    for (let b = 0; b < 16; b++) {
      const a = rnd() * Math.PI * 2, r = rnd() * 0.09, x0 = Math.cos(a) * r, z0 = Math.sin(a) * r;
      const h = 0.12 + rnd() * 0.26, w = 0.006 + rnd() * 0.005, lean = (0.25 + rnd() * 0.5) * h, la = a + (rnd() - 0.5) * 1.2;
      const dx = Math.cos(la), dz = Math.sin(la), side = [-dz, 0, dx];
      const ids = [];
      for (let s = 0; s <= 4; s++) {
        const t = s / 4, y = h * (1 - (1 - t) * (1 - t) * 0.15) * t, off = lean * t * t, ww = s === 4 ? 0 : w * (1 - t * 0.8);
        const cx = x0 + dx * off, cz = z0 + dz * off;
        // the blade's face normal: across the blade and its bend
        const tang = nrm([dx * 2 * lean * t, h, dz * 2 * lean * t]), n = nrm(cross(side, tang));
        const g = 0.35 + 0.65 * t, col = [0.18 * g + 0.04, 0.36 * g + 0.05, 0.08 * g + 0.02];
        if (s === 4) ids.push(vert(m, [cx, y, cz], n, [0.5, 1], col));
        else { ids.push(vert(m, [cx - side[0] * ww, y, cz - side[2] * ww], n, [0, t], col), vert(m, [cx + side[0] * ww, y, cz + side[2] * ww], n, [1, t], col)); }
      }
      for (let s = 0; s < 3; s++) { const i = s * 2; tri(m, ids[i], ids[i + 1], ids[i + 3]); tri(m, ids[i], ids[i + 3], ids[i + 2]); }
      tri(m, ids[6], ids[7], ids[8]);
    }
    return finish(m);
  }
  // a tree: tapered trunk + a few boughs (slot 0 bark) and leaf cards round them (slot 1 leaves)
  function tree(rnd, name, H) {
    const m = Mesh(name);
    const tube = (a, b, r0, r1, seg) => {
      const d = nrm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), u = nrm(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(d, u);
      const ring = (p, r, t) => { const ids = []; for (let k = 0; k <= seg; k++) { const an = k / seg * Math.PI * 2, n = [u[0] * Math.cos(an) + v[0] * Math.sin(an), u[1] * Math.cos(an) + v[1] * Math.sin(an), u[2] * Math.cos(an) + v[2] * Math.sin(an)]; ids.push(vert(m, [p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, [k / seg, t])); } return ids; };
      const A = ring(a, r0, 0), B = ring(b, r1, 1);
      for (let k = 0; k < seg; k++) { tri(m, A[k], A[k + 1], B[k + 1], 0); tri(m, A[k], B[k + 1], B[k], 0); }
    };
    const top = [0, H * 0.55, 0];
    tube([0, 0, 0], top, H * 0.018, H * 0.011, 12);
    const boughs = [];
    for (let i = 0; i < 9; i++) {
      const y = H * (0.3 + rnd() * 0.35), a = rnd() * Math.PI * 2, L = H * (0.18 + rnd() * 0.16);
      const end = [Math.cos(a) * L, y + L * (0.3 + rnd() * 0.4), Math.sin(a) * L];
      tube([0, y, 0], end, H * 0.008, H * 0.003, 6); boughs.push(end);
    }
    boughs.push([0, H * 0.82, 0]);
    // leaf cards in clusters round the bough ends
    const cr = H * 0.17;
    for (const c of boughs) for (let k = 0; k < 520; k++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, rr = Math.cbrt(rnd()) * cr, s = Math.sqrt(1 - u * u);
      const p = [c[0] + Math.cos(th) * s * rr, c[1] + u * rr * 0.75, c[2] + Math.sin(th) * s * rr];
      const n = nrm([rnd() - 0.5, rnd() * 0.8 + 0.2, rnd() - 0.5]), t = nrm(cross(n, [rnd() - 0.5, 0.1, rnd() - 0.5])), b = cross(n, t), w = 0.16 + rnd() * 0.1;
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => vert(m, [p[0] + (t[0] * x + b[0] * y) * w, p[1] + (t[1] * x + b[1] * y) * w, p[2] + (t[2] * x + b[2] * y) * w], n, [(x + 1) / 2, (y + 1) / 2]));
      tri(m, q[0], q[1], q[2], 1); tri(m, q[0], q[2], q[3], 1);
    }
    return finish(m);
  }
  // the leaf atlas: a cluster of leaves on transparent ground (grey-green: the material colour tints it)
  async function leafAtlas(rnd) {
    const S = 256, c = new OffscreenCanvas(S, S), g = c.getContext('2d');
    g.clearRect(0, 0, S, S);
    for (let i = 0; i < 9; i++) {
      const x = 40 + rnd() * 176, y = 40 + rnd() * 176, a = rnd() * Math.PI * 2, L = 50 + rnd() * 40;
      g.save(); g.translate(x, y); g.rotate(a);
      const l = 150 + rnd() * 80 | 0; g.fillStyle = 'rgb(' + l + ',' + l + ',' + l + ')';
      g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(0, -L * 0.32, L / 2, 0); g.quadraticCurveTo(0, L * 0.32, -L / 2, 0); g.fill();
      g.strokeStyle = 'rgba(90,90,90,0.6)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
      g.restore();
    }
    return createImageBitmap(c, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }
  // a clear-day sky, equirect (three.js convention, row 0 = straight down), linear radiance, no sun disc
  function sky(sunDir) {
    const w = 512, h = 256, d = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      const el = (y + 0.5) / h * Math.PI - Math.PI / 2, sy = Math.sin(el), cy = Math.cos(el);
      for (let x = 0; x < w; x++) {
        const az = ((x + 0.5) / w - 0.5) * Math.PI * 2, dir = [Math.cos(az) * cy, sy, Math.sin(az) * cy];
        let c;
        if (sy >= 0) {
          const t = Math.pow(1 - sy, 3), mu = dir[0] * sunDir[0] + dir[1] * sunDir[1] + dir[2] * sunDir[2];
          const halo = 0.6 * Math.pow(Math.max(0, mu), 24) + 0.08 * Math.pow(Math.max(0, mu), 3);
          c = [0.12 + 0.55 * t + halo, 0.22 + 0.55 * t + halo * 0.9, 0.55 + 0.4 * t + halo * 0.7];
        } else { const k = 0.25 + 0.1 * Math.max(0, 1 + sy * 4); c = [0.30 * k, 0.30 * k, 0.26 * k]; }
        const o = (y * w + x) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 1;
      }
    }
    return { w, h, data: d };
  }
  // object → world, 3 × 4 row-major: turn about y, scale, move
  function xf(out, k, t, ry, s) {
    const c = Math.cos(ry), n = Math.sin(ry);
    out.set([c * s[0], 0, n * s[2], t[0], 0, s[1], 0, t[1], -n * s[0], 0, c * s[2], t[2]], k * 12);
  }

  async function meadow(o) {
    o = o || {};
    const rnd = mulberry(o.seed || 7), tufts = Math.max(0, o.tufts == null ? 300000 : o.tufts), trees = o.trees == null ? 16 : o.trees;
    const meshes = [unitBox()];
    const T0 = meshes.length; for (let i = 0; i < 8; i++) meshes.push(tuft(rnd, 'tuft' + i));
    const R0 = meshes.length; for (let i = 0; i < 4; i++) meshes.push(tree(rnd, 'tree' + i, 11 + i * 2));
    const materials = [
      { name: 'turf', color: [0.10, 0.14, 0.05], roughness: 1 },
      { name: 'grass', color: [1, 1, 1], roughness: 0.85, vertexColors: true, translucency: 0.25, castShadow: !!o.grassShadows },
      { name: 'steel', color: [0.78, 0.78, 0.76], roughness: 0.35 },
      { name: 'travertine', color: [0.62, 0.58, 0.5], roughness: 0.6 },
      { name: 'glass', color: [0.92, 0.96, 0.94], glass: 1, ior: 1.5, roughness: 0 },
      { name: 'primavera', color: [0.42, 0.28, 0.16], roughness: 0.45 },
      { name: 'bark', color: [0.22, 0.18, 0.15], roughness: 0.9 },
      { name: 'leaves', color: [0.30, 0.48, 0.14], map: 0, alphaTest: 0.5, translucency: 0.45, roughness: 0.5 },
      { name: 'silk', color: [0.86, 0.84, 0.78], translucency: 0.55, roughness: 0.9 },
    ];
    // material tables: box slot 0 → each box material; tufts → grass; trees → bark, leaves
    const matTable = [0, 1, 2, 3, 4, 5, 6, 7, 8, /* tree */ 6, 7];
    const boxM = (id) => id, TREE_M = 9;
    const parts = [];   // [mesh, t, ry, s, matOff, tint]
    const box = (cx, cy, cz, sx, sy, sz, m) => parts.push([0, [cx, cy, cz], 0, [sx, sy, sz], boxM(m), 0xffffffff]);
    // the pavilion (x 0…23.5, floor at 1.6 m, roof 5.0 m), centred near x 11, z 2.5 — like the showcase's
    const X0 = -0.75, Z0 = -2.5, L = 23.5, Wd = 8.8, FL = 1.6, RF = 5.0;
    box(X0 + L / 2, FL - 0.15, Z0, L, 0.3, Wd, 3);           // floor slab
    box(X0 + L / 2, RF + 0.15, Z0, L, 0.3, Wd, 2);           // roof slab (white)
    box(X0 + 3 + 8.6 / 2, 0.5, Z0 + 6.4, 8.6, 0.25, 4.0, 3); // terrace
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) box(X0 + 1.5 + i * 6.7, 2.7, Z0 + s * (Wd / 2 + 0.1), 0.2, 5.4, 0.2, 2);
    for (const s of [-1, 1]) box(X0 + L / 2, 1.85, Z0 + s * Wd / 2, L - 0.4, 3.3 - 0.0, 0.02, 4);   // glass long sides
    for (const s of [0, 1]) box(X0 + 0.2 + s * (L - 0.4), 3.3, Z0, 0.02, 3.3, Wd - 0.2, 4);             // glass ends
    box(X0 + 12, 3.3, Z0, 7.5, 3.1, 3.6, 5);                  // the core
    box(X0 + 4, 3.1, Z0 + Wd / 2 - 0.4, 6, 2.8, 0.02, 8);      // a silk curtain
    // trees round the house
    for (let i = 0; i < trees; i++) {
      const a = rnd() * Math.PI * 2, r = 22 + rnd() * 40;
      const p = [X0 + 11 + Math.cos(a) * r, 0, Z0 + Math.sin(a) * r * 0.8 - 12];
      parts.push([R0 + (i % 4), p, rnd() * 6.28, [1, 1, 1].map(() => 0.85 + rnd() * 0.3), TREE_M, 0xffffffff]);
    }
    // the LAWN: tufts on a 120 × 120 m field, denser near the camera's side
    const n0 = parts.length, N = n0 + tufts;
    const I = { mesh: new Uint32Array(N), xf: new Float32Array(N * 12), mats: new Uint32Array(N), tint: new Uint32Array(N) };
    parts.forEach((q, k) => { I.mesh[k] = q[0]; xf(I.xf, k, q[1], q[2], q[3]); I.mats[k] = q[4]; I.tint[k] = q[5]; });
    for (let k = n0; k < N; k++) {
      let x, z;
      do { x = -50 + rnd() * 120; z = -55 + rnd() * 110; } while (x > X0 - 0.3 && x < X0 + L + 0.3 && z > Z0 - Wd / 2 - 0.3 && z < Z0 + Wd / 2 + 0.3 && rnd() < 0.85);
      const s = 0.7 + rnd() * 0.7, h = 0.75 + rnd() * 0.6;
      I.mesh[k] = T0 + (k % 8); xf(I.xf, k, [x, 0, z], rnd() * 6.28, [s, s * h, s]); I.mats[k] = 1;
      const v = 0.82 + rnd() * 0.3, y = rnd() * 0.25;
      I.tint[k] = (Math.min(255, v * (1 + y) * 230) | (Math.min(255, v * 235) << 8) | (Math.min(255, v * (1 - y) * 200) << 16) | (255 << 24)) >>> 0;
    }
    const sunDir = (() => { const el = 38 * Math.PI / 180, az = 205 * Math.PI / 180; return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]; })();
    return {
      desc: { meshes, instances: I, matTable: new Uint32Array(matTable), materials },
      textures: [await leafAtlas(rnd)],
      env: sky(sunDir),
      light: { sunDir, sunColor: [9.0, 8.4, 7.4], sunRadius: 0.0047, envK: 1, lights: [], ground: { on: true, y: 0, mat: 0 } },
      view: { pos: [34, 1.65, 26], target: [11, 2.3, -2.5], up: [0, 1, 0], fov: 38 },
    };
  }

  // a uv sphere (u round the equator: the tangent of anisotropic highlights runs along it)
  function sphere(n) {
    const m = Mesh('sphere'), cols = n * 2;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= cols; i++) {
      const th = j / n * Math.PI, ph = i / cols * Math.PI * 2, p = [Math.sin(th) * Math.cos(ph), Math.cos(th), -Math.sin(th) * Math.sin(ph)];
      vert(m, p.map((x) => x * 0.5), p, [i / cols, 1 - j / n]);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i, b = a + cols + 1; tri(m, a, b, b + 1); tri(m, a, b + 1, a + 1); }
    return finish(m);
  }
  // the OpenPBR layers side by side, each WITHOUT | WITH: coat · fuzz (velvet) · anisotropy (brushed metal) · bevel (box edges)
  async function materials() {
    const rnd = mulberry(3), meshes = [unitBox(), sphere(48)];
    const red = [0.55, 0.06, 0.04], navy = [0.04, 0.06, 0.2], steel = [0.9, 0.88, 0.85], chalk = [0.75, 0.74, 0.7];
    const mats = [
      { name: 'floor', color: [0.35, 0.35, 0.34], roughness: 0.9 },
      { name: 'plastic', color: red, roughness: 0.6 }, { name: 'plastic + coat', color: red, roughness: 0.6, coat: 1, coatRoughness: 0.04 },
      { name: 'cloth', color: navy, roughness: 1 }, { name: 'velvet (fuzz)', color: navy, roughness: 1, sheen: 1, sheenColor: [0.8, 0.85, 1], sheenRoughness: 0.3 },
      { name: 'steel', color: steel, metalness: 1, roughness: 0.4 }, { name: 'brushed steel', color: steel, metalness: 1, roughness: 0.4, anisotropy: 0.9 },
      { name: 'box', color: chalk, roughness: 0.5 }, { name: 'box + bevel 100 mm', color: chalk, roughness: 0.5, bevel: 100 },
    ];
    const N = 9, I = { mesh: new Uint32Array(N), xf: new Float32Array(N * 12), mats: new Uint32Array(N), tint: new Uint32Array(N).fill(0xffffffff) };
    xf(I.xf, 0, [0, -0.05, -1], 0, [14, 0.1, 8]); I.mesh[0] = 0; I.mats[0] = 0;
    for (let k = 1; k < N; k++) {
      const box = k >= 7, x = -3.15 + (k - 1) * 0.9;
      I.mesh[k] = box ? 0 : 1; I.mats[k] = k;
      xf(I.xf, k, [x, box ? 0.35 : 0.42, 0], box ? 0.6 : 0, box ? [0.7, 0.7, 0.7] : [0.84, 0.84, 0.84]);
    }
    const sunDir = (() => { const el = 35 * Math.PI / 180, az = 150 * Math.PI / 180; return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]; })();
    return {
      desc: { meshes, instances: I, matTable: Uint32Array.from(mats.map((m, i) => i)), materials: mats },
      textures: [await leafAtlas(rnd)], env: sky(sunDir),
      light: { sunDir, sunColor: [7.5, 7, 6.2], sunRadius: 0.0047, envK: 1, lights: [], ground: { on: false, y: -0.1, mat: 0 } },
      view: { pos: [0, 0.95, 5.3], target: [0, 0.38, 0], up: [0, 1, 0], fov: 46 }, meta: { exposure: 1 },
    };
  }

  root.PTSynth = { meadow, materials, sky };
})(typeof window !== 'undefined' ? window : globalThis);
