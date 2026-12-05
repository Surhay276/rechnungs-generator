// Steuerberater trägt Berater- und Mandantennummer selbst ein (PUT /api/datev/nummern), alle anderen
// Schreibzugriffe bleiben gesperrt. Ohne Datenbank: ein kleiner Ersatz-Pool merkt sich das UPDATE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { rollenPlugin, rollenSperre } from '../firmen/rollen.js';
import { datevPlugin, NUMMERN } from '../datev/index.js';

function ersatzPool(datev = { kontenrahmen: 'SKR04', debitoren: 'kunde', zahlungen: true }) {
  const updates = [];
  let pro = { datev };
  const query = async (sql, params = []) => {
    if (/^SELECT id, name, settings, pro_settings FROM companies/.test(sql)) {
      return [[{ id: params[0], name: 'Firma', settings: null, pro_settings: JSON.stringify(pro) }]];
    }
    if (/^UPDATE companies SET pro_settings/.test(sql)) {
      updates.push(JSON.parse(params[0]));
      pro = { datev: JSON.parse(params[0]) };
      return [{ affectedRows: 1 }];
    }
    return [{ affectedRows: 1 }];
  };
  const conn = { query, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} };
  return { updates, pool: { query, getConnection: async () => conn } };
}

async function baueApp(t, rolle) {
  const { pool, updates } = ersatzPool();
  const app = Fastify({ logger: false });
  t.after(() => app.close());
  app.setErrorHandler((err, request, reply) => reply.code(err.statusCode ?? 500).send({ code: err.code, error: err.message }));
  app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    request.konto = { user: { id: 'U', emailVerified: true }, company: { id: 'C', role: rolle, plan: 'pro' } };
  });
  await app.register(rollenPlugin);
  await app.register(datevPlugin, { pool });
  app.post('/api/rechnungen', async () => ({ ok: true }));
  await app.ready();
  return { app, updates };
}

test('Steuerberater: Berater- und Mandantennummer eintragen, andere Einstellungen bleiben', async (t) => {
  const { app, updates } = await baueApp(t, 'accountant');
  const r = await app.inject({ method: 'PUT', url: '/api/datev/nummern', payload: { beraternummer: 1234567, mandantennummer: 4711 } });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].beraternummer, 1234567);
  assert.equal(updates[0].mandantennummer, 4711);
  assert.equal(updates[0].kontenrahmen, 'SKR04', 'Kontenrahmen unverändert');
  assert.equal(updates[0].zahlungen, true);
  assert.equal(r.json().einstellungen.beraternummer, 1234567);
  assert.equal(r.json().vollstaendig, true);
});

test('Steuerberater: andere Felder über /api/datev/nummern abgelehnt, sonst alles gesperrt', async (t) => {
  const { app, updates } = await baueApp(t, 'accountant');
  const fremd = await app.inject({ method: 'PUT', url: '/api/datev/nummern', payload: { beraternummer: 1234, kontenrahmen: 'SKR03' } });
  assert.equal(fremd.statusCode, 400);
  const leer = await app.inject({ method: 'PUT', url: '/api/datev/nummern', payload: {} });
  assert.equal(leer.statusCode, 400);
  const falsch = await app.inject({ method: 'PUT', url: '/api/datev/nummern', payload: { beraternummer: 12 } });
  assert.equal(falsch.statusCode, 400);
  const alles = await app.inject({ method: 'PUT', url: '/api/datev/einstellungen', payload: { beraternummer: 1234 } });
  assert.equal(alles.statusCode, 403);
  assert.equal(alles.json().code, 'read_only');
  const rechnung = await app.inject({ method: 'POST', url: '/api/rechnungen', payload: {} });
  assert.equal(rechnung.statusCode, 403);
  assert.equal(updates.length, 0, 'nichts gespeichert');
});

test('Inhaber: /api/datev/nummern geht auch, Mandantennummer leeren erlaubt', async (t) => {
  const { app, updates } = await baueApp(t, 'owner');
  const r = await app.inject({ method: 'PUT', url: '/api/datev/nummern', payload: { beraternummer: 1001, mandantennummer: null } });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(updates[0].mandantennummer, null);
});

test('Rollen-Hook: Ausnahme gilt nur für PUT /api/datev/nummern', async () => {
  assert.deepEqual(NUMMERN, ['beraternummer', 'mandantennummer']);
  const anfrage = (method, url) => ({
    konto: { user: { id: 'U' }, company: { id: 'C', role: 'accountant' } }, method, url, routeOptions: { url },
  });
  await rollenSperre(anfrage('PUT', '/api/datev/nummern'));
  for (const [m, u] of [['POST', '/api/datev/nummern'], ['DELETE', '/api/datev/nummern'], ['PUT', '/api/datev/einstellungen']]) {
    await assert.rejects(rollenSperre(anfrage(m, u)), (err) => err.code === 'read_only', `${m} ${u}`);
  }
});
