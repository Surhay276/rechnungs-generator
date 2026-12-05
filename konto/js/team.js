// Konto-Seite „Team“ (konto/team.html): Personen der aktiven Firma, Einladungen, Rollen, Grenzen.
// Nur der Inhaber verwaltet; alle anderen sehen die Liste lesend und können die Firma verlassen.
// Ausgabe ins DOM nur über textContent (strenge CSP). API-Pfade und Feldnamen: team-logik.js.
import { api } from './api.js';
import {
  PFADE, mapTeam, meineRolle, rechte, rollenName, ROLLEN_TIPP, datumText, grenzeText, vollText, hatPlatz,
  mitgliedAktionen, einladungKoerper, rolleKoerper, siehtAusWieEmail, fehlerArt, fehlerText, upgradeUrl,
} from './team-logik.js';
import { tippsAktivieren, infoKnopf } from './rechnungen-tipp.js';

import { einblendenFolge } from './bewegung.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler, nurLesenHinweisAutomatisch } from './zustaende.js';
const $ = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';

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

function ikon(pfade) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'k-ikon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of pfade) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
const IKON_MEHR = ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'];

// ---------- Zustand ----------
const zustand = { ich: null, rolle: 'member', team: null, ziel: null, frage: null };

function zurAnmeldung() {
  location.replace('/konto/anmelden.html?weiter=/konto/team.html');
}

let meldungZeit;
function melde(textInhalt) {
  const m = $('meldung');
  m.textContent = textInhalt;
  m.hidden = false;
  m.classList.remove('ist-weg');
  clearTimeout(meldungZeit);
  meldungZeit = setTimeout(() => {
    m.classList.add('ist-weg');
    meldungZeit = setTimeout(() => { m.hidden = true; m.textContent = ''; }, 250);
  }, 3600);
}

function beschaeftigt(knopf, an) {
  knopf.disabled = an;
  if (an) knopf.setAttribute('aria-busy', 'true');
  else knopf.removeAttribute('aria-busy');
}

function zeigeFehlerIn(id, textInhalt) {
  const f = $(id);
  f.textContent = textInhalt ?? '';
  f.hidden = !textInhalt;
}

function oeffne(dlg) { if (!dlg.open) dlg.showModal(); }
function schliesse(dlg) { if (dlg.open) dlg.close(); }

// ---------- Aktionsmenü je Person ----------
let offenesMenue = null;

function schliesseMenue({ fokus = false } = {}) {
  if (!offenesMenue) return;
  const { knopf, menue } = offenesMenue;
  menue.hidden = true;
  knopf.setAttribute('aria-expanded', 'false');
  offenesMenue = null;
  if (fokus) knopf.focus();
}

function oeffneMenue(knopf, menue) {
  if (offenesMenue?.menue === menue) { schliesseMenue(); return; }
  schliesseMenue();
  menue.hidden = false;
  knopf.setAttribute('aria-expanded', 'true');
  offenesMenue = { knopf, menue };
  const r = knopf.getBoundingClientRect();
  menue.classList.toggle('nach-oben', window.innerHeight - r.bottom < menue.offsetHeight + 16 && r.top > menue.offsetHeight + 16);
  menue.querySelector('[role="menuitem"]')?.focus();
}

document.addEventListener('click', (e) => {
  if (offenesMenue && !offenesMenue.menue.contains(e.target) && !offenesMenue.knopf.contains(e.target)) schliesseMenue();
});

function menueTasten(e) {
  const punkte = [...e.currentTarget.querySelectorAll('[role="menuitem"]')];
  const i = punkte.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); punkte[(i + 1) % punkte.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); punkte[(i - 1 + punkte.length) % punkte.length].focus(); }
  else if (e.key === 'Home') { e.preventDefault(); punkte[0].focus(); }
  else if (e.key === 'End') { e.preventDefault(); punkte[punkte.length - 1].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); schliesseMenue({ fokus: true }); }
  else if (e.key === 'Tab') schliesseMenue();
}

function menueFuer(m, index) {
  const ak = mitgliedAktionen(m, zustand.rolle);
  const liste = [];
  if (ak.rolleAendern) liste.push({ text: 'Rolle ändern', los: () => oeffneRolle(m) });
  if (ak.entfernen) liste.push({ text: 'Entfernen', los: () => frageEntfernen(m), gefahr: true });
  if (!liste.length) return null;
  const menueId = `menue-${index}`;
  const mehr = el('button', {
    type: 'button', klasse: 'r-mehr', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menueId,
    'aria-label': `Aktionen für ${m.email}`,
  }, [ikon(IKON_MEHR)]);
  const menue = el('div', { klasse: 'r-menue', id: menueId, role: 'menu', 'aria-label': `Aktionen für ${m.email}`, hidden: true });
  for (const a of liste) {
    const punkt = el('button', { type: 'button', role: 'menuitem', tabindex: '-1', klasse: `r-menue-punkt${a.gefahr ? ' t-gefahr' : ''}`, text: a.text });
    punkt.addEventListener('click', () => { schliesseMenue(); a.los(); });
    menue.append(punkt);
  }
  menue.addEventListener('keydown', menueTasten);
  mehr.addEventListener('click', () => oeffneMenue(mehr, menue));
  mehr.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (offenesMenue?.menue !== menue) oeffneMenue(mehr, menue); }
  });
  return el('div', { klasse: 'r-menue-huelle' }, [mehr, menue]);
}

// ---------- Anzeige ----------
function initiale(email) {
  const z = [...String(email).trim()][0] ?? '?';
  return z.toLocaleUpperCase('de-DE');
}

// Rollen-Chip: ruhig, nur der Inhaber in Teal, Steuerberater mit Rahmen (Baustein .k-chip aus konto.css)
const ROLLEN_CHIP = { owner: ' k-chip--marke', accountant: ' k-chip--rahmen' };
function rollenChip(rolle) {
  return el('span', { klasse: `k-chip k-chip--ohne-punkt${ROLLEN_CHIP[rolle] ?? ''}` }, [
    el('span', { text: rollenName(rolle) }),
  ]);
}

function mitgliedZeile(m, index) {
  const seit = datumText(m.seit);
  return el('li', { klasse: 't-eintrag' }, [
    el('span', { klasse: `t-avatar t-avatar--${m.rolle}`, 'aria-hidden': 'true', text: initiale(m.email) }),
    el('div', { klasse: 't-info' }, [
      el('span', { klasse: 't-email' }, [
        el('span', { text: m.email }),
        m.ich ? el('span', { klasse: 't-du', text: 'Du' }) : null,
      ]),
      seit ? el('span', { klasse: 'k-klein', text: `Seit ${seit}` }) : null,
    ]),
    el('div', { klasse: 't-rechts' }, [
      rollenChip(m.rolle),
      infoKnopf(rollenName(m.rolle), ROLLEN_TIPP[m.rolle]),
      menueFuer(m, index),
    ]),
  ]);
}

function einladungZeile(e) {
  const ab = datumText(e.laeuftAb);
  const erneut = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit k-knopf--klein', 'aria-label': `Einladung an ${e.email} erneut senden`, text: 'Erneut senden' });
  erneut.addEventListener('click', () => sendeErneut(e, erneut));
  const zurueck = el('button', { type: 'button', klasse: 'k-knopf k-knopf--geist k-knopf--klein', 'aria-label': `Einladung an ${e.email} zurückziehen`, text: 'Zurückziehen' });
  zurueck.addEventListener('click', () => frageZurueckziehen(e));
  return el('li', { klasse: 't-eintrag t-eintrag--einladung' }, [
    el('span', { klasse: 't-avatar t-avatar--offen', 'aria-hidden': 'true', text: initiale(e.email) }),
    el('div', { klasse: 't-info' }, [
      el('span', { klasse: 't-email' }, [el('span', { text: e.email })]),
      el('span', { klasse: 'k-klein', text: `Als ${rollenName(e.rolle)}${ab ? `, gilt bis ${ab}` : ''}` }),
    ]),
    el('div', { klasse: 't-rechts t-knoepfe' }, [erneut, zurueck]),
  ]);
}

function zeigeTeam() {
  schliesseMenue();
  const t = zustand.team;
  const r = rechte(zustand.rolle);
  $('personen-laden').hidden = true;
  $('plan').hidden = true;
  versteckeFehler($('personen-fehler'));
  $('grenzen').hidden = false;
  // Die Einheit steht schon im Titel darüber („Personen“, „Steuerberater“): hier nur die Zahl
  const zahl = (g) => `${g.belegt} von ${g.max}`;
  $('grenze-nutzer').textContent = zahl(t.grenzen.nutzer);
  $('grenze-nutzer').setAttribute('aria-label', grenzeText(t.grenzen.nutzer, 'nutzer'));
  $('grenze-steuerberater').textContent = zahl(t.grenzen.steuerberater);
  $('grenze-steuerberater').setAttribute('aria-label', grenzeText(t.grenzen.steuerberater, 'steuerberater'));
  const ersteMal = !$('mitglieder').children.length;
  $('mitglieder').replaceChildren(...t.mitglieder.map(mitgliedZeile));
  if (ersteMal) einblendenFolge($('mitglieder'));
  $('einladen').hidden = !r.verwalten;
  // Allein in der Firma: Leerzustand mit einem klaren nächsten Schritt
  const allein = t.mitglieder.length <= 1 && t.einladungen.length === 0;
  $('einladungen-karte').hidden = !r.verwalten || (t.einladungen.length === 0 && !allein);
  $('einladungen-leer').hidden = !allein;
  $('einladungen').replaceChildren(...t.einladungen.map(einladungZeile));
  $('verlassen-zeile').hidden = !(r.verlassen && t.mitglieder.some((m) => m.ich));
}

function zeigePlanIn(praefix, err) {
  $(`${praefix}-plan-link`).href = upgradeUrl(err?.daten);
  const text = err?.message && /Saldwell/.test(err.message) ? err.message : $(`${praefix}-plan-text`).textContent;
  $(`${praefix}-plan-text`).textContent = text;
  $(`${praefix}-plan`).hidden = false;
}

async function ladeTeam() {
  try {
    zustand.team = mapTeam(await api('GET', PFADE.team));
    zustand.rolle = meineRolle(zustand.team, zustand.ich);
    zeigeTeam();
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { zurAnmeldung(); return; }
    $('personen-laden').hidden = true;
    if (art === 'plan') { zeigePlanIn('plan', err); return; }
    zeigeFehler($('personen-fehler'), {
      text: freundlicherFehler(err, zustand.team ? 'Die Liste konnte gerade nicht neu geladen werden.' : 'Dein Team konnte gerade nicht geladen werden.'),
      nochmal: ladeTeam,
    });
  }
}

// ---------- Einladen ----------
const gewaehlteRolle = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value ?? 'member';

function aktualisiereGrenzeImDialog() {
  const t = zustand.team;
  $('einladen-grenze').textContent = t ? vollText(t.grenzen, gewaehlteRolle('einladen-rolle')) : '';
}

$('einladen-leer').addEventListener('click', () => $('einladen').click());
$('einladen').addEventListener('click', () => {
  $('einladen-form').reset();
  $('einladen-email').removeAttribute('aria-invalid');
  $('einladen-plan').hidden = true;
  zeigeFehlerIn('einladen-fehler', '');
  // Ist für Mitarbeiter kein Platz mehr, aber für Steuerberater, gleich das Passende vorwählen
  if (zustand.team && !hatPlatz(zustand.team.grenzen, 'member') && hatPlatz(zustand.team.grenzen, 'accountant')) {
    $('einladen-accountant').checked = true;
  }
  aktualisiereGrenzeImDialog();
  oeffne($('dlg-einladen'));
  $('einladen-email').focus();
});

for (const radio of document.querySelectorAll('input[name="einladen-rolle"]')) {
  radio.addEventListener('change', () => { aktualisiereGrenzeImDialog(); zeigeFehlerIn('einladen-fehler', ''); $('einladen-plan').hidden = true; });
}
$('einladen-email').addEventListener('input', () => { $('einladen-email').removeAttribute('aria-invalid'); zeigeFehlerIn('einladen-fehler', ''); });

$('einladen-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('einladen-email').value.trim();
  const rolle = gewaehlteRolle('einladen-rolle');
  if (!siehtAusWieEmail(email)) {
    $('einladen-email').setAttribute('aria-invalid', 'true');
    zeigeFehlerIn('einladen-fehler', 'Bitte gib eine gültige E-Mail-Adresse ein.');
    $('einladen-email').focus();
    return;
  }
  const knopf = $('einladen-knopf');
  beschaeftigt(knopf, true);
  zeigeFehlerIn('einladen-fehler', '');
  $('einladen-plan').hidden = true;
  try {
    await api('POST', PFADE.einladungen, einladungKoerper(email, rolle));
    schliesse($('dlg-einladen'));
    melde(`Einladung an ${email} ist unterwegs.`);
    await ladeTeam();
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { zurAnmeldung(); return; }
    if (art === 'plan') zeigePlanIn('einladen', err);
    else zeigeFehlerIn('einladen-fehler', fehlerText(err, { grenzen: zustand.team?.grenzen, rolle }));
  } finally {
    beschaeftigt(knopf, false);
  }
});

async function sendeErneut(e, knopf) {
  beschaeftigt(knopf, true);
  try {
    await api('POST', PFADE.erneut(e.id));
    melde(`Neuer Link an ${e.email} ist unterwegs.`);
    await ladeTeam();
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    melde(fehlerText(err));
  } finally {
    beschaeftigt(knopf, false);
  }
}

// ---------- Rolle ändern ----------
function oeffneRolle(m) {
  zustand.ziel = m;
  $('rolle-unter').textContent = m.email;
  $(m.rolle === 'accountant' ? 'rolle-accountant' : 'rolle-member').checked = true;
  $('rolle-plan').hidden = true;
  zeigeFehlerIn('rolle-fehler', '');
  oeffne($('dlg-rolle'));
}

for (const radio of document.querySelectorAll('input[name="rolle-wahl"]')) {
  radio.addEventListener('change', () => { zeigeFehlerIn('rolle-fehler', ''); $('rolle-plan').hidden = true; });
}

$('rolle-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const m = zustand.ziel;
  if (!m) return;
  const rolle = gewaehlteRolle('rolle-wahl');
  if (rolle === m.rolle) { schliesse($('dlg-rolle')); return; }
  const knopf = $('rolle-knopf');
  beschaeftigt(knopf, true);
  try {
    await api('PUT', PFADE.mitglied(m.userId), rolleKoerper(rolle));
    schliesse($('dlg-rolle'));
    melde(`${m.email} ist jetzt ${rollenName(rolle)}.`);
    await ladeTeam();
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { zurAnmeldung(); return; }
    if (art === 'plan') zeigePlanIn('rolle', err);
    else zeigeFehlerIn('rolle-fehler', fehlerText(err, { grenzen: zustand.team?.grenzen, rolle }));
  } finally {
    beschaeftigt(knopf, false);
  }
});

// ---------- Rückfragen ----------
function frage({ titel, text, knopf, los }) {
  zustand.frage = los;
  $('frage-titel').textContent = titel;
  $('frage-text').textContent = text;
  $('frage-knopf').textContent = knopf;
  zeigeFehlerIn('frage-fehler', '');
  oeffne($('dlg-frage'));
}

function frageEntfernen(m) {
  frage({
    titel: 'Person entfernen?',
    text: `${m.email} hat danach keinen Zugriff mehr auf diese Firma. Rechnungen und Daten bleiben.`,
    knopf: 'Entfernen',
    los: async () => {
      await api('DELETE', PFADE.mitglied(m.userId));
      melde(`${m.email} ist entfernt.`);
      await ladeTeam();
    },
  });
}

function frageZurueckziehen(e) {
  frage({
    titel: 'Einladung zurückziehen?',
    text: `Der Link an ${e.email} gilt dann nicht mehr.`,
    knopf: 'Zurückziehen',
    los: async () => {
      await api('DELETE', PFADE.einladung(e.id));
      melde('Einladung zurückgezogen.');
      await ladeTeam();
    },
  });
}

$('verlassen').addEventListener('click', () => {
  const ich = zustand.team?.mitglieder.find((m) => m.ich);
  if (!ich) return;
  frage({
    titel: 'Firma verlassen?',
    text: `Du siehst ${zustand.ich?.company?.name || 'diese Firma'} danach nicht mehr. Für einen neuen Zugang braucht es eine neue Einladung.`,
    knopf: 'Verlassen',
    los: async () => {
      await api('DELETE', PFADE.mitglied(ich.userId));
      location.replace('/konto/');
    },
  });
});

$('frage-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const los = zustand.frage;
  if (!los) return;
  const knopf = $('frage-knopf');
  beschaeftigt(knopf, true);
  try {
    await los();
    zustand.frage = null;
    schliesse($('dlg-frage'));
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    zeigeFehlerIn('frage-fehler', fehlerText(err));
  } finally {
    beschaeftigt(knopf, false);
  }
});

// ---------- Dialoge allgemein ----------
for (const knopf of document.querySelectorAll('dialog [data-schliessen]')) {
  knopf.addEventListener('click', () => schliesse(knopf.closest('dialog')));
}
for (const dlg of document.querySelectorAll('dialog.r-dialog')) {
  let aussen = false;
  dlg.addEventListener('pointerdown', (e) => { aussen = e.target === dlg; });
  dlg.addEventListener('click', (e) => { if (aussen && e.target === dlg) schliesse(dlg); aussen = false; });
}

// ---------- Start ----------
async function start() {
  tippsAktivieren();
  let ich;
  try {
    ich = await api('GET', PFADE.ich);
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    $('laden').hidden = true;
    zeigeFehler($('fehler'), { text: freundlicherFehler(err, 'Dein Konto konnte gerade nicht geladen werden.'), nochmal: () => location.reload() });
    return;
  }
  if (!ich?.user) { zurAnmeldung(); return; }
  zustand.ich = ich;
  zustand.rolle = meineRolle(null, ich);
  $('email').textContent = ich.user.email ?? '';
  $('firma-name').textContent = ich.company?.name || 'deiner Firma';
  nurLesenHinweisAutomatisch();
  $('laden').hidden = true;
  $('bereiche').hidden = false;
  $('inhalt').removeAttribute('aria-busy');
  await ladeTeam();
}

start();
