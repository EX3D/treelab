/* ─── render/pt/tracer.js — the EX3D tracer on WebGPU: device, pipelines, buffers, the paced sampling loop. window.PTTracer
 *
 *   const T = await PTTracer.create(canvas, { onStatus })     adapter + device (limits raised to the adapter's),
 *                                                              both pipelines compiled ASYNC (never a frozen page)
 *   await T.load(packed, { textures, texSize, env, budgetMB })  packed = PTScene.pack(…); textures = ImageBitmaps
 *                                                              (one array layer each), env = { w, h, data Float32 RGBA }
 *                                                              — refused with the numbers when over budgetMB, the
 *                                                              GPU's out-of-memory caught (error scopes), never a crash
 *   T.setView({ pos, target, up, fov, aperture, focus }) · T.setLight({ sunDir, sunColor, sunRadius, envK, lights,
 *   ground }) · T.setSize(w, h) · T.setSettings({ bounces, clamp, minRough, sampling 'sobol' | 'zsobol' | 'random', target }) · T.start() / stop() / reset()
 *   PACING: work goes to the GPU in submits of whole rows × samples sized to `paceMs` (measured: each submit's
 *   time to completion) — one submit in flight, the next right after it — so the GPU is never held long enough
 *   to freeze the browser or trip the OS watchdog, whatever the scene or the resolution. The picture is drawn
 *   at most once per display frame.
 *   STATUS (onStatus, T.status): state idle | compiling | building | uploading | tracing | done | lost | error,
 *   message, samples / target, rows and spp per submit, ms per submit, paths per second, memory by kind.
 *   readHDR() → Float32Array (RGBA, the average radiance) · readGuides() → { albedo, normal }.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';
  const UNI_BYTES = 192 + 32 + 128 + 32 * 64;           // (+32: the clouds' shadow map, cloudA / cloudB; +128: the air, airA … fogC, airE)

  class PTTracer {
    static async create(canvas, opts) {
      const t = new PTTracer(canvas, opts || {});
      await t.init();
      return t;
    }
    constructor(canvas, opts) {
      this.canvas = canvas; this.opts = opts;
      this.status = { state: 'idle', message: '', samples: 0, target: 256, mem: {} };
      this.view = { pos: [8, 2, 8], target: [0, 1, 0], up: [0, 1, 0], fov: 45, aperture: 0, focus: 10 };
      this.light = { sunDir: [0.4, 0.8, 0.3], sunColor: [3, 2.9, 2.7], sunRadius: 0.0047, envK: 1, lights: [], ground: { on: true, y: 0, mat: 0 } };
      this.settings = { bounces: 6, clamp: 20, minRough: 0.0004, sampling: 'sobol', target: 256, paceMs: 40, exposure: 1, tone: 0, sat: 1.3, power: 1.15, mode: 0 };
      this.W = 0; this.H = 0; this.running = false; this.inFlight = 0; this.cursor = 0; this.sweep = 0; this.spp = 1; this.rows = 16;
      this.cost = 0; this.scene = null; this.gen = 0;
    }
    set(state, message, extra) {
      Object.assign(this.status, { state, message: message || '' }, extra || {});
      if (this.opts.onStatus) try { this.opts.onStatus(this.status); } catch (e) { /* the page's own problem */ }
    }

    async init() {
      if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw new Error('No WebGPU adapter (the GPU is blocked or busy).');
      const L = adapter.limits, want = {
        maxStorageBufferBindingSize: L.maxStorageBufferBindingSize, maxBufferSize: L.maxBufferSize,
        maxStorageBuffersPerShaderStage: Math.max(8, Math.min(10, L.maxStorageBuffersPerShaderStage)),
        maxTextureArrayLayers: L.maxTextureArrayLayers,
      };
      this.adapterInfo = adapter.info || {};
      // shader-f16 for the AI denoiser that shares this device (render/denoisegpu.js: fp16 network, ~2× less memory traffic)
      const feats = ['shader-f16'].filter((f) => adapter.features.has(f));
      this.device = await adapter.requestDevice({ requiredLimits: want, requiredFeatures: feats });
      const d = this.device;
      d.lost.then((info) => {
        this.running = false;
        if (info.reason !== 'destroyed') this.set('lost', 'The GPU stopped the renderer (' + (info.message || info.reason) + '). Nothing else was harmed — restart the renderer to go on.');
      });
      d.addEventListener('uncapturederror', (e) => { console.warn('[pt] GPU error:', e.error && e.error.message); this.lastError = e.error && e.error.message; });
      this.ctx = this.canvas.getContext('webgpu');
      this.format = navigator.gpu.getPreferredCanvasFormat();
      this.ctx.configure({ device: d, format: this.format, alphaMode: 'opaque' });
      this.uni = d.createBuffer({ size: UNI_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.passBuf = d.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.dispBuf = d.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.lutBuf = d.createBuffer({ size: 16384, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });   // energy compensation (bsdf.js)
      d.queue.writeBuffer(this.lutBuf, 0, root.PTBsdf.specLUT());
      this.sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
      this.envSampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'clamp-to-edge' });
      // compile while nothing else waits: the page stays live, the status says how long
      this.set('compiling', 'Compiling the path tracer…');
      const t0 = performance.now();
      const K = root.PTKernel;
      const cm = d.createShaderModule({ code: K.TRACE, label: 'pt-trace' }), dm = d.createShaderModule({ code: K.DISPLAY, label: 'pt-display' });
      const info = await cm.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error');
      if (errs.length) throw new Error('Tracer shader: ' + errs.map((m) => m.lineNum + ':' + m.linePos + ' ' + m.message).join(' | '));
      [this.tracePipe, this.dispPipe] = await Promise.all([
        d.createComputePipelineAsync({ layout: 'auto', compute: { module: cm, entryPoint: 'main' } }),
        d.createRenderPipelineAsync({ layout: 'auto', vertex: { module: dm, entryPoint: 'vs' }, fragment: { module: dm, entryPoint: 'fs', targets: [{ format: this.format }] }, primitive: { topology: 'triangle-list' } }),
      ]);
      this.compileMs = Math.round(performance.now() - t0);
      this.set('idle', 'Ready (shaders compiled in ' + (this.compileMs / 1000).toFixed(1) + ' s)', { compileMs: this.compileMs });
    }

    // a GPU buffer filled from a typed array, inside an out-of-memory scope the caller pops
    buffer(data, usage, label) {
      const size = Math.max(16, Math.ceil(data.byteLength / 4) * 4);
      const b = this.device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST, mappedAtCreation: true, label });
      new Uint8Array(b.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      b.unmap();
      return b;
    }

    async load(packed, o) {
      o = o || {};
      const d = this.device; if (!d) throw new Error('No device');
      this.stop();
      this.freeScene();
      const tex = o.textures || [], S = o.texSize || 1024, env = o.env;
      const bytes = Object.assign({}, packed.bytes, { textures: Math.max(1, tex.length) * S * S * 4, env: env ? env.w * env.h * 8 : 16 });
      const total = packed.bytes.total + bytes.textures + bytes.env;
      const budget = (o.budgetMB || 2048) * 1048576, lim = d.limits;
      for (const k of ['nodes', 'inst', 'tris', 'verts', 'vattr']) {
        if (packed[k].byteLength > lim.maxStorageBufferBindingSize) throw new Error('The scene is too big for this GPU: ' + k + ' needs ' + mb(packed[k].byteLength) + ', the limit is ' + mb(lim.maxStorageBufferBindingSize) + '.');
      }
      if (total > budget) throw new Error('The scene needs ' + mb(total) + ' of GPU memory, over this device\'s budget of ' + mb(budget) + ' — lower the grass / tree detail or the texture size.');
      this.set('uploading', 'Uploading ' + mb(total) + ' to the GPU…');
      d.pushErrorScope('out-of-memory'); d.pushErrorScope('validation');
      const S_ = GPUBufferUsage.STORAGE;
      const sc = {
        nodes: this.buffer(packed.nodes, S_, 'nodes'), inst: this.buffer(packed.inst, S_, 'inst'), tris: this.buffer(packed.tris, S_, 'tris'),
        verts: this.buffer(packed.verts, S_, 'verts'), vattr: this.buffer(packed.vattr, S_, 'vattr'), mats: this.buffer(packed.mats, S_, 'mats'),
        matTable: this.buffer(packed.matTable, S_, 'matTable'), tlasRoot: packed.tlasRoot, castRoot: packed.castRoot == null ? packed.tlasRoot : packed.castRoot, bytes, stats: packed.stats,
      };
      // textures: one array layer each, S × S (resized on the way in)
      const layers = Math.max(1, tex.length);
      sc.tex = d.createTexture({ size: [S, S, layers], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
      for (let i = 0; i < tex.length; i++) {
        let bm = tex[i];
        if (bm.width !== S || bm.height !== S) bm = await createImageBitmap(bm, { resizeWidth: S, resizeHeight: S, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        d.queue.copyExternalImageToTexture({ source: bm, flipY: false }, { texture: sc.tex, origin: [0, 0, i] }, [S, S]);
      }
      if (!tex.length) d.queue.writeTexture({ texture: sc.tex }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1, 1]);
      // the sky: half floats (filterable)
      const ew = env ? env.w : 2, eh = env ? env.h : 1;
      sc.env = d.createTexture({ size: [ew, eh], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      const envData = env ? env.data : new Float32Array([1, 1, 1, 1, 1, 1, 1, 1]);
      d.queue.writeTexture({ texture: sc.env }, toHalf(envData), { bytesPerRow: ew * 8 }, [ew, eh]);
      // the sky's importance: a CDF per row and one over the rows (r32float, rows padded to 256 bytes)
      const cdf = envCDF(envData, ew, eh), pw = Math.ceil(ew / 64) * 64, rows = new Float32Array(pw * (eh + 1));
      for (let y = 0; y <= eh; y++) rows.set(cdf.rows.subarray(y * ew, y * ew + ew), y * pw);
      sc.envCdf = d.createTexture({ size: [ew, eh + 1], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      d.queue.writeTexture({ texture: sc.envCdf }, rows, { bytesPerRow: pw * 4 }, [ew, eh + 1]);
      sc.envMean = cdf.mean; sc.envIS = !!env && cdf.mean > 0;
      // the clouds' shadow map: T on the ground grid (rgba16float: filterable), 1 × 1 clear without clouds
      const cm = o.cloud, cn = cm ? cm.n : 1, cd = new Float32Array(cn * cn * 4);
      for (let i = 0; i < cn * cn; i++) { const v = cm ? cm.data[i] : 1; cd[i * 4] = cd[i * 4 + 1] = cd[i * 4 + 2] = v; cd[i * 4 + 3] = 1; }
      sc.cloud = d.createTexture({ size: [cn, cn], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      d.queue.writeTexture({ texture: sc.cloud }, toHalf(cd), { bytesPerRow: cn * 8 }, [cn, cn]); sc.cloudOn = !!cm;
      const verr = await d.popErrorScope(), oom = await d.popErrorScope();
      if (oom || verr) { this.scene = sc; this.freeScene(); throw new Error(oom ? 'The GPU ran out of memory loading the scene (' + mb(total) + ').' : 'GPU validation: ' + verr.message); }
      this.scene = sc;
      this.status.mem = Object.assign({}, bytes, { total });
      this.bind();
      this.set('idle', 'Scene on the GPU: ' + mb(total), { stats: packed.stats });
    }

    freeScene() {
      const sc = this.scene; if (!sc) return;
      for (const k of ['nodes', 'inst', 'tris', 'verts', 'vattr', 'mats', 'matTable']) if (sc[k] && sc[k].destroy) sc[k].destroy();
      if (sc.tex) sc.tex.destroy(); if (sc.env) sc.env.destroy(); if (sc.envCdf) sc.envCdf.destroy(); if (sc.cloud) sc.cloud.destroy();
      this.scene = null; this.traceBG = null;
    }

    setSize(w, h) {
      w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h));
      if (w === this.W && h === this.H && this.accum) return;
      this.W = w; this.H = h;
      this.canvas.width = w; this.canvas.height = h;
      if (this.accum) this.accum.destroy();
      const bytes = w * h * 48;
      if (bytes > this.device.limits.maxStorageBufferBindingSize) throw new Error('This size needs a ' + mb(bytes) + ' film, over the GPU\'s limit — render in tiles.');
      this.accum = this.device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
      this.status.mem.film = bytes;
      this.bind(); this.reset();
    }
    bind() {
      const d = this.device, sc = this.scene;
      if (!sc || !this.accum) return;
      this.traceBG = d.createBindGroup({ layout: this.tracePipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: this.uni } }, { binding: 1, resource: { buffer: this.passBuf } },
        { binding: 2, resource: { buffer: sc.nodes } }, { binding: 3, resource: { buffer: sc.inst } }, { binding: 4, resource: { buffer: sc.tris } },
        { binding: 5, resource: { buffer: sc.verts } }, { binding: 6, resource: { buffer: sc.vattr } }, { binding: 7, resource: { buffer: sc.mats } },
        { binding: 8, resource: { buffer: sc.matTable } }, { binding: 9, resource: { buffer: this.accum } },
        { binding: 10, resource: sc.tex.createView({ dimension: '2d-array' }) }, { binding: 11, resource: this.sampler },
        { binding: 12, resource: sc.env.createView() }, { binding: 13, resource: this.envSampler }, { binding: 14, resource: sc.envCdf.createView() },
        { binding: 15, resource: { buffer: this.lutBuf } }, { binding: 16, resource: sc.cloud.createView() },
      ] });
      this.dispBG = d.createBindGroup({ layout: this.dispPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.accum } }, { binding: 1, resource: { buffer: this.dispBuf } }] });
    }
    // a finished picture shown in place of the accumulation (the AI denoiser's answer): Float32 RGBA, W × H; null = the light again
    setImage(data) {
      const d = this.device;
      if (!data) { this.imageBG = null; this.present(); return; }
      const bytes = this.W * this.H * 16;
      if (!this.imgBuf || this.imgBuf.size < bytes * 3) { if (this.imgBuf) this.imgBuf.destroy(); this.imgBuf = d.createBuffer({ size: bytes * 3, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }); }
      d.queue.writeBuffer(this.imgBuf, 0, data.buffer, data.byteOffset, bytes);
      // the guides stay viewable: copied behind it
      const e = d.createCommandEncoder(); e.copyBufferToBuffer(this.accum, bytes, this.imgBuf, bytes, bytes * 2); d.queue.submit([e.finish()]);
      this.imageBG = d.createBindGroup({ layout: this.dispPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.imgBuf } }, { binding: 1, resource: { buffer: this.dispBuf } }] });
      this.present();
    }

    setView(v) { Object.assign(this.view, v); this.reset(); }
    // trace one part of a W × H frame: the film becomes w × h at (x, y) (null: the whole frame at the film size)
    setTile(t) { this.tile = t ? { x: t.x, y: t.y, W: t.W, H: t.H } : null; if (t) this.setSize(t.w, t.h); this.reset(); }
    setLight(l) { Object.assign(this.light, l); this.reset(); }
    setSettings(s) {
      const display = ['exposure', 'tone', 'sat', 'power', 'mode', 'target', 'paceMs'];
      const traced = Object.keys(s).some((k) => !display.includes(k) && s[k] !== this.settings[k]);
      Object.assign(this.settings, s); this.status.target = this.settings.target;
      if (traced) this.reset(); else { this.writeDisplay(); this.present(); if (!this.running && this.status.samples < this.settings.target && this.traceBG) this.start(); }
    }
    writeUniforms() {
      const v = this.view, l = this.light, s = this.settings;
      const f = new Float32Array(UNI_BYTES / 4), u = new Uint32Array(f.buffer);
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = (a) => { const k = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / k, a[1] / k, a[2] / k]; };
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const fwd = nrm(sub(v.target, v.pos)), right = nrm(cross(fwd, v.up || [0, 1, 0])), up = cross(right, fwd);
      f.set(v.pos, 0); f[3] = v.pano ? 1e9 : v.ortho > 0 ? -v.ortho : Math.tan((v.fov || 45) * Math.PI / 360);          // ortho: half the picture plane's height, m (negative = orthographic)
      const t = this.tile || { x: 0, y: 0, W: this.W, H: this.H };
      f.set(right, 4); f[7] = t.W / t.H;
      f.set(up, 8); f[11] = v.aperture || 0;
      f.set(fwd, 12); f[15] = v.focus || Math.hypot(...sub(v.target, v.pos));
      const sd = nrm(l.sunDir), cosR = Math.cos(l.sunRadius || 0.0047);
      f.set(sd, 16); f[19] = cosR;
      f.set(l.sunColor, 20); f[23] = l.envK == null ? 1 : l.envK;
      const g = l.ground || {}; f.set([0, 0, 0], 24); f[27] = g.y || 0;
      u[28] = this.W; u[29] = this.H; u[30] = s.bounces; u[31] = this.scene ? this.scene.tlasRoot : 0;
      const lights = (l.lights || []).slice(0, 32);
      const sc = this.scene, envIS = !!(sc && sc.envIS && s.envIS !== false);
      u[32] = lights.length; u[33] = (g.on === false ? 0 : 1) | (envIS ? 2 : 0); f[34] = s.clamp; u[35] = g.mat || 0;
      f[36] = 1 / (2 * Math.PI * (1 - cosR)); f[37] = s.minRough; f[38] = sc ? sc.envMean || 0 : 0; u[39] = sc ? sc.castRoot : 0;
      u[40] = t.W; u[41] = t.H; u[42] = t.x; u[43] = t.y;
      if (l.bg) { f.set(l.bg, 44); f[47] = 1; }
      const cl = l.cloud && sc && sc.cloudOn ? l.cloud : null;            // the clouds' shadow map (render/cloudshadow.js tracerMap)
      if (cl) { f[48] = cl.cx; f[49] = cl.cz; f[50] = 1 / cl.size; f[51] = 1; f[52] = cl.tan[0]; f[53] = cl.tan[1]; f[54] = cl.invVeil; }
      const air = l.air;                                                   // the haze, the fog, the god rays (render/pt/fromapp.js air)
      if (air) { f.set(air.A, 56); f.set(air.B, 60); f.set(air.C, 64); f.set(air.D, 68); f.set(air.fogA, 72); f.set(air.fogB, 76); f.set(air.fogC, 80); f.set(air.E || [0, 0, 0, 0], 84); }
      f[85] = l.skyK > 0 ? l.skyK : 0;                                    // the sky seen: its look (render/sky.js lookK; 0 = as it is)
      lights.forEach((L, i) => {
        const o = 88 + i * 16;
        f.set(L.pos, o); f[o + 3] = L.kind === 'spot' ? 1 : 0;
        f.set(nrm(L.dir || [0, -1, 0]), o + 4); f[o + 7] = Math.cos(L.angle || Math.PI);
        f.set(L.color, o + 8); f[o + 11] = Math.cos((L.angle || Math.PI) * (1 - (L.penumbra || 0)));
        f[o + 12] = L.radius || 0; f[o + 13] = L.range || 0;
      });
      this.device.queue.writeBuffer(this.uni, 0, f);
    }
    writeDisplay() {
      const s = this.settings, b = new ArrayBuffer(32), u = new Uint32Array(b), f = new Float32Array(b);
      u[0] = this.W; u[1] = this.H; u[2] = s.mode; u[3] = s.tone; f[4] = s.exposure; f[5] = s.sat; f[6] = s.power;
      this.device.queue.writeBuffer(this.dispBuf, 0, b);
    }
    reset() {
      if (!this.device || !this.accum) return;
      this.gen++;
      this.writeUniforms(); this.writeDisplay();
      const e = this.device.createCommandEncoder(); e.clearBuffer(this.accum); this.device.queue.submit([e.finish()]);
      this.cursor = 0; this.sweep = 0; this.status.samples = 0; this.startedAt = performance.now(); this.imageBG = null;
      if (this.traceBG && this.status.state !== 'lost') this.start();
    }

    start() {
      if (this.running || !this.traceBG) return;
      this.running = true;
      this.set('tracing', 'Tracing…');
      const loop = () => {
        if (!this.running) return;
        if (this.status.samples >= this.settings.target) { this.running = false; this.present(); this.set('done', 'Done: ' + this.status.samples + ' samples in ' + ((performance.now() - this.startedAt) / 1000).toFixed(1) + ' s'); if (this.opts.onDone) this.opts.onDone(this); return; }
        this.submit().then(loop, (err) => { this.running = false; this.set('error', String(err && err.message || err)); });
      };
      loop();
      const draw = () => { if (this.dirty) this.present(); if (this.running) requestAnimationFrame(draw); };
      requestAnimationFrame(draw);
    }
    stop() { this.running = false; }

    // one paced submit: whole rows × samples sized to settings.paceMs from the measured cost
    submit() {
      const d = this.device, W = this.W, H = this.H, gen = this.gen;
      if (this.cursor === 0) {
        // at a new sweep: the samples per pixel for the next sweep (the whole frame in one submit when it is cheap)
        const want = this.cost > 0 ? this.settings.paceMs / this.cost : W * 16;     // pixel-samples a submit
        const left = this.settings.target - this.status.samples;
        this.spp = Math.max(1, Math.min(16, left, Math.floor(want / (W * H)) || 1));
      }
      const want = this.cost > 0 ? this.settings.paceMs / this.cost : W * 16;
      this.rows = Math.max(8, Math.min(H - this.cursor, Math.floor(want / (W * this.spp) / 8) * 8 || 8));
      // the samples so far (each pixel's sample number), the sequence: 0 PCG, 1 Sobol, 2 Z-Sobol (its log2 of the target)
      const pat = { random: 0, pcg: 0, sobol: 1, zsobol: 2 }[this.settings.sampling], tgt = Math.max(1, this.settings.target || 1);
      const p = new Uint32Array([this.cursor, this.rows, this.status.samples, this.spp, pat == null ? 1 : pat, Math.min(16, Math.ceil(Math.log2(tgt))), this.settings.seed || 0, 0]);
      d.queue.writeBuffer(this.passBuf, 0, p);
      const e = d.createCommandEncoder(), c = e.beginComputePass();
      c.setPipeline(this.tracePipe); c.setBindGroup(0, this.traceBG);
      c.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(this.rows / 8));
      c.end();
      const t0 = performance.now(), work = W * this.rows * this.spp;
      d.queue.submit([e.finish()]);
      this.cursor += this.rows;
      if (this.cursor >= H) { this.cursor = 0; this.sweep++; this.status.samples += this.spp; }
      this.dirty = true;
      return d.queue.onSubmittedWorkDone().then(() => {
        if (gen !== this.gen) return;
        const ms = performance.now() - t0, c1 = ms / work;
        this.cost = this.cost ? this.cost * 0.7 + c1 * 0.3 : c1;
        const el = (performance.now() - this.startedAt) / 1000;
        this.status.passMs = Math.round(ms); this.status.rows = this.rows; this.status.spp = this.spp;
        this.status.pathsPerSec = Math.round(1000 / this.cost);
        this.status.elapsed = el;
        if (this.opts.onStatus) this.opts.onStatus(this.status);
      });
    }
    present() {
      if (!this.dispBG) return;
      this.dirty = false;
      const e = this.device.createCommandEncoder();
      const rp = e.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      rp.setPipeline(this.dispPipe); rp.setBindGroup(0, this.imageBG && this.showImage !== false ? this.imageBG : this.dispBG); rp.draw(3); rp.end();
      this.device.queue.submit([e.finish()]);
    }

    // one film plane as summed (rgb, w) — plane 0's w is the count, 1's the light's Σ luminance², 2's the reflection-followed samples
    async readRaw(part) {
      const n = this.W * this.H, size = n * 16, d = this.device;
      const rb = d.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const e = d.createCommandEncoder(); e.copyBufferToBuffer(this.accum, part * size, rb, 0, size); d.queue.submit([e.finish()]);
      await rb.mapAsync(GPUMapMode.READ);
      const a = new Float32Array(rb.getMappedRange().slice(0)); rb.unmap(); rb.destroy();
      return a;
    }
    // a plane averaged (rgb / count, 1); counts: plane 0's raw read (only its w is the count)
    async read(part, counts) {
      const a = await this.readRaw(part), c = counts || (part === 0 ? a : await this.readRaw(0)), n = this.W * this.H;
      for (let i = 0; i < n; i++) { const w = c[i * 4 + 3] || 1; a[i * 4] /= w; a[i * 4 + 1] /= w; a[i * 4 + 2] /= w; a[i * 4 + 3] = 1; }
      return a;
    }
    readHDR() { return this.read(0); }
    // the variance of each pixel's MEAN luminance (Σl²/n − mean²) / n — the JNLM denoiser's noise estimate
    async readVariance() {
      const L = await this.readRaw(0), M = await this.readRaw(1), n = this.W * this.H, v = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const k = L[i * 4 + 3] || 1, m = (0.2126 * L[i * 4] + 0.7152 * L[i * 4 + 1] + 0.0722 * L[i * 4 + 2]) / k;
        v[i] = Math.max(0, M[i * 4 + 3] / k - m * m) / Math.max(1, k - 1);
      }
      return v;
    }
    // the denoiser's guides, RGBA8: albedo 0…1, normal ×0.5 + 0.5 (world space; OIDN takes any consistent space); the normal's
    // ALPHA = 255 × the share of samples whose guides did NOT follow a sharp reflection (Denoise.detail leaves reflections alone)
    async readGuides() {
      const c0 = await this.readRaw(0), nr = await this.readRaw(2), a = await this.read(1, c0), n = await this.read(2, c0), A = new Uint8Array(a.length), N = new Uint8Array(n.length);
      for (let i = 0; i < a.length; i += 4) {
        for (let c = 0; c < 3; c++) { A[i + c] = Math.max(0, Math.min(255, Math.round(a[i + c] * 255))); N[i + c] = Math.max(0, Math.min(255, Math.round((n[i + c] * 0.5 + 0.5) * 255))); }
        A[i + 3] = 255; N[i + 3] = Math.round(255 * (1 - Math.min(1, nr[i + 3] / (c0[i + 3] || 1))));
      }
      return { albedo: A, normal: N };
    }
    destroy() { this.stop(); this.freeScene(); if (this.accum) this.accum.destroy(); if (this.device) this.device.destroy(); }
  }

  // the sky's sampling tables: per texel luminance × cos(elevation) — rows' CDFs (h × w) then the rows' CDF (w, first h)
  function envCDF(data, w, h) {
    const rows = new Float32Array(w * (h + 1)), rowSum = new Float64Array(h);
    let total = 0;
    for (let y = 0; y < h; y++) {
      const c = Math.cos(((y + 0.5) / h - 0.5) * Math.PI);
      let acc = 0;
      for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; acc += Math.max(0, 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) * c; rows[y * w + x] = acc; }
      rowSum[y] = acc; total += acc;
      for (let x = 0; x < w; x++) rows[y * w + x] = acc > 0 ? rows[y * w + x] / acc : (x + 1) / w;
    }
    let acc = 0;
    for (let y = 0; y < h; y++) { acc += rowSum[y]; rows[h * w + y] = total > 0 ? acc / total : (y + 1) / h; }
    for (let y = h; y < w; y++) rows[h * w + y] = 1;
    return { rows, mean: total / (w * h) };
  }
  const mb = (b) => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB';
  // float32 → float16 bits
  function toHalf(src) {
    if (typeof Float16Array !== 'undefined') return new Float16Array(src);
    const out = new Uint16Array(src.length), f = new Float32Array(1), u = new Uint32Array(f.buffer);
    for (let i = 0; i < src.length; i++) {
      f[0] = src[i]; const x = u[0], s = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
      if (e <= 0) out[i] = s; else if (e >= 31) out[i] = s | 0x7c00; else out[i] = s | (e << 10) | (m >>> 13);
    }
    return out;
  }

  root.PTTracer = PTTracer;
  root.PTTracer.mb = mb;
  root.PTTracer.envCDF = envCDF;
})(typeof window !== 'undefined' ? window : globalThis);
