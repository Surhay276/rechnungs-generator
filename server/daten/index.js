// Cloud-Daten (TP13): Einstellungen, Kunden und Rechnungen der Firma als JSON,
// mit optimistischer Sperre (version) und Grenzen je Tarif (abgeschlossene
// Rechnungen im Monat nach Berliner Zeit, offene Entwürfe, Kunden, siehe grenze.js).
// Schutz gegen Überflutung: Drosselung der Schreibzugriffe je Firma, Logos nur
// einmal je Firma gespeichert (assets.js), Größenlimits je Anfrage.
// Alle Routen nur angemeldet (requireKonto) und immer auf request.konto.company.id beschränkt.
// CSRF prüft das Konto-Plugin.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { berlinerMonat, grenzeFuer, grenzenFuer } from './grenze.js';
import { auslagern, einsetzen, PFADE_EINSTELLUNGEN, PFADE_RECHNUNG } from './assets.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { CLIENT_ID_MUSTER, STATUS, istObjekt, kundenSpalten } from './spalten.js';
import * as repo from './repo.js';
import { firmenNameAus } from '../einrichtung/schritte.js';
import { stammdatenGeaendert } from './stammdaten.js';
import {
  UPGRADE_URL, grenzeErreicht, konflikt, gesperrt, nichtGefunden, ungueltig, rechnungSpeichern, STATUS_UNGUELTIG,
} from './rechnung-speichern.js';
import { vorpruefung } from './vorpruefung.js';

export { UPGRADE_URL };
const MB = 1024 * 1024;
export const LIMIT_RECHNUNG = 1 * MB;
export const LIMIT_KUNDE = 1 * MB;
export const LIMIT_EINSTELLUNGEN = 3 * MB;
// Schreibzugriffe (PUT/DELETE) je Firma: 120 pro Minute reichen für das Speichern
// im Editor (alle paar Sekunden) und den Abgleich mehrerer Geräte.
export const SCHREIB_DROSSEL = Object.freeze({ limit: 120, fensterMs: 60_000 });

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
    kind: z.kind ?? 'invoice',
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
export async function datenPlugin(app, { pool, schreibDrossel = SCHREIB_DROSSEL }) {
  if (!pool) throw new Error('datenPlugin braucht opts.pool');
  const drossel = erstelleDrossel(schreibDrossel);
  /** preHandler für schreibende Routen: erst Konto, dann Drosselung je Firma. */
  async function schreibSchutz(request, reply) {
    await requireKonto(request);
    const schluessel = firmaId(request);
    if (!drossel.versuch(schluessel)) {
      reply.header('Retry-After', String(Math.max(1, drossel.wartezeit(schluessel))));
      throw anfragefehler(429, 'rate_limited', 'Du speicherst gerade sehr oft. Warte bitte einen Moment.');
    }
  }
  const geschuetzt = { preHandler: requireKonto };
  const schreibend = { preHandler: schreibSchutz };

  // ---------- Nutzung ----------

  app.get('/api/nutzung', geschuetzt, async (request) => {
    const firma = await repo.firmaLesen(pool, firmaId(request));
    if (!firma) throw nichtGefunden();
    const { monat, von, bis } = berlinerMonat(new Date());
    const erstellt = await repo.erstelltImZeitraum(pool, firma.id, von, bis);
    const grenze = grenzeFuer(firma.plan);
    const g = grenzenFuer(firma.plan);
    const [entwuerfe, kunden] = await Promise.all([repo.entwuerfeAnzahl(pool, firma.id), repo.kundenAnzahl(pool, firma.id)]);
    return {
      plan: firma.plan, monat, erstellt, grenze, verbleibend: Math.max(0, grenze - erstellt),
      entwuerfe: { anzahl: entwuerfe, grenze: g.entwuerfe },
      kunden: { anzahl: kunden, grenze: g.kunden },
    };
  });

  // ---------- Firma ----------

  app.get('/api/firma', geschuetzt, async (request) => {
    const firma = await repo.firmaLesen(pool, firmaId(request));
    if (!firma) throw nichtGefunden();
    const settings = await einsetzen(pool, firma.id, repo.jsonLesen(firma.settings), PFADE_EINSTELLUNGEN);
    return { name: firma.name, plan: firma.plan, settings, settingsVersion: firma.settings_version };
  });

  app.put('/api/firma/einstellungen', { ...schreibend, bodyLimit: LIMIT_EINSTELLUNGEN }, async (request) => {
    const body = request.body;
    if (!istObjekt(body) || !istObjekt(body.settings)) throw ungueltig('Die Einstellungen fehlen oder sind kein Objekt.');
    const version = versionAus(body, 0);
    if (version === undefined) throw ungueltig('Die Version fehlt.');
    const companyId = firmaId(request);
    const inhaber = request.konto.company.role === 'owner';
    return repo.inTransaktion(pool, async (conn) => {
      if (!inhaber) {
        // Stammdaten (Name, Anschrift, Steuernummer, IBAN, Kleinunternehmer) ändert nur der Inhaber.
        // Bei veraltetem Stand (andere Version) antwortet unten der Konflikt mit dem aktuellen Stand.
        const vorher = await repo.firmaLesen(conn, companyId, { sperren: true });
        if (vorher && vorher.settings_version === version
          && stammdatenGeaendert(repo.jsonLesen(vorher.settings), body.settings)) {
          throw anfragefehler(403, 'owner_only', 'Die Firmendaten kann nur der Inhaber ändern.');
        }
      }
      const settings = await auslagern(conn, companyId, body.settings, PFADE_EINSTELLUNGEN);
      const ok = await repo.einstellungenSpeichern(conn, companyId, settings, version);
      const firma = await repo.firmaLesen(conn, companyId);
      if (!firma) throw nichtGefunden();
      if (!ok) {
        const aktuell = await einsetzen(conn, companyId, repo.jsonLesen(firma.settings), PFADE_EINSTELLUNGEN);
        throw konflikt({ settings: aktuell, version: firma.settings_version });
      }
      // Firmenname aus den Einstellungen auch in companies.name (Übersicht, Firmenwahl);
      // sonst bliebe dort der Name aus der Registrierung (oft der Teil vor dem @)
      const name = firmenNameAus(body.settings);
      if (name && name !== firma.name) await repo.firmenNameSetzen(conn, companyId, name);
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

  app.put('/api/kunden/:clientId', { ...schreibend, bodyLimit: LIMIT_KUNDE }, async (request) => {
    const clientId = clientIdAus(request);
    const data = datenAus(request.body, clientId);
    const version = versionAus(request.body);
    const companyId = firmaId(request);
    const { name, email } = kundenSpalten(data);
    return repo.inTransaktion(pool, async (conn) => {
      // Neuer Kunde: zuerst die Firma sperren (gleiche Reihenfolge wie bei Rechnungen),
      // damit gleichzeitige Anfragen die Kundengrenze nicht überlaufen
      const firmaGesperrt = version === undefined ? await repo.firmaLesen(conn, companyId, { sperren: true }) : null;
      const vorhanden = await repo.kundeLesen(conn, companyId, clientId, { sperren: true });
      const jetzt = new Date();
      const aktuell = () => ({ data: repo.jsonLesen(vorhanden.data), version: vorhanden.version });
      if (version === undefined) {
        if (vorhanden && !vorhanden.deleted_at) throw konflikt(aktuell());
        // Neuer (oder wiederbelebter) Kunde: Grenze des Tarifs prüfen
        const firma = firmaGesperrt;
        const g = grenzenFuer(firma?.plan);
        const anzahl = await repo.kundenAnzahl(conn, companyId);
        if (anzahl >= g.kunden) {
          throw grenzeErreicht('customer_limit', firma?.plan ?? 'free',
            `Du hast schon ${g.kunden} Kunden gespeichert.`, { grenze: g.kunden, anzahl });
        }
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

  app.delete('/api/kunden/:clientId', schreibend, async (request) => {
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
    const data = await einsetzen(pool, firmaId(request), repo.jsonLesen(z.data), PFADE_RECHNUNG);
    return { clientId, data, version: z.version, status: z.status, updatedAt: repo.iso(z.updated_at) };
  });

  // Vor dem Abschluss im Editor (Cloud-Brücke): Monatsgrenze, Nummer frei, Storno-Bezug. Nur lesend,
  // darum ohne Schreibdrossel; der Abschluss selbst prüft alles noch einmal (server/daten/vorpruefung.js).
  app.post('/api/rechnungen/vorpruefung', { ...geschuetzt, bodyLimit: 16 * 1024 }, async (request) => {
    const body = request.body;
    if (!istObjekt(body)) throw ungueltig('Die Anfrage muss ein JSON-Objekt sein.');
    const clientId = body.id;
    if (typeof clientId !== 'string' || !CLIENT_ID_MUSTER.test(clientId)) {
      throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
    }
    const text = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
    const ergebnis = await vorpruefung(pool, {
      companyId: firmaId(request),
      clientId,
      nummer: text(body.nummer),
      kind: body.kind === 'storno' ? 'storno' : 'invoice',
      referenz: text(body.referenz),
      jetzt: new Date(),
    });
    if (!ergebnis) throw nichtGefunden();
    return ergebnis;
  });

  app.put('/api/rechnungen/:clientId', { ...schreibend, bodyLimit: LIMIT_RECHNUNG }, async (request) => {
    const clientId = clientIdAus(request);
    const data = datenAus(request.body, clientId);
    const version = versionAus(request.body);
    if (!STATUS.includes(data.status)) throw ungueltig(STATUS_UNGUELTIG);
    const companyId = firmaId(request);
    const userId = nutzerId(request);
    // Sperren, Grenzen, Speichern und Festschreibung: server/daten/rechnung-speichern.js
    const ergebnis = await repo.inTransaktion(pool, (conn) => rechnungSpeichern(conn, {
      companyId, userId, clientId, data, version, jetzt: new Date(),
    }));
    return { clientId: ergebnis.clientId, version: ergebnis.version, status: ergebnis.status };
  });

  app.delete('/api/rechnungen/:clientId', schreibend, async (request) => {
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
