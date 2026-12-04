// E-Rechnungs-Leser: Ablauf von der Datei bis zum Prüfergebnis. Läuft ohne Netz, nur im Speicher.
import { MAX_BYTES, sniffType, decodeXml, rootKind } from './detect.js?v=1';
import { extractEmbeddedFiles, pickInvoiceXml, PdfError } from './pdf-extract.js?v=2';
import { parseUBL } from './parse-ubl.js?v=1';
import { parseCII } from './parse-cii.js?v=1';
import { validate } from './rules.js?v=1';

const fail = (base, code, detail = '') => ({ ...base, ok: false, error: { code, detail } });

/**
 * Liest eine Datei und prüft sie.
 * @param {Uint8Array} bytes
 * @param {{ name?: string, parseXml: (text: string) => Element }} opts  parseXml wirft XmlError bei kaputtem XML
 */
export async function analyze(bytes, { name = '', parseXml }) {
  const base = { fileName: name, fileSize: bytes.length, source: '', pdf: null, xmlText: '', kind: '', invoice: null, result: null, error: null };
  if (!bytes.length) return fail(base, 'empty');
  if (bytes.length > MAX_BYTES) return fail(base, 'too-big');

  let xmlBytes = bytes;
  const type = sniffType(bytes);
  if (type === 'pdf') {
    base.source = 'pdf';
    let info;
    try {
      info = await extractEmbeddedFiles(bytes);
    } catch (e) {
      return fail(base, e instanceof PdfError ? e.code : 'pdf-broken', e?.detail || '');
    }
    const chosen = pickInvoiceXml(info.files);
    base.pdf = {
      version: info.version,
      encrypted: info.encrypted,
      xmlName: chosen?.name || '',
      files: info.files.map((f) => ({ name: f.name, mime: f.mime, size: f.data?.length || 0, relationship: f.relationship, description: f.description, data: f.data, isInvoice: f === chosen })),
    };
    if (!chosen) {
      if (info.encrypted) return fail(base, 'pdf-encrypted');
      return fail(base, info.files.length ? 'pdf-no-invoice-xml' : (info.intact === false ? 'pdf-broken' : 'pdf-no-xml'));
    }
    xmlBytes = chosen.data;
  } else if (type === 'xml') {
    base.source = 'xml';
  } else {
    return fail(base, 'unknown-type');
  }

  base.xmlText = decodeXml(xmlBytes);
  let root;
  try {
    root = parseXml(base.xmlText);
  } catch (e) {
    return fail(base, e?.code === 'xml-doctype' ? 'xml-doctype' : 'xml-broken', e?.detail || String(e?.message || ''));
  }
  base.kind = rootKind(root);
  if (base.kind === 'unknown') return fail(base, 'xml-unknown-root', root?.localName || '');
  try {
    base.invoice = base.kind === 'cii' || base.kind === 'zf1' ? parseCII(root) : parseUBL(root);
  } catch (e) {
    return fail(base, 'xml-read', String(e?.message || ''));
  }
  base.result = validate(base.invoice);
  return { ...base, ok: true };
}
