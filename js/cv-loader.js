// Lädt OpenCV.js (ca. 10 MB) mit Fortschrittsanzeige.
// Strategie: per fetch() streamen (→ Fortschritt), dann als Blob-Script einbinden.
// Fällt fetch aus, wird die nächste URL als normales <script> versucht.

import { CONFIG } from './config.js';

let readyPromise = null;

export function loadOpenCV(onProgress = () => {}) {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    let lastErr;
    for (let i = 0; i < CONFIG.OPENCV_URLS.length; i++) {
      const url = CONFIG.OPENCV_URLS[i];
      try {
        if (i === 0) await loadViaFetch(url, onProgress);
        else {
          onProgress({ indeterminate: true, text: 'Lade OpenCV (Ersatzquelle) …' });
          await loadViaScript(url);
        }
        onProgress({ indeterminate: true, text: 'Initialisiere OpenCV …' });
        await waitForRuntime();
        // Wichtig: in ein Objekt verpacken. Das Modul selbst ist „thenable“ –
        // direkt aus einem Promise zurückgegeben, löst es sich endlos selbst auf und friert die Seite ein.
        return { cv: window.cv };
      } catch (err) {
        console.warn('OpenCV-Quelle fehlgeschlagen:', url, err);
        lastErr = err;
      }
    }
    throw lastErr || new Error('OpenCV konnte nicht geladen werden');
  })();
  return readyPromise;
}

async function loadViaFetch(url, onProgress) {
  const res = await fetch(url, { mode: 'cors', cache: 'force-cache' });
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress({
      loaded,
      total,
      fraction: total ? loaded / total : null,
      text: `Lade OpenCV … ${(loaded / 1e6).toFixed(1)}${total ? ' / ' + (total / 1e6).toFixed(1) : ''} MB`,
    });
  }
  const blobUrl = URL.createObjectURL(new Blob(chunks, { type: 'text/javascript' }));
  try {
    await loadViaScript(blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

function loadViaScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Script-Fehler: ' + src));
    document.head.appendChild(s);
  });
}

// Das Emscripten-Modul ist erst nach der WASM-Initialisierung benutzbar.
// Achtung: cv.then() NICHT awaiten – das Modul ist „thenable“ und kann sich endlos selbst auflösen.
function waitForRuntime(timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const isReady = () => window.cv && typeof window.cv.Mat === 'function' && typeof window.cv.ORB === 'function';
    if (isReady()) return resolve();
    if (window.cv) {
      const prev = window.cv.onRuntimeInitialized;
      window.cv.onRuntimeInitialized = () => { prev && prev(); };
    }
    const t = setInterval(() => {
      if (isReady()) { clearInterval(t); resolve(); }
      else if (performance.now() - start > timeoutMs) { clearInterval(t); reject(new Error('OpenCV-Init Timeout')); }
    }, 50);
  });
}
