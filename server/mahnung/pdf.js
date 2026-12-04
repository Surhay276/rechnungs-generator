// Mahnung als PDF (Phase G, Teil 4) mit den Bausteinen der Gratis-App (shared/pdf.js, shared/view.js).
// shared bleibt unverändert. Briefform nach DIN 5008 wie die Rechnung (Ränder oben 15 mm, rechts 20 mm,
// unten 12 mm, links 25 mm): Kopf mit Titel und Logo, Absenderzeile, Anschrift, Angaben rechts, Betreff,
// Text, Betragstabelle (offener Betrag, Zinsen je Abschnitt mit Satz und Zeitraum, Pauschale, Gebühren,
// Gesamtbetrag, zahlbar bis), Schluss und Fußzeile mit den Firmendaten wie auf der Rechnung.
// Deterministisch: gleiche Eingaben und gleiches Datum ergeben gleiche Bytes.
import { PdfDocument, MM, wrapText } from '../../shared/pdf.js';
import { buildInvoiceView } from '../../shared/view.js';
import { ressourcenLaden, designVon } from '../versand/dokumente.js';
import { logoRaster } from '../versand/logo.js';
import { datumText } from '../zahlung/vorlagen.js';
import { TEXTE, betragsZeilen, schreiben, spracheOk } from './vorlagen.js';

const INK = '#1d2939';
const INK_2 = '#344054';
const GRAY = '#667085';
const LINE = '#eaecf0';
const BASE = 9.5;
const LH = 1.45;

/** Dateiname Mahnung-<stufe>-<nummer>.pdf, nur sichere Zeichen. */
export function mahnungDateiname(nummer, stufe) {
  const basis = String(nummer ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 100);
  return `Mahnung-${stufe}-${basis || 'ohne-Nummer'}.pdf`;
}

/** Fußzeile der Rechnung mit übersetzten Kürzeln. */
function fusszeile(footer, t) {
  const ersetzen = [['Tel. ', `${t.tel} `], ['Steuernr. ', `${t.steuernr} `], ['USt-IdNr. ', `${t.ustIdFirma} `]];
  return footer.map((spalte) => spalte.map((e) => {
    let text = e.text;
    for (const [alt, neu] of ersetzen) if (text.startsWith(alt)) text = neu + text.slice(alt.length);
    return { ...e, text };
  }));
}

/**
 * Erzeugt das Mahnungs-PDF.
 * @param {object} o
 * @param {object} o.data  Rechnung (Logo schon eingesetzt)
 * @param {object} o.settings  Einstellungen für die Rechnung (settingsFor: Schnappschuss bei abgeschlossenen Rechnungen)
 * @param {1|2|3} o.stufe
 * @param {'de'|'en'|'tr'} o.sprache
 * @param {string} o.datum  Datum der Mahnung (ISO)
 * @param {string} o.faellig  Fälligkeit der Rechnung (ISO)
 * @param {string|null} o.vorigeMahnung  Tag der vorigen Mahnung (ISO)
 * @param {object} o.betraege  mahnBetraege()
 * @param {Date} [o.zeitpunkt]  Datum in den PDF-Metadaten
 * @returns {Promise<{ pdf: Buffer, dateiname: string }>}
 */
export async function mahnungPdf({ data, settings, stufe, sprache, datum, faellig, vorigeMahnung = null, betraege, zeitpunkt }) {
  const s = spracheOk(sprache);
  const t = TEXTE[s];
  const inv = { ...data, items: Array.isArray(data?.items) ? data.items : [] };
  const view = buildInvoiceView(inv, settings ?? {}, null, designVon(settings));
  const th = view.theme;
  const waehrung = inv.currency || 'EUR';
  const nummer = String(inv.number ?? '');
  const titel = t.titel[stufe - 1];
  const { fonts } = await ressourcenLaden();

  const doc = new PdfDocument();
  const stempel = zeitpunkt instanceof Date ? zeitpunkt : new Date(`${datum}T12:00:00Z`);
  doc.info = { title: `${titel} ${nummer}`, author: view.companyName, subject: t.betreff(stufe, nummer), creator: 'Saldwell', date: stempel };
  const R = doc.addFont('Inter-Regular', fonts.regular);
  const S = doc.addFont('Inter-SemiBold', fonts.semibold);
  const B = doc.addFont('Inter-Bold', fonts.bold);

  const left = 25 * MM;
  const right = doc.width - 20 * MM;
  const W = right - left;
  const top = 15 * MM;
  const pageBottom = doc.height - 12 * MM;

  const baseline = (font, size, lh) => ((lh - (font.ascent - font.descent) / font.unitsPerEm) * size) / 2 + (font.ascent / font.unitsPerEm) * size;
  function block(text, x, y, width, { font = R, size = BASE, lh = LH, color = INK, align = 'left', draw = true } = {}) {
    const lines = wrapText(text, font, size, width);
    if (draw) {
      lines.forEach((line, i) => {
        const w = font.width(line, size);
        const dx = align === 'right' ? width - w : align === 'center' ? (width - w) / 2 : 0;
        doc.text(line, x + dx, y + i * size * lh + baseline(font, size, lh), { font, size, color });
      });
    }
    return lines.length * size * lh;
  }
  const measure = (text, width, opts) => block(text, 0, 0, width, { ...opts, draw: false });
  const widest = (texts, font, size) => Math.max(0, ...texts.map((x) => font.width(x, size)));

  // Fußzeile vorab messen
  const footGap = 8 * MM;
  const footCols = [1.15, 1, 1].map((fr) => ((W - 2 * footGap) * fr) / 3.15);
  const footSize = 7.5;
  const footer = fusszeile(view.footer, t);
  const footLines = footer.map((col, i) => col.flatMap((e) => wrapText(e.text, e.bold ? B : R, footSize, footCols[i]).map((text) => ({ text, bold: e.bold }))));
  const footHeight = 3.5 * MM + Math.max(1, ...footLines.map((l) => l.length)) * footSize * 1.5;
  const footTop = pageBottom - footHeight;
  const bodyBottom = footTop - 4 * MM;

  let y = top;
  doc.addPage();
  const ensure = (h) => {
    if (y + h <= bodyBottom) return;
    doc.addPage();
    y = top;
    block(`${titel} ${nummer}`, left, y, W, { size: 8, color: GRAY });
    y += 9 * MM;
  };

  // ---------- Kopf: Titel links, Logo oder Firmenname rechts ----------
  const titleSize = 22;
  let headH = Math.max(18 * MM, titleSize * LH);
  block(titel, left, y, W * 0.55, { font: B, size: titleSize, color: th.text });
  const logo = logoRaster(view.logo);
  if (logo) {
    const scale = Math.min((55 * MM) / logo.width, (24 * MM) / logo.height);
    const w = logo.width * scale;
    const h = logo.height * scale;
    doc.image(doc.addImage(logo), right - w, y, w, h);
    headH = Math.max(headH, h);
  } else {
    headH = Math.max(headH, block(view.brand, right - 70 * MM, y, 70 * MM, { font: B, size: 13, color: th.text, align: 'right' }));
  }
  y += headH;

  // ---------- Absenderzeile ----------
  if (view.sender) {
    y += 8 * MM;
    const size = 7;
    const lines = wrapText(view.sender, R, size, W);
    const h = block(view.sender, left, y, W, { size, color: GRAY });
    doc.line(left, y + h + 1, left + widest(lines, R, size), y + h + 1, { color: '#d0d5dd', width: 0.75 });
    y += h + 1;
  }

  // ---------- Anschrift links, Angaben rechts ----------
  y += 4 * MM;
  const k = inv.customer ?? {};
  const meta = [
    [t.datum, datumText(datum, s)],
    [t.rechnungsnummer, nummer || '-'],
    [t.rechnungsdatum, datumText(inv.date, s) || '-'],
    faellig && [t.faelligSeit, datumText(faellig, s)],
    k.vatId && [t.ustId, String(k.vatId)],
    k.reference && [k.isPublic || /^\d{2,12}-/.test(k.reference) ? t.leitweg : t.referenz, String(k.reference)],
  ].filter(Boolean);
  const dtW = widest(meta.map(([dt]) => dt), S, BASE);
  const ddW = Math.min(55 * MM, widest(meta.map(([, dd]) => dd), R, BASE));
  const metaX = right - (dtW + 8 * MM + ddW);
  let my = y;
  for (const [dt, dd] of meta) {
    const h1 = block(dt, metaX, my, dtW, { font: S, color: th.text });
    const h2 = block(dd, metaX + dtW + 8 * MM, my, ddW, { color: INK_2 });
    my += Math.max(h1, h2) + 1.8 * MM;
  }
  const recW = metaX - 12 * MM - left;
  let ry = y;
  ry += block(view.recipient.name, left, ry, recW, { font: B });
  ry += 0.5 * MM;
  if (view.recipient.address) ry += block(view.recipient.address, left, ry, recW, { color: INK_2 });
  y = Math.max(ry, my - 1.8 * MM, y + 24 * MM) + 8 * MM;

  // ---------- Betreff und Text ----------
  const a = schreiben({ sprache: s, stufe, nummer, datum: inv.date, faellig, vorigeMahnung, betraege, waehrung });
  y += block(t.betreff(stufe, nummer), left, y, W, { font: B, size: 11, color: th.text }) + 5 * MM;
  const absatz = (text, opts) => {
    if (!text) return;
    const h = measure(text, W, opts);
    ensure(h);
    y += block(text, left, y, W, opts) + 3.5 * MM;
  };
  absatz(a.anrede);
  absatz(a.einleitung);
  absatz(a.aufstellung);

  // ---------- Betragstabelle ----------
  const zeilen = betragsZeilen(betraege, waehrung, s);
  const padX = 3 * MM;
  const rowPad = 1.6 * MM;
  const wertW = Math.max(30 * MM, widest(zeilen.map((z) => z.wert), B, BASE) + 2 * padX);
  const labelW = W - wertW - 2 * padX;
  y += 1 * MM;
  doc.line(left, y, right, y, { color: LINE, width: 0.75 });
  for (const z of zeilen) {
    const font = z.fett ? B : R;
    const size = z.fett ? 10.5 : BASE;
    const h = rowPad * 2 + Math.max(measure(z.label, labelW, { font, size }), size * LH);
    ensure(h);
    if (z.fett) doc.rect(left, y, W, h, { fill: th.soft });
    block(z.label, left + padX, y + rowPad, labelW, { font, size, color: z.fett ? th.text : INK });
    block(z.wert, right - wertW - padX, y + rowPad, wertW, { font, size, color: z.fett ? th.text : INK, align: 'right' });
    y += h;
    if (!z.fett) doc.line(left, y - 0.375, right, y - 0.375, { color: LINE, width: 0.75 });
  }
  {
    const h = rowPad * 2 + BASE * LH;
    ensure(h);
    block(t.zahlbarBis, left + padX, y + rowPad, labelW, { font: S, color: th.text });
    block(datumText(betraege.zahlbarBis, s), right - wertW - padX, y + rowPad, wertW, { font: S, color: th.text, align: 'right' });
    y += h + 4 * MM;
  }

  // ---------- Schluss ----------
  absatz(a.bitte);
  absatz(a.letzte);
  absatz(a.zinsHinweis, { size: 8.5, color: INK_2 });
  // Schlusssatz und Gruß bleiben zusammen
  const gruss = `${a.gruss}\n${view.companyName}`.trim();
  ensure(measure(a.gegenstandslos, W) + 5 * MM + measure(gruss, W));
  absatz(a.gegenstandslos);
  y += 1.5 * MM;
  block(gruss, left, y, W);

  // ---------- Fußzeile und Seitenzahl ----------
  const total = doc.pages.length;
  doc.pages.forEach((page, i) => {
    doc.page = page;
    doc.line(left, footTop, right, footTop, { color: LINE, width: 0.75 });
    let fx = left;
    footLines.forEach((lines, c) => {
      lines.forEach((l, j) => {
        const font = l.bold ? B : R;
        doc.text(l.text, fx, footTop + 3.5 * MM + j * footSize * 1.5 + baseline(font, footSize, 1.5), { font, size: footSize, color: l.bold ? INK_2 : GRAY });
      });
      fx += footCols[c] + footGap;
    });
    if (total > 1) block(t.seite(i + 1, total), left, pageBottom + 3 * MM, W, { size: 7, color: GRAY, align: 'right' });
  });

  const bytes = await doc.save();
  return { pdf: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), dateiname: mahnungDateiname(nummer, stufe) };
}
