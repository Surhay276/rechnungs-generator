// GoBD-Export (server/archiv/export.js) gegen eine echte MySQL/MariaDB.
// DB-Tests laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Die reinen Hilfen (CSV, Dateinamen) laufen immer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { festschreiben } from '../archiv/festschreiben.js';
import { dateiAblegen } from '../archiv/dateien.js';
import { kanonischesJson } from '../archiv/kanonisch.js';
import {
  exportZip, rechnungenCsv, protokollCsv, lueckenCsv, sichererDateiname, eindeutigeNamen, centText, csvFeld,
} from '../archiv/export.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const hat = (befehl, args) => spawnSync(befehl, args, { stdio: 'ignore' }).status === 0;
const UNZIP = hat('unzip', ['-v']);
const PYTHON = hat('python3', ['-c', 'import zipfile']);
const SHA256SUM = hat('sha256sum', ['--version']);

const sha = (b) => createHash('sha256').update(b).digest('hex');
const JETZT = new Date(Date.UTC(2026, 11, 4, 12, 0, 0));

let pool;
const firmen = [];
const nutzer = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
});

after(async () => {
  if (SKIP) return;
  if (firmen.length) {
    // Archivdaten sind geschützt (Trigger aus schutz.js): Ausnahme nur auf dieser Verbindung
    const conn = await pool.getConnection();
    try {
      await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
      for (const tabelle of ['archive_log', 'invoice_documents', 'number_gap_notes', 'number_series', 'invoices',
        'customers', 'audit_log', 'company_members']) {
        await conn.query(`DELETE FROM ${tabelle} WHERE company_id IN (?)`, [firmen]);
      }
      await conn.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
      if (nutzer.length) await conn.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
    } finally {
      await conn.query('SET @saldwell_aufbewahrung_abgelaufen = NULL');
      conn.release();
    }
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function neueFirma(name = 'Testfirma Export') {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `export-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, ?)', [companyId, userId, name, 'free']);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  return { userId, companyId };
}

/** Legt eine abgeschlossene Rechnung an und schreibt sie fest (eine Transaktion). */
async function festeRechnung(f, { nummer, datum, kunde, bruttoCents, jetzt }) {
  const clientId = randomUUID();
  const invoiceId = ulid(jetzt.getTime());
  const data = {
    id: clientId, number: nummer, kind: 'invoice', status: 'erstellt', date: datum, currency: 'EUR',
    customer: { name: kunde, country: 'DE' },
    items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', taxType: 'S19' }],
  };
  await inTransaktion(pool, async (conn) => {
    await conn.query(
      `INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, currency,
                             total_gross_cents, data, finalized_at, created_by)
       VALUES (?, ?, ?, ?, 'erstellt', 'invoice', ?, ?, 'EUR', ?, ?, ?, ?)`,
      [invoiceId, f.companyId, clientId, nummer, datum, kunde, bruttoCents, JSON.stringify(data), jetzt, f.userId],
    );
    await festschreiben(conn, { companyId: f.companyId, userId: f.userId, invoiceId, data, settings: {}, jetzt });
  });
  return { clientId, invoiceId, data };
}

async function pdfAblegen(f, clientId, bytes, jetzt) {
  await inTransaktion(pool, (conn) => dateiAblegen(conn, {
    companyId: f.companyId, userId: f.userId, clientId, art: 'pdf', bytes, sha256: sha(bytes), dateiname: 'x.pdf', jetzt,
  }));
}

/** Entpackt in einen neuen Ordner (unzip oder python3) und gibt den Pfad zurück. */
function entpacken(zip) {
  const ordner = mkdtempSync(join(tmpdir(), 'saldwell-export-'));
  const datei = join(ordner, 'export.zip');
  writeFileSync(datei, zip);
  const ziel = join(ordner, 'inhalt');
  if (UNZIP) execFileSync('unzip', ['-q', datei, '-d', ziel]);
  else if (PYTHON) execFileSync('python3', ['-I', '-c', 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', datei, ziel]);
  else throw new Error('weder unzip noch python3 vorhanden');
  return { ordner, ziel };
}

// ---------- Hilfen ohne Datenbank ----------

test('sichere Dateinamen und Kollisionen', () => {
  assert.equal(sichererDateiname('RE/2026/0001'), 'RE_2026_0001');
  assert.equal(sichererDateiname('a\\b:c*d?e"f<g>h|i'), 'a_b_c_d_e_f_g_h_i');
  assert.equal(sichererDateiname('..\u0000geheim..'), '_geheim');
  assert.equal(sichererDateiname(''), 'ohne-nummer');
  assert.equal(sichererDateiname('...'), 'ohne-nummer');
  assert.equal(sichererDateiname('CON'), '_CON');
  assert.equal(sichererDateiname('Größe-1'), 'Größe-1');
  assert.equal([...sichererDateiname('x'.repeat(300))].length, 100);
  assert.deepEqual(eindeutigeNamen(['RE/1', 'RE_1', 're_1', 'RE-2', 'RE_1-2']), ['RE_1', 'RE_1-2', 're_1-3', 'RE-2', 'RE_1-2-2']);
});

test('CSV: BOM, Semikolon, CRLF, Beträge mit Komma, Anführungszeichen, Formelschutz', () => {
  assert.equal(centText(11900), '119,00');
  assert.equal(centText('-5'), '-0,05');
  assert.equal(centText('99999999999999999'), '999999999999999,99');
  assert.equal(centText(null), '');
  assert.equal(csvFeld('=SUMME(A1)'), "'=SUMME(A1)");
  assert.equal(csvFeld('-12,00', { text: false }), '-12,00');
  const csv = rechnungenCsv([{
    nummer: 'RE-1', datum: '2026-12-01', art: 'invoice', kunde: 'Müller; "Söhne"', bruttoCents: '23800',
    waehrung: 'EUR', festgeschriebenAm: JETZT, sha256: 'a'.repeat(64), dateien: ['rechnungen/RE-1.json', 'rechnungen/RE-1.pdf'],
  }]);
  assert.ok(csv.startsWith('﻿Rechnungsnummer;Rechnungsdatum;Art;Kunde;Brutto;Währung;Festgeschrieben am (UTC);SHA-256 Rechnungsdaten;Dateien\r\n'));
  assert.ok(csv.includes(`RE-1;2026-12-01;Rechnung;"Müller; ""Söhne""";238,00;EUR;2026-12-04T12:00:00.000Z;${'a'.repeat(64)};rechnungen/RE-1.json, rechnungen/RE-1.pdf\r\n`));
  assert.ok(csv.endsWith('\r\n'));
  assert.ok(!/[^\r]\n/.test(csv), 'nur CRLF');
  const en = rechnungenCsv([], { lang: 'en' });
  assert.ok(en.startsWith('﻿Invoice number;'));

  const p = protokollCsv([
    { seq: 2, createdAt: JETZT, userId: 'U', action: 'b', invoiceId: null, details: { z: 1, a: 'x' }, prevSha256: '1'.repeat(64), sha256: '2'.repeat(64) },
    { seq: 1, createdAt: JETZT, userId: null, action: 'a', invoiceId: 'I', details: null, prevSha256: '0'.repeat(64), sha256: '1'.repeat(64) },
  ]);
  const zeilen = p.replace('﻿', '').split('\r\n');
  assert.equal(zeilen[1].split(';')[0], '1', 'älteste zuerst');
  assert.ok(zeilen[2].includes('"{""a"":""x"",""z"":1}"'), 'details als kanonisches JSON');

  const l = lueckenCsv([{ serie: 'RE-2026-{NR}', anzahl: 1, fehlend: [{ seq: 2, nummer: 'RE-2026-0002', begruendung: { grund: 'Storniert', von: null, am: JETZT } }] }]);
  assert.ok(l.includes('RE-2026-{NR};2;RE-2026-0002;Storniert;2026-12-04T12:00:00.000Z\r\n'));
});

// ---------- Export mit Datenbank ----------

dbTest('Export: Originale byte-gleich, Prüfsummen stimmen, deterministisch, nur eigene Firma', async () => {
  const f = await neueFirma('Muster & Söhne GmbH');
  const fremd = await neueFirma('Fremdfirma AG');
  const t1 = new Date(Date.UTC(2026, 10, 3, 9, 15, 0, 123));
  const t2 = new Date(Date.UTC(2026, 10, 20, 16, 30, 10));
  const r1 = await festeRechnung(f, { nummer: 'RE-2026-0001', datum: '2026-11-03', kunde: 'Kunde Eins', bruttoCents: 11900, jetzt: t1 });
  const r2 = await festeRechnung(f, { nummer: 'RE-2026-0003', datum: '2026-11-20', kunde: '=Böse; "Kunde"', bruttoCents: 23800, jetzt: t2 });
  const r3 = await festeRechnung(f, { nummer: 'AB/7', datum: '2026-11-21', kunde: 'Freie Nummer', bruttoCents: 5, jetzt: t2 });
  const pdf1 = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 31) & 0xff)), Buffer.from('\n%%EOF\n')]);
  const pdf2 = Buffer.from('%PDF-1.4\n' + 'stream\n'.repeat(1000) + '%%EOF');
  await pdfAblegen(f, r1.clientId, pdf1, t1);
  await pdfAblegen(f, r2.clientId, pdf2, t2);
  // Fremde Firma mit gleicher Nummer: darf nicht im Export auftauchen
  const rf = await festeRechnung(fremd, { nummer: 'RE-2026-0001', datum: '2026-11-03', kunde: 'Geheim GmbH', bruttoCents: 999, jetzt: t1 });
  await pdfAblegen(fremd, rf.clientId, Buffer.from('%PDF-1.7 geheim'), t1);

  const a = await exportZip(pool, { companyId: f.companyId, lang: 'de', schutzAktiv: true, jetzt: JETZT });
  const b = await exportZip(pool, { companyId: f.companyId, lang: 'de', schutzAktiv: true, jetzt: JETZT });
  assert.ok(Buffer.isBuffer(a.bytes));
  assert.ok(a.bytes.equals(b.bytes), 'gleicher Stand und gleiches jetzt geben gleiche Bytes');
  assert.equal(a.dateiname, 'saldwell-archiv-2026-12-04.zip');

  const { ordner, ziel } = entpacken(a.bytes);
  try {
    const dateien = readdirSync(ziel).sort();
    assert.deepEqual(dateien, ['LIESMICH.txt', 'nummernkreis-luecken.csv', 'protokoll.csv', 'pruefsummen.sha256',
      'rechnungen', 'rechnungen.csv', 'verfahrensdokumentation.html']);
    assert.deepEqual(readdirSync(join(ziel, 'rechnungen')).sort(),
      ['AB_7.json', 'RE-2026-0001.json', 'RE-2026-0001.pdf', 'RE-2026-0003.json', 'RE-2026-0003.pdf']);

    // Originale byte-gleich mit der Datenbank
    const [doks] = await pool.query(
      'SELECT i.final_number, d.kind, d.content, d.sha256 FROM invoice_documents d JOIN invoices i ON i.id = d.invoice_id WHERE d.company_id = ?',
      [f.companyId],
    );
    assert.equal(doks.length, 5);
    for (const d of doks) {
      const datei = readFileSync(join(ziel, 'rechnungen', `${sichererDateiname(d.final_number)}.${d.kind}`));
      assert.ok(datei.equals(d.content), `${d.final_number}.${d.kind} byte-gleich`);
      assert.equal(sha(datei), d.sha256);
    }
    assert.ok(readFileSync(join(ziel, 'rechnungen', 'RE-2026-0001.pdf')).equals(pdf1));
    assert.ok(readFileSync(join(ziel, 'rechnungen', 'RE-2026-0003.pdf')).equals(pdf2));
    assert.equal(readFileSync(join(ziel, 'rechnungen', 'RE-2026-0001.json'), 'utf8'), kanonischesJson(r1.data));

    // Prüfsummen: jede Datei außer der Prüfsummendatei selbst
    const summen = readFileSync(join(ziel, 'pruefsummen.sha256'), 'utf8');
    const zeilen = summen.trimEnd().split('\n');
    assert.equal(zeilen.length, 6 + 5 - 1);
    assert.ok(!summen.includes('pruefsummen.sha256'));
    for (const z of zeilen) {
      const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(z);
      assert.ok(m, z);
      assert.equal(sha(readFileSync(join(ziel, m[2]))), m[1], m[2]);
    }
    if (SHA256SUM) {
      const aus = execFileSync('sha256sum', ['-c', 'pruefsummen.sha256'], { cwd: ziel, encoding: 'utf8' });
      assert.equal((aus.match(/: OK$/gm) ?? []).length, zeilen.length);
    }

    // rechnungen.csv
    const csv = readFileSync(join(ziel, 'rechnungen.csv'), 'utf8');
    assert.ok(csv.startsWith('﻿Rechnungsnummer;'));
    assert.ok(csv.includes(`RE-2026-0001;2026-11-03;Rechnung;Kunde Eins;119,00;EUR;2026-11-03T09:15:00.123Z;${sha(kanonischesJson(r1.data))};rechnungen/RE-2026-0001.json, rechnungen/RE-2026-0001.pdf\r\n`), csv);
    assert.ok(csv.includes(`;"'=Böse; ""Kunde""";238,00;`));
    assert.ok(csv.includes('AB/7;2026-11-21;Rechnung;Freie Nummer;0,05;EUR;'));
    assert.equal(csv.split('\r\n').filter(Boolean).length, 4);

    // Protokoll und Lücken
    const protokoll = readFileSync(join(ziel, 'protokoll.csv'), 'utf8');
    assert.ok(protokoll.includes('rechnung.festgeschrieben'));
    assert.ok(protokoll.includes('dokument.abgelegt'));
    const luecken = readFileSync(join(ziel, 'nummernkreis-luecken.csv'), 'utf8');
    assert.ok(luecken.includes('RE-2026-0002'), luecken);

    // LIESMICH und Verfahrensdokumentation
    const liesmich = readFileSync(join(ziel, 'LIESMICH.txt'), 'utf8');
    assert.ok(liesmich.includes('sha256sum -c pruefsummen.sha256'));
    assert.ok(liesmich.includes('Muster & Söhne GmbH'));
    assert.ok(!/[–—]/.test(liesmich), 'keine Gedankenstriche');
    assert.match(readFileSync(join(ziel, 'verfahrensdokumentation.html'), 'utf8'), /<html/i);

    // Fremde Firma nicht enthalten
    const alles = readdirSync(join(ziel, 'rechnungen')).map((n) => readFileSync(join(ziel, 'rechnungen', n)).toString('latin1')).join('')
      + csv + protokoll + luecken;
    assert.ok(!alles.includes('Geheim'));
    assert.ok(!alles.includes(rf.invoiceId));
    assert.ok(!a.bytes.includes(Buffer.from('%PDF-1.7 geheim')));
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }

  // Anderes jetzt: andere Bytes (Datum der erzeugten Dateien), Originale gleich
  const c = await exportZip(pool, { companyId: f.companyId, lang: 'de', schutzAktiv: true, jetzt: new Date(JETZT.getTime() + 86_400_000) });
  assert.ok(!c.bytes.equals(a.bytes));

  // Englisch: übersetzte Namen
  const en = await exportZip(pool, { companyId: f.companyId, lang: 'en', schutzAktiv: true, jetzt: JETZT });
  const e = entpacken(en.bytes);
  try {
    assert.ok(readdirSync(e.ziel).includes('invoices.csv'));
    assert.ok(readdirSync(e.ziel).includes('checksums.sha256'));
    assert.ok(readFileSync(join(e.ziel, 'invoices', 'RE-2026-0001.pdf')).equals(pdf1));
    if (SHA256SUM) execFileSync('sha256sum', ['-c', '--quiet', 'checksums.sha256'], { cwd: e.ziel });
  } finally {
    rmSync(e.ordner, { recursive: true, force: true });
  }
  assert.ok(r3.invoiceId);
});

dbTest('Export einer Firma ohne Rechnungen ist gültig', async () => {
  const f = await neueFirma('Leere Firma');
  const { bytes } = await exportZip(pool, { companyId: f.companyId, schutzAktiv: true, jetzt: JETZT });
  const { ordner, ziel } = entpacken(bytes);
  try {
    const csv = readFileSync(join(ziel, 'rechnungen.csv'), 'utf8');
    assert.equal(csv.split('\r\n').filter(Boolean).length, 1, 'nur Kopfzeile');
    if (SHA256SUM) execFileSync('sha256sum', ['-c', '--quiet', 'pruefsummen.sha256'], { cwd: ziel });
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
});
