# Rechtsprüfung Saldwell (DE und EU)

Stand: 5. Dezember 2026. Geprüft am Code im Branch `ag/recht` (Basis `claude/project-thread-0ioa9h`).
Keine Rechtsberatung. Was unsicher ist, steht als offene Frage am Ende und ist **nicht** umgesetzt.

---

## Minimum fürs Onboarding laut Gesetz

Grundlage: § 14 Abs. 4 UStG, § 14a UStG, § 33 UStDV, § 34a UStDV, Geschäftsbrief-Angaben (§ 35a GmbHG, § 37a HGB, § 80 AktG), XRechnung 3.0 (BR-DE).
So prüft die App heute schon (`shared/validate.js`). Das Onboarding sollte genau diese Felder in dieser Reihenfolge abfragen, nicht mehr.

**A. Vor der ersten Rechnung zwingend (einmal, in den Einstellungen)**
1. Name oder Firma (vollständig, mit Rechtsform, wenn es eine gibt)
2. Anschrift: Straße und Hausnummer, PLZ, Ort (Land, wenn nicht Deutschland)
3. Steuernummer **oder** USt-IdNr. (eins von beiden reicht; gilt auch für Kleinunternehmer, § 34a Nr. 2 UStDV)
4. Kleinunternehmer ja/nein (§ 19 UStG). Bei Ja druckt die App den Pflichthinweis selbst.
5. Nur wenn die Rechtsform es verlangt (GmbH, UG, AG, e. K., OHG, KG, GmbH & Co. KG, e. V.): Registergericht, Registernummer; bei GmbH, UG, AG, GmbH & Co. KG zusätzlich Geschäftsführung bzw. Vorstand.

**B. Je Rechnung zwingend (im Editor, nicht im Onboarding)**
6. Name und Anschrift des Kunden
7. Rechnungsnummer (fortlaufend, einmalig; die App schlägt sie vor)
8. Rechnungsdatum
9. Leistungsdatum oder Leistungszeitraum (darf „gleich Rechnungsdatum“ sein)
10. Menge und Art der Leistung
11. Entgelt, Steuersatz und Steuerbetrag (rechnet die App) bzw. Hinweis auf Steuerbefreiung
12. Sonderfälle nur bei Bedarf: USt-IdNr. des Kunden (Reverse-Charge, innergemeinschaftliche Lieferung), eigene USt-IdNr. (Lieferung oder Reverse-Charge ins EU-Ausland, Ausfuhr), Grund der Steuerbefreiung (§ 4 UStG), Leitweg-ID bei Behörden.

**C. Optional (nicht ins Onboarding, später anbieten)**
- Logo, Farbe, Telefon, E-Mail, Website, Ansprechpartner
- IBAN und BIC (für Papier und PDF nicht Pflicht, aber für GiroCode und Zahlungseingang sinnvoll)
- Zahlungsziel, Skonto, Nummernformat

**D. Nur für die E-Rechnung (XRechnung) nötig, erst abfragen, wenn jemand XRechnung wählt**
- Eigene E-Mail-Adresse (BR-DE-7) und Telefonnummer (BR-DE-6); Ansprechpartner (BR-DE-5) füllt die App notfalls mit dem Firmennamen
- IBAN, wenn per Überweisung bezahlt wird (BR-DE-23, Zahlungsart 58); bei Stornorechnungen nicht
- E-Mail-Adresse des Kunden (elektronische Adresse des Käufers, BT-49)
- Leitweg-ID nur bei öffentlichen Auftraggebern (BR-DE-15)

**Kleinunternehmer-Sonderfall**
- Kleinunternehmer müssen **keine** E-Rechnung ausstellen, auch nicht ab 2027/2028 (§ 34a Satz 3 UStDV, BMF 15.10.2025). PDF reicht immer; für ein anderes elektronisches Format braucht es die Zustimmung des Empfängers.
- Empfangen können müssen auch sie E-Rechnungen seit 1.1.2025 (ein E-Mail-Postfach reicht).
- Rechnungen bis 250 € brutto (Kleinbetragsrechnung, § 33 UStDV) dürfen immer als Papier oder PDF gehen.
- Konsequenz fürs Onboarding: Bei „Kleinunternehmer: ja“ den ganzen E-Rechnungs-Block (D) überspringen.

**Was das Onboarding nie verlangen darf:** Geburtsdatum, Telefonnummer (außer E-Rechnung), Bankdaten vor der ersten Rechnung, Häkchen für Newsletter oder Werbung, Einwilligung in die Datenschutzerklärung.

---

## Übersicht

| Thema | Status | Fundstelle | Maßnahme |
|---|---|---|---|
| § 14 Abs. 4 UStG Pflichtangaben | erfüllt | `shared/validate.js` `checkInvoice` | keine |
| § 14a UStG Sonderfälle | teilweise → jetzt erfüllt | `shared/validate.js` `checkTaxTypes` | **umgesetzt:** eigene USt-IdNr. bei Reverse-Charge ins EU-Ausland |
| § 19 UStG Kleinunternehmer (neu ab 2025) | teilweise | `shared/tax.js` `KLEINUNTERNEHMER_HINWEIS`, Einstellungen | Grenzen 25.000 / 100.000 € nur als Hinweis ins Onboarding, Hinweistext prüfen (offene Frage 6) |
| § 33 UStDV Kleinbetragsrechnung | erfüllt (strenger) | `shared/validate.js` | keine; App verlangt mehr als nötig, das ist zulässig |
| § 34a UStDV Rechnung Kleinunternehmer | erfüllt | `shared/validate.js` (Steuernr. oder USt-IdNr. Pflicht) | keine |
| E-Rechnung EN 16931, XRechnung 3.0, ZUGFeRD | erfüllt | `shared/einvoice.js`, CI mit KoSIT und veraPDF | Validierungsbericht aufbewahren anbieten (BMF 15.10.2025) |
| GoBD Archiv | erfüllt | `server/archiv/` (Festschreibung, Hash-Kette, Trigger, Verfahrensdoku) | Löschjob nach Fristende fehlt (offene Frage 3) |
| DSGVO Art. 13 Information | teilweise | `konto/registrieren.html`, Links auf saldwell.de/datenschutz | **umgesetzt:** Datenschutz als Information statt „akzeptieren“; Text der Erklärung selbst prüfen |
| DSGVO Art. 15/20 Auskunft, Export | fehlte → erfüllt | neu: `GET /api/konto/datenexport` | **umgesetzt** |
| DSGVO Art. 17 Löschen vs. § 147 AO | fehlte → erfüllt (mit offener Frage) | neu: `GET/POST /api/konto/loeschen` | **umgesetzt**, Archiv wird gesperrt aufbewahrt |
| DSGVO Art. 28 AVV | fehlt | nirgends | AVV-Vorlage nötig (offene Frage 4) |
| Registrierung, TDDDG § 25 | erfüllt | nur ein Sitzungs-Cookie (HttpOnly), kein Tracking | kein Cookie-Banner nötig, solange kein Tracking dazukommt |
| BFSG / EAA | teilweise | Konto-Seiten mit ARIA, Fokus, reduzierter Bewegung | Barrierefreiheitserklärung fehlt; Ausnahme unklar (offene Frage 5) |
| Impressum § 5 DDG | teilweise | Links auf `https://saldwell.de/impressum` | Domain prüfen (offene Frage 1) |
| Links Impressum/Datenschutz aus App und Konto | erfüllt | Fuß aller Konto-Seiten, `web/index.html` | keine (App-Links macht ein anderer Agent) |
| Phase H Bezahlung | fehlt (gewollt) | nicht live | Vorbereitung in `docs/recht/phase-h-vorbereitung.md` |

---

## 1. § 14 Abs. 4 UStG Pflichtangaben

**Status: erfüllt.** `shared/validate.js` prüft als Fehler (Export gesperrt): Name und Anschrift beider Seiten (Nr. 1), Steuernummer oder USt-IdNr. (Nr. 2), Rechnungsdatum (Nr. 3), Nummer einmalig (Nr. 4), Leistungsbeschreibung verständlich (Nr. 5), Leistungsdatum oder -zeitraum ausdrücklich (Nr. 6), Entgelt nach Steuersätzen (Nr. 7, rechnet `calc.js`), Steuersatz und -betrag oder Befreiungsgrund (Nr. 8), Hinweis Aufbewahrungspflicht bei Bauleistungen an Privat (Nr. 9, `RETENTION_NOTICE`), Skonto als Entgeltminderung (Nr. 7). Gutschrift (Nr. 10) bietet die App nicht an, also kein Bedarf.
Zusätzlich: Geschäftsbrief-Angaben je Rechtsform (Registergericht, Registernummer, Geschäftsführung).

## 2. § 14a UStG (Reverse-Charge, innergemeinschaftlich)

**Status: war teilweise, jetzt erfüllt.**
- Innergemeinschaftliche Lieferung (Steuerart K): beide USt-IdNr., Kunde im EU-Ausland, Hinweis „Steuerfreie innergemeinschaftliche Lieferung“: wurde schon geprüft.
- Reverse-Charge (AE): USt-IdNr. des Kunden geprüft, Hinweis „Steuerschuldnerschaft des Leistungsempfängers“ gedruckt.
- **Lücke:** Bei Reverse-Charge an Kunden in einem anderen EU-Land verlangt § 14a Abs. 1 UStG auch die **eigene** USt-IdNr. Die App ließ das mit nur einer Steuernummer durch.
  **Umgesetzt** (nur Prüflogik): Fehler auf `company.vatId` in `checkTaxTypes`, Test in `tests/validate.test.js`. PDF und XML unverändert (`npm run check:app` grün).
- Hinweis ohne Änderung: Für inländische § 13b-Fälle (z. B. Bauleistungen) verlangt die App die USt-IdNr. des Kunden, obwohl umsatzsteuerlich die Steuernummer reicht. Für XRechnung (BR-AE-02) ist eine Kennung des Käufers nötig. Strenger als das Gesetz, daher nicht angefasst (offene Frage 7).

## 3. § 19 UStG Kleinunternehmer (neu seit 1.1.2025)

**Status: teilweise.** Grenzen: Vorjahr höchstens 25.000 €, laufendes Jahr höchstens 100.000 €. Wird die 100.000 € im laufenden Jahr überschritten, gilt ab dem Umsatz, der die Grenze überschreitet, die Regelbesteuerung (harte Grenze, keine Prognose mehr).
- App: Schalter „Kleinunternehmer“, Hinweis „Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.“ Das Gesetz verlangt nur „einen Hinweis auf die Steuerbefreiung“, der Text genügt.
- Fehlt: Die App warnt nicht beim Überschreiten von 100.000 € im Jahr. Mit Konto (Cloud-Daten) wäre das möglich. **Maßnahme:** Warnung in der Übersicht, wenn die Summe abgeschlossener Rechnungen im Kalenderjahr 100.000 € erreicht (nur Hinweis, keine Sperre). Nicht umgesetzt, weil Übersicht ein anderer Thread baut.

## 4. § 33 UStDV Kleinbetragsrechnung (bis 250 € brutto)

**Status: erfüllt.** Die App verlangt immer die vollen Angaben, das ist zulässig. Kein eigener Modus nötig. Für das Onboarding wichtig: Kleinbetragsrechnungen sind von der E-Rechnungspflicht ausgenommen.

## 5. E-Rechnung (EN 16931, XRechnung 3.0, ZUGFeRD)

**Status: erfüllt.**
- Syntax CII, Profile XRechnung 3.0 und EN 16931 (`shared/einvoice.js`), ZUGFeRD als PDF/A-3b. CI prüft mit KoSIT-Validator und veraPDF.
- Fahrplan B2B Inland: Empfang seit 1.1.2025 Pflicht für alle. Ausstellen: Übergang bis 31.12.2026 (Papier/PDF mit Zustimmung), bis 31.12.2027 für Unternehmen mit Vorjahresumsatz bis 800.000 €, ab 1.1.2028 für alle Pflicht. Ausgenommen: Kleinunternehmer, Kleinbetragsrechnungen, Fahrausweise.
- BMF-Schreiben vom 15.10.2025 (zweites Anwendungsschreiben): unterscheidet Formatfehler, Geschäftsregelfehler und inhaltliche Fehler; Geschäftsregelfehler bei Pflichtangaben machen die Rechnung nicht ordnungsgemäß. Man darf sich bei kaufmännischer Sorgfalt auf ein Validierungsergebnis verlassen und sollte den Prüfbericht aufbewahren. Der strukturierte Teil muss unverändert aufbewahrt werden.
- **Maßnahmen (nicht umgesetzt):** (a) Ab 2027 im Editor deutlicher machen, dass ein reines PDF bei B2B im Inland nicht mehr reicht (außer Kleinunternehmer, bis 250 €). (b) Im Konto-Archiv das XML als maßgeblichen Teil kennzeichnen. (c) Eingangsrechnungen sind nicht Teil von Saldwell; im Onboarding nur erwähnen, dass ein E-Mail-Postfach für den Empfang reicht.

## 6. GoBD

**Status: erfüllt (Archiv), offen beim Lebensende.**
- `server/archiv/`: Festschreibung mit SHA-256, Original unverändert in `invoice_documents`, Hash-Kette `archive_log`, Datenbank-Trigger gegen Änderung und Löschung, Nummernkreis mit Lückenbegründung, Export als ZIP, Verfahrensdokumentation.
- Aufbewahrungsfrist: Seit dem BEG IV gelten für Buchungsbelege (dazu gehören Rechnungen) 8 Jahre statt 10 (§ 147 Abs. 3 AO, § 14b Abs. 1 UStG), Fristbeginn Ende des Kalenderjahres. Für Banken, Versicherungen und Wertpapierinstitute gilt die Verkürzung erst später.
- **Fehlt:** Ein Lauf, der Archive nach Fristende tatsächlich löscht (stillgelegte Konten). Die Funktion speichert das Fristende, löscht aber noch nichts (offene Frage 3).

## 7. DSGVO

### Art. 13 (Information bei Registrierung)
**Status: teilweise, Markup korrigiert.** Vorher: ein Häkchen „Ich akzeptiere die AGB und die Datenschutzerklärung“. Eine Datenschutzerklärung wird nicht „akzeptiert“; die Verarbeitung für das Konto stützt sich auf Art. 6 Abs. 1 lit. b DSGVO (Vertrag), nicht auf Einwilligung. Die Bündelung kann als unwirksame Einwilligung missverstanden werden.
**Umgesetzt** in `konto/registrieren.html`: Häkchen nur noch für die AGB (nicht vorangekreuzt, Pflicht für den Vertragsschluss), darunter ein Satz mit Link „Wie wir deine Daten verarbeiten, steht in der Datenschutzerklärung.“
**Offen für andere:** Die Fehlermeldung in `konto/js/registrieren.js` Zeile 33 und `konto/js/einladung.js` Zeile 125 sagt noch „Bitte akzeptiere die AGB und die Datenschutzerklärung.“ Sollte „Bitte akzeptiere die AGB.“ heißen. `konto/einladung.html` hat dasselbe Häkchen. Ich habe beides nicht angefasst (Auftrag: nur registrieren.html).

### Art. 15 und Art. 20 (Auskunft, Übertragbarkeit)
**Status: umgesetzt.** `GET /api/konto/datenexport` liefert eine JSON-Datei `saldwell-meine-daten-JJJJ-MM-TT.json`: Konto (ohne Passwort-Hash), Sitzungen (Zeit, Gerät; ohne Token und IP), Firmen mit Rolle. Für eigene Firmen alle Daten: Einstellungen, Kunden, Rechnungen mit Inhalt und Metadaten, Zahlungen, Angebote, Serien, Versand, Mahnungen, Team, Einladungen, Dateien (nur Prüfsumme), Originale (Metadaten; die Dateien selbst über das Archiv-ZIP). Für fremde Firmen nur die Mitgliedschaft. Dazu das eigene Protokoll (bis 5.000 Einträge). Der Abruf wird protokolliert und gedrosselt (10 je Stunde).
Ein Sicherungs-Export gab es vorher nur in der Gratis-App (`web/js/export.js`) und als Archiv-ZIP; `server/import/` liest nur ein.

### Art. 17 (Löschen) gegen § 147 AO
**Status: umgesetzt, mit offener Frage.** `GET /api/konto/loeschen` zeigt den Plan, `POST /api/konto/loeschen { passwort, archivExportiert? }` löscht. CSRF wie im Bestand (Origin-Prüfung im Konto-Plugin), Passwort-Bestätigung, Drossel 5 je 15 Minuten.
Je Firma:
- **Fremde Firma (Mitarbeiter, Steuerberater):** nur die Mitgliedschaft endet.
- **Eigene Firma mit weiteren Personen:** gesperrt (409 `team_active`). Erst Team leeren. Eine Übertragung der Firma gibt es noch nicht (offene Frage 2).
- **Eigene Firma ohne Archiv** (keine abgeschlossene Rechnung, kein Original, kein Archiv-Protokoll): alles wird endgültig gelöscht, auch Protokolleinträge der Person. Es bleibt ein anonymer Vermerk „konto.geloescht“ mit der zufälligen ID.
- **Eigene Firma mit Archiv:** nur nach ausdrücklicher Bestätigung „Archiv heruntergeladen“ (sonst 409 `archive_export_required`). Dann: Kunden, Angebote, Serien, Einladungen, Entwürfe, Plus-/Pro-Einstellungen und Mitgliedschaften gelöscht; abgeschlossene Rechnungen, Originale, Nummernkreis und Protokoll bleiben gesperrt liegen. Die Person bleibt als Zeile ohne E-Mail (`geloescht-<id>@konto.invalid`) und ohne nutzbares Passwort, alle Sitzungen weg, Anmeldung unmöglich, die echte E-Mail ist wieder frei. Fristende wird berechnet (vorsichtig 10 Jahre, siehe offene Frage 3).
Oberfläche: `konto/einstellungen.html` (Link aus Übersicht/Navigation baut ein anderer Thread).

### Art. 28 (Auftragsverarbeitung)
**Status: fehlt.** Mit Konto speichert Saldwell Kundendaten der Nutzer (deren Kunden) im Auftrag. Das ist Auftragsverarbeitung; Saldwell muss einen AVV anbieten (Standard: in den AGB verlinkt oder zum Download im Konto). Unterauftragsverarbeiter (Hostinger als Hosting und E-Mail) nennen. **Maßnahme:** AVV-Text vom Anwalt, dann Download im Konto unter Einstellungen.

### Registrierung und TDDDG § 25
**Status: erfüllt.** Nur ein technisch notwendiges Sitzungs-Cookie (HttpOnly, SameSite=Lax, in Produktion `__Host-`). Kein Tracking, keine externen Skripte (CSP). Ein Cookie-Banner ist dafür nicht nötig. Die Gratis-App speichert im Browser (localStorage), auch das ist zur Nutzung erforderlich. In der Datenschutzerklärung nennen: Sitzungsdauer 30 Tage gleitend, IP nur als Hash, Löschung unbestätigter Konten nach 7 Tagen, externe Dienste in der App (photon.komoot.io, openplzapi.org, api.frankfurter.dev für Adresssuche und Kurse).

## 8. BFSG / European Accessibility Act (seit 28.06.2025)

**Status: teilweise.** Erfasst sind Dienstleistungen im elektronischen Geschäftsverkehr **gegenüber Verbrauchern**. Ausnahme: Kleinstunternehmen (unter 10 Beschäftigte **und** höchstens 2 Mio. € Umsatz oder Bilanzsumme), die Dienstleistungen erbringen.
- Saldwell richtet sich an Unternehmer (B2B). Wenn das in AGB und Bestellstrecke klar ist und Saldwell Kleinstunternehmen ist, greift das BFSG wohl nicht (offene Frage 5).
- Technisch gut: Sprache gesetzt, Labels, `aria-live`, Fokus in Dialogen, `prefers-reduced-motion`, Kontraste im Teal-System, Bedienung per Tastatur.
- **Maßnahme (freiwillig, empfohlen):** kurze Barrierefreiheitserklärung auf der Website (Stand, bekannte Grenzen, Kontakt). Vorlage in `docs/recht/phase-h-vorbereitung.md`.

## 9. Impressum § 5 DDG und Links

**Status: teilweise.** Seit Mai 2024 gilt § 5 DDG statt § 5 TMG. Alle Konto-Seiten verlinken im Fuß Datenschutz, AGB und Impressum, die App ebenfalls.
**Auffällig:** Alle Links zeigen auf `https://saldwell.de/...`, die Gratis-App liegt laut CLAUDE.md auf `saldwell.com/app`. Wenn saldwell.de nicht erreichbar ist oder nicht weiterleitet, fehlt das Impressum faktisch (offene Frage 1). Inhalt des Impressums selbst habe ich nicht geprüft (liegt auf der Website).

## 10. Phase H: Bezahlung (vorbereitet, NICHT live)

Texte und Bausteine in `docs/recht/phase-h-vorbereitung.md` (ohne Einbindung). Wichtig vorab: Fast alle diese Pflichten gelten nur gegenüber **Verbrauchern** (B2C). Bleibt Saldwell strikt B2B (Bestellung nur als Unternehmer, so in AGB und Bestellstrecke bestätigt), entfallen Widerruf, Button-Lösung, Kündigungsbutton und PAngV rechtlich. Empfehlung trotzdem: Button-Lösung, Kündigungsbutton und Bruttopreise auch B2B umsetzen (kostet wenig, schützt bei Fehlzuordnung, wirkt vertrauenswürdig).

| Pflicht | Gilt für | Vorbereitung |
|---|---|---|
| Widerrufsbelehrung + Muster-Widerrufsformular (§ 312g, § 355 BGB, Anlage 1 und 2 EGBGB) | B2C | Texte im Dokument; Hinweis zum vorzeitigen Erlöschen bei digitalen Leistungen (§ 356 Abs. 5 BGB) |
| Widerrufsbutton „Vertrag widerrufen“ (§ 356a BGB, seit 19.06.2026) | B2C | zweistufig: Daten eingeben, dann „Widerruf bestätigen“; Eingangsbestätigung mit Datum und Uhrzeit per E-Mail |
| Button-Lösung „zahlungspflichtig bestellen“ (§ 312j Abs. 3 BGB) | B2C | Knopftext, Zusammenfassung direkt davor (Tarif, Preis, Laufzeit, Kündigung) |
| Kündigungsbutton „Verträge hier kündigen“ (§ 312k BGB) | B2C | Weg ohne Anmeldung, Bestätigungsseite „jetzt kündigen“, Bestätigung per E-Mail |
| PAngV: Gesamtpreise inkl. USt | B2C (rechtlich); empfohlen für alle | Preise immer brutto zeigen, Netto daneben für Unternehmer |
| Bestätigung auf dauerhaftem Datenträger (§ 312f BGB) | B2C | E-Mail mit Vertragstext, AGB, Widerrufsbelehrung als PDF |
| Rechnung für das Abo selbst (§ 14 UStG, ab 2027/2028 E-Rechnung an Unternehmer im Inland) | alle | eigene Rechnungen per XRechnung/ZUGFeRD aus Saldwell selbst |

---

## Offene Rechtsfragen an Surhay

1. **Domain:** Alle Links auf Impressum, Datenschutz, AGB und Preise zeigen auf `saldwell.de`. Die App liegt auf `saldwell.com`. Gehört dir saldwell.de und leitet es weiter? Sonst müssen alle Links auf saldwell.com.
2. **Firma übertragen:** Ein Inhaber mit Team kann sein Konto erst löschen, wenn das Team leer ist. Sollen Inhaber die Firma an ein Mitglied übergeben können? Das braucht eine klare Regel in den AGB.
3. **Archiv nach Kontolöschung:** Saldwell bewahrt das gesperrte Archiv auf, obwohl die Aufbewahrungspflicht beim Nutzer liegt, nicht bei Saldwell. Willst du das so (Vorteil: Nutzer verliert nichts; Nachteil: Speicherung ohne eigene Pflicht, braucht Grundlage im AVV) oder soll nach bestätigtem Export alles sofort gelöscht werden? Und: 8 oder 10 Jahre? Ein automatischer Löschlauf nach Fristende muss noch gebaut werden.
4. **AVV:** Brauchst du einen Auftragsverarbeitungsvertrag (Art. 28 DSGVO) für alle Konto-Nutzer. Gibt es einen Anwalt oder eine Vorlage, die wir einbinden sollen?
5. **Nur Unternehmer als Kunden?** Verkaufst du ausschließlich an Unternehmer (B2B)? Davon hängen Widerrufsrecht, Widerrufsbutton, Button-Lösung, Kündigungsbutton, PAngV und BFSG ab. Und: Hat Saldwell weniger als 10 Beschäftigte und höchstens 2 Mio. € Umsatz (BFSG-Ausnahme)?
6. **§ 19 Hinweistext:** Soll der Hinweis auf Kleinunternehmer-Rechnungen bleiben („Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.“) oder auf „Steuerbefreit nach § 19 UStG (Kleinunternehmer)“ geändert werden? Beides ist zulässig; eine Änderung ändert aber die PDFs (Gratis-App nicht mehr byte-gleich).
7. **§ 13b im Inland:** Die App verlangt bei Reverse-Charge immer die USt-IdNr. des Kunden. Bei Bauleistungen im Inland hat der Kunde oft nur eine Steuernummer. Soll dafür ein eigener Fall „§ 13b Inland“ kommen (dann für XRechnung andere Kennung des Käufers)? Bitte mit Steuerberater klären.
8. **Protokoll nach Löschung:** Sicherheitsprotokolle (Anmeldungen) werden beim vollständigen Löschen mitgelöscht, bei stillgelegten Konten bleiben sie. Ist das so gewollt, und wie lange sollen Anmeldeprotokolle generell bleiben (Vorschlag: 90 Tage)?
9. **Datenschutzerklärung:** Stehen dort die Dienste aus der App (Adresssuche photon.komoot.io, PLZ openplzapi.org, Kurse api.frankfurter.dev) und Hostinger als Hoster und Mailversand? Bitte prüfen lassen.

---

## Quellen

- BMF-Schreiben vom 15.10.2025: [Ebner Stolz](https://www.ebnerstolz.de/de/news/zweites-bmf-schreiben-e-rechnung-96456.html), [IHK Hannover](https://www.ihk.de/hannover/hauptnavigation/recht/aktuell3/bmf-veroeffentlicht-zweites-anwendungsschreiben-zur-e-rechnung-6797148)
- § 34a UStDV: [gesetze-im-internet.de](https://www.gesetze-im-internet.de/ustdv%5F1980/__34a.html)
- Aufbewahrung 8 Jahre (BEG IV): [Haufe](https://www.haufe.de/steuern/gesetzgebung-politik/viertes-buerokratieentlastungsgesetz_168_613390.html), [IHK Karlsruhe](https://www.ihk.de/karlsruhe/fachthemen/steuerrecht/aktuelles/neuer-inhalt4-buerokratieentlastungsgesetz-6347138)
- BFSG Kleinstunternehmen: [Händlerbund](https://ohn.haendlerbund.de/recht/rechtsfragen/kleinstunternehmen-bfsg-ausnahme), [IHK Ostwestfalen](https://www.ihk.de/ostwestfalen/recht-und-steuern/barrierefreiheitsstaerkungsgesetz-6710554)
- Widerrufsbutton § 356a BGB: [IHK Braunschweig](https://www.ihk.de/braunschweig/beratung-und-service/rechtsthemen/wirtschaftsrecht-von-a-bis-z/internet-und-recht2/widerrufs-button-verpflichtend-seit-juni-2026-7103310), [EVZ](https://www.evz.de/themen/einkaufen-digitales/online-handel/widerrufsbutton/)
- Kleinunternehmerregelung 2025: [IHK Schleswig-Holstein](https://www.ihk.de/schleswig-holstein/recht/steuern/aktuelles/neue-nationale-kleinunternehmerregelung-6490142)
