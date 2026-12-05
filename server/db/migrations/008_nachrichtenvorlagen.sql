-- 008_nachrichtenvorlagen: gespeicherte Nachrichtenvorlagen für den Rechnungsversand (wie Qonto).
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Routen: server/versand/nachrichtenvorlagen.js,
-- Vertrag: server/plus/README.md (Abschnitt Nachrichtenvorlagen).
--
-- Betreff und Text enthalten Platzhalter ({nummer}, {kunde}, {betrag}, {faellig}, {firma}),
-- ersetzt werden sie erst im Browser beim Einsetzen. Höchstens 20 Vorlagen je Firma (prüft der Server).
-- Name je Firma eindeutig (ohne Groß- und Kleinschreibung, utf8mb4_unicode_ci).

CREATE TABLE message_templates (
  id          CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  company_id  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name        VARCHAR(60) NOT NULL,
  subject     VARCHAR(200) NOT NULL DEFAULT '',
  body        TEXT NOT NULL,
  created_by  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_message_templates_name (company_id, name),
  KEY ix_message_templates_company (company_id, updated_at),
  CONSTRAINT fk_message_templates_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
