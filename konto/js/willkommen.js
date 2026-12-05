// Einrichtung nach der Registrierung (konto/willkommen.html): höchstens drei kurze Schritte.
//   1. Daten aus diesem Browser übernehmen? (nur wenn die Gratis-App hier Daten hat)
//      "Übernehmen" lädt sofort hoch (gast-uebernahme.js), nicht erst beim nächsten Öffnen des Editors.
//   2. Deine Firma: nur die Pflichtangaben nach § 14 UStG und Kleinunternehmer ja/nein
//   3. Bezahlt werden (optional): IBAN und Zahlungsziel
// Danach ein kurzer Erfolgsmoment und der Weg aufs Dashboard, nicht in den Editor.
// Prüfung der Firmendaten mit derselben Logik wie der Export (shared/firma-minimum.js).
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { fehlerText, zeigeMeldung, leereMeldung, markiere } from './formular.js';
import {
  ablauf, schrittAusHash, schrittText, fundText, zaehleGastDaten, uebernahmeFragen, gespeicherteWahl, merkeWahl,
  gastEinstellungen, einstellungenInGast, vollstaendig, mitFirma, firmaFelder, mitBezahlung, ibanKompakt, ibanLesbar,
  teileSteuerkennung, ZAHLUNGSZIELE, uebernahmeText, uebernahmeHinweis, hatAbgelegt, holeAbgelegtZurueck,
} from './einrichtung-logik.js';
import { uebernimmGastDaten, uebernimmGastFirma, merkeEinstellungen } from './gast-uebernahme.js';
import { fehlendeMindestangaben, hatFirmenname, mindestangabenVollstaendig } from '../../shared/firma-minimum.js';
import { isValidIBAN } from '../../shared/checks.js';
import { ONBOARDING_KEY } from '../../shared/speicher-schluessel.js';

const TEXTE = Object.freeze({
  laden: 'Dein Konto konnte gerade nicht geladen werden. Lade die Seite bitte gleich noch einmal.',
  speichernFehler: 'Speichern hat nicht geklappt. Versuch es bitte gleich noch einmal.',
  speicherVoll: 'Dein Browser lässt gerade nichts speichern. Versuch es bitte noch einmal.',
  ibanFalsch: 'Diese IBAN stimmt nicht. Prüf sie bitte noch einmal.',
  pruefen: 'Bitte prüf die markierten Felder.',
  speichert: 'Speichert …',
  uebernimmt: 'Wird übernommen …',
  uebernimmtZahl: (fertig, gesamt) => `Wird übernommen … ${fertig} von ${gesamt}`,
  uebernahmeSpaeter: 'Hat gerade nicht geklappt. Deine Daten kommen beim nächsten Öffnen des Editors in dein Konto.',
  zurueckNichtLeer: 'Hier liegen schon neue Daten. Die alten bleiben beiseitegelegt.',
  fertigMitBank: 'Firmendaten und Bankverbindung sind gespeichert.',
  fertigOhneBank: 'Deine Firmendaten sind gespeichert.',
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
  // Breite als Skalierung (nur transform, weich per CSS)
  $('balken-fuellung').style.transform = `scaleX(${(nr + 1) / n})`;
}

const ALLE_ANSICHTEN = ['ansicht-laden', 'schritt-uebernahme', 'schritt-firma', 'schritt-bezahlung', 'schritt-fertig', 'ansicht-fehler'];

function zeige(id, richtung = 'vor') {
  for (const a of ALLE_ANSICHTEN) $(a).hidden = a !== id;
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
  if (key === 'firma') fuelleFirma();
  if (key === 'bezahlung') fuelleBezahlung();
  // Zurück gibt es nicht im ersten Schritt
  for (const k of document.querySelectorAll(`#schritt-${key} [data-zurueck]`)) k.hidden = zustand.index === 0;
  zeige(`schritt-${key}`, richtung);
}

const weiter = () => geheZu(zustand.index + 1, 'vor');
const zurueck = () => geheZu(zustand.index - 1, 'zurueck');

function zeigeFertig() {
  try { history.replaceState(null, '', location.pathname); } catch { /* egal */ }
  $('fortschritt').hidden = true;
  const mitBank = Boolean(zustand.settings?.company?.iban);
  const firmaOk = mindestangabenVollstaendig(vollstaendig(zustand.settings));
  $('fertig-text').textContent = !firmaOk ? TEXTE.fertigOffen : mitBank ? TEXTE.fertigMitBank : TEXTE.fertigOhneBank;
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

/**
 * Speichert die Einstellungen, die aendern(basis) liefert. Bei 409 (anderswo geändert):
 * aktuellen Stand holen, die Eingaben darauf anwenden und einmal neu versuchen.
 */
async function speichere(aendern) {
  let basis = zustand.settings;
  let version = zustand.version;
  for (let versuch = 0; ; versuch++) {
    const settings = aendern(basis);
    try {
      const res = await api('PUT', '/api/firma/einstellungen', { settings, version });
      zustand.settings = settings;
      zustand.version = res?.settingsVersion ?? version + 1;
      // Gratis-App in diesem Browser auf denselben Stand bringen (sonst schriebe die Brücke Altes zurück)
      // und merken, dass beide gleich sind (sonst lüde die Brücke dieselben Einstellungen noch einmal hoch)
      if (gespeicherteWahl(localStorage) !== 'nein' && einstellungenInGast(localStorage, settings)) {
        merkeEinstellungen(localStorage, zustand.nutzer, settings, zustand.version);
      }
      return;
    } catch (err) {
      if (!(err instanceof ApiFehler) || err.status !== 409 || versuch > 0) throw err;
      let aktuell = err.daten?.aktuell;
      if (!aktuell) {
        const firma = await api('GET', '/api/firma');
        aktuell = { settings: firma?.settings, version: firma?.settingsVersion };
      }
      basis = vollstaendig(aktuell.settings);
      version = aktuell.version ?? version;
    }
  }
}

function sperreKnoepfe(form, an) {
  for (const k of form.querySelectorAll('button')) k.disabled = an;
  const absenden = form.querySelector('button[type="submit"]');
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

// ---------- Schritt: Deine Firma ----------

const formFirma = () => $('form-firma');

function leseFirma() {
  const f = formFirma();
  return {
    name: f.elements.name.value, street: f.elements.street.value, zip: f.elements.zip.value,
    city: f.elements.city.value, steuer: f.elements.steuer.value, kleinunternehmer: f.elements.kleinunternehmer.checked,
  };
}

function fuelleFirma() {
  if (zustand.vorbelegt) return;
  zustand.vorbelegt = true;
  const werte = firmaFelder(zustand.settings);
  const f = formFirma();
  for (const k of ['name', 'street', 'zip', 'city', 'steuer']) f.elements[k].value = werte[k] ?? '';
  f.elements.kleinunternehmer.checked = werte.kleinunternehmer;
  zustand.beruehrt = new Set(Object.keys(FELDER).filter((k) => String(werte[k] ?? '').trim()));
  pruefeFirma();
}

/** Prüft live; Fehlertexte nur bei berührten Feldern, Haken bei gültigen. @returns Anzahl Fehler */
function pruefeFirma({ alle = false } = {}) {
  const fehler = fehlendeMindestangaben(mitFirma(zustand.settings, leseFirma()));
  const f = formFirma();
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
  f.addEventListener('input', (ev) => {
    if (ev.target.name in FELDER && ev.target.getAttribute('aria-invalid') === 'true') zustand.beruehrt.add(ev.target.name);
    // Alles passt wieder: alte Meldung "Bitte prüf …" weg
    if (pruefeFirma() === 0) leereMeldung($('meldung-firma'));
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
  // Ohne Firmendaten geht es trotzdem weiter: die Karte „Einrichtung“ auf dem Dashboard erinnert daran.
  $('firma-spaeter').addEventListener('click', () => weiter());
  const zeigeTipp = (an) => {
    $('klein-info').hidden = !an;
    $('klein-info-knopf').setAttribute('aria-expanded', String(an));
  };
  $('klein-info-knopf').addEventListener('click', () => zeigeTipp($('klein-info').hidden));
  // Escape schließt die Erklärung wieder, der Fokus bleibt am Knopf
  $('klein-info-knopf').addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !$('klein-info').hidden) { ev.preventDefault(); zeigeTipp(false); }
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
  f.elements.iban.addEventListener('input', () => pruefeIban());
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
  // Unbestätigt oder Steuerberater (nur lesend): die Übersicht erklärt den Rest
  if (!ich.user.emailVerified || ich.company?.role === 'accountant' || !ich.company?.id) {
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
  const ziel = schrittAusHash(location.hash, ['uebernahme', 'firma', 'bezahlung']);
  zustand.schritte = ablauf({ mitUebernahme, settings: zustand.cloudSettings, ziel });
  if (zustand.schritte.includes('uebernahme')) richteUebernahmeEin();
  richteFirmaEin();
  richteBezahlungEin();
  $('alte-daten').addEventListener('click', holeAlteDatenZurueck);
  for (const k of document.querySelectorAll('[data-zurueck]')) k.addEventListener('click', zurueck);

  geheZu(ziel && zustand.schritte.includes(ziel) ? zustand.schritte.indexOf(ziel) : 0);
  addEventListener('hashchange', () => {
    const neu = schrittAusHash(location.hash, zustand.schritte);
    if (neu && neu !== zustand.schritte[zustand.index]) geheZu(zustand.schritte.indexOf(neu));
  });
}

start();
