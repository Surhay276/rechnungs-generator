/**
 * Umzugsseite: Oberfläche. Logik in umzug-logik.js. Strenge CSP: keine Inline-Skripte,
 * Ausgabe ins DOM nur über textContent.
 */
import {
  leseStand, hatDaten, zaehle, beschreibe, baueSicherung, sicherungsDateien,
  registrierenUrl, anmeldenUrl, leseMerker, merkeGesichert, waehleSprache, mitHerkunft, SPRACH_KEY,
  istKontoModus, appOrigin, istKontoAnfrage, uebergabeSicherung, NACHRICHT,
} from './umzug-logik.js';
import { TEXTE, fuelle } from './umzug-texte.js';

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

const LOCALE = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' };

/** Sprache bestimmen und alle Texte mit data-t / data-href setzen (nur textContent). */
function uebersetze(storage) {
  let gemerkt = null;
  try { gemerkt = storage?.getItem(SPRACH_KEY) ?? null; } catch { gemerkt = null; }
  const sprache = waehleSprache({ suche: location.search, gemerkt, host: location.hostname, browser: navigator.language });
  const t = TEXTE[sprache];
  document.documentElement.lang = sprache;
  document.title = t.titel;
  document.querySelector('meta[name="description"]')?.setAttribute('content', t.beschreibung);
  if (sprache !== 'de') {
    for (const el of document.querySelectorAll('[data-t]')) if (t[el.dataset.t]) el.textContent = t[el.dataset.t];
    for (const el of document.querySelectorAll('[data-href]')) if (t[el.dataset.href]) el.href = t[el.dataset.href];
  }
  return { sprache, t };
}

/**
 * Rückfrage, bevor jemand mit Daten ohne Sicherung zur Konto-App geht. Eigener Dialog, kein Browser-Fenster.
 * Ohne <dialog>-Unterstützung geht es einfach weiter.
 */
function rueckfrageOhneSicherung(storage, sichernKnopf) {
  const dialog = $('ohne-sicherung');
  const weiter = $('dialog-weiter');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  for (const a of document.querySelectorAll('[data-weiter]')) {
    a.addEventListener('click', (e) => {
      if (leseMerker(storage)) return; // schon gesichert: ohne Rückfrage weiter
      e.preventDefault();
      weiter.href = a.href;
      dialog.showModal();
    });
  }
  $('dialog-sichern').addEventListener('click', () => {
    dialog.close();
    sichernKnopf.focus();
    sichernKnopf.click();
  });
  // Klick auf den abgedunkelten Rand schließt den Dialog
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

/**
 * Vom Konto geöffnet (?an=konto): Stand per postMessage an genau die Konto-App übergeben.
 * Nachrichten gehen nur an den Origin aus APP_URL, angenommen wird nur eine Anfrage von dort und nur
 * vom Fenster, das diese Seite geöffnet hat (window.opener). Ohne Opener bleibt es beim Hinweis.
 */
function starteUebergabe(appUrl, storage, t, sprache) {
  $('ohne-daten').hidden = true;
  $('mit-daten').hidden = true;
  $('an-konto').hidden = false;
  const status = $('an-konto-status');
  const knopf = $('uebergeben');
  let origin;
  try { origin = appOrigin(appUrl); } catch { status.textContent = t.kEinrichtung; return; }
  const opener = window.opener;
  if (!opener) {
    status.textContent = t.kOhneOpener;
    return;
  }
  const stand = leseStand(storage);
  if (!hatDaten(stand)) {
    $('an-konto-gefunden').textContent = t.kKeineDaten;
    status.textContent = t.kSchliessen;
    try { opener.postMessage({ typ: NACHRICHT.leer }, origin); } catch { /* Konto schon zu */ }
    return;
  }
  $('an-konto-gefunden').textContent = fuelle(t.gefunden, { was: beschreibe(zaehle(stand), sprache) });
  let konto = null;
  addEventListener('message', (e) => {
    if (istKontoAnfrage(e, { origin, opener })) {
      konto = e.source;
      knopf.disabled = false;
      status.textContent = t.kBereit;
      return;
    }
    if (e.origin === origin && e.source === opener && e.data?.typ === NACHRICHT.erhalten) {
      status.textContent = t.kErhalten;
      knopf.disabled = true;
      setTimeout(() => { try { window.close(); } catch { /* bleibt offen */ } }, 1200);
    }
  });
  knopf.addEventListener('click', () => {
    if (!konto) return;
    knopf.disabled = true;
    status.textContent = t.kLaeuft;
    try {
      konto.postMessage({ typ: NACHRICHT.sicherung, sicherung: uebergabeSicherung(leseStand(storage) ?? stand) }, origin);
    } catch {
      knopf.disabled = false;
      status.textContent = t.kFehler;
    }
  });
  try { opener.postMessage({ typ: NACHRICHT.bereit }, origin); } catch { /* Konto schon zu */ }
}

/** Gibt 'weiter' zurück, wenn die Seite zur Registrierung geht und verdeckt bleiben soll. */
function start() {
  const storage = speicher();
  const { sprache, t } = uebersetze(storage);
  const appUrl = document.querySelector('meta[name="saldwell-app-url"]')?.content ?? '';
  let registrieren;
  let anmelden;
  try {
    registrieren = registrierenUrl(appUrl);
    anmelden = anmeldenUrl(appUrl);
  } catch {
    return; // Seite falsch gebaut: die Links im HTML bleiben, wie sie sind
  }

  if (istKontoModus(location.search)) { starteUebergabe(appUrl, storage, t, sprache); return; }
  const stand = leseStand(storage);
  if (storage && !hatDaten(stand)) {
    // Nichts zu sichern: direkt weiter zur Registrierung (wie sofort.js)
    location.replace(mitHerkunft(registrieren, sprache, 'altapp'));
    return 'weiter';
  }

  // Links in die Konto-App mit Sprache und Herkunft (die App bietet dann „Daten mitbringen“ an)
  for (const a of document.querySelectorAll('[data-ziel="registrieren"]')) a.href = mitHerkunft(registrieren, sprache, 'umzug');
  for (const a of document.querySelectorAll('[data-ziel="anmelden"]')) a.href = mitHerkunft(anmelden, sprache, 'umzug');

  if (!stand) return; // Speicher gesperrt: neutrale Seite mit Links bleibt stehen

  $('ohne-daten').hidden = true;
  $('mit-daten').hidden = false;
  $('gefunden').textContent = fuelle(t.gefunden, { was: beschreibe(zaehle(stand), sprache) });

  const datum = (iso) => new Date(iso).toLocaleDateString(LOCALE[sprache]);
  const status = $('sichern-status');
  const merker = leseMerker(storage);
  if (merker) status.textContent = fuelle(t.zuletzt, { datum: datum(merker.gesichertAm) });

  const knopf = $('sichern');
  knopf.addEventListener('click', async () => {
    knopf.disabled = true;
    knopf.setAttribute('aria-busy', 'true');
    status.textContent = t.laeuft;
    try {
      const aktuell = leseStand(storage) ?? stand;
      const originale = await leseOriginale();
      const jetzt = new Date();
      const dateien = sicherungsDateien(baueSicherung(aktuell, originale, jetzt), { jetzt });
      for (const d of dateien) herunterladen(d.name, d.text);
      merkeGesichert(storage, jetzt);
      status.textContent = dateien.length === 1
        ? fuelle(t.gesichertEins, { name: dateien[0].name })
        : fuelle(t.gesichertZwei, { a: dateien[0].name, b: dateien[1].name });
      $('schritt-konto').classList.add('u-schritt--jetzt');
    } catch {
      status.textContent = t.fehler;
    } finally {
      knopf.disabled = false;
      knopf.removeAttribute('aria-busy');
    }
  });

  rueckfrageOhneSicherung(storage, knopf);
}

// Verdeckung aus sofort.js aufheben, sobald die Seite steht (auch wenn start() scheitert)
let weiter = false;
try {
  weiter = start() === 'weiter';
} finally {
  if (!weiter) document.documentElement.classList.remove('u-pruefen');
}
