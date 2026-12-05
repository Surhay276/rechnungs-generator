// Seite „Cloud-Backup“ (konto/cloud.html): statische Prüfungen wie die anderen *-oberflaeche-Tests
// (CSP, keine Inline-Skripte, Navigation-Gerüst, Verweise) und Tests der reinen Logik in konto/js/cloud-logik.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { GRENZEN } from '../daten/grenze.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const HTML = lies(join(KONTO, 'cloud.html'));
const JS = lies(join(KONTO, 'js', 'cloud.js'));
const LOGIK_JS = lies(join(KONTO, 'js', 'cloud-logik.js'));
const CSS = lies(join(KONTO, 'css', 'cloud.css'));
const L = await import('../../konto/js/cloud-logik.js');
const { IKONEN } = await import('../../konto/js/ikonen.js');
const cspMeta = (html) => html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;
const anzahl = (text, teil) => text.split(teil).length - 1;

function sichtbareTexte(html) {
  const ohne = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content)="([^"]*)"/gi)].map((m) => m[1]);
  return [ohne.replace(/<[^>]*>/g, ' '), ...attribute].join('\n');
}

function dateiZu(url) {
  const pfad = url.split(/[?#]/)[0];
  if (pfad.startsWith('/konto/')) return join(KONTO, pfad.slice('/konto/'.length));
  return join(WEB, pfad.replace(/^\//, ''));
}

// ---------- statisch ----------
test('cloud.html: CSP wie web/index.html, Grundgerüst, nur leere Modul-Skripte im head', () => {
  assert.equal(cspMeta(HTML), cspMeta(lies(join(WEB, 'index.html'))));
  assert.match(HTML, /<html lang="de">/);
  assert.match(HTML, /<meta name="robots" content="noindex">/);
  assert.match(HTML, /<title>Cloud-Backup · Saldwell<\/title>/);
  const skripte = [...HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1]));
  assert.deepEqual(skripte.map((m) => m[1].match(/\ssrc="([^"]+)"/)?.[1]),
    ['/konto/js/ikonen.js', '/konto/js/cloud.js', '/konto/js/firmenwahl.js', '/konto/js/navigation.js']);
  for (const m of skripte) {
    assert.match(m[1], /type="module"/);
    assert.equal(m[2].trim(), '', 'kein Inline-Skript');
  }
  assert.ok(HTML.lastIndexOf('<script') < HTML.indexOf('</head>'));
  assert.equal(HTML.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null, 'keine Inline-Event-Handler');
  assert.doesNotMatch(HTML, /javascript:/i);
  assert.doesNotMatch(HTML, /\sstyle="/i);
});

test('cloud.html: Navigation-Gerüst wie die anderen Konto-Seiten', () => {
  const kopfEnde = HTML.indexOf('</head>');
  const STIL = '<link rel="stylesheet" href="/konto/css/navigation.css">';
  const SKRIPT = '<script type="module" src="/konto/js/navigation.js"></script>';
  assert.equal(anzahl(HTML, STIL), 1);
  assert.equal(anzahl(HTML, SKRIPT), 1);
  assert.ok(HTML.indexOf(STIL) < kopfEnde && HTML.indexOf(SKRIPT) < kopfEnde);
  assert.ok(HTML.indexOf('/konto/css/konto.css') < HTML.indexOf(STIL), 'nach konto.css');
  assert.match(HTML, /<body class="k-seite k-seite--nav">/);
  assert.match(HTML, /<\/header>\s*<nav class="k-nav" id="k-nav" aria-label="Bereiche"><\/nav>/);
  assert.match(HTML, /id="email"/);
  const kopf = HTML.slice(HTML.indexOf('<header class="k-kopf">'), HTML.indexOf('</header>'));
  assert.match(kopf, /class="[^"]*k-thema-knopf k-kopf-thema" data-thema-knopf aria-label="Dunkles Design einschalten"/);
  for (const recht of ['datenschutz', 'nutzungsbedingungen', 'impressum']) assert.match(HTML, new RegExp(`href="https://saldwell\\.com/${recht}\\.html"`));
});

test('cloud.html: Verweise und Imports existieren, IDs eindeutig und vollständig', () => {
  const verweise = [
    ...[...HTML.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]),
    ...[...HTML.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload|icon|apple-touch-icon)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1]),
  ];
  for (const soll of ['/konto/css/konto.css', '/konto/css/bewegung.css', '/konto/css/cloud.css']) assert.ok(verweise.includes(soll), soll);
  for (const url of verweise) {
    assert.doesNotMatch(url, /^(?:https?:)?\/\//);
    assert.ok(existsSync(dateiZu(url)), `${url} fehlt`);
  }
  for (const [name, text] of [['cloud.js', JS], ['cloud-logik.js', LOGIK_JS]]) {
    for (const m of text.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) assert.ok(existsSync(join(KONTO, 'js', m[1])), `${name}: ${m[1]}`);
  }
  const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'doppelte IDs');
  const set = new Set(ids);
  const feste = [...JS.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]);
  assert.ok(feste.length > 10);
  for (const id of feste) assert.ok(set.has(id), `#${id} fehlt`);
});

test('cloud.html: Inhalt (Kopf mit einer Zeile, Nutzung mit Balken, Liste), Skelett schon im HTML', () => {
  assert.match(HTML, /<h1 class="k-titel">Cloud-Backup<\/h1>/);
  assert.match(HTML, /id="nutzung-balken" role="progressbar"[^>]*aria-valuemin="0"/);
  assert.match(HTML, /<h2 class="k-kartentitel" id="liste-titel">Gesicherte Rechnungen<\/h2>/);
  // Keine Erklärkarte mehr: das Wichtigste steht in der einen Zeile unter dem Titel
  assert.doesNotMatch(HTML, /So funktioniert es/);
  assert.match(HTML, /<p class="k-unter">Jede abgeschlossene Rechnung wird automatisch und unveränderbar gesichert\.<\/p>/);
  // Gesamtzahl steht nur einmal (über der Liste), nicht zusätzlich in der Nutzung
  assert.doesNotMatch(HTML, /id="nutzung-gesamt"/);
  // Platzhalter im ersten Bild, keine eigene Ladeseite, die danach ausgetauscht wird
  assert.equal(anzahl(HTML, 'class="c-skelett-reihe"'), 3);
  assert.match(HTML, /id="nutzung-titel"><span class="skelett-zeile/);
  assert.match(HTML, /<main class="k-haupt k-haupt--breit" id="inhalt" aria-busy="true">/);
  assert.doesNotMatch(HTML, /id="bereiche" hidden/);
  // Upgrade-Hinweis ist anfangs aus und zeigt auf die Preise
  assert.match(HTML, /<p class="c-upgrade" id="nutzung-upgrade" hidden>/);
  assert.match(HTML, /href="\/konto\/abo\.html"/);
  // Symbole nur aus ikonen.js
  for (const m of HTML.matchAll(/data-ikon="([^"]+)"/g)) assert.ok(IKONEN[m[1]], `Symbol ${m[1]} fehlt in ikonen.js`);
  for (const m of JS.matchAll(/\bikon\('([^']+)'\)/g)) assert.ok(IKONEN[m[1]], `Symbol ${m[1]} fehlt in ikonen.js`);
});

test('cloud: Texte deutsch ohne Gedankenstriche, DOM nur über textContent, API über api.js', () => {
  for (const [name, text] of [['cloud.html', sichtbareTexte(HTML)], ['cloud.js', JS], ['cloud-logik.js', LOGIK_JS], ['cloud.css', CSS]]) {
    assert.doesNotMatch(text, /[–—]/, `${name}: Gedankenstrich`);
  }
  for (const text of [JS, LOGIK_JS]) {
    assert.doesNotMatch(text, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|\beval\(|new Function/);
    assert.doesNotMatch(text, /\bfetch\(/);
  }
  assert.match(JS, /import \{ api, ApiFehler \} from '\.\/api\.js'/);
  assert.doesNotMatch(LOGIK_JS, /\bdocument\b|\bwindow\b/, 'Logik ohne DOM');
  // Nur lesend: keine schreibenden Aufrufe
  assert.doesNotMatch(JS, /api\('(?:POST|PUT|PATCH|DELETE)'/);
  assert.match(JS, /import \{ zurAnmeldung as geheZurAnmeldung \} from '\.\/anmelde-weg\.js'/, 'Rücksprung mit Query über anmelde-weg.js');
});

test('cloud.css: keine festen Farben, Tokens aus konto.css', () => {
  assert.doesNotMatch(CSS.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,8}\b|rgb\(/i);
});

// ---------- Logik ----------
const D = (backup, naechsterReset = '2027-01-01') => ({ backup, naechsterReset });

test('nutzungKarte: normal (2 von 3), kein Upgrade unter 80 %', () => {
  const n = L.nutzungKarte(D({ plan: 'free', erstellt: 2, grenze: 3, verbleibend: 1, gesichert: 14 }));
  assert.equal(n.titel, '2 von 3 diesen Monat gesichert');
  assert.equal(n.zeile, 'Noch 1 frei bis 01.01.2027.');
  assert.equal(n.prozent, 67);
  assert.equal(n.voll, false);
  assert.equal(n.tarif, 'Free');
  assert.equal(n.hinweis, null);
});

test('nutzungKarte: voll mit ruhigem Hinweis auf die Preise, Steuerberatung ohne Tarif-Hinweis', () => {
  const n = L.nutzungKarte(D({ plan: 'free', erstellt: 3, grenze: 3, verbleibend: 0, gesichert: 1 }));
  assert.equal(n.voll, true);
  assert.equal(n.prozent, 100);
  assert.equal(n.zeile, 'Diesen Monat voll. Gesicherte Rechnungen bleiben erhalten. Ab 01.01.2027 geht es weiter.');
  assert.deepEqual(n.hinweis, { text: 'Mit Plus sicherst du bis zu 200 Rechnungen im Monat.', link: 'Preise ansehen', href: '/konto/abo.html?plan=plus' });
  assert.equal(L.nutzungKarte(D({ plan: 'free', erstellt: 3, grenze: 3 }), { nurLesen: true }).hinweis, null);
});

test('nutzungKarte: Upgrade erst ab 80 %, Pro nie, Grenzen aus tarife.js passen zum Server', () => {
  assert.equal(L.nutzungKarte(D({ plan: 'plus', erstellt: 159, grenze: 200 })).hinweis, null);
  assert.match(L.nutzungKarte(D({ plan: 'plus', erstellt: 160, grenze: 200 })).hinweis.text, /Mit Pro sicherst du bis zu 800/);
  assert.equal(L.nutzungKarte(D({ plan: 'pro', erstellt: 800, grenze: 800 })).hinweis, null);
  // ohne Antwort: Free-Grenze aus tarife.js, keine Fehler
  const leer = L.nutzungKarte({});
  assert.equal(leer.titel, `0 von ${GRENZEN.free.rechnungenMonat} diesen Monat gesichert`);
});

test('gesicherteRechnungen: nur abgeschlossene, neueste zuerst, Editor-Adresse wie rechnungen-logik.js', async () => {
  const R = await import('../../konto/js/rechnungen-logik.js');
  const liste = L.gesicherteRechnungen({ rechnungen: [
    { clientId: 'a', number: 'RE-1', status: 'erstellt', issueDate: '2026-10-01', customerName: 'Alt GmbH', totalGrossCents: 100, currency: 'EUR', finalizedAt: '2026-10-01T10:00:00.000Z' },
    { clientId: 'e', number: 'E-9', status: 'entwurf', issueDate: '2026-12-01', customerName: 'Entwurf', totalGrossCents: 5, currency: 'EUR' },
    { clientId: 'b c', number: 'RE-2', status: 'erstellt', issueDate: '2026-11-30', customerName: '', totalGrossCents: 11900, currency: 'USD', finalizedAt: '2026-12-02T10:00:00.000Z' },
  ] });
  assert.deepEqual(liste.map((r) => r.clientId), ['b c', 'a']);
  assert.deepEqual(liste[0], { clientId: 'b c', nummer: 'RE-2', kunde: 'Ohne Kunde', datum: '30.11.2026', betragCents: 11900, waehrung: 'USD', href: '/?rechnung=b%20c' });
  assert.equal(liste[1].href, R.PFADE.editor('a'));
  assert.deepEqual(L.gesicherteRechnungen(null), []);
  assert.equal(L.anzahlText(1), '1 Rechnung');
  assert.equal(L.anzahlText(1200), '1.200 Rechnungen');
});
