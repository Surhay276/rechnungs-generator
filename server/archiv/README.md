# GoBD-Archiv (Phase E: TP15, TP16)

Schema: `server/db/migrations/004_archiv.sql` (bitte lesen, nicht ändern).
Alle Funktionen bekommen `conn` (mysql2-Pool oder Verbindung in einer Transaktion,
siehe `repo.inTransaktion` in `server/daten/repo.js`). Jede Abfrage ist auf `company_id` beschränkt.
IDs per `ulid()` aus `server/lib/ids.js`, Fehler per `anfragefehler(status, code, meldung, extra)`
aus `server/lib/fehler.js`. Zeiten als `Date` (UTC). Texte für Nutzer: Deutsch, Du-Form, keine Gedankenstriche.

## Module und Schnittstellen

### kanonisch.js
- `kanonischesJson(wert) → string`: JSON mit rekursiv sortierten Schlüsseln, ohne Leerzeichen.
  `undefined` in Objekten fällt weg (wie JSON.stringify). BigInt → Fehler.
- `sha256Hex(bytes|string) → string` (64 Zeichen, klein).
- `gleicherInhalt(a, b) → boolean`: kanonisch gleich.

### kette.js (Änderungsprotokoll, Tabelle archive_log)
- `eintragHash({ prev, seq, createdAt, userId, action, invoiceId, details }) → string`
  details ist der gespeicherte Text (oder null). Feste Reihenfolge, Trenner `\n`, null als leerer Text,
  createdAt als ISO-Text mit Millisekunden.
- `async anhaengen(conn, { companyId, userId, action, invoiceId = null, details = null, jetzt = new Date() }) → { seq, sha256 }`
  sperrt die Firmenzeile (`SELECT id FROM companies WHERE id = ? FOR UPDATE`), liest den letzten Eintrag, hängt an.
  `details` (Objekt) wird mit `kanonischesJson` als Text gespeichert. Erster Eintrag: prev = 64 × '0'.
- `async pruefen(conn, companyId) → { ok, eintraege, fehler: [{ seq, grund }] }` rechnet die Kette nach.
- `async liste(conn, companyId, { limit, vorSeq }) → Einträge` (neueste zuerst, details geparst).

### nummernkreis.js
- `serieAus(nummer, numberFormat, isoDatum) → { serie, seq } | null`
  numberFormat aus den Firmeneinstellungen (`settings.numberFormat`, Standard aus `shared/numbering.js`).
  serie = Muster mit eingesetztem Jahr/Monat und `{NR}` stehen gelassen, z. B. `RE-2026-{NR}`.
  Passt die Nummer nicht zum Muster: null (freie Nummer, z. B. aus Import).
- `async buchen(conn, { companyId, nummer, numberFormat, isoDatum, jetzt }) → { serie, seq, erwartet, luecken: number[] } | null`
  aktualisiert number_series (last_seq = max). `luecken` = übersprungene Nummern zwischen bisherigem last_seq und seq.
- `async luecken(conn, companyId) → [{ serie, fehlend: [{ seq, nummer, begruendung|null }] }]`
  rechnet aus allen festgeschriebenen Rechnungen (final_number) je Serie die fehlenden Nummern 1..max.
- `async begruenden(conn, { companyId, userId, serie, seq, grund, jetzt })` legt number_gap_notes an
  (einmalig, 409 bei vorhandener Begründung) und protokolliert über `kette.anhaengen` (action 'nummernkreis.begruendet').
- `async naechsteNummer(conn, { companyId, numberFormat, isoDatum }) → string` Vorschlag (höchste aus number_series und
  festgeschriebenen Rechnungen + 1), ohne zu reservieren.

### festschreiben.js
- `async festschreiben(conn, { companyId, userId, invoiceId, data, settings, jetzt }) → { sha256, nummer, nummernkreis }`
  Läuft in der Abschluss-Transaktion direkt nach dem Speichern der Zeile mit status 'erstellt'.
  1. Bytes = UTF-8 von `kanonischesJson(data)`; sha256.
  2. `UPDATE invoices SET final_number = ?, content_sha256 = ? WHERE id = ? AND company_id = ? AND status = 'erstellt' AND content_sha256 IS NULL`
     ER_DUP_ENTRY auf uq_invoices_final_number → `anfragefehler(409, 'number_taken', …)`. Leere Nummer → 400 'number_missing'.
  3. invoice_documents: kind 'json', filename `<nummer>.json` (Dateiname bereinigt), mime 'application/json'.
  4. `nummernkreis.buchen(...)`; `kette.anhaengen` action 'rechnung.festgeschrieben' details { nummer, sha256, serie, seq };
     bei Lücken zusätzlich 'nummernkreis.luecke' details { serie, fehlend }.
- `async nachholen(conn, companyId) → Anzahl` für Rechnungen mit status 'erstellt' und content_sha256 NULL (vor Phase E abgeschlossen).
- `async pruefen(conn, companyId) → { ok, rechnungen, dokumente, kette, fehler: [{ art, clientId?, nummer?, grund }] }`
  Für jedes Dokument SHA-256 der Bytes = gespeicherte sha256; für jede Rechnung json-Original = content_sha256
  und kanonisch gleich mit invoices.data; status noch 'erstellt'; dazu `kette.pruefen`.

### schutz.js (Datenbank-Trigger, wo erlaubt)
- `async schutzEinrichten(pool, { log }) → { aktiv: boolean, grund?: string }`
  legt per `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER` an:
  invoices BEFORE UPDATE (abgeschlossen + content_sha256 gesetzt: data, number, final_number, status, content_sha256,
  finalized_at, issue_date, total_gross_cents dürfen sich nicht ändern), invoices BEFORE DELETE (abgeschlossene),
  invoice_documents und archive_log BEFORE UPDATE und BEFORE DELETE. SIGNAL SQLSTATE '45000'.
  Ausnahme nur mit Sitzungsvariable `@saldwell_aufbewahrung_abgelaufen = 1` (Löschen nach Ablauf der 8 Jahre, Tests).
  Fehlt das Recht (Shared Hosting), Warnung loggen und `{ aktiv: false }`; die App läuft weiter.

### dateien.js (Originale PDF und XML)
- `async dateiAblegen(conn, { companyId, userId, clientId, art: 'pdf'|'xml', bytes: Buffer, sha256, dateiname, jetzt })`
  nur bei abgeschlossener Rechnung (sonst 409 'not_finalized'); Prüfsumme muss passen (400 'checksum_mismatch');
  PDF muss mit `%PDF-` beginnen, XML mit `<?xml` oder `<`; schon vorhanden mit gleicher Prüfsumme → ok (idempotent),
  mit anderer → 409 'already_archived'. Protokoll 'dokument.abgelegt'.
- `async dateiLesen(conn, { companyId, clientId, art }) → { bytes, dateiname, mime, sha256 } | null`

### export.js und zip.js
- zip.js: `zipErstellen([{ name, bytes, datum }]) → Buffer` ohne Abhängigkeiten (zlib.deflateRawSync, CRC32 per
  zlib.crc32 oder eigener Tabelle). Deterministisch: gleiche Eingabe gibt gleiche Bytes. UTF-8-Namen (Flag 0x0800).
- export.js: `async exportZip(conn, { companyId, lang, jetzt }) → { bytes, dateiname }` mit
  `rechnungen/<nummer>.json|pdf|xml` (Original-Bytes), `rechnungen.csv`, `protokoll.csv`, `pruefsummen.sha256`
  (Format von sha256sum), `nummernkreis-luecken.csv`, `verfahrensdokumentation.html`, `LIESMICH.txt`.
  `rechnungenCsv(zeilen)`, `protokollCsv(eintraege)`: Trenner `;`, UTF-8 mit BOM, Zeilenende CRLF, Beträge mit Komma.

### verfahrensdoku.js
- `verfahrensdokuHtml({ firma: { name, ... }, lang: 'de'|'en'|'tr', stand: Date, schutzAktiv }) → string`
  vollständiges, statisches HTML (kein Skript, Stil im `<style>`), druckbar. Muster nach GoBD Rz. 151 ff.

### index.js (Fastify-Plugin `archivPlugin(app, { pool })`)
Alle Routen nur angemeldet (`requireKonto` aus `server/auth/guard.js`), Firma = `request.konto.company.id`.
- `GET  /api/archiv` Liste der abgeschlossenen Rechnungen mit Nummer, Datum, Kunde, Brutto, sha256, Dokumente (art, size, sha256).
- `GET  /api/archiv/pruefung` Ergebnis von `festschreiben.pruefen` (ruft vorher `nachholen`).
- `GET  /api/archiv/protokoll?vor=<seq>` Protokoll seitenweise.
- `GET  /api/archiv/luecken`, `POST /api/archiv/luecken` { serie, seq, grund }.
- `GET  /api/nummern/naechste?datum=YYYY-MM-DD`.
- `PUT  /api/archiv/:clientId/dateien/:art` Rohdaten (application/pdf bzw. application/xml), Kopf `x-sha256`, `x-dateiname`.
- `GET  /api/archiv/:clientId/dateien/:art` Download byte-gleich (Content-Disposition attachment).
- `GET  /api/archiv/export.zip?lang=de`, `GET /api/archiv/rechnungen.csv`, `GET /api/archiv/protokoll.csv`,
  `GET  /api/archiv/verfahrensdokumentation?lang=de` (HTML als Download).

## Stand nach der Umsetzung (Ergänzungen zum Vertrag)
- Eingebunden: `festschreiben()` läuft im Abschluss-Pfad von `PUT /api/rechnungen` (server/daten/index.js),
  `archivPlugin` in server/app.js, `schutzEinrichten()` beim Start in server/index.js.
- Trigger sperren zusätzlich `deleted_at` festgeschriebener Rechnungen.
- Rechnungen von vor Phase E schreibt `nachholen()` beim Öffnen des Archivs fest.
- Die Cloud-Brücke (konto/js/cloud-bruecke.js) lädt PDF/XML-Originale aus der IndexedDB der Gratis-App
  alle 30 Sekunden hoch (konto/js/originale-upload.js), nur für Rechnungen, die der Server als abgeschlossen kennt.
- DB-Tests räumen mit `server/test/archiv-aufraeumen.js` auf (Sitzungsvariable gegen die Trigger).
- Export: Bei 'en'/'tr' sind Datei- und Ordnernamen im ZIP übersetzt; CSV mit Formelschutz (führendes `'`).
