/* ─── render/filefind.js — finding the files a model refers to (textures, .bin) among what was given. window.FileFind
 *
 *   A .gltf / .glb / .fbx names its textures by path ("C:\maps\Car_Paint.TGA", "textures/wheel%20rim.png"); people hand us a
 *   pile of files or a whole folder. match(files, uri) finds the one meant:
 *     1. the same relative path (folder picks / drops keep webkitRelativePath)   2. the same name, any case, any folder
 *     3. the same name with another IMAGE extension (an exporter wrote .tga, the folder has the .png)   — readable ones first
 *   TGA (3D programs love it, browsers cannot show it) is turned into PNG here: readable(blob, name).
 *   The import dialog keeps every file given this session in a POOL, so the next model from the same folder finds its maps.
 *   Browser side: filesOfDrop(dataTransfer) walks dropped folders; pick({ folder }) opens the file / folder chooser.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';

  const IMG = /\.(png|jpe?g|webp|gif|bmp|avif|tga|tif|tiff|dds|ktx2?|exr|hdr|psd)$/i;
  const WEB = /\.(png|jpe?g|webp|gif|bmp|avif|tga)$/i;          // what we can show (TGA through toPng)
  const norm = (s) => { let t = String(s || ''); try { t = decodeURIComponent(t); } catch (e) { /* a bare % */ } return t.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase(); };
  const base = (s) => norm(s).split('/').pop();
  const stem = (s) => base(s).replace(/\.[^.]+$/, '');
  const pathOf = (f) => norm(f.webkitRelativePath || f.relPath || f.name);

  // The file meant by uri among files (null: none). Ties go to the deepest matching path, then a readable format.
  function match(files, uri) {
    if (!uri || /^data:/.test(uri)) return null;
    const u = norm(uri), b = base(uri), s = stem(uri), img = IMG.test(b);
    let best = null, score = 0;
    for (const f of files || []) {
      const p = pathOf(f), fb = base(f.name);
      let k = 0;
      if (fb === b) {
        k = 10;
        // how much of the referenced path matches the file's own (textures/a/x.png vs textures/b/x.png)
        const us = u.split('/'), ps = p.split('/');
        for (let i = 2; i <= Math.min(us.length, ps.length) && us[us.length - i] === ps[ps.length - i]; i++) k++;
        if (!WEB.test(fb) && img) k -= 5;                       // the .tif named, a .png of it is better
      } else if (img && IMG.test(fb) && stem(f.name) === s) k = WEB.test(fb) ? 8 : 1;
      if (k > score) { score = k; best = f; }
    }
    return best;
  }

  // ── TGA → PNG (uncompressed / RLE; true colour, grey, colour-mapped 8-bit) ──
  function decodeTga(buf) {
    const d = new Uint8Array(buf);
    if (d.length < 18) return null;
    const idLen = d[0], cmType = d[1], type = d[2], cmLen = d[5] | (d[6] << 8), cmBits = d[7];
    const w = d[12] | (d[13] << 8), h = d[14] | (d[15] << 8), bpp = d[16], desc = d[17];
    if (!w || !h || [1, 2, 3, 9, 10, 11].indexOf(type) < 0) return null;
    let p = 18 + idLen;
    const cmB = Math.ceil(cmBits / 8), map = cmType ? d.subarray(p, p + cmLen * cmB) : null;
    if (cmType) p += cmLen * cmB;
    const B = bpp >> 3, n = w * h, px = new Uint8Array(n * B), rle = type > 8;
    if (!rle) px.set(d.subarray(p, p + n * B));
    else for (let i = 0; i < n && p < d.length;) {
      const c = d[p++], cnt = (c & 127) + 1;
      if (c & 128) { for (let j = 0; j < cnt && i < n; j++, i++) for (let k = 0; k < B; k++) px[i * B + k] = d[p + k]; p += B; }
      else for (let j = 0; j < cnt && i < n; j++, i++) for (let k = 0; k < B; k++) px[i * B + k] = d[p++];
    }
    const out = new Uint8ClampedArray(n * 4), top = !!(desc & 32), alpha = (desc & 15) > 0 || bpp === 32;
    for (let i = 0; i < n; i++) {
      const x = i % w, y = (i / w) | 0, o = ((top ? y : h - 1 - y) * w + x) * 4;
      let r, g, b, a = 255;
      if (type === 3 || type === 11) { r = g = b = px[i * B]; if (B === 2) a = px[i * B + 1]; }
      else if (type === 1 || type === 9) { const e = px[i] * cmB; b = map[e]; g = map[e + 1]; r = map[e + 2]; if (cmB === 4) a = map[e + 3]; }
      else if (B === 2) { const v = px[i * 2] | (px[i * 2 + 1] << 8); r = ((v >> 10) & 31) * 255 / 31; g = ((v >> 5) & 31) * 255 / 31; b = (v & 31) * 255 / 31; }
      else { b = px[i * B]; g = px[i * B + 1]; r = px[i * B + 2]; if (B === 4 && alpha) a = px[i * B + 3]; }
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a;
    }
    return { w, h, data: out };
  }
  // A blob the browser can show: TGA becomes PNG (needs a canvas); anything else as it is.
  async function readable(blob, name) {
    if (!/\.tga$/i.test(name || blob.name || '') || typeof document === 'undefined' || !document.createElement('canvas').getContext) return blob;
    try {
      const img = decodeTga(await blob.arrayBuffer());
      if (!img) return blob;
      const c = document.createElement('canvas'); c.width = img.w; c.height = img.h;
      c.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
      return await new Promise((res) => c.toBlob((b) => res(b || blob), 'image/png'));
    } catch (e) { return blob; }
  }

  // ── the browser: dropped folders, the choosers ─────────────────────────────
  // Every file of a drop, folders walked (each File gets relPath = its path inside the drop).
  async function filesOfDrop(dt) {
    const items = [].slice.call((dt && dt.items) || []), entries = items.map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    if (!entries.length) return [].slice.call((dt && dt.files) || []);
    const out = [];
    const walk = (en, path) => new Promise((res) => {
      if (en.isFile) en.file((f) => { try { f.relPath = path + f.name; } catch (e) { /* read-only */ } out.push(f); res(); }, () => res());
      else if (en.isDirectory) {
        const rd = en.createReader(), all = [];
        const more = () => rd.readEntries(async (list) => {
          if (list.length) { all.push(...list); more(); return; }
          for (const c of all) await walk(c, path + en.name + '/');
          res();
        }, () => res());
        more();
      } else res();
    });
    for (const en of entries) await walk(en, '');
    return out;
  }
  // The chooser: files (several) or a whole folder. Resolves [] when cancelled.
  function pick(o) {
    return new Promise((res) => {
      const i = document.createElement('input');
      i.type = 'file'; i.multiple = true; i.hidden = true;
      if (o && o.folder) i.webkitdirectory = true; else if (o && o.accept) i.accept = o.accept;
      i.addEventListener('change', () => { res([].slice.call(i.files || [])); i.remove(); });
      i.addEventListener('cancel', () => { res([]); i.remove(); });
      document.body.appendChild(i); i.click();
    });
  }

  // The files given this session (the import dialog's pool): name → File; newer wins.
  const pool = new Map();
  const remember = (files) => { for (const f of files || []) pool.set(pathOf(f), f); };
  const pooled = () => [...pool.values()];

  root.FileFind = { match, readable, decodeTga, filesOfDrop, pick, remember, pooled, isImage: (n) => IMG.test(n || ''), base };
})(typeof window !== 'undefined' ? window : globalThis);
