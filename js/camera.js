// Rückkamera starten/stoppen und einzelne Frames verkleinert abgreifen.

import { CONFIG } from './config.js';

let stream = null;

export async function startCamera(videoEl) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(window.isSecureContext
      ? 'Dieser Browser unterstützt keinen Kamerazugriff.'
      : 'Kamera braucht HTTPS. Seite bitte über https:// öffnen.');
  }
  stopCamera(videoEl);
  stream = await navigator.mediaDevices.getUserMedia(CONFIG.CAMERA_CONSTRAINTS);
  videoEl.setAttribute('playsinline', '');
  videoEl.muted = true;
  videoEl.srcObject = stream;
  await videoEl.play();
  // warten, bis echte Maße bekannt sind
  if (!videoEl.videoWidth) {
    await new Promise((r) => videoEl.addEventListener('loadedmetadata', r, { once: true }));
  }
  return { width: videoEl.videoWidth, height: videoEl.videoHeight };
}

export function stopCamera(videoEl) {
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  if (videoEl) videoEl.srcObject = null;
}

// Ein einziges Arbeits-Canvas, das nie im DOM hängt.
const work = document.createElement('canvas');
const workCtx = work.getContext('2d', { willReadFrequently: true });

// Liefert ImageData des aktuellen Frames, auf PROCESS_LONG_SIDE verkleinert.
// Danach wird das Canvas sofort geleert – es bleibt kein Bild zurück.
export function grabFrame(videoEl) {
  const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
  if (!vw || !vh) return null;
  const scale = CONFIG.PROCESS_LONG_SIDE / Math.max(vw, vh);
  const w = Math.round(vw * scale), h = Math.round(vh * scale);
  if (work.width !== w || work.height !== h) { work.width = w; work.height = h; }
  workCtx.drawImage(videoEl, 0, 0, w, h);
  const img = workCtx.getImageData(0, 0, w, h);
  workCtx.clearRect(0, 0, w, h);
  return img;
}
