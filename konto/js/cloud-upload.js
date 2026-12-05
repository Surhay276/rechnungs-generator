// Hochladen in die Cloud: gemeinsame Bausteine der Cloud-Brücke (cloud-bruecke.js) und der
// Übernahme der Gastdaten in der Einrichtung (gast-uebernahme.js).
// Ohne DOM und ohne fetch: api und Speicher kommen als Parameter (Tests: server/test/cloud-upload.test.js).
// Was bei einem Fehler passiert (neu versuchen, mischen, Hinweis zeigen), entscheidet der Aufrufer.
import { STORE_KEY, CLOUD_KEY, ladeZustand } from './sync-logik.js';

const istObjekt = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// ---------- Speicher ----------

/**
 * Speicherstand der Gratis-App ('rechnungen:v3').
 * @param {Storage} storage localStorage oder Ersatz
 * @returns {{ text: string|null, store: object|null }} text = gelesener JSON-Text (zum Vergleich)
 */
export function leseStore(storage) {
  try {
    const text = storage.getItem(STORE_KEY);
    const s = text ? JSON.parse(text) : null;
    if (istObjekt(s) && istObjekt(s.settings) && Array.isArray(s.invoices)) return { text, store: s };
  } catch { /* nicht lesbar */ }
  return { text: null, store: null };
}

/** Wert als JSON speichern. @returns {boolean} false, wenn der Speicher voll oder gesperrt ist */
export function schreibeJson(storage, key, wert) {
  try { storage.setItem(key, JSON.stringify(wert)); return true; } catch { return false; }
}

/** Gemerkter Stand der Cloud ('saldwell:cloud:v1') für genau diese Person, sonst ein leerer. */
export function leseGemerkt(storage, nutzer) {
  try { return ladeZustand(storage.getItem(CLOUD_KEY), nutzer); } catch { return ladeZustand(null, nutzer); }
}

export const schreibeGemerkt = (storage, gemerkt) => schreibeJson(storage, CLOUD_KEY, gemerkt);

// ---------- Fehler ----------

/**
 * Art einer abgelehnten Anfrage (ApiFehler oder gleich aufgebautes Objekt).
 * 401 heißt abgemeldet. 403 read_only (Steuerberater, server/firmen/rollen.js) heißt nur lesen,
 * andere 403 (E-Mail unbestätigt, CSRF, keine Firma) sperren das Schreiben, sind aber keine Abmeldung.
 * @returns {'drossel'|'abgemeldet'|'nurLesen'|'gesperrt'|'voruebergehend'|'vorhanden'|'grenze'|'abgelehnt'}
 */
export function fehlerArt(err) {
  const status = Number(err?.status ?? 0);
  if (status === 429) return 'drossel';
  if (status === 401) return 'abgemeldet';
  if (status === 403) return err?.code === 'read_only' ? 'nurLesen' : 'gesperrt';
  if (status === 0 || status >= 500) return 'voruebergehend';
  // Nur conflict und locked heißt "schon in der Cloud"; andere 409 (z. B. number_taken) sind Ablehnungen
  if (status === 409 && (err?.code === 'conflict' || err?.code === 'locked')) return 'vorhanden';
  if (status === 402) return 'grenze';
  return 'abgelehnt';
}

// ---------- Senden ----------

/** Body für PUT: mit Version nur, wenn der Datensatz in der Cloud schon bekannt ist. */
export const mitVersion = (x) => (x.version != null ? { data: x.data, version: x.version } : { data: x.data });

/** Version nach erfolgreichem Schreiben: aus der Antwort, sonst eins höher als vorher. */
const neueVersion = (antwort, vorher) => antwort ?? (vorher != null ? vorher + 1 : 1);

/**
 * Firmendaten hochladen und den Stand merken. Fehler gehen unverändert an den Aufrufer.
 * @param {{ settings: object, hash: string, version?: number|null }} e aus ermittleAenderungen
 * @returns {Promise<number>} neue settingsVersion
 */
export async function sendeEinstellungen(api, gemerkt, e) {
  const version = e.version ?? 0;
  const res = await api('PUT', '/api/firma/einstellungen', { settings: e.settings, version });
  const v = neueVersion(res?.settingsVersion, version);
  gemerkt.einstellungen = { v, h: e.hash };
  return v;
}

/** Kunden hochladen und merken. @param {{ id, data, hash, version? }} k */
export async function sendeKunde(api, gemerkt, k) {
  const res = await api('PUT', `/api/kunden/${encodeURIComponent(k.id)}`, mitVersion(k));
  gemerkt.kunden[k.id] = { v: neueVersion(res?.version, k.version), h: k.hash };
  return res;
}

/** Rechnung (Entwurf oder abgeschlossen) hochladen und merken. @param {{ id, data, hash, version? }} r */
export async function sendeRechnung(api, gemerkt, r) {
  const res = await api('PUT', `/api/rechnungen/${encodeURIComponent(r.id)}`, mitVersion(r));
  gemerkt.rechnungen[r.id] = { v: neueVersion(res?.version, r.version), h: r.hash, status: res?.status ?? r.data.status };
  return res;
}

/**
 * Rechnung wegen einer Grenze (Monat oder Entwürfe) abgelehnt: bleibt im Browser,
 * beim nächsten Öffnen des Editors versucht es die Brücke neu (limit).
 * @returns {boolean} true nur beim ersten Mal für diese Rechnung (dann den Hinweis zeigen)
 */
export function merkeGrenze(gemerkt, r) {
  gemerkt.rechnungen[r.id] = { ...(gemerkt.rechnungen[r.id] ?? { v: null }), h: r.hash, limit: true };
  if (gemerkt.hinweis[r.id]) return false;
  gemerkt.hinweis[r.id] = true;
  return true;
}
