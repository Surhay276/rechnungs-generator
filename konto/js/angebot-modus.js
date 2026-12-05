// Angebot im Editor: solange ein Angebot offen ist, heißt im Editor alles Angebot.
// Titel oben, Speicherzeile, Schritt- und Feldbeschriftungen, Vorschau (wie das Angebots-PDF des Servers)
// und der Export: „Angebot als PDF“ lädt das PDF vom Server, eine E-Rechnung gibt es für Angebote nicht.
// web/ bleibt unverändert: Die Brücke lädt store.js, preview.js und export.js mit der Versionsnummer
// der Seite (dieselben Modul-Instanzen wie in der App) und überschreibt nur, was die App gezeichnet hat.
import {
  angebotView, angebotTitel, angebotSpeicherzeile, angebotKnopf, angebotBeschriftung, ANGEBOT_BESCHRIFTUNGEN,
} from './angebot-ansicht.js';

let app = null; // { store, preview, exporte } oder false, wenn die App-Module nicht passen
let aktiv = null; // id des offenen Angebots
let klickDa = false;
let beobachter = null;
let pdfLaden = null;
const gemerkt = new Map(); // Element → Text der Rechnung (zum Zurücksetzen)

async function ladeApp() {
  if (app !== null) return app;
  const version = document.querySelector('meta[name="app-version"]')?.content;
  if (!version || !/^\d+$/.test(version)) return (app = false);
  try {
    const [store, preview, exporte] = await Promise.all([
      import(`/js/store.js?v=${version}`), import(`/js/preview.js?v=${version}`), import(`/js/export.js?v=${version}`),
    ]);
    app = { store, preview, exporte };
  } catch {
    app = false;
  }
  return app;
}

function setzeText(e, text) {
  if (!e || e.textContent === text) return;
  if (!gemerkt.has(e)) gemerkt.set(e, e.textContent);
  e.textContent = text;
}

/** Überschreibt die Texte der App für das offene Angebot. Läuft nach jeder Änderung der App. */
function zeichne() {
  if (!aktiv || !app) return;
  const inv = app.store.invoice();
  if (!inv || inv.id !== aktiv) return; // App zeigt schon eine Rechnung: nichts überschreiben
  // Titel: „Angebot AN-2026-003“ bzw. „Neues Angebot“
  const titel = document.getElementById('doc-title');
  const t = angebotTitel(inv.number);
  if (titel && titel.textContent !== t.praefix + t.nummer) {
    const praefix = document.createElement('span');
    praefix.className = 'title-prefix';
    praefix.textContent = t.praefix;
    titel.replaceChildren(...(t.praefix ? [praefix, t.nummer] : [t.nummer]));
  }
  const zeile = document.getElementById('save-state');
  if (zeile) { const neu = angebotSpeicherzeile(zeile.textContent); if (neu !== zeile.textContent) zeile.textContent = neu; }
  // Knöpfe im letzten Schritt (Text-Knoten neben dem Symbol)
  for (const knopf of document.querySelectorAll('#next-step, #sumbar-action')) {
    for (const knoten of knopf.childNodes) {
      const neu = knoten.nodeType === Node.TEXT_NODE ? angebotKnopf(knoten.textContent) : null;
      if (neu) knoten.textContent = neu;
    }
  }
  for (const [selektor, erwartet, neu] of ANGEBOT_BESCHRIFTUNGEN) {
    for (const e of document.querySelectorAll(selektor)) {
      const text = angebotBeschriftung(e.textContent, erwartet, neu);
      if (text) setzeText(e, text);
    }
  }
  // Vorschau wie das Angebots-PDF
  const blatt = document.getElementById('preview');
  if (blatt) {
    const s = app.store.invSettings(inv);
    try { app.preview.renderPreview(blatt, angebotView(inv, s), s, { onFixIban: () => {} }); } catch { /* Vorschau der App bleibt */ }
  }
}

function beobachte() {
  if (beobachter) return;
  beobachter = new MutationObserver(() => {
    if (!aktiv) return;
    beobachter.disconnect();
    try { zeichne(); } finally { verbinde(); }
  });
  verbinde();
}
function verbinde() {
  const ziele = ['#doc-title', '#save-state', '#preview', '#next-step', '#sumbar-action', '#sumbar-label'];
  for (const sel of ziele) {
    const e = document.querySelector(sel);
    if (e) beobachter.observe(e, { childList: true, characterData: true, subtree: sel !== '#preview' });
  }
}

/** Letzter Schritt aktiv? Dann würde „Weiter“ die Rechnung abschließen. */
const letzterSchritt = () => Boolean(document.querySelector('.step[data-step="3"].is-active'));

function klick(ereignis) {
  if (!aktiv) return;
  const ziel = ereignis.target instanceof Element ? ereignis.target : null;
  if (!ziel) return;
  const xml = ziel.closest('#export-xml, #export-xml-bar');
  const pdf = ziel.closest('#export-pdf') || (ziel.closest('#next-step, #sumbar-action') && letzterSchritt());
  if (!xml && !pdf) return;
  // Ein Angebot wird nie abgeschlossen und hat keine E-Rechnung: die App bekommt den Klick nicht
  ereignis.preventDefault();
  ereignis.stopImmediatePropagation();
  if (pdf && pdfLaden) pdfLaden();
}

/** Kopf %PDF- vorhanden? Schützt davor, eine Fehler- oder Anmeldeseite als .pdf zu speichern. */
export const istPdfKopf = (bytes) => bytes?.length >= 5 && String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-';

/** Hinweis, wenn der Server kein PDF liefert: abgemeldet, Tarif oder sonst ein kurzer Satz. */
export function pdfFehlerText(status, daten = null) {
  if (status === 401) return 'Du bist abgemeldet. Melde dich neu an und versuch es noch einmal.';
  if (status >= 400 && status < 500 && typeof daten?.error === 'string' && daten.error) return daten.error;
  return 'Das PDF konnte gerade nicht erstellt werden. Bitte versuch es gleich noch einmal.';
}

/**
 * Lädt das Angebots-PDF vom Server und gibt es aus wie die App (neuer Tab am Desktop, Teilen am Handy).
 * @returns {Promise<boolean>} true, wenn das PDF ausgegeben wurde
 * @param {{ id: string, url: string, speichern: () => Promise<boolean>, meldung: (text: string) => void }} opts
 */
export async function ladeAngebotPdf({ id, speichern, meldung, url }) {
  const tab = app?.exporte?.openPendingTab?.() ?? null;
  try {
    app?.store?.persist?.(); // letzten Tastendruck sofort in den Speicherstand
    if (!(await speichern())) { tab?.close(); meldung('Das Angebot ist noch nicht gespeichert. Prüf deine Verbindung und versuch es gleich noch einmal.', null, 7000, 'fehler'); return false; }
    const res = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/pdf' } });
    if (!res.ok) {
      const daten = await res.json().catch(() => null);
      tab?.close();
      meldung(pdfFehlerText(res.status, daten), null, 7000, 'fehler');
      return false;
    }
    const name = /filename="?([^";]+)"?/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `Angebot-${id}.pdf`;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!istPdfKopf(bytes)) throw new Error('kein PDF');
    if (app?.exporte?.deliverPdf) app.exporte.deliverPdf(bytes, name, tab);
    else { tab?.close(); location.assign(url); }
    return true;
  } catch {
    tab?.close();
    meldung(pdfFehlerText(0), null, 7000, 'fehler');
    return false;
  }
}

/**
 * Schaltet den Angebots-Modus an oder aus.
 * @param {string|null} id  offenes Angebot oder null
 * @param {{ pdf?: () => void }} [opts] pdf: lädt das Angebots-PDF (aus bruecke-plus.js)
 */
export async function setzeAngebotModus(id, { pdf = null } = {}) {
  pdfLaden = pdf;
  const an = id || null;
  if (an === aktiv) { if (an) zeichne(); return; }
  aktiv = an;
  if (!an) {
    for (const [e, text] of gemerkt) e.textContent = text;
    gemerkt.clear();
    return; // Titel, Vorschau und Knöpfe zeichnet die App beim nächsten Tippen selbst wieder
  }
  if (!(await ladeApp())) { aktiv = null; return; }
  if (aktiv !== an) return;
  if (!klickDa) { document.addEventListener('click', klick, true); klickDa = true; }
  beobachte();
  beobachter.disconnect();
  try { zeichne(); } finally { verbinde(); }
}
