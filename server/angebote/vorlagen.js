// E-Mail an Kunden mit dem Angebot als PDF. Sprachen: de (Standard), en, tr.
// Kunden werden gesiezt (Geschäftspost), keine Gedankenstriche. HTML immer escaped.
import { escapeHtml } from '../mail/vorlagen.js';

export const SPRACHEN = ['de', 'en', 'tr'];

const TEXTE = {
  de: {
    betreff: (v) => `Angebot ${v.nummer} von ${v.firma}`,
    anrede: 'Guten Tag,',
    text: (v) => `anbei erhalten Sie unser Angebot ${v.nummer}${v.datum ? ` vom ${v.datum}` : ''}${v.betrag ? ` über ${v.betrag}` : ''}.`
      + `${v.gueltigBis ? ` Es ist gültig bis zum ${v.gueltigBis}.` : ''}`,
    frage: 'Bei Fragen antworten Sie einfach auf diese E-Mail. Wir freuen uns auf Ihre Zusage.',
    gruss: 'Mit freundlichen Grüßen',
  },
  en: {
    betreff: (v) => `Quote ${v.nummer} from ${v.firma}`,
    anrede: 'Hello,',
    text: (v) => `please find attached our quote ${v.nummer}${v.datum ? ` dated ${v.datum}` : ''}${v.betrag ? ` for ${v.betrag}` : ''}.`
      + `${v.gueltigBis ? ` It is valid until ${v.gueltigBis}.` : ''}`,
    frage: 'If you have any questions, simply reply to this email. We look forward to hearing from you.',
    gruss: 'Kind regards',
  },
  tr: {
    betreff: (v) => `${v.firma} teklifi ${v.nummer}`,
    anrede: 'Merhaba,',
    text: (v) => `${v.datum ? `${v.datum} tarihli ` : ''}${v.nummer} numaralı teklifimizi${v.betrag ? ` (${v.betrag})` : ''} ekte bulabilirsiniz.`
      + `${v.gueltigBis ? ` Teklif ${v.gueltigBis} tarihine kadar geçerlidir.` : ''}`,
    frage: 'Sorularınız için bu e-postayı yanıtlamanız yeterli. Olumlu dönüşünüzü bekliyoruz.',
    gruss: 'Saygılarımızla',
  },
};

/** Zeilenumbrüche entfernen (Betreff ist eine Kopfzeile). */
const einzeilig = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();

/**
 * @param {{ sprache?: string, firma: string, nummer: string, datum?: string, gueltigBis?: string, betrag?: string,
 *           betreff?: string, nachricht?: string }} v  Datumsangaben schon formatiert (TT.MM.JJJJ)
 * @returns {{ subject: string, text: string, html: string }}
 */
const standardAbsaetze = (t, werte, firma) => [t.anrede, t.text(werte), t.frage, `${t.gruss}\n${firma}`];

/** Text zum Bearbeiten im Versand-Dialog: genau das, was ohne eigene Nachricht in der Mail stünde. */
export function angebotVorlageText(v) {
  const t = TEXTE[SPRACHEN.includes(v.sprache) ? v.sprache : 'de'];
  const firma = einzeilig(v.firma) || 'Saldwell';
  return standardAbsaetze(t, { ...v, firma, nummer: einzeilig(v.nummer) || '-' }, firma).join('\n\n');
}

export function angebotMail(v) {
  const t = TEXTE[SPRACHEN.includes(v.sprache) ? v.sprache : 'de'];
  const firma = einzeilig(v.firma) || 'Saldwell';
  const werte = { ...v, firma, nummer: einzeilig(v.nummer) || '-' };
  const subject = (einzeilig(v.betreff) || t.betreff(werte)).slice(0, 250);
  // Eigene Nachricht ersetzt den ganzen Text (der Dialog füllt die Vorlage samt Gruß vor, siehe angebotVorlageText)
  const absaetze = typeof v.nachricht === 'string' && v.nachricht.trim()
    ? v.nachricht.trim().split(/\r?\n\s*\r?\n/)
    : standardAbsaetze(t, werte, firma);
  const text = `${absaetze.join('\n\n')}\n`;
  const html = '<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1d2939">'
    + absaetze.map((a) => `<p>${escapeHtml(a).replace(/\r?\n/g, '<br>')}</p>`).join('')
    + '</body></html>';
  return { subject, text, html };
}
