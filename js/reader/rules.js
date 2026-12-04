// E-Rechnungs-Prüfung: Auswahl der wichtigsten Regeln aus EN 16931, XRechnung (BR-DE) und § 14 Abs. 4 UStG.
// Ersetzt nicht die offizielle Validierung (KoSIT-Validator). Toleranz bei Rechenprüfungen: 0,01.
import { num, near, round2, decimals, isIsoDate, checkLeitwegId, checkIban } from './model.js?v=1';

export const RULESET_VERSION = '2026-12';

// Regel-Kürzel je USt-Kategorie (L = IGIC, M = IPSI)
const CAT_RULE = { S: 'S', Z: 'Z', E: 'E', AE: 'AE', K: 'K', G: 'G', O: 'O', L: 'IG', M: 'IP' };
const RATED = new Set(['S', 'L', 'M']); // Kategorien mit Steuersatz > 0 möglich
const NEED_EXEMPTION = new Set(['E', 'AE', 'K', 'G', 'O']);
const XR_TYPES = ['326', '380', '384', '389', '381', '875', '876', '877'];

const sum = (arr) => arr.reduce((s, x) => s + x, 0);
const rateOf = (r) => (num(r) ?? 0);
const sameRate = (a, b) => Math.abs(rateOf(a) - rateOf(b)) < 1e-9;
const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const hasAddress = (a) => Boolean(a && (a.line1 || a.line2 || a.line3 || a.city || a.zip || a.country));
const listIds = (arr) => arr.slice(0, 8).join(', ') + (arr.length > 8 ? ' …' : '');

/**
 * Prüft das Modell.
 * @returns {{ findings: Array, ustg: Array, checked: number, scope: object, summary: object }}
 */
export function validate(inv) {
  const findings = [];
  const ruleIds = new Set();
  const p = inv.profile || { key: 'unknown', en16931: true };
  const full = p.en16931 !== false; // MINIMUM, BASIC WL und ZUGFeRD 1.0: nur Rechen- und Steuerprüfungen
  const xr = p.key === 'xrechnung';

  /** Regel auswerten: ok=false erzeugt eine Meldung. */
  const rule = (id, ok, severity, group, bt, params = {}) => {
    ruleIds.add(id);
    if (!ok) findings.push({ id, severity, group, bt, params });
    return ok;
  };
  /** Regel über mehrere Positionen o. Ä.: eine Meldung mit Liste. */
  const ruleList = (id, bad, severity, group, bt, extra = {}) => rule(id, bad.length === 0, severity, group, bt, { list: listIds(bad), count: bad.length, ...extra });

  const t = inv.totals;
  const lines = inv.lines;
  const lid = (l, i) => l.id || String(i + 1);

  // ---------- Profil ----------
  if (p.key === 'minimum' || p.key === 'basicwl') {
    findings.push({ id: 'PROFILE-NO-EINVOICE', severity: 'error', group: 'profile', bt: 'BT-24', params: { profile: p.label } });
  }
  if (p.key === 'zf1') findings.push({ id: 'PROFILE-ZF1', severity: 'warning', group: 'profile', bt: 'BT-24', params: {} });

  // ---------- EN 16931: Pflichtangaben ----------
  if (full) {
    const g = 'en';
    rule('BR-01', filled(inv.customizationId), 'error', g, 'BT-24');
    rule('BR-02', filled(inv.number), 'error', g, 'BT-1');
    rule('BR-03', filled(inv.issueDate), 'error', g, 'BT-2');
    rule('BR-04', filled(inv.typeCode), 'error', g, 'BT-3');
    rule('BR-05', filled(inv.currency), 'error', g, 'BT-5');
    rule('BR-06', filled(inv.seller.name), 'error', g, 'BT-27');
    rule('BR-07', filled(inv.buyer.name), 'error', g, 'BT-44');
    rule('BR-08', hasAddress(inv.seller.address), 'error', g, 'BG-5');
    rule('BR-09', filled(inv.seller.address.country), 'error', g, 'BT-40');
    rule('BR-10', hasAddress(inv.buyer.address), 'error', g, 'BG-8');
    rule('BR-11', filled(inv.buyer.address.country), 'error', g, 'BT-55');
    rule('BR-12', t.lineNet !== null, 'error', g, 'BT-106');
    rule('BR-13', t.net !== null, 'error', g, 'BT-109');
    rule('BR-14', t.gross !== null, 'error', g, 'BT-112');
    rule('BR-15', t.payable !== null, 'error', g, 'BT-115');
    rule('BR-16', lines.length > 0, 'error', g, 'BG-25');

    ruleList('BR-21', lines.map((l, i) => (filled(l.id) ? null : String(i + 1))).filter(Boolean), 'error', g, 'BT-126');
    ruleList('BR-22', lines.filter((l) => l.quantity === null).map(lid), 'error', g, 'BT-129');
    ruleList('BR-23', lines.filter((l) => !filled(l.unit)).map(lid), 'error', g, 'BT-130');
    ruleList('BR-24', lines.filter((l) => l.net === null).map(lid), 'error', g, 'BT-131');
    ruleList('BR-25', lines.filter((l) => !filled(l.item.name)).map(lid), 'error', g, 'BT-153');
    ruleList('BR-26', lines.filter((l) => l.price.net === null).map(lid), 'error', g, 'BT-146');
    ruleList('BR-27', lines.filter((l) => (num(l.price.net) ?? 0) < 0).map(lid), 'error', g, 'BT-146');
    ruleList('BR-28', lines.filter((l) => (num(l.price.gross) ?? 0) < 0).map(lid), 'error', g, 'BT-148');
    ruleList('BR-CO-04', lines.filter((l) => !filled(l.vat.category)).map(lid), 'error', g, 'BT-151');
    ruleList('BR-30', lines.filter((l) => l.period.start && l.period.end && l.period.end < l.period.start).map(lid), 'error', g, 'BG-26');
    rule('BR-29', !(inv.period.start && inv.period.end && inv.period.end < inv.period.start), 'error', g, 'BG-14');

    const acBad = (arr, test) => arr.map((a, i) => (test(a) ? null : String(i + 1))).filter(Boolean);
    ruleList('BR-31', acBad(inv.allowances, (a) => a.amount !== null), 'error', g, 'BT-92');
    ruleList('BR-32', acBad(inv.allowances, (a) => filled(a.category)), 'error', g, 'BT-95');
    ruleList('BR-33', acBad(inv.allowances, (a) => filled(a.reason) || filled(a.reasonCode)), 'error', g, 'BT-97');
    ruleList('BR-36', acBad(inv.charges, (a) => a.amount !== null), 'error', g, 'BT-99');
    ruleList('BR-37', acBad(inv.charges, (a) => filled(a.category)), 'error', g, 'BT-102');
    ruleList('BR-38', acBad(inv.charges, (a) => filled(a.reason) || filled(a.reasonCode)), 'error', g, 'BT-104');
    ruleList('BR-41', lines.filter((l) => l.allowances.some((a) => a.amount === null)).map(lid), 'error', g, 'BT-136');
    ruleList('BR-42', lines.filter((l) => l.allowances.some((a) => !filled(a.reason) && !filled(a.reasonCode))).map(lid), 'error', g, 'BT-139');
    ruleList('BR-43', lines.filter((l) => l.charges.some((a) => a.amount === null)).map(lid), 'error', g, 'BT-141');
    ruleList('BR-44', lines.filter((l) => l.charges.some((a) => !filled(a.reason) && !filled(a.reasonCode))).map(lid), 'error', g, 'BT-144');

    rule('BR-CO-18', inv.vat.length > 0, 'error', g, 'BG-23');
    const vb = (test) => inv.vat.map((v, i) => (test(v) ? null : v.category || String(i + 1))).filter(Boolean);
    ruleList('BR-45', vb((v) => v.base !== null), 'error', g, 'BT-116');
    ruleList('BR-46', vb((v) => v.amount !== null), 'error', g, 'BT-117');
    ruleList('BR-47', vb((v) => filled(v.category)), 'error', g, 'BT-118');
    ruleList('BR-48', vb((v) => v.category === 'O' || v.rate !== null), 'error', g, 'BT-119');

    const means = inv.payment.means;
    ruleList('BR-49', means.map((m, i) => (filled(m.code) ? null : String(i + 1))).filter(Boolean), 'error', g, 'BT-81');
    ruleList('BR-61', means.filter((m) => ['30', '58'].includes(m.code) && !filled(m.account?.iban)).map((m) => m.code), 'error', g, 'BT-84');
    ruleList('BR-52', inv.attachments.map((a, i) => (filled(a.id) ? null : String(i + 1))).filter(Boolean), 'error', g, 'BT-122');
    rule('BR-53', !(filled(inv.taxCurrency) && inv.taxCurrency !== inv.currency) || t.vatTaxCurrency !== null, 'error', g, 'BT-111');

    const vatIds = [['BT-31', inv.seller.vatId], ['BT-48', inv.buyer.vatId], ['BT-63', inv.taxRep?.vatId]].filter(([, v]) => filled(v));
    ruleList('BR-CO-09', vatIds.filter(([, v]) => !/^[A-Z]{2}/.test(String(v).trim())).map(([bt]) => bt), 'error', g, 'BT-31');
    rule('BR-CO-25', !((num(t.payable) ?? 0) > 0) || filled(inv.dueDate) || filled(inv.paymentTerms), 'error', g, 'BT-9');
    rule('BR-CO-26', inv.seller.ids.length > 0 || filled(inv.seller.legalId) || filled(inv.seller.vatId), 'error', g, 'BT-29');

    // Datumsformat
    const dates = [['BT-2', inv.issueDate], ['BT-9', inv.dueDate], ['BT-7', inv.taxPointDate], ['BT-72', inv.delivery.date], ['BT-73', inv.period.start], ['BT-74', inv.period.end]];
    ruleList('DATE-FORMAT', dates.filter(([, d]) => d && !isIsoDate(d)).map(([bt]) => bt), 'error', 'en', 'BT-2');

    // Nachkommastellen (BR-DEC): Beträge höchstens 2 Stellen
    const decRules = [
      ['BR-DEC-09', 'BT-106', [t.lineNet]], ['BR-DEC-10', 'BT-107', [t.allowances]], ['BR-DEC-11', 'BT-108', [t.charges]],
      ['BR-DEC-12', 'BT-109', [t.net]], ['BR-DEC-13', 'BT-110', [t.vat]], ['BR-DEC-15', 'BT-111', [t.vatTaxCurrency]],
      ['BR-DEC-14', 'BT-112', [t.gross]], ['BR-DEC-16', 'BT-113', [t.prepaid]], ['BR-DEC-17', 'BT-114', [t.rounding]],
      ['BR-DEC-18', 'BT-115', [t.payable]], ['BR-DEC-19', 'BT-116', inv.vat.map((v) => v.base)], ['BR-DEC-20', 'BT-117', inv.vat.map((v) => v.amount)],
      ['BR-DEC-01', 'BT-92', inv.allowances.map((a) => a.amount)], ['BR-DEC-02', 'BT-93', inv.allowances.map((a) => a.base)],
      ['BR-DEC-05', 'BT-99', inv.charges.map((a) => a.amount)], ['BR-DEC-06', 'BT-100', inv.charges.map((a) => a.base)],
      ['BR-DEC-23', 'BT-131', lines.map((l) => l.net)], ['BR-DEC-24', 'BT-136', lines.flatMap((l) => l.allowances.map((a) => a.amount))],
      ['BR-DEC-27', 'BT-141', lines.flatMap((l) => l.charges.map((a) => a.amount))],
    ];
    for (const [id, bt, vals] of decRules) {
      const bad = vals.filter((a) => a && decimals(a) > 2).map((a) => a.raw);
      ruleList(id, bad, 'error', 'dec', bt);
    }
    // Zahlen, die sich nicht lesen lassen
    const allAmounts = [...Object.entries(t).map(([, a]) => a), ...inv.vat.flatMap((v) => [v.base, v.amount, v.rate]), ...lines.flatMap((l) => [l.net, l.quantity, l.price.net])];
    ruleList('NUM-FORMAT', allAmounts.filter((a) => a && !Number.isFinite(a.value)).map((a) => a.raw), 'error', 'dec', 'BT-106');
  }

  // ---------- Rechnen (alle Profile, soweit Daten da sind) ----------
  const c = 'calc';
  const lineNets = lines.map((l) => num(l.net));
  if (lines.length && t.lineNet !== null && lineNets.every((x) => x !== null)) {
    const expected = round2(sum(lineNets));
    rule('BR-CO-10', near(num(t.lineNet), expected), 'error', c, 'BT-106', { expected, actual: num(t.lineNet) });
  }
  const allowSum = round2(sum(inv.allowances.map((a) => num(a.amount) ?? 0)));
  const chargeSum = round2(sum(inv.charges.map((a) => num(a.amount) ?? 0)));
  if (inv.allowances.length || t.allowances !== null) {
    rule('BR-CO-11', near(num(t.allowances) ?? 0, allowSum), 'error', c, 'BT-107', { expected: allowSum, actual: num(t.allowances) ?? 0 });
  }
  if (inv.charges.length || t.charges !== null) {
    rule('BR-CO-12', near(num(t.charges) ?? 0, chargeSum), 'error', c, 'BT-108', { expected: chargeSum, actual: num(t.charges) ?? 0 });
  }
  if (t.net !== null && t.lineNet !== null) {
    const expected = round2((num(t.lineNet) ?? 0) - (num(t.allowances) ?? 0) + (num(t.charges) ?? 0));
    rule('BR-CO-13', near(num(t.net), expected), 'error', c, 'BT-109', { expected, actual: num(t.net) });
  }
  if (t.vat !== null && inv.vat.length) {
    const expected = round2(sum(inv.vat.map((v) => num(v.amount) ?? 0)));
    rule('BR-CO-14', near(num(t.vat), expected), 'error', c, 'BT-110', { expected, actual: num(t.vat) });
  }
  if (t.gross !== null && t.net !== null) {
    const expected = round2((num(t.net) ?? 0) + (num(t.vat) ?? 0));
    rule('BR-CO-15', near(num(t.gross), expected), 'error', c, 'BT-112', { expected, actual: num(t.gross) });
  }
  if (t.payable !== null && t.gross !== null) {
    const expected = round2((num(t.gross) ?? 0) - (num(t.prepaid) ?? 0) + (num(t.rounding) ?? 0));
    rule('BR-CO-16', near(num(t.payable), expected), 'error', c, 'BT-115', { expected, actual: num(t.payable) });
  }
  for (const v of inv.vat) {
    if (v.base === null || v.amount === null || v.rate === null) continue;
    const expected = round2((num(v.base) ?? 0) * (num(v.rate) ?? 0) / 100);
    rule('BR-CO-17', near(num(v.amount), expected), 'error', c, 'BT-117', { expected, actual: num(v.amount), cat: v.category, rate: num(v.rate) });
  }
  // Positionsbetrag = Menge × Preis / Basismenge − Nachlässe + Zuschläge
  const badLines = [];
  for (const [i, l] of lines.entries()) {
    const q = num(l.quantity); const pr = num(l.price.net); const n = num(l.net);
    if (q === null || pr === null || n === null) continue;
    const base = num(l.price.baseQty) || 1;
    const expected = round2((q * pr) / base - sum(l.allowances.map((a) => num(a.amount) ?? 0)) + sum(l.charges.map((a) => num(a.amount) ?? 0)));
    if (!near(n, expected)) badLines.push({ id: lid(l, i), expected, actual: n });
  }
  if (lines.length) {
    ruleIds.add('CALC-LINE');
    for (const b of badLines) findings.push({ id: 'CALC-LINE', severity: 'warning', group: c, bt: 'BT-131', params: { line: b.id, expected: b.expected, actual: b.actual } });
  }

  // ---------- USt-Kategorien (BR-S, BR-Z, BR-E, BR-AE, BR-K, BR-G, BR-O, BR-IG, BR-IP) ----------
  const used = new Set([...lines.map((l) => l.vat.category), ...inv.allowances.map((a) => a.category), ...inv.charges.map((a) => a.category)].filter(Boolean));
  const cats = new Set([...used, ...inv.vat.map((v) => v.category).filter(Boolean)]);
  const s = inv.seller; const b = inv.buyer; const rep = inv.taxRep;
  for (const cat of cats) {
    const k = CAT_RULE[cat];
    if (!k) { findings.push({ id: 'VAT-CAT-UNKNOWN', severity: 'error', group: 'vat', bt: 'BT-118', params: { code: cat } }); continue; }
    const id = (n) => `BR-${k}-${n}`;
    const pr = { cat };
    const groups = inv.vat.filter((v) => v.category === cat);
    if (used.has(cat)) {
      if (RATED.has(cat)) rule(id('01'), groups.length >= 1, 'error', 'vat', 'BG-23', pr);
      else rule(id('01'), groups.length === 1, 'error', 'vat', 'BG-23', pr);
    }
    if (full) {
      let ok;
      const sellerTax = filled(s.vatId) || filled(s.taxNumber) || filled(rep?.vatId);
      if (cat === 'AE') ok = sellerTax && (filled(b.vatId) || filled(b.legalId));
      else if (cat === 'K') ok = (filled(s.vatId) || filled(rep?.vatId)) && filled(b.vatId);
      else if (cat === 'G') ok = filled(s.vatId) || filled(rep?.vatId);
      else if (cat === 'O') ok = !filled(s.vatId) && !filled(rep?.vatId) && !filled(b.vatId);
      else ok = sellerTax;
      rule(id('02'), ok, 'error', 'vat', cat === 'O' ? 'BT-31' : (cat === 'AE' || cat === 'K' ? 'BT-48' : 'BT-31'), pr);
    }
    const catLines = lines.filter((l) => l.vat.category === cat);
    let badRate;
    if (cat === 'S') badRate = catLines.filter((l) => !((num(l.vat.rate) ?? 0) > 0));
    else if (cat === 'O') badRate = catLines.filter((l) => l.vat.rate !== null);
    else if (RATED.has(cat)) badRate = catLines.filter((l) => (num(l.vat.rate) ?? 0) < 0);
    else badRate = catLines.filter((l) => (num(l.vat.rate) ?? 0) !== 0);
    ruleList(id('05'), badRate.map((l) => l.id), 'error', 'vat', 'BT-152', pr);
    for (const v of groups) {
      if (v.base === null) continue;
      const match = (x) => x.category === cat && (!RATED.has(cat) || sameRate(x.rate, v.rate));
      const expected = round2(
        sum(lines.filter((l) => l.vat.category === cat && (!RATED.has(cat) || sameRate(l.vat.rate, v.rate))).map((l) => num(l.net) ?? 0))
        - sum(inv.allowances.filter(match).map((a) => num(a.amount) ?? 0))
        + sum(inv.charges.filter(match).map((a) => num(a.amount) ?? 0)),
      );
      rule(id('08'), near(num(v.base), expected), 'error', 'calc', 'BT-116', { ...pr, rate: num(v.rate), expected, actual: num(v.base) });
      if (!RATED.has(cat)) rule(id('09'), (num(v.amount) ?? 0) === 0, 'error', 'vat', 'BT-117', { ...pr, actual: num(v.amount) ?? 0 });
      const hasEx = filled(v.exemptionReason) || filled(v.exemptionCode);
      if (NEED_EXEMPTION.has(cat)) rule(id('10'), hasEx, 'error', 'vat', 'BT-120', pr);
      else rule(id('10'), !hasEx, 'error', 'vat', 'BT-120', pr);
    }
  }

  // ---------- XRechnung (BR-DE) ----------
  if (xr) {
    const g = 'xr';
    const means = inv.payment.means;
    rule('BR-DE-1', means.length > 0, 'error', g, 'BG-16');
    const con = s.contact;
    rule('BR-DE-2', filled(con.name) || filled(con.phone) || filled(con.email), 'error', g, 'BG-6');
    rule('BR-DE-3', filled(s.address.city), 'error', g, 'BT-37');
    rule('BR-DE-4', filled(s.address.zip), 'error', g, 'BT-38');
    rule('BR-DE-5', filled(con.name), 'error', g, 'BT-41');
    rule('BR-DE-6', filled(con.phone), 'error', g, 'BT-42');
    rule('BR-DE-7', filled(con.email), 'error', g, 'BT-43');
    rule('BR-DE-8', filled(b.address.city), 'error', g, 'BT-52');
    rule('BR-DE-9', filled(b.address.zip), 'error', g, 'BT-53');
    if (hasAddress(inv.delivery.address)) {
      rule('BR-DE-10', filled(inv.delivery.address.city), 'error', g, 'BT-77');
      rule('BR-DE-11', filled(inv.delivery.address.zip), 'error', g, 'BT-78');
    }
    const groupsUsed = [means.some((m) => m.account), means.some((m) => m.card), means.some((m) => m.code === '59' || filled(m.debitAccount)) || filled(inv.payment.mandateId)].filter(Boolean).length;
    rule('BR-DE-13', groupsUsed <= 1, 'error', g, 'BG-16');
    ruleList('BR-DE-14', inv.vat.filter((v) => v.rate === null).map((v) => v.category || '?'), 'error', g, 'BT-119');
    rule('BR-DE-15', filled(inv.buyerReference), 'error', g, 'BT-10');
    const taxable = [...cats].some((x) => ['S', 'Z', 'E', 'AE', 'K', 'G', 'L', 'M'].includes(x));
    if (taxable) rule('BR-DE-16', filled(s.vatId) || filled(s.taxNumber) || filled(rep?.vatId), 'error', g, 'BT-31');
    rule('BR-DE-17', !filled(inv.typeCode) || XR_TYPES.includes(inv.typeCode), 'error', g, 'BT-3', { code: inv.typeCode });
    const skontoLines = String(inv.paymentTerms || '').split(/\r?\n/).map((x) => x.trim()).filter((x) => x.startsWith('#'));
    ruleList('BR-DE-18', skontoLines.filter((x) => !/^#(SKONTO|VERZUG)#TAGE=[0-9]+#PROZENT=[0-9]+\.[0-9]{2}#(BASISBETRAG=-?[0-9]+\.[0-9]{2}#)?$/.test(x)), 'error', g, 'BT-20');
    ruleList('BR-DE-19', means.filter((m) => m.code === '58' && m.account?.iban && !checkIban(m.account.iban)).map((m) => m.account.iban), 'warning', g, 'BT-84');
    const fnames = inv.attachments.map((a) => a.data?.filename).filter(Boolean);
    ruleList('BR-DE-22', fnames.filter((n, i) => fnames.indexOf(n) !== i), 'error', g, 'BT-125');
    for (const m of means) {
      if (['30', '58'].includes(m.code)) rule('BR-DE-23', Boolean(m.account) && !m.card && !filled(m.debitAccount), 'error', g, 'BG-17', { code: m.code });
      if (['48', '54', '55'].includes(m.code)) rule('BR-DE-24', Boolean(m.card) && !m.account, 'error', g, 'BG-18', { code: m.code });
      if (m.code === '59') {
        rule('BR-DE-25', !m.account && !m.card, 'error', g, 'BG-19', { code: m.code });
        rule('BR-DE-30', filled(inv.payment.creditorId), 'error', g, 'BT-90');
        rule('BR-DE-31', filled(m.debitAccount), 'error', g, 'BT-91');
      }
    }
    if (inv.typeCode === '384') rule('BR-DE-26', inv.precedingInvoices.length > 0, 'warning', g, 'BG-3');
    rule('BR-DE-27', !filled(con.phone) || (con.phone.match(/\d/g) || []).length >= 3, 'warning', g, 'BT-42');
    const mailOk = (m) => /^[^@\s.][^@\s]*@[^@\s]+[^@\s.]$/.test(m) && !/\.\./.test(m) && !m.includes('@.');
    rule('BR-DE-28', !filled(con.email) || mailOk(con.email), 'warning', g, 'BT-43');
    if (/^3/.test(p.xrechnung || '')) {
      rule('PEPPOL-EN16931-R020', filled(s.endpoint.id), 'error', g, 'BT-34');
      rule('PEPPOL-EN16931-R010', filled(b.endpoint.id), 'error', g, 'BT-49');
    }
  }
  // Leitweg-ID: Aufbau und Prüfziffer (nur, wenn BT-10 wie eine Leitweg-ID aussieht)
  const lw = checkLeitwegId(inv.buyerReference);
  if (lw.looksLike) rule('LEITWEG-CHECK', lw.valid, 'warning', xr ? 'xr' : 'en', 'BT-10', { value: inv.buyerReference });

  // ---------- § 14 Abs. 4 UStG ----------
  const ustg = ustgView(inv);
  const all = [...findings, ...ustg.filter((u) => !u.ok && u.severity !== 'info').map((u) => ({ id: u.id, severity: u.severity, group: 'ustg', bt: u.bt, params: u.params || {} }))];
  const errors = all.filter((x) => x.severity === 'error').length;
  const warnings = all.filter((x) => x.severity === 'warning').length;
  return {
    findings,
    ustg,
    checked: ruleIds.size,
    scope: { en16931: full, xrechnung: xr, profile: p.key },
    summary: { status: errors ? 'error' : warnings ? 'warning' : 'ok', errors, warnings },
  };
}

/** Pflichtangaben nach § 14 Abs. 4 UStG (Auswahl), jeweils erfüllt oder nicht. */
export function ustgView(inv) {
  const s = inv.seller; const b = inv.buyer;
  const addrOk = (a) => filled(a.line1) && (filled(a.zip) || filled(a.city)) && filled(a.city);
  const items = [];
  const add = (id, ok, bt, severity = 'error', params = {}) => items.push({ id, ok: Boolean(ok), bt, severity, params });
  add('UStG-14-1', filled(s.name) && addrOk(s.address), 'BG-4');
  add('UStG-14-2', filled(b.name) && addrOk(b.address), 'BG-7');
  add('UStG-14-3', filled(s.vatId) || filled(s.taxNumber) || filled(inv.taxRep?.vatId), 'BT-31');
  add('UStG-14-4', filled(inv.issueDate), 'BT-2');
  add('UStG-14-5', filled(inv.number), 'BT-1');
  add('UStG-14-6', inv.lines.length > 0 && inv.lines.every((l) => l.quantity !== null && filled(l.item.name)), 'BG-25');
  const noteHint = inv.notes.some((n) => /leistungsdatum|lieferdatum|leistungszeitraum|liefer- und leistungsdatum|entspricht dem rechnungsdatum/i.test(n.text));
  const when = filled(inv.delivery.date) || filled(inv.period.start) || filled(inv.taxPointDate) || (inv.lines.length > 0 && inv.lines.every((l) => l.period.start)) || noteHint;
  add('UStG-14-7', when, 'BT-72', 'warning');
  add('UStG-14-8', inv.vat.length > 0 && inv.vat.every((v) => v.base !== null), 'BT-116');
  add('UStG-14-9', inv.vat.length > 0 && inv.vat.every((v) => (RATED.has(v.category) ? v.rate !== null && v.amount !== null
    : v.category === 'Z' || filled(v.exemptionReason) || filled(v.exemptionCode))), 'BT-119');
  const gross = num(inv.totals.gross);
  if (gross !== null && Math.abs(gross) <= 250) items.push({ id: 'UStDV-33', ok: true, bt: 'BT-112', severity: 'info', params: {} });
  return items;
}
