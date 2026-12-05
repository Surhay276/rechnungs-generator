// Vorprüfung vor dem Abschluss (server/daten/vorpruefung.js): Monatsgrenze, Nummer und Storno-Bezug
// gegen eine nachgebaute Verbindung (ohne Datenbank). Die Route selbst prüft daten-api.test.js mit Datenbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vorpruefung, nummerFehler } from '../daten/vorpruefung.js';
import { GRENZEN } from '../daten/grenze.js';

/** Verbindung, die nach dem SQL-Text antwortet. */
function verbindung({ plan = 'free', erstellt = 0, belegt = [], nummern = [], stornoZiel = true, schonStorniert = false } = {}) {
  const anfragen = [];
  return {
    anfragen,
    async query(sql, params) {
      anfragen.push({ sql, params });
      if (/FROM companies WHERE id = \?/.test(sql)) {
        return [[{ id: 'f1', name: 'Test', plan, settings: JSON.stringify({ numberFormat: { pattern: 'RE-{JJJJ}-{NR}', digits: 3 } }), settings_version: 1 }]];
      }
      if (/COUNT\(\*\) AS n/.test(sql)) return [[{ n: erstellt }]];
      if (/client_id <> \?/.test(sql)) {
        const nummer = params[2];
        return [belegt.some((b) => b.toUpperCase() === nummer.toUpperCase()) ? [{ client_id: 'andere' }] : []];
      }
      if (/FROM number_series/.test(sql)) return [[]];
      if (/SELECT final_number FROM invoices/.test(sql)) return [nummern.map((n) => ({ final_number: n }))];
      if (/SELECT number FROM invoices/.test(sql)) return [nummern.map((n) => ({ number: n }))];
      if (/kind <> 'storno'/.test(sql)) return [[stornoZiel ? { id: 'z' } : undefined].filter(Boolean)];
      if (/kind = 'storno' AND status = 'erstellt'/.test(sql)) return [[schonStorniert ? { client_id: 's1' } : undefined].filter(Boolean)];
      throw new Error(`Unerwartete Anfrage: ${sql}`);
    },
  };
}

const jetzt = new Date('2026-12-05T10:00:00Z');

test('nummerFehler: leer, zu lang, gut', () => {
  assert.equal(nummerFehler(''), 'number_missing');
  assert.equal(nummerFehler('   '), 'number_missing');
  assert.equal(nummerFehler('x'.repeat(65)), 'number_too_long');
  assert.equal(nummerFehler('RE-2026-001'), null);
});

test('vorpruefung: alles frei, Grenze nicht erreicht', async () => {
  const conn = verbindung({ erstellt: 1 });
  const r = await vorpruefung(conn, { companyId: 'f1', clientId: 'a1', nummer: ' RE-2026-002 ', jetzt });
  assert.equal(r.grenzeOk, true);
  assert.equal(r.verbleibend, GRENZEN.free.rechnungenMonat - 1);
  assert.equal(r.nummerFrei, true);
  assert.equal(r.nummer, 'RE-2026-002');
  assert.equal(r.vorschlag, null);
  assert.equal(r.storno, null);
  assert.equal(r.naechsterTarif, 'plus');
  assert.match(r.upgradeUrl, /^\/konto\/abo\.html/);
  // Die eigene Rechnung zählt nicht als belegt
  const belegt = conn.anfragen.find((a) => /client_id <> \?/.test(a.sql));
  assert.deepEqual(belegt.params.slice(0, 2), ['f1', 'a1']);
});

test('vorpruefung: Monatsgrenze erreicht, Storno zählt nicht', async () => {
  const voll = GRENZEN.free.rechnungenMonat;
  const r = await vorpruefung(verbindung({ erstellt: voll }), { companyId: 'f1', clientId: 'a1', nummer: 'RE-1', jetzt });
  assert.equal(r.grenzeOk, false);
  assert.equal(r.verbleibend, 0);
  const s = await vorpruefung(verbindung({ erstellt: voll }), { companyId: 'f1', clientId: 'a1', nummer: 'RE-1', kind: 'storno', referenz: 'RE-0', jetzt });
  assert.equal(s.grenzeOk, true);
  assert.deepEqual(s.storno, { ok: true, code: null, meldung: '' });
});

test('vorpruefung: Nummer belegt (ohne Rücksicht auf Groß-/Kleinschreibung) mit Vorschlag', async () => {
  const conn = verbindung({ belegt: ['RE-2026-005'], nummern: ['RE-2026-005', 'RE-2026-007'] });
  const r = await vorpruefung(conn, { companyId: 'f1', clientId: 'a1', nummer: 're-2026-005', jetzt });
  assert.equal(r.nummerFrei, false);
  assert.equal(r.nummerFehler, null);
  assert.equal(r.vorschlag, 'RE-2026-008');
});

test('vorpruefung: ohne Nummer nicht frei, mit Vorschlag', async () => {
  const r = await vorpruefung(verbindung(), { companyId: 'f1', clientId: 'a1', nummer: '', jetzt });
  assert.equal(r.nummerFrei, false);
  assert.equal(r.nummerFehler, 'number_missing');
  assert.equal(r.vorschlag, 'RE-2026-001');
});

test('vorpruefung: Storno-Bezug fehlt oder schon storniert', async () => {
  const fehlt = await vorpruefung(verbindung({ stornoZiel: false }), { companyId: 'f1', clientId: 'a1', nummer: 'ST-1', kind: 'storno', referenz: 'RE-9', jetzt });
  assert.equal(fehlt.storno.ok, false);
  assert.equal(fehlt.storno.code, 'storno_reference_missing');
  assert.match(fehlt.storno.meldung, /RE-9/);
  const doppelt = await vorpruefung(verbindung({ schonStorniert: true }), { companyId: 'f1', clientId: 'a1', nummer: 'ST-1', kind: 'storno', referenz: 'RE-9', jetzt });
  assert.equal(doppelt.storno.code, 'already_cancelled');
  const leer = await vorpruefung(verbindung(), { companyId: 'f1', clientId: 'a1', nummer: 'ST-1', kind: 'storno', referenz: '', jetzt });
  assert.equal(leer.storno.code, 'storno_reference_missing');
});

test('vorpruefung: Firma fehlt → null', async () => {
  const conn = { async query() { return [[]]; } };
  assert.equal(await vorpruefung(conn, { companyId: 'x', clientId: 'a1', nummer: 'RE-1', jetzt }), null);
});
