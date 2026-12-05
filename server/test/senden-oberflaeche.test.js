// Seite „Rechnung senden“ (konto/senden.html, konto/js/senden.js, konto/js/senden-logik.js):
// statische Prüfungen der Seite und Tests der reinen Logik; dazu die Einstiege (Rechnungsliste, Übersicht).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import * as S from '../../konto/js/senden-logik.js';
import { naechsteSchritte, ungesendeteRechnung } from '../../konto/js/dashboard-logik.js';

const KONTO = join(REPO_ROOT, 'konto');
const lies = (...teile) => readFileSync(join(...teile), 'utf8');
const HTML = lies(KONTO, 'senden.html');
const JS = lies(KONTO, 'js', 'senden.js');
const LOGIK = lies(KONTO, 'js', 'senden-logik.js');
const CSS = lies(KONTO, 'css', 'senden.css');
const cspMeta = (html) => html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;

test('senden.html: gleiche CSP wie rechnungen.html, keine Inline-Skripte oder Handler', () => {
  assert.equal(cspMeta(HTML), cspMeta(lies(KONTO, 'rechnungen.html')));
  for (const m of HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(m[1], /\ssrc="/, 'nur Skripte mit src');
    assert.equal(m[2].trim(), '');
  }
  assert.doesNotMatch(HTML, /\son[a-z]+="/i);
  assert.doesNotMatch(HTML, /style="/);
});

test('senden.html: eingeloggte Seite mit Navigation, Firmenwahl und eigenem Stil', () => {
  assert.match(HTML, /<body class="k-seite k-seite--nav">/);
  assert.match(HTML, /<\/header>\s*<nav class="k-nav" id="k-nav" aria-label="Bereiche"><\/nav>/);
  for (const datei of ['css/konto.css', 'css/rechnungen.css', 'css/senden.css', 'css/navigation.css', 'js/senden.js', 'js/navigation.js', 'js/firmenwahl.js', 'js/ikonen.js']) {
    assert.ok(HTML.includes(`/konto/${datei}"`), datei);
    assert.ok(existsSync(join(KONTO, datei)), datei);
  }
  assert.ok(HTML.indexOf('/konto/css/senden.css') < HTML.indexOf('/konto/css/navigation.css'));
});

test('senden.html: Kopf mit Zurück, Felder wie bisher, Platz für Vorlagen direkt über der Nachricht', () => {
  assert.match(HTML, /<a class="s-zurueck" id="zurueck" href="\/konto\/rechnungen\.html" aria-label="Zurück"/);
  assert.match(HTML, /<h1 class="k-titel" id="titel">Rechnung senden<\/h1>\s*<p class="s-unter" id="unter"><\/p>/);
  for (const id of ['senden-an', 'senden-betreff', 'senden-nachricht']) assert.match(HTML, new RegExp(`for="${id}"`), id);
  assert.match(HTML, /id="senden-an" type="email"[^>]*required/);
  assert.match(HTML, /<div id="s-vorlagen" class="s-vorlagen"><\/div>\s*<div class="k-feld">\s*<label class="k-label" for="senden-nachricht">/);
  assert.match(HTML, /<details class="r-weitere" id="senden-mehr">[\s\S]*?name="anhang" value="pdf" id="anhang-pdf" checked[\s\S]*?id="senden-kopie"[\s\S]*?<\/details>/);
  for (const a of ['pdf', 'xml', 'beide']) assert.match(HTML, new RegExp(`name="anhang" value="${a}"`));
  assert.match(HTML, /id="anhang-liste"/);
  assert.match(HTML, /id="ampel"[^>]*aria-live="polite"/);
  // Senden: schreibend (Steuerberater), Hauptaktion (kein runder Knopf „Neue Rechnung“ darüber), Symbol aus ikonen.js
  assert.match(HTML, /<button type="submit" class="k-knopf s-senden" id="senden-knopf" data-schreibt data-hauptaktion disabled>\s*<span class="k-ikon-platz" data-ikon="send"><\/span>/);
  assert.match(HTML, /<div id="fehler" hidden><\/div>/);
});

test('senden.js: alle IDs gibt es im HTML (jede einmal), DOM nur über textContent, API über api.js', () => {
  const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'doppelte IDs');
  for (const id of new Set([...JS.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]))) assert.ok(ids.includes(id), `#${id} fehlt`);
  for (const [name, t] of [['senden.js', JS], ['senden-logik.js', LOGIK]]) {
    assert.doesNotMatch(t, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, name);
    assert.doesNotMatch(t, /\bfetch\(/, name);
    assert.doesNotMatch(t, /'\/api\//, `${name}: API-Pfade gehören in rechnungen-logik.js`);
    for (const m of t.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) assert.doesNotMatch(m[2], /[–—]/, `${name}: "${m[2]}"`);
  }
  assert.doesNotMatch(HTML.replace(/<!--[\s\S]*?-->/g, ''), /[–—]/);
  assert.doesNotMatch(CSS, /[–—]/);
  assert.match(JS, /import \{ api \} from '\.\/api\.js'/);
  assert.match(JS, /api\('POST', PFADE\.versand\(r\.clientId\), koerper\)/);
  assert.match(JS, /PFADE\.vorlage\(adresse\.id\)/);
  assert.match(JS, /PFADE\.ampel\(adresse\.id\)/);
});

test('senden.js: Vorlagen-Modul optional, Erfolg merkt den Hinweis und geht zurück', () => {
  assert.match(JS, /try \{\s*const m = await import\('\.\/nachrichtenvorlagen\.js'\);\s*m\.bindeVorlagen\(\$\('s-vorlagen'\), \{/);
  for (const w of ['nummer', 'kunde', 'betrag', 'faellig', 'firma']) assert.match(JS, new RegExp(`\\b${w}: `), w);
  assert.match(JS, /\} catch \{ \/\* ohne Vorlagen/);
  assert.match(JS, /merkeHinweis\(sitzung\(\), `Gesendet an \$\{koerper\.an\}\.`\);\s*location\.assign\(adresse\.zurueck\);/);
  assert.match(JS, /fehlerArt\(err\)/);
  assert.match(JS, /ampelAusFehler\(err\.daten\)/);
});

test('senden.css: Handy mit festem Knopf über der Tab-Leiste, Desktop als zentrierte Spalte', () => {
  assert.match(CSS, /\.s-haupt \{ max-width: calc\(680px \+ 2 \* var\(--rand\)\)/);
  assert.match(CSS, /bottom: calc\(var\(--k-tab-hoehe\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(CSS, /\.s-senden \{ flex: 1 1 auto; min-height: 48px;/);
  assert.match(CSS, /\.s-zurueck \{[^}]*width: 44px; height: 44px;/);
});

test('sendenUrl und rueckZiel: nur eigene Konto-Pfade, Standard ist die Rechnungsliste', () => {
  assert.equal(S.sendenUrl('a/b'), '/konto/senden.html?id=a%2Fb');
  assert.equal(S.sendenUrl('r1', '/konto/rechnungen.html'), '/konto/senden.html?id=r1');
  assert.equal(S.sendenUrl('r1', '/konto/rechnungen.html?filter=offen'), '/konto/senden.html?id=r1&zurueck=%2Fkonto%2Frechnungen.html%3Ffilter%3Doffen');
  assert.equal(S.sendenUrl('r1', '/konto/'), '/konto/senden.html?id=r1&zurueck=%2Fkonto%2F');
  for (const boese of ['https://boese.de', '//boese.de', '/\\boese.de', '/konto/senden.html?id=x', '/?rechnung=1', 'javascript:alert(1)', '', null]) {
    assert.equal(S.rueckZiel(boese), '/konto/rechnungen.html', String(boese));
  }
  assert.equal(S.rueckZiel('/konto/'), '/konto/');
  assert.deepEqual(S.leseAdresse('?id=r3&zurueck=%2Fkonto%2F'), { id: 'r3', zurueck: '/konto/', frisch: false });
  assert.deepEqual(S.leseAdresse(''), { id: '', zurueck: '/konto/rechnungen.html', frisch: false });
  // frisch=1: direkt nach dem Abschluss im Editor (bruecke-abschluss.js)
  assert.equal(S.leseAdresse('?id=r3&frisch=1').frisch, true);
  assert.equal(S.leseAdresse('?id=r3&frisch=ja').frisch, false);
  assert.equal(S.leseAdresse(`?id=${'x'.repeat(101)}`).id, '');
});

test('pruefeFelder: gleiche Regeln wie im früheren Dialog', () => {
  assert.equal(S.pruefeFelder({ an: 'a@b.de', betreff: 'Rechnung' }).ok, true);
  const leer = S.pruefeFelder({ an: '', betreff: '' });
  assert.equal(leer.ok, false);
  assert.equal(leer.feld, 'an');
  assert.deepEqual(leer.ungueltig, ['an', 'betreff']);
  assert.equal(leer.text, 'Bitte trag eine gültige E-Mail-Adresse ein.');
  assert.deepEqual(leer.texte, { an: 'Bitte trag eine gültige E-Mail-Adresse ein.', betreff: 'Bitte trag einen Betreff ein.' });
  assert.equal(S.pruefeFelder({ an: 'kein', betreff: 'x' }).feld, 'an');
  const ohneBetreff = S.pruefeFelder({ an: ' a@b.de ', betreff: '  ' });
  assert.equal(ohneBetreff.feld, 'betreff');
  assert.equal(ohneBetreff.text, 'Bitte trag einen Betreff ein.');
});

test('anhangDateien, kopfZeile und Hinweis nach dem Senden', () => {
  const namen = { pdfName: 'RE-1 Kunde.pdf', xmlName: 'RE-1.xml' };
  assert.deepEqual(S.anhangDateien('pdf', namen).map((d) => d.name), ['RE-1 Kunde.pdf']);
  assert.deepEqual(S.anhangDateien('xml', namen).map((d) => d.name), ['RE-1.xml']);
  assert.deepEqual(S.anhangDateien('beide', namen).map((d) => d.name), ['RE-1 Kunde.pdf', 'RE-1.xml']);
  assert.deepEqual(S.anhangDateien('quatsch', namen).map((d) => d.name), ['RE-1 Kunde.pdf']);
  assert.equal(S.kopfZeile({ nummer: 'RE-1', kunde: 'Studio Nord' }), 'RE-1 · Studio Nord');
  assert.equal(S.kopfZeile({ nummer: '', kunde: '' }), 'Ohne Nummer');
  const speicher = new Map();
  const ablage = { setItem: (k, v) => speicher.set(k, v), getItem: (k) => speicher.get(k) ?? null, removeItem: (k) => speicher.delete(k) };
  S.merkeHinweis(ablage, 'Gesendet an a@b.de.');
  assert.equal(S.nimmHinweis(ablage), 'Gesendet an a@b.de.');
  assert.equal(S.nimmHinweis(ablage), null, 'nur einmal');
  assert.equal(S.nimmHinweis(null), null);
  S.merkeHinweis({ setItem: () => { throw new Error('voll'); } }, 'x'); // wirft nicht
});

test('Übersicht „Als Nächstes → Senden“: eine Rechnung direkt auf die Sende-Seite, mehrere in die Liste', () => {
  const letzte = [
    { clientId: 'e1', status: 'entwurf', zahlstatus: null, sentAt: null },
    { clientId: 'r2', status: 'erstellt', zahlstatus: 'offen', sentAt: '2026-12-01T09:00:00Z' },
    { clientId: 'r3', status: 'erstellt', zahlstatus: 'offen', sentAt: null },
  ];
  assert.equal(ungesendeteRechnung({ letzte })?.clientId, 'r3');
  assert.equal(ungesendeteRechnung({ letzte: [] }), null);
  const eine = naechsteSchritte({ schritte: { ungesendet: 1 }, letzte }).find((s) => s.key === 'ungesendet');
  assert.equal(eine.href, '/konto/senden.html?id=r3&zurueck=%2Fkonto%2F');
  assert.equal(eine.link, 'Senden');
  const mehrere = naechsteSchritte({ schritte: { ungesendet: 2 }, letzte }).find((s) => s.key === 'ungesendet');
  assert.equal(mehrere.href, '/konto/rechnungen.html?filter=offen');
  // nicht unter den letzten fünf: Liste
  const fern = naechsteSchritte({ schritte: { ungesendet: 1 }, letzte: letzte.slice(0, 2) }).find((s) => s.key === 'ungesendet');
  assert.equal(fern.href, '/konto/rechnungen.html?filter=offen');
});
