# Deploy auf Hostinger

Kurze Anleitung für den Server (Fastify, `server/index.js`) im Tarif **Business Web Hosting**.
Die Gratis-App auf saldwell.com/app/ ist davon getrennt (statische Kopie, siehe `CLAUDE.md`).

## Überblick

| Umgebung | Adresse | Branch | Datenbank |
|---|---|---|---|
| Test | test.saldwell.com | ein eigener Test-Branch (z. B. `claude/project-thread-zb90jz`) | eigene, neue Test-Datenbank |
| Produktion (später) | z. B. app.saldwell.com | `main` | eigene Produktions-Datenbank |

**Wichtig:** Die Datenbank `u351395996_surhay_admin` wird **nie** verwendet, auch nicht zum Testen.
Für Test und Produktion legst du jeweils eine eigene, neue Datenbank mit eigenem Benutzer an.

## Was Hostinger bietet (Stand Dezember 2026)

- Node.js-Web-Apps gibt es in den Tarifen Single, Premium, Business/Unlimited und Cloud. Jede App zählt als eine Website.
- Node-Versionen 18, 20, 22 und 24. Wir nehmen **22**.
- Hostinger installiert die Pakete, führt einen Build-Befehl aus (falls gesetzt) und startet die **Einstiegsdatei**. Stürzt die App ab, startet Hostinger sie neu.
- Jeder Push auf den eingestellten Branch baut und deployt neu (Auto-Deploy, abschaltbar).
- Für Pull Requests baut Hostinger auf Wunsch eine Vorschau (abschaltbar unter dem Drei-Punkte-Menü neben **Redeploy**).
- Unter **Deployments** stehen alle Builds; ein früherer Build lässt sich sofort wiederherstellen (Rollback).
- Grenzen im Business-Tarif: 120 Prozesse/Threads und 60 gleichzeitige Zugriffe für **alle** Websites zusammen, eine Anfrage darf höchstens 120 Sekunden dauern. RAM und CPU stehen in hPanel unter **Details** (Unlimited: 3 GB RAM, 2 Kerne).
- MySQL läuft auf demselben Server: aus der App immer `127.0.0.1`, Port `3306`. Nicht `localhost` (wird unter Node zu IPv6 `::1`, dann kommt „Access denied“) und nicht den Hostnamen `srvNNNN.hstgr.io` (nur für Zugriffe von außen).

## Test-Umgebung einrichten (einmalig, in hPanel)

1. **Datenbank anlegen:** Websites → saldwell.com verwalten → Datenbanken → neue MySQL-Datenbank, z. B. `u351395996_saldwell_test`, mit eigenem Benutzer und starkem Passwort. Passwort nur im Passwort-Manager aufbewahren.
2. **Subdomain als eigene Website anlegen:** Websites → **Website erstellen** → **Web App**. Als Domain `test.saldwell.com` eintragen. Die Subdomain muss eine eigene Website sein, kein Unterordner.
3. **GitHub verbinden:** „Git-Repository importieren“, GitHub autorisieren, Repository `Surhay276/rechnungs-generator` wählen. Pro Hosting-Tarif geht nur ein GitHub-Konto.
4. **Build-Einstellungen:**
   - Framework: **Fastify** (oder „Other“)
   - Node-Version: **22.x**, Laufzeit: Node.js
   - Root directory: `.`
   - Branch: der Test-Branch
   - Package manager: **npm**
   - Build-Befehl: leer lassen (es gibt nichts zu bauen)
   - Einstiegsdatei: **`server/index.js`** (das ist dasselbe, was `npm start` startet)
5. **Umgebungsvariablen** eintragen (Liste unten). Hostinger übernimmt die Namen aus `.env.example` automatisch, du trägst nur die Werte ein.
6. **Deploy** klicken und die Build-Logs ansehen.
7. **Migrationen** einmal ausführen (siehe unten), danach im Drei-Punkte-Menü **Restart**.
8. Prüfen: `https://test.saldwell.com/` öffnet die App.

## Umgebungsvariablen

Nur Namen und Bedeutung. Echte Werte stehen ausschließlich in hPanel, nie im Repository.

| Name | Bedeutung |
|---|---|
| `NODE_ENV` | `production` auf Hostinger (strenge Einstellungen, Logs ohne Entwicklerausgaben) |
| `APP_ENV` | Art der Umgebung. Nur auf dem echten Produktionsserver `production`. Bei jedem anderen Wert oder ohne Angabe (z. B. `test` auf test.saldwell.com) sperrt der Server Suchmaschinen: Header `X-Robots-Tag: noindex, nofollow` auf jeder Antwort und `/robots.txt` mit `Disallow: /`. Unabhängig von `NODE_ENV` |
| `PORT` | Port, auf dem der Server lauscht. Setzt Hostinger in der Regel selbst; nur eintragen, wenn die App sonst nicht erreichbar ist |
| `HOST` | Adresse zum Lauschen. Leer lassen: in Produktion gilt `0.0.0.0` |
| `APP_ORIGIN` | Öffentliche Adresse der App, z. B. `https://test.saldwell.com`. **Pflicht für das Konto**: daraus entstehen die Links in den E-Mails, und die CSRF-Prüfung vergleicht damit |
| `WEITERLEITUNG_HOSTS` | Optional. Zweitdomains, die dauerhaft (301, bei POST 308) auf `APP_ORIGIN` weiterleiten, Pfad und Abfrage bleiben. Ohne Angabe: `app.saldwell.de,www.app.saldwell.de`. Leer gesetzt schaltet die Weiterleitung ab |
| `DB_HOST` | immer `127.0.0.1` |
| `DB_PORT` | `3306` |
| `DB_USER` | Datenbank-Benutzer der jeweiligen Umgebung |
| `DB_PASSWORD` | Passwort dieses Benutzers |
| `DB_NAME` | Name der Datenbank der jeweiligen Umgebung (nie `u351395996_surhay_admin`) |
| `SMTP_HOST` | `smtp.hostinger.com`. Ohne Angabe sendet der Server keine E-Mails, sondern loggt nur Empfänger und Betreff |
| `SMTP_PORT` | `465` (TLS, Standard). Alternativ `587` (STARTTLS, dann ist TLS trotzdem Pflicht) |
| `SMTP_USER` | Adresse des Postfachs, `kontakt@saldwell.com` |
| `SMTP_PASSWORD` | Passwort dieses Postfachs. Nur in hPanel eintragen, nie im Repository |
| `MAIL_FROM` | Absender, Standard `Saldwell <kontakt@saldwell.com>`. Muss zum Postfach passen |
| `SMTP_SECURE` | Optional: `1` oder `0` erzwingt den TLS-Modus, sonst ergibt er sich aus dem Port |
| `STRIPE_SECRET_KEY` | Geheimer Stripe-Schlüssel, `sk_test_…` (Testmodus) bzw. `sk_live_…`. Ohne: kein Kauf möglich. Siehe „Bezahlung mit Stripe“ |
| `STRIPE_WEBHOOK_SECRET` | Signatur-Secret `whsec_…` des Webhook-Endpunkts `/api/abo/webhook` |
| `GRUENDER_MAX` | Optional: Zahl der Abos zum Gründerpreis, Standard `100` |
| `TARIFE_DURCHSETZEN` | `1` = Sperren und Testphase an. Erst setzen, wenn Stripe fertig eingerichtet ist |
| `SICHERUNG_SCHLUESSEL` | 32 Byte, base64 (`openssl rand -base64 32`). Verschlüsselt die tägliche Datenbank-Sicherung. Fehlt er, macht der Server keine Sicherung (Warnung im Log). Ohne diesen Schlüssel lässt sich keine Sicherung wiederherstellen. Siehe „Sicherung und Überwachung“ |
| `SICHERUNG_ORDNER` | Optional. Zielordner der Sicherungen. Standard: `../saldwell-sicherungen` neben dem App-Ordner (nicht im App-Ordner, damit ein Deploy sie nicht löscht) |
| `SICHERUNG_AUS` | Optional. `1` schaltet den Sicherungsjob ab |
| `BETRIEB_TOKEN` | Mindestens 32 Zeichen. Bearer-Token für `/api/intern/betrieb/status` und `/api/intern/betrieb/sicherung`. Ohne oder mit falschem Token antworten beide mit 404 |

Nach einer Änderung an den Variablen reicht ein **Restart**, ein neuer Build ist nicht nötig.

## E-Mail (Konto)

Für Bestätigung der E-Mail-Adresse und Passwort-Reset sendet der Server E-Mails über das Hostinger-Postfach **kontakt@saldwell.com** (SMTP, nodemailer).

1. In hPanel unter E-Mails prüfen, dass das Postfach `kontakt@saldwell.com` existiert (sonst anlegen) und ein starkes Passwort hat.
2. In den Umgebungsvariablen der Website `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` und `MAIL_FROM` eintragen. Das Passwort nur in hPanel eintragen, nie in Code, Commits oder Chats.
3. `APP_ORIGIN` auf die öffentliche Adresse setzen (z. B. `https://test.saldwell.com`), sonst zeigen die Links in den E-Mails ins Leere.
4. Restart, dann ein Testkonto registrieren und prüfen, ob die Bestätigungsmail ankommt (auch im Spam-Ordner nachsehen).

Fehlt `SMTP_HOST`, startet der Server trotzdem: E-Mails werden dann nicht gesendet, im Log stehen nur Empfänger und Betreff (keine Links). Lokal ohne `NODE_ENV=production` erscheint der ganze Text samt Link in der Konsole.

## Automatisches Aufräumen (Konto)

Der Server räumt selbst auf: eine Minute nach dem Start und dann alle 6 Stunden (`server/auth/aufraeumen.js`). Gelöscht werden Konten, deren E-Mail nach 7 Tagen noch nicht bestätigt ist, samt Sitzungen, Token und eigener Firma, aber nur, wenn die Firma weder Rechnungen noch Kunden noch weitere Mitglieder hat. Dazu abgelaufene Sitzungen sowie abgelaufene oder benutzte E-Mail-Token (älter als 3 Tage).
Nichts einzurichten. Jeder Lauf steht als `konto.unbestaetigt_geloescht` in `audit_log`, Fehler nur im Log. Registrierungen sind zusätzlich begrenzt: 5 pro Stunde je IP und je E-Mail, 200 pro Stunde insgesamt (danach `429 rate_limited`).

## Migrationen (`npm run db:migrate`)

Die Migrationen liegen in `server/db/` und laufen mit `npm run db:migrate`. Bereits ausgeführte Migrationen werden übersprungen, ein zweiter Aufruf schadet also nicht.

Einfachster Weg (so läuft test.saldwell.com): Umgebungsvariable `DB_MIGRATE_ON_START=1` setzen. Dann prüft der Server bei jedem Start die Migrationen und wendet neue an, bevor er Anfragen annimmt. Schlägt eine Migration fehl, startet der Server nicht.

Alternativ **per SSH** nach jedem Deploy, der neue Migrationen enthält:

1. In hPanel SSH-Zugang aktivieren (Erweitert → SSH-Zugang) und verbinden.
2. In den App-Ordner wechseln, meist `domains/test.saldwell.com/public_html` (genauen Pfad im Dateimanager prüfen).
3. Die Variablen aus hPanel stehen in der SSH-Sitzung nicht automatisch bereit. Deshalb einmalig eine Datei `.env` im App-Ordner anlegen (Rechte `600`, wird nie committet, steht in `.gitignore`), oder die Variablen nur für diesen Befehl mitgeben.
4. `npm run db:migrate` ausführen und die Ausgabe prüfen.
5. App neu starten: Drei-Punkte-Menü → **Restart**, oder per SSH `touch tmp/restart.txt`.

Nicht als Build-Befehl eintragen: Der Build läuft in einer eigenen Umgebung, und ein Fehler beim Build soll nie halb migrierte Daten hinterlassen.

## Produktion mit Kontopflicht

Ziel: Rechnungen gibt es nur noch mit Konto. Heute laufen Konten nur auf test.saldwell.com, unter saldwell.com/app/ liegt die alte statische Gratis-App (Daten nur im localStorage von saldwell.com). Für den Livegang:

1. **Eigene Node.js-Website `app.saldwell.com`** in hPanel anlegen (Web App, wie bei der Test-Umgebung oben), Branch `main`, Einstiegsdatei `server/index.js`, Node 22, kein Build-Befehl. PR-Vorschauen ausschalten.
   Warum eine Subdomain statt `saldwell.com/app/`: saldwell.com ist eine statische Website aus einem anderen Branch. Eine Node.js-App ist bei Hostinger immer eine eigene Website mit eigener Domain, ein Unterordner einer statischen Seite geht nicht. Der Server erwartet außerdem, unter `/` zu laufen (`/konto/`, `/api/`, `/shared/`), Cookies und CSRF-Prüfung hängen an genau einer Herkunft (`APP_ORIGIN`), und Website und App lassen sich getrennt deployen und zurückrollen.
2. **Eigene Produktions-Datenbank** mit eigenem Benutzer und starkem Passwort (nicht die Test-DB, nie `u351395996_surhay_admin`). Vor jedem Deploy mit Migrationen eine Sicherung in hPanel anlegen.
3. **Umgebungsvariablen** (nur Namen, Werte nur in hPanel; Bedeutung siehe Tabelle oben):
   - Pflicht: `NODE_ENV=production`, `APP_ENV=production` (nur hier, sonst sperrt der Server Suchmaschinen), `APP_ORIGIN=https://app.saldwell.com`, `DB_HOST=127.0.0.1`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`
   - E-Mail: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, optional `SMTP_SECURE`. Ohne `SMTP_HOST` kommen keine Bestätigungsmails an, dann kann sich niemand registrieren.
   - Migrationen: `DB_MIGRATE_ON_START=1` (oder per SSH, siehe unten)
   - Optional: `PORT`, `HOST`, `DB_POOL_SIZE`, `DB_SSL`, `DB_ALLOW_PUBLIC_KEY_RETRIEVAL`, `ZEITPLAN_TOKEN` (Cron von außen für `POST /api/intern/zeitplan`), `ZEITPLAN_AUS`, `TARIFE_DURCHSETZEN` (siehe Tarife unten)
   - Sicherung: `SICHERUNG_SCHLUESSEL` (eigener, nicht der von Test), `BETRIEB_TOKEN`, optional `SICHERUNG_ORDNER`. Siehe „Sicherung und Überwachung“
4. **Migrationen** ausführen (`DB_MIGRATE_ON_START=1` oder `npm run db:migrate`), danach Restart.
5. **Mail-Absender**: Postfach `kontakt@saldwell.com` in hPanel prüfen, `MAIL_FROM` passend zum Postfach. SPF, DKIM und DMARC für saldwell.com in der DNS-Zone prüfen, sonst landen Bestätigungsmails im Spam. Danach ein echtes Testkonto registrieren, bestätigen, abmelden, Passwort zurücksetzen.
6. **saldwell.com/app/ durch die Umzugsseite ersetzen**, erst wenn app.saldwell.com läuft:
   `APP_URL=https://app.saldwell.com npm run build:umzug` (oder `node scripts/build-umzug.mjs`) baut `dist-umzug/`. Den Inhalt im Website-Branch unter `app/` ablegen (alten Inhalt von `app/` vorher ersetzen) und veröffentlichen.
   Die Seite liest den localStorage von saldwell.com (dieselbe Herkunft wie die alte App). Liegen dort Rechnungen, Kunden oder Firmendaten, bietet sie „Sicherung herunterladen“ an: dieselbe JSON-Datei wie Einstellungen, Sicherung in der alten App (samt PDF-Originalen aus der IndexedDB; über 20 MB zwei Dateien, eine fürs Konto ohne Originale). Danach führt sie zur Registrierung, und im Konto liest Einstellungen, Daten mitbringen die Datei ein. Ohne Daten leitet sie direkt zur Registrierung weiter. Die Daten im Browser löscht sie nicht.
   Achtung: Free darf höchstens 100 Rechnungen importieren (`importRechnungen` in `server/daten/grenze.js`). Wer mehr hat, bekommt 402. Vor dem Umzug entscheiden, ob die Grenze für Umzügler höher sein soll.
7. **Website-CTAs** auf saldwell.com (Website-Branch): alle Links „App öffnen“, „Kostenlos starten“ und Ähnliches auf `https://app.saldwell.com/konto/registrieren.html` bzw. `/konto/anmelden.html` umstellen, Texte von „ohne Anmeldung“ auf „kostenloses Konto“ ändern. Die Upgrade-Links des Servers zeigen seit Phase H auf die Seite „Tarif und Abo“ im Konto (`/konto/abo.html?plan=…`, `UPGRADE_URL` in `server/plus/tarif.js`).
8. **Deutsche Adresse `app.saldwell.de`**: in hPanel als Parked Domain an der Website `app.saldwell.com` (legt den DNS-Eintrag in der Zone von saldwell.de an), SSL für `app.saldwell.de` installieren. Der Server leitet sie per 301 auf `APP_ORIGIN` weiter (`server/lib/zweitdomain.js`). Warum kein echter Alias: Sitzungs-Cookie, CSRF-Prüfung, Links in E-Mails und der Rücksprung aus Stripe hängen an einer Herkunft, auf einer zweiten Domain wäre man nach jedem Mail-Link abgemeldet. Links der Website zeigen deshalb direkt auf `app.saldwell.com`, auch auf saldwell.de.
9. **Prüfen**: `https://app.saldwell.com/` ohne Sitzung führt zur Anmeldung, `robots.txt` erlaubt Indexierung, Registrierung mit Bestätigungsmail, Umzug mit einer echten Sicherung aus saldwell.com/app/.

### Tarife

Seit Phase H gehört das Abo der Person (Inhaber) und gilt für alle ihre Firmen. `companies.plan` ist nur noch der wirksame Tarif, den `server/abo/plan.js` aus Abo (Stripe), Testphase (`users.trial_ends_at`, 30 Tage Plus) und festem Tarif (`users.plan_manual`) berechnet. **Nicht mehr `companies.plan` von Hand setzen**, das überschreibt die nächste Neuberechnung. Für Kulanz oder das eigene Konto: `UPDATE users SET plan_manual = 'pro' WHERE email = …`; der Job `testphase` (alle 15 Minuten) oder der nächste Webhook zieht `companies.plan` nach. Migration `012_abo_bestand.sql` hat vorher von Hand gesetzte Tarife einmalig in `plan_manual` übernommen.
Die Grenzen je Tarif (`server/daten/grenze.js`) gelten immer. Plus- und Pro-Funktionen sind für alle offen und es startet keine Testphase, solange `TARIFE_DURCHSETZEN` nicht `1` ist. Kaufen geht, sobald `STRIPE_SECRET_KEY` gesetzt ist.

## Bezahlung mit Stripe

Abos (Plus, Pro; monatlich oder jährlich; Gründerpreis für die ersten `GRUENDER_MAX` Abos) laufen über Stripe. Saldwell spricht Stripe ohne SDK per `fetch` an (`server/abo/`), mit fester API-Version `2025-03-31.basil` (`STRIPE_API_VERSION` in `server/abo/konfig.js`). Schlüssel stehen nur in hPanel, nie im Repository, in Chats oder in Commits. Erst alles im **Testmodus** auf test.saldwell.com durchspielen, dann dasselbe im Live-Modus für app.saldwell.com.

1. **Stripe-Konto** für Surhay.Design anlegen bzw. prüfen (Firmenangaben, Bankkonto, Steuernummer und USt-IdNr. hinterlegen). Oben rechts „Testmodus“ einschalten.
2. **Produkte und Preise**: legt der Server selbst an, sobald `STRIPE_SECRET_KEY` gesetzt ist (beim Start, im Hintergrund, idempotent, `server/abo/katalog.js`). Im Log steht danach „Stripe-Katalog (Test): angelegt …“ oder „vollständig“. „Saldwell Plus“ und „Saldwell Pro“ mit den 8 Preisen aus `server/abo/preise.js` (EUR, inkl. USt., `lookup_key` wie `saldwell_plus_monat_gruender`). Abschalten mit `STRIPE_KATALOG_AUTO=0`. Von Hand geht es weiterhin mit
   `STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-einrichten.mjs --webhook https://test.saldwell.com`
   (mit `--webhook` entsteht auch der Webhook-Endpunkt, das Secret wird **nur einmal** ausgegeben; `--pruefen` zeigt nur, was fehlt). Den Schlüssel nur für diesen Befehl in der Shell setzen.
3. **Webhook** (falls nicht mit `--webhook` angelegt): Dashboard → Entwickler → Webhooks → Endpunkt hinzufügen. URL `https://<host>/api/abo/webhook`, API-Version `2025-03-31.basil`, Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`. Das Signatur-Secret `whsec_…` als `STRIPE_WEBHOOK_SECRET` eintragen.
4. **Umgebungsvariablen in hPanel**: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, optional `GRUENDER_MAX`, `STRIPE_KATALOG_AUTO=0`. `APP_ORIGIN` muss stimmen (Rücksprung aus Stripe und Links in Mails). Restart. Ab jetzt zeigt `/konto/abo.html` den Kauf an, unabhängig von `TARIFE_DURCHSETZEN`.
5. **Zahlungsarten** im Dashboard unter Einstellungen → Zahlungen → Zahlungsmethoden einschalten: Karte, SEPA-Lastschrift, Apple Pay, Google Pay, PayPal, Klarna, Banküberweisung. Saldwell gibt keine Liste vor, Stripe Checkout zeigt die passenden an. Banküberweisung kann Stripe Checkout bei Abos nicht: Saldwell legt das **Jahresabo per Überweisung** deshalb selbst an (Rechnung mit Zahlungsziel 14 Tage, Kunde landet auf der Rechnungsseite von Stripe mit den Bankdaten). Unter Einstellungen → Billing → Abonnements einstellen, was mit unbezahlten Rechnungen passiert (Empfehlung: Abo nach 14 Tagen Verzug kündigen). Bis dahin gilt das Abo als aktiv.
6. **Stripe-eigene Rechnungs-Mails ausschalten** (Einstellungen → Billing → Abonnements und E-Mails, Einstellungen → Kunden-E-Mails: „E-Mails zu erfolgreichen Zahlungen“ und „Rechnungen per E-Mail senden“ aus). Saldwell verschickt eigene E-Rechnungen (XRechnung und ZUGFeRD). Die Mails zu fehlgeschlagenen Zahlungen darf Stripe zusätzlich schicken, Saldwell schickt beim ersten Fehlversuch selbst eine. **An lassen:** die Mail, mit der Kunden eine Zahlung per 3D Secure bestätigen, und Smart Retries (Einstellungen → Billing → Abonnements → Zahlungen verwalten). Für Überweisungen muss die Rechnungsseite von Stripe erreichbar bleiben (gehostete Rechnungsseite an).
7. **Kundenportal**: legt der Server mit dem Katalog selbst an, zwei Konfigurationen (Metadaten `saldwell_portal=normal|gruender`), damit Gründer-Abos im Portal nur zwischen Gründerpreisen wechseln und alle anderen nur zwischen normalen Preisen. `POST /api/abo/portal` wählt die passende. Von Hand (Einstellungen → Billing → Kundenportal) gilt sonst: Zahlungsart ändern an, Rechnungsverlauf aus (Saldwell zeigt die eigenen Rechnungen), Kündigung an mit „Am Ende des Abrechnungszeitraums kündigen“, Tarifwechsel an mit allen 8 Preisen der beiden Produkte (Anteilsberechnung nach Wunsch), Link zu AGB und Datenschutz eintragen. Speichern, sonst lehnt Stripe Portal-Sitzungen ab.
8. **Durchspielen im Testmodus** auf test.saldwell.com: Kauf mit Testkarte, SEPA, Apple Pay, Google Pay, PayPal, Klarna (Testdaten von Stripe), Jahresabo per Überweisung (Zahlungseingang im Dashboard simulieren), Kundenportal (Zahlungsart, Wechsel, Kündigung), Kündigungsknopf `/konto/kuendigen.html`, Widerrufsknopf `/konto/widerrufen.html`, Erstattung im Dashboard (Saldwell schreibt die Stornorechnung), Ablauf des Abos (Lesemodus). Unter Entwickler → Webhooks muss jede Zustellung mit 200 beantwortet sein.
9. **Erst danach** `TARIFE_DURCHSETZEN=1` setzen (Sperren und 30 Tage Testphase für alle Inhaber) und Restart.
10. **Live gehen**: dieselben Schritte im Live-Modus mit `sk_live_…` für app.saldwell.com, eigener Webhook-Endpunkt mit eigenem Secret.

Konto löschen beendet ein laufendes Abo sofort bei Stripe. Widerrufe innerhalb von 14 Tagen beendet Saldwell sofort, die **Erstattung** löst kontakt@saldwell.com von Hand im Dashboard aus (die Kopie jeder Kündigung und jedes Widerrufs geht an kontakt@saldwell.com).

## Sicherung und Überwachung

Der Server sichert seine Datenbank selbst (`server/betrieb/sicherung.js`, Job im Zeitplan alle 15 Minuten). Ist die neueste Sicherung älter als 24 Stunden, schreibt er eine neue: alle Tabellen, Trigger und Views als SQL, mit gzip gepackt und mit AES-256-GCM verschlüsselt. Datei `saldwell-JJJJMMTT-HHMMSS.sql.gz.enc` (Zeit in UTC, Rechte `600`) in `SICHERUNG_ORDNER`.

**Aufbewahrung:** die 14 neuesten Sicherungen, dazu die jeweils älteste Sicherung jedes Kalendermonats der letzten 12 Monate. Ältere löscht der Job.

**Überwachung** (`.github/workflows/betrieb.yml` in diesem öffentlichen Repository, auch von Hand startbar unter Actions → Run workflow):

- Alle 30 Minuten: `https://app.saldwell.com/api/ready` und `https://test.saldwell.com/api/ready`. Antwortet eine Adresse auch nach Wiederholung nicht, schlägt der Lauf fehl und GitHub schickt dir eine Mail.
- Je Umgebung mit gesetztem Secret `BETRIEB_TOKEN_APP` bzw. `BETRIEB_TOKEN_TEST`: `GET /api/intern/betrieb/status`. Alarm, wenn die Datenbank nicht antwortet oder die neueste Sicherung älter als 26 Stunden ist oder fehlt (dann auch 503).

**Abholung und Wiederherstellungsprobe** laufen nicht hier: Das Repository ist öffentlich, Sicherungen gehören nicht dorthin. Die Vorlage `betrieb/sicherung-abholen.yml` läuft in einem eigenen **privaten** Repository (z. B. `saldwell-sicherungen`), täglich um 03:40 UTC:

- Je Umgebung: neueste Sicherung über `GET /api/intern/betrieb/sicherung` holen, Dateikopf `SALDSICH1` prüfen, als Artefakt ablegen (30 Tage). So liegt jeden Tag eine Kopie außerhalb von Hostinger.
- Wiederherstellungsprobe, nur für test.saldwell.com (Secret `SICHERUNG_SCHLUESSEL_TEST`): die Sicherung mit `scripts/sicherung-zurueckspielen.mjs` in eine leere MySQL-8.0-Datenbank zurückspielen und prüfen, dass `users` Zeilen hat und `schema_migrations` da ist.

Fehlt ein Secret, überspringen beide Workflows den Schritt, ohne zu scheitern.

### Einrichten (einmalig, je Umgebung)

1. **Schlüssel erzeugen:** `openssl rand -base64 32`. Für Test und Produktion je einen eigenen.
2. **Schlüssel sichern:** sofort im Passwort-Manager ablegen, zusammen mit der Umgebung. **Ohne Schlüssel ist jede Sicherung wertlos**, auch die Artefakte bei GitHub. Der Passwort-Manager ist für die Produktion der einzige Ort außerhalb von hPanel.
3. **In hPanel** als `SICHERUNG_SCHLUESSEL` eintragen, dazu ein `BETRIEB_TOKEN` (z. B. `openssl rand -base64 48`). Restart. Nach spätestens 15 Minuten liegt die erste Sicherung im Ordner `saldwell-sicherungen` (Dateimanager, eine Ebene über dem App-Ordner).
4. **GitHub-Secrets im öffentlichen Repository** (Settings → Secrets and variables → Actions): nur `BETRIEB_TOKEN_TEST` und `BETRIEB_TOKEN_APP` (gleiche Werte wie `BETRIEB_TOKEN` in hPanel). Hier **nie** einen Sicherungsschlüssel hinterlegen.
5. **Privates Repository** `saldwell-sicherungen` anlegen (Sichtbarkeit: Private). `betrieb/sicherung-abholen.yml` dort als `.github/workflows/sicherung-abholen.yml` ablegen. Secrets dort: `BETRIEB_TOKEN_APP`, `BETRIEB_TOKEN_TEST` und `SICHERUNG_SCHLUESSEL_TEST` (gleiche Werte wie in hPanel). Den Produktionsschlüssel **nie** bei GitHub hinterlegen, er liegt nur in hPanel und im Passwort-Manager.
6. **Prüfen:** in beiden Repositories Actions → Run workflow. Alle Schritte grün, im privaten Repository liegt unter dem Lauf das Artefakt.
7. **Hostinger-Sicherungen** zusätzlich prüfen: hPanel → Dateien → Sicherungen. Dort muss die tägliche bzw. wöchentliche Sicherung der Datenbank aktiv sein. Sie ist der zweite Weg, wenn der Server selbst nicht mehr sichert.

Kein Secret und kein Schlüssel gehört in Code, Commits, Chats oder Logs.

### Wiederherstellen im Notfall

1. **Sicherung holen:** neueste Datei aus `saldwell-sicherungen` (Dateimanager) oder das Artefakt des letzten Laufs im privaten Repository `saldwell-sicherungen`. Notfalls die Sicherung von Hostinger.
2. **Leere Datenbank anlegen** in hPanel, mit eigenem Benutzer (nie `u351395996_surhay_admin`). Das Skript verweigert eine Datenbank, in der schon Tabellen liegen.
3. **Zurückspielen** per SSH im App-Ordner, Variablen nur für diesen Befehl:
   `DB_HOST=127.0.0.1 DB_USER=… DB_PASSWORD=… DB_NAME=<neue DB> SICHERUNG_SCHLUESSEL=… node scripts/sicherung-zurueckspielen.mjs <datei>`
   Für eine sofortige Sicherung vorher (z. B. vor riskanten Arbeiten) gibt es `node scripts/sicherung-erstellen.mjs` mit denselben Variablen.
4. **Umstellen:** in hPanel `DB_NAME`, `DB_USER` und `DB_PASSWORD` auf die neue Datenbank setzen, Restart.
5. **Prüfen:** anmelden, Rechnungen und Archiv ansehen, Überwachung von Hand starten.

## Rückweg (Rollback)

- **Code:** hPanel → Website → **Deployments** → früheren, funktionierenden Build wählen → wiederherstellen. Alternativ den fehlerhaften Commit auf dem Branch per `git revert` zurücknehmen und pushen; Auto-Deploy baut dann neu.
- **Auto-Deploy anhalten:** Dashboard → **Auto-deployment** → ausschalten, damit weitere Pushes nichts überschreiben.
- **Datenbank:** Migrationen nur vorwärts. Vor riskanten Migrationen eine Sicherung anlegen (`scripts/sicherung-erstellen.mjs` oder hPanel) und im Notfall diese einspielen, siehe „Wiederherstellen im Notfall“. Test-Datenbank darf jederzeit gelöscht und neu migriert werden.
- **Hängt die App:** Restart; hilft das nicht, unter Ressourcennutzung „Laufende Prozesse beenden“.

## Quellen

- Node.js-Web-App hinzufügen: https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/
- App anlegen, Build-Einstellungen, Rollback: https://docs.hostinger.com/node.js/creating-an-app und https://docs.hostinger.com/node.js/overview
- Node.js-Grenzen je Tarif: https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/
- Tarif-Grenzen (RAM, CPU, Datenbanken): https://www.hostinger.com/support/6976044-parameters-and-limits-of-hosting-plans-in-hostinger/
- MySQL mit Node.js verbinden: https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/
- Änderungen nach Deploy nicht sichtbar, Restart: https://www.hostinger.com/support/how-to-fix-changes-not-showing-after-a-node-js-deployment-at-hostinger/
