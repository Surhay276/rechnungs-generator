-- 002_konto_daten: Daten in der Cloud (TP13) und Umzug (TP14).
-- Rechnungen und Kunden liegen als JSON (genau das Objekt der Gratis-App),
-- dazu einige Spalten zum Suchen, Sortieren und Zählen.
-- client_id: die ID aus dem Browser (randomUUID der App), damit derselbe
--   Datensatz beim erneuten Hochladen oder Import nicht doppelt entsteht.
-- version: steigt bei jeder Änderung. Wer speichert, schickt die Version mit,
--   die er gelesen hat (Schutz, wenn Handy und PC gleichzeitig bearbeiten).
-- source: 'app' = in Saldwell erstellt, 'import' = aus Sicherung oder CSV.
--   Die Free-Grenze zählt nur Rechnungen mit source = 'app'.

ALTER TABLE companies
  ADD COLUMN plan ENUM('free','plus','pro') NOT NULL DEFAULT 'free' AFTER name,
  ADD COLUMN settings JSON NULL AFTER plan,
  ADD COLUMN settings_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER settings,
  ADD COLUMN updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) AFTER created_at;

CREATE TABLE customers (
  id         CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  client_id  VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  name       VARCHAR(200) NOT NULL,
  email      VARCHAR(254) NULL,
  data       JSON NOT NULL,
  source     ENUM('app','import') NOT NULL DEFAULT 'app',
  version    INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customers_client (company_id, client_id),
  KEY ix_customers_name (company_id, name),
  CONSTRAINT fk_customers_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE invoices (
  id                CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id        CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  client_id         VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  number            VARCHAR(64) NULL,
  status            ENUM('entwurf','erstellt') NOT NULL DEFAULT 'entwurf',
  kind              VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'invoice',
  issue_date        DATE NULL,
  customer_name     VARCHAR(200) NULL,
  currency          CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'EUR',
  total_gross_cents BIGINT NULL,
  data              JSON NOT NULL,
  source            ENUM('app','import') NOT NULL DEFAULT 'app',
  version           INT UNSIGNED NOT NULL DEFAULT 1,
  finalized_at      DATETIME(3) NULL,
  created_by        CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at        DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoices_client (company_id, client_id),
  KEY ix_invoices_list (company_id, deleted_at, updated_at),
  KEY ix_invoices_finalized (company_id, source, finalized_at),
  KEY ix_invoices_number (company_id, number),
  CONSTRAINT fk_invoices_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
