/* ─── render/impatlasworker.js — encodes one baked impostor shape's atlases to DXT5 off the page (render/treeimpostor.js asks, render/impatlas.js encodes). */
/* global ImpAtlas */
if (typeof importScripts === 'function' && typeof ImpAtlas === 'undefined') importScripts('impatlas.js' + (self.location.search || ''));   // the same build stamp as the worker
self.onmessage = (e) => {
  const d = e.data;
  try {
    const out = ImpAtlas.encodeAtlas(d.alb, d.nrm, d.S), tr = [];
    for (const l of out.alb.concat(out.nrm)) tr.push(l.data.buffer);
    self.postMessage({ id: d.id, alb: out.alb, nrm: out.nrm, bytes: out.bytes }, tr);
  } catch (err) { self.postMessage({ id: d.id, error: String(err && err.message || err) }); }
};
