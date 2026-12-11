/* ─── render/grassprefs.js — how much grass a view draws: the presets (Auto · Off · Light · Balanced · Dense), the device's Auto, a lawn's Custom. window.GrassPrefs
 *
 *   ONE place decides every 'grass.*' value: Quality.get asks over(key) first (render/quality.js), so the live grass, the
 *   overlay, the traced blades, SSGI and the path scene all obey it with no code of their own. In order:
 *     1  the view's preset — view.grass = { live, render }: 'auto' (default) | 'off' | 'light' | 'balanced' | 'dense'
 *        live   = the viewport (Fast): density, blades, rings, budget, details, wind
 *        render = the finals (SSGI, path tracer): traced or overlay blades, the still's density / rings, the traced ×
 *        (scope: 'render' while the view shows SSGI / path or a final is being made — use(view, scope) says which)
 *     2  Auto: the DEVICE, measured (render/perfauto.js classify: a tiny GPU test + memory, cores, phone, GPU name; cached
 *        30 days) — minimal → Off · phone → Light · laptop → Balanced · a strong GPU → Dense — then the governor: while the
 *        camera moves the live view's frame interval is measured (frame()); slower than ~38 fps for 3 runs of 30 frames in which
 *        no grass was built (a rebuild / warm-up is no measure) → one preset
 *        lighter, kept for this device ('ex3d.grassAuto'), never below Light by itself (a phone that cannot carry Light got Off)
 *     3  the device tier (render/quality.js) for everything else: budgets, memory, culling — Preferences › Quality
 *   A lawn's own Rendering (model/lawn.js: renderMode 'auto' | 'custom'; rDensity, rDistance, rHeight, rDetails, rFinalDensity,
 *   rFinalDistance) multiplies on top, lawn by lawn: lawnK(lw, what) — render/grass.js applies it.
 *   panel(K, board, 'live' | 'render', edit): the one Grass row of the Live and Render panels.
 *   A final (render/output.js) pins the render scope for its whole run: final(view, true) … final(null, false).
 */
(function (root) {
  'use strict';
  const NAMES = [['auto', 'Auto'], ['off', 'Off'], ['cards', 'Billboards'], ['light', 'Light'], ['balanced', 'Balanced'], ['dense', 'Dense']];
  const LIVE_KEYS = ['grass.on', 'grass.density', 'grass.blades', 'grass.bladesFar', 'grass.near', 'grass.mid', 'grass.far', 'grass.budget', 'grass.details', 'grass.curveNear', 'grass.curveMid', 'grass.curveFar', 'grass.wind'];
  // the live presets ARE the device tiers' grass rows (one truth): Light = phone, Balanced = laptop, Dense = ultra
  const ROW = { cards: 'phone', light: 'phone', balanced: 'laptop', dense: 'ultra' };
  // BILLBOARDS: the phone row, every tuft place a camera-facing card (render/grasscards.js draws them at runtime from the blade settings)
  // — and DENSER than the blades could afford (a card is 2 triangles): one card a tuft place (cover 1, not 2.5), more blades a card
  const CARDS = { 'grass.cardsOnly': true, 'grass.wind': false, 'grass.cardCover': 1, 'grass.cardBlades': 40 };
  const RENDER = {
    off: { 'grass.on': false },
    light: { 'grass.path': 'overlay', 'grass.still': 700000, 'grass.stillDensity': 1, 'grass.stillRange': 1.2, 'grass.traceDensity': 1, 'grass.traceRange': 1.2 },
    balanced: { 'grass.path': 'overlay', 'grass.still': 2500000, 'grass.stillDensity': 1.3, 'grass.stillRange': 1.6, 'grass.traceDensity': 1.6, 'grass.traceRange': 1.8 },
    dense: { 'grass.path': 'geometry', 'grass.still': 5000000, 'grass.stillDensity': 2, 'grass.stillRange': 2, 'grass.traceDensity': 2.2, 'grass.traceRange': 2.4 },
  };
  const ORDER = ['off', 'cards', 'light', 'balanced', 'dense'];
  const AKEY = 'ex3d.grassAuto2';                              // (2: forgets the false step-downs a background tab caused)
  const read = () => { try { return JSON.parse(localStorage.getItem(AKEY) || 'null'); } catch (e) { return null; } };
  const write = (v) => { try { localStorage.setItem(AKEY, JSON.stringify(v)); } catch (e) {} };

  let view = null, scope = 'live', device = null, learned = read(), epoch = 0, pin = null;
  // what this device carries (measured once, cached by PerfAuto) → a preset; the governor's steps down come off it
  function deviceOf() {
    if (device) return device;
    const P = root.PerfAuto, c = P && P.device ? P.device() : { tier: root.Quality ? root.Quality.detect() : 'laptop', why: 'a first guess' };
    // owner 2026-10-30: a device the editor takes for an ULTRA or WORKSTATION (render/quality.js tier: detected, or chosen in Preferences)
    // STARTS on Dense, whatever the quick GPU test said — and every session starts there again (a step down is for this session only)
    const qt = root.Quality ? root.Quality.tier : null, strong = qt === 'ultra' || qt === 'workstation';
    const base = strong ? 'dense' : c.tier === 'minimal' ? 'off' : c.tier === 'phone' ? 'cards' : c.tier === 'laptop' ? 'balanced' : 'dense';      // (phones: billboards)
    device = { base, why: strong ? 'a ' + qt + ' device' : c.why, gpu: c.gpu || '', strong };
    if (learned && (learned.gpu !== device.gpu || strong)) learned = null;        // another GPU: start fresh · a strong device: from Dense each session
    return device;
  }
  // THE GOVERNOR IS OFF (owner 2026-12-11: "no legacy system can survive" — nothing lowers the view by itself, on any device): Auto is the
  // device's preset, never a learned step down. Quality 'auto.grassGov' true = the old measuring governor.
  const govOn = () => !!(root.Quality && root.Quality.get && root.Quality.get('auto.grassGov') === true);
  function autoPreset() {
    const P = root.PerfAuto;
    // an invitee (render/perfauto.js runs the session): its tier decides, as it does for everything else
    if (P && P.active && P.tier) return P.tier === 'minimal' ? 'off' : P.tier === 'phone' ? 'cards' : P.tier === 'laptop' ? 'balanced' : 'dense';
    const d = deviceOf(), i = ORDER.indexOf(d.base), down = govOn() && learned ? learned.down || 0 : 0;
    return d.base === 'off' ? 'off' : ORDER[Math.max(1, i - down)];       // (never below Billboards by itself)
  }
  const presetOf = (v, sc) => { const g = (v && v.grass) || {}, p = g[sc] || 'auto'; return p === 'auto' ? autoPreset() : p; };
  // Quality.get's first word on a grass key (undefined = the device tier's value)
  function over(k) {
    if (k.charCodeAt(0) !== 103 || k.indexOf('grass.') !== 0) return undefined;
    const v = pin || view, live = presetOf(v, 'live');
    if (pin || scope === 'render') {
      const r = RENDER[presetOf(v, 'render')];
      if (r && k in r) return r[k];
    }
    if (live === 'off') return k === 'grass.on' ? false : undefined;
    if (live === 'cards' && k in CARDS) return CARDS[k];
    if (LIVE_KEYS.indexOf(k) >= 0 && root.Quality && root.Quality.TIERS) { const row = root.Quality.TIERS[ROW[live]]; if (row && k in row) return row[k]; }
    return undefined;
  }
  // the view being drawn and what draws it: 'live' (the viewport) | 'render' (SSGI, path, a final)
  function use(v, sc) {
    const s = sc || (v && (v.renderer === 'ssgi' || v.renderer === 'path') ? 'render' : 'live');
    if (v === view && s === scope) return;
    view = v; scope = s;
  }
  // the renderers' signature (render/quality.js sig): a preset change rebuilds the grass
  const sig = () => 'g:' + presetOf(pin || view, 'live') + '/' + epoch;
  function final(v, on) { pin = on ? v : null; }

  // ── the governor (Auto only): scene.js calls frame(now, moving) once per drawn live frame ────────────────────────────
  // (2026-11-25, the cottage walk: the step rebuilt the grass MID-WALK; and for an invitee it stepped on top of PerfAuto, whose tier already
  //  sets Auto (autoPreset) - two governors halving the grass. Now: PerfAuto's sessions are its own; the step waits for the camera to stand.)
  let last = 0, buf = [], slow = 0, ep0 = -1, pendingDown = false, stopT = 0;
  const STOP_MS = 700;
  function stepDown() {
    stopT = 0; if (!pendingDown) return; pendingDown = false;
    const cur = autoPreset(); if (cur === 'cards' || cur === 'off') return;
    if (learned && (learned.down || 0) >= 1 && deviceOf().base === 'dense') return;
    const d = deviceOf();
    learned = { gpu: d.gpu, down: (learned ? learned.down || 0 : 0) + 1, at: Date.now() }; if (!d.strong) write(learned); epoch++;
    if (root.View3D && root.View3D.invalidate) root.View3D.invalidate();
    if (root.App && root.App.toast) root.App.toast('Grass: ' + autoPreset() + ' — this device keeps the view smooth with less (Live › Grass)');
  }
  function frame(now, moving) {
    if (!govOn()) { last = 0; buf = []; pendingDown = false; return; }
    if (root.PerfAuto && root.PerfAuto.active) { last = 0; buf = []; pendingDown = false; return; }   // an invitee: PerfAuto's tier decides the grass
    // only a visible, focused page is a measure (a background tab's frames are throttled — it stepped a 5090 down twice)
    const doc = root.document, shown = !doc || (doc.visibilityState !== 'hidden' && (!doc.hasFocus || doc.hasFocus()));
    if (pendingDown && !moving && shown && !stopT) stopT = setTimeout(stepDown, STOP_MS);   // the step down, once the camera stands
    if (moving && stopT) { clearTimeout(stopT); stopT = 0; }
    if (!moving || !shown || pin || !view || ((view.grass || {}).live || 'auto') !== 'auto' || scope !== 'live') { last = 0; buf = []; return; }
    const ep = root.GRASS ? root.GRASS.epoch : 0;
    if (!buf.length) ep0 = ep;
    if (last) { const dt = now - last; if (dt > 4 && dt < 400) buf.push(dt); }
    last = now;
    if (buf.length < 30) return;
    const s = buf.slice().sort((a, b) => a - b), med = s[s.length >> 1]; buf = [];
    // a window in which grass was built (a rebuild, the first frames, shaders compiling) says nothing about the device: dropped
    if (ep !== ep0) return;
    slow = med > 1000 / 38 ? slow + 1 : 0;
    if (slow < 3) return;
    slow = 0;
    const cur = autoPreset(); if (cur === 'cards' || cur === 'off') return;   // the lightest Auto goes by itself
    if (learned && (learned.down || 0) >= 1 && deviceOf().base === 'dense') return;      // a strong GPU: one step at most by itself
    if (!pendingDown) pendingDown = true;                              // applied once the camera stands (stepDown) - never mid-walk
  }
  // what Auto picked, in words (the panels' hint)
  function autoText() { const d = deviceOf(); return 'Auto: ' + autoPreset() + ' — ' + d.why + (learned && learned.down ? ', lighter after measuring' : ''); }

  // ── a lawn's own Rendering (Custom) ────────────────────────────────────────────────────────────────────────────────
  // a multiplier for one lawn: 'density' | 'distance' | 'height' | 'details' (× of its preset), 1 when the lawn is Automatic
  function lawnK(lw, what) {
    const e = lw && lw.e; if (!e || e.renderMode !== 'custom') return 1;
    const W = what[0].toUpperCase() + what.slice(1), k = (pin || scope === 'render') && (what === 'density' || what === 'distance') ? e['rFinal' + W] : e['r' + W];
    return k == null || !(+k > 0) ? 1 : +k;
  }

  // the Grass row: Auto (with what it picked) · Off · Light · Balanced · Dense — edit(board, fn) saves it with the view (one undo)
  function panel(K, b, sc, edit) {
    const v = b.view || {}, cur = (v.grass || {})[sc] || 'auto', auto = autoPreset();
    const label = (n) => (n[0] === 'auto' ? 'Auto (' + auto[0].toUpperCase() + auto.slice(1) + ')' : n[1]);
    K.group('Grass');
    K.select(sc === 'live' ? 'Grass in the view' : 'Grass in finals', NAMES.map((n) => [n[0], label(n)]), () => cur, (p) => {
      if (edit) edit(b, (vv) => { vv.grass = Object.assign({}, vv.grass, { [sc]: p }); }); else set(v, sc, p);
      epoch++; if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); if (root.RenderSSGI && root.RenderSSGI.reset) root.RenderSSGI.reset();
    }).title = sc === 'live' ? 'How much grass the viewport draws. Auto measures this device and stays smooth (lighter if the view gets slow); a lawn can fine-tune its own (Properties › Rendering: Custom).'
      : 'The grass of the final images (SSGI, path tracer): Light / Balanced draw the viewport\'s blades over the frame, Dense traces real blades. A lawn can fine-tune its own (Properties › Rendering: Custom).';
    K.hint(cur === 'auto' ? autoText() + '.' : 'Set for this view. Budgets and memory: Preferences › Quality › Advanced.');
  }
  function set(v, sc, p) { if (!v || !NAMES.some((n) => n[0] === p)) return; v.grass = Object.assign({}, v.grass, { [sc]: p }); epoch++; if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); if (root.RenderSSGI && root.RenderSSGI.reset) root.RenderSSGI.reset(); }
  function resetLearned() { learned = null; write(null); epoch++; }

  root.GrassPrefs = { NAMES, ORDER, RENDER, LIVE_KEYS, over, use, final, sig, frame, set, panel, presetOf, autoPreset, autoText, lawnK, resetLearned,
    get scope() { return scope; }, _device: (d) => { device = d; } };
})(typeof window !== 'undefined' ? window : globalThis);
