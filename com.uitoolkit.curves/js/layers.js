/* Tools tab: layers (null, adjustment, camera, solid, text), anchor, align, fit, SpeedX, panel size. */
(function () {
  'use strict';
  const cep = window.__adobe_cep__;
  const view = document.getElementById('view'), SOLO = !view; // tools.html is the separate panel
  const status = document.getElementById('status');
  const get = (k, d) => { try { const v = localStorage.getItem('ql.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem('ql.' + k, JSON.stringify(v)); } catch (e) { /* not kept */ } };

  // runs inside After Effects (ES3)
  function make(type, parent, three, label, rgb) {
    var c = app.project.activeItem, sel, i, L, top = null, a = 1e9, b = -1e9, j, inSel, td, doc;
    if (!(c instanceof CompItem)) { return 'Open a composition first'; }
    sel = c.selectedLayers.slice(0);
    for (i = 0; i < sel.length; i++) {
      if (!top || sel[i].index < top.index) { top = sel[i]; }
      a = Math.min(a, sel[i].inPoint, sel[i].outPoint); b = Math.max(b, sel[i].inPoint, sel[i].outPoint);
    }
    app.beginUndoGroup('Quick layer');
    try {
      if (type === 'null') { L = c.layers.addNull(c.duration); }
      else if (type === 'camera') { L = c.layers.addCamera('Camera', [c.width / 2, c.height / 2]); }
      else if (type === 'text') {
        L = c.layers.addText('Text');
        L.property('ADBE Transform Group').property('ADBE Position').setValue([c.width / 2, c.height / 2]);
        td = L.property('ADBE Text Properties').property('ADBE Text Document'); doc = td.value; doc.justification = ParagraphJustification.CENTER_JUSTIFY; td.setValue(doc);
      }
      else {
        L = c.layers.addSolid(type === 'adj' ? [1, 1, 1] : rgb, type === 'adj' ? 'Adjustment' : 'Solid', c.width, c.height, c.pixelAspect, c.duration);
        if (type === 'adj') { L.adjustmentLayer = true; }
      }
      if (three && type !== 'camera') { L.threeDLayer = true; }
      if (top) { L.moveBefore(top); L.startTime = a; L.inPoint = a; L.outPoint = b; }
      if (parent && (type === 'null' || type === 'camera')) {
        for (i = 0; i < sel.length; i++) {
          inSel = false;
          for (j = 0; j < sel.length; j++) { if (sel[i].parent === sel[j]) { inSel = true; } }
          if (!inSel && !sel[i].locked) { sel[i].parent = L; }
        }
      }
      for (i = 0; i < sel.length; i++) { sel[i].selected = false; }
      L.selected = true;
      L.label = label;
    } catch (e) { app.endUndoGroup(); return String(e.message || e); }
    app.endUndoGroup();
    return '';
  }

  // anchor, align, fit, precompose, organize (ES3)
  function tool(what, x, y) {
    var c = app.project.activeItem, i, n = 0, skip = 0, L, r, tr, a, s, p, g, na, pts, j, px, py, x0, y0, x1, y1, k, items, it, name, f, idx = [];
    function rot(v, d) { var q = d * Math.PI / 180; return [v[0] * Math.cos(q) - v[1] * Math.sin(q), v[0] * Math.sin(q) + v[1] * Math.cos(q)]; }
    function add(prop, d) {
      var m;
      if (prop.numKeys) { for (m = 1; m <= prop.numKeys; m++) { prop.setValueAtKey(m, shifted(prop.keyValue(m), d)); } }
      else { prop.setValue(shifted(prop.value, d)); }
    }
    function shifted(v, d) { if (!(v instanceof Array)) { return v + d[0]; } var o = v.slice(0); o[0] += d[0]; o[1] += d[1]; return o; }
    function move(t, dx, dy) {
      var q = t.property('ADBE Position');
      if (q.dimensionsSeparated) { add(t.property('ADBE Position_0'), [dx]); add(t.property('ADBE Position_1'), [dy]); } else { add(q, [dx, dy]); }
    }
    if (!(c instanceof CompItem)) { return 'Open a composition first'; }
    if (!c.selectedLayers.length) { return 'Select a layer first'; }
    app.beginUndoGroup('Tools');
    try {
      if (what === 'precomp') {
        for (i = 0; i < c.selectedLayers.length; i++) { idx.push(c.selectedLayers[i].index); }
        c.layers.precompose(idx, c.selectedLayers[0].name + ' comp', true);
        app.endUndoGroup(); return '';
      }
      for (i = 0; i < c.selectedLayers.length; i++) {
        L = c.selectedLayers[i]; tr = L.property('ADBE Transform Group');
        if (L.locked || !L.sourceRectAtTime || (what !== 'anchor' && L.parent)) { skip++; continue; }
        r = L.sourceRectAtTime(c.time, false); a = tr.property('ADBE Anchor Point').value; s = tr.property('ADBE Scale').value;
        g = tr.property('ADBE Rotate Z').value; p = tr.property('ADBE Position').value;
        if (what === 'anchor') {
          if (tr.property('ADBE Anchor Point').numKeys) { skip++; continue; }
          na = [r.left + r.width * x / 2, r.top + r.height * y / 2];
          px = rot([(na[0] - a[0]) * s[0] / 100, (na[1] - a[1]) * s[1] / 100], g);
          if (a.length > 2) { na.push(a[2]); }
          tr.property('ADBE Anchor Point').setValue(na); move(tr, px[0], px[1]);
        } else if (what === 'fit') {
          if (tr.property('ADBE Scale').numKeys || tr.property('ADBE Position').numKeys || !r.width) { skip++; continue; }
          k = 100 * Math.min(c.width / r.width, c.height / r.height);
          na = [r.left + r.width / 2, r.top + r.height / 2]; if (a.length > 2) { na.push(a[2]); }
          tr.property('ADBE Anchor Point').setValue(na); tr.property('ADBE Scale').setValue(s.length > 2 ? [k, k, s[2]] : [k, k]);
          tr.property('ADBE Rotate Z').setValue(0); move(tr, c.width / 2 - p[0], c.height / 2 - p[1]);
        } else {
          x0 = 1e9; y0 = 1e9; x1 = -1e9; y1 = -1e9;
          pts = [[0, 0], [1, 0], [0, 1], [1, 1]];
          for (j = 0; j < 4; j++) {
            px = rot([(r.left + r.width * pts[j][0] - a[0]) * s[0] / 100, (r.top + r.height * pts[j][1] - a[1]) * s[1] / 100], g);
            x0 = Math.min(x0, p[0] + px[0]); x1 = Math.max(x1, p[0] + px[0]); y0 = Math.min(y0, p[1] + px[1]); y1 = Math.max(y1, p[1] + px[1]);
          }
          if (x >= 0) { move(tr, [-x0, c.width / 2 - (x0 + x1) / 2, c.width - x1][x], 0); }
          else { move(tr, 0, [-y0, c.height / 2 - (y0 + y1) / 2, c.height - y1][y]); }
        }
        n++;
      }
    } catch (e) { app.endUndoGroup(); return String(e.message || e); }
    app.endUndoGroup();
    return skip ? 'Done: ' + n + ', skipped: ' + skip : '';
  }
  // SpeedX: the effect on the selected layers, Frame Number keyed over the length of each clip (ES3)
  // Returns 'OK|done|missing|frames|fps|note' or 'ERR:reason'
  function spxRun(preset) {
    var comp = app.project.activeItem, sel, i, n, L, fx, eff, done = 0, missing = 0, notes = [], frames, fps, mn = null, f, e;
    if (!(comp instanceof CompItem)) { return 'ERR:Open a composition first'; }
    sel = comp.selectedLayers;
    if (!sel.length) { return 'ERR:Select a layer first'; }
    fps = comp.frameRate;
    var seen = [], pr, t0, t1, src, sf, detail = '', sr, off = [], sfps, ip, tr, tv, kk;
    // the visible part of the layer, but not past the end of what its source really contains: a layer can be longer
    // than its precomp / footage (the rest is empty), and Frame Number has nothing to show after the last source frame.
    // The end is cut where the source ends, so the speed stays 1:1 and the last key sits on the last frame.
    function clipSpan(layer) {
      var a = layer.inPoint, b = layer.outPoint, k = Math.abs(layer.stretch / 100) || 1, d = 0, e;
      try { if (layer.source && layer.source.duration > 0) { d = layer.source.duration; } } catch (ex) { d = 0; }
      if (d > 0 && !layer.timeRemapEnabled) {
        e = layer.startTime + d * k;
        if (e < b - 1e-6 && e > a) { b = e; }
      }
      return [a, b];
    }

    // frame rate of what the layer plays: a comp or a video (an image / shape / text has none: the comp rate is used)
    function srcFps(layer, def) {
      var r = 0;
      try { r = layer.source.frameRate; } catch (ex) { r = 0; }
      if (!(r > 0)) { try { r = layer.source.mainSource.conformFrameRate; } catch (ex2) { r = 0; } }
      return r > 0 ? r : def;
    }

    function findEff(layer) {
      var fxs = layer.property('ADBE Effect Parade'), k, p;
      if (!fxs) { return null; }
      for (k = 1; k <= fxs.numProperties; k++) {
        p = fxs.property(k);
        if (/speedx/i.test(p.name) || /speedx/i.test(p.matchName)) { return p; }
      }
      return null;
    }
    // an installed effect called SpeedX is looked up lazily (walking app.effects takes a minute), only when the
    // preset is not available and a layer has no effect yet
    var mnTried = false;
    function installedMatchName() {
      if (mnTried) { return mn; }
      mnTried = true;
      try {
        for (var q = 0; q < app.effects.length; q++) {
          if (/^speedx$/i.test(app.effects[q].displayName)) { mn = app.effects[q].matchName; break; }
        }
      } catch (e1) { mn = null; }
      return mn;
    }

    app.beginUndoGroup('SpeedX');
    for (i = 0; i < sel.length; i++) {
      L = sel[i];
      try {
        fx = L.property('ADBE Effect Parade');
        if (!fx) { continue; } // camera, light...
        eff = findEff(L);
        // the plug-in's own match name (read from SpeedX.aex): instant, no search through app.effects
        if (!eff) { try { eff = fx.addProperty('Vimager SpeedX'); } catch (e0) { eff = null; } }
        if (!eff && preset) {
          f = new File(preset);
          if (f.exists) { try { L.applyPreset(f); } catch (e3) { notes.push('preset: ' + e3.message); } eff = findEff(L); }
        }
        if (!eff && installedMatchName()) { try { eff = fx.addProperty(mn); } catch (e2) { eff = null; } }
        if (!eff) { missing++; continue; }
        try { if (eff.enabled) { eff.enabled = false; off.push(eff); } } catch (ex1) { /* cannot switch it off */ }

        // the checkbox "Timing: Frame Number" and the slider "Frame Number"
        var cb = null, sl = null, p;
        for (n = 1; n <= eff.numProperties; n++) {
          p = eff.property(n);
          if (p.propertyType !== PropertyType.PROPERTY) { continue; }
          if (/^timing$/i.test(p.name)) { cb = p; }
          else if (/frame\s*number/i.test(p.name)) { if (p.hasMax && p.maxValue <= 1 && !cb) { cb = p; } else if (!sl) { sl = p; } }
        }
        if (!sl) { notes.push(L.name + ': no "Frame Number" slider in the effect'); continue; }
        if (cb) { try { cb.setValue(1); } catch (e4) { notes.push('checkbox: ' + e4.message); } }
        while (sl.numKeys > 0) { sl.removeKey(1); }
        try { sl.expression = ''; } catch (e5) { /* none */ }
        pr = clipSpan(L); t0 = pr[0]; t1 = pr[1]; // over the length of the clip
        // the out point is the border after the last frame: the last frame that really exists is one comp frame earlier
        t1 = t1 - 1 / fps;
        if (t1 < t0) { t1 = t0; }
        // Frame Number counts frames of the layer's SOURCE (a precomp of 23.976 fps inside a 20 fps comp is counted in 23.976),
        // for the stretch the source time covered by the layer is the visible time / stretch
        sfps = srcFps(L, fps);
        // counted in frames of the composition (what the timeline shows), whatever fps the precomp has inside;
        // t1 already is the last existing frame, the partial frame of a layer that does not end on a frame is not counted
        frames = Math.max(1, Math.floor((t1 - t0) * fps + 1e-6));
        t1 = t0 + frames / fps; // the last key exactly on the frame where those frames end (the clip is trimmed there)
        if (!detail) { detail = 'layer ' + (Math.round((L.outPoint - L.inPoint) * fps * 100) / 100) + 'f, to the last frame ' + (Math.round((t1 - t0) * fps * 100) / 100) + 'f at ' + fps + ' fps = ' + frames + 'f (source ' + (Math.round(sfps * 1000) / 1000) + ' fps, not used)' + (L.stretch !== 100 ? ', stretch ' + L.stretch + '%' : ''); }
        sl.setValueAtTime(t0, 0);
        sl.setValueAtTime(t1, frames);
        for (pr = 0; pr < seen.length && seen[pr] !== frames; pr++) { /* look */ }
        if (pr === seen.length) { seen.push(frames); }
        try {
          sl.setInterpolationTypeAtKey(1, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
          sl.setInterpolationTypeAtKey(2, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
        } catch (e6) { /* default is fine */ }
        // Time Remap on (as the reference script does): the layer is trimmed at the last Frame Number key first (turning the
        // remap on stretches a layer), the last remap key goes exactly there, every remap key after it is removed
        try {
          if (L.canSetTimeRemapEnabled && !L.timeRemapEnabled) {
            ip = L.inPoint;
            try { L.outPoint = t1 + 1 / fps; } catch (eA) { notes.push('trim: ' + eA.message); }
            L.timeRemapEnabled = true;
            tr = L.property('ADBE Time Remapping');
            tv = tr.valueAtTime(t1, false);
            tr.setValueAtTime(t1, tv);
            for (kk = tr.numKeys; kk >= 1; kk--) { if (tr.keyTime(kk) > t1 + 1e-6) { tr.removeKey(kk); } }
            if (Math.abs(L.outPoint - t1 - 1 / fps) > 1e-4) { try { L.outPoint = t1 + 1 / fps; } catch (eB) { notes.push('trim: ' + eB.message); } }
            if (Math.abs(L.outPoint - t1 - 1 / fps) > 1e-4) { notes.push('layer end stays at ' + L.outPoint + ' (wanted ' + (t1 + 1 / fps) + ')'); }
            if (Math.abs(L.inPoint - ip) > 1e-4) { try { L.inPoint = ip; } catch (eC) { notes.push('in point: ' + eC.message); } }
          }
        } catch (e9) { notes.push('time remap: ' + e9.message); }
        if (sl.hasMax && sl.maxValue < frames) { notes.push('the slider stops at ' + sl.maxValue + ', the clip has ' + frames + ' frames'); }
        done++;
      } catch (e7) { notes.push(L.name + ': ' + e7.message); }
    }
    for (i = 0; i < off.length; i++) { try { off[i].enabled = true; } catch (ex2) { /* gone */ } }
    app.endUndoGroup();
    // like pressing U: show the keyed properties of the selected layers
    if (done) {
      try {
        comp.openInViewer();
        // collapse first (2771 = UU, twice): U on already opened properties would not show the keys alone
        app.executeCommand(2771); app.executeCommand(2771);
        app.executeCommand(app.findMenuCommandId('Reveal Properties with Keyframes') || app.findMenuCommandId('Reveal Properties with Animation') || 2387);
      } catch (eU) { notes.push('reveal keys: ' + eU.message); }
    }
    return 'OK|' + done + '|' + missing + '|' + seen.join('/') + '|' + fps + '|' + notes.join('; ') + '|' + detail;
  }
  const fs = typeof require === 'function' ? require('fs') : null, path = typeof require === 'function' ? require('path') : null;
  const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent);
  const say = (t) => { const m = document.getElementById('stMsg'); if (t && m) { m.textContent = t; m.title = t; } };
  const run = (fn, ...args) => { if (cep) cep.evalScript(`(${fn.toString()})(${args.map((v) => JSON.stringify(v)).join(',')})`, say); };
  // where the SpeedX preset (.ffx) may be, when SpeedX is not an installed effect
  function findPreset() {
    const saved = get('preset', '');
    if (saved && fs.existsSync(saved)) return saved;
    const home = process.env.USERPROFILE || process.env.HOME || '', roots = [];
    const docs = path.join(home, 'Documents', 'Adobe');
    try { fs.readdirSync(docs).forEach((d) => { if (/After Effects/i.test(d)) roots.push(path.join(docs, d, 'User Presets')); }); } catch (e) { /* none */ }
    if (IS_MAC) { try { const a = path.join(home, 'Library', 'Application Support', 'Adobe'); fs.readdirSync(a).forEach((d) => { if (/After Effects/i.test(d)) roots.push(path.join(a, d, 'User Presets')); }); } catch (e) { /* none */ } }
    try { const ap = decodeURI(cep.getSystemPath('hostApplication')).replace('file:///', IS_MAC ? '/' : ''); roots.push(path.join(path.dirname(ap), 'Presets'), path.join(path.dirname(ap), 'Support Files', 'Presets')); } catch (e) { /* none */ }
    let found = '';
    const walk = (dir, depth) => {
      if (found || depth > 3) return;
      let names; try { names = fs.readdirSync(dir); } catch (e) { return; }
      for (const n of names) {
        const f = path.join(dir, n);
        if (/speedx.*\.ffx$/i.test(n)) { found = f; return; }
        let st; try { st = fs.statSync(f); } catch (e) { continue; }
        if (st.isDirectory()) walk(f, depth + 1);
        if (found) return;
      }
    };
    roots.forEach((r) => walk(r, 0));
    return found;
  }
  function choosePreset() {
    try {
      const r = window.cep.fs.showOpenDialog(false, false, 'The SpeedX preset (.ffx)', get('preset', ''), ['ffx']);
      if (r && r.err === 0 && r.data && r.data[0]) { set('preset', r.data[0]); return r.data[0]; }
    } catch (e) { /* cancelled */ }
    return '';
  }

  if (window.__uiDrop) {
    window.__uiDrop.add({
      active: () => !!page && page.offsetParent !== null, label: 'Drop the SpeedX preset (.ffx)',
      accept: (it) => it.length === 1 && !it[0].dir && it[0].ext === '.ffx',
      drop: (it) => { set('preset', it[0].path); say('SpeedX preset set: ' + it[0].path.replace(/^.*[\\/]/, '')); }
    });
  }

  function speedx() {
    if (!cep || !fs) return;
    cep.evalScript(`(${spxRun.toString()})(${JSON.stringify(findPreset())})`, (r) => {
      if (!r || r.indexOf('OK|') !== 0) { say(r && r.indexOf('ERR:') === 0 ? r.slice(4) : 'SpeedX: ' + (r || 'no answer from After Effects')); return; }
      const a = r.split('|'), done = +a[1], missing = +a[2];
      if (done === 0 && missing > 0) {
        say('SpeedX is not an installed effect and no .ffx was found: choose its file');
        if (!get('preset', '') && choosePreset()) speedx();
        return;
      }
      // no message with the frame count on success; only problems are reported
      if (missing || a[5]) { say('SpeedX' + (missing ? ` · ${missing} without the effect` : '') + (a[5] ? ' · ' + a[5] : '')); }
    });
  }

  const style = document.createElement('style');
  style.textContent = '#qlPage{flex:1;min-height:0;overflow:auto;padding:calc(12px*var(--k,1)) calc(10px*var(--k,1));color:#e8e8ea;font-size:calc(11px*var(--k,1))}#qlPage[hidden]{display:none}#qlPage::-webkit-scrollbar{display:none}'
    + '#qlPage h3{margin:0;font-size:14px}#qlPage h4{margin:4px 0 10px;font-size:9px;letter-spacing:.12em;color:#777;font-weight:600}'
    + '#qlPage .q-g{display:flex;flex-direction:row-reverse;gap:8px;align-items:stretch}#qlPage .q-l{display:grid;grid-template-columns:repeat(3,calc(34px*var(--k,1)));grid-auto-rows:calc(34px*var(--k,1));gap:5px;align-content:start}'
    + '#qlPage .q-r{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}#qlPage .q-row{flex:1;display:flex;align-items:stretch;gap:5px;margin:0;padding:0}'
    + '#qlPage button{font:inherit;color:inherit;background:linear-gradient(#222226,#1b1b1e);border:1px solid #2e2e33;border-radius:10px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:10px;padding:0}'
    + '#qlPage button:hover{border-color:var(--on,#ff1744);background:#27272c}#qlPage button:active{transform:scale(.96)}'
    + '#qlPage .q-big{flex:1;min-width:0;justify-content:flex-start;padding:0 12px;white-space:nowrap;overflow:hidden}#qlPage .q-big svg{flex:none;opacity:.7}'
    + '#qlPage .q-wide{grid-column:1/4;margin-left:calc(-34px*var(--k,1) - 8px)}#qlPage .q-dot,#qlPage .q-gap{width:calc(34px*var(--k,1));flex:none}#qlPage .q-dot i{width:12px;height:12px;border-radius:50%}'
    + '#qlPage .q-o{display:flex;gap:6px;margin-top:10px}#qlPage .q-o label{padding:7px 14px;border-radius:20px;border:1px solid #2e2e33;cursor:pointer;color:#888}'
    + '#qlPage .q-o input{display:none}#qlPage .q-o label.sel{border-color:var(--on,#ff1744);color:#fff}';
  document.head.appendChild(style);

  // the picture of the main panel gives this panel the same glow and accent (the main panel writes uitoolkit/ambient.json)
  if (SOLO && typeof require === 'function') {
    try {
      const fsx = require('fs'), pathx = require('path'), osx = require('os');
      const base = /Mac/i.test(navigator.platform) ? pathx.join(osx.homedir(), 'Library', 'Application Support') : (process.env.APPDATA || pathx.join(osx.homedir(), 'AppData', 'Roaming'));
      const file = pathx.join(base, 'uitoolkit', 'ambient.json');
      const st2 = document.createElement('style');
      st2.textContent = '#ambient{position:fixed;inset:0;z-index:0;display:none;overflow:hidden;pointer-events:none;background:var(--amb-dark,#0b0b0d)}body.ambient #ambient{display:block}'
        + '#ambient .amb-img{position:absolute;inset:-14%;background-size:cover;background-position:center}#ambient:not(.baked) .amb-img{filter:blur(22px) saturate(1.5) brightness(.6)}'
        + '#ambient::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,8,10,.3),rgba(8,8,10,.8))}'
        + '#stMsg,#qlPage{position:relative;z-index:1}'
        + 'body.ambient #qlPage button{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.09)}body.ambient #qlPage button:hover{background:rgba(255,255,255,.12);border-color:var(--on,#ff1744)}';
      document.head.appendChild(st2);
      const amb = document.createElement('div'); amb.id = 'ambient'; amb.innerHTML = '<div class="amb-img"></div>'; document.body.insertBefore(amb, document.body.firstChild);
      let last = null;
      const apply = (a) => {
        const root = document.documentElement;
        document.body.classList.toggle('ambient', !!a.on);
        amb.classList.toggle('baked', !!(a.on && a.baked));
        amb.firstElementChild.style.backgroundImage = a.on && a.url ? `url(${a.url})` : '';
        if (a.on && a.dark) root.style.setProperty('--amb-dark', a.dark); else root.style.removeProperty('--amb-dark');
        if (/^#[0-9a-f]{6}$/i.test(a.accent || '')) root.style.setProperty('--on', a.accent); else root.style.removeProperty('--on');
      };
      const tick = () => {
        let raw = '';
        try { raw = fsx.readFileSync(file, 'utf8'); } catch (e) { raw = ''; }
        if (raw === last) return;
        last = raw;
        try { apply(raw ? JSON.parse(raw) : { on: false }); } catch (e) { apply({ on: false }); }
      };
      tick(); setInterval(tick, 1500);
    } catch (e) { /* the panel keeps its own colours */ }
  }

  const LABELS = ['#777', '#b53838', '#e4d84c', '#a9cbc7', '#e5bcc9', '#a9a9ca', '#e7c19e', '#b3c7b3', '#677de0', '#4aa44c', '#8e2c9a', '#e8920d', '#7f452a', '#f46dd6', '#3da2a5', '#a89677', '#1e401e'];
  const colors = get('colors', { null: 1, adj: 14, camera: 4, solid: 2 });
  const svg = (d, fill) => `<svg width="15" height="15" viewBox="0 0 16 16" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const ALIGN = [['⇤', 0, -1, 'Left'], ['↔', 1, -1, 'Center horizontally'], ['⇥', 2, -1, 'Right'], ['⤒', -1, 0, 'Top'], ['↕', -1, 1, 'Center vertically'], ['⤓', -1, 2, 'Bottom']];
  const IC = { null: 'M2.5 2.5h11v11h-11zM2.5 2.5l11 11M13.5 2.5l-11 11', adj: 'M2.5 2.5h11v11h-11zM8 5a3 3 0 100 6 3 3 0 100-6M8 5v6', camera: 'M2 5h3l1.2-2h3.6L11 5h3v8H2zM8 7a2 2 0 100 4 2 2 0 100-4', solid: 'M3 3h10v10H3z', fit: 'M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3', text: 'M3 4h10M8 4v9M6 13h4', speed: 'M2 11.5l3-3.5 2.5 2L10 5l4 3.5M2.5 13.5h11' };
  const row = (t, n) => `<div class="q-row"><button class="q-big" data-t="${t}">${svg(IC[t])}${n}</button><button class="q-dot" data-c="${t}" title="Label color"><i></i></button></div>`;
  const page = document.createElement('div');
  page.id = 'qlPage';
  page.hidden = true;
  page.innerHTML = '<div class="q-g"><div class="q-l">'
    + [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<button data-a="${i}" title="Anchor point">•</button>`).join('')
    + ALIGN.map(([i, x, y, t]) => `<button data-x="${x}" data-y="${y}" title="${t}">${i}</button>`).join('')
    + '<button class="q-wide" data-w="speedx" title="SpeedX · Puts the effect on the selected clips and keys Frame Number from 0 to the length of each clip in frames of its source (a precomp / video keeps its own fps), over the visible length of its layer. Right-click: choose the SpeedX preset (.ffx)">' + svg(IC.speed) + 'SpeedX</button></div><div class="q-r">'
    + row('null', 'Null') + row('adj', 'Adjustment Layer') + row('camera', '3D Camera') + row('solid', 'Solid') + row('text', 'Text')
    + '<div class="q-row"><button class="q-big" data-w="fit">' + svg(IC.fit) + 'Fit</button><span class="q-gap"></span></div></div></div>'
    + '<div class="q-o"><label><input type="checkbox" id="qlP"> Parent</label><label><input type="checkbox" id="ql3"> 3D</label></div>';
  // the main panel only takes the interface size from this file
  if (SOLO) { document.body.insertBefore(page, document.body.firstChild); page.hidden = false; }
  const P = page.querySelector('#qlP'), D = page.querySelector('#ql3');
  P.checked = get('parent', true); D.checked = get('three', false);
  const chips = () => [P, D].forEach((i) => i.parentNode.classList.toggle('sel', i.checked));
  P.onchange = () => { set('parent', P.checked); chips(); };
  D.onchange = () => { set('three', D.checked); chips(); };
  chips();
  const paint = () => page.querySelectorAll('[data-c]').forEach((b) => { b.firstChild.style.background = colors[b.dataset.c]; });
  const pop = document.createElement('div');
  const POP_CSS = 'position:fixed;z-index:70;padding:8px;border-radius:12px;background:#151518;border:1px solid #333;color:#eee;font-size:11px;box-shadow:0 8px 24px rgba(0,0,0,.5)';
  pop.style.cssText = POP_CSS;
  pop.hidden = true;
  document.body.appendChild(pop);
  const DEF = { null: '#B53838', adj: '#3DA2A5', camera: '#E5BCC9', solid: '#E4D84C', text: '#A9A9CA' };
  Object.keys(DEF).forEach((k) => { if (typeof colors[k] !== 'string') colors[k] = DEF[k]; });
  const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  // After Effects labels are a fixed set: the closest one is used
  const labelOf = (h) => { const a = rgbOf(h); let best = 1, d = 9; for (let i = 1; i < LABELS.length; i++) { const l = LABELS[i], b = rgbOf(l.length === 7 ? l : '#777777'); const q = a.reduce((n, v, j) => n + (v - b[j]) ** 2, 0); if (q < d) { d = q; best = i; } } return best; };
  const hex = (h, v, w) => '#' + [5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return Math.round(255 * (w - w * v * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); }).join('').toUpperCase();
  const hsv = (c) => { const [r, g, b] = rgbOf(c), m = Math.max(r, g, b), d = m - Math.min(r, g, b); const h = !d ? 0 : m === r ? ((g - b) / d + 6) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, m ? d / m : 0, m]; };
  const SW = ['#00FF66', '#A6FF00', '#5B2EFF', '#FF003C', '#FFFFFF', '#08080F', '#22D3EE', '#FFC820', '#FF7A1A', '#F4489A', '#94A3B8', '#4400DD'];
  const palette = (type) => {
    let [h, v, w] = hsv(colors[type]);
    pop.style.cssText = POP_CSS + ';left:auto;right:8px;top:56px;width:224px';
    pop.dataset.for = 'color';
    pop.onclick = null;
    pop.innerHTML = '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><b style="flex:1">Layer color</b><span class="hx" style="color:#888"></span><i class="pv" style="width:20px;height:20px;border-radius:50%;border:2px solid #fff"></i></div>'
      + '<div class="sv" style="position:relative;height:100px;border-radius:8px;cursor:crosshair"><i class="m" style="position:absolute;width:9px;height:9px;margin:-6px;border:2px solid #fff;border-radius:50%;pointer-events:none"></i></div>'
      + '<input class="hu" type="range" min="0" max="359" style="-webkit-appearance:none;width:100%;height:9px;border-radius:5px;margin:10px 0;background:linear-gradient(90deg,red,#ff0,#0f0,#0ff,#00f,#f0f,red)">'
      + '<div style="display:flex;gap:6px"><input class="tx" maxlength="7" style="flex:1;min-width:0;padding:6px 8px;border:0;border-radius:8px;background:#08080a;color:#fff;font:inherit"><button class="rs" title="Default" style="width:28px;border:0;border-radius:8px;background:#26262a;color:#fff;cursor:pointer">↺</button></div>'
      + '<div style="display:grid;grid-template-columns:repeat(8,1fr);gap:6px;margin-top:10px">' + SW.map((c) => `<button data-s="${c}" style="height:20px;border-radius:50%;border:1px solid #444;background:${c};cursor:pointer"></button>`).join('') + '</div>';
    const $p = (q) => pop.querySelector(q), sv = $p('.sv'), hu = $p('.hu'), tx = $p('.tx');
    const show = () => {
      const c = hex(h, v, w);
      colors[type] = c; set('colors', colors); paint();
      sv.style.background = `linear-gradient(transparent,#000),linear-gradient(90deg,#fff,${hex(h, 1, 1)})`;
      $p('.m').style.left = v * 100 + '%'; $p('.m').style.top = (1 - w) * 100 + '%';
      hu.value = h; tx.value = c; $p('.hx').textContent = c; $p('.pv').style.background = c;
    };
    const pick = (c) => { [h, v, w] = hsv(c); show(); };
    const drag = (e) => { const r = sv.getBoundingClientRect(); v = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); w = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); show(); };
    sv.onpointerdown = (e) => { sv.setPointerCapture(e.pointerId); drag(e); sv.onpointermove = drag; };
    sv.onpointerup = () => { sv.onpointermove = null; };
    hu.oninput = () => { h = Number(hu.value); show(); };
    tx.onchange = () => { const c = '#' + tx.value.replace('#', ''); if (/^#[0-9a-f]{6}$/i.test(c)) pick(c); };
    $p('.rs').onclick = () => pick(DEF[type]);
    pop.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => pick(b.dataset.s); });
    pop.hidden = false;
    show();
  };
  let size = get('zoom', 100); // a number, or 'auto'
  // The size is made of the panel's own size variables (no CSS zoom): the mouse keeps working everywhere
  const BASE = { '--bar-h': 42, '--tab-h': 30, '--tab-w': 38, '--ic-tab': 18, '--ic-bar': 17, '--ic-tile': 22, '--tile-min': 66, '--tile-fs': 11, '--ic-btn': 16, '--btn-h': 30, '--fs': 12 };
  const apply = () => {
    const k = (size === 'auto' ? Math.max(80, Math.min(125, Math.round(window.screen.height / 1080 * 20) * 5)) : size) / 100;
    const st = document.body.style;
    Object.keys(BASE).forEach((n) => st.setProperty(n, Math.round(BASE[n] * k * 10) / 10 + 'px'));
    st.setProperty('--k', k);
    document.documentElement.style.zoom = '';
  };
  apply();
  const autoK = () => Math.max(80, Math.min(125, Math.round(window.screen.height / 1080 * 20) * 5));
  window.__uiSize = (host, resized, bare) => {
    const box = document.createElement('div');
    const cur = () => (size === 'auto' ? autoK() : Math.max(75, Math.min(125, size)));
    const sq = 'width:26px;height:26px;padding:0;border:1px solid #333;border-radius:8px;background:#1c1c1f;color:inherit;font:inherit;font-size:15px;line-height:1;cursor:pointer';
    const chip = 'padding:5px 12px;border:1px solid #333;border-radius:14px;background:transparent;color:inherit;font:inherit;cursor:pointer';
    box.innerHTML = '<div class="ph cap" style="padding:2px 10px 0">Interface size</div><div style="padding:8px 10px 10px">'
      + `<div style="display:flex;align-items:center;gap:8px"><button data-d="-5" title="Smaller" style="${sq}">−</button><input type="range" min="75" max="125" step="5" style="flex:1;min-width:0;margin:0;accent-color:var(--on,#ff1744)"><button data-d="5" title="Larger" style="${sq}">+</button><b class="v" style="width:40px;text-align:right"></b></div>`
      + `<div style="display:flex;gap:6px;margin-top:10px"><button data-s="auto" title="From the screen resolution" style="${chip}">Auto</button><button data-s="100" style="${chip}">100%</button></div></div>` + (bare ? '' : '<hr>');
    const r = box.querySelector('input'), v = box.querySelector('.v');
    const sync = () => {
      r.value = cur(); v.textContent = cur() + '%';
      box.querySelectorAll('[data-s]').forEach((c) => { const on = String(size) === c.dataset.s; c.style.borderColor = on ? 'var(--on,#ff1744)' : '#333'; c.style.color = on ? '#fff' : '#aaa'; });
    };
    const change = (n) => { size = n; set('zoom', n); apply(); sync(); window.dispatchEvent(new Event('resize')); if (resized) resized(); };
    r.oninput = () => change(Number(r.value));
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      const c = e.target.closest('button');
      if (!c) return;
      if (c.dataset.d) change(Math.max(75, Math.min(125, cur() + Number(c.dataset.d))));
      else if (c.dataset.s) change(c.dataset.s === 'auto' ? 'auto' : Number(c.dataset.s));
    });
    sync();
    host.insertBefore(box, host.children[1] || null);
  };
  document.addEventListener('mousedown', (e) => { if (!pop.contains(e.target) && !(typeof sizeBtn !== 'undefined' && sizeBtn.contains(e.target))) pop.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') pop.hidden = true; });
  paint();
  const sizeBtn = document.createElement('button');
  sizeBtn.textContent = 'Size';
  sizeBtn.style.cssText = 'margin-left:auto;padding:7px 14px;border-radius:20px;color:#aaa';
  page.querySelector('.q-o').appendChild(sizeBtn);
  sizeBtn.onclick = () => {
    if (!pop.hidden && pop.dataset.for === 'size') { pop.hidden = true; return; }
    const r = sizeBtn.getBoundingClientRect();
    pop.innerHTML = ''; pop.onclick = null; pop.dataset.for = 'size';
    pop.style.cssText = POP_CSS + `;left:auto;top:auto;right:${Math.max(8, Math.round(innerWidth - r.right))}px;bottom:${Math.round(innerHeight - r.top + 6)}px;width:${Math.min(250, innerWidth - 16)}px;padding:8px 0 0`;
    window.__uiSize(pop, null, true);
    pop.hidden = false;
  };
  page.addEventListener('contextmenu', (e) => { const b = e.target.closest('[data-w="speedx"]'); if (b) { e.preventDefault(); const f = choosePreset(); if (f) say('SpeedX preset: ' + path.basename(f)); } });
  page.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b === sizeBtn) return;
    const d = b.dataset;
    if (d.c) palette(d.c);
    else if (d.t) run(make, d.t, P.checked, D.checked, labelOf(colors[d.t]), rgbOf(colors[d.t]));
    else if (d.a) run(tool, 'anchor', d.a % 3, Math.floor(d.a / 3));
    else if (d.x) run(tool, 'align', Number(d.x), Number(d.y));
    else if (d.w === 'speedx') speedx();
    else if (d.w) run(tool, d.w);
  });
})();
