# DATEV-Export (Phase G, Teil 3)

Vertrag: `server/pro/README.md`, Abschnitt 3. Schema: `server/db/migrations/006_pro.sql` (`companies.pro_settings`,
`datev_exports`). Alle Abfragen sind auf `company_id` beschränkt.

## Dateien

| Datei | Inhalt |
|---|---|
| `format.js` | rein: Windows-1252-Encoder, Feldformate, Kopfzeile (31 Felder), Spalten Buchungsstapel (125) und Debitoren/Kreditoren (254), Zeilen, ganze Dateien |
| `konten.js` | rein: Steuerfälle, Kontenvorgaben SKR03/SKR04 mit Quellen, Einstellungen prüfen und mit Vorgaben ergänzen, Wirtschaftsjahr |
| `buchungen.js` | rein: Rechnung → Buchungen je Steuersatz, Zahlung → Buchung, Kundenschlüssel für die Debitor-Zuordnung |
| `export.js` | mit DB: Einstellungen lesen/speichern, sammeln, `erzeugeDatevExport`, `datevVorschau`, `exportListe` |
| `index.js` | `datevPlugin(app, { pool, uhr? })` mit den Routen |

## Format

- EXTF, Versionsnummer 700. Buchungsstapel: Kategorie 21, Formatversion 13. Debitoren/Kreditoren: Kategorie 16, Formatversion 5.
- Windows-1252 (eigener Encoder; nicht darstellbare Zeichen erst ohne Akzent, sonst `?`), Trenner `;`,
  Texte in `"…"` (innere `"` verdoppelt), Zahlen und Daten ohne Anführungszeichen, leere Felder leer, Zeilenende CRLF.
- Kopfzeile: `"EXTF";700;21;"Buchungsstapel";13;<Erzeugt am JJJJMMTTHHMMSSmmm, Berlin>;;"RE";"Saldwell";"";<Berater>;<Mandant>;<WJ-Beginn>;<Sachkontenlänge>;<von>;<bis>;"Saldwell Ausgangsrechnungen";"";1;0;0;"EUR";;"";;;"03|04";;;"";""`.
  Bei Kategorie 16 sind Datum von/bis, Bezeichnung, Buchungstyp, Rechnungslegungszweck, Festschreibung und WKZ leer.
- Buchung: Umsatz brutto ohne Vorzeichen mit Komma, Soll/Haben-Kennzeichen aus Sicht von „Konto“, WKZ `EUR`,
  Konto = Debitor, Gegenkonto = Erlöskonto, BU-Schlüssel nur wenn in den Einstellungen gesetzt (Vorgaben sind
  Automatikkonten), Belegdatum TTMM, Belegfeld 1 = Rechnungsnummer (erlaubt `A-Z a-z 0-9 $ & % * + - /`, max. 36,
  sonst ersetzt durch `-` mit Warnung), Buchungstext `<Nummer> <Kunde>` (max. 60), EU-Land u. UStID bei igL und
  Reverse Charge EU, Fälligkeit (TTMMJJJJ) aus `invoices.due_date`, Leistungsdatum bei einem einzelnen Leistungstag,
  Zusatzinformation 1 bei Fremdwährung.
- Dateinamen: `EXTF_Buchungsstapel_<JJJJMMTT von>_<JJJJMMTT bis>.csv`, `EXTF_Debitoren_Kreditoren_<von>_<bis>.csv`,
  ZIP `DATEV_Export_<von>_<bis>.zip`.

Quellen: DATEV Developer Portal „DATEV-Format“ (https://developer.datev.de/datev/platform/en/dtvf, Header unter
`/dtvf/formate/header`); Gegenprobe mit den Open-Source-Umsetzungen ledermann/datev (Ruby) und ameax/datev-extf (PHP),
deren Feldlisten (31/125/254) übereinstimmen. Spaltenüberschriften in der Schreibweise von ameax/datev-extf
(DATEV liest die Spalten nach Position).

## Buchungslogik

- Nur Rechnungen mit `status = 'erstellt'`, nicht gelöscht, `issue_date` im Zeitraum. Der Zeitraum muss in einem
  Wirtschaftsjahr liegen (das Belegdatum hat kein Jahr).
- Eine Buchung je Rechnung und Gruppe der Steuer-Aufstellung (`invoiceTotals` aus `shared/calc.js`, Einstellungen
  mit `settingsFor`: eingefrorene Kopie bei abgeschlossenen Rechnungen). Betrag = `gross + rounding` der Gruppe.
- Steuerfall: S 19 % `s19`, S 7 % `s7`, Z `nullsatz`, E `steuerfrei` (nur M: `differenz`), K `igl`, G `ausfuhr`,
  AE nach Kundenland: DE `rcInland`, EU `rcEu`, sonst `drittland`; Kleinunternehmer immer `kleinunternehmer`.
- Kennzeichen: Rechnung S, Stornorechnung (`data.kind = 'storno'`) H; negative Gruppen (Gutschriftspositionen) drehen.
- Schlussrechnung (`kind = 'final'`): volle Leistung, dazu je Abschlag eine Gegenbuchung H (Erlöskonto nach dem
  Steuersatz des Abschlags) und eine Warnung.
- Fremdwährung: Umrechnung mit `data.fxRate` (Euro je Einheit, `centsInEUR`). Ohne gültigen Kurs fehlt die Rechnung
  im Export und es gibt die Warnung `fremdwaehrung_ohne_kurs`.
- Zahlungen (wenn `zahlungen: true`): `invoice_payments` mit `paid_on` im Zeitraum, nicht gelöscht, zu abgeschlossenen
  Rechnungen. Konto = Geldkonto (S), Gegenkonto = Debitor, Belegfeld 1 = Rechnungsnummer (OPOS-Ausgleich).
- Debitoren: `sammel` = alles auf `sammeldebitor` (Vorgabe 10000). `kunde` = je Kunde ein Konto ab `debitorStart`
  (Vorgabe 10000), fortlaufend in der Reihenfolge des ersten Auftretens (Rechnungsdatum, Nummer). Schlüssel:
  `id:<Kunden-ID aus dem Adressbuch>`, sonst `name:<Name klein, Leerzeichen zusammengefasst>|<USt-IdNr.>`.
  Die Zuordnung steht in `pro_settings.datev.debitorZuordnung` (`{ schluessel: konto }`) und `naechsterDebitor`
  und wird beim Export (nicht bei der Vorschau) gespeichert, auch wenn ein Steuerberater exportiert. Vergebene Nummern
  ändern sich nie; der Startwert ist danach gesperrt (409). Stammdaten kommen aus dem Adressbuch (`customers`),
  sonst aus der letzten Rechnung des Kunden im Zeitraum.

## Kontenvorgaben (Sachkontenlänge 4, länger: rechts mit 0 aufgefüllt)

| Steuerfall | SKR03 | SKR04 |
|---|---|---|
| s19 Erlöse 19 % | 8400 | 4400 |
| s7 Erlöse 7 % | 8300 | 4300 |
| steuerfrei § 4 Nr. 8 ff. | 8100 | 4100 |
| igl innergemeinschaftliche Lieferung | 8125 | 4125 |
| ausfuhr Drittland | 8120 | 4120 |
| rcInland § 13b | 8337 | 4337 |
| rcEu sonstige Leistung EU | 8336 | 4336 |
| drittland Leistung Drittland | 8338 | 4338 |
| kleinunternehmer § 19 (ab 2026) | 8192 | 4184 |
| nullsatz § 12 Abs. 3 (Warnung) | 8200 | 4200 |
| differenz § 25a (Warnung) | 8200 | 4200 |
| Geldkonto | 1200 | 1800 |

Quellen stehen in `konten.js`. Bis 2025 galt für Kleinunternehmer 8195/4185; für ältere Zeiträume in den Einstellungen überschreiben.

## Einstellungen (`pro_settings.datev`, nur per `JSON_SET` unter `$.datev`)

```json
{
  "beraternummer": 1234567,          // 1001 bis 9999999, Pflicht für den Export
  "mandantennummer": 4711,           // 1 bis 99999, Pflicht für den Export
  "kontenrahmen": "SKR03",           // SKR03 | SKR04
  "sachkontenlaenge": 4,             // 4 bis 8
  "wjBeginn": "01-01",               // MM-01
  "debitoren": "sammel",             // sammel | kunde
  "sammeldebitor": 10000,
  "debitorStart": 10000,
  "erloeskonten": { "s19": 8400 },   // nur Abweichungen von der Vorgabe; null setzt zurück
  "buSchluessel": { "s19": "3" },    // optional, 1 bis 4 Ziffern; Standard leer
  "geldkonto": 1200,
  "zahlungen": false,
  "debitorZuordnung": { "id:…": 10000 },  // intern
  "naechsterDebitor": 10001               // intern
}
```

Wechsel von Kontenrahmen oder Sachkontenlänge setzt Erlöskonten, Geldkonto und Debitor-Vorgaben zurück.

## Routen und Antworten

Alle: angemeldet (`requireKonto`), `pruefeFunktion(plan, 'datev')` (402 `plan_required`).
Fehler: `{ error, status, code, ...extra }` wie überall.

### `PUT /api/datev/nummern` (alle Rollen, auch Steuerberater)

Body `{ beraternummer, mandantennummer }`, nur diese zwei Felder (andere: 400 `invalid_request`). Antwort wie
`GET /api/datev/einstellungen`. Einzige schreibende Ausnahme für den Steuerberater (`server/firmen/rollen.js`).

### `GET /api/datev/einstellungen` (alle Rollen), `PUT /api/datev/einstellungen` (owner, member)

PUT-Body: beliebige Teilmenge der Felder oben (ohne interne). accountant → 403 `read_only`.
Fehler: 400 `invalid_data` (`feld`), 409 `datev_debitoren_vergeben`. Protokoll `datev.einstellungen`.

```json
{
  "einstellungen": { "beraternummer": 1234567, "mandantennummer": 4711, "kontenrahmen": "SKR03", "sachkontenlaenge": 4,
    "wjBeginn": "01-01", "debitoren": "sammel", "sammeldebitor": 10000, "debitorStart": 10000,
    "erloeskonten": { "s19": 8400, "s7": 8300, "steuerfrei": 8100, "igl": 8125, "ausfuhr": 8120, "rcInland": 8337,
      "rcEu": 8336, "drittland": 8338, "kleinunternehmer": 8192, "nullsatz": 8200, "differenz": 8200 },
    "buSchluessel": {}, "geldkonto": 1200, "zahlungen": false },
  "vollstaendig": true,
  "vorgaben": { "SKR03": { "erloeskonten": { … }, "geldkonto": 1200, "sammeldebitor": 10000, "debitorStart": 10000 },
                "SKR04": { "erloeskonten": { … }, "geldkonto": 1800, "sammeldebitor": 10000, "debitorStart": 10000 } },
  "steuerfaelle": [{ "schluessel": "s19", "titel": "Umsatzsteuer 19 %" }, …],
  "debitorenVergeben": 0
}
```

`beraternummer` und `mandantennummer` sind `null`, solange nichts eingetragen ist (`vollstaendig: false`).

### `GET /api/datev/vorschau?von=YYYY-MM-DD&bis=YYYY-MM-DD` (alle Rollen)

Speichert nichts. Fehler: 400 `invalid_period`, 422 `datev_period_fiscal_year` (`wjBeginn`, `wjEnde`).

```json
{
  "anzahl": 3,                 // exportierte Rechnungen
  "zahlungen": 1,              // Zahlungsbuchungen (0, wenn aus)
  "buchungen": 5,              // Datenzeilen im Buchungsstapel
  "debitoren": 2,              // Zeilen in der Debitorendatei
  "summen": { "netto": 53500, "steuer": 245, "brutto": 53745 },   // Cent, EUR, Stornos negativ, ohne Zahlungen
  "warnungen": [{ "code": "fremdwaehrung_ohne_kurs", "text": "…", "rechnung": "RE-2026-0003" }]
}
```

Warnungscodes: `einstellungen_fehlen`, `keine_rechnungen`, `berechnung`, `fremdwaehrung`, `fremdwaehrung_ohne_kurs`,
`belegnummer_fehlt`, `belegnummer_angepasst`, `konto_pruefen`, `ustid_fehlt`, `schlussrechnung`.

### `GET /api/datev/export?von&bis&art=zip|buchungen|debitoren` (alle Rollen inklusive accountant)

Antwort: Datei. `zip` (Standard): `application/zip` mit beiden CSV; `buchungen`/`debitoren`:
`text/csv; charset=windows-1252`. Kopfzeilen: `Content-Disposition: attachment; filename=…`,
`X-Datev-Export-Id`, `X-Datev-Anzahl`, `Cache-Control: no-store`.
Fehler: 400 `invalid_type`, 400 `invalid_period`, 422 `datev_settings_missing`, 422 `datev_period_fiscal_year`,
422 `datev_empty` (mit `warnungen`), 422 `datev_debitors_full`.
Protokoll: Zeile in `datev_exports` (`invoice_count`, `file_sha256` der gelieferten Datei) und `audit_log`
(`datev.export`, entity `datev_export`, details `{ von, bis, art, anzahl, buchungen, sha256, dateiname }`).

### `GET /api/datev/exporte` (alle Rollen)

```json
{ "exporte": [{ "id": "01J…", "von": "2026-11-01", "bis": "2026-11-30", "anzahl": 3, "sha256": "…",
  "erstelltAm": "2026-12-04T10:00:00.000Z", "erstelltVon": { "id": "01J…", "email": "…" } }] }
```

Neueste zuerst, höchstens 50. `erstelltVon` ist `null`, wenn unbekannt.

## Verdrahtung (Integration)

In `server/app.js` im DB-Block: `await app.register(datevPlugin, { pool });` (Import aus `./datev/index.js`).
Kein eigener Content-Type-Parser, kein Zeitplan-Job. Tests: `server/test/datev-format.test.js` (rein) und
`server/test/datev-export-db.test.js` (DB; `SALDWELL_DATEV_BEISPIEL=<pfad>` schreibt ein Beispiel-ZIP).
