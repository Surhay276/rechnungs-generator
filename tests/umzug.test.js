// Umzugsseite (umzug/, scripts/build-umzug.mjs): Logik und Format der Sicherung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  leseStand, istLeererEntwurf, zaehle, hatDaten, beschreibe, zuBase64, baueSicherung, sicherungsDateien,
  pruefeAppUrl, registrierenUrl, anmeldenUrl, leseMerker, merkeGesichert, UMZUG_KEY,
  spracheAus, istKontoModus, appOrigin, istKontoAnfrage, uebergabeSicherung, NACHRICHT,
} from '../umzug/js/umzug-logik.js';
import * as empfang from '../konto/js/umzug-empfang-logik.js';
import { STORE_KEY } from '../shared/speicher-schluessel.js';
import { zerlegeSicherung } from '../server/import/sicherung.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function speicher(eintraege = {}) {
  const m = new Map(Object.entries(eintraege));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    m,
  };
}

const leererEntwurf = { id: 'e1', number: 'RE-1', status: 'entwurf', customer: { name: '' }, items: [{ description: '', unitPrice: '' }] };
const erstellt = {
  id: 'r1', number: 'RE-2026-001', status: 'erstellt', date: '2026-11-02', currency: 'EUR',
  customer: { name: 'Muster GmbH' }, items: [{ description: 'Beratung', quantity: '2', unitPrice: '100', taxType: 'S19' }],
  snapshot: { company: { name: 'Ich' }, kleinunternehmer: false, design: null }, lockedAt: Date.UTC(2026, 10, 2),
};
const entwurf = { id: 'r2', number: 'RE-2026-002', status: 'entwurf', customer: { name: 'Beispiel AG' }, items: [] };
const stand = (teil = {}) => ({ settings: { company: { name: '' } }, customers: [], invoices: [leererEntwurf], currentId: 'e1', ...teil });

test('leseStand: nichts, kaputt, falsche Form ergeben null', () => {
  assert.equal(leseStand(speicher()), null);
  assert.equal(leseStand(speicher({ [STORE_KEY]: '{kaputt' })), null);
  assert.equal(leseStand(speicher({ [STORE_KEY]: '{"settings":{}}' })), null);
  assert.equal(leseStand(speicher({ [STORE_KEY]: '[]' })), null);
  assert.equal(leseStand(null), null);
  assert.equal(leseStand({ getItem() { throw new Error('gesperrt'); } }), null);
  const s = stand();
  assert.deepEqual(leseStand(speicher({ [STORE_KEY]: JSON.stringify(s) })), s);
});

test('istLeererEntwurf und hatDaten: frischer Start zählt nicht', () => {
  assert.equal(istLeererEntwurf(leererEntwurf), true);
  assert.equal(istLeererEntwurf(entwurf), false);
  assert.equal(istLeererEntwurf({ ...leererEntwurf, items: [{ description: 'x' }] }), false);
  assert.equal(istLeererEntwurf({ ...leererEntwurf, status: 'erstellt' }), false);
  assert.equal(hatDaten(null), false);
  assert.equal(hatDaten(stand()), false);
  assert.equal(hatDaten(stand({ customers: [{ id: 'k1', name: 'Kunde' }] })), true);
  assert.equal(hatDaten(stand({ settings: { company: { name: 'Meine Firma' } } })), true);
  assert.equal(hatDaten(stand({ invoices: [leererEntwurf, entwurf] })), true);
});

test('zaehle und beschreibe', () => {
  const z = zaehle(stand({ invoices: [leererEntwurf, erstellt, entwurf], customers: [{ name: 'A' }, { name: '' }], settings: { company: { name: 'F' } } }));
  assert.deepEqual(z, { rechnungen: 2, erstellt: 1, entwuerfe: 1, kunden: 1, firma: true });
  assert.equal(beschreibe(z), '2 Rechnungen (1 abgeschlossen, 1 Entwurf) und 1 Kunde sowie deine Firmendaten');
  assert.equal(beschreibe({ rechnungen: 3, erstellt: 3, entwuerfe: 0, kunden: 0, firma: false }), '3 Rechnungen (3 abgeschlossen)');
  assert.equal(beschreibe({ rechnungen: 0, erstellt: 0, entwuerfe: 0, kunden: 0, firma: true }), 'deine Firmendaten');
  assert.doesNotMatch(beschreibe(z), /[–—]/);
});

test('zuBase64 wie Buffer', () => {
  const b = new Uint8Array(70_000).map((_, i) => i % 256);
  assert.equal(zuBase64(b), Buffer.from(b).toString('base64'));
  assert.equal(zuBase64(b.buffer), Buffer.from(b).toString('base64'));
});

test('baueSicherung: Format der App, vom Konto-Import lesbar', () => {
  const s = stand({ invoices: [leererEntwurf, erstellt, entwurf], customers: [{ id: 'k1', name: 'Muster GmbH' }], settings: { company: { name: 'Ich' } } });
  const jetzt = new Date(Date.UTC(2026, 11, 5, 10));
  const original = { id: 'r1', pdf: new Uint8Array([37, 80, 68, 70]), pdfName: 'RE-2026-001.pdf', xml: '<x/>', createdAt: 1 };
  const sicherung = baueSicherung(s, [original], jetzt);
  assert.equal(sicherung.app, 'rechnungs-generator');
  assert.equal(sicherung.format, 1);
  assert.equal(sicherung.exportedAt, '2026-12-05T10:00:00.000Z');
  assert.deepEqual(sicherung.store, s);
  assert.equal(sicherung.originals[0].pdf, 'JVBERg==');
  assert.equal(sicherung.originals[0].xml, '<x/>');
  // genau so, wie „Daten mitbringen“ im Konto es einliest (nach JSON hin und zurück)
  const z = zerlegeSicherung(JSON.parse(JSON.stringify(sicherung)), { jetzt: jetzt.getTime() });
  assert.equal(z.rechnungen.length, 3);
  assert.equal(z.kunden.length, 1);
  assert.equal(z.originale, 1);
  assert.deepEqual(z.fehler, []);
});

test('sicherungsDateien: eine Datei, bei Übergröße Konto-Datei ohne Originale plus Archiv', () => {
  const jetzt = new Date(Date.UTC(2026, 11, 5));
  const sicherung = baueSicherung(stand({ invoices: [erstellt] }), [{ id: 'r1', pdf: new Uint8Array(3000) }], jetzt);
  const eine = sicherungsDateien(sicherung, { jetzt });
  assert.equal(eine.length, 1);
  assert.equal(eine[0].name, 'rechnungen-sicherung-2026-12-05.json');
  assert.deepEqual(JSON.parse(eine[0].text), sicherung);

  const zwei = sicherungsDateien(sicherung, { jetzt, grenze: 1000 });
  assert.deepEqual(zwei.map((d) => [d.name, d.art]), [
    ['rechnungen-sicherung-2026-12-05.json', 'konto'],
    ['rechnungen-originale-2026-12-05.json', 'originale'],
  ]);
  assert.deepEqual(JSON.parse(zwei[0].text).originals, []);
  assert.equal(JSON.parse(zwei[1].text).originals.length, 1);
  zerlegeSicherung(JSON.parse(zwei[0].text));

  // ohne Originale nie teilen, auch über der Grenze
  const ohne = baueSicherung(stand({ invoices: [erstellt] }), [], jetzt);
  assert.equal(sicherungsDateien(ohne, { jetzt, grenze: 10 }).length, 1);
});

test('pruefeAppUrl und Ziele', () => {
  assert.equal(pruefeAppUrl('https://app.saldwell.com/'), 'https://app.saldwell.com');
  assert.equal(pruefeAppUrl(' https://saldwell.com/konto-app// '), 'https://saldwell.com/konto-app');
  assert.equal(pruefeAppUrl('http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
  // Vertrag mit der Website: ?lang=<sprache>&von=umzug
  assert.equal(registrierenUrl('https://app.saldwell.com'), 'https://app.saldwell.com/konto/registrieren.html?lang=de&von=umzug');
  assert.equal(anmeldenUrl('https://app.saldwell.com/', 'tr'), 'https://app.saldwell.com/konto/anmelden.html?lang=tr&von=umzug');
  assert.equal(anmeldenUrl('https://app.saldwell.com/', 'fr'), 'https://app.saldwell.com/konto/anmelden.html?lang=de&von=umzug');
  for (const falsch of ['', 'app.saldwell.com', 'http://app.saldwell.com', 'javascript:alert(1)', 'https://a:b@app.saldwell.com', 'https://app.saldwell.com/?x=1', 'https://app.saldwell.com/#a']) {
    assert.throws(() => pruefeAppUrl(falsch), Error, falsch);
  }
});

test('Merker: schreiben, lesen, kaputt', () => {
  const s = speicher();
  assert.equal(leseMerker(s), null);
  assert.equal(merkeGesichert(s, new Date(Date.UTC(2026, 11, 5))), true);
  assert.deepEqual(leseMerker(s), { gesichertAm: '2026-12-05T00:00:00.000Z' });
  s.setItem(UMZUG_KEY, '{kaputt');
  assert.equal(leseMerker(s), null);
  assert.equal(merkeGesichert({ setItem() { throw new Error('voll'); } }), false);
});

test('Seite: keine Inline-Skripte oder Handler, keine Gedankenstriche, Platzhalter vorhanden', () => {
  const html = readFileSync(join(ROOT, 'umzug', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /__APP_URL__\/konto\/registrieren\.html/);
  for (const datei of ['index.html', 'js/umzug.js', 'js/umzug-logik.js', 'js/sofort.js']) {
    assert.doesNotMatch(readFileSync(join(ROOT, 'umzug', datei), 'utf8'), /[–—]/, datei);
  }
  assert.doesNotMatch(readFileSync(join(ROOT, 'umzug', 'js', 'umzug.js'), 'utf8'), /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('build-umzug.mjs: setzt APP_URL ein und biegt shared-Pfade um', () => {
  const ziel = join(mkdtempSync(join(tmpdir(), 'umzug-')), 'out');
  try {
    const r = spawnSync(process.execPath, ['scripts/build-umzug.mjs', ziel, '--app-url=https://app.saldwell.com/'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const html = readFileSync(join(ziel, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /__APP_URL__/);
    assert.match(html, /href="https:\/\/app\.saldwell\.com\/konto\/registrieren\.html"/);
    assert.match(html, /<meta name="saldwell-app-url" content="https:\/\/app\.saldwell\.com">/);
    assert.equal(readFileSync(join(ziel, 'js', 'sofort.js'), 'utf8'), readFileSync(join(ROOT, 'umzug', 'js', 'sofort.js'), 'utf8'));
    assert.match(readFileSync(join(ziel, 'js', 'umzug-logik.js'), 'utf8'), /from '\.\.\/shared\/speicher-schluessel\.js'/);
    for (const f of ['shared/speicher-schluessel.js', 'fonts/inter-var.woff2', 'css/umzug.css', 'js/umzug.js', 'js/sofort.js']) assert.ok(existsSync(join(ziel, f)), f);
    const ohne = spawnSync(process.execPath, ['scripts/build-umzug.mjs', ziel], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, APP_URL: '' } });
    assert.notEqual(ohne.status, 0);
  } finally {
    rmSync(dirname(ziel), { recursive: true, force: true });
  }
});

// sofort.js ist ein klassisches Skript im <head>: in einer Sandbox mit nachgebautem document,
// localStorage und location ausführen und mit hatDaten(leseStand(...)) abgleichen.
const SOFORT = readFileSync(join(ROOT, 'umzug', 'js', 'sofort.js'), 'utf8');

function sofort({ roh, appUrl = 'https://app.saldwell.com', gesperrt = false } = {}) {
  const klassen = new Set();
  const ziele = [];
  const storage = gesperrt
    ? { getItem() { throw new Error('gesperrt'); } }
    : speicher(roh === undefined ? {} : { [STORE_KEY]: roh });
  const fenster = {
    URL,
    JSON,
    document: {
      documentElement: { classList: { add: (k) => klassen.add(k) } },
      querySelector: (sel) => (sel === 'meta[name="saldwell-app-url"]' && appUrl !== null ? { content: appUrl } : null),
    },
    location: { replace: (u) => ziele.push(u) },
  };
  Object.defineProperty(fenster, 'localStorage', { get() { if (gesperrt) throw new Error('SecurityError'); return storage; } });
  fenster.window = fenster;
  vm.runInNewContext(SOFORT, fenster);
  return { verdeckt: klassen.has('u-pruefen'), ziele, storage };
}

test('sofort.js: gleiche Regel wie hatDaten(leseStand(...)) in umzug-logik.js', () => {
  assert.match(SOFORT, new RegExp(`STORE_KEY = '${STORE_KEY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`));
  const faelle = [
    undefined, '', '{kaputt', 'null', '[]', '1', '"text"', '{"settings":{}}', '{"settings":[],"invoices":[]}',
    JSON.stringify(stand()),
    JSON.stringify(stand({ invoices: [] })),
    JSON.stringify(stand({ invoices: [null, 3, 'x', leererEntwurf] })),
    JSON.stringify(stand({ invoices: [{ ...leererEntwurf, items: [null, {}] }] })),
    JSON.stringify(stand({ invoices: [{ ...leererEntwurf, items: undefined }] })),
    JSON.stringify(stand({ invoices: [{ ...leererEntwurf, items: [{ description: '  ' }] }] })),
    JSON.stringify(stand({ invoices: [{ ...leererEntwurf, items: [{ description: 'x' }] }] })),
    JSON.stringify(stand({ invoices: [{ ...leererEntwurf, items: [{ unitPrice: 0 }] }] })),
    JSON.stringify(stand({ invoices: [{ ...leererEntwurf, customer: { name: 'K' } }] })),
    JSON.stringify(stand({ invoices: [{ ...leererEntwurf, customer: null }] })),
    JSON.stringify(stand({ invoices: [{ ...leererEntwurf, status: 'erstellt' }] })),
    JSON.stringify(stand({ invoices: [leererEntwurf, entwurf] })),
    JSON.stringify(stand({ invoices: [erstellt] })),
    JSON.stringify(stand({ customers: [{ name: ' ' }, null, 'Kunde'] })),
    JSON.stringify(stand({ customers: [{ name: 'Kunde' }] })),
    JSON.stringify(stand({ customers: { name: 'Kunde' } })),
    JSON.stringify(stand({ settings: { company: { name: 'Meine Firma' } } })),
    JSON.stringify(stand({ settings: { company: null } })),
    JSON.stringify(stand({ settings: {} })),
  ];
  for (const roh of faelle) {
    const { verdeckt, ziele, storage } = sofort({ roh });
    const erwartet = hatDaten(leseStand(storage));
    assert.equal(verdeckt, true, String(roh));
    assert.deepEqual(ziele, erwartet ? [] : [registrierenUrl('https://app.saldwell.com')], String(roh));
  }
});

test('sofort.js: Ziel wie registrierenUrl, falsche Adresse oder gesperrter Speicher zeigen die Seite', () => {
  for (const appUrl of ['https://app.saldwell.com', 'https://app.saldwell.com/', 'https://x.de/pfad//', 'http://localhost:3000']) {
    assert.deepEqual(sofort({ appUrl }).ziele, [registrierenUrl(appUrl)], appUrl);
  }
  for (const appUrl of ['__APP_URL__', '', null, 'http://app.saldwell.com', 'https://a:b@x.de', 'https://x.de/?a=1', 'https://x.de/#a']) {
    assert.throws(() => registrierenUrl(appUrl ?? ''));
    const r = sofort({ appUrl });
    assert.equal(r.verdeckt, false, String(appUrl));
    assert.deepEqual(r.ziele, [], String(appUrl));
  }
  const gesperrt = sofort({ gesperrt: true });
  assert.equal(gesperrt.verdeckt, false);
  assert.deepEqual(gesperrt.ziele, []);
});

test('Umzugsseite: sofort.js als klassisches Skript vor dem Stylesheet, nach der App-Adresse', () => {
  const html = readFileSync(join(ROOT, 'umzug', 'index.html'), 'utf8');
  const kopf = html.slice(0, html.indexOf('</head>'));
  const tag = kopf.match(/<script[^>]*src="js\/sofort\.js"[^>]*><\/script>/)?.[0];
  assert.ok(tag, 'sofort.js fehlt im <head>');
  assert.doesNotMatch(tag, /type=|defer|async/);
  assert.ok(kopf.indexOf('name="saldwell-app-url"') < kopf.indexOf(tag));
  assert.ok(kopf.indexOf(tag) < kopf.indexOf('css/umzug.css'));
  assert.doesNotMatch(SOFORT, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
  const css = readFileSync(join(ROOT, 'umzug', 'css', 'umzug.css'), 'utf8');
  assert.match(css, /html\.u-pruefen body \{ visibility: hidden; \}/);
  assert.match(css, /prefers-color-scheme: dark/);
  assert.match(readFileSync(join(ROOT, 'umzug', 'js', 'umzug.js'), 'utf8'), /classList\.remove\('u-pruefen'\)/);
});

test('spracheAus: ?lang= vor Browser, sonst de', () => {
  assert.equal(spracheAus('?lang=en', 'tr-TR'), 'en');
  assert.equal(spracheAus('?lang=xx', 'tr-TR'), 'tr');
  assert.equal(spracheAus('', 'fr-FR'), 'de');
  assert.equal(spracheAus(undefined, undefined), 'de');
});

test('Übergabe ans Konto: gleiche Nachrichten auf beiden Seiten, strenge Prüfung von Origin und Fenster', () => {
  assert.deepEqual({ ...NACHRICHT }, { ...empfang.NACHRICHT });
  assert.equal(istKontoModus('?an=konto'), true);
  assert.equal(istKontoModus('?an=x'), false);
  assert.equal(appOrigin('https://app.saldwell.com/'), 'https://app.saldwell.com');
  const opener = {};
  const ok = { origin: 'https://app.saldwell.com', source: opener, data: { typ: NACHRICHT.anfrage } };
  assert.equal(istKontoAnfrage(ok, { origin: 'https://app.saldwell.com', opener }), true);
  assert.equal(istKontoAnfrage({ ...ok, origin: 'https://boese.example' }, { origin: 'https://app.saldwell.com', opener }), false);
  assert.equal(istKontoAnfrage({ ...ok, source: {} }, { origin: 'https://app.saldwell.com', opener }), false);
  assert.equal(istKontoAnfrage({ ...ok, data: { typ: NACHRICHT.sicherung } }, { origin: 'https://app.saldwell.com', opener }), false);
  assert.equal(istKontoAnfrage(ok, { origin: 'https://app.saldwell.com', opener: null }), false);

  // Konto-Seite: nur von saldwell.com und nur aus dem geöffneten Fenster
  assert.equal(empfang.UMZUG_ORIGIN, new URL(empfang.UMZUG_URL).origin);
  const fenster = {};
  const sicherung = uebergabeSicherung(stand({ invoices: [erstellt] }), new Date('2026-12-01T00:00:00Z'));
  assert.deepEqual(sicherung.originals, []);
  const nachricht = { origin: 'https://saldwell.com', source: fenster, data: { typ: NACHRICHT.sicherung, sicherung } };
  assert.equal(empfang.pruefeNachricht(nachricht, fenster).sicherung, sicherung);
  assert.equal(empfang.pruefeNachricht({ ...nachricht, origin: 'https://www.saldwell.com.boese.example' }, fenster), null);
  assert.equal(empfang.pruefeNachricht({ ...nachricht, source: {} }, fenster), null);
  assert.equal(empfang.pruefeNachricht({ ...nachricht, data: { typ: NACHRICHT.sicherung, sicherung: { app: 'x' } } }, fenster), null);
  assert.deepEqual(empfang.pruefeNachricht({ ...nachricht, data: { typ: NACHRICHT.bereit } }, fenster), { typ: NACHRICHT.bereit });
  assert.equal(empfang.pruefeNachricht({ ...nachricht, data: 'text' }, fenster), null);
  // Die übergebene Sicherung liest das Konto wie eine Datei
  const teile = zerlegeSicherung(sicherung);
  assert.equal(teile.rechnungen.length, 1);
});

test('sofort.js: vom Konto geöffnet (?an=konto) keine Weiterleitung, Sprache aus ?lang=', () => {
  const lauf = (search, language) => {
    const ziele = [];
    const fenster = {
      URL, JSON,
      document: { documentElement: { classList: { add() {} } }, querySelector: () => ({ content: 'https://app.saldwell.com' }) },
      location: { search, replace: (u) => ziele.push(u) },
      navigator: { language },
      localStorage: speicher({}),
    };
    fenster.window = fenster;
    vm.runInNewContext(SOFORT, fenster);
    return ziele;
  };
  assert.deepEqual(lauf('?an=konto', 'de'), []);
  assert.deepEqual(lauf('?lang=en', 'de'), ['https://app.saldwell.com/konto/registrieren.html?lang=en&von=umzug']);
  assert.deepEqual(lauf('', 'tr-TR'), ['https://app.saldwell.com/konto/registrieren.html?lang=tr&von=umzug']);
});
