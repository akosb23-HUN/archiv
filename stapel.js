// Mehrere Dateien am PC hineinziehen: jede Datei wird ein Dokument mit eigenem Vorschlag.
import { fotoLaden, alsJpeg, drehen, pdfBauen } from './bild.js';
import { lesen } from './texterkennung.js';
import { pdfText } from './pdflesen.js';
import { nameAlsTitel } from './ordnen.js';

const $ = (id) => document.getElementById(id);
const BILDER = ['image/jpeg', 'image/png', 'image/webp', 'image/bmp', 'image/gif'];
const NEU = 'neu:'; // Doppelpunkt kommt in keinem Namen vor

/** Dateien und ganze Ordner aus dem Hineinziehen holen. */
async function dateienAus(transfer) {
  const eintraege = [...transfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!eintraege.length) return [...transfer.files];
  const alle = [];
  const gehen = async (e) => {
    if (e.isFile) { alle.push(await new Promise((ok, nein) => { e.file(ok, nein); })); return; }
    const leser = e.createReader();
    for (;;) { // liefert höchstens 100 auf einmal
      const teil = await new Promise((ok, nein) => { leser.readEntries(ok, nein); });
      if (!teil.length) return;
      for (const t of teil) await gehen(t);
    }
  };
  for (const e of eintraege) await gehen(e);
  return alle;
}

/**
 * app: { listen(), vorwahl(), vorschlagen(text), ablegen(meta, pdf), kategorieAnlegen(name), aktAnlegen(name),
 *        zeige(name), offen(), melden(text), maxPdf }
 */
export function stapelEinrichten(app) {
  let stapel = [];
  let arbeitet = false;
  let legtAb = false;

  const fertig = (d) => !d.liest && !d.ungeeignet && d.person && d.kategorie && d.datum;

  function uebersicht() {
    const bereit = stapel.filter(fertig).length;
    const liest = stapel.filter((d) => d.liest).length;
    $('stapel-stand').textContent = liest
      ? `${stapel.length - liest} von ${stapel.length} gelesen …`
      : `${stapel.length === 1 ? '1 Dokument' : `${stapel.length} Dokumente`} gelesen. Bitte kurz prüfen, dann ablegen.`;
    $('b-stapel-ablegen').textContent = bereit === 1 ? '1 Dokument ablegen' : `${bereit} Dokumente ablegen`;
    $('b-stapel-ablegen').disabled = !bereit || legtAb;
  }

  function auswahl(wahl, leer, werte, wert, neu) {
    wahl.replaceChildren(new Option(leer, ''), ...werte.map((w) => new Option(w)), ...(neu ? [new Option(neu, NEU)] : []));
    wahl.value = wert ?? '';
  }

  function listenFuellen() {
    const { personen, kategorien, akten } = app.listen();
    for (const d of stapel) {
      auswahl(d.feld.person, 'Bitte wählen', personen, d.person);
      auswahl(d.feld.kategorie, 'Bitte wählen', kategorien, d.kategorie, '+ Neue Kategorie …');
      auswahl(d.feld.akt, 'Kein Akt', akten ?? [], d.akt, '+ Neuer Akt …');
      d.feld.akt.closest('label').hidden = !akten;
    }
    auswahl($('alle-person'), 'Wie vorgeschlagen', personen, '');
    auswahl($('alle-akt'), 'Wie vorgeschlagen', akten ?? [], '', '+ Neuer Akt …');
    $('alle-akt').closest('label').hidden = !akten;
  }

  /** Fragt bei "+ Neu" nach dem Namen; null = abgebrochen. */
  function gewaehlt(wahl, frage, anlegen) {
    if (wahl.value !== NEU) return wahl.value;
    const name = prompt(frage)?.trim();
    return (name && anlegen(name)) || null;
  }

  function zustand(d) {
    d.karte.classList.toggle('unfertig', !d.liest && !fertig(d));
    d.karte.classList.toggle('ungeeignet', Boolean(d.ungeeignet));
    d.karte.setAttribute('aria-busy', String(d.liest));
    const fehlt = [!d.person && 'Person', !d.kategorie && 'Kategorie', !d.datum && 'Datum'].filter(Boolean);
    d.feld.stand.textContent = d.ungeeignet
      ?? (d.liest ? 'Wartet auf das Lesen …' : [d.hinweis, fehlt.length ? `Fehlt noch: ${fehlt.join(', ')}` : 'Bereit'].filter(Boolean).join(' '));
    uebersicht();
  }

  function werteZeigen(d) {
    for (const f of ['person', 'kategorie', 'akt', 'absender', 'titel', 'datum', 'adresse', 'merkmale', 'notiz']) d.feld[f].value = d[f] ?? '';
    zustand(d);
  }

  function karteBauen(d) {
    const k = $('stapel-vorlage').content.firstElementChild.cloneNode(true);
    d.karte = k;
    d.feld = Object.fromEntries([...k.querySelectorAll('[data-f]')].map((e) => [e.dataset.f, e]));
    d.feld.name.textContent = d.datei.name;
    for (const f of ['absender', 'titel', 'datum', 'adresse', 'merkmale', 'notiz']) {
      d.feld[f].addEventListener('input', () => { d[f] = d.feld[f].value; d.angefasst.add(f); zustand(d); });
    }
    const waehlbar = {
      person: [], kategorie: ['Name der neuen Kategorie', app.kategorieAnlegen], akt: ['Name des neuen Akts', app.aktAnlegen],
    };
    for (const [f, [frage, anlegen]] of Object.entries(waehlbar)) {
      d.feld[f].addEventListener('change', () => {
        const w = gewaehlt(d.feld[f], frage, anlegen);
        if (w !== null) { d[f] = w; d.angefasst.add(f); }
        if (anlegen) listenFuellen();
        werteZeigen(d);
      });
    }
    d.feld.ansehen.addEventListener('click', () => {
      const url = URL.createObjectURL(d.pdf ?? d.datei);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
    d.feld.weg.addEventListener('click', () => entfernen(d));
    $('stapel').append(k);
  }

  function entfernen(d) {
    stapel = stapel.filter((x) => x !== d);
    d.karte.remove();
    if (stapel.length) uebersicht(); else app.zeige('start');
  }

  async function auslesen(d) {
    const kopf = new TextDecoder('latin1').decode(await d.datei.slice(0, 5).arrayBuffer());
    if (kopf === '%PDF-') {
      d.pdf = new Blob([d.datei], { type: 'application/pdf' }); // das Original bleibt unverändert
      if (d.pdf.size > app.maxPdf) { d.ungeeignet = 'Die Datei ist zu groß (höchstens 34 MB).'; return ''; }
      return pdfText(await d.datei.arrayBuffer());
    }
    if (!BILDER.includes(d.datei.type)) { d.ungeeignet = 'Diese Datei ist kein lesbares PDF oder Bild.'; return ''; }
    let c;
    try { c = await fotoLaden(d.datei, 2800); } catch { d.ungeeignet = 'Dieses Bild konnte nicht geöffnet werden.'; return ''; }
    const x = c.getContext('2d');
    x.globalCompositeOperation = 'destination-over'; // durchsichtige Stellen weiß statt schwarz
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    const alsPdf = async () => {
      d.pdf = new Blob([pdfBauen([{ jpeg: await (await alsJpeg(c)).arrayBuffer(), w: c.width, h: c.height }])], { type: 'application/pdf' });
    };
    await alsPdf();
    const { text, viertel } = await lesen(await (await alsJpeg(c, 0.9)).arrayBuffer());
    if (viertel) {
      for (let i = 0; i < viertel; i++) c = drehen(c);
      await alsPdf();
    }
    return text;
  }

  async function arbeiten() {
    if (arbeitet) return;
    arbeitet = true;
    try {
      for (let d; (d = stapel.find((x) => x.liest));) {
        d.feld.stand.textContent = 'Wird gelesen …';
        try {
          d.text = await auslesen(d);
        } catch (e) {
          d.hinweis = e?.name === 'PasswordException'
            ? 'Das PDF ist mit einem Passwort geschützt, bitte selbst ausfüllen.'
            : 'Der Text konnte nicht gelesen werden, bitte selbst ausfüllen.';
        }
        d.liest = false;
        if (!d.ungeeignet) {
          const v = app.vorschlagen(d.text);
          v.titel ||= nameAlsTitel(d.datei.name);
          for (const f of ['person', 'kategorie', 'akt', 'absender', 'titel', 'datum', 'adresse', 'merkmale']) {
            if (!d.angefasst.has(f)) d[f] = v[f] ?? '';
          }
        }
        werteZeigen(d);
      }
    } finally {
      arbeitet = false;
    }
  }

  function dazu(dateien) {
    const neue = dateien.filter((f) => !/^(\.|desktop\.ini$|thumbs\.db$|~\$)/i.test(f.name));
    if (!neue.length) return;
    const akt = app.vorwahl();
    for (const datei of neue) {
      const d = { datei, liest: true, text: '', akt, angefasst: new Set(akt ? ['akt'] : []) };
      stapel.push(d);
      karteBauen(d);
    }
    listenFuellen();
    stapel.forEach(zustand);
    app.zeige('stapel');
    arbeiten();
  }

  for (const [id, f] of [['alle-person', 'person'], ['alle-akt', 'akt']]) {
    $(id).addEventListener('change', () => {
      const w = gewaehlt($(id), 'Name des neuen Akts', app.aktAnlegen);
      if (w) for (const d of stapel) { d[f] = w; d.angefasst.add(f); }
      listenFuellen();
      if (w) $(id).value = w;
      stapel.forEach(zustand);
    });
  }

  $('b-stapel-ablegen').addEventListener('click', async () => {
    legtAb = true;
    uebersicht();
    let zahl = 0;
    try {
      for (const d of stapel.filter(fertig)) {
        const t = (s) => (s ?? '').trim();
        await app.ablegen({
          person: d.person, kategorie: d.kategorie, akt: d.akt ?? '', datum: d.datum, absender: t(d.absender), titel: t(d.titel),
          seiten: 1, adresse: t(d.adresse), merkmale: t(d.merkmale), notiz: t(d.notiz), text: d.text,
        }, d.pdf);
        zahl++;
        entfernen(d);
      }
      app.melden(zahl === 1 ? '1 Dokument gespeichert' : `${zahl} Dokumente gespeichert`);
    } catch (e) {
      app.melden(`Speichern fehlgeschlagen: ${e.message}`);
    } finally {
      legtAb = false;
      if (stapel.length) uebersicht();
      app.uebertragen();
    }
  });
  $('b-stapel-weg').addEventListener('click', () => {
    if (!confirm('Liste leeren? Die Dateien auf dem PC bleiben, wo sie sind.')) return;
    stapel = [];
    $('stapel').replaceChildren();
    app.zeige('start');
  });

  for (const id of ['b-dateien', 'b-stapel-mehr']) $(id).addEventListener('click', () => $('i-dateien').click());
  $('i-dateien').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; dazu(f); });

  // Überall auf der Seite loslassen; nie die Datei im Browser öffnen.
  const mitDateien = (e) => e.dataTransfer?.types.includes('Files');
  addEventListener('dragover', (e) => {
    if (!mitDateien(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = app.offen() ? 'copy' : 'none';
    document.body.classList.toggle('zieht', app.offen());
  });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('zieht'); });
  addEventListener('drop', async (e) => {
    if (!mitDateien(e)) return;
    e.preventDefault();
    document.body.classList.remove('zieht');
    if (!app.offen()) return;
    try { dazu(await dateienAus(e.dataTransfer)); } catch { app.melden('Diese Dateien konnten nicht geöffnet werden.'); }
  });
  addEventListener('beforeunload', (e) => { if (stapel.length) e.preventDefault(); });

  return {
    offen: () => stapel.length > 0,
    listenFuellen: () => { if (stapel.length) listenFuellen(); },
    fortschritt(t) {
      const d = arbeitet && stapel.find((x) => x.liest);
      if (d) d.feld.stand.textContent = t;
    },
  };
}
