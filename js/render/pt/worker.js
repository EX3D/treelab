/* ─── render/pt/worker.js — the EX3D tracer's BVH build worker (BLAS of one mesh, or the TLAS over instance boxes). */
/* global PTBVH */
importScripts('bvh.js' + (self.location.search || ''));              // the same build stamp as the worker
self.onmessage = (e) => {
  const d = e.data;
  try {
    const boxes = d.kind === 'tri' ? PTBVH.triangleBoxes(d.pos, d.index) : { min: d.min, max: d.max };
    const r = (d.method === 'lbvh' ? PTBVH.buildLBVH : PTBVH.build)(boxes, { maxLeaf: d.maxLeaf || 4 });
    self.postMessage({ id: d.id, nodes: r.nodes, order: r.order, count: r.count }, [r.nodes.buffer, r.order.buffer]);
  } catch (err) { self.postMessage({ id: d.id, error: String(err && err.message || err) }); }
};
