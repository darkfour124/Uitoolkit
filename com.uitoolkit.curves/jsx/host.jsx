/*  uitoolkit — After Effects side (ExtendScript, ES3).
    Every public function returns a JSON string: { ok: true, ... } or { ok: false, error: "..." }.
    Each action is wrapped in its own undo group, so Ctrl/Cmd+Z undoes it in one step. */

// ───────────────────────── JSON (ExtendScript has no native JSON)
function nt_json(v) {
  var t = typeof v;
  if (v === null || t === 'undefined') return 'null';
  if (t === 'number') { if (!isFinite(v)) return 'null'; var ns = String(v); if (!/^-?[\d.]+(e[+-]?\d+)?$/i.test(ns)) { ns = ns.replace(/[\s\u00a0\u202f']/g, '').replace(',', '.'); if (!/^-?[\d.]+(e[+-]?\d+)?$/i.test(ns)) ns = (Math.round(v * 1e6) / 1e6).toFixed(6); } return ns; }
  if (t === 'boolean') return v ? 'true' : 'false';
  if (t === 'string') {
    return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/[\u0000-\u001f\u2028\u2029]/g, function (c) { var h = c.charCodeAt(0).toString(16); while (h.length < 4) h = '0' + h; return '\\u' + h; }) + '"';
  }
  if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(nt_json(v[i])); return '[' + a.join(',') + ']'; }
  var o = []; for (var k in v) { if (v.hasOwnProperty(k)) o.push(nt_json(String(k)) + ':' + nt_json(v[k])); }
  return '{' + o.join(',') + '}';
}
function nt_ok(o) { o = o || {}; o.ok = true; return nt_json(o); }
function nt_err(msg) { return nt_json({ ok: false, error: msg }); }
function nt_L(comp, i, name) {
  var n = comp.numLayers, L = null, j;
  i = Number(i);
  if (i >= 1 && i <= n) { L = comp.layer(i); if (!name || L.name === name) return L; }
  if (name) for (j = 1; j <= n; j++) if (comp.layer(j).name === name) return comp.layer(j);
  return name ? null : L;
}
function nt_comp() { var c = app.project && app.project.activeItem; return (c && c instanceof CompItem) ? c : null; }
function nt_run(name, fn) {
  var comp = nt_comp();
  if (!comp && fn.length) return nt_err('NO_COMP');
  app.beginUndoGroup('uitoolkit: ' + name);
  var r;
  try { r = fn(comp); app.endUndoGroup(); }
  catch (e) { app.endUndoGroup(); return nt_err(String(e.message || e)); }
  try { if (typeof r === 'string' && r.charAt(0) === '{' && r.indexOf('"ok":true') > 0) r = '{"undo":"' + String(name).replace(/["\\]/g, '') + '","fp":"' + nt_fp() + '",' + r.substring(1); } catch (e2) {}
  return r;
}
// what the comp looks like now (layers, timing, effects, keyframes): Back checks nothing changed since the action
function nt_fp() {
  var s = '' + app.project.numItems, c = nt_comp(), i, k;
  if (c) {
    s += '|' + c.id + ':' + c.numLayers + ':' + c.duration + ':' + c.width + 'x' + c.height;
    for (i = 1; i <= Math.min(c.numLayers, 500); i++) {
      var L = c.layer(i);
      s += '|' + L.name + ',' + L.inPoint.toFixed(4) + ',' + L.outPoint.toFixed(4) + ',' + L.startTime.toFixed(4) + ',' + (L.enabled ? 1 : 0);
      try { s += ',' + L.property('ADBE Effect Parade').numProperties + ',' + L.property('ADBE Mask Parade').numProperties + ',' + (L.parent ? L.parent.index : 0); } catch (e0) {}
      try { var tr = L.property('ADBE Transform Group'); for (k = 1; k <= tr.numProperties; k++) { var q = tr.property(k); s += ',' + q.numKeys; if (!q.numKeys) s += ':' + String(q.value); } } catch (e1) {}
      try { if (L instanceof TextLayer) s += ',' + L.property('ADBE Text Properties').property('ADBE Text Document').value.text; } catch (e2) {}
    }
  }
  var h = 5381; for (i = 0; i < s.length; i++) h = (((h << 5) + h) + s.charCodeAt(i)) | 0;
  return String(h >>> 0) + '-' + s.length;
}
function nt_undoLast(o) {
  try { if (!o || nt_fp() !== o.fp) return nt_err('UNDO_CHANGED'); app.executeCommand(16); return nt_ok({}); }
  catch (e) { return nt_err(String(e.message || e)); }
}

// ───────────────────────── context (polled by the panel)
function nt_context() {
  var c = nt_comp();
  if (!c) return nt_ok({ comp: null });
  var sel = c.selectedLayers, names = [];
  var aud = null, audN = 0;
  for (var i = 0; i < sel.length; i++) {
    if (i < 3) names.push(sel[i].name);
    if (!aud && sel[i].hasAudio && sel[i].source && sel[i].source.file) aud = { i: sel[i].index, n: sel[i].name, id: sel[i].source.id, a: sel[i].inPoint, b: sel[i].outPoint };
    else if (!aud && sel[i].hasAudio && sel[i].source instanceof CompItem) aud = { i: sel[i].index, n: sel[i].name, id: 'c' + sel[i].source.id, a: sel[i].inPoint, b: sel[i].outPoint, comp: 1 };
    if (nt_audible(sel[i])) audN++;
  }
  if (aud && audN > 1) { aud.count = audN; var lo = 1e9, hi = -1e9; for (var j = 0; j < sel.length; j++) if (nt_audible(sel[j])) { lo = Math.min(lo, sel[j].inPoint); hi = Math.max(hi, sel[j].outPoint); } aud.a = lo; aud.b = hi; }
  return nt_ok({ comp: c.name, w: c.width, h: c.height, fps: Math.round(c.frameRate * 100) / 100, selected: sel.length, names: names, aud: aud });
}

// ───────────────────────── CREATE
function nt_create(type, opts) {
  opts = opts || {};
  return nt_run('Add ' + type, function (comp) {
    var sel = comp.selectedLayers, ref = sel.length ? sel[0] : null;
    var w = comp.width, h = comp.height, d = comp.duration, l;
    var col = opts.color || [0.55, 0.48, 1];
    if (type === 'text') {
      l = comp.layers.addText(opts.text || 'Your text');
      var td = l.property('Source Text').value;
      td.fontSize = Math.round(h / 9); td.fillColor = [1, 1, 1]; td.justification = ParagraphJustification.CENTER_JUSTIFY;
      l.property('Source Text').setValue(td);
      var r = l.sourceRectAtTime(comp.time, false);
      l.property('Anchor Point').setValue([r.left + r.width / 2, r.top + r.height / 2]);
      l.property('Position').setValue([w / 2, h / 2]);
    } else if (type === 'adjustment') {
      l = comp.layers.addSolid([1, 1, 1], opts.name || 'Adjustment Layer', w, h, comp.pixelAspect, d);
      l.adjustmentLayer = true; l.label = 5;
    } else if (type === 'solid') {
      l = comp.layers.addSolid(col, opts.name || 'Solid', w, h, comp.pixelAspect, d);
    } else if (type === 'null') {
      l = comp.layers.addNull(d); l.name = opts.name || 'Control';
      l.property('Position').setValue([w / 2, h / 2]);
    } else if (type === 'camera') {
      l = comp.layers.addCamera(opts.name || 'Camera', [w / 2, h / 2]);
    } else if (type === 'light') {
      l = comp.layers.addLight(opts.name || 'Light', [w / 2, h / 2]);
    } else if (type === 'shape') {
      l = comp.layers.addShape(); l.name = opts.name || 'Shape';
      var grp = l.property('Contents').addProperty('ADBE Vector Group');
      var rect = grp.property('Contents').addProperty('ADBE Vector Shape - Rect');
      rect.property('Size').setValue([Math.round(w / 3), Math.round(h / 3)]);
      rect.property('Roundness').setValue(Math.round(h / 40));
      var fill = grp.property('Contents').addProperty('ADBE Vector Graphic - Fill');
      fill.property('Color').setValue(col);
      l.property('Position').setValue([w / 2, h / 2]);
    } else return nt_err('UNKNOWN_TYPE');
    if (opts.name && type !== 'null' && type !== 'shape') try { l.name = opts.name; } catch (e1) {}
    if (ref) {
      l.moveBefore(ref);
      if (opts.matchDuration) { l.inPoint = Math.max(0, ref.inPoint); l.outPoint = ref.outPoint; }
    } else if (opts.fromPlayhead) { l.inPoint = comp.time; }
    for (var i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    l.selected = true;
    return nt_ok({ name: l.name });
  });
}

// ───────────────────────── CURVES (temporal ease, stored as ratios of the average speed)
function nt_isEaseable(p) { return p && p.propertyType === PropertyType.PROPERTY && p.numKeys > 1 && p.propertyValueType !== PropertyValueType.NO_VALUE && p.propertyValueType !== PropertyValueType.SHAPE && p.propertyValueType !== PropertyValueType.TEXT_DOCUMENT && p.propertyValueType !== PropertyValueType.MARKER; }
// Length of the motion path between key k and k+1. After Effects measures the speed of a spatial
// property (Position…) along its curved path, not along the straight line: a curved path is longer,
// so the eases must use this length to come out exactly like in After Effects' own graph.
function nt_pathLen(p, k, v1, v2) {
  var o = null, n = null, i, d = v1.length;
  try { o = p.keyOutSpatialTangent(k); n = p.keyInSpatialTangent(k + 1); } catch (e) { o = null; }
  var c1 = [], c2 = [];
  for (i = 0; i < d; i++) { c1.push(v1[i] + (o ? o[i] || 0 : 0)); c2.push(v2[i] + (n ? n[i] || 0 : 0)); }
  var len = 0, prev = v1.slice(0), steps = 200;
  for (var j = 1; j <= steps; j++) {
    var t = j / steps, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e2 = t * t * t, q = 0, pt = [];
    for (i = 0; i < d; i++) { pt.push(a * v1[i] + b * c1[i] + c * c2[i] + e2 * v2[i]); q += (pt[i] - prev[i]) * (pt[i] - prev[i]); }
    len += Math.sqrt(q); prev = pt;
  }
  return len;
}
// a value without numbers (Channel Range of Hue/Saturation, curves…): no speed to measure, After Effects only keeps the influence there
function nt_noNumbers(p) { return p.propertyValueType === PropertyValueType.CUSTOM_VALUE; }
function nt_safeVal(p, k) { if (nt_noNumbers(p)) return ''; try { return nt_fmtVal(p.keyValue(k)); } catch (e) { return ''; } }
function nt_avgSpeeds(p, k) { // per-dimension average speed between key k and k+1
  if (nt_noNumbers(p)) return [0];
  var v1 = p.keyValue(k), v2 = p.keyValue(k + 1), dt = p.keyTime(k + 1) - p.keyTime(k);
  if (dt <= 0) dt = 1e-6;
  var spatial = p.isSpatial;
  if (!(v1 instanceof Array)) return [Math.abs(v2 - v1) / dt];
  if (spatial) return [nt_pathLen(p, k, v1, v2) / dt];
  var out = []; for (var j = 0; j < v1.length; j++) out.push(Math.abs(v2[j] - v1[j]) / dt); return out;
}
// a name for a property that is the same every time it is asked for
function nt_pkey(p) {
  var s = '', x = p, g = 0;
  while (x && g++ < 24) { s += '/' + x.propertyIndex + ':' + x.matchName; try { x = x.parentProperty; } catch (e) { x = null; } }
  try { s = p.propertyGroup(p.propertyDepth).index + '#' + s; } catch (e2) {}
  return s;
}
// every property with keyframes inside a layer (or a group of it)
function nt_animatedIn(g, out) {
  var i, q;
  for (i = 1; i <= g.numProperties; i++) {
    q = g.property(i); if (!q) continue;
    if (q.propertyType === PropertyType.PROPERTY) { if (nt_isEaseable(q)) out.push(q); } else nt_animatedIn(q, out);
  }
}
function nt_addPairs(p, pairs) {
  var keys = p.selectedKeys; if (!keys || keys.length === 0) return;
  if (keys.length === 1) { if (keys[0] < p.numKeys) pairs.push([p, keys[0]]); else if (p.numKeys > 1) pairs.push([p, keys[0] - 1]); return; }
  for (var k = 0; k < keys.length - 1; k++) pairs.push([p, keys[k]]);
}
function nt_selectedPairs(comp) {
  var props = comp.selectedProperties, pairs = [], seen = {}, i, j, list, p, layers;
  for (i = 0; i < props.length; i++) { p = props[i]; if (!nt_isEaseable(p)) continue; seen[nt_pkey(p)] = 1; nt_addPairs(p, pairs); }
  // keys selected on a property that After Effects did not list as selected (it happens when they were picked in the graph editor)
  try {
    layers = comp.selectedLayers;
    for (i = 0; i < layers.length; i++) { list = []; nt_animatedIn(layers[i], list); for (j = 0; j < list.length; j++) { p = list[j]; if (seen[nt_pkey(p)]) continue; seen[nt_pkey(p)] = 1; nt_addPairs(p, pairs); } }
  } catch (e) {}
  return pairs;
}
// selected layers that have animation but no selected keyframes: named in the message, so a missed layer is no mystery
function nt_skippedLayers(comp, pairs) {
  var out = [], i, used = {}, list, layers;
  try {
    for (i = 0; i < pairs.length; i++) { try { used[pairs[i][0].propertyGroup(pairs[i][0].propertyDepth).index] = 1; } catch (e0) {} }
    layers = comp.selectedLayers;
    for (i = 0; i < layers.length && out.length < 3; i++) { if (used[layers[i].index]) continue; list = []; nt_animatedIn(layers[i], list); if (list.length) out.push(layers[i].name); }
  } catch (e) {}
  return out;
}
function nt_fmtVal(v) { // a keyframe value as short text: 960, 540 · 45 · 100
  function one(x) { var r = Math.round(x * 10) / 10; return String(r); }
  if (v instanceof Array) { var o = []; for (var i = 0; i < v.length; i++) o.push(one(v[i])); return o.join(', '); }
  return typeof v === 'number' ? one(v) : '';
}
// The ease of one pair, read on the dimension that moves the most (a Scale whose X stays still, a Position
// that only goes up…): reading a dimension that doesn't move gave a speed divided by almost zero, so the
// copied graph came back with a huge overshoot. Speeds keep their direction (an anticipation stays one).
function nt_pairInfo(p, k, fps) {
  var avgs = nt_avgSpeeds(p, k), di = 0;
  for (var q = 1; q < avgs.length; q++) if (avgs[q] > avgs[di]) di = q;
  var avg = avgs[di] || 0;
  var oe = p.keyOutTemporalEase(k), ne = p.keyInTemporalEase(k + 1);
  var o = oe[Math.min(di, oe.length - 1)], n = ne[Math.min(di, ne.length - 1)];
  var t1 = p.keyTime(k), t2 = p.keyTime(k + 1), lay = '';
  try { lay = p.propertyGroup(p.propertyDepth).name; } catch (e) {}
  var lin = false;
  try { lin = p.keyOutInterpolationType(k) === KeyframeInterpolationType.LINEAR && p.keyInInterpolationType(k + 1) === KeyframeInterpolationType.LINEAR; } catch (e2) {}
  var hold = false;
  try { hold = p.keyOutInterpolationType(k) === KeyframeInterpolationType.HOLD; } catch (e3) {}
  // which way the value goes on that dimension (speeds in After Effects are signed for non-spatial values)
  var sg = 1;
  if (!p.isSpatial && !nt_noNumbers(p)) { var w1 = p.keyValue(k), w2 = p.keyValue(k + 1); if (!(w1 instanceof Array)) { w1 = [w1]; w2 = [w2]; } if (w2[Math.min(di, w2.length - 1)] < w1[Math.min(di, w1.length - 1)]) sg = -1; }
  var flat = !(avg * Math.max(1e-6, t2 - t1) > 1e-4); // the two keyframes have the same value: no shape to copy
  var cl = function (x) { return Math.max(-2000, Math.min(2000, x)); };
  var outR = flat ? 0 : cl((o.speed * sg) / avg), inR = flat ? 0 : cl((n.speed * sg) / avg);
  if (p.isSpatial) { outR = flat ? 0 : cl(Math.abs(o.speed) / avg); inR = flat ? 0 : cl(Math.abs(n.speed) / avg); }
  return {
    prop: p.name, layer: lay, k1: k, k2: k + 1,
    t1: t1, t2: t2, frames: Math.round((t2 - t1) * fps), fps: fps,
    v1: nt_safeVal(p, k), v2: nt_safeVal(p, k + 1),
    outInf: Math.round(o.influence * 10) / 10, inInf: Math.round(n.influence * 10) / 10,
    outSpeed: Math.round(Math.abs(o.speed) * 10) / 10, inSpeed: Math.round(Math.abs(n.speed) * 10) / 10, avg: Math.round(avg * 10) / 10,
    linear: lin, hold: hold, flat: flat,
    curve: { outInf: o.influence, inInf: n.influence, outRatio: outR, inRatio: inR, flat: flat, hold: hold, linear: lin }
  };
}
function nt_curveRead() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var pairs = nt_selectedPairs(comp);
  if (!pairs.length) return nt_err('NO_KEYS');
  var out = [], fps = comp.frameRate || 30;
  for (var i = 0; i < pairs.length && out.length < 60; i++) { try { out.push(nt_pairInfo(pairs[i][0], pairs[i][1], fps)); } catch (e) {} }
  if (!out.length) return nt_err('NO_KEYS');
  return nt_ok({ curve: out[0].curve, prop: out[0].prop, pairs: out, total: pairs.length });
}
// one curve on one pair of keyframes (speeds scaled to this pair, per dimension)
function nt_applyPair(p, k, c) {
  if (c.hold) { try { p.setInterpolationTypeAtKey(k, p.keyInInterpolationType(k), KeyframeInterpolationType.HOLD); } catch (eH) {} return false; }
  if (c.linear) { try { p.setInterpolationTypeAtKey(k, p.keyInInterpolationType(k), KeyframeInterpolationType.LINEAR); p.setInterpolationTypeAtKey(k + 1, KeyframeInterpolationType.LINEAR, p.keyOutInterpolationType(k + 1)); } catch (eL) {} return false; }
  var flat = false, avg = nt_avgSpeeds(p, k), dims = Math.max(1, p.keyOutTemporalEase(k).length);
  if (!p.isSpatial && !nt_noNumbers(p)) { var w1 = p.keyValue(k), w2 = p.keyValue(k + 1); if (!(w1 instanceof Array)) { w1 = [w1]; w2 = [w2]; } for (var sd = 0; sd < avg.length && sd < w1.length; sd++) if (w2[sd] < w1[sd]) avg[sd] = -avg[sd]; }
  var outE = [], inE = [];
  for (var d = 0; d < dims; d++) {
    var a = avg[Math.min(d, avg.length - 1)];
    var so = c.outRatio * a, si = c.inRatio * a;
    if (p.isSpatial && (so < 0 || si < 0)) { so = Math.max(0, so); si = Math.max(0, si); flat = true; }
    outE.push(new KeyframeEase(so, Math.max(0.1, Math.min(100, c.outInf))));
    inE.push(new KeyframeEase(si, Math.max(0.1, Math.min(100, c.inInf))));
  }
  try { p.setTemporalAutoBezierAtKey(k, false); p.setTemporalAutoBezierAtKey(k + 1, false); p.setTemporalContinuousAtKey(k, false); p.setTemporalContinuousAtKey(k + 1, false); } catch (eC) {}
  p.setInterpolationTypeAtKey(k, p.keyInInterpolationType(k), KeyframeInterpolationType.BEZIER);
  p.setInterpolationTypeAtKey(k + 1, KeyframeInterpolationType.BEZIER, p.keyOutInterpolationType(k + 1));
  p.setTemporalEaseAtKey(k, p.keyInTemporalEase(k), outE);
  p.setTemporalEaseAtKey(k + 1, inE, p.keyOutTemporalEase(k + 1));
  return flat;
}
function nt_curveApply(c) {
  return nt_run('Apply curve', function (comp) {
    var pairs = nt_selectedPairs(comp);
    if (!pairs.length) return nt_err('NO_KEYS');
    var done = 0, flat = false, failed = 0, why = '';
    for (var i = 0; i < pairs.length; i++) {
      try { if (nt_applyPair(pairs[i][0], pairs[i][1], { outInf: c.outInf, inInf: c.inInf, outRatio: c.outRatio, inRatio: c.inRatio })) flat = true; done++; }
      catch (e1) { failed++; why = String(pairs[i][0].name) + ': ' + String(e1.message || e1); }
    }
    if (!done && failed) return nt_err(why);
    return nt_ok({ count: done, flat: flat, failed: failed, why: why, skipped: nt_skippedLayers(comp, pairs) });
  });
}
// Paste the graphs read with "Read keys", in order: the 1st read pair goes on the 1st selected pair, the 2nd on
// the 2nd… (and again from the 1st when there are more pairs than graphs). Shakes and bounces keep their rhythm.
function nt_curveApplyList(list) {
  return nt_run('Paste graphs', function (comp) {
    var pairs = nt_selectedPairs(comp);
    if (!pairs.length) return nt_err('NO_KEYS');
    if (!list || !list.length) return nt_err('NO_KEYS');
    var done = 0, flat = false, failed = 0, why = '', cur = null, j = 0;
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i][0] !== cur) { cur = pairs[i][0]; j = 0; } // each property starts again from the first graph
      try { if (nt_applyPair(pairs[i][0], pairs[i][1], list[j % list.length])) flat = true; done++; }
      catch (e1) { failed++; why = String(pairs[i][0].name) + ': ' + String(e1.message || e1); }
      j++;
    }
    if (!done && failed) return nt_err(why);
    return nt_ok({ count: done, flat: flat, failed: failed, why: why, graphs: list.length, skipped: nt_skippedLayers(comp, pairs) });
  });
}

// ───────────────────────── BEAT
// The sound of a composition: every audio clip inside it (and inside its precomps, any depth), with where
// it plays in the top comp. The panel mixes them itself: nothing renders in After Effects.
// map: top time = map.a + inner time × map.k
function nt_layerSeg(L, map, from, to, segs, depth) {
  if (depth > 8 || segs.length >= 80) return;
  try { if (!L.hasAudio || !L.audioEnabled) return; } catch (e0) { return; }
  var k = L.stretch / 100; if (!k || k < 0) return;
  var a = Math.max(from, L.inPoint), b = Math.min(to, L.outPoint); if (b - a < 0.01) return;
  var g = 1; try { var lv = L.property('ADBE Audio Group').property('ADBE Audio Levels').value; g = Math.pow(10, Math.max(lv[0], lv[1]) / 20); } catch (e1) {}
  if (L.source instanceof CompItem) {
    if (L.timeRemapEnabled) return;
    nt_audioSegs(L.source, { a: map.a + map.k * L.startTime, k: map.k * k }, (a - L.startTime) / k, (b - L.startTime) / k, segs, depth + 1);
    return;
  }
  if (!L.source || !L.source.file) return;
  var sA = (a - L.startTime) / k;
  if (L.timeRemapEnabled) { try { sA = L.property('ADBE Time Remapping').valueAtTime(a, false); } catch (e2) {} }
  segs.push({ file: L.source.file.fsName, a: map.a + map.k * a, b: map.a + map.k * b, s: sA, r: 1 / (k * map.k), g: g });
}
function nt_audioSegs(comp, map, from, to, segs, depth) {
  if (depth > 8) return;
  for (var i = 1; i <= comp.numLayers && segs.length < 80; i++) nt_layerSeg(comp.layer(i), map, from, to, segs, depth);
}
function nt_audible(L) { try { return L.hasAudio && L.audioEnabled && L.source && (L.source.file || L.source instanceof CompItem); } catch (e) { return false; } }
// multi: several selected clips with sound (trimmed pieces of an interview…) are read together, each
// only for its visible part; parts = where each one plays, so captions never run past a clip
function nt_audioInfo(whole, multi) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var sel = comp.selectedLayers, l = null, pc = null;
  if (multi && !whole) {
    var au = []; for (var q = 0; q < sel.length; q++) if (nt_audible(sel[q])) au.push(sel[q]);
    if (au.length > 1) {
      var ms = [], parts = [], top = au[0], lo = au[0].inPoint, hi = au[0].outPoint, sg = [];
      for (q = 0; q < au.length; q++) {
        var L = au[q]; nt_layerSeg(L, { a: 0, k: 1 }, L.inPoint, L.outPoint, ms, 0);
        parts.push({ a: L.inPoint, b: L.outPoint }); if (L.index < top.index) top = L;
        lo = Math.min(lo, L.inPoint); hi = Math.max(hi, L.outPoint); sg.push(L.index + ':' + Math.round(L.inPoint * 100) + ':' + Math.round(L.outPoint * 100));
      }
      if (!ms.length) return nt_err('NO_AUDIO');
      return nt_ok({ comp: true, segs: ms, parts: parts, path: 'multi:' + sg.join('|'), sourceId: 'm' + sg.join('|'), name: au.length + ' clips', index: top.index, startTime: 0, inPoint: lo, outPoint: hi, stretch: 100, timeRemap: false, compDuration: comp.duration, workStart: comp.workAreaStart, workEnd: comp.workAreaStart + comp.workAreaDuration });
    }
  }
  for (var i = 0; i < sel.length; i++) if (sel[i].hasAudio && sel[i].source && sel[i].source.file) { l = sel[i]; break; }
  if (!l && !whole) for (i = 0; i < sel.length; i++) if (sel[i].hasAudio && sel[i].source instanceof CompItem) { pc = sel[i]; break; }
  if (whole || pc) {
    // a precomp layer, or the whole comp: its clips are mixed (comp time = "source" time here)
    var segs = [], wk = { comp: comp.duration, ws: comp.workAreaStart, we: comp.workAreaStart + comp.workAreaDuration };
    if (pc) { var k2 = pc.stretch / 100; if (k2 > 0) nt_audioSegs(pc.source, { a: pc.startTime, k: k2 }, (pc.inPoint - pc.startTime) / k2, (pc.outPoint - pc.startTime) / k2, segs, 1); }
    else nt_audioSegs(comp, { a: 0, k: 1 }, 0, comp.duration, segs, 0);
    if (!segs.length) return nt_err(pc ? 'NO_AUDIO_IN_COMP' : 'NO_AUDIO_COMP');
    var sig = []; for (var j = 0; j < segs.length; j++) sig.push(segs[j].file.length + ':' + Math.round(segs[j].a * 100) + ':' + Math.round(segs[j].b * 100) + ':' + Math.round(segs[j].s * 100));
    return nt_ok({ comp: true, segs: segs, path: 'comp:' + sig.join('|'), sourceId: pc ? 'c' + pc.source.id : 'c' + comp.id, name: pc ? pc.name : comp.name, index: pc ? pc.index : 0, startTime: 0, inPoint: pc ? pc.inPoint : 0, outPoint: pc ? pc.outPoint : comp.duration, stretch: 100, timeRemap: pc ? pc.timeRemapEnabled : false, compDuration: wk.comp, workStart: wk.ws, workEnd: wk.we });
  }
  if (!l) return nt_err('NO_AUDIO');
  return nt_ok({ path: l.source.file.fsName, sourceId: l.source.id, name: l.name, index: l.index, startTime: l.startTime, inPoint: l.inPoint, outPoint: l.outPoint, stretch: l.stretch, timeRemap: l.timeRemapEnabled, compDuration: comp.duration, workStart: comp.workAreaStart, workEnd: comp.workAreaStart + comp.workAreaDuration });
}
function nt_beatMarkers(index, times, target, label, name) {
  return nt_run('Beat markers', function (comp) {
    if (!index) target = 'comp'; // the whole comp's sound: markers go on the comp
    var BL = target === 'comp' ? null : nt_L(comp, index, name);
    if (target !== 'comp' && !BL) return nt_err('LAYER_GONE');
    var mk = (target === 'comp') ? comp.markerProperty : BL.property('Marker');
    var n = 0;
    times = nt_beatGrid(comp, times);
    for (var i = 0; i < times.length; i++) {
      var mv = new MarkerValue(label ? String(i + 1) : '');
      mv.label = 7;
      mk.setValueAtTime(times[i], mv); n++;
    }
    return nt_ok({ count: n });
  });
}
function nt_clearMarkers(index, target, name) {
  return nt_run('Clear markers', function (comp) {
    var CLm = (target === 'comp' || !index) ? null : nt_L(comp, index, name);
    if (target !== 'comp' && index && !CLm) return nt_ok({ count: 0 });
    var mk = CLm ? CLm.property('Marker') : comp.markerProperty;
    var n = mk.numKeys; for (var i = n; i >= 1; i--) mk.removeKey(i);
    return nt_ok({ count: n });
  });
}

// ───────────────────────── ANCHOR (moves the anchor, the layer stays in place)
// Moves the anchor to a spot of the layer's box (0..1), compensating the position so nothing moves.
function nt_moveAnchor(l, ax, ay, t) {
  var tg = l.property('ADBE Transform Group'), ap = tg.property('ADBE Anchor Point');
  if (ap.numKeys > 0) return false;
  var r = l.sourceRectAtTime(t, false);
  var oldA = ap.value, newA = [r.left + r.width * ax, r.top + r.height * ay];
  var dx = newA[0] - oldA[0], dy = newA[1] - oldA[1];
  var sc = tg.property('ADBE Scale').valueAtTime(t, false);
  var rotP = tg.property('ADBE Rotate Z');
  var rot = (rotP ? rotP.valueAtTime(t, false) : 0) * Math.PI / 180;
  var sx = sc[0] / 100, sy = sc[1] / 100;
  var px = dx * sx * Math.cos(rot) - dy * sy * Math.sin(rot);
  var py = dx * sx * Math.sin(rot) + dy * sy * Math.cos(rot);
  var pos = tg.property('ADBE Position');
  if (pos.dimensionsSeparated) { nt_offset(tg.property('ADBE Position_0'), px); nt_offset(tg.property('ADBE Position_1'), py); }
  else nt_offsetVec(pos, px, py);
  ap.setValue(l.threeDLayer ? [newA[0], newA[1], oldA[2] || 0] : [newA[0], newA[1]]);
  return true;
}
function nt_anchor(ax, ay) {
  return nt_run('Anchor point', function (comp) {
    var sel = comp.selectedLayers, n = 0, skipped = 0;
    for (var i = 0; i < sel.length; i++) {
      var l = sel[i];
      if (l instanceof CameraLayer || l instanceof LightLayer) { skipped++; continue; }
      if (nt_moveAnchor(l, ax, ay, comp.time)) n++; else skipped++;
    }
    return nt_ok({ count: n, skipped: skipped });
  });
}
function nt_offset(p, d) { if (p.numKeys) { for (var k = 1; k <= p.numKeys; k++) p.setValueAtKey(k, p.keyValue(k) + d); } else p.setValue(p.value + d); }
function nt_offsetVec(p, dx, dy) {
  var f = function (v) { var o = [v[0] + dx, v[1] + dy]; if (v.length > 2) o.push(v[2]); return o; };
  if (p.numKeys) { for (var k = 1; k <= p.numKeys; k++) p.setValueAtKey(k, f(p.keyValue(k))); } else p.setValue(f(p.value));
}

// ───────────────────────── PRECOMPOSE SMART
// one precomp from these layers (trimmed to them if asked); returns the new precomp layer
function nt_precompOne(comp, layers, nm, trim) {
  var idx = [], minIn = 1e9, maxOut = -1e9;
  for (var i = 0; i < layers.length; i++) { idx.push(layers[i].index); minIn = Math.min(minIn, layers[i].inPoint); maxOut = Math.max(maxOut, layers[i].outPoint); }
  var nc = comp.layers.precompose(idx, nm, true);
  var pl = null; for (var j = 1; j <= comp.numLayers; j++) if (comp.layer(j).source === nc) { pl = comp.layer(j); break; }
  if (trim && pl && maxOut > minIn) {
    for (var k = 1; k <= nc.numLayers; k++) { var L = nc.layer(k); var locked = L.locked; L.locked = false; L.startTime -= minIn; L.locked = locked; }
    nc.duration = maxOut - minIn;
    pl.startTime = minIn;
  }
  // The precomp layer takes the composition color from After Effects' label preferences (Sandstone by default),
  // so it stands out from the layers it contains.
  if (pl) { pl.label = nc.label > 0 ? nc.label : 15; pl.name = nm; }
  return pl;
}
// each = true: every selected layer goes into its own precomp, named after it
function nt_precompose(name, trim, each) {
  return nt_run('Smart precompose', function (comp) {
    var sel = comp.selectedLayers, i; if (!sel.length) return nt_err('NO_SELECTION');
    var list = []; for (i = 0; i < sel.length; i++) list.push(sel[i]);
    if (each && list.length > 1) {
      var made = [], ids = [];
      for (i = 0; i < list.length; i++) ids.push({ ix: list[i].index, nm: list[i].name });
      ids.sort(function (a, b) { return b.ix - a.ix; });
      for (i = 0; i < ids.length; i++) {
        var Lx = nt_L(comp, ids[i].ix, ids[i].nm); if (!Lx) continue;
        try { var pl1 = nt_precompOne(comp, [Lx], ids[i].nm, trim); if (pl1) made.push(pl1.index); } catch (eE) {}
      }
      for (i = 0; i < made.length; i++) made[i] = comp.layer(made[i]);
      for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
      for (i = 0; i < made.length; i++) made[i].selected = true;
      return nt_ok({ name: made.length ? made[0].name : '', count: made.length });
    }
    var top = list[0]; for (i = 0; i < list.length; i++) if (list[i].index < top.index) top = list[i];
    var nm = name || (list.length === 1 ? list[0].name : top.name + ' +' + (list.length - 1));
    var pl = nt_precompOne(comp, list, nm, trim);
    return nt_ok({ name: nm, duration: pl ? pl.source.duration : 0, count: 1 });
  });
}

// ───────────────────────── DECOMPOSE (bring the layers of a precomp back into this comp)
function nt_isIdentity(l, inner, comp) {
  var tr = l.property('ADBE Transform Group');
  var a = tr.property('ADBE Anchor Point').value, p = tr.property('ADBE Position').value, s = tr.property('ADBE Scale').value, r = tr.property('ADBE Rotate Z').value;
  var animated = tr.property('ADBE Position').numKeys || tr.property('ADBE Scale').numKeys || tr.property('ADBE Rotate Z').numKeys || tr.property('ADBE Anchor Point').numKeys;
  return !animated && !l.parent && !l.threeDLayer && Math.abs(a[0] - p[0]) < 0.01 && Math.abs(a[1] - p[1]) < 0.01 && Math.abs(s[0] - 100) < 0.01 && Math.abs(s[1] - 100) < 0.01 && Math.abs(r) < 0.01 && inner.width === comp.width && inner.height === comp.height;
}
// every selected precomp layer is decomposed
function nt_decompose(removeItem) {
  return nt_run('Decompose', function (comp) {
    var sel = comp.selectedLayers, pre = [], i;
    for (i = 0; i < sel.length; i++) if (sel[i].source instanceof CompItem) pre.push(sel[i]);
    if (!pre.length) return nt_err('NO_PRECOMP');
    var total = 0, lost = [], deleted = false, names = [];
    for (i = 0; i < pre.length; i++) {
      var r = nt_decompOne(comp, pre[i], removeItem);
      total += r.count; names.push(r.name); if (r.deleted) deleted = true;
      for (var j = 0; j < r.lost.length; j++) { var seen = false; for (var k = 0; k < lost.length; k++) if (lost[k] === r.lost[j]) seen = true; if (!seen) lost.push(r.lost[j]); }
    }
    return nt_ok({ name: names[0], count: total, comps: pre.length, lost: lost, deleted: deleted });
  });
}
function nt_decompOne(comp, l, removeItem) {
  {
    var inner = l.source, offset = l.startTime, lost = [];
    if (l.timeRemapEnabled) lost.push('time remap');
    if (l.stretch !== 100) lost.push('time stretch');
    if (l.property('ADBE Effect Parade').numProperties) lost.push('effects');
    if (l.property('ADBE Mask Parade').numProperties) lost.push('masks');
    if (l.property('ADBE Transform Group').property('ADBE Opacity').value !== 100) lost.push('opacity');
    // a null that carries the precomp layer's transform, so everything stays exactly where it was
    var holder = null;
    if (!nt_isIdentity(l, inner, comp)) {
      holder = comp.layers.addNull(comp.duration);
      holder.name = l.name + ' (transform)';
      holder.threeDLayer = l.threeDLayer;
      var src = l.property('ADBE Transform Group'), dst = holder.property('ADBE Transform Group');
      var names = ['ADBE Anchor Point', 'ADBE Position', 'ADBE Scale', 'ADBE Rotate Z'];
      for (var n = 0; n < names.length; n++) {
        var sp = src.property(names[n]), dp = dst.property(names[n]);
        if (sp.numKeys) { for (var k = 1; k <= sp.numKeys; k++) dp.setValueAtTime(sp.keyTime(k), sp.keyValue(k)); }
        else dp.setValue(sp.value);
      }
      if (l.parent) holder.setParentWithJump(l.parent);
      holder.inPoint = l.inPoint; holder.outPoint = l.outPoint;
    }
    var copies = [];
    for (var dz = 1; dz <= comp.numLayers; dz++) comp.layer(dz).selected = false;
    var par = {}, pj;
    for (pj = 1; pj <= inner.numLayers; pj++) { try { var IL = inner.layer(pj); if (IL.parent) { par[pj] = IL.parent.index; var lk0 = IL.locked; IL.locked = false; IL.parent = null; IL.locked = lk0; } } catch (eP) {} }
    for (var j = inner.numLayers; j >= 1; j--) {
      try { inner.layer(j).copyToComp(comp); }
      catch (eC) { app.endUndoGroup(); try { inner.layer(j).copyToComp(comp); } finally { app.beginUndoGroup('uitoolkit: Decompose'); } }
      copies.unshift(comp.layer(1));
    }
    for (pj in par) {
      if (!par.hasOwnProperty(pj)) continue;
      try { var IL2 = inner.layer(Number(pj)), lk1 = IL2.locked; IL2.locked = false; IL2.parent = inner.layer(par[pj]); IL2.locked = lk1; } catch (eP2) {}
      try { copies[Number(pj) - 1].parent = copies[par[pj] - 1]; } catch (eP3) {}
    }
    for (var c = 0; c < copies.length; c++) {
      var L = copies[c];
      L.moveBefore(l);
      L.startTime += offset;
      try { if (L.inPoint < l.inPoint) L.inPoint = l.inPoint; if (L.outPoint > l.outPoint) L.outPoint = l.outPoint; } catch (e1) {}
      if (holder && !L.parent) L.setParentWithJump(holder);
    }
    if (holder) holder.moveBefore(copies[0]);
    var nm = l.name;
    l.remove();
    var deleted = false;
    if (removeItem && inner.usedIn.length === 0) { inner.remove(); deleted = true; }
    return { name: nm, count: copies.length, lost: lost, deleted: deleted, holder: !!holder };
  }
}

// ───────────────────────── SMART RENAME
function nt_kind(l) {
  if (l instanceof CameraLayer) return 'CAM';
  if (l instanceof LightLayer) return 'LIGHT';
  if (l instanceof TextLayer) return 'TXT';
  if (l instanceof ShapeLayer) return 'SHAPE';
  if (l.nullLayer) return 'NULL';
  if (l.adjustmentLayer) return 'ADJ';
  var s = l.source;
  if (s instanceof CompItem) return 'COMP';
  if (s && s.mainSource instanceof SolidSource) return 'SOLID';
  if (s && s.mainSource && s.mainSource.isStill) return 'IMG';
  if (s && !s.hasVideo && s.hasAudio) return 'AUDIO';
  return 'VID';
}
function nt_desc(l, kind) {
  try {
    if (kind === 'TXT') { var t = String(l.property('Source Text').value.text).replace(/[\r\n]+/g, ' '); return t.length > 26 ? t.substr(0, 25) + '…' : t; }
    if (kind === 'ADJ') { var fx = l.property('ADBE Effect Parade'); return fx.numProperties ? fx.property(1).name : 'Adjustment'; }
    if (kind === 'SHAPE') { var c = l.property('Contents'); return c.numProperties ? c.property(1).name : 'Shape'; }
    if (kind === 'COMP') return l.source.name;
    if (kind === 'SOLID') return l.source.name;
    if (kind === 'IMG' || kind === 'VID' || kind === 'AUDIO') { var f = l.source.file ? l.source.file.name : l.source.name; return decodeURI(f).replace(/\.[^.]+$/, ''); }
    if (kind === 'NULL') return 'Control';
    if (kind === 'CAM') return 'Camera';
    if (kind === 'LIGHT') return 'Light';
  } catch (e) {}
  return l.name;
}
function nt_rename(scope, tags) {
  return nt_run('Smart rename', function (comp) {
    var list = [];
    if (scope === 'all') { for (var i = 1; i <= comp.numLayers; i++) list.push(comp.layer(i)); } else list = comp.selectedLayers;
    if (!list.length) return nt_err('NO_SELECTION');
    var seen = {}, out = [];
    for (var j = 0; j < list.length; j++) {
      var l = list[j], kind = nt_kind(l), d = nt_desc(l, kind);
      var nm = tags ? kind + ' – ' + d : d;
      var base = nm, n = 2; while (seen[nm]) nm = base + ' ' + (n++); seen[nm] = true;
      var locked = l.locked; l.locked = false; l.name = nm; l.locked = locked;
      if (out.length < 6) out.push(nm);
    }
    return nt_ok({ count: list.length, sample: out });
  });
}

// ───────────────────────── STYLE COPY / PASTE
$.global.nt_style = $.global.nt_style || null;
// Keyframes are stored with their full speed graph (interpolation, ease speed + influence, tangents),
// so a pasted animation moves exactly like the original.
function nt_readKeys(p) {
  var ks = [], spatial = false;
  try { spatial = p.isSpatial; } catch (e0) {}
  for (var k = 1; k <= p.numKeys; k++) {
    var e = { t: p.keyTime(k), v: p.keyValue(k) };
    try { e.ii = p.keyInInterpolationType(k); e.oi = p.keyOutInterpolationType(k); } catch (e1) {}
    try {
      var ie = p.keyInTemporalEase(k), oe = p.keyOutTemporalEase(k); e.ie = []; e.oe = [];
      for (var d = 0; d < ie.length; d++) { e.ie.push([ie[d].speed, ie[d].influence]); e.oe.push([oe[d].speed, oe[d].influence]); }
    } catch (e2) {}
    try { e.tc = p.keyTemporalContinuous(k); e.ab = p.keyTemporalAutoBezier(k); } catch (e3) {}
    if (spatial) { try { e.si = p.keyInSpatialTangent(k); e.so = p.keyOutSpatialTangent(k); e.sc = p.keySpatialContinuous(k); e.sab = p.keySpatialAutoBezier(k); } catch (e4) {} }
    ks.push(e);
  }
  return ks;
}
// map: { a: source in, b: target in, k: time scale }. Speeds are divided by k so the graph keeps its shape.
function nt_writeKeys(p, ks, map) {
  var times = [], vals = [], i;
  for (i = 0; i < ks.length; i++) { times.push(map.b + (ks[i].t - map.a) * map.k); vals.push(ks[i].v); }
  p.setValuesAtTimes(times, vals);
  for (i = 0; i < ks.length; i++) {
    var e = ks[i], key = p.nearestKeyIndex(times[i]);
    try { if (e.ii !== undefined) p.setInterpolationTypeAtKey(key, e.ii, e.oi); } catch (x1) {}
    try { if (e.tc !== undefined) { p.setTemporalContinuousAtKey(key, e.tc); p.setTemporalAutoBezierAtKey(key, e.ab); } } catch (x2) {}
    if (e.ie && !e.ab) {
      try {
        var inE = [], outE = [];
        for (var d = 0; d < e.ie.length; d++) { inE.push(new KeyframeEase(e.ie[d][0] / map.k, e.ie[d][1])); outE.push(new KeyframeEase(e.oe[d][0] / map.k, e.oe[d][1])); }
        p.setTemporalEaseAtKey(key, inE, outE);
      } catch (x3) {}
    }
    if (e.si) { try { p.setSpatialTangentsAtKey(key, e.si, e.so); p.setSpatialContinuousAtKey(key, e.sc); p.setSpatialAutoBezierAtKey(key, e.sab); } catch (x4) {} }
  }
}
function nt_readProps(group, withKeys) {
  var out = [];
  for (var i = 1; i <= group.numProperties; i++) {
    var p = group.property(i), e = { i: i };
    if (p.propertyType === PropertyType.PROPERTY) {
      var vt = p.propertyValueType;
      if (vt === PropertyValueType.NO_VALUE || vt === PropertyValueType.CUSTOM_VALUE || vt === PropertyValueType.LAYER_INDEX || vt === PropertyValueType.MASK_INDEX) continue;
      try { e.v = p.value; } catch (x) { continue; }
      if (p.canSetExpression && p.expressionEnabled && p.expression) e.x = p.expression;
      if (withKeys && p.numKeys > 0) { e.k = nt_readKeys(p); $.global.nt_keyCount = ($.global.nt_keyCount || 0) + p.numKeys; }
      out.push(e);
    } else { e.g = nt_readProps(p, withKeys); if (e.g.length) out.push(e); }
  }
  return out;
}
function nt_writeProps(group, list, map) {
  for (var i = 0; i < list.length; i++) {
    var e = list[i], p; try { p = group.property(e.i); } catch (x) { continue; }
    if (!p) continue;
    if (e.g) { nt_writeProps(p, e.g, map); continue; }
    try {
      while (p.numKeys) p.removeKey(1);
      if (e.k && map) nt_writeKeys(p, e.k, map);
      else nt_setV(p, e.v, 0);
      if (e.x) p.expression = e.x;
    } catch (y) {}
  }
}
function nt_styleCopy(withKeys) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var l = comp.selectedLayers[0]; if (!l) return nt_err('NO_SELECTION');
  $.global.nt_keyCount = 0;
  var fxGroup = l.property('ADBE Effect Parade'), fx = [];
  for (var i = 1; i <= fxGroup.numProperties; i++) { var f = fxGroup.property(i); fx.push({ match: f.matchName, name: f.name, props: nt_readProps(f, withKeys) }); }
  var tr = l.property('ADBE Transform Group');
  $.global.nt_style = {
    layer: l.name, inPoint: l.inPoint, duration: l.outPoint - l.inPoint, keys: $.global.nt_keyCount, effects: fx,
    opacity: tr.property('ADBE Opacity').value, scale: tr.property('ADBE Scale').value, rotation: tr.property('ADBE Rotate Z').value,
    blend: l.blendingMode, motionBlur: l.motionBlur, threeD: l.threeDLayer
  };
  var names = []; for (var j = 0; j < fx.length; j++) names.push(fx[j].name);
  return nt_ok({ layer: l.name, effects: names, keys: $.global.nt_keyCount, duration: l.outPoint - l.inPoint });
}
// o.timing: 'shift' keeps the original timing from the clip's start; 'fit' stretches it to each clip's length.
function nt_setV(p, v, t) { if (!p) return; if (p.numKeys > 0) p.setValueAtTime(t, v); else p.setValue(v); }
function nt_stylePaste(o) {
  var s = $.global.nt_style; if (!s) return nt_err('NO_STYLE');
  return nt_run('Paste style', function (comp) {
    var sel = comp.selectedLayers; if (!sel.length) return nt_err('NO_SELECTION');
    var n = 0, fitted = 0;
    for (var i = 0; i < sel.length; i++) {
      var l = sel[i]; if (l instanceof CameraLayer || l instanceof LightLayer) continue;
      var map = null;
      if (o.keys && s.keys) {
        var d = l.outPoint - l.inPoint, k = (o.timing === 'fit' && s.duration > 0 && d > 0) ? d / s.duration : 1;
        map = { a: s.inPoint, b: l.inPoint, k: k };
        if (k !== 1) fitted++;
      }
      if (o.effects) {
        var fxg = l.property('ADBE Effect Parade');
        if (o.replace) for (var r = fxg.numProperties; r >= 1; r--) fxg.property(r).remove();
        for (var j = 0; j < s.effects.length; j++) {
          var fx = fxg.addProperty(s.effects[j].match);
          try { fx.name = s.effects[j].name; } catch (x) {}
          nt_writeProps(fx, s.effects[j].props, map);
        }
      }
      if (o.transform) {
        var tr = l.property('ADBE Transform Group');
        nt_setV(tr.property('ADBE Scale'), l.threeDLayer && s.scale.length < 3 ? [s.scale[0], s.scale[1], 100] : (!l.threeDLayer && s.scale.length > 2 ? [s.scale[0], s.scale[1]] : s.scale), comp.time);
        nt_setV(tr.property('ADBE Rotate Z'), s.rotation, comp.time);
      }
      if (o.blend) { try { l.blendingMode = s.blend; } catch (eB) {} nt_setV(l.property('ADBE Transform Group').property('ADBE Opacity'), s.opacity, comp.time); try { l.motionBlur = s.motionBlur; } catch (eM) {} }
      n++;
    }
    return nt_ok({ count: n, fitted: fitted });
  });
}

// ───────────────────────── SEQUENCE (selected layers one after another)
// order: 'stack' (top to bottom in the timeline) or 'selection' (the order you clicked them)
// start: 'first' (earliest selected clip) or 'playhead'. gap: frames between clips, negative = overlap.
function nt_sequence(order, start, gap) {
  return nt_run('Sequence layers', function (comp) {
    var sel = comp.selectedLayers, list = [], i;
    for (i = 0; i < sel.length; i++) list.push(sel[i]);
    if (list.length < 2) return nt_err('NEED_TWO');
    // 'bottom' (default): bottom layer plays first. 'stack': top layer first. 'selection' / 'selection-rev': click order.
    if (order === 'stack') list.sort(function (a, b) { return a.index - b.index; });
    else if (order === 'selection-rev') list.reverse();
    else if (order !== 'selection') list.sort(function (a, b) { return b.index - a.index; });
    var t;
    if (start === 'playhead') t = comp.time;
    else { t = list[0].inPoint; for (i = 1; i < list.length; i++) if (list[i].inPoint < t) t = list[i].inPoint; }
    var step = (gap || 0) * comp.frameDuration;
    for (i = 0; i < list.length; i++) {
      var L = list[i], locked = L.locked; L.locked = false;
      L.startTime += t - L.inPoint;
      t = L.outPoint + step;
      L.locked = locked;
    }
    return nt_ok({ count: list.length, end: t - step });
  });
}

// ───────────────────────── EFFECTS
function nt_listEffects() {
  var out = [];
  for (var i = 0; i < app.effects.length; i++) { var e = app.effects[i]; if (e.displayName) out.push({ n: e.displayName, m: e.matchName, c: e.category }); }
  return nt_ok({ effects: out });
}
function nt_applyEffect(match, name, forceAdjustment) {
  return nt_run('Apply ' + name, function (comp) {
    var sel = comp.selectedLayers, targets = [];
    for (var i = 0; i < sel.length; i++) if (!(sel[i] instanceof CameraLayer) && !(sel[i] instanceof LightLayer)) targets.push(sel[i]);
    var created = false;
    if (!targets.length || forceAdjustment) {
      var adj = comp.layers.addSolid([1, 1, 1], name, comp.width, comp.height, comp.pixelAspect, comp.duration);
      adj.adjustmentLayer = true; adj.label = 5;
      if (sel.length) adj.moveBefore(sel[0]);
      targets = [adj]; created = true;
    }
    for (var j = 0; j < targets.length; j++) {
      var fxg = targets[j].property('ADBE Effect Parade');
      if (!fxg.canAddProperty(match)) return nt_err('CANNOT_ADD');
      fxg.addProperty(match);
    }
    return nt_ok({ count: targets.length, adjustment: created });
  });
}

// ───────────────────────── UNDO (Edit > Undo)
function nt_undo() {
  try { app.executeCommand(16); return nt_ok({}); } catch (e) { return nt_err(String(e.message || e)); }
}

// ───────────────────────── SNAP / SEQUENCE LAYERS ON BEATS
// mode "snap": each selected layer starts on the nearest beat.
// mode "sequence": selected layers play one after another, one per beat (trimmed to the next beat).
// order (sequence): 'stack' top layer first (default), 'bottom' bottom layer first, 'selection' click order.
// Beats are put on the frame grid of the comp (like the markers), and the first layer goes on the beat
// nearest to where the clips start: before, a clip starting a hair after a beat jumped to the next one.
function nt_beatGrid(comp, times) {
  var fd = comp.frameDuration || 1 / 30, out = [], last = -1e9;
  for (var i = 0; i < times.length; i++) { var t = Math.round(times[i] / fd) * fd; if (t - last > fd / 2) { out.push(t); last = t; } }
  return out;
}
function nt_snapLayers(times, mode, skipIndex, order) {
  return nt_run(mode === 'sequence' ? 'Sequence on beats' : 'Snap to beats', function (comp) {
    var sel = comp.selectedLayers, list = [];
    for (var i = 0; i < sel.length; i++) if (sel[i].index !== skipIndex && !(sel[i] instanceof CameraLayer) && !(sel[i] instanceof LightLayer)) list.push(sel[i]);
    if (!list.length) return nt_err('NO_SELECTION');
    if (!times || !times.length) return nt_err('NO_BEATS');
    times = nt_beatGrid(comp, times);
    var n = 0;
    if (mode === 'sequence') {
      if (order === 'bottom') list.sort(function (a, b) { return b.index - a.index; });
      else if (order !== 'selection') list.sort(function (a, b) { return a.index - b.index; });
      var t0 = list[0].inPoint; for (i = 1; i < list.length; i++) if (list[i].inPoint < t0) t0 = list[i].inPoint;
      var first = 0;
      for (var f = 1; f < times.length; f++) if (Math.abs(times[f] - t0) < Math.abs(times[first] - t0)) first = f;
      for (var j = 0; j < list.length && first + j < times.length; j++) {
        var L = list[j], start = times[first + j], end = times[first + j + 1];
        var locked = L.locked; L.locked = false;
        L.startTime += start - L.inPoint;
        if (end !== undefined && end > start) { try { L.outPoint = end; } catch (e1) {} }
        L.locked = locked; n++;
      }
    } else {
      for (var k = 0; k < list.length; k++) {
        var M = list[k], best = times[0];
        for (var b = 1; b < times.length; b++) if (Math.abs(times[b] - M.inPoint) < Math.abs(best - M.inPoint)) best = times[b];
        var lk = M.locked; M.locked = false; M.startTime += best - M.inPoint; M.locked = lk; n++;
      }
    }
    return nt_ok({ count: n });
  });
}

// ───────────────────────── DUPLICATE PRECOMP (independent copy)
// Copies the comp behind each selected precomp layer, so editing the copy never changes the original.
// deep: also copies the precomps nested inside (otherwise they stay shared).
// mode 'new': adds a new layer above using the copy. mode 'unique': the selected layer itself switches to the copy.
function nt_dupComp(c, deep, memo) {
  if (memo[c.id]) return memo[c.id];
  var d = c.duplicate();
  d.name = nt_copyName(c.name);
  memo[c.id] = d;
  if (deep) {
    for (var i = 1; i <= d.numLayers; i++) {
      var L = d.layer(i);
      if (L.source && L.source instanceof CompItem) { try { L.replaceSource(nt_dupComp(L.source, deep, memo), false); } catch (e) {} }
    }
  }
  return d;
}
function nt_copyName(n) {
  var base = n.replace(/ copy( \d+)?$/, ''), name = base + ' copy', k = 2, taken = {};
  for (var i = 1; i <= app.project.numItems; i++) taken[app.project.item(i).name] = true;
  while (taken[name]) { name = base + ' copy ' + k; k++; }
  return name;
}
function nt_dupPrecomp(mode, deep) {
  return nt_run('Duplicate precomp', function (comp) {
    var sel = comp.selectedLayers, list = [], i;
    for (i = 0; i < sel.length; i++) if (sel[i].source && sel[i].source instanceof CompItem) list.push(sel[i]);
    if (!list.length) return nt_err('NO_PRECOMP');
    var memo = {}, names = [];
    for (i = 0; i < list.length; i++) {
      var L = list[i], copy = nt_dupComp(L.source, deep, memo), target = L;
      if (mode !== 'unique') { target = L.duplicate(); }
      var locked = target.locked; target.locked = false;
      target.replaceSource(copy, false);
      if (mode !== 'unique') target.name = copy.name;
      target.locked = locked;
      names.push(copy.name);
    }
    var nested = 0; for (var k in memo) if (memo.hasOwnProperty(k)) nested++;
    return nt_ok({ count: list.length, names: names, comps: nested });
  });
}

// ───────────────────────── AUDIO FROM VIDEO (MP4, MOV…)
// The panel can't read the sound inside most videos. After Effects renders the sound of the part we need
// (source time from → to, never the whole file) to the temp folder, and the panel reads that instead.
// The format comes from a built-in output-module template (WAV, else AIFF): recent versions don't let
// scripts change the "Format" setting directly.
function nt_pickTemplate(om) {
  var t = om.templates, i;
  for (i = 0; i < t.length; i++) if (/wav/i.test(t[i])) return { name: t[i], ext: 'wav' };
  for (i = 0; i < t.length; i++) if (/aif/i.test(t[i])) return { name: t[i], ext: 'aif' };
  return null;
}
function nt_extractAudio(index, from, to) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var l = nt_L(comp, index); if (!l || !l.hasAudio || !l.source) return nt_err('NO_AUDIO');
  var src = l.source;
  from = Math.max(0, from || 0); to = (to && to > from) ? Math.min(to, src.duration) : src.duration;
  if (to - from < 0.05) return nt_err('This part is too short');
  var base = Folder.temp.fsName + '/uitoolkit_audio_' + src.id + '_' + Math.round(from * 1000) + '_' + Math.round(to * 1000);
  var cached = [new File(base + '.wav'), new File(base + '.aif')];
  for (var c = 0; c < cached.length; c++) if (cached[c].exists && cached[c].length > 1000) return nt_ok({ path: cached[c].fsName, from: from, cached: true });
  // No undo group here: rendering inside one makes After Effects warn "Undo group mismatch".
  var rq = app.project.renderQueue, saved = [], tmp = null, item = null, i, out = null, tpl = null;
  try {
    tmp = app.project.items.addComp('uitoolkit audio (temp)', 64, 64, 1, to - from, 25);
    var t = tmp.layers.add(src); t.startTime = -from; t.enabled = false; t.audioEnabled = true;
    for (i = 1; i <= rq.numItems; i++) { saved.push(rq.item(i).render); try { rq.item(i).render = false; } catch (e0) {} }
    item = rq.items.add(tmp);
    var om = item.outputModule(1);
    tpl = nt_pickTemplate(om);
    if (tpl) om.applyTemplate(tpl.name);
    else { try { om.setSettings({ 'Format': 'WAV' }); tpl = { ext: 'wav' }; } catch (e5) { throw new Error('no WAV or AIFF output template'); } }
    try { om.setSettings({ 'Output Audio': 'On' }); } catch (e1) {}
    om.file = new File(base + '.' + tpl.ext);
    rq.render();
    out = om.file;
  } catch (e) {
    return nt_err('Can’t extract the audio here (' + (e.message || e) + '). Export it as WAV and use that layer.');
  } finally {
    try { if (item) item.remove(); } catch (e2) {}
    for (i = 0; i < saved.length && i < rq.numItems; i++) { try { rq.item(i + 1).render = saved[i]; } catch (e3) {} }
    try { if (tmp) tmp.remove(); } catch (e4) {}
  }
  // After Effects may change the extension: look for what was written
  var found = null, tries = [out, new File(base + '.' + tpl.ext), new File(base + '.wav'), new File(base + '.aif'), new File(base + '.aiff')];
  for (var k = 0; k < tries.length; k++) if (tries[k] && tries[k].exists && tries[k].length > 1000) { found = tries[k]; break; }
  if (!found) return nt_err('Can’t extract the audio here. Export it as WAV and use that layer.');
  return nt_ok({ path: found.fsName, from: from });
}

// ───────────────────────── CUT ON BEATS (like the razor: one layer per piece)
// Every selected clip is split at each beat that falls inside it. The audio layer is left alone
// unless it is the only one selected.
function nt_splitAt(times, skipIndex) {
  return nt_run('Cut on beats', function (comp) {
    var sel = comp.selectedLayers, list = [], i, k;
    for (i = 0; i < sel.length; i++) if (!(sel[i] instanceof CameraLayer) && !(sel[i] instanceof LightLayer)) list.push(sel[i]);
    if (list.length > 1) { var keep = []; for (i = 0; i < list.length; i++) if (list[i].index !== skipIndex) keep.push(list[i]); list = keep; }
    if (!list.length) return nt_err('NO_SELECTION');
    if (!times || !times.length) return nt_err('NO_BEATS');
    var fd = comp.frameDuration, cuts = 0, layers = 0, made = [];
    for (i = 0; i < list.length; i++) {
      var L = list[i], locked = L.locked, cur = L, did = false;
      L.locked = false;
      for (k = 0; k < times.length; k++) {
        var t = Math.round(times[k] / fd) * fd;
        if (t <= cur.inPoint + fd * 1.5 || t >= cur.outPoint - fd * 1.5) continue;
        var piece = cur.duplicate();
        cur.outPoint = t; piece.inPoint = t;
        made.push(cur); cur = piece; cuts++; did = true;
      }
      made.push(cur);
      if (did) layers++;
      L.locked = locked;
    }
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    for (i = 0; i < made.length; i++) try { made[i].selected = true; } catch (e) {}
    if (!cuts) return nt_err('NO_CUTS');
    return nt_ok({ count: cuts, layers: layers });
  });
}

// ───────────────────────── SPLIT TEXT (each word / line / letter on its own layer, in place)
// Works on point text. Each piece keeps the look and the transform of the original layer;
// only its anchor point is shifted, so it sits exactly where it was in the full text.
function nt_textRect(m, td, s, t) {
  td.text = s; m.property('ADBE Text Properties').property('ADBE Text Document').setValue(td);
  return m.sourceRectAtTime(t, false);
}
function nt_right(r) { return r.width > 0 ? r.left + r.width : 0; }
function nt_clearKeys(p) { for (var k = p.numKeys; k >= 1; k--) p.removeKey(k); try { if (p.expression) p.expression = ''; } catch (e) {} }
function nt_splitText(mode, centerAnchor, keepOriginal) {
  return nt_run('Split text', function (comp) {
    var sel = comp.selectedLayers, list = [], i, made = [];
    for (i = 0; i < sel.length; i++) if (sel[i] instanceof TextLayer) list.push(sel[i]);
    if (!list.length) return nt_err('NO_TEXT');
    var t = comp.time, pieces = 0, boxes = 0;
    for (i = 0; i < list.length; i++) {
      var L = list[i], locked = L.locked; L.locked = false;
      var srcProp = L.property('ADBE Text Properties').property('ADBE Text Document');
      var td0 = srcProp.valueAtTime(t, false);
      if (td0.boxText) { boxes++; L.locked = locked; continue; }
      var J = td0.justification;
      // a hidden copy used only to measure the text
      var m = L.duplicate(); m.enabled = false;
      var mp = m.property('ADBE Text Properties').property('ADBE Text Document');
      nt_clearKeys(mp);
      try { var an = m.property('ADBE Text Properties').property('ADBE Text Animators'); for (var a = an.numProperties; a >= 1; a--) an.property(a).remove(); } catch (eA) {}
      var tdL = mp.value; tdL.justification = ParagraphJustification.LEFT_JUSTIFY;
      var tdJ = mp.value; tdJ.justification = J;
      var lines = String(td0.text).split(/\r\n|\r|\n|\u0003/), units = [], li, bl = null;
      try { var tdB = mp.value; tdB.text = td0.text; tdB.justification = J; mp.setValue(tdB); var b0 = mp.value.baselineLocs; if (b0 && b0.length >= lines.length * 4) bl = b0; } catch (eB) { bl = null; }
      for (li = 0; li < lines.length; li++) {
        var line = lines[li];
        if (!/\S/.test(line)) continue;
        var rL = nt_textRect(m, tdL, line, t), rJ = nt_textRect(m, tdJ, line, t);
        var shift = rJ.left - rL.left;
        var above = lines.slice(0, li + 1).join('\r');
        var dy = li ? (function () { var a1 = nt_textRect(m, tdL, above, t), a2 = nt_textRect(m, tdL, line, t); return (a1.top + a1.height) - (a2.top + a2.height); })() : 0;
        if (bl) { dy = bl[li * 4 + 1] - bl[1]; shift = bl[li * 4]; } // line start and baseline, straight from After Effects
        var re = mode === 'letters' ? /\S/g : mode === 'lines' ? /\S(.*\S)?/g : /\S+/g, mt;
        while ((mt = re.exec(line)) !== null) {
          var u = mt[0], pre = line.substring(0, mt.index);
          var d = pre ? nt_right(nt_textRect(m, tdL, pre + u, t)) - nt_right(nt_textRect(m, tdL, u, t)) : 0;
          units.push({ text: u, dx: shift + d, dy: dy });
        }
      }
      m.remove();
      if (units.length < 2) { L.locked = locked; continue; } // nothing to split
      for (var k = 0; k < units.length; k++) {
        var P = L.duplicate(), sp = P.property('ADBE Text Properties').property('ADBE Text Document');
        nt_clearKeys(sp);
        var tdP = sp.value; tdP.text = units[k].text; tdP.justification = ParagraphJustification.LEFT_JUSTIFY; sp.setValue(tdP);
        P.name = units[k].text;
        var ap = P.property('ADBE Transform Group').property('ADBE Anchor Point');
        nt_offsetVec(ap, -units[k].dx, -units[k].dy);
        if (centerAnchor) nt_moveAnchor(P, 0.5, 0.5, t);
        P.enabled = true; made.push(P); pieces++;
      }
      if (keepOriginal) { L.enabled = false; L.locked = locked; } else { L.locked = false; L.remove(); }
    }
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    for (i = 0; i < made.length; i++) made[i].selected = true;
    if (!pieces) return nt_err(boxes ? 'BOX_TEXT' : 'NOTHING_TO_SPLIT');
    return nt_ok({ count: pieces, layers: list.length - boxes, boxes: boxes });
  });
}

// ───────────────────────── AUTO CAPTIONS (the panel transcribes, this creates the text layers)
// items: [{ a, b, text }] in comp time. A text layer named "Caption style" is used as the look
// (font, size, effects, animation); otherwise a clean white caption with a thin outline.
function nt_findTemplate(comp) {
  for (var i = 1; i <= comp.numLayers; i++) { var L = comp.layer(i); if (L instanceof TextLayer && /^captions? style$/i.test(L.name)) return L; }
  return null;
}
function nt_captionInfo() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var tpl = nt_findTemplate(comp);
  return nt_ok({ template: tpl ? tpl.name : null });
}
function nt_captions(items, o) {
  o = o || {};
  return nt_run('Auto captions', function (comp) {
    if (!items || !items.length) return nt_err('NO_WORDS');
    var tpl = nt_findTemplate(comp), fd = comp.frameDuration, made = [], i;
    var w = comp.width, h = comp.height, fs = Math.round(h * (o.size || 0.06));
    var clip = null; try { if (o.index) clip = nt_L(comp, o.index); } catch (eC) {}
    for (var n = 0; n < items.length; n++) {
      var it = items[n], text = String(it.text).replace(/(^|\s)[\-\u2010-\u2015\u2212~]+/g, '$1').replace(/[\-\u2010-\u2015\u2212~]+(\s|$)/g, '$1').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''); // text only, no dashes
      if (!text) continue;
      if (o.upper) text = text.toUpperCase();
      var a = Math.round(it.a / fd) * fd, b = Math.min(comp.duration, Math.max(a + fd * 2, Math.round(it.b / fd) * fd)), l, src, td;
      if (a >= comp.duration - fd) continue;
      if (tpl) {
        var lk = tpl.locked; tpl.locked = false;
        l = tpl.duplicate(); tpl.locked = lk; l.locked = false;
        src = l.property('ADBE Text Properties').property('ADBE Text Document');
        nt_clearKeys(src);
        td = src.value; td.text = text; src.setValue(td);
        l.startTime += a - tpl.inPoint; // the template's animation follows each caption
        l.inPoint = a; try { l.outPoint = b; } catch (e1) {}
        l.enabled = true;
      } else {
        l = comp.layers.addText(text);
        src = l.property('ADBE Text Properties').property('ADBE Text Document');
        td = src.value;
        td.fontSize = fs; td.fillColor = [1, 1, 1]; td.justification = ParagraphJustification.CENTER_JUSTIFY;
        try { td.applyStroke = true; td.strokeColor = [0, 0, 0]; td.strokeWidth = Math.max(2, Math.round(fs * 0.07)); td.strokeOverFill = false; } catch (e2) {}
        src.setValue(td);
        var ap = l.property('ADBE Transform Group').property('ADBE Anchor Point');
        try { var rc = l.sourceRectAtTime(a, false); ap.setValue([rc.left + rc.width / 2, rc.top + rc.height / 2]); } catch (eR) { ap.setValue([0, -fs * 0.35]); }
        try { ap.expression = '// uitoolkit: keeps the caption centered\nvar r = sourceRectAtTime(time, false);\n[r.left + r.width / 2, r.top + r.height / 2]'; } catch (eX) {}
        // bottom captions: a bit higher in a vertical comp (out of the app buttons of TikTok, Reels, Shorts)
        l.property('ADBE Transform Group').property('ADBE Position').setValue([w / 2, o.pos === 'center' ? h / 2 : (h > w ? h * 0.7 : h * 0.82)]);
        l.inPoint = a; l.outPoint = b;
        l.label = 11;
      }
      l.name = text.length > 40 ? text.substring(0, 39) + '...' : text;
      made.push(l);
    }
    // Staircase in the timeline: 'up' (default) puts the first caption right above the clip and each next one
    // above the previous; 'down' does the opposite (first caption on top).
    var seq = o.stair === 'down' ? made.slice().reverse() : made, anchor = clip;
    for (i = 0; i < seq.length; i++) { try { if (anchor) seq[i].moveBefore(anchor); } catch (eM) {} anchor = seq[i]; }
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    for (i = 0; i < made.length; i++) made[i].selected = true;
    return nt_ok({ count: made.length, template: tpl ? tpl.name : null });
  });
}

// where the panel lives (to find the transcription program shipped with it)
function nt_extPath() { try { return nt_ok({ path: File($.fileName).parent.parent.fsName }); } catch (e) { return nt_err(String(e)); } }

// ───────────────────────── TEXT TOOLS: select every text layer, move / scale many at once, stair order
function nt_selectText() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var n = 0;
  for (var i = 1; i <= comp.numLayers; i++) { var L = comp.layer(i), t = L instanceof TextLayer && !L.locked && L.enabled; L.selected = t; if (t) n++; }
  if (!n) return nt_err('NO_TEXT_IN_COMP');
  return nt_ok({ count: n });
}
// first selected layer's position and scale (shown in the panel's fields)
function nt_xformInfo() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var l = comp.selectedLayers[0]; if (!l || l instanceof CameraLayer || l instanceof LightLayer) return nt_err('NO_SELECTION');
  var tg = l.property('ADBE Transform Group'), p = tg.property('ADBE Position').valueAtTime(comp.time, false), s = tg.property('ADBE Scale').valueAtTime(comp.time, false);
  return nt_ok({ x: p[0], y: p[1], s: s[0], count: comp.selectedLayers.length });
}
// o: { x, y, s } — any of them. Fixed values are set; animated ones are moved by the same amount (or scaled by the same ratio).
function nt_setXform(o) {
  return nt_run('Move & scale', function (comp) {
    var sel = comp.selectedLayers, n = 0, t = comp.time;
    if (!sel.length) return nt_err('NO_SELECTION');
    for (var i = 0; i < sel.length; i++) {
      var l = sel[i]; if (l instanceof CameraLayer || l instanceof LightLayer) continue;
      var tg = l.property('ADBE Transform Group'), lk = l.locked; l.locked = false;
      if (o.x !== undefined || o.y !== undefined) {
        var pos = tg.property('ADBE Position');
        if (pos.dimensionsSeparated) {
          var px = tg.property('ADBE Position_0'), py = tg.property('ADBE Position_1');
          if (o.x !== undefined) nt_offset(px, o.x - px.valueAtTime(t, false));
          if (o.y !== undefined) nt_offset(py, o.y - py.valueAtTime(t, false));
        } else {
          var cur = pos.valueAtTime(t, false), dx = o.x !== undefined ? o.x - cur[0] : 0, dy = o.y !== undefined ? o.y - cur[1] : 0;
          if (dx || dy) nt_offsetVec(pos, dx, dy);
        }
      }
      if (o.s !== undefined) {
        var sc = tg.property('ADBE Scale'), now = sc.valueAtTime(t, false), r = now[0] ? o.s / now[0] : 1;
        var mul = function (v) { var w = []; for (var d = 0; d < v.length; d++) w.push(v[d] * r); return w; };
        if (sc.numKeys) { for (var k = 1; k <= sc.numKeys; k++) sc.setValueAtKey(k, mul(sc.keyValue(k))); }
        else { var v = sc.value, nv = [o.s, o.s]; if (v.length > 2) nv.push(o.s); sc.setValue(nv); }
      }
      l.locked = lk; n++;
    }
    return nt_ok({ count: n });
  });
}
// Reverses the stacking order of the selected layers (staircase up ⇄ down). Their times don't change.
function nt_reverseStack() {
  return nt_run('Invert layer order', function (comp) {
    var sel = comp.selectedLayers, L = [], i;
    for (i = 0; i < sel.length; i++) L.push(sel[i]);
    if (L.length < 2) return nt_err('NEED_TWO');
    L.sort(function (a, b) { return a.index - b.index; });
    var locks = []; for (i = 0; i < L.length; i++) { locks.push(L[i].locked); L[i].locked = false; }
    var top = L[0], R = L.slice().reverse();
    if (R[0] !== top) R[0].moveBefore(top);
    for (i = 1; i < R.length; i++) R[i].moveAfter(R[i - 1]);
    for (i = 0; i < L.length; i++) L[i].locked = locks[i];
    return nt_ok({ count: L.length });
  });
}

// ───────────────────────── PRESETS
// A preset is a JSON tree of a layer's properties (by match name), with values, keyframes and expressions.
// Kinds: 'fx' (effects), 'expr' (expressions), 'text' (look of a text: style, animators, effects), 'layer' (everything).
var NT_TD = ['applyFill', 'fillColor', 'applyStroke', 'strokeColor', 'strokeWidth', 'strokeOverFill', 'font', 'fontSize', 'justification', 'tracking', 'autoLeading', 'leading', 'baselineShift', 'horizontalScale', 'verticalScale', 'fauxBold', 'fauxItalic', 'allCaps', 'smallCaps', 'tsume'];
function nt_tdOut(td, withText) {
  var o = {};
  for (var i = 0; i < NT_TD.length; i++) { try { var v = td[NT_TD[i]]; if (v !== undefined && v !== null) o[NT_TD[i]] = v; } catch (e) {} }
  if (withText) o.text = String(td.text);
  return o;
}
function nt_tdIn(td, o, withText) {
  if (withText && o.text !== undefined) td.text = o.text;
  for (var i = 0; i < NT_TD.length; i++) { var k = NT_TD[i]; if (o[k] !== undefined) { try { td[k] = o[k]; } catch (e) {} } }
  return td;
}
function nt_valOut(p, v, withText) {
  var vt = p.propertyValueType;
  if (vt === PropertyValueType.SHAPE) return { shape: { v: v.vertices, i: v.inTangents, o: v.outTangents, c: v.closed } };
  if (vt === PropertyValueType.TEXT_DOCUMENT) return { td: nt_tdOut(v, withText) };
  return v;
}
function nt_valIn(p, v, withText) {
  if (v && v.shape) { var s = new Shape(); s.vertices = v.shape.v; s.inTangents = v.shape.i; s.outTangents = v.shape.o; s.closed = v.shape.c; return s; }
  if (v && v.td) return nt_tdIn(p.value, v.td, withText);
  if (v instanceof Array) { // 2D ⇄ 3D
    try { var cur = p.value; if (cur instanceof Array && cur.length !== v.length) { var w = []; for (var i = 0; i < cur.length; i++) w.push(i < v.length ? v[i] : cur[i]); return w; } } catch (e) {}
  }
  return v;
}
// o: { values, keys, exprOnly, withText, t0 }
function nt_ser(p, o) {
  if (p.propertyType === PropertyType.PROPERTY) {
    var vt = p.propertyValueType;
    if (vt === PropertyValueType.NO_VALUE || vt === PropertyValueType.CUSTOM_VALUE || vt === PropertyValueType.MARKER) return null;
    var e = { m: p.matchName };
    try { if (p.canSetExpression && p.expression) { e.x = p.expression; if (!p.expressionEnabled) e.xo = 1; } } catch (x0) {}
    if (o.exprOnly) { if (!e.x) return null; e.label = p.name; return e; }
    try { if (p.isSeparationLeader) e.sep = p.dimensionsSeparated ? 1 : 0; } catch (x1) {}
    if (!e.sep) {
      if (p.numKeys > 0 && vt !== PropertyValueType.TEXT_DOCUMENT) {
        var ks = nt_readKeys(p);
        for (var k = 0; k < ks.length; k++) ks[k].v = nt_valOut(p, ks[k].v, o.withText);
        e.k = ks; $.global.nt_keyCount = ($.global.nt_keyCount || 0) + ks.length;
      } else { try { e.v = nt_valOut(p, p.valueAtTime(o.t0, true), o.withText); } catch (x2) { if (!e.x) return null; } }
    }
    return e;
  }
  var g = { m: p.matchName, c: [] }, par = null;
  if (p.propertyType === PropertyType.INDEXED_GROUP) g.ix = 1;
  try { par = p.parentProperty; } catch (x3) {}
  if (par && par.propertyType === PropertyType.INDEXED_GROUP) { g.n = p.name; try { if (!p.enabled) g.off = 1; } catch (x4) {} }
  if (p.matchName === 'ADBE Mask Atom') { try { g.mm = p.maskMode; g.inv = p.inverted; } catch (x5) {} }
  for (var i = 1; i <= p.numProperties; i++) { var c = null; try { c = nt_ser(p.property(i), o); } catch (x6) {} if (c) g.c.push(c); }
  if (!g.c.length && (o.exprOnly || (!g.ix && !g.n))) return null;
  return g;
}
// Walks a path of steps {m} (match name) or {i} (index) from the layer: references are taken fresh
// each time, because adding a property makes After Effects drop older references.
function nt_at(layer, path) { var p = layer; for (var i = 0; i < path.length; i++) { p = path[i].i ? p.property(path[i].i) : p.property(path[i].m); if (!p) return null; } return p; }
function nt_des(layer, path, node, o) {
  for (var j = 0; j < node.c.length; j++) {
    var c = node.c[j], group = nt_at(layer, path), step = null;
    if (!group) return;
    if (node.ix && !o.exprOnly) {
      try { if (group.canAddProperty(c.m)) { group.addProperty(c.m); step = { i: nt_at(layer, path).numProperties }; } } catch (x0) {}
      if (!step) continue;
      var added = nt_at(layer, path.concat([step]));
      if (c.n) { try { added.name = c.n; } catch (x1) {} }
      if (c.mm !== undefined) { try { added.maskMode = c.mm; added.inverted = c.inv; } catch (x2) {} }
    } else if (node.ix) { // expressions only: find the same effect / animator by name
      var f = null; try { f = c.n ? group.property(c.n) : null; } catch (x3) {}
      if (!f) { try { f = group.property(c.m); } catch (x4) {} }
      if (!f) continue;
      step = { i: f.propertyIndex };
    } else {
      // only a property really there counts: a text animator's Opacity, Position, Scale… (and shape
      // operators) must be added first. Read by name alone, After Effects hands back an inactive one that
      // takes keyframes without showing anything (the text stayed still)
      var ex = nt_child(group, c.m);
      if (!ex && !o.exprOnly) { try { if (group.canAddProperty(c.m)) { group.addProperty(c.m); ex = nt_child(nt_at(layer, path), c.m); } } catch (x6) {} }
      if (!ex && (o.exprOnly || !nt_addable(group))) { try { ex = group.property(c.m); } catch (x5) {} }
      if (!ex) continue;
      step = { m: c.m };
    }
    var sub = path.concat([step]);
    if (c.c && c.ix && !o.exprOnly && !node.ix) { // a nested list (animators, masks, shape contents): the preset's version replaces it
      var gg = nt_at(layer, sub); if (gg) for (var r = gg.numProperties; r >= 1; r--) { try { gg.property(r).remove(); } catch (x8) {} }
    }
    if (c.c) { nt_des(layer, sub, c, o); if (c.off) { try { nt_at(layer, sub).enabled = false; } catch (x7) {} } }
    else { var p = nt_at(layer, sub); if (p) nt_setProp(p, c, o); }
  }
}
// the child of a group with that match name, only when it is really in the group (counted by numProperties)
function nt_child(g, m) {
  try { for (var i = 1; i <= g.numProperties; i++) { var c = g.property(i); if (c && c.matchName === m) return c; } } catch (e) {}
  return null;
}
// groups whose properties exist only once added (text animator properties, shape contents)
function nt_addable(g) { try { return /^ADBE (Text Animator Properties|Vectors Group|Vector Group)$/.test(g.matchName); } catch (e) { return false; } }
function nt_setProp(p, c, o) {
  try {
    if (!o.exprOnly) {
      if (c.sep !== undefined) { try { p.dimensionsSeparated = !!c.sep; } catch (x0) {} }
      if (c.k) {
        while (p.numKeys) p.removeKey(1);
        var ks = []; for (var k = 0; k < c.k.length; k++) { var e = {}; for (var q in c.k[k]) if (c.k[k].hasOwnProperty(q)) e[q] = c.k[k][q]; e.v = nt_valIn(p, e.v, o.withText); ks.push(e); }
        nt_writeKeys(p, ks, o.map);
      } else if (c.v !== undefined && !c.sep) {
        if (p.numKeys && p.propertyValueType !== PropertyValueType.TEXT_DOCUMENT) while (p.numKeys) p.removeKey(1);
        if (p.propertyValueType === PropertyValueType.TEXT_DOCUMENT && p.numKeys) p.setValueAtTime(o.t, nt_valIn(p, c.v, o.withText));
        else p.setValue(nt_valIn(p, c.v, o.withText));
      }
    }
    if (c.x !== undefined && !o.noExpr && p.canSetExpression) { p.expression = c.x; if (c.xo) p.expressionEnabled = false; }
  } catch (y) {}
}
function nt_layerKind(l) {
  if (l instanceof TextLayer) return 'text';
  if (l instanceof ShapeLayer) return 'shape';
  if (l.nullLayer) return 'null';
  if (l.adjustmentLayer) return 'adjustment';
  if (l.source && l.source.mainSource instanceof SolidSource) return 'solid';
  if (l instanceof CameraLayer || l instanceof LightLayer) return 'other';
  return 'footage';
}
function nt_countExpr(p) {
  var n = 0;
  if (p.propertyType === PropertyType.PROPERTY) { try { if (p.canSetExpression && p.expression) n = 1; } catch (e) {} return n; }
  for (var i = 1; i <= p.numProperties; i++) { try { n += nt_countExpr(p.property(i)); } catch (e2) {} }
  return n;
}
// what the selected layer can be saved as
function nt_presetInfo() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var l = comp.selectedLayers[0]; if (!l) return nt_err('NO_SELECTION');
  var props = comp.selectedProperties, selExpr = 0;
  for (var i = 0; i < props.length; i++) { try { if (props[i].propertyType === PropertyType.PROPERTY && props[i].canSetExpression && props[i].expression) selExpr++; } catch (e) {} }
  var info = { layer: l.name, kind: nt_layerKind(l), effects: l.property('ADBE Effect Parade').numProperties, exprs: nt_countExpr(l), selExpr: selExpr };
  if (info.kind === 'text') { try { var td = l.property('ADBE Text Properties').property('ADBE Text Document').value; info.font = td.font; info.size = td.fontSize; info.text = String(td.text).substring(0, 40); } catch (e3) {} }
  return nt_ok(info);
}
function nt_presetSave(kind) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var l = comp.selectedLayers[0]; if (!l) return nt_err('NO_SELECTION');
  $.global.nt_keyCount = 0;
  var o = { t0: comp.time, withText: kind === 'layer', exprOnly: kind === 'expr' }, data = { kind: kind, layerKind: nt_layerKind(l), inPoint: l.inPoint, duration: l.outPoint - l.inPoint, trees: [] };
  var add = function (path, prop) { var t = nt_ser(prop, o); if (t) data.trees.push({ path: path, node: t }); };
  if (kind === 'fx') { add([], l.property('ADBE Effect Parade')); if (!data.trees.length || !data.trees[0].node.c.length) return nt_err('NO_EFFECTS'); }
  else if (kind === 'expr') {
    var props = comp.selectedProperties, list = [];
    for (var i = 0; i < props.length; i++) { var p = props[i]; try { if (p.propertyType === PropertyType.PROPERTY && p.canSetExpression && p.expression) list.push({ m: p.matchName, label: p.name, x: p.expression }); } catch (e) {} }
    if (list.length) data.props = list; // expressions of the selected properties: applied to whatever property is selected later
    else { for (var j = 1; j <= l.numProperties; j++) add([], l.property(j)); }
    if (!list.length && !data.trees.length) return nt_err('NO_EXPRESSIONS');
  } else if (kind === 'text') {
    if (!(l instanceof TextLayer)) return nt_err('NO_TEXT');
    var tp = l.property('ADBE Text Properties');
    data.td = nt_tdOut(tp.property('ADBE Text Document').valueAtTime(comp.time, false), false);
    add(['ADBE Text Properties'], tp.property('ADBE Text Animators'));
    add(['ADBE Text Properties'], tp.property('ADBE Text More Options'));
    add([], l.property('ADBE Effect Parade'));
  } else { // whole layer
    var skip = { 'ADBE Marker': 1, 'ADBE Time Remapping': 1, 'ADBE Layer Styles': 1, 'ADBE Layer Sets': 1, 'ADBE Audio Group': 1 };
    for (var k = 1; k <= l.numProperties; k++) { var q = l.property(k); if (!skip[q.matchName]) add([], q); }
    data.attrs = { name: l.name, blend: l.blendingMode, motionBlur: l.motionBlur, threeD: l.threeDLayer, label: l.label };
    if (data.layerKind === 'solid' || data.layerKind === 'adjustment') { try { data.solid = { color: l.source.mainSource.color, w: l.source.width, h: l.source.height }; } catch (e4) {} }
  }
  return nt_ok({ data: data, keys: $.global.nt_keyCount, layer: l.name });
}
function nt_newLayerFor(comp, d) {
  var w = comp.width, h = comp.height, l, k = d.layerKind;
  if (k === 'text') l = comp.layers.addText('Text');
  else if (k === 'shape') l = comp.layers.addShape();
  else if (k === 'null') l = comp.layers.addNull(d.duration || comp.duration);
  else if (k === 'solid' || k === 'adjustment') { var s = d.solid || {}; l = comp.layers.addSolid(s.color || [0, 0, 0], (d.attrs && d.attrs.name) || 'Solid', s.w || w, s.h || h, comp.pixelAspect, d.duration || comp.duration); if (k === 'adjustment') l.adjustmentLayer = true; }
  else return null;
  l.startTime = comp.time; try { if (d.duration) l.outPoint = Math.min(comp.duration, comp.time + d.duration); } catch (e) {}
  return l;
}
function nt_presetApply(data, name, opt) {
  var fit = !opt || opt.fit !== false;
  return nt_run('Preset ' + (name || ''), function (comp) {
    var sel = comp.selectedLayers, targets = [], created = false, i;
    for (i = 0; i < sel.length; i++) if (!(sel[i] instanceof CameraLayer) && !(sel[i] instanceof LightLayer)) targets.push(sel[i]);
    // expressions saved from selected properties go on the properties selected now
    if (data.kind === 'expr' && data.props) {
      var props = comp.selectedProperties, n = 0;
      for (i = 0; i < props.length; i++) {
        var p = props[i]; if (p.propertyType !== PropertyType.PROPERTY || !p.canSetExpression) continue;
        var pick = data.props[0]; for (var a = 0; a < data.props.length; a++) if (data.props[a].m === p.matchName) { pick = data.props[a]; break; }
        try { p.expression = pick.x; n++; } catch (e) {}
      }
      if (n) return nt_ok({ count: n, props: true });
      if (!targets.length) return nt_err('NO_PROPERTY');
      for (i = 0; i < targets.length; i++) { // no property selected: same property, found by name, on each layer
        for (var b = 0; b < data.props.length; b++) { var hit = nt_findProp(targets[i], data.props[b].m); if (hit) { try { hit.expression = data.props[b].x; n++; } catch (e2) {} } }
      }
      return n ? nt_ok({ count: n }) : nt_err('NO_PROPERTY');
    }
    if (data.kind === 'layers') return nt_layersApply(comp, data);
    if (data.kind === 'sel') {
      if (!targets.length) return nt_err('NO_SELECTION');
      var dn = 0;
      for (i = 0; i < targets.length; i++) { var T = targets[i], lk0 = T.locked; T.locked = false; if (nt_applySel(T, data, comp.time, fit)) dn++; T.locked = lk0; }
      if (!dn) return nt_err('PRESET_NO_MATCH');
      return nt_ok({ count: dn });
    }
    if (!targets.length) {
      if (data.kind !== 'layer') return nt_err('NO_SELECTION');
      var nl = nt_newLayerFor(comp, data); if (!nl) return nt_err('CANT_CREATE');
      targets = [nl]; created = true;
    }
    var done = 0;
    for (i = 0; i < targets.length; i++) {
      var L = targets[i], lk = L.locked; L.locked = false;
      if (data.kind === 'text' && !(L instanceof TextLayer)) { L.locked = lk; continue; }
      var o = { withText: data.kind === 'layer', exprOnly: data.kind === 'expr', t: comp.time, map: (fit && !created && nt_fitMap(L, data.inPoint, data.duration)) || { a: data.inPoint, b: L.inPoint, k: 1 } };
      if (data.attrs) { try { L.threeDLayer = data.attrs.threeD; L.blendingMode = data.attrs.blend; L.motionBlur = data.attrs.motionBlur; if (created) { L.label = data.attrs.label; L.name = data.attrs.name; } } catch (e3) {} }
      if (data.td) { try { var sp = L.property('ADBE Text Properties').property('ADBE Text Document'); var td = sp.valueAtTime(comp.time, false); nt_tdIn(td, data.td, false); if (sp.numKeys) sp.setValueAtTime(comp.time, td); else sp.setValue(td); } catch (e4) {} }
      for (var t = 0; t < data.trees.length; t++) {
        var tr = data.trees[t], path = []; for (var s2 = 0; s2 < tr.path.length; s2++) path.push({ m: tr.path[s2] });
        var target = nt_at(L, path.concat([{ m: tr.node.m }]));
        if (!target) continue;
        // styles replace what was there: effects, text animators, masks, shape contents
        // effects presets add to what's there; text and layer presets replace it
        if (!o.exprOnly && tr.node.ix && data.kind !== 'fx') { for (var r = target.numProperties; r >= 1; r--) { try { target.property(r).remove(); } catch (e5) {} } }
        nt_des(L, path.concat([{ m: tr.node.m }]), tr.node, o);
      }
      L.locked = lk; done++;
    }
    if (!done) return nt_err(data.kind === 'text' ? 'NO_TEXT' : 'NO_SELECTION');
    if (created) { for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false; targets[0].selected = true; }
    return nt_ok({ count: done, created: created });
  });
}
function nt_findProp(p, m) {
  for (var i = 1; i <= p.numProperties; i++) {
    var c = p.property(i);
    if (c.matchName === m && c.propertyType === PropertyType.PROPERTY) return c;
    if (c.propertyType !== PropertyType.PROPERTY) { var f = nt_findProp(c, m); if (f) return f; }
  }
  return null;
}

// ───────────────────────── PRESETS FROM THE SELECTION (like Animation › Save Animation Preset)
// Whatever is selected in the timeline is kept: effects, text animators, masks, shape groups, or single
// properties with their keyframes and expressions. Applying adds the effects / animators and sets the properties.
function nt_stepsOf(p) { // path from the layer down to p (excluded): [{ m, n, ix }]
  var steps = [], q = p.parentProperty;
  while (q && q.parentProperty) {
    var par = q.parentProperty;
    steps.unshift({ m: q.matchName, n: q.name, ix: par.propertyType === PropertyType.INDEXED_GROUP ? 1 : 0 });
    q = par;
  }
  return steps;
}
function nt_key(p) { var s = [], q = p; while (q && q.parentProperty) { s.unshift(q.propertyIndex); q = q.parentProperty; } return s.join('/'); }
function nt_presetSel() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var l = comp.selectedLayers[0]; if (!l) return nt_err('NO_SELECTION');
  var props = comp.selectedProperties, keys = {}, picked = [], i;
  for (i = 0; i < props.length; i++) { try { if (props[i].propertyGroup(props[i].propertyDepth).index === l.index) { var pp = nt_promote(props[i]); keys[nt_key(pp)] = pp; } } catch (e0) {} }
  // only layers selected (no property): the whole layers are kept, precomps with everything inside
  var any = false; for (var kk in keys) if (keys.hasOwnProperty(kk)) { any = true; break; }
  if (!any) return nt_layersSave(comp);
  for (var k in keys) {
    if (!keys.hasOwnProperty(k)) continue;
    var parts = k.split('/'), covered = false; // skip what sits inside another selected group
    for (var c = 1; c < parts.length; c++) if (keys[parts.slice(0, c).join('/')]) { covered = true; break; }
    if (!covered) picked.push(keys[k]);
  }
  if (!picked.length) return nt_err('NOTHING_SELECTED');
  picked.sort(function (a, b) { return nt_key(a) < nt_key(b) ? -1 : 1; });
  $.global.nt_keyCount = 0;
  var o = { t0: comp.time, withText: true, exprOnly: false }, items = [], names = [], minT = null;
  for (i = 0; i < picked.length; i++) {
    var p = picked[i], par = p.parentProperty, node = null;
    try { node = nt_ser(p, o); } catch (e1) {}
    if (!node) continue;
    var addable = par && par.propertyType === PropertyType.INDEXED_GROUP && p.propertyType !== PropertyType.PROPERTY;
    if (addable) node.n = p.name;
    items.push({ path: nt_stepsOf(p), node: node, add: addable ? 1 : 0 });
    names.push(p.name);
    // earliest keyframe: the preset's animation starts at the playhead when applied, like After Effects
    var walk = function (pp) {
      if (pp.propertyType === PropertyType.PROPERTY) { if (pp.numKeys) { var t = pp.keyTime(1); if (minT === null || t < minT) minT = t; } return; }
      for (var w = 1; w <= pp.numProperties; w++) walk(pp.property(w));
    };
    try { walk(p); } catch (e2) {}
  }
  if (!items.length) return nt_err('NOTHING_SELECTED');
  return nt_ok({ data: { kind: 'sel', layerKind: nt_layerKind(l), t0: minT === null ? comp.time : minT, lin: l.inPoint, ldur: l.outPoint - l.inPoint, items: items }, names: names, keys: $.global.nt_keyCount, layer: l.name, kind: nt_layerKind(l) });
}
// a property inside a text animator or a shape group alone would do nothing on a new layer (an empty
// animator, an empty group): the whole animator / top shape group is kept instead
function nt_promote(p) {
  var q = p, best = null;
  while (q && q.parentProperty) {
    var par = q.parentProperty;
    if (q.matchName === 'ADBE Text Animator') best = q;
    if (par.matchName === 'ADBE Root Vectors Group' && q.propertyType !== PropertyType.PROPERTY) best = q;
    q = par;
  }
  return best || p;
}

// ───────────────────────── WHOLE LAYERS AND PRECOMPS
// Selected layers are kept entirely: switches, timing, parenting, track mattes, every property with its
// keyframes and expressions, and for precomps the comp itself with all its layers (any depth).
var NT_SKIP_TOP = { 'ADBE Marker': 1, 'ADBE Layer Styles': 1, 'ADBE Audio Group': 1, 'ADBE MTrackers': 1, 'ADBE Layer Overrides': 1, 'ADBE Layer Sets': 1, 'ADBE Data Group': 1, 'ADBE Time Remapping': 1 };
function nt_layerSer(l, ctx, pos) {
  if (++ctx.count > 1500) throw new Error('TOO_MANY_LAYERS');
  var d = { name: l.name, st: l.startTime, ip: l.inPoint, op: l.outPoint, trees: [] }, t0 = l.inPoint;
  if (l instanceof TextLayer) d.kind = 'text';
  else if (l instanceof ShapeLayer) d.kind = 'shape';
  else if (l instanceof CameraLayer) d.kind = 'camera';
  else if (l instanceof LightLayer) { d.kind = 'light'; try { d.lt = l.lightType; } catch (e0) {} }
  else if (l.nullLayer) d.kind = 'null';
  else { d.kind = 'av'; d.src = nt_srcSer(l.source, ctx); }
  var sw = ['enabled', 'shy', 'solo', 'locked', 'label', 'threeDLayer', 'motionBlur', 'adjustmentLayer', 'guideLayer', 'blendingMode', 'collapseTransformation', 'quality', 'preserveTransparency', 'frameBlendingType', 'autoOrient', 'audioEnabled', 'stretch', 'timeRemapEnabled', 'trackMatteType', 'effectsActive', 'samplingQuality'];
  d.sw = {}; for (var i = 0; i < sw.length; i++) { try { var v = l[sw[i]]; if (v !== undefined && v !== null && typeof v !== 'object') d.sw[sw[i]] = v; } catch (e1) {} }
  try { if (l.parent) d.par = pos[l.parent.index]; } catch (e2) {}
  try { if (l.trackMatteLayer) d.tml = pos[l.trackMatteLayer.index]; } catch (e3) {}
  if (d.kind === 'text') { try { var td = l.property('ADBE Text Properties').property('ADBE Text Document').value; if (td.boxText) d.box = td.boxTextSize; } catch (e4) {} }
  var o = { t0: t0, withText: true, exprOnly: false };
  if (d.sw.timeRemapEnabled) { try { var trn = nt_ser(l.property('ADBE Time Remapping'), o); if (trn) d.trees.push({ m: 'ADBE Time Remapping', node: trn }); } catch (e5) {} }
  for (var k = 1; k <= l.numProperties; k++) {
    var q = l.property(k); if (NT_SKIP_TOP[q.matchName]) continue;
    var t = null; try { t = nt_ser(q, o); } catch (e6) {}
    if (t) d.trees.push({ m: q.matchName, node: t });
  }
  try { var mk = l.property('ADBE Marker'); if (mk.numKeys) { d.mk = []; for (var m = 1; m <= mk.numKeys; m++) { var mv = mk.keyValue(m); d.mk.push({ t: mk.keyTime(m), c: mv.comment, d: mv.duration }); } } } catch (e7) {}
  return d;
}
function nt_srcSer(s, ctx) {
  if (!s) return null;
  if (s instanceof CompItem) return { comp: nt_compSer(s, ctx) };
  var ms = s.mainSource;
  if (ms instanceof SolidSource) return { solid: { color: ms.color, w: s.width, h: s.height, name: s.name, pa: s.pixelAspect } };
  if (ms instanceof FileSource && ms.file) return { file: ms.file.fsName, name: s.name, w: s.width, h: s.height, dur: s.duration, fr: s.frameRate || 30 };
  return { ph: { name: s.name, w: s.width || 100, h: s.height || 100, dur: s.duration || 10, fr: s.frameRate || 30 } };
}
function nt_layersSer(comp, layers, ctx) {
  var pos = {}, out = [], i;
  for (i = 0; i < layers.length; i++) pos[layers[i].index] = i;
  for (i = 0; i < layers.length; i++) out.push(nt_layerSer(layers[i], ctx, pos));
  return out;
}
function nt_compSer(c, ctx) {
  var id = 'c' + c.id;
  if (ctx.comps[id]) return id;
  if (++ctx.depth > 12) throw new Error('TOO_DEEP');
  ctx.comps[id] = { name: c.name };
  var d = { name: c.name, w: c.width, h: c.height, pa: c.pixelAspect, dur: c.duration, fr: c.frameRate, bg: c.bgColor, ds: c.displayStartTime, mb: c.motionBlur, shy: c.hideShyLayers, ws: c.workAreaStart, wd: c.workAreaDuration };
  var all = []; for (var i = 1; i <= c.numLayers; i++) all.push(c.layer(i));
  d.layers = nt_layersSer(c, all, ctx);
  ctx.comps[id] = d; ctx.depth--;
  return id;
}
function nt_layersSave(comp) {
  var sel = comp.selectedLayers; if (!sel.length) return nt_err('NOTHING_SELECTED');
  var layers = []; for (var i = 0; i < sel.length; i++) layers.push(sel[i]);
  layers.sort(function (a, b) { return a.index - b.index; });
  $.global.nt_keyCount = 0;
  var ctx = { comps: {}, depth: 0, count: 0 }, list;
  try { list = nt_layersSer(comp, layers, ctx); } catch (e) { return nt_err(String(e.message || e)); }
  var t0 = null, names = [], precomps = 0;
  for (i = 0; i < layers.length; i++) { if (t0 === null || layers[i].inPoint < t0) t0 = layers[i].inPoint; names.push(layers[i].name); if (layers[i].source instanceof CompItem) precomps++; }
  return nt_ok({ data: { kind: 'layers', t0: t0, w: comp.width, h: comp.height, layers: list, comps: ctx.comps }, names: names, keys: $.global.nt_keyCount, layer: layers[0].name, kind: 'layers', count: layers.length, precomps: precomps, total: ctx.count });
}
// ── rebuilding
function nt_presetFolder(ctx) {
  if (ctx.folder) return ctx.folder;
  for (var i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FolderItem && it.name === 'uitoolkit presets') { ctx.folder = it; return it; } }
  ctx.folder = app.project.items.addFolder('uitoolkit presets'); return ctx.folder;
}
function nt_srcItem(src, ctx) {
  if (src.comp) return nt_buildComp(src.comp, ctx);
  if (src.file) {
    var f = new File(src.file);
    for (var i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); try { if (it instanceof FootageItem && it.file && it.file.fsName === f.fsName) return it; } catch (e0) {} }
    if (f.exists) { try { var im = app.project.importFile(new ImportOptions(f)); im.parentFolder = nt_presetFolder(ctx); return im; } catch (e1) {} }
    ctx.missing.push(src.name);
    var ph = app.project.importPlaceholder(src.name, Math.max(4, src.w), Math.max(4, src.h), src.fr || 30, Math.max(0.1, src.dur || 10)); ph.parentFolder = nt_presetFolder(ctx); return ph;
  }
  if (src.ph) { var p2 = app.project.importPlaceholder(src.ph.name, src.ph.w, src.ph.h, src.ph.fr, src.ph.dur); p2.parentFolder = nt_presetFolder(ctx); return p2; }
  return null;
}
function nt_buildComp(id, ctx) {
  if (ctx.made[id]) return ctx.made[id];
  var d = ctx.comps[id];
  var c = app.project.items.addComp(d.name, d.w, d.h, d.pa, d.dur, d.fr);
  ctx.made[id] = c;
  try { c.parentFolder = nt_presetFolder(ctx); c.bgColor = d.bg; c.displayStartTime = d.ds; c.motionBlur = d.mb; c.hideShyLayers = d.shy; c.workAreaStart = d.ws; c.workAreaDuration = d.wd; } catch (e) {}
  nt_buildLayers(c, d.layers, ctx, 0);
  return c;
}
function nt_buildLayer(comp, d, ctx, delta) {
  var l = null, cw = comp.width, ch = comp.height;
  if (d.kind === 'text') l = d.box ? comp.layers.addBoxText(d.box) : comp.layers.addText('');
  else if (d.kind === 'shape') l = comp.layers.addShape();
  else if (d.kind === 'null') l = comp.layers.addNull(comp.duration);
  else if (d.kind === 'camera') l = comp.layers.addCamera(d.name, [cw / 2, ch / 2]);
  else if (d.kind === 'light') { l = comp.layers.addLight(d.name, [cw / 2, ch / 2]); try { if (d.lt) l.lightType = d.lt; } catch (e0) {} }
  else if (d.src && d.src.solid) { var s = d.src.solid; l = comp.layers.addSolid(s.color, s.name, s.w, s.h, s.pa || 1, comp.duration); try { l.source.parentFolder = nt_presetFolder(ctx); } catch (e1) {} }
  else if (d.src) { var item = nt_srcItem(d.src, ctx); if (item) l = comp.layers.add(item); }
  if (!l) { l = comp.layers.addNull(comp.duration); ctx.missing.push(d.name); }
  try { l.name = d.name; } catch (e2) {}
  var sw = d.sw || {};
  try { if (sw.stretch !== undefined && sw.stretch !== 100) l.stretch = sw.stretch; } catch (e3) {}
  try { l.startTime = d.st + delta; } catch (e4) {}
  try { l.outPoint = d.op + delta; } catch (e5) {}
  try { l.inPoint = d.ip + delta; } catch (e6) {}
  var order = ['threeDLayer', 'adjustmentLayer', 'timeRemapEnabled', 'collapseTransformation', 'motionBlur', 'guideLayer', 'blendingMode', 'quality', 'preserveTransparency', 'frameBlendingType', 'autoOrient', 'audioEnabled', 'effectsActive', 'samplingQuality', 'label', 'shy', 'enabled', 'solo'];
  for (var i = 0; i < order.length; i++) { var k = order[i]; if (sw[k] !== undefined) { try { if (l[k] !== sw[k]) l[k] = sw[k]; } catch (e7) {} } }
  var o = { withText: true, exprOnly: false, noExpr: true, t: delta, map: { a: 0, b: delta, k: 1 } };
  for (var t = 0; t < d.trees.length; t++) {
    var tr = d.trees[t], target = null;
    try { target = l.property(tr.m); } catch (e8) {}
    if (!target) continue;
    if (!tr.node.c) { nt_setProp(target, tr.node, o); continue; }
    if (tr.node.ix) { for (var r = target.numProperties; r >= 1; r--) { try { target.property(r).remove(); } catch (e9) {} } }
    try { nt_des(l, [{ m: tr.m }], tr.node, o); } catch (e10) {}
  }
  if (d.mk) { try { var mk = l.property('ADBE Marker'); for (var m = 0; m < d.mk.length; m++) { var mv = new MarkerValue(d.mk[m].c || ''); mv.duration = d.mk[m].d || 0; mk.setValueAtTime(d.mk[m].t + delta, mv); } } catch (e11) {} }
  return l;
}
function nt_buildLayers(comp, list, ctx, delta) {
  var made = [], i;
  for (i = list.length - 1; i >= 0; i--) made[i] = nt_buildLayer(comp, list[i], ctx, delta);
  // track mattes (2023 and newer: any layer; before: the layer just above)
  for (i = 0; i < list.length; i++) {
    var d = list[i], L = made[i];
    try { if (d.tml !== undefined && made[d.tml] && L.setTrackMatte) L.setTrackMatte(made[d.tml], d.sw.trackMatteType); else if (d.sw && d.sw.trackMatteType && d.sw.trackMatteType !== TrackMatteType.NO_TRACK_MATTE) L.trackMatteType = d.sw.trackMatteType; } catch (e0) {}
  }
  for (i = 0; i < list.length; i++) { if (list[i].par !== undefined && made[list[i].par]) { try { made[i].parent = made[list[i].par]; } catch (e1) {} } }
  // expressions last, once every layer they may point to exists
  var ox = { withText: true, exprOnly: true, t: 0, map: { a: 0, b: 0, k: 1 } };
  for (i = 0; i < list.length; i++) {
    for (var t = 0; t < list[i].trees.length; t++) {
      var tr = list[i].trees[t], target = null;
      try { target = made[i].property(tr.m); } catch (e2) {}
      if (!target) continue;
      try { if (!tr.node.c) nt_setProp(target, tr.node, ox); else nt_des(made[i], [{ m: tr.m }], tr.node, ox); } catch (e3) {}
    }
  }
  for (i = 0; i < list.length; i++) { try { if (list[i].sw.locked) made[i].locked = true; } catch (e4) {} }
  return made;
}
// Layers saved in a comp of another size (1080p in a 4K or vertical comp…): a temporary null at the old
// comp's center carries them to this comp's center, scaled to fit, then is removed. Layers stay as they are.
function nt_fitToComp(comp, made, sw, sh) {
  if (!sw || !sh || (Math.abs(sw - comp.width) < 1 && Math.abs(sh - comp.height) < 1)) return;
  var k = Math.min(comp.width / sw, comp.height / sh) * 100, top = [], i, n = null;
  for (i = 0; i < made.length; i++) { try { if (made[i] && !made[i].parent && !(made[i] instanceof CameraLayer)) top.push(made[i]); } catch (e) {} }
  if (!top.length) return;
  try {
    n = comp.layers.addNull(comp.duration); n.property('ADBE Transform Group').property('ADBE Position').setValue([sw / 2, sh / 2]);
    var lk = [];
    for (i = 0; i < top.length; i++) { lk.push(top[i].locked); top[i].locked = false; top[i].parent = n; }
    n.property('ADBE Transform Group').property('ADBE Position').setValue([comp.width / 2, comp.height / 2]);
    n.property('ADBE Transform Group').property('ADBE Scale').setValue([k, k]);
    for (i = 0; i < top.length; i++) { top[i].parent = null; top[i].locked = lk[i]; }
  } catch (e2) {}
  try { if (n) n.remove(); } catch (e3) {}
}
function nt_layersApply(comp, data) {
  var ctx = { comps: data.comps || {}, made: {}, missing: [], folder: null };
  var delta = comp.time - (data.t0 || 0);
  var made = nt_buildLayers(comp, data.layers, ctx, delta);
  nt_fitToComp(comp, made, data.w, data.h);
  for (var i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
  for (i = 0; i < made.length; i++) { try { made[i].selected = true; } catch (e) {} }
  return nt_ok({ count: made.length, created: true, missing: ctx.missing });
}

// finds (or adds) the group a saved item lives in, on the target layer; returns its index path
function nt_resolve(layer, steps, create) {
  var p = layer, path = [];
  for (var i = 0; i < steps.length; i++) {
    var st = steps[i], next = null;
    try { next = st.ix ? (p.property(st.n) || null) : p.property(st.m); } catch (e) {}
    if (next && st.ix && next.matchName !== st.m) next = null;
    if (!next && st.ix) { for (var j = 1; j <= p.numProperties; j++) { if (p.property(j).matchName === st.m) { next = p.property(j); break; } } }
    if (!next && create) { try { if (p.canAddProperty(st.m)) { next = p.addProperty(st.m); try { next.name = st.n; } catch (e1) {} p = nt_at(layer, path); next = p.property(p.numProperties); } } catch (e2) {} }
    if (!next) return null;
    path.push({ i: next.propertyIndex });
    p = nt_at(layer, path);
  }
  return path;
}
// fit: the keyframes keep their place in the clip, stretched or squeezed to this clip's length (eases and speed
// curves keep their shape: nt_writeKeys divides the speeds by the same factor)
function nt_fitMap(L, lin, ldur) {
  var d = L.outPoint - L.inPoint;
  if (!(ldur > 0) || !(d > 0) || lin === undefined || lin === null) return null;
  return { a: lin, b: L.inPoint, k: d / ldur };
}
function nt_applySel(L, data, t, fit) {
  $.global.nt_applied = [];
  var fm = fit ? nt_fitMap(L, data.lin, data.ldur) : null;
  var o = { withText: true, exprOnly: false, t: t, map: fm || { a: data.t0, b: t, k: 1 } }, done = 0;
  for (var i = 0; i < data.items.length; i++) {
    var it = data.items[i], path = nt_resolve(L, it.path, true);
    if (!path) continue;
    if (it.add) {
      var g = nt_at(L, path); if (!g || !g.canAddProperty(it.node.m)) continue;
      g.addProperty(it.node.m); var idx = nt_at(L, path).numProperties, sub = path.concat([{ i: idx }]);
      try { nt_at(L, sub).name = it.node.n; } catch (e0) {}
      if (it.node.mm !== undefined) { try { nt_at(L, sub).maskMode = it.node.mm; nt_at(L, sub).inverted = it.node.inv; } catch (e1) {} }
      nt_des(L, sub, it.node, o);
      if (it.node.off) { try { nt_at(L, sub).enabled = false; } catch (e2) {} }
      $.global.nt_applied.push(sub); done++;
    } else {
      var parent = nt_at(L, path), target = null;
      try { target = parent.property(it.node.m); } catch (e3) {}
      if (!target) continue;
      var tp = path.concat([{ i: target.propertyIndex }]);
      if (it.node.c) nt_des(L, tp, it.node, o); else nt_setProp(target, it.node, o);
      $.global.nt_applied.push(tp); done++;
    }
  }
  return done;
}

// ───────────────────────── PRESET → REAL AFTER EFFECTS PRESET (.ffx in User Presets)
// After Effects can only write .ffx files itself: the preset is applied to a layer in a temporary comp,
// what it added is selected, and After Effects' own "Save Animation Preset" window opens.
function nt_menuId(names) { for (var i = 0; i < names.length; i++) { try { var id = app.findMenuCommandId(names[i]); if (id) return id; } catch (e) {} } return 0; }
function nt_cleanTemp() {
  for (var i = app.project.numItems; i >= 1; i--) { var it = app.project.item(i); try { if (it instanceof CompItem && /^uitoolkit preset \(temp\)/.test(it.name)) it.remove(); } catch (e) {} }
}
function nt_selectChanged(L) { // for older presets: select effects, text animators, masks and animated properties
  var walk = function (g) {
    for (var i = 1; i <= g.numProperties; i++) {
      var p = g.property(i), par = p.parentProperty;
      if (p.propertyType !== PropertyType.PROPERTY && par && par.propertyType === PropertyType.INDEXED_GROUP && /Effect Parade|Text Animators|Mask Parade|Root Vectors/.test(par.matchName)) { p.selected = true; continue; }
      if (p.propertyType === PropertyType.PROPERTY) { try { if (p.numKeys || (p.canSetExpression && p.expression)) p.selected = true; } catch (e) {} }
      else walk(p);
    }
  };
  walk(L);
}
// where the panel's After Effects presets go: Documents/Adobe/After Effects 20xx/User Presets/uitoolkit
function nt_aePresetDir() {
  var v = parseInt(app.version, 10), year = v <= 18 ? v + 2003 : v + 2000;
  var base = new Folder(Folder.myDocuments.fsName + '/Adobe/After Effects ' + year);
  if (!base.exists) { var all = new Folder(Folder.myDocuments.fsName + '/Adobe').getFiles('After Effects *'); for (var i = 0; i < all.length; i++) if (all[i] instanceof Folder && all[i].name.indexOf(String(year)) >= 0) base = all[i]; }
  var d = new Folder(base.fsName + '/User Presets/uitoolkit');
  if (!d.exists) d.create();
  return d;
}
function nt_aePresetPath(name) {
  var d = nt_aePresetDir(), clean = String(name || 'Preset').replace(/[\\\/:*?"<>|]/g, '').replace(/^\s+|\s+$/g, '') || 'Preset', n = 1, f;
  do { f = new File(d.fsName + '/' + clean + (n > 1 ? ' ' + n : '') + '.ffx'); n++; } while (f.exists && n < 200);
  return nt_ok({ path: f.fsName, dir: d.fsName });
}
function nt_aePresetFolder() { return nt_ok({ dir: nt_aePresetDir().fsName }); }
function nt_presetToAE(data, name) {
  if (data.kind === 'layers') return nt_err('LAYERS_NOT_FFX');
  var prev = nt_comp();
  try { nt_cleanTemp(); } catch (e0) {}
  var id = nt_menuId(['Save Animation Preset...', 'Save Animation Preset…', "Enregistrer l'animation prédéfinie...", 'Enregistrer l’animation prédéfinie...', "Enregistrer l'animation prédéfinie…", 'Enregistrer l’animation prédéfinie…', 'Animationsvorgabe speichern...', 'Guardar ajuste preestablecido de animación...', 'Salva predefinito animazione...']);
  var tmp = app.project.items.addComp('uitoolkit preset (temp) - ' + (name || 'preset'), 1920, 1080, 1, 10, 30), L;
  var k = data.layerKind;
  if (k === 'text') L = tmp.layers.addText(data.kind === 'layer' ? '' : 'Text');
  else if (k === 'shape') L = tmp.layers.addShape();
  else if (k === 'null') L = tmp.layers.addNull(10);
  else L = tmp.layers.addSolid([0.5, 0.5, 0.5], name || 'Preset', 1920, 1080, 1, 10);
  tmp.openInViewer();
  L.selected = true;
  var r = eval('(' + nt_presetApply(data, name) + ')');
  if (!r.ok) { try { tmp.remove(); } catch (e1) {} if (prev) prev.openInViewer(); return nt_json(r); }
  for (var i = 1; i <= tmp.numLayers; i++) tmp.layer(i).selected = false;
  L = tmp.layer(1); L.selected = true;
  if (data.kind === 'sel' && $.global.nt_applied && $.global.nt_applied.length) { for (var j = 0; j < $.global.nt_applied.length; j++) { try { nt_at(L, $.global.nt_applied[j]).selected = true; } catch (e2) {} } }
  else nt_selectChanged(L);
  if (!id) return nt_ok({ manual: true }); // menu not found (other language): the temp comp stays open with everything selected
  app.executeCommand(id); // After Effects' save window (waits until it's closed)
  try { tmp.remove(); } catch (e3) {}
  try { if (prev) prev.openInViewer(); } catch (e4) {}
  return nt_ok({ manual: false });
}

// ───────────────────────── PASTE IMAGE (the panel saves the clipboard image to a file, this imports it)
function nt_importImage(path) {
  return nt_run('Paste image', function (comp) {
    var f = new File(path); if (!f.exists) return nt_err('NO_FILE');
    var io = new ImportOptions(f); try { io.sequence = false; io.importAs = ImportAsType.FOOTAGE; } catch (eI) {}
    var item = null; try { item = app.project.importFile(io); } catch (eI2) {}
    var folder = null, i;
    if (!item) for (i = app.project.numItems; i >= 1; i--) { var it0 = app.project.item(i); try { if (it0 instanceof FootageItem && it0.file && it0.file.fsName === f.fsName) { item = it0; break; } } catch (eI3) {} }
    if (!item || !item.width) return nt_err('IMPORT_FAIL');
    for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FolderItem && it.name === 'uitoolkit pastes') { folder = it; break; } }
    if (!folder) folder = app.project.items.addFolder('uitoolkit pastes');
    try { item.parentFolder = folder; } catch (e0) {}
    var sel = comp.selectedLayers, ref = sel.length ? sel[0] : null;
    var l = comp.layers.add(item);
    if (ref) { try { l.moveBefore(ref); } catch (e1) {} }
    try { l.startTime = comp.time; l.outPoint = comp.duration; } catch (e2) {}
    var iw = item.width * (item.pixelAspect || 1) / (comp.pixelAspect || 1);
    var sc = Math.min(comp.width / iw, comp.height / item.height, 1) * 100;
    if (sc < 100) l.property('ADBE Transform Group').property('ADBE Scale').setValue([sc, sc]);
    l.property('ADBE Transform Group').property('ADBE Position').setValue([comp.width / 2, comp.height / 2]);
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    l.selected = true;
    return nt_ok({ name: item.name, w: item.width, h: item.height, scaled: sc < 100 ? Math.round(sc) : 0 });
  });
}

// ───────────────────────── FROM A LINK (the panel downloads the video, this puts it in the comp)
// No comp open: a new comp is made from the video. A bigger video is scaled down to fit the comp.
function nt_importMedia(path) {
  var f = new File(path); if (!f.exists) return nt_err('NO_FILE');
  app.beginUndoGroup('uitoolkit: Import from link');
  try {
    var item = app.project.importFile(new ImportOptions(f)), folder = null, i;
    for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FolderItem && it.name === 'uitoolkit downloads') { folder = it; break; } }
    if (!folder) folder = app.project.items.addFolder('uitoolkit downloads');
    try { item.parentFolder = folder; } catch (e0) {}
    var comp = nt_comp(), made = false;
    if (!comp) {
      if (!item.hasVideo || !item.width) { app.endUndoGroup(); return nt_ok({ name: item.name, newComp: false, inProject: true }); }
      comp = app.project.items.addComp(item.name.replace(/\.[^.]+$/, ''), item.width, item.height, item.pixelAspect || 1, Math.max(item.duration, 1), item.frameRate || 30);
      try { comp.parentFolder = folder; } catch (e1) {}
      made = true;
    }
    var sel = comp.selectedLayers, ref = sel.length ? sel[0] : null;
    var l = comp.layers.add(item), sc = 100;
    if (!made) {
      if (ref) { try { l.moveBefore(ref); } catch (e2) {} }
      try { l.startTime = comp.time; } catch (e3) {}
      if (item.hasVideo && item.width) {
        var iw = item.width * (item.pixelAspect || 1) / (comp.pixelAspect || 1);
        sc = Math.min(comp.width / iw, comp.height / item.height, 1) * 100;
        if (sc < 100) l.property('ADBE Transform Group').property('ADBE Scale').setValue([sc, sc]);
        l.property('ADBE Transform Group').property('ADBE Position').setValue([comp.width / 2, comp.height / 2]);
      }
    }
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    l.selected = true;
    if (made) comp.openInViewer();
    app.endUndoGroup();
    return nt_ok({ name: item.name, w: item.width || 0, h: item.height || 0, newComp: made, scaled: sc < 100 ? Math.round(sc) : 0 });
  } catch (e) { app.endUndoGroup(); return nt_err(String(e.message || e)); }
}

// ───────────────────────── BAD FRAMES (Twixtor, optical flow, warp glitches…)
// The selected clip is rendered small (with its effects) to the temp folder; the panel compares every frame
// with its neighbours. A bad frame looks unlike both neighbours while they look alike.
// The fix uses time remapping: a bad frame shows the frame before it (replace) or is skipped (remove).
// A layer with effects is precomposed first, so the effect (Twixtor) renders before the remapping.
function nt_frameTemplate(om) {
  var t = om.templates, pref = [/TIFF Sequence/i, /^Lossless$/i, /^Lossless/i, /^High Quality$/i, /Photoshop/i], p, i;
  for (p = 0; p < pref.length; p++) for (i = 0; i < t.length; i++) if (pref[p].test(t[i]) && !/Alpha Only/i.test(t[i])) return t[i];
  return null;
}
// Silent version: frames are grabbed one by one with comp.saveFrameToPng (no Render Queue window).
// The clip is copied into a hidden temp comp, shown at quarter size in a second temp comp, and every frame
// of the clip's visible part is written as a small PNG. After Effects may write them in the background:
// the panel waits for the files, then asks nt_deadCleanup to delete the temp comps.
function nt_deadGrab() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var l = comp.selectedLayers[0]; if (!l) return nt_err('NO_SELECTION');
  if (l instanceof CameraLayer || l instanceof LightLayer || l.nullLayer) return nt_err('NO_SELECTION');
  var fd = comp.frameDuration, a = Math.max(0, l.inPoint), b = Math.min(l.outPoint, comp.duration), n = Math.round((b - a) / fd);
  if (n < 3) return nt_err('This part is too short');
  if (n > 9000) return nt_err('CLIP_TOO_LONG');
  var big = null, small = null, folder = null, i;
  try {
    if (typeof CompItem.prototype.saveFrameToPng !== 'function') { var probe = app.project.items.addComp('x', 4, 4, 1, 1, 25); var has = typeof probe.saveFrameToPng === 'function'; probe.remove(); if (!has) return nt_err('NO_GRAB'); }
  } catch (e0) { return nt_err('NO_GRAB'); }
  var dir = new Folder(Folder.temp.fsName + '/uitoolkit_frames_' + comp.id + '_' + l.index + '_' + (new Date().getTime()));
  dir.create();
  app.beginUndoGroup('uitoolkit: check frames');
  try {
    folder = app.project.items.addFolder('uitoolkit (temp)');
    big = app.project.items.addComp('uitoolkit frames (temp)', comp.width, comp.height, comp.pixelAspect, comp.duration, comp.frameRate);
    big.parentFolder = folder;
    l.copyToComp(big);
    var c = big.layer(1); c.enabled = true; try { c.trackMatteType = TrackMatteType.NO_TRACK_MATTE; } catch (e1) {}
    var w = Math.max(16, Math.round(comp.width / 4)), h = Math.max(16, Math.round(comp.height / 4));
    small = app.project.items.addComp('uitoolkit frames small (temp)', w, h, 1, comp.duration, comp.frameRate);
    small.parentFolder = folder;
    var sl = small.layers.add(big);
    sl.property('ADBE Transform Group').property('ADBE Scale').setValue([100 * w / comp.width, 100 * h / comp.height]);
    sl.property('ADBE Transform Group').property('ADBE Position').setValue([w / 2, h / 2]);
    for (i = 0; i < n; i++) {
      var num = String(i + 1); while (num.length < 5) num = '0' + num;
      small.saveFrameToPng(a + i * fd, new File(dir.fsName + '/f_' + num + '.png'));
    }
  } catch (e) {
    app.endUndoGroup();
    try { if (folder) { if (small) small.remove(); if (big) big.remove(); folder.remove(); } } catch (e2) {}
    return nt_err('NO_GRAB');
  }
  app.endUndoGroup();
  return nt_ok({ dir: dir.fsName, grab: true, expect: n, temp: folder.id, index: l.index, layer: l.name, start: a, fd: fd, n: n, fps: comp.frameRate });
}
function nt_deadCleanup(folderId) {
  for (var i = app.project.numItems; i >= 1; i--) {
    var it = app.project.item(i);
    if (it instanceof FolderItem && it.id === folderId) { for (var k = it.numItems; k >= 1; k--) { try { it.item(k).remove(); } catch (e) {} } try { it.remove(); } catch (e2) {} }
  }
  return nt_ok({});
}
function nt_deadRender() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var l = comp.selectedLayers[0]; if (!l) return nt_err('NO_SELECTION');
  if (l instanceof CameraLayer || l instanceof LightLayer || l.nullLayer) return nt_err('NO_SELECTION');
  var fd = comp.frameDuration, a = Math.max(0, l.inPoint), b = Math.min(l.outPoint, comp.duration), n = Math.round((b - a) / fd);
  if (n < 3) return nt_err('This part is too short');
  if (n > 9000) return nt_err('CLIP_TOO_LONG');
  var dir = new Folder(Folder.temp.fsName + '/uitoolkit_frames_' + comp.id + '_' + l.index + '_' + (new Date().getTime()));
  dir.create();
  // No undo group here: rendering inside one makes After Effects warn "Undo group mismatch".
  var rq = app.project.renderQueue, saved = [], tmp = null, item = null, i, tpl = null, why = '';
  try {
    tmp = app.project.items.addComp('uitoolkit frames (temp)', comp.width, comp.height, comp.pixelAspect, comp.duration, comp.frameRate);
    l.copyToComp(tmp);
    var c = tmp.layer(1); c.enabled = true; try { c.trackMatteType = TrackMatteType.NO_TRACK_MATTE; } catch (e0) {}
    for (i = 1; i <= rq.numItems; i++) { saved.push(rq.item(i).render); try { rq.item(i).render = false; } catch (e1) {} }
    item = rq.items.add(tmp);
    item.timeSpanStart = a; item.timeSpanDuration = n * fd;
    var small = false;
    try { item.setSettings({ 'Resolution': 'Quarter' }); small = true; } catch (e2) {}
    if (!small) { try { tmp.resolutionFactor = [4, 4]; item.setSettings({ 'Resolution': 'Current Settings' }); } catch (e3) {} }
    var om = item.outputModule(1);
    tpl = nt_frameTemplate(om);
    if (!tpl) throw new Error('no TIFF, Lossless or Photoshop output template');
    om.applyTemplate(tpl);
    om.file = new File(dir.fsName + '/f_[#####]');
    rq.render();
  } catch (e) { why = String(e.message || e); }
  finally {
    try { if (item) item.remove(); } catch (e4) {}
    for (i = 0; i < saved.length && i < rq.numItems; i++) { try { rq.item(i + 1).render = saved[i]; } catch (e5) {} }
    try { if (tmp) tmp.remove(); } catch (e6) {}
  }
  var files = dir.getFiles(), names = [];
  for (i = 0; i < files.length; i++) if (files[i] instanceof File && files[i].length > 0) names.push(files[i].name);
  names.sort();
  if (!names.length) return nt_err('Can’t render this clip here' + (why ? ' (' + why + ')' : ''));
  return nt_ok({ dir: dir.fsName, files: names, template: tpl, index: l.index, layer: l.name, start: a, fd: fd, n: n, fps: comp.frameRate });
}
function nt_goTime(t) { var comp = nt_comp(); if (!comp) return nt_err('NO_COMP'); comp.time = t; return nt_ok({}); }
// mode: 'replace' (frame before), 'remove' (cut out, shorter) or 'blend' (cut out, then the gaps are
// filled again with frame blending between the good frames around them: same length, smooth motion)
// Writes time-remap keys without ever emptying the property (After Effects then treats Time Remap as
// hidden and refuses new keys): the new keys go in first, then every other key is removed.
// The property is fetched again before each step, as older references go stale.
function nt_trWrite(layer, times, vals, holds) {
  var TR = function () { return layer.property('ADBE Time Remapping'); }, i, k;
  TR().setValuesAtTimes(times, vals);
  var keep = function (t) { for (var j = 0; j < times.length; j++) if (Math.abs(times[j] - t) < 1e-4) return true; return false; };
  for (k = TR().numKeys; k >= 1; k--) { if (!keep(TR().keyTime(k))) { try { TR().removeKey(k); } catch (e0) {} } }
  for (i = 0; i < times.length; i++) {
    try { var key = TR().nearestKeyIndex(times[i]); TR().setInterpolationTypeAtKey(key, KeyframeInterpolationType.LINEAR, holds && holds[i] ? KeyframeInterpolationType.HOLD : KeyframeInterpolationType.LINEAR); } catch (e1) {}
  }
}
function nt_deadFix(index, name, start, n, bad, mode) {
  return nt_run(mode === 'remove' ? 'Remove bad frames' : mode === 'blend' ? 'Smooth bad frames' : 'Replace bad frames', function (comp) {
    var l = nt_L(comp, index, name);
    if (!l) return nt_err('LAYER_MOVED');
    index = l.index;
    var fd = comp.frameDuration, isBad = {}, i, j;
    for (i = 0; i < bad.length; i++) isBad[bad[i]] = 1;
    var locked = l.locked; l.locked = false;
    var pre = false;
    if (l.property('ADBE Effect Parade').numProperties > 0) {
      comp.layers.precompose([l.index], name + ' (frames fixed)', true);
      l = comp.layer(index); pre = true;
    }
    if (!l.canSetTimeRemapEnabled) { l.locked = locked; return nt_err('NO_TIME_REMAP'); }
    var had = l.timeRemapEnabled; if (!had) l.timeRemapEnabled = true;
    l = comp.layer(index);
    var tr = l.property('ADBE Time Remapping'), orig = [];
    if (mode === 'remove' || mode === 'blend') { for (i = 0; i < n; i++) if (!isBad[i]) orig.push(i); }
    else {
      var lastGood = -1, firstGood = 0;
      while (firstGood < n && isBad[firstGood]) firstGood++;
      for (i = 0; i < n; i++) { if (!isBad[i]) lastGood = i; orig.push(isBad[i] ? (lastGood < 0 ? firstGood : lastGood) : i); }
    }
    var m = orig.length; if (m < 1) { l.locked = locked; return nt_err('NOTHING_LEFT'); }
    // where the mapping jumps (or holds) a key is needed on each side; with an older speed ramp, every frame
    var keys = [], want = {};
    for (j = 0; j < m; j++) if (had || j === 0 || j === m - 1 || orig[j] !== orig[j - 1] + 1 || (j + 1 < m && orig[j + 1] !== orig[j] + 1)) { if (!want[j]) { want[j] = 1; keys.push(j); } }
    var times = [], vals = [];
    for (i = 0; i < keys.length; i++) { j = keys[i]; times.push(start + j * fd); vals.push(tr.valueAtTime(start + orig[j] * fd, false)); }
    var holds = [];
    for (i = 0; i < keys.length; i++) { var jn = i + 1 < keys.length ? keys[i + 1] : -1; holds.push(jn >= 0 && orig[jn] - orig[keys[i]] !== jn - keys[i]); }
    nt_trWrite(l, times, vals, holds);
    if (mode === 'remove' || mode === 'blend') { try { l.outPoint = start + m * fd; } catch (e1) {} }
    if (mode === 'blend') {
      // the cut clip goes in a comp; that comp is stretched back to the full length around each gap,
      // and Pixel Motion frame blending draws the missing frames from the good ones on each side
      var outIn = l.inPoint;
      comp.layers.precompose([l.index], name + ' (smoothed)', true);
      var P = comp.layer(index);
      P.timeRemapEnabled = true; P = comp.layer(index);
      var ptr = P.property('ADBE Time Remapping'), pos = {}, c = 0, ct = [], cv = [];
      for (i = 0; i < n; i++) if (!isBad[i]) pos[i] = c++;
      // compressed position of every original frame: good ones exact, bad runs spread between their neighbours
      var cmp = [];
      for (i = 0; i < n; i++) {
        if (!isBad[i]) { cmp.push(pos[i]); continue; }
        var a = i - 1; while (a >= 0 && isBad[a]) a--;
        var b = i + 1; while (b < n && isBad[b]) b++;
        if (a < 0) cmp.push(b < n ? pos[b] : 0);
        else if (b >= n) cmp.push(pos[a]);
        else cmp.push(pos[a] + (i - a) / (b - a));
      }
      for (i = 0; i < n; i++) {
        var slopeIn = i > 0 ? cmp[i] - cmp[i - 1] : 1, slopeOut = i < n - 1 ? cmp[i + 1] - cmp[i] : 1;
        if (i === 0 || i === n - 1 || Math.abs(slopeIn - slopeOut) > 1e-6) { ct.push(start + i * fd); cv.push(start + cmp[i] * fd); }
      }
      nt_trWrite(P, ct, cv, null);
      try { P.inPoint = outIn; P.outPoint = start + n * fd; } catch (e3) {}
      try { P.frameBlendingType = FrameBlendingType.PIXEL_MOTION; } catch (e4) {}
      try { comp.frameBlending = true; } catch (e5) {}
      l = P;
    }
    l.locked = locked;
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    l.selected = true;
    return nt_ok({ count: bad.length, mode: mode, precomposed: pre, removed: mode === 'remove' ? n - m : 0 });
  });
}

// ───────────────────────── BOUNCE (an expression after the keyframes, tuned by sliders on the layer)
// Elastic: the value overshoots and settles like a spring. Bounce: it hits the end value and bounces back,
// like a ball on the floor. Jelly: squash and stretch. The "appear" styles first add the keyframes (pop, drop,
// slide, spin), then the bounce. Several bounces stack on the same layer: each one has its own sliders
// ("uitoolkit Bounce · …", "uitoolkit Bounce 2 · …") and the expression runs them one after the other.
var NT_BX = '// uitoolkit Bounce';
var NT_BKEY = 'var n = 0;\n  if (numKeys > 0) { n = nearestKey(time).index; if (key(n).time > time) n--; }\n';
var NT_BFN = {
  elastic: 'function nb_elastic(value, P) {\n  var amp = effect(P + "Amplitude")("Slider") / 1000, freq = effect(P + "Frequency")("Slider"), decay = effect(P + "Decay")("Slider");\n  ' + NT_BKEY +
    '  if (n < 1) return value;\n  var t = time - key(n).time; if (t >= 6) return value;\n  var v = velocityAtTime(key(n).time - thisComp.frameDuration / 10);\n' +
    '  return add(value, mul(v, amp * Math.sin(freq * t * 2 * Math.PI) / Math.exp(decay * t)));\n}',
  bounce: 'function nb_bounce(value, P) {\n  var e = effect(P + "Elasticity")("Slider") / 100, g = effect(P + "Gravity")("Slider"), nMax = 12;\n  ' + NT_BKEY +
    '  if (n < 1) return value;\n  var t = time - key(n).time, v = mul(velocityAtTime(key(n).time - .001), -e);\n' +
    '  var arr = value instanceof Array, vl = arr ? length(v) : Math.abs(v);\n  var vu = arr ? (vl > 0 ? normalize(v) : mul(v, 0)) : (v < 0 ? -1 : 1);\n' +
    '  var tCur = 0, seg = 2 * vl / Math.max(1, g), tNext = seg, nb = 1;\n  while (tNext < t && nb <= nMax) { vl *= e; seg *= e; tCur = tNext; tNext += seg; nb++; }\n' +
    '  if (nb <= nMax && vl > 0) { var d = t - tCur; return add(value, mul(vu, d * (vl - g * d / 2))); }\n  return value;\n}',
  jelly: 'function nb_jelly(value, P) {\n  var amp = effect(P + "Amplitude")("Slider") / 100, freq = effect(P + "Frequency")("Slider"), decay = effect(P + "Decay")("Slider");\n  ' + NT_BKEY +
    '  var t = n > 0 ? time - key(n).time : time - inPoint;\n  var s = t >= 0 ? 100 * amp * Math.sin(freq * t * 2 * Math.PI) / Math.exp(decay * t) : 0;\n' +
    '  if (!(value instanceof Array)) return value + s;\n  return value.length > 2 ? [value[0] + s, value[1] - s, value[2]] : [value[0] + s, value[1] - s];\n}'
};
function nt_bBuild(calls) {
  var seen = {}, defs = '', body = 'var r = value;\n', i;
  for (i = 0; i < calls.length; i++) {
    if (!seen[calls[i].kind]) { seen[calls[i].kind] = 1; defs += NT_BFN[calls[i].kind] + '\n'; }
    body += 'r = nb_' + calls[i].kind + '(r, "' + calls[i].P + '");\n';
  }
  return NT_BX + ' (' + calls.length + ')\n' + defs + body + 'r;';
}
// the bounces already on a property: [] if none, null if it has someone else's expression
function nt_bParse(p) {
  var ex = ''; try { ex = p.expression || ''; } catch (e) { return null; }
  if (!ex) return [];
  if (ex.indexOf(NT_BX) !== 0) return null;
  var calls = [], re = /r = nb_(\w+)\(r, "([^"]*)"\);/g, m;
  while ((m = re.exec(ex))) if (NT_BFN[m[1]]) calls.push({ kind: m[1], P: m[2] });
  if (!calls.length) { // made by 3.0: one bounce, sliders "uitoolkit Bounce · …"
    var first = ex.split('\n')[0];
    calls.push({ kind: /bounce$/.test(first) ? 'bounce' : /jelly$/.test(first) ? 'jelly' : 'elastic', P: 'uitoolkit Bounce · ' });
  }
  return calls;
}
function nt_bNext(L) { // the slider prefix of the next bounce on this layer
  var fx = L.property('ADBE Effect Parade'), top = 0, m;
  for (var i = 1; i <= fx.numProperties; i++) { m = /^uitoolkit Bounce(?: (\d+))? · /.exec(fx.property(i).name); if (m) top = Math.max(top, m[1] ? Number(m[1]) : 1); }
  return top ? 'uitoolkit Bounce ' + (top + 1) + ' · ' : 'uitoolkit Bounce · ';
}
function nt_bSlider(L, P, name, v) {
  var fx = L.property('ADBE Effect Parade'), s = fx.addProperty('ADBE Slider Control');
  s.name = P + name; s.property(1).setValue(v);
}
function nt_bClear(L) { // every uitoolkit bounce of a layer (expressions and sliders); keyframes stay
  var n = 0;
  var walk = function (g) { for (var i = 1; i <= g.numProperties; i++) { var p = g.property(i); if (p.propertyType === PropertyType.PROPERTY) { try { if (p.canSetExpression && p.expression.indexOf(NT_BX) === 0) { p.expression = ''; n++; } } catch (e) {} } else walk(p); } };
  walk(L.property('ADBE Transform Group'));
  var fx = L.property('ADBE Effect Parade'); for (var k = fx.numProperties; k >= 1; k--) if (/^uitoolkit Bounce(?: \d+)? · /.test(fx.property(k).name)) fx.property(k).remove();
  return n;
}
function nt_bounce(o) {
  return nt_run('Bounce', function (comp) {
    var sel = comp.selectedLayers; if (!sel.length) return nt_err('NO_SELECTION');
    var props = comp.selectedProperties, fd = comp.frameDuration, done = 0, keyless = 0, stacked = 0, i, j;
    var kind = o.kind === 'bounce' || o.kind === 'drop' ? 'bounce' : o.kind === 'jelly' ? 'jelly' : 'elastic';
    var D = Math.max(2, o.dur || 8) * fd;
    for (i = 0; i < sel.length; i++) {
      var L = sel[i], tr = null; try { tr = L.property('ADBE Transform Group'); } catch (eT) {}
      if (!tr || L instanceof CameraLayer || L instanceof LightLayer || !tr.property('ADBE Scale')) { keyless++; continue; }
      var lk = L.locked; L.locked = false;
      if (o.replace) nt_bClear(L);
      var sep = false; try { sep = tr.property('ADBE Position').dimensionsSeparated; } catch (e0) {}
      var P = sep ? null : tr.property('ADBE Position'), PX = sep ? tr.property('ADBE Position_0') : null, PY = sep ? tr.property('ADBE Position_1') : null;
      var SC = tr.property('ADBE Scale'), RO = tr.property('ADBE Rotate Z');
      var T = (comp.time >= L.inPoint && comp.time < L.outPoint - D) ? comp.time : L.inPoint;
      T = Math.round(T / fd) * fd;
      var targets = [];
      var key2 = function (p, from, to) { // the appear: two keyframes, linear, so the bounce starts at full speed
        var a = p.addKey(T), b = p.addKey(T + D); p.setValueAtKey(a, from); p.setValueAtKey(b, to);
        try { p.setInterpolationTypeAtKey(a, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR); p.setInterpolationTypeAtKey(b, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR); } catch (eK) {}
        targets.push(p);
      };
      // the value it lands on, without the bounces already there
      var cur = function (p) { var on = false; try { on = p.expressionEnabled; p.expressionEnabled = false; } catch (eE) {} var v = p.numKeys ? p.valueAtTime(T + D, true) : p.value; try { p.expressionEnabled = on; } catch (eE2) {} return v; };
      if (o.kind === 'pop') { var s = cur(SC); key2(SC, SC.value.length > 2 ? [0, 0, 0] : [0, 0], s); }
      else if (o.kind === 'drop') { if (P) { var p0 = cur(P), p1 = p0.slice(0); p1[1] -= comp.height * 0.6; key2(P, p1, p0); } else { var y0 = cur(PY); key2(PY, y0 - comp.height * 0.6, y0); } }
      else if (o.kind === 'slide') { if (P) { var q0 = cur(P), q1 = q0.slice(0); q1[0] -= comp.width * 0.6; key2(P, q1, q0); } else { var x0 = cur(PX); key2(PX, x0 - comp.width * 0.6, x0); } }
      else if (o.kind === 'spin') { var r0 = cur(RO); key2(RO, r0 - 120, r0); var s2 = cur(SC); key2(SC, SC.value.length > 2 ? [0, 0, 0] : [0, 0], s2); }
      else if (o.kind === 'jelly') targets.push(SC);
      else {
        // elastic / bounce on what already moves: the selected properties, or position, scale and rotation with keyframes
        for (j = 0; j < props.length; j++) { var q = props[j]; try { if (q.propertyType === PropertyType.PROPERTY && q.canSetExpression && q.numKeys > 0 && q.propertyGroup(q.propertyDepth) === L) targets.push(q); } catch (e1) {} }
        if (!targets.length) { var c = [P, PX, PY, SC, RO]; for (j = 0; j < c.length; j++) if (c[j] && c[j].numKeys > 0) targets.push(c[j]); }
      }
      if (!targets.length) { keyless++; L.locked = lk; continue; }
      var pre = nt_bNext(L);
      if (kind === 'bounce') { nt_bSlider(L, pre, 'Elasticity', o.elast); nt_bSlider(L, pre, 'Gravity', o.grav); }
      else { nt_bSlider(L, pre, 'Amplitude', o.amp); nt_bSlider(L, pre, 'Frequency', o.freq); nt_bSlider(L, pre, 'Decay', o.decay); }
      for (j = 0; j < targets.length; j++) {
        var calls = nt_bParse(targets[j]); if (calls === null) calls = [];
        if (calls.length) stacked++;
        calls.push({ kind: kind, P: pre });
        try { targets[j].expression = nt_bBuild(calls); targets[j].expressionEnabled = true; } catch (e2) {}
      }
      done++; L.locked = lk;
    }
    if (!done) return nt_err(keyless ? 'NO_KEYS_BOUNCE' : 'NO_SELECTION');
    return nt_ok({ count: done, skipped: keyless, stacked: stacked });
  });
}
function nt_bounceRemove() {
  return nt_run('Remove bounce', function (comp) {
    var sel = comp.selectedLayers; if (!sel.length) return nt_err('NO_SELECTION');
    var n = 0;
    for (var i = 0; i < sel.length; i++) { var L = sel[i], lk = L.locked; L.locked = false; n += nt_bClear(L); L.locked = lk; }
    return nt_ok({ count: n });
  });
}

// ───────────────────────── CHARACTER MASK (the panel makes the matte frames, this puts them on the clip)
function nt_maskInfo(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var sel = comp.selectedLayers; if (!sel.length) return nt_err('MASK_SELECT');
  var L = sel[0], src = L.source;
  if (!(src instanceof FootageItem) || !src.file || !src.hasVideo || (src.mainSource && src.mainSource.isStill)) return nt_err('MASK_SELECT');
  if (L.timeRemapEnabled) return nt_err('MASK_REMAP');
  var st = L.stretch; if (!st || st < 0) return nt_err('MASK_REMAP');
  var fps = src.frameRate || comp.frameRate, dur = src.duration;
  var s0 = L.inPoint, s1 = L.outPoint;
  if (o && o.wa) { s0 = Math.max(s0, comp.workAreaStart); s1 = Math.min(s1, comp.workAreaStart + comp.workAreaDuration); if (s1 - s0 < 1 / fps) return nt_err('WA_OUTSIDE'); }
  var a = (s0 - L.startTime) * 100 / st, b = (s1 - L.startTime) * 100 / st;
  a = Math.max(0, a); b = Math.min(dur, b);
  if (b - a < 1 / fps) return nt_err('MASK_SHORT');
  return nt_ok({ path: src.file.fsName, name: L.name, index: L.index, w: src.width, h: src.height, pa: src.pixelAspect || 1, fps: fps, a: a, b: b, frames: Math.round((b - a) * fps) });
}
// o: { dir, first, count, fps, index, w, h, pw, ph, pa, a, out: 'cutout' | 'remove' | 'matte' }
function nt_maskApply(o) {
  return nt_run('Character mask', function (comp) {
    var L = nt_L(comp, o.index); if (!L) return nt_err('MASK_SELECT');
    var io = new ImportOptions(new File(o.first)); io.sequence = true; try { io.forceAlphabetical = true; } catch (e0) {}
    var item = app.project.importFile(io);
    try { item.mainSource.conformFrameRate = o.fps; } catch (e1) {}
    try { item.pixelAspect = o.pa || 1; } catch (e2) {}
    var folder = null, i;
    for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FolderItem && it.name === 'uitoolkit masks') { folder = it; break; } }
    if (!folder) folder = app.project.items.addFolder('uitoolkit masks');
    try { item.parentFolder = folder; item.name = L.name + ' · mask'; } catch (e3) {}
    var lk = L.locked; L.locked = false;
    var target = L;
    if (o.out === 'cutout') { target = L.duplicate(); target.name = L.name + ' · cutout'; }
    var M = comp.layers.add(item);
    M.moveBefore(target);
    M.name = L.name + ' · mask';
    // the mask sits exactly on the clip: same timing, and it follows the clip's own transform (parented, identity)
    M.stretch = L.stretch;
    M.startTime = L.startTime + o.a * L.stretch / 100;
    var mEnd = M.startTime + o.count / o.fps * L.stretch / 100;
    try { M.inPoint = Math.max(L.inPoint, M.startTime); M.outPoint = Math.min(L.outPoint, mEnd); } catch (e4) {}
    if (M.inPoint > L.inPoint + 0.001 || M.outPoint < L.outPoint - 0.001) {
      if (o.out === 'cutout') { try { target.inPoint = M.inPoint; target.outPoint = M.outPoint; } catch (e6) {} }
      else if (o.out === 'remove') { // the clip in three: before, the part with the mask, after
        try {
          if (M.inPoint > L.inPoint + 0.001) { var bf = L.duplicate(); bf.outPoint = M.inPoint; }
          if (M.outPoint < L.outPoint - 0.001) { var af = L.duplicate(); af.inPoint = M.outPoint; }
          L.inPoint = M.inPoint; L.outPoint = M.outPoint;
        } catch (e7) {}
      }
    }
    M.parent = L;
    var tr = M.property('ADBE Transform Group');
    tr.property('ADBE Anchor Point').setValue([o.pw / 2, o.ph / 2]);
    tr.property('ADBE Position').setValue([o.w / 2, o.h / 2]);
    tr.property('ADBE Scale').setValue([100 * o.w / o.pw, 100 * o.h / o.ph]);
    try { tr.property('ADBE Rotate Z').setValue(0); } catch (e5) {}
    M.label = 13;
    if (o.out !== 'matte') {
      if (typeof target.setTrackMatte === 'function') target.setTrackMatte(M, TrackMatteType.LUMA);
      else { M.moveBefore(target); target.trackMatteType = TrackMatteType.LUMA; }
      M.enabled = false; // a matte works hidden
    } else M.enabled = true;
    if (o.out === 'cutout') { target.label = 9; }
    L.locked = lk;
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    (o.out === 'matte' ? M : target).selected = true;
    return nt_ok({ name: M.name, out: o.out, item: item.id });
  });
}
// after a retouch: After Effects reads the mask images again
function nt_maskReload(o) {
  try {
    var it = o.item ? app.project.itemByID(o.item) : null;
    if (!it) { for (var i = 1; i <= app.project.numItems; i++) { var x = app.project.item(i); try { if (x instanceof FootageItem && x.file && x.file.parent.fsName === new Folder(o.dir).fsName) { it = x; break; } } catch (e0) {} } }
    if (!it) return nt_err('MASK_GONE');
    it.mainSource.reload();
    return nt_ok({ name: it.name });
  } catch (e) { return nt_err(String(e.message || e)); }
}

// ───────────────────────── RENDER: the comp to MP4 in the background (aerender, a second After Effects
// without window, on a copy of the saved project), so this one stays free.
function nt_renderInfo() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var fd = comp.frameDuration, audio = false, i, same = 0;
  for (i = 1; i <= comp.numLayers; i++) { var L = comp.layer(i); try { if (L.hasAudio && L.audioEnabled) { audio = true; break; } } catch (e) {} }
  for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof CompItem && it.name === comp.name) same++; }
  var dsf = 0; try { dsf = Math.round(comp.displayStartTime / fd); } catch (e2) {}
  var f = app.project.file, pkg = ''; try { pkg = Folder.appPackage.fsName; } catch (e3) {}
  return nt_ok({ name: comp.name, id: comp.id, w: comp.width, h: comp.height, pa: comp.pixelAspect, fps: comp.frameRate, dur: comp.duration,
    was: comp.workAreaStart, wad: comp.workAreaDuration, dsf: dsf, audio: audio, project: f ? f.fsName : '', dirty: !!app.project.dirty,
    ver: app.version, app: pkg, same: same });
}
// saves the project (aerender reads the file on disk) and finds the output module templates of this
// After Effects (their names depend on its language): an H.264 one (AE 2023 and newer), a lossless movie, TIFF
function nt_renderPrep(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  if (!app.project.file) return nt_err('RENDER_UNSAVED');
  try { if (o && o.save && app.project.dirty) app.project.save(); } catch (e0) { return nt_err('RENDER_SAVE'); }
  var rq = app.project.renderQueue, item = null, found = { h264: [], movie: [], tiff: [], aiff: [] };
  var wasDirty = app.project.dirty;
  try {
    item = rq.items.add(comp);
    var om = item.outputModule(1), names = om.templates || [], k;
    for (k = 0; k < names.length; k++) {
      var n = names[k], fmt = '', st = null;
      if (/^_HIDDEN/.test(n)) continue;
      try { om.applyTemplate(n); st = om.getSettings(GetSettingsFormat.STRING); fmt = String(st['Format'] || ''); } catch (e1) { continue; }
      var audioOut = st ? String(st['Output Audio'] || st['Audio Output'] || '') : '';
      var row = { name: n, format: fmt, audio: audioOut };
      if (/264/.test(fmt)) found.h264.push(row);
      else if (/AIFF|WAV/i.test(fmt)) found.aiff.push(row);
      else if (/TIFF/i.test(fmt)) found.tiff.push(row);
      else if (/QuickTime|AVI/i.test(fmt) && !/alpha/i.test(n)) found.movie.push(row);
    }
  } catch (e2) { found.error = String(e2.message || e2); }
  try { if (item) item.remove(); } catch (e3) {}
  // adding and removing the queue item marks the project as changed: it was saved just before
  try { if (!wasDirty && app.project.dirty) app.project.save(); } catch (e4) {}
  return nt_ok({ project: app.project.file.fsName, templates: found });
}
// ── Render: the active comp rendered by this After Effects through its render queue (the way that carries the sound of the comp),
// to a movie in o.folder, for the encoder. Only a temporary item is added; items that were already queued are put aside and back.
function nt_rqPick(names, patterns) { var j, i; for (j = 0; j < patterns.length; j++) for (i = 0; i < names.length; i++) if (patterns[j].test(names[i])) return names[i]; return null; }
// the exact frame rate as a fraction (23.976 is 24000/1001, not 23.976)
function nt_rqRate(c) {
  var v = 1 / c.frameDuration, fixed = c.frameRate, ntsc = [24, 30, 48, 60, 120, 240], i, n, d, a, b, t;
  for (i = 0; i < ntsc.length; i++) { n = ntsc[i] * 1000; if (Math.abs(v - n / 1001) < 0.0000005 || Math.abs(fixed - n / 1001) < 0.000008) return [n, 1001]; }
  d = 1000000; n = Math.round(v * d); a = n; b = d; while (b) { t = a % b; a = b; b = t; }
  return [n / a, d / a];
}
// an output module that gives a QuickTime / AVI movie in RGB at the size of the comp, with the sound on
function nt_rqTemplate(r, needsAudio) {
  var om = r.outputModule(1), names = om.templates, name, i, s, fmt;
  name = nt_rqPick(names, [/^AnyFPS MOV$/i, /^uitoolkit$/i, /^High Quality$/i, /^Высокое качество$/i, /^Lossless$/i, /^Без потерь$/i]);
  if (name) {
    om.applyTemplate(name);
    if (needsAudio && om.getSettings(GetSettingsFormat.STRING)['Output Audio'] === 'Off') {
      try { om.setSetting('Output Audio', 'Auto'); } catch (e1) {}
      if (om.getSettings(GetSettingsFormat.STRING)['Output Audio'] === 'Off') name = null;
    }
  }
  if (!name) { // another language of After Effects: look at what the templates do
    for (i = 0; i < names.length; i++) {
      if (/^_HIDDEN/i.test(names[i])) continue;
      try {
        om.applyTemplate(names[i]); s = om.getSettings(GetSettingsFormat.STRING);
        if (/^(QuickTime|AVI)$/i.test(s.Format) && s.Channels === 'RGB' && s.Resize === 'false' && s.Crop === 'false' && (!needsAudio || s['Output Audio'] !== 'Off')) { name = names[i]; break; }
      } catch (e2) {}
    }
  }
  if (!name) throw new Error('No output module for a movie with sound was found: save a QuickTime one with Audio Output on, named uitoolkit');
  om.applyTemplate(name);
  fmt = String(om.getSettings(GetSettingsFormat.STRING).Format);
  if (!/^(AVI|QuickTime)$/i.test(fmt)) throw new Error('The output module has to be QuickTime or AVI');
  return /^AVI$/i.test(fmt) ? 'avi' : 'mov';
}
function nt_renderQueue(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var rq = app.project.renderQueue;
  if (rq.rendering) return nt_err('The render queue of After Effects is busy: wait for it to finish');
  var fd = comp.frameDuration, total = Math.round(comp.duration / fd), first, count, off = [], r = null, i, old, ext, rate, best, src, dir, result;
  if (o.range === 'comp') { first = 0; count = total; } else { first = Math.round(comp.workAreaStart / fd); count = Math.round(comp.workAreaDuration / fd); }
  if (count < 1 || first < 0 || first + count > total) return nt_err('Set the work area with B and N');
  dir = new Folder(o.folder); if (!dir.exists) return nt_err('The temporary folder is missing');
  rate = nt_rqRate(comp);
  try {
    for (i = 1; i <= rq.numItems; i++) { old = rq.item(i); if (old.status === RQItemStatus.QUEUED) { off.push(old); old.render = false; } }
    r = rq.items.add(comp);
    best = nt_rqPick(r.templates, [/^Best Settings$/i, /^Наилучшие настройки$/i, /^Оптимальные настройки$/i]);
    if (best) r.applyTemplate(best);
    ext = nt_rqTemplate(r, !!o.audio);
    src = new File(dir.fullName + '/frames.' + ext);
    if (src.exists) src.remove();
    r.outputModule(1).file = src;
    r.outputModule(1).postRenderAction = PostRenderAction.NONE;
    r.timeSpanStart = first * fd; r.timeSpanDuration = count * fd;
    if (Math.round(r.timeSpanStart / fd) !== first || Math.round(r.timeSpanDuration / fd) !== count) throw new Error('After Effects did not take the range');
    r.skipFrames = 0; r.render = true;
    rq.render();
    if (r.status === RQItemStatus.USER_STOPPED) result = nt_err('CANCELLED');
    else if (r.status !== RQItemStatus.DONE || !src.exists || src.length === 0) result = nt_err('After Effects did not finish the render: check its render queue and the free space');
    else result = nt_ok({ ext: ext, n: rate[0], d: rate[1], frames: count });
  } catch (e) { result = nt_err(String(e.message || e)); }
  finally {
    try { if (r) r.remove(); } catch (e3) {}
    for (i = 0; i < off.length; i++) { try { off[i].render = true; } catch (e4) {} }
  }
  return result;
}
// imports the finished MP4 into the project (asked from the Render page)
function nt_renderImport(path) {
  try {
    var item = app.project.importFile(new ImportOptions(new File(path)));
    var folder = null, i;
    for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FolderItem && it.name === 'uitoolkit renders') { folder = it; break; } }
    if (!folder) folder = app.project.items.addFolder('uitoolkit renders');
    item.parentFolder = folder;
    return nt_ok({ name: item.name });
  } catch (e) { return nt_err(String(e.message || e)); }
}
function nt_pickFolder(start) {
  var f = start && new Folder(start).exists ? new Folder(start).selectDlg('uitoolkit · Where to save the renders') : Folder.selectDialog('uitoolkit · Where to save the renders');
  return f ? nt_ok({ path: f.fsName }) : nt_err('CANCELLED');
}

// ───────────────────────── VOICE ISOLATION: the clip's sound split into the voice and the rest (music, noise),
// as two audio layers lined up on the clip. The clip's own sound is turned off.
function nt_voiceInfo(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var sel = comp.selectedLayers; if (!sel.length) return nt_err('VOICE_SELECT');
  var L = sel[0], src = L.source;
  if (!(src instanceof FootageItem) || !src.file || !src.hasAudio) return nt_err('VOICE_SELECT');
  if (L.timeRemapEnabled) return nt_err('VOICE_REMAP');
  var st = L.stretch; if (!st || st !== 100) return nt_err('VOICE_REMAP');
  var s0 = L.inPoint, s1 = L.outPoint;
  if (o && o.wa) { s0 = Math.max(s0, comp.workAreaStart); s1 = Math.min(s1, comp.workAreaStart + comp.workAreaDuration); if (s1 - s0 < 0.5) return nt_err('WA_OUTSIDE'); }
  var a = Math.max(0, s0 - L.startTime), b = Math.min(src.duration, s1 - L.startTime);
  if (b - a < 0.5) return nt_err('VOICE_SHORT');
  return nt_ok({ path: src.file.fsName, name: L.name, index: L.index, id: src.id, a: a, b: b, s: L.startTime + a, e: L.startTime + b });
}
// o: { voice, rest, index, a, name }
function nt_voiceApply(o) {
  return nt_run('Voice isolation', function (comp) {
    var L = nt_L(comp, o.index); if (!L) return nt_err('VOICE_SELECT');
    var folder = null, i;
    for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FolderItem && it.name === 'uitoolkit voice') { folder = it; break; } }
    if (!folder) folder = app.project.items.addFolder('uitoolkit voice');
    var add = function (file, label, tag) {
      var item = app.project.importFile(new ImportOptions(new File(file)));
      try { item.parentFolder = folder; item.name = o.name + ' · ' + label; } catch (e0) {}
      var nl = comp.layers.add(item);
      var s0 = o.s !== undefined ? o.s : L.inPoint, s1 = o.e !== undefined ? o.e : L.outPoint;
      nl.startTime = s0; nl.inPoint = s0; nl.outPoint = s1;
      nl.moveBefore(L); nl.name = o.name + ' · ' + label; nl.comment = tag;
      return nl;
    };
    var lk = L.locked; L.locked = false;
    var rest = add(o.rest, 'background', 'uitoolkit background'), voice = add(o.voice, 'voice', 'uitoolkit voice');
    var part = o.s !== undefined && (o.s > L.inPoint + 0.01 || o.e < L.outPoint - 0.01);
    if (!part) { try { L.audioEnabled = false; } catch (e1) {} }
    else { // only a part: the clip's own sound goes silent during that part (hold keyframes), it stays everywhere else
      try {
        var lv = L.property('ADBE Audio Group').property('ADBE Audio Levels'), was = lv.valueAtTime(o.s, false);
        var k0 = lv.addKey(o.s); lv.setValueAtKey(k0, [-96, -96]);
        var k1 = lv.addKey(o.e); lv.setValueAtKey(k1, was);
        if (o.s > L.inPoint + 0.01) { var kb = lv.addKey(Math.max(L.inPoint, o.s - 0.001)); lv.setValueAtKey(kb, was); }
        for (var q = 1; q <= lv.numKeys; q++) lv.setInterpolationTypeAtKey(q, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
      } catch (e2) {}
    }
    L.locked = lk;
    return nt_ok({ voice: voice.index, rest: rest.index });
  });
}
// o: { voiceDb, restDb }: audio levels of the voice / background layers made from the selected clip (or all of them)
function nt_voiceLevels(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  app.beginUndoGroup('uitoolkit: Voice levels');
  try {
    var n = 0;
    for (var i = 1; i <= comp.numLayers; i++) {
      var L = comp.layer(i), tag = L.comment, db = tag === 'uitoolkit voice' ? o.voiceDb : tag === 'uitoolkit background' ? o.restDb : null;
      if (db === null || db === undefined) continue;
      var lv = L.property('ADBE Audio Group') && L.property('ADBE Audio Group').property('ADBE Audio Levels');
      if (!lv) continue;
      if (lv.numKeys) { while (lv.numKeys) lv.removeKey(1); }
      lv.setValue([db, db]); n++;
    }
    app.endUndoGroup();
    return n ? nt_ok({ count: n }) : nt_err('VOICE_NONE');
  } catch (e) { app.endUndoGroup(); return nt_err(String(e.message || e)); }
}

// ───────────────────────── FLUID MOTION: a clip made smooth by AI (new frames in between), as a new layer above it
// o: { wa }: the selected video layer, its visible part (or only the work area)
function nt_fluidInfo(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var sel = comp.selectedLayers; if (!sel.length) return nt_err('FLUID_SELECT');
  var L = sel[0], src = L.source;
  if (!(src instanceof FootageItem) || !src.file || !src.hasVideo || (src.mainSource && src.mainSource.isStill)) return nt_err('FLUID_SELECT');
  if (L.timeRemapEnabled) return nt_err('MASK_REMAP');
  var st = L.stretch; if (!st || st < 0) return nt_err('MASK_REMAP');
  var fps = src.frameRate || comp.frameRate;
  var s0 = L.inPoint, s1 = L.outPoint;
  if (o && o.wa) { s0 = Math.max(s0, comp.workAreaStart); s1 = Math.min(s1, comp.workAreaStart + comp.workAreaDuration); if (s1 - s0 < 2 / fps) return nt_err('WA_OUTSIDE'); }
  var a = Math.max(0, (s0 - L.startTime) * 100 / st), b = Math.min(src.duration, (s1 - L.startTime) * 100 / st);
  if (b - a < 2 / fps) return nt_err('MASK_SHORT');
  return nt_ok({ path: src.file.fsName, name: L.name, index: L.index, w: src.width, h: src.height, pa: src.pixelAspect || 1, fps: fps, cfps: comp.frameRate, a: a, b: b, frames: Math.round((b - a) * fps), stretch: st });
}
// o: { file, index, a, fps, mode: 'blur' | 'fps' | 'slow', factor, outFps }
function nt_fluidApply(o) {
  return nt_run('Fluid motion', function (comp) {
    var L = nt_L(comp, o.index); if (!L) return nt_err('FLUID_SELECT');
    var item = app.project.importFile(new ImportOptions(new File(o.file)));
    try { item.pixelAspect = L.source.pixelAspect || 1; } catch (e0) {}
    var folder = null, i;
    for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FolderItem && it.name === 'uitoolkit fluid') { folder = it; break; } }
    if (!folder) folder = app.project.items.addFolder('uitoolkit fluid');
    var tag = o.mode === 'blur' ? 'motion blur' : o.mode === 'slow' ? 'slow motion' : 'fluid';
    try { item.parentFolder = folder; item.name = L.name + ' · ' + tag; } catch (e1) {}
    var lk = L.locked; L.locked = false;
    var N = comp.layers.add(item);
    N.moveBefore(L); N.name = L.name + ' · ' + tag; N.comment = 'uitoolkit fluid';
    var start = L.startTime + o.a * L.stretch / 100;
    if (o.mode === 'slow') { N.startTime = start; N.inPoint = start; N.outPoint = start + item.duration; }
    else {
      N.stretch = L.stretch; N.startTime = start;
      try { N.inPoint = Math.max(L.inPoint, start); N.outPoint = Math.min(L.outPoint, start + item.duration * L.stretch / 100); } catch (e2) {}
    }
    // same place and look as the clip: parented to it, identity transform (like the mask)
    try {
      N.parent = L;
      var tr = N.property('ADBE Transform Group'), sw = L.source.width, sh = L.source.height;
      tr.property('ADBE Anchor Point').setValue([item.width / 2, item.height / 2]);
      tr.property('ADBE Position').setValue([sw / 2, sh / 2]);
      tr.property('ADBE Scale').setValue([100 * sw / item.width, 100 * sh / item.height]);
      try { tr.property('ADBE Rotate Z').setValue(0); } catch (e3) {}
    } catch (e4) {}
    try { N.audioEnabled = false; } catch (e5) {}
    N.label = 11;
    L.locked = lk;
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    N.selected = true;
    // More frames: a 120 fps clip in a 30 fps comp shows one frame in four (it looks just like the clip): the comp takes the new rate
    var setFps = 0; if (o.mode === 'fps' && o.compFps > comp.frameRate + 0.01) { try { comp.frameRate = o.compFps; setFps = comp.frameRate; } catch (e6) {} }
    return nt_ok({ name: N.name, slowEnd: o.mode === 'slow' ? N.outPoint : 0, compFps: setFps });
  });
}

// ───────────────────────── shared: the selected footage layer and the part to work on (visible, or the work area)
function nt_clipPart(o, comp, L) {
  var src = L.source, st = L.stretch || 100;
  var still = !!(src.mainSource && src.mainSource.isStill);
  var fps = src.frameRate || comp.frameRate;
  var s0 = L.inPoint, s1 = L.outPoint;
  if (!still && o && o.wa) { s0 = Math.max(s0, comp.workAreaStart); s1 = Math.min(s1, comp.workAreaStart + comp.workAreaDuration); if (s1 - s0 < 1 / fps) return null; }
  var a = still ? 0 : Math.max(0, (s0 - L.startTime) * 100 / st), b = still ? 0 : Math.min(src.duration, (s1 - L.startTime) * 100 / st);
  return { path: src.file.fsName, name: L.name, index: L.index, w: src.width, h: src.height, fps: fps, a: a, b: b, frames: Math.max(1, Math.round((b - a) * fps)), still: still, stretch: st, s0: s0, s1: s1 };
}
function nt_footageLayer(comp, needVideo) {
  var sel = comp.selectedLayers; if (!sel.length) return null;
  for (var i = 0; i < sel.length; i++) {
    var L = sel[i], src = L.source;
    if (src instanceof FootageItem && src.file && src.hasVideo && !L.timeRemapEnabled && L.stretch > 0) { if (needVideo && src.mainSource && src.mainSource.isStill) continue; return L; }
  }
  return null;
}
function nt_folder(name) {
  for (var i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FolderItem && it.name === name) return it; }
  return app.project.items.addFolder(name);
}
function nt_pickImage() {
  var f = File.openDialog('uitoolkit · Choose an image', $.os.indexOf('Windows') >= 0 ? 'Images:*.png;*.jpg;*.jpeg;*.webp;*.gif;*.tif;*.tiff;*.psd' : function (x) { return x instanceof Folder || /\.(png|jpe?g|webp|gif|tiff?|psd)$/i.test(x.name); });
  return f ? nt_ok({ path: f.fsName }) : nt_err('CANCELLED');
}

// ───────────────────────── UPSCALE
function nt_upInfo(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var L = nt_footageLayer(comp, false); if (!L) return nt_err('UP_SELECT');
  var P = nt_clipPart(o, comp, L); if (!P) return nt_err('WA_OUTSIDE');
  if (!P.still && P.b - P.a < 1 / P.fps) return nt_err('MASK_SHORT');
  return nt_ok(P);
}
// o: { file, index, a, scale, still }: the sharper copy, right above the original, same place and size on screen
function nt_upApply(o) {
  return nt_run('Upscale', function (comp) {
    var L = nt_L(comp, o.index); if (!L) return nt_err('UP_SELECT');
    var item = app.project.importFile(new ImportOptions(new File(o.file)));
    try { item.parentFolder = nt_folder('uitoolkit upscale'); item.name = L.name + ' · x' + o.scale; } catch (e0) {}
    try { item.pixelAspect = L.source.pixelAspect || 1; } catch (e1) {}
    var lk = L.locked; L.locked = false;
    var N = comp.layers.add(item); N.moveBefore(L); N.name = L.name + ' · x' + o.scale;
    if (o.still) { N.startTime = L.startTime; N.inPoint = L.inPoint; N.outPoint = L.outPoint; }
    else { N.stretch = L.stretch; N.startTime = L.startTime + o.a * L.stretch / 100; try { N.inPoint = Math.max(L.inPoint, N.startTime); N.outPoint = Math.min(L.outPoint, N.startTime + item.duration * L.stretch / 100); } catch (e2) {} }
    N.parent = null;
    try {
      N.setParentWithJump(L);
      var tr = N.property('ADBE Transform Group');
      tr.property('ADBE Anchor Point').setValue([item.width / 2, item.height / 2]);
      tr.property('ADBE Position').setValue([L.source.width / 2, L.source.height / 2]);
      tr.property('ADBE Scale').setValue([100 / o.scale, 100 / o.scale]);
      try { tr.property('ADBE Rotate Z').setValue(0); } catch (e3) {}
    } catch (e4) {}
    try { N.audioEnabled = false; } catch (e5) {}
    N.label = 14; L.locked = lk;
    for (var i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    N.selected = true;
    return nt_ok({ name: N.name });
  });
}

// ───────────────────────── FACE TRACKING
function nt_faceInfo(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var L = nt_footageLayer(comp, true); if (!L) return nt_err('FACE_SELECT');
  var P = nt_clipPart(o, comp, L); if (!P) return nt_err('WA_OUTSIDE');
  if (P.b - P.a < 2 / P.fps) return nt_err('MASK_SHORT');
  var other = 0, sel = comp.selectedLayers;
  for (var i = 0; i < sel.length; i++) if (sel[i].index !== L.index) { other = sel[i].index; break; }
  if (o && o.needOther && !other) return nt_err('FACE_OTHER');
  P.other = other;
  return nt_ok(P);
}
function nt_setKeys(prop, times, vals) { if (prop.numKeys) while (prop.numKeys) prop.removeKey(1); prop.setValuesAtTimes(times, vals); }
// o: { index, other, a, fps, kind, text, image, td, turns, place, H0, pos[[x,y]], sc[], rx[], ry[], rz[] }
function nt_faceApply(o) {
  return nt_run('Face tracking', function (comp) {
    var L = nt_L(comp, o.index); if (!L) return nt_err('FACE_SELECT');
    var lk = L.locked; L.locked = false;
    var n = o.pos.length, times = [], i, st = L.stretch / 100;
    for (i = 0; i < n; i++) times.push(L.startTime + (o.a + i / o.fps) * st);
    var t0 = times[0], t1 = times[n - 1] + st / o.fps;
    // the motion: a null on the clip, in the clip's own pixels
    var N = comp.layers.addNull(t1 - t0);
    N.name = L.name + ' · face'; N.label = 11; N.startTime = 0; N.inPoint = t0; N.outPoint = t1;
    if (o.turns) N.threeDLayer = true;
    N.moveBefore(L);
    N.setParentWithJump(L);
    var tr = N.property('ADBE Transform Group');
    tr.property('ADBE Anchor Point').setValue(o.turns ? [0, 0, 0] : [0, 0]);
    var pv = [], sv = [];
    for (i = 0; i < n; i++) { pv.push(o.turns ? [o.pos[i][0], o.pos[i][1], 0] : [o.pos[i][0], o.pos[i][1]]); sv.push(o.turns ? [o.sc[i], o.sc[i], o.sc[i]] : [o.sc[i], o.sc[i]]); }
    nt_setKeys(tr.property('ADBE Position'), times, pv);
    nt_setKeys(tr.property('ADBE Scale'), times, sv);
    nt_setKeys(tr.property('ADBE Rotate Z'), times, o.rz);
    if (o.turns) { nt_setKeys(tr.property('ADBE Rotate X'), times, o.rx); nt_setKeys(tr.property('ADBE Rotate Y'), times, o.ry); }
    // what follows: placed above the head, on the forehead or on the face (in the null's space: pixels of the clip)
    if (o.kind === 'null') {
      N.name = L.name + ' · head'; L.locked = lk;
      for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
      N.selected = true;
      return nt_ok({ name: N.name, nul: N.name });
    }
    var H = o.H0 || 200, off = o.place === 'above' ? -1.05 * H : o.place === 'forehead' ? -0.62 * H : 0, z = o.place === 'above' ? 0 : -0.18 * H;
    var E;
    if (o.kind === 'layer') {
      E = comp.layer(o.other); if (!E) return nt_err('FACE_OTHER');
      var elk = E.locked; E.locked = false;
      if (o.turns && !E.threeDLayer) { try { E.threeDLayer = true; } catch (e0) {} }
      E.parent = N; E.locked = elk;
    } else {
      if (o.kind === 'image') {
        var item = app.project.importFile(new ImportOptions(new File(o.image)));
        try { item.parentFolder = nt_folder('uitoolkit face'); } catch (e1) {}
        E = comp.layers.add(item);
      } else {
        E = comp.layers.addText(o.text);
        var tp = E.property('ADBE Text Properties').property('ADBE Text Document'), td = tp.value;
        td.fontSize = Math.max(8, Math.round(H * 0.3)); td.justification = ParagraphJustification.CENTER_JUSTIFY;
        try { td.applyFill = true; td.fillColor = [1, 1, 1]; } catch (e2) {}
        tp.setValue(td);
      }
      E.moveBefore(N); E.startTime = 0; E.inPoint = t0; E.outPoint = t1;
      if (o.turns) E.threeDLayer = true;
      E.setParentWithJump(N);
      var et = E.property('ADBE Transform Group');
      var r = E.sourceRectAtTime(t0, false);
      et.property('ADBE Anchor Point').setValue(o.turns ? [r.left + r.width / 2, r.top + r.height / 2, 0] : [r.left + r.width / 2, r.top + r.height / 2]);
      et.property('ADBE Position').setValue(o.turns ? [0, off, z] : [0, off]);
      var k = o.kind === 'image' ? 100 * 0.9 * H / Math.max(1, r.width) : 100;
      et.property('ADBE Scale').setValue(o.turns ? [k, k, k] : [k, k]);
      try { et.property('ADBE Rotate Z').setValue(0); } catch (e3) {}
      // 3D text: depth, with the Advanced 3D renderer (After Effects 2023+), else Cinema 4D (older)
      if (o.kind === 'text' && o.td && o.turns) {
        var ok = false;
        try { comp.renderer = 'ADBE Advanced 3d'; ok = true; } catch (e4) { try { comp.renderer = 'ADBE Ernst'; ok = true; } catch (e5) {} }
        if (ok) { try { E.property('ADBE Extrsn Options Group').property('ADBE Extrsn Depth').setValue(Math.round(H * 0.12)); } catch (e6) {} }
      }
    }
    L.locked = lk;
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    E.selected = true;
    return nt_ok({ name: E.name, nul: N.name });
  });
}

// ───────────────────────── COLOR MATCH
function nt_colorInfo(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var L = nt_footageLayer(comp, false); if (!L) return nt_err('COLOR_SELECT');
  var P = nt_clipPart(o, comp, L); if (!P) return nt_err('WA_OUTSIDE');
  return nt_ok(P);
}
// Exposure, its 14 one-value controls in order: channels, master E/O/G, red E/O/G, green E/O/G, blue E/O/G, bypass
function nt_oneD(fx) { var a = []; for (var i = 1; i <= fx.numProperties; i++) { var p = fx.property(i); try { if (p.propertyValueType === PropertyValueType.OneD) a.push(p); } catch (e) {} } return a; }
// o: { index, gain[3], lift[3], sat }
function nt_colorApply(o) {
  return nt_run('Color match', function (comp) {
    var L = nt_L(comp, o.index); if (!L) return nt_err('COLOR_SELECT');
    var fxs = L.property('ADBE Effect Parade'), ex = null, vb = null, i;
    for (i = 1; i <= fxs.numProperties; i++) { var f = fxs.property(i); if (f.name === 'uitoolkit color match') ex = f; else if (f.name === 'uitoolkit color match · saturation') vb = f; }
    if (!ex) { ex = fxs.addProperty('ADBE Exposure2'); ex.name = 'uitoolkit color match'; }
    if (!vb) { vb = fxs.addProperty('ADBE Vibrance'); vb.name = 'uitoolkit color match · saturation'; }
    var p = nt_oneD(ex);
    if (p.length < 14) return nt_err('COLOR_FX');
    p[0].setValue(2); // individual channels
    for (var c = 0; c < 3; c++) {
      p[4 + c * 3].setValue(Math.log(Math.max(0.05, o.gain[c])) / Math.LN2); // exposure (stops) = gain
      p[5 + c * 3].setValue(o.lift[c]); // offset = lift
      p[6 + c * 3].setValue(1); // gamma
    }
    p[13].setValue(1); // on the picture's own values (not linear light): exactly the measured match
    var q = nt_oneD(vb); if (q.length >= 2) { q[0].setValue(0); q[1].setValue(Math.max(-100, Math.min(100, o.sat))); }
    return nt_ok({ name: L.name });
  });
}

// ── Lumetri Color, set by measuring: a small test comp (a few frames of the clip side by side, an adjustment layer
// with Lumetri above them) is rendered after each try, the panel compares it with the reference and adjusts.
var NT_CM = null; // { comp, fx }
function nt_cmProps(fx) { // every control of Lumetri: index, name, type, value, range
  var a = [];
  for (var i = 1; i <= fx.numProperties; i++) {
    var p = fx.property(i), t = '';
    try { t = p.propertyValueType === PropertyValueType.OneD ? '1' : p.propertyValueType === PropertyValueType.COLOR ? 'c' : ''; } catch (e) {}
    if (!t) { a.push({ i: i, n: p.name, t: '' }); continue; }
    var v = null, mn = null, mx = null;
    try { v = p.value; } catch (e1) {}
    try { if (p.hasMin) mn = p.minValue; if (p.hasMax) mx = p.maxValue; } catch (e2) {}
    a.push({ i: i, n: p.name, m: p.matchName, t: t, v: v, mn: mn, mx: mx });
  }
  return a;
}
function nt_cmSet(fx, set) {
  for (var k = 0; k < set.length; k++) { try { var p = fx.property(set[k][0]); if (p.numKeys) { while (p.numKeys) p.removeKey(1); } p.setValue(set[k][1]); } catch (e) {} }
}
// o: { index, times[] (seconds of the source), cw }: the test comp; answers Lumetri's controls
function nt_cmStart(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var L = comp.layer(o.index); if (!L || !(L.source instanceof FootageItem)) return nt_err('COLOR_SELECT');
  nt_cmEnd();
  var src = L.source, n = o.times.length, cw = o.cw || 160, ch = Math.max(16, Math.round(cw * src.height / src.width / 2) * 2);
  var fps = src.frameRate || comp.frameRate || 25;
  var C = app.project.items.addComp('uitoolkit color match (test)', cw * n, ch, 1, 1, fps);
  try { C.parentFolder = nt_folder('uitoolkit Labs'); } catch (e0) {}
  for (var k = 0; k < n; k++) {
    var F = C.layers.add(src); F.startTime = -o.times[k];
    F.property('ADBE Transform Group').property('ADBE Scale').setValue([cw / src.width * 100, ch / src.height * 100]);
    F.property('ADBE Transform Group').property('ADBE Position').setValue([cw * k + cw / 2, ch / 2]);
  }
  var A = C.layers.addSolid([1, 1, 1], 'Lumetri', C.width, C.height, 1, C.duration); A.adjustmentLayer = true; A.moveToBeginning();
  var fx = null; try { fx = A.property('ADBE Effect Parade').addProperty('ADBE Lumetri'); } catch (e) {}
  if (!fx) { try { C.remove(); } catch (e2) {} return nt_err('COLOR_FX'); }
  if (typeof C.saveFrameToPng !== 'function') { try { C.remove(); } catch (e3) {} return nt_err('NO_RENDER'); }
  NT_CM = { comp: C, fx: fx };
  return nt_ok({ props: nt_cmProps(fx), w: C.width, h: C.height });
}
// o: { set: [[index, value]…], file }: the controls set, then the test comp saved as PNG
function nt_cmEval(o) {
  if (!NT_CM) return nt_err('COLOR_FX');
  nt_cmSet(NT_CM.fx, o.set);
  var f = new File(o.file); try { if (f.exists) f.remove(); } catch (e) {}
  try { NT_CM.comp.saveFrameToPng(0, f); } catch (e2) { return nt_err(String(e2.message || e2)); }
  return nt_ok({});
}
function nt_cmEnd() {
  if (NT_CM) { try { NT_CM.comp.remove(); } catch (e) {} NT_CM = null; }
  return nt_ok({});
}
// o: { index, set: [[index, value]…] }: Lumetri Color on the layer itself ("uitoolkit color match"), the older
// Exposure + Vibrance of the toolkit taken off
function nt_cmApply(o) {
  return nt_run('Color match', function (comp) {
    var L = nt_L(comp, o.index); if (!L) return nt_err('COLOR_SELECT');
    var fxs = L.property('ADBE Effect Parade'), fx = null, i;
    for (i = fxs.numProperties; i >= 1; i--) { var f = fxs.property(i); if ((f.name === 'uitoolkit color match' || f.name === 'uitoolkit color match · saturation') && f.matchName !== 'ADBE Lumetri') f.remove(); }
    for (i = 1; i <= fxs.numProperties; i++) if (fxs.property(i).name === 'uitoolkit color match') fx = fxs.property(i);
    if (!fx) { fx = fxs.addProperty('ADBE Lumetri'); fx.name = 'uitoolkit color match'; }
    nt_cmSet(fx, o.set);
    return nt_ok({ name: L.name });
  });
}

// ═════════════ ae_host301.jsx

// ═════════════════════════ 3.0.1 → 3.5 (After Effects): what the panel asks for since 3.0.1 and that the 3.0 host
// didn't have yet. Loaded after the 3.0 functions: a function written again here replaces the one above.

// ───────────────────────── context: + the text of the selected text layer (the text animation preview shows it)
function nt_context1(wantText) {
  var c = nt_comp();
  if (!c) return nt_ok({ comp: null });
  var sel = c.selectedLayers, names = [];
  var aud = null, audN = 0, text = '';
  for (var i = 0; i < sel.length; i++) {
    if (i < 3) names.push(sel[i].name);
    if (!aud && sel[i].hasAudio && sel[i].source && sel[i].source.file) aud = { i: sel[i].index, n: sel[i].name, id: sel[i].source.id, a: sel[i].inPoint, b: sel[i].outPoint };
    else if (!aud && sel[i].hasAudio && sel[i].source instanceof CompItem) aud = { i: sel[i].index, n: sel[i].name, id: 'c' + sel[i].source.id, a: sel[i].inPoint, b: sel[i].outPoint, comp: 1 };
    if (nt_audible(sel[i])) audN++;
    if (wantText && !text && sel[i] instanceof TextLayer) { try { text = String(sel[i].property('ADBE Text Properties').property('ADBE Text Document').value.text).substring(0, 80); } catch (eT) {} }
  }
  if (aud && audN > 1) { aud.count = audN; var lo = 1e9, hi = -1e9; for (var j = 0; j < sel.length; j++) if (nt_audible(sel[j])) { lo = Math.min(lo, sel[j].inPoint); hi = Math.max(hi, sel[j].outPoint); } aud.a = lo; aud.b = hi; }
  return nt_ok({ comp: c.name, w: c.width, h: c.height, fps: Math.round(c.frameRate * 100) / 100, selected: sel.length, names: names, aud: aud, text: text });
}

// ───────────────────────── a new null takes the selected layers (they keep their place)
var nt_create30 = nt_create;
nt_create = function (type, opts) {
  if (type !== 'null') return nt_create30(type, opts);
  opts = opts || {};
  return nt_run('Add null', function (comp) {
    var sel = comp.selectedLayers, kids = [], i, t0 = 1e9, t1 = -1e9;
    for (i = 0; i < sel.length; i++) { kids.push(sel[i]); t0 = Math.min(t0, sel[i].inPoint); t1 = Math.max(t1, sel[i].outPoint); }
    var l = comp.layers.addNull(comp.duration); l.name = opts.name || 'Control';
    l.property('ADBE Transform Group').property('ADBE Position').setValue([comp.width / 2, comp.height / 2]);
    if (kids.length) {
      kids.sort(function (a, b) { return a.index - b.index; });
      l.moveBefore(kids[0]);
      if (opts.matchDuration) { try { l.inPoint = Math.max(0, t0); l.outPoint = t1; } catch (e0) {} }
      for (i = 0; i < kids.length; i++) {
        var K = kids[i]; if (K.index === l.index) continue;
        var lk = K.locked; K.locked = false;
        // .parent = keeps the layer where it is (setParentWithJump would make it jump by the null's transform)
        try { if (!K.parent) K.parent = l; } catch (e1) {}
        K.locked = lk;
      }
    } else if (opts.fromPlayhead) { l.inPoint = comp.time; }
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    l.selected = true;
    return nt_ok({ name: l.name, kids: kids.length });
  });
};

// ───────────────────────── the AI tools: "only the visible part" off → the whole video file
function nt_wholePart(o, L, info) {
  if (!o || !o.whole || !L || !L.source) return info;
  var dur = L.source.duration;
  info.a = 0; info.b = dur; info.frames = Math.round(dur * (info.fps || 30));
  if (info.s !== undefined) { info.s = L.startTime; info.e = L.startTime + dur; }
  return info;
}
var nt_maskInfo30 = nt_maskInfo, nt_fluidInfo30 = nt_fluidInfo, nt_faceInfo30 = nt_faceInfo, nt_voiceInfo30 = nt_voiceInfo;
function nt_infoWhole(fn, o) {
  var raw = fn(o), r; try { r = eval('(' + raw + ')'); } catch (e) { return raw; }
  if (!r || !r.ok || !o || !o.whole) return raw;
  var comp = nt_comp(); var L = comp ? comp.layer(r.index) : null;
  return nt_ok(nt_wholePart(o, L, r));
}
nt_maskInfo = function (o) { return nt_infoWhole(nt_maskInfo30, o); };
nt_fluidInfo = function (o) { return nt_infoWhole(nt_fluidInfo30, o); };
nt_faceInfo = function (o) { return nt_infoWhole(nt_faceInfo30, o); };
nt_voiceInfo = function (o) { return nt_infoWhole(nt_voiceInfo30, o); };

// ───────────────────────── mask: soft edges (a blur on the matte, in pixels of the comp)
function nt_softMatte(M, px) {
  var fxs = M.property('ADBE Effect Parade'), fx = null, i;
  for (i = 1; i <= fxs.numProperties; i++) if (fxs.property(i).name === 'uitoolkit soft edges') { fx = fxs.property(i); break; }
  if (!(px > 0)) { if (fx) fx.remove(); return; }
  if (!fx) { fx = fxs.addProperty('ADBE Gaussian Blur 2'); fx.name = 'uitoolkit soft edges'; }
  try { fx.property('ADBE Gaussian Blur 2-0001').setValue(px); } catch (e0) { try { fx.property(1).setValue(px); } catch (e1) {} }
  try { fx.property('ADBE Gaussian Blur 2-0003').setValue(1); } catch (e2) {} // repeat edge pixels
}
var nt_maskApply30 = nt_maskApply;
nt_maskApply = function (o) {
  app.beginUndoGroup('uitoolkit: Character mask'); // the soft edges in the same undo step as the mask
  var raw = nt_maskApply30(o), r = null;
  try {
    r = eval('(' + raw + ')');
    if (r && r.ok && o && o.soft > 0) { var comp = nt_comp(); for (var i = 1; i <= comp.numLayers; i++) if (comp.layer(i).name === r.name) { nt_softMatte(comp.layer(i), o.soft); break; } }
  } catch (e) {}
  app.endUndoGroup();
  if (r && r.ok && r.fp) { r.fp = nt_fp(); return nt_json(r); }
  return raw;
};
function nt_maskSoft(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  for (var i = 1; i <= comp.numLayers; i++) {
    var M = comp.layer(i); if (M.name !== o.name) continue;
    app.beginUndoGroup('Mask soft edges');
    try { var lk = M.locked; M.locked = false; nt_softMatte(M, Number(o.px) || 0); M.locked = lk; } catch (e) {}
    app.endUndoGroup();
    return nt_ok({});
  }
  return nt_err('MASK_GONE');
}

// ───────────────────────── render: the project saved, the panel renders a copy of it
function nt_renderSave(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  if (!app.project.file) return nt_err('RENDER_UNSAVED');
  try { if (app.project.dirty) app.project.save(); } catch (e0) { return nt_err('RENDER_SAVE'); }
  return nt_ok({ project: app.project.file.fsName });
}

// ───────────────────────── caption styles: a text named "Caption style" that the captions copy
function nt_capNewText(comp, text) {
  var w = comp.width, h = comp.height, fs = Math.round(h * 0.06);
  var l = comp.layers.addText(text);
  var src = l.property('ADBE Text Properties').property('ADBE Text Document'), td = src.value;
  td.fontSize = fs; td.fillColor = [1, 1, 1]; td.justification = ParagraphJustification.CENTER_JUSTIFY;
  try { td.applyStroke = true; td.strokeColor = [0, 0, 0]; td.strokeWidth = Math.max(2, Math.round(fs * 0.07)); td.strokeOverFill = false; } catch (e2) {}
  src.setValue(td);
  var ap = l.property('ADBE Transform Group').property('ADBE Anchor Point');
  try { var rc = l.sourceRectAtTime(comp.time, false); ap.setValue([rc.left + rc.width / 2, rc.top + rc.height / 2]); } catch (eR) {}
  try { ap.expression = '// uitoolkit: keeps the caption centered\nvar r = sourceRectAtTime(time, false);\n[r.left + r.width / 2, r.top + r.height / 2]'; } catch (eX) {}
  l.property('ADBE Transform Group').property('ADBE Position').setValue([w / 2, h > w ? h * 0.7 : h * 0.82]);
  return l;
}
function nt_capStyleNew() {
  return nt_run('Caption style', function (comp) {
    var tpl = nt_findTemplate(comp), created = false, i;
    if (!tpl) { tpl = nt_capNewText(comp, 'Caption style'); tpl.name = 'Caption style'; tpl.label = 11; created = true; }
    tpl.enabled = true;
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    tpl.selected = true;
    return nt_ok({ created: created, name: tpl.name });
  });
}
function nt_capStyleSave() {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var tpl = nt_findTemplate(comp); if (!tpl) return nt_err('NO_STYLE');
  var ctx = { comps: {}, depth: 0, count: 0 }, pos = {}; pos[tpl.index] = 0;
  $.global.nt_keyCount = 0;
  var d; try { d = nt_layerSer(tpl, ctx, pos); } catch (e) { return nt_err(String(e.message || e)); }
  d.sw = d.sw || {}; d.sw.enabled = true; d.sw.locked = false;
  return nt_ok({ data: { v: 35, kind: 'capstyle', t0: tpl.inPoint, w: comp.width, h: comp.height, layers: [d], comps: ctx.comps } });
}
function nt_capStyleUse(data, o) {
  o = o || {};
  if (!data || !data.layers || !data.layers.length) return nt_err('STYLE_OLD');
  return nt_run('Caption style', function (comp) {
    var had = false, i;
    for (i = comp.numLayers; i >= 1; i--) { var L = comp.layer(i); if (L instanceof TextLayer && /^captions? style$/i.test(L.name)) { had = true; L.locked = false; L.remove(); } }
    var ctx = { comps: data.comps || {}, made: {}, missing: [], folder: null };
    var made = nt_buildLayers(comp, data.layers, ctx, comp.time - (data.t0 || 0));
    var T = made[0]; if (!T) return nt_err('STYLE_OLD');
    nt_fitToComp(comp, made, data.w, data.h);
    try { T.name = 'Caption style'; T.enabled = true; T.moveToBeginning(); } catch (e0) {}
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    T.selected = true;
    return nt_ok({ created: !had, name: T.name });
  });
}

// ───────────────────────── auto captions: the style text is copied, then hidden; letter by letter types them in
function nt_captions(items, o) {
  o = o || {};
  return nt_run('Auto captions', function (comp) {
    if (!items || !items.length) return nt_err('NO_WORDS');
    var tpl = nt_findTemplate(comp), fd = comp.frameDuration, made = [], i;
    var clip = null; try { if (o.index) clip = nt_L(comp, o.index); } catch (eC) {}
    for (var n = 0; n < items.length; n++) {
      var it = items[n], text = String(it.text).replace(/(^|\s)[\-‐-―−~]+/g, '$1').replace(/[\-‐-―−~]+(\s|$)/g, '$1').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
      if (!text) continue;
      if (o.upper) text = text.toUpperCase();
      var a = Math.round(it.a / fd) * fd, b = Math.min(comp.duration, Math.max(a + fd * 2, Math.round(it.b / fd) * fd)), l, src, td;
      if (a >= comp.duration - fd) continue;
      if (tpl) {
        var lk = tpl.locked; tpl.locked = false;
        l = tpl.duplicate(); tpl.locked = lk; l.locked = false;
        src = l.property('ADBE Text Properties').property('ADBE Text Document');
        nt_clearKeys(src);
        td = src.value; td.text = text; src.setValue(td);
        l.startTime += a - tpl.inPoint;
        l.inPoint = a; try { l.outPoint = b; } catch (e1) {}
        l.enabled = true;
      } else {
        l = nt_capNewText(comp, text);
        if (o.pos === 'center') l.property('ADBE Transform Group').property('ADBE Position').setValue([comp.width / 2, comp.height / 2]);
        l.inPoint = a; l.outPoint = b;
        l.label = 11;
      }
      l.name = text.length > 40 ? text.substring(0, 39) + '...' : text;
      if (it.tw && it.tw.length) { try { nt_typeOn(l, it.tw); } catch (eT) {} }
      made.push(l);
    }
    var seq = o.stair === 'down' ? made.slice().reverse() : made, anchor = clip;
    for (i = 0; i < seq.length; i++) { try { if (anchor) seq[i].moveBefore(anchor); } catch (eM) {} anchor = seq[i]; }
    if (tpl && made.length) { try { var tl = tpl.locked; tpl.locked = false; tpl.enabled = false; tpl.locked = tl; } catch (eH) {} } // the style text goes away (kept, hidden, for the next time)
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    for (i = 0; i < made.length; i++) made[i].selected = true;
    return nt_ok({ count: made.length, template: tpl ? tpl.name : null });
  });
}

// ───────────────────────── TEXT ANIMATIONS: one text animator per part (position, scale, rotation, opacity, blur),
// an Expression Selector that runs the ease, and sliders in Effect Controls: "<name> · Progress" (two keyframes:
// move them to change the timing), "Stagger", "Speed" (loops). Everything is named "uitoolkit …" to be found again.
var NT_TA_BASED = { 2: 2, 3: 3, 4: 4 }; // characters excluding spaces, words, lines
function nt_taSlider(L, name, v) {
  var fx = L.property('ADBE Effect Parade').addProperty('ADBE Slider Control');
  fx.name = name; fx.property(1).setValue(v); return fx.property(1);
}
function nt_taPrefix(L, name) {
  var fxs = L.property('ADBE Effect Parade'), n = 1, used = true;
  while (used) {
    var P = 'uitoolkit ' + name + (n > 1 ? ' ' + n : '') + ' · ';
    used = false;
    for (var i = 1; i <= fxs.numProperties; i++) if (fxs.property(i).name.indexOf(P) === 0) { used = true; break; }
    if (!used) return P;
    n++;
  }
}
function nt_taClear(L) {
  var n = 0, i, an = L.property('ADBE Text Properties').property('ADBE Text Animators'), fxs = L.property('ADBE Effect Parade');
  for (i = an.numProperties; i >= 1; i--) if (an.property(i).name.indexOf('uitoolkit ') === 0) { an.property(i).remove(); n++; }
  for (i = fxs.numProperties; i >= 1; i--) if (fxs.property(i).name.indexOf('uitoolkit ') === 0 && fxs.property(i).matchName === 'ADBE Slider Control') { fxs.property(i).remove(); n++; }
  return n;
}
function nt_textAnim(o) {
  return nt_run('Text animation ' + (o.name || ''), function (comp) {
    var sel = comp.selectedLayers, count = 0, skipped = 0, errors = [], fd = comp.frameDuration, i, k;
    for (i = 0; i < sel.length; i++) {
      var L = sel[i];
      if (!(L instanceof TextLayer)) { skipped++; continue; }
      var lk = L.locked; L.locked = false;
      try {
        if (o.replace) nt_taClear(L);
        var src = L.property('ADBE Text Properties').property('ADBE Text Document'), fs = 100;
        try { fs = src.valueAtTime(comp.time, false).fontSize || 100; } catch (e0) {}
        var P = nt_taPrefix(L, o.name || 'Text');
        // the timing: from the playhead when it is on the layer, else from its start (an exit ends at its end)
        var dur = Math.max(2, o.dur || 18) * fd, t0 = comp.time;
        if (t0 < L.inPoint || t0 >= L.outPoint) t0 = o.dir === 'out' ? Math.max(L.inPoint, L.outPoint - dur) : L.inPoint;
        if (o.dir === 'loop') { nt_taSlider(L, P + 'Speed', o.speed || 0.8); nt_taSlider(L, P + 'Stagger', o.stagger || 0); }
        else {
          var pr = nt_taSlider(L, P + 'Progress', 0);
          pr.setValueAtTime(t0, 0); pr.setValueAtTime(t0 + dur, 100);
          nt_taSlider(L, P + 'Stagger', o.stagger || 0);
        }
        var parts = o.parts || [];
        for (k = 0; k < parts.length; k++) {
          var pt = parts[k], pp = pt.props || {};
          var A = L.property('ADBE Text Properties').property('ADBE Text Animators').addProperty('ADBE Text Animator');
          A.name = P + 'part ' + (k + 1);
          var G = A.property('ADBE Text Animator Properties');
          if (pp.pos) G.addProperty('ADBE Text Position 3D').setValue([pp.pos[0] * fs, pp.pos[1] * fs, 0]);
          if (pp.sc !== undefined && pp.sc !== null) G.addProperty('ADBE Text Scale 3D').setValue([pp.sc, pp.sc, 100]);
          if (pp.rot) G.addProperty('ADBE Text Rotation').setValue(pp.rot);
          if (pp.op !== undefined && pp.op !== null) G.addProperty('ADBE Text Opacity').setValue(pp.op);
          if (pp.blur) G.addProperty('ADBE Text Blur').setValue([pp.blur * fs, pp.blur * fs]);
          // around the middle of each letter / word / line (scale and rotation)
          try { L.property('ADBE Text Properties').property('ADBE Text More Options').property('ADBE Text Anchor Point Grouping').setValue(o.unit === 3 ? 2 : o.unit === 4 ? 3 : 1); } catch (e1) {}
          var S = A.property('ADBE Text Selectors').addProperty('ADBE Text Expressible Selector');
          // EffectCraft names these two 'basedOn' and 'amount' (After Effects: the match names below)
          var RT = S.property('ADBE Text Range Type2') || S.property('basedOn') || S.property('Based On');
          try { if (RT) RT.setValue(NT_TA_BASED[o.unit] || 2); } catch (e2) {}
          var AM = S.property('ADBE Text Expressible Amount') || S.property('amount') || S.property('Amount');
          if (!AM) throw new Error('This app has no Expression Selector Amount');
          AM.expression = String(pt.expr || '[100,100,100]').replace(/__P__/g, P);
        }
        count++;
      } catch (e) { errors.push(L.name + ': ' + (e.message || e)); }
      L.locked = lk;
    }
    if (!count) return nt_err(errors.length ? errors[0] : 'NO_TEXT');
    return nt_ok({ count: count, skipped: skipped, errors: errors });
  });
}
function nt_textAnimRemove() {
  return nt_run('Remove text animations', function (comp) {
    var sel = comp.selectedLayers, n = 0;
    for (var i = 0; i < sel.length; i++) { var L = sel[i]; if (!(L instanceof TextLayer)) continue; var lk = L.locked; L.locked = false; if (nt_taClear(L)) n++; L.locked = lk; }
    if (!n) return nt_err('NO_TEXT');
    return nt_ok({ count: n });
  });
}

// ───────────────────────── remove the silences: each range (comp time) is cut out of the selected layers,
// and with ripple everything after moves back
function nt_cutSilences(o) {
  return nt_run('Remove silences', function (comp) {
    var sel = comp.selectedLayers, rs = ((o && o.ranges) || []).slice(), i, j, n = 0;
    if (!sel.length) return nt_err('NOTHING_SELECTED');
    var layers = []; for (i = 0; i < sel.length; i++) layers.push(sel[i]);
    rs.sort(function (x, y) { return y[0] - x[0]; }); // from the end: the earlier times stay valid
    for (j = 0; j < rs.length; j++) {
      var a = rs[j][0], b = rs[j][1]; if (b - a < comp.frameDuration) continue;
      var pieces = [];
      for (i = 0; i < layers.length; i++) {
        var L = layers[i];
        if (L.outPoint <= a + 0.0001 || L.inPoint >= b - 0.0001) { pieces.push(L); continue; }
        var lk = L.locked; L.locked = false;
        if (L.outPoint > b) { var R = L.duplicate(); R.inPoint = b; R.locked = lk; pieces.push(R); }
        if (L.inPoint < a) { L.outPoint = a; L.locked = lk; pieces.push(L); } else L.remove();
      }
      layers = pieces; n++;
      if (o.ripple) { // the pieces after the silence move back by its length (the other layers stay where they are)
        var d = b - a;
        for (i = 0; i < pieces.length; i++) { var M = pieces[i]; if (M.inPoint >= b - 0.0001) { var l2 = M.locked; M.locked = false; M.startTime -= d; M.locked = l2; } }
      }
    }
    if (!n) return nt_err('NO_SILENCE');
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    for (i = 0; i < layers.length; i++) { try { layers[i].selected = true; } catch (e) {} }
    return nt_ok({ count: n });
  });
}

// ═════════════ ae_host35.jsx

// ═════════════ 3.5
// ── CURVES of several points: the points in between become keyframes, each piece gets its own ease.
// segs: [{ x0, y0, x1, y1, r: [x, y], l: [x, y] }] in the graph's units (x: time 0 → 1 between the two keyframes,
// y: change 0 → 1), r and l the handles out of the first point and into the second one.
function nt_lerpV(a, b, k) { if (a instanceof Array) { var o = []; for (var i = 0; i < a.length; i++) o.push(a[i] + (b[i] - a[i]) * k); return o; } return a + (b - a) * k; }
function nt_curveApplyPts(segs) {
  return nt_run('Apply curve', function (comp) {
    var pairs = nt_selectedPairs(comp);
    if (!pairs.length) return nt_err('NO_KEYS');
    if (!segs || !segs.length) return nt_err('NO_KEYS');
    // per property, from the last pair to the first: new keyframes don't shift the pairs still to do
    var done = 0, flat = false, i, s, groups = [], order = [];
    for (i = 0; i < pairs.length; i++) { var gi = -1; for (var q = 0; q < groups.length; q++) if (groups[q].p === pairs[i][0]) gi = q; if (gi < 0) { groups.push({ p: pairs[i][0], ks: [] }); gi = groups.length - 1; } groups[gi].ks.push(pairs[i][1]); }
    for (i = 0; i < groups.length; i++) { groups[i].ks.sort(function (a, b) { return b - a; }); for (var z = 0; z < groups[i].ks.length; z++) order.push([groups[i].p, groups[i].ks[z]]); }
    for (i = 0; i < order.length; i++) {
      var p = order[i][0], k = order[i][1];
      var t1 = p.keyTime(k), t2 = p.keyTime(k + 1), v1 = p.keyValue(k), v2 = p.keyValue(k + 1), T = t2 - t1;
      if (T <= 0) continue;
      var avg = nt_avgSpeeds(p, k); // per dimension (or along the path): units per second, the whole pair
      var dims = p.keyOutTemporalEase(k).length, sgn = [];
      var w1 = v1 instanceof Array ? v1 : [v1], w2 = v2 instanceof Array ? v2 : [v2];
      for (var d = 0; d < dims; d++) sgn.push(p.isSpatial ? 1 : (w2[Math.min(d, w2.length - 1)] < w1[Math.min(d, w1.length - 1)] ? -1 : 1));
      // the keyframes in between
      var idx = [k];
      for (s = 0; s < segs.length - 1; s++) {
        var tt = t1 + segs[s].x1 * T, vv = nt_lerpV(v1, v2, segs[s].y1);
        var ni = p.addKey(tt); p.setValueAtKey(ni, vv); idx.push(ni);
      }
      idx.push(idx[idx.length - 1] + 1); // the second keyframe of the pair, now after the new ones
      for (s = 0; s < segs.length; s++) {
        var g = segs[s], A = idx[s], B = idx[s + 1], dx = g.x1 - g.x0;
        if (dx <= 0) continue;
        var rx = Math.max(1e-4, g.r[0] - g.x0), lx = Math.max(1e-4, g.x1 - g.l[0]);
        var outInf = Math.max(0.1, Math.min(100, rx / dx * 100)), inInf = Math.max(0.1, Math.min(100, lx / dx * 100));
        var outE = [], inE = [];
        for (d = 0; d < dims; d++) {
          var a = avg[Math.min(d, avg.length - 1)] * sgn[d];
          // the slope of a handle in the graph × the average speed of the whole pair = the speed in After Effects
          var so = ((g.r[1] - g.y0) / rx) * a, si = ((g.y1 - g.l[1]) / lx) * a;
          if (p.isSpatial && (so < 0 || si < 0)) { so = Math.max(0, so); si = Math.max(0, si); flat = true; }
          outE.push(new KeyframeEase(so, outInf)); inE.push(new KeyframeEase(si, inInf));
        }
        try { p.setTemporalAutoBezierAtKey(A, false); p.setTemporalAutoBezierAtKey(B, false); p.setTemporalContinuousAtKey(A, false); p.setTemporalContinuousAtKey(B, false); } catch (eC) {}
        try { p.setInterpolationTypeAtKey(A, p.keyInInterpolationType(A), KeyframeInterpolationType.BEZIER); p.setInterpolationTypeAtKey(B, KeyframeInterpolationType.BEZIER, p.keyOutInterpolationType(B)); } catch (eI) {}
        p.setTemporalEaseAtKey(A, p.keyInTemporalEase(A), outE);
        p.setTemporalEaseAtKey(B, inE, p.keyOutTemporalEase(B));
      }
      done++;
    }
    return nt_ok({ count: done, flat: flat });
  });
}

// ── FIT TO COMP: the selected layers fit the comp (nothing cut) or fill it (no border), centred
function nt_fitLayers(o) {
  o = o || {};
  return nt_run('Fit to comp', function (comp) {
    var sel = comp.selectedLayers, n = 0, anim = 0;
    if (!sel.length) return nt_err('NO_SELECTION');
    for (var i = 0; i < sel.length; i++) {
      var L = sel[i]; if (L instanceof CameraLayer || L instanceof LightLayer) continue;
      var lk = L.locked; L.locked = false;
      var tr = L.property('ADBE Transform Group'), r = null;
      try { r = L.sourceRectAtTime(comp.time, false); } catch (e) {}
      var w = r && r.width ? r.width : (L.source ? L.source.width : 0), h = r && r.height ? r.height : (L.source ? L.source.height : 0);
      if (!w || !h) { L.locked = lk; continue; }
      var sc = tr.property('ADBE Scale'), ps = tr.property('ADBE Position'), ap = tr.property('ADBE Anchor Point');
      if (sc.numKeys || ps.numKeys) { anim++; L.locked = lk; continue; }
      var k = (o.mode === 'fill' ? Math.max(comp.width / w, comp.height / h) : Math.min(comp.width / w, comp.height / h)) * 100;
      var cx = r ? r.left + r.width / 2 : w / 2, cy = r ? r.top + r.height / 2 : h / 2;
      try { if (!ap.numKeys) ap.setValue(L.threeDLayer ? [cx, cy, 0] : [cx, cy]); } catch (e1) {}
      try { sc.setValue(L.threeDLayer ? [k, k, k] : [k, k]); } catch (e2) {}
      try { if (L.parent) { /* parented: centred in its parent's space is not the comp's centre */ } else ps.setValue(L.threeDLayer ? [comp.width / 2, comp.height / 2, ps.value[2]] : [comp.width / 2, comp.height / 2]); } catch (e3) {}
      L.locked = lk; n++;
    }
    if (!n) return nt_err(anim ? 'FIT_ANIM' : 'NO_SELECTION');
    return nt_ok({ count: n, skipped: anim });
  });
}

// ── STABILIZE: Warp Stabilizer on the selected footage layers (After Effects analyses them in the background)
function nt_stabilize() {
  return nt_run('Stabilize', function (comp) {
    var sel = comp.selectedLayers, n = 0, i;
    if (!sel.length) return nt_err('NO_SELECTION');
    for (i = 0; i < sel.length; i++) {
      var L = sel[i]; if (!(L.source instanceof FootageItem) && !(L.source instanceof CompItem)) continue;
      var lk = L.locked; L.locked = false;
      var fx = L.property('ADBE Effect Parade'), ok = false;
      var names = ['ADBE SubspaceStabilizer', 'VFX Warp Stabilizer 2', 'ADBE Warp Stabilizer'];
      for (var j = 0; j < names.length && !ok; j++) { try { if (fx.canAddProperty(names[j])) { fx.addProperty(names[j]); ok = true; } } catch (e) {} }
      L.locked = lk; if (ok) n++;
    }
    if (!n) return nt_err('STAB_FAIL');
    return nt_ok({ count: n });
  });
}

// ── ORGANIZE THE PROJECT: what's in it (scan), then into folders (apply). Unused footage can be removed (it goes
// back with Ctrl+Z). The files on the disk never move.
function nt_orgScan() {
  if (!app.project) return nt_err('NO_COMP');
  var out = [];
  for (var i = 1; i <= app.project.numItems; i++) {
    var it = app.project.item(i); if (it instanceof FolderItem) continue;
    var d = { id: String(it.id), name: it.name, ext: '', used: true, kind: 'footage', bin: it.parentFolder && it.parentFolder !== app.project.rootFolder ? it.parentFolder.name : '' };
    if (it instanceof CompItem) { d.kind = 'comp'; d.seq = true; d.pre = it.usedIn.length > 0; }
    else if (it instanceof FootageItem) {
      var ms = it.mainSource;
      if (ms instanceof SolidSource) d.kind = 'solid';
      else if (ms instanceof FileSource && ms.file) { var m = /\.([A-Za-z0-9]{1,6})$/.exec(ms.file.name); d.ext = m ? m[1].toLowerCase() : ''; }
      else d.kind = 'placeholder';
      d.used = it.usedIn.length > 0;
    }
    out.push(d);
  }
  return nt_ok({ items: out, app: 'ae' });
}
// plan: { groups: [{ folder, ids }], unused: { folder, ids, remove } }
function nt_orgApply(plan) {
  return nt_run('Organize the project', function () {
    var byId = {}, i, moved = 0, made = 0, deleted = 0;
    for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); byId[String(it.id)] = it; }
    var folderOf = function (name) {
      var root = app.project.rootFolder;
      for (var j = 1; j <= root.numItems; j++) { var x = root.item(j); if (x instanceof FolderItem && x.name === name) return x; }
      made++; return app.project.items.addFolder(name);
    };
    var groups = plan.groups || [];
    for (var g = 0; g < groups.length; g++) {
      var G = groups[g]; if (!G.ids || !G.ids.length) continue;
      var F = folderOf(G.folder);
      for (var k = 0; k < G.ids.length; k++) { var x2 = byId[String(G.ids[k])]; if (x2 && x2 !== F) { try { x2.parentFolder = F; moved++; } catch (e) {} } }
    }
    var U = plan.unused;
    if (U && U.ids && U.ids.length) {
      if (U.remove) { for (var r = 0; r < U.ids.length; r++) { var x3 = byId[String(U.ids[r])]; if (x3 && x3 instanceof FootageItem && x3.usedIn.length === 0) { try { x3.remove(); deleted++; } catch (e2) {} } } }
      else { var UF = folderOf(U.folder); for (var u = 0; u < U.ids.length; u++) { var x4 = byId[String(U.ids[u])]; if (x4) { try { x4.parentFolder = UF; moved++; } catch (e3) {} } } }
    }
    // folders left empty by the move go away (only empty ones)
    for (i = app.project.numItems; i >= 1; i--) { var f = app.project.item(i); try { if (f instanceof FolderItem && f.numItems === 0 && f.name !== 'Solids') f.remove(); } catch (e4) {} }
    return nt_ok({ moved: moved, folders: made, deleted: deleted });
  });
}

// ── HEAD TRACK, reframe: the clip scaled to cover the comp, moved so the head stays in the middle
// o: { index, a (source s), fps, scale %, pos: [[x, y] in comp pixels] per frame }
function nt_reframe(o) {
  return nt_run('Reframe on the head', function (comp) {
    var L = nt_L(comp, o.index); if (!L) return nt_err('FACE_SELECT');
    var lk = L.locked; L.locked = false;
    var st = L.stretch / 100, times = [], vals = [], i, src = L.source;
    for (i = 0; i < o.pos.length; i++) { times.push(L.startTime + (o.a + i / o.fps) * st); vals.push(L.threeDLayer ? [o.pos[i][0], o.pos[i][1], 0] : [o.pos[i][0], o.pos[i][1]]); }
    if (L.parent) L.parent = null;
    var tr = L.property('ADBE Transform Group');
    try { var ap = tr.property('ADBE Anchor Point'); while (ap.numKeys) ap.removeKey(1); ap.setValue(L.threeDLayer ? [src.width / 2, src.height / 2, 0] : [src.width / 2, src.height / 2]); } catch (e) {}
    try { var sc = tr.property('ADBE Scale'); while (sc.numKeys) sc.removeKey(1); sc.setValue(L.threeDLayer ? [o.scale, o.scale, o.scale] : [o.scale, o.scale]); } catch (e1) {}
    try { var rz = tr.property('ADBE Rotate Z'); if (!rz.numKeys) rz.setValue(0); } catch (e2) {}
    nt_setKeys(tr.property('ADBE Position'), times, vals);
    L.locked = lk;
    return nt_ok({ name: L.name, count: times.length });
  });
}

// ── CAPTIONS letter by letter: the caption is typed in (a Typewriter animator: opacity 0 on the letters not
// typed yet, its Start in characters keyframed at the speed of the voice). tw: [[comp seconds, characters shown]]
function nt_typeOn(L, tw) {
  try {
    var anims = L.property('ADBE Text Properties').property('ADBE Text Animators');
    var an = anims.addProperty('ADBE Text Animator'); an.name = 'uitoolkit typewriter';
    var props = an.property('ADBE Text Animator Properties'); props.addProperty('ADBE Text Opacity').setValue(0);
    var sel = an.property('ADBE Text Selectors').addProperty('ADBE Text Selector');
    var adv = sel.property('ADBE Text Range Advanced');
    try { adv.property('ADBE Text Range Units').setValue(2); } catch (e0) {} // index
    try { adv.property('ADBE Text Range Type2').setValue(1); } catch (e1) {} // characters
    var start = sel.property('ADBE Text Index Start'), end = sel.property('ADBE Text Index End');
    var total = 0; for (var k = 0; k < tw.length; k++) total = Math.max(total, tw[k][1]);
    end.setValue(Math.max(total, 1) + 200);
    var ts = [], vs = []; for (k = 0; k < tw.length; k++) { ts.push(tw[k][0]); vs.push(tw[k][1]); }
    start.setValuesAtTimes(ts, vs);
    for (k = 1; k <= start.numKeys; k++) { try { start.setInterpolationTypeAtKey(k, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD); } catch (e2) {} }
    return true;
  } catch (e) { return false; }
}

// ═════════════ ae_host35b.jsx

// ───────────────────────── 3.5 library: a thumbnail of what is saved (the frame at the playhead with only the
// selected layers showing), and After Effects presets (.ffx) applied from the panel
function nt_thumbSel(file) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var sel = comp.selectedLayers; if (!sel.length) return nt_err('NOTHING_SELECTED');
  var keep = {}, i, was = [], t = comp.time;
  for (i = 0; i < sel.length; i++) keep[sel[i].index] = true;
  // the frame of the selection: the playhead if it is on it, else the middle of the first selected layer
  var on = false; for (i = 0; i < sel.length; i++) if (t >= sel[i].inPoint && t < sel[i].outPoint) on = true;
  if (!on) t = (sel[0].inPoint + sel[0].outPoint) / 2;
  try {
    for (i = 1; i <= comp.numLayers; i++) { var L = comp.layer(i); was.push(L.enabled); if (!keep[i] && L.enabled && !L.adjustmentLayer) { try { L.enabled = false; } catch (e0) {} } }
    var f = new File(file);
    if (typeof comp.saveFrameToPng === 'function') comp.saveFrameToPng(t, f);
    else return nt_err('NO_THUMB');
  } catch (e) { return nt_err(String(e.message || e)); } finally {
    for (i = 1; i <= comp.numLayers; i++) { try { if (comp.layer(i).enabled !== was[i - 1]) comp.layer(i).enabled = was[i - 1]; } catch (e1) {} }
  }
  return nt_ok({ file: file });
}
function nt_applyFfx(path) {
  var f = new File(path); if (!f.exists) return nt_err('PRESET_GONE');
  return nt_run('Preset ' + decodeURI(f.name), function (comp) {
    var sel = comp.selectedLayers, n = 0, errs = [];
    if (!sel.length) return nt_err('NO_SELECTION');
    var list = []; for (var i = 0; i < sel.length; i++) list.push(sel[i]);
    for (i = 0; i < list.length; i++) { // one layer selected at a time (After Effects puts a preset on the selection)
      var L = list[i], lk = L.locked; L.locked = false;
      for (var j = 1; j <= comp.numLayers; j++) comp.layer(j).selected = false;
      L.selected = true;
      try { L.applyPreset(f); n++; } catch (e) { errs.push(String(e.message || e)); }
      L.locked = lk;
    }
    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    for (i = 0; i < list.length; i++) { try { list[i].selected = true; } catch (e2) {} }
    if (!n) return nt_err(errs[0] || 'PRESET_NO_MATCH');
    return nt_ok({ count: n });
  });
}

// ───────────────────────── 3.5 scene cuts: what to look at. A video layer (its visible part or the whole file), a
// precomp layer (rendered by After Effects, frame by frame), or nothing selected: the whole comp (markers)
function nt_scenesInfo(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  o = o || {};
  var sel = comp.selectedLayers, L = sel.length ? sel[0] : null, fps = comp.frameRate;
  var wa0 = comp.workAreaStart, wa1 = comp.workAreaStart + comp.workAreaDuration;
  if (!L) { // the whole comp
    var a0 = o.wa ? wa0 : 0, b0 = o.wa ? wa1 : comp.duration;
    return nt_ok({ comp: 1, self: 1, cid: comp.id, index: 0, name: comp.name, w: comp.width, h: comp.height, fps: fps, a: a0, b: b0, s: a0, speed: 1 });
  }
  if (L.timeRemapEnabled) return nt_err('MASK_REMAP');
  var st = L.stretch || 100; if (st < 0) return nt_err('MASK_REMAP');
  var src = L.source;
  if (src instanceof CompItem) {
    var s0 = L.inPoint, s1 = L.outPoint;
    if (o.whole) { s0 = L.startTime; s1 = L.startTime + src.duration * st / 100; }
    if (o.wa) { s0 = Math.max(s0, wa0); s1 = Math.min(s1, wa1); }
    var a = Math.max(0, (s0 - L.startTime) * 100 / st), b = Math.min(src.duration, (s1 - L.startTime) * 100 / st);
    if (b - a < 2 / src.frameRate) return nt_err('WA_OUTSIDE');
    return nt_ok({ comp: 1, cid: src.id, index: L.index, name: L.name, w: src.width, h: src.height, fps: src.frameRate, a: a, b: b, s: L.startTime + a * st / 100, speed: 100 / st });
  }
  if (!(src instanceof FootageItem) || !src.file || !src.hasVideo || (src.mainSource && src.mainSource.isStill)) return nt_err('MASK_SELECT');
  var P = nt_clipPart(o, comp, L); if (!P) return nt_err('WA_OUTSIDE');
  if (o.whole) { P.a = 0; P.b = src.duration; }
  P.s = L.startTime + P.a * st / 100; P.speed = 100 / st;
  return nt_ok(P);
}
// frames of a comp (a precomp layer's source, or the active comp with index 0) saved as PNG: f_00001.png…
// After Effects writes them a moment later; the panel waits for them
function nt_compGrab(o) {
  var comp = nt_comp(); if (!comp) return nt_err('NO_COMP');
  var CL = o.index ? nt_L(comp, o.index) : null; if (o.index && !CL) return nt_err('LAYER_GONE');
  var C = CL ? CL.source : comp;
  if (!(C instanceof CompItem)) return nt_err('MASK_SELECT');
  if (typeof C.saveFrameToPng !== 'function') return nt_err('COMP_OLD_AE');
  var ts = o.times || [], i;
  for (i = 0; i < ts.length; i++) {
    var n = String(i + 1); while (n.length < 5) n = '0' + n;
    try { C.saveFrameToPng(ts[i], new File(o.dir + '/f_' + n + '.png')); } catch (e) { return nt_err(String(e.message || e)); }
  }
  return nt_ok({ grab: true, n: ts.length });
}

// 3.5.1: the poll never throws
function nt_context(wantText) {
  try { return nt_context1(wantText); } catch (e) { return nt_ok({ comp: null, busy: 1 }); }
}

// ───────────────────────── COLLECT FILES: what the project holds (files on the disk), then relink / save it
function nt_collectInfo() {
  if (!app.project) return nt_err('NO_COMP');
  var out = [], i, it, ms, d, m, f;
  for (i = 1; i <= app.project.numItems; i++) {
    it = app.project.item(i);
    if (!(it instanceof FootageItem)) continue;
    ms = it.mainSource;
    if (!(ms instanceof FileSource) || !ms.file) continue;
    m = /\.([A-Za-z0-9]{1,6})$/.exec(ms.file.name);
    d = { id: String(it.id), name: it.name, path: ms.file.fsName, ext: m ? m[1].toLowerCase() : '', used: it.usedIn.length > 0, seq: false, missing: !!it.footageMissing };
    try { d.seq = (ms.isStill === false) && /^(png|jpe?g|tiff?|tga|exr|dpx|bmp|hdr|cin)$/.test(d.ext) && it.hasVideo; } catch (e0) {}
    out.push(d);
  }
  f = app.project.file;
  return nt_ok({ items: out, project: f ? decodeURI(f.name).replace(/\.aep$/i, '') : 'Untitled' });
}
// a = { items: [{ id, path, seq }] }: the items point at the copies
function nt_collectRelink(a) {
  return nt_run('Collect files: relink', function () {
    var items = (a && a.items) || [], done = 0, failed = [], i, it, f;
    for (i = 0; i < items.length; i++) {
      try {
        it = app.project.itemByID(Number(items[i].id)); f = new File(items[i].path);
        if (!it || !f.exists) { failed.push(items[i].path); continue; }
        if (items[i].seq) it.replaceWithSequence(f, false); else it.replace(f);
        done++;
      } catch (e) { failed.push(items[i].path); }
    }
    return nt_ok({ relinked: done, failed: failed });
  });
}
function nt_collectSave(a) {
  try { app.project.save(new File(a.path)); return nt_ok({}); } catch (e) { return nt_err(String(e.message || e)); }
}

// ───────────────────────── PRESETS (.ffx): put one on the selected layers, and make preview frames of one
function nt_ffxApply(a) {
  return nt_run('Preset', function (comp) {
    var layers = comp.selectedLayers, i, done = 0, failed = 0, f;
    if (!layers || layers.length === 0) return nt_err('NO_LAYER');
    f = new File(a.path);
    if (!f.exists) return nt_err('NOT_FOUND');
    for (i = 0; i < layers.length; i++) { try { layers[i].applyPreset(f); done++; } catch (e) { failed++; } }
    try { comp.openInViewer(); } catch (eV) {} // applyPreset can jump to another composition
    return nt_ok({ layers: done, failed: failed });
  });
}
// Which composition is on the screen, and where its time indicator is (the previews are made on that frame)
function nt_ffxSource() {
  try {
    var c = app.project.activeItem;
    if (!c || !(c instanceof CompItem)) return nt_err('NO_COMP');
    return nt_ok({ id: String(c.id), w: c.width, h: c.height, t: c.time });
  } catch (e) { return nt_err(String(e.message || e)); }
}
// a = { path, dir, w, h, dur, count, compId, t, frameFile }: a temporary composition gets the preset, in this order:
//  1) the composition that is on the screen, frozen on its current frame (time remapping), stretched to the length of the preview
//  2) the same frame saved as a PNG (a.frameFile) and imported for a moment
//  3) a text layer   4) a shape layer
// Its frames are saved as f0.png, f1.png… and the temporary composition (and the imported frame) are removed.
function nt_keySpan(group, keys) {
  for (var i = 1; i <= group.numProperties; i++) {
    var p = group.property(i);
    if (!p || p.matchName === 'ADBE Time Remapping') { continue; } // our own keys that freeze the frame
    try {
      if (p.propertyType === PropertyType.PROPERTY) {
        if (p.numKeys > 0) { keys.a = Math.min(keys.a, p.keyTime(1)); keys.b = Math.max(keys.b, p.keyTime(p.numKeys)); }
      } else { nt_keySpan(p, keys); }
    } catch (e) {}
  }
}
function nt_ffxPreview(a) {
  var comp = null, W = (a.w || 320) * 4, H = (a.h || 180) * 4, dur = a.dur || 3, n = a.count || 8, i, k, ok = false, layer = null, saved = 0, res, f, src = null, sc, tr, ft = null, ff, via = '', why = '', step = '', tt = a.t || 0;
  var was = null;
  try { was = app.project.activeItem; } catch (eW) {}
  try {
    if (!app.project) return nt_err('NO_PROJECT');
    app.beginUndoGroup('uitoolkit: preview');
    comp = app.project.items.addComp('uitoolkit_preview_tmp', W, H, 1, dur, 24);
    if (typeof comp.saveFrameToPng !== 'function') { res = nt_err('NO_SAVEFRAME'); }
    else {
      comp.bgColor = [0.04, 0.04, 0.06];
      comp.resolutionFactor = [4, 4]; // quarter resolution: effects have far fewer pixels to work on
      f = new File(a.path);
      if (!f.exists) { res = nt_err('NOT_FOUND'); }
      else {
        if (a.compId) { try { src = app.project.itemByID(Number(a.compId)); } catch (eS) { src = null; } }
        // 2) the frame as a PNG
        if (!ok && src && a.frameFile) {
          step = 'save the frame';
          try {
            ff = new File(a.frameFile);
            if (!ff.exists) { src.saveFrameToPng(tt, ff); for (k = 0; k < 80 && !(ff.exists && ff.length > 0); k++) { $.sleep(100); } }
            if (!ff.exists) { throw new Error('the frame file was not written'); }
            step = 'import the frame';
            // the file can exist while After Effects is still writing it: try again for a few seconds
            for (k = 0; k < 30 && !ft; k++) {
              try { ft = app.project.importFile(new ImportOptions(ff)); } catch (eI) { if (k === 29) { ff.remove(); throw eI; } $.sleep(200); }
            }
            step = 'add the frame as a layer'; layer = comp.layers.add(ft);
            sc = Math.max(W / ft.width, H / ft.height) * 100;
            layer.property('Transform').property('Scale').setValue([sc, sc]);
            layer.property('Transform').property('Position').setValue([W / 2, H / 2]);
            step = 'put the preset on the frame'; comp.time = 0; layer.applyPreset(f); ok = true; via = 'frame';
          } catch (e1f) { why += (why ? ' | ' : '') + step + ': ' + String(e1f.message || e1f).substr(0, 110); try { layer.remove(); } catch (e1g) {} layer = null; }
        }
        // 1) the composition that is on the screen
        if (!ok && src) {
          step = 'add the composition as a layer';
          try {
            layer = comp.layers.add(src);
            step = 'scale it'; sc = Math.max(W / src.width, H / src.height) * 100;
            layer.property('Transform').property('Scale').setValue([sc, sc]);
            layer.property('Transform').property('Position').setValue([W / 2, H / 2]);
            step = 'freeze the frame';
            try {
              // time remapping: the first two keys get the same time, so the picture stands still; the layer is as long as the preview
              layer.timeRemapEnabled = true;
              tr = layer.property('ADBE Time Remapping');
              for (k = 1; k <= tr.numKeys; k++) { tr.setValueAtKey(k, tt); }
              try { layer.outPoint = dur; } catch (eO) {}
            } catch (eF) {
              why = 'not frozen: ' + String(eF.message || eF).substr(0, 90);
              try { layer.timeRemapEnabled = false; } catch (eF2) {}
              layer.startTime = -tt;
            }
            step = 'put the preset on it'; comp.time = 0; layer.applyPreset(f); ok = true; via = 'live';
          } catch (e0) { why = step + ': ' + String(e0.message || e0).substr(0, 140) + (e0.line ? ' @' + e0.line : ''); try { layer.remove(); } catch (e0b) {} layer = null; }
        }
        // 3) a text layer (text animators)
        if (!ok) {
          try {
            layer = comp.layers.addText('Aa');
            var tp = layer.property('Source Text'), td = tp.value;
            td.fontSize = 110; td.fillColor = [1, 1, 1]; td.applyFill = true; td.justification = ParagraphJustification.CENTER_JUSTIFY; tp.setValue(td);
            layer.property('Transform').property('Position').setValue([W / 2, H / 2 + 36]);
            comp.time = 0; layer.applyPreset(f); ok = true; via = 'text';
          } catch (e2) { try { layer.remove(); } catch (e2b) {} layer = null; }
        }
        // 4) a shape layer
        if (!ok) {
          try {
            layer = comp.layers.addShape();
            var grp = layer.property('Contents').addProperty('ADBE Vector Group');
            grp.property('Contents').addProperty('ADBE Vector Shape - Rect').property('Size').setValue([140, 140]);
            grp.property('Contents').addProperty('ADBE Vector Graphic - Fill').property('Color').setValue([1, 1, 1]);
            layer.property('Transform').property('Position').setValue([W / 2, H / 2]);
            comp.time = 0; layer.applyPreset(f); ok = true; via = 'shape';
          } catch (e3) { try { layer.remove(); } catch (e3b) {} }
        }
        if (!ok) { res = nt_err('PRESET_FAILED'); }
        else {
          // keyframes decide the preview: none = one picture, otherwise the stretch from the first key to the last
          var keys = { a: 1e9, b: -1e9 }, span = 0, t0 = 0;
          nt_keySpan(layer, keys);
          if (keys.b > keys.a) {
            t0 = Math.max(0, keys.a); span = Math.min(keys.b, t0 + 8) - t0;
          }
          if (span > 0) {
            n = Math.max(5, Math.min(10, Math.round(span * 8)));
            if (t0 + span + 0.1 > comp.duration) { comp.duration = t0 + span + 0.1; try { layer.outPoint = comp.duration; } catch (eD) {} }
          } else { n = 1; }
          for (i = 0; i < n; i++) {
            var out = new File(a.dir + '/f' + i + '.png'); comp.saveFrameToPng(n > 1 ? t0 + (span * i) / (n - 1) : 0, out);
            // the PNG is written in the background: wait for it before the composition is removed
            for (k = 0; k < 600 && !(out.exists && out.length > 0); k++) { $.sleep(15); }
            if (!(out.exists && out.length > 0)) { break; }
            saved++;
          }
          res = nt_ok({ frames: saved, via: via, why: why, step: n > 1 ? Math.round((span * 1000) / (n - 1)) : 0 });
        }
      }
    }
  } catch (e) { res = nt_err(String(e.message || e)); }
  try { if (comp) comp.remove(); } catch (e4) {}
  try { if (ft) ft.remove(); } catch (e5) {}
  try { app.endUndoGroup(); } catch (e6) {}
  // back to the composition you were in
  try {
    if (!(was instanceof CompItem) && a.compId) { was = app.project.itemByID(Number(a.compId)); }
    if (was instanceof CompItem) { was.openInViewer(); }
  } catch (eB) {}
  return res;
}
// the panel asks this at start: After Effects keeps the first copy of this file until it is restarted
function nt_hostVersion() { return nt_ok({ v: 21 }); }
