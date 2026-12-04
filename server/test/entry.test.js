// Hostinger (LiteSpeed lsnode) lädt die Einstiegsdatei per require().
// Das scheitert, sobald irgendwo im Modulgraphen ein Top-Level-await steht.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('server/index.js ist per require() ladbar (kein Top-Level-await)', () => {
  const datei = fileURLToPath(new URL('../index.js', import.meta.url));
  const r = spawnSync(process.execPath, ['-e', `try { require(${JSON.stringify(datei)}); } catch (e) { console.error(e.code); process.exit(3); } setTimeout(() => process.exit(0), 300);`], {
    env: { ...process.env, PORT: '0', DB_HOST: '' },
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(r.status, 0, r.stderr);
});
