// Texterkennung direkt am Handy: der Text geht an keinen fremden Dienst.
import Tesseract from './vendor/tesseract.esm.min.js';

const vendor = new URL('./vendor', import.meta.url).href;
let worker;
let kette = Promise.resolve();

export function bereitmachen() {
  worker ??= Tesseract.createWorker('deu', 1, {
    workerPath: `${vendor}/worker.min.js`,
    corePath: vendor,
    langPath: vendor,
    workerBlobURL: false,
  }).catch((e) => { worker = undefined; throw e; });
  return worker;
}

/** Liest eine Seite; mehrere Seiten kommen nacheinander dran. */
export function lesen(jpeg) {
  const p = kette.then(async () => {
    const w = await bereitmachen();
    const { data } = await w.recognize(new Blob([jpeg], { type: 'image/jpeg' }));
    return data.text;
  });
  kette = p.catch(() => {});
  return p;
}
