// Lokale Speicherung in IndexedDB. Es werden NUR Fingerabdrücke gespeichert, nie Bilder.

const DB_NAME = 'ars-augmentata';
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains('logs')) db.createObjectStore('logs', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(storeName, mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    const req = fn(store);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

// Eintrag: { label, message, createdAt, width, height,
//            descriptors: Uint8Array (rows*32), descRows, descCols,
//            keypoints: Float32Array [x0,y0,x1,y1,…] }
export const entries = {
  add: (entry) => tx('entries', 'readwrite', (s) => s.add(entry)),
  all: () => tx('entries', 'readonly', (s) => s.getAll()),
  remove: (id) => tx('entries', 'readwrite', (s) => s.delete(id)),
};

export const logs = {
  put: (session) => tx('logs', 'readwrite', (s) => s.put(session)),
  all: () => tx('logs', 'readonly', (s) => s.getAll()),
  clear: () => tx('logs', 'readwrite', (s) => s.clear()),
};
