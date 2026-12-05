// Ansicht der Konto-Übersicht („Anpassen“): Server-Logik (server/einrichtung/ansicht.js) und Seite (konto/js/ansicht-logik.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANSICHT_BEREICHE, leseAus, setzeAus } from '../einrichtung/ansicht.js';
import { aendere, sollZurEinrichtung } from '../einrichtung/schritte.js';
import {
  SCHLUESSEL, PER_CSS, MERKER, normalisiere, ausMerker, merkerWert, schalte, angeboteneBereiche,
} from '../../konto/js/ansicht-logik.js';
import { upgradeZeigen, tarifKarte } from '../../konto/js/upgrade-logik.js';

test('Server und Seite kennen dieselben Bereiche in derselben Reihenfolge', () => {
  assert.deepEqual([...SCHLUESSEL], [...ANSICHT_BEREICHE]);
});

test('ansicht-platz.js blendet genau die CSS-Bereiche aus und nutzt denselben Merker', () => {
  const platz = readFileSync(new URL('../../konto/js/ansicht-platz.js', import.meta.url), 'utf8');
  assert.match(platz, new RegExp(`\\[${PER_CSS.map((k) => `'${k}'`).join(', ')}\\]`));
  assert.ok(platz.includes(`'${MERKER}'`));
  const css = readFileSync(new URL('../../konto/css/dashboard.css', import.meta.url), 'utf8');
  for (const k of PER_CSS) assert.match(css, new RegExp(`data-d-aus~="${k}"`));
});

test('leseAus: Einrichtung kommt aus ausgeblendet, Unbekanntes fällt weg', () => {
  assert.deepEqual(leseAus(null), []);
  assert.deepEqual(leseAus({ ausgeblendet: true }), ['einrichtung']);
  assert.deepEqual(leseAus({ ansicht: { aus: ['rechnungen', 'quatsch', 'kacheln', 'einrichtung'] } }), ['kacheln', 'rechnungen']);
});

test('setzeAus behält die Einrichtung und schreibt einrichtung als ausgeblendet', () => {
  const alt = { erledigt: ['bezahlung'], gestartet: true, uebernahme: 'ja', ausgeblendet: false };
  const neu = setzeAus(alt, ['einrichtung', 'rechnungen', 'upgrade', 'backup'], new Date('2026-12-05T10:00:00Z'));
  // 'upgrade' (Tarif-Hinweis) und 'backup' (nur noch in der Seitenleiste) lassen sich nicht mehr ausblenden und fallen weg
  assert.deepEqual(neu.erledigt, ['bezahlung']);
  assert.equal(neu.gestartet, true);
  assert.equal(neu.uebernahme, 'ja');
  assert.equal(neu.ausgeblendet, true);
  assert.deepEqual(neu.ansicht, { aus: ['rechnungen'] });
  assert.deepEqual(leseAus(neu), ['einrichtung', 'rechnungen']);
  // Alte gespeicherte Werte mit 'upgrade' oder 'backup' werden ignoriert
  assert.deepEqual(leseAus({ ansicht: { aus: ['upgrade', 'backup', 'kacheln'] } }), ['kacheln']);
  // Wieder einblenden
  assert.deepEqual(leseAus(setzeAus(neu, [])), []);
});

test('PUT /api/konto/einrichtung (aendere) verliert die Ansicht nicht', () => {
  const mit = setzeAus(null, ['kacheln']);
  const danach = aendere(mit, { erledigt: ['bezahlung'] });
  assert.deepEqual(danach.ansicht, { aus: ['kacheln'] });
  // Wer seine Ansicht gespeichert hat, ist kein Neuling mehr
  assert.equal(sollZurEinrichtung({ gespeichert: mit, settings: {} }), false);
});

test('Merker und Schalter', () => {
  assert.deepEqual(normalisiere(['upgrade', 'kacheln', 'kacheln', 'x']), ['kacheln']);
  assert.deepEqual(ausMerker('rechnungen  kacheln backup quatsch'), ['kacheln', 'rechnungen']);
  assert.deepEqual(ausMerker(null), []);
  assert.equal(merkerWert(['rechnungen', 'kacheln']), 'kacheln rechnungen');
  assert.deepEqual(schalte(['kacheln'], 'schritte', false), ['kacheln', 'schritte']);
  assert.deepEqual(schalte(['kacheln', 'schritte'], 'kacheln', true), ['schritte']);
});

test('Angebotene Schalter: Einrichtung nur solange offen, nie ein Schalter für den Tarif-Hinweis', () => {
  const keys = (p) => angeboteneBereiche(p).map((b) => b.key);
  assert.deepEqual(keys({ einrichtung: true }), [...SCHLUESSEL]);
  assert.deepEqual(keys({ einrichtung: false }), ['kacheln', 'schritte', 'rechnungen']);
  assert.ok(!SCHLUESSEL.includes('upgrade'));
  assert.ok(!SCHLUESSEL.includes('backup'));
});

test('Tarif-Hinweis ist immer sichtbar, auch auf der Übersicht', () => {
  const karte = tarifKarte({ plan: 'free', erstellt: 1, grenze: 3 });
  assert.equal(upgradeZeigen({ karte, pfad: '/konto/' }), true);
});

test('Übersicht entschlackt: Cloud-Backup nur in der Seitenleiste, kein Statussatz, Tarif-Pille nur für „Nur lesen“', () => {
  const html = readFileSync(new URL('../../konto/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../../konto/js/uebersicht.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="nutzung-karte"|id="d-satz"|d-kachel-unter/);
  assert.match(js, /zeigeBackupMini\(/, 'Seitenleiste bekommt die Backup-Zahlen weiter von hier');
  assert.match(js, /\$\('plan'\)\.hidden = !nurLesen;/);
});
