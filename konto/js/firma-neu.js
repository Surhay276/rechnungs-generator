// Neue Firma als Vollbild-Seite (konto/firma-neu.html), erreichbar über die Firmenwahl im Kopf
// (/konto/firma-neu.html?zurueck=<Pfad>). POST /api/firmen macht die neue Firma serverseitig aktiv;
// danach führt die Einrichtung (konto/willkommen.html?firma=neu) durch die Angaben der neuen Firma.
// Zurück und Schließen führen ohne Anlegen auf die Seite, von der man kam.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import { sicheresZiel } from './formular.js';
import { zurAnmeldung } from './anmelde-weg.js';
import { PFADE, firmaKoerper, firmaFehlerText, fehlerArt, upgradeUrl } from './team-logik.js';

const SEITE = '/konto/firma-neu.html';
export const EINRICHTUNG = '/konto/willkommen.html?firma=neu';

/** Rücksprungziel aus ?zurueck= (nur eigene Pfade, nie diese Seite selbst), sonst die Übersicht. */
export function rueckZiel(suche) {
  const ziel = sicheresZiel(new URLSearchParams(suche).get('zurueck'), '/konto/');
  return ziel.split(/[?#]/)[0] === SEITE ? '/konto/' : ziel;
}

const $ = (id) => document.getElementById(id);
const ziel = rueckZiel(location.search);
const anmelden = () => zurAnmeldung();

const form = $('form');
const eingabe = $('name');
const fehler = $('name-fehler');
const plan = $('plan');
const planLink = $('plan-link');
const knopf = $('anlegen');

for (const id of ['zurueck', 'schliessen']) $(id).href = ziel;

// Escape schließt wie der Knopf oben rechts
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.defaultPrevented) location.assign(ziel);
});

function zeigeFehler(text) {
  eingabe.setAttribute('aria-invalid', 'true');
  fehler.textContent = text;
  fehler.hidden = false;
}

function leereFehler() {
  eingabe.removeAttribute('aria-invalid');
  fehler.textContent = '';
  fehler.hidden = true;
}

eingabe.addEventListener('input', () => { leereFehler(); plan.hidden = true; });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (knopf.disabled) return;
  const name = eingabe.value.trim();
  leereFehler();
  plan.hidden = true;
  if (!name) {
    zeigeFehler('Bitte gib einen Namen ein.');
    eingabe.focus();
    return;
  }
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  try {
    await api('POST', PFADE.firmen, firmaKoerper(name));
    // Neue Firma ist jetzt aktiv: weiter zur Einrichtung wie nach der Registrierung
    // (Steuer, Anschrift, Steuernummer, E-Mail der Firma, Bankverbindung), ohne dieses Formular im Verlauf
    location.replace(EINRICHTUNG);
    return;
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { anmelden(); return; }
    if (art === 'plan') {
      planLink.href = upgradeUrl(err.daten);
      plan.hidden = false;
    } else {
      zeigeFehler(firmaFehlerText(err));
      eingabe.focus();
    }
  }
  knopf.disabled = false;
  knopf.removeAttribute('aria-busy');
});

// Nur angemeldet: sonst zur Anmeldung mit Rücksprung hierher
api('GET', PFADE.ich).then((ich) => { if (!ich?.user) anmelden(); }, (err) => { if (fehlerArt(err) === 'abgemeldet') anmelden(); });

eingabe.focus();
