// Konto-Übersicht (Dashboard): Gruß, drei Kennzahlen, nächste Schritte, Cloud-Backup,
// letzte Rechnungen und Umzug. Zahlen aus GET /api/dashboard (server/dashboard/README.md).
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { ich, backupSlot } from './navigation.js';
import {
  planName, gruss, monatsName, summenText, nurEuroCent, rechnungenText, statusSatz,
  zeilenStatus, zeilenZiel, naechsteSchritte, backupTexte, datumText, ohneSchritteText,
} from './dashboard-logik.js';
import { einblendenFolge, zaehleHoch } from './bewegung.js';
import { zeigeFehler as zeigeFehlerBox, versteckeFehler, freundlicherFehler } from './zustaende.js';
import { zeigeEinrichtung } from './einrichtung-karte.js';

const $ = (id) => document.getElementById(id);
const PREISE_URL = 'https://saldwell.de/preise/';

function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

/** SVG-Symbol (Strichzeichnung) aus Pfaden, wie die übrigen Konto-Ikonen. */
function ikon(pfade, klasse = 'k-ikon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', klasse);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of pfade) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

const IKONEN = {
  email: ['M4 4h16v16H4z', 'm4 7 8 6 8-6'],
  ueberfaellig: ['M12 8v4l3 2', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  ungesendet: ['m22 2-7 20-4-9-9-4Z', 'M22 2 11 13'],
  entwuerfe: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'],
  angebote: ['M14 3H6v18h12V7Z', 'M14 3v4h4', 'M9 13h6M9 17h4'],
  backup: ['M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.5 13 3.5 3.5 0 0 0 6 19Z'],
  fertig: ['M20 6 9 17l-5-5'],
};

const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

function zurAnmeldung() {
  location.replace('/konto/anmelden.html?weiter=/konto/');
}

/** Fehler mit „Nochmal versuchen“ (gemeinsames Muster aus zustaende.js). */
function zeigeFehler(text, nochmal = () => location.reload()) {
  zeigeFehlerBox($('fehler'), { text, nochmal });
}

/** Bereiche, die nur mit geladenen Zahlen Sinn ergeben: bei einem Fehler weg statt endloser Platzhalter. */
const DATEN_BEREICHE = ['kacheln', 'schritte-karte', 'nutzung-karte', 'rechnungen-karte'];
function zeigeDatenBereiche(an) {
  for (const id of DATEN_BEREICHE) $(id).classList.toggle('d-weg', !an);
  document.querySelector('.d-spalten')?.classList.toggle('d-weg', !an);
}

// ---------- Bestätigung ----------
$('erneut-senden').addEventListener('click', async () => {
  const knopf = $('erneut-senden');
  const meldung = $('erneut-meldung');
  knopf.setAttribute('aria-busy', 'true');
  knopf.disabled = true;
  try {
    await api('POST', '/api/konto/bestaetigung-erneut');
    meldung.textContent = 'Wir haben dir eine neue Bestätigungsmail geschickt. Schau auch im Spam-Ordner nach.';
  } catch (err) {
    meldung.textContent = err instanceof ApiFehler && err.status === 429
      ? 'Du hast gerade erst eine Mail angefordert. Bitte warte ein paar Minuten.'
      : 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.';
    knopf.disabled = false;
  } finally {
    knopf.removeAttribute('aria-busy');
  }
});

// ---------- Kennzahlen ----------
const EURO = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

function zeigeKachel(name, wert) {
  const betrag = $(`${name}-betrag`);
  const endText = summenText(wert?.summen);
  const cent = nurEuroCent(wert?.summen);
  // Nur reine Euro-Beträge zählen hoch (gemeinsames zaehleHoch, ganze Cent); der Endtext ist exakt summenText
  if (cent == null || cent === 0) { betrag.dataset.cent = '0'; betrag.textContent = endText; return zeigeAnzahl(name, wert); }
  if (betrag.firstElementChild) betrag.replaceChildren(); // Platzhalter weg, Höhe hält min-height
  zaehleHoch(betrag, cent, (c) => (c === cent ? endText : EURO.format(c / 100)));
  zeigeAnzahl(name, wert);
}

function zeigeAnzahl(name, wert) {
  $(`${name}-anzahl`).textContent = rechnungenText(wert?.anzahl);
}

function zeigeKennzahlen(d) {
  const k = d.kennzahlen ?? {};
  zeigeKachel('offen', k.offen);
  zeigeKachel('ueberfaellig', k.ueberfaellig);
  zeigeKachel('bezahlt', k.bezahltMonat);
  const monat = monatsName(d.monat);
  if (monat) $('bezahlt-titel').textContent = `Bezahlt im ${monat}`;
  // Nur "Überfällig" bekommt Farbe, und nur über 0
  $('kachel-ueberfaellig').classList.toggle('ist-warnung', (Number(k.ueberfaellig?.anzahl) || 0) > 0);
  if (!$('kacheln').classList.contains('ist-geladen')) einblendenFolge($('kacheln'));
  $('kacheln').classList.add('ist-geladen');
}

// ---------- Nächste Schritte ----------
function zeigeSchritte(d, optionen) {
  const schritte = naechsteSchritte(d, optionen);
  const liste = $('schritte');
  // Ganz neu (noch keine Rechnung) oder unbestätigt: Einrichtung bzw. Bestätigungskasten sagen schon,
  // was zu tun ist. Keine dritte Karte mit demselben Hinweis.
  const neu = !(Array.isArray(d?.letzte) && d.letzte.length);
  $('schritte-karte').hidden = !optionen.emailBestaetigt || (neu && !schritte.length);
  if (!schritte.length) {
    const ueber = (Number(d?.kennzahlen?.ueberfaellig?.anzahl) || 0) > 0;
    liste.replaceChildren(el('li', { klasse: ueber ? 'd-schritt' : 'd-schritt d-schritt--fertig' }, [
      el('span', { klasse: ueber ? 'd-schritt-ikon d-schritt-ikon--ueberfaellig' : 'd-schritt-ikon' }, [ikon(ueber ? IKONEN.ueberfaellig : IKONEN.fertig)]),
      el('span', { klasse: 'd-schritt-text', text: ohneSchritteText(d, optionen) }),
    ]));
    return;
  }
  liste.replaceChildren(...schritte.map((s) => {
    const link = el('a', { klasse: 'd-schritt', href: s.href }, [
      el('span', { klasse: `d-schritt-ikon d-schritt-ikon--${s.key}` }, [ikon(IKONEN[s.key] ?? IKONEN.fertig)]),
      el('span', { klasse: 'd-schritt-text', text: s.text }),
      el('span', { klasse: 'd-schritt-link', text: s.link }),
    ]);
    if (/^https:/.test(s.href)) { link.target = '_blank'; link.rel = 'noopener'; }
    if (s.schreibt) link.setAttribute('data-schreibt', '');
    return el('li', {}, [link]);
  }));
  einblendenFolge(liste);
}

// ---------- Backup ----------
function zeigeBackup(d, nurLesen) {
  const t = backupTexte(d.backup, d.naechsterReset);
  $('nutzung-text').textContent = t.titel;
  const balken = $('nutzung-balken');
  balken.setAttribute('aria-valuemax', String(t.grenze));
  balken.setAttribute('aria-valuenow', String(t.genutzt));
  balken.classList.toggle('ist-voll', t.voll);
  // Breite erst im nächsten Bild setzen, damit der Balken sichtbar wächst
  requestAnimationFrame(() => { $('nutzung-fuellung').style.width = `${t.prozent}%`; });
  $('nutzung-hinweis').textContent = t.hinweis;
  $('nutzung-gesichert').textContent = t.gesichert;
  $('nutzung-gesichert').hidden = !t.gesichert;

  // Upgrade nur ab 80 % und nie für Steuerberater; nachrangig zu "Neue Rechnung"
  const box = $('upgrade');
  if (t.upgrade && t.prozent >= 80 && !nurLesen) {
    box.replaceChildren(
      el('p', { text: `Mit ${t.upgrade.name} sicherst du bis zu ${zahl(t.upgrade.grenze)} Rechnungen im Monat.` }),
      el('a', { klasse: 'k-knopf k-knopf--zweit k-knopf--klein', href: PREISE_URL, rel: 'noopener', target: '_blank', text: `${t.upgrade.name} ansehen` }),
    );
    box.hidden = false;
  } else {
    box.hidden = true;
  }

  // Kleine Anzeige unten in der Navigation (am Handy oben im Mehr-Blatt)
  try {
    const slot = backupSlot();
    const mini = el('span', { klasse: 'd-mini-balken' }, [el('span', { klasse: 'd-mini-fuellung', style: `width:${t.prozent}%` })]);
    slot.replaceChildren(el('a', { klasse: 'd-mini', href: '/konto/archiv.html' }, [
      el('span', { klasse: 'd-mini-titel', text: 'Cloud-Backup' }),
      el('span', { klasse: 'd-mini-zahl', text: `${zahl(t.genutzt)} von ${zahl(t.grenze)} diesen Monat` }),
      mini,
    ]));
    slot.hidden = false;
  } catch { /* ohne Navigation weiter */ }
}

// ---------- Letzte Rechnungen ----------
function zeigeLetzte(liste) {
  const ul = $('rechnungen-liste');
  if (!liste.length) {
    ul.replaceChildren();
    ul.hidden = true;
    $('rechnungen-leer').hidden = false;
    return;
  }
  $('rechnungen-leer').hidden = true;
  ul.hidden = false;
  ul.replaceChildren(...liste.map((r) => {
    const status = zeilenStatus(r);
    const ziel = zeilenZiel(r);
    const datum = r.status === 'erstellt' && r.dueDate ? `fällig ${datumText(r.dueDate)}` : datumText(r.issueDate);
    const a = el('a', { klasse: 'd-zeile', href: ziel.href }, [
      el('span', { klasse: 'd-zeile-links' }, [
        el('span', { klasse: 'd-zeile-kunde', text: r.customerName || 'Kein Kunde' }),
        el('span', { klasse: 'd-zeile-unter', text: [r.number || 'ohne Nummer', datum].filter(Boolean).join(' · ') }),
      ]),
      el('span', { klasse: 'd-zeile-rechts' }, [
        el('span', { klasse: 'd-zeile-betrag', text: r.totalGrossCents == null ? '' : summenText({ [r.currency || 'EUR']: r.totalGrossCents }) }),
        el('span', { klasse: `k-chip k-chip--${status.art}`, text: status.text }),
      ]),
    ]);
    // Kein aria-label: der Name kommt aus dem sichtbaren Text (Kunde, Nummer, Datum, Betrag, Status), WCAG 2.5.3
    if (ziel.schreibt) a.setAttribute('data-schreibt', '');
    return el('li', {}, [a]);
  }));
  einblendenFolge(ul);
}

// ---------- Laden ----------
let optionen = { emailBestaetigt: true, nurLesen: false };

async function ladeDashboard() {
  try {
    const d = await api('GET', '/api/dashboard');
    versteckeFehler($('fehler'));
    zeigeDatenBereiche(true);
    $('d-satz').textContent = statusSatz(d, optionen);
    zeigeKennzahlen(d);
    zeigeSchritte(d, optionen);
    zeigeBackup(d, optionen.nurLesen);
    zeigeLetzte(Array.isArray(d.letzte) ? d.letzte : []);
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(); return; }
    $('d-satz').textContent = '';
    zeigeDatenBereiche(false);
    zeigeFehler(freundlicherFehler(err, 'Die Übersicht konnte gerade nicht geladen werden.'), ladeDashboard);
  }
}

/** Ohne bestätigte E-Mail gibt es keine Cloud-Zahlen: ruhiger Zustand statt Skeletten. */
function zeigeUnbestaetigt() {
  $('bestaetigen').hidden = false;
  $('d-satz').textContent = 'Fast geschafft. Bestätige deine E-Mail-Adresse, dann sichert die Cloud deine Rechnungen.';
  for (const name of ['offen', 'ueberfaellig', 'bezahlt']) {
    $(`${name}-betrag`).textContent = summenText({});
    $(`${name}-anzahl`).textContent = rechnungenText(0);
  }
  zeigeSchritte({}, { ...optionen, emailBestaetigt: false });
  $('nutzung-karte').hidden = true;
  zeigeLetzte([]);
}

/** Einrichtungs-Karte des Onboardings (konto/js/einrichtung-karte.js). */
async function zeigeEinrichtungKarte(konto) {
  try {
    await zeigeEinrichtung($('einrichtung'), konto);
  } catch { /* Karte ist optional */ }
}

// ---------- Umzug ----------
function meldungsBox(art, text) {
  return el('p', { klasse: `k-${art}`, text });
}

function zahlenListe(paare) {
  return el('dl', { klasse: 'u-zahlen' }, paare.flatMap(([titel, wert]) => [el('dt', { text: titel }), el('dd', { text: wert })]));
}

function fehlerListe(fehler) {
  if (!Array.isArray(fehler) || !fehler.length) return null;
  const teile = fehler.slice(0, 8).map((f) => el('li', { text: `${f.zeile ? `Zeile ${f.zeile}: ` : ''}${f.grund ?? f.text ?? 'nicht lesbar'}` }));
  const box = el('div', { klasse: 'u-fehlerliste' }, [
    el('p', { klasse: 'k-klein', text: `${zahl(fehler.length)} ${fehler.length === 1 ? 'Zeile wird' : 'Zeilen werden'} übersprungen:` }),
    el('ul', {}, teile),
  ]);
  return box;
}

function knopfReihe(bestaetigen, abbrechen) {
  return el('div', { klasse: 'k-aktionen' }, [bestaetigen, abbrechen]);
}

function knopf(text, klasse = 'k-knopf k-knopf--klein') {
  return el('button', { type: 'button', klasse, text });
}

/** Liest eine Datei als ArrayBuffer (Rohbytes, damit Windows-1252 erhalten bleibt). */
const leseRoh = (datei) => datei.arrayBuffer();

async function sendeCsv(roh, vorschau) {
  // Direkt mit fetch: Rohbytes als Blob, der Server erkennt UTF-8 oder Windows-1252 selbst
  let antwort;
  try {
    antwort = await fetch(`/api/import/kunden${vorschau ? '?vorschau=1' : ''}`, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'text/csv', Accept: 'application/json' },
      body: new Blob([roh], { type: 'text/csv' }),
    });
  } catch {
    throw new ApiFehler('Keine Verbindung zum Server.', 0, 'network');
  }
  const daten = await antwort.json().catch(() => null);
  if (!antwort.ok) throw new ApiFehler(daten?.error || `Fehler ${antwort.status}`, antwort.status, daten?.code || `http_${antwort.status}`, daten);
  return daten;
}

function fehlerText(err) {
  if (err instanceof ApiFehler) {
    if (err.status === 401) { zurAnmeldung(); return 'Bitte melde dich erneut an.'; }
    if (err.status === 0) return 'Keine Verbindung. Bitte prüf dein Internet und versuch es noch einmal.';
    if (err.status < 500 && err.message) return err.message;
  }
  return 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.';
}

function setzeBeschaeftigt(knoepfe, an) {
  for (const k of knoepfe) {
    k.disabled = an;
    if (an) k.setAttribute('aria-busy', 'true'); else k.removeAttribute('aria-busy');
  }
}

$('sicherung-datei').addEventListener('change', async (e) => {
  const datei = e.target.files?.[0];
  e.target.value = '';
  const ziel = $('sicherung-ergebnis');
  if (!datei) return;
  ziel.replaceChildren(el('p', { klasse: 'k-laden', text: `„${datei.name}“ wird geprüft …` }));
  let sicherung;
  try {
    sicherung = JSON.parse(await datei.text());
  } catch {
    ziel.replaceChildren(meldungsBox('fehler', 'Die Datei ist keine lesbare Sicherung. Wähle die JSON-Datei aus der Gratis-App.'));
    return;
  }
  try {
    const v = await api('POST', '/api/import/sicherung?vorschau=1', sicherung);
    const neu = (v.rechnungen?.neu ?? 0) + (v.kunden?.neu ?? 0);
    const ja = knopf(neu ? 'Jetzt übernehmen' : 'Nichts Neues');
    ja.disabled = !neu && v.einstellungen !== 'uebernommen';
    const nein = knopf('Abbrechen', 'k-knopf k-knopf--geist k-knopf--klein');
    nein.addEventListener('click', () => ziel.replaceChildren());
    ja.addEventListener('click', async () => {
      setzeBeschaeftigt([ja, nein], true);
      try {
        const r = await api('POST', '/api/import/sicherung', sicherung);
        ziel.replaceChildren(meldungsBox('erfolg',
          `Fertig. ${zahl(r.rechnungen?.neu ?? 0)} Rechnungen und ${zahl(r.kunden?.neu ?? 0)} Kunden sind jetzt in deinem Konto.`));
        ladeDashboard();
      } catch (err) {
        setzeBeschaeftigt([ja, nein], false);
        ziel.append(meldungsBox('fehler', fehlerText(err)));
      }
    });
    ziel.replaceChildren(
      el('p', { klasse: 'k-text', text: 'Das kommt dazu:' }),
      zahlenListe([
        ['Rechnungen neu', `${zahl(v.rechnungen?.neu ?? 0)} (${zahl(v.rechnungen?.entwuerfe ?? 0)} Entwürfe, ${zahl(v.rechnungen?.erstellt ?? 0)} erstellt)`],
        ['Schon vorhanden', zahl(v.rechnungen?.vorhanden ?? 0)],
        ['Kunden neu', zahl(v.kunden?.neu ?? 0)],
        ['Einstellungen', v.einstellungen === 'uebernommen' ? 'werden übernommen' : 'deine bleiben'],
      ]),
      v.originaleUebersprungen ? el('p', { klasse: 'k-klein', text: `${zahl(v.originaleUebersprungen)} abgelegte PDF-Originale bleiben in deinem Browser.` }) : null,
      fehlerListe(v.fehler),
      knopfReihe(ja, nein),
    );
  } catch (err) {
    ziel.replaceChildren(meldungsBox('fehler', fehlerText(err)));
  }
});

const FORMAT_NAMEN = { sevdesk: 'sevdesk', lexware: 'Lexware', allgemein: 'allgemeine Tabelle' };

function kundenTabelle(kunden) {
  if (!Array.isArray(kunden) || !kunden.length) return null;
  return el('div', { klasse: 'u-tabelle-huelle' }, [
    el('table', { klasse: 'u-tabelle u-tabelle--klein' }, [
      el('thead', {}, [el('tr', {}, ['Name', 'Ort', 'E-Mail'].map((t) => el('th', { scope: 'col', text: t })))]),
      el('tbody', {}, kunden.slice(0, 20).map((k) => el('tr', {}, [
        el('td', { 'data-label': 'Name', text: k.name || '' }),
        el('td', { 'data-label': 'Ort', text: [k.zip, k.city].filter(Boolean).join(' ') }),
        el('td', { 'data-label': 'E-Mail', text: k.email || '' }),
      ]))),
    ]),
  ]);
}

$('csv-datei').addEventListener('change', async (e) => {
  const datei = e.target.files?.[0];
  e.target.value = '';
  const ziel = $('csv-ergebnis');
  if (!datei) return;
  ziel.replaceChildren(el('p', { klasse: 'k-laden', text: `„${datei.name}“ wird gelesen …` }));
  try {
    const roh = await leseRoh(datei);
    const v = await sendeCsv(roh, true);
    const ja = knopf(v.neu ? `${zahl(v.neu)} Kunden übernehmen` : 'Nichts Neues');
    ja.disabled = !v.neu;
    const nein = knopf('Abbrechen', 'k-knopf k-knopf--geist k-knopf--klein');
    nein.addEventListener('click', () => ziel.replaceChildren());
    ja.addEventListener('click', async () => {
      setzeBeschaeftigt([ja, nein], true);
      try {
        const r = await sendeCsv(roh, false);
        ziel.replaceChildren(meldungsBox('erfolg', `Fertig. ${zahl(r.neu ?? 0)} Kunden sind jetzt in deinem Konto und im Editor auswählbar.`));
      } catch (err) {
        setzeBeschaeftigt([ja, nein], false);
        ziel.append(meldungsBox('fehler', fehlerText(err)));
      }
    });
    ziel.replaceChildren(
      el('p', { klasse: 'k-text', text: `Erkannt: ${FORMAT_NAMEN[v.format] ?? 'Tabelle'}, ${zahl(v.zeilen ?? 0)} Zeilen. ${zahl(v.neu ?? 0)} neu, ${zahl(v.vorhanden ?? 0)} schon vorhanden.` }),
      kundenTabelle(v.kunden),
      fehlerListe(v.fehler),
      knopfReihe(ja, nein),
    );
  } catch (err) {
    ziel.replaceChildren(meldungsBox('fehler', fehlerText(err)));
  }
});

// ---------- Start ----------
async function start() {
  let konto;
  try {
    konto = await ich();
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(); return; }
    $('d-satz').textContent = '';
    zeigeDatenBereiche(false);
    $('inhalt').removeAttribute('aria-busy');
    zeigeFehler(freundlicherFehler(err, 'Dein Konto konnte gerade nicht geladen werden.'));
    return;
  }
  $('email').textContent = konto.user?.email ?? '';
  $('titel').textContent = gruss(new Date().getHours());
  $('firma').textContent = konto.company?.name || 'Deine Firma';
  $('plan').textContent = planName(konto.company?.plan);
  $('plan').hidden = !planName(konto.company?.plan);
  const nurLesen = konto.company?.role === 'accountant';
  // Steuerberater: Export ist der Hauptweg (schreibende Knöpfe blendet konto.css über data-schreibt aus)
  $('export-link').hidden = !nurLesen;
  optionen = { emailBestaetigt: Boolean(konto.user?.emailVerified), nurLesen };
  zeigeEinrichtungKarte(konto);

  if (!konto.user?.emailVerified) { zeigeUnbestaetigt(); $('inhalt').removeAttribute('aria-busy'); return; }
  await ladeDashboard();
  $('inhalt').removeAttribute('aria-busy');
  // Umzug erst nach den Zahlen: steht ganz unten und schiebt so nichts mehr
  $('umzug-karte').hidden = false;
  // Von der Kundenseite („Kunden als CSV importieren“): Umzug gleich aufgeklappt zeigen
  if (location.hash === '#umzug-karte') {
    $('umzug-karte').open = true;
    const ruhig = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    $('umzug-karte').scrollIntoView({ block: 'start', behavior: ruhig ? 'auto' : 'smooth' });
  }
}

start();
