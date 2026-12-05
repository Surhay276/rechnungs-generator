#!/usr/bin/env node
/**
 * Vorschau der Konto-Seiten ohne Datenbank (Hilfe für die Entwicklung, nicht für den Betrieb).
 *
 * Liefert das Repository so aus wie der echte Server: web/ unter /, shared/ unter /shared/,
 * konto/ unter /konto/ (/konto/ = konto/index.html). Alle /api/*-Aufrufe bekommen feste
 * Beispielantworten (angemeldet als test@example.com, Firma „Muster GmbH“, Inhaber).
 *
 * Aufruf:
 *   node scripts/konto-vorschau.mjs [stubs.json] [--port 4173] [--bruecke]
 *
 * --bruecke (bzw. bruecke: true) fügt wie server/konto-seiten.js die Cloud-Brücke in / ein,
 * damit sich die Wege im Editor (?neu=angebot, ?angebot=…) ohne Datenbank ansehen lassen.
 *
 * stubs.json (optional) überschreibt oder ergänzt Antworten. Schlüssel sind „METHODE /pfad“
 * oder nur „/pfad“ (gilt dann für GET), Pfade ohne Query. Wert ist der JSON-Körper; mit
 * { "$status": 401, "$body": {...} } lässt sich auch ein Fehlerstatus vorgeben. Beispiel:
 *   { "/api/konto/ich": { "user": { "email": "stb@kanzlei.de" }, "company": { "id": 1, "name": "Muster GmbH", "role": "accountant" } } }
 *
 * Als Modul: import { starteVorschau } from './konto-vorschau.mjs';
 *   const { url, schliessen } = await starteVorschau({ port: 0, stubs: {...} });
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize, sep, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPEN = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
};

const heute = new Date();
const tag = (versatz) => new Date(heute.getTime() + versatz * 864e5).toISOString().slice(0, 10);

/** Beispielantworten; Formen wie in konto/js/*-logik.js erwartet. */
export const STANDARD_STUBS = {
  'GET /api/konto/ich': {
    user: { id: 'u1', email: 'test@example.com', emailVerified: true },
    company: { id: 1, name: 'Muster GmbH', plan: 'free', role: 'owner' },
    firmen: [],
    rechte: { schreiben: true, teamVerwalten: true, exportieren: true },
  },
  'POST /api/konto/abmelden': { ok: true },
  // Kontodaten (Reiter Konto, E-Mail und Passwort ändern)
  'PUT /api/konto/profil': {
    user: { id: 'u1', email: 'test@example.com', emailVerified: true, name: 'Max Muster', emailAusstehend: null, locale: 'de' },
    company: { id: 1, name: 'Muster GmbH', plan: 'free', role: 'owner' },
  },
  'POST /api/konto/email': { ok: true, emailAusstehend: 'neu@example.com' },
  'DELETE /api/konto/email': { ok: true },
  'POST /api/konto/passwort': { ok: true },
  'POST /api/konto/email-bestaetigen': { ok: true, email: 'neu@example.com' },
  // Ansicht der Übersicht („Anpassen“); PUT merkt sich den Stand bis zum Neustart (siehe unten)
  'GET /api/konto/ansicht': { aus: [], einrichtung: true },
  'GET /api/nutzung': { plan: 'free', monat: tag(0).slice(0, 7), erstellt: 2, grenze: 3, verbleibend: 1 },
  'GET /api/konto/einrichtung': {
    schritte: [
      { key: 'uebernahme', erledigt: true, optional: false },
      { key: 'firma', erledigt: true, optional: false },
      { key: 'bezahlung', erledigt: false, optional: true },
      { key: 'erste-rechnung', erledigt: false, optional: false },
    ],
    ausgeblendet: false,
    fertig: false,
  },
  'GET /api/dashboard': {
    monat: tag(0).slice(0, 7),
    naechsterReset: `${tag(0).slice(0, 7)}-01`.replace(/^(\d{4})-(\d{2})/, (_, j, m) => (m === '12' ? `${Number(j) + 1}-01` : `${j}-${String(Number(m) + 1).padStart(2, '0')}`)),
    kennzahlen: {
      offen: { anzahl: 3, summen: { EUR: 403500 } },
      ueberfaellig: { anzahl: 1, summen: { EUR: 119000 } },
      bezahltMonat: { anzahl: 2, summen: { EUR: 135700 } },
    },
    letzte: [
      { clientId: 'e1', number: 'E-0007', customerName: 'Praxis Dr. Weber', kind: 'invoice', status: 'entwurf', issueDate: tag(0), dueDate: null, totalGrossCents: 89250, currency: 'EUR', zahlstatus: null, tageUeberfaellig: null, sentAt: null, updatedAt: `${tag(0)}T08:00:00Z` },
      { clientId: 'r3', number: 'RE-2026-016', customerName: 'Studio Nord', kind: 'invoice', status: 'erstellt', issueDate: tag(-5), dueDate: tag(9), totalGrossCents: 59500, currency: 'EUR', zahlstatus: 'offen', tageUeberfaellig: 0, sentAt: null, updatedAt: `${tag(-5)}T08:00:00Z` },
      { clientId: 'r2', number: 'RE-2026-015', customerName: 'Kanzlei Weber & Partner', kind: 'invoice', status: 'erstellt', issueDate: tag(-12), dueDate: tag(2), totalGrossCents: 249900, currency: 'EUR', zahlstatus: 'teilweise', tageUeberfaellig: 0, sentAt: `${tag(-12)}T09:00:00Z`, updatedAt: `${tag(-6)}T08:00:00Z` },
      { clientId: 'r1', number: 'RE-2026-014', customerName: 'Bäckerei Sonnenschein', kind: 'invoice', status: 'erstellt', issueDate: tag(-40), dueDate: tag(-26), totalGrossCents: 119000, currency: 'EUR', zahlstatus: 'ueberfaellig', tageUeberfaellig: 26, sentAt: `${tag(-40)}T09:00:00Z`, updatedAt: `${tag(-10)}T08:00:00Z` },
      { clientId: 'r0', number: 'RE-2026-013', customerName: 'Gärtnerei Lindenhof', kind: 'invoice', status: 'erstellt', issueDate: tag(-30), dueDate: tag(-16), totalGrossCents: 35700, currency: 'EUR', zahlstatus: 'bezahlt', tageUeberfaellig: 0, sentAt: `${tag(-30)}T09:00:00Z`, updatedAt: `${tag(-14)}T08:00:00Z` },
    ],
    schritte: { entwuerfe: 1, ungesendet: 1, ueberfaellig: 1, angeboteOffen: 2 },
    backup: { plan: 'free', erstellt: 2, grenze: 3, verbleibend: 1, gesichert: 14 },
  },
  'GET /api/rechnungen': { rechnungen: [] },
  'GET /api/zahlstatus': {
    rechnungen: [
      { clientId: 'r1', number: 'RE-2026-014', customerName: 'Bäckerei Sonnenschein', issueDate: tag(-40), dueDate: tag(-26), totalGrossCents: 119000, paidCents: 0, currency: 'EUR', zahlstatus: 'ueberfaellig', tageUeberfaellig: 26, sentAt: `${tag(-40)}T09:00:00Z`, erinnerungen: { anzahl: 1, letzte: tag(-10) } },
      { clientId: 'r2', number: 'RE-2026-015', customerName: 'Kanzlei Weber & Partner', issueDate: tag(-12), dueDate: tag(2), totalGrossCents: 249900, paidCents: 100000, currency: 'EUR', zahlstatus: 'teilweise', sentAt: `${tag(-12)}T09:00:00Z` },
      { clientId: 'r3', number: 'RE-2026-016', customerName: 'Studio Nord', issueDate: tag(-5), dueDate: tag(9), totalGrossCents: 59500, paidCents: 0, currency: 'EUR', zahlstatus: 'offen' },
      { clientId: 'r4', number: 'RE-2026-013', customerName: 'Gärtnerei Lindenhof', issueDate: tag(-60), dueDate: tag(-46), totalGrossCents: 35700, paidCents: 35700, currency: 'EUR', zahlstatus: 'bezahlt' },
    ],
    summen: { offen: { EUR: 403500 }, ueberfaellig: { EUR: 119000 } },
  },
  'GET /api/erinnerungen/einstellungen': {
    erinnerungen: { aktiv: false, tageNachFaelligkeit: 3, abstandTage: 7, maxAnzahl: 2, kopieAnMich: false },
    funktionen: { versand: true, zahlstatus: true, erinnerungen: true },
  },
  'GET /api/mahnungen/einstellungen': { einstellungen: {}, funktionen: {} },
  'GET /api/kunden': {
    kunden: [
      ['k1', { name: 'Bäckerei Sonnenschein', street: 'Lindenstraße 12', zip: '50667', city: 'Köln', email: 'buchhaltung@baeckerei-sonnenschein.de' }],
      ['k2', { name: 'Kanzlei Weber & Partner', street: 'Am Markt 3', zip: '20095', city: 'Hamburg', email: 'rechnungen@weber-partner.de', vatId: 'DE136695976' }],
      ['k3', { name: 'Studio Nord', street: 'Hafenweg 8', zip: '24103', city: 'Kiel', email: '' }],
      ['k4', { name: 'Gärtnerei Lindenhof', street: 'Feldweg 21', zip: '80331', city: 'München', email: 'info@lindenhof-gaertnerei.de' }],
      ['k5', { name: 'Stadtverwaltung Musterstadt', street: 'Rathausplatz 1', zip: '04109', city: 'Leipzig', email: 'erechnung@musterstadt.de', reference: '04011000-1234512345-06', isPublic: true }],
      ['k6', { name: 'Atelier Huber', street: 'Mariahilfer Straße 40', zip: '1070', city: 'Wien', country: 'AT', email: 'office@atelier-huber.at', vatId: 'ATU12345678' }],
    ].map(([id, d], i) => ({
      clientId: id,
      data: { id, street: '', zip: '', city: '', country: 'DE', email: '', vatId: '', reference: '', isPublic: false, ...d },
      version: 1,
      updatedAt: `${tag(-i)}T08:00:00Z`,
    })),
  },
  'GET /api/angebote': { angebote: [] },
  'GET /api/serien': { serien: [] },
  'GET /api/archiv': { eintraege: [], rechnungen: [], anzahl: 0 },
  'GET /api/archiv/luecken': { luecken: [] },
  'GET /api/archiv/protokoll': { eintraege: [], mehr: false },
  'GET /api/archiv/pruefung': { ok: true, punkte: [] },
  'GET /api/team': { mitglieder: [{ userId: 'u1', email: 'test@example.com', role: 'owner', seit: '2026-01-01T10:00:00Z', ich: true }], einladungen: [] },
  'GET /api/datev/einstellungen': { datev: {}, einstellungen: {} },
  'GET /api/datev/exporte': { exporte: [] },
  'GET /api/firmen': { firmen: [] },
};

function stubFuer(stubs, methode, pfad) {
  return Object.hasOwn(stubs, `${methode} ${pfad}`) ? stubs[`${methode} ${pfad}`] : undefined;
}

/** Datei für eine Adresse wie beim echten Server; null, wenn außerhalb. */
function dateiFuer(pfad) {
  let basis;
  let rest;
  if (pfad === '/konto' || pfad.startsWith('/konto/')) { basis = join(ROOT, 'konto'); rest = pfad.slice('/konto'.length); }
  else if (pfad.startsWith('/shared/')) { basis = join(ROOT, 'shared'); rest = pfad.slice('/shared'.length); }
  else { basis = join(ROOT, 'web'); rest = pfad; }
  if (rest === '' || rest.endsWith('/')) rest += 'index.html';
  const ziel = normalize(join(basis, decodeURIComponent(rest)));
  return ziel.startsWith(basis + sep) ? ziel : null;
}

export async function starteVorschau({ port = 4173, host = '127.0.0.1', stubs = {}, bruecke = false } = {}) {
  // Wie der echte Server: nur die Antwort für / bekommt die Skriptzeile, web/index.html bleibt unverändert
  const { fuegeBrueckeEin } = bruecke ? await import('../server/konto-seiten.js') : {};
  // „/pfad“ ohne Methode gilt für GET und ersetzt den Standard
  const eigene = Object.fromEntries(Object.entries(stubs).map(([k, v]) => [k.startsWith('/') ? `GET ${k}` : k, v]));
  const alle = { ...STANDARD_STUBS, ...eigene };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const pfad = url.pathname;
    if (pfad.startsWith('/api/')) {
      // Körper lesen (nur PUT /api/konto/ansicht wertet ihn aus, damit die Schalter in der Vorschau halten)
      let roh = '';
      for await (const stueck of req) roh += stueck;
      if (req.method === 'PUT' && pfad === '/api/konto/ansicht') {
        try { alle['GET /api/konto/ansicht'] = { ...alle['GET /api/konto/ansicht'], aus: JSON.parse(roh).aus ?? [] }; } catch { /* egal */ }
        alle['PUT /api/konto/ansicht'] = alle['GET /api/konto/ansicht'];
      }
      const s = stubFuer(alle, req.method, pfad);
      let status = 200;
      let body = s;
      if (s && typeof s === 'object' && '$status' in s) { status = s.$status; body = s.$body ?? null; }
      if (body === undefined) body = req.method === 'GET' ? {} : { ok: true };
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
      return;
    }
    const datei = dateiFuer(pfad);
    try {
      if (!datei || !(await stat(datei)).isFile()) throw new Error('fehlt');
      res.writeHead(200, { 'content-type': TYPEN[extname(datei)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      const istStart = pfad === '/' || pfad === '/index.html';
      res.end(fuegeBrueckeEin && istStart ? fuegeBrueckeEin(await readFile(datei, 'utf8')) : await readFile(datei));
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Nicht gefunden');
    }
  });
  await new Promise((ok) => server.listen(port, host, ok));
  const adresse = server.address();
  return {
    url: `http://${host}:${adresse.port}`,
    schliessen: () => new Promise((ok) => server.close(ok)),
  };
}

// Direkt aufgerufen: Server starten
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let port = 4173;
  let stubs = {};
  let bruecke = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port') port = Number(args[++i]);
    else if (args[i] === '--bruecke') bruecke = true;
    else stubs = JSON.parse(await readFile(resolve(args[i]), 'utf8'));
  }
  const { url } = await starteVorschau({ port, stubs, bruecke });
  console.log(`Konto-Vorschau läuft: ${url}/konto/rechnungen.html (Strg+C beendet)`);
}
