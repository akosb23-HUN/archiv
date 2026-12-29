// Hilfen für Dateien vom PC.

/** Textstücke [{ str, x, y, breite }] so zu Zeilen ordnen, wie man sie auf dem Blatt sieht. */
export function zeilenOrdnen(stuecke) {
  const zeilen = [];
  for (const s of stuecke.filter((t) => t.str.trim()).sort((a, b) => b.y - a.y)) {
    const z = zeilen.at(-1);
    if (z && Math.abs(z.y - s.y) < 4) z.teile.push(s); else zeilen.push({ y: s.y, teile: [s] });
  }
  return zeilen.map(({ teile }) => {
    let r = '', ende = null;
    for (const t of teile.sort((a, b) => a.x - b.x)) {
      const luecke = ende === null ? 0 : t.x - ende;
      r += (ende === null ? '' : luecke > 40 ? '\n' : luecke > 1 ? ' ' : '') + t.str; // weite Lücke: eigene Spalte
      ende = t.x + t.breite;
    }
    return r;
  }).join('\n');
}

/** Dateiname als Bezeichnung, wenn er etwas aussagt ("IMG_1234" und "Scan 5" nicht). */
export function nameAlsTitel(datei) {
  const n = datei.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-,]+|[\s\-,]+$/g, '');
  if (/^(img|dsc|scan|scann?ed|dokument|document|doc|foto|photo|bild|image|unbenannt|whatsapp|screenshot|pxl|file|download)\b/i.test(n)) return '';
  return (n.match(/\p{L}/gu) ?? []).length >= 4 ? n.slice(0, 60).trim() : '';
}
