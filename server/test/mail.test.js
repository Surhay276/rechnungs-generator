// Tests für server/mail/: Vorlagen (de/en/tr), Memory-Mailer, Log- und SMTP-Transport (ohne echten Versand).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMailer, createMemoryMailer, ZEITLIMITS } from '../mail/index.js';
import { bestaetigungsMail, resetMail, bereitsRegistriertMail, spracheVon, escapeHtml } from '../mail/vorlagen.js';
import { loadConfig, mailKonfig, MAIL_FROM_STANDARD } from '../config.js';

const LINK = 'https://test.saldwell.com/konto/bestaetigen.html#token=abc_DEF-123';
const VORLAGEN = { bestaetigungsMail, resetMail, bereitsRegistriertMail };

test('Vorlagen: alle Sprachen enthalten Link, Betreff, Fußzeile und escaptes HTML', () => {
  for (const [name, fn] of Object.entries(VORLAGEN)) {
    for (const locale of ['de', 'en', 'tr']) {
      const m = fn({ locale, link: LINK });
      assert.ok(m.subject && !/[\r\n]/.test(m.subject), `${name}/${locale} Betreff`);
      assert.ok(m.text.includes(LINK), `${name}/${locale} Text enthält Link`);
      assert.ok(m.html.includes(`href="${LINK}"`), `${name}/${locale} HTML enthält Link`);
      assert.ok(m.text.includes('Saldwell by Surhay.Design'));
      assert.ok(m.html.includes('Saldwell by Surhay.Design'));
      assert.match(m.html, new RegExp(`<html lang="${locale}">`));
      assert.doesNotMatch(m.html, /<script/i);
    }
  }
});

test('Vorlagen: deutsche Texte in Du-Form ohne Gedankenstriche', () => {
  for (const fn of Object.values(VORLAGEN)) {
    const m = fn({ locale: 'de', link: LINK });
    for (const teil of [m.subject, m.text, m.html]) {
      assert.ok(!teil.includes('–'), 'kein Halbgeviertstrich');
      assert.ok(!teil.includes('—'), 'kein Geviertstrich');
      assert.ok(!teil.includes(' - '), 'kein Bindestrich als Gedankenstrich');
    }
    assert.doesNotMatch(m.text, /\b(Sie|Ihr|Ihre)\b/);
  }
  assert.equal(bestaetigungsMail({ locale: 'de', link: LINK }).subject, 'Bitte bestätige deine E-Mail-Adresse');
  assert.equal(resetMail({ locale: 'de', link: LINK }).subject, 'Neues Passwort für Saldwell');
  assert.equal(bereitsRegistriertMail({ locale: 'de', link: LINK }).subject, 'Du hast schon ein Saldwell-Konto');
});

test('Vorlagen: Bestätigungslink mit weiter-Ziel bleibt gültig, bereitsRegistriert führt zur Anmeldung', () => {
  const mitZiel = `${LINK}&weiter=${encodeURIComponent('/konto/einrichtung.html?schritt=2')}`;
  const b = bestaetigungsMail({ locale: 'de', link: mitZiel });
  assert.ok(b.text.includes(mitZiel));
  assert.ok(b.html.includes(`href="${escapeHtml(mitZiel)}"`));
  const anmelden = 'https://test.saldwell.com/konto/anmelden.html';
  const m = bereitsRegistriertMail({ locale: 'de', link: anmelden });
  assert.ok(m.text.includes(anmelden));
  assert.match(m.text, /melde dich einfach an/i);
  assert.equal(m.html.includes('Zur Anmeldung'), true);
});

test('Vorlagen: Link mit Sonderzeichen wird im HTML escaped', () => {
  const boese = 'https://x.de/a?b=1&c="><script>alert(1)</script>';
  const m = resetMail({ locale: 'en', link: boese });
  assert.ok(!m.html.includes('<script>'));
  assert.ok(m.html.includes(escapeHtml(boese)));
  assert.ok(m.html.includes('&amp;c=&quot;&gt;&lt;script&gt;'));
  assert.ok(m.text.includes(boese), 'Text bleibt roh');
});

test('Vorlagen: ungültiger Link wirft, Sprache fällt auf de zurück', () => {
  assert.throws(() => bestaetigungsMail({ locale: 'de', link: 'javascript:alert(1)' }), TypeError);
  assert.throws(() => bestaetigungsMail({ locale: 'de' }), TypeError);
  assert.throws(() => bestaetigungsMail({ locale: 'de', link: 'https://a.de/x y' }), TypeError);
  assert.equal(spracheVon('fr'), 'de');
  assert.equal(spracheVon(undefined), 'de');
  assert.equal(spracheVon('en-GB'), 'en');
  assert.equal(spracheVon('TR'), 'tr');
  assert.equal(resetMail({ locale: 'xx', link: LINK }).subject, 'Neues Passwort für Saldwell');
});

test('Memory-Mailer sammelt Nachrichten in outbox', async () => {
  const m = createMemoryMailer();
  assert.equal(m.transport, 'memory');
  const v = bestaetigungsMail({ locale: 'de', link: LINK });
  const r = await m.send({ to: 'a@example.com', ...v });
  assert.equal(r.messageId, 'memory-1');
  assert.equal(m.outbox.length, 1);
  assert.equal(m.outbox[0].to, 'a@example.com');
  assert.ok(m.outbox[0].text.includes(LINK));
  await assert.rejects(m.send({ to: 'a@example.com\r\nBcc: b@example.com', ...v }), TypeError);
  await assert.rejects(m.send({ to: 'a@example.com', subject: 'x' }), TypeError);
  assert.equal(m.outbox.length, 1);
});

test('createMailer ohne SMTP: Transport log, Entwicklung zeigt den Text', async (t) => {
  const zeilen = [];
  t.mock.method(console, 'log', (s) => zeilen.push(String(s)));
  const m = createMailer({});
  assert.equal(m.transport, 'log');
  assert.equal(m.from, MAIL_FROM_STANDARD);
  await m.send({ to: 'a@example.com', ...bestaetigungsMail({ locale: 'de', link: LINK }) });
  assert.ok(zeilen.join('\n').includes(LINK));
});

test('createMailer ohne SMTP in Produktion: nur Empfänger und Betreff, kein Link', async (t) => {
  const aufrufe = [];
  const logger = { warn: (obj, msg) => aufrufe.push({ obj, msg }), info() {} };
  const konsole = [];
  t.mock.method(console, 'log', (s) => konsole.push(String(s)));
  t.mock.method(console, 'warn', (s) => konsole.push(String(s)));
  const m = createMailer({ NODE_ENV: 'production' }, { logger });
  await m.send({ to: 'a@example.com', ...resetMail({ locale: 'de', link: LINK }) });
  assert.equal(aufrufe.length, 1);
  assert.deepEqual(Object.keys(aufrufe[0].obj).sort(), ['subject', 'to']);
  assert.ok(!JSON.stringify(aufrufe).includes('token'));
  assert.equal(konsole.length, 0);
  // Ohne Logger: console.warn, ebenfalls ohne Link
  const ohne = createMailer({ NODE_ENV: 'production' });
  await ohne.send({ to: 'a@example.com', ...resetMail({ locale: 'de', link: LINK }) });
  assert.equal(konsole.length, 1);
  assert.ok(!konsole[0].includes('token'));
  assert.ok(konsole[0].includes('a@example.com'));
});

test('createMailer mit SMTP-Variablen: Transport smtp (ohne Versand)', () => {
  const env = { SMTP_HOST: 'smtp.hostinger.com', SMTP_USER: 'kontakt@saldwell.com', SMTP_PASSWORD: 'platzhalter' };
  const m = createMailer(env);
  assert.equal(m.transport, 'smtp');
  assert.equal(m.from, MAIL_FROM_STANDARD);
  m.close();
  // SMTP_HOST ohne Zugangsdaten ist ein Konfigurationsfehler
  assert.throws(() => createMailer({ SMTP_HOST: 'smtp.hostinger.com' }), /SMTP_USER/);
  assert.ok(ZEITLIMITS.connectionTimeout > 0 && ZEITLIMITS.socketTimeout > 0);
});

test('createMailer smtp: Senden über nodemailer-jsonTransport', async () => {
  const env = {
    SMTP_HOST: 'smtp.hostinger.com', SMTP_USER: 'kontakt@saldwell.com', SMTP_PASSWORD: 'platzhalter',
    MAIL_FROM: 'Saldwell <kontakt@saldwell.com>',
  };
  const m = createMailer(env, { transportOptions: { jsonTransport: true } });
  assert.equal(m.transport, 'smtp');
  const v = bereitsRegistriertMail({ locale: 'tr', link: LINK });
  const r = await m.send({ to: 'kunde@example.com', ...v });
  const msg = JSON.parse(r.info.message);
  assert.equal(msg.from.address, 'kontakt@saldwell.com');
  assert.equal(msg.from.name, 'Saldwell');
  assert.equal(msg.to[0].address, 'kunde@example.com');
  assert.equal(msg.subject, v.subject);
  assert.ok(msg.text.includes(LINK));
  assert.ok(msg.html.includes(LINK));
  await assert.rejects(m.send({ to: 'kein-empfaenger', ...v }), TypeError);
});

test('mailKonfig: Port 465 secure, 587 STARTTLS, Passwort ohne Standard', () => {
  const leer = loadConfig({}).mail;
  assert.equal(leer.host, null);
  assert.equal(leer.port, 465);
  assert.equal(leer.secure, true);
  assert.equal(leer.password, null);
  assert.equal(leer.user, null);
  assert.equal(leer.from, MAIL_FROM_STANDARD);
  const k587 = mailKonfig({ SMTP_HOST: ' smtp.hostinger.com ', SMTP_PORT: '587', MAIL_FROM: 'X <x@saldwell.com>' });
  assert.equal(k587.host, 'smtp.hostinger.com');
  assert.equal(k587.port, 587);
  assert.equal(k587.secure, false);
  assert.equal(k587.from, 'X <x@saldwell.com>');
  assert.equal(mailKonfig({ SMTP_PORT: '2525', SMTP_SECURE: '1' }).secure, true);
  assert.equal(mailKonfig({ SMTP_SECURE: 'false' }).secure, false);
  assert.throws(() => mailKonfig({ SMTP_PORT: 'abc' }));
});

test('Neue Vorlagen (BPMN S02/S19/S20): Löschhinweis, „Das war ich nicht“, Abschluss nach dem Löschen', async () => {
  const V = await import('../mail/vorlagen.js');
  const texte = {
    de: /Ohne Bestätigung löschen wir das Konto nach 7 Tagen\./,
    en: /we delete the account after 7 days\./,
    tr: /7 gün sonra sileriz\./,
  };
  for (const [locale, muster] of Object.entries(texte)) assert.match(bestaetigungsMail({ locale, link: LINK }).text, muster);
  const ZURUECK = 'https://test.saldwell.com/konto/email-zurueck.html#token=abc';
  for (const locale of ['de', 'en', 'tr']) {
    const z = V.emailGeaendertMail({ locale, link: ZURUECK });
    assert.ok(z.text.includes(ZURUECK) && z.html.includes(`href="${ZURUECK}"`), locale);
    // Ohne Link bleibt der reine Hinweis
    assert.ok(!/https?:/.test(V.emailGeaendertMail({ locale }).text), locale);
    for (const modus of ['geloescht', 'geschlossen']) {
      const m = V.kontoGeloeschtMail({ locale, modus });
      assert.ok(m.subject && !/https?:\/\//.test(m.text), `${locale}/${modus}`);
      assert.match(m.html, new RegExp(`<html lang="${locale}">`));
      for (const teil of [m.subject, m.text]) assert.ok(!/[–—]/.test(teil), 'keine Gedankenstriche');
    }
  }
  assert.match(V.emailGeaendertMail({ locale: 'de', link: ZURUECK }).html, />Das war ich nicht</);
  assert.equal(V.kontoGeloeschtMail({ locale: 'de', modus: 'geschlossen' }).subject, 'Dein Saldwell-Zugang wurde gelöscht');
  assert.equal(V.kontoGeloeschtMail({ locale: 'de' }).subject, 'Dein Saldwell-Konto wurde gelöscht');
});
