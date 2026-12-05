-- 010_abo: Abo und Zahlung (Phase H: TP22 Planlogik, TP23 Stripe, TP24 eigene Abo-Rechnungen).
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Aufbau und Zuständigkeiten: server/abo/README.md.
--
-- Das Abo gehört der Person (Inhaber), nicht einer Firma: Pro deckt bis zu 3 eigene Firmen ab.
-- companies.plan bleibt der wirksame Tarif jeder Firma (Zwischenspeicher, den alle Module lesen).
-- Er wird nur über server/abo/plan.js (planAktualisieren) gesetzt, aus Abo, Testphase und manuellem Tarif
-- des Inhabers.
--   users.trial_ends_at:     Ende der 30 Tage Plus zum Testen (NULL = Testphase noch nicht gestartet)
--   users.trial_reminded_at: Hinweis-Mail vor Ende der Testphase verschickt
--   users.plan_manual:       fester Tarif ohne Stripe (z. B. eigenes Konto, Kulanz); NULL = aus Abo/Test

ALTER TABLE users
  ADD COLUMN trial_ends_at DATETIME(3) NULL AFTER onboarding,
  ADD COLUMN trial_reminded_at DATETIME(3) NULL AFTER trial_ends_at,
  ADD COLUMN plan_manual ENUM('free','plus','pro') NULL AFTER trial_reminded_at;

-- Ein Abo je Person, Spiegel des Stripe-Abos (Quelle der Wahrheit bleibt Stripe, Webhooks halten es aktuell).
--   status: wie Stripe (incomplete, incomplete_expired, trialing, active, past_due, canceled, unpaid, paused)
--   founder: Gründerpreis (dauerhaft, erste GRUENDER_MAX Abos)
--   business: 1 = als Unternehmer bestellt (§ 14 BGB), 0 = Verbraucher, NULL = unbekannt
--   billing: Rechnungsanschrift für die eigene Abo-Rechnung { name, firma, strasse, plz, ort, land, ustId, email }
--   stripe_event_created: Zeitstempel (Sekunden) des zuletzt angewandten Stripe-Events, ältere werden übergangen
CREATE TABLE subscriptions (
  user_id                CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  stripe_customer_id     VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  stripe_subscription_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  plan                   ENUM('plus','pro') NULL,
  intervall              ENUM('monat','jahr') NULL,
  founder                TINYINT(1) NOT NULL DEFAULT 0,
  status                 VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  current_period_end     DATETIME(3) NULL,
  cancel_at_period_end   TINYINT(1) NOT NULL DEFAULT 0,
  canceled_at            DATETIME(3) NULL,
  business               TINYINT(1) NULL,
  immediate_start        TINYINT(1) NOT NULL DEFAULT 0,
  billing                JSON NULL,
  stripe_event_created   BIGINT NULL,
  created_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_subscriptions_customer (stripe_customer_id),
  UNIQUE KEY uq_subscriptions_sub (stripe_subscription_id),
  KEY ix_subscriptions_status (status, founder),
  CONSTRAINT fk_subscriptions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Verarbeitete Stripe-Events (Webhook doppelt zugestellt = einmal verarbeitet).
CREATE TABLE stripe_events (
  id           VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  type         VARCHAR(100) NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Eigene Rechnungen von Saldwell an Abo-Kunden (TP24), als E-Rechnung (XRechnung + ZUGFeRD).
-- Bewusst ohne Fremdschlüssel: die Rechnungen bleiben 10 Jahre (§ 147 AO), auch wenn das Konto gelöscht wird.
-- buyer: Käuferangaben zum Zeitpunkt der Rechnung, data: Rechnungsobjekt im Format der App (shared/).
CREATE TABLE billing_invoices (
  id                 CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id            CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  number             VARCHAR(32) NOT NULL,
  kind               ENUM('rechnung','storno') NOT NULL DEFAULT 'rechnung',
  stripe_invoice_id  VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  stripe_refund_id   VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  issue_date         DATE NOT NULL,
  period_start       DATE NULL,
  period_end         DATE NULL,
  net_cents          BIGINT NOT NULL,
  tax_cents          BIGINT NOT NULL,
  gross_cents        BIGINT NOT NULL,
  currency           CHAR(3) NOT NULL DEFAULT 'EUR',
  buyer              JSON NOT NULL,
  data               JSON NOT NULL,
  xml                MEDIUMBLOB NOT NULL,
  pdf                MEDIUMBLOB NOT NULL,
  xml_sha256         CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pdf_sha256         CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sent_at            DATETIME(3) NULL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_billing_number (number),
  UNIQUE KEY uq_billing_stripe (stripe_invoice_id, kind),
  UNIQUE KEY uq_billing_refund (stripe_refund_id),
  KEY ix_billing_user (user_id, issue_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Fortlaufende Nummern der eigenen Rechnungen je Jahr (SW-2026-00001).
CREATE TABLE billing_counters (
  year SMALLINT UNSIGNED NOT NULL,
  last INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (year)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Kündigungen (§ 312k BGB) und Widerrufe (§ 356a BGB) über die Knöpfe, auch ohne Anmeldung.
-- Bleiben als Nachweis erhalten (kein Fremdschlüssel).
CREATE TABLE contract_notices (
  id            CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind          ENUM('kuendigung','widerruf') NOT NULL,
  user_id       CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  name          VARCHAR(200) NOT NULL,
  email         VARCHAR(254) NOT NULL,
  contract_ref  VARCHAR(200) NULL,
  art           ENUM('ordentlich','ausserordentlich') NULL,
  reason        VARCHAR(2000) NULL,
  wanted_at     VARCHAR(40) NULL,
  outcome       VARCHAR(40) NOT NULL DEFAULT 'eingegangen',
  ip_hash       CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  received_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  confirmed_at  DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_notices_email (email),
  KEY ix_notices_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
