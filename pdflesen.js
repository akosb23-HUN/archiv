// Text aus vorhandenen PDF-Dateien holen; Scans ohne Text werden als Bild gelesen. Alles auf diesem Gerät.
import { alsJpeg } from './bild.js';
import { lesen } from './texterkennung.js';
import { zeilenOrdnen } from './ordnen.js';

const pfad = new URL('./vendor/pdf/', import.meta.url).href;
const TEXTSEITEN = 30;
const BILDSEITEN = 3; // für die Vorschläge reicht der Anfang

let bibliothek;
function laden() {
  bibliothek ??= import('./vendor/pdf/pdf.js').then((m) => {
    m.GlobalWorkerOptions.workerSrc = `${pfad}pdf.worker.js`;
    return m;
  }).catch((e) => { bibliothek = undefined; throw e; });
  return bibliothek;
}

export async function pdfText(puffer) {
  const { getDocument } = await laden();
  const auftrag = getDocument({ data: new Uint8Array(puffer), wasmUrl: `${pfad}wasm/`, isEvalSupported: false });
  try {
    const pdf = await auftrag.promise;
    const texte = [];
    for (let i = 1; i <= Math.min(pdf.numPages, TEXTSEITEN); i++) {
      const { items } = await (await pdf.getPage(i)).getTextContent();
      texte.push(zeilenOrdnen(items.filter((t) => t.str !== undefined)
        .map((t) => ({ str: t.str, x: t.transform[4], y: t.transform[5], breite: t.width }))));
    }
    const text = texte.join('\n\n');
    const anfang = texte.slice(0, BILDSEITEN).join('');
    if ((anfang.match(/\p{L}/gu) ?? []).length >= 40) return text;

    const gelesen = [];
    for (let i = 1; i <= Math.min(pdf.numPages, BILDSEITEN); i++) {
      const seite = await pdf.getPage(i);
      const { width, height } = seite.getViewport({ scale: 1 });
      const viewport = seite.getViewport({ scale: 2600 / Math.max(width, height) });
      const c = document.createElement('canvas');
      c.width = Math.round(viewport.width);
      c.height = Math.round(viewport.height);
      await seite.render({ canvas: c, viewport }).promise;
      gelesen.push((await lesen(await (await alsJpeg(c, 0.9)).arrayBuffer())).text);
    }
    return [text.trim(), ...gelesen].filter(Boolean).join('\n\n');
  } finally {
    await auftrag.destroy();
  }
}
