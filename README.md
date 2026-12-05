# 🧾 Rechnungsgenerator

[![CI](https://github.com/Surhay276/rechnungs-generator/actions/workflows/ci.yml/badge.svg)](https://github.com/Surhay276/rechnungs-generator/actions/workflows/ci.yml)
![Vanilla JS](https://img.shields.io/badge/JavaScript-ES2022-f7df1e?logo=javascript&logoColor=black)
![Gratis-App ohne Abhängigkeiten](https://img.shields.io/badge/Gratis--App-0%20Abh%C3%A4ngigkeiten-brightgreen)
![XRechnung](https://img.shields.io/badge/E--Rechnung-XRechnung%203.0%20·%20KoSIT--gepr%C3%BCft-0E9384)
![ZUGFeRD](https://img.shields.io/badge/ZUGFeRD-PDF%2FA--3b%20·%20veraPDF--gepr%C3%BCft-0E9384)

Rechnungen direkt im Browser erstellen: Schritt für Schritt, mit Live-Vorschau, PDF/A mit eingebetteter E-Rechnung (ZUGFeRD), XRechnung und GiroCode. In der Gratis-App bleiben alle Daten lokal im Browser, sie braucht keinen eigenen Server. Für Konten kommt ein eigener Server (Fastify + MySQL) dazu, siehe [Aufbau](#aufbau).

**▶ Live-Demo: [surhay276.github.io/rechnungs-generator/web/](https://surhay276.github.io/rechnungs-generator/web/)** · Gratis-App auf **[saldwell.com/app/](https://saldwell.com/app/)**

![Rechnungsgenerator am Desktop: Formular links, A4-Vorschau rechts](web/docs/screenshot-desktop.png)

<p>
  <img src="web/docs/screenshot-mobil.png" alt="Mobile Ansicht mit Vorschau und Summenleiste" width="260">
  <img src="web/docs/screenshot-dark.png" alt="Dunkles Design, Schritt Zahlung und Texte" width="560">
</p>

## Aufbau

| Ordner | Inhalt |
|---|---|
| `web/` | Oberfläche der Gratis-App: `index.html`, CSS, Schriften, Bilder (`web/docs/`), UI-Module in `web/js/` |
| `shared/` | Fachlogik ohne DOM (Geld, Steuer, Rechnung, E-Rechnung, PDF, Prüfungen), läuft im Browser und in Node |
| `server/` | Server für Konten (Fastify), Konfiguration nur über Umgebungsvariablen |
| `server/db/` | MySQL: Verbindung, Migrationen, Tests |
| `tests/` | Unit-Tests der Gratis-App und der Fachlogik (`node:test`) |
| `scripts/` | Beispiel-E-Rechnungen, KoSIT-/veraPDF-Auswertung, Versionsnummer, statischer Build |

Lokal starten (Node ≥ 22):

```bash
npm install
npm start                 # Server mit Gratis-App: http://127.0.0.1:3000
npm test                  # Unit-Tests
npm run test:server       # Server-Tests
npm run test:db           # Datenbank-Tests
npm run check:app         # prüft, dass PDFs und XML der Gratis-App byte-gleich bleiben
```

Für die Datenbank `.env.example` nach `.env` kopieren und ausfüllen. Deploy auf Hostinger: [DEPLOY.md](DEPLOY.md). Hinweise für die Entwicklung: [CLAUDE.md](CLAUDE.md).

## Funktionen

**Rechnung erstellen**
- Startet leer: ein Hinweis führt zu den **eigenen Firmendaten** (Einstellungen); ein ausgefülltes Beispiel gibt es per Klick unter *Einstellungen → Beispieldaten ansehen*
- Geführter Ablauf in **drei Schritten** (Rechnungsdetails → Leistungen → Zahlung & Texte), Aufbau angelehnt an Qonto
- **Kundenliste**: Kunden speichern und mit einem Klick übernehmen
- **Adressvorschläge beim Tippen**: Straße eingeben → Vorschlag mit Hausnummer, PLZ und Ort wählen; zur PLZ wird der Ort ergänzt und ein unpassender Ort gemeldet (abschaltbar). Nur Straßen, die mit der Eingabe beginnen; sortiert nach Nähe: zum eigenen Firmensitz oder, **nur mit Einwilligung**, zum aktuellen Standort (auf ca. 1 km gerundet, nie gespeichert, jederzeit widerrufbar)
- **Dokumentarten:** Rechnung, **Abschlagsrechnung**, **Schlussrechnung** (Abschläge mit enthaltener USt werden abgezogen, § 14 Abs. 5 UStG) und **Stornorechnung** mit Verweis auf das Original
- **Zahlungsfrist** per Auswahl (sofort, 7/14/30/45/60 Tage oder eigenes Datum); **Leistungsdatum** ausdrücklich wählbar: wie Rechnungsdatum, eigener Tag oder Zeitraum
- Leistungen mit Einheit, **Netto- oder Bruttopreisen** (der eingegebene Bruttobetrag bleibt auf den Cent der Rechnungsbetrag) und **Rabatt** je Position; Einzelpreise mit bis zu 4 Nachkommastellen
- **Steuerarten je Position:** 19 %, 7 %, steuerfrei nach § 4 (mit Befreiungsgrund), **Reverse-Charge** (§ 13b), **innergemeinschaftliche Lieferung**, **Ausfuhr**, **Differenzbesteuerung** (§ 25a) und Nullsteuersatz, jeweils mit dem Pflichthinweis auf der Rechnung
- Kunden im **Ausland** (Land, USt-IdNr. des Kunden), **Fremdwährung** mit Umsatzsteuer in Euro
- **Rabatt auf den Gesamtbetrag** in Euro oder Prozent, **Skonto**, **Kleinunternehmerregelung** (§ 19 UStG), Hinweis auf die **Aufbewahrungspflicht** (§ 14b UStG)
- **Rechtsform & Handelsregister** (GmbH, UG, AG, KG, e. K. …) mit Registergericht, -nummer und Geschäftsführung in der Fußzeile
- **Nummernkreis frei wählbar** (z. B. `RE-{JJJJ}-{NR}`), numerisch fortgezählt und auf Eindeutigkeit geprüft
- Kopfzeile und Anmerkungen als Vorlage für neue Rechnungen speichern

**Prüfen & Exportieren**
- **Pflichtangaben-Prüfung** nach § 14 Abs. 4 und § 14a UStG: fehlende Angaben werden direkt am Feld markiert, der Export springt dorthin. Fehler blockieren, **Warnungen** (z. B. Datum in der Zukunft, Nummernfolge passt nicht zum Datum) nur Hinweise
- **Kennungen mit Prüfziffer:** IBAN, deutsche USt-IdNr. (ISO 7064), Leitweg-ID (MOD 97-10), USt-IdNr.-Formate aller EU-Länder, Steuernummer (10, 11 oder 13 Ziffern)
- **Plausibilitätsprüfung**: „a“ oder „Test“ fallen auf, Straße braucht eine Hausnummer, PLZ fünf Ziffern. Echte Namen wie „BMW AG“, „O2“, „Coco“ oder „Yılmaz“ bleiben erlaubt
- **GiroCode** (EPC-QR) auf der Rechnung: Kunden scannen ihn mit dem Smartphone und zahlen ohne Abtippen
- **PDF-Export direkt im Programm** als **PDF/A-3b mit eingebetteter E-Rechnung (ZUGFeRD 2 / Factur-X, Profil EN 16931)**. Erfüllt die E-Rechnungspflicht ab 2027/2028 und ist zugleich lesbar. Echte Vektorschrift, A4 nach DIN 5008, Folgeseiten mit wiederholtem Tabellenkopf
- **E-Rechnung im Format XRechnung 3.0** (EN 16931, Syntax CII), z. B. für Behörden mit Leitweg-ID

**Verwalten**
- **Festschreibung:** Beim ersten Export wird die Rechnung nach einer Bestätigung abgeschlossen. Danach ist sie nicht mehr änderbar oder löschbar. Firmendaten, Steuerstatus und Design werden eingefroren; Korrekturen laufen über eine **Stornorechnung**
- **Originale:** PDF und E-Rechnung werden beim Abschließen genau einmal erzeugt und mit SHA-256-Prüfsumme abgelegt (IndexedDB). Spätere Downloads liefern byte-genau das verschickte Dokument, auch nach Programm-Updates
- **Sicherung** als JSON-Datei (inklusive Originale) herunterladen und wieder einspielen; „Daten löschen“ und das Einspielen einer Sicherung lassen abgeschlossene Rechnungen immer unangetastet
- **Rechnungsarchiv** mit Status (Entwurf/Abgeschlossen/Storniert), Duplizieren, Stornieren und Löschen von Entwürfen mit Rückgängig
- **Einstellungen** für Firmendaten, Bankverbindung und **Logo-Upload**
- **Rechnungsdesign:** Farbe per Farbfeld, Farbrad oder Hex-Code, Tabellenkopf gefüllt oder hell. Die Schriftfarbe wird nach WCAG-Kontrast automatisch angepasst, damit auch helle Farben lesbar bleiben
- Vorschau am Desktop als **ganze Seite** mit Zoom (+/−, Strg/⌘ + Mausrad, Touchpad)
- **Heller Standard-Modus und Dark Mode**, mobil optimiert bis 280 px Breite

## Entscheidungen

**Warum ohne Framework?** Die Gratis-App ist klein genug, um sie mit reinem JavaScript sauber zu strukturieren. Kein Build-Schritt, keine Abhängigkeiten im Browser, die veralten, und jede Zeile ist nachvollziehbar. Die Trennung von Logik und Oberfläche übernimmt die Rolle, die sonst ein Framework spielt.

**Warum Geldbeträge in Cent und Eingaben als Text?** In JavaScript ist `0.1 + 0.2 !== 0.3`, und selbst `Number('1.005') * 100` ergibt 100,49999… Die App zerlegt Eingaben deshalb als Text und rechnet mit ganzen Zahlen (Cent, Preise und Mengen in Zehntausendsteln, Produkte als `BigInt`). Gerundet wird kaufmännisch, halbe Werte vom Nullpunkt weg. Deutsches Zahlenformat hat Vorrang: „1.500“ sind eintausendfünfhundert Euro, nicht 1,50 €.

**Wie bleiben Bruttopreise auf den Cent genau?** Wer 99,99 € brutto eingibt, erwartet 99,99 € auf der Rechnung. Die E-Rechnung verlangt aber Steuer = Netto × Satz (Regel BR-CO-17). Die App sucht deshalb den Nettobetrag, bei dem beides aufgeht; nur wo das rechnerisch unmöglich ist (etwa 99,99 € zu 19 %), gleicht ein ausgewiesener Rundungsbetrag von 1 Cent (BT-114) aus.

**Warum Steuer je Steuersatz statt je Zeile?** Wird die Umsatzsteuer je Position gerundet, weicht die Summe schnell um Cents ab. Die App berechnet sie auf die Summe je Steuersatz, so wie es auch die Rechenregeln der E-Rechnung (EN 16931) vorsehen.

**Wie wird ein Gesamtrabatt bei mehreren Steuersätzen verteilt?** Anteilig nach dem Verfahren der größten Reste. So mindert der Rabatt jede Steuerbasis korrekt und die Summe stimmt trotzdem auf den Cent.

**Warum strukturierte Adressen?** Für die E-Rechnung müssen Straße, PLZ und Ort einzeln vorliegen. Freitext-Adressen hätten zu ungültigen Dateien geführt.

**Warum lassen sich abgeschlossene Rechnungen nicht mehr ändern?** Nach den GoBD müssen ausgestellte Rechnungen unveränderbar aufbewahrt werden. Es reicht nicht, nur die Eingabefelder zu sperren: Würden Firmendaten aus den aktuellen Einstellungen gelesen, könnte eine spätere Adressänderung alte Rechnungen nachträglich verfälschen. Deshalb speichert die App beim Abschließen eine eingefrorene Kopie dieser Angaben direkt an der Rechnung (getestet in `tests/invoice.test.js`).

**Warum CII statt UBL?** ZUGFeRD bettet die E-Rechnung in der Syntax CII ins PDF ein. Mit CII auch für die XRechnung gibt es eine einzige Quelle für beide Formate: dieselben Daten, dieselben Regeln, nur eine andere Kennung.

**Warum Originale statt Neuberechnung?** Nach GoBD muss das versendete Dokument unverändert aufbewahrt werden. Würde die App ein altes PDF bei jedem Download neu berechnen, könnte ein späteres Programm-Update das Ergebnis verändern. Deshalb wird beim Abschließen jedes Dokument genau einmal erzeugt und mit Prüfsumme abgelegt.

**Was hat die offizielle Prüfung gezeigt?** Der KoSIT-Validator hat anfangs drei von vier Beispiel-Rechnungen abgelehnt: Regel BR-CO-26 verlangt eine Verkäuferkennung, eine reine Steuernummer reicht dafür nicht. Ohne USt-IdNr. (z. B. als Kleinunternehmer) übermittelt die App die Steuernummer deshalb zusätzlich als Verkäuferkennung (BT-29). Seitdem werden alle Varianten angenommen.

**Warum ein eigener PDF-Generator statt Druckdialog oder Bibliothek?** Über `window.print()` hängt das Ergebnis vom Browser ab (Ränder, Kopf-/Fußzeilen, Dateiname), und der Nutzer muss sich durch den Druckdialog klicken. Bibliotheken wie jsPDF + html2canvas machen aus der Seite ein Bild, unscharf und ohne kopierbaren Text. `shared/pdf.js` schreibt das PDF selbst (~300 Zeilen): Inter wird als TrueType-Teilmenge eingebettet (`Identity-H` + `ToUnicode`, damit auch ş, ğ, ı funktionieren und Text kopierbar bleibt), Streams werden mit der eingebauten `CompressionStream` komprimiert. Vorschau und PDF bauen auf demselben Datenmodell (`shared/view.js`) auf. So kann nichts auseinanderlaufen.

**Wie erkennt die App Quatsch-Eingaben, ohne echte Namen auszusperren?** Statt einer Liste erlaubter Namen prüft sie typische Fehlermuster: zu wenige Buchstaben, Platzhalter („Test“, „asdf“), Tastaturreihen, vier gleiche Buchstaben in Folge (drei gibt es: „Schifffahrt“), sich wiederholende Silben und lange Wörter ohne Vokal („hjkgfd“). Kurze Abkürzungen wie „BMW“ oder „KPMG“ bleiben erlaubt. Die Unit-Tests halten beide Seiten fest.

**Warum keine Daten auf einem Server (Gratis-App)?** Rechnungsdaten sind sensibel. In der Gratis-App bleibt alles im `localStorage` des Browsers, Schriften und die QR-Bibliothek werden lokal ausgeliefert. Rechnungsdaten gehen nie an Dritte. Die einzige Ausnahme ist bewusst klein gehalten und abschaltbar: Für Adressvorschläge wird nur der gerade getippte Adresstext abgefragt. Der Server für Konten ist ein eigener, getrennter Teil; die Gratis-App funktioniert weiter ohne ihn.

## Technische Umsetzung

| Bereich | Umsetzung |
|---|---|
| Architektur | Rechenlogik (`shared/invoice.js`) ohne DOM, vollständig getestet; Oberfläche in `web/js/app.js`; Server (Fastify) in `server/` |
| E-Rechnung | XRechnung 3.0 und ZUGFeRD/Factur-X (EN 16931) in der Syntax CII; bei jedem Push prüft die CI **18 Sonderfälle** (Reverse-Charge, EU-Lieferung, Ausfuhr, § 4, § 25a, Bruttopreise mit Rundung, Storno, Abschlag, Schlussrechnung, Fremdwährung …) mit dem **offiziellen KoSIT-Validator** |
| PDF/A | Eigener PDF-Schreiber erzeugt PDF/A-3b (XMP-Metadaten, sRGB-Profil, eingebettete XML als „Associated File“); die CI prüft alle 18 ZUGFeRD-PDFs mit **veraPDF** |
| GiroCode | Inhalt nach EPC069-12 (Version 002, UTF-8); QR-Code über [qrcode-generator](shared/vendor/README.md) (MIT), lokal eingebunden |
| Sicherheit & Datenschutz | Strenge Content-Security-Policy (keine Inline-Skripte), Ausgabe nur über `textContent`, XML-Werte werden escaped und von Steuerzeichen bereinigt. Einzige externe Anfragen: Adressvorschläge (nur der getippte Adresstext geht an [Photon](https://photon.komoot.io) (OpenStreetMap) und die [OpenPLZ API](https://www.openplzapi.org)) und Wechselkurse (nur Währung und Datum an die [Frankfurter API](https://frankfurter.dev), EZB-Referenzkurse); in den Einstellungen abschaltbar. Standort nur nach Einwilligungsdialog + Browser-Freigabe (Art. 6 Abs. 1 lit. a DSGVO, § 25 TDDDG), gerundet und nur im Arbeitsspeicher |
| PDF | Eigener PDF-Schreiber (`shared/pdf.js`) + Layout (`shared/invoice-pdf.js`); Inter als eingebettete Teilmenge (`shared/fonts/inter-pdf-*.ttf`, erzeugt mit `scripts/build-pdf-fonts.py`) |
| Tests | 74 Unit-Tests mit `node:test` (dazu Server- und Datenbank-Tests): Zahlenformat und Rundung, Bruttopreise (alle Beträge bis 50 €), Rabattverteilung, Steuerarten, Skonto, Nummernkreis, Prüfziffern, Pflichtangaben, XML-Summen, PDF/A-Aufbau, Storno |
| Barrierefreiheit | Geprüft mit axe-core ohne Befunde (hell & dunkel, Desktop & Handy): Kontraste nach WCAG AA, Touch-Ziele ≥ 44 px, beschriftete Felder, Fehler per `aria-invalid`/`aria-describedby`, sichtbarer Fokus, `prefers-reduced-motion` |
| CI/CD | GitHub Actions: Unit-Tests + E-Rechnungs-Prüfung (Validator per Prüfsumme gesichert), Gratis-App über GitHub Pages und als statische Kopie auf saldwell.com/app/ (`npm run build:static`), Server auf Hostinger ([DEPLOY.md](DEPLOY.md)) |
| Aktualität | Die Seite fragt beim Öffnen `web/version.json` am Cache vorbei ab und lädt sich bei einer neueren Version einmal frisch. So sieht niemand eine veraltete Version (`node scripts/bump-version.mjs` zählt alle Versionsangaben hoch) |

```
rechnungs-generator/
├── web/                            # Gratis-App im Browser
│   ├── index.html · 404.html       # Aufbau: Schritte, Vorschau, Seitenfenster
│   ├── version.json                # Versionsabgleich gegen veraltete Caches
│   ├── css/style.css               # Tokens (hell/dunkel), Layout, Druck-Layout
│   ├── docs/                       # Screenshots, Vorschaubild
│   └── js/
│       ├── app.js                  # Hauptansicht: Formular, Schritte, Prüfmeldungen, Export
│       ├── store.js · originals.js # Speicherstand (localStorage) · Originale (IndexedDB)
│       ├── export.js · preview.js  # Dokumente erzeugen, Sicherung · Vorschau und Zoom
│       ├── settings-panel.js · archive-panel.js
│       └── ui.js · boot.js · address.js
├── shared/                         # Fachlogik ohne DOM (Browser und Node, vollständig getestet)
│   ├── invoice.js                  # bündelt die Fachlogik:
│   ├── money.js                    #   Zahlen einlesen, centgenau runden, formatieren
│   ├── tax.js                      #   Steuerarten, Länder, Währungen, Dokumentarten, Rechtsformen
│   ├── calc.js                     #   Positionen, Rabatte, Steuer-Aufstellung, Brutto/Netto, Skonto
│   ├── dates.js · numbering.js     #   Datum, Fälligkeit, Leistungsdatum · Nummernkreis
│   ├── checks.js · validate.js     #   Einzelprüfungen · Pflichtangaben (Fehler und Warnungen)
│   ├── einvoice.js                 #   E-Rechnung CII (XRechnung + ZUGFeRD)
│   ├── girocode.js · lock.js       #   GiroCode · Festschreibung, Storno
│   ├── view.js                     # Rechnungsinhalt als Datenmodell: Grundlage für Vorschau und PDF
│   ├── pdf.js · invoice-pdf.js     # PDF/A-3-Schreiber · Layout der Rechnung
│   ├── color.js · fx.js · samples.mjs
│   ├── assets/sRGB.icc             # Farbprofil für PDF/A (gemeinfrei)
│   ├── fonts/inter-pdf-*.ttf       # Schriften fürs PDF (Inter, OFL)
│   └── vendor/                     # QR-Bibliothek (MIT)
├── server/                         # Fastify-Server für Konten
│   └── db/                         # MySQL: Verbindung, Migrationen
├── scripts/                        # E-Rechnungs-/ZUGFeRD-Beispiele, Prüfberichte, statischer Build
└── tests/                          # Unit-Tests
```

## Onboarding

Zwei Wege, beide fragen nur die Pflichtangaben nach § 14 Abs. 4 UStG (Name, Anschrift, Steuernummer oder USt-IdNr.) und Kleinunternehmer ja/nein (§ 19 UStG). Geprüft wird mit derselben Logik wie beim Export (`shared/firma-minimum.js` nutzt `checkInvoice`).

| Weg | Ablauf | Module |
|---|---|---|
| Gast (ohne Konto) | Willkommensfenster beim allerersten Besuch: Begrüßung, Firmendaten, kurzer Erfolgsmoment. Wer es überspringt, wird erst beim Export gefragt: Fehlen Angaben zur eigenen Firma, fragt ein kleines Fenster genau diese ab (Pflichtangaben wie im Willkommensfenster, bei der E-Rechnung dazu E-Mail, Telefon, IBAN) und macht danach mit dem Export weiter. Rechtsform und Registerangaben (GmbH, UG …) ergänzt man danach in den Einstellungen. Nach dem ersten Export einmal die Karte „Deine erste Rechnung ist fertig“ | `web/js/onboarding.js`, `web/js/fehlende-angaben.js`, `web/js/feld-meldung.js` |
| Konto (nach der Registrierung) | `konto/willkommen.html`: 1. Daten aus diesem Browser übernehmen (nur wenn die Gratis-App hier Daten hat), 2. Deine Firma, 3. Bezahlt werden (IBAN, Zahlungsziel, optional). Danach aufs Dashboard, dort die Karte „Einrichtung“ mit dem offenen Rest | `konto/js/willkommen.js`, `einrichtung-logik.js` (ohne DOM), `gast-uebernahme.js`, `einrichtung-karte.js` |

Gemeinsam genutzt: Steuernummer oder USt-IdNr. in einem Feld (`teileSteuerkennung`, `wendeSteuerkennungAn` in `shared/firma-minimum.js`) und die Bausteine zum Hochladen (`konto/js/cloud-upload.js`), die auch die Cloud-Brücke verwendet. Die Übernahme lädt über dieselben Routen wie die Brücke (`PUT /api/rechnungen/:id`, `/api/kunden/:id`, `/api/firma/einstellungen`), mit denselben Grenzen und demselben gemerkten Stand. So entsteht nichts doppelt.

Speicher im Browser (nur technisch notwendig, § 25 Abs. 2 Nr. 2 TDDDG):

| Schlüssel | Inhalt |
|---|---|
| `rechnungen:v3` | Speicherstand der Gratis-App |
| `saldwell:cloud:v1` | gemerkter Stand der Cloud-Brücke, je Person |
| `saldwell:onboarding:v1` | Merker des Gast-Onboardings (gesehen, erledigt, erster Export) |
| `saldwell:cloud:uebernahme`, `saldwell:gast:abgelegt` | Wahl „Übernehmen“ oder „Neu starten“, bei „Neu starten“ der beiseitegelegte Gaststand |

Die ersten drei stehen in `shared/speicher-schluessel.js`, die beiden letzten in `konto/js/einrichtung-logik.js`.

API (nur angemeldet mit bestätigter E-Mail): `GET /api/konto/einrichtung` liefert `{ schritte: [{ key, erledigt, optional }], ausgeblendet, fertig }`, `PUT /api/konto/einrichtung` nimmt `{ erledigt?, ausgeblendet?, uebernahme? }`. Gespeichert wird nur, was sich nicht aus den Daten ableiten lässt (`users.onboarding`, Migration `007_einrichtung.sql`). Logik: `server/einrichtung/schritte.js`.

Tests: `tests/onboarding.test.js`, `firma-minimum.test.js`, `fehlende-angaben.test.js`, `feld-meldung.test.js`; `server/test/einrichtung-unit.test.js`, `einrichtung-db.test.js`, `gast-uebernahme-unit.test.js`, `gast-uebernahme-db.test.js`, `cloud-upload.test.js`.

Auf dem Server gibt es Rechnungen nur noch mit Konto: `/` und `/index.html` (auch mit Query wie `/?neu=rechnung`) leiten ohne gültige Sitzung mit 302 nach `/konto/anmelden.html` um, eine Query kommt als `?weiter=` mit (`server/konto-seiten.js`). Konto-Seiten und Dateien der App bleiben öffentlich.

Ende-zu-Ende-Prüfung (ohne Konto: Umleitung zur Anmeldung; Konto mit Übernahme und Dashboard) gegen einen lokal gestarteten Server mit Playwright/Chromium: `DB_HOST=127.0.0.1 DB_USER=… DB_PASSWORD=… DB_NAME=saldwell_test npm run test:e2e` (`scripts/e2e-onboarding.mjs`).
Die Datenbank muss „test“ im Namen tragen, Migrationen laufen automatisch, angelegte Nutzer und Firmen werden danach gelöscht.
Bei Fehlern: Exit-Code 1 und Bildschirmfotos in einem Temp-Ordner (Pfad steht in der Ausgabe).

## Lokal starten

```bash
git clone https://github.com/Surhay276/rechnungs-generator.git
cd rechnungs-generator
npm install
npm start                                   # Server: http://127.0.0.1:3000
npm test                                    # Unit-Tests (Node ≥ 22)
node scripts/xrechnung-samples.mjs out/ --pdf   # Beispiel-E-Rechnungen + ZUGFeRD-PDFs erzeugen
```

> Portfolio-Projekt. Ersetzt keine Buchhaltungssoftware oder steuerliche Beratung. Beispieldaten und die Muster-IBAN sind fiktiv. Die E-Rechnungen werden technisch mit dem offiziellen [KoSIT-Validator](https://github.com/itplr-kosit/validator) geprüft; ob eine Rechnung inhaltlich und steuerlich korrekt ist, hängt von den eingegebenen Daten ab.

---

Entwickelt von **Hüseyin Surhay Yilmaz** · Lizenz: MIT
