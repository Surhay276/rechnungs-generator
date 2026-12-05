// Betriebs-Endpunkte (server/betrieb/routen.js) ohne Datenbank: Token, Status, Abholen der neuesten Sicherung.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { betriebRouten } from '../betrieb/routen.js';

const TOKEN = 'b'.repeat(40);
const auth = { authorization: `Bearer ${TOKEN}` };
const ordner = mkdtempSync(join(tmpdir(), 'betrieb-routen-'));
after(() => rmSync(ordner, { recursive: true, force: true }));

// Dateiname wie in sicherung.js: saldwell-JJJJMMTT-HHMMSS.sql.gz.enc (UTC)
const name = (d) => `saldwell-${d.toISOString().slice(0, 19).replace(/-/g, '').replace(/:/g, '').replace('T', '-')}.sql.gz.enc`;

async function app(opts = {}) {
  const a = Fastify();
  await a.register(betriebRouten, { token: TOKEN, ordner, version: '1.2.3', ...opts });
  return a;
}

test('ohne oder mit falschem Token: 404, auch bei zu kurzem Token', async () => {
  const a = await app();
  for (const url of ['/api/intern/betrieb/status', '/api/intern/betrieb/sicherung']) {
    assert.equal((await a.inject({ url })).statusCode, 404);
    assert.equal((await a.inject({ url, headers: { authorization: `Bearer ${'x'.repeat(40)}` } })).statusCode, 404);
  }
  const kurz = await app({ token: 'kurz' });
  assert.equal((await kurz.inject({ url: '/api/intern/betrieb/status', headers: { authorization: 'Bearer kurz' } })).statusCode, 404);
});

test('keine Sicherung: 503, ohne Schlüssel aber 200; Download 404', async () => {
  const a = await app();
  const r = await a.inject({ url: '/api/intern/betrieb/status', headers: auth });
  assert.equal(r.statusCode, 503);
  assert.deepEqual(r.json(), { status: 'error', version: '1.2.3', db: 'not-configured', sicherung: null, sicherungAktuell: false });
  const ohne = await app({ sicherungErwartet: false });
  assert.equal((await ohne.inject({ url: '/api/intern/betrieb/status', headers: auth })).statusCode, 200);
  assert.equal((await a.inject({ url: '/api/intern/betrieb/sicherung', headers: auth })).statusCode, 404);
});

test('alte Sicherung: 503, sicherungAktuell false', async () => {
  writeFileSync(join(ordner, name(new Date(Date.now() - 30 * 3_600_000))), 'SALDSICH1alt');
  const r = await (await app()).inject({ url: '/api/intern/betrieb/status', headers: auth });
  assert.equal(r.statusCode, 503);
  assert.equal(r.json().sicherungAktuell, false);
  assert.ok(r.json().sicherung.alterStunden >= 29);
});

test('aktuelle Sicherung: Status 200 und Download der neuesten Datei', async () => {
  const zeit = new Date(Date.now() - 2 * 3_600_000);
  zeit.setUTCMilliseconds(0);
  const inhalt = Buffer.concat([Buffer.from('SALDSICH1'), Buffer.from([0, 1, 2, 255])]);
  writeFileSync(join(ordner, name(zeit)), inhalt);
  writeFileSync(join(ordner, 'fremd.txt'), 'nicht mitnehmen');
  const a = await app({ db: { ping: async () => 1 } });
  const s = await a.inject({ url: '/api/intern/betrieb/status', headers: auth });
  assert.equal(s.statusCode, 200);
  const j = s.json();
  assert.equal(j.status, 'ok');
  assert.equal(j.db, 'ok');
  assert.equal(j.sicherungAktuell, true);
  assert.equal(j.sicherung.zeit, zeit.toISOString());
  assert.equal(j.sicherung.groesse, inhalt.length);

  const d = await a.inject({ url: '/api/intern/betrieb/sicherung', headers: auth });
  assert.equal(d.statusCode, 200);
  assert.equal(d.headers['content-type'], 'application/octet-stream');
  assert.equal(d.headers['content-disposition'], `attachment; filename="${name(zeit)}"`);
  assert.equal(d.headers['x-sicherung-zeit'], zeit.toISOString());
  assert.deepEqual(d.rawPayload, inhalt);
});

test('Datenbank nicht erreichbar: 503', async () => {
  const a = await app({ db: { ping: async () => { throw new Error('weg'); } } });
  a.log.error = () => {};
  const r = await a.inject({ url: '/api/intern/betrieb/status', headers: auth });
  assert.equal(r.statusCode, 503);
  assert.equal(r.json().db, 'unavailable');
});
