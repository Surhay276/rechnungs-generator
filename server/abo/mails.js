// E-Mails rund ums Abo (Phase H). Sprachen de (Standard), en, tr nach users.locale.
// Aufbau und Stil wie server/mail/vorlagen.js (gleiches HTML, gleiche Signatur): kurz, freundlich,
// Du-Form, keine Gedankenstriche. Jede Vorlage liefert { subject, text, html }.
import { spracheVon, baueHtml, baueText } from '../mail/vorlagen.js';
import { UPGRADE_URL } from '../plus/tarif.js';

const DATUM_LOCALE = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' };

/** Datum in Berliner Zeit, lang ausgeschrieben in der Sprache der Mail. */
export function datumText(datum, sprache = 'de') {
  return new Intl.DateTimeFormat(DATUM_LOCALE[sprache] ?? 'de-DE', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin',
  }).format(datum);
}

/** Absoluter Link auf „Tarif und Abo“: APP_ORIGIN + /konto/abo.html. */
export function aboLink(appOrigin) {
  const basis = String(appOrigin ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+$/i.test(basis)) throw new TypeError('Abo-Mail: APP_ORIGIN fehlt oder ist ungültig');
  return `${basis}${UPGRADE_URL}`;
}

const TEXTE = {
  testphaseEndet: {
    de: (d) => ({
      subject: 'Deine Testphase von Saldwell Plus endet bald',
      vor: [
        'Hallo,',
        `deine 30 Tage Saldwell Plus zum Testen enden am ${d}. Danach arbeitest du mit Saldwell Free weiter: Deine Rechnungen, Kunden und dein Archiv bleiben vollständig erhalten. Neue Rechnungen gehen dann bis zur Grenze von Free, die Plus-Funktionen pausieren.`,
        'Wenn du Plus oder Pro weiter nutzen möchtest, wählst du hier deinen Tarif:',
      ],
      knopf: 'Tarif wählen',
      nach: ['Es wird nichts automatisch abgebucht. Ohne Bestellung bleibt dein Konto kostenlos.'],
    }),
    en: (d) => ({
      subject: 'Your Saldwell Plus trial ends soon',
      vor: [
        'Hello,',
        `your 30 day Saldwell Plus trial ends on ${d}. After that you continue with Saldwell Free: your invoices, customers and archive stay as they are. New invoices are then possible up to the Free limit, and the Plus features pause.`,
        'If you want to keep using Plus or Pro, choose your plan here:',
      ],
      knopf: 'Choose plan',
      nach: ['Nothing is charged automatically. Without an order, your account stays free.'],
    }),
    tr: (d) => ({
      subject: 'Saldwell Plus deneme süren yakında bitiyor',
      vor: [
        'Merhaba,',
        `30 günlük Saldwell Plus deneme süren ${d} tarihinde bitiyor. Sonrasında Saldwell Free ile devam edersin: faturaların, müşterilerin ve arşivin olduğu gibi kalır. Yeni faturalar Free sınırına kadar mümkündür, Plus özellikleri durur.`,
        'Plus veya Pro kullanmaya devam etmek istersen planını buradan seç:',
      ],
      knopf: 'Plan seç',
      nach: ['Otomatik olarak hiçbir ücret alınmaz. Sipariş vermezsen hesabın ücretsiz kalır.'],
    }),
  },
};

/**
 * Hinweis 7 Tage vor Ende der Testphase (server/abo/testphase.js).
 * @param {{ locale?: string, testEndetAm: Date, appOrigin: string }} o
 */
export function testphaseEndetMail({ locale, testEndetAm, appOrigin }) {
  const sprache = spracheVon(locale);
  const link = aboLink(appOrigin);
  const t = TEXTE.testphaseEndet[sprache](datumText(testEndetAm, sprache));
  return { subject: t.subject, text: baueText(sprache, t, link), html: baueHtml(sprache, t, link) };
}
