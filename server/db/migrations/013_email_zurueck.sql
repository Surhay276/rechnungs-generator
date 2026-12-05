-- 013_email_zurueck: „Das war ich nicht“ nach einer E-Mail-Änderung (BPMN S19).
-- Die Hinweis-Mail an die alte Adresse enthält einen einmaligen Link (email_tokens.purpose = 'email_revert',
-- 7 Tage). Er setzt die alte Adresse zurück, beendet alle Sitzungen und verlangt ein neues Passwort.
-- old_email hält die Adresse, die zurückgesetzt wird (nur bei 'email_revert' gesetzt; wird mit dem Token gelöscht).
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Routen: server/auth/kontodaten.js.

ALTER TABLE email_tokens
  MODIFY COLUMN purpose ENUM('verify','reset','email_change','account_delete','email_revert') NOT NULL;

ALTER TABLE email_tokens
  ADD COLUMN old_email VARCHAR(254) NULL;
