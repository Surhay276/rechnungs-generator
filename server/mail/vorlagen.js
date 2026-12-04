// E-Mail-Vorlagen für das Konto (Bestätigung, Passwort-Reset, Konto existiert schon).
// Sprachen: de (Standard), en, tr. Jede Vorlage liefert { subject, text, html }.
// Regeln: kurz, freundlich, im Deutschen Du-Form, keine Gedankenstriche.
// Der Link wird im HTML immer escaped und muss mit http:// oder https:// beginnen.

const SPRACHEN = ['de', 'en', 'tr'];
const FUSSZEILE = 'Saldwell by Surhay.Design';

/** 'de-DE', 'EN', undefined → 'de' | 'en' | 'tr' (Fallback de). */
export function spracheVon(locale) {
  const kurz = String(locale || '').trim().slice(0, 2).toLowerCase();
  return SPRACHEN.includes(kurz) ? kurz : 'de';
}

/** Escaping für HTML-Text und Attributwerte. */
export function escapeHtml(wert) {
  return String(wert)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function pruefeLink(link) {
  if (typeof link !== 'string' || !/^https?:\/\/[^\s]+$/i.test(link)) {
    throw new TypeError('E-Mail-Vorlage: ungültiger Link');
  }
  return link;
}

// Texte je Vorlage und Sprache: Betreff, Absätze vor dem Link, Knopftext, Absätze nach dem Link.
const TEXTE = {
  bestaetigung: {
    de: {
      subject: 'Bitte bestätige deine E-Mail-Adresse',
      vor: ['Hallo,', 'schön, dass du dich bei Saldwell registriert hast. Bitte bestätige deine E-Mail-Adresse mit diesem Link:'],
      knopf: 'E-Mail-Adresse bestätigen',
      nach: ['Der Link ist 48 Stunden gültig. Falls du dich nicht registriert hast, kannst du diese E-Mail einfach ignorieren.'],
    },
    en: {
      subject: 'Please confirm your email address',
      vor: ['Hello,', 'thanks for signing up for Saldwell. Please confirm your email address with this link:'],
      knopf: 'Confirm email address',
      nach: ['The link is valid for 48 hours. If you did not sign up, you can simply ignore this email.'],
    },
    tr: {
      subject: 'Lütfen e-posta adresini doğrula',
      vor: ['Merhaba,', 'Saldwell\'e kaydolduğun için teşekkürler. Lütfen bu bağlantıyla e-posta adresini doğrula:'],
      knopf: 'E-posta adresini doğrula',
      nach: ['Bağlantı 48 saat geçerlidir. Kaydolmadıysan bu e-postayı görmezden gelebilirsin.'],
    },
  },
  reset: {
    de: {
      subject: 'Neues Passwort für Saldwell',
      vor: ['Hallo,', 'du hast ein neues Passwort für Saldwell angefordert. Mit diesem Link legst du es fest:'],
      knopf: 'Neues Passwort festlegen',
      nach: ['Der Link ist eine Stunde gültig und funktioniert nur einmal. Hast du kein neues Passwort angefordert? Dann ignoriere diese E-Mail einfach, dein Passwort bleibt unverändert.'],
    },
    en: {
      subject: 'New password for Saldwell',
      vor: ['Hello,', 'you requested a new password for Saldwell. Use this link to set it:'],
      knopf: 'Set new password',
      nach: ['The link is valid for one hour and works only once. If you did not request a new password, just ignore this email. Your password stays the same.'],
    },
    tr: {
      subject: 'Saldwell için yeni şifre',
      vor: ['Merhaba,', 'Saldwell için yeni bir şifre talep ettin. Bu bağlantıyla yeni şifreni belirleyebilirsin:'],
      knopf: 'Yeni şifre belirle',
      nach: ['Bağlantı bir saat geçerlidir ve yalnızca bir kez kullanılabilir. Yeni şifre talep etmediysen bu e-postayı görmezden gel. Şifren değişmeden kalır.'],
    },
  },
  bereitsRegistriert: {
    de: {
      subject: 'Du hast schon ein Saldwell-Konto',
      vor: ['Hallo,', 'gerade wollte jemand mit dieser E-Mail-Adresse ein neues Konto bei Saldwell anlegen. Du hast aber schon eines. Melde dich einfach an. Falls du dein Passwort vergessen hast, kannst du dort ein neues festlegen:'],
      knopf: 'Zur Anmeldung',
      nach: ['Warst du das nicht? Dann kannst du diese E-Mail ignorieren, an deinem Konto ändert sich nichts.'],
    },
    en: {
      subject: 'You already have a Saldwell account',
      vor: ['Hello,', 'someone just tried to create a new Saldwell account with this email address. You already have one. Simply sign in. If you forgot your password, you can set a new one there:'],
      knopf: 'Go to sign in',
      nach: ['Was this not you? Then you can ignore this email. Nothing changes in your account.'],
    },
    tr: {
      subject: 'Zaten bir Saldwell hesabın var',
      vor: ['Merhaba,', 'az önce biri bu e-posta adresiyle Saldwell\'de yeni bir hesap açmak istedi. Ancak zaten bir hesabın var. Giriş yapman yeterli. Şifreni unuttuysan orada yenisini belirleyebilirsin:'],
      knopf: 'Girişe git',
      nach: ['Bu sen değil miydin? O zaman bu e-postayı görmezden gelebilirsin. Hesabında hiçbir şey değişmez.'],
    },
  },
};

const GRUSS = {
  de: ['Viele Grüße', 'Dein Saldwell-Team'],
  en: ['Best regards', 'Your Saldwell team'],
  tr: ['Sevgiler', 'Saldwell ekibi'],
};

// Einfaches HTML mit Inline-Styles (viele Mailprogramme ignorieren <style>).
function baueHtml(sprache, t, link) {
  const l = escapeHtml(link);
  const absatz = (s) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#1f2933">${escapeHtml(s)}</p>`;
  const gruss = GRUSS[sprache].map(escapeHtml).join('<br>');
  return [
    '<!doctype html>',
    `<html lang="${sprache}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(t.subject)}</title></head>`,
    '<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif">',
    '<div style="max-width:560px;margin:0 auto;padding:24px 16px">',
    '<div style="background:#ffffff;border-radius:8px;padding:28px 24px">',
    '<p style="margin:0 0 20px;font-size:20px;font-weight:bold;color:#1f2933">Saldwell</p>',
    ...t.vor.map(absatz),
    `<p style="margin:0 0 16px"><a href="${l}" style="display:inline-block;background:#1f4e79;color:#ffffff;text-decoration:none;font-size:15px;padding:12px 20px;border-radius:6px">${escapeHtml(t.knopf)}</a></p>`,
    `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#52606d;word-break:break-all"><a href="${l}" style="color:#1f4e79">${l}</a></p>`,
    ...t.nach.map(absatz),
    `<p style="margin:0;font-size:15px;line-height:1.5;color:#1f2933">${gruss}</p>`,
    '</div>',
    `<p style="margin:16px 0 0;font-size:12px;color:#7b8794;text-align:center">${escapeHtml(FUSSZEILE)}</p>`,
    '</div></body></html>',
  ].join('\n');
}

function baueText(sprache, t, link) {
  return [...t.vor, link, ...t.nach, GRUSS[sprache].join('\n'), `${FUSSZEILE}`].join('\n\n') + '\n';
}

function vorlage(name, { locale, link } = {}) {
  const sprache = spracheVon(locale);
  const t = TEXTE[name][sprache];
  pruefeLink(link);
  return { subject: t.subject, text: baueText(sprache, t, link), html: baueHtml(sprache, t, link) };
}

/** Bestätigung der E-Mail-Adresse nach der Registrierung (Link 48 h gültig). */
export function bestaetigungsMail(opts) {
  return vorlage('bestaetigung', opts);
}

/** Link zum Festlegen eines neuen Passworts (1 h gültig, einmalig). */
export function resetMail(opts) {
  return vorlage('reset', opts);
}

/** Hinweis, dass zu dieser Adresse schon ein Konto existiert (Link z. B. zur Anmeldung). */
export function bereitsRegistriertMail(opts) {
  return vorlage('bereitsRegistriert', opts);
}
