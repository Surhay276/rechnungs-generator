// E-Mail an den Kunden mit der Rechnung im Anhang (TP17). Sprachen de, en, tr.
// An Endkunden im Sie-Ton (wie die Rechnungen der App), kurz und freundlich, keine Gedankenstriche.
// Jede Vorlage liefert { subject, text, html }; alle Werte im HTML sind escaped.
import { escapeHtml } from '../mail/vorlagen.js';
import { centsToDecimal } from '../../shared/money.js';
import { dueDate, isValidIsoDate } from '../../shared/dates.js';
import { invoiceTotals } from '../../shared/calc.js';
import { kindOf } from '../../shared/tax.js';
import { settingsFor } from '../../shared/lock.js';

export const SPRACHEN = Object.freeze(['de', 'en', 'tr']);
const LOCALE = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' };
const DE_LAENDER = new Set(['DE', 'AT', 'CH', 'LI', 'LU']);

/** Sprache aus einer Angabe ('de', 'EN', 'tr-TR'); sonst null. */
export function spracheAus(wert) {
  const kurz = String(wert ?? '').trim().slice(0, 2).toLowerCase();
  return SPRACHEN.includes(kurz) ? kurz : null;
}

/** Standardsprache für einen Kunden: deutschsprachige Länder de, Türkei tr, sonst en. */
export function spracheFuerKunde(data) {
  const land = String(data?.customer?.country || 'DE').toUpperCase();
  if (DE_LAENDER.has(land)) return 'de';
  if (land === 'TR') return 'tr';
  return 'en';
}

/** Betrag in Cent als Text der Sprache, ohne Gleitkomma (Intl bekommt den Dezimaltext). */
export function betragText(cents, waehrung, sprache) {
  const fmt = new Intl.NumberFormat(LOCALE[sprache] ?? 'de-DE', { style: 'currency', currency: waehrung || 'EUR' });
  return fmt.format(centsToDecimal(cents));
}

export function datumText(iso, sprache) {
  if (!isValidIsoDate(iso)) return '';
  const [j, m, t] = iso.split('-');
  if (sprache === 'en') return `${t}/${m}/${j}`;
  return `${t}.${m}.${j}`;
}

// Bezeichnung der Dokumentart je Sprache (Schlüssel aus shared/tax.js)
const ART = {
  de: { invoice: 'Rechnung', partial: 'Abschlagsrechnung', final: 'Schlussrechnung', storno: 'Stornorechnung' },
  en: { invoice: 'Invoice', partial: 'Partial invoice', final: 'Final invoice', storno: 'Cancellation invoice' },
  tr: { invoice: 'Fatura', partial: 'Ara fatura', final: 'Kesin fatura', storno: 'İptal faturası' },
};

const TEXTE = {
  de: {
    betreff: (art, nr, firma) => `${art} ${nr} von ${firma}`,
    anrede: 'Guten Tag,',
    anbei: (art, nr, datum, betrag) => `anbei erhalten Sie unsere ${art} ${nr}${datum ? ` vom ${datum}` : ''} über ${betrag}.`,
    anbeiOhneBetrag: (art, nr, datum) => `anbei erhalten Sie unsere ${art} ${nr}${datum ? ` vom ${datum}` : ''}.`,
    zahlbar: (datum) => `Bitte überweisen Sie den Betrag bis zum ${datum}.`,
    sofort: 'Der Betrag ist sofort fällig.',
    anhang: {
      beide: 'Im Anhang finden Sie die Rechnung als PDF mit eingebetteter E-Rechnung (ZUGFeRD) und zusätzlich als XRechnung (XML).',
      pdf: 'Im Anhang finden Sie die Rechnung als PDF mit eingebetteter E-Rechnung (ZUGFeRD).',
      xml: 'Im Anhang finden Sie die Rechnung als E-Rechnung im Format XRechnung (XML).',
    },
    gruss: 'Mit freundlichen Grüßen',
    fuss: 'Versendet mit Saldwell.',
    ueber: 'über Saldwell',
  },
  en: {
    betreff: (art, nr, firma) => `${art} ${nr} from ${firma}`,
    anrede: 'Hello,',
    anbei: (art, nr, datum, betrag) => `please find attached our ${art.toLowerCase()} ${nr}${datum ? ` dated ${datum}` : ''} for ${betrag}.`,
    anbeiOhneBetrag: (art, nr, datum) => `please find attached our ${art.toLowerCase()} ${nr}${datum ? ` dated ${datum}` : ''}.`,
    zahlbar: (datum) => `Please transfer the amount by ${datum}.`,
    sofort: 'The amount is due immediately.',
    anhang: {
      beide: 'The invoice is attached as a PDF with an embedded e-invoice (ZUGFeRD) and also as an XRechnung (XML).',
      pdf: 'The invoice is attached as a PDF with an embedded e-invoice (ZUGFeRD).',
      xml: 'The invoice is attached as an e-invoice in XRechnung format (XML).',
    },
    gruss: 'Kind regards',
    fuss: 'Sent with Saldwell.',
    ueber: 'via Saldwell',
  },
  tr: {
    betreff: (art, nr, firma) => `${firma} tarafından ${art} ${nr}`,
    anrede: 'Merhaba,',
    anbei: (art, nr, datum, betrag) => `${datum ? `${datum} tarihli ` : ''}${nr} numaralı ${art.toLocaleLowerCase('tr-TR')} ekte yer almaktadır. Tutar: ${betrag}.`,
    anbeiOhneBetrag: (art, nr, datum) => `${datum ? `${datum} tarihli ` : ''}${nr} numaralı ${art.toLocaleLowerCase('tr-TR')} ekte yer almaktadır.`,
    zahlbar: (datum) => `Lütfen tutarı ${datum} tarihine kadar ödeyiniz.`,
    sofort: 'Tutar hemen ödenmelidir.',
    anhang: {
      beide: 'Fatura, gömülü e-fatura (ZUGFeRD) içeren PDF olarak ve ayrıca XRechnung (XML) olarak ektedir.',
      pdf: 'Fatura, gömülü e-fatura (ZUGFeRD) içeren PDF olarak ektedir.',
      xml: 'Fatura, XRechnung (XML) formatında e-fatura olarak ektedir.',
    },
    gruss: 'Saygılarımızla',
    fuss: 'Saldwell ile gönderildi.',
    ueber: 'Saldwell üzerinden',
  },
};

/** Absendername, z. B. "Muster GmbH über Saldwell" (ohne Zeichen, die im Mail-Kopf stören). */
export function absenderName(firma, sprache = 'de') {
  const t = TEXTE[spracheAus(sprache) ?? 'de'];
  const name = String(firma ?? '').replace(/[\u0000-\u001f\u007f<>"\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
  return name ? `${name} ${t.ueber}` : 'Saldwell';
}

/**
 * Eckdaten der Rechnung für die E-Mail.
 * @returns {{ art, nummer, datum, firma, email, betragCents, waehrung, faellig: string|null }}
 */
export function eckdaten(data, settings) {
  const s = settingsFor(data, settings ?? {});
  const kind = kindOf(data).key;
  let betragCents = null;
  try { betragCents = invoiceTotals(data, s).payable; } catch { betragCents = null; }
  const faellig = kind === 'storno' ? null : dueDate(data);
  return {
    kind,
    nummer: String(data?.number ?? '').trim(),
    datum: isValidIsoDate(data?.date) ? data.date : null,
    firma: String(s.company?.name ?? '').trim(),
    betragCents,
    waehrung: data?.currency || 'EUR',
    faellig,
  };
}

function absaetzeHtml(absaetze) {
  return absaetze.map((a) => `<p style="margin:0 0 16px">${escapeHtml(a).replaceAll('\n', '<br>')}</p>`).join('\n');
}

/**
 * E-Mail an den Kunden.
 * @param opts.data, opts.settings  Rechnung und Firmeneinstellungen
 * @param opts.sprache  'de' | 'en' | 'tr'
 * @param opts.betreff  eigener Betreff (sonst Vorschlag)
 * @param opts.nachricht  eigene Nachricht des Nutzers (optional, eigener Absatz)
 * @param opts.anhang  'beide' | 'pdf' | 'xml'
 * @returns {{ subject: string, text: string, html: string }}
 */
export function rechnungsMail({ data, settings, sprache = 'de', betreff, nachricht, anhang = 'beide' }) {
  const sp = spracheAus(sprache) ?? 'de';
  const t = TEXTE[sp];
  const e = eckdaten(data, settings);
  const art = ART[sp][e.kind] ?? ART[sp].invoice;
  const datum = datumText(e.datum, sp);
  const zahlen = e.betragCents !== null && e.betragCents > 0;

  const absaetze = [t.anrede];
  let satz = e.betragCents !== null && e.betragCents !== 0
    ? t.anbei(art, e.nummer, datum, betragText(e.betragCents, e.waehrung, sp))
    : t.anbeiOhneBetrag(art, e.nummer, datum);
  if (zahlen && e.faellig) {
    satz += ` ${e.faellig <= (e.datum ?? '') ? t.sofort : t.zahlbar(datumText(e.faellig, sp))}`;
  }
  absaetze.push(satz);
  // Eigener Text ersetzt die Vorlage ganz: Der Versand-Dialog füllt das Feld mit der Vorlage vor,
  // so steht in der Mail genau das, was im Feld stand (keine doppelte Anrede, kein doppelter Gruß).
  const eigene = typeof nachricht === 'string' ? nachricht.trim() : '';
  if (eigene) {
    absaetze.splice(0, absaetze.length, ...eigene.split(/\n[ \t]*\n/).map((a) => a.trim()).filter(Boolean));
  } else {
    absaetze.push(t.anhang[anhang] ?? t.anhang.beide);
    absaetze.push(e.firma ? `${t.gruss}\n${e.firma}` : t.gruss);
  }

  const subject = (typeof betreff === 'string' && betreff.trim()) ? betreff.trim() : vorschlagBetreff(data, settings, sp);
  const text = `${[...absaetze, t.fuss].join('\n\n')}\n`;
  const html = `<!DOCTYPE html>
<html lang="${sp}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f9fafb;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#1d2939;font-size:15px;line-height:1.5">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eaecf0;border-radius:12px;padding:28px">
${absaetzeHtml(absaetze)}
</div>
<p style="max-width:560px;margin:16px auto 0;color:#667085;font-size:12px;text-align:center">${escapeHtml(t.fuss)}</p>
</body></html>
`;
  return { subject, text, html };
}

/** Vorgeschlagener Betreff, z. B. "Rechnung RE-2026-001 von Muster GmbH". */
export function vorschlagBetreff(data, settings, sprache = 'de') {
  const sp = spracheAus(sprache) ?? 'de';
  const e = eckdaten(data, settings);
  const art = ART[sp][e.kind] ?? ART[sp].invoice;
  const betreff = e.firma ? TEXTE[sp].betreff(art, e.nummer, e.firma) : `${art} ${e.nummer}`;
  return betreff.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

/**
 * Vorschlag für den Versand-Dialog: Empfänger (E-Mail des Kunden aus der Rechnung), Betreff und Text.
 * @returns {{ an: string, sprache: string, betreff: string, nachricht: string, text: string, html: string, anhang: 'beide' }}
 */
export function vorlage(data, settings, { sprache } = {}) {
  const sp = spracheAus(sprache) ?? spracheFuerKunde(data);
  const an = String(data?.customer?.email ?? '').trim();
  const mail = rechnungsMail({ data, settings, sprache: sp, anhang: 'beide' });
  return { an, sprache: sp, betreff: mail.subject, nachricht: vorlageText(data, settings, sp), text: mail.text, html: mail.html, anhang: 'beide' };
}

/**
 * Text der Vorlage zum Bearbeiten im Versand-Dialog: Anrede, Rechnungssatz und Gruß,
 * ohne den Satz zum Anhang (der hängt von der Wahl im Dialog ab) und ohne Fußzeile.
 */
export function vorlageText(data, settings, sprache = 'de') {
  const sp = spracheAus(sprache) ?? 'de';
  const t = TEXTE[sp];
  const voll = rechnungsMail({ data, settings, sprache: sp }).text;
  const ohneFuss = voll.slice(0, voll.lastIndexOf(t.fuss)).trim();
  const absaetze = ohneFuss.split('\n\n').filter((a) => !Object.values(t.anhang).includes(a));
  return absaetze.join('\n\n');
}
