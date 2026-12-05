// Postfach-Ansicht nach der Registrierung: Zuordnung Adresse → Mail-Anbieter (konto/js/mail-anbieter.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mailAnbieter } from '../konto/js/mail-anbieter.js';

const name = (mail) => mailAnbieter(mail)?.name ?? null;

test('bekannte Anbieter je Domain', () => {
  assert.equal(name('anna@gmail.com'), 'Gmail');
  assert.equal(name('anna@googlemail.com'), 'Gmail');
  for (const d of ['outlook.com', 'outlook.de', 'hotmail.com', 'hotmail.de', 'hotmail.co.uk', 'live.com', 'live.de', 'msn.com']) {
    assert.equal(name(`a@${d}`), 'Outlook', d);
  }
  assert.equal(name('a@gmx.de'), 'GMX');
  assert.equal(name('a@gmx.net'), 'GMX');
  assert.equal(name('a@web.de'), 'WEB.DE');
  assert.equal(name('a@yahoo.com'), 'Yahoo Mail');
  assert.equal(name('a@yahoo.de'), 'Yahoo Mail');
  assert.equal(name('a@icloud.com'), 'iCloud Mail');
  assert.equal(name('a@me.com'), 'iCloud Mail');
  assert.equal(name('a@mac.com'), 'iCloud Mail');
  assert.equal(name('a@t-online.de'), 'T-Online');
});

test('Groß-/Kleinschreibung und Leerraum egal', () => {
  assert.equal(name('  Anna.Muster@GMAIL.COM '), 'Gmail');
  assert.equal(name('x@Web.De'), 'WEB.DE');
});

test('Adressen der Knöpfe: Gmail sucht nach Mails von Saldwell, Outlook öffnet das Postfach', () => {
  assert.deepEqual(mailAnbieter('a@gmail.com'), { name: 'Gmail', url: 'https://mail.google.com/mail/u/0/#search/from%3Asaldwell' });
  assert.deepEqual(mailAnbieter('a@hotmail.de'), { name: 'Outlook', url: 'https://outlook.live.com/mail/' });
  assert.equal(mailAnbieter('a@gmx.de').url, 'https://www.gmx.net/');
  for (const mail of ['a@gmail.com', 'a@outlook.com', 'a@gmx.net', 'a@web.de', 'a@yahoo.com', 'a@icloud.com', 'a@t-online.de']) {
    assert.match(mailAnbieter(mail).url, /^https:\/\//, mail);
  }
});

test('unbekannte oder ähnliche Domains: kein Anbieter', () => {
  for (const mail of [
    'info@firma.de', 'a@gmail.de', 'a@mail.gmail.com', 'a@gmail.com.evil.de', 'a@live.firma.de', 'a@notgmx.de',
    'a@myweb.de', 'a@yahoo', 'a@t-online.com', 'gmail.com', '@gmail.com', '', null, undefined,
  ]) {
    assert.equal(mailAnbieter(mail), null, String(mail));
  }
});
