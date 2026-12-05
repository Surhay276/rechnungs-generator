// E-Rechnungs-Leser: Darstellung. Nutzerdaten kommen nur über textContent und createElement ins DOM,
// nie über innerHTML. Downloads laufen über Blob-URLs mit neutralem Typ (application/octet-stream).
import { ui, fill, ruleMessage, fieldName, formatter, RULE_TEXT, SIMPLE } from './i18n.js?v=3';
import {
  unitName, vatCategoryName, paymentMeansName, typeCodeName, countryName, currencyName,
  allowanceReasonName, chargeReasonName, noteSubjectName,
} from './codes.js?v=1';
import { checkLeitwegId, num } from './model.js?v=1';

const RAW_LIMIT = 500000;
const GROUP_ORDER = ['profile', 'en', 'vat', 'calc', 'dec', 'xr'];
// Wege weiter: Registrierung in der Konto-App (mit Sprache), Ratgeber XRechnung/ZUGFeRD, Kontakt
const NEXT = {
  de: { app: 'https://app.saldwell.com/konto/registrieren.html?lang=de', guide: '/de/ratgeber/xrechnung-zugferd/', contact: '/kontakt.html' },
  en: { app: 'https://app.saldwell.com/konto/registrieren.html?lang=en', guide: '/guide/xrechnung-vs-zugferd/', contact: '/contact/' },
  tr: { app: 'https://app.saldwell.com/konto/registrieren.html?lang=tr', guide: '/tr/rehber/xrechnung-zugferd-farki/', contact: '/tr/iletisim/' },
};

/** Element bauen. Kinder: Strings werden Text-Knoten, null/false werden ausgelassen. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === '') continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const svgNS = 'http://www.w3.org/2000/svg';
// Lucide (lucide-static 1.88, ISC, siehe tools/icons.py): circle-check, triangle-alert, circle-alert, info, circle-dashed
const ICONS = {
  ok: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'm16 9-5.5 5.5L8 12' }]],
  warning: [['path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' }], ['path', { d: 'M12 9v4' }], ['path', { d: 'M12 17h.01' }]],
  error: [['circle', { cx: 12, cy: 12, r: 10 }], ['line', { x1: 12, x2: 12, y1: 8, y2: 12 }], ['line', { x1: 12, x2: 12.01, y1: 16, y2: 16 }]],
  info: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'M12 16v-4' }], ['path', { d: 'M12 8h.01' }]],
  missing: [['path', { d: 'M10.1 2.182a10 10 0 0 1 3.8 0' }], ['path', { d: 'M13.9 21.818a10 10 0 0 1-3.8 0' }], ['path', { d: 'M17.609 3.721a10 10 0 0 1 2.69 2.7' }], ['path', { d: 'M2.182 13.9a10 10 0 0 1 0-3.8' }], ['path', { d: 'M20.279 17.609a10 10 0 0 1-2.7 2.69' }], ['path', { d: 'M21.818 10.1a10 10 0 0 1 0 3.8' }], ['path', { d: 'M3.721 6.391a10 10 0 0 1 2.7-2.69' }], ['path', { d: 'M6.391 20.279a10 10 0 0 1-2.69-2.7' }]],
};
// Strich nach Anzeigegröße: 20 px 1.75, im Ergebnis-Kreis (30 px) 1.5
function icon(kind, stroke = '1.75') {
  const s = document.createElementNS(svgNS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', '20');
  s.setAttribute('height', '20');
  s.setAttribute('stroke-width', stroke);
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', `rd-ico rd-ico-${kind}`);
  for (const [tag, attrs] of ICONS[kind] || []) {
    const el = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    s.append(el);
  }
  return s;
}

/** Dateiname für Downloads: keine Pfade, keine Steuerzeichen. */
export function safeFileName(name, fallback) {
  const n = String(name || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim().slice(0, 120);
  return n && !/^\.+$/.test(n) ? n : fallback;
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || '').replace(/[^A-Za-z0-9+/=]/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** Einfaches Einrücken, wenn die XML in wenigen langen Zeilen steht. */
export function prettyXml(xml) {
  const lines = xml.split('\n').length;
  if (lines > 30 || xml.length < 1500) return xml;
  const tokens = xml.replace(/>\s*</g, '>\n<').split('\n');
  let depth = 0;
  const out = [];
  for (const tk of tokens) {
    const t = tk.trim();
    if (!t) continue;
    if (/^<\//.test(t)) depth = Math.max(0, depth - 1);
    out.push('  '.repeat(depth) + t);
    if (/^<[^!?/][^>]*[^/]>$/.test(t) && !/^<[^>]+>.*<\/[^>]+>$/.test(t)) depth += 1;
    else if (/^<[^!?/][^>]*>$/.test(t) && !t.endsWith('/>') && !/<\/[^>]+>$/.test(t)) depth += 1;
  }
  return out.join('\n');
}

export class Renderer {
  constructor(lang) {
    this.lang = lang;
    this.t = ui(lang);
    this.s = SIMPLE[lang] || SIMPLE.de;
    this.fmt = formatter(lang);
    this.urls = [];
  }

  /** Blob-URLs der vorigen Ansicht freigeben. */
  release() {
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
  }

  downloadLink(bytes, name, label) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    this.urls.push(url);
    return h('a', { class: 'rd-dl', href: url, download: name }, label || name);
  }

  // ---------- Fehleransicht ----------
  error(r) {
    const t = this.t;
    const msg = fill(t.errors[r.error.code] || t.errors['read-failed'], { detail: r.error.detail || '' });
    const box = h('div', { class: 'rd-fail', role: 'alert' },
      h('div', { class: 'rd-error-head' }, icon('error'), h('p', { class: 'rd-error-title' }, msg)),
      h('p', { class: 'rd-error-file' }, r.fileName));
    if (r.error.detail && ['xml-broken', 'xml-read'].includes(r.error.code)) {
      box.append(h('details', { class: 'rd-error-detail' }, h('summary', {}, t.errorDetail), h('pre', {}, r.error.detail)));
    }
    if (r.pdf?.files?.length) box.append(this.pdfFiles(r));
    const go = NEXT[this.lang] || NEXT.de;
    box.append(h('p', { class: 'rd-error-help' },
      h('a', { class: 'text-link', href: go.guide }, t.errorGuide),
      h('a', { class: 'text-link', href: go.contact }, t.errorContact)));
    return box;
  }

  // ---------- Ergebnis ----------
  result(r) {
    this.release();
    const s = this.s;
    const wrap = h('div', { class: 'rd-result rd-simple' });
    wrap.append(...[this.verdict(r), this.summary(r), this.problems(r), this.toolbar()].filter(Boolean));
    // Alles Technische nur eingeklappt
    const more = h('details', { class: 'rd-more' },
      h('summary', {}, h('span', { class: 'rd-more-title' }, s.more), h('span', { class: 'rd-more-hint' }, s.moreHint)),
      h('div', { class: 'rd-result-grid' }, this.checks(r), this.document(r)));
    wrap.append(more);
    return wrap;
  }

  toolbar() {
    const s = this.s;
    return h('div', { class: 'rd-toolbar' },
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-action': 'report-txt' }, s.save),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-action': 'print' }, s.print),
      h('a', { class: 'btn btn-primary btn-sm rd-write', href: (NEXT[this.lang] || NEXT.de).app }, s.writeOwn));
  }

  /** Großes Ergebnis oben: Ampel, ein Satz, welche Art Datei. */
  verdict(r) {
    const s = this.s;
    const res = r.result;
    const st = res.summary.status;
    const title = { ok: s.okTitle, warning: s.warnTitle, error: s.errTitle }[st];
    const text = fill({ ok: s.okText, warning: s.warnText, error: s.errText }[st], { e: res.summary.errors, w: res.summary.warnings });
    const inv = r.invoice;
    const kind = r.source === 'pdf' ? s.kindPdf : (/xrechnung/i.test(inv.profile?.label || '') ? s.kindXr : s.kindXml);
    const box = h('section', { class: `rd-status rd-verdict rd-status-${st}`, 'data-status': st, 'aria-live': 'polite' },
      h('span', { class: 'rd-verdict-ico', 'aria-hidden': 'true' }, icon(st === 'warning' ? 'warning' : st === 'error' ? 'error' : 'ok', '1.5')),
      h('div', { class: 'rd-status-body' },
        h('h2', { class: 'rd-status-title' }, title),
        h('p', { class: 'rd-status-text' }, text),
        h('p', { class: 'rd-verdict-kind' }, kind)));
    if (inv.profile && inv.profile.isEInvoice === false) box.querySelector('.rd-status-body').append(h('p', { class: 'rd-verdict-kind' }, fill(this.t.notEInvoice, { profile: inv.profile.label })));
    return box;
  }

  /** Das Wichtigste wie auf einer Papierrechnung. */
  summary(r) {
    const s = this.s;
    const inv = r.invoice;
    const fmt = this.fmt;
    const iban = inv.payment.means.map((m) => m.account?.iban).find(Boolean);
    const rows = [
      [s.from, inv.seller?.name],
      [s.to, inv.buyer?.name],
      [s.number, inv.number],
      [s.date, fmt.date(inv.issueDate)],
      [s.due, fmt.date(inv.dueDate)],
      [s.iban, iban ? iban.replace(/(.{4})/g, '$1 ').trim() : ''],
    ];
    const card = h('section', { class: 'rd-summary', 'aria-labelledby': 'rd-sum-h' }, h('h2', { id: 'rd-sum-h', class: 'rd-summary-h' }, s.summary));
    card.append(h('p', { class: 'rd-summary-amount' }, h('span', { class: 'rd-summary-amount-label' }, s.amount), h('span', { class: 'rd-summary-amount-value' }, fmt.money(inv.totals.payable, inv.currency))));
    const list = h('dl', { class: 'rd-summary-list' });
    for (const [k, v] of rows) if (v) list.append(h('div', {}, h('dt', {}, k), h('dd', {}, v)));
    card.append(list);
    return card;
  }

  /** Fehler und Hinweise in einfachen Sätzen, ohne Regelnummern. */
  problems(r) {
    const s = this.s;
    const res = r.result;
    const out = h('div', { class: 'rd-problems' });
    for (const [sev, head, todo] of [['error', s.errors, s.todoError], ['warning', s.warnings, s.todoWarning]]) {
      const items = res.findings.filter((f) => f.severity === sev);
      if (!items.length) continue;
      const seen = new Set();
      const ul = h('ul', { class: 'rd-problem-list' });
      for (const f of items) {
        const msg = ruleMessage(f, this.lang, this.fmt);
        if (seen.has(msg)) continue;
        seen.add(msg);
        ul.append(h('li', { class: `rd-problem rd-${sev}` }, icon(sev), h('p', {}, msg)));
      }
      out.append(h('section', { class: `rd-problem-box rd-problem-${sev}` }, h('h2', { class: 'rd-problem-h' }, head), ul, h('p', { class: 'rd-todo' }, todo)));
    }
    return out.childNodes.length ? out : null;
  }

  formatLine(r) {
    const t = this.t;
    const inv = r.invoice;
    const parts = [inv.profile?.label, t.syntax[inv.syntax]].filter(Boolean);
    if (r.source === 'pdf') parts.push(fill(t.fromPdf, { name: r.pdf?.xmlName || '' }));
    return parts.join(' · ');
  }

  checks(r) {
    const t = this.t;
    const fmt = this.fmt;
    const res = r.result;
    const st = res.summary.status;
    const title = { ok: t.statusOk, warning: t.statusWarning, error: t.statusError }[st];
    const text = fill({ ok: t.statusOkText, warning: t.statusWarningText, error: t.statusErrorText }[st], { e: res.summary.errors, w: res.summary.warnings });
    const sec = h('section', { class: 'rd-check', 'aria-labelledby': 'rd-check-h' });
    sec.append(h('h2', { id: 'rd-check-h', class: 'rd-h2' }, t.findingsTitle));
    sec.append(h('p', { class: 'rd-status-meta', title: `${title}. ${text}` }, `${t.format}: ${this.formatLine(r)}`, h('br'), fill(t.rulesChecked, { n: res.checked })));
    sec.append(h('p', { class: 'rd-disclaimer' }, t.disclaimer));

    for (const g of GROUP_ORDER) {
      const items = res.findings.filter((f) => f.group === g);
      if (!items.length) continue;
      const ul = h('ul', { class: 'rd-findings' });
      for (const f of items) {
        const bt = f.bt ? `${f.bt}${fieldName(f.bt, this.lang) ? ` ${fieldName(f.bt, this.lang)}` : ''}` : '';
        ul.append(h('li', { class: `rd-finding rd-${f.severity}` },
          icon(f.severity),
          h('div', {},
            h('p', { class: 'rd-finding-head' }, h('span', { class: 'rd-sev' }, t.severity[f.severity]), h('code', { class: 'rd-id' }, f.id)),
            h('p', { class: 'rd-finding-msg' }, ruleMessage(f, this.lang, fmt)),
            bt && h('p', { class: 'rd-finding-field' }, `${t.field}: `, h('span', { class: 'mono' }, bt)))));
      }
      sec.append(h('h3', { class: 'rd-h3' }, t.groups[g]), ul);
    }
    if (!res.findings.length) sec.append(h('p', { class: 'rd-none' }, t.noFindings));
    if (!res.scope.en16931) sec.append(h('p', { class: 'rd-note' }, t.enLimited));
    if (!res.scope.xrechnung) sec.append(h('p', { class: 'rd-note' }, t.xrNotApplied));

    // § 14 UStG
    const ul = h('ul', { class: 'rd-ustg' });
    for (const u of res.ustg) {
      const tx = RULE_TEXT[u.id] || [u.id, u.id];
      const label = this.lang === 'de' ? tx[0] : tx[1];
      const kind = u.ok ? (u.severity === 'info' ? 'info' : 'ok') : u.severity;
      const li = h('li', { class: `rd-ustg-item rd-${kind}` }, icon(kind),
        h('div', {}, h('p', {}, label),
          !u.ok && h('p', { class: 'rd-ustg-state' }, u.id === 'UStG-14-7' ? (this.lang === 'de' ? RULE_TEXT['UStG-14-7-hint'][0] : RULE_TEXT['UStG-14-7-hint'][1]) : t.ustgMissing)));
      ul.append(li);
    }
    sec.append(h('h3', { class: 'rd-h3' }, t.ustgTitle), ul, h('p', { class: 'rd-source' }, t.ustgNote));
    return sec;
  }

  // ---------- Rechnung ----------
  addressLines(p, addr = p?.address) {
    if (!p && !addr) return [];
    const a = addr || {};
    const city = [a.zip, a.city].filter(Boolean).join(' ');
    return [a.line1, a.line2, a.line3, city, a.subdivision, a.country ? countryName(a.country, this.lang) : ''].filter(Boolean);
  }

  partyBlock(title, p, cls) {
    const t = this.t;
    if (!p) return null;
    const block = h('div', { class: `rd-party ${cls || ''}` }, h('p', { class: 'rd-label' }, title));
    block.append(h('p', { class: 'rd-party-name' }, p.name));
    if (p.tradingName) block.append(h('p', {}, p.tradingName));
    for (const l of this.addressLines(p)) block.append(h('p', {}, l));
    const facts = [];
    const c = p.contact || {};
    if (c.name) facts.push([t.contact, c.name]);
    if (c.phone) facts.push([t.phone, c.phone]);
    if (c.email) facts.push([t.email, c.email]);
    if (p.vatId) facts.push([t.vatId, p.vatId]);
    if (p.taxNumber) facts.push([t.taxNumber, p.taxNumber]);
    if (p.legalId) facts.push([t.legalId, p.legalId]);
    for (const id of p.ids || []) facts.push([t.sellerId, id.scheme ? `${id.id} (${id.scheme})` : id.id]);
    if (p.endpoint?.id) facts.push([t.endpoint, p.endpoint.scheme ? `${p.endpoint.id} (${p.endpoint.scheme})` : p.endpoint.id]);
    if (facts.length) block.append(this.dl(facts, 'rd-party-facts'));
    if (p.legalInfo) block.append(h('p', { class: 'rd-small' }, p.legalInfo));
    return block;
  }

  dl(pairs, cls = '') {
    const d = h('dl', { class: `rd-dl-list ${cls}` });
    for (const [k, v] of pairs) {
      if (v === '' || v === null || v === undefined) continue;
      d.append(h('div', {}, h('dt', {}, k), h('dd', {}, v)));
    }
    return d;
  }

  range(p) {
    if (!p.start && !p.end) return '';
    if (!p.end || p.end === p.start) return this.fmt.date(p.start || p.end);
    if (!p.start) return this.fmt.date(p.end);
    return fill(this.t.range, { a: this.fmt.date(p.start), b: this.fmt.date(p.end) });
  }

  reasonText(a, charge) {
    const code = a.reasonCode ? (charge ? chargeReasonName(a.reasonCode, this.lang) : allowanceReasonName(a.reasonCode, this.lang)) : '';
    return [a.reason, code && code !== a.reason ? code : '', a.reasonCode && !code ? a.reasonCode : ''].filter(Boolean).join(' · ');
  }

  vatLabel(cat, rate) {
    const r = num(rate);
    if (cat === 'S' || cat === 'L' || cat === 'M' || (r !== null && r !== 0)) return r !== null ? `${this.fmt.number(r)} %` : cat;
    return vatCategoryName(cat, this.lang) ? `${cat} · ${this.fmt.number(r ?? 0)} %` : cat;
  }

  document(r) {
    const t = this.t;
    const fmt = this.fmt;
    const inv = r.invoice;
    const cur = inv.currency;
    const money = (a) => fmt.money(a, cur);
    const doc = h('article', { class: 'rd-doc', 'aria-labelledby': 'rd-doc-h' });

    // Kopf
    const typeName = typeCodeName(inv.typeCode, this.lang);
    const title = inv.docKind === 'CreditNote' && !typeName ? t.docTitle.CreditNote : (typeName || t.docTitle[inv.docKind]);
    doc.append(h('div', { class: 'rd-doc-head' },
      h('div', { class: 'rd-doc-from' },
        h('p', { class: 'rd-doc-seller' }, inv.seller.name),
        h('p', { class: 'rd-doc-sender' }, [inv.seller.name, ...this.addressLines(inv.seller)].filter(Boolean).join(' · '))),
      h('div', { class: 'rd-doc-format' }, h('span', { class: 'tag' }, inv.profile?.label || t.syntax[inv.syntax]), h('span', { class: 'tag' }, t.syntax[inv.syntax]))));

    if (inv.profile && inv.profile.isEInvoice === false) {
      doc.append(h('p', { class: 'rd-doc-warn' }, fill(t.notEInvoice, { profile: inv.profile.label })));
    }

    // Empfänger und Rechnungsdaten
    const meta = [
      [t.number, inv.number],
      [t.date, fmt.date(inv.issueDate)],
      [t.typeCode, inv.typeCode ? `${inv.typeCode}${typeName ? ` · ${typeName}` : ''}` : ''],
      [t.due, fmt.date(inv.dueDate)],
      [t.period, this.range(inv.period)],
      [t.deliveryDate, fmt.date(inv.delivery.date)],
      [t.taxPoint, fmt.date(inv.taxPointDate)],
      [checkLeitwegId(inv.buyerReference).looksLike ? t.leitweg : t.buyerRef, inv.buyerReference],
      [t.orderRef, inv.orderRef],
      [t.salesOrderRef, inv.salesOrderRef],
      [t.contractRef, inv.contractRef],
      [t.projectRef, inv.projectRef],
      [t.precedingInvoice, inv.precedingInvoices.map((p) => [p.id, fmt.date(p.date)].filter(Boolean).join(' · ')).join(', ')],
      [t.currency, cur ? `${cur}${currencyName(cur, this.lang) && currencyName(cur, this.lang) !== cur ? ` · ${currencyName(cur, this.lang)}` : ''}` : ''],
    ];
    doc.append(h('div', { class: 'rd-doc-parties' },
      this.partyBlock(t.buyer, inv.buyer, 'rd-buyer'),
      this.dl(meta, 'rd-doc-meta')));
    doc.append(h('h2', { id: 'rd-doc-h', class: 'rd-doc-title' }, `${title}${inv.number ? ` ${inv.number}` : ''}`));

    // Positionen
    const table = h('table', { class: 'rd-lines' });
    const allowOf = (l) => l.allowances.reduce((x, a) => x + (num(a.amount) ?? 0), 0);
    const showDisc = inv.lines.some((l) => allowOf(l) !== 0);
    const heads = [[t.pos, ''], [t.description, ''], [t.qty, 'num'], [t.price, 'num'], showDisc && [t.discount, 'num'], [t.vat, 'num'], [t.net, 'num']].filter(Boolean);
    table.append(h('thead', {}, h('tr', {}, heads.map(([x, c]) => h('th', { scope: 'col', class: c }, x)))));
    const tb = h('tbody');
    for (const l of inv.lines) {
      const unit = unitName(l.unit, this.lang);
      const desc = h('td', { 'data-label': t.description, class: 'rd-desc' }, h('span', { class: 'rd-item-name' }, l.item.name));
      if (l.item.description) desc.append(h('span', { class: 'rd-item-desc' }, l.item.description));
      const extra = [];
      if (l.item.sellerId) extra.push(`${t.itemNo} ${l.item.sellerId}`);
      if (l.item.standardId) extra.push(`GTIN ${l.item.standardId}`);
      if (l.period.start || l.period.end) extra.push(`${t.period}: ${this.range(l.period)}`);
      if (l.orderLineRef) extra.push(`${t.orderRef} ${t.pos} ${l.orderLineRef}`);
      for (const a of l.item.attributes) if (a.name || a.value) extra.push(`${a.name}: ${a.value}`);
      if (l.note) extra.push(l.note);
      if (l.price.discount && num(l.price.discount)) extra.push(`${t.price}: ${money(l.price.gross)} − ${money(l.price.discount)}`);
      for (const a of l.allowances) extra.push(`${t.lineAllowance} ${money(a.amount)}${this.reasonText(a) ? ` (${this.reasonText(a)})` : ''}`);
      for (const a of l.charges) extra.push(`${t.lineCharge} ${money(a.amount)}${this.reasonText(a, true) ? ` (${this.reasonText(a, true)})` : ''}`);
      for (const e of extra) desc.append(h('span', { class: 'rd-item-extra' }, e));
      const priceTxt = money(l.price.net) + (l.price.baseQty && num(l.price.baseQty) !== 1 ? ` ${fill(t.perUnit, { qty: fmt.qty(l.price.baseQty), unit: unitName(l.price.baseUnit || l.unit, this.lang) || l.price.baseUnit || '' }).trim()}` : '');
      const lineAllow = allowOf(l);
      tb.append(h('tr', {},
        h('td', { 'data-label': t.pos, class: 'rd-pos' }, l.id),
        desc,
        h('td', { 'data-label': t.qty, class: 'num rd-qty', title: l.unit }, `${fmt.qty(l.quantity)} ${unit || l.unit}`.trim()),
        h('td', { 'data-label': t.price, class: 'num' }, priceTxt),
        showDisc && h('td', { 'data-label': t.discount, class: 'num' }, lineAllow ? `−${fmt.money({ raw: lineAllow.toFixed(2), value: lineAllow }, cur)}` : ''),
        h('td', { 'data-label': t.vat, class: 'num', title: vatCategoryName(l.vat.category, this.lang) }, this.vatLabel(l.vat.category, l.vat.rate)),
        h('td', { 'data-label': t.net, class: 'num rd-strong' }, money(l.net))));
    }
    table.append(tb);
    doc.append(h('div', { class: 'rd-table-wrap' }, table));

    // Nachlässe und Zuschläge auf Belegebene
    if (inv.allowances.length || inv.charges.length) {
      const list = h('ul', { class: 'rd-ac' });
      for (const a of inv.allowances) list.append(h('li', {}, h('span', {}, `${t.allowance}: ${this.reasonText(a) || ''}${a.percent ? ` (${fmt.qty(a.percent)} %)` : ''} · ${this.vatLabel(a.category, a.rate)}`), h('span', { class: 'num' }, `−${money(a.amount)}`)));
      for (const a of inv.charges) list.append(h('li', {}, h('span', {}, `${t.charge}: ${this.reasonText(a, true) || ''}${a.percent ? ` (${fmt.qty(a.percent)} %)` : ''} · ${this.vatLabel(a.category, a.rate)}`), h('span', { class: 'num' }, `+${money(a.amount)}`)));
      doc.append(h('h3', { class: 'rd-doc-h3' }, t.docAllowances), list);
    }

    // USt-Aufschlüsselung und Summen
    const vt = h('table', { class: 'rd-vat' });
    vt.append(h('caption', {}, t.vatBreakdown));
    vt.append(h('thead', {}, h('tr', {}, [t.vatCategory, t.vatRate, t.vatBase, t.vatAmount].map((x, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, x)))));
    const vb = h('tbody');
    for (const v of inv.vat) {
      const catName = vatCategoryName(v.category, this.lang);
      const cell = h('td', { 'data-label': t.vatCategory }, h('span', { class: 'rd-cat' }, `${v.category}${catName ? ` · ${catName}` : ''}`));
      const why = [v.exemptionReason, v.exemptionCode].filter(Boolean).join(' · ');
      if (why) cell.append(h('span', { class: 'rd-item-extra' }, `${t.exemption}: ${why}`));
      vb.append(h('tr', {}, cell,
        h('td', { 'data-label': t.vatRate, class: 'num' }, v.rate ? `${fmt.number(num(v.rate))} %` : ''),
        h('td', { 'data-label': t.vatBase, class: 'num' }, money(v.base)),
        h('td', { 'data-label': t.vatAmount, class: 'num' }, money(v.amount))));
    }
    vt.append(vb);
    const tt = inv.totals;
    const totals = [
      [t.tLineNet, money(tt.lineNet)],
      [t.tAllowances, tt.allowances && num(tt.allowances) ? `−${money(tt.allowances)}` : ''],
      [t.tCharges, tt.charges && num(tt.charges) ? `+${money(tt.charges)}` : ''],
      [t.tNet, money(tt.net)],
      [t.tVat, money(tt.vat)],
      [fill(t.tVatTaxCurrency, { cur: inv.taxCurrency }), tt.vatTaxCurrency ? fmt.money(tt.vatTaxCurrency, inv.taxCurrency) : ''],
      [t.tGross, money(tt.gross)],
      [t.tPrepaid, tt.prepaid && num(tt.prepaid) ? `−${money(tt.prepaid)}` : ''],
      [t.tRounding, tt.rounding && num(tt.rounding) ? money(tt.rounding) : ''],
    ];
    const sums = this.dl(totals, 'rd-sums');
    sums.append(h('div', { class: 'rd-sum-total' }, h('dt', {}, t.tPayable), h('dd', {}, money(tt.payable))));
    doc.append(h('div', { class: 'rd-doc-bottom' }, h('div', { class: 'rd-table-wrap' }, vt), sums));

    // Zahlung
    const pay = h('div', { class: 'rd-pay' });
    const pm = inv.payment;
    for (const m of pm.means) {
      const name = paymentMeansName(m.code, this.lang);
      const rows = [[t.paymentMeans, [m.code, name, m.text && m.text !== name ? m.text : ''].filter(Boolean).join(' · ')]];
      if (m.account) rows.push([t.iban, m.account.iban.replace(/(.{4})/g, '$1 ').trim()], [t.bic, m.account.bic], [t.accountName, m.account.name]);
      if (m.card) rows.push([t.card, [m.card.pan, m.card.holder].filter(Boolean).join(' · ')]);
      if (m.debitAccount) rows.push([t.debitAccount, m.debitAccount]);
      pay.append(this.dl(rows, 'rd-pay-means'));
    }
    const payRows = [[t.remittance, pm.remittance], [t.mandate, pm.mandateId], [t.creditorId, pm.creditorId], [t.due, fmt.date(inv.dueDate)]];
    pay.append(this.dl(payRows));
    if (inv.paymentTerms) pay.append(h('div', { class: 'rd-terms' }, h('p', { class: 'rd-label' }, t.terms), h('p', { class: 'rd-pre' }, inv.paymentTerms)));
    if (inv.payee) pay.append(this.partyBlock(t.payee, inv.payee));
    doc.append(h('h3', { class: 'rd-doc-h3' }, t.payment), pay);

    // Lieferung, Steuervertreter
    if (inv.delivery.name || inv.delivery.locationId || inv.delivery.address) {
      const dlv = h('div', { class: 'rd-party' }, h('p', { class: 'rd-label' }, t.deliverTo));
      if (inv.delivery.name) dlv.append(h('p', { class: 'rd-party-name' }, inv.delivery.name));
      for (const l of this.addressLines(null, inv.delivery.address)) dlv.append(h('p', {}, l));
      if (inv.delivery.locationId) dlv.append(h('p', { class: 'rd-small' }, inv.delivery.locationId));
      doc.append(dlv);
    }
    if (inv.taxRep) doc.append(this.partyBlock(t.taxRep, inv.taxRep));

    // Hinweise
    if (inv.notes.length) {
      const ul = h('ul', { class: 'rd-notes' });
      for (const n of inv.notes) {
        const subj = n.subject ? (noteSubjectName(n.subject, this.lang) || n.subject) : '';
        ul.append(h('li', {}, subj && h('span', { class: 'rd-label' }, subj), h('span', { class: 'rd-pre' }, n.text)));
      }
      doc.append(h('h3', { class: 'rd-doc-h3' }, t.notes), ul);
    }

    // Anhänge
    if (inv.attachments.length) {
      const ul = h('ul', { class: 'rd-files' });
      inv.attachments.forEach((a, i) => {
        const li = h('li', {}, h('span', { class: 'rd-file-name' }, [a.id, a.description].filter(Boolean).join(' · ') || `#${i + 1}`));
        if (a.data?.base64) {
          try {
            const bytes = base64ToBytes(a.data.base64);
            const name = safeFileName(a.data.filename, `anhang-${i + 1}`);
            li.append(h('span', { class: 'rd-file-meta' }, [a.data.mime, fmt.size(bytes.length, t)].filter(Boolean).join(' · ')), this.downloadLink(bytes, name, `${t.download}: ${name}`));
          } catch { /* ungültiges Base64: nur Name zeigen */ }
        }
        if (a.uri) li.append(h('span', { class: 'rd-file-meta' }, `${t.link}: `, h('code', {}, a.uri)));
        ul.append(li);
      });
      doc.append(h('h3', { class: 'rd-doc-h3' }, t.attachments), ul);
    }
    if (r.pdf?.files?.length) doc.append(this.pdfFiles(r));

    // Fußzeile mit Verkäuferangaben
    doc.append(h('footer', { class: 'rd-doc-foot' }, this.partyBlock(t.seller, inv.seller, 'rd-seller')));

    // Rohdaten
    const raw = r.xmlText.length > RAW_LIMIT ? r.xmlText.slice(0, RAW_LIMIT) : r.xmlText;
    const det = h('details', { class: 'rd-raw' }, h('summary', {}, t.rawXml));
    if (r.xmlText.length > RAW_LIMIT) det.append(h('p', { class: 'rd-small' }, t.rawTruncated));
    det.append(h('pre', { class: 'rd-raw-pre', tabindex: '0' }, h('code', {}, prettyXml(raw))));
    const outer = h('div', { class: 'rd-doc-col' }, doc, det);
    return outer;
  }

  pdfFiles(r) {
    const t = this.t;
    const ul = h('ul', { class: 'rd-files' });
    r.pdf.files.forEach((f, i) => {
      const name = safeFileName(f.name, `anhang-${i + 1}`);
      const li = h('li', {}, h('span', { class: 'rd-file-name' }, f.name || name, f.isInvoice ? ` (${t.invoiceXml})` : ''),
        h('span', { class: 'rd-file-meta' }, [f.mime, f.relationship, this.fmt.size(f.size, t)].filter(Boolean).join(' · ')));
      if (f.data?.length) li.append(this.downloadLink(f.data, name, `${t.download}: ${name}`));
      ul.append(li);
    });
    return h('div', { class: 'rd-pdf-files' }, h('h3', { class: 'rd-doc-h3' }, t.pdfFiles), ul);
  }
}
