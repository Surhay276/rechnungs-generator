// Eine Rechnung speichern oder abschließen: dieselben Regeln für den Editor (PUT /api/rechnungen),
// Angebote (Umwandeln in eine Rechnung) und wiederkehrende Rechnungen (Serien).
// Sperren, optimistische Version, Grenzen je Tarif, Logo auslagern, Spalten, Anlegen/Ändern,
// Protokoll und Festschreibung beim Abschluss (GoBD). Läuft immer in einer Transaktion (conn).
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { berlinerMonat, grenzeFuer, grenzenFuer, naechsterTarif } from './grenze.js';
import { auslagern, einsetzen, PFADE_RECHNUNG } from './assets.js';
import { STATUS, istObjekt, rechnungsSpalten } from './spalten.js';
import * as repo from './repo.js';
import { festschreiben } from '../archiv/festschreiben.js';
import { stornoPruefen } from '../zahlung/storno.js';
import { naechsteNummer } from '../archiv/nummernkreis.js';
import { DEFAULT_NUMBER_FORMAT, numberPatternError, sequenceOf } from '../../shared/numbering.js';
import { UPGRADE_URL, upgradeUrlFuer } from '../plus/tarif.js';

export { UPGRADE_URL };
const TARIF_NAME = { free: 'Free', plus: 'Plus', pro: 'Pro' };

/** 402 bei erreichter Grenze, mit Hinweis auf den nächsten Tarif. */
export function grenzeErreicht(code, plan, text, extra) {
  const naechster = naechsterTarif(plan);
  const zusatz = naechster
    ? ` Mit Saldwell ${TARIF_NAME[naechster]} geht mehr.`
    : ' Wenn du mehr brauchst, schreib uns an kontakt@saldwell.com.';
  return anfragefehler(402, code, text + zusatz, { plan, ...extra, upgradeUrl: upgradeUrlFuer(naechster) });
}

export const konflikt = (aktuell) => anfragefehler(409, 'conflict',
  'Diese Daten wurden inzwischen auf einem anderen Gerät geändert. Lade den aktuellen Stand und versuche es noch einmal.',
  aktuell ? { aktuell } : undefined);
export const gesperrt = () => anfragefehler(409, 'locked',
  'Diese Rechnung ist abgeschlossen und kann nicht mehr geändert werden. Erstelle für Korrekturen eine Stornorechnung.');
export const nichtGefunden = (meldung = 'Das gibt es nicht mehr. Vielleicht wurde es inzwischen gelöscht. Lade die Seite neu und versuche es noch einmal.') =>
  anfragefehler(404, 'not_found', meldung);
const FIRMA_FEHLT = 'Deine Firma wurde nicht gefunden. Melde dich bitte neu an und versuche es noch einmal.';
const RECHNUNG_FEHLT = 'Diese Rechnung gibt es nicht mehr. Vielleicht wurde sie inzwischen gelöscht. Lade die Liste neu und versuche es noch einmal.';
export const STATUS_UNGUELTIG = 'Die Rechnung hat einen unbekannten Status. Speichere sie als Entwurf oder schließe sie ab.';
export const ungueltig = (meldung) => anfragefehler(400, 'invalid_data', meldung);

/**
 * Speichert eine Rechnung (Entwurf) oder schließt sie ab (data.status 'erstellt').
 * version fehlt (undefined) = neu anlegen; sonst muss sie zur gespeicherten passen.
 * @param {object} conn Verbindung in einer Transaktion (repo.inTransaktion)
 * @param {{ companyId: string, userId?: string|null, clientId: string, data: object, version?: number, jetzt?: Date }} p
 * @returns {Promise<{ clientId: string, version: number, status: string, id: string }>}
 */
export async function rechnungSpeichern(conn, { companyId, userId = null, clientId, data, version, jetzt = new Date() }) {
  if (!istObjekt(data)) throw ungueltig('Die Daten fehlen oder sind kein Objekt.');
  if (data.id !== clientId) throw ungueltig('Die ID in den Daten passt nicht zur Adresse.');
  if (!STATUS.includes(data.status)) throw ungueltig(STATUS_UNGUELTIG);
  const abschluss = data.status === 'erstellt';

  // Beim Abschluss und bei neuen Rechnungen zuerst die Firma sperren: gleichzeitige
  // Anfragen laufen nacheinander, die Grenzen lassen sich nicht überlaufen
  const neu = version === undefined;
  const firma = await repo.firmaLesen(conn, companyId, { sperren: abschluss || neu });
  if (!firma) throw nichtGefunden(FIRMA_FEHLT);
  const vorhanden = await repo.rechnungLesen(conn, companyId, clientId, { sperren: true });
  // Im Konflikt den aktuellen Stand mit eingesetztem Logo zurückgeben
  const aktuell = async () => ({
    data: await einsetzen(conn, companyId, repo.jsonLesen(vorhanden.data), PFADE_RECHNUNG), version: vorhanden.version,
  });
  const lebt = vorhanden && !vorhanden.deleted_at;

  if (lebt && vorhanden.status === 'erstellt') throw gesperrt();
  if (version === undefined) {
    if (lebt) throw konflikt(await aktuell());
  } else {
    if (!lebt) throw nichtGefunden(RECHNUNG_FEHLT);
    if (vorhanden.version !== version) throw konflikt(await aktuell());
  }

  const storno = data.kind === 'storno';
  if (abschluss && storno) {
    // Storno: Bezug prüfen (unter der Firmensperre, siehe oben). Zählt nicht zur Monatsgrenze.
    await stornoPruefen(conn, companyId, data);
  } else if (abschluss) {
    const grenze = grenzeFuer(firma.plan);
    const { von, bis } = berlinerMonat(jetzt);
    const erstellt = await repo.erstelltImZeitraum(conn, companyId, von, bis);
    if (erstellt >= grenze) {
      // free_limit bleibt der Code für Free (Hinweis im Editor), plan_limit für Plus und Pro
      throw grenzeErreicht(firma.plan === 'free' ? 'free_limit' : 'plan_limit', firma.plan,
        `Du hast diesen Monat schon ${grenze} Rechnungen in der Cloud erstellt.`, { grenze, erstellt });
    }
  } else if (!lebt) {
    // Neuer Entwurf: Zahl offener Entwürfe begrenzen
    const g = grenzenFuer(firma.plan);
    const anzahl = await repo.entwuerfeAnzahl(conn, companyId);
    if (anzahl >= g.entwuerfe) {
      throw grenzeErreicht('draft_limit', firma.plan,
        `Du hast schon ${g.entwuerfe} offene Entwürfe in der Cloud. Schließe oder lösche zuerst ein paar davon.`,
        { grenze: g.entwuerfe, anzahl });
    }
  }
  // Logo der eingefrorenen Firmendaten nur einmal je Firma speichern
  const gespeichert = await auslagern(conn, companyId, data, PFADE_RECHNUNG);

  const spalten = rechnungsSpalten(data, repo.jsonLesen(firma.settings));
  const finalizedAt = abschluss ? jetzt : null;
  let neueVersion;
  let id;
  if (vorhanden) {
    id = vorhanden.id;
    const ok = await repo.rechnungAendern(conn, {
      companyId, clientId, spalten, data: gespeichert, jetzt, finalizedAt, version: vorhanden.version,
    });
    if (!ok) throw konflikt();
    neueVersion = vorhanden.version + 1;
  } else {
    id = ulid();
    try {
      await repo.rechnungAnlegen(conn, { id, companyId, clientId, spalten, data: gespeichert, jetzt, finalizedAt, userId });
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') throw konflikt();
      throw err;
    }
    neueVersion = 1;
  }
  if (abschluss) {
    await repo.protokoll(conn, { companyId, userId, action: 'rechnung.erstellt', entity: 'invoice', entityId: id, details: { clientId } });
    // GoBD (TP15): Original mit Prüfsumme ablegen, Nummer eindeutig machen, Nummernkreis buchen
    await festschreiben(conn, { companyId, userId, invoiceId: id, data: gespeichert, settings: repo.jsonLesen(firma.settings), jetzt });
  }
  return { clientId, version: neueVersion, status: data.status, id };
}

/**
 * Nummernvorschlag für eine neue Rechnung (Angebot umwandeln, Serie): wie naechsteNummer aus dem
 * Nummernkreis, aber auch an offenen Entwürfen vorbei, damit mehrere neue Entwürfe nicht
 * dieselbe Nummer bekommen. Reserviert nichts.
 * @returns {Promise<string>}
 */
export async function nummerVorschlag(conn, { companyId, numberFormat, isoDatum }) {
  const f = numberFormat && typeof numberFormat === 'object' ? numberFormat : {};
  const pattern = typeof f.pattern === 'string' && !numberPatternError(f.pattern) ? f.pattern : DEFAULT_NUMBER_FORMAT.pattern;
  const width = Math.min(8, Math.max(1, Number(f.digits) || DEFAULT_NUMBER_FORMAT.digits));
  const ausKreis = await naechsteNummer(conn, { companyId, numberFormat: { pattern, digits: width }, isoDatum });
  const [zeilen] = await conn.query(
    "SELECT number FROM invoices WHERE company_id = ? AND deleted_at IS NULL AND number IS NOT NULL AND number <> ''",
    [companyId],
  );
  // Großbuchstaben: Nummern gelten ohne Rücksicht auf Groß-/Kleinschreibung als gleich
  const gross = { pattern: pattern.toUpperCase(), date: isoDatum };
  let hoechste = 0;
  for (const z of zeilen) {
    const seq = sequenceOf(String(z.number).trim().toUpperCase(), gross);
    if (seq !== null && Number.isSafeInteger(seq) && seq > hoechste) hoechste = seq;
  }
  const ausKreisSeq = sequenceOf(ausKreis.toUpperCase(), gross) ?? 0;
  if (hoechste < ausKreisSeq) return ausKreis;
  const [jahr = '', monat = ''] = String(isoDatum ?? '').split('-');
  const teile = { JJJJ: jahr, JJ: jahr.slice(2), MM: monat };
  return pattern.replace(/\{(JJJJ|JJ|MM|NR)\}/g, (_, t) => (t === 'NR' ? String(hoechste + 1).padStart(width, '0') : teile[t]));
}
