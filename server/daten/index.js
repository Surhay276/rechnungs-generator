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
import { berlinerMonat, grenzeFuer, grenzenFuer, naechsterTarif } from './grenze.js';
import { auslagern, einsetzen, PFADE_EINSTELLUNGEN, PFADE_RECHNUNG } from './assets.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { CLIENT_ID_MUSTER, STATUS, istObjekt, rechnungsSpalten, kundenSpalten } from './spalten.js';
import * as repo from './repo.js';
import { festschreiben } from '../archiv/festschreiben.js';

export const UPGRADE_URL = 'https://saldwell.de/preise';
const MB = 1024 * 1024;
export const LIMIT_RECHNUNG = 1 * MB;
export const LIMIT_KUNDE = 1 * MB;
export const LIMIT_EINSTELLUNGEN = 3 * MB;
// Schreibzugriffe (PUT/DELETE) je Firma: 120 pro Minute reichen für das Speichern
// im Editor (alle paar Sekunden) und den Abgleich mehrerer Geräte.
export const SCHREIB_DROSSEL = Object.freeze({ limit: 120, fensterMs: 60_000 });

const TARIF_NAME = { free: 'Free', plus: 'Plus', pro: 'Pro' };

/** 402 bei erreichter Grenze, mit Hinweis auf den nächsten Tarif. */
function grenzeErreicht(code, plan, text, extra) {
  const naechster = naechsterTarif(plan);
  const zusatz = naechster
    ? ` Mit Saldwell ${TARIF_NAME[naechster]} geht mehr.`
    : ' Wenn du mehr brauchst, schreib uns an kontakt@saldwell.com.';
  return anfragefehler(402, code, text + zusatz, { plan, ...extra, upgradeUrl: UPGRADE_URL });
}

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
    return repo.inTransaktion(pool, async (conn) => {
      const settings = await auslagern(conn, companyId, body.settings, PFADE_EINSTELLUNGEN);
      const ok = await repo.einstellungenSpeichern(conn, companyId, settings, version);
      const firma = await repo.firmaLesen(conn, companyId);
      if (!firma) throw nichtGefunden();
      if (!ok) {
        const aktuell = await einsetzen(conn, companyId, repo.jsonLesen(firma.settings), PFADE_EINSTELLUNGEN);
        throw konflikt({ settings: aktuell, version: firma.settings_version });
      }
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

  app.put('/api/rechnungen/:clientId', { ...schreibend, bodyLimit: LIMIT_RECHNUNG }, async (request) => {
    const clientId = clientIdAus(request);
    const data = datenAus(request.body, clientId);
    const version = versionAus(request.body);
    if (!STATUS.includes(data.status)) throw ungueltig('Der Status muss "entwurf" oder "erstellt" sein.');
    const companyId = firmaId(request);
    const userId = nutzerId(request);
    const abschluss = data.status === 'erstellt';

    return repo.inTransaktion(pool, async (conn) => {
      // Beim Abschluss und bei neuen Rechnungen zuerst die Firma sperren: gleichzeitige
      // Anfragen laufen nacheinander, die Grenzen lassen sich nicht überlaufen
      const neu = version === undefined;
      const firma = await repo.firmaLesen(conn, companyId, { sperren: abschluss || neu });
      if (!firma) throw nichtGefunden();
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
        if (!lebt) throw nichtGefunden();
        if (vorhanden.version !== version) throw konflikt(await aktuell());
      }

      const jetzt = new Date();
      if (abschluss) {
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
      return { clientId, version: neueVersion, status: data.status };
    });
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
