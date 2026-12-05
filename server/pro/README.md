# Pro-Funktionen (Phase G: TP20, TP21)

Vertrag für alle Teile von Phase G. Schema: `server/db/migrations/006_pro.sql` (lesen, nicht ändern;
fehlt etwas, eigene Migration nur nach Absprache mit der Integration). Konventionen wie in
`server/plus/README.md` und `server/archiv/README.md`: jede Abfrage auf `company_id` beschränkt, IDs per `ulid()`
(`server/lib/ids.js`), Fehler per `anfragefehler(status, code, meldung, extra)` (`server/lib/fehler.js`),
Transaktionen per `inTransaktion` (`server/daten/repo.js`), Zeiten als `Date` (UTC), Kalendertage nach
Berliner Zeit (`server/daten/grenze.js`). Texte für Nutzer: Deutsch, Du-Form, keine Gedankenstriche.
E-Mails an Endkunden (Mahnungen) im Sie-Ton, Sprachen DE, EN, TR. Geld nur in Cent (ganze Zahlen),
Zinsen mit `BigInt`. Gratis-App (`web/`, `shared/`) bleibt byte-gleich: dort nichts ändern.

**Fertig heißt (Plan):** TP20 „zweite Person sieht nur ihre Firma“. TP21 „Steuerberater sieht lesend,
Export öffnet in DATEV-Format“, dazu Mahnstufen mit Verzugszinsen.

## Gemeinsame Bausteine (fertig)

- `server/plus/tarif.js`: neue Funktionen `team`, `firmen`, `steuerberater`, `datev`, `mahnungen` (alle ab Pro),
  `PRO_MAX_NUTZER` = 3 (owner + member je Firma, Steuerberater zählen nicht mit), `PRO_MAX_FIRMEN` = 3
  (Firmen, in denen eine Person Inhaber ist), `PRO_MAX_STEUERBERATER` = 3. Ohne `TARIFE_DURCHSETZEN=1` ist alles offen; der Tarif ist seit Phase H der des Inhabers (`server/abo/README.md`).
  Prüfen immer mit `pruefeFunktion(request.konto.company.plan, '<funktion>')`.
- Rollen (`company_members.role`): `owner` darf alles, `member` darf arbeiten (Rechnungen, Angebote, Versand,
  Einstellungen der Funktionen), aber kein Team und keine Firma verwalten, `accountant` (Steuerberater) sieht
  alles nur lesend und darf exportieren (DATEV, Archiv-Export).
- `companies.pro_settings` (JSON): `{ datev: {...}, mahnungen: {...} }`. Jedes Modul liest und schreibt nur
  seinen Schlüssel (`JSON_SET`, nie das ganze Feld überschreiben).

## Module und Zuständigkeit

| Teil | Ordner / Dateien | Export |
|---|---|---|
| 1 Firmen und Rollen | `server/firmen/`, `server/auth/sitzungen.js` (aktive Firma) | `firmenPlugin(app, { pool })`, `rollenSperre` (Hook), `requireInhaber`, `requireSchreiben` |
| 2 Team und Einladungen | `server/team/` | `teamPlugin(app, { pool, mailer })` |
| 3 DATEV-Export | `server/datev/` | `datevPlugin(app, { pool })`, `erzeugeDatevExport(...)` |
| 4 Mahnungen | `server/mahnung/` | `mahnungPlugin(app, { pool, mailer })`, Job `mahnungenLauf(pool, { jetzt, log, mailer })` |
| 5 Oberfläche Team und Firmen | `konto/team.html`, `konto/einladung.html`, `konto/js/firmenwahl.js`, Kopf aller Konto-Seiten, `konto/index.html` | |
| 6 Oberfläche Export und Mahnungen | `konto/export.html`, Mahnungen in `konto/rechnungen.html` | |

Die Verdrahtung in `server/app.js` und `server/index.js` (Plugins, Hook, Zeitplan-Job) macht die Integration.
Kein Teil ändert `server/app.js`, `server/index.js`, `package.json` oder Dateien eines anderen Teils;
Tests bauen sich ihre eigene Fastify-Instanz (wie `server/test/zahlung-db.test.js`).

### 1 Firmen und Rollen (`server/firmen/`)

- `request.konto` bekommt zusätzlich `firmen: [{ id, name, plan, role }]` (alle Firmen der Person) und
  `rechte: { schreiben, teamVerwalten, exportieren }`. `company` ist die in der Sitzung gewählte Firma
  (`sessions.active_company_id`), sonst wie bisher die erste (Inhaber zuerst). Ist die gewählte Firma nicht
  mehr erreichbar (Person entfernt), gilt wieder die erste.
- `GET /api/firmen` → `{ aktiv, firmen: [{ id, name, plan, role }], eigene, maxFirmen }`.
- `POST /api/firmen` `{ name }` → 201 `{ firma }`. Neue Firma mit der Person als `owner`, Tarif wie die aktive
  Firma (bis Phase H), danach aktiv. Ab der zweiten eigenen Firma `pruefeFunktion(plan, 'firmen')`;
  mehr als `PRO_MAX_FIRMEN` eigene → 409 `limit_reached`.
- `PUT /api/firmen/aktiv` `{ companyId }` → `{ konto }`. Nicht Mitglied → 404 `not_found`.
- `rollenSperre`: Hook (preHandler auf App-Ebene) für `/api/*`. Rolle `accountant` und Methode nicht
  GET/HEAD/OPTIONS → 403 `read_only` („Als Steuerberater kannst du hier nur lesen.“). Ausnahmen:
  `/api/konto/*` (Anmelden, Abmelden, Passwort), `/api/firmen/aktiv`, `/api/team/einladung/*`, `/api/intern/*`.
- `requireInhaber` (preHandler): nur `owner`, sonst 403 `owner_only`. `requireSchreiben`: nicht `accountant`.
- Trennung: jede Daten-Route nutzt schon `request.konto.company.id`. Test, dass eine zweite Person nur ihre
  Firma sieht (Rechnungen, Kunden, Archiv) und nach dem Entfernen keinen Zugriff mehr hat.

### 2 Team und Einladungen (`server/team/`)

- `GET /api/team` (alle Rollen) → `{ mitglieder: [{ userId, email, role, seit, ich }], einladungen: [{ id, email,
  role, erstelltAm, laeuftAb }], grenzen: { nutzer: { belegt, max }, steuerberater: { belegt, max } } }`.
  Offene Einladungen zählen zur Grenze. Einladungen sieht nur der Inhaber (sonst leere Liste).
- `POST /api/team/einladungen` `{ email, role: 'member'|'accountant', sprache? }` (nur owner) → 201 `{ einladung }`.
  Prüft `team` bzw. `steuerberater`, Grenzen (409 `limit_reached`), schon Mitglied (409 `already_member`),
  offene Einladung an dieselbe Adresse wird ersetzt. Mail mit Link `${APP_ORIGIN}/konto/einladung.html#token=…`,
  gültig 7 Tage. Mail-Vorlagen DE/EN/TR in `server/team/vorlagen.js`.
- `DELETE /api/team/einladungen/:id`, `POST /api/team/einladungen/:id/erneut` (neuer Token, neue Mail), nur owner.
- `PUT /api/team/mitglieder/:userId` `{ role: 'member'|'accountant' }` (nur owner, nicht sich selbst, nicht den owner).
- `DELETE /api/team/mitglieder/:userId`: owner entfernt andere; member und accountant dürfen sich selbst entfernen
  (Firma verlassen). Der owner kann sich nicht entfernen. Entfernt die Firma aus aktiven Sitzungen der Person.
- `GET /api/team/einladung/:token` (ohne Anmeldung) → `{ firma, rolle, email, kontoVorhanden }`, sonst 404
  `invite_invalid` (unbekannt, abgelaufen, zurückgezogen, angenommen).
- `POST /api/team/einladung/annehmen` `{ token }` (angemeldet, E-Mail muss passen, sonst 403 `invite_email_mismatch`)
  → `{ konto }`, Firma wird aktiv.
- `POST /api/team/einladung/registrieren` `{ token, passwort, sprache? }` (ohne Konto) → 201 `{ konto }`: legt die
  Person mit der eingeladenen Adresse an (gilt als bestätigt, die Mail kam ja an), ohne eigene Firma, als Mitglied,
  und meldet sie an (Sitzungs-Cookie wie `/api/konto/anmelden`). Gibt es die Adresse schon → 409 `account_exists`.
- Protokoll (`audit_log`): `team.eingeladen`, `team.beigetreten`, `team.rolle`, `team.entfernt`.

### 3 DATEV-Export (`server/datev/`)

- DATEV-Format (EXTF, Buchungsstapel Kategorie 21, Debitoren/Kreditoren Kategorie 16), CSV mit `;`,
  Windows-1252, CRLF. Nur abgeschlossene Rechnungen (`status = 'erstellt'`) mit Rechnungsdatum im Zeitraum.
  Eine Buchung je Rechnung und Steuersatz (Erlöskonto je Steuerfall, Debitor als Gegenkonto), Gutschriften
  und Stornos mit umgekehrtem Soll/Haben. Optional Zahlungseingänge (Bank an Debitor).
- Einstellungen `pro_settings.datev`: Beraternummer, Mandantennummer, Kontenrahmen SKR03/SKR04,
  Sachkontenlänge, Wirtschaftsjahresbeginn, Debitoren (Sammelkonto oder je Kunde ab 10000), Erlöskonten je
  Steuerfall (Vorgaben je Kontenrahmen), Geldkonto, Zahlungen mit exportieren.
- `GET /api/datev/einstellungen`, `PUT /api/datev/einstellungen` (owner und member).
- `GET /api/datev/export?von=YYYY-MM-DD&bis=YYYY-MM-DD&art=zip|buchungen|debitoren` → Datei (Standard ZIP mit
  beiden CSV), alle Rollen inklusive accountant. Protokoll in `datev_exports` und `audit_log` (`datev.export`).
  Ohne Beraternummer/Mandantennummer 422 `datev_settings_missing`.
- `GET /api/datev/vorschau?von&bis` → `{ anzahl, summen: { netto, steuer, brutto }, warnungen: [...] }`.
- `GET /api/datev/exporte` → letzte 50 Exporte.

### 4 Mahnungen (`server/mahnung/`)

- `zinsen.js` (rein): Basiszinssatz nach § 247 BGB als Tabelle (Bundesbank; 01.01.2023 1,62 %, 01.07.2023 3,12 %,
  01.01.2024 3,62 %, 01.07.2024 3,37 %, 01.01.2025 2,27 %, 01.07.2025 1,27 %, 01.01.2026 1,27 %,
  01.07.2026 1,52 %), Verzugszinsen nach § 288 BGB: Verbraucher Basiszins + 5 Prozentpunkte, Geschäftskunden
  + 9 Prozentpunkte, je Halbjahr mit dem gültigen Satz, taggenau. Pauschale 40 € nur bei Geschäftskunden
  (§ 288 Abs. 5 BGB). Ist ein Halbjahr nicht in der Tabelle, gilt der letzte Wert und die Antwort sagt das.
- Einstellungen `pro_settings.mahnungen`: `{ aktiv (Standard aus), stufen: [{ tage, gebuehrCents }] (3 Stufen),
  zinsen, pauschale, zahlungszielTage, sprache, kopieAnMich }`. Mahnstufe 1 erst nach den Zahlungserinnerungen.
- `GET /api/mahnungen` → offene, überfällige Rechnungen mit Mahnstand und aktuellem Betrag inklusive Zinsen.
- `GET /api/mahnungen/:clientId` → `{ stufe, verlauf: [...], naechste: { stufe, offen, zinsen, satzBp, pauschale,
  gebuehr, summe, zahlbarBis, ab } }`.
- `POST /api/mahnungen/:clientId` `{ an?, nachricht?, sprache? }` → nächste Stufe jetzt schicken (Mail mit
  Mahnung als PDF und der Rechnung), schreibt `dunning_notices`, `mail_sends` (kind `mahnung`), `invoices.dunning_level`.
- `GET /api/mahnungen/:clientId/vorschau.pdf`, `GET /api/mahnungen/:clientId/:noticeId/pdf`.
- `PUT /api/mahnungen/:clientId/pause` `{ pausiert }`, `GET|PUT /api/mahnungen/einstellungen`.
- Job `mahnungenLauf`: wie `erinnerungenLauf`, höchstens eine Mahnung je Rechnung und Tag, nur über Saldwell
  versendete Rechnungen, idempotent. `GET /api/zahlstatus` bekommt je Rechnung `mahnstufe`.
- Stornierte Rechnungen (Zahlstatus `storniert`, siehe `server/plus/README.md`) stehen nicht in `GET /api/mahnungen`,
  der Job überspringt sie, `POST /api/mahnungen/:clientId` und die Vorschau antworten 409 `invoice_cancelled`.

### 5 und 6 Oberfläche

- Konto-Seiten bleiben Deutsch, Du-Form, gleiches Aussehen wie `konto/rechnungen.html` (konto.css), hell und
  dunkel, 1280, 390 und 280 px (Fold 3). Keine farbigen Info-Balken, Erklärungen mit dem „i“-Knopf aus
  `konto/js/rechnungen-tipp.js`. Strenge CSP: keine Inline-Skripte, Ausgabe nur über `textContent`.
- Rolle `accountant`: Seiten zeigen keine schreibenden Knöpfe, neben dem Firmennamen steht „Nur lesen“.
  `konto/js/firmenwahl.js` setzt `document.documentElement.dataset.rolle` (owner | member | accountant);
  Elemente mit `data-schreibt` blendet `konto.css` für `accountant` aus.
- Was noch nicht fertig ist, heißt ehrlich „bald“.
