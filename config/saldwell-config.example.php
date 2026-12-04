<?php
// Vorlage für die Konfiguration der Warteliste. KEINE echten Werte in dieses Repo schreiben.
// Kopie ablegen als: eine Ebene ÜBER public_html, also z. B. /home/u123456789/domains/saldwell.com/saldwell-config.php
// (warteliste.php sucht dirname(__DIR__) . '/saldwell-config.php') oder Pfad in der Umgebungsvariable SALDWELL_CONFIG.
// Dateirechte 600 (nur der eigene Nutzer darf lesen).
declare(strict_types=1);

return [
  // Hostinger: hPanel > Datenbanken > MySQL-Datenbanken. Host ist localhost (gleicher Server).
  // Die Tabellen legt warteliste.php beim ersten Aufruf selbst an (Schema aus sql/001_waitlist.sql);
  // der Datenbanknutzer braucht dafür CREATE-Rechte (bei Hostinger Standard).
  'db_dsn'  => 'mysql:host=localhost;dbname=u000000000_saldwell;charset=utf8mb4',
  'db_user' => 'u000000000_saldwell',
  'db_pass' => 'HIER_DAS_DATENBANK_PASSWORT',

  // Zufallswert, mind. 32 Zeichen, z. B. erzeugt mit: php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
  // Wird für IP-Hashes, Drossel-Hashes und Abmeldelinks benutzt. Nicht ändern, sonst werden alte Abmeldelinks ungültig.
  'secret'  => 'HIER_64_ZUFAELLIGE_HEX_ZEICHEN',

  // Absender der Mails (Postfach oder Alias muss bei Hostinger für saldwell.com existieren, SPF/DKIM aktiv)
  'mail_from' => 'no-reply@saldwell.com',
  'reply_to'  => 'kontakt@saldwell.com',

  // Optional: kurze Info bei jeder Bestätigung (ohne E-Mail-Adresse der Person). Leer lassen = keine Info.
  'admin_to'  => '',

  // Passwort für die interne Übersicht /intern/warteliste/ (mind. 12 Zeichen). Ohne diese Zeile bleibt die Übersicht gesperrt.
  'admin_password' => 'HIER_EIN_EIGENES_PASSWORT',

  // Optional: Adresse für Links in Mails (Standard https://saldwell.com)
  // 'base_url' => 'https://saldwell.com',
];
