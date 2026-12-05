/**
 * „Für die Rechnung fehlt noch“: kleines Fenster beim Export (PDF und E-Rechnung).
 *
 * Fehlen beim Export Angaben zur eigenen Firma, fragt das Fenster genau diese ab, statt die ganzen
 * Einstellungen zu öffnen: die Pflichtangaben nach § 14 Abs. 4 UStG (Name, Anschrift, Steuernummer oder
 * USt-IdNr., wie im Willkommensfenster, shared/firma-minimum.js) und für die XRechnung zusätzlich
 * E-Mail, Telefon und IBAN (shared/validate.js, validateXRechnungFields).
 * Rechtsform und Registerangaben (GmbH, UG, e. K. …) fragt das Fenster nicht ab: Das sind mehrere
 * abhängige Felder mit Auswahl. Fehlen sie, öffnen danach wie bisher die Einstellungen an der Stelle.
 * Gespeichert wird wie im Einstellungsfenster (setPath + update), danach läuft der Export weiter.
 *
 * Die reinen Hilfsfunktionen oben laufen auch in Node (Tests); DOM nur innerhalb von initFehlendeAngaben.
 */
import { checkInvoice, validateXRechnungFields, isError } from '../../shared/validate.js?v=55';
import { angezeigteSteuerkennung, firmaAusEingaben, teileSteuerkennung, steuerfeldTexte, EINGABE_SCHLUESSEL } from '../../shared/firma-minimum.js?v=55';
import { zeigeFeldMeldung, pruefeLaufend } from './feld-meldung.js?v=55';

/**
 * Eingabefelder des Fensters in Anzeigereihenfolge.
 * key: Schlüssel für firmaAusEingaben und Element-ID „fa-<key>“, felder: Prüffelder aus validate.js.
 * PLZ und Ort stehen in einer Zeile und erscheinen immer zusammen.
 * „ustid“ erscheint nur, wenn Steuernummer und USt-IdNr. beide gespeichert und beide ungültig sind
 * (dann stehen zwei Felder da, jedes mit eigenem Namen), siehe fehlendeAngaben.
 */
export const FELDER = Object.freeze([
  Object.freeze({ key: 'name', felder: ['company.name'] }),
  Object.freeze({ key: 'street', felder: ['company.street'] }),
  Object.freeze({ key: 'zip', felder: ['company.zip'], ort: true }),
  Object.freeze({ key: 'city', felder: ['company.city'], ort: true }),
  Object.freeze({ key: 'steuer', felder: ['company.taxId', 'company.vatId'] }),
  Object.freeze({ key: 'ustid', felder: ['company.vatId'], nurZusammen: true }),
  Object.freeze({ key: 'email', felder: ['company.email'], eRechnung: true }),
  Object.freeze({ key: 'phone', felder: ['company.phone'], eRechnung: true }),
  Object.freeze({ key: 'iban', felder: ['company.iban'], eRechnung: true }),
]);
const ABGEDECKT = new Set(FELDER.flatMap((f) => f.felder));
const feldZu = (key) => FELDER.find((f) => f.key === key);

export const TEXTE = Object.freeze({
  titel: Object.freeze({ rechnung: 'Für die Rechnung fehlt noch', erechnung: 'Für die E-Rechnung fehlt noch' }),
  lead: 'Einmal eintragen, dann bist du fertig.',
  leadRest: 'Einmal eintragen. Den Rest ergänzt du in den Einstellungen.',
  steuer: 'Steuernummer oder USt-IdNr.',
  steuernummer: 'Deine Steuernummer',
  ustId: 'Deine USt-IdNr.',
  hinweis: Object.freeze({
    rechnung: 'Pflicht auf jeder Rechnung. Wird in deinen Firmendaten gespeichert.',
    erechnung: 'Pflicht für die E-Rechnung. Wird in deinen Firmendaten gespeichert.',
    beides: 'Pflicht für Rechnung und E-Rechnung. Wird in deinen Firmendaten gespeichert.',
  }),
});

const filled = (v) => String(v ?? '').trim() !== '';

/**
 * Was fehlt der eigenen Firma für diesen Export?
 * @param {{ field: string, message: string, level?: string }[]} meldungen Prüfmeldungen des Exports (checkInvoice, bei 'xml' plus validateXRechnungFields)
 * @param {{ mode?: 'pdf'|'xml', company?: object }} lage Export und bisherige Firmendaten
 * @returns {{ mode: 'pdf'|'xml', felder: string[], art: 'rechnung'|'erechnung', steuerAls: 'taxId'|'vatId'|null,
 *   steuerName: 'steuer'|'steuernummer'|'ustId', nurUstId: boolean, zweiSteuerfelder: boolean, rest: boolean }}
 *   felder: Schlüssel aus FELDER (leer = Fenster nicht nötig); steuerAls: welches Feld das Steuerfeld ersetzt;
 *   steuerName: Schlüssel in TEXTE für den Namen des Steuerfelds;
 *   nurUstId: es fehlt nur die USt-IdNr. zur vorhandenen Steuernummer;
 *   zweiSteuerfelder: Steuernummer und USt-IdNr. sind beide falsch, je ein eigenes Feld („steuer“ und „ustid“);
 *   rest: weitere Firmenfehler (Rechtsform, BIC) bleiben
 */
export function fehlendeAngaben(meldungen = [], { mode = 'pdf', company = {} } = {}) {
  const fehler = meldungen.filter((m) => isError(m) && m.field.startsWith('company.'));
  const betroffen = (f) => !f.nurZusammen && fehler.some((e) => f.felder.includes(e.field));
  const ort = FELDER.some((f) => f.ort && betroffen(f));
  const steuerFehler = fehler.some((e) => e.field === 'company.taxId');
  const ustFehler = fehler.some((e) => e.field === 'company.vatId');
  // Eine gespeicherte, aber falsche Steuernummer und dazu eine falsche oder fehlende USt-IdNr.: Ein Feld allein
  // könnte nur eine der beiden reparieren, der Fehler der anderen bliebe unsichtbar stehen.
  const zweiSteuerfelder = steuerFehler && ustFehler && filled(company?.taxId);
  const felder = FELDER.filter((f) => betroffen(f) || (f.ort && ort) || (f.key === 'ustid' && zweiSteuerfelder)).map((f) => f.key);
  const nurE = felder.length > 0 && felder.every((key) => feldZu(key).eRechnung);
  // Steuernummer passt, aber die USt-IdNr. fehlt oder ist ungültig: nur die USt-IdNr. abfragen, die Steuernummer bleibt
  const nurUstId = felder.includes('steuer') && filled(company?.taxId) && ustFehler && !steuerFehler;
  // Falsche Steuernummer neben einer gültigen USt-IdNr.: das Feld heißt, was drinsteht
  const nurSteuernummer = steuerFehler && !ustFehler && filled(company?.taxId) && filled(company?.vatId);
  return {
    mode,
    felder,
    art: mode === 'xml' && nurE ? 'erechnung' : 'rechnung',
    steuerAls: nurUstId ? 'vatId' : zweiSteuerfelder ? 'taxId' : angezeigteSteuerkennung(company).feld,
    steuerName: nurUstId ? 'ustId' : zweiSteuerfelder || nurSteuernummer ? 'steuernummer' : 'steuer',
    nurUstId,
    zweiSteuerfelder,
    rest: fehler.some((e) => !ABGEDECKT.has(e.field)),
  };
}

/** Prüffelder eines Eingabefelds; bei zwei Steuerfeldern gehört jedes nur zu seiner Kennung. */
const prueffelder = (key, { zweiSteuerfelder = false } = {}) =>
  (zweiSteuerfelder && key === 'steuer' ? ['company.taxId'] : feldZu(key)?.felder ?? []);

/**
 * Firmendaten nach den Eingaben im Fenster (neues Objekt).
 * Bei zwei Steuerfeldern schreibt jedes Feld genau seine Kennung: die Steuernummer wie eingegeben,
 * die USt-IdNr. einheitlich geschrieben (wie teileSteuerkennung). Ein leeres Feld löscht die Kennung.
 */
export function firmaFuerLage(company = {}, werte = {}, { steuerAls = null, zweiSteuerfelder = false } = {}) {
  if (!zweiSteuerfelder) return firmaAusEingaben(company, werte, steuerAls);
  const { steuer, ustid, ...rest } = werte;
  const next = firmaAusEingaben(company, rest, null);
  if (steuer !== undefined) next.taxId = String(steuer ?? '').trim();
  if (ustid !== undefined) {
    const t = teileSteuerkennung(ustid);
    next.vatId = t.feld === 'vatId' ? t.wert : String(ustid ?? '').trim();
  }
  return next;
}

/** Hinweis unter den Feldern: wofür die Angaben gebraucht werden. */
export function hinweisFuer(felder = []) {
  const e = felder.some((key) => feldZu(key).eRechnung);
  const pflicht = felder.some((key) => !feldZu(key).eRechnung);
  return TEXTE.hinweis[e && pflicht ? 'beides' : e ? 'erechnung' : 'rechnung'];
}

/** Vorbelegung der Eingabefelder aus den Firmendaten. */
export function startWerte(company = {}, { felder = [], steuerAls = null } = {}) {
  const c = company ?? {};
  const wert = (key) => {
    if (key === 'steuer') return steuerAls ? c[steuerAls] ?? '' : '';
    if (key === 'ustid') return c.vatId ?? '';
    return c[key] ?? '';
  };
  return Object.fromEntries(felder.map((key) => [key, wert(key)]));
}

/**
 * Prüft Eingaben im Fenster mit denselben Meldungen wie beim Export.
 * @param {object} inv Rechnung
 * @param {object} settings bisherige Einstellungen (bleiben unverändert)
 * @param {object} context Prüfkontext (validationContext)
 * @param {{ mode: 'pdf'|'xml', steuerAls: 'taxId'|'vatId'|null, zweiSteuerfelder?: boolean, werte: Record<string, string> }} eingabe werte: key aus FELDER → Eingabe
 * @returns {Map<string, string>} key → Fehlermeldung, nur für die übergebenen Felder
 */
export function angabenFehler(inv, settings = {}, context = {}, { mode = 'pdf', steuerAls = null, zweiSteuerfelder = false, werte = {} } = {}) {
  const s = { ...settings, company: firmaFuerLage(settings.company, werte, { steuerAls, zweiSteuerfelder }) };
  const meldungen = (mode === 'xml' ? validateXRechnungFields(inv, s, context) : checkInvoice(inv, s, context)).filter(isError);
  const result = new Map();
  for (const key of Object.keys(werte)) {
    const felder = prueffelder(key, { zweiSteuerfelder });
    const treffer = meldungen.find((e) => felder.includes(e.field));
    if (treffer) result.set(key, treffer.message);
  }
  return result;
}

// ---------- Oberfläche ----------

/**
 * Bindet das Fenster #fehlende-angaben an.
 * @param {{ settings: () => object, invoice: () => object, context: () => object, setPath: Function, update: () => void, nachSpeichern?: () => void }} deps
 * @returns {{ frage: (lage: ReturnType<typeof fehlendeAngaben>) => Promise<boolean> }} true, wenn gespeichert wurde und der Export weiterlaufen kann
 */
export function initFehlendeAngaben({ settings, invoice, context, setPath, update, nachSpeichern = () => {} }) {
  const dialog = document.getElementById('fehlende-angaben');
  if (!dialog) return { frage: async () => false };
  const $ = (id) => document.getElementById(id);
  const eingabe = (key) => $(`fa-${key}`);
  const beruehrt = new Set();
  let lage = fehlendeAngaben();

  const werte = () => Object.fromEntries(lage.felder.map((key) => [key, eingabe(key).value]));

  function zeigeFehler() {
    const fehler = angabenFehler(invoice(), settings(), context(), { ...lage, werte: werte() });
    for (const key of lage.felder) {
      zeigeFeldMeldung(eingabe(key), beruehrt.has(key) ? fehler.get(key) : undefined, beruehrt.has(key));
    }
    return fehler;
  }

  for (const { key } of FELDER) {
    pruefeLaufend(eingabe(key), {
      beimVerlassen: () => { if (lage.felder.includes(key)) { beruehrt.add(key); zeigeFehler(); } },
      pruefen: zeigeFehler,
    });
  }

  $('fa-form').addEventListener('submit', (e) => {
    e.preventDefault();
    for (const key of lage.felder) beruehrt.add(key);
    const fehler = zeigeFehler();
    const erstes = lage.felder.find((key) => fehler.has(key));
    if (erstes) { eingabe(erstes).focus(); return; }
    const s = settings();
    const neu = firmaFuerLage(s.company, werte(), lage);
    for (const key of EINGABE_SCHLUESSEL) {
      if ((s.company?.[key] ?? '') !== (neu[key] ?? '')) setPath(s, `company.${key}`, neu[key]);
    }
    nachSpeichern();
    update();
    dialog.close('gespeichert');
  });
  $('fa-abbrechen').addEventListener('click', () => dialog.close('abbrechen'));

  function frage(neueLage) {
    lage = neueLage;
    beruehrt.clear();
    $('fa-titel').textContent = TEXTE.titel[lage.art];
    $('fa-text').textContent = lage.rest ? TEXTE.leadRest : TEXTE.lead;
    $('fa-hinweis').textContent = hinweisFuer(lage.felder);
    $('fa-icon').setAttribute('href', lage.art === 'erechnung' ? '#i-code' : '#i-receipt');
    // Ein gemeinsames Feld heißt bei Kleinunternehmern nur „Steuernummer“ (shared/firma-minimum.js, steuerfeldTexte)
    $('fa-steuer-label').textContent = lage.steuerName === 'steuer' ? steuerfeldTexte(Boolean(settings().kleinunternehmer)).label : TEXTE[lage.steuerName];
    const start = startWerte(settings().company, lage);
    for (const { key } of FELDER) {
      const zeigen = lage.felder.includes(key);
      const input = eingabe(key);
      input.closest('.wk-feld').hidden = !zeigen;
      input.required = zeigen;
      input.value = zeigen ? start[key] : '';
      // Schon etwas drin, aber ungültig: gleich zeigen, was nicht passt
      if (zeigen && filled(input.value)) beruehrt.add(key);
    }
    const fehler = zeigeFehler();
    // Fokus aufs erste Feld, das leer oder ungültig ist (PLZ kann z. B. schon passen, wenn nur der Ort fehlt)
    const zuerst = lage.felder.find((key) => fehler.has(key) || !filled(eingabe(key).value)) ?? lage.felder[0];
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'gespeichert'), { once: true });
      dialog.returnValue = '';
      dialog.showModal();
      eingabe(zuerst)?.focus();
    });
  }

  return { frage };
}
