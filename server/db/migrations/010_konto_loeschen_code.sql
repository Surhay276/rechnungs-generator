-- 010_konto_loeschen_code: Konto löschen in zwei Schritten (Surhay 05.12.2026).
-- Erst Passwort, dann ein sechsstelliger Code per E-Mail (email_tokens.purpose = 'account_delete', 15 min).
-- token_hash = SHA-256 von "<user_id>:<code>", damit gleiche Codes verschiedener Personen nicht kollidieren.
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Routen: server/datenschutz/index.js.

ALTER TABLE email_tokens
  MODIFY COLUMN purpose ENUM('verify','reset','email_change','account_delete') NOT NULL;
