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
  PFADE, pruefeLoeschEingaben, pruefeLoeschCode, loeschUnterText, fehlerText, erfolgText,
} from './einstellungen-logik.js';
import { einblenden, einblendenFolge, bestaetige } from './bewegung.js';
import { zeigeFehler as zeigeFehlerBox, versteckeFehler } from './zustaende.js';
import { richteUmzugEin } from './umzug.js';
import './ikonen.js'; // setzt die Symbol-Platzhalter der Seite ein

const $ = (id) => document.getElementById(id);
const zustand = { plan: null, user: null };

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
// Jede schreibende Anfrage leert den Zwischenspeicher von ich() schon in api.js; die Antwort von
// PUT /api/konto/profil hat dieselbe Form wie /api/konto/ich und wird direkt übernommen.
function zeigeKonto(user) {
  zustand.user = user ?? {};
  const u = zustand.user;
  $('email').textContent = u.email ?? '';
  $('konto-email').textContent = u.email ?? '';
  if (document.activeElement !== $('konto-name')) $('konto-name').value = u.name ?? '';
  pruefeNameKnopf();
  setzeSprachwahl(spracheVon(u.locale));
  const ausstehend = u.emailAusstehend ?? null;
  $('email-ausstehend-text').textContent = ausstehendText(ausstehend);
  $('email-ausstehend').hidden = !ausstehend;
}

function pruefeNameKnopf() {
  $('konto-name-speichern').disabled = !nameGeaendert($('konto-name').value, zustand.user?.name);
}

$('konto-name').addEventListener('input', () => {
  zeigeFehler('konto-name-fehler', '');
  $('konto-name').removeAttribute('aria-invalid');
  pruefeNameKnopf();
});

$('form-name').addEventListener('submit', async (e) => {
  e.preventDefault();
  const feld = $('konto-name');
  const problem = pruefeName(feld.value);
  if (problem) {
    zeigeFehler('konto-name-fehler', problem);
    feld.setAttribute('aria-invalid', 'true');
    feld.focus();
    return;
  }
  if (!nameGeaendert(feld.value, zustand.user?.name)) return;
  const knopf = $('konto-name-speichern');
  beschaeftigt(knopf, true);
  try {
    const daten = await api('PUT', KONTO_PFADE.profil, { name: nameAusEingabe(feld.value) });
    feld.value = daten?.user?.name ?? nameAusEingabe(feld.value) ?? '';
    zeigeKonto(daten?.user ?? { ...zustand.user, name: nameAusEingabe(feld.value) });
    bestaetige($('name-status'), 'Gespeichert');
  } catch (err) {
    if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
    zeigeFehler('konto-name-fehler', fehlerText(err));
  } finally {
    beschaeftigt(knopf, false);
    pruefeNameKnopf();
    // Der Knopf ist danach gesperrt und verlöre den Fokus: zurück ins Feld
    if (knopf.disabled) feld.focus();
  }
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

/** Sprache der Oberfläche umstellen; sprache.js kann fehlen, dann bleibt es beim Speichern. */
function wendeSpracheAn(locale) {
  return import('./sprache.js')
    .then((m) => (typeof m.setzeSprache === 'function' ? m.setzeSprache(locale) : undefined))
    .catch(() => { /* ohne sprache.js gilt die Sprache ab dem nächsten Laden */ });
}

// Sprachwahl als Auswahlknöpfe mit Flaggen (role="radiogroup", je Sprache ein input name="sprache")
const sprachKnoepfe = () => [...$('konto-sprache').querySelectorAll('input[name="sprache"]')];
function setzeSprachwahl(code) {
  for (const k of sprachKnoepfe()) k.checked = k.value === code;
}
function sperreSprachwahl(an) {
  for (const k of sprachKnoepfe()) k.disabled = an;
  if (an) $('konto-sprache').setAttribute('aria-busy', 'true');
  else $('konto-sprache').removeAttribute('aria-busy');
}

$('konto-sprache').addEventListener('change', async (e) => {
  const gewaehlt = e.target;
  const vorher = spracheVon(zustand.user?.locale);
  const locale = spracheVon(gewaehlt.value);
  if (locale === vorher) return;
  zeigeFehler('sprache-fehler', '');
  sperreSprachwahl(true);
  try {
    const daten = await api('PUT', KONTO_PFADE.profil, { locale });
    zeigeKonto(daten?.user ?? { ...zustand.user, locale });
    bestaetige($('sprache-status'), 'Gespeichert');
    await wendeSpracheAn(locale);
  } catch (err) {
    setzeSprachwahl(vorher);
    if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
    zeigeFehler('sprache-fehler', fehlerText(err));
  } finally {
    sperreSprachwahl(false);
    // gesperrte Knöpfe verlieren den Fokus, Tastatur bleibt auf der gewählten Sprache
    sprachKnoepfe().find((k) => k.checked)?.focus();
  }
});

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
  zeigeKonto(daten?.user);
  $('laden').hidden = true;
  $('bereiche').hidden = false;
  $('inhalt').removeAttribute('aria-busy');
  einblendenFolge($('bereiche'));
  richteUmzugEin();

  await ladePlan();
}

start();

// Plan fürs Löschen laden; bei Fehler „Nochmal versuchen“ statt Neuladen der Seite
async function ladePlan() {
  try {
    zeigePlan(await api('GET', PFADE.plan));
    versteckeFehler($('fehler'));
  } catch (err) {
    zeigeFehlerBox($('fehler'), { text: fehlerText(err), nochmal: ladePlan });
  }
}
