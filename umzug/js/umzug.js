/**
 * Umzugsseite: Oberfläche. Logik in umzug-logik.js. Strenge CSP: keine Inline-Skripte,
 * Ausgabe ins DOM nur über textContent.
 */
import {
  leseStand, hatDaten, zaehle, beschreibe, baueSicherung, sicherungsDateien,
  registrierenUrl, anmeldenUrl, leseMerker, merkeGesichert,
  spracheAus, istKontoModus, appOrigin, istKontoAnfrage, uebergabeSicherung, NACHRICHT,
} from './umzug-logik.js';

const $ = (id) => document.getElementById(id);

/** Speicher der Seite, oder null, wenn der Browser ihn sperrt. */
function speicher() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** Originale abgeschlossener Rechnungen aus der IndexedDB der alten App (web/js/originals.js). */
function leseOriginale() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve([]); return; }
    let req;
    try { req = indexedDB.open('rechnungen-originale', 1); } catch { resolve([]); return; }
    // Gab es die Datenbank noch nicht: so anlegen wie die App, damit nichts Halbes zurückbleibt
    req.onupgradeneeded = () => { req.result.createObjectStore('originale', { keyPath: 'id' }); };
    req.onerror = () => resolve([]);
    req.onsuccess = () => {
      const db = req.result;
      try {
        if (!db.objectStoreNames.contains('originale')) { db.close(); resolve([]); return; }
        const alle = db.transaction('originale', 'readonly').objectStore('originale').getAll();
        alle.onsuccess = () => { db.close(); resolve(Array.isArray(alle.result) ? alle.result : []); };
        alle.onerror = () => { db.close(); resolve([]); };
      } catch {
        db.close();
        resolve([]);
      }
    };
  });
}

function herunterladen(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const datum = (iso) => new Date(iso).toLocaleDateString('de-DE');

/**
 * Vom Konto geöffnet (?an=konto): Stand per postMessage an genau die Konto-App übergeben.
 * Nachrichten gehen nur an den Origin aus APP_URL, angenommen wird nur eine Anfrage von dort und nur
 * vom Fenster, das diese Seite geöffnet hat (window.opener). Ohne Opener bleibt es beim Hinweis.
 */
function starteUebergabe(appUrl, storage) {
  $('ohne-daten').hidden = true;
  $('mit-daten').hidden = true;
  $('an-konto').hidden = false;
  const status = $('an-konto-status');
  const knopf = $('uebergeben');
  let origin;
  try { origin = appOrigin(appUrl); } catch { status.textContent = 'Diese Seite ist falsch eingerichtet.'; return; }
  const opener = window.opener;
  if (!opener) {
    status.textContent = 'Öffne diese Seite bitte aus deinem Konto: Einstellungen, Daten mitbringen.';
    return;
  }
  const stand = leseStand(storage);
  if (!hatDaten(stand)) {
    $('an-konto-gefunden').textContent = 'In diesem Browser liegen keine Daten der alten Saldwell-App.';
    status.textContent = 'Du kannst dieses Fenster schließen.';
    try { opener.postMessage({ typ: NACHRICHT.leer }, origin); } catch { /* Konto schon zu */ }
    return;
  }
  $('an-konto-gefunden').textContent = `In diesem Browser liegen ${beschreibe(zaehle(stand))}.`;
  let konto = null;
  addEventListener('message', (e) => {
    if (istKontoAnfrage(e, { origin, opener })) {
      konto = e.source;
      knopf.disabled = false;
      status.textContent = 'Dein Konto ist bereit.';
      return;
    }
    if (e.origin === origin && e.source === opener && e.data?.typ === NACHRICHT.erhalten) {
      status.textContent = 'Übergeben. Du kannst dieses Fenster schließen und im Konto weitermachen.';
      knopf.disabled = true;
      setTimeout(() => { try { window.close(); } catch { /* bleibt offen */ } }, 1200);
    }
  });
  knopf.addEventListener('click', () => {
    if (!konto) return;
    knopf.disabled = true;
    status.textContent = 'Wird übergeben …';
    try {
      konto.postMessage({ typ: NACHRICHT.sicherung, sicherung: uebergabeSicherung(leseStand(storage) ?? stand) }, origin);
    } catch {
      knopf.disabled = false;
      status.textContent = 'Das hat nicht geklappt. Lade die Sicherung herunter und wähle sie im Konto aus.';
    }
  });
  try { opener.postMessage({ typ: NACHRICHT.bereit }, origin); } catch { /* Konto schon zu */ }
}

/** Gibt 'weiter' zurück, wenn die Seite zur Registrierung geht und verdeckt bleiben soll. */
function start() {
  const appUrl = document.querySelector('meta[name="saldwell-app-url"]')?.content ?? '';
  const sprache = spracheAus(location.search, navigator.language);
  let registrieren;
  let anmelden;
  try {
    registrieren = registrierenUrl(appUrl, sprache);
    anmelden = anmeldenUrl(appUrl, sprache);
  } catch {
    return; // Seite falsch gebaut: die Links im HTML bleiben, wie sie sind
  }

  const storage = speicher();
  if (istKontoModus(location.search)) { starteUebergabe(appUrl, storage); return; }
  const stand = leseStand(storage);
  if (storage && !hatDaten(stand)) {
    // Nichts zu sichern: direkt weiter zur Registrierung
    location.replace(registrieren);
    return 'weiter';
  }
  if (!stand) return; // Speicher gesperrt: neutrale Seite mit Links bleibt stehen

  for (const a of document.querySelectorAll('[data-ziel="registrieren"]')) a.href = registrieren;
  for (const a of document.querySelectorAll('[data-ziel="anmelden"]')) a.href = anmelden;

  $('ohne-daten').hidden = true;
  $('mit-daten').hidden = false;
  $('gefunden').textContent = `In diesem Browser liegen ${beschreibe(zaehle(stand))}.`;

  const status = $('sichern-status');
  const merker = leseMerker(storage);
  if (merker) status.textContent = `Zuletzt gesichert am ${datum(merker.gesichertAm)}. Du kannst jederzeit neu sichern.`;

  const knopf = $('sichern');
  knopf.addEventListener('click', async () => {
    knopf.disabled = true;
    knopf.setAttribute('aria-busy', 'true');
    status.textContent = 'Sicherung wird erstellt …';
    try {
      const aktuell = leseStand(storage) ?? stand;
      const originale = await leseOriginale();
      const jetzt = new Date();
      const dateien = sicherungsDateien(baueSicherung(aktuell, originale, jetzt), { jetzt });
      for (const d of dateien) herunterladen(d.name, d.text);
      merkeGesichert(storage, jetzt);
      status.textContent = dateien.length === 1
        ? `Gesichert: ${dateien[0].name}. Bewahre die Datei gut auf.`
        : `Gesichert: ${dateien[0].name} für dein Konto und ${dateien[1].name} mit allen PDF-Originalen zum Aufbewahren.`;
      $('schritt-konto').classList.add('u-schritt--jetzt');
    } catch {
      status.textContent = 'Die Sicherung hat nicht geklappt. Bitte versuch es noch einmal.';
    } finally {
      knopf.disabled = false;
      knopf.removeAttribute('aria-busy');
    }
  });
}

// Verdeckung aus sofort.js aufheben, sobald die Seite steht (auch wenn start() scheitert)
let weiter = false;
try {
  weiter = start() === 'weiter';
} finally {
  if (!weiter) document.documentElement.classList.remove('u-pruefen');
}
