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
      nach: ['Der Link gilt 48 Stunden. Ohne Bestätigung löschen wir das Konto nach 7 Tagen. Du hast dich nicht registriert? Dann ignoriere diese E-Mail.'],
    },
    en: {
      subject: 'Please confirm your email address',
      vor: ['Hello,', 'please confirm your email address:'],
      knopf: 'Confirm email address',
      nach: ['The link is valid for 48 hours. Without confirmation, we delete the account after 7 days. Did not sign up? Then ignore this email.'],
    },
    tr: {
      subject: 'Lütfen e-posta adresini doğrula',
      vor: ['Merhaba,', 'lütfen e-posta adresini doğrula:'],
      knopf: 'E-posta adresini doğrula',
      nach: ['Bağlantı 48 saat geçerlidir. Doğrulanmayan hesabı 7 gün sonra sileriz. Kaydolmadıysan bu e-postayı görmezden gel.'],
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
      vor: ['Hallo,', 'gerade wollte sich jemand mit deiner E-Mail-Adresse bei Saldwell registrieren. Dafür gibt es schon dein Konto. Warst du das? Dann melde dich einfach an:'],
      knopf: 'Zur Anmeldung',
      nach: ['Passwort vergessen? Auf der Anmeldeseite legst du ein neues fest. Warst du das nicht? Dann ignoriere diese E-Mail.'],
    },
    en: {
      subject: 'You already have a Saldwell account',
      vor: ['Hello,', 'someone just tried to sign up for Saldwell with your email address. You already have an account. Was it you? Then simply sign in:'],
      knopf: 'Go to sign in',
      nach: ['Forgot your password? You can set a new one on the sign in page. Was this not you? Then ignore this email.'],
    },
    tr: {
      subject: 'Zaten bir Saldwell hesabın var',
      vor: ['Merhaba,', 'az önce biri e-posta adresinle Saldwell’e kaydolmak istedi. Bu adresle zaten hesabın var. Sen miydin? O zaman giriş yapman yeterli:'],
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
export function baueHtml(sprache, t, link) {
  const l = link === null ? '' : escapeHtml(link);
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
    // Ohne Link (reine Hinweis-Mail) fallen Knopf und Adresszeile weg
    ...(link === null ? [] : [
      `<p style="margin:0 0 16px"><a href="${l}" style="display:inline-block;background:#1f4e79;color:#ffffff;text-decoration:none;font-size:15px;padding:12px 20px;border-radius:6px">${escapeHtml(t.knopf)}</a></p>`,
      `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#52606d;word-break:break-all"><a href="${l}" style="color:#1f4e79">${l}</a></p>`,
    ]),
    ...t.nach.map(absatz),
    `<p style="margin:0;font-size:15px;line-height:1.5;color:#1f2933">${gruss}</p>`,
    '</div>',
    `<p style="margin:16px 0 0;font-size:12px;color:#7b8794;text-align:center">${escapeHtml(FUSSZEILE)}</p>`,
    '</div></body></html>',
  ].join('\n');
}

export function baueText(sprache, t, link) {
  return [...t.vor, ...(link === null ? [] : [link]), ...t.nach, GRUSS[sprache].join('\n'), `${FUSSZEILE}`].join('\n\n') + '\n';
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

/**
 * Hinweis, dass zu dieser Adresse schon ein Konto existiert. Der Link zeigt auf die Anmeldung
 * (/konto/anmelden.html), nicht auf passwort-vergessen. Geht raus, wenn sich jemand mit einer schon
 * registrierten Adresse anmelden wollte (Registrierung antwortet 409 email_taken).
 */
export function bereitsRegistriertMail(opts) {
  return vorlage('bereitsRegistriert', opts);
}

// Kontodaten ändern (server/auth/kontodaten.js). Hinweis-Mails ohne Link haben kein knopf.
Object.assign(TEXTE, {
  emailAendern: {
    de: {
      subject: 'Bitte bestätige deine neue E-Mail-Adresse',
      vor: ['Hallo,', 'du möchtest diese Adresse für dein Saldwell-Konto nutzen. Bitte bestätige sie:'],
      knopf: 'Neue E-Mail-Adresse bestätigen',
      nach: ['Der Link gilt 24 Stunden. Bis dahin meldest du dich weiter mit deiner bisherigen Adresse an. Warst du das nicht? Dann ignoriere diese E-Mail.'],
    },
    en: {
      subject: 'Please confirm your new email address',
      vor: ['Hello,', 'you want to use this address for your Saldwell account. Please confirm it:'],
      knopf: 'Confirm new email address',
      nach: ['The link is valid for 24 hours. Until then, keep signing in with your current address. Was this not you? Then ignore this email.'],
    },
    tr: {
      subject: 'Lütfen yeni e-posta adresini doğrula',
      vor: ['Merhaba,', 'bu adresi Saldwell hesabın için kullanmak istiyorsun. Lütfen doğrula:'],
      knopf: 'Yeni e-posta adresini doğrula',
      nach: ['Bağlantı 24 saat geçerlidir. O zamana kadar mevcut adresinle giriş yapmaya devam et. Bu sen değil miydin? O zaman bu e-postayı görmezden gel.'],
    },
  },
  emailGeaendert: {
    de: {
      subject: 'Deine E-Mail-Adresse wurde geändert',
      vor: ['Hallo,', 'die E-Mail-Adresse deines Saldwell-Kontos wurde geändert. Ab jetzt meldest du dich mit der neuen Adresse an.'],
      nach: ['Warst du das nicht? Antworte auf diese E-Mail, wir helfen dir sofort.'],
    },
    en: {
      subject: 'Your email address was changed',
      vor: ['Hello,', 'the email address of your Saldwell account was changed. From now on, sign in with the new address.'],
      nach: ['Was this not you? Reply to this email and we will help you right away.'],
    },
    tr: {
      subject: 'E-posta adresin değiştirildi',
      vor: ['Merhaba,', 'Saldwell hesabının e-posta adresi değiştirildi. Bundan sonra yeni adresle giriş yap.'],
      nach: ['Bu sen değil miydin? Bu e-postayı yanıtla, sana hemen yardım edelim.'],
    },
  },
  passwortGeaendert: {
    de: {
      subject: 'Dein Passwort wurde geändert',
      vor: ['Hallo,', 'das Passwort deines Saldwell-Kontos wurde gerade geändert. Andere Geräte wurden abgemeldet.'],
      knopf: 'Passwort zurücksetzen',
      nach: ['Warst du das nicht? Setze dein Passwort über den Link sofort zurück und antworte auf diese E-Mail.'],
    },
    en: {
      subject: 'Your password was changed',
      vor: ['Hello,', 'the password of your Saldwell account was just changed. Other devices were signed out.'],
      knopf: 'Reset password',
      nach: ['Was this not you? Reset your password right away using the link and reply to this email.'],
    },
    tr: {
      subject: 'Şifren değiştirildi',
      vor: ['Merhaba,', 'Saldwell hesabının şifresi az önce değiştirildi. Diğer cihazlarda oturum kapatıldı.'],
      knopf: 'Şifreyi sıfırla',
      nach: ['Bu sen değil miydin? Bağlantıyla şifreni hemen sıfırla ve bu e-postayı yanıtla.'],
    },
  },
});

/** An die NEUE Adresse: Link zum Bestätigen der E-Mail-Änderung (24 h gültig, einmalig). */
export function emailAendernMail(opts) {
  return vorlage('emailAendern', opts);
}

/**
 * An die ALTE Adresse: Hinweis, dass die E-Mail geändert wurde. Mit link: Knopf „Das war ich nicht“
 * (macht die Änderung rückgängig, 7 Tage gültig, server/auth/kontodaten.js). Ohne link: nur Hinweis.
 */
export function emailGeaendertMail({ locale, link = null } = {}) {
  if (link !== null) return vorlage('emailGeaendertZurueck', { locale, link });
  const sprache = spracheVon(locale);
  const t = TEXTE.emailGeaendert[sprache];
  return { subject: t.subject, text: baueText(sprache, t, null), html: baueHtml(sprache, t, null) };
}

/** Hinweis nach einer Passwortänderung; link führt zu „Passwort vergessen“. */
export function passwortGeaendertMail(opts) {
  return vorlage('passwortGeaendert', opts);
}

// Code zum Löschen des Kontos (Schritt 2 nach dem Passwort). Nur Ziffern, 15 Minuten gültig.
const LOESCH_CODE = {
  de: {
    subject: 'Dein Code zum Löschen des Kontos: {code}',
    vor: ['Hallo,', 'du willst dein Saldwell-Konto löschen. Gib diesen Code in den Einstellungen ein:', '{code}',
      'Der Code gilt 15 Minuten.'],
    nach: ['Warst du das nicht? Dann ignoriere diese E-Mail und ändere dein Passwort. Ohne den Code wird nichts gelöscht.'],
  },
  en: {
    subject: 'Your code to delete your account: {code}',
    vor: ['Hello,', 'you want to delete your Saldwell account. Enter this code in the settings:', '{code}',
      'The code is valid for 15 minutes.'],
    nach: ['Was this not you? Ignore this email and change your password. Nothing is deleted without the code.'],
  },
  tr: {
    subject: 'Hesabını silmek için kodun: {code}',
    vor: ['Merhaba,', 'Saldwell hesabını silmek istiyorsun. Bu kodu ayarlarda gir:', '{code}',
      'Kod 15 dakika geçerlidir.'],
    nach: ['Bu sen değil miydin? Bu e-postayı yok say ve şifreni değiştir. Kod olmadan hiçbir şey silinmez.'],
  },
};

/** Code zum Löschen des Kontos (sechs Ziffern). */
export function kontoLoeschenCodeMail({ locale, code } = {}) {
  if (!/^\d{6}$/.test(String(code))) throw new TypeError('E-Mail-Vorlage: ungültiger Code');
  const sprache = spracheVon(locale);
  const roh = LOESCH_CODE[sprache];
  const ein = (x) => x.replace('{code}', code);
  const t = { subject: ein(roh.subject), vor: roh.vor.map(ein), nach: roh.nach };
  return { subject: t.subject, text: baueText(sprache, t, null), html: baueHtml(sprache, t, null) };
}

// BPMN-Lücken S19/S20 (Agent A): „Das war ich nicht“ nach der E-Mail-Änderung, Abschlussmail nach dem Löschen.
Object.assign(TEXTE, {
  emailGeaendertZurueck: {
    de: {
      subject: 'Deine E-Mail-Adresse wurde geändert',
      vor: ['Hallo,', 'die E-Mail-Adresse deines Saldwell-Kontos wurde geändert. Ab jetzt meldest du dich mit der neuen Adresse an.',
        'Warst du das nicht? Dann mach die Änderung hier rückgängig:'],
      knopf: 'Das war ich nicht',
      nach: ['Der Link gilt 7 Tage und nur einmal. Danach gilt wieder diese Adresse, alle Geräte werden abgemeldet und du legst ein neues Passwort fest.'],
    },
    en: {
      subject: 'Your email address was changed',
      vor: ['Hello,', 'the email address of your Saldwell account was changed. From now on, sign in with the new address.',
        'Was this not you? Then undo the change here:'],
      knopf: 'This was not me',
      nach: ['The link is valid for 7 days and works once. Afterwards this address applies again, all devices are signed out and you set a new password.'],
    },
    tr: {
      subject: 'E-posta adresin değiştirildi',
      vor: ['Merhaba,', 'Saldwell hesabının e-posta adresi değiştirildi. Bundan sonra yeni adresle giriş yap.',
        'Bu sen değil miydin? O zaman değişikliği buradan geri al:'],
      knopf: 'Bu ben değildim',
      nach: ['Bağlantı 7 gün ve yalnızca bir kez geçerlidir. Sonrasında yine bu adres geçerli olur, tüm cihazlarda oturum kapatılır ve yeni bir şifre belirlersin.'],
    },
  },
  kontoGeloescht: {
    de: {
      subject: 'Dein Saldwell-Konto wurde gelöscht',
      vor: ['Hallo,', 'dein Saldwell-Konto und alle Daten sind gelöscht.'],
      nach: ['Danke, dass du Saldwell genutzt hast. Warst du das nicht? Antworte auf diese E-Mail.'],
    },
    en: {
      subject: 'Your Saldwell account was deleted',
      vor: ['Hello,', 'your Saldwell account and all data have been deleted.'],
      nach: ['Thank you for using Saldwell. Was this not you? Reply to this email.'],
    },
    tr: {
      subject: 'Saldwell hesabın silindi',
      vor: ['Merhaba,', 'Saldwell hesabın ve tüm verilerin silindi.'],
      nach: ['Saldwell’i kullandığın için teşekkürler. Bu sen değil miydin? Bu e-postayı yanıtla.'],
    },
  },
  kontoGeschlossen: {
    de: {
      subject: 'Dein Saldwell-Zugang wurde gelöscht',
      vor: ['Hallo,', 'dein Zugang ist gelöscht. Deine abgeschlossenen Rechnungen liegen gesperrt im Archiv, solange das Steuerrecht ihre Aufbewahrung verlangt. Niemand kann sie mehr ändern oder abrufen.'],
      nach: ['Danke, dass du Saldwell genutzt hast. Warst du das nicht? Antworte auf diese E-Mail.'],
    },
    en: {
      subject: 'Your Saldwell access was deleted',
      vor: ['Hello,', 'your access has been deleted. Your finalised invoices remain locked in the archive for as long as tax law requires them to be kept. No one can change or retrieve them anymore.'],
      nach: ['Thank you for using Saldwell. Was this not you? Reply to this email.'],
    },
    tr: {
      subject: 'Saldwell erişimin silindi',
      vor: ['Merhaba,', 'erişimin silindi. Kesinleşmiş faturaların, vergi hukuku saklanmalarını gerektirdiği sürece arşivde kilitli kalır. Artık kimse onları değiştiremez veya açamaz.'],
      nach: ['Saldwell’i kullandığın için teşekkürler. Bu sen değil miydin? Bu e-postayı yanıtla.'],
    },
  },
});

/**
 * Abschluss nach „Konto löschen“ (server/datenschutz/index.js), ohne Link.
 * modus 'geschlossen': Archiv bleibt wegen der Aufbewahrungspflicht gesperrt, sonst 'geloescht'.
 */
export function kontoGeloeschtMail({ locale, modus } = {}) {
  const sprache = spracheVon(locale);
  const t = TEXTE[modus === 'geschlossen' ? 'kontoGeschlossen' : 'kontoGeloescht'][sprache];
  return { subject: t.subject, text: baueText(sprache, t, null), html: baueHtml(sprache, t, null) };
}

// Wiederkehrende Rechnung mit Problem (server/serien/lauf.js): an den Inhaber, einmal je Serie und Fehlerart.
// art: 'entwurf' (Pflichtangaben fehlten, Rechnung blieb Entwurf), 'versand' (abgeschlossen, Mail ging nicht raus),
// 'erstellen' (nicht erstellt, z. B. Monatsgrenze erreicht). {serie} ist der Name der Serie.
const SERIE_FEHLER = {
  de: {
    subject: 'Wiederkehrende Rechnung „{serie}“ braucht dich',
    hallo: 'Hallo,',
    art: {
      entwurf: 'bei der wiederkehrenden Rechnung „{serie}“ hat etwas gefehlt. Die neue Rechnung liegt deshalb als Entwurf bereit und wurde nicht abgeschlossen.',
      versand: 'die neue Rechnung aus „{serie}“ ist abgeschlossen, aber der Versand per E-Mail hat nicht geklappt. Schick sie bitte selbst.',
      erstellen: 'aus der wiederkehrenden Rechnung „{serie}“ konnte keine neue Rechnung erstellt werden.',
    },
    details: 'Was Saldwell dazu meldet: {text}',
    knopf: 'Serie ansehen',
    nach: ['Wir schreiben dir zu diesem Problem nur einmal. Die Serie läuft weiter.'],
  },
  en: {
    subject: 'Recurring invoice “{serie}” needs your attention',
    hallo: 'Hello,',
    art: {
      entwurf: 'something was missing in the recurring invoice “{serie}”. The new invoice is waiting as a draft and was not finalized.',
      versand: 'the new invoice from “{serie}” is finalized, but sending it by email did not work. Please send it yourself.',
      erstellen: 'no new invoice could be created from the recurring invoice “{serie}”.',
    },
    details: 'What Saldwell reports (in German): {text}',
    knopf: 'View series',
    nach: ['We only write to you once about this problem. The series keeps running.'],
  },
  tr: {
    subject: '“{serie}” tekrarlayan faturası ilgini bekliyor',
    hallo: 'Merhaba,',
    art: {
      entwurf: '“{serie}” tekrarlayan faturasında bir şey eksikti. Yeni fatura bu yüzden taslak olarak bekliyor ve kesinleştirilmedi.',
      versand: '“{serie}” serisinden yeni fatura kesinleştirildi, ancak e-postayla gönderilemedi. Lütfen kendin gönder.',
      erstellen: '“{serie}” tekrarlayan faturasından yeni fatura oluşturulamadı.',
    },
    details: 'Saldwell’in bildirdiği (Almanca): {text}',
    knopf: 'Seriyi görüntüle',
    nach: ['Bu sorun hakkında sana yalnızca bir kez yazıyoruz. Seri çalışmaya devam ediyor.'],
  },
};

export const SERIE_FEHLER_ARTEN = Object.freeze(['entwurf', 'versand', 'erstellen']);

/** Mail an den Inhaber, wenn eine wiederkehrende Rechnung nicht wie geplant lief. link: Seite der Serien. */
export function serieFehlerMail({ locale, link, serie, art, text } = {}) {
  if (!SERIE_FEHLER_ARTEN.includes(art)) throw new TypeError('E-Mail-Vorlage: unbekannte Fehlerart');
  pruefeLink(link);
  const sprache = spracheVon(locale);
  const roh = SERIE_FEHLER[sprache];
  const name = [...String(serie ?? '').replace(/\s+/g, ' ').trim()].slice(0, 120).join('') || 'Serie';
  const ein = (x) => x.replaceAll('{serie}', name);
  const detail = [...String(text ?? '').trim()].slice(0, 500).join('');
  const t = {
    subject: ein(roh.subject),
    vor: [roh.hallo, ein(roh.art[art]), ...(detail ? [roh.details.replace('{text}', detail)] : [])],
    knopf: roh.knopf,
    nach: roh.nach,
  };
  return { subject: t.subject, text: baueText(sprache, t, link), html: baueHtml(sprache, t, link) };
}
