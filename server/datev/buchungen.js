// Rechnungen und Zahlungen in DATEV-Buchungen übersetzen (reine Logik, ohne Datenbank).
//
// Eine Buchung je Rechnung und Steuersatz (Gruppe der Steuer-Aufstellung aus shared/calc.js):
//   Konto = Debitor, Gegenkonto = Erlöskonto des Steuerfalls, Umsatz = Bruttobetrag der Gruppe,
//   Soll/Haben aus Sicht des Debitors: Rechnung S, Stornorechnung (kind 'storno') H.
//   Negative Gruppen (Gutschriftspositionen) drehen das Kennzeichen ebenfalls.
// Schlussrechnung (kind 'final'): volle Leistung wie oben, dazu je Abschlag eine Gegenbuchung (H),
//   damit der Debitor nur den Restbetrag zeigt. Die Abschlagsrechnungen selbst sind normale Buchungen.
// Fremdwährung: Umrechnung mit dem Kurs aus der Rechnung (fxRate, Euro je Einheit), sonst wird die
//   Rechnung nicht exportiert und es gibt eine Warnung.
// Zahlung: Konto = Geldkonto (Bank) im Soll, Gegenkonto = Debitor, Belegfeld 1 = Rechnungsnummer (OPOS).
import { invoiceTotals } from '../../shared/calc.js';
import { settingsFor } from '../../shared/lock.js';
import { isEU, kindOf } from '../../shared/tax.js';
import { centsInEUR } from '../../shared/einvoice.js';
import { toCents } from '../../shared/money.js';
import { belegfeld, ustIdTeilen } from './format.js';
import { gegenkontoFuer } from './konten.js';

/** Schlüssel für die stabile Debitor-Zuordnung: Kunden-ID aus dem Adressbuch, sonst Name und USt-IdNr. */
export function kundenSchluessel(kunde = {}) {
  if (kunde.id) return `id:${String(kunde.id)}`;
  const name = String(kunde.name ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  const ust = String(kunde.vatId ?? '').replace(/\s/g, '').toUpperCase();
  return `name:${name}|${ust}`;
}

/** Steuerfall einer Gruppe der Steuer-Aufstellung. */
export function steuerfall(gruppe, { kleinunternehmer, land }) {
  if (kleinunternehmer) return 'kleinunternehmer';
  switch (gruppe.category) {
    case 'S': return gruppe.rate === 7 ? 's7' : 's19';
    case 'Z': return 'nullsatz';
    case 'K': return 'igl';
    case 'G': return 'ausfuhr';
    case 'AE': {
      const l = String(land || 'DE').toUpperCase();
      if (l === 'DE') return 'rcInland';
      return isEU(l) ? 'rcEu' : 'drittland';
    }
    case 'E': return gruppe.types.length === 1 && gruppe.types[0] === 'M' ? 'differenz' : 'steuerfrei';
    default: return 's19';
  }
}

const warnung = (code, text, rechnung) => ({ code, text, ...(rechnung ? { rechnung } : {}) });

/** Buchungstext (max. 60 Zeichen): Kundenname, bei Storno mit Vorsatz. */
function text(vorsatz, kunde, nummer) {
  const name = String(kunde?.name ?? '').trim() || 'Kunde';
  return `${vorsatz ? `${vorsatz} ` : ''}${nummer} ${name}`.slice(0, 60);
}

/**
 * Buchungen einer abgeschlossenen Rechnung.
 * @param {{ nummer: string, datum: string, faellig?: string|null, data: object }} rechnung
 * @param {{ einstellungen: object, firmenSettings: object, debitor: number }} kontext
 * @returns {{ buchungen: object[], summen: { netto: number, steuer: number, brutto: number }, warnungen: object[], exportiert: boolean }}
 */
export function rechnungsBuchungen(rechnung, { einstellungen, firmenSettings = {}, debitor }) {
  const inv = rechnung.data ?? {};
  const nummer = rechnung.nummer || inv.number || '';
  const warnungen = [];
  const leer = { buchungen: [], summen: { netto: 0, steuer: 0, brutto: 0 }, warnungen, exportiert: false };
  const settings = settingsFor(inv, firmenSettings);
  const kleinunternehmer = Boolean(settings.kleinunternehmer);

  let t;
  try {
    t = invoiceTotals(inv, settings);
  } catch (err) {
    warnungen.push(warnung('berechnung', `Rechnung ${nummer}: Die Beträge lassen sich nicht berechnen (${err.message}). Sie fehlt im Export.`, nummer));
    return leer;
  }

  const waehrung = String(inv.currency || 'EUR').toUpperCase();
  let inEur = (c) => c;
  const zusatz = [];
  if (waehrung !== 'EUR') {
    const kurs = String(inv.fxRate ?? '').trim();
    try {
      if (!kurs) throw new Error('kein Kurs');
      centsInEUR(100, kurs);
    } catch {
      warnungen.push(warnung('fremdwaehrung_ohne_kurs',
        `Rechnung ${nummer} ist in ${waehrung} ohne Umrechnungskurs. Sie fehlt im Export, bitte buche sie von Hand.`, nummer));
      return leer;
    }
    inEur = (c) => centsInEUR(c, kurs);
    zusatz.push(['Fremdwährung', `${waehrung} Kurs ${kurs}${inv.fxDate ? ` vom ${inv.fxDate}` : ''}`]);
    warnungen.push(warnung('fremdwaehrung', `Rechnung ${nummer} ist in ${waehrung}. Umgerechnet mit dem Kurs aus der Rechnung (1 ${waehrung} = ${kurs} EUR).`, nummer));
  }

  const beleg = belegfeld(nummer);
  if (!beleg.wert) {
    warnungen.push(warnung('belegnummer_fehlt', 'Eine Rechnung ohne Nummer fehlt im Export.', null));
    return leer;
  }
  if (beleg.geaendert) {
    warnungen.push(warnung('belegnummer_angepasst',
      `Rechnungsnummer ${nummer} enthält Zeichen, die DATEV im Belegfeld nicht erlaubt${beleg.gekuerzt ? ', oder ist länger als 36 Zeichen' : ''}. Exportiert als ${beleg.wert}.`, nummer));
  }

  const kind = kindOf(inv).key;
  const vorzeichen = kind === 'storno' ? -1 : 1;
  const kunde = inv.customer ?? {};
  const land = String(kunde.country || 'DE').toUpperCase();
  const ust = ustIdTeilen(kunde.vatId);
  const faellig = kind === 'storno' ? null : rechnung.faellig ?? null;
  const leistungsdatum = inv.serviceMode === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(inv.serviceFrom ?? '') ? inv.serviceFrom : null;
  const buchungen = [];
  const summen = { netto: 0, steuer: 0, brutto: 0 };

  const neueBuchung = (fall, cents, buText, extra = {}) => {
    if (cents === 0) return;
    const euUstId = ['igl', 'rcEu'].includes(fall) && ust && ust[0] !== 'DE' ? `${ust[0]}${ust[1]}` : undefined;
    buchungen.push({
      cents: Math.abs(cents), sh: cents > 0 ? 'S' : 'H', konto: debitor, gegenkonto: gegenkontoFuer(einstellungen, fall, rechnung.datum),
      bu: einstellungen.buSchluessel?.[fall] || undefined, datum: rechnung.datum, beleg: beleg.wert, text: buText,
      euUstId, faellig: faellig ?? undefined, leistungsdatum: leistungsdatum ?? undefined, zusatz, steuerfall: fall, ...extra,
    });
  };

  const faelle = new Set();
  for (const g of t.breakdown) {
    const fall = steuerfall(g, { kleinunternehmer, land });
    faelle.add(fall);
    const brutto = vorzeichen * inEur(g.gross + g.rounding);
    const netto = vorzeichen * inEur(g.base);
    neueBuchung(fall, brutto, text(kind === 'storno' ? 'Storno' : '', kunde, nummer));
    summen.brutto += brutto;
    summen.netto += netto;
    summen.steuer += brutto - netto;
  }
  if (faelle.has('nullsatz') || faelle.has('differenz')) {
    warnungen.push(warnung('konto_pruefen',
      `Rechnung ${nummer}: Für ${faelle.has('nullsatz') ? 'den Nullsteuersatz' : 'die Differenzbesteuerung'} gibt es kein festes Automatikkonto. Prüfe das Erlöskonto mit deinem Steuerberater.`, nummer));
  }
  if (faelle.has('rcInland') || faelle.has('rcEu') || faelle.has('igl')) {
    if (!ust) warnungen.push(warnung('ustid_fehlt', `Rechnung ${nummer}: Die USt-IdNr. des Kunden fehlt oder ist unvollständig (nötig für die Zusammenfassende Meldung).`, nummer));
  }

  // Schlussrechnung: Abschläge mindern die Forderung (Gegenbuchung im Haben)
  if (kind === 'final' && (inv.prepayments ?? []).length) {
    const hauptfall = steuerfall(t.breakdown[0] ?? { category: 'S', rate: 19, types: ['S19'] }, { kleinunternehmer, land });
    for (const p of inv.prepayments) {
      let brutto; let steuer;
      try { brutto = toCents(p.gross); steuer = toCents(p.tax ?? 0); } catch { continue; }
      const netto = brutto - steuer;
      let fall = hauptfall;
      if (steuer > 0 && netto > 0 && !kleinunternehmer) fall = Number((BigInt(steuer) * 100n + BigInt(netto) / 2n) / BigInt(netto)) === 7 ? 's7' : 's19';
      neueBuchung(fall, -inEur(brutto), `Abschlag ${p.number ?? ''} zu ${nummer}`.slice(0, 60));
      summen.brutto -= inEur(brutto);
      summen.netto -= inEur(netto);
      summen.steuer -= inEur(brutto) - inEur(netto);
    }
    warnungen.push(warnung('schlussrechnung',
      `Schlussrechnung ${nummer}: Die Abschläge sind als Minderung gebucht. Prüfe die Anzahlungsbuchungen mit deinem Steuerberater.`, nummer));
  }
  return { buchungen, summen, warnungen, exportiert: true };
}

/**
 * Buchung eines Zahlungseingangs (Bank an Debitor).
 * @param {{ cents: number, datum: string, nummer: string, kunde?: object, data?: object }} zahlung
 */
export function zahlungsBuchung(zahlung, { einstellungen, debitor }) {
  const warnungen = [];
  const inv = zahlung.data ?? {};
  const waehrung = String(inv.currency || 'EUR').toUpperCase();
  let cents = zahlung.cents;
  if (waehrung !== 'EUR') {
    try { cents = centsInEUR(cents, String(inv.fxRate ?? '')); } catch {
      warnungen.push(warnung('fremdwaehrung_ohne_kurs',
        `Zahlung zu Rechnung ${zahlung.nummer} ist in ${waehrung} ohne Umrechnungskurs. Sie fehlt im Export.`, zahlung.nummer));
      return { buchung: null, warnungen };
    }
  }
  if (cents === 0) return { buchung: null, warnungen };
  const beleg = belegfeld(zahlung.nummer);
  return {
    buchung: {
      cents: Math.abs(cents), sh: cents > 0 ? 'S' : 'H', konto: einstellungen.geldkonto, gegenkonto: debitor,
      datum: zahlung.datum, beleg: beleg.wert, text: text('Zahlung', inv.customer, zahlung.nummer), zusatz: [], steuerfall: null,
    },
    warnungen,
  };
}
