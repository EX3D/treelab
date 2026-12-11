/* ─── render/quality.js — realism vs. performance of the systems, per device: tiers + every knob. window.Quality
 *
 *   One place for how rich the generated systems are drawn on THIS device (localStorage 'ex3d.quality'):
 *     tier       'phone' | 'laptop' | 'workstation' | 'ultra' — detected once (Perf's mobile test, the GPU
 *                name, memory, cores), changeable; each tier is a full set of the values below
 *     overrides  any value moved by hand (shown as "custom"; Reset brings the tier back)
 *   Grass (render/grass.js): density (tufts per m² next to the camera), blades per tuft, height ×,
 *     near / mid / far rings (m: full → ¼ → 1/16 of the tufts, nothing past far), chunk (m, what the
 *     camera culls), budget (most tufts drawn), ssgi (most tufts in SSGI — its extra passes weigh
 *     every blade several times), wind (sway: the fast view redraws continuously).
 *   Trees (model/tree.js, render/treelod.js): leaves × (all detail levels), lod (live views swap to
 *     lighter trees when small on screen), lod1 / lod2 / hide (reference m: a 14 m tree in a 1080-px 60° view — render/treelod.js viewK), shadows (trees cast them in the live views).
 *   Scatter: most plants per area. Curtains: samples per pleat. Steel: segments of a round section.
 *   Path tracer memory (render/pathmem.js): path.texMB (the texture array), path.gpuMB (the whole scene).
 *   The path tracer and bakes always use the full trees (lod 0 at this device's leaves ×).
 *   get(key) · set(patch) (null clears an override) · tier · sig() (renderers' signatures) ·
 *   options(K, { part, renderer }) — the Live panel's section / the Render panel's traced-grass knobs
 *   (RenderPanel's kit) · on(fn) listeners.
 */
(function (root) {
  'use strict';
  const KEY = 'ex3d.quality';
  // (2026-11-24) 'trees.freeShapes' OFF on every tier for now: the palm shapes' freed CPU copies left the beach cottage BLANK on phones —
  // today's never-blank swap (view3d.js retiring) draws stand-ins whose shared shapes three must upload again from null arrays
  // ("Cannot read properties of null (reading 'byteLength')" every frame). Costs ~113 MB on a phone; turn it back on once a freed shape
  // can never be uploaded twice (render/palmlod.js freeOnUpload)
  const TIERS = {
    phone: { 'trees.freeShapes': false, 'grass.bladeMore': 1.3, 'grass.canopy': 0, 'grass.bladeShare': 0.35, 'grass.bladeShape': false, 'grass.heroBlades': false, 'path.texMB': 256, 'path.gpuMB': 1024, 'grass.on': true, 'grass.traceRegion': 800000, 'grass.traceMinPx': 1.2, 'path.maxTris': 800000, 'path.treeNear': 12, 'path.treeFar': 40, 'path.treeHidden': true, 'path.treeShare': 0.45, 'path.treeLod': true, 'path.release': true, 'path.treeMatch': true, 'grass.traceMatch': true, 'grass.traceTrans': 0, 'grass.traceShadows': false, 'trees.traceTrans': 0.5, 'trees.traceAlbedo': 2.0, 'path.bvh': 'auto', 'path.bvhLeaf': 4, 'grass.path': 'overlay', 'grass.traceTris': 300000, 'grass.traceLive': 0.35, 'grass.traceDensity': 1.6, 'grass.traceRange': 1.8, 'grass.traceMargin': 1.5, 'grass.traceRough': 0.85, 'shadow.cache': true, 'grass.mergeDetails': false, 'grass.packed': true, 'grass.bladesFar': 3, 'grass.split': 2, 'grass.split1': 2, 'grass.split2': 1, 'grass.curveNear': 3, 'grass.curveMid': 8, 'grass.curveFar': 8, 'grass.density': 120, 'grass.blades': 3, 'grass.height': 1, 'grass.near': 6, 'grass.mid': 14, 'grass.far': 30, 'grass.chunk': 6, 'grass.budget': 30000, 'grass.ssgi': 15000, 'grass.mode': 'overlay', 'grass.still': 150000, 'grass.keep': 'auto', 'grass.stillDensity': 1, 'grass.stillRange': 1.2, 'grass.margin': 2, 'grass.lens': true, 'grass.perFrame': 2, 'grass.rootShade': 0.38, 'grass.tipLight': 1.3, 'grass.tint': 0.8, 'grass.every': 3, 'grass.release': true, 'grass.details': 0.4, 'grass.wind': false,
      'trees.leaves': 0.5, 'trees.lod': true, 'trees.lod1': 14, 'trees.lod2': 45, 'trees.hide': 500, 'trees.shadows': false, 'scatter.max': 120, 'curtain.samples': 6, 'steel.round': 16 },
    laptop: { 'path.texMB': 512, 'path.gpuMB': 2048, 'grass.on': true, 'grass.traceRegion': 1800000, 'grass.traceMinPx': 1.2, 'path.maxTris': 1800000, 'path.treeNear': 18, 'path.treeFar': 60, 'path.treeHidden': true, 'path.treeShare': 0.45, 'path.treeLod': true, 'path.release': true, 'path.treeMatch': true, 'grass.traceMatch': true, 'grass.traceTrans': 0, 'grass.traceShadows': false, 'trees.traceTrans': 0.5, 'trees.traceAlbedo': 2.0, 'path.bvh': 'auto', 'path.bvhLeaf': 4, 'grass.path': 'overlay', 'grass.traceTris': 900000, 'grass.traceLive': 0.35, 'grass.traceDensity': 1.6, 'grass.traceRange': 1.8, 'grass.traceMargin': 1.5, 'grass.traceRough': 0.85, 'shadow.cache': true, 'grass.mergeDetails': false, 'grass.packed': true, 'grass.bladesFar': 3, 'grass.split': 2, 'grass.split1': 2, 'grass.split2': 1, 'grass.curveNear': 4, 'grass.curveMid': 12, 'grass.curveFar': 12, 'grass.density': 260, 'grass.blades': 5, 'grass.height': 1, 'grass.near': 10, 'grass.mid': 24, 'grass.far': 60, 'grass.chunk': 8, 'grass.budget': 150000, 'grass.ssgi': 60000, 'grass.mode': 'overlay', 'grass.still': 700000, 'grass.keep': 'auto', 'grass.stillDensity': 1.3, 'grass.stillRange': 1.4, 'grass.margin': 2, 'grass.lens': true, 'grass.perFrame': 3, 'grass.rootShade': 0.38, 'grass.tipLight': 1.3, 'grass.tint': 0.8, 'grass.every': 2, 'grass.release': true, 'grass.details': 0.8, 'grass.wind': true,
      'trees.leaves': 0.85, 'trees.lod': true, 'trees.lod1': 35, 'trees.lod2': 100, 'trees.hide': 1500, 'trees.shadows': true, 'scatter.max': 250, 'curtain.samples': 10, 'steel.round': 24 },
    workstation: { 'path.texMB': 1024, 'path.gpuMB': 4096, 'grass.on': true, 'grass.traceRegion': 3000000, 'grass.traceMinPx': 1.2, 'path.maxTris': 3200000, 'path.treeNear': 25, 'path.treeFar': 90, 'path.treeHidden': true, 'path.treeShare': 0.45, 'path.treeLod': true, 'path.release': true, 'path.treeMatch': true, 'grass.traceMatch': true, 'grass.traceTrans': 0, 'grass.traceShadows': false, 'trees.traceTrans': 0.5, 'trees.traceAlbedo': 2.0, 'path.bvh': 'auto', 'path.bvhLeaf': 4, 'grass.path': 'overlay', 'grass.traceTris': 1600000, 'grass.traceLive': 0.35, 'grass.traceDensity': 1.6, 'grass.traceRange': 1.8, 'grass.traceMargin': 1.5, 'grass.traceRough': 0.85, 'shadow.cache': true, 'grass.mergeDetails': false, 'grass.packed': true, 'grass.bladesFar': 3, 'grass.split': 4, 'grass.split1': 2, 'grass.split2': 1, 'grass.curveNear': 7, 'grass.curveMid': 20, 'grass.curveFar': 20, 'grass.density': 520, 'grass.blades': 7, 'grass.height': 1, 'grass.near': 16, 'grass.mid': 40, 'grass.far': 110, 'grass.chunk': 8, 'grass.budget': 450000, 'grass.ssgi': 160000, 'grass.mode': 'overlay', 'grass.still': 2500000, 'grass.keep': 'auto', 'grass.stillDensity': 1.6, 'grass.stillRange': 1.6, 'grass.margin': 3, 'grass.lens': true, 'grass.perFrame': 4, 'grass.rootShade': 0.38, 'grass.tipLight': 1.3, 'grass.tint': 0.8, 'grass.every': 2, 'grass.release': true, 'grass.details': 1, 'grass.wind': true,
      'trees.leaves': 1.2, 'trees.lod': true, 'trees.lod1': 70, 'trees.lod2': 200, 'trees.hide': 3000, 'trees.shadows': true, 'scatter.max': 400, 'curtain.samples': 14, 'steel.round': 32 },
    ultra: { 'path.texMB': 1536, 'path.gpuMB': 8192, 'grass.on': true, 'grass.traceRegion': 4000000, 'grass.traceMinPx': 1.2, 'path.maxTris': 5000000, 'path.treeNear': 35, 'path.treeFar': 120, 'path.treeHidden': true, 'path.treeShare': 0.45, 'path.treeLod': true, 'path.release': true, 'path.treeMatch': true, 'grass.traceMatch': true, 'grass.traceTrans': 0, 'grass.traceShadows': false, 'trees.traceTrans': 0.5, 'trees.traceAlbedo': 2.0, 'path.bvh': 'auto', 'path.bvhLeaf': 4, 'grass.path': 'overlay', 'grass.traceTris': 2000000, 'grass.traceLive': 0.35, 'grass.traceDensity': 1.6, 'grass.traceRange': 1.8, 'grass.traceMargin': 1.5, 'grass.traceRough': 0.85, 'shadow.cache': true, 'grass.mergeDetails': false, 'grass.packed': true, 'grass.bladesFar': 3, 'grass.split': 4, 'grass.split1': 2, 'grass.split2': 1, 'grass.curveNear': 10, 'grass.curveMid': 30, 'grass.curveFar': 30, 'grass.density': 900, 'grass.blades': 9, 'grass.height': 1, 'grass.near': 24, 'grass.mid': 60, 'grass.far': 160, 'grass.chunk': 8, 'grass.budget': 1200000, 'grass.ssgi': 260000, 'grass.mode': 'overlay', 'grass.still': 5000000, 'grass.keep': 'auto', 'grass.stillDensity': 2, 'grass.stillRange': 2, 'grass.margin': 3, 'grass.lens': true, 'grass.perFrame': 6, 'grass.rootShade': 0.38, 'grass.tipLight': 1.3, 'grass.tint': 0.8, 'grass.every': 1.5, 'grass.release': true, 'grass.details': 1.3, 'grass.wind': true,
      'trees.leaves': 1.6, 'trees.lod': true, 'trees.lod1': 110, 'trees.lod2': 320, 'trees.hide': 5000, 'trees.shadows': true, 'scatter.max': 400, 'curtain.samples': 18, 'steel.round': 48 },
  };
  const NAMES = { minimal: 'Minimal · smoothest', phone: 'Phone · light', laptop: 'Laptop · balanced', workstation: 'Workstation · detailed', ultra: 'Ultra · the richest' };
  // interior lights in the live views (view3d.js lightBudget): how many REAL lights of each kind are drawn;
  // the rest stay glowing lamps, add to a soft fill and - spots - paint a glow card where they land
  const LIGHTS = {
    phone: { 'lights.spot': 16, 'lights.area': 4, 'lights.point': 8, 'lights.cards': true },
    laptop: { 'lights.spot': 24, 'lights.area': 8, 'lights.point': 16, 'lights.cards': true },
    workstation: { 'lights.spot': 32, 'lights.area': 12, 'lights.point': 32, 'lights.cards': true },
    ultra: { 'lights.spot': 64, 'lights.area': 32, 'lights.point': 64, 'lights.cards': true },
  };
  for (const t of Object.keys(LIGHTS)) Object.assign(TIERS[t], LIGHTS[t]);
  // the live view's pixels and what it does while the camera moves (scene.js, M5): pixel ratio and megapixel
  // caps, the resolution while moving (sharp again 200 ms after it stops) and the camera effects while moving:
  // 'off' (none until it stops), 'lite' (grading only - no AO, depth of field, bloom, glare), 'full'
  const SPEED = {
    phone: { 'view.maxDpr': 1.5, 'view.maxMP': 1.6, 'view.moveScale': 1, 'post.moving': 'full' },   // (2026-12-11, owner: nothing is lowered while the camera moves — every tier; the sliders stay)
    laptop: { 'view.maxDpr': 2, 'view.maxMP': 3.5, 'view.moveScale': 1, 'post.moving': 'full' },
    workstation: { 'view.maxDpr': 2, 'view.maxMP': 8, 'view.moveScale': 1, 'post.moving': 'full' },
    ultra: { 'view.maxDpr': 3, 'view.maxMP': 12, 'view.moveScale': 1, 'post.moving': 'full' },
  };
  for (const t of Object.keys(SPEED)) Object.assign(TIERS[t], SPEED[t]);
  // the idle view's animation (wind, water, insects: view3d.js renderBoard) at most this many frames a second; 0 = still
  for (const [t, f] of [['phone', 15], ['laptop', 20], ['workstation', 24], ['ultra', 30]]) TIERS[t]['view.animFps'] = f;
  // … with nothing changed for this long (s): 10 fps, then still until anything changes (0 = never)
  for (const t of Object.keys(TIERS)) Object.assign(TIERS[t], { 'view.idleSlowS': 60, 'view.idleFreezeS': 120 });
  // THE SKY per tier (owner 2026-11-26: "light on mobile, real on a PC that can handle it" — docs/ROADMAP-sky.md S4). Detail by the
  // device and the pixel (the march's steps follow a panorama pixel's footprint: screen-space), never by distance:
  //   clouds.volume  marched volumetric clouds (render/cloudvol.js) — off: the 2D layer stands in (the same clouds, same places);
  //                  ONE answer per device: the tracers follow the live view's choice
  //   clouds.steps · clouds.light  the live march's steps through the layer / towards the sun (finals: 96 · 6)
  //   sky.bg · sky.env  the live panorama's width as background / as the environment (PMREM) — finals: their own sizes
  //   cloud.mapN     the cloud-shadow map's texels (8 km; render/cloudshadow.js; the tracer's copy: 512)
  //   cloud.driftS   seconds between drift steps (render/cloudfield.js time(); 0 = the clouds stand still)
  //   rays.steps · rays.len  the GOD RAYS' march (render/airrays.js): steps a pixel (0 = none), metres into the sky
  //   rays.screenDist  (m, 1500) the SCREEN beams over a surface d m away × 1 − e^(−d / it): the sky gets them whole, the grass at one's feet none (render/livefx.js)
  //   sky.budgetMs   the live sky's redraw budget (render/skybudget.js): over it, the clouds step down — volume → 2D → none
  const SKY = {
    phone:       { 'clouds.volume': false, 'clouds.steps': 32, 'clouds.light': 3, 'sky.bg': 512,  'sky.env': 256, 'cloud.mapN': 256, 'cloud.driftS': 8, 'rays.steps': 0, 'rays.len': 10000, 'sky.budgetMs': 10 },
    laptop:      { 'clouds.volume': true,  'clouds.steps': 40, 'clouds.light': 4, 'sky.bg': 1024, 'sky.env': 512, 'cloud.mapN': 256, 'cloud.driftS': 4, 'rays.steps': 12, 'rays.len': 10000, 'sky.budgetMs': 22 },
    workstation: { 'clouds.volume': true,  'clouds.steps': 64, 'clouds.light': 6, 'sky.bg': 1024, 'sky.env': 512, 'cloud.mapN': 512, 'cloud.driftS': 2, 'rays.steps': 20, 'rays.len': 10000, 'sky.budgetMs': 40 },
    ultra:       { 'clouds.volume': true,  'clouds.steps': 96, 'clouds.light': 6, 'sky.bg': 2048, 'sky.env': 512, 'cloud.mapN': 512, 'cloud.driftS': 1, 'rays.steps': 28, 'rays.len': 10000, 'sky.budgetMs': 60 },
  };
  for (const t of Object.keys(SKY)) Object.assign(TIERS[t], SKY[t]);
  // SSGI while the camera moves (scene.js): 'fast' = the fast view carries the move, the GI starts when it stops; 'gi' = every step waits for a GI frame
  for (const t of Object.keys(TIERS)) TIERS[t]['ssgi.moving'] = 'fast';
  for (const t of Object.keys(TIERS)) TIERS[t]['view.shadows'] = true;
  // far trees as baked impostors (render/treeimpostor.js): switch distance (m), the crossfade band below it (× the distance), the view grid
  // (N × N), a frame's px, the baked shapes' memory (MB), the level photographed
  // (impDistCalm: the switch when no wind blows — closer, an impostor cannot sway; owner 2026-11-12)
  // (impCompress: the atlases in DXT5 — 1 byte a texel, render/impatlas.js; RGBA8 where the GPU has no s3tc (phones) — 2026-12-06,
  //  docs/ROADMAP-impostors.md: the valley's 24 shapes 465 → 115 MB of GPU memory, same frame time)
  // (phone / laptop since 2026-11-20 — the SMALL DEVICES' aggressive impostors: closer switches (20 / 45 m: a 14 m tree ~180 / ~80 px
  //  tall, its frames 64 / 80 px — slightly soft on a phone's dense screen), smaller frames, 2 shared pictures a species (trees.impShare)
  //  so the whole wood fits the budget; a workstation / ultra keeps every variant's own picture)
  // (phone 48 px a view, 64 MB since 2026-11-22: three 512² targets a shape — colour, normal, light-through, depth — were ~99 MB of an
  //  iPhone 11's memory on the cottage (render/memledger.js); a far tree on a phone is a few dozen pixels tall)
  // (ultra = the workstation's grid and switch since 2026-11-20: at 220 m and 16 × 16 a shape was 34 MB, the budget held ~44 shapes and a wood
  //  never reached its switch; at 140 m a 14 m tree is ~95 px tall — under a frame's 112 px, so its picture is still ~1:1)
  // NEVER MAGNIFIED (owner 2026-11-22: "impostors look pretty bad this near the camera — reserve them for far trees"): a plant becomes its
  // picture only once it is SMALLER on screen than one frame of it — a 14 m tree is px tall at 14 × 935 / px m in the 1080-px reference
  // view (treelod.js viewK scales it to the real screen and lens) — so phone 48 px → ~270 m (was 20 m: a palm 670 px tall drawn from 48);
  // near and middle distance are the polygonal levels. The same with no wind (impDistCalm was half: twice magnified).
  // (leafPrepass / nearFirst: the near leaf batches' depth-only pre-pass and nearest-first draw order (render/treeforest.js) — OFF on every
  //  tier: interleaved A/B in the valley read the same GPU time (17.6 / 17.6 ms; 15.9 / 15.7 ms) for +5–6 M triangles, docs/ROADMAP-impostors.md §8;
  //  kept as switches for fill-bound devices to try)
  for (const t of Object.keys(TIERS)) Object.assign(TIERS[t], { 'trees.leafPrepass': false, 'trees.nearFirst': false });
  const impAt = (px) => Math.round(14 * 935 / px);
  for (const [t, n, px, mb] of [['phone', 8, 48, 64], ['laptop', 10, 80, 384], ['workstation', 12, 112, 768], ['ultra', 12, 112, 1536]])
    Object.assign(TIERS[t], { 'trees.imp': true, 'trees.impBand': 0.2, 'trees.impGrid': n, 'trees.impMB': mb,   'trees.handPx': { phone: 160, laptop: 120, workstation: 100, ultra: 80 }[t], 'trees.midTris': { phone: 60000, laptop: 150000, workstation: 300000, ultra: 300000 }[t],   /* (2026-12-11 evening: with the reduced mesh between — 'trees.midPx' 500, 'trees.midTris' 90 000 — the impostor takes over small, where the lab finds it close to the tree) */ 'trees.impSS': t === 'phone' ? 1 : 2,   /* (R1 2026-12-11: the hand-over is a SIZE IN PIXELS, render/treelod.js handRef; owner the same day: "375 px is too much if the gpu has the budget" — a strong GPU keeps the geometry down to a smaller size (measured walking on the bench: 220 px = 44 M triangles, 41 fps · 300 px = 28 M, as fast as 375); impDist / impDistCalm / impRes left the tiers) */ 'trees.impCompress': true, 'trees.impCrop': true });           // the sun's shadow map in the live views (view3d.js)
  // imported models' automatic detail (render/clusterlod.js): on, and the error a copy may show (px) before it takes a lighter level
  for (const t of Object.keys(TIERS)) Object.assign(TIERS[t], { 'lod.clusters': true, 'lod.px': t === 'phone' ? 2 : 1, 'ssgi.lod': false });   // ssgi.lod: SSGI's live frames too — OFF by default: on Appletree it added ~18 s to SSGI's first frame (2026-11-10, measured), its stills / exports always full
  // screen-space reflections in the fast view (render/ssr.js): how many objects get them, how near, how glossy, how fine
  const SSR_T = {
    phone: { 'ssr.mode': 'off', 'ssr.max': 0, 'ssr.dist': 8, 'ssr.steps': 12, 'ssr.scale': 0.5 },
    laptop: { 'ssr.mode': 'auto', 'ssr.max': 3, 'ssr.dist': 15, 'ssr.steps': 16, 'ssr.scale': 0.5 },
    workstation: { 'ssr.mode': 'auto', 'ssr.max': 8, 'ssr.dist': 30, 'ssr.steps': 24, 'ssr.scale': 0.75 },
    ultra: { 'ssr.mode': 'auto', 'ssr.max': 20, 'ssr.dist': 60, 'ssr.steps': 32, 'ssr.scale': 1 },
  };
  for (const t of Object.keys(SSR_T)) Object.assign(TIERS[t], SSR_T[t], { 'ssr.rough': 0.45, 'ssr.minPx': 48 });
  // the Fast view's local reflections (render/localrefl.js): a cube map per nearest glossy object — how many, how fine, how near
  for (const [t, n, px] of [['phone', 1, 64], ['laptop', 2, 128], ['workstation', 4, 128], ['ultra', 8, 256]]) Object.assign(TIERS[t], { 'cube.max': n, 'cube.size': px, 'cube.dist': 30 });
  // bounce light in the Fast view (render/giview.js): probes at most, their spacing (m), rays a probe, bounces, triangles traced
  for (const [t, n, tr] of [['phone', 512, 100000], ['laptop', 1500, 200000], ['workstation', 3000, 300000], ['ultra', 4096, 400000]]) Object.assign(TIERS[t], { 'gi.max': n, 'gi.spacing': 1, 'gi.rays': 192, 'gi.bounces': 2, 'gi.tris': tr, 'gi.wait': 400, 'gi.lampSpacing': 0.5, 'gi.workers': 0, 'gi.localMargin': 1, 'gi.localMax': 0.6 });       // gi.workers: 0 = the cores less one
  // SPARSER on the lighter tiers (owner 2026-11-22: probe GI stays opt-in; where it is on, a phone / laptop pays less): rooms · rooms with
  // lamps · porches · the open air (m), rays a probe, bounces — the adaptive plan (render/probeplan.js) places them (minimal: the phone's)
  for (const [t, sp, lsp, md, rt, ry, bo] of [['phone', 1.5, 1, 3, 8, 96, 1], ['laptop', 1, 0.75, 2.5, 6, 160, 2], ['workstation', 1, 0.5, 2, 5, 192, 2], ['ultra', 0.75, 0.4, 2, 5, 256, 2]])
    Object.assign(TIERS[t], { 'gi.spacing': sp, 'gi.lampSpacing': lsp, 'gi.mediumSpacing': md, 'gi.rootSpacing': rt, 'gi.rays': ry, 'gi.bounces': bo });
  // … with lamps: rays a probe (an uplight's hot spot on the ceiling needs ~1,024 to read within 12 %: tests/test_probegi.js)
  for (const [t, r] of [['phone', 256], ['laptop', 512], ['workstation', 768], ['ultra', 1024]]) TIERS[t]['gi.lampRays'] = r;
  // the nearest water mirrors the scene in the Fast view (render/water.js mirror): its image's size × the view's
  for (const [t, k] of [['phone', 0], ['laptop', 0.35], ['workstation', 0.5], ['ultra', 0.75]]) TIERS[t]['water.mirror'] = k;
  for (const t of Object.keys(TIERS)) TIERS[t]['water.mirrorEvery'] = 2;   // (render/water.js mirror: a moving camera's mirror every 2nd frame)
  // the live view's big pictures: the 512 px versions only (js/texwebp.js — finals still get the full ones) on a phone: its memory is shared
  // with the GPU, a 2048 px map with mipmaps ~22 MB (2026-11-22, the owner's iPhone 11 crashed on the cottage)
  for (const t of Object.keys(TIERS)) TIERS[t]['tex.smallOnly'] = t === 'phone' || t === 'minimal';
  // a phone's plants (2026-11-22, iPhone 11): no finest level (trees.topLevel 1 — on a 390 px screen it is a few pixels), and no multi-draw
  // batches (their copies of every shape: ~165 MB on the cottage) — instancing draws the shared shapes as they are
  for (const t of Object.keys(TIERS)) { TIERS[t]['trees.topLevel'] = t === 'phone' || t === 'minimal' ? 1 : 0; TIERS[t]['trees.multiDraw'] = !(t === 'phone' || t === 'minimal'); }
  // … and no plant SOLIDS (the model's full-detail copies: every renderer draws plants from TreeLOD and drops them; bakes and elevations use them)
  for (const t of Object.keys(TIERS)) TIERS[t]['trees.solids'] = !(t === 'phone' || t === 'minimal');
  for (const t of Object.keys(TIERS)) TIERS[t]['water.refract'] = t !== 'phone';
  // motes + bubbles in the water (render/bubbles.js): one GPU cloud a view
  for (const [t, n] of [['phone', 600], ['minimal', 0], ['laptop', 2000], ['workstation', 3000], ['ultra', 4000]]) if (TIERS[t]) TIERS[t]['uw.particles'] = n;
  for (const [t, on, px] of [['phone', false, 64], ['minimal', false, 64], ['laptop', true, 128], ['workstation', true, 128], ['ultra', true, 256]]) if (TIERS[t]) Object.assign(TIERS[t], { 'uw.refract': on, 'uw.refractSize': px });
  for (const [t, k] of [['phone', 0.35], ['laptop', 0.5], ['workstation', 0.5], ['ultra', 0.75]]) TIERS[t]['water.refractScale'] = k;
  for (const t of Object.keys(TIERS)) TIERS[t]['water.refractOwn'] = true;
  for (const [t, px, mx, vv, ms] of [['phone', 16, 2, 90000, 2], ['laptop', 12, 3, 200000, 3], ['workstation', 9, 3, 350000, 3], ['ultra', 7, 3, 500000, 4]]) Object.assign(TIERS[t], { 'water.lod': true, 'water.oceanFinal': true, 'fish.count': t === 'phone' ? 0.4 : 1, 'water.lodPx': px, 'water.lodMax': mx, 'water.lodVerts': vv, 'water.lodMs': ms });   // (O3: the surface's tiles refine by on-screen size — render/waterlod.js)
  for (const [t, o, n] of [['phone', 'off', 128], ['laptop', 'off', 128], ['workstation', 'fft', 256], ['ultra', 'fft', 256]]) { TIERS[t]['water.ocean'] = o; TIERS[t]['water.oceanN'] = n; TIERS[t]['water.oceanHz'] = 30; TIERS[t]['water.chop'] = 1; }   // (the open sea as an FFT ocean: render/oceanfft.js)   // (the picture under the water: render/water.js refraction)                  // … and bends what lies under it (render/water.js)
  // … its caustic map's size (render/caustics.js: the light the moving surface focuses, for the bed's caustics and the shafts) — texels a side
  for (const [t, n] of [['phone', 256], ['laptop', 512], ['workstation', 768], ['ultra', 1024]]) TIERS[t]['water.caustics'] = n;
  // … and in the path tracer (render/pt/fromapp.js): off = finals at full detail; on = each instance its level for the final's camera
  for (const t of Object.keys(TIERS)) Object.assign(TIERS[t], { 'path.lod': false, 'path.lodPx': 0.5 });
  // … and how it is made (view3d.js applyShadows): filter 'pcfsoft' | 'pcf' | 'vsm' | 'basic'; map size (px, ≤ the GPU's limit); softness = the filter radius in
  // texels (0 = from the sun's own size: the penumbra a ~3 m occluder casts, sky.js shadowRadius; PCF and VSM only — PCF soft ignores it, a three.js rule);
  // bias / normal bias against acne and peter-panning; fit = the shadow frustum hugs the model's bounding sphere (twice the texels of the loose box)
  const SHADOWS = { phone: 1024, laptop: 2048, workstation: 4096, ultra: 4096 };
  for (const t of Object.keys(TIERS)) TIERS[t]['water.dense'] = !(t === 'phone' || t === 'minimal');
  // (the surf solver's grid at most, cells a side — render/watersim.js: ≤ 4 m a cell on a big sea; 1024² = ~1 M cells, ~16 MB of state)
  for (const t of Object.keys(TIERS)) TIERS[t]['water.simN'] = t === 'ultra' ? 1024 : t === 'workstation' ? 512 : 256;   // the water's dense mesh: its waves can displace it (view switch: Live › Fast view › Water displacement)
  for (const t of Object.keys(TIERS)) Object.assign(TIERS[t], { 'shadow.type': 'pcfsoft', 'shadow.size': SHADOWS[t] || 2048, 'shadow.radius': 0, 'shadow.bias': -0.0004, 'shadow.normalBias': 0.02, 'shadow.fit': true });
  // Gaussian splats (render/splatview.js): lit by the scene, casting / receiving the sun's shadows, the occlusion bake
  for (const t of Object.keys(TIERS)) Object.assign(TIERS[t], { 'splat.light': true, 'splat.shadows': t !== 'phone', 'splat.receive': true, 'splat.ao': true,
    'splat.proxy': { phone: 15000, laptop: 40000, workstation: 80000, ultra: 150000 }[t] });         // the finals' stand-in solids (splatfx.js)
  // THE 2026-11-20 SYSTEMS by tier (the beach cottage's performance passes): the fog volume's slices and shadow taps, the tree shape caches
  // (entries) and the cluster cache (MB) sized to the device's memory, LiveFX's MSAA (the main pass's; off on a phone — its pixels are
  // small), the details worker, the grass super-chunks and the woods' impostors on everywhere (fewer draws and less work on the page help a
  // phone most)
  // (lod.cutMs: how often a moving camera re-tests the terrain's clusters — the test is ~4 ms on a laptop's CPU; a slower device re-tests less)
  for (const [t, fs, ft, geo, lodMB, msaa, cutMs] of [['phone', 12, 2, 600, 96, 0, 250], ['laptop', 20, 4, 1200, 192, 2, 150], ['workstation', 32, 6, 2400, 384, 4, 80], ['ultra', 32, 6, 2400, 384, 4, 60]])
    Object.assign(TIERS[t], { 'trees.impShare': { phone: 2, laptop: 2, workstation: 0, ultra: 0 }[t], 'lod.cutMs': cutMs, 'scene.modelCheckMs': t === 'phone' ? 500 : 120, 'terrain.trisK': { phone: 0.35, laptop: 0.6, workstation: 1, ultra: 1 }[t], 'fog.slices': fs, 'fog.taps': ft, 'trees.geoCache': geo, 'trees.shapeCache': { phone: 160, laptop: 240, workstation: 640, ultra: 640 }[t], 'shadow.near': t !== 'phone', 'shadow.nearSize': { phone: 1024, laptop: 2048, workstation: 4096, ultra: 4096 }[t], 'shadow.nearInnerSize': { phone: 512, laptop: 1024, workstation: 2048, ultra: 2048 }[t], 'shadow.nearStill': true, 'shadow.nearStillScale': 0.5, 'shadow.nearOuterSkip': true, 'trees.shadowLevel': 2, 'lod.cacheMB': lodMB, 'livefx.msaa': msaa, 'grass.worker': true, 'grass.blocks': true, 'trees.batchImpostors': true, 'cube.facesPerFrame': 1 });
  // MINIMAL: the lowest tier, for invitees on weak phones and old PCs (render/perfauto.js picks it, or steps down to it while they walk):
  // no grass, a few trees without shadows, six real spotlights, 0.8 MP and no sun shadow map
  TIERS.minimal = Object.assign({}, TIERS.phone, {
    'trees.freeShapes': false, 'grass.on': false, 'grass.wind': false, 'trees.leaves': 0.3, 'trees.lod1': 8, 'trees.lod2': 24, 'trees.hide': 600, 'trees.shadows': false, 'trees.impMB': 64, 'scatter.max': 40, 'curtain.samples': 4, 'steel.round': 8,
    'lights.spot': 6, 'lights.area': 0, 'lights.point': 4, 'lights.cards': true,
    'view.maxDpr': 1, 'view.maxMP': 0.8, 'view.moveScale': 1, 'post.moving': 'full', 'view.shadows': true, 'shadow.size': 1024,
    'splat.shadows': false, 'splat.receive': false, 'splat.ao': false, 'splat.proxy': 0,
    'ssr.mode': 'off', 'ssr.max': 0, 'cube.max': 0, 'water.mirror': 0, 'water.refract': false,
    'fog.slices': 8, 'fog.taps': 1, 'trees.geoCache': 400, 'trees.shapeCache': 160, 'shadow.near': false, 'shadow.nearSize': 1024, 'shadow.nearInnerSize': 512, 'lod.cacheMB': 64, 'livefx.on': true, 'lod.cutMs': 400, 'scene.modelCheckMs': 500, 'terrain.trisK': 0.25, 'trees.impShare': 1, 'livefx.msaa': 0,     // (AO + contact shadows kept, single-sampled: ~7 MB at 0.8 MP)
  });

  // A first guess at the device: phones and tablets are 'phone'; a discrete / big GPU is 'workstation'
  let detected = null;
  function detect() { return detected || (detected = detect0()); }
  function detect0() {
    const mobile = root.Perf ? !!root.Perf.MOBILE : /Android|iPhone|iPad|Mobile/i.test((root.navigator && navigator.userAgent) || '');
    if (mobile) return 'phone';
    let gpu = '';
    try { const c = document.createElement('canvas'), gl = c.getContext('webgl'), d = gl && gl.getExtension('WEBGL_debug_renderer_info'); gpu = d ? String(gl.getParameter(d.UNMASKED_RENDERER_WEBGL)) : ''; const lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } catch (e) {}
    const mem = (root.navigator && navigator.deviceMemory) || 8, cores = (root.navigator && navigator.hardwareConcurrency) || 4;
    if (/RTX\s*(40|50)[0-9]{2}|RTX\s*A[4-6]000|Radeon RX 7[89]|Apple M[1-4] (Max|Ultra)/i.test(gpu)) return 'ultra';
    if (/RTX|GTX 1[06-9]|Radeon RX|Radeon Pro|Apple M[1-4] Pro|Arc A7/i.test(gpu) || (mem >= 16 && cores >= 12)) return 'workstation';
    return 'laptop';
  }

  // minimal: the 2D layer, small panoramas, still clouds, no cloud shadows
  Object.assign(TIERS.minimal, { 'clouds.volume': false, 'clouds.steps': 24, 'clouds.light': 3, 'sky.bg': 512, 'sky.env': 256, 'cloud.mapN': 128, 'cloud.driftS': 0, 'cloud.shadows': false, 'rays.steps': 0, 'rays.len': 2000, 'sky.budgetMs': 8 });

  let st = { tier: null, over: {} }, rt = null;                 // rt: a tier for this session only (perfauto.js), never saved
  try { st = Object.assign(st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
  if (!TIERS[st.tier]) { st.tier = detect(); save0(); }
  function save0() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
  const listeners = [];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  function get(k) {
    // grass: the view's preset / the device's Auto / a final first (render/grassprefs.js), then the tier
    if (root.GrassPrefs) { const g = root.GrassPrefs.over(k); if (g !== undefined) return g; }
    return rt ? TIERS[rt][k] : st.over[k] != null ? st.over[k] : TIERS[st.tier][k];
  }
  // A tier for this session only (the invitee's Auto / Smooth / Balanced / Best: perfauto.js); null gives the device's own back.
  function setRuntime(tier) {
    const t = tier && TIERS[tier] ? tier : null;
    if (t === rt) return;
    rt = t;
    for (const fn of listeners) { try { fn({ tier: t }); } catch (e) {} }
    if (root.View3D && root.View3D.invalidate) root.View3D.invalidate();
    if (root.RenderSSGI && root.RenderSSGI.reset) root.RenderSSGI.reset();
    if (root.App && root.App.afterChange) root.App.afterChange();
    if (root.Scene) root.Scene.requestRender();
  }
  function set(patch) {
    for (const k of Object.keys(patch)) {
      if (k === 'tier') { if (TIERS[patch.tier]) { st.tier = patch.tier; st.over = {}; } continue; }
      if (patch[k] == null || patch[k] === TIERS[st.tier][k]) delete st.over[k]; else st.over[k] = patch[k];
    }
    save();
    for (const fn of listeners) { try { fn(patch); } catch (e) {} }
    // what the systems generate changed: the model's solids, the live views, SSGI
    if (root.View3D && root.View3D.invalidate) root.View3D.invalidate();
    if (root.RenderSSGI && root.RenderSSGI.reset) root.RenderSSGI.reset();
    if (root.App && root.App.afterChange) root.App.afterChange();
    if (root.Scene) root.Scene.requestRender();
  }
  // sliders: the systems regenerate once the hand rests (a tree forest is not rebuilt per pixel of drag)
  let pend = {}, timer = 0;
  function setSoon(patch) { Object.assign(pend, patch); clearTimeout(timer); timer = setTimeout(() => { const p = pend; pend = {}; set(p); }, 280); }
  const all = () => (rt ? Object.assign({}, TIERS[rt]) : Object.assign({}, TIERS[st.tier], st.over));
  const sig = () => (rt ? 'rt:' + rt : st.tier + JSON.stringify(st.over)) + (root.GrassPrefs ? root.GrassPrefs.sig() : '');

  // ── the Live / Render panels' sections ───────────────────────────────────────
  /* options(K, { part, renderer }) — drawn with RenderPanel's kit:
   *   part 'live'  (Live panel) the tier, then what most people move per system; the expert knobs in
   *                folds (K.fold). "Grass in SSGI" only while the view is SSGI.
   *   part 'trace' (Render panel, inside its Advanced fold) the traced blades' own knobs. */
  function options(K, o) {
    o = o || {};
    const fold = (Kx, t) => (Kx.fold ? Kx.fold(t) : Kx);
    // every knob: ↺ back to the tier's value when moved by hand (the override is dropped)
    const back = (Kx, r, k) => (Kx.resettable ? Kx.resettable(r, () => st.over[k] == null && pend[k] === undefined, () => set({ [k]: null })) : r);
    const n = (Kx, label, k, min, max, step, fmt) => back(Kx, Kx.slider(label, min, max, step, () => get(k), (v) => setSoon({ [k]: v }), fmt || ((v) => String(v))), k);
    const c = (Kx, label, k) => back(Kx, Kx.check(label, () => get(k), (v) => set({ [k]: v })), k);
    const m = (v) => v + ' m';
    // the dense still blades drawn over SSGI / path-traced frames (GrassOverlay)
    const overlay = (Kx) => {
      n(Kx, 'Overlay: most tufts', 'grass.still', 20000, 12000000, 20000, (v) => (v / 1e6).toFixed(2) + ' M');
      n(Kx, 'Overlay: density ×', 'grass.stillDensity', 0.5, 4, 0.1, (v) => v.toFixed(1));
      n(Kx, 'Overlay: detail ×', 'grass.stillRange', 0.5, 4, 0.1, (v) => v.toFixed(1));
      n(Kx, 'Overlay: shade at the root', 'grass.rootShade', 0.2, 1.2, 0.05, (v) => v.toFixed(2));
      n(Kx, 'Overlay: light at the tip', 'grass.tipLight', 0.8, 1.8, 0.05, (v) => v.toFixed(2));
      n(Kx, 'Overlay: blade colour', 'grass.tint', 0, 1, 0.05, (v) => v.toFixed(2));
    };
    if (o.part === 'trace') {
      c(K, 'Automatic detail in finals (lighter far objects)', 'path.lod');
      if (get('path.lod')) n(K, 'Automatic detail: error allowed', 'path.lodPx', 0.1, 4, 0.1, (v) => v.toFixed(1) + ' px');
      n(K, 'Traced grass: density ×', 'grass.traceDensity', 0.5, 4, 0.1, (v) => v.toFixed(1));
      n(K, 'Traced grass: margin outside the view', 'grass.traceMargin', 0, 10, 0.5, m);
      n(K, 'Traced grass: blade gloss (roughness)', 'grass.traceRough', 0.15, 1, 0.01, (v) => v.toFixed(2));
      c(K, 'Free the blades after a still', 'grass.release');
      if (get('grass.path') === 'overlay') { n(K, 'Overlay grass: redraw every', 'grass.every', 0.5, 10, 0.5, (v) => v + ' s'); overlay(K); }
      return;
    }
    K.group('Systems', 'device');
    K.select('Quality', Object.keys(TIERS).map((t) => [t, NAMES[t] + (t === st.tier && Object.keys(st.over).length ? ' · custom' : '')]), () => st.tier, (v) => set({ tier: v }));
    K.hint('Detected: ' + NAMES[detect()] + '. Saved for this device only; the path tracer and bakes have their own detail (Render).');
    K.group('Speed', 'device');
    n(K, 'Sharpness at most (pixel ratio)', 'view.maxDpr', 1, 3, 0.25, (v) => v.toFixed(2) + '×');
    n(K, 'Pixels at most', 'view.maxMP', 0.5, 16, 0.1, (v) => v.toFixed(1) + ' MP');
    c(K, 'Sun shadows in the live views', 'view.shadows');
    c(K, 'Dense water mesh (waves can displace it)', 'water.dense');
    c(K, 'Automatic detail (meshes, imported models, trees, terrain)', 'lod.clusters');
    if (get('lod.clusters') !== false) n(K, 'Automatic detail: error allowed', 'lod.px', 0.25, 8, 0.25, (v) => v + ' px');
    if (get('lod.clusters') !== false) c(K, 'Automatic detail in SSGI too (slower to start; stills and exports stay full)', 'ssgi.lod');
    if (get('view.shadows') !== false) {
      const sf = fold(K, 'Shadow quality');
      back(sf, sf.select('Shadow filter', [['pcfsoft', 'PCF soft — smooth (default)'], ['pcf', 'PCF — softness adjustable'], ['vsm', 'VSM — very soft, can leak light'], ['basic', 'Hard — no filtering']], () => get('shadow.type'), (v) => set({ 'shadow.type': v })), 'shadow.type');
      back(sf, sf.select('Shadow map size', [['1024', '1024 px'], ['2048', '2048 px'], ['4096', '4096 px'], ['8192', '8192 px (heavy)']], () => String(get('shadow.size')), (v) => set({ 'shadow.size': +v })), 'shadow.size');
      n(sf, 'Softness (PCF / VSM)', 'shadow.radius', 0, 12, 0.5, (v) => (v === 0 ? 'automatic (the sun\'s size)' : v.toFixed(1) + ' px'));
      n(sf, 'Bias', 'shadow.bias', -0.003, 0, 0.0001, (v) => v.toFixed(4));
      n(sf, 'Normal bias', 'shadow.normalBias', 0, 0.1, 0.005, (v) => v.toFixed(3));
      c(sf, 'Fit the shadow map tightly to the model', 'shadow.fit');
      sf.hint('PCF soft (three.js\'s default) filters a fixed few texels and ignores Softness: jagged edges on a big scene. For crisp, even shadows raise the map size and fit it; for a real penumbra take PCF (or VSM) and leave Softness on automatic. Bias lifts shadow acne (speckles) — the normal bias does it without detaching the shadow from its object.');
    }
    n(K, 'Bounce light (Fast): probes at most', 'gi.max', 64, 4096, 64);
    n(K, 'Bounce light: probe spacing', 'gi.spacing', 0.5, 4, 0.25, (v) => v + ' m');
    n(K, 'Bounce light: probe spacing with lamps', 'gi.lampSpacing', 0.25, 2, 0.25, (v) => v + ' m');
    n(K, 'Bounce light: rays a probe with lamps', 'gi.lampRays', 128, 2048, 64);
    n(K, 'Bounce light: workers tracing (0 = automatic)', 'gi.workers', 0, 16, 1, (v) => (+v ? v : 'automatic'));
    n(K, 'Bounce light after an edit: probes traced again around it', 'gi.localMargin', 0, 4, 1, (v) => v + (v === 1 ? ' cell' : ' cells'));
    n(K, 'Bounce light: re-trace everything when an edit reaches', 'gi.localMax', 0, 1, 0.05, (v) => Math.round(v * 100) + ' % of the probes');
    n(K, 'Local reflections (Fast): objects at most', 'cube.max', 0, 16, 1);
    c(K, 'Water bends what lies under it (Fast)', 'water.refract');
    c(K, 'Under water: what stands above, through the surface (cube map)', 'uw.refract');
    c(K, 'Water takes its own picture under it (faster; off = the renderer’s pass)', 'water.refractOwn');
    n(K, 'Water: size of the picture under it', 'water.refractScale', 0.25, 1, 0.05, (v) => Math.round(v * 100) + ' %');
    n(K, 'Water mirrors the scene (Fast): image size', 'water.mirror', 0, 1, 0.05, (v) => (v > 0 ? Math.round(v * 100) + ' %' : 'off — the sky only'));
    c(K, 'Water mirror shows the grass blades (costly — otherwise the terrain turf stands in)', 'water.mirrorGrass');
    n(K, 'Water mirror redrawn every … frames while the camera moves (1 = every frame)', 'water.mirrorEvery', 1, 4, 1, (v) => (v > 1 ? 'every ' + v : 'every frame'));
    c(K, 'Big textures at 512 px in the view (light on memory; finals still use the full ones)', 'tex.smallOnly');
    n(K, 'Trees: finest level made (0 = full detail, 1 = one lighter — light on memory)', 'trees.topLevel', 0, 2, 1);
    c(K, 'Trees: one draw per material (multi-draw; copies every shape once — off on phones)', 'trees.multiDraw');
    if (get('cube.max') > 0) back(K, K.select('Local reflections: cube size', [['64', '64 px'], ['128', '128 px'], ['256', '256 px'], ['512', '512 px (heavy)']], () => String(get('cube.size')), (v) => set({ 'cube.size': +v })), 'cube.size');
    back(K, K.select('Reflections in SSGI', [['auto', 'Auto — the nearest glossy objects'], ['all', 'Every glossy object'], ['off', 'Off — sky and probes only']], () => get('ssr.mode'), (v) => set({ 'ssr.mode': v })), 'ssr.mode');
    if (get('ssr.mode') !== 'off') {
      const rf = fold(K, 'Reflections: which objects, how fine');
      if (get('ssr.mode') === 'auto') { n(rf, 'Objects at most', 'ssr.max', 0, 64, 1); n(rf, 'At least on screen', 'ssr.minPx', 0, 400, 4, (v) => v + ' px'); }
      n(rf, 'Glossy up to roughness', 'ssr.rough', 0.05, 1, 0.05, (v) => v.toFixed(2));
      n(rf, 'Ray steps', 'ssr.steps', 4, 64, 1);
      n(rf, 'Resolution', 'ssr.scale', 0.25, 1, 0.05, (v) => Math.round(v * 100) + ' %');
      rf.hint('Screen-space reflections in SSGI (the Fast view keeps the sky and the probes). Each object and material can say Always or Never (Properties › Transform › Reflections, Material editor › Reflections); only glossy surfaces ever get them.');
    }
    n(K, 'Resolution while moving', 'view.moveScale', 0.3, 1, 0.05, (v) => Math.round(v * 100) + ' %');
    n(K, 'Wind and water animation', 'view.animFps', 0, 60, 1, (v) => (+v ? v + ' fps' : 'still'));
    n(K, 'Idle: slower animation after', 'view.idleSlowS', 0, 600, 10, (v) => (+v ? (v >= 60 ? (v / 60).toFixed(v % 60 ? 1 : 0) + ' min' : v + ' s') : 'never'));
    n(K, 'Idle: animation stops after', 'view.idleFreezeS', 0, 1200, 10, (v) => (+v ? (v >= 60 ? (v / 60).toFixed(v % 60 ? 1 : 0) + ' min' : v + ' s') : 'never'));
    back(K, K.select('Camera effects while moving', [['off', 'Off until it stops'], ['lite', 'Colour only (no AO, blur, bloom)'], ['full', 'All']], () => get('post.moving'), (v) => set({ 'post.moving': v })), 'post.moving');
    back(K, K.select('SSGI while moving', [['fast', 'Fast view, GI when it stops'], ['gi', 'GI on every step (slow)']], () => get('ssgi.moving'), (v) => set({ 'ssgi.moving': v })), 'ssgi.moving');
    K.hint('By default a moving view is drawn exactly as a still one. Lower these only on a device that cannot keep up: fewer pixels and lighter effects while you orbit or walk, one sharp frame 200 ms after you stop.');
    K.group('Interior lights', 'device');
    n(K, 'Real spotlights at most', 'lights.spot', 0, 64, 1);
    n(K, 'Real area / tube lights at most', 'lights.area', 0, 32, 1);
    n(K, 'Real point lights at most', 'lights.point', 0, 64, 1);
    c(K, 'Glow cards for the other spots', 'lights.cards');
    K.hint('The live views draw for real every light whose light reaches what the camera sees (even a far wall’s uplights); only lights that light nothing in the picture are left out — they glow, add a soft fill and (spots) paint where they land. Camera panel › Area › Only the venue around the camera leaves the other venues out altogether. Finals and bakes always use every light.');
    // how MUCH grass is the view's preset (render/grassprefs.js: Live › Grass, Render › Grass) and a lawn's own Rendering;
    // what is left here is how this device carries it
    K.group('Grass', 'device');
    K.hint('How much grass: Live › Grass and Render › Grass (Auto measures this device); a lawn fine-tunes its own in Properties › Rendering.');
    const G = fold(K, 'Advanced: grass culling and memory');
    c(G, 'Placed on the GPU (no per-tuft work on the CPU)', 'grass.gpu');
    n(G, 'Chunk (culled as one)', 'grass.chunk', 2, 32, 1, m);
    n(G, 'Cull cells per chunk, near', 'grass.split', 1, 8, 1, (v) => v + '×' + v);
    n(G, 'Cull cells per chunk, mid', 'grass.split1', 1, 8, 1, (v) => v + '×' + v);
    n(G, 'Cull cells per chunk, far', 'grass.split2', 1, 8, 1, (v) => v + '×' + v);
    n(G, 'Smallest cull cell', 'grass.cellMin', 500, 12000, 500, (v) => (v / 1000) + ' m');
    n(G, 'Chunks built per frame', 'grass.perFrame', 1, 16, 1);
    n(G, 'Building time a frame', 'grass.frameMs', 2, 30, 1, (v) => v + ' ms');
    n(G, 'Terrain map: largest side', 'grass.fieldMax', 256, 4096, 256, (v) => v + ' texels');
    if (root.GrassPrefs && G.button) G.button('Measure grass Auto again', () => { root.GrassPrefs.resetLearned(); if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); })
      .title = 'Forget what the grass Auto learned on this device (it goes one step lighter when the moving view stays slow)';
    n(G, 'Frustum margin', 'grass.margin', 0, 20, 0.5, m);
    c(G, 'Keep chunks out of view (fast turns, more memory)', 'grass.keep');
    // (off in every tier since 2026-11-20: merged, the cottage's details were 658 MB — the super-chunks, render/grassblocks.js, save the draws)
    c(G, 'One mesh per chunk for the details (more memory)', 'grass.mergeDetails');
    c(G, 'Packed blade vertices (faster, same look)', 'grass.packed');
    // what the grass costs right now (the fast view's camera)
    if (root.GRASS && root.THREE) { const gs = root.GRASS.stats(root.THREE); K.hint('Now: ' + (gs.inView || 0) + ' chunks in view of ' + (gs.chunks || 0) + ' near · ' + (gs.built || 0) + ' built · ' + ((gs.tufts || 0) / 1000).toFixed(0) + ' k tufts' + (gs.frac && gs.frac < 1 ? ' · thinned to ' + Math.round(gs.frac * 100) + ' %' : '') + (root.GrassOverlay && root.GrassOverlay.lastMs ? ' · last overlay ' + Math.round(root.GrassOverlay.lastMs) + ' ms' : '')); }
    if (o.renderer === 'ssgi') {
      K.group('Grass in SSGI', 'device');
      K.select('Grass', [['overlay', 'Overlay — dense, lit by the frame'], ['gi', 'In the GI — fewer blades (SSGI only)'], ['off', 'Off — the turf only']], () => get('grass.mode'), (v) => set({ 'grass.mode': v }));
      K.hint('Overlay: SSGI / the path tracer light the turf; the blades are drawn over it and take the light, shadows and bounce of the ground under each root. Not in the GI itself: a blade lights nothing else.');
      const O = fold(K, 'Advanced: overlay blades');
      overlay(O);
      n(O, 'Most tufts in SSGI (GI mode)', 'grass.ssgi', 5000, 1000000, 5000, (v) => (v / 1000).toFixed(0) + ' k');
    }
    K.group('Gaussian splats', 'device');
    c(K, 'Lit by the scene (sun, sky, lamps)', 'splat.light');
    c(K, 'Cast shadows (also on themselves)', 'splat.shadows');
    c(K, 'Receive the sun’s shadows', 'splat.receive');
    c(K, 'Self-occlusion bake', 'splat.ao');
    n(K, 'Stand-in solids for finals (shadows in path / SSGI)', 'splat.proxy', 0, 300000, 5000, (v) => (v / 1000).toFixed(0) + ' k');
    K.hint('For every splat model on this device. Each model has its own amounts in Properties (Lighting, Self-occlusion, Sky colour…).');
    K.group('Trees', 'device');
    n(K, 'Leaves ×', 'trees.leaves', 0.2, 2.5, 0.05, (v) => v.toFixed(2));
    c(K, 'Lighter trees when small on screen (LOD)', 'trees.lod');
    c(K, 'Trees cast shadows (live views)', 'trees.shadows');
    // (no distance sliders: a tree's detail follows its size on screen — render/treelod.js viewK; owner 2026-11-12)
    c(K, 'Far trees as impostors (one baked card each)', 'trees.imp');
    c(K, 'Far trees: compressed pictures (DXT5 where the GPU reads it — a quarter of the memory)', 'trees.impCompress');
    c(K, 'Near leaves: depth pass first (each leaf pixel shaded once — try where leaves are slow)', 'trees.leafPrepass');
    c(K, 'Near trees drawn nearest first', 'trees.nearFirst');
    K.group('Other systems', 'device');
    n(K, 'Most plants per scatter', 'scatter.max', 10, 1000, 10);
    n(K, 'Curtain: samples per pleat', 'curtain.samples', 4, 24, 1);
    n(K, 'Round steel: segments', 'steel.round', 8, 64, 4);
    c(K, 'Keep the sun shadow map while nothing moves', 'shadow.cache');
    K.button('Reset to ' + NAMES[st.tier], () => { st.over = {}; set({}); });
  }

  root.Quality = { TIERS, NAMES, detect, get, set, setRuntime, all, sig, options, on: (fn) => listeners.push(fn), get tier() { return rt || st.tier; }, get runtime() { return rt; } };
})(typeof window !== 'undefined' ? window : globalThis);
