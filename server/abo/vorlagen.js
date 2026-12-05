// Mail-Vorlagen für Stripe und die Vertrags-Knöpfe (Phase H, Teil B): Zahlung fehlgeschlagen,
// Eingangsbestätigung für Kündigung (§ 312k BGB) und Widerruf (§ 356a BGB), interne Kopie an kontakt@.
// Sprachen de (Standard), en, tr. Jede Vorlage liefert { subject, text, html }.
// Regeln: kurz, freundlich, Du-Form, keine Gedankenstriche. Alles Variable im HTML wird escaped.
import { escapeHtml, spracheVon } from '../mail/vorlagen.js';

const FUSSZEILE = 'Saldwell by Surhay.Design';
const GRUSS = {
  de: ['Viele Grüße', 'Dein Saldwell-Team'],
  en: ['Best regards', 'Your Saldwell team'],
  tr: ['Sevgiler', 'Saldwell ekibi'],
};
const INTL = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' };

/** Datum und Uhrzeit in Berliner Zeit, z. B. „05.12.2026, 14:03:12 (Berlin)“. */
export function zeitpunktText(datum, sprache = 'de') {
  const s = spracheVon(sprache);
  const text = new Intl.DateTimeFormat(INTL[s], {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(datum);
  return `${text} (${s === 'en' ? 'Berlin time' : s === 'tr' ? 'Berlin saati' : 'Berliner Zeit'})`;
}

/** Nur das Datum in Berliner Zeit, z. B. „05.12.2026“. */
export function datumText(datum, sprache = 'de') {
  const s = spracheVon(sprache);
  return new Intl.DateTimeFormat(INTL[s], { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(datum);
}

/** Betrag in Euro mit Komma (aus Cent, ohne Gleitkomma). */
export function euroText(cents) {
  const n = BigInt(cents);
  const neg = n < 0n;
  const b = neg ? -n : n;
  return `${neg ? '-' : ''}${b / 100n},${String(b % 100n).padStart(2, '0')} €`;
}

function pruefeLink(link) {
  if (link !== null && (typeof link !== 'string' || !/^https?:\/\/[^\s]+$/i.test(link))) {
    throw new TypeError('E-Mail-Vorlage: ungültiger Link');
  }
}

/**
 * Baut eine Mail aus Absätzen, optional einer Liste „Feld: Wert“ und einem Link.
 * @param {{ sprache: string, subject: string, vor: string[], felder?: Array<[string, string]>, link?: string|null,
 *           knopf?: string, nach?: string[], gruss?: boolean }} t
 */
export function baueMail({ sprache, subject, vor, felder = [], link = null, knopf = '', nach = [], gruss = true }) {
  const s = spracheVon(sprache);
  pruefeLink(link);
  const absatz = (x) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#1f2933">${escapeHtml(x)}</p>`;
  const tabelle = felder.length
    ? `<table style="border-collapse:collapse;margin:0 0 16px;font-size:14px;color:#1f2933">${felder.map(([k, v]) => (
      `<tr><td style="padding:4px 12px 4px 0;vertical-align:top;color:#52606d">${escapeHtml(k)}</td><td style="padding:4px 0;white-space:pre-wrap">${escapeHtml(v)}</td></tr>`)).join('')}</table>`
    : '';
  const l = link ? escapeHtml(link) : '';
  const html = [
    '<!doctype html>',
    `<html lang="${s}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>`,
    '<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif">',
    '<div style="max-width:560px;margin:0 auto;padding:24px 16px">',
    '<div style="background:#ffffff;border-radius:8px;padding:28px 24px">',
    '<p style="margin:0 0 20px;font-size:20px;font-weight:bold;color:#1f2933">Saldwell</p>',
    ...vor.map(absatz),
    tabelle,
    ...(link ? [
      `<p style="margin:0 0 16px"><a href="${l}" style="display:inline-block;background:#1f4e79;color:#ffffff;text-decoration:none;font-size:15px;padding:12px 20px;border-radius:6px">${escapeHtml(knopf)}</a></p>`,
      `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#52606d;word-break:break-all"><a href="${l}" style="color:#1f4e79">${l}</a></p>`,
    ] : []),
    ...nach.map(absatz),
    gruss ? `<p style="margin:0;font-size:15px;line-height:1.5;color:#1f2933">${GRUSS[s].map(escapeHtml).join('<br>')}</p>` : '',
    '</div>',
    `<p style="margin:16px 0 0;font-size:12px;color:#7b8794;text-align:center">${escapeHtml(FUSSZEILE)}</p>`,
    '</div></body></html>',
  ].filter(Boolean).join('\n');
  const text = [
    ...vor,
    ...(felder.length ? [felder.map(([k, v]) => `${k}: ${v}`).join('\n')] : []),
    ...(link ? [link] : []),
    ...nach,
    ...(gruss ? [GRUSS[s].join('\n')] : []),
    FUSSZEILE,
  ].join('\n\n') + '\n';
  return { subject, text, html };
}

// ---------- Zahlung fehlgeschlagen (invoice.payment_failed) ----------

const ZAHLUNG = {
  de: {
    subject: 'Deine Zahlung für Saldwell hat nicht geklappt',
    vor: (b) => ['Hallo,', `die Zahlung für dein Saldwell-Abo${b ? ` über ${b}` : ''} hat leider nicht geklappt. Stripe versucht es in den nächsten Tagen noch einmal.`, 'Bitte prüf deine Zahlungsart oder wähl eine andere:'],
    knopf: 'Zahlungsart prüfen',
    nach: ['Bis dahin kannst du Saldwell wie gewohnt nutzen. Klappt die Zahlung gar nicht, endet das Abo und dein Konto wechselt in den Lesemodus. Deine Daten bleiben erhalten.'],
  },
  en: {
    subject: 'Your payment for Saldwell did not go through',
    vor: (b) => ['Hello,', `the payment for your Saldwell subscription${b ? ` of ${b}` : ''} did not go through. Stripe will try again over the next few days.`, 'Please check your payment method or choose another one:'],
    knopf: 'Check payment method',
    nach: ['Until then you can use Saldwell as usual. If the payment keeps failing, the subscription ends and your account switches to read mode. Your data stays safe.'],
  },
  tr: {
    subject: 'Saldwell ödemen gerçekleşmedi',
    vor: (b) => ['Merhaba,', `Saldwell aboneliğin için${b ? ` ${b} tutarındaki` : ''} ödeme maalesef gerçekleşmedi. Stripe önümüzdeki günlerde tekrar deneyecek.`, 'Lütfen ödeme yöntemini kontrol et veya başka bir yöntem seç:'],
    knopf: 'Ödeme yöntemini kontrol et',
    nach: ['O zamana kadar Saldwell’i her zamanki gibi kullanabilirsin. Ödeme hiç gerçekleşmezse abonelik sona erer ve hesabın okuma moduna geçer. Verilerin korunur.'],
  },
};

/** Mail an den Kunden bei invoice.payment_failed. link: Seite „Tarif und Abo“. */
export function zahlungFehlgeschlagenMail({ locale, link, betragCents = null }) {
  const s = spracheVon(locale);
  const t = ZAHLUNG[s];
  const b = Number.isInteger(betragCents) && betragCents > 0 ? euroText(betragCents) : null;
  return baueMail({ sprache: s, subject: t.subject, vor: t.vor(b), link, knopf: t.knopf, nach: t.nach });
}

// ---------- Eingangsbestätigung Kündigung und Widerruf ----------

const VERTRAG = {
  de: {
    kuendigung: 'Eingangsbestätigung deiner Kündigung',
    widerruf: 'Eingangsbestätigung deines Widerrufs',
    einleitung: { kuendigung: 'deine Kündigung ist bei uns eingegangen. Hier ist ihr Inhalt:', widerruf: 'dein Widerruf ist bei uns eingegangen. Hier ist sein Inhalt:' },
    felder: {
      eingang: 'Eingegangen am', art: 'Art', name: 'Name', email: 'E-Mail', vertrag: 'Vertrag', zeitpunkt: 'Gewünschtes Ende', grund: 'Grund',
    },
    arten: { ordentlich: 'ordentliche Kündigung', ausserordentlich: 'außerordentliche Kündigung' },
    naechstmoeglich: 'zum nächstmöglichen Zeitpunkt',
    ergebnis: {
      gekuendigt: (d) => `Dein Abo endet zum ${d}. Bis dahin kannst du Saldwell weiter nutzen. Danach wechselt dein Konto in den Lesemodus, deine Daten bleiben erhalten.`,
      beendet: 'Dein Abo haben wir sofort beendet. Den bereits gezahlten Betrag erstatten wir dir. Darum kümmern wir uns und melden uns bei dir.',
      pruefung: 'Wir prüfen deine Nachricht und melden uns innerhalb von drei Werktagen bei dir.',
      ohne: 'Wir ordnen deine Nachricht deinem Vertrag zu und melden uns, falls wir noch etwas von dir brauchen.',
    },
    schluss: 'Bitte bewahr diese E-Mail als Nachweis auf.',
  },
  en: {
    kuendigung: 'Confirmation of receipt of your cancellation',
    widerruf: 'Confirmation of receipt of your withdrawal',
    einleitung: { kuendigung: 'we have received your cancellation. Here is its content:', widerruf: 'we have received your withdrawal. Here is its content:' },
    felder: {
      eingang: 'Received on', art: 'Type', name: 'Name', email: 'Email', vertrag: 'Contract', zeitpunkt: 'Requested end', grund: 'Reason',
    },
    arten: { ordentlich: 'ordinary cancellation', ausserordentlich: 'extraordinary cancellation' },
    naechstmoeglich: 'at the earliest possible date',
    ergebnis: {
      gekuendigt: (d) => `Your subscription ends on ${d}. Until then you can keep using Saldwell. Afterwards your account switches to read mode, your data stays safe.`,
      beendet: 'We have ended your subscription immediately. We will refund the amount you already paid and get back to you.',
      pruefung: 'We are reviewing your message and will get back to you within three working days.',
      ohne: 'We will match your message to your contract and contact you if we need anything else.',
    },
    schluss: 'Please keep this email as proof.',
  },
  tr: {
    kuendigung: 'Fesih bildiriminin alındı onayı',
    widerruf: 'Cayma bildiriminin alındı onayı',
    einleitung: { kuendigung: 'fesih bildirimin bize ulaştı. İçeriği şöyle:', widerruf: 'cayma bildirimin bize ulaştı. İçeriği şöyle:' },
    felder: {
      eingang: 'Alınma zamanı', art: 'Tür', name: 'Ad', email: 'E-posta', vertrag: 'Sözleşme', zeitpunkt: 'İstenen bitiş', grund: 'Gerekçe',
    },
    arten: { ordentlich: 'olağan fesih', ausserordentlich: 'olağanüstü fesih' },
    naechstmoeglich: 'mümkün olan en erken tarihte',
    ergebnis: {
      gekuendigt: (d) => `Aboneliğin ${d} tarihinde sona eriyor. O zamana kadar Saldwell’i kullanmaya devam edebilirsin. Sonrasında hesabın okuma moduna geçer, verilerin korunur.`,
      beendet: 'Aboneliğini hemen sonlandırdık. Ödediğin tutarı iade edeceğiz ve seninle iletişime geçeceğiz.',
      pruefung: 'Mesajını inceliyoruz ve üç iş günü içinde sana dönüş yapacağız.',
      ohne: 'Mesajını sözleşmenle eşleştireceğiz ve bir şeye ihtiyacımız olursa seninle iletişime geçeceğiz.',
    },
    schluss: 'Lütfen bu e-postayı kanıt olarak sakla.',
  },
};

/**
 * Eingangsbestätigung auf dauerhaftem Datenträger (§ 312k Abs. 4, § 356a BGB): Inhalt, Datum und Uhrzeit des
 * Eingangs und, wenn bekannt, wann der Vertrag endet.
 * @param {{ locale?: string, kind: 'kuendigung'|'widerruf', daten: { name, email, vertrag?, art?, zeitpunkt?, grund? },
 *           eingegangenAm: Date, ergebnis: { art: 'gekuendigt'|'beendet'|'pruefung'|'ohne', endetAm?: Date|null } }} opts
 */
export function vertragEingangMail({ locale, kind, daten, eingegangenAm, ergebnis }) {
  const s = spracheVon(locale);
  const t = VERTRAG[s];
  const f = t.felder;
  const felder = [[f.eingang, zeitpunktText(eingegangenAm, s)]];
  if (kind === 'kuendigung' && daten.art) felder.push([f.art, t.arten[daten.art] ?? daten.art]);
  felder.push([f.name, daten.name], [f.email, daten.email]);
  if (daten.vertrag) felder.push([f.vertrag, daten.vertrag]);
  if (kind === 'kuendigung') {
    felder.push([f.zeitpunkt, daten.zeitpunkt === 'naechstmoeglich' || !daten.zeitpunkt ? t.naechstmoeglich : daten.zeitpunkt]);
    if (daten.grund) felder.push([f.grund, daten.grund]);
  }
  const satz = ergebnis.art === 'gekuendigt' && ergebnis.endetAm
    ? t.ergebnis.gekuendigt(datumText(ergebnis.endetAm, s))
    : (t.ergebnis[ergebnis.art] ?? t.ergebnis.ohne);
  return baueMail({
    sprache: s,
    subject: t[kind],
    vor: [s === 'de' ? `Hallo ${daten.name},` : s === 'en' ? `Hello ${daten.name},` : `Merhaba ${daten.name},`, t.einleitung[kind]],
    felder,
    nach: [typeof satz === 'string' ? satz : t.ergebnis.ohne, t.schluss],
  });
}

const ERGEBNIS_INTERN = {
  kein_konto: 'Kein Konto mit dieser E-Mail gefunden. Bitte von Hand zuordnen.',
  kein_abo: 'Konto gefunden, aber kein laufendes Abo.',
  gekuendigt_zum_ende: 'Bei Stripe zum Laufzeitende gekündigt (cancel_at_period_end).',
  beendet: 'Abo bei Stripe sofort beendet. Erstattung bitte von Hand im Stripe-Dashboard auslösen (Rückerstattung), Saldwell schreibt dann die Stornorechnung.',
  pruefung: 'Nicht automatisch ausgeführt. Bitte von Hand prüfen und dem Kunden antworten.',
  fehler: 'Automatische Ausführung bei Stripe fehlgeschlagen. Bitte sofort von Hand im Stripe-Dashboard erledigen.',
  eingegangen: 'Eingegangen, noch nicht verarbeitet.',
};

/** Interne Kopie an kontakt@saldwell.com (immer Deutsch). */
export function vertragKopieMail({ kind, daten, eingegangenAm, outcome, userId = null, noticeId, hinweis = null }) {
  const felder = [
    ['Eingang', zeitpunktText(eingegangenAm, 'de')],
    ['Vorgang', kind === 'widerruf' ? 'Widerruf (§ 356a BGB)' : `Kündigung (§ 312k BGB), ${daten.art === 'ausserordentlich' ? 'außerordentlich' : 'ordentlich'}`],
    ['Name', daten.name],
    ['E-Mail', daten.email],
  ];
  if (daten.vertrag) felder.push(['Vertrag', daten.vertrag]);
  if (kind === 'kuendigung') felder.push(['Zeitpunkt', daten.zeitpunkt || 'naechstmoeglich']);
  if (daten.grund) felder.push(['Grund', daten.grund]);
  felder.push(['Konto', userId ?? 'nicht gefunden'], ['Ergebnis', outcome], ['Vorgangs-ID', noticeId]);
  return baueMail({
    sprache: 'de',
    subject: `[Saldwell] ${kind === 'widerruf' ? 'Widerruf' : 'Kündigung'} eingegangen: ${daten.email}`,
    vor: ['Über den Knopf auf der Website ist eingegangen:'],
    felder,
    nach: [ERGEBNIS_INTERN[outcome] ?? outcome, ...(hinweis ? [hinweis] : [])],
    gruss: false,
  });
}
