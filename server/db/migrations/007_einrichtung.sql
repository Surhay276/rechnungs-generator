-- 007_einrichtung: Stand der Einrichtung nach der Registrierung (Konto-Onboarding).
-- Läuft auf MySQL 8.0 und MariaDB 10.6+. Logik: server/einrichtung/schritte.js.
--
-- Gespeichert wird nur, was sich nicht aus den Daten ableiten lässt (je Person):
--   { erledigt: ['bezahlung'], ausgeblendet: true|false, uebernahme: 'ja'|'nein', aktualisiert: ISO }
-- Firmendaten (Mindestangaben), IBAN und erste abgeschlossene Rechnung leitet der Server ab.
-- NULL = noch nichts gespeichert.

ALTER TABLE users
  ADD COLUMN onboarding JSON NULL AFTER locale;
