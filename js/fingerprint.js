// Fingerabdruck einer Szene (ORB) und geometrischer Vergleich (Ratio-Test + RANSAC-Homographie).
// Jede cv.Mat / jeder Vector wird nach Gebrauch mit .delete() freigegeben.

import { CONFIG } from './config.js';

let cv = null;
let orbEncode = null, orbDecode = null, matcher = null;

export function initFingerprint(cvModule) {
  cv = cvModule;
  orbEncode = makeORB(CONFIG.ORB_FEATURES_ENCODE);
  orbDecode = makeORB(CONFIG.ORB_FEATURES_DECODE);
  matcher = new cv.BFMatcher(cv.NORM_HAMMING, false);
}

function makeORB(n) {
  try {
    // nfeatures, scaleFactor, nlevels, edgeThreshold, firstLevel, WTA_K, scoreType(HARRIS=0), patchSize, fastThreshold
    return new cv.ORB(n, CONFIG.ORB_SCALE_FACTOR, CONFIG.ORB_LEVELS, 31, 0, 2, 0, 31, CONFIG.ORB_FAST_THRESHOLD);
  } catch (e) {
    console.warn('ORB mit vollen Parametern nicht verfügbar, nutze Defaults', e);
    return new cv.ORB(n);
  }
}

// Kern: ImageData → Graustufen → ORB. Gibt die Deskriptor-Mat (vom Aufrufer zu löschen) und Punkte zurück.
function detect(imageData, orb) {
  const src = cv.matFromImageData(imageData);
  const gray = new cv.Mat();
  const kp = new cv.KeyPointVector();
  const des = new cv.Mat();
  const noMask = new cv.Mat();
  try {
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    orb.detectAndCompute(gray, noMask, kp, des);
    const n = kp.size();
    const pts = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const p = kp.get(i).pt;
      pts[i * 2] = p.x;
      pts[i * 2 + 1] = p.y;
    }
    return { des, pts, count: n };
  } catch (e) {
    des.delete();
    throw e;
  } finally {
    src.delete(); gray.delete(); kp.delete(); noMask.delete();
  }
}

// ── Verstecken ────────────────────────────────────────────────
// Liefert reine JS-Daten (keine Mats), bereit für IndexedDB.
export function computeFingerprint(imageData) {
  const { des, pts, count } = detect(imageData, orbEncode);
  try {
    return {
      width: imageData.width,
      height: imageData.height,
      descriptors: new Uint8Array(des.data), // Kopie aus dem WASM-Heap
      descRows: des.rows,
      descCols: des.cols,
      keypoints: pts,
      count,
    };
  } finally {
    des.delete();
  }
}

// ── Finden ────────────────────────────────────────────────────
// Gespeicherte Einträge einmalig in Mats umwandeln (beim Betreten des Finden-Modus).
export function prepareEntry(entry) {
  const mat = new cv.Mat(entry.descRows, entry.descCols, cv.CV_8U);
  mat.data.set(entry.descriptors);
  return { entry, mat, pts: entry.keypoints };
}
export function releaseEntries(prepared) {
  prepared.forEach((p) => p.mat.delete());
}

// Features des Live-Frames. Rückgabe muss mit releaseFrame() freigegeben werden.
export function detectFrame(imageData) {
  return detect(imageData, orbDecode);
}
export function releaseFrame(frame) {
  frame?.des?.delete();
}

// Vergleicht einen Frame mit einem Eintrag.
// Rückgabe: { good, inliers, inlierPts (Frame-Koordinaten), plausible }
export function matchFrame(frame, prepared) {
  const result = { good: 0, inliers: 0, inlierPts: null, plausible: false };
  if (frame.count < 2 || prepared.mat.rows < 2) return result;

  const knn = new cv.DMatchVectorVector();
  let src = null, dst = null, H = null, mask = null;
  try {
    // query = Frame, train = gespeicherter Eintrag
    matcher.knnMatch(frame.des, prepared.mat, knn, 2);
    const srcArr = [], dstArr = [];
    const n = knn.size();
    for (let i = 0; i < n; i++) {
      const pair = knn.get(i);
      if (pair.size() < 2) continue;
      const a = pair.get(0), b = pair.get(1);
      if (a.distance < CONFIG.LOWE_RATIO * b.distance) {
        srcArr.push(prepared.pts[a.trainIdx * 2], prepared.pts[a.trainIdx * 2 + 1]);
        dstArr.push(frame.pts[a.queryIdx * 2], frame.pts[a.queryIdx * 2 + 1]);
      }
    }
    result.good = srcArr.length / 2;
    if (result.good < CONFIG.MIN_GOOD_MATCHES) return result;

    src = cv.matFromArray(result.good, 1, cv.CV_32FC2, srcArr);
    dst = cv.matFromArray(result.good, 1, cv.CV_32FC2, dstArr);
    mask = new cv.Mat();
    H = cv.findHomography(src, dst, cv.RANSAC, CONFIG.RANSAC_REPROJ_THRESHOLD, mask);
    if (!H || H.empty()) return result;

    result.plausible = isPlausible(H.data64F);
    if (!result.plausible) return result;

    const m = mask.data;
    const inl = [];
    for (let i = 0; i < m.length; i++) if (m[i]) inl.push(dstArr[i * 2], dstArr[i * 2 + 1]);
    result.inliers = inl.length / 2;
    result.inlierPts = inl;
    return result;
  } finally {
    knn.delete();
    src?.delete(); dst?.delete(); H?.delete(); mask?.delete();
  }
}

// Verwirft Homographien, die keine realistische Kamerabewegung sein können
// (Spiegelung, extreme Skalierung, starke Perspektivverzerrung).
function isPlausible(h) {
  const h33 = h[8];
  if (Math.abs(h33) < 1e-9) return false;
  const a = h[0] / h33, b = h[1] / h33, c = h[3] / h33, d = h[4] / h33;
  const det = a * d - b * c;
  if (det <= 0) return false; // Spiegelung
  const scale = Math.sqrt(det);
  if (scale < CONFIG.H_MIN_SCALE || scale > CONFIG.H_MAX_SCALE) return false;
  if (Math.abs(h[6] / h33) > CONFIG.H_MAX_PERSPECTIVE || Math.abs(h[7] / h33) > CONFIG.H_MAX_PERSPECTIVE) return false;
  return true;
}
