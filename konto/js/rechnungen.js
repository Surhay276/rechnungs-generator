// Konto-Seite „Rechnungen“ (konto/rechnungen.html): abgeschlossene Rechnungen mit Zahlstatus,
// Versand (Prüfung im Hintergrund, TP17), Zahlungen und Erinnerungen (TP18), Mahnungen (TP21).
// Schreibende Knöpfe tragen data-schreibt: für die Rolle accountant blendet konto.css sie aus.
// Ausgabe ins DOM nur über textContent (strenge CSP). Feldnamen der API: nur in rechnungen-logik.js.
import { api } from './api.js';
import {
  PFADE, mapZahlstatus, mapEinstellungen, einstellungenKoerper, pausierenKoerper, EINSTELLUNG_GRENZEN,
  filtere, zaehle, FILTER, statusText, zeilenHinweis, hauptAktion, hatOffenes, geld, datumText,
  summenText, anzahlText, fehlerArt, fehlerText, upgradeUrl, nurLesen,
} from './rechnungen-logik.js';
import { kannMahnen, stufeText } from './mahnung-logik.js';
import * as mahnung from './rechnungen-mahnung.js';
import { tippsAktivieren } from './rechnungen-tipp.js';
import * as dialoge from './rechnungen-dialoge.js';
import { einblendenFolge, bestaetige } from './bewegung.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler, zeigeNurLesenHinweis, nurLesenHinweisAutomatisch } from './zustaende.js';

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
const IKON_SENDEN = ['M22 2 11 13', 'M22 2 15 22l-4-9-9-4Z'];
const IKON_EURO = ['M17 6.5A6.5 6.5 0 1 0 17 17.5', 'M4 10.5h9', 'M4 13.5h9'];
const IKON_MEHR = ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'];

// ---------- Zustand ----------
const zustand = { rechnungen: [], filter: 'alle', suche: '', einstellungen: null, nurLesen: false };

function zurAnmeldung() {
  location.replace('/konto/anmelden.html?weiter=/konto/rechnungen.html');
}

// ---------- kurze Meldung unten (ruhig, kein farbiger Balken) ----------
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

// ---------- Aktionsmenü ----------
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
  // Nach oben aufklappen, wenn unten kein Platz ist
  const r = knopf.getBoundingClientRect();
  menue.classList.toggle('nach-oben', window.innerHeight - r.bottom < menue.offsetHeight + 16 && r.top > menue.offsetHeight + 16);
  [...menue.querySelectorAll('[role="menuitem"]')].find((p) => p.offsetParent !== null)?.focus();
}

document.addEventListener('click', (e) => {
  if (offenesMenue && !offenesMenue.menue.contains(e.target) && !offenesMenue.knopf.contains(e.target)) schliesseMenue();
});

function menueTasten(e) {
  // Nur sichtbare Punkte (für accountant sind die schreibenden per CSS ausgeblendet)
  const punkte = [...e.currentTarget.querySelectorAll('[role="menuitem"]')].filter((p) => p.offsetParent !== null);
  const i = punkte.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); punkte[(i + 1) % punkte.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); punkte[(i - 1 + punkte.length) % punkte.length].focus(); }
  else if (e.key === 'Home') { e.preventDefault(); punkte[0].focus(); }
  else if (e.key === 'End') { e.preventDefault(); punkte[punkte.length - 1].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); schliesseMenue({ fokus: true }); }
  else if (e.key === 'Tab') schliesseMenue();
}

/** Was im Menü steht: alles außer der Hauptaktion (die steht als Knopf in der Zeile). */
function aktionen(r) {
  const offen = hatOffenes(r);
  const haupt = hauptAktion(r);
  const liste = [];
  if (haupt !== 'senden') liste.push({ text: r.versendetAm ? 'Erneut senden' : 'Senden', los: () => dialoge.oeffneSenden(r), schreibt: true });
  if (offen) {
    // „Als bezahlt markieren“ steckt in „Zahlung erfassen“: der Betrag ist mit dem offenen Rest vorbelegt
    if (haupt !== 'zahlung') liste.push({ text: 'Zahlung erfassen', los: () => dialoge.oeffneZahlung(r), schreibt: true });
    if (r.versendetAm) liste.push({ text: 'Erinnerung senden', los: () => dialoge.oeffneErinnerung(r), schreibt: true });
    if (kannMahnen(r) && r.mahnstufe < 3) liste.push({ text: 'Mahnung senden', los: () => mahnung.oeffneMahnung(r), schreibt: true });
    liste.push({
      text: r.erinnerungen.pausiert ? 'Erinnerungen fortsetzen' : 'Erinnerungen pausieren',
      los: () => pausiere(r, !r.erinnerungen.pausiert),
      schreibt: true,
      trenner: true,
    });
    if (kannMahnen(r) || r.mahnstufe > 0) {
      liste.push({
        text: r.mahnungPausiert ? 'Mahnungen fortsetzen' : 'Mahnungen pausieren',
        los: () => mahnung.pausiereMahnungen(r, !r.mahnungPausiert),
        schreibt: true,
      });
    }
  }
  liste.push({ text: 'Verlauf', los: () => { dialoge.oeffneVerlauf(r); mahnung.ladeMahnVerlauf(r); }, trenner: liste.length > 0 });
  return liste;
}

function aktionsZelle(r, index) {
  const menueId = `menue-${index}`;
  const name = r.nummer || 'Rechnung';
  const mehr = el('button', {
    type: 'button', klasse: 'r-mehr', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menueId,
    'aria-label': `Aktionen für ${name}`,
  }, [ikon(IKON_MEHR)]);
  const menue = el('div', { klasse: 'r-menue', id: menueId, role: 'menu', 'aria-label': `Aktionen für ${name}`, hidden: true });
  for (const a of aktionen(r)) {
    if (a.trenner) menue.append(el('div', { klasse: 'r-menue-trenner', role: 'separator' }));
    const punkt = el('button', { type: 'button', role: 'menuitem', tabindex: '-1', klasse: 'r-menue-punkt', text: a.text, 'data-schreibt': a.schreibt });
    punkt.addEventListener('click', () => { schliesseMenue(); a.los(); });
    menue.append(punkt);
  }
  menue.addEventListener('keydown', menueTasten);
  mehr.addEventListener('click', () => oeffneMenue(mehr, menue));
  mehr.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (offenesMenue?.menue !== menue) oeffneMenue(mehr, menue); }
  });

  // Die eine Hauptaktion direkt als Knopf (Steuerberater: per data-schreibt ausgeblendet)
  let schnell = null;
  const haupt = hauptAktion(r);
  if (haupt === 'senden') {
    schnell = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit k-knopf--klein r-schnell', 'aria-label': `${name} senden`, 'data-schreibt': true }, [ikon(IKON_SENDEN), el('span', { text: 'Senden' })]);
    schnell.addEventListener('click', () => dialoge.oeffneSenden(r));
  } else if (haupt === 'zahlung') {
    schnell = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit k-knopf--klein r-schnell', 'aria-label': `Zahlung für ${name} erfassen`, 'data-schreibt': true }, [ikon(IKON_EURO), el('span', { text: 'Zahlung erfassen' })]);
    schnell.addEventListener('click', () => dialoge.oeffneZahlung(r));
  }
  return el('td', { klasse: 'r-aktionen-zelle' }, [el('div', { klasse: 'r-aktionen' }, [schnell, el('div', { klasse: 'r-menue-huelle' }, [mehr, menue])])]);
}

// ---------- Liste ----------
// Ruhige Zeile: Kunde und Betrag, darunter Nummer und Fälligkeit, ein Status-Chip mit höchstens
// einem kurzen Hinweis. Versand- und Erinnerungsdetails stehen im Verlauf.
function zeile(r, index) {
  const chip = el('span', { klasse: `k-chip k-chip--${r.status}`, text: statusText(r) });
  const hinweis = zeilenHinweis(r);
  const faellig = r.faellig ? datumText(r.faellig) : '';
  const betrag = [el('span', { klasse: 'r-betrag-haupt', text: geld(r.bruttoCent, r.waehrung) })];
  if (r.status === 'teilweise' || (r.bezahltCent > 0 && r.offenCent > 0)) {
    betrag.push(el('span', { klasse: 'r-betrag-rest', text: `offen ${geld(r.offenCent, r.waehrung)}` }));
  }
  return el('tr', { 'data-status': r.status }, [
    el('td', { klasse: 'r-rechnung' }, [
      el('span', { klasse: 'r-kunde', text: r.kunde || 'Ohne Kunde' }),
      el('span', { klasse: 'r-meta' }, [
        el('span', { klasse: 'r-nummer', text: r.nummer || 'ohne Nummer' }),
        // Auf schmalen Bildschirmen steht die Fälligkeit hier statt in einer eigenen Spalte
        faellig ? el('span', { klasse: 'r-meta-faellig', text: `fällig ${faellig}` }) : null,
      ]),
    ]),
    el('td', { klasse: 'r-faellig', text: faellig }),
    el('td', { klasse: 'r-zahl r-betrag-zelle' }, betrag),
    el('td', { klasse: 'r-status' }, [
      chip,
      r.mahnstufe ? el('span', { klasse: 'r-etikett', text: stufeText(r.mahnstufe) }) : null,
      hinweis ? el('span', { klasse: 'r-zusatz', text: hinweis }) : null,
    ]),
    aktionsZelle(r, index),
  ]);
}

function zeigeListe() {
  schliesseMenue();
  const alle = zustand.rechnungen;
  const zahlen = zaehle(alle);
  for (const f of FILTER) $(`zahl-${f}`).textContent = alle.length ? String(zahlen[f]) : '';
  const sichtbar = filtere(alle, zustand.filter, zustand.suche);
  $('liste-laden').hidden = true;
  $('liste-leer').hidden = alle.length > 0;
  $('werkzeuge').hidden = alle.length === 0;
  $('liste-keine').hidden = alle.length === 0 || sichtbar.length > 0;
  $('liste-tabelle').hidden = sichtbar.length === 0;
  $('liste-tabelle').setAttribute('aria-label', `${anzahlText(sichtbar.length)}`);
  $('liste').replaceChildren(...sichtbar.map(zeile));
}

$('filter-zuruecksetzen').addEventListener('click', () => {
  zustand.filter = 'alle';
  zustand.suche = '';
  $('suche').value = '';
  const alle = document.querySelector('input[name="filter"][value="alle"]');
  if (alle) alle.checked = true;
  zeigeListe();
  $('suche').focus();
});

function zeigeSummen(summen) {
  $('summe-offen').textContent = summenText(summen.offen);
  $('summe-ueberfaellig').textContent = summenText(summen.ueberfaellig);
  $('summen').classList.toggle('hat-ueberfaellige', summen.ueberfaellig.length > 0);
}

async function ladeListe() {
  try {
    const daten = mapZahlstatus(await api('GET', PFADE.zahlstatus));
    zustand.rechnungen = daten.rechnungen;
    versteckeFehler($('liste-fehler'));
    $('liste-plan').hidden = true;
    const ersteMal = !zustand.geladen;
    zustand.geladen = true;
    zeigeSummen(daten.summen);
    zeigeListe();
    // Beim ersten Laden gestaffelt einblenden, danach (Filter, Suche) ohne Bewegung
    if (ersteMal) einblendenFolge($('liste'));
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { zurAnmeldung(); return; }
    $('liste-laden').hidden = true;
    $('summe-offen').textContent = '·';
    $('summe-ueberfaellig').textContent = '·';
    if (art === 'plan') {
      $('liste-plan-link').href = upgradeUrl(err.daten);
      $('liste-plan').hidden = false;
      return;
    }
    zeigeFehler($('liste-fehler'), {
      text: freundlicherFehler(err, zustand.rechnungen.length
        ? 'Die Liste konnte gerade nicht neu geladen werden.'
        : 'Deine Rechnungen konnten gerade nicht geladen werden.'),
      nochmal: ladeListe,
    });
  }
}

async function pausiere(r, pausiert) {
  try {
    await api('PUT', PFADE.pausieren(r.clientId), pausierenKoerper(pausiert));
    melde(pausiert ? `Erinnerungen für ${r.nummer || 'die Rechnung'} pausiert.` : `Erinnerungen für ${r.nummer || 'die Rechnung'} laufen wieder.`);
    await ladeListe();
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    melde(fehlerText(err));
  }
}

// Filter und Suche
// ?filter=offen|ueberfaellig|bezahlt (Kacheln der Übersicht) wählt den Filter vor
const startFilter = new URLSearchParams(location.search).get('filter');
for (const radio of document.querySelectorAll('input[name="filter"]')) {
  if (radio.value === startFilter) { radio.checked = true; zustand.filter = startFilter; }
  radio.addEventListener('change', () => { zustand.filter = radio.value; zeigeListe(); });
}
let sucheZeit;
$('suche').addEventListener('input', () => {
  clearTimeout(sucheZeit);
  sucheZeit = setTimeout(() => { zustand.suche = $('suche').value; zeigeListe(); }, 120);
});

// ---------- Automatische Erinnerungen ----------
const ER_FELDER = { 'er-erste': 'tageNachFaelligkeit', 'er-abstand': 'abstandTage', 'er-max': 'maxAnzahl' };

function zeigeEinstellungen(e) {
  zustand.einstellungen = e;
  $('er-laden').hidden = true;
  versteckeFehler($('er-fehler'));
  if (!e.funktionen.erinnerungen) {
    $('er-plan').hidden = false;
    $('er-form').hidden = true;
    return;
  }
  $('er-plan').hidden = true;
  $('er-form').hidden = false;
  $('er-aktiv').checked = e.aktiv;
  for (const [id, schluessel] of Object.entries(ER_FELDER)) $(id).value = String(e[schluessel]);
  $('er-kopie').checked = e.kopieAnMich;
  schalteFelder();
}

function schalteFelder() {
  const an = $('er-aktiv').checked;
  // Aus: nur der Schalter, die Feinheiten erscheinen erst beim Einschalten
  $('er-felder').hidden = !an;
  for (const id of [...Object.keys(ER_FELDER), 'er-kopie']) $(id).disabled = !an || zustand.nurLesen;
  // Steuerberater sehen die Einstellungen, ändern sie aber nicht
  $('er-aktiv').disabled = zustand.nurLesen;
}

async function ladeEinstellungen() {
  try {
    zeigeEinstellungen(mapEinstellungen(await api('GET', PFADE.einstellungen)));
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { zurAnmeldung(); return; }
    $('er-laden').hidden = true;
    if (art === 'plan') {
      $('er-plan-link').href = upgradeUrl(err.daten);
      $('er-plan').hidden = false;
      return;
    }
    zeigeFehler($('er-fehler'), {
      text: freundlicherFehler(err, 'Die Einstellungen konnten gerade nicht geladen werden.'),
      nochmal: ladeEinstellungen,
    });
  }
}

let speicherZeit;
let speicherLauf = 0;
function einstellungenAusFormular() {
  const werte = { aktiv: $('er-aktiv').checked, kopieAnMich: $('er-kopie').checked };
  for (const [id, schluessel] of Object.entries(ER_FELDER)) {
    const g = EINSTELLUNG_GRENZEN[schluessel];
    const n = /^\d+$/.test($(id).value.trim()) ? Number($(id).value.trim()) : null;
    const gueltig = n != null && n >= g.min && n <= g.max;
    $(id).setAttribute('aria-invalid', gueltig ? 'false' : 'true');
    if (!gueltig) return { fehler: `Bitte eine Zahl von ${g.min} bis ${g.max}.`, feld: $(id) };
    werte[schluessel] = n;
  }
  return { werte };
}

function planeSpeichern(sofort = false) {
  clearTimeout(speicherZeit);
  const { werte, fehler } = einstellungenAusFormular();
  if (fehler) { $('er-status').textContent = fehler; return; }
  $('er-status').textContent = '';
  speicherZeit = setTimeout(() => speichereEinstellungen(werte), sofort ? 0 : 600);
}

async function speichereEinstellungen(werte) {
  const lauf = ++speicherLauf;
  $('er-status').textContent = 'Wird gespeichert …';
  try {
    const antwort = await api('PUT', PFADE.einstellungen, einstellungenKoerper(werte));
    if (lauf !== speicherLauf) return;
    if (antwort?.erinnerungen) zustand.einstellungen = mapEinstellungen(antwort);
    bestaetige($('er-status'));
  } catch (err) {
    if (lauf !== speicherLauf) return;
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { zurAnmeldung(); return; }
    if (art === 'plan') {
      $('er-plan-link').href = upgradeUrl(err.daten);
      $('er-plan').hidden = false;
      $('er-form').hidden = true;
      return;
    }
    $('er-status').textContent = freundlicherFehler(err, fehlerText(err));
  }
}

$('er-aktiv').addEventListener('change', () => { schalteFelder(); planeSpeichern(true); });
$('er-kopie').addEventListener('change', () => planeSpeichern(true));
for (const id of Object.keys(ER_FELDER)) {
  $(id).addEventListener('input', () => planeSpeichern());
  $(id).addEventListener('change', () => planeSpeichern(true));
}
$('er-form').addEventListener('submit', (e) => { e.preventDefault(); planeSpeichern(true); });

// ---------- Start ----------
async function start() {
  tippsAktivieren();
  dialoge.einrichten({ nachAenderung: ladeListe, melde, abgemeldet: zurAnmeldung });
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
  $('email').textContent = ich.user.email ?? '';
  zustand.nurLesen = nurLesen(ich) || document.documentElement.dataset.rolle === 'accountant';
  mahnung.einrichten({ nachAenderung: ladeListe, melde, abgemeldet: zurAnmeldung, nurLesen: zustand.nurLesen });
  if (zustand.nurLesen) zeigeNurLesenHinweis(); else nurLesenHinweisAutomatisch();
  $('laden').hidden = true;
  $('bereiche').hidden = false;
  // Ruhiger Aufbau von oben nach unten: die Erinnerungs-Karte unter der Liste erscheint erst, wenn
  // Liste und Einstellungen da sind. So schiebt die nachladende Liste nichts Sichtbares nach unten.
  const karte = $('erinnerungen-karte');
  karte.hidden = true;
  const einstellungen = Promise.all([ladeEinstellungen(), mahnung.ladeKurz()]);
  await ladeListe();
  await einstellungen;
  karte.hidden = false;
  $('inhalt').removeAttribute('aria-busy');
}

start();
