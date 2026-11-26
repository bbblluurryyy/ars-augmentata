// Testlog: zeichnet während des Findens jeden ausgewerteten Frame auf.
// Wird regelmäßig in IndexedDB gesichert, damit ein Safari-Reload draußen nichts verliert.

import { CONFIG } from './config.js';
import { logs } from './store.js';

let current = null;
let persistTimer = null;

export function startSession(meta) {
  current = {
    id: 'session-' + new Date().toISOString(),
    startedAt: new Date().toISOString(),
    startedAtMs: Date.now(),
    meta,
    frames: [],   // { t, best, bestLabel, score, good, kp, ms, threshold, found, scores }
    markers: [],  // { t, note }
  };
  persistTimer = setInterval(persist, CONFIG.LOG_PERSIST_INTERVAL_MS);
  return current;
}

export function logFrame(rec) {
  if (!current) return;
  current.frames.push({ t: Date.now() - current.startedAtMs, ...rec });
}

export function addMarker(note) {
  if (!current) return 0;
  current.markers.push({ t: Date.now() - current.startedAtMs, note });
  return current.markers.length;
}

export async function endSession() {
  clearInterval(persistTimer);
  persistTimer = null;
  if (current) {
    current.endedAt = new Date().toISOString();
    await persist();
  }
  current = null;
}

async function persist() {
  if (current && current.frames.length) {
    try { await logs.put(current); } catch (e) { console.warn('Log speichern fehlgeschlagen', e); }
  }
}

export async function stats() {
  const all = await logs.all();
  return { sessions: all.length, frames: all.reduce((n, s) => n + s.frames.length, 0) };
}

export async function exportLogs() {
  await persist();
  const sessions = await logs.all();
  const payload = {
    app: 'Ars Augmentata – Szenen-Prototyp',
    exportedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    config: CONFIG,
    sessions,
  };
  const json = JSON.stringify(payload);
  const name = `testlog-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const file = new File([json], name, { type: 'application/json' });

  // iOS: Teilen-Dialog ist am bequemsten (AirDrop, Dateien, Mail) – sonst klassischer Download.
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const clearLogs = () => logs.clear();
