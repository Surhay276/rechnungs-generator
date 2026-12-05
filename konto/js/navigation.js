// Gemeinsame Navigation aller angemeldeten Konto-Seiten (Übersicht, Rechnungen, Kunden, Angebote, Serien, Archiv, Export, Team).
// Ab 900 px: feste Seitenleiste links unter dem Kopf. Darunter: Tab-Leiste unten mit „Mehr“ (Blatt von unten)
// und rundem Knopf „Neue Rechnung“. Füllt <nav id="k-nav"> (legt es nach header.k-kopf an, falls es fehlt).
// Rollen: firmenwahl.js setzt <html data-rolle> und meldet „konto:firma“. Steuerberater sehen nur
// Übersicht, Rechnungen, Kunden (lesend), Archiv und Export; Elemente mit data-schreibt blendet konto.css für sie aus.
// Ausgabe ins DOM nur über createElement und textContent (strenge CSP).
//
// Schnittstelle für Seiten:
//   ich()          Promise mit der Antwort von GET /api/konto/ich (nur ein Aufruf pro Seite, danach aus dem Zwischenspeicher)
//   backupSlot()   liefert <div id="nav-backup" hidden> (Seitenleiste am Desktop, oben im Blatt „Mehr“ auf dem Handy)
//   abmelden()     meldet ab und springt zur Anmeldung
//   vorladen(href) lädt eine Konto-Seite mit Stilen und Modulen vor (Hover, Antippen, Fokus und Leerlauf rufen es selbst auf)
//
// Ereignis für das Daten-Vorladen: beim ersten Vorladen einer Seite meldet navigation.js auf window
//   'saldwell:vorladen' mit detail { bereich, href, grund }   (grund: 'absicht' oder 'leerlauf')
// bereich ist die id aus NAV_BEREICHE (z. B. 'rechnungen') oder null, href der Pfad ohne Anker.
import { api } from './api.js';
import { ladeIchMitCache, ladeMitCache } from './zwischenspeicher.js';
import { ikon } from './ikonen.js';
// Ruhige Tarif-Karte mit Upgrade-Link (nur Free und Plus) und einheitliche Sperr-Kästen: upgrade-ui.js
import { tarifKarteElement, tarifZeileElement, karteGezeigt, starteUpgradeHinweise } from './upgrade-ui.js';
import { raeumeLokalAuf, nurLokal } from './anmelde-weg.js';
// Ruhiger Hinweis ab 7 Tagen vor dem Ende der Testphase (Regeln in abo-logik.js)
import { starteTestBanner } from './abo-banner.js';
// Offline und wieder online als Toast (zustaende.js)
import { verbindungMelden } from './zustaende.js';

const BREIT = '(min-width: 900px)';
const STB = 'accountant';

// Symbole aus dem gemeinsamen Lucide-Satz (konto/js/ikonen.js), je Bereich eins
const SYMBOL = {
  uebersicht: 'house',
  rechnungen: 'file-text',
  kunden: 'users',
  angebote: 'file-pen-line',
  serien: 'repeat',
  archiv: 'archive',
  export: 'download',
  backup: 'cloud',
  team: 'user-plus',
  abo: 'credit-card',
  einstellungen: 'settings',
};

// stb: auch für Steuerberater sichtbar
const BEREICHE = [
  { id: 'uebersicht', text: 'Übersicht', href: '/konto/', stb: true },
  { id: 'rechnungen', text: 'Rechnungen', href: '/konto/rechnungen.html', stb: true },
  { id: 'kunden', text: 'Kunden', href: '/konto/kunden.html', stb: true },
  { id: 'angebote', text: 'Angebote', href: '/konto/angebote.html', stb: false },
  { id: 'serien', text: 'Serien', href: '/konto/serien.html', stb: false },
];
const ABLAGE = [
  { id: 'archiv', text: 'Archiv', href: '/konto/archiv.html', stb: true },
  { id: 'export', text: 'Export', href: '/konto/export.html', stb: true },
];
// Nur im Blatt „Mehr“ (die Seitenleiste zeigt die Sicherung schon unten als kleine Karte): führt zur Karte
// „Cloud-Backup“ hat eine eigene Seite (konto/cloud.html)
const BACKUP = { id: 'backup', text: 'Cloud-Backup', href: '/konto/cloud.html', stb: true };
const KONTO = [
  { id: 'team', text: 'Team', href: '/konto/team.html', stb: false },
  // Tarif, Abo und eigene Rechnungen (Phase H); Mitarbeiter sehen dort den Tarif des Inhabers
  { id: 'abo', text: 'Tarif und Abo', href: '/konto/abo.html', stb: false },
  // Ein Ort für alles, was man selten braucht: Darstellung, Daten mitbringen, Daten herunterladen, Konto löschen
  { id: 'einstellungen', text: 'Einstellungen', href: '/konto/einstellungen.html', stb: true },
];
const ALLE = [...BEREICHE, ...ABLAGE, ...KONTO];
// Tabs unten auf dem Handy; der Rest steckt im Blatt „Mehr“ (Angebote dort zuerst)
const TABS = ['uebersicht', 'rechnungen', 'kunden'];
const TABS_STB = ['uebersicht', 'rechnungen', 'archiv'];
// Nach dem Laden im Leerlauf vorladen: die Bereiche, zwischen denen man am häufigsten wechselt
const HAUPT = ['uebersicht', 'rechnungen', 'kunden'];

export const NAV_BEREICHE = [...ALLE, BACKUP].map(({ id, text, href, stb }) => ({ id, text, href, stb }));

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

// ---------- Konto einmal laden ----------
let ichVersprechen = null;

/** GET /api/konto/ich, nur einmal pro Seite. Fehler werden weitergereicht (nächster Aufruf versucht es erneut). */
export function ich() {
  // 'saldwell:ich': sprache.js gleicht damit die Sprache mit user.locale ab (ohne eigene Anfrage)
  ichVersprechen ??= ladeIchMitCache().then((d) => { dispatchEvent(new CustomEvent('saldwell:ich', { detail: d })); return d; }).catch((err) => {
    ichVersprechen = null;
    throw err;
  });
  return ichVersprechen;
}

const LETZTER_ABGLEICH_MS = 4000;

/** Hat die Seite die Cloud-Brücke (Editor), einen letzten Abgleich versuchen, höchstens LETZTER_ABGLEICH_MS. */
async function letzterAbgleich() {
  const abgleich = globalThis.saldwellLetzterAbgleich;
  if (typeof abgleich !== 'function') return;
  await Promise.race([
    Promise.resolve().then(abgleich).catch(() => {}),
    new Promise((r) => { setTimeout(r, LETZTER_ABGLEICH_MS); }),
  ]);
}

/** Rückfrage, wenn Daten nur in diesem Browser liegen. Erfüllt sich mit true (trotzdem abmelden) oder false. */
function frageNurLokal({ rechnungen }) {
  return new Promise((antwort) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'k-abmelden-dialog';
    dialog.setAttribute('aria-labelledby', 'k-abmelden-titel');
    const titel = document.createElement('h2');
    titel.id = 'k-abmelden-titel';
    titel.textContent = 'Noch nicht in der Cloud';
    const text = document.createElement('p');
    text.textContent = rechnungen
      ? 'In diesem Browser liegen Rechnungen, die noch nicht in der Cloud sind. Beim Abmelden werden sie hier gelöscht.'
      : 'In diesem Browser liegen Kunden, die noch nicht in der Cloud sind. Beim Abmelden werden sie hier gelöscht.';
    const knoepfe = document.createElement('div');
    knoepfe.className = 'k-abmelden-knoepfe';
    const bleiben = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit', text: 'Angemeldet bleiben' });
    const weg = el('button', { type: 'button', klasse: 'k-knopf', text: 'Trotzdem abmelden' });
    knoepfe.append(bleiben, weg);
    dialog.append(titel, text, knoepfe);
    let ergebnis = false;
    bleiben.addEventListener('click', () => dialog.close());
    weg.addEventListener('click', () => { ergebnis = true; dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); antwort(ergebnis); });
    document.body.append(dialog);
    try { dialog.showModal(); } catch { dialog.remove(); antwort(true); return; }
    bleiben.focus();
  });
}

/**
 * Abmelden wie in der Übersicht: letzter Abgleich (nur mit Cloud-Brücke), bei Daten nur in diesem Browser
 * nachfragen, Sitzung beenden, lokale Editor-Daten und Cloud-Merker löschen (anmelde-weg.js), zur Anmeldung.
 */
export async function abmelden(knopf) {
  knopf?.setAttribute('aria-busy', 'true');
  await letzterAbgleich();
  let offen = { rechnungen: 0, kunden: 0 };
  try { offen = nurLokal(await import('./sync-logik.js')); } catch { /* Prüfung ist optional */ }
  if ((offen.rechnungen || offen.kunden) && !(await frageNurLokal(offen))) {
    knopf?.removeAttribute('aria-busy');
    return;
  }
  try { await api('POST', '/api/konto/abmelden'); } catch { /* trotzdem weiter */ }
  await raeumeLokalAuf();
  location.replace('/konto/anmelden.html');
}

/** Welcher Bereich gehört zur aktuellen Adresse? */
export function aktiverBereich(pfad = location.pathname) {
  const p = pfad.replace(/\/index\.html$/, '/').replace(/\/+$/, '/');
  if (p === '/konto/' || p === '/konto') return 'uebersicht';
  if (p === '/konto/senden.html') return 'rechnungen'; // Senden gehört zu den Rechnungen
  if (p === '/konto/email-aendern.html' || p === '/konto/passwort-aendern.html') return 'einstellungen';
  return ALLE.find((b) => b.href === p)?.id ?? null;
}

// ---------- Aufbau ----------
let teile = null;

function punkt(b, aktiv, klasse, pfeil = false, zusatz = null) {
  const ist = b.id === aktiv;
  return el('a', {
    klasse, href: b.href, 'aria-current': ist ? 'page' : null, 'data-bereich': b.id, 'data-ohne-stb': b.stb ? null : true,
  }, [
    ikon(SYMBOL[b.id]),
    el('span', { klasse: `${klasse}-text`, text: b.text }),
    zusatz,
    // Im Blatt „Mehr“ zeigt ein Pfeil rechts, dass die Zeile weiterführt (wie in Qonto und iOS-Listen)
    pfeil ? ikon('chevron-right', 'k-ikon k-nav-pfeil') : null,
  ]);
}

function liste(bereiche, aktiv, klasse) {
  return el('ul', { klasse: 'k-nav-liste', role: 'list' }, bereiche.map((b) => el('li', {}, [punkt(b, aktiv, klasse)])));
}

// Ruhige Trennlinie statt Gruppenüberschrift (Untitled UI: Überschriften nur, wo nötig)
function trenner() {
  return el('hr', { klasse: 'k-nav-trenner' });
}

// Nutzerbereich in einer Zeile: Initiale, E-Mail, Abmelden als Symbol (Name per aria-label und title)
function kontoZeile(id) {
  const avatar = el('span', { klasse: 'k-nav-avatar', 'data-nav-avatar': true, 'aria-hidden': 'true' });
  const email = el('p', { klasse: 'k-nav-email', 'data-nav-email': true, text: '' });
  const knopf = el('button', { type: 'button', klasse: 'k-nav-abmelden', id, 'aria-label': 'Abmelden', title: 'Abmelden' }, [ikon('log-out')]);
  knopf.addEventListener('click', () => abmelden(knopf));
  return el('div', { klasse: 'k-nav-konto' }, [avatar, email, knopf]);
}

function baueLeiste(aktiv, slot) {
  const neu = el('a', { klasse: 'k-knopf k-knopf--block k-nav-neu', href: '/?neu=rechnung', 'data-schreibt': true }, [ikon('plus'), el('span', { text: 'Neue Rechnung' })]);
  // Untitled UI: Kopf (Neue Rechnung) und Fuß (Tarif-Karte, Nutzerzeile) stehen fest, nur die Mitte scrollt bei Bedarf
  return el('div', { klasse: 'k-nav-leiste' }, [
    neu,
    el('div', { klasse: 'k-nav-mitte' }, [
      liste(BEREICHE, aktiv, 'k-nav-punkt'),
      trenner(),
      liste(ABLAGE, aktiv, 'k-nav-punkt'),
      trenner(),
      liste(KONTO, aktiv, 'k-nav-punkt'),
    ]),
    el('div', { klasse: 'k-nav-unten' }, [slot, kontoZeile('k-nav-abmelden')]),
  ]);
}

function baueTabs(aktiv) {
  const tabs = [...new Set([...TABS, ...TABS_STB])].map((id) => {
    const b = ALLE.find((x) => x.id === id);
    const a = punkt(b, aktiv, 'k-nav-tab');
    // Archiv ist nur für Steuerberater ein eigener Tab, Kunden nur für alle anderen; der Rest steckt unter „Mehr“
    if (!TABS.includes(id)) a.setAttribute('data-nur-stb', '');
    if (!TABS_STB.includes(id)) a.setAttribute('data-ohne-stb', '');
    return el('li', {}, [a]);
  });
  const imBlatt = !TABS.includes(aktiv) && aktiv != null;
  const mehr = el('button', {
    type: 'button', klasse: `k-nav-tab k-nav-mehr${imBlatt ? ' ist-aktiv' : ''}`, id: 'k-nav-mehr',
    'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'k-nav-blatt',
  }, [ikon('ellipsis'), el('span', { klasse: 'k-nav-tab-text', text: 'Mehr' })]);
  tabs.push(el('li', {}, [mehr]));
  const leiste = el('div', { klasse: 'k-nav-tabs' }, [el('ul', { klasse: 'k-nav-tab-liste', role: 'list' }, tabs)]);
  // Runder Knopf nur dort, wo man arbeitet; auf Ablage- und Konto-Seiten (Archiv, Export, Team, Einstellungen) läge er nur im Weg
  const fab = el('a', {
    klasse: 'k-nav-fab', href: '/?neu=rechnung', 'aria-label': 'Neue Rechnung', title: 'Neue Rechnung', 'data-schreibt': true,
    hidden: [...ABLAGE, ...KONTO].some((b) => b.id === aktiv),
  }, [ikon('plus')]);
  return { leiste, mehr, fab };
}

function blattGruppe(bereiche, aktiv) {
  const ul = el('ul', { klasse: 'k-nav-liste k-nav-blatt-liste', role: 'list' }, bereiche.map((b) => {
    // Cloud-Backup zeigt rechts den Stand „2 von 3“, sobald zeigeBackupMini die Zahlen hat (keine eigene Anfrage)
    const zusatz = b.id === BACKUP.id ? el('span', { klasse: 'k-nav-zaehler', 'data-nav-backup-zahl': true, hidden: true }) : null;
    const a = punkt(b, aktiv, 'k-nav-punkt', true, zusatz);
    // Archiv hat bei Steuerberatern einen eigenen Tab, Kunden bei allen anderen
    if (TABS_STB.includes(b.id)) a.setAttribute('data-ohne-stb', '');
    if (TABS.includes(b.id)) a.setAttribute('data-nur-stb', '');
    return el('li', {}, [a]);
  }));
  return el('div', { klasse: 'k-nav-blatt-gruppe' }, [ul]);
}

function baueBlatt(aktiv) {
  // Alles, was nicht für beide Rollen ein Tab ist, in drei Listen ohne Überschriften; Abmelden ganz unten
  const imBlatt = (liste) => liste.filter((b) => !(TABS.includes(b.id) && TABS_STB.includes(b.id)));
  const zu = el('button', { type: 'button', klasse: 'k-nav-zu', 'aria-label': 'Schließen' }, [ikon('x')]);
  const innen = el('div', { klasse: 'k-nav-blatt-innen' }, [
    // Griff: zeigt, dass man das Blatt nach unten wegziehen kann (verdrahteWischen)
    el('div', { klasse: 'k-nav-griff', 'aria-hidden': 'true' }),
    el('div', { klasse: 'k-nav-blatt-kopf' }, [el('h2', { klasse: 'k-nav-blatt-titel', id: 'k-nav-blatt-titel', text: 'Mehr' }), zu]),
    blattGruppe(imBlatt(BEREICHE), aktiv),
    blattGruppe([...imBlatt(ABLAGE), BACKUP], aktiv),
    blattGruppe(imBlatt(KONTO), aktiv),
    // Tarif-Chip und Upgrade knapp über dem Abmelden (füllt zeigeBackupMini; die Zahl steht schon bei Cloud-Backup)
    el('div', { klasse: 'k-nav-blatt-tarif', 'data-nav-tarif': true, hidden: true }),
    kontoZeile('k-nav-abmelden-blatt'),
  ]);
  const dlg = el('dialog', { klasse: 'k-nav-blatt', id: 'k-nav-blatt', 'aria-labelledby': 'k-nav-blatt-titel' }, [innen]);
  zu.addEventListener('click', () => schliesseBlatt());
  return dlg;
}

// ---------- Blatt „Mehr“ ----------
const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function oeffneBlatt() {
  const { blatt, mehr } = teile;
  if (blatt.open) return;
  blatt.classList.remove('schliesst');
  blatt.showModal();
  mehr.setAttribute('aria-expanded', 'true');
  blatt.querySelector('.k-nav-zu')?.focus();
}

// Lage beim Ziehen zurücksetzen (Blatt und Hintergrund)
function zugZuruecksetzen(blatt) {
  blatt.classList.remove('zieht', 'federt');
  blatt.style.removeProperty('translate');
  blatt.style.removeProperty('--k-nav-zug');
}

function schliesseBlatt() {
  const { blatt } = teile;
  if (!blatt.open || blatt.classList.contains('schliesst')) return;
  if (ruhig()) { zugZuruecksetzen(blatt); blatt.close(); return; }
  // Nach dem Ziehen läuft die Animation von der aktuellen Lage aus weiter nach unten (translate bleibt bis zum Ende)
  blatt.classList.remove('zieht', 'federt');
  blatt.classList.add('schliesst');
  let fertig = false;
  const zu = () => {
    if (fertig) return;
    fertig = true;
    blatt.classList.remove('schliesst');
    zugZuruecksetzen(blatt);
    if (blatt.open) blatt.close();
  };
  blatt.addEventListener('animationend', zu, { once: true });
  setTimeout(zu, 260);
}

function verdrahteBlatt() {
  const { blatt, mehr } = teile;
  mehr.addEventListener('click', oeffneBlatt);
  // Escape: mit Animation schließen statt hart
  blatt.addEventListener('cancel', (e) => { e.preventDefault(); schliesseBlatt(); });
  let aussen = false;
  blatt.addEventListener('pointerdown', (e) => { aussen = e.target === blatt; });
  blatt.addEventListener('click', (e) => { if (aussen && e.target === blatt) schliesseBlatt(); aussen = false; });
  blatt.addEventListener('close', () => {
    mehr.setAttribute('aria-expanded', 'false');
    zugZuruecksetzen(blatt);
    // Cloud-Backup auf der Übersicht selbst: zur Karte springen und den Fokus dorthin geben, sonst zurück auf „Mehr“
    const ziel = sprungZiel && document.getElementById(sprungZiel);
    sprungZiel = null;
    if (ziel) {
      if (!ziel.hasAttribute('tabindex')) ziel.setAttribute('tabindex', '-1');
      ziel.scrollIntoView({ block: 'start', behavior: ruhig() ? 'auto' : 'smooth' });
      ziel.focus({ preventScroll: true });
      history.replaceState(null, '', `#${ziel.id}`);
    } else {
      mehr.focus();
    }
  });
  verdrahteWischen(blatt);
  // Wird der Bildschirm breit, braucht es das Blatt nicht mehr
  matchMedia(BREIT).addEventListener('change', (e) => { if (e.matches && blatt.open) blatt.close(); });
}

let sprungZiel = null;

// ---------- Blatt per Runterwischen schließen ----------
// Wie Bottom Sheets in iOS und Material 3: am Griff und Kopf immer, im Inhalt nur, wenn er ganz oben steht.
// Das Blatt folgt dem Finger, der Hintergrund blendet mit. Losgelassen nach mehr als einem Viertel der Höhe
// oder mit schnellem Wisch nach unten: schließen; sonst federt es zurück. Finger über Touch-Ereignisse
// (preventDefault hält den Browser vom Scrollen ab), Maus und Stift über Pointer-Ereignisse nur an Griff und Kopf.
const WISCH_SCHWELLE = 6; // px, ab hier gilt die Bewegung als Ziehen (ein Tipp auf X bleibt ein Tipp)
const WISCH_ANTEIL = 0.25; // Anteil der Blatthöhe, ab dem das Blatt beim Loslassen schließt
const WISCH_TEMPO = 0.5; // px pro ms, schneller Wisch schließt auch bei kurzem Weg

function verdrahteWischen(blatt) {
  let zug = null; // { start, zeit, vonInhalt, aktiv, dy, letzteY, letzteZeit, tempo }
  const amGriff = (ziel) => ziel instanceof Element && !!ziel.closest('.k-nav-griff, .k-nav-blatt-kopf');

  const beginne = (y, ziel) => {
    if (!blatt.open || blatt.classList.contains('schliesst')) return;
    const vonInhalt = !amGriff(ziel);
    if (vonInhalt && blatt.scrollTop > 0) return;
    const jetzt = performance.now();
    zug = { start: y, zeit: jetzt, vonInhalt, aktiv: false, dy: 0, letzteY: y, letzteZeit: jetzt, tempo: 0 };
  };

  // true: Bewegung gehört dem Blatt (Aufrufer verhindert dann das Scrollen)
  const bewege = (y) => {
    if (!zug) return false;
    const dy = y - zug.start;
    if (!zug.aktiv) {
      if (zug.vonInhalt && (dy < -WISCH_SCHWELLE || blatt.scrollTop > 0)) { zug = null; return false; }
      if (dy < WISCH_SCHWELLE) return false;
      zug.aktiv = true;
      zug.start = y; // ab hier ohne Sprung um die Schwelle
      blatt.classList.remove('federt');
      blatt.classList.add('zieht');
    }
    const jetzt = performance.now();
    const roh = y - zug.start;
    // Nach oben nur mit viel Widerstand (das Blatt sitzt schon ganz oben)
    zug.dy = roh >= 0 ? roh : -Math.min(24, Math.sqrt(-roh) * 2);
    if (jetzt > zug.letzteZeit) zug.tempo = (y - zug.letzteY) / (jetzt - zug.letzteZeit);
    zug.letzteY = y;
    zug.letzteZeit = jetzt;
    const hoehe = blatt.getBoundingClientRect().height || 1;
    blatt.style.translate = `0 ${zug.dy}px`;
    blatt.style.setProperty('--k-nav-zug', String(Math.max(0, Math.min(1, 1 - Math.max(0, zug.dy) / hoehe)).toFixed(3)));
    return true;
  };

  const ende = () => {
    if (!zug) return;
    const { aktiv, dy, tempo } = zug;
    zug = null;
    if (!aktiv) return;
    // Ein Klick nach dem Ziehen (Maus) soll keinen Eintrag öffnen
    // (Finger lösen nach preventDefault meist keinen Klick aus: der Wächter räumt sich darum selbst weg)
    const schlucke = (e) => { e.preventDefault(); e.stopPropagation(); };
    blatt.addEventListener('click', schlucke, { capture: true, once: true });
    setTimeout(() => blatt.removeEventListener('click', schlucke, { capture: true }), 300);
    const hoehe = blatt.getBoundingClientRect().height || 1;
    if (dy > hoehe * WISCH_ANTEIL || (tempo > WISCH_TEMPO && dy > 24)) {
      schliesseBlatt();
      return;
    }
    // Zurückfedern
    blatt.classList.remove('zieht');
    if (ruhig()) { zugZuruecksetzen(blatt); return; }
    blatt.classList.add('federt');
    blatt.style.translate = '0 0';
    blatt.style.setProperty('--k-nav-zug', '1');
    let fertig = false;
    const zurueck = () => {
      if (fertig) return;
      fertig = true;
      if (!blatt.classList.contains('schliesst')) zugZuruecksetzen(blatt);
    };
    blatt.addEventListener('transitionend', zurueck, { once: true });
    setTimeout(zurueck, 400);
  };

  // Finger
  blatt.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { zug = null; return; }
    beginne(e.touches[0].clientY, e.target);
  }, { passive: true });
  blatt.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1) return;
    if (bewege(e.touches[0].clientY) && e.cancelable) e.preventDefault();
  }, { passive: false });
  blatt.addEventListener('touchend', ende);
  blatt.addEventListener('touchcancel', ende);

  // Maus und Stift: nur Griff und Kopf
  blatt.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.button !== 0 || !amGriff(e.target)) return;
    beginne(e.clientY, e.target);
    const id = e.pointerId;
    const bei = (ev) => {
      if (ev.pointerId !== id) return;
      // Fangen erst beim echten Ziehen, sonst landet der Klick auf X beim Kopf statt beim Knopf
      if (bewege(ev.clientY) && !blatt.hasPointerCapture(id)) blatt.setPointerCapture(id);
    };
    const los = (ev) => {
      if (ev.pointerId !== id) return;
      blatt.removeEventListener('pointermove', bei);
      blatt.removeEventListener('pointerup', los);
      blatt.removeEventListener('pointercancel', los);
      ende();
    };
    blatt.addEventListener('pointermove', bei);
    blatt.addEventListener('pointerup', los);
    blatt.addEventListener('pointercancel', los);
  });
}

// Die Sicherung steht nur in der Seitenleiste (Desktop). Auf dem Handy bleibt das Blatt „Mehr“ eine reine
// Liste von Bereichen; die Zahl steht ohnehin auf der Übersicht.
function platziereSlot() {
  const { slot, leiste } = teile;
  const ziel = leiste.querySelector('.k-nav-unten');
  if (slot.parentElement !== ziel) ziel.querySelector('.k-nav-konto').before(slot);
}

// ---------- Rollen ----------
function rolleAnwenden(rolle) {
  const stb = rolle === STB;
  teile.nav.querySelectorAll('[data-ohne-stb]').forEach((e) => { e.closest('li').hidden = stb; });
  teile.nav.querySelectorAll('[data-nur-stb]').forEach((e) => { e.closest('li').hidden = !stb; });
  // „Mehr“ leuchtet, wenn die aktuelle Seite für diese Rolle im Blatt steckt
  const aktiv = aktiverBereich();
  teile.mehr.classList.toggle('ist-aktiv', aktiv != null && !(stb ? TABS_STB : TABS).includes(aktiv));
}

function zeigeEmail(email) {
  teile.nav.querySelectorAll('[data-nav-email]').forEach((p) => {
    p.textContent = email;
    p.title = email;
  });
  teile.nav.querySelectorAll('[data-nav-avatar]').forEach((a) => { a.textContent = email.trim().charAt(0).toUpperCase(); });
}

/** Baut die Navigation einmal auf (mehrfacher Aufruf ist harmlos). */
/** Sprunglink „Zum Inhalt“ (WCAG 2.4.1) vor Kopf und Navigation, sichtbar erst mit Tastaturfokus */
function baueSprunglink() {
  const inhalt = document.getElementById('inhalt');
  if (!inhalt || document.querySelector('.k-sprunglink')) return;
  const sprung = el('a', { klasse: 'k-sprunglink', href: '#inhalt', text: 'Zum Inhalt' });
  sprung.addEventListener('click', (e) => {
    e.preventDefault();
    if (!inhalt.hasAttribute('tabindex')) inhalt.setAttribute('tabindex', '-1');
    inhalt.focus();
  });
  document.body.prepend(sprung);
}

// ---------- Runder Knopf „Neue Rechnung“ (Handy) ----------
// Beim Herunterscrollen ausblenden (wie in Material-Apps), beim Hochscrollen, ganz oben und am Seitenende zeigen.
// So liegt er nicht dauerhaft über „Weiter“ oder „Alle ansehen“ am rechten Rand der Karten.
function verdrahteFab(fab) {
  let letzte = scrollY;
  let geplant = false;
  const pruefe = () => {
    geplant = false;
    const y = scrollY;
    const unten = innerHeight + y >= document.documentElement.scrollHeight - 8;
    if (y < 80 || unten || y < letzte - 8) fab.classList.remove('ist-weg');
    else if (y > letzte + 8) fab.classList.add('ist-weg');
    else return; // kleine Bewegung: Stand und Bezugspunkt behalten
    letzte = y;
  };
  addEventListener('scroll', () => {
    if (geplant) return;
    geplant = true;
    requestAnimationFrame(pruefe);
  }, { passive: true });
}

export function baueNavigation() {
  if (teile) return teile;
  let nav = document.getElementById('k-nav');
  if (!nav) {
    nav = el('nav', { klasse: 'k-nav', id: 'k-nav', 'aria-label': 'Bereiche' });
    const kopf = document.querySelector('header.k-kopf');
    if (kopf) kopf.after(nav); else document.body.prepend(nav);
  }
  document.body.classList.add('k-seite--nav');
  baueSprunglink();
  const aktiv = aktiverBereich();
  const slot = document.getElementById('nav-backup') ?? el('div', { id: 'nav-backup', klasse: 'k-nav-backup', hidden: true });
  slot.classList.add('k-nav-backup');
  const leiste = baueLeiste(aktiv, slot);
  const { leiste: tabs, mehr, fab } = baueTabs(aktiv);
  const blatt = baueBlatt(aktiv);
  nav.replaceChildren(leiste, tabs, fab, blatt);
  teile = { nav, leiste, tabs, mehr, fab, blatt, slot };

  verdrahteBlatt();
  verdrahteFab(fab);
  platziereSlot();
  matchMedia(BREIT).addEventListener('change', platziereSlot);

  verdrahteVorladen();
  // Aus dem Back-Forward-Cache zurück: Blatt und runden Knopf in Ruhe zeigen (die Seite steht wie verlassen da)
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    if (blatt.open) { blatt.classList.remove('schliesst'); zugZuruecksetzen(blatt); blatt.close(); }
    fab.classList.remove('ist-weg');
  });
  try { performance.mark('k-nav-fertig'); } catch { /* ohne Messpunkt */ }

  rolleAnwenden(document.documentElement.dataset.rolle ?? null);
  document.addEventListener('konto:firma', (e) => {
    rolleAnwenden(e.detail?.rolle ?? document.documentElement.dataset.rolle ?? null);
    // Steuerberatung sieht keinen Upgrade-Link: Karte mit der neuen Rolle neu bauen
    if (letzterStand) zeigeBackupMini(letzterStand);
  });
  starteUpgradeHinweise();

  // Kopfhöhe für die Lage der Seitenleiste merken
  const kopf = document.querySelector('header.k-kopf');
  if (kopf && 'ResizeObserver' in window) {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--k-kopf-hoehe', `${Math.round(kopf.getBoundingClientRect().height)}px`);
    }).observe(kopf);
  }

  ich().then((daten) => { if (daten?.user?.email) zeigeEmail(daten.user.email); }).catch(() => { /* Seite kümmert sich */ });
  // Tarif-Karte mit Backup-Stand auf jeder Seite, auch auf der Übersicht (überall gleich, Surhay 05.12.).
  // Die Übersicht hat dieselben Zahlen schon aus /api/dashboard und ruft zeigeBackupMini selbst auf (eine Anfrage weniger).
  if (aktiv !== 'uebersicht') {
    // Aus dem Zwischenspeicher sofort, frische Zahlen zeichnen die Karte neu
    ladeMitCache('/api/nutzung', { beiFrisch: (n) => { if (n) zeigeBackupMini(n); } })
      .then((n) => { if (n && !slot.childElementCount) zeigeBackupMini(n); }).catch(() => { /* ohne Anzeige */ });
  }
  // Erst nach der Rolle (firmenwahl.js): die Steuerberatung sieht keinen Hinweis
  if (document.documentElement.dataset.rolle) starteTestBanner();
  else document.addEventListener('konto:firma', () => starteTestBanner(), { once: true });
  return teile;
}

// ---------- Vorladen ----------
// Wechsel zwischen den Bereichen sollen sich sofort anfühlen. Sobald klar ist, wohin es geht (Maus ruht
// 65 ms auf einem Link, Finger oder Maustaste drückt, Tastaturfokus), holt vorladen() die Zielseite samt
// Stilen und Modulen in den HTTP-Cache: die Module werden gelesen, um ihre Importe zu finden, so muss der
// Browser die Kette der Module beim Klick nicht erst Stufe für Stufe über das Netz aufdecken.
// Nach dem Laden kommen im Leerlauf die Hauptbereiche dazu, nur nicht bei „Daten sparen“ oder 2G.
// Jede Adresse nur einmal je Seite.
// Warum fetch und kein <link rel="prefetch">: Konto-HTML kommt mit „Cache-Control: no-cache“, Chrome
// prüft die vorgeladene Seite beim Klick trotzdem neu (gemessen), Safari kennt rel=prefetch nicht. Ein Abruf
// per fetch füllt den Cache in allen Browsern gleich (mit ?v= versionierte Dateien dann ganz ohne Netz).
// Speculation Rules (Prerender) gingen nur inline oder per HTTP-Kopf: die CSP (script-src 'self') verbietet
// Inline-Regeln (geprüft), daher hier ohne.
const VORLADE_VERZUG = 65; // ms Hover, bevor vorgeladen wird (kurzes Überstreichen lädt nichts)
const TEILE_GRENZE = 40; // höchstens so viele Stile und Module je Zielseite
const vorgeladen = new Set();
const bekannteTeile = new Set();

function sparsam() {
  const c = navigator.connection;
  return Boolean(c && (c.saveData || /2g$/.test(c.effectiveType ?? '')));
}

/** Pfad (mit Suche, ohne Anker) einer Konto-Seite oder der App-Startseite; null für alles andere. */
function vorladeZiel(href) {
  let url;
  try { url = new URL(href, location.href); } catch { return null; }
  if (url.origin !== location.origin) return null;
  const istKonto = url.pathname === '/konto/' || (url.pathname.startsWith('/konto/') && url.pathname.endsWith('.html'));
  if (!istKonto && url.pathname !== '/') return null;
  if (url.pathname === location.pathname && url.search === location.search) return null; // schon hier
  return url.pathname + url.search;
}

// Leise im Hintergrund holen; Fehler sind egal (dann lädt der Klick wie immer)
const hole = (url) => fetch(url, { credentials: 'same-origin', priority: 'low' }).catch(() => null);

/**
 * Lädt eine Seite vor (einmal je Adresse) und meldet 'saldwell:vorladen' für das Daten-Vorladen.
 * @param {string} href  Ziel, z. B. '/konto/rechnungen.html'
 * @param {{ grund?: 'absicht' | 'leerlauf' }} [optionen]
 * @returns {boolean} true, wenn jetzt vorgeladen wird
 */
export function vorladen(href, { grund = 'absicht' } = {}) {
  const ziel = vorladeZiel(href);
  if (!ziel || vorgeladen.has(ziel)) return false;
  vorgeladen.add(ziel);
  const bereich = aktiverBereich(new URL(ziel, location.href).pathname);
  dispatchEvent(new CustomEvent('saldwell:vorladen', { detail: { bereich, href: ziel, grund } }));
  if (sparsam()) return true;
  // Die App unter / ist groß und hat ihren eigenen Cache: dort nur die Seite selbst
  if (ziel.startsWith('/konto/')) vorladenTeile(ziel).catch(() => { /* nur ein Vorteil */ });
  else hole(ziel);
  return true;
}

// Was diese Seite schon geladen hat, liegt im Cache und braucht kein Vorladen
function merkeGeladenes() {
  if (bekannteTeile.size) return;
  for (const e of performance.getEntriesByType?.('resource') ?? []) bekannteTeile.add(e.name);
  for (const e of document.querySelectorAll('script[src], link[href]')) bekannteTeile.add(e.src || e.href);
}

const IMPORT = /(?:\bfrom|\bimport)\s*['"](\.{1,2}\/[^'"]+)['"]/g;

async function vorladenTeile(seite) {
  merkeGeladenes();
  const antwort = await hole(seite);
  if (!antwort?.ok || !(antwort.headers.get('content-type') ?? '').includes('text/html')) return;
  const doc = new DOMParser().parseFromString(await antwort.text(), 'text/html');
  const basis = new URL(seite, location.href);
  let offen = [...doc.querySelectorAll('script[src], link[rel="stylesheet"][href], link[rel="modulepreload"][href]')]
    .map((e) => new URL(e.getAttribute('src') ?? e.getAttribute('href'), basis));
  let anzahl = 0;
  while (offen.length && anzahl < TEILE_GRENZE) {
    const runde = [...new Map(offen.map((u) => [u.href, u])).values()]
      .filter((u) => u.origin === location.origin && !bekannteTeile.has(u.href)).slice(0, TEILE_GRENZE - anzahl);
    for (const u of runde) bekannteTeile.add(u.href);
    anzahl += runde.length;
    const funde = await Promise.all(runde.map(async (u) => {
      const r = await hole(u.href);
      if (!r?.ok) return [];
      // Ganz lesen, sonst landet die Datei nicht sicher im Cache. Module nach Importen durchsuchen.
      const text = await r.text().catch(() => '');
      return u.pathname.endsWith('.js') ? [...text.matchAll(IMPORT)].map((m) => new URL(m[1], u)) : [];
    }));
    offen = funde.flat();
  }
}

function verdrahteVorladen() {
  let zeit = null;
  let wartet = null; // Link, für den der Hover-Zeitgeber läuft
  const linkAus = (ziel) => (ziel instanceof Element ? ziel.closest('a[href]') : null);
  const passt = (a) => a && !a.hasAttribute('download') && (!a.target || a.target === '_self');
  const sofort = (e) => { const a = linkAus(e.target); if (passt(a)) vorladen(a.href); };
  // Maus: erst nach kurzem Verweilen; Finger, Stift und Tastatur: sofort
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const a = linkAus(e.target);
    if (!passt(a) || a === wartet) return;
    clearTimeout(zeit);
    wartet = a;
    zeit = setTimeout(() => { wartet = null; vorladen(a.href); }, VORLADE_VERZUG);
  }, { passive: true });
  document.addEventListener('pointerout', (e) => {
    const a = linkAus(e.target);
    if (a && a === wartet && !(e.relatedTarget instanceof Node && a.contains(e.relatedTarget))) { clearTimeout(zeit); wartet = null; }
  }, { passive: true });
  document.addEventListener('pointerdown', sofort, { passive: true });
  document.addEventListener('touchstart', sofort, { passive: true });
  document.addEventListener('focusin', sofort);

  // Leerlauf nach dem Laden: Hauptbereiche mit Daten (für Steuerberater ohne Kunden-Schreibrechte trotzdem
  // lesbar), alle übrigen Bereiche der Navigation nur Seite, Stile und Module (keine API-Anfragen). So muss
  // auch der Wechsel zu Einstellungen oder Tarif und Abo nichts mehr über das Netz nachladen außer den Daten.
  const leerlauf = () => {
    if (sparsam() || document.visibilityState !== 'visible') return;
    for (const id of HAUPT) {
      const b = ALLE.find((x) => x.id === id);
      if (b) vorladen(b.href, { grund: 'leerlauf' });
    }
    // Nacheinander, damit die Leitung für Klicks frei bleibt
    const rest = [...ALLE, BACKUP].filter((b) => !HAUPT.includes(b.id)).map((b) => vorladeZiel(b.href)).filter(Boolean);
    rest.reduce((kette, ziel) => kette.then(() => (vorgeladen.has(ziel) ? null : vorladenTeile(ziel))).catch(() => { /* nur ein Vorteil */ }),
      Promise.resolve());
  };
  const spaeter = () => (window.requestIdleCallback ? requestIdleCallback(leerlauf, { timeout: 4000 }) : setTimeout(leerlauf, 1500));
  if (document.readyState === 'complete') spaeter(); else addEventListener('load', spaeter, { once: true });
}

/** Platz für die Sicherungs-Anzeige (zeigeBackupMini füllt ihn, entfernt hidden). */
export function backupSlot() {
  return baueNavigation().slot;
}

const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

let letzterStand = null;

/**
 * Kleine Tarif-Karte in der Navigation: Cloud-Backup mit Tarif-Chip, „2 von 3 diesen Monat“ und
 * Balken, für Free darunter ein ruhiger Link „Upgrade“ (Plus: dezent „Pro ansehen“, Pro: nichts; Regeln in
 * upgrade-logik.js). Die Seiten holen dafür /api/nutzung, die Übersicht gibt die Zahlen aus /api/dashboard weiter.
 * @param {{ erstellt: number, grenze: number, plan?: string, monat?: string }} stand
 */
export function zeigeBackupMini(stand = {}) {
  letzterStand = stand;
  const kontext = { rolle: document.documentElement.dataset.rolle ?? null };
  const g = Math.max(1, Number(stand.grenze) || 1);
  const e = Math.min(Math.max(0, Number(stand.erstellt) || 0), g);
  const slot = backupSlot();
  slot.replaceChildren(tarifKarteElement(stand, kontext));
  slot.hidden = false;
  // Gleicher Stand rechts neben „Cloud-Backup“ im Blatt „Mehr“, Tarif und Upgrade unten im Blatt
  for (const z of teile?.nav.querySelectorAll('[data-nav-backup-zahl]') ?? []) {
    z.textContent = `${zahl(e)} von ${zahl(g)}`;
    z.hidden = false;
  }
  for (const platz of teile?.nav.querySelectorAll('[data-nav-tarif]') ?? []) {
    platz.replaceChildren(tarifZeileElement(stand, kontext));
    platz.hidden = false;
  }
  karteGezeigt(stand, kontext);
}

baueNavigation();
verbindungMelden();
