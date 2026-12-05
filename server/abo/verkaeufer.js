// Verkäufer der eigenen Abo-Rechnungen (TP24): Saldwell, Angaben aus dem Impressum.
// Format wie die Firmeneinstellungen der App (shared/samples.mjs: sampleSettings), damit Rechnung,
// XRechnung und ZUGFeRD-PDF mit denselben Modulen aus shared/ entstehen wie in der App.
// Regelbesteuerung (keine Kleinunternehmerregelung), alle Preise inkl. 19 % USt.

/** Präfix der Rechnungsnummern: SW-<Jahr>-<5 Stellen>. */
export const NUMMER_PRAEFIX = 'SW';
export const NUMMER_STELLEN = 5;

const FIRMA = Object.freeze({
  name: 'Hüseyin Surhay Yilmaz - Surhay',
  contact: 'Hüseyin Surhay Yilmaz',
  street: 'Kolonnenstraße 8',
  zip: '10827',
  city: 'Berlin',
  country: 'DE',
  taxId: '',
  vatId: 'DE460132065',
  email: 'kontakt@saldwell.com',
  phone: '+49 15251780665',
  website: 'saldwell.com',
  iban: '',
  bic: '',
  bank: '',
  logo: '',
  legalForm: 'einzel',
  registerCourt: '',
  registerNumber: '',
  officers: '',
});

/**
 * Firmeneinstellungen des Verkäufers im Format der App. Jeder Aufruf liefert eine frische Kopie.
 * Keine IBAN: Abo-Rechnungen sind bei Ausstellung schon über Stripe bezahlt (siehe rechnung.js).
 */
export function verkaeuferEinstellungen() {
  return {
    company: { ...FIRMA },
    kleinunternehmer: false,
    numberFormat: { pattern: `${NUMMER_PRAEFIX}-{JJJJ}-{NR}`, digits: NUMMER_STELLEN },
    defaults: { intro: '', note: '', paymentDays: 0 },
    design: { color: '#1D2939', head: 'filled' },
    zugferd: true,
  };
}
