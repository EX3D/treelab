/* ─── render/grassao.js — a FAKE ambient occlusion for the live view's grass: darker under and around what stands on a lawn. window.GrassAO
 *
 *   A rasterizer cannot see that the grass under a car, by a wall or round a planter gets less sky; the tracer can (it needs none of
 *   this). Per lawn, on its paint grid (4 field texels a texel: 200 mm), every object standing on it or over it is drawn as its
 *   footprint — weighted by how high its underside is (a car's body 1, a roof at 2.5 m ~0) — then blurred twice (a soft contact shadow
 *   that reaches ~0.6 m past the edge), and the grass shader multiplies a tuft's colour by it (render/grassfield.js, gfAO).
 *     map(model, lw, pnx, pny, x0, y0, cell) → Uint8Array (255 = open sky, darker = occluded): pure, tested
 *     footprints(model, top) → [{ pts, w }] — solids (MODEL.solids) and imported models (their asset footprint, placed and turned)
 *     schedule()   the model changed (View3D.rebuild): the maps again after a short pause, never mid-drag (the shadows' rule)
 *   Quality 'grass.ao' (default 0.7: how dark the darkest grass gets = 1 − 0.7·…), 0 = off.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';

  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  const SKIP = new Set(['lawn', 'water', 'zone', 'dfill', 'dline', 'dbox', 'text', 'dimension', 'hatch']);
  const REACH = 2500;                                       // mm: an underside this high above the grass no longer darkens it

  // what stands on or over a lawn whose top is at `top` (mm): plan outlines with a weight 0…1 (shared outlines: never edit them)
  const FPC = new WeakMap();
  function footprints(model, top) {
    const out = [], byId = new Map((model.elements || []).map((e) => [e.id, e]));
    const weight = (z0, z1) => (z1 <= top + 50 || z0 >= top + REACH ? 0 : Math.max(0, Math.min(1, 1 - (Math.max(0, z0 - top) / REACH))));
    if (root.MODEL && root.MODEL.solids) {
      const lodP = !!(root.TreeLOD && root.TreeLOD.on() && root.TreeLOD.plantsOf && root.TREES);
      let sols = []; try { sols = root.MODEL.solidsShared ? root.MODEL.solidsShared(model, lodP ? { plants: false } : null) : root.MODEL.solids(model, lodP ? { plants: false } : null); } catch (e) { sols = []; }
      // (2026-11-24) the plants by their CROWNS — a 36-sector outline from the light shape (level 2), at the crown's height — not their full solids
      // (its outlines kept per plant — its scatter point, or the tree — while its place, size and shape are the same: a road edit moves
      //  every wood's plants onto the new ground (new plant objects, new heights) and the outlines were made again, ~0.5 s, 2026-12-06)
      // (the light shape once per SPEC a pass — a wood's plants of one species + variant share theirs: the shape's key, a string of ~16
      //  values, was ~60 ms a pass over a valley's plants, 2026-12-06)
      const SHP = new Map(), shapeOf = (sp) => { if (!sp || typeof sp !== 'object') return root.TREES.shape(sp, 2); let v = SHP.get(sp); if (v === undefined) SHP.set(sp, (v = root.TREES.shape(sp, 2))); return v; };
      if (lodP) { try { for (const p of root.TreeLOD.plantsOf(model, {})) { const sh = shapeOf(p.spec), k = p.s || 1, z = p.z || 0;
        if (!sh || !sh.crown) continue;
        const ok = p.q || p.spec; let c = ok && typeof ok === 'object' ? FPC.get(ok) : null;
        if (!c || c.sh !== sh || c.x !== p.x || c.y !== p.y || c.k !== k) {
          const tr = (sh.trunk || 0) * k;
          c = { sh, x: p.x, y: p.y, k, crown: sh.crown.map((r, i) => ({ x: p.x + Math.cos(i * Math.PI / 18) * r * k, y: p.y + Math.sin(i * Math.PI / 18) * r * k })),
            trunk: tr > 5 ? Array.from({ length: 12 }, (_, i) => ({ x: p.x + Math.cos(i * Math.PI / 6) * tr, y: p.y + Math.sin(i * Math.PI / 6) * tr })) : null };
          if (ok && typeof ok === 'object') FPC.set(ok, c);
        }
        const w = weight(z + (sh.H || 0) * k * 0.45, z + (sh.H || 0) * k); if (w > 0) out.push({ pts: c.crown, w });
        if (c.trunk) out.push({ pts: c.trunk, w: weight(z, z + (sh.H || 0) * k) });   // (its trunk at the foot)
      } } catch (e) { /* (no crowns) */ } }
      for (const s of sols) {
        const e = byId.get(s.ownerId || s.id);
        if (SKIP.has(s.type) || (e && SKIP.has(e.type)) || !s.poly || s.poly.length < 3) continue;
        const w = weight(s.z0, s.z1); if (w > 0) out.push({ pts: s.poly, w });
      }
    }
    const A = root.Assets, stories = new Map((model.stories || []).map((s) => [s.id, s]));
    for (const e of model.elements || []) {
      if (!root.PLACE || !root.PLACE.model(e) || !A) continue;
      const a = A.assetOf(e.assetId); if (!a || !a.footprint || a.footprint.length < 3 || !a.bbox) continue;
      const st = stories.get(e.storyId), k = e.scale || 1, kx = k * (e.sx || 1), ky = k * (e.sy || 1), kz = k * (e.sz || 1);
      let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity;
      for (const p of a.footprint) { fx0 = Math.min(fx0, p.x); fx1 = Math.max(fx1, p.x); fy0 = Math.min(fy0, p.y); fy1 = Math.max(fy1, p.y); }
      const cx = (fx0 + fx1) / 2, cy = (fy0 + fy1) / 2, th = (e.angle || 0) * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
      const Cx = e.x + cx * kx, Cy = e.y + cy * ky;                       // as MatLib.placeImport stands it: turned about its footprint's centre
      const pts = a.footprint.map((p) => { const dx = (p.x - cx) * kx, dy = (p.y - cy) * ky; return { x: Cx + dx * c - dy * sn, y: Cy + dx * sn + dy * c }; });
      const z0 = ((st && st.elevation) || 0) + (e.z || 0) + a.bbox.min.y * kz, z1 = z0 + (a.bbox.max.y - a.bbox.min.y) * kz;
      const w = weight(z0, z1); if (w > 0) out.push({ pts, w });
    }
    return out;
  }

  // even-odd fill of one row (texel centres inside), max with w
  function fillRow(P, y, x0, cell, nx, row, F, w) {
    const xs = [];
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > y) !== (b.y > y)) xs.push((b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x); }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)), i1 = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / cell - 0.5));
      for (let i = i0; i <= i1; i++) { const o = row * nx + i; if (F[o] < w) F[o] = w; }
    }
  }
  // a box blur of radius r (texels) along x then y, in place
  function blur(F, nx, ny, r) {
    const tmp = new Float32Array(Math.max(nx, ny)), n = 2 * r + 1;
    for (let j = 0; j < ny; j++) {
      let s = 0; for (let i = -r; i <= r; i++) s += F[j * nx + Math.min(nx - 1, Math.max(0, i))];
      for (let i = 0; i < nx; i++) { tmp[i] = s / n; s += F[j * nx + Math.min(nx - 1, i + r + 1)] - F[j * nx + Math.max(0, i - r)]; }
      F.set(tmp.subarray(0, nx), j * nx);
    }
    for (let i = 0; i < nx; i++) {
      let s = 0; for (let j = -r; j <= r; j++) s += F[Math.min(ny - 1, Math.max(0, j)) * nx + i];
      for (let j = 0; j < ny; j++) { tmp[j] = s / n; s += F[Math.min(ny - 1, j + r + 1) * nx + i] - F[Math.max(0, j - r) * nx + i]; }
      for (let j = 0; j < ny; j++) F[j * nx + i] = tmp[j];
    }
  }
  // one lawn's map: nx × ny texels of `cell` mm from (x0, y0) — 255 open, darker under things
  function map(model, top, nx, ny, x0, y0, cell, strength, fps) {
    const out = new Uint8Array(nx * ny).fill(255);
    const k = strength == null ? Q('grass.ao', 0.7) : strength; if (!(k > 0)) return out;
    const F = new Float32Array(nx * ny), x1 = x0 + nx * cell, y1 = y0 + ny * cell;
    let any = false;
    for (const f of fps || footprints(model, top)) {
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (const p of f.pts) { bx0 = Math.min(bx0, p.x); bx1 = Math.max(bx1, p.x); by0 = Math.min(by0, p.y); by1 = Math.max(by1, p.y); }
      if (bx1 < x0 || bx0 > x1 || by1 < y0 || by0 > y1) continue;
      const j0 = Math.max(0, Math.floor((by0 - y0) / cell)), j1 = Math.min(ny - 1, Math.ceil((by1 - y0) / cell));
      for (let j = j0; j <= j1; j++) fillRow(f.pts, y0 + (j + 0.5) * cell, x0, cell, nx, j, F, f.w);
      any = true;
    }
    if (!any) return out;
    const r = Math.max(1, Math.round(350 / cell));                      // twice ≈ a soft edge ~0.6 m wide (at 200 mm texels: 2)
    blur(F, nx, ny, r); blur(F, nx, ny, r);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(255 * (1 - k * Math.min(1, F[i] * 1.15)));
    return out;
  }

  // ── live: after the model settles ───────────────────────────────────────────────────────────────────────────────
  let timer = 0;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      if ((root.Gizmo3D && root.Gizmo3D.dragging) || (root.View3D && root.View3D.swapping)) { schedule(); return; }        // mid-drag: after the release (the shadows' rule) · an edit's swaps: after them (the plants on the new ground, a wood a frame)
      if (root.GrassField && root.GrassField.refreshAO) root.GrassField.refreshAO();
    }, 250);
  }
  root.GrassAO = { map, footprints, schedule, _blur: blur };
})(typeof window !== 'undefined' ? window : globalThis);
