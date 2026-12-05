// Karte „Deine Firmen“ in Einstellungen > Konto: welche Firma bearbeitet, gelöscht oder verlassen werden kann.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firmenZeilen, firmaDialogText } from '../konto/js/einstellungen-logik.js';

test('Einzige eigene Firma: bearbeiten ja, löschen nein (nur mit dem Konto)', () => {
  const [z] = firmenZeilen({ firmen: [{ id: 'a', name: 'Alpha', rolle: 'owner', modus: 'loeschen' }] }, 'a');
  assert.equal(z.aktiv, true);
  assert.equal(z.bearbeiten, true);
  assert.equal(z.aktion, null);
  assert.match(z.hinweis, /einzige Firma/);
});

test('Zwei eigene Firmen: beide löschbar, Team blockiert, Archiv wird angezeigt', () => {
  const zeilen = firmenZeilen({ firmen: [
    { id: 'a', name: 'Alpha', rolle: 'owner', modus: 'aufbewahren', aufbewahrenBis: '2036-12-31' },
    { id: 'b', name: 'Beta', rolle: 'owner', modus: 'blockiert', mitglieder: 2 },
    { id: 'c', name: 'Gamma', rolle: 'owner', modus: 'loeschen' },
  ] }, 'c');
  assert.deepEqual(zeilen.map((z) => z.aktion), ['loeschen', null, 'loeschen']);
  assert.equal(zeilen[0].archiv, true);
  assert.match(firmaDialogText(zeilen[0]), /bis 31\.12\.2036/);
  assert.match(zeilen[1].hinweis, /Team/);
  assert.match(firmaDialogText(zeilen[2]), /endgültig gelöscht/);
});

test('Fremde Firmen: verlassen; Steuerberater ohne Bearbeiten; stillgelegte fehlen', () => {
  const zeilen = firmenZeilen({ firmen: [
    { id: 'a', name: 'Alpha', rolle: 'owner', modus: 'loeschen' },
    { id: 'm', name: 'Kunde', rolle: 'member', modus: 'verlassen' },
    { id: 's', name: 'Mandant', rolle: 'accountant', modus: 'verlassen' },
    { id: 'x', name: 'Alt', rolle: 'owner', modus: 'aufbewahren', stillgelegt: true },
  ] }, 'a');
  assert.deepEqual(zeilen.map((z) => z.id), ['a', 'm', 's']);
  assert.equal(zeilen[0].aktion, null, 'stillgelegte zählt nicht als zweite eigene Firma');
  assert.equal(zeilen[1].aktion, 'verlassen');
  assert.equal(zeilen[1].rolleText, 'Mitarbeit');
  assert.equal(zeilen[2].bearbeiten, false);
  assert.match(firmaDialogText(zeilen[2]), /keinen Zugriff/);
});
