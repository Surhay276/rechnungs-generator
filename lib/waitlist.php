<?php
// Warteliste mit Double-Opt-in. Reine Logik, ohne Ausgabe: warteliste.php ruft wl_handle() auf und
// sendet die Antwort. So lässt sich alles mit SQLite testen (tools/tests/waitlist.test.php).
// Dieser Ordner ist per .htaccess gesperrt.
declare(strict_types=1);

const WL_LIMIT = 100;                       // Gründerplätze
const WL_TOKEN_TTL = 7 * 86400;             // Bestätigungslink gilt 7 Tage
const WL_CONSENT_VERSION = '2026-12-04';    // Stand des Einwilligungstextes auf der Formularseite
const WL_RATE_IP_PER_HOUR = 5;
const WL_RATE_MAIL_PER_DAY = 3;
const WL_PLANS = ['free', 'plus', 'pro', 'unsure'];
const WL_BILLING = ['monthly', 'yearly'];
const WL_LANGS = ['de', 'en', 'tr'];
const WL_HOSTS = ['saldwell.com', 'www.saldwell.com', 'saldwell.de', 'www.saldwell.de'];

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

function wl_json(int $status, array $data, string $cache = 'no-store'): array {
  return ['status' => $status, 'headers' => ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => $cache], 'body' => json_encode($data, JSON_UNESCAPED_SLASHES)];
}

function wl_redirect(string $location): array {
  return ['status' => 303, 'headers' => ['Location' => $location, 'Cache-Control' => 'no-store'], 'body' => ''];
}

/** Antwort auf das Formular: JSON für fetch, sonst Weiterleitung (ohne JavaScript). */
function wl_form_result(array $req, string $lang, bool $ok, string $code, int $status): array {
  if (!empty($req['wants_json'])) { return wl_json($status, ['ok' => $ok, 'code' => $code]); }
  $p = WL_PATHS[$lang];
  return wl_redirect($ok ? $p['check'] : $p['form'] . '#fehler-' . $code);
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
    if ($action === 'count') {
      if ($method !== 'GET' && $method !== 'HEAD') { return wl_json(405, ['ok' => false, 'code' => 'method']); }
      return wl_count($cfg, $now);
    }
    if ($action === 'confirm' && $method === 'GET') { return wl_confirm($req, $cfg, $lang, $now); }
    if ($action === 'unsubscribe' && ($method === 'GET' || $method === 'POST')) { return wl_unsubscribe($req, $cfg, $lang, $now); }
    if ($action === 'subscribe' || ($action === '' && $method === 'POST')) {
      if ($method !== 'POST') { return wl_form_result($req, $lang, false, 'method', 405); }
      return wl_subscribe($req, $cfg, $lang, $now);
    }
    return wl_redirect(WL_PATHS[$lang]['form']);
  } catch (Throwable $e) {
    error_log('warteliste: ' . get_class($e) . ': ' . $e->getMessage());
    if ($action === 'count') { return wl_json(503, ['ok' => false, 'code' => 'unavailable'], 'no-store'); }
    if ($action === 'confirm' || $action === 'unsubscribe') { return wl_redirect(WL_PATHS[$lang]['error'] . '?r=server'); }
    return wl_form_result($req, $lang, false, 'server', 503);
  }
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

// ---------------------------------------------------------------------------------------------
// Anmeldung

function wl_subscribe(array $req, array $cfg, string $lang, int $now): array {
  $post = (array)($req['post'] ?? []);
  if (!wl_origin_ok($req, $cfg)) { return wl_form_result($req, $lang, false, 'origin', 403); }

  // Spam-Falle: echte Menschen sehen dieses Feld nicht. Antwort wie bei Erfolg, es passiert aber nichts.
  if (trim(wl_str($post['website'] ?? '')) !== '') { return wl_form_result($req, $lang, true, 'pending', 200); }

  $pdo = wl_pdo($cfg);
  wl_cleanup($pdo, $now);

  $ip = (string)($req['ip'] ?? '');
  $ipHash = wl_hmac($cfg, 'ip|' . $ip);
  $ipBucket = wl_hmac($cfg, 'rate-ip|' . $ip);
  if (wl_rate_hits($pdo, $ipBucket, $now - 3600) >= WL_RATE_IP_PER_HOUR) { return wl_form_result($req, $lang, false, 'rate', 429); }
  wl_rate_add($pdo, $ipBucket, $now);

  $email = wl_normalize_email(wl_str($post['email'] ?? ''));
  if ($email === null) { return wl_form_result($req, $lang, false, 'email', 422); }
  $plan = wl_str($post['plan'] ?? 'unsure');
  if (!in_array($plan, WL_PLANS, true)) { return wl_form_result($req, $lang, false, 'plan', 422); }
  $billing = wl_str($post['billing'] ?? '');
  if ($billing === '') { $billing = null; } elseif (!in_array($billing, WL_BILLING, true)) { return wl_form_result($req, $lang, false, 'plan', 422); }
  if (($post['consent'] ?? '') !== '1') { return wl_form_result($req, $lang, false, 'consent', 422); }

  // Pro Adresse höchstens 3 Mails am Tag. Darüber: gleiche Antwort, aber keine Mail (kein Mail-Bombing, kein Hinweis).
  $mailBucket = wl_hmac($cfg, 'rate-mail|' . $email);
  if (wl_rate_hits($pdo, $mailBucket, $now - 86400) >= WL_RATE_MAIL_PER_DAY) { return wl_form_result($req, $lang, true, 'pending', 200); }
  wl_rate_add($pdo, $mailBucket, $now);

  $row = wl_find_by_email($pdo, $email);
  if ($row === null) {
    try {
      $created = wl_ts($now);
      $pdo->prepare("INSERT INTO waitlist (email, plan, billing, lang, status, created_at, consent_text_version, ip_hash) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)")
        ->execute([$email, $plan, $billing, $lang, $created, WL_CONSENT_VERSION, $ipHash]);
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
    $pdo->prepare('UPDATE waitlist SET plan = ?, billing = ?, lang = ?, token_hash = ?, token_expires_at = ?, unsub_hash = ?, consent_text_version = ?, ip_hash = ? WHERE id = ?')
      ->execute([$plan, $billing, $lang, hash('sha256', $token), wl_ts($now + WL_TOKEN_TTL), $unsubHash, WL_CONSENT_VERSION, $ipHash, $id]);
    $sent = wl_send_mail($cfg, $email, ...wl_mail_confirm($cfg, $lang, $token, $unsubToken));
  }
  if (!$sent) { return wl_form_result($req, $lang, false, 'send', 500); }
  return wl_form_result($req, $lang, true, 'pending', 200);
}

function wl_find_by_email(PDO $pdo, string $email): ?array {
  $st = $pdo->prepare('SELECT id, status, lang, created_at FROM waitlist WHERE email = ?');
  $st->execute([$email]);
  $r = $st->fetch(PDO::FETCH_ASSOC);
  return $r ?: null;
}

// ---------------------------------------------------------------------------------------------
// Bestätigung

function wl_confirm(array $req, array $cfg, string $lang, int $now): array {
  $token = wl_str($req['get']['t'] ?? '');
  if (!wl_valid_token($token)) { return wl_redirect(WL_PATHS[$lang]['error'] . '?r=invalid'); }
  $hash = hash('sha256', $token);
  $pdo = wl_pdo($cfg);
  wl_maybe_cleanup($pdo, $cfg, $now);

  $pdo->beginTransaction();
  try {
    $st = $pdo->prepare('SELECT id, status, lang, token_hash, token_expires_at, position FROM waitlist WHERE token_hash = ?' . wl_for_update($pdo));
    $st->execute([$hash]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if (!$row || !hash_equals((string)$row['token_hash'], $hash) || $row['status'] === 'unsubscribed') {
      $pdo->rollBack();
      return wl_redirect(WL_PATHS[$lang]['error'] . '?r=invalid');
    }
    $lang = wl_lang($row['lang']);
    $fresh = false;
    if ($row['status'] === 'pending') {
      if ((string)$row['token_expires_at'] < wl_ts($now)) {
        $pdo->rollBack();
        return wl_redirect(WL_PATHS[$lang]['error'] . '?r=expired');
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

  if ($fresh && !empty($cfg['admin_to'])) { wl_notify_admin($cfg, $rank, $lang); }
  $target = WL_PATHS[$lang]['confirmed'];
  return wl_redirect($rank <= WL_LIMIT ? $target . '?p=' . $rank : $target);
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

function wl_unsubscribe(array $req, array $cfg, string $lang, int $now): array {
  $token = wl_str($req['get']['t'] ?? '');
  $oneClick = strtoupper((string)($req['method'] ?? '')) === 'POST'; // RFC 8058 (List-Unsubscribe-Post)
  if (!wl_valid_token($token)) {
    return $oneClick ? wl_json(400, ['ok' => false, 'code' => 'invalid']) : wl_redirect(WL_PATHS[$lang]['error'] . '?r=invalid');
  }
  $hash = hash('sha256', $token);
  $pdo = wl_pdo($cfg);
  $st = $pdo->prepare('SELECT id, status, lang, unsub_hash FROM waitlist WHERE unsub_hash = ?');
  $st->execute([$hash]);
  $row = $st->fetch(PDO::FETCH_ASSOC);
  if (!$row || !hash_equals((string)$row['unsub_hash'], $hash)) {
    return $oneClick ? wl_json(404, ['ok' => false, 'code' => 'invalid']) : wl_redirect(WL_PATHS[$lang]['error'] . '?r=invalid');
  }
  $lang = wl_lang($row['lang']);
  if ($row['status'] !== 'unsubscribed') {
    $pdo->prepare("UPDATE waitlist SET status = 'unsubscribed', email = NULL, token_hash = NULL, token_expires_at = NULL, ip_hash = NULL, unsubscribed_at = ? WHERE id = ?")
      ->execute([wl_ts($now), (int)$row['id']]);
  }
  return $oneClick ? wl_json(200, ['ok' => true, 'code' => 'unsubscribed']) : wl_redirect(WL_PATHS[$lang]['unsubscribed']);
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

/** Versand. Tests setzen $cfg['mailer'] (callable) oder mail_transport = 'log' mit mail_log = Dateipfad. */
function wl_send_mail(array $cfg, string $to, string $subject, string $body, array $extraHeaders = []): bool {
  if (wl_normalize_email($to) === null) { return false; } // keine Nutzerdaten ungeprüft in Header
  if (isset($cfg['mailer']) && is_callable($cfg['mailer'])) { return (bool)($cfg['mailer'])($to, $subject, $body, $extraHeaders); }
  if (($cfg['mail_transport'] ?? 'mail') === 'log') {
    $line = json_encode(['to' => $to, 'subject' => $subject, 'body' => $body, 'headers' => $extraHeaders], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
    return file_put_contents((string)($cfg['mail_log'] ?? sys_get_temp_dir() . '/saldwell-mail.log'), $line, FILE_APPEND | LOCK_EX) !== false;
  }
  $from = (string)($cfg['mail_from'] ?? 'no-reply@saldwell.com');
  $headers = array_merge([
    'From: Saldwell <' . $from . '>',
    'Reply-To: ' . (string)($cfg['reply_to'] ?? 'service@surhay.de'),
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
    'de' => "Abmelden mit einem Klick:\n{$unsubUrl}\n\nSaldwell, Hüseyin Surhay Yilmaz (Surhay), Berlin\nImpressum: https://saldwell.com/impressum.html\nDatenschutz: https://saldwell.com/datenschutz.html#warteliste\n",
    'en' => "Unsubscribe with one click:\n{$unsubUrl}\n\nSaldwell, Hüseyin Surhay Yilmaz (Surhay), Berlin, Germany\nLegal notice: https://saldwell.com/impressum.html\nPrivacy: https://saldwell.com/datenschutz.html#warteliste\n",
    'tr' => "Tek tıkla listeden çık:\n{$unsubUrl}\n\nSaldwell, Hüseyin Surhay Yilmaz (Surhay), Berlin, Almanya\nKünye: https://saldwell.com/impressum.html\nGizlilik: https://saldwell.com/datenschutz.html#warteliste\n",
  ];
  return $t[$lang];
}

/** @return array{0:string,1:string,2:array} Betreff, Text, Zusatz-Header */
function wl_mail_confirm(array $cfg, string $lang, string $token, string $unsubToken): array {
  $link = wl_base_url($cfg) . '/warteliste.php?action=confirm&t=' . $token . '&lang=' . $lang;
  $unsub = wl_unsub_url($cfg, $lang, $unsubToken);
  $t = [
    'de' => ['Bitte bestätige deine Anmeldung zur Saldwell-Warteliste',
      "Hallo,\n\ndu möchtest auf die Warteliste für Saldwell Plus und Pro. Bitte bestätige deine E-Mail-Adresse mit diesem Link:\n\n{$link}\n\nDer Link ist 7 Tage gültig. Erst nach dem Klick stehst du auf der Liste.\n\nWenn du dich nicht eingetragen hast, ignoriere diese Mail. Dann passiert nichts weiter und wir löschen die Anfrage nach 7 Tagen.\n\n"],
    'en' => ['Please confirm your spot on the Saldwell waitlist',
      "Hi,\n\nyou asked to join the waitlist for Saldwell Plus and Pro. Please confirm your email address with this link:\n\n{$link}\n\nThe link is valid for 7 days. You are only on the list after you click it.\n\nIf you did not sign up, just ignore this email. Nothing else will happen and we delete the request after 7 days.\n\n"],
    'tr' => ['Saldwell bekleme listesi kaydını onayla',
      "Merhaba,\n\nSaldwell Plus ve Pro için bekleme listesine katılmak istedin. Lütfen e-posta adresini bu bağlantıyla onayla:\n\n{$link}\n\nBağlantı 7 gün geçerlidir. Listeye ancak tıkladıktan sonra eklenirsin.\n\nKaydı sen yapmadıysan bu e-postayı dikkate alma. Başka bir şey olmaz ve talebi 7 gün sonra sileriz.\n\n"],
  ][$lang];
  return [$t[0], $t[1] . wl_mail_footer($lang, $unsub), wl_unsub_headers($unsub)];
}

function wl_mail_already(array $cfg, string $lang, string $unsubToken): array {
  $unsub = wl_unsub_url($cfg, $lang, $unsubToken);
  $t = [
    'de' => ['Du stehst schon auf der Saldwell-Warteliste',
      "Hallo,\n\ngerade wollte jemand diese Adresse noch einmal auf die Warteliste für Saldwell Plus und Pro setzen. Du stehst schon darauf und musst nichts tun.\n\nWenn das nicht du warst, ignoriere diese Mail.\n\n"],
    'en' => ['You are already on the Saldwell waitlist',
      "Hi,\n\nsomeone just tried to add this address to the waitlist for Saldwell Plus and Pro again. You are already on it, so there is nothing to do.\n\nIf that was not you, just ignore this email.\n\n"],
    'tr' => ['Zaten Saldwell bekleme listesindesin',
      "Merhaba,\n\nbiri bu adresi Saldwell Plus ve Pro bekleme listesine tekrar eklemek istedi. Zaten listedesin, bir şey yapmana gerek yok.\n\nBu sen değilsen bu e-postayı dikkate alma.\n\n"],
  ][$lang];
  return [$t[0], $t[1] . wl_mail_footer($lang, $unsub), wl_unsub_headers($unsub)];
}

/** Kurze Info an den Betreiber, ohne E-Mail-Adresse der Person (Datensparsamkeit). */
function wl_notify_admin(array $cfg, int $rank, string $lang): void {
  $to = (string)$cfg['admin_to'];
  $body = "Neue Bestätigung auf der Warteliste.\n\nBestätigte Einträge jetzt: {$rank} (Platz dieser Person)\nSprache: {$lang}\n\nStand: " . gmdate('d.m.Y H:i') . " UTC\n";
  try {
    if (!wl_send_mail($cfg, $to, 'Warteliste: neue Bestätigung (' . $rank . ')', $body)) { error_log('warteliste: Admin-Mail nicht gesendet'); }
  } catch (Throwable $e) {
    error_log('warteliste: Admin-Mail: ' . $e->getMessage());
  }
}
