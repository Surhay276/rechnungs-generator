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
      vor: ['Hallo,', 'bitte bestätige deine E-Mail-Adresse:'],
      knopf: 'E-Mail-Adresse bestätigen',
      nach: ['Der Link gilt 48 Stunden. Du hast dich nicht registriert? Dann ignoriere diese E-Mail.'],
    },
    en: {
      subject: 'Please confirm your email address',
      vor: ['Hello,', 'please confirm your email address:'],
      knopf: 'Confirm email address',
      nach: ['The link is valid for 48 hours. Did not sign up? Then ignore this email.'],
    },
    tr: {
      subject: 'Lütfen e-posta adresini doğrula',
      vor: ['Merhaba,', 'lütfen e-posta adresini doğrula:'],
      knopf: 'E-posta adresini doğrula',
      nach: ['Bağlantı 48 saat geçerlidir. Kaydolmadıysan bu e-postayı görmezden gel.'],
    },
  },
  reset: {
    de: {
      subject: 'Neues Passwort für Saldwell',
      vor: ['Hallo,', 'hier legst du dein neues Passwort fest:'],
      knopf: 'Neues Passwort festlegen',
      nach: ['Der Link gilt eine Stunde und nur einmal. Du hast nichts angefordert? Dann ignoriere diese E-Mail.'],
    },
    en: {
      subject: 'New password for Saldwell',
      vor: ['Hello,', 'set your new password here:'],
      knopf: 'Set new password',
      nach: ['The link is valid for one hour and works once. Did not request it? Then ignore this email.'],
    },
    tr: {
      subject: 'Saldwell için yeni şifre',
      vor: ['Merhaba,', 'yeni şifreni buradan belirle:'],
      knopf: 'Yeni şifre belirle',
      nach: ['Bağlantı bir saat ve yalnızca bir kez geçerlidir. Talep etmediysen bu e-postayı görmezden gel.'],
    },
  },
  bereitsRegistriert: {
    de: {
      subject: 'Du hast schon ein Saldwell-Konto',
      vor: ['Hallo,', 'mit dieser E-Mail-Adresse gibt es schon ein Konto. Melde dich einfach an:'],
      knopf: 'Zur Anmeldung',
      nach: ['Passwort vergessen? Auf der Anmeldeseite legst du ein neues fest. Warst du das nicht? Dann ignoriere diese E-Mail.'],
    },
    en: {
      subject: 'You already have a Saldwell account',
      vor: ['Hello,', 'there is already an account with this email address. Simply sign in:'],
      knopf: 'Go to sign in',
      nach: ['Forgot your password? You can set a new one on the sign in page. Was this not you? Then ignore this email.'],
    },
    tr: {
      subject: 'Zaten bir Saldwell hesabın var',
      vor: ['Merhaba,', 'bu e-posta adresiyle zaten bir hesap var. Giriş yapman yeterli:'],
      knopf: 'Girişe git',
      nach: ['Şifreni mi unuttun? Giriş sayfasında yenisini belirleyebilirsin. Bu sen değil miydin? O zaman bu e-postayı görmezden gel.'],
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
