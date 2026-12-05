// Firmenwahl im Kopf jeder angemeldeten Konto-Seite: hängt sich selbst in .k-kopf-aktionen ein.
// Zeigt die aktive Firma, bei Bedarf ein Menü zum Wechseln (PUT /api/firmen/aktiv, danach neu laden)
// und „Firma anlegen“ (POST /api/firmen). Setzt <html data-rolle="owner|member|accountant">:
// konto.css blendet für accountant alle Elemente mit data-schreibt aus.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import {
  PFADE, mapFirmen, rollenName, firmaKoerper, firmaWechselKoerper, firmaFehlerText, fehlerArt, fehlerText, upgradeUrl,
} from './team-logik.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CSS = '/konto/css/firmenwahl.css';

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

function ikon(pfade, klasse = 'k-ikon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', klasse);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of pfade) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
const IKON_FIRMA = ['M3 21h18', 'M5 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16', 'M16 9h3a2 2 0 0 1 2 2v10', 'M9 7h3M9 11h3M9 15h3'];
const IKON_PFEIL = ['m6 9 6 6 6-6'];
const IKON_HAKEN = ['M20 6 9 17l-5-5'];
const IKON_PLUS = ['M12 5v14M5 12h14'];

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

async function wechsle(firma, punkt) {
  punkt.setAttribute('aria-busy', 'true');
  teile.status.textContent = `Wechsle zu ${firma.name} …`;
  try {
    await api('PUT', PFADE.firmaAktiv, firmaWechselKoerper(firma.id));
    location.reload();
  } catch (err) {
    punkt.removeAttribute('aria-busy');
    if (fehlerArt(err) === 'abgemeldet') { location.replace('/konto/anmelden.html'); return; }
    teile.status.textContent = fehlerText(err);
  }
}

// ---------- Dialog „Firma anlegen“ ----------
let dialog = null;

function baueDialog() {
  const eingabe = el('input', { klasse: 'k-eingabe', id: 'fw-name', type: 'text', maxlength: '200', autocomplete: 'organization', required: true });
  const fehler = el('p', { klasse: 'k-fw-fehler', id: 'fw-fehler', role: 'alert', hidden: true });
  const planLink = el('a', { klasse: 'k-link', href: 'https://saldwell.de/preise/', target: '_blank', rel: 'noopener', text: 'Pro ansehen' });
  const plan = el('p', { klasse: 'k-fw-plan', hidden: true }, [el('span', { text: 'Mehrere Firmen gibt es mit Saldwell Pro.' }), ' ', planLink]);
  const abbrechen = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit', text: 'Abbrechen' });
  const anlegen = el('button', { type: 'submit', klasse: 'k-knopf', text: 'Anlegen' });
  const form = el('form', { klasse: 'k-fw-form', novalidate: true }, [
    el('div', { klasse: 'k-kartenkopf' }, [
      el('h2', { klasse: 'k-fw-titel', id: 'fw-titel', text: 'Firma anlegen' }),
      el('p', { klasse: 'k-klein', text: 'Eine eigene Firma mit eigenen Rechnungen und Kunden. Du bist ihr Inhaber.' }),
    ]),
    el('div', { klasse: 'k-feld' }, [el('label', { klasse: 'k-label', for: 'fw-name', text: 'Name der Firma' }), eingabe]),
    plan,
    fehler,
    el('div', { klasse: 'k-fw-fuss' }, [abbrechen, anlegen]),
  ]);
  const dlg = el('dialog', { klasse: 'k-fw-dialog', 'aria-labelledby': 'fw-titel' }, [form]);
  abbrechen.addEventListener('click', () => dlg.close());
  eingabe.addEventListener('input', () => { eingabe.removeAttribute('aria-invalid'); fehler.hidden = true; });
  let aussen = false;
  dlg.addEventListener('pointerdown', (e) => { aussen = e.target === dlg; });
  dlg.addEventListener('click', (e) => { if (aussen && e.target === dlg) dlg.close(); aussen = false; });
  dlg.addEventListener('close', () => teile?.knopf.focus());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = eingabe.value.trim();
    fehler.hidden = true;
    plan.hidden = true;
    if (!name) {
      eingabe.setAttribute('aria-invalid', 'true');
      fehler.textContent = 'Bitte gib einen Namen ein.';
      fehler.hidden = false;
      eingabe.focus();
      return;
    }
    anlegen.disabled = true;
    anlegen.setAttribute('aria-busy', 'true');
    try {
      await api('POST', PFADE.firmen, firmaKoerper(name));
      location.reload();
      return;
    } catch (err) {
      if (fehlerArt(err) === 'plan') {
        planLink.href = upgradeUrl(err.daten);
        plan.hidden = false;
      } else {
        fehler.textContent = firmaFehlerText(err);
        fehler.hidden = false;
      }
    }
    anlegen.disabled = false;
    anlegen.removeAttribute('aria-busy');
  });
  document.body.append(dlg);
  return { dlg, form, eingabe, fehler, plan };
}

function oeffneAnlegen() {
  schliesse();
  dialog ??= baueDialog();
  dialog.form.reset();
  dialog.fehler.hidden = true;
  dialog.plan.hidden = true;
  dialog.eingabe.removeAttribute('aria-invalid');
  dialog.dlg.showModal();
  dialog.eingabe.focus();
}

// ---------- Aufbau ----------
function baue(wurzel, { aktiv, firmen }) {
  const menueId = 'k-fw-menue';
  const name = aktiv ? aktiv.name : 'Firma wählen';
  const knopf = el('button', {
    type: 'button', klasse: 'k-fw-knopf', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menueId,
    'aria-label': aktiv ? `Firma: ${name}${aktiv.rolle === 'accountant' ? ', nur lesen' : ''}. Firma wechseln oder anlegen` : 'Firma wählen oder anlegen',
  }, [
    ikon(IKON_FIRMA, 'k-ikon k-fw-symbol'),
    el('span', { klasse: 'k-fw-name', text: name }),
    aktiv?.rolle === 'accountant' ? el('span', { klasse: 'k-fw-lesen', text: 'Nur lesen' }) : null,
    ikon(IKON_PFEIL, 'k-ikon k-fw-pfeil'),
  ]);
  knopf.title = name;

  const menue = el('div', { klasse: 'k-fw-menue', id: menueId, role: 'menu', 'aria-label': 'Firma wählen', hidden: true });
  if (firmen.length) {
    menue.append(el('p', { klasse: 'k-fw-gruppe', 'aria-hidden': 'true', text: firmen.length > 1 ? 'Deine Firmen' : 'Deine Firma' }));
  }
  for (const f of firmen) {
    const ist = f.id === aktiv?.id;
    const punkt = el('button', {
      type: 'button', role: 'menuitemradio', 'aria-checked': ist ? 'true' : 'false', tabindex: '-1', klasse: 'k-fw-punkt',
    }, [
      el('span', { klasse: 'k-fw-punkt-text' }, [
        el('span', { klasse: 'k-fw-punkt-name', text: f.name }),
        el('span', { klasse: 'k-fw-punkt-rolle', text: rollenName(f.rolle) }),
      ]),
      ist ? ikon(IKON_HAKEN, 'k-ikon k-fw-haken') : null,
    ]);
    punkt.addEventListener('click', () => { if (ist) schliesse({ fokus: true }); else wechsle(f, punkt); });
    menue.append(punkt);
  }
  if (firmen.length) menue.append(el('div', { klasse: 'k-fw-trenner', role: 'separator' }));
  const anlegen = el('button', { type: 'button', role: 'menuitem', tabindex: '-1', klasse: 'k-fw-punkt k-fw-punkt--neu' }, [
    ikon(IKON_PLUS), el('span', { text: 'Firma anlegen' }),
  ]);
  anlegen.addEventListener('click', oeffneAnlegen);
  menue.append(anlegen);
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
    ich = await api('GET', PFADE.ich);
  } catch {
    return; // Die Seite selbst kümmert sich um Anmeldung und Fehler
  }
  if (!ich?.user) return;
  const daten = mapFirmen(ich);
  if (daten.aktiv) document.documentElement.dataset.rolle = daten.aktiv.rolle;
  document.dispatchEvent(new CustomEvent('konto:firma', { detail: { rolle: daten.aktiv?.rolle ?? null, aktiv: daten.aktiv, firmen: daten.firmen } }));
  if (!wurzel) return;
  await ladeStil();
  baue(wurzel, daten);
}

start();
