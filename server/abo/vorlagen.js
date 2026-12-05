// Mail-Vorlagen für Stripe und die Vertrags-Knöpfe (Phase H, Teil B; Phase I TP25): Zahlung fehlgeschlagen,
// Vertragsbestätigung nach der Bestellung (§ 312f BGB), Kündigung mit Monatsfrist (§ 309 Nr. 9 BGB),
// Eingangsbestätigung für Kündigung (§ 312k BGB) und Widerruf (§ 356a BGB), interne Kopie an kontakt@.
// Sprachen de (Standard), en, tr. Jede Vorlage liefert { subject, text, html }.
// Regeln: kurz, freundlich, Du-Form, keine Gedankenstriche. Alles Variable im HTML wird escaped.
import { readFileSync } from 'node:fs';
import { escapeHtml, spracheVon } from '../mail/vorlagen.js';
import { WIDERRUFSBELEHRUNG, WIDERRUF_TITEL } from './rechtstexte/widerrufsbelehrung.js';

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
    erstattung: (b) => `Weil sich dein Jahresabo schon verlängert hat, endet es einen Monat nach deiner Kündigung. Den im Voraus gezahlten Betrag für die Zeit danach, ${b}, erstatten wir dir über Stripe auf dein Zahlungsmittel.`,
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
    erstattung: (b) => `As your yearly subscription has already renewed, it ends one month after your cancellation. We refund the amount paid in advance for the time after that, ${b}, to your payment method via Stripe.`,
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
    erstattung: (b) => `Yıllık aboneliğin zaten uzadığı için, fesihten bir ay sonra sona eriyor. Sonrası için peşin ödediğin ${b} tutarını Stripe üzerinden ödeme aracına iade ediyoruz.`,
    schluss: 'Lütfen bu e-postayı kanıt olarak sakla.',
  },
};

/**
 * Eingangsbestätigung auf dauerhaftem Datenträger (§ 312k Abs. 4, § 356a BGB): Inhalt, Datum und Uhrzeit des
 * Eingangs und, wenn bekannt, wann der Vertrag endet.
 * @param {{ locale?: string, kind: 'kuendigung'|'widerruf', daten: { name, email, vertrag?, art?, zeitpunkt?, grund? },
 *           eingegangenAm: Date, ergebnis: { art: 'gekuendigt'|'beendet'|'pruefung'|'ohne', endetAm?: Date|null,
 *           erstattetCent?: number|null } }} opts  erstattetCent: anteilige Erstattung (§ 309 Nr. 9 BGB)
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
    nach: [
      typeof satz === 'string' ? satz : t.ergebnis.ohne,
      ...(ergebnis.art === 'gekuendigt' && Number.isSafeInteger(ergebnis.erstattetCent) && ergebnis.erstattetCent > 0
        ? [t.erstattung(euroText(ergebnis.erstattetCent))] : []),
      t.schluss,
    ],
  });
}

const ERGEBNIS_INTERN = {
  kein_konto: 'Kein Konto mit dieser E-Mail gefunden. Bitte von Hand zuordnen.',
  kein_abo: 'Konto gefunden, aber kein laufendes Abo.',
  gekuendigt_zum_ende: 'Bei Stripe zum Laufzeitende gekündigt (cancel_at_period_end).',
  gekuendigt_monatsfrist: 'Verlängertes Jahresabo eines Verbrauchers: bei Stripe mit Monatsfrist gekündigt (cancel_at, § 309 Nr. 9 BGB), anteilige Erstattung ausgelöst. Die Stornorechnung entsteht über charge.refunded.',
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

// ---------- Vertragsbestätigung nach der Bestellung (§ 312f BGB) ----------

/** Fassung der Nutzungsbedingungen im Anhang (server/abo/rechtstexte/nutzungsbedingungen.txt). */
export const AGB_FASSUNG = '2026-12-05';
let agbText = null;
/** Nutzungsbedingungen als Text-Anhang (einmal je Prozess gelesen). */
export function agbAnhang() {
  agbText ??= readFileSync(new URL('./rechtstexte/nutzungsbedingungen.txt', import.meta.url));
  return { filename: `Saldwell-Nutzungsbedingungen-${AGB_FASSUNG}.txt`, content: agbText, contentType: 'text/plain; charset=utf-8' };
}

const BESTELLUNG = {
  de: {
    subject: (n) => `Deine Bestellung von ${n}: Vertragsbestätigung`,
    vor: (n) => ['Hallo,', `danke für deine Bestellung. Hiermit bestätigen wir deinen Vertrag über ${n}. Hier sind die Angaben:`],
    f: {
      tarif: 'Tarif', preis: 'Preis', zahlweise: 'Zahlweise', beginn: 'Beginn', laufzeit: 'Laufzeit', verlaengerung: 'Nächste Verlängerung',
      kuendigung: 'Kündigung', als: 'Bestellt als', widerruf: 'Widerruf', sofort: 'Beginn der Leistung',
    },
    preis: (b, i) => `${b} pro ${i === 'jahr' ? 'Jahr' : 'Monat'} inkl. 19 % USt.`,
    zahlweise: (i) => `${i === 'jahr' ? 'jährlich' : 'monatlich'} im Voraus`,
    laufzeit: (i) => `${i === 'jahr' ? 'ein Jahr' : 'ein Monat'}. Das Abo verlängert sich automatisch um ${i === 'jahr' ? 'ein weiteres Jahr' : 'einen weiteren Monat'}, wenn du nicht vorher kündigst.`,
    kuendigung: (k) => `jederzeit zum Ende der Laufzeit, in Saldwell unter „Abo verwalten“ oder ohne Anmeldung hier: ${k}`,
    kuendigung309: 'Hat sich dein Jahresabo einmal automatisch verlängert, kannst du jederzeit mit einer Frist von einem Monat kündigen. Den im Voraus gezahlten Betrag für die Zeit danach erstatten wir anteilig.',
    als: (v) => (v ? 'Verbraucher' : 'Unternehmer'),
    widerruf: (w) => `innerhalb von 14 Tagen ab Vertragsschluss, online hier: ${w}. Alles Weitere steht in der Widerrufsbelehrung unten.`,
    sofort: 'Du hast verlangt, dass wir sofort beginnen, also schon vor Ablauf der Widerrufsfrist.',
    knopf: 'Tarif und Abo ansehen',
    agb: 'Unsere Nutzungsbedingungen (AGB) in der Fassung, die für deinen Vertrag gilt, findest du im Anhang als Textdatei.',
    schluss: 'Bitte bewahr diese E-Mail auf.',
  },
  en: {
    subject: (n) => `Your order of ${n}: contract confirmation`,
    vor: (n) => ['Hello,', `thank you for your order. We hereby confirm your contract for ${n}. Here are the details:`],
    f: {
      tarif: 'Plan', preis: 'Price', zahlweise: 'Billing', beginn: 'Start', laufzeit: 'Term', verlaengerung: 'Next renewal',
      kuendigung: 'Cancellation', als: 'Ordered as', widerruf: 'Withdrawal', sofort: 'Start of service',
    },
    preis: (b, i) => `${b} per ${i === 'jahr' ? 'year' : 'month'} incl. 19% VAT`,
    zahlweise: (i) => `${i === 'jahr' ? 'yearly' : 'monthly'} in advance`,
    laufzeit: (i) => `one ${i === 'jahr' ? 'year' : 'month'}. The subscription renews automatically for another ${i === 'jahr' ? 'year' : 'month'} unless you cancel before.`,
    kuendigung: (k) => `at any time to the end of the term, in Saldwell under “Manage subscription” or without signing in here: ${k}`,
    kuendigung309: 'Once your yearly subscription has renewed automatically, you can cancel at any time with one month’s notice. We refund the amount paid in advance for the time after that on a pro rata basis.',
    als: (v) => (v ? 'Consumer' : 'Business'),
    widerruf: (w) => `within 14 days of the contract, online here: ${w}. Details are in the withdrawal information below.`,
    sofort: 'You asked us to start right away, before the withdrawal period ends.',
    knopf: 'View plan and subscription',
    agb: 'Our terms of use in the version that applies to your contract are attached as a text file (German, legally binding).',
    schluss: 'Please keep this email.',
  },
  tr: {
    subject: (n) => `${n} siparişin: sözleşme onayı`,
    vor: (n) => ['Merhaba,', `siparişin için teşekkürler. ${n} sözleşmeni bununla onaylıyoruz. Bilgiler şöyle:`],
    f: {
      tarif: 'Plan', preis: 'Fiyat', zahlweise: 'Ödeme', beginn: 'Başlangıç', laufzeit: 'Süre', verlaengerung: 'Sonraki uzama',
      kuendigung: 'Fesih', als: 'Sipariş türü', widerruf: 'Cayma', sofort: 'Hizmetin başlaması',
    },
    preis: (b, i) => `${i === 'jahr' ? 'yıllık' : 'aylık'} ${b}, KDV %19 dahil`,
    zahlweise: (i) => `${i === 'jahr' ? 'yıllık' : 'aylık'}, peşin`,
    laufzeit: (i) => `bir ${i === 'jahr' ? 'yıl' : 'ay'}. Önceden feshetmezsen abonelik otomatik olarak bir ${i === 'jahr' ? 'yıl' : 'ay'} daha uzar.`,
    kuendigung: (k) => `dönem sonuna kadar her zaman, Saldwell’de „Aboneliği yönet“ altında veya giriş yapmadan burada: ${k}`,
    kuendigung309: 'Yıllık aboneliğin bir kez otomatik olarak uzadıysa, bir ay önceden bildirerek her zaman feshedebilirsin. Sonrası için peşin ödediğin tutarı orantılı olarak iade ederiz.',
    als: (v) => (v ? 'Tüketici' : 'İşletme'),
    widerruf: (w) => `sözleşmeden itibaren 14 gün içinde, çevrimiçi burada: ${w}. Ayrıntılar aşağıdaki cayma hakkı bilgilendirmesinde.`,
    sofort: 'Hizmete cayma süresi dolmadan hemen başlamamızı istedin.',
    knopf: 'Planı ve aboneliği gör',
    agb: 'Sözleşmen için geçerli olan kullanım koşullarımız ekte metin dosyası olarak yer alıyor (Almanca, hukuken bağlayıcı).',
    schluss: 'Lütfen bu e-postayı sakla.',
  },
};

/**
 * Vertragsbestätigung auf dauerhaftem Datenträger (§ 312f Abs. 2 BGB): Vertragsangaben, Kündigung, Widerruf,
 * für Verbraucher die Widerrufsbelehrung mit Muster-Formular im Text, die AGB als Anhang.
 * @param {{ locale?: string, appOrigin: string, plan: 'plus'|'pro', intervall: 'monat'|'jahr', preisCent: number,
 *           beginn: Date, verlaengerung?: Date|null, verbraucher: boolean, sofortBeginn?: boolean }} o
 * @returns {{ subject: string, text: string, html: string, attachments: Array<object> }}
 */
export function bestellBestaetigungMail(o) {
  const s = spracheVon(o.locale);
  const t = BESTELLUNG[s];
  const name = `Saldwell ${o.plan === 'pro' ? 'Pro' : 'Plus'}`;
  const felder = [
    [t.f.tarif, name],
    [t.f.preis, t.preis(euroText(o.preisCent), o.intervall)],
    [t.f.zahlweise, t.zahlweise(o.intervall)],
    [t.f.beginn, datumText(o.beginn, s)],
    [t.f.laufzeit, t.laufzeit(o.intervall)],
  ];
  if (o.verlaengerung) felder.push([t.f.verlaengerung, datumText(o.verlaengerung, s)]);
  const kuendigung = t.kuendigung(`${o.appOrigin}/konto/kuendigen.html`);
  felder.push([t.f.kuendigung, o.verbraucher && o.intervall === 'jahr' ? `${kuendigung}\n${t.kuendigung309}` : kuendigung]);
  felder.push([t.f.als, t.als(o.verbraucher)]);
  if (o.verbraucher) {
    felder.push([t.f.widerruf, t.widerruf(`${o.appOrigin}/konto/widerrufen.html`)]);
    if (o.sofortBeginn) felder.push([t.f.sofort, t.sofort]);
  }
  const belehrung = o.verbraucher
    ? [WIDERRUF_TITEL[s].titel.toUpperCase(), ...(WIDERRUF_TITEL[s].hinweis ? [WIDERRUF_TITEL[s].hinweis] : []), ...WIDERRUFSBELEHRUNG[s]]
    : [];
  const mail = baueMail({
    sprache: s,
    subject: t.subject(name),
    vor: t.vor(name),
    felder,
    link: `${o.appOrigin}/konto/abo.html`,
    knopf: t.knopf,
    nach: [t.agb, ...belehrung, t.schluss],
  });
  return { ...mail, attachments: [agbAnhang()] };
}

// ---------- Kündigung mit Monatsfrist über das Kundenportal (§ 309 Nr. 9 BGB) ----------

const MONATSFRIST = {
  de: {
    subject: 'Deine Kündigung bei Saldwell: Ende in einem Monat',
    text: (d, b) => [
      'Hallo,',
      `deine Kündigung ist bei uns angekommen. Weil sich dein Jahresabo schon verlängert hat, endet es einen Monat nach deiner Kündigung, am ${d}. Bis dahin kannst du Saldwell wie gewohnt nutzen.`,
      ...(b ? [`Den im Voraus gezahlten Betrag für die Zeit danach, ${b}, erstatten wir dir über Stripe auf dein Zahlungsmittel. Dazu bekommst du eine Gutschrift als E-Rechnung.`] : []),
      'Danach wechselt dein Konto in den Lesemodus, deine Daten bleiben erhalten.',
    ],
    knopf: 'Tarif und Abo ansehen',
  },
  en: {
    subject: 'Your Saldwell cancellation: ends in one month',
    text: (d, b) => [
      'Hello,',
      `we have received your cancellation. As your yearly subscription has already renewed, it ends one month after your cancellation, on ${d}. Until then you can use Saldwell as usual.`,
      ...(b ? [`We refund the amount paid in advance for the time after that, ${b}, to your payment method via Stripe. You will receive a credit note as an e-invoice.`] : []),
      'Afterwards your account switches to read mode, your data stays safe.',
    ],
    knopf: 'View plan and subscription',
  },
  tr: {
    subject: 'Saldwell fesihin: bir ay içinde sona eriyor',
    text: (d, b) => [
      'Merhaba,',
      `fesih bildirimin bize ulaştı. Yıllık aboneliğin zaten uzadığı için, fesihten bir ay sonra, ${d} tarihinde sona eriyor. O zamana kadar Saldwell’i her zamanki gibi kullanabilirsin.`,
      ...(b ? [`Sonrası için peşin ödediğin ${b} tutarını Stripe üzerinden ödeme aracına iade ediyoruz. Bunun için e-fatura olarak bir iade faturası alacaksın.`] : []),
      'Sonrasında hesabın okuma moduna geçer, verilerin korunur.',
    ],
    knopf: 'Planı ve aboneliği gör',
  },
};

/** Bestätigung, wenn eine Kündigung im Kundenportal nach § 309 Nr. 9 BGB auf einen Monat verkürzt wurde. */
export function monatsKuendigungMail({ locale, endetAm, erstattetCent = 0, link }) {
  const s = spracheVon(locale);
  const t = MONATSFRIST[s];
  const b = Number.isSafeInteger(erstattetCent) && erstattetCent > 0 ? euroText(erstattetCent) : null;
  return baueMail({ sprache: s, subject: t.subject, vor: t.text(datumText(endetAm, s), b), link, knopf: t.knopf });
}
