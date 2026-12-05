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
import { PFADE, planPunkte, pruefeLoeschEingaben, fehlerText, erfolgText } from './einstellungen-logik.js';
import { einblenden, einblendenFolge, bestaetige, skelett, skelettFertig } from './bewegung.js';
import { zeigeFehler as zeigeFehlerBox, versteckeFehler } from './zustaende.js';
import { richteUmzugEin } from './umzug.js';
import './ikonen.js'; // setzt die Symbol-Platzhalter der Seite ein

const $ = (id) => document.getElementById(id);
const zustand = { plan: null, user: null };
const planListe = $('plan'); // skelett() ersetzt den Inhalt der Hülle, die Liste kommt danach zurück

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
function zeigePlan(plan) {
  zustand.plan = plan;
  const { punkte, blockiert } = planPunkte(plan);
  const liste = planListe;
  liste.replaceChildren();
  $('plan-huelle').replaceChildren(liste);
  // Ohne Firmen nichts weiter zu sagen: „Lässt sich nicht rückgängig machen“ reicht
  for (const p of punkte) {
    const li = document.createElement('li');
    li.className = `e-punkt e-punkt--${p.art}`;
    const name = document.createElement('strong');
    name.className = 'e-punkt-firma';
    name.textContent = p.firma;
    const text = document.createElement('span');
    text.className = 'e-punkt-text';
    text.textContent = p.text;
    li.append(name, text);
    liste.append(li);
  }
  skelettFertig($('plan-huelle'));
  einblendenFolge(liste);
  $('plan-blockiert').hidden = !blockiert;
  $('loeschen-knopf').disabled = blockiert;
}

// ---------- Export ----------
$('export-knopf').addEventListener('click', () => {
  // Der Download läuft über den Browser (GET mit Sitzungs-Cookie); hier nur die Rückmeldung
  bestaetige($('export-status'), 'Download gestartet', { dauer: 3200 });
});

// ---------- Löschen ----------
const dlg = $('dlg-loeschen');

$('loeschen-knopf').addEventListener('click', () => {
  const archiv = Boolean(zustand.plan?.archiv);
  $('dlg-archiv').hidden = !archiv;
  $('archiv-exportiert').checked = false;
  $('endgueltig').checked = false;
  $('loeschen-passwort').value = '';
  zeigeFehler('dlg-fehler', '');
  if (!dlg.open) dlg.showModal();
  $('loeschen-passwort').focus();
});

for (const knopf of dlg.querySelectorAll('[data-schliessen]')) {
  knopf.addEventListener('click', () => dlg.close());
}
let aussen = false;
dlg.addEventListener('pointerdown', (e) => { aussen = e.target === dlg; });
dlg.addEventListener('click', (e) => { if (aussen && e.target === dlg) dlg.close(); aussen = false; });

$('loeschen-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const archiv = Boolean(zustand.plan?.archiv);
  const eingaben = {
    passwort: $('loeschen-passwort').value,
    endgueltig: $('endgueltig').checked,
    archivExportiert: $('archiv-exportiert').checked,
    archiv,
  };
  const problem = pruefeLoeschEingaben(eingaben);
  if (problem) { zeigeFehler('dlg-fehler', problem); return; }
  zeigeFehler('dlg-fehler', '');
  const knopf = $('dlg-knopf');
  beschaeftigt(knopf, true);
  try {
    const body = { passwort: eingaben.passwort };
    if (archiv) body.archivExportiert = true;
    const ergebnis = await api('POST', PFADE.loeschen, body);
    dlg.close();
    kontoWeg();
    $('bereiche').hidden = true;
    $('email').textContent = '';
    $('erfolg-text').textContent = erfolgText(ergebnis);
    $('ansicht-erfolg').hidden = false;
    einblenden($('ansicht-erfolg'));
  } catch (err) {
    if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
    zeigeFehler('dlg-fehler', fehlerText(err));
    if (err.code === 'wrong_password') $('loeschen-passwort').select();
  } finally {
    beschaeftigt(knopf, false);
  }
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
  skelett($('plan-huelle'), 2);
  try {
    zeigePlan(await api('GET', PFADE.plan));
    versteckeFehler($('fehler'));
  } catch (err) {
    skelettFertig($('plan-huelle'));
    planListe.replaceChildren();
    $('plan-huelle').replaceChildren(planListe);
    zeigeFehlerBox($('fehler'), { text: fehlerText(err), nochmal: ladePlan });
  }
}
