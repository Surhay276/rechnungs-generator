// Konto-Seite „Einstellungen“ (konto/einstellungen.html): Daten herunterladen (Art. 15, Art. 20 DSGVO)
// und Konto löschen (Art. 17 DSGVO, mit Rücksicht auf die Aufbewahrung nach § 147 AO).
// Reiter „Konto“: Name, E-Mail, Passwort und Sprache (Logik in kontodaten-logik.js).
// Ausgabe ins DOM nur über textContent (strenge CSP). Logik und Texte: einstellungen-logik.js.
import { api } from './api.js';
import { ich } from './navigation.js';
import {
  KONTO_PFADE, spracheVon, nameAusEingabe, pruefeName, nameGeaendert, ausstehendText,
} from './kontodaten-logik.js';
import { zurAnmeldung as geheZurAnmeldung, raeumeLokalAuf } from './anmelde-weg.js';
import {
  PFADE, pruefeLoeschEingaben, pruefeLoeschCode, loeschUnterText, fehlerText, erfolgText, avvText,
} from './einstellungen-logik.js';
import { einblenden, einblendenFolge, bestaetige } from './bewegung.js';
import { registriere, aktualisiere as aktualisiereLeiste } from './einstellungen-sammeln.js';
import { zeigeFehler as zeigeFehlerBox, versteckeFehler } from './zustaende.js';
import { richteUmzugEin } from './umzug.js';
import './ikonen.js'; // setzt die Symbol-Platzhalter der Seite ein

const $ = (id) => document.getElementById(id);
const zustand = { plan: null, user: null }; // user: null, bis /api/konto/ich geantwortet hat

// Rücksprung nach der Anmeldung auf genau diese Adresse (mit Query und Anker)
const zurAnmeldung = () => geheZurAnmeldung();

/** Konto gelöscht: Navigation weg (führt nur noch zur Anmeldung) und lokale Merker räumen wie beim Abmelden. */
function kontoWeg() {
  const nav = document.getElementById('k-nav');
  if (nav) nav.hidden = true;
  document.body.classList.remove('k-seite--nav');
  raeumeLokalAuf();
}

function zeigeFehler(id, text) {
  const f = $(id);
  f.textContent = text ?? '';
  f.hidden = !text;
}

function beschaeftigt(knopf, an) {
  knopf.disabled = an;
  if (an) knopf.setAttribute('aria-busy', 'true');
  else knopf.removeAttribute('aria-busy');
}

// ---------- Plan anzeigen ----------
// Nur ein Satz: alle Firmen gehen mit dem Konto (Archiv bleibt gesperrt, falls vorhanden).
function zeigePlan(plan) {
  zustand.plan = plan;
  $('loeschen-unter').textContent = loeschUnterText(plan);
  $('plan-blockiert').hidden = !plan?.blockiert;
  $('loeschen-knopf').disabled = Boolean(plan?.blockiert);
}

// ---------- Export ----------
$('export-knopf').addEventListener('click', () => {
  // Der Download läuft über den Browser (GET mit Sitzungs-Cookie); hier nur die Rückmeldung
  bestaetige($('export-status'), 'Download gestartet', { dauer: 3200 });
});

// ---------- Löschen ----------
// Schritt 1: Passwort (und ggf. Archiv bestätigen) → Code per E-Mail. Schritt 2: Code → endgültig löschen.
const dlg = $('dlg-loeschen');
let loeschSchritt = 'passwort';

function zeigeLoeschSchritt(schritt, email = '') {
  loeschSchritt = schritt;
  const code = schritt === 'code';
  $('schritt-passwort').hidden = code;
  $('schritt-code').hidden = !code;
  $('dlg-text').textContent = code
    ? `Wir haben dir einen Code an ${email} geschickt.`
    : 'Alle deine Firmen werden mitgelöscht. Bestätige mit deinem Passwort, danach schicken wir dir einen Code per E-Mail.';
  $('dlg-knopf').textContent = code ? 'Endgültig löschen' : 'Code senden';
  zeigeFehler('dlg-fehler', '');
  (code ? $('loeschen-code') : $('loeschen-passwort')).focus();
}

$('loeschen-knopf').addEventListener('click', () => {
  $('dlg-archiv').hidden = !zustand.plan?.archiv;
  $('archiv-exportiert').checked = false;
  $('loeschen-passwort').value = '';
  $('loeschen-code').value = '';
  if (!dlg.open) dlg.showModal();
  zeigeLoeschSchritt('passwort');
});

for (const knopf of dlg.querySelectorAll('[data-schliessen]')) {
  knopf.addEventListener('click', () => dlg.close());
}
let aussen = false;
dlg.addEventListener('pointerdown', (e) => { aussen = e.target === dlg; });
dlg.addEventListener('click', (e) => { if (aussen && e.target === dlg) dlg.close(); aussen = false; });
dlg.addEventListener('close', () => { $('loeschen-passwort').value = ''; $('loeschen-code').value = ''; });

/** Schritt 1: Code anfordern. Gibt true zurück, wenn die Mail unterwegs ist. */
async function fordereCodeAn() {
  const archiv = Boolean(zustand.plan?.archiv);
  const passwort = $('loeschen-passwort').value;
  const problem = pruefeLoeschEingaben({ passwort, archiv, archivExportiert: $('archiv-exportiert').checked });
  if (problem) { zeigeFehler('dlg-fehler', problem); return false; }
  const body = { passwort };
  if (archiv) body.archivExportiert = true;
  const antwort = await api('POST', PFADE.loeschCode, body);
  zeigeLoeschSchritt('code', antwort?.email ?? zustand.user?.email ?? '');
  return true;
}

async function loescheMitCode() {
  const { code, fehler } = pruefeLoeschCode($('loeschen-code').value);
  if (fehler) { zeigeFehler('dlg-fehler', fehler); $('loeschen-code').focus(); return; }
  const body = { code };
  if (zustand.plan?.archiv) body.archivExportiert = true;
  const ergebnis = await api('POST', PFADE.loeschen, body);
  dlg.close();
  kontoWeg();
  $('bereiche').hidden = true;
  $('email').textContent = '';
  $('erfolg-text').textContent = erfolgText(ergebnis);
  $('ansicht-erfolg').hidden = false;
  einblenden($('ansicht-erfolg'));
}

$('loeschen-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const knopf = $('dlg-knopf');
  if (knopf.disabled) return;
  zeigeFehler('dlg-fehler', '');
  beschaeftigt(knopf, true);
  try {
    if (loeschSchritt === 'passwort') await fordereCodeAn();
    else await loescheMitCode();
  } catch (err) {
    if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
    zeigeFehler('dlg-fehler', fehlerText(err));
    if (err.code === 'wrong_password') $('loeschen-passwort').select();
    if (err.code === 'invalid_code') $('loeschen-code').select();
  } finally {
    beschaeftigt(knopf, false);
  }
});

// „Neuen Code senden“: zurück zu Schritt 1, das Passwort steht noch im Feld
$('code-erneut').addEventListener('click', () => {
  $('loeschen-code').value = '';
  zeigeLoeschSchritt('passwort');
});

// ---------- Persönliche Daten (Reiter Konto) ----------
// Name und Sprache gehören zum zentralen Speichern der Seite (einstellungen-sammeln.js), E-Mail und
// Passwort bleiben eigene Abläufe. Jede schreibende Anfrage leert den Zwischenspeicher von ich() schon
// in api.js; die Antwort von PUT /api/konto/profil hat dieselbe Form wie /api/konto/ich.
/** Konto anzeigen; Name und Sprache nur mit eingaben: true (beim Laden, nach Speichern, Verwerfen). */
function zeigeKonto(user, { eingaben = false } = {}) {
  zustand.user = user ?? {};
  const u = zustand.user;
  $('email').textContent = u.email ?? '';
  $('konto-email').textContent = u.email ?? '';
  if (eingaben) {
    $('konto-name').value = u.name ?? '';
    setzeSprachwahl(spracheVon(u.locale));
    zeigeFehler('konto-name-fehler', '');
    $('konto-name').removeAttribute('aria-invalid');
  }
  const ausstehend = u.emailAusstehend ?? null;
  $('email-ausstehend-text').textContent = ausstehendText(ausstehend);
  $('email-ausstehend').hidden = !ausstehend;
  aktualisiereLeiste();
}

const nameAnders = () => zustand.user !== null && nameGeaendert($('konto-name').value, zustand.user?.name);
const gewaehlteSprache = () => sprachKnoepfe().find((k) => k.checked)?.value ?? spracheVon(zustand.user?.locale);
const spracheAnders = () => zustand.user !== null && spracheVon(gewaehlteSprache()) !== spracheVon(zustand.user?.locale);

$('konto-name').addEventListener('input', () => {
  zeigeFehler('konto-name-fehler', '');
  $('konto-name').removeAttribute('aria-invalid');
  aktualisiereLeiste();
});
$('konto-sprache').addEventListener('change', aktualisiereLeiste);

registriere({
  geaendert: () => (nameAnders() || spracheAnders() ? ['konto'] : []),
  pruefe() {
    const feld = $('konto-name');
    const problem = nameAnders() ? pruefeName(feld.value) : null;
    zeigeFehler('konto-name-fehler', problem ?? '');
    if (!problem) { feld.removeAttribute('aria-invalid'); return null; }
    feld.setAttribute('aria-invalid', 'true');
    return { bereich: 'konto', feld };
  },
  async speichere() {
    const koerper = {};
    if (nameAnders()) koerper.name = nameAusEingabe($('konto-name').value);
    const locale = spracheVon(gewaehlteSprache());
    if (spracheAnders()) koerper.locale = locale;
    const daten = await api('PUT', KONTO_PFADE.profil, koerper);
    zeigeKonto(daten?.user ?? { ...zustand.user, ...koerper }, { eingaben: true });
    if (koerper.locale) await wendeSpracheAn(locale);
  },
  verwerfe() { zeigeKonto(zustand.user, { eingaben: true }); },
  fehlerText,
});

$('email-abbrechen').addEventListener('click', async () => {
  const knopf = $('email-abbrechen');
  beschaeftigt(knopf, true);
  zeigeFehler('email-fehler', '');
  try {
    await api('DELETE', KONTO_PFADE.email);
    zeigeKonto({ ...zustand.user, emailAusstehend: null });
    $('email-aendern').focus();
  } catch (err) {
    if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
    zeigeFehler('email-fehler', fehlerText(err));
  } finally {
    beschaeftigt(knopf, false);
  }
});

/** Sprache der Oberfläche umstellen; sprache.js kann fehlen, dann gilt sie ab dem nächsten Laden. */
function wendeSpracheAn(locale) {
  return import('./sprache.js')
    .then((m) => (typeof m.setzeSprache === 'function' ? m.setzeSprache(locale) : undefined))
    .catch(() => { /* ohne sprache.js gilt die Sprache ab dem nächsten Laden */ });
}

// Sprachwahl als Auswahlknöpfe mit Flaggen (role="radiogroup", je Sprache ein input name="sprache")
function sprachKnoepfe() { return [...$('konto-sprache').querySelectorAll('input[name="sprache"]')]; }
function setzeSprachwahl(code) {
  for (const k of sprachKnoepfe()) k.checked = k.value === code;
}

// ---------- Start ----------
async function start() {
  let daten;
  try {
    daten = await ich();
  } catch (err) {
    if (err.status === 401) { zurAnmeldung(); return; }
    $('laden').hidden = true;
    zeigeFehlerBox($('fehler'), { text: fehlerText(err), nochmal: () => location.reload() });
    $('inhalt').removeAttribute('aria-busy');
    return;
  }
  zeigeKonto(daten?.user, { eingaben: true });
  $('laden').hidden = true;
  $('bereiche').hidden = false;
  $('inhalt').removeAttribute('aria-busy');
  einblendenFolge($('bereiche'));
  richteUmzugEin();

  ladeAvv();
  await ladePlan();
}

start();

// ---------- Auftragsverarbeitung (AVV) ----------
// Nur Inhaber; Altkonten ohne avv_akzeptiert schließen ihn hier per Knopf ab.
function zeigeAvv(d) {
  $('avv-zeile').hidden = !d?.inhaber;
  $('avv-stand').textContent = avvText(d?.avv);
  $('avv-knopf').hidden = Boolean(d?.avv);
}

async function ladeAvv() {
  try {
    zeigeAvv(await api('GET', PFADE.avv));
  } catch {
    $('avv-zeile').hidden = true; // Nebensache: Seite bleibt nutzbar
  }
}

$('avv-knopf').addEventListener('click', async () => {
  const knopf = $('avv-knopf');
  $('avv-status').textContent = '';
  beschaeftigt(knopf, true);
  try {
    zeigeAvv(await api('POST', PFADE.avv));
    bestaetige($('avv-status'), 'Gespeichert', { dauer: 3200 });
  } catch (err) {
    if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
    $('avv-status').textContent = fehlerText(err);
  } finally {
    beschaeftigt(knopf, false);
  }
});

// Plan fürs Löschen laden; bei Fehler „Nochmal versuchen“ statt Neuladen der Seite
async function ladePlan() {
  try {
    zeigePlan(await api('GET', PFADE.plan));
    versteckeFehler($('fehler'));
  } catch (err) {
    zeigeFehlerBox($('fehler'), { text: fehlerText(err), nochmal: ladePlan });
  }
}
