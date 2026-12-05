// Einrichtung nach der Registrierung (konto/willkommen.html), Aufbau nach Mobbin/Untitled UI
// (Vorgabe: /mnt/project-files/saldwell/onboarding-konto/vorbilder.md):
//   0. Willkommen: der Weg in drei Punkten, "Los geht's" oder "Später einrichten" (zählt nicht als Schritt)
//   1. Daten aus diesem Browser übernehmen? (nur wenn die Gratis-App hier Daten hat)
//      "Übernehmen" lädt sofort hoch (gast-uebernahme.js), nicht erst beim nächsten Öffnen des Editors.
//   2. Wie rechnest du ab? Kleinunternehmer oder mit Umsatzsteuer (Auswahlkarten, sofort gespeichert)
//   3. Deine Firma: Pflichtangaben nach § 14 UStG; das Steuerfeld heißt je nach Wahl "Steuernummer"
//      (Kleinunternehmer brauchen keine USt-IdNr.) oder "Steuernummer oder USt-IdNr."
//   4. Wie wirst du bezahlt? (optional): IBAN und Zahlungsziel
// Am PC rechts eine Live-Vorschau des Rechnungskopfs. Danach "Alles bereit." mit "Erste Rechnung schreiben".
// Beim Öffnen merkt sich der Server "gestartet": die Übersicht leitet danach nicht mehr hierher um
// (server/einrichtung/umleitung.js).
// Prüfung der Firmendaten mit derselben Logik wie der Export (shared/firma-minimum.js).
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { fehlerText, zeigeMeldung, leereMeldung, markiere } from './formular.js';
import {
  ablauf, schrittAusHash, schrittText, fundText, zaehleGastDaten, uebernahmeFragen, gespeicherteWahl, merkeWahl,
  gastEinstellungen, vollstaendig, mitFirma, firmaFelder, mitBezahlung, ibanKompakt, ibanLesbar,
  teileSteuerkennung, ZAHLUNGSZIELE, uebernahmeText, uebernahmeHinweis, hatAbgelegt, holeAbgelegtZurueck,
  SCHRITTE, steuerWahl, mitSteuerWahl, vorschauDaten,
} from './einrichtung-logik.js';
import { uebernimmGastDaten, uebernimmGastFirma } from './gast-uebernahme.js';
import { speichereEinstellungen } from './firma-speichern.js';
import { fehlendeMindestangaben, hatFirmenname, mindestangabenVollstaendig, steuerfeldTexte } from '../../shared/firma-minimum.js';
import { isValidIBAN } from '../../shared/checks.js';
import { bindeSteuernummerMaske } from './steuernummer-maske.js';
import { ONBOARDING_KEY } from '../../shared/speicher-schluessel.js';

const TEXTE = Object.freeze({
  laden: 'Dein Konto konnte gerade nicht geladen werden. Lade die Seite bitte gleich noch einmal.',
  speichernFehler: 'Speichern hat nicht geklappt. Versuch es bitte gleich noch einmal.',
  speicherVoll: 'Dein Browser lässt gerade nichts speichern. Versuch es bitte noch einmal.',
  ibanFalsch: 'Diese IBAN stimmt nicht. Prüf sie bitte noch einmal.',
  pruefen: 'Bitte prüf die markierten Felder.',
  ustWaehlen: 'Bitte wähle eins aus.',
  speichert: 'Speichert …',
  uebernimmt: 'Wird übernommen …',
  uebernimmtZahl: (fertig, gesamt) => `Wird übernommen … ${fertig} von ${gesamt}`,
  uebernahmeSpaeter: 'Hat gerade nicht geklappt. Deine Daten kommen beim nächsten Öffnen des Editors in dein Konto.',
  zurueckNichtLeer: 'Hier liegen schon neue Daten. Die alten bleiben beiseitegelegt.',
  fertigMitBank: 'Deine Angaben und deine Bankverbindung stehen ab jetzt auf jeder Rechnung.',
  fertigOhneBank: 'Deine Angaben stehen ab jetzt auf jeder Rechnung.',
  fertigOffen: 'Fehlende Angaben trägst du später unter Einstellungen nach.',
});

const ANMELDEN = '/konto/anmelden.html?weiter=/konto/willkommen.html';
const DASHBOARD = '/konto/';
const $ = (id) => document.getElementById(id);

// Felder im Formular und ihre Namen in den Einstellungen (für die Fehler aus fehlendeMindestangaben)
const FELDER = Object.freeze({
  name: ['company.name'], street: ['company.street'], zip: ['company.zip'], city: ['company.city'],
  steuer: ['company.taxId', 'company.vatId'],
});

const zustand = {
  nutzer: null, // user.id (der gemerkte Stand der Cloud gehört genau dieser Person)
  schritte: [],
  index: 0,
  settings: null, // zuletzt gespeicherter bzw. geladener Stand (ganze Einstellungen)
  cloudSettings: null, // Einstellungen der Firma in der Cloud (GET /api/firma)
  version: 0,
  vorbelegt: false, // Formular "Deine Firma" schon einmal gefüllt
  klein: false, // Steuerstatus aus Schritt "Wie rechnest du ab?"
  mitStart: false, // Willkommensseite vor dem ersten Schritt
  beruehrt: new Set(),
};

// ---------- Ansicht und Fortschritt ----------

function zeigeFortschritt() {
  const n = zustand.schritte.length;
  const nr = Math.min(zustand.index, n - 1);
  $('fortschritt').hidden = false;
  $('zaehler').textContent = schrittText(nr, n);
  const balken = $('balken');
  balken.setAttribute('aria-valuemax', String(n));
  balken.setAttribute('aria-valuenow', String(nr + 1));
  // Screenreader sagen sonst „67 Prozent“ statt „Schritt 2 von 3“
  balken.setAttribute('aria-valuetext', schrittText(nr, n));
  // Ein Segment je Schritt (Untitled UI „Progress steps“): erledigt, aktuell, offen
  while (balken.children.length < n) balken.append(document.createElement('span'));
  while (balken.children.length > n) balken.lastElementChild.remove();
  [...balken.children].forEach((seg, i) => {
    seg.className = `wk-segment${i < nr ? ' ist-erledigt' : i === nr ? ' ist-aktuell' : ''}`;
  });
}

const ALLE_ANSICHTEN = [
  'ansicht-laden', 'schritt-start', 'schritt-uebernahme', 'schritt-steuer', 'schritt-firma', 'schritt-bezahlung',
  'schritt-fertig', 'ansicht-fehler',
];
/** Schritte mit Live-Vorschau des Rechnungskopfs (am PC rechts, auf dem Handy ausgeblendet). */
const MIT_VORSCHAU = new Set(['schritt-steuer', 'schritt-firma', 'schritt-bezahlung']);

function zeige(id, richtung = 'vor') {
  for (const a of ALLE_ANSICHTEN) $(a).hidden = a !== id;
  $('vorschau').hidden = !MIT_VORSCHAU.has(id);
  $('inhalt').classList.toggle('wk-haupt--geteilt', MIT_VORSCHAU.has(id));
  // „Später einrichten“ oben rechts nur in den Schritten (Willkommen hat ihn unten, Fertig braucht ihn nicht)
  $('kopf-spaeter').hidden = !(id.startsWith('schritt-') && id !== 'schritt-start' && id !== 'schritt-fertig');
  const ansicht = $(id);
  ansicht.dataset.richtung = richtung;
  $('inhalt').removeAttribute('aria-busy');
  const titel = ansicht.querySelector('h1');
  if (titel) {
    titel.setAttribute('tabindex', '-1');
    // Beim Schrittwechsel liest der Screenreader mit der Überschrift auch „Schritt 2 von 3“ vor
    if ($('fortschritt').hidden) titel.removeAttribute('aria-describedby');
    else titel.setAttribute('aria-describedby', 'zaehler');
    titel.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0 });
}

function geheZu(index, richtung = 'vor') {
  zustand.index = Math.max(0, Math.min(index, zustand.schritte.length));
  if (zustand.index >= zustand.schritte.length) { zeigeFertig(); return; }
  const key = zustand.schritte[zustand.index];
  try { history.replaceState(null, '', `#schritt=${key}`); } catch { /* egal */ }
  zeigeFortschritt();
  if (key === 'steuer') fuelleSteuer();
  if (key === 'firma') fuelleFirma();
  if (key === 'bezahlung') fuelleBezahlung();
  aktualisiereVorschau();
  // Zurück gibt es nicht im ersten Schritt (außer zurück zur Willkommensseite)
  for (const k of document.querySelectorAll(`#schritt-${key} [data-zurueck]`)) k.hidden = zustand.index === 0 && !zustand.mitStart;
  zeige(`schritt-${key}`, richtung);
}

const weiter = () => geheZu(zustand.index + 1, 'vor');
const zurueck = () => {
  if (zustand.index === 0 && zustand.mitStart) { zeigeStart('zurueck'); return; }
  geheZu(zustand.index - 1, 'zurueck');
};

function zeigeStart(richtung = 'vor') {
  try { history.replaceState(null, '', location.pathname); } catch { /* egal */ }
  $('fortschritt').hidden = true;
  zeige('schritt-start', richtung);
}

function zeigeFertig() {
  try { history.replaceState(null, '', location.pathname); } catch { /* egal */ }
  $('fortschritt').hidden = true;
  const mitBank = Boolean(zustand.settings?.company?.iban);
  const firmaOk = mindestangabenVollstaendig(vollstaendig(zustand.settings));
  $('fertig-text').textContent = !firmaOk ? TEXTE.fertigOffen : mitBank ? TEXTE.fertigMitBank : TEXTE.fertigOhneBank;
  // Ohne vollständige Firmendaten ist die Übersicht (mit der Einrichtungs-Karte) der bessere nächste Schritt
  $('erste-rechnung').hidden = !firmaOk;
  $('zum-dashboard').classList.toggle('k-knopf--zweit', firmaOk);
  // Nach "Neu starten" noch einmal umentscheiden können (kleiner Textknopf)
  $('zurueckholen').hidden = !(gespeicherteWahl(localStorage) === 'nein' && hatAbgelegt(localStorage));
  zeige('schritt-fertig');
  $('titel-fertig').setAttribute('aria-describedby', 'fertig-text');
}

async function holeAlteDatenZurueck() {
  const knopf = $('alte-daten');
  const hinweis = $('zurueck-hinweis');
  hinweis.textContent = '';
  if (!holeAbgelegtZurueck(localStorage)) { hinweis.textContent = TEXTE.zurueckNichtLeer; return; }
  api('PUT', '/api/konto/einrichtung', { uebernahme: 'ja' }).catch(() => {});
  const ergebnis = await uebernimmJetzt(knopf);
  const ok = etwasUebernommen(ergebnis) || (ergebnis && !ergebnis.unterbrochen);
  knopf.hidden = true;
  $('zurueck-zeile').hidden = !ok;
  if (ok) $('zurueck-text').textContent = uebernahmeText(ergebnis);
  hinweis.textContent = ok ? (uebernahmeHinweis(ergebnis)?.text ?? '') : TEXTE.uebernahmeSpaeter;
  // Der Knopf verschwindet: Fokus auf „Zur Übersicht“, das Ergebnis wird dabei mit vorgelesen
  $('zum-dashboard').setAttribute('aria-describedby', ok ? 'zurueck-zeile zurueck-hinweis' : 'zurueck-hinweis');
  $('zum-dashboard').focus();
}

function zeigeFehler(text) {
  $('fortschritt').hidden = true;
  $('fehler-text').textContent = text;
  zeige('ansicht-fehler');
}

// ---------- Speichern der Einstellungen (mit optimistischer Sperre) ----------

/** Speichert die Einstellungen, die aendern(basis) liefert (gemeinsam mit der Seite Einstellungen). */
async function speichere(aendern) {
  const r = await speichereEinstellungen({ basis: zustand.settings, version: zustand.version, nutzer: zustand.nutzer, aendern });
  zustand.settings = r.settings;
  zustand.version = r.version;
}

function sperreKnoepfe(form, an) {
  for (const k of form.querySelectorAll('button')) k.disabled = an;
  const absenden = form.querySelector('button[type="submit"]');
  // Fokus nach dem Entsperren zurück auf den Knopf (beim Sperren fällt er sonst auf die Seite)
  if (!an && document.activeElement === document.body && !form.closest('[hidden]')) queueMicrotask(() => absenden.focus());
  if (an) {
    absenden.setAttribute('aria-busy', 'true');
    absenden.dataset.text = absenden.textContent;
    absenden.textContent = TEXTE.speichert;
  } else {
    absenden.removeAttribute('aria-busy');
    if (absenden.dataset.text) absenden.textContent = absenden.dataset.text;
  }
}

// ---------- Schritt: Daten aus diesem Browser ----------

/** Knopf mit Ladekreis und Text "Wird übernommen …" (bei vielen Daten mit Zähler). */
function zeigeLaedt(knopf, an) {
  if (an) {
    knopf.dataset.text ??= knopf.textContent;
    knopf.textContent = TEXTE.uebernimmt;
    knopf.setAttribute('aria-busy', 'true');
    knopf.disabled = true;
  } else {
    knopf.removeAttribute('aria-busy');
    knopf.disabled = false;
    if (knopf.dataset.text) knopf.textContent = knopf.dataset.text;
  }
}

/**
 * Lädt die Gastdaten jetzt ins Konto und bringt danach Firmendaten und Version auf den neuen Stand.
 * Wirft nicht: bei einem unerwarteten Fehler bleibt alles im Browser (die Brücke holt es später nach).
 * @returns {Promise<object|null>} Ergebnis von uebernimmGastDaten oder null
 */
async function uebernimmJetzt(knopf) {
  zeigeLaedt(knopf, true);
  let ergebnis = null;
  try {
    ergebnis = await uebernimmGastDaten({
      api,
      storage: localStorage,
      nutzer: zustand.nutzer,
      cloudFirma: { settings: zustand.cloudSettings, settingsVersion: zustand.version },
      fortschritt: (fertig, gesamt) => { if (gesamt > 10) knopf.textContent = TEXTE.uebernimmtZahl(fertig, gesamt); },
    });
    const firma = await api('GET', '/api/firma').catch(() => null);
    if (firma) {
      zustand.cloudSettings = firma.settings ?? null;
      zustand.version = firma.settingsVersion ?? zustand.version;
      const gast = gastEinstellungen(localStorage);
      zustand.settings = vollstaendig(hatCloudFirma() || !gast ? zustand.cloudSettings : gast);
    }
  } catch {
    ergebnis = null;
  }
  zeigeLaedt(knopf, false);
  return ergebnis;
}

/** Nach der Wahl in Schritt 1: was jetzt schon vollständig ist, fällt aus den weiteren Schritten heraus. */
function schritteNeuBerechnen() {
  const davor = zustand.schritte.slice(0, zustand.index + 1);
  zustand.schritte = [...davor, ...ablauf({ mitUebernahme: false, settings: zustand.cloudSettings })];
  zeigeFortschritt();
}

const etwasUebernommen = (e) => Boolean(e && (e.rechnungen || e.kunden || e.einstellungen || e.schonDa));

/** Ergebniszeile mit Haken und ggf. ruhigem Hinweis (Grenze erreicht, Rest folgt später). */
function zeigeErgebnis(ergebnis) {
  const meldung = $('meldung-uebernahme');
  $('wahl').hidden = true;
  $('uebernahme-hinweis').hidden = true;
  $('uebernahme-ergebnis').hidden = false;
  const ok = etwasUebernommen(ergebnis) || (ergebnis && !ergebnis.unterbrochen);
  $('ergebnis-zeile').hidden = !ok;
  if (ok) $('ergebnis-text').textContent = uebernahmeText(ergebnis);
  else zeigeMeldung(meldung, TEXTE.uebernahmeSpaeter);
  const hinweis = ok ? uebernahmeHinweis(ergebnis) : null;
  $('ergebnis-hinweis').hidden = !hinweis;
  $('ergebnis-hinweis-text').textContent = hinweis?.text ?? '';
  const link = $('ergebnis-link');
  link.hidden = !hinweis?.link;
  if (hinweis?.link) { link.href = hinweis.link.href; link.textContent = hinweis.link.text; }
  // Fokus auf „Weiter“; das Ergebnis hängt als Beschreibung daran und wird so sicher vorgelesen
  // (eine eben eingeblendete Statuszeile lesen nicht alle Screenreader vor)
  const weiterKnopf = $('uebernahme-weiter');
  weiterKnopf.setAttribute('aria-describedby', ok ? (hinweis ? 'ergebnis-zeile ergebnis-hinweis' : 'ergebnis-zeile') : 'meldung-uebernahme');
  weiterKnopf.focus();
}

async function waehle(wahl) {
  const meldung = $('meldung-uebernahme');
  leereMeldung(meldung);
  if (!merkeWahl(localStorage, wahl)) { zeigeMeldung(meldung, TEXTE.speicherVoll); return; }
  // Auf dem Server nur zur Information (Einrichtungs-Karte); die Brücke richtet sich nach dem Browser
  api('PUT', '/api/konto/einrichtung', { uebernahme: wahl }).catch(() => {});
  zustand.vorbelegt = false;
  if (wahl === 'ja') {
    $('neu-starten').disabled = true;
    const ergebnis = await uebernimmJetzt($('uebernehmen'));
    schritteNeuBerechnen();
    zeigeErgebnis(ergebnis);
    return;
  }
  // Bei "Neu starten" nicht mit den Gastdaten vorbelegen
  if (!hatCloudFirma()) zustand.settings = vollstaendig(zustand.cloudSettings);
  schritteNeuBerechnen();
  weiter();
}

function richteUebernahmeEin() {
  $('fund-text').textContent = fundText(zaehleGastDaten(localStorage));
  $('uebernehmen').addEventListener('click', () => waehle('ja'));
  $('neu-starten').addEventListener('click', () => {
    $('wahl').hidden = true;
    $('uebernahme-hinweis').hidden = true;
    $('neu-sicher').hidden = false;
    $('neu-ja').focus();
  });
  const abbrechen = () => {
    $('neu-sicher').hidden = true;
    $('wahl').hidden = false;
    $('uebernahme-hinweis').hidden = false;
    $('neu-starten').focus();
  };
  $('neu-abbrechen').addEventListener('click', abbrechen);
  // Escape bricht die Rückfrage ab wie "Abbrechen"
  $('neu-sicher').addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); abbrechen(); } });
  $('neu-ja').addEventListener('click', () => waehle('nein'));
  $('uebernahme-weiter').addEventListener('click', () => weiter());
}

// ---------- Schritt: Wie rechnest du ab? ----------

const formSteuer = () => $('form-steuer');
const gewaehlt = () => formSteuer().querySelector('input[name="ust"]:checked')?.value ?? null;

function fuelleSteuer() {
  const wahl = gewaehlt() ?? steuerWahl(zustand.settings);
  for (const r of formSteuer().querySelectorAll('input[name="ust"]')) r.checked = r.value === wahl;
  zustand.klein = wahl === 'klein';
}

function richteSteuerEin() {
  const f = formSteuer();
  const zeigeTipp = (an) => {
    $('klein-info').hidden = !an;
    $('klein-info-knopf').setAttribute('aria-expanded', String(an));
  };
  $('klein-info-knopf').addEventListener('click', () => zeigeTipp($('klein-info').hidden));
  // Escape schließt die Erklärung wieder, der Fokus bleibt am Knopf
  f.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !$('klein-info').hidden) { ev.preventDefault(); zeigeTipp(false); $('klein-info-knopf').focus(); }
  });
  f.addEventListener('change', () => {
    $('f-ust-hinweis').textContent = '';
    zustand.klein = gewaehlt() === 'klein';
    aktualisiereVorschau();
  });
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const meldung = $('meldung-steuer');
    leereMeldung(meldung);
    const wahl = gewaehlt();
    if (!wahl) {
      $('f-ust-hinweis').textContent = TEXTE.ustWaehlen;
      f.querySelector('input[name="ust"]').focus();
      return;
    }
    zustand.klein = wahl === 'klein';
    // Gleich speichern: wer danach „Später einrichten“ wählt, hat den Steuerstatus trotzdem im Konto
    // Nur überspringen, wenn genau dieser Stand schon in der Cloud liegt (nicht nur im Browser vorbelegt)
    if (hatCloudFirma() && zustand.klein === (zustand.cloudSettings?.kleinunternehmer === true)) { weiter(); return; }
    sperreKnoepfe(f, true);
    try {
      await speichere((basis) => mitSteuerWahl(basis, wahl));
      weiter();
    } catch (err) {
      zeigeMeldung(meldung, err instanceof ApiFehler ? fehlerText(err) : TEXTE.speichernFehler);
    } finally {
      sperreKnoepfe(f, false);
    }
  });
}

// ---------- Live-Vorschau (Rechnungskopf) ----------

function setzeVorschau(id, feld) {
  const el = $(id);
  el.textContent = feld.text;
  el.classList.toggle('ist-leer', feld.leer);
}

function aktualisiereVorschau() {
  const f = formFirma();
  const e = {
    name: f.elements.name.value, street: f.elements.street.value, zip: f.elements.zip.value,
    city: f.elements.city.value, steuer: f.elements.steuer.value, iban: formBezahlung().elements.iban.value,
  };
  const v = vorschauDaten(e, { klein: zustand.klein });
  setzeVorschau('v-name', v.name);
  setzeVorschau('v-strasse', v.strasse);
  setzeVorschau('v-ort', v.ort);
  setzeVorschau('v-steuer', v.steuer);
  setzeVorschau('v-bank', v.bank);
  $('v-initial').textContent = v.initial;
  $('v-ust').textContent = v.ust;
}

// ---------- Schritt: Deine Firma ----------

const formFirma = () => $('form-firma');

function leseFirma() {
  const f = formFirma();
  return {
    name: f.elements.name.value, street: f.elements.street.value, zip: f.elements.zip.value,
    city: f.elements.city.value, steuer: f.elements.steuer.value, kleinunternehmer: zustand.klein,
  };
}

const TEXT_SPAETER = 'Du kannst sie auch später eintragen.';

/** Beschriftung des Steuerfelds je nach Steuerstatus (Kleinunternehmer: nur „Steuernummer“). */
function beschrifteSteuerfeld() {
  const t = steuerfeldTexte(zustand.klein);
  $('f-steuer-label').textContent = t.label;
  $('f-steuer').placeholder = t.platzhalter;
  $('f-steuer-info').textContent = `${t.hinweis} ${TEXT_SPAETER}`;
}

function fuelleFirma() {
  beschrifteSteuerfeld();
  if (zustand.vorbelegt) { pruefeFirma(); return; }
  zustand.vorbelegt = true;
  const werte = firmaFelder(zustand.settings);
  const f = formFirma();
  for (const k of ['name', 'street', 'zip', 'city', 'steuer']) f.elements[k].value = werte[k] ?? '';
  zustand.beruehrt = new Set(Object.keys(FELDER).filter((k) => String(werte[k] ?? '').trim()));
  pruefeFirma();
}

/** Prüft live; Fehlertexte nur bei berührten Feldern, Haken bei gültigen. @returns Anzahl Fehler */
function pruefeFirma({ alle = false } = {}) {
  const f = formFirma();
  // Steuernummer darf hier leer bleiben (später unter Einstellungen > Firma oder beim ersten Export).
  // Eine eingegebene muss aber stimmen.
  const steuerLeer = !f.elements.steuer.value.trim();
  const fehler = fehlendeMindestangaben(mitFirma(zustand.settings, leseFirma()))
    .filter((x) => !(steuerLeer && FELDER.steuer.includes(x.field)));
  let anzahl = 0;
  for (const [feld, pfade] of Object.entries(FELDER)) {
    const input = f.elements[feld];
    const problem = fehler.find((x) => pfade.includes(x.field));
    const zeigen = alle || zustand.beruehrt.has(feld);
    const hinweis = $(`f-${feld === 'steuer' ? 'steuer' : feld}-hinweis`);
    hinweis.textContent = problem && zeigen ? problem.message : '';
    markiere(input, Boolean(problem && zeigen));
    input.closest('.wk-huelle').classList.toggle('ist-gueltig', !problem && input.value.trim() !== '');
    if (problem) anzahl++;
  }
  return anzahl;
}

function richteFirmaEin() {
  const f = formFirma();
  bindeSteuernummerMaske(f.elements.steuer, { plz: () => f.elements.zip.value });
  f.addEventListener('input', (ev) => {
    if (ev.target.name in FELDER && ev.target.getAttribute('aria-invalid') === 'true') zustand.beruehrt.add(ev.target.name);
    // Alles passt wieder: alte Meldung "Bitte prüf …" weg
    if (pruefeFirma() === 0) leereMeldung($('meldung-firma'));
    aktualisiereVorschau();
  });
  f.addEventListener('focusout', (ev) => {
    if (!(ev.target.name in FELDER) || !ev.target.value.trim()) return;
    if (ev.target.name === 'steuer') {
      // USt-IdNr. einheitlich schreiben (Großbuchstaben, ohne Leerzeichen)
      const t = teileSteuerkennung(ev.target.value);
      if (t.feld === 'vatId') ev.target.value = t.wert;
    }
    zustand.beruehrt.add(ev.target.name);
    pruefeFirma();
  });
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const meldung = $('meldung-firma');
    leereMeldung(meldung);
    if (pruefeFirma({ alle: true })) {
      zeigeMeldung(meldung, TEXTE.pruefen);
      f.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }
    const werte = leseFirma();
    sperreKnoepfe(f, true);
    try {
      await speichere((basis) => mitFirma(basis, werte));
      weiter();
    } catch (err) {
      zeigeMeldung(meldung, err instanceof ApiFehler ? fehlerText(err) : TEXTE.speichernFehler);
    } finally {
      sperreKnoepfe(f, false);
    }
  });
}

// ---------- Schritt: Bezahlt werden ----------

const formBezahlung = () => $('form-bezahlung');

function fuelleBezahlung() {
  const s = vollstaendig(zustand.settings);
  const f = formBezahlung();
  f.elements.iban.value = ibanLesbar(s.company.iban);
  const tage = ZAHLUNGSZIELE.includes(Number(s.defaults.paymentDays)) ? Number(s.defaults.paymentDays) : 14;
  $(`ziel-${tage}`).checked = true;
  pruefeIban();
}

function pruefeIban({ zeigen = false } = {}) {
  const input = formBezahlung().elements.iban;
  const wert = ibanKompakt(input.value);
  const ok = wert !== '' && isValidIBAN(wert);
  const falsch = wert !== '' && !ok;
  input.closest('.wk-huelle').classList.toggle('ist-gueltig', ok);
  if (zeigen || !falsch) {
    $('f-iban-hinweis').textContent = falsch ? TEXTE.ibanFalsch : '';
    markiere(input, falsch);
  }
  return !falsch;
}

function richteBezahlungEin() {
  const f = formBezahlung();
  f.elements.iban.addEventListener('input', () => { pruefeIban(); aktualisiereVorschau(); });
  f.elements.iban.addEventListener('focusout', () => {
    if (pruefeIban({ zeigen: true }) && f.elements.iban.value.trim()) f.elements.iban.value = ibanLesbar(f.elements.iban.value);
  });
  $('bezahlung-spaeter').addEventListener('click', () => weiter());
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const meldung = $('meldung-bezahlung');
    leereMeldung(meldung);
    if (!pruefeIban({ zeigen: true })) { f.elements.iban.focus(); return; }
    const iban = f.elements.iban.value;
    const paymentDays = Number(f.querySelector('input[name="ziel"]:checked')?.value ?? 14);
    const s = vollstaendig(zustand.settings);
    // Nichts geändert: nicht speichern
    if (ibanKompakt(iban) === ibanKompakt(s.company.iban) && paymentDays === Number(s.defaults.paymentDays)) { weiter(); return; }
    sperreKnoepfe(f, true);
    try {
      await speichere((basis) => mitBezahlung(basis, { iban, paymentDays }));
      weiter();
    } catch (err) {
      zeigeMeldung(meldung, err instanceof ApiFehler ? fehlerText(err) : TEXTE.speichernFehler);
    } finally {
      sperreKnoepfe(f, false);
    }
  });
}

// ---------- Start ----------

const hatCloudFirma = () => hatFirmenname(zustand.cloudSettings);

async function start() {
  let ich;
  try {
    ich = await api('GET', '/api/konto/ich');
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { location.replace(ANMELDEN); return; }
    zeigeFehler(TEXTE.laden);
    return;
  }
  if (!ich?.user?.id) { location.replace(ANMELDEN); return; }
  // Unbestätigt, Steuerberater (nur lesend) oder Mitarbeiter (Firmendaten ändert nur der Inhaber):
  // die Übersicht erklärt den Rest
  if (!ich.user.emailVerified || !ich.company?.id || ich.company.role !== 'owner') {
    location.replace(DASHBOARD);
    return;
  }
  let firma;
  try {
    firma = await api('GET', '/api/firma');
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { location.replace(ANMELDEN); return; }
    zeigeFehler(TEXTE.laden);
    return;
  }
  // Wer die Einrichtung im Konto macht, braucht in der App kein Gast-Willkommen mehr (Merker wie web/js/onboarding.js)
  try {
    if (!localStorage.getItem(ONBOARDING_KEY)) {
      localStorage.setItem(ONBOARDING_KEY, JSON.stringify({ gast: { gesehen: new Date().toISOString(), erledigt: null } }));
    }
  } catch { /* privater Modus */ }
  zustand.nutzer = ich.user.id;
  zustand.cloudSettings = firma?.settings ?? null;
  zustand.version = firma?.settingsVersion ?? 0;
  const mitUebernahme = uebernahmeFragen(localStorage, ich.user.id);
  // Ohne Frage nach der Übernahme: vollständige Firmendaten aus der Gratis-App gleich ins Konto,
  // damit weder diese Seite noch die Karte auf der Übersicht sie noch einmal abfragt
  if (!mitUebernahme) {
    const neu = await uebernimmGastFirma({
      api, storage: localStorage, nutzer: ich.user.id, cloudFirma: { settings: zustand.cloudSettings, settingsVersion: zustand.version },
    });
    if (neu) { zustand.cloudSettings = neu.settings; zustand.version = neu.settingsVersion; }
  }
  // Vorbelegen: Cloud, sonst die Firmendaten aus der Gratis-App in diesem Browser (außer nach "Neu starten")
  const gast = gespeicherteWahl(localStorage) === 'nein' ? null : gastEinstellungen(localStorage);
  zustand.settings = vollstaendig(hatCloudFirma() || !gast ? zustand.cloudSettings : gast);

  // Erledigte Schritte überspringen (maßgeblich ist, was schon im Konto liegt);
  // ein ausdrücklich angesprungener Schritt (#schritt=firma aus den Einstellungen) bleibt
  let ziel = schrittAusHash(location.hash, SCHRITTE);
  zustand.schritte = ablauf({ mitUebernahme, settings: zustand.cloudSettings, ziel });
  if (!zustand.schritte.includes(ziel)) ziel = null;
  zustand.klein = zustand.settings.kleinunternehmer === true;
  // Willkommensseite nur beim regulären Einstieg mit offener Firma, nicht beim Sprung aus den Einstellungen
  zustand.mitStart = !ziel && zustand.schritte.includes('firma');
  // Einmal geöffnet: die Übersicht leitet nicht mehr hierher um
  api('PUT', '/api/konto/einrichtung', { gestartet: true }).catch(() => {});
  if (zustand.schritte.includes('uebernahme')) richteUebernahmeEin();
  richteSteuerEin();
  richteFirmaEin();
  richteBezahlungEin();
  $('alte-daten').addEventListener('click', holeAlteDatenZurueck);
  for (const k of document.querySelectorAll('[data-zurueck]')) k.addEventListener('click', zurueck);

  $('los').addEventListener('click', () => geheZu(0, 'vor'));
  if (zustand.mitStart) zeigeStart();
  else if (!zustand.schritte.length) zeigeFertig();
  else geheZu(ziel && zustand.schritte.includes(ziel) ? zustand.schritte.indexOf(ziel) : 0);
  addEventListener('hashchange', () => {
    const neu = schrittAusHash(location.hash, zustand.schritte);
    if (neu && neu !== zustand.schritte[zustand.index]) geheZu(zustand.schritte.indexOf(neu));
  });
}

start();
