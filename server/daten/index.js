// Cloud-Daten (TP13): Einstellungen, Kunden und Rechnungen der Firma als JSON,
// mit optimistischer Sperre (version) und Free-Grenze (5 abgeschlossene
// Rechnungen im Monat nach Berliner Zeit).
// Alle Routen nur angemeldet (requireKonto) und immer auf request.konto.company.id beschränkt.
// CSRF prüft das Konto-Plugin.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { berlinerMonat, grenzeFuer } from './grenze.js';
import { CLIENT_ID_MUSTER, STATUS, istObjekt, rechnungsSpalten, kundenSpalten } from './spalten.js';
import * as repo from './repo.js';

export const UPGRADE_URL = 'https://saldwell.de/preise';
const MB = 1024 * 1024;
export const LIMIT_RECHNUNG = 1 * MB;
export const LIMIT_KUNDE = 1 * MB;
export const LIMIT_EINSTELLUNGEN = 3 * MB;

const konflikt = (aktuell) => anfragefehler(409, 'conflict',
  'Diese Daten wurden inzwischen auf einem anderen Gerät geändert. Lade den aktuellen Stand und versuche es noch einmal.',
  aktuell ? { aktuell } : undefined);
const gesperrt = () => anfragefehler(409, 'locked',
  'Diese Rechnung ist abgeschlossen und kann nicht mehr geändert werden. Erstelle für Korrekturen eine Stornorechnung.');
const nichtGefunden = () => anfragefehler(404, 'not_found', 'Nicht gefunden.');
const ungueltig = (meldung) => anfragefehler(400, 'invalid_data', meldung);

function clientIdAus(request) {
  const id = request.params.clientId;
  if (typeof id !== 'string' || !CLIENT_ID_MUSTER.test(id)) {
    throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
  }
  return id;
}

/** version aus dem Body: fehlt (undefined/null) oder ganze Zahl ab min. */
function versionAus(body, min = 1) {
  const v = body?.version;
  if (v === undefined || v === null) return undefined;
  if (!Number.isSafeInteger(v) || v < min) throw ungueltig('Die Version ist ungültig.');
  return v;
}

function datenAus(body, clientId) {
  if (!istObjekt(body)) throw ungueltig('Die Anfrage muss ein JSON-Objekt sein.');
  const data = body.data;
  if (!istObjekt(data)) throw ungueltig('Die Daten fehlen oder sind kein Objekt.');
  if (data.id !== clientId) throw ungueltig('Die ID in den Daten passt nicht zur Adresse.');
  return data;
}

const firmaId = (request) => request.konto.company.id;
const nutzerId = (request) => request.konto.user?.id ?? null;

function rechnungZeile(z) {
  return {
    clientId: z.client_id,
    number: z.number,
    status: z.status,
    issueDate: z.issue_date ?? null,
    customerName: z.customer_name,
    totalGrossCents: z.total_gross_cents === null ? null : Number(z.total_gross_cents),
    currency: z.currency,
    version: z.version,
    updatedAt: repo.iso(z.updated_at),
    finalizedAt: repo.iso(z.finalized_at),
    source: z.source,
  };
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool }} opts
 */
export async function datenPlugin(app, { pool }) {
  if (!pool) throw new Error('datenPlugin braucht opts.pool');
  const geschuetzt = { preHandler: requireKonto };

  // ---------- Nutzung ----------

  app.get('/api/nutzung', geschuetzt, async (request) => {
    const firma = await repo.firmaLesen(pool, firmaId(request));
    if (!firma) throw nichtGefunden();
    const { monat, von, bis } = berlinerMonat(new Date());
    const erstellt = await repo.erstelltImZeitraum(pool, firma.id, von, bis);
    const grenze = grenzeFuer(firma.plan);
    return { plan: firma.plan, monat, erstellt, grenze, verbleibend: grenze === null ? null : Math.max(0, grenze - erstellt) };
  });

  // ---------- Firma ----------

  app.get('/api/firma', geschuetzt, async (request) => {
    const firma = await repo.firmaLesen(pool, firmaId(request));
    if (!firma) throw nichtGefunden();
    return { name: firma.name, plan: firma.plan, settings: repo.jsonLesen(firma.settings), settingsVersion: firma.settings_version };
  });

  app.put('/api/firma/einstellungen', { ...geschuetzt, bodyLimit: LIMIT_EINSTELLUNGEN }, async (request) => {
    const body = request.body;
    if (!istObjekt(body) || !istObjekt(body.settings)) throw ungueltig('Die Einstellungen fehlen oder sind kein Objekt.');
    const version = versionAus(body, 0);
    if (version === undefined) throw ungueltig('Die Version fehlt.');
    const companyId = firmaId(request);
    return repo.inTransaktion(pool, async (conn) => {
      const ok = await repo.einstellungenSpeichern(conn, companyId, body.settings, version);
      const firma = await repo.firmaLesen(conn, companyId);
      if (!firma) throw nichtGefunden();
      if (!ok) throw konflikt({ settings: repo.jsonLesen(firma.settings), version: firma.settings_version });
      await repo.protokoll(conn, {
        companyId, userId: nutzerId(request), action: 'firma.einstellungen', entity: 'company', entityId: companyId,
        details: { version: firma.settings_version },
      });
      return { settingsVersion: firma.settings_version };
    });
  });

  // ---------- Kunden ----------

  app.get('/api/kunden', geschuetzt, async (request) => {
    const zeilen = await repo.kundenListe(pool, firmaId(request));
    return {
      kunden: zeilen.map((z) => ({ clientId: z.client_id, data: repo.jsonLesen(z.data), version: z.version, updatedAt: repo.iso(z.updated_at) })),
    };
  });

  app.put('/api/kunden/:clientId', { ...geschuetzt, bodyLimit: LIMIT_KUNDE }, async (request) => {
    const clientId = clientIdAus(request);
    const data = datenAus(request.body, clientId);
    const version = versionAus(request.body);
    const companyId = firmaId(request);
    const { name, email } = kundenSpalten(data);
    return repo.inTransaktion(pool, async (conn) => {
      const vorhanden = await repo.kundeLesen(conn, companyId, clientId, { sperren: true });
      const jetzt = new Date();
      const aktuell = () => ({ data: repo.jsonLesen(vorhanden.data), version: vorhanden.version });
      if (version === undefined) {
        if (vorhanden && !vorhanden.deleted_at) throw konflikt(aktuell());
        if (vorhanden) {
          // Gelöschter Kunde mit derselben ID: wiederbeleben
          await repo.kundeAendern(conn, { companyId, clientId, name, email, data, jetzt, version: vorhanden.version });
          return { clientId, version: vorhanden.version + 1 };
        }
        try {
          await repo.kundeAnlegen(conn, { id: ulid(), companyId, clientId, name, email, data, jetzt });
        } catch (err) {
          if (err?.code === 'ER_DUP_ENTRY') throw konflikt();
          throw err;
        }
        return { clientId, version: 1 };
      }
      if (!vorhanden || vorhanden.deleted_at) throw nichtGefunden();
      if (vorhanden.version !== version) throw konflikt(aktuell());
      await repo.kundeAendern(conn, { companyId, clientId, name, email, data, jetzt, version });
      return { clientId, version: version + 1 };
    });
  });

  app.delete('/api/kunden/:clientId', geschuetzt, async (request) => {
    const clientId = clientIdAus(request);
    const ok = await repo.kundeLoeschen(pool, firmaId(request), clientId);
    if (!ok) throw nichtGefunden();
    return { ok: true };
  });

  // ---------- Rechnungen ----------

  app.get('/api/rechnungen', geschuetzt, async (request) => {
    const zeilen = await repo.rechnungsListe(pool, firmaId(request));
    return { rechnungen: zeilen.map(rechnungZeile) };
  });

  app.get('/api/rechnungen/:clientId', geschuetzt, async (request) => {
    const clientId = clientIdAus(request);
    const z = await repo.rechnungLesen(pool, firmaId(request), clientId);
    if (!z || z.deleted_at) throw nichtGefunden();
    return { clientId, data: repo.jsonLesen(z.data), version: z.version, status: z.status, updatedAt: repo.iso(z.updated_at) };
  });

  app.put('/api/rechnungen/:clientId', { ...geschuetzt, bodyLimit: LIMIT_RECHNUNG }, async (request) => {
    const clientId = clientIdAus(request);
    const data = datenAus(request.body, clientId);
    const version = versionAus(request.body);
    if (!STATUS.includes(data.status)) throw ungueltig('Der Status muss "entwurf" oder "erstellt" sein.');
    const companyId = firmaId(request);
    const userId = nutzerId(request);
    const abschluss = data.status === 'erstellt';

    return repo.inTransaktion(pool, async (conn) => {
      // Beim Abschluss zuerst die Firma sperren: gleichzeitige Abschlüsse laufen nacheinander
      const firma = await repo.firmaLesen(conn, companyId, { sperren: abschluss });
      if (!firma) throw nichtGefunden();
      const vorhanden = await repo.rechnungLesen(conn, companyId, clientId, { sperren: true });
      const aktuell = () => ({ data: repo.jsonLesen(vorhanden.data), version: vorhanden.version });
      const lebt = vorhanden && !vorhanden.deleted_at;

      if (lebt && vorhanden.status === 'erstellt') throw gesperrt();
      if (version === undefined) {
        if (lebt) throw konflikt(aktuell());
      } else {
        if (!lebt) throw nichtGefunden();
        if (vorhanden.version !== version) throw konflikt(aktuell());
      }

      const jetzt = new Date();
      if (abschluss) {
        const grenze = grenzeFuer(firma.plan);
        if (grenze !== null) {
          const { von, bis } = berlinerMonat(jetzt);
          const erstellt = await repo.erstelltImZeitraum(conn, companyId, von, bis);
          if (erstellt >= grenze) {
            throw anfragefehler(402, 'free_limit',
              `Du hast diesen Monat schon ${grenze} Rechnungen erstellt. Mit Saldwell Plus erstellst du unbegrenzt viele Rechnungen.`,
              { grenze, erstellt, upgradeUrl: UPGRADE_URL });
          }
        }
      }

      const spalten = rechnungsSpalten(data, repo.jsonLesen(firma.settings));
      const finalizedAt = abschluss ? jetzt : null;
      let neueVersion;
      let id;
      if (vorhanden) {
        id = vorhanden.id;
        const ok = await repo.rechnungAendern(conn, {
          companyId, clientId, spalten, data, jetzt, finalizedAt, version: vorhanden.version,
        });
        if (!ok) throw konflikt();
        neueVersion = vorhanden.version + 1;
      } else {
        id = ulid();
        try {
          await repo.rechnungAnlegen(conn, { id, companyId, clientId, spalten, data, jetzt, finalizedAt, userId });
        } catch (err) {
          if (err?.code === 'ER_DUP_ENTRY') throw konflikt();
          throw err;
        }
        neueVersion = 1;
      }
      if (abschluss) {
        await repo.protokoll(conn, { companyId, userId, action: 'rechnung.erstellt', entity: 'invoice', entityId: id, details: { clientId } });
      }
      return { clientId, version: neueVersion, status: data.status };
    });
  });

  app.delete('/api/rechnungen/:clientId', geschuetzt, async (request) => {
    const clientId = clientIdAus(request);
    const companyId = firmaId(request);
    return repo.inTransaktion(pool, async (conn) => {
      const z = await repo.rechnungLesen(conn, companyId, clientId, { sperren: true });
      if (!z || z.deleted_at) throw nichtGefunden();
      if (z.status === 'erstellt') throw gesperrt();
      await repo.rechnungLoeschen(conn, companyId, clientId);
      await repo.protokoll(conn, {
        companyId, userId: nutzerId(request), action: 'rechnung.geloescht', entity: 'invoice', entityId: z.id, details: { clientId },
      });
      return { ok: true };
    });
  });
}
