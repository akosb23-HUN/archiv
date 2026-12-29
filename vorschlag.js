import { stelleFinden, stelleOftGenannt, adresseFinden, nummernFinden, suchworteZu } from './merkmale.js';
import { urkundeFinden, urkundenDatum, urkundenStelle } from './urkunden.js';

// Leitet aus dem erkannten Text Kategorie, Datum, Absender und Titel ab.
const STICHWORTE = {
  Finanzamt: ['finanzamt', 'finanzonline', 'einkommensteuer', 'arbeitnehmerveranlagung', 'steuerbescheid', 'abgabenkonto'],
  Finanzen: ['kontoauszug', 'iban', 'überweisung', 'kreditkarte', 'sparkasse', 'raiffeisen', 'bank', 'zinsen', 'darlehen', 'kredit', 'depot'],
  Versicherung: ['versicherung', 'polizze', 'police', 'prämie', 'versicherungsnehmer', 'schadensmeldung', 'haftpflicht', 'deckung'],
  Gesundheit: ['befund', 'arzt', 'ärztin', 'patient', 'diagnose', 'krankenhaus', 'klinik', 'rezept', 'ordination', 'labor', 'apotheke', 'krankenkasse', 'gesundheitskasse'],
  Haus: ['miete', 'mietvertrag', 'strom', 'gas', 'heizung', 'wasser', 'betriebskosten', 'nebenkosten', 'grundstück', 'handwerker', 'energie', 'hausverwaltung', 'grundriss', 'bauplan', 'einreichplan', 'baubewilligung'],
  Arbeit: ['gehalt', 'lohn', 'arbeitgeber', 'arbeitsvertrag', 'dienstnehmer', 'arbeitnehmer', 'dienstzeugnis', 'gehaltsabrechnung', 'lohnabrechnung', 'lohnzettel', 'pension', 'pensionskonto'],
  Behörden: ['bescheid', 'magistrat', 'gemeinde', 'amt', 'behörde', 'bezirkshauptmannschaft', 'aktenzeichen', 'geschäftszahl', 'strafverfügung'],
  'Ausweise & Urkunden': ['urkunde', 'reisepass', 'personalausweis', 'führerschein', 'staatsbürgerschaftsnachweis', 'meldezettel', 'meldebestätigung', 'zeugnis'],
  Verträge: ['vertrag', 'mobilfunk', 'tarif', 'abo', 'abonnement', 'mitgliedschaft', 'mitgliedsbeitrag', 'vertragslaufzeit', 'rufnummer'],
};
// Wortanfang zählt: "Rechnungsnummer" ja, "Lohnabrechnung" nein.
const KAUF = /(?<!\p{L})(rechnung|lieferschein|kassenbon|kassabon|kaufbeleg|auftragsbestätigung|garantieschein|garantiekarte)/iu;

const TITEL = [
  'Kreditkartenabrechnung', 'Aktivierungscode', 'Zugangsdaten', 'Grundriss', 'Einreichplan', 'Bauplan', 'Kreditvertrag', 'Auftragsbestätigung', 'Kostenvoranschlag', 'Terminbestätigung',
  'Kontoauszug', 'Gehaltsabrechnung', 'Lohnzettel', 'Mietvertrag', 'Arbeitsvertrag', 'Kaufvertrag',
  'Versicherungspolizze', 'Polizze', 'Versicherungsschein', 'Betriebskostenabrechnung', 'Jahresabrechnung',
  'Einkommensteuerbescheid', 'Bescheid', 'Befund', 'Rezept', 'Mahnung', 'Zahlungserinnerung', 'Gutschrift',
  'Rechnung', 'Honorarnote', 'Angebot', 'Lieferschein', 'Kündigung', 'Garantie', 'Zeugnis', 'Vertrag', 'Bestätigung',
];

// Unter welchen Wörtern man die Dokumentart später noch suchen würde.
const SUCHWORTE = [
  [/rechnung$|honorarnote/i, ['Beleg']],
  [/kreditkarte/i, ['Karte', 'Bank']],
  [/kontoauszug/i, ['Bank', 'Konto']],
  [/kreditvertrag/i, ['Darlehen', 'Finanzierung', 'Bank']],
  [/gehaltsabrechnung|lohnabrechnung/i, ['Gehalt', 'Lohn', 'Gehaltszettel']],
  [/lohnzettel/i, ['Gehalt', 'Jahreslohnzettel']],
  [/einkommensteuerbescheid/i, ['Steuerausgleich', 'Arbeitnehmerveranlagung']],
  [/mietvertrag/i, ['Miete', 'Wohnung']],
  [/kaufvertrag/i, ['Kauf']],
  [/arbeitsvertrag|dienstvertrag/i, ['Arbeitgeber', 'Anstellung']],
  [/polizze|versicherungsschein/i, ['Versicherung', 'Versicherungsvertrag']],
  [/betriebskosten/i, ['Nebenkosten', 'Wohnung']],
  [/grundriss|bauplan|einreichplan/i, ['Plan', 'Bauunterlagen']],
  [/befund/i, ['Arzt', 'Untersuchung']],
  [/rezept/i, ['Medikament', 'Arzt']],
  [/zeugnis/i, ['Schule', 'Ausbildung']],
  [/garantie/i, ['Gewährleistung', 'Kaufbeleg']],
  [/mahnung|zahlungserinnerung/i, ['Zahlungserinnerung', 'Offen']],
];

const MONATE = {
  január: 1, február: 2, március: 3, április: 4, május: 5, június: 6, július: 7,
  augusztus: 8, szeptember: 9, október: 10,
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

/** Alle Daten im Text mit ihrer Stelle, bis heute. */
function alleDaten(text, heute) {
  const treffer = [];
  const merken = (j, m, t, { index, 0: { length } }) => {
    if (j < 100) j += 2000;
    const iso = `${j}-${zwei(m)}-${zwei(t)}`;
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return;
    if (iso > heute || j < 1900) return;
    if (!treffer.some((x) => x.index === index)) treffer.push({ iso, index, ende: index + length });
  };
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})[.,]\s?(\d{1,2})[.,]\s?(\d{4}|(?<=\.\s?)\d{2})(?!\d)/g)) merken(+m[3], +m[2], +m[1], m);
  // Punkt verschluckt oder als Strich gelesen: "20.062015", "22-06-2015"
  for (const m of text.matchAll(/(?<![\d.\/-])(\d{1,2})\s?[.,\/-]\s?(\d{2})\s?[.,\/-]?\s?((?:19|20)\d{2})(?!\d)/g)) merken(+m[3], +m[2], +m[1], m);
  for (const m of text.matchAll(/(?<!\d)(\d{4})(?:-|\.\s?)(\d{2})(?:-|\.\s?)(\d{2})(?!\d)/g)) merken(+m[1], +m[2], +m[3], m);
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})\.?\s*(\p{L}+)\s+(\d{4})(?!\d)/gu)) {
    const monat = MONATE[m[2].toLowerCase()];
    if (monat) merken(+m[3], monat, +m[1], m);
  }
  for (const m of text.matchAll(/(?<!\d)(\d{4})\.\s*(\p{L}+)\s+(\d{1,2})(?!\d)/gu)) {
    const monat = MONATE[m[2].toLowerCase()];
    if (monat) merken(+m[1], monat, +m[3], m);
  }
  return treffer;
}

export function datumFinden(text, heute = heuteIso()) {
  const treffer = alleDaten(text, heute);
  const neuestes = Math.max(...treffer.map((t) => +t.iso.slice(0, 4)));
  for (const t of treffer) {
    const davor = text.slice(Math.max(0, t.index - 40), t.index).toLowerCase();
    t.punkte = 0;
    if (/(datum|, am|, den|\bvom)[\s:]*$/.test(davor)) t.punkte += 2;
    if (/(\bbis|gültig|ablauf|ablaufdatum)[\s:a-z]*$/.test(davor)) t.punkte -= 5;
    if (/(geb\.|geboren|geburtsdatum|geburtstag)[^\d\n]{0,25}\n?\s*$/.test(davor)) t.punkte -= 7;
    // Viel älter als der Rest: Geburtsdatum oder ein alter Bezug, nicht das Briefdatum
    if (neuestes - +t.iso.slice(0, 4) >= 16) t.punkte -= 3;
  }
  treffer.sort((a, b) => b.punkte - a.punkte || a.index - b.index);
  return treffer.find((t) => t.punkte > -3)?.iso ?? null;
}

/** Anzahl der Tippfehler zwischen zwei Wörtern (Levenshtein). */
function abstand(a, b) {
  let vor = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const jetzt = [i];
    for (let j = 1; j <= b.length; j++) {
      jetzt[j] = Math.min(vor[j] + 1, jetzt[j - 1] + 1, vor[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    vor = jetzt;
  }
  return vor[b.length];
}

/** Bekannte Bezeichnung im Text; lange Wörter auch mit bis zu zwei Lesefehlern. */
function bekannteBezeichnung(s) {
  const klein = s.toLowerCase();
  const genau = TITEL.find((t) => klein.includes(t.toLowerCase()));
  if (genau) return genau;
  const worte = klein.split(/[\s.,;:()]+/).filter((w) => w.length >= 9);
  return TITEL.find((t) => t.length >= 10
    && worte.some((w) => Math.abs(w.length - t.length) <= 2 && abstand(w, t.toLowerCase()) <= 2));
}

/** Betreff: Zeile hinter "Betreff:" oder die letzten Zeilen vor der Anrede. */
function betreffZeilen(text) {
  const zeilen = text.split('\n').map((z) => z.replace(/\s+/g, ' ').trim());
  const direkt = zeilen.map((z) => /^(?:betreff|betrifft)\s*:\s*(.{4,})$/i.exec(z)?.[1]).find(Boolean);
  if (direkt) return [direkt];
  let i = zeilen.findIndex((z) => /^\W*(s.{1,2}hr\s?g.{1,2}hrte|liebe[rs]? |guten tag|hallo |werte[rs]? )/i.test(z)) - 1;
  if (i < 0) return [];
  while (i >= 0 && !zeilen[i]) i--;
  const r = [];
  while (i >= 0 && zeilen[i] && r.length < 2) r.push(zeilen[i--]); // nächste Zeile zuerst
  return r;
}

/** "Aktivierungscode" allein sagt wenig: bei Karten die Art davorsetzen. */
function mitKarte(titel, text) {
  if (titel !== 'Aktivierungscode' && titel !== 'Zugangsdaten') return titel;
  const karte = [['Kreditkarte', /kreditkarte|mastercard|visa\s?card|credit\s?card/i], ['Bankomatkarte', /bankomatkarte|debitkarte|debit\s?card/i]]
    .find(([, m]) => m.test(text));
  return karte ? `${karte[0]} ${titel}` : titel;
}

function titelFinden(text) {
  const betreff = betreffZeilen(text);
  const ausBetreff = betreff.map(bekannteBezeichnung).find(Boolean);
  if (ausBetreff) return ausBetreff;
  const [z = ''] = betreff;
  const buchstaben = (z.match(/\p{L}/gu) ?? []).length;
  // Datum, Anschrift oder unleserliche Reste sind kein Betreff
  const taugt = buchstaben >= 5 && buchstaben / z.length > 0.7
    && !/\d{1,2}\. ?(\d{1,2}\.|\p{L}+) ?\d{2,4}/u.test(z)
    && !/^(herrn?|frau|familie)\b/i.test(z)
    && !/\b\d{4,5} \p{Lu}/u.test(z);
  if (taugt) return z.replace(/^[^\p{L}\d]+|[^\p{L}\d)]+$/gu, '').slice(0, 60).trim();
  const art = bekannteBezeichnung(text);
  if (art && art.length > 11) return art;
  // "Leasingvertrag" sagt mehr als "Vertrag"
  const ende = art ? escape(art) : '(?:urkunde|ausweis|bescheinigung|nachweis|erklärung|vollmacht|protokoll|gutachten|antrag|abrechnung)';
  const wort = new RegExp(`(?<!\\p{L})\\p{L}{0,25}${ende}(?!\\p{L})`, 'iu').exec(text)?.[0];
  if (wort) return wort[0].toUpperCase() + wort.slice(1).toLowerCase();
  return art ?? '';
}

/** Unleserliches wie "8 MM RB AR2A OR AG" ist kein Name. */
export function lesbarerName(name) {
  if (/^(bundes)?republik\b|^(österreich|deutschland)$/i.test(name.trim())) return false; // Überschrift, kein Absender
  const worte = name.split(/[\s,;]+/).filter((w) => w && !new RegExp(RECHTSFORM.source).test(w));
  if (!worte.length) return false;
  const gut = worte.filter((w) => /^[\p{L}.\-']{3,}$/u.test(w) && /[aeiouyäöü]/i.test(w) && /^(\p{Lu}+|\p{Lu}?\p{Ll}+|.*[-.'].*|\p{Lu}\p{Ll}+\p{Lu}\p{Ll}+)$/u.test(w));
  if (worte.length === 3 && worte[1] === '&') return true; // H & M
  if (worte.length <= 2) return worte.some((w) => (w.match(/\p{L}/gu) ?? []).length >= 2);
  return gut.some((w) => w.length >= 4) && gut.length / worte.length >= 0.5;
}

/** Kurze Marken wie "ING" nur in Großbuchstaben, sonst passt der Titel "Ing.". */
function nenntName(text, name) {
  if (name.length > 4 || name !== name.toUpperCase()) return alsWort(name).test(text);
  return new RegExp(`(?<![\\p{L}\\d])${escape(name)}(?![\\p{L}\\d.])`, 'u').test(text);
}

function absenderFinden(text, bekannte, stelle) {
  const bekannt = Object.keys(bekannte)
    .filter((a) => a.length >= 3 && lesbarerName(a) && nenntName(text, a))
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
    if (name.length >= 5 && name.length <= 60 && lesbarerName(name)) return stelleFinden(name)?.name ?? name;
  }
  const oft = !KAUF.test(text) && stelleOftGenannt(text);
  if (oft) return oft.name;
  // sonst: erste Zeile im Briefkopf, die nach einem Namen aussieht
  return zeilen.slice(0, 5).find((z) => {
    const buchstaben = (z.match(/\p{L}/gu) ?? []).length;
    return z.length >= 4 && z.length <= 45 && buchstaben / z.length > 0.75 && lesbarerName(z) && !TITEL.some((t) => alsWort(t).test(z));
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

/** Akt, dessen Name im Dokument steht; sonst der, in dem der Absender zuletzt gelandet ist. */
function aktFinden(text, akten, zuletzt) {
  const passt = akten.filter((a) => {
    const worte = a.split(/[^\p{L}\d]+/u).filter((w) => w.length >= 4);
    return worte.length ? worte.every((w) => alsWort(w).test(text)) : alsWort(a).test(text);
  }).sort((a, b) => b.length - a.length);
  return passt[0] ?? (akten.includes(zuletzt?.akt) ? zuletzt.akt : '');
}

export function vorschlagen(text, { akten = [], kategorien = [], personen = [], gemeinsam, absender: bekannte = {}, heute } = {}) {
  const klein = text.toLowerCase();
  const urkunde = urkundeFinden(text, (a, b) => Math.abs(a.length - b.length) <= 2 && abstand(a, b) <= 2);
  let imKopf = urkunde ? null : stelleFinden(text);
  if (imKopf?.kategorie === 'Finanzen' && KAUF.test(text)) imKopf = null; // nur die Hausbank des Händlers
  const absender = urkunde ? urkundenStelle(text, urkunde) : absenderFinden(text, bekannte, imKopf);
  const stelle = imKopf ?? stelleFinden(absender);
  const titel = urkunde?.titel ?? mitKarte(titelFinden(text), text);

  const zuletzt = bekannte[absender];
  const person = (urkunde?.gemeinsam && gemeinsam) || (personFinden(text, personen, gemeinsam)
    ?? (personen.includes(zuletzt?.person) ? zuletzt.person : null));

  let kategorie = null;
  let gelernt = false;
  if (urkunde && kategorien.includes('Ausweise & Urkunden')) {
    kategorie = 'Ausweise & Urkunden';
  } else if (kategorien.includes(zuletzt?.kategorie)) {
    kategorie = zuletzt.kategorie;
    gelernt = true;
  } else if (kategorien.includes(stelle?.kategorie)) {
    kategorie = stelle.kategorie;
  } else {
    // Rechnungen ohne klares eigenes Thema (Strom, Arzt …) sind Einkäufe. Bankdaten stehen auf jeder.
    const kauf = kategorien.includes('Rechnungen') && KAUF.test(text);
    let beste = 0;
    for (const k of kategorien) {
      if (k === 'Sonstiges' || k === 'Rechnungen' || (kauf && k === 'Finanzen')) continue;
      // Eigene Kategorien zählen über ihren Namen.
      const worte = STICHWORTE[k] ?? [k];
      let punkte = 0;
      for (const w of worte) {
        if (alsWort(w).test(klein)) punkte += 2;
        else if (w.length >= 5 && klein.includes(w.toLowerCase())) punkte += 1;
      }
      if (punkte > beste) { beste = punkte; kategorie = k; }
    }
    if (kauf && beste < 3) kategorie = 'Rechnungen';
  }
  const adresse = adresseFinden(text, personen, 15) || zuletzt?.adresse || adresseFinden(text, personen);
  const arten = urkunde?.suchworte ?? SUCHWORTE.find(([m]) => m.test(titel))?.[1] ?? [];
  const merkmale = [...new Set([...suchworteZu(absender), ...arten, ...nummernFinden(text)])].join(', ');
  // Der Akt "Hochzeit" passt auch zur Heiratsurkunde
  const aktText = urkunde ? `${text}\n${urkunde.suchworte.join('\n')}` : text;
  return { akt: aktFinden(aktText, akten, zuletzt), kategorie, gelernt, person, adresse, merkmale, absender, titel, datum: urkunde ? urkundenDatum(text, urkunde, alleDaten(text, heute ?? heuteIso()), heute ?? heuteIso()) : datumFinden(text, heute), urkunde: Boolean(urkunde) };
}
