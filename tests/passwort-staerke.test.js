// Passwort-Stärke (konto/js/passwort-staerke.js) und Anmelde-Adresse (konto/js/formular.js): reine Logik ohne DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwortStaerke, staerkeText, WOERTER, MIN_LAENGE } from '../konto/js/passwort-staerke.js';
import { anmeldeAdresse, TEXT_UNGLEICH } from '../konto/js/formular.js';

const stufe = (pw, email) => passwortStaerke(pw, { email }).stufe;

test('unter 10 Zeichen: zu kurz und nicht ok', () => {
  for (const pw of ['', 'a', 'Xy7!pQ2#r']) {
    assert.deepEqual(passwortStaerke(pw), { stufe: 0, wort: 'zu kurz', ok: false }, pw);
  }
  assert.equal(MIN_LAENGE, 10);
  assert.equal(passwortStaerke('x'.repeat(201)).ok, false, 'über dem Server-Maximum');
});

test('ab 10 Zeichen ok, auch wenn schwach', () => {
  const r = passwortStaerke('abcdefghij');
  assert.equal(r.ok, true);
  assert.equal(r.stufe, 1);
  assert.equal(r.wort, 'schwach');
});

test('Wörter passen zu den Stufen', () => {
  assert.deepEqual(WOERTER, ['zu kurz', 'schwach', 'mittel', 'gut', 'stark']);
  for (const pw of ['abcdefghij', 'Sommer2026!x', 'Xy7!pQ2#rT9&wL4$']) {
    const r = passwortStaerke(pw);
    assert.equal(r.wort, WOERTER[r.stufe]);
  }
});

test('häufige Passwörter und Bestandteile sind schwach', () => {
  for (const pw of ['passwort123', 'Passwort123!', 'Password1234', 'saldwell2026', '1234567890', '0123456789', 'qwertzuiop1', 'Sommer2026!', 'Willkommen1!']) {
    assert.equal(stufe(pw), 1, pw);
  }
});

test('Wiederholungen und Folgen werten ab', () => {
  assert.equal(stufe('aaaaaaaaaaaa'), 1);
  assert.equal(stufe('abcabcabcabc'), 1);
  assert.equal(stufe('Gx7!asdfzvkr'), stufe('Gx7!aqpmzvkr') - 1, 'Tastaturfolge asdf');
  assert.equal(stufe('Gx7!4321mzvk'), stufe('Gx7!4917mzvk') - 1, 'Ziffernfolge rückwärts');
  assert.ok(stufe('Kj8#mP2!qL9z') > stufe('Kj8#mPaaaL9z'), 'aaa');
});

test('Teil der E-Mail vor dem @ wertet ab', () => {
  const mail = 'max.mustermann@example.de';
  assert.equal(stufe('max.mustermann99', mail), 1, 'ganze E-Mail vor dem @');
  assert.ok(stufe('Mustermann!77x', mail) < stufe('Mustermann!77x'), 'Namensteil');
  assert.equal(stufe('Kj8#mP2!qL9z', mail), stufe('Kj8#mP2!qL9z'), 'ohne Bezug keine Abwertung');
  assert.equal(stufe('Kj8#mP2!qL9z', ''), stufe('Kj8#mP2!qL9z'));
});

test('lange oder gemischte Passwörter sind gut bis stark', () => {
  assert.equal(stufe('Kj8#mP2!qL9z'), 3);
  assert.equal(stufe('pferd mond kaffee lampe'), 4);
  assert.equal(stufe('Xy7!pQ2#rT9&wL4$'), 4);
  assert.ok(stufe('Sommer2026!x') >= 2);
});

test('keine Abhängigkeit von Zufall oder Eingabetyp', () => {
  assert.deepEqual(passwortStaerke(undefined), { stufe: 0, wort: 'zu kurz', ok: false });
  assert.deepEqual(passwortStaerke('Kj8#mP2!qL9z'), passwortStaerke('Kj8#mP2!qL9z'));
});

test('Texte unter dem Feld: kurz, Du-Form, ohne Gedankenstriche', () => {
  assert.equal(staerkeText('', passwortStaerke('')), 'Mindestens 10 Zeichen.');
  assert.equal(staerkeText('abcdefghi', passwortStaerke('abcdefghi')), 'Zu kurz. Noch 1 Zeichen.');
  assert.equal(staerkeText('abc', passwortStaerke('abc')), 'Zu kurz. Noch 7 Zeichen.');
  assert.match(staerkeText('abcdefghij', passwortStaerke('abcdefghij')), /^Schwach\./);
  assert.equal(staerkeText('Xy7!pQ2#rT9&wL4$', passwortStaerke('Xy7!pQ2#rT9&wL4$')), 'Stärke: stark');
  assert.equal(TEXT_UNGLEICH, 'Die Passwörter stimmen nicht überein.');
  for (const pw of ['', 'abc', 'abcdefghij', 'Sommer2026!x', 'Kj8#mP2!qL9z', 'x'.repeat(201)]) {
    assert.doesNotMatch(staerkeText(pw, passwortStaerke(pw)), /[–—]/);
  }
});

test('anmeldeAdresse: E-Mail, bestätigt und nur sichere weiter-Ziele', () => {
  assert.equal(anmeldeAdresse(), '/konto/anmelden.html');
  assert.equal(anmeldeAdresse({ email: 'a@b.de' }), '/konto/anmelden.html?email=a%40b.de');
  assert.equal(
    anmeldeAdresse({ email: 'a+x@b.de', bestaetigt: true, weiter: '/konto/willkommen.html?x=1' }),
    '/konto/anmelden.html?email=a%2Bx%40b.de&bestaetigt=1&weiter=%2Fkonto%2Fwillkommen.html%3Fx%3D1',
  );
  for (const boese of ['//evil.example', 'https://evil.example', '/\\evil', 'javascript:alert(1)', '/a b']) {
    assert.equal(anmeldeAdresse({ weiter: boese }), '/konto/anmelden.html', boese);
  }
  assert.equal(anmeldeAdresse({ email: 'keine-mail' }), '/konto/anmelden.html');
  assert.equal(anmeldeAdresse({ email: 'a@b.de', seite: '/konto/passwort-vergessen.html' }), '/konto/passwort-vergessen.html?email=a%40b.de');
});
