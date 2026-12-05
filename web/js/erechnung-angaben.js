/**
 * „Für die E-Rechnung fehlt noch“: kleines Fenster beim Export der E-Rechnung.
 *
 * Die XRechnung verlangt zusätzlich zu den Pflichtangaben nach § 14 UStG Kontaktdaten des Verkäufers
 * (E-Mail, Telefon) und für die Zahlung eine IBAN (shared/validate.js, validateXRechnungFields).
 * Fehlen nur diese Angaben, fragt das Fenster genau sie ab, statt die ganzen Einstellungen zu öffnen.
 * Gespeichert wird wie im Einstellungsfenster (setPath + update), danach läuft der Export weiter.
 *
 * Die reinen Hilfsfunktionen oben laufen auch in Node (Tests); DOM nur innerhalb von initERechnungAngaben.
 */
import { validateXRechnungFields, isError } from '../../shared/validate.js?v=32';

/** Angaben des Verkäufers, die nur die E-Rechnung zusätzlich braucht (Reihenfolge = Reihenfolge im Fenster). */
export const E_FELDER = Object.freeze([
  Object.freeze({ feld: 'company.email', id: 'ef-email' }),
  Object.freeze({ feld: 'company.phone', id: 'ef-phone' }),
  Object.freeze({ feld: 'company.iban', id: 'ef-iban' }),
]);
const E_FELD_NAMEN = new Set(E_FELDER.map((f) => f.feld));

/**
 * Welche Verkäufer-Angaben fehlen für die E-Rechnung? Leer, wenn keine fehlt oder wenn bei der eigenen
 * Firma noch mehr fehlt (dann bleibt es beim bisherigen Weg über die Einstellungen).
 * @param {{ field: string, message: string, level?: string }[]} meldungen z. B. aus validateXRechnungFields
 * @returns {string[]} Felder in der Reihenfolge von E_FELDER
 */
export function fehlendeEAngaben(meldungen = []) {
  const fehler = meldungen.filter(isError);
  if (fehler.some((e) => e.field.startsWith('company.') && !E_FELD_NAMEN.has(e.field))) return [];
  return E_FELDER.map((f) => f.feld).filter((feld) => fehler.some((e) => e.field === feld));
}

/**
 * Prüft Eingaben im Fenster mit denselben Meldungen wie beim Export.
 * @param {object} inv Rechnung
 * @param {object} settings bisherige Einstellungen (bleiben unverändert)
 * @param {object} context Prüfkontext (validationContext)
 * @param {Record<string, string>} werte Feld → Eingabe, z. B. { 'company.email': 'a@b.de' }
 * @returns {Map<string, string>} Feld → Fehlermeldung, nur für die übergebenen Felder
 */
export function eAngabenFehler(inv, settings = {}, context = {}, werte = {}) {
  const company = { ...settings.company };
  for (const [feld, wert] of Object.entries(werte)) company[feld.slice('company.'.length)] = String(wert ?? '').trim();
  const meldungen = validateXRechnungFields(inv, { ...settings, company }, context);
  const result = new Map();
  for (const feld of Object.keys(werte)) {
    const treffer = meldungen.find((e) => e.field === feld && isError(e));
    if (treffer) result.set(feld, treffer.message);
  }
  return result;
}

// ---------- Oberfläche ----------

/**
 * Bindet das Fenster #e-angaben an.
 * @param {{ settings: () => object, invoice: () => object, context: () => object, setPath: Function, update: () => void, nachSpeichern?: () => void }} deps
 * @returns {{ frage: (felder: string[]) => Promise<boolean> }} true, wenn gespeichert wurde und der Export weiterlaufen kann
 */
export function initERechnungAngaben({ settings, invoice, context, setPath, update, nachSpeichern = () => {} }) {
  const dialog = document.getElementById('e-angaben');
  if (!dialog) return { frage: async () => false };
  const $ = (id) => document.getElementById(id);
  const form = $('ef-form');
  const beruehrt = new Set();
  let offen = [];

  const eingabe = (feld) => $(E_FELDER.find((f) => f.feld === feld).id);
  const werte = () => Object.fromEntries(offen.map((feld) => [feld, eingabe(feld).value]));

  function zeigeFehler() {
    const fehler = eAngabenFehler(invoice(), settings(), context(), werte());
    for (const feld of offen) {
      const input = eingabe(feld);
      const hinweis = $(`${input.id}-fehler`);
      const meldung = beruehrt.has(feld) ? fehler.get(feld) : undefined;
      hinweis.textContent = meldung ?? '';
      hinweis.hidden = !meldung;
      if (meldung) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      input.closest('.wk-feld').classList.toggle('is-valid', beruehrt.has(feld) && !meldung && input.value.trim() !== '');
    }
    return fehler;
  }

  for (const { feld, id } of E_FELDER) {
    const input = $(id);
    input.addEventListener('blur', () => { if (offen.includes(feld)) { beruehrt.add(feld); zeigeFehler(); } });
    // Nach einer Meldung sofort beim Tippen neu prüfen, damit sie verschwindet, sobald es passt
    input.addEventListener('input', () => {
      if (input.hasAttribute('aria-invalid') || input.closest('.wk-feld').classList.contains('is-valid')) zeigeFehler();
    });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    for (const feld of offen) beruehrt.add(feld);
    const fehler = zeigeFehler();
    const erstes = offen.find((feld) => fehler.has(feld));
    if (erstes) { eingabe(erstes).focus(); return; }
    const s = settings();
    for (const [feld, wert] of Object.entries(werte())) setPath(s, feld, wert.trim());
    nachSpeichern();
    update();
    dialog.close('gespeichert');
  });
  $('ef-abbrechen').addEventListener('click', () => dialog.close('abbrechen'));

  function frage(felder) {
    offen = E_FELDER.map((f) => f.feld).filter((feld) => felder.includes(feld));
    beruehrt.clear();
    const company = settings().company ?? {};
    for (const { feld, id } of E_FELDER) {
      const zeigen = offen.includes(feld);
      const input = $(id);
      input.closest('.wk-feld').hidden = !zeigen;
      input.required = zeigen;
      input.value = zeigen ? company[feld.slice('company.'.length)] ?? '' : '';
      // Schon etwas drin, aber ungültig: gleich zeigen, was nicht passt
      if (zeigen && input.value.trim() !== '') beruehrt.add(feld);
    }
    zeigeFehler();
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'gespeichert'), { once: true });
      dialog.returnValue = '';
      dialog.showModal();
      eingabe(offen[0])?.focus();
    });
  }

  return { frage };
}
