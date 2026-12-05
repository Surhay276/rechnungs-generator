// Zweitdomain app.saldwell.de leitet dauerhaft auf APP_ORIGIN weiter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { weiterleitungsZiel, zweitdomainsAusEnv, STANDARD_ZWEITDOMAINS } from '../lib/zweitdomain.js';

const ORIGIN = 'https://app.saldwell.com';

test('weiterleitungsZiel: nur gelistete Hosts, Pfad und Abfrage bleiben', () => {
  const z = (host, url = '/') => weiterleitungsZiel({ host, url, appOrigin: ORIGIN, zweitdomains: [...STANDARD_ZWEITDOMAINS] });
  assert.equal(z('app.saldwell.de', '/konto/bestaetigen.html?t=abc'), 'https://app.saldwell.com/konto/bestaetigen.html?t=abc');
  assert.equal(z('APP.Saldwell.DE:443'), 'https://app.saldwell.com/');
  assert.equal(z('www.app.saldwell.de', '/x'), 'https://app.saldwell.com/x');
  assert.equal(z('app.saldwell.com'), null);
  assert.equal(z('test.saldwell.com'), null);
  assert.equal(z(undefined), null);
  assert.equal(weiterleitungsZiel({ host: 'app.saldwell.de', url: '/', appOrigin: null, zweitdomains: ['app.saldwell.de'] }), null);
});

test('zweitdomainsAusEnv: Standard, Liste, leer schaltet ab', () => {
  assert.deepEqual(zweitdomainsAusEnv(undefined), ['app.saldwell.de', 'www.app.saldwell.de']);
  assert.deepEqual(zweitdomainsAusEnv(' A.example ,b.example,'), ['a.example', 'b.example']);
  assert.deepEqual(zweitdomainsAusEnv(''), []);
  assert.deepEqual(loadConfig({}).zweitdomains, ['app.saldwell.de', 'www.app.saldwell.de']);
});

test('App: 301 für GET, 308 für POST, eigene Domain unverändert', async () => {
  const app = await buildApp({ logger: false, production: false, appOrigin: ORIGIN });
  await app.ready();
  try {
    const get = await app.inject({ url: '/konto/anmelden.html?weiter=%2F', headers: { host: 'app.saldwell.de' } });
    assert.equal(get.statusCode, 301);
    assert.equal(get.headers.location, 'https://app.saldwell.com/konto/anmelden.html?weiter=%2F');
    const post = await app.inject({ method: 'POST', url: '/api/konto/anmelden', headers: { host: 'app.saldwell.de' }, payload: {} });
    assert.equal(post.statusCode, 308);
    const eigen = await app.inject({ url: '/api/health', headers: { host: 'app.saldwell.com' } });
    assert.equal(eigen.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('App ohne appOrigin leitet nicht weiter', async () => {
  const app = await buildApp({ logger: false, production: false });
  await app.ready();
  try {
    const res = await app.inject({ url: '/api/health', headers: { host: 'app.saldwell.de' } });
    assert.equal(res.statusCode, 200);
  } finally {
    await app.close();
  }
});
