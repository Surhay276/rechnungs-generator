// Prüft, dass design/tokens.json zu css/tokens.css und css/components.css passt
// und alle Pflicht-Paare WCAG AA erreichen (hell und dunkel).
// Aufruf: node --test tools/tests/tokens.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, contrast, parseColor } from '../tokens-check.mjs';

test('Kontrastformel stimmt (Schwarz auf Weiß = 21:1)', () => {
  assert.equal(Math.round(contrast(parseColor('#000'), parseColor('#FFFFFF')) * 100) / 100, 21);
});

test('design/tokens.json stimmt mit den CSS-Dateien überein', () => {
  const { sync } = run();
  assert.deepEqual(sync, []);
});

test('Alle Pflicht-Paare erreichen WCAG AA, hell und dunkel', () => {
  const { contrast: pairs } = run();
  const bad = pairs.filter((p) => p.required && !p.pass).map((p) => `${p.mode}: ${p.fg} auf ${p.bg} ${p.ratio}:1`);
  assert.deepEqual(bad, []);
  assert.ok(pairs.some((p) => p.mode === 'dark') && pairs.some((p) => p.mode === 'light'));
});
