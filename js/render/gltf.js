/* ─── gltf.js — read GLB / glTF models without a loader library. window.GLTF
 *
 *   parse(files) → a neutral description, independent of any three.js build:
 *     { meshes: [{ position, normal, uv, uv1, color, index, matrix, material, name }],
 *       materials, images, samples, bbox, footprint, triangles, info }
 *   Some readers (DXF) add `lines: [{ node, color, positions, matrix }]` — line segments in the
 *   same space; they follow the meshes through fixed() / edited() and build() draws them.
 *   fixed(desc, fix) → the same model in other units / up axis / sitting on the floor
 *   build(THREE, desc, key) → a THREE.Group (y-up metres, as glTF is), cached per build.
 *
 *   Supported
 *     .glb, or .gltf with its .bin and image files picked together (or data: URIs)
 *     node hierarchies (matrix or TRS), triangle primitives, 8/16/32-bit and
 *     quantized attributes (KHR_mesh_quantization), vertex colours, 2 UV sets
 *     compression: EXT_meshopt_compression and KHR_draco_mesh_compression, with
 *       decoders loaded only when a file needs them (vendor/decoders/)
 *     PBR metallic-roughness + KHR_materials_transmission / ior / volume /
 *       clearcoat / sheen / specular / iridescence / anisotropy / emissive_strength / unlit,
 *       KHR_texture_transform, samplers (repeat / clamp / mirror), EXT_texture_webp
 *   Not supported (reported in info.warnings): KTX2 / Basis textures, skins,
 *   morph targets, animation, punctual lights, sparse accessors.
 *
 *   The footprint is the convex hull of the model seen from above, in mm on
 *   the plan (x east, y north = −z of glTF), used for the plan symbol.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';
  // a node's IFC identity (its extras, written by render/ifc.js for a linked model): { ifcGuid, ifcClass } or null
  const ifcOf = (x) => (x && x.ifcGuid ? { ifcGuid: String(x.ifcGuid), ifcClass: String(x.ifcClass || '') } : null);

  const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535, 5125: 4294967295 };
  const SUPPORTED_REQUIRED = /^(KHR_mesh_quantization|KHR_texture_transform|KHR_materials_\w+|EXT_meshopt_compression|KHR_meshopt_compression|KHR_draco_mesh_compression|EXT_texture_webp)$/;

  function readFile(f) {
    if (f.arrayBuffer) return f.arrayBuffer();
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsArrayBuffer(f); });
  }
  function dataUriBytes(uri) {
    const b64 = uri.slice(uri.indexOf(',') + 1);
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function loadScript(src, globalName) {
    if (root[globalName]) return Promise.resolve(root[globalName]);
    return new Promise((ok, bad) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => (root[globalName] ? ok(root[globalName]) : bad(new Error(src + ' did not load')));
      s.onerror = () => bad(new Error('Could not load ' + src));
      document.head.appendChild(s);
    });
  }
  let meshopt = null, draco = null;
  async function meshoptDecoder() {
    if (!meshopt) meshopt = loadScript('vendor/decoders/meshopt_decoder.js', 'MeshoptDecoder').then(async (M) => { await M.ready; return M; });
    return meshopt;
  }
  async function dracoModule() {
    if (!draco) draco = loadScript('vendor/decoders/draco_decoder_gltf.js', 'DracoDecoderModule')
      .then((factory) => new Promise((ok) => { factory({ onModuleLoaded: (m) => ok(m) }); }));
    return draco;
  }

  // ── matrices (column-major, like glTF and three.js) ───────────────────────
  const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
    }
    return o;
  }
  function trs(t, q, s) {
    t = t || [0, 0, 0]; q = q || [0, 0, 0, 1]; s = s || [1, 1, 1];
    const [x, y, z, w] = q;
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    return [
      (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
      2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
      2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1,
    ];
  }
  const apply = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

  function hull(pts) {
    const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    if (p.length < 3) return p;
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower = [], upper = [];
    for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
    upper.pop(); lower.pop();
    return lower.concat(upper);
  }

  // ── parse ─────────────────────────────────────────────────────────────────
  async function parse(files) {
    files = [].concat(files);
    const main = files.find((f) => /\.(glb|gltf)$/i.test(f.name)) || files[0];
    // the files it refers to: by path, name, any case, another image extension (render/filefind.js)
    const rest = files.filter((f) => f !== main), FF = root.FileFind;
    const find = (uri) => FF ? FF.match(rest, uri) : rest.find((f) => f.name.split('/').pop() === decodeURIComponent(uri).split('/').pop()) || null;
    const missing = [], usedFiles = new Set([main]);
    const buf = await readFile(main);
    let json, bin = null;
    const dv = new DataView(buf);
    if (dv.byteLength >= 12 && dv.getUint32(0, true) === 0x46546C67) {            // 'glTF'
      let off = 12;
      while (off + 8 <= dv.byteLength) {
        const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
        const chunk = buf.slice(off + 8, off + 8 + len);
        if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(chunk));
        else if (type === 0x004E4942) bin = chunk;
        off += 8 + len;
      }
    } else {
      json = JSON.parse(new TextDecoder().decode(buf));
    }
    if (!json) throw new Error(buf.byteLength ? 'Not a glTF file.' : 'The file is empty.');
    const warnings = [];
    const unsupported = (json.extensionsRequired || []).filter((e) => !SUPPORTED_REQUIRED.test(e));
    if (unsupported.length) throw new Error('This model needs ' + unsupported.join(', ') + ', which the importer cannot read. Export it again without it.');
    const used = json.extensionsUsed || [];

    const buffers = await Promise.all((json.buffers || []).map(async (b) => {
      if (b.uri == null) return bin;
      if (/^data:/.test(b.uri)) return dataUriBytes(b.uri);
      const f = find(b.uri);
      if (!f) {
        // A meshopt fallback buffer may legitimately be absent.
        if (b.extensions && (b.extensions.EXT_meshopt_compression || b.extensions.KHR_meshopt_compression)) return null;
        missing.push({ uri: b.uri, kind: 'buffer' });
        return null;
      }
      usedFiles.add(f);
      return readFile(f);
    }));
    // no geometry without its .bin: say every file that is missing (the dialog finds them: err.missing)
    if (missing.length) {
      for (const im of json.images || []) if (im.uri && !/^data:/.test(im.uri) && !find(im.uri)) missing.push({ uri: im.uri, kind: 'image' });
      const bufs = missing.filter((m) => m.kind === 'buffer'), err = new Error('Missing file' + (bufs.length > 1 ? 's' : '') + ' ' + bufs.map((m) => '"' + m.uri + '"').join(', ') + ' - add the folder it is in, or use a .glb.');
      err.missing = missing; throw err;
    }

    // Meshopt-compressed buffer views, decoded up front.
    const decoded = new Map();
    const mo = (json.bufferViews || []).map((v, i) => [i, v.extensions && (v.extensions.EXT_meshopt_compression || v.extensions.KHR_meshopt_compression)]).filter((x) => x[1]);
    if (mo.length) {
      const M = await meshoptDecoder();
      for (const [i, e] of mo) {
        const src = new Uint8Array(buffers[e.buffer], e.byteOffset || 0, e.byteLength);
        const out = new Uint8Array(e.count * e.byteStride);
        M.decodeGltfBuffer(out, e.count, e.byteStride, src, e.mode, e.filter);
        decoded.set(i, out);
      }
    }
    const viewBytes = (i) => {
      if (decoded.has(i)) return decoded.get(i);
      const v = json.bufferViews[i];
      if (!buffers[v.buffer]) throw new Error('Buffer ' + v.buffer + ' is missing.');
      return new Uint8Array(buffers[v.buffer], v.byteOffset || 0, v.byteLength);
    };

    // Vertex data always comes out as Float32 (quantized ints dequantized); indices keep integers.
    function accessor(i, isIndex) {
      const a = json.accessors[i];
      if (a.sparse) warnings.push('sparse accessors are ignored');
      const n = COMPONENTS[a.type], Arr = ARRAYS[a.componentType];
      const Out = isIndex ? (a.componentType === 5125 ? Uint32Array : a.componentType === 5123 ? Uint16Array : Uint32Array) : Float32Array;
      if (a.bufferView == null) return new Out(a.count * n);
      const v = json.bufferViews[a.bufferView];
      const bytes = viewBytes(a.bufferView);
      const size = Arr.BYTES_PER_ELEMENT * n, stride = (decoded.has(a.bufferView) ? (json.bufferViews[a.bufferView].extensions.EXT_meshopt_compression || json.bufferViews[a.bufferView].extensions.KHR_meshopt_compression).byteStride : v.byteStride) || size;
      const start = bytes.byteOffset + (a.byteOffset || 0);
      // Fast path: tightly packed, aligned, no conversion needed.
      if (stride === size && start % Arr.BYTES_PER_ELEMENT === 0 && (Arr === Out || (!isIndex && Arr === Float32Array))) {
        return new Out(bytes.buffer.slice(start, start + a.count * size));
      }
      const out = new Out(a.count * n);
      const ddv = new DataView(bytes.buffer, start);
      const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
      const norm = a.normalized && a.componentType !== 5126 ? 1 / NORM[a.componentType] : 0;
      for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
        let val = ddv[get](k * stride + c * Arr.BYTES_PER_ELEMENT, true);
        if (norm) val = Math.max(val * norm, -1);
        out[k * n + c] = val;
      }
      return out;
    }

    async function dracoPrimitive(prim) {
      const ext = prim.extensions.KHR_draco_mesh_compression;
      const D = await dracoModule();
      const bytes = viewBytes(ext.bufferView);
      const decoder = new D.Decoder(), mesh = new D.Mesh();
      const status = decoder.DecodeArrayToMesh(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), bytes.byteLength, mesh);
      try {
        if (!status.ok() || mesh.ptr === 0) throw new Error('Draco: ' + status.error_msg());
        const out = {};
        const nIdx = mesh.num_faces() * 3, pi = D._malloc(nIdx * 4);
        decoder.GetTrianglesUInt32Array(mesh, nIdx * 4, pi);
        out.index = new Uint32Array(D.HEAPF32.buffer, pi, nIdx).slice();
        D._free(pi);
        for (const [name, id] of Object.entries(ext.attributes)) {
          const attr = decoder.GetAttributeByUniqueId(mesh, id);
          const nv = mesh.num_points() * attr.num_components(), p = D._malloc(nv * 4);
          decoder.GetAttributeDataArrayForAllPoints(mesh, attr, D.DT_FLOAT32, nv * 4, p);
          out[name] = { array: new Float32Array(D.HEAPF32.buffer, p, nv).slice(), size: attr.num_components() };
          D._free(p);
        }
        return out;
      } finally { D.destroy(mesh); D.destroy(decoder); }
    }

    // Images as blobs (embedded buffer views, data URIs or sibling files).
    const images = await Promise.all((json.images || []).map(async (im) => {
      if (im.bufferView != null) return new Blob([viewBytes(im.bufferView)], { type: im.mimeType || 'image/png' });
      if (im.uri && /^data:/.test(im.uri)) return new Blob([dataUriBytes(im.uri)], { type: im.uri.slice(5, im.uri.indexOf(';')) });
      const f = im.uri && find(im.uri);
      if (!f) { if (im.uri) missing.push({ uri: im.uri, kind: 'image' }); return null; }
      usedFiles.add(f);
      return FF ? FF.readable(f, f.name) : f;          // TGA → PNG
    }));
    // A texture reference → { image, texCoord, transform, wrapS, wrapT } (image null when unreadable).
    let ktx = 0;
    function texInfo(t) {
      if (!t || !json.textures || !json.textures[t.index]) return null;
      const tex = json.textures[t.index], ex = tex.extensions || {};
      let source = ex.EXT_texture_webp ? ex.EXT_texture_webp.source : tex.source;
      if (source == null && ex.KHR_texture_basisu) { ktx++; return null; }
      if (source == null || !images[source]) return null;
      const s = tex.sampler != null && json.samplers ? json.samplers[tex.sampler] || {} : {};
      const tr = t.extensions && t.extensions.KHR_texture_transform;
      return { image: source, texCoord: (tr && tr.texCoord != null ? tr.texCoord : t.texCoord) || 0, scale: t.scale, strength: t.strength,
        transform: tr ? { offset: tr.offset || [0, 0], scale: tr.scale || [1, 1], rotation: tr.rotation || 0 } : null,
        wrapS: s.wrapS || 10497, wrapT: s.wrapT || 10497 };
    }

    const materials = (json.materials || []).map((m) => {
      const p = m.pbrMetallicRoughness || {}, ex = m.extensions || {};
      const d = {
        name: m.name || '', color: p.baseColorFactor || [1, 1, 1, 1],
        metalness: p.metallicFactor == null ? 1 : p.metallicFactor, roughness: p.roughnessFactor == null ? 1 : p.roughnessFactor,
        map: texInfo(p.baseColorTexture), mrMap: texInfo(p.metallicRoughnessTexture),
        normalMap: texInfo(m.normalTexture), aoMap: texInfo(m.occlusionTexture), emissiveMap: texInfo(m.emissiveTexture),
        emissive: m.emissiveFactor || [0, 0, 0], alphaMode: m.alphaMode || 'OPAQUE', alphaCutoff: m.alphaCutoff == null ? 0.5 : m.alphaCutoff,
        doubleSided: !!m.doubleSided,
      };
      if (ex.KHR_materials_unlit) d.unlit = true;
      if (ex.KHR_materials_emissive_strength) d.emissiveStrength = ex.KHR_materials_emissive_strength.emissiveStrength;
      if (ex.KHR_materials_transmission) { d.transmission = ex.KHR_materials_transmission.transmissionFactor || 0; d.transmissionMap = texInfo(ex.KHR_materials_transmission.transmissionTexture); }
      if (ex.KHR_materials_ior) d.ior = ex.KHR_materials_ior.ior == null ? 1.5 : ex.KHR_materials_ior.ior;
      if (ex.KHR_materials_volume) { const v = ex.KHR_materials_volume; d.thickness = v.thicknessFactor || 0; d.attenuationDistance = v.attenuationDistance; d.attenuationColor = v.attenuationColor; }
      if (ex.KHR_materials_clearcoat) { const c = ex.KHR_materials_clearcoat; d.clearcoat = c.clearcoatFactor || 0; d.clearcoatRoughness = c.clearcoatRoughnessFactor || 0; d.clearcoatMap = texInfo(c.clearcoatTexture); d.clearcoatNormalMap = texInfo(c.clearcoatNormalTexture); }
      if (ex.KHR_materials_sheen) { const s = ex.KHR_materials_sheen; d.sheenColor = s.sheenColorFactor || [0, 0, 0]; d.sheenRoughness = s.sheenRoughnessFactor || 0; d.sheenColorMap = texInfo(s.sheenColorTexture); }
      if (ex.KHR_materials_iridescence) { const r = ex.KHR_materials_iridescence; d.iridescence = r.iridescenceFactor || 0; d.iridescenceIor = r.iridescenceIor || 1.3; d.iridescenceRange = [r.iridescenceThicknessMinimum == null ? 100 : r.iridescenceThicknessMinimum, r.iridescenceThicknessMaximum == null ? 400 : r.iridescenceThicknessMaximum]; }
      if (ex.KHR_materials_anisotropy) { const r = ex.KHR_materials_anisotropy; d.anisotropy = r.anisotropyStrength || 0; d.anisotropyRotation = r.anisotropyRotation || 0; }
      if (ex.KHR_materials_specular) { const s = ex.KHR_materials_specular; d.specularIntensity = s.specularFactor == null ? 1 : s.specularFactor; d.specularColor = s.specularColorFactor || [1, 1, 1]; }
      return d;
    });
    if (missing.length) warnings.push(missing.length + ' texture file(s) missing - they show plain until found');
    if (ktx) warnings.push(ktx + ' KTX2 / Basis texture(s) skipped — re-export with PNG, JPEG or WebP textures');

    const meshes = [];
    const samples = [];                                      // world points (m) for bbox and footprint
    const skipped = { skins: 0, morph: 0, lines: 0 };
    const nodes = (json.nodes || []).map(() => null);     // the node tree, for the model editor
    async function visit(ni, parent, up) {
      const node = json.nodes[ni];
      if (nodes[ni]) return;                                 // a node reached twice (not a tree): once only
      nodes[ni] = { name: node.name || '', parent: up, children: (node.children || []).slice(), meshes: 0, triangles: 0 };
      const local = node.matrix ? node.matrix.slice() : trs(node.translation, node.rotation, node.scale);
      const world = mul(parent, local);
      if (node.skin != null) skipped.skins++;
      if (node.mesh != null) {
        const gm = json.meshes[node.mesh];
        for (const prim of gm.primitives || []) {
          if (prim.mode != null && prim.mode !== 4) { skipped.lines++; continue; }       // triangles only
          if (prim.targets && prim.targets.length) skipped.morph++;
          let position, normal = null, uv = null, uv1 = null, color = null, colorSize = 3, index = null;
          if (prim.extensions && prim.extensions.KHR_draco_mesh_compression) {
            const d = await dracoPrimitive(prim);
            position = d.POSITION && d.POSITION.array; normal = d.NORMAL ? d.NORMAL.array : null;
            uv = d.TEXCOORD_0 ? d.TEXCOORD_0.array : null; uv1 = d.TEXCOORD_1 ? d.TEXCOORD_1.array : null;
            if (d.COLOR_0) { color = d.COLOR_0.array; colorSize = d.COLOR_0.size; }
            index = d.index;
          } else {
            if (prim.attributes.POSITION == null) continue;
            position = accessor(prim.attributes.POSITION);
            if (prim.attributes.NORMAL != null) normal = accessor(prim.attributes.NORMAL);
            if (prim.attributes.TEXCOORD_0 != null) uv = accessor(prim.attributes.TEXCOORD_0);
            if (prim.attributes.TEXCOORD_1 != null) uv1 = accessor(prim.attributes.TEXCOORD_1);
            if (prim.attributes.COLOR_0 != null) { color = accessor(prim.attributes.COLOR_0); colorSize = COMPONENTS[json.accessors[prim.attributes.COLOR_0].type]; }
            if (prim.indices != null) index = accessor(prim.indices, true);
          }
          if (!position) continue;
          meshes.push({ position, normal, uv, uv1, color, colorSize, index, matrix: world, material: prim.material == null ? -1 : prim.material, name: gm.name || node.name || '', node: ni, ifc: ifcOf(node.extras) || ifcOf(gm.extras) });
          nodes[ni].meshes++; nodes[ni].triangles += (index ? index.length : position.length / 3) / 3;
          const count = position.length / 3, step = Math.max(1, Math.floor(count / 3000));
          for (let k = 0; k < count; k += step) samples.push(...apply(world, position[k * 3], position[k * 3 + 1], position[k * 3 + 2]));
        }
      }
      for (const c of node.children || []) await visit(c, world, ni);
    }
    const scene = json.scenes ? json.scenes[json.scene || 0] : { nodes: (json.nodes || []).map((_, i) => i) };
    for (const ni of scene.nodes || []) await visit(ni, ident(), -1);
    if (!meshes.length) throw new Error('No triangle meshes in this file.');
    if (skipped.skins) warnings.push('skinned meshes are imported in their rest pose');
    if (skipped.morph) warnings.push('morph targets are ignored');
    if (skipped.lines) warnings.push(skipped.lines + ' line / point primitive(s) skipped');
    if ((json.animations || []).length) warnings.push('animations are ignored');
    if (used.includes('KHR_lights_punctual')) warnings.push('lights inside the file are ignored — add EX3D lights instead');

    const desc = {
      meshes, materials, images, nodes, roots: (scene.nodes || []).slice(), samples: new Float32Array(samples),
      triangles: meshes.reduce((n, m) => n + (m.index ? m.index.length : m.position.length / 3) / 3, 0),
      info: {
        generator: (json.asset && json.asset.generator) || '', meshes: meshes.length, materials: materials.length,
        textures: (json.textures || []).length, images: images.filter(Boolean).length,
        imageBytes: images.reduce((n, b) => n + (b && b.size || 0), 0),
        extensions: used, compressed: used.filter((e) => /draco|meshopt/i.test(e)), warnings,
        missing, used: [...usedFiles],             // files it names but nobody gave · the files it did use
      },
    };
    return Object.assign(desc, measure(desc.samples, ident()));
  }

  // ── units, up axis, floor ────────────────────────────────────────────────
  const UNITS = { m: 1, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048 };
  function fixMatrix(fix, samples) {
    fix = fix || {};
    const k = (fix.unit && UNITS[fix.unit] ? UNITS[fix.unit] : 1) * (fix.scale || 1);
    // Z-up exporters: rotate −90° about X so +Z becomes +Y.
    let M = fix.upZ ? [k, 0, 0, 0, 0, 0, -k, 0, 0, k, 0, 0, 0, 0, 0, 1] : [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
    if (fix.flip) M = mul(M, [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]);      // upside down: 180° about x first
    if (fix.ground !== false && samples && samples.length) {
      let minY = Infinity;
      for (let i = 0; i < samples.length; i += 3) { const y = apply(M, samples[i], samples[i + 1], samples[i + 2])[1]; if (y < minY) minY = y; }
      if (isFinite(minY)) M = mul([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -minY, 0, 1], M);
    }
    return M;
  }
  function measure(samples, M) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], plan = [];
    for (let i = 0; i < samples.length; i += 3) {
      const q = apply(M, samples[i], samples[i + 1], samples[i + 2]);
      for (let c = 0; c < 3; c++) { if (q[c] < min[c]) min[c] = q[c]; if (q[c] > max[c]) max[c] = q[c]; }
      plan.push({ x: q[0] * 1000, y: -q[2] * 1000 });
    }
    return {
      bbox: { min: { x: min[0] * 1000, y: min[1] * 1000, z: min[2] * 1000 }, max: { x: max[0] * 1000, y: max[1] * 1000, z: max[2] * 1000 } },
      footprint: hull(plan).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
    };
  }
  // The same parsed model with a fix applied: matrices, bbox and footprint follow.
  function fixed(desc, fix) {
    const M = fixMatrix(fix, desc.samples);
    const meshes = desc.meshes.map((m) => Object.assign({}, m, { matrix: mul(M, m.matrix) }));
    const lines = desc.lines ? desc.lines.map((l) => Object.assign({}, l, { matrix: mul(M, l.matrix || ident()) })) : null;
    const out = Object.assign({}, desc, { meshes, fix: Object.assign({}, fix) }, measure(desc.samples, M));
    if (lines) out.lines = lines;
    if (desc.annos) out.annos = desc.annos.map((a) => Object.assign({}, a, { matrix: mul(M, a.matrix || ident()) }));
    if (desc.splat) out.splat = Object.assign({}, desc.splat, { matrix: mul(M, desc.splat.matrix || ident()) });   // Gaussian splats (splat.js)
    return out;
  }
  // A guess at the units a model was really exported in, from its size in "metres".
  function guessUnit(desc) {
    const b = desc.bbox, size = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 1000;
    if (size > 500) return { unit: 'mm', why: 'it is ' + Math.round(size) + ' m across — probably millimetres' };
    if (size > 30) return { unit: 'cm', why: 'it is ' + Math.round(size) + ' m across — probably centimetres' };
    if (size > 0 && size < 0.05) return { unit: 'm', scale: 1, why: 'it is only ' + Math.round(size * 1000) + ' mm across — check the units' };
    return { unit: 'm', why: '' };
  }
  /* Model editor edits, applied after the fix:
   *   edits = { nodes: { [node]: { hide, del, m: 4×4 (column-major, fixed space in metres, y-up), mat } },
   *             mats: { [file material]: project material id } }
   *   (m is applied on top of the node's branch; an older { move: [x, y, z] mm } is a translation)
   * A node's edit covers its whole branch. Hidden / removed meshes are left out; each mesh gets
   * matId (the project material replacing its own, or null).
   * bbox / footprint are NOT remeasured: the model keeps its pivot on the plan and in 3D. */
  function nodeMatrix(e) {
    if (!e) return null;
    let m = e.m && e.m.length === 16 ? e.m : null;
    if (e.move) { const t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (+e.move[0] || 0) / 1000, (+e.move[2] || 0) / 1000, -(+e.move[1] || 0) / 1000, 1]; m = m ? mul(t, m) : t; }
    return m;
  }
  // The edits of a node and all its ancestors, as one matrix (null: none). self = false leaves the node's own out.
  function chainOf(desc, edits, ni, self) {
    const E = (edits && edits.nodes) || {};
    let acc = null;
    for (let n = self === false && desc.nodes[ni] ? desc.nodes[ni].parent : ni; n != null && n >= 0 && desc.nodes[n]; n = desc.nodes[n].parent) {
      const m = nodeMatrix(E[n]);
      if (m) acc = acc ? mul(m, acc) : m;
    }
    return acc;
  }
  function edited(desc, edits) {
    if (!edits || !desc.nodes) return desc;
    const E = edits.nodes || {}, mats = edits.mats || {};
    const walk = (ni) => {
      const r = { off: false, mat: null };
      for (let n = ni; n != null && n >= 0 && desc.nodes[n]; n = desc.nodes[n].parent) {
        const e = E[n];
        if (!e) continue;
        if (e.hide || e.del) r.off = true;
        if (e.mat && !r.mat) r.mat = e.mat;                  // the nearest node's material wins
      }
      r.m = chainOf(desc, edits, ni);
      return r;
    };
    const memo = new Map(), meshes = [];
    for (const m of desc.meshes) {
      if (!memo.has(m.node)) memo.set(m.node, walk(m.node));
      const w = memo.get(m.node);
      if (w.off) continue;
      const matId = w.mat || mats[m.material] || mats['*'] || null;          // '*': every file material (an AI paint op)
      meshes.push(Object.assign({}, m, { matrix: w.m ? mul(w.m, m.matrix) : m.matrix, matId }));
    }
    const lines = [];
    for (const l of desc.lines || []) {
      if (!memo.has(l.node)) memo.set(l.node, walk(l.node));
      const w = memo.get(l.node);
      if (w.off) continue;
      lines.push(Object.assign({}, l, { matrix: w.m ? mul(w.m, l.matrix || ident()) : (l.matrix || ident()), matId: w.mat || null }));
    }
    const annos = [];
    for (const a of desc.annos || []) {
      if (!memo.has(a.node)) memo.set(a.node, walk(a.node));
      const w = memo.get(a.node);
      if (!w.off) annos.push(Object.assign({}, a, { matrix: w.m ? mul(w.m, a.matrix || ident()) : (a.matrix || ident()) }));
    }
    return Object.assign({}, desc, { meshes, lines: desc.lines ? lines : desc.lines, annos: desc.annos ? annos : desc.annos, edits, base: desc,
      triangles: meshes.reduce((n, m) => n + (m.index ? m.index.length : m.position.length / 3) / 3, 0) });
  }
  // The box of a node's branch in the fixed space (metres), before any edit: { min: [x,y,z], max }.
  const boxes = new WeakMap();
  function branchBox(desc, ni) {
    let per = boxes.get(desc);
    if (!per) { per = new Map(); boxes.set(desc, per); }
    if (per.has(ni)) return per.get(ni);
    const set = new Set(branch(desc, ni)), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    // meshes and (DXF) line work both count: a layer of lines has a box too
    const parts = (desc.meshes || []).map((m) => ({ m: m.matrix, p: m.position, node: m.node }))
      .concat((desc.lines || []).map((l) => ({ m: l.matrix || ident(), p: l.positions, node: l.node })));
    for (const part of parts) {
      if (!set.has(part.node)) continue;
      const n = part.p.length / 3, step = Math.max(1, Math.floor(n / 2000));
      for (let k = 0; k < n; k += step) {
        const q = apply(part.m, part.p[k * 3], part.p[k * 3 + 1], part.p[k * 3 + 2]);
        for (let c = 0; c < 3; c++) { if (q[c] < min[c]) min[c] = q[c]; if (q[c] > max[c]) max[c] = q[c]; }
      }
    }
    const out = isFinite(min[0]) ? { min, max } : null;
    per.set(ni, out);
    return out;
  }
  function invert(m) {
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11,
      b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30,
      b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return ident();
    det = 1 / det;
    return [(a11 * b11 - a12 * b10 + a13 * b09) * det, (a02 * b10 - a01 * b11 - a03 * b09) * det, (a31 * b05 - a32 * b04 + a33 * b03) * det, (a22 * b04 - a21 * b05 - a23 * b03) * det,
      (a12 * b08 - a10 * b11 - a13 * b07) * det, (a00 * b11 - a02 * b08 + a03 * b07) * det, (a32 * b02 - a30 * b05 - a33 * b01) * det, (a20 * b05 - a22 * b02 + a23 * b01) * det,
      (a10 * b10 - a11 * b08 + a13 * b06) * det, (a01 * b08 - a00 * b10 - a03 * b06) * det, (a30 * b04 - a31 * b02 + a33 * b00) * det, (a21 * b02 - a20 * b04 - a23 * b00) * det,
      (a11 * b07 - a10 * b09 - a12 * b06) * det, (a00 * b09 - a01 * b07 + a02 * b06) * det, (a31 * b01 - a30 * b03 - a32 * b00) * det, (a20 * b03 - a21 * b01 + a22 * b00) * det];
  }
  // The branch of a node (itself and every node below it).
  function branch(desc, ni) {
    const out = [], stack = [ni];
    while (stack.length) { const n = stack.pop(); if (!desc.nodes[n] || out.includes(n)) continue; out.push(n); stack.push(...desc.nodes[n].children); }
    return out;
  }
  const fixKey = (fix) => fix ? [fix.unit || 'm', fix.scale || 1, fix.upZ ? 'z' : 'y', fix.ground === false ? 'free' : 'floor'].join(':') + (fix.flip ? ':flip' : '') : 'raw';

  // ── three.js ──────────────────────────────────────────────────────────────
  const perThree = new WeakMap(), caches = new Set();
  // the file's images still decoding, per THREE: a final waits for them (MatLib.texturesReady) — the first trace of a model read them
  // before they had loaded and drew it without its maps (the second found the cached build, loaded)
  const pendingImgs = new WeakMap();
  const pending = (THREE) => { const s = pendingImgs.get(THREE); return s ? s.size : 0; };
  // an asset's built models (keys starting with its id): geometries, textures and their image URLs go — a proxy freed it
  function release(prefix) {
    let n = 0;
    for (const cache of caches) for (const [k, g] of [...cache]) {
      if (!k.startsWith(prefix)) continue;
      cache.delete(k); n++;
      g.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        for (const m of [].concat(o.material || [])) {
          for (const t of Object.values(m)) if (t && t.isTexture) { if (t.image && t.image.src && t.image.src.startsWith('blob:')) URL.revokeObjectURL(t.image.src); t.dispose(); }
          m.dispose();
        }
      });
    }
    return n;
  }
  function build(THREE, desc, key) {
    let cache = perThree.get(THREE);
    if (!cache) { cache = new Map(); perThree.set(THREE, cache); caches.add(cache); }
    // Gaussian splats: their own object per copy (its own draw order), in the WebGL views only (the global build)
    // (other builds - the path tracer, SSGI - get the splats' STAND-IN: their dense core as voxels, for shadows: splatfx.js)
    const withSplat = (g) => {
      if (desc.splat && root.Splat && THREE === root.THREE) g.add(root.Splat.object(THREE, desc.splat));
      else if (desc.splat && root.SplatFX) { const p = root.SplatFX.proxy(THREE, desc.splat); if (p) g.add(p); }
      return g;
    };
    if (key && cache.has(key)) return withSplat(cache.get(key).clone());
    if (cache.size > 24) cache.delete(cache.keys().next().value);      // model editor drags make many keys
    const imgCache = new Map(), texCache = new Map();
    const WRAP = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping };
    const imageOf = (i) => {
      if (imgCache.has(i)) return imgCache.get(i);
      const rec = { img: new Image(), ready: false, users: [] };
      let P = pendingImgs.get(THREE); if (!P) { P = new Set(); pendingImgs.set(THREE, P); }
      P.add(rec);
      rec.img.onload = () => { rec.ready = true; P.delete(rec); for (const t of rec.users) { t.image = rec.img; t.needsUpdate = true; } if (root.MatLib) root.MatLib.texturesChanged(); };
      rec.img.onerror = () => { rec.failed = true; P.delete(rec); };               // (a broken image never holds a render up)
      rec.img.src = URL.createObjectURL(desc.images[i]);
      imgCache.set(i, rec);
      return rec;
    };
    const tex = (info, srgb) => {
      if (!info || info.image == null || !desc.images[info.image]) return null;
      const k = JSON.stringify([info.image, info.transform, info.wrapS, info.wrapT, info.texCoord, srgb]);
      if (texCache.has(k)) return texCache.get(k);
      const rec = imageOf(info.image);
      const t = new THREE.Texture(rec.ready ? rec.img : undefined);
      if (rec.ready) t.needsUpdate = true; else rec.users.push(t);
      t.flipY = false;
      t.wrapS = WRAP[info.wrapS] || THREE.RepeatWrapping; t.wrapT = WRAP[info.wrapT] || THREE.RepeatWrapping;
      if ('channel' in t) t.channel = info.texCoord || 0;
      if (info.transform) { t.offset.fromArray(info.transform.offset); t.repeat.fromArray(info.transform.scale); t.rotation = info.transform.rotation; t.updateMatrix(); }
      if (srgb && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      texCache.set(k, t);
      return t;
    };
    const col = (a) => new THREE.Color(a[0], a[1], a[2]);
    const mats = desc.materials.map((m) => {
      if (m.unlit) {
        const u = new THREE.MeshBasicMaterial({ color: col(m.color) });
        if (m.map) u.map = tex(m.map, true);
        if (m.alphaMode === 'BLEND') { u.transparent = true; u.opacity = m.color[3]; }
        if (m.alphaMode === 'MASK') u.alphaTest = m.alphaCutoff;
        if (m.doubleSided) u.side = THREE.DoubleSide;
        return u;
      }
      const Ctor = THREE.MeshPhysicalMaterial || THREE.MeshStandardMaterial;
      const mat = new Ctor({ color: col(m.color), metalness: m.metalness, roughness: m.roughness, emissive: col(m.emissive) });
      mat.name = m.name;
      if (m.map) mat.map = tex(m.map, true);
      if (m.mrMap) { mat.roughnessMap = mat.metalnessMap = tex(m.mrMap, false); }
      if (m.normalMap) {
        mat.normalMap = tex(m.normalMap, false);
        const s = m.normalMap.scale == null ? 1 : m.normalMap.scale;
        mat.normalScale = new THREE.Vector2(s, -s);             // glTF normal maps are +Y; no tangents given
      }
      if (m.aoMap) { mat.aoMap = tex(m.aoMap, false); if (m.aoMap.strength != null) mat.aoMapIntensity = m.aoMap.strength; }
      if (m.emissiveMap) mat.emissiveMap = tex(m.emissiveMap, true);
      if (m.emissiveStrength != null) mat.emissiveIntensity = m.emissiveStrength;
      if (mat.isMeshPhysicalMaterial) {
        if (m.transmission) { mat.transmission = m.transmission; if (m.transmissionMap) mat.transmissionMap = tex(m.transmissionMap, false); }
        if (m.ior != null) mat.ior = m.ior;
        if (m.thickness) mat.thickness = m.thickness;
        if (m.attenuationDistance) mat.attenuationDistance = m.attenuationDistance;
        if (m.attenuationColor) mat.attenuationColor = col(m.attenuationColor);
        if (m.clearcoat) { mat.clearcoat = m.clearcoat; mat.clearcoatRoughness = m.clearcoatRoughness; if (m.clearcoatMap) mat.clearcoatMap = tex(m.clearcoatMap, false); if (m.clearcoatNormalMap) mat.clearcoatNormalMap = tex(m.clearcoatNormalMap, false); }
        if (m.sheenColor && (m.sheenColor[0] || m.sheenColor[1] || m.sheenColor[2])) { mat.sheen = 1; mat.sheenColor = col(m.sheenColor); mat.sheenRoughness = m.sheenRoughness; if (m.sheenColorMap) mat.sheenColorMap = tex(m.sheenColorMap, true); }
        if (m.iridescence) { mat.iridescence = m.iridescence; mat.iridescenceIOR = m.iridescenceIor; mat.iridescenceThicknessRange = m.iridescenceRange; }
        if (m.anisotropy && 'anisotropy' in mat) { mat.anisotropy = m.anisotropy; mat.anisotropyRotation = m.anisotropyRotation; }
        if (m.specularIntensity != null) { mat.specularIntensity = m.specularIntensity; mat.specularColor = col(m.specularColor); }
      }
      if (m.alphaMode === 'BLEND') { mat.transparent = true; mat.opacity = m.color[3]; mat.depthWrite = false; }
      if (m.alphaMode === 'MASK') mat.alphaTest = m.alphaCutoff;
      if (m.doubleSided) mat.side = THREE.DoubleSide;
      return mat;
    });
    const vcMats = new Map();
    const withColors = (mat, i) => { if (!vcMats.has(i)) { const c = mat.clone(); c.vertexColors = true; vcMats.set(i, c); } return vcMats.get(i); };
    const fallback = new (THREE.MeshPhysicalMaterial || THREE.MeshStandardMaterial)({ color: 0xcccccc, roughness: 0.8, metalness: 0 });
    const group = new THREE.Group();
    for (const m of desc.meshes) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
      if (m.normal) g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
      if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
      const uvB = m.uv1 || m.uv;
      if (uvB) { g.setAttribute('uv1', new THREE.BufferAttribute(uvB, 2)); g.setAttribute('uv2', new THREE.BufferAttribute(uvB, 2)); }
      if (m.color) g.setAttribute('color', new THREE.BufferAttribute(m.color, m.colorSize || 3));
      if (m.index) g.setIndex(new THREE.BufferAttribute(m.index, 1));
      if (!m.normal) g.computeVertexNormals();
      let mat = mats[m.material] || fallback;
      if (m.color && mat !== fallback) mat = withColors(mat, m.material);
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = m.name;
      mesh.userData = Object.assign({}, m.ifc || {}, { node: m.node, gmat: m.material, matId: m.matId || null });   // (ifc: a linked IFC's object — clash.js)
      const mat4 = new THREE.Matrix4(); mat4.fromArray(m.matrix);
      mesh.applyMatrix4(mat4);
      mesh.castShadow = !(mat.transparent || mat.transmission > 0); mesh.receiveShadow = true;
      group.add(mesh);
    }
    // line work (DXF): one LineSegments per layer and colour
    for (const l of desc.lines || []) {
      if (l.cat) continue;                                         // hatch / dimension / leader lines: the plan's
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(l.positions, 3));
      const mat = new THREE.LineBasicMaterial({ color: new THREE.Color(l.color || '#ffffff') });
      mat.toneMapped = false;
      const seg = new THREE.LineSegments(g, mat);
      seg.name = l.name || 'lines';
      seg.userData = { node: l.node, gmat: -1, matId: l.matId || null, lines: true };
      const m4 = new THREE.Matrix4(); m4.fromArray(l.matrix || ident());
      seg.applyMatrix4(m4);
      group.add(seg);
    }
    if (key) cache.set(key, group);
    return withSplat(key ? group.clone() : group);
  }

  root.GLTF = { parse, build, release, pending, hull, fixed, edited, branch, branchBox, chainOf, nodeMatrix, mul, invert, apply, ident, measure, fixKey, guessUnit, UNITS, _fixMatrix: fixMatrix };
})(typeof window !== 'undefined' ? window : globalThis);
