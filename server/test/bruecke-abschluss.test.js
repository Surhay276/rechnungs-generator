// Abschluss im Editor über die Cloud-Brücke (konto/js/bruecke-abschluss.js, konto/js/abschluss-logik.js):
// reine Logik (Vorprüfung, Hinweise, Wege) und statische Prüfungen der Einbindung, ohne Browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import * as L from '../../konto/js/abschluss-logik.js';
import { leseAdresse } from '../../konto/js/senden-logik.js';
import { GRENZEN } from '../daten/grenze.js';

const KONTO = join(REPO_ROOT, 'konto');
const lies = (...teile) => readFileSync(join(...teile), 'utf8');
const DOM_JS = lies(KONTO, 'js', 'bruecke-abschluss.js');
const LOGIK_JS = lies(KONTO, 'js', 'abschluss-logik.js');
const BRUECKE_JS = lies(KONTO, 'js', 'cloud-bruecke.js');
const WEB_HTML = lies(REPO_ROOT, 'web', 'index.html');

test('vorpruefungBody: Nummer getrimmt, Storno mit Bezug', () => {
  assert.deepEqual(L.vorpruefungBody({ id: 'a1', number: ' RE-1 ', kind: 'invoice' }), { id: 'a1', nummer: 'RE-1', kind: 'invoice' });
  assert.deepEqual(L.vorpruefungBody({ id: 'a1', number: 'ST-1', kind: 'storno', reference: { number: ' RE-1' } }),
    { id: 'a1', nummer: 'ST-1', kind: 'storno', referenz: 'RE-1' });
  assert.deepEqual(L.vorpruefungBody(null), { id: '', nummer: '', kind: 'invoice' });
});

test('bewerteVorab: ohne Antwort nichts blockieren, Reihenfolge Grenze, Storno, Nummer, Ampel', () => {
  assert.deepEqual(L.bewerteVorab({}), { art: 'ok' });
  assert.deepEqual(L.bewerteVorab({ vorpruefung: null, ampel: null }), { art: 'ok' });
  const gut = { grenzeOk: true, nummerFrei: true, nummerFehler: null, storno: null };
  assert.deepEqual(L.bewerteVorab({ vorpruefung: gut, ampel: { stufe: 'gelb', punkte: [{ stufe: 'gelb', titel: 'x' }] } }), { art: 'ok' });

  const grenze = L.bewerteVorab({ vorpruefung: { ...gut, grenzeOk: false, plan: 'free', grenze: 3, upgradeUrl: 'javascript:alert(1)' }, ampel: { stufe: 'rot', punkte: [] } });
  assert.equal(grenze.art, 'grenze');
  assert.equal(grenze.grenze, 3);
  assert.match(grenze.upgradeUrl, /^\/konto\/abo\.html/, 'unsichere Adressen nie übernehmen');

  const storno = L.bewerteVorab({ vorpruefung: { ...gut, nummerFrei: false, storno: { ok: false, code: 'already_cancelled', meldung: 'Schon storniert.' } } });
  assert.deepEqual(storno, { art: 'storno', meldung: 'Schon storniert.' });

  const nummer = L.bewerteVorab({ vorpruefung: { ...gut, nummerFrei: false, nummer: 'RE-1', vorschlag: 'RE-7' } });
  assert.deepEqual(nummer, { art: 'nummer', nummer: 'RE-1', vorschlag: 'RE-7' });
  // Nummer fehlt: das meldet schon die App vor dem Fenster, hier nicht noch einmal
  assert.deepEqual(L.bewerteVorab({ vorpruefung: { ...gut, nummerFrei: false, nummerFehler: 'number_missing' } }), { art: 'ok' });

  const ampel = L.bewerteVorab({ vorpruefung: gut, ampel: { stufe: 'rot', punkte: [{ stufe: 'gelb', titel: 'Hinweis' }, { stufe: 'rot', titel: 'Leitweg-ID fehlt', feld: 'buyerReference' }] } });
  assert.deepEqual(ampel, { art: 'ampel', punkte: [{ titel: 'Leitweg-ID fehlt', feld: 'buyerReference' }] });
});

test('rotePunkte: höchstens fünf, nur rote mit Titel', () => {
  const punkte = Array.from({ length: 8 }, (_, i) => ({ stufe: 'rot', titel: `P${i}` }));
  assert.equal(L.rotePunkte({ stufe: 'rot', punkte }).length, 5);
  assert.deepEqual(L.rotePunkte({ stufe: 'gelb', punkte }), []);
  assert.deepEqual(L.rotePunkte({ stufe: 'rot', punkte: [{ stufe: 'rot' }] }), []);
});

test('grenzeHinweis und nummerHinweis: Texte je Tarif, mit Vorschlag', () => {
  const free = L.grenzeHinweis({ plan: 'free', grenze: GRENZEN.free.rechnungenMonat, upgradeUrl: '/konto/abo.html?plan=plus' });
  assert.match(free.text, /kein PDF mit fester Nummer/);
  assert.match(free.text, new RegExp(`Mit Plus schließt du bis zu ${GRENZEN.plus.rechnungenMonat} Rechnungen`));
  assert.deepEqual(free.link, { href: '/konto/abo.html?plan=plus', text: 'Plus ansehen' });
  const pro = L.grenzeHinweis({ plan: 'pro', grenze: 800, upgradeUrl: '/konto/abo.html' });
  assert.match(pro.link.href, /^mailto:/);
  const mit = L.nummerHinweis({ nummer: 'RE-1', vorschlag: 'RE-7' });
  assert.equal(mit.knopf, 'Mit RE-7 abschließen');
  assert.match(mit.text, /nächste freie Nummer ist RE-7/);
  assert.equal(L.nummerHinweis({ nummer: 'RE-1', vorschlag: null }).knopf, null);
});

test('ablehnungHinweis: nur abgeschlossene Rechnungen, Nummer und Weg im Text', () => {
  const inv = { status: 'erstellt', number: 'RE-5', kind: 'invoice' };
  assert.match(L.ablehnungHinweis({ status: 409, code: 'number_taken' }, inv), /^Rechnung RE-5 ist nicht in der Cloud: Die Nummer ist dort schon vergeben\..*Kopie.*Browser gespeichert\.$/);
  assert.match(L.ablehnungHinweis({ status: 400, code: 'number_too_long' }, inv), /64 Zeichen/);
  assert.match(L.ablehnungHinweis({ status: 400, code: 'number_missing' }, { ...inv, number: '' }), /^Rechnung ist nicht in der Cloud: Sie hat keine Rechnungsnummer/);
  const storno = L.ablehnungHinweis({ status: 409, code: 'already_cancelled', meldung: 'Die Rechnung RE-1 ist schon storniert.' }, { ...inv, kind: 'storno', number: 'ST-1' });
  assert.match(storno, /^Stornorechnung ST-1 ist nicht in der Cloud\. Die Rechnung RE-1 ist schon storniert\./);
  assert.match(L.ablehnungHinweis({ status: 409, code: 'storno_reference_missing', meldung: '' }, { ...inv, kind: 'storno' }), /Bezug/);
  assert.match(L.ablehnungHinweis({ status: 400, code: 'invalid_data', meldung: 'Kaputt.' }, inv), /: Kaputt\. Sie bleibt/);
  // Entwürfe, Konflikte und andere Status bleiben still wie bisher
  assert.equal(L.ablehnungHinweis({ status: 409, code: 'number_taken' }, { ...inv, status: 'entwurf' }), null);
  assert.equal(L.ablehnungHinweis({ status: 409, code: 'conflict' }, inv), null);
  assert.equal(L.ablehnungHinweis({ status: 422, code: 'x' }, inv), null);
  for (const code of ['number_taken', 'number_missing', 'number_too_long', 'already_cancelled', 'x']) {
    assert.doesNotMatch(L.ablehnungHinweis({ status: 409, code, meldung: 'M.' }, inv), /[–—]/);
  }
});

test('Senden nach dem Abschluss: Adresse mit frisch=1, Knopftext, nur abgeschlossene', () => {
  const url = L.sendenNachAbschluss('a/1');
  assert.equal(url, '/konto/senden.html?id=a%2F1&frisch=1');
  assert.deepEqual(leseAdresse(url.split('?')[1] ? `?${url.split('?')[1]}` : ''), { id: 'a/1', zurueck: '/konto/rechnungen.html', frisch: true });
  assert.equal(L.sendenKnopfText({ kind: 'storno' }), 'Stornorechnung mit Saldwell senden');
  assert.equal(L.sendenKnopfText({ kind: 'invoice' }), 'Mit Saldwell senden');
  assert.equal(L.kannMitSaldwellSenden({ status: 'erstellt', id: 'abc-1' }), true);
  assert.equal(L.kannMitSaldwellSenden({ status: 'entwurf', id: 'abc-1' }), false);
  assert.equal(L.kannMitSaldwellSenden({ status: 'erstellt', id: 'a b' }), false);
});

test('stornoLage: starten, schon storniert, Entwurf, Storno, fehlt', () => {
  const store = {
    invoices: [
      { id: 'r1', number: 'RE-1', status: 'erstellt', kind: 'invoice' },
      { id: 'r2', number: 'RE-2', status: 'erstellt', kind: 'invoice' },
      { id: 's2', number: 'ST-1', status: 'entwurf', kind: 'storno', reference: { number: 'RE-2' } },
      { id: 'e1', number: 'RE-3', status: 'entwurf', kind: 'invoice' },
    ],
  };
  assert.deepEqual(L.stornoLage(store, 'r1'), { art: 'starten' });
  assert.equal(L.stornoLage(store, 'r2').art, 'schon');
  assert.match(L.stornoLage(store, 'r2').meldung, /RE-2/);
  assert.equal(L.stornoLage(store, 'e1').art, 'nicht');
  assert.equal(L.stornoLage(store, 's2').art, 'nicht');
  assert.equal(L.stornoLage(store, 'gibt-es-nicht').art, 'nicht');
});

test('bruecke-abschluss.js: hängt sich nur an vorhandene Elemente der App, DOM nur über textContent', () => {
  for (const id of ['finalize', 'finalize-confirm', 'finalize-number', 'finalize-confirm-label', 'fertig', 'fertig-senden', 'export-pdf', 'export-xml', 'locked-storno']) {
    assert.match(WEB_HTML, new RegExp(`id="${id}"`), `#${id} fehlt in web/index.html`);
    assert.match(DOM_JS, new RegExp(`'${id}'`), `#${id} wird nicht genutzt`);
  }
  assert.match(WEB_HTML, /class="fertig-aktionen"/);
  assert.match(WEB_HTML, /data-field="number"/);
  for (const t of [DOM_JS, LOGIK_JS]) {
    assert.doesNotMatch(t, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/);
    assert.doesNotMatch(t, /\bfetch\(/);
    for (const m of t.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) assert.doesNotMatch(m[2], /[–—]/, m[2]);
  }
  // Klick auf „Abschließen“ in der Erfassungsphase abfangen, nur bei Bedarf aufhalten
  assert.match(DOM_JS, /knopf\.addEventListener\('click', async \(e\) => \{[\s\S]*?\}, true\);/);
  assert.match(DOM_JS, /if \(!p \|\| \(p\.fertig && p\.ergebnis\.art === 'ok'\)\) return;/);
  assert.match(DOM_JS, /warte\(VORAB_MS\)\.then\(\(\) => \(\{ art: 'ok' \}\)\)/, 'ohne Antwort weiter wie bisher');
  // Fenster „fertig“: vor dem Öffnen einrichten (MutationObserver), kein Sprung
  assert.match(DOM_JS, /new MutationObserver\(richteEin\)/);
});

test('cloud-bruecke.js: Abschluss, Storno-Auftrag, Ablehnungen und Originale sofort', () => {
  assert.match(BRUECKE_JS, /starteAbschluss\(\{/);
  assert.ok(BRUECKE_JS.indexOf('starteAbschluss({') > BRUECKE_JS.indexOf('startePlus({'));
  assert.match(BRUECKE_JS, /searchParams\.delete\('storno'\)/);
  assert.match(BRUECKE_JS, /searchParams\.delete\('aus'\)/);
  assert.match(BRUECKE_JS, /merkeAuftrag\(\{ art: 'storno', id: gewuenscht \}\)/);
  assert.match(BRUECKE_JS, /ablehnungHinweis\(\{ status: err\.status, code: err\.code, meldung: err\.message \}, r\.data\)/);
  assert.match(BRUECKE_JS, /if \(g\.abgelehnt\) \{ g\.h = null; delete g\.abgelehnt; \}/);
  assert.match(BRUECKE_JS, /if \(neuAbgeschlossen\) \{ neuAbgeschlossen = false; originaleAbgleich\(\); \}/);
  assert.match(BRUECKE_JS, /addEventListener\('pagehide', \(\) => \{ abgleich\(\); originaleAbgleich\(\); \}\)/);
});
