# Plus-Funktionen (Phase F: TP17, TP18, TP19)

Vertrag für alle Teile von Phase F. Schema: `server/db/migrations/005_plus.sql` (lesen, nicht ändern;
fehlt etwas, neue Migration `006_…` nur nach Absprache). Konventionen wie in `server/archiv/README.md`:
jede Abfrage auf `company_id` beschränkt, IDs per `ulid()`, Fehler per `anfragefehler(status, code, meldung, extra)`,
Transaktionen per `inTransaktion` aus `server/daten/repo.js`, Zeiten als `Date` (UTC), Kalendertage nach
Berliner Zeit (`server/daten/grenze.js`). Texte für Nutzer: Deutsch, Du-Form, keine Gedankenstriche.
Geld nur in Cent (ganze Zahlen). Gratis-App (`web/`, `shared/`) bleibt byte-gleich: dort nichts ändern.

## Gemeinsame Bausteine (fertig)

- `server/plus/tarif.js`: `pruefeFunktion(plan, 'versand'|'zahlstatus'|'erinnerungen'|'angebote'|'serien')`
  wirft 402 `plan_required`. Ohne `TARIFE_DURCHSETZEN=1` ist alles offen; Tarif und Abo: `server/abo/README.md`.
  `FREE_VERSAND_MONAT` = 3. `funktionenFuer(plan)` für die Oberfläche.
- `server/plus/zeitplan.js`: `erstelleZeitplan({ pool, jobs: [{ name, lauf(pool, { jetzt, log }) }] })`.
  Jobs müssen idempotent sein. Verdrahtung in `server/index.js` und `server/app.js` macht die Integration.
- `server/mail/index.js`: `mailer.send({ to, subject, text, html?, cc?, replyTo?, fromName?, attachments? })`,
  attachments = `[{ filename, content: Buffer, contentType }]`. Tests: `createMemoryMailer()` (outbox).
- Firma: `companies.plan`, `companies.settings` (JSON der Gratis-App, u. a. `company.email`, `company.name`),
  `companies.plus_settings` (JSON, nur Phase F).

## Module und Zuständigkeit

| Ordner | Inhalt | Plugin / Export |
|---|---|---|
| `server/ampel/` | Prüf-Ampel (TP17) | `ampel(data, settings, { sprache }) → Ergebnis`, `ampelPlugin(app, { pool })` |
| `server/versand/` | Rechnung per E-Mail (TP17) | `versandPlugin(app, { pool, mailer, ampel })`, `versendeRechnung(pool, mailer, opts)`, `rechnungsDateien(data, settings)` |
| `server/zahlung/` | Zahlstatus und Erinnerungen (TP18) | `zahlungPlugin(app, { pool, mailer })`, Job `erinnerungenLauf(pool, { jetzt, log, mailer })` |
| `server/angebote/` | Angebote (TP19) | `angebotePlugin(app, { pool, mailer })` |
| `server/serien/` | Wiederkehrende Rechnungen (TP19) | `serienPlugin(app, { pool, versenden })`, Job `serienLauf(pool, { jetzt, log, versenden })` |
| `konto/rechnungen.html` | Oberfläche Rechnungen: Ampel, Versand, Zahlstatus, Erinnerungen | |
| `konto/angebote.html`, `konto/serien.html` | Oberfläche Angebote und Serien, Knöpfe im Editor (Cloud-Brücke) | |

### Prüf-Ampel (`server/ampel/`)
Ergebnis: `{ stufe: 'gruen'|'gelb'|'rot', titel, punkte: [{ stufe: 'rot'|'gelb', feld, titel, erklaerung, regel|null }] }`.
rot = Pflichtangabe fehlt oder E-Rechnung wäre ungültig (Versand gesperrt), gelb = Hinweis, gruen = alles gut.
Routen: `GET /api/ampel/rechnung/:clientId` (gespeicherte Rechnung), `POST /api/ampel` mit `{ data, settings? }`
(ungespeicherter Stand aus dem Editor; ohne settings gelten die Firmeneinstellungen).

### Versand (`server/versand/`)
- `rechnungsDateien(data, settings) → Promise<{ pdf: Buffer, xml: Buffer, pdfName, xmlName }>`: ZUGFeRD-PDF
  (PDF/A-3 mit eingebetteter XML) und XRechnung, mit `shared/` erzeugt, identisch zur App.
- `versendeRechnung(pool, mailer, { companyId, userId, clientId, an, cc, betreff, nachricht, sprache, anhang: 'pdf'|'xml'|'beide', automatisch, ampel })`
  → `{ id, status: 'gesendet' }`. Nur abgeschlossene Rechnungen (409 `not_finalized`), Ampel rot → 422 `ampel_rot`.
  Schreibt `mail_sends`, setzt `invoices.sent_at` beim ersten Mal, legt PDF/XML als Original im Archiv ab
  (`server/archiv/dateien.js`, falls noch nicht da) und protokolliert `rechnung.versendet` (`server/archiv/kette.js`).
- Routen: `POST /api/versand/rechnung/:clientId`, `GET /api/versand/rechnung/:clientId` (Verlauf),
  `GET /api/versand/vorlage/:clientId` (Vorschlag für Empfänger, Betreff und Text).

### Nachrichtenvorlagen (`server/versand/nachrichtenvorlagen.js`)
Gespeicherte Betreffs und Texte für den Rechnungsversand (wie Qonto). Schema: `008_nachrichtenvorlagen.sql`
(`message_templates`, je Firma, Name je Firma eindeutig ohne Groß und Klein). Plugin `nachrichtenvorlagenPlugin(app, { pool })`,
registriert direkt nach dem Versand. Alle Routen: `requireKonto`, `pruefeFunktion(plan, 'versand')`, aktive Firma;
schreibend zusätzlich `requireSchreiben` (Steuerberater 403 `read_only`, auch über den Rollen-Hook) und Drossel 60/Minute.
- `GET /api/versand/vorlagen` → `{ vorlagen: [{ id, name, betreff, nachricht, angelegtAm, aktualisiertAm }], max: 20 }` (nach Name).
- `POST /api/versand/vorlagen` `{ name, betreff?, nachricht? }` → 201 `{ vorlage }`. Name 1 bis 60 Zeichen, Betreff bis 200
  (ohne Zeilenumbrüche), Nachricht bis 5000; Betreff oder Nachricht muss da sein (400 `empty_template`).
  Mehr als 20 → 409 `limit_reached` (`{ grenze, anzahl }`), Name schon da → 409 `name_taken`.
- `PUT /api/versand/vorlagen/:id` (nur gesetzte Felder) → `{ vorlage }`; `DELETE /api/versand/vorlagen/:id` → `{ ok: true }`.
  Fremde oder unbekannte ID → 404 `not_found`.
- Platzhalter `{nummer}`, `{kunde}`, `{betrag}`, `{faellig}`, `{firma}` bleiben gespeichert; ersetzt werden sie im Browser
  (`konto/js/nachrichtenvorlagen-logik.js`: `einsetzen`, beim Speichern `zuPlatzhaltern` für exakt vorkommende Werte).
- Oberfläche: `konto/js/nachrichtenvorlagen.js` mit `bindeVorlagen(platz, { betreff, nachricht, werte })` (hängt
  `konto/css/nachrichtenvorlagen.css` selbst ein). Datenexport (DSGVO) enthält `nachrichtenvorlagen`.

### Zahlstatus und Erinnerungen (`server/zahlung/`)
- Routen: `GET /api/zahlstatus` (alle abgeschlossenen Rechnungen mit Fälligkeit, bezahlt, offen, überfällig, Erinnerungen, Versand),
  `POST /api/zahlstatus/:clientId/zahlungen`, `DELETE /api/zahlstatus/:clientId/zahlungen/:id`,
  `POST /api/zahlstatus/:clientId/bezahlt` (Rest auf einmal), `PUT /api/zahlstatus/:clientId/erinnerungen` (`{ pausiert }`),
  `POST /api/zahlstatus/:clientId/erinnerung` (jetzt eine schicken), `GET|PUT /api/erinnerungen/einstellungen`.
- Job `erinnerungenLauf`: schickt für überfällige, offene, versendete Rechnungen eine freundliche Erinnerung nach den
  Firmeneinstellungen; höchstens eine je Rechnung und Tag; protokolliert in `mail_sends` (automatic = 1).
- Storniert: Gibt es in der Firma eine abgeschlossene, nicht gelöschte Stornorechnung mit `reference.number` = Nummer
  der Rechnung (`server/zahlung/storno.js`), hat die Rechnung `zahlstatus: 'storniert'`, `offenCents` 0, keine nächste
  Erinnerung und zählt nicht in `summen`. Erinnerungen und neue Zahlungen dazu: 409 `invoice_cancelled`.
  Eine Stornorechnung im Entwurf storniert noch nicht.

### Angebote (`server/angebote/`)
- Routen: `GET /api/angebote`, `GET|PUT|DELETE /api/angebote/:clientId`, `POST /api/angebote/:clientId/status`,
  `GET /api/angebote/:clientId/pdf`, `POST /api/angebote/:clientId/versand`,
  `POST /api/angebote/:clientId/umwandeln` → neuer Rechnungsentwurf in `invoices` (Antwort `{ invoiceClientId }`), Angebot `umgewandelt`.

### Wiederkehrende Rechnungen (`server/serien/`)
- Routen: `GET /api/serien`, `POST /api/serien`, `GET|PUT|DELETE /api/serien/:id`, `POST /api/serien/:id/jetzt`.
- Job `serienLauf`: für jede fällige Serie (next_date ≤ heute in Berlin) genau eine Rechnung je Termin
  (`recurring_runs`), mode `entwurf` | `abschliessen` | `senden` (senden über das übergebene `versenden`).
- Gemeinsame Logik zum Speichern und Abschließen einer Rechnung: `server/daten/rechnung-speichern.js`
  (aus der PUT-Route in `server/daten/index.js` herausgelöst, gleiche Grenzen und Festschreibung).

## Verdrahtung und Betrieb

- `server/app.js` registriert alle Plugins im DB-Block; `plusVersenden(pool, mailer)` bindet den Versand (mit Ampel) für Serien.
- `server/index.js` baut den Zeitplan mit den Jobs `serien` und `erinnerungen` (alle 15 Minuten, dazu nach Anfragen).
  `ZEITPLAN_AUS=1` schaltet ihn ab. Von außen: `POST /api/intern/zeitplan` mit `Authorization: Bearer <ZEITPLAN_TOKEN>`
  (mindestens 32 Zeichen, sonst ist die Route aus und antwortet 404). Die Route ist von der CSRF-Prüfung ausgenommen.
- Abschluss einer Rechnung läuft jetzt über `server/daten/rechnung-speichern.js` (Route, Angebote, Serien).
