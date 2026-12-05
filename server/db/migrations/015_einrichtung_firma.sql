-- 015_einrichtung_firma: Einrichtung je Firma merken und Fehler-Mails der Serien nur einmal.
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Logik: server/einrichtung/umleitung.js, server/serien/lauf.js.
--
-- companies.einrichtung_gesehen_at: Wann die Einrichtung (/konto/willkommen.html) für diese Firma
-- zum ersten Mal geöffnet wurde. NULL = noch nie. Die Übersicht leitet den Inhaber einer Firma mit
-- fehlenden Mindestangaben nur so lange in die Einrichtung, wie hier NULL steht (auch nach „Später“
-- also nicht noch einmal). Bestand: Firmen von Personen, die die Einrichtung schon gesehen haben
-- (users.onboarding gesetzt), gelten als gesehen, damit niemand erneut umgeleitet wird.
--
-- recurring_invoices.error_mail_art: Fehlerart, zu der der Inhaber schon eine Mail bekommen hat
-- ('entwurf', 'versand' oder 'erstellen'). Gleiche Art noch einmal: keine neue Mail. Ein Lauf ohne
-- Fehler setzt sie zurück.

ALTER TABLE companies
  ADD COLUMN einrichtung_gesehen_at DATETIME(3) NULL;

UPDATE companies c
   SET c.einrichtung_gesehen_at = CURRENT_TIMESTAMP(3)
 WHERE c.einrichtung_gesehen_at IS NULL
   AND EXISTS (SELECT 1 FROM users u WHERE u.id = c.owner_user_id AND u.onboarding IS NOT NULL);

ALTER TABLE recurring_invoices
  ADD COLUMN error_mail_art VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER last_error;
