// Texte der Mahnungen (Phase G, Teil 4): E-Mail an den Endkunden und Texte im Mahnungs-PDF.
// Sprachen: de (Standard), en, tr. Endkunden im Sie-Ton, sachlich und ohne Drohkulisse.
// Liefert { subject, text, html }; alles Dynamische im HTML wird escaped.
import { escapeHtml } from '../mail/vorlagen.js';
import { betragText, datumText } from '../zahlung/vorlagen.js';
import { formatIBAN } from '../../shared/checks.js';
import { satzText } from './zinsen.js';

export const SPRACHEN = Object.freeze(['de', 'en', 'tr']);
export const spracheOk = (s) => (SPRACHEN.includes(s) ? s : 'de');

/** Texte je Sprache. Stufe 1 bis 3, Stufe 3 ist die letzte Mahnung. */
export const TEXTE = Object.freeze({
  de: {
    titel: ['1. Mahnung', '2. Mahnung', 'Letzte Mahnung'],
    betreff: (stufe, n) => `${TEXTE.de.titel[stufe - 1]} zur Rechnung ${n}`,
    anrede: 'Sehr geehrte Damen und Herren,',
    einleitung: [
      (n, d, f) => `zu unserer Rechnung ${n} vom ${d}, fällig am ${f}, konnten wir bis heute keinen vollständigen Zahlungseingang feststellen.`,
      (n, d, f, m) => `auf unsere Mahnung vom ${m} haben wir leider keine Zahlung erhalten. Unsere Rechnung ${n} vom ${d}, fällig am ${f}, ist weiterhin offen.`,
      (n, d, f, m) => `trotz unserer Mahnungen, zuletzt vom ${m}, ist unsere Rechnung ${n} vom ${d}, fällig am ${f}, noch immer nicht bezahlt.`,
    ],
    aufstellung: 'Offen sind derzeit:',
    bitte: (summe, bis, n) => `Bitte überweisen Sie den Gesamtbetrag von ${summe} bis zum ${bis} unter Angabe der Rechnungsnummer ${n}.`,
    letzte: 'Dies ist unsere letzte Mahnung. Geht die Zahlung bis zu diesem Tag nicht ein, behalten wir uns vor, die Forderung ohne weitere Ankündigung gerichtlich geltend zu machen oder ein Inkassounternehmen zu beauftragen. Die dadurch entstehenden Kosten gehen zu Ihren Lasten.',
    zinsHinweis: (pp) => `Die Verzugszinsen berechnen wir nach § 288 BGB mit ${pp} Prozentpunkten über dem Basiszinssatz. Sie laufen bis zum Zahlungseingang weiter.`,
    gegenstandslos: 'Sollten Sie inzwischen bezahlt haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.',
    gruss: 'Mit freundlichen Grüßen',
    konto: 'Unsere Bankverbindung',
    inhaber: 'Kontoinhaber',
    bank: 'Bank',
    anhang: 'Die Mahnung und die Rechnung finden Sie im Anhang.',
    // Tabelle und Kopf im PDF
    datum: 'Datum',
    rechnungsnummer: 'Rechnungsnummer',
    rechnungsdatum: 'Rechnungsdatum',
    faelligSeit: 'Fällig seit',
    ustId: 'Ihre USt-IdNr.',
    leitweg: 'Leitweg-ID',
    referenz: 'Ihre Referenz',
    rechnungsbetrag: 'Rechnungsbetrag',
    gezahlt: 'Bereits gezahlt',
    offen: 'Offener Rechnungsbetrag',
    zinsen: (satz, von, bis, tage) => `Verzugszinsen ${satz} % p. a. vom ${von} bis ${bis} (${tage} ${tage === 1 ? 'Tag' : 'Tage'})`,
    pauschale: 'Verzugspauschale (§ 288 Abs. 5 BGB)',
    gebuehr: 'Mahngebühren',
    summe: 'Gesamtbetrag',
    zahlbarBis: 'Zahlbar bis',
    seite: (i, n) => `Seite ${i} von ${n}`,
    tel: 'Tel.', steuernr: 'Steuernr.', ustIdFirma: 'USt-IdNr.',
  },
  en: {
    titel: ['First reminder notice', 'Second reminder notice', 'Final reminder notice'],
    betreff: (stufe, n) => `${TEXTE.en.titel[stufe - 1]} for invoice ${n}`,
    anrede: 'Dear Sir or Madam,',
    einleitung: [
      (n, d, f) => `we have not yet received full payment of our invoice ${n} dated ${d}, which was due on ${f}.`,
      (n, d, f, m) => `unfortunately we have not received any payment following our reminder of ${m}. Our invoice ${n} dated ${d}, due on ${f}, is still outstanding.`,
      (n, d, f, m) => `despite our reminders, most recently on ${m}, our invoice ${n} dated ${d}, due on ${f}, has still not been paid.`,
    ],
    aufstellung: 'The following amounts are currently outstanding:',
    bitte: (summe, bis, n) => `Please transfer the total amount of ${summe} by ${bis}, quoting the invoice number ${n}.`,
    letzte: 'This is our final reminder. If payment is not received by this date, we reserve the right to take legal action or to instruct a debt collection agency without further notice. Any resulting costs will be charged to you.',
    zinsHinweis: (pp) => `Default interest is charged under Section 288 of the German Civil Code (BGB) at ${pp} percentage points above the base rate. It continues to accrue until payment is received.`,
    gegenstandslos: 'If you have already paid in the meantime, please disregard this letter.',
    gruss: 'Yours faithfully',
    konto: 'Our bank details',
    inhaber: 'Account holder',
    bank: 'Bank',
    anhang: 'Please find the reminder notice and the invoice attached.',
    datum: 'Date',
    rechnungsnummer: 'Invoice number',
    rechnungsdatum: 'Invoice date',
    faelligSeit: 'Due since',
    ustId: 'Your VAT ID',
    leitweg: 'Leitweg ID',
    referenz: 'Your reference',
    rechnungsbetrag: 'Invoice amount',
    gezahlt: 'Already paid',
    offen: 'Outstanding invoice amount',
    zinsen: (satz, von, bis, tage) => `Default interest ${satz}% p.a. from ${von} to ${bis} (${tage} ${tage === 1 ? 'day' : 'days'})`,
    pauschale: 'Flat-rate default charge (Section 288 (5) BGB)',
    gebuehr: 'Reminder fees',
    summe: 'Total amount due',
    zahlbarBis: 'Payable by',
    seite: (i, n) => `Page ${i} of ${n}`,
    tel: 'Phone', steuernr: 'Tax no.', ustIdFirma: 'VAT ID',
  },
  tr: {
    titel: ['1. İhtarname', '2. İhtarname', 'Son İhtarname'],
    betreff: (stufe, n) => `${n} numaralı fatura için ${TEXTE.tr.titel[stufe - 1].toLocaleLowerCase('tr-TR')}`,
    anrede: 'Sayın ilgili,',
    einleitung: [
      (n, d, f) => `${d} tarihli ve ${f} vadeli ${n} numaralı faturamızın ödemesi bugüne kadar tam olarak tarafımıza ulaşmamıştır.`,
      (n, d, f, m) => `${m} tarihli ihtarımıza rağmen ödeme alamadık. ${d} tarihli ve ${f} vadeli ${n} numaralı faturamız hâlâ açıktır.`,
      (n, d, f, m) => `en son ${m} tarihli ihtarlarımıza rağmen ${d} tarihli ve ${f} vadeli ${n} numaralı faturamız hâlâ ödenmemiştir.`,
    ],
    aufstellung: 'Şu anda açık olan tutarlar:',
    bitte: (summe, bis, n) => `Lütfen toplam ${summe} tutarını ${bis} tarihine kadar ${n} fatura numarasını belirterek havale ediniz.`,
    letzte: 'Bu son ihtarımızdır. Ödeme bu tarihe kadar yapılmazsa, başka bir bildirimde bulunmaksızın alacağımızı yasal yollarla takip etme veya bir tahsilat şirketine devretme hakkımızı saklı tutarız. Bundan doğacak masraflar size aittir.',
    zinsHinweis: (pp) => `Gecikme faizi, Alman Medeni Kanunu (BGB) § 288 uyarınca temel faiz oranının ${pp} puan üzerinde hesaplanır ve ödeme yapılana kadar işlemeye devam eder.`,
    gegenstandslos: 'Bu arada ödemeyi yaptıysanız, lütfen bu yazıyı dikkate almayınız.',
    gruss: 'Saygılarımızla',
    konto: 'Banka bilgilerimiz',
    inhaber: 'Hesap sahibi',
    bank: 'Banka',
    anhang: 'İhtarname ve fatura ektedir.',
    datum: 'Tarih',
    rechnungsnummer: 'Fatura numarası',
    rechnungsdatum: 'Fatura tarihi',
    faelligSeit: 'Vade tarihi',
    ustId: 'KDV numaranız',
    leitweg: 'Leitweg kimliği',
    referenz: 'Referansınız',
    rechnungsbetrag: 'Fatura tutarı',
    gezahlt: 'Ödenen tutar',
    offen: 'Açık fatura tutarı',
    zinsen: (satz, von, bis, tage) => `Gecikme faizi yıllık %${satz}, ${von} ile ${bis} arası (${tage} gün)`,
    pauschale: 'Gecikme götürü tazminatı (BGB § 288 f. 5)',
    gebuehr: 'İhtar masrafları',
    summe: 'Toplam tutar',
    zahlbarBis: 'Son ödeme tarihi',
    seite: (i, n) => `Sayfa ${i} / ${n}`,
    tel: 'Tel.', steuernr: 'Vergi no.', ustIdFirma: 'KDV no.',
  },
});

/**
 * Zeilen der Betragstabelle (für PDF und Mail gleich).
 * @param {object} b  Ergebnis von mahnBetraege()
 * @returns {{ label: string, wert: string, fett?: boolean }[]}
 */
export function betragsZeilen(b, waehrung, sprache) {
  const s = spracheOk(sprache);
  const t = TEXTE[s];
  const geld = (c) => betragText(c, waehrung, s);
  const zeilen = [];
  if (b.bezahlt > 0) {
    zeilen.push({ label: t.rechnungsbetrag, wert: geld(b.betrag) });
    zeilen.push({ label: t.gezahlt, wert: geld(-b.bezahlt) });
  }
  zeilen.push({ label: t.offen, wert: geld(b.offen) });
  for (const p of b.perioden ?? []) {
    zeilen.push({ label: t.zinsen(satzText(p.satzBp, s), datumText(p.von, s), datumText(p.bis, s), p.tage), wert: geld(p.zinsenCents) });
  }
  if (b.pauschale > 0) zeilen.push({ label: t.pauschale, wert: geld(b.pauschale) });
  if (b.gebuehr > 0) zeilen.push({ label: t.gebuehr, wert: geld(b.gebuehr) });
  zeilen.push({ label: t.summe, wert: geld(b.summe), fett: true });
  return zeilen;
}

/** Absätze des Schreibens (PDF und Mail). */
export function schreiben({ sprache, stufe, nummer, datum, faellig, vorigeMahnung, betraege, waehrung }) {
  const s = spracheOk(sprache);
  const t = TEXTE[s];
  const d = (iso) => datumText(iso, s);
  const absaetze = {
    anrede: t.anrede,
    einleitung: t.einleitung[stufe - 1](nummer, d(datum), d(faellig), d(vorigeMahnung)),
    aufstellung: t.aufstellung,
    bitte: t.bitte(betragText(betraege.summe, waehrung, s), d(betraege.zahlbarBis), nummer),
    letzte: stufe >= 3 ? t.letzte : null,
    zinsHinweis: betraege.perioden?.length ? t.zinsHinweis(betraege.geschaeftskunde ? 9 : 5) : null,
    gegenstandslos: t.gegenstandslos,
    gruss: t.gruss,
  };
  return absaetze;
}

/**
 * Absätze der Mahnungs-E-Mail ohne eigene Nachricht. Kurz: Die Aufstellung mit Zinsen und Pauschalen
 * steht im angehängten Mahnungs-PDF, die Mail nennt nur den Gesamtbetrag und die Bankverbindung.
 * @param {object} o  wie mahnungsMail (ohne nachricht)
 * @returns {string[]}
 */
function standardAbsaetze({ sprache = 'de', stufe, firma, nummer, datum, faellig, vorigeMahnung = null, betraege, waehrung, bankverbindung = {} }) {
  const s = spracheOk(sprache);
  const t = TEXTE[s];
  const name = String(firma ?? '').trim();
  const nr = String(nummer ?? '').trim();
  const a = schreiben({ sprache: s, stufe, nummer: nr, datum, faellig, vorigeMahnung, betraege, waehrung });
  const bv = bankverbindung ?? {};
  const iban = typeof bv.iban === 'string' && bv.iban.trim() ? formatIBAN(bv.iban) : '';
  const konto = iban ? [
    name && [t.inhaber, name],
    bv.bank && [t.bank, String(bv.bank).trim()],
    ['IBAN', iban],
    bv.bic && ['BIC', String(bv.bic).trim()],
  ].filter(Boolean) : [];
  return [
    a.anrede,
    a.einleitung,
    a.bitte,
    a.letzte,
    konto.length ? `${t.konto}:\n${konto.map(([k, v]) => `${k}: ${v}`).join('\n')}` : null,
    t.anhang,
    a.gegenstandslos,
    name ? `${a.gruss}\n${name}` : a.gruss,
  ].filter(Boolean);
}

/**
 * Text zum Bearbeiten im Mahnungs-Dialog: genau das, was ohne eigene Nachricht in der Mail stünde.
 * Unverändert gesendet ergibt er dieselbe Mail (keine doppelte Anrede, kein doppelter Gruß).
 */
export function mahnungVorlageText(o) {
  return standardAbsaetze(o).join('\n\n');
}

/**
 * E-Mail zur Mahnung.
 * @param {object} o
 * @param {'de'|'en'|'tr'} o.sprache
 * @param {1|2|3} o.stufe
 * @param {string} o.firma  Name der Firma (Absender)
 * @param {string} o.nummer  Rechnungsnummer
 * @param {string} o.datum  Rechnungsdatum (ISO)
 * @param {string} o.faellig  Fälligkeit (ISO)
 * @param {string|null} o.vorigeMahnung  Tag der vorigen Mahnung (ISO)
 * @param {object} o.betraege  mahnBetraege()
 * @param {string} o.waehrung
 * @param {{ bank?: string, iban?: string, bic?: string }} [o.bankverbindung]
 * @param {string} [o.nachricht]  eigener Text des Nutzers; ersetzt die Vorlage ganz (der Dialog füllt sie vor)
 * @returns {{ subject: string, text: string, html: string, sprache: string }}
 */
export function mahnungsMail(o) {
  const s = spracheOk(o.sprache ?? 'de');
  const t = TEXTE[s];
  const subject = t.betreff(o.stufe, String(o.nummer ?? '').trim()).slice(0, 250);
  const eigene = typeof o.nachricht === 'string' ? o.nachricht.trim() : '';
  const absaetze = eigene
    ? eigene.split(/\r?\n[ \t]*\r?\n/).map((a) => a.trim()).filter(Boolean)
    : standardAbsaetze({ ...o, sprache: s });
  const text = `${absaetze.join('\n\n')}\n`;
  const html = `<!DOCTYPE html>
<html lang="${s}"><head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<div style="max-width:560px">
${absaetze.map((a) => `<p style="margin:0 0 16px">${escapeHtml(a).replace(/\r?\n/g, '<br>')}</p>`).join('\n')}
</div>
</body></html>
`;
  return { subject, text, html, sprache: s };
}
