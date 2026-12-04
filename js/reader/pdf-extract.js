// E-Rechnungs-Leser: eingebettete Dateien (ZUGFeRD/Factur-X-XML) aus einer PDF holen.
// Ohne Bibliothek: Objekte einlesen (auch aus Objektströmen /ObjStm), Querverweis-Ströme (/XRef) für
// /Root und /Encrypt auswerten, Dateianhänge über Namensbaum, /AF und /Filespec finden,
// /FlateDecode mit DecompressionStream('deflate') entpacken (inkl. PNG-Prädiktoren).

const MAX_STREAM = 60 * 1024 * 1024; // Schutz vor „Zip-Bomben“ beim Entpacken

export class PdfError extends Error {
  constructor(code, detail = '') { super(code); this.name = 'PdfError'; this.code = code; this.detail = detail; }
}

// ---------- Werte ----------
class Name { constructor(n) { this.n = n; } }
class Ref { constructor(num, gen) { this.num = num; this.gen = gen; } get key() { return `${this.num} ${this.gen}`; } }
class Str { constructor(bytes) { this.bytes = bytes; } }

const isWs = (c) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
const isDigit = (c) => c >= 48 && c <= 57;

/** Kleiner Lexer/Parser für PDF-Objekte auf einem Byte-Array. */
class Parser {
  constructor(bytes, pos = 0) { this.b = bytes; this.p = pos; }

  skip() {
    const b = this.b;
    for (;;) {
      while (this.p < b.length && isWs(b[this.p])) this.p += 1;
      if (b[this.p] === 37) { // Kommentar
        while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p += 1;
      } else return;
    }
  }

  word() {
    const s = this.p;
    while (this.p < this.b.length && !isWs(this.b[this.p]) && !isDelim(this.b[this.p])) this.p += 1;
    let out = '';
    for (let i = s; i < this.p; i += 1) out += String.fromCharCode(this.b[i]);
    return out;
  }

  peekWord() {
    const save = this.p; this.skip(); const w = this.word(); this.p = save; return w;
  }

  value(depth = 0) {
    if (depth > 64) throw new PdfError('pdf-broken', 'nesting');
    this.skip();
    const b = this.b;
    const c = b[this.p];
    if (c === undefined) throw new PdfError('pdf-broken', 'eof');
    if (c === 60 && b[this.p + 1] === 60) { // << Dict >>
      this.p += 2;
      const d = Object.create(null);
      for (;;) {
        this.skip();
        if (b[this.p] === 62 && b[this.p + 1] === 62) { this.p += 2; return d; }
        if (this.p >= b.length) throw new PdfError('pdf-broken', 'dict');
        const k = this.value(depth + 1);
        if (!(k instanceof Name)) { continue; }
        d[k.n] = this.value(depth + 1);
      }
    }
    if (c === 91) { // [ Array ]
      this.p += 1;
      const a = [];
      for (;;) {
        this.skip();
        if (b[this.p] === 93) { this.p += 1; return a; }
        if (this.p >= b.length) throw new PdfError('pdf-broken', 'array');
        a.push(this.value(depth + 1));
      }
    }
    if (c === 47) { // /Name mit #xx-Maskierung
      this.p += 1;
      const raw = this.word();
      return new Name(raw.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
    }
    if (c === 40) return this.literal();
    if (c === 60) return this.hex();
    if (isDigit(c) || c === 43 || c === 45 || c === 46) {
      const w = this.word();
      const n = Number(w);
      // Referenz „n g R“?
      if (/^\d+$/.test(w)) {
        const save = this.p;
        this.skip();
        const g = this.word();
        if (/^\d+$/.test(g)) {
          this.skip();
          if (this.b[this.p] === 82 && (this.p + 1 >= this.b.length || isWs(this.b[this.p + 1]) || isDelim(this.b[this.p + 1]))) {
            this.p += 1;
            return new Ref(n, Number(g));
          }
        }
        this.p = save;
      }
      return Number.isFinite(n) ? n : 0;
    }
    const w = this.word();
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    if (!w) { this.p += 1; return null; } // unbekanntes Zeichen überspringen
    return { keyword: w };
  }

  literal() {
    const b = this.b;
    this.p += 1;
    const out = [];
    let depth = 1;
    while (this.p < b.length) {
      const c = b[this.p++];
      if (c === 92) { // Backslash
        const e = b[this.p++];
        const map = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12, 40: 40, 41: 41, 92: 92 };
        if (e in map) out.push(map[e]);
        else if (e >= 48 && e <= 55) {
          let v = e - 48;
          for (let k = 0; k < 2 && b[this.p] >= 48 && b[this.p] <= 55; k += 1) v = v * 8 + (b[this.p++] - 48);
          out.push(v & 255);
        } else if (e === 13) { if (b[this.p] === 10) this.p += 1; } else if (e !== 10) out.push(e);
      } else if (c === 40) { depth += 1; out.push(c); } else if (c === 41) {
        depth -= 1;
        if (depth === 0) break;
        out.push(c);
      } else out.push(c);
    }
    return new Str(Uint8Array.from(out));
  }

  hex() {
    const b = this.b;
    this.p += 1;
    let h = '';
    while (this.p < b.length && b[this.p] !== 62) {
      const ch = String.fromCharCode(b[this.p++]);
      if (/[0-9A-Fa-f]/.test(ch)) h += ch;
    }
    this.p += 1;
    if (h.length % 2) h += '0';
    const out = new Uint8Array(h.length / 2);
    for (let i = 0; i < out.length; i += 1) out[i] = parseInt(h.substr(i * 2, 2), 16);
    return new Str(out);
  }
}

// ---------- Text aus PDF-Strings ----------
const PDFDOC_HIGH = { 0x80: 0x2022, 0x81: 0x2020, 0x82: 0x2021, 0x83: 0x2026, 0x84: 0x2014, 0x85: 0x2013, 0x86: 0x192, 0x87: 0x2044, 0x88: 0x2039, 0x89: 0x203A, 0x8A: 0x2212, 0x8B: 0x2030, 0x8C: 0x201E, 0x8D: 0x201C, 0x8E: 0x201D, 0x8F: 0x2018, 0x90: 0x2019, 0x91: 0x201A, 0x92: 0x2122, 0x93: 0xFB01, 0x94: 0xFB02, 0xA0: 0x20AC };

export function pdfText(v) {
  if (v instanceof Name) return v.n;
  if (!(v instanceof Str)) return typeof v === 'string' ? v : '';
  const b = v.bytes;
  if (b[0] === 0xFE && b[1] === 0xFF) {
    let s = '';
    for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]);
    return s;
  }
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder('utf-8').decode(b.subarray(3));
  let s = '';
  for (const c of b) s += String.fromCharCode(PDFDOC_HIGH[c] ?? c);
  return s;
}

// ---------- Ströme entpacken ----------
async function inflate(data) {
  const run = async (format, input) => {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    writer.write(input).catch(() => {});
    writer.close().catch(() => {});
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.length;
        if (total > MAX_STREAM) throw new PdfError('pdf-too-big');
      }
    } catch (e) {
      if (e instanceof PdfError) throw e;
      if (!total) throw e; // Rest nach dem Ende des Datenstroms ist häufig und harmlos
    }
    const out = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  };
  try {
    return await run('deflate', data);
  } catch (e) {
    if (e instanceof PdfError) throw e;
    // Manche Erzeuger schreiben rohes Deflate ohne zlib-Kopf
    return run('deflate-raw', data.length > 2 && (data[0] & 0x0F) === 8 ? data.subarray(2) : data);
  }
}

function unpredict(data, parms) {
  const pred = Number(parms?.Predictor || 1);
  if (pred < 10) return data; // TIFF-Prädiktor 2 kommt bei Anhängen praktisch nicht vor
  const colors = Number(parms?.Colors || 1);
  const bpc = Number(parms?.BitsPerComponent || 8);
  const cols = Number(parms?.Columns || 1);
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowLen = Math.ceil((colors * bpc * cols) / 8);
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  let prev = new Uint8Array(rowLen);
  for (let r = 0; r < rows; r += 1) {
    const type = data[r * (rowLen + 1)];
    const row = data.subarray(r * (rowLen + 1) + 1, (r + 1) * (rowLen + 1));
    const cur = new Uint8Array(rowLen);
    for (let i = 0; i < rowLen; i += 1) {
      const left = i >= bpp ? cur[i - bpp] : 0;
      const up = prev[i];
      const ul = i >= bpp ? prev[i - bpp] : 0;
      let v = row[i];
      if (type === 1) v += left;
      else if (type === 2) v += up;
      else if (type === 3) v += (left + up) >> 1;
      else if (type === 4) {
        const p = left + up - ul;
        const pa = Math.abs(p - left); const pb = Math.abs(p - up); const pc = Math.abs(p - ul);
        v += pa <= pb && pa <= pc ? left : pb <= pc ? up : ul;
      }
      cur[i] = v & 255;
    }
    out.set(cur, r * rowLen);
    prev = cur;
  }
  return out;
}

function asciiHex(data) {
  let h = '';
  for (const c of data) {
    if (c === 62) break;
    const ch = String.fromCharCode(c);
    if (/[0-9A-Fa-f]/.test(ch)) h += ch;
  }
  if (h.length % 2) h += '0';
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

function ascii85(data) {
  const out = [];
  let group = [];
  let i = 0;
  if (data[0] === 60 && data[1] === 126) i = 2; // <~
  for (; i < data.length; i += 1) {
    const c = data[i];
    if (c === 126) break; // ~>
    if (isWs(c)) continue;
    if (c === 122 && group.length === 0) { out.push(0, 0, 0, 0); continue; }
    group.push(c - 33);
    if (group.length === 5) {
      let v = 0;
      for (const g of group) v = v * 85 + g;
      out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
      group = [];
    }
  }
  if (group.length) {
    const n = group.length;
    while (group.length < 5) group.push(84);
    let v = 0;
    for (const g of group) v = v * 85 + g;
    const bytes = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...bytes.slice(0, n - 1));
  }
  return Uint8Array.from(out);
}

// ---------- Dokument ----------
export class PdfFile {
  constructor(bytes) {
    this.b = bytes;
    this.objects = new Map(); // "num gen" → { value, start, end, pos }
    this.trailers = [];
    this.warnings = [];
  }

  latin() {
    if (this._s) return this._s;
    // Byte-genau: Index im Text = Index im Byte-Array
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < this.b.length; i += CH) s += String.fromCharCode.apply(null, this.b.subarray(i, i + CH));
    this._s = s;
    return s;
  }

  /** Alle „n g obj“ der Reihe nach lesen. Spätere Fassungen (inkrementelle Updates) überschreiben frühere. */
  scan() {
    const s = this.latin();
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    let cursor = 0;
    while ((m = re.exec(s))) {
      if (m.index < cursor) continue;
      if (m.index > 0 && !isWs(s.charCodeAt(m.index - 1)) && !isDelim(s.charCodeAt(m.index - 1))) continue;
      const num = Number(m[1]);
      const gen = Number(m[2]);
      const p = new Parser(this.b, re.lastIndex);
      let value;
      try { value = p.value(); } catch { continue; }
      const entry = { value, pos: m.index, stream: null };
      // Strom?
      const save = p.p;
      p.skip();
      if (p.word() === 'stream') {
        let start = p.p;
        if (this.b[start] === 13 && this.b[start + 1] === 10) start += 2;
        else if (this.b[start] === 10 || this.b[start] === 13) start += 1;
        let end = -1;
        const len = value && typeof value.Length === 'number' ? value.Length : -1;
        if (len >= 0 && start + len <= this.b.length) {
          const after = s.slice(start + len, start + len + 12);
          if (/^\s*endstream/.test(after)) end = start + len;
        }
        if (end < 0) {
          const e = s.indexOf('endstream', start);
          end = e < 0 ? this.b.length : e;
          while (end > start && (this.b[end - 1] === 10 || this.b[end - 1] === 13)) end -= 1;
          entry.lengthGuessed = true;
        }
        entry.stream = { start, end };
        cursor = end;
      } else {
        p.p = save;
        cursor = p.p;
      }
      this.objects.set(`${num} ${gen}`, entry);
      if (value && value.Type instanceof Name && value.Type.n === 'XRef') this.trailers.push(value);
    }
    // Klassische Trailer
    const tr = /trailer\s*<</g;
    while ((m = tr.exec(s))) {
      try { this.trailers.push(new Parser(this.b, m.index + 7).value()); } catch { /* ignorieren */ }
    }
    if (!this.objects.size) throw new PdfError('pdf-broken', 'no objects');
  }

  /** Strom-Länge per indirekter Referenz korrigieren, wenn sie geraten wurde. */
  fixLength(entry) {
    if (!entry.lengthGuessed || !(entry.value?.Length instanceof Ref)) return;
    const len = this.resolve(entry.value.Length);
    if (typeof len === 'number' && entry.stream.start + len <= this.b.length) entry.stream.end = entry.stream.start + len;
    entry.lengthGuessed = false;
  }

  resolve(v, depth = 0) {
    let cur = v;
    while (cur instanceof Ref && depth < 32) {
      const e = this.objects.get(cur.key) || this.objects.get(`${cur.num} 0`);
      cur = e ? e.value : null;
      depth += 1;
    }
    return cur;
  }

  entryOf(ref) {
    if (!(ref instanceof Ref)) return null;
    return this.objects.get(ref.key) || this.objects.get(`${ref.num} 0`) || null;
  }

  async decode(entry) {
    this.fixLength(entry);
    const dict = entry.value || {};
    let data = this.b.subarray(entry.stream.start, entry.stream.end);
    let filters = this.resolve(dict.Filter);
    let parms = this.resolve(dict.DecodeParms);
    if (!filters) return data;
    if (!Array.isArray(filters)) { filters = [filters]; parms = [parms]; }
    if (!Array.isArray(parms)) parms = [parms];
    for (let i = 0; i < filters.length; i += 1) {
      const f = this.resolve(filters[i]);
      const name = f instanceof Name ? f.n : '';
      const prm = this.resolve(parms[i]);
      if (name === 'FlateDecode' || name === 'Fl') data = unpredict(await inflate(data), prm);
      else if (name === 'ASCIIHexDecode' || name === 'AHx') data = asciiHex(data);
      else if (name === 'ASCII85Decode' || name === 'A85') data = ascii85(data);
      else throw new PdfError('pdf-filter', name);
    }
    return data;
  }

  /** Objekte aus Objektströmen (/Type /ObjStm) ergänzen. */
  async expandObjectStreams() {
    for (const [key, entry] of [...this.objects]) {
      const v = entry.value;
      if (!entry.stream || !v || !(v.Type instanceof Name) || v.Type.n !== 'ObjStm') continue;
      let data;
      try { data = await this.decode(entry); } catch { this.warnings.push(`objstm ${key}`); continue; }
      const n = Number(v.N) || 0;
      const first = Number(v.First) || 0;
      const head = new Parser(data, 0);
      const pairs = [];
      for (let i = 0; i < n; i += 1) {
        const objNum = head.value();
        const off = head.value();
        if (typeof objNum !== 'number' || typeof off !== 'number') break;
        pairs.push([objNum, off]);
      }
      for (const [objNum, off] of pairs) {
        const k = `${objNum} 0`;
        const existing = this.objects.get(k);
        if (existing && existing.pos > entry.pos) continue; // spätere direkte Fassung gewinnt
        try {
          const value = new Parser(data, first + off).value();
          this.objects.set(k, { value, pos: entry.pos, stream: null });
        } catch { /* kaputtes Objekt überspringen */ }
      }
    }
  }

  trailer() {
    // Letzter Trailer mit /Root gewinnt (inkrementelle Updates)
    for (let i = this.trailers.length - 1; i >= 0; i -= 1) if (this.trailers[i]?.Root) return this.trailers[i];
    return this.trailers[this.trailers.length - 1] || {};
  }
}

function nameTreeEntries(pdf, node, out, depth = 0) {
  const n = pdf.resolve(node);
  if (!n || depth > 16) return;
  const names = pdf.resolve(n.Names);
  if (Array.isArray(names)) {
    for (let i = 0; i + 1 < names.length; i += 2) out.push({ key: pdfText(pdf.resolve(names[i])), spec: names[i + 1] });
  }
  const kidsArr = pdf.resolve(n.Kids);
  if (Array.isArray(kidsArr)) for (const k of kidsArr) nameTreeEntries(pdf, k, out, depth + 1);
}

const MIME_BY_EXT = { xml: 'text/xml', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', csv: 'text/csv', txt: 'text/plain' };

/**
 * Liest alle eingebetteten Dateien einer PDF.
 * @returns {Promise<{ version: string, encrypted: boolean, files: Array<{ name, data, mime, relationship, description }> }>}
 */
export async function extractEmbeddedFiles(bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, Math.min(1024, bytes.length)));
  const vi = head.indexOf('%PDF-');
  if (vi < 0) throw new PdfError('pdf-broken', 'no header');
  const version = /^%PDF-(\d\.\d)/.exec(head.slice(vi))?.[1] || '';
  const pdf = new PdfFile(bytes);
  pdf.scan();
  await pdf.expandObjectStreams();
  const trailer = pdf.trailer();
  const encrypted = Boolean(trailer.Encrypt);

  // Dateibeschreibungen sammeln: Namensbaum, /AF, dann alle /Filespec als Rückfallebene
  const specs = [];
  const seen = new Set();
  const addSpec = (ref, fallbackName = '') => {
    const key = ref instanceof Ref ? ref.key : null;
    if (key && seen.has(key)) return;
    if (key) seen.add(key);
    const spec = pdf.resolve(ref);
    if (spec && typeof spec === 'object' && spec.EF) specs.push({ spec, fallbackName });
  };
  const root = pdf.resolve(trailer.Root);
  if (root) {
    const names = pdf.resolve(root.Names);
    if (names?.EmbeddedFiles) {
      const entries = [];
      nameTreeEntries(pdf, names.EmbeddedFiles, entries);
      entries.forEach((e) => addSpec(e.spec, e.key));
    }
    const af = pdf.resolve(root.AF);
    if (Array.isArray(af)) af.forEach((r) => addSpec(r));
  }
  for (const [key, entry] of pdf.objects) {
    const v = entry.value;
    if (v && typeof v === 'object' && !(v instanceof Name) && v.EF && !seen.has(key)) { seen.add(key); specs.push({ spec: v, fallbackName: '' }); }
  }

  const files = [];
  const usedStreams = new Set();
  for (const { spec, fallbackName } of specs) {
    const ef = pdf.resolve(spec.EF) || {};
    const sref = ef.UF || ef.F || Object.values(ef)[0];
    const entry = pdf.entryOf(sref);
    if (!entry?.stream || usedStreams.has(sref.key)) continue;
    usedStreams.add(sref.key);
    const name = pdfText(pdf.resolve(spec.UF)) || pdfText(pdf.resolve(spec.F)) || fallbackName || 'anhang';
    let data = null;
    let error = '';
    try { data = await pdf.decode(entry); } catch (e) { error = e?.code || 'pdf-decode'; }
    const sub = pdf.resolve(entry.value?.Subtype);
    const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
    files.push({
      name,
      data,
      error,
      mime: (sub instanceof Name ? sub.n : '') || MIME_BY_EXT[ext] || 'application/octet-stream',
      relationship: pdfText(pdf.resolve(spec.AFRelationship)),
      description: pdfText(pdf.resolve(spec.Desc)),
    });
  }
  // Letzte Rückfallebene: /Type /EmbeddedFile ohne Dateibeschreibung
  for (const [key, entry] of pdf.objects) {
    const v = entry.value;
    if (!entry.stream || usedStreams.has(key) || !(v?.Type instanceof Name) || v.Type.n !== 'EmbeddedFile') continue;
    usedStreams.add(key);
    let data = null;
    let error = '';
    try { data = await pdf.decode(entry); } catch (e) { error = e?.code || 'pdf-decode'; }
    files.push({ name: '', data, error, mime: v.Subtype instanceof Name ? v.Subtype.n : 'application/octet-stream', relationship: '', description: '' });
  }
  // Abgeschnittene oder kaputte Datei: kein Katalog oder kein Dateiende (%%EOF) in den letzten 2 KB
  const tail = String.fromCharCode(...bytes.subarray(Math.max(0, bytes.length - 2048)));
  const intact = Boolean(root && typeof root === 'object') && tail.includes('%%EOF');
  return { version, encrypted, files, intact };
}

const INVOICE_NAMES = ['factur-x.xml', 'zugferd-invoice.xml', 'xrechnung.xml', 'zugferd_invoice.xml', 'order-x.xml'];

/** Wählt unter den eingebetteten Dateien die Rechnungs-XML (Name, sonst Inhalt). */
export function pickInvoiceXml(files) {
  const xmlish = files.filter((f) => f.data && f.data.length);
  const byName = (f) => INVOICE_NAMES.indexOf(String(f.name).toLowerCase());
  const named = xmlish.filter((f) => byName(f) >= 0).sort((a, b) => byName(a) - byName(b));
  if (named.length) return named[0];
  const sniff = (f) => {
    const head = new TextDecoder('utf-8').decode(f.data.subarray(0, 2000));
    return /<([\w-]+:)?(CrossIndustryInvoice|CrossIndustryDocument|Invoice|CreditNote)[\s>]/.test(head);
  };
  return xmlish.find((f) => /\.xml$/i.test(f.name) && sniff(f)) || xmlish.find(sniff) || null;
}
