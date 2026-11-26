// ─────────────────────────────────────────────────────────────
//  Alle Stellschrauben an einem Ort.
//  Hier anpassen, wenn draußen getestet wird.
// ─────────────────────────────────────────────────────────────

export const CONFIG = {
  // OpenCV.js – erste Quelle wird mit Fortschrittsanzeige geladen,
  // die zweite ist ein Fallback, falls das CDN nicht erreichbar ist.
  OPENCV_URLS: [
    'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js',
    'https://docs.opencv.org/4.10.0/opencv.js',
  ],

  // ── Fingerabdruck ──────────────────────────────────────────
  PROCESS_LONG_SIDE: 480,      // Bild wird vor der Analyse auf diese lange Seite verkleinert (px)
  ORB_FEATURES_ENCODE: 1000,   // max. Merkmalspunkte beim Verstecken
  ORB_FEATURES_DECODE: 700,    // max. Merkmalspunkte pro Live-Frame beim Finden (weniger = schneller)
  ORB_SCALE_FACTOR: 1.2,
  ORB_LEVELS: 8,
  ORB_FAST_THRESHOLD: 15,      // niedriger = mehr Punkte in kontrastarmen Szenen (Default in OpenCV: 20)

  // Warnungen beim Verstecken
  KEYPOINTS_WARN: 250,         // darunter: gelbe Warnung („wenig Struktur“)
  KEYPOINTS_MIN: 60,           // darunter: rote Warnung („Szene kaum wiedererkennbar“)

  // ── Matching ───────────────────────────────────────────────
  LOWE_RATIO: 0.75,            // Ratio-Test: bester Treffer muss deutlich besser als zweitbester sein
  MIN_GOOD_MATCHES: 12,        // weniger gute Matches → findHomography wird gar nicht erst versucht
  RANSAC_REPROJ_THRESHOLD: 5.0,// max. Abweichung in px (im 480er-Bild), damit ein Punkt als Inlier zählt
  // Plausibilität der Homographie (verhindert „verdrehte“ Zufallslösungen)
  H_MIN_SCALE: 0.33,           // Szene darf höchstens ~3× kleiner …
  H_MAX_SCALE: 3.0,            // … oder ~3× größer erscheinen
  H_MAX_PERSPECTIVE: 0.004,    // Grenze für die Perspektiv-Terme h31/h32

  // ── Erkennung (Finden) ─────────────────────────────────────
  MATCH_THRESHOLD: 40,         // RANSAC-Inlier, ab denen eine Szene als gefunden gilt (Startwert; Slider überschreibt)
  STABLE_FRAMES: 3,            // so viele Auswertungen in Folge über der Schwelle → Botschaft erscheint
  NOISE_FLOOR: 8,              // so viele Inlier entstehen auch zufällig → Wärme-Anzeige startet erst darüber
  WARMTH_SMOOTHING: 0.35,      // 0..1, Glättung der Wärme-Anzeige (höher = reagiert schneller)
  FRAME_INTERVAL_MS: 200,      // Ziel-Abstand zwischen zwei ausgewerteten Frames

  // ── Kamera ─────────────────────────────────────────────────
  CAMERA_CONSTRAINTS: {
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  },

  // ── Testlog ────────────────────────────────────────────────
  LOG_PERSIST_INTERVAL_MS: 5000, // laufender Log wird so oft in IndexedDB gesichert
};
