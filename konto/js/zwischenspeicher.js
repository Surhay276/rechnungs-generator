// Lese-Zwischenspeicher fürs Konto (stale-while-revalidate): Seiten zeigen beim Öffnen sofort den
// letzten Stand aus diesem Tab und laden im Hintergrund neu. Weicht die frische Antwort ab, zeichnet
// die Seite über beiFrisch neu. Reine Logik (Schlüssel, Ablauf, Größe): zwischenspeicher-logik.js.
// Geleert wird in api.js (jede schreibende Anfrage, 401) und hier, wenn Nutzer oder Firma wechseln.
//
//   ladeMitCache(pfad, { beiFrisch, beiFehler })  Daten für pfad (sofort aus dem Speicher, sonst vom Server)
//   ladeIchMitCache({ beiFrisch, beiFehler })     dasselbe für GET /api/konto/ich (für navigation.js ich())
//   vorladen(bereich)                              Daten eines Bereichs in den Speicher holen
// Außerdem hört das Modul auf das Ereignis 'saldwell:vorladen' (detail.bereich) aus navigation.js.
import { api, cacheStand, tabAblage } from './api.js';
import {
  ICH_PFAD, ICH_SCHLUESSEL, kontextAus, schluessel, lies, schreibe, leereAlle, gleich, istCachePfad,
  istFrisch, pfadeFuerBereich,
} from './zwischenspeicher-logik.js';

// ---------- frisches Konto (einmal pro Seite) ----------
let frischesIch = null;
const GEWECHSELT = 'saldwell:konto-gewechselt';

/**
 * Ruft los() auf, wenn sich laut Server Nutzer, Firma, Rolle oder die E-Mail-Bestätigung gegenüber dem
 * gespeicherten Stand geändert haben (z. B. Firmenwechsel in einem anderen Tab). Seiten laden dann neu.
 */
export function kontoGewechselt(los) {
  window.addEventListener(GEWECHSELT, () => los());
}

/**
 * GET /api/konto/ich vom Server, nur einmal pro Seite. Wechselt dabei Nutzer, Firma oder Rolle gegenüber
 * dem gespeicherten Stand, fliegt der ganze Speicher raus: nichts aus einer anderen Firma bleibt stehen.
 */
function holeIchFrisch() {
  frischesIch ??= (async () => {
    const stand = cacheStand();
    const daten = await api('GET', ICH_PFAD);
    const ablage = tabAblage();
    const alt = lies(ablage, ICH_SCHLUESSEL);
    const gewechselt = Boolean(alt) && (kontextAus(alt.daten) !== kontextAus(daten)
      || Boolean(alt.daten?.user?.emailVerified) !== Boolean(daten?.user?.emailVerified));
    if (gewechselt) leereAlle(ablage);
    if (stand === cacheStand() && kontextAus(daten)) schreibe(ablage, ICH_SCHLUESSEL, daten);
    // Seiten, die schon aus dem alten Stand gezeichnet haben, laden darauf neu (siehe kontoGewechselt)
    if (gewechselt) window.dispatchEvent(new CustomEvent(GEWECHSELT, { detail: { daten } }));
    return daten;
  })().catch((err) => {
    frischesIch = null;
    throw err;
  });
  return frischesIch;
}

/** Kontext (Nutzer, Firma, Rolle) laut Server; null, wenn er nicht zu holen ist. */
function frischerKontext() {
  return holeIchFrisch().then(kontextAus, () => null);
}

/** Kontext laut gespeichertem Konto in diesem Tab (ohne Netz). */
function gespeicherterKontext(ablage) {
  return kontextAus(lies(ablage, ICH_SCHLUESSEL)?.daten);
}

// ---------- Daten laden ----------
const laufend = new Map();

/**
 * Lädt pfad vom Server und legt die Antwort unter dem frischen Kontext ab. Gespeichert wird nur, wenn
 * währenddessen nichts geändert wurde (cacheStand) und der Kontext bekannt ist.
 */
function holeFrisch(pfad) {
  if (laufend.has(pfad)) return laufend.get(pfad);
  const stand = cacheStand();
  const p = Promise.all([api('GET', pfad), frischerKontext()])
    .then(([daten, kontext]) => {
      if (stand === cacheStand() && kontext) schreibe(tabAblage(), schluessel(kontext, pfad), daten);
      return { daten, kontext };
    })
    .finally(() => laufend.delete(pfad));
  laufend.set(pfad, p);
  return p;
}

/**
 * Daten für einen Lese-Endpunkt. Liegt ein gültiger Stand im Speicher, kommt er sofort zurück und
 * im Hintergrund wird neu geladen: weicht die Antwort ab, ruft das beiFrisch(daten) auf. Fehler beim
 * Nachladen gehen an beiFehler(err) (die Seite zeigt weiter den gespeicherten Stand).
 * Ohne Speicherstand (oder für andere Pfade) wird normal geladen; Fehler werden dann geworfen.
 * @param {string} pfad z. B. '/api/zahlstatus'
 * @param {{ beiFrisch?: (daten: unknown) => void, beiFehler?: (err: Error) => void }} [optionen]
 * @returns {Promise<unknown>}
 */
export async function ladeMitCache(pfad, { beiFrisch, beiFehler } = {}) {
  if (pfad === ICH_PFAD) return ladeIchMitCache({ beiFrisch, beiFehler });
  if (!istCachePfad(pfad)) return api('GET', pfad);
  const ablage = tabAblage();
  const kontext = gespeicherterKontext(ablage);
  const eintrag = lies(ablage, schluessel(kontext, pfad));
  if (!eintrag) return (await holeFrisch(pfad)).daten;
  holeFrisch(pfad).then(({ daten, kontext: neu }) => {
    if (neu !== kontext || !gleich(daten, eintrag.daten)) beiFrisch?.(daten);
  }, (err) => beiFehler?.(err));
  return eintrag.daten;
}

/**
 * GET /api/konto/ich mit Zwischenspeicher, gedacht für ich() in navigation.js: sofort der gespeicherte
 * Stand, im Hintergrund der frische (beiFrisch, falls anders). Ohne Speicherstand: normal laden.
 */
export async function ladeIchMitCache({ beiFrisch, beiFehler } = {}) {
  const eintrag = lies(tabAblage(), ICH_SCHLUESSEL);
  if (!eintrag) return holeIchFrisch();
  holeIchFrisch().then((daten) => {
    if (!gleich(daten, eintrag.daten)) beiFrisch?.(daten);
  }, (err) => beiFehler?.(err));
  return eintrag.daten;
}

/** Hat pfad einen gültigen Speicherstand? (Seiten entscheiden damit, ob sie ruhig ohne Animation zeichnen.) */
export function hatCache(pfad) {
  const ablage = tabAblage();
  if (pfad === ICH_PFAD) return Boolean(lies(ablage, ICH_SCHLUESSEL));
  return Boolean(lies(ablage, schluessel(gespeicherterKontext(ablage), pfad)));
}

// ---------- Vorladen ----------
/** Holt die Daten eines Bereichs in den Speicher, sofern dort kein frischer Stand liegt. Fehler bleiben still. */
export function vorladen(bereich) {
  const ablage = tabAblage();
  if (!ablage) return;
  const kontext = gespeicherterKontext(ablage);
  for (const pfad of pfadeFuerBereich(bereich)) {
    if (istFrisch(lies(ablage, schluessel(kontext, pfad)))) continue;
    holeFrisch(pfad).catch(() => { /* Vorladen ist nur ein Versuch */ });
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('saldwell:vorladen', (e) => {
    const bereich = e?.detail?.bereich;
    if (typeof bereich === 'string') vorladen(bereich);
  });
}
