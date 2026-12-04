// Unit-Tests des Archiv-Kerns ohne Datenbank: kanonisches JSON, Prüfsummen,
// Hash-Kette des Protokolls und Erkennung manipulierter Einträge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { kanonischesJson, sha256Hex, gleicherInhalt } from '../archiv/kanonisch.js';
import { eintragHash, ketteNachrechnen, detailsText, NULL_HASH } from '../archiv/kette.js';
import { festschreiben, dateiname, nummerAus, originalBytes } from '../archiv/festschreiben.js';

test('kanonischesJson: Schlüssel rekursiv sortiert, ohne Leerzeichen', () => {
  const a = { b: 1, a: { d: [3, { z: true, y: null }], c: 'x' } };
  assert.equal(kanonischesJson(a), '{"a":{"c":"x","d":[3,{"y":null,"z":true}]},"b":1}');
  const b = { a: { c: 'x', d: [3, { y: null, z: true }] }, b: 1 };
  assert.equal(kanonischesJson(a), kanonischesJson(b));
});

test('kanonischesJson: Regeln wie JSON.stringify', () => {
  assert.equal(kanonischesJson({ a: undefined, b: () => 1, c: 2 }), '{"c":2}');
  assert.equal(kanonischesJson([undefined, () => 1, NaN, Infinity, -0]), '[null,null,null,null,0]');
  assert.equal(kanonischesJson(new Date(Date.UTC(2026, 11, 4, 10, 0, 0, 5))), '"2026-12-04T10:00:00.005Z"');
  assert.equal(kanonischesJson({ s: 'Grüße "ü" \n   😀' }), JSON.stringify({ s: 'Grüße "ü" \n   😀' }));
  assert.equal(kanonischesJson('text'), '"text"');
  assert.equal(kanonischesJson(null), 'null');
  assert.equal(kanonischesJson({ n: new Number(3), s: new String('x') }), '{"n":3,"s":"x"}');
  // Zahlen als Schlüssel: Sortierung nach Text
  assert.equal(kanonischesJson({ 10: 'a', 2: 'b', B: 1, a: 2 }), '{"10":"a","2":"b","B":1,"a":2}');
});

test('kanonischesJson: BigInt, undefined und Zyklen werfen', () => {
  assert.throws(() => kanonischesJson({ a: 1n }), TypeError);
  assert.throws(() => kanonischesJson(5n), TypeError);
  assert.throws(() => kanonischesJson(undefined), TypeError);
  const z = { a: 1 };
  z.selbst = z;
  assert.throws(() => kanonischesJson(z), TypeError);
  // Gleiches Objekt zweimal (kein Zyklus) ist erlaubt
  const teil = { x: 1 };
  assert.equal(kanonischesJson({ a: teil, b: teil }), '{"a":{"x":1},"b":{"x":1}}');
});

test('kanonischesJson: Rundreise über JSON bleibt gleich', () => {
  const rechnung = {
    id: 'abc', number: 'RE-2026-0001', status: 'erstellt', date: '2026-12-01',
    items: [{ description: 'Beratung', quantity: '2', unitPrice: '100,00', taxType: 'S19' }],
    snapshot: { company: { name: 'Testfirma' }, kleinunternehmer: false, design: null },
    updatedAt: 1764583200000, leer: undefined,
  };
  const zurueck = JSON.parse(JSON.stringify(rechnung));
  assert.equal(kanonischesJson(zurueck), kanonischesJson(rechnung));
  assert.deepEqual(JSON.parse(kanonischesJson(rechnung)), zurueck);
});

test('sha256Hex: bekannte Prüfsummen, Text als UTF-8', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Hex(Buffer.from('abc')), sha256Hex('abc'));
  assert.equal(sha256Hex('ü'), createHash('sha256').update(Buffer.from([0xc3, 0xbc])).digest('hex'));
  assert.match(sha256Hex(new Uint8Array([1, 2, 3])), /^[0-9a-f]{64}$/);
});

test('gleicherInhalt: Reihenfolge der Schlüssel egal, Werte nicht', () => {
  assert.equal(gleicherInhalt({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), true);
  assert.equal(gleicherInhalt({ a: 1, b: [1, 2] }, { b: [2, 1], a: 1 }), false);
  assert.equal(gleicherInhalt({ a: '1' }, { a: 1 }), false);
  assert.equal(gleicherInhalt({ a: 1n }, { a: 1n }), false);
});

// ---------- Hash-Kette ----------

const T0 = Date.UTC(2026, 11, 4, 9, 0, 0, 123);

test('eintragHash: feste Reihenfolge, Trenner \\n, null als leerer Text, ISO mit Millisekunden', () => {
  const e = { prev: NULL_HASH, seq: 1, createdAt: new Date(T0), userId: null, action: 'rechnung.festgeschrieben', invoiceId: 'INV', details: '{"a":1}' };
  const erwartet = sha256Hex([NULL_HASH, '1', '2026-12-04T09:00:00.123Z', '', 'rechnung.festgeschrieben', 'INV', '{"a":1}'].join('\n'));
  assert.equal(eintragHash(e), erwartet);
  // Zeit als Text gibt dieselbe Prüfsumme
  assert.equal(eintragHash({ ...e, createdAt: '2026-12-04T09:00:00.123Z' }), erwartet);
  // Jedes Feld zählt
  for (const [k, v] of Object.entries({ prev: 'f'.repeat(64), seq: 2, createdAt: new Date(T0 + 1), userId: 'U', action: 'x', invoiceId: 'Y', details: '{"a":2}' })) {
    assert.notEqual(eintragHash({ ...e, [k]: v }), erwartet, `Feld ${k}`);
  }
  assert.throws(() => eintragHash({ ...e, createdAt: 'kein Datum' }), TypeError);
});

test('detailsText: kanonisches JSON oder null', () => {
  assert.equal(detailsText(null), null);
  assert.equal(detailsText(undefined), null);
  assert.equal(detailsText({ seq: 3, nummer: 'RE-1' }), '{"nummer":"RE-1","seq":3}');
});

/** Baut eine gültige Kette aus Fake-Zeilen, wie sie aus archive_log kommen. */
function fakeKette(anzahl) {
  const zeilen = [];
  let prev = NULL_HASH;
  for (let seq = 1; seq <= anzahl; seq++) {
    const z = {
      seq, created_at: new Date(T0 + seq * 1000), user_id: seq % 2 ? 'NUTZER' : null,
      action: 'rechnung.festgeschrieben', invoice_id: `INV${seq}`,
      details: detailsText({ nummer: `RE-2026-000${seq}`, seq }), prev_sha256: prev,
    };
    z.sha256 = eintragHash({ prev, seq, createdAt: z.created_at, userId: z.user_id, action: z.action, invoiceId: z.invoice_id, details: z.details });
    prev = z.sha256;
    zeilen.push(z);
  }
  return zeilen;
}

test('ketteNachrechnen: gültige Kette ist ok, leere auch', () => {
  assert.deepEqual(ketteNachrechnen([]), { ok: true, eintraege: 0, fehler: [] });
  const r = ketteNachrechnen(fakeKette(5));
  assert.deepEqual(r, { ok: true, eintraege: 5, fehler: [] });
});

test('ketteNachrechnen: veränderte details werden genau am Eintrag erkannt', () => {
  const zeilen = fakeKette(4);
  zeilen[1].details = detailsText({ nummer: 'RE-2026-9999', seq: 2 });
  const r = ketteNachrechnen(zeilen);
  assert.equal(r.ok, false);
  assert.deepEqual(r.fehler.map((f) => f.seq), [2]);
  assert.match(r.fehler[0].grund, /verändert/);
});

test('ketteNachrechnen: neu berechnete Prüfsumme bricht die Verkettung zum Nachfolger', () => {
  const zeilen = fakeKette(4);
  const z = zeilen[1];
  z.action = 'rechnung.geloescht';
  z.sha256 = eintragHash({ prev: z.prev_sha256, seq: 2, createdAt: z.created_at, userId: z.user_id, action: z.action, invoiceId: z.invoice_id, details: z.details });
  const r = ketteNachrechnen(zeilen);
  assert.equal(r.ok, false);
  assert.deepEqual(r.fehler.map((f) => f.seq), [3]);
  assert.match(r.fehler[0].grund, /Verkettung/);
});

test('ketteNachrechnen: Zeit, Nutzer, Rechnung, prev verändert', () => {
  for (const [feld, wert] of [['created_at', new Date(T0)], ['user_id', 'ANDERER'], ['invoice_id', null], ['seq', 4]]) {
    const zeilen = fakeKette(3);
    zeilen[2][feld] = wert;
    assert.equal(ketteNachrechnen(zeilen).ok, false, feld);
  }
  const zeilen = fakeKette(3);
  zeilen[0].prev_sha256 = 'a'.repeat(64);
  const r = ketteNachrechnen(zeilen);
  assert.deepEqual(r.fehler.map((f) => f.seq), [1, 1]); // Verkettung und eigene Prüfsumme
});

test('ketteNachrechnen: gelöschter Eintrag in der Mitte fällt auf', () => {
  const zeilen = fakeKette(5);
  zeilen.splice(2, 1);
  const r = ketteNachrechnen(zeilen);
  assert.equal(r.ok, false);
  assert.equal(r.eintraege, 4);
  assert.ok(r.fehler.some((f) => f.seq === 4 && /fehlt: Nummer 3/.test(f.grund)));
  assert.ok(r.fehler.some((f) => f.seq === 4 && /Verkettung/.test(f.grund)));
});

// ---------- Festschreiben (ohne Datenbank) ----------

test('nummerAus, dateiname, originalBytes', () => {
  assert.equal(nummerAus({ number: '  RE-2026-0001 ' }), 'RE-2026-0001');
  assert.equal(nummerAus({ number: 17 }), '17');
  assert.equal(nummerAus({ number: '   ' }), null);
  assert.equal(nummerAus({}), null);
  assert.equal(dateiname('RE-2026-0001', 'json'), 'RE-2026-0001.json');
  assert.equal(dateiname('RE/2026 0001', 'json'), 'RE_2026_0001.json');
  assert.equal(dateiname('../../etc/passwd', 'json'), 'etc_passwd.json');
  assert.equal(dateiname('Größe-1', 'pdf'), 'Größe-1.pdf');
  assert.equal(dateiname('', 'json'), 'rechnung.json');
  const data = { b: 1, a: 'ü' };
  assert.deepEqual(originalBytes(data), Buffer.from('{"a":"ü","b":1}', 'utf8'));
});

/** Fake-Verbindung: beantwortet Abfragen der Reihe nach über eine Funktion. */
function fakeConn(antwort) {
  const abfragen = [];
  return {
    abfragen,
    async query(sql, werte) {
      abfragen.push({ sql, werte });
      return antwort(sql, werte);
    },
  };
}

test('festschreiben: ohne Nummer 400 number_missing, ohne Datenbankzugriff', async () => {
  const conn = fakeConn(() => { throw new Error('keine Abfrage erwartet'); });
  await assert.rejects(
    festschreiben(conn, { companyId: 'F', invoiceId: 'I', data: { number: ' ' } }),
    (err) => err.statusCode === 400 && err.code === 'number_missing',
  );
  await assert.rejects(
    festschreiben(conn, { companyId: 'F', invoiceId: 'I', data: { number: 'X'.repeat(65) } }),
    (err) => err.statusCode === 400 && err.code === 'number_too_long',
  );
  assert.equal(conn.abfragen.length, 0);
});

test('festschreiben: doppelte Nummer wird 409 number_taken', async () => {
  const conn = fakeConn((sql) => {
    if (/FROM companies/.test(sql)) return [[{ id: 'F' }]];
    if (/^UPDATE invoices/.test(sql.trim())) {
      const err = new Error("Duplicate entry 'F-RE-1' for key 'uq_invoices_final_number'");
      err.code = 'ER_DUP_ENTRY';
      err.sqlMessage = err.message;
      throw err;
    }
    throw new Error(`unerwartet: ${sql}`);
  });
  await assert.rejects(
    festschreiben(conn, { companyId: 'F', invoiceId: 'I', data: { number: 'RE-1', status: 'erstellt' } }),
    (err) => err.statusCode === 409 && err.code === 'number_taken' && err.extra?.nummer === 'RE-1',
  );
});

test('festschreiben: nicht abgeschlossen oder schon festgeschrieben gibt 409', async () => {
  const conn = fakeConn((sql) => {
    if (/FROM companies/.test(sql)) return [[{ id: 'F' }]];
    if (/^UPDATE invoices/.test(sql.trim())) return [{ affectedRows: 0 }];
    throw new Error(`unerwartet: ${sql}`);
  });
  await assert.rejects(
    festschreiben(conn, { companyId: 'F', invoiceId: 'I', data: { number: 'RE-1' } }),
    (err) => err.statusCode === 409 && err.code === 'not_finalizable',
  );
});

test('festschreiben: schreibt Prüfsumme der kanonischen Bytes', async () => {
  const data = { status: 'erstellt', number: 'FREI-7', date: '2026-12-01', items: [] };
  const conn = fakeConn((sql) => {
    const s = sql.trim();
    if (/FROM companies/.test(s)) return [[{ id: 'F' }]];
    if (s.startsWith('UPDATE invoices')) return [{ affectedRows: 1 }];
    if (s.startsWith('INSERT INTO invoice_documents')) return [{ affectedRows: 1 }];
    if (/FROM archive_log/.test(s)) return [[]];
    if (s.startsWith('INSERT INTO archive_log')) return [{ affectedRows: 1 }];
    // Nummernkreis: freie Nummer passt zu keinem Muster, sollte nicht abfragen
    return [[]];
  });
  const r = await festschreiben(conn, { companyId: 'F', userId: 'U', invoiceId: 'I', data, settings: {}, jetzt: new Date(T0) });
  const bytes = originalBytes(data);
  assert.equal(r.sha256, sha256Hex(bytes));
  assert.equal(r.nummer, 'FREI-7');
  assert.equal(r.nummernkreis, null);
  const upd = conn.abfragen.find((a) => a.sql.trim().startsWith('UPDATE invoices'));
  assert.deepEqual(upd.werte, ['FREI-7', r.sha256, 'I', 'F']);
  const doc = conn.abfragen.find((a) => a.sql.trim().startsWith('INSERT INTO invoice_documents'));
  assert.equal(doc.werte[3], 'FREI-7.json');
  assert.equal(doc.werte[4], bytes.length);
  assert.equal(doc.werte[5], r.sha256);
  assert.deepEqual(doc.werte[6], bytes);
  const log = conn.abfragen.filter((a) => a.sql.trim().startsWith('INSERT INTO archive_log'));
  assert.equal(log.length, 1);
  assert.equal(log[0].werte[4], 'rechnung.festgeschrieben');
  assert.deepEqual(JSON.parse(log[0].werte[6]), { nummer: 'FREI-7', sha256: r.sha256, serie: null, seq: null });
});
