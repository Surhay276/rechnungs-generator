-- 005_plus: Plus-Funktionen (Phase F): Versand mit Prüf-Ampel (TP17), Zahlstatus und
-- Erinnerungen (TP18), Angebote und wiederkehrende Rechnungen (TP19).
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Aufbau und Zuständigkeiten: server/plus/README.md.
--
-- Die neuen Spalten an invoices sind NICHT Teil der Festschreibung (Trigger in
-- server/archiv/schutz.js sperren nur data, number, final_number, status, content_sha256,
-- finalized_at, issue_date, total_gross_cents). Zahlstatus und Versand dürfen sich also
-- nach dem Abschluss ändern.
--   due_date:         Fälligkeit (aus den Rechnungsdaten berechnet, beim Abschluss bzw. ersten Zugriff gesetzt)
--   paid_cents:       Summe der Zahlungen (Cache von invoice_payments, nicht gelöschte)
--   payment_status:   offen | teilweise | bezahlt
--   paid_at:          Datum, an dem die Rechnung voll bezahlt wurde
--   sent_at:          erster erfolgreicher Versand per E-Mail
--   reminder_count:   Zahl der verschickten Zahlungserinnerungen
--   last_reminder_at: letzte Erinnerung
--   reminders_paused: 1 = für diese Rechnung keine automatischen Erinnerungen

ALTER TABLE invoices
  ADD COLUMN due_date DATE NULL AFTER issue_date,
  ADD COLUMN paid_cents BIGINT NOT NULL DEFAULT 0 AFTER total_gross_cents,
  ADD COLUMN payment_status ENUM('offen','teilweise','bezahlt') NOT NULL DEFAULT 'offen' AFTER paid_cents,
  ADD COLUMN paid_at DATE NULL AFTER payment_status,
  ADD COLUMN sent_at DATETIME(3) NULL AFTER paid_at,
  ADD COLUMN reminder_count TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER sent_at,
  ADD COLUMN last_reminder_at DATETIME(3) NULL AFTER reminder_count,
  ADD COLUMN reminders_paused TINYINT(1) NOT NULL DEFAULT 0 AFTER last_reminder_at,
  ADD KEY ix_invoices_offen (company_id, status, payment_status, due_date);

-- Einstellungen der Plus-Funktionen je Firma (nicht im settings-JSON der Gratis-App):
-- { erinnerungen: { aktiv, tageNachFaelligkeit, abstandTage, maxAnzahl, sprache, kopieAnMich }, versand: { ... } }
ALTER TABLE companies
  ADD COLUMN plus_settings JSON NULL AFTER settings_version;

-- Jede verschickte E-Mail (Rechnung, Erinnerung, Angebot), auch fehlgeschlagene.
CREATE TABLE mail_sends (
  id          CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind        ENUM('rechnung','erinnerung','angebot') NOT NULL,
  invoice_id  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  offer_id    CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  recipient   VARCHAR(320) NOT NULL,
  cc          VARCHAR(320) NULL,
  subject     VARCHAR(250) NOT NULL,
  ampel       ENUM('gruen','gelb','rot') NULL,
  status      ENUM('gesendet','fehler') NOT NULL,
  error       VARCHAR(500) NULL,
  message_id  VARCHAR(250) NULL,
  automatic   TINYINT(1) NOT NULL DEFAULT 0,
  created_by  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_mail_sends_company (company_id, kind, created_at),
  KEY ix_mail_sends_invoice (invoice_id),
  KEY ix_mail_sends_offer (offer_id),
  CONSTRAINT fk_mail_sends_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Zahlungseingänge (manuell erfasst). Löschen = deleted_at setzen (nachvollziehbar).
CREATE TABLE invoice_payments (
  id           CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id   CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  invoice_id   CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  amount_cents BIGINT NOT NULL,
  paid_on      DATE NOT NULL,
  note         VARCHAR(200) NULL,
  created_by   CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at   DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_invoice_payments_invoice (company_id, invoice_id),
  CONSTRAINT fk_invoice_payments_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE RESTRICT,
  CONSTRAINT fk_invoice_payments_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Angebote (TP19). data = Rechnungsobjekt der Gratis-App (gleiches Format), kind im JSON bleibt 'invoice'.
-- number: Angebotsnummer (frei, z. B. AN-2026-001), kein GoBD-Nummernkreis.
CREATE TABLE offers (
  id                CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id        CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  client_id         VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  number            VARCHAR(64) NULL,
  status            ENUM('entwurf','gesendet','angenommen','abgelehnt','umgewandelt') NOT NULL DEFAULT 'entwurf',
  issue_date        DATE NULL,
  valid_until       DATE NULL,
  customer_name     VARCHAR(200) NULL,
  customer_email    VARCHAR(254) NULL,
  currency          CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'EUR',
  total_gross_cents BIGINT NULL,
  data              JSON NOT NULL,
  invoice_client_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  version           INT UNSIGNED NOT NULL DEFAULT 1,
  created_by        CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at        DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_offers_client (company_id, client_id),
  KEY ix_offers_list (company_id, deleted_at, updated_at),
  CONSTRAINT fk_offers_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Wiederkehrende Rechnungen (TP19). data = Vorlage (Rechnungsobjekt der Gratis-App).
-- Der Lauf legt je Termin (next_date) eine Rechnung an; recurring_runs verhindert Doppelungen.
CREATE TABLE recurring_invoices (
  id              CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id      CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name            VARCHAR(200) NOT NULL,
  customer_name   VARCHAR(200) NULL,
  data            JSON NOT NULL,
  interval_unit   ENUM('monat','quartal','jahr') NOT NULL DEFAULT 'monat',
  interval_count  TINYINT UNSIGNED NOT NULL DEFAULT 1,
  next_date       DATE NOT NULL,
  end_date        DATE NULL,
  mode            ENUM('entwurf','abschliessen','senden') NOT NULL DEFAULT 'entwurf',
  recipient       VARCHAR(320) NULL,
  active          TINYINT(1) NOT NULL DEFAULT 1,
  run_count       INT UNSIGNED NOT NULL DEFAULT 0,
  last_run_at     DATETIME(3) NULL,
  last_error      VARCHAR(500) NULL,
  version         INT UNSIGNED NOT NULL DEFAULT 1,
  created_by      CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at      DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_recurring_due (active, deleted_at, next_date),
  KEY ix_recurring_company (company_id, deleted_at),
  CONSTRAINT fk_recurring_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE recurring_runs (
  recurring_id      CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  run_date          DATE NOT NULL,
  company_id        CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  invoice_client_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  status            ENUM('erstellt','fehler') NOT NULL,
  error             VARCHAR(500) NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (recurring_id, run_date),
  CONSTRAINT fk_recurring_runs FOREIGN KEY (recurring_id) REFERENCES recurring_invoices (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
