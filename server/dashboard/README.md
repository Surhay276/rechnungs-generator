# Dashboard (`server/dashboard/`)

`GET /api/dashboard`: Überblick für die Startseite im Konto. Nur lesend, für alle Tarife (kein
`pruefeFunktion`), alle Rollen (auch `accountant`, die Route ist GET). Angemeldet mit bestätigter
E-Mail (`requireKonto`, wie `GET /api/nutzung`): ohne Anmeldung 401 `auth_required`, unbestätigte
E-Mail 403 `email_unverified`. Immer auf die aktive Firma `request.konto.company.id` beschränkt.

- `index.js`: `dashboardPlugin(app, { pool, uhr? })`, `dashboardLesen(pool, companyId, { jetzt })`.
  Registriert in `server/app.js` nach den Pro-Plugins.
- `kern.js`: reine Logik (Monat, Kennzahlen, Schritte, Einträge), Tests in `server/test/dashboard.test.js`,
  Datenbank-Tests in `server/test/dashboard-db.test.js`.

Die Route **schreibt nichts**. Fälligkeit, Zahlbetrag und Zahlstatus kommen aus `server/zahlung/`
(`rechnungsWerte`, `eintrag`, `kontext`), die Zahlen stimmen also mit `GET /api/zahlstatus` überein.
Fehlt `due_date`, wird die Fälligkeit wie dort aus den Daten berechnet, aber nicht nachgetragen.
Abfragen: Firma, abgeschlossene Rechnungen, Zahlungen je Rechnung (gruppiert), letzte 5, offene
Angebote, Free-Grenze, Entwürfe, dazu `data` in Blöcken nur für Zeilen, die sie brauchen. Kein N+1.

## Antwort

```json
{
  "monat": "2026-12",
  "naechsterReset": "2027-01-01",
  "kennzahlen": {
    "offen":        { "anzahl": 3, "summen": { "EUR": 26900, "USD": 30000 } },
    "ueberfaellig": { "anzahl": 2, "summen": { "EUR": 15000, "USD": 30000 } },
    "bezahltMonat": { "anzahl": 3, "summen": { "EUR": 12000 } }
  },
  "letzte": [
    { "clientId": "…", "number": "RE-2026-001", "customerName": "Kunde AG", "kind": "invoice",
      "status": "erstellt", "issueDate": "2026-12-01", "dueDate": "2026-12-15", "totalGrossCents": 11900,
      "currency": "EUR", "zahlstatus": "offen", "tageUeberfaellig": 0, "sentAt": null,
      "updatedAt": "2026-12-04T10:00:00.000Z" }
  ],
  "schritte": { "entwuerfe": 2, "ungesendet": 1, "ueberfaellig": 2, "angeboteOffen": 3, "serienFehler": 0, "erinnerungenAus": false },
  "backup": { "plan": "plus", "erstellt": 6, "grenze": 200, "verbleibend": 194, "gesichert": 7 }
}
```

Alle Beträge in Cent (ganze Zahlen), Summen je Währung getrennt (Schlüssel nur für Währungen mit Betrag).

| Feld | Bedeutung |
|---|---|
| `monat` | aktueller Monat nach Berliner Zeit (`berlinerMonat` aus `server/daten/grenze.js`) |
| `naechsterReset` | erster Tag des Folgemonats (dann beginnt die Free-Grenze neu) |
| `kennzahlen.offen` | abgeschlossene Rechnungen mit `offenCents > 0` (inklusive überfälliger), Summe der offenen Beträge |
| `kennzahlen.ueberfaellig` | Zahlstatus `ueberfaellig`, Summe der offenen Beträge |
| `kennzahlen.bezahltMonat` | Zahlungen (`invoice_payments`, nicht gelöscht) mit `paid_on` im Berliner Monat, Teilzahlungen eingeschlossen; `anzahl` = verschiedene Rechnungen. Hat eine Rechnung gar keine Zahlungszeilen, ist aber bezahlt markiert, zählt `paid_cents` (sonst der Zahlbetrag) im Monat von `paid_at` |
| `letzte` | höchstens 5 nicht gelöschte Rechnungen der Firma, Entwürfe eingeschlossen, neueste `updatedAt` zuerst. Bei Entwürfen `zahlstatus` und `tageUeberfaellig` = `null`, `dueDate` aus den Daten berechnet. `number` = endgültige Nummer, sonst Entwurfsnummer |
| `schritte.entwuerfe` | offene Entwürfe (wie `GET /api/nutzung`) |
| `schritte.ungesendet` | abgeschlossen, Zahlstatus `offen`, `teilweise` oder `ueberfaellig`, `sentAt` leer |
| `schritte.ueberfaellig` | gleich `kennzahlen.ueberfaellig.anzahl` |
| `schritte.angeboteOffen` | Angebote mit Status `entwurf`, `gesendet` oder `angenommen` (nicht `abgelehnt`, nicht `umgewandelt`) |
| `ansicht` | Ansicht der Übersicht wie `GET /api/konto/ansicht` (`{ aus, einrichtung }`), `null`, wenn sie nicht geladen werden konnte |
| `schritte.serienFehler` | aktive wiederkehrende Rechnungen, deren letzter Lauf ein Problem hatte (`last_error`) |
| `schritte.erinnerungenAus` | `true`, wenn der Tarif Zahlungserinnerungen hat, sie aus sind und eine überfällige Rechnung über Saldwell versendet wurde (`sent_at`) |
| `backup.plan`, `erstellt`, `grenze`, `verbleibend` | dieselben Zahlen wie `GET /api/nutzung` (`grenzeFuer`, `erstelltImZeitraum`) |
| `backup.gesichert` | alle abgeschlossenen, nicht gelöschten Rechnungen der Firma in der Cloud (auch importierte, alle Zeit) |

Storno: wie in `server/zahlung/` haben Stornorechnungen (`kind = 'storno'`) und Rechnungen mit Betrag ≤ 0
keinen Zahlstatus (`keiner`). Sie zählen nie als offen, überfällig, ungesendet oder bezahlt. Die
stornierte Originalrechnung (abgeschlossene Stornorechnung mit `reference.number` = ihre Nummer, siehe
`server/zahlung/storno.js`) hat wie in `GET /api/zahlstatus` den Zahlstatus `storniert`: nichts offen, nie
überfällig oder ungesendet, in `letzte` mit `zahlstatus: 'storniert'`. Bereits erfasste Zahlungen zählen weiter in
`bezahltMonat`.
