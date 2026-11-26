import { CONFIG } from './config.js';
import { loadOpenCV } from './cv-loader.js';
import { startCamera, stopCamera, grabFrame } from './camera.js';
import { initFingerprint, computeFingerprint, prepareEntry, releaseEntries, detectFrame, releaseFrame, matchFrame } from './fingerprint.js';
import { entries } from './store.js';
import * as testlog from './log.js';

const $ = (id) => document.getElementById(id);
let cvReady = false;
let currentScreen = 'start';

// ═════════════════════════════════════════════════════════════
//  Start: OpenCV laden
// ═════════════════════════════════════════════════════════════
const cvPromise = loadOpenCV(({ fraction, indeterminate, text }) => {
  $('loader-text').textContent = text;
  const prog = $('loader-bar').parentElement;
  prog.classList.toggle('indeterminate', !!indeterminate || fraction == null);
  if (fraction != null) $('loader-bar').style.width = (fraction * 100).toFixed(1) + '%';
}).then(({ cv }) => {
  initFingerprint(cv);
  cvReady = true;
  $('btn-shutter').disabled = false;
  $('loader').classList.add('done');
}).catch((err) => {
  console.error(err);
  $('loader-text').textContent = 'OpenCV konnte nicht geladen werden. Internetverbindung prüfen und neu laden.';
  $('loader-bar').parentElement.classList.remove('indeterminate');
});

// ═════════════════════════════════════════════════════════════
//  Navigation
// ═════════════════════════════════════════════════════════════
function show(name) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
  currentScreen = name;
}

async function goStart() {
  await leaveHide();
  await leaveFind();
  show('start');
  renderStart();
}

document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', goStart));
$('btn-hide').addEventListener('click', enterHide);
$('btn-find').addEventListener('click', enterFind);

function toast(text, ms = 2200) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

// Bildschirm draußen wach halten (Safari ≥ 16.4)
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* nicht kritisch */ }
}

// Bühne an das Seitenverhältnis der Kamera anpassen, damit nichts beschnitten wird
// (was man sieht = was analysiert wird).
function fitStage(stageEl, { width, height }) {
  stageEl.style.setProperty('--ar', `${width} / ${height}`);
}

function sizeOverlay(canvas) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

// ═════════════════════════════════════════════════════════════
//  Startscreen: Liste der Einträge + Log-Status
// ═════════════════════════════════════════════════════════════
async function renderStart() {
  const list = $('entry-list');
  const all = await entries.all();
  list.innerHTML = '';
  if (!all.length) {
    list.innerHTML = '<li class="empty">Noch nichts versteckt.</li>';
  }
  all.sort((a, b) => b.createdAt - a.createdAt).forEach((e) => {
    const li = document.createElement('li');
    const meta = document.createElement('div');
    meta.className = 'meta';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = e.label;
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = `${new Date(e.createdAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} · ${e.descRows} Merkmale`;
    meta.append(name, sub);
    const del = document.createElement('button');
    del.className = 'del-btn';
    del.textContent = 'Löschen';
    del.addEventListener('click', async () => {
      if (!confirm(`„${e.label}“ endgültig löschen?`)) return;
      await entries.remove(e.id);
      renderStart();
    });
    li.append(meta, del);
    list.appendChild(li);
  });
  const s = await testlog.stats();
  $('log-stats').textContent = s.sessions ? `${s.sessions} Sitzung(en), ${s.frames} Frames` : 'Noch keine Aufzeichnung';
}

$('btn-export-start').addEventListener('click', () => testlog.exportLogs().catch((e) => toast('Export fehlgeschlagen: ' + e.message)));
$('btn-clear-logs').addEventListener('click', async () => {
  if (!confirm('Alle Testlogs löschen?')) return;
  await testlog.clearLogs();
  renderStart();
});

// ═════════════════════════════════════════════════════════════
//  VERSTECKEN
// ═════════════════════════════════════════════════════════════
let pendingFingerprint = null;

async function enterHide() {
  show('hide');
  pendingFingerprint = null;
  $('hide-form').classList.add('hidden');
  $('hide-form').reset();
  $('hide-controls').classList.remove('hidden');
  $('hide-hint').textContent = cvReady ? 'Richte die Kamera auf eine strukturreiche Szene.' : 'OpenCV lädt noch …';
  clearCanvas($('hide-overlay'));
  try {
    const dims = await startCamera($('hide-video'));
    fitStage($('hide-stage'), dims);
    keepAwake(true);
  } catch (e) {
    $('hide-hint').textContent = 'Kamera nicht verfügbar: ' + e.message;
  }
}

async function leaveHide() {
  if (currentScreen !== 'hide') return;
  stopCamera($('hide-video'));
  pendingFingerprint = null;
  clearCanvas($('hide-overlay'));
  keepAwake(false);
}

$('btn-shutter').addEventListener('click', () => {
  if (!cvReady) return;
  const video = $('hide-video');
  let img = grabFrame(video);
  if (!img) return;
  let fp;
  try {
    fp = computeFingerprint(img);
  } finally {
    // Bilddaten sofort überschreiben und verwerfen – das Foto existiert danach nicht mehr.
    img.data.fill(0);
    img = null;
  }
  stopCamera(video);
  pendingFingerprint = fp;
  drawFingerprint($('hide-overlay'), fp);

  $('hide-controls').classList.add('hidden');
  $('hide-hint').textContent = 'Das Foto wurde verworfen. Das ist der Fingerabdruck der Szene.';
  $('fp-count').textContent = `${fp.count} Merkmalspunkte`;
  const warn = $('fp-warning');
  warn.classList.remove('hidden', 'bad');
  if (fp.count < CONFIG.KEYPOINTS_MIN) {
    warn.textContent = 'Sehr wenig Struktur. Diese Szene wird kaum wiederzuerkennen sein. Besser neu aufnehmen.';
    warn.classList.add('bad');
  } else if (fp.count < CONFIG.KEYPOINTS_WARN) {
    warn.textContent = 'Eher wenig Struktur. Kanten, Schrift oder Muster helfen bei der Wiedererkennung.';
  } else {
    warn.classList.add('hidden');
  }
  $('hide-form').classList.remove('hidden');
});

// Abstrakte Darstellung: nur Punkte auf Schwarz, kein Bild.
function drawFingerprint(canvas, fp) {
  // Video ist gestoppt → Bühne schwarz, Punkte im Seitenverhältnis des Fingerabdrucks
  const { ctx, w, h } = sizeOverlay(canvas);
  ctx.fillStyle = '#0b0c0e';
  ctx.fillRect(0, 0, w, h);
  const sx = w / fp.width, sy = h / fp.height;
  ctx.fillStyle = 'rgba(233,184,114,.85)';
  for (let i = 0; i < fp.count; i++) {
    ctx.beginPath();
    ctx.arc(fp.keypoints[i * 2] * sx, fp.keypoints[i * 2 + 1] * sy, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function clearCanvas(c) {
  const ctx = c.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, c.width, c.height);
}

$('btn-retake').addEventListener('click', enterHide);

$('hide-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!pendingFingerprint) return;
  const fp = pendingFingerprint;
  await entries.add({
    label: $('in-label').value.trim() || 'Ohne Namen',
    message: $('in-message').value.trim(),
    createdAt: Date.now(),
    width: fp.width,
    height: fp.height,
    descriptors: fp.descriptors,
    descRows: fp.descRows,
    descCols: fp.descCols,
    keypoints: fp.keypoints,
  });
  pendingFingerprint = null;
  toast('Versteckt.');
  goStart();
});

// ═════════════════════════════════════════════════════════════
//  FINDEN
// ═════════════════════════════════════════════════════════════
const THR_KEY = 'aa-threshold';
const readThreshold = () => {
  try { const v = Number(localStorage.getItem(THR_KEY)); return v > 0 ? v : CONFIG.MATCH_THRESHOLD; }
  catch { return CONFIG.MATCH_THRESHOLD; }
};

const find = {
  running: false,
  timer: null,
  prepared: [],
  threshold: readThreshold(),
  streak: 0,
  streakId: null,
  revealedId: null,   // gerade angezeigte Botschaft
  suppressId: null,   // nach dem Schließen erst wieder auslösen, wenn Score unter die Schwelle fiel
  warmth: 0,
  fps: 0,
  lastTick: 0,
  overlay: null,
};

$('d-thr').value = find.threshold;
$('d-thr-val').textContent = find.threshold;
$('d-thr').addEventListener('input', (e) => {
  find.threshold = Number(e.target.value);
  $('d-thr-val').textContent = find.threshold;
  try { localStorage.setItem(THR_KEY, String(find.threshold)); } catch { /* egal */ }
});

$('btn-debug').addEventListener('click', () => {
  const hidden = $('debug').classList.toggle('hidden');
  $('btn-debug').classList.toggle('on', !hidden);
  if (hidden) clearCanvas($('find-overlay'));
});
$('d-kp-toggle').addEventListener('change', () => clearCanvas($('find-overlay')));
$('btn-marker').addEventListener('click', () => {
  const n = testlog.addMarker('Marke');
  toast(`Marke ${n} gesetzt`, 1200);
});
$('btn-export-find').addEventListener('click', () => testlog.exportLogs().catch((e) => toast('Export fehlgeschlagen: ' + e.message)));

$('reveal').addEventListener('click', () => {
  $('reveal').classList.add('hidden');
  find.suppressId = find.revealedId;
  find.revealedId = null;
  find.streak = 0;
});

async function enterFind() {
  show('find');
  $('reveal').classList.add('hidden');
  $('find-hint').textContent = cvReady ? 'Suche nach einer versteckten Szene …' : 'OpenCV lädt noch …';
  setWarmth(0, true);

  await cvPromise;
  if (!cvReady || currentScreen !== 'find') return;

  const all = await entries.all();
  if (!all.length) {
    $('find-hint').textContent = 'Noch nichts versteckt. Erst im Modus „Verstecken“ eine Szene anlegen.';
    return;
  }
  find.prepared = all.map(prepareEntry);

  let dims;
  try {
    dims = await startCamera($('find-video'));
    fitStage($('find-stage'), dims);
  } catch (e) {
    $('find-hint').textContent = 'Kamera nicht verfügbar: ' + e.message;
    return;
  }
  if (currentScreen !== 'find') return;
  keepAwake(true);

  testlog.startSession({
    threshold: find.threshold,
    stableFrames: CONFIG.STABLE_FRAMES,
    video: dims,
    entries: all.map((e) => ({ id: e.id, label: e.label, features: e.descRows })),
  });

  Object.assign(find, { running: true, streak: 0, streakId: null, revealedId: null, suppressId: null, warmth: 0, fps: 0, lastTick: 0 });
  find.overlay = sizeOverlay($('find-overlay'));
  tick();
}

async function leaveFind() {
  if (currentScreen !== 'find') return;
  find.running = false;
  clearTimeout(find.timer);
  stopCamera($('find-video'));
  releaseEntries(find.prepared);
  find.prepared = [];
  clearCanvas($('find-overlay'));
  keepAwake(false);
  await testlog.endSession();
}

function tick() {
  if (!find.running) return;
  const t0 = performance.now();
  if (find.lastTick) {
    const inst = 1000 / (t0 - find.lastTick);
    find.fps = find.fps ? find.fps * 0.8 + inst * 0.2 : inst;
  }
  find.lastTick = t0;

  try {
    evaluateFrame(t0);
  } catch (e) {
    console.error('Auswertung fehlgeschlagen', e);
  }

  const elapsed = performance.now() - t0;
  find.timer = setTimeout(tick, Math.max(0, CONFIG.FRAME_INTERVAL_MS - elapsed));
}

function evaluateFrame(t0) {
  const video = $('find-video');
  let img = grabFrame(video);
  if (!img) return;
  const frame = detectFrame(img);
  img.data.fill(0);
  img = null;

  const framePts = frame.pts, frameCount = frame.count; // reine JS-Daten, bleiben nach release gültig
  let best = null;
  const scores = [];
  try {
    for (const p of find.prepared) {
      const r = matchFrame(frame, p);
      scores.push({ id: p.entry.id, good: r.good, inliers: r.inliers });
      if (!best || r.inliers > best.r.inliers || (r.inliers === best.r.inliers && r.good > best.r.good)) {
        best = { p, r };
      }
    }
  } finally {
    releaseFrame(frame);
  }

  const score = best ? best.r.inliers : 0;
  const bestId = best ? best.p.entry.id : null;
  const above = score >= find.threshold;

  // Unterdrückung aufheben, sobald der zuvor gezeigte Eintrag die Schwelle wieder unterschreitet
  if (find.suppressId != null) {
    const s = scores.find((x) => x.id === find.suppressId);
    if (!s || s.inliers < find.threshold) find.suppressId = null;
  }

  // Stabilität: mehrere Auswertungen in Folge über der Schwelle, mit demselben Eintrag
  if (above && bestId === find.streakId) find.streak++;
  else if (above) { find.streak = 1; find.streakId = bestId; }
  else { find.streak = 0; find.streakId = null; }

  let found = false;
  if (find.streak >= CONFIG.STABLE_FRAMES && find.revealedId == null && bestId !== find.suppressId) {
    reveal(best.p.entry);
    found = true;
  }

  // Wärme: 0 am Rauschboden, 1 an der Schwelle
  const raw = Math.max(0, Math.min(1, (score - CONFIG.NOISE_FLOOR) / Math.max(1, find.threshold - CONFIG.NOISE_FLOOR)));
  setWarmth(raw);

  const ms = performance.now() - t0;
  testlog.logFrame({
    best: bestId,
    bestLabel: best?.p.entry.label ?? null,
    score,
    good: best ? best.r.good : 0,
    kp: frameCount,
    ms: Math.round(ms),
    threshold: find.threshold,
    streak: find.streak,
    found,
    scores,
  });

  updateDebug({ score, best, frameCount, ms, scores, framePts });
}

function setWarmth(target, instant = false) {
  find.warmth = instant ? target : find.warmth + (target - find.warmth) * CONFIG.WARMTH_SMOOTHING;
  const w = find.warmth;
  const el = $('warmth');
  el.style.setProperty('--w', w.toFixed(3));
  el.style.setProperty('--hue', String(Math.round(205 - 170 * w)));    // blau → bernstein
  el.style.setProperty('--pulse', (2.4 - 1.8 * w).toFixed(2) + 's');  // pulsiert schneller, je wärmer
  $('temp-fill').style.width = (w * 100).toFixed(1) + '%';
  if (find.running && find.revealedId == null) {
    $('find-hint').textContent = w > 0.85 ? 'Ganz nah. Ruhig halten …' : w > 0.45 ? 'Wärmer …' : w > 0.12 ? 'Da ist etwas …' : 'Suche nach einer versteckten Szene …';
  }
}

function reveal(entry) {
  find.revealedId = entry.id;
  $('reveal-label').textContent = entry.label;
  $('reveal-msg').textContent = entry.message;
  $('reveal').classList.remove('hidden');
  if (navigator.vibrate) navigator.vibrate([60, 40, 60]); // auf iOS Safari nicht unterstützt
}

function updateDebug({ score, best, frameCount, ms, scores, framePts }) {
  if ($('debug').classList.contains('hidden')) return;
  $('d-score').textContent = score;
  $('d-good').textContent = best ? best.r.good : 0;
  $('d-inliers').textContent = best ? best.r.inliers : 0;
  $('d-streak').textContent = `${find.streak}/${CONFIG.STABLE_FRAMES}`;
  $('d-kp').textContent = frameCount;
  $('d-fps').textContent = find.fps.toFixed(1);
  $('d-ms').textContent = Math.round(ms);
  $('d-best').textContent = best && best.r.good ? best.p.entry.label : '–';

  const labels = new Map(find.prepared.map((p) => [p.entry.id, p.entry.label]));
  $('d-per-entry').innerHTML = scores
    .slice().sort((a, b) => b.inliers - a.inliers)
    .map((s) => `<li><span>${escapeHtml(labels.get(s.id))}</span><span>${s.good} → ${s.inliers}</span></li>`)
    .join('');

  // Keypoints über dem Kamerabild
  const { ctx, w, h } = find.overlay;
  ctx.clearRect(0, 0, w, h);
  if (!$('d-kp-toggle').checked) return;
  const video = $('find-video');
  const scale = CONFIG.PROCESS_LONG_SIDE / Math.max(video.videoWidth, video.videoHeight);
  const sx = w / (video.videoWidth * scale), sy = h / (video.videoHeight * scale);
  ctx.fillStyle = 'rgba(255,255,255,.45)';
  for (let i = 0; i < frameCount; i++) ctx.fillRect(framePts[i * 2] * sx - 1, framePts[i * 2 + 1] * sy - 1, 2, 2);
  if (best?.r.inlierPts) {
    ctx.fillStyle = 'rgba(233,184,114,.95)';
    const ip = best.r.inlierPts;
    for (let i = 0; i < ip.length; i += 2) {
      ctx.beginPath();
      ctx.arc(ip[i] * sx, ip[i + 1] * sy, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

window.addEventListener('resize', () => {
  if (currentScreen === 'find' && find.running) find.overlay = sizeOverlay($('find-overlay'));
});

// iOS stoppt die Kamera im Hintergrund → beim Zurückkehren neu starten
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (currentScreen === 'find' && find.running) {
    try { await startCamera($('find-video')); } catch { /* Hinweis bleibt */ }
    find.overlay = sizeOverlay($('find-overlay'));
  } else if (currentScreen === 'hide' && !pendingFingerprint) {
    try { await startCamera($('hide-video')); } catch { /* Hinweis bleibt */ }
  }
  wakeLock = null;
  if (currentScreen !== 'start') keepAwake(true);
});

renderStart();
