// E-Rechnungs-Leser: Prüfbericht als Text oder JSON (zum Herunterladen).
import { ui, fill, ruleMessage, fieldName, formatter, RULE_TEXT } from './i18n.js?v=2';
import { RULESET_VERSION } from './rules.js?v=1';

const GROUP_ORDER = ['profile', 'en', 'vat', 'calc', 'dec', 'xr'];

function formatLabel(r, t) {
  const inv = r.invoice;
  const parts = [inv.profile?.label, t.syntax[inv.syntax]].filter(Boolean);
  if (r.source === 'pdf') parts.push(fill(t.fromPdf, { name: r.pdf?.xmlName || '' }));
  return parts.join(', ');
}

/** Bericht als Objekt (für JSON). */
export function reportObject(r, lang, now = new Date()) {
  const t = ui(lang);
  const fmt = formatter(lang);
  const res = r.result;
  return {
    tool: 'Saldwell E-Rechnungs-Leser',
    ruleset: RULESET_VERSION,
    note: t.disclaimer,
    file: { name: r.fileName, size: r.fileSize, source: r.source, embeddedXml: r.pdf?.xmlName || null },
    checkedAt: now.toISOString(),
    invoice: {
      number: r.invoice.number,
      issueDate: r.invoice.issueDate,
      typeCode: r.invoice.typeCode,
      currency: r.invoice.currency,
      seller: r.invoice.seller.name,
      buyer: r.invoice.buyer.name,
      payable: r.invoice.totals.payable?.raw ?? null,
      syntax: r.invoice.syntax,
      customizationId: r.invoice.customizationId,
      profile: r.invoice.profile?.label || '',
    },
    result: { status: res.summary.status, errors: res.summary.errors, warnings: res.summary.warnings, rulesChecked: res.checked },
    findings: res.findings.map((f) => ({ id: f.id, severity: f.severity, group: f.group, field: f.bt, fieldName: fieldName(f.bt, lang), message: ruleMessage(f, lang, fmt) })),
    ustg14: res.ustg.map((u) => ({ id: u.id, ok: u.ok, severity: u.ok ? 'ok' : u.severity, field: u.bt, item: (RULE_TEXT[u.id] || [u.id, u.id])[lang === 'de' ? 0 : 1] })),
  };
}

/** Bericht als lesbarer Text. */
export function reportText(r, lang, now = new Date()) {
  const t = ui(lang);
  const fmt = formatter(lang);
  const o = reportObject(r, lang, now);
  const res = r.result;
  const L = [];
  const status = { ok: t.statusOk, warning: t.statusWarning, error: t.statusError }[res.summary.status];
  L.push(`${t.findingsTitle}: ${r.fileName}`);
  L.push('='.repeat(60));
  L.push(`${t.format}: ${formatLabel(r, t)}`);
  L.push(`${t.number}: ${r.invoice.number || ''}`);
  L.push(`${t.date}: ${fmt.date(r.invoice.issueDate)}`);
  L.push(`${t.seller}: ${r.invoice.seller.name || ''}`);
  L.push(`${t.buyer}: ${r.invoice.buyer.name || ''}`);
  L.push(`${t.tPayable}: ${fmt.money(r.invoice.totals.payable, r.invoice.currency)}`);
  L.push(`${new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang === 'tr' ? 'tr-TR' : 'de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(now)}`);
  L.push('');
  L.push(`${status} (${t.severity.error}: ${res.summary.errors}, ${t.severity.warning}: ${res.summary.warnings}). ${fill(t.rulesChecked, { n: res.checked })}.`);
  L.push('');
  for (const g of GROUP_ORDER) {
    const items = o.findings.filter((f) => f.group === g);
    if (!items.length) continue;
    L.push(`${t.groups[g]}`);
    L.push('-'.repeat(t.groups[g].length));
    for (const f of items) {
      L.push(`[${t.severity[f.severity]}] ${f.id}: ${f.message}`);
      if (f.field) L.push(`    ${t.field}: ${f.field}${f.fieldName ? ` ${f.fieldName}` : ''}`);
    }
    L.push('');
  }
  L.push(t.ustgTitle);
  L.push('-'.repeat(t.ustgTitle.length));
  for (const u of o.ustg14) {
    const mark = u.ok ? (u.severity === 'info' ? 'i' : '✓') : (u.severity === 'warning' ? '!' : '✗');
    L.push(`[${mark}] ${u.item}${u.ok || u.severity === 'info' ? '' : `: ${t.ustgMissing}`}`);
  }
  L.push(t.ustgNote);
  L.push('');
  L.push(t.disclaimer);
  return `${L.join('\n')}\n`;
}
