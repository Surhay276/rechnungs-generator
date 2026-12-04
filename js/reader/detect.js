// E-Rechnungs-Leser: Dateityp erkennen (PDF oder XML), Text dekodieren, Rechnungsart bestimmen.
import { NS } from './xml.js?v=1';

export const MAX_BYTES = 20 * 1024 * 1024;

/** 'pdf' | 'xml' | 'unknown' */
export function sniffType(bytes) {
  const n = Math.min(bytes.length, 1024);
  let head = '';
  for (let i = 0; i < n; i += 1) head += String.fromCharCode(bytes[i]);
  if (head.includes('%PDF-')) return 'pdf';
  let i = 0;
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) i = 3;
  else if ((bytes[0] === 0xFF && bytes[1] === 0xFE) || (bytes[0] === 0xFE && bytes[1] === 0xFF)) i = 2;
  while (i < n && (bytes[i] === 0 || bytes[i] === 9 || bytes[i] === 10 || bytes[i] === 13 || bytes[i] === 32)) i += 1;
  return bytes[i] === 0x3C ? 'xml' : 'unknown';
}

/** XML-Bytes in Text wandeln: BOM beachten, sonst encoding aus der XML-Deklaration, Standard UTF-8. */
export function decodeXml(bytes) {
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  let head = '';
  for (let i = 0; i < Math.min(bytes.length, 200); i += 1) head += String.fromCharCode(bytes[i]);
  const enc = /<\?xml[^>]*encoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(head)?.[1];
  let dec;
  try { dec = new TextDecoder(enc || 'utf-8'); } catch { dec = new TextDecoder('utf-8'); }
  // Die Deklaration mit fremder Kodierung entfernen, damit der Parser den (schon dekodierten) Text nicht falsch liest
  return dec.decode(bytes).replace(/^(\s*<\?xml[^>]*?)\s+encoding\s*=\s*["'][^"']*["']/, '$1');
}

/** Art der Rechnung anhand des Wurzelelements. */
export function rootKind(root) {
  const ln = root?.localName;
  const ns = root?.namespaceURI || '';
  if (ln === 'Invoice' && (ns === NS.UBL_INVOICE || ns.startsWith('urn:oasis:names:specification:ubl:'))) return 'ubl-invoice';
  if (ln === 'CreditNote' && (ns === NS.UBL_CREDITNOTE || ns.startsWith('urn:oasis:names:specification:ubl:'))) return 'ubl-creditnote';
  if (ln === 'CrossIndustryInvoice' && ns.startsWith('urn:un:unece:uncefact:data:standard:CrossIndustryInvoice')) return 'cii';
  if (ln === 'CrossIndustryDocument' && ns.startsWith('urn:ferd:CrossIndustryDocument')) return 'zf1';
  return 'unknown';
}
