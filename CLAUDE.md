# CLAUDE.md

Hinweise für künftige Claude-Sitzungen in diesem Repository.

Saldwell: Rechnungen und E-Rechnungen (XRechnung, ZUGFeRD) für DE/EU, nach §14 UStG und GoBD.
Es gibt zwei Teile: die **Gratis-App** im Browser (Vanilla-JS, ES-Module, ohne Abhängigkeiten)
und den **Server** (Fastify + MySQL) für Konten. Node 22, `"type": "module"`.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `web/` | Oberfläche der Gratis-App: `index.html`, `404.html`, `version.json`, `css/`, `fonts/`, `docs/` (Bilder), `js/` mit DOM-/UI-Modulen (app, boot, ui, preview, export, konto-wege, archive-panel, address, store, originals) |
| `shared/` | Reine Logik ohne DOM, läuft im Browser und in Node: money, tax, calc, invoice, einvoice, pdf, invoice-pdf, view, validate, checks, girocode, dates, numbering, color, fx, lock, samples, firma-minimum (Mindestangaben fürs Onboarding), speicher-schluessel (localStorage-Schlüssel), `vendor/` (QR), `assets/`, `fonts/` |
| `server/` | Fastify-App (`index.js` Einstieg, `app.js`, `config.js` liest nur Umgebungsvariablen), Tests in `server/test/` |
| `server/auth/`, `server/mail/`, `server/daten/`, `server/import/` | Phase D: Konto (Sitzungen, scrypt, CSRF), E-Mail (nodemailer, Vorlagen DE/EN/TR), Cloud-Daten mit Free-Grenze, Umzug (Sicherung, Kunden-CSV aus sevdesk/Lexware). `server/lib/` mit IDs und Fehlern |
| `server/firmen/`, `server/team/`, `server/datev/`, `server/mahnung/` | Phase G (Pro): aktive Firma und Rollen-Hook (Steuerberater nur lesend), Team-Einladungen, DATEV-Export, Mahnstufen mit Verzugszinsen. Vertrag: `server/pro/README.md`. Basiszinssatz in `server/mahnung/zinsen.js` jeweils zum 1.1. und 1.7. nachtragen |
| `server/abo/` | Phase H: Abo und Zahlung. Planlogik (Abo gehört dem Inhaber, `companies.plan` = wirksamer Tarif, nur über `planAktualisieren` setzen), 30 Tage Testphase, Stripe per `fetch` ohne SDK, Webhooks, Kündigungs- und Widerrufsknopf, eigene Abo-Rechnungen als E-Rechnung. Vertrag: `server/abo/README.md`, Einrichtung: `DEPLOY.md` „Bezahlung mit Stripe“. Seiten `konto/abo.html`, `kuendigen.html`, `widerrufen.html` |
| `server/betrieb/` | Phase I: verschlüsselte Datenbank-Sicherung (`sicherung.js`, Zeitplan-Job, 14 Tage plus 12 Monate), interne Routen `/api/intern/betrieb/status` und `/sicherung` (`routen.js`, `BETRIEB_TOKEN`). Skripte `scripts/sicherung-erstellen.mjs`, `scripts/sicherung-zurueckspielen.mjs`, Überwachung `.github/workflows/betrieb.yml`, Abholung per Vorlage `betrieb/sicherung-abholen.yml` nur im privaten Repo. Einrichtung: `DEPLOY.md` „Sicherung und Überwachung“ |
| `konto/` | Konto-Seiten unter `/konto/` (nur Server, nicht Teil der Gratis-App). `server/konto-seiten.js` fügt beim Ausliefern von `/` die Cloud-Brücke (`konto/js/cloud-bruecke.js`) ein; `web/index.html` bleibt unverändert. Konto-HTML/JS/CSS versioniert `server/konto-assets.js` beim Ausliefern (Hash als `?v=`, modulepreload, Brotli): in `konto/` nie `?v=` von Hand setzen, relative Imports einfach als `./x.js` schreiben. Messung: `scripts/messe-konto.mjs` |
| `umzug/` | Umzugsseite, die nach dem Wechsel zur Konto-App statt der alten Gratis-App unter saldwell.com/app/ liegt: sichert den localStorage im Format der App-Sicherung und führt zur Registrierung. Bauen mit `APP_URL=… npm run build:umzug` (nach `dist-umzug/`), siehe `DEPLOY.md` |
| `server/db/` | Datenbank: Verbindung (`pool.js`), `migrations/`, Runner, Tests in `server/db/test/` |
| `tests/` | Unit-Tests mit `node:test` für App und Shared-Logik, `fixtures/` (u. a. Referenz-Hashes der Gratis-App) |
| `scripts/` | Beispiele, KoSIT-/veraPDF-Auswertung, Versionsnummer, `build-static.mjs`, `check-app-unchanged.mjs` |

### Import-Regel

- Module in `web/js/` importieren Shared-Module immer mit `../../shared/<name>.js`.
  Das löst im Dateisystem und im Browser gleich auf: unter GitHub Pages (`/web/js/../../shared` → `/shared`)
  und am Server (liefert `web/` unter `/` und `shared/` unter `/shared/` aus).
- Shared-Module untereinander: `./<name>.js`. Shared-Module importieren nie aus `web/` oder `server/`.
- Tests importieren aus `../shared/` bzw. `../web/js/`.
- Für statische Kopien schreibt `scripts/build-static.mjs` die Pfade um (siehe unten). Nie von Hand.

## Befehle

```bash
npm install
npm start                 # Server: http://127.0.0.1:3000 (liest optional .env)
npm run dev               # Server mit --watch
npm test                  # Unit-Tests (tests/*.test.js)
npm run test:server       # Server-Tests
npm run test:db           # Datenbank-Tests
npm run db:migrate        # Migrationen ausführen (braucht DB_* Variablen)
npm run build:static      # statische Gratis-App nach dist/
npm run check:app         # Gratis-App unverändert? (SHA-256 der Beispiel-XML/PDFs gegen Referenz)
```

E-Rechnungen prüfen wie in der CI (`.github/workflows/ci.yml`):

```bash
# KoSIT-Validator (XRechnung 3.0), braucht Java 21 und Validator + Konfiguration aus ci.yml
node scripts/xrechnung-samples.mjs xrechnung-out
node scripts/abo-rechnung-samples.mjs xrechnung-out   # eigene Abo-Rechnungen (Phase H)
java -jar validationtool-1.5.0-standalone.jar -s config/scenarios.xml -r config -o reports xrechnung-out/*.xml
node scripts/check-kosit-reports.mjs reports "$(ls xrechnung-out/*.xml | wc -l)"

# veraPDF (PDF/A-3b), Image-Prüfsumme wie in ci.yml
node scripts/xrechnung-samples.mjs zugferd-out --pdf
node scripts/abo-rechnung-samples.mjs zugferd-out --pdf
docker run --rm -v "$PWD/zugferd-out/zugferd:/data" verapdf/cli@sha256:<siehe ci.yml> --flavour 3b --format text /data/ > verapdf.txt
node scripts/check-verapdf.mjs verapdf.txt "$(ls zugferd-out/zugferd/*.pdf | wc -l)"
```

## Regeln

- **Keine Secrets** in Code, Tests, Commits oder Doku. Nur Umgebungsvariablen; `.env.example` enthält nur Platzhalter, `.env` wird nie committet.
- **Datenbank `u351395996_surhay_admin` nie anfassen**: nicht lesen, nicht migrieren, nicht als Test-DB nutzen. Test und Produktion haben jeweils eine eigene Datenbank. Aus der App immer `DB_HOST=127.0.0.1`.
- **Strenge CSP** bleibt: keine Inline-Skripte, keine Inline-Event-Handler, keine externen Skripte; Ausgabe ins DOM nur über `textContent`.
- **Geld in Cent** (ganze Zahlen), Preise und Mengen in Zehntausendsteln, Produkte als `BigInt`. Nie mit Gleitkomma rechnen.
- **Gratis-App bleibt byte-gleich**: gleiche Optik, gleiche PDFs und XML bis aufs Byte. Vor jedem Commit, der `web/` oder `shared/` berührt: `npm test` und `npm run check:app`.
- **Texte** auf Deutsch, Nutzer in der Du-Form, **keine Gedankenstriche** (lieber Punkt, Komma oder Doppelpunkt). Code-Kommentare auf Deutsch wie im Bestand.
- `package.json` nur bewusst ändern; der Browser-Teil bekommt keine Abhängigkeiten.
- Deploy des Servers: siehe `DEPLOY.md`.

## saldwell.com/app (seit Kontopflicht)

Rechnungen gibt es nur noch mit Konto. Die App aus `web/` läuft nur über den Server (ohne Sitzung leitet `/` zur Anmeldung um).
`npm run build:static` nicht mehr nach saldwell.com/app/ kopieren: ohne Server wäre das ein Editor ohne Konto und ohne Einstellungen.
Bis die Konto-App in Produktion läuft, bleibt dort die alte Kopie. Danach ersetzt die Umzugsseite (`npm run build:umzug`) den Ordner `app/` im Website-Branch, siehe „Produktion mit Kontopflicht“ in `DEPLOY.md`.
