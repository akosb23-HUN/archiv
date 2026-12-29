import { fotoLaden, eckenFinden, ganzesBild, begradigen, drehen, alsJpeg, pdfBauen } from './bild.js';
import { vorschlagen, heuteIso, lesbarerName } from './vorschlag.js';
import { warteschlange, entwurf } from './speicher.js';
import { bereitmachen, lesen, beiFortschritt } from './texterkennung.js';
import { stapelEinrichten } from './stapel.js';

const $ = (id) => document.getElementById(id);
const START = [
  'Rechnungen', 'Finanzamt', 'Finanzen', 'Versicherung', 'Gesundheit', 'Haus', 'Arbeit', 'Behörden',
  'Ausweise & Urkunden', 'Verträge', 'Sonstiges',
];
const merk = {
  lesen: (k, sonst) => { try { return JSON.parse(localStorage.getItem(k)) ?? sonst; } catch { return sonst; } },
  sichern: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};

let zugang = merk.lesen('zugang', null); // { url, code }
let personen = merk.lesen('personen', []); // kommen aus dem Google-Skript
let gemeinsam = merk.lesen('gemeinsam', null);
let kategorien = merk.lesen('kategorien', START);
let neueKategorien = merk.lesen('neue-kategorien', []); // hier angelegt, Google kennt sie noch nicht
let akten = merk.lesen('akten', null); // null: das Google-Skript kennt noch keine Akten
let neueAkten = merk.lesen('neue-akten', []);
let bekannte = merk.lesen('absender', {});
let seiten = [];        // { nr, jpeg, w, h, url, text }
let naechsteNr = 1;
let gewaehlt = null;    // Kategorie
let person = null;
let akt = '';           // leer = kein Akt
let angefasst = new Set(); // Felder, die der Mensch geändert hat
let lauf = 0;           // verwirft veraltete Texterkennung

function zeige(name) {
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== `s-${name}`;
  scrollTo(0, 0);
}

let meldungZeit;
function melden(text) {
  $('meldung').textContent = text;
  $('meldung').hidden = false;
  clearTimeout(meldungZeit);
  meldungZeit = setTimeout(() => { $('meldung').hidden = true; }, 5000);
}

// ---------- Verbindung zu Google Drive ----------
const MAX_PDF = 34 * 1024 * 1024; // Google nimmt höchstens 50 MB an, Base64 braucht ein Drittel mehr
class ApiFehler extends Error { constructor(text, status) { super(text); this.status = status; } }

async function api(aktion, daten, ms = 30000) {
  // Als einfacher Text ohne eigene Kopfzeilen: Google-Skripte erlauben keine Vorabfrage.
  const r = await fetch(zugang.url, {
    method: 'POST',
    body: JSON.stringify({ ...daten, aktion, code: zugang.code }),
    signal: AbortSignal.timeout(ms),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new ApiFehler('Google Drive hat nicht richtig geantwortet', 500);
  if (j.fehler) throw new ApiFehler(j.fehler, j.status);
  return j;
}

function statusMerken(s) {
  kategorienUebernehmen(s.kategorien);
  if (s.akten) aktenUebernehmen(s.akten);
  bekannte = { ...bekannte, ...s.absender };
  ({ personen, gemeinsam } = s);
  merk.sichern('absender', bekannte);
  merk.sichern('personen', personen);
  merk.sichern('gemeinsam', gemeinsam);
}

const base64 = (puffer) => new Promise((ok, fehler) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => fehler(r.error);
  r.readAsDataURL(new Blob([puffer]));
});

const kennt = (liste, k) => liste.some((a) => a.toLowerCase() === k.toLowerCase());

/** Es gilt die Liste von Google, dazu das hier neu Angelegte. */
function kategorienUebernehmen(liste) {
  neueKategorien = neueKategorien.filter((k) => !kennt(liste, k));
  kategorien = [...liste, ...neueKategorien];
  merk.sichern('neue-kategorien', neueKategorien);
  merk.sichern('kategorien', kategorien);
}

function aktenUebernehmen(liste) {
  neueAkten = neueAkten.filter((a) => !kennt(liste, a));
  akten = [...liste, ...neueAkten].sort((a, b) => a.localeCompare(b, 'de'));
  merk.sichern('neue-akten', neueAkten);
  merk.sichern('akten', akten);
  aktenZeigen();
}

let laeuft = false;
let pauseBis = 0; // nach erreichtem Tageslimit nicht ständig neu senden
async function abgleichen() {
  if (laeuft || !zugang) return;
  laeuft = true;
  try {
    statusMerken(await api('status'));
    $('verbindung').textContent = 'Mit Google Drive verbunden';
    for (const d of await warteschlange.alle()) {
      if (Date.now() < pauseBis) throw new ApiFehler('Tageslimit erreicht, morgen geht es weiter', 429);
      $('verbindung').textContent = 'Dokumente werden übertragen …';
      try {
        const r = await api('dokument', { ...d.meta, id: d.id, pdf: await base64(d.pdf) }, 300000);
        await warteschlange.weg(d.id); // erst löschen, wenn Google bestätigt hat
        merk.sichern('zuletzt', [r.datei, ...merk.lesen('zuletzt', [])].slice(0, 5));
      } catch (e) {
        if (e.status === 429) pauseBis = Date.now() + 3600000;
        if (e.status !== 400) throw e;
        await warteschlange.dazu({ ...d, fehler: e.message }); // die anderen trotzdem senden
      }
    }
    $('verbindung').textContent = 'Mit Google Drive verbunden';
  } catch (e) {
    if (e.status === 401) {
      $('koppeln-fehler').textContent = 'Der Code stimmt nicht mehr. Bitte neu eingeben.';
      zeige('koppeln');
    } else {
      $('verbindung').textContent = e.status
        ? `Fehler beim Übertragen: ${e.message}. Deine Dokumente bleiben auf diesem Gerät gespeichert.`
        : 'Google Drive ist gerade nicht erreichbar. Dokumente warten auf diesem Gerät und werden später gesendet.';
    }
  } finally {
    laeuft = false;
    await listen();
  }
}

function zeile(text, klein) {
  const li = document.createElement('li');
  li.append(text);
  if (klein) { const s = document.createElement('small'); s.textContent = klein; li.append(s); }
  return li;
}

async function listen() {
  const w = await warteschlange.alle();
  $('wartend-box').hidden = !w.length;
  $('wartend').replaceChildren(...w.map((d) => zeile(
    [d.meta.absender, d.meta.titel || 'Dokument'].filter(Boolean).join(', '),
    d.fehler ? `Nicht angenommen: ${d.fehler}` : `${d.meta.akt ? `Akt ${d.meta.akt}` : d.meta.person}, ${d.meta.kategorie}, ${d.meta.datum.split('-').reverse().join('.')}`,
  )));
  const z = merk.lesen('zuletzt', []);
  $('zuletzt-box').hidden = !z.length;
  $('zuletzt').replaceChildren(...z.map((p) => {
    const i = p.lastIndexOf('/');
    return zeile(p.slice(i + 1), p.slice(0, i).replaceAll('/', ' › '));
  }));
}

$('f-koppeln').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('koppeln-fehler').textContent = '';
  const url = $('adresse').value.trim();
  const lokalerTest = location.hostname === 'localhost' && url.startsWith('http://localhost:');
  if (!lokalerTest && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
    $('koppeln-fehler').textContent = 'Die Adresse muss mit https://script.google.com/macros/s/ beginnen und mit /exec enden.';
    return;
  }
  const knopf = $('f-koppeln').querySelector('button');
  knopf.disabled = true;
  zugang = { url, code: $('code').value.trim() };
  try {
    statusMerken(await api('status'));
    merk.sichern('zugang', zugang);
    stapel.listenFuellen();
    zeige(stapel.offen() ? 'stapel' : 'start');
    abgleichen();
  } catch (f) {
    $('koppeln-fehler').textContent = f.status === 401
      ? 'Der Code stimmt nicht.'
      : 'Das Skript antwortet nicht. Prüfe die Adresse, die Internetverbindung und ob beim Bereitstellen „Jeder“ Zugriff hat.';
  } finally {
    knopf.disabled = false;
  }
});

// ---------- Fotografieren und Ränder ----------
let foto = null, ecken = [], offen = [];
let mehrere = false; // nach jeder Seite gleich nach der nächsten fragen

for (const [knopf, eingabe, viele] of [
  ['b-foto', 'i-kamera', false], ['b-mehrere', 'i-kamera', true], ['b-naechste', 'i-kamera', true],
  ['b-weitere', 'i-kamera', false], ['b-galerie', 'i-galerie', false], ['b-weitere-galerie', 'i-galerie', false],
]) {
  $(knopf).addEventListener('click', () => { mehrere = viele; $(eingabe).click(); });
}
$('b-fertig').addEventListener('click', () => { mehrere = false; naechstesFoto(); });

function nachNaechsterFragen() {
  $('naechste-titel').textContent = seiten.length === 1 ? 'Seite 1 ist aufgenommen' : `${seiten.length} Seiten sind aufgenommen`;
  $('naechste-bild').src = seiten.at(-1).url;
  zeige('naechste');
}
for (const id of ['i-kamera', 'i-galerie']) {
  $(id).addEventListener('change', (e) => {
    offen.push(...e.target.files);
    e.target.value = '';
    naechstesFoto();
  });
}

async function naechstesFoto() {
  const datei = offen.shift();
  if (!datei) {
    foto = null;
    if (seiten.length && mehrere) nachNaechsterFragen();
    else if (seiten.length) { zeige('doku'); auswerten(); } else zeige('start');
    return;
  }
  try {
    foto = await fotoLaden(datei);
  } catch {
    melden('Dieses Foto konnte nicht geöffnet werden.');
    return naechstesFoto();
  }
  ecken = eckenFinden(foto);
  const v = $('vorschau');
  const f = Math.min(1, 1100 / Math.max(foto.width, foto.height));
  v.width = foto.width * f;
  v.height = foto.height * f;
  v.getContext('2d').drawImage(foto, 0, 0, v.width, v.height);
  zeige('ecken');
  rahmenZeichnen();
}

const griffe = [0, 1, 2, 3].map((i) => {
  const g = document.createElement('button');
  g.type = 'button';
  g.className = 'griff';
  g.setAttribute('aria-label', ['Ecke oben links', 'Ecke oben rechts', 'Ecke unten rechts', 'Ecke unten links'][i]);
  const setzen = (x, y) => {
    ecken[i] = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
    rahmenZeichnen();
  };
  g.addEventListener('pointerdown', (e) => g.setPointerCapture(e.pointerId));
  g.addEventListener('pointermove', (e) => {
    if (!g.hasPointerCapture(e.pointerId)) return;
    const r = $('buehne').getBoundingClientRect();
    setzen((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });
  g.addEventListener('keydown', (e) => {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [];
    if (dx === undefined) return;
    e.preventDefault();
    setzen(ecken[i][0] + dx * 0.01, ecken[i][1] + dy * 0.01);
  });
  $('buehne').append(g);
  return g;
});
$('rahmen').setAttribute('viewBox', '0 0 1 1');

function rahmenZeichnen() {
  document.querySelector('#rahmen polygon').setAttribute('points', ecken.map((p) => p.join(',')).join(' '));
  griffe.forEach((g, i) => { g.style.left = `${ecken[i][0] * 100}%`; g.style.top = `${ecken[i][1] * 100}%`; });
}

$('b-ganz').addEventListener('click', () => { ecken = ganzesBild(); rahmenZeichnen(); });
$('b-ecken-weg').addEventListener('click', naechstesFoto);
$('b-ecken-ok').addEventListener('click', async (e) => {
  e.target.disabled = true;
  try {
    await seiteDazu(begradigen(foto, ecken));
    await naechstesFoto();
  } catch {
    melden('Die Seite konnte nicht übernommen werden. Bitte versuche es noch einmal.');
  } finally {
    e.target.disabled = false;
  }
});

// ---------- Seiten ----------
function seiteAus({ jpeg, w, h }) {
  const s = { nr: naechsteNr++, jpeg, w, h, url: URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' })) };
  textLesen(s);
  return s;
}

function textLesen(s) {
  s.fehler = null;
  s.text = lesen(s.jpeg).then(async ({ text, viertel }) => {
    if (viertel) await aufrichten(s, viertel);
    return text;
  }).catch((e) => { s.fehler = e.message; return null; }); // null = Texterkennung ging nicht
}

/** Quer oder kopfüber fotografierte Seite richtig herum drehen. */
async function aufrichten(s, viertel) {
  let c = await fotoLaden(new Blob([s.jpeg], { type: 'image/jpeg' }));
  for (let i = 0; i < viertel; i++) c = drehen(c);
  const jpeg = await (await alsJpeg(c)).arrayBuffer();
  if (!seiten.includes(s)) return;
  URL.revokeObjectURL(s.url);
  Object.assign(s, { jpeg, w: c.width, h: c.height, url: URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' })) });
  if (seiten.at(-1) === s) $('naechste-bild').src = s.url;
  seitenZeigen();
}

async function seiteDazu(canvas, statt) {
  const jpeg = await (await alsJpeg(canvas)).arrayBuffer();
  if (!seiten.length) dokuZuruecksetzen();
  const s = seiteAus({ jpeg, w: canvas.width, h: canvas.height });
  if (statt) {
    URL.revokeObjectURL(statt.url);
    seiten.splice(seiten.indexOf(statt), 1, s);
  } else seiten.push(s);
  seitenZeigen();
}

function seitenZeigen() {
  entwurf.sichern(seiten.map(({ jpeg, w, h }) => ({ jpeg, w, h })))
    .catch(() => melden('Der Zwischenstand konnte nicht gesichert werden. Ist der Handyspeicher voll?'));
  $('seiten').replaceChildren(...seiten.map((s, i) => {
    const d = document.createElement('div');
    d.className = 'seite';
    const img = document.createElement('img');
    img.src = s.url;
    img.alt = `Seite ${i + 1}`;
    const leiste = document.createElement('div');
    const knopf = (text, label, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.setAttribute('aria-label', `Seite ${i + 1} ${label}`);
      b.addEventListener('click', fn);
      leiste.append(b);
      return b;
    };
    knopf('◀', 'nach vorne', () => { seiten.splice(i - 1, 0, ...seiten.splice(i, 1)); seitenZeigen(); auswerten(); }).disabled = i === 0;
    knopf('↻', 'drehen', async (e) => {
      e.target.disabled = true;
      await seiteDazu(drehen(await fotoLaden(new Blob([s.jpeg], { type: 'image/jpeg' }))), s);
      auswerten();
    });
    knopf('✕', 'löschen', () => {
      if (!confirm(`Seite ${i + 1} löschen?`)) return;
      URL.revokeObjectURL(s.url);
      seiten.splice(i, 1);
      if (seiten.length) { seitenZeigen(); auswerten(); } else verwerfen();
    });
    d.append(img, leiste);
    return d;
  }));
}

// ---------- Vorschlag und Angaben ----------
function dokuZuruecksetzen() {
  gewaehlt = null;
  person = null;
  angefasst = new Set();
  akt = vorwahl();
  if (akt) angefasst.add('akt');
  $('akt-doku-neu').hidden = true;
  aktenZeigen();
  $('absender').value = '';
  $('titel').value = '';
  for (const f of ['adresse-absender', 'merkmale', 'notiz']) $(f).value = '';
  $('datum').value = heuteIso();
  $('doku-fehler').textContent = '';
  $('neu-box').hidden = true;
  personenZeigen();
  $('absender-liste').replaceChildren(...Object.keys(bekannte).filter(lesbarerName).sort().map((a) => new Option(a)));
  kategorienZeigen();
}

function chip(text, fn, gedrueckt) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.addEventListener('click', fn);
  if (gedrueckt !== undefined) b.setAttribute('aria-pressed', String(gedrueckt));
  return b;
}

function personenZeigen() {
  $('personen').replaceChildren(...personen.map((p) => chip(p, () => {
    person = p; angefasst.add('person'); personenZeigen();
  }, p === person)));
}

function kategorienZeigen() {
  $('kategorien').replaceChildren(
    ...kategorien.map((k) => chip(k, () => {
      gewaehlt = k; angefasst.add('kategorie'); kategorienZeigen();
    }, k === gewaehlt)),
    chip('+ Neue', () => { $('neu-box').hidden = false; $('neu-name').focus(); }),
  );
}

const sauber = (s) => s.replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');

// ---------- Akten ----------
const NEUER_AKT = 'neu:'; // Doppelpunkt kommt in keinem Aktnamen vor

/** Auf der Startseite gewählter Akt. Verfällt nach 12 Stunden, damit später nichts falsch landet. */
function vorwahl() {
  const v = merk.lesen('akt-vorwahl', null);
  return v && Date.now() - v.seit < 12 * 3600000 && akten?.includes(v.akt) ? v.akt : '';
}

function aktenZeigen() {
  for (const [wo, leer, wert] of [['start', 'Automatisch vorschlagen', vorwahl()], ['doku', 'Kein Akt', akt]]) {
    $(`akt-${wo}-feld`).hidden = !akten;
    if (!$(`akt-${wo}-neu`).hidden) continue; // gerade wird ein Name eingetippt
    const wahl = $(`akt-${wo}`);
    wahl.replaceChildren(new Option(leer, ''), ...(akten ?? []).map((a) => new Option(a)), new Option('+ Neuer Akt …', NEUER_AKT));
    wahl.value = wert;
  }
}

/** Legt den Akt an, wenn es ihn noch nicht gibt; liefert seinen Namen. */
function aktAnlegen(eingabe) {
  const n = sauber(eingabe).slice(0, 40).trim();
  if (!n) return null;
  if (!kennt(akten, n)) { neueAkten.push(n); aktenUebernehmen(akten); }
  return akten.find((a) => a.toLowerCase() === n.toLowerCase());
}

for (const wo of ['start', 'doku']) {
  const [wahl, neu, name] = ['', '-neu', '-name'].map((e) => $(`akt-${wo}${e}`));
  const setzen = (a) => {
    neu.hidden = true;
    if (wo === 'start') merk.sichern('akt-vorwahl', a ? { akt: a, seit: Date.now() } : null);
    else { akt = a; angefasst.add('akt'); }
    aktenZeigen();
  };
  const anlegen = () => {
    const a = aktAnlegen(name.value);
    if (!a) return;
    name.value = '';
    setzen(a);
  };
  wahl.addEventListener('change', () => {
    if (wahl.value !== NEUER_AKT) return setzen(wahl.value);
    neu.hidden = false;
    name.focus();
  });
  name.addEventListener('change', anlegen); // auch beim Weitertippen ohne „Anlegen“
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); anlegen(); } });
  $(`akt-${wo}-ok`).addEventListener('click', anlegen);
}

// Am iPhone bleibt das Textfeld aktiv, wenn man einen Knopf antippt: Eingabe dann abschließen.
document.addEventListener('pointerdown', (e) => {
  const f = document.activeElement;
  if (/^akt-.*-name$/.test(f?.id) && e.target !== f) f.blur();
}, true);

function kategorieAnlegen(eingabe) {
  const name = sauber(eingabe).slice(0, 40).trim();
  if (!name) return null;
  if (!kennt(kategorien, name)) {
    neueKategorien.push(name);
    kategorienUebernehmen(kategorien);
    // Ohne Internet wird sie mit dem Dokument angelegt.
    api('kategorie', { name }).catch(() => {});
  }
  return kategorien.find((k) => k.toLowerCase() === name.toLowerCase());
}

function neueKategorie() {
  const k = kategorieAnlegen($('neu-name').value);
  if (!k) return;
  gewaehlt = k;
  angefasst.add('kategorie');
  $('neu-name').value = '';
  $('neu-box').hidden = true;
  kategorienZeigen();
}
$('b-neu-ok').addEventListener('click', neueKategorie);
$('neu-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); neueKategorie(); } });
for (const f of ['absender', 'titel', 'datum', 'adresse-absender', 'merkmale']) $(f).addEventListener('input', () => angefasst.add(f));

beiFortschritt((t) => { if (wartet) $('lesen').textContent = t; stapel.fortschritt(t); });
$('b-erneut').addEventListener('click', () => {
  seiten.filter((s) => s.fehler).forEach(textLesen);
  auswerten();
});

const vorschlagFuer = (text) => vorschlagen(text, { akten: akten ?? [], kategorien, personen, gemeinsam, absender: bekannte });

let wartet = false; // Fortschritt nur zeigen, solange auf den Text gewartet wird
async function auswerten() {
  const meiner = ++lauf;
  wartet = true;
  $('b-erneut').hidden = true;
  $('erkannt-box').hidden = true;
  $('lesen').textContent = 'Text wird gelesen …';
  const texte = await Promise.all(seiten.map((s) => s.text));
  if (meiner !== lauf) return;
  wartet = false;
  $('b-erneut').hidden = !texte.includes(null);
  $('erkannt').textContent = texte.map((t) => t ?? '').join('\n\n').trim() || '(nichts erkannt)';
  $('erkannt-box').hidden = false;
  if (texte.every((t) => t === null)) {
    $('lesen').textContent = `Der Text konnte nicht gelesen werden. Du kannst die Angaben selbst ausfüllen. Grund: ${seiten.find((s) => s.fehler)?.fehler}`;
    return;
  }
  const v = vorschlagFuer(texte.filter(Boolean).join('\n'));
  if (!angefasst.has('person')) { person = v.person; personenZeigen(); }
  if (!angefasst.has('kategorie')) { gewaehlt = v.kategorie; kategorienZeigen(); }
  if (!angefasst.has('akt')) { akt = v.akt; aktenZeigen(); }
  if (!angefasst.has('absender')) $('absender').value = v.absender;
  if (!angefasst.has('adresse-absender')) $('adresse-absender').value = v.adresse;
  if (!angefasst.has('merkmale')) $('merkmale').value = v.merkmale;
  if (!angefasst.has('titel')) $('titel').value = v.titel;
  if (!angefasst.has('datum')) $('datum').value = v.datum ?? (v.urkunde ? '' : heuteIso());
  const erkannt = [v.person, v.kategorie, v.akt && akt === v.akt && `Akt ${v.akt}`].filter(Boolean).join(', ');
  const fehlt = [!person && 'die Person', !gewaehlt && 'die Kategorie'].filter(Boolean).join(' und ');
  $('lesen').textContent = [
    erkannt && `Vorschlag: ${erkannt}${v.gelernt ? ' (Kategorie wie zuletzt bei diesem Absender)' : ''}.`,
    angefasst.has('datum') || v.datum ? ''
      : v.urkunde ? 'Das Datum ist nicht sicher lesbar, bitte trage es ein.' : 'Kein Datum gefunden, deshalb steht das heutige da.',
    fehlt ? `Bitte wähle noch ${fehlt}.` : 'Bitte prüfen.',
  ].filter(Boolean).join(' ');
}

async function verwerfen() {
  lauf++;
  seiten.forEach((s) => URL.revokeObjectURL(s.url));
  seiten = [];
  await entwurf.leeren();
  zeige('start');
}
$('b-abbrechen').addEventListener('click', () => { if (confirm('Dokument mit allen Seiten verwerfen?')) verwerfen(); });

const neueId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function einreihen(meta, pdf) {
  await warteschlange.dazu({ id: neueId(), meta, pdf });
  if (!meta.absender) return;
  bekannte[meta.absender] = { kategorie: meta.kategorie, person: meta.person, adresse: meta.adresse, akt: meta.akt };
  merk.sichern('absender', bekannte);
}

$('f-doku').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!person) { $('doku-fehler').textContent = 'Bitte wähle, für wen das Dokument ist.'; return; }
  if (!gewaehlt) { $('doku-fehler').textContent = 'Bitte wähle eine Kategorie.'; return; }
  wartet = false;
  const knopf = e.submitter ?? $('f-doku').querySelector('.haupt');
  knopf.disabled = true;
  try {
    // Alles festhalten, bevor gewartet wird: der Vorschlag darf nichts mehr ändern.
    lauf++;
    const meta = {
      person, kategorie: gewaehlt, akt, datum: $('datum').value,
      absender: $('absender').value.trim(), titel: $('titel').value.trim(), seiten: seiten.length,
      adresse: $('adresse-absender').value.trim(), merkmale: $('merkmale').value.trim(), notiz: $('notiz').value.trim(),
    };
    const pdf = pdfBauen(seiten).buffer;
    if (pdf.byteLength > MAX_PDF) {
      $('doku-fehler').textContent = 'Das Dokument ist zu groß. Bitte teile es auf und lösche einige Seiten.';
      return;
    }
    $('lesen').textContent = 'Dokument wird fertiggestellt …';
    // Höchstens kurz auf den Text warten: Ablegen muss immer möglich sein.
    const spaetestens = new Promise((ok) => { setTimeout(ok, 10000, null); });
    meta.text = (await Promise.all(seiten.map((s) => Promise.race([s.text, spaetestens])))).filter(Boolean).join('\n\n');
    await einreihen(meta, pdf);
    await verwerfen();
    await listen();
    melden('Dokument gespeichert');
    abgleichen();
  } catch (f) {
    $('doku-fehler').textContent = `Speichern fehlgeschlagen: ${f.message}`;
  } finally {
    knopf.disabled = false;
  }
});

// ---------- Dateien am PC ----------
const stapel = stapelEinrichten({
  listen: () => ({ personen, kategorien, akten }),
  vorwahl,
  vorschlagen: vorschlagFuer,
  ablegen: einreihen,
  kategorieAnlegen,
  aktAnlegen,
  zeige: (name) => {
    zeige(name);
    $('absender-liste').replaceChildren(...Object.keys(bekannte).filter(lesbarerName).sort().map((a) => new Option(a)));
  },
  offen: () => Boolean(zugang) && !(($('s-start').hidden) && $('s-stapel').hidden),
  melden,
  uebertragen: () => { listen(); abgleichen(); },
  maxPdf: MAX_PDF,
});

// ---------- Start ----------
if (navigator.serviceWorker) {
  // Neue Fassung geladen: gleich übernehmen, aber nie mitten in einem Dokument.
  let ersteEinrichtung = !navigator.serviceWorker.controller; // das ist noch kein Update
  let neu = false;
  const uebernehmen = () => {
    if (neu && !$('s-start').hidden && !seiten.length && !foto) location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (ersteEinrichtung) { ersteEinrichtung = false; return; }
    neu = true;
    uebernehmen();
  });
  setInterval(uebernehmen, 3000);
}

async function offlineVorbereiten() {
  if (!('serviceWorker' in navigator)) {
    $('offline-info').textContent = 'Dieser Browser unterstützt den Betrieb ohne Internet nicht.';
    return;
  }
  try {
    const eintrag = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    // Handys öffnen die App oft nur wieder, statt sie neu zu laden: dann selbst nach Updates sehen.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) eintrag.update().catch(() => {}); });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
    }
    await navigator.storage?.persist?.();
    await bereitmachen(); // lädt die Texterkennung in den Offline-Speicher
    $('offline-info').textContent = 'Bereit: Die App funktioniert auch ohne Internet.';
  } catch {
    $('offline-info').textContent = 'Der Offline-Betrieb ist noch nicht eingerichtet. Öffne die App noch einmal mit Internetverbindung.';
  }
}

aktenZeigen();
zeige(zugang ? 'start' : 'koppeln');
await listen();
const rest = await entwurf.laden();
if (zugang && rest?.length) {
  dokuZuruecksetzen();
  seiten = rest.map(seiteAus);
  seitenZeigen();
  zeige('doku');
  auswerten();
  melden('Dein angefangenes Dokument ist noch da.');
}
offlineVorbereiten();
abgleichen();
addEventListener('online', abgleichen);
document.addEventListener('visibilitychange', () => { if (!document.hidden) abgleichen(); });
setInterval(() => { if (!document.hidden) abgleichen(); }, 30000);
