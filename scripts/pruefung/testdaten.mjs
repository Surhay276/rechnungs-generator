#!/usr/bin/env node
// Testkonto mit Testdaten für die UI/UX-Prüfung anlegen (nur gegen Test-Server, nie Produktion).
//
//   node scripts/pruefung/testdaten.mjs --basis http://127.0.0.1:3199 [--log /tmp/server.log] [--zustand datei.json]
//                                       [--plan pro|plus|free] [--neu]
// --plan (Standard pro) setzt den Tarif direkt in der Test-DB (DB_* aus .env), damit Team/Serien
// sichtbar sind und die Free-Grenze (3 Rechnungen im Monat) nicht greift.
//
// Ablauf: Konto registrieren, Bestätigungslink aus dem Server-Log lesen (ohne SMTP_HOST loggt der
// Server die Mail im Klartext), bestätigen, anmelden und über die API Firma, Kunden, Rechnungen
// (Entwurf, bezahlt, offen, teilweise bezahlt, überfällig), Angebot, Serie und Team-Einladungen anlegen.
// Gibt es das Konto im Zustand schon und klappt die Anmeldung, wird nichts neu angelegt.
// Zugangsdaten landen nur in der Zustandsdatei (Standard: /tmp/saldwell-pruefung-konto.json), nie im Repo.
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';
import { ladeEnvDatei } from '../../server/config.js';
import { createPool } from '../../server/db/pool.js';

export const STANDARD_ZUSTAND = '/tmp/saldwell-pruefung-konto.json';

/** Kleiner Cookie-Client mit Origin-Kopf (CSRF-Prüfung des Servers). */
export function client(basis) {
  const cookies = new Map();
  async function anfrage(method, pfad, body) {
    const headers = { origin: basis, accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (cookies.size) headers.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(basis + pfad, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    for (const c of r.headers.getSetCookie?.() ?? []) {
      const [paar] = c.split(';');
      const i = paar.indexOf('=');
      cookies.set(paar.slice(0, i).trim(), paar.slice(i + 1).trim());
    }
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
    return { status: r.status, json, text };
  }
  return { anfrage, cookies };
}

const tageZurueck = (n) => {
  const d = new Date(Date.now() - n * 86400000);
  return d.toISOString().slice(0, 10);
};

async function bestaetigungsToken(logPfad, email, seitMs) {
  // Server-Log nach der letzten Bestätigungsmail an diese Adresse durchsuchen (mehrfach, Mail geht im Hintergrund raus).
  for (let i = 0; i < 40; i++) {
    try {
      const log = await readFile(logPfad, 'utf8');
      const bloecke = log.split('----- E-Mail (nur Log, kein SMTP) -----').filter((b) => b.includes(`An: ${email}`));
      const letzter = bloecke.at(-1);
      const m = letzter?.match(/bestaetigen\.html#token=([A-Za-z0-9_-]+)/);
      if (m) return m[1];
    } catch { /* Log noch nicht da */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Kein Bestätigungslink für ${email} im Log ${logPfad} gefunden (läuft der Server ohne SMTP_HOST und schreibt dorthin?). Seit ${new Date(seitMs).toISOString()}`);
}

function pruefe(r, was) {
  if (r.status >= 300) throw new Error(`${was}: HTTP ${r.status} ${r.text.slice(0, 300)}`);
  return r.json;
}

/**
 * Liefert einen angemeldeten Client oder null. Nutzt zuerst die gespeicherte Sitzung (der Server drosselt
 * Anmeldungen auf 10 je 15 Minuten und IP), meldet nur bei Bedarf neu an und merkt sich das Cookie.
 * Wirft bei 429, damit kein neues Konto angelegt wird (Registrierung: 5 je Stunde und IP).
 */
export async function anmelden(basis, zustand) {
  if (zustand.cookies) {
    const c = client(basis);
    for (const [k, v] of Object.entries(zustand.cookies)) c.cookies.set(k, v);
    const ich = await c.anfrage('GET', '/api/konto/ich');
    if (ich.status === 200) return c;
  }
  const c = client(basis);
  const r = await c.anfrage('POST', '/api/konto/anmelden', { email: zustand.email, passwort: zustand.passwort });
  if (r.status === 429) throw new Error(`Anmeldung gedrosselt (429): ${r.text.slice(0, 200)}. Später erneut versuchen oder Server neu starten.`);
  if (r.status !== 200) return null;
  zustand.cookies = Object.fromEntries(c.cookies);
  return c;
}

/**
 * Tarif der Firma direkt in der Test-Datenbank setzen (Free hat eine Monatsgrenze von 3 abgeschlossenen
 * Rechnungen; für Testdaten mit Team und Serien braucht es Pro). Liest DB_* aus der Umgebung bzw. .env.
 */
async function setzeTarif(email, plan) {
  ladeEnvDatei();
  const name = process.env.DB_NAME ?? '';
  if (!process.env.DB_HOST || !name) throw new Error('Für --plan braucht es DB_HOST und DB_NAME (Test-Datenbank).');
  if (name === 'u351395996_surhay_admin') throw new Error('Diese Datenbank wird nie angefasst.');
  const pool = createPool(process.env, { connectionLimit: 1 });
  try {
    const [r] = await pool.query(
      `UPDATE companies c JOIN users u ON u.id = c.owner_user_id SET c.plan = ? WHERE u.email = ?`, [plan, email]);
    if (!r.affectedRows) throw new Error(`Keine Firma für ${email} gefunden`);
  } finally {
    await pool.end();
  }
}

export async function legeTestdatenAn({ basis, log, zustandPfad = STANDARD_ZUSTAND, neu = false, plan = 'pro' }) {
  let zustand = null;
  if (!neu) {
    try { zustand = JSON.parse(await readFile(zustandPfad, 'utf8')); } catch { /* kein Zustand */ }
    if (zustand && zustand.basis === basis && await anmelden(basis, zustand)) {
      await writeFile(zustandPfad, JSON.stringify(zustand, null, 2), { mode: 0o600 }); // Sitzung merken
      return zustand;
    }
  }
  const stempel = Date.now().toString(36);
  zustand = {
    basis,
    email: `pruefung-${stempel}@example.test`,
    passwort: randomBytes(12).toString('base64url'),
    angelegt: new Date().toISOString(),
  };
  const c = client(basis);
  const seit = Date.now();
  pruefe(await c.anfrage('POST', '/api/konto/registrieren', {
    email: zustand.email, passwort: zustand.passwort, firma: 'Mustermann Webdesign', locale: 'de', zustimmung: true,
  }), 'Registrieren');
  const token = await bestaetigungsToken(log, zustand.email, seit);
  zustand.bestaetigungsToken = token; // eingelöst, nur zur Nachverfolgung
  pruefe(await c.anfrage('POST', '/api/konto/bestaetigen', { token }), 'Bestätigen');
  if (plan && plan !== 'free') await setzeTarif(zustand.email, plan);
  zustand.plan = plan || 'free';
  const a = await anmelden(basis, zustand);
  if (!a) throw new Error('Anmeldung nach Bestätigung fehlgeschlagen');

  // Firma und Einstellungen
  const firma = pruefe(await a.anfrage('GET', '/api/firma'), 'Firma lesen');
  const settings = sampleSettings();
  pruefe(await a.anfrage('PUT', '/api/firma/einstellungen', { settings, version: firma.settingsVersion ?? 0 }), 'Einstellungen');

  // Kunden
  const kunden = [
    { name: 'Beispiel Bäckerei GmbH', street: 'Hauptstraße 5', zip: '12043', city: 'Berlin', country: 'DE', email: 'buchhaltung@beispiel-baeckerei.de' },
    { name: 'Café Sonnenschein Inhaberin Aylin Yılmaz mit sehr langem Firmennamen', street: 'Lindenallee 112a', zip: '50667', city: 'Köln', country: 'DE', email: 'aylin@cafe-sonnenschein.example' },
    { name: 'Nordlicht Studio ApS', street: 'Nørregade 7', zip: '1165', city: 'København', country: 'DK', vatId: 'DK12345678', email: 'faktura@nordlicht.example' },
  ].map((k) => ({ id: randomUUID(), vatId: '', reference: '', isPublic: false, ...k }));
  for (const k of kunden) pruefe(await a.anfrage('PUT', `/api/kunden/${k.id}`, { data: k }), `Kunde ${k.name}`);

  // Rechnungen: abgeschlossene in Datumsreihenfolge, damit der Nummernkreis lückenlos bleibt
  const snap = { company: settings.company, kleinunternehmer: false, design: null };
  const jahr = new Date().getFullYear();
  let nr = 0;
  const rechnung = (kunde, datum, over = {}) => {
    const v = sampleInvoice(datum);
    const { id: kid, ...rest } = kunde;
    return {
      ...v, id: randomUUID(), number: `RE-${jahr}-${String(++nr).padStart(4, '0')}`, date: datum,
      serviceFrom: datum, serviceTo: datum, customer: { ...v.customer, ...rest, id: kid }, updatedAt: Date.now(), ...over,
    };
  };
  const fertig = (inv) => ({ ...inv, status: 'erstellt', lockedAt: Date.now(), snapshot: snap });
  const ids = {};
  const speichere = async (name, inv) => {
    pruefe(await a.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv }), `Rechnung ${name}`);
    ids[name] = inv.id;
  };
  await speichere('ueberfaellig', fertig(rechnung(kunden[1], tageZurueck(60), { paymentDays: 14 })));
  await speichere('bezahlt', fertig(rechnung(kunden[0], tageZurueck(40))));
  await speichere('teilbezahlt', fertig(rechnung(kunden[2], tageZurueck(20), { paymentDays: 30 })));
  await speichere('offen', fertig(rechnung(kunden[0], tageZurueck(2))));
  await speichere('entwurf', rechnung(kunden[1], tageZurueck(0), { number: '' }));
  pruefe(await a.anfrage('POST', `/api/zahlstatus/${ids.bezahlt}/bezahlt`, { datum: tageZurueck(30) }), 'Bezahlt');
  pruefe(await a.anfrage('POST', `/api/zahlstatus/${ids.teilbezahlt}/zahlungen`, { betragCent: 50000, datum: tageZurueck(5), notiz: 'Anzahlung' }), 'Teilzahlung');

  // Angebot
  const an = { ...sampleInvoice(tageZurueck(3)), id: randomUUID(), number: `AN-${jahr}-0001`, customer: { ...kunden[0] } };
  pruefe(await a.anfrage('PUT', `/api/angebote/${an.id}`, { data: an }), 'Angebot');
  ids.angebot = an.id;

  // Serie aus dem Entwurf (Hosting monatlich)
  const vorlage = rechnung(kunden[0], tageZurueck(0), { number: '', items: [{ description: 'Hosting {monat} {jahr}', details: '', quantity: '1', unit: 'MON', unitPrice: '19,00', taxType: 'S19', discount: null }] });
  await speichere('serienvorlage', vorlage);
  const naechster = new Date(); naechster.setMonth(naechster.getMonth() + 1, 1);
  const serie = pruefe(await a.anfrage('POST', '/api/serien', {
    vonRechnung: vorlage.id, name: 'Hosting Bäckerei', intervall: 'monat', naechstesDatum: naechster.toISOString().slice(0, 10), modus: 'entwurf',
  }), 'Serie');
  ids.serie = serie?.id;

  // Team-Einladungen (Mitglied und Steuerberater)
  const team = [];
  for (const [role, email] of [['member', `mitglied-${stempel}@example.test`], ['accountant', `steuerberater-${stempel}@example.test`]]) {
    const r = await a.anfrage('POST', '/api/team/einladungen', { email, role, sprache: 'de' });
    team.push({ role, email, status: r.status });
  }
  // Einladungslink (für /konto/einladung.html) aus dem Log
  try {
    const text = await readFile(log, 'utf8');
    const m = [...text.matchAll(/einladung\.html#token=([A-Za-z0-9_-]+)/g)].at(-1);
    if (m) zustand.einladungsToken = m[1];
  } catch { /* egal */ }

  zustand.ids = ids;
  zustand.team = team;
  await writeFile(zustandPfad, JSON.stringify(zustand, null, 2), { mode: 0o600 });
  return zustand;
}

function argumente(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      o[k] = v;
    }
  }
  return o;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const o = argumente(process.argv.slice(2));
  const basis = (o.basis || 'http://127.0.0.1:3199').replace(/\/$/, '');
  const z = await legeTestdatenAn({ basis, log: o.log || '/tmp/ag-pruefung-server.log', zustandPfad: o.zustand || STANDARD_ZUSTAND, neu: !!o.neu, plan: o.plan || 'pro' });
  console.log(`Testkonto bereit: ${z.email} (Zugang in ${o.zustand || STANDARD_ZUSTAND})`);
  console.log(JSON.stringify({ ids: z.ids, team: z.team }, null, 2));
}
