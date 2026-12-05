// Sehr häufige Passwörter: Server (server/auth/passwort.js) und Oberfläche (konto/js/passwort-staerke.js) gleich.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HAEUFIGE_PASSWOERTER as SERVER, passwortZuBekannt as serverBekannt } from '../server/auth/passwort.js';
import { HAEUFIGE_PASSWOERTER as UI, passwortZuBekannt as uiBekannt } from '../konto/js/passwort-staerke.js';

test('Listen in Server und Oberfläche sind gleich', () => {
  assert.deepEqual([...SERVER], [...UI]);
});

test('zu bekannt: Liste, angehängte Ziffern, Sonderzeichen, Wiederholung, Folgen', () => {
  for (const pw of ['Passwort2026!', 'password123456', 'deutschland', '1234567890', 'aaaaaaaaaaaa',
    'abcdefghijkl', 'Qwertzuiop1', 'Administrator', 'hallihallo!!', 'Frühling2026']) {
    assert.equal(serverBekannt(pw), true, pw);
    assert.equal(uiBekannt(pw), true, pw);
  }
});

test('nicht zu bekannt: gewöhnliche gute Passwörter', () => {
  for (const pw of ['sehr-geheimes-passwort', 'Sonne2026!blau', 'neues-passwort-123', 'ein sehr gutes Passwort 123']) {
    assert.equal(serverBekannt(pw), false, pw);
    assert.equal(uiBekannt(pw), false, pw);
  }
});
