// Bekannte Firmen und Stellen sowie Merkmale (Adresse, Nummern, Betrag) für die Suche.

// [Name, Kategorie, Schreibweisen im Brief, zusätzliche Suchwörter]
const STELLEN = [
  // Banken zuerst: "Generali Bank" ist keine Versicherung
  ['Generali Bank', 'Finanzen', ['generali bank']],
  ['Allianz Bank', 'Finanzen', ['allianz bank']],
  ['ING', 'Finanzen', ['ING', 'ing-diba', 'ing diba']],
  ['Erste Bank', 'Finanzen', ['erste bank']],
  ['Bank Austria', 'Finanzen', ['bank austria', 'unicredit']],
  ['BAWAG', 'Finanzen', ['bawag', 'bawag p.s.k.']],
  ['easybank', 'Finanzen', ['easybank']],
  ['Hypo Vorarlberg', 'Finanzen', ['hypo vorarlberg']],
  ['Raiffeisen', 'Finanzen', ['raiffeisen', 'raiffeisenbank', 'raiffeisenlandesbank']],
  ['Volksbank', 'Finanzen', ['volksbank']],
  ['Sparkasse', 'Finanzen', ['sparkasse']],
  ['Santander', 'Finanzen', ['santander']],
  ['card complete', 'Finanzen', ['card complete']],
  ['PayLife', 'Finanzen', ['paylife']],
  ['Generali', 'Versicherung', ['generali']],
  ['UNIQA', 'Versicherung', ['uniqa']],
  ['Wiener Städtische', 'Versicherung', ['wiener städtische']],
  ['Allianz', 'Versicherung', ['allianz']],
  ['Zürich Versicherung', 'Versicherung', ['zürich versicherung', 'zurich versicherung', 'zürich versicherungs']],
  ['Helvetia', 'Versicherung', ['helvetia']],
  ['Merkur Versicherung', 'Versicherung', ['merkur versicherung']],
  ['Donau Versicherung', 'Versicherung', ['donau versicherung']],
  ['Grazer Wechselseitige', 'Versicherung', ['grazer wechselseitige', 'grawe']],
  ['VAV Versicherung', 'Versicherung', ['vav versicherung', 'vav versicherungs']],
  ['Österreichische Gesundheitskasse', 'Gesundheit',
    ['österreichische gesundheitskasse', 'ögk', 'gebietskrankenkasse', 'wgkk', 'vgkk', 'tgkk', 'sgkk', 'noegkk', 'ooegkk'],
    ['ÖGK', 'Gebietskrankenkasse', 'GKK', 'Krankenkasse', 'Sozialversicherung']],
  ['SVS', 'Gesundheit', ['svs', 'sozialversicherung der selbständigen'], ['Sozialversicherung der Selbständigen', 'Krankenkasse']],
  ['BVAEB', 'Gesundheit', ['bvaeb'], ['Krankenkasse', 'Sozialversicherung']],
  ['Pensionsversicherungsanstalt', 'Arbeit', ['pensionsversicherungsanstalt', 'pva'], ['PVA', 'Pension']],
  ['Finanzamt', 'Finanzamt', ['finanzamt'], ['Steuer']],
  ['AMS', 'Behörden', ['arbeitsmarktservice'], ['Arbeitsmarktservice']],
  ['ÖAMTC', 'Verträge', ['öamtc']],
  ['ARBÖ', 'Verträge', ['arbö']],
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const zeilenVon = (text) => text.split('\n').map((z) => z.replace(/\s+/g, ' ').trim()).filter(Boolean);

/** Kurze Marken wie "ING" nur in Großbuchstaben: "Ing." ist ein Titel. */
function muster(s) {
  const marke = s.length <= 4 && s === s.toUpperCase();
  return new RegExp(`(?<![\\p{L}\\d])${escape(s)}(?![\\p{L}\\d]${marke ? '|\\.' : ''})`, marke ? 'gu' : 'giu');
}

function stelleIn(text, mindestens) {
  for (const [name, kategorie, schreibweisen, suchworte = []] of STELLEN) {
    if (schreibweisen.some((s) => (text.match(muster(s)) ?? []).length >= mindestens)) return { name, kategorie, suchworte };
  }
  return null;
}

/** Nur der Briefkopf zählt: sonst würde jede Bank in der Fußzeile zum Absender. */
export function stelleFinden(text) {
  const ohneBankdaten = zeilenVon(text).filter((z) => !/\b(iban|bic|bankverbindung)\b|^bank:/i.test(z));
  return stelleIn(ohneBankdaten.slice(0, 8).join('\n'), 1);
}

/** Wird eine Stelle mehrfach genannt, ist sie es meist auch ohne lesbaren Briefkopf. */
export const stelleOftGenannt = (text) => stelleIn(text, 2);

/** Suchwörter zu einem Absender, auch wenn er von Hand eingetragen wurde. */
export function suchworteZu(absender) {
  return absender ? stelleFinden(absender)?.suchworte ?? [] : [];
}

const ADRESSE = /(\p{Lu}[\p{L}.\- ]{2,40} \d{1,4}(?: ?[-–] ?\d{1,4})? ?[a-zA-Z]?(?:\/\d{1,4})*)[\s,|·•-]+((?:[AD]-)?\d{4,5} \p{Lu}[\p{L}.\-]+(?: [\p{Lu}(][\p{L}.\-)]+)?)/gu;

export function adresseFinden(text, personen = [], zeilen = Infinity) {
  const t = zeilenVon(text).slice(0, zeilen).join('\n');
  const ohne = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const namen = personen.map(ohne);
  for (const m of t.matchAll(ADRESSE)) {
    // Steht davor ein Mensch, ist es die eigene Adresse (Empfänger).
    const davor = ohne(t.slice(Math.max(0, m.index - 60), m.index));
    if (/\b(herrn?|frau|familie|fam\.)/.test(davor) || namen.some((n) => davor.includes(n))) continue;
    return `${m[1].trim()}, ${m[2].trim()}`;
  }
  return '';
}

export function nummernFinden(text) {
  const r = [];
  const dazu = (s) => { if (!r.includes(s)) r.push(s); };
  const nummer = /(Polizzen|Policen|Kunden|Rechnungs|Vertrags|Versicherungs|Mitglieds|Schaden|Akten|Steuer)-?(?:nummer|nr\.?|zeichen)\s*[:.]?\s*([A-Z0-9][A-Z0-9/.-]{2,24})/gi;
  for (const m of text.matchAll(nummer)) {
    if (/\d/.test(m[2])) dazu(`${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}nummer ${m[2].replace(/[.-]+$/, '')}`);
  }
  for (const m of text.matchAll(/(Rechnung|Polizze)\s+Nr\.?\s*:?\s*([A-Z0-9][A-Z0-9/-]{2,24})/gi)) {
    if (/\d/.test(m[2])) dazu(`${m[1].toLowerCase() === 'rechnung' ? 'Rechnungs' : 'Polizzen'}nummer ${m[2]}`);
  }
  const b = /(?:gesamtbetrag|rechnungsbetrag|zahlbetrag|endbetrag|gesamtsumme|jahresprämie|prämie|betrag|summe)[^\d\n]{0,25}(\d{1,3}(?:[. ]\d{3})*,\d{2}|\d+,\d{2})/i.exec(text);
  if (b) dazu(`Betrag ${b[1]} Euro`);
  return r.slice(0, 8);
}
