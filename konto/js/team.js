// Konto-Seite „Team“ (konto/team.html): Personen der aktiven Firma, Einladungen, Rollen, Grenzen.
// Nur der Inhaber verwaltet; alle anderen sehen die Liste lesend und können die Firma verlassen.
// Ausgabe ins DOM nur über textContent (strenge CSP). API-Pfade und Feldnamen: team-logik.js.
import { api } from './api.js';
import { zurAnmeldung as geheZurAnmeldung } from './anmelde-weg.js';
import {
  PFADE, mapTeam, meineRolle, rechte, rollenName, datumText, grenzenZeile, vollText, hatPlatz,
  mitgliedAktionen, einladungKoerper, rolleKoerper, siehtAusWieEmail, fehlerArt, fehlerText, upgradeUrl,
} from './team-logik.js';

import { einblendenFolge } from './bewegung.js';
import { markiere } from './formular.js';
import { ikon } from './ikonen.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler, nurLesenHinweisAutomatisch } from './zustaende.js';
const $ = (id) => document.getElementById(id);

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


// ---------- Zustand ----------
const zustand = { ich: null, rolle: 'member', team: null, ziel: null, frage: null };

// Rücksprung nach der Anmeldung auf genau diese Adresse (mit Query und Anker)
const zurAnmeldung = () => geheZurAnmeldung();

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

/** Menü „…“ mit Einträgen { text, ikon?, los, gefahr? }; ohne Einträge kein Menü. */
function menueMit(liste, menueId, beschriftung) {
  if (!liste.length) return null;
  const mehr = el('button', {
    type: 'button', klasse: 'r-mehr', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menueId,
    'aria-label': beschriftung,
  }, [ikon('more-horizontal')]);
  const menue = el('div', { klasse: 'r-menue', id: menueId, role: 'menu', 'aria-label': beschriftung, hidden: true });
  for (const a of liste) {
    const punkt = el('button', { type: 'button', role: 'menuitem', tabindex: '-1', klasse: `r-menue-punkt${a.gefahr ? ' t-gefahr' : ''}` }, [
      a.ikon ? ikon(a.ikon) : null, el('span', { text: a.text }),
    ]);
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

function menueFuer(m, index) {
  const ak = mitgliedAktionen(m, zustand.rolle);
  const liste = [];
  if (ak.rolleAendern) liste.push({ text: 'Rolle ändern', ikon: 'pencil', los: () => oeffneRolle(m) });
  if (ak.entfernen) liste.push({ text: 'Entfernen', ikon: 'trash', los: () => frageEntfernen(m), gefahr: true });
  return menueMit(liste, `menue-${index}`, `Aktionen für ${m.email}`);
}

// ---------- Anzeige ----------
/** Initialen aus dem Namensteil der Adresse: anna.weber@… wird „AW“, kanzlei@… wird „K“. */
function initiale(email) {
  const teile = String(email).trim().split('@')[0].split(/[._+-]+/).filter(Boolean);
  const buchstaben = teile.slice(0, 2).map((t) => [...t][0]).join('') || '?';
  return buchstaben.toLocaleUpperCase('de-DE');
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
      el('span', { klasse: 't-email', text: m.email }),
      seit ? el('span', { klasse: 'k-klein', text: `Seit ${seit}` }) : null,
    ]),
    // Etiketten als eine Gruppe in einer Linie: „Du“ und die Rolle gleich hoch, gleicher Abstand
    el('div', { klasse: 't-marken' }, [
      m.ich ? el('span', { klasse: 'k-chip k-chip--ohne-punkt t-du', text: 'Du' }) : null,
      rollenChip(m.rolle),
    ]),
    el('div', { klasse: 't-aktion' }, [menueFuer(m, index)]),
  ]);
}

// Offene Einladungen stehen in derselben Liste wie das Team, mit Chip „Eingeladen“ und Menü
function einladungZeile(e, index) {
  const ab = datumText(e.laeuftAb);
  const menue = menueMit([
    { text: 'Erneut senden', ikon: 'send', los: () => sendeErneut(e) },
    { text: 'Zurückziehen', ikon: 'user-x', los: () => frageZurueckziehen(e), gefahr: true },
  ], `einladung-menue-${index}`, `Einladung an ${e.email}`);
  return el('li', { klasse: 't-eintrag t-eintrag--einladung' }, [
    el('span', { klasse: 't-avatar t-avatar--offen', 'aria-hidden': 'true', text: initiale(e.email) }),
    el('div', { klasse: 't-info' }, [
      el('span', { klasse: 't-email', text: e.email }),
      el('span', { klasse: 'k-klein', text: `${rollenName(e.rolle)}${ab ? `, Link gilt bis ${ab}` : ''}` }),
    ]),
    el('div', { klasse: 't-marken' }, [
      el('span', { klasse: 'k-chip k-chip--ohne-punkt k-chip--rahmen t-chip-offen' }, [el('span', { text: 'Eingeladen' })]),
    ]),
    el('div', { klasse: 't-aktion' }, [zustand.rolle === 'owner' ? menue : null]),
  ]);
}

function zeigeTeam() {
  schliesseMenue();
  const t = zustand.team;
  const r = rechte(zustand.rolle);
  $('personen-laden').hidden = true;
  $('plan').hidden = true;
  versteckeFehler($('personen-fehler'));
  // Grenzen nur für den Inhaber, als eine ruhige Zeile unter der Liste
  $('grenzen').textContent = grenzenZeile(t.grenzen);
  $('grenzen').hidden = !r.verwalten;
  const ersteMal = !$('mitglieder').children.length;
  const einladungen = r.verwalten ? t.einladungen : [];
  $('mitglieder').replaceChildren(...t.mitglieder.map(mitgliedZeile), ...einladungen.map(einladungZeile));
  if (ersteMal) einblendenFolge($('mitglieder'));
  $('einladen').hidden = !r.verwalten;
  // Allein in der Firma: Leerzustand ohne eigenen Knopf, „Einladen“ steht nur einmal oben im Seitenkopf
  $('einladungen-leer').hidden = !(r.verwalten && t.mitglieder.length <= 1 && t.einladungen.length === 0);
  $('verlassen-zeile').hidden = !(r.verlassen && t.mitglieder.some((m) => m.ich));
}

// praefix '' für den Kasten der Seite (ids plan, plan-link, plan-text), sonst 'einladen' oder 'rolle'
function zeigePlanIn(praefix, err) {
  const id = (teil) => (praefix ? `${praefix}-${teil}` : teil);
  $(id('plan-link')).href = upgradeUrl(err?.daten);
  const text = err?.message && /Saldwell/.test(err.message) ? err.message : $(id('plan-text')).textContent;
  $(id('plan-text')).textContent = text;
  $(id('plan')).hidden = false;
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
    if (art === 'plan') { zeigePlanIn('', err); return; }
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

$('einladen').addEventListener('click', () => {
  $('einladen-form').reset();
  markiere($('einladen-email'), false);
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
$('einladen-email').addEventListener('input', () => { markiere($('einladen-email'), false); zeigeFehlerIn('einladen-fehler', ''); });

$('einladen-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('einladen-email').value.trim();
  const rolle = gewaehlteRolle('einladen-rolle');
  if (!siehtAusWieEmail(email)) {
    // Feldfehler direkt unter dem Feld (Untitled UI), der Kasten unten bleibt für alles andere
    markiere($('einladen-email'), true, 'Bitte gib eine gültige E-Mail-Adresse ein.');
    $('einladen-email').focus();
    return;
  }
  const knopf = $('einladen-knopf');
  beschaeftigt(knopf, true);
  zeigeFehlerIn('einladen-fehler', '');
  $('einladen-plan').hidden = true;
  try {
    const antwort = await api('POST', PFADE.einladungen, einladungKoerper(email, rolle));
    schliesse($('dlg-einladen'));
    zeigeLink(email, antwort?.einladung);
    await ladeTeam();
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { zurAnmeldung(); return; }
    if (art === 'plan') zeigePlanIn('einladen', err);
    else if (err?.code === 'invalid_email' || err?.code === 'already_member') {
      markiere($('einladen-email'), true, fehlerText(err));
      $('einladen-email').focus();
    } else zeigeFehlerIn('einladen-fehler', fehlerText(err, { grenzen: zustand.team?.grenzen, rolle }));
  } finally {
    beschaeftigt(knopf, false);
  }
});

// ---------- Link nach dem Einladen ----------
/**
 * Zeigt den Einladungslink zum Kopieren (nur der Inhaber bekommt ihn, nur in der Antwort aufs Einladen).
 * Ging die Mail nicht raus (mailGesendet false), steht das deutlich darüber.
 */
function zeigeLink(email, einladung) {
  const link = typeof einladung?.link === 'string' && /^https?:\/\//.test(einladung.link) ? einladung.link : '';
  const ohneMail = einladung?.mailGesendet === false;
  if (!link) {
    melde(ohneMail ? `Die E-Mail an ${email} ging nicht raus. Versuch es mit „Erneut senden“.` : `Einladung an ${email} ist unterwegs.`);
    return;
  }
  $('link-text').textContent = ohneMail
    ? `Die Einladung an ${email} ist angelegt.`
    : `Die E-Mail an ${email} ist unterwegs. Du kannst den Link auch selbst schicken.`;
  $('link-ohne-mail').hidden = !ohneMail;
  $('link-feld').value = link;
  $('link-status').textContent = '';
  oeffne($('dlg-link'));
  $('link-kopieren').focus();
}

async function kopiereLink() {
  const feld = $('link-feld');
  try {
    await navigator.clipboard.writeText(feld.value);
    $('link-status').textContent = 'Link kopiert.';
  } catch {
    // Ohne Zugriff auf die Zwischenablage: Text markieren, dann reicht Strg+C bzw. Kopieren
    feld.focus();
    feld.select();
    $('link-status').textContent = 'Link markiert. Jetzt kopieren.';
  }
}
$('link-kopieren').addEventListener('click', kopiereLink);
$('link-feld').addEventListener('focus', () => $('link-feld').select());

async function sendeErneut(e) {
  try {
    const antwort = await api('POST', PFADE.erneut(e.id));
    zeigeLink(e.email, antwort?.einladung);
    await ladeTeam();
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    melde(fehlerText(err));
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
