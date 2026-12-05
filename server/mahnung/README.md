# Mahnungen (Phase G, Teil 4)

Vertrag: `server/pro/README.md`, Abschnitt „4 Mahnungen“. Schema: `server/db/migrations/006_pro.sql`
(`dunning_notices`, `invoices.dunning_level`, `last_dunning_at`, `dunning_paused`, `mail_sends.kind = 'mahnung'`).

| Datei | Inhalt |
|---|---|
| `zinsen.js` | rein: Basiszinssatz-Tabelle, Verzugszinsen (BigInt), Kundenart, Verzugsbeginn |
| `stufen.js` | rein: Einstellungen, Termin der nächsten Stufe, Beträge einer Mahnung |
| `vorlagen.js` | Texte DE/EN/TR für Mail (Sie-Ton) und PDF |
| `pdf.js` | Mahnung als PDF (Briefform, `shared/pdf.js`) |
| `kern.js` | Datenbank, Versand, Job `mahnungenLauf` |
| `index.js` | `mahnungPlugin(app, { pool, mailer })`, Exporte `mahnungenLauf`, `mahnungenJob` |

## Integration (macht die Integration, nicht dieser Teil)

```js
// server/app.js, im DB-Block neben zahlungPlugin:
import { mahnungPlugin } from './mahnung/index.js';
await app.register(mahnungPlugin, { pool, mailer });

// server/index.js, im Zeitplan nach dem Job 'erinnerungen':
import { mahnungenJob } from './mahnung/index.js';
jobs: [..., erinnerungenJob(mailer), mahnungenJob(mailer)]
// oder direkt: { name: 'mahnungen', lauf: (pool, ctx) => mahnungenLauf(pool, { ...ctx, mailer }) }
```

Reihenfolge im Zeitplan: `erinnerungen` vor `mahnungen`. Beide sind idempotent.

## Rechtliche Annahmen

- Verzugszinsen § 288 BGB: Verbraucher Basiszinssatz + 5, Geschäftskunden + 9 Prozentpunkte, je Halbjahr der
  gültige Basiszinssatz (§ 247 BGB, Tabelle in `zinsen.js`, Quelle Bundesbank, **halbjährlich zum 1.1. und 1.7.
  nachtragen**). Fehlt ein Halbjahr, gilt der letzte Wert und `satzFehlt` ist `true`.
- Taggenau, Tagesbasis 365 (auch in Schaltjahren), beide Randtage zählen. Kaufmännisch auf Cent gerundet je
  Zinsabschnitt (gleicher Satz), Summe = Zinsbetrag. Keine Zinseszinsen (§ 289 BGB).
- Verzugsbeginn: Geschäftskunden ab dem Tag nach der Fälligkeit (§ 286 Abs. 2 BGB). Verbraucher vorsichtig erst ab
  dem Tag nach der ersten Mahnung (§ 286 Abs. 1 BGB); Stufe 1 hat bei Verbrauchern also keine Zinsen.
- Teilzahlungen mindern den offenen Betrag ab ihrem Zahlungstag.
- Pauschale 40 € (§ 288 Abs. 5 BGB) nur bei Geschäftskunden. Mahngebühren (Standard 0, nur tatsächliche Kosten
  zulässig) werden darauf angerechnet: angesetzt wird nur, was über 40 € hinausgeht.
- Geschäftskunde: USt-IdNr. des Kunden, öffentlicher Auftraggeber, Leitweg-ID, Reverse-Charge oder igL in einer
  Position, Rechtsform im Namen (GmbH, AG, UG, KG, e.K., e.V., Ltd. …). Sonst Verbraucher. Überschreiben mit
  `kundenart` in den Einstellungen.

## Stufen

- Stufe 1 erst, wenn die Zahlungserinnerungen durch sind (`reminder_count ≥ erinnerungen.maxAnzahl` oder
  Erinnerungen aus) und `stufen[0].tage` nach der letzten Erinnerung (bzw. der Fälligkeit) vergangen sind.
- Stufe 2 und 3: `stufen[1].tage` bzw. `stufen[2].tage` nach der vorigen Mahnung. Höchstens 3 Stufen
  („1. Mahnung“, „2. Mahnung“, „Letzte Mahnung“). Zahlbar bis = Tag der Mahnung + `zahlungszielTage`.
- Nach der ersten Mahnung laufen keine automatischen Erinnerungen mehr (`server/zahlung/erinnerung.js`).
- Job `mahnungenLauf`: nur Firmen mit `mahnungen.aktiv` und Tarif `mahnungen`, nur abgeschlossene, offene,
  überfällige, über Saldwell versendete (`sent_at`) Rechnungen, nicht pausiert, Stufe < 3. Höchstens eine Mahnung
  je Rechnung und Berliner Tag (bedingtes UPDATE als Sperre wie bei `erinnerungenLauf`). Fehler beim Versand nehmen
  die Stufe zurück und stehen in `mail_sends` (status `fehler`).
- Jede Mahnung: Mail mit zwei Anhängen (Mahnung als PDF, Rechnungs-PDF aus dem Archiv oder neu erzeugt), Zeile in
  `dunning_notices`, `mail_sends` (kind `mahnung`), Protokoll `mahnung.versendet` (mit allen Beträgen, daraus wird
  das PDF später gleich wieder gesetzt).

## Routen und Antworten

Alle Routen: angemeldet (401), Tarif `mahnungen` (402 `plan_required`, außer Einstellungen lesen).
Schreibende Routen (PUT, POST) für Rolle `accountant`: 403 `read_only`. Fehler wie überall:
`{ error, status, code }`. Beträge in Cent (Zahl), Daten als `YYYY-MM-DD`, Zeitpunkte als ISO-Text,
Zinssätze in Basispunkten (`1052` = 10,52 %).

### `GET /api/mahnungen/einstellungen`, `PUT /api/mahnungen/einstellungen`

PUT nimmt `{ mahnungen: {...} }` oder die Felder direkt, nur bekannte Felder, Rest bleibt. 400 `invalid_data`
mit Meldung bei ungültigen Werten. Einschalten (`aktiv: true`) prüft den Tarif.

```json
{
  "mahnungen": {
    "aktiv": false,
    "stufen": [{ "tage": 7, "gebuehrCents": 0 }, { "tage": 14, "gebuehrCents": 0 }, { "tage": 14, "gebuehrCents": 0 }],
    "zinsen": true,
    "pauschale": true,
    "zahlungszielTage": 7,
    "sprache": null,
    "kopieAnMich": false,
    "kundenart": "auto"
  },
  "funktionen": { "versand": true, "zahlstatus": true, "erinnerungen": true, "mahnungen": true, "...": true }
}
```

Grenzen: `stufen` genau 3, `tage` 1 bis 90, `gebuehrCents` 0 bis 2500, `zahlungszielTage` 1 bis 30,
`sprache` `de` | `en` | `tr` | `null` (automatisch: Sprache des Rechnungsversands, sonst nach Land),
`kundenart` `auto` | `verbraucher` | `unternehmen`.

### `GET /api/mahnungen`

Offene, überfällige, abgeschlossene Rechnungen (ohne Storno), älteste Fälligkeit zuerst.

```json
{
  "rechnungen": [{
    "clientId": "…", "number": "RE-2026-0001", "customerName": "Kunde AG", "currency": "EUR",
    "dueDate": "2026-11-20", "tageUeberfaellig": 14, "offenCents": 11900,
    "mahnstufe": 0, "letzteMahnung": null, "pausiert": false, "gesendet": true, "geschaeftskunde": true,
    "naechste": {
      "stufe": 1, "ab": "2026-12-07", "grund": "ok", "faelligHeute": false,
      "zinsen": 48, "pauschale": 4000, "gebuehr": 0, "summe": 15948
    }
  }],
  "einstellungen": { "aktiv": true, "...": "wie oben" }
}
```

`naechste` ist `null` nach der letzten Stufe. `naechste.ab` ist der Tag, ab dem der Job mahnt (nie vor heute),
`null` wenn `grund` nicht `ok` ist. `grund`: `ok` | `erinnerungen_laufen` | `keine_faelligkeit`.
`zinsen` und `summe` gelten für heute.

### `GET /api/mahnungen/:clientId`

```json
{
  "clientId": "…", "number": "RE-2026-0001", "currency": "EUR", "dueDate": "2026-11-20",
  "zahlstatus": "ueberfaellig", "offenCents": 11900,
  "stufe": 2, "pausiert": false, "geschaeftskunde": true,
  "kundenartGrund": "rechtsform",
  "verlauf": [{
    "id": "01J…", "stufe": 1, "offenCents": 11900, "zinsenCents": 58, "satzBp": 1052,
    "zinsenVon": "2026-11-21", "zinsenBis": "2026-12-07", "pauschaleCents": 4000, "gebuehrCents": 0,
    "summeCents": 15958, "zahlbarBis": "2026-12-14", "automatisch": true,
    "erstelltAm": "2026-12-07T08:00:00.000Z", "an": "kunde@kunde.test"
  }],
  "naechste": {
    "stufe": 3, "offen": 11900, "zinsen": 106, "satzBp": 1052,
    "zinsenVon": "2026-11-21", "zinsenBis": "2026-12-21",
    "perioden": [{ "von": "2026-11-21", "bis": "2026-12-21", "tage": 31, "basisBp": 152, "satzBp": 1052, "zinsenCents": 106, "satzFehlt": false }],
    "satzFehlt": false, "pauschale": 4000, "gebuehr": 0, "summe": 16006,
    "zahlbarBis": "2026-12-28", "ab": "2027-01-04", "grund": "ok", "faelligHeute": false
  }
}
```

`kundenartGrund`: `einstellung` | `ust_id` | `oeffentlich` | `leitweg_id` | `steuerart` | `rechtsform` | `keine_merkmale`.
`satzBp` und `zinsenVon` sind `null`, wenn keine Zinsen laufen (Verbraucher vor der ersten Mahnung, Zinsen aus).
`satzFehlt: true` heißt: Der Basiszinssatz für ein Halbjahr fehlt in der Tabelle (Hinweis zeigen).
404 `not_found`, 409 `not_finalized` (Entwurf).

### `POST /api/mahnungen/:clientId`

Körper (alles optional): `{ "an": "name@firma.de", "nachricht": "eigener Text", "sprache": "de" }`.
Eine eigene Nachricht ersetzt den ganzen Mailtext (der Dialog füllt ihn mit der Vorlage vor, siehe unten).
Schickt jetzt die nächste Stufe, auch vor dem automatischen Termin.

```json
{ "id": "<mail_sends.id>", "noticeId": "<dunning_notices.id>", "stufe": 1, "an": "kunde@kunde.test", "rechnung": { "…": "wie GET /api/mahnungen/:clientId" } }
```

Fehler: 400 `invalid_recipient` | `invalid_message` | `invalid_data`, 409 `not_finalized` | `already_paid` |
`not_overdue` | `max_level` | `already_dunned_today` | `no_payment_status`, 422 `no_recipient`,
502 `mail_failed`, 429 `rate_limited` (20 je Minute und Firma).

### `GET /api/mahnungen/:clientId/vorlage?sprache=de`

Vorlage für den Dialog: `{ "an": "kunde@kunde.test", "sprache": "de", "stufe": 1, "betreff": "1. Mahnung zur Rechnung RE-1", "nachricht": "Sehr geehrte Damen und Herren, …" }`.
`an` ist leer, wenn keine Adresse bekannt ist. Unverändert als `nachricht` gesendet ergibt das dieselbe Mail.
409 `max_level` nach der letzten Stufe, 404 `not_found`, 409 `not_finalized`.

### `PUT /api/mahnungen/:clientId/pause`

Körper `{ "pausiert": true }` → Antwort wie `GET /api/mahnungen/:clientId`. Pausiert nur den Job.

### `GET /api/mahnungen/:clientId/vorschau.pdf?sprache=de`

PDF der nächsten Stufe zum heutigen Tag (`application/pdf`). 409 `no_next_level` nach der letzten Stufe.

### `GET /api/mahnungen/:clientId/:noticeId/pdf`

PDF einer verschickten Mahnung, mit den Werten und dem Datum des Versands neu gesetzt (gleiche Bytes wie der
Anhang, solange Logo und Rechnung gleich sind).

### Zahlstatus

`GET /api/zahlstatus` hat je Rechnung zusätzlich `mahnstufe` (0 bis 3). Ab Stufe 1 ist
`erinnerungen.naechste` immer `null`.
