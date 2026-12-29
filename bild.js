// Bildverarbeitung am Handy: laden, Ränder finden, begradigen, PDF bauen.

/** Lädt ein Foto (richtig gedreht) in ein Canvas mit begrenzter Größe. */
export async function fotoLaden(blob, maxSeite = 2600) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const f = Math.min(1, maxSeite / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * f);
    c.height = Math.round(img.naturalHeight * f);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const ganzesBild = () => [[0, 0], [1, 0], [1, 1], [0, 1]];

/**
 * Sucht das Blatt als größte helle Fläche. Ergebnis: vier Ecken (0..1),
 * oben links beginnend im Uhrzeigersinn. Unsicher => ganzes Bild.
 */
export function eckenFinden(canvas) {
  const f = 240 / Math.max(canvas.width, canvas.height);
  const w = Math.max(1, Math.round(canvas.width * f));
  const h = Math.max(1, Math.round(canvas.height * f));
  const k = document.createElement('canvas');
  k.width = w; k.height = h;
  const ctx = k.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const grau = new Uint8Array(n);
  const hist = new Array(256).fill(0);
  for (let i = 0; i < n; i++) {
    grau[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
    hist[grau[i]]++;
  }
  // Schwelle nach Otsu
  let summe = 0;
  for (let i = 0; i < 256; i++) summe += i * hist[i];
  let nb = 0, sb = 0, beste = -1, schwelle = 128;
  for (let i = 0; i < 256; i++) {
    nb += hist[i];
    if (!nb) continue;
    if (nb === n) break;
    sb += i * hist[i];
    const d = sb / nb - (summe - sb) / (n - nb);
    const v = nb * (n - nb) * d * d;
    if (v > beste) { beste = v; schwelle = i; }
  }
  // Größte zusammenhängende helle Fläche
  const besucht = new Uint8Array(n);
  let flaeche = 0, ecken = null;
  for (let s = 0; s < n; s++) {
    if (besucht[s] || grau[s] <= schwelle) continue;
    const stapel = [s];
    besucht[s] = 1;
    let zahl = 0;
    const e = [[Infinity], [-Infinity], [-Infinity], [Infinity]];
    while (stapel.length) {
      const i = stapel.pop();
      const x = i % w, y = (i / w) | 0;
      zahl++;
      if (x + y < e[0][0]) e[0] = [x + y, x, y];
      if (x - y > e[1][0]) e[1] = [x - y, x, y];
      if (x + y > e[2][0]) e[2] = [x + y, x, y];
      if (x - y < e[3][0]) e[3] = [x - y, x, y];
      for (const [ok, j] of [[x > 0, i - 1], [x < w - 1, i + 1], [y > 0, i - w], [y < h - 1, i + w]]) {
        if (ok && !besucht[j] && grau[j] > schwelle) { besucht[j] = 1; stapel.push(j); }
      }
    }
    if (zahl > flaeche) { flaeche = zahl; ecken = e.map(([, x, y]) => [x, y]); }
  }
  if (!ecken) return ganzesBild();
  let viereck = 0;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = ecken[i], [x2, y2] = ecken[(i + 1) % 4];
    viereck += (x1 * y2 - x2 * y1) / 2;
  }
  // Muss ungefähr rechteckig sein, sonst wurde der Tisch mit dem Blatt verwechselt
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = ecken[(i + 3) % 4], [bx, by] = ecken[i], [cx, cy] = ecken[(i + 1) % 4];
    const cos = ((ax - bx) * (cx - bx) + (ay - by) * (cy - by)) / (Math.hypot(ax - bx, ay - by) * Math.hypot(cx - bx, cy - by));
    if (!(Math.abs(cos) < 0.42)) return ganzesBild();
  }
  // Muss groß genug sein und die Fläche gut ausfüllen
  if (viereck < n * 0.2 || flaeche / viereck < 0.7) return ganzesBild();
  return ecken.map(([x, y]) => [Math.min(1, (x + 0.5) / w), Math.min(1, (y + 0.5) / h)]);
}

/** Koeffizienten der Abbildung Einheitsquadrat -> Viereck. */
function abbildung([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}

/** Schneidet das Viereck aus und zieht es zu einem Rechteck gerade. */
export function begradigen(canvas, ecken, maxSeite = 2200) {
  const p = ecken.map(([x, y]) => [x * (canvas.width - 1), y * (canvas.height - 1)]);
  const abstand = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let bw = Math.max(abstand(p[0], p[1]), abstand(p[3], p[2]), 1);
  let bh = Math.max(abstand(p[0], p[3]), abstand(p[1], p[2]), 1);
  const f = Math.min(1, maxSeite / Math.max(bw, bh));
  bw = Math.max(1, Math.round(bw * f));
  bh = Math.max(1, Math.round(bh * f));

  const sw = canvas.width, sh = canvas.height;
  const src = canvas.getContext('2d').getImageData(0, 0, sw, sh).data;
  const ziel = document.createElement('canvas');
  ziel.width = bw; ziel.height = bh;
  const ctx = ziel.getContext('2d');
  const bild = ctx.createImageData(bw, bh);
  const out = bild.data;
  const [a, b, c, d, e, ff, g, h] = abbildung(p);
  let o = 0;
  for (let y = 0; y < bh; y++) {
    const v = (y + 0.5) / bh;
    for (let x = 0; x < bw; x++) {
      const u = (x + 0.5) / bw;
      const q = g * u + h * v + 1;
      const X = Math.min(sw - 1.001, Math.max(0, (a * u + b * v + c) / q));
      const Y = Math.min(sh - 1.001, Math.max(0, (d * u + e * v + ff) / q));
      const ix = X | 0, iy = Y | 0, fx = X - ix, fy = Y - iy;
      const i = (iy * sw + ix) * 4, j = i + sw * 4;
      for (let k = 0; k < 3; k++) {
        const oben = src[i + k] + (src[i + 4 + k] - src[i + k]) * fx;
        const unten = src[j + k] + (src[j + 4 + k] - src[j + k]) * fx;
        out[o + k] = oben + (unten - oben) * fy;
      }
      out[o + 3] = 255;
      o += 4;
    }
  }
  ctx.putImageData(bild, 0, 0);
  return ziel;
}

export function drehen(canvas) {
  const c = document.createElement('canvas');
  c.width = canvas.height; c.height = canvas.width;
  const ctx = c.getContext('2d');
  ctx.translate(c.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(canvas, 0, 0);
  return c;
}

export const alsJpeg = (canvas, q = 0.82) => new Promise((ok, fehler) => {
  canvas.toBlob((b) => (b ? ok(b) : fehler(new Error('Bild konnte nicht gespeichert werden'))), 'image/jpeg', q);
});

/** Baut aus JPEG-Seiten [{jpeg: ArrayBuffer, w, h}] eine PDF-Datei. */
export function pdfBauen(seiten) {
  const enc = new TextEncoder();
  const teile = [];
  const pos = [];
  let laenge = 0;
  const dazu = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; teile.push(b); laenge += b.length; };
  const objekt = (nr, ...inhalt) => {
    pos[nr] = laenge;
    dazu(`${nr} 0 obj\n`); inhalt.forEach(dazu); dazu('\nendobj\n');
  };
  dazu('%PDF-1.4\n');
  dazu(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  objekt(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objekt(2, `<< /Type /Pages /Count ${seiten.length} /Kids [${seiten.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  seiten.forEach(({ jpeg, w, h }, i) => {
    const nr = 3 + i * 3;
    const f = 842 / Math.max(w, h); // lange Seite = A4
    const W = (w * f).toFixed(2), H = (h * f).toFixed(2);
    const daten = new Uint8Array(jpeg);
    const zeichnen = `q ${W} 0 0 ${H} 0 0 cm /B Do Q`;
    objekt(nr, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${nr + 1} 0 R /Resources << /XObject << /B ${nr + 2} 0 R >> >> >>`);
    objekt(nr + 1, `<< /Length ${zeichnen.length} >>\nstream\n${zeichnen}\nendstream`);
    objekt(nr + 2, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${daten.length} >>\nstream\n`, daten, '\nendstream');
  });
  const start = laenge;
  dazu(`xref\n0 ${pos.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < pos.length; i++) dazu(`${String(pos[i]).padStart(10, '0')} 00000 n \n`);
  dazu(`trailer\n<< /Size ${pos.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const pdf = new Uint8Array(laenge);
  let o = 0;
  for (const t of teile) { pdf.set(t, o); o += t.length; }
  return pdf;
}
