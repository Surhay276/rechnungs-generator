// Kleiner, namensraumfähiger XML-Parser nur für Node-Tests (Node hat keinen DOMParser).
// Liefert Elemente mit localName, namespaceURI, children, textContent und getAttribute,
// also genau die Schnittstelle, die js/reader/xml.js nutzt. Wirft XmlError wie der Browser-Weg.
import { XmlError } from '../../../js/reader/xml.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  if (e in ENT) return ENT[e];
  throw new XmlError('xml-broken', `unknown entity ${m}`);
});

class El {
  constructor(qname, attrs, parent) {
    this.qname = qname;
    this.attrs = attrs;
    this.parentElement = parent;
    this.children = [];
    this.nodes = [];
    const i = qname.indexOf(':');
    this.prefix = i < 0 ? '' : qname.slice(0, i);
    this.localName = i < 0 ? qname : qname.slice(i + 1);
    this.ns = Object.assign(Object.create(null), parent?.ns);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'xmlns') this.ns[''] = v;
      else if (k.startsWith('xmlns:')) this.ns[k.slice(6)] = v;
    }
    this.namespaceURI = this.ns[this.prefix] ?? null;
    if (this.prefix && this.namespaceURI === null) throw new XmlError('xml-broken', `unbound prefix ${this.prefix}`);
  }
  getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; }
  get textContent() { return this.nodes.map((n) => (typeof n === 'string' ? n : n.textContent)).join(''); }
}

export function parseXmlMini(src) {
  if (/<!DOCTYPE/i.test(src.slice(0, 4096))) throw new XmlError('xml-doctype');
  let i = 0;
  let root = null;
  let cur = null;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    const textEnd = lt < 0 ? n : lt;
    if (textEnd > i) {
      const raw = src.slice(i, textEnd);
      if (cur) cur.nodes.push(decode(raw));
      else if (raw.trim()) throw new XmlError('xml-broken', 'text outside root');
    }
    if (lt < 0) break;
    if (src.startsWith('<?', lt)) { const e = src.indexOf('?>', lt); if (e < 0) throw new XmlError('xml-broken', 'pi'); i = e + 2; continue; }
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt); if (e < 0) throw new XmlError('xml-broken', 'comment'); i = e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt);
      if (e < 0 || !cur) throw new XmlError('xml-broken', 'cdata');
      cur.nodes.push(src.slice(lt + 9, e));
      i = e + 3;
      continue;
    }
    if (src[lt + 1] === '/') {
      const e = src.indexOf('>', lt);
      const name = src.slice(lt + 2, e).trim();
      if (!cur || cur.qname !== name) throw new XmlError('xml-broken', `mismatched </${name}>`);
      cur = cur.parentElement;
      i = e + 1;
      continue;
    }
    // Start-Tag
    const re = /<([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;
    re.lastIndex = lt;
    const m = re.exec(src);
    if (!m) throw new XmlError('xml-broken', `bad tag at ${lt}`);
    const attrs = {};
    for (const a of m[2].matchAll(/([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      if (a[1] in attrs) throw new XmlError('xml-broken', 'duplicate attribute');
      attrs[a[1]] = decode(a[2] ?? a[3]);
    }
    if (!cur && root) throw new XmlError('xml-broken', 'second root');
    const el = new El(m[1], attrs, cur);
    if (cur) { cur.children.push(el); cur.nodes.push(el); } else root = el;
    if (!m[3]) cur = el;
    i = re.lastIndex;
  }
  if (!root || cur) throw new XmlError('xml-broken', 'unclosed');
  return root;
}
