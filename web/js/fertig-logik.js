/**
 * Reine Logik für das Fenster nach dem PDF (fertig.js): Text der E-Mail und mailto-Adresse.
 * Ohne DOM, mit node --test prüfbar. Die E-Mail an den Kunden ist im Sie-Ton wie im Konto.
 */
import { isValidEmail } from '../../shared/checks.js?v=56';

/** Betreff und Text der E-Mail an den Kunden. */
export function mailText({ nummer, betrag, faellig, firma, storno = false }) {
  const art = storno ? 'Stornorechnung' : 'Rechnung';
  const zeilen = [
    'Guten Tag,',
    '',
    `anbei erhalten Sie die ${art} ${nummer}${betrag && !storno ? ` über ${betrag}` : ''}.`,
  ];
  if (faellig && !storno) zeilen.push(`Bitte überweisen Sie den Betrag bis zum ${faellig}.`);
  zeilen.push('', 'Vielen Dank und freundliche Grüße', firma || '');
  return { betreff: `${art} ${nummer}${firma ? ` von ${firma}` : ''}`, text: zeilen.join('\n').trimEnd() };
}

/** mailto-Link (RFC 6068): Empfänger nur, wenn gültig; Leerzeichen als %20, Zeilen als %0D%0A. */
export function mailtoLink(email, { betreff, text }) {
  const an = isValidEmail(email) ? encodeURIComponent(String(email).trim()).replace(/%40/g, '@') : '';
  const kodiere = (v) => encodeURIComponent(v).replace(/%0A/g, '%0D%0A');
  return `mailto:${an}?subject=${kodiere(betreff)}&body=${kodiere(text)}`;
}

/**
 * Welcher Weg zum Senden: 'teilen' (Handy: Teilen-Menü mit dem PDF als Anhang) oder 'mail' (E-Mail-Programm
 * mit vorbereitetem Text; das PDF hängt man selbst an).
 */
export const sendeWeg = ({ teilenMitDatei, mobil }) => (teilenMitDatei && mobil ? 'teilen' : 'mail');
