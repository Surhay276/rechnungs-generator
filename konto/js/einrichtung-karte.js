// Karte "Einrichtung" fürs Dashboard: was nach der Registrierung noch offen ist, höchstens 4 Punkte.
// Aufruf (konto/js/uebersicht.js) mit <section id="einrichtung" hidden>:
//   import { zeigeEinrichtung } from './einrichtung-karte.js';
//   zeigeEinrichtung(document.getElementById('einrichtung'), ich);   // ich = GET /api/konto/ich
// Stand kommt von GET /api/konto/einrichtung; "Ausblenden" schickt PUT { ausgeblendet: true }.
// Fertig oder ausgeblendet: container.hidden = true. Ausgabe nur über textContent.
import { api } from './api.js';
import { ikon } from './ikonen.js';
import { kommtAusUmzug, UMZUG_ZIEL } from './umzug-herkunft.js';

const TEXTE = Object.freeze({
  titel: 'Einrichtung',
  laden: 'Einrichtung wird geladen',
  zahl: (erledigt, gesamt) => `${erledigt}/${gesamt}`,
  ausblenden: 'Einrichtung ausblenden',
  erledigt: (n) => `${n} erledigt`,
  optional: 'optional',
  fortschritt: (erledigt, gesamt) => `${erledigt} von ${gesamt} erledigt`,
  umzug: 'Daten aus der alten Saldwell-App mitbringen',
  schritte: Object.freeze({
    firma: 'Deine Firmendaten',
    bezahlung: 'Bankverbindung',
    'erste-rechnung': 'Erste Rechnung schreiben',
  }),
});

const ZIELE = Object.freeze({
  firma: '/konto/willkommen.html#schritt=firma',
  bezahlung: '/konto/willkommen.html#schritt=bezahlung',
  'erste-rechnung': '/',
});

const CSS = '/konto/css/willkommen.css';
// Merker im Browser: Karte war zuletzt aus, dann kein Platzhalter (sonst springt die Seite kurz).
// localStorage statt sessionStorage, damit auch der erste Aufruf einer neuen Sitzung ruhig bleibt.
const AUS_KEY = 'saldwell:einrichtung:aus';
const STANDARD_SCHRITTE = Object.freeze(['firma', 'bezahlung', 'erste-rechnung']);
// Von der Umzugsseite gekommen: Weg zu „Daten mitbringen“ als Fußzeile der Karte, bis eine Sicherung
// übernommen wurde. Einmal beim Laden gelesen, damit Platzhalter und Karte gleich hoch sind.
const MIT_UMZUG = kommtAusUmzug();
// Die Wahl „Daten übernehmen“ zeigt die Karte nicht: sie ist nur eine Frage, keine Aufgabe
const NICHT_ZEIGEN = new Set(['uebernahme']);

function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

function ladeStil() {
  if (document.querySelector(`link[href="${CSS}"]`)) return;
  document.head.append(el('link', { rel: 'stylesheet', href: CSS }));
}

const merkeAus = (aus) => { try { localStorage.setItem(AUS_KEY, aus ? '1' : '0'); } catch { /* egal */ } };
const warSichtbar = () => { try { return localStorage.getItem(AUS_KEY) === '0'; } catch { return false; } };

/**
 * Platzhalter in echter Größe: dieselbe Karte mit allen Punkten offen, Inhalte nur angedeutet
 * (willkommen.css, .ei-laedt). So springt beim Austausch gegen die echte Karte nichts.
 */
function skelett() {
  const k = karte({ schritte: STANDARD_SCHRITTE.map((key) => ({ key, erledigt: false, optional: false })) }, null);
  k.classList.add('ei-laedt');
  k.setAttribute('aria-busy', 'true');
  k.setAttribute('aria-label', TEXTE.laden);
  k.inert = true;
  return k;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_R = 13;
const RING_U = 2 * Math.PI * RING_R;

/** Kleiner Fortschrittsring (32 px) statt breitem Balken; der Bogen wächst per stroke-dashoffset. */
function ring() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ei-ring');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('aria-hidden', 'true');
  const kreis = (klasse) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('class', klasse);
    c.setAttribute('cx', '16');
    c.setAttribute('cy', '16');
    c.setAttribute('r', String(RING_R));
    return c;
  };
  const bogen = kreis('ei-ring-bogen');
  bogen.setAttribute('stroke-dasharray', RING_U.toFixed(2));
  bogen.setAttribute('stroke-dashoffset', RING_U.toFixed(2));
  svg.append(kreis('ei-ring-spur'), bogen);
  return { svg, bogen };
}

/** Offener Punkt: ganze Zeile ist der Link (Kreis, Text, Pfeil). */
function punkt({ key, optional }) {
  const kreis = el('span', { klasse: 'ei-kreis', 'aria-hidden': 'true' });
  const text = el('span', { klasse: 'ei-text', text: TEXTE.schritte[key] ?? key }, [
    optional ? el('span', { klasse: 'ei-optional', text: TEXTE.optional }) : null,
  ]);
  const ziel = ZIELE[key];
  const inhalt = ziel
    ? [el('a', { klasse: 'ei-link', href: ziel }, [kreis, text, ikon('chevron-right', 'k-ikon ei-pfeil')])]
    : [el('span', { klasse: 'ei-link' }, [kreis, text])];
  return el('li', { klasse: 'ei-punkt' }, inhalt);
}

/** Erledigte Punkte als eine ruhige Zeile „2 erledigt“ (kein Durchstreichen). */
function erledigtZeile(n) {
  return el('li', { klasse: 'ei-punkt ei-punkt--erledigt' }, [
    el('span', { klasse: 'ei-erledigt' }, [ikon('check', 'k-ikon ei-haken'), el('span', { text: TEXTE.erledigt(n) })]),
  ]);
}

function karte(stand, beimAusblenden) {
  const gesamt = stand.schritte.length;
  const erledigt = stand.schritte.filter((s) => s.erledigt).length;
  const titelId = 'ei-titel';
  const { svg, bogen } = ring();
  const fortschritt = el('span', {
    klasse: 'ei-fortschritt', role: 'progressbar', 'aria-labelledby': titelId,
    'aria-valuemin': '0', 'aria-valuemax': String(gesamt), 'aria-valuenow': String(erledigt),
    'aria-valuetext': TEXTE.fortschritt(erledigt, gesamt),
  }, [svg, el('span', { klasse: 'ei-zahl', 'aria-hidden': 'true', text: TEXTE.zahl(erledigt, gesamt) })]);
  const knopf = el('button', {
    type: 'button', klasse: 'k-knopf k-knopf--geist k-knopf--klein ei-ausblenden',
    'aria-label': TEXTE.ausblenden, title: TEXTE.ausblenden,
  }, [ikon('x')]);
  if (beimAusblenden) knopf.addEventListener('click', () => beimAusblenden(knopf));
  const offen = stand.schritte.filter((s) => !s.erledigt);
  const wurzel = el('div', { klasse: 'k-karte ei-karte' }, [
    el('div', { klasse: 'ei-kopf' }, [
      el('h2', { klasse: 'ei-titel', id: titelId, text: TEXTE.titel }),
      fortschritt,
      knopf,
    ]),
    el('ol', { klasse: 'ei-liste' }, [...offen.map(punkt), erledigt ? erledigtZeile(erledigt) : null]),
    MIT_UMZUG ? el('a', { klasse: 'ei-umzug k-link', href: UMZUG_ZIEL }, [
      ikon('upload', 'k-ikon ei-umzug-ikon'), el('span', { text: TEXTE.umzug }),
    ]) : null,
  ]);
  // Ring füllt sich nach dem Einfügen weich auf den neuen Wert (Übergang nur ohne reduzierte Bewegung, willkommen.css)
  const ziel = RING_U * (1 - (gesamt ? erledigt / gesamt : 0));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    bogen.setAttribute('stroke-dashoffset', ziel.toFixed(2));
  }));
  return wurzel;
}

/**
 * Zeigt die Karte "Einrichtung" im Container.
 * @param {HTMLElement} container z. B. <section id="einrichtung" hidden>
 * @param {object} [konto] Antwort von GET /api/konto/ich (für Rolle und Bestätigung)
 * @returns {Promise<boolean>} true, wenn die Karte sichtbar ist
 */
export async function zeigeEinrichtung(container, konto = null) {
  if (!container) return false;
  // Steuerberater und Mitarbeiter richten nichts ein (Firmendaten ändert nur der Inhaber);
  // unbestätigte Konten sehen erst den Hinweis zur E-Mail
  const keinInhaber = Boolean(konto?.company?.role) && konto.company.role !== 'owner';
  if (konto && (keinInhaber || konto.user?.emailVerified === false)) {
    if (konto.company?.role === 'accountant') merkeAus(true);
    container.hidden = true;
    container.replaceChildren();
    return false;
  }
  ladeStil();
  if (warSichtbar() && !container.querySelector('.ei-laedt')) {
    container.replaceChildren(skelett());
    container.hidden = false;
  }
  let stand;
  try {
    stand = await api('GET', '/api/konto/einrichtung');
  } catch {
    container.hidden = true;
    container.replaceChildren();
    return false;
  }
  if (!stand || !Array.isArray(stand.schritte) || stand.fertig || stand.ausgeblendet) {
    merkeAus(true);
    container.hidden = true;
    container.replaceChildren();
    return false;
  }
  merkeAus(false);
  stand = { ...stand, schritte: stand.schritte.filter((x) => !NICHT_ZEIGEN.has(x.key)) };
  const ausblenden = async (knopf) => {
    knopf.disabled = true;
    try {
      await api('PUT', '/api/konto/einrichtung', { ausgeblendet: true });
    } catch {
      knopf.disabled = false;
      return;
    }
    merkeAus(true);
    const k = container.firstElementChild;
    let schonWeg = false;
    const weg = () => {
      if (schonWeg) return;
      schonWeg = true;
      container.hidden = true;
      container.replaceChildren();
      // Der Knopf ist weg: Fokus auf die Überschrift der Seite statt ins Nichts
      const ziel = document.querySelector('main h1');
      if (ziel) { ziel.setAttribute('tabindex', '-1'); ziel.focus({ preventScroll: true }); }
    };
    if (!k || matchMedia('(prefers-reduced-motion: reduce)').matches) { weg(); return; }
    k.classList.remove('einblenden');
    k.classList.add('ei-weg');
    k.addEventListener('transitionend', weg, { once: true });
    setTimeout(weg, 360); // etwas länger als --dauer-mittel, falls transitionend ausbleibt
  };
  container.replaceChildren(karte(stand, ausblenden));
  container.hidden = false;
  return true;
}
