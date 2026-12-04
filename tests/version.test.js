import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Die Seite lädt sich selbst neu, wenn version.json neuer ist als die zwischengespeicherte Seite.
// Das klappt nur, wenn alle Versionsangaben übereinstimmen (siehe scripts/bump-version.mjs).
test('Versionsnummern sind überall gleich', () => {
  const root = new URL('../', import.meta.url);
  const { version } = JSON.parse(readFileSync(new URL('web/version.json', root), 'utf8'));
  const html = readFileSync(new URL('web/index.html', root), 'utf8');
  assert.match(html, new RegExp(`<meta name="app-version" content="${version}">`));
  const sources = [html, ...['web/js/', 'shared/'].flatMap((dir) => readdirSync(new URL(dir, root)).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(`${dir}${f}`, root), 'utf8')))];
  const found = new Set(sources.flatMap((s) => [...s.matchAll(/\?v=(\d+)/g)].map((m) => m[1])));
  assert.deepEqual([...found], [version]);
});
