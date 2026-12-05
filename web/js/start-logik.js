/**
 * Start des Editors: reine Logik ohne DOM (direkte Wege über ?neu=, leere Entwürfe).
 * Läuft im Browser und in Node (Tests).
 */
import { isLocked, kindOf } from '../../shared/invoice.js?v=52';

/** Hat ein Entwurf schon Inhalt (Kunde oder eine Leistung)? Leere Entwürfe zählen nicht. */
export function hatInhalt(inv) {
  if (!inv) return false;
  if (String(inv.customer?.name ?? '').trim()) return true;
  return (inv.items ?? []).some((i) => String(i.description ?? '').trim() || String(i.unitPrice ?? '').trim());
}

// ---------- Direkte Wege (?neu=…) ----------
/** Erlaubte Werte für ?neu=: neue Rechnung, neues Angebot, neue Serie. */
export const NEU_WEGE = Object.freeze(['rechnung', 'angebot', 'serie']);

/**
 * Liest ?neu= aus der Adresse (z. B. location.search). Unbekannte Werte zählen nicht.
 * @returns {'rechnung'|'angebot'|'serie'|null}
 */
export function neuerWeg(suche) {
  let wert;
  try { wert = new URLSearchParams(String(suche ?? '')).get('neu'); } catch { return null; }
  const w = String(wert ?? '').trim().toLowerCase();
  return NEU_WEGE.includes(w) ? w : null;
}

/** Adresse ohne ?neu= (für history.replaceState); andere Parameter und der Anker bleiben. */
export function ohneNeu(pfad, suche, anker = '') {
  const p = new URLSearchParams(String(suche ?? ''));
  p.delete('neu');
  const rest = p.toString();
  return `${pfad}${rest ? `?${rest}` : ''}${anker ?? ''}`;
}

/**
 * Kann der offene Eintrag als frischer Entwurf dienen? Nur ein Entwurf ohne Inhalt.
 * So legt ?neu=rechnung nicht bei jedem Klick einen weiteren leeren Entwurf an.
 */
export function leererEntwurf(inv) {
  return Boolean(inv) && !isLocked(inv) && kindOf(inv).key === 'invoice' && !hatInhalt(inv);
}
