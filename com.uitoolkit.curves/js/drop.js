// Drag and drop: files or folders dragged from Explorer onto the panel. Each place that can use them registers a target with
// window.__uiDrop.add({ active() -> bool, label, accept(items) -> bool, drop(items) }); items are { path, dir, ext }.
// While something is dragged over the panel a frame shows what can be dropped on the open tab.
(function () {
  'use strict';
  if (typeof require !== 'function') return;
  const fs = require('fs'), path = require('path'), list = [];
  const say = (t, k) => { try { if (window.__uitoolkit && window.__uitoolkit.status) { window.__uitoolkit.status(t, k); return; } const m = document.getElementById('stMsg'); if (m) m.textContent = t; } catch (e) { /* no status line */ } };
  const hasFiles = (e) => { const t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, 'Files') >= 0; };
  const active = () => list.filter((t) => { try { return t.active(); } catch (e) { return false; } });

  const st = document.createElement('style');
  st.textContent = '.drop-ov{position:fixed;inset:6px;z-index:99999;display:none;align-items:center;justify-content:center;text-align:center;padding:18px;border:2px dashed var(--on,#ff1744);border-radius:14px;background:rgba(10,10,12,.86);color:#fff;font:600 13px/1.45 var(--font,Segoe UI,Arial,sans-serif);pointer-events:none}body.dropping .drop-ov{display:flex}';
  document.head.appendChild(st);
  const ov = document.createElement('div'); ov.className = 'drop-ov'; document.body.appendChild(ov);

  let depth = 0;
  const show = () => { const a = active(); ov.textContent = a.length ? a.map((t) => t.label).join(' · ') : 'Nothing can be dropped here'; document.body.classList.add('dropping'); };
  const hide = () => { depth = 0; document.body.classList.remove('dropping'); };
  document.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; show(); }, true);
  document.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = active().length ? 'copy' : 'none'; }, true);
  document.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) hide(); }, true);
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); hide();
    const items = Array.prototype.slice.call(e.dataTransfer.files || []).map((f) => {
      const p = f.path; let dir = false;
      try { dir = !!p && fs.statSync(p).isDirectory(); } catch (x) { /* gone */ }
      return { path: p, dir, ext: p ? path.extname(p).toLowerCase() : '' };
    }).filter((i) => i.path);
    if (!items.length) { say('Could not read what was dropped', 'err'); return; }
    const t = active().find((x) => { try { return x.accept(items); } catch (z) { return false; } });
    if (!t) { say('Nothing to do with that here', 'err'); return; }
    try { t.drop(items); } catch (z) { say('Could not use that: ' + (z && z.message), 'err'); }
  }, true);

  window.__uiDrop = { add: (t) => list.push(t) };
}());
