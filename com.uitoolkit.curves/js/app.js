/* uitoolkit — compact panel (CEP). Also runs in a plain browser in preview mode (actions are simulated). */
(() => {
  'use strict';

  // ───────────────────────── host bridge & storage
  const CEP = !!window.__adobe_cep__;
  const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent);
  // uitoolkit Labs, where the toolkit lives. Fallback addresses are tried in order if the main one doesn't answer.
  const SITES = ['https://github.com/darkfour124/Uitoolkit'];
  let SITE = SITES[0];
  const VERSION = '3.5.1';
  const HOST_V = 21; // the version of jsx/host.jsx this panel needs (After Effects keeps the old script until it is restarted)
  const LEGACY = false;
  const PPRO = false; // uitoolkit for After Effects (the same code runs the Premiere Pro panel with PPRO = true)
  const host0 = (fn, ...args) => new Promise((resolve) => {
    if (!CEP) return setTimeout(() => resolve(MOCK(fn, args)), 60);
    window.__adobe_cep__.evalScript(`${fn}(${args.map((a) => JSON.stringify(a)).join(',')})`, (res) => {
      try { resolve(JSON.parse(res)); } catch { resolve({ ok: false, error: res || 'Script error' }); }
    });
  });
  const hostRaw = async (fn, ...args) => {
    const node = CEP && typeof require === 'function';
    if (PPRO && node && (fn === 'nt_importImage' || fn === 'nt_importMedia') && args.length === 1) { try { const p = ppProbe(args[0]); args.push({ w: p.w, h: p.h, dur: p.dur }); } catch { /* placed at its own size */ } }
    if (PPRO) { const e = await ppHostEdit(fn, args, host0); if (e) return e; }
    const r = await host0(fn, ...args);
    if (PPRO && node && r && r.ok && /^nt_(mask|fluid|face)Info$/.test(fn) && r.path && !r.w) {
      try { const p = ppProbe(r.path); r.w = p.w; r.h = p.h; if (!r.fps) r.fps = p.fps || 30; r.frames = Math.max(1, Math.round((r.b - r.a) * r.fps)); } catch { /* the tool says it */ }
    }
    return r;
  };
  // ── Back: the toolkit's own actions, newest last. After Effects: each action is one undo step with a fingerprint
  // of the comp after it; Premiere Pro: its undo position. Back undoes the newest one only when the app is still
  // exactly as the toolkit left it, so it never undoes something you did yourself.
  const undoStack = [];
  let lastBtnLabel = '';
  const IS_RSV = typeof RSV !== 'undefined' && RSV;
  const UNDO_RO = /^nt_(context|\w*Info|pKeys|selFiles|extPath|pick\w*|orgScan|curveRead|presetInfo|presetSel|\w*Read|goTime|xformInfo|renderStatus|renderSave|renderQueue|thumbSel|capStyleSave|presetSave|layersSave|ppTaInfo|listEffects|aePresetFolder|aePresetPath|compGrab|deadGrab|relightFrame|undo\w*|captionInfo|ppMediaSize|ppExt|fp|maskSoft|renderStart)$/;
  let lastFn = ''; const recentFns = []; let lastDbg = null;
  const host = async (fn, ...args) => {
    if (window.__uiDlg && window.__uiDlg[fn]) { const dr = window.__uiDlg[fn](...args); if (dr) return dr; } // the modern Windows dialog; null = fall back to the ExtendScript one
    const ro = !CEP || IS_RSV || UNDO_RO.test(fn);
    let ix0 = null;
    if (!ro && PPRO) { try { const u = await host0('nt_undoIx'); if (u && u.ok) ix0 = u.ix; } catch { /* no undo position */ } }
    const track = CEP && !UNDO_RO.test(fn); if (fn !== 'nt_context') { lastFn = fn; recentFns.push(fn.replace(/^nt_/, '')); if (recentFns.length > 6) recentFns.shift(); }
    if (track) actMark(fn);
    const r = await hostRaw(fn, ...args);
    if (track) actMark(null);
    try {
      if (!ro && r && r.ok) {
        if (!PPRO && r.undo && r.fp) undoStack.push({ name: r.undo, fp: r.fp });
        else if (PPRO && ix0 !== null) { const u = await host0('nt_undoIx'); if (u && u.ok && u.ix > ix0) undoStack.push({ name: lastBtnLabel || fn.replace(/^nt_/, ''), ix: u.ix, n: u.ix - ix0 }); }
        if (undoStack.length > 30) undoStack.shift();
        backRefresh();
      }
    } catch { /* Back stays as it was */ }
    return r;
  };
  function backRefresh() {
    const b = document.getElementById('btnBack'); if (!b) return;
    const top = undoStack[undoStack.length - 1];
    b.hidden = !top || IS_RSV;
    if (top) b.title = `${tr('Back')} · ${tr('Undoes the toolkit’s last action')}: “${tr(top.name)}”`;
  }
  async function backAction() {
    const top = undoStack[undoStack.length - 1];
    if (!top) return status(tr('Nothing to undo'), 'err');
    const r = await host0('nt_undoLast', PPRO ? { ix: top.ix, n: top.n } : { fp: top.fp });
    if (r && r.ok) { undoStack.pop(); backRefresh(); const u = document.getElementById('stUndo'); if (u) u.hidden = true; return status(`${tr('Undone')}: “${tr(top.name)}”`, 'done'); }
    if (r && r.error === 'UNDO_CHANGED') { undoStack.length = 0; backRefresh(); return status(ERR.UNDO_CHANGED, 'err'); }
    status(ERR[r && r.error] || (r && r.error) || tr('Nothing to undo'), 'err');
  }
  document.addEventListener('pointerdown', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button'); if (!b || b.id === 'btnBack') return;
    const l = b.querySelector('.lbl'); const t = ((l && l.textContent) || (b.getAttribute('title') || '').split(' · ')[0] || b.textContent || '').trim();
    if (t) lastBtnLabel = t.slice(0, 40);
  }, true);
  // Which window this is: the main panel, or one of the extra windows a tool was dragged into (w2…w5)
  const WIN = (() => {
    try { const m = /\.(w\d)$/.exec((window.__adobe_cep__ && window.__adobe_cep__.getExtensionId()) || ''); if (m) return m[1]; } catch { /* preview */ }
    const q = /[?&]win=(w\d)/.exec(location.search); return q ? q[1] : 'main';
  })();
  // Settings: in After Effects they live in one file (uitoolkit/settings.json) shared by every window of the
  // panel; in a browser, in localStorage.
  const SFILE = (() => {
    try {
      if (!window.__adobe_cep__ || typeof require !== 'function') return null;
      const path = require('path'), os = require('os'), fs = require('fs');
      const base = /Mac/i.test(navigator.platform) ? path.join(os.homedir(), 'Library', 'Application Support') : (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'));
      const dir = path.join(base, 'uitoolkit'); if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      return path.join(dir, 'settings.json');
    } catch { return null; }
  })();
  let sCache = null, sTime = 0;
  function sLoad(force) {
    if (!SFILE) return;
    const fs = require('fs');
    try { const t = fs.statSync(SFILE).mtimeMs; if (!force && sCache && t === sTime) return; sCache = JSON.parse(fs.readFileSync(SFILE, 'utf8')); sTime = t; return; } catch { /* no file yet */ }
    if (!sCache) { // first launch with the file: settings of older versions come along
      sCache = {};
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.indexOf('uitoolkit-tk2-') === 0) { try { sCache[k.slice(10)] = JSON.parse(localStorage.getItem(k)); } catch { /* skip */ } } } } catch { /* none */ }
    }
  }
  function sWrite() { try { const fs = require('fs'); fs.writeFileSync(SFILE + '.tmp', JSON.stringify(sCache)); fs.renameSync(SFILE + '.tmp', SFILE); sTime = fs.statSync(SFILE).mtimeMs; } catch { /* read-only disk */ } }
  const store = {
    get(k, d) {
      if (SFILE) { sLoad(); return sCache && sCache[k] !== undefined && sCache[k] !== null ? JSON.parse(JSON.stringify(sCache[k])) : d; }
      try { const v = localStorage.getItem('uitoolkit-tk2-' + k); return v ? JSON.parse(v) : d; } catch { return d; }
    },
    set(k, v) {
      if (SFILE) { sLoad(); sCache[k] = v; sWrite(); return; }
      try { localStorage.setItem('uitoolkit-tk2-' + k, JSON.stringify(v)); } catch { /* ignore */ }
    },
  };
  // ───────────────────────── languages: the panel is written in English; other languages come from lang/xx.json
  // (English sentence → translation). Numbers and “quoted names” in a sentence become {0}, {1}… so one
  // entry covers every count and name.
  const UI_LANGS = [['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['pt', 'Português'], ['it', 'Italiano'], ['de', 'Deutsch'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['ro', 'Română'], ['cs', 'Čeština'], ['sk', 'Slovenčina'], ['hu', 'Magyar'], ['hr', 'Hrvatski'], ['sr', 'Српски'], ['bg', 'Български'], ['el', 'Ελληνικά'], ['uk', 'Українська'], ['sv', 'Svenska'], ['da', 'Dansk'], ['nb', 'Norsk'], ['fi', 'Suomi'], ['tr', 'Türkçe'], ['ru', 'Русский'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['ja', '日本語'], ['zh', '中文'], ['ko', '한국어'], ['id', 'Bahasa Indonesia'], ['vi', 'Tiếng Việt'], ['pcm', 'Naijá (Pidgin)'], ['ha', 'Hausa'], ['yo', 'Yorùbá'], ['ig', 'Igbo'], ['am', 'አማርኛ']];
  let LANG = store.get('lang', 'en'), DICT = null;
  const COLLECT = /[?&]collect/.test(location.search) ? new Set() : null;
  function loadLang(l) {
    DICT = null; if (l === 'en') { if (PPRO) DICT = {}; return; }
    try {
      let txt = '';
      if (window.__adobe_cep__ && typeof require === 'function') {
        let dir = decodeURI(window.__adobe_cep__.getSystemPath('extension')).replace(/^file:\/\/\/?/, IS_MAC ? '/' : '');
        txt = require('fs').readFileSync(require('path').join(dir, 'lang', l + '.json'), 'utf8');
      } else { const x = new XMLHttpRequest(); x.open('GET', 'lang/' + l + '.json', false); x.send(); txt = x.responseText; }
      DICT = JSON.parse(txt);
    } catch { DICT = PPRO ? {} : null; }
  }
  const SPLIT = /“[^”]*”|"[^"]*"|\d+(?:[.,:]\d+)*/g;
  const PP_EN = [
    [/\bPrecomposed as\b/g, 'Nested as'], [/\bPrecomp each\b/g, 'Nest each'], [/\bPrecompose\b/g, 'Nest'], [/\bPrecomp\b/g, 'Nest'], [/New solid \(pick a color\)/g, 'New color matte (pick a color)'], [/\bCreate solid\b/g, 'Create color matte'], [/\bNew solid\b/g, 'New color matte'], [/^Solid$/g, 'Color matte'], [/^Adjust$/g, 'AdjustmentQQlayer'], [/^Decompose precomp$/g, 'Unnest'], [/^Decomp$/g, 'Un-nest'],
    [/the start and end of the work area \(B and N\)/g, 'the In and Out points (I and O)'], [/\(B and N\)/g, '(I and O)'],
    [/Only the work area/g, 'Only between In and Out'], [/Work area only/g, 'In to Out only'], [/work area/g, 'In/Out range'], [/Work area/g, 'In to Out'],
    [/ \(also on the last mask\)/g, ''], [/a new layer above the clip/g, 'a new clip on the track above'], [/layer above the clip/g, 'clip on the track above'],
    [/After Effects/g, 'Premiere Pro'],
    [/\bcompositions\b/g, 'sequences'], [/\bComposition\b/g, 'Sequence'], [/\bcomposition\b/g, 'sequence'],
    [/\bprecomps\b/g, 'nested sequences'], [/\bprecomp\b/g, 'nested sequence'],
    [/\bcomps\b/g, 'sequences'], [/\bcomp\b/g, 'sequence'], [/\bComp\b/g, 'Sequence'],
    [/\blayers\b/g, 'clips'], [/\bLayers\b/g, 'Clips'], [/\blayer\b/g, 'clip'], [/\bLayer\b/g, 'Clip'],
  ];
  const ppEn = (k) => PP_EN.reduce((a, [re, to]) => a.replace(re, to), k.replace(/(adjustment) (layer)/gi, '$1QQ$2')).replace(/QQ/g, ' ');
  // a sentence not translated for Premiere Pro yet: the After Effects translation, with the words that change
  const PP_LANG = {
    fr: [[/Précomposé en/g, 'Imbriqué en'], [/Précomp chaque/g, 'Imbriquer chacun'], [/Précomposer/g, 'Imbriquer'], [/\bPrécomp\b/g, 'Imbriquer'], [/\bprécomps\b/g, 'séquences imbriquées'], [/\bprécomp\b/g, 'séquence imbriquée'], [/Nouveau solide/g, 'Nouveau cache couleur'], [/le solide/g, 'le cache couleur'], [/^Solide$/g, 'Cache couleur'], [/\bcalques\b/g, 'clips'], [/\bcalque\b/g, 'clip'], [/\bCalques\b/g, 'Clips'], [/\bCalque\b/g, 'Clip'], [/\bcompositions\b/g, 'séquences'], [/\bcomposition\b/g, 'séquence'], [/\bCompositions\b/g, 'Séquences'], [/\bComposition\b/g, 'Séquence'], [/\bcompos\b/g, 'séquences'], [/\bcompo\b/g, 'séquence'], [/\bCompo\b/g, 'Séquence'], [/zone de travail \(B et N\)/g, 'points d’entrée et de sortie (I et O)'], [/la zone de travail/g, 'l’entrée/sortie'], [/zone de travail/g, 'entrée/sortie']],
  };
  const ppLang = (t) => (PP_LANG[LANG] || []).reduce((a, [re, to]) => a.replace(re, to), String(t).replace(/After Effects/g, 'Premiere Pro').replace(/(calque)( d.effets)/gi, '$1QQ$2')).replace(/QQ/g, '');
  function tr(t) {
    const s0 = String(t), core = s0.trim();
    if (!core || !/[A-Za-z]/.test(core)) return s0;
    const vals = [], key0 = core.replace(SPLIT, (m) => { vals.push(m); return '{' + (vals.length - 1) + '}'; });
    const fill = (d) => d.replace(/\{(\d)\}/g, (m, i) => (vals[i] !== undefined ? vals[i] : ''));
    const key = PPRO ? ppEn(key0) : key0, coreP = PPRO ? fill(key) : core;
    if (COLLECT) COLLECT.add(key);
    if (PPRO && core === 'Adjust' && (!DICT || !DICT[coreP])) return s0.replace(core, 'Adj. la‍yer');
    if (!DICT) return PPRO ? s0.replace(core, coreP) : s0;
    let out = DICT[coreP]; if (out === undefined && DICT[key] !== undefined) out = fill(DICT[key]);
    if (out === undefined && PPRO) { let o2 = DICT[core]; if (o2 === undefined && DICT[key0] !== undefined) o2 = fill(DICT[key0]); if (o2 !== undefined) out = ppLang(o2); }
    if (out === undefined) return PPRO ? s0.replace(core, coreP) : s0;
    return s0.replace(core, out);
  }
  const trTip = (t) => String(t).split(' · ').map(tr).join(' · ');
  function trNode(root) {
    if (!DICT && !COLLECT) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentNode && /^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    let n; while ((n = w.nextNode())) { const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
    if (root.querySelectorAll) [root, ...root.querySelectorAll('[placeholder],[title],[data-tip]')].forEach((el) => { if (!el.getAttribute) return; if (COLLECT && el.dataset && el.dataset.tip) trTip(el.dataset.tip); if (el.placeholder) { const v = tr(el.placeholder); if (v !== el.placeholder) el.placeholder = v; } if (COLLECT && el.title) trTip(el.title); });
  }
  function startI18n() {
    loadLang(LANG);
    document.documentElement.lang = LANG;
    new MutationObserver((ms) => { if (!DICT && !COLLECT) return; ms.forEach((m) => { if (m.type === 'characterData') { const v = tr(m.target.nodeValue); if (v !== m.target.nodeValue) m.target.nodeValue = v; } else m.addedNodes.forEach((x) => { if (x.nodeType === 3) { const v = tr(x.nodeValue); if (v !== x.nodeValue) x.nodeValue = v; } else if (x.nodeType === 1) trNode(x); }); }); })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
    trNode(document.body);
  }
  window.__i18nKeys = () => (COLLECT ? [...COLLECT] : []);
  if (COLLECT) { window.__ppEn = (k) => ppEn(k); setTimeout(() => { window.__ERR = ERR; }, 0); }
  const ERR = {
    UNDO_CHANGED: 'Something changed after the toolkit’s last action: to undo it, use Ctrl+Z (Cmd+Z on Mac) or Edit › History in the app',
    STYLE_OLD: 'This style was saved by another version: make it again with Create style, then Save style',
    NOTHING_SELECTED: 'Select one or more layers first',
    NO_THUMB: 'This After Effects can’t make the picture of the selection',
    PRESET_GONE: 'The preset file isn’t there anymore: import it again',
    NO_SILENCE: 'No silence found in the selected layers: raise the threshold',
    COMP_OLD_AE: 'This After Effects can’t render frames for the panel: update to After Effects 2023 or newer',
    COMP_RENDER: 'After Effects couldn’t render the comp for the panel: try again, or select a video layer',
    PP_SIZE: 'The size of this clip couldn’t be read', PP_STAB: 'Warp Stabilizer wasn’t found in this Premiere Pro', RV_STAB: 'DaVinci Resolve couldn’t stabilize the selected clips (Studio feature in some versions): use the Inspector › Stabilization', RV_MARKER: 'DaVinci Resolve didn’t take the markers', FIT_ANIM: 'The scale of these clips is animated: remove its keyframes first', STAB_FAIL: 'Warp Stabilizer couldn’t be added to this layer', NO_SCENES: 'No change of shot found: raise the sensitivity', NO_REFRAME: 'Nothing to reframe',
    NO_COMP: 'Open a composition first', NO_SELECTION: 'Select one or more layers', NO_KEYS: 'Select two keyframes or more',
    NO_AUDIO: 'Select a layer with audio', NO_STYLE: 'Copy a style first', CANNOT_ADD: 'This effect can’t go on that layer',
    NO_AUDIO_SEL: 'Select a layer with sound (WAV, MP3, MP4, MOV…) or a precomp',
    NO_AUDIO_IN_COMP: 'No sound inside this precomp', NO_AUDIO_COMP: 'No sound in this comp',
    NO_PRECOMP: 'Select a precomp layer', NO_BEATS: 'Find the beats first', NEED_TWO: 'Select two layers or more',
    NO_CUTS: 'No beat falls inside the selected clips', NO_TEXT: 'Select one or more text layers', MASK_SELECT: 'Select a video layer (a clip from a file, not a precomp or a picture)', MASK_REMAP: 'This layer is time-remapped or reversed: precompose it first, or turn that off', MASK_SHORT: 'The visible part of this layer is too short', NO_KEYS_BOUNCE: 'Elastic and Bounce play after keyframes: animate the layer first, or pick an appear style (Pop, Drop, Slide, Spin)',
    BOX_TEXT: 'Paragraph (box) text can’t be split yet: use point text (click once with the Text tool)', NOTHING_TO_SPLIT: 'Only one piece: nothing to split',
    NO_WORDS: 'No speech found in this part', LAYERS_NOT_FFX: 'A comp or layers can’t become an After Effects preset (.ffx only holds effects and animation): it stays here. Click it to add the comp to any comp, in any project', TOO_MANY_LAYERS: 'Too many layers inside (1500 max)', TOO_DEEP: 'Precomps nested too deep (12 levels max)', CLIP_TOO_LONG: 'This clip is too long to check at once (9000 frames max): trim it or split it first', LAYER_MOVED: 'The checked layer moved or was renamed: check it again', LAYER_GONE: 'This layer isn’t in this comp anymore: select it and try again', IMPORT_FAIL: 'This picture couldn’t be imported: save it as PNG or JPG and try again', NO_TIME_REMAP: 'This layer can’t be time-remapped (a still image?)', NOTHING_LEFT: 'Every frame looks bad: lower the sensitivity', PRESET_NO_MATCH: 'Nothing to apply on this layer (the preset needs a property it doesn’t have)', NO_TEXT_IN_COMP: 'No text layer in this composition',
    NO_FILE: 'The downloaded file is missing: try again', NO_EFFECTS: 'This layer has no effects', NO_EXPRESSIONS: 'No expression on this layer', NO_PROPERTY: 'Select the property to put the expression on (or a layer that has it)',
    CANT_CREATE: 'Select a layer to apply it to: this kind of layer can’t be created from a preset',
    RELIGHT_SELECT: 'Select the layer to light: a video, an image, a text or a precomp', RELIGHT_GONE: 'This light is no longer in the comp: click refresh', NO_GRAB: 'After Effects couldn’t render the frame here (After Effects 2022 or newer is needed)',
    UP_SELECT: 'Select a video or an image layer (a file, not a precomp)', FACE_SELECT: 'Select a video layer with a face (a video file, not a precomp)', FACE_OTHER: 'Select the video, then Ctrl-click (Cmd on Mac) the layer that should follow the face',
    FACE_NONE: 'No face was found in this part of the clip', COLOR_SELECT: 'Select the video or image layer to color (a file, not a precomp)', COLOR_FX: 'Lumetri Color couldn’t be added to this layer', LUMETRI_NAMES: 'Lumetri Color’s settings weren’t found (After Effects in another language?): send uitoolkit › ai › lumetri-controls.json to GitHub',
    FLUID_SELECT: 'Select a video layer (a video file, not a precomp or an image)', WA_OUTSIDE: 'The work area doesn’t cover this layer: move the work area (B and N) over it, or turn off “Only the work area”',
    RENDER_UNSAVED: 'Save the project once first (File › Save): the render uses the saved file', RENDER_SAVE: 'The project couldn’t be saved: save it yourself, then render again',
    RENDER_NO_AERENDER: 'aerender wasn’t found next to After Effects: repair After Effects in Creative Cloud, or use the Render Queue', RENDER_FAIL: 'The render stopped', RENDER_NO_TEMPLATE: 'This After Effects has no output template to render with',
    VOICE_SELECT: 'Select a clip with sound (a video or audio file, not a precomp)', VOICE_REMAP: 'This layer is time-stretched, remapped or reversed: precompose it first, or turn that off', VOICE_SHORT: 'The visible part of this layer is too short', VOICE_READ: 'The sound of this clip couldn’t be read', VOICE_FAIL: 'The voice couldn’t be isolated', VOICE_NONE: 'No voice or background layer here yet: isolate a voice first', MASK_GONE: 'The mask is no longer in the project: make it again',
  };

  // ───────────────────────── icons
  const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICON = {
    create: I('<path d="M12 5v14M5 12h14"/>'),
    curves: I('<path d="M4 19C10 19 9 5 20 5"/>'),
    beat: I('<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>'),
    layers: I('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'),
    style: I('<path d="M14 4l6 6-9 9H5v-6z"/><path d="M12 6l6 6"/>'),
    effects: I('<path d="M12 4v4M12 16v4M4 12h4M16 12h4M6.5 6.5l2.5 2.5M15 15l2.5 2.5M6.5 17.5 9 15M15 9l2.5-2.5"/>'),
    listv: I('<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r=".9"/><circle cx="4" cy="12" r=".9"/><circle cx="4" cy="18" r=".9"/>'),
    gridv: I('<rect x="4" y="4" width="7" height="7" rx="1.6"/><rect x="13" y="4" width="7" height="7" rx="1.6"/><rect x="4" y="13" width="7" height="7" rx="1.6"/><rect x="13" y="13" width="7" height="7" rx="1.6"/>'),
    upload: I('<path d="M12 15V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15"/>'),
    search: I('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>'),
    sliders: I('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
    menu: I('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
    text: I('<path d="M6 6h12M12 6v13"/>'),
    adjustment: I('<circle cx="12" cy="12" r="7"/><path d="M12 5a7 7 0 0 1 0 14z" fill="currentColor"/>'),
    solid: I('<rect x="5" y="5" width="14" height="14" fill="currentColor" stroke="none"/>'),
    null: I('<rect x="5" y="5" width="14" height="14" stroke-dasharray="2.5 2.5"/>'),
    shape: I('<path d="M12 4l8 14H4z"/>'),
    camera: I('<rect x="3" y="7" width="12" height="10"/><path d="m15 11 6-3v8l-6-3"/>'),
    image: I('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m5 18 5-5 3 3 2-2 4 4"/>'),
    tools: I('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><path d="M16.5 13v7M13 16.5h7"/>'),
    mine: I('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><path d="M16.5 13.5v6M13.5 16.5h6"/>'),
    edit: I('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
    up: I('<path d="m6 15 6-6 6 6"/>'),
    down: I('<path d="m6 9 6 6 6-6"/>'),
    check: I('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
    lock: I('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    unlock: I('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.8"/>'),
    bounce: I('<path d="M3 20h18"/><path d="M5 20c0-9 3-14 4-14s1.5 7 3 7 1.5-4 3-4 1 2 2 2 1-1 2-1"/>'),
    mask: I('<circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c.6-4.2 3.2-6.4 6.5-6.4s5.9 2.2 6.5 6.4"/><path d="M3 4v3M3 4h3M21 4v3M21 4h-3M3 20v-3M3 20h3M21 20v-3M21 20h-3" stroke-width="1.5"/>'),
    link: I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
    light: I('<circle cx="12" cy="10" r="5"/><path d="M10 18h4M11 21h2"/>'),
    plus: I('<path d="M12 6v12M6 12h12"/>'),
    x: I('<path d="M7 7l10 10M17 7 7 17"/>'),
    trash: I('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>'),
    copy: I('<rect x="9" y="9" width="11" height="11"/><path d="M15 9V4H4v11h5"/>'),
    eye: I('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    chevL: I('<path d="M15 6l-6 6 6 6"/>'), chevR: I('<path d="M9 6l6 6-6 6"/>'),
    paste: I('<rect x="5" y="5" width="14" height="16"/><path d="M9 3h6v4H9z"/>'),
    precomp: I('<rect x="4" y="4" width="16" height="16"/><rect x="8" y="8" width="8" height="8"/>'),
    precompEach: I('<rect x="2.5" y="5" width="9" height="14" rx="1"/><rect x="5" y="9" width="4" height="6"/><rect x="12.5" y="5" width="9" height="14" rx="1"/><rect x="15" y="9" width="4" height="6"/>'),
    decomp: I('<rect x="4" y="4" width="10" height="10"/><rect x="10" y="10" width="10" height="10"/>'),
    rename: I('<path d="M4 8h9M4 13h6M4 18h8"/><path d="m14 19 6-6-2-2-6 6v2z"/>'),
    anchor: I('<circle cx="12" cy="12" r="2.5"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/>'),
    star: I('<path d="M12 4l2.4 5 5.6.8-4 3.9 1 5.5L12 16.6 7 19.2l1-5.5-4-3.9 5.6-.8z"/>'),
    starOn: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 4l2.4 5 5.6.8-4 3.9 1 5.5L12 16.6 7 19.2l1-5.5-4-3.9 5.6-.8z"/></svg>',
    play: I('<path d="M7 5v14l11-7z"/>'),
    marker: I('<path d="M7 4h10v9l-5 6-5-6z"/>'),
    fit: I('<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>'),
    keep: I('<path d="M4 18C9 18 9 6 14 6h6"/><path d="M4 4v16"/>'),
    off: I('<circle cx="12" cy="12" r="8"/><path d="m6.5 17.5 11-11"/>'),
    dup: I('<rect x="8" y="8" width="12" height="12"/><path d="M16 8V4H4v12h4"/><path d="M14 11v6M11 14h6"/>'),
    invert: I('<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>'),
    stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/></svg>',
    playOn: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 5v14l11-7z"/></svg>',
    reload: I('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>'),
    back: I('<path d="M15 5l-7 7 7 7"/>'),
    snap: I('<path d="M6 4v16M18 4v16"/><rect x="9" y="9" width="6" height="6"/>'),
    seq: I('<path d="M4 6h5M8 12h6M13 18h7"/>'),
    undo: I('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
    fxBlur: I('<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.5" stroke-dasharray="1.5 2.5"/><circle cx="12" cy="12" r="9.5" stroke-dasharray="1 3.5" opacity=".6"/>'),
    fxColor: I('<path d="M12 3.5c3 3.6 6 6.8 6 10.2a6 6 0 0 1-12 0c0-3.4 3-6.6 6-10.2z"/><path d="M12 19.7a6 6 0 0 0 6-6H6" fill="currentColor" stroke="none" opacity=".9"/>'),
    fxDistort: I('<path d="M3 8c3-3 6 3 9 0s6-3 9 0M3 16c3-3 6 3 9 0s6-3 9 0"/>'),
    fxGenerate: I('<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m12 8 1.3 2.7L16 12l-2.7 1.3L12 16l-1.3-2.7L8 12l2.7-1.3z" fill="currentColor"/>'),
    fxLight: I('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>'),
    fxNoise: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="6" r="1.3"/><circle cx="12" cy="8" r="1.3"/><circle cx="18" cy="5" r="1.3"/><circle cx="8" cy="13" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="5" cy="19" r="1.3"/><circle cx="12" cy="18" r="1.3"/><circle cx="19" cy="17" r="1.3"/></svg>',
    fxKey: I('<circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/>'),
    fx3d: I('<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>'),
    fxTime: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    fxTransition: I('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M12 5v14" stroke-dasharray="2 2"/><path d="M3.5 19 12 5" />'),
    fxText: I('<path d="M6 6h12M12 6v13"/>'),
    fxAudio: I('<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>'),
    fxShadow: I('<rect x="4" y="4" width="11" height="11" rx="2"/><path d="M19 9v8a2 2 0 0 1-2 2H9" opacity=".6"/>'),
    cut: I('<circle cx="6" cy="7" r="2.5"/><circle cx="6" cy="17" r="2.5"/><path d="M8.2 8.3 20 17M8.2 15.7 20 7"/>'),
    captions: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 13h4M13 13h4M7 16h7M16 16h1"/>'),
    split: I('<path d="M4 8h4M10 8h4M16 8h4"/><path d="M4 15h4M12 13v4M16 15h4" opacity=".55"/>'),
    zin: I('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5M11 8.5v5M8.5 11h5"/>'),
    zout: I('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5M8.5 11h5"/>'),
    swap: I('<path d="M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3"/>'),
    frame: I('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
    download: I('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
    select: I('<path d="M4 4h4M4 4v4M20 4h-4M20 4v4M4 20h4M4 20v-4M20 20h-4M20 20v-4"/><path d="M9 9h6M12 9v7"/>'),
    presets: I('<path d="M6 3h12v18l-6-4-6 4z"/>'),
    frames: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M16 5v14"/><path d="M10.5 10.5l3 3M13.5 10.5l-3 3"/>'),
    folder: I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    folderPlus: I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>'),
    expr: I('<path d="M8 5c-2 0-2 1.5-2 3.5S5 12 4 12c1 0 2 1.5 2 3.5S6 19 8 19M16 5c2 0 2 1.5 2 3.5s1 3.5 2 3.5c-1 0-2 1.5-2 3.5S18 19 16 19"/>'),
    words: I('<path d="M4 7h7M4 12h5M4 17h7"/><path d="M15 7h5M15 12h5M15 17h5"/>'),
    render: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z" fill="currentColor"/>'),
    voice: I('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
    gpu: I('<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M8 10h8v4H8zM7 3v3M12 3v3M17 3v3M7 18v3M12 18v3M17 18v3"/>'),
    brush: I('<path d="M14 4l6 6-8 8H6v-6z"/><path d="M4 20c1-3 2-4 4-4"/>'),
    stack: I('<path d="M4 17c3 0 4-6 8-6s5 6 8 6"/><path d="M4 11c3 0 4-5 8-5s5 5 8 5" opacity=".55"/>'),
    magic: I('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>'),
    utils: I('<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17v3h3l5.2-5.2a4 4 0 0 0 5.3-5.3L15 12l-3-3z"/>'),
    fluid: I('<circle cx="17" cy="12" r="3.2"/><path d="M3 9h7M5 12h7M3 15h7" opacity=".5"/><path d="M10.5 9.5c1 .7 1.6 1.5 1.8 2.5" opacity=".3"/>'),
    keys: I('<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7.5 14h9"/>'),
    upscale: I('<rect x="3" y="11" width="10" height="10" rx="1.5"/><path d="M13 3h8v8M21 3l-8 8"/>'),
    face: I('<circle cx="12" cy="12.5" r="7.5"/><path d="M9.3 11h.01M14.7 11h.01M9.5 15.2c1.4 1.1 3.6 1.1 5 0"/><path d="M8 3.5h8" opacity=".55"/>'),
    textanim: I('<path d="M3.5 18 8 6h1.2l4.5 12"/><path d="M5.1 14h7.2"/><path d="M16 8.5h4.5M17.2 12.5h3.3M18.4 16.5h2.1" opacity=".6"/>'),
    relight: I('<circle cx="10" cy="9" r="3.2"/><path d="M4.2 20.5c.7-3.9 3-6.4 5.8-6.4s5.1 2.5 5.8 6.4"/><path d="M19 2.8v2.2M21.6 5.6h-2.2M20.9 3.7l-1.5 1.5"/><path d="M13.6 7.3c.9.5 1.4 1.3 1.6 2.4" opacity=".6"/>'),
    color: I('<circle cx="9" cy="9" r="5.5"/><circle cx="15" cy="9" r="5.5" opacity=".7"/><circle cx="12" cy="14.5" r="5.5" opacity=".45"/>'),
    silence: I('<path d="M3 10v4M6 7v10M9 9.5v5"/><path d="M12 12h3" stroke-dasharray="1 2.2"/><path d="M18 8v8M21 10.5v3"/>'),
  };
  Object.assign(ICON, {
    fitc: I('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M8 9.5 5.5 12 8 14.5M16 9.5l2.5 2.5-2.5 2.5M5.5 12h13"/>'),
    fill: I('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M7 9V7h2M17 9V7h-2M7 15v2h2M17 15v2h-2"/><rect x="7" y="9" width="10" height="6" rx="1" fill="currentColor" stroke="none" opacity=".45"/>'),
    stabilize: I('<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>'),
    scenes: I('<rect x="3" y="6" width="7" height="12" rx="1.2"/><rect x="14" y="6" width="7" height="12" rx="1.2"/><path d="M12 3v18" stroke-dasharray="2 2.2"/>'),
    head: I('<circle cx="12" cy="10" r="3.6"/><path d="M5.8 20c.7-3.6 3.1-5.6 6.2-5.6s5.5 2 6.2 5.6"/><path d="M3 7V4h3M21 7V4h-3M3 17v3h3M21 17v3h-3"/>'),
    organize: I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M7 11h4M7 14h7M7 17h3" opacity=".7"/>'),
  });
  // effect family → icon (category names come from After Effects' own menu)
  function fxIcon(f) {
    const c = (f.c || '').toLowerCase(), n = (f.n || '').toLowerCase();
    if (/shadow|bevel/.test(n)) return ICON.fxShadow;
    if (/glow|light|lens flare|shine/.test(n)) return ICON.fxLight;
    if (/blur|sharp/.test(c) || /blur/.test(n)) return ICON.fxBlur;
    if (/color|lumetri|curves|levels|tint|hue|exposure/.test(c + ' ' + n)) return ICON.fxColor;
    if (/distort|warp|displace|transform|bulge|twirl/.test(c + ' ' + n)) return ICON.fxDistort;
    if (/generate|fill|ramp|gradient|stroke/.test(c + ' ' + n)) return ICON.fxGenerate;
    if (/stylize/.test(c)) return ICON.fxLight;
    if (/noise|grain/.test(c + ' ' + n)) return ICON.fxNoise;
    if (/key|matte/.test(c)) return ICON.fxKey;
    if (/perspective|3d|immersive/.test(c)) return ICON.fx3d;
    if (/time|echo|posterize time/.test(c + ' ' + n)) return ICON.fxTime;
    if (/transition|wipe/.test(c + ' ' + n)) return ICON.fxTransition;
    if (/text/.test(c)) return ICON.fxText;
    if (/audio/.test(c)) return ICON.fxAudio;
    return ICON.effects;
  }

  // ───────────────────────── helpers
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const plural = (n, w, many) => `${n} ${n === 1 ? w : (many || w + 's')}`;

  // status bar: the panel's only feedback channel (no toasts)
  let stTimer;
  function status(msg, kind = 'done', undoable = false) {
    const el = $('#status');
    el.classList.remove('done', 'err'); el.classList.add(kind);
    $('#stMsg').textContent = msg;
    $('#stUndo').hidden = !undoable || !undoStack.length || IS_RSV;
    const rp = $('#stRep'); if (rp) { rp.hidden = kind !== 'err'; rp.dataset.msg = String(msg).slice(0, 2000); rp.dataset.tool = String(lastBtnLabel || '').slice(0, 80); }
    clearTimeout(stTimer);
    stTimer = setTimeout(() => { el.classList.remove('done', 'err'); $('#stMsg').textContent = idleMsg(); $('#stUndo').hidden = true; const rp = $('#stRep'); if (rp) rp.hidden = true; }, undoable ? 7000 : kind === 'err' ? 15000 : 3200);
  }
  const idleMsg = () => (ctx.comp ? (ctx.selected ? plural(ctx.selected, 'layer') + ' selected' : 'Ready') : 'No composition open');
  function flash(el, ok) { if (!el) return; el.classList.remove('ok', 'bad'); void el.offsetWidth; el.classList.add(ok ? 'ok' : 'bad'); setTimeout(() => el.classList.remove('ok', 'bad'), 650); }
  function plainErr(e) {
    if (!e) return '';
    if (ERR[e]) return ERR[e];
    const t = String(e);
    if (/created with a newer version/i.test(t)) return tr('This file was made with a newer version of the app: it can’t be opened in this one');
    if (/Unable to call .layer. because of parameter 1/i.test(t)) return ERR.LAYER_GONE || t;
    if (/Undo Group is open/i.test(t)) return tr('After Effects refused to copy a layer here: try again (if it still fails, unparent the layer first)');
    return t;
  }
  async function run(btn, promise, okMsg) {
    const r = await promise;
    const ok = !!(r && r.ok);
    flash(btn, ok);
    if (ok) { if (okMsg) status(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'done', true); }
    else { lastDbg = (r && r.dbg) || null; status(plainErr(r && r.error) || 'Something went wrong', 'err'); try { maybeReport(r); } catch { /* booting */ } }
    return r;
  }

  // recent actions (shown first in the search)
  const remember = (id) => { const r = store.get('recent', []).filter((x) => x !== id); r.unshift(id); store.set('recent', r.slice(0, 5)); };

  // ───────────────────────── context polling
  let ctx = { comp: null }, lastAudKey = '', lastSelKey = '';
  async function poll() {
    const r = await host('nt_context', shown('textanim') ? 1 : 0);
    if (!r || !r.ok || r.busy) return;
    ctx = r;
    try { autoLoad(); } catch { /* panel still booting */ }
    const selKey = `${r.selected}:${(r.names || []).join('|')}`;
    if (selKey !== lastSelKey) { lastSelKey = selKey; try { if (shown('captions')) refreshXf(); } catch { /* booting */ } }
    const audKey = r.aud ? `${r.aud.i}:${r.aud.id}:${r.aud.a}:${r.aud.b}` : '';
    if (audKey !== lastAudKey) { lastAudKey = audKey; try { if (shown('captions')) Captions.refresh(); } catch { /* booting */ } }
    document.body.classList.toggle('nocomp', !r.comp);
    $('#status').classList.toggle('live', !!r.comp);
    $('#stCtx').textContent = r.comp || '';
    $('#stCtx').dataset.tip = r.comp ? `${r.comp} · ${r.w}×${r.h} · ${r.fps} fps` : '';
    if (!$('#status').classList.contains('done') && !$('#status').classList.contains('err')) $('#stMsg').textContent = idleMsg();
  }

  // ───────────────────────── size classes (the panel adapts to its window)
  const RO = window.ResizeObserver || class { constructor(cb) { this.cb = cb; } observe() { addEventListener('resize', () => this.cb()); setTimeout(() => this.cb(), 0); } };
  new RO(() => {
    document.body.classList.toggle('xs', innerWidth < 250);
    document.body.classList.toggle('short', innerHeight < 300);
    document.body.classList.toggle('wide', innerWidth >= 430);
    document.body.classList.toggle('narrow', innerWidth < 470);
    try {
      const f = fitsAll();
      if (f !== full) {
        full = f;
        renderTabs(); if (PAGE_KEYS.includes(current)) render();
      }
    } catch { /* panel still booting */ }
    try { if (shown('curves')) { drawEditor(); fitReadBtn(); } if (shown('create')) fitTiles(); if (shown('beat') && beat) drawBeat(); } catch { /* not ready yet */ }
  }).observe(document.documentElement);

  // ───────────────────────── options popover
  const pop = $('#pop');
  let popFor = null;
  let inlineHost = null;
  function openPop(anchorBtn, html, bind) {
    if (inlineHost) { const h = inlineHost; h.innerHTML = html; if (bind) bind(h); return; }
    if (popFor === anchorBtn) return closePop();
    clearTimeout(closePop.t); pop.classList.remove('leaving');
    pop.innerHTML = `<div class="pop-grab" title="Drag to move this window (double-click: back to its place)"><i></i></div>${html}`; pop.hidden = false; popFor = anchorBtn; placePop(anchorBtn);
    fx(pop, [{ opacity: 0, transform: 'translateY(-8px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.16,1,.3,1)' });
    const tp = document.getElementById('tip'); if (tp) tp.classList.remove('show');
    $$('.ib').forEach((b) => b.classList.toggle('on', b === anchorBtn));
    bind && bind(pop);
    if (anchorBtn && anchorBtn.id === 'btnTabSettings' && window.__uiSize) window.__uiSize(pop, () => placePop(anchorBtn));
  }
  const uiZ = () => Number(document.documentElement.style.zoom) || 1; // interface size
  function placePop(anchor) {
    const z = uiZ(), vw = window.innerWidth / z, vh = window.innerHeight / z, sp = store.get('popPos', null), w = Math.min(250, vw - 8);
    pop.style.width = `${w}px`;
    let l, t;
    if (sp && Number.isFinite(sp.l) && Number.isFinite(sp.t)) { l = sp.l; t = sp.t; }
    else { const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 6, bottom: 34, width: 0 }; const k = r.width && anchor.offsetWidth ? r.width / anchor.offsetWidth : 1; l = r.left / k; t = r.bottom / k + 6; }
    l = Math.max(4, Math.min(vw - w - 4, l)); t = Math.max(4, Math.min(vh - 80, t));
    pop.style.left = `${l}px`; pop.style.top = `${t}px`; pop.style.right = 'auto'; pop.style.maxHeight = `${Math.max(120, vh - t - 8)}px`;
  }
  pop.addEventListener('mousedown', (e) => {
    const g = e.target.closest && e.target.closest('.pop-grab'); if (!g || e.button !== 0) return;
    e.preventDefault(); const z = uiZ(), dx = e.clientX / z - pop.offsetLeft, dy = e.clientY / z - pop.offsetTop;
    const mv = (ev) => {
      const l = Math.max(2, Math.min(window.innerWidth / z - pop.offsetWidth - 2, ev.clientX / z - dx)), t = Math.max(2, Math.min(window.innerHeight / z - 60, ev.clientY / z - dy));
      pop.style.left = `${l}px`; pop.style.top = `${t}px`; pop.style.maxHeight = `${Math.max(120, window.innerHeight / z - t - 8)}px`;
    };
    const up = () => { document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true); const r2 = { left: pop.offsetLeft, top: pop.offsetTop }; store.set('popPos', { l: Math.round(r2.left), t: Math.round(r2.top) }); };
    document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true);
  });
  pop.addEventListener('dblclick', (e) => { if (e.target.closest && e.target.closest('.pop-grab')) { store.set('popPos', null); placePop(popFor); } });
  function closePop() {
    if (pop.hidden) return;
    popFor = null; $$('.ib').forEach((b) => b.classList.remove('on'));
    if (REDUCED || !pop.animate) { pop.hidden = true; return; }
    pop.classList.add('leaving'); fx(pop, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px) scale(.97)' }], { duration: 140, easing: 'ease-in' });
    clearTimeout(closePop.t); closePop.t = setTimeout(() => { if (pop.classList.contains('leaving')) { pop.hidden = true; pop.classList.remove('leaving'); } }, 130);
  }
  document.addEventListener('mousedown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('.ib')) closePop(); });
  const opt = (key, label, on, sub = '', radio = false) => `<div class="opt ${on ? 'on' : ''}" data-opt="${key}"><span class="box ${radio ? 'radio' : ''}"></span><span class="k">${label}${sub ? `<small>${sub}</small>` : ''}</span></div>`;
  function bindOpts(root, state, save, rerender) {
    $$('[data-opt]', root).forEach((el) => el.addEventListener('click', () => {
      const [k, v] = el.dataset.opt.split('=');
      if (v !== undefined) { state[k] = v; $$(`[data-opt^="${k}="]`, root).forEach((x) => x.classList.toggle('on', x === el)); }
      else { state[k] = !state[k]; el.classList.toggle('on', state[k]); }
      save(); rerender && rerender();
    }));
  }

  // ───────────────────────── tabs
  // Big window: Create holds everything (new layers + layer tools + copy style).
  // Small window: back to separate tabs, so nothing is squeezed.
  const TABS_ALL = [['create', 'Create layers', 'Text, adjustment, solid, null, shape, camera, light'], ['layers', 'Layers', 'Precompose, decompose, duplicate, sequence, anchor, rename'], ['style', 'Copy style', 'Copy effects and animation from one layer to others'], ['curves', 'Curves', 'Draw an ease on a graph and apply it to your keyframes'], ['beat', 'Beat markers', 'Find the beats of a song and put layers on them'], ['captions', 'Captions', 'Speech to text layers, split text, move or scale many text layers'], ['presets', 'Presets', 'Your own effects, expressions, text looks and layers, in folders'], ['mine', 'My panel', 'Your own page: the tools you pick, open or closed into their logo, and your own buttons'], ['bounce', 'Bounce', 'Springy and bouncing motion, ready-made appears for texts and logos'], ['mask', 'Character mask', 'Cuts out the person in a video, on every frame'], ['tools', 'Tools', 'Every tool on one page: click a tool to open it with its settings'], ['render', 'Render', 'Exports the comp to MP4 in the background, while you keep working'], ['voice', 'Voice isolation', 'Keeps the voice of a clip and takes the music and noise away'], ['edit', 'Edit', 'What you use while editing: graph, text, precomp, copy and paste effects, null…'], ['magic', 'AI tools', 'Captions, beats, character mask, voice isolation, bounce, fluid motion'], ['utils', 'Utilities', 'Render, and images copied from Google or Pinterest straight into the comp'], ['fluid', 'Fluid motion', 'Makes a clip smooth with AI: cinema motion blur, more frames, or slow motion'], ['link', 'Import from a link', 'TikTok, YouTube, Instagram, Pinterest or X: the video lands in the comp'], ['keys', 'Shortcuts', 'A keyboard shortcut for any logo of the toolkit'], ['face', 'Face tracking', 'A text, an image or a layer that follows a face, head turns included'], ['silence', 'Silence cutter', 'Cuts the pauses out of a voice clip: jump cuts in one click']];
  if (PPRO) {
    const PT = { edit: ['Edit', 'Draw an ease on a graph and bake it into the keyframes of the selected clips'], magic: ['AI tools', 'Captions, beats, character mask, voice isolation, bounce, text animations, fluid motion'], utils: ['Utilities', 'Render with Media Encoder, images copied from Google or Pinterest, import from a link'],
      curves: ['Curves', 'Draw an ease on a graph and bake it into the keyframes of the selected clips'], bounce: ['Bounce', 'Pop, drop, slide or spin appears, elastic and bounce after your keyframes'], captions: ['Captions', 'Speech to captions, on a caption track'],
      render: ['Render', 'Exports the sequence to MP4 with Adobe Media Encoder, in the background'], face: ['Face tracking', 'An image or a clip that follows a face'], link: ['Import from a link', 'TikTok, YouTube, Instagram, Pinterest or X: the video lands in the sequence'] };
    TABS_ALL.forEach((t) => { if (PT[t[0]]) { t[1] = PT[t[0]][0]; t[2] = PT[t[0]][1]; } });
  }
  const TABS_FULL = [['create', 'Create & layers', 'New layers, precomps, duplicate, sequence, anchor, copy style'], TABS_ALL[3], TABS_ALL[4], TABS_ALL[5], TABS_ALL[6]];
  const TABS_SMALL = [TABS_ALL[0], TABS_ALL[3], TABS_ALL[4], TABS_ALL[5], TABS_ALL[6], TABS_ALL[1], TABS_ALL[2]];
  let full = false;
  const fitsAll = () => innerHeight >= 470 && innerWidth >= 260;
  // ── tools order and windows: long-press an icon to move it, or drop it on "New window"
  const TAB_KEYS = PPRO ? ['edit', 'magic', 'utils'] : ['edit', 'magic', 'presets', 'utils'];
  // My panel: the buttons each person picked (null = the starter set), and "only my panel"
  // the pages: Edit, AI tools, Presets, Utilities. A page holds logos: tools ("tool:curves") and direct actions (command ids)
  const TOOL_KEYS = PPRO ? ['curves', 'beat', 'captions', 'bounce', 'mask', 'voice', 'fluid', 'face', 'render', 'link', 'keys'] : ['curves', 'layers', 'style', 'create', 'beat', 'captions', 'bounce', 'mask', 'voice', 'fluid', 'face', 'render', 'link', 'keys'];
  const CARD_TOOLS = TOOL_KEYS;
  const PAGE_DEFAULT = PPRO ? {
    edit: ['tool:curves', 'create:text', 'precomp', 'precomp:each', 'decomp', 'copy', 'paste', 'dupcomp', 'solid', 'create:adjustment'],
    magic: ['tool:captions', 'tool:beat', 'tool:mask', 'tool:voice', 'tool:bounce', 'tool:fluid', 'tool:face'],
    utils: ['tool:render', 'paste:image', 'tool:link'],
  } : {
    edit: ['tool:curves', 'create:text', 'precomp', 'precomp:each', 'decomp', 'copy', 'paste', 'dupcomp', 'create:null', 'solid', 'create:adjustment'],
    magic: ['tool:captions', 'tool:beat', 'tool:mask', 'tool:voice', 'tool:bounce', 'tool:fluid', 'tool:face'],
    utils: ['tool:render', 'paste:image', 'tool:link'],
  };
  const TOOL_HOME = { curves: 'edit', layers: 'edit', style: 'edit', create: 'edit', beat: 'magic', captions: 'magic', bounce: 'magic', mask: 'magic', voice: 'magic', fluid: 'magic', face: 'magic', render: 'utils', link: 'utils', keys: 'utils', silence: 'edit' };
/*AE-ONLY*/ TOOL_KEYS.splice(1, 0, 'textanim'); TOOL_KEYS.splice(TOOL_KEYS.indexOf('face') + 1, 0, 'relight'); Object.assign(TOOL_HOME, { textanim: 'magic', relight: 'magic' }); PAGE_DEFAULT.magic.splice(PAGE_DEFAULT.magic.indexOf('tool:bounce') + 1, 0, 'tool:textanim'); PAGE_DEFAULT.magic.push('tool:relight'); TABS_ALL.push(['textanim', 'Text animations', 'Smooth appears and exits for text: fade, blur, pop, letter by letter, word by word'], ['relight', 'Relight', 'Points of light on a layer, as if a real light shone on it']);
  const pg = { items: store.get('pages32', {}).items || {}, open: {} };
  // pages saved before "Precomp each" existed: it joins the Edit page once, next to Precompose
  if (pg.items.edit && !store.get('mig34', false)) { const e = pg.items.edit; if (!e.includes('precomp:each')) e.splice(e.includes('precomp') ? e.indexOf('precomp') + 1 : e.length, 0, 'precomp:each'); store.set('pages32', { items: pg.items }); store.set('mig34', true); }
  const pgSave = () => store.set('pages32', { items: pg.items });
  if (PPRO && !store.get('migP5', false)) { const e = pg.items.edit, m = pg.items.magic; if (e && !e.includes('decomp')) e.splice(e.includes('precomp:each') ? e.indexOf('precomp:each') + 1 : e.length, 0, 'decomp'); if (m && !m.includes('tool:textanim')) m.splice(m.includes('tool:bounce') ? m.indexOf('tool:bounce') + 1 : m.length, 0, 'tool:textanim'); if (e || m) pgSave(); store.set('migP5', true); }
  if (PPRO && !store.get('migP3', false)) { const e = pg.items.edit; if (e) { ['create:text', 'precomp', 'precomp:each', 'copy', 'paste', 'dupcomp', 'solid'].forEach((x) => { if (!e.includes(x)) e.push(x); }); pgSave(); } store.set('migP3', true); }
  if (PPRO && !store.get('migP4', false)) { const e = pg.items.edit; if (e && !e.includes('create:adjustment')) { e.push('create:adjustment'); pgSave(); } store.set('migP4', true); }
  if (PPRO && !store.get('migP4', false)) { const e = pg.items.edit; if (e && !e.includes('create:adjustment')) { e.push('create:adjustment'); pgSave(); } store.set('migP4', true); }
  if (PPRO && !store.get('migP2', false)) { const e = pg.items.edit, m = pg.items.magic; if (e) pg.items.edit = e.filter((x) => !['tool:silence', 'beat:cut', 'tool:bounce'].includes(x)); if (m && !m.includes('tool:bounce')) m.splice(m.includes('tool:voice') ? m.indexOf('tool:voice') + 1 : m.length, 0, 'tool:bounce'); if (e || m) pgSave(); store.set('migP2', true); }
  const pgItems = (p) => (pg.items[p] || PAGE_DEFAULT[p] || []).slice();
  // 3.5: Head track, Scene cuts and Organize are tools of the AI page; Fit to comp and Stabilize are actions
  TOOL_KEYS.splice(TOOL_KEYS.indexOf('face') + 1, 0, 'head', 'scenes', 'organize');
  Object.assign(TOOL_HOME, { head: 'magic', scenes: 'magic', organize: 'magic' });
  TABS_ALL.push(['head', 'Head track', 'The head stays in the middle of the frame (any format), or a null follows it'], ['scenes', 'Scene cuts', 'Finds every change of shot in a clip and cuts it there'], ['organize', 'Organize the project', 'Folders by kind or by file type (MP4, MOV, MP3…), unused items apart']);
  { const e = PAGE_DEFAULT.edit, m = PAGE_DEFAULT.magic; e.splice(e.includes('precomp:each') ? e.indexOf('precomp:each') + 1 : e.length, 0, 'fit'); m.push('tool:head', 'tool:scenes', 'stabilize', 'tool:organize'); }
  if (!store.get('m350tools', false)) { // pages saved before 3.5 get the new logos once
    const e = pg.items.edit, m = pg.items.magic;
    if (e && !e.includes('fit')) e.splice(e.includes('precomp:each') ? e.indexOf('precomp:each') + 1 : e.length, 0, 'fit');
    if (m) ['tool:head', 'tool:scenes', 'stabilize', 'tool:organize'].forEach((x) => { if (!m.includes(x)) m.push(x); });
    if (e || m) store.set('pages32', { items: pg.items }); store.set('m350tools', true);
  }
  if (!PPRO && !store.get('m351rl', false)) { const m = pg.items.magic; if (m && !m.includes('tool:relight')) { m.push('tool:relight'); store.set('pages32', { items: pg.items }); } store.set('m351rl', true); }
  if (!PPRO && !store.get('m350ta', false)) { const m = pg.items.magic; if (m && !m.includes('tool:textanim')) { m.splice(m.includes('tool:bounce') ? m.indexOf('tool:bounce') + 1 : m.length, 0, 'tool:textanim'); store.set('pages32', { items: pg.items }); } store.set('m350ta', true); }
  const mineS = { only: false };
  const mineIds = () => pgItems('edit');
  const SUBWINS = ['w2', 'w3', 'w4', 'w5'];
  function layout() {
    const L = store.get('layout', null) || { order: TAB_KEYS.slice(), wins: {} };
    L.order = L.order.filter((k) => TAB_KEYS.includes(k)); TAB_KEYS.forEach((k) => { if (!L.order.includes(k)) L.order.push(k); });
    L.wins = L.wins || {}; return L;
  }
  const aliveFile = (w) => SFILE && require('path').join(require('path').dirname(SFILE), (PPRO ? 'premiere-window-' : 'window-') + w + '.alive');
  function isAlive(w) {
    if (w === WIN) return true;
    try { const t = SFILE ? Number(require('fs').readFileSync(aliveFile(w), 'utf8')) : Number(localStorage.getItem('uitoolkit-alive-' + w)); return Date.now() - t < 9000; } catch { return false; }
  }
  function beat_() { try { if (SFILE) require('fs').writeFileSync(aliveFile(WIN), String(Date.now())); else localStorage.setItem('uitoolkit-alive-' + WIN, String(Date.now())); } catch { /* ignore */ } }
  function myKeys() { return ['curves', 'organize', 'presets', 'render']; }
  function classicTabs() { return WIN === 'main'; }
  TABS_ALL.push(['presets', 'Presets', 'Animation presets (.ffx) from a folder, with previews']);
  const tabList = () => myKeys().map((k) => TABS_ALL.find((t) => t[0] === k));
  const TAB_SHORT = { create: 'Create', layers: 'Layers', style: 'Style', curves: 'Curves', beat: 'Beat', captions: 'Captions', presets: 'Presets', mine: 'Edit', bounce: 'Bounce', mask: 'Mask', tools: 'Edit', render: 'Render', voice: 'Voice', edit: 'Edit', magic: 'AI', utils: 'Utils', fluid: 'Fluid', link: 'Link', keys: 'Keys', face: 'Face', silence: 'Silences' };
/*AE-ONLY*/ Object.assign(TAB_SHORT, { textanim: 'Text', relight: 'Relight' });
  Object.assign(TAB_SHORT, { head: 'Head', scenes: 'Scenes', organize: 'Organize', presets: 'Presets' }); ICON.presets = I('<path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6z"/><path d="M19 3v4M17 5h4M6 16v4M4 18h4"/>');
  const TAB_KEY = WIN === 'main' ? 'tab' : 'tab-' + WIN;
  let current = 'curves'; // Curves-only build
  if (!TAB_SHORT[current]) current = 'create'; // older versions had more tabs
  function fixCurrent() { const keys = myKeys(); if (keys.includes(current)) return; if (current === 'curves') { current = 'edit'; pg.open.edit = 'curves'; return; } if (TOOL_KEYS.includes(current) && TOOL_HOME[current]) { pg.open[TOOL_HOME[current]] = current; current = TOOL_HOME[current]; return; } current = keys[0]; }
  let tabSig = '';
  function renderTabs() {
    fixCurrent();
    const list = tabList(); tabSig = list.map((t) => t[0]).join();
    $('#tabs').innerHTML = list.map(([k, n, t]) => `<button class="tab pg ${k === current ? 'on' : ''}" data-tab="${k}" title="${n} · ${t}">${ICON[k]}<span class="tl">${TAB_SHORT[k]}</span></button>`).join('');
    $$('.tab[data-tab]').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
  }
  // Back: the tool you came from (button left of the tools, Alt+← or the mouse's back button)
  const navHist = [];
  function navBackTarget() { const keys = myKeys(); for (let i = navHist.length - 1; i >= 0; i--) if (navHist[i] !== current && keys.includes(navHist[i])) return navHist[i]; return null; }
  function goBack() { const t = navBackTarget(); if (!t) return; while (navHist.length && navHist[navHist.length - 1] !== t) navHist.pop(); navHist.pop(); go(t, true); }
  // a tool (Curves, Beat…) opens as a full page on the page that holds its logo
  function go(tab, fromBack) {
    if (!myKeys().includes(tab)) tab = 'curves';
    if (tab === current) return;
    const navDir = myKeys().indexOf(tab) > myKeys().indexOf(current) ? 1 : -1;
    navHist.push(current); stop(); current = tab; closePop(); renderTabs(); render(navDir); return;
    if (TOOL_KEYS.includes(tab)) { const k = tab, page = PAGE_KEYS.find((p) => pgItems(p).includes('tool:' + k)) || TOOL_HOME[k]; return openTool(page, k); }
    if (tab === current && PAGE_KEYS.includes(tab) && (pg.open[tab] || pgEdit)) { if (pg.open[tab]) closeTool(); else { pgEdit = false; render(); } return; } // the page's own tab: back to its logos
    if (tab !== current && !fromBack) { navHist.push(current); if (navHist.length > 20) navHist.shift(); }
    if (tab !== current) stop();
    const dir = TAB_KEYS.indexOf(tab) - TAB_KEYS.indexOf(current);
    if (tab !== current) { pgEdit = false; if (typeof clEdit !== 'undefined') clEdit = false; }
    current = tab; store.set(TAB_KEY, tab); closePop(); renderTabs(); render(dir || false);
  }
  document.addEventListener('keydown', (e) => { if (e.altKey && e.key === 'ArrowLeft' && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) { e.preventDefault(); goBack(); } });
  document.addEventListener('mouseup', (e) => { if (e.button === 3) { e.preventDefault(); goBack(); } });
  // long press on a tool icon: drag it between the others, onto "New window", another window, or back to the main panel
  let tabDragged = false;
  function bindTabHold(b) {
    b.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const k = b.dataset.tab, x0 = e.clientX, y0 = e.clientY; let on = false, ghost = null, zone = null, drop = null;
      const timer = setTimeout(start, 380);
      function start() {
        on = true; tabDragged = true; closePop(); b.classList.add('lift'); document.body.classList.add('dragging');
        ghost = document.createElement('div'); ghost.className = 'tab-ghost'; ghost.innerHTML = ICON[k]; document.body.appendChild(ghost);
        const L = layout(), others = SUBWINS.filter((w) => w !== WIN && (L.wins[w] || []).length && isAlive(w));
        zone = document.createElement('div'); zone.className = 'tab-zone';
        zone.innerHTML = `${WIN !== 'main' ? '<div class="tz" data-z="main">Main panel</div>' : ''}${others.map((w) => `<div class="tz" data-z="${w}">Window ${w.slice(1)}</div>`).join('')}<div class="tz new" data-z="new">${ICON.plus}New window</div>`;
        document.body.appendChild(zone); place(x0, y0);
      }
      function place(x, y) {
        ghost.style.left = `${x - 14}px`; ghost.style.top = `${y - 14}px`;
        $$('.tab', $('#tabs')).forEach((t) => t.classList.remove('drop-l', 'drop-r')); $$('.tz', zone).forEach((z) => z.classList.remove('hot'));
        drop = null;
        const under = document.elementFromPoint(x, y), tz = under && under.closest('.tz'), tb = under && under.closest('.tab[data-tab]');
        if (tz) { tz.classList.add('hot'); drop = { zone: tz.dataset.z }; return; }
        if (tb && tb.dataset.tab !== k) { const r = tb.getBoundingClientRect(), after = x > r.left + r.width / 2; tb.classList.add(after ? 'drop-r' : 'drop-l'); drop = { tab: tb.dataset.tab, after }; }
      }
      const mv = (ev) => { if (!on) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 10) clearTimeout(timer); return; } ev.preventDefault(); place(ev.clientX, ev.clientY); };
      const up = () => {
        clearTimeout(timer); document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true);
        if (!on) return;
        ghost.remove(); zone.remove(); b.classList.remove('lift'); document.body.classList.remove('dragging');
        $$('.tab', $('#tabs')).forEach((t) => t.classList.remove('drop-l', 'drop-r'));
        setTimeout(() => { tabDragged = false; }, 50);
        if (drop) moveTab(k, drop);
      };
      document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true);
    });
  }
  function openWin(w) {
    if (CEP) { try { window.__adobe_cep__.requestOpenExtension('com.uitoolkit.toolkit.' + w, ''); } catch { /* old CEP */ } }
    else window.open(location.pathname + '?noguide&win=' + w, 'uitoolkit-' + w, 'width=340,height=420');
  }
  function moveTab(k, drop) {
    const L = layout();
    if (drop.tab) { // reorder
      L.order.splice(L.order.indexOf(k), 1); L.order.splice(L.order.indexOf(drop.tab) + (drop.after ? 1 : 0), 0, k);
      store.set('layout', L); renderTabs(); return;
    }
    const mine = myKeys();
    if (WIN === 'main' && drop.zone !== 'main' && mine.length <= 1) return status('Keep at least one tool in the main panel', 'err');
    Object.keys(L.wins).forEach((w) => { L.wins[w] = L.wins[w].filter((x) => x !== k); });
    let to = drop.zone;
    if (to === 'new') {
      to = SUBWINS.find((w) => !(L.wins[w] || []).length && !isAlive(w)) || SUBWINS.find((w) => !(L.wins[w] || []).length);
      if (!to) return status('4 extra windows at most: move a tool back first', 'err');
    }
    if (to !== 'main') { L.wins[to] = (L.wins[to] || []).concat([k]); }
    store.set('layout', L);
    if (to !== 'main' && to !== WIN) openWin(to);
    status(to === 'main' ? `${TAB_SHORT[k]} is back in the main panel` : `${TAB_SHORT[k]} is in window ${to.slice(1)} · Dock it where you like`, 'done');
    if (WIN !== 'main' && !(L.wins[WIN] || []).length) { try { window.__adobe_cep__.closeExtension(); } catch { /* preview */ } }
    renderTabs(); render();
  }
  // every window follows the others: tools moved elsewhere, look changed…
  let lookSig = '';
  function syncWindows() {
    if (WIN !== 'main') beat_();
    const before = tabSig; fixCurrent();
    if (tabList().map((t) => t[0]).join() !== before) { renderTabs(); render(); }
    const ls = JSON.stringify(store.get('look', {})); if (lookSig && ls !== lookSig) { try { look = { ...LOOK0, ...store.get('look', {}), mediaUrl: look.mediaUrl }; applyLook(); } catch { /* booting */ } } lookSig = ls;
  }
  // a tool is "shown" when its tab is open, or when it is open as a card in My panel
  function shown(k) { return current === k || (PAGE_KEYS.includes(current) && !pgEdit && pg.open[current] === k) || (typeof clShown === 'function' && clShown() && !clEdit && clCfg().order.includes(k) && !clCfg().hide.includes(k)); }
  function render(enter) {
    const v = $('#view');
    if (WIN !== 'main' && !myKeys().length) { // an empty extra window (reopened by a saved workspace): pick its tools
      v.innerHTML = `<div class="winpick"><b>Window ${WIN.slice(1)}</b><span>Choose the tools for this window</span><div class="wp">${TABS_ALL.map(([k, n]) => `<button data-k="${k}">${ICON[k]}<span>${TAB_SHORT[k]}</span></button>`).join('')}</div></div>`;
      $$('.wp button', v).forEach((b) => b.addEventListener('click', () => { const L = layout(); Object.keys(L.wins).forEach((w) => { L.wins[w] = L.wins[w].filter((x) => x !== b.dataset.k); }); L.wins[WIN] = [b.dataset.k]; store.set('layout', L); current = b.dataset.k; renderTabs(); render(); }));
      $('#btnTabSettings').hidden = true; return;
    }
    const keep = v.dataset.tab === current ? v.scrollTop : 0; v.innerHTML = ''; v.dataset.tab = current; v.classList.toggle('full', full);
    $('#btnTabSettings').hidden = PAGE_KEYS.includes(current) || !VIEWS[current].options;
    $('#btnTabSettings').title = 'Options · Settings of this page';
    VIEWS[current].render(v); v.scrollTop = keep;
    if (current === 'curves') requestAnimationFrame(() => { try { drawEditor(); fitReadBtn(); } catch { /* closed meanwhile */ } });
    if (typeof enter === 'number' && enter && !REDUCED) {
      v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter'); clearTimeout(render.t); render.t = setTimeout(() => v.classList.remove('enter'), 700);
      fx(v.firstElementChild, [{ opacity: 0, transform: `translateX(${enter > 0 ? 26 : -26}px)` }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  }
  let REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); const SYS_REDUCED = REDUCED;

  // ═════════════ CREATE
  const CREATE = [['text', 'Text'], ['adjustment', 'Adjust'], ['solid', 'Solid'], ['null', 'Null'], ['shape', 'Shape'], ['camera', 'Camera'], ['light', 'Light'], ['image', 'Paste image'], ['link', 'From link']];
  const COLORS = ['#FFFFFF', '#0A0A0A', '#2A2A2E', '#8A8A93', '#FF3B30', '#FF6A3D', '#FFC83D', '#7ED957', '#2FC6A0', '#3D8BFF', '#8E6BFF', '#FF5EA8'];
  const cState = store.get('create', { match: true, color: '#0A0A0A', name: '' });
  if (!cState.v17) { cState.color = '#0A0A0A'; cState.v17 = true; store.set('create', cState); } // solids are black by default
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255);
  const doCreate = (type, btn) => (remember('create:' + type), run(btn, host('nt_create', type, { name: cState.name || undefined, color: rgb(cState.color), matchDuration: cState.match }), (r) => `${r.name} added`));
  const CREATE_TIPS = { text: 'Centered, at the playhead', adjustment: 'Covers the selected layer’s duration', solid: 'Comp size, your chosen color', null: 'Handy as a controller: parent layers to it', shape: 'Empty shape layer, ready for the pen', camera: '2-node camera, layers switched to 3D stay put', light: 'Point light with soft shadows', image: 'Copy an image anywhere (Google: right-click › Copy image), then click: it lands in the comp, transparency kept', link: 'Paste a TikTok, YouTube, Instagram, Pinterest or X link: the video (or the picture) lands in the comp' };
  // color helpers for the solid picker: hex ↔ hue (0–360), saturation and brightness (0–1)
  const hex2hsv = (h) => {
    const n = parseInt(String(h).replace('#', ''), 16) || 0, r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let hu = 0; if (d) hu = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (hu * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
  };
  const hsv2rgb = (h, s, v) => { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
  const hsv2hex = (h, s, v) => '#' + hsv2rgb(h, s, v).map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  // New solid: a color wheel (hue around, strength from the middle out), a brightness bar,
  // quick colors, the last colors used and the hex code. Double-click a color to create at once.
  function solidPicker(btn) {
    const recent = store.get('solidRecent', []).filter((c) => /^#[0-9A-F]{6}$/i.test(c)).slice(0, 6);
    const swatch = (c) => `<button data-c="${c}" class="${cState.color.toUpperCase() === c.toUpperCase() ? 'on' : ''}" style="background:${c}" title="${c}"></button>`;
    openPop(btn, `<div class="ph cap">New solid</div>
      <div class="cw"><div class="cw-wheel" id="oWheel"><canvas width="10" height="10"></canvas><i class="cw-dot" id="oWheelDot"></i></div>
        <div class="cw-bar" id="oBright" title="Brightness · Drag left for darker, right for brighter"><i class="cw-dot" id="oBrightDot"></i></div></div>
      <div class="sw sw-big">${COLORS.map(swatch).join('')}</div>
      ${recent.length ? `<div class="ph cap cw-cap">Last used</div><div class="sw sw-big">${recent.map(swatch).join('')}</div>` : ''}
      <div class="field row"><i class="sw-prev" id="oSolidPrev" style="background:${cState.color}"></i><input class="in grow" id="oSolidHex" value="${cState.color.toUpperCase()}" maxlength="7" spellcheck="false" title="Color code · Type or paste a hex code"></div>
      <div class="field"><button class="b main" id="oSolidGo" style="width:100%">${ICON.solid}<span class="lbl">Create solid</span></button></div>`, (p) => {
      let hsv = hex2hsv(cState.color);
      const wheel = $('#oWheel', p), cv = $('canvas', wheel), bar = $('#oBright', p), hex = $('#oSolidHex', p);
      // draws the wheel once, sharp on any screen
      const S = wheel.clientWidth || 150, dpr = Math.min(3, window.devicePixelRatio || 1), W = Math.round(S * dpr);
      cv.width = cv.height = W;
      try {
        const ctx = cv.getContext('2d'), img = ctx.createImageData(W, W), R = W / 2;
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
          const dx = x + 0.5 - R, dy = y + 0.5 - R, d = Math.sqrt(dx * dx + dy * dy); if (d > R) continue;
          const [r, g, b] = hsv2rgb((Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360, Math.min(1, d / (R - 1)), 1), i = (y * W + x) * 4;
          img.data[i] = r * 255; img.data[i + 1] = g * 255; img.data[i + 2] = b * 255; img.data[i + 3] = Math.max(0, Math.min(1, R - d)) * 255;
        }
        ctx.putImageData(img, 0, 0);
      } catch { /* no canvas: the swatches and the hex code still work */ }
      const show = (c, from) => {
        const d = $('.ct [data-k="solid"] .dot-c');
        cState.color = c; store.set('create', cState); $('#oSolidPrev', p).style.background = c; if (d) d.style.background = c;
        if (from !== 'hex') hex.value = c;
        $$('.sw button', p).forEach((b) => b.classList.toggle('on', b.dataset.c.toUpperCase() === c.toUpperCase()));
        const a = hsv.h * Math.PI / 180, wd = $('#oWheelDot', p), bd = $('#oBrightDot', p);
        wd.style.left = `${50 + Math.cos(a) * hsv.s * 50}%`; wd.style.top = `${50 - Math.sin(a) * hsv.s * 50}%`; wd.style.background = hsv2hex(hsv.h, hsv.s, 1);
        bd.style.left = `${hsv.v * 100}%`; bd.style.background = c;
        bar.style.background = `linear-gradient(90deg, #000, ${hsv2hex(hsv.h, hsv.s, 1)})`;
        wheel.style.setProperty('--cw-dim', String(Math.min(0.6, (1 - hsv.v) * 0.6)));
      };
      const fromHex = (c, from) => { const n = hex2hsv(c); hsv = { h: n.s ? n.h : hsv.h, s: n.s, v: n.v }; show(c.toUpperCase(), from); };
      // drag on the wheel and on the bar (the pointer is followed even outside them)
      const drag = (el, move) => el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* older panels */ }
        const at = (ev) => { const r = el.getBoundingClientRect(); move(ev.clientX - r.left, ev.clientY - r.top, r); };
        const up = () => { el.removeEventListener('pointermove', at); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
        at(e); el.addEventListener('pointermove', at); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      });
      drag(wheel, (x, y, r) => {
        const dx = x - r.width / 2, dy = r.height / 2 - y, d = Math.sqrt(dx * dx + dy * dy);
        hsv.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360; hsv.s = Math.min(1, d / (r.width / 2));
        if (hsv.v < 0.15) hsv.v = 1; // picking a hue on a black solid: show the hue, not black
        show(hsv2hex(hsv.h, hsv.s, hsv.v));
      });
      drag(bar, (x, y, r) => { hsv.v = Math.max(0, Math.min(1, x / r.width)); show(hsv2hex(hsv.h, hsv.s, hsv.v)); });
      bar.tabIndex = 0;
      bar.addEventListener('keydown', (e) => { const k = { ArrowLeft: -0.05, ArrowRight: 0.05 }[e.key]; if (!k) return; e.preventDefault(); e.stopPropagation(); hsv.v = Math.max(0, Math.min(1, hsv.v + k)); show(hsv2hex(hsv.h, hsv.s, hsv.v)); });
      const go = () => {
        closePop();
        store.set('solidRecent', [cState.color, ...store.get('solidRecent', []).filter((c) => c.toUpperCase() !== cState.color.toUpperCase())].slice(0, 6));
        doCreate('solid', btn);
      };
      $$('.sw button[data-c]', p).forEach((b) => { b.addEventListener('click', () => fromHex(b.dataset.c)); b.addEventListener('dblclick', () => { fromHex(b.dataset.c); go(); }); });
      hex.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
      hex.addEventListener('input', () => { const v = hex.value.trim().replace(/^#?/, '#'); if (/^#[0-9a-f]{6}$/i.test(v)) fromHex(v, 'hex'); });
      $('#oSolidGo', p).addEventListener('click', go);
      show(cState.color.toUpperCase());
    });
  }
  const createHTML = () => `<div class="grid ct">${CREATE.map(([k, n]) => `<button class="t ${k === 'link' ? '' : 'needs-comp'}" data-k="${k}" title="${k === 'adjustment' ? 'Adjustment layer' : k === 'image' ? 'Paste image' : k === 'link' ? 'Import from a link' : n + ' layer'} · ${k === 'solid' ? 'Pick a color, then create' : CREATE_TIPS[k]}">${ICON[k]}<span>${n}</span>${k === 'solid' ? `<i class="dot-c" style="background:${cState.color}"></i>` : ''}</button>`).join('')}</div>`;
  // Picks the column count that gives the biggest tiles for the space available.
  function fitTiles() {
    const g = $('#view .ct.fill'); if (!g) return;
    const n = g.children.length, gap = 5, W = g.clientWidth, H = Math.max(60, $('#view').clientHeight - 16);
    let best = 1, bestSide = 0;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c), w = (W - gap * (c - 1)) / c, h = (H - gap * (r - 1)) / r;
      const side = Math.min(w, h * 1.25);
      if (side > bestSide) { bestSide = side; best = c; }
    }
    const rows = Math.ceil(n / best), th = Math.min((H - gap * (rows - 1)) / rows, ((W - gap * (best - 1)) / best) * 1.1);
    g.style.setProperty('--cols', best);
    g.style.setProperty('--th', `${Math.max(48, th)}px`);
    g.style.setProperty('--ic', `${Math.round(Math.max(18, Math.min(44, th * 0.3)))}px`);
    g.style.setProperty('--lf', `${Math.round(Math.max(10.5, Math.min(15, th * 0.12)) * 10) / 10}px`);
  }
  const bindCreate = (v) => $$('.ct .t', v).forEach((b) => b.addEventListener('click', () => (b.dataset.k === 'solid' ? solidPicker(b) : b.dataset.k === 'image' ? pasteImage(b) : b.dataset.k === 'link' ? linkPicker(b) : doCreate(b.dataset.k, b))));
  const createOptions = () => `<div class="ph cap">New layers</div>
        <div class="field"><input class="in" id="oName" placeholder="Name (optional)" value="${esc(cState.name)}"></div>
        ${opt('match', 'Match selected layer', cState.match, 'Same start, end and position in the stack')}`;
  const bindCreateOptions = (p) => { const save = () => store.set('create', cState); $('#oName', p).addEventListener('input', (e) => { cState.name = e.target.value; save(); }); $('#oName', p).addEventListener('keydown', (e) => e.stopPropagation()); bindOpts(p, cState, save); };

  // ═════════════ CURVES — a graph editor (drag the two handles) + a library of eases
  const PRESETS = [['Linear', [0, 0, 1, 1]], ['Easy Ease', [0.33, 0, 0.67, 1]], ['Smooth', [0.65, 0, 0.35, 1]], ['Silk', [0.8, 0, 0.2, 1]], ['Expo Out', [0.16, 1, 0.3, 1]], ['Expo In', [0.7, 0, 0.84, 0]], ['Punch', [0.95, 0, 0.05, 1]], ['Snap Out', [0.05, 0.7, 0.1, 1]], ['Glide', [0.25, 0.1, 0.25, 1]], ['Back Out', [0.34, 1.4, 0.64, 1]], ['Anticipate', [0.36, -0.4, 0.66, 1]]];
  // A handle on the very edge of the graph (x = 0 or 1, which Shift snaps to) has no length: it is kept 0.1% long,
  // the smallest influence After Effects accepts, and the speed follows its slope. (It used to become a flat handle.)
  const toAE = ([x1, y1, x2, y2]) => { const a = Math.max(0.001, x1), c = Math.min(0.999, x2); return { outInf: a * 100, outRatio: y1 / a, inInf: (1 - c) * 100, inRatio: (1 - y2) / (1 - c) }; };
  const fromAE = (c) => { const x1 = c.outInf / 100, x2 = 1 - c.inInf / 100; return [x1, Math.max(-1, Math.min(2, x1 * c.outRatio)), x2, Math.max(-1, Math.min(2, 1 - (c.inInf / 100) * c.inRatio))]; };
  // values are kept to 0.0001 (0.01% of influence): the graph matches After Effects' own numbers
  const r3 = (v) => Math.round(v * 10000) / 10000;
  const fmtN = (n) => { const a = Math.abs(n); return String(a >= 100 ? Math.round(n) : a >= 10 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100); };
  // speed shown like After Effects: real units per second once keyframes were read (ed.u), otherwise × the average speed
  const fmtSp = (sp) => (ed.u && ed.u.avg ? `${fmtN(sp * ed.u.avg)}/s` : `${fmtN(sp)}×`);
  function curveSVG(b, P) {
    const X = (x) => 2 + x * 36, Y = (y) => 24 - y * 21;
    let d = `M${X(0)} ${Y(0)} C${X(b[0])} ${Y(b[1])} ${X(b[2])} ${Y(b[3])} ${X(1)} ${Y(1)}`;
    if (P && P.length > 2) { d = `M${X(0)} ${Y(0)}`; for (let i = 0; i < P.length - 1; i++) { const z = segBz(P[i], P[i + 1]); d += ` C${X(z[2])} ${Y(z[3])} ${X(z[4])} ${Y(z[5])} ${X(z[6])} ${Y(z[7])}`; } }
    // the handle lines, very thin and faint, no circles (like the big graph, but much smaller)
    const ln = (x1, y1, x2, y2) => `<line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y2)}"/>`;
    let arms = ln(0, 0, b[0], b[1]) + ln(1, 1, b[2], b[3]);
    if (P && P.length > 2) arms = P.map((q) => (q.l ? ln(q.x, q.y, q.l[0], q.l[1]) : '') + (q.r ? ln(q.x, q.y, q.r[0], q.r[1]) : '')).join('');
    return `<svg class="g" viewBox="0 0 40 28" overflow="hidden"><g stroke="currentColor" stroke-width="0.75" opacity="0.6" stroke-linecap="round">${arms}</g><path class="cvp" pathLength="1" d="${d}" stroke="currentColor" stroke-width="1.7" fill="none"/></svg>`;
  }
  // value of the ease at time x (0..1)
  function easeAt(b, x) {
    const bx = (t) => 3 * (1 - t) * (1 - t) * t * b[0] + 3 * (1 - t) * t * t * b[2] + t * t * t;
    const by = (t) => 3 * (1 - t) * (1 - t) * t * b[1] + 3 * (1 - t) * t * t * b[3] + t * t * t;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 30; i++) { const v = bx(t); if (Math.abs(v - x) < 1e-5) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return by(t);
  }
  // ── several points (3.5): the graph can hold up to 16 points. ed.P = [{ x, y, l: [x, y] | null, r: [x, y] | null }]
  // in the graph's own units (x: 0 → 1 the time between the two keyframes, y: 0 → 1 the change), l and r the handles
  // into and out of each point. A plain ease is 2 points (ed.b); points in between become keyframes.
  const MAXP = 16;
  const ptsFromB = (b) => [{ x: 0, y: 0, l: null, r: [b[0], b[1]] }, { x: 1, y: 1, l: [b[2], b[3]], r: null }];
  const isMulti = (e) => !!(e && e.P && e.P.length > 2);
  const curvePts = (b) => (b === ed.b && isMulti(ed) ? ed.P : ptsFromB(b));
  const segBz = (A, B) => [A.x, A.y, A.r ? A.r[0] : A.x + (B.x - A.x) / 3, A.r ? A.r[1] : A.y + (B.y - A.y) / 3, B.l ? B.l[0] : B.x - (B.x - A.x) / 3, B.l ? B.l[1] : B.y - (B.y - A.y) / 3, B.x, B.y];
  const cub = (t, a, b, c, d) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
  const dcub = (t, a, b, c, d) => { const u = 1 - t; return 3 * u * u * (b - a) + 6 * u * t * (c - b) + 3 * t * t * (d - c); };
  function tAtX(z, x) { let lo = 0, hi = 1, t = 0.5; for (let i = 0; i < 40; i++) { const v = cub(t, z[0], z[2], z[4], z[6]); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; } return t; }
  // the value of the curve (any number of points) at time x
  function curveAt(b, x) {
    const P = curvePts(b); if (P.length === 2) return easeAt(b, x);
    let i = 0; while (i < P.length - 2 && x > P[i + 1].x) i++;
    const z = segBz(P[i], P[i + 1]); return cub(tAtX(z, Math.max(P[i].x, Math.min(P[i + 1].x, x))), z[1], z[3], z[5], z[7]);
  }
  // the pieces between two points, with their handles (DaVinci Resolve sets them as Bézier handles)
  const curveSegs = (b) => { const P = curvePts(b), out = []; for (let i = 0; i < P.length - 1; i++) { const z = segBz(P[i], P[i + 1]); out.push({ x0: z[0], y0: z[1], r: [z[2], z[3]], l: [z[4], z[5]], x1: z[6], y1: z[7] }); } return out; };
  // a point added on the curve: the piece is cut in two at x (de Casteljau), the shape doesn't change
  function addPoint(x) {
    if (!isMulti(ed)) ed.P = ptsFromB(ed.b);
    const P = ed.P; if (P.length >= MAXP) return status(`${MAXP} points at most`, 'err');
    if (x == null) { let w = -1; for (let j = 0; j < P.length - 1; j++) if (P[j + 1].x - P[j].x > w) { w = P[j + 1].x - P[j].x; x = (P[j].x + P[j + 1].x) / 2; } }
    let i = 0; while (i < P.length - 2 && x > P[i + 1].x) i++;
    const A = P[i], B = P[i + 1]; if (x - A.x < 0.02 || B.x - x < 0.02) return status('Too close to another point', 'err');
    const z = segBz(A, B), t = tAtX(z, x), L = (a, b2) => a + (b2 - a) * t;
    const p01 = [L(z[0], z[2]), L(z[1], z[3])], p12 = [L(z[2], z[4]), L(z[3], z[5])], p23 = [L(z[4], z[6]), L(z[5], z[7])];
    const p012 = [L(p01[0], p12[0]), L(p01[1], p12[1])], p123 = [L(p12[0], p23[0]), L(p12[1], p23[1])], m = [L(p012[0], p123[0]), L(p012[1], p123[1])];
    A.r = p01.map(r3); B.l = p23.map(r3);
    P.splice(i + 1, 0, { x: r3(m[0]), y: r3(m[1]), l: p012.map(r3), r: p123.map(r3) });
    ed.sel = i + 1; ed.name = 'Custom'; saveEd(); if (!userView) edRange = null; drawEditor();
    status(`Point added · ${P.length} / ${MAXP} · Drag it, − or Delete to take it away`);
  }
  function delPoint(i) {
    if (!isMulti(ed)) return status('Select a point in the middle of the curve first (click it)', 'err');
    if (i == null) i = ed.sel;
    if (i == null || i <= 0 || i >= ed.P.length - 1) return status('Select a point in the middle of the curve first (click it)', 'err');
    ed.P.splice(i, 1); ed.sel = null; ed.name = 'Custom';
    if (ed.P.length === 2) { const [A, B] = ed.P; ed.b = [A.r[0], A.r[1], B.l[0], B.l[1]].map(r3); delete ed.P; }
    saveEd(); if (!userView) edRange = null; drawEditor(); status(isMulti(ed) ? `Point removed · ${ed.P.length} / ${MAXP}` : 'Point removed · back to a simple ease');
  }
  // the speed (relative to the average) along a curve of several points
  function multiSpeed(P) {
    const out = [];
    for (let i = 0; i < P.length - 1; i++) { const z = segBz(P[i], P[i + 1]); for (let k = 0; k <= 60; k++) { const t = k / 60, dx = dcub(t, z[0], z[2], z[4], z[6]), dy = dcub(t, z[1], z[3], z[5], z[7]); out.push([cub(t, z[0], z[2], z[4], z[6]), dx > 1e-5 ? dy / dx : (dy >= 0 ? 50 : -50)]); } }
    return out;
  }
  const cvState = store.get('curvesOpt', { live: false });
  if (cvState.amb === undefined) cvState.amb = true;
  if (cvState.ball === undefined) cvState.ball = true;
  let ed = store.get('editor', { b: [0.33, 0, 0.67, 1], name: 'Easy Ease' });
  let edRange = null, edRaf = 0, edT0 = 0; // edRange = visible area of the graph {x0,x1,y0,y1}
  let edDrag = -1; // handle being dragged (0 or 1), 2 = the speed curve itself
  let userView = false; // true once the person zooms or pans: the view then stays put
  let edMode = 'value'; // Value graph only
  let edDown = false; // (unused: Invert now really changes the curve)
  const fy = (y) => (edDown ? 1 - y : y); // 'value' graph (default) or 'speed' graph, like After Effects
  const saveEd = () => store.set('editor', ed);
  // graphs read with "Read keys" (several pairs) and not changed since: pasted in order, one per pair
  const readList = (b) => (!PPRO && keyRead && keyRead.pairs.length > 1 && keyRead.all !== false && b === ed.b && ed.name === 'From keyframes' && !isMulti(ed) && keyRead.pairs[keyRead.i] && String(fromAE(keyRead.pairs[keyRead.i].curve).map(r3)) === String(ed.b) ? keyRead.pairs.map((k) => ({ outInf: k.curve.outInf, inInf: k.curve.inInf, outRatio: k.curve.outRatio, inRatio: k.curve.inRatio, hold: !!k.hold, linear: !!k.linear })) : null);
  const skipNote = (r) => (r && r.skipped && r.skipped.length ? ` · no selected keyframes on ${r.skipped.join(', ')}` : '') + (r && r.failed ? ` · ${r.failed} could not take it (${r.why})` : '');
  const applyCurve = (name, b, btn) => { const L = readList(b); if (L) return (remember('curve:' + name), run(btn, host('nt_curveApplyList', L), (r) => `${plural(r.graphs, 'graph')} pasted in order · ${plural(r.count, 'keyframe pair')}${skipNote(r)}${r.flat ? ` · ${tr('Position can’t go past its keyframes: separate its dimensions (right-click › Separate Dimensions) for that')}` : ''}`)); return applyCurve1(name, b, btn); };
  const applyCurve1 = (name, b, btn) => PPRO ? ppApplyCurve(name, b, btn) : (remember('curve:' + name), run(btn, (b === ed.b && isMulti(ed) ? host('nt_curveApplyPts', curveSegs(b)) : host('nt_curveApply', toAE(b))), (r) => `${name} → ${plural(r.count, 'keyframe pair')}${skipNote(r)}${r.flat ? ` · ${tr('Position can’t go past its keyframes: separate its dimensions (right-click › Separate Dimensions) for that')}` : ''}`));
  // speed graph: speed relative to the average speed (1 = constant speed), like After Effects' speed graph
  const bz = (t, p1, p2) => 3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
  const dbz = (t, p1, p2) => 3 * (1 - t) * (1 - t) * p1 + 6 * (1 - t) * t * (p2 - p1) + 3 * t * t * (1 - p2);
  const speedsOf = (b) => [b[0] > 0.001 ? b[1] / b[0] : 0, b[2] < 0.999 ? (1 - b[3]) / (1 - b[2]) : 0];
  function speedSamples(b) {
    if (b === ed.b && isMulti(ed)) return multiSpeed(ed.P);
    const out = [];
    for (let i = 0; i <= 400; i++) { const t = i / 400, dx = dbz(t, b[0], b[2]), dy = dbz(t, b[1], b[3]); out.push([bz(t, b[0], b[2]), dx > 1e-4 ? dy / dx : (dy >= 0 ? 50 : -50)]); }
    const [s0, s1] = speedsOf(b); out[0][1] = s0; out[out.length - 1][1] = s1;
    return out;
  }
  // where the two handles sit in each graph
  function handlePts(b) {
    if (edMode !== 'speed') return [[b[0], fy(b[1])], [b[2], fy(b[3])]];
    const [s0, s1] = speedsOf(b); return [[b[0], s0], [b[2], s1]];
  }
  const STABLE_Y = [-0.06, 1.06];
  const clampY = (y) => Math.max(-2, Math.min(3, y));
  const snapG = (v) => Math.round(v / 0.25) * 0.25; // Shift: every line of the grid
  let edGrow = false; // the frame widens only while you drag a handle past it; loading another curve puts it back
  function touchRange() {
    if (userView) return;
    const ys = isMulti(ed) ? ed.P.reduce((a, q) => a.concat([q.y], q.l ? [q.l[1]] : [], q.r ? [q.r[1]] : []), []) : [ed.b[1], ed.b[3]];
    if (ys.some((y) => y < STABLE_Y[0] || y > STABLE_Y[1])) edGrow = true;
    edRange = rangeFor(ed.b);
  }
  const stableR = (r) => ({ ...r, y0: Math.min(STABLE_Y[0], r.y0), y1: Math.max(STABLE_Y[1], r.y1) });
  function rangeFor(b) {
    if (edMode === 'speed') {
      const sm = speedSamples(b), ys = sm.map((q) => Math.max(-6, Math.min(12, q[1])));
      const hi = Math.max(1.2, ...ys), lo = Math.min(0, ...ys);
      return { x0: -0.05, x1: 1.05, y0: lo - (hi - lo) * 0.24, y1: hi + (hi - lo) * 0.1 };
    }
    if (b === ed.b && isMulti(ed)) { const ys = []; ed.P.forEach((q) => { ys.push(fy(q.y)); if (q.l) ys.push(fy(q.l[1])); if (q.r) ys.push(fy(q.r[1])); }); return { x0: -0.035, x1: 1.035, y0: Math.min(STABLE_Y[0], ...ys.map((y) => y - 0.08)), y1: Math.max(STABLE_Y[1], ...ys.map((y) => y + 0.08)) }; }
    const y1 = fy(b[1]), y3 = fy(b[3]);
    return { x0: -0.035, x1: 1.035, y0: Math.min(STABLE_Y[0], y1 - 0.08, y3 - 0.08), y1: Math.max(STABLE_Y[1], y1 + 0.08, y3 + 0.08) };
  }
  const niceStep = (span) => [0.05, 0.1, 0.25, 0.5, 1, 2, 5].find((st) => span / st <= 8) || 5;
  function drawEditor() {
    const svg = $('#ceG'); if (!svg) return;
    const box = svg.getBoundingClientRect(), W = Math.max(60, box.width || 300), H = Math.max(40, box.height || 140), pad = 10;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
    const v = edRange || (edRange = rangeFor(ed.b));
    const X = (x) => pad + ((x - v.x0) / (v.x1 - v.x0)) * (W - 2 * pad), Y = (y) => H - pad - ((y - v.y0) / (v.y1 - v.y0)) * (H - 2 * pad);
    const b = ed.b, speed = edMode === 'speed', hp = handlePts(b), hd = speed ? hp : hp.map((q) => [q[0], Math.max(v.y0, Math.min(v.y1, q[1]))]);
    const sy = niceStep(v.y1 - v.y0), sx = niceStep(v.x1 - v.x0);
    let grid = '';
    for (let y = Math.ceil(v.y0 / sy) * sy; y <= v.y1; y += sy) if (Math.abs(y) > 1e-6 && (speed || Math.abs(y - 1) > 1e-6)) grid += `<line x1="0" x2="${W}" y1="${Y(y)}" y2="${Y(y)}" class="ce-grid"/>`;
    for (let x = Math.max(0, Math.ceil(v.x0 / sx) * sx); x <= Math.min(1, v.x1); x += sx) if (x > 1e-6 && x < 1 - 1e-6) grid += `<line x1="${X(x)}" x2="${X(x)}" y1="0" y2="${H}" class="ce-grid"/>`;
    // numbers on the axes, like After Effects: % of the change (value graph) or the speed, and the time
    let lbl = '';
    for (let y = Math.ceil(v.y0 / sy) * sy; y <= v.y1 + 1e-9; y += sy) {
      const yy = Y(y); if (yy < 8 || yy > H - 12) continue;
      lbl += `<text x="3" y="${(yy - 2).toFixed(1)}" class="ce-lbl">${speed ? fmtSp(y) : `${fmtN(fy(y) * 100)}%`}</text>`;
    }
    for (let x = Math.max(0, Math.ceil(v.x0 / sx) * sx); x <= Math.min(1, v.x1) + 1e-9; x += sx) {
      const xx = X(x); if (xx < 26 || xx > W - 18) continue;
      lbl += `<text x="${xx.toFixed(1)}" y="${H - 2}" class="ce-lbl" text-anchor="middle">${ed.u && ed.u.frames ? `${fmtN(x * ed.u.frames)}f` : `${fmtN(x * 100)}%`}</text>`;
    }
    lbl = ''; // no numbers on the axes
    grid += `<line x1="${X(0)}" x2="${X(0)}" y1="0" y2="${H}" class="ce-base"/><line x1="${X(1)}" x2="${X(1)}" y1="0" y2="${H}" class="ce-base"/>`;
    const out = ''; // (no dark bars on the sides)
    let body;
    if (speed) {
      const sm = speedSamples(b);
      const d = sm.map((q, i) => `${i ? 'L' : 'M'}${X(q[0]).toFixed(1)} ${Y(Math.max(v.y0 - 5, Math.min(v.y1 + 5, q[1]))).toFixed(1)}`).join(' ');
      svg._samp = sm;
      body = `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" class="ce-base"/><line x1="0" x2="${W}" y1="${Y(1)}" y2="${Y(1)}" class="ce-avg"/>
        ${isMulti(ed) ? '' : `<line x1="${X(0)}" y1="${Y(hp[0][1])}" x2="${X(hp[0][0])}" y2="${Y(hp[0][1])}" class="ce-arm"/><line x1="${X(1)}" y1="${Y(hp[1][1])}" x2="${X(hp[1][0])}" y2="${Y(hp[1][1])}" class="ce-arm"/>`}
        <path d="${d}" class="ce-curve"/><path d="${d}" class="ce-grab"/><circle cx="${X(0)}" cy="${Y(hp[0][1])}" r="3" class="ce-end"/><circle cx="${X(1)}" cy="${Y(hp[1][1])}" r="3" class="ce-end"/>`;
    } else if (isMulti(ed)) {
      const P = ed.P; let d = `M${X(0)} ${Y(fy(0))}`, arms = '', pts = '';
      for (let i = 0; i < P.length - 1; i++) { const z = segBz(P[i], P[i + 1]); d += ` C${X(z[2])} ${Y(fy(z[3]))} ${X(z[4])} ${Y(fy(z[5]))} ${X(z[6])} ${Y(fy(z[7]))}`; }
      P.forEach((q, i) => {
        if (q.l) arms += `<line x1="${X(q.x)}" y1="${Y(fy(q.y))}" x2="${X(q.l[0])}" y2="${Y(fy(q.l[1]))}" class="ce-arm"/><circle cx="${X(q.l[0])}" cy="${Y(fy(q.l[1]))}" r="4.5" class="ce-h ce-hs ${edDrag === `l${i}` ? 'on' : ''}"/>`;
        if (q.r) arms += `<line x1="${X(q.x)}" y1="${Y(fy(q.y))}" x2="${X(q.r[0])}" y2="${Y(fy(q.r[1]))}" class="ce-arm"/><circle cx="${X(q.r[0])}" cy="${Y(fy(q.r[1]))}" r="4.5" class="ce-h ce-hs ${edDrag === `r${i}` ? 'on' : ''}"/>`;
        pts += i === 0 || i === P.length - 1 ? `<circle cx="${X(q.x)}" cy="${Y(fy(q.y))}" r="3" class="ce-end"/>` : `<rect x="${X(q.x) - 5}" y="${Y(fy(q.y)) - 5}" width="10" height="10" rx="2" class="ce-pt ${ed.sel === i ? 'sel' : ''} ${edDrag === `p${i}` ? 'on' : ''}"/>`;
      });
      body = `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" class="ce-base"/><line x1="0" x2="${W}" y1="${Y(1)}" y2="${Y(1)}" class="ce-base"/>${arms}<path d="${d}" class="ce-curve"/><path d="${d}" class="ce-grab"/>${pts}`;
    } else {
      const A = Y(fy(0)), Z = Y(fy(1)), d = `M${X(0)} ${A} C${X(b[0])} ${Y(fy(b[1]))} ${X(b[2])} ${Y(fy(b[3]))} ${X(1)} ${Z}`;
      body = `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" class="ce-base"/><line x1="0" x2="${W}" y1="${Y(1)}" y2="${Y(1)}" class="ce-base"/>
        <line x1="${X(0)}" y1="${A}" x2="${X(hd[0][0])}" y2="${Y(hd[0][1])}" class="ce-arm"/><line x1="${X(1)}" y1="${Z}" x2="${X(hd[1][0])}" y2="${Y(hd[1][1])}" class="ce-arm"/>
        <path d="${d}" class="ce-curve"/><circle cx="${X(0)}" cy="${A}" r="3" class="ce-end"/><circle cx="${X(1)}" cy="${Z}" r="3" class="ce-end"/>`;
    }
    svg.innerHTML = `${out}${grid}${lbl}${body}<circle id="ceDot" r="3.5" class="ce-dot" cx="${X(0)}" cy="${Y(speed ? hp[0][1] : fy(0))}"/>
      ${isMulti(ed) ? '' : [0, 1].map((h) => `<circle cx="${X(hd[h][0])}" cy="${Y(hd[h][1])}" r="14" class="ce-hit"/><circle data-h="${h}" cx="${X(hd[h][0])}" cy="${Y(hd[h][1])}" r="6" class="ce-h ${edDrag === h ? 'on' : ''}"/>`).join('')}`;
    svg._map = { X, Y, W, H, pad, v, hp: hd };
    const pc = $('#cePts'); if (pc) { pc.textContent = isMulti(ed) ? `${ed.P.length} / ${MAXP}` : ''; pc.hidden = !isMulti(ed); }
    const dm = $('#ceDel'); if (dm) dm.disabled = !isMulti(ed);
    const vals = $('#ceVals'); if (vals && !vals.querySelector('input') && isMulti(ed)) vals.textContent = `${ed.P.length} points`;
    else if (vals && !vals.querySelector('input')) vals.textContent = speed ? (() => { const [s0, s1] = speedsOf(b); return `${fmtN(b[0] * 100)}% ${fmtSp(s0)} · ${fmtN((1 - b[2]) * 100)}% ${fmtSp(s1)}`; })() : b.map((x) => r3(x)).join(', ');
    const nm = $('#ceName'); if (nm) nm.textContent = ed.name || 'Custom';
    if (document.body.classList.contains('calm') || cvState.ball === false) { const dd = svg.querySelector('#ceDot'); if (dd) dd.style.display = 'none'; }
    if (edPop) { edPop = false; $$('.ce-curve', svg).forEach((pth) => { pth.setAttribute('pathLength', '1'); pth.classList.add('draw'); }); }
    const z = $('#ceZoom'); if (z) z.classList.toggle('moved', userView);
    $$('#ceMode button').forEach((x) => x.classList.toggle('on', x.dataset.m === edMode));
  }
  function animateDot() {
    const now = performance.now(); // (not the time given by the frame: inside After Effects it can run on another clock)
    const svg = $('#ceG'); if (!svg || !shown('curves')) { edRaf = 0; return; }
    if (document.body.classList.contains('calm') || cvState.ball === false) { edRaf = 0; const d0 = $('#ceDot'); if (d0) d0.style.display = 'none'; return; }
    const m = svg._map, dot = $('#ceDot');
    if (m && dot) {
      const cyc = ((now - edT0) / 1000) % 1.6, x = Math.min(1, cyc / 1.2);
      let y;
      if (edMode === 'speed' && svg._samp) { const sm = svg._samp; let k = 0; while (k < sm.length - 1 && sm[k + 1][0] < x) k++; y = sm[k][1]; } else y = fy(curveAt(ed.b, x));
      dot.setAttribute('cx', m.X(x)); dot.setAttribute('cy', m.Y(Math.max(m.v.y0, Math.min(m.v.y1, y))));
    }
    edRaf = requestAnimationFrame(animateDot);
  }
  // screen → graph values
  function graphAt(svg, e, m0) {
    const m = m0 || svg._map, r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * m.W, py = ((e.clientY - r.top) / r.height) * m.H;
    return { px, py, x: m.v.x0 + ((px - m.pad) / (m.W - 2 * m.pad)) * (m.v.x1 - m.v.x0), y: m.v.y0 + ((m.H - m.pad - py) / (m.H - 2 * m.pad)) * (m.v.y1 - m.v.y0) };
  }
  // axis: 'x' (Ctrl + scroll), 'y' (Shift + scroll) or both (scroll)
  function zoomGraph(f, cx, cy, axis) {
    const v = edRange || rangeFor(ed.b);
    if (cx == null) { cx = (v.x0 + v.x1) / 2; cy = (v.y0 + v.y1) / 2; }
    const fx = axis === 'y' ? 1 : f, fyz = axis === 'x' ? 1 : f;
    const sx = (v.x1 - v.x0) * fx, sy = (v.y1 - v.y0) * fyz;
    if (sx < 0.04 || sy < 0.04 || sx > 8 || sy > 40) return;
    edRange = { x0: cx - (cx - v.x0) * fx, x1: cx + (v.x1 - cx) * fx, y0: cy - (cy - v.y0) * fyz, y1: cy + (v.y1 - cy) * fyz };
    userView = true; drawEditor();
  }
  // a smooth glide from the graph on screen to the next one (simple curves; points curves just switch)
  let edTween = 0, edTweenNext = null, edPop = false, edSeq = 0;
  function finishTween() { if (edTweenNext) { cancelAnimationFrame(edTween); ed = edTweenNext; edTweenNext = null; if (!userView) edRange = null; drawEditor(); } }
  // next: the graph to show. after(): what to do once it is shown (the curve is sent to After Effects only then:
  // AE is busy while it works and the panel would stand still in the middle of the glide).
  function setEdAnimated(next, after) {
    finishTween(); markCur(next);
    const seq = ++edSeq, calm = document.body.classList.contains('calm') || typeof requestAnimationFrame !== 'function';
    const from = ed.b.slice(), to = next.b.slice(), multi = isMulti(ed) || isMulti(next), keep = ed;
    ed = next; const r1 = rangeFor(next.b); ed = keep; const r0 = edRange || rangeFor(ed.b);
    const done = () => { if (seq === edSeq && after) after(); };
    const same = (a, c) => a.x0 === c.x0 && a.x1 === c.x1 && a.y0 === c.y0 && a.y1 === c.y1;
    if (calm || (!multi && String(from) === String(to) && same(r0, r1))) { ed = next; saveEd(); if (!userView) edRange = null; drawEditor(); done(); return; }
    if (multi) { ed = next; edPop = true; saveEd(); if (!userView) edRange = null; drawEditor(); setTimeout(done, 300); return; }
    store.set('editor', next); edTweenNext = next; ed = { ...next, b: from.slice() }; if (!userView) edRange = r0;
    const t0 = performance.now(), D = 260, lerp = (x, y, e) => x + (y - x) * e;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / D), e = 1 - Math.pow(1 - k, 3);
      if (k < 1) { ed.b = from.map((v, i) => lerp(v, to[i], e)); if (!userView) edRange = { x0: lerp(r0.x0, r1.x0, e), x1: lerp(r0.x1, r1.x1, e), y0: lerp(r0.y0, r1.y0, e), y1: lerp(r0.y1, r1.y1, e) }; drawEditor(); edTween = requestAnimationFrame(step); }
      else { ed = next; edTweenNext = null; if (!userView) edRange = null; drawEditor(); done(); }
    };
    drawEditor(); edTween = requestAnimationFrame(step);
  }
  function fitGraph() { userView = false; edRange = null; drawEditor(); }
  // speed graph flip: the curve mirrored on its diagonal (its inverse). Its speeds become 1 / speed,
  // so a valley (fast start and end) becomes a hill (an ease) and back.
  const endSpeeds = (b) => [b[0] > 0.001 ? b[1] / b[0] : 99, b[2] < 0.999 ? (1 - b[3]) / (1 - b[2]) : 99];
  const isValley = (b) => { const [a, z] = endSpeeds(b); return a > 1.05 && z > 1.05; };
  function flipSpeed() {
    const c = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000, b = ed.b;
    ed = { ...ed, b: [c(b[1]), b[0], c(b[3]), b[2]], name: ed.name === 'Linear' ? 'Linear' : 'Custom' }; saveEd();
  }
  function setMode(m) {
    edMode = m; store.set('cvMode', m); userView = false; edRange = null;
    // the speed graph opens as a hill (an ease); a curve that would show a valley is flipped
    const flipped = m === 'speed' && isValley(ed.b); if (flipped) flipSpeed();
    drawEditor();
    status(m === 'speed' ? 'Speed graph: the two ends stay fixed · Drag the curve or the handles' : 'Value graph');
  }
  // invert: the value graph is drawn going down (highest point on the left, lowest on the right), as for a
  // property that decreases. The ease itself doesn't change: After Effects uses the same speeds either way.
  function invertCurve() {
    finishTween();
    const q3 = (v) => r3(1 - v);
    if (isMulti(ed)) {
      ed.P = ed.P.slice().reverse().map((q) => ({ x: q3(q.x), y: q3(q.y), l: q.r ? [q3(q.r[0]), q3(q.r[1])] : null, r: q.l ? [q3(q.l[0]), q3(q.l[1])] : null }));
      ed.sel = null; ed.name = ed.name === 'Linear' ? 'Linear' : 'Custom'; saveEd(); userView = false; edRange = null; drawEditor();
    } else {
      const c = ed.b; userView = false; edRange = null;
      setEdAnimated({ ...ed, b: [q3(c[2]), q3(c[3]), q3(c[0]), q3(c[1])], name: ed.name === 'Linear' ? 'Linear' : 'Custom' });
    }
    remember('curve:invert'); status('Curve inverted · Turned 180° (press again to go back)');
  }
  // Mouse events on the whole document (works the same in every After Effects, Mac and Windows),
  // and a big grab zone around each handle: no need to hit the small circle exactly.
  function handleAt(svg, e) {
    const m = svg._map; if (!m) return -1;
    const p = graphAt(svg, e); let h = -1, best = 14;
    [0, 1].forEach((i) => { const dd = Math.hypot(m.X(m.hp[i][0]) - p.px, m.Y(m.hp[i][1]) - p.py); if (dd < best) { best = dd; h = i; } });
    return h;
  }
  // the numbers of a handle, in After Effects' terms (Keyframe Velocity): influence and speed
  function showTip(h) {
    return; // eslint-disable-next-line no-unreachable
    const tip = $('#ceTip'), svg = $('#ceG'); if (!tip || !svg || !svg._map) return;
    const m = svg._map, b = ed.b, inf = h ? (1 - b[2]) * 100 : b[0] * 100, sp = speedsOf(b)[h];
    tip.innerHTML = `<b>${h ? 'Ease in' : 'Ease out'}</b><span>Influence</span><i>${fmtN(inf)}%</i><span>Speed</span><i>${fmtSp(sp)}</i>`;
    tip.hidden = false;
    const x = m.X(m.hp[h][0]), y = m.Y(m.hp[h][1]), w = tip.offsetWidth, H = svg.clientHeight, W = svg.clientWidth;
    tip.style.left = `${Math.max(2, Math.min(W - w - 2, x - w / 2))}px`;
    tip.style.top = `${y - 44 < 2 ? Math.min(H - 40, y + 14) : y - 44}px`;
  }
  const hideTip = () => { const t = $('#ceTip'); if (t) t.hidden = true; };
  // double-click a handle: type its influence and speed, like After Effects' Keyframe Velocity
  function openVelocity(h) {
    const wrap = $('.ce-wrap'); if (!wrap) return;
    hideTip(); const old = $('#ceVel'); if (old) old.remove();
    const b = ed.b, inf = h ? (1 - b[2]) * 100 : b[0] * 100, sp = speedsOf(b)[h], real = !!(ed.u && ed.u.avg);
    wrap.insertAdjacentHTML('beforeend', `<div class="ce-vel" id="ceVel"><div class="cv-t"><b>Keyframe velocity</b><span>${h ? 'Ease in' : 'Ease out'}</span></div>
      <label><span>Influence</span><input class="in" id="cvInf" type="number" step="0.1" min="0.1" max="100" value="${fmtN(inf)}"><i>%</i></label>
      <label><span>Speed</span><input class="in" id="cvSp" type="number" step="0.01" min="0" value="${fmtN(real ? sp * ed.u.avg : sp)}"><i>${real ? '/s' : '×'}</i></label>
      <div class="row"><button class="b main grow" id="cvOk">OK</button><button class="b" id="cvNo">${ICON.x}</button></div></div>`);
    const box = $('#ceVel'), fi = $('#cvInf', box), fs = $('#cvSp', box);
    fi.focus(); fi.select();
    const close = () => box.remove();
    const ok = () => {
      const i = Math.max(0.1, Math.min(100, Number(fi.value) || 0.1)) / 100;
      let v = Math.max(0, Number(fs.value) || 0); if (real) v /= ed.u.avg;
      const nb = ed.b.slice();
      if (h === 0) { nb[0] = r3(i); nb[1] = r3(v * i); } else { nb[2] = r3(1 - i); nb[3] = r3(1 - v * i); }
      ed = { ...ed, b: nb, name: 'Custom' }; saveEd(); if (!userView) edRange = null; drawEditor(); close();
      if (cvState.live && ctx.comp) applyCurve('Custom', ed.b);
    };
    [fi, fs].forEach((x) => x.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') ok(); if (e.key === 'Escape') close(); }));
    $('#cvOk', box).addEventListener('click', ok); $('#cvNo', box).addEventListener('click', close);
  }
  let lastDown = {};
  // several points: drag a point (its handles come along) or a handle. The handles of a point in the middle stay
  // in line (a smooth curve): Alt breaks them. Shift: flat handle. Ctrl/Cmd: 10× finer. Double-click a point: away.
  function multiHit(svg, e) {
    const m = svg._map, p = graphAt(svg, e), P = ed.P; let best = 12, hit = null;
    const at = (x, y, w) => { const d = Math.hypot(m.X(x) - p.px, m.Y(fy(y)) - p.py); if (d < best) { best = d; hit = w; } };
    P.forEach((q, i) => { if (i > 0 && i < P.length - 1) at(q.x, q.y, `p${i}`); });
    P.forEach((q, i) => { if (q.l) at(q.l[0], q.l[1], `l${i}`); if (q.r) at(q.r[0], q.r[1], `r${i}`); });
    return { hit, p };
  }
  let multiLast = {};
  function multiDown(svg, e) {
    if (edMode === 'speed') return status('Several points: shape them in the Value graph', 'err');
    const { hit, p } = multiHit(svg, e), now = Date.now();
    if (hit && hit[0] === 'p' && multiLast.h === hit && now - multiLast.t < 400) { multiLast = {}; return delPoint(Number(hit.slice(1))); }
    multiLast = { h: hit, t: now };
    if (!hit) return; // the view never moves by hand
    if (!hit) { // empty space: move the view, as before (a double-click on the curve adds a point)
      const start = { x: e.clientX, y: e.clientY, v: { ...(edRange || rangeFor(ed.b)) } }; svg.classList.add('panning');
      const mv = (ev) => { const r = svg.getBoundingClientRect(), mm = svg._map; if (Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y) < 3) return; const dx = ((ev.clientX - start.x) / r.width) * (mm.W / (mm.W - 2 * mm.pad)) * (start.v.x1 - start.v.x0), dy = ((ev.clientY - start.y) / r.height) * (mm.H / (mm.H - 2 * mm.pad)) * (start.v.y1 - start.v.y0); edRange = { x0: start.v.x0 - dx, x1: start.v.x1 - dx, y0: start.v.y0 + dy, y1: start.v.y1 + dy }; userView = true; drawEditor(); };
      const up = () => { document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true); svg.classList.remove('panning'); };
      document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true); return;
    }
    const i = Number(hit.slice(1)), kind = hit[0], P = ed.P, q = P[i], map0 = { ...svg._map, v: { ...svg._map.v } };
    if (kind === 'p') { ed.sel = i; }
    edDrag = hit; svg.classList.add('dragging'); drawEditor();
    let last = p, rx = null, ry = null;
    const move = (ev) => {
      const g = graphAt(svg, ev, map0), k = ev.ctrlKey || ev.metaKey ? 0.1 : 1, dx = (g.x - last.x) * k, dy = (fy(g.y) - fy(last.y)) * k; last = g;
      const lo = P[Math.max(0, i - 1)].x, hi = P[Math.min(P.length - 1, i + 1)].x;
      if (ev.shiftKey) { if (rx === null) { const c0 = kind === 'p' ? [q.x, q.y] : (kind === 'l' ? q.l : q.r); rx = c0[0]; ry = c0[1]; } rx += dx; ry += dy; } else rx = null;
      if (kind === 'p') {
        const nx = Math.max(lo + 0.01, Math.min(hi - 0.01, ev.shiftKey ? snapG(rx) : q.x + dx)), mx = nx - q.x, ny = clampY(ev.shiftKey ? snapG(ry) : q.y + dy), my = ny - q.y;
        q.x = nx; q.y = ny;
        if (q.l) q.l = [Math.max(lo, Math.min(q.x, q.l[0] + mx)), q.l[1] + my];
        if (q.r) q.r = [Math.max(q.x, Math.min(hi, q.r[0] + mx)), q.r[1] + my];
      } else {
        const h = kind === 'l' ? q.l : q.r; let hx = ev.shiftKey ? snapG(rx) : h[0] + dx, hy = ev.shiftKey ? snapG(ry) : h[1] + dy;
        hx = kind === 'l' ? Math.max(lo, Math.min(q.x, hx)) : Math.max(q.x, Math.min(hi, hx));
        h[0] = hx; h[1] = clampY(hy);
        // the other handle of a point in the middle stays in line (same length as it had)
        const o = kind === 'l' ? q.r : q.l;
        if (o && !ev.altKey && i > 0 && i < P.length - 1) {
          const vx = q.x - h[0], vy = q.y - h[1], len = Math.hypot(vx, vy), ol = Math.hypot(o[0] - q.x, o[1] - q.y);
          if (len > 1e-6) { let ox = q.x + (vx / len) * ol, oy = q.y + (vy / len) * ol; const lim = kind === 'l' ? hi : lo; if ((kind === 'l' && ox > lim) || (kind === 'r' && ox < lim)) { const f = (lim - q.x) / (ox - q.x || 1e-9); ox = lim; oy = q.y + (oy - q.y) * f; } o[0] = ox; o[1] = oy; }
        }
      }
      ed.name = 'Custom'; touchRange(); drawEditor();
    };
    const up = () => {
      document.removeEventListener('mousemove', move, true); document.removeEventListener('mouseup', up, true); window.removeEventListener('blur', up);
      svg.classList.remove('dragging'); edDrag = -1;
      P.forEach((z) => { z.x = r3(z.x); z.y = r3(z.y); if (z.l) z.l = z.l.map(r3); if (z.r) z.r = z.r.map(r3); });
      if (!userView) edRange = null; drawEditor(); saveEd();
      if (cvState.live && ctx.comp) applyCurve('Custom', ed.b);
    };
    document.addEventListener('mousemove', move, true); document.addEventListener('mouseup', up, true); window.addEventListener('blur', up);
  }
  function bindEditor() {
    if (edMode === 'speed' && isValley(ed.b)) flipSpeed();
    const svg = $('#ceG');
    svg.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      finishTween();
      e.preventDefault();
      const m = svg._map; if (!m) return;
      if (isMulti(ed)) return multiDown(svg, e);
      const p = graphAt(svg, e);
      let h = -1, best = 22;
      [0, 1].forEach((i) => { const dd = Math.hypot(m.X(m.hp[i][0]) - p.px, m.Y(m.hp[i][1]) - p.py); if (dd < best) { best = dd; h = i; } });
      // double-click on a handle (the graph is redrawn between the two clicks, so it is detected here)
      const now = Date.now();
      lastDown = { h, t: now };
      if (h < 0) return; // no panning: the view never moves
      const start = { x: e.clientX, y: e.clientY, v: { ...(edRange || rangeFor(ed.b)) } };
      // speed graph: grab the curve itself (not only the handles). Up/down = higher or flatter hill,
      // left/right = the fast part comes earlier or later. The two ends never move.
      let body = null;
      if (h < 0 && edMode === 'speed' && svg._samp) {
        let near = 14; svg._samp.forEach((q) => { const dd = Math.hypot(m.X(q[0]) - p.px, m.Y(Math.max(m.v.y0, Math.min(m.v.y1, q[1]))) - p.py); if (dd < near) near = dd; });
        if (near < 14) { const a = ed.b[0], c = 1 - ed.b[2]; body = { T: Math.max(0.04, a + c), B: a / Math.max(0.04, a + c), y: p.y, x: p.x, sp: m.v.y1 - m.v.y0 }; }
      }
      // the handle follows the mouse from where it was grabbed (no jump); Ctrl/Cmd = 10× finer
      const hp0 = h >= 0 ? m.hp[h] : null, cur = hp0 ? { x: hp0[0], y: hp0[1] } : null;
      let last = p; const sp0 = speedsOf(ed.b), map0 = { ...m, v: { ...m.v } };
      if (h >= 0) { edDrag = h; svg.classList.add('dragging'); drawEditor(); showTip(h); }
      else if (body) { edDrag = 2; svg.classList.add('dragging'); drawEditor(); }
      else svg.classList.add('panning');
      const move = (ev) => {
        if (edDrag === 2) {
          const q = graphAt(svg, ev), T = Math.max(0.04, Math.min(1.96, body.T * Math.exp(((q.y - body.y) / body.sp) * 1.6))), B = Math.max(0.05, Math.min(0.95, body.B + (q.x - body.x)));
          const x1 = r3(Math.max(0.01, Math.min(0.99, T * B))), x2 = r3(Math.max(0.01, Math.min(0.99, 1 - T * (1 - B))));
          ed.b = [x1, r3(sp0[0] * x1), x2, r3(1 - sp0[1] * (1 - x2))];
          ed.name = 'Custom'; drawEditor();
        } else if (edDrag >= 0) {
          const q = graphAt(svg, ev, map0), k = ev.ctrlKey || ev.metaKey ? 0.1 : 1; // the scale of the start: the view can grow meanwhile
          cur.x += (q.x - last.x) * k; cur.y += (q.y - last.y) * k; last = q;
          if (edMode === 'speed') {
            // like After Effects' speed graph: sideways = influence. The speed at the keyframe stays as it is,
            // unless Alt is held: then up/down changes it. Shift: speed 0
            const sp = ev.shiftKey ? 0 : ev.altKey ? cur.y : speedsOf(ed.b)[edDrag];
            if (!ev.altKey) cur.y = sp;
            if (edDrag === 0) { const x = r3(Math.max(0.001, Math.min(1, cur.x))); ed.b[0] = x; ed.b[1] = r3(sp * x); }
            else { const x = r3(Math.max(0, Math.min(0.999, cur.x))); ed.b[2] = x; ed.b[3] = r3(1 - sp * (1 - x)); }
          } else {
            let x = Math.max(0, Math.min(1, cur.x));
            let y = clampY(fy(cur.y));
            if (ev.shiftKey) { x = Math.max(0, Math.min(1, snapG(x))); y = snapG(y); } // Shift: snaps to every line of the grid
            ed.b[edDrag * 2] = r3(x); ed.b[edDrag * 2 + 1] = r3(y);
          }
          ed.name = 'Custom'; touchRange();
          drawEditor(); showTip(edDrag);
        } else {
          const r = svg.getBoundingClientRect(), mm = svg._map;
          const dx = ((ev.clientX - start.x) / r.width) * (mm.W / (mm.W - 2 * mm.pad)) * (start.v.x1 - start.v.x0);
          const dy = ((ev.clientY - start.y) / r.height) * (mm.H / (mm.H - 2 * mm.pad)) * (start.v.y1 - start.v.y0);
          if (Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y) < 3) return;
          edRange = { x0: start.v.x0 - dx, x1: start.v.x1 - dx, y0: start.v.y0 + dy, y1: start.v.y1 + dy }; userView = true; drawEditor();
        }
      };
      const up = () => {
        document.removeEventListener('mousemove', move, true); document.removeEventListener('mouseup', up, true); window.removeEventListener('blur', up);
        svg.classList.remove('dragging', 'panning'); hideTip();
        if (edDrag < 0) return;
        edDrag = -1; if (!userView) edRange = null; drawEditor(); saveEd();
        if (cvState.live && ctx.comp) applyCurve('Custom', ed.b);
      };
      document.addEventListener('mousemove', move, true); document.addEventListener('mouseup', up, true); window.addEventListener('blur', up);
    });
    svg.addEventListener('mousemove', (e) => { if (isMulti(ed) || edDrag >= 0) return; const h = handleAt(svg, e); if (h >= 0) showTip(h); else hideTip(); });
    svg.addEventListener('mouseleave', () => { if (edDrag < 0) hideTip(); });
    svg.addEventListener('dblclick', (e) => {
      e.preventDefault();
      if (isMulti(ed) ? multiHit(svg, e).hit : handleAt(svg, e) >= 0) return;
      const m = svg._map, p = graphAt(svg, e);
      // on the curve: a new point there; elsewhere: fit the view
      if (edMode === 'value' && p.x > 0.02 && p.x < 0.98 && Math.abs(m.Y(fy(curveAt(ed.b, p.x))) - p.py) < 12) return addPoint(p.x);
      fitGraph();
    });
    $('#ceAdd').addEventListener('click', () => addPoint());
    $('#ceDel').addEventListener('click', () => delPoint());
    svg.tabIndex = 0;
    svg.addEventListener('keydown', (e) => { if ((e.key === 'Delete' || e.key === 'Backspace') && isMulti(ed) && ed.sel) { e.preventDefault(); e.stopPropagation(); delPoint(); } });
    $('#ceInv').addEventListener('click', invertCurve);
    $$('#ceMode button').forEach((x) => x.addEventListener('click', () => setMode(x.dataset.m)));
    // type the values directly
    $('#ceVals').addEventListener('click', () => {
      const box = $('#ceVals'); if (box.querySelector('input')) return;
      if (isMulti(ed)) return status('Values can be typed for a simple ease (2 points)');
      const inp = document.createElement('input'); inp.className = 'in'; inp.value = ed.b.join(', ');
      box.textContent = ''; box.appendChild(inp); inp.focus(); inp.select();
      const done = (ok) => {
        if (ok) { const n = inp.value.split(/[ ,;]+/).map(Number).filter((v) => !Number.isNaN(v)); if (n.length === 4) { ed = { b: [Math.max(0, Math.min(1, n[0])), n[1], Math.max(0, Math.min(1, n[2])), n[3]], name: 'Custom' }; saveEd(); } else status('Type 4 numbers, like 0.33, 0, 0.67, 1', 'err'); }
        box.textContent = ''; if (!userView) edRange = null; drawEditor();
      };
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
      inp.addEventListener('blur', () => done(true));
    });
  }
  // Read keys: loads the ease of the selected keyframes in the graph and shows their values
  // (influence, speed, values, duration). With several pairs selected, ‹ › go from one to the next.
  let keyRead = null;
  // In a narrow panel, Read keys gives up its label first so Apply keeps its own
  function fitReadBtn() {
    const l = $('#ceRead .lbl'); if (!l) return;
    l.style.display = ''; if (l.scrollWidth > l.clientWidth + 1) l.style.display = 'none';
  }
  const fmtNum = (n) => String(Math.round(n * 100) / 100);
  function keysHTML() {
    return ''; // the card with the keyframe values is not shown in this build
    if (!keyRead) return '';
    const k = keyRead.pairs[keyRead.i], n = keyRead.pairs.length;
    const ease = (inf, sp) => (k.hold ? 'Hold' : k.linear ? 'Linear' : `${fmtNum(inf)}% · speed ${fmtNum(sp)}/s`);
    return `<div class="ck" id="ceKeys">
      <div class="ck-head">${n > 1 ? `<button class="ck-nav" data-step="-1" title="Previous pair of keyframes">${ICON.chevL}</button>` : ''}
        <span class="ck-name"><b>${esc(k.prop)}</b>${k.layer ? `<small>${esc(k.layer)}</small>` : ''}</span>
        ${n > 1 ? `<span class="ck-count">${keyRead.i + 1} / ${n}</span><button class="ck-nav" data-step="1" title="Next pair of keyframes">${ICON.chevR}</button>` : ''}
        <button class="ck-nav" id="ckClose" title="Close">${ICON.x}</button></div>
      <div class="ck-grid">
        <span>Keyframes</span><b>${k.k1} → ${k.k2}</b>
        <span>Duration</span><b>${k.frames} frames (${fmtNum(k.t2 - k.t1)} s)</b>
        <span>From</span><b class="ck-v">${esc(k.v1)}</b>
        <span>To</span><b class="ck-v">${esc(k.v2)}</b>
        <span>Ease out</span><b>${ease(k.outInf, k.outSpeed)}</b>
        <span>Ease in</span><b>${ease(k.inInf, k.inSpeed)}</b>
        ${k.hold || k.linear ? '' : `<span>Average</span><b>speed ${fmtNum(k.avg)}/s</b>`}
      </div>${keyRead.total > n ? `<div class="ck-more">Showing the first ${n} pairs</div>` : ''}${n > 1 ? `<div class="opt ck-all ${keyRead.all !== false ? 'on' : ''}" id="ckAll" title="Apply · the first graph goes on the first selected pair, the second on the second…"><span class="box"></span><span class="k">Paste all ${n} graphs in order</span></div>` : ''}</div>`;
  }
  function showKeys() {
    const old = $('#ceKeys'), html = keysHTML();
    if (old) { if (html) old.outerHTML = html; else old.remove(); }
    else if (html) { const ce = $('.ce'); if (ce) ce.insertAdjacentHTML('afterend', html); }
    const view = ($('.ce') && $('.ce').closest('[data-tab]')) || $('#view'), on = !!$('#ceKeys');
    if (view && view.classList.contains('ck-on') !== on) { view.classList.toggle('ck-on', on); requestAnimationFrame(drawEditor); }
    const box = $('#ceKeys'); if (!box) return;
    $$('[data-step]', box).forEach((b) => b.addEventListener('click', () => {
      const n = keyRead.pairs.length; keyRead.i = (keyRead.i + Number(b.dataset.step) + n) % n; loadPair(); showKeys();
    }));
    $('#ckClose', box).addEventListener('click', () => { keyRead = null; showKeys(); });
    const all = $('#ckAll', box); if (all) all.addEventListener('click', () => { keyRead.all = keyRead.all === false; all.classList.toggle('on', keyRead.all !== false); });
  }
  function loadPair() {
    const k = keyRead.pairs[keyRead.i];
    if (k.hold) return status('Hold keyframe: no ease to show');
    edGrow = false; userView = false; edRange = null; setEdAnimated({ b: fromAE(k.curve).map(r3), name: 'From keyframes', u: { avg: k.avg, frames: k.frames } });
  }
  async function readCurve(btn) {
    const r = await host('nt_curveRead');
    if (!r.ok) { flash(btn, false); return status(ERR[r.error] || r.error, 'err'); }
    const pairs = r.pairs && r.pairs.length ? r.pairs : [{ prop: r.prop || 'Keyframes', layer: '', k1: 1, k2: 2, t1: 0, t2: 0, frames: 0, v1: '', v2: '', outInf: r.curve.outInf, inInf: r.curve.inInf, outSpeed: 0, inSpeed: 0, avg: 0, curve: r.curve }];
    keyRead = { pairs, i: 0, total: r.total || pairs.length };
    loadPair(); showKeys(); flash(btn, true);
    status(pairs.length > 1 ? `${pairs.length} pairs of keyframes read` : 'Ease of the selected keyframes loaded in the graph');
  }
  // Save: asks for a name right in the panel (Enter to save, Esc to cancel)
  function saveCurve() {
    const row = $('#ceRow'); if (!row || row.dataset.naming) return;
    const list = store.get('curves', []);
    finishTween();
    const nums = list.map((c) => parseFloat(String(c.name).trim())).filter((n) => Number.isFinite(n)), suggestion = String((nums.length ? Math.floor(Math.max(...nums)) : 0) + 1);
    row.dataset.naming = '1';
    row.innerHTML = `<input class="in grow" id="ceNameIn" maxlength="32" placeholder="Name" value="${esc(suggestion)}"><button class="b main" id="ceNameOk" title="Save · Adds it to your library">${ICON.plus}<span class="lbl">Save</span></button><button class="b" id="ceNameNo" title="Cancel">${ICON.x}</button>`;
    const inp = $('#ceNameIn'); inp.focus(); inp.select();
    const done = (ok) => {
      if (ok) {
        const name = inp.value.trim();
        if (!name) { inp.focus(); return status('Give your curve a name', 'err'); }
        const l = store.get('curves', []);
        const at = l.findIndex((c) => c.name.toLowerCase() === name.toLowerCase());
        const item = isMulti(ed) ? { name, b: ed.b.map(r3), P: JSON.parse(JSON.stringify(ed.P)) } : { name, b: ed.b.map(r3) };
        if (at >= 0) l[at] = item; else l.push(item);
        store.set('curves', l); ed.name = name; saveEd();
        status(at >= 0 ? `“${name}” updated` : `“${name}” saved in your curves`);
      }
      render();
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    $('#ceNameOk').addEventListener('mousedown', (e) => e.preventDefault());
    $('#ceNameOk').addEventListener('click', () => done(true));
    $('#ceNameNo').addEventListener('click', () => done(false));
  }

  // Import: graphs from a Flow library file (.flow = a JSON list of { name, value: [x1, y1, x2, y2] }).
  // They are added to My curves (same name and same values are skipped).
  function parseFlow(txt) {
    let d; try { d = JSON.parse(String(txt).replace(/^\uFEFF/, '')); } catch { return null; }
    if (d && !Array.isArray(d) && Array.isArray(d.curves)) d = d.curves;
    if (!Array.isArray(d)) return null;
    const q = (x) => Math.round(x * 10000) / 10000, out = [];
    d.forEach((c) => {
      const v = Array.isArray(c) ? c : c && (c.value || c.b || c.bezier || c.curve);
      if (!Array.isArray(v) || v.length < 4) return;
      const b = v.slice(0, 4).map(Number); if (b.some((x) => !Number.isFinite(x))) return;
      out.push({ name: c && !Array.isArray(c) && c.name != null && String(c.name).trim() ? String(c.name).trim() : 'Flow', b: [Math.max(0, Math.min(1, b[0])), b[1], Math.max(0, Math.min(1, b[2])), b[3]].map(q) });
    });
    return out;
  }
  function addFlow(txt) {
    const got = parseFlow(txt);
    if (!got || !got.length) return status('Not a Flow library: choose a .flow file', 'err');
    const list = store.get('curves', []); let n = 0;
    got.forEach((c) => { if (!list.some((m) => m.name === c.name && String(m.b) === String(c.b))) { list.push(c); n++; } });
    store.set('curves', list);
    status(n ? `${plural(n, 'graph')} imported` : 'Already in your library', n ? 'done' : undefined);
    if (n) render();
  }
  function importFlowFile(f) { try { addFlow(nreq('fs').readFileSync(f, 'utf8')); } catch { status('Could not read that file', 'err'); } }
  function importFlow() {
    if (NODE && window.cep && window.cep.fs && window.cep.fs.showOpenDialog) {
      const r = window.cep.fs.showOpenDialog(false, false, 'Flow library to import (.flow)', '', ['flow', 'json']);
      let f = ((r && r.data) || [])[0]; if (!f) return;
      if (/^file:/i.test(f)) f = decodeURIComponent(f.replace(/^file:\/\/(localhost)?/i, ''));
      if (!IS_MAC) f = f.replace(/^\/([A-Za-z]:)/, '$1');
      importFlowFile(f);
      return;
    }
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.flow,.json,application/json';
    inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => addFlow(rd.result); rd.readAsText(f); });
    inp.click();
  }
  // Drag to reorder: grab an item, it follows the pointer and the others make room; the new order is
  // reported on release. A plain click (no move) still works as a click.
  let sortAt = 0;
  function makeSortable(box, sel, done) {
    if (!box) return;
    box.addEventListener('click', (e) => { if (Date.now() - sortAt < 350) { e.stopPropagation(); e.preventDefault(); } }, true);
    box.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('input, .x, .fv')) return;
      const it = e.target.closest(sel); if (!it || !box.contains(it)) return;
      const x0 = e.clientX, y0 = e.clientY; let drag = false, ghost = null, ox = 0, oy = 0;
      const mv = (ev) => {
        if (!drag) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
          drag = true; const r = it.getBoundingClientRect(); ox = x0 - r.left; oy = y0 - r.top;
          ghost = it.cloneNode(true); ghost.removeAttribute('id'); ghost.classList.add('sort-ghost');
          ghost.style.cssText = `position:fixed;left:0;top:0;width:${r.width}px;height:${r.height}px;pointer-events:none;z-index:99;margin:0`;
          box.appendChild(ghost); it.classList.add('sort-src');
        }
        ghost.style.transform = `translate(${ev.clientX - ox}px, ${ev.clientY - oy}px)`;
        const under = document.elementFromPoint(ev.clientX, ev.clientY), t = under && under.closest(sel);
        if (t && t !== it && box.contains(t)) {
          const r = t.getBoundingClientRect(), after = ev.clientX > r.left + r.width / 2, ref = after ? t.nextElementSibling : t;
          if (ref !== it && ref !== it.nextElementSibling) t.parentNode.insertBefore(it, ref === ghost ? null : ref);
        }
      };
      const up = () => {
        document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true); window.removeEventListener('blur', up);
        if (!drag) return;
        sortAt = Date.now(); if (ghost) ghost.remove(); it.classList.remove('sort-src');
        done([...box.querySelectorAll(sel)]);
      };
      document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true); window.addEventListener('blur', up);
    });
  }
  // how many graphs fit in a row of the library (2–12). Ctrl + scroll over the library, or the slider in the options.
  function curCols() {
    const n = store.get('cvCols', 0); if (n) return n;
    const g = document.querySelector('#view .grid'); const gt = g ? getComputedStyle(g).gridTemplateColumns : '', c = /px/.test(gt) && !/repeat/.test(gt) ? gt.split(' ').filter(Boolean).length : 0;
    return c || 5;
  }
  function setCols(n) {
    n = Math.max(2, Math.min(12, Math.round(n))); store.set('cvCols', n);
    const g = document.querySelector('#view .grid'); if (g) g.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;
    const sl = document.getElementById('oCols'); if (sl) sl.value = n; const lb = document.getElementById('oColsV'); if (lb) lb.textContent = n;
  }
  // Background of the main graph: a picture, a GIF or a video. It is copied next to the settings so it
  // survives if the original file moves. (In a browser preview it only lasts until the panel is closed.)
  let bgMem = null;
  function bgFileUrl(c) {
    if (c.url) return c.url;
    if (!SFILE) return '';
    const path = nreq('path'), f = path.join(path.dirname(SFILE), 'bg', c.name).replace(/\\/g, '/');
    return encodeURI('file:///' + f.replace(/^\/+/, '')) + '?v=' + (c.v || 0);
  }
  // which part of the picture is shown: position 0–100 %, zoom 100–300 %
  const BG_PLACE = [['cvBgX', 'Left / right', 0, 100, 50], ['cvBgY', 'Up / down', 0, 100, 50], ['cvBgZoom', 'Zoom', 100, 300, 100]];
  function placeBg() {
    const el = document.querySelector('#ceBg img, #ceBg video'); if (!el) return;
    const [x, y, z] = BG_PLACE.map(([k, , , , d]) => store.get(k, d));
    el.style.objectPosition = el.style.transformOrigin = `${x}% ${y}%`;
    el.style.transform = `scale(${z / 100})`;
  }
  function applyBg() {
    const box = document.getElementById('ceBg'); if (!box) { loadAmbient(); return; }
    const c = bgMem || store.get('cvBg', null), url = c ? bgFileUrl(c) : '';
    box.innerHTML = ''; box.parentNode.classList.toggle('has-bg', !!url);
    if (!url) { loadAmbient(); return; }
    box.style.setProperty('--bgdim', String(store.get('cvBgDim', 55) / 100));
    let el;
    if (c.kind === 'video') { el = document.createElement('video'); el.muted = true; el.loop = true; el.autoplay = true; el.playsInline = true; el.setAttribute('muted', ''); el.src = url; try { const pr = el.play(); if (pr && pr.catch) pr.catch(() => {}); } catch { /* autoplay blocked */ } }
    else { el = document.createElement('img'); el.draggable = false; el.src = url; }
    el.addEventListener('error', () => { box.innerHTML = ''; box.parentNode.classList.remove('has-bg'); status('This file can’t be shown as a background', 'err'); });
    box.appendChild(el); placeBg(); loadAmbient(); if (calmOn()) applyCalm();
  }
  function clearBackground() {
    bgMem = null;
    try { const c = store.get('cvBg', null); if (c && SFILE) { const path = nreq('path'), fs = nreq('fs'); fs.unlinkSync(path.join(path.dirname(SFILE), 'bg', c.name)); } } catch { /* already gone */ }
    store.set('cvBg', null); applyBg(); loadAmbient(); status('Background removed');
  }
  // a window to drag the picture into place; its shape matches the graph
  function placeDialog() {
    const box = document.getElementById('ceBg'), src = box && box.querySelector('img, video'); if (!src) return;
    const was = BG_PLACE.map(([k, , , , d]) => store.get(k, d));
    let [x, y, z] = was;
    const ratio = (box.clientWidth || 4) / (box.clientHeight || 3);
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6)';
    wrap.innerHTML = `<div style="width:min(92vw,420px,calc(70vh * ${ratio}));padding:10px;border-radius:12px;background:var(--pop);border:1px solid var(--line-2)">
      <div style="margin-bottom:8px">Drag the picture, scroll to zoom</div>
      <div data-view style="position:relative;overflow:hidden;border-radius:6px;cursor:move;aspect-ratio:${ratio}"></div>
      <div class="opt-range"><span class="k">Zoom</span><input type="range" min="100" max="300" value="${z}"><b></b></div>
      <div style="display:flex;gap:6px">${[['other', 'Other file'], ['cancel', 'Cancel'], ['ok', 'Done']].map(([k, n]) => `<button data-do="${k}" style="flex:1;justify-content:center;padding:7px;border-radius:8px;border:1px solid var(--line-2);${k === 'ok' ? 'background:var(--on);color:var(--on-ink)' : ''}">${n}</button>`).join('')}</div></div>`;
    const view = wrap.querySelector('[data-view]'), zr = wrap.querySelector('input'), el = src.cloneNode();
    el.style.cssText = 'display:block;width:100%;height:100%;object-fit:cover;pointer-events:none';
    if (el.tagName === 'VIDEO') { el.muted = true; el.loop = true; el.autoplay = true; }
    view.appendChild(el);
    const draw = () => {
      el.style.objectPosition = el.style.transformOrigin = `${x}% ${y}%`; el.style.transform = `scale(${z / 100})`;
      zr.value = z; zr.nextElementSibling.textContent = `${Math.round(z)}%`;
    };
    const save = (v) => { BG_PLACE.forEach(([k], i) => store.set(k, v[i])); placeBg(); wrap.remove(); };
    zr.addEventListener('input', () => { z = Number(zr.value); draw(); });
    view.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); z = Math.max(100, Math.min(300, z - Math.sign(e.deltaY) * 5)); draw(); });
    view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); });
    view.addEventListener('pointermove', (e) => {
      if (!view.hasPointerCapture(e.pointerId)) return;
      const W = view.clientWidth, H = view.clientHeight, nw = el.naturalWidth || el.videoWidth || W, nh = el.naturalHeight || el.videoHeight || H;
      const fit = Math.max(W / nw, H / nh), freeX = nw * fit * z / 100 - W, freeY = nh * fit * z / 100 - H;
      const clamp = (v) => Math.max(0, Math.min(100, v));
      if (freeX > 0.5) x = clamp(x - e.movementX / freeX * 100);
      if (freeY > 0.5) y = clamp(y - e.movementY / freeY * 100);
      draw();
    });
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]'); if (!b) return;
      if (b.dataset.do === 'ok') return save([Math.round(x), Math.round(y), Math.round(z)]);
      save(was);
      if (b.dataset.do === 'other') pickBackground();
    });
    document.body.appendChild(wrap); draw();
  }
  // a new picture starts centered, then the window opens
  function placeNew() { BG_PLACE.forEach(([k, , , , d]) => store.set(k, d)); placeBg(); placeDialog(); }
  function setBackgroundFile(f) {
    const kindOf = (n) => (/\.(mp4|webm|m4v|ogv)$/i.test(n) ? 'video' : 'image');
    try {
        const fs = nreq('fs'), path = nreq('path');
        if (fs.statSync(f).size > 200 * 1024 * 1024) return status('That file is too big for a background (200 MB max)', 'err');
        const dir = path.join(path.dirname(SFILE), 'bg'); fs.mkdirSync(dir, { recursive: true });
        fs.readdirSync(dir).forEach((x) => { try { fs.unlinkSync(path.join(dir, x)); } catch { /* in use */ } });
        const name = 'background' + path.extname(f).toLowerCase(); fs.copyFileSync(f, path.join(dir, name));
        bgMem = null; store.set('cvBg', { name, kind: kindOf(f), v: Date.now() }); applyBg(); placeNew(); status('Background set', 'done');
      } catch { status('Could not use that file', 'err'); }
  }
  function pickBackground() {
    const kindOf = (n) => (/\.(mp4|webm|m4v|ogv)$/i.test(n) ? 'video' : 'image');
    if (NODE && SFILE && window.cep && window.cep.fs && window.cep.fs.showOpenDialog) {
      const r = window.cep.fs.showOpenDialog(false, false, 'Graph background: an image, a GIF or a video', '', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'mp4', 'webm', 'm4v', 'ogv']);
      let f = ((r && r.data) || [])[0]; if (!f) return;
      if (/^file:/i.test(f)) f = decodeURIComponent(f.replace(/^file:\/\/(localhost)?/i, ''));
      if (!IS_MAC) f = f.replace(/^\/([A-Za-z]:)/, '$1');
      setBackgroundFile(f);
      return;
    }
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*,video/*,.gif';
    inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; if (!f) return; bgMem = { url: URL.createObjectURL(f), kind: /^video\//.test(f.type) ? 'video' : 'image' }; applyBg(); placeNew(); status('Background set (until the panel is closed)', 'done'); });
    inp.click();
  }
  // everything back to how it is on a fresh install
  function resetAll() {
    try { if (SFILE) { const c = store.get('cvBg', null); if (c) { const path = nreq('path'), fs = nreq('fs'); try { fs.unlinkSync(path.join(path.dirname(SFILE), 'bg', c.name)); } catch { /* gone */ } } } } catch { /* no bg */ }
    if (SFILE) { sCache = {}; sWrite(); }
    try { Object.keys(localStorage).filter((k) => k.indexOf('uitoolkit-tk2-') === 0).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
    location.reload();
  }
  // ── color picker of the panel: a square, a hue bar, a hex field, swatches and a cp_pipette
  const cp_hex2rgb = (h) => { h = String(h).replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const cp_rgb2hex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  function cp_rgb2hsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx]; }
  function cp_hsv2rgb(h, s, v) { const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c; let r = 0, g = 0, b = 0; if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; } return [(r + m) * 255, (g + m) * 255, (b + m) * 255]; }
  const cp_SWATCHES = ['#00FF66', '#A8FF00', '#5B2DFF', '#FF003C', '#FFFFFF', '#05050A', '#22D3EE', '#FACC15', '#FF7A1A', '#EC4899', '#94A3B8', '#3B00D6'];
  const PIPETTE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>';
  // Pipette: the browser's own one when there is one; on Windows otherwise a small helper reads the pixel under the
  // mouse anywhere on the screen. Point at a color and press Ctrl (Esc cancels).
  function cp_pipette(live, done) {
    if (window.EyeDropper) { new window.EyeDropper().open().then((r) => done(r.sRGBHex)).catch(() => done(null)); return; }
    if (!NODE || IS_MAC) { status('The pipette is not available here', 'err'); return done(null); }
    const ps = [
      'Add-Type -TypeDefinition @"',
      'using System; using System.Runtime.InteropServices;',
      'public class P { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k); [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p); [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h); [DllImport("gdi32.dll")] public static extern uint GetPixel(IntPtr dc, int x, int y); [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; } }',
      '"@',
      '[void][P]::SetProcessDPIAware(); $dc = [P]::GetDC([IntPtr]::Zero); $n = 0',
      'while ($n -lt 600) { $n++; $p = New-Object P+POINT; [void][P]::GetCursorPos([ref]$p); $c = [P]::GetPixel($dc, $p.X, $p.Y); $h = ""',
      'if ($c -ne 4294967295) { $h = ("{0:X2}{1:X2}{2:X2}" -f ($c -band 255), (($c -shr 8) -band 255), (($c -shr 16) -band 255)) }',
      'if (([P]::GetAsyncKeyState(17) -band 32768) -ne 0) { Write-Output ("F:" + $h); break }',
      'if (([P]::GetAsyncKeyState(27) -band 32768) -ne 0) { Write-Output "X"; break }',
      'Write-Output ("L:" + $h); Start-Sleep -Milliseconds 50 }',
    ].join('\n');
    let proc, buf = '', end = false;
    const stop = (hex) => { if (end) return; end = true; try { proc.kill(); } catch { /* gone */ } done(hex); };
    try {
      proc = nreq('child_process').spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
    } catch { status('The pipette could not start', 'err'); return done(null); }
    status('Pipette: point at any color and press Ctrl · Esc to cancel');
    proc.stdout.on('data', (d) => {
      buf += String(d); const lines = buf.split(/\r?\n/); buf = lines.pop();
      lines.forEach((l) => {
        if (end) return; l = l.trim();
        if (l.startsWith('L:') && /^L:[0-9A-F]{6}$/.test(l)) live(`#${l.slice(2)}`);
        else if (l.startsWith('F:')) stop(/^F:[0-9A-F]{6}$/.test(l) ? `#${l.slice(2)}` : null);
        else if (l === 'X') stop(null);
      });
    });
    proc.on('error', () => stop(null)); proc.on('close', () => stop(null));
  }
  function bindColorRows(root) {
    $$('.clr', root).forEach((row) => {
      const k = row.dataset.k, cssv = row.dataset.v, head = $('.clr-head', row), box = $('.clr-pick', row), sw = $('.clr-sw', row), hexEl = $('.clr-hex', row);
      const sv = $('.clr-sv', box), hueEl = $('.clr-hue', box), svT = $('.clr-svt', box), hueT = $('.clr-huet', box), inp = $('.clr-in', box);
      let hex = row.dataset.val, hsv = cp_rgb2hsv(...cp_hex2rgb(hex));
      const paint = (commit, live) => {
        sv.style.backgroundColor = `hsl(${hsv[0]}, 100%, 50%)`; svT.style.left = `${hsv[1] * 100}%`; svT.style.top = `${(1 - hsv[2]) * 100}%`; hueT.style.left = `${(hsv[0] / 360) * 100}%`;
        sw.style.background = hex; hexEl.textContent = hex.toUpperCase(); if (document.activeElement !== inp) inp.value = hex.toUpperCase();
        if (live) document.documentElement.style.setProperty(cssv, hex);
        if (commit) { const all = store.get('cvColors', {}); all[k] = hex; store.set('cvColors', all); applyColors(); }
      };
      const setHex = (h, commit) => { hex = h.toLowerCase(); hsv = cp_rgb2hsv(...cp_hex2rgb(hex)); paint(commit, true); };
      const drag = (el, fn) => el.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return; e.preventDefault();
        const mv = (ev) => { const b = el.getBoundingClientRect(); fn(Math.max(0, Math.min(1, (ev.clientX - b.left) / (b.width || 1))), Math.max(0, Math.min(1, (ev.clientY - b.top) / (b.height || 1)))); hex = cp_rgb2hex(...cp_hsv2rgb(...hsv)); paint(false, true); };
        mv(e);
        const up = () => { document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true); paint(true, true); };
        document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true);
      });
      drag(sv, (x, y) => { hsv[1] = x; hsv[2] = 1 - y; });
      drag(hueEl, (x) => { hsv[0] = x * 359.99; });
      head.addEventListener('click', () => { const open = box.hidden; $$('.clr-pick', root).forEach((b) => { b.hidden = true; b.parentNode.classList.remove('open'); }); box.hidden = !open; row.classList.toggle('open', open); });
      inp.addEventListener('keydown', (e) => e.stopPropagation());
      inp.addEventListener('input', () => { const v = inp.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) setHex(v[0] === '#' ? v : `#${v}`, false); });
      inp.addEventListener('change', () => { const v = inp.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) setHex(v[0] === '#' ? v : `#${v}`, true); else paint(false); });
      $$('.clr-sws button', box).forEach((b) => b.addEventListener('click', () => setHex(b.dataset.c, true)));
      $('.clr-def', box).addEventListener('click', () => { const all = store.get('cvColors', {}); delete all[k]; store.set('cvColors', all); applyColors(); hex = colorVal(k).toLowerCase(); hsv = cp_rgb2hsv(...cp_hex2rgb(hex)); paint(false); });
      const eye = $('.clr-eye', box); if (!window.EyeDropper && (!NODE || IS_MAC)) eye.hidden = true;
      eye.addEventListener('click', () => cp_pipette((h) => setHex(h, false), (h) => { if (h) { setHex(h, true); status('Color picked', 'done'); } else { paint(true, true); } }));
      paint(false);
    });
  }
  // The whole panel can take its mood from the background picture: a soft blurred glow behind it and an accent color from it.
  let ambKey = '', ambInfo = null;
  function pickPalette(d) {
    const bk = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0, c: 0, cr: 0, cg: 0, cb: 0 })); let n = 0, R = 0, G = 0, B = 0;
    for (let i = 0; i + 3 < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2], [h, sa, va] = cp_rgb2hsv(r, g, b), w = sa * sa * va * (va > 0.25 ? 1 : 0.2), k = Math.min(11, Math.floor(h / 30));
      n++; R += r; G += g; B += b; if (va > 0.1) { bk[k].c++; bk[k].cr += r; bk[k].cg += g; bk[k].cb += b; } bk[k].w += w; bk[k].r += r * w; bk[k].g += g * w; bk[k].b += b * w;
    }
    if (!n) return null;
    let best = bk[0]; bk.forEach((x) => { if (x.w > best.w) best = x; });
    const colorful = best.w > 0.02, base = colorful ? [best.r / best.w, best.g / best.w, best.b / best.w] : [R / n, G / n, B / n], [h, sa, va] = cp_rgb2hsv(...base);
    const accent = colorful ? cp_rgb2hex(...cp_hsv2rgb(h, Math.min(1, Math.max(sa, 0.55)), Math.min(1, Math.max(va, 0.88)))) : cp_rgb2hex(...cp_hsv2rgb(0, 0, Math.max(va, 0.9)));
    let big = bk[0]; bk.forEach((x) => { if (x.c > big.c) big = x; });
    const [dh, ds] = big.c ? cp_rgb2hsv(big.cr / big.c, big.cg / big.c, big.cb / big.c) : [0, 0], [, , av] = cp_rgb2hsv(R / n, G / n, B / n);
    const dark = cp_rgb2hex(...cp_hsv2rgb(dh, Math.min(1, ds * 0.85), Math.min(0.2, av * 0.3 + 0.06)));
    return { accent, dark };
  }
  function applyAmbient() {
    const has = !!(cvState.amb !== false && ambInfo), root = document.documentElement, amb = document.getElementById('ambient');
    document.body.classList.toggle('ambient', has);
    if (amb && amb.firstElementChild) { amb.firstElementChild.style.backgroundImage = has ? `url(${ambInfo.url})` : ''; amb.classList.toggle('baked', !!(has && ambInfo.baked)); }
    if (has) root.style.setProperty('--amb-dark', ambInfo.dark); else root.style.removeProperty('--amb-dark');
    applyColors();
  }
  function loadAmbient() {
    const c = bgMem || store.get('cvBg', null), key = c ? (c.url || `${c.name}:${c.v}`) : '';
    if (key === ambKey) return; ambKey = key; ambInfo = null;
    if (!c) return applyAmbient();
    const done = (el) => {
      try {
        const cv = document.createElement('canvas'); cv.width = 48; cv.height = 32; const g = cv.getContext && cv.getContext('2d');
        if (g) {
          g.drawImage(el, 0, 0, 48, 32); const pal = pickPalette(g.getImageData(0, 0, 48, 32).data);
          if (pal) {
            const c2 = document.createElement('canvas'); c2.width = 96; c2.height = 64; const g2 = c2.getContext('2d'); let baked = false;
            try { if ('filter' in g2) { g2.filter = 'blur(3px) saturate(1.5) brightness(0.6)'; baked = true; } } catch { /* no canvas filters: the CSS filter is used */ }
            g2.drawImage(el, -8, -6, 112, 76); // a little bigger than the canvas, so the blur has no dark edge
            ambInfo = { ...pal, baked, url: c2.toDataURL('image/jpeg', 0.8) };
          }
        }
      } catch { /* a picture the panel is not allowed to read: no glow, nothing else changes */ }
      if (ambKey === key) applyAmbient();
    };
    if (c.kind === 'video') { const vd = document.querySelector('#ceBg video'); if (!vd) return; if (vd.readyState >= 2) done(vd); else vd.addEventListener('loadeddata', () => done(vd), { once: true }); return; }
    let url = c.url;
    try {
      if (!url && NODE && SFILE) {
        const path = nreq('path'), fs = nreq('fs'), f = path.join(path.dirname(SFILE), 'bg', c.name), ext = path.extname(f).slice(1).toLowerCase();
        if (fs.statSync(f).size < 40e6) url = URL.createObjectURL(new Blob([fs.readFileSync(f)], { type: `image/${ext === 'jpg' ? 'jpeg' : ext}` }));
      }
    } catch { /* unreadable */ }
    if (!url) return;
    const img = new Image(); img.onload = () => done(img); img.src = url;
  }
  // Colors: of the curve, the handles, the grid, the graph background and the accent of the panel
  const COLOR_ROWS = [['curve', 'Curve', '--cv-curve'], ['handle', 'Handles', '--cv-handle'], ['grid', 'Grid lines', '--cv-grid'], ['panel', 'Graph background', '--cv-panel'], ['accent', 'Accent (buttons, highlights)', '--on']];
  const COLOR_DEF = { curve: '#00ff66', handle: '#00ff66', grid: '#1a1a2a', panel: '#08080f', accent: '#00ff66' };
  const ACCENTS = [['Neon green', '#00FF66'], ['Acid green', '#A8FF00'], ['Ultramarine', '#5B2DFF'], ['Cyber red', '#FF003C'], ['White', '#FFFFFF']];
  const lumOf = (h) => { const [r, g, b] = cp_hex2rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  function colorVal(k) {
    const cc = store.get('cvColors', {}), fromBg = cvState.amb !== false && ambInfo;
    if (cc[k]) return cc[k];
    const acc = cc.accent || (fromBg ? ambInfo.accent : COLOR_DEF.accent);
    if (k === 'curve' || k === 'handle' || k === 'accent') return acc;
    if (k === 'panel') return fromBg ? ambInfo.dark : COLOR_DEF.panel;
    return COLOR_DEF[k];
  }
  function applyColors() {
    const c = store.get('cvColors', {}), root = document.documentElement;
    const fromBg = cvState.amb !== false && ambInfo;
    COLOR_ROWS.forEach(([k, , v]) => { if (c[k]) root.style.setProperty(v, c[k]); else root.style.removeProperty(v); });
    if (fromBg && !c.accent) root.style.setProperty('--on', ambInfo.accent);
    const accNow = c.accent || (fromBg ? ambInfo.accent : COLOR_DEF.accent); root.style.setProperty('--on-ink', lumOf(accNow) > 0.32 ? '#05050A' : '#FFFFFF');
    if (fromBg && !c.panel) root.style.setProperty('--cv-panel', ambInfo.dark);
    shareAmbient();
  }
  // The second panel (Tools) takes the same glow and accent from the picture: they meet in one small file next to settings.json.
  function shareAmbient() {
    try {
      if (!SFILE) return;
      const px = nreq('path'), fx = nreq('fs'), c = store.get('cvColors', {}), has = !!(cvState.amb !== false && ambInfo);
      const data = has ? { on: true, accent: c.accent || ambInfo.accent, dark: ambInfo.dark, url: ambInfo.url, baked: !!ambInfo.baked } : { on: false, accent: c.accent || '' };
      const txt = JSON.stringify(data);
      if (txt !== window.__ambLast) { window.__ambLast = txt; fx.writeFileSync(px.join(px.dirname(SFILE), 'ambient.json'), txt); }
    } catch { /* the second panel keeps its own colours */ }
  }
  // ───────────────────────── small CPU / RAM / disk readouts in the header (like the Task Manager, only tiny)
  const SM_ICON = {
    cpu: I('<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>'),
    ram: I('<rect x="2" y="7" width="20" height="10" rx="1.5"/><path d="M6 17v3M10 17v3M14 17v3M18 17v3M6 11v2M10 11v2M14 11v2"/>'),
    act: I('<path d="M3 12h4l3-8 4 16 3-8h4"/>'),
    disk: I('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>'),
  };
  function initSysmon() {
    const box = document.getElementById('sysmon'); if (!box || !NODE) return;
    let os; try { os = nreq('os'); } catch { return; }
    box.hidden = false;
    box.innerHTML = ['cpu', 'ram', 'disk'].map((k) => `<span class="sm" data-k="${k}"><i class="sm-i" style="--p:0">${SM_ICON[k]}<b>–</b></i></span>`).join('');
    const gb = (n) => (n / 1073741824).toFixed(n >= 1.07e11 ? 0 : 1);
    const set = (k, pc, tip) => {
      const el = box.querySelector(`.sm[data-k="${k}"]`); if (!el) return; pc = Math.max(0, Math.min(100, Math.round(pc)));
      el.querySelector('.sm-i').style.setProperty('--p', pc); el.querySelector('b').textContent = pc;
      el.classList.toggle('warn', pc >= 70 && pc < 90); el.classList.toggle('hot', pc >= 90); el.title = tip;
    };
    const dk = { act: null, sp: null, tip: '' };
    const setDisk = () => { // the number inside = how busy the disks are (like the Task Manager); the thin outer ring = space used
      const el = box.querySelector('.sm[data-k="disk"]'); if (!el) return;
      const act = dk.act, sp = dk.sp, i = el.querySelector('.sm-i');
      i.style.setProperty('--p', Math.round(act != null ? act : sp || 0)); i.style.setProperty('--q', Math.round(sp || 0));
      el.querySelector('b').textContent = act != null || sp != null ? Math.min(99, Math.round(act != null ? act : sp)) : '–';
      el.classList.toggle('warn', act != null && act >= 70 && act < 90); el.classList.toggle('hot', act != null && act >= 90);
      el.classList.toggle('sp-warn', sp != null && sp >= 85 && sp < 95); el.classList.toggle('sp-hot', sp != null && sp >= 95);
      el.title = `Disk · ${act != null ? `busy ${Math.round(act)}% (like the Task Manager)` : 'busy: not available here'} · ${dk.tip}`;
    };
    let prev = null;
    const tick = () => {
      if (document.hidden) return;
      try {
        const cpus = os.cpus(); let idle = 0, tot = 0; cpus.forEach((c) => { for (const t in c.times) tot += c.times[t]; idle += c.times.idle; });
        if (prev && tot > prev.tot) { const pc = 100 * (1 - (idle - prev.idle) / (tot - prev.tot)); set('cpu', pc, `Processor ${Math.round(pc)}% · ${cpus.length} threads`); }
        prev = { tot, idle };
        const total = os.totalmem(), used = total - os.freemem(); set('ram', (100 * used) / total, `Memory ${gb(used)} of ${gb(total)} GB in use`);
      } catch { /* a reading failed: the next one tries again */ }
    };
    const disk = () => {
      try {
        const fs = nreq('fs'), cp = nreq('child_process'), drive = IS_MAC ? '/' : `${(process.env.SystemDrive || 'C:')[0]}:`;
        const show = (total, free) => { if (total > 0) { dk.sp = (100 * (total - free)) / total; dk.tip = `space ${Math.round(dk.sp)}% used on ${drive} (${gb(free)} GB free of ${gb(total)} GB)`; setDisk(); } };
        if (typeof fs.statfs === 'function') { fs.statfs(IS_MAC ? '/' : `${drive}\\`, (e, st) => { if (!e && st) show(st.blocks * st.bsize, st.bavail * st.bsize); }); return; }
        if (IS_MAC) cp.execFile('df', ['-k', '/'], (e, out) => { const m = String(out || '').split('\n')[1]; if (!m) return; const c = m.trim().split(/\s+/); show(Number(c[1]) * 1024, Number(c[3]) * 1024); });
        else cp.execFile('powershell', ['-NoProfile', '-Command', `$d = Get-PSDrive -Name '${drive[0]}'; Write-Output ($d.Used.ToString() + ' ' + $d.Free.ToString())`], { windowsHide: true, timeout: 10000 }, (e, out) => { const m = String(out || '').trim().split(/\s+/).map(Number); if (m.length >= 2 && m[0] + m[1] > 0) show(m[0] + m[1], m[1]); });
      } catch { /* no disk reading */ }
    };
    // how busy the disks are (what the Task Manager calls "Disk"): one small helper keeps reading it. It uses the
    // English names of the performance class, so it works on every language of Windows, and it stops with the panel.
    const activity = () => {
      const ps = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        "try { (Get-Process -Id $PID).PriorityClass = 'BelowNormal' } catch {}",
        `while ($true) { if (-not (Get-Process -Id ${process.pid})) { break }`,
        "$d = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter \"Name='_Total'\"",
        'if ($d) { $v = 100 - [int]$d.PercentIdleTime; if ($v -lt 0) { $v = 0 }; if ($v -gt 100) { $v = 100 }; Write-Output $v }',
        'Start-Sleep -Milliseconds 3000 }',
      ].join('\n');
      let proc, got = false, buf = '';
      const hide = () => { if (!got) { dk.act = null; setDisk(); } };
      try { proc = nreq('child_process').spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true }); } catch { hide(); return; }
      proc.on('error', hide); proc.on('close', hide); setTimeout(hide, 9000);
      proc.stdout.on('data', (d) => { buf += String(d); const ls = buf.split(/\r?\n/); buf = ls.pop(); ls.forEach((l) => { const v = parseInt(l, 10); if (Number.isFinite(v)) { got = true; dk.act = v; setDisk(); } }); });
      const kill = () => { try { proc.kill(); } catch { /* gone */ } };
      window.addEventListener('beforeunload', kill); try { process.on('exit', kill); } catch { /* ignore */ }
    };
    tick(); setInterval(tick, 2000); disk(); setInterval(disk, 45000); if (!IS_MAC) activity();
  }
  // a file dropped anywhere is never opened by the panel itself; a Flow library dropped on Curves is imported
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    if (current !== 'curves') return;
    const f = [...((e.dataTransfer && e.dataTransfer.files) || [])].find((x) => /\.(flow|json)$/i.test(x.name));
    if (f) { const rd = new FileReader(); rd.onload = () => addFlow(rd.result); rd.readAsText(f); }
  });

  // Export: your curves as a Flow library (.flow = a JSON list of { _id, name, value: [x1, y1, x2, y2] }), the same file the Import button reads
  function exportFlow() {
    const list = store.get('curves', []); if (!list.length) return status('There are no curves to export', 'err');
    const uid = () => (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
    const data = JSON.stringify(list.map((c) => ({ _id: uid(), name: String(c.name), value: c.b.map((v) => Math.round(v * 10000) / 10000) })));
    if (NODE && window.cep && window.cep.fs && window.cep.fs.showSaveDialogEx) {
      const r = window.cep.fs.showSaveDialogEx('Export my curves', '', ['flow'], 'uitoolkit-curves.flow', 'Flow library (*.flow)');
      let f = r && r.data; if (!f) return;
      if (/^file:/i.test(f)) f = decodeURIComponent(f.replace(/^file:\/\/(localhost)?/i, ''));
      if (!IS_MAC) f = f.replace(/^\/([A-Za-z]:)/, '$1');
      if (!/\.flow$/i.test(f)) f += '.flow';
      try { nreq('fs').writeFileSync(f, data, 'utf8'); status(`${plural(list.length, 'curve')} exported`, 'done'); } catch { status('Could not write that file', 'err'); }
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = 'uitoolkit-curves.flow';
    document.body.appendChild(a); a.click(); a.remove(); status(`${plural(list.length, 'curve')} exported`, 'done');
  }
  // the tile of the curve that is in the graph now is marked (it stops being marked when you change it)
  function markCur(e) {
    const cur = e || ed;
    $$('.cv[data-b]').forEach((t) => t.classList.toggle('cur', !!cur && cur.name !== 'Custom' && cur.name !== 'From keyframes' && t.dataset.n === cur.name && t.dataset.b === cur.b.map(Number).join(',')));
  }
  // Right-click on one of your curves: favorite, rename, delete
  let ctxEl = null;
  function closeCtx() { if (ctxEl) { ctxEl.remove(); ctxEl = null; } }
  function openCtx(e, t) {
    closeCtx();
    const list = store.get('curves', []), c = list[Number(t.dataset.i)]; if (!c) return;
    const m = document.createElement('div'); m.className = 'ctx'; m.id = 'ctx';
    const items = [
      ['fav', `${ICON.star}<span>${c.fav ? 'Remove from favorites' : 'Add to favorites'}</span>`, c.fav ? 'on' : ''],
      ['ren', `${ICON.rename}<span>Rename</span>`, ''],
      ['del', `${ICON.trash}<span>Delete</span>`, 'danger'],
    ];
    m.innerHTML = items.map(([k, h, cls]) => `<button data-k="${k}" class="${cls}">${h}</button>`).join('');
    document.body.appendChild(m); ctxEl = m;
    const w = m.offsetWidth || 170, h = m.offsetHeight || 100;
    m.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX))}px`; m.style.top = `${Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY))}px`;
    m.addEventListener('mousedown', (ev) => ev.stopPropagation());
    m.addEventListener('contextmenu', (ev) => ev.preventDefault());
    $$('button', m).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.k; closeCtx();
      if (k === 'fav') { const l2 = store.get('curves', []), c2 = l2[Number(t.dataset.i)]; if (!c2) return; if (c2.fav) delete c2.fav; else c2.fav = true; store.set('curves', l2); status(c2.fav ? `“${c2.name}” is in your favorites` : `“${c2.name}” left the favorites`); render(); }
      else if (k === 'ren') t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      else if (k === 'del') { const x = t.querySelector('[data-del]'); if (x) x.click(); }
    }));
  }
  document.addEventListener('mousedown', (e) => { if (ctxEl && ctxEl.contains(e.target)) return; closeCtx(); }, true); // a press ON the menu must not close it before the click
  window.addEventListener('blur', closeCtx); window.addEventListener('resize', closeCtx);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCtx(); });
  document.addEventListener('wheel', () => closeCtx(), true);

  const Curves = {
    render(v) {
      applyColors();
      // once: the built-in curves join your own list, so every graph can be renamed, moved and deleted
      if (!store.get('uiMig1', false)) {
        const hid = store.get('hiddenPresets', []), cur = store.get('curves', []);
        PRESETS.forEach(([n, b]) => { if (!hid.includes(n) && !cur.some((c) => c.name === n && String(c.b) === String(b))) cur.push({ name: n, b: b.slice() }); });
        store.set('curves', cur); store.set('uiMig1', true);
      }
      const mine = store.get('curves', []);
      const tile = (n, b, i, P, fav) => `<button class="t cv${fav ? ' is-fav' : ''}" data-b="${b.join(',')}" data-n="${esc(n)}" ${i != null ? `data-i="${i}"` : ''} title="${esc(n)} · Click to load it in the graph and apply it${i != null ? '. Right-click: favorite, rename, delete' : ''}">${i != null ? `<i class="mine-tag"></i><i class="fv${fav ? ' on' : ''}">${ICON.star}</i>` : ''}${curveSVG(b, P)}<span>${esc(n)}</span><i class="x" ${i != null ? `data-del="${i}"` : `data-hide="${esc(n)}"`} title="Delete">${ICON.x}</i></button>`;
      const BTN = {
        ceApply: `<button class="b main grow needs-comp" id="ceApply" data-sort title="Apply · On the selected keyframes (two or more). Drag to move this button">${ICON.curves}<span class="lbl">Apply</span></button>`,
        ceRead: `<button class="b needs-comp" id="ceRead" data-sort title="Read keys · Loads the curve of the selected keyframes in the graph. Drag to move this button">${ICON.eye}</button>`,
        ceInv: `<button class="b" id="ceInv" data-sort title="Invert · Turns the whole curve 180° (up/down and left/right). Press again to go back. Drag to move this button">${ICON.swap}</button>`,
        ceSave: `<button class="b" id="ceSave" data-sort title="Save · Add this curve to your library, with a name. Drag to move this button">${ICON.plus}</button>`,
        ceImport: `<button class="b" id="ceImport" data-sort title="Import · Load graphs from a Flow library file (.flow). Drag to move this button">${ICON.download}</button>`,
      };
      const DEF = ['ceApply', 'ceRead', 'ceInv', 'ceSave', 'ceImport']; let ord = store.get('ceBtnOrder', null);
      if (Array.isArray(ord) && ord.length === 4 && !ord.includes('ceApply')) ord = ['ceApply', ...ord];
      if (!Array.isArray(ord) || ord.length !== DEF.length || DEF.some((k) => !ord.includes(k))) ord = DEF;
      const rowBtns = ord.map((k) => BTN[k]).join('');
      v.innerHTML = `<div class="ce">
          <div class="ce-head"><span class="ce-name" id="ceName"></span><span class="ce-vals" id="ceVals" title="Values · Click to type them (cubic-bezier)"></span></div>
          <div class="ce-wrap"><div class="ce-bg" id="ceBg"></div><svg id="ceG" class="ce-g" title="Graph · Drag a handle to shape the ease (Shift: snap to the grid). "></svg>
          <div class="ce-tip" id="ceTip" hidden></div><div class="ce-grip" id="ceGrip" title="Drag to make the graph bigger or smaller (double-click: back to normal)"><i></i></div><div class="ce-pts"><button id="ceAdd" title="Add a point · The curve keeps its shape: drag the new point to bend it (up to 16). Or double-click the curve">${ICON.plus}</button><button id="ceDel" title="Remove the selected point · Or select it and press Delete, or double-click it"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 12h12"/></svg></button><span id="cePts" hidden></span></div></div>
        </div>
        ${keysHTML()}<div class="row" id="ceRow">${rowBtns}</div>
        <div class="grid"${store.get('cvCols', 0) ? ` style="grid-template-columns:repeat(${store.get('cvCols', 0)}, minmax(0, 1fr))"` : ''}>${(() => { const ord = mine.map((_, i) => i).sort((a, b) => (mine[b].fav ? 1 : 0) - (mine[a].fav ? 1 : 0) || a - b), nf = mine.filter((c) => c.fav).length; return ord.map((i, n) => tile(mine[i].name, mine[i].b, i, mine[i].P, mine[i].fav) + (nf && nf < mine.length && n === nf - 1 ? '<div class="lib-sep"></div>' : '')).join(''); })()}</div>`;
      applyBg(); bindEditor(); markCur(); if (!userView) edRange = null;
      { // the graph's own height, dragged with the grip below it (the presets below don't change)
        const g = $('#ceG', v), grip = $('#ceGrip', v), hh = store.get('ceH', 0); if (hh) g.style.height = `${hh}px`;
        grip.addEventListener('pointerdown', (e) => {
          e.preventDefault(); const y0 = e.clientY, h0 = g.getBoundingClientRect().height; grip.classList.add('on');
          const mv = (ev) => { const h = Math.round(Math.max(80, Math.min(900, h0 + ev.clientY - y0))); g.style.height = `${h}px`; drawEditor(); };
          const up = () => { document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', up, true); grip.classList.remove('on'); store.set('ceH', Math.round(g.getBoundingClientRect().height)); };
          document.addEventListener('pointermove', mv, true); document.addEventListener('pointerup', up, true);
        });
        grip.addEventListener('dblclick', () => { g.style.height = ''; store.set('ceH', 0); drawEditor(); });
      }
      requestAnimationFrame(drawEditor);
      { const dt = $('#ceDot'); if (dt) dt.style.display = ''; }
      if (!edRaf) { edT0 = performance.now(); edRaf = requestAnimationFrame(animateDot); }
      $('#ceApply', v).addEventListener('click', (e) => { finishTween(); applyCurve(ed.name || 'Custom', ed.b, e.currentTarget); });
      $('#ceRead', v).addEventListener('click', (e) => readCurve(e.currentTarget));
      $('#ceImport', v).addEventListener('click', importFlow);
      if (keyRead) showKeys();
      requestAnimationFrame(fitReadBtn);
      $('#ceSave', v).addEventListener('click', saveCurve);
      makeSortable($('#ceRow', v), '[data-sort]', (els) => store.set('ceBtnOrder', els.map((el) => el.id)));
      $('.grid', v).addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); setCols(curCols() + (e.deltaY < 0 ? -1 : 1)); }, { passive: false });
      makeSortable($('.grid', v), '.cv[data-i]', (els) => { const list = store.get('curves', []); store.set('curves', els.map((el) => list[Number(el.dataset.i)]).filter(Boolean)); render(); });
      $$('.cv[data-b]', v).forEach((t) => {
        t.addEventListener('click', (e) => {
          if (e.target.closest('[data-del],[data-hide]')) return;
          edGrow = false; const next = { b: t.dataset.b.split(',').map(Number), name: t.dataset.n }; { const c = t.dataset.i != null && store.get('curves', [])[Number(t.dataset.i)]; if (c && c.P && c.P.length > 2) next.P = JSON.parse(JSON.stringify(c.P)); } userView = false; edRange = null;
          const send = () => { if (ctx.comp) applyCurve(t.dataset.n, next.b, t); };
          setEdAnimated(next); send(); // the curve goes to After Effects at once, the glide plays meanwhile
        });
        if (t.dataset.i != null) t.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); openCtx(e, t); });
        if (t.dataset.i != null) t.addEventListener('dblclick', (e) => {
          if (e.target.closest && e.target.closest('.fv, .x')) return;
          const span = $('span', t); const inp = document.createElement('input'); inp.className = 'in'; inp.value = t.dataset.n; inp.style.height = '18px'; inp.style.fontSize = '10px';
          span.replaceWith(inp); inp.focus(); inp.select();
          const done = () => { const list = store.get('curves', []); list[Number(t.dataset.i)].name = inp.value.trim() || t.dataset.n; store.set('curves', list); render(); };
          inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(); if (e.key === 'Escape') render(); });
          inp.addEventListener('blur', done);
        });
      });
      $$('[data-del]', v).forEach((x) => x.addEventListener('click', (e) => { e.stopPropagation(); const list = store.get('curves', []); const [g] = list.splice(Number(x.dataset.del), 1); store.set('curves', list); status(`“${g.name}” deleted`); render(); }));
      $$('[data-hide]', v).forEach((x) => x.addEventListener('click', (e) => { e.stopPropagation(); const h = store.get('hiddenPresets', []); h.push(x.dataset.hide); store.set('hiddenPresets', h); status(`“${x.dataset.hide}” removed · bring it back in the options`); render(); }));
    },
    options(btn) {
      openPop(btn, `<div class="ph cap">Graph</div>${opt('ball', 'Speed ball', cvState.ball !== false, 'A dot runs along the curve and shows how fast it goes')}
        ${opt('live', 'Apply while editing', cvState.live, 'Each time you release a handle')}
        <div class="ph" style="color:var(--dim);font-size:10px;padding-top:0">Drag a handle (Shift: snaps to the grid lines). Click the numbers to type them. Double-click the curve to add a point.</div>
        <div class="ph" style="color:var(--dim);font-size:10px;padding-top:0">Ctrl (Cmd) while dragging: fine adjust.</div>
        <hr><div class="ph cap">Graph background</div>
        ${opt('amb', 'Panel follows the background', cvState.amb !== false, 'A soft glow and the accent color come from the picture')}
        <div class="opt" id="oBg"><span class="k">Choose an image, GIF or video<small>It plays behind the main graph</small></span></div>
        <div class="opt-range"><span class="k">Darken</span><input type="range" id="oBgDim" min="0" max="90" step="5" value="${store.get('cvBgDim', 55)}"><b id="oBgDimV">${store.get('cvBgDim', 55)}%</b></div>
        <div class="opt" id="oBgOff"><span class="k">Remove the background</span></div>
        <hr><div class="ph cap">Colors</div>
        <div class="theme-row">${ACCENTS.map(([n, hx]) => `<button class="theme-chip${colorVal('accent').toLowerCase() === hx.toLowerCase() ? ' on' : ''}" data-c="${hx}" title="${n}" style="--c:${hx}"></button>`).join('')}</div>
        ${COLOR_ROWS.map(([k, n, cssv]) => { const val = colorVal(k); return `<div class="clr" data-k="${k}" data-v="${cssv}" data-val="${val}"><div class="clr-head"><span class="k">${n}</span><b class="clr-hex">${val.toUpperCase()}</b><i class="clr-sw" style="background:${val}"></i></div><div class="clr-pick" hidden><div class="clr-sv"><i class="clr-svt"></i></div><div class="clr-hue"><i class="clr-huet"></i></div><div class="clr-line"><input class="in clr-in" spellcheck="false" maxlength="7"><button class="clr-eye" title="Pipette · Point at any color on the screen and press Ctrl (Esc: cancel)">${PIPETTE_ICON}</button><button class="clr-def" title="Back to the default color">↺</button></div><div class="clr-sws">${cp_SWATCHES.map((c) => `<button data-c="${c}" style="background:${c}"></button>`).join('')}</div></div></div>`; }).join('')}
        <div class="opt" id="oColReset"><span class="k">Reset the colors</span></div>
        <hr><div class="ph cap">Library</div>
        <div class="opt" id="oExport"><span class="k">Export my curves (.flow)<small>A file you can keep, move or import again</small></span></div>
        <div class="opt-range"><span class="k">Graphs per row</span><input type="range" id="oCols" min="2" max="12" step="1" value="${curCols()}" title="Double-click: back to automatic"><b id="oColsV">${curCols()}</b></div>
        <div class="opt" id="oReset"><span class="k">Reset the script<small>Default graphs, colors, background and layout</small></span></div>
        <div class="opt" id="oClearMine"><span class="k" style="color:var(--err)">Delete all my curves<small>${plural(store.get('curves', []).length, 'saved curve')}</small></span></div>`, (p) => {
        $('#oExport', p).addEventListener('click', () => { closePop(); exportFlow(); });
        bindOpts(p, cvState, () => { store.set('curvesOpt', cvState); applyAmbient(); const dt = document.getElementById('ceDot'); if (dt) { if (cvState.ball === false) dt.style.display = 'none'; else { dt.style.display = ''; if (!edRaf && !document.body.classList.contains('calm')) { edT0 = performance.now(); edRaf = requestAnimationFrame(animateDot); } } } });
        bindColorRows(p);
        $$('.theme-chip', p).forEach((ch) => ch.addEventListener('click', () => { const sw = $(`.clr[data-k="accent"] .clr-sws button[data-c="${ch.dataset.c}"]`, p); if (sw) sw.click(); $$('.theme-chip', p).forEach((x) => x.classList.toggle('on', x === ch)); }));
        $('#oColReset', p).addEventListener('click', () => { store.set('cvColors', {}); applyColors(); closePop(); status('Colors are back to default'); });
        $('#oBg', p).addEventListener('click', () => { closePop(); if (document.querySelector('#ceBg img, #ceBg video')) placeDialog(); else pickBackground(); });
        $('#oBgOff', p).addEventListener('click', () => { closePop(); clearBackground(); });
        const dm = $('#oBgDim', p); dm.addEventListener('input', () => { store.set('cvBgDim', Number(dm.value)); $('#oBgDimV', p).textContent = `${dm.value}%`; const bx = document.getElementById('ceBg'); if (bx) bx.style.setProperty('--bgdim', String(Number(dm.value) / 100)); });
        const sl = $('#oCols', p); sl.addEventListener('input', () => setCols(Number(sl.value)));
        sl.addEventListener('dblclick', () => { store.set('cvCols', 0); const g = document.querySelector('#view .grid'); if (g) g.style.gridTemplateColumns = ''; const c = curCols(); sl.value = c; $('#oColsV', p).textContent = c; });
        const rs = $('#oReset', p); let rsArm = 0;
        rs.addEventListener('click', () => { if (!rsArm) { rsArm = 1; rs.querySelector('.k').firstChild.textContent = 'Click again: everything goes back to the start'; setTimeout(() => { if (rs.isConnected) { rsArm = 0; rs.querySelector('.k').firstChild.textContent = 'Reset the script'; } }, 4000); return; } resetAll(); });
        const del = $('#oClearMine', p);
        del.addEventListener('click', () => {
          if (!del.dataset.sure) { del.dataset.sure = '1'; $('.k', del).firstChild.textContent = 'Click again to delete them all'; return; }
          store.set('curves', []); closePop(); status('Your curves were deleted'); render();
        });
      });
    },
  };

  // ═════════════ BEAT
  const bState = store.get('beat', { sens: 55, target: 'layer', numbers: false, workArea: false, replace: true });
  delete bState.mode;
  let beat = null; // { info, audio, res, times }
  async function decodeAudio(path) {
    let buf;
    if (CEP && typeof require === 'function') { const b = require('fs').readFileSync(path); buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
    else buf = await (await fetch(path)).arrayBuffer();
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    try { return await ac.decodeAudioData(buf); } finally { ac.close && ac.close(); }
  }
  // AIFF (what After Effects renders when it has no WAV template): read by hand, mixed to mono.
  function readAIFF(path) {
    const b = require('fs').readFileSync(path);
    if (b.toString('ascii', 0, 4) !== 'FORM') throw new Error('Not an AIFF file');
    const aifc = b.toString('ascii', 8, 12) === 'AIFC';
    let ch = 0, frames = 0, bits = 16, sr = 48000, little = false, data = -1, p = 12;
    while (p + 8 <= b.length) {
      const id = b.toString('ascii', p, p + 4), size = b.readUInt32BE(p + 4), c = p + 8;
      if (id === 'COMM') {
        ch = b.readUInt16BE(c); frames = b.readUInt32BE(c + 2); bits = b.readUInt16BE(c + 6);
        const e = b.readUInt16BE(c + 8) & 0x7fff, hi = b.readUInt32BE(c + 10), lo = b.readUInt32BE(c + 14);
        sr = Math.round((hi * 4294967296 + lo) * Math.pow(2, e - 16383 - 63));
        if (aifc) little = b.toString('ascii', c + 18, c + 22) === 'sowt';
      } else if (id === 'SSND') data = c + 8 + b.readUInt32BE(c);
      p = c + size + (size & 1);
    }
    if (data < 0 || !ch || !frames) throw new Error('Empty AIFF');
    const by = bits / 8, n = Math.min(frames, Math.floor((b.length - data) / (by * ch)));
    const out = new OfflineAudioContext(1, Math.max(1, n), sr).createBuffer(1, Math.max(1, n), sr), d = out.getChannelData(0);
    const rd = bits === 16 ? (o) => (little ? b.readInt16LE(o) : b.readInt16BE(o)) / 32768
      : bits === 24 ? (o) => (little ? b.readIntLE(o, 3) : b.readIntBE(o, 3)) / 8388608
        : (o) => (little ? b.readInt32LE(o) : b.readInt32BE(o)) / 2147483648;
    for (let i = 0, o = data; i < n; i++) { let v = 0; for (let k = 0; k < ch; k++, o += by) v += rd(o); d[i] = v / ch; }
    return out;
  }
  // Videos (and anything big) are never read whole: After Effects renders just the sound of the part we need.
  const VIDEO = /\.(mp4|m4v|mov|mkv|avi|mxf|mts|m2ts|webm|wmv|flv|r3d|braw|mpg|mpeg|3gp)$/i;
  function tooBig(path) { try { return require('fs').statSync(path).size > 150e6; } catch { return false; } }
  // Reads the sound of a layer for the source-time range [from, to]. Returns { audio, off, end }:
  // audio time 0 = source time "off". The last read is kept, so Beat and Captions share it.
  let lastAudio = null;
  async function loadAudio(info, say, range) {
    const L = lastAudio;
    if (L && L.id === info.sourceId && L.path === info.path && (!range || (range.from >= L.off - 0.01 && range.to <= L.end + 0.01))) return L;
    let audio = null, off = 0;
    const from = range ? Math.max(0, range.from - 0.5) : 0, to = range ? range.to + 0.5 : 0;
    if (info.comp) { // a precomp or the whole comp: its clips mixed here, in comp time
      const a0 = range ? from : 0, b0 = range ? to : info.compDuration;
      audio = await mixComp(info.segs, a0, b0, say); off = a0;
      lastAudio = { id: info.sourceId, path: info.path, audio, off, end: off + audio.duration };
      return lastAudio;
    }
    const direct = !NODE || (!VIDEO.test(info.path) && !tooBig(info.path));
    if (direct) { try { audio = await decodeAudio(info.path); } catch { /* handled below */ } }
    // the converter shipped with the panel: reads any video's sound in a second, nothing shows in After Effects
    if (!audio && NODE) { try { audio = await ffmpegRead(info.path, from, to); off = from; } catch { audio = null; } }
    if (!audio) { // last resort: After Effects renders the sound
      if (say) say('Extracting the sound…');
      const ex = await host('nt_extractAudio', info.index, from, to);
      if (ex.ok) { try { audio = /\.aiff?$/i.test(ex.path) ? readAIFF(ex.path) : await decodeAudio(ex.path); off = ex.from || 0; } catch { /* handled below */ } }
      if (!audio) throw new Error(ex.ok ? 'Can’t read this sound. Export it as WAV and use that layer' : (ERR[ex.error] || ex.error));
    }
    lastAudio = { id: info.sourceId, path: info.path, audio, off, end: off + audio.duration };
    return lastAudio;
  }
  // segs: [{ file, a, b (comp time), s (source time at a), r (source seconds per comp second), g (gain) }]
  async function mixComp(segs, a0, b0, say) {
    const SR = 44100, n = Math.max(1, Math.ceil((b0 - a0) * SR)), out = new Float32Array(n);
    let k = 0;
    for (const sg of segs) {
      const a = Math.max(a0, sg.a), b = Math.min(b0, sg.b); k++;
      if (b - a < 0.01) continue;
      if (say) say(`Reading the sound… ${k}/${segs.length}`);
      const s0 = Math.max(0, sg.s + (a - sg.a) * sg.r), s1 = s0 + (b - a) * sg.r;
      let buf = null, base = 0; // base: source time of the buffer's first sample
      if (NODE) { try { buf = await ffmpegRead(sg.file, s0, s1); base = s0; } catch { buf = null; } }
      if (!buf) { try { buf = await decodeAudio(sg.file); base = 0; } catch { continue; } }
      const sr = buf.sampleRate, chs = buf.numberOfChannels;
      const data = []; for (let c = 0; c < chs; c++) data.push(buf.getChannelData(c));
      const i0 = Math.floor((a - a0) * SR), i1 = Math.min(n, Math.ceil((b - a0) * SR));
      for (let i = i0; i < i1; i++) {
        const st = (s0 - base) + ((i / SR + a0) - a) * sg.r, x = st * sr, j = Math.floor(x), f = x - j;
        if (j < 0 || j + 1 >= buf.length) continue;
        let v = 0; for (let c = 0; c < chs; c++) v += data[c][j] * (1 - f) + data[c][j + 1] * f;
        out[i] += (v / chs) * sg.g;
      }
    }
    let pk = 0; for (let i = 0; i < n; i++) { const v = Math.abs(out[i]); if (v > pk) pk = v; }
    if (pk > 1) for (let i = 0; i < n; i++) out[i] /= pk;
    const ab = new OfflineAudioContext(1, n, SR).createBuffer(1, n, SR); ab.getChannelData(0).set(out);
    return ab;
  }
  // programs shipped in bin/ (transcription, audio converter): make sure they can run
  // tools downloaded by the panel itself live here, outside the extension folder, so reinstalling the panel keeps them
  function userBinDir() { const path = nreq('path'), os = nreq('os'); return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'uitoolkit', 'bin'); }
  function binPath(name) {
    const path = nreq('path'), fs = nreq('fs');
    let bin = path.join(extDir(), 'bin', IS_MAC ? 'mac' : 'win', IS_MAC ? name : name + '.exe');
    if (!IS_MAC) { const alt = path.join(userBinDir(), name + '.exe'); if (fs.existsSync(alt)) bin = alt; }
    if (!fs.existsSync(bin)) return null;
    if (IS_MAC) {
      try { fs.chmodSync(bin, 0o755); } catch { /* already fine */ }
      try { nreq('child_process').execFileSync('/usr/bin/xattr', ['-d', 'com.apple.quarantine', bin], { stdio: 'ignore' }); } catch { /* not quarantined */ }
    }
    return bin;
  }
  // sound of [from, to] (source seconds; to = 0 means the end) → mono 44.1 kHz WAV → AudioBuffer
  function ffmpegRead(file, from, to) {
    const bin = binPath('ffmpeg'); if (!bin) return Promise.reject(new Error('no converter'));
    const path = nreq('path'), os = nreq('os'), fs = nreq('fs');
    const out = path.join(os.tmpdir(), `uitoolkit_snd_${Date.now()}.wav`);
    const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-ss', String(from)];
    if (to > from) args.push('-t', String(to - from));
    args.push('-i', file, '-vn', '-sn', '-dn', '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', '-y', out);
    return new Promise((resolve, reject) => {
      nreq('child_process').execFile(bin, args, { windowsHide: true, maxBuffer: 1 << 20 }, async (err) => {
        try {
          if (err || !fs.existsSync(out) || fs.statSync(out).size < 100) throw err || new Error('no sound');
          const a = await decodeAudio(out); resolve(a);
        } catch (e) { reject(e); } finally { try { fs.unlinkSync(out); } catch { /* temp */ } }
      });
    });
  }
  const covers = (w) => !!beat && w.srcFrom >= beat.off - 0.01 && w.srcTo <= beat.end + 0.01;
  // Bass only: the song goes through a low-pass filter (kick + bass), then we keep the loudest peaks.
  async function envelope(audio) {
    const sr = audio.sampleRate, len = audio.length;
    const mono = new Float32Array(len);
    for (let c = 0; c < audio.numberOfChannels; c++) { const ch = audio.getChannelData(c); for (let i = 0; i < len; i++) mono[i] += ch[i] / audio.numberOfChannels; }
    const oc = new OfflineAudioContext(1, len, sr), s = oc.createBufferSource(), lp1 = oc.createBiquadFilter(), lp2 = oc.createBiquadFilter();
    s.buffer = audio; lp1.type = lp2.type = 'lowpass'; lp1.frequency.value = lp2.frequency.value = 150; lp1.Q.value = lp2.Q.value = 0.7;
    s.connect(lp1); lp1.connect(lp2); lp2.connect(oc.destination); s.start();
    const bass = (await oc.startRendering()).getChannelData(0);
    const hop = Math.round(sr / 200), win = hop * 4, n = Math.max(0, Math.floor((len - win) / hop)); // 5 ms steps
    const env = new Float32Array(n);
    for (let f = 0; f < n; f++) { let s2 = 0; const o = f * hop; for (let i = 0; i < win; i += 2) s2 += bass[o + i] * bass[o + i]; env[f] = Math.sqrt(s2 / (win / 2)); }
    return { env, fps: sr / hop, duration: len / sr, data: mono, sr };
  }
  // A beat = a local peak of the bass energy that rises clearly above what came just before,
  // and that is loud compared to the strongest peaks around it. Sensitivity lowers both bars.
  function pickBeats(e, sens) {
    const { env, fps } = e, n = env.length, k = sens / 100;
    const near = Math.round(fps * 0.07), back = Math.round(fps * 0.15), ctxW = Math.round(fps * 1.5);
    const minGap = 0.32 - k * 0.2, level = 0.9 - k * 0.6, rise = 0.5 - k * 0.38;
    // loudest value in a sliding 3 s window (for "loud compared to its neighbours")
    const loud = new Float32Array(n), dq = [];
    for (let f = 0, j = 0; f < n; f++) {
      while (j < n && j <= f + ctxW) { while (dq.length && env[dq[dq.length - 1]] <= env[j]) dq.pop(); dq.push(j); j++; }
      while (dq[0] < f - ctxW) dq.shift();
      loud[f] = env[dq[0]];
    }
    let gmax = 0; for (let f = 0; f < n; f++) if (env[f] > gmax) gmax = env[f];
    const cands = [];
    for (let f = 1; f < n - 1; f++) {
      const v = env[f]; if (v < gmax * 0.04 || v < env[f - 1] || v < env[f + 1]) continue;
      let top = true; for (let i = Math.max(0, f - near); i <= Math.min(n - 1, f + near); i++) if (env[i] > v) { top = false; break; }
      if (!top) continue;
      let lo = v; for (let i = Math.max(0, f - back); i < f; i++) if (env[i] < lo) lo = env[i];
      if (v < loud[f] * level || v - lo < v * rise) continue;
      // marker on the attack: where the energy climbs the fastest, just before the peak
      let at = f, best = -1; for (let i = Math.max(1, f - back); i <= f; i++) { const d = env[i] - env[i - 1]; if (d > best) { best = d; at = i; } }
      cands.push({ t: Math.max(0, (at + 2) / fps), v }); // +2 steps: the analysis window looks 20 ms ahead
    }
    // too close together: keep the strongest one
    const out = [];
    cands.forEach((c) => { const last = out[out.length - 1]; if (last && c.t - last.t < minGap) { if (c.v > last.v) out[out.length - 1] = c; } else out.push(c); });
    return out.map((c) => c.t);
  }
  function bpmOf(times) {
    const iv = times.slice(1).map((t, i) => t - times[i]).filter((d) => d > 0.2 && d < 2).sort((a, b) => a - b);
    let bpm = iv.length ? 60 / iv[Math.floor(iv.length / 2)] : 0;
    while (bpm && bpm < 70) bpm *= 2; while (bpm > 180) bpm /= 2;
    return Math.round(bpm);
  }
  // Only the part of the layer that is actually on the timeline (trimmed in/out), optionally only the work area.
  function windowOf(info) {
    const k = info.stretch / 100;
    let from = info.inPoint, to = info.outPoint;
    if (bState.workArea) { from = Math.max(from, info.workStart); to = Math.min(to, info.workEnd); }
    return { from, to, srcFrom: (from - info.startTime) / k, srcTo: (to - info.startTime) / k, k };
  }
  function computeTimes() {
    if (!beat) return;
    const w = windowOf(beat.info);
    beat.all = pickBeats(beat.env, bState.sens).map((t) => t + beat.off);
    beat.times = beat.all.filter((t) => t >= w.srcFrom && t <= w.srcTo).map((t) => beat.info.startTime + t * w.k);
    beat.w = w; beat.bpm = bpmOf(beat.all);
  }
  // Only the part of the layer that is on the timeline is drawn (trimmed in/out, or the work area).
  function drawBeat() {
    const zone = $('#drop'); if (!zone || !beat) return;
    zone.classList.add('has');
    zone.title = 'Click the waveform to listen from there · ✕ to remove it and use another layer';
    zone.innerHTML = `<canvas></canvas><div class="meta"><span>${esc(beat.info.name)}</span><span><b>${beat.times.length}</b> beats${beat.bpm ? ` · <b>${beat.bpm}</b> BPM` : ''}</span></div><button class="play" id="bPlay" title="Listen · The visible part only">${player.src ? ICON.stop : ICON.playOn}</button><button class="clear" id="bClearAudio" title="Remove · Unload this audio to use another layer">${ICON.x}</button>`;
    const cv = $('canvas', zone), dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const { data, sr } = beat.env, a = beat.w.srcFrom, b = Math.max(a + 0.01, beat.w.srcTo);
    const X = (t) => ((t - a) / (b - a)) * W;
    const bars = Math.max(20, Math.floor(W / 2)), bw = W / bars, peaks = [];
    for (let i = 0; i < bars; i++) {
      const s0 = Math.max(0, Math.floor((a - beat.off + (i / bars) * (b - a)) * sr)), s1 = Math.min(data.length, Math.floor((a - beat.off + ((i + 1) / bars) * (b - a)) * sr));
      let mx = 0; for (let j = s0; j < s1; j += 16) { const v = Math.abs(data[j]); if (v > mx) mx = v; }
      peaks.push(mx);
    }
    const max = Math.max(1e-4, ...peaks);
    peaks.forEach((p, i) => { const h = Math.max(1, (p / max) * (H - 26)); g.fillStyle = '#4C4C54'; g.fillRect(i * bw, (H + 14 - h) / 2, Math.max(1, bw - 0.6), h); });
    g.fillStyle = 'rgba(255,255,255,.9)';
    beat.all.forEach((t) => { if (t >= a && t <= b) g.fillRect(X(t) - 0.5, 18, 1, H - 22); });
    cv.addEventListener('click', (e) => { e.stopPropagation(); const r = cv.getBoundingClientRect(); play(a + ((e.clientX - r.left) / r.width) * (b - a)); });
    $('#bPlay', zone).addEventListener('click', (e) => { e.stopPropagation(); if (player.src) stop(); else play(Math.max(a, player.at || 0)); });
    $('#bClearAudio', zone).addEventListener('click', (e) => { e.stopPropagation(); unloadBeat(); });
    const btn = $('#bAdd'); if (btn) { btn.disabled = false; $('.lbl', btn).textContent = `Add ${plural(beat.times.length, 'marker')}`; }
    $$('.needs-beat').forEach((x) => { x.disabled = false; });
  }
  function unloadBeat() {
    stop(); beat = null; autoBeat = { key: ctx.aud ? `${ctx.aud.i}:${ctx.aud.id}:${ctx.aud.a}:${ctx.aud.b}` : '', skip: true };
    status('Audio removed · Select another layer to load it'); if (shown('beat')) render();
  }

  // listen: click the waveform to hear the song from that point, with a moving playhead
  const player = { ac: null, src: null, at: 0, t0: 0, raf: 0 };
  function stop() {
    if (player.src) { try { player.src.onended = null; player.src.stop(); } catch { /* already stopped */ } player.src = null; }
    cancelAnimationFrame(player.raf); $('#drop .ph-line')?.remove();
    const pb = $('#bPlay'); if (pb) pb.innerHTML = ICON.playOn;
  }
  function play(from) {
    if (!beat || !beat.audio) return;
    stop();
    from = Math.max(beat.w.srcFrom, Math.min(from, beat.w.srcTo - 0.05));
    player.ac = player.ac || new (window.AudioContext || window.webkitAudioContext)();
    const src = player.ac.createBufferSource(); src.buffer = beat.audio; src.connect(player.ac.destination);
    src.start(0, Math.max(0, from - beat.off), Math.max(0.05, beat.w.srcTo - from)); src.onended = stop;
    player.src = src; player.at = from; player.t0 = player.ac.currentTime;
    const zone = $('#drop'); zone.insertAdjacentHTML('beforeend', '<i class="ph-line"></i>');
    const pb = $('#bPlay'); if (pb) pb.innerHTML = ICON.stop;
    const tick = () => {
      const line = $('#drop .ph-line'); if (!line || !player.src) return;
      const t = player.at + (player.ac.currentTime - player.t0);
      line.style.left = `${((t - beat.w.srcFrom) / Math.max(0.01, beat.w.srcTo - beat.w.srcFrom)) * 100}%`;
      player.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  async function analyze(quiet, whole) {
    const zone = $('#drop'); if (!zone) return;
    stop();
    const info = await host('nt_audioInfo', !!whole);
    if (!info.ok) { if (!quiet) { flash(zone, false); status(info.error === 'NO_AUDIO' ? ERR.NO_AUDIO_SEL : (ERR[info.error] || info.error), 'err'); } return; }
    zone.insertAdjacentHTML('beforeend', '<div class="busy"><span class="spin"></span><span id="busyMsg">Listening…</span></div>');
    let got = null;
    const w0 = windowOf(info);
    try { got = await loadAudio(info, (t) => { const m = $('#busyMsg'); if (m) m.textContent = t; }, { from: w0.srcFrom, to: w0.srcTo }); } catch (e) { $('.busy', zone)?.remove(); flash(zone, false); return status(e.message, 'err'); }
    beat = { info, audio: got.audio, off: got.off, end: got.end, env: await envelope(got.audio) };
    computeTimes(); drawBeat();
    remember('beat:find');
    autoBeat = { key: `${info.index}:${info.sourceId}:${info.inPoint}:${info.outPoint}`, skip: false };
    status(`${info.name}: ${plural(beat.times.length, 'beat')} on the timeline${info.timeRemap ? ' · time remap ignored' : ''}${info.comp && !info.index ? ' · markers go on the comp' : ''}`);
  }
  // Selecting a layer with sound loads it by itself (when the Beat tab is open and nothing is loaded,
  // or when the loaded layer was trimmed / moved).
  let autoBeat = { key: '', skip: false };
  function autoLoad() {
    if (!shown('beat') || !ctx.aud || $('#drop .busy')) return;
    const key = `${ctx.aud.i}:${ctx.aud.id}:${ctx.aud.a}:${ctx.aud.b}`;
    if (key === autoBeat.key) return;
    if (beat && (beat.info.index === ctx.aud.i || (PPRO && String(beat.info.index).split(':').slice(3).join(':') === String(ctx.aud.i))) && beat.info.sourceId === ctx.aud.id) {
      // same layer, new trim: just recompute the visible part
      beat.info.inPoint = ctx.aud.a; beat.info.outPoint = ctx.aud.b; autoBeat.key = key;
      if (covers(windowOf(beat.info))) { computeTimes(); drawBeat(); } else if (!player.src) analyze(true); // trimmed wider than the sound read so far
      return;
    }
    if (beat) return; // a sound is loaded: selecting clips to snap or cut doesn't replace it (✕ or ⟳ does)
    autoBeat = { key, skip: false }; analyze(true);
  }
  const doSnap = (mode, btn) => {
    if (!beat) return status(ERR.NO_BEATS, 'err');
    remember('beat:' + mode);
    return run(btn, host('nt_snapLayers', beat.times, mode, beat.info.index, bState.seqOrder || 'stack'), (r) => (mode === 'sequence' ? `${plural(r.count, 'layer')} sequenced, one per beat` : `${plural(r.count, 'layer')} snapped to the nearest beat`));
  };
  const doCut = (btn) => {
    if (!beat) return status(ERR.NO_BEATS, 'err');
    remember('beat:cut');
    return run(btn, host('nt_splitAt', beat.times, beat.info.index), (r) => `${plural(r.count, 'cut')} · ${plural(r.layers, 'clip')} split on the beats`);
  };
  const Beat = {
    render(v) {
      v.innerHTML = `<div class="drop needs-comp" id="drop" title="Drop an audio layer · Drag it from the timeline, or select it and click here">
          <div class="hint"><b>Select a layer with sound</b><small>${PPRO ? 'WAV, MP3, MP4, MOV' : 'or a precomp · WAV, MP3, MP4, MOV'}</small><button class="b sm" id="bWhole" title="Whole comp · The sound of every clip in this comp (and its precomps) mixed together. Markers go on the comp">${ICON.beat}<span>Use the whole comp</span></button></div></div>
        <div class="row"><span class="cap">Sens.</span><input type="range" class="grow" id="bSens" min="0" max="100" value="${bState.sens}" title="Sensitivity · Left: only the strong hits. Right: every beat"><span class="num" id="bSensV">${bState.sens}</span></div>
        <div class="row"><button class="b main grow needs-comp" id="bAdd" ${beat ? '' : 'disabled'} title="Add markers · On the layer or on the comp (see options)">${ICON.marker}<span class="lbl">Add markers</span></button><button class="b needs-comp" id="bRe" title="Read again · Uses the selected layer">${ICON.reload}</button><button class="b needs-comp" id="bClear" title="Remove the markers · Only those on the target (layer or comp)">${ICON.trash}</button></div>
        <div class="row"><span class="cap opt-cap">Layers</span><div class="seg"><button class="needs-comp needs-beat" id="bSnap" ${beat ? '' : 'disabled'} title="Snap to beats · Each selected layer starts on the nearest beat">${ICON.snap}<span>Snap</span></button><button class="needs-comp needs-beat" id="bSeq" ${beat ? '' : 'disabled'} title="Sequence on beats · Selected layers play one after another, one per beat">${ICON.seq}<span>Sequence</span></button><button class="needs-comp needs-beat" id="bCut" ${beat ? '' : 'disabled'} title="Cut on beats · Splits the selected clips at every beat, like the razor tool. Each piece becomes its own layer">${ICON.cut}<span>Cut</span></button></div></div>`;
      const zone = $('#drop', v);
      zone.addEventListener('click', () => { if (!beat) analyze(); });
      $('#bWhole', v).addEventListener('click', (e) => { e.stopPropagation(); analyze(false, true); });
      if (!beat) setTimeout(autoLoad, 0);
      ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('over'); }));
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); analyze(); });
      $('#bSens', v).addEventListener('input', (e) => { bState.sens = Number(e.target.value); $('#bSensV').textContent = bState.sens; store.set('beat', bState); if (beat) { computeTimes(); drawBeat(); } });
      $('#bAdd', v).addEventListener('click', async (e) => {
        if (!beat) return;
        const btn = e.currentTarget;
        remember('beat:add');
        if (bState.replace) await host('nt_clearMarkers', beat.info.index, bState.target, beat.info.name);
        run(btn, host('nt_beatMarkers', beat.info.index, beat.times, bState.target, bState.numbers, beat.info.name), (r) => `${plural(r.count, 'marker')} added on the ${bState.target === 'comp' ? 'composition' : 'layer'}`);
      });
      $('#bRe', v).addEventListener('click', analyze);
      $('#bClear', v).addEventListener('click', async (e) => {
        const idx = beat ? beat.info.index : ((await host('nt_audioInfo')).index || 1);
        run(e.currentTarget, host('nt_clearMarkers', idx, bState.target, beat ? beat.info.name : undefined), (r) => `${plural(r.count, 'marker')} removed`);
      });
      $('#bSnap', v).addEventListener('click', (e) => doSnap('snap', e.currentTarget));
      $('#bSeq', v).addEventListener('click', (e) => doSnap('sequence', e.currentTarget));
      $('#bCut', v).addEventListener('click', (e) => doCut(e.currentTarget));
      if (beat) requestAnimationFrame(drawBeat);
    },
    options(btn) {
      openPop(btn, `<div class="ph cap">Markers on</div>${opt('target=layer', 'The audio layer', bState.target === 'layer', '', true)}${opt('target=comp', 'The composition', bState.target === 'comp', '', true)}
        <hr>${opt('workArea', 'Work area only', bState.workArea, 'Otherwise the visible part of the layer')}${opt('replace', 'Replace previous markers', bState.replace)}${opt('numbers', 'Number the markers', bState.numbers)}
        <hr><div class="ph cap">Sequence on beats</div>${opt('seqOrder=stack', 'Top layer first', (bState.seqOrder || 'stack') === 'stack', '', true)}${opt('seqOrder=bottom', 'Bottom layer first', bState.seqOrder === 'bottom', '', true)}${opt('seqOrder=selection', 'Click order', bState.seqOrder === 'selection', '', true)}
        <div class="ph" style="color:var(--dim);font-size:10px">Beats are the peaks of the bass (kick and bass line). Fewer markers: slide Sens. to the left.</div>`, (p) => {
        bindOpts(p, bState, () => store.set('beat', bState), () => { if (!beat) return; if (covers(windowOf(beat.info))) { computeTimes(); drawBeat(); } else analyze(true); });
      });
    },
  };

  // ═════════════ CAPTIONS: speech → text layers (Whisper, runs on your computer), and split text
  const capState = store.get('captions', { lang: 'auto', mode: 'phrase', max: 4, model: 'base', pos: 'bottom', upper: false, punct: true, workArea: false, split: 'words', center: true, stair: 'up' });
  if (capState.offset === undefined) capState.offset = 0; // ms, + = later
  if (capState.snap === undefined) capState.snap = true; // move each caption onto the start of its first word's sound
  if (!capState.stair) capState.stair = 'up';
  const MODELS = { base: { file: 'ggml-base.bin', mb: 142, min: 140e6, name: 'Fast' }, small: { file: 'ggml-small.bin', mb: 466, min: 460e6, name: 'Precise' }, turbo: { file: 'ggml-large-v3-turbo-q5_0.bin', mb: 547, min: 570e6, name: 'Best' } };
  const MODEL_TIP = { base: 'Quick, good for clear voices', small: 'Slower, fewer missed words: accents, music, noise', turbo: 'The biggest AI (large-v3 turbo): the fewest mistakes, every language · the slowest' };
  if (!MODELS[capState.model]) capState.model = 'base';
  const LANGS = [['auto', 'Detect the language'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['de', 'Deutsch'], ['it', 'Italiano'], ['pt', 'Português'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['ro', 'Română'], ['cs', 'Čeština'], ['sk', 'Slovenčina'], ['hu', 'Magyar'], ['hr', 'Hrvatski'], ['sr', 'Српски'], ['bg', 'Български'], ['el', 'Ελληνικά'], ['uk', 'Українська'], ['sv', 'Svenska'], ['da', 'Dansk'], ['no', 'Norsk'], ['fi', 'Suomi'], ['tr', 'Türkçe'], ['ru', 'Русский'], ['ar', 'العربية'], ['am', 'አማርኛ'], ['vi', 'Tiếng Việt'], ['ja', '日本語'], ['ko', '한국어'], ['zh', '中文']];
  const NODE = CEP && typeof require === 'function';
  const nreq = (m) => require(m);
  // folder of the panel on disk (the transcription program ships inside it)
  function extDir() {
    try {
      let p = decodeURI(window.__adobe_cep__.getSystemPath('extension'));
      p = IS_MAC ? p.replace('file://', '') : p.replace('file:///', '');
      if (p) return p;
    } catch { /* fall back on the page address */ }
    let p = decodeURIComponent(location.pathname).replace(/\/[^/]*$/, '');
    if (!IS_MAC) p = p.replace(/^\//, '');
    return p;
  }
  const asciiOk = (x) => IS_MAC || !/[^\x00-\x7F]/.test(String(x));
  let safeBaseDir;
  function safeBase() {
    if (safeBaseDir !== undefined) return safeBaseDir;
    const path = nreq('path'), fs = nreq('fs');
    safeBaseDir = null;
    for (const b of [process.env.ProgramData, process.env.PUBLIC, (process.env.SystemDrive || 'C:') + '\\']) {
      if (!b) continue;
      const d = path.join(b, 'uitoolkit'); if (!asciiOk(d)) continue;
      try { fs.mkdirSync(d, { recursive: true }); const t = path.join(d, '.w' + Date.now()); fs.writeFileSync(t, ''); fs.unlinkSync(t); safeBaseDir = d; break; } catch { /* not writable */ }
    }
    return safeBaseDir;
  }
  function capTmpDir() {
    const os = nreq('os'), path = nreq('path'), fs = nreq('fs'), t = os.tmpdir();
    if (asciiOk(t)) return t;
    const b = safeBase(); if (!b) return t;
    const d = path.join(b, 'tmp'); try { fs.mkdirSync(d, { recursive: true }); return d; } catch { return t; }
  }
  function dataDir() {
    const dir0 = dataDir0();
    if (asciiOk(dir0)) return dir0;
    const b = safeBase(); if (!b) return dir0;
    const path = nreq('path'), fs = nreq('fs'), dir = path.join(b, 'whisper');
    try {
      fs.mkdirSync(dir, { recursive: true });
      Object.values(MODELS).forEach((M) => { const a = path.join(dir0, M.file), z = path.join(dir, M.file); try { if (fs.existsSync(a) && !fs.existsSync(z)) { try { fs.renameSync(a, z); } catch { fs.copyFileSync(a, z); } } } catch { /* downloaded again */ } });
      return dir;
    } catch { return dir0; }
  }
  function dataDir0() {
    const path = nreq('path'), os = nreq('os'), fs = nreq('fs');
    const base = IS_MAC ? path.join(os.homedir(), 'Library', 'Application Support') : (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'));
    const dir = path.join(base, 'uitoolkit', 'whisper');
    [path.join(base, 'uitoolkit'), dir].forEach((d) => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });
    return dir;
  }
  const modelPath = (k = capState.model) => nreq('path').join(dataDir(), MODELS[k].file);
  function modelReady(k = capState.model) {
    if (!NODE) return true;
    try { const st = nreq('fs').statSync(modelPath(k)); return st.size >= MODELS[k].min; } catch { return false; }
  }
  function download(url, dest, onProgress, job) {
    const fs = nreq('fs'), urlm = nreq('url');
    return new Promise((resolve, reject) => {
      const go = (u, hops) => {
        const req = httpsGet(u, { 'User-Agent': `uitoolkit/${VERSION}` }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume(); if (hops > 8) return reject(new Error('Too many redirects'));
            return go(urlm.resolve(u, res.headers.location), hops + 1);
          }
          // a busy server (500, 502, 503, 504, 429) often answers the next time: twice more, a few seconds apart
          if ((res.statusCode >= 500 || res.statusCode === 429) && (go.retry = (go.retry || 0) + 1) <= 2) { res.resume(); return setTimeout(() => go(u, hops), 2500 * go.retry); }
          if (res.statusCode !== 200) { res.resume(); return reject(new Error('Download failed (HTTP ' + res.statusCode + ')')); }
          const total = Number(res.headers['content-length']) || 0, tmp = dest + '.' + Date.now().toString(36) + '.part', out = fs.createWriteStream(tmp);
          let got = 0;
          job.abort = () => { req.abort(); out.destroy(); try { fs.unlinkSync(tmp); } catch { /* nothing */ } reject(new Error('CANCELLED')); };
          res.on('data', (c) => { got += c.length; if (onProgress) onProgress(got, total); });
          res.on('error', reject); out.on('error', reject);
          res.pipe(out);
          out.on('close', () => {
            if (total && got < total) return reject(new Error('The download was cut. Try again'));
            try { if (fs.existsSync(dest)) fs.unlinkSync(dest); fs.renameSync(tmp, dest); resolve(); } catch (e) { reject(e); }
          });
        });
        req.on('error', (e) => reject(new Error('No connection (' + e.message + ')')));
        req.setTimeout(45000, () => req.abort());
      };
      go(url, 0);
    });
  }
  // Second way to download: the computer's own download program (curl, built into Windows 10+ and macOS,
  // then PowerShell on Windows). A firewall or antivirus rule that blocks After Effects from the internet
  // (error EACCES) usually doesn't block them.
  function downloadSys(url, dest, onProgress, job, expect) {
    const fs = nreq('fs'), cp = nreq('child_process'), tmp = dest + '.' + Date.now().toString(36) + '.part';
    const ua = `uitoolkit/${VERSION}`;
    const tries = IS_MAC ? [['/usr/bin/curl', ['-L', '--fail', '-sS', '--retry', '2', '--connect-timeout', '20', '--speed-time', '60', '--speed-limit', '2000', '-A', ua, '-o', tmp, url]]]
      : [[(process.env.SystemRoot || 'C:\\Windows') + '\\System32\\curl.exe', ['-L', '--fail', '-sS', '--retry', '2', '--connect-timeout', '20', '--speed-time', '60', '--speed-limit', '2000', '--ssl-no-revoke', '-A', ua, '-o', tmp, url]],
        ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -UserAgent '${ua}' -Uri '${url.replace(/'/g, "''")}' -OutFile '${tmp.replace(/'/g, "''")}'`]]];
    const one = ([cmd, args]) => new Promise((resolve, reject) => {
      let p; try { p = cp.spawn(cmd, args, { windowsHide: true }); } catch (e) { return reject(e); }
      let err = '', done = false;
      // a download that doesn't move for 90 s (a network that lets the connection open but holds the file) stops,
      // so the next address is tried instead of waiting forever
      let lastG = -1, still = Date.now();
      const tick = setInterval(() => {
        let g = 0; try { g = fs.statSync(tmp).size; if (onProgress) onProgress(g, expect || 0); } catch { /* not started */ }
        if (g !== lastG) { lastG = g; still = Date.now(); } else if (Date.now() - still > 90000 && !done) { done = true; clearInterval(tick); try { p.kill(); } catch { /* gone */ } try { fs.unlinkSync(tmp); } catch { /* nothing */ } reject(new Error('The download didn’t move for 90 s')); }
      }, 400);
      job.abort = () => { done = true; clearInterval(tick); try { p.kill(); } catch { /* gone */ } try { fs.unlinkSync(tmp); } catch { /* nothing */ } reject(new Error('CANCELLED')); };
      p.stderr.on('data', (c) => { err = (err + c).slice(-600); });
      p.on('error', (e) => { clearInterval(tick); if (!done) reject(e); });
      p.on('close', (code) => {
        clearInterval(tick); if (done) return;
        if (code !== 0) { try { fs.unlinkSync(tmp); } catch { /* nothing */ } return reject(new Error(err.trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ') || 'code ' + code)); }
        try { if (fs.existsSync(dest)) fs.unlinkSync(dest); fs.renameSync(tmp, dest); resolve(); } catch (e) { reject(e); }
      });
    });
    return tries.reduce((chain, t) => chain.catch((e) => { if (e && e.message === 'CANCELLED') throw e; return one(t); }), Promise.reject(new Error('start')));
  }
  // Node first (with progress), then the system's download program
  async function downloadAny(url, dest, onProgress, job, expect) {
    try { return await download(url, dest, onProgress, job); } catch (e) {
      if (e.message === 'CANCELLED') throw e;
      try { return await downloadSys(url, dest, onProgress, job, expect); } catch (e2) { if (e2.message === 'CANCELLED') throw e2; throw e; }
    }
  }
  // The speech model comes from Hugging Face; some networks block it (schools, offices, some countries),
  // so a mirror on GitHub and hf-mirror.com are tried next. All fail: the folder opens with the link to get it by hand.
  const MODEL_URLS = (f) => [`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${f}`, `https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/${f}`];
  // a model downloaded by hand in the browser lands in Downloads: the panel takes it from there
  function modelFromDownloads(M) {
    const fs = nreq('fs'), path = nreq('path'), os = nreq('os');
    for (const d of [path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'Desktop')]) {
      const f = path.join(d, M.file);
      try { if (fs.statSync(f).size >= M.min) { fs.copyFileSync(f, modelPath()); return true; } } catch { /* not there */ }
    }
    return false;
  }
  async function getModel(job) {
    const M = MODELS[capState.model], urls = MODEL_URLS(M.file);
    if (modelFromDownloads(M) && modelReady()) return;
    let last = null;
    const prog = (g, t) => capBusy(`Downloading the speech model · ${Math.round(g / 1e6)} / ${t ? Math.round(t / 1e6) : M.mb} MB`, t ? (g / t) * 100 : (g / (M.mb * 1.048576e6)) * 100);
    // 1. After Effects' own connection, each address in turn
    for (let i = 0; i < urls.length; i++) {
      capBusy(`Downloading the speech model (${M.mb} MB, only once)${i ? ` · trying ${urls[i].split('/')[2]}` : ''}…`, 0);
      try { await download(urls[i], modelPath(), prog, job); if (modelReady()) return; } catch (e) { if (e.message === 'CANCELLED') throw e; last = e; }
    }
    // 2. the computer's download program (gets past firewall rules made for After Effects)
    for (let i = 0; i < urls.length; i++) {
      capBusy(`Downloading the speech model another way${i ? ` · ${urls[i].split('/')[2]}` : ''}…`, 0);
      try { await downloadSys(urls[i], modelPath(), prog, job, M.mb * 1.048576e6); if (modelReady()) return; } catch (e) { if (e.message === 'CANCELLED') throw e; }
    }
    openDir(dataDir());
    openURL();
    const blocked = last && /EACCES|EPERM/.test(last.message);
    const err = new Error(`Couldn’t download the speech model (${last ? last.message.replace(/^No connection \(|\)$/g, '') : 'no connection'})${blocked ? '. A firewall or antivirus is blocking After Effects from the internet' : ''}. Your browser is downloading ${M.file} now: when it’s done, click again (the panel finds it in Downloads)`);
    err.manual = true; throw err;
  }
  function openDir(dir) { try { nreq('child_process').spawn(IS_MAC ? 'open' : 'explorer', [dir], { detached: true, stdio: 'ignore' }).unref(); } catch { /* the message says where */ } }
  // Whisper's word times can be early or late by a few hundredths of a second: each caption's start is moved
  // onto the moment its sound really starts (the energy rising), within ±0.15 s.
  function onsetSnap(audio, base, t) {
    const sr = audio.sampleRate, d = audio.getChannelData(0), hop = Math.round(sr / 200), win = hop * 2;
    const rms = (sec) => { const i0 = Math.max(0, Math.floor(sec * sr)); let s2 = 0, n = 0; for (let i = i0; i < Math.min(d.length, i0 + win); i += 2) { s2 += d[i] * d[i]; n++; } return n ? Math.sqrt(s2 / n) : 0; };
    const at = base + t;
    let peak = 0; for (let x = at - 0.05; x < at + 0.3; x += 0.005) peak = Math.max(peak, rms(x));
    if (peak < 1e-3) return t;
    const thr = peak * 0.22;
    let best = null;
    for (let x = at - 0.15; x <= at + 0.15; x += 0.005) { if (rms(x) >= thr && rms(x - 0.01) < thr) { if (best === null || Math.abs(x - at) < Math.abs(best - at)) best = x; } }
    return best === null ? t : Math.max(0, best - base - 0.02);
  }
  // the chosen part of the sound → 16 kHz mono WAV, what Whisper expects
  async function toWav(audio, from, to) {
    const sr = 16000, len = Math.max(1, Math.ceil((to - from) * sr));
    const oc = new OfflineAudioContext(1, len, sr), s = oc.createBufferSource();
    s.buffer = audio; s.connect(oc.destination); s.start(0, from, to - from);
    const d = (await oc.startRendering()).getChannelData(0);
    const buf = new ArrayBuffer(44 + d.length * 2), v = new DataView(buf);
    const W = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
    W(0, 'RIFF'); v.setUint32(4, 36 + d.length * 2, true); W(8, 'WAVE'); W(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); W(36, 'data'); v.setUint32(40, d.length * 2, true);
    for (let i = 0; i < d.length; i++) { const x = Math.max(-1, Math.min(1, d[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
    return Buffer.from(buf);
  }
  // Two builds of the transcription program: the fast one (needs AVX2, almost every PC since ~2015) and a
  // compatible one for older or smaller processors. If the fast one stops on an "illegal instruction", the
  // panel switches to the compatible one by itself and remembers it for next time.
  let whisperCompat = store.get('whisperCompat', false);
  function whisperBin() {
    const bin = (whisperCompat && binPath('whisper-cli-compat')) || binPath('whisper-cli');
    if (!bin) throw new Error('The transcription program is missing. Reinstall uitoolkit');
    return bin;
  }
  const ILLEGAL = [3221225501, -1073741795, 132]; // 0xC000001D on Windows, 128 + SIGILL elsewhere
  function runWhisper(args, onProgress, job) {
    const cp = nreq('child_process');
    return new Promise((resolve, reject) => {
      const p = cp.spawn(whisperBin(), args, { windowsHide: true });
      job.abort = () => { try { p.kill(); } catch { /* gone */ } reject(new Error('CANCELLED')); };
      let err = '';
      const read = (c) => { const t = String(c); err = (err + t).slice(-2000); const m = t.match(/progress\s*=\s*(\d+)%/g); if (m) onProgress(Number(m[m.length - 1].replace(/\D/g, ''))); };
      p.stdout.on('data', read); p.stderr.on('data', read);
      p.on('error', (e) => reject(new Error('Can’t start the transcription (' + e.message + ')')));
      p.on('close', (code, sig) => {
        if (code === 0) return resolve();
        try { nreq('fs').writeFileSync(nreq('path').join(nlDir('logs'), 'captions-log.txt'), `${new Date().toISOString()}\ncode ${code}\n${args.join(' ')}\n\n${err}`); } catch { /* notes for support */ }
        const e = new Error('Transcription failed (code ' + code + ')' + (err ? ': ' + err.trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ') : ''));
        if (ILLEGAL.includes(code) || sig === 'SIGILL') e.illegal = true;
        reject(e);
      });
    });
  }
  // Whisper's JSON → words with their start and end (from each token's own times; checked within ~10 ms
  // of the voice). In the backup mode there is one word per segment.
  const INK = /[^\s.,!?;:'"…»«”“()\-–—。，！？、]/; // a token with letters or digits (not just punctuation)
  // captions are text only: no dashes (Whisper adds them when a new person speaks, or as pauses).
  // A hyphen inside a word stays (peut-être, est-ce, well-known).
  const DASH = /[-‐‑‒–—―−~]/;
  function noDash(t) {
    return String(t).split(/\s+/).map((w) => {
      let a = 0, z = w.length;
      while (a < z && DASH.test(w[a])) a++;
      while (z > a && DASH.test(w[z - 1])) z--;
      return w.slice(a, z).replace(/[‒–—―−~]+/g, ' ');
    }).join(' ').replace(/\s+/g, ' ').trim();
  }
  function wordsFromJSON(res) {
    const words = [];
    (res.transcription || []).forEach((seg, si) => {
      const segA = seg.offsets.from / 1000, segB = seg.offsets.to / 1000;
      if (!seg.tokens) { const w = String(seg.text || '').trim(); if (w) words.push({ w, a: segA, b: segB, end: segB, seg: si }); return; }
      let cur = null;
      seg.tokens.forEach((t) => {
        const txt = String(t.text || '');
        if (!txt.trim() || /^\[_|^<\|/.test(txt.trim())) return; // [_BEG_], timestamps and other markers
        const a = t.offsets.from / 1000, z = t.offsets.to / 1000;
        if (!cur || (/^\s/.test(txt) && INK.test(txt))) { if (cur) words.push(cur); cur = { w: txt.trim(), a, end: z, seg: si }; }
        else { cur.w += txt; if (INK.test(txt)) cur.end = Math.max(cur.end, z); } // punctuation and pieces of the same word
      });
      if (cur) words.push(cur);
    });
    // a word ends where its sound ends, never after the next word starts
    words.forEach((w, i) => { const n = words[i + 1]; w.b = Math.max(w.a + 0.08, n ? Math.min(w.end, n.a) : Math.min(w.end, w.a + 1.5)); });
    words.forEach((w) => { w.w = noDash(w.w); });
    return words.filter((t) => t.w && !/^[[(].*[\])]$/.test(t.w) && !/^[♪*]+$/.test(t.w));
  }
  // words → captions. A caption ends with a sentence, at a pause, or at a comma followed by a short pause.
  // Longer sentences are split into equal parts (5 words with 4 max → 3 + 2, never 4 + 1),
  // moving each cut by one word when that lands it on a comma or a pause.
  const END = /[.!?…。！？]["»”')]?$/, COMMA = /[,;:،、，]["»”')]?$/;
  function groupWords(words, o) {
    const sents = []; let cur = [];
    words.forEach((w) => {
      const prev = cur[cur.length - 1], gap = prev ? w.a - prev.b : 0;
      if (prev && (END.test(prev.w) || gap > 0.8 || (COMMA.test(prev.w) && gap > 0.3) || (w.seg !== prev.seg && gap > 0.3))) { sents.push(cur); cur = []; }
      cur.push(w);
    });
    if (cur.length) sents.push(cur);
    const max = o.mode === 'word' ? 1 : Math.max(1, o.max), MAXC = 34;
    const len = (arr) => arr.reduce((k, w) => k + w.w.length + 1, 0) - 1;
    const score = (s, i) => (COMMA.test(s[i - 1].w) ? 2 : 0) + Math.min(1, Math.max(0, s[i].a - s[i - 1].b)) * 4; // cut before s[i]
    const split = (s) => {
      for (let n = Math.ceil(s.length / max); n <= s.length; n++) {
        const cuts = []; let last = 0;
        for (let k = 1; k < n; k++) {
          const ideal = Math.round((k * s.length) / n); let best = -1, bs = -1e9;
          for (const d of [0, -1, 1]) {
            const i = ideal + d, left = s.length - i, chunksLeft = n - k;
            if (i - last < 1 || i - last > max || left < chunksLeft || left > chunksLeft * max) continue;
            const sc = score(s, i) - Math.abs(d) * 0.6;
            if (sc > bs) { bs = sc; best = i; }
          }
          if (best < 0) best = Math.min(s.length - (n - k), Math.max(last + 1, ideal));
          cuts.push(best); last = best;
        }
        const parts = []; let i0 = 0; [...cuts, s.length].forEach((c) => { parts.push(s.slice(i0, c)); i0 = c; });
        if (parts.every((p) => p.length && p.length <= max && (p.length === 1 || len(p) <= MAXC))) return parts;
      }
      return s.map((w) => [w]);
    };
    const out = [];
    sents.forEach((s) => split(s).forEach((p) => out.push({ a: p[0].a, b: p[p.length - 1].b, text: p.map((w) => w.w).join(' '), words: p })));
    // a caption stays on screen until the next one, unless there is a real pause
    // phrases bridge short pauses (no flicker); word by word ends with each word, so nothing hangs in a silence
    const bridge = o.mode === 'word' ? 0.25 : 0.6, tail = o.mode === 'word' ? 0.08 : 0.25, min = o.mode === 'word' ? 0.15 : 0.3;
    out.forEach((c, i) => { const n = out[i + 1]; c.b = n ? (n.a - c.b < bridge ? n.a : c.b + tail) : c.b + tail; c.b = Math.max(c.b, c.a + min); if (n) c.b = Math.min(c.b, n.a); });
    out.forEach((c) => { c.text = noDash(c.text); });
    if (!o.punct) out.forEach((c) => { c.text = c.text.replace(/[.,;:،、，。](?=\s|$)/g, '').trim(); });
    if (o.mode === 'letter') return typeIn(out.filter((c) => c.text), o);
    return out.filter((c) => c.text);
  }
  // letter by letter: each caption is typed in at the speed of its words (the letters of a word come during that word),
  // then stays until its end. Never more than one new caption per frame: fast words reveal a few letters at once.
  function typeIn(caps, o) {
    const fd = 1 / ((ctx && ctx.fps) || 30), out = [];
    caps.forEach((c) => {
      const words = (c.words || []).map((w) => noDash(w.w)).filter(Boolean), full = c.text;
      if (!words.length) { out.push(c); return; }
      const steps = []; let shown = '';
      (c.words || []).forEach((w, wi) => {
        const word = words[wi] || ''; if (!word) return;
        const a = Math.max(c.a, w.a), b = Math.max(a + fd, Math.min(w.b, c.b)), n = Math.max(1, Math.min(word.length, Math.floor((b - a) / fd)));
        for (let k = 1; k <= n; k++) { const upto = Math.round((k * word.length) / n); steps.push({ t: a + ((k - 1) * (b - a)) / n, text: (shown ? shown + ' ' : '') + word.slice(0, upto) }); }
        shown = (shown ? shown + ' ' : '') + word;
      });
      steps.forEach((st, i) => { const nx = steps[i + 1]; out.push({ a: st.t, b: nx ? nx.t : c.b, text: i === steps.length - 1 ? full : st.text }); });
    });
    // keep the order and no overlap
    return out.filter((c) => c.text && c.b - c.a > 1e-4).sort((x, y) => x.a - y.a);
  }
  let capJob = null;
  function capBusy(msg, pct) {
    const zone = $('#capZone'); if (!zone) return;
    let b = $('.busy', zone);
    if (!b) { zone.insertAdjacentHTML('beforeend', '<div class="busy"><span class="spin"></span><span id="capMsg"></span><i class="bar-p"><i></i></i><button class="cancel" id="capCancel" title="Cancel">' + ICON.x + '</button></div>'); b = $('.busy', zone); $('#capCancel', b).addEventListener('click', (e) => { e.stopPropagation(); if (capJob && capJob.abort) capJob.abort(); }); }
    $('#capMsg', b).textContent = msg;
    const bar = $('.bar-p', b); bar.style.visibility = pct == null ? 'hidden' : 'visible'; $('i', bar).style.width = `${Math.round(pct || 0)}%`;
  }
  const capDone = () => { const b = $('#capZone .busy'); if (b) b.remove(); capJob = null; };
  async function autoCaptions(btn) {
    if (capJob) return;
    const info = await host('nt_audioInfo', false, true);
    if (!info.ok) { flash(btn, false); return status(info.error === 'NO_AUDIO' ? 'Select the clip with the voice (a layer with sound)' : (ERR[info.error] || info.error), 'err'); }
    const k = info.stretch / 100;
    let from = info.inPoint, to = info.outPoint;
    if (capState.workArea) { from = Math.max(from, info.workStart); to = Math.min(to, info.workEnd); }
    if (to - from < 0.3) return status('This part is too short', 'err');
    const srcFrom = Math.max(0, Math.min((from - info.startTime) / k, (to - info.startTime) / k)), srcTo = Math.max((from - info.startTime) / k, (to - info.startTime) / k);
    const job = capJob = {}; remember('captions');
    try {
      let words;
      if (!NODE) { // preview outside After Effects
        capBusy('Writing the captions…', 60); await new Promise((r) => setTimeout(r, 900));
        words = 'So this is how I edit my clips , fast and clean . You just select the part and click once !'.split(' ').reduce((a, w) => { if (/^[,.!]$/.test(w)) a[a.length - 1].w += w; else a.push({ w, a: a.length * 0.32, b: a.length * 0.32 + 0.28 }); return a; }, []);
      } else {
        const fs = nreq('fs'), path = nreq('path'), os = nreq('os');
        if (!modelReady()) await getModel(job);
        capBusy('Reading the sound…', null);
        const got = await loadAudio(info, (t) => capBusy(t, null), { from: srcFrom, to: srcTo });
        const wav = await toWav(got.audio, Math.max(0, srcFrom - got.off), Math.min(srcTo - got.off, got.audio.duration));
        const tmp = path.join(capTmpDir(), `uitoolkit_cap_${Date.now()}`);
        fs.writeFileSync(tmp + '.wav', wav);
        const threads = String(Math.max(2, Math.min(8, (os.cpus() || []).length - 1)));
        const base = ['-m', modelPath(), '-f', tmp + '.wav', '-l', capState.lang, '-of', tmp, '-pp', '-t', threads, ...(capState.model === 'base' ? [] : ['-bs', '5', '-bo', '5', '-mc', '0'])];
        const precise = [...base, '-ojf']; // every word with its own start time (checked within ~10 ms of the voice)
        const simple = [...base, '-ml', '1', '-sow', '-oj']; // backup: one segment per word
        capBusy('Listening… 0%', 0);
        const prog = (p) => capBusy(`Listening… ${p}%`, p);
        const attempt = async (args) => {
          if (store.get('whisperNg', false) && !args.includes('-ng')) args = [...args, '-ng'];
          try { await runWhisper(args, prog, job); } catch (e) {
            if (e.message === 'CANCELLED') throw e;
            // older processor: the compatible build, from now on
            if (e.illegal && !whisperCompat && binPath('whisper-cli-compat')) { whisperCompat = true; store.set('whisperCompat', true); capBusy('Listening (compatible mode)… 0%', 0); return attempt(args); }
            if (!IS_MAC && !/GGML|ggml|buffer|alloc|memory|vulkan|3221226505|-1073740791/i.test(e.message)) throw e;
            store.set('whisperNg', true);
            await runWhisper([...args, '-ng'], prog, job); // no usable graphics card (or too little memory on it): the processor
          }
        };
        try { await attempt(precise); } catch (e) { if (e.message === 'CANCELLED') throw e; await attempt(simple); }
        const res = JSON.parse(fs.readFileSync(tmp + '.json', 'utf8'));
        [tmp + '.wav', tmp + '.json'].forEach((f) => { try { fs.unlinkSync(f); } catch { /* temp file */ } });
        words = wordsFromJSON(res);
        job.lang = res.result && res.result.language;
        if (capState.snap) { const base = Math.max(0, srcFrom - got.off); let prev = -1; words.forEach((w) => { const a = Math.max(prev + 0.02, onsetSnap(got.audio, base, w.a)); w.b = Math.max(a + 0.08, w.b + (a - w.a) * 0.5); w.a = a; prev = a; }); }
      }
      if (!words.length) { capDone(); return status(ERR.NO_WORDS, 'err'); }
      // each caption stays inside the clip it belongs to (several trimmed clips: the one under its start)
      const off = (capState.offset || 0) / 1000, fd = 1 / (ctx.fps || 30);
      let parts = (info.parts || [{ a: info.inPoint, b: info.outPoint }]).map((p) => ({ a: Math.max(p.a, from), b: Math.min(p.b, to) })).filter((p) => p.b - p.a > fd);
      if (!parts.length) parts = [{ a: from, b: to }];
      const partOf = (t) => parts.find((p) => t >= p.a - 0.05 && t < p.b) || parts.reduce((best, p) => (Math.abs(p.a - t) < Math.abs(best.a - t) ? p : best), parts[0]);
      const aeType = !PPRO && capState.mode === 'letter';
      const items = (aeType ? groupWords(words, { ...capState, mode: 'phrase' }) : groupWords(words, capState)).map((c) => {
        let a = info.startTime + (srcFrom + c.a) * k + off, b = info.startTime + (srcFrom + Math.max(c.b, c.a + 0.1)) * k + off;
        const p = partOf(a); a = Math.max(a, p.a); b = Math.min(b, p.b);
        const it = { text: c.text, a, b };
        if (aeType) { const st = typeIn([c], capState); it.tw = st.map((x) => [Math.max(a, info.startTime + (srcFrom + x.a) * k + off), x.text.length]); }
        return it;
      }).filter((c) => c.b - c.a >= fd * (capState.mode === 'letter' && !aeType ? 0.99 : 2));
      capBusy(PPRO ? 'Making the caption track…' : 'Creating the text layers…', 100);
      // the style: the preview in the comp, else the saved style picked (rebuilt first); kept as "Last used"
      const pick = PPRO ? null : capStyles().find((x) => x.name === capState.styleSel);
      if (pick) { const u = await host('nt_capStyleUse', pick.data, { keep: true }); if (u.ok && u.created) info.index += 1; }
      const sv = PPRO ? { ok: false } : await host('nt_capStyleSave');
      if (sv.ok) { const list = capStyles().filter((x) => x.name !== CAP_LAST); list.unshift({ name: CAP_LAST, data: sv.data }); store.set('capStyles', list.slice(0, 30)); }
      const r = await host('nt_captions', items, { pos: capState.pos, upper: capState.upper, index: info.index, stair: capState.stair });
      capDone();
      if (!r.ok) { flash(btn, false); return status(ERR[r.error] || r.error, 'err'); }
      flash(btn, true);
      status(`${plural(r.count, 'caption')} created${job.lang ? ` · ${job.lang.toUpperCase()}` : ''}${r.template ? ` · style of “${r.template}”` : ''}${PPRO ? ` · ${tr('on a caption track: style it in Essential Graphics')}` : ''}`, 'done', true);
    } catch (e) {
      capDone();
      if (e.message === 'CANCELLED') return status('Cancelled');
      flash(btn, false); status(e.message || String(e), 'err');
    }
  }
  const SPLITS = [['words', 'Words', 'Each word on its own layer'], ['lines', 'Lines', 'Each line on its own layer'], ['letters', 'Letters', 'Each letter on its own layer']];
  const doSplit = (btn, mode = capState.split) => (remember('split:' + mode), run(btn, host('nt_splitText', mode, capState.center, true), (r) => `${plural(r.count, mode === 'lines' ? 'line' : mode === 'letters' ? 'letter' : 'word')} on their own layers · the original is turned off${r.boxes ? ` · ${r.boxes} paragraph text skipped` : ''}`));
  const capInfoHTML = () => {
    const a = ctx.aud;
    return a ? `<div class="meta"><span>${a.count > 1 ? `${a.count} clips` : esc(a.n)}</span><span><b>${(a.b - a.a).toFixed(1)}</b> s</span></div><div class="hint"><b>Ready</b><small>${capState.workArea ? 'Work area only' : a.count > 1 ? 'The visible part of each clip' : 'The visible part of the clip'}</small></div>`
      : '<div class="hint"><b>Select the clip with the voice</b><small>Video or audio layer · trim it to caption a part</small></div>';
  };
  // number fields you can drag, like After Effects (Shift: ×10, Alt/Option: ÷10). They apply to all selected layers.
  const scrub = (k, label, tip, unit = '') => `<label class="scrub" title="${tip}"><span class="sk" data-k="${k}">${label}</span><input class="in" type="number" step="any" data-k="${k}" placeholder="–">${unit ? `<i>${unit}</i>` : ''}</label>`;
  let xfBusy = false;
  async function refreshXf() {
    const box = $('#capXf'); if (!box || xfBusy || box.contains(document.activeElement)) return;
    const r = await host('nt_xformInfo');
    $$('input', box).forEach((i) => { i.value = r.ok ? Math.round(r[i.dataset.k] * 10) / 10 : ''; i.disabled = !r.ok; });
    box.classList.toggle('off', !r.ok);
  }
  function applyXf(k, val) {
    if (!Number.isFinite(val)) return;
    xfBusy = true; remember('text:xform');
    return run(null, host('nt_setXform', { [k]: val }), (r) => `${k === 's' ? 'Scale' : 'Position ' + k.toUpperCase()} → ${Math.round(val * 10) / 10}${k === 's' ? '%' : ''} · ${plural(r.count, 'layer')}`).then(() => { xfBusy = false; });
  }
  function bindScrubs(v) {
    $$('.scrub input', v).forEach((inp) => {
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.dataset.cancel = '1'; inp.blur(); } });
      inp.addEventListener('focus', () => { inp.dataset.start = inp.value; });
      inp.addEventListener('blur', () => { if (inp.dataset.cancel) { inp.value = inp.dataset.start; delete inp.dataset.cancel; return; } if (inp.value !== inp.dataset.start) applyXf(inp.dataset.k, Number(inp.value)); });
    });
    $$('.scrub .sk', v).forEach((lab) => lab.addEventListener('mousedown', (e) => {
      const inp = lab.parentNode.querySelector('input'); if (inp.disabled) return;
      e.preventDefault();
      const x0 = e.clientX, y0 = e.clientY, v0 = Number(inp.value) || 0, vertical = lab.dataset.k === 'y';
      let moved = false;
      const mv = (ev) => {
        const d = vertical ? ev.clientY - y0 : ev.clientX - x0; if (Math.abs(d) > 2) moved = true;
        const step = (ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1) * (lab.dataset.k === 's' ? 0.5 : 1);
        inp.value = Math.round((v0 + d * step) * 10) / 10;
      };
      const up = () => { document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true); if (moved) applyXf(inp.dataset.k, Number(inp.value)); else { inp.focus(); inp.select(); } };
      document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true);
    }));
  }
  const doInvertStack = (btn) => (remember('text:invert'), run(btn, host('nt_reverseStack'), (r) => `Order inverted · ${plural(r.count, 'layer')}`));
  // ── caption styles: made in After Effects on a preview text, saved and picked here
  const CAP_LAST = 'Last used';
  const capStyles = () => store.get('capStyles', []);
  function capStyleHTML() {
    const list = capStyles();
    return `<div class="sec-h cap">Style</div>
      ${list.length ? `<div class="cap-styles">${list.map((x) => `<span class="cap-st ${capState.styleSel === x.name ? 'on' : ''}" data-cs="${esc(x.name)}" title="${esc(x.name === CAP_LAST ? tr(CAP_LAST) : x.name)} · ${esc(tr('Puts this style in the comp, then Auto captions uses it'))}">${esc(x.name === CAP_LAST ? tr(CAP_LAST) : x.name)}<i data-csx="${esc(x.name)}" title="Delete">×</i></span>`).join('')}</div>` : ''}
      <div class="row"><button class="b needs-comp grow" id="capNew" title="Create style · A text named “Caption style” in the timeline: change its font and size, add any effects to it">${ICON.text}<span class="lbl">Create style</span></button><button class="b needs-comp grow" id="capSave" title="Save style · Keeps the “Caption style” text (font, size, colors, effects, animation) to use it again">${ICON.download}<span class="lbl">Save style</span></button></div>
      <div class="row" id="capSaveRow" hidden><input class="in grow" id="capStName" placeholder="${esc(tr('Name of the style'))}" spellcheck="false"><button class="b main" id="capSaveOk">${ICON.check}<span class="lbl">Save</span></button></div>
      <div class="bx-hint">Create style, then style the text in After Effects (font, size, Deep Glow, a shadow…). Auto captions gives every caption that look and the preview text goes away. Save it to pick it again in any project.</div>`;
  }
  function bindCapStyle(v) {
    $('#capNew', v).addEventListener('click', (e) => { capState.styleSel = ''; store.set('captions', capState); run(e.currentTarget, host('nt_capStyleNew'), (r) => (r.created ? '“Caption style” is in the timeline · style it, then Auto captions' : '“Caption style” selected · style it, then Auto captions')).then(() => render()); });
    $('#capSave', v).addEventListener('click', () => { const row = $('#capSaveRow', v); row.hidden = !row.hidden; if (!row.hidden) $('#capStName', v).focus(); });
    const nm = $('#capStName', v); nm.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('#capSaveOk', v).click(); });
    $('#capSaveOk', v).addEventListener('click', async (e) => {
      const name = nm.value.trim() || `${tr('Style')} ${capStyles().filter((x) => x.name !== CAP_LAST).length + 1}`;
      const r = await host('nt_capStyleSave');
      if (!r.ok) { flash(e.currentTarget, false); return status(r.error === 'NO_STYLE' ? tr('Click Create style first: there is no “Caption style” text in this comp') : (ERR[r.error] || r.error), 'err'); }
      const list = capStyles().filter((x) => x.name !== name); list.splice(list[0] && list[0].name === CAP_LAST ? 1 : 0, 0, { name, data: r.data });
      store.set('capStyles', list.slice(0, 30)); capState.styleSel = name; store.set('captions', capState);
      status(`Style “${name}” saved`, 'done'); render();
    });
    $$('[data-cs]', v).forEach((c) => c.addEventListener('click', (e) => {
      if (e.target.dataset.csx) return;
      const st = capStyles().find((x) => x.name === c.dataset.cs); if (!st) return;
      capState.styleSel = st.name; store.set('captions', capState);
      run(null, host('nt_capStyleUse', st.data, {}), () => `Style “${st.name === CAP_LAST ? tr(CAP_LAST) : st.name}” in the comp · Auto captions uses it`).then(() => render());
    }));
    $$('[data-csx]', v).forEach((x) => x.addEventListener('click', (e) => {
      e.stopPropagation(); store.set('capStyles', capStyles().filter((s) => s.name !== x.dataset.csx));
      if (capState.styleSel === x.dataset.csx) { capState.styleSel = ''; store.set('captions', capState); }
      render();
    }));
  }
  const Captions = {
    render(v) {
      const M = MODELS[capState.model], ready = modelReady();
      v.innerHTML = `<div class="drop cap-zone needs-comp" id="capZone" title="Clip to caption · The selected layer with sound. Only the part visible in the timeline is used">${capInfoHTML()}</div>
        <div class="row"><select class="in grow" id="capLang" title="Language · Detect works for most videos. Pick it if words come out wrong">${LANGS.map(([c, n]) => `<option value="${c}" ${capState.lang === c ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="row"><div class="seg" id="capMode"><button data-m="phrase" class="${capState.mode === 'phrase' ? 'on' : ''}" title="Phrases · A few words per caption, cut on punctuation and pauses">${ICON.captions}<span>Phrases</span></button><button data-m="word" class="${capState.mode === 'word' ? 'on' : ''}" title="Word by word · One word at a time, the TikTok style">${ICON.words}<span>Words</span></button><button data-m="letter" class="${capState.mode === 'letter' ? 'on' : ''}" title="Letter by letter · Each caption is typed in, letter after letter, at the speed of the voice">${ICON.text}<span>Letters</span></button></div></div>
        <div class="row"><div class="seg grow" id="capAcc">${Object.entries(MODELS).map(([k, m]) => `<button data-acc="${k}" class="${capState.model === k ? 'on' : ''}" title="${m.name} · ${MODEL_TIP[k]} · ${m.mb} MB${modelReady(k) ? ', downloaded' : ', downloaded once the first time'}">${m.name}</button>`).join('')}</div></div>
        <div class="row" id="capMaxRow" ${capState.mode === 'word' ? 'hidden' : ''}><span class="cap opt-cap">Words</span><input type="range" class="grow" id="capMax" min="2" max="10" value="${capState.max}" title="Words per caption · The most words on screen at once"><span class="num" id="capMaxV">${capState.max}</span></div>
        ${capStyleHTML()}
        <button class="b main big needs-comp" id="capGo" title="Auto captions · Listens to the clip and creates one text layer per caption">${ICON.captions}<span class="lbl">Auto captions</span></button>
        <div class="mdl">${NODE ? (ready ? `Speech model ready · ${M.name}` : `First time: downloads the speech model (${M.mb} MB, once)`) : 'Preview mode'} · runs on your computer</div>
        <div class="sec-h cap split-h">Split text</div>
        <div class="row" id="capSplitRow"><div class="seg" id="capSplit">${SPLITS.map(([k, n, t]) => `<button data-s="${k}" class="${capState.split === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div><button class="b needs-comp grow" id="capSplitGo" title="Split · Selected text layers: each piece gets its own layer, exactly in place. The original is turned off">${ICON.split}<span class="lbl">Split</span></button></div>
        <div class="sec-h cap split-h">Edit text layers</div>
        <div class="row"><button class="b needs-comp grow" id="capSelAll" title="Select all text · Selects every text layer of the composition, ready to move or scale them together">${ICON.select}<span class="lbl">Select all text</span></button><button class="b needs-comp grow" id="capInv" title="Invert order · Flips the stacking of the selected layers: a staircase going up becomes one going down, and back">${ICON.invert}<span class="lbl">Invert order</span></button></div>
        <div class="row xf needs-comp" id="capXf">${scrub('x', 'X', 'Position X · Drag the letter left or right, or type a value. Applies to every selected layer')}${scrub('y', 'Y', 'Position Y · Drag the letter up or down, or type a value. Applies to every selected layer')}${scrub('s', 'Scale', 'Scale % · Drag or type. Applies to every selected layer', '%')}</div>`;
      $('#capLang', v).addEventListener('change', (e) => { capState.lang = e.target.value; store.set('captions', capState); });
      $('#capLang', v).addEventListener('keydown', (e) => e.stopPropagation());
      $$('#capMode button', v).forEach((b) => b.addEventListener('click', () => { capState.mode = b.dataset.m; store.set('captions', capState); $$('#capMode button', v).forEach((x) => x.classList.toggle('on', x === b)); $('#capMaxRow', v).hidden = capState.mode === 'word'; }));
      $$('#capAcc button', v).forEach((b) => b.addEventListener('click', () => { capState.model = b.dataset.acc; store.set('captions', capState); render(); status(`${MODELS[capState.model].name} · ${tr(MODEL_TIP[capState.model])}`); }));
      $('#capMax', v).addEventListener('input', (e) => { capState.max = Number(e.target.value); $('#capMaxV').textContent = capState.max; store.set('captions', capState); });
      $('#capGo', v).addEventListener('click', (e) => autoCaptions(e.currentTarget));
      bindCapStyle(v);
      $$('#capSplit button', v).forEach((b) => b.addEventListener('click', () => { capState.split = b.dataset.s; store.set('captions', capState); $$('#capSplit button', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      $('#capSplitGo', v).addEventListener('click', (e) => doSplit(e.currentTarget));
      $('#capSelAll', v).addEventListener('click', (e) => { remember('text:selectall'); run(e.currentTarget, host('nt_selectText'), (r) => `${plural(r.count, 'text layer')} selected`).then(() => setTimeout(refreshXf, 150)); });
      $('#capInv', v).addEventListener('click', (e) => doInvertStack(e.currentTarget));
      bindScrubs(v);
      refreshXf();
    },
    refresh() { const z = $('#capZone'); if (z && !$('.busy', z)) z.innerHTML = capInfoHTML(); },
    options(btn) {
      openPop(btn, `<div class="ph cap">Accuracy</div>${Object.entries(MODELS).map(([k, m]) => opt('model=' + k, m.name, capState.model === k, `${MODEL_TIP[k]} · ${m.mb} MB${modelReady(k) ? ', downloaded' : ''}`, true)).join('')}
        <hr><div class="ph cap">Captions</div>${opt('pos=bottom', 'Bottom of the frame', capState.pos === 'bottom', '', true)}${opt('pos=center', 'Center', capState.pos === 'center', '', true)}${opt('upper', 'UPPERCASE', capState.upper)}${opt('punct', 'Keep punctuation', capState.punct, 'Off: no commas or periods')}${opt('workArea', 'Work area only', capState.workArea, 'Otherwise the visible part of the clip')}
        <div class="ph" style="color:var(--dim);font-size:10px">Your own look: name a text layer <b style="color:var(--text)">Caption style</b>. Every caption copies its font, size, effects and animation.</div>
        <hr><div class="ph cap">Timing</div>${opt('snap', 'Snap to the voice', capState.snap, 'Each caption starts exactly when its first word is heard')}
        <div class="ph row" style="gap:8px"><span class="cap opt-cap" title="Moves every caption earlier or later">Shift</span><input type="range" class="grow" id="capOff" min="-300" max="300" step="10" value="${capState.offset}" title="Shift · Moves every caption earlier (left) or later (right), in milliseconds"><span class="num" id="capOffV">${capState.offset > 0 ? '+' : ''}${capState.offset} ms</span></div>
        <hr><div class="ph cap">Layer order of new captions</div>${opt('stair=up', 'Staircase going up', capState.stair === 'up', 'First caption right above the clip, the next ones above it', true)}${opt('stair=down', 'Staircase going down', capState.stair === 'down', 'First caption on top', true)}
        <hr><div class="ph cap">Split text</div>${opt('center', 'Center the anchor of each piece', capState.center, 'Handy to scale or rotate each word')}`, (p) => {
        bindOpts(p, capState, () => store.set('captions', capState), () => { if (shown('captions')) render(); });
        const off = $('#capOff', p); off.addEventListener('input', () => { capState.offset = Number(off.value); $('#capOffV', p).textContent = `${capState.offset > 0 ? '+' : ''}${capState.offset} ms`; store.set('captions', capState); });
      });
    },
  };

  // ═════════════ PRESETS: your own library of effects, expressions, text looks and whole layers, in folders
  // Saved in a file next to the speech model (NothiLabs/presets.json), so it survives reinstalls.
  const pkind = (k) => PKINDS[k] || { n: 'Preset', d: '', i: 'presets' };
  const PKINDS = {
    sel: { n: 'Preset', d: 'What was selected in the timeline', i: 'presets' },
    fx: { n: 'Effects', d: 'The effects of the layer, with their keyframes and expressions. Added on top of what the target has', i: 'effects' },
    expr: { n: 'Expressions', d: 'The expressions of the selected properties (or of the whole layer)', i: 'expr' },
    text: { n: 'Text style', d: 'Font, size, colors, text animators and effects. The target keeps its own words', i: 'text' },
    layers: { n: 'Layers', d: 'Whole layers, precomps with everything inside', i: 'layers' },
    layer: { n: 'Whole layer', d: 'Everything: transform, animation, effects, masks, text and its words. With nothing selected, it creates the layer', i: 'layers' },
    ffx: { n: 'AE preset', d: 'An After Effects animation preset (.ffx), applied to the selected layers', i: 'presets' },
  };
  // ── 3.5 library: thumbnails, copies of the media, import / export
  const libDir = (sub) => { const path = nreq('path'), fs = nreq('fs'), d = path.join(path.dirname(dataDir()), sub); if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); return d; };
  const thumbOf = (it) => { if (!NODE || !it.thumb) return ''; try { return nreq('fs').existsSync(it.thumb) ? fileUrl(it.thumb) : ''; } catch { return ''; } };
  let pQuery = '', pView = store.get('presetView', 'list');
  const pState = { copyMedia: true, fit: true, ...store.get('presetsOpt', {}) };
  // the media files a saved shot uses, copied next to the presets: it keeps working without its project or files
  function keepMedia(item) {
    if (!NODE || !pState.copyMedia || item.kind !== 'layers' || !item.data) return 0;
    const fs = nreq('fs'), path = nreq('path'), dir = path.join(libDir('library-media'), item.id); let n = 0, bytes = 0;
    const seen = new Map();
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (typeof o.file === 'string' && o.file && !o.file.startsWith(dir)) {
        try {
          if (!seen.has(o.file)) {
            const st = fs.statSync(o.file); if (!st.isFile() || bytes + st.size > 4e9) throw new Error('skip');
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            let dest = path.join(dir, path.basename(o.file)), k = 1; while (fs.existsSync(dest)) dest = path.join(dir, `${k++}_${path.basename(o.file)}`);
            fs.copyFileSync(o.file, dest); seen.set(o.file, dest); bytes += st.size; n++;
          }
          o.file = seen.get(o.file);
        } catch { /* stays where it is */ }
      }
      Object.keys(o).forEach((k) => walk(o[k]));
    };
    walk(item.data);
    return n;
  }
  async function addThumb(item) {
    if (!NODE || item.kind !== 'layers') return;
    try { const f = nreq('path').join(libDir('library-thumbs'), item.id + '.png'); const r = await host('nt_thumbSel', f); if (r && r.ok && nreq('fs').existsSync(f)) item.thumb = f; } catch { /* no thumbnail */ }
  }
  function exportPresets() {
    if (!NODE) return status('Exported (preview)', 'done');
    const fs = nreq('fs'), path = nreq('path'), L = loadLib(), list = pFolder ? [findItem(pFolder).it] : L.items;
    const f = path.join(downloadsDir(), `uitoolkit presets ${stamp()}.json`);
    fs.writeFileSync(f, JSON.stringify({ nothiPresets: 1, version: VERSION, items: list }));
    status(`${plural(list.length, 'item')} exported · ${f}`, 'done'); openDir(path.dirname(f));
  }
  function importFiles(files) {
    const fs = nreq('fs'), path = nreq('path'); let n = 0, bad = 0;
    files.forEach((f) => {
      try {
        const ext = path.extname(f).toLowerCase();
        if (ext === '.ffx') {
          const id = uid(), dest = path.join(libDir('presets-ffx'), id + '.ffx'); fs.copyFileSync(f, dest);
          pList().unshift({ type: 'preset', id, kind: 'ffx', name: path.basename(f, ext).slice(0, 40), info: 'After Effects preset', file: dest }); n++;
        } else if (ext === '.json') {
          const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (!j || !Array.isArray(j.items)) throw new Error('not a uitoolkit file');
          const fresh = (it) => ({ ...it, id: uid(), ...(it.type === 'folder' ? { items: (it.items || []).map(fresh) } : {}) });
          const folder = { type: 'folder', id: uid(), name: path.basename(f, ext).slice(0, 40), items: j.items.flatMap((it) => (it.type === 'folder' ? (it.items || []) : [it])).map(fresh) };
          loadLib().items.unshift(folder); n += folder.items.length;
        } else bad++;
      } catch { bad++; }
    });
    saveLib(); render();
    status(n ? `${plural(n, 'preset')} imported${bad ? ` · ${bad} file(s) not read (.ffx and uitoolkit .json only)` : ''}` : 'Nothing imported: choose .ffx presets or a uitoolkit .json export', n ? 'done' : 'err');
  }
  function pickImport() {
    if (!NODE || !window.cep || !window.cep.fs) return status('Import works in After Effects', 'err');
    const r = window.cep.fs.showOpenDialog(true, false, 'Presets to import (.ffx, or a uitoolkit .json export)', '', ['ffx', 'json']);
    const list = ((r && r.data) || []).map((f) => (/^file:/i.test(f) ? decodeURIComponent(f.replace(/^file:\/\/(localhost)?/i, '')) : f)).map((f) => (IS_MAC ? f : f.replace(/^\/([A-Za-z]:)/, '$1')));
    if (list.length) importFiles(list);
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function presetsFile() { return nreq('path').join(nreq('path').dirname(dataDir()), 'presets.json'); }
  let lib = null;
  function loadLib() {
    if (lib) return lib;
    lib = { v: 1, items: [] };
    try {
      if (NODE) { const f = presetsFile(); if (nreq('fs').existsSync(f)) lib = JSON.parse(nreq('fs').readFileSync(f, 'utf8')); }
      else lib = store.get('presetLib', lib);
    } catch { /* unreadable file: start fresh, the old one stays on disk */ }
    if (!lib.items) lib.items = [];
    return lib;
  }
  function saveLib() {
    try {
      if (NODE) { const fs = nreq('fs'), f = presetsFile(); fs.writeFileSync(f + '.tmp', JSON.stringify(lib)); if (fs.existsSync(f)) fs.unlinkSync(f); fs.renameSync(f + '.tmp', f); }
      else store.set('presetLib', lib);
    } catch (e) { status('Couldn’t save the presets file: ' + e.message, 'err'); }
  }
  let pFolder = null; // id of the open folder (null = top level)
  const pList = () => { const L = loadLib(); if (!pFolder) return L.items; const f = L.items.find((x) => x.id === pFolder); return f ? f.items : (pFolder = null, L.items); };
  function findItem(id) {
    const L = loadLib();
    for (const it of L.items) { if (it.id === id) return { it, list: L.items }; if (it.type === 'folder') { const c = it.items.find((x) => x.id === id); if (c) return { it: c, list: it.items, folder: it }; } }
    return null;
  }
  const allPresets = () => { const out = []; loadLib().items.forEach((it) => { if (it.type === 'folder') it.items.forEach((p) => out.push({ ...p, folder: it.name })); else out.push(it); }); return out; };
  function applyPreset(p, btn) {
    remember('preset:' + p.id);
    if (p.kind === 'ffx') return run(btn, host('nt_applyFfx', p.file), (r) => `“${p.name}” on ${plural(r.count, 'layer')}`);
    return run(btn, host('nt_presetApply', p.data, p.name, { fit: pState.fit !== false }), (r) => (r.missing && r.missing.length ? `“${p.name}” added · Missing file${r.missing.length > 1 ? 's' : ''}: ${r.missing.slice(0, 2).join(', ')} (placeholder in its place)` : r.created ? `“${p.name}” added` : `“${p.name}” → ${r.props ? plural(r.count, 'property', 'properties') : plural(r.count, 'layer')}`));
  }
  // Save = like Animation › Save Animation Preset: whatever is selected in the timeline
  // (effects, a text animator, masks, shape groups, properties with their keyframes and expressions).
  async function startSave(btn) {
    const r = await host('nt_presetSel');
    if (!r.ok) { flash(btn, false); return status(r.error === 'NOTHING_SELECTED' ? 'Select what to keep in the timeline: effects, a text animator, properties… (like Save Animation Preset)' : (ERR[r.error] || r.error), 'err'); }
    const n = r.names.length, list = n > 2 ? `${r.names.slice(0, 2).join(', ')} +${n - 2}` : r.names.join(', ');
    if (r.kind === 'layers') {
      const info = `${plural(r.count, 'layer')}${r.precomps ? ` · ${plural(r.precomps, 'precomp')}` : ''}${r.total > r.count ? ` · ${r.total} in all` : ''}`;
      const item = { type: 'preset', id: uid(), kind: 'layers', name: '', info, data: r.data };
      await addThumb(item);
      const copied = keepMedia(item); if (copied) item.info += ` · ${plural(copied, 'file')} kept`;
      return nameNew(item, n === 1 ? r.names[0] : `${r.layer} +${n - 1}`);
    }
    const info = `${list}${r.keys ? ` · ${plural(r.keys, 'keyframe')}` : ''}`;
    nameNew({ type: 'preset', id: uid(), kind: 'sel', name: '', info, data: r.data }, n === 1 ? r.names[0] : `${r.layer} look`);
  }
  // After Effects only writes .ffx files through its own Save window: a small helper fills that window
  // with the file name and confirms it at once, so it's saved straight into User Presets › uitoolkit.
  async function presetToAE(p, el) {
    remember('preset:ae');
    if (p.kind === 'layers') { flash(el, false); return status(ERR.LAYERS_NOT_FFX, 'err'); }
    const where = await host('nt_aePresetPath', p.name);
    if (!where.ok) { flash(el, false); return status(ERR[where.error] || where.error, 'err'); }
    if (NODE) { try { autoSave(where.path); } catch { /* the window stays open: the user saves it */ } }
    status('Saving in After Effects…');
    const r = await host('nt_presetToAE', p.data, p.name);
    if (!r.ok) { flash(el, false); return status(ERR[r.error] || r.error, 'err'); }
    if (r.manual) { flash(el, false); return status('Everything is selected in the comp “uitoolkit preset (temp)”: use Animation › Save Animation Preset, then delete that comp', 'err'); }
    const ok = !NODE || nreq('fs').existsSync(where.path);
    flash(el, true);
    status(ok ? `“${p.name}” is in After Effects · Effects & Presets › User Presets › uitoolkit (☰ › Refresh List)` : 'Saved where you chose in the window · Effects & Presets › ☰ › Refresh List', 'done');
  }
  function autoSave(file) {
    const cp = nreq('child_process'), path = nreq('path'), fs = nreq('fs');
    if (IS_MAC) {
      const name = path.basename(file, '.ffx').replace(/["\\]/g, ''), dir = path.dirname(file).replace(/["\\]/g, '');
      const as = `delay 1.2
tell application "System Events"
  set p to first process whose name contains "After Effects"
  set frontmost of p to true
  keystroke "a" using command down
  keystroke "${name}"
  delay 0.2
  keystroke "g" using {command down, shift down}
  delay 0.6
  keystroke "${dir}"
  delay 0.3
  keystroke return
  delay 0.6
  keystroke return
end tell`;
      cp.execFile('osascript', ['-e', as], () => {});
      return;
    }
    const ps1 = path.join(path.dirname(dataDir()), 'ae-save.ps1');
    fs.writeFileSync(ps1, '\ufeff' + `$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class NW {
  public delegate bool EP(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EP f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [StructLayout(LayoutKind.Sequential)] public struct GTI { public int cb; public int fl; public IntPtr act, foc, cap, mo, ms, car; public int l, t, r, b; }
  [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint tid, ref GTI g);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  public static IntPtr Find(int[] pids) {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (Array.IndexOf(pids, (int)pid) < 0) return true;
      StringBuilder sb = new StringBuilder(64); GetClassName(h, sb, 64);
      if (sb.ToString() == "#32770") { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static bool Fill(IntPtr dlg, string path) {
    uint pid; uint tid = GetWindowThreadProcessId(dlg, out pid);
    GTI g = new GTI(); g.cb = Marshal.SizeOf(g);
    if (!GetGUIThreadInfo(tid, ref g) || g.foc == IntPtr.Zero) return false;
    StringBuilder sb = new StringBuilder(64); GetClassName(g.foc, sb, 64);
    if (sb.ToString() != "Edit") return false;
    SendMessage(g.foc, 0x000C, IntPtr.Zero, path);
    PostMessage(dlg, 0x0111, (IntPtr)1, IntPtr.Zero);
    return true;
  }
}
"@
$path = '${file.replace(/'/g, "''")}'
$pids = @(Get-Process -Name AfterFX | ForEach-Object { $_.Id })
for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep -Milliseconds 150
  $d = [NW]::Find($pids)
  if ($d -ne [IntPtr]::Zero) {
    Start-Sleep -Milliseconds 350
    if (-not [NW]::Fill($d, $path)) {
      [NW]::SetForegroundWindow($d) | Out-Null; Start-Sleep -Milliseconds 150
      $k = -join ($path.ToCharArray() | ForEach-Object { if ('+^%~(){}[]'.Contains([string]$_)) { '{' + $_ + '}' } else { [string]$_ } })
      [System.Windows.Forms.SendKeys]::SendWait('^a' + $k + '{ENTER}')
    }
    Start-Sleep -Milliseconds 1500
    if ([NW]::IsWindow($d) -and -not (Test-Path -LiteralPath $path)) { [NW]::SetForegroundWindow($d) | Out-Null; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
    break
  }
}
Remove-Item -LiteralPath $MyInvocation.MyCommand.Path
`);
    cp.spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps1], { stdio: 'ignore', windowsHide: true });
  }
  async function openPresetFolder() {
    const r = await host('nt_aePresetFolder');
    if (!r.ok) return status(ERR[r.error] || r.error, 'err');
    if (NODE) { const cp = nreq('child_process'); if (IS_MAC) cp.execFile('open', [r.dir], () => {}); else cp.execFile('explorer.exe', [r.dir], () => {}); }
    status('Opened the folder of your After Effects presets · uitoolkit presets stay in the panel', 'done');
  }
  // inline name field at the top of the list (Enter saves, Escape cancels)
  function nameNew(item, suggestion) {
    const list = $('#pList'); if (!list) return;
    $('.pnew', list)?.remove();
    list.insertAdjacentHTML('afterbegin', `<div class="pnew">${item.type === 'folder' ? ICON.folder : ICON[pkind(item.kind).i]}<input class="in" maxlength="40" placeholder="${item.type === 'folder' ? 'Folder name' : 'Preset name'}"><button class="b main" title="Save">${ICON.plus}</button></div>`);
    const row = $('.pnew', list), inp = $('input', row);
    inp.value = suggestion || ''; inp.focus(); inp.select();
    const done = (ok) => {
      if (ok) {
        const name = inp.value.trim(); if (!name) { inp.focus(); return status('Give it a name', 'err'); }
        item.name = name;
        if (item.type === 'folder') { item.items = []; loadLib().items.unshift(item); } else pList().unshift(item);
        saveLib(); status(item.type === 'folder' ? `Folder “${name}” created` : `“${name}” saved${pFolder ? ` in ${findItem(pFolder).it.name}` : ''}`);
      }
      render();
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    $('button', row).addEventListener('mousedown', (e) => e.preventDefault());
    $('button', row).addEventListener('click', () => done(true));
  }
  function renameItem(el, id) {
    const f = findItem(id); if (!f) return;
    const nm = $('.nm', el), inp = document.createElement('input'); inp.className = 'in'; inp.value = f.it.name; inp.maxLength = 40;
    nm.replaceWith(inp); inp.focus(); inp.select();
    const done = (ok) => { if (ok && inp.value.trim()) { f.it.name = inp.value.trim(); saveLib(); } render(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
  }
  function deleteItem(x, id) {
    const f = findItem(id); if (!f) return;
    if (f.it.type === 'folder' && f.it.items.length && !x.dataset.sure) { x.dataset.sure = '1'; x.classList.add('sure'); status(`Click × again to delete “${f.it.name}” and its ${plural(f.it.items.length, 'preset')}`, 'err'); return; }
    f.list.splice(f.list.indexOf(f.it), 1); saveLib(); status(`“${f.it.name}” deleted`); render();
    if (NODE) { const fs = nreq('fs'), path = nreq('path'), gone = (x) => { try { if (x.thumb) fs.unlinkSync(x.thumb); } catch { /* none */ } try { if (x.kind === 'ffx' && x.file) fs.unlinkSync(x.file); } catch { /* none */ } try { const d = path.join(path.dirname(dataDir()), 'library-media', x.id); if (fs.existsSync(d)) { fs.readdirSync(d).forEach((y) => fs.unlinkSync(path.join(d, y))); fs.rmdirSync(d); } } catch { /* kept */ } }; if (f.it.type === 'folder') (f.it.items || []).forEach(gone); else gone(f.it); }
  }
  // drag & drop with the mouse: onto a folder (move in), onto the path at the top (move out), or between rows (reorder)
  function bindDrag(v) {
    $$('.pi2', v).forEach((row) => row.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('.x,.ae,input')) return;
      const id = row.dataset.id, x0 = e.clientX, y0 = e.clientY; let ghost = null, target = null, before = null;
      const clear = () => { $$('.drop-in,.drop-line', v).forEach((el) => el.classList.remove('drop-in', 'drop-line', 'after')); };
      const mv = (ev) => {
        if (!ghost) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return; ghost = row.cloneNode(true); ghost.classList.add('ghost'); document.body.appendChild(ghost); row.classList.add('dragging'); document.body.classList.add('dragging'); }
        ghost.style.left = `${ev.clientX + 8}px`; ghost.style.top = `${ev.clientY - 12}px`;
        clear(); target = null; before = null;
        const under = document.elementFromPoint(ev.clientX, ev.clientY);
        const crumb = under && under.closest('.crumb[data-to]');
        const over = under && under.closest('.pi2');
        if (crumb) { target = { folder: crumb.dataset.to || null }; crumb.classList.add('drop-in'); return; }
        if (!over || over === row) return;
        const isFolder = over.dataset.type === 'folder', dragIsFolder = findItem(id).it.type === 'folder';
        const r = over.getBoundingClientRect(), mid = ev.clientY < r.top + r.height / 2;
        if (isFolder && !dragIsFolder && ev.clientY > r.top + r.height * 0.25 && ev.clientY < r.bottom - r.height * 0.25) { target = { folder: over.dataset.id }; over.classList.add('drop-in'); return; }
        before = { id: over.dataset.id, after: !mid }; over.classList.add('drop-line'); if (!mid) over.classList.add('after');
      };
      const up = () => {
        document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true);
        if (!ghost) return; ghost.remove(); document.body.classList.remove('dragging'); clear();
        const f = findItem(id); if (!f) return render();
        if (target) {
          const dest = target.folder ? findItem(target.folder).it.items : loadLib().items;
          if (dest !== f.list) { f.list.splice(f.list.indexOf(f.it), 1); dest.unshift(f.it); saveLib(); status(`“${f.it.name}” moved to ${target.folder ? findItem(target.folder).it.name : 'Presets'}`); }
        } else if (before) {
          f.list.splice(f.list.indexOf(f.it), 1);
          const list = pList(), at = list.findIndex((x) => x.id === before.id);
          list.splice(at < 0 ? list.length : at + (before.after ? 1 : 0), 0, f.it); saveLib();
        }
        render();
      };
      document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true);
    }));
  }
  const Presets = {
    render(v) {
      const L = loadLib(), folder = pFolder ? findItem(pFolder).it : null, q = pQuery.trim().toLowerCase();
      const list = q ? allPresets().filter((it) => (it.name + ' ' + (it.info || '') + ' ' + (it.folder || '')).toLowerCase().includes(q)) : pList();
      const row = (it) => it.type === 'folder'
        ? `<div class="pi2 folder" data-id="${it.id}" data-type="folder" title="${esc(it.name)} · Click to open. Double-click the name to rename. Drag presets onto it to move them in">${ICON.folder}<span class="nm">${esc(it.name)}</span><span class="sub">${it.items.length}</span><i class="x" title="Delete">${ICON.x}</i></div>`
        : `<div class="pi2" data-id="${it.id}" data-type="preset" title="${esc(it.name)} · Click to apply it to the selected layers${it.kind === 'layer' ? ' (or create it if nothing is selected)' : ''}. Double-click the name to rename. Drag to move. AE: save it in After Effects">${ICON[pkind(it.kind).i]}${thumbOf(it) ? `<img class="pth" src="${thumbOf(it)}" alt="">` : ''}<span class="nm">${esc(it.name)}</span><span class="sub">${it.kind === 'sel' ? '' : esc(pkind(it.kind).n) + (it.info ? ' · ' : '')}${it.info ? esc(it.info) : ''}</span><i class="ae${it.kind === 'layers' || it.kind === 'ffx' ? ' off' : ''}" title="${it.kind === 'layers' ? 'After Effects · A comp or layers can’t become an After Effects preset (.ffx only holds effects and animation). Click the preset to add it to any comp, in any project' : 'Save in After Effects · Saved straight into User Presets › uitoolkit, in the Effects &amp; Presets panel'}">AE</i><i class="x" title="Delete">${ICON.x}</i></div>`;
      v.innerHTML = `<div class="row psearch"><label class="psq">${ICON.search}<input class="in" id="pQ" placeholder="Search your presets" value="${esc(pQuery)}" spellcheck="false"></label><div class="seg pv" id="pView"><button data-pv="list" class="${pView === 'list' ? 'on' : ''}" title="List">${ICON.listv}</button><button data-pv="grid" class="${pView === 'grid' ? 'on' : ''}" title="Thumbnails">${ICON.gridv}</button></div></div>
        <div class="row ptop"><nav class="crumbs"><span class="crumb ${folder ? '' : 'on'}" data-to="">${ICON.presets}Presets</span>${folder ? `<span class="sep2">›</span><span class="crumb on">${esc(folder.name)}</span>` : ''}</nav>
          <div class="ptools"><button class="ib" id="pImp" title="Import · .ffx presets from After Effects, or a uitoolkit export (.json). You can also drop the files on the list">${ICON.download}</button><button class="ib" id="pExp" title="Export · Your presets (or this folder) in one .json file, to share or keep">${ICON.upload}</button><button class="ib" id="pDir" title="Open the folder · Where the presets saved in After Effects go (User Presets › uitoolkit)">${ICON.folder}</button>${folder ? '' : `<button class="ib" id="pNewF" title="New folder · Then drag presets onto it">${ICON.folderPlus}</button>`}</div><button class="b main needs-comp" id="pSave" title="Save preset · Select in the timeline what to keep (effects, a text animator, properties…), or select only layers to keep them whole (precomps with everything inside), then click">${ICON.plus}<span class="lbl">Save</span></button></div>
        <div class="plist" id="pList">${list.length ? list.map(row).join('') : `<div class="pempty">${folder ? 'Empty folder. Drag presets here, or open it and click Save.' : '<b>No presets yet</b>In the timeline, select what to keep: effects, a text animator, properties with their keyframes… or whole layers and precomps. Then click <b>Save</b>. Click a preset to apply it, <b>AE</b> to save it in After Effects too.'}</div>`}</div>`;
      $('#pSave', v).addEventListener('click', (e) => startSave(e.currentTarget));
      const pl = $('#pList', v); pl.classList.toggle('grid-v', pView === 'grid');
      const pq = $('#pQ', v); pq.addEventListener('keydown', (e) => e.stopPropagation()); pq.addEventListener('input', () => { pQuery = pq.value; const at = pq.selectionStart; render(); const n2 = $('#pQ'); if (n2) { n2.focus(); n2.setSelectionRange(at, at); } });
      $$('[data-pv]', v).forEach((b) => b.addEventListener('click', () => { pView = b.dataset.pv; store.set('presetView', pView); render(); }));
      $('#pImp', v).addEventListener('click', pickImport);
      $('#pExp', v).addEventListener('click', exportPresets);
      pl.addEventListener('dragover', (e) => { e.preventDefault(); pl.classList.add('drop-files'); });
      pl.addEventListener('dragleave', () => pl.classList.remove('drop-files'));
      pl.addEventListener('drop', (e) => { e.preventDefault(); pl.classList.remove('drop-files'); const fl = [...((e.dataTransfer && e.dataTransfer.files) || [])].map((f) => f.path).filter(Boolean); if (fl.length) importFiles(fl); else status('Drop .ffx presets or a uitoolkit .json export here', 'err'); });
      $('#pDir', v).addEventListener('click', openPresetFolder);
      $('#pNewF', v)?.addEventListener('click', () => nameNew({ type: 'folder', id: uid(), name: '' }, `Folder ${L.items.filter((x) => x.type === 'folder').length + 1}`));
      $$('.crumb[data-to]', v).forEach((c) => c.addEventListener('click', () => { pFolder = null; render(); }));
      $$('.pi2', v).forEach((el) => {
        const id = el.dataset.id;
        let clickT = 0; // single click: open / apply · double click on the name: rename
        el.addEventListener('click', (e) => {
          if (document.body.classList.contains('dragging') || e.target.closest('input')) return;
          if (e.target.closest('.x')) return deleteItem(e.target.closest('.x'), id);
          if (e.target.closest('.ae')) { const f = findItem(id); if (f) presetToAE(f.it, el); return; }
          clearTimeout(clickT);
          if (e.detail > 1) return;
          clickT = setTimeout(() => { const f = findItem(id); if (!f) return; if (f.it.type === 'folder') { pFolder = id; render(); } else applyPreset(f.it, el); }, 230);
        });
        el.addEventListener('dblclick', (e) => { clearTimeout(clickT); if (e.target.closest('.nm')) renameItem(el, id); });
      });
      bindDrag(v);
    },
  };

  Presets.options = function (btn) {
    openPop(btn, `<div class="ph cap">Applying</div>${opt('fit', 'Fit the animation to the layer', pState.fit, 'The keyframes keep their place and their curves, stretched or squeezed to the length of the layer they go on. Off: they start at the playhead, at their own speed')}<hr><div class="ph cap">Library</div>${opt('copyMedia', 'Keep a copy of the media', pState.copyMedia, 'Saved layers and precomps keep their videos, images and sounds in the uitoolkit folder: they still work when the project or the files are gone (up to 4 GB a preset)')}`, (p2) => bindOpts(p2, pState, () => store.set('presetsOpt', pState)));
  };

  // ═════════════ PASTE IMAGE: copy an image anywhere (Google: right-click › Copy image), click, it's in the comp
  // The panel can't read the clipboard on its own, so it asks the system: PowerShell on Windows, AppleScript on Mac.
  // PNG data is kept as is, so transparency stays. A copied image link is downloaded.
  function pastesDir() {
    const path = nreq('path'), fs = nreq('fs'), os = nreq('os');
    const docs = path.join(os.homedir(), 'Downloads'), a = path.join(docs, 'uitoolkit'), b = path.join(a, 'Pasted images');
    [docs, a, b].forEach((d) => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });
    return b;
  }
  const stamp = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; };
  function readClipboard(out) {
    const cp = nreq('child_process');
    return new Promise((resolve) => {
      if (IS_MAC) {
        const tiff = out.replace(/\.png$/, '.tiff');
        const script = [
          'try', 'set d to the clipboard as «class PNGf»', 'set k to "png"', 'on error', 'try', 'set d to the clipboard as «class TIFF»', 'set k to "tiff"', 'on error',
          'try', 'set f to the clipboard as «class furl»', 'return "file:" & POSIX path of f', 'end try',
          'try', 'return "text:" & (the clipboard as text)', 'end try', 'return "none"', 'end try', 'end try',
          `if k is "png" then set p to POSIX file "${out}"`, `if k is "tiff" then set p to POSIX file "${tiff}"`,
          'set fh to open for access p with write permission', 'set eof fh to 0', 'write d to fh', 'close access fh', 'return k',
        ];
        const args = []; script.forEach((l) => args.push('-e', l));
        cp.execFile('/usr/bin/osascript', args, { maxBuffer: 1 << 22 }, (err, so) => {
          const r = String(so || '').trim();
          if (r === 'tiff') return cp.execFile('/usr/bin/sips', ['-s', 'format', 'png', tiff, '--out', out], () => { try { nreq('fs').unlinkSync(tiff); } catch { /* temp */ } resolve('png'); });
          resolve(err && !r ? 'none' : r);
        });
      } else {
        const ps = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $out = '${out.replace(/'/g, "''")}';
$d = [System.Windows.Forms.Clipboard]::GetDataObject();
if ($d -and $d.GetDataPresent('PNG')) { $s = $d.GetData('PNG'); $f = [IO.File]::Create($out); $s.Position = 0; $s.CopyTo($f); $f.Close(); 'png'; exit }
if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) { 'file:' + [System.Windows.Forms.Clipboard]::GetFileDropList()[0]; exit }
$img = [System.Windows.Forms.Clipboard]::GetImage(); if ($img) { $img.Save($out, [System.Drawing.Imaging.ImageFormat]::Png); 'png'; exit }
if ($d -and $d.GetDataPresent('HTML Format')) { $h = [string]$d.GetData('HTML Format'); if ($h -match '<img[^>]+src="(https?://[^"]+)"') { 'url:' + ($matches[1] -replace '&amp;', '&'); exit } }
if ([System.Windows.Forms.Clipboard]::ContainsText()) { 'text:' + [System.Windows.Forms.Clipboard]::GetText(); exit }
'none'`;
        cp.execFile('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, maxBuffer: 1 << 22 }, (err, so) => resolve(String(so || '').trim() || 'none'));
      }
    });
  }
  const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|tiff?|psd|ai|svg|tga|exr)$/i;
  // a picture the host can't read (WebP, GIF, SVG, AVIF, or a PNG that is really something else) becomes a real PNG,
  // drawn by the panel's own browser
  function toPng(file) {
    return new Promise((resolve) => {
      const fs = nreq('fs'), img = new Image();
      let ok = false;
      img.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = img.naturalWidth || 1; c.height = img.naturalHeight || 1;
          c.getContext('2d').drawImage(img, 0, 0);
          const out = file.replace(/\.[^.\\/]+$/, '') + '-png.png';
          fs.writeFileSync(out, Buffer.from(c.toDataURL('image/png').split(',')[1], 'base64')); ok = true; resolve(out);
        } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      setTimeout(() => { if (!ok) resolve(null); }, 15000);
      try { img.src = `data:${/\.svg$/i.test(file) ? 'image/svg+xml' : 'image/png'};base64,` + fs.readFileSync(file).toString('base64'); } catch { resolve(null); }
    });
  }
  const pngSig = (file) => { try { const b = Buffer.alloc(8); const fd = nreq('fs').openSync(file, 'r'); nreq('fs').readSync(fd, b, 0, 8, 0); nreq('fs').closeSync(fd); return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47; } catch { return false; } };
  const jpgSig = (file) => { try { const b = Buffer.alloc(3); const fd = nreq('fs').openSync(file, 'r'); nreq('fs').readSync(fd, b, 0, 3, 0); nreq('fs').closeSync(fd); return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff; } catch { return false; } };
  async function importPicture(btn, file, msg) {
    if (/\.(webp|gif|svg|avif|heic|ico)$/i.test(file) || (/\.png$/i.test(file) && !pngSig(file)) || (/\.jpe?g$/i.test(file) && !jpgSig(file))) { const p = await toPng(file); if (p) file = p; }
    const r = await host('nt_importImage', file);
    if (r && !r.ok && (r.error === 'IMPORT_FAIL' || /parameter 1|correct type/i.test(String(r.error))) && IMG_EXT.test(file)) {
      const p = await toPng(file); if (p) return run(btn, host('nt_importImage', p), msg);
    }
    return run(btn, Promise.resolve(r), msg);
  }
  async function pasteImage(btn) {
    if (!NODE) { flash(btn, true); return status('Image pasted in the comp (preview)', 'done', true); }
    remember('paste:image');
    const fs = nreq('fs'), path = nreq('path');
    let out = path.join(pastesDir(), `paste-${stamp()}.png`), file = null;
    status('Reading the clipboard…');
    const r = await readClipboard(out);
    if (r === 'png' && fs.existsSync(out)) file = out;
    else if (r.startsWith('file:')) { const f = r.slice(5).trim(); if (IMG_EXT.test(f) || /\.(mp4|mov)$/i.test(f)) file = f; }
    else if (r.startsWith('text:')) {
      const t = r.slice(5).trim();
      if (/^data:image\/(png|jpe?g|gif|webp);base64,/.test(t)) { const ext = t.match(/^data:image\/(\w+)/)[1].replace('jpeg', 'jpg'); out = out.replace(/\.png$/, '.' + ext); fs.writeFileSync(out, Buffer.from(t.split(',')[1], 'base64')); file = out; }
      else if (/^https?:\/\/\S+$/.test(t)) {
        status('Downloading the image…');
        try { const tmp = out.replace(/\.png$/, '.download'); await download(t, tmp, null, {}); const ext = (t.split('?')[0].match(/\.(png|jpe?g|gif|webp)$/i) || [0, 'png'])[1].toLowerCase(); out = out.replace(/\.png$/, '.' + ext); fs.renameSync(tmp, out); file = out; } catch (e) { flash(btn, false); return status('Couldn’t download this link: copy the image itself (right-click › Copy image)', 'err'); }
      }
    }
    if (!file) { flash(btn, false); return status('No image in the clipboard · On Google: right-click the image › Copy image, then click again', 'err'); }
    if (/\.(mp4|mov)$/i.test(file)) return run(btn, host('nt_importImage', file), (x) => `Image pasted · ${x.w}×${x.h}${x.scaled ? `, scaled to ${x.scaled}% to fit` : ''} · saved in Downloads/uitoolkit`);
    return importPicture(btn, file, (x) => `Image pasted · ${x.w}×${x.h}${x.scaled ? `, scaled to ${x.scaled}% to fit` : ''} · saved in Downloads/uitoolkit`);
  }
  // Ctrl/Cmd+V while the panel has focus: the image comes straight from the browser's paste data
  document.addEventListener('paste', (e) => {
    if (!ctx.comp || e.target.closest && e.target.closest('input,textarea')) return;
    const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((x) => x.type && x.type.startsWith('image/'));
    if (!item || !NODE) return;
    e.preventDefault();
    const blob = item.getAsFile(), rd = new FileReader();
    rd.onload = () => { const ext = ((item.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'png'); const out = nreq('path').join(pastesDir(), `paste-${stamp()}.${ext}`); nreq('fs').writeFileSync(out, Buffer.from(rd.result)); importPicture(null, out, (x) => `Image pasted · ${x.w}×${x.h}`); };
    rd.readAsArrayBuffer(blob);
  });

  // ═════════════ FROM A LINK: paste a TikTok, YouTube, Instagram, Pinterest, X… link, the video lands in the comp
  // The download is done by yt-dlp (free and open source, github.com/yt-dlp/yt-dlp). It isn't shipped in the zip:
  // it's fetched the first time into the uitoolkit folder and updated once a day, since those sites change often.
  // The panel's FFmpeg joins picture and sound into an MP4 After Effects can read (H.264 first).
  const lnk = store.get('link', { audio: false }); if (lnk.fix === undefined) lnk.fix = true;
  let linkBusy = false;
  function nlDir(sub) {
    const path = nreq('path'), fs = nreq('fs'), os = nreq('os');
    const base = IS_MAC ? path.join(os.homedir(), 'Library', 'Application Support') : (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'));
    const a = path.join(base, 'uitoolkit'), d = path.join(a, sub);
    [a, d].forEach((x) => { if (!fs.existsSync(x)) fs.mkdirSync(x, { recursive: true }); });
    return d;
  }
  function downloadsDir() {
    const path = nreq('path'), fs = nreq('fs'), os = nreq('os');
    const docs = path.join(os.homedir(), 'Downloads'), a = path.join(docs, 'uitoolkit'), b = path.join(a, 'From links');
    [docs, a, b].forEach((d) => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });
    return b;
  }
  const ytdlpPath = () => nreq('path').join(nlDir('tools'), IS_MAC ? 'yt-dlp' : 'yt-dlp.exe');
  function spawnOut(cmd, args, onLine, tries = 0) {
    return new Promise((resolve, reject) => {
      const again = (e) => { if (/EBUSY|ETXTBSY/.test(String(e && (e.code || e.message))) && tries < 6) setTimeout(() => spawnOut(cmd, args, onLine, tries + 1).then(resolve, reject), 1500); else reject(e); };
      let p; try { p = nreq('child_process').spawn(cmd, args, { windowsHide: true }); } catch (e) { return again(e); }
      let out = '', err = '', buf = '';
      const feed = (c) => { buf += String(c); const ls = buf.split(/\r?\n|\r/); buf = ls.pop(); ls.forEach((l) => { out += l + '\n'; if (onLine) onLine(l); }); };
      p.stdout.on('data', feed); p.stderr.on('data', (c) => { err = (err + c).slice(-4000); feed(c); });
      p.on('error', again);
      p.on('close', (code) => { if (buf) { out += buf; if (onLine) onLine(buf); } resolve({ code, out, err }); });
    });
  }
  async function ensureYtdlp() {
    const fs = nreq('fs'), bin = ytdlpPath();
    if (!fs.existsSync(bin) || fs.statSync(bin).size < 1e6) {
      status('Getting the video downloader (only once)…');
      await downloadAny(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${IS_MAC ? 'yt-dlp_macos' : 'yt-dlp.exe'}`, bin, (g, t) => status(`Getting the video downloader (only once) · ${t ? Math.round((g / t) * 100) : Math.round(g / 1e6)}${t ? '%' : ' MB'}`), {}, 18e6);
      if (IS_MAC) { try { fs.chmodSync(bin, 0o755); } catch { /* fine */ } }
      store.set('ytdlpUpd', Date.now());
    } else if (Date.now() - store.get('ytdlpUpd', 0) > 24 * 3600e3) {
      status('Checking the video downloader…');
      try { await Promise.race([spawnOut(bin, ['-U']), new Promise((r) => setTimeout(r, 40000))]); } catch { /* offline: the current one is used */ }
      store.set('ytdlpUpd', Date.now());
    }
    return bin;
  }
  function linkError(t) {
    if (/Sign in to confirm|confirm you.re not a bot|cookies/i.test(t)) return 'YouTube asks to sign in for this video: try another link, or download it yourself and drop it in After Effects';
    if (/Unsupported URL|is not a valid URL|No video formats|no video could be found|HTTP Error 404/i.test(t)) return 'This site isn’t supported, or the link is wrong';
    if (/Private video|is private|login required|log in to|members-only|age-restricted|age restricted/i.test(t)) return 'This video is private or needs an account';
    if (/getaddrinfo|Failed to resolve|timed out|Connection|EACCES|Network/i.test(t)) return 'No connection to the site';
    const why = String(t || '').split('\n').map((l) => l.trim()).filter((l) => /^ERROR:/.test(l)).pop();
    return why ? `The download failed · ${why.replace(/^ERROR:\s*(\[[^\]]*\]\s*)?/, '').slice(0, 160)}` : 'The download failed';
  }
  // YouTube needs a JavaScript program next to the downloader now (Deno, free and open source, deno.com): fetched
  // once into the uitoolkit folder the first time a YouTube link is imported
  const denoPath = () => nreq('path').join(nlDir('tools'), IS_MAC ? 'deno' : 'deno.exe');
  async function ensureDeno() {
    const fs = nreq('fs'), path = nreq('path'), bin = denoPath();
    if (fs.existsSync(bin) && fs.statSync(bin).size > 1e6) return bin;
    const name = IS_MAC ? (process.arch === 'arm64' ? 'deno-aarch64-apple-darwin.zip' : 'deno-x86_64-apple-darwin.zip') : 'deno-x86_64-pc-windows-msvc.zip';
    const zip = path.join(nlDir('tools'), name);
    status('Getting the YouTube helper (only once)…');
    await downloadAny(`https://github.com/denoland/deno/releases/latest/download/${name}`, zip, (g, t) => status(`Getting the YouTube helper (only once) · ${t ? Math.round((g / t) * 100) : Math.round(g / 1e6)}${t ? '%' : ' MB'}`), {}, 45e6);
    const dir = nlDir('tools');
    const ways = IS_MAC ? [['/usr/bin/ditto', ['-x', '-k', zip, dir]], ['/usr/bin/unzip', ['-o', zip, '-d', dir]]]
      : [[(process.env.SystemRoot || 'C:\\Windows') + '\\System32\\tar.exe', ['-xf', zip, '-C', dir]], ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -Force -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}'`]]];
    for (const [cmd, args] of ways) { try { const r = await spawnOut(cmd, args); if (r.code === 0 && fs.existsSync(bin)) break; } catch { /* next way */ } }
    try { fs.unlinkSync(zip); } catch { /* fine */ }
    if (IS_MAC) { try { fs.chmodSync(bin, 0o755); } catch { /* fine */ } }
    return fs.existsSync(bin) ? bin : null;
  }
  // a Pinterest picture pin: the page names its full-size image (og:image); it is saved next to the videos
  async function pinterestImage(url) {
    const fs = nreq('fs'), path = nreq('path'), tmp = path.join(downloadsDir(), `pin-${stamp()}.html`);
    await downloadAny(url, tmp, null, {});
    const html = fs.readFileSync(tmp, 'utf8'); try { fs.unlinkSync(tmp); } catch { /* fine */ }
    const m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/"(https:\/\/i\.pinimg\.com\/originals\/[^"]+)"/);
    if (!m) return null;
    const src = m[1].replace(/\/(236x|474x|564x|736x)\//, '/originals/'), ext = (src.split('?')[0].match(/\.(jpe?g|png|gif|webp)$/i) || [0, 'jpg'])[1].toLowerCase();
    const out = path.join(downloadsDir(), `pinterest_${stamp()}.${ext}`);
    try { await downloadAny(src, out, null, {}); } catch { await downloadAny(m[1], out, null, {}); }
    return out;
  }
  // Videos from TikTok, Instagram or YouTube often change their frame rate along the way (variable frame rate),
  // or use a codec editing apps read badly: After Effects then shows glitches at random places, even in the export.
  // They are re-encoded once at a constant frame rate (H.264 by the system's own encoder, else ProRes).
  async function smoothVideo(file) {
    const ff = binPath('ffmpeg'); if (!ff || lnk.fix === false) return file;
    const fs = nreq('fs'), info = ppProbe(file);
    if (!info.w || !info.h) return file; // no picture (sound only, image)
    const STD = [[23.976, '24000/1001'], [24, '24'], [25, '25'], [29.97, '30000/1001'], [30, '30'], [50, '50'], [59.94, '60000/1001'], [60, '60']];
    const want = info.fps > 0 ? info.fps : 30, [fps, rate] = STD.reduce((a, b) => (Math.abs(b[0] - want) < Math.abs(a[0] - want) ? b : a), STD[4]);
    const base = file.replace(/\.[^.\\/]+$/, ''), tmp = `${base}_uitoolkit_tmp.mp4`, tmpMov = `${base}_uitoolkit_tmp.mov`;
    const kbps = Math.round(Math.min(40000, Math.max(6000, (info.w * info.h * fps * 0.2) / 1000)));
    const onLine = (l) => { const m = /time=(\d+):(\d+):([\d.]+)/.exec(l); if (m && info.dur > 0) status(`Making the video smooth for editing · ${Math.min(99, Math.round(((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / info.dur) * 100))}%`); };
    const common = ['-hide_banner', '-y', '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-vf', `fps=${rate}`, '-r', rate];
    const tries = [
      [...common, ...(IS_MAC ? ['-c:v', 'h264_videotoolbox', '-allow_sw', '1'] : ['-c:v', 'h264_mf', '-pix_fmt', 'nv12']), '-b:v', `${kbps}k`, '-g', String(Math.round(fps)), '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', tmp],
      [...common, '-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le', '-c:a', 'pcm_s16le', '-ar', '48000', tmpMov],
    ];
    status('Making the video smooth for editing…');
    for (const args of tries) {
      const out = args[args.length - 1];
      try {
        const r = await spawnOut(ff, args, onLine);
        if (r.code === 0 && fs.existsSync(out) && fs.statSync(out).size > 1000) {
          const final = base + (out === tmpMov ? '.mov' : '.mp4');
          try { fs.unlinkSync(file); } catch { /* still in use: keep it */ }
          try { if (fs.existsSync(final)) fs.unlinkSync(final); fs.renameSync(out, final); return final; } catch { return out; }
        }
      } catch { /* next way */ }
      try { if (fs.existsSync(out)) fs.unlinkSync(out); } catch { /* fine */ }
    }
    return file; // could not convert: the original is imported as it is
  }
  async function importLink(url, btn) {
    if (!NODE) { flash(btn, true); return status('Imported in the comp (preview)', 'done', true); }
    url = String(url || '').trim();
    if (!/^https?:\/\/\S+\.\S+/.test(url)) { flash(btn, false); return status('Paste a link first', 'err'); }
    if (linkBusy) return status('A download is already running', 'err');
    linkBusy = true; remember('create:link');
    try {
      const fs = nreq('fs'), bin = await ensureYtdlp(), ff = binPath('ffmpeg');
      const args = ['--no-playlist', '--newline', '--progress', '--no-simulate', '--print', 'after_move:filepath', '--restrict-filenames', '--no-mtime', '--no-part',
        '-P', downloadsDir(), '-o', '%(extractor)s_%(title).50B_%(id)s.%(ext)s'];
      if (ff) args.push('--ffmpeg-location', ff);
      if (/(^|\.|\/\/)(youtube\.com|youtu\.be)\//i.test(url)) { try { const dn = await ensureDeno(); if (dn) args.push('--js-runtimes', `deno:${dn}`); } catch { /* without it: fewer formats */ } }
      if (lnk.audio) args.push('-f', 'ba/b', '-x', '--audio-format', 'wav');
      else if (ff) args.push('-f', 'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b', '-S', 'vcodec:h264,res:1080,acodec:m4a', '--merge-output-format', 'mp4');
      else args.push('-f', 'b[ext=mp4]/b');
      args.push(url);
      status('Downloading the video…');
      const run1 = () => spawnOut(bin, args, (l) => { const m = l.match(/\[download\]\s+([\d.]+)%/); if (m) status(`Downloading the video · ${Math.round(Number(m[1]))}%`); else if (/\[(Merger|ExtractAudio|VideoConvertor)\]/.test(l)) status('Converting…'); });
      let r = await run1();
      // Pinterest: video pins come through yt-dlp, picture pins are read from the pin page itself
      if (r.code !== 0 && /pinterest\.|pin\.it\//i.test(url) && !lnk.audio) {
        const img = await pinterestImage(url).catch(() => null);
        if (img) {
          const x = await host('nt_importMedia', img); flash(btn, !!(x && x.ok));
          if (!x || !x.ok) return status(ERR[x && x.error] || (x && x.error) || 'Something went wrong', 'err');
          return status(`${x.newComp ? 'Imported in a new comp' : 'Imported in the comp'} · saved in Downloads/uitoolkit`, 'done', true);
        }
      }
      if (r.code !== 0 && !/private|Unsupported URL/i.test(r.err)) { status('Updating the video downloader…'); try { await spawnOut(bin, ['-U']); } catch { /* keep going */ } store.set('ytdlpUpd', Date.now()); r = await run1(); }
      let file = r.out.split('\n').map((l) => l.trim()).reverse().find((l) => l && !/^\[/.test(l) && fs.existsSync(l));
      if (r.code !== 0 || !file) throw new Error(linkError(r.err + r.out));
      if (!lnk.audio) file = await smoothVideo(file);
      const x = await host('nt_importMedia', file);
      flash(btn, !!(x && x.ok));
      if (!x || !x.ok) return status(ERR[x && x.error] || (x && x.error) || 'Something went wrong', 'err');
      status(`${x.newComp ? 'Imported in a new comp' : 'Imported in the comp'} · saved in Downloads/uitoolkit`, 'done', true);
    } catch (e) {
      flash(btn, false); status(e.message, 'err');
    } finally { linkBusy = false; }
  }
  function linkPicker(btn) {
    openPop(btn, `<div class="ph cap">Import from a link</div>
      <div class="field"><input class="in" id="oLink" placeholder="TikTok, YouTube, Instagram, Pinterest, X… link" spellcheck="false"></div>
      ${opt('audio', 'Sound only', lnk.audio, 'WAV, for music and sound design')}${opt('fix', 'Smooth for editing', lnk.fix !== false, 'Constant frame rate: no glitches in the comp or in the export')}
      <div class="field"><button class="b main" id="oLinkGo" style="width:100%">${ICON.link}<span class="lbl">Import</span></button></div>
      <div class="field" style="font-size:11px;line-height:1.45;opacity:.72">Only import videos you’re allowed to use: your own, free to use, or with the creator’s OK. Downloading from YouTube or TikTok can go against their terms.</div>`, (p) => {
      const inp = $('#oLink', p);
      bindOpts(p, lnk, () => store.set('link', lnk));
      const go = () => { const v = inp.value; closePop(); importLink(v, btn); };
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
      $('#oLinkGo', p).addEventListener('click', go);
      setTimeout(() => inp.focus(), 30);
      if (NODE) readClipboard(nreq('path').join(pastesDir(), `clip-${stamp()}.png`)).then((r) => { if (r && r.startsWith('text:') && !inp.value) { const t = r.slice(5).trim(); if (/^https?:\/\/\S+$/.test(t)) { inp.value = t; inp.select(); } } }).catch(() => {});
    });
  }

  // ═════════════ LAYERS
  const lState = store.get('layers', { trim: true, scope: 'selected', tags: true, deleteItem: false });
  Object.assign(lState, { dupMode: lState.dupMode || 'new', dupDeep: lState.dupDeep !== false, seqOrder: lState.seqV2 ? lState.seqOrder : 'bottom', seqV2: true, seqStart: lState.seqStart || 'first', seqGap: lState.seqGap || 0 });
  const ANCHORS = [[0, 0, 'top left'], [0.5, 0, 'top'], [1, 0, 'top right'], [0, 0.5, 'left'], [0.5, 0.5, 'center'], [1, 0.5, 'right'], [0, 1, 'bottom left'], [0.5, 1, 'bottom'], [1, 1, 'bottom right']];
  const doAnchor = (x, y, btn) => (remember(`anchor:${x},${y}`), run(btn, host('nt_anchor', x, y), (r) => `Anchor moved · ${plural(r.count, 'layer')}${r.skipped ? ` (${r.skipped} skipped)` : ''}`));
  const precompRun = (btn, each) => run(btn, host('nt_precompose', '', lState.trim, each), (r) => (r.count > 1 ? `${plural(r.count, 'precomp')} created, one per layer` : `Precomposed as “${r.name}”`));
  // Several layers selected: together in one precomp, or each layer in its own (asked once, then remembered; Options to change)
  function doPrecomp(btn) {
    remember('precomp');
    const n = ctx.selected || 0;
    if (n < 2 || lState.preMode || !btn) return precompRun(btn, n > 1 && lState.preMode === 'each');
    openPop(btn, `<div class="ph cap">Precompose ${plural(n, 'layer')}</div>
      <div class="field"><button class="b main" id="oPreEach" style="width:100%">${ICON.precomp}<span class="lbl">Each layer on its own</span></button></div>
      <div class="field"><button class="b" id="oPreOne" style="width:100%">${ICON.precomp}<span class="lbl">All together</span></button></div>
      ${opt('rem', 'Remember my choice', true, 'Change it in the Layers options')}`, (p) => {
      let rem = true;
      $('[data-opt="rem"]', p).addEventListener('click', (e) => { rem = !rem; e.currentTarget.classList.toggle('on', rem); });
      const go = (mode) => { if (rem) { lState.preMode = mode; store.set('layers', lState); } closePop(); precompRun(btn, mode === 'each'); };
      $('#oPreEach', p).addEventListener('click', () => go('each'));
      $('#oPreOne', p).addEventListener('click', () => go('one'));
    });
  }
  const doDecomp = (btn) => (remember('decomp'), run(btn, host('nt_decompose', lState.deleteItem), (r) => `${plural(r.count, 'layer')} back in the comp${r.comps > 1 ? ` from ${r.comps} precomps` : ''}${r.lost.length ? ` · not kept: ${r.lost.join(', ')}` : ''}`));
  const doDuplicate = (btn) => (remember('dupcomp'), run(btn, host('nt_dupPrecomp', lState.dupMode, lState.dupDeep), (r) => `${r.count === 1 ? `“${r.names[0]}” created` : `${plural(r.count, 'precomp')} duplicated`} · independent from the original${r.comps > r.count ? ` (+${r.comps - r.count} nested)` : ''}`));
  const FLIP = { bottom: 'stack', stack: 'bottom', selection: 'selection-rev', 'selection-rev': 'selection' };
  const ORDER_NAME = { bottom: 'bottom layer first', stack: 'top layer first', selection: 'click order', 'selection-rev': 'reverse click order' };
  const doInvert = (btn) => { lState.seqOrder = FLIP[lState.seqOrder] || 'stack'; store.set('layers', lState); remember('invert'); return run(btn, host('nt_sequence', lState.seqOrder, lState.seqStart, Number(lState.seqGap) || 0), (r) => `Order inverted · ${plural(r.count, 'clip')}, ${ORDER_NAME[lState.seqOrder]}`); };
  const doSequence = (btn) => (remember('sequence'), run(btn, host('nt_sequence', lState.seqOrder, lState.seqStart, Number(lState.seqGap) || 0), (r) => `${plural(r.count, 'clip')} in sequence${Number(lState.seqGap) ? ` · ${Math.abs(lState.seqGap)} frame${Math.abs(lState.seqGap) === 1 ? '' : 's'} ${lState.seqGap > 0 ? 'gap' : 'overlap'}` : ''}`));
  const doRename = (btn, scope = lState.scope) => (remember('rename:' + scope), run(btn, host('nt_rename', scope, lState.tags), (r) => `${plural(r.count, 'layer')} renamed`));
  const layersHTML = () => `<div class="row" style="align-items:stretch">
        <div class="anchor needs-comp" title="Anchor point · The layer doesn’t move, even when scaled or rotated">${ANCHORS.map(([x, y, n]) => `<button data-x="${x}" data-y="${y}" title="Anchor: ${n}"><i></i></button>`).join('')}</div>
        <div class="bgrid">
          <button class="b needs-comp" id="lPre" title="Precompose · Selected layers go into a new comp, trimmed to their length. Several layers: all together or each on its own">${ICON.precomp}<span class="lbl">Precomp</span></button>
          <button class="b needs-comp" id="lPreEach" title="Precomp each layer · Every selected layer goes into its own precomp, trimmed to its length">${ICON.precompEach}<span class="lbl">Each</span></button>
          <button class="b needs-comp" id="lDec" title="Decompose · Brings a precomp’s layers back into this comp, timing kept. Works on several precomps at once">${ICON.decomp}<span class="lbl">Decomp</span></button>
          <button class="b needs-comp" id="lDup" title="Duplicate · An independent copy of the selected precomp. Editing inside it never changes the original">${ICON.dup}<span class="lbl">Duplicate</span></button>
          <button class="b needs-comp" id="lRen" title="Rename · By type and content: “TXT – Title”, “VID – Clip 04”…">${ICON.rename}<span class="lbl">Rename</span></button>
          <button class="b needs-comp" id="lSeq" title="Sequence · Selected clips one after another. The bottom layer comes first (left), the top layer last (right)">${ICON.seq}<span class="lbl">Sequence</span></button>
          <button class="b needs-comp" id="lInv" title="Invert · Flips the order of the sequence: the first clip becomes the last">${ICON.invert}<span class="lbl">Invert</span></button>
        </div></div>`;
  function bindLayers(v) {
    $$('.anchor button', v).forEach((b) => b.addEventListener('click', () => doAnchor(Number(b.dataset.x), Number(b.dataset.y), b)));
    $('#lPre', v).addEventListener('click', (e) => doPrecomp(e.currentTarget));
    $('#lPreEach', v).addEventListener('click', (e) => (remember('precomp:each'), precompRun(e.currentTarget, true)));
    $('#lDec', v).addEventListener('click', (e) => doDecomp(e.currentTarget));
    $('#lDup', v).addEventListener('click', (e) => doDuplicate(e.currentTarget));
    $('#lSeq', v).addEventListener('click', (e) => doSequence(e.currentTarget));
    $('#lInv', v).addEventListener('click', (e) => doInvert(e.currentTarget));
    $('#lRen', v).addEventListener('click', (e) => doRename(e.currentTarget));
  }
  const layersOptions = () => `<div class="ph cap">Sequence</div>${opt('seqOrder=bottom', 'Bottom layer first', lState.seqOrder === 'bottom', 'The top layer ends up last, on the right', true)}${opt('seqOrder=stack', 'Top layer first', lState.seqOrder === 'stack', '', true)}${opt('seqOrder=selection', 'Click order', lState.seqOrder === 'selection', 'The first clip you selected plays first', true)}
        ${opt('seqStart=first', 'Start at the first clip', lState.seqStart === 'first', '', true)}${opt('seqStart=playhead', 'Start at the playhead', lState.seqStart === 'playhead', '', true)}
        <div class="field row"><span class="k grow">Gap between clips</span><input class="in" id="oGap" type="number" step="1" value="${Number(lState.seqGap) || 0}" style="width:64px;text-align:right"><span class="num" style="min-width:0">fr</span></div>
        <div class="ph" style="color:var(--dim);font-size:10px;padding-top:0">Negative = overlap, for crossfades.</div>
        <hr><div class="ph cap">Duplicate precomp</div>${opt('dupMode=new', 'New layer above', lState.dupMode === 'new', 'The original layer stays as it is', true)}${opt('dupMode=unique', 'Make this layer independent', lState.dupMode === 'unique', 'The selected layer switches to the copy', true)}${opt('dupDeep', 'Copy nested precomps too', lState.dupDeep, 'Otherwise precomps inside stay shared')}
        <hr><div class="ph cap">Precompose</div>${opt('trim', 'Trim to the layers', lState.trim, 'The precomp starts and ends with them')}
        ${opt('preMode=each', 'Several layers: each on its own', lState.preMode === 'each', 'One precomp per selected layer', true)}${opt('preMode=one', 'Several layers: all together', lState.preMode === 'one', 'One precomp holding them all', true)}${opt('preMode=', 'Several layers: ask me', !lState.preMode, '', true)}
        <hr><div class="ph cap">Decompose</div>${opt('deleteItem', 'Delete the precomp from the project', lState.deleteItem, 'Only if it isn’t used anywhere else')}
        <hr><div class="ph cap">Rename</div>${opt('scope=selected', 'Selected layers', lState.scope === 'selected', '', true)}${opt('scope=all', 'Whole composition', lState.scope === 'all', '', true)}${opt('tags', 'Type tags', lState.tags, 'TXT – , VID – , ADJ – …')}`;
  function bindLayersOptions(p) {
    bindOpts(p, lState, () => store.set('layers', lState));
    const g = $('#oGap', p); g.addEventListener('keydown', (e) => e.stopPropagation());
    g.addEventListener('input', () => { lState.seqGap = Math.round(Number(g.value) || 0); store.set('layers', lState); });
  }

  // ═════════════ BAD FRAMES: glitched frames from Twixtor, optical flow, warp… found and replaced or removed
  const dState = store.get('dead', { mode: 'blend', sens: 50 }); if (dState.edges === undefined) dState.edges = true;
  let dScan = null; // { index, layer, start, fd, fps, n, G: Uint8Array (96×54 gray per frame), found: [] }
  const DW = 160, DH = 90, DPX = DW * DH;
  function diffOf(G, a, b) { let s = 0; const oa = a * DPX, ob = b * DPX; for (let k = 0; k < DPX; k += 2) s += Math.abs(G[oa + k] - G[ob + k]); return s / (DPX / 2) / 255; }
  // a frame is bad when it is far from both neighbours while the neighbours are close to each other
  // (a cut or a flash of the real footage changes on one side only). Runs of two frames are checked too.
  function findBad(G, n, sens) {
    const k = 6 - sens * 0.045, abs = 0.02 - sens * 0.00015, eps = 0.004, bad = new Set();
    const d = (a, b) => diffOf(G, a, b);
    for (let i = 1; i < n - 1; i++) {
      const p = d(i - 1, i), q = d(i, i + 1), s = d(i - 1, i + 1), m = Math.min(p, q);
      if (m > abs && m / (s + eps) > k) bad.add(i);
    }
    for (let i = 1; i < n - 2; i++) {
      if (bad.has(i) || bad.has(i + 1)) continue;
      const p = d(i - 1, i), q = d(i + 1, i + 2), s = d(i - 1, i + 2), inner = d(i, i + 1), m = Math.min(p, q);
      if (m > abs && m / (s + eps) > k && inner < Math.max(p, q) * 1.5) { bad.add(i); bad.add(i + 1); }
    }
    // ghost frames: a mix of the two frames around it (odd frame blending). A real frame shows each moving
    // edge once; a blended one is close to the average of its neighbours while being far from each of them.
    const norm = (i) => { const o = i * DPX; let sm = 0, s2 = 0; for (let k = 0; k < DPX; k += 2) { sm += G[o + k]; s2 += G[o + k] * G[o + k]; } const c = DPX / 2, mu = sm / c, sd = Math.sqrt(Math.max(1, s2 / c - mu * mu)); return [mu, sd]; };
    const nz = []; for (let i = 0; i < n; i++) nz.push(norm(i));
    const nv = (i, k) => (G[i * DPX + k] - nz[i][0]) / nz[i][1];
    for (let i = 1; i < n - 1; i++) {
      if (bad.has(i)) continue;
      let p = 0, q = 0, mix = 0; const c = DPX / 2;
      for (let k = 0; k < DPX; k += 2) { const a = nv(i - 1, k), x = nv(i, k), b = nv(i + 1, k); p += Math.abs(x - a); q += Math.abs(b - x); mix += Math.abs(x - (a + b) / 2); }
      p /= c; q /= c; mix /= c;
      const m = Math.min(p, q); // in units of the frame's contrast
      if (m < 0.12 - sens * 0.0006) continue;
      if (mix < m * (0.18 + sens * 0.0022)) bad.add(i);
    }
    // double images: a frame whose edges are much softer than the frames around it (two copies at half
    // strength each) is a blend gone wrong. Sharpness = mean squared gradient / mean gradient.
    const sharp = []; for (let i = 0; i < n; i++) sharp.push(sharpness(G, i));
    const sk = 0.8 + sens * 0.0012;
    for (let i = 1; i < n - 1; i++) {
      if (bad.has(i)) continue;
      const around = [i - 2, i - 1, i + 1, i + 2].filter((j) => j >= 0 && j < n && !bad.has(j)).map((j) => sharp[j]).sort((a, b) => a - b);
      if (!around.length) continue;
      const ref = around[Math.floor(around.length / 2)], lo = Math.min(sharp[i - 1], sharp[i + 1]);
      if (ref > 6 && sharp[i] < ref * sk && sharp[i] < lo * (sk + 0.03)) bad.add(i);
    }
    if (dState.edges) edgeBad(G, n, sens).forEach((i) => bad.add(i));
    const dup = findDup(G, n, sens); dup.forEach((i) => bad.add(i));
    const res = [...bad].sort((a, b) => a - b); res.dup = dup;
    return res;
  }
  // double images: the same picture twice in a row (or more) while the clip is moving. Twixtor, a frame
  // rate change or a stuck render repeat a frame and the motion stutters. The repeat is the bad one (the
  // first copy stays). A clip that really stands still is left alone: it needs motion on both sides.
  function findDup(G, n, sens) {
    const out = [], steps = [];
    for (let i = 0; i < n - 1; i++) steps.push(diffOf(G, i, i + 1));
    const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };
    const k = 0.12 + sens * 0.0026; // a repeat: a step below k × the motion around it (0.12 → 0.38)
    const moving = (x) => x > 0.0015;
    for (let i = 1; i < n; i++) {
      const st = steps[i - 1];
      const mb = med(steps.slice(Math.max(0, i - 9), i - 1).filter(moving)), ma = med(steps.slice(i, Math.min(n - 1, i + 8)).filter(moving));
      const ref = Math.min(mb || ma, ma || mb);
      if (ref < 0.0035 || st > ref * k) continue;
      out.push(i);
    }
    // a long freeze (5 frames or more) is wanted by the editor: left alone
    const keep = new Set(out);
    return out.filter((i) => { let a = i, b = i; while (keep.has(a - 1)) a--; while (keep.has(b + 1)) b++; return b - a < 4; });
  }
  function sharpness(G, i) {
    const o = i * DPX; let s1 = 0, s2 = 0;
    for (let y = 1; y < DH - 1; y += 1) for (let x = 1; x < DW - 1; x += 1) {
      const k = o + y * DW + x, g = Math.abs(G[k + 1] - G[k - 1]) + Math.abs(G[k + DW] - G[k - DW]);
      s1 += g; s2 += g * g;
    }
    return s1 ? s2 / s1 : 0;
  }
  // start and end of the clip: a fade to black (or white), or a few odd frames blending into another shot
  // (what Twixtor makes at the edges). Checked from each end inwards, up to 24 frames.
  function edgeBad(G, n, sens) {
    const out = [], lim = Math.min(24, Math.floor(n / 3));
    if (lim < 1) return out;
    const stat = (i) => { let s = 0, s2 = 0; const o = i * DPX; for (let k = 0; k < DPX; k += 3) { const v = G[o + k]; s += v; s2 += v * v; } const c = DPX / 3, m = s / c; return [m, Math.sqrt(Math.max(0, s2 / c - m * m))]; };
    const st = []; for (let i = 0; i < n; i++) st.push(stat(i));
    const med = (arr) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
    // each end is compared with the frames just past it (a clip can hold two shots: its own look counts)
    const refAt = (from, to) => { const r = st.slice(Math.max(0, from), Math.min(n, to)); return [med(r.map((x) => x[0])), med(r.map((x) => x[1]))]; };
    const rs = refAt(lim, lim + 6), re = refAt(n - lim - 6, n - lim);
    let mRef = rs[0], sRef = rs[1];
    const steps = []; for (let i = 0; i < n - 1; i++) steps.push(diffOf(G, i, i + 1));
    const mStep = med(steps.slice(lim, Math.max(lim + 1, n - 1 - lim))) || med(steps);
    const jumpK = 7 - sens * 0.05, faded = (i) => st[i][1] < sRef * (0.45 + sens * 0.003) || Math.abs(st[i][0] - mRef) > Math.max(40, mRef * (0.75 - sens * 0.004));
    const jumpAbs = Math.max(0.02, mStep * jumpK);
    // fades: contiguous faded frames from each end
    let a = 0; while (a < lim && faded(a)) out.push(a++);
    mRef = re[0]; sRef = re[1];
    let b = n - 1; while (b > n - 1 - lim && faded(b)) out.push(b--);
    // odd frames: the last big jump near the start (everything before it goes), the first big jump near the end
    let cut = -1; for (let i = a; i < lim; i++) if (steps[i] > jumpAbs && diffOf(G, Math.max(0, i - 1), i + 1) > jumpAbs && (i < 1 || diffOf(G, i - 1, Math.min(n - 1, i + 2)) > jumpAbs)) cut = i;
    for (let i = a; i <= cut; i++) out.push(i);
    cut = -1; for (let i = b - 1; i > n - 1 - lim - 1 && i >= 0; i--) if (steps[i] > jumpAbs && diffOf(G, Math.max(0, i - 1), i + 1) > jumpAbs && (i + 2 >= n || diffOf(G, i, i + 2) > jumpAbs)) cut = i;
    if (cut >= 0) for (let i = cut + 1; i <= b; i++) out.push(i);
    return out;
  }
  const tcOf = (f) => { if (!dScan) return ''; const t = dScan.start + f * dScan.fd, fps = Math.round(dScan.fps) || 25, tot = Math.round(t * fps), fr = tot % fps, sec = Math.floor(tot / fps); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}:${String(fr).padStart(2, '0')}`; };
  function readFrames(r) {
    return new Promise((resolve, reject) => {
      const bin = binPath('ffmpeg'); if (!bin) return reject(new Error('the frame reader is missing (reinstall the panel)'));
      const path = nreq('path'), f0 = r.files[0], seq = r.files.length > 1;
      let input;
      if (seq) { const m = /^(.*?)(\d+)(\.[^.]+)$/.exec(f0); if (!m) return reject(new Error('unexpected file names')); input = ['-start_number', String(Number(m[2])), '-i', path.join(r.dir, `${m[1]}%0${m[2].length}d${m[3]}`)]; }
      else input = ['-i', path.join(r.dir, f0)];
      nreq('child_process').execFile(bin, ['-nostdin', '-hide_banner', '-loglevel', 'error', ...input, '-vf', `scale=${DW}:${DH}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 1 << 30, windowsHide: true }, (err, out, errOut) => {
        if (err || !out || out.length < DPX * 3) return reject(new Error(String(errOut || (err && err.message) || 'no frames').trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ')));
        resolve(new Uint8Array(out.buffer, out.byteOffset, out.length));
      });
    });
  }
  // PNG frames are decoded by the panel itself (the bundled converter has no PNG reader): each file is
  // drawn small on a canvas and turned to gray. Blobs keep the canvas readable.
  async function readPngFrames(r) {
    const fs = nreq('fs'), path = nreq('path'), cv = document.createElement('canvas');
    cv.width = DW; cv.height = DH;
    const cx = cv.getContext('2d'); cx.imageSmoothingEnabled = true; try { cx.imageSmoothingQuality = 'high'; } catch { /* older */ }
    const files = r.files.slice(0, r.expect || r.files.length), G = new Uint8Array(files.length * DPX);
    const load = (buf) => new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([buf], { type: 'image/png' })), img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable frame')); };
      img.src = url;
    });
    for (let i = 0; i < files.length; i++) {
      const img = await load(fs.readFileSync(path.join(r.dir, files[i])));
      cx.fillStyle = '#000'; cx.fillRect(0, 0, DW, DH); cx.drawImage(img, 0, 0, DW, DH);
      const d = cx.getImageData(0, 0, DW, DH).data, o = i * DPX;
      for (let k = 0; k < DPX; k++) G[o + k] = (d[k * 4] * 77 + d[k * 4 + 1] * 150 + d[k * 4 + 2] * 29) >> 8;
      if (i % 25 === 0) { status(`Reading the frames… ${i}/${files.length}`); await new Promise((res) => setTimeout(res, 0)); }
    }
    return G;
  }
  // After Effects writes the grabbed frames in the background: wait until they are all there and complete
  function waitFrames(r) {
    const fs = nreq('fs'), path = nreq('path'), t0 = Date.now(), limit = Math.max(90e3, r.expect * 2500);
    let lastSize = -1, still = 0;
    return new Promise((resolve, reject) => {
      const tick = () => {
        let names = []; try { names = fs.readdirSync(r.dir).filter((x) => /\.png$/i.test(x)).sort(); } catch { /* not yet */ }
        let size = 0; names.forEach((x) => { try { size += fs.statSync(path.join(r.dir, x)).size; } catch { /* writing */ } });
        status(`Checking the frames… ${Math.min(names.length, r.expect)}/${r.expect}`);
        if (names.length >= r.expect && size === lastSize) { if (++still >= 2) return resolve(names); } else still = 0;
        lastSize = size;
        if (Date.now() - t0 > limit) return names.length > r.expect * 0.9 ? resolve(names) : reject(new Error('After Effects didn’t finish the frames'));
        setTimeout(tick, 350);
      };
      tick();
    });
  }
  function cleanFrames(dir) { try { const fs = nreq('fs'), path = nreq('path'); fs.readdirSync(dir).forEach((x) => fs.unlinkSync(path.join(dir, x))); fs.rmdirSync(dir); } catch { /* temp folder */ } }
  function mockFrames(n) { // preview: a smooth move with three glitched frames
    const G = new Uint8Array(n * DPX);
    for (let i = 0; i < n; i++) for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) { const j = i === 61 ? 60 : i, g = i > 112 ? 10 : [37, 38, 81].includes(i) ? ((x * 7 + y * 13 + i * 31) % 255) : (128 + 100 * Math.sin((x + j * 0.6) / 9) * Math.cos(y / 7)); G[i * DPX + y * DW + x] = g; }
    return G;
  }
  async function deadScan(btn) {
    remember('dead:scan');
    status('Checking the frames…');
    let r = await host('nt_deadGrab');
    if (!r.ok && r.error === 'NO_GRAB') { status('Rendering the clip in small size to look at every frame… (After Effects is busy until it’s done)'); r = await host('nt_deadRender'); }
    if (!r.ok) { flash(btn, false); return status(ERR[r.error] || r.error, 'err'); }
    let G;
    try {
      if (r.grab && NODE) { r.files = await waitFrames(r); G = await readPngFrames(r); }
      else G = NODE && r.dir ? await readFrames(r) : mockFrames(r.n);
    } catch (e) { flash(btn, false); if (r.temp) host('nt_deadCleanup', r.temp); if (r.dir) cleanFrames(r.dir); return status('Couldn’t read the frames: ' + e.message, 'err'); }
    if (r.temp) host('nt_deadCleanup', r.temp);
    if (NODE && r.dir) cleanFrames(r.dir);
    const n = Math.min(r.n, Math.floor(G.length / DPX));
    dScan = { index: r.index, layer: r.layer, start: r.start, fd: r.fd, fps: r.fps, n, G };
    dScan.found = findBad(G, n, dState.sens);
    flash(btn, true); render();
    deadStatus(true);
  }
  // what the check found, said plainly: double images (the same picture twice) have their own line
  function deadStatus(first) {
    const f = dScan.found, dn = (f.dup || []).length, other = f.length - dn;
    if (!f.length) return status(first ? 'No bad frame found · Raise the sensitivity to look harder' : 'No bad frame at this sensitivity', 'done');
    if (dn && !other) return status(`Double image detected: ${dn} · Click Smooth, then Fix: the copies go and the motion is joined`, 'done');
    if (dn) return status(`Bad frames found: ${other} · Double image detected: ${dn} · Smooth fixes both`, 'done');
    status(first ? `Bad frames found: ${f.length} · Click one to see it, then Fix` : `Bad frames found: ${f.length}`, 'done');
  }
  function deadFix(btn) {
    if (!dScan || !dScan.found.length) return;
    remember('dead:fix');
    const s = dScan, mode = dState.mode;
    return run(btn, host('nt_deadFix', s.index, s.layer, s.start, s.n, s.found, mode), (r) => {
      dScan = null; setTimeout(render, 0);
      return `${mode === 'remove' ? `Bad frames removed: ${r.count} · the clip is shorter` : mode === 'blend' ? `Bad frames smoothed: ${r.count} · rebuilt from the frames around them` : `Bad frames replaced: ${r.count} · each one shows the frame before`}${r.precomposed && mode !== 'blend' ? ' · precomposed' : ''}`;
    });
  }
  const deadHTML = () => {
    const f = dScan ? dScan.found : [];
    return `<div class="dead">
      <div class="row"><button class="b needs-comp grow" id="dScan" title="Find bad frames · Select a clip (Twixtor, optical flow, warp…), then click: every frame is checked">${ICON.frames}<span class="lbl">${dScan ? 'Check again' : 'Find bad frames'}</span></button></div>
      ${dScan ? (() => { const dup = new Set(f.dup || []), dn = dup.size, other = f.length - dn; return `<div class="dres"><span class="dl"><b>${!f.length ? 'No bad frame' : other ? `Bad frames: ${other}` : `Double image detected: ${dn}`}</b> · ${esc(dScan.layer)}</span>${dn && other ? `<span class="dl ddup"><b>Double image detected: ${dn}</b> · Smooth removes the copies and joins the rest</span>` : dn ? '<span class="dl ddup">Smooth removes the copies and joins the rest</span>' : ''}${f.length ? `<div class="dchips">${f.slice(0, 60).map((x) => `<button data-f="${x}" class="${dup.has(x) ? 'dup' : ''}" title="${dup.has(x) ? 'Double image · The same picture as the frame before' : 'Show this frame'}">${tcOf(x)}</button>`).join('')}${f.length > 60 ? `<span>+${f.length - 60}</span>` : ''}</div>` : ''}</div>`; })() : ''}
      <div class="field row"><span class="cap opt-cap">Sens.</span><input type="range" class="grow" id="dSens" min="0" max="100" value="${dState.sens}" title="Sensitivity · Right: finds more (also smaller glitches). Left: only obvious ones"><span class="num" id="dSensV">${dState.sens}</span></div>
      ${opt('dEdges', 'Start and end too', dState.edges, 'Fades to black and odd frames blending into another shot at the start or end of the clip')}
      <div class="row"><div class="seg grow" id="dMode">${[['blend', 'Smooth', 'Smooth · Bad frames are cut out, then rebuilt from the good frames around them with frame blending (Pixel Motion). Same length, smooth motion'], ['replace', 'Replace', 'Replace · Each bad frame shows the frame before it. The clip keeps its length (stays in sync with the music)'], ['remove', 'Remove', 'Remove · Bad frames are cut out. The clip gets shorter']].map(([k, n, t]) => `<button data-m="${k}" class="${dState.mode === k ? 'on' : ''}" title="${t}">${n}</button>`).join('')}</div><button class="b main needs-comp" id="dFix" ${f.length ? '' : 'disabled'} title="Fix · Uses time remapping, so Ctrl/Cmd+Z undoes it">Fix</button></div>
    </div>`;
  };
  function bindDead(v) {
    $('#dScan', v).addEventListener('click', (e) => deadScan(e.currentTarget));
    $('#dFix', v).addEventListener('click', (e) => deadFix(e.currentTarget));
    $$('#dMode button', v).forEach((b) => b.addEventListener('click', () => { dState.mode = b.dataset.m; store.set('dead', dState); $$('#dMode button', v).forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('.dchips button', v).forEach((b) => b.addEventListener('click', () => { host('nt_goTime', dScan.start + Number(b.dataset.f) * dScan.fd + dScan.fd * 0.01); $$('.dchips button', v).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('[data-opt="dEdges"]', v).addEventListener('click', (e) => { dState.edges = !dState.edges; e.currentTarget.classList.toggle('on', dState.edges); store.set('dead', dState); if (dScan) { dScan.found = findBad(dScan.G, dScan.n, dState.sens); render(); } });
    const sl = $('#dSens', v);
    sl.addEventListener('input', () => { dState.sens = Number(sl.value); $('#dSensV', v).textContent = dState.sens; store.set('dead', dState); });
    sl.addEventListener('change', () => { if (dScan) { dScan.found = findBad(dScan.G, dScan.n, dState.sens); render(); deadStatus(false); } });
  }

  // ═════════════ STYLE
  const sState = store.get('style', { effects: true, replace: false, blend: true, transform: false, keys: false });
  if (!sState.anim) sState.anim = 'fit';
  const syncAnim = () => { sState.keys = sState.anim !== 'off'; sState.timing = sState.anim; store.set('style', sState); };
  syncAnim();
  const ANIM = [['off', 'Off', 'No animation · Pastes the effects with their current values'], ['shift', 'Keep', 'Keep timing · Same keyframe timing, from each clip’s start'], ['fit', 'Fit to clip', 'Fit to clip · Keyframes stretch or squeeze to each clip’s length. The speed graph keeps its exact shape']];
  let copied = null;
  const doCopy = async (btn) => { remember('copy'); const r = await run(btn, host('nt_styleCopy', true), (x) => `Copied the style of “${x.layer}”${x.keys ? ` · ${plural(x.keys, 'keyframe')}` : ''}`); if (r.ok) { copied = r; if (shown('create') || shown('style')) render(); } };
  const doPaste = (btn, timing) => {
    remember(timing === 'fit' ? 'paste:fit' : 'paste');
    return run(btn, host('nt_stylePaste', { ...sState, ...(timing ? { timing, keys: true } : {}) }), (r) => `Style pasted on ${plural(r.count, 'layer')}${r.fitted ? ` · animation fitted to ${plural(r.fitted, 'clip')}` : ''}`);
  };
  const styleHTML = () => `<div class="pair"><button class="b needs-comp" id="sCopy" title="Copy style · Effects, animation and look of the selected layer">${ICON.copy}<span>Copy</span></button><button class="b needs-comp" id="sPaste" ${copied ? '' : 'disabled'} title="Paste style · On every selected layer. Choose what in the options">${ICON.paste}<span>Paste</span></button></div>
        <div class="clip">${copied ? `<b>${esc(copied.layer)}</b><span class="fx">${copied.effects.length ? esc(copied.effects.join(', ')) : 'no effects'}${copied.keys ? ` · ${plural(copied.keys, 'keyframe')} over ${(+copied.duration || 0).toFixed(1)} s` : ''}</span>` : '<span>Nothing copied yet</span>'}</div>
        <div class="row"><span class="cap opt-cap">Animation</span><div class="seg" id="sAnim">${ANIM.map(([k, n, t]) => `<button data-anim="${k}" class="${sState.anim === k ? 'on' : ''}" title="${t}">${ICON[k === 'shift' ? 'keep' : k]}<span>${n}</span></button>`).join('')}</div></div>`;
  function bindStyle(v) {
    $('#sCopy', v).addEventListener('click', (e) => doCopy(e.currentTarget));
    $('#sPaste', v).addEventListener('click', (e) => doPaste(e.currentTarget));
    $$('#sAnim button', v).forEach((b) => b.addEventListener('click', () => { sState.anim = b.dataset.anim; syncAnim(); $$('#sAnim button', v).forEach((x) => x.classList.toggle('on', x === b)); const t = ANIM.find((a) => a[0] === b.dataset.anim)[2]; status(t.replace(' · ', ': ')); }));
  }
  const styleOptions = () => `<div class="ph cap">Paste style</div>${opt('effects', 'Effects', sState.effects)}${opt('replace', 'Replace existing effects', sState.replace)}${opt('blend', 'Blend mode, opacity, motion blur', sState.blend)}${opt('transform', 'Scale & rotation', sState.transform)}`;

  // ═════════════ CREATE TAB = new layers + layer tools + copy style, in one place
  const Create = {
    render(v) {
      if (!full) { v.innerHTML = createHTML(); bindCreate(v); $('.ct', v).classList.add('fill'); requestAnimationFrame(fitTiles); return; }
      v.innerHTML = `<section class="sec">${createHTML()}</section>
        <section class="sec"><div class="sec-h cap">Layers</div>${layersHTML()}</section>
        <section class="sec"><div class="sec-h cap">Bad frames</div>${deadHTML()}</section>
        <section class="sec"><div class="sec-h cap">Copy style</div>${styleHTML()}</section>`;
      bindCreate(v); bindLayers(v); bindDead(v); bindStyle(v);
    },
    options(btn) {
      if (!full) return openPop(btn, `<div id="oC">${createOptions()}</div>`, (p) => bindCreateOptions($('#oC', p)));
      openPop(btn, `<div id="oC">${createOptions()}</div><hr><div id="oL">${layersOptions()}</div><hr><div id="oS">${styleOptions()}</div>`, (p) => {
        bindCreateOptions($('#oC', p)); bindLayersOptions($('#oL', p)); bindOpts($('#oS', p), sState, () => store.set('style', sState));
      });
    },
  };
  const Layers = {
    render(v) { v.innerHTML = `${layersHTML()}<div class="sec-h cap" style="margin-top:12px">Bad frames</div>${deadHTML()}`; bindLayers(v); bindDead(v); },
    options(btn) { openPop(btn, `<div id="oL">${layersOptions()}</div>`, (p) => bindLayersOptions($('#oL', p))); },
  };
  const Style = {
    render(v) { v.innerHTML = styleHTML(); bindStyle(v); },
    options(btn) { openPop(btn, `<div id="oS">${styleOptions()}</div>`, (p) => bindOpts($('#oS', p), sState, () => store.set('style', sState))); },
  };


  // ═════════════ BOUNCE: a springy or bouncing finish on keyframes, or a ready-made appear (texts, logos…)
  // The preview runs the same maths as the expression After Effects will use.
  const BOUNCES = [['pop', 'Pop in', 'Grows from nothing with a spring: texts, logos, stickers'], ['drop', 'Drop in', 'Falls from above and bounces in place'], ['slide', 'Slide in', 'Slides in from the left and settles'], ['spin', 'Spin in', 'Turns and grows in with a spring'], ['elastic', 'Elastic', 'Overshoots and settles like a spring, after your own keyframes'], ['bounce', 'Bounce', 'Hits the end value and bounces back, like a ball, after your own keyframes'], ['jelly', 'Jelly', 'Squash and stretch that settles']];
  const bxState = { kind: 'pop', amp: 50, freq: 2.5, decay: 6, elast: 60, grav: 5000, dur: 8, stack: true, ...store.get('bounce', {}) };
  const isBounceKind = (k) => k === 'bounce' || k === 'drop';
  const isAppear = (k) => ['pop', 'drop', 'slide', 'spin'].includes(k);
  // value of the moving property at time t (s), for the preview: linear keyframes from a to b in D, then the expression
  function bxValueAt(t, a, b, D) {
    if (t <= 0) return a; if (t < D) return a + (b - a) * (t / D);
    const tt = t - D, v = (b - a) / D;
    if (isBounceKind(bxState.kind)) {
      const e = bxState.elast / 100, g = bxState.grav * bxScale; let vl = Math.abs(v), seg = 2 * vl / Math.max(1, g), tCur = 0, tNext = seg, nb = 1;
      while (tNext < tt && nb <= 12) { vl *= e; seg *= e; tCur = tNext; tNext += seg; nb++; }
      if (nb > 12 || vl <= 0) return b; const d = tt - tCur; return b - Math.sign(v) * d * (vl - g * d / 2);
    }
    return b + v * (bxState.amp / 1000) * Math.sin(bxState.freq * tt * 2 * Math.PI) / Math.exp(bxState.decay * tt);
  }
  let bxScale = 0.1, bxRaf = 0, bxT0 = 0;
  function drawBounce(now) {
    const cv = $('#bxCv'); if (!cv || !shown('bounce')) { bxRaf = 0; return; }
    const W = cv.clientWidth || 300, H = cv.clientHeight || 130, dpr = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    bxScale = H / 1080;
    const D = Math.max(2, bxState.dur) / 30, loop = 0.35 + D + 2.1, t = (((now - bxT0) / 1000) % loop) - 0.35, k = bxState.kind;
    let x = W / 2, y = H * 0.56, s = 1, sx = 1, sy = 1, rot = 0;
    const side = Math.min(W, H) * 0.34;
    if (k === 'pop') s = bxValueAt(t, 0, 100, D) / 100;
    else if (k === 'drop' || k === 'bounce') y = H * 0.56 + bxValueAt(t, -H * 0.6, 0, D);
    else if (k === 'slide' || k === 'elastic') x = W / 2 + bxValueAt(t, k === 'slide' ? -W * 0.6 : -W * 0.3, k === 'slide' ? 0 : W * 0.12, D);
    else if (k === 'spin') { rot = bxValueAt(t, -120, 0, D); s = bxValueAt(t, 0, 100, D) / 100; }
    else if (k === 'jelly') { const tt = Math.max(0, t), w = bxState.amp / 100 * Math.sin(bxState.freq * tt * 2 * Math.PI) / Math.exp(bxState.decay * tt); sx = 1 + w; sy = 1 - w; }
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, H * 0.56 + side / 2 + 0.5); g.lineTo(W, H * 0.56 + side / 2 + 0.5); g.stroke();
    g.save(); g.translate(x, y); g.rotate(rot * Math.PI / 180); g.scale(Math.max(0, s) * sx, Math.max(0, s) * sy);
    const r = side * 0.22; g.fillStyle = '#FFFFFF'; g.beginPath();
    g.moveTo(-side / 2 + r, -side / 2); g.arcTo(side / 2, -side / 2, side / 2, side / 2, r); g.arcTo(side / 2, side / 2, -side / 2, side / 2, r); g.arcTo(-side / 2, side / 2, -side / 2, -side / 2, r); g.arcTo(-side / 2, -side / 2, side / 2, -side / 2, r); g.fill();
    g.fillStyle = '#0A0A0A'; g.font = `800 ${Math.round(side * 0.42)}px Jakarta, Inter, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Aa', 0, side * 0.03);
    g.restore();
    bxRaf = requestAnimationFrame(drawBounce);
  }
  const bxSlider = (key, label, min, max, step, unit, tip) => `<label class="bx-p" title="${label} · ${tip}"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${bxState[key]}" data-bx="${key}"><input class="in" type="number" min="${min}" max="${max}" step="${step}" value="${bxState[key]}" data-bxn="${key}"><i>${unit}</i></label>`;
  function bxParams() {
    const k = bxState.kind, p = [];
    if (isAppear(k)) p.push(bxSlider('dur', 'Duration', 3, 30, 1, 'fr', 'How long the appear takes, in frames'));
    if (isBounceKind(k)) { p.push(bxSlider('elast', 'Elasticity', 10, 90, 1, '%', 'How high each bounce goes back up')); p.push(bxSlider('grav', 'Gravity', 1000, 12000, 100, '', 'Higher: faster, shorter bounces')); }
    else { p.push(bxSlider('amp', 'Amplitude', 5, 150, 1, '', 'How far it overshoots')); p.push(bxSlider('freq', 'Frequency', 0.5, 6, 0.1, 'Hz', 'How many swings per second')); p.push(bxSlider('decay', 'Decay', 1, 12, 0.5, '', 'Higher: settles sooner')); }
    return p.join('');
  }
  const doBounce = (btn) => PPRO ? ppBounce(btn) : (remember('bounce:' + bxState.kind), run(btn, host('nt_bounce', { kind: bxState.kind, amp: Number(bxState.amp), freq: Number(bxState.freq), decay: Number(bxState.decay), elast: Number(bxState.elast), grav: Number(bxState.grav), dur: Number(bxState.dur), replace: !bxState.stack }), (r) => (r.stacked ? `“${(BOUNCES.find((b) => b[0] === bxState.kind) || [])[1]}” added on ${plural(r.count, 'layer')} · it adds up with the bounces already there` : `“${(BOUNCES.find((b) => b[0] === bxState.kind) || [])[1]}” on ${plural(r.count, 'layer')} · Tune it with the “uitoolkit Bounce” sliders in Effect Controls${r.skipped ? ` · ${r.skipped} without keyframes skipped` : ''}`)));
  const Bounce = {
    render(v) {
      const k = bxState.kind, cur = BOUNCES.find((b) => b[0] === k) || BOUNCES[0];
      v.innerHTML = `<div class="bx-prev" title="Preview · The same motion After Effects will play"><canvas id="bxCv"></canvas><span class="bx-tag">${esc(cur[1])}</span></div>
        <div class="seg bx-kinds">${BOUNCES.map(([key, n, t]) => `<button data-bk="${key}" class="${key === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div>
        <div class="bx-hint">${esc(cur[2])}</div>
        <div class="bx-params">${bxParams()}</div>
        ${opt('stack', 'Stack with the bounces already there', bxState.stack, 'Several bounces add up on the same layer (a pop, then a jelly…). Off: the new one replaces them')}
        <div class="row"><button class="b main grow needs-comp" id="bxGo" title="Apply · On the selected layers${isAppear(k) ? ': adds the keyframes at the playhead (or the layer start), then the bounce' : ': after their keyframes (or the selected properties)'}">${ICON.bounce}<span class="lbl">Apply</span></button><button class="b needs-comp" id="bxRm" title="Remove the bounces · Takes every uitoolkit bounce off the selected layers (keyframes stay)">${ICON.trash}</button></div>`;
      $$('[data-bk]', v).forEach((b) => b.addEventListener('click', () => { bxState.kind = b.dataset.bk; store.set('bounce', bxState); bxT0 = performance.now(); render(); }));
      const sync = (key, val) => { bxState[key] = val; store.set('bounce', bxState); $$(`[data-bx="${key}"],[data-bxn="${key}"]`, v).forEach((x) => { if (x !== document.activeElement) x.value = val; }); };
      $$('[data-bx]', v).forEach((r) => r.addEventListener('input', () => { sync(r.dataset.bx, Number(r.value)); bxT0 = performance.now(); }));
      $$('[data-bxn]', v).forEach((r) => { r.addEventListener('keydown', (e) => e.stopPropagation()); r.addEventListener('change', () => { const n = Math.max(Number(r.min), Math.min(Number(r.max), Number(r.value) || Number(r.min))); sync(r.dataset.bxn, n); r.value = n; bxT0 = performance.now(); }); });
      bindOpts(v, bxState, () => store.set('bounce', bxState));
      $('#bxGo', v).addEventListener('click', (e) => doBounce(e.currentTarget));
      $('#bxRm', v).addEventListener('click', (e) => PPRO ? ppBounceRemove(e.currentTarget) : run(e.currentTarget, host('nt_bounceRemove'), (r) => `All bounces removed · ${plural(r.count, 'property', 'properties')}`));
      bxT0 = performance.now(); if (!bxRaf) bxRaf = requestAnimationFrame(drawBounce);
    },
  };


  // ═════════════ TEXT ANIMATIONS: smooth appears and exits for text layers, letter by letter, word by word or line
  // by line. Each one is a text animator with an expression selector: the selector reads a "Progress" slider on the
  // layer (two keyframes, 0 → 100, that you move to change the timing) and a "Stagger" slider. The preview cards
  // run the same maths (the same easing code) as the expression After Effects will use.
  const TA_EZ = {
    expo: 'return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);',
    quint: 'return 1 - Math.pow(1 - t, 5);',
    back: 'var c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);',
    spring: 'return t >= 1 ? 1 : 1 - Math.exp(-6.5 * t) * Math.cos(9.5 * t);',
    elastic: 'return t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * 2.0944) + 1;',
    bounce: 'var n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) { t -= 1.5 / d; return n * t * t + 0.75; } if (t < 2.5 / d) { t -= 2.25 / d; return n * t * t + 0.9375; } t -= 2.625 / d; return n * t * t + 0.984375;',
    step: 'return t > 0 ? 1 : 0;',
    flicker: 'if (t <= 0) return 0; if (t >= 1) return 1; seedRandom(i * 31 + Math.floor(time * 24), true); return random() < t ? 1 : 0;',
    inCubic: 'return t * t * t;',
    inQuint: 'return t * t * t * t * t;',
    inBack: 'var c = 1.7; return (c + 1) * t * t * t - c * t * t;',
  };
  // the same code, run by the preview (seedRandom / random as After Effects: a fixed number for a given seed)
  let taSeed = 1;
  const taRnd = { seed: (s) => { taSeed = (Math.floor(s) * 2654435761) >>> 0 || 1; }, rnd: () => { taSeed ^= taSeed << 13; taSeed >>>= 0; taSeed ^= taSeed >>> 17; taSeed ^= taSeed << 5; taSeed >>>= 0; return taSeed / 4294967296; } };
  const TA_F = {};
  Object.keys(TA_EZ).forEach((k) => { const f = new Function('t', 'i', 'time', 'seedRandom', 'random', TA_EZ[k]); TA_F[k] = (t, i, time) => f(t, i, time, taRnd.seed, taRnd.rnd); });
  // [key, name, what it does, in / out / loop, unit (2 letters, 3 words, 4 lines), frames, stagger %, order, parts]
  // a part = one animator: pos [x, y] and blur in em (the font size), sc %, rot °, op %, ease, speed (faster part)
  const TEXT_ANIMS = [
    ['fadeUp', 'Fade up', 'Each letter rises and fades in', 'in', 2, 18, 12, 'start', [{ pos: [0, 0.5], op: 0, ease: 'expo' }]],
    ['blurIn', 'Blur in', 'Letters come out of a soft blur', 'in', 2, 20, 10, 'start', [{ blur: 0.35, op: 0, sc: 120, ease: 'quint' }]],
    ['pop', 'Pop', 'Letters pop in with a little overshoot', 'in', 2, 16, 12, 'start', [{ sc: 0, ease: 'back' }, { op: 0, ease: 'expo', speed: 2.5 }]],
    ['springUp', 'Spring up', 'Letters jump up and settle like a spring', 'in', 2, 22, 10, 'start', [{ pos: [0, 0.8], ease: 'spring' }, { op: 0, ease: 'expo', speed: 3 }]],
    ['drop', 'Drop', 'Letters fall from above and bounce', 'in', 2, 24, 15, 'start', [{ pos: [0, -1.1], ease: 'bounce' }, { op: 0, ease: 'expo', speed: 4 }]],
    ['elastic', 'Elastic', 'Letters grow with an elastic wobble', 'in', 2, 26, 10, 'start', [{ sc: 0, ease: 'elastic' }, { op: 0, ease: 'expo', speed: 4 }]],
    ['zoomIn', 'Zoom in', 'Big and blurred letters land in place', 'in', 2, 20, 8, 'start', [{ sc: 260, op: 0, blur: 0.25, ease: 'expo' }]],
    ['slideIn', 'Slide in', 'Letters slide in from the right', 'in', 2, 18, 8, 'start', [{ pos: [0.9, 0], op: 0, ease: 'expo' }]],
    ['swing', 'Swing in', 'Letters turn into place with a small overshoot', 'in', 2, 22, 10, 'start', [{ rot: -35, pos: [0, 0.4], ease: 'back' }, { op: 0, ease: 'expo', speed: 2.5 }]],
    ['fallIn', 'Fall in', 'Letters fall in slightly tilted', 'in', 2, 20, 10, 'start', [{ pos: [0, -0.7], rot: 12, op: 0, ease: 'expo' }]],
    ['converge', 'Converge', 'Letters come together from both sides', 'in', 2, 22, 0, 'center', [{ pos: [0.6, 0], ease: 'expo', signed: true }, { op: 0, blur: 0.2, ease: 'expo' }]],
    ['typewriter', 'Typewriter', 'Letters appear one by one', 'in', 2, 24, 100, 'start', [{ op: 0, ease: 'step' }]],
    ['flicker', 'Flicker', 'Letters flicker on in a random order', 'in', 2, 20, 60, 'random', [{ op: 0, ease: 'flicker' }]],
    ['wordRise', 'Word rise', 'Word by word, up out of a light blur', 'in', 3, 20, 30, 'start', [{ pos: [0, 0.6], op: 0, blur: 0.12, ease: 'expo' }]],
    ['wordPop', 'Word pop', 'Word by word, with a springy pop', 'in', 3, 18, 30, 'start', [{ sc: 40, ease: 'back' }, { op: 0, ease: 'expo', speed: 2.5 }]],
    ['lineUp', 'Line by line', 'Each line rises and fades in', 'in', 4, 22, 45, 'start', [{ pos: [0, 0.7], op: 0, ease: 'expo' }]],
    ['fadeOutUp', 'Fade out up', 'Letters rise and fade away', 'out', 2, 16, 10, 'start', [{ pos: [0, -0.5], op: 0, ease: 'inCubic' }]],
    ['blurOut', 'Blur out', 'Letters melt into a blur', 'out', 2, 18, 10, 'start', [{ blur: 0.35, op: 0, sc: 120, ease: 'inQuint' }]],
    ['popOut', 'Pop out', 'Letters shrink away after a small push', 'out', 2, 14, 10, 'end', [{ sc: 0, ease: 'inBack' }, { op: 0, ease: 'inQuint' }]],
    ['wordOut', 'Words out', 'Word by word, down and away', 'out', 3, 16, 30, 'start', [{ pos: [0, 0.6], op: 0, blur: 0.1, ease: 'inCubic' }]],
    ['wave', 'Wave', 'A wave runs through the letters, forever', 'loop', 2, 0, 25, 'start', [{ pos: [0, -0.22] }]],
    ['float', 'Float', 'Words gently float up and down, forever', 'loop', 3, 0, 40, 'start', [{ pos: [0, -0.12] }]],
    // 3.5
    ['riseBlur', 'Rise & blur', 'Letters rise out of a strong blur', 'in', 2, 22, 10, 'start', [{ pos: [0, 0.9], blur: 0.4, op: 0, ease: 'quint' }]],
    ['spinIn', 'Spin in', 'Each letter spins into place', 'in', 2, 24, 10, 'start', [{ rot: -180, sc: 0, ease: 'back' }, { op: 0, ease: 'expo', speed: 3 }]],
    ['slideLeft', 'Slide from left', 'Letters slide in from the left', 'in', 2, 18, 8, 'start', [{ pos: [-0.9, 0], op: 0, ease: 'expo' }]],
    ['slideDown', 'Slide down', 'Letters come down from above', 'in', 2, 18, 8, 'start', [{ pos: [0, -0.7], op: 0, ease: 'expo' }]],
    ['randomPop', 'Random pop', 'Letters pop in, in a random order', 'in', 2, 18, 40, 'random', [{ sc: 0, ease: 'back' }, { op: 0, ease: 'expo', speed: 2.5 }]],
    ['centerOut', 'Center out', 'Letters open from the middle of the text', 'in', 2, 22, 25, 'center', [{ sc: 0, op: 0, ease: 'expo' }]],
    ['wordSlide', 'Word slide', 'Word by word, from the right', 'in', 3, 20, 30, 'start', [{ pos: [0.8, 0], op: 0, ease: 'expo' }]],
    ['wordBlur', 'Word blur', 'Word by word, out of a blur', 'in', 3, 22, 30, 'start', [{ blur: 0.3, op: 0, sc: 110, ease: 'quint' }]],
    ['wordDrop', 'Word drop', 'Word by word, falling with a bounce', 'in', 3, 24, 30, 'start', [{ pos: [0, -1], ease: 'bounce' }, { op: 0, ease: 'expo', speed: 4 }]],
    ['lineSlide', 'Line slide', 'Each line slides in from the left', 'in', 4, 22, 40, 'start', [{ pos: [-0.8, 0], op: 0, ease: 'expo' }]],
    ['zoomOut', 'Zoom out', 'Letters grow and vanish', 'out', 2, 16, 10, 'start', [{ sc: 240, op: 0, blur: 0.2, ease: 'inCubic' }]],
    ['slideOut', 'Slide out', 'Letters slide away to the left', 'out', 2, 16, 8, 'start', [{ pos: [-0.9, 0], op: 0, ease: 'inCubic' }]],
    ['dropOut', 'Drop out', 'Letters fall down and fade, in a random order', 'out', 2, 18, 10, 'random', [{ pos: [0, 1.1], rot: 15, op: 0, ease: 'inBack' }]],
    ['flickerOut', 'Flicker out', 'Letters flicker off', 'out', 2, 18, 60, 'random', [{ op: 0, ease: 'flicker' }]],
    ['pulse', 'Pulse', 'Letters swell one after the other, forever', 'loop', 2, 0, 25, 'start', [{ sc: 125 }]],
    ['shake', 'Shake', 'Letters wobble a little, forever', 'loop', 2, 0, 70, 'random', [{ rot: 8 }]],
  ];
  const TA_ORDERS = [['start', 'Start'], ['end', 'End'], ['center', 'Center'], ['random', 'Random']];
  const TA_FILTERS = [['all', 'All'], ['in', 'In'], ['out', 'Out'], ['loop', 'Loop']];
  const taState = { key: 'fadeUp', filter: 'all', replace: false, per: {}, ...store.get('textanim', {}) };
  const taDef = (k) => TEXT_ANIMS.find((a) => a[0] === k) || TEXT_ANIMS[0];
  // the settings of an animation: its own defaults, then what was tuned last time
  const taFps = () => (ctx && ctx.fps) || 30;
  const taPrm = (k) => { const d = taDef(k); return { dur: Math.max(2, Math.round((d[5] || 18) * taFps() / 30)), st: d[6], order: d[7], dist: 100, speed: d[4] === 3 ? 0.5 : 0.8, ...(taState.per[k] || {}) }; };
  const taSave = () => store.set('textanim', taState);
  // the parts with the distance applied: offsets, blur and turns grow or shrink, scale moves away from 100 %
  function taParts(def, prm) {
    const m = prm.dist / 100;
    return def[8].map((p) => {
      const q = { ...p };
      if (p.pos) q.pos = [p.pos[0] * m, p.pos[1] * m];
      if (p.blur) q.blur = p.blur * m;
      if (p.rot) q.rot = p.rot * m;
      if (p.sc != null) q.sc = Math.max(0, 100 + (p.sc - 100) * m);
      return q;
    });
  }
  const TA_ORD = { start: 'i', end: 'N - 1 - i', center: 'Math.abs(i - (N - 1) / 2) * 2', random: '(seedRandom(i + 7, true), random() * (N - 1))' };
  // the expression of the selector (After Effects): __P__ becomes the slider prefix of this animation on the layer
  function taExpr(def, part, prm) {
    const L = ['// uitoolkit Text', 'var P = "__P__";', 'var N = textTotal, i = textIndex - 1;', `var o = ${TA_ORD[prm.order] || 'i'};`];
    if (def[3] === 'loop') L.push('var sp = effect(P + "Speed")(1), g = effect(P + "Stagger")(1) / 100;', 'var a = 100 * Math.sin(((time - inPoint) * sp - o * g * 0.5) * 2 * Math.PI);');
    else {
      L.push(`function ez(t) { ${TA_EZ[part.ease]} }`, 'var p = Math.min(1, Math.max(0, effect(P + "Progress")(1) / 100)), g = Math.min(1, Math.max(0, effect(P + "Stagger")(1) / 100));', 'var t = Math.min(1, Math.max(0, p * (1 + g * (N - 1)) - g * o));');
      if (part.speed) L.push(`t = Math.min(1, t * ${part.speed});`);
      L.push(def[3] === 'in' ? 'var a = 100 * (1 - ez(t));' : 'var a = 100 * ez(t);');
    }
    if (part.signed) L.push('a = N > 1 ? a * (i - (N - 1) / 2) / ((N - 1) / 2) : 0;');
    L.push('[a, a, a]');
    return L.join('\n');
  }
  // the preview: the text laid out once per size, then each letter moved like After Effects would
  function taOrder(order, i, N) { if (order === 'end') return N - 1 - i; if (order === 'center') return Math.abs(i - (N - 1) / 2) * 2; if (order === 'random') { taRnd.seed(i + 7); return taRnd.rnd() * (N - 1); } return i; }
  function taAmount(def, part, prm, p, time, i, N) {
    const g = prm.st / 100, o = taOrder(prm.order, i, N);
    let a;
    if (def[3] === 'loop') a = 100 * Math.sin(((time) * prm.speed - o * g * 0.5) * 2 * Math.PI);
    else {
      let t = Math.min(1, Math.max(0, p * (1 + g * (N - 1)) - g * o));
      if (part.speed) t = Math.min(1, t * part.speed);
      const f = TA_F[part.ease](t, i, time);
      a = def[3] === 'in' ? 100 * (1 - f) : 100 * f;
    }
    if (part.signed) a = N > 1 ? a * (i - (N - 1) / 2) / ((N - 1) / 2) : 0;
    return a;
  }
  const taLayCache = new Map();
  function taLayout(g, text, fs) {
    const key = fs + '|' + text;
    if (taLayCache.has(key)) return taLayCache.get(key);
    g.font = `800 ${fs}px Jakarta, Inter, sans-serif`;
    const lines = String(text).split(/\r\n|\r|\n/), chars = [];
    let ci = 0, wi = -1;
    lines.forEach((ln, li) => {
      const total = g.measureText(ln).width; let inWord = false;
      [...ln].forEach((ch, k) => {
        const x = g.measureText(ln.slice(0, k)).width, w = g.measureText(ln.slice(0, k + 1)).width - x;
        const sp = /\s/.test(ch);
        if (!sp && !inWord) wi++;
        inWord = !sp;
        chars.push({ ch, x: x - total / 2, w, li, wi: sp ? -1 : wi, ci: sp ? -1 : ci++, sp });
      });
    });
    const out = { chars, lines: lines.length, nc: ci, nw: wi + 1 };
    if (taLayCache.size > 60) taLayCache.clear();
    taLayCache.set(key, out);
    return out;
  }
  // one frame of an animation into a canvas. t: seconds since the start of the loop
  function taDraw(cv, def, prm, text, now) {
    const W = cv.clientWidth || 140, H = cv.clientHeight || 64, dpr = Math.min(2, devicePixelRatio || 1);
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const nl = String(text).split(/\r\n|\r|\n/).length;
    g.font = '800 100px Jakarta, Inter, sans-serif';
    const widest = Math.max(...String(text).split(/\r\n|\r|\n/).map((l) => g.measureText(l).width), 1);
    const fs = Math.max(6, Math.min(H * 0.62 / (nl * 1.15), (W * 0.8) / widest * 100));
    const lay = taLayout(g, text, Math.round(fs));
    const D = Math.max(1, prm.dur) / taFps();
    let p = 1, time = now;
    if (def[3] === 'in') { const loop = 0.35 + D + 1.1, t = (now % loop) - 0.35; p = Math.min(1, Math.max(0, t / D)); time = t; }
    else if (def[3] === 'out') { const loop = 0.9 + D + 0.5, t = (now % loop) - 0.9; p = Math.min(1, Math.max(0, t / D)); time = t; }
    const parts = taParts(def, prm), u = def[4];
    const lh = fs * 1.15, top = H / 2 - (lay.lines * lh) / 2 + lh * 0.78;
    // the centre of each group (letter, word or line) for scale and rotation
    const groups = {};
    lay.chars.forEach((c) => { if (c.sp) return; const id = u === 3 ? 'w' + c.wi : u === 4 ? 'l' + c.li : 'c' + c.ci; const r = groups[id] || (groups[id] = { a: 1e9, b: -1e9 }); r.a = Math.min(r.a, c.x); r.b = Math.max(r.b, c.x + c.w); });
    g.font = `800 ${Math.round(fs)}px Jakarta, Inter, sans-serif`; g.textBaseline = 'alphabetic'; g.fillStyle = '#FFFFFF';
    lay.chars.forEach((c) => {
      if (c.sp) return;
      const idx = u === 3 ? c.wi : u === 4 ? c.li : c.ci, N = u === 3 ? lay.nw : u === 4 ? lay.lines : lay.nc;
      let dx = 0, dy = 0, sc = 1, rot = 0, op = 1, blur = 0;
      parts.forEach((pt) => {
        const a = taAmount(def, pt, prm, p, time, idx, N) / 100;
        if (pt.pos) { dx += pt.pos[0] * fs * a; dy += pt.pos[1] * fs * a; }
        if (pt.sc != null) sc *= (100 + (pt.sc - 100) * a) / 100;
        if (pt.rot) rot += pt.rot * a;
        if (pt.op != null) op *= Math.min(100, Math.max(0, 100 + (pt.op - 100) * a)) / 100;
        if (pt.blur) blur += pt.blur * fs * a;
      });
      if (op <= 0.003) return;
      const grp = groups[u === 3 ? 'w' + c.wi : u === 4 ? 'l' + c.li : 'c' + c.ci];
      const cx = W / 2 + (grp.a + grp.b) / 2, cy = top + c.li * lh - fs * 0.36;
      g.save(); g.globalAlpha = op;
      if (blur > 0.3) g.filter = `blur(${(blur * 0.5).toFixed(1)}px)`;
      g.translate(cx + dx, cy + dy); g.rotate(rot * Math.PI / 180); g.scale(Math.max(0, sc), Math.max(0, sc));
      g.fillText(c.ch, W / 2 + c.x - cx, top + c.li * lh - cy);
      g.restore();
    });
  }
  const TA_SAMPLE = { 2: 'Smooth', 3: 'Hello world', 4: 'Smooth\nmotion' };
  const taText = () => { const t = ctx && ctx.text ? String(ctx.text).trim() : ''; return t ? t.slice(0, 40) : 'Smooth text'; };
  let taRaf = 0, taLast = 0;
  function taTick(now) {
    if (!shown('textanim')) { taRaf = 0; return; }
    taRaf = requestAnimationFrame(taTick);
    if (now - taLast < 30) return; taLast = now;
    const s = now / 1000, big = $('#taCv');
    if (big) { const d = taDef(taState.key); taDraw(big, d, taPrm(d[0]), d[4] === 4 && !/\r|\n/.test(taText()) ? taText().replace(/\s+(?=\S+$)/, '\n') : taText(), s); }
    $$('.ta-card canvas').forEach((cv) => { const d = taDef(cv.dataset.k); taDraw(cv, d, taPrm(d[0]), TA_SAMPLE[d[4]], s); });
  }
  const taSlider = (key, label, min, max, step, unit, tip, val) => `<label class="bx-p" title="${label} · ${tip}"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-ta="${key}"><input class="in" type="number" min="${min}" max="${max}" step="${step}" value="${val}" data-tan="${key}"><i>${unit}</i></label>`;
  function taParams() {
    const d = taDef(taState.key), p = taPrm(d[0]), out = [];
    if (d[3] === 'loop') out.push(taSlider('speed', 'Speed', 0.1, 3, 0.05, 'Hz', 'How many waves per second', p.speed));
    else out.push(taSlider('dur', 'Duration', 4, 90, 1, 'fr', 'How long the whole text takes, in frames: you can also move the two Progress keyframes', p.dur));
    out.push(taSlider('st', 'Stagger', 0, 100, 1, '%', '0: all together. 100: one after the other', p.st));
    out.push(taSlider('dist', 'Distance', 20, 300, 5, '%', 'How far the letters move, how blurred and how small they start', p.dist));
    out.push(`<div class="seg ta-ord" title="Order · Which letter or word goes first">${TA_ORDERS.map(([k, n]) => `<button data-tao="${k}" class="${p.order === k ? 'on' : ''}">${n}</button>`).join('')}</div>`);
    return out.join('');
  }
  const taName = (k) => taDef(k)[1];
  function doTextAnim(btn, key) {
    const d = taDef(key || taState.key), prm = taPrm(d[0]), parts = taParts(d, prm);
    remember('textanim:' + d[0]);
    return run(btn, host('nt_textAnim', { key: d[0], name: d[1], dir: d[3], unit: d[4], dur: Math.round(prm.dur), stagger: prm.st, speed: prm.speed, order: prm.order, replace: !!taState.replace,
      parts: parts.map((pt) => ({ props: { pos: pt.pos, sc: pt.sc, rot: pt.rot, op: pt.op, blur: pt.blur }, expr: taExpr(d, pt, prm), ease: pt.ease, speed: pt.speed, signed: pt.signed })) }),
    (r) => `“${tr(d[1])}” on ${plural(r.count, 'text layer')} · ${PPRO && ppOnly() ? 'One keyframe per frame on Motion and Opacity (Effect Controls)' : PPRO ? 'Its keyframes are on the Follower of the Text+ (Fusion page)' : d[3] === 'loop' ? 'Tune it with its Speed and Stagger sliders in Effect Controls' : 'Move its two Progress keyframes to change the timing'}`);
  }
  const TextAnim = {
    render(v) {
      const d = taDef(taState.key), list = TEXT_ANIMS.filter((a) => taState.filter === 'all' || a[3] === taState.filter);
      v.innerHTML = `<div class="bx-prev ta-prev" title="Preview · Your selected text, as After Effects will play it"><canvas id="taCv"></canvas><span class="bx-tag">${esc(d[1])}</span></div>
        <div class="seg ta-filter">${TA_FILTERS.map(([k, n]) => `<button data-taf="${k}" class="${taState.filter === k ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="ta-grid">${list.map((a) => `<button class="ta-card ${a[0] === d[0] ? 'on' : ''}" data-tak="${a[0]}" title="${a[1]} · ${a[2]}"><canvas data-k="${a[0]}"></canvas><span>${a[1]}</span></button>`).join('')}</div>
        <div class="bx-hint">${esc(d[2])}</div>${PPRO && ppOnly() ? `<div class="bx-hint">${esc('In Premiere Pro each text clip moves as one block: select several clips (one word each, for example) and they play one after the other')}</div>` : ''}
        <div class="bx-params">${taParams()}</div>
        ${opt('replace', 'Replace the uitoolkit animations already there', taState.replace, 'Off: it adds up with them (an appear, then an exit…)')}
        <div class="row"><button class="b main grow needs-comp" id="taGo" title="Add · On the selected text layers, at the playhead (or the layer start)">${ICON.textanim}<span class="lbl">Add</span></button><button class="b needs-comp" id="taRm" title="Remove · Takes every uitoolkit text animation off the selected layers">${ICON.trash}</button></div>`;
      $$('[data-taf]', v).forEach((b) => b.addEventListener('click', () => { taState.filter = b.dataset.taf; const l = TEXT_ANIMS.filter((x) => taState.filter === 'all' || x[3] === taState.filter); if (!l.some((x) => x[0] === taState.key)) taState.key = l[0][0]; taSave(); render(); }));
      $$('[data-tak]', v).forEach((b) => {
        b.addEventListener('click', () => { taState.key = b.dataset.tak; taSave(); render(); });
        b.addEventListener('dblclick', () => doTextAnim($('#taGo'), b.dataset.tak));
      });
      const per = () => (taState.per[taState.key] = taState.per[taState.key] || {});
      const sync = (key, val) => { per()[key] = val; taSave(); $$(`[data-ta="${key}"],[data-tan="${key}"]`, v).forEach((x) => { if (x !== document.activeElement) x.value = val; }); };
      $$('[data-ta]', v).forEach((r) => r.addEventListener('input', () => sync(r.dataset.ta, Number(r.value))));
      $$('[data-tan]', v).forEach((r) => { r.addEventListener('keydown', (e) => e.stopPropagation()); r.addEventListener('change', () => { const n = Math.max(Number(r.min), Math.min(Number(r.max), Number(r.value) || Number(r.min))); sync(r.dataset.tan, n); r.value = n; }); });
      $$('[data-tao]', v).forEach((b) => b.addEventListener('click', () => { per().order = b.dataset.tao; taSave(); $$('[data-tao]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      bindOpts(v, taState, taSave);
      $('#taGo', v).addEventListener('click', (e) => doTextAnim(e.currentTarget));
      $('#taRm', v).addEventListener('click', (e) => run(e.currentTarget, host('nt_textAnimRemove'), (r) => `Text animations removed · ${plural(r.count, 'layer')}`));
      const on = $('.ta-card.on', v); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
      if (!taRaf) taRaf = requestAnimationFrame(taTick);
    },
  };

  // ═════════════ RELIGHT: points of light on a layer (a cut-out person…), as if a real light shone on it. Each light
  // is a solid above the layer, with the layer's alpha as track matte: a round mask with a soft edge, a colour and a
  // blending mode (Overlay brightens what is there, Add pushes harder, Soft Light stays subtle). Its controls sit
  // in Effect Controls ("Light · Position", "Intensity", "Radius", "Softness", "Color"): keyframe them to follow
  // a flash. The preview is the real frame rendered by After Effects; drag a light to move it, its ring to resize it.
  const RL_MODES = [['natural', 'Natural', 'Brightens the layer like a real light (Overlay)'], ['strong', 'Strong', 'A harder light that also lifts the dark parts (Add)'], ['soft', 'Soft', 'A subtle touch of light (Soft Light)']];
  const RL_COLORS = [['#FFD2A1', 'Warm'], ['#FFF4E5', 'Daylight'], ['#A9C8FF', 'Cool'], ['#C9D9FF', 'Lightning'], ['#FF5FD2', 'Neon pink'], ['#FF4A3D', 'Red'], ['#5BE7FF', 'Cyan']];
  const rlPrefs = { color: '#FFD2A1', mode: 'natural', intensity: 70, soft: 70, ...store.get('relight', {}) };
  const rl = { target: null, lights: [], sel: 0, w: 1920, h: 1080, img: null, imgOk: false, drag: null, loading: false, pending: false };
  const rlHexRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const rlRgbHex = (c) => '#' + (c || [1, 1, 1]).slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  const rlCur = () => rl.lights[rl.sel] || null;
  // the frame: After Effects renders the comp at the playhead into a PNG, the panel waits for the file
  function rlWait(f, ms) {
    const fs = nreq('fs'), t0 = Date.now(); let last = -1;
    return new Promise((res, rej) => { const tick = () => { let s = -1; try { s = fs.statSync(f).size; } catch { /* not yet */ } if (s > 0 && s === last) return res(); last = s; if (Date.now() - t0 > ms) return rej(new Error('NO_GRAB')); setTimeout(tick, 90); }; tick(); });
  }
  async function rlFrame() {
    if (rl.loading) { rl.pending = true; return; }
    rl.loading = true; rlMsg('');
    try {
      if (!CEP) { const im = new Image(); im.onload = () => { rl.img = im; rl.imgOk = true; rlDraw(); }; im.src = 'aeframe.jpg'; return; }
      const path = nreq('path'), os = nreq('os'), fs = nreq('fs'), f = path.join(os.tmpdir(), `uitoolkit_light_${Date.now()}.png`);
      const r = await host('nt_relightFrame', { file: f });
      if (!r || !r.ok) { rlMsg(ERR[r && r.error] || (r && r.error) || 'The frame couldn’t be read'); return; }
      await rlWait(f, 15000);
      const data = 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
      try { fs.unlinkSync(f); } catch { /* temp */ }
      await new Promise((res) => { const im = new Image(); im.onload = () => { rl.img = im; rl.imgOk = true; res(); }; im.onerror = res; im.src = data; });
      rlDraw();
    } catch (e) { rlMsg(ERR[e.message] || 'The frame couldn’t be read'); } finally {
      rl.loading = false;
      if (rl.pending) { rl.pending = false; rlFrame(); }
    }
  }
  let rlTimer = 0;
  const rlFrameSoon = (ms = 250) => { clearTimeout(rlTimer); rlTimer = setTimeout(rlFrame, ms); };
  function rlMsg(t) { const m = $('#rlMsg'); if (m) { m.textContent = t || ''; m.hidden = !t; } }
  async function rlRefresh(useSel) {
    const r = await host('nt_relightInfo', { index: (rl.target && rl.target.index) || 0, sel: !!useSel });
    if (!r || !r.ok) { rl.target = null; rl.lights = []; if (shown('relight')) render(); return; }
    rl.w = r.w; rl.h = r.h; rl.target = r.target || null; rl.lights = r.lights || [];
    if (rl.sel >= rl.lights.length) rl.sel = Math.max(0, rl.lights.length - 1);
    if (shown('relight')) render();
    rlFrameSoon(10);
  }
  // canvas: the frame, then a handle per light (centre, and the ring that is its radius)
  function rlGeom() {
    const cv = $('#rlCv'); if (!cv) return null;
    const W = cv.clientWidth || 300, H = cv.clientHeight || 170, k = Math.min(W / rl.w, H / rl.h);
    return { cv, W, H, k, ox: (W - rl.w * k) / 2, oy: (H - rl.h * k) / 2 };
  }
  function rlDraw() {
    const G = rlGeom(); if (!G) return;
    const { cv, W, H, k, ox, oy } = G, dpr = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    g.fillStyle = '#000'; g.fillRect(ox, oy, rl.w * k, rl.h * k);
    if (rl.img && rl.imgOk) g.drawImage(rl.img, ox, oy, rl.w * k, rl.h * k);
    if (!CEP && rl.img) { // browser preview only: an idea of the light (After Effects renders the real one)
      g.save(); g.beginPath(); g.rect(ox, oy, rl.w * k, rl.h * k); g.clip();
      rl.lights.forEach((L) => { const x = ox + L.x * k, y = oy + L.y * k, R = Math.max(2, L.radius * k), c = rlRgbHex(L.color); const gr = g.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.globalCompositeOperation = L.mode === 'strong' ? 'lighter' : L.mode === 'soft' ? 'soft-light' : 'overlay'; g.globalAlpha = L.intensity / 100; g.fillStyle = gr; g.fillRect(x - R, y - R, 2 * R, 2 * R); });
      g.restore();
    }
    rl.lights.forEach((L, i) => {
      const x = ox + L.x * k, y = oy + L.y * k, R = Math.max(4, L.radius * k), on = i === rl.sel;
      g.save();
      g.setLineDash(on ? [5, 4] : [2, 5]); g.lineWidth = 1; g.strokeStyle = on ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.35)';
      g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.shadowColor = rlRgbHex(L.color); g.shadowBlur = on ? 14 : 8;
      g.fillStyle = rlRgbHex(L.color); g.beginPath(); g.arc(x, y, on ? 7 : 5.5, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0; g.lineWidth = on ? 2 : 1.5; g.strokeStyle = on ? '#FFFFFF' : 'rgba(255,255,255,.7)'; g.stroke();
      g.fillStyle = '#FFFFFF'; g.font = '700 10px Inter, sans-serif'; g.textAlign = 'center'; g.fillText(String(L.n || i + 1), x, y - (on ? 12 : 10));
      g.restore();
    });
  }
  function rlHit(e) {
    const G = rlGeom(); if (!G) return null;
    const r = G.cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const at = { x: (px - G.ox) / G.k, y: (py - G.oy) / G.k, px, py };
    let best = null;
    rl.lights.forEach((L, i) => {
      const x = G.ox + L.x * G.k, y = G.oy + L.y * G.k, d = Math.hypot(px - x, py - y), R = Math.max(4, L.radius * G.k);
      if (d <= 12 && (!best || best.d > d)) best = { i, kind: 'move', d };
      else if (Math.abs(d - R) <= 7 && !best) best = { i, kind: 'size', d: Math.abs(d - R) + 12 };
    });
    return { at, hit: best, G };
  }
  // what the panel sends to After Effects for the selected light (only the fields given)
  const rlSet = (L, fields) => host('nt_relightSet', { light: L.index, ...fields }).then((r) => { if (r && !r.ok) status(ERR[r.error] || r.error, 'err'); const k = L.keys || {}; if (Object.keys(fields).some((f) => k[f === 'x' || f === 'y' ? 'pos' : f])) rlRefresh(false); else rlFrameSoon(); return r; });
  function rlBindCanvas(cv) {
    cv.addEventListener('pointerdown', (e) => {
      const h = rlHit(e); if (!h || !h.hit) return;
      rl.sel = h.hit.i; const L = rl.lights[rl.sel];
      rl.drag = { kind: h.hit.kind, L, dx: L.x - h.at.x, dy: L.y - h.at.y };
      cv.setPointerCapture(e.pointerId); rlParamsSync(); rlDraw();
    });
    cv.addEventListener('pointermove', (e) => {
      const h = rlHit(e); if (!h) return;
      if (!rl.drag) { cv.style.cursor = h.hit ? (h.hit.kind === 'move' ? 'grab' : 'ew-resize') : 'crosshair'; return; }
      const L = rl.drag.L;
      if (rl.drag.kind === 'move') { L.x = Math.round(h.at.x + rl.drag.dx); L.y = Math.round(h.at.y + rl.drag.dy); }
      else L.radius = Math.max(5, Math.round(Math.hypot(h.at.x - L.x, h.at.y - L.y)));
      cv.style.cursor = rl.drag.kind === 'move' ? 'grabbing' : 'ew-resize';
      rlDraw(); if (rl.drag.kind === 'size') rlParamsSync();
    });
    const up = () => { if (!rl.drag) return; const { L, kind } = rl.drag; rl.drag = null; rlSet(L, kind === 'move' ? { x: L.x, y: L.y } : { radius: L.radius }); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('dblclick', (e) => { const h = rlHit(e); if (!h || h.hit || !rl.target) return; rlAdd($('#rlAdd'), { x: Math.round(h.at.x), y: Math.round(h.at.y) }); });
  }
  async function rlAdd(btn, at) {
    const r = await run(btn, host('nt_relightAdd', { index: rl.target ? rl.target.index : 0, color: rlHexRgb(rlPrefs.color), intensity: rlPrefs.intensity, soft: rlPrefs.soft, mode: rlPrefs.mode, ...(at || {}) }),
      (x) => `Light ${x.light.n} on “${x.target.name}” · Drag it in the preview and tune it here`);
    if (r && r.ok) { rl.target = r.target; rl.lights = r.lights; rl.sel = Math.max(0, rl.lights.findIndex((L) => L.index === r.light.index)); render(); rlFrameSoon(10); }
  }
  const RL_DIAMOND = '<svg viewBox="0 0 16 16"><path d="M8 2.2 13.8 8 8 13.8 2.2 8Z"/></svg>';
  // a keyframe at the playhead for that control: filled when there is one there, outlined when it is animated
  const rlKeyBtn = (k) => { const L = rlCur() || {}; const n = (L.keys || {})[k] || 0, at = (L.at || {})[k]; return `<button class="rl-key ${at ? 'on' : n ? 'anim' : ''}" data-rlk="${k}" title="Keyframe · ${at ? 'Remove the keyframe at the playhead' : 'Add a keyframe at the playhead'}">${RL_DIAMOND}</button>`; };
  const rlSlider = (key, label, min, max, step, unit, tip, val) => `<div class="bx-p rl-p" title="${label} · ${tip}"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-rl="${key}"><input class="in" type="number" min="${min}" max="${max}" step="${step}" value="${val}" data-rln="${key}"><i>${unit}</i>${rlKeyBtn(key)}</div>`;
  function rlParamsSync() { const L = rlCur(); if (!L) return; ['intensity', 'radius', 'soft'].forEach((k) => $$(`[data-rl="${k}"],[data-rln="${k}"]`).forEach((x) => { if (x !== document.activeElement) x.value = L[k]; })); $$('[data-rlxy]').forEach((x) => { if (x !== document.activeElement) x.value = L[x.dataset.rlxy]; }); $$('.rl-chip').forEach((c, i) => c.classList.toggle('on', i === rl.sel)); }
  function rlParamsHTML() {
    const L = rlCur(); if (!L) return '';
    const big = Math.round(Math.max(rl.w, rl.h) * 1.5);
    return `<div class="bx-params">
        <div class="bx-p rl-p rl-pos" title="Position · Where the light is, in comp pixels (you can also drag it in the preview)"><span>Position</span><span class="rl-xy"><label>X<input class="in" type="number" step="1" value="${L.x}" data-rlxy="x"></label><label>Y<input class="in" type="number" step="1" value="${L.y}" data-rlxy="y"></label></span><i>px</i>${rlKeyBtn('pos')}</div>
        ${rlSlider('intensity', 'Intensity', 0, 100, 1, '%', 'How strong the light is (keyframe it for a flash)', L.intensity)}
        ${rlSlider('radius', 'Radius', 5, big, 1, 'px', 'How far the light reaches', L.radius)}
        ${rlSlider('soft', 'Softness', 0, 100, 1, '%', '0: a hard spot. 100: a smooth fall-off from the middle', L.soft)}
      </div>
      <div class="rl-colors" title="Color · The color of this light">${rlKeyBtn('color')}${RL_COLORS.map(([c, n]) => `<button class="rl-sw ${rlRgbHex(L.color) === c ? 'on' : ''}" data-rlc="${c}" title="${n}" style="background:${c}"></button>`).join('')}<label class="rl-pick" title="Any color"><input type="color" id="rlColor" value="${rlRgbHex(L.color).toLowerCase()}"></label></div>
      <div class="seg rl-modes">${RL_MODES.map(([k, n, t]) => `<button data-rlm="${k}" class="${L.mode === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div>`;
  }
  const Relight = {
    render(v) {
      const T = rl.target, L = rlCur();
      v.innerHTML = `<div class="rl-stage" title="Preview · The frame at the playhead. Drag a light to move it, its ring to change its size. Double-click to add a light there"><canvas id="rlCv"></canvas><div class="rl-msg" id="rlMsg" hidden></div>${T ? '' : `<div class="rl-empty">Select the layer to light (a cut-out person, a product…), then add a light</div>`}<button class="ib rl-ref" id="rlRef" title="Refresh · The frame at the playhead, and the selected layer">${ICON.reload}</button></div>
        ${T ? `<div class="rl-head"><span class="rl-tg" title="The layer these lights are on">${esc(T.name)}</span><div class="rl-chips">${rl.lights.map((x, i) => `<button class="rl-chip ${i === rl.sel ? 'on' : ''}" data-rli="${i}"><i style="background:${rlRgbHex(x.color)}"></i>${x.n}</button>`).join('')}</div></div>` : ''}
        ${L ? rlParamsHTML() : `<div class="bx-hint">${T ? 'No light on this layer yet: add one, then move it in the preview' : 'Each light can be moved, resized and colored, and a layer can have several'}</div>`}
        <div class="row"><button class="b main grow needs-comp" id="rlAdd" title="Add a light · On the selected layer (or the one shown)">${ICON.relight}<span class="lbl">Add a light</span></button>${L ? `<button class="b needs-comp" id="rlRm" title="Delete this light">${ICON.trash}</button>` : ''}</div>`;
      const cv = $('#rlCv', v);
      const G0 = () => { const st = $('.rl-stage', v); if (!st) return; const w = st.clientWidth || 300; st.style.height = Math.round(Math.min(300, Math.max(140, w * rl.h / rl.w))) + 'px'; };
      G0(); rlBindCanvas(cv); rlDraw();
      $('#rlRef', v).addEventListener('click', () => rlRefresh(true));
      $('#rlAdd', v).addEventListener('click', (e) => rlAdd(e.currentTarget));
      if ($('#rlRm', v)) $('#rlRm', v).addEventListener('click', async (e) => { const x = rlCur(); if (!x) return; const r = await run(e.currentTarget, host('nt_relightRemove', { light: x.index }), `Light ${x.n} deleted`); if (r && r.ok) rlRefresh(false); });
      $$('[data-rli]', v).forEach((b) => b.addEventListener('click', () => { rl.sel = Number(b.dataset.rli); render(); rlDraw(); }));
      const setK = (k, val) => { const x = rlCur(); if (!x) return; x[k] = val; if (k !== 'radius') { rlPrefs[k] = val; store.set('relight', rlPrefs); } rlDraw(); };
      $$('[data-rl]', v).forEach((r) => {
        r.addEventListener('input', () => { setK(r.dataset.rl, Number(r.value)); $$(`[data-rln="${r.dataset.rl}"]`, v).forEach((x) => (x.value = r.value)); });
        r.addEventListener('change', () => { const x = rlCur(); if (x) rlSet(x, { [r.dataset.rl]: Number(r.value) }); });
      });
      $$('[data-rln]', v).forEach((r) => { r.addEventListener('keydown', (e) => e.stopPropagation()); r.addEventListener('change', () => { const n = Math.max(Number(r.min), Math.min(Number(r.max), Number(r.value) || 0)); r.value = n; setK(r.dataset.rln, n); $$(`[data-rl="${r.dataset.rln}"]`, v).forEach((x) => (x.value = n)); const x = rlCur(); if (x) rlSet(x, { [r.dataset.rln]: n }); }); });
      const setColor = (hex) => { const x = rlCur(); if (!x) return; x.color = rlHexRgb(hex); rlPrefs.color = hex.toUpperCase(); store.set('relight', rlPrefs); $$('.rl-sw', v).forEach((s) => s.classList.toggle('on', s.dataset.rlc === hex.toUpperCase())); const ch = $(`[data-rli="${rl.sel}"] i`, v); if (ch) ch.style.background = hex; rlDraw(); rlSet(x, { color: x.color }); };
      $$('[data-rlc]', v).forEach((b) => b.addEventListener('click', () => { setColor(b.dataset.rlc); const p = $('#rlColor', v); if (p) p.value = b.dataset.rlc.toLowerCase(); }));
      if ($('#rlColor', v)) $('#rlColor', v).addEventListener('change', (e) => setColor(e.target.value));
      $$('[data-rlxy]', v).forEach((r) => { r.addEventListener('keydown', (e) => e.stopPropagation()); r.addEventListener('change', () => { const x = rlCur(); if (!x) return; x[r.dataset.rlxy] = Math.round(Number(r.value) || 0); r.value = x[r.dataset.rlxy]; rlDraw(); rlSet(x, { x: x.x, y: x.y }); }); });
      $$('[data-rlk]', v).forEach((b) => b.addEventListener('click', async (e) => { e.preventDefault(); e.stopPropagation(); const x = rlCur(); if (!x) return; const r = await host('nt_relightKey', { light: x.index, key: b.dataset.rlk }); if (!r || !r.ok) return status(ERR[r && r.error] || (r && r.error) || 'Something went wrong', 'err'); status(r.on ? 'Keyframe added at the playhead' : 'Keyframe removed', 'done', true); rlRefresh(false); }));
      $$('[data-rlm]', v).forEach((b) => b.addEventListener('click', () => { const x = rlCur(); if (!x) return; x.mode = b.dataset.rlm; rlPrefs.mode = x.mode; store.set('relight', rlPrefs); $$('[data-rlm]', v).forEach((y) => y.classList.toggle('on', y === b)); rlDraw(); rlSet(x, { mode: x.mode }); }));
      if (Date.now() - (rl.at || 0) > 2500) { rl.at = Date.now(); rlRefresh(true); }
    },
  };


  // ═════════════ PRECOMPS for the mask, fluid motion and face tracking: After Effects renders the part of the
  // precomp that is used, frame by frame (PNG), the panel turns them into a temporary ProRes file (with alpha),
  // and the tool reads it like a video file. Before the used part, the file starts with empty frames, so the
  // times stay those of the precomp. A render is kept 5 minutes (picking the person, then cutting out).
  const cpCache = new Map();
  function cpWait(dir, n, onStep) {
    const fs = nreq('fs'), path = nreq('path'), t0 = Date.now(), limit = 60e3 + n * 3000;
    let lastN = -1, lastSize = -1;
    return new Promise((res, rej) => {
      const tick = () => {
        let files = []; try { files = fs.readdirSync(dir).filter((f) => /^f_\d+\.png$/.test(f)); } catch { /* not yet */ }
        if (files.length !== lastN) { lastN = files.length; onStep(files.length); }
        if (files.length >= n) {
          let s = -1; try { s = fs.statSync(path.join(dir, files.sort().pop())).size; } catch { /* writing */ }
          if (s > 0 && s === lastSize) return res(); lastSize = s;
        }
        if (Date.now() - t0 > limit) return rej(new Error('COMP_RENDER'));
        setTimeout(tick, 150);
      };
      tick();
    });
  }
  async function compProxy(info) {
    const fs = nreq('fs'), path = nreq('path'), os = nreq('os'), cp = nreq('child_process');
    const key = `${info.cid}|${info.a.toFixed(3)}|${info.b.toFixed(3)}|${info.fps}`, c = cpCache.get(key);
    if (c && Date.now() - c.t < 5 * 60e3 && fs.existsSync(c.file)) return c.file;
    const ff = binPath('ffmpeg'); if (!ff) throw new Error('COMP_RENDER');
    const stamp = Date.now(), dir = path.join(os.tmpdir(), `uitoolkit_comp_${info.cid}_${stamp}`), out = path.join(os.tmpdir(), `uitoolkit_comp_${info.cid}_${stamp}.mov`);
    fs.mkdirSync(dir, { recursive: true });
    status(`Rendering the precomp “${info.name}”… (After Effects is busy until it’s done)`);
    try {
      const a0 = Math.round(info.a * info.fps) / info.fps; // on the frame grid: proxy frame k ↔ precomp time k / fps
      const r = await host('nt_compGrab', { index: info.index, a: a0, b: info.b, fps: info.fps, dir });
      if (!r || !r.ok) throw new Error((r && r.error) || 'COMP_RENDER');
      if (r.grab) await cpWait(dir, r.n, (k) => status(`Rendering the precomp · ${k}/${r.n}`)); // frame by frame: written a moment later
      status('Preparing the precomp…');
      // the input: the image sequence (numbered from the precomp's frame, as After Effects names it) or the movie
      let input;
      if (r.seq) { const m = /^(.*?)(\d+)\.(\w+)$/.exec(r.first); input = ['-framerate', String(info.fps), '-start_number', String(m ? Number(m[2]) : 1), '-i', path.join(dir, m ? `${m[1]}%0${m[2].length}d.${m[3]}` : 'f_%05d.png')]; }
      else input = ['-i', r.file];
      const pad = [`fps=${info.fps}`, 'format=rgba', ...(a0 > 0.0005 ? [`tpad=start=${Math.round(a0 * info.fps)}:start_mode=add:color=black@0`] : [])].join(',');
      await new Promise((res, rej) => {
        const p = cp.spawn(ff, ['-hide_banner', '-loglevel', 'error', '-y', ...input, '-an', '-vf', pad, '-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0', '-r', String(info.fps), out], { windowsHide: true });
        let err = ''; p.stderr.on('data', (d) => (err += d)); p.on('error', rej);
        p.on('close', (code) => (code === 0 && fs.existsSync(out) ? res() : rej(new Error(err.trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ') || 'COMP_RENDER'))));
      });
    } finally { try { fs.rmSync ? fs.rmSync(dir, { recursive: true, force: true }) : null; } catch { /* temp */ } }
    for (const [k, v] of cpCache) { if (Date.now() - v.t > 5 * 60e3) { try { fs.unlinkSync(v.file); } catch { /* gone */ } cpCache.delete(k); } }
    cpCache.set(key, { file: out, t: Date.now() });
    return out;
  }
  // the info of the mask, fluid and face tools: a precomp gets its rendered file as "path"
  async function infoProxy(fn, args) {
    const info = await host(fn, args);
    if (!info || !info.ok || !info.comp || !NODE) return info;
    try { info.path = await compProxy(info); } catch (e) { return { ok: false, error: ERR[e.message] ? e.message : 'COMP_RENDER' }; }
    return info;
  }

  // ═════════════ AI FILES. The engines and the small models ship inside the panel (bin/). The big models (mask,
  // voice) are downloaded once into the uitoolkit folder: from nothilabs.com (in parts of 24 MB), else from their
  // public home on Hugging Face (or its mirror). Each file is checked (size and SHA-256) before it is used.
  // once: the AI tools no longer start on "only the work area" (they work on the selected layer's visible part)
  if (!store.get('mig35', false)) { ['mask', 'voice', 'fluid2', 'face', 'colorMatch'].forEach((k) => { const v = store.get(k, null); if (v) { v.wa = false; v.sel = true; store.set(k, v); } }); store.set('mig35', true); }
  const AI_SITE = 'https://nothilabs.com/ai/', AI_GH = 'https://github.com/Nothigra/Nothi/releases/download/ai/';
  const AI_SPECS = {
    model: { name: 'birefnet_lite.onnx', size: 224005088, sha256: '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333', parts: 10 },
    modnet: { name: 'modnet.onnx', size: 25888640, sha256: '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9', parts: 2 },
    voice: { name: 'voice_htdemucs_ft_vocals.bin', size: 83994361, sha256: '19186500a45a551a034d96e9500415ebe73c8bd570bf55337ddc8cc8f53a9120', parts: 4 },
  };
  const AI_ALT = {
    model: ['https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/main/onnx/model.onnx', 'https://hf-mirror.com/onnx-community/BiRefNet_lite-ONNX/resolve/main/onnx/model.onnx'],
    modnet: ['https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx', 'https://hf-mirror.com/Xenova/modnet/resolve/main/onnx/model.onnx'],
    voice: ['https://huggingface.co/datasets/Retrobear/demucs.cpp/resolve/main/ggml-model-htdemucs_ft_vocals-4s-f16.bin', 'https://hf-mirror.com/datasets/Retrobear/demucs.cpp/resolve/main/ggml-model-htdemucs_ft_vocals-4s-f16.bin'],
  };
  // a tool shipped in the panel (bin/win or bin/mac); on a Mac the folder is cleared of the download quarantine once
  let binClean = false;
  function toolPath(name) {
    const p = binPath(name); if (!p) return null;
    if (IS_MAC && !binClean) { binClean = true; try { nreq('child_process').execFileSync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', nreq('path').dirname(p)], { stdio: 'ignore' }); } catch { /* not quarantined */ } }
    return p;
  }
  const modelsDir = () => nreq('path').join(extDir(), 'bin', 'models');
  // ── colours: a frame read here must have exactly the colours After Effects shows. A video stores its picture as
  // Y'CbCr: the way back to RGB (BT.709 for HD, BT.601 for SD) and the range of the values (video 16-235 or full
  // 0-255) come from the file's tags, else the same guess as After Effects. Every conversion says them out loud.
  const vidColors = {};
  function srcColor(ff, file) {
    if (vidColors[file]) return vidColors[file];
    let txt = '';
    try { txt = String(nreq('child_process').spawnSync(ff, ['-hide_banner', '-i', file], { windowsHide: true, timeout: 20000 }).stderr || ''); } catch { /* the guess below */ }
    const line = (/Stream #[^\n]*Video:[^\n]*/.exec(txt) || [''])[0], pm = /Video: [^,]+, ([a-z0-9_]+)(?:\(([^)]*)\))?/.exec(line) || [];
    const fmt = pm[1] || '', tags = (pm[2] || '').split(/[,/]\s*/).map((x) => x.trim()), wh = /, (\d{2,5})x(\d{2,5})/.exec(line), H = wh ? Number(wh[2]) : 1080;
    const tm = tags.find((x) => /^(bt709|bt470bg|smpte170m|bt601|bt2020nc|bt2020c|fcc|smpte240m)$/.test(x));
    const m = tm ? ({ bt470bg: 'bt601', smpte170m: 'bt601', bt601: 'bt601', bt2020nc: 'bt2020', bt2020c: 'bt2020' }[tm] || tm) : H >= 720 ? 'bt709' : 'bt601';
    const r = tags.includes('pc') || /^yuvj/.test(fmt) ? 'pc' : 'tv';
    return (vidColors[file] = { m, r });
  }
  // swscale's careful mode: its quick one shifts colours by a level or two
  const ACC = '+accurate_rnd+full_chroma_int';
  const vfIn = (ff, file) => { const c = srcColor(ff, file); return `in_color_matrix=${c.m}:in_range=${c.r}:flags=bicubic${ACC}`; };
  // JPEG frames between the tools: BT.601, full range (what every JPEG reader expects)
  const JPG_OUT = 'out_color_matrix=bt601:out_range=pc', JPG_IN = 'in_color_matrix=bt601:in_range=pc';
  const withFlags = (pre) => (/flags=/.test(pre || '') ? pre : [pre, `flags=bicubic${ACC}`].filter(Boolean).join(':'));
  // a clip written for After Effects: ProRes 422 HQ in BT.709, tagged (else a Motion JPEG .mov). pre: the scale's
  // other options (size, how the frames coming in are coded)
  const CLIP_TRIES = (pre) => [
    ['mov', `scale=${withFlags(pre)}:out_color_matrix=bt709:out_range=tv,format=yuv422p10le`, ['-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']],
    ['mov', `scale=${withFlags(pre)}:${JPG_OUT},format=yuvj444p`, ['-c:v', 'mjpeg', '-q:v', '2', '-colorspace', 'bt470bg', '-color_range', 'pc']],
  ];
  // Fast: MODNet (small, quick on any computer). Balanced and Best: BiRefNet (the whole body, fine hair; best on a graphics card)
  const AI_SETS = { mask: ['model'], maskFast: ['modnet'], voice: ['voice'] };
  const mkSet = () => (mkState.q === 'fast' || mkState.q === 'instant' ? 'maskFast' : 'mask');
  function aiDir() { return nlDir('ai'); }
  function aiOk(F) {
    const fs = nreq('fs'), path = nreq('path'), f = path.join(aiDir(), F.name), mark = f + '.ok';
    try { const st = fs.statSync(f); if (st.size !== F.size) return false; return fs.readFileSync(mark, 'utf8') === `${F.size}:${F.sha256}:${Math.round(st.mtimeMs)}`; } catch { return false; }
  }
  function aiCheck(F) {
    const fs = nreq('fs'), path = nreq('path'), crypto = nreq('crypto'), f = path.join(aiDir(), F.name);
    const st = fs.statSync(f); if (st.size !== F.size) return false;
    if (F.sha256) {
      const h = crypto.createHash('sha256'), fd = fs.openSync(f, 'r'), b = Buffer.alloc(1 << 22); let n;
      while ((n = fs.readSync(fd, b, 0, b.length, null)) > 0) h.update(n === b.length ? b : b.subarray(0, n));
      fs.closeSync(fd); if (h.digest('hex') !== F.sha256) return false;
    }
    fs.writeFileSync(f + '.ok', `${F.size}:${F.sha256}:${Math.round(fs.statSync(f).mtimeMs)}`);
    if (IS_MAC) { try { fs.chmodSync(f, 0o755); } catch { /* fine */ } }
    return true;
  }
  // keys: 'mask' / 'voice' or a list of file keys. Resolves { key: path }.
  async function ensureFiles(keys, onMsg, job) {
    const fs = nreq('fs'), path = nreq('path'), list = (typeof keys === 'string' ? AI_SETS[keys] : keys.reduce((a, k) => a.concat(AI_SETS[k] || [k]), [])).map((k) => [k, AI_SPECS[k]]);
    const out = {}, need = list.filter(([, F]) => !aiOk(F)), total = need.reduce((a, [, F]) => a + F.size, 0);
    let before = 0;
    // one progress for the whole download: it never goes back, even when another source takes over
    let shown = 0;
    const msg = (got) => { const p = total ? Math.min(100, ((before + got) / total) * 100) : 100; if (p > shown) shown = p; onMsg(`Getting the AI files (only once) · ${Math.round(shown)}%`, shown); };
    for (const [k, F] of list) {
      const dest = path.join(aiDir(), F.name); out[k] = dest;
      if (aiOk(F)) continue;
      let done = false; const tried = [];
      const note = (u, e) => tried.push(`${u} → ${e ? e.message || e : 'the file is not the right one (size or SHA-256)'}`);
      // 1. nothilabs.com, in parts (or whole when small)
      try {
        if (F.parts > 1) {
          const tmp = dest + '.' + Date.now().toString(36) + '.part'; try { fs.unlinkSync(tmp); } catch { /* none */ }
          let got = 0;
          for (let i = 0; i < F.parts; i++) {
            const p = `${dest}.p${i}`;
            await downloadAny(`${AI_SITE}${F.name}.${String(i).padStart(2, '0')}`, p, (g) => msg(got + g), job);
            const b = fs.readFileSync(p); fs.appendFileSync(tmp, b); got += b.length; fs.unlinkSync(p);
          }
          try { fs.unlinkSync(dest); } catch { /* none */ } fs.renameSync(tmp, dest);
        } else await downloadAny(AI_SITE + F.name, dest, (g) => msg(g), job, F.size);
        done = aiCheck(F); if (!done) note(AI_SITE + F.name);
      } catch (e) { if (e.message === 'CANCELLED') throw e; note(AI_SITE + F.name, e); }
      // 2. its public home (Hugging Face, then its mirror), then the GitHub mirror: the whole file
      for (const u of (AI_ALT[k] || []).concat([AI_GH + F.name])) {
        if (done) break;
        try { await downloadAny(u, dest, (g) => msg(g), job, F.size); done = aiCheck(F); if (!done) note(u); } catch (e) { if (e.message === 'CANCELLED') throw e; note(u, e); }
      }
      if (!done) {
        try { fs.unlinkSync(dest); } catch { /* nothing */ }
        try { fs.writeFileSync(path.join(aiDir(), 'download-log.txt'), `${new Date().toISOString()} ${F.name}\n${tried.join('\n')}\n`); } catch { /* fine */ }
        const last = (tried[tried.length - 1] || '').split(' → ').pop().replace(/\s+/g, ' ').slice(0, 120);
        throw new Error(`${tr('Couldn’t get the AI files: check the connection and try again')}${last ? ` · ${last}` : ''} · ${tr('Details in uitoolkit › ai › download-log.txt')}`);
      }
      before += F.size;
    }
    return out;
  }

  // ═════════════ CHARACTER MASK: the person in a video cut out on every frame.
  // BiRefNet (MIT) through ONNX Runtime (MIT), on the graphics card when it can (DirectML on Windows, Core ML on
  // macOS), else the processor. Then, here: soft edges that follow the picture (hair, fur), holes filled, stray
  // spots removed, and the frames compared with their neighbours so nothing flickers or vanishes for a frame.
  // Retouch: paint what to keep or remove on a frame, it follows the person on the frames around.
  const mkState = { q: 'balanced', out: 'cutout', smooth: true, soft: 2, wa: false, sel: true, who: 'all', pick: null, ...store.get('mask', {}) };
  const MK_Q = { instant: 480, fast: 720, balanced: 1080, best: 1440 }; // the short side of the mask
  // a grayscale PNG (8 bits), written and read here
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function pngGray(w, h, px, level = 4) {
    const zlib = nreq('zlib'), raw = Buffer.alloc((w + 1) * h);
    for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; Buffer.from(px.buffer, px.byteOffset + y * w, w).copy(raw, y * (w + 1) + 1); }
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 0; ih[10] = 0; ih[11] = 0; ih[12] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level })), chunk('IEND', Buffer.alloc(0))]);
  }
  function readGray(file, w, h) { // the PNGs written above (filter 0 on every row)
    const zlib = nreq('zlib'), b = nreq('fs').readFileSync(file); let o = 8; const idat = [];
    while (o < b.length) { const len = b.readUInt32BE(o), type = b.toString('latin1', o + 4, o + 8); if (type === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len)); o += 12 + len; }
    const raw = zlib.inflateSync(Buffer.concat(idat)), px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) px.set(raw.subarray(y * (w + 1) + 1, y * (w + 1) + 1 + w), y * w);
    return px;
  }
  // ── picture maths (Float32, values 0..1)
  function boxBlur(src, w, h, r, out) { // mean over a (2r+1)² square, edges clamped; running sums, row by row
    const tmp = new Float32Array(w * h), k = 1 / (2 * r + 1); out = out || new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const o = y * w, last = o + w - 1; let s = src[o] * (r + 1);
      for (let x = 1; x <= r; x++) s += src[x < w ? o + x : last];
      for (let x = 0; x < w; x++) { tmp[o + x] = s * k; const add = x + r + 1, sub = x - r; s += src[add < w ? o + add : last] - src[sub > 0 ? o + sub : o]; }
    }
    const col = new Float32Array(w);
    for (let x = 0; x < w; x++) col[x] = tmp[x] * (r + 1);
    for (let y = 1; y <= r; y++) { const o = Math.min(h - 1, y) * w; for (let x = 0; x < w; x++) col[x] += tmp[o + x]; }
    for (let y = 0; y < h; y++) {
      const o = y * w, ao = Math.min(h - 1, y + r + 1) * w, so = Math.max(0, y - r) * w;
      for (let x = 0; x < w; x++) { out[o + x] = col[x] * k; col[x] += tmp[ao + x] - tmp[so + x]; }
    }
    return out;
  }
  // fast guided filter: the matte's edges follow the picture (hair, fur, motion blur), computed at 1/s size
  function guidedRefine(rgb, alpha, w, h) {
    const s = w * h > 1.2e6 ? 3 : 2, sw = Math.ceil(w / s), sh = Math.ceil(h / s), n = sw * sh;
    const I = new Float32Array(n), P = new Float32Array(n), II = new Float32Array(n), IP = new Float32Array(n);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const X = Math.min(w - 1, x * s), Y = Math.min(h - 1, y * s), k = Y * w + X, j = y * sw + x;
      const g = (rgb[k * 3] * 0.299 + rgb[k * 3 + 1] * 0.587 + rgb[k * 3 + 2] * 0.114) / 255, a = alpha[k] / 255;
      I[j] = g; P[j] = a; II[j] = g * g; IP[j] = g * a;
    }
    const r = Math.max(2, Math.round(Math.min(sw, sh) / 90)), eps = 0.0008;
    const mI = boxBlur(I, sw, sh, r), mP = boxBlur(P, sw, sh, r), mII = boxBlur(II, sw, sh, r), mIP = boxBlur(IP, sw, sh, r);
    const A = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = mII[i] - mI[i] * mI[i], c = mIP[i] - mI[i] * mP[i]; A[i] = c / (v + eps); B[i] = mP[i] - A[i] * mI[i]; }
    const mA = boxBlur(A, sw, sh, r), mB = boxBlur(B, sw, sh, r), band = boxBlur(P, sw, sh, r * 2);
    const out = new Uint8Array(w * h);
    // bilinear lookups precomputed per column / row (no work per pixel beyond a few multiplies)
    const X0 = new Int32Array(w), X1 = new Int32Array(w), AX = new Float32Array(w);
    for (let x = 0; x < w; x++) { const fx = Math.min(sw - 1, x / s); X0[x] = fx | 0; X1[x] = Math.min(sw - 1, X0[x] + 1); AX[x] = fx - X0[x]; }
    for (let y = 0; y < h; y++) {
      const fy = Math.min(sh - 1, y / s), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ay = fy - y0, r0 = y0 * sw, r1 = y1 * sw;
      for (let x = 0; x < w; x++) {
        const x0 = X0[x], x1 = X1[x], ax = AX[x], k = y * w + x;
        const bd = (band[r0 + x0] * (1 - ax) + band[r0 + x1] * ax) * (1 - ay) + (band[r1 + x0] * (1 - ax) + band[r1 + x1] * ax) * ay;
        if (bd < 0.02 || bd > 0.98) { out[k] = alpha[k]; continue; } // inside or outside: the AI's answer as is
        const a1 = (mA[r0 + x0] * (1 - ax) + mA[r0 + x1] * ax) * (1 - ay) + (mA[r1 + x0] * (1 - ax) + mA[r1 + x1] * ax) * ay;
        const b1 = (mB[r0 + x0] * (1 - ax) + mB[r0 + x1] * ax) * (1 - ay) + (mB[r1 + x0] * (1 - ax) + mB[r1 + x1] * ax) * ay;
        const g = (rgb[k * 3] * 0.299 + rgb[k * 3 + 1] * 0.587 + rgb[k * 3 + 2] * 0.114) / 255, q = a1 * g + b1, a0 = alpha[k] / 255;
        const v = a0 > 0.97 ? Math.max(q, 0.9) : a0 < 0.03 ? Math.min(q, 0.1) : q; // keep the core solid
        out[k] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
      }
    }
    return out;
  }
  // stray spots off, small holes inside the person filled; prev: the last frame's kept cells (follows the person)
  function cleanMatte(a, w, h, prev, sel) { // sel: {x, y} the person clicked (first frame), then follow only that person
    const s = 4, gw = Math.ceil(w / s), gh = Math.ceil(h / s), n = gw * gh, on = new Uint8Array(n);
    for (let y = 0; y < h; y++) { const row = ((y / s) | 0) * gw, o = y * w; for (let x = 0; x < w; x++) if (a[o + x] > 127) on[row + ((x / s) | 0)] = 1; }
    const lab = new Int32Array(n).fill(-1), sizes = [], touch = [], stack = new Int32Array(n), cut = new Uint8Array(n);
    const flood = (start, val) => { let sp = 0, size = 0, edge = false; const id = sizes.length; stack[sp++] = start; lab[start] = id;
      while (sp) { const i = stack[--sp], x = i % gw, y = (i / gw) | 0; size++; if (x === 0 || y === 0 || x === gw - 1 || y === gh - 1) edge = true;
        if (x > 0 && lab[i - 1] < 0 && on[i - 1] === val) { lab[i - 1] = id; stack[sp++] = i - 1; }
        if (x < gw - 1 && lab[i + 1] < 0 && on[i + 1] === val) { lab[i + 1] = id; stack[sp++] = i + 1; }
        if (y > 0 && lab[i - gw] < 0 && on[i - gw] === val) { lab[i - gw] = id; stack[sp++] = i - gw; }
        if (y < gh - 1 && lab[i + gw] < 0 && on[i + gw] === val) { lab[i + gw] = id; stack[sp++] = i + gw; } }
      sizes.push(size); touch.push(edge); };
    for (let i = 0; i < n; i++) if (lab[i] < 0) flood(i, on[i]);
    let big = 0; for (let i = 0; i < n; i++) if (on[i] && sizes[lab[i]] > big) big = sizes[lab[i]];
    const keep = new Uint8Array(sizes.length), seenPrev = new Uint8Array(sizes.length);
    if (prev) for (let i = 0; i < n; i++) if (on[i] && prev[i]) seenPrev[lab[i]] = 1;
    let person = 0;
    for (let i = 0; i < n; i++) if (on[i]) { const c = lab[i]; if (sizes[c] >= big * 0.04 || seenPrev[c]) keep[c] = 1; }
    if (sel) { // one person only: the one clicked, then whatever touches where they were on the frame before
      keep.fill(0);
      if (!prev) {
        const gx = sel.x * gw, gy = sel.y * gh; let best = -1, bd = Infinity;
        for (let i = 0; i < n; i++) if (on[i]) { const d = (i % gw - gx) ** 2 + (((i / gw) | 0) - gy) ** 2; if (d < bd) { bd = d; best = lab[i]; } }
        if (best >= 0) keep[best] = 1;
      } else {
        const near = new Uint8Array(n); let px = 0, py = 0, pc = 0;
        for (let i = 0; i < n; i++) if (prev[i]) { const x = i % gw, y = (i / gw) | 0; px += x; py += y; pc++; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) near[yy * gw + xx] = 1; } }
        let any = false; for (let i = 0; i < n; i++) if (on[i] && near[i]) { keep[lab[i]] = 1; any = true; }
        // touching someone else (one piece for two people): only what's around where this person was
        let ka = 0; for (let i = 0; i < n; i++) if (on[i] && keep[lab[i]]) ka++;
        if (pc && ka > pc * 1.4) for (let i = 0; i < n; i++) if (on[i] && keep[lab[i]] && !near[i]) cut[i] = 1;
        if (!any) { // lost for a frame (a fast move): the nearest piece, if it's close (to where they were, else to the click)
          if (pc) { px /= pc; py /= pc; } else { px = sel.x * gw; py = sel.y * gh; }
          let best = -1, bd = (gw / 5) ** 2;
          for (let i = 0; i < n; i++) if (on[i]) { const d = (i % gw - px) ** 2 + (((i / gw) | 0) - py) ** 2; if (d < bd) { bd = d; best = lab[i]; } }
          if (best >= 0) keep[best] = 1; else for (let i = 0; i < n; i++) if (prev[i] && on[i]) keep[lab[i]] = 1;
        }
      }
    }
    for (let i = 0; i < n; i++) if (on[i] && keep[lab[i]] && !cut[i]) person++;
    const fill = new Uint8Array(sizes.length);
    for (let i = 0; i < n; i++) if (!on[i]) { const c = lab[i]; if (!touch[c] && sizes[c] < Math.max(6, person * 0.02)) fill[c] = 1; }
    const kept = new Uint8Array(n);
    // spots to clear and holes to fill, as soft maps (no square edges), applied over the matte
    const clr = new Float32Array(n), fil = new Float32Array(n); let any = false;
    for (let i = 0; i < n; i++) { if (on[i] && (!keep[lab[i]] || cut[i])) { clr[i] = 1; any = true; } else if (!on[i] && fill[lab[i]]) { fil[i] = 1; any = true; } }
    if (any) {
      const C = boxBlur(clr, gw, gh, 1), F = boxBlur(fil, gw, gh, 1), hot = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (C[i] > 0 || F[i] > 0) { const x = i % gw, y = (i / gw) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) hot[yy * gw + xx] = 1; } }
      for (let y = 0; y < h; y++) {
        const hrow = ((y / s) | 0) * gw;
        const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / s - 0.5)), y0 = fy | 0, y1 = Math.min(gh - 1, y0 + 1), ay = fy - y0, o = y * w;
        for (let x = 0; x < w; x++) {
          if (!hot[hrow + ((x / s) | 0)]) { x += s - 1 - (x % s); continue; }
          const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / s - 0.5)), x0 = fx | 0, x1 = Math.min(gw - 1, x0 + 1), ax = fx - x0;
          const i00 = y0 * gw + x0, i01 = y0 * gw + x1, i10 = y1 * gw + x0, i11 = y1 * gw + x1;
          const c = (C[i00] * (1 - ax) + C[i01] * ax) * (1 - ay) + (C[i10] * (1 - ax) + C[i11] * ax) * ay;
          const f = (F[i00] * (1 - ax) + F[i01] * ax) * (1 - ay) + (F[i10] * (1 - ax) + F[i11] * ax) * ay;
          if (c > 0) a[o + x] = (a[o + x] * (1 - Math.min(1, c * 1.5))) | 0;
          if (f > 0) { const v = Math.min(255, f * 1.5 * 255) | 0; if (v > a[o + x]) a[o + x] = v; }
        }
      }
    }
    for (let i = 0; i < n; i++) kept[i] = (on[i] && keep[lab[i]] && !cut[i]) || (!on[i] && fill[lab[i]]) ? 1 : 0;
    return kept;
  }
  function areaCentroid(a, w, h) { let s = 0, sx = 0, sy = 0; for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const v = a[y * w + x]; if (v > 127) { s++; sx += x; sy += y; } } return { area: s * 4, cx: s ? sx / s : w / 2, cy: s ? sy / s : h / 2 }; }
  // ── the engine (a small program, one per system), fed with raw frames, answering raw mattes
  function startEngine(bin, model, w, h, job, extra = []) {
    return new Promise((resolve, reject) => {
      const env = Object.assign({}, process.env);
      let p; try { p = nreq('child_process').spawn(bin, ['--model', model, '--w', String(w), '--h', String(h), ...extra], { windowsHide: true, cwd: nreq('path').dirname(bin), env }); } catch (e) { return reject(e); }
      job.procs.push(p);
      const waiting = [], FR = w * h; let acc = Buffer.alloc(0), ready = false, err = '';
      p.stdout.on('data', (c) => { acc = acc.length ? Buffer.concat([acc, c]) : c; while (acc.length >= FR && waiting.length) { const f = new Uint8Array(acc.subarray(0, FR)); acc = acc.subarray(FR); waiting.shift().resolve(f); } });
      p.stderr.on('data', (c) => {
        err = (err + c).slice(-4000);
        const m = /READY ep=(\w+)/.exec(err); if (m && !ready) { ready = true; resolve({ ep: m[1], infer, close: () => { try { p.stdin.end(); } catch { /* ended */ } } }); }
      });
      const die = (why) => { const e = new Error(why); waiting.splice(0).forEach((x) => x.reject(e)); if (!ready) reject(e); };
      p.on('error', (e) => die(e.message));
      p.on('close', (code) => { if (job.cancelled) return die('CANCELLED'); if (code) die(`The mask engine stopped (${code}) · ${err.trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ') || ''}`); else die('ENDED'); });
      p.stdin.on('error', () => { /* the engine closed: reported by close */ });
      function infer(rgb) { return new Promise((res, rej) => { waiting.push({ resolve: res, reject: rej }); p.stdin.write(Buffer.from(rgb.buffer, rgb.byteOffset, rgb.length)); }); }
    });
  }
  // An AI engine that doesn't start: once, the files are checked again (a file just downloaded can still be held by
  // the antivirus for a moment, or be damaged), downloaded again when needed, and the engine gets a second try.
  // Still nothing: a clear message, and the details in "last-error.txt" next to the AI files.
  async function startAI(start, keys, job, msg) {
    try { return await start(); } catch (e1) {
      if (job.cancelled || e1.message === 'CANCELLED') throw e1;
      const fs = nreq('fs'), path = nreq('path');
      msg('Checking the AI files…', 0);
      let bad = false; keys.forEach((k) => { const F = AI_SPECS[k]; if (!F) return; try { if (!aiCheck(F)) { bad = true; fs.unlinkSync(path.join(aiDir(), F.name)); } } catch { bad = true; } });
      if (bad) await ensureFiles(keys, msg, job);
      await new Promise((r) => setTimeout(r, 1500));
      try { return await start(); } catch (e2) {
        if (job.cancelled || e2.message === 'CANCELLED') throw e2;
        try { fs.writeFileSync(path.join(aiDir(), 'last-error.txt'), `${new Date().toISOString()}\n${e1.message}\n\n${e2.message}\n`); } catch { /* fine */ }
        const why = String(e2.message).split(/failed:\s*/).pop().replace(/\s+/g, ' ').trim().slice(0, 160);
        throw new Error(`${tr('The AI couldn’t start on this computer')} · ${why} · ${tr('Details in uitoolkit › ai › last-error.txt')}`);
      }
    }
  }
  // pass 1: frames → engine → refined, cleaned matte → base/b_00001.png (+ area and centre of each frame)
  function mattePass(info, opt, eng, onFrame, job) {
    const fs = nreq('fs'), path = nreq('path'), cp = nreq('child_process');
    const { pw, ph, dir } = opt, FS = pw * ph * 3, stats = [];
    return new Promise((resolve, reject) => {
      let failed = false, ended = false, idx = 0, written = 0, inflight = 0, fill = 0, cur = new Uint8Array(FS), prevKept = null;
      const results = new Map();
      const proc = cp.spawn(opt.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-ss', info.a.toFixed(4), '-i', info.path, '-t', (info.b - info.a).toFixed(4), '-an', '-sn', '-dn', '-vf', `${info.fps > 0 ? `fps=${info.fps},` : ''}scale=${pw}:${ph}:${vfIn(opt.ffmpeg, info.path)}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { windowsHide: true });
      job.procs.push(proc);
      let errTxt = '';
      const fail = (e) => { if (failed) return; failed = true; try { proc.kill(); } catch { /* gone */ } reject(e); };
      const done = () => { if (!failed && ended && written === idx) { if (!written) return fail(new Error(errTxt.trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ') || 'No frame could be read from this clip')); resolve(stats); } };
      const flush = () => {
        while (!failed && results.has(written)) {
          const { rgb, a } = results.get(written); results.delete(written);
          const soft = guidedRefine(rgb, a, pw, ph);
          prevKept = cleanMatte(soft, pw, ph, prevKept, opt.sel || null);
          stats.push(areaCentroid(soft, pw, ph));
          fs.writeFileSync(path.join(dir, 'base', `b_${String(written + 1).padStart(5, '0')}.png`), pngGray(pw, ph, soft, 1));
          written++; onFrame(written);
        }
        if (!failed && proc.stdout.isPaused() && inflight < 3) proc.stdout.resume();
        done();
      };
      proc.stdout.on('data', (chunk) => {
        let o = 0;
        while (o < chunk.length && !failed) {
          const n = Math.min(FS - fill, chunk.length - o); cur.set(chunk.subarray(o, o + n), fill); fill += n; o += n;
          if (fill === FS) {
            const id = idx++, frame = cur; cur = new Uint8Array(FS); fill = 0; inflight++;
            eng.infer(frame).then((a) => { inflight--; results.set(id, { rgb: frame, a }); flush(); }, fail);
          }
        }
        if (inflight >= 3) proc.stdout.pause();
      });
      proc.stderr.on('data', (c) => { errTxt = (errTxt + c).slice(-2000); });
      proc.on('error', fail);
      proc.on('close', () => { ended = true; done(); });
    });
  }
  // pass 2: each frame next to its neighbours (a part that vanishes for a frame comes back, edges stop shimmering),
  // the retouches painted on, then the PNGs After Effects reads (mask_00001.png…)
  function stampStrokes(buf, w, h, strokes, T, wgt) { // soft round brush; T maps a point of the painted frame to this one
    for (const st of strokes) {
      const p = T(st.x * w, st.y * h), r = Math.max(1, st.r * w * p.s), r2 = r * r, x0 = Math.max(0, (p.x - r) | 0), x1 = Math.min(w - 1, Math.ceil(p.x + r)), y0 = Math.max(0, (p.y - r) | 0), y1 = Math.min(h - 1, Math.ceil(p.y + r));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d2 = (x - p.x) ** 2 + (y - p.y) ** 2; if (d2 > r2) continue;
        const v = Math.min(1, (1 - Math.sqrt(d2) / r) * 2.5) * wgt, k = y * w + x;
        if (st.add) buf[k] = Math.max(buf[k], v); else buf[k] = Math.min(buf[k], -v);
      }
    }
  }
  function finishPass(job, onFrame) {
    const fs = nreq('fs'), path = nreq('path'), J = job.meta, { pw: w, ph: h, count } = J, N = w * h;
    const ret = (J.retouch || []).filter((g) => g.strokes.length), R = J.spread || 12;
    const cache = new Map();
    const base = (i) => { if (i < 0 || i >= count) return null; if (!cache.has(i)) { cache.set(i, readGray(path.join(J.dir, 'base', `b_${String(i + 1).padStart(5, '0')}.png`), w, h)); for (const k of cache.keys()) if (k < i - 3) cache.delete(k); } return cache.get(i); };
    const areas = J.stats.map((s) => s.area);
    for (let t = 0; t < count; t++) {
      const m = base(t), out = new Uint8Array(m), p1 = base(t - 1), n1 = base(t + 1);
      const near = [t - 2, t - 1, t + 1, t + 2].filter((i) => i >= 0 && i < count).map((i) => areas[i]).sort((a, b) => a - b), med = near.length ? near[near.length >> 1] : areas[t];
      if (p1 || n1) {
        const A = p1 || n1, B = n1 || p1;
        if (med > 0 && areas[t] < med * 0.75) { for (let k = 0; k < N; k++) { const nb = Math.min(A[k], B[k]); if (nb > out[k]) out[k] = nb; } } // a part went missing: what both neighbours have fills it (no ghost)
        else if (med > 0 && areas[t] > med * 1.5) { for (let k = 0; k < N; k++) { const nb = Math.max(A[k], B[k]); if (out[k] > nb) out[k] = nb; } } // a spot came from nowhere
        if (J.smooth !== false) for (let k = 0; k < N; k++) { const a = out[k], b = A[k], c = B[k]; if (Math.abs(a - b) < 48 && Math.abs(a - c) < 48) out[k] = (2 * a + b + c + 2) >> 2; }
      }
      if (ret.length) {
        const brush = new Float32Array(N); let any = false;
        for (const g of ret) {
          const d = Math.abs(t - g.f); if (d > R) continue; any = true;
          const sf = J.stats[g.f], stt = J.stats[t], sc = sf.area > 0 && stt.area > 0 ? Math.sqrt(stt.area / sf.area) : 1;
          const T = (x, y) => ({ x: stt.cx + (x - sf.cx) * sc, y: stt.cy + (y - sf.cy) * sc, s: sc });
          stampStrokes(brush, w, h, g.strokes, T, d === 0 ? 1 : 1 - d / (R + 1));
        }
        if (any) for (let k = 0; k < N; k++) { const v = brush[k]; if (v > 0) out[k] = Math.max(out[k], Math.round(v * 255)); else if (v < 0) out[k] = Math.round(out[k] * (1 + v)); }
      }
      fs.writeFileSync(path.join(J.dir, `mask_${String(t + 1).padStart(5, '0')}.png`), pngGray(w, h, out, 1));
      onFrame(t + 1);
      if (job.cancelled) throw new Error('CANCELLED');
    }
  }
  const saveMeta = (J) => nreq('fs').writeFileSync(nreq('path').join(J.dir, 'job.json'), JSON.stringify(J));
  let maskJob = null, mkLast = store.get('maskLast', null), mkEdit = null;
  function mkMsg(t, pct) {
    if (maskJob) { maskJob.msg = t; maskJob.pct = pct; }
    const el = $('#mkProg'); if (el) el.textContent = t; else status(t);
    const bar = $('#mkBar'); if (bar && pct != null) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }
  async function runMask(btn) {
    if (!NODE) { flash(btn, true); mkLast = { dir: '', name: 'Dancer', count: 96, mock: true }; render(); return status('Character mask ready (preview)', 'done', true); }
    if (maskJob) return status('A mask is already being made', 'err');
    const info = await infoProxy('nt_maskInfo', { wa: !!mkState.wa, whole: mkState.sel === false });
    if (!info.ok) { flash(btn, false); return status(ERR[info.error] || info.error, 'err'); }
    let sel = null;
    if (mkState.who === 'pick') { // one person: the one clicked on the first frame of this clip
      const P = mkState.pick;
      if (!P || P.src !== info.path || Math.abs(P.a - info.a) > 0.02) { flash(btn, false); mkPickLoad(info); return status('Click the person to cut out on the frame, then Cut out the person', 'err'); }
      sel = { x: P.x, y: P.y };
    }
    const fs = nreq('fs'), path = nreq('path'), job = { procs: [], cancelled: false, pct: 0, msg: '' }, t0 = Date.now();
    maskJob = job; render();
    let eng = null;
    try {
      const ff = binPath('ffmpeg'); if (!ff) throw new Error('FFmpeg is missing from the panel: reinstall uitoolkit');
      let fast = mkState.q === 'fast' || mkState.q === 'instant', files = await ensureFiles(mkSet(), (t, p) => mkMsg(t, p), job);
      const engBin = toolPath('uitoolkit-matte'); if (!engBin) throw new Error('The mask engine is missing from the panel: reinstall uitoolkit');
      mkMsg('Starting the AI…', 0);
      const tStart = Date.now(), waitT = setInterval(() => { const sec = Math.round((Date.now() - tStart) / 1000); if (sec >= 4) mkMsg(`${tr('Preparing the AI on this computer: the first time it can take a minute or two, that’s normal')} · ${sec} s`, 0); }, 1000);
      job.stopWait = () => clearInterval(waitT);
      const short = MK_Q[mkState.q] || 1080, k = Math.min(1, short / Math.min(info.w, info.h)), ev = (x) => Math.max(64, Math.round(x / 2) * 2);
      const pw = ev(info.w * k), ph = ev(info.h * k);
      const startWith = (f) => startAI(() => startEngine(engBin, f ? files.modnet : files.model, pw, ph, job, f ? ['--size', '512', '--norm', 'half'] : []), [f ? 'modnet' : 'model'], job, mkMsg);
      try { eng = await startWith(fast); } catch (e0) {
        // the big model doesn't fit on this computer (memory): the fast model, which works everywhere
        if (fast || job.cancelled || e0.message === 'CANCELLED') throw e0;
        mkMsg('Not enough memory for this quality: switching to Fast…', 0);
        files = Object.assign(files, await ensureFiles('maskFast', (t, p) => mkMsg(t, p), job)); fast = true;
        eng = await startWith(true);
        status('Not enough memory for Balanced or Best on this computer: the mask uses Fast');
      }
      job.stopWait();
      const base = path.join(path.dirname(downloadsDir()), 'Masks'); if (!fs.existsSync(base)) fs.mkdirSync(base, { recursive: true });
      const dir = path.join(base, `${String(info.name).replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'clip'}_${stamp()}`); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(dir, 'base'), { recursive: true });
      const total = Math.max(1, info.frames), gpu = eng.ep !== 'cpu';
      const stats = await mattePass(info, { pw, ph, dir, ffmpeg: ff, sel }, eng, (i) => {
        const sec = (Date.now() - t0) / 1000, left = Math.max(0, Math.round((sec / i) * (total - i)));
        mkMsg(`Cutting out ${gpu ? `(${tr('graphics card')})` : `(${tr('processor')}${fast ? '' : ` · ${tr('Fast is much quicker on this computer')}`})`} · ${i}/${total} frames${i > 3 ? ` · about ${fmtTime(left)} left` : ''}`, (i / total) * 85);
      }, job);
      eng.close(); eng = null;
      const J = { dir, name: info.name, src: info.path, a: info.a, b: info.b, fps: info.fps, w: info.w, h: info.h, pa: info.pa, pw, ph, count: stats.length, stats, retouch: [], spread: 12, smooth: mkState.smooth };
      job.meta = J;
      mkMsg('Comparing each frame with its neighbours…', 86);
      finishPass(job, (i) => mkMsg(`Steadying the edges · ${i}/${J.count}`, 86 + (i / J.count) * 12));
      let ppFile = '';
      if (PPRO) { J.out = mkState.out; J.soft = Number(mkState.soft) || 0; J.n = 1; mkMsg(`${tr('Writing the cutout')}…`, 99); ppFile = await ppCompose(J, job, 1); }
      mkMsg('Putting the mask on the clip…', 99);
      const r = await host('nt_maskApply', { dir, file: ppFile, dur: J.count / info.fps, name: info.name, first: path.join(dir, 'mask_00001.png'), count: J.count, fps: info.fps, index: info.index, w: info.w, h: info.h, pw, ph, pa: info.pa, a: info.a, out: mkState.out, wa: !!mkState.wa, soft: (Number(mkState.soft) || 0) * pw / info.w });
      if (!r.ok) throw new Error(ERR[r.error] || r.error);
      J.item = r.item; saveMeta(J);
      mkLast = { dir, name: info.name, count: J.count, layer: r.name, k: pw / info.w }; store.set('maskLast', mkLast);
      flash(btn, true);
      status(mkState.out === 'cutout' ? `Character mask ready · ${J.count} frames · put your text between the cutout and the clip` : mkState.out === 'remove' ? `Background removed · ${J.count} frames` : `Mask layer added · ${J.count} frames`, 'done', true);
    } catch (e) {
      flash(btn, false); status(e.message === 'CANCELLED' ? 'Cancelled' : e.message, e.message === 'CANCELLED' ? 'done' : 'err');
    } finally { if (job.stopWait) job.stopWait(); if (eng) eng.close(); maskJob = null; render(); }
  }

  // ── retouch: a frame of the clip with its mask; paint + (keep) or − (remove); Recompute follows the person
  // on the frames around and updates the mask in After Effects
  function ffFrame(ff, src, t, w, h, again) {
    return new Promise((resolve, reject) => {
      // the second try reads from a bit earlier, decoding from the start (a time at the very end of a clip, or a file
      // whose index is wrong, gives no frame with a fast seek)
      const seek = again ? ['-i', src, '-ss', Math.max(0, t - 0.2).toFixed(4)] : ['-ss', t.toFixed(4), '-i', src];
      const p = nreq('child_process').spawn(ff, ['-hide_banner', '-loglevel', 'error', ...seek, '-frames:v', '1', '-vf', `scale=${w}:${h}:${vfIn(ff, src)}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { windowsHide: true });
      const bufs = []; let err = ''; p.stdout.on('data', (c) => bufs.push(c)); p.stderr.on('data', (c) => { err = (err + c).slice(-400); }); p.on('error', reject);
      p.on('close', () => { const b = Buffer.concat(bufs); if (b.length >= w * h * 3) resolve(new Uint8Array(b.subarray(0, w * h * 3))); else if (!again) ffFrame(ff, src, t, w, h, true).then(resolve, reject); else reject(new Error(`No frame could be read from this clip${err.trim() ? ' · ' + err.trim().split('\n').slice(-1)[0].slice(0, 120) : ''}`)); });
    });
  }
  function mockMeta() { // preview without After Effects: a figure on a gradient
    const w = 320, h = 180; return { mock: true, pw: w, ph: h, count: 96, fps: 24, retouch: [], spread: 12, stats: Array.from({ length: 96 }, (_, i) => ({ area: 9000, cx: 120 + i * 0.8, cy: 100 })) };
  }
  function mockFrame(J, f) {
    const w = J.pw, h = J.ph, rgb = new Uint8Array(w * h * 3), m = new Uint8Array(w * h), cx = 120 + f * 0.8;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x; rgb[k * 3] = 40 + x / 4; rgb[k * 3 + 1] = 60 + y / 3; rgb[k * 3 + 2] = 90;
      const head = (x - cx) ** 2 + (y - 52) ** 2 < 15 ** 2, body = Math.abs(x - cx) < 26 - Math.abs(y - 120) / 8 && y > 68 && y < 175;
      if (head || body) { rgb[k * 3] = 200; rgb[k * 3 + 1] = 150; rgb[k * 3 + 2] = 120; m[k] = f % 30 === 7 && y > 120 ? 0 : 255; }
    }
    return { rgb, m };
  }
  async function loadEditFrame() {
    const E = mkEdit, J = E.J, f = E.f;
    let rgb, m;
    if (J.mock) ({ rgb, m } = mockFrame(J, f));
    else {
      const ff = binPath('ffmpeg');
      rgb = await ffFrame(ff, J.src, J.a + (f + 0.5) / J.fps, J.pw, J.ph);
      m = readGray(nreq('path').join(J.dir, `mask_${String(f + 1).padStart(5, '0')}.png`), J.pw, J.ph);
    }
    if (mkEdit !== E || E.f !== f) return;
    E.rgb = rgb; E.m = m; drawEdit();
  }
  function drawEdit() {
    const E = mkEdit, cv = $('#mkCv'); if (!E || !cv || !E.rgb) return;
    const J = E.J, w = J.pw, h = J.ph; cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
    const g = (E.groups[E.f] || []), brush = new Float32Array(w * h);
    if (g.length) stampStrokes(brush, w, h, g, (x, y) => ({ x, y, s: 1 }), 1);
    for (let k = 0; k < w * h; k++) {
      let a = E.m[k] / 255; const b = brush[k]; if (b > 0) a = Math.max(a, b); else if (b < 0) a *= 1 + b;
      const r = E.rgb[k * 3], gg = E.rgb[k * 3 + 1], bb = E.rgb[k * 3 + 2], dim = 0.28 + 0.72 * a;
      d[k * 4] = r * dim + (1 - a) * 70 * (E.view === 'tint' ? 1 : 0); d[k * 4 + 1] = gg * dim; d[k * 4 + 2] = bb * dim + (1 - a) * 40; d[k * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const lab = $('#mkF'); if (lab) lab.textContent = `${E.f + 1} / ${J.count}`;
    const un = $('#mkUndo'); if (un) un.disabled = !(E.groups[E.f] || []).length;
  }
  async function openRetouch() {
    let J;
    if (!mkLast) return;
    if (mkLast.mock || !NODE) J = mockMeta();
    else { try { J = JSON.parse(nreq('fs').readFileSync(nreq('path').join(mkLast.dir, 'job.json'), 'utf8')); } catch { mkLast = null; store.set('maskLast', null); render(); return status('That mask’s files are gone: make it again', 'err'); } }
    const groups = {}; (J.retouch || []).forEach((g) => { groups[g.f] = g.strokes.slice(); });
    mkEdit = { J, f: 0, groups, add: false, size: 0.04, view: 'tint', z: 1, px: 0, py: 0 }; render(); loadEditFrame();
  }
  async function recompute(btn) {
    const E = mkEdit; if (!E) return;
    const J = E.J; J.retouch = Object.keys(E.groups).map((f) => ({ f: Number(f), strokes: E.groups[f] })).filter((g) => g.strokes.length); J.spread = E.spread || J.spread;
    if (J.mock) { flash(btn, true); return status(`Mask updated (preview) · ${J.retouch.length} retouched frame(s)`, 'done'); }
    const job = { procs: [], cancelled: false, meta: J }; maskJob = job;
    try {
      saveMeta(J);
      finishPass(job, (i) => { const b = $('#mkRe'); if (b) b.querySelector('.lbl').textContent = `${Math.round((i / J.count) * 100)}%`; });
      let ppFile = ''; if (PPRO) { J.n = (J.n || 1) + 1; ppFile = await ppCompose(J, job, J.n); saveMeta(J); }
      const r = await host('nt_maskReload', { dir: J.dir, item: J.item || 0, file: ppFile });
      flash(btn, !!r.ok); status(r.ok ? 'Mask updated in After Effects · the retouches follow the person on the frames around' : (ERR[r.error] || r.error), r.ok ? 'done' : 'err');
      E.m = readGray(nreq('path').join(J.dir, `mask_${String(E.f + 1).padStart(5, '0')}.png`), J.pw, J.ph); E.groups = {}; J.retouch.forEach((g) => { E.groups[g.f] = g.strokes.slice(); });
    } catch (e) { flash(btn, false); status(e.message, 'err'); } finally { maskJob = null; const b = $('#mkRe'); if (b) b.querySelector('.lbl').textContent = 'Recompute'; drawEdit(); }
  }
  function bindRetouch(v) {
    const E = mkEdit, cv = $('#mkCv', v), J = E.J;
    let painting = false, last = null;
    const at = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
    let addNow = E.add, panning = null, space = false;
    const dab = (p) => { (E.groups[E.f] = E.groups[E.f] || []).push({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4, r: E.size / (E.z || 1) * Math.max(1, (E.z || 1) * 0.5), add: addNow }); };
    // zoom (scroll, around the pointer) and move (middle button, or Space + drag): the canvas is moved and scaled
    const stage = $('.mk-stage', v);
    const place = () => {
      const W = stage.clientWidth, H = stage.clientHeight; E.z = Math.max(1, Math.min(8, E.z || 1));
      E.px = Math.min(0, Math.max(W - W * E.z, E.px || 0)); E.py = Math.min(0, Math.max(H - H * E.z, E.py || 0));
      cv.style.transform = `translate(${E.px}px, ${E.py}px) scale(${E.z})`;
      const zl = $('#mkZoom', v); if (zl) { zl.textContent = `${Math.round(E.z * 100)}%`; zl.classList.toggle('on', E.z > 1.01); }
    };
    place();
    stage.addEventListener('wheel', (e) => {
      e.preventDefault(); const r = stage.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, z0 = E.z || 1;
      const z1 = Math.max(1, Math.min(8, z0 * (e.deltaY < 0 ? 1.18 : 1 / 1.18)));
      E.px = mx - (mx - (E.px || 0)) * (z1 / z0); E.py = my - (my - (E.py || 0)) * (z1 / z0); E.z = z1; place();
    }, { passive: false });
    stage.addEventListener('dblclick', () => { E.z = 1; E.px = 0; E.py = 0; place(); });
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    const keyD = (e) => { if (e.code === 'Space' && mkEdit === E) { space = true; stage.classList.add('pan'); e.preventDefault(); } };
    const keyU = (e) => { if (e.code === 'Space') { space = false; stage.classList.remove('pan'); } };
    addEventListener('keydown', keyD); addEventListener('keyup', keyU);
    stage.addEventListener('mousedown', (e) => {
      if (e.button === 1 || e.button === 2 || space) { e.preventDefault(); panning = { x: e.clientX, y: e.clientY, px: E.px || 0, py: E.py || 0 }; stage.classList.add('panning'); return; }
      if (e.button !== 0) return;
      addNow = (e.ctrlKey || e.metaKey) ? true : E.add;
      painting = true; last = at(e); dab(last); drawEdit();
    });
    addEventListener('mousemove', (e) => { if (!panning || mkEdit !== E) return; E.px = panning.px + e.clientX - panning.x; E.py = panning.py + e.clientY - panning.y; place(); });
    addEventListener('mouseup', () => { if (panning) { panning = null; stage.classList.remove('panning'); } });
    cv.addEventListener('mousemove', (e) => {
      const p = at(e), cur = $('#mkCur', v), r = cv.getBoundingClientRect();
      if (cur) { const sr = stage.getBoundingClientRect(); cur.hidden = !!panning || space; const d = E.size * sr.width * 2 * Math.max(1, (E.z || 1) * 0.5); cur.style.width = cur.style.height = `${d}px`; cur.style.left = `${e.clientX - sr.left - d / 2}px`; cur.style.top = `${e.clientY - sr.top - d / 2}px`; cur.classList.toggle('rm', !((e.ctrlKey || e.metaKey) ? true : E.add)); }
      if (!painting) return;
      const dist = Math.hypot((p.x - last.x) * J.pw, (p.y - last.y) * J.ph), step = Math.max(1, E.size * J.pw * 0.5);
      if (dist >= step) { const n = Math.ceil(dist / step); for (let i = 1; i <= n; i++) dab({ x: last.x + ((p.x - last.x) * i) / n, y: last.y + ((p.y - last.y) * i) / n }); last = p; drawEdit(); }
    });
    cv.addEventListener('mouseleave', () => { const cur = $('#mkCur', v); if (cur) cur.hidden = true; });
    addEventListener('mouseup', () => { painting = false; }, { once: false });
    const seek = (f) => { E.f = Math.max(0, Math.min(J.count - 1, f)); $('#mkSeek', v).value = E.f; loadEditFrame(); };
    $('#mkSeek', v).addEventListener('input', (e) => seek(Number(e.target.value)));
    $('#mkPrev', v).addEventListener('click', () => seek(E.f - 1)); $('#mkNext', v).addEventListener('click', () => seek(E.f + 1));
    $$('[data-brush]', v).forEach((b) => b.addEventListener('click', () => { E.add = b.dataset.brush === 'add'; $$('[data-brush]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#mkSize', v).addEventListener('input', (e) => { E.size = Number(e.target.value) / 1000; });
    $('#mkSpread', v).addEventListener('input', (e) => { E.spread = Number(e.target.value); $('#mkSpreadN', v).textContent = e.target.value; });
    $('#mkUndo', v).addEventListener('click', () => { const g = E.groups[E.f]; if (!g || !g.length) return; const strokeEnd = g.length; g.splice(Math.max(0, strokeEnd - 12), 12); drawEdit(); });
    $('#mkClear', v).addEventListener('click', () => { E.groups[E.f] = []; drawEdit(); });
    $('#mkRe', v).addEventListener('click', (e) => recompute(e.currentTarget));
    $('#mkDone', v).addEventListener('click', () => { mkEdit = null; render(); });
    $('#mkBig', v).addEventListener('click', () => { E.full = !E.full; E.z = 1; E.px = 0; E.py = 0; render(); });
    v.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); seek(E.f - 1); } if (e.key === 'ArrowRight') { e.preventDefault(); seek(E.f + 1); } });
  }
  // ── who to cut out: everyone the AI finds, or one person, clicked on the first frame
  let mkPickView = null; // { src, a, w, h, rgb }
  async function mkPickLoad(info0) {
    if (!NODE) { const J = mockMeta(), f = mockFrame(J, 0); mkPickView = { src: 'mock', a: 0, w: J.pw, h: J.ph, rgb: f.rgb }; return render(); }
    const info = info0 || await infoProxy('nt_maskInfo', { wa: !!mkState.wa, whole: mkState.sel === false });
    if (!info.ok) return status(ERR[info.error] || info.error, 'err');
    const ff = binPath('ffmpeg'); if (!ff) return;
    const w = 320, h = Math.max(32, Math.round((w * info.h) / info.w / 2) * 2);
    try { const rgb = await ffFrame(ff, info.path, info.a + 0.5 / (info.fps || 25), w, h); mkPickView = { src: info.path, a: info.a, w, h, rgb }; }
    catch (e) { return status(e.message, 'err'); }
    if (!mkState.pick || mkState.pick.src !== info.path || Math.abs(mkState.pick.a - info.a) > 0.02) { mkState.pick = null; store.set('mask', mkState); }
    render();
  }
  function drawPick(v) {
    const V = mkPickView, cv = $('#mkPickCv', v); if (!V || !cv) return;
    cv.width = V.w; cv.height = V.h; const ctx = cv.getContext('2d'), img = ctx.createImageData(V.w, V.h);
    for (let k = 0; k < V.w * V.h; k++) { img.data[k * 4] = V.rgb[k * 3]; img.data[k * 4 + 1] = V.rgb[k * 3 + 1]; img.data[k * 4 + 2] = V.rgb[k * 3 + 2]; img.data[k * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    const P = mkState.pick, dot = $('#mkDot', v);
    if (dot) { dot.hidden = !(P && (P.src === V.src || V.src === 'mock')); if (P) { dot.style.left = `${P.x * 100}%`; dot.style.top = `${P.y * 100}%`; } }
  }
  const MK_OUT = [['cutout', 'Cutout above the clip', 'The person on a copy above, the clip stays below: put your text in between'], ['remove', 'Remove the background', 'The clip itself keeps only the person'], ['matte', 'Mask layer only', 'Just the black and white mask, to use as you like']];
  const Mask = {
    render(v) {
      if (mkEdit) {
        const E = mkEdit, J = E.J;
        v.innerHTML = `<div class="mk-ed ${E.full ? 'full' : ''}">
          <div class="row"><b class="grow">Retouch the mask</b><button class="ib" id="mkBig" title="${E.full ? 'Smaller · Back in the panel' : 'Bigger · The picture as big as the panel (make the panel bigger in After Effects for more)'}">${E.full ? ICON.chevL : I('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}</button><button class="b main" id="mkDone">${ICON.check}<span class="lbl">Done</span></button></div>
          <div class="mk-stage" tabindex="0" style="aspect-ratio:${J.pw}/${J.ph}${E.full ? `;width:min(100%, calc((100vh - 210px) * ${(J.pw / J.ph).toFixed(4)}));margin:0 auto` : ''}"><canvas id="mkCv" width="${J.pw}" height="${J.ph}"></canvas><i class="mk-cur" id="mkCur" hidden></i><span class="mk-zoom" id="mkZoom">${Math.round((E.z || 1) * 100)}%</span></div>
          <div class="bx-hint mk-keys">Paint to remove · Ctrl + paint to add · Scroll to zoom · Drag with the middle button or Space to move</div>
          <div class="row mk-time"><button class="ib sm" id="mkPrev" title="Previous frame (←)">${ICON.chevL}</button><input type="range" class="grow" id="mkSeek" min="0" max="${J.count - 1}" value="${E.f}"><button class="ib sm" id="mkNext" title="Next frame (→)">${ICON.chevR}</button><span class="mk-fn" id="mkF">${E.f + 1} / ${J.count}</span></div>
          <div class="row"><div class="seg grow"><button data-brush="rm" class="${E.add ? '' : 'on'}" title="Remove · Paint what shouldn’t be there">${ICON.x}<span>Remove</span></button><button data-brush="add" class="${E.add ? 'on' : ''}" title="Keep · Paint what the mask missed (an arm, hair…). Or hold Ctrl while painting">${ICON.plus}<span>Keep</span></button></div><button class="ib" id="mkUndo" title="Undo the last stroke">${ICON.undo}</button><button class="ib" id="mkClear" title="Clear this frame’s strokes">${ICON.trash}</button></div>
          <label class="bx-p" title="Brush · Size of the brush"><span>Brush</span><input type="range" min="8" max="120" value="${Math.round(E.size * 1000)}" id="mkSize"><i></i></label>
          <label class="bx-p" title="Follows · How many frames before and after a retouch also get it, moving with the person"><span>Follows</span><input type="range" min="0" max="48" value="${E.spread || J.spread || 12}" id="mkSpread"><i id="mkSpreadN">${E.spread || J.spread || 12}</i></label>
          <button class="b main big" id="mkRe" title="Recompute · Applies the retouches, follows the person on the frames around, updates the mask in After Effects">${ICON.reload}<span class="lbl">Recompute</span></button>
          <div class="bx-hint">Paint on any frame, then Recompute. Bright = kept, dark = removed.</div></div>`;
        bindRetouch(v); drawEdit(); return;
      }
      const busy = !!maskJob;
      v.innerHTML = `<div class="mk-hero">${ICON.mask}<div><b>Cut out the person</b><small>Select a video layer, then click: every frame is cut out by an AI that runs on your computer. Nothing is uploaded.</small></div></div>
        <div class="row"><span class="cap">Quality</span><div class="seg grow" id="mkQ">${[['instant', 'Instant'], ['fast', 'Fast'], ['balanced', 'Balanced'], ['best', 'Best']].map(([k, n]) => `<button data-q="${k}" class="${mkState.q === k ? 'on' : ''}" title="${n} · ${k === 'instant' ? 'Almost real time on a graphics card: a smaller mask, the softest edges' : k === 'fast' ? 'Quick, softer edges' : k === 'best' ? 'Sharper edges, slower' : 'Good edges, good speed'}">${n}</button>`).join('')}</div></div>
        <div class="row"><span class="cap">Who</span><div class="seg grow">${[['all', 'Everyone', 'Every person the AI finds'], ['pick', 'Choose', 'Only the person you click on the first frame']].map(([k, n, t]) => `<button data-who="${k}" class="${(mkState.who || 'all') === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        ${mkState.who === 'pick' ? `<div class="mk-pick">${mkPickView ? `<canvas id="mkPickCv" style="aspect-ratio:${mkPickView.w}/${mkPickView.h}"></canvas><i class="mk-dot" id="mkDot" hidden></i><button class="ib sm mk-pick-re" id="mkPickRe" title="Show the first frame again · For another clip or another work area">${ICON.reload}</button>` : `<button class="b" id="mkPickLoad">${ICON.image}<span class="lbl">Show the first frame</span></button>`}</div>
        <div class="bx-hint">${mkPickView ? (mkState.pick ? 'This person is cut out on every frame, followed as they move. Click someone else to change.' : 'Click the person to cut out.') : 'Select the video layer, then show its first frame to click the person.'}</div>` : ''}
        <label class="bx-p" title="Soft edges · Blurs the edge of the mask a little, for a smoother cutout (also on the last mask)"><span>Soft edges</span><input type="range" min="0" max="20" step="0.5" value="${mkState.soft}" id="mkSoft"><i id="mkSoftN">${mkState.soft} px</i></label>
        <div class="mk-out">${MK_OUT.map(([k, n, t]) => opt('out=' + k, n, mkState.out === k, t, true)).join('')}${opt('smooth', 'Smooth flicker', mkState.smooth, 'Steadier edges from frame to frame')}${opt('sel', 'Only the selected layer', mkState.sel !== false, 'Only the visible part of the layer (between its start and end in the timeline), not the whole video file')}${opt('wa', 'Only the work area', mkState.wa, 'Only between the start and end of the work area (B and N), not the whole clip: much quicker')}</div>
        ${busy ? `<div class="mk-run"><div class="mk-track"><i id="mkBar" style="width:${maskJob.pct || 0}%"></i></div><span id="mkProg">${esc(maskJob.msg || 'Starting…')}</span><button class="b" id="mkStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`
          : `<button class="b main big needs-comp" id="mkGo" title="Cut out · The selected video layer, its visible part (or only the work area)">${ICON.mask}<span class="lbl">Cut out the person</span></button>`}
        ${mkLast && !busy ? `<div class="rd-last"><div class="grow"><b>${esc(mkLast.name)}</b><small>${plural(mkLast.count, 'frame')} · Missing a hand, a bit of hair? Paint it back</small></div><button class="b" id="mkEdit">${ICON.brush}<span class="lbl">Retouch</span></button></div>` : ''}
        <div class="bx-hint">The first time, the AI files are downloaded (about ${Math.round(AI_SETS[mkSet()].reduce((a, k) => a + ((AI_SPECS[k] || {}).size || 0), 0) / 1e6)} MB). The automatic mask isn’t always perfect: check it and fix what it missed with Retouch. Works best on people. Before the first frame the AI gets ready, which can take a minute or two the first time: that’s normal. Long clips take a while: trim the layer to the part you need.</div>`;
      $$('[data-q]', v).forEach((b) => b.addEventListener('click', () => { mkState.q = b.dataset.q; store.set('mask', mkState); render(); }));
      $$('[data-who]', v).forEach((b) => b.addEventListener('click', () => { mkState.who = b.dataset.who; store.set('mask', mkState); render(); if (mkState.who === 'pick' && !mkPickView) mkPickLoad(); }));
      let softT = 0; const so = $('#mkSoft', v);
      so.addEventListener('input', () => {
        mkState.soft = Number(so.value); $('#mkSoftN', v).textContent = `${so.value} px`; store.set('mask', mkState);
        clearTimeout(softT); if (mkLast && mkLast.layer && NODE) softT = setTimeout(() => host('nt_maskSoft', { name: mkLast.layer, px: mkState.soft * (mkLast.k || 1) }), 150);
      });
      const pl = $('#mkPickLoad', v); if (pl) pl.addEventListener('click', () => mkPickLoad());
      const pr = $('#mkPickRe', v); if (pr) pr.addEventListener('click', () => mkPickLoad());
      const pc = $('#mkPickCv', v);
      if (pc) {
        drawPick(v);
        pc.addEventListener('click', (e) => { const r = pc.getBoundingClientRect(); mkState.pick = { src: mkPickView.src, a: mkPickView.a, x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; store.set('mask', mkState); render(); });
      }
      bindOpts(v, mkState, () => store.set('mask', mkState));
      const go = $('#mkGo', v); if (go) go.addEventListener('click', (e) => runMask(e.currentTarget));
      const ed = $('#mkEdit', v); if (ed) ed.addEventListener('click', openRetouch);
      const st = $('#mkStop', v); if (st) st.addEventListener('click', () => { if (!maskJob) return; maskJob.cancelled = true; maskJob.procs.forEach((p) => { try { p.kill(); } catch { /* ended */ } }); if (maskJob.abort) maskJob.abort(); });
    },
  };

  // ═════════════ RENDER: the comp to MP4, in the background. A second After Effects without window (aerender)
  // renders a copy of the saved project, so this one stays free. After Effects 2023 and newer write the MP4
  // themselves (H.264); older versions render a lossless file that FFmpeg turns into MP4 with the graphics card.
  const rdState = { range: 'work', quality: 'best', dir: '', title: '', ...store.get('render', {}) };
  let rdJob = null, rdInfo = null, rdLast = store.get('renderLast', null);
  const fmtTime = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function aerenderPath(info) {
    const path = nreq('path'), fs = nreq('fs'), a = info.app || '';
    const tries = IS_MAC ? [path.join(path.dirname(a), 'aerender'), path.join(a, '..', 'aerender'), path.join(a, 'aerender')] : [path.join(a, 'aerender.exe'), path.join(a, 'Support Files', 'aerender.exe'), path.join(path.dirname(a), 'aerender.exe')];
    return tries.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
  }
  const rdRange = (i) => {
    const fd = 1 / i.fps, s = rdState.range === 'comp' ? i.dsf : i.dsf + Math.round(i.was / fd);
    const n = Math.max(1, Math.round((rdState.range === 'comp' ? i.dur : i.wad) / fd));
    return [s, s + n - 1, n];
  };
  const rdBitrate = (i) => { const bpp = rdState.quality === 'small' ? 0.12 : 0.22; return Math.round(Math.min(80e6, Math.max(4e6, i.w * i.h * i.fps * bpp))); };
  function rdOutFile(i) {
    const path = nreq('path'), fs = nreq('fs');
    let dir = rdState.dir; if (!dir || !fs.existsSync(dir)) dir = i.project ? path.dirname(i.project) : downloadsDir();
    const base = String(rdState.title || i.name).replace(/\.(mp4|mov)$/i, '').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80) || 'Render';
    const ext = rdState.quality === 'prores' ? '.mov' : '.mp4';
    let f = path.join(dir, base + ext), n = 2;
    while (fs.existsSync(f)) f = path.join(dir, `${base} (${n++})${ext}`);
    return f;
  }
  function rdMsg(t, pct) {
    if (rdJob) { rdJob.msg = t; rdJob.pct = pct; }
    const m = $('#rdMsg'); if (m) m.textContent = t;
    const b = $('#rdBar'); if (b && pct != null) b.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    if (!$('#rdMsg')) status(t);
  }
  // runs aerender; resolves when it ends. Progress lines look like "PROGRESS:  0:00:01:05 (31): 0 Seconds"
  function aerender(bin, args, total, first, job, label) {
    return new Promise((resolve, reject) => {
      const env = Object.assign({}, process.env);
      let p; try { p = nreq('child_process').spawn(bin, args, { windowsHide: true, env }); } catch (e) { return reject(e); }
      job.procs.push(p);
      let tail = '', buf = '', t0 = Date.now(), done = 0;
      const wait = setInterval(() => { if (!done && !job.cancelled) rdMsg(`${tr('Starting the render (a second After Effects opens in the background)')} · ${Math.round((Date.now() - t0) / 1000)} s`, 0); }, 1000);
      const line = (l) => {
        tail = (tail + l + '\n').slice(-3000);
        const m = /PROGRESS:.*\((\d+)\)/.exec(l);
        if (m && total) {
          const n = Number(m[1]), k = n >= first ? n - first + 1 : n; done = Math.max(done, Math.min(total, k));
          const sec = (Date.now() - t0) / 1000, left = done > 2 ? (sec / done) * (total - done) : 0;
          rdMsg(`${label} · ${done}/${total} frames${done > 2 ? ` · about ${fmtTime(left)} left` : ''}`, (done / total) * 100);
        }
      };
      const feed = (c) => { buf += String(c); const ls = buf.split(/\r?\n|\r/); buf = ls.pop(); ls.forEach(line); };
      p.stdout.on('data', feed); p.stderr.on('data', feed);
      p.on('error', (er) => { clearInterval(wait); reject(er); });
      p.on('close', (code) => { clearInterval(wait); if (buf) line(buf); if (job.cancelled) return reject(new Error('CANCELLED')); resolve({ code, tail }); });
    });
  }
  // From the movie After Effects rendered to the file. Same recipe as the AnyFPS panel that works: the frame rate as an exact fraction,
  // a constant frame rate, a video time scale of one tick per frame and the sound cut to the exact length of the picture.
  function ffEncode(ff, source, out, rq, job) {
    const q = rdState.quality, rate = `${rq.n}/${rq.d}`, samples = Math.round((rq.frames * rq.d) / rq.n * 48000);
    const gcd = (x, y) => { while (y) { const t = x % y; x = y; y = t; } return x; };
    const clock0 = (rq.n / gcd(rq.n, 48000)) * 48000, clock = clock0 <= 2147483647 ? clock0 : 48000;
    const args = ['-hide_banner', '-nostdin', '-y', '-r', rate, '-i', source, '-map', '0:v:0', '-map', '0:a:0?'];
    if (q === 'prores') args.push('-c:a', 'pcm_s24le'); else args.push('-c:a', 'aac', '-b:a', '256k');
    args.push('-ar', '48000', '-af', `aresample=48000,asetpts=N/SR/TB,apad=whole_len=${samples},atrim=end_sample=${samples}`);
    if (q === 'prores') {
      args.push('-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv422p10le', '-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0', '-colorspace', 'bt709', '-color_range', 'tv');
    } else {
      args.push('-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264',
        '-preset', q === 'max' ? 'slow' : 'fast', '-crf', q === 'max' ? '12' : q === 'small' ? '23' : '16');
      if (q === 'max') args.push('-tune', 'animation', '-x264-params', 'aq-mode=3');
      args.push('-colorspace', 'bt709', '-color_range', 'tv');
    }
    args.push('-map_metadata', '-1', '-map_chapters', '-1', '-write_tmcd', '0', '-fps_mode', 'cfr', '-r', rate, '-video_track_timescale', String(rq.n), '-movie_timescale', String(clock));
    if (q !== 'prores') args.push('-movflags', '+faststart');
    args.push(out);
    return new Promise((resolve) => {
      const p = nreq('child_process').spawn(ff, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); job.procs.push(p);
      let err = ''; p.stderr.on('data', (c) => { err = (err + c).slice(-3000); const m = /frame=\s*(\d+)/.exec(String(c)); if (m) rdMsg(`Making the ${q === 'prores' ? 'MOV' : 'MP4'} · ${m[1]} of ${rq.frames} frames`, Math.min(100, (Number(m[1]) / rq.frames) * 100)); });
      p.on('error', () => resolve({ code: -1, err }));
      p.on('close', (code) => { try { nreq('fs').appendFileSync(nreq('path').join(nlDir('logs'), 'render-log.txt'), `\n\nffmpeg (${q}) exit ${code}\n${args.join(' ')}\n${err.slice(-1200)}\n`); } catch { /* the log is only for support */ } resolve({ code, err }); });
    });
  }
  const ffHas = (ff, name) => { try { return nreq('child_process').execFileSync(ff, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true }).indexOf(name) >= 0; } catch { return false; } };
  // official Windows build of FFmpeg (BtbN/FFmpeg-Builds, the build ffmpeg.org links to), downloaded once and kept outside the panel
  const FF_URL = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip';
  async function getFfmpeg(job) {
    if (IS_MAC) throw new Error('FFmpeg is missing from the panel: reinstall uitoolkit');
    const fs = nreq('fs'), path = nreq('path'), os = nreq('os'), cp = nreq('child_process');
    const stamp = Date.now(), zip = path.join(os.tmpdir(), `uitoolkit_ffmpeg_${stamp}.zip`), dir = path.join(os.tmpdir(), `uitoolkit_ffmpeg_${stamp}`);
    try {
      await download(FF_URL, zip, (got, total) => rdMsg(`Downloading FFmpeg, only the first time · ${Math.round(got / 1e6)}${total ? ' of ' + Math.round(total / 1e6) : ''} MB`, total ? (got / total) * 100 : 0), job);
      rdMsg('Unpacking FFmpeg…', 100);
      fs.mkdirSync(dir, { recursive: true });
      await new Promise((res, rej) => cp.execFile('tar', ['-xf', zip, '-C', dir, '*/bin/ffmpeg.exe'], { windowsHide: true }, (e) => (e ? rej(new Error('Could not unpack FFmpeg: ' + e.message)) : res())));
      const found = fs.readdirSync(dir).map((d) => path.join(dir, d, 'bin', 'ffmpeg.exe')).find((f) => fs.existsSync(f));
      if (!found) throw new Error('ffmpeg.exe was not in the download');
      fs.mkdirSync(userBinDir(), { recursive: true });
      fs.copyFileSync(found, path.join(userBinDir(), 'ffmpeg.exe'));
    } finally { try { fs.unlinkSync(zip); } catch { /* not there */ } rmTree(dir); }
  }
  async function runRender(btn) {
    if (PPRO) return ppRender(btn);
    if (!NODE) { flash(btn, true); return status('Rendered (preview) · Edit_Final.mp4', 'done', true); }
    if (rdJob) return status('A render is already running', 'err');
    const info = await host('nt_renderInfo');
    if (!info.ok) { flash(btn, false); return status(ERR[info.error] || info.error, 'err'); }
    const fs = nreq('fs'), path = nreq('path'), os = nreq('os');
    const job = { procs: [], cancelled: false, t0: Date.now(), name: info.name, pct: 0, msg: '' }; rdJob = job; render();
    const tmp = path.join(os.tmpdir(), `uitoolkit_render_${Date.now()}`);
    let timer = null, out = '';
    try {
      { const fb = binPath('ffmpeg'); if (!fb || (rdState.quality !== 'prores' && !ffHas(fb, 'libx264'))) await getFfmpeg(job); }
      fs.mkdirSync(tmp, { recursive: true });
      out = rdOutFile(info);
      // After Effects renders the comp itself through its render queue, which carries the sound; the panel keeps running meanwhile
      const t0 = Date.now(); rdMsg('Rendering in After Effects · Esc there stops it', 0);
      timer = setInterval(() => rdMsg(`Rendering in After Effects · ${fmtTime((Date.now() - t0) / 1000)} · Esc there stops it`, null), 1000);
      const rq = await host('nt_renderQueue', { folder: tmp, range: rdState.range, audio: !!info.audio });
      clearInterval(timer); timer = null;
      if (!rq.ok) throw new Error(rq.error === 'CANCELLED' ? 'CANCELLED' : (ERR[rq.error] || rq.error));
      if (job.cancelled) throw new Error('CANCELLED');
      const source = path.join(tmp, `frames.${rq.ext}`), ff = binPath('ffmpeg');
      if (!ff) throw new Error('FFmpeg is missing from the panel: reinstall uitoolkit');
      let noAudio = false;
      try {
        const pr = nreq('child_process').spawnSync(ff, ['-hide_banner', '-i', source], { encoding: 'utf8', windowsHide: true });
        const si = String(pr.stderr || '').split('\n').filter((x) => /Stream #|Duration/.test(x)).join('\n');
        noAudio = !!info.audio && !/Audio:/.test(si);
        fs.writeFileSync(path.join(nlDir('logs'), 'render-log.txt'), `${new Date().toISOString()}\nWhat After Effects rendered (${rq.n}/${rq.d} fps, ${rq.frames} frames):\n${si}\n`);
      } catch { /* the log is only for support */ }
      rdMsg(`Making the ${rdState.quality === 'prores' ? 'MOV' : 'MP4'}…`, 0);
      const enc = await ffEncode(ff, source, out, rq, job);
      if (job.cancelled) throw new Error('CANCELLED');
      if (enc.code !== 0 || !fs.existsSync(out)) throw new Error(`The file couldn’t be made: ${String(enc.err).trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ')}`);
      const mb = fs.statSync(out).size / 1e6, sec = (Date.now() - job.t0) / 1000;
      rdLast = { file: out, name: path.basename(out), mb: Math.round(mb * 10) / 10, sec: Math.round(sec), at: Date.now() }; store.set('renderLast', rdLast);
      flash(btn, true); status(noAudio ? `Rendered · ${rdLast.mb} MB · but After Effects gave no sound: check the audio of the layers and the output module` : `Rendered in ${fmtTime(sec)} · ${rdLast.mb} MB`, noAudio ? 'err' : 'done');
    } catch (e) {
      flash(btn, false);
      if (out) { try { if (fs.existsSync(out) && e.message !== 'x') fs.unlinkSync(out); } catch { /* stays */ } }
      if (e.message === 'CANCELLED') status('Render cancelled', 'done'); else status(e.message, 'err');
    } finally {
      if (timer) clearInterval(timer);
      rmTree(tmp); rdJob = null; if (shown('render')) render();
    }
  }
  function rdError(tail) {
    const l = String(tail).split('\n').filter((x) => /error|erreur|fehler|fehlgeschlagen/i.test(x) && !/^PROGRESS/i.test(x.trim())).pop() || '';
    return `${ERR.RENDER_FAIL}${l ? ` · ${l.replace(/^.*?(ERROR:?|aerender)\s*/i, '').replace(/[^\x20-\x7E\u00A0-\u024F]/g, '').slice(0, 160)}` : ''} · ${tr('Details in uitoolkit › logs › render-log.txt')}`;
  }
  const Render = {
    render(v) {
      const busy = !!rdJob;
      v.innerHTML = `<div class="rd">
        <div class="rd-hero">${ICON.render}<div><b>Render</b><small id="rdComp">${rdInfo ? esc(`${rdInfo.name} · ${rdInfo.w}×${rdInfo.h} · ${Math.round(rdInfo.fps * 100) / 100} fps`) : 'The active composition'}</small></div></div>
        <div class="row"><span class="cap">Range</span><div class="seg grow" id="rdRange">${[['work', 'Work area'], ['comp', 'Whole comp']].map(([k, n]) => `<button data-r="${k}" class="${rdState.range === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        <div class="row"><span class="cap">File</span><div class="seg grow" id="rdQ">${[['best', 'Best quality'], ['small', 'Smaller file'], ['max', 'Max MP4'], ['prores', 'Max MOV']].map(([k, n]) => `<button data-q="${k}" class="${rdState.quality === k ? 'on' : ''}" title="${n} · ${({ best: 'H.264 (x264) at constant quality, CRF 16: a clean picture, plays everywhere', small: 'The same with CRF 23: about half the size, still good for social media', max: 'For anime: x264 at CRF 12, slow preset, tuned for animation. A big file, the best an MP4 can look', prores: 'ProRes 422 HQ in a MOV: practically lossless and very large, for editing or an archive' })[k]}">${n}</button>`).join('')}</div></div>
        <div class="row"><span class="cap">Name</span><input class="in grow" id="rdTitle" value="${esc(rdState.title)}" placeholder="${esc(rdInfo ? rdInfo.name : 'Name of the comp')}" spellcheck="false" title="File name · Empty: the name of the comp"></div>
        <div class="row rd-dir"><span class="cap">Folder</span><span class="grow rd-path" id="rdDir" title="${esc(rdState.dir || 'Next to the project')}">${esc(rdState.dir ? nreqSafeBase(rdState.dir) : 'Next to the project')}</span><button class="b" id="rdPick">${ICON.folder}<span class="lbl">Change</span></button></div>
        ${busy ? `<div class="mk-run"><div class="mk-track"><i id="rdBar" style="width:${rdJob.pct || 0}%"></i></div><span id="rdMsg">${esc(rdJob.msg || 'Getting ready…')}</span><button class="b" id="rdStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`
          : `<button class="b main big needs-comp" id="rdGo" title="Render · The active comp at the frame rate of the comp, with its sound (the file type is the one chosen above)">${ICON.render}<span class="lbl">Render</span></button>`}
        <div class="rd-note">${ICON.eye}<span>After Effects renders the comp itself, so it is busy until that is done (Esc in After Effects stops it). Then this panel makes the file.</span></div>
        <div class="bx-hint">Same frame rate, size and sound as the comp. Work area or the whole comp, as chosen above.</div>
        ${rdLast && !busy ? `<div class="rd-last"><div class="grow"><b>${esc(rdLast.name)}</b><small>${rdLast.mb} MB · ${fmtTime(rdLast.sec)}</small></div><button class="b" id="rdOpen">${ICON.folder}<span class="lbl">Show</span></button><button class="b needs-comp" id="rdImp" title="Import · Puts the MP4 in the project">${ICON.download}<span class="lbl">Import</span></button></div>` : ''}
      </div>`;
      const save = () => store.set('render', rdState);
      $$('[data-r]', v).forEach((b) => b.addEventListener('click', () => { rdState.range = b.dataset.r; save(); render(); }));
      $$('[data-q]', v).forEach((b) => b.addEventListener('click', () => { rdState.quality = b.dataset.q; save(); render(); }));
      const ti = $('#rdTitle', v); ti.addEventListener('keydown', (e) => e.stopPropagation()); ti.addEventListener('input', () => { rdState.title = ti.value; save(); });
      $('#rdPick', v).addEventListener('click', async () => { const r = await host('nt_pickFolder', rdState.dir || ''); if (r.ok) { rdState.dir = r.path; save(); render(); } });
      const go = $('#rdGo', v); if (go) go.addEventListener('click', (e) => runRender(e.currentTarget));
      const st = $('#rdStop', v); if (st) st.addEventListener('click', () => { if (!rdJob) return; rdJob.cancelled = true; rdJob.procs.forEach((p) => { try { p.kill(); } catch { /* ended */ } }); rdMsg('Cancelling…', null); });
      const op = $('#rdOpen', v); if (op) op.addEventListener('click', () => openDir(nreq('path').dirname(rdLast.file)));
      const im = $('#rdImp', v); if (im) im.addEventListener('click', (e) => run(e.currentTarget, host('nt_renderImport', rdLast.file), (r) => `“${r.name}” imported`));
      if (NODE && !busy) host('nt_renderInfo').then((i) => { if (!i.ok) return; rdInfo = i; const c = $('#rdComp'); if (c) c.textContent = `${i.name} · ${i.w}×${i.h} · ${Math.round(i.fps * 100) / 100} fps`; const t = $('#rdTitle'); if (t) t.placeholder = i.name; });
    },
  };
  const nreqSafeBase = (p) => { try { return nreq('path').basename(p); } catch { return p; } };

  // ═════════════ VOICE ISOLATION: the voice of a clip kept, the music and noise taken away (Demucs v4, MIT, run by
  // demucs.cpp on this computer). Two layers come back: the voice, and the rest, each with its own volume.
  const vcState = { voiceDb: 0, restDb: -60, wa: false, sel: true, ...store.get('voice', {}) };
  let vcJob = null;
  if (!vcState.power) vcState.power = 'strong'; // 3.5: two passes by default (cleaner voice)
  // ── Max: a Wiener filter on the voice. Short slices of the sound (2048 samples, half overlapping) go to
  // frequencies; where the background (mix − voice) is louder than the voice, that frequency of the voice is turned
  // down. Gains are smoothed over time so nothing "bubbles". Read and written a slice at a time (any length).
  function fft(re, im, inv) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const a = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const ur = re[i + k], ui = im[i + k], xr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, xi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
          re[i + k] = ur + xr; im[i + k] = ui + xi; re[i + k + len / 2] = ur - xr; im[i + k + len / 2] = ui - xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
    if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
  async function wienerVoice(mixF, vocF, outF, alpha, onP) {
    const fs = nreq('fs'), N = Math.min(fs.statSync(mixF).size, fs.statSync(vocF).size) / 8 | 0;
    const W = 2048, Hp = 1024, win = new Float64Array(W); for (let i = 0; i < W; i++) win[i] = Math.sin(Math.PI * (i + 0.5) / W);
    const fm = fs.openSync(mixF, 'r'), fv = fs.openSync(vocF, 'r'), fo = fs.openSync(outF, 'w');
    const bm = Buffer.alloc(W * 8), bv = Buffer.alloc(W * 8), ob = Buffer.alloc(Hp * 8), acc = [new Float64Array(W + Hp), new Float64Array(W + Hp)];
    const mr = new Float64Array(W), mi = new Float64Array(W), vr = new Float64Array(W), vi = new Float64Array(W), prev = [new Float64Array(W / 2 + 1).fill(1), new Float64Array(W / 2 + 1).fill(1)];
    let n = 0;
    try {
      for (let start = -Hp; start < N; start += Hp) {
        bm.fill(0); bv.fill(0);
        const a = Math.max(0, start), b = Math.min(N, start + W);
        if (b > a) { fs.readSync(fm, bm, (a - start) * 8, (b - a) * 8, a * 8); fs.readSync(fv, bv, (a - start) * 8, (b - a) * 8, a * 8); }
        for (let ch = 0; ch < 2; ch++) {
          for (let i = 0; i < W; i++) { mr[i] = bm.readFloatLE((i * 2 + ch) * 4) * win[i]; vr[i] = bv.readFloatLE((i * 2 + ch) * 4) * win[i]; mi[i] = 0; vi[i] = 0; }
          fft(mr, mi, false); fft(vr, vi, false);
          const g0 = prev[ch];
          for (let k = 0; k <= W / 2; k++) {
            const V = vr[k] * vr[k] + vi[k] * vi[k], br = mr[k] - vr[k], bi = mi[k] - vi[k], B = br * br + bi * bi;
            let g = V / (V + alpha * B + 1e-12); g = Math.max(0.06, g); g = 0.65 * g + 0.35 * g0[k]; g0[k] = g;
            vr[k] *= g; vi[k] *= g; if (k > 0 && k < W / 2) { vr[W - k] *= g; vi[W - k] *= g; }
          }
          fft(vr, vi, true);
          const A = acc[ch]; for (let i = 0; i < W; i++) A[i] += vr[i] * win[i];
        }
        if (start >= 0) {
          const m = Math.min(Hp, N - start);
          for (let i = 0; i < m; i++) { ob.writeFloatLE(acc[0][i], i * 8); ob.writeFloatLE(acc[1][i], i * 8 + 4); }
          fs.writeSync(fo, ob, 0, m * 8);
        }
        for (const A of acc) { A.copyWithin(0, Hp); A.fill(0, W); }
        if (++n % 400 === 0) { onP(Math.min(1, start / N)); await new Promise((r) => setTimeout(r, 0)); }
      }
    } finally { [fm, fv, fo].forEach((f) => { try { fs.closeSync(f); } catch { /* closed */ } }); }
  }
  function wavHeader(frames, ch, rate) {
    const b = Buffer.alloc(44), bytes = frames * ch * 2;
    b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + bytes, 4); b.write('WAVEfmt ', 8, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22);
    b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * ch * 2, 28); b.writeUInt16LE(ch * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(bytes, 40);
    return b;
  }
  // voice.f32 + mix.f32 (stereo float, 44.1 kHz) → voice.wav and background.wav (16 bits), a chunk at a time
  function splitToWavs(mixF, voiceF, voiceW, restW) {
    const fs = nreq('fs'), N = Math.min(fs.statSync(mixF).size, fs.statSync(voiceF).size) / 8 | 0;
    const fm = fs.openSync(mixF, 'r'), fv = fs.openSync(voiceF, 'r'), ov = fs.openSync(voiceW, 'w'), or = fs.openSync(restW, 'w');
    fs.writeSync(ov, wavHeader(N, 2, 44100)); fs.writeSync(or, wavHeader(N, 2, 44100));
    const CH = 65536, bm = Buffer.alloc(CH * 8), bv = Buffer.alloc(CH * 8), wv = Buffer.alloc(CH * 4), wr = Buffer.alloc(CH * 4);
    const s16 = (x) => { const v = Math.round(Math.max(-1, Math.min(1, x)) * 32767); return v; };
    for (let at = 0; at < N; at += CH) {
      const n = Math.min(CH, N - at);
      fs.readSync(fm, bm, 0, n * 8, at * 8); fs.readSync(fv, bv, 0, n * 8, at * 8);
      for (let i = 0; i < n * 2; i++) { const m = bm.readFloatLE(i * 4), v = bv.readFloatLE(i * 4); wv.writeInt16LE(s16(v), i * 2); wr.writeInt16LE(s16(m - v), i * 2); }
      fs.writeSync(ov, wv, 0, n * 4); fs.writeSync(or, wr, 0, n * 4);
    }
    [fm, fv, ov, or].forEach((f) => fs.closeSync(f));
  }
  function vcMsg(t, pct) {
    if (vcJob) { vcJob.msg = t; vcJob.pct = pct; }
    const m = $('#vcMsg'); if (m) m.textContent = t; else status(t);
    const b = $('#vcBar'); if (b && pct != null) b.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }
  function runVoiceBin(bin, args, job, total) {
    return new Promise((resolve, reject) => {
      const env = Object.assign({}, process.env, { OMP_NUM_THREADS: '1' });
      let p; try { p = nreq('child_process').spawn(bin, args, { windowsHide: true, env }); } catch (e) { return reject(e); }
      job.procs.push(p);
      let err = '', buf = '', t0 = Date.now();
      p.stderr.on('data', (c) => {
        err = (err + c).slice(-3000); buf += String(c); const ls = buf.split(/\r?\n/); buf = ls.pop();
        ls.forEach((l) => { const m = /^P ([\d.]+)/.exec(l); if (m) { const f = Number(m[1]), sec = (Date.now() - t0) / 1000, left = f > 0.03 ? (sec / f) * (1 - f) : 0; vcMsg(`${job.pass === 2 ? 'Second pass · cleaning the voice' : 'Isolating the voice'} · ${Math.round(f * 100)}%${left ? ` · about ${fmtTime(left)} left` : ''}`, f * 100); } });
      });
      p.on('error', reject);
      p.on('close', (code, sig) => { if (job.cancelled) return reject(new Error('CANCELLED')); resolve({ code, sig, err }); });
      void total;
    });
  }
  async function runVoice(btn) {
    if (!NODE) { flash(btn, true); return status('Voice isolated (preview) · 2 layers added', 'done', true); }
    if (vcJob) return status('The voice is already being isolated', 'err');
    const info = await host('nt_voiceInfo', { wa: !!vcState.wa, whole: vcState.sel === false });
    if (!info.ok) { flash(btn, false); return status(ERR[info.error] || info.error, 'err'); }
    const fs = nreq('fs'), path = nreq('path'), job = { procs: [], cancelled: false, pct: 0, msg: '' };
    vcJob = job; render();
    try {
      const ff = binPath('ffmpeg'); if (!ff) throw new Error('FFmpeg is missing from the panel: reinstall uitoolkit');
      const bins = [binPath('uitoolkit-voice'), binPath('uitoolkit-voice-compat')].filter(Boolean); if (!bins.length) throw new Error('The voice tool is missing from the panel: reinstall uitoolkit');
      const files = await ensureFiles(['voice'], (t, p) => vcMsg(t, p), job);
      const base = path.join(path.dirname(downloadsDir()), 'Voice'); if (!fs.existsSync(base)) fs.mkdirSync(base, { recursive: true });
      const dir = path.join(base, `${String(info.name).replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'clip'}_${stamp()}`); fs.mkdirSync(dir, { recursive: true });
      const mix = path.join(dir, 'mix.f32'), voc = path.join(dir, 'voice.f32');
      vcMsg('Reading the sound…', 0);
      const r0 = await spawnOut(ff, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', info.a.toFixed(4), '-i', info.path, '-t', (info.b - info.a).toFixed(4), '-vn', '-sn', '-dn', '-ac', '2', '-ar', '44100', '-f', 'f32le', mix]);
      if (r0.code !== 0 || !fs.existsSync(mix) || fs.statSync(mix).size < 8 * 4410) throw new Error(ERR.VOICE_READ);
      const threads = String(Math.max(1, Math.min(16, (nreq('os').cpus() || []).length || 4)));
      let r = null, okBin = null;
      for (const b of bins) { // the normal tool first; on an older processor it can't start: the compatible one then
        r = await runVoiceBin(b, [files.voice, mix, voc, threads], job);
        if (r.code === 0 && fs.existsSync(voc)) { okBin = b; break; }
        if (job.cancelled) throw new Error('CANCELLED');
      }
      // a damaged or half-downloaded model: it goes, so the next click downloads it again
      if (r && r.code !== 0 && /cannot load model|failed to load|invalid model|bad magic/i.test(String(r.err || ''))) { try { fs.unlinkSync(files.voice); } catch { /* already gone */ } throw new Error(tr('The voice model on this computer was damaged: click again to download it again')); }
      if (!r || r.code !== 0 || !fs.existsSync(voc)) throw new Error(`${ERR.VOICE_FAIL}${r && r.err ? ` · ${String(r.err).trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ').slice(0, 120)}` : ''}`);
      // Strong and Max: the AI once more, on the voice it found (what was left of the music goes)
      let vocF = voc; const temps = [mix, voc];
      if (vcState.power === 'strong' || vcState.power === 'max') {
        const voc2 = path.join(dir, 'voice2.f32'); temps.push(voc2); job.pass = 2; vcMsg('Second pass · cleaning the voice…', 0);
        const r2 = await runVoiceBin(okBin, [files.voice, voc, voc2, threads], job);
        if (job.cancelled) throw new Error('CANCELLED');
        if (r2.code === 0 && fs.existsSync(voc2)) vocF = voc2;
      }
      if (vcState.power === 'max') {
        const voc3 = path.join(dir, 'voice3.f32'); temps.push(voc3);
        vcMsg('Last cleaning…', 0);
        await wienerVoice(mix, vocF, voc3, 2.5, (f) => { if (job.cancelled) throw new Error('CANCELLED'); vcMsg(`Last cleaning · ${Math.round(f * 100)}%`, f * 100); });
        vocF = voc3;
      }
      vcMsg('Writing the two tracks…', 100);
      const vw = path.join(dir, 'voice.wav'), rw = path.join(dir, 'background.wav');
      splitToWavs(mix, vocF, vw, rw);
      temps.forEach((f) => { try { fs.unlinkSync(f); } catch { /* temp */ } });
      const a = await host('nt_voiceApply', { voice: vw, rest: rw, index: info.index, a: info.a, s: info.s, e: info.e, name: info.name });
      if (!a.ok) throw new Error(ERR[a.error] || a.error);
      await vcLevels();
      flash(btn, true); status('Voice isolated · 2 layers: the voice and the background (music, noise) · set their volume below', 'done', true);
    } catch (e) {
      flash(btn, false); if (e.message === 'CANCELLED') status('Cancelled', 'done'); else status(e.message, 'err');
    } finally { vcJob = null; render(); }
  }
  let vcT = 0;
  const vcLevels = () => host('nt_voiceLevels', { voiceDb: Number(vcState.voiceDb), restDb: Number(vcState.restDb) <= -60 ? -96 : Number(vcState.restDb) });
  const dbLabel = (v) => (Number(v) <= -60 ? 'Off' : `${Number(v) > 0 ? '+' : ''}${Number(v)} dB`);
  const Voice = {
    render(v) {
      const busy = !!vcJob;
      const sl = (k, label, min, max, tip) => `<label class="bx-p" title="${label} · ${tip}"><span>${label}</span><input type="range" min="${min}" max="${max}" step="1" value="${vcState[k]}" data-vc="${k}"><i class="vc-db" data-vcl="${k}">${dbLabel(vcState[k])}</i></label>`;
      v.innerHTML = `<div class="mk-hero">${ICON.voice}<div><b>Isolate the voice</b><small>Select a clip with sound (a film scene, an interview…), then click: the voice is kept, the music and noise go to their own layer. It runs on your computer.</small></div></div>
        ${busy ? `<div class="mk-run"><div class="mk-track"><i id="vcBar" style="width:${vcJob.pct || 0}%"></i></div><span id="vcMsg">${esc(vcJob.msg || 'Starting…')}</span><button class="b" id="vcStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`
          : `<button class="b main big needs-comp" id="vcGo" title="Isolate the voice · The selected clip, its visible part (or only the work area)">${ICON.voice}<span class="lbl">Isolate the voice</span></button>`}
        ${opt('sel', 'Only the selected layer', vcState.sel !== false, 'Only the visible part of the layer (between its start and end in the timeline), not the whole video file')}${opt('wa', 'Only the work area', vcState.wa, 'Only between the start and end of the work area (B and N), not the whole clip: much quicker')}
        <div class="sec-h cap">Strength</div>
        <div class="row"><div class="seg grow" id="vcPow">${[['normal', 'Normal', 'One pass of the AI · the quickest'], ['strong', 'Strong', 'Two passes: what was left of the music goes · about twice as long'], ['max', 'Max', 'Two passes, then every sound under the voice is turned down · the cleanest, the voice can sound a little thinner']].map(([k, n, t]) => `<button data-pw="${k}" class="${vcState.power === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        <div class="sec-h cap">Volume</div>
        <div class="bx-params">${sl('voiceDb', 'Voice', -20, 12, 'Volume of the voice layer')}${sl('restDb', 'Background', -60, 12, 'Volume of the music and noise layer · all the way left: off')}</div>
        <div class="bx-hint">The volumes apply to the voice and background layers of this comp, now and later. The first time, the voice AI is downloaded (about {0} MB).</div>`.replace('{0}', String(Math.round(((AI_SPECS.voice || {}).size || 84e6) / 1e6)));
      bindOpts(v, vcState, () => store.set('voice', vcState));
      $$('#vcPow button', v).forEach((b) => b.addEventListener('click', () => { vcState.power = b.dataset.pw; store.set('voice', vcState); $$('#vcPow button', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      const go = $('#vcGo', v); if (go) go.addEventListener('click', (e) => runVoice(e.currentTarget));
      const st = $('#vcStop', v); if (st) st.addEventListener('click', () => { if (!vcJob) return; vcJob.cancelled = true; vcJob.procs.forEach((p) => { try { p.kill(); } catch { /* ended */ } }); if (vcJob.abort) vcJob.abort(); });
      $$('[data-vc]', v).forEach((r) => r.addEventListener('input', () => {
        vcState[r.dataset.vc] = Number(r.value); store.set('voice', vcState); $(`[data-vcl="${r.dataset.vc}"]`, v).textContent = dbLabel(r.value);
        clearTimeout(vcT); vcT = setTimeout(() => vcLevels().then((x) => { if (x.ok) status('Volume set'); }), 250);
      }));
    },
  };

  // ═════════════ FLUID MOTION: new frames made by AI between the frames of a clip (RIFE 4.6, MIT, run by
  // rife-ncnn-vulkan on this computer: the graphics card when it can, else the processor). Three ways to use them:
  // cinema motion blur (default: 8 frames between two, blended like a film camera's shutter), more frames per second,
  // or slow motion. The result comes back as a new layer right above the clip.
  const fdState = { mode: 'blur', shutter: 360, fps: 120, slow: 4, wa: false, sel: true, setComp: true, ...store.get('fluid2', {}) };
  const FD_MODES = [['blur', 'Cinema blur', 'Real motion blur, like a film camera: new frames in between, blended (the default)'], ['fps', 'More frames', 'More images per second for a smoother clip (the comp is set to the same rate)'], ['slow', 'Slow motion', 'The clip slowed down, every missing frame made by AI']];
  const FD_SUB = 8; // frames made between two frames for the motion blur
  let fdJob = null, fdLast = null;

  function fdMsg(t, pct) {
    if (fdJob) { fdJob.msg = t; fdJob.pct = pct; }
    const m = $('#fdMsg'); if (m) m.textContent = t; else status(t);
    const b = $('#fdBar'); if (b && pct != null) b.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }
  function runRife(bin, args, outDir, expect, job, onCount) {
    return new Promise((resolve) => {
      const fs = nreq('fs');
      let p; try { p = nreq('child_process').spawn(bin, args, { windowsHide: true, cwd: nreq('path').dirname(bin) }); } catch (e) { return resolve({ code: -1, err: e.message }); }
      job.procs.push(p);
      let err = ''; p.stderr.on('data', (c) => { err = (err + c).slice(-3000); });
      const tick = setInterval(() => { try { onCount(fs.readdirSync(outDir).length, expect); } catch { /* not yet */ } }, 400);
      p.on('error', (e) => { clearInterval(tick); resolve({ code: -1, err: e.message }); });
      p.on('close', (code) => { clearInterval(tick); resolve({ code, err }); });
    });
  }
  function ffRun(ff, args, job, onLine) {
    return new Promise((resolve) => {
      let p; try { p = nreq('child_process').spawn(ff, args, { windowsHide: true }); } catch (e) { return resolve({ code: -1, err: e.message }); }
      job.procs.push(p);
      let err = ''; p.stderr.on('data', (c) => { err = (err + c).slice(-3000); if (onLine) onLine(String(c)); });
      p.on('error', (e) => resolve({ code: -1, err: e.message }));
      p.on('close', (code) => resolve({ code, err }));
    });
  }
  let fdFallback = '';
  async function runFluid(btn) {
    if (!NODE) { flash(btn, true); fdLast = { name: 'Skate_04', mode: fdState.mode }; render(); return status('Fluid motion ready (preview) · 1 layer added', 'done', true); }
    if (fdJob) return status('A clip is already being made smooth', 'err');
    const info = await infoProxy('nt_fluidInfo', { wa: !!fdState.wa, whole: fdState.sel === false });
    if (!info.ok) { flash(btn, false); return status(ERR[info.error] || info.error, 'err'); }
    const fs = nreq('fs'), path = nreq('path'), job = { procs: [], cancelled: false, pct: 0, msg: '' }, t0 = Date.now();
    fdJob = job; render();
    let dir = null;
    const rm = (d) => { try { fs.rmSync ? fs.rmSync(d, { recursive: true, force: true }) : rmTree(d); } catch { /* temp */ } };
    try {
      const ff = binPath('ffmpeg'); if (!ff) throw new Error('FFmpeg is missing from the panel: reinstall uitoolkit');
      const rife = toolPath('rife-ncnn-vulkan'), model = path.join(modelsDir(), 'rife-v4.6');
      if (!rife || !fs.existsSync(path.join(model, 'flownet.bin'))) throw new Error('The fluid motion tool is missing from the panel: reinstall uitoolkit');
      const base = path.join(path.dirname(downloadsDir()), 'Fluid'); if (!fs.existsSync(base)) fs.mkdirSync(base, { recursive: true });
      dir = path.join(base, `${String(info.name).replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'clip'}_${stamp()}`); fs.mkdirSync(dir, { recursive: true });
      const srcD = path.join(dir, 'src'), subD = path.join(dir, 'sub'); fs.mkdirSync(srcD, { recursive: true }); fs.mkdirSync(subD, { recursive: true });
      // 1. the frames of the clip
      fdMsg('Reading the frames…', 0);
      const fps = info.fps, ev = (x) => Math.round(x / 2) * 2, k = Math.min(1, 2160 / Math.min(info.w, info.h));
      const r0 = await ffRun(ff, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', info.a.toFixed(4), '-i', info.path, '-t', (info.b - info.a).toFixed(4), '-an', '-sn', '-dn', '-vf', `fps=${fps},scale=${ev(info.w * k)}:${ev(info.h * k)}:${vfIn(ff, info.path)}:${JPG_OUT},format=yuvj444p`, '-q:v', '2', path.join(srcD, '%07d.jpg')], job);
      if (job.cancelled) throw new Error('CANCELLED');
      const src = fs.readdirSync(srcD).filter((f) => /\.jpg$/.test(f)).sort(), N = src.length;
      if (r0.code !== 0 || N < 2) throw new Error(N === 1 ? 'This clip is a single frame: fluid motion needs a moving clip' : `No frame could be read from this clip${String(r0.err || '').trim() ? ' · ' + String(r0.err).trim().split('\n').slice(-1)[0].slice(0, 140) : ''}`);
      // 2. the new frames, a piece at a time (little disk space): source frame i ↔ new frame i × m
      const m = fdState.mode === 'blur' ? FD_SUB : fdState.mode === 'slow' ? Number(fdState.slow) || 4 : Math.max(1.01, Number(fdState.fps) / fps);
      const K = fdState.mode === 'fps' ? Math.max(2, Math.round(fps)) : 32;
      const total = Math.round(N * m); let done = 0, gpu = null, made = 0; fdFallback = '';
      for (let i0 = 0; i0 < N - 1; i0 += K) {
        if (job.cancelled) throw new Error('CANCELLED');
        const i1 = Math.min(N - 1, i0 + K), last = i1 === N - 1, nIn = i1 - i0 + 1;
        const cin = path.join(dir, 'cin'), cout = path.join(dir, 'cout'); rm(cin); rm(cout); fs.mkdirSync(cin, { recursive: true }); fs.mkdirSync(cout, { recursive: true });
        for (let i = i0; i <= i1; i++) { const to = path.join(cin, `${String(i - i0 + 1).padStart(7, '0')}.jpg`); try { fs.linkSync(path.join(srcD, src[i]), to); } catch { fs.copyFileSync(path.join(srcD, src[i]), to); } }
        const want = Math.round(nIn * m), keep = last ? want : Math.round((nIn - 1) * m);
        const args = (g) => ['-i', cin, '-o', cout, '-m', model, '-n', String(want), '-f', '%08d.jpg', ...(g === 'cpu' ? ['-g', '-1'] : []), ...(Math.min(info.w, info.h) * k > 1500 ? ['-u'] : [])];
        const count = (n) => { const all = done + Math.min(n, keep), sec = (Date.now() - t0) / 1000, left = all > 8 ? (sec / all) * (total - all) : 0; fdMsg(`Making the new frames${gpu === 'gpu' ? ' (graphics card)' : gpu === 'cpu' ? ' (processor)' : ''} · ${Math.round((all / total) * 100)}%${left ? ` · about ${fmtTime(left)} left` : ''}`, 3 + (all / total) * 85); };
        let r = null;
        for (const g of gpu === 'cpu' ? ['cpu'] : ['gpu', 'cpu']) { // the graphics card first; without one (or a driver), the processor
          rm(cout); fs.mkdirSync(cout, { recursive: true });
          r = await runRife(rife, args(g), cout, want, job, count);
          if (job.cancelled) throw new Error('CANCELLED');
          if (r.code === 0 && fs.readdirSync(cout).length >= keep) { gpu = g; break; }
        }
        const outs = fs.readdirSync(cout).filter((f) => /\.jpg$/.test(f)).sort();
        // the AI can't run on this computer at all (often: no Vulkan in the graphics driver, or a very old processor):
        // the new frames are blended from the clip's own frames instead, so the tool still gives a result
        if ((!r || r.code !== 0 || outs.length < keep) && made === 0) { fdFallback = (r && (r.code === 3221225781 || r.code === -1073741515)) ? 'vulkan' : 'ai'; break; }
        if (!r || r.code !== 0 || outs.length < keep) throw new Error(`${tr('The new frames couldn’t be made')} · ${String((r && r.err) || '').trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ').slice(0, 140)}`);
        for (let j = 0; j < keep; j++) fs.renameSync(path.join(cout, outs[j]), path.join(subD, `${String(made + j + 1).padStart(8, '0')}.jpg`));
        made += keep; done += keep;
        if (!last) { for (let i = i0; i < i1; i++) { try { fs.unlinkSync(path.join(srcD, src[i])); } catch { /* temp */ } } }
      }
      rm(path.join(dir, 'cin')); rm(path.join(dir, 'cout'));
      if (fdFallback) {
        fdMsg('Making the new frames (simple blend)…', 50);
        rm(subD); fs.mkdirSync(subD, { recursive: true });
        const rb = await ffRun(ff, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps), '-i', path.join(srcD, '%07d.jpg'), '-vf', `fps=${(fps * m).toFixed(4)},tmix=frames=${Math.max(2, Math.round(m))}`, '-q:v', '2', path.join(subD, '%08d.jpg')], job);
        if (job.cancelled) throw new Error('CANCELLED');
        if (rb.code !== 0 || fs.readdirSync(subD).length < 2) throw new Error(`${tr('The new frames couldn’t be made')} · ${String(rb.err || '').trim().split('\n').slice(-2).join(' · ').slice(0, 140)}`);
      }
      rm(srcD);
      // 3. the clip: blended like a shutter (blur), or played at the new rate
      fdMsg('Writing the clip…', 90);
      const rateIn = fdState.mode === 'blur' ? fps * FD_SUB : fdState.mode === 'slow' ? fps : Number(fdState.fps);
      let vfBase = 'null', rateOut = rateIn;
      if (fdState.mode === 'blur') { // a film shutter: 180° = half of the time between two frames, here 4 of the 8 new frames blended
        const F = Math.max(1, Math.round((Number(fdState.shutter) || 180) / 360 * FD_SUB)) + 1, c = (F - 1) / 2;
        vfBase = `tmix=frames=${F},select='not(mod(n-${c}\\,${FD_SUB}))',setpts=N/(${fps}*TB)`; rateOut = fps;
      }
      const prog = (c) => { const mm = /frame=\s*(\d+)/.exec(c); if (mm) fdMsg(`Writing the clip · ${mm[1]} frames`, 92); };
      let out = null, lastR = null;
      // the same colours as the clip: ProRes 422 HQ in BT.709 (else Motion JPEG)
      for (const [ext, tail, a] of CLIP_TRIES(JPG_IN)) {
        const f = path.join(dir, `${fdState.mode === 'blur' ? 'motion_blur' : fdState.mode === 'slow' ? 'slow_motion' : 'fluid'}.${ext}`);
        lastR = await ffRun(ff, ['-hide_banner', '-y', '-framerate', String(rateIn), '-i', path.join(subD, '%08d.jpg'), '-vf', `${vfBase},${tail}`, '-r', String(rateOut), ...a, f], job, prog);
        if (job.cancelled) throw new Error('CANCELLED');
        if (lastR.code === 0 && fs.existsSync(f) && fs.statSync(f).size > 1000) { out = f; break; }
        try { fs.unlinkSync(f); } catch { /* none */ }
      }
      if (!out) throw new Error(`${tr('The clip couldn’t be written')} · ${String(lastR.err).trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ').slice(0, 140)}`);
      rm(subD);
      const r = await host('nt_fluidApply', { file: out, index: info.index, a: info.a, fps, mode: fdState.mode, compFps: fdState.mode === 'fps' && fdState.setComp !== false ? Number(fdState.fps) : 0 });
      if (!r.ok) throw new Error(ERR[r.error] || r.error);
      fdLast = { name: info.name, mode: fdState.mode, dir }; store.set('fluidLast', fdLast);
      flash(btn, true);
      const tip = fdState.mode === 'fps' && r.compFps ? ` · The comp is now at ${fdState.fps} fps, to show every new frame` : fdState.mode === 'fps' && info.cfps < Number(fdState.fps) - 0.5 ? ` · Set the comp to ${fdState.fps} fps to see every frame` : fdState.mode === 'slow' ? ' · The slow part is longer than the clip: move what comes after' : '';
      const fb = fdFallback ? ` · ${tr(fdFallback === 'vulkan' ? 'Made with a simple blend: the AI needs a graphics driver with Vulkan (update your NVIDIA, AMD or Intel driver)' : 'Made with a simple blend: the AI couldn’t run on this computer')}` : '';
      status(`${fdState.mode === 'blur' ? 'Cinema motion blur' : fdState.mode === 'slow' ? 'Slow motion' : 'Fluid motion'} ready · 1 layer above the clip${tip}${fb}`, 'done', true);
    } catch (e) {
      flash(btn, false); status(e.message === 'CANCELLED' ? 'Cancelled' : e.message, e.message === 'CANCELLED' ? 'done' : 'err');
      if (dir) rm(dir);
    } finally { fdJob = null; render(); }
  }
  const Fluid = {
    render(v) {
      const busy = !!fdJob, mode = fdState.mode;
      const segRow = (k, label, opts, fmt) => `<div class="row"><span class="cap">${label}</span><div class="seg grow">${opts.map((o) => `<button data-fd="${k}" data-v="${o}" class="${String(fdState[k]) === String(o) ? 'on' : ''}">${fmt(o)}</button>`).join('')}</div></div>`;
      v.innerHTML = `<div class="mk-hero">${ICON.fluid}<div><b>Make a clip smooth</b><small>Select a video layer, then click: an AI makes new frames between its frames, on your computer. The result is a new layer above the clip.</small></div></div>
        <div class="seg fd-modes">${FD_MODES.map(([k, n, t]) => `<button data-fdm="${k}" class="${mode === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div>
        <div class="bx-hint fd-desc">${esc((FD_MODES.find((x) => x[0] === mode) || FD_MODES[0])[2])}</div>
        ${mode === 'blur' ? segRow('shutter', 'Blur', [90, 180, 270, 360], (o) => ({ 90: 'Light', 180: 'Film', 270: 'Strong', 360: 'Max' })[o]) : ''}
        ${mode === 'fps' ? segRow('fps', 'Frames', [50, 60, 120], (o) => `${o} fps`) : ''}
        ${mode === 'fps' ? opt('setComp', `Set the comp to ${fdState.fps} fps`, fdState.setComp !== false, 'Otherwise After Effects shows only some of the new frames, and the clip looks the same') : ''}
        ${mode === 'slow' ? segRow('slow', 'Slower', [2, 4, 8], (o) => `${o}×`) : ''}
        ${opt('sel', 'Only the selected layer', fdState.sel !== false, 'Only the visible part of the layer (between its start and end in the timeline), not the whole video file')}${opt('wa', 'Only the work area', fdState.wa, 'Only between the start and end of the work area (B and N), not the whole clip: much quicker')}
        ${busy ? `<div class="mk-run"><div class="mk-track"><i id="fdBar" style="width:${fdJob.pct || 0}%"></i></div><span id="fdMsg">${esc(fdJob.msg || 'Starting…')}</span><button class="b" id="fdStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`
          : `<button class="b main big needs-comp" id="fdGo" title="Make it smooth · The selected video layer">${ICON.fluid}<span class="lbl">${mode === 'blur' ? 'Add cinema motion blur' : mode === 'slow' ? 'Make it slow motion' : 'Make it smoother'}</span></button>`}
        <div class="bx-hint">Quick on a graphics card, slow on the processor alone: keep the work area short.</div>`;
      $$('[data-fdm]', v).forEach((b) => b.addEventListener('click', () => { fdState.mode = b.dataset.fdm; store.set('fluid2', fdState); render(); }));
      $$('[data-fd]', v).forEach((b) => b.addEventListener('click', () => { fdState[b.dataset.fd] = Number(b.dataset.v); store.set('fluid2', fdState); render(); }));
      bindOpts(v, fdState, () => store.set('fluid2', fdState));
      const go = $('#fdGo', v); if (go) go.addEventListener('click', (e) => runFluid(e.currentTarget));
      const st = $('#fdStop', v); if (st) st.addEventListener('click', () => { if (!fdJob) return; fdJob.cancelled = true; fdJob.procs.forEach((p) => { try { p.kill(); } catch { /* ended */ } }); if (fdJob.abort) fdJob.abort(); });
    },
  };

  // ═════════════ FACE TRACKING: text, an image or a layer that follows a face (YuNet, MIT, through the panel's
  // engine). Every frame: where the face is, its size, and how the head turns (up/down, left/right, tilt), so what
  // follows turns with the head. The motion sits on a null ("· face") parented to the clip; the text, image or layer is
  // a child of that null, so it can still be moved, scaled or styled by hand.
  // ── head pose from 5 face points (eyes, nose tip, mouth corners), as After Effects sees it: x right, y down,
  // z away from the camera; rotations X then Y then Z (around the comp's axes), positive Z = clockwise.
  // A scaled orthographic camera: points = s · R · template + t. Good enough for a head, steady after smoothing.
  const FACE3D = [[-32, -32, 0], [32, -32, 0], [0, 1, -30], [-26, 29, -4], [26, 29, -4]]; // eye, eye, nose tip, mouth, mouth
  const FACE_C = [0, 1, 2].map((k) => FACE3D.reduce((a, p) => a + p[k], 0) / 5);
  const FACE_P = FACE3D.map((p) => p.map((v, k) => v - FACE_C[k]));
  const inv3 = (m) => { const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2], A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C; return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, -(a * f - c * d) / det], [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]]; };
  const FACE_PI = inv3([0, 1, 2].map((r) => [0, 1, 2].map((c) => FACE_P.reduce((a, p) => a + p[r] * p[c], 0))));
  const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], vlen = (a) => Math.sqrt(vdot(a, a)), vsc = (a, k) => a.map((x) => x * k);
  const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // pts: [[x,y] × 5] → { cx, cy, s, rx, ry, rz } (degrees)
  function headPose(pts) {
    const cx = pts.reduce((a, p) => a + p[0], 0) / 5, cy = pts.reduce((a, p) => a + p[1], 0) / 5;
    const q = pts.map((p) => [p[0] - cx, p[1] - cy]);
    const rows = [0, 1].map((d) => { const v = [0, 1, 2].map((c) => FACE_P.reduce((a, p, i) => a + q[i][d] * p[c], 0)); return [0, 1, 2].map((c) => v[0] * FACE_PI[0][c] + v[1] * FACE_PI[1][c] + v[2] * FACE_PI[2][c]); });
    const s = (vlen(rows[0]) + vlen(rows[1])) / 2;
    const r1 = vsc(rows[0], 1 / vlen(rows[0]));
    let r2 = rows[1].map((v, k) => v - vdot(rows[1], r1) * r1[k]); r2 = vsc(r2, 1 / vlen(r2));
    const r3 = vcross(r1, r2);
    // R = Rz·Ry·Rx → X, Y, Z rotations
    const ry = Math.asin(Math.max(-1, Math.min(1, -r3[0]))), rx = Math.atan2(r3[1], r3[2]), rz = Math.atan2(r2[0], r1[0]);
    const D = 180 / Math.PI;
    return { cx, cy, s, rx: rx * D, ry: ry * D, rz: rz * D };
  }
  // smoothing over time, both ways (no lag): Gaussian, after a median that drops one-frame jumps
  function smoothSeries(v, sigma) {
    const n = v.length, med = v.slice();
    for (let i = 0; i < n; i++) { const w = v.slice(Math.max(0, i - 2), Math.min(n, i + 3)).sort((a, b) => a - b); med[i] = w[w.length >> 1]; }
    if (sigma <= 0) return med;
    const R = Math.ceil(sigma * 3), K = []; for (let k = -R; k <= R; k++) K.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
    return med.map((_, i) => { let a = 0, w = 0; for (let k = -R; k <= R; k++) { const j = i + k; if (j < 0 || j >= n) continue; a += med[j] * K[k + R]; w += K[k + R]; } return a / w; });
  }
  // angles that wrap (±180°) made continuous before smoothing
  const unwrap = (a) => { const o = a.slice(); for (let i = 1; i < o.length; i++) { let d = o[i] - o[i - 1]; while (d > 180) { o[i] -= 360; d -= 360; } while (d < -180) { o[i] += 360; d += 360; } } return o; };
  // from the 3D face mesh: the face's own axes (eye to eye, forehead to chin) give the turn directly
  // rx - 13: on a face looking straight ahead the mesh forehead point sits about 13° behind the chin line
  function meshPose(n) { // n: presence, then x y z of points 33, 263, 10, 152, 1
    const P = (k) => [n[1 + k * 3], n[2 + k * 3], n[3 + k * 3]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const e1 = P(0), e2 = P(1), top = P(2), chin = P(3);
    let x = sub(e2, e1); const s = vlen(x); x = vsc(x, 1 / s);
    let y = sub(chin, top); const hh = vlen(y); y = y.map((v, k) => v - vdot(y, x) * x[k]); y = vsc(y, 1 / vlen(y));
    const z = vcross(x, y), D = 180 / Math.PI;
    return { cx: (e1[0] + e2[0] + top[0] + chin[0]) / 4, cy: (e1[1] + e2[1] + top[1] + chin[1]) / 4, s, h: hh, rx: Math.atan2(y[2], z[2]) * D - 13, ry: Math.asin(Math.max(-1, Math.min(1, -x[2]))) * D, rz: Math.atan2(x[1], x[0]) * D };
  }

  const fcState = { kind: 'text', text: 'Hello', place: 'forehead', who: 'auto', turns: true, wa: false, sel: true, image: '', ...store.get('face', {}) };
  const FC_WHO = [['auto', 'Auto', 'The clearest face'], ['left', 'Left', 'The person on the left of the picture'], ['right', 'Right', 'The person on the right of the picture']];
  let fcJob = null;
  function fcMsg(t, pct) {
    if (fcJob) { fcJob.msg = t; fcJob.pct = pct; }
    const m = $('#fcMsg'); if (m) m.textContent = t; else status(t);
    const b = $('#fcBar'); if (b && pct != null) b.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }
  async function runFace(btn, mode) {
    if (!NODE) { flash(btn, true); return status(mode ? 'Head tracked (preview) · 96 frames' : 'Face tracked (preview) · 96 frames', 'done', true); }
    if (fcJob) return status('A face is already being tracked', 'err');
    const FS = mode ? { ...fcState, ...hdState, kind: mode === 'null' ? 'null' : mode === 'text' ? 'text' : 'reframe', text: mode === 'text' ? (hdState.text || '') : fcState.text, turns: mode === 'text' ? true : fcState.turns } : fcState;
    if (FS.kind === 'text' && !String(FS.text || '').trim()) { flash(btn, false); return status('Type the text to put on the face', 'err'); }
    if (FS.kind === 'image' && !FS.image) { flash(btn, false); return status('Choose the image to put on the face', 'err'); }
    const info = await infoProxy('nt_faceInfo', { wa: !!FS.wa, whole: FS.sel === false, needOther: FS.kind === 'layer' });
    if (!info.ok) { flash(btn, false); return status(ERR[info.error] || info.error, 'err'); }
    const job = { procs: [], cancelled: false, pct: 0, msg: '' }, t0 = Date.now();
    fcJob = job; render();
    try {
      const ff = binPath('ffmpeg'), eng = toolPath('uitoolkit-matte'), model = nreq('path').join(modelsDir(), 'yunet.onnx');
      if (!ff || !eng || !nreq('fs').existsSync(model)) throw new Error('The face tracker is missing from the panel: reinstall uitoolkit');
      const k = Math.min(1, 640 / Math.max(info.w, info.h)), pw = Math.max(32, Math.round(info.w * k / 2) * 2), ph = Math.max(32, Math.round(info.h * k / 2) * 2), kx = pw / info.w, ky = ph / info.h;
      const total = Math.max(1, info.frames), raw = [];
      fcMsg('Finding the face…', 0);
      await new Promise((resolve, reject) => {
        const cp = nreq('child_process');
        const mesh = nreq('path').join(modelsDir(), 'facemesh.onnx'), useMesh = nreq('fs').existsSync(mesh);
        let E; try { E = cp.spawn(eng, ['--task', 'face', '--model', model, ...(useMesh ? ['--mesh', mesh] : []), '--w', String(pw), '--h', String(ph), '--pick', FS.who || 'auto'], { windowsHide: true, cwd: nreq('path').dirname(eng) }); } catch (e) { return reject(e); }
        const F = cp.spawn(ff, ['-hide_banner', '-loglevel', 'error', '-ss', info.a.toFixed(4), '-i', info.path, '-t', (info.b - info.a).toFixed(4), '-an', '-sn', '-dn', '-vf', `fps=${info.fps},scale=${pw}:${ph}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { windowsHide: true });
        job.procs.push(E, F);
        F.stdout.pipe(E.stdin); E.stdin.on('error', () => { /* the engine ended */ });
        let buf = '', err = '';
        E.stdout.on('data', (c) => {
          buf += String(c); const ls = buf.split('\n'); buf = ls.pop();
          ls.forEach((l) => { const t = l.trim().split(/\s+/), n = t.slice(1).map(Number); raw.push(t[0] === 'M' ? (n.length >= 20 ? { m: n } : null) : (n.length >= 15 ? { f: n } : null)); });
          const i = raw.length, sec = (Date.now() - t0) / 1000, left = i > 5 ? (sec / i) * (total - i) : 0;
          fcMsg(`Following the face · ${i}/${total}${left > 2 ? ` · about ${fmtTime(left)} left` : ''}`, (i / total) * 90);
        });
        E.stderr.on('data', (c) => { err = (err + c).slice(-2000); });
        E.on('error', reject);
        E.on('close', (code) => { if (job.cancelled) return reject(new Error('CANCELLED')); if (code && !raw.length) return reject(new Error(`${tr('The face tracker stopped')} · ${err.trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ') || code}`)); resolve(); });
      });
      // the face on every frame: the frames where it was missed are filled from their neighbours
      // back to the clip's pixels; the mesh gives the turn in 3D, the detector alone (5 points) is the fallback
      const poses = raw.map((r) => {
        if (!r) return null;
        if (r.m) { const n = r.m.slice(); for (let j = 0; j < 5; j++) { n[1 + j * 3] /= kx; n[2 + j * 3] /= ky; n[3 + j * 3] /= kx; } const q = meshPose(n); q.H = q.h * 1.15; return q; }
        const n = r.f, q = headPose([0, 1, 2, 3, 4].map((j) => [n[5 + j * 2] / kx, n[6 + j * 2] / ky])); q.H = n[4] / ky; return q;
      });
      const seen = poses.filter(Boolean).length;
      if (!seen) throw new Error(ERR.FACE_NONE);
      const hs = poses.map((q) => (q ? q.H : null));
      const fill = (arr, key) => {
        const v = arr.map((x) => (x == null ? null : key ? x[key] : x)), n = v.length; let last = -1;
        for (let i = 0; i < n; i++) if (v[i] != null) { if (last < 0) for (let j = 0; j < i; j++) v[j] = v[i]; else for (let j = last + 1; j < i; j++) v[j] = v[last] + (v[i] - v[last]) * ((j - last) / (i - last)); last = i; }
        for (let j = last + 1; j < n; j++) v[j] = v[last];
        return v;
      };
      const cx = smoothSeries(fill(poses, 'cx'), 1), cy = smoothSeries(fill(poses, 'cy'), 1), sc = smoothSeries(fill(poses, 's'), 2.5);
      const rx = smoothSeries(unwrap(fill(poses, 'rx')), 2.5), ry = smoothSeries(unwrap(fill(poses, 'ry')), 2.5), rz = smoothSeries(unwrap(fill(poses, 'rz')), 1.5);
      const sRef = sc.slice().sort((a, b) => a - b)[sc.length >> 1], H0 = fill(hs).slice().sort((a, b) => a - b)[hs.length >> 1];
      if (FS.kind === 'reframe') { // the frame follows the head: calmer (more smoothing), clamped so no border shows
        fcMsg('Reframing on the head…', 95);
        const sig = 1 + Number(FS.smooth || 5) * 1.6, hx = smoothSeries(fill(poses, 'cx'), sig), hy = smoothSeries(fill(poses, 'cy'), sig);
        const rsv = typeof RSV !== 'undefined' && RSV;
        let rr;
        if (rsv) rr = await host('nt_reframe', { index: info.index, a: info.a, fps: info.fps, w: info.w, h: info.h, zoom: Number(FS.zoom || 100) / 100, cx: hx.map((x) => Math.round(x * 10) / 10), cy: hy.map((y) => Math.round(y * 10) / 10) });
        else {
          const W = ctx.w || info.w, Hc = ctx.h || info.h, sc0 = Math.max(W / info.w, Hc / info.h) * Math.max(1, Number(FS.zoom || 100) / 100), hw = info.w * sc0 / 2, hh = info.h * sc0 / 2;
          const pos = hx.map((x, i) => { let X = W / 2 - (x - info.w / 2) * sc0, Y = Hc / 2 - (hy[i] - info.h / 2) * sc0; X = Math.max(W - hw, Math.min(hw, X)); Y = Math.max(Hc - hh, Math.min(hh, Y)); return [Math.round(X * 100) / 100, Math.round(Y * 100) / 100]; });
          rr = await host('nt_reframe', { index: info.index, a: info.a, fps: info.fps, w: info.w, h: info.h, scale: Math.round(sc0 * 10000) / 100, pos });
        }
        if (!rr.ok) throw new Error(ERR[rr.error] || rr.error);
        flash(btn, true); status(`${tr('Head kept in the middle')} · ${raw.length} frames${seen < raw.length ? ` · ${raw.length - seen} without a face, filled in` : ''}`, 'done', true);
        return;
      }
      fcMsg('Putting it on the face…', 95);
      const r = await host('nt_faceApply', {
        index: info.index, w: info.w, h: info.h, iw: PPRO && fcState.kind === 'image' && NODE ? ppProbe(fcState.image).w : 0, ih: PPRO && fcState.kind === 'image' && NODE ? ppProbe(fcState.image).h : 0, other: info.other || 0, a: info.a, fps: info.fps, kind: FS.kind, text: String(FS.text || ''), image: FS.image, td: false, turns: !!FS.turns, place: FS.place, H0,
        pos: cx.map((x, i) => [Math.round(x * 100) / 100, Math.round(cy[i] * 100) / 100]), sc: sc.map((x) => Math.round((x / sRef) * 10000) / 100),
        rx: rx.map((x) => Math.round(x * 100) / 100), ry: ry.map((x) => Math.round(x * 100) / 100), rz: rz.map((x) => Math.round(x * 100) / 100),
      });
      if (!r.ok) throw new Error(ERR[r.error] || r.error);
      flash(btn, true);
      status(`Face tracked · ${raw.length} frames${seen < raw.length ? ` · ${raw.length - seen} without a face, filled in` : ''} · move or resize “${r.name}” as you like, it keeps following`, 'done', true);
    } catch (e) {
      flash(btn, false); status(e.message === 'CANCELLED' ? 'Cancelled' : e.message, e.message === 'CANCELLED' ? 'done' : 'err');
    } finally { fcJob = null; render(); }
  }
  const Face = {
    render(v) {
      const busy = !!fcJob, kind = fcState.kind;
      v.innerHTML = `<div class="mk-hero">${ICON.face}<div><b>Follow a face</b><small>Select a video with a face, then click: a text, an image or a layer follows the head, its turns included. It runs on your computer.</small></div></div>
        <div class="row"><span class="cap">Add</span><div class="seg grow">${[['text', 'Text'], ['image', 'Image'], ['layer', 'A layer']].map(([k2, n]) => `<button data-fk="${k2}" class="${kind === k2 ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        ${kind === 'text' ? `<div class="field"><input class="in" id="fcText" value="${esc(fcState.text)}" placeholder="Your text" spellcheck="false"></div>` : ''}
        ${kind === 'image' ? `<div class="row"><button class="b grow" id="fcImg" title="Choose the image (PNG with transparency works best)">${ICON.image}<span class="lbl">${fcState.image ? esc(fcState.image.split(/[\\/]/).pop()) : 'Choose an image'}</span></button></div>` : ''}
        ${kind === 'layer' ? '<div class="bx-hint">Select the video first, then Ctrl-click (Cmd on Mac) the layer that should follow the face.</div>' : ''}
        <div class="row"><span class="cap">Place</span><div class="seg grow">${[['above', 'Above'], ['forehead', 'Forehead'], ['face', 'Face']].map(([k2, n]) => `<button data-fp="${k2}" class="${fcState.place === k2 ? 'on' : ''}" title="${n}">${n}</button>`).join('')}</div></div>
        <div class="row"><span class="cap">Who</span><div class="seg grow">${FC_WHO.map(([k2, n, t]) => `<button data-fw="${k2}" class="${(fcState.who || 'auto') === k2 ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        ${opt('turns', 'Follow the head turns (3D)', fcState.turns, 'Turns up/down, left/right and tilts with the head. Off: only position, size and tilt')}
        ${opt('sel', 'Only the selected layer', fcState.sel !== false, 'Only the visible part of the layer (between its start and end in the timeline), not the whole video file')}${opt('wa', 'Only the work area', fcState.wa, 'Only between the start and end of the work area (B and N), not the whole clip: much quicker')}
        ${busy ? `<div class="mk-run"><div class="mk-track"><i id="fcBar" style="width:${fcJob.pct || 0}%"></i></div><span id="fcMsg">${esc(fcJob.msg || 'Starting…')}</span><button class="b" id="fcStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`
          : `<button class="b main big needs-comp" id="fcGo" title="Follow the face · On the selected video">${ICON.face}<span class="lbl">Follow the face</span></button>`}
        <div class="bx-hint">Several people: choose who with Auto, Left or Right. Everything stays editable: the motion is on a null, your text, image or layer is its child.</div>`;
      const save = () => store.set('face', fcState);
      $$('[data-fk]', v).forEach((b) => b.addEventListener('click', () => { fcState.kind = b.dataset.fk; save(); render(); }));
      $$('[data-fp]', v).forEach((b) => b.addEventListener('click', () => { fcState.place = b.dataset.fp; save(); $$('[data-fp]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      $$('[data-fw]', v).forEach((b) => b.addEventListener('click', () => { fcState.who = b.dataset.fw; save(); $$('[data-fw]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      bindOpts(v, fcState, save);
      const t = $('#fcText', v); if (t) { t.addEventListener('keydown', (e) => e.stopPropagation()); t.addEventListener('input', () => { fcState.text = t.value; save(); }); }
      const im = $('#fcImg', v); if (im) im.addEventListener('click', async () => { const r = await host('nt_pickImage'); if (r.ok) { fcState.image = r.path; save(); render(); } });
      const go = $('#fcGo', v); if (go) go.addEventListener('click', (e) => runFace(e.currentTarget));
      const st = $('#fcStop', v); if (st) st.addEventListener('click', () => { if (!fcJob) return; fcJob.cancelled = true; fcJob.procs.forEach((p) => { try { p.kill(); } catch { /* ended */ } }); });
    },
  };


  // ═════════════ 3.5 · FIT TO COMP, STABILIZE
  async function doFit(btn, mode) {
    remember(mode === 'fill' ? 'fit:fill' : 'fit');
    let sizes = null;
    if (PPRO && NODE) { // the size of clips Premiere / Resolve don't tell: read from the file
      try { const f = await host('nt_selFiles'); if (f.ok) f.clips.forEach((c) => { if (!c.known && c.path) { try { const q = ppProbe(c.path); if (q && q.w) { sizes = sizes || {}; sizes[c.index] = [q.w, q.h]; } } catch { /* unreadable */ } } }); } catch { /* the host says */ }
    }
    return run(btn, host('nt_fitLayers', { mode, sizes }), (r) => `${mode === 'fill' ? tr('Fills the comp') : tr('Fits the comp')} · ${plural(r.count, 'layer')}`);
  }
  const doStabilize = (btn) => (remember('stabilize'), run(btn, host('nt_stabilize'), (r) => `${tr('Stabilizing')} · ${plural(r.count, 'layer')} · ${PPRO && typeof RSV !== 'undefined' && RSV ? tr('Resolve’s stabilizer (Inspector › Stabilization)') : tr('Warp Stabilizer analyses it in the background')}`));

  // ═════════════ 3.5 · SCENE CUTS: every change of shot of the selected clip found by the panel (FFmpeg's scene score
  // on a small copy of the picture), then the clip is cut there (or markers, in DaVinci Resolve or if asked)
  const scState = { sens: 55, markers: false, sel: true, wa: false, ...store.get('scenes', {}) };
  let scJob = null, scLast = null;
  function scMsg(t, pct) { if (scJob) { scJob.msg = t; scJob.pct = pct; } const m = $('#scMsg'); if (m) m.textContent = t; else status(t); const b = $('#scBar'); if (b && pct != null) b.style.width = `${Math.max(0, Math.min(100, pct))}%`; }
  // the frames as tiny grey pictures (64×36), read by FFmpeg from a video or from images
  const SC_W = 64, SC_H = 36, SC_N = SC_W * SC_H;
  function scFrames(ff, inArgs, pre, job, onSec) {
    return new Promise((resolve, reject) => {
      const p = nreq('child_process').spawn(ff, ['-hide_banner', '-nostdin', ...inArgs, '-an', '-sn', '-dn', '-vf', `${pre}scale=${SC_W}:${SC_H}:flags=area,format=gray`, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { windowsHide: true });
      job.procs.push(p);
      const frames = []; let rest = Buffer.alloc(0), err = '';
      p.stdout.on('data', (c) => { let b = rest.length ? Buffer.concat([rest, c]) : c; while (b.length >= SC_N) { frames.push(new Uint8Array(b.subarray(0, SC_N))); b = b.subarray(SC_N); } rest = Buffer.from(b); });
      p.stderr.on('data', (c) => { err = (err + c).slice(-1500); const tm = /time=(\d+):(\d+):([\d.]+)/.exec(String(c)); if (tm && onSec) onSec(Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3])); });
      p.on('error', reject);
      p.on('close', () => { if (job.cancelled) return reject(new Error('CANCELLED')); if (!frames.length && /does not contain any stream|matches no streams|Output file .* does not contain/i.test(err) && !/No such file|Permission denied/i.test(err)) return reject(new Error(tr('This clip has no picture to cut (only sound, or an unreadable file): select a video clip'))); if (!frames.length) return reject(new Error(`${tr('The video couldn’t be read')}${err ? ' · ' + err.trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ') : ''}`)); resolve(frames); });
    });
  }
  // how different two frames are (0 to 1): the pixels, and the spread of the light (a camera move changes the
  // pixels but not the spread; a change of shot changes both)
  function scDiff(A, B) {
    let m = 0; const ha = new Float32Array(16), hb = new Float32Array(16);
    for (let k = 0; k < SC_N; k++) { m += Math.abs(A[k] - B[k]); ha[A[k] >> 4]++; hb[B[k] >> 4]++; }
    let h = 0; for (let j = 0; j < 16; j++) h += Math.abs(ha[j] - hb[j]);
    return 0.5 * (m / SC_N / 255) * 2.2 + 0.5 * (h / (2 * SC_N));
  }
  // the changes of shot: a jump much bigger than the frames around it. Sensitivity 0…100
  function scFind(frames, sens) {
    const n = frames.length, d = new Float32Array(n), out = [];
    for (let i = 1; i < n; i++) d[i] = scDiff(frames[i - 1], frames[i]);
    const thr = 0.34 - Number(sens) * 0.0027; // 55 → 0.19, 100 → 0.07
    for (let i = 1; i < n; i++) {
      if (d[i] < thr || d[i] < d[i - 1] || (i + 1 < n && d[i] < d[i + 1])) continue;
      const near = []; for (let j = Math.max(1, i - 8); j < Math.min(n, i + 9); j++) if (Math.abs(j - i) > 1) near.push(d[j]);
      near.sort((x, y) => x - y); const med = near.length ? near[near.length >> 1] : 0;
      if (d[i] > med * 2.6 + 0.02) out.push(i);
    }
    return out;
  }
  async function runScenes(btn) {
    if (!NODE) { flash(btn, true); return status('6 scenes found (preview) · cut', 'done', true); }
    if (scJob) return;
    const rsv = typeof RSV !== 'undefined' && RSV;
    const info = await host(PPRO ? 'nt_maskInfo' : 'nt_scenesInfo', { wa: !!scState.wa, whole: scState.sel === false });
    if (!info.ok) { flash(btn, false); return status(ERR[info.error] || info.error, 'err'); }
    const ff = binPath('ffmpeg'); if (!ff) return status('FFmpeg is missing from the panel: reinstall uitoolkit', 'err');
    const job = scJob = { procs: [], cancelled: false }; render();
    const fs = nreq('fs'), path = nreq('path'), os = nreq('os'), dirs = [];
    try {
      const fps = info.fps || 30, dur = Math.max(1 / fps, info.b - info.a);
      let times = []; // the source times of the changes of shot
      if (!info.comp) { // a video file: every frame
        scMsg('Looking for the changes of shot…', 0);
        const fr = await scFrames(ff, ['-ss', info.a.toFixed(4), '-i', info.path, '-t', dur.toFixed(4)], `fps=${fps},`, job, (sec) => scMsg(`${tr('Looking for the changes of shot')} · ${Math.min(99, Math.round((sec / dur) * 100))}%`, (sec / dur) * 100));
        times = scFind(fr, scState.sens).map((i) => info.a + i / fps);
      } else { // a comp (After Effects): a few frames per second first, then every frame around each change
        const grab = async (ts, tag, base, span) => {
          const dir = path.join(os.tmpdir(), `uitoolkit_scenes_${tag}_${Date.now()}`); fs.mkdirSync(dir, { recursive: true }); dirs.push(dir);
          const r = await host('nt_compGrab', { index: info.index, times: ts, dir });
          if (!r || !r.ok) throw new Error(ERR[r && r.error] || (r && r.error) || ERR.COMP_RENDER || 'The comp couldn’t be rendered');
          await cpWait(dir, ts.length, (k) => scMsg(`${tr('Rendering the comp')} · ${k}/${ts.length}`, base + (k / ts.length) * span));
          return scFrames(ff, ['-framerate', '1', '-start_number', '1', '-i', path.join(dir, 'f_%05d.png')], '', job);
        };
        let step = 1 / 6; while (dur / step > 1500) step *= 2;
        const coarse = []; for (let t = info.a; t < info.b - 1e-6; t += step) coarse.push(Math.round(t * fps) / fps);
        scMsg(`${tr('Rendering the comp')}…`, 0);
        const cf = await grab(coarse, 'a', 0, 70);
        const cand = scFind(cf, Math.min(100, Number(scState.sens) + 10));
        for (let c = 0; c < cand.length; c++) {
          if (job.cancelled) throw new Error('CANCELLED');
          const t0 = coarse[cand[c] - 1], t1 = coarse[cand[c]], fine = [];
          for (let f = Math.round(t0 * fps); f <= Math.round(t1 * fps); f++) fine.push(f / fps);
          const fr = await grab(fine, 'b' + c, 70 + (c / cand.length) * 28, 28 / cand.length);
          let best = 1, bd = -1; for (let i = 1; i < fr.length; i++) { const x = scDiff(fr[i - 1], fr[i]); if (x > bd) { bd = x; best = i; } }
          times.push(fine[Math.min(best, fine.length - 1)]);
        }
      }
      // source time → timeline time
      const toTl = (t) => info.s + (t - info.a) / (info.speed || 1);
      const fd = 1 / (ctx.fps || fps), cuts = [];
      times.forEach((t) => { const x = Math.round(toTl(t) / fd) * fd; if (!cuts.length || x - cuts[cuts.length - 1] > fd * 3) cuts.push(x); });
      scLast = { n: cuts.length, name: info.name };
      if (!cuts.length) { flash(btn, false); return status(ERR.NO_SCENES, 'err'); }
      if (scState.markers || rsv || info.self) {
        const r = rsv ? await host('nt_markers', cuts, 'uitoolkit scene', 'Cyan') : await host('nt_beatMarkers', info.self ? 0 : info.index, cuts, 'comp', false);
        if (!r.ok) throw new Error(ERR[r.error] || r.error);
        flash(btn, true); status(`${plural(cuts.length, 'change of shot', 'changes of shot')} · ${tr('markers added')}${rsv && !scState.markers ? ` · ${tr('DaVinci Resolve doesn’t let a panel cut clips: Ctrl+B at each marker')}` : ''}`, 'done', true);
      } else {
        const r = await host('nt_splitAt', cuts, -1);
        if (!r.ok) throw new Error(ERR[r.error] || r.error);
        flash(btn, true); status(`${plural(r.count, 'cut')} · ${plural(cuts.length, 'change of shot', 'changes of shot')}`, 'done', true);
      }
    } catch (e) { flash(btn, false); status(e.message === 'CANCELLED' ? 'Cancelled' : (ERR[e.message] || e.message), e.message === 'CANCELLED' ? 'done' : 'err'); } finally {
      dirs.forEach((d) => { try { fs.rmSync ? fs.rmSync(d, { recursive: true, force: true }) : null; } catch { /* temp */ } });
      scJob = null; render();
    }
  }
  const Scenes = {
    render(v) {
      const busy = !!scJob, rsv = typeof RSV !== 'undefined' && RSV;
      v.innerHTML = `<div class="mk-hero">${ICON.scenes}<div><b>Scene cuts</b><small>Select a clip made of several shots (a trailer, a TikTok, a film), then click: it is cut at every change of shot${rsv ? ' (DaVinci Resolve: markers at each one)' : ''}.</small></div></div>
        <div class="bx-params"><label class="bx-p" title="Sensitivity · Higher finds softer changes (and more of them)"><span>Sensitivity</span><input type="range" min="0" max="100" step="1" value="${scState.sens}" id="scSens"><i id="scSensV">${scState.sens}</i></label></div>
        ${rsv ? '' : opt('markers', 'Only add markers', scState.markers, 'Markers at each change of shot, the clip stays whole')}
        ${opt('sel', 'Only the selected layer', scState.sel !== false, 'Only the visible part of the layer, not the whole video file')}${opt('wa', 'Only the work area', scState.wa, 'Only between the start and end of the work area')}
        ${PPRO ? '' : `<div class="bx-hint">${esc(tr('A precomp works too. Nothing selected: the whole comp, with a marker at each change of shot'))}</div>`}
        ${busy ? `<div class="mk-run"><div class="mk-track"><i id="scBar" style="width:${scJob.pct || 0}%"></i></div><span id="scMsg">${esc(scJob.msg || 'Starting…')}</span><button class="b" id="scStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`
          : `<button class="b main big needs-comp" id="scGo" title="Find the changes of shot · In the selected clip (its visible part)">${ICON.scenes}<span class="lbl">${rsv || scState.markers ? 'Find the scenes' : 'Cut at each scene'}</span></button>`}
        ${scLast ? `<div class="bx-hint">${esc(tr('Last time'))}: ${plural(scLast.n, 'change of shot', 'changes of shot')} · ${esc(scLast.name)}</div>` : ''}
        <div class="bx-hint">Too many cuts: lower the sensitivity. A cut missed (a soft fade): raise it. Ctrl+Z undoes the cuts.</div>`;
      bindOpts(v, scState, () => store.set('scenes', scState), () => render());
      const sl = $('#scSens', v); sl.addEventListener('input', () => { scState.sens = Number(sl.value); $('#scSensV', v).textContent = sl.value; store.set('scenes', scState); });
      const go = $('#scGo', v); if (go) go.addEventListener('click', (e) => runScenes(e.currentTarget));
      const st = $('#scStop', v); if (st) st.addEventListener('click', () => { if (!scJob) return; scJob.cancelled = true; scJob.procs.forEach((x) => { try { x.kill(); } catch { /* ended */ } }); });
    },
  };

  // ═════════════ 3.5 · HEAD TRACK: the face tracker (same engine as Face tracking), then either the clip is zoomed to cover
  // the frame and moved so the head stays in the middle (any comp size or format: 9:16, 1:1, 16:9…), or a null follows
  // the head (After Effects). Smoothness: how calmly the frame follows.
  const hdState = { mode: 'center', zoom: 100, smooth: 5, who: 'auto', sel: true, wa: false, text: '', place: 'above', ...store.get('head', {}) };
  const Head = {
    render(v) {
      const busy = !!fcJob, nullOk = !PPRO;
      if (!nullOk && hdState.mode === 'null') hdState.mode = 'center';
      const HD_MODES = [['center', 'Keep it centered', 'The clip is zoomed to cover the comp and moves so the head stays in the middle, whatever the format (9:16, 1:1…)'], ['text', 'A text follows', 'A text follows the head, the turns included: still editable'], ...(nullOk ? [['null', 'A null follows', 'A null follows the head (position, size, tilt): parent anything to it']] : [])];
      v.innerHTML = `<div class="mk-hero">${ICON.head}<div><b>Head track</b><small>Select a video with a person, then click. It runs on your computer.</small></div></div>
        <div class="row"><div class="seg grow" id="hdMode">${HD_MODES.map(([k, n, t]) => `<button data-hm="${k}" class="${hdState.mode === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        ${hdState.mode === 'text' ? `<div class="row"><input class="in grow" id="hdText" placeholder="${esc(tr('Your text'))}" value="${esc(hdState.text || '')}" spellcheck="false"></div><div class="row"><span class="cap">Where</span><div class="seg grow">${[['above', 'Above the head'], ['forehead', 'Forehead'], ['face', 'On the face']].map(([k2, n]) => `<button data-hp="${k2}" class="${(hdState.place || 'above') === k2 ? 'on' : ''}">${n}</button>`).join('')}</div></div>` : ''}
        ${hdState.mode === 'center' ? `<div class="bx-params"><label class="bx-p" title="Zoom · 100: the clip just covers the frame. More: closer to the face"><span>Zoom</span><input type="range" min="100" max="250" step="5" value="${hdState.zoom}" data-hd="zoom"><i>${hdState.zoom}%</i></label>
          <label class="bx-p" title="Smoothness · Low: follows every move. High: a calm camera"><span>Smoothness</span><input type="range" min="1" max="10" step="1" value="${hdState.smooth}" data-hd="smooth"><i>${hdState.smooth}</i></label></div>` : ''}
        <div class="row"><span class="cap">Who</span><div class="seg grow">${FC_WHO.map(([k2, n, t]) => `<button data-hw="${k2}" class="${(hdState.who || 'auto') === k2 ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        ${opt('sel', 'Only the selected layer', hdState.sel !== false, 'Only the visible part of the layer, not the whole video file')}${opt('wa', 'Only the work area', hdState.wa, 'Only between the start and end of the work area')}
        ${busy ? `<div class="mk-run"><div class="mk-track"><i id="fcBar" style="width:${fcJob.pct || 0}%"></i></div><span id="fcMsg">${esc(fcJob.msg || 'Starting…')}</span><button class="b" id="fcStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`
          : `<button class="b main big needs-comp" id="hdGo" title="Track the head · On the selected video">${ICON.head}<span class="lbl">Track the head</span></button>`}
        <div class="bx-hint">${hdState.mode === 'center' ? 'The clip gets one keyframe per frame on its position (and its zoom). Ctrl+Z undoes it.' : hdState.mode === 'text' ? 'The text follows the head: change its font, size and color as you like, it keeps following.' : 'The null sits on the head, in the clip’s own space: parent a text, a logo or an effect to it.'}</div>`;
      const save = () => store.set('head', hdState);
      $$('[data-hm]', v).forEach((b) => b.addEventListener('click', () => { hdState.mode = b.dataset.hm; save(); render(); }));
      $$('[data-hw]', v).forEach((b) => b.addEventListener('click', () => { hdState.who = b.dataset.hw; save(); $$('[data-hw]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      $$('[data-hd]', v).forEach((r) => r.addEventListener('input', () => { hdState[r.dataset.hd] = Number(r.value); save(); r.nextElementSibling.textContent = r.dataset.hd === 'zoom' ? `${r.value}%` : r.value; }));
      bindOpts(v, hdState, save);
      const ht = $('#hdText', v); if (ht) { ht.addEventListener('keydown', (e) => e.stopPropagation()); ht.addEventListener('input', () => { hdState.text = ht.value; save(); }); }
      $$('[data-hp]', v).forEach((b) => b.addEventListener('click', () => { hdState.place = b.dataset.hp; save(); $$('[data-hp]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      const go = $('#hdGo', v); if (go) go.addEventListener('click', (e) => runFace(e.currentTarget, hdState.mode === 'null' ? 'null' : hdState.mode === 'text' ? 'text' : 'reframe'));
      const st = $('#fcStop', v); if (st) st.addEventListener('click', () => { if (!fcJob) return; fcJob.cancelled = true; fcJob.procs.forEach((p2) => { try { p2.kill(); } catch { /* ended */ } }); });
    },
  };

  // ═════════════ 3.5 · ORGANIZE THE PROJECT: the panel reads what the project holds, groups it (by kind, or by file type:
  // MP4, MOV, MP3…), and on Process the folders are made in the project (After Effects' Project panel, Premiere's bins,
  // Resolve's Media Pool) and everything goes in. Unused footage can stay, go to its own folder, or (After Effects)
  // be removed. The files on the disk are never moved.
  const ORG_CATS = [['video', 'Videos', /^(mp4|mov|m4v|avi|mkv|webm|mxf|mts|m2ts|wmv|flv|mpg|mpeg|r3d|braw|ari|dng|prores|3gp|ts|vob|gif)$/], ['audio', 'Audio', /^(mp3|wav|aif|aiff|m4a|aac|flac|ogg|wma|opus|caf)$/], ['image', 'Images', /^(png|jpg|jpeg|webp|tif|tiff|psd|exr|bmp|heic|heif|tga|svg|ai|eps|pdf|dpx|hdr|jfif|avif)$/]];
  const orgState = { by: 'cat', off: {}, unused: 'keep', ae: true, disk: false, relink: 'none', dest: '', ...store.get('organize', {}) };
  let orgScan = null, orgBusy = false, colInfo = null, colJob = null, colLast = null;
  function orgKind(it) {
    if (it.seq || it.kind === 'comp') return it.pre ? 'precomp' : 'comp';
    if (it.kind === 'solid' || it.adj) return 'solid';
    const c = ORG_CATS.find((x) => x[2].test(it.ext || '')); return c ? c[0] : 'other';
  }
  const ORG_NAMES = () => ({ video: tr('Videos'), audio: tr('Audio'), image: tr('Images'), comp: PPRO ? tr('Sequences') : tr('Comps'), precomp: tr('Precomps'), solid: PPRO ? tr('Mattes and adjustments') : tr('Solids'), other: tr('Other') });
  function orgGroups() {
    if (!orgScan) return [];
    const g = new Map(), names = ORG_NAMES();
    orgScan.items.forEach((it) => {
      if (orgState.unused !== 'keep' && !it.used) return;
      const k = orgKind(it), key = orgState.by === 'type' && it.ext && !['comp', 'precomp', 'solid'].includes(k) ? 'x:' + it.ext : 'k:' + k;
      if (!g.has(key)) g.set(key, { key, folder: key[0] === 'x' ? it.ext.toUpperCase() : names[k], ids: [] });
      g.get(key).ids.push(it.id);
    });
    const order = ['k:comp', 'k:precomp', 'k:video', 'k:audio', 'k:image', 'k:solid', 'k:other'];
    return [...g.values()].sort((a, b) => ((order.indexOf(a.key) + 99) % 99) - ((order.indexOf(b.key) + 99) % 99) || a.folder.localeCompare(b.folder));
  }
  const fmtBytes = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${Math.round(n / 1048576)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${Math.round(n)} B`);
  const safeName = (t) => String(t).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || 'Project';
  const colEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const shortPath = (f) => { const a = String(f).split(/[\\/]+/).filter(Boolean); return a.length > 2 ? `…/${a.slice(-2).join('/')}` : f; };
  async function orgDoScan(quiet) {
    const r = await host('nt_orgScan');
    if (!r.ok) { if (!quiet) status(ERR[r.error] || r.error, 'err'); return; }
    orgScan = { ...r, items: r.items || [] };
    if (orgState.disk) await colDoScan(true);
    if (shown('organize') && !colJob) render();
  }
  // the files of the project on the disk (paths, sizes; a sequence is all its frames)
  async function colDoScan(quiet) {
    const r = await host('nt_collectInfo');
    if (!r.ok) { if (!quiet) status(ERR[r.error] || r.error, 'err'); return; }
    const map = new Map(), fs = NODE ? nreq('fs') : null, path = NODE ? nreq('path') : null;
    (r.items || []).forEach((it) => {
      it.size = it.size || 0; it.files = [it.path];
      if (NODE) {
        it.size = 0;
        try {
          if (it.seq) {
            const dir = path.dirname(it.path), m = /^(.*?)(\d+)(\.[^.]+)$/.exec(path.basename(it.path));
            if (m) { const re = new RegExp(`^${colEsc(m[1])}\\d+${colEsc(m[3])}$`, 'i'); it.files = fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => path.join(dir, f)); it.seqName = m[1].replace(/[\s._-]+$/, '') || path.basename(dir); }
          }
          it.files.forEach((f) => { it.size += fs.statSync(f).size; });
        } catch { it.missing = true; }
      }
      map.set(it.id, it);
    });
    colInfo = { map, project: r.project || 'Untitled' };
  }
  function hostOutdated() { const w = document.getElementById('hostWarn'); if (w) w.hidden = false; status('Close and reopen After Effects: it still runs the old script of this panel', 'err'); }
  const colRoot = () => (orgState.dest && colInfo ? (NODE ? nreq('path').join(orgState.dest, `${safeName(colInfo.project)} - collected`) : `${orgState.dest}/${safeName(colInfo.project)} - collected`) : '');
  // the files that go to the disk: in the SAME folders the Project panel gets
  function diskPlan() {
    if (!colInfo || !orgScan) return [];
    const out = [], seen = new Set(), add = (ids, folder) => ids.forEach((id) => { const it = colInfo.map.get(id); if (it && !it.missing && !seen.has(id)) { seen.add(id); out.push({ it, folder }); } });
    orgGroups().filter((g) => !orgState.off[g.key]).forEach((g) => add(g.ids, g.folder));
    if (orgState.unused === 'folder') add(orgScan.items.filter((it) => !it.used).map((it) => it.id), tr('Unused'));
    return out;
  }
  async function diskCopy(todo) {
    const fs = nreq('fs'), path = nreq('path'), root = colRoot(), total = todo.reduce((a, x) => a + (x.it.size || 0), 0);
    if (typeof fs.statfs === 'function') { // enough room?
      const free = await new Promise((res) => { try { fs.statfs(orgState.dest, (e, st) => res(e || !st ? Infinity : st.bavail * st.bsize)); } catch { res(Infinity); } });
      if (free < total * 1.02) { status(`Not enough space there: ${fmtBytes(total)} needed, ${fmtBytes(free)} free`, 'err'); return null; }
    }
    colJob = { cancelled: false, done: 0, count: todo.length, bytes: 0, total, msg: 'Starting…' }; colLast = null; render();
    const bar = () => { const b = document.getElementById('colBar'), m = document.getElementById('colMsg'); if (b) b.style.width = `${total ? Math.min(100, (colJob.bytes / total) * 100) : (colJob.done / colJob.count) * 100}%`; if (m) m.textContent = colJob.msg; };
    const usedT = new Set(), bySrc = new Map(), links = []; let copied = 0, skipped = 0, bytes = 0, failed = 0;
    const place = (dir, name, src) => {
      let t = path.join(dir, name), n = 2; const ext = path.extname(name), base = path.basename(name, ext);
      const same = (f) => { try { return fs.statSync(f).size === fs.statSync(src).size; } catch { return false; } };
      while (usedT.has(t.toLowerCase()) || (fs.existsSync(t) && !same(t))) t = path.join(dir, `${base} (${n++})${ext}`);
      usedT.add(t.toLowerCase()); return t;
    };
    for (const { it, folder } of todo) {
      if (colJob.cancelled) break;
      colJob.msg = `${colJob.done + 1} of ${colJob.count} · ${it.name}`; bar();
      try {
        const key = it.path.toLowerCase();
        if (bySrc.has(key)) { links.push({ id: it.id, path: bySrc.get(key), seq: !!it.seq }); colJob.done++; continue; }
        const dir = path.join(root, safeName(folder), it.seq ? safeName(it.seqName || path.basename(it.name, path.extname(it.name))) : '');
        fs.mkdirSync(dir, { recursive: true });
        let first = '';
        for (const f of it.files || [it.path]) {
          if (colJob.cancelled) break;
          const t = it.seq ? path.join(dir, path.basename(f)) : place(dir, path.basename(f), f);
          if (fs.existsSync(t) && fs.statSync(t).size === fs.statSync(f).size) skipped++; else { await fs.promises.copyFile(f, t); copied++; }
          if (f === it.path) first = t; bytes += fs.statSync(f).size; colJob.bytes = bytes; bar();
        }
        if (first) { bySrc.set(key, first); links.push({ id: it.id, path: first, seq: !!it.seq }); }
      } catch { failed++; }
      colJob.done++;
    }
    const cancelled = colJob.cancelled; colJob = null;
    let tail = '';
    if (!cancelled && links.length && orgState.relink !== 'none') {
      const r = await host('nt_collectRelink', { items: links });
      tail = r && r.ok ? ` · project relinked${r.failed && r.failed.length ? ` (${r.failed.length} not)` : ''}` : ' · relinking failed';
      if (r && r.ok && orgState.relink === 'save') { const sv = await host('nt_collectSave', { path: path.join(root, `${safeName(colInfo.project)}.aep`) }); tail += sv && sv.ok ? ' · project saved there' : ' · project not saved'; }
    }
    colLast = { root, copied, skipped, bytes, failed, cancelled };
    return { copied, skipped, bytes, failed, cancelled, tail };
  }
  async function orgProcess(btn) {
    if (orgBusy || colJob) return;
    if (!orgState.ae && !orgState.disk) return status('Turn on at least one: sort the Project panel or copy the files', 'err');
    if (orgState.disk && !NODE) return status('Copying files works inside After Effects', 'err');
    if (orgState.disk && !orgState.dest) return status('Choose the folder for the copies first', 'err');
    if (!orgScan) await orgDoScan(); if (!orgScan) return;
    if (orgState.disk && !colInfo) await colDoScan(); if (orgState.disk && !colInfo) return;
    const groups = orgGroups().filter((g) => !orgState.off[g.key]), unusedIds = orgScan.items.filter((it) => !it.used).map((it) => it.id);
    if (!groups.length && !(orgState.unused !== 'keep' && unusedIds.length)) return status('Nothing to organize: tick at least one folder', 'err');
    const todo = orgState.disk ? diskPlan() : [];
    if (orgState.disk && !todo.length) return status('No files to copy: the project has no footage files in the ticked folders', 'err');
    orgBusy = true; let moved = 0;
    if (orgState.ae) {
      const plan = { groups: groups.map((g) => ({ folder: g.folder, ids: g.ids })), unused: orgState.unused === 'keep' ? null : { folder: tr('Unused'), ids: unusedIds, remove: orgState.unused === 'delete' } };
      remember('go:organize');
      const r = await run(btn, host('nt_orgApply', plan), (x) => `${tr('Project organized')} · ${plural(x.moved, 'item')} ${tr('in')} ${plural(groups.length + (plan.unused && !plan.unused.remove && unusedIds.length ? 1 : 0), 'folder')}${x.deleted ? ` · ${plural(x.deleted, 'unused item')} ${tr('removed')}` : ''}`);
      if (!r || !r.ok) { orgBusy = false; return; }
      moved = r.moved || 0;
    }
    let res = null;
    if (orgState.disk) { res = await diskCopy(todo); if (!res) { orgBusy = false; return; } }
    orgBusy = false;
    if (res) status(`${orgState.ae ? `${tr('Project organized')} · ` : ''}${res.cancelled ? 'Copying stopped' : 'Files copied'} · ${plural(res.copied + res.skipped, 'file')} · ${fmtBytes(res.bytes)}${res.failed ? ` · ${res.failed} failed` : ''}${res.tail}`, res.failed || res.cancelled ? 'err' : 'done');
    orgScan = null; colInfo = null; if (shown('organize')) render();
  }
  const Organize = {
    render(v) {
      if (colJob) {
        v.innerHTML = `<div class="mk-hero">${ICON.download}<div><b>Copying the files…</b><small>Into ${esc(shortPath(colRoot()))}. Your originals stay where they are.</small></div></div>
          <div class="mk-run"><div class="mk-track"><i id="colBar" style="width:${colJob.total ? (colJob.bytes / colJob.total) * 100 : 0}%"></i></div><span id="colMsg">${esc(colJob.msg)}</span><button class="b" id="colStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`;
        $('#colStop', v).addEventListener('click', () => { if (colJob) colJob.cancelled = true; });
        return;
      }
      if (!orgScan) { v.innerHTML = '<div class="hint" style="padding:18px 0"><b>Reading the project…</b></div>'; orgDoScan(); return; }
      const groups = orgGroups(), unused = orgScan.items.filter((it) => !it.used).length, canDel = !PPRO, disk = orgState.disk && colInfo;
      const gInfo = (g) => { let n = 0, sz = 0; g.ids.forEach((id) => { const it = disk && colInfo.map.get(id); if (it && !it.missing) { n++; sz += it.size || 0; } }); return { n, sz }; };
      const plan = disk ? diskPlan() : [], planSize = plan.reduce((a, x) => a + (x.it.size || 0), 0), missing = disk ? [...colInfo.map.values()].filter((it) => it.missing).length : 0;
      v.innerHTML = `<div class="mk-hero">${ICON.organize}<div><b>Organize the project</b><small>Sorts the ${PPRO ? 'project' : 'Project panel'} and, if you want, copies the files into folders on your disk with the same names. The originals never move.</small></div></div>
        <div class="row"><span class="cap">Sort by</span><div class="seg grow" id="orgBy">${[['cat', 'Kind', 'Videos, Audio, Images, Comps…'], ['type', 'File type', 'One folder per file type: MP4, MOV, MP3, WAV, PNG…']].map(([k, n, t]) => `<button data-ob="${k}" class="${orgState.by === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        <div class="org-l">${groups.length ? groups.map((g) => { const gi = gInfo(g); return `<div class="opt ${orgState.off[g.key] ? '' : 'on'}" data-og="${esc(g.key)}"><span class="box"></span><span class="k">${esc(g.folder)}<small>${plural(g.ids.length, 'item')}${disk && gi.n ? ` · ${plural(gi.n, 'file')}${gi.sz ? ` · ${fmtBytes(gi.sz)}` : ''}` : ''}</small></span></div>`; }).join('') : '<div class="hint"><b>Nothing to sort</b><small>The project is empty</small></div>'}</div>
        <div class="sec-h cap">Unused footage · ${unused}</div>
        <div class="row"><div class="seg grow" id="orgUn">${[['keep', 'Leave it', 'Sorted with the rest'], ['folder', 'Own folder', 'In a folder named Unused'], ...(canDel ? [['delete', 'Remove', 'Taken out of the project (not from the disk) and not copied. Ctrl+Z brings it back']] : [])].map(([k, n, t]) => `<button data-ou="${k}" class="${orgState.unused === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        ${opt('ae', `Sort the ${PPRO ? 'project' : 'Project panel'}`, orgState.ae, 'Makes the folders in the project and puts everything in')}
        ${opt('disk', 'Copy the files to the disk', orgState.disk, 'Into folders with the same names as in the project')}
        ${orgState.disk ? `<div class="sec-h cap">After copying${missing ? ` · ${plural(missing, 'missing file')} skipped` : ''}</div>
        <div class="row"><div class="seg grow" id="colPr">${[['none', 'Leave project', 'The project keeps pointing at the original files'], ['relink', 'Relink', 'The project points at the copies (Ctrl+Z undoes it)'], ['save', 'Relink + save', 'Relinked, and saved into the folder: the open project becomes that copy']].map(([k, n, t]) => `<button data-cp="${k}" class="${orgState.relink === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        <div class="row"><button class="b grow" id="colDest" title="The folder where the collected folder is made">${ICON.folder}<span class="lbl">${orgState.dest ? esc(shortPath(orgState.dest)) : 'Choose the folder…'}</span></button></div>
        ${colLast ? `<div class="bx-hint">${colLast.cancelled ? 'Stopped' : 'Done'}: ${plural(colLast.copied + colLast.skipped, 'file')} in <a href="#" id="colOpen">${esc(shortPath(colLast.root))}</a></div>` : orgState.dest ? `<div class="bx-hint">Into ${esc(shortPath(colRoot()))} · ${plural(plan.length, 'file')}${planSize ? ` · ${fmtBytes(planSize)}` : ''}</div>` : ''}` : ''}
        <div class="row"><button class="b grow" id="orgRe" title="Read the project again">${ICON.reload}<span class="lbl">Refresh</span></button><button class="b main grow" id="orgGo" title="Process · Does what is switched on above">${ICON.organize}<span class="lbl">Process</span></button></div>`;
      const save = () => store.set('organize', orgState);
      $$('[data-ob]', v).forEach((b) => b.addEventListener('click', () => { orgState.by = b.dataset.ob; save(); render(); }));
      $$('[data-ou]', v).forEach((b) => b.addEventListener('click', () => { if (!canDel && b.dataset.ou === 'delete') return; orgState.unused = b.dataset.ou; save(); render(); }));
      $$('[data-og]', v).forEach((el) => el.addEventListener('click', () => { const k = el.dataset.og; if (orgState.off[k]) delete orgState.off[k]; else orgState.off[k] = 1; save(); render(); }));
      $$('[data-cp]', v).forEach((b) => b.addEventListener('click', () => { orgState.relink = b.dataset.cp; save(); $$('[data-cp]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      bindOpts(v, orgState, () => { save(); if (orgState.disk && !colInfo) orgScan = null; render(); });
      $('#orgRe', v).addEventListener('click', () => { orgScan = null; colInfo = null; colLast = null; render(); });
      $('#orgGo', v).addEventListener('click', (e) => orgProcess(e.currentTarget));
      const dest = $('#colDest', v);
      if (dest) dest.addEventListener('click', () => {
        if (!(NODE && window.cep && window.cep.fs && window.cep.fs.showOpenDialog)) return status('Choosing a folder works inside After Effects', 'err');
        const r = (window.cep.fs.showOpenDialogEx || window.cep.fs.showOpenDialog)(false, true, 'Where should the copies go?', orgState.dest || '', null);
        let f = ((r && r.data) || [])[0]; if (!f) return;
        if (/^file:/i.test(f)) f = decodeURIComponent(f.replace(/^file:\/\/(localhost)?/i, ''));
        if (!IS_MAC) f = f.replace(/^\/([A-Za-z]:)/, '$1');
        orgState.dest = f; save(); render();
      });
      const op = $('#colOpen', v);
      if (op) op.addEventListener('click', (e) => { e.preventDefault(); try { nreq('child_process').spawn(IS_MAC ? 'open' : 'explorer', [colLast.root], { detached: true }).unref(); } catch { status('Could not open the folder', 'err'); } });
    },
  };

  // ═════════════ PRESETS: After Effects animation presets (.ffx) from a folder of your choice, with previews.
  // A preview is a picture, a GIF or a video that sits next to the preset with the same name (name.ffx + name.gif),
  // or frames that After Effects itself makes ("Make previews"). A click applies the preset to the selected layers.
  const ffxState = { dir: '', fav: [], cat: '', bad: [], frame: true, made: {}, ...store.get('ffxState', {}) };
  const ffxStale = (it) => !!(it.prev && it.prev.kind === 'frames' && ffxState.frame !== false && ffxState.made[it.key] !== 'frame'); // made on text, before the frame existed
  let ffxList = null, ffxJob = null, ffxQuery = '', ffxLimit = 60, ffxTimers = [];
  const ffxSave = () => store.set('ffxState', ffxState);
  const ffxHash = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(16); };
  const ffxUrl = (f) => encodeURI(`file:///${String(f).replace(/\\/g, '/').replace(/^\/+/, '')}`).replace(/#/g, '%23') + ffxStamp(f);
  const ffxStamp = (f) => { try { return `?v=${Math.round(nreq('fs').statSync(f).mtimeMs)}`; } catch { return ''; } };
  const ffxRoot = () => { const path = nreq('path'); return SFILE ? path.join(path.dirname(SFILE), 'ffx-previews') : ''; };
  const ffxCache = (key) => { if (!SFILE) return ''; const path = nreq('path'); return path.join(path.dirname(SFILE), 'ffx-previews', key); };
  function ffxScan() {
    const fs = nreq('fs'), path = nreq('path'), out = [], root = ffxState.dir, exts = ['gif', 'webp', 'mp4', 'webm', 'png', 'jpg', 'jpeg'];
    const walk = (dir, depth) => {
      let names; try { names = fs.readdirSync(dir); } catch { return; }
      const low = new Map(names.map((n) => [n.toLowerCase(), n]));
      names.forEach((n) => {
        if (out.length >= 3000 || n[0] === '.') return;
        const f = path.join(dir, n); let st; try { st = fs.statSync(f); } catch { return; }
        if (st.isDirectory()) { if (depth < 4) walk(f, depth + 1); return; }
        if (!/\.ffx$/i.test(n)) return;
        const base = n.slice(0, -4), rel = path.relative(root, dir).replace(/\\/g, '/'), key = ffxHash(`${f}|${st.size}|${st.mtimeMs}`);
        let prev = null;
        for (const e of exts) { const real = low.get(`${base.toLowerCase()}.${e}`); if (real) { prev = { kind: e === 'mp4' || e === 'webm' ? 'video' : e === 'gif' || e === 'webp' ? 'anim' : 'image', file: path.join(dir, real) }; break; } }
        if (!prev) {
          const cd = ffxCache(key);
          try { const fr = fs.readdirSync(cd).filter((x) => /^f\d+\.png$/.test(x)).sort((a, b) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10)); if (fr.length) prev = { kind: 'frames', files: fr.map((x) => path.join(cd, x)) }; } catch { /* no frames yet */ }
        }
        out.push({ path: f, name: base, rel, cat: rel.split('/')[0] || '', key, prev });
      });
    };
    walk(root, 0);
    return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }
  // a small menu on right click (the same look as the curve menu)
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function showMenu(e, items) {
    closeMenu(); const m = document.createElement('div'); m.className = 'ctx'; m.id = 'ctx2';
    m.innerHTML = items.map((x, i) => `<button data-i="${i}" class="${x.cls || ''}">${x.icon || ''}<span>${esc(x.label)}</span></button>`).join('');
    document.body.appendChild(m); menuEl = m;
    const w = m.offsetWidth || 170, h = m.offsetHeight || 100;
    m.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX))}px`; m.style.top = `${Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY))}px`;
    m.addEventListener('contextmenu', (ev) => ev.preventDefault());
    $$('button', m).forEach((b) => b.addEventListener('click', () => { const x = items[Number(b.dataset.i)]; closeMenu(); if (x && x.fn) x.fn(); }));
  }
  document.addEventListener('mousedown', (e) => { if (menuEl && menuEl.contains(e.target)) return; closeMenu(); }, true);
  window.addEventListener('blur', closeMenu); window.addEventListener('resize', closeMenu); document.addEventListener('wheel', () => closeMenu(), true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  async function ffxApply(it) {
    status(`Applying “${it.name}”…`);
    const r = await host('nt_ffxApply', { path: it.path });
    if (!r.ok) return status(r.error === 'NO_LAYER' ? 'Select a layer first' : r.error === 'NOT_FOUND' ? 'That preset file is gone: refresh the folder' : (ERR[r.error] || r.error), 'err');
    status(`“${it.name}” → ${plural(r.layers, 'layer')}${r.failed ? ` · ${r.failed} failed` : ''}`, r.failed ? 'err' : 'done');
  }
  const ffxBar = () => { const b = document.getElementById('pvBar'), m = document.getElementById('pvMsg'); if (b && ffxJob) b.style.width = `${(ffxJob.i / ffxJob.n) * 100}%`; if (m && ffxJob) m.textContent = ffxJob.msg; };
  // Previews are made on the frame that is on the screen right now (the active composition at its current time): that composition
  // is put into a temporary one, frozen on that frame, the preset is put on it and 8 frames are saved. A text layer is the fallback.
  // all: also remake the previews that were made earlier (never the pictures / GIFs / videos you put next to the presets)
  async function ffxMakePreviews(only, all) {
    if (ffxJob || !ffxList) return;
    const fs = nreq('fs'), path = nreq('path');
    if (!SFILE) return status('Previews need the settings folder', 'err');
    const todo = only ? [only] : ffxList.filter((it) => (all ? !it.prev || it.prev.kind === 'frames' : (!it.prev && !ffxState.bad.includes(it.key)) || ffxStale(it)));
    if (!todo.length) return status('Every preset already has a preview. Right-click the button: “Remake all previews”', 'done');
    const scrollWas = $('#view').scrollTop; // the progress screen is short, so the list position is kept here
    ffxJob = { cancel: false, i: 0, n: todo.length, msg: 'Starting…' }; render();
    let made = 0, fail = 0, stop = '', fr = null, note = '', why1 = ''; const by = { frame: 0, text: 0, shape: 0 };
    if (ffxState.frame !== false) {
      ffxJob.msg = 'Looking at the composition on the screen…'; ffxBar();
      const r = await host('nt_ffxSource');
      if (r && r.ok) fr = { id: r.id, w: r.w, h: r.h, t: r.t, file: path.join(ffxRoot(), `uitoolkit_frame_${Date.now()}.png`) };
      else if (r && /EvalScript/i.test(String(r.error))) { ffxJob = null; hostOutdated(); render(); $('#view').scrollTop = scrollWas; return; }
      else note = r && r.error === 'NO_COMP' ? ' · no composition is active, so text was used' : ` · the composition could not be read (${r && r.error ? r.error : 'no answer'}), so text was used`;
    }
    try { fs.mkdirSync(ffxRoot(), { recursive: true }); } catch { /* checked per preset */ }
    const W = 240, H = fr ? Math.max(76, Math.min(316, Math.round((W * fr.h) / fr.w))) : 136;
    for (const it of todo) {
      if (ffxJob.cancel) break;
      ffxJob.i++; ffxJob.msg = `${ffxJob.i} of ${ffxJob.n} · ${it.name}`; ffxBar();
      const dir = ffxCache(it.key); try { fs.readdirSync(dir).filter((x) => /^f\d+\.png$/.test(x)).forEach((x) => fs.unlinkSync(path.join(dir, x))); it.prev = null; } catch { /* nothing to remove */ } try { fs.mkdirSync(dir, { recursive: true }); } catch { stop = 'Could not make the previews folder'; break; }
      const r = await host('nt_ffxPreview', { path: it.path, dir: dir.replace(/\\/g, '/'), w: W, h: H, dur: 3, count: 3, compId: fr ? fr.id : '', t: fr ? fr.t : 0, frameFile: fr ? fr.file.replace(/\\/g, '/') : '' });
      if (r && r.ok && r.frames > 0) {
        it.prev = { kind: 'frames', files: Array.from({ length: r.frames }, (_, i) => path.join(dir, `f${i}.png`)) }; made++;
        const k = r.via === 'live' ? 'frame' : (r.via || 'text'); by[k] = (by[k] || 0) + 1; if (r.why && !why1) why1 = r.why;
        ffxState.step = ffxState.step || {}; ffxState.step[it.key] = r.step || 0; ffxState.made[it.key] = fr ? 'frame' : 'text'; // (a preset that refused the frame is not tried again by the normal button) ffxState.bad = ffxState.bad.filter((x) => x !== it.key);
      } else if (r && r.error === 'NO_SAVEFRAME') { stop = 'Previews need After Effects 2022 or newer'; break; }
      else { fail++; if (!ffxState.bad.includes(it.key)) ffxState.bad.push(it.key); }
    }
    if (fr) { try { fs.unlinkSync(fr.file); } catch { /* it was never made, or is gone */ } }
    const cancelled = ffxJob.cancel; ffxJob = null; ffxState.note = why1; ffxSave();
    const onText = by.text + by.shape;
    status(stop || `${cancelled ? 'Stopped' : 'Previews done'} · ${plural(made, 'preview')} made${by.frame ? ` · ${by.frame} on the current frame` : ''}${onText ? ` · ${onText} on text${fr ? ' because the frame did not work (the reason is under the search)' : ''}` : ''}${fail ? ` · ${fail} could not be made` : ''}${note}`, stop || fail || cancelled || (fr && onText) ? 'err' : 'done');
    render();
    if (shown('presets')) $('#view').scrollTop = scrollWas;
  }
  // removes only the previews made here, never the pictures / GIFs / videos next to the presets
  function ffxReset(only) {
    if (ffxJob || !ffxList) return;
    const fs = nreq('fs'), path = nreq('path'); let n = 0;
    (only ? [only] : ffxList).forEach((it) => {
      if (!it.prev || it.prev.kind !== 'frames') return;
      const dir = ffxCache(it.key);
      try { fs.readdirSync(dir).filter((x) => /^f\d+\.png$/.test(x)).forEach((x) => fs.unlinkSync(path.join(dir, x))); it.prev = null; delete ffxState.made[it.key]; n++; } catch { /* stays */ }
    });
    ffxSave(); render(); status(`${plural(n, 'preview')} removed`, 'done');
  }
  let ffxArmed = 0;
  // the picture of one tile: still, GIF/WebP (moves on hover), video (plays on hover), or frames made by After Effects (flipbook on hover)
  function ffxFill(tile, it) {
    const box = $('.pst-pv', tile), pv = it.prev;
    if (!pv) { const hue = parseInt(ffxHash(it.name).slice(0, 3), 16) % 360; box.style.background = `linear-gradient(135deg, hsl(${hue} 55% 20%), hsl(${(hue + 50) % 360} 55% 9%))`; box.innerHTML = `<span class="pst-ph">${ICON.presets}</span>`; return; }
    if (pv.kind === 'image') { box.innerHTML = `<img loading="lazy" src="${ffxUrl(pv.file)}" alt="">`; return; }
    if (pv.kind === 'video') {
      const v = document.createElement('video'); v.muted = true; v.loop = true; v.preload = 'metadata'; v.src = `${ffxUrl(pv.file)}#t=0.1`; box.appendChild(v);
      tile.addEventListener('mouseenter', () => { try { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); } catch { /* ignore */ } });
      tile.addEventListener('mouseleave', () => { try { v.pause(); v.currentTime = 0.1; } catch { /* ignore */ } });
      return;
    }
    if (pv.kind === 'anim') { // frozen on its first frame until you point at it
      const img = new Image(), cv = document.createElement('canvas'); img.className = 'pst-live'; img.alt = ''; box.appendChild(cv); box.appendChild(img);
      img.onload = () => { try { cv.width = img.naturalWidth; cv.height = img.naturalHeight; cv.getContext('2d').drawImage(img, 0, 0); img.style.display = 'none'; } catch { /* keep the moving picture */ } };
      img.src = ffxUrl(pv.file);
      tile.addEventListener('mouseenter', () => { img.style.display = ''; cv.style.display = 'none'; });
      tile.addEventListener('mouseleave', () => { img.style.display = 'none'; cv.style.display = ''; });
      return;
    }
    if (pv.kind === 'frames') {
      const img = document.createElement('img'); img.alt = ''; img.src = ffxUrl(pv.files[Math.min(2, pv.files.length - 1)]); box.appendChild(img); let tm = 0, k = 0;
      tile.addEventListener('mouseenter', () => { pv.files.forEach((f) => { new Image().src = ffxUrl(f); }); tm = setInterval(() => { k = (k + 1) % pv.files.length; img.src = ffxUrl(pv.files[k]); }, (ffxState.step && ffxState.step[it.key]) || 130); });
      tile.addEventListener('mouseleave', () => { clearInterval(tm); k = 0; img.src = ffxUrl(pv.files[Math.min(2, pv.files.length - 1)]); });
    }
  }
  // what a preset shows: the previews with the names (default) or the names only
  const FFX_VIEWS = ['', 'name'];
  if (ffxState.view === 'pv') ffxState.view = ''; // the "previews only" view of version 4.2.7 is gone
  const ffxViewTip = () => (ffxState.view === 'name' ? 'Showing names only. Click: previews and names' : 'Showing previews and names. Click: names only');
  const ffxViewIcon = () => (ffxState.view === 'name' ? ICON.menu : ICON.eye);
  function ffxGrid(v) {
    const grid = $('.pst-grid', v), q = ffxQuery.trim().toLowerCase(), favs = new Set(ffxState.fav);
    let list = ffxList.filter((it) => (!ffxState.cat || (ffxState.cat === '★' ? favs.has(it.path) : it.cat === ffxState.cat)) && (!q || `${it.rel}/${it.name}`.toLowerCase().includes(q)));
    list = list.slice().sort((a, b) => (favs.has(b.path) ? 1 : 0) - (favs.has(a.path) ? 1 : 0));
    const shown2 = list.slice(0, ffxLimit);
    grid.dataset.view = ffxState.view || '';
    grid.innerHTML = shown2.length ? shown2.map((it, i) => `<div class="pst${favs.has(it.path) ? ' is-fav' : ''}" data-i="${i}" title="${esc(it.name)} · Click: apply to the selected layers. Right-click: more"><div class="pst-pv"></div><i class="pst-fv">${ICON.star}</i><span class="pst-n">${esc(it.name)}</span></div>`).join('') : `<div class="hint" style="grid-column:1/-1;padding:14px 4px"><b>No presets</b><small>${ffxList.length ? 'Nothing matches the search' : 'No .ffx files were found in this folder'}</small></div>`;
    const more = $('#pstMore', v); if (more) { more.hidden = list.length <= ffxLimit; more.textContent = `Show more (${list.length - ffxLimit})`; }
    $$('.pst', grid).forEach((t) => {
      const it = shown2[Number(t.dataset.i)]; if (ffxState.view !== 'name') ffxFill(t, it);
      t.addEventListener('click', () => ffxApply(it));
      t.addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        showMenu(e, [
          { icon: ICON.star, label: favs.has(it.path) ? 'Remove from favorites' : 'Add to favorites', cls: favs.has(it.path) ? 'on' : '', fn: () => { ffxState.fav = favs.has(it.path) ? ffxState.fav.filter((x) => x !== it.path) : [...ffxState.fav, it.path]; ffxSave(); render(); } },
          { icon: ICON.image, label: it.prev && it.prev.kind === 'frames' ? 'Make the preview again' : 'Make a preview', fn: () => { if (it.prev && it.prev.kind === 'frames') it.prev = null; ffxMakePreviews(it); } },
          ...(it.prev && it.prev.kind === 'frames' ? [{ icon: ICON.trash, label: 'Remove the preview', fn: () => ffxReset(it) }] : []),
          { icon: ICON.folder, label: 'Show in the folder', fn: () => { try { nreq('child_process').spawn(IS_MAC ? 'open' : 'explorer', IS_MAC ? ['-R', it.path] : [`/select,${it.path}`], { detached: true }).unref(); } catch { status('Could not open the folder', 'err'); } } },
        ]);
      });
    });
  }
  const FfxView = {
    render(v) {
      if (!NODE) { v.innerHTML = '<div class="hint" style="padding:18px 0"><b>Presets work inside After Effects</b><small>Open the panel there to pick the folder.</small></div>'; return; }
      if (ffxJob) {
        v.innerHTML = `<div class="mk-hero">${ICON.presets}<div><b>Making previews…</b><small>After Effects makes a temporary composition for each preset and removes it. This can take a little while.</small></div></div>
          <div class="mk-run"><div class="mk-track"><i id="pvBar" style="width:${(ffxJob.i / ffxJob.n) * 100}%"></i></div><span id="pvMsg">${esc(ffxJob.msg)}</span><button class="b" id="pvStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`;
        $('#pvStop', v).addEventListener('click', () => { if (ffxJob) ffxJob.cancel = true; });
        return;
      }
      const choose = () => {
        if (!(window.cep && window.cep.fs && window.cep.fs.showOpenDialog)) return status('Choosing a folder works inside After Effects', 'err');
        const r = (window.cep.fs.showOpenDialogEx || window.cep.fs.showOpenDialog)(false, true, 'The folder with your animation presets (.ffx)', ffxState.dir || '', null);
        let f = ((r && r.data) || [])[0]; if (!f) return;
        if (/^file:/i.test(f)) f = decodeURIComponent(f.replace(/^file:\/\/(localhost)?/i, ''));
        if (!IS_MAC) f = f.replace(/^\/([A-Za-z]:)/, '$1');
        ffxState.dir = f; ffxState.cat = ''; ffxList = null; ffxLimit = 60; ffxSave(); render();
      };
      if (!ffxState.dir) {
        v.innerHTML = `<div class="mk-hero">${ICON.presets}<div><b>Animation presets</b><small>Pick the folder with your .ffx presets. They appear here with previews, and a click puts one on the selected layers.</small></div></div>
          <div class="row"><button class="b main grow" id="pstDir">${ICON.folder}<span class="lbl">Choose the folder…</span></button></div>
          <div class="ph" style="color:var(--dim);font-size:10px">Previews: put a picture, a GIF or a video with the same name next to a preset (Glow.ffx + Glow.gif), or let After Effects make them.</div>`;
        $('#pstDir', v).addEventListener('click', choose); return;
      }
      if (!ffxList) { v.innerHTML = '<div class="hint" style="padding:18px 0"><b>Reading the folder…</b></div>'; setTimeout(() => { try { ffxList = ffxScan(); } catch { ffxList = []; } if (shown('presets') && !ffxJob) render(); }, 40); return; }
      const cats = [...new Set(ffxList.map((it) => it.cat).filter(Boolean))].sort((a, b) => a.localeCompare(b)), noPrev = ffxList.filter((it) => (!it.prev && !ffxState.bad.includes(it.key)) || ffxStale(it)).length;
      v.innerHTML = `<div class="row"><button class="b grow" id="pstDir" title="The folder with the presets">${ICON.folder}<span class="lbl">${esc(shortPath(ffxState.dir))}</span></button><button class="b" id="pstRe" title="Read the folder again">${ICON.reload}</button><button class="b" id="pstView" title="${esc(ffxViewTip())}">${ffxViewIcon()}</button><button class="b" id="pstMk" title="Make previews (${noPrev} to do) on the frame that is on the screen in the active composition. Right-click: more">${ICON.image}</button><button class="b" id="pstClr" title="Remove all made previews">${ICON.trash}</button></div>
        <div class="row"><input class="in grow" id="pstQ" placeholder="Search ${plural(ffxList.length, 'preset')}…" spellcheck="false" value="${esc(ffxQuery)}"></div>
        ${cats.length || ffxState.fav.length ? `<div class="pst-cats">${[['', 'All'], ...(ffxState.fav.length ? [['★', '★']] : []), ...cats.map((c) => [c, c])].map(([k, n]) => `<button data-pc="${esc(k)}" class="${ffxState.cat === k ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>` : ''}
        ${ffxState.note ? `<div class="ffx-note"><b>What After Effects answered</b><span>${esc(ffxState.note)}</span><button id="ffxNoteX" title="Hide">${ICON.x}</button></div>` : ''}
        <div class="pst-grid"></div>
        <button class="b" id="pstMore" hidden></button>`;
      $('#pstDir', v).addEventListener('click', choose);
      $('#pstRe', v).addEventListener('click', () => { ffxList = null; render(); });
      $('#pstView', v).addEventListener('click', () => {
        ffxState.view = FFX_VIEWS[(FFX_VIEWS.indexOf(ffxState.view || '') + 1) % FFX_VIEWS.length]; ffxSave();
        const b = $('#pstView', v); b.innerHTML = ffxViewIcon(); b.title = ffxViewTip(); status(ffxViewTip().split('. ')[0]);
        ffxGrid(v);
      });
      const nx = $('#ffxNoteX', v); if (nx) nx.addEventListener('click', () => { ffxState.note = ''; ffxSave(); render(); });
      $('#pstClr', v).addEventListener('click', () => {
        if (Date.now() - ffxArmed < 4000) { ffxArmed = 0; ffxReset(); } else { ffxArmed = Date.now(); status('Click the trash again to remove all made previews'); }
      });
      $('#pstMk', v).addEventListener('click', () => ffxMakePreviews());
      $('#pstMk', v).addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        showMenu(e, [
          { icon: ICON.image, label: 'Make the missing previews', fn: () => ffxMakePreviews() },
          { icon: ICON.reload, label: 'Remake all previews', fn: () => ffxMakePreviews(null, true) },
          { icon: ICON.eye, label: ffxState.frame !== false ? 'Use text instead of the frame' : 'Use the frame on the screen', cls: ffxState.frame !== false ? 'on' : '', fn: () => { ffxState.frame = ffxState.frame === false; ffxSave(); status(ffxState.frame ? 'Previews will use the frame that is on the screen' : 'Previews will use a text layer'); } },
        ]);
      });
      const qEl = $('#pstQ', v); qEl.addEventListener('keydown', (e) => e.stopPropagation()); qEl.addEventListener('input', () => { ffxQuery = qEl.value; ffxLimit = 60; ffxGrid(v); });
      $$('[data-pc]', v).forEach((b) => b.addEventListener('click', () => { ffxState.cat = b.dataset.pc; ffxLimit = 60; ffxSave(); $$('[data-pc]', v).forEach((x) => x.classList.toggle('on', x === b)); ffxGrid(v); }));
      $('#pstMore', v).addEventListener('click', () => { ffxLimit += 60; ffxGrid(v); });
      const pg = $('.pst-grid', v), pCols = () => store.get('pstCols', 0);
      const pApply = () => { if (pCols()) pg.style.gridTemplateColumns = `repeat(${pCols()}, minmax(0, 1fr))`; };
      pApply();
      pg.addEventListener('wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        const now = pCols() || getComputedStyle(pg).gridTemplateColumns.split(' ').length || 2;
        store.set('pstCols', Math.max(1, Math.min(8, now + (e.deltaY < 0 ? -1 : 1)))); pApply();
      }, { passive: false });
      ffxGrid(v);
    },
  };

  // ═════════════ TOOLS PAGE: four pages (Edit, AI, Presets, Utilities). Edit, AI and Utilities are grids of logos:
  // a simple action runs on click (Text, Null, Precomp…), a tool with settings (Curves, Mask…) opens as a full page
  // that slides in, with ← to come back. The pencil at the bottom right edits the page: × on each logo to take it
  // away, and every other action of the toolkit, hidden by default, to add.
  const PAGE_KEYS = ['edit', 'magic', 'utils'];
  let pgEdit = false;
  const MINE_SHORT = { 'New adjustment layer': 'Adjust', 'Decompose precomp': 'Decomp', 'Precompose': 'Precomp', 'Sequence selected clips': 'Sequence', 'Auto captions (speech to text)': 'Captions', 'Find beats in selected layer': 'Find beats', 'Duplicate precomp (independent)': 'Duplicate', 'Paste style, animation fitted to clip': 'Paste fitted', 'Rename selected layers': 'Rename', 'Rename all layers': 'Rename all', 'Paste image from the clipboard': 'Paste image', 'Import from a link': 'From link', 'Invert sequence order': 'Invert', 'Select all text layers': 'Select text', 'Invert layer order (staircase)': 'Staircase', 'Snap layers to beats': 'Snap', 'Sequence layers on beats': 'On beats', 'Cut selected clips on the beats': 'Cut on beats', 'Save a preset from the selected layer': 'Save preset', 'Show the quick guide': 'Quick guide', 'New solid (pick a color)': 'Solid', 'Invert the graph (going down / up)': 'Flip graph', 'Copy style': 'Copy fx', 'Paste style': 'Paste fx', 'Cut out the person (character mask)': 'Mask now', 'Isolate the voice of a clip': 'Voice now', 'Render the comp to MP4': 'Render now', 'Read keys': 'Read keys', 'Make a clip smooth (fluid motion)': 'Fluid now', 'Fit to comp': 'Fit', 'Fill the comp': 'Fill', 'Stabilize': 'Stabilize', 'Remove the silences': 'Silences' };
  const mineName = (n) => MINE_SHORT[n] || n.replace(/^New (.+) layer$/, (m, a) => a[0].toUpperCase() + a.slice(1)).replace(/^Split text into (.+)$/, (m, a) => a[0].toUpperCase() + a.slice(1)).replace(/^(Bounce|Text animation): /, '').replace(/^Anchor /, '⚓ ');
  const toolName = (k) => (TABS_ALL.find((t) => t[0] === k) || [k, TAB_SHORT[k]])[1];
  const toolTip = (k) => (TABS_ALL.find((t) => t[0] === k) || ['', '', ''])[2];
  const GROUP_ORDER = ['Tools', 'Create', 'Layers', 'Style', 'Text', 'Anchor', 'Curve', 'Beat', 'Bounce', 'Captions', 'Mask', 'Voice', 'Fluid', 'Silence', 'Render', 'Help'];
  // every item that can sit on a page: the tools (open a page) and the direct actions (run on click)
  function itemsAll() {
    const out = {};
    TOOL_KEYS.filter((k) => k !== 'keys').forEach((k) => { out['tool:' + k] = { id: 'tool:' + k, n: toolName(k), s: TAB_SHORT[k] || toolName(k), g: 'Tools', i: ICON[k], tool: k, t: toolTip(k) }; });
    commands().forEach((c) => {
      if (c.g === 'Go to' || c.id === 'create:link' || c.g === 'Preset' || (c.g === 'Curve' && c.id !== 'curve:read' && c.id !== 'curve:invert')) return;
      out[c.id] = { id: c.id, n: c.n, s: mineName(c.n), g: c.g, i: c.i || ICON.star, run: c.run };
    });
    return out;
  }
  const curPage = () => (PAGE_KEYS.includes(current) ? current : null);
  // ── 3.5 classic Edit page
  let editUI = store.get('editUI', 'classic');
  const CL_ALL = TOOL_KEYS.includes('create') ? ['create', 'layers', 'dead', 'style', 'tiles'] : ['create', 'layers', 'style', 'tiles'];
  const CL_NAMES = { create: 'New layers', layers: 'Layers', dead: 'Bad frames', style: 'Copy style', tiles: 'More' };
  // the buttons of each section, in order: any feature can take a place (hold a button to change them)
  const CL_SLOTS_DEF = {
    create: ['create:text', 'create:adjustment', 'solid', 'create:null', 'create:shape', 'create:camera', 'create:light', 'paste:image', 'tool:link'],
    layers: ['precomp', 'precomp:each', 'decomp', 'dupcomp', 'rename:selected', 'sequence', 'fit', 'invert'],
    style: ['copy', 'paste', 'paste:fit'],
  };
  const CL_SLOTTED = ['create', 'layers', 'style'];
  function clSlots(k) { const s0 = store.get('classicSlots', {}) || {}, all = itemsAll(); return (Array.isArray(s0[k]) ? s0[k] : CL_SLOTS_DEF[k] || []).filter((id, i, a) => all[id] && a.indexOf(id) === i); }
  function clSlotsSet(k, list) { const s0 = store.get('classicSlots', {}) || {}; s0[k] = list; store.set('classicSlots', s0); }
  function clCfg() {
    const c0 = store.get('classic', null) || {}, order = (c0.order || []).filter((k) => CL_ALL.includes(k));
    CL_ALL.forEach((k) => { if (!order.includes(k)) order.push(k); });
    return { order, hide: (c0.hide || []).filter((k) => CL_ALL.includes(k)) };
  }
  const clOn = () => editUI === 'classic' && WIN === 'main';
  const clShown = () => clOn() && current === 'edit' && !pg.open.edit;
  let clEdit = false;

  // the lock: open = a floating panel follows its content; closed = nothing moves by itself
  let sizeLock = store.get('sizeLock', false);
  function fitWindow() {
    if (sizeLock || !CEP || !window.__adobe_cep__.resizeContent) return;
    requestAnimationFrame(() => {
      const page = $('#view .pgx') || $('#view .tv'); if (!page) return;
      const bar = ($('.bar') || {}).offsetHeight || 40, st = ($('#status') || {}).offsetHeight || 24;
      const h = Math.round(Math.max(220, Math.min(1500, page.scrollHeight + bar + st + 18)));
      try { window.__adobe_cep__.resizeContent(Math.round(innerWidth), h); } catch { /* not allowed here */ }
    });
  }
  function setLock(on) {
    sizeLock = on; store.set('sizeLock', on); drawLock();
    status(on ? 'Panel locked · Nothing moves by itself' : 'Panel unlocked · A floating panel follows what you open');
    if (!on) fitWindow();
  }
  function drawLock() { const b = $('#stLock'); if (!b) return; b.innerHTML = sizeLock ? ICON.lock : ICON.unlock; b.classList.toggle('on', sizeLock); b.title = sizeLock ? 'Locked · Click so a floating panel follows what you open' : 'Unlocked · A floating panel follows what you open. Click to keep it as it is'; }

  // ── Lite mode: one button that turns off every animation and the heavy effects, for when the panel lags
  const calmOn = () => !!store.get('cvCalm', false);
  const CALM_ICON = I('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>');
  function applyCalm() {
    const on = calmOn(), b = document.getElementById('btnCalm');
    document.body.classList.toggle('calm', on); REDUCED = on || SYS_REDUCED;
    if (!on && !edRaf && cvState.ball !== false && document.getElementById('ceDot')) { const dt = document.getElementById('ceDot'); dt.style.display = ''; edT0 = performance.now(); edRaf = requestAnimationFrame(animateDot); }
    if (b) { b.classList.toggle('on', on); b.title = on ? 'Lite mode is ON · Animations, blur effects and the background video are off. Click to turn them back on' : 'Lite mode · Turns off animations, blur effects and the background video if the panel lags'; }
    document.querySelectorAll('#ceBg video').forEach((vd) => { try { if (on) vd.pause(); else { const pr = vd.play(); if (pr && pr.catch) pr.catch(() => {}); } } catch { /* ignore */ } });
  }
  function initCalm() {
    const b = document.getElementById('btnCalm'); if (!b) return;
    b.innerHTML = CALM_ICON; b.addEventListener('click', () => { store.set('cvCalm', !calmOn()); applyCalm(); status(calmOn() ? 'Lite mode on · no animations' : 'Lite mode off', 'done'); });
    applyCalm(); if (calmOn()) setTimeout(() => status('Lite mode is on: animations are off · click the bolt to turn them back on'), 900);
  }
  // ── motion. Every animation also gets finished by a timer: a panel that doesn't draw while hidden must never
  // keep something invisible (the empty tool of 3.0).
  function fx(el, frames, o) { // a delayed start keeps the first frame meanwhile (no flash of the end state)
    if (REDUCED || !el || !el.animate) return null;
    try { const a = el.animate(frames, o.delay ? { fill: 'backwards', ...o } : o); setTimeout(() => { try { a.finish(); } catch { /* gone */ } }, (o.duration || 300) + (o.delay || 0) + 250); return a; } catch { return null; }
  }
  const EASE_OUT = 'cubic-bezier(.16,1,.3,1)';
  // a click anywhere: the button answers (a small press), and in a row of choices the highlight slides to the new one
  const keyOf = (el) => { const d = []; for (const at of el.attributes) if (/^data-|^id$/.test(at.name)) d.push(`[${at.name}="${CSS.escape(at.value)}"]`); return d.length ? el.tagName.toLowerCase() + d.join('') : null; };
  let tapRec = null;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest && e.target.closest('#view button, #view .opt, #view .seg > *, #view .chip');
    if (!el || el.closest('.tt')) { tapRec = null; return; }
    const seg = el.parentElement && el.parentElement.classList.contains('seg') ? el.parentElement : null, was = seg && $('.on', seg);
    tapRec = { el, key: keyOf(el), segKey: seg ? seg.className.replace(/\s+/g, '.') : null, segIdx: seg ? [...seg.parentElement.children].indexOf(seg) : -1, from: was && was !== el ? was.getBoundingClientRect() : null, t: Date.now() };
  }, true);
  document.addEventListener('click', () => {
    const r = tapRec; tapRec = null; if (!r || Date.now() - r.t > 1500) return;
    requestAnimationFrame(() => {
      let el = r.el.isConnected ? r.el : (r.key && $(`#view ${r.key}`));
      if (!el) return;
      fx(el, [{ transform: 'scale(.93)' }, { transform: 'scale(1.03)', offset: 0.55 }, { transform: 'none' }], { duration: 280, easing: 'ease-out' });
      if (r.from && el.classList.contains('on') && el.parentElement && el.parentElement.classList.contains('seg')) slidePill(el, r.from);
    });
  }, true);
  function slidePill(el, from) {
    if (REDUCED) return;
    const to = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const g = document.createElement('div'); g.className = 'pill-ghost';
    Object.assign(g.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px`, background: cs.backgroundColor, borderRadius: cs.borderRadius });
    document.body.appendChild(g); el.classList.add('pill-wait');
    const a = fx(g, [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`, width: `${from.width}px`, height: `${from.height}px` }, { transform: 'none', width: `${to.width}px`, height: `${to.height}px` }], { duration: 260, easing: EASE_OUT });
    const end = () => { g.remove(); el.classList.remove('pill-wait'); };
    if (a) a.onfinish = end; setTimeout(end, 520);
  }

  // ── a tool, full page
  function renderCard(k, body, optsEl) {
    if (k === 'create') { body.innerHTML = createHTML(); bindCreate(body); } else VIEWS[k].render(body);
    if (!VIEWS[k].options) { optsEl.remove(); return; }
    const f = full; full = false; inlineHost = optsEl;
    try { VIEWS[k].options(optsEl); } catch { /* no settings */ } finally { inlineHost = null; full = f; }
    if (!optsEl.innerHTML.trim()) optsEl.remove(); else optsEl.insertAdjacentHTML('afterbegin', '<div class="fc-oh cap">Settings</div>');
  }
  function renderTool(v, page, k) {
    v.innerHTML = `<div class="tv" data-k="${k}">
      <div class="tv-h"><button class="ib tv-back" id="tvBack" title="Back to the page (Esc)">${ICON.chevL}</button><span class="tv-ic">${ICON[k]}</span><b title="${esc(toolTip(k))}">${esc(toolName(k))}</b></div>
      <div class="tv-in"><div class="fc-body" data-tab="${k}"></div><div class="fc-opts"></div></div></div>`;
    try { renderCard(k, $('.fc-body', v), $('.fc-opts', v)); } catch (e) { $('.fc-body', v).textContent = String(e.message || e); }
    $('#tvBack', v).addEventListener('click', () => closeTool());
    if (k === 'curves') requestAnimationFrame(() => { try { drawEditor(); fitReadBtn(); } catch { /* closed meanwhile */ } });
    if (k === 'beat' && beat) requestAnimationFrame(() => { try { drawBeat(); } catch { /* closed meanwhile */ } });
  }
  let pgAnim = null; // the animation for the next drawing of the page: 'in' (a tool slides in), 'out' (back to the logos)
  function openTool(page, k) {
    if (!VIEWS[k]) return;
    pgEdit = false; pg.open[page] = k; pgAnim = 'in';
    if (current !== page) { navHist.push(current); current = page; store.set(TAB_KEY, page); closePop(); renderTabs(); }
    render(); fitWindow();
  }
  function closeTool() {
    const page = curPage(); if (!page || !pg.open[page]) return;
    const k = pg.open[page]; pg.open[page] = null; if (k === 'beat') stop();
    pgAnim = 'out:' + k; render(); fitWindow();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && curPage() && pg.open[curPage()] && !document.querySelector('.pop:not([hidden]), #pal:not([hidden])') && !/INPUT|TEXTAREA/.test((document.activeElement || {}).tagName)) closeTool(); });

  // ── the page of logos
  const tileHTML = (it) => `<button class="tt ${it.tool ? 'tool' : ''}" data-it="${esc(it.id)}" title="${esc(it.n)}${it.t ? ` · ${esc(it.t)}` : ''}"><span class="tt-ic">${it.i}</span><span class="tt-n">${esc(it.s)}</span>${it.tool ? `<i class="tt-go">${ICON.chevR}</i>` : ''}<i class="tt-x" title="Take it off this page">${ICON.x}</i></button>`;
  function catalogHTML(page, all) {
    const on = new Set(pgItems(page)), groups = {};
    Object.values(all).filter((it) => !on.has(it.id)).forEach((it) => { (groups[it.g] = groups[it.g] || []).push(it); });
    const gs = Object.keys(groups).sort((a, b) => ((GROUP_ORDER.indexOf(a) + 99) % 99) - ((GROUP_ORDER.indexOf(b) + 99) % 99));
    return gs.length ? gs.map((g) => `<div class="cat-g"><div class="cap">${esc(g)}</div><div class="cat-l">${groups[g].map((it) => `<button class="cat-i" data-add="${esc(it.id)}" title="${esc(it.n)}"><span class="cat-ic">${it.i}</span><span class="cat-n">${esc(it.n)}</span><i>${ICON.plus}</i></button>`).join('')}</div></div>`).join('') : '<div class="ph" style="color:var(--dim)">Everything is already on this page</div>';
  }
  const runItem = (it, b) => { if (it.tool) return openTool(curPage(), it.tool); remember(it.id); it.run(b); };
  let clJig = false, clPick = null; // wiggle mode (hold a button), the slot being replaced / added
  function clSlotHTML(k, id, it) {
    const x = clJig ? `<i class="sl-x" data-slx="${esc(id)}" title="Take it away">${ICON.x}</i>` : '';
    const dot = id === 'solid' && !PPRO ? `<i class="dot-c" style="background:${cState.color}"></i>` : '';
    if (k === 'create') return `<button class="t ${clJig ? 'jig' : ''} needs-comp" data-slot="${esc(id)}" title="${esc(it.n)}${it.t ? ` · ${esc(it.t)}` : ''}">${it.i}<span>${esc(it.s)}</span>${dot}${x}</button>`;
    return `<button class="b ${clJig ? 'jig' : ''} needs-comp" data-slot="${esc(id)}" title="${esc(it.n)}${it.t ? ` · ${esc(it.t)}` : ''}">${it.i}<span class="lbl">${esc(it.s)}</span>${x}</button>`;
  }
  function clSectionHTML(k) {
    const all = itemsAll(), ids = clSlots(k);
    const add = clJig ? (k === 'create' ? `<button class="t sl-add" data-sladd="${k}" title="Add a feature here">${ICON.plus}<span>Add</span></button>` : `<button class="b sl-add" data-sladd="${k}" title="Add a feature here">${ICON.plus}<span class="lbl">Add</span></button>`) : '';
    const inner = ids.map((id) => clSlotHTML(k, id, all[id])).join('') + add;
    if (k === 'create') return `<div class="grid ct" data-sec="${k}">${inner}</div>`;
    if (k === 'layers') return `<div class="row" style="align-items:stretch">${typeof ANCHORS !== 'undefined' && !PPRO ? `<div class="anchor needs-comp" title="Anchor point · The layer doesn’t move, even when scaled or rotated">${ANCHORS.map(([x, y, n]) => `<button data-x="${x}" data-y="${y}" title="Anchor: ${n}"><i></i></button>`).join('')}</div>` : ''}<div class="bgrid" data-sec="${k}">${inner}</div></div>`;
    return `<div class="bgrid" data-sec="${k}">${inner}</div>`;
  }
  function clPickHTML() {
    if (!clPick) return '';
    const all = itemsAll(), have = new Set(clSlots(clPick.k)), groups = {};
    Object.values(all).filter((it) => !have.has(it.id)).forEach((it) => { (groups[it.g] = groups[it.g] || []).push(it); });
    const gs = Object.keys(groups).sort((a, b) => ((GROUP_ORDER.indexOf(a) + 99) % 99) - ((GROUP_ORDER.indexOf(b) + 99) % 99));
    return `<div class="cl-pick"><div class="row"><b class="grow">${esc(tr(clPick.id ? 'Replace with' : 'Add a feature here'))}</b><button class="ib sm" id="clPickX" title="Close">${ICON.x}</button></div>
      ${gs.map((g) => `<div class="cat-g"><div class="cap">${esc(g)}</div><div class="cat-l">${groups[g].map((it) => `<button class="cat-i" data-pick="${esc(it.id)}" title="${esc(it.n)}"><span class="cat-ic">${it.i}</span><span class="cat-n">${esc(it.n)}</span></button>`).join('')}</div></div>`).join('')}</div>`;
  }
  function renderClassic(v) {
    const cfg = clCfg(), all = itemsAll(), vis = cfg.order.filter((k) => !cfg.hide.includes(k));
    const inSlots = new Set(); vis.forEach((k) => { if (CL_SLOTTED.includes(k)) clSlots(k).forEach((id) => inSlots.add(id)); });
    const covered = (id) => inSlots.has(id) || /^(tool:curves|curve:)/.test(id) || (vis.includes('dead') && id === 'tool:dead');
    const tiles = pgItems('edit').filter((id) => all[id] && !covered(id));
    if (clEdit) {
      v.innerHTML = `<div class="pgx classic editing" data-page="edit"><div class="cl-cfg"><div class="row"><b class="grow">Sections of the Edit page</b><button class="b" id="clReset" title="Back to the sections as they were at first">${ICON.undo}<span class="lbl">Default</span></button></div>
        ${cfg.order.map((k, i) => `<div class="cl-row ${cfg.hide.includes(k) ? 'off' : ''}" data-b="${k}"><span class="grow">${esc(tr(CL_NAMES[k]))}</span><button class="ib sm" data-mv="-1" ${i ? '' : 'disabled'} title="Up">${ICON.up}</button><button class="ib sm" data-mv="1" ${i < cfg.order.length - 1 ? '' : 'disabled'} title="Down">${ICON.down}</button><button class="ib sm" data-vis title="${cfg.hide.includes(k) ? 'Show' : 'Hide'}">${cfg.hide.includes(k) ? ICON.eyeOff || ICON.eye : ICON.eye}</button></div>`).join('')}
        <div class="sec-h cap">Logos in “More”</div><div class="tg">${tiles.map((id) => tileHTML(all[id])).join('')}</div>
        <div class="cat"><b>Add to the Edit page</b>${catalogHTML('edit', all)}</div></div>
        <div class="fab-row"><button class="fab on" id="clFab" title="Done">${ICON.check}<span>Done</span></button></div></div>`;
      const save = (c2) => { store.set('classic', c2); render(); };
      $$('.cl-row', v).forEach((r) => {
        const k = r.dataset.b;
        $$('[data-mv]', r).forEach((b) => b.addEventListener('click', () => { const c2 = clCfg(), i = c2.order.indexOf(k), j = i + Number(b.dataset.mv); if (j < 0 || j >= c2.order.length) return; c2.order.splice(i, 1); c2.order.splice(j, 0, k); save(c2); }));
        $('[data-vis]', r).addEventListener('click', () => { const c2 = clCfg(); if (c2.hide.includes(k)) c2.hide = c2.hide.filter((x) => x !== k); else c2.hide.push(k); save(c2); });
      });
      $('#clReset', v).addEventListener('click', () => { store.set('classic', null); store.set('classicSlots', {}); render(); status('Edit page back as it was at first', 'done'); });
      $$('.tt', v).forEach((t) => t.addEventListener('click', (e) => { if (e.target.closest('.tt-x')) { const a = pgItems('edit').filter((x) => x !== t.dataset.it); pg.items.edit = a; pgSave(); render(); } }));
      $$('[data-add]', v).forEach((b) => b.addEventListener('click', () => { const a = pgItems('edit'); a.push(b.dataset.add); pg.items.edit = a; pgSave(); render(); }));
      $('#clFab', v).addEventListener('click', () => { clEdit = false; render(); fitWindow(); });
      return;
    }
    v.innerHTML = `<div class="pgx classic ${clJig ? 'jiggling' : ''}" data-page="edit">${clJig ? `<div class="bx-hint cl-jhint">${esc(tr('Drag a button to move it, tap it to replace it, × to take it away'))}</div>` : ''}${vis.map((k) => `<section class="sec cl-b" data-b="${k}"><div class="sec-h cap">${esc(tr(CL_NAMES[k]))}</div><div class="cl-in" data-tab="${k === 'tiles' ? 'edit' : k}"></div></section>`).join('')}

      <div class="fab-row">${clJig ? `<button class="b" id="clSecs" title="Move or hide sections, add or take away logos">${ICON.sliders}<span class="lbl">${esc(tr('Sections of the Edit page'))}</span></button><button class="fab on" id="clDone" title="Done">${ICON.check}<span>Done</span></button>` : `<button class="fab" id="clFab" title="Edit this page · Hold any button: they wiggle, then move, replace or take them away">${ICON.edit}</button>`}</div>${clPickHTML()}</div>`;
    vis.forEach((k) => {
      const box = $(`.cl-b[data-b="${k}"] .cl-in`, v);
      try {
        if (CL_SLOTTED.includes(k)) {
          box.innerHTML = clSectionHTML(k);
          $$('.anchor button', box).forEach((b) => b.addEventListener('click', () => { if (!clJig) doAnchor(Number(b.dataset.x), Number(b.dataset.y), b); }));
        } else if (k === 'dead') { box.innerHTML = deadHTML(); bindDead(box); }
        else if (k === 'tiles') {
          box.innerHTML = tiles.length ? `<div class="tg">${tiles.map((id) => tileHTML(all[id])).join('')}</div>` : '<div class="pg-empty">Tap the pencil to add logos</div>';
          $$('.tt', box).forEach((t) => t.addEventListener('click', () => { if (clJig) return; const it = all[t.dataset.it]; if (it) runItem(it, t); }));
        }
      } catch (e) { box.textContent = String(e.message || e); }
    });
    clBindSlots(v);
    const fab = $('#clFab', v); if (fab) fab.addEventListener('click', () => { clJig = true; render(); });
    const dn = $('#clDone', v); if (dn) dn.addEventListener('click', () => { clJig = false; clPick = null; render(); fitWindow(); });
    const sc = $('#clSecs', v); if (sc) sc.addEventListener('click', () => { clJig = false; clPick = null; clEdit = true; render(); fitWindow(); });
    if (clPick) {
      $('#clPickX', v).addEventListener('click', () => { clPick = null; render(); });
      $$('[data-pick]', v).forEach((b) => b.addEventListener('click', () => {
        const P = clPick, list = clSlots(P.k), id = b.dataset.pick, i = P.id ? list.indexOf(P.id) : -1;
        if (i >= 0) list[i] = id; else list.push(id);
        clSlotsSet(P.k, list); clPick = null; render();
      }));
    }
  }
  // the buttons of the sections: a tap runs them; held (or in wiggle mode) they can be moved, replaced, taken away
  function clBindSlots(v) {
    const all = itemsAll();
    $$('[data-slot]', v).forEach((b) => {
      const id = b.dataset.slot, k = b.closest('[data-sec]').dataset.sec;
      let t0 = 0, x0 = 0, y0 = 0, held = null, drag = null, moved = false;
      b.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        x0 = e.clientX; y0 = e.clientY; moved = false; t0 = Date.now();
        if (!clJig) { held = setTimeout(() => { held = null; clJig = true; b.dataset.held = '1'; render(); }, 480); return; }
        if (e.target.closest('.sl-x')) return;
        try { b.setPointerCapture(e.pointerId); } catch { /* fine */ }
        drag = { id, k };
      });
      b.addEventListener('pointermove', (e) => {
        const d = Math.hypot(e.clientX - x0, e.clientY - y0);
        if (held && d > 8) { clearTimeout(held); held = null; }
        if (!drag || d < 7) return;
        moved = true;
        if (!drag.ghost) { const r = b.getBoundingClientRect(); drag.ghost = b.cloneNode(true); drag.ghost.classList.add('cl-ghost'); Object.assign(drag.ghost.style, { width: r.width + 'px', height: r.height + 'px' }); document.body.appendChild(drag.ghost); drag.dx = x0 - r.left; drag.dy = y0 - r.top; b.classList.add('cl-src'); }
        drag.ghost.style.left = (e.clientX - drag.dx) + 'px'; drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
        $$('.sl-over', v).forEach((x) => x.classList.remove('sl-over'));
        const over = clDropAt(e.clientX, e.clientY, b); if (over) over.classList.add('sl-over');
      });
      const end = (e) => {
        if (held) { clearTimeout(held); held = null; }
        if (!drag) return;
        const D = drag; drag = null;
        if (D.ghost) D.ghost.remove();
        $$('.sl-over', v).forEach((x) => x.classList.remove('sl-over'));
        if (!moved) return;
        const over = clDropAt(e.clientX, e.clientY, b); if (!over) { b.classList.remove('cl-src'); return; }
        const k2 = (over.closest('[data-sec]') || {}).dataset ? over.closest('[data-sec]').dataset.sec : k;
        const from = clSlots(D.k).filter((x) => x !== D.id); clSlotsSet(D.k, from);
        const to = clSlots(k2).filter((x) => x !== D.id), j = over.dataset.slot ? to.indexOf(over.dataset.slot) : to.length;
        to.splice(j < 0 ? to.length : j, 0, D.id); clSlotsSet(k2, to);
        render();
      };
      b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
      b.addEventListener('click', (e) => {
        if (b.dataset.held) { delete b.dataset.held; return; }
        if (Date.now() - t0 > 480 && !clJig) return;
        if (clJig) {
          e.preventDefault();
          if (e.target.closest('.sl-x')) { clSlotsSet(k, clSlots(k).filter((x) => x !== id)); return render(); }
          if (moved) return;
          clPick = { k, id }; return render();
        }
        const it = all[id]; if (!it) return;
        if (id === 'solid' && !PPRO) { remember('solid'); return solidPicker(b); }
        runItem(it, b);
      });
    });
    $$('[data-sladd]', v).forEach((b) => b.addEventListener('click', () => { clPick = { k: b.dataset.sladd, id: null }; render(); }));
  }
  function clDropAt(x, y, self) {
    const el = document.elementFromPoint(x, y); if (!el) return null;
    const s0 = el.closest('[data-slot]'); if (s0 && s0 !== self) return s0;
    const sec = el.closest('[data-sec]'); return sec ? (sec.querySelector('.sl-add') || null) : null;
  }
  const Pages = {
    render(v) {
      const page = curPage(); if (!page) return;
      if (page === 'edit' && clOn() && !pg.open.edit) { pgAnim = null; return renderClassic(v); }
      const anim = pgAnim; pgAnim = null;
      if (pg.open[page] && !pgEdit) {
        renderTool(v, page, pg.open[page]);
        if (anim === 'in') { const t = $('.tv', v); fx(t, [{ opacity: 0, transform: 'translateX(28px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: EASE_OUT }); fx($('.tv-ic', v), [{ transform: 'scale(.6)' }, { transform: 'scale(1.12)', offset: 0.6 }, { transform: 'none' }], { duration: 380, delay: 60, easing: 'ease-out' }); }
        return;
      }
      const all = itemsAll(), ids = pgItems(page).filter((id) => all[id]);
      v.innerHTML = `<div class="pgx ${pgEdit ? 'editing' : ''}" data-page="${page}">
        <div class="tg">${ids.map((id) => tileHTML(all[id])).join('')}</div>
        ${ids.length ? '' : `<div class="pg-empty">${pgEdit ? 'Add logos from the list below' : 'This page is empty · Tap + to add logos'}</div>`}
        ${pgEdit ? `<div class="cat"><div class="row"><b class="grow">Add to this page</b><button class="b" id="pgReset" title="Put the logos of this page back as they were at first">${ICON.undo}<span class="lbl">Default</span></button></div>${catalogHTML(page, all)}</div>` : ''}
        <div class="fab-row"><button class="fab ${pgEdit ? 'on' : ''}" id="pgFab" title="${pgEdit ? 'Done' : 'Edit this page · Add or take away logos'}">${pgEdit ? `${ICON.check}<span>Done</span>` : ICON.plus}</button></div></div>`;
      $$('.tt', v).forEach((t) => t.addEventListener('click', (e) => {
        const it = all[t.dataset.it]; if (!it) return;
        if (pgEdit) { if (e.target.closest('.tt-x')) removeItem(t); return; }
        runItem(it, t);
      }));
      bindHold(v, all);
      $('#pgFab', v).addEventListener('click', () => { pgEdit = !pgEdit; pgAnim = pgEdit ? 'edit' : 'done'; render(); fitWindow(); });
      if (pgEdit) {
        $$('[data-add]', v).forEach((b) => b.addEventListener('click', () => addItem(b)));
        $('#pgReset', v).addEventListener('click', () => { delete pg.items[page]; pgSave(); pgAnim = 'reset'; render(); status('This page is back as it was at first', 'done'); });
      }
      // arrivals
      if (anim && anim.indexOf('out:') === 0) {
        fx($('.tg', v), [{ opacity: 0, transform: 'translateX(-22px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: EASE_OUT });
        const t = $(`.tt[data-it="tool:${anim.slice(4)}"]`, v); if (t) fx(t, [{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 420, easing: EASE_OUT });
      } else if (anim === 'edit' || anim === 'reset') {
        fx($('.cat', v), [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: EASE_OUT });
        $$('.tt-x', v).forEach((x, i) => fx(x, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 260, delay: i * 18, easing: 'cubic-bezier(.3,1.6,.5,1)' }));
      }
    },
  };
  // FLIP: the logos glide to their new places when one comes or goes
  function flip(v, change) {
    const rects = new Map(); $$('.tt, .cat-i', v).forEach((el) => rects.set(el.dataset.it || ('+' + el.dataset.add), el.getBoundingClientRect()));
    change();
    $$('.tt, .cat-i', $('#view')).forEach((el) => {
      const r0 = rects.get(el.dataset.it || ('+' + el.dataset.add)); if (!r0) return;
      const r1 = el.getBoundingClientRect(), dx = r0.left - r1.left, dy = r0.top - r1.top;
      if (dx || dy) fx(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 300, easing: EASE_OUT });
    });
  }
  function removeItem(t) {
    const page = curPage(), id = t.dataset.it, v = $('#view');
    const done = () => flip(v, () => { const a = pgItems(page).filter((x) => x !== id); pg.items[page] = a; pgSave(); render(); });
    const a = fx(t, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.4)', opacity: 0 }], { duration: 180, easing: 'ease-in' });
    if (a) { let ok = false; const go1 = () => { if (!ok) { ok = true; done(); } }; a.onfinish = go1; setTimeout(go1, 400); } else done();
  }
  function addItem(b) {
    const page = curPage(), id = b.dataset.add, v = $('#view'), from = b.getBoundingClientRect();
    flip(v, () => { const a = pgItems(page); a.push(id); pg.items[page] = a; pgSave(); render(); });
    const t = $(`.tt[data-it="${CSS.escape(id)}"]`, v);
    if (t) { const to = t.getBoundingClientRect(); fx(t, [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(.6)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: EASE_OUT }); }
  }
  if (/[?&](collect|noguide)/.test(location.search)) window.__go = (k) => go(k); // tests in a browser

  // ── hold a logo: every logo starts to wiggle and they can be dragged to a new place (the edit mode)
  function bindHold(v, all) {
    $$('.tt', v).forEach((t) => {
      t.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('.tt-x')) return;
        const x0 = e.clientX, y0 = e.clientY;
        if (pgEdit) return startDrag(t, e);
        let moved = false;
        const mv = (ev) => { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 6) moved = true; };
        const timer = setTimeout(() => {
          document.removeEventListener('pointermove', mv, true); if (moved) return;
          t.dataset.held = '1'; pgEdit = true; pgAnim = 'edit'; render(); fitWindow();
          const nt = $(`#view .tt[data-it="${CSS.escape(t.dataset.it)}"]`); if (nt) startDrag(nt, { clientX: x0, clientY: y0, pointerId: e.pointerId, held: true });
        }, 450);
        document.addEventListener('pointermove', mv, true);
        const up = () => { clearTimeout(timer); document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', up, true); };
        document.addEventListener('pointerup', up, true);
      });
      // a hold must not also click
      t.addEventListener('click', (e) => { if (t.dataset.held) { e.stopImmediatePropagation(); delete t.dataset.held; } }, true);
    });
    void all;
  }
  let dragOn = null;
  function startDrag(t, e) {
    if (dragOn) return;
    const grid = t.parentElement, x0 = e.clientX, y0 = e.clientY, ol0 = t.offsetLeft, ot0 = t.offsetTop; let started = !!e.held;
    dragOn = t;
    const place = (ev) => { t.style.transform = `translate(${ev.clientX - x0 - (t.offsetLeft - ol0)}px, ${ev.clientY - y0 - (t.offsetTop - ot0)}px) scale(1.1)`; };
    const begin = () => { started = true; t.classList.add('dragging'); };
    if (started) begin();
    const move = (ev) => {
      if (!started) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return; begin(); }
      place(ev);
      // the logo under the pointer: the dragged one takes its place, the others glide
      const others = $$('.tt', grid).filter((o) => o !== t);
      let target = null, best = 1e9;
      others.forEach((o) => { const r = o.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - ev.clientX, r.top + r.height / 2 - ev.clientY); if (d < best && d < r.width * 0.6) { best = d; target = o; } });
      if (!target) return;
      const list = $$('.tt', grid), from = list.indexOf(t), to = list.indexOf(target), rects = new Map(others.map((o) => [o, o.getBoundingClientRect()]));
      grid.insertBefore(t, to > from ? target.nextSibling : target);
      place(ev);
      others.forEach((o) => { const r0 = rects.get(o), r1 = o.getBoundingClientRect(); if (r0.left !== r1.left || r0.top !== r1.top) fx(o, [{ transform: `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px)` }, { transform: 'none' }], { duration: 220, easing: EASE_OUT }); });
    };
    const up = () => {
      document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', up, true); window.removeEventListener('blur', up);
      dragOn = null;
      if (!started) return;
      const r0 = t.getBoundingClientRect(); t.style.transform = ''; t.classList.remove('dragging');
      const r1 = t.getBoundingClientRect();
      fx(t, [{ transform: `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px) scale(1.1)` }, { transform: 'none' }], { duration: 240, easing: EASE_OUT });
      const page = curPage(); if (!page) return;
      pg.items[page] = $$('.tt', grid).map((o) => o.dataset.it); pgSave();
      t.dataset.held = '1'; setTimeout(() => { delete t.dataset.held; }, 60);
    };
    document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', up, true); window.addEventListener('blur', up);
  }

  // ── Import from a link, as a page
  const Link = {
    render(v) {
      v.innerHTML = `<div class="mk-hero">${ICON.link}<div><b>Import from a link</b><small>Paste a TikTok, YouTube, Instagram, Pinterest or X link: the video (or only its sound) lands in your comp, and in Downloads › uitoolkit Labs.</small></div></div>
        <div class="field"><input class="in" id="lkUrl" placeholder="https://…" spellcheck="false"></div>
        ${opt('audio', 'Sound only', lnk.audio, 'WAV, for music and sound design')}${opt('fix', 'Smooth for editing', lnk.fix !== false, 'Constant frame rate: no glitches in the comp or in the export')}
        <button class="b main big needs-comp" id="lkGo" title="Import · The video lands in the active comp">${ICON.download}<span class="lbl">Import</span></button>
        <div class="bx-hint">Only import videos you’re allowed to use: your own, free to use, or with the creator’s OK. Downloading from YouTube or TikTok can go against their terms.</div>`;
      const inp = $('#lkUrl', v);
      bindOpts(v, lnk, () => store.set('link', lnk));
      const go1 = () => importLink(inp.value, $('#lkGo', v));
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go1(); });
      $('#lkGo', v).addEventListener('click', go1);
      setTimeout(() => inp.focus(), 60);
      if (NODE) readClipboard(nreq('path').join(pastesDir(), `clip-${stamp()}.png`)).then((r) => { if (r && r.startsWith('text:') && !inp.value) { const t = r.slice(5).trim(); if (/^https?:\/\/\S+$/.test(t)) { inp.value = t; inp.select(); } } }).catch(() => {});
    },
  };

  // ── Shortcuts: a key for any logo of the toolkit (none at first). They work while the panel is focused:
  // After Effects doesn't let an extension take keys everywhere.
  let itemKeys = store.get('itemKeys', {}), keyRec = null;
  const KEY_GROUPS = ['Tools', 'Create', 'Layers', 'Style', 'Text', 'Anchor', 'Curve', 'Beat', 'Bounce', 'Captions', 'Mask', 'Voice', 'Fluid', 'Silence', 'Render', 'Help'];
  const Keys = {
    render(v) {
      const all = itemsAll(), groups = {};
      Object.values(all).filter((it) => it.id !== 'tool:keys').forEach((it) => { (groups[it.g] = groups[it.g] || []).push(it); });
      const gs = Object.keys(groups).sort((a, b) => ((KEY_GROUPS.indexOf(a) + 99) % 99) - ((KEY_GROUPS.indexOf(b) + 99) % 99));
      v.innerHTML = `<div class="bx-hint" style="margin-top:0">Click a line, then press the keys (with Ctrl, Alt or ⌘, or an F key). They work while the panel is focused (click in it first).</div>
        ${gs.map((g) => `<div class="cat-g"><div class="cap">${esc(g)}</div>${groups[g].map((it) => `<div class="ky ${keyRec === it.id ? 'rec' : ''}" data-ky="${esc(it.id)}"><span class="cat-ic">${it.i}</span><span class="ky-n">${esc(it.n)}</span><kbd>${keyRec === it.id ? 'Press keys…' : itemKeys[it.id] ? esc(keyLabel(itemKeys[it.id])) : '+'}</kbd>${itemKeys[it.id] ? `<button class="ib sm" data-kx="${esc(it.id)}" title="Remove this shortcut">${ICON.x}</button>` : ''}</div>`).join('')}</div>`).join('')}`;
      $$('[data-ky]', v).forEach((r) => r.addEventListener('click', (e) => { if (e.target.closest('[data-kx]')) return; keyRec = keyRec === r.dataset.ky ? null : r.dataset.ky; render(); }));
      $$('[data-kx]', v).forEach((b) => b.addEventListener('click', () => { delete itemKeys[b.dataset.kx]; store.set('itemKeys', itemKeys); registerHotkey(); render(); }));
    },
  };
  document.addEventListener('keydown', (e) => {
    if (keyRec) {
      e.preventDefault(); e.stopPropagation();
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      if (e.key === 'Escape') { keyRec = null; return render(); }
      const k = { key: e.key.length === 1 ? e.key.toUpperCase() : e.key, code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey };
      if (!k.ctrl && !k.meta && !k.alt && !/^F\d+$/.test(k.key)) { const el = $('.ky.rec kbd'); if (el) el.textContent = 'Add Ctrl, Alt or ⌘'; return; }
      if (matches(e, hotkey)) { const el = $('.ky.rec kbd'); if (el) el.textContent = 'Used by the search'; return; }
      Object.keys(itemKeys).forEach((id) => { if (keyLabel(itemKeys[id]) === keyLabel(k)) delete itemKeys[id]; }); // one action per key
      itemKeys[keyRec] = k; store.set('itemKeys', itemKeys); keyRec = null; registerHotkey(); render();
      return;
    }
    if (recording || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName)) return;
    const id = Object.keys(itemKeys).find((x) => matches(e, itemKeys[x])); if (!id) return;
    const it = itemsAll()[id]; if (!it) return;
    e.preventDefault(); if (it.tool) go(it.tool); else { remember(it.id); it.run(null); }
  }, true);
  { const lk = $('#stLock'); if (lk) { drawLock(); lk.addEventListener('click', () => setLock(!sizeLock)); } }
  // ═════════════ PREMIERE PRO: the same tools, done the Premiere way. Premiere's own eases and bounces can't be set
  // from a script, so curves and bounces are baked: one keyframe per frame, linear between them (the motion is
  // exactly the curve). The mask comes back as a movie with transparency (ProRes 4444) on the track above the clip.
  if (PPRO) Object.assign(ERR, {
    PP_CREATE: 'Premiere Pro doesn’t let a panel make this kind of clip', PP_NEST: 'The clips couldn’t be nested: select clips in the sequence, then try again', PP_NO_MOGRT: 'No title template was found in Premiere Pro',
    PP_ADJ: 'Premiere Pro doesn’t let a panel make the first adjustment layer: make one once (File › New › Adjustment Layer), the toolkit uses it again every time after',
    PP_MATTE: 'Premiere Pro didn’t make the color matte: make it with File › New › Color Matte',
    NO_AUDIO_SEL: 'Select a clip with sound (WAV, MP3, MP4, MOV…)',
    MASK_SELECT: 'Select a video clip in the timeline (a video file, not a nested sequence or a picture)',
    FLUID_SELECT: 'Select a video clip in the timeline (a video file, not a nested sequence or a picture)',
    FACE_SELECT: 'Select a video clip with a face (a video file, not a nested sequence)',
    VOICE_SELECT: 'Select a clip with sound in the timeline (a video or audio file, not a nested sequence)',
    WA_OUTSIDE: 'The In and Out points don’t cover this clip: set them around it (I and O), or turn off the option Only between In and Out',
    PP_SPEED: 'This clip has a speed change or is reversed: set it back to 100% (Clip › Speed/Duration), or nest it first',
    PP_RAZOR: 'Premiere Pro didn’t let the panel cut the clip: unlock its track and try again',
    PP_TRACK: 'No free track above the clip: unlock a track or add one',
    PP_PLACE: 'The new clip couldn’t be put in the timeline: unlock the tracks above the clip and try again',
    PP_UNDO: 'Use Ctrl+Z (Cmd+Z on Mac) in Premiere Pro',
    CAPTIONS_OLD: 'This Premiere Pro can’t make a caption track from a script: update to Premiere Pro 2022 or newer, or import the SRT file from uitoolkit › captions',
    CAPTIONS_FILE: 'The captions file couldn’t be written',
    RENDER_NO_PRESET: 'The H.264 presets of Premiere Pro weren’t found: repair Premiere Pro in Creative Cloud',
    RENDER_NO_AME: 'Adobe Media Encoder isn’t installed: install it from Creative Cloud (free with Premiere Pro), or use File › Export',
    NO_KEYS_PP: 'No keyframes on the selected clips: animate them first (the stopwatch in Effect Controls)',
    NO_SILENCE: 'No silence found in the selected clips: raise the threshold',
  });
  // the size, frame rate and length of a media file, read by FFmpeg (Premiere's scripts don't give them)
  const ppProbeCache = {};
  function ppProbe(file) {
    if (ppProbeCache[file]) return ppProbeCache[file];
    let txt = ''; const ff = binPath('ffmpeg');
    if (ff) { try { txt = String(nreq('child_process').spawnSync(ff, ['-hide_banner', '-i', file], { windowsHide: true, timeout: 20000 }).stderr || ''); } catch { /* unknown */ } }
    const line = (/Stream #[^\n]*Video:[^\n]*/.exec(txt) || [''])[0], wh = /, (\d{2,5})x(\d{2,5})/.exec(line), fr = /, ([\d.]+) (?:fps|tbr)/.exec(line);
    const rot = /rotate\s*:\s*(-?\d+)/.exec(txt) || /rotation of (-?[\d.]+)/.exec(txt);
    let w = wh ? Number(wh[1]) : 0, h = wh ? Number(wh[2]) : 0; if (rot && Math.abs(Math.round(Number(rot[1]))) % 180 === 90) [w, h] = [h, w];
    const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(txt);
    return (ppProbeCache[file] = { w, h, fps: fr ? Number(fr[1]) : 0, dur: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0 });
  }
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const roundV = (v) => (Array.isArray(v) ? v.map(r6) : r6(v));
  const lerpV = (a, b, e) => (Array.isArray(a) ? a.map((x, i) => x + ((Array.isArray(b) ? b[i] : b) - x) * e) : a + (b - a) * e);
  // the keyframes of the person: a baked curve or bounce puts one key every frame between two of them
  function ppOrig(keys, fd) {
    const n = keys.length, near = (d) => Math.abs(d - fd) < fd * 0.35;
    return keys.filter((k, j) => !(j > 0 && j < n - 1 && near(k[0] - keys[j - 1][0]) && near(keys[j + 1][0] - k[0])));
  }
  // CURVES: the ease of the graph between each pair of keyframes of the selected clips (or the pair at the playhead)
  async function ppApplyCurve(name, b, btn) {
    remember('curve:' + name);
    const r = await host('nt_pKeys', {});
    if (!r.ok) { flash(btn, false); return status(ERR[r.error] || r.error, 'err'); }
    const fd = r.fd, ops = []; let pairs = 0;
    for (const P of r.props) {
      const orig = ppOrig(P.keys, fd); if (orig.length < 2) continue;
      const ph = r.ph + P.base;
      for (let j = 0; j < orig.length - 1; j++) {
        const [t1, v1] = orig[j], [t2, v2] = orig[j + 1];
        if (cvState.where === 'playhead' && !(ph >= t1 - fd * 0.5 && ph <= t2 + fd * 0.5)) continue;
        const n = Math.round((t2 - t1) / fd); if (n < 2) continue;
        // DaVinci Resolve: the ease goes on the two keyframes themselves (Bézier handles in Fusion), points of the
        // graph in between become keyframes. Premiere Pro can't take a custom ease from a script: baked.
        if (typeof RSV !== 'undefined' && RSV && P.ci) { ops.push({ clip: P.clip, ci: P.ci, pi: P.pi, ease: { t1, t2, segs: curveSegs(b) } }); pairs++; continue; }
        const keys = []; for (let i = 1; i < n; i++) keys.push([r6(t1 + (i * (t2 - t1)) / n), roundV(lerpV(v1, v2, curveAt(b, i / n)))]);
        ops.push({ clip: P.clip, ci: P.ci, pi: P.pi, clear: [t1, t2], keys, lin: [t1, t2] }); pairs++;
      }
    }
    if (!pairs) { flash(btn, false); return status(cvState.where === 'playhead' && r.props.length ? 'Put the playhead between two keyframes of the selected clips' : ERR.NO_KEYS_PP, 'err'); }
    status(typeof RSV !== 'undefined' && RSV ? 'Easing the keyframes…' : 'Baking the keyframes…');
    return run(btn, host('nt_pSetKeys', ops), () => `“${name}” → ${plural(pairs, 'keyframe pair')}`);
  }
  // BOUNCE: the same maths as the preview, written as keyframes
  async function ppBounce(btn) {
    const k = bxState.kind; remember('bounce:' + k);
    const r = await host('nt_pKeys', {});
    if (!r.ok) { flash(btn, false); return status(ERR[r.error] || r.error, 'err'); }
    const fd = r.fd, W = r.w || 1920, H = r.h || 1080, ops = []; let done = 0, keyless = 0;
    const keep = bxScale; bxScale = 1;
    try {
      for (const M of r.motion) {
        const base = M.base, inEnd = M.b + base, val = (i) => (M.props.find((p) => p.i === i) || {}).v;
        const D = Math.max(2, Number(bxState.dur) || 8) * fd;
        const T0 = M.ph >= M.a && M.ph < M.b - D ? M.ph : M.a, kT = r6(T0 + base);
        const tail = isBounceKind(k) ? 2.5 : Math.min(4, 6.5 / Math.max(0.5, Number(bxState.decay) || 6));
        const end = Math.min(inEnd - fd * 0.5, kT + D + tail);
        const series = (i, from, to, map) => {
          const keys = []; let still = 0;
          for (let t = 0; kT + t <= end + 1e-6; t += fd) {
            const x = bxValueAt(t, from, to, D); keys.push([r6(kT + t), roundV(map ? map(x) : x)]);
            if (t > D && Math.abs(x - to) < Math.max(1e-4, Math.abs(to - from) * 0.0005)) { if (++still > 3) break; } else still = 0;
          }
          ops.push({ clip: M.clip, motion: i, clear: [kT - fd * 0.5, kT + (keys.length + 1) * fd], keys });
        };
        if (isAppear(k)) {
          const pos = val(0) || [0.5, 0.5], sc = Number(val(1)) || 100, ro = Number(val(4)) || 0;
          if (k === 'pop') series(1, 0, sc);
          else if (k === 'drop') series(0, pos[1] * H - H * 0.6, pos[1] * H, (y) => [pos[0], y / H]);
          else if (k === 'slide') series(0, pos[0] * W - W * 0.6, pos[0] * W, (x) => [x / W, pos[1]]);
          else { series(4, ro - 120, ro); series(1, 0, sc); }
          done++; continue;
        }
        if (k === 'jelly') { // squash and stretch: width and height apart (Uniform Scale off)
          const sc = Number(val(1)) || 100, amp = Number(bxState.amp) / 100, fq = Number(bxState.freq), dc = Number(bxState.decay);
          const w = [], h = [];
          for (let t = 0; kT + t <= Math.min(inEnd - fd * 0.5, kT + 6.5 / Math.max(0.5, dc)) + 1e-6; t += fd) { const s = 100 * amp * Math.sin(fq * t * 2 * Math.PI) / Math.exp(dc * t); w.push([r6(kT + t), r6(sc + s)]); h.push([r6(kT + t), r6(sc - s)]); }
          ops.push({ clip: M.clip, motion: 3, set: false });
          ops.push({ clip: M.clip, motion: 2, clear: [kT - fd * 0.5, kT + (w.length + 1) * fd], keys: w });
          ops.push({ clip: M.clip, motion: 1, clear: [kT - fd * 0.5, kT + (h.length + 1) * fd], keys: h });
          done++; continue;
        }
        // elastic / bounce: after the last keyframe of each animated property, from the speed it arrives with
        const props = r.props.filter((p) => p.clip === M.clip); let any = false;
        for (const P of props) {
          const orig = ppOrig(P.keys, fd); if (orig.length < 2) continue;
          const [tp, vp] = orig[orig.length - 2], [tl, vl] = orig[orig.length - 1];
          const isArr = Array.isArray(vl), dt = Math.max(fd, tl - tp), vel = isArr ? vl.map((x, i) => (x - vp[i]) / dt) : (vl - vp) / dt;
          const scaleG = P.motion === 0 ? 1 / H : 1; // Position is 0..1 of the frame: gravity in pixels becomes a fraction
          const keys = [], stop = Math.min(P.b + P.base - fd * 0.5, tl + tail);
          for (let t = fd; tl + t <= stop + 1e-6; t += fd) {
            let off;
            if (isBounceKind(k)) {
              const e = Number(bxState.elast) / 100, g = Number(bxState.grav) * scaleG, sp = isArr ? Math.hypot(...vel) : Math.abs(vel);
              const dir = isArr ? vel.map((x) => (sp > 0 ? -x / sp : 0)) : (vel < 0 ? 1 : -1);
              let v2 = sp * e, seg = 2 * v2 / Math.max(1e-9, g), tc = 0, tn = seg, nb = 1;
              while (tn < t && nb <= 12) { v2 *= e; seg *= e; tc = tn; tn += seg; nb++; }
              const d = t - tc, m = nb > 12 || v2 <= 0 ? 0 : d * (v2 - g * d / 2);
              off = isArr ? dir.map((x) => x * m) : dir * m;
            } else {
              const f = (Number(bxState.amp) / 1000) * Math.sin(Number(bxState.freq) * t * 2 * Math.PI) / Math.exp(Number(bxState.decay) * t);
              off = isArr ? vel.map((x) => x * f) : vel * f;
            }
            keys.push([r6(tl + t), roundV(isArr ? vl.map((x, i) => x + off[i]) : vl + off)]);
          }
          if (!keys.length) continue;
          keys.push([r6(keys[keys.length - 1][0] + fd), roundV(vl)]);
          ops.push({ clip: P.clip, ci: P.ci, pi: P.pi, clear: [tl, tl + tail + fd * 2], keys, lin: [tl] }); any = true;
        }
        if (any) done++; else keyless++;
      }
    } finally { bxScale = keep; }
    if (!done) { flash(btn, false); return status(keyless ? ERR.NO_KEYS_BOUNCE : ERR.NO_SELECTION, 'err'); }
    const nm = (BOUNCES.find((x) => x[0] === k) || [])[1];
    return run(btn, host('nt_pSetKeys', ops), () => `“${nm}” on ${plural(done, 'clip')} · one keyframe per frame${keyless ? ` · ${keyless} without keyframes skipped` : ''}`);
  }
  // back to the person's own keyframes: the baked ones (a key every frame) go away
  async function ppBounceRemove(btn) {
    const r = await host('nt_pKeys', {});
    if (!r.ok) { flash(btn, false); return status(ERR[r.error] || r.error, 'err'); }
    const ops = []; let n = 0;
    for (const P of r.props) {
      const orig = ppOrig(P.keys, r.fd); if (orig.length === P.keys.length) continue;
      for (let j = 0; j < orig.length - 1; j++) ops.push({ clip: P.clip, ci: P.ci, pi: P.pi, clear: [orig[j][0], orig[j + 1][0]], keys: [] });
      n++;
    }
    if (!n) { flash(btn, false); return status('No baked keyframes on the selected clips', 'err'); }
    return run(btn, host('nt_pSetKeys', ops), () => `Baked keyframes removed · ${plural(n, 'property', 'properties')}`);
  }

  // MASK: the cutout as a movie with transparency (ProRes 4444), or the black and white mask (ProRes 422)
  // a stream of raw frames of a fixed size, read one at a time (the reader pauses FFmpeg while the panel works)
  function frameReader(stream, size) {
    let buf = Buffer.alloc(0), ended = false, wait = null;
    stream.on('data', (c) => { buf = buf.length ? Buffer.concat([buf, c]) : c; if (buf.length >= size * 3) stream.pause(); if (wait) { const w = wait; wait = null; w(); } });
    stream.on('end', () => { ended = true; if (wait) { const w = wait; wait = null; w(); } });
    return {
      async next() {
        while (buf.length < size && !ended) { stream.resume(); await new Promise((r) => (wait = r)); }
        if (buf.length < size) return null;
        const f = buf.subarray(0, size); buf = buf.subarray(size); if (buf.length < size * 3) stream.resume();
        return Buffer.from(f);
      },
    };
  }
  // soft edges: a box blur done twice (close to a Gaussian), radius in pixels
  function blurGray(px, w, h, r) {
    if (!(r >= 1)) return px;
    const tmp = new Float32Array(w * h), out = new Uint8Array(w * h), R = Math.round(r), n = 2 * R + 1;
    for (let pass = 0; pass < 2; pass++) {
      const src = pass ? out : px;
      for (let y = 0; y < h; y++) { const o = y * w; let acc = 0; for (let x = -R; x <= R; x++) acc += src[o + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[o + x] = acc / n; acc += src[o + Math.min(w - 1, x + R + 1)] - src[o + Math.max(0, x - R)]; } }
      for (let x = 0; x < w; x++) { let acc = 0; for (let y = -R; y <= R; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = Math.round(acc / n); acc += tmp[Math.min(h - 1, y + R + 1) * w + x] - tmp[Math.max(0, y - R) * w + x]; } }
    }
    return out;
  }
  async function ppCompose(J, job, n) {
    const ff = binPath('ffmpeg'), path = nreq('path'), fs = nreq('fs'), cp = nreq('child_process');
    const ev = (x) => Math.max(2, Math.round(x / 2) * 2), W = ev(J.w), H = ev(J.h), N = W * H;
    const out = path.join(J.dir, `${J.out === 'matte' ? 'mask' : 'cutout'}_${n}.mov`);
    const tags = ['-vendor', 'apl0', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
    const matte = J.out === 'matte', r = Math.max(0, (Number(J.soft) || 0) * 0.5);
    const spawn = (args) => { const pr = cp.spawn(ff, args, { windowsHide: true }); job.procs.push(pr); pr.on('error', () => { /* said below */ }); return pr; };
    // the mask at the clip's size, grey
    const M = spawn(['-hide_banner', '-loglevel', 'error', '-framerate', String(J.fps), '-start_number', '1', '-i', path.join(J.dir, 'mask_%05d.png'), '-vf', `scale=${W}:${H}:flags=bicubic,format=gray`, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']);
    // the clip, RGB, the same frames
    const S = matte ? null : spawn(['-hide_banner', '-loglevel', 'error', '-ss', J.a.toFixed(4), '-i', J.src, '-t', (J.b - J.a).toFixed(4), '-an', '-sn', '-dn', '-vf', `fps=${J.fps},scale=${W}:${H}:${vfIn(ff, J.src)},format=rgb24`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    // the encoder: ProRes 4444 with transparency (cutout), or ProRes 422 grey (mask)
    const E = spawn(['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', matte ? 'gray' : 'rgba', '-s', `${W}x${H}`, '-r', String(J.fps), '-i', 'pipe:0',
      '-vf', `scale=out_color_matrix=bt709:out_range=tv:flags=bicubic${ACC},format=${matte ? 'yuv422p10le' : 'yuva444p10le'}`, '-c:v', 'prores_ks', '-profile:v', matte ? '3' : '4', ...(matte ? [] : ['-pix_fmt', 'yuva444p10le', '-alpha_bits', '16']), ...tags, '-r', String(J.fps), out]);
    let err = ''; [M, S, E].forEach((pr) => pr && pr.stderr.on('data', (c) => { err = (err + c).slice(-2000); }));
    const done = new Promise((res) => E.on('close', (code) => res(code)));
    const mr = frameReader(M.stdout, N), sr = S ? frameReader(S.stdout, N * 3) : null;
    const write = (b) => new Promise((res) => { if (E.stdin.write(b)) res(); else E.stdin.once('drain', res); });
    E.stdin.on('error', () => { /* the encoder stopped: said below */ });
    let k = 0;
    try {
      for (;;) {
        if (job.cancelled) throw new Error('CANCELLED');
        let m = await mr.next(); if (!m) break;
        if (r >= 1) m = Buffer.from(blurGray(m, W, H, r));
        if (matte) await write(m);
        else {
          const c = await sr.next(); if (!c) break;
          const o = Buffer.allocUnsafe(N * 4);
          for (let i = 0, j = 0, q = 0; i < N; i++, j += 3, q += 4) { o[q] = c[j]; o[q + 1] = c[j + 1]; o[q + 2] = c[j + 2]; o[q + 3] = m[i]; }
          await write(o);
        }
        k++; if (k % 5 === 0) mkMsg(`${tr('Writing the cutout')} · ${k}/${J.count}`, 99);
      }
    } finally { try { E.stdin.end(); } catch { /* closed */ } [M, S].forEach((pr) => { if (pr) { try { pr.kill(); } catch { /* ended */ } } }); }
    const code = await done;
    if (job.cancelled) throw new Error('CANCELLED');
    if (code !== 0 || !k || !fs.existsSync(out) || fs.statSync(out).size < 1000) throw new Error(`${tr('The cutout couldn’t be written')} · ${String(err).trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · ').slice(0, 140)}`);
    return out;
  }

  // SILENCES: the quiet parts of the selected clips found here, then cut out in Premiere (jump cuts)
  const slState = { db: -40, min: 350, pad: 120, ripple: true, ...store.get('silence', {}) };
  let slLast = null, slBusy = false; // { info, audio, off, w, ranges }
  function slFind() {
    const S = slLast; if (!S) return;
    const a = S.audio, sr = a.sampleRate, n = a.length, ch = a.numberOfChannels, hop = Math.round(sr / 100), win = hop * 2;
    const data = []; for (let c = 0; c < ch; c++) data.push(a.getChannelData(c));
    const db = [];
    for (let o = 0; o + win <= n; o += hop) { let s = 0; for (let i = o; i < o + win; i += 2) { let v = 0; for (let c = 0; c < ch; c++) v += data[c][i]; v /= ch; s += v * v; } db.push(10 * Math.log10(s / (win / 2) + 1e-12)); }
    S.db = db;
    const thr = Number(slState.db), minN = Number(slState.min) / 10, pad = Number(slState.pad) / 1000, k = S.info.stretch / 100, out = [];
    const lo = S.w.srcFrom, hi = S.w.srcTo;
    let run0 = -1;
    for (let f = 0; f <= db.length; f++) {
      const quiet = f < db.length && db[f] < thr;
      if (quiet && run0 < 0) run0 = f;
      if (!quiet && run0 >= 0) {
        if (f - run0 >= minN) {
          let s0 = S.off + run0 / 100, s1 = S.off + f / 100 + 0.01;
          const atStart = s0 <= lo + 0.05, atEnd = s1 >= hi - 0.05;
          s0 = Math.max(lo, s0 + (atStart ? 0 : pad)); s1 = Math.min(hi, s1 - (atEnd ? 0 : pad));
          if (s1 - s0 >= 0.06) out.push([s0, s1]);
        }
        run0 = -1;
      }
    }
    S.src = out;
    S.ranges = out.map(([s0, s1]) => [S.info.startTime + s0 * k, S.info.startTime + s1 * k]);
    S.total = S.ranges.reduce((t, [x, y]) => t + y - x, 0);
  }
  function slDraw() {
    const zone = $('#slZone'), S = slLast; if (!zone) return;
    if (!S) { zone.classList.remove('has'); zone.innerHTML = '<div class="hint"><b>Select the clip with the voice</b><small>Video or audio clip · then Find the silences</small></div>'; return; }
    zone.classList.add('has');
    zone.innerHTML = `<canvas></canvas><div class="meta"><span>${esc(S.info.name)}</span><span>${esc(plural(S.ranges.length, 'silence'))} · ${S.total.toFixed(1)} s</span></div>`;
    const cv = $('canvas', zone), dpr = devicePixelRatio || 1, Wd = cv.clientWidth, Hd = cv.clientHeight; cv.width = Wd * dpr; cv.height = Hd * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const a = S.w.srcFrom, b = Math.max(a + 0.01, S.w.srcTo), X = (t) => ((t - a) / (b - a)) * Wd;
    g.fillStyle = 'rgba(255,90,90,.22)'; S.src.forEach(([x, y]) => g.fillRect(X(x), 0, Math.max(1, X(y) - X(x)), Hd));
    const bars = Math.max(20, Math.floor(Wd / 2)), data = S.audio.getChannelData(0), sr = S.audio.sampleRate;
    const pk = []; for (let i = 0; i < bars; i++) { const s0 = Math.max(0, Math.floor((a - S.off + (i / bars) * (b - a)) * sr)), s1 = Math.min(data.length, Math.floor((a - S.off + ((i + 1) / bars) * (b - a)) * sr)); let m = 0; for (let j = s0; j < s1; j += 16) { const v = Math.abs(data[j]); if (v > m) m = v; } pk.push(m); }
    const mx = Math.max(1e-4, ...pk);
    pk.forEach((p, i) => { const h = Math.max(1, (p / mx) * (Hd - 24)); g.fillStyle = '#5A5A63'; g.fillRect(i * (Wd / bars), (Hd + 12 - h) / 2, Math.max(1, Wd / bars - 0.6), h); });
    const yT = Hd - 4 - Math.max(0, Math.min(1, (Number(slState.db) + 70) / 70)) * (Hd - 20);
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, yT); g.lineTo(Wd, yT); g.stroke();
    const go = $('#slGo'); if (go) { const l = $('.lbl', go); if (l) l.textContent = S.ranges.length ? `Remove ${plural(S.ranges.length, 'silence')}` : 'Remove the silences'; }
  }
  async function slAnalyze(btn, quiet) {
    if (slBusy) return null;
    const info = await host('nt_audioInfo', false, true);
    if (!info.ok) { if (!quiet) { flash(btn, false); status(info.error === 'NO_AUDIO' ? ERR.NO_AUDIO_SEL : (ERR[info.error] || info.error), 'err'); } return null; }
    const k = info.stretch / 100; let from = info.inPoint, to = info.outPoint;
    if (slState.wa) { from = Math.max(from, info.workStart); to = Math.min(to, info.workEnd); }
    if (to - from < 0.3) { if (!quiet) status('This part is too short', 'err'); return null; }
    const w = { srcFrom: (from - info.startTime) / k, srcTo: (to - info.startTime) / k };
    slBusy = true; const zone = $('#slZone'); if (zone) zone.insertAdjacentHTML('beforeend', '<div class="busy"><span class="spin"></span><span id="slMsg">Listening…</span></div>');
    try {
      const got = await loadAudio(info, (t) => { const m = $('#slMsg'); if (m) m.textContent = t; }, { from: w.srcFrom, to: w.srcTo });
      slLast = { info, audio: got.audio, off: got.off, w }; slFind(); slDraw();
      remember('silence');
      if (!quiet) status(`${plural(slLast.ranges.length, 'silence')} · ${slLast.total.toFixed(1)} s to remove`);
      return slLast;
    } catch (e) { if (!quiet) { flash(btn, false); status(e.message, 'err'); } return null; } finally { slBusy = false; const b = $('#slZone .busy'); if (b) b.remove(); }
  }
  async function slRemove(btn) {
    const S = slLast || (await slAnalyze(btn));
    if (!S) return;
    if (!S.ranges.length) { flash(btn, false); return status(ERR.NO_SILENCE, 'err'); }
    status('Cutting the silences…');
    const r = await run(btn, host('nt_cutSilences', { ranges: S.ranges.map(([a, b]) => [r6(a), r6(b)]), ripple: !!slState.ripple }), (x) => `${plural(x.count, 'silence')} ${slState.ripple ? 'removed' : 'cut out'} · ${S.total.toFixed(1)} s${slState.ripple ? ' shorter' : ''}`);
    if (r && r.ok) { slLast = null; slDraw(); }
  }
  const Silence = {
    render(v) {
      const sl = (k2, label, min, max, step, unit, tip) => `<label class="bx-p" title="${label} · ${tip}"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${slState[k2]}" data-sl="${k2}"><input class="in" type="number" min="${min}" max="${max}" step="${step}" value="${slState[k2]}" data-sln="${k2}"><i>${unit}</i></label>`;
      v.innerHTML = `<div class="mk-hero">${ICON.silence}<div><b>Remove the silences</b><small>Select a clip with a voice (an interview, a vlog…): the pauses are found here, then cut out of the timeline, the rest closes up. Jump cuts in one click.</small></div></div>
        <div class="drop sl-zone needs-comp" id="slZone" title="The selected clip · The quiet parts show in red"></div>
        <div class="bx-params">${sl('db', 'Threshold', -60, -20, 1, 'dB', 'Quieter than this is a silence. Raise it if breaths or room noise stay')}${sl('min', 'Shortest', 150, 2000, 50, 'ms', 'Only pauses at least this long are cut')}${sl('pad', 'Keep', 0, 400, 10, 'ms', 'A little of each pause stays before and after the words, so the cuts don’t clip them')}</div>
        ${opt('ripple', 'Close the gaps', slState.ripple, 'What follows moves back (ripple delete). Off: the silences are taken out and the gaps stay')}${opt('wa', 'Only the work area', !!slState.wa, 'Only between the start and end of the work area (B and N), not the whole clip')}
        <div class="row"><button class="b grow needs-comp" id="slFind" title="Find the silences · In the selected clip, shown in red">${ICON.search}<span class="lbl">Find</span></button><button class="b main grow needs-comp" id="slGo" title="Remove · Cuts the silences out of the selected clips (video and sound together)">${ICON.cut}<span class="lbl">Remove</span></button></div>
        <div class="bx-hint">Only the selected clips are cut, on their own tracks. Ctrl+Z (Cmd+Z) in Premiere Pro brings them back.</div>`;
      const re = () => { if (slLast) { slFind(); slDraw(); } };
      const sync = (k2, val) => { slState[k2] = val; store.set('silence', slState); $$(`[data-sl="${k2}"],[data-sln="${k2}"]`, v).forEach((x) => { if (x !== document.activeElement) x.value = val; }); re(); };
      $$('[data-sl]', v).forEach((x) => x.addEventListener('input', () => sync(x.dataset.sl, Number(x.value))));
      $$('[data-sln]', v).forEach((x) => { x.addEventListener('keydown', (e) => e.stopPropagation()); x.addEventListener('change', () => { const n = Math.max(Number(x.min), Math.min(Number(x.max), Number(x.value) || Number(x.min))); x.value = n; sync(x.dataset.sln, n); }); });
      bindOpts(v, slState, () => store.set('silence', slState), () => { if (slLast) slAnalyze(null, true); });
      $('#slFind', v).addEventListener('click', (e) => slAnalyze(e.currentTarget));
      $('#slGo', v).addEventListener('click', (e) => slRemove(e.currentTarget));
      $('#slZone', v).addEventListener('click', () => { if (!slLast) slAnalyze($('#slFind')); });
      slDraw();
    },
  };

  // RENDER: Adobe Media Encoder renders the sequence in the background (H.264, "Match Source" preset)
  async function ppRender(btn) {
    if (!NODE) { flash(btn, true); return status('Rendered (preview) · Edit_Final.mp4', 'done', true); }
    if (rdJob) return status('A render is already running', 'err');
    const info = await host('nt_renderInfo');
    if (!info.ok) { flash(btn, false); return status(ERR[info.error] || info.error, 'err'); }
    const fs = nreq('fs'), path = nreq('path');
    const job = { procs: [], cancelled: false, t0: Date.now(), name: info.name, pct: 0, msg: '' }; rdJob = job; render();
    try {
      const out = rdOutFile(info);
      rdMsg('Sending the sequence to Media Encoder…', 0);
      const r = await host('nt_renderStart', { out, quality: rdState.quality, range: rdState.range });
      if (!r.ok) throw new Error(ERR[r.error] || r.error);
      let last = -1, same = 0;
      for (;;) {
        if (job.cancelled) throw new Error('CANCELLED');
        await new Promise((res) => setTimeout(res, 1000));
        const s = r.job ? await host('nt_renderStatus', r.job) : { ok: true, p: 1, done: true };
        if (s.err) throw new Error(`${ERR.RENDER_FAIL} · ${s.err}`);
        if (s.cancel) throw new Error('CANCELLED');
        const p = s.p > 1 ? s.p / 100 : s.p || 0, sec = (Date.now() - job.t0) / 1000;
        rdMsg(`Rendering in Media Encoder · ${Math.round(p * 100)}%${p > 0.03 ? ` · about ${fmtTime((sec / p) * (1 - p))} left` : ''}`, p * 100);
        let size = -1; try { size = fs.statSync(out).size; } catch { /* not yet */ }
        if (size > 0 && size === last) same++; else same = 0; last = size;
        if ((s.done && size > 0) || (!r.job && size > 0 && same >= 2) || (p >= 0.999 && same >= 3) || (!s.p && size > 0 && same >= 8)) break;
        if (!r.job && Date.now() - job.t0 > 5000 && size <= 0) throw new Error(ERR.RENDER_FAIL);
      }
      const mb = fs.statSync(out).size / 1e6, sec = (Date.now() - job.t0) / 1000;
      rdLast = { file: out, name: path.basename(out), mb: Math.round(mb * 10) / 10, sec: Math.round(sec), at: Date.now() }; store.set('renderLast', rdLast);
      flash(btn, true); status(`Rendered in ${fmtTime(sec)} · ${rdLast.mb} MB`, 'done');
    } catch (e) {
      flash(btn, false);
      if (e.message === 'CANCELLED') status('Stopped waiting · Media Encoder may still be rendering: cancel it there if you want', 'done'); else status(e.message, 'err');
    } finally { rdJob = null; if (shown('render')) render(); }
  }
  if (PPRO) Render.render = function (v) {
    const busy = !!rdJob;
    v.innerHTML = `<div class="rd">
      <div class="rd-hero">${ICON.render}<div><b>Render to MP4</b><small id="rdComp">${rdInfo ? esc(`${rdInfo.name} · ${rdInfo.w}×${rdInfo.h} · ${Math.round(rdInfo.fps * 100) / 100} fps`) : 'The active sequence'}</small></div></div>
      <div class="row"><span class="cap">Range</span><div class="seg grow" id="rdRange">${[['work', 'In to Out'], ['comp', 'Whole sequence']].map(([k, n]) => `<button data-r="${k}" class="${rdState.range === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="row"><span class="cap">File</span><div class="seg grow" id="rdQ">${[['best', 'Best quality'], ['small', 'Smaller file']].map(([k, n]) => `<button data-q="${k}" class="${rdState.quality === k ? 'on' : ''}" title="${n} · ${k === 'best' ? 'Match Source, high bitrate' : 'Match Source, medium bitrate: about half the size'}">${n}</button>`).join('')}</div></div>
      <div class="row"><span class="cap">Name</span><input class="in grow" id="rdTitle" value="${esc(rdState.title)}" placeholder="${esc(rdInfo ? rdInfo.name : 'Name of the sequence')}" spellcheck="false" title="File name · Empty: the name of the sequence"></div>
      <div class="row rd-dir"><span class="cap">Folder</span><span class="grow rd-path" id="rdDir" title="${esc(rdState.dir || 'Next to the project')}">${esc(rdState.dir ? nreqSafeBase(rdState.dir) : 'Next to the project')}</span><button class="b" id="rdPick">${ICON.folder}<span class="lbl">Change</span></button></div>
      ${busy ? `<div class="mk-run"><div class="mk-track"><i id="rdBar" style="width:${rdJob.pct || 0}%"></i></div><span id="rdMsg">${esc(rdJob.msg || 'Getting ready…')}</span><button class="b" id="rdStop">${ICON.x}<span class="lbl">Stop waiting</span></button></div>`
        : `<button class="b main big needs-comp" id="rdGo" title="Render · The active sequence, H.264 MP4 with its sound, by Adobe Media Encoder">${ICON.render}<span class="lbl">Render MP4</span></button>`}
      <div class="rd-note">${ICON.eye}<span>Adobe Media Encoder renders it in the background: you can keep editing. The first time, Media Encoder opens: leave it open.</span></div>
      <div class="bx-hint">Same size and frame rate as the sequence. In to Out: between the In and Out points of the sequence (I and O).</div>
      ${rdLast && !busy ? `<div class="rd-last"><div class="grow"><b>${esc(rdLast.name)}</b><small>${rdLast.mb} MB · ${fmtTime(rdLast.sec)}</small></div><button class="b" id="rdOpen">${ICON.folder}<span class="lbl">Show</span></button><button class="b needs-comp" id="rdImp" title="Import · Puts the MP4 in the project">${ICON.download}<span class="lbl">Import</span></button></div>` : ''}
    </div>`;
    const save = () => store.set('render', rdState);
    $$('[data-r]', v).forEach((b) => b.addEventListener('click', () => { rdState.range = b.dataset.r; save(); render(); }));
    $$('[data-q]', v).forEach((b) => b.addEventListener('click', () => { rdState.quality = b.dataset.q; save(); render(); }));
    const ti = $('#rdTitle', v); ti.addEventListener('keydown', (e) => e.stopPropagation()); ti.addEventListener('input', () => { rdState.title = ti.value; save(); });
    $('#rdPick', v).addEventListener('click', async () => { const r = await host('nt_pickFolder', rdState.dir || ''); if (r.ok) { rdState.dir = r.path; save(); render(); } });
    const go = $('#rdGo', v); if (go) go.addEventListener('click', (e) => runRender(e.currentTarget));
    const st = $('#rdStop', v); if (st) st.addEventListener('click', () => { if (rdJob) rdJob.cancelled = true; });
    const op = $('#rdOpen', v); if (op) op.addEventListener('click', () => openDir(nreq('path').dirname(rdLast.file)));
    const im = $('#rdImp', v); if (im) im.addEventListener('click', (e) => run(e.currentTarget, host('nt_renderImport', rdLast.file), (r) => `“${r.name}” imported`));
    if (NODE && !busy) host('nt_renderInfo').then((i) => { if (!i.ok) return; rdInfo = i; const c = $('#rdComp'); if (c) c.textContent = `${i.name} · ${i.w}×${i.h} · ${Math.round(i.fps * 100) / 100} fps`; const t = $('#rdTitle'); if (t) t.placeholder = i.name; });
  };

  // CAPTIONS: one caption track (Premiere's own captions, styled in Essential Graphics)
  if (PPRO) {
    Captions.render = function (v) {
      const M = MODELS[capState.model], ready = modelReady();
      v.innerHTML = `<div class="drop cap-zone needs-comp" id="capZone" title="Clip to caption · The selected clip with sound. Only the part visible in the timeline is used">${capInfoHTML()}</div>
        <div class="row"><select class="in grow" id="capLang" title="Language · Detect works for most videos. Pick it if words come out wrong">${LANGS.map(([c, n]) => `<option value="${c}" ${capState.lang === c ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="row"><div class="seg" id="capMode"><button data-m="phrase" class="${capState.mode === 'phrase' ? 'on' : ''}" title="Phrases · A few words per caption, cut on punctuation and pauses">${ICON.captions}<span>Phrases</span></button><button data-m="word" class="${capState.mode === 'word' ? 'on' : ''}" title="Word by word · One word at a time, the TikTok style">${ICON.words}<span>Words</span></button><button data-m="letter" class="${capState.mode === 'letter' ? 'on' : ''}" title="Letter by letter · Each caption is typed in, letter after letter, at the speed of the voice">${ICON.text}<span>Letters</span></button></div></div>
        <div class="row"><div class="seg grow" id="capAcc">${Object.entries(MODELS).map(([k, m]) => `<button data-acc="${k}" class="${capState.model === k ? 'on' : ''}" title="${m.name} · ${MODEL_TIP[k]} · ${m.mb} MB${modelReady(k) ? ', downloaded' : ', downloaded once the first time'}">${m.name}</button>`).join('')}</div></div>
        <div class="row" id="capMaxRow" ${capState.mode === 'word' ? 'hidden' : ''}><span class="cap opt-cap">Words</span><input type="range" class="grow" id="capMax" min="2" max="10" value="${capState.max}" title="Words per caption · The most words on screen at once"><span class="num" id="capMaxV">${capState.max}</span></div>
        <button class="b main big needs-comp" id="capGo" title="Auto captions · Listens to the clip and makes a caption track">${ICON.captions}<span class="lbl">Auto captions</span></button>
        <div class="mdl">${NODE ? (ready ? `Speech model ready · ${M.name}` : `First time: downloads the speech model (${M.mb} MB, once)`) : 'Preview mode'} · runs on your computer</div>
        <div class="bx-hint">The captions land on a caption track. Their look: select them, then Essential Graphics (or Properties) › font, size, background, position. Save it as a Track Style to use it again.</div>`;
      $('#capLang', v).addEventListener('change', (e) => { capState.lang = e.target.value; store.set('captions', capState); });
      $('#capLang', v).addEventListener('keydown', (e) => e.stopPropagation());
      $$('#capMode button', v).forEach((b) => b.addEventListener('click', () => { capState.mode = b.dataset.m; store.set('captions', capState); $$('#capMode button', v).forEach((x) => x.classList.toggle('on', x === b)); $('#capMaxRow', v).hidden = capState.mode === 'word'; }));
      $$('#capAcc button', v).forEach((b) => b.addEventListener('click', () => { capState.model = b.dataset.acc; store.set('captions', capState); render(); status(`${MODELS[capState.model].name} · ${tr(MODEL_TIP[capState.model])}`); }));
      $('#capMax', v).addEventListener('input', (e) => { capState.max = Number(e.target.value); $('#capMaxV').textContent = capState.max; store.set('captions', capState); });
      $('#capGo', v).addEventListener('click', (e) => autoCaptions(e.currentTarget));
    };
    Captions.options = function (btn) {
      openPop(btn, `<div class="ph cap">Accuracy</div>${Object.entries(MODELS).map(([k, m]) => opt('model=' + k, m.name, capState.model === k, `${MODEL_TIP[k]} · ${m.mb} MB${modelReady(k) ? ', downloaded' : ''}`, true)).join('')}
        <hr><div class="ph cap">Captions</div>${opt('upper', 'UPPERCASE', capState.upper)}${opt('punct', 'Keep punctuation', capState.punct, 'Off: no commas or periods')}${opt('workArea', 'Work area only', capState.workArea, 'Otherwise the visible part of the clip')}
        <hr><div class="ph cap">Timing</div>${opt('snap', 'Snap to the voice', capState.snap, 'Each caption starts exactly when its first word is heard')}
        <div class="ph row" style="gap:8px"><span class="cap opt-cap" title="Moves every caption earlier or later">Shift</span><input type="range" class="grow" id="capOff" min="-300" max="300" step="10" value="${capState.offset}" title="Shift · Moves every caption earlier (left) or later (right), in milliseconds"><span class="num" id="capOffV">${capState.offset > 0 ? '+' : ''}${capState.offset} ms</span></div>`, (p) => {
        bindOpts(p, capState, () => store.set('captions', capState), () => { if (shown('captions')) render(); });
        const off = $('#capOff', p); off.addEventListener('input', () => { capState.offset = Number(off.value); $('#capOffV', p).textContent = `${capState.offset > 0 ? '+' : ''}${capState.offset} ms`; store.set('captions', capState); });
      });
    };
    // CURVES: no "Read keys" (Premiere doesn't tell which keyframes are selected); where the curve goes is an option
    const cr = Curves.render;
    Curves.render = function (v) {
      cr(v);
      const rd = $('#ceRead', v); if (rd) rd.remove();
      const ap = $('#ceApply', v); if (ap) ap.title = cvState.where === 'playhead' ? 'Apply · On the pair of keyframes around the playhead, in the selected clips' : 'Apply · On every pair of keyframes of the selected clips';
    };
    const co = Curves.options;
    Curves.options = function (btn) {
      const inl = inlineHost; co(btn);
      const p = inl || $('#pop'); if (!p || (!inl && p.hidden)) return;
      p.insertAdjacentHTML('afterbegin', `<div class="ph cap">Apply on</div><div id="oWhere">${opt('where=all', 'Every pair of keyframes', cvState.where !== 'playhead', 'Of the selected clips', true)}${opt('where=playhead', 'The pair around the playhead', cvState.where === 'playhead', 'Of the selected clips', true)}</div><div class="ph" style="color:var(--dim);font-size:10px;padding-top:0">Premiere Pro can’t take a custom ease from a script: the curve is baked, one keyframe per frame. Apply another curve: it replaces the baked one.</div><hr>`);
      bindOpts($('#oWhere', p), cvState, () => store.set('curvesOpt', cvState), () => { if (shown('curves')) { const ap = $('#ceApply'); if (ap) ap.title = cvState.where === 'playhead' ? 'Apply · On the pair of keyframes around the playhead, in the selected clips' : 'Apply · On every pair of keyframes of the selected clips'; } });
    };
    // BOUNCE: baked too; nothing to stack
    const br = Bounce.render;
    Bounce.render = function (v) {
      br(v);
      const st = $('[data-opt="stack"]', v); if (st) st.remove();
      const rm = $('#bxRm', v); if (rm) rm.title = 'Remove the baked keyframes · Back to your own keyframes (the bounces and curves made here go away)';
      const go = $('#bxGo', v); if (go) go.title = isAppear(bxState.kind) ? 'Apply · On the selected clips, at the playhead (or the clip start): baked keyframes, one per frame' : 'Apply · On the selected clips, after their last keyframes: baked keyframes, one per frame';
    };
    // FACE: an image or another clip follows the face (Premiere has no 3D: position, size and tilt)
    Face.render = function (v) {
      const busy = !!fcJob, kind = fcState.kind === 'layer' ? 'layer' : fcState.kind === 'image' ? 'image' : 'text';
      v.innerHTML = `<div class="mk-hero">${ICON.face}<div><b>Follow a face</b><small>Select a video with a face, then click: a text, an image or another clip follows the head, its tilt included. It runs on your computer.</small></div></div>
        <div class="row"><span class="cap">Add</span><div class="seg grow">${[['text', 'Text'], ['image', 'Image'], ['layer', 'A clip']].map(([k2, n]) => `<button data-fk="${k2}" class="${kind === k2 ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        ${kind === 'text' ? `<div class="row"><input class="in grow" id="fcTxt" maxlength="60" value="${esc(fcState.text || '')}" placeholder="Your text" title="The text that follows the face"></div>` : kind === 'image' ? `<div class="row"><button class="b grow" id="fcImg" title="Choose the image (PNG with transparency works best)">${ICON.image}<span class="lbl">${fcState.image ? esc(fcState.image.split(/[\\/]/).pop()) : 'Choose an image'}</span></button></div>` : '<div class="bx-hint">Select the video first, then Ctrl-click (Cmd on Mac) the clip that should follow the face (on a track above).</div>'}
        <div class="row"><span class="cap">Place</span><div class="seg grow">${[['above', 'Above'], ['forehead', 'Forehead'], ['face', 'Face']].map(([k2, n]) => `<button data-fp="${k2}" class="${fcState.place === k2 ? 'on' : ''}" title="${n}">${n}</button>`).join('')}</div></div>
        <div class="row"><span class="cap">Who</span><div class="seg grow">${FC_WHO.map(([k2, n, t]) => `<button data-fw="${k2}" class="${(fcState.who || 'auto') === k2 ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div></div>
        ${opt('sel', 'Only the selected layer', fcState.sel !== false, 'Only the visible part of the layer (between its start and end in the timeline), not the whole video file')}${opt('wa', 'Only the work area', fcState.wa, 'Only between the start and end of the work area (B and N), not the whole clip: much quicker')}
        ${busy ? `<div class="mk-run"><div class="mk-track"><i id="fcBar" style="width:${fcJob.pct || 0}%"></i></div><span id="fcMsg">${esc(fcJob.msg || 'Starting…')}</span><button class="b" id="fcStop">${ICON.x}<span class="lbl">Cancel</span></button></div>`
          : `<button class="b main big needs-comp" id="fcGo" title="Follow the face · On the selected video">${ICON.face}<span class="lbl">Follow the face</span></button>`}
        <div class="bx-hint">Several people: choose who with Auto, Left or Right. The motion goes into the Motion keyframes of the image or clip (one per frame).</div>`;
      const save = () => store.set('face', fcState);
      $$('[data-fk]', v).forEach((b) => b.addEventListener('click', () => { fcState.kind = b.dataset.fk; save(); render(); }));
      $$('[data-fp]', v).forEach((b) => b.addEventListener('click', () => { fcState.place = b.dataset.fp; save(); $$('[data-fp]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      $$('[data-fw]', v).forEach((b) => b.addEventListener('click', () => { fcState.who = b.dataset.fw; save(); $$('[data-fw]', v).forEach((x) => x.classList.toggle('on', x === b)); }));
      bindOpts(v, fcState, save);
      const im = $('#fcImg', v); if (im) im.addEventListener('click', async () => { const r = await host('nt_pickImage'); if (r.ok) { fcState.image = r.path; save(); render(); } });
      const tx = $('#fcTxt', v); if (tx) { tx.addEventListener('keydown', (e) => e.stopPropagation()); tx.addEventListener('input', () => { fcState.text = tx.value; save(); }); }
      const go = $('#fcGo', v); if (go) go.addEventListener('click', (e) => runFace(e.currentTarget));
      const st = $('#fcStop', v); if (st) st.addEventListener('click', () => { if (!fcJob) return; fcJob.cancelled = true; fcJob.procs.forEach((p) => { try { p.kill(); } catch { /* ended */ } }); });
    };
  }
  // the first-run guide, for Premiere Pro
  function PP_GUIDE() {
    return [
      { i: '<i class="logo" style="width:22px;height:17px;margin:0"></i>', h: 'Three pages', p: 'Edit (curves, text, nest, copy and paste style, color matte), AI (captions, beats, mask, voice, bounce, fluid, face) and Utilities (render, paste image, import from a link). A logo with an arrow opens its tool. Hover anything to see what it does.' },
      { i: ICON.search, h: 'Search every action', p: `Press <kbd>${esc(keyLabel(hotkey))}</kbd> while the panel is focused, type a few letters, hit Enter. You can change the shortcut in the ··· menu.` },
      { i: ICON.undo, h: 'Options and undo', p: 'The sliders icon holds each tool’s options. Ctrl/Cmd+Z in Premiere Pro undoes what the panel did.' },
    ];
  }

  // ── EDIT PAGE in Premiere Pro: a text made as a picture when Premiere has no title template
  // (the panel draws it: PNG with transparency, kept in Downloads/uitoolkit)
  function ppTextPng(text, px) {
    const lines = String(text || 'Your text').split(/\r?\n/), cv = document.createElement('canvas'), g = cv.getContext('2d');
    const font = `800 ${px}px Jakarta, Inter, sans-serif`; g.font = font;
    const w = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width)) + px * 0.6), lh = px * 1.15, h = Math.ceil(lines.length * lh + px * 0.4);
    cv.width = Math.max(2, w); cv.height = Math.max(2, h);
    g.font = font; g.fillStyle = '#FFFFFF'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = px * 0.08; g.shadowOffsetY = px * 0.03;
    lines.forEach((l, i) => g.fillText(l, w / 2, px * 0.2 + lh * (i + 0.5)));
    return ppSavePng(cv, 'Texts', String(text).replace(/[^\w\- ]+/g, '').trim().slice(0, 30) || 'text');
  }
  function ppSolidPng(hex, w, h) {
    const cv = document.createElement('canvas'); cv.width = Math.max(2, w || 1920); cv.height = Math.max(2, h || 1080);
    const g = cv.getContext('2d'); g.fillStyle = hex || '#0A0A0A'; g.fillRect(0, 0, cv.width, cv.height);
    return ppSavePng(cv, 'Color mattes', 'matte ' + String(hex || '').replace('#', ''));
  }
  function ppSavePng(cv, sub, name) {
    const fs = nreq('fs'), path = nreq('path'), dir = path.join(downloadsDir(), sub);
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${name}_${stamp()}.png`);
    fs.writeFileSync(f, Buffer.from(cv.toDataURL('image/png').split(',')[1], 'base64'));
    return { file: f, w: cv.width, h: cv.height };
  }
  const ppHex = (c) => (Array.isArray(c) ? '#' + c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('') : '#0A0A0A');
  // the host calls of the Edit page that need the panel's help (text without template, text on a face)
  // ═════════════ TEXT ANIMATIONS (Premiere Pro): a script can't reach the letters inside a text, so each selected clip
  // moves as one block (Motion, Opacity, Gaussian Blur), baked one keyframe per frame. Clips that start together
  // play one after the other (left to right, or the order picked), like the letters in After Effects.
  const ppOnly = () => typeof RSV === 'undefined' || !RSV;
  const ppLerp = (x, y, k) => (Array.isArray(x) ? x.map((v, i) => v + ((y[i] !== undefined ? y[i] : v) - v) * k) : x + (y - x) * k);
  function ppValAt(P, kt) {
    if (!P) return null;
    const K = P.keys || []; if (!K.length) return P.v;
    if (kt <= K[0][0]) return K[0][1]; if (kt >= K[K.length - 1][0]) return K[K.length - 1][1];
    for (let i = 1; i < K.length; i++) if (kt <= K[i][0]) { const d = K[i][0] - K[i - 1][0]; return ppLerp(K[i - 1][1], K[i][1], d > 0 ? (kt - K[i - 1][0]) / d : 1); }
    return P.v;
  }
  const PP_TA_PROPS = [['pos', { motion: 0 }], ['sc', { motion: 1 }], ['rot', { motion: 4 }], ['op', { ci: 'opCi', pi: 0 }], ['blur', { ci: 'blurCi', pi: 0 }]];
  const ppTaWhere = (c, w) => (w.motion !== undefined ? { motion: w.motion } : c[w.ci] >= 0 ? { ci: c[w.ci], pi: w.pi } : null);
  async function ppTextAnim(o, host0) {
    const parts = o.parts || [], used = {};
    parts.forEach((pt) => Object.keys(pt.props || {}).forEach((k) => { if (pt.props[k] !== undefined && pt.props[k] !== null) used[k] = true; }));
    const info = await host0('nt_ppTaInfo', { blur: !!used.blur });
    if (!info || !info.ok) return info;
    const fps = 1 / (info.fd || 1 / 30), D = Math.max(1, Math.round(o.dur || 18)), em = Math.min(info.w || 1920, info.h || 1080) * 0.075;
    const def = [o.key, o.name, '', o.dir], prm = { st: Number(o.stagger) || 0, order: o.order || 'start', speed: Number(o.speed) || 0.8 };
    const ph = info.ph, list = [], recs = store.get('ppTextAnim', {});
    // when each clip plays: in at the playhead (if it's on the clip) or at its start; out so that it ends at its end
    info.clips.forEach((c) => {
      const kt = (t) => c.inP + (t - c.a) * (c.speed || 1);
      if (o.dir === 'out') c.T0 = ph > c.a && ph + D / fps <= c.b ? ph : Math.max(c.a, c.b - D / fps);
      else if (o.dir === 'loop') c.T0 = c.a;
      else c.T0 = ph >= c.a && ph < c.b ? ph : c.a;
      c.kt = kt; const p0 = ppValAt(c.pos, kt(c.T0)); c.x = Array.isArray(p0) ? p0[0] : 0.5;
    });
    // the clips that start together are the "letters" of one text
    const groups = [];
    info.clips.slice().sort((x, y) => x.T0 - y.T0).forEach((c) => { const g = groups.find((G) => Math.abs(G[0].T0 - c.T0) < 0.5 / fps); if (g) g.push(c); else groups.push([c]); });
    groups.forEach((G) => {
      G.sort((x, y) => x.x - y.x || x.ti - y.ti);
      const N = G.length;
      G.forEach((c, i) => {
        const span = o.dir === 'loop' ? Math.max(1, Math.round((c.b - c.a) * fps)) : D;
        const rest = o.dir === 'in' ? c.T0 + D / fps : c.T0, rec = [];
        PP_TA_PROPS.forEach(([k, w]) => {
          if (!used[k]) return;
          const where = ppTaWhere(c, w), P = c[k]; if (!where || !P) return;
          const base = ppValAt(P, c.kt(rest)); if (base === null || base === undefined) return;
          const keys = [];
          for (let f = 0; f <= span; f++) {
            const t = c.T0 + f / fps; let v = Array.isArray(base) ? base.slice() : base;
            parts.forEach((pt) => {
              const q = (pt.props || {})[k]; if (q === undefined || q === null) return;
              const A = taAmount(def, { ease: pt.ease || 'expo', speed: pt.speed, signed: pt.signed }, prm, f / D, f / fps, i, N) / 100;
              if (k === 'pos') v = [v[0] + q[0] * em / (info.w || 1920) * A, v[1] + q[1] * em / (info.h || 1080) * A];
              else if (k === 'sc' || k === 'op') v = v * (1 + (q / 100 - 1) * A);
              else if (k === 'rot') v += q * A;
              else if (k === 'blur') v += q * em * A;
            });
            keys.push([c.kt(t), v]);
          }
          const k0 = keys[0][0], k1 = keys[keys.length - 1][0], eps = 0.25 / fps;
          list.push({ clip: c.clip, ...where, clear: o.replace ? [-1e6, 1e6] : [k0 - eps, k1 + eps], keys });
          rec.push({ k, k0: k0 - eps, k1: k1 + eps, rest: base });
        });
        recs[c.node] = (o.replace ? [] : (recs[c.node] || [])).concat(rec).slice(-24);
      });
    });
    if (!list.length) return { ok: false, error: 'NO_TEXT' };
    const r = await host0('nt_pSetKeys', list);
    if (!r || !r.ok) return r;
    store.set('ppTextAnim', recs);
    return { ok: true, count: info.clips.length, skipped: 0, errors: [], noBlur: info.noBlur || 0 };
  }
  async function ppTextAnimRemove(host0) {
    const info = await host0('nt_ppTaInfo', {});
    if (!info || !info.ok) return info;
    const recs = store.get('ppTextAnim', {}), list = []; let n = 0;
    info.clips.forEach((c) => {
      const R = recs[c.node]; if (!R || !R.length) return;
      R.forEach((x) => { const w = PP_TA_PROPS.find((p) => p[0] === x.k), where = w && ppTaWhere(c, w[1]); if (where) list.push({ clip: c.clip, ...where, clear: [x.k0, x.k1], keys: [], rest: x.rest }); });
      delete recs[c.node]; n++;
    });
    if (!n) return { ok: false, error: 'NO_TEXT' };
    const r = await host0('nt_pSetKeys', list);
    if (!r || !r.ok) return r;
    store.set('ppTextAnim', recs);
    return { ok: true, count: n };
  }
  // what wasn't kept by an unnest, in words: "name|reason"
  const PP_LOST = { speed: 'speed change', look: 'its own Motion and effects', fx: 'some effects', graphic: 'a graphic made in the timeline' };
  async function ppHostEdit(fn, args, host0) {
    const node = CEP && typeof require === 'function';
    if (fn === 'nt_textAnim' && ppOnly() && CEP) return ppTextAnim(args[0] || {}, host0);
    if (fn === 'nt_textAnimRemove' && ppOnly() && CEP) return ppTextAnimRemove(host0);
    if (fn === 'nt_decompose') {
      const r = await host0(fn, ...args);
      if (r && r.ok && Array.isArray(r.lost)) r.lost = r.lost.map((x) => { const [n, w] = String(x).split('|'); return w && PP_LOST[w] ? `${n} (${tr(PP_LOST[w])})` : n; });
      return r;
    }
    if (fn === 'nt_create' && args[0] === 'text') {
      const r = await host0(fn, ...args);
      if (r && !r.ok && r.error === 'PP_NO_MOGRT' && node) { const p = ppTextPng((args[1] && args[1].text) || 'Your text', Math.round((ctx.h || 1080) / 9)); const q = await host0('nt_importImage', p.file, { w: p.w, h: p.h }); return q && q.ok ? { ok: true, name: tr('Text') } : q; }
      return r;
    }
    if (fn === 'nt_faceApply' && args[0] && args[0].kind === 'text') {
      if (!node) return { ok: true, name: 'Text' };
      const px = 200, p = ppTextPng(args[0].text || 'Your text', px);
      return host0(fn, { ...args[0], kind: 'image', image: p.file, iw: px * 3, ih: p.h });
    }
    return null;
  }

  const VIEWS = { silence: Silence, create: Create, layers: Layers, style: Style, curves: Curves, beat: Beat, captions: Captions, presets: Presets, mine: Pages, tools: Pages, edit: Pages, magic: Pages, utils: Pages, bounce: Bounce, mask: Mask, voice: Voice, render: Render, fluid: Fluid, link: Link, keys: Keys, face: Face };
/*AE-ONLY*/ Object.assign(VIEWS, { textanim: TextAnim, relight: Relight });

  Object.assign(VIEWS, { head: Head, scenes: Scenes, organize: Organize, presets: FfxView });

  // ═════════════ COMMAND PALETTE (universal search, custom shortcut)
  const DEFAULT_KEY = { key: 'K', code: 'KeyK', ctrl: !IS_MAC, meta: IS_MAC, shift: false, alt: false };
  let hotkey = store.get('hotkey', DEFAULT_KEY);
  const keyLabel = (k) => [k.ctrl && (IS_MAC ? '⌃' : 'Ctrl'), k.alt && (IS_MAC ? '⌥' : 'Alt'), k.shift && (IS_MAC ? '⇧' : 'Shift'), k.meta && (IS_MAC ? '⌘' : 'Win'), k.key === ' ' ? 'Space' : k.key].filter(Boolean).join(IS_MAC ? '' : '+');
  // After Effects keeps keyboard shortcuts for itself unless the panel asks for them.
  const MAC_CODES = { A: 0, S: 1, D: 2, F: 3, H: 4, G: 5, Z: 6, X: 7, C: 8, V: 9, B: 11, Q: 12, W: 13, E: 14, R: 15, Y: 16, T: 17, 1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, 9: 25, 7: 26, 8: 28, 0: 29, O: 31, U: 32, I: 34, P: 35, L: 37, J: 38, K: 40, N: 45, M: 46, ' ': 49 };
  function registerHotkey() {
    if (!CEP || !window.__adobe_cep__.registerKeyEventsInterest) return;
    const k = hotkey, code = IS_MAC ? MAC_CODES[k.key.toUpperCase()] : (k.key === ' ' ? 32 : k.key.toUpperCase().charCodeAt(0));
    if (code == null) return;
    const ev = { keyCode: code, ctrlKey: !!k.ctrl, altKey: !!k.alt, shiftKey: !!k.shift, metaKey: !!k.meta };
    const more = Object.values(typeof itemKeys === 'object' ? itemKeys : {}).map((x) => { const c = IS_MAC ? MAC_CODES[String(x.key).toUpperCase()] : (/^F\d+$/.test(x.key) ? 111 + Number(x.key.slice(1)) : String(x.key).toUpperCase().charCodeAt(0)); return c == null ? null : { keyCode: c, ctrlKey: !!x.ctrl, altKey: !!x.alt, shiftKey: !!x.shift, metaKey: !!x.meta }; }).filter(Boolean);
    window.__adobe_cep__.registerKeyEventsInterest(JSON.stringify([ev, { keyCode: IS_MAC ? 53 : 27 }, { keyCode: IS_MAC ? 125 : 40 }, { keyCode: IS_MAC ? 126 : 38 }, { keyCode: IS_MAC ? 36 : 13 }].concat(more)));
  }
  const matches = (e, k) => e.key.toUpperCase() === k.key.toUpperCase() && !!e.ctrlKey === !!k.ctrl && !!e.metaKey === !!k.meta && !!e.shiftKey === !!k.shift && !!e.altKey === !!k.alt;

  function commands() {
    const all = commandsAll();
    if (!PPRO) return all;
    const out = all.filter((c) => /^(fit$|fit:fill$|stabilize$|paste:image|create:link|create:text$|create:adjustment$|precomp$|precomp:each$|decomp$|copy$|paste$|paste:fit$|dupcomp$|solid$|mask$|voice$|render$|fluid$|guide$|captions$|bounce:|curve:|beat:|go:|textanim:)/.test(c.id) && c.id !== 'curve:read');
    return out;
  }
  function commandsAll() {
    const c = [];
    c.push({ id: 'paste:image', g: 'Create', n: 'Paste image from the clipboard', i: ICON.image, run: (b) => pasteImage(b) });
    c.push({ id: 'create:link', g: 'Create', n: 'Import from a link', i: ICON.link, run: () => go('link') });
    CREATE.filter(([k]) => k !== 'image' && k !== 'link').forEach(([k, n]) => c.push({ id: 'create:' + k, g: 'Create', n: `New ${n === 'Adjust' ? 'adjustment' : n.toLowerCase()} layer`, i: ICON[k], run: (b) => doCreate(k, b) }));
    ANCHORS.forEach(([x, y, n]) => c.push({ id: `anchor:${x},${y}`, g: 'Anchor', n: `Anchor ${n}`, i: ICON.anchor, run: (b) => doAnchor(x, y, b) }));
    c.push({ id: 'precomp', g: 'Layers', n: 'Precompose', i: ICON.precomp, run: (b) => doPrecomp(b) });
    c.push({ id: 'precomp:each', g: 'Layers', n: 'Precomp each', i: ICON.precompEach, run: (b) => (remember('precomp:each'), precompRun(b, true)) });
    c.push({ id: 'decomp', g: 'Layers', n: 'Decompose precomp', i: ICON.decomp, run: (b) => doDecomp(b) });
    c.push({ id: 'rename:selected', g: 'Layers', n: 'Rename selected layers', i: ICON.rename, run: (b) => doRename(b, 'selected') });
    c.push({ id: 'rename:all', g: 'Layers', n: 'Rename all layers', i: ICON.rename, run: (b) => doRename(b, 'all') });
    c.push({ id: 'copy', g: 'Style', n: 'Copy style', i: ICON.copy, run: (b) => doCopy(b) });
    c.push({ id: 'paste', g: 'Style', n: 'Paste style', i: ICON.paste, run: (b) => doPaste(b) });
    c.push({ id: 'paste:fit', g: 'Style', n: 'Paste style, animation fitted to clip', i: ICON.fit, run: (b) => doPaste(b, 'fit') });
    c.push({ id: 'dupcomp', g: 'Layers', n: 'Duplicate precomp (independent)', i: ICON.dup, run: (b) => doDuplicate(b) });
    c.push({ id: 'invert', g: 'Layers', n: 'Invert sequence order', i: ICON.invert, run: (b) => doInvert(b) });
    c.push({ id: 'solid', g: 'Create', n: 'New solid (pick a color)', i: ICON.solid, run: (bt) => { if (bt) return solidPicker(bt); go('create'); setTimeout(() => solidPicker($('.ct [data-k="solid"]')), 60); } });
    c.push({ id: 'sequence', g: 'Layers', n: 'Sequence selected clips', i: ICON.seq, run: (b) => doSequence(b) });
    c.push({ id: 'mask', g: 'Mask', n: 'Cut out the person (character mask)', i: ICON.mask, run: (b) => runMask(b) });
    c.push({ id: 'voice', g: 'Voice', n: 'Isolate the voice of a clip', i: ICON.voice, run: (b) => runVoice(b) });
    c.push({ id: 'render', g: 'Render', n: 'Render the comp to MP4', i: ICON.render, run: (b) => runRender(b) });
    BOUNCES.forEach(([k, n, t]) => c.push({ id: 'bounce:' + k, g: 'Bounce', n: `Bounce: ${n}`, i: ICON.bounce, run: (b) => { bxState.kind = k; store.set('bounce', bxState); doBounce(b); } }));
    /*AE-ONLY*/ TEXT_ANIMS.forEach(([k, n]) => c.push({ id: 'textanim:' + k, g: 'Text', n: `Text animation: ${n}`, i: ICON.textanim, run: (b) => doTextAnim(b, k) }));
    c.push({ id: 'curve:read', g: 'Curve', n: 'Read keys', i: ICON.eye, run: () => { go('curves'); setTimeout(() => readCurve($('#ceRead')), 60); } });
    c.push({ id: 'curve:invert', g: 'Curve', n: 'Invert the curve (turn it 180°)', i: ICON.swap, run: () => { go('curves'); setTimeout(invertCurve, 60); } });
    c.push({ id: 'beat:find', g: 'Beat', n: 'Find beats in selected layer', i: ICON.beat, run: () => { go('beat'); setTimeout(analyze, 50); } });
    c.push({ id: 'beat:snap', g: 'Beat', n: 'Snap layers to beats', i: ICON.snap, run: (b) => doSnap('snap', b) });
    c.push({ id: 'beat:sequence', g: 'Beat', n: 'Sequence layers on beats', i: ICON.seq, run: (b) => doSnap('sequence', b) });
    c.push({ id: 'beat:cut', g: 'Beat', n: 'Cut selected clips on the beats', i: ICON.cut, run: (b) => doCut(b) });
    c.push({ id: 'captions', g: 'Captions', n: 'Auto captions (speech to text)', i: ICON.captions, run: () => { go('captions'); setTimeout(() => autoCaptions($('#capGo')), 60); } });
    c.push({ id: 'text:selectall', g: 'Text', n: 'Select all text layers', i: ICON.select, run: () => run(null, host('nt_selectText'), (r) => `${plural(r.count, 'text layer')} selected`) });
    c.push({ id: 'text:invert', g: 'Text', n: 'Invert layer order (staircase)', i: ICON.invert, run: (b) => doInvertStack(b) });
    allPresets().forEach((p) => c.push({ id: 'preset:' + p.id, g: 'Preset', n: p.folder ? `${p.name} (${p.folder})` : p.name, i: ICON[pkind(p.kind).i], run: (b) => applyPreset(p, b) }));
    c.push({ id: 'preset:save', g: 'Preset', n: 'Save a preset from the selected layer', i: ICON.presets, run: () => { go('presets'); setTimeout(() => startSave($('#pSave')), 60); } });
    SPLITS.forEach(([k, n]) => c.push({ id: 'split:' + k, g: 'Text', n: `Split text into ${n.toLowerCase()}`, i: ICON.split, run: (b) => doSplit(b, k) }));
    store.get('curves', []).forEach((cv) => c.push({ id: 'curve:' + cv.name, g: 'Curve', n: cv.name, i: ICON.curves, run: (b) => applyCurve(cv.name, cv.b, b) }));
    PRESETS.forEach(([n, b]) => c.push({ id: 'curve:' + n, g: 'Curve', n, i: ICON.curves, run: (bt) => applyCurve(n, b, bt) }));
    tabList().concat(TOOL_KEYS.map((k) => TABS_ALL.find((t) => t[0] === k))).forEach(([k, n]) => c.push({ id: 'go:' + k, g: 'Go to', n, i: ICON[k], run: () => go(k) }));
    c.push({ id: 'fluid', g: 'Fluid', n: 'Make a clip smooth (fluid motion)', i: ICON.fluid, run: (b) => runFluid(b) });
    c.push({ id: 'fit', g: 'Layers', n: 'Fit to comp', i: ICON.fitc, run: (b) => doFit(b, 'fit') });
    c.push({ id: 'fit:fill', g: 'Layers', n: 'Fill the comp', i: ICON.fill, run: (b) => doFit(b, 'fill') });
    c.push({ id: 'stabilize', g: 'Tools', n: 'Stabilize', i: ICON.stabilize, run: (b) => doStabilize(b) });
    return c.filter((x) => x.g === 'Curve');
  }
  function score(q, s) {
    if (!q) return 1;
    s = s.toLowerCase(); q = q.toLowerCase();
    const at = s.indexOf(q);
    if (at === 0) return 100; if (at > 0) return 80 - at;
    let i = 0; for (const ch of s) if (ch === q[i]) i++;
    return i === q.length ? 20 : 0;
  }
  const hl = (s, q) => { if (!q) return esc(s); const at = s.toLowerCase().indexOf(q.toLowerCase()); return at < 0 ? esc(s) : esc(s.slice(0, at)) + `<mark>${esc(s.slice(at, at + q.length))}</mark>` + esc(s.slice(at + q.length)); };
  let palItems = [], palSel = 0, palRecent = 0;
  function openPal() {
    closePop();
    $('#pal').hidden = false; $('#palQ').value = ''; $('#palKey').textContent = keyLabel(hotkey);
    listPal(); setTimeout(() => $('#palQ').focus(), 0);
  }
  const closePal = () => { $('#pal').hidden = true; };
  function listPal() {
    const q = $('#palQ').value.trim();
    const all = commands();
    palItems = all.map((c) => ({ ...c, s: score(q, c.n) + (c.low ? -5 : 0) })).filter((c) => c.s > 0 && (q || !c.low)).sort((a, b) => b.s - a.s).slice(0, 40);
    palRecent = 0;
    if (!q) {
      const rec = store.get('recent', []).map((id) => all.find((c) => c.id === id)).filter(Boolean);
      palItems = [...rec, ...palItems.filter((c) => !rec.includes(c) && !rec.some((r) => r.id === c.id))];
      palRecent = rec.length;
    }
    palSel = 0; drawPal(q);
  }
  function drawPal(q = $('#palQ').value.trim()) {
    const head = (i) => (palRecent && !q ? (i === 0 ? '<div class="pal-h cap">Recent</div>' : i === palRecent ? '<div class="pal-h cap">All actions</div>' : '') : '');
    $('#palList').innerHTML = palItems.length ? palItems.map((c, i) => `${head(i)}<div class="pi ${i === palSel ? 'sel' : ''}" data-i="${i}">${c.i}<span class="nm">${hl(c.n, q)}</span><span class="grp">${c.g}</span></div>`).join('') : '<div class="pal-empty">No action found</div>';
    $$('.pi').forEach((el) => { el.addEventListener('mousemove', () => { if (palSel !== Number(el.dataset.i)) { palSel = Number(el.dataset.i); drawPal(); } }); el.addEventListener('click', () => runPal(Number(el.dataset.i))); });
    $('.pi.sel')?.scrollIntoView({ block: 'nearest' });
  }
  function runPal(i) { const c = palItems[i]; if (!c) return; closePal(); if (!ctx.comp && c.g !== 'Go to' && c.g !== 'Help') return status(ERR.NO_COMP, 'err'); c.run(); }
  $('#palQ').addEventListener('input', listPal);
  $('#palQ').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); palSel = Math.min(palItems.length - 1, palSel + 1); drawPal(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); palSel = Math.max(0, palSel - 1); drawPal(); }
    else if (e.key === 'Enter') { e.preventDefault(); runPal(palSel); }
    else if (e.key === 'Escape') { e.preventDefault(); closePal(); }
  });
  $('#pal').addEventListener('mousedown', (e) => { if (e.target.id === 'pal') closePal(); });

  // global menu: shortcut recorder + about
  let recording = false;
  function openMenu(btn) {
    openPop(btn, `<div class="ph cap">Search shortcut</div>
      <div class="opt" id="mKeyRow"><span class="k">Open the search</span><kbd id="mKey">${esc(keyLabel(hotkey))}</kbd></div>
      <div class="opt" id="mKeyReset"><span class="k" style="color:var(--muted)">Reset to ${esc(keyLabel(DEFAULT_KEY))}</span></div>
      <div class="ph" style="color:var(--dim);font-size:10px;padding-top:0">The shortcut works while the panel is focused.</div>
      <hr><div class="ph cap">Icon size</div>
      <div class="sizes">${[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']].map(([k, n]) => `<button data-size="${k}" class="${uiSize === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <hr><div class="ph cap">Language</div>
      <div class="field" style="padding:0 8px 6px"><select id="mLang" class="lsel">${UI_LANGS.map(([k, n]) => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${WIN === 'main' ? `<hr><div class="ph cap">Edit page</div><div class="sizes" id="mEditUI">${[['classic', 'Classic', 'Curves in their own tab, then every tool in sections (like before 3.0)'], ['grid', 'Grid', 'Logos only: a tool opens as a full page']].map(([k, n, t]) => `<button data-eui="${k}" class="${editUI === k ? 'on' : ''}" title="${n} · ${t}">${n}</button>`).join('')}</div>` : ''}
      ${lookHTML()}
      ${update ? `<hr><div class="opt" id="mUpd"><span class="k"><b style="color:var(--on)">Version ${esc(update.version)} is out</b><small>Click to download it, then run the installer again</small></span><span style="color:var(--dim)">↗</span></div>` : ''}
      <hr><div class="opt" id="mKeys"><span class="k">Shortcuts<small>A key for any logo of the toolkit</small></span></div>
      <div class="opt" id="mGuide"><span class="k">Quick guide</span></div>
      <div class="opt" id="mSite"><span class="k">uitoolkit Labs</span><span style="color:var(--dim)">↗</span></div>
      <div class="ph" style="color:var(--dim);font-size:10px">uitoolkit ${PPRO ? 'for Premiere Pro ' : ''}${VERSION} · free</div>`, (p) => {
      $('#mGuide', p).addEventListener('click', () => { closePop(); showGuide(0); });
      $('#mKeys', p).addEventListener('click', () => { closePop(); go('keys'); });
      bindLook(p);
      $$('[data-eui]', p).forEach((b) => b.addEventListener('click', () => { editUI = b.dataset.eui; store.set('editUI', editUI); clEdit = false; $$('[data-eui]', p).forEach((x) => x.classList.toggle('on', x === b)); if (current === 'curves' && editUI !== 'classic') current = 'edit'; renderTabs(); if (current === 'edit') { pg.open.edit = null; render(); } status(editUI === 'classic' ? 'Edit page: Classic · Curves in their own tab, the tools in sections' : 'Edit page: Grid · logos only', 'done'); }));
      $('#mLang', p).addEventListener('change', (e) => { LANG = e.target.value; store.set('lang', LANG); location.reload(); });
      $$('[data-size]', p).forEach((b) => b.addEventListener('click', () => { setSize(b.dataset.size); $$('[data-size]', p).forEach((x) => x.classList.toggle('on', x === b)); }));
      $('#mUpd', p)?.addEventListener('click', openUpdate);
      $('#mKeyRow', p).addEventListener('click', () => { recording = true; const k = $('#mKey', p); k.textContent = 'Press keys…'; k.classList.add('rec'); });
      $('#mKeyReset', p).addEventListener('click', () => { hotkey = { ...DEFAULT_KEY }; store.set('hotkey', hotkey); registerHotkey(); $('#mKey', p).textContent = keyLabel(hotkey); status(`Search shortcut: ${keyLabel(hotkey)}`); });
      $('#mSite', p).addEventListener('click', () => openURL(SITE));
    });
  }
  document.addEventListener('keydown', (e) => {
    if (recording) {
      e.preventDefault();
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      if (e.key === 'Escape') { recording = false; $('#mKey') && ($('#mKey').textContent = keyLabel(hotkey)); return; }
      const k = { key: e.key.length === 1 ? e.key.toUpperCase() : e.key, code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey };
      if (!k.ctrl && !k.meta && !k.alt && !/^F\d+$/.test(k.key)) { const el = $('#mKey'); if (el) el.textContent = 'Add Ctrl, Alt or ⌘'; return; }
      hotkey = k; store.set('hotkey', k); registerHotkey(); recording = false;
      const el = $('#mKey'); if (el) { el.textContent = keyLabel(k); el.classList.remove('rec'); }
      status(`Search shortcut: ${keyLabel(k)}`);
      return;
    }
    if (matches(e, hotkey)) { e.preventDefault(); if ($('#pal').hidden) openPal(); else closePal(); }
    else if (e.key === 'Escape') { closePop(); closePal(); hideGuide(); }
  });

  // ───────────────────────── look: colors, and an image / GIF / video behind the panel (··· menu)
  const LOOK0 = { bg: '#0A0A0A', text: '#EDEDEF', accent: '#FFFFFF', media: '', mediaUrl: '', opacity: 35, fit: 'cover', size: 100, loop: true, frames: null };
  const cleanPath = (f) => { f = String(f || ''); try { if (/^file:/i.test(f)) { f = f.replace(/^file:(\/\/(localhost)?)?/i, ''); try { f = decodeURIComponent(f); } catch { /* as it is */ } if (!IS_MAC) f = f.replace(/^\/([A-Za-z]:)/, '$1'); } } catch { /* as it is */ } return f; };
  let look = { ...LOOK0, ...store.get('look', {}) };
  look.media = cleanPath(look.media); if (look.frames && look.frames.dir) look.frames.dir = cleanPath(look.frames.dir);
  const THEMES = [];
  const hex2rgb = (h) => { const n = parseInt(String(h).replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mixHex = (a, b, k) => { const x = hex2rgb(a), y = hex2rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
  const lum = (h) => { const [r, g, b] = hex2rgb(h).map((v) => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const rgba = (h, a) => { const [r, g, b] = hex2rgb(h); return `rgba(${r},${g},${b},${a})`; };
  // After Effects' own panel colors (its brightness setting) and its highlight color
  function aeColors() {
    const h = (c) => '#' + [c.red, c.green, c.blue].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
    try {
      const env = JSON.parse(window.__adobe_cep__.getHostEnvironment()), sk = env.appSkinInfo, bg = h(sk.panelBackgroundColor.color);
      const hi = sk.systemHighlightColor ? h(sk.systemHighlightColor) : '#2D8CEB';
      return { bg, text: lum(bg) > 0.5 ? '#1D1D1D' : '#E6E6E6', accent: hi };
    } catch { return { bg: '#232323', text: '#E6E6E6', accent: '#2D8CEB' }; }
  }
  if (CEP && window.__adobe_cep__.addEventListener) { try { window.__adobe_cep__.addEventListener('com.adobe.csxs.events.ThemeColorChanged', () => { if (look.ae) { Object.assign(look, aeColors()); saveLook(); } }); } catch { /* older After Effects */ } }
  function applyLook() {
    if (look.ae) Object.assign(look, aeColors());
    // a colour that isn't #RRGGBB (an app that reports its colours differently, an old setting) never blanks the panel
    const okHex = (h, d) => (/^#[0-9a-f]{6}$/i.test(String(h || '')) ? h : d);
    look.bg = okHex(look.bg, LOOK0.bg); look.text = okHex(look.text, LOOK0.text); look.accent = okHex(look.accent, LOOK0.accent);
    const st = document.documentElement.style, bg = look.bg, tx = look.text, hasMedia = !!(look.mediaUrl || look.media);
    const toward = lum(bg) > 0.5 ? '#000000' : '#FFFFFF'; // surfaces go lighter on dark backgrounds, darker on light ones
    const set = (k, v) => st.setProperty(k, v);
    set('--bg', bg); set('--text', tx); set('--on', look.accent); set('--on-ink', lum(look.accent) > 0.55 ? '#0A0A0A' : '#FFFFFF');
    set('--raise', hasMedia ? rgba(mixHex(bg, toward, 0.05), 0.72) : mixHex(bg, toward, 0.05));
    set('--hover', mixHex(bg, toward, 0.09)); set('--press', mixHex(bg, toward, 0.13));
    set('--line', mixHex(bg, toward, 0.11)); set('--line-2', mixHex(bg, toward, 0.16));
    set('--sunk', hasMedia ? rgba(mixHex(bg, toward, 0.02), 0.75) : mixHex(bg, toward, 0.02)); set('--pop', mixHex(bg, toward, 0.06));
    set('--muted', mixHex(tx, bg, 0.38)); set('--dim', mixHex(tx, bg, 0.58)); set('--mark', look.accent);
    document.body.classList.toggle('has-bg', hasMedia);
    const wrap = $('#bgWrap'); if (!wrap) return;
    const url = look.frames ? 'frames:' + look.frames.dir : (look.mediaUrl || (look.media ? fileUrl(look.media) : ''));
    const cur = $('#bgMedia');
    if (!url) { stopFrames(); wrap.innerHTML = ''; return; }
    if (!cur || cur.dataset.src !== url) {
      stopFrames();
      const vid = !look.frames && /\.(mp4|webm|mov|m4v)$/i.test(look.media || look.mediaName || '');
      wrap.innerHTML = vid ? '<video id="bgMedia" autoplay muted playsinline></video>' : '<img id="bgMedia" alt="">';
      const el = $('#bgMedia'); el.dataset.src = url;
      if (look.frames) playFrames(el);
      else {
        el.src = url;
        el.addEventListener('error', () => {
          if (vid && NODE) return convertBg();
          // an image the panel can't open from its file (Mac): its bytes, then (a GIF) frames played here
          if (NODE && look.media && !el.dataset.blob) {
            try { const ext = (look.media.split('.').pop() || 'png').toLowerCase(), ty = { jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', png: 'image/png' }[ext] || 'image/png'; el.dataset.blob = '1'; el.src = URL.createObjectURL(new Blob([nreq('fs').readFileSync(look.media)], { type: ty })); return; } catch { /* next way */ }
          }
          if (NODE && /\.gif$/i.test(look.media || '')) return convertBg();
          status(vid ? 'This video can’t play in the panel: use a WEBM video or a GIF' : 'Can’t show this image', 'err');
        });
      }
    }
    const el = $('#bgMedia');
    if (el.tagName === 'VIDEO') { el.loop = look.loop !== false; if (el.paused && !el.ended) el.play().catch(() => {}); }
    el.style.opacity = String(look.opacity / 100);
    el.style.objectFit = look.fit === 'contain' ? 'contain' : look.fit === 'fill' ? 'fill' : 'cover';
    el.style.transform = `scale(${(look.size || 100) / 100})`;
  }
  // video the panel can't play (MP4, MOV…): the bundled converter turns it into frames that the panel plays itself
  let frameTimer = 0;
  function stopFrames() { clearInterval(frameTimer); frameTimer = 0; }
  function playFrames(el) {
    const f = look.frames, path = nreq('path'); let i = 0;
    const show = () => { el.src = fileUrl(path.join(f.dir, `f${String(i + 1).padStart(4, '0')}.jpg`)); };
    show();
    frameTimer = setInterval(() => { if (i >= f.count - 1) { if (look.loop === false) return stopFrames(); i = 0; } else i++; show(); }, 1000 / f.fps);
  }
  function convertBg() {
    const bin = binPath('ffmpeg'); if (!bin || !look.media) return status(/\.gif$/i.test(look.media || '') ? 'Can’t show this image' : 'This video can’t play in the panel: use a WEBM video or a GIF', 'err');
    const path = nreq('path'), fs = nreq('fs');
    look.media = cleanPath(look.media);
    if (!fs.existsSync(look.media)) { look.media = ''; look.frames = null; saveLook(); return status('The background file isn’t there anymore: choose it again in the ··· menu', 'err'); }
    let dir = path.join(path.dirname(look.media), 'frames');
    try { const lk = path.join(path.dirname(dataDir()), 'look'); fs.mkdirSync(lk, { recursive: true }); dir = path.join(lk, 'frames'); } catch { /* next to the file */ }
    if (fs.existsSync(dir)) fs.readdirSync(dir).forEach((x) => { try { fs.unlinkSync(path.join(dir, x)); } catch { /* old frame */ } }); else fs.mkdirSync(dir, { recursive: true });
    status(/\.gif$/i.test(look.media) ? 'Preparing the GIF for the panel background…' : 'Preparing the video for the panel background…');
    nreq('child_process').execFile(bin, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-i', look.media, '-t', '20', '-an', '-vf', "fps=24,scale='min(960,iw)':-2", '-q:v', '5', path.join(dir, 'f%04d.jpg')], { windowsHide: true }, (err) => {
      const n = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /\.jpg$/.test(x)).length : 0;
      if (err || !n) return status('Couldn’t read this video: try a WEBM, a GIF or another MP4', 'err');
      try { fs.unlinkSync(look.media); } catch { /* keep it */ }
      look.frames = { dir, count: n, fps: 24 }; look.media = path.join(dir, 'f0001.jpg'); saveLook();
      status(`Video ready · ${(n / 24).toFixed(1)} s${n >= 480 ? ' (the first 20 s)' : ''}`, 'done');
    });
  }
  const fileUrl = (p) => (IS_MAC ? 'file://' : 'file:///') + encodeURI(String(p).replace(/\\/g, '/')).replace(/#/g, '%23');
  const saveLook = () => { const { mediaUrl, ...keep } = look; // eslint-disable-line no-unused-vars
   store.set('look', keep.media ? keep : { ...keep, media: '' }); applyLook(); };
  async function pickMedia() {
    const exts = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'webm', 'mp4', 'mov'];
    if (NODE && window.cep && window.cep.fs) {
      const r = window.cep.fs.showOpenDialog(false, false, 'Image, GIF or video for the panel background', '', exts);
      let f = r && r.data && r.data[0]; if (!f) return;
      // some systems give the file as an address (file://…, %20 for spaces)
      try { const fs0 = nreq('fs'); if (/^file:/i.test(f)) f = cleanPath(f); if (!IS_MAC) f = f.replace(/^\/([A-Za-z]:)/, '$1'); if (!fs0.existsSync(f) && fs0.existsSync(decodeURIComponent(f))) f = decodeURIComponent(f); } catch { /* as given */ }
      try { if (nreq('fs').statSync(f).size > 300e6) return status('This file is too big for a background (300 MB max)', 'err'); } catch { /* checked below */ }
      look.frames = null;
      try { // a copy is kept with the panel's data, so moving the original doesn't break it
        const path = nreq('path'), fs = nreq('fs'), dir = path.join(path.dirname(dataDir()), 'look');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.readdirSync(dir).forEach((x) => { try { const q = path.join(dir, x); if (fs.statSync(q).isDirectory()) { fs.readdirSync(q).forEach((y) => fs.unlinkSync(path.join(q, y))); fs.rmdirSync(q); } else fs.unlinkSync(q); } catch { /* old file */ } });
        const dest = path.join(dir, 'background' + path.extname(f).toLowerCase());
        fs.copyFileSync(f, dest); look.media = dest; look.mediaName = path.basename(f);
      } catch { look.media = f; look.mediaName = f.split(/[\\/]/).pop(); }
      look.mediaUrl = ''; saveLook(); return;
    }
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = exts.map((e) => '.' + e).join(',');
    inp.onchange = () => { const f = inp.files[0]; if (!f) return; if (f.size > 300e6) return status('This file is too big for a background (300 MB max)', 'err'); look.frames = null; look.mediaUrl = URL.createObjectURL(f); look.media = ''; look.mediaName = f.name; applyLook(); store.set('look', { ...look, mediaUrl: '', media: '' }); };
    inp.click();
  }
  const lookHTML = () => `<hr><div class="ph cap">Look</div>
      <div class="themes">${THEMES.map(([n, bg, tx, ac]) => (n === 'After Effects' ? (() => { const a = aeColors(); return `<button data-th="${n}" class="th-ae ${look.ae ? 'on' : ''}" title="After Effects · The same colors as your After Effects, they follow its brightness setting" style="background:${a.bg}"><b style="color:${a.text}">${PPRO ? 'Pr' : 'Ae'}</b></button>`; })() : `<button data-th="${n}" title="${n}" style="background:${bg}"><i style="background:${ac}"></i></button>`)).join('')}</div>
      <div class="lookrow"><label>Background<input type="color" id="lkBg" value="${look.bg}"></label><label>Text<input type="color" id="lkTx" value="${look.text}"></label><label>Accent<input type="color" id="lkAc" value="${look.accent}"></label></div>
      <div class="opt" id="lkMedia"><span class="k">${look.media || look.mediaUrl ? esc(look.mediaName || 'Background') : 'Image, GIF or video in the background'}<small>${look.media || look.mediaUrl ? 'Click to change' : 'PNG, JPG, GIF, MP4 or WEBM · 300 MB max'}</small></span>${look.media || look.mediaUrl ? '<span class="x2" id="lkMediaX" title="Remove">✕</span>' : ''}</div>
      <div id="lkMediaOpts" ${look.media || look.mediaUrl ? '' : 'hidden'}>
        <div class="field row"><span class="k lk-k">Opacity</span><input type="range" class="grow" id="lkOp" min="0" max="100" value="${look.opacity}"><span class="num" id="lkOpV">${look.opacity}</span></div>
        <div class="field row"><span class="k lk-k">Size</span><input type="range" class="grow" id="lkSize" min="25" max="300" step="5" value="${look.size || 100}"><span class="num" id="lkSizeV">${look.size || 100}%</span></div>
        <div class="field row"><span class="k lk-k">Fit</span><div class="seg grow" id="lkFit">${[['cover', 'Fill'], ['contain', 'Fit'], ['fill', 'Stretch']].map(([k, n]) => `<button data-fit="${k}" class="${(look.fit || 'cover') === k ? 'on' : ''}" title="${n} · ${k === 'cover' ? 'Covers the whole panel, edges may be cut' : k === 'contain' ? 'Shows all of it, bands may appear' : 'Stretched to the panel’s shape'}">${n}</button>`).join('')}</div></div>
        ${opt('lkLoop', 'Loop the video', look.loop !== false, 'Off: plays once and stays on the last frame (GIFs loop as they were made)')}
      </div>
      <div class="opt" id="lkReset"><span class="k" style="color:var(--muted)">Back to the original look</span></div>`;
  function bindLook(p) {
    $$('[data-th]', p).forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.th === 'After Effects') { look.ae = true; Object.assign(look, aeColors()); } else { const t = THEMES.find((x) => x[0] === b.dataset.th); look.ae = false; look.bg = t[1]; look.text = t[2]; look.accent = t[3]; }
      saveLook(); $('#lkBg', p).value = look.bg; $('#lkTx', p).value = look.text; $('#lkAc', p).value = look.accent; $$('[data-th]', p).forEach((x) => x.classList.toggle('on', x === b && look.ae));
    }));
    [['#lkBg', 'bg'], ['#lkTx', 'text'], ['#lkAc', 'accent']].forEach(([id, k]) => $(id, p).addEventListener('input', (e) => { look[k] = e.target.value; look.ae = false; saveLook(); }));
    $('#lkMedia', p).addEventListener('click', async (e) => {
      if (e.target.id === 'lkMediaX') { look.media = ''; look.mediaUrl = ''; look.mediaName = ''; look.frames = null; saveLook(); closePop(); return; }
      await pickMedia(); closePop(); $('#btnMenu').click();
    });
    $('#lkOp', p).addEventListener('input', (e) => { look.opacity = Number(e.target.value); $('#lkOpV', p).textContent = look.opacity; saveLook(); });
    $('#lkSize', p).addEventListener('input', (e) => { look.size = Number(e.target.value); $('#lkSizeV', p).textContent = look.size + '%'; saveLook(); });
    $$('#lkFit button', p).forEach((b) => b.addEventListener('click', () => { look.fit = b.dataset.fit; $$('#lkFit button', p).forEach((x) => x.classList.toggle('on', x === b)); saveLook(); }));
    $('[data-opt="lkLoop"]', p).addEventListener('click', (e) => { look.loop = look.loop === false; e.currentTarget.classList.toggle('on', look.loop); const v = $('#bgMedia'); if (v && v.tagName === 'VIDEO') { v.loop = look.loop; if (look.loop && v.ended) v.play(); } if (look.frames && look.loop && !frameTimer) { $('#bgWrap').innerHTML = ''; } saveLook(); });
    $('#lkReset', p).addEventListener('click', () => { look = { ...LOOK0 }; saveLook(); closePop(); status('Original look back'); });
  }


  // ───────────────────────── icon size (Small / Medium / Large)
  let uiSize = store.get('size', 'm');
  function setSize(k) { uiSize = k; store.set('size', k); document.body.classList.remove('sz-s', 'sz-l'); if (k !== 'm') document.body.classList.add('sz-' + k); if (shown('beat') && beat) requestAnimationFrame(drawBeat); }

  // ───────────────────────── update notice: uitoolkit publishes updates/toolkit.json; the panel checks it at launch
  const openURL = (u) => { if (CEP && window.cep && window.cep.util) window.cep.util.openURLInDefaultBrowser(u); else window.open(u, '_blank'); };
  let update = null;
  const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false; } return false; };
  // https.get(options, cb): the form every Node version accepts (After Effects 2019 ships Node 8)
  const httpsGet = (u, headers, cb) => require('https').get(Object.assign(require('url').parse(u), { headers }), cb);
  function getJSON(url) {
    // Node's https first: no CORS rules for the panel. Plain fetch in preview mode.
    if (CEP && typeof require === 'function') {
      return new Promise((resolve, reject) => {
        httpsGet(url, { 'Cache-Control': 'no-cache' }, (res) => {
          if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
          let d = ''; res.setEncoding('utf8'); res.on('data', (c) => { d += c; }); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
    }
    return fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))));
  }
  // A new version is shown big: a window over the panel the first time (once per version), then a bar
  // under the tabs until it's installed. The panel looks every 10 minutes, so people see it soon after it's out.
  const updNotes = (info) => { const n = info['notes_' + LANG] || info.notes || ''; return Array.isArray(n) ? n : String(n).replace(/([.!])\s+/g, '$1\n').split('\n').filter((x) => x.trim()); };
  function showUpdate(info) {
    update = info;
    const b = $('#stUpd'); b.hidden = false; b.textContent = `Update ${info.version}`;
    b.dataset.tip = `Version ${info.version} is out · Click: it installs inside After Effects in a few seconds. Your settings stay.`;
    const hid = store.get('updHide', { v: '', t: 0 }), bar = $('#updBar');
    if (!(hid.v === info.version && Date.now() - hid.t < 12 * 3600e3)) {
      bar.hidden = false;
      bar.innerHTML = `<span class="ub-ic">${ICON.reload}</span><span class="ub-t"><b>uitoolkit ${esc(info.version)} is out</b><small>Your settings stay</small></span><button class="ub-go" id="ubGo">Update</button><button class="ub-x" id="ubX" title="Hide for now">${ICON.x}</button>`;
      $('#ubGo', bar).addEventListener('click', openUpdate);
      $('#ubX', bar).addEventListener('click', () => { store.set('updHide', { v: info.version, t: Date.now() }); bar.hidden = true; });
    }
    if (store.get('updSeen', '') === info.version || !$('#guide').hidden) return;
    store.set('updSeen', info.version);
    const pop = $('#updPop'), notes = updNotes(info).slice(0, 6);
    pop.hidden = false;
    pop.innerHTML = `<div class="guide-box upd-box"><div class="guide-step"><span>Update available</span><span class="upd-v">${esc(localVersion())} → ${esc(info.version)}</span></div>
      <div class="gi upd-gi">${ICON.reload}</div><h3>uitoolkit ${esc(info.version)} is out</h3>
      ${notes.length ? `<ul class="upd-list">${notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p>It installs right here in a few seconds, no restart. Your settings, presets and look stay.</p>
      <div class="guide-nav"><button class="skip" id="upLater">Later</button><button class="b main" id="upGo">Update now</button></div></div>`;
    $('#upLater', pop).addEventListener('click', () => { pop.hidden = true; });
    $('#upGo', pop).addEventListener('click', () => { pop.hidden = true; openUpdate(); });
  }
  // Opens the download page of the right zip (Windows or Mac, normal or 2019–2021 build): the download starts by itself.
  const openUpdateManual = () => { openURL('https://github.com/darkfour124/Uitoolkit'); status('Download the zip from GitHub, close After Effects, then run Install.bat'); };
  // Update in place: the right zip is downloaded, unpacked and copied over the installed panel, then the panel
  // reloads with the new version. No installer, no restart (a restart is only needed when the menu entries change).
  // Anything going wrong falls back on the download page.
  let updating = false;
  function updMsg(t, pct) {
    status(t);
    ['#ubGo', '#upGo', '#stUpd'].forEach((s) => { const b = $(s); if (b) { b.textContent = pct == null ? t.split(' · ')[0] : `${Math.round(pct)}%`; b.disabled = true; } });
  }
  function copyTree(src, dst) {
    const fs = nreq('fs'), path = nreq('path');
    if (!fs.existsSync(dst)) fs.mkdirSync(dst, { recursive: true });
    fs.readdirSync(src).forEach((n) => {
      const a = path.join(src, n), b = path.join(dst, n);
      if (fs.statSync(a).isDirectory()) copyTree(a, b);
      else { try { fs.copyFileSync(a, b); } catch (e) { const old = b + '.old' + Date.now(); fs.renameSync(b, old); fs.copyFileSync(a, b); try { fs.unlinkSync(old); } catch { /* in use: removed next time */ } } }
    });
  }
  function rmTree(d) { const fs = nreq('fs'), path = nreq('path'); try { fs.readdirSync(d).forEach((n) => { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) rmTree(p); else fs.unlinkSync(p); }); fs.rmdirSync(d); } catch { /* temp folder */ } }
  function runCmd(cmd, args) { return new Promise((res, rej) => nreq('child_process').execFile(cmd, args, { windowsHide: true, maxBuffer: 1 << 24 }, (e, o, er) => (e ? rej(new Error(String(er || e.message).trim().split('\n').filter((x) => x.trim() && !/^\s*(frame=|size=|Press \[q\])/.test(x)).slice(-2).join(' · '))) : res()))); }
  function mkdirp(d) { const fs = nreq('fs'), path = nreq('path'); if (fs.existsSync(d)) return; mkdirp(path.dirname(d)); fs.mkdirSync(d, { recursive: true }); }
  // Unzips with Node alone (no PowerShell, no outside program that an antivirus or a company policy can stop)
  function unzipTo(zipFile, outDir) {
    const fs = nreq('fs'), path = nreq('path'), zlib = nreq('zlib'), b = fs.readFileSync(zipFile);
    let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
    if (e < 0) throw new Error('the download isn’t a zip');
    let p = b.readUInt32LE(e + 16), n = b.readUInt16LE(e + 10);
    const root = path.resolve(outDir); mkdirp(root);
    while (n-- > 0) {
      if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('the zip is damaged');
      const method = b.readUInt16LE(p + 10), csize = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), loc = b.readUInt32LE(p + 42);
      const name = b.toString('utf8', p + 46, p + 46 + nl).replace(/\\/g, '/');
      p += 46 + nl + xl + cl;
      const target = path.resolve(root, name);
      if (target !== root && target.indexOf(root + path.sep) !== 0) continue; // never outside the folder
      if (name.endsWith('/')) { mkdirp(target); continue; }
      const start = loc + 30 + b.readUInt16LE(loc + 26) + b.readUInt16LE(loc + 28), raw = b.slice(start, start + csize);
      mkdirp(path.dirname(target));
      fs.writeFileSync(target, method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : (() => { throw new Error('zip method ' + method); })());
    }
  }
  async function unzipAny(zip, out) {
    try { return unzipTo(zip, out); } catch (e) {
      if (IS_MAC) return runCmd('/usr/bin/ditto', ['-x', '-k', zip, out]);
      try { mkdirp(out); return await runCmd((process.env.SystemRoot || 'C:\\Windows') + '\\System32\\tar.exe', ['-xf', zip, '-C', out]); } catch { /* older Windows */ }
      return runCmd('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${out.replace(/'/g, "''")}' -Force`]);
    }
  }
  function updLog(t) { try { nreq('fs').appendFileSync(nreq('path').join(dataDir(), 'update-log.txt'), `${new Date().toISOString()} ${VERSION} ${t}\n`); } catch { /* best effort */ } }
  async function openUpdate() {
    if (!NODE || !update) return openUpdateManual();
    if (updating) return; updating = true;
    const fs = nreq('fs'), path = nreq('path'), os = nreq('os');
    const name = `uitoolkit_${PPRO ? 'Premiere_' : ''}${IS_MAC ? 'Mac' : 'Windows'}${LEGACY ? '_Legacy' : ''}`, tmp = path.join(os.tmpdir(), `uitoolkit_update_${Date.now()}`);
    try {
      fs.mkdirSync(tmp, { recursive: true });
      const zip = path.join(tmp, 'update.zip');
      updMsg(`Downloading uitoolkit ${update.version}…`, 0);
      const zipUrl = `https://codeload.github.com/darkfour124/Uitoolkit/zip/refs/heads/main?t=${Date.now()}`;
      updLog('download ' + zipUrl);
      await downloadAny(zipUrl, zip, (g) => updMsg(`Downloading uitoolkit ${update.version} · ${Math.round(g / 1e6)} MB`), {}, 0);
      updMsg('Installing the update…');
      const out = path.join(tmp, 'x');
      await unzipAny(zip, out);
      // the panel folder inside the zip, wherever it sits
      const find = (d, depth) => { if (fs.existsSync(path.join(d, 'CSXS', 'manifest.xml')) && fs.existsSync(path.join(d, 'js', 'app.js'))) return d; if (depth > 2) return null; for (const n of fs.readdirSync(d)) { const s = path.join(d, n); if (fs.statSync(s).isDirectory()) { const r = find(s, depth + 1); if (r) return r; } } return null; };
      const src = find(out, 0);
      if (!src) throw new Error('the download is incomplete');
      const dest = extDir();
      updLog('copy ' + src + ' -> ' + dest);
      copyTree(src, dest);
      updLog('done ' + update.version);
      if (IS_MAC) { try { await runCmd('/bin/chmod', ['-R', '+x', path.join(dest, 'bin', 'mac')]); await runCmd('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', dest]); } catch { /* binPath fixes it on first use */ } }
      rmTree(tmp);
      updMsg(`Updated to ${update.version} · reloading…`);
      const hostFile = path.join(dest, 'jsx', 'host.jsx').replace(/\\/g, '/');
      try { window.__adobe_cep__.evalScript(`$.evalFile(File(${JSON.stringify(hostFile)}))`, () => {}); } catch { /* reloaded with the panel next launch */ }
      store.set('justUpdated', update.version);
      setTimeout(() => location.reload(), 900);
    } catch (e) {
      rmTree(tmp); updating = false;
      updLog('failed: ' + (e && e.message));
      ['#ubGo', '#upGo', '#stUpd'].forEach((s) => { const b = $(s); if (b) { b.disabled = false; b.textContent = s === '#stUpd' ? `Update ${update.version}` : 'Update'; } });
      const perm = /EPERM|EACCES|EBUSY/.test(e.message);
      status(`Couldn’t update here (${e.message})${perm ? ' · Close After Effects and run the installer from the zip' : ''} · Opening the download page`, 'err');
      setTimeout(openUpdateManual, 4000);
    }
  }
  // Updates come from the GitHub repository. version.json in the panel folder holds the installed version.
  const UPD_REPO = 'darkfour124/Uitoolkit';
  const localVersion = () => { try { return JSON.parse(nreq('fs').readFileSync(nreq('path').join(extDir(), 'version.json'), 'utf8').replace(/^\uFEFF/, '')).version || VERSION; } catch { return VERSION; } };
  async function checkUpdate() {
    if (!NODE) return;
    try {
      const info = await getJSON(`https://raw.githubusercontent.com/${UPD_REPO}/main/com.uitoolkit.curves/version.json?t=${Date.now()}`);
      if (info && info.version && newer(info.version, localVersion())) showUpdate(info);
    } catch { /* offline or not uploaded yet: next try in 10 minutes */ }
  }

  // ───────────────────────── rating: after 1 h of real use, then 24 h after each "Later", until a rating is sent.
  // Sent to the uitoolkit database: the stars, the comment if any, the app, version, system, language and a random
  // id made by this panel (one rating per install). Nothing personal. A higher rate_round in the update file asks again.
  const RATE_URL = 'https://ozfioedltfbhbqmyfajg.supabase.co/rest/v1/ratings', RATE_KEY = 'sb_publishable_SmyUIWC0igBbgfFS9t8NmA__7OtlNAG';
  const RATE_APP = typeof RSV !== 'undefined' && RSV ? 'resolve' : typeof PPRO !== 'undefined' && PPRO ? 'premiere' : 'ae';
  const RATE_FIRST = 3600, RATE_AGAIN = 24 * 3600e3;
  const STAR = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>';
  let rateAct = 0;
  document.body.insertAdjacentHTML('beforeend', '<div class="rate-card" id="rateCard" role="dialog" aria-label="Rating" hidden></div>');
  const rateS = () => ({ used: 0, next: 0, done: 0, iid: '', pending: null, ...store.get('rate_' + RATE_APP, {}) });
  const rateSave = (r) => store.set('rate_' + RATE_APP, r);
  const rateRound = () => { const i = (store.get('updCheck', {}) || {}).info, n = Number(i && i.rate_round); return n >= 1 ? Math.floor(n) : 1; };
  const uuid4 = () => { const b = new Uint8Array(16); crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = Array.from(b, (x) => (x < 16 ? '0' : '') + x.toString(16)).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
  function ratePost(body) {
    const data = JSON.stringify(body), headers = { apikey: RATE_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
    if (CEP && typeof require === 'function') {
      return new Promise((resolve, reject) => {
        const o = Object.assign(require('url').parse(RATE_URL), { method: 'POST', headers: { ...headers, 'Content-Length': require('buffer').Buffer.byteLength(data) } });
        const rq = require('https').request(o, (res) => { res.resume(); if (res.statusCode < 300 || res.statusCode === 409) resolve(); else reject(new Error('HTTP ' + res.statusCode)); });
        rq.on('error', reject); rq.setTimeout(15000, () => rq.destroy(new Error('timeout'))); rq.end(data);
      });
    }
    return fetch(RATE_URL, { method: 'POST', headers, body: data }).then((r) => (r.ok || r.status === 409 ? 0 : Promise.reject(new Error('HTTP ' + r.status))));
  }
  async function rateFlush() { const r = rateS(); if (!r.pending) return; try { await ratePost(r.pending); const r2 = rateS(); r2.pending = null; rateSave(r2); } catch { /* offline: next launch */ } }
  function rateTick() {
    if (PPRO) return; // ratings: After Effects only
    const r = rateS(), active = Date.now() - rateAct < 60e3;
    if (active && r.used < RATE_FIRST) { r.used = Math.min(RATE_FIRST, (r.used || 0) + 30); rateSave(r); }
    if (r.done >= rateRound() || r.used < RATE_FIRST || Date.now() < r.next || !active) return;
    if (!$('#rateCard').hidden || document.querySelector('.busy, .guide:not([hidden]), #pal:not([hidden]), #pop:not([hidden])')) return; // never over a tool at work
    showRate();
  }
  function showRate() {
    const c = $('#rateCard'); let stars = 0;
    c.innerHTML = `<button class="rc-x" id="rcX" title="Later">${ICON.x}</button><b class="rc-h">Do you like uitoolkit?</b><small class="rc-p">Rate it: it helps a lot to make it better</small>
      <div class="rc-stars" id="rcStars">${[1, 2, 3, 4, 5].map((n) => `<button data-n="${n}" title="${n === 1 ? '1 star' : n + ' stars'}">${STAR}</button>`).join('')}</div>
      <textarea id="rcText" maxlength="1000" rows="2" placeholder="A comment? (optional)" hidden></textarea>
      <div class="rc-nav"><button class="skip" id="rcLater">Later</button><button class="b main" id="rcSend" disabled>Send</button></div>`;
    const paint = (k) => $$('#rcStars button', c).forEach((b) => b.classList.toggle('on', Number(b.dataset.n) <= k));
    $$('#rcStars button', c).forEach((b) => {
      b.addEventListener('mouseenter', () => paint(Number(b.dataset.n)));
      b.addEventListener('click', () => { stars = Number(b.dataset.n); paint(stars); $('#rcText', c).hidden = false; $('#rcSend', c).disabled = false; });
    });
    $('#rcStars', c).addEventListener('mouseleave', () => paint(stars));
    const later = () => { const r = rateS(); r.next = Date.now() + RATE_AGAIN; rateSave(r); c.hidden = true; };
    $('#rcLater', c).addEventListener('click', later); $('#rcX', c).addEventListener('click', later);
    const t = $('#rcText', c); t.addEventListener('keydown', (e) => e.stopPropagation());
    $('#rcSend', c).addEventListener('click', async () => {
      if (!stars) return;
      const r = rateS(), round = rateRound(); if (!r.iid) r.iid = uuid4();
      r.done = round; r.pending = { stars, comment: t.value.trim().slice(0, 1000) || null, app: RATE_APP, version: VERSION, os: IS_MAC ? 'mac' : 'win', lang: String(LANG).slice(0, 10), round, iid: r.iid };
      rateSave(r); c.hidden = true;
      try { await ratePost(r.pending); const r2 = rateS(); r2.pending = null; rateSave(r2); status('Thank you! Your rating was sent', 'done'); }
      catch { status('Thank you! It will be sent as soon as you’re online', 'done'); }
    });
    c.hidden = false;
  }


  // ───────────────────────── error reports: "Send the error to Nothigra"
  // Only when the person clicks Send. Sent to the uitoolkit database (table error_reports, read only by uitoolkit Labs):
  // the error, the tool, the app and toolkit versions, the system and language, an optional note and a random id of
  // this install. User names in file paths are taken out. Nothing is sent by itself.
  const SB_REST = 'https://ozfioedltfbhbqmyfajg.supabase.co/rest/v1/';
  const APP_NAME = RATE_APP === 'resolve' ? 'DaVinci Resolve' : RATE_APP === 'premiere' ? 'Premiere Pro' : 'After Effects';
  const anon = (s) => String(s == null ? '' : s).replace(/([\\/](?:Users|home|Documents and Settings)[\\/])[^\\/\n"']+/gi, '$1<user>').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>');
  function sbPost(table, body) {
    return Promise.resolve(); // nothing is sent anywhere
    const url = SB_REST + table, data = JSON.stringify(body), headers = { apikey: RATE_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
    if (CEP && typeof require === 'function') {
      return new Promise((resolve, reject) => {
        const o = Object.assign(require('url').parse(url), { method: 'POST', headers: { ...headers, 'Content-Length': require('buffer').Buffer.byteLength(data) } });
        const rq = require('https').request(o, (res) => { res.resume(); if (res.statusCode < 300) resolve(); else reject(new Error('HTTP ' + res.statusCode)); });
        rq.on('error', reject); rq.setTimeout(15000, () => rq.destroy(new Error('timeout'))); rq.end(data);
      });
    }
    return fetch(url, { method: 'POST', headers, body: data }).then((r) => (r.ok ? 0 : Promise.reject(new Error('HTTP ' + r.status))));
  }
  function hostVersion() {
    try { if (RATE_APP === 'resolve') return String((ctx && ctx.rv && ctx.rv.ver) || '').slice(0, 40) || null; return String(JSON.parse(window.__adobe_cep__.getHostEnvironment()).appVersion || '').slice(0, 40) || null; } catch { return null; }
  }
  const errIid = () => { let i = store.get('errIid', ''); if (!i) { i = uuid4(); store.set('errIid', i); } return i; };
  const toolNow = () => String(lastBtnLabel || (typeof current !== 'undefined' ? current : '') || '').slice(0, 80);
  function errBody(o, note) {
    return { kind: o.kind || 'error', app: RATE_APP, version: VERSION, host_version: hostVersion(), os: IS_MAC ? 'mac' : 'win', lang: String(LANG).slice(0, 10), tool: anon(o.tool || toolNow()).slice(0, 80) || null,
      message: anon(o.message).slice(0, 2000) || 'unknown', details: o.details ? anon(o.details).slice(0, 4000) : null, note: note ? anon(note).slice(0, 1000) : null, iid: errIid() };
  }
  async function errFlush() { // reports written while offline
    const L = store.get('errPending', []); if (!L.length) return;
    const left = []; for (const b of L) { try { await sbPost('error_reports', b); } catch { left.push(b); } }
    store.set('errPending', left.slice(-5));
  }
  document.body.insertAdjacentHTML('beforeend', '<div class="rate-card err-card" id="errCard" role="dialog" aria-label="Error" hidden></div>');
  let errAuto = 0; const errSent = new Set();
  // o: { kind: 'error' | 'crash', message, details, tool, title, auto }
  function offerReport(o) {
    return; // error reports are switched off
    const key = (o.kind || 'error') + ':' + String(o.message).slice(0, 200);
    if (o.auto) { if (errSent.has(key) || errAuto >= 3 || WIN !== 'main') return; errAuto++; }
    errSent.add(key);
    const c = $('#errCard'), rc = $('#rateCard'); if (rc) rc.hidden = true;
    const title = o.title || 'Something went wrong';
    c.innerHTML = `<button class="rc-x" id="ecX" title="No thanks">${ICON.x}</button><b class="rc-h">${esc(title)}</b>
      <div class="ec-msg">${esc(String(o.message).slice(0, 300))}</div>
      <textarea id="ecText" maxlength="1000" rows="2" placeholder="${esc(tr('What were you doing? (optional)'))}"></textarea>
      <small class="rc-p">Sent: the error, the tool, the app and toolkit versions, your system and language. Nothing personal.</small>
      <div class="rc-nav"><button class="skip" id="ecNo">No thanks</button><button class="b main" id="ecSend">Send the error to Nothigra</button></div>`;
    const close = () => { c.hidden = true; };
    $('#ecNo', c).addEventListener('click', close); $('#ecX', c).addEventListener('click', close);
    const t = $('#ecText', c); t.addEventListener('keydown', (e) => e.stopPropagation());
    $('#ecSend', c).addEventListener('click', async () => {
      const body = errBody(o, t.value.trim()); close();
      try { await sbPost('error_reports', body); status('Thank you! The error was sent to Nothigra', 'done'); }
      catch { const L = store.get('errPending', []); L.push(body); store.set('errPending', L.slice(-5)); status('Thank you! It will be sent as soon as you’re online', 'done'); }
    });
    c.hidden = false;
  }
  // an action the app is doing for the toolkit: if the app closes in the middle (a crash), the next launch says so
  function actMark(fn) { try { if (WIN !== 'main') return; if (fn) store.set('busyAct', { fn, tool: toolNow(), t: Date.now(), v: VERSION }); else store.set('busyAct', null); } catch { /* read-only disk */ } }
  function crashCheck() {
    const b = store.get('busyAct', null); if (!b) return;
    store.set('busyAct', null);
    if (!b.t || Date.now() - b.t > 14 * 864e5) return;
    const tool = b.tool || String(b.fn || '').replace(/^nt_/, '');
    offerReport({ kind: 'crash', auto: true, tool, message: `${APP_NAME} closed while the toolkit was doing “${tool}”`, details: `fn ${b.fn} · toolkit ${b.v} · ${new Date(b.t).toISOString()}`,
      title: `${APP_NAME} closed during “${tool}” last time` });
  }
  // a host answer that isn't one of the toolkit's own messages: a real bug
  const NOT_BUGS = /^(CANCELLED|NO_[A-Z_]+|RV_BRIDGE|RV_TIMEOUT|RV_FREE_LOCK|RV_WRITE|UNDO_CHANGED|PP_UNDO|NOTHING_SELECTED|WA_OUTSIDE)$/;
  function maybeReport(r) {
    if (!r) return offerReport({ auto: true, message: `${APP_NAME} didn’t answer the toolkit`, details: 'fn ' + lastFn + ' · before: ' + recentFns.slice(0, -1).join(', ') + (lastDbg ? ' · seen: ' + JSON.stringify(lastDbg).slice(0, 3000) : '') });
    const e = String(r.error || ''); if (!e || (ERR[e] && !r.dbg) || NOT_BUGS.test(e)) return;
    offerReport({ auto: true, message: e, details: 'fn ' + lastFn + ' · before: ' + recentFns.slice(0, -1).join(', ') + (lastDbg ? ' · seen: ' + JSON.stringify(lastDbg).slice(0, 3000) : '') });
  }

  // ───────────────────────── first-run guide (3 steps, shown once)
  const GUIDE = () => PPRO ? PP_GUIDE() : [
    { i: '<i class="logo" style="width:22px;height:17px;margin:0"></i>', h: 'A panel that fits its window', p: 'In a tall window, Create holds everything for layers. In a small one, Layers and Copy style get their own tabs. Hover anything to see what it does.' },
    { i: ICON.search, h: 'Search every action', p: `Press <kbd>${esc(keyLabel(hotkey))}</kbd> while the panel is focused, type a few letters, hit Enter. You can change the shortcut in the ··· menu.` },
    { i: ICON.undo, h: 'Options and undo', p: 'The sliders icon holds each tool’s options. After every action, <b style="color:var(--text)">Undo</b> appears at the bottom, and Ctrl/Cmd+Z works as usual.' },
  ];
  let guideAt = -1;
  function showGuide(i) {
    const steps = GUIDE(), st = steps[i], g = $('#guide');
    guideAt = i; g.hidden = false;
    g.innerHTML = `<div class="guide-box"><div class="guide-step"><span>${i + 1} / ${steps.length}</span><span class="guide-dots">${steps.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</span></div>
      <div class="gi">${st.i}</div><h3>${st.h}</h3><p>${st.p}</p>
      <div class="guide-nav"><button class="skip" id="gSkip">${i === steps.length - 1 ? '' : 'Skip'}</button><button class="b main" id="gNext">${i === steps.length - 1 ? 'Start' : 'Next'}</button></div></div>`;
    $('#gSkip', g).addEventListener('click', hideGuide);
    $('#gNext', g).addEventListener('click', () => (i < steps.length - 1 ? showGuide(i + 1) : hideGuide()));
    setTimeout(() => $('#gNext', g)?.focus(), 0);
  }
  function hideGuide() { if (guideAt < 0) return; guideAt = -1; $('#guide').hidden = true; store.set('guided', true); }
  $('#guide').addEventListener('mousedown', (e) => { if (e.target.id === 'guide') hideGuide(); });

  // ───────────────────────── tooltips: "Name · tip" titles become a small card (native titles are slow and plain)
  const tip = $('#tip');
  let tipEl = null, tipTimer = 0;
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[title],[data-tip]');
    if (el === tipEl) return;
    clearTimeout(tipTimer); tip.classList.remove('show'); tipEl = el;
    if (!el) return;
    if (el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
    tipTimer = setTimeout(() => {
      if (!document.contains(el) || !$('#pal').hidden) return;
      const [h, ...rest] = trTip(el.dataset.tip).split(' · ');
      tip.innerHTML = `<b>${esc(h)}</b>${rest.length ? `<small>${esc(rest.join(' · '))}</small>` : ''}`;
      const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      let x = Math.min(innerWidth - tw - 4, Math.max(4, r.left + r.width / 2 - tw / 2));
      let y = r.bottom + 6; if (y + th > innerHeight - 4) y = r.top - th - 6;
      tip.style.left = `${x}px`; tip.style.top = `${Math.max(4, y)}px`; tip.classList.add('show');
    }, 550);
  });
  document.addEventListener('mousedown', () => { clearTimeout(tipTimer); tip.classList.remove('show'); });
  document.addEventListener('mouseleave', () => { clearTimeout(tipTimer); tip.classList.remove('show'); tipEl = null; });

  // ───────────────────────── preview mode (outside After Effects)
  function MOCK(fn, args) {
    if (fn === 'nt_ffxApply') return { ok: true, layers: 2, failed: 0, undo: 'Preset', fp: 'mock' };
    if (fn === 'nt_ffxPreview') return { ok: false, error: 'PRESET_FAILED' };
    if (fn === 'nt_ffxSource') return { ok: false, error: 'NO_COMP' };
    if (fn === 'nt_collectInfo') return { ok: true, project: 'Promo reel', items: [{ id: '1', name: 'Interview.mp4', path: 'D:\\Footage\\Interview.mp4', ext: 'mp4', used: true, size: 2.4e9 }, { id: '2', name: 'B-roll.mov', path: 'D:\\Footage\\B-roll.mov', ext: 'mov', used: true, size: 1.1e9 }, { id: '3', name: 'Music.mp3', path: 'D:\\Audio\\Music.mp3', ext: 'mp3', used: true, size: 9.4e6 }, { id: '4', name: 'Logo.png', path: 'D:\\Design\\Logo.png', ext: 'png', used: false, size: 420e3 }, { id: '6', name: 'Old take.mp4', path: 'D:\\Footage\\Old take.mp4', ext: 'mp4', used: false, size: 860e6 }] };
    if (fn === 'nt_collectRelink' || fn === 'nt_collectSave') return { ok: true, relinked: ((args[0] || {}).items || []).length, undo: 'Collect files', fp: 'mock' };
    if (fn === 'nt_textAnim') return { ok: true, count: 1, skipped: 0, errors: [] };
    if (fn === 'nt_textAnimRemove') return { ok: true, count: 1 };
    if (fn === 'nt_relightInfo' || fn === 'nt_relightAdd') {
      const M = (window.__rlMock = window.__rlMock || [{ index: 1, n: 1, name: 'uitoolkit Light 1 · Character', x: 640, y: 280, radius: 720, soft: 70, intensity: 70, color: [1, 0.82, 0.63], mode: 'natural' }]);
      let light = null;
      if (fn === 'nt_relightAdd') { const a = args[0]; light = { index: M.length + 1, n: M.length + 1, name: `uitoolkit Light ${M.length + 1} · Character`, x: a.x != null ? a.x : 1300, y: a.y != null ? a.y : 360, radius: 600, soft: a.soft, intensity: a.intensity, color: a.color, mode: a.mode }; M.push(light); }
      return { ok: true, w: 1920, h: 1080, time: 2, target: { index: 9, name: 'Character' }, lights: M.map((x) => ({ ...x })), light };
    }
    if (fn === 'nt_relightSet') { const M = window.__rlMock || []; const L = M.find((x) => x.index === args[0].light); if (L) Object.assign(L, args[0]); return { ok: true }; }
    if (fn === 'nt_relightRemove') { window.__rlMock = (window.__rlMock || []).filter((x) => x.index !== args[0].light); return { ok: true }; }
    if (fn === 'nt_relightFrame') return { ok: true, w: 1920, h: 1080 };
    if (fn === 'nt_relightKey') { const L = (window.__rlMock || []).find((x) => x.index === args[0].light); if (!L) return { ok: false, error: 'RELIGHT_GONE' }; const k = args[0].key; L.at = L.at || {}; L.keys = L.keys || {}; L.at[k] = !L.at[k]; L.keys[k] = (L.keys[k] || 0) + (L.at[k] ? 1 : -1); return { ok: true, on: L.at[k], count: L.keys[k] }; }
    if (fn === 'nt_renderInfo') return { ok: true, name: 'Edit_Final', w: 1080, h: 1920, fps: 30, dur: 12, was: 0, wad: 12, dsf: 0, audio: true, project: '', dirty: false, ver: '25.0', app: '', same: 1 };
    if (fn === 'nt_voiceLevels') return { ok: true, count: 2 };
    const ok = (o = {}) => ({ ok: true, ...o });
    switch (fn) {
      case 'nt_context': return ok({ comp: 'Edit_Final', w: 1920, h: 1080, fps: 30, selected: 2, aud: { i: 1, n: 'Phonk_Edit.wav', id: 7, a: 1.5, b: 10.5 } });
      case 'nt_create': return ok({ name: (args[1] && args[1].name) || { text: 'Your text', adjustment: 'Adjustment Layer', solid: 'Solid', null: 'Control', shape: 'Shape', camera: 'Camera', light: 'Light' }[args[0]] });
      case 'nt_curveRead': return ok({ curve: { outInf: 82, inInf: 64, outRatio: 0, inRatio: 0 }, total: 2, pairs: [
        { prop: 'Position', layer: 'Title', k1: 1, k2: 2, t1: 0, t2: 1, frames: 24, fps: 24, v1: '960, 540', v2: '1420, 540', outInf: 82, inInf: 64, outSpeed: 0, inSpeed: 0, avg: 460, linear: false, hold: false, curve: { outInf: 82, inInf: 64, outRatio: 0, inRatio: 0 } },
        { prop: 'Scale', layer: 'Title', k1: 2, k2: 3, t1: 1, t2: 1.5, frames: 12, fps: 24, v1: '100, 100', v2: '120, 120', outInf: 33.3, inInf: 90, outSpeed: 60, inSpeed: 0, avg: 40, linear: false, hold: false, curve: { outInf: 33.3, inInf: 90, outRatio: 1.5, inRatio: 0 } }] });
      case 'nt_curveApply': return ok({ count: 3 });
      case 'nt_curveApplyList': return ok({ count: 4, graphs: args[0].length });
      case 'nt_maskInfo': return ok({ path: 'clip.mp4', name: 'Clip 04', index: 1, w: 1920, h: 1080, pa: 1, fps: 30, a: 0, b: 4, frames: 120 });
      case 'nt_maskApply': return ok({ name: 'Clip 04 · mask', out: 'cutout' });
      case 'nt_bounce': return ok({ count: 2, skipped: 0 });
      case 'nt_bounceRemove': return ok({ count: 3 });
      case 'nt_audioInfo': if (args[0]) return ok({ comp: true, segs: [{ file: 'demo.wav', a: 0, b: 9, s: 0, r: 1, g: 1 }], path: 'comp:demo', sourceId: 'c1', name: 'Edit_Final', index: 0, startTime: 0, inPoint: 0, outPoint: 9, stretch: 100, compDuration: 9, workStart: 0, workEnd: 9 });
        return ok({ path: 'demo.wav', sourceId: 7, name: 'Phonk_Edit.wav', index: 1, startTime: 0, inPoint: 1.5, outPoint: 10.5, stretch: 100, workStart: 2, workEnd: 8 });
      case 'nt_beatMarkers': return ok({ count: args[1].length });
      case 'nt_clearMarkers': return ok({ count: 0 });
      case 'nt_anchor': return ok({ count: 2, skipped: 0 });
      case 'nt_precompose': return ok({ name: args[2] ? 'Clip 04' : 'Clip 04 +1', count: args[2] ? 2 : 1 });
      case 'nt_decompose': return ok({ name: 'Intro', count: 5, lost: [], deleted: false });
      case 'nt_rename': return ok({ count: 8 });
      case 'nt_styleCopy': return ok({ layer: 'Title Glow', effects: ['Glow', 'Gaussian Blur', 'Fill', 'Turbulent Displace'], keys: 6, duration: 2 });
      case 'nt_stylePaste': return ok({ count: 3, fitted: args[0].timing === 'fit' && args[0].keys ? 3 : 0 });
      case 'nt_sequence': return ok({ count: 4 });
      case 'nt_dupPrecomp': return ok({ count: 1, names: ['Intro copy'], comps: 2 });
      case 'nt_listEffects': return ok({ effects: [['Gaussian Blur', 'ADBE Gaussian Blur 2', 'Blur & Sharpen'], ['Camera Lens Blur', 'ADBE Camera Lens Blur', 'Blur & Sharpen'], ['Glow', 'ADBE Glo2', 'Stylize'], ['Gradient Ramp', 'ADBE Ramp', 'Generate'], ['Fractal Noise', 'ADBE Fractal Noise', 'Noise & Grain'], ['Wave Warp', 'ADBE Wave Warp', 'Distort'], ['CC Light Rays', 'CC Light Rays', 'Generate']].map(([n, m, c]) => ({ n, m, c })) });
      case 'nt_applyEffect': return ok({ count: 2, adjustment: !!args[2] });
      case 'nt_snapLayers': return ok({ count: 3 });
      case 'nt_splitAt': return ok({ count: 7, layers: 2 });
      case 'nt_splitText': return ok({ count: 5, layers: 1, boxes: 0 });
      case 'nt_captions': return ok({ count: args[0].length, template: null });
      case 'nt_selectText': return ok({ count: 12 });
      case 'nt_xformInfo': return ok({ x: 960, y: 864, s: 100, count: 2 });
      case 'nt_setXform': return ok({ count: 12 });
      case 'nt_reverseStack': return ok({ count: 12 });
      case 'nt_presetInfo': return ok({ layer: 'Title Glow', kind: 'text', effects: 3, exprs: 1, selExpr: 0, font: 'Montserrat-Black', size: 120 });
      case 'nt_presetSave': return ok({ data: { kind: args[0], trees: [] }, keys: 4 });
      case 'nt_presetApply': return ok({ count: 2 });
      case 'nt_presetSel': return ok({ data: { kind: 'sel', items: [] }, names: ['Glow', 'Gaussian Blur', 'Animator 1'], keys: 4, layer: 'Title', kind: 'text' });
      case 'nt_presetToAE': return ok({ manual: false });
      case 'nt_deadGrab': return ok({ dir: '', grab: true, expect: 120, temp: 0, index: 1, layer: 'Twixtor_slowmo.mp4', start: 2, fd: 1 / 24, fps: 24, n: 120 });
      case 'nt_deadCleanup': return ok({});
      case 'nt_deadRender': return ok({ dir: '', files: [], index: 1, layer: 'Twixtor_slowmo.mp4', start: 2, fd: 1 / 24, fps: 24, n: 120 });
      case 'nt_deadFix': return ok({ count: args[4].length, mode: args[5], precomposed: true, removed: 0 });
      case 'nt_goTime': return ok({});
      case 'nt_aePresetPath': return ok({ path: 'Documents/Adobe/After Effects 2026/User Presets/uitoolkit/' + args[0] + '.ffx' });
      case 'nt_aePresetFolder': return ok({ dir: 'Documents/Adobe/After Effects 2026/User Presets/uitoolkit' });
      case 'nt_importImage': return ok({ name: 'paste.png', w: 1200, h: 800, scaled: 0 });
      case 'nt_importMedia': return ok({ name: 'clip.mp4', w: 1080, h: 1920, newComp: false, scaled: 56 });
      case 'nt_pKeys': return ok({ fd: 1 / 30, ph: 0.5, w: 1920, h: 1080, clips: 1, props: [{ clip: 'v:0:0:1', ci: 1, pi: 1, motion: 1, name: 'Motion › Scale', base: 0, a: 0, b: 5, keys: [[0, 100], [1, 130]] }], motion: [{ clip: 'v:0:0:1', base: 0, a: 0, b: 5, ph: 0.5, props: [{ i: 0, v: [0.5, 0.5] }, { i: 1, v: 100 }, { i: 4, v: 0 }] }] });
      case 'nt_pSetKeys': return ok({ count: args[0].length });
      case 'nt_cutSilences': return ok({ count: args[0].ranges.length, pieces: args[0].ranges.length * 2 });
      case 'nt_renderStart': return ok({ job: '1', preset: 'Match Source - High bitrate.epr', ame: true });
      case 'nt_renderStatus': return ok({ p: 1, done: true });
      case 'nt_orgScan': return ok({ items: [{ id: '1', name: 'Interview.mp4', ext: 'mp4', used: true }, { id: '2', name: 'B-roll.mov', ext: 'mov', used: true }, { id: '3', name: 'Music.mp3', ext: 'mp3', used: true }, { id: '4', name: 'Logo.png', ext: 'png', used: false }, { id: '5', name: 'Edit_Final', ext: '', seq: true, kind: 'comp', used: true }, { id: '6', name: 'Old take.mp4', ext: 'mp4', used: false }] });
      case 'nt_orgApply': return ok({ moved: 6, folders: 4, deleted: 0 });
      case 'nt_fitLayers': return ok({ count: 2 });
      case 'nt_stabilize': return ok({ count: 1 });
      default: return ok();
    }
  }

  // ───────────────────────── boot
  // A script error never leaves part of the panel empty without a word: the status bar says it, and a note is kept
  // (NothiLabs/errors.txt) for support.
  const errSeen = new Set();
  const panelError = (m) => {
    m = String(m || '').slice(0, 240); if (!m || errSeen.has(m) || errSeen.size > 20) return; errSeen.add(m);
    try { status(`Panel error: ${m}`, 'err'); } catch { /* status bar not there yet */ }
    try { void ({ auto: true, message: 'Panel error: ' + m, details: (panelError.stack || '').slice(0, 3000) }); } catch { /* booting */ }
    try { if (SFILE) nreq('fs').appendFileSync(nreq('path').join(nreq('path').dirname(SFILE), 'errors.txt'), `${new Date().toISOString()} ${VERSION} ${PPRO ? (IS_RSV ? 'resolve' : 'premiere') : 'ae'} ${m}\n`); } catch { /* read-only */ }
  };
  window.addEventListener('error', (e) => { if (e && e.message) { panelError.stack = e.error && e.error.stack ? String(e.error.stack) : ''; panelError(e.message + (e.lineno ? ` (line ${e.lineno})` : '')); } });
  window.addEventListener('unhandledrejection', (e) => { const r = e && e.reason; if (r) { panelError.stack = r.stack ? String(r.stack) : ''; panelError(r.message || r); } });
  if ($('#stRep')) $('#stRep').addEventListener('click', (e) => offerReport({ message: e.currentTarget.dataset.msg || 'Error', tool: e.currentTarget.dataset.tool || '', details: 'fn ' + lastFn + ' · before: ' + recentFns.slice(0, -1).join(', ') + (lastDbg ? ' · seen: ' + JSON.stringify(lastDbg).slice(0, 3000) : '') }));
  function thanksCheck(tries = 0) {
    try {
      if (WIN !== 'main' || store.get('thx351', false) || !store.get('errIid', '')) return;
      const c = $('#errCard'); if (!c) return;
      if (!c.hidden || document.querySelector('.busy, .guide:not([hidden]), #pal:not([hidden]), #pop:not([hidden])')) { if (tries < 20) setTimeout(() => thanksCheck(tries + 1), 15000); return; }
      store.set('thx351', true);
      const rc = $('#rateCard'); if (rc) rc.hidden = true;
      c.innerHTML = `<button class="rc-x" id="tkX" title="${esc(tr('Close'))}">${ICON.x}</button><b class="rc-h">${esc(tr('Thank you for your error report!'))}</b>
        <p class="rc-p" style="margin:6px 0 4px;font-size:12.5px;line-height:1.45;opacity:.92">${esc(tr('You sent an error from uitoolkit. It helped a lot: the problems people reported should now be fixed in this version (3.5.1).'))}</p>
        <small class="rc-p">${esc(tr('If something still goes wrong, send it again: every report is read.'))}</small>
        <div class="rc-nav"><span></span><button class="b main" id="tkOk">${esc(tr('Got it'))}</button></div>`;
      const close = () => { c.hidden = true; };
      $('#tkX', c).addEventListener('click', close); $('#tkOk', c).addEventListener('click', close);
      c.hidden = false;
    } catch { /* never in the way */ }
  }
  if (IS_RSV && NODE && WIN === 'main') { try { const g = nreq('path').join(nlDir('Resolve'), 'uitoolkit-gap.png'); if (!nreq('fs').existsSync(g)) nreq('fs').writeFileSync(g, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAEklEQVR4nGNgGAWjYBSMAggAAAQQAAFVN1rQAAAAAElFTkSuQmCC', 'base64')); } catch { /* read-only */ } }
  
  if ($('#btnSearch')) $('#btnSearch').remove();
  $('#btnTabSettings').innerHTML = ICON.sliders; $('#btnMenu').innerHTML = ICON.menu; $('#palIcon').innerHTML = ICON.search;

  $('#btnTabSettings').title = 'Options · Settings of the current tool';
  $('#btnMenu').title = 'Toolkit · Shortcut, quick guide, website';
  $('#stUndo').addEventListener('click', () => backAction());
  $('#btnBack').innerHTML = ICON.undo; $('#btnBack').addEventListener('click', () => backAction()); backRefresh();

  $('#btnTabSettings').addEventListener('click', (e) => { const o = VIEWS[current].options; if (o) o(e.currentTarget); else status('No options for this tool'); });
  $('#btnMenu').addEventListener('click', (e) => openMenu(e.currentTarget));
  setSize(uiSize); applyLook(); startI18n();
  $('#stUpd').addEventListener('click', openUpdate);
  if (WIN === 'main') { setTimeout(checkUpdate, 3000); setInterval(checkUpdate, 10 * 60e3); }
  full = fitsAll();
  if (WIN !== 'main') { beat_(); document.body.classList.add('subwin'); addEventListener('beforeunload', () => { try { if (SFILE) require('fs').unlinkSync(aliveFile(WIN)); else localStorage.removeItem('uitoolkit-alive-' + WIN); } catch { /* gone */ } }); }
  renderTabs(); render(); registerHotkey(); initSysmon(); initCalm();
  if (CEP) host('nt_hostVersion').then((r) => { if (!r || !r.ok || !(r.v >= HOST_V)) hostOutdated(); });
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('ready')));
  setInterval(syncWindows, 1500);
  
  if (WIN === 'main') { ['mousemove', 'mousedown', 'wheel', 'keydown'].forEach((t) => document.addEventListener(t, () => { rateAct = Date.now(); }, { capture: true, passive: true })); }
  else setInterval(() => { if (store.get('codeVersion', VERSION) !== VERSION) location.reload(); }, 3000); // updated by the main panel
  
  
  // After Effects is asked about the comp only while the panel is being used: a script that runs while someone
  // types in After Effects (layer name, text, expression) ends the typing there and the cursor jumps to the start.
  let pollBusy = false, usedAt = Date.now(), outside = false;
  const pollNow = () => { if (pollBusy) return; pollBusy = true; Promise.resolve().then(poll).catch(() => {}).then(() => { pollBusy = false; }); };
  const used = () => { const was = outside || Date.now() - usedAt > 4000; outside = false; usedAt = Date.now(); if (was) pollNow(); };
  ['mousemove', 'mousedown', 'wheel', 'keydown'].forEach((t) => document.addEventListener(t, used, { capture: true, passive: true }));
  document.documentElement.addEventListener('mouseenter', used);
  document.documentElement.addEventListener('mouseleave', () => { outside = true; });
  addEventListener('blur', () => { outside = true; });
  addEventListener('focus', used);
  setTimeout(pollNow, 1800); setInterval(() => { if (!outside && !document.hidden && Date.now() - usedAt < 4000) pollNow(); }, 1500);
  window.__uitoolkit = { _rate: { tick: rateTick, show: showRate, flush: rateFlush }, go, openPal, analyze, status, setSize, showUpdate, showGuide, hideGuide, play, stop, doSnap, openOptions: () => $('#btnTabSettings').click(), openMenu: () => $('#btnMenu').click() };
  // drag and drop (js/drop.js): what each tab does with files or folders dropped on the panel
  if (window.__uiDrop && NODE) {
    const MEDIA = /^\.(png|jpe?g|gif|webp|bmp|mp4|webm|m4v|ogv)$/;
    window.__uiDrop.add({
      active: () => shown('presets'), label: 'Drop the folder with your .ffx presets',
      accept: (it) => it.length === 1 && it[0].dir,
      drop: (it) => { ffxState.dir = it[0].path; ffxState.cat = ''; ffxList = null; ffxLimit = 60; ffxSave(); render(); }
    });
    window.__uiDrop.add({
      active: () => shown('curves'), label: 'Drop a .flow file to import it, or an image, GIF or video for the graph background',
      accept: (it) => it.some((x) => !x.dir && (x.ext === '.flow' || x.ext === '.json' || MEDIA.test(x.ext))),
      drop: (it) => {
        const fl = it.filter((x) => !x.dir && (x.ext === '.flow' || x.ext === '.json')), md = it.find((x) => !x.dir && MEDIA.test(x.ext));
        fl.forEach((x) => importFlowFile(x.path));
        if (!fl.length && md) setBackgroundFile(md.path);
      }
    });
  }
})();
