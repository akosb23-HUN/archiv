// Speicher am Handy (IndexedDB): Warteschlange und angefangenes Dokument.
let db;

function oeffnen() {
  db ??= new Promise((ok, fehler) => {
    const r = indexedDB.open('dokumentenarchiv', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('warteschlange', { keyPath: 'id' });
      r.result.createObjectStore('entwurf');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { db = undefined; fehler(r.error); };
  });
  return db;
}

async function tun(store, modus, fn) {
  const d = await oeffnen();
  return new Promise((ok, fehler) => {
    const t = d.transaction(store, modus);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => ok(r?.result);
    t.onerror = t.onabort = () => fehler(t.error ?? new Error('Speichern am Handy fehlgeschlagen'));
  });
}

export const warteschlange = {
  alle: () => tun('warteschlange', 'readonly', (s) => s.getAll()),
  dazu: (d) => tun('warteschlange', 'readwrite', (s) => s.put(d)),
  weg: (id) => tun('warteschlange', 'readwrite', (s) => s.delete(id)),
};

export const entwurf = {
  laden: () => tun('entwurf', 'readonly', (s) => s.get('seiten')),
  sichern: (seiten) => tun('entwurf', 'readwrite', (s) => s.put(seiten, 'seiten')),
  leeren: () => tun('entwurf', 'readwrite', (s) => s.delete('seiten')),
};
