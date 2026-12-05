import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firmaZeilen, loeschAnsicht, datumDe } from '../konto/js/einstellungen-firmen-logik.js';

test('firmaZeilen: aktive zuerst, Löschen nur als Inhaber mit weiterer eigener Firma', () => {
  const z = firmaZeilen({ aktiv: 'b', firmen: [
    { id: 'a', name: 'Alpha', role: 'owner' }, { id: 'b', name: 'Beta', role: 'owner' }, { id: 'c', name: 'Gamma', role: 'accountant' },
  ] });
  assert.deepEqual(z.map((x) => x.id), ['b', 'a', 'c']);
  assert.equal(z[0].aktiv, true);
  assert.equal(z[0].kannLoeschen, true);
  assert.equal(z[2].rolle, 'Steuerberater');
  assert.equal(z[2].kannLoeschen, false);
  assert.equal(z[2].kannBearbeiten, false);
  // Verlassen nur für fremde Firmen (Mitarbeiter, Steuerberater)
  assert.deepEqual(z.map((x) => x.kannVerlassen), [false, false, true]);
  const eine = firmaZeilen({ aktiv: 'a', firmen: [{ id: 'a', name: 'Alpha', role: 'owner' }] });
  assert.equal(eine[0].kannLoeschen, false);
});

test('loeschAnsicht je Modus, ohne Gedankenstriche', () => {
  assert.equal(loeschAnsicht({ modus: 'loeschen' }, 'X').loeschbar, true);
  assert.equal(loeschAnsicht({ modus: 'blockiert' }, 'X').loeschbar, false);
  assert.equal(loeschAnsicht({ modus: 'letzte' }, 'X').loeschbar, false);
  const a = loeschAnsicht({ modus: 'aufbewahren', aufbewahrenBis: '2036-12-31' }, 'X');
  assert.equal(a.archiv, true);
  assert.match(a.archivText, /31\.12\.2036/);
  for (const m of ['loeschen', 'blockiert', 'letzte', 'aufbewahren']) {
    const t = loeschAnsicht({ modus: m }, 'X');
    assert.doesNotMatch(`${t.titel} ${t.text} ${t.archivText ?? ''}`, /[–—]/);
  }
  assert.equal(datumDe('2030-01-05'), '05.01.2030');
  assert.equal(datumDe(null), '');
});
