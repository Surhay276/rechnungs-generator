-- 009_kontodaten: Kontodaten in den Einstellungen ändern (Name, E-Mail, Passwort).
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Routen: server/auth/kontodaten.js.
--
-- users.name: Anzeigename der Person (nicht die Firma), NULL = nicht angegeben.
-- users.pending_email: neue Adresse, solange die Änderung nicht bestätigt ist. Getauscht wird erst
--   mit dem Link aus der Mail an die neue Adresse (email_tokens.purpose = 'email_change', 24 h).
--   Nicht eindeutig: vergeben ist eine Adresse erst, wenn sie in users.email steht.

ALTER TABLE users
  ADD COLUMN name VARCHAR(120) NULL AFTER email,
  ADD COLUMN pending_email VARCHAR(254) NULL AFTER name;

ALTER TABLE email_tokens
  MODIFY COLUMN purpose ENUM('verify','reset','email_change') NOT NULL;
