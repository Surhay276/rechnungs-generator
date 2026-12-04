// E-Rechnungs-Leser: kleine Helfer für den Zugriff auf XML-Elemente.
// Arbeitet nur mit localName, namespaceURI, children, textContent und getAttribute.
// So laufen dieselben Parser im Browser (DOMParser) und in Node-Tests (eigener Mini-Parser).

export const NS = Object.freeze({
  UBL_INVOICE: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  UBL_CREDITNOTE: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
  CII: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
  ZF1: 'urn:ferd:CrossIndustryDocument:invoice:1p0',
});

export class XmlError extends Error {
  constructor(message, detail = '') {
    super(message);
    this.name = 'XmlError';
    this.code = message;
    this.detail = detail;
  }
}

/** Direkte Kind-Elemente (ohne Text-Knoten). */
export function elements(el) {
  const out = [];
  if (!el) return out;
  const c = el.children;
  for (let i = 0; i < c.length; i += 1) out.push(c[i]);
  return out;
}

const split = (seg) => seg.split('|');

/** Alle direkten Kinder mit einem der Namen (Alternativen mit „|“). */
export function kids(el, names) {
  const want = split(names);
  return elements(el).filter((k) => want.includes(k.localName));
}

/** Alle Elemente auf einem Pfad wie „A/B|C/D“. */
export function all(el, path) {
  if (!el) return [];
  let cur = [el];
  for (const seg of path.split('/')) {
    const next = [];
    for (const c of cur) next.push(...kids(c, seg));
    if (!next.length) return [];
    cur = next;
  }
  return cur;
}

/** Erstes Element auf einem Pfad oder null. */
export function one(el, path) {
  return all(el, path)[0] ?? null;
}

/** Text des ersten Elements auf dem Pfad, getrimmt; '' wenn nicht vorhanden. */
export function text(el, path) {
  const n = path ? one(el, path) : el;
  return n ? String(n.textContent ?? '').trim() : '';
}

/** Attribut des ersten Elements auf dem Pfad; '' wenn nicht vorhanden. */
export function attr(el, path, name) {
  const n = path ? one(el, path) : el;
  if (!n) return '';
  const v = n.getAttribute(name);
  return v == null ? '' : String(v).trim();
}

/** Prüft, ob ein Pfad existiert. */
export function has(el, path) {
  return one(el, path) !== null;
}

/**
 * Parser für den Browser: DOMParser mit 'application/xml'.
 * DOCTYPE-Deklarationen lehnen wir ab (E-Rechnungen brauchen keine, und so gibt es keine Entitäten-Tricks).
 */
export function parseXmlBrowser(xmlText) {
  if (/<!DOCTYPE/i.test(xmlText.slice(0, 4096))) throw new XmlError('xml-doctype');
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) {
    const detail = String(err.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    throw new XmlError('xml-broken', detail);
  }
  return doc.documentElement;
}
