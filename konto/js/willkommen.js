// Einrichtung nach der Registrierung (konto/willkommen.html): höchstens drei kurze Schritte.
//   1. Daten aus diesem Browser übernehmen? (nur wenn die Gratis-App hier Daten hat)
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
  teileSteuerkennung, ZAHLUNGSZIELE,
} from './einrichtung-logik.js';
import { fehlendeMindestangaben } from '/shared/firma-minimum.js';
import { isValidIBAN } from '/shared/checks.js';

const TEXTE = Object.freeze({
  laden: 'Dein Konto konnte gerade nicht geladen werden. Lade die Seite bitte gleich noch einmal.',
  speichernFehler: 'Speichern hat nicht geklappt. Versuch es bitte gleich noch einmal.',
  speicherVoll: 'Dein Browser lässt gerade nichts speichern. Versuch es bitte noch einmal.',
  ibanFalsch: 'Diese IBAN stimmt nicht. Prüf sie bitte noch einmal.',
  pruefen: 'Bitte prüf die markierten Felder.',
  speichert: 'Speichert …',
  fertigMitBank: 'Deine Rechnungen haben jetzt alle Pflichtangaben und deine Bankverbindung.',
  fertigOhneBank: 'Deine Rechnungen haben jetzt alle Pflichtangaben.',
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
  schritte: [],
  index: 0,
  settings: null, // zuletzt gespeicherter bzw. geladener Stand (ganze Einstellungen)
  version: 0,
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
  $('fertig-text').textContent = mitBank ? TEXTE.fertigMitBank : TEXTE.fertigOhneBank;
  zeige('schritt-fertig');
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
      if (gespeicherteWahl(localStorage) !== 'nein') einstellungenInGast(localStorage, settings);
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

async function waehle(wahl) {
  const meldung = $('meldung-uebernahme');
  leereMeldung(meldung);
  if (!merkeWahl(localStorage, wahl)) { zeigeMeldung(meldung, TEXTE.speicherVoll); return; }
  // Auf dem Server nur zur Information (Einrichtungs-Karte); die Brücke richtet sich nach dem Browser
  api('PUT', '/api/konto/einrichtung', { uebernahme: wahl }).catch(() => {});
  // Bei "Neu starten" nicht mit den Gastdaten vorbelegen
  if (wahl === 'nein' && !hatCloudFirma()) zustand.settings = vollstaendig(zustand.cloudSettings);
  zustand.vorbelegt = false;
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
  $('neu-abbrechen').addEventListener('click', () => {
    $('neu-sicher').hidden = true;
    $('wahl').hidden = false;
    $('uebernahme-hinweis').hidden = false;
    $('neu-starten').focus();
  });
  $('neu-ja').addEventListener('click', () => waehle('nein'));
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
  $('klein-info-knopf').addEventListener('click', () => {
    const tipp = $('klein-info');
    tipp.hidden = !tipp.hidden;
    $('klein-info-knopf').setAttribute('aria-expanded', String(!tipp.hidden));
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

const hatCloudFirma = () => Boolean(String(zustand.cloudSettings?.company?.name ?? '').trim());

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
  // Wer die Einrichtung im Konto macht, braucht in der App kein Gast-Willkommen mehr (Schlüssel aus web/js/onboarding.js)
  try {
    if (!localStorage.getItem('saldwell:onboarding:v1')) {
      localStorage.setItem('saldwell:onboarding:v1', JSON.stringify({ gast: { gesehen: new Date().toISOString(), erledigt: null } }));
    }
  } catch { /* privater Modus */ }
  zustand.cloudSettings = firma?.settings ?? null;
  zustand.version = firma?.settingsVersion ?? 0;
  // Vorbelegen: Cloud, sonst die Firmendaten aus der Gratis-App in diesem Browser (außer nach "Neu starten")
  const gast = gespeicherteWahl(localStorage) === 'nein' ? null : gastEinstellungen(localStorage);
  zustand.settings = vollstaendig(hatCloudFirma() || !gast ? zustand.cloudSettings : gast);

  zustand.schritte = ablauf({ mitUebernahme: uebernahmeFragen(localStorage, ich.user.id) });
  if (zustand.schritte.includes('uebernahme')) richteUebernahmeEin();
  richteFirmaEin();
  richteBezahlungEin();
  for (const k of document.querySelectorAll('[data-zurueck]')) k.addEventListener('click', zurueck);

  const ziel = schrittAusHash(location.hash, zustand.schritte);
  geheZu(ziel ? zustand.schritte.indexOf(ziel) : 0);
  addEventListener('hashchange', () => {
    const neu = schrittAusHash(location.hash, zustand.schritte);
    if (neu && neu !== zustand.schritte[zustand.index]) geheZu(zustand.schritte.indexOf(neu));
  });
}

start();
