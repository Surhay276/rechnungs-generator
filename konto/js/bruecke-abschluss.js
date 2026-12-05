// Cloud-Brücke: Abschluss, Senden und Storno im Editor der Gratis-App (nur angemeldet, nur über die Brücke).
// web/ bleibt unverändert: Alles hängt sich an vorhandene Elemente der App:
//   #finalize / #finalize-confirm  Fenster „Rechnung abschließen?“ (app.js confirmFinalize)
//   #fertig .fertig-aktionen       Fenster „Deine Rechnung ist fertig“ (fertig.js)
//   [data-field="number"]           Feld Rechnungsnummer (Eingabe wie von Hand, app.js hört auf input)
//   #export-pdf / #export-xml       Export erneut starten
//   #locked-storno                  „Stornieren“ im Sperrhinweis einer abgeschlossenen Rechnung
// Vor dem Abschluss fragt die Brücke den Server (Monatsgrenze, Nummer frei, Storno-Bezug, Prüf-Ampel).
// Ohne Antwort (offline, Fehler, Zeit um) geht der Abschluss wie bisher weiter.
// Ausgabe ins DOM nur über textContent (strenge CSP). Logik: abschluss-logik.js.
import {
  ROUTEN_ABSCHLUSS, VORAB_MS, vorpruefungBody, bewerteVorab, grenzeHinweis, nummerHinweis, sendenNachAbschluss,
  sendenKnopfText, kannMitSaldwellSenden, stornoLage,
} from './abschluss-logik.js';
import { ikon as lucide } from './ikonen.js';

// Auftrag aus der Adresse (?storno=, ?aus=angebot), der ein Neuladen der Brücke überstehen muss
export const AUFTRAG_KEY = 'saldwell:editor:auftrag';
const SENDEN_WARTEN_MS = 5000;

const SVG_NS = 'http://www.w3.org/2000/svg';
function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder) if (kind != null && kind !== false) e.append(kind);
  return e;
}
/** Symbol aus dem Sprite der App (#i-…). */
function ikon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}
const warte = (ms) => new Promise((r) => { setTimeout(r, ms); });
const sitzung = () => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };

let opts = null; // { api, leseStore, abgleichJetzt, darfSenden, istAngebot, zeigeMeldung }

function aktuelleRechnung() {
  const { store } = opts.leseStore();
  if (!store) return { store: null, inv: null };
  return { store, inv: store.invoices.find((i) => i.id === store.currentId) ?? null };
}

// ---------- Eigenes Fenster (Klassen der App: modal, modal-body, modal-actions, btn) ----------
let fenster = null;
/**
 * Zeigt ein Fenster über allem (auch über „Rechnung abschließen?“).
 * @param {{ titel, text, punkte?: string[], knoepfe: Array<{ text, art?: 'primary'|'secondary', los?: () => void, href?: string, neu?: boolean }> }} inhalt
 */
function zeigeFenster({ titel, text, punkte = [], knoepfe }) {
  if (!fenster) {
    fenster = el('dialog', { klasse: 'modal sw-abschluss', 'aria-labelledby': 'sw-abschluss-titel', 'aria-describedby': 'sw-abschluss-text' });
    fenster.addEventListener('cancel', () => { fenster.dataset.wahl = 'abbrechen'; });
    document.body.append(fenster);
  }
  fenster.dataset.wahl = '';
  const aktionen = knoepfe.map((k) => {
    const klasse = `btn btn-${k.art ?? 'secondary'}`;
    const knopf = k.href
      ? el('a', { klasse, href: k.href, target: k.neu ? '_blank' : null, rel: k.neu ? 'noopener' : null, text: k.text })
      : el('button', { type: 'button', klasse, text: k.text });
    knopf.addEventListener('click', () => { k.los?.(); fenster.close(); });
    return knopf;
  });
  fenster.replaceChildren(el('div', { klasse: 'modal-body' }, [
    el('span', { klasse: 'modal-icon', 'aria-hidden': 'true' }, [ikon('alert')]),
    el('h2', { id: 'sw-abschluss-titel', text: titel }),
    el('p', { id: 'sw-abschluss-text', text }),
    punkte.length ? el('ul', { klasse: 'sw-abschluss-punkte' }, punkte.map((p) => el('li', { text: p }))) : null,
    el('div', { klasse: 'modal-actions' }, aktionen),
  ]));
  return new Promise((fertig) => {
    fenster.addEventListener('close', () => fertig(fenster.dataset.wahl), { once: true });
    try { fenster.showModal(); } catch { fenster.setAttribute('open', ''); }
    (fenster.querySelector('.btn-primary') ?? fenster.querySelector('.btn'))?.focus();
  });
}

// ---------- Vorprüfung vor dem Abschluss (B1, B6) ----------
let pruefung = null; // { id, modus, fertig, ergebnis, promise }
let durchlassen = false;
let wartet = false;

/** Startet die Prüfung, sobald „Rechnung abschließen?“ aufgeht: läuft, während man liest. */
function startePruefung() {
  pruefung = null;
  const { store, inv } = aktuelleRechnung();
  if (!store || !inv || inv.status === 'erstellt' || opts.istAngebot(store)) return;
  // Die Nummer im Fenster ist maßgeblich (der Speicherstand kann ein paar Millisekunden hinterherhinken)
  const nummer = document.getElementById('finalize-number')?.textContent?.trim() || inv.number;
  const daten = { ...inv, number: nummer };
  const modus = /E-Rechnung/.test(document.getElementById('finalize-confirm-label')?.textContent ?? '') ? 'xml' : 'pdf';
  const p = { id: inv.id, modus, fertig: false, ergebnis: null };
  const vorab = opts.api('POST', ROUTEN_ABSCHLUSS.vorpruefung, vorpruefungBody(daten)).catch(() => null);
  const ampel = opts.api('POST', ROUTEN_ABSCHLUSS.ampel, { data: daten, settings: store.settings }).catch(() => null);
  p.promise = Promise.all([vorab, ampel]).then(([v, a]) => {
    p.ergebnis = bewerteVorab({ vorpruefung: v, ampel: a });
    p.fertig = true;
    return p.ergebnis;
  });
  pruefung = p;
}

/** „Abschließen“ wirklich auslösen (die App fährt dann wie gewohnt fort). */
function weiter(knopf) {
  durchlassen = true;
  knopf.click();
}

function setzeNummer(nummer) {
  const feld = document.querySelector('[data-field="number"]');
  if (!feld || feld.disabled || feld.readOnly) return false;
  feld.value = nummer;
  feld.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

async function entscheide(ergebnis, p, dialog, knopf) {
  const abbrechen = () => { if (dialog.open) dialog.close('cancel'); };
  if (ergebnis.art === 'ok') { weiter(knopf); return; }
  if (ergebnis.art === 'ampel') {
    // „Rechnung abschließen?“ bleibt offen, darüber die Wahl
    const wahl = await zeigeFenster({
      titel: 'Pflichtangaben fehlen',
      text: 'Die Prüfung findet noch Fehler. Mit diesen Lücken kannst du die Rechnung später nicht mit Saldwell senden, und abgeschlossen lässt sie sich nicht mehr ändern.',
      punkte: ergebnis.punkte.map((x) => x.titel),
      knoepfe: [
        { text: 'Trotzdem abschließen', los: () => { fensterWahl('trotzdem'); } },
        { text: 'Zurück zum Bearbeiten', art: 'primary', los: () => { fensterWahl('zurueck'); } },
      ],
    });
    if (wahl === 'trotzdem' && dialog.open) { p.ergebnis = { art: 'ok' }; weiter(knopf); } else abbrechen();
    return;
  }
  abbrechen();
  if (ergebnis.art === 'grenze') {
    const h = grenzeHinweis(ergebnis);
    zeigeFenster({
      titel: h.titel, text: h.text,
      knoepfe: [{ text: 'Alles klar' }, { text: h.link.text, art: 'primary', href: h.link.href }],
    });
  } else if (ergebnis.art === 'storno') {
    zeigeFenster({ titel: 'Storno geht so nicht', text: ergebnis.meldung || 'Der Bezug auf die stornierte Rechnung passt nicht.', knoepfe: [{ text: 'Alles klar', art: 'primary' }] });
  } else if (ergebnis.art === 'nummer') {
    const h = nummerHinweis(ergebnis);
    const knoepfe = [{ text: 'Abbrechen' }];
    if (h.knopf) {
      knoepfe.push({
        text: h.knopf,
        art: 'primary',
        los: () => {
          if (!setzeNummer(ergebnis.vorschlag)) return;
          // Export neu starten: „Rechnung abschließen?“ zeigt dann die neue Nummer
          setTimeout(() => document.getElementById(p.modus === 'xml' ? 'export-xml' : 'export-pdf')?.click(), 60);
        },
      });
    }
    zeigeFenster({ titel: h.titel, text: h.text, knoepfe });
  }
}
function fensterWahl(wahl) { if (fenster) fenster.dataset.wahl = wahl; }

function bindeAbschluss() {
  const dialog = document.getElementById('finalize');
  const knopf = document.getElementById('finalize-confirm');
  if (!dialog || !knopf) return;
  new MutationObserver(() => { if (dialog.open) startePruefung(); }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  if (dialog.open) startePruefung();
  // Erfasst den Klick vor dem Absenden des Formulars (method="dialog")
  knopf.addEventListener('click', async (e) => {
    if (durchlassen) { durchlassen = false; return; }
    const p = pruefung;
    if (!p || (p.fertig && p.ergebnis.art === 'ok')) return; // nichts zu prüfen oder alles gut: sofort weiter
    e.preventDefault();
    e.stopImmediatePropagation();
    if (wartet) return;
    wartet = true;
    knopf.setAttribute('aria-busy', 'true');
    let ergebnis;
    try {
      ergebnis = p.fertig ? p.ergebnis : await Promise.race([p.promise, warte(VORAB_MS).then(() => ({ art: 'ok' }))]);
    } finally {
      wartet = false;
      knopf.removeAttribute('aria-busy');
    }
    if (!dialog.open || pruefung !== p) return; // inzwischen abgebrochen
    await entscheide(ergebnis, p, dialog, knopf);
  }, true);
}

// ---------- Fenster „Deine Rechnung ist fertig“: Mit Saldwell senden (B4, B5) ----------
function bindeFertig() {
  const dialog = document.getElementById('fertig');
  const aktionen = dialog?.querySelector('.fertig-aktionen');
  const mail = document.getElementById('fertig-senden');
  if (!dialog || !aktionen || document.getElementById('sw-fertig-senden')) return;
  const text = el('span', { text: 'Mit Saldwell senden' });
  const link = el('a', { klasse: 'btn btn-primary sw-fertig-senden', id: 'sw-fertig-senden', href: '/konto/senden.html', hidden: true }, [lucide('send', 'icon'), text]);
  const hinweis = el('p', { klasse: 'field-hint sw-fertig-hinweis', hidden: true, text: 'Nur so merkt sich Saldwell den Versand für Erinnerungen und Mahnungen.' });
  aktionen.prepend(link, hinweis);

  // Vor dem Öffnen (Mikroaufgabe vor dem Zeichnen) entscheiden, ob der Weg passt: kein Sprung im Fenster
  const richteEin = () => {
    if (!dialog.open) return;
    const { store, inv } = aktuelleRechnung();
    const an = Boolean(store) && opts.darfSenden() && !opts.istAngebot(store) && kannMitSaldwellSenden(inv);
    link.hidden = !an;
    hinweis.hidden = !an;
    // Mit Saldwell senden ist dann der Hauptweg, die E-Mail aus dem eigenen Programm der zweite
    mail?.classList.toggle('btn-primary', !an);
    mail?.classList.toggle('btn-secondary', an);
    if (an) {
      link.href = sendenNachAbschluss(inv.id);
      text.textContent = sendenKnopfText(inv);
    }
  };
  new MutationObserver(richteEin).observe(dialog, { attributes: true, attributeFilter: ['open'] });

  let laeuft = false;
  link.addEventListener('click', async (e) => {
    e.preventDefault();
    if (laeuft) return;
    laeuft = true;
    link.setAttribute('aria-busy', 'true');
    const ziel = link.href;
    // Den Abschluss sofort abgleichen, damit die Sende-Seite die Rechnung schon als abgeschlossen kennt
    try { await Promise.race([opts.abgleichJetzt(), warte(SENDEN_WARTEN_MS)]); } catch { /* senden.html wartet selbst kurz */ }
    location.assign(ziel);
  });
}

// ---------- Aufträge aus der Adresse (B7 Storno, B10 aus Angebot) ----------
/** Merkt einen Auftrag für nach dem (möglichen) Neuladen. */
export function merkeAuftrag(auftrag) {
  try { sitzung()?.setItem(AUFTRAG_KEY, JSON.stringify(auftrag)); } catch { /* dann ohne */ }
}
function nimmAuftrag() {
  const ss = sitzung();
  if (!ss) return null;
  try {
    const roh = ss.getItem(AUFTRAG_KEY);
    ss.removeItem(AUFTRAG_KEY);
    const a = roh ? JSON.parse(roh) : null;
    return a && typeof a.art === 'string' && typeof a.id === 'string' ? a : null;
  } catch { return null; }
}

function fuehreAuftragAus() {
  const auftrag = nimmAuftrag();
  if (!auftrag) return;
  const { store, inv } = aktuelleRechnung();
  if (auftrag.art === 'storno') {
    const lage = stornoLage(store, auftrag.id);
    if (lage.art !== 'starten') { opts.zeigeMeldung(lage.meldung, null, 10000); return; }
    const knopf = document.getElementById('locked-storno');
    if (inv?.id !== auftrag.id || !knopf || knopf.hidden) {
      opts.zeigeMeldung('Der Storno konnte nicht starten. Öffne die Rechnung und tipp auf Stornieren.', null, 10000);
      return;
    }
    knopf.click(); // vorhandener Ablauf der App: Stornoentwurf mit neuer Nummer anlegen und öffnen
  } else if (auftrag.art === 'ausAngebot' && inv?.id === auftrag.id && inv.status !== 'erstellt') {
    const nummer = String(inv.number ?? '').trim();
    opts.zeigeMeldung(
      `Rechnung ${nummer} aus dem Angebot angelegt, die Nummer kommt aus deinem Nummernkreis. Prüf alles und schließ sie ab, dann kannst du sie mit Saldwell senden.`,
      null, 12000,
    );
  }
}

// ---------- Start ----------
/**
 * @param {{ api, leseStore, abgleichJetzt: () => Promise<void>, darfSenden: () => boolean,
 *   istAngebot: (store) => boolean, zeigeMeldung: (text, link?, dauer?) => void }} o
 */
export function starteAbschluss(o) {
  opts = o;
  bindeAbschluss();
  bindeFertig();
  fuehreAuftragAus();
}
