/* Library tab: a folder of clips as a grid. Click = import and place on the playhead. */
(function () {
  'use strict';
  const cep = window.__adobe_cep__, view = document.getElementById('view'), tabs = document.getElementById('tabs');
  if (!cep || typeof require !== 'function' || !view || !tabs) return;
  const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
  const get = (k, d) => { try { const v = localStorage.getItem('lib.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem('lib.' + k, JSON.stringify(v)); } catch (e) { /* not kept */ } };
  const say = (t) => { const m = document.getElementById('stMsg'); if (m && t) m.textContent = t; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const VIDEO = /\.(mp4|mov|m4v|mkv|avi|webm|mxf|wmv)$/i, ANIM = /\.gif$/i, IMG = /\.(png|jpe?g|webp|bmp|tiff?|psd)$/i;
  const url = (p) => 'file:///' + encodeURI(p.replace(/\\/g, '/').replace(/^\//, '')).replace(/#/g, '%23');
  const base = path.join(process.env.APPDATA || path.join(process.env.HOME || '', 'Library', 'Application Support'), 'uitoolkit');
  let root = get('root', ''), cur = get('cur', ''), pins = get('pins', []), cache = get('cache', path.join(base, 'library-cache'));
  let cols = get('cols', 0), q = '', ffmpeg = '', hasFF = null;
  const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent);

  // ffmpeg: the one shipped with the panel (bin/win or bin/mac), then AMVerge's, then the system one.
  // A bare "ffmpeg" does not work inside After Effects: it does not see your PATH (especially on a Mac).
  const extDir = () => { try { const p = decodeURI(cep.getSystemPath('extension')); return IS_MAC ? p.replace('file://', '') : p.replace('file:///', ''); } catch (e) { return ''; } };
  const ffList = () => {
    const exe = IS_MAC ? 'ffmpeg' : 'ffmpeg.exe', ed = extDir(), c = [], own = get('ffmpeg', '');
    if (own) c.push(own);
    if (ed) c.push(path.join(ed, 'bin', IS_MAC ? 'mac' : 'win', exe), path.join(ed, 'bin', exe));
    if (process.env.LOCALAPPDATA) c.push(path.join(process.env.LOCALAPPDATA, 'AMVerge', 'bin', 'amverge-x86_64-pc-windows-msvc', '_internal', exe));
    if (IS_MAC) c.push('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg');
    c.push('ffmpeg');
    return c;
  };
  const ffAll = [];
  const ffReady = (async () => {
    for (const c of ffList()) {
      if (c !== 'ffmpeg' && !fs.existsSync(c)) continue;
      if (IS_MAC && c.indexOf('/bin/') > -1) { try { fs.chmodSync(c, 0o755); } catch (e) { /* fine */ } try { cp.execFileSync('/usr/bin/xattr', ['-d', 'com.apple.quarantine', c], { stdio: 'ignore' }); } catch (e) { /* not quarantined */ } }
      const ok = await new Promise((r) => cp.execFile(c, ['-version'], { windowsHide: true, timeout: 5000 }, (e) => r(!e)));
      if (ok) ffAll.push(c);
    }
    ffmpeg = ffAll[0] || ''; hasFF = ffAll.length > 0;
    if (!hasFF) say('ffmpeg not found: only clips the browser can decode will have a preview');
  })();
  // the panel's own ffmpeg may be a small build: when it cannot read a file, the next one (AMVerge's, the system one) tries
  const errLine = (e, se) => { const t = String(se || (e && e.message) || '').trim().split(/\r?\n/).filter(Boolean).pop() || ''; return e && e.killed ? 'timed out' : t.slice(0, 160); };
  function ffTry(build, out, timeout, cb) {
    let i = 0, last = '';
    const next = () => {
      if (i >= ffAll.length) { cb(false, last); return; }
      const bin = ffAll[i++];
      const child = cp.execFile(bin, build(out), { windowsHide: true, timeout, maxBuffer: 1 << 24 }, (e, so, se) => {
        let n = 0; try { n = fs.statSync(out).size; } catch (x) { /* none */ }
        if (!e && n > 0) { cb(true, ''); return; }
        last = (errLine(e, se) || 'no frames decoded') + ' [' + path.basename(path.dirname(bin)) + ']';
        try { fs.unlinkSync(out); } catch (x) { /* none */ }
        next();
      });
      try { const os = require('os'); os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (x) { /* old Node: normal priority */ }
    };
    next();
  }
  const log = (t) => { try { fs.mkdirSync(cache, { recursive: true }); fs.appendFileSync(path.join(cache, 'library-log.txt'), new Date().toISOString() + ' ' + t + '\n'); } catch (e) { /* no log */ } };
  const vinfo = (f) => new Promise((r) => (ffAll.length ? cp.execFile(ffAll[0], ['-hide_banner', '-i', f], { windowsHide: true, timeout: 10000 }, (e, so, se) => { const m = /Video:[^\n\r]*/.exec(String(se)); r(m ? m[0].slice(0, 150) : String(se || '').trim().split(/\r?\n/).pop().slice(0, 150)); }) : r('')));

  // runs inside After Effects (ES3). Returns '' (done), a note, or 'ERR:' + reason
  function addClip(file, vid) {
    var f = new File(file), c = app.project.activeItem, item = null, made = false, i, it, L;
    if (!f.exists) { return 'ERR:File not found'; }
    for (i = 1; i <= app.project.numItems; i++) {
      it = app.project.item(i);
      if (it instanceof FootageItem && it.mainSource instanceof FileSource && it.mainSource.file && it.mainSource.file.fsName === f.fsName) { item = it; break; }
    }
    app.beginUndoGroup('Add clip');
    try {
      if (!item) { item = app.project.importFile(new ImportOptions(f)); made = true; }
      if (vid && (item.footageMissing || !item.hasVideo || !(item.duration > 0) || !(item.width > 0))) {
        if (made) { item.remove(); }
        app.endUndoGroup();
        return 'ERR:After Effects cannot read the video';
      }
      if (c instanceof CompItem) { L = c.layers.add(item); L.startTime = c.time; for (i = 1; i <= c.numLayers; i++) { c.layer(i).selected = false; } L.selected = true; }
      else { app.endUndoGroup(); return 'Imported (open a composition to place it)'; }
    } catch (e) { try { if (made && item) { item.remove(); } } catch (e2) { /* gone */ } app.endUndoGroup(); return 'ERR:' + String(e.message || e); }
    app.endUndoGroup();
    return '';
  }
  const addVia = (file, vid, cb) => cep.evalScript(`(${addClip.toString()})(${JSON.stringify(file)}, ${vid ? 'true' : 'false'})`, cb);
  // a clean copy for After Effects: h264 / yuv420p, full size, with sound, kept in the cache folder
  function convert(f, cb) {
    ffReady.then(() => {
      if (!hasFF) { cb('', 'ffmpeg not found'); return; }
      let st; try { st = fs.statSync(f); } catch (e) { cb('', 'file not found'); return; }
      const dir = path.join(cache, 'import');
      try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* later */ }
      const out = path.join(dir, path.basename(f).replace(/\.[^.]+$/, '') + '-' + key(f, st).slice(0, 8) + '.mp4');
      try { if (fs.statSync(out).size > 0) { cb(out); return; } } catch (e) { /* build */ }
      const tmp = out.replace(/\.mp4$/, '') + '.' + process.pid + '.tmp.mp4';
      ffTry((o) => ['-hide_banner', '-loglevel', 'error', '-y', '-fflags', '+genpts', '-i', f, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '3', '-crf', '14', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', o], tmp, 1800000, (ok, err) => {
        if (ok) { try { fs.renameSync(tmp, out); } catch (x) { ok = false; err = 'cannot save the copy'; } }
        if (!ok) log('convert failed: ' + f + ' | ' + err);
        cb(ok ? out : '', ok ? '' : err);
      });
    });
  }

  const style = document.createElement('style');
  style.textContent = '#libPage{flex:1;min-height:0;overflow:auto;padding:10px;color:#e8e8ea;font-size:calc(11px*var(--k,1))}#libPage[hidden]{display:none}#libPage::-webkit-scrollbar{width:6px}#libPage::-webkit-scrollbar-thumb{background:#333;border-radius:3px}'
    + '#libPage button,#libPage input{font:inherit;color:inherit;border:1px solid #2e2e33;border-radius:10px;background:linear-gradient(#222226,#1b1b1e)}#libPage button{cursor:pointer;padding:0 12px;height:calc(32px*var(--k,1));display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap}'
    + '#libPage button:hover{border-color:var(--on,#ff1744)}#libPage input{flex:1;min-width:0;height:calc(32px*var(--k,1));padding:0 10px;background:#121214}#libPage .lb-t{display:flex;gap:6px;margin-bottom:8px}'
    + '#libPage .lb-pin{height:28px;border-radius:8px}#libPage .lb-pin.on{border-color:var(--on);color:#fff}#libPage .lb-nav{display:flex;gap:6px;margin:8px 0}#libPage .lb-up{width:calc(40px*var(--k,1));height:calc(40px*var(--k,1));padding:0;flex:none}#libPage .lb-bc{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:calc(40px*var(--k,1));padding:6px 14px;border-radius:12px;background:#0e0e10;color:#888;font-size:calc(13px*var(--k,1))}#libPage .lb-bc b{color:#fff;cursor:default}#libPage .lb-bc a{cursor:pointer}#libPage .lb-bc a:hover{color:#fff}'
    + '#libPage .lb-fd{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(112px*var(--k,1)),1fr));gap:6px 8px;margin-bottom:10px}#libPage .lb-d{display:flex;align-items:center;gap:7px;height:calc(30px*var(--k,1));padding:0 10px;border-radius:9px;background:#17171a;border:1px solid #2a2a2f;color:#bbb;cursor:pointer;min-width:0}#libPage .lb-d:hover{border-color:var(--on);color:#fff}#libPage .lb-d span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#libPage .lb-gr{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(112px*var(--k,1)),1fr));gap:10px 8px}#libPage .lb-c{cursor:pointer;min-width:0}#libPage .lb-th{position:relative;aspect-ratio:16/9;border-radius:9px;overflow:hidden;background:#17171a;border:1px solid #2a2a2f;display:flex;align-items:center;justify-content:center;color:#555}'
    + '#libPage .lb-c:hover .lb-th{border-color:var(--on)}#libPage .lb-th.lb-busy::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:var(--on,#00ff66);transform-origin:left;animation:lbp 1s linear infinite}@keyframes lbp{from{transform:scaleX(0)}to{transform:scaleX(1)}}'
    + '#libPage .lb-th img{width:100%;height:100%;object-fit:cover;display:block}#libPage .lb-f{position:absolute;left:5px;top:5px;padding:1px 5px;border-radius:4px;background:rgba(0,0,0,.65);font-size:9px;font-weight:700}'
    + '#libPage .lb-n{margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#aaa;text-align:center}#libPage .lb-em{color:#777;text-align:center;padding:30px 10px;line-height:1.6}';
  document.head.appendChild(style);
  const page = document.createElement('div');
  page.id = 'libPage';
  page.hidden = true;
  view.parentNode.insertBefore(page, view.nextSibling);

  const svg = (d) => `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const tab = document.createElement('button');
  tab.className = 'tab pg';
  tab.title = 'Library';
  tab.innerHTML = svg('M2.5 3.5h11v9h-11zM6 3.5v9M10 3.5v9M2.5 7h3.5M10 7h3.5') + '<span class="tl">Library</span>';
  const show = (on) => { if (!on) stopPlay(); page.hidden = !on; view.style.display = on ? 'none' : ''; tab.classList.toggle('on', on); if (on) { tabs.querySelectorAll('[data-tab]').forEach((t) => t.classList.remove('on')); render(); } };
  tab.onclick = () => show(true);
  tabs.addEventListener('click', (e) => { const t = e.target.closest('[data-tab]'); if (t) { show(false); t.classList.add('on'); } });
  // the Library tab goes at the end, and the Render tab (added by the panel itself) after it
  const keep = () => { if (!tabs.contains(tab)) tabs.appendChild(tab); const r = tabs.querySelector('[data-tab="render"]'); if (r && tabs.lastElementChild !== r) tabs.appendChild(r); };
  new MutationObserver(keep).observe(tabs, { childList: true });
  keep();

  // thumbnails: ffmpeg when it exists, otherwise the browser decodes one frame
  const key = (f, st) => crypto.createHash('md5').update(f + '|' + st.size + '|' + st.mtimeMs).digest('hex');
  const queue = []; let busy = 0;
  const pump = () => {
    while (busy < 2 && queue.length) {
      const job = queue.shift(); busy++;
      job().then(() => { busy--; pump(); }, () => { busy--; pump(); });
    }
  };
  // -ss 1 on a clip shorter than 1 s gives no frame at all (and ffmpeg still exits with 0): then take the first frame
  const ffFrame = (f, out, ss) => new Promise((ok, no) => ffTry((o) => ['-hide_banner', '-loglevel', 'error', '-y'].concat(ss ? ['-ss', ss] : [], ['-i', f, '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '4', o]), out, 20000, (good, err) => (good ? ok() : no(new Error(err)))));
  const viaFF = (f, out) => ffFrame(f, out, '1').catch(() => ffFrame(f, out, ''));
  const viaVideo = (f, out) => new Promise((ok, no) => {
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto';
    const stop = setTimeout(() => no(new Error('timeout')), 6000);
    v.onerror = () => { clearTimeout(stop); no(new Error('decode')); };
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.onseeked = () => {
      try {
        const c = document.createElement('canvas'); c.width = 240; c.height = Math.round(240 * v.videoHeight / v.videoWidth) || 135;
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        fs.writeFileSync(out, Buffer.from(c.toDataURL('image/jpeg', 0.7).split(',')[1], 'base64')); clearTimeout(stop); v.removeAttribute('src'); v.load(); ok();
      } catch (e) { clearTimeout(stop); no(e); }
    };
    v.src = url(f);
  });
  function thumb(box, f) {
    queue.push(async () => {
      let st; try { st = fs.statSync(f); } catch (e) { return; }
      const out = path.join(cache, key(f, st) + '.jpg');
      if (!fs.existsSync(out)) {
        try { fs.mkdirSync(cache, { recursive: true }); } catch (e) { /* later */ }
        try { await ffReady; if (hasFF) await viaFF(f, out); else throw new Error('no ffmpeg'); } catch (e) { try { await viaVideo(f, out); } catch (e2) { lastErr[f] = String(e && e.message || e); vinfo(f).then((vi) => log('no thumbnail: ' + f + ' | ' + lastErr[f] + ' | ' + vi)); return; } }
      }
      if (box.isConnected) { box.querySelectorAll(':scope > img').forEach((x) => x.remove()); const im = document.createElement('img'); im.src = url(out); box.insertBefore(im, box.firstChild); } // no innerHTML here: it would re-create the playing hover <video> (without muted) and nobody could stop it
      if (/\.(gif)$/i.test(f) === false && VIDEO.test(f) && hasFF && !page.hidden) proxy(f, true); // the hover copy is made in the background
    });
    pump();
  }
  // ── preview proxy (the idea of AMVerge) ──
  // The panel is a Chromium: it plays only h264 / vp8 / vp9 in 4:2:0. HEVC, ProRes, 10-bit, 4:2:2, mpeg4, avi and so on
  // do not play. For such a clip a small h264 copy (480p, first 8 s, no sound) is made once and kept in the cache folder.
  const PLAY_CODEC = { h264: 1, vp8: 1, vp9: 1 }, PLAY_PIX = { yuv420p: 1, yuvj420p: 1 }, NEVER = /\.(avi|wmv|mxf)$/i;
  const infos = {}, proxies = {};
  // every clip goes through the proxy: clips cut without re-encoding (stream copy) start on a non-key frame,
  // the browser draws them half-torn / grey or not at all, even when codec and format look right
  const playable = (f) => infos[f] || (infos[f] = ffReady.then(() => !hasFF));
  const pjobs = []; let pbusy = 0;
  const ppump = () => { while (pbusy < 1 && pjobs.length) { const j = pjobs.shift(); pbusy++; j(() => { pbusy--; ppump(); }); } };
  const lastErr = {};
  const proxy = (f, low) => proxies[f] || (proxies[f] = new Promise((res) => {
    let st; try { st = fs.statSync(f); } catch (e) { res(''); return; }
    const out = path.join(cache, 'px-' + key(f, st) + '.mp4');
    try { if (fs.statSync(out).size > 0) { res(out); return; } } catch (e) { /* not built yet */ }
    pjobs[low ? 'push' : 'unshift']((done) => ffReady.then(() => {
      if (!hasFF) { res(''); done(); return; }
      try { fs.mkdirSync(cache, { recursive: true }); } catch (e) { /* later */ }
      const tmp = out.replace(/\.mp4$/, '') + '.' + process.pid + '.tmp.mp4';
      const build = (tolerant) => (o) => ['-hide_banner', '-loglevel', 'error', '-y'].concat(tolerant ? ['-fflags', '+genpts+discardcorrupt', '-err_detect', 'ignore_err', '-analyzeduration', '100M', '-probesize', '100M'] : [], ['-t', '8', '-i', f, '-map', '0:v:0', '-an', '-sn', '-dn', '-c:v', 'libx264', '-vf', "scale=-2:'min(480,ih)'", '-preset', 'ultrafast', '-threads', '2', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', o]);
      const fin = (ok, err) => {
        if (ok) { try { fs.renameSync(tmp, out); res(out); done(); return; } catch (x) { err = 'cannot save the copy'; } }
        vinfo(f).then((vi) => { lastErr[f] = (err || 'unknown') + (vi ? ' | ' + vi : ''); log('no preview: ' + f + ' | ' + lastErr[f]); res(''); done(); });
      };
      ffTry(build(false), tmp, 120000, (ok, err) => { if (ok) fin(true); else ffTry(build(true), tmp, 120000, (ok2, err2) => fin(ok2, err2 || err)); });
    }));
    ppump();
  }));

  const io = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) { io.unobserve(x.target); thumb(x.target, x.target.dataset.f); } }), { root: page, rootMargin: '200px' });

  const pick = (title, from, cb) => { const r = (window.cep.fs.showOpenDialogEx || window.cep.fs.showOpenDialog)(false, true, title, from || '', null); if (r && r.data && r.data[0]) cb(r.data[0].replace(/\//g, path.sep)); };
  function render() {
    if (!root) {
      page.innerHTML = '<div class="lb-em">Choose the folder with your clips.<br><br><button data-a="root" style="margin:auto">Choose folder</button></div>';
      return;
    }
    if (!cur || !cur.startsWith(root)) cur = root;
    let ents = [];
    try { ents = fs.readdirSync(cur, { withFileTypes: true }); } catch (e) { say('Cannot read the folder'); }
    const dirs = ents.filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    let files = ents.filter((d) => d.isFile() && (VIDEO.test(d.name) || ANIM.test(d.name) || IMG.test(d.name))).map((d) => d.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const needle = q.trim().toLowerCase();
    if (needle) files = files.filter((n) => n.toLowerCase().includes(needle));
    const rel = path.relative(root, cur).split(path.sep).filter(Boolean);
    let acc = root;
    const crumbs = [`<a data-go="${esc(root)}">Home</a>`].concat(rel.map((p, i) => { acc = path.join(acc, p); return i === rel.length - 1 ? `<b>${esc(p)}</b>` : `<a data-go="${esc(acc)}">${esc(p)}</a>`; }));
    stopPlay();
    page.innerHTML = '<div class="lb-t"><button data-a="root" title="Choose the folder with clips">' + svg('M8 3v10M3 8h10') + '</button>'
      + `<input id="libQ" placeholder="Search files..." value="${esc(q)}"></div>`
      + '<div class="lb-t"><button data-a="cf" style="flex:1">Cache folder</button><button data-a="cc" style="flex:1">Clear cache</button></div>'
      + '<div class="lb-t" style="flex-wrap:wrap">' + pins.map((p) => `<button class="lb-pin ${p === cur ? 'on' : ''}" data-go="${esc(p)}" data-pin="${esc(p)}" title="Right-click: remove">${esc(path.basename(p))}</button>`).join('')
      + (pins.includes(cur) || cur === root ? '' : '<button class="lb-pin" data-a="pin" title="Keep this folder as a tab">+</button>') + '</div>'
      + `<div class="lb-nav">${cur !== root ? `<button class="lb-up" data-up="1" title="Back">${svg('M10 3L5 8l5 5')}</button>` : ''}<div class="lb-bc">${crumbs.join(' <span>›</span> ')}</div></div>`
      + (dirs.length ? '<div class="lb-fd">' + dirs.map((d) => `<div class="lb-d" data-go="${esc(path.join(cur, d))}" title="${esc(d)}">${svg('M2 4.5h4l1.5 1.5H14v6.5H2z')}<span>${esc(d)}</span></div>`).join('') + '</div>' : '')
      + (files.length || dirs.length ? '<div class="lb-gr">'
        + files.map((n) => { const f = path.join(cur, n); const kind = ANIM.test(n) ? 'GIF' : IMG.test(n) ? 'IMG' : path.extname(n).slice(1).toUpperCase();
          return `<div class="lb-c" data-f="${esc(f)}" title="${esc(n)}"><div class="lb-th" data-f="${esc(f)}"${IMG.test(n) && !/psd|tiff?/i.test(n) ? '' : ' data-t="1"'}>${IMG.test(n) && !/psd|tiff?/i.test(n) ? `<img src="${url(f)}" loading="lazy">` : ''}<span class="lb-f">${kind}</span></div><div class="lb-n">${esc(n.replace(/\.[^.]+$/, ''))}</div></div>`; }).join('') + '</div>'
        : '<div class="lb-em">No clips here.</div>');
    grid();
    page.querySelectorAll('.lb-th[data-t]').forEach((b) => io.observe(b));
    page.querySelectorAll('.lb-th:not([data-t])').forEach((b) => { if (ANIM.test(b.dataset.f || '') && !b.querySelector('img')) b.insertAdjacentHTML('afterbegin', `<img src="${url(b.dataset.f)}">`); });
    const qi = page.querySelector('#libQ');
    qi.oninput = () => { q = qi.value; const pos = qi.selectionStart; render(); const n = page.querySelector('#libQ'); n.focus(); n.setSelectionRange(pos, pos); };
  }
  // hover = the clip plays: the original when the browser can decode it, otherwise the small h264 copy
  let play = null, hoverT = 0;
  const killVideo = (v) => { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* gone */ } v.remove(); };
  const stopPlay = () => {
    clearTimeout(hoverT);
    page.querySelectorAll('.lb-th video').forEach(killVideo); // safety net: no clip may keep playing after the hover
    if (!play) return;
    const p = play; play = null; clearTimeout(p.watch);
    if (p.v) { try { p.v.pause(); p.v.removeAttribute('src'); p.v.load(); } catch (e) { /* gone */ } p.v.remove(); }
    p.th.classList.remove('lb-busy');
  };
  function startPlay(th, f) {
    stopPlay();
    const mine = (play = { th, f, v: null, watch: 0 });
    const show = (src, onBad) => {
      if (play !== mine) return;
      const v = document.createElement('video');
      v.muted = true; v.defaultMuted = true; v.volume = 0; v.loop = true; v.autoplay = true; v.preload = 'auto'; v.playsInline = true;
      v.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;pointer-events:none';
      let bad = false;
      const fail = () => {
        if (bad || play !== mine) return;
        bad = true; clearTimeout(mine.watch);
        try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* gone */ }
        v.remove(); mine.v = null; onBad();
      };
      v.onerror = fail;
      v.onloadeddata = () => { if (!v.videoWidth) fail(); else { clearTimeout(mine.watch); th.classList.remove('lb-busy'); } }; // sound without a picture: codec not supported
      mine.v = v; v.src = url(src); th.appendChild(v);
      const pr = v.play(); if (pr && pr.catch) pr.catch(() => { if (v.error || !v.videoWidth) fail(); });
      clearTimeout(mine.watch); mine.watch = setTimeout(() => { if (play === mine && mine.v === v && v.readyState < 2) fail(); }, 5000); // big files need a moment
    };
    const viaProxy = () => {
      if (play !== mine) return;
      th.classList.add('lb-busy');
      proxy(f).then((p) => { if (play !== mine) return; if (!p) { th.classList.remove('lb-busy'); say('No preview: ' + (lastErr[f] || 'ffmpeg cannot read this file') + ' (' + path.basename(f) + ') - details: Cache folder / library-log.txt'); return; } show(p, () => th.classList.remove('lb-busy')); });
    };
    playable(f).then((ok) => { if (play !== mine) return; if (ok) show(f, viaProxy); else viaProxy(); });
  }
  page.addEventListener('mouseover', (e) => { const c = e.target.closest('.lb-c[data-f]'); if (!c || (e.relatedTarget && c.contains(e.relatedTarget))) return; if (VIDEO.test(c.dataset.f)) { const th = c.querySelector('.lb-th'), f = c.dataset.f; clearTimeout(hoverT); hoverT = setTimeout(() => startPlay(th, f), 120); } });
  page.addEventListener('mouseout', (e) => { const c = e.target.closest('.lb-c[data-f]'); if (c && !(e.relatedTarget && c.contains(e.relatedTarget))) stopPlay(); });
  // Ctrl + wheel: bigger or smaller tiles, like the graphs
  const grid = () => { const g = page.querySelector('.lb-gr'); if (g && cols) g.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`; };
  page.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const g = page.querySelector('.lb-gr');
    const now = cols || (g ? getComputedStyle(g).gridTemplateColumns.split(' ').length : 3);
    cols = Math.max(1, Math.min(8, now + (e.deltaY < 0 ? -1 : 1))); set('cols', cols); grid();
  }, { passive: false });
  let armed = 0;
  page.addEventListener('contextmenu', (e) => { const p = e.target.closest('[data-pin]'); if (p) { e.preventDefault(); pins = pins.filter((x) => x !== p.dataset.pin); set('pins', pins); render(); } });
  if (window.__uiDrop) {
    window.__uiDrop.add({
      active: () => !!page && page.offsetParent !== null, label: 'Drop the folder with your clips',
      accept: (it) => it.length === 1 && it[0].dir,
      drop: (it) => { root = cur = it[0].path; set('root', root); set('cur', cur); render(); }
    });
  }
  page.addEventListener('click', (e) => {
    const t = e.target;
    const a = t.closest('[data-a]');
    if (a) {
      const act = a.dataset.a;
      if (act === 'root') pick('The folder with your clips', root, (d) => { root = cur = d; set('root', root); set('cur', cur); render(); });
      else if (act === 'pin') { pins = pins.concat(cur); set('pins', pins); render(); }
      else if (act === 'cf') { try { fs.mkdirSync(cache, { recursive: true }); } catch (x) { /* exists */ } cp.exec(process.platform === 'win32' ? `explorer "${cache}"` : `open "${cache}"`); }
      else if (act === 'cc') {
        if (Date.now() - armed < 4000) { armed = 0; stopPlay(); Object.keys(proxies).forEach((k) => delete proxies[k]); let n = 0; try { fs.readdirSync(cache).forEach((x) => { const p = path.join(cache, x); try { fs.unlinkSync(p); n++; } catch (y) { try { fs.readdirSync(p).forEach((z) => fs.unlinkSync(path.join(p, z))); fs.rmdirSync(p); n++; } catch (w) { /* busy */ } } }); } catch (x) { /* no folder */ } say(n ? 'Cache cleared' : 'Cache is empty'); render(); }
        else { armed = Date.now(); say('Click Clear cache again to delete all thumbnails'); }
      }
      return;
    }
    if (t.closest('[data-up]')) { cur = path.dirname(cur); if (!cur.startsWith(root)) cur = root; set('cur', cur); render(); page.scrollTop = 0; return; }
    const go = t.closest('[data-go]');
    if (go) { cur = go.dataset.go; set('cur', cur); render(); page.scrollTop = 0; return; }
    const c = t.closest('.lb-c[data-f]'); // the picture inside has data-f too: closest('[data-f]') found it first and the click did nothing
    if (c) {
      const f = c.dataset.f, name = path.basename(f), vid = VIDEO.test(f);
      addVia(f, vid, (r) => {
        if (!(r && r.indexOf('ERR:') === 0)) { say(r || 'Added: ' + name); return; }
        if (!vid) { say('Import failed: ' + r.slice(4)); return; }
        say('After Effects cannot read ' + name + ': converting it (' + r.slice(4) + ')...');
        convert(f, (out, err) => {
          if (!out) { say('Import failed: ' + r.slice(4) + (err ? ' / converter: ' + err : '')); return; }
          addVia(out, true, (r2) => say(r2 && r2.indexOf('ERR:') === 0 ? 'Import failed: ' + r2.slice(4) : r2 || 'Added (converted copy): ' + name));
        });
      });
    }
  });
})();
