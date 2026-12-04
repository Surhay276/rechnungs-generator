-- 006_pro: Pro-Funktionen (Phase G): mehrere Nutzer und Firmen (TP20),
-- Steuerberater-Zugang, DATEV-Export, Mahnstufen mit Verzugszinsen (TP21).
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Aufbau und Zuständigkeiten: server/pro/README.md.
--
-- Rollen stehen schon in company_members.role (owner | member | accountant):
--   owner      = Inhaber, darf alles inklusive Team und Firma verwalten
--   member     = Mitarbeiter, darf Rechnungen schreiben, aber kein Team verwalten
--   accountant = Steuerberater, sieht alles nur lesend und darf exportieren

-- Welche Firma ist in dieser Sitzung gewählt? NULL = erste Firma (Inhaber zuerst).
ALTER TABLE sessions
  ADD COLUMN active_company_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER user_id;

-- Einladungen ins Team. Der Token selbst wird nie gespeichert, nur SHA-256.
-- Offen = accepted_at, revoked_at NULL und expires_at in der Zukunft.
CREATE TABLE company_invites (
  id          CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  email       VARCHAR(254) NOT NULL,
  role        ENUM('member','accountant') NOT NULL,
  token_hash  BINARY(32) NOT NULL,
  invited_by  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  locale      ENUM('de','en','tr') NOT NULL DEFAULT 'de',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at  DATETIME(3) NOT NULL,
  accepted_at DATETIME(3) NULL,
  accepted_by CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  revoked_at  DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_company_invites_token (token_hash),
  KEY ix_company_invites_company (company_id, created_at),
  KEY ix_company_invites_email (email),
  CONSTRAINT fk_company_invites_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Einstellungen der Pro-Funktionen je Firma (eigenes JSON neben plus_settings):
-- { datev: { beraternummer, mandantennummer, kontenrahmen, sachkontenlaenge, wjBeginn, ... },
--   mahnungen: { aktiv, stufen: [...], verzugszinsen, pauschale, ... } }
ALTER TABLE companies
  ADD COLUMN pro_settings JSON NULL AFTER plus_settings;

-- Mahnstand je Rechnung (wie bei den Erinnerungen nicht Teil der Festschreibung).
--   dunning_level:   0 = keine Mahnung, 1 bis 3 = zuletzt verschickte Mahnstufe
--   last_dunning_at: Zeitpunkt der letzten Mahnung
--   dunning_paused:  1 = für diese Rechnung keine automatischen Mahnungen
ALTER TABLE invoices
  ADD COLUMN dunning_level TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER reminders_paused,
  ADD COLUMN last_dunning_at DATETIME(3) NULL AFTER dunning_level,
  ADD COLUMN dunning_paused TINYINT(1) NOT NULL DEFAULT 0 AFTER last_dunning_at;

-- Jede Mahnung mit den Beträgen zum Zeitpunkt der Mahnung (nachvollziehbar, nur INSERT).
-- interest_rate_bp: Zinssatz pro Jahr in Basispunkten (1 % = 100), z. B. 1052 = 10,52 %.
CREATE TABLE dunning_notices (
  id               CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id       CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  invoice_id       CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  level            TINYINT UNSIGNED NOT NULL,
  open_cents       BIGINT NOT NULL,
  interest_cents   BIGINT NOT NULL DEFAULT 0,
  interest_rate_bp INT NOT NULL DEFAULT 0,
  interest_from    DATE NULL,
  interest_to      DATE NULL,
  flat_fee_cents   BIGINT NOT NULL DEFAULT 0,
  fee_cents        BIGINT NOT NULL DEFAULT 0,
  total_cents      BIGINT NOT NULL,
  pay_until        DATE NULL,
  mail_send_id     CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  automatic        TINYINT(1) NOT NULL DEFAULT 0,
  created_by       CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_dunning_invoice (company_id, invoice_id, level),
  KEY ix_dunning_company (company_id, created_at),
  CONSTRAINT fk_dunning_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE RESTRICT,
  CONSTRAINT fk_dunning_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Mahnungen laufen über dieselbe Versand-Tabelle.
ALTER TABLE mail_sends
  MODIFY COLUMN kind ENUM('rechnung','erinnerung','angebot','mahnung') NOT NULL;

-- Protokoll der DATEV-Exporte (wer, wann, welcher Zeitraum, Prüfsumme der Datei).
CREATE TABLE datev_exports (
  id           CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id   CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by   CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  period_from  DATE NOT NULL,
  period_to    DATE NOT NULL,
  invoice_count INT UNSIGNED NOT NULL DEFAULT 0,
  file_sha256  CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_datev_exports_company (company_id, created_at),
  CONSTRAINT fk_datev_exports_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
