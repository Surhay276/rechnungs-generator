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

## Produktion (später)

Gleiche Schritte wie oben, aber mit eigener Website (z. B. app.saldwell.com), Branch `main`, eigener Datenbank und eigenen Zugangsdaten. PR-Vorschauen für die Produktion ausschalten. Vor jedem Produktions-Deploy: Datenbank-Sicherung in hPanel anlegen.

## Rückweg (Rollback)

- **Code:** hPanel → Website → **Deployments** → früheren, funktionierenden Build wählen → wiederherstellen. Alternativ den fehlerhaften Commit auf dem Branch per `git revert` zurücknehmen und pushen; Auto-Deploy baut dann neu.
- **Auto-Deploy anhalten:** Dashboard → **Auto-deployment** → ausschalten, damit weitere Pushes nichts überschreiben.
- **Datenbank:** Migrationen nur vorwärts. Vor riskanten Migrationen in hPanel eine Sicherung anlegen und im Notfall diese einspielen. Test-Datenbank darf jederzeit gelöscht und neu migriert werden.
- **Hängt die App:** Restart; hilft das nicht, unter Ressourcennutzung „Laufende Prozesse beenden“.

## Quellen

- Node.js-Web-App hinzufügen: https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/
- App anlegen, Build-Einstellungen, Rollback: https://docs.hostinger.com/node.js/creating-an-app und https://docs.hostinger.com/node.js/overview
- Node.js-Grenzen je Tarif: https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/
- Tarif-Grenzen (RAM, CPU, Datenbanken): https://www.hostinger.com/support/6976044-parameters-and-limits-of-hosting-plans-in-hostinger/
- MySQL mit Node.js verbinden: https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/
- Änderungen nach Deploy nicht sichtbar, Restart: https://www.hostinger.com/support/how-to-fix-changes-not-showing-after-a-node-js-deployment-at-hostinger/
