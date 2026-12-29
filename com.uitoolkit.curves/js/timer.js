/* Time per project: counts while the panel is open and the project is being worked on. */
(function () {
  'use strict';
  const cep = window.__adobe_cep__;
  if (!cep || typeof require !== 'function') return;
  const fs = require('fs'), path = require('path');
  const dir = path.join(process.env.APPDATA || path.join(process.env.HOME, 'Library', 'Application Support'), 'uitoolkit');
  const file = path.join(dir, 'time.json');
  const IDLE = 5 * 60e3; // pause after 5 minutes without changes
  let mem = null, err = '';
  const load = () => {
    try { err = ''; return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) {
      if (e.code === 'ENOENT') { return mem || { last: 0, projects: {} }; }
      if (e instanceof SyntaxError) { // a half-written file (two panels write it): keep a copy, start again
        try { fs.renameSync(file, file + '.bad'); } catch (e2) { /* the file stays */ }
        return mem || { last: 0, projects: {} };
      }
      err = e.code || e.message; return mem || { last: 0, projects: {} }; // cannot be read: count in memory meanwhile
    }
  };
  // written to a temporary file and renamed, so a second panel never reads half of it
  const save = (d) => {
    mem = d;
    try { fs.mkdirSync(dir, { recursive: true }); const t = file + '.tmp' + process.pid; fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, file); } catch (e) { err = e.code || e.message; }
  };
  const fmt = (ms) => { const t = Math.floor(ms / 1000), two = (n) => String(n).padStart(2, '0'); return `${Math.floor(t / 3600)}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}`; };

  const btn = document.createElement('button');
  btn.style.cssText = 'flex:none;color:inherit;font:inherit;font-variant-numeric:tabular-nums';
  btn.textContent = '⏱ 0:00:00';
  document.getElementById('status').appendChild(btn);

  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;right:8px;bottom:28px;max-height:60%;overflow:auto;z-index:60;padding:10px;border-radius:12px;background:#151518;border:1px solid #333;color:#eee;font-size:11px';
  box.hidden = true;
  document.body.appendChild(box);
  const BTN = 'flex:none;border:0;background:transparent;color:#777;font:inherit;font-size:12px;line-height:1;padding:2px 4px;border-radius:5px;cursor:pointer';
  const list = () => {
    const d = load(); box.textContent = '';
    const rows = d ? Object.entries(d.projects).sort((a, b) => b[1] - a[1]) : [];
    (rows.length ? rows : [['No time yet', 0]]).forEach(([name, ms]) => {
      const r = document.createElement('div'), n = document.createElement('span'), t = document.createElement('b');
      r.style.cssText = 'display:flex;align-items:center;gap:8px;padding:3px 0';
      n.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      n.textContent = path.basename(name); n.title = name; t.textContent = fmt(ms);
      r.append(n, t);
      if (rows.length) { // remove this project from the list
        const x = document.createElement('button'); x.textContent = '✕'; x.title = 'Remove from the list';
        x.style.cssText = BTN;
        x.addEventListener('mouseenter', () => { x.style.color = '#ff5a5a'; x.style.background = 'rgba(255,90,90,.12)'; });
        x.addEventListener('mouseleave', () => { x.style.color = '#777'; x.style.background = 'transparent'; });
        x.addEventListener('click', (e) => { e.stopPropagation(); const cur = load(); delete cur.projects[name]; save(cur); list(); });
        r.appendChild(x);
      }
      box.appendChild(r);
    });
    if (rows.length > 1) { // clear everything: asks once more
      const c = document.createElement('button'); c.textContent = 'Clear all'; c.style.cssText = BTN + ';margin-top:6px;width:100%;border:1px solid #333;padding:6px';
      let armed = false, tm = 0;
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!armed) { armed = true; c.textContent = 'Click again to clear all'; c.style.color = '#ff5a5a'; tm = setTimeout(() => { armed = false; c.textContent = 'Clear all'; c.style.color = '#777'; }, 3000); return; }
        clearTimeout(tm); const cur = load(); cur.projects = {}; save(cur); list();
      });
      box.appendChild(c);
    }
  };
  btn.addEventListener('click', () => { box.hidden = !box.hidden; if (!box.hidden) list(); });

  // project path, then a mark that changes when you work
  const ASK = "(function(){try{var p=app.project,c=p.activeItem,s=[];try{s.push(p.revision);}catch(e){}if(c&&c.time!==undefined){s.push(c.id,c.time);}return (p.file?p.file.fsName:'Unsaved project')+'\\n'+s.join(',');}catch(e){return '';}})()";
  let mark = '', changed = Date.now();
  setInterval(() => cep.evalScript(ASK, (res) => {
    let [name, m] = String(res || '').split('\n');
    if (name === undefined || name === '') return;
    m = m || '-';
    const now = Date.now();
    if (m !== mark) { mark = m; changed = now; }
    const d = load();
    const idle = now - changed > IDLE;
    // "last" is shared, so two open panels never count the same seconds twice
    const add = Math.max(0, Math.min(now - d.last, 12e3));
    if (!idle) d.projects[name] = (d.projects[name] || 0) + add;
    d.last = now; save(d);
    btn.textContent = `${idle ? '⏸' : '⏱'} ${fmt(d.projects[name] || 0)}`;
    btn.title = `${path.basename(name)} · click: all projects` + (err ? ` · cannot save: ${err}` : '');
  }), 8000); // was every second: each call stops After Effects for a moment, and it ran even while you type in it
})();
