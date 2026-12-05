// Mail an den Inhaber, wenn eine wiederkehrende Rechnung nicht wie geplant lief (C6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serieFehlerMail, SERIE_FEHLER_ARTEN } from '../mail/vorlagen.js';
import { fehlerMelden } from '../serien/lauf.js';

const LINK = 'https://test.saldwell.com/konto/serien.html';
const GEDANKENSTRICH = /[–—]/u;

test('serieFehlerMail: DE, EN, TR für jede Fehlerart, mit Link und ohne Gedankenstriche', () => {
  for (const locale of ['de', 'en', 'tr']) {
    for (const art of SERIE_FEHLER_ARTEN) {
      const m = serieFehlerMail({ locale, link: LINK, serie: 'Miete Büro', art, text: 'IBAN fehlt' });
      assert.match(m.subject, /Miete Büro/);
      assert.ok(m.text.includes(LINK));
      assert.ok(m.html.includes(LINK));
      assert.ok(m.text.includes('IBAN fehlt'));
      for (const teil of [m.subject, m.text, m.html]) assert.doesNotMatch(teil, GEDANKENSTRICH, `${locale}/${art}`);
    }
  }
});

test('serieFehlerMail: Name einzeilig im Betreff, HTML maskiert, unbekannte Art wirft', () => {
  const m = serieFehlerMail({ locale: 'de', link: LINK, serie: 'A\r\nBcc: x@y.de <b>', art: 'versand' });
  assert.doesNotMatch(m.subject, /[\r\n]/);
  assert.doesNotMatch(m.html, /<b>/);
  assert.throws(() => serieFehlerMail({ locale: 'de', link: LINK, serie: 'x', art: 'sonstwas' }), TypeError);
  assert.throws(() => serieFehlerMail({ locale: 'de', link: 'javascript:alert(1)', serie: 'x', art: 'versand' }));
});

/** Pool mit einer Serie; error_mail_art wie in der Datenbank. */
function falscherPool({ art = null, email = 'chef@example.com', locale = 'en' } = {}) {
  const zustand = { art, updates: 0 };
  return {
    zustand,
    async query(sql, p) {
      if (sql.startsWith('SELECT')) return [[{ name: 'Wartung', error_mail_art: zustand.art, email, locale }]];
      if (sql.includes('(error_mail_art IS NULL OR error_mail_art <> ?)')) {
        zustand.updates++;
        if (zustand.art === p[0]) return [{ affectedRows: 0 }];
        zustand.art = p[0];
        return [{ affectedRows: 1 }];
      }
      // Zurücksetzen nach fehlgeschlagener Mail
      if (zustand.art === p[2]) zustand.art = p[0];
      return [{ affectedRows: 1 }];
    },
  };
}

test('fehlerMelden: einmal je Serie und Fehlerart', async () => {
  const pool = falscherPool();
  const gesendet = [];
  const mailer = { send: async (m) => { gesendet.push(m); } };
  const args = { id: 's1', companyId: 'c1', art: 'versand', text: 'SMTP aus', mailer, appOrigin: 'https://test.saldwell.com' };
  assert.equal(await fehlerMelden(pool, args), true);
  assert.equal(await fehlerMelden(pool, args), false, 'gleiche Art: keine zweite Mail');
  assert.equal(gesendet.length, 1);
  assert.equal(gesendet[0].to, 'chef@example.com');
  assert.match(gesendet[0].subject, /Wartung/);
  assert.ok(gesendet[0].text.includes('https://test.saldwell.com/konto/serien.html'));
  // Andere Art: wieder eine Mail
  assert.equal(await fehlerMelden(pool, { ...args, art: 'entwurf' }), true);
  assert.equal(gesendet.length, 2);
});

test('fehlerMelden: Mail scheitert, Merker wird zurückgesetzt (nächster Lauf versucht es wieder)', async () => {
  const pool = falscherPool();
  const warnungen = [];
  const mailer = { send: async () => { throw new Error('SMTP weg'); } };
  const ok = await fehlerMelden(pool, { id: 's1', companyId: 'c1', art: 'erstellen', mailer, appOrigin: 'https://test.saldwell.com', log: { warn: (t) => warnungen.push(t) } });
  assert.equal(ok, false);
  assert.equal(pool.zustand.art, null);
  assert.equal(warnungen.length, 1);
});

test('fehlerMelden: ohne Mailer oder Adresse nichts tun', async () => {
  const pool = falscherPool();
  assert.equal(await fehlerMelden(pool, { id: 's1', companyId: 'c1', art: 'versand', mailer: null, appOrigin: 'https://x.de' }), false);
  assert.equal(await fehlerMelden(pool, { id: 's1', companyId: 'c1', art: 'versand', mailer: { send() {} }, appOrigin: '' }), false);
  assert.equal(pool.zustand.updates, 0);
});
