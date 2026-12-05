// Angebots-PDF mit den Bausteinen der Gratis-App (shared/invoice-pdf.js).
// Das Ansichtsmodell steht in konto/js/angebot-ansicht.js: dieselbe Logik zeigt auch die Vorschau
// im Editor, damit dort genau das steht, was der Kunde im PDF bekommt.
// Nur PDF, keine E-Rechnung: ein Angebot ist keine Rechnung.
import { readFileSync } from 'node:fs';
import { createInvoicePdf } from '../../shared/invoice-pdf.js';
import { angebotView, angebotDateiname } from '../../konto/js/angebot-ansicht.js';

export {
  GUELTIG_TAGE, SCHLUSSSATZ, gueltigBis, designAus, angebotDateiname, angebotView,
} from '../../konto/js/angebot-ansicht.js';

let schriften = null;
function fonts() {
  schriften ??= Object.fromEntries([['regular', 400], ['semibold', 600], ['bold', 700]]
    .map(([k, w]) => [k, readFileSync(new URL(`../../shared/fonts/inter-pdf-${w}.ttf`, import.meta.url))]));
  return schriften;
}

/**
 * Angebots-PDF (ohne Logo-Bild: das Rastern braucht im Browser ein Canvas; im PDF steht dann der Firmenname).
 * @returns {Promise<{ pdf: Buffer, dateiname: string }>}
 */
export async function angebotPdf(data, settings, { jetzt = new Date() } = {}) {
  const view = angebotView(data, settings);
  const bytes = await createInvoicePdf(view, { fonts: fonts(), date: jetzt });
  return { pdf: Buffer.from(bytes), dateiname: angebotDateiname(data?.number) };
}
