// Gemeinsame Zustände der Konto-Arbeitsseiten (Rechnungen, Angebote, Serien, Archiv, Team, Export):
// Laden als Skelett statt leerer Seite, Leerzustand nach einem Muster (Icon, ein Satz, ein Knopf),
// Fehler mit „Nochmal versuchen“ und freundliche Texte ohne technische Codes (konto/js/zustaende.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { freundlicherFehler, NUR_LESEN_TEXT, LEER_IKON } from '../../konto/js/zustaende.js';
import { mapExporte } from '../../konto/js/export-logik.js';
import { fehlerText as rechnungFehlerText } from '../../konto/js/rechnungen-logik.js';
import { fehlerText as angebotFehlerText } from '../../konto/js/angebote-felder.js';
import { fehlerText as teamFehlerText } from '../../konto/js/team-logik.js';

const KONTO = join(REPO_ROOT, 'konto');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const SEITEN = ['rechnungen', 'angebote', 'serien', 'archiv', 'team', 'export', 'datev'];
const SKRIPTE = { rechnungen: 'rechnungen.js', angebote: 'angebote.js', serien: 'serien.js', archiv: 'archiv.js', team: 'team.js', export: 'export.js' };

test('jede Arbeitsseite bindet bewegung.css ein und zeigt beim Laden ein Skelett statt eines Ladetexts', () => {
  for (const s of SEITEN) {
    const h = lies(join(KONTO, `${s}.html`));
    assert.match(h, /<link rel="stylesheet" href="\/konto\/css\/konto\.css">\s*<link rel="stylesheet" href="\/konto\/css\/bewegung\.css">/, s);
    assert.match(h, /<div class="k-seiten-skelett" id="laden">\s*<p class="k-nur-sr" role="status">[^<]+<\/p>/, s);
    assert.match(h, /class="skelett-zeile skelett-zeile--gross"/, s);
    // Keine Ladezeile „Wird geladen …“ mehr in den Karten (Ausnahme: Berechnung im Mahn-Dialog)
    const rest = h.replace(/<p class="k-laden" id="mahnung-laden">[^<]*<\/p>/, '');
    assert.doesNotMatch(rest, /class="k-laden"/, s);
    // Fehlerbereich ist ein Container (für Text plus Knopf), kein Absatz
    assert.match(h, /<div id="fehler" hidden><\/div>/, s);
  }
});

test('Leerzustände folgen einem Muster: Icon, Titel, ein Satz, höchstens ein Knopf', () => {
  const erwartet = {
    rechnungen: ['liste-leer', 'Noch keine Rechnung'],
    angebote: ['leer', 'Noch kein Angebot'],
    serien: ['leer', 'Noch keine wiederkehrende Rechnung'],
    archiv: ['rechnungen-leer', 'Noch nichts im Archiv'],
    team: ['einladungen-leer', 'Noch niemand eingeladen'],
    export: ['exporte-leer', 'Noch kein Export'],
  };
  for (const [s, [id, titel]] of Object.entries(erwartet)) {
    const h = lies(join(KONTO, `${s}.html`));
    const m = h.match(new RegExp(`<div class="k-leer" id="${id}" hidden>([\\s\\S]*?)\\n\\s*</div>`));
    assert.ok(m, `${s}: Leerzustand ${id}`);
    // Symbol als SVG oder als Platzhalter für konto/js/ikonen.js (Lucide)
    assert.match(m[1], /<span class="k-leer-zeichen" aria-hidden="true">(?:<svg class="k-ikon"|<span class="k-ikon-platz" data-ikon="[a-z-]+">)/, s);
    assert.match(m[1], new RegExp(`class="k-leer-titel"[^>]*>${titel}<`), s);
    assert.ok((m[1].match(/class="k-knopf/g) ?? []).length <= 1, `${s}: höchstens ein Knopf`);
  }
  assert.ok(LEER_IKON.rechnung.length > 0);
});

test('zustaende.js: freundliche Fehler ohne Codes, Steuerberater verständlich erklärt', () => {
  assert.equal(freundlicherFehler({ status: 403, code: 'read_only', message: 'x' }), NUR_LESEN_TEXT);
  assert.match(NUR_LESEN_TEXT, /Steuerberater/);
  assert.match(freundlicherFehler({ status: 0, code: 'network' }), /Keine Verbindung/);
  assert.match(freundlicherFehler({ status: 403, code: 'forbidden' }), /Berechtigung/);
  assert.match(freundlicherFehler({ status: 429 }), /Moment/);
  assert.equal(freundlicherFehler({ status: 422, message: 'Empfänger fehlt.' }), 'Empfänger fehlt.');
  assert.equal(freundlicherFehler({ status: 400, message: 'Fehler 400' }, 'Standard.'), 'Standard.');
  assert.equal(freundlicherFehler({ status: 500, message: 'Internal Server Error' }, 'Standard.'), 'Standard.');
  // Alle Seiten sagen dasselbe, wenn ein Steuerberater etwas ändern will
  const err = { status: 403, code: 'read_only', message: 'Als Steuerberater kannst du hier nur lesen.' };
  assert.equal(rechnungFehlerText(err), NUR_LESEN_TEXT);
  assert.equal(angebotFehlerText(err), NUR_LESEN_TEXT);
  assert.equal(teamFehlerText(err), NUR_LESEN_TEXT);
});

test('Seiten-Skripte nutzen die gemeinsamen Zustände und Animationen, kein innerHTML', () => {
  for (const [s, datei] of Object.entries(SKRIPTE)) {
    const t = lies(join(KONTO, 'js', datei));
    assert.match(t, /from '\.\/zustaende\.js'/, s);
    assert.match(t, /from '\.\/bewegung\.js'/, s);
    assert.match(t, /nochmal:/, `${s}: Fehler mit „Nochmal versuchen“`);
    assert.match(t, /nurLesenHinweis/, `${s}: Hinweis für Steuerberater`);
  }
  const z = lies(join(KONTO, 'js', 'zustaende.js'));
  assert.doesNotMatch(z, /innerHTML|outerHTML|insertAdjacentHTML/);
  assert.match(z, /'Nochmal versuchen'/);
  for (const m of z.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) assert.doesNotMatch(m[2], /[–—]/);
});

test('konto.css: gemeinsame Bausteine, keine Monospace für Nummern in den Listen', () => {
  const css = lies(join(KONTO, 'css', 'konto.css'));
  for (const k of ['.k-leer {', '.k-fehlerbox {', '.k-seiten-skelett {']) assert.ok(css.includes(k), k);
  for (const [datei, klasse] of [['rechnungen.css', '.r-nummer'], ['angebote.css', '.an-nummer'], ['archiv.css', '.a-nummer'], ['export.css', '.x-nummer']]) {
    const regel = lies(join(KONTO, 'css', datei)).split('\n').find((z) => z.startsWith(`${klasse} {`)) ?? '';
    assert.doesNotMatch(regel, /--mono/, `${datei} ${klasse}`);
    assert.match(regel, /tabular-nums/, `${datei} ${klasse}`);
  }
});

test('Export: „Letzte Exporte“ zeigt die E-Mail, nie [object Object]', () => {
  const [x] = mapExporte({ exporte: [{ id: '1', von: '2026-11-01', bis: '2026-11-30', anzahl: 7, erstelltAm: '2026-12-05T01:06:15.400Z', erstelltVon: { id: 'u', email: 'a@b.de' } }] });
  assert.equal(x.wer, 'a@b.de');
  const [y] = mapExporte({ exporte: [{ id: '2', erstelltVon: null }] });
  assert.equal(y.wer, '');
  assert.equal(mapExporte([{ id: '3', wer: 'c@d.de' }])[0].wer, 'c@d.de');
});
