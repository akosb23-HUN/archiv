// Urkunden und Ausweise: Bezeichnung, Suchwörter und das Datum, um das es geht.

const ohneAkzente = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// titel: Bezeichnung; namen: Überschriften ohne Akzente; inhalt: verrät die Art auch bei unleserlicher Überschrift
// ereignis: Beschriftung des Datums, um das es in der Urkunde geht
const ARTEN = [
  {
    titel: 'Heiratsurkunde',
    namen: ['heiratsurkunde', 'hochzeitsurkunde', 'eheurkunde', 'trauungsurkunde', 'trauungsschein', 'heiratseintrag', 'ehebuch', 'acte de mariage', 'hazassagi anyakonyvi', 'marriage certificate'],
    inhalt: /eheschlie|die ehe geschlossen|tag der trauung|hazassagkotes/,
    ereignis: /eheschlie|ehe geschlossen|geheiratet|trauung(?!s)|(?:tag|datum) der heirat|date du mariage|date of marriage|hazassagkotes/g,
    suchworte: ['Hochzeitsurkunde', 'Hochzeit', 'Heirat', 'Eheurkunde', 'Trauung'],
    standesamt: true,
    gemeinsam: true,
  },
  {
    titel: 'Geburtsurkunde',
    namen: ['geburtsurkunde', 'geburtseintrag', 'geburtenbuch', 'acte de naissance', 'szuletesi anyakonyvi', 'birth certificate'],
    ereignis: /geburtsdatum|tag der geburt|geboren|geb\.|naissance|szuletes|birth/g,
    suchworte: ['Geburt', 'Geburtsschein'],
    geburt: true,
    standesamt: true,
  },
  {
    titel: 'Sterbeurkunde',
    namen: ['sterbeurkunde', 'sterbeeintrag', 'todesurkunde', 'halotti anyakonyvi'],
    ereignis: /todestag|sterbedatum|tag des todes|verstorben|gestorben/g,
    suchworte: ['Todesfall', 'Verlassenschaft'],
    standesamt: true,
  },
  { titel: 'Partnerschaftsurkunde', namen: ['partnerschaftsurkunde'], suchworte: ['Eingetragene Partnerschaft'], standesamt: true, gemeinsam: true },
  { titel: 'Staatsbürgerschaftsnachweis', namen: ['staatsburgerschaftsnachweis'], suchworte: ['Staatsbürgerschaft', 'Staatsangehörigkeit'] },
  { titel: 'Taufschein', namen: ['taufschein', 'taufurkunde'], suchworte: ['Taufe', 'Taufurkunde'] },
  { titel: 'Reisepass', namen: ['reisepass'], suchworte: ['Pass', 'Passport', 'Ausweis'] },
  { titel: 'Personalausweis', namen: ['personalausweis'], suchworte: ['Ausweis', 'ID'] },
  { titel: 'Führerschein', namen: ['fuhrerschein'], suchworte: ['Lenkberechtigung', 'Ausweis'] },
  { titel: 'Meldebestätigung', namen: ['meldebestatigung', 'meldezettel'], suchworte: ['Meldezettel', 'Hauptwohnsitz'] },
];

const ANREDE = /^\W*(s.{1,2}hr\s?g.{1,2}hrte|liebe[rs]? |guten tag|hallo )/im;

/** "H E I R A T S U R K U N D E" zusammenziehen. */
export const ohneSperrung = (text) => text.replace(/(?<!\p{L})\p{L}(?:[ \t]\p{L}){4,}(?!\p{L})/gu, (s) => s.replace(/[ \t]/g, ''));

/** Art der Urkunde oder null. Briefe, die eine Urkunde nur erwähnen, haben eine Anrede. */
export function urkundeFinden(text, aehnlich) {
  if (ANREDE.test(text) || /^\s*(betreff|betrifft)\s*:/im.test(text)) return null;
  const t = ohneAkzente(ohneSperrung(text));
  let beste = null;
  for (const art of ARTEN) {
    for (const n of art.namen) {
      const i = t.indexOf(n);
      if (i >= 0 && (!beste || i < beste.i)) beste = { i, art };
    }
  }
  if (beste) return beste.art;
  // Einzelne Wörter und ganze Zeilen ohne Leerzeichen: große Überschriften werden oft zerrissen gelesen
  const worte = [...t.split(/[\s.,;:()/|]+/), ...t.split('\n').map((z) => z.replace(/[^\p{L}\d]/gu, ''))].filter((w) => w.length >= 10);
  return ARTEN.find((a) => a.namen.some((n) => n.length >= 12 && !n.includes(' ') && worte.some((w) => aehnlich(w, n))))
    ?? ARTEN.find((a) => a.inhalt?.test(t)) ?? null;
}

const plusJahre = (iso, n) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`;
const letzte = (s, muster) => [...s.matchAll(muster)].at(-1)?.index ?? -1;

/**
 * Auf Urkunden stehen mehrere Daten: das Ereignis, das Ausstellungsdatum und Geburtsdaten.
 * Zuerst zählt das beschriftete Ereignis, sonst das neueste Datum, das kein Geburtsdatum sein kann.
 * Lieber kein Datum als ein falsches.
 */
export function urkundenDatum(text, art, daten, heute) {
  if (!daten.length) return null;
  const klein = text.toLowerCase().replace(/[áàâ]/g, 'a').replace(/[éè]/g, 'e').replace(/ó|ö|ő/g, 'o').replace(/ü|ú|ű/g, 'u').replace(/í/g, 'i');
  const sortiert = [...daten].sort((a, b) => a.index - b.index);
  const geburt = /geboren|geburt|geb\.|naissance|szuletes|birth/g;
  const passend = [];
  const geburten = new Set();
  sortiert.forEach((d, i) => {
    const ab = Math.max(d.index - 90, sortiert[i - 1]?.ende ?? 0);
    const davor = klein.slice(ab, d.index);
    let e = art.ereignis ? letzte(davor, art.ereignis) : -1;
    const g = letzte(davor, geburt);
    if (davor.length - e > 60) e = -1; // zu weit weg, um dieses Datum zu beschriften
    if (e >= 0 && (e >= g || art.geburt)) passend.push(d.iso);
    else if (g >= 0) geburten.add(d.iso);
    else if (art.gemeinsam) {
      const danach = klein.slice(d.ende, Math.min(d.ende + 90, sortiert[i + 1]?.index ?? Infinity));
      if (/ehe geschlossen|ehe miteinander|geheiratet/.test(danach)) passend.push(d.iso);
    }
  });
  const alle = sortiert.map((d) => d.iso).sort();
  // Eine Hochzeit liegt mindestens 16 Jahre nach den Geburtsdaten.
  const ereignis = passend.filter((iso) => !art.gemeinsam || !geburten.has(iso)).sort().at(-1);
  if (ereignis) return ereignis;
  return alle.filter((iso) => !geburten.has(iso)
    && (iso >= plusJahre(alle[0], 16) || iso >= plusJahre(heute, -16))).at(-1) ?? null;
}

/** Ausstellende Stelle: das Standesamt, wenn es genannt ist. */
export function urkundenStelle(text, art) {
  for (const z of text.split('\n')) {
    const m = /(Standesamt(?:sverband)?)(?:\s+((?:St\.\s?)?\p{Lu}[\p{L}\-]{2,}(?:[ -]\p{Lu}[\p{L}\-]{2,})?))?/iu.exec(z);
    if (!m) continue;
    const ort = m[2] && !/^(Datum|Nummer|Nr|Eheschlie|Tag|Familienname|Beh)/i.test(m[2]) ? ` ${m[2]}` : '';
    return `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}${ort}`;
  }
  return art.standesamt ? 'Standesamt' : '';
}
