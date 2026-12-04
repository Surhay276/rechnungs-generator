-- Warteliste mit Double-Opt-in (MySQL 5.7+ / MariaDB 10.3+, InnoDB, utf8mb4)
-- Einzige Quelle für das Schema: lib/waitlist.php liest diese Datei und legt die Tabellen beim ersten Aufruf
-- selbst an (CREATE TABLE IF NOT EXISTS, INSERT IGNORE). Ausführen in phpMyAdmin ist möglich, aber nicht nötig.
-- Regeln für die Datei: Kommentare nur mit "--", jede Anweisung endet mit ";" am Zeilenende, kein ";" in Texten.
-- Zeiten werden als UTC gespeichert. E-Mail nur ASCII (filter_var lässt nichts anderes zu), kleingeschrieben.
-- Klartext-Tokens werden nie gespeichert, nur ihr SHA-256. IP-Adressen nur als HMAC mit dem secret aus der Konfiguration.

CREATE TABLE IF NOT EXISTS waitlist (
  id                   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email                VARCHAR(254) CHARACTER SET ascii COLLATE ascii_general_ci NULL,  -- NULL nach Abmeldung
  name                 VARCHAR(100) NULL,                      -- Vor- und/oder Nachname, NULL nach Abmeldung
  plan                 ENUM('free','plus','pro','unsure') NOT NULL DEFAULT 'unsure',
  billing              ENUM('monthly','yearly') NULL,
  lang                 CHAR(2) CHARACTER SET ascii NOT NULL DEFAULT 'de',
  status               ENUM('pending','confirmed','unsubscribed') NOT NULL DEFAULT 'pending',
  token_hash           CHAR(64) CHARACTER SET ascii NULL,      -- sha256 des Bestätigungstokens
  token_expires_at     DATETIME NULL,                          -- 7 Tage nach Anmeldung
  unsub_hash           CHAR(64) CHARACTER SET ascii NULL,      -- sha256 des Abmeldetokens
  created_at           DATETIME NOT NULL,
  confirmed_at         DATETIME NULL,
  unsubscribed_at      DATETIME NULL,
  consent_text_version VARCHAR(32) CHARACTER SET ascii NOT NULL,
  ip_hash              CHAR(64) CHARACTER SET ascii NULL,      -- HMAC-SHA256(secret, IP)
  position             INT UNSIGNED NULL,                      -- Reihenfolge der Bestätigung (fortlaufend)
  PRIMARY KEY (id),
  UNIQUE KEY uq_waitlist_email (email),
  UNIQUE KEY uq_waitlist_token (token_hash),
  UNIQUE KEY uq_waitlist_unsub (unsub_hash),
  UNIQUE KEY uq_waitlist_position (position),
  KEY idx_waitlist_status_position (status, position),
  KEY idx_waitlist_pending (status, token_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Zähler für die nächste Position (eine Zeile, wird in einer Transaktion hochgezählt)
CREATE TABLE IF NOT EXISTS waitlist_counter (
  id            TINYINT UNSIGNED NOT NULL,
  last_position INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=ascii;

INSERT IGNORE INTO waitlist_counter (id, last_position) VALUES (1, 0);

-- Drosselung: nur HMAC von IP bzw. E-Mail, Einträge älter als 1 Tag werden automatisch gelöscht
CREATE TABLE IF NOT EXISTS waitlist_rate (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  bucket     CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_waitlist_rate_bucket (bucket, created_at),
  KEY idx_waitlist_rate_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=ascii;
