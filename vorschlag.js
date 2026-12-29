import { stelleFinden, adresseFinden, nummernFinden, suchworteZu } from './merkmale.js';

// Leitet aus dem erkannten Text Kategorie, Datum, Absender und Titel ab.
const STICHWORTE = {
  Finanzen: ['kontoauszug', 'iban', 'überweisung', 'kreditkarte', 'sparkasse', 'raiffeisen', 'bank', 'zinsen', 'darlehen', 'kredit', 'depot'],
  Versicherung: ['versicherung', 'polizze', 'police', 'prämie', 'versicherungsnehmer', 'schadensmeldung', 'haftpflicht', 'deckung'],
  Gesundheit: ['befund', 'arzt', 'ärztin', 'patient', 'diagnose', 'krankenhaus', 'klinik', 'rezept', 'ordination', 'labor', 'apotheke', 'krankenkasse', 'gesundheitskasse'],
  Haus: ['miete', 'mietvertrag', 'strom', 'gas', 'heizung', 'wasser', 'betriebskosten', 'nebenkosten', 'grundstück', 'handwerker', 'energie', 'hausverwaltung'],
  Auto: ['fahrzeug', 'kfz', 'kennzeichen', 'werkstatt', 'zulassung', 'reifen', 'fahrgestellnummer', 'tüv', 'pickerl', '§57a'],
  Arbeit: ['gehalt', 'lohn', 'arbeitgeber', 'arbeitsvertrag', 'dienstnehmer', 'arbeitnehmer', 'dienstzeugnis', 'gehaltsabrechnung', 'lohnzettel'],
  Behörden: ['bescheid', 'finanzamt', 'magistrat', 'gemeinde', 'amt', 'behörde', 'einkommensteuer', 'meldezettel', 'bezirkshauptmannschaft', 'aktenzeichen', 'geschäftszahl'],
};

const TITEL = [
  'Kontoauszug', 'Gehaltsabrechnung', 'Lohnzettel', 'Mietvertrag', 'Arbeitsvertrag', 'Kaufvertrag',
  'Versicherungspolizze', 'Polizze', 'Versicherungsschein', 'Betriebskostenabrechnung', 'Jahresabrechnung',
  'Einkommensteuerbescheid', 'Bescheid', 'Befund', 'Rezept', 'Mahnung', 'Zahlungserinnerung', 'Gutschrift',
  'Rechnung', 'Honorarnote', 'Angebot', 'Lieferschein', 'Kündigung', 'Garantie', 'Zeugnis', 'Vertrag', 'Bestätigung',
];

const MONATE = {
  jänner: 1, januar: 1, februar: 2, feber: 2, märz: 3, april: 4, mai: 5, juni: 6, juli: 7,
  august: 8, september: 9, oktober: 10, november: 11, dezember: 12,
};

const RECHTSFORM = /(?:^|[\s.])(GmbH|AG|KG|OG|e\.\s?U\.|SE|UG|OHG|e\.\s?V\.|eGen|Ltd)(?=$|[\s.,;|&])/;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alsWort = (w) => new RegExp(`(?<![\\p{L}\\d])${escape(w)}(?![\\p{L}\\d])`, 'iu');
const zwei = (n) => String(n).padStart(2, '0');

export function heuteIso(d = new Date()) {
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

export function datumFinden(text, heute = heuteIso()) {
  const treffer = [];
  const merken = (j, m, t, index) => {
    if (j < 100) j += 2000;
    const iso = `${j}-${zwei(m)}-${zwei(t)}`;
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return;
    if (iso > heute || j < 1950) return;
    const davor = text.slice(Math.max(0, index - 30), index).toLowerCase();
    let punkte = 0;
    if (/(datum|, am|, den|\bvom)[\s:]*$/.test(davor)) punkte += 2;
    if (/(geb\.?|geboren|geburtsdatum)[\s:a-z]*$/.test(davor)) punkte -= 5;
    treffer.push({ iso, punkte, index });
  };
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})(?!\d)/g)) merken(+m[3], +m[2], +m[1], m.index);
  for (const m of text.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) merken(+m[1], +m[2], +m[3], m.index);
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})\.?\s+(\p{L}+)\s+(\d{4})(?!\d)/gu)) {
    const monat = MONATE[m[2].toLowerCase()];
    if (monat) merken(+m[3], monat, +m[1], m.index);
  }
  treffer.sort((a, b) => b.punkte - a.punkte || a.index - b.index);
  return treffer.find((t) => t.punkte > -3)?.iso ?? null;
}

function absenderFinden(text, bekannte, stelle) {
  const bekannt = Object.keys(bekannte)
    .filter((a) => a.length >= 3 && alsWort(a).test(text))
    .sort((a, b) => b.length - a.length)[0];
  // "Generali Bank" im Brief ist genauer als ein gemerktes "Generali"
  const genauer = stelle && bekannt && stelle.name !== bekannt && alsWort(bekannt).test(stelle.name);
  if (bekannt && !genauer) return bekannt;
  if (stelle) return stelle.name;
  const zeilen = text.split('\n').map((z) => z.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const z of zeilen) {
    const m = RECHTSFORM.exec(z);
    if (!m) continue;
    const name = z.slice(0, m.index + m[0].length).replace(/^[^\p{L}\d]+/u, '').trim();
    if (name.length >= 5 && name.length <= 60) return name;
  }
  // sonst: erste Zeile im Briefkopf, die nach einem Namen aussieht
  return zeilen.slice(0, 5).find((z) => {
    const buchstaben = (z.match(/\p{L}/gu) ?? []).length;
    return z.length >= 4 && z.length <= 45 && buchstaben / z.length > 0.75 && !TITEL.some((t) => alsWort(t).test(z));
  }) ?? '';
}

const ohneAkzente = (s) => s.normalize('NFD').replace(/\p{M}/gu, '');

/** Genau ein Name im Brief => diese Person; mehrere => gemeinsam. */
function personFinden(text, personen, gemeinsam) {
  const t = ohneAkzente(text);
  const da = personen.filter((p) => p !== gemeinsam && alsWort(ohneAkzente(p)).test(t));
  if (da.length > 1) return gemeinsam ?? null;
  return da[0] ?? null;
}

export function vorschlagen(text, { kategorien = [], personen = [], gemeinsam, absender: bekannte = {}, heute } = {}) {
  const klein = text.toLowerCase();
  const stelle = stelleFinden(text);
  const absender = absenderFinden(text, bekannte, stelle);
  const titel = TITEL.find((t) => klein.includes(t.toLowerCase())) ?? '';

  const zuletzt = bekannte[absender];
  const person = personFinden(text, personen, gemeinsam)
    ?? (personen.includes(zuletzt?.person) ? zuletzt.person : null);

  let kategorie = null;
  let gelernt = false;
  if (kategorien.includes(zuletzt?.kategorie)) {
    kategorie = zuletzt.kategorie;
    gelernt = true;
  } else if (kategorien.includes(stelle?.kategorie)) {
    kategorie = stelle.kategorie;
  } else {
    let beste = 0;
    for (const k of kategorien) {
      if (k === 'Sonstiges') continue;
      // Eigene Kategorien zählen über ihren Namen.
      const worte = STICHWORTE[k] ?? [k];
      let punkte = 0;
      for (const w of worte) {
        if (alsWort(w).test(klein)) punkte += 2;
        else if (w.length >= 5 && klein.includes(w.toLowerCase())) punkte += 1;
      }
      if (punkte > beste) { beste = punkte; kategorie = k; }
    }
  }
  const adresse = adresseFinden(text, personen, 15) || zuletzt?.adresse || adresseFinden(text, personen);
  const merkmale = [...suchworteZu(absender), ...nummernFinden(text)].join(', ');
  return { kategorie, gelernt, person, adresse, merkmale, absender, titel, datum: datumFinden(text, heute) };
}
