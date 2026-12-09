/* Tools tab: layers, anchor, align, fit, paste image, organize project, panel size. */
(function () {
  'use strict';
  const cep = window.__adobe_cep__;
  const view = document.getElementById('view'), SOLO = !view; // tools.html is the separate panel
  const status = document.getElementById('status');
  const get = (k, d) => { try { const v = localStorage.getItem('ql.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem('ql.' + k, JSON.stringify(v)); } catch (e) { /* not kept */ } };

  // runs inside After Effects (ES3)
  function make(type, parent, three, label, rgb) {
    var c = app.project.activeItem, sel, i, L, top = null, a = 1e9, b = -1e9, j, inSel;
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
  function place(path) {
    var c = app.project.activeItem, item;
    app.beginUndoGroup('Paste image');
    item = app.project.importFile(new ImportOptions(new File(path)));
    if (c instanceof CompItem) { c.layers.add(item); }
    app.endUndoGroup();
    return '';
  }

  const say = (t) => { if (t) document.getElementById('stMsg').textContent = t; };
  const run = (fn, ...args) => { if (cep) cep.evalScript(`(${fn.toString()})(${args.map((v) => JSON.stringify(v)).join(',')})`, say); };
  function paste() {
    cep.evalScript('app.project.file ? app.project.file.parent.fsName : ""', (dir) => {
      const fs = require('fs'), path = require('path');
      const out = path.join(dir || path.join(process.env.APPDATA, 'uitoolkit'), 'Pasted');
      try { fs.mkdirSync(out, { recursive: true }); } catch (e) { return say('Cannot create the folder'); }
      const file = path.join(out, `paste_${Date.now()}.png`);
      const ps = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $i=[Windows.Forms.Clipboard]::GetImage(); if($i){$i.Save('${file.replace(/'/g, "''")}',[Drawing.Imaging.ImageFormat]::Png)}`;
      require('child_process').execFile('powershell', ['-NoProfile', '-STA', '-Command', ps], () => { if (fs.existsSync(file)) run(place, file); else say('No image in the clipboard'); });
    });
  }

  const style = document.createElement('style');
  style.textContent = '#qlPage{flex:1;min-height:0;overflow:auto;padding:calc(12px*var(--k,1)) calc(10px*var(--k,1));color:#e8e8ea;font-size:calc(11px*var(--k,1))}#qlPage[hidden]{display:none}#qlPage::-webkit-scrollbar{display:none}'
    + '#qlPage h3{margin:0;font-size:14px}#qlPage h4{margin:4px 0 10px;font-size:9px;letter-spacing:.12em;color:#777;font-weight:600}'
    + '#qlPage .q-g{display:flex;gap:8px;align-items:stretch}#qlPage .q-l{display:grid;grid-template-columns:repeat(3,calc(34px*var(--k,1)));grid-auto-rows:calc(34px*var(--k,1));gap:5px;align-content:start}'
    + '#qlPage .q-r{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}#qlPage .q-row{flex:1;display:flex;align-items:stretch;gap:5px;margin:0;padding:0}'
    + '#qlPage button{font:inherit;color:inherit;background:linear-gradient(#222226,#1b1b1e);border:1px solid #2e2e33;border-radius:10px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:10px;padding:0}'
    + '#qlPage button:hover{border-color:var(--on,#ff1744);background:#27272c}#qlPage button:active{transform:scale(.96)}'
    + '#qlPage .q-big{flex:1;min-width:0;justify-content:flex-start;padding:0 12px;white-space:nowrap;overflow:hidden}#qlPage .q-big svg{flex:none;opacity:.7}'
    + '#qlPage .q-wide{grid-column:1/4}#qlPage .q-dot,#qlPage .q-gap{width:calc(34px*var(--k,1));flex:none}#qlPage .q-dot i{width:12px;height:12px;border-radius:50%}'
    + '#qlPage .q-o{display:flex;gap:6px;margin-top:10px}#qlPage .q-o label{padding:7px 14px;border-radius:20px;border:1px solid #2e2e33;cursor:pointer;color:#888}'
    + '#qlPage .q-o input{display:none}#qlPage .q-o label.sel{border-color:var(--on,#ff1744);color:#fff}';
  document.head.appendChild(style);

  const LABELS = ['#777', '#b53838', '#e4d84c', '#a9cbc7', '#e5bcc9', '#a9a9ca', '#e7c19e', '#b3c7b3', '#677de0', '#4aa44c', '#8e2c9a', '#e8920d', '#7f452a', '#f46dd6', '#3da2a5', '#a89677', '#1e401e'];
  const colors = get('colors', { null: 1, adj: 14, camera: 4, solid: 2 });
  const svg = (d, fill) => `<svg width="15" height="15" viewBox="0 0 16 16" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const ALIGN = [['⇤', 0, -1, 'Left'], ['↔', 1, -1, 'Center horizontally'], ['⇥', 2, -1, 'Right'], ['⤒', -1, 0, 'Top'], ['↕', -1, 1, 'Center vertically'], ['⤓', -1, 2, 'Bottom']];
  const IC = { null: 'M2.5 2.5h11v11h-11zM2.5 2.5l11 11M13.5 2.5l-11 11', adj: 'M2.5 2.5h11v11h-11zM8 5a3 3 0 100 6 3 3 0 100-6M8 5v6', camera: 'M2 5h3l1.2-2h3.6L11 5h3v8H2zM8 7a2 2 0 100 4 2 2 0 100-4', solid: 'M3 3h10v10H3z', fit: 'M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3', paste: 'M2 3h12v10H2zM2 11l3.5-3.5 3 3L11 8l3 3' };
  const row = (t, n) => `<div class="q-row"><button class="q-big" data-t="${t}">${svg(IC[t])}${n}</button><button class="q-dot" data-c="${t}" title="Label color"><i></i></button></div>`;
  const page = document.createElement('div');
  page.id = 'qlPage';
  page.hidden = true;
  page.innerHTML = '<div class="q-g"><div class="q-l">'
    + [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<button data-a="${i}" title="Anchor point">•</button>`).join('')
    + ALIGN.map(([i, x, y, t]) => `<button data-x="${x}" data-y="${y}" title="${t}">${i}</button>`).join('')
    + '<button class="q-wide" data-w="paste">' + svg(IC.paste) + 'Paste Image</button></div><div class="q-r">'
    + row('null', 'Null') + row('adj', 'Adjustment Layer') + row('camera', '3D Camera') + row('solid', 'Solid')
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
  pop.style.cssText = 'position:fixed;z-index:70;padding:8px;border-radius:12px;background:#151518;border:1px solid #333;color:#eee;font-size:11px';
  pop.hidden = true;
  document.body.appendChild(pop);
  const DEF = { null: '#B53838', adj: '#3DA2A5', camera: '#E5BCC9', solid: '#E4D84C' };
  Object.keys(DEF).forEach((k) => { if (typeof colors[k] !== 'string') colors[k] = DEF[k]; });
  const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  // After Effects labels are a fixed set: the closest one is used
  const labelOf = (h) => { const a = rgbOf(h); let best = 1, d = 9; for (let i = 1; i < LABELS.length; i++) { const l = LABELS[i], b = rgbOf(l.length === 7 ? l : '#777777'); const q = a.reduce((n, v, j) => n + (v - b[j]) ** 2, 0); if (q < d) { d = q; best = i; } } return best; };
  const hex = (h, v, w) => '#' + [5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return Math.round(255 * (w - w * v * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); }).join('').toUpperCase();
  const hsv = (c) => { const [r, g, b] = rgbOf(c), m = Math.max(r, g, b), d = m - Math.min(r, g, b); const h = !d ? 0 : m === r ? ((g - b) / d + 6) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, m ? d / m : 0, m]; };
  const SW = ['#00FF66', '#A6FF00', '#5B2EFF', '#FF003C', '#FFFFFF', '#08080F', '#22D3EE', '#FFC820', '#FF7A1A', '#F4489A', '#94A3B8', '#4400DD'];
  const palette = (type) => {
    let [h, v, w] = hsv(colors[type]);
    pop.style.cssText += ';left:auto;right:8px;top:56px;width:224px';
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
  window.__uiSize = (host, resized) => {
    const box = document.createElement('div');
    let open = false;
    const name = (v) => (v === 'auto' ? 'Automatic (from screen resolution)' : v + '%');
    const draw = () => {
      box.innerHTML = '<div class="ph cap">Interface size</div><div style="padding:2px 8px 8px">'
        + `<button data-open style="width:100%;display:flex;justify-content:space-between;padding:9px 12px;border-radius:9px;border:1px solid var(--on);background:#1c1c1f;color:inherit;font:inherit;cursor:pointer"><span>${name(size)}</span><span>${open ? '︿' : '﹀'}</span></button>`
        + (open ? '<div class="q-list" style="margin-top:4px;max-height:190px;overflow-y:auto;border-radius:9px;background:#2b2b2e;padding:4px">'
          + ['auto', 125, 120, 115, 110, 105, 100, 95, 90, 85, 80, 75].map((v) => `<button data-s="${v}" style="display:block;width:100%;text-align:left;padding:8px 10px;border:0;border-radius:7px;color:inherit;font:inherit;cursor:pointer;background:${String(size) === String(v) ? 'rgba(255,255,255,.1)' : 'transparent'};${String(size) === String(v) ? 'box-shadow:inset 3px 0 0 var(--on)' : ''}" onmouseover="this.style.filter='brightness(1.5)'" onmouseout="this.style.filter=''">${name(v)}</button>`).join('') + '</div>' : '')
        + '</div><hr>';
    };
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.s) { size = b.dataset.s === 'auto' ? 'auto' : Number(b.dataset.s); set('zoom', size); apply(); open = false; draw(); window.dispatchEvent(new Event('resize')); if (resized) resized(); }
      else { open = !open; draw(); }
    });
    draw();
    host.insertBefore(box, host.children[1] || null);
  };
  document.addEventListener('mousedown', (e) => { if (!pop.contains(e.target)) pop.hidden = true; });
  paint();
  const sizeBtn = document.createElement('button');
  sizeBtn.textContent = 'Size';
  sizeBtn.style.cssText = 'margin-left:auto;padding:0 12px';
  page.querySelector('.q-o').appendChild(sizeBtn);
  sizeBtn.onclick = () => { pop.innerHTML = ''; pop.onclick = null; pop.style.cssText += ';left:8px;right:8px;width:auto;top:40px'; window.__uiSize(pop); pop.hidden = false; };
  page.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b === sizeBtn) return;
    const d = b.dataset;
    if (d.c) palette(d.c);
    else if (d.t) run(make, d.t, P.checked, D.checked, labelOf(colors[d.t]), rgbOf(colors[d.t]));
    else if (d.a) run(tool, 'anchor', d.a % 3, Math.floor(d.a / 3));
    else if (d.x) run(tool, 'align', Number(d.x), Number(d.y));
    else if (d.w === 'paste') { if (cep) paste(); }
    else if (d.w) run(tool, d.w);
  });
})();
