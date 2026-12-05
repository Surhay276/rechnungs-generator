// Übernahme der Gastdaten (Gratis-App in diesem Browser) ins Konto, sofort in der Einrichtung
// (konto/willkommen.html) statt erst beim nächsten Öffnen des Editors.
// Ohne DOM: api und Speicher kommen als Parameter (Tests: server/test/gast-uebernahme-*.test.js).
//
// Warum über dieselben Routen wie die Cloud-Brücke (PUT /api/rechnungen/:id, /api/kunden/:id) und
// nicht über den Import der Sicherung (POST /api/import/sicherung)?
//   - Gleiche Schlüssel (client_id = ID im Browser) und gleicher gemerkter Stand ('saldwell:cloud:v1'):
//     Die Brücke findet danach nichts mehr zum Hochladen. Doppelte Datensätze sind ausgeschlossen,
//     weil der Server je Firma und client_id nur einen Datensatz kennt (Neuanlage gibt sonst 409).
//   - Gleiche Grenzen: abgeschlossene Rechnungen zählen zur Monatsgrenze (Free: 3), Entwürfe und Kunden
//     zu ihren Grenzen. Der Import zählt dagegen nicht zur Monatsgrenze.
//   - Was nicht in die Cloud darf oder kann, bleibt unverändert im Browser. Am Speicher der App
//     ändert sich hier nichts (außer den Einstellungen, wenn das Konto schon eigene hat).
// Was schon in der Cloud liegt (409), überlassen wir der Brücke: Sie mischt beim nächsten Öffnen
// nach ihren Regeln (sync-logik.js mischeCloud).
import {
  STORE_KEY, CLOUD_KEY, ladeZustand, ermittleAenderungen, inhaltsHash,
} from './sync-logik.js';

// Nach 429 (Drosselung) höchstens so oft warten und weitermachen, dann den Rest der Brücke lassen
const MAX_PAUSEN = 3;
const MAX_PAUSE_MS = 65_000;

const istObjekt = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const hatName = (settings) => Boolean(String(settings?.company?.name ?? '').trim());
const warteStandard = (ms) => new Promise((r) => setTimeout(r, ms));

function leseStore(storage) {
  try {
    const s = JSON.parse(storage.getItem(STORE_KEY));
    return istObjekt(s) && istObjekt(s.settings) && Array.isArray(s.invoices) ? s : null;
  } catch {
    return null;
  }
}

function leseGemerkt(storage, nutzer) {
  try { return ladeZustand(storage.getItem(CLOUD_KEY), nutzer); } catch { return ladeZustand(null, nutzer); }
}

function schreibe(storage, key, wert) {
  try { storage.setItem(key, JSON.stringify(wert)); return true; } catch { return false; }
}

/** Fehlerart einer abgelehnten Anfrage (ApiFehler oder gleich aufgebautes Objekt). */
function art(err) {
  const status = Number(err?.status ?? 0);
  if (status === 429) return 'drossel';
  if (status === 401 || status === 403) return 'abgemeldet';
  if (status === 0 || status >= 500) return 'voruebergehend';
  // Nur conflict/locked heißt "schon in der Cloud"; andere 409 (z. B. number_taken) sind Ablehnungen
  if (status === 409 && (err?.code === 'conflict' || err?.code === 'locked')) return 'vorhanden';
  if (status === 402) return 'grenze';
  return 'abgelehnt';
}

/** Wartezeit nach 429 aus der Antwort (retryAfter in s) oder 30 s. */
function pauseMs(err) {
  const s = Number(err?.daten?.retryAfter);
  return Math.min(MAX_PAUSE_MS, Number.isFinite(s) && s > 0 ? s * 1000 : 30_000);
}

/**
 * Lädt die Gastdaten dieses Browsers ins Konto.
 * @param {object} p
 * @param {(methode: string, pfad: string, body?: unknown) => Promise<any>} p.api wie konto/js/api.js
 * @param {Storage} p.storage localStorage oder Ersatz
 * @param {string} p.nutzer user.id (der gemerkte Stand gehört genau dieser Person)
 * @param {{ settings?: object|null, settingsVersion?: number }|null} [p.cloudFirma] GET /api/firma
 * @param {(fertig: number, gesamt: number) => void} [p.fortschritt]
 * @param {(ms: number) => Promise<void>} [p.warte] für Tests
 * @returns {Promise<{
 *   rechnungen: number, kunden: number, einstellungen: boolean, schonDa: number,
 *   imBrowser: { rechnungen: number, kunden: number },
 *   grenze: { code: string, plan: string, grenze: number|null, upgradeUrl: string|null }|null,
 *   unterbrochen: boolean, settingsVersion: number|null }>}
 */
export async function uebernimmGastDaten({ api, storage, nutzer, cloudFirma = null, fortschritt = () => {}, warte = warteStandard }) {
  const ergebnis = {
    rechnungen: 0, kunden: 0, einstellungen: false, schonDa: 0,
    imBrowser: { rechnungen: 0, kunden: 0 }, grenze: null, unterbrochen: false,
    settingsVersion: cloudFirma?.settingsVersion ?? null,
  };
  const store = leseStore(storage);
  if (!store) return ergebnis;
  const gemerkt = leseGemerkt(storage, nutzer);
  const merke = () => schreibe(storage, CLOUD_KEY, gemerkt);

  // Hat das Konto schon eigene Firmendaten, gelten die (wie beim Vorbelegen in der Einrichtung).
  // Dann bekommt die App denselben Stand, sonst schriebe die Brücke die alten Gastdaten zurück.
  if (hatName(cloudFirma?.settings)) {
    store.settings = structuredClone(cloudFirma.settings);
    if (schreibe(storage, STORE_KEY, store)) {
      gemerkt.einstellungen = { v: cloudFirma.settingsVersion ?? null, h: inhaltsHash(store.settings) };
      merke();
    }
  }

  const a = ermittleAenderungen(store, gemerkt);
  // Nur Neues: Löschungen und Änderungen an schon Abgeglichenem macht weiter die Brücke
  const einstellungen = hatName(cloudFirma?.settings) ? null : a.einstellungen;
  const kunden = a.kunden.filter((k) => !gemerkt.kunden[k.id]);
  const rechnungen = a.rechnungen.filter((r) => !gemerkt.rechnungen[r.id]);
  const gesamt = (einstellungen ? 1 : 0) + kunden.length + rechnungen.length;
  let fertig = 0;
  let pausen = 0;
  fortschritt(fertig, gesamt);

  /** Schickt eine Anfrage; nach 429 kurz warten und noch einmal. @returns {Promise<{ok, antwort?, err?}>} */
  async function sende(methode, pfad, body) {
    for (;;) {
      try {
        return { ok: true, antwort: await api(methode, pfad, body) };
      } catch (err) {
        if (art(err) === 'drossel' && pausen < MAX_PAUSEN) {
          pausen += 1;
          await warte(pauseMs(err));
          continue;
        }
        return { ok: false, err };
      }
    }
  }

  /** true = weiter, false = abbrechen (offline, abgemeldet, gedrosselt). */
  function weiterNach(err) {
    const a2 = art(err);
    if (a2 === 'drossel' || a2 === 'abgemeldet' || a2 === 'voruebergehend') {
      ergebnis.unterbrochen = true;
      return false;
    }
    return true;
  }

  const schritt = () => { fertig += 1; fortschritt(fertig, gesamt); };

  // 1. Firmendaten (nur wenn das Konto noch keine hat)
  if (einstellungen) {
    const version = Number.isSafeInteger(cloudFirma?.settingsVersion) ? cloudFirma.settingsVersion : 0;
    const r = await sende('PUT', '/api/firma/einstellungen', { settings: einstellungen.settings, version });
    if (r.ok) {
      const v = r.antwort?.settingsVersion ?? version + 1;
      gemerkt.einstellungen = { v, h: einstellungen.hash };
      ergebnis.einstellungen = true;
      ergebnis.settingsVersion = v;
      merke();
    } else if (!weiterNach(r.err)) {
      return abschluss();
    }
    schritt();
  }

  // 2. Kunden
  for (const k of kunden) {
    const r = await sende('PUT', `/api/kunden/${encodeURIComponent(k.id)}`, { data: k.data });
    if (r.ok) {
      gemerkt.kunden[k.id] = { v: r.antwort?.version ?? 1, h: k.hash };
      ergebnis.kunden += 1;
      merke();
    } else if (!weiterNach(r.err)) {
      return abschluss();
    } else if (art(r.err) === 'vorhanden') {
      ergebnis.schonDa += 1;
    } else {
      ergebnis.imBrowser.kunden += 1;
    }
    schritt();
  }

  // 3. Rechnungen (Entwürfe und abgeschlossene, in der Reihenfolge im Browser)
  for (const inv of rechnungen) {
    const r = await sende('PUT', `/api/rechnungen/${encodeURIComponent(inv.id)}`, { data: inv.data });
    if (r.ok) {
      gemerkt.rechnungen[inv.id] = { v: r.antwort?.version ?? 1, h: inv.hash, status: r.antwort?.status ?? inv.data.status };
      ergebnis.rechnungen += 1;
      merke();
    } else if (!weiterNach(r.err)) {
      return abschluss();
    } else if (art(r.err) === 'vorhanden') {
      ergebnis.schonDa += 1;
    } else {
      ergebnis.imBrowser.rechnungen += 1;
      if (art(r.err) === 'grenze') {
        // Wie die Brücke: beim nächsten Öffnen des Editors neuer Versuch. Hinweis gab es schon hier.
        gemerkt.rechnungen[inv.id] = { v: null, h: inv.hash, limit: true };
        gemerkt.hinweis[inv.id] = true;
        merke();
        const d = r.err.daten ?? {};
        ergebnis.grenze ??= {
          code: String(r.err.code ?? ''),
          plan: typeof d.plan === 'string' ? d.plan : 'free',
          grenze: Number.isInteger(d.grenze) ? d.grenze : null,
          upgradeUrl: typeof d.upgradeUrl === 'string' && d.upgradeUrl.startsWith('https://') ? d.upgradeUrl : null,
        };
      }
    }
    schritt();
  }
  return abschluss();

  function abschluss() {
    // Was wegen Abbruch nicht mehr drankam, bleibt im Browser und kommt später mit der Brücke
    if (ergebnis.unterbrochen) {
      ergebnis.imBrowser.kunden += kunden.filter((k) => !gemerkt.kunden[k.id]).length;
      ergebnis.imBrowser.rechnungen += rechnungen.filter((x) => !gemerkt.rechnungen[x.id]).length;
    }
    return ergebnis;
  }
}

/**
 * Nach dem Speichern der Firmendaten in der Einrichtung: App und Cloud haben denselben Stand.
 * Das merken wir uns wie die Brücke, damit sie die Einstellungen nicht noch einmal hochlädt.
 */
export function merkeEinstellungen(storage, nutzer, settings, version) {
  if (!istObjekt(settings) || !nutzer) return false;
  const gemerkt = leseGemerkt(storage, nutzer);
  gemerkt.einstellungen = { v: version ?? null, h: inhaltsHash(settings) };
  return schreibe(storage, CLOUD_KEY, gemerkt);
}
