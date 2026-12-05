// Reine Logik des Lese-Zwischenspeichers im Konto (stale-while-revalidate), ohne DOM und ohne Netz.
// Gespeichert wird nur im sessionStorage des Tabs (endet mit dem Tab), nie dauerhaft im Browser.
// Schlüssel enthalten Nutzer, aktive Firma und Rolle: Daten einer Firma (oder der Steuerberater-Sicht)
// landen so nie in der Anzeige einer anderen. Die Ablage wird hereingereicht (Tests: einfache Map-Hülle).

export const PRAEFIX = 'saldwell:zw:v1:';
export const ICH_SCHLUESSEL = `${PRAEFIX}ich`;
export const ICH_PFAD = '/api/konto/ich';
/** Älter als 5 Minuten: nicht mehr zeigen, sondern normal laden. */
export const HOECHSTALTER_MS = 5 * 60 * 1000;
/** Vorladen lässt Einträge in Ruhe, die jünger als 30 Sekunden sind. */
export const VORLADEN_FRISCH_MS = 30 * 1000;
/** Größere Antworten (in Zeichen des gespeicherten JSON) werden nicht gespeichert. */
export const MAX_ZEICHEN = 200 * 1024;

/** Lese-Endpunkte mit Zwischenspeicher (GET ohne Query). */
export const PFADE_MIT_CACHE = Object.freeze([ICH_PFAD, '/api/dashboard', '/api/nutzung', '/api/zahlstatus', '/api/kunden']);

/** Was jeder Bereich der Navigation (ids aus navigation.js) beim Öffnen zuerst braucht. */
const BEREICH_PFADE = Object.freeze({
  uebersicht: ['/api/dashboard'],
  rechnungen: ['/api/zahlstatus'],
  kunden: ['/api/kunden'],
});

export function istCachePfad(pfad) {
  return PFADE_MIT_CACHE.includes(pfad);
}

/** Pfade, die das Vorladen für einen Bereich in den Zwischenspeicher holt (leer: nichts zu tun). */
export function pfadeFuerBereich(bereich) {
  return Object.hasOwn(BEREICH_PFADE, bereich) ? [...BEREICH_PFADE[bereich]] : [];
}

/** Schreibende Methoden (alles außer GET und HEAD) machen den Zwischenspeicher ungültig. */
export function istSchreibend(methode) {
  const m = String(methode ?? 'GET').toUpperCase();
  return m !== 'GET' && m !== 'HEAD';
}

/**
 * Kontext aus der Antwort von GET /api/konto/ich: Nutzer, aktive Firma und Rolle.
 * Ohne Nutzer oder Firma: null (dann wird nichts gespeichert).
 */
export function kontextAus(ich) {
  const nutzer = ich?.user?.id;
  const firma = ich?.company?.id;
  if (nutzer == null || nutzer === '' || firma == null || firma === '') return null;
  const rolle = String(ich.company.role ?? '');
  return [nutzer, firma, rolle].map((t) => encodeURIComponent(String(t))).join(':');
}

/** Schlüssel eines Daten-Eintrags; ohne Kontext null. */
export function schluessel(kontext, pfad) {
  if (!kontext || !pfad) return null;
  return `${PRAEFIX}d:${kontext}:${pfad}`;
}

/** Gespeicherter Eintrag { daten, zeit } oder null. Abgelaufene oder kaputte Einträge werden entfernt. */
export function lies(ablage, key, jetzt = Date.now()) {
  if (!ablage || !key) return null;
  let text = null;
  try { text = ablage.getItem(key); } catch { return null; }
  if (text == null) return null;
  let eintrag = null;
  try { eintrag = JSON.parse(text); } catch { eintrag = null; }
  const zeit = Number(eintrag?.zeit);
  const alter = jetzt - zeit;
  if (!eintrag || !Object.hasOwn(eintrag, 'daten') || !Number.isFinite(zeit) || alter < 0 || alter > HOECHSTALTER_MS) {
    try { ablage.removeItem(key); } catch { /* egal */ }
    return null;
  }
  return { daten: eintrag.daten, zeit };
}

/** Ist der Eintrag jünger als frischMs? */
export function istFrisch(eintrag, jetzt = Date.now(), frischMs = VORLADEN_FRISCH_MS) {
  return Boolean(eintrag) && jetzt - eintrag.zeit >= 0 && jetzt - eintrag.zeit < frischMs;
}

/**
 * Speichert daten unter key. Zu groß, nicht serialisierbar oder Ablage voll: nichts speichern
 * (ein alter Eintrag unter key fliegt dann raus, damit nichts Veraltetes stehen bleibt). Liefert true bei Erfolg.
 */
export function schreibe(ablage, key, daten, jetzt = Date.now()) {
  if (!ablage || !key || daten === undefined) return false;
  let text;
  try { text = JSON.stringify({ zeit: jetzt, daten }); } catch { text = null; }
  if (typeof text !== 'string' || text.length > MAX_ZEICHEN) {
    try { ablage.removeItem(key); } catch { /* egal */ }
    return false;
  }
  try {
    ablage.setItem(key, text);
    return true;
  } catch {
    try { ablage.removeItem(key); } catch { /* egal */ }
    return false;
  }
}

/** Alle Schlüssel des Zwischenspeichers in der Ablage. */
function eigeneSchluessel(ablage) {
  const liste = [];
  try {
    for (let i = 0; i < ablage.length; i++) {
      const k = ablage.key(i);
      if (typeof k === 'string' && k.startsWith(PRAEFIX)) liste.push(k);
    }
  } catch { /* egal */ }
  return liste;
}

/** Leert den ganzen Zwischenspeicher (Abmelden, Firmenwechsel, 401, jede schreibende Anfrage). */
export function leereAlle(ablage) {
  if (!ablage) return;
  for (const k of eigeneSchluessel(ablage)) {
    try { ablage.removeItem(k); } catch { /* egal */ }
  }
}

/** Leert nur die Daten-Einträge eines Kontexts (z. B. einer Firma); der Konto-Eintrag bleibt. */
export function leereKontext(ablage, kontext) {
  if (!ablage || !kontext) return;
  const anfang = `${PRAEFIX}d:${kontext}:`;
  for (const k of eigeneSchluessel(ablage)) {
    if (k.startsWith(anfang)) {
      try { ablage.removeItem(k); } catch { /* egal */ }
    }
  }
}

/** Gleiche Antwort? (Server liefert stabile Reihenfolge; JSON-Vergleich genügt.) */
export function gleich(a, b) {
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}
