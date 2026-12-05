// Einstellungen > Konto > Deine Firmen: jede Firma einzeln verwalten.
//   Bearbeiten: Firma aktiv machen (PUT /api/firmen/aktiv) und den Reiter Firma öffnen.
//   Löschen (nur Inhaber): GET /api/firmen/:id/loeschen zeigt, was passiert, POST /api/firmen/:id/loeschen
//   mit Passwort löscht. Mit GoBD-Archiv bleibt das Archiv gesperrt aufbewahrt (Bestätigung nötig),
//   mit Team erst die Mitglieder entfernen, die einzige eigene Firma bleibt (dafür „Konto löschen“).
// Neue Firma: /konto/firma-neu.html, danach die Einrichtung wie nach der Registrierung.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import { ich } from './navigation.js';
import { fehlerText } from './formular.js';
import { zurAnmeldung } from './anmelde-weg.js';
import { ikon, featured } from './ikonen.js';
import { firmaZeilen, loeschAnsicht } from './einstellungen-firmen-logik.js';
// Editor-Speicher gehört zur Person: vor dem Wechsel prüfen und leeren (wie die Firmenwahl im Kopf)
import { ungesichertVorWechsel, raeumeFirmaAuf, ungesichertText } from './firmenwechsel-logik.js';

const $ = (id) => document.getElementById(id);
const karte = $('firmen');
const liste = $('firmen-liste');
const dlg = $('dlg-firma');
const ZIEL_FIRMA = '/konto/einstellungen.html#firma';

let stand = { aktiv: null, firmen: [] };
let auswahl = null; // { firma, plan } im Lösch-Dialog

function el(tag, klasse, text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text != null) e.textContent = text;
  return e;
}

function zeigeFehler(id, text) {
  const f = $(id);
  f.textContent = text ?? '';
  f.hidden = !text;
}

/** Zu ziel gehen; auf dieser Seite nur den Reiter wechseln, nach einem Firmenwechsel neu laden. */
function gehe(ziel, gewechselt) {
  const u = new URL(ziel, location.href);
  if (u.pathname !== location.pathname) { location.assign(u.href); return; }
  location.hash = u.hash;
  if (gewechselt) location.reload();
  else scrollTo({ top: 0 });
}

/** Firma aktiv machen (falls nötig) und zu ziel gehen. */
async function wechsleUndGehe(firmaId, ziel, knopf) {
  if (firmaId === stand.aktiv) { gehe(ziel, false); return; }
  let offen = 0;
  try { const nutzer = (await ich())?.user?.id; offen = nutzer ? ungesichertVorWechsel(localStorage, nutzer) : 0; } catch { offen = 0; }
  if (offen > 0) { zeigeFehler('firmen-fehler', ungesichertText(offen)); return; }
  if (knopf) { knopf.disabled = true; knopf.setAttribute('aria-busy', 'true'); }
  try {
    await api('PUT', '/api/firmen/aktiv', { companyId: firmaId });
    try { raeumeFirmaAuf(localStorage); } catch { /* Speicher gesperrt */ }
    gehe(ziel, true);
  } catch (err) {
    if (err.status === 401) { zurAnmeldung(); return; }
    zeigeFehler('firmen-fehler', fehlerText(err));
    if (knopf) { knopf.disabled = false; knopf.removeAttribute('aria-busy'); }
  }
}

function zeichne() {
  const zeilen = firmaZeilen(stand);
  liste.replaceChildren();
  for (const z of zeilen) {
    const li = el('li', 'ef-zeile');
    li.append(featured('building', { groesse: 'md', ton: 'neutral' }));
    const text = el('div', 'ef-text');
    text.append(el('span', 'ef-name', z.name));
    const unter = el('span', 'ef-unter');
    unter.append(el('span', null, z.rolle));
    if (z.aktiv) unter.append(el('span', 'ef-chip', 'Aktiv'));
    text.append(unter);
    li.append(text);

    const aktionen = el('div', 'ef-aktionen');
    const bearbeiten = el('button', 'k-knopf k-knopf--zweit k-knopf--klein', z.kannBearbeiten ? 'Bearbeiten' : 'Öffnen');
    bearbeiten.type = 'button';
    bearbeiten.setAttribute('aria-label', `${z.kannBearbeiten ? 'Bearbeiten' : 'Öffnen'}: ${z.name}`);
    bearbeiten.addEventListener('click', () => wechsleUndGehe(z.id, z.kannBearbeiten ? ZIEL_FIRMA : '/konto/', bearbeiten));
    aktionen.append(bearbeiten);
    if (z.kannLoeschen) {
      const loeschen = el('button', 'ef-loeschen');
      loeschen.type = 'button';
      loeschen.setAttribute('aria-label', `Löschen: ${z.name}`);
      loeschen.title = 'Firma löschen';
      loeschen.append(ikon('trash'));
      loeschen.addEventListener('click', () => oeffneLoeschen(z, loeschen));
      aktionen.append(loeschen);
    }
    if (z.kannVerlassen) {
      const verlassen = el('button', 'ef-loeschen');
      verlassen.type = 'button';
      verlassen.setAttribute('aria-label', `Verlassen: ${z.name}`);
      verlassen.title = 'Firma verlassen';
      verlassen.append(ikon('log-out'));
      verlassen.addEventListener('click', () => oeffneVerlassen(z));
      aktionen.append(verlassen);
    }
    li.append(aktionen);
    liste.append(li);
  }
  karte.hidden = zeilen.length === 0;
}

// ---------- Löschen ----------

async function oeffneLoeschen(firma, knopf) {
  zeigeFehler('firmen-fehler', '');
  knopf.disabled = true;
  let plan;
  try {
    plan = await api('GET', `/api/firmen/${encodeURIComponent(firma.id)}/loeschen`);
  } catch (err) {
    if (err.status === 401) { zurAnmeldung(); return; }
    zeigeFehler('firmen-fehler', fehlerText(err));
    return;
  } finally {
    knopf.disabled = false;
  }
  auswahl = { firma, plan };
  const a = loeschAnsicht(plan, firma.name);
  $('dlg-firma-titel').textContent = a.titel;
  $('dlg-firma-text').textContent = a.text;
  $('dlg-firma-archiv').hidden = !a.archiv;
  $('dlg-firma-archiv-text').textContent = a.archivText ?? '';
  $('firma-archiv-exportiert').checked = false;
  $('dlg-firma-passwort-feld').hidden = !a.loeschbar;
  $('firma-loeschen-passwort').value = '';
  $('dlg-firma-knopf').hidden = !a.loeschbar;
  zeigeFehler('dlg-firma-fehler', '');
  if (!dlg.open) dlg.showModal();
  if (a.loeschbar) $('firma-loeschen-passwort').focus();
}

for (const k of dlg.querySelectorAll('[data-schliessen]')) k.addEventListener('click', () => dlg.close());
let aussen = false;
dlg.addEventListener('pointerdown', (e) => { aussen = e.target === dlg; });
dlg.addEventListener('click', (e) => { if (aussen && e.target === dlg) dlg.close(); aussen = false; });

// Archiv gehört zur Firma: erst zu ihr wechseln, dann das Archiv öffnen
$('dlg-firma-archiv-link').addEventListener('click', (e) => {
  if (auswahl) wechsleUndGehe(auswahl.firma.id, '/konto/archiv.html', e.currentTarget);
});

$('firma-loeschen-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!auswahl) return;
  const knopf = $('dlg-firma-knopf');
  if (knopf.disabled) return;
  const passwort = $('firma-loeschen-passwort').value;
  const archiv = auswahl.plan.modus === 'aufbewahren';
  if (archiv && !$('firma-archiv-exportiert').checked) {
    zeigeFehler('dlg-firma-fehler', 'Bitte bestätige, dass du das Archiv heruntergeladen hast.');
    $('firma-archiv-exportiert').focus();
    return;
  }
  if (!passwort) {
    zeigeFehler('dlg-firma-fehler', 'Bitte gib dein Passwort ein.');
    $('firma-loeschen-passwort').focus();
    return;
  }
  zeigeFehler('dlg-firma-fehler', '');
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  try {
    await api('POST', `/api/firmen/${encodeURIComponent(auswahl.firma.id)}/loeschen`, { passwort, ...(archiv ? { archivExportiert: true } : {}) });
    dlg.close();
    // Liste, Firmenwahl und Navigation neu: die Seite lädt neu (war es die aktive Firma, gilt jetzt eine andere)
    location.hash = 'firmen';
    location.reload();
    return;
  } catch (err) {
    if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
    zeigeFehler('dlg-firma-fehler', fehlerText(err));
    if (err.code === 'wrong_password') $('firma-loeschen-passwort').select();
  }
  knopf.disabled = false;
  knopf.removeAttribute('aria-busy');
});

// ---------- Verlassen (Mitarbeiter, Steuerberater) ----------

const dlgVerlassen = $('dlg-verlassen');
let zuVerlassen = null;

function oeffneVerlassen(firma) {
  zeigeFehler('firmen-fehler', '');
  zuVerlassen = firma;
  $('dlg-verlassen-titel').textContent = `„${firma.name}“ verlassen?`;
  zeigeFehler('dlg-verlassen-fehler', '');
  if (!dlgVerlassen.open) dlgVerlassen.showModal();
  $('dlg-verlassen-knopf').focus();
}

for (const k of dlgVerlassen.querySelectorAll('[data-schliessen]')) k.addEventListener('click', () => dlgVerlassen.close());
let aussenV = false;
dlgVerlassen.addEventListener('pointerdown', (e) => { aussenV = e.target === dlgVerlassen; });
dlgVerlassen.addEventListener('click', (e) => { if (aussenV && e.target === dlgVerlassen) dlgVerlassen.close(); aussenV = false; });

$('firma-verlassen-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const knopf = $('dlg-verlassen-knopf');
  if (!zuVerlassen || knopf.disabled) return;
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  try {
    await api('POST', `/api/konto/firmen/${encodeURIComponent(zuVerlassen.id)}/verlassen`, {});
    dlgVerlassen.close();
    // Firmenwahl und Navigation neu (war es die aktive Firma, gilt jetzt eine andere)
    location.hash = 'firmen';
    location.reload();
    return;
  } catch (err) {
    if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
    zeigeFehler('dlg-verlassen-fehler', fehlerText(err));
  }
  knopf.disabled = false;
  knopf.removeAttribute('aria-busy');
});

// ---------- Start ----------

async function start() {
  let daten;
  try { daten = await ich(); } catch { return; } // einstellungen.js zeigt den Fehler
  if (!daten?.user) return;
  stand = { aktiv: daten.company?.id ?? null, firmen: daten.firmen ?? [] };
  zeichne();
  if (location.hash === '#firmen') requestAnimationFrame(() => karte.scrollIntoView({ block: 'start' }));
}

start();
addEventListener('hashchange', () => {
  if (location.hash === '#firmen' && !karte.hidden) requestAnimationFrame(() => karte.scrollIntoView({ block: 'start' }));
});
