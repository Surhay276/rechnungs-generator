// Sicherung der Gratis-App prüfen und in Datenbank-Zeilen zerlegen (TP14 Umzug).
// Format (siehe web/js/export.js exportBackup, nur gelesen, nicht importiert):
//   { app: 'rechnungs-generator', format: 1, exportedAt, store: { settings, customers, invoices, currentId },
//     originals: [{ ..., pdf: base64 }] }
// Rechnungen und Kunden bleiben genau die Objekte der App (Spalte data), dazu die Suchspalten.
import { createHash } from 'node:crypto';
import { anfragefehler } from '../lib/fehler.js';
import { invoiceTotals } from '../../shared/calc.js';
import { settingsFor } from '../../shared/lock.js';

export const MAX_RECHNUNGEN = 5000;
export const MAX_KUNDEN = 20000;
export const CLIENT_ID_MUSTER = /^[A-Za-z0-9_-]{1,64}$/;

const istObjekt = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = (x, n) => (typeof x === 'string' ? x.trim().slice(0, n) : (typeof x === 'number' ? String(x).slice(0, n) : ''));
const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Gültiges Kalenderdatum 'YYYY-MM-DD' oder null. */
export function isoDatum(wert) {
  const m = typeof wert === 'string' ? DATUM.exec(wert) : null;
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? wert : null;
}

/** Zeitstempel in ms → Date, nur wenn plausibel (2000 bis morgen). */
function zeitpunkt(ms, jetzt) {
  const n = typeof ms === 'string' && /^\d+$/.test(ms) ? Number(ms) : ms;
  if (!Number.isFinite(n)) return null;
  if (n < Date.UTC(2000, 0, 1) || n > jetzt + 86_400_000) return null;
  return new Date(Math.floor(n));
}

/** Bruttosumme in Cent (mit Rundung) oder null, wenn die Rechnung nicht rechenbar ist. */
export function bruttoCent(inv, settings) {
  try {
    const t = invoiceTotals(inv, settingsFor(inv, settings ?? {}));
    const wert = typeof t.total === 'bigint' ? Number(t.total) : t.total;
    return Number.isSafeInteger(wert) ? wert : null;
  } catch {
    return null;
  }
}

/** Ersatz-ID für Kunden ohne brauchbare ID (ältere Speicherstände). */
function kundenErsatzId(k) {
  const schluessel = [k.name, k.email, k.zip].map((s) => String(s ?? '').toLowerCase()).join('|');
  return `imp-${createHash('sha256').update(schluessel, 'utf8').digest('hex').slice(0, 40)}`;
}

/**
 * Prüft die Sicherung und zerlegt sie. Wirft verständliche 400/413-Fehler.
 * @param {unknown} daten geparstes JSON
 * @param {{ jetzt?: number }} [opts]
 * @returns {{ settings: object, rechnungen: object[], kunden: object[], originale: number, fehler: { art, id, grund }[] }}
 */
export function zerlegeSicherung(daten, { jetzt = Date.now() } = {}) {
  if (!istObjekt(daten) || daten.app !== 'rechnungs-generator' || !istObjekt(daten.store)
    || !istObjekt(daten.store.settings) || !Array.isArray(daten.store.invoices)) {
    throw anfragefehler(400, 'keine_sicherung', 'Die Datei ist keine Sicherung der Saldwell-App. Exportiere sie in der App über Einstellungen > Sicherung.');
  }
  if (daten.format !== undefined && daten.format !== 1) {
    throw anfragefehler(400, 'sicherung_format', 'Diese Sicherung stammt aus einer neueren Version der App und kann hier noch nicht gelesen werden.');
  }
  const { store } = daten;
  const kundenRoh = store.customers === undefined ? [] : store.customers;
  if (!Array.isArray(kundenRoh)) throw anfragefehler(400, 'keine_sicherung', 'Die Kundenliste in der Sicherung ist beschädigt.');
  if (store.invoices.length > MAX_RECHNUNGEN) {
    throw anfragefehler(413, 'import_zu_gross', `Die Sicherung enthält ${store.invoices.length} Rechnungen. Pro Import gehen höchstens ${MAX_RECHNUNGEN}. Schreib uns, dann helfen wir beim Umzug.`, { grenze: MAX_RECHNUNGEN });
  }
  if (kundenRoh.length > MAX_KUNDEN) {
    throw anfragefehler(413, 'import_zu_gross', `Die Sicherung enthält ${kundenRoh.length} Kunden. Pro Import gehen höchstens ${MAX_KUNDEN}.`, { grenze: MAX_KUNDEN });
  }

  const settings = store.settings;
  const fehler = [];
  const rechnungen = [];
  const ids = new Set();
  store.invoices.forEach((roh, i) => {
    if (!istObjekt(roh)) { fehler.push({ art: 'rechnung', index: i, grund: 'Kein gültiger Eintrag.' }); return; }
    const clientId = typeof roh.id === 'string' ? roh.id : '';
    if (!CLIENT_ID_MUSTER.test(clientId)) { fehler.push({ art: 'rechnung', index: i, grund: 'Rechnung ohne gültige ID.' }); return; }
    if (ids.has(clientId)) { fehler.push({ art: 'rechnung', index: i, grund: 'Rechnung doppelt in der Sicherung.' }); return; }
    ids.add(clientId);

    const erstellt = roh.status === 'erstellt';
    let data = { ...roh, status: erstellt ? 'erstellt' : 'entwurf' };
    if (erstellt && !istObjekt(data.snapshot)) {
      // Wie store.normalize: sehr alte abgeschlossene Rechnungen bekommen die eingefrorenen Firmendaten
      data = {
        ...data,
        lockedAt: data.lockedAt ?? data.updatedAt,
        snapshot: structuredClone({ company: settings.company ?? {}, kleinunternehmer: Boolean(settings.kleinunternehmer), design: settings.design ?? null }),
      };
    }
    const kind = typeof data.kind === 'string' && /^[a-z_]{1,32}$/.test(data.kind) ? data.kind : 'invoice';
    const currency = typeof data.currency === 'string' && /^[A-Z]{3}$/.test(data.currency) ? data.currency : 'EUR';
    const finalizedAt = erstellt
      ? (zeitpunkt(data.lockedAt, jetzt) ?? zeitpunkt(data.updatedAt, jetzt) ?? new Date(jetzt))
      : null;
    rechnungen.push({
      clientId,
      number: text(data.number, 64) || null,
      status: data.status,
      kind,
      issueDate: isoDatum(data.date),
      customerName: text(data.customer?.name, 200) || null,
      currency,
      totalGrossCents: bruttoCent(data, settings),
      finalizedAt,
      data,
    });
  });

  const kunden = [];
  const kundenIds = new Set();
  kundenRoh.forEach((roh, i) => {
    if (!istObjekt(roh)) { fehler.push({ art: 'kunde', index: i, grund: 'Kein gültiger Eintrag.' }); return; }
    const name = text(roh.name, 200);
    if (!name) { fehler.push({ art: 'kunde', index: i, grund: 'Kunde ohne Namen.' }); return; }
    const clientId = typeof roh.id === 'string' && CLIENT_ID_MUSTER.test(roh.id) ? roh.id : kundenErsatzId(roh);
    if (kundenIds.has(clientId)) { fehler.push({ art: 'kunde', index: i, grund: 'Kunde doppelt in der Sicherung.' }); return; }
    kundenIds.add(clientId);
    const email = text(roh.email, 254) || null;
    kunden.push({ clientId, name, email, data: { ...roh, id: clientId } });
  });

  return {
    settings,
    rechnungen,
    kunden,
    originale: Array.isArray(daten.originals) ? daten.originals.length : 0,
    fehler,
  };
}
