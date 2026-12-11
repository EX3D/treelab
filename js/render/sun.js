/* ─── sun.js — daylight: where the sun is, and what the sky looks like. window.Sun
 *
 *   model.site = {
 *     mode: 'solar' | 'manual',
 *     latitude, longitude,          degrees (north +, east +)
 *     utcOffset,                    hours (e.g. -5 for Bogotá, +1 for Madrid in winter)
 *     date: 'YYYY-MM-DD', time: 'HH:MM' (local clock time)
 *     azimuth, altitude,            degrees — used in manual mode
 *     north,                        degrees: project north, clockwise from plan up
 *     sunIntensity, skyIntensity    multipliers (1 = default)
 *   }
 *
 *   position(site) → { azimuth (from true north, clockwise), altitude } using
 *   the NOAA solar position equations (accurate to a fraction of a degree).
 *   direction(site) → unit vector towards the sun in model space (x, y plan, z up).
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';

  const RAD = Math.PI / 180;
  const DEFAULT = { mode: 'solar', latitude: 4.71, longitude: -74.07, utcOffset: -5, date: null, time: '15:00', azimuth: 225, altitude: 40, north: 0, sunIntensity: 1, skyIntensity: 1 };

  // the site of the project, with the sky settings a 3D view overrides for itself (view.world.site: an HDRI, its turn and
  // strength, the sun kept or not - world3d.js); `board` = that view, else the active one
  function viewSite(model, board) {
    const b = board || (root.Store && root.Store.activeBoard ? root.Store.activeBoard() : null);
    const o = b && b.view && b.view.kind === '3d' && b.view.world && b.view.world.site;
    const s = o ? Object.assign({}, (model && model.site) || {}, o) : (model && model.site) || null;
    return root.AnimPose && root.AnimPose.site ? root.AnimPose.site(s || {}, b) : s;   // a film playing (js/anim/player.js): its layers over the view's site, never saved
  }
  function siteOf(model, board) {
    const s = Object.assign({}, DEFAULT, viewSite(model, board) || {});
    if (!s.date) { const d = new Date(); s.date = d.getFullYear() + '-06-21'; }
    return s;
  }

  // NOAA General Solar Position (fractional year form).
  function solar(lat, lon, utcOffset, dateStr, timeStr) {
    const [Y, Mo, D] = String(dateStr).split('-').map(Number);
    const [hh, mi] = String(timeStr || '12:00').split(':').map(Number);
    const start = Date.UTC(Y, 0, 1), day = Math.floor((Date.UTC(Y, Mo - 1, D) - start) / 86400000) + 1;
    const leap = (Y % 4 === 0 && Y % 100 !== 0) || Y % 400 === 0;
    const hour = (hh || 0) + (mi || 0) / 60;
    const g = 2 * Math.PI / (leap ? 366 : 365) * (day - 1 + (hour - 12) / 24);
    const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const tst = hour * 60 + eqtime + 4 * lon - 60 * utcOffset;         // true solar time, minutes
    const ha = (tst / 4 - 180) * RAD;                                    // hour angle
    const phi = lat * RAD;
    const cosZen = Math.max(-1, Math.min(1, Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha)));
    const zen = Math.acos(cosZen);
    const altitude = 90 - zen / RAD;
    // Azimuth clockwise from north.
    let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / RAD + 180;
    az = ((az % 360) + 360) % 360;
    return { azimuth: az, altitude };
  }

  function position(site) {
    const s = Object.assign({}, DEFAULT, site || {});
    if (s.mode === 'manual') return { azimuth: +s.azimuth || 0, altitude: +s.altitude || 0 };
    if (!s.date) s.date = new Date().getFullYear() + '-06-21';
    return solar(+s.latitude || 0, +s.longitude || 0, +s.utcOffset || 0, s.date, s.time);
  }

  // Towards the sun, model space. Plan up (+y) is project north rotated by -north.
  function direction(site) {
    const p = position(site), north = (site && +site.north) || 0;
    const b = (p.azimuth - north) * RAD, alt = p.altitude * RAD;
    return { x: Math.sin(b) * Math.cos(alt), y: Math.cos(b) * Math.cos(alt), z: Math.sin(alt), altitude: p.altitude, azimuth: p.azimuth };
  }

  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

  // Light colours and strengths for a sun altitude: warm and weak near the
  // horizon, white at noon, a dim blue night below it.
  function lighting(site) {
    const d = direction(site), alt = d.altitude;
    const s = Object.assign({}, DEFAULT, site || {});
    const day = Math.max(0, Math.min(1, (alt + 4) / 14));            // 0 below −4°, 1 above 10°
    const high = Math.max(0, Math.min(1, alt / 45));
    const sunCol = mix([255, 140, 70], [255, 246, 232], high);
    const skyTop = mix([28, 36, 58], mix([120, 150, 195], [150, 190, 235], high), day);
    const skyHorizon = mix([40, 44, 60], mix([240, 170, 120], [215, 228, 240], high), day);
    const ground = mix([30, 30, 34], [138, 127, 112], day);
    return {
      dir: d,
      sunColor: hex(sunCol), sunStrength: (alt > 0 ? Math.min(1, alt / 12) : 0) * s.sunIntensity,
      skyColor: hex(skyTop), horizonColor: hex(skyHorizon), groundColor: hex(ground),
      skyStrength: (0.15 + 0.85 * day) * s.skyIntensity,
      background: hex(mix(skyHorizon, skyTop, 0.35)),
    };
  }

  root.Sun = { DEFAULT, siteOf, viewSite, solar, position, direction, lighting };
})(typeof window !== 'undefined' ? window : globalThis);
