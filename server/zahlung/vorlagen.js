// Freundliche Zahlungserinnerung an den Endkunden (TP18), ohne Gebühren und Zinsen.
// Sprachen: de (Standard), en, tr. Sie-Ton wie auf den Rechnungen der App.
// Liefert { subject, text, html }; alles Dynamische im HTML wird escaped.
import { escapeHtml } from '../mail/vorlagen.js';
import { centsToDecimal } from '../../shared/money.js';
import { formatIBAN } from '../../shared/checks.js';
import { isValidIsoDate } from '../../shared/dates.js';

export const SPRACHEN = Object.freeze(['de', 'en', 'tr']);
const LOCALE = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' };

/** Betrag in Cent als Text der Sprache. Intl bekommt den Dezimaltext, nicht eine Gleitkommazahl. */
export function betragText(cents, waehrung, sprache) {
  const code = /^[A-Z]{3}$/.test(waehrung ?? '') ? waehrung : 'EUR';
  return new Intl.NumberFormat(LOCALE[sprache] ?? LOCALE.de, { style: 'currency', currency: code }).format(centsToDecimal(cents));
}

/** ISO-Datum als Text der Sprache (27.11.2026, 27/11/2026). */
export function datumText(iso, sprache) {
  if (!isValidIsoDate(iso)) return '';
  return new Intl.DateTimeFormat(LOCALE[sprache] ?? LOCALE.de, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));
}

const TEXTE = {
  de: {
    subject: (n) => `Zahlungserinnerung zur Rechnung ${n}`,
    anrede: 'Guten Tag,',
    einleitung: (n, d) => `sicher ist es im Alltag untergegangen: Zu unserer Rechnung ${n} vom ${d} ist noch ein Betrag offen.`,
    offen: 'Offener Betrag',
    faellig: 'Fällig seit',
    bitte: (n) => `Bitte überweisen Sie den offenen Betrag unter Angabe der Rechnungsnummer ${n}.`,
    konto: 'Unsere Bankverbindung',
    inhaber: 'Kontoinhaber',
    bank: 'Bank',
    anhang: 'Die Rechnung finden Sie noch einmal im Anhang.',
    gegenstandslos: 'Falls Sie schon bezahlt haben, betrachten Sie diese Nachricht bitte als gegenstandslos.',
    gruss: 'Freundliche Grüße',
  },
  en: {
    subject: (n) => `Payment reminder for invoice ${n}`,
    anrede: 'Hello,',
    einleitung: (n, d) => `this may simply have slipped through: an amount is still open on our invoice ${n} dated ${d}.`,
    offen: 'Amount due',
    faellig: 'Due since',
    bitte: (n) => `Please transfer the open amount, quoting the invoice number ${n}.`,
    konto: 'Our bank details',
    inhaber: 'Account holder',
    bank: 'Bank',
    anhang: 'You will find the invoice attached once more.',
    gegenstandslos: 'If you have already paid, please disregard this message.',
    gruss: 'Kind regards',
  },
  tr: {
    subject: (n) => `${n} numaralı fatura için ödeme hatırlatması`,
    anrede: 'Merhaba,',
    einleitung: (n, d) => `${d} tarihli ${n} numaralı faturamızda hâlâ açık bir tutar bulunmaktadır. Gözden kaçmış olabilir.`,
    offen: 'Açık tutar',
    faellig: 'Vade tarihi',
    bitte: (n) => `Lütfen açık tutarı fatura numarası ${n} ile birlikte havale ediniz.`,
    konto: 'Banka bilgilerimiz',
    inhaber: 'Hesap sahibi',
    bank: 'Banka',
    anhang: 'Faturayı tekrar ekte bulabilirsiniz.',
    gegenstandslos: 'Ödemeyi zaten yaptıysanız, lütfen bu mesajı dikkate almayınız.',
    gruss: 'Saygılarımızla',
  },
};

/**
 * @param {object} o
 * @param {'de'|'en'|'tr'} [o.sprache]
 * @param {string} o.firma       Name der Firma (Absender, Kontoinhaber)
 * @param {string} o.nummer      Rechnungsnummer
 * @param {string} o.datum       Rechnungsdatum (ISO)
 * @param {string|null} o.faellig Fälligkeit (ISO)
 * @param {number} o.offenCents  offener Betrag in Cent
 * @param {string} o.waehrung
 * @param {{ bank?: string, iban?: string, bic?: string }} [o.bankverbindung]
 * @param {boolean} [o.mitAnhang]
 * @returns {{ subject: string, text: string, html: string, sprache: string }}
 */
export function erinnerungsMail({ sprache = 'de', firma, nummer, datum, faellig, offenCents, waehrung, bankverbindung = {}, mitAnhang = false }) {
  const s = SPRACHEN.includes(sprache) ? sprache : 'de';
  const t = TEXTE[s];
  const name = String(firma ?? '').trim();
  const nr = String(nummer ?? '').trim();
  const betrag = betragText(offenCents, waehrung, s);
  const faelligText = datumText(faellig, s);
  const iban = typeof bankverbindung.iban === 'string' && bankverbindung.iban.trim() ? formatIBAN(bankverbindung.iban) : '';
  const konto = iban ? [
    name && [t.inhaber, name],
    bankverbindung.bank && [t.bank, String(bankverbindung.bank).trim()],
    ['IBAN', iban],
    bankverbindung.bic && ['BIC', String(bankverbindung.bic).trim()],
  ].filter(Boolean) : [];
  const eckdaten = [[t.offen, betrag], faelligText && [t.faellig, faelligText]].filter(Boolean);

  const zeilen = (paare) => paare.map(([k, v]) => `${k}: ${v}`).join('\n');
  const text = [
    t.anrede,
    t.einleitung(nr, datumText(datum, s)),
    zeilen(eckdaten),
    t.bitte(nr),
    konto.length ? `${t.konto}:\n${zeilen(konto)}` : null,
    mitAnhang ? t.anhang : null,
    t.gegenstandslos,
    `${t.gruss}\n${name}`,
  ].filter(Boolean).join('\n\n') + '\n';

  const p = (inhalt) => `<p style="margin:0 0 16px">${inhalt}</p>`;
  const tabelle = (paare) => `<table style="border-collapse:collapse;margin:0 0 16px">${paare.map(([k, v]) =>
    `<tr><td style="padding:2px 16px 2px 0;color:#555">${escapeHtml(k)}</td><td style="padding:2px 0">${escapeHtml(v)}</td></tr>`).join('')}</table>`;
  const html = `<!DOCTYPE html>
<html lang="${s}"><head><meta charset="utf-8"><title>${escapeHtml(t.subject(nr))}</title></head>
<body style="margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<div style="max-width:560px">
${p(escapeHtml(t.anrede))}
${p(escapeHtml(t.einleitung(nr, datumText(datum, s))))}
${tabelle(eckdaten)}
${p(escapeHtml(t.bitte(nr)))}
${konto.length ? `${p(`<strong>${escapeHtml(t.konto)}</strong>`)}${tabelle(konto)}` : ''}
${mitAnhang ? p(escapeHtml(t.anhang)) : ''}
${p(escapeHtml(t.gegenstandslos))}
${p(`${escapeHtml(t.gruss)}<br>${escapeHtml(name)}`)}
</div>
</body></html>
`;
  return { subject: t.subject(nr).slice(0, 250), text, html, sprache: s };
}
