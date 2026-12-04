# Datenbank (server/db)

MySQL 8.0 oder MariaDB 10.6+ (Hostinger), Treiber `mysql2`. Getestet mit MySQL 8.0 und MariaDB 11.4.

| Datei | Inhalt |
|---|---|
| `pool.js` | `createPool(env)`, `ping(pool)`, `createDb(env)` → `{ pool, ping, close }`, `isDbConfigured(env)` |
| `migrate.js` | Runner: CLI (`npm run db:migrate`) und Funktion `migrate(pool, { dir })` |
| `migrations/NNN_name.sql` | Migrationen, werden in Zahlenreihenfolge ausgeführt |
| `test/` | `unit.test.js` (immer), `mysql.test.js` (nur mit Datenbank) |

## Umgebungsvariablen

| Variable | Pflicht | Hinweis |
|---|---|---|
| `DB_HOST` | ja | Auf Hostinger aus der App immer `127.0.0.1` (nicht `localhost`, nicht `srvNNNN.hstgr.io`) |
| `DB_PORT` | nein | Standard `3306` |
| `DB_USER` | ja | |
| `DB_PASSWORD` | ja | Nie ins Repo, nie in Logs |
| `DB_NAME` | ja | Eigene Datenbank für Test und Produktion. `u351395996_surhay_admin` wird verweigert. |
| `DB_POOL_SIZE` | nein | Standard `5` |
| `DB_SSL` | nein | `1` = TLS, nur für entfernte Verbindungen nötig |

Die Verbindung läuft in UTC (`time_zone = '+00:00'`). `DATETIME` kommt als JS-`Date`,
`DATE` als Text `YYYY-MM-DD`, `BIGINT` und `DECIMAL` als Text.

## Migration anlegen

1. Neue Datei mit der nächsten Nummer anlegen, z. B. `migrations/002_rechnungen.sql`.
2. Anweisungen mit `;` **am Zeilenende** abschließen. Nur so wird getrennt.
   Ein `;` mitten in der Zeile trennt nicht. Kommentarzeilen mit `--` oder `#`.
   Keine Stored Procedures oder Trigger (`BEGIN … END`).
3. Tabellen: `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
   IDs `CHAR(26) CHARACTER SET ascii COLLATE ascii_bin` (ULID, erzeugt die App),
   Zeitstempel `DATETIME(3)` in UTC.
4. **Angewandte Migrationen nie ändern.** Der Runner speichert die SHA-256-Prüfsumme
   in `schema_migrations` und bricht ab, wenn sich eine angewandte Datei geändert hat.
   Korrekturen immer als neue Migration.
5. DDL (`CREATE`, `ALTER`, `DROP`) committet in MySQL sofort, auch innerhalb der
   Transaktion. Scheitert eine Datei nach einer DDL-Anweisung, bleibt sie teilweise
   angewandt und wird nicht eingetragen: von Hand bereinigen. Deshalb Migrationen klein
   halten und DDL und Datenänderungen in getrennte Dateien legen. Reine Datenänderungen
   werden bei einem Fehler vollständig zurückgerollt.

## Ausführen

```bash
DB_HOST=127.0.0.1 DB_USER=… DB_PASSWORD=… DB_NAME=… npm run db:migrate
node server/db/migrate.js --status     # nur anzeigen, was offen ist
```

Ein zweiter Lauf tut nichts. Parallele Läufe warten aufeinander (`GET_LOCK('saldwell_migrate', 30)`).
Eine lokale `.env` im Repo-Wurzelordner wird gelesen, falls vorhanden.

### Auf Hostinger

- **Per SSH:** ins App-Verzeichnis wechseln, die DB-Variablen setzen (oder `.env` außerhalb
  des Repos über die Hosting-Umgebung bereitstellen) und `npm run db:migrate` ausführen.
- **Per Startskript:** Wenn kein SSH zur Verfügung steht, vor dem Serverstart migrieren,
  z. B. Startbefehl `npm run db:migrate && npm start`, oder im Server `migrate(pool)` vor
  `listen()` aufrufen. Die Sperre verhindert Doppelläufe bei mehreren Instanzen.
  Die Variablen werden im hPanel als Umgebungsvariablen der Node.js-App gesetzt.

## Tests

```bash
npm run test:db    # ohne DB_HOST: nur Unit-Tests, DB-Tests werden übersprungen
```

Mit lokaler Datenbank (Docker):

```bash
docker run -d --name tp11-mysql -e MYSQL_ROOT_PASSWORD=test -e MYSQL_DATABASE=saldwell_test -p 3306:3306 mysql:8.0
DB_HOST=127.0.0.1 DB_USER=root DB_PASSWORD=test DB_NAME=saldwell_test npm run test:db
docker rm -f tp11-mysql
```

Die DB-Tests laufen nur, wenn `DB_NAME` "test" enthält (oder `DB_TEST_ALLOW=1`). Sie legen
Hilfstabellen `tmig_*` an und räumen sie wieder weg; Testdaten in den echten Tabellen werden
per Transaktion zurückgerollt.
