/**
 * Zurück zum Start mit angefangenem Entwurf: reine Entscheidung ohne DOM (Anzeige in entwurf-frage.js).
 * Läuft im Browser und in Node (Tests).
 *
 * Gefragt wird nur bei einem offenen Entwurf, in den schon etwas eingetragen ist. Verglichen wird mit dem,
 * was eine neue Rechnung von sich aus mitbringt (store.newInvoice mit den Vorgaben aus den Einstellungen).
 * Nummer und Datum vergibt die App selbst, sie zählen nicht als Eingabe.
 */
import { isLocked } from '../../shared/invoice.js?v=46';
import { hatInhalt, leererEntwurf } from './start-logik.js?v=46';

const text = (wert) => String(wert ?? '').trim();
const KUNDEN_FELDER = ['street', 'zip', 'city', 'email', 'phone', 'vatId', 'reference'];

/** Weicht eine Leistung von einer frisch angelegten ab (Beschreibung, Preis, Menge, Einheit, Rabatt)? */
function leistungGeaendert(item) {
  if (!item) return false;
  if (text(item.description) || text(item.details) || text(item.unitPrice)) return true;
  if (text(item.quantity ?? '1') !== '1' || (item.unit ?? 'H87') !== 'H87') return true;
  return Boolean(item.discount);
}

/**
 * Hat der Nutzer in diesem Entwurf schon etwas eingetragen oder umgestellt?
 * @param inv       die offene Rechnung
 * @param settings  Einstellungen (für die Vorgaben: Einleitung, Schlusstext, Zahlungsziel, Bruttopreise)
 */
export function hatEingaben(inv, settings = {}) {
  if (!inv) return false;
  if (hatInhalt(inv)) return true;
  const kunde = inv.customer ?? {};
  if (text(kunde.id) || KUNDEN_FELDER.some((f) => text(kunde[f]))) return true;
  if ((kunde.country || 'DE') !== 'DE' || kunde.isPublic) return true;

  const items = inv.items ?? [];
  if (items.length > 1 || items.some(leistungGeaendert)) return true;

  if (text(inv.discount?.value)) return true;
  if (inv.skonto?.enabled || inv.giroCode || inv.retentionNotice || (inv.prepayments ?? []).length) return true;
  if ((inv.currency || 'EUR') !== 'EUR') return true;
  if ((inv.serviceMode ?? 'same') !== 'same' || text(inv.serviceFrom) || text(inv.serviceTo)) return true;
  if (text(inv.dueDate)) return true;

  const vorgaben = settings?.defaults ?? {};
  if (Number(inv.paymentDays ?? 14) !== Number(vorgaben.paymentDays ?? 14)) return true;
  if (Boolean(inv.pricesGross) !== Boolean(vorgaben.pricesGross)) return true;
  if (text(inv.intro) !== text(vorgaben.intro) || text(inv.note) !== text(vorgaben.note)) return true;
  return false;
}

/**
 * Vor dem Wechsel zum Start fragen? Nur bei offenen Entwürfen mit Eingaben.
 * Abgeschlossene Rechnungen (auch Stornorechnungen) verlässt man ohne Frage.
 */
export function frageNoetig(inv, settings = {}) {
  return Boolean(inv) && !isLocked(inv) && hatEingaben(inv, settings);
}

/**
 * Speicherstand ohne den verworfenen Entwurf. Abgeschlossene Rechnungen bleiben immer erhalten
 * (Aufbewahrungspflicht): dann kommt der Stand unverändert zurück.
 * Offen ist danach ein leerer Entwurf: ein vorhandener wird weiterverwendet, sonst legt `neu(store)` einen an.
 * @returns {{ store: object, verworfen: boolean }}
 */
export function ohneEntwurf(store, id, neu) {
  const ziel = store.invoices.find((i) => i.id === id);
  if (!ziel || isLocked(ziel)) return { store, verworfen: false };
  const rest = { ...store, invoices: store.invoices.filter((i) => i.id !== id) };
  let offen = rest.invoices.find(leererEntwurf);
  if (!offen) {
    offen = neu(rest);
    rest.invoices = [...rest.invoices, offen];
  }
  return { store: { ...rest, currentId: offen.id }, verworfen: true };
}
