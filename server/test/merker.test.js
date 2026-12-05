// Website-Merker (?plan=, ?von=) für den Weg ins Konto: konto/js/merker.js und die Nutzung in der Übersicht.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const M = await import('../../konto/js/merker.js');
const speicher = () => {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

test('merkeAus: nur bekannte Werte, unter den vereinbarten Schlüsseln', () => {
  assert.equal(M.PLAN_SCHLUESSEL, 'saldwell:plan');
  assert.equal(M.VON_SCHLUESSEL, 'saldwell:von');
  const s = speicher();
  assert.deepEqual(M.merkeAus(new URLSearchParams('plan=pro&von=umzug'), s), { plan: 'pro', von: 'umzug' });
  assert.equal(s.m.get('saldwell:plan'), 'pro');
  assert.equal(s.m.get('saldwell:von'), 'umzug');
  // Unbekanntes ignoriert, Vorhandenes bleibt
  assert.deepEqual(M.merkeAus(new URLSearchParams('plan=gold&von=x'), s), { plan: null, von: null });
  assert.deepEqual(M.gemerkt(s), { plan: 'pro', von: 'umzug' });
  assert.deepEqual(M.gemerkt(null), { plan: null, von: null });
  assert.doesNotThrow(() => M.merkeAus(new URLSearchParams('plan=plus'), { setItem: () => { throw new Error('voll'); } }));
});

test('planSprung: einmal zur Abo-Seite, nur für bestätigte Inhaber', () => {
  const s = speicher();
  const inhaber = { user: { emailVerified: true }, company: { role: 'owner' } };
  assert.equal(M.planSprung(inhaber, s), null); // ohne Merker
  s.setItem('saldwell:plan', 'plus');
  // Unbestätigt: Merker bleibt für später
  assert.equal(M.planSprung({ user: { emailVerified: false }, company: { role: 'owner' } }, s), null);
  assert.equal(s.m.get('saldwell:plan'), 'plus');
  assert.equal(M.planSprung(inhaber, s), '/konto/abo.html');
  assert.equal(M.planSprung(inhaber, s), null); // nur einmal
  // Mitglied: kein Sprung, Merker trotzdem weg
  s.setItem('saldwell:plan', 'pro');
  assert.equal(M.planSprung({ user: { emailVerified: true }, company: { role: 'member' } }, s), null);
  assert.equal(s.m.has('saldwell:plan'), false);
  // Unsinn im Speicher zählt nicht
  s.setItem('saldwell:plan', 'gold');
  assert.equal(M.planSprung(inhaber, s), null);
});

test('Übersicht springt nach dem Laden des Kontos zur Abo-Seite, keine Abo-Logik', () => {
  const js = readFileSync(join(REPO_ROOT, 'konto', 'js', 'uebersicht.js'), 'utf8');
  assert.match(js, /import \{ planSprung \} from '\.\/merker\.js';/);
  assert.match(js, /const abo = planSprung\(konto\);\s*if \(abo\) \{ location\.assign\(abo\); return; \}/);
});
