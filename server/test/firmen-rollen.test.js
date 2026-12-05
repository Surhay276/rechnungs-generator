// Rollen und Lese-Sperre (Phase G, Teil 1) ohne Datenbank: request.konto setzt ein Test-Hook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  rollenSperre, requireInhaber, requireSchreiben, rollenPlugin, istAusnahme,
} from '../firmen/rollen.js';
import * as firmen from '../firmen/index.js';
import { rechteFuer } from '../auth/sitzungen.js';
import { firmenName, eigeneAnzahl } from '../firmen/index.js';

const konto = (role) => (role ? { user: { id: 'u', emailVerified: true }, company: { id: 'c', role } } : null);

async function fehlerVon(fn, request) {
  try { await fn(request); return null; } catch (err) { return { status: err.statusCode, code: err.code, message: err.message }; }
}

test('Exporte über server/firmen/index.js', () => {
  for (const name of ['firmenPlugin', 'rollenSperre', 'requireInhaber', 'requireSchreiben', 'rollenPlugin', 'rollenSperreRegistrieren']) {
    assert.equal(typeof firmen[name], 'function', name);
  }
});

test('rechteFuer je Rolle', () => {
  assert.deepEqual(rechteFuer('owner'), { schreiben: true, teamVerwalten: true, exportieren: true });
  assert.deepEqual(rechteFuer('member'), { schreiben: true, teamVerwalten: false, exportieren: true });
  assert.deepEqual(rechteFuer('accountant'), { schreiben: false, teamVerwalten: false, exportieren: true });
  assert.deepEqual(rechteFuer(null), { schreiben: false, teamVerwalten: false, exportieren: false });
});

test('istAusnahme', () => {
  for (const p of ['/api/konto/abmelden', '/api/konto/passwort-neu', '/api/firmen/aktiv', '/api/team/einladung/annehmen', '/api/team/einladung/:token', '/api/intern/zeitplan']) {
    assert.ok(istAusnahme(p), p);
  }
  for (const p of ['/api/firmen', '/api/firmen/aktiv/x', '/api/team/einladungen', '/api/rechnungen/1', '/api/kontoX', '/api/konto']) {
    assert.ok(!istAusnahme(p), p);
  }
});

test('rollenSperre: nur accountant mit schreibender Methode', async () => {
  const anfrage = (role, method, url) => ({ konto: konto(role), method, url, routeOptions: { url: url.split('?')[0] } });
  assert.equal(await fehlerVon(rollenSperre, anfrage('owner', 'PUT', '/api/rechnungen/x')), null);
  assert.equal(await fehlerVon(rollenSperre, anfrage('member', 'DELETE', '/api/kunden/x')), null);
  assert.equal(await fehlerVon(rollenSperre, anfrage(null, 'POST', '/api/rechnungen')), null);
  for (const m of ['GET', 'HEAD', 'OPTIONS']) assert.equal(await fehlerVon(rollenSperre, anfrage('accountant', m, '/api/rechnungen')), null);
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.deepEqual(await fehlerVon(rollenSperre, anfrage('accountant', m, '/api/rechnungen/x?a=1')),
      { status: 403, code: 'read_only', message: 'Als Steuerberater kannst du hier nur lesen.' });
  }
  assert.equal(await fehlerVon(rollenSperre, anfrage('accountant', 'POST', '/api/konto/abmelden')), null);
  assert.equal(await fehlerVon(rollenSperre, anfrage('accountant', 'PUT', '/api/firmen/aktiv')), null);
  assert.equal(await fehlerVon(rollenSperre, anfrage('accountant', 'POST', '/api/team/einladung/annehmen')), null);
  // Eigene Firma anlegen und die Firma verlassen (nur sich selbst) sind erlaubt
  assert.equal(await fehlerVon(rollenSperre, anfrage('accountant', 'POST', '/api/firmen')), null);
  assert.equal((await fehlerVon(rollenSperre, anfrage('accountant', 'PUT', '/api/firmen'))).code, 'read_only');
  const entfernen = (userId) => ({
    konto: konto('accountant'), method: 'DELETE', url: `/api/team/mitglieder/${userId}`,
    routeOptions: { url: '/api/team/mitglieder/:userId' }, params: { userId },
  });
  assert.equal(await fehlerVon(rollenSperre, entfernen('u')), null);
  assert.equal((await fehlerVon(rollenSperre, entfernen('anderer'))).code, 'read_only');
  // Nicht-API (z. B. Konto-Seiten) bleibt unberührt
  assert.equal(await fehlerVon(rollenSperre, anfrage('accountant', 'POST', '/konto/x')), null);
});

test('requireInhaber und requireSchreiben', async () => {
  assert.equal(await fehlerVon(requireInhaber, { konto: konto('owner') }), null);
  assert.equal((await fehlerVon(requireInhaber, { konto: konto('member') })).code, 'owner_only');
  assert.equal((await fehlerVon(requireInhaber, { konto: konto('accountant') })).status, 403);
  assert.equal(await fehlerVon(requireSchreiben, { konto: konto('owner') }), null);
  assert.equal(await fehlerVon(requireSchreiben, { konto: konto('member') }), null);
  assert.equal((await fehlerVon(requireSchreiben, { konto: konto('accountant') })).code, 'read_only');
  assert.equal((await fehlerVon(requireSchreiben, { konto: null })).status, 403);
});

test('rollenPlugin wirkt auf später registrierte, gekapselte Plugins', async (t) => {
  const app = Fastify({ logger: false });
  t.after(() => app.close());
  app.setErrorHandler((err, request, reply) => reply.code(err.statusCode ?? 500).send({ code: err.code }));
  app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => { request.konto = konto(request.headers['x-rolle'] || null); });
  await app.register(rollenPlugin);
  await app.register(async (kind) => {
    kind.put('/api/rechnungen/:id', async () => ({ ok: true }));
    kind.get('/api/rechnungen/:id', async () => ({ ok: true }));
    kind.post('/api/konto/abmelden', async () => ({ ok: true }));
    kind.post('/api/team/einladung/:token', async () => ({ ok: true }));
  });
  const r = (method, url, rolle) => app.inject({ method, url, headers: { 'x-rolle': rolle } });
  assert.equal((await r('PUT', '/api/rechnungen/1', 'accountant')).statusCode, 403);
  assert.equal((await r('PUT', '/api/rechnungen/1', 'accountant')).json().code, 'read_only');
  assert.equal((await r('GET', '/api/rechnungen/1', 'accountant')).statusCode, 200);
  assert.equal((await r('PUT', '/api/rechnungen/1', 'member')).statusCode, 200);
  assert.equal((await r('POST', '/api/konto/abmelden', 'accountant')).statusCode, 200);
  assert.equal((await r('POST', '/api/team/einladung/abc', 'accountant')).statusCode, 200);
  // Kodierte Pfade: maßgeblich ist das Muster der gefundenen Route
  assert.equal((await r('PUT', '/api/rechnungen/%2E%2E%2Fkonto', 'accountant')).statusCode, 403);
});

test('firmenName und eigeneAnzahl', () => {
  assert.equal(firmenName('  A   B '), 'A B');
  assert.equal(firmenName(''), null);
  assert.equal(firmenName(null), null);
  assert.equal(firmenName('x'.repeat(200)), 'x'.repeat(200));
  assert.equal(firmenName('x'.repeat(201)), null);
  assert.equal(eigeneAnzahl([{ role: 'owner' }, { role: 'member' }, { role: 'owner' }]), 2);
});
