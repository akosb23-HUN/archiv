// Texterkennung direkt am Handy: der Text geht an keinen fremden Dienst.
import Tesseract from './vendor/tesseract.esm.min.js';

const vendor = new URL('./vendor', import.meta.url).href;

// Nicht jedes Handy verträgt jede Variante. Sie werden der Reihe nach probiert.
const VARIANTEN = [
  { name: 'schnell', kern: 'tesseract-core-simd-lstm.wasm.js' },
  { name: 'einfach', kern: 'tesseract-core-lstm.wasm.js' },
  { name: 'einfach, eigener Start', kern: 'tesseract-core-lstm.wasm.js', blob: true },
];
const START_MS = 15000; // so lange darf sich beim Start nichts rühren
const LESE_MS = 25000; // ebenso beim Lesen

let ab = Math.min(Number(localStorage.getItem('ocr-variante')) || 0, VARIANTEN.length - 1);
let bereit; // Promise { w, beenden, wache }
let kette = Promise.resolve();
let anzeigen = () => {};

export const beiFortschritt = (fn) => { anzeigen = fn; };

/** Bricht ab, wenn zu lange kein Lebenszeichen kommt. */
function wachhund() {
  let zeit, ms, fehler;
  return {
    fuettern() {
      clearTimeout(zeit);
      if (fehler) zeit = setTimeout(() => fehler(new Error('keine Antwort')), ms);
    },
    begleiten(versprechen, dauer) {
      return new Promise((ok, nein) => {
        ms = dauer; fehler = nein;
        this.fuettern();
        versprechen.then(ok, nein);
      }).finally(() => { fehler = null; clearTimeout(zeit); });
    },
  };
}

async function laden(datei) {
  const r = await fetch(`${vendor}/${datei}`, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`${datei} nicht ladbar (${r.status})`);
  await r.arrayBuffer();
}

async function starten({ kern, blob }) {
  // Vorab laden: Netzfehler werden sichtbar, und der Start selbst ist danach kurz.
  anzeigen('Texterkennung wird geladen …');
  await Promise.all([laden('worker.min.js'), laden(kern), laden('deu.traineddata.gz')]);

  anzeigen('Texterkennung startet …');
  const wache = wachhund();
  // Die Bibliothek gibt den Arbeiter erst nach geglücktem Start heraus und meldet manche
  // Startfehler gar nicht. Deshalb hier mitschneiden, um ihn beenden zu können.
  const Original = globalThis.Worker;
  let arbeiter;
  let abbruch;
  const gemeldet = new Promise((_, nein) => { abbruch = nein; });
  globalThis.Worker = function Mitschnitt(...a) { arbeiter = new Original(...a); return arbeiter; };
  let start;
  try {
    start = Tesseract.createWorker('deu', 1, {
      workerPath: `${vendor}/worker.min.js`,
      corePath: `${vendor}/${kern}`,
      langPath: vendor,
      workerBlobURL: Boolean(blob),
      cacheMethod: 'none', // liegt schon im Offline-Speicher der App
      errorHandler: (e) => abbruch(new Error(String(e?.message ?? e))),
      logger: (m) => {
        wache.fuettern();
        if (m.status === 'recognizing text') anzeigen(`Text wird gelesen … ${Math.round(m.progress * 100)} %`);
      },
    });
  } finally {
    globalThis.Worker = Original;
  }
  const beenden = () => arbeiter?.terminate();
  try {
    return { w: await wache.begleiten(Promise.race([start, gemeldet]), START_MS), beenden, wache };
  } catch (e) {
    beenden();
    throw e instanceof Error ? e : new Error(String(e));
  }
}

/** Startet die erste Variante, die auf diesem Gerät läuft. */
export function bereitmachen() {
  bereit ??= (async () => {
    const fehler = [];
    for (; ab < VARIANTEN.length; ab++) {
      try {
        const r = await starten(VARIANTEN[ab]);
        localStorage.setItem('ocr-variante', ab);
        return r;
      } catch (e) {
        fehler.push(`${VARIANTEN[ab].name}: ${e.message}`);
      }
    }
    throw new Error(fehler.join('; ') || 'keine Variante läuft');
  })().catch((e) => { zuruecksetzen(); throw e; });
  return bereit;
}

function zuruecksetzen() {
  bereit = undefined;
  if (ab >= VARIANTEN.length) { ab = 0; localStorage.removeItem('ocr-variante'); }
}

async function erkennen(bild) {
  for (;;) {
    const { w, beenden, wache } = await bereitmachen();
    try {
      const { data } = await wache.begleiten(w.recognize(bild), LESE_MS);
      const buchstaben = (data.text.match(/\p{L}/gu) ?? []).length;
      return { text: data.text, guete: data.confidence * Math.min(1, buchstaben / 40) };
    } catch (e) {
      beenden();
      bereit = undefined;
      ab++;
      if (ab >= VARIANTEN.length) { zuruecksetzen(); throw e instanceof Error ? e : new Error(String(e)); }
    }
  }
}

/** Graustufen mit ausgeglichener Helligkeit: Schatten auf dem Blatt verschwinden. */
async function aufbereiten(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const bild = x.getImageData(0, 0, w, h);
    const p = bild.data;
    // Papierhelligkeit je Kachel: helles Viertel der Pixel, dazwischen weich überblendet
    const K = 64, kw = Math.ceil(w / K) + 1, kh = Math.ceil(h / K) + 1;
    const papier = new Float32Array(kw * kh);
    const hist = new Uint32Array(256);
    for (let ky = 0; ky < kh; ky++) {
      for (let kx = 0; kx < kw; kx++) {
        hist.fill(0);
        let n = 0;
        for (let yy = Math.max(0, ky * K - K); yy < Math.min(h, ky * K + K); yy += 3) {
          for (let xx = Math.max(0, kx * K - K); xx < Math.min(w, kx * K + K); xx += 3) {
            const i = (yy * w + xx) * 4;
            hist[(p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8]++;
            n++;
          }
        }
        let rest = n * 0.25, g = 255;
        while (g > 0 && (rest -= hist[g]) > 0) g--;
        papier[ky * kw + kx] = Math.max(30, g);
      }
    }
    for (let yy = 0; yy < h; yy++) {
      const ky = (yy / K) | 0, fy = yy / K - ky;
      for (let xx = 0; xx < w; xx++) {
        const kx = (xx / K) | 0, fx = xx / K - kx, k = ky * kw + kx;
        const hell = (papier[k] * (1 - fx) + papier[k + 1] * fx) * (1 - fy)
          + (papier[k + kw] * (1 - fx) + papier[k + kw + 1] * fx) * fy;
        const i = (yy * w + xx) * 4;
        const g = ((p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8) / hell;
        p[i] = p[i + 1] = p[i + 2] = Math.min(255, g * 255);
      }
    }
    x.putImageData(bild, 0, 0);
    return await new Promise((ok, nein) => {
      c.toBlob((b) => (b ? ok(b) : nein(new Error('Bild nicht lesbar'))), 'image/jpeg', 0.9);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function gedreht(blob, viertel) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    const quer = viertel % 2;
    c.width = quer ? img.naturalHeight : img.naturalWidth;
    c.height = quer ? img.naturalWidth : img.naturalHeight;
    const x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2);
    x.rotate((viertel * Math.PI) / 2);
    x.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return await new Promise((ok, nein) => {
      c.toBlob((b) => (b ? ok(b) : nein(new Error('Bild nicht drehbar'))), 'image/jpeg', 0.85);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Liest eine Seite; mehrere Seiten kommen nacheinander dran.
 * Ergebnis: { text, viertel } – viertel = nötige Vierteldrehungen im Uhrzeigersinn.
 */
export function lesen(jpeg) {
  const p = kette.then(async () => {
    const blob = await aufbereiten(new Blob([jpeg], { type: 'image/jpeg' }));
    let bestes = { ...(await erkennen(blob)), viertel: 0 };
    if (bestes.guete < 55) { // vermutlich quer oder kopfüber fotografiert
      const erst = bestes.guete;
      for (const viertel of [1, 3, 2]) {
        const r = { ...(await erkennen(await gedreht(blob, viertel))), viertel };
        if (r.guete > bestes.guete && r.guete > erst + 15) bestes = r;
        if (bestes.guete >= 70) break;
      }
    }
    return bestes;
  });
  kette = p.catch(() => {});
  return p;
}
