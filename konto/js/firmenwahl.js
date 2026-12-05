// Firmenwahl im Kopf jeder angemeldeten Konto-Seite: hängt sich selbst in .k-kopf-aktionen ein.
// Zeigt die aktive Firma, bei Bedarf ein Menü zum Wechseln (PUT /api/firmen/aktiv, danach neu laden).
// Vor dem Wechsel: Ungesichertes im Editor-Speicher blockiert den Wechsel, sonst wird er geleert.
// und einen Link „Firma anlegen“ auf die Vollbild-Seite /konto/firma-neu.html (POST /api/firmen dort).
// Setzt <html data-rolle="owner|member|accountant">:
// konto.css blendet für accountant alle Elemente mit data-schreibt aus.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import { ikon } from './ikonen.js';
import { zurAnmeldung, zielNachFirmenwechsel } from './anmelde-weg.js';
// Konto aus dem Lese-Zwischenspeicher (sofort beim Seitenwechsel). Der Import meldet auf jeder Konto-Seite
// auch das Vorladen an ('saldwell:vorladen'). Der Firmenwechsel (PUT) leert den Speicher in api.js.
import { ladeIchMitCache } from './zwischenspeicher.js';
import {
  PFADE, mapFirmen, rollenName, firmaWechselKoerper, fehlerArt, fehlerText,
} from './team-logik.js';
// Editor-Speicher gehört zur Person, nicht zur Firma: vor dem Wechsel prüfen und leeren (firmenwechsel-logik.js)
import { ungesichertVorWechsel, raeumeFirmaAuf, ungesichertText } from './firmenwechsel-logik.js';

const CSS = '/konto/css/firmenwahl.css';
const NEU_SEITE = '/konto/firma-neu.html';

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

/** Lädt firmenwahl.css einmal nach (wartet höchstens kurz, damit der Kopf nicht ungestylt aufblitzt). */
function ladeStil() {
  if (document.querySelector(`link[href="${CSS}"]`)) return Promise.resolve();
  const link = el('link', { rel: 'stylesheet', href: CSS });
  const fertig = new Promise((ok) => {
    link.addEventListener('load', ok, { once: true });
    link.addEventListener('error', ok, { once: true });
    setTimeout(ok, 1500);
  });
  document.head.append(link);
  return fertig;
}

// ---------- Menü ----------
let offen = false;
let teile = null;

function punkte() {
  return [...teile.menue.querySelectorAll('[role^="menuitem"]')];
}

function schliesse({ fokus = false } = {}) {
  if (!offen) return;
  offen = false;
  teile.menue.hidden = true;
  teile.knopf.setAttribute('aria-expanded', 'false');
  if (fokus) teile.knopf.focus();
}

function oeffne(start = 0) {
  if (offen) return;
  offen = true;
  teile.status.textContent = '';
  // Auf schmalen Bildschirmen liegt das Menü fest unter dem Kopf (siehe firmenwahl.css)
  const r = teile.knopf.getBoundingClientRect();
  teile.menue.style.setProperty('--fw-oben', `${Math.round(r.bottom + 6)}px`);
  teile.menue.hidden = false;
  teile.knopf.setAttribute('aria-expanded', 'true');
  const liste = punkte();
  const aktiv = liste.findIndex((p) => p.getAttribute('aria-checked') === 'true');
  (liste[start === -1 ? liste.length - 1 : Math.max(aktiv, 0)] ?? liste[0])?.focus();
}

function menueTasten(e) {
  const liste = punkte();
  const i = liste.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); liste[(i + 1) % liste.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); liste[(i - 1 + liste.length) % liste.length].focus(); }
  else if (e.key === 'Home') { e.preventDefault(); liste[0].focus(); }
  else if (e.key === 'End') { e.preventDefault(); liste[liste.length - 1].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); schliesse({ fokus: true }); }
  else if (e.key === 'Tab') schliesse();
}

let nutzerId = null;

async function wechsle(firma, punkt) {
  // Noch nicht Gesichertes aus dem Editor landete sonst in der neuen Firma: dann nicht wechseln
  let offen = 0;
  try { offen = nutzerId ? ungesichertVorWechsel(localStorage, nutzerId) : 0; } catch { offen = 0; }
  if (offen > 0) {
    teile.status.textContent = ungesichertText(offen);
    return;
  }
  punkt.setAttribute('aria-busy', 'true');
  teile.status.textContent = `Wechsle zu ${firma.name} …`;
  try {
    await api('PUT', PFADE.firmaAktiv, firmaWechselKoerper(firma.id));
    // Alles liegt in der Cloud: Editor-Stand der alten Firma weg, der Editor lädt danach die neue
    try { raeumeFirmaAuf(localStorage); } catch { /* Speicher gesperrt */ }
    // Ein Datensatz der alten Firma (z. B. senden.html?id=) gibt es in der neuen nicht: dann zur Liste
    const liste = zielNachFirmenwechsel(location.pathname + location.search);
    if (liste) location.assign(liste);
    else location.reload();
  } catch (err) {
    punkt.removeAttribute('aria-busy');
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    teile.status.textContent = fehlerText(err);
  }
}

/** Adresse der Vollbild-Seite „Neue Firma“ mit Rücksprung auf die aktuelle Seite. */
function neuAdresse() {
  return `${NEU_SEITE}?zurueck=${encodeURIComponent(location.pathname + location.search)}`;
}

// ---------- Aufbau ----------
function baue(wurzel, { aktiv, firmen }) {
  const menueId = 'k-fw-menue';
  const name = aktiv ? aktiv.name : 'Firma wählen';
  const knopf = el('button', {
    type: 'button', klasse: 'k-fw-knopf', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menueId,
    'aria-label': aktiv ? `Firma: ${name}${aktiv.rolle === 'accountant' ? ', nur lesen' : ''}. Firma wechseln oder anlegen` : 'Firma wählen oder anlegen',
  }, [
    ikon('building', 'k-ikon k-fw-symbol'),
    el('span', { klasse: 'k-fw-name', text: name }),
    aktiv?.rolle === 'accountant' ? el('span', { klasse: 'k-fw-lesen', text: 'Nur lesen' }) : null,
    ikon('chevron-down', 'k-ikon k-fw-pfeil'),
  ]);
  knopf.title = name;

  const menue = el('div', { klasse: 'k-fw-menue', id: menueId, role: 'menu', 'aria-label': 'Firma wählen', hidden: true });
  // Überschrift nur, wenn es etwas zu wählen gibt (eine Firma erklärt sich selbst)
  if (firmen.length > 1) menue.append(el('p', { klasse: 'k-fw-gruppe', 'aria-hidden': 'true', text: 'Deine Firmen' }));
  for (const f of firmen) {
    const ist = f.id === aktiv?.id;
    const punkt = el('button', {
      type: 'button', role: 'menuitemradio', 'aria-checked': ist ? 'true' : 'false', tabindex: '-1', klasse: 'k-fw-punkt',
    }, [
      el('span', { klasse: 'k-fw-punkt-text' }, [
        el('span', { klasse: 'k-fw-punkt-name', text: f.name }),
        el('span', { klasse: 'k-fw-punkt-rolle', text: rollenName(f.rolle) }),
      ]),
      ist ? ikon('check', 'k-ikon k-fw-haken') : null,
    ]);
    punkt.addEventListener('click', () => { if (ist) schliesse({ fokus: true }); else wechsle(f, punkt); });
    menue.append(punkt);
  }
  if (firmen.length) menue.append(el('div', { klasse: 'k-fw-trenner', role: 'separator' }));
  // „Firma anlegen“ öffnet die Vollbild-Seite (kein Pop-up), danach geht es hierher zurück
  const anlegen = el('a', { role: 'menuitem', tabindex: '-1', klasse: 'k-fw-punkt k-fw-punkt--neu', href: neuAdresse() }, [
    ikon('plus'), el('span', { text: 'Firma anlegen' }),
  ]);
  menue.append(anlegen);
  // Jede Firma einzeln bearbeiten oder löschen: Einstellungen > Konto > Deine Firmen
  menue.append(el('a', { role: 'menuitem', tabindex: '-1', klasse: 'k-fw-punkt k-fw-punkt--neu', href: '/konto/einstellungen.html#firmen' }, [
    ikon('settings'), el('span', { text: 'Firmen verwalten' }),
  ]));
  const status = el('p', { klasse: 'k-fw-status', role: 'status', 'aria-live': 'polite' });
  menue.append(status);
  menue.addEventListener('keydown', menueTasten);

  knopf.addEventListener('click', () => (offen ? schliesse() : oeffne()));
  knopf.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); oeffne(0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); oeffne(-1); }
  });

  const huelle = el('div', { klasse: 'k-fw' }, [knopf, menue]);
  wurzel.prepend(huelle);
  wurzel.closest('.k-kopf')?.classList.add('mit-firmenwahl');
  teile = { knopf, menue, status, huelle };

  document.addEventListener('click', (e) => { if (offen && !huelle.contains(e.target)) schliesse(); });
  window.addEventListener('resize', () => schliesse());
}

async function start() {
  const wurzel = document.querySelector('.k-kopf-aktionen');
  let ich;
  try {
    ich = await ladeIchMitCache();
  } catch {
    return; // Die Seite selbst kümmert sich um Anmeldung und Fehler
  }
  if (!ich?.user) return;
  nutzerId = ich.user.id ?? null;
  const daten = mapFirmen(ich);
  if (daten.aktiv) document.documentElement.dataset.rolle = daten.aktiv.rolle;
  document.dispatchEvent(new CustomEvent('konto:firma', { detail: { rolle: daten.aktiv?.rolle ?? null, aktiv: daten.aktiv, firmen: daten.firmen } }));
  if (!wurzel) return;
  await ladeStil();
  baue(wurzel, daten);
}

start();
