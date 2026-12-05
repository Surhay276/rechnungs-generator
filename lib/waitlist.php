<?php
// Warteliste mit Double-Opt-in. Bestätigen und Abmelden per Knopf (POST), GET zeigt nur die Knopf-Seite.
// Reine Logik, ohne Ausgabe: warteliste.php ruft wl_handle() auf und
// sendet die Antwort. So lässt sich alles mit SQLite testen (tools/tests/waitlist.test.php).
// Dieser Ordner ist per .htaccess gesperrt.
declare(strict_types=1);

require_once __DIR__ . '/mail_signature.php';

const WL_LIMIT = 100;                       // Gründerplätze
const WL_TOKEN_TTL = 7 * 86400;             // Bestätigungslink gilt 7 Tage
const WL_CONSENT_VERSION = '2026-12-04-ich'; // Stand des Einwilligungstextes auf der Formularseite (Ich-Form, mit Namensfeld)
const WL_RATE_IP_PER_HOUR = 5;
const WL_RATE_MAIL_PER_DAY = 3;
const WL_PLANS = ['free', 'plus', 'pro', 'unsure'];
const WL_BILLING = ['monthly', 'yearly'];
const WL_LANGS = ['de', 'en', 'tr'];
const WL_HOSTS = ['saldwell.com', 'www.saldwell.com', 'saldwell.de', 'www.saldwell.de'];
// Deutsche Seiten liegen unter saldwell.de ohne /de davor. saldwell.com/de/... leitet ohnehin per 301 dorthin (.htaccess),
// deshalb zeigen deutsche Weiterleitungen gleich auf die Zieladresse (ein Umweg weniger).
const WL_DE_SITE = 'https://saldwell.de';

const WL_PATHS = [
  'de' => ['form' => '/de/warteliste/', 'check' => '/de/warteliste/pruefen/', 'confirmed' => '/de/warteliste/bestaetigt/', 'unsubscribed' => '/de/warteliste/abgemeldet/', 'error' => '/de/warteliste/fehler/'],
  'en' => ['form' => '/waitlist/', 'check' => '/waitlist/check/', 'confirmed' => '/waitlist/confirmed/', 'unsubscribed' => '/waitlist/unsubscribed/', 'error' => '/waitlist/error/'],
  'tr' => ['form' => '/tr/bekleme-listesi/', 'check' => '/tr/bekleme-listesi/kontrol/', 'confirmed' => '/tr/bekleme-listesi/onaylandi/', 'unsubscribed' => '/tr/bekleme-listesi/cikis/', 'error' => '/tr/bekleme-listesi/hata/'],
];

// ---------------------------------------------------------------------------------------------
// Konfiguration und Datenbank

/** Lädt die Konfiguration aus der ersten vorhandenen Datei. Wirft, wenn keine da ist. */
function wl_load_config(array $candidates): array {
  foreach ($candidates as $file) {
    if (is_string($file) && $file !== '' && is_file($file) && is_readable($file)) {
      // Änderungen an der Konfiguration sofort wirksam machen, auch wenn OPcache die alte Fassung hält.
      if (function_exists('opcache_invalidate')) { @opcache_invalidate($file, true); }
      $cfg = require $file;
      if (!is_array($cfg)) { throw new RuntimeException('Konfiguration ist kein Array: ' . $file); }
      foreach (['db_dsn', 'secret'] as $k) {
        if (empty($cfg[$k])) { throw new RuntimeException('Konfiguration ohne ' . $k); }
      }
      if (strlen((string)$cfg['secret']) < 32) { throw new RuntimeException('secret ist zu kurz (mind. 32 Zeichen)'); }
      return $cfg;
    }
  }
  throw new RuntimeException('Keine Konfigurationsdatei gefunden');
}

/**
 * Grobe, nicht geheime Fehlerursache für den Zähler (?action=count), damit sich die Einrichtung
 * ohne Server-Log prüfen lässt. Gibt nie Meldungstexte, Pfade, Benutzernamen oder Passwörter preis.
 */
function wl_reason(Throwable $e): string {
  // PDOException erbt von RuntimeException, deshalb zuerst prüfen
  if ($e instanceof PDOException) {
    $code = preg_match('/\[(\d{4})\]/', $e->getMessage(), $m) ? (int)$m[1] : 0;
    if ($code === 1045 || $code === 1044 || $code === 1698) { return 'db_login'; }
    if ($code === 1049) { return 'db_name'; }
    if ($code === 2002 || $code === 2003 || $code === 2005 || $code === 2006) { return 'db_connect'; }
    return 'db';
  }
  if ($e instanceof RuntimeException && $e->getMessage() === 'Keine Konfigurationsdatei gefunden') { return 'config_missing'; }
  if ($e instanceof ParseError || $e instanceof RuntimeException) { return 'config_invalid'; }
  return 'server';
}

/** Zeichensatz kommt aus dem DSN (charset=utf8mb4). Zeiten rechnet PHP in UTC, die DB nutzt keine NOW()-Funktionen. */
function wl_pdo(array $cfg): PDO {
  if (isset($cfg['pdo']) && $cfg['pdo'] instanceof PDO) { return $cfg['pdo']; }
  $pdo = new PDO((string)$cfg['db_dsn'], (string)($cfg['db_user'] ?? ''), (string)($cfg['db_pass'] ?? ''), [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
  ]);
  return $pdo;
}

function wl_is_mysql(PDO $pdo): bool {
  return $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
}

/** Zeilensperre beim Lesen: MySQL/MariaDB kennt FOR UPDATE, SQLite sperrt beim Schreiben ohnehin die ganze Datei. */
function wl_for_update(PDO $pdo): string {
  return wl_is_mysql($pdo) ? ' FOR UPDATE' : '';
}

function wl_ts(int $t): string { return gmdate('Y-m-d H:i:s', $t); }

// ---------------------------------------------------------------------------------------------
// Hilfsfunktionen

function wl_b64url(string $bin): string { return rtrim(strtr(base64_encode($bin), '+/', '-_'), '='); }

function wl_new_token(): string { return wl_b64url(random_bytes(32)); }

function wl_valid_token(string $t): bool { return (bool)preg_match('/^[A-Za-z0-9_-]{43}$/', $t); }

function wl_hmac(array $cfg, string $value): string { return hash_hmac('sha256', $value, (string)$cfg['secret']); }

/** Abmelde-Token: aus id und Zeitpunkt abgeleitet, damit jede spätere Mail denselben gültigen Link enthält. */
function wl_unsub_token(array $cfg, int $id, string $createdAt): string {
  return wl_b64url(hash_hmac('sha256', 'unsub|' . $id . '|' . $createdAt, (string)$cfg['secret'], true));
}

function wl_normalize_email(string $raw): ?string {
  $email = strtolower(trim($raw));
  if ($email === '' || strlen($email) > 254 || preg_match('/[\r\n\t\0 ]/', $email)) { return null; }
  if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { return null; }
  return $email;
}

/** Name: Steuerzeichen raus, Leerraum zusammenfassen, 1 bis 100 Zeichen. Sonst null. */
function wl_clean_name(string $raw): ?string {
  $n = preg_replace('/[\p{C}]+/u', ' ', $raw);
  if ($n === null) { return null; } // kein gültiges UTF-8
  $n = trim((string)preg_replace('/\s+/u', ' ', $n));
  return preg_match('/^.{1,100}$/u', $n) ? $n : null;
}

function wl_lang(mixed $l): string { return is_string($l) && in_array($l, WL_LANGS, true) ? $l : 'de'; }

/** Formular- und Query-Werte: Arrays (name[]=...) werden zu leerem Text, damit nichts unerwartet umgewandelt wird. */
function wl_str(mixed $v): string { return is_scalar($v) ? (string)$v : ''; }

function wl_base_url(array $cfg): string { return rtrim((string)($cfg['base_url'] ?? 'https://saldwell.com'), '/'); }

/** Origin/Referer-Prüfung gegen CSRF. Fehlen beide Header, wird durchgelassen (manche Datenschutz-Einstellungen entfernen sie). */
function wl_origin_ok(array $req, array $cfg): bool {
  $hosts = array_merge(WL_HOSTS, (array)($cfg['allowed_hosts'] ?? []));
  foreach (['origin', 'referer'] as $h) {
    $v = (string)($req[$h] ?? '');
    if ($v === '') { continue; }
    $host = parse_url($v, PHP_URL_HOST);
    $scheme = parse_url($v, PHP_URL_SCHEME);
    return is_string($host) && in_array(strtolower($host), $hosts, true) && $scheme === 'https';
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Antworten

/** Adresse einer Wartelisten-Seite für Weiterleitungen: DE direkt auf saldwell.de, EN/TR wie bisher als Pfad. */
function wl_page(string $lang, string $page): string {
  $lang = wl_lang($lang);
  $path = WL_PATHS[$lang][$page];
  return $lang === 'de' ? WL_DE_SITE . substr($path, 3) : $path;
}

function wl_json(int $status, array $data, string $cache = 'no-store'): array {
  return ['status' => $status, 'headers' => ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => $cache], 'body' => json_encode($data, JSON_UNESCAPED_SLASHES)];
}

function wl_redirect(string $location): array {
  return ['status' => 303, 'headers' => ['Location' => $location, 'Cache-Control' => 'no-store'], 'body' => ''];
}

/**
 * Antwort auf das Formular: JSON für fetch, sonst Weiterleitung (ohne JavaScript).
 * Erfolg führt auf "Mail prüfen". code 'recent' (Adresse hat heute schon genug Mails bekommen) bzw. 'resent'
 * (neuer Link angefordert) zeigt dort per Anker denselben Hinweis wie die Statuszeile mit JavaScript.
 */
function wl_form_result(array $req, string $lang, bool $ok, string $code, int $status): array {
  if (!empty($req['wants_json'])) { return wl_json($status, ['ok' => $ok, 'code' => $code]); }
  if ($ok) { return wl_redirect(wl_page($lang, 'check') . (WL_CHECK_ANCHOR[$code] ?? '')); }
  return wl_redirect(wl_page($lang, 'form') . '#fehler-' . $code);
}

/** Anker auf der Seite "Mail prüfen" (per CSS :target sichtbar). */
const WL_CHECK_ANCHOR = ['recent' => '#schon-gesendet', 'resent' => '#neuer-link'];

/** Antwort auf "Neuen Link anfordern" (Fehlerseite). Fehler ohne JavaScript: zurück zur Fehlerseite mit Anker. */
function wl_resend_result(array $req, string $lang, bool $ok, string $code, int $status): array {
  if ($ok || !empty($req['wants_json'])) { return wl_form_result($req, $lang, $ok, $code, $status); }
  return wl_redirect(wl_page($lang, 'error') . '#fehler-' . (in_array($code, ['email', 'rate'], true) ? $code : 'err'));
}

// ---------------------------------------------------------------------------------------------
// Einstieg

/**
 * $req: method, action, get[], post[], ip, wants_json, origin, referer
 * $cfg: Konfiguration (db_dsn, secret, ... oder pdo für Tests, mailer für Tests)
 * Rückgabe: ['status' => int, 'headers' => [..], 'body' => string]
 */
function wl_handle(array $req, array $cfg, ?int $now = null): array {
  $now = $now ?? time();
  $method = strtoupper((string)($req['method'] ?? 'GET'));
  $action = (string)($req['action'] ?? '');
  $lang = wl_lang($method === 'POST' ? ($req['post']['lang'] ?? null) : ($req['get']['lang'] ?? null));

  try {
    // Erste Nutzung bzw. ältere Tabelle: Schema anlegen oder nachrüsten und die Anfrage genau einmal wiederholen.
    return wl_with_schema($cfg, fn(array $c) => wl_dispatch($req, $c, $method, $action, $lang, $now));
  } catch (Throwable $e) {
    error_log('warteliste: ' . get_class($e) . ': ' . $e->getMessage());
    if ($action === 'count') { return wl_json(503, ['ok' => false, 'code' => 'unavailable', 'reason' => wl_reason($e)], 'no-store'); }
    if ($action === 'unsubscribe' && wl_is_one_click($req)) { return wl_json(503, ['ok' => false, 'code' => 'server']); }
    if ($action === 'confirm' || $action === 'unsubscribe') { return wl_redirect(wl_page($lang, 'error') . '?r=server'); }
    if ($action === 'resend') { return wl_resend_result($req, $lang, false, 'server', 503); }
    return wl_form_result($req, $lang, false, 'server', 503);
  }
}

function wl_dispatch(array $req, array $cfg, string $method, string $action, string $lang, int $now): array {
  if ($action === 'count') {
    if ($method !== 'GET' && $method !== 'HEAD') { return wl_json(405, ['ok' => false, 'code' => 'method']); }
    return wl_count($cfg, $now);
  }
  if ($action === 'confirm' && ($method === 'GET' || $method === 'POST')) { return wl_confirm($req, $cfg, $lang, $now); }
  if ($action === 'unsubscribe' && ($method === 'GET' || $method === 'POST')) { return wl_unsubscribe($req, $cfg, $lang, $now); }
  if ($action === 'resend') {
    if ($method !== 'POST') { return wl_resend_result($req, $lang, false, 'method', 405); }
    return wl_resend($req, $cfg, $lang, $now);
  }
  if ($action === 'subscribe' || ($action === '' && $method === 'POST')) {
    if ($method !== 'POST') { return wl_form_result($req, $lang, false, 'method', 405); }
    return wl_subscribe($req, $cfg, $lang, $now);
  }
  return wl_redirect(wl_page($lang, 'form'));
}

// ---------------------------------------------------------------------------------------------
// Schema: legt die Tabellen beim ersten Aufruf selbst an (kein phpMyAdmin nötig).
// MySQL/MariaDB: Anweisungen aus sql/001_waitlist.sql (einzige Quelle). SQLite (Tests): WL_SCHEMA_SQLITE,
// tools/tests/waitlist.test.php prüft, dass Spalten und eindeutige Schlüssel mit der SQL-Datei übereinstimmen.

const WL_SCHEMA_FILE = __DIR__ . '/../sql/001_waitlist.sql';

const WL_SCHEMA_SQLITE = [
  "CREATE TABLE IF NOT EXISTS waitlist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email VARCHAR(254) NULL UNIQUE,
    name VARCHAR(100) NULL,
    plan TEXT NOT NULL DEFAULT 'unsure' CHECK (plan IN ('free','plus','pro','unsure')),
    billing TEXT NULL CHECK (billing IN ('monthly','yearly')),
    lang CHAR(2) NOT NULL DEFAULT 'de',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','unsubscribed')),
    token_hash CHAR(64) NULL UNIQUE,
    token_expires_at DATETIME NULL,
    unsub_hash CHAR(64) NULL UNIQUE,
    created_at DATETIME NOT NULL,
    confirmed_at DATETIME NULL,
    unsubscribed_at DATETIME NULL,
    consent_text_version VARCHAR(32) NOT NULL,
    ip_hash CHAR(64) NULL,
    position INTEGER NULL UNIQUE
  )",
  'CREATE INDEX IF NOT EXISTS idx_waitlist_status_position ON waitlist (status, position)',
  'CREATE INDEX IF NOT EXISTS idx_waitlist_pending ON waitlist (status, token_expires_at)',
  'CREATE TABLE IF NOT EXISTS waitlist_counter (id INTEGER NOT NULL PRIMARY KEY, last_position INTEGER NOT NULL DEFAULT 0)',
  'INSERT OR IGNORE INTO waitlist_counter (id, last_position) VALUES (1, 0)',
  'CREATE TABLE IF NOT EXISTS waitlist_rate (id INTEGER PRIMARY KEY AUTOINCREMENT, bucket CHAR(64) NOT NULL, created_at DATETIME NOT NULL)',
  'CREATE INDEX IF NOT EXISTS idx_waitlist_rate_bucket ON waitlist_rate (bucket, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_waitlist_rate_created ON waitlist_rate (created_at)',
  'CREATE TABLE IF NOT EXISTS waitlist_admin (id INTEGER NOT NULL PRIMARY KEY, pass_hash VARCHAR(255) NOT NULL, changed_at DATETIME NOT NULL)',
  'CREATE TABLE IF NOT EXISTS waitlist_admin_reset (id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash CHAR(64) NOT NULL UNIQUE, expires_at DATETIME NOT NULL, used_at DATETIME NULL)',
  'CREATE TABLE IF NOT EXISTS waitlist_mailing (id INTEGER PRIMARY KEY AUTOINCREMENT, content_hash CHAR(64) NOT NULL UNIQUE, subject VARCHAR(200) NOT NULL, body TEXT NOT NULL, created_at DATETIME NOT NULL, finished_at DATETIME NULL)',
  'CREATE TABLE IF NOT EXISTS waitlist_mailing_sent (id INTEGER PRIMARY KEY AUTOINCREMENT, mailing_id INTEGER NOT NULL, entry_id INTEGER NOT NULL, sent_at DATETIME NOT NULL, ok INTEGER NOT NULL DEFAULT 0, UNIQUE (mailing_id, entry_id))',
];

function wl_is_missing_table(PDOException $e): bool {
  $state = (string)($e->errorInfo[0] ?? $e->getCode());
  return $state === '42S02' || stripos($e->getMessage(), 'no such table') !== false;
}

/** Spalte fehlt (ältere Tabelle ohne "name"): MySQL 42S22, SQLite "no such column" bzw. "has no column named". */
function wl_is_missing_column(PDOException $e): bool {
  $state = (string)($e->errorInfo[0] ?? $e->getCode());
  return $state === '42S22' || (bool)preg_match('/no such column: name|has no column named name/i', $e->getMessage());
}

/** Nachrüsten für Tabellen von vor dem Namensfeld (04.12.2026). Läuft nur, wenn die Spalte fehlt. */
function wl_migrate(PDO $pdo): void {
  $pdo->exec(wl_is_mysql($pdo) ? 'ALTER TABLE waitlist ADD COLUMN name VARCHAR(100) NULL AFTER email' : 'ALTER TABLE waitlist ADD COLUMN name VARCHAR(100) NULL');
  error_log('warteliste: Spalte name ergänzt');
}

/** Führt $fn aus und legt fehlende Tabellen bzw. die Namensspalte bei Bedarf genau einmal an. */
function wl_with_schema(array $cfg, callable $fn): mixed {
  try {
    return $fn($cfg);
  } catch (PDOException $e) {
    $pdo = wl_pdo($cfg);
    if ($pdo->inTransaction()) { $pdo->rollBack(); }
    if (wl_is_missing_table($e)) { wl_install_schema($pdo); }
    elseif (wl_is_missing_column($e)) { wl_migrate($pdo); }
    else { throw $e; }
    if (!isset($cfg['pdo'])) { $cfg['pdo'] = $pdo; }
    return $fn($cfg);
  }
}

/** Anweisungen aus sql/001_waitlist.sql: Kommentare (-- bis Zeilenende) entfernen, an ";" am Zeilenende trennen. */
function wl_mysql_statements(?string $file = null): array {
  $sql = file_get_contents($file ?? WL_SCHEMA_FILE);
  if ($sql === false) { throw new RuntimeException('Schema-Datei nicht lesbar'); }
  $sql = preg_replace('/--[^\n]*/', '', $sql);
  $parts = preg_split('/;\s*(?:\n|$)/', $sql) ?: [];
  return array_values(array_filter(array_map('trim', $parts), fn($p) => $p !== ''));
}

/** Idempotent: CREATE TABLE IF NOT EXISTS und INSERT IGNORE, gleichzeitige Aufrufe stören sich nicht. */
function wl_install_schema(PDO $pdo): void {
  $statements = wl_is_mysql($pdo) ? wl_mysql_statements() : WL_SCHEMA_SQLITE;
  foreach ($statements as $stmt) { $pdo->exec($stmt); }
  error_log('warteliste: Tabellen angelegt bzw. geprüft');
}

// ---------------------------------------------------------------------------------------------
// Aufräumen: unbestätigte Einträge nach 7 Tagen und alte Drossel-Einträge löschen

function wl_cleanup(PDO $pdo, int $now): void {
  $pdo->prepare("DELETE FROM waitlist WHERE status = 'pending' AND token_expires_at < ?")->execute([wl_ts($now)]);
  $pdo->prepare('DELETE FROM waitlist_rate WHERE created_at < ?')->execute([wl_ts($now - 86400)]);
}

function wl_maybe_cleanup(PDO $pdo, array $cfg, int $now): void {
  $p = (float)($cfg['cleanup_probability'] ?? 0.02);
  if ($p > 0 && mt_rand() / mt_getrandmax() < $p) { wl_cleanup($pdo, $now); }
}

// ---------------------------------------------------------------------------------------------
// Drosselung (nur Hashes, keine Klartext-IP oder -Adresse)

function wl_rate_hits(PDO $pdo, string $bucket, int $since): int {
  $st = $pdo->prepare('SELECT COUNT(*) FROM waitlist_rate WHERE bucket = ? AND created_at >= ?');
  $st->execute([$bucket, wl_ts($since)]);
  return (int)$st->fetchColumn();
}

function wl_rate_add(PDO $pdo, string $bucket, int $now): void {
  $pdo->prepare('INSERT INTO waitlist_rate (bucket, created_at) VALUES (?, ?)')->execute([$bucket, wl_ts($now)]);
}

/** Höchstens 5 gültige Anfragen (Anmelden oder neuer Link) pro Stunde und IP. Zählt den Versuch mit, wenn er erlaubt ist. */
function wl_rate_ip(PDO $pdo, array $cfg, string $ip, int $now): bool {
  $bucket = wl_hmac($cfg, 'rate-ip|' . $ip);
  if (wl_rate_hits($pdo, $bucket, $now - 3600) >= WL_RATE_IP_PER_HOUR) { return false; }
  wl_rate_add($pdo, $bucket, $now);
  return true;
}

/**
 * Höchstens 3 Mails pro Adresse und Tag (kein Mail-Bombing). Darüber geht keine Mail raus; die Antwort sagt ehrlich,
 * dass gerade schon eine Mail kam. Das verrät nicht, ob die Adresse auf der Liste steht: gezählt wird jede Anfrage.
 */
function wl_rate_mail(PDO $pdo, array $cfg, string $email, int $now): bool {
  $bucket = wl_hmac($cfg, 'rate-mail|' . $email);
  if (wl_rate_hits($pdo, $bucket, $now - 86400) >= WL_RATE_MAIL_PER_DAY) { return false; }
  wl_rate_add($pdo, $bucket, $now);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Anmeldung

function wl_subscribe(array $req, array $cfg, string $lang, int $now): array {
  $post = (array)($req['post'] ?? []);
  if (!wl_origin_ok($req, $cfg)) { return wl_form_result($req, $lang, false, 'origin', 403); }

  // Spam-Falle: echte Menschen sehen dieses Feld nicht. Antwort wie bei Erfolg, es passiert aber nichts.
  if (trim(wl_str($post['website'] ?? '')) !== '') { return wl_form_result($req, $lang, true, 'pending', 200); }

  // Erst die Eingaben prüfen, dann drosseln: Tippfehler zählen nicht gegen die Grenze je IP.
  // Ungültige Versuche kosten nichts (keine Mail, kein Eintrag), der Schutz gegen Missbrauch bleibt bei den gültigen.
  $email = wl_normalize_email(wl_str($post['email'] ?? ''));
  if ($email === null) { return wl_form_result($req, $lang, false, 'email', 422); }
  $plan = wl_str($post['plan'] ?? 'unsure');
  if (!in_array($plan, WL_PLANS, true)) { return wl_form_result($req, $lang, false, 'plan', 422); }
  $billing = wl_str($post['billing'] ?? '');
  if ($billing === '') { $billing = null; } elseif (!in_array($billing, WL_BILLING, true)) { return wl_form_result($req, $lang, false, 'plan', 422); }
  $name = wl_clean_name(wl_str($post['name'] ?? ''));
  if ($name === null) { return wl_form_result($req, $lang, false, 'name', 422); }
  if (($post['consent'] ?? '') !== '1') { return wl_form_result($req, $lang, false, 'consent', 422); }

  $pdo = wl_pdo($cfg);
  wl_cleanup($pdo, $now);
  $ip = (string)($req['ip'] ?? '');
  $ipHash = wl_hmac($cfg, 'ip|' . $ip);
  if (!wl_rate_ip($pdo, $cfg, $ip, $now)) { return wl_form_result($req, $lang, false, 'rate', 429); }
  if (!wl_rate_mail($pdo, $cfg, $email, $now)) { return wl_form_result($req, $lang, true, 'recent', 200); }

  $row = wl_find_by_email($pdo, $email);
  if ($row === null) {
    try {
      $created = wl_ts($now);
      $pdo->prepare("INSERT INTO waitlist (email, name, plan, billing, lang, status, created_at, consent_text_version, ip_hash) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)")
        ->execute([$email, $name, $plan, $billing, $lang, $created, WL_CONSENT_VERSION, $ipHash]);
      $row = wl_find_by_email($pdo, $email);
    } catch (PDOException $e) {
      if ((string)$e->getCode() !== '23000') { throw $e; }
      $row = wl_find_by_email($pdo, $email); // gleichzeitig angelegt
    }
    if ($row === null) { throw new RuntimeException('Eintrag nach INSERT nicht gefunden'); }
  }

  $id = (int)$row['id'];
  $unsubToken = wl_unsub_token($cfg, $id, (string)$row['created_at']);
  $unsubHash = hash('sha256', $unsubToken);

  if ($row['status'] === 'confirmed') {
    // Bereits bestätigt: nach außen dieselbe Antwort. Die Inhaberin der Adresse bekommt eine kurze Info.
    $pdo->prepare('UPDATE waitlist SET unsub_hash = ? WHERE id = ?')->execute([$unsubHash, $id]);
    $sent = wl_send_mail($cfg, $email, ...wl_mail_already($cfg, wl_lang($row['lang']), $unsubToken));
  } else {
    $token = wl_new_token();
    $pdo->prepare('UPDATE waitlist SET name = ?, plan = ?, billing = ?, lang = ?, token_hash = ?, token_expires_at = ?, unsub_hash = ?, consent_text_version = ?, ip_hash = ? WHERE id = ?')
      ->execute([$name, $plan, $billing, $lang, hash('sha256', $token), wl_ts($now + WL_TOKEN_TTL), $unsubHash, WL_CONSENT_VERSION, $ipHash, $id]);
    $sent = wl_send_mail($cfg, $email, ...wl_mail_confirm($cfg, $lang, $token, $unsubToken, $name));
  }
  if (!$sent) { return wl_form_result($req, $lang, false, 'send', 500); }
  if ($row['status'] !== 'confirmed' && !empty($cfg['admin_to'])) {
    wl_notify_admin($cfg, 'signup', ['name' => $name, 'email' => $email, 'plan' => $plan, 'billing' => $billing, 'lang' => $lang]);
  }
  return wl_form_result($req, $lang, true, 'pending', 200);
}

function wl_find_by_email(PDO $pdo, string $email): ?array {
  $st = $pdo->prepare('SELECT id, status, name, plan, billing, lang, created_at FROM waitlist WHERE email = ?');
  $st->execute([$email]);
  $r = $st->fetch(PDO::FETCH_ASSOC);
  return $r ?: null;
}

// ---------------------------------------------------------------------------------------------
// Neuen Link anfordern (Fehlerseite, nur E-Mail-Feld). Name, Plan, Zahlweise und Sprache kommen aus dem
// bestehenden Eintrag. Nach außen immer dieselbe neutrale Antwort, egal ob es die Adresse gibt.

function wl_resend(array $req, array $cfg, string $lang, int $now): array {
  $post = (array)($req['post'] ?? []);
  if (!wl_origin_ok($req, $cfg)) { return wl_resend_result($req, $lang, false, 'origin', 403); }
  if (trim(wl_str($post['website'] ?? '')) !== '') { return wl_resend_result($req, $lang, true, 'resent', 200); }
  $email = wl_normalize_email(wl_str($post['email'] ?? ''));
  if ($email === null) { return wl_resend_result($req, $lang, false, 'email', 422); }

  $pdo = wl_pdo($cfg);
  $ip = (string)($req['ip'] ?? '');
  if (!wl_rate_ip($pdo, $cfg, $ip, $now)) { return wl_resend_result($req, $lang, false, 'rate', 429); }
  if (!wl_rate_mail($pdo, $cfg, $email, $now)) { return wl_resend_result($req, $lang, true, 'recent', 200); }

  $row = wl_find_by_email($pdo, $email);
  if ($row === null || $row['status'] === 'unsubscribed') { return wl_resend_result($req, $lang, true, 'resent', 200); }
  $id = (int)$row['id'];
  $rowLang = wl_lang($row['lang']);
  $unsubToken = wl_unsub_token($cfg, $id, (string)$row['created_at']);
  $unsubHash = hash('sha256', $unsubToken);
  if ($row['status'] === 'confirmed') {
    $pdo->prepare('UPDATE waitlist SET unsub_hash = ? WHERE id = ?')->execute([$unsubHash, $id]);
    $sent = wl_send_mail($cfg, $email, ...wl_mail_already($cfg, $rowLang, $unsubToken));
  } else {
    $token = wl_new_token();
    $pdo->prepare('UPDATE waitlist SET token_hash = ?, token_expires_at = ?, unsub_hash = ? WHERE id = ?')
      ->execute([hash('sha256', $token), wl_ts($now + WL_TOKEN_TTL), $unsubHash, $id]);
    $sent = wl_send_mail($cfg, $email, ...wl_mail_confirm($cfg, $rowLang, $token, $unsubToken, $row['name'] !== null ? (string)$row['name'] : null));
  }
  if (!$sent) { return wl_resend_result($req, $lang, false, 'send', 500); }
  return wl_resend_result($req, $lang, true, 'resent', 200);
}

// ---------------------------------------------------------------------------------------------
// Bestätigung

function wl_confirm(array $req, array $cfg, string $lang, int $now): array {
  $isPost = strtoupper((string)($req['method'] ?? '')) === 'POST';
  $token = wl_str($isPost ? ($req['post']['t'] ?? '') : ($req['get']['t'] ?? ''));
  if (!wl_valid_token($token)) { return wl_redirect(wl_page($lang, 'error') . '?r=invalid'); }
  if ($isPost && !wl_origin_ok($req, $cfg)) { return wl_redirect(wl_page($lang, 'error') . '?r=origin'); }
  $hash = hash('sha256', $token);
  $pdo = wl_pdo($cfg);
  wl_maybe_cleanup($pdo, $cfg, $now);

  if (!$isPost) {
    // GET ändert nichts: Mail-Scanner öffnen Links automatisch. Erst der Knopf (POST) bestätigt.
    $st = $pdo->prepare('SELECT status, lang, token_hash, token_expires_at, position FROM waitlist WHERE token_hash = ?');
    $st->execute([$hash]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if (!$row || !hash_equals((string)$row['token_hash'], $hash) || $row['status'] === 'unsubscribed') {
      return wl_redirect(wl_page($lang, 'error') . '?r=invalid');
    }
    $lang = wl_lang($row['lang']);
    if ($row['status'] === 'confirmed') { return wl_confirmed_redirect($lang, wl_rank($pdo, (int)$row['position'])); }
    if ((string)$row['token_expires_at'] < wl_ts($now)) { return wl_redirect(wl_page($lang, 'error') . '?r=expired'); }
    return wl_html(200, wl_action_page('confirm', $lang, $token));
  }

  $pdo->beginTransaction();
  try {
    $st = $pdo->prepare('SELECT id, email, name, plan, billing, status, lang, token_hash, token_expires_at, position, created_at FROM waitlist WHERE token_hash = ?' . wl_for_update($pdo));
    $st->execute([$hash]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if (!$row || !hash_equals((string)$row['token_hash'], $hash) || $row['status'] === 'unsubscribed') {
      $pdo->rollBack();
      return wl_redirect(wl_page($lang, 'error') . '?r=invalid');
    }
    $lang = wl_lang($row['lang']);
    $fresh = false;
    if ($row['status'] === 'pending') {
      if ((string)$row['token_expires_at'] < wl_ts($now)) {
        $pdo->rollBack();
        return wl_redirect(wl_page($lang, 'error') . '?r=expired');
      }
      $position = wl_next_position($pdo);
      $up = $pdo->prepare("UPDATE waitlist SET status = 'confirmed', confirmed_at = ?, position = ?, token_expires_at = NULL WHERE id = ? AND status = 'pending'");
      $up->execute([wl_ts($now), $position, (int)$row['id']]);
      if ($up->rowCount() !== 1) { throw new RuntimeException('Bestätigung nicht geschrieben'); }
      $fresh = true;
    } else {
      $position = (int)$row['position'];
    }
    $rank = wl_rank($pdo, $position);
    $pdo->commit();
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) { $pdo->rollBack(); }
    throw $e;
  }

  if ($fresh) {
    // Nur nach einer echten, frischen Bestätigung: kurze Mail mit Platz und dem, was als Nächstes passiert.
    try {
      $unsubToken = wl_unsub_token($cfg, (int)$row['id'], (string)$row['created_at']);
      if (!wl_send_mail($cfg, (string)$row['email'], ...wl_mail_welcome($cfg, $lang, $rank, $unsubToken, $row['name'] !== null ? (string)$row['name'] : null))) {
        error_log('warteliste: Mail nach Bestätigung nicht gesendet');
      }
    } catch (Throwable $e) {
      error_log('warteliste: Mail nach Bestätigung: ' . $e->getMessage());
    }
  }
  if ($fresh && !empty($cfg['admin_to'])) {
    wl_notify_admin($cfg, 'confirmed', ['name' => (string)$row['name'], 'email' => (string)$row['email'], 'plan' => (string)$row['plan'], 'billing' => $row['billing'], 'lang' => $lang, 'rank' => $rank]);
  }
  return wl_confirmed_redirect($lang, $rank);
}

function wl_confirmed_redirect(string $lang, int $rank): array {
  $target = wl_page($lang, 'confirmed');
  return wl_redirect($rank >= 1 && $rank <= WL_LIMIT ? $target . '?p=' . $rank : $target);
}

/** Nächste Position atomar aus der Zählertabelle (Zeilensperre durch UPDATE). */
function wl_next_position(PDO $pdo): int {
  $up = $pdo->prepare('UPDATE waitlist_counter SET last_position = last_position + 1 WHERE id = 1');
  $up->execute();
  if ($up->rowCount() === 0) {
    $pdo->prepare('INSERT INTO waitlist_counter (id, last_position) VALUES (1, 1)')->execute();
    return 1;
  }
  return (int)$pdo->query('SELECT last_position FROM waitlist_counter WHERE id = 1')->fetchColumn();
}

/**
 * Platz unter den aktuell bestätigten Einträgen. Meldet sich jemand ab, rücken die Späteren nach.
 * Damit passen Zähler (bestätigt N, frei 100 minus N) und Platzangabe immer zusammen.
 */
function wl_rank(PDO $pdo, int $position): int {
  $st = $pdo->prepare("SELECT COUNT(*) FROM waitlist WHERE status = 'confirmed' AND position <= ?");
  $st->execute([$position]);
  return (int)$st->fetchColumn();
}

// ---------------------------------------------------------------------------------------------
// Abmeldung: E-Mail, Tokens und IP-Hash werden gelöscht, nur Plan, Sprache und Zeitpunkte bleiben anonym.

/** RFC 8058: Mailprogramme senden POST an die Adresse aus List-Unsubscribe mit dem Feld List-Unsubscribe=One-Click. */
function wl_is_one_click(array $req): bool {
  return strtoupper((string)($req['method'] ?? '')) === 'POST' && wl_str($req['post']['List-Unsubscribe'] ?? '') === 'One-Click';
}

function wl_unsubscribe(array $req, array $cfg, string $lang, int $now): array {
  $isPost = strtoupper((string)($req['method'] ?? '')) === 'POST';
  $oneClick = wl_is_one_click($req);
  $token = wl_str($isPost && !$oneClick ? ($req['post']['t'] ?? '') : ($req['get']['t'] ?? ''));
  if (!wl_valid_token($token)) {
    return $oneClick ? wl_json(400, ['ok' => false, 'code' => 'invalid']) : wl_redirect(wl_page($lang, 'error') . '?r=invalid');
  }
  // Knopf auf unserer Seite: Herkunft prüfen. One-Click kommt vom Mailanbieter und hat keinen Origin von uns.
  if ($isPost && !$oneClick && !wl_origin_ok($req, $cfg)) { return wl_redirect(wl_page($lang, 'error') . '?r=origin'); }
  $hash = hash('sha256', $token);
  $pdo = wl_pdo($cfg);
  $st = $pdo->prepare('SELECT id, status, lang, unsub_hash FROM waitlist WHERE unsub_hash = ?');
  $st->execute([$hash]);
  $row = $st->fetch(PDO::FETCH_ASSOC);
  if (!$row || !hash_equals((string)$row['unsub_hash'], $hash)) {
    return $oneClick ? wl_json(404, ['ok' => false, 'code' => 'invalid']) : wl_redirect(wl_page($lang, 'error') . '?r=invalid');
  }
  $lang = wl_lang($row['lang']);
  if (!$isPost) {
    // GET ändert nichts (Mail-Scanner), nur der Knopf meldet ab.
    if ($row['status'] === 'unsubscribed') { return wl_redirect(wl_page($lang, 'unsubscribed')); }
    return wl_html(200, wl_action_page('unsubscribe', $lang, $token));
  }
  if ($row['status'] !== 'unsubscribed') {
    $pdo->prepare("UPDATE waitlist SET status = 'unsubscribed', email = NULL, name = NULL, token_hash = NULL, token_expires_at = NULL, ip_hash = NULL, unsubscribed_at = ? WHERE id = ?")
      ->execute([wl_ts($now), (int)$row['id']]);
  }
  return $oneClick ? wl_json(200, ['ok' => true, 'code' => 'unsubscribed']) : wl_redirect(wl_page($lang, 'unsubscribed'));
}

// ---------------------------------------------------------------------------------------------
// Knopf-Seite für Bestätigung und Abmeldung (vom Server erzeugt, CSP-konform: keine Inline-Skripte oder -Styles)

const WL_ACTION_TEXT = [
  'de' => [
    'confirm' => ['Eintrag bestätigen', 'Fast geschafft.', 'Klicken Sie auf den Knopf, um Ihren Eintrag auf der Warteliste für Saldwell Plus und Pro zu bestätigen.', 'Eintrag bestätigen'],
    'unsubscribe' => ['Abmelden', 'Von der Warteliste abmelden?', 'Dann löschen wir Ihre E-Mail-Adresse von der Warteliste. Sie bekommen dazu keine Mails mehr.', 'Abmelden'],
    'home' => 'Zur Startseite', 'logo' => 'Saldwell Startseite', 'imprint' => 'Impressum', 'privacy' => 'Datenschutz', 'imprint_url' => '/impressum.html', 'privacy_url' => '/datenschutz.html',
  ],
  'en' => [
    'confirm' => ['Confirm your spot', 'Almost done.', 'Click the button to confirm your spot on the waitlist for Saldwell Plus and Pro.', 'Confirm my spot'],
    'unsubscribe' => ['Unsubscribe', 'Leave the waitlist?', 'We will then delete your email address from the waitlist. You will not get any more emails about it.', 'Unsubscribe'],
    'home' => 'Back to the home page', 'logo' => 'Saldwell home', 'imprint' => 'Legal notice', 'privacy' => 'Privacy policy', 'imprint_url' => '/imprint/', 'privacy_url' => '/privacy/',
  ],
  'tr' => [
    'confirm' => ['Kaydı onaylayın', 'Neredeyse bitti.', 'Saldwell Plus ve Pro bekleme listesindeki kaydınızı onaylamak için düğmeye tıklayın.', 'Kaydı onaylayın'],
    'unsubscribe' => ['Listeden çıkın', 'Bekleme listesinden çıkmak mı istiyorsunuz?', 'O zaman e-posta adresinizi bekleme listesinden sileriz. Bu konuda artık e-posta almazsınız.', 'Listeden çıkın'],
    'home' => 'Ana sayfaya dönün', 'logo' => 'Saldwell ana sayfa', 'imprint' => 'Künye', 'privacy' => 'Gizlilik', 'imprint_url' => '/tr/kunye/', 'privacy_url' => '/tr/gizlilik/',
  ],
];
const WL_HOME = ['de' => '/de/', 'en' => '/', 'tr' => '/tr/'];

function wl_e(string $s): string { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8'); }

function wl_html(int $status, string $html): array {
  return ['status' => $status, 'headers' => ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'no-store'], 'body' => $html];
}

function wl_action_page(string $kind, string $lang, string $token): string {
  $lang = wl_lang($lang);
  $kind = $kind === 'unsubscribe' ? 'unsubscribe' : 'confirm';
  $t = WL_ACTION_TEXT[$lang];
  [$title, $h1, $text, $button] = $t[$kind];
  $home = WL_HOME[$lang];
  // Symbole: Lucide circle-check und log-out (lucide-static 1.88, ISC, siehe tools/icons.py)
  $icon = $kind === 'confirm' ? '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>' : '<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>';
  $arrow = '<svg class="arr" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.75" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
  return '<!doctype html>
<html lang="' . wl_e($lang) . '">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>' . wl_e($title) . ' | Saldwell</title>
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#0F6E63">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/css/tokens.css?v=12">
  <link rel="stylesheet" href="/css/site.css?v=34">
  <link rel="stylesheet" href="/css/pages/warteliste.css?v=10">
  <script src="/js/theme.js?v=11"></script>
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a href="' . wl_e($home) . '" class="logo" aria-label="' . wl_e($t['logo']) . '">
        <img src="/assets/img/logo-mark.svg" alt="" width="28" height="28">
        <span>Saldwell</span>
      </a>
    </div>
  </header>
  <main id="main">
    <section class="wl-done" aria-labelledby="wl-h1">
      <div class="wrap wl-done-inner wl-done-' . wl_e($kind) . '">
        <span class="wl-done-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" stroke-width="1.5">' . $icon . '</svg></span>
        <h1 id="wl-h1" class="wl-title">' . wl_e($h1) . '</h1>
        <p class="lead">' . wl_e($text) . '</p>
        <form class="wl-actions" action="/warteliste.php" method="post">
          <input type="hidden" name="action" value="' . wl_e($kind) . '">
          <input type="hidden" name="t" value="' . wl_e($token) . '">
          <input type="hidden" name="lang" value="' . wl_e($lang) . '">
          <button class="btn btn-primary btn-lg" type="submit">' . wl_e($button) . ' ' . $arrow . '</button>
          <a class="btn btn-ghost btn-lg" href="' . wl_e($home) . '">' . wl_e($t['home']) . '</a>
        </form>
      </div>
    </section>
  </main>
  <footer class="site-footer">
    <div class="wrap footer-bottom">
      <p><a href="' . wl_e($t['imprint_url']) . '">' . wl_e($t['imprint']) . '</a> · <a href="' . wl_e($t['privacy_url']) . '#warteliste">' . wl_e($t['privacy']) . '</a></p>
    </div>
    <p class="wrap footer-by" lang="en">by SurhayDesign</p>
  </footer>
</body>
</html>
';
}

// ---------------------------------------------------------------------------------------------
// Zähler

function wl_count(array $cfg, int $now): array {
  $pdo = wl_pdo($cfg);
  wl_maybe_cleanup($pdo, $cfg, $now);
  $n = (int)$pdo->query("SELECT COUNT(*) FROM waitlist WHERE status = 'confirmed'")->fetchColumn();
  return wl_json(200, ['confirmed' => $n, 'limit' => WL_LIMIT, 'remaining' => max(0, WL_LIMIT - $n)], 'public, max-age=60');
}

// ---------------------------------------------------------------------------------------------
// Mails

/** Versand. Tests setzen $cfg['mailer'] (callable) oder mail_transport = 'log' mit mail_log = Dateipfad.
 *  Die Abmelde-Kopfzeilen ($extraHeaders) gehen nur bei mail() mit; über die API steht der Abmeldelink im Text. */
function wl_send_mail(array $cfg, string $to, string $subject, string $body, array $extraHeaders = []): bool {
  if (wl_normalize_email($to) === null) { return false; } // keine Nutzerdaten ungeprüft in Header
  if (isset($cfg['mailer']) && is_callable($cfg['mailer'])) { return (bool)($cfg['mailer'])($to, $subject, $body, $extraHeaders); }
  if (($cfg['mail_transport'] ?? 'mail') === 'log') {
    $line = json_encode(['to' => $to, 'subject' => $subject, 'body' => $body, 'headers' => $extraHeaders], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
    return file_put_contents((string)($cfg['mail_log'] ?? sys_get_temp_dir() . '/saldwell-mail.log'), $line, FILE_APPEND | LOCK_EX) !== false;
  }
  // Bevorzugt die Hostinger Mail API (DKIM-signiert, kommt zuverlässig an), wie beim Kontaktformular (lib/mail.php).
  // Ohne API-Zugang auf dem Server (public_html/kontakt-config.php) oder mit mail_transport = 'mail': PHP mail().
  if (($cfg['mail_transport'] ?? 'auto') !== 'mail') {
    require_once __DIR__ . '/mail.php';
    if (saldwell_mail_config() !== null) { return saldwell_mail_send($to, $subject, $body); }
  }
  $from = (string)($cfg['mail_from'] ?? 'kontakt@saldwell.com');
  $headers = array_merge([
    'From: Saldwell <' . $from . '>',
    'Reply-To: ' . (string)($cfg['reply_to'] ?? 'kontakt@saldwell.com'),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    'Auto-Submitted: auto-generated',
  ], $extraHeaders);
  $encSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
  return mail($to, $encSubject, $body, implode("\r\n", $headers), '-f' . $from);
}

function wl_unsub_url(array $cfg, string $lang, string $unsubToken): string {
  return wl_base_url($cfg) . '/warteliste.php?action=unsubscribe&t=' . $unsubToken . '&lang=' . $lang;
}

function wl_unsub_headers(string $url): array {
  return ['List-Unsubscribe: <' . $url . '>', 'List-Unsubscribe-Post: List-Unsubscribe=One-Click'];
}

function wl_mail_footer(string $lang, string $unsubUrl): string {
  $t = [
    'de' => "Abmelden mit einem Klick:\n{$unsubUrl}\n\nImpressum: https://saldwell.com/impressum.html\nDatenschutz: https://saldwell.com/datenschutz.html#warteliste\n\n",
    'en' => "Unsubscribe with one click:\n{$unsubUrl}\n\nLegal notice: https://saldwell.com/imprint/\nPrivacy: https://saldwell.com/privacy/#warteliste\n\n",
    'tr' => "Tek tıkla listeden çıkın:\n{$unsubUrl}\n\nKünye: https://saldwell.com/tr/kunye/\nGizlilik: https://saldwell.com/tr/gizlilik/#warteliste\n\n",
  ];
  return $t[$lang] . saldwell_signature_text($lang);
}

/** Anrede mit Namen, falls vorhanden. */
function wl_hello(string $lang, ?string $name): string {
  $n = $name !== null && $name !== '' ? ' ' . $name : '';
  return ['de' => "Hallo{$n},", 'en' => "Hi{$n},", 'tr' => "Merhaba{$n},"][$lang];
}

/** @return array{0:string,1:string,2:array} Betreff, Text, Zusatz-Header */
function wl_mail_confirm(array $cfg, string $lang, string $token, string $unsubToken, ?string $name = null): array {
  $link = wl_base_url($cfg) . '/warteliste.php?action=confirm&t=' . $token . '&lang=' . $lang;
  $unsub = wl_unsub_url($cfg, $lang, $unsubToken);
  $hi = wl_hello($lang, $name);
  $t = [
    'de' => ['Bitte bestätigen Sie Ihre Anmeldung zur Saldwell-Warteliste',
      "{$hi}\n\nSie möchten auf die Warteliste für Saldwell Plus und Pro. Bitte bestätigen Sie Ihre E-Mail-Adresse mit diesem Link:\n\n{$link}\n\nDer Link ist 7 Tage gültig. Er öffnet eine Seite mit dem Knopf „Eintrag bestätigen“. Erst nach dem Klick darauf stehen Sie auf der Liste.\n\nWenn Sie sich nicht eingetragen haben, ignorieren Sie diese Mail. Dann passiert nichts weiter und wir löschen die Anfrage nach 7 Tagen.\n\n"],
    'en' => ['Please confirm your spot on the Saldwell waitlist',
      "{$hi}\n\nyou asked to join the waitlist for Saldwell Plus and Pro. Please confirm your email address with this link:\n\n{$link}\n\nThe link is valid for 7 days. It opens a page with a “Confirm my spot” button. You are only on the list after you click that button.\n\nIf you did not sign up, just ignore this email. Nothing else will happen and we delete the request after 7 days.\n\n"],
    'tr' => ['Saldwell bekleme listesi kaydınızı onaylayın',
      "{$hi}\n\nSaldwell Plus ve Pro için bekleme listesine katılmak istediniz. Lütfen e-posta adresinizi bu bağlantıyla onaylayın:\n\n{$link}\n\nBağlantı 7 gün geçerlidir. Bağlantı, “Kaydı onaylayın” düğmesinin olduğu bir sayfa açar. Listeye ancak bu düğmeye tıkladıktan sonra eklenirsiniz.\n\nKaydı siz yapmadıysanız bu e-postayı dikkate almayın. Başka bir şey olmaz ve talebi 7 gün sonra sileriz.\n\n"],
  ][$lang];
  return [$t[0], $t[1] . wl_mail_footer($lang, $unsub), wl_unsub_headers($unsub)];
}

function wl_mail_already(array $cfg, string $lang, string $unsubToken): array {
  $unsub = wl_unsub_url($cfg, $lang, $unsubToken);
  $t = [
    'de' => ['Sie stehen schon auf der Saldwell-Warteliste',
      "Hallo,\n\ngerade wollte jemand diese Adresse noch einmal auf die Warteliste für Saldwell Plus und Pro setzen. Sie stehen schon darauf und müssen nichts tun.\n\nWenn Sie das nicht waren, ignorieren Sie diese Mail.\n\n"],
    'en' => ['You are already on the Saldwell waitlist',
      "Hi,\n\nsomeone just tried to add this address to the waitlist for Saldwell Plus and Pro again. You are already on it, so there is nothing to do.\n\nIf that was not you, just ignore this email.\n\n"],
    'tr' => ['Zaten Saldwell bekleme listesindesiniz',
      "Merhaba,\n\nbiri bu adresi Saldwell Plus ve Pro bekleme listesine tekrar eklemek istedi. Zaten listedesiniz, bir şey yapmanıza gerek yok.\n\nBu siz değilseniz bu e-postayı dikkate almayın.\n\n"],
  ][$lang];
  return [$t[0], $t[1] . wl_mail_footer($lang, $unsub), wl_unsub_headers($unsub)];
}

/** Mail nach der Bestätigung: Platz und was als Nächstes passiert. Gründerpreis nur für Platz 1 bis 100. */
function wl_mail_welcome(array $cfg, string $lang, int $rank, string $unsubToken, ?string $name = null): array {
  $lang = wl_lang($lang);
  $unsub = wl_unsub_url($cfg, $lang, $unsubToken);
  $hi = wl_hello($lang, $name);
  $founder = $rank >= 1 && $rank <= WL_LIMIT;
  $t = [
    'de' => ['Sie sind auf der Saldwell-Warteliste',
      "{$hi}\n\ndanke für Ihre Bestätigung. Sie stehen auf Platz {$rank} der Warteliste für Saldwell Plus und Pro.\n\n"
      . ($founder ? "Der Gründerpreis gilt für Platz 1 bis 100. Damit ist er Ihnen sicher.\n\n" : "Der Gründerpreis gilt für Platz 1 bis 100. Diese Plätze sind leider schon vergeben.\n\n")
      . "Wie geht es weiter? Sie müssen nichts tun. Wir melden uns per Mail, sobald Plus und Pro starten.\n\n"],
    'en' => ['You are on the Saldwell waitlist',
      "{$hi}\n\nthank you for confirming. You are number {$rank} on the waitlist for Saldwell Plus and Pro.\n\n"
      . ($founder ? "The founder price applies to spots 1 to 100, so it is yours.\n\n" : "The founder price applies to spots 1 to 100. Sorry, those spots are already taken.\n\n")
      . "What happens next? Nothing for you to do. We will email you as soon as Plus and Pro launch.\n\n"],
    'tr' => ['Saldwell bekleme listesindesiniz',
      "{$hi}\n\nonayınız için teşekkürler. Saldwell Plus ve Pro bekleme listesinde {$rank}. sıradasınız.\n\n"
      . ($founder ? "Kurucu fiyatı 1 ile 100 arasındaki sıralar için geçerlidir. Böylece bu fiyat sizin.\n\n" : "Kurucu fiyatı 1 ile 100 arasındaki sıralar için geçerlidir. Bu yerler maalesef doldu.\n\n")
      . "Sırada ne var? Bir şey yapmanıza gerek yok. Plus ve Pro başlar başlamaz size e-posta göndereceğiz.\n\n"],
  ][$lang];
  return [$t[0], $t[1] . wl_mail_footer($lang, $unsub), wl_unsub_headers($unsub)];
}

const WL_PLAN_DE = ['free' => 'Free', 'plus' => 'Plus', 'pro' => 'Pro', 'unsure' => 'noch unsicher'];
const WL_BILLING_DE = ['monthly' => 'monatlich', 'yearly' => 'jährlich'];

/**
 * Info an den Betreiber (admin_to) bei jeder neuen Anmeldung ($kind = 'signup') und bei jeder Bestätigung
 * ($kind = 'confirmed'). Enthält Name und E-Mail, damit Surhay den Überblick behält (Surhay-Vorgabe, 04.12.2026).
 * Name und Adresse stehen nur im Text, nie in Kopfzeilen; der Betreff wird kodiert.
 */
function wl_notify_admin(array $cfg, string $kind, array $d): void {
  $to = (string)$cfg['admin_to'];
  $name = (string)($d['name'] ?? '');
  $plan = WL_PLAN_DE[(string)($d['plan'] ?? '')] ?? 'unbekannt';
  $billing = WL_BILLING_DE[(string)($d['billing'] ?? '')] ?? 'keine Angabe';
  $base = wl_base_url($cfg);
  $when = (new DateTimeImmutable('now', new DateTimeZone('Europe/Berlin')))->format('d.m.Y, H:i') . ' Uhr';
  if ($kind === 'confirmed') {
    $rank = (int)($d['rank'] ?? 0);
    $subject = "Warteliste: {$name} hat bestätigt (Platz {$rank})";
    $intro = "{$name} hat die Anmeldung bestätigt und steht jetzt auf Platz {$rank}.";
  } else {
    $subject = "Warteliste: neue Anmeldung von {$name}";
    $intro = "{$name} hat sich gerade eingetragen. Sobald die Person den Link in ihrer Mail anklickt, steht sie fest auf der Liste.";
  }
  $body = "{$intro}\n\n"
    . "Name: {$name}\n"
    . 'E-Mail: ' . (string)($d['email'] ?? '') . "\n"
    . "Plan: {$plan}\n"
    . "Zahlweise: {$billing}\n"
    . 'Sprache: ' . strtoupper((string)($d['lang'] ?? '')) . "\n"
    . "Zeit: {$when}\n\n"
    . "Alle Einträge: {$base}/intern/warteliste/\n\n"
    . saldwell_signature_text('de');
  try {
    if (!wl_send_mail($cfg, $to, $subject, $body)) { error_log('warteliste: Admin-Mail nicht gesendet'); }
  } catch (Throwable $e) {
    error_log('warteliste: Admin-Mail: ' . $e->getMessage());
  }
}
