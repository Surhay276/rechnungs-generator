// Reine Logik der Cloud-Brücke (ohne DOM, ohne fetch): Mischen von Cloud-Ständen in den
// Speicherstand der Gratis-App und Ermitteln der Änderungen zum Hochladen.
// Läuft im Browser (cloud-bruecke.js) und in Node (server/test/sync-logik.test.js).
//
// Gemerkter Stand (localStorage 'saldwell:cloud:v1'):
//   { nutzer, rechnungen: { <id>: { v, h, status?, limit? } }, kunden: { <id>: { v, h } },
//     einstellungen: { v, h } | null, hinweis: { <id>: true } }
//   v = zuletzt bekannte Cloud-Version, h = Inhalts-Hash beim letzten Abgleich.
// Regel: Hat sich nur die Cloud geändert (lokal Hash == h), gewinnt die Cloud. Haben sich beide
// geändert, gewinnt bei Rechnungen die neuere (updatedAt), bei Kunden und Einstellungen der lokale Stand.
// Erstellte (abgeschlossene) Rechnungen im Browser werden nie überschrieben.

export { STORE_KEY, CLOUD_KEY } from '../../shared/speicher-schluessel.js';
import { nextInvoiceNumber, DEFAULT_NUMBER_FORMAT } from '../../shared/numbering.js';
export const ID_MUSTER = /^[A-Za-z0-9_-]{1,64}$/;

export const leererZustand = (nutzer = null) => ({ nutzer, rechnungen: {}, kunden: {}, einstellungen: null, hinweis: {} });

/** Gemerkten Stand prüfen; bei anderem Nutzer oder Unsinn neu anfangen. */
export function ladeZustand(text, nutzer) {
  try {
    const z = JSON.parse(text);
    if (z && typeof z === 'object' && z.nutzer === nutzer) {
      return { ...leererZustand(nutzer), ...z, rechnungen: { ...z.rechnungen }, kunden: { ...z.kunden }, hinweis: { ...z.hinweis } };
    }
  } catch { /* neu anfangen */ }
  return leererZustand(nutzer);
}

/** JSON mit sortierten Schlüsseln (die Datenbank ordnet JSON-Schlüssel um). */
export function stabilesJson(wert) {
  if (Array.isArray(wert)) return `[${wert.map((x) => stabilesJson(x === undefined ? null : x)).join(',')}]`;
  if (wert && typeof wert === 'object') {
    const teile = Object.keys(wert).sort()
      .filter((k) => wert[k] !== undefined && typeof wert[k] !== 'function')
      .map((k) => `${JSON.stringify(k)}:${stabilesJson(wert[k])}`);
    return `{${teile.join(',')}}`;
  }
  return JSON.stringify(wert ?? null);
}

/** FNV-1a (32 Bit) als Hex: reicht zum Erkennen von Änderungen. */
export function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Inhalts-Hash ohne updatedAt (die App setzt updatedAt schon beim Öffnen neu). */
export function inhaltsHash(obj) {
  if (!obj || typeof obj !== 'object') return fnv1a(stabilesJson(obj));
  const { updatedAt, ...rest } = obj;
  const text = stabilesJson(rest);
  return `${fnv1a(text)}${text.length.toString(16)}`;
}

export const istErstellt = (inv) => inv?.status === 'erstellt';

/** Unberührter neuer Entwurf (kein Kunde, keine Positionen mit Inhalt): nicht in die Cloud laden. */
export function istLeererEntwurf(inv) {
  if (!inv || istErstellt(inv)) return false;
  if (String(inv.customer?.name ?? '').trim()) return false;
  return (inv.items ?? []).every((it) => !String(it?.description ?? '').trim() && !String(it?.unitPrice ?? '').trim());
}

/**
 * Welche Cloud-Rechnungen müssen im Detail geladen werden?
 * @param {object} store  Speicherstand der App
 * @param {Array<{clientId, version}>} liste  GET /api/rechnungen
 * @param {object} gemerkt
 * @returns {string[]} clientIds
 */
export function brauchtDetails(store, liste, gemerkt) {
  const ids = [];
  for (const zeile of liste ?? []) {
    const id = zeile.clientId;
    const lokal = store.invoices.find((i) => i.id === id);
    const g = gemerkt.rechnungen[id];
    if (lokal && istErstellt(lokal)) continue; // lokal abgeschlossen: nie überschreiben
    if (g && g.v === zeile.version) continue; // Cloud seit dem letzten Abgleich unverändert (oder lokal gelöscht)
    ids.push(id);
  }
  return ids;
}

/**
 * Mischt Cloud-Stände in einen Speicherstand. Verändert die Eingaben nicht.
 * @param {object} store  { settings, customers, invoices, currentId }
 * @param {object} cloud
 * @param {Array<{clientId, data, version}>} cloud.rechnungen  geladene Details (siehe brauchtDetails)
 * @param {Array<{clientId, version}>} [cloud.liste]  komplette Liste (für Löschungen anderswo)
 * @param {Array<{clientId, data, version}>} [cloud.kunden]
 * @param {{settings, settingsVersion}|null} [cloud.firma]
 * @param {object} gemerkt
 * @returns {{ store, gemerkt, geaendert: boolean, konflikte: string[] }}
 */
export function mischeCloud(store, cloud, gemerkt) {
  const s = structuredClone(store);
  const g = structuredClone(gemerkt);
  let geaendert = false;
  const konflikte = [];

  // ---------- Rechnungen ----------
  for (const { clientId: id, data, version } of cloud.rechnungen ?? []) {
    if (!data || typeof data !== 'object') continue;
    const cloudDaten = { ...data, id };
    const idx = s.invoices.findIndex((i) => i.id === id);
    const cloudHash = inhaltsHash(cloudDaten);
    if (idx < 0) {
      s.invoices.push(cloudDaten);
      g.rechnungen[id] = { v: version, h: cloudHash, status: cloudDaten.status };
      geaendert = true;
      continue;
    }
    const lokal = s.invoices[idx];
    const lokalHash = inhaltsHash(lokal);
    const alt = g.rechnungen[id];
    if (istErstellt(lokal)) {
      // Lokal abgeschlossen: Cloud-Version merken, damit das Hochladen passt; Inhalt bleibt
      g.rechnungen[id] = { ...alt, v: version, h: alt?.h ?? null };
      continue;
    }
    if (lokalHash === cloudHash) {
      g.rechnungen[id] = { v: version, h: cloudHash, status: cloudDaten.status };
      continue;
    }
    const lokalUnveraendert = alt && alt.h === lokalHash;
    const cloudNeuer = Number(cloudDaten.updatedAt ?? 0) > Number(lokal.updatedAt ?? 0);
    if (lokalUnveraendert || cloudNeuer) {
      if (!lokalUnveraendert) konflikte.push(id);
      s.invoices[idx] = cloudDaten;
      g.rechnungen[id] = { v: version, h: cloudHash, status: cloudDaten.status };
      geaendert = true;
    } else {
      // Lokal neuer: mit der neuen Version später hochladen
      if (alt) konflikte.push(id);
      g.rechnungen[id] = { v: version, h: alt?.h ?? null, status: alt?.status };
    }
  }

  // Anderswo gelöschte Entwürfe: lokal entfernen, wenn hier unverändert
  if (Array.isArray(cloud.liste)) {
    const inCloud = new Set(cloud.liste.map((z) => z.clientId));
    for (const [id, alt] of Object.entries(g.rechnungen)) {
      if (inCloud.has(id) || alt.v == null) continue;
      const idx = s.invoices.findIndex((i) => i.id === id);
      if (idx >= 0 && !istErstellt(s.invoices[idx]) && inhaltsHash(s.invoices[idx]) === alt.h && s.invoices.length > 1) {
        s.invoices.splice(idx, 1);
        geaendert = true;
      }
      if (idx < 0 || !istErstellt(s.invoices[idx] ?? null)) delete g.rechnungen[id];
    }
    if (!s.invoices.some((i) => i.id === s.currentId) && s.invoices.length) s.currentId = s.invoices[0].id;
  }

  // ---------- Kunden ----------
  if (Array.isArray(cloud.kunden)) {
    const inCloud = new Set();
    s.customers = Array.isArray(s.customers) ? s.customers : [];
    for (const { clientId: id, data, version } of cloud.kunden) {
      inCloud.add(id);
      if (!data || typeof data !== 'object') continue;
      const cloudDaten = { ...data, id };
      const cloudHash = inhaltsHash(cloudDaten);
      const alt = g.kunden[id];
      const idx = s.customers.findIndex((c) => c.id === id);
      if (idx < 0) {
        if (alt && alt.v === version) continue; // lokal gelöscht, wird beim Hochladen entfernt
        s.customers.push(cloudDaten);
        g.kunden[id] = { v: version, h: cloudHash };
        geaendert = true;
        continue;
      }
      const lokalHash = inhaltsHash(s.customers[idx]);
      if (lokalHash === cloudHash) { g.kunden[id] = { v: version, h: cloudHash }; continue; }
      if (alt && alt.h === lokalHash && alt.v !== version) {
        s.customers[idx] = cloudDaten;
        g.kunden[id] = { v: version, h: cloudHash };
        geaendert = true;
      } else {
        g.kunden[id] = { v: version, h: alt?.h ?? null }; // lokal gewinnt
      }
    }
    for (const [id, alt] of Object.entries(g.kunden)) {
      if (inCloud.has(id)) continue;
      const idx = s.customers.findIndex((c) => c.id === id);
      if (idx >= 0 && inhaltsHash(s.customers[idx]) === alt.h) { s.customers.splice(idx, 1); geaendert = true; }
      delete g.kunden[id];
    }
  }

  // ---------- Einstellungen ----------
  const firma = cloud.firma;
  if (firma && firma.settings && typeof firma.settings === 'object') {
    const cloudHash = inhaltsHash(firma.settings);
    const lokalHash = inhaltsHash(s.settings);
    const alt = g.einstellungen;
    const lokalLeer = !String(s.settings?.company?.name ?? '').trim();
    const cloudHatName = Boolean(String(firma.settings.company?.name ?? '').trim());
    if (lokalHash === cloudHash) {
      g.einstellungen = { v: firma.settingsVersion, h: cloudHash };
    } else if ((lokalLeer && cloudHatName) || (alt && alt.h === lokalHash && alt.v !== firma.settingsVersion)) {
      s.settings = structuredClone(firma.settings);
      g.einstellungen = { v: firma.settingsVersion, h: cloudHash };
      geaendert = true;
    } else {
      g.einstellungen = { v: firma.settingsVersion, h: alt?.h ?? null };
    }
  } else if (firma && g.einstellungen == null) {
    g.einstellungen = { v: firma.settingsVersion ?? null, h: null };
  }

  if (nummernEntdoppeln(s, g)) geaendert = true;

  return { store: s, gemerkt: g, geaendert, konflikte };
}

/**
 * Doppelte Rechnungsnummern nach dem Mischen auflösen. Fall: Auf einem neuen Gerät legt die App vor dem
 * ersten Abgleich einen leeren Entwurf RE-2026-0001 an, die Cloud bringt eine Rechnung mit derselben Nummer.
 * Betroffen sind nur unberührte Entwürfe, die die Cloud nie gesehen hat: Sie bekommen die nächste freie
 * Nummer. Verworfen wird nichts, denn der Entwurf kann gerade offen sein (z. B. nach ?neu=rechnung).
 * bekannt = gemerkter Stand nach dem Mischen (enthält alle Cloud-Rechnungen). Verändert s. @returns {boolean} geändert
 */
function nummernEntdoppeln(s, bekannt) {
  const format = s.settings?.numberFormat ?? DEFAULT_NUMBER_FORMAT;
  const zaehle = new Map();
  for (const inv of s.invoices) {
    const nr = String(inv?.number ?? '');
    if (nr) zaehle.set(nr, (zaehle.get(nr) ?? 0) + 1);
  }
  let geaendert = false;
  for (const inv of s.invoices) {
    const nr = String(inv?.number ?? '');
    if (!nr || zaehle.get(nr) < 2) continue;
    if (bekannt.rechnungen[inv.id] || !istLeererEntwurf(inv) || (inv.kind ?? 'invoice') !== 'invoice') continue;
    const neu = nextInvoiceNumber(s.invoices.map((i) => i.number), { ...format, date: inv.date });
    zaehle.set(nr, zaehle.get(nr) - 1);
    zaehle.set(neu, 1);
    inv.number = neu;
    geaendert = true;
  }
  return geaendert;
}

/**
 * Ermittelt, was hochgeladen oder gelöscht werden muss.
 * @returns {{ rechnungen: Array<{id, data, version, hash}>, kunden: Array<{id, data, version, hash}>,
 *            loeschen: { rechnungen: string[], kunden: string[] }, einstellungen: {settings, version, hash}|null }}
 */
export function ermittleAenderungen(store, gemerkt) {
  const rechnungen = [];
  const kunden = [];
  const loeschen = { rechnungen: [], kunden: [] };
  const lokaleRechnungen = new Set();
  for (const inv of store.invoices ?? []) {
    if (!inv || !ID_MUSTER.test(String(inv.id ?? ''))) continue;
    lokaleRechnungen.add(inv.id);
    const g = gemerkt.rechnungen[inv.id];
    if (!g && istLeererEntwurf(inv)) continue;
    if (g?.status === 'erstellt') continue; // in der Cloud abgeschlossen: nie mehr änderbar
    const hash = inhaltsHash(inv);
    if (g && g.h === hash) continue;
    rechnungen.push({ id: inv.id, data: inv, version: g?.v ?? null, hash });
  }
  for (const [id, g] of Object.entries(gemerkt.rechnungen)) {
    if (!lokaleRechnungen.has(id) && g.v != null && g.status !== 'erstellt') loeschen.rechnungen.push(id);
  }

  const lokaleKunden = new Set();
  for (const k of store.customers ?? []) {
    if (!k || !ID_MUSTER.test(String(k.id ?? ''))) continue;
    lokaleKunden.add(k.id);
    const g = gemerkt.kunden[k.id];
    const hash = inhaltsHash(k);
    if (g && g.h === hash) continue;
    kunden.push({ id: k.id, data: k, version: g?.v ?? null, hash });
  }
  for (const [id, g] of Object.entries(gemerkt.kunden)) {
    if (!lokaleKunden.has(id) && g.v != null) loeschen.kunden.push(id);
  }

  let einstellungen = null;
  if (store.settings && String(store.settings.company?.name ?? '').trim()) {
    const hash = inhaltsHash(store.settings);
    if (gemerkt.einstellungen?.h !== hash) einstellungen = { settings: store.settings, version: gemerkt.einstellungen?.v ?? null, hash };
  }
  return { rechnungen, kunden, loeschen, einstellungen };
}

/**
 * Cent-Ganzzahl (Zahl, BigInt oder Ziffern-Text) als Betrag nach de-DE, ohne Gleitkomma:
 * Intl.NumberFormat bekommt einen exakten Dezimaltext ("1234.50"), keine geteilte Zahl.
 */
export function centZuText(cent, waehrung = 'EUR') {
  let n;
  try { n = BigInt(typeof cent === 'string' ? cent.trim() : cent); } catch { return ''; }
  const minus = n < 0n;
  if (minus) n = -n;
  const dezimal = `${minus ? '-' : ''}${n / 100n}.${(n % 100n).toString().padStart(2, '0')}`;
  try {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency: waehrung || 'EUR' }).format(dezimal);
  } catch {
    return `${dezimal.replace('.', ',')} ${waehrung}`;
  }
}
