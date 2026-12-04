-- 004_archiv: GoBD-Archiv (Phase E, TP15 Festschreibung und Nummernkreis, TP16 Archiv und Export).
-- 003 gehört zu Phase D (company_assets). Läuft auf MySQL 8.0 und MariaDB 10.6+.
--
-- Festschreibung: Beim Abschluss einer Rechnung (status = 'erstellt') legt der Server
--   ein Original der Rechnungsdaten (kanonisches JSON, Bytes exakt) in invoice_documents
--   ab, schreibt dessen SHA-256 in invoices.content_sha256 und die Nummer in
--   invoices.final_number. Ab dann ändert die App die Zeile nicht mehr.
-- final_number: nur bei abgeschlossenen Rechnungen gesetzt. Der eindeutige Schlüssel
--   verhindert doppelte Rechnungsnummern je Firma (NULL darf mehrfach vorkommen).
-- number_series: höchste vergebene laufende Nummer je Serie (z. B. 'RE-2026-{NR}').
-- number_gap_notes: Begründung für eine Lücke im Nummernkreis (GoBD: Lücken erklären).
-- invoice_documents: Originale (json, pdf, xml), nur INSERT. Jede Art einmal je Rechnung.
-- archive_log: Änderungsprotokoll als Hash-Kette je Firma, nur INSERT.
--   sha256 = SHA-256 über (prev_sha256, seq, created_at, user_id, action, invoice_id, details),
--   details als Text (nicht JSON-Spalte), damit die Bytes für die Prüfung gleich bleiben.

ALTER TABLE invoices
  ADD COLUMN final_number VARCHAR(64) NULL AFTER number,
  ADD COLUMN content_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER finalized_at,
  ADD UNIQUE KEY uq_invoices_final_number (company_id, final_number);

CREATE TABLE number_series (
  company_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  series     VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  last_seq   INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (company_id, series),
  CONSTRAINT fk_number_series_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE number_gap_notes (
  company_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  series     VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  seq        INT UNSIGNED NOT NULL,
  reason     VARCHAR(500) NOT NULL,
  created_by CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (company_id, series, seq),
  CONSTRAINT fk_number_gap_notes_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE invoice_documents (
  id         CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  invoice_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind       ENUM('json','pdf','xml') NOT NULL,
  filename   VARCHAR(200) NOT NULL,
  mime       VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  size       INT UNSIGNED NOT NULL,
  sha256     CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  content    LONGBLOB NOT NULL,
  created_by CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_documents_kind (invoice_id, kind),
  KEY ix_invoice_documents_company (company_id, created_at),
  CONSTRAINT fk_invoice_documents_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE RESTRICT,
  CONSTRAINT fk_invoice_documents_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE archive_log (
  company_id  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  seq         INT UNSIGNED NOT NULL,
  created_at  DATETIME(3) NOT NULL,
  user_id     CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  action      VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  invoice_id  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  details     TEXT NULL,
  prev_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sha256      CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (company_id, seq),
  KEY ix_archive_log_invoice (invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
