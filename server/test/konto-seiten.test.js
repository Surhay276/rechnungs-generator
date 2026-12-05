// Tests für server/konto-seiten.js: Auslieferung von konto/ und Einfügen der Cloud-Brücke
// nur in die vom Server ausgelieferte Gratis-App (web/index.html bleibt unverändert).
// Ohne Datenbank: die App gibt es nur mit Sitzungs-Cookie, ohne geht es zur Anmeldung.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp, CSP } from '../app.js';
import { REPO_ROOT } from '../config.js';
import {
  kontoSeitenPlugin, BRUECKE_ZEILE, SITZUNG_ZEILE, ANMELDUNG, fuegeBrueckeEin, hatSitzungsCookie, zielAnmeldung,
} from '../konto-seiten.js';
import { sicheresZiel } from '../../konto/js/formular.js';

const WEB = join(REPO_ROOT, 'web');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const indexVorher = sha(readFileSync(join(WEB, 'index.html')));
let app;
const COOKIE = { cookie: 'sw_sitzung=test-sitzung' };
const mitSitzung = (url, extra = {}) => app.inject({ url, ...extra, headers: { ...COOKIE, ...(extra.headers ?? {}) } });

before(async () => {
  app = await buildApp({ logger: false, production: false, konto: false });
  await app.register(kontoSeitenPlugin, { kontoRoot: join(REPO_ROOT, 'konto'), webRoot: WEB });
  await app.ready();
});
after(() => app.close());

test('GET / (mit Sitzung) enthält die Skriptzeile der Cloud-Brücke genau einmal vor </head>', async () => {
  const res = await mitSitzung('/');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^text\/html/);
  const html = res.body;
  assert.equal(html.split(BRUECKE_ZEILE).length - 1, 1);
  assert.ok(html.indexOf(BRUECKE_ZEILE) < html.indexOf('</head>'));
  // Rest der Datei unverändert
  const datei = readFileSync(join(WEB, 'index.html'), 'utf8');
  assert.equal(html.replace(`  ${SITZUNG_ZEILE}\n  ${BRUECKE_ZEILE}\n`, ''), datei);
  // Länge passt (keine veraltete content-length der Datei)
  if (res.headers['content-length']) assert.equal(Number(res.headers['content-length']), Buffer.byteLength(html));
  assert.equal(res.headers.etag, undefined);
});

test('auch /index.html und /?rechnung=… bekommen die Brücke', async () => {
  for (const url of ['/index.html', '/?rechnung=abc-123']) {
    const res = await mitSitzung(url);
    assert.equal(res.statusCode, 200, url);
    assert.ok(res.body.includes(BRUECKE_ZEILE), url);
  }
});

test('CSP und Cache-Header bleiben bei der Gratis-App erhalten', async () => {
  const res = await mitSitzung('/');
  assert.equal(res.headers['content-security-policy'], CSP);
  assert.equal(res.headers['cache-control'], 'no-cache');
  assert.equal(res.headers['x-frame-options'], 'DENY');
});

test('andere Dateien bleiben unberührt (404-Seite, JS, CSS, HEAD)', async () => {
  const nf = await app.inject('/gibt-es-nicht.html');
  assert.equal(nf.statusCode, 404);
  assert.ok(!nf.body.includes(BRUECKE_ZEILE));
  const js = await app.inject('/js/boot.js');
  assert.equal(js.statusCode, 200);
  assert.equal(js.body, readFileSync(join(WEB, 'js', 'boot.js'), 'utf8'));
  const kopf = await mitSitzung('/', { method: 'HEAD' });
  assert.equal(kopf.statusCode, 200);
});

test('web/index.html selbst bleibt unverändert und enthält die Zeile nicht', async () => {
  await mitSitzung('/');
  await app.inject('/');
  const datei = readFileSync(join(WEB, 'index.html'));
  assert.equal(sha(datei), indexVorher);
  assert.ok(!datei.toString('utf8').includes('cloud-bruecke'));
});

test('/konto/ liefert die Übersicht mit CSP, ohne Brücke; /konto leitet weiter', async () => {
  const res = await app.inject('/konto/');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^text\/html/);
  assert.equal(res.headers['content-security-policy'], CSP);
  assert.equal(res.headers['cache-control'], 'no-cache');
  assert.ok(res.body.includes('/konto/js/uebersicht.js'));
  assert.ok(!res.body.includes(BRUECKE_ZEILE));
  const umleitung = await app.inject('/konto');
  assert.ok([301, 302, 308].includes(umleitung.statusCode));
  assert.match(umleitung.headers.location, /\/konto\/$/);
});

test('/konto/js/… und CSS werden ausgeliefert, mit ?v= lange gecacht', async () => {
  const js = await app.inject('/konto/js/cloud-bruecke.js');
  assert.equal(js.statusCode, 200);
  assert.match(js.headers['content-type'], /javascript/);
  const css = await app.inject(`/konto/css/bruecke.css?v=${app.kontoAssets.version()}`);
  assert.equal(css.statusCode, 200);
  assert.match(css.headers['cache-control'], /immutable/);
  // Veraltete oder fremde Version: ausliefern, aber nicht lange cachen
  const alt = await app.inject('/konto/css/bruecke.css?v=1');
  assert.equal(alt.statusCode, 200);
  assert.equal(alt.headers['cache-control'], 'no-cache');
  const fehlt = await app.inject('/konto/gibt-es-nicht.js');
  assert.equal(fehlt.statusCode, 404);
});

test('kein Ausbruch aus konto/ (Pfad mit ..)', async () => {
  const res = await app.inject('/konto/..%2fserver%2fconfig.js');
  assert.notEqual(res.statusCode, 200);
  const res2 = await app.inject('/konto/../server/config.js');
  assert.ok(!res2.body.includes('process.env'));
});

test('fuegeBrueckeEin: einmalig, ohne </head> unverändert', () => {
  const html = '<html><head><title>x</title></head><body></body></html>';
  const eins = fuegeBrueckeEin(html);
  assert.equal(fuegeBrueckeEin(eins), eins);
  assert.equal(fuegeBrueckeEin('<p>ohne Kopf</p>'), '<p>ohne Kopf</p>');
});

test('Sitzungs-Cookie: Hinweis vor der Brücke, Vary: Cookie', async () => {
  const res0 = await mitSitzung('/');
  assert.match(String(res0.headers.vary ?? ''), /cookie/i);
  for (const cookie of ['sw_sitzung=abc', 'x=1; __Host-sw_sitzung=abc']) {
    const res = await app.inject({ url: '/', headers: { cookie } });
    assert.equal(res.body.split(SITZUNG_ZEILE).length - 1, 1, cookie);
    assert.ok(res.body.indexOf(SITZUNG_ZEILE) < res.body.indexOf(BRUECKE_ZEILE), cookie);
  }
  // leeres Cookie (nach dem Abmelden) und ähnliche Namen zählen nicht
  for (const cookie of ['sw_sitzung=', 'alt_sw_sitzung=abc', 'sw_sitzung2=abc']) assert.equal(hatSitzungsCookie(cookie), false, cookie);
  assert.equal(hatSitzungsCookie(undefined), false);
});

test('statischer Build bleibt ohne Brücke (build-static kennt konto/ nicht)', () => {
  const skript = readFileSync(join(REPO_ROOT, 'scripts', 'build-static.mjs'), 'utf8');
  assert.ok(!skript.includes('cloud-bruecke'));
  assert.ok(!skript.includes('konto'));
});

// Rechnungen nur noch mit Konto: ohne Sitzung führt jeder Einstieg der App zur Anmeldung

test('ohne Sitzung: / und /index.html leiten zur Anmeldung um (no-store, Vary: Cookie), ohne ?weiter=', async () => {
  for (const method of ['GET', 'HEAD']) {
    for (const url of ['/', '/index.html']) {
      const res = await app.inject({ method, url });
      assert.equal(res.statusCode, 302, `${method} ${url}`);
      assert.equal(res.headers.location, ANMELDUNG, `${method} ${url}`);
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.match(String(res.headers.vary ?? ''), /cookie/i);
      assert.ok(!res.body.includes(BRUECKE_ZEILE));
    }
  }
});

test('ohne Sitzung: Query kommt URL-kodiert als ?weiter= mit und formular.js akzeptiert das Ziel', async () => {
  for (const url of ['/?neu=rechnung', '/?neu=serie', '/?rechnung=abc-123', '/?editor', '/index.html?angebot=x&y=1']) {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 302, url);
    assert.equal(res.headers.location, `${ANMELDUNG}?weiter=${encodeURIComponent(url)}`, url);
    const weiter = new URL(res.headers.location, 'https://saldwell.test').searchParams.get('weiter');
    assert.equal(weiter, url);
    assert.equal(sicheresZiel(weiter), url, url);
  }
});

test('ohne Sitzung: kein offener Redirect, Location bleibt ein eigener Pfad', async () => {
  const boese = [
    '/?weiter=https://boese.example', '/?x=//boese.example', '/?%0d%0aLocation:%20https://boese.example',
    '/?a=\\boese.example', '/index.html?@boese.example',
  ];
  for (const url of boese) {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 302, url);
    const ort = res.headers.location;
    assert.ok(ort.startsWith(`${ANMELDUNG}?weiter=%2F`), `${url} → ${ort}`);
    assert.ok(!/[\r\n]/.test(ort), url);
    const ziel = new URL(ort, 'https://saldwell.test');
    assert.equal(ziel.origin, 'https://saldwell.test', url);
    const weiter = ziel.searchParams.get('weiter');
    assert.equal(weiter, url);
    // Im Browser landet man höchstens auf einem eigenen Pfad
    assert.equal(new URL(sicheresZiel(weiter), 'https://saldwell.test').origin, 'https://saldwell.test', url);
  }
  // Leeres oder ähnliches Cookie zählt nicht als Sitzung
  for (const cookie of ['sw_sitzung=', 'alt_sw_sitzung=abc']) {
    const res = await app.inject({ url: '/', headers: { cookie } });
    assert.equal(res.statusCode, 302, cookie);
  }
});

test('ohne Sitzung: auch kodierte Schreibweisen von /index.html gehen zur Anmeldung', async () => {
  const res = await app.inject('/%69ndex.html');
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, ANMELDUNG);
  const mit = await mitSitzung('/%69ndex.html');
  assert.equal(mit.statusCode, 200);
  assert.ok(mit.body.includes(BRUECKE_ZEILE));
  // mit Datenbank: dort lädt server/auth/index.js keine Sitzung, das Cookie entscheidet (keine Schleife)
  const anfrage = { method: 'GET', url: '/%69ndex.html', headers: { cookie: 'sw_sitzung=x' }, konto: null };
  assert.equal(zielAnmeldung(anfrage, { sitzungGeprueft: true }), null);
});

test('ohne Sitzung öffentlich: Konto-Seiten, Dateien der App und Shared-Module', async () => {
  const seiten = ['/konto/anmelden.html', '/konto/registrieren.html', '/konto/bestaetigen.html',
    '/konto/passwort-vergessen.html', '/konto/passwort-neu.html', '/konto/einladung.html'];
  for (const url of seiten) {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 200, url);
  }
  for (const url of ['/js/boot.js', '/css/style.css', '/shared/money.js', '/version.json', '/konto/js/cloud-bruecke.js']) {
    const res = await app.inject(url);
    assert.notEqual(res.statusCode, 302, url);
  }
  const js = await app.inject('/js/boot.js');
  assert.equal(js.statusCode, 200);
});

test('zielAnmeldung: nur GET/HEAD auf den App-Einstieg, mit Datenbank zählt bei GET die echte Sitzung', () => {
  const anfrage = (method, url, { cookie, konto } = {}) => ({ method, url, headers: cookie ? { cookie } : {}, konto: konto ?? null });
  assert.equal(zielAnmeldung(anfrage('POST', '/')), null);
  assert.equal(zielAnmeldung(anfrage('GET', '/js/app.js')), null);
  assert.equal(zielAnmeldung(anfrage('GET', '/konto/')), null);
  assert.equal(zielAnmeldung(anfrage('GET', '/')), ANMELDUNG);
  // ohne Datenbank: Cookie genügt
  assert.equal(zielAnmeldung(anfrage('GET', '/', { cookie: 'sw_sitzung=x' })), null);
  // mit Datenbank: Cookie allein genügt bei GET nicht (abgelaufen oder unbekannt)
  assert.equal(zielAnmeldung(anfrage('GET', '/', { cookie: 'sw_sitzung=x' }), { sitzungGeprueft: true }), ANMELDUNG);
  assert.equal(zielAnmeldung(anfrage('GET', '/', { konto: { user: { id: 'u1' } } }), { sitzungGeprueft: true }), null);
  // HEAD: Sitzung wird nicht geladen, das Cookie entscheidet
  assert.equal(zielAnmeldung(anfrage('HEAD', '/', { cookie: 'sw_sitzung=x' }), { sitzungGeprueft: true }), null);
  assert.equal(zielAnmeldung(anfrage('HEAD', '/'), { sitzungGeprueft: true }), ANMELDUNG);
});
