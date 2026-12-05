// Daten mitbringen (konto/einstellungen.html, #umzug-karte): Sicherung der Gratis-App und Kunden-CSV
// aus sevdesk, Lexware und anderen Programmen. Stand früher auf der Übersicht; Einstellungen ist der
// eine Ort für alles, was man selten braucht. Ausgabe ins DOM nur über textContent (strenge CSP).
// Die Sicherung kommt als Datei oder direkt aus der alten App (Fenster der Umzugsseite, postMessage,
// umzug-empfang-logik.js). Über der Grenze des Tarifs lässt sich ein Teil übernehmen (?teil=1).
import { api, ApiFehler } from './api.js';
import { NAECHSTER, aboUrl } from './tarife.js';
import { umzugErledigt } from './umzug-herkunft.js';
import { UMZUG_URL, FENSTER_NAME, NACHRICHT, UMZUG_ORIGIN, pruefeNachricht } from './umzug-empfang-logik.js';

const $ = (id) => document.getElementById(id);
const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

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

function zurAnmeldung() {
  location.replace(`/konto/anmelden.html?weiter=${encodeURIComponent(location.pathname)}`);
}

// ---------- Umzug ----------
function meldungsBox(art, text) {
  return el('p', { klasse: `k-${art}`, text });
}

/** Wie meldungsBox, aber jeder Satz als eigener Textknoten (so übersetzt die Sprachumschaltung Satz für Satz). */
function saetzeBox(art, saetze) {
  return el('p', { klasse: art ? `k-${art}` : null }, saetze.flatMap((s, i) => (i ? [' ', el('span', { text: s })] : [el('span', { text: s })])));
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

async function sendeCsv(roh, vorschau, teil = false) {
  // Direkt mit fetch: Rohbytes als Blob, der Server erkennt UTF-8 oder Windows-1252 selbst
  let antwort;
  try {
    antwort = await fetch(`/api/import/kunden${vorschau ? '?vorschau=1' : teil ? '?teil=1' : ''}`, {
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

const ANZAHL = {
  rechnung: (n) => `${zahl(n)} ${n === 1 ? 'Rechnung' : 'Rechnungen'}`,
  kunde: (n) => `${zahl(n)} ${n === 1 ? 'Kunde' : 'Kunden'}`,
};

/** Hinweis über der Grenze: wie viel noch passt und was ein Teil-Import bringt. Ohne Überschreitung null. */
function grenzeHinweis(v) {
  if (!v?.grenzeUeberschritten) return null;
  const r = v.grenze?.rechnungen ?? {};
  const k = v.grenze?.kunden ?? {};
  const saetze = [];
  if (r.ueberschritten) {
    saetze.push(`Mit deinem Tarif passen noch ${ANZAHL.rechnung(r.frei ?? 0)} von ${zahl(r.gewuenscht ?? 0)} neuen in dein Konto.`);
  }
  if (k.ueberschritten) {
    saetze.push(`Bei den Kunden passen noch ${zahl(k.frei ?? 0)} von ${zahl(k.gewuenscht ?? 0)}.`);
  }
  saetze.push('Du kannst die ersten bis zur Grenze übernehmen, in der Reihenfolge der Sicherung. Der Rest bleibt draußen.');
  const naechster = NAECHSTER[v.plan];
  return el('div', { klasse: 'k-warnung' }, [
    saetzeBox(null, saetze),
    naechster ? el('a', { klasse: 'k-link', href: aboUrl(naechster), text: 'Mehr Platz mit größerem Tarif' }) : null,
  ]);
}

/** Abgeschlossene Rechnungen mit schon vergebener Nummer: werden übersprungen. */
function doppeltHinweis(v) {
  const n = v?.rechnungen?.doppelt ?? 0;
  if (!n) return null;
  const nummern = Array.isArray(v.doppelteNummern) ? v.doppelteNummern.filter(Boolean) : [];
  return el('div', { klasse: 'u-fehlerliste' }, [
    el('p', { klasse: 'k-klein', text: `Übersprungen, weil die Nummer schon vergeben ist: ${ANZAHL.rechnung(n)}` }),
    nummern.length ? el('ul', {}, nummern.map((nr) => el('li', { text: nr }))) : null,
  ]);
}

/** Sätze nach dem Import: was dazugekommen ist und was draußen blieb. */
function fertigSaetze(r) {
  const teile = [`Fertig. ${ANZAHL.rechnung(r.rechnungen?.neu ?? 0)} und ${ANZAHL.kunde(r.kunden?.neu ?? 0)} sind jetzt in deinem Konto.`];
  const aus = (r.rechnungen?.ausgelassen ?? 0) + (r.kunden?.ausgelassen ?? 0);
  if (aus) teile.push(`Nicht übernommen, weil dein Tarif voll ist: ${zahl(aus)}.`);
  if (r.rechnungen?.doppelt) teile.push(`Übersprungen, weil die Nummer schon vergeben ist: ${ANZAHL.rechnung(r.rechnungen.doppelt)}.`);
  return teile;
}

/**
 * Sicherung prüfen (Vorschau vom Server), zeigen und nach Klick übernehmen. Gemeinsam für die Datei
 * und die Übergabe aus der alten App.
 * @param {object} sicherung geparste Sicherung
 * @param {HTMLElement} ziel
 * @param {() => void} nachImport
 */
async function zeigeSicherungVorschau(sicherung, ziel, nachImport) {
  try {
    const voll = await api('POST', '/api/import/sicherung?vorschau=1', sicherung);
    const ueber = Boolean(voll.grenzeUeberschritten);
    // Über der Grenze: zeigen, was ein Teil-Import wirklich bringt (gleiche Rechnung wie beim Übernehmen)
    const v = ueber ? await api('POST', '/api/import/sicherung?vorschau=1&teil=1', sicherung) : voll;
    const neu = (v.rechnungen?.neu ?? 0) + (v.kunden?.neu ?? 0);
    const ja = knopf(!neu && v.einstellungen !== 'uebernommen' ? 'Nichts Neues' : ueber ? 'Bis zur Grenze übernehmen' : 'Jetzt übernehmen');
    ja.disabled = !neu && v.einstellungen !== 'uebernommen';
    const nein = knopf('Abbrechen', 'k-knopf k-knopf--geist k-knopf--klein');
    nein.addEventListener('click', () => ziel.replaceChildren());
    ja.addEventListener('click', async () => {
      setzeBeschaeftigt([ja, nein], true);
      try {
        const r = await api('POST', `/api/import/sicherung${ueber ? '?teil=1' : ''}`, sicherung);
        ziel.replaceChildren(saetzeBox('erfolg', fertigSaetze(r)));
        umzugErledigt();
        nachImport();
      } catch (err) {
        setzeBeschaeftigt([ja, nein], false);
        ziel.append(meldungsBox('fehler', fehlerText(err)));
      }
    });
    ziel.replaceChildren(...[
      el('p', { klasse: 'k-text', text: 'Das kommt dazu:' }),
      zahlenListe([
        ['Rechnungen neu', `${zahl(v.rechnungen?.neu ?? 0)} (${zahl(v.rechnungen?.entwuerfe ?? 0)} Entwürfe, ${zahl(v.rechnungen?.erstellt ?? 0)} erstellt)`],
        ['Schon vorhanden', zahl(v.rechnungen?.vorhanden ?? 0)],
        ['Kunden neu', zahl(v.kunden?.neu ?? 0)],
        ['Einstellungen', v.einstellungen === 'uebernommen' ? 'werden übernommen' : 'deine bleiben'],
      ]),
      grenzeHinweis(voll),
      doppeltHinweis(v),
      v.originaleUebersprungen ? el('p', { klasse: 'k-klein', text: `${zahl(v.originaleUebersprungen)} abgelegte PDF-Originale bleiben in deinem Browser.` }) : null,
      fehlerListe(v.fehler),
      knopfReihe(ja, nein),
    ].filter(Boolean));
  } catch (err) {
    ziel.replaceChildren(meldungsBox('fehler', fehlerText(err)));
  }
}

/**
 * „Aus der alten App holen“: Umzugsseite als Fenster öffnen und auf die Sicherung warten.
 * Nur Nachrichten vom Origin der alten App und aus genau diesem Fenster zählen (pruefeNachricht).
 */
function holeAusAlterApp(ziel, nachImport) {
  const fenster = window.open(UMZUG_URL, FENSTER_NAME, 'popup,width=560,height=720');
  if (!fenster) {
    ziel.replaceChildren(meldungsBox('fehler', 'Das Fenster wurde blockiert. Erlaube Pop-ups für Saldwell oder nimm den Weg über die Datei.'));
    return;
  }
  ziel.replaceChildren(el('p', { klasse: 'k-laden', text: 'Im neuen Fenster auf „An mein Konto übergeben“ klicken …' }));
  const zu = setInterval(() => {
    if (!fenster.closed) return;
    clearInterval(zu);
    removeEventListener('message', empfang);
    if (ziel.querySelector('.k-laden')) ziel.replaceChildren();
  }, 1000);
  function empfang(e) {
    const n = pruefeNachricht(e, fenster);
    if (!n) return;
    if (n.typ === NACHRICHT.bereit) {
      fenster.postMessage({ typ: NACHRICHT.anfrage }, UMZUG_ORIGIN);
      return;
    }
    clearInterval(zu);
    removeEventListener('message', empfang);
    if (n.typ === NACHRICHT.leer) {
      ziel.replaceChildren(meldungsBox('fehler', 'In diesem Browser liegen keine Daten der alten Saldwell-App. Hast du sie auf einem anderen Gerät benutzt? Dann lade dort die Sicherung herunter.'));
      return;
    }
    try { fenster.postMessage({ typ: NACHRICHT.erhalten }, UMZUG_ORIGIN); } catch { /* Fenster schon zu */ }
    ziel.replaceChildren(el('p', { klasse: 'k-laden', text: 'Deine Daten werden geprüft …' }));
    zeigeSicherungVorschau(n.sicherung, ziel, nachImport);
  }
  addEventListener('message', empfang);
}

function richteSicherungEin(nachImport) {
  const ziel = $('sicherung-ergebnis');
  $('sicherung-holen')?.addEventListener('click', () => holeAusAlterApp(ziel, nachImport));
  $('sicherung-datei').addEventListener('change', async (e) => {
    const datei = e.target.files?.[0];
    e.target.value = '';
    if (!datei) return;
    ziel.replaceChildren(el('p', { klasse: 'k-laden', text: `„${datei.name}“ wird geprüft …` }));
    let sicherung;
    try {
      sicherung = JSON.parse(await datei.text());
    } catch {
      ziel.replaceChildren(meldungsBox('fehler', 'Die Datei ist keine lesbare Sicherung. Wähle die JSON-Datei aus der Gratis-App.'));
      return;
    }
    await zeigeSicherungVorschau(sicherung, ziel, nachImport);
  });
}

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

/**
 * Kunden-CSV prüfen (Vorschau vom Server), zeigen und nach „übernehmen“ importieren. Gemeinsam für die Karte
 * „Daten mitbringen“ in den Einstellungen und die Seite „Kunden importieren“ (kunden-import.js).
 * @param {File} datei
 * @param {HTMLElement} ziel  Bereich für Vorschau, Knöpfe und Meldungen
 * @param {{ nachImport?: (r: object) => void, gross?: boolean }} [opts]  gross: Knöpfe in normaler Größe
 */
export async function pruefeKundenCsv(datei, ziel, { nachImport = () => {}, gross = false } = {}) {
  const klein = gross ? '' : ' k-knopf--klein';
  ziel.replaceChildren(el('p', { klasse: 'k-laden', text: `„${datei.name}“ wird gelesen …` }));
  try {
    const roh = await leseRoh(datei);
    const v = await sendeCsv(roh, true);
    // Über der Grenze: die ersten bis zur Grenze (Reihenfolge der Datei), der Rest bleibt draußen
    const ueber = Boolean(v.grenzeUeberschritten);
    const anzahl = ueber ? (v.frei ?? 0) : v.neu;
    const ja = knopf(anzahl ? (ueber ? `Die ersten ${zahl(anzahl)} übernehmen` : `${zahl(anzahl)} Kunden übernehmen`) : 'Nichts Neues', `k-knopf${klein}`);
    ja.disabled = !anzahl;
    const nein = knopf('Abbrechen', `k-knopf k-knopf--geist${klein}`);
    nein.addEventListener('click', () => ziel.replaceChildren());
    ja.addEventListener('click', async () => {
      setzeBeschaeftigt([ja, nein], true);
      try {
        const r = await sendeCsv(roh, false, ueber);
        const saetze = [`Fertig. ${zahl(r.neu ?? 0)} Kunden sind jetzt in deinem Konto und im Editor auswählbar.`];
        if (r.ausgelassen) saetze.push(`Nicht übernommen, weil dein Tarif voll ist: ${zahl(r.ausgelassen)}.`);
        ziel.replaceChildren(saetzeBox('erfolg', saetze));
        nachImport(r);
      } catch (err) {
        setzeBeschaeftigt([ja, nein], false);
        ziel.append(meldungsBox('fehler', fehlerText(err)));
      }
    });
    // filter: replaceChildren schreibt null sonst als Text „null“
    ziel.replaceChildren(...[
      el('p', { klasse: 'k-text', text: `Erkannt: ${FORMAT_NAMEN[v.format] ?? 'Tabelle'}, ${zahl(v.zeilen ?? 0)} Zeilen. ${zahl(v.neu ?? 0)} neu, ${zahl(v.vorhanden ?? 0)} schon vorhanden.` }),
      ueber ? el('div', { klasse: 'k-warnung' }, [
        el('p', { text: `Mit deinem Tarif passen noch ${zahl(v.frei ?? 0)} von ${zahl(v.gewuenscht ?? v.neu ?? 0)} neuen Kunden. Übernommen werden die ersten ${zahl(v.frei ?? 0)} in der Reihenfolge der Datei.` }),
        NAECHSTER[v.plan] ? el('a', { klasse: 'k-link', href: aboUrl(NAECHSTER[v.plan]), text: 'Mehr Platz mit größerem Tarif' }) : null,
      ]) : null,
      kundenTabelle(v.kunden),
      fehlerListe(v.fehler),
      knopfReihe(ja, nein),
    ].filter(Boolean));
  } catch (err) {
    ziel.replaceChildren(meldungsBox('fehler', fehlerText(err)));
  }
}

function richteCsvEin() {
  $('csv-datei').addEventListener('change', (e) => {
    const datei = e.target.files?.[0];
    e.target.value = '';
    if (datei) pruefeKundenCsv(datei, $('csv-ergebnis'));
  });
}

/**
 * Verdrahtet die Karte #umzug-karte und zeigt sie. Mit #umzug-karte in der Adresse (Link von der Kundenseite)
 * gleich aufgeklappt.
 * @param {{ nachImport?: () => void }} [opts]
 */
export function richteUmzugEin({ nachImport = () => {} } = {}) {
  const karte = $('umzug-karte');
  if (!karte) return;
  richteSicherungEin(nachImport);
  richteCsvEin();
  karte.hidden = false;
  if (location.hash === '#umzug-karte') {
    karte.open = true;
    const ruhig = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    karte.scrollIntoView({ block: 'start', behavior: ruhig ? 'auto' : 'smooth' });
  }
}
