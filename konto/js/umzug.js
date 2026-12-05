// Daten mitbringen (konto/einstellungen.html, #umzug-karte): Sicherung der Gratis-App und Kunden-CSV
// aus sevdesk, Lexware und anderen Programmen. Stand früher auf der Übersicht; Einstellungen ist der
// eine Ort für alles, was man selten braucht. Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';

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

function richteSicherungEin(nachImport) {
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
      v.originaleUebersprungen ? el('p', { klasse: 'k-klein', text: `${zahl(v.originaleUebersprungen)} abgelegte PDF-Originale bleiben in deinem Browser.` }) : null,
      fehlerListe(v.fehler),
      knopfReihe(ja, nein),
    ].filter(Boolean));
  } catch (err) {
    ziel.replaceChildren(meldungsBox('fehler', fehlerText(err)));
  }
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
    const ja = knopf(v.neu ? `${zahl(v.neu)} Kunden übernehmen` : 'Nichts Neues', `k-knopf${klein}`);
    ja.disabled = !v.neu;
    const nein = knopf('Abbrechen', `k-knopf k-knopf--geist${klein}`);
    nein.addEventListener('click', () => ziel.replaceChildren());
    ja.addEventListener('click', async () => {
      setzeBeschaeftigt([ja, nein], true);
      try {
        const r = await sendeCsv(roh, false);
        ziel.replaceChildren(meldungsBox('erfolg', `Fertig. ${zahl(r.neu ?? 0)} Kunden sind jetzt in deinem Konto und im Editor auswählbar.`));
        nachImport(r);
      } catch (err) {
        setzeBeschaeftigt([ja, nein], false);
        ziel.append(meldungsBox('fehler', fehlerText(err)));
      }
    });
    // filter: replaceChildren schreibt null sonst als Text „null“
    ziel.replaceChildren(...[
      el('p', { klasse: 'k-text', text: `Erkannt: ${FORMAT_NAMEN[v.format] ?? 'Tabelle'}, ${zahl(v.zeilen ?? 0)} Zeilen. ${zahl(v.neu ?? 0)} neu, ${zahl(v.vorhanden ?? 0)} schon vorhanden.` }),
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
