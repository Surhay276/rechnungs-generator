// Konto-Seite „Rechnungen“ (konto/rechnungen.html): abgeschlossene Rechnungen mit Zahlstatus,
// Versand (Prüfung im Hintergrund, TP17), Zahlungen und Erinnerungen (TP18), Mahnungen (TP21).
// Schreibende Knöpfe tragen data-schreibt: für die Rolle accountant blendet konto.css sie aus.
// Ausgabe ins DOM nur über textContent (strenge CSP). Feldnamen der API: nur in rechnungen-logik.js.
import { api } from './api.js';
import { zurAnmeldung as geheZurAnmeldung } from './anmelde-weg.js';
import {
  PFADE, mapZahlstatus, mapEinstellungen, pausierenKoerper,
  filtere, zaehle, FILTER, statusText, badgeText, faelligText, zeilenHinweis, hauptAktion, hatOffenes, geld, datumText,
  summenText, anzahlText, fehlerArt, fehlerText, upgradeUrl, nurLesen,
} from './rechnungen-logik.js';
import { kannMahnen, stufeText, PFADE as M_PFADE, mapEinstellungen as mapMahnEinstellungen } from './mahnung-logik.js';
import { kurzText } from './erinnerungen-logik.js';
import * as mahnung from './rechnungen-mahnung.js';
import { tippsAktivieren } from './rechnungen-tipp.js';
import * as dialoge from './rechnungen-dialoge.js';
import { einblendenFolge } from './bewegung.js';
import { sendenUrl, nimmHinweis } from './senden-logik.js';
import { ikon } from './ikonen.js';
import { ich as ladeIch } from './navigation.js';
import { ladeMitCache, hatCache, kontoGewechselt } from './zwischenspeicher.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler, zeigeNurLesenHinweis, nurLesenHinweisAutomatisch } from './zustaende.js';

const $ = (id) => document.getElementById(id);
function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else if (k === 'ikon') e.append(ikon(v));
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

// ---------- Zustand ----------
const zustand = { rechnungen: [], filter: 'alle', suche: '', einstellungen: null, nurLesen: false };

// Rücksprung nach der Anmeldung auf genau diese Adresse (mit Query und Anker)
const zurAnmeldung = () => geheZurAnmeldung();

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
  // Kam während des offenen Menüs ein frischer Stand, jetzt zeichnen (siehe uebernimmFrisch)
  if (ausstehend) { const d = ausstehend; ausstehend = null; uebernimmFrisch(d); }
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

/**
 * Was im Überlaufmenü steht: alle Nebenaktionen. Nur „Senden“ steht als kleiner Knopf in der Zeile,
 * solange die Rechnung noch nicht versendet ist; das Antippen der Zeile öffnet den Verlauf (Detail).
 */
function aktionen(r) {
  const offen = hatOffenes(r);
  const haupt = hauptAktion(r);
  const liste = [];
  if (offen) {
    // „Als bezahlt markieren“ steckt in „Zahlung erfassen“: der Betrag ist mit dem offenen Rest vorbelegt
    liste.push({ text: 'Zahlung erfassen', los: () => dialoge.oeffneZahlung(r), schreibt: true, ikon: 'banknote' });
  }
  // Senden ist eine eigene Seite (konto/senden.html), zurück geht es auf diese Liste.
  // Stornierte Rechnungen gehen nicht mehr raus (Server: 409 invoice_cancelled)
  if (haupt !== 'senden' && r.status !== 'storniert') liste.push({ text: r.versendetAm ? 'Erneut senden' : 'Senden', href: sendenZiel(r), schreibt: true, ikon: 'send' });
  if (offen) {
    if (r.versendetAm) liste.push({ text: 'Erinnerung senden', los: () => dialoge.oeffneErinnerung(r), schreibt: true, ikon: 'bell' });
    if (kannMahnen(r) && r.mahnstufe < 3) liste.push({ text: 'Mahnung senden', los: () => mahnung.oeffneMahnung(r), schreibt: true, ikon: 'alert-triangle' });
  }
  liste.push({ text: 'Verlauf', los: () => oeffneDetail(r), ikon: 'clock', trenner: liste.length > 0 });
  liste.push({ text: 'Rechnung öffnen', href: PFADE.editor(r.clientId), ikon: 'file-text' });
  // Stornieren: öffnet den Editor, die Brücke startet dort den Storno der App (Stornoentwurf mit neuer Nummer)
  if (r.status !== 'storniert' && r.art !== 'storno') liste.push({ text: 'Stornieren', href: PFADE.storno(r.clientId), schreibt: true, ikon: 'rotate-ccw' });
  // Diese Rechnung als Vorlage einer wiederkehrenden Rechnung (konto/serien.html?vorlage=…)
  if (r.status !== 'storniert') liste.push({ text: 'Als wiederkehrende Rechnung', href: `/konto/serien.html?vorlage=${encodeURIComponent(r.clientId)}`, schreibt: true, ikon: 'repeat' });
  if (offen) {
    liste.push({
      text: r.erinnerungen.pausiert ? 'Erinnerungen fortsetzen' : 'Erinnerungen pausieren',
      los: () => pausiere(r, !r.erinnerungen.pausiert),
      schreibt: true,
      ikon: r.erinnerungen.pausiert ? 'play' : 'pause',
      trenner: true,
    });
    if (kannMahnen(r) || r.mahnstufe > 0) {
      liste.push({
        text: r.mahnungPausiert ? 'Mahnungen fortsetzen' : 'Mahnungen pausieren',
        los: () => mahnung.pausiereMahnungen(r, !r.mahnungPausiert),
        schreibt: true,
        ikon: r.mahnungPausiert ? 'play' : 'pause',
      });
    }
  }
  return liste;
}

/** Adresse der Sende-Seite für diese Rechnung, mit Rücksprung auf die Liste (samt Filter in der Adresse). */
const sendenZiel = (r) => sendenUrl(r.clientId, location.pathname + location.search);

/** Detail einer Rechnung: Verlauf mit Zahlungen, Mahnungen und E-Mails. */
function oeffneDetail(r) {
  dialoge.oeffneVerlauf(r);
  mahnung.ladeMahnVerlauf(r);
}

function aktionsZelle(r, index) {
  const menueId = `menue-${index}`;
  const name = r.nummer || 'Rechnung';
  const mehr = el('button', {
    type: 'button', klasse: 'r-mehr', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menueId,
    'aria-label': `Weitere Aktionen für ${name}`, title: 'Weitere Aktionen', ikon: 'more-vertical',
  });
  const menue = el('div', { klasse: 'r-menue', id: menueId, role: 'menu', 'aria-label': `Aktionen für ${name}`, hidden: true });
  for (const a of aktionen(r)) {
    if (a.trenner) menue.append(el('div', { klasse: 'r-menue-trenner', role: 'separator' }));
    const punkt = a.href
      ? el('a', { href: a.href, role: 'menuitem', tabindex: '-1', klasse: 'r-menue-punkt', 'data-schreibt': a.schreibt, ikon: a.ikon }, [el('span', { text: a.text })])
      : el('button', { type: 'button', role: 'menuitem', tabindex: '-1', klasse: 'r-menue-punkt', 'data-schreibt': a.schreibt, ikon: a.ikon }, [el('span', { text: a.text })]);
    if (a.los) punkt.addEventListener('click', () => { schliesseMenue(); a.los(); });
    menue.append(punkt);
  }
  menue.addEventListener('keydown', menueTasten);
  mehr.addEventListener('click', () => oeffneMenue(mehr, menue));
  mehr.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (offenesMenue?.menue !== menue) oeffneMenue(mehr, menue); }
  });

  // Noch nicht versendet: „Senden“ als kleiner Symbol-Knopf (Steuerberater: per data-schreibt ausgeblendet)
  let schnell = null;
  if (hauptAktion(r) === 'senden') {
    schnell = el('a', { href: sendenZiel(r), klasse: 'r-schnell', 'aria-label': `${name} senden`, title: 'Senden', ikon: 'send', 'data-schreibt': true });
  }
  return el('td', { klasse: 'r-aktionen-zelle' }, [el('div', { klasse: 'r-aktionen' }, [schnell, el('div', { klasse: 'r-menue-huelle' }, [mehr, menue])])]);
}

// ---------- Liste ----------
// Zeile wie in Qonto: links Kunde, darunter Nummer · Fälligkeit (und höchstens ein kleiner Zusatz),
// rechts Betrag und darunter das Status-Badge. Die ganze Zeile öffnet das Detail (Verlauf).
function zeile(r, index) {
  const name = r.nummer || 'Rechnung';
  const faellig = faelligText(r);
  const zusatz = [
    zeilenHinweis(r),
    r.mahnstufe ? stufeText(r.mahnstufe) : '',
    r.status === 'teilweise' || (r.bezahltCent > 0 && r.offenCent > 0) ? `offen ${geld(r.offenCent, r.waehrung)}` : '',
  ].filter(Boolean).join(' · ');
  const detail = el('button', { type: 'button', klasse: 'r-zeile-knopf' }, [
    el('span', { klasse: 'r-kunde', text: r.kunde || 'Ohne Kunde' }),
    el('span', { klasse: 'k-nur-sr', text: `, ${name}: Verlauf öffnen` }),
  ]);
  detail.addEventListener('click', () => oeffneDetail(r));
  const tr = el('tr', { 'data-status': r.status, 'data-id': r.clientId }, [
    el('td', { klasse: 'r-rechnung' }, [
      detail,
      el('span', { klasse: 'r-meta' }, [
        el('span', { klasse: 'r-nummer', text: name }),
        ' ',
        // Auf schmalen Listen steht die Fälligkeit hier statt in einer eigenen Spalte
        faellig ? el('span', { klasse: 'r-meta-faellig', text: faellig }) : null,
      ]),
      zusatz ? el('span', { klasse: 'r-zusatz', text: zusatz }) : null,
    ]),
    el('td', { klasse: 'r-faellig', text: r.faellig ? datumText(r.faellig) : '' }),
    el('td', { klasse: 'r-zahl r-betrag-zelle' }, [el('span', { klasse: 'r-betrag-haupt', text: geld(r.bruttoCent, r.waehrung) })]),
    el('td', { klasse: 'r-status' }, [el('span', { klasse: `k-chip k-chip--${r.status}`, text: badgeText(r), title: statusText(r) })]),
    aktionsZelle(r, index),
  ]);
  // Tippen irgendwo in der Zeile (außer auf Knöpfe und Menü) wirkt wie der Detail-Knopf
  tr.addEventListener('click', (e) => {
    if (e.target.closest('button, a, .r-menue')) return;
    if (getSelection()?.toString()) return;
    detail.click();
  });
  return tr;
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

function uebernimm(roh, { ruhig = false } = {}) {
  const daten = mapZahlstatus(roh);
  zustand.rechnungen = daten.rechnungen;
  versteckeFehler($('liste-fehler'));
  $('liste-plan').hidden = true;
  const ersteMal = !zustand.geladen;
  zustand.geladen = true;
  zeigeSummen(daten.summen);
  zeigeListe();
  // Beim ersten Laden gestaffelt einblenden, danach (Filter, Suche, Stand aus dem Zwischenspeicher) ohne Bewegung
  if (ersteMal && !ruhig) einblendenFolge($('liste'));
}

// Frischer Stand nach der Anzeige aus dem Zwischenspeicher: Liste ersetzen, ohne zu springen.
// Ein offenes Menü bleibt offen; gezeichnet wird, sobald es zu ist.
let ausstehend = null;
function uebernimmFrisch(roh) {
  if (offenesMenue) { ausstehend = roh; return; }
  const aktiv = document.activeElement;
  const zeileAlt = $('liste').contains(aktiv) ? aktiv.closest('tr[data-id]') : null;
  const art = ['r-zeile-knopf', 'r-schnell', 'r-mehr'].find((k) => aktiv?.classList?.contains(k));
  const scroll = window.scrollY;
  uebernimm(roh, { ruhig: true });
  if (window.scrollY !== scroll) window.scrollTo(window.scrollX, scroll);
  if (zeileAlt && art) {
    const neu = [...$('liste').querySelectorAll('tr[data-id]')].find((z) => z.dataset.id === zeileAlt.dataset.id);
    neu?.querySelector(`.${art}`)?.focus({ preventScroll: true });
  }
}

async function ladeListe() {
  try {
    const ausSpeicher = hatCache(PFADE.zahlstatus);
    const roh = await ladeMitCache(PFADE.zahlstatus, {
      beiFrisch: uebernimmFrisch,
      beiFehler: (err) => { if (fehlerArt(err) === 'abgemeldet') zurAnmeldung(); },
    });
    uebernimm(roh, { ruhig: ausSpeicher });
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

// ---------- Erinnerungen und Mahnungen: nur der Stand, eingestellt wird unter Einstellungen ----------
async function ladeAutoStand() {
  const [er, me] = await Promise.allSettled([api('GET', PFADE.einstellungen), api('GET', M_PFADE.einstellungen)]);
  const erinnerungen = er.status === 'fulfilled' ? mapEinstellungen(er.value) : null;
  const mahnungen = me.status === 'fulfilled' ? mapMahnEinstellungen(me.value) : null;
  $('er-kurz').textContent = kurzText(erinnerungen?.funktionen.erinnerungen ? erinnerungen : null, mahnungen);
}

// ---------- Start ----------
// Andere Firma oder anderes Konto als im Zwischenspeicher (z. B. Wechsel in einem anderen Tab): neu laden
kontoGewechselt(() => location.reload());

async function start() {
  tippsAktivieren();
  dialoge.einrichten({ nachAenderung: ladeListe, melde, abgemeldet: zurAnmeldung });
  let ich;
  try {
    // Einmal pro Seite (navigation.js), mit Zwischenspeicher sobald navigation.js ihn nutzt
    ich = await ladeIch();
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
  // Zurück von der Sende-Seite: „Gesendet an …“ kurz zeigen
  let ablage = null;
  try { ablage = sessionStorage; } catch { /* ohne Hinweis */ }
  const hinweis = nimmHinweis(ablage);
  if (hinweis) melde(hinweis);
  // Ruhiger Aufbau von oben nach unten: die Erinnerungs-Karte unter der Liste erscheint erst, wenn
  // Liste und Einstellungen da sind. So schiebt die nachladende Liste nichts Sichtbares nach unten.
  const karte = $('erinnerungen-karte');
  karte.hidden = true;
  const stand = ladeAutoStand();
  await ladeListe();
  await stand;
  karte.hidden = false;
  $('inhalt').removeAttribute('aria-busy');
}

start();
