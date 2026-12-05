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
import { api } from './api.js';
import { ikon } from './ikonen.js';

const BREIT = '(min-width: 900px)';
const STB = 'accountant';

// Symbole aus dem gemeinsamen Lucide-Satz (konto/js/ikonen.js), je Bereich eins
const SYMBOL = {
  uebersicht: 'home',
  rechnungen: 'file-text',
  kunden: 'users',
  angebote: 'file-check',
  serien: 'repeat',
  archiv: 'archive',
  export: 'download',
  team: 'user-plus',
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
const KONTO = [
  { id: 'team', text: 'Team', href: '/konto/team.html', stb: false },
  // Ein Ort für alles, was man selten braucht: Darstellung, Daten mitbringen, Daten herunterladen, Konto löschen
  { id: 'einstellungen', text: 'Einstellungen', href: '/konto/einstellungen.html', stb: true },
];
const ALLE = [...BEREICHE, ...ABLAGE, ...KONTO];
// Tabs unten auf dem Handy; der Rest steckt im Blatt „Mehr“ (Angebote dort zuerst)
const TABS = ['uebersicht', 'rechnungen', 'kunden'];
const TABS_STB = ['uebersicht', 'rechnungen', 'archiv'];

export const NAV_BEREICHE = ALLE.map(({ id, text, href, stb }) => ({ id, text, href, stb }));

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
  ichVersprechen ??= api('GET', '/api/konto/ich').catch((err) => {
    ichVersprechen = null;
    throw err;
  });
  return ichVersprechen;
}

/** Abmelden wie in der Übersicht: Sitzung beenden, lokale Cloud-Merker löschen, zur Anmeldung. */
export async function abmelden(knopf) {
  knopf?.setAttribute('aria-busy', 'true');
  try { await api('POST', '/api/konto/abmelden'); } catch { /* trotzdem weiter */ }
  try {
    localStorage.removeItem('saldwell:cloud:v1');
    localStorage.removeItem('saldwell-archiv-hochgeladen');
    localStorage.removeItem('saldwell:einrichtung:aus');
  } catch { /* egal */ }
  location.replace('/konto/anmelden.html');
}

/** Welcher Bereich gehört zur aktuellen Adresse? */
export function aktiverBereich(pfad = location.pathname) {
  const p = pfad.replace(/\/index\.html$/, '/').replace(/\/+$/, '/');
  if (p === '/konto/' || p === '/konto') return 'uebersicht';
  return ALLE.find((b) => b.href === p)?.id ?? null;
}

// ---------- Aufbau ----------
let teile = null;

function punkt(b, aktiv, klasse, pfeil = false) {
  const ist = b.id === aktiv;
  return el('a', {
    klasse, href: b.href, 'aria-current': ist ? 'page' : null, 'data-bereich': b.id, 'data-ohne-stb': b.stb ? null : true,
  }, [
    ikon(SYMBOL[b.id]),
    el('span', { klasse: `${klasse}-text`, text: b.text }),
    // Im Blatt „Mehr“ zeigt ein Pfeil rechts, dass die Zeile weiterführt (wie in Qonto und iOS-Listen)
    pfeil ? ikon('chevron-right', 'k-ikon k-nav-pfeil') : null,
  ]);
}

function liste(bereiche, aktiv, klasse) {
  return el('ul', { klasse: 'k-nav-liste', role: 'list' }, bereiche.map((b) => el('li', {}, [punkt(b, aktiv, klasse)])));
}

function gruppe(text, id) {
  return el('p', { klasse: 'k-nav-gruppe', id, 'aria-hidden': 'true', text });
}

function kontoZeile(id) {
  const email = el('p', { klasse: 'k-nav-email', 'data-nav-email': true, text: '' });
  const knopf = el('button', { type: 'button', klasse: 'k-nav-abmelden', id }, [ikon('log-out'), el('span', { text: 'Abmelden' })]);
  knopf.addEventListener('click', () => abmelden(knopf));
  return el('div', { klasse: 'k-nav-konto' }, [email, knopf]);
}

function baueLeiste(aktiv, slot) {
  const neu = el('a', { klasse: 'k-knopf k-knopf--block k-nav-neu', href: '/?neu=rechnung', 'data-schreibt': true }, [ikon('plus'), el('span', { text: 'Neue Rechnung' })]);
  return el('div', { klasse: 'k-nav-leiste' }, [
    neu,
    liste(BEREICHE, aktiv, 'k-nav-punkt'),
    gruppe('Ablage', 'k-nav-ablage'),
    liste(ABLAGE, aktiv, 'k-nav-punkt'),
    gruppe('Konto', 'k-nav-konto-titel'),
    liste(KONTO, aktiv, 'k-nav-punkt'),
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
  }, [ikon('more-horizontal'), el('span', { klasse: 'k-nav-tab-text', text: 'Mehr' })]);
  tabs.push(el('li', {}, [mehr]));
  const leiste = el('div', { klasse: 'k-nav-tabs' }, [el('ul', { klasse: 'k-nav-tab-liste', role: 'list' }, tabs)]);
  // Runder Knopf nur dort, wo man arbeitet; auf Ablage- und Konto-Seiten (Archiv, Export, Team, Einstellungen) läge er nur im Weg
  const fab = el('a', {
    klasse: 'k-nav-fab', href: '/?neu=rechnung', 'aria-label': 'Neue Rechnung', title: 'Neue Rechnung', 'data-schreibt': true,
    hidden: [...ABLAGE, ...KONTO].some((b) => b.id === aktiv),
  }, [ikon('plus')]);
  return { leiste, mehr, fab };
}

function blattGruppe(bereiche, aktiv, titel, id) {
  const ul = el('ul', { klasse: 'k-nav-liste k-nav-blatt-liste', role: 'list', 'aria-labelledby': titel ? id : null }, bereiche.map((b) => {
    const a = punkt(b, aktiv, 'k-nav-punkt', true);
    // Archiv hat bei Steuerberatern einen eigenen Tab, Kunden bei allen anderen
    if (TABS_STB.includes(b.id)) a.setAttribute('data-ohne-stb', '');
    if (TABS.includes(b.id)) a.setAttribute('data-nur-stb', '');
    return el('li', {}, [a]);
  }));
  return el('div', { klasse: 'k-nav-blatt-gruppe' }, [titel ? el('p', { klasse: 'k-nav-gruppe', id, text: titel }) : null, ul]);
}

function baueBlatt(aktiv) {
  // Alles, was nicht für beide Rollen ein Tab ist, gruppiert wie in der Seitenleiste; Abmelden ganz unten
  const imBlatt = (liste) => liste.filter((b) => !(TABS.includes(b.id) && TABS_STB.includes(b.id)));
  const zu = el('button', { type: 'button', klasse: 'k-nav-zu', 'aria-label': 'Schließen' }, [ikon('x')]);
  const innen = el('div', { klasse: 'k-nav-blatt-innen' }, [
    el('div', { klasse: 'k-nav-blatt-kopf' }, [el('h2', { klasse: 'k-nav-blatt-titel', id: 'k-nav-blatt-titel', text: 'Mehr' }), zu]),
    blattGruppe(imBlatt(BEREICHE), aktiv, null, null),
    blattGruppe(imBlatt(ABLAGE), aktiv, 'Ablage', 'k-nav-blatt-ablage'),
    blattGruppe(imBlatt(KONTO), aktiv, 'Konto', 'k-nav-blatt-konto'),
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

function schliesseBlatt() {
  const { blatt } = teile;
  if (!blatt.open || blatt.classList.contains('schliesst')) return;
  if (ruhig()) { blatt.close(); return; }
  blatt.classList.add('schliesst');
  let fertig = false;
  const zu = () => {
    if (fertig) return;
    fertig = true;
    blatt.classList.remove('schliesst');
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
    mehr.focus();
  });
  // Wird der Bildschirm breit, braucht es das Blatt nicht mehr
  matchMedia(BREIT).addEventListener('change', (e) => { if (e.matches && blatt.open) blatt.close(); });
}

// Die Sicherung steht nur in der Seitenleiste (Desktop). Auf dem Handy bleibt das Blatt „Mehr“ eine reine
// Liste von Bereichen; die Zahl steht ohnehin auf der Übersicht.
function platziereSlot() {
  const { slot, leiste } = teile;
  const ziel = leiste.querySelector('.k-nav-unten');
  if (slot.parentElement !== ziel) ziel.prepend(slot);
}

// ---------- Rollen ----------
function rolleAnwenden(rolle) {
  const stb = rolle === STB;
  teile.nav.querySelectorAll('[data-ohne-stb]').forEach((e) => { e.closest('li').hidden = stb; });
  teile.nav.querySelectorAll('[data-nur-stb]').forEach((e) => { e.closest('li').hidden = !stb; });
  // „Mehr“ leuchtet, wenn die aktuelle Seite für diese Rolle im Blatt steckt
  const aktiv = aktiverBereich();
  teile.mehr.classList.toggle('ist-aktiv', aktiv != null && !(stb ? TABS_STB : TABS).includes(aktiv));
  // Überschriften bleiben (Archiv, Export und Einstellungen sind auch für Steuerberater da)
}

function zeigeEmail(email) {
  teile.nav.querySelectorAll('[data-nav-email]').forEach((p) => {
    p.textContent = email;
    p.title = email;
  });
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

  rolleAnwenden(document.documentElement.dataset.rolle ?? null);
  document.addEventListener('konto:firma', (e) => rolleAnwenden(e.detail?.rolle ?? document.documentElement.dataset.rolle ?? null));

  // Kopfhöhe für die Lage der Seitenleiste merken
  const kopf = document.querySelector('header.k-kopf');
  if (kopf && 'ResizeObserver' in window) {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--k-kopf-hoehe', `${Math.round(kopf.getBoundingClientRect().height)}px`);
    }).observe(kopf);
  }

  ich().then((daten) => { if (daten?.user?.email) zeigeEmail(daten.user.email); }).catch(() => { /* Seite kümmert sich */ });
  // Backup-Stand auf jeder Seite; die Übersicht hat ihn schon aus /api/dashboard
  if (aktiv !== 'uebersicht') {
    api('GET', '/api/nutzung').then((n) => { if (n && !slot.childElementCount) zeigeBackupMini(n); }).catch(() => { /* ohne Anzeige */ });
  }
  return teile;
}

/** Platz für die Sicherungs-Anzeige (zeigeBackupMini füllt ihn, entfernt hidden). */
export function backupSlot() {
  return baueNavigation().slot;
}

const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

/**
 * Kleine Cloud-Backup-Anzeige in der Navigation: „2 von 3 diesen Monat“ mit Balken.
 * Die Übersicht ruft sie mit ihren Zahlen auf, alle anderen Seiten holen /api/nutzung.
 * @param {{ erstellt: number, grenze: number }} stand
 */
export function zeigeBackupMini({ erstellt, grenze } = {}) {
  const g = Math.max(1, Number(grenze) || 1);
  const e = Math.min(Math.max(0, Number(erstellt) || 0), g);
  const fuellung = el('span', { klasse: 'k-nav-mini-fuellung' });
  fuellung.style.width = `${Math.round((e * 100) / g)}%`;
  const slot = backupSlot();
  slot.replaceChildren(el('a', { klasse: 'k-nav-mini', href: '/konto/archiv.html' }, [
    el('span', { klasse: 'k-nav-mini-titel', text: 'Cloud-Backup' }),
    el('span', { klasse: 'k-nav-mini-zahl', text: `${zahl(e)} von ${zahl(g)} diesen Monat` }),
    el('span', { klasse: 'k-nav-mini-balken' }, [fuellung]),
  ]));
  slot.hidden = false;
}

baueNavigation();
