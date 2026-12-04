// E-Mail-Vorlage für Einladungen ins Team (Phase G, Teil 2). Sprachen: de (Standard), en, tr.
// Geht an die eingeladene Person: kurz, menschlich, im Deutschen Du-Form, keine Gedankenstriche.
// Liefert { subject, text, html }. Firmenname und Einladende werden im HTML escaped, im Betreff
// ohne Steuerzeichen; der Link muss mit http:// oder https:// beginnen.
import { escapeHtml, spracheVon } from '../mail/vorlagen.js';

const FUSSZEILE = 'Saldwell by Surhay.Design';
export const EINLADUNG_GUELTIG_TAGE = 7;

/** Steuerzeichen (z. B. Zeilenumbrüche) durch Leerzeichen ersetzen, kürzen, nie leer. */
export function einzeilig(wert, max = 120, ersatz = '') {
  const s = String(wert ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const kurz = [...s].slice(0, max).join('');
  return kurz || ersatz;
}

function pruefeLink(link) {
  if (typeof link !== 'string' || !/^https?:\/\/[^\s]+$/i.test(link)) {
    throw new TypeError('E-Mail-Vorlage: ungültiger Link');
  }
  return link;
}

// Texte je Sprache. {wer} = einladende Person, {firma} = Firmenname, {tage} = Gültigkeit.
const TEXTE = {
  de: {
    subject: '{wer} lädt dich zu {firma} bei Saldwell ein',
    hallo: 'Hallo,',
    member: '{wer} hat dich eingeladen, bei {firma} in Saldwell mitzuarbeiten. Du kannst dort Rechnungen und Angebote schreiben und verschicken.',
    accountant: '{wer} hat dich als Steuerberatung für {firma} zu Saldwell eingeladen. Du siehst dort alle Rechnungen und kannst sie exportieren, zum Beispiel für DATEV. Ändern kannst du nichts.',
    weiter: 'Mit diesem Link schaust du dir die Einladung an und nimmst sie an:',
    knopf: 'Einladung ansehen',
    nach: 'Der Link ist {tage} Tage gültig. Hast du noch kein Konto, legst du dort einfach eins an. Kennst du {wer} nicht? Dann ignoriere diese E-Mail, es passiert nichts.',
    gruss: ['Viele Grüße', 'Dein Saldwell-Team'],
  },
  en: {
    subject: '{wer} invited you to {firma} on Saldwell',
    hallo: 'Hello,',
    member: '{wer} invited you to work with {firma} on Saldwell. You can write and send invoices and quotes there.',
    accountant: '{wer} invited you to Saldwell as the tax advisor for {firma}. You can see all invoices there and export them, for example for DATEV. You cannot change anything.',
    weiter: 'Use this link to view and accept the invitation:',
    knopf: 'View invitation',
    nach: 'The link is valid for {tage} days. If you do not have an account yet, you can create one there. Don\'t know {wer}? Then just ignore this email, nothing will happen.',
    gruss: ['Best regards', 'Your Saldwell team'],
  },
  tr: {
    subject: '{wer} seni Saldwell\'de {firma} ekibine davet etti',
    hallo: 'Merhaba,',
    member: '{wer} seni Saldwell\'de {firma} ile birlikte çalışmaya davet etti. Orada fatura ve teklif yazıp gönderebilirsin.',
    accountant: '{wer} seni {firma} için mali müşavir olarak Saldwell\'e davet etti. Orada tüm faturaları görebilir ve örneğin DATEV için dışa aktarabilirsin. Hiçbir şeyi değiştiremezsin.',
    weiter: 'Bu bağlantıyla daveti görüp kabul edebilirsin:',
    knopf: 'Daveti gör',
    nach: 'Bağlantı {tage} gün geçerlidir. Henüz hesabın yoksa orada kolayca bir hesap açabilirsin. {wer} kişisini tanımıyor musun? O zaman bu e-postayı görmezden gel, hiçbir şey olmaz.',
    gruss: ['Sevgiler', 'Saldwell ekibi'],
  },
};

const fuelle = (vorlage, werte) => vorlage.replace(/\{(wer|firma|tage)\}/gu, (_, k) => String(werte[k]));

/**
 * Einladung ins Team.
 * @param {{ locale?: string, link: string, firma: string, einladender: string, rolle: 'member'|'accountant' }} opts
 */
export function einladungsMail({ locale, link, firma, einladender, rolle } = {}) {
  const sprache = spracheVon(locale);
  const t = TEXTE[sprache];
  pruefeLink(link);
  if (rolle !== 'member' && rolle !== 'accountant') throw new TypeError('E-Mail-Vorlage: unbekannte Rolle');
  const werte = { wer: einzeilig(einladender, 120, 'Saldwell'), firma: einzeilig(firma, 120, 'Saldwell'), tage: EINLADUNG_GUELTIG_TAGE };
  const subject = einzeilig(fuelle(t.subject, werte), 200);
  const absaetze = [t.hallo, fuelle(t[rolle], werte), t.weiter];
  const nach = fuelle(t.nach, werte);

  const text = [...absaetze, link, nach, t.gruss.join('\n'), FUSSZEILE].join('\n\n') + '\n';

  const l = escapeHtml(link);
  const absatz = (s) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#1f2933">${escapeHtml(s)}</p>`;
  const html = [
    '<!doctype html>',
    `<html lang="${sprache}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>`,
    '<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif">',
    '<div style="max-width:560px;margin:0 auto;padding:24px 16px">',
    '<div style="background:#ffffff;border-radius:8px;padding:28px 24px">',
    '<p style="margin:0 0 20px;font-size:20px;font-weight:bold;color:#1f2933">Saldwell</p>',
    ...absaetze.map(absatz),
    `<p style="margin:0 0 16px"><a href="${l}" style="display:inline-block;background:#1f4e79;color:#ffffff;text-decoration:none;font-size:15px;padding:12px 20px;border-radius:6px">${escapeHtml(t.knopf)}</a></p>`,
    `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#52606d;word-break:break-all"><a href="${l}" style="color:#1f4e79">${l}</a></p>`,
    absatz(nach),
    `<p style="margin:0;font-size:15px;line-height:1.5;color:#1f2933">${t.gruss.map(escapeHtml).join('<br>')}</p>`,
    '</div>',
    `<p style="margin:16px 0 0;font-size:12px;color:#7b8794;text-align:center">${escapeHtml(FUSSZEILE)}</p>`,
    '</div></body></html>',
  ].join('\n');

  return { subject, text, html };
}
