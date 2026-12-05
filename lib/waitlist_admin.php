<?php
// Interne Übersicht der Warteliste (/intern/warteliste/): Login, Tabelle, CSV-Export.
// Reine Logik ohne Ausgabe, damit sie sich testen lässt (tools/tests/waitlist.test.php).
// Zugang: E-Mail (admin_email, sonst admin_to) und Passwort. Erstes Passwort: 'admin_password' (mind. 12 Zeichen)
// oder 'admin_pass_hash' in saldwell-config.php. Nach "Passwort vergessen" gilt nur noch der Hash in der Datenbank.
declare(strict_types=1);

require_once __DIR__ . '/waitlist.php';

const WLA_LOGIN_PER_HOUR = 10;
const WLA_SESSION_TTL = 8 * 3600;

/** Gespeicherter Passwort-Hash aus "Passwort vergessen" (oder null). */
function wla_stored(PDO $pdo): ?array {
  $row = $pdo->query('SELECT pass_hash, changed_at FROM waitlist_admin WHERE id = 1')->fetch(PDO::FETCH_ASSOC);
  return $row ?: null;
}

/** Zeitpunkt der letzten Passwortänderung als Unix-Zeit (0 = nie). Ältere Sitzungen gelten danach nicht mehr. */
function wla_changed_at(?array $stored): int {
  if ($stored === null) { return 0; }
  $d = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', (string)$stored['changed_at'], new DateTimeZone('UTC'));
  return $d ? $d->getTimestamp() : 0;
}

/** Anmelde-Adresse: admin_email, sonst admin_to, sonst kontakt@saldwell.com. */
function wla_admin_email(array $cfg): string {
  foreach (['admin_email', 'admin_to'] as $k) {
    $e = wl_normalize_email((string)($cfg[$k] ?? ''));
    if ($e !== null) { return $e; }
  }
  return 'kontakt@saldwell.com';
}

function wla_email_ok(array $cfg, string $given): bool {
  $e = wl_normalize_email($given);
  return $e !== null && hash_equals(wla_admin_email($cfg), $e);
}

/** Ist ein Zugang eingerichtet? */
function wla_configured(array $cfg, ?array $stored = null): bool {
  return wla_setup_state($cfg, $stored) === 'ok';
}

/** 'ok', 'short' (Passwort eingetragen, aber unter 12 Zeichen) oder 'missing'. */
function wla_setup_state(array $cfg, ?array $stored = null): string {
  if ($stored !== null || !empty($cfg['admin_pass_hash'])) { return 'ok'; }
  $pw = (string)($cfg['admin_password'] ?? '');
  if ($pw === '') { return 'missing'; }
  return strlen($pw) >= 12 ? 'ok' : 'short';
}

/** Ein neu gesetztes Passwort (Datenbank) hat Vorrang vor dem Eintrag in der Konfiguration. */
function wla_password_ok(array $cfg, string $given, ?array $stored = null): bool {
  if ($given === '') { return false; }
  if ($stored !== null) { return password_verify($given, (string)$stored['pass_hash']); }
  if (!empty($cfg['admin_pass_hash'])) { return password_verify($given, (string)$cfg['admin_pass_hash']); }
  $pw = (string)($cfg['admin_password'] ?? '');
  return strlen($pw) >= 12 && hash_equals($pw, $given);
}

function wla_login_ok(array $cfg, string $email, string $password, ?array $stored = null): bool {
  $pwOk = wla_password_ok($cfg, $password, $stored); // immer prüfen, gleiche Laufzeit
  return wla_email_ok($cfg, $email) && $pwOk;
}

// ---------------------------------------------------------------------------------------------
// Passwort vergessen: Link per Mail an die Anmelde-Adresse, 30 Minuten gültig, nur einmal nutzbar

const WLA_RESET_TTL = 1800;
const WLA_FORGOT_PER_HOUR_IP = 5;
const WLA_FORGOT_PER_HOUR_ALL = 20;
const WLA_RESET_PER_HOUR_IP = 20;
const WLA_PW_MIN = 12;
const WLA_PW_MAX = 200;

/**
 * Fordert einen Link an. Rückgabe: false bei Drosselung je IP, sonst null (nichts zu senden) oder die Mail
 * [an, Betreff, Text]. Nach außen ist die Antwort immer gleich, damit niemand ablesen kann, ob die Adresse stimmt;
 * die Mail verschickt die Seite erst nach der Antwort (wla_send_later), damit auch die Laufzeit nichts verrät.
 */
function wla_forgot(PDO $pdo, array $cfg, string $email, string $ip, int $now): array|false|null {
  $ipBucket = wl_hmac($cfg, 'admin-forgot|' . $ip);
  $allBucket = wl_hmac($cfg, 'admin-forgot|all');
  if (wl_rate_hits($pdo, $ipBucket, $now - 3600) >= WLA_FORGOT_PER_HOUR_IP) { return false; }
  wl_rate_add($pdo, $ipBucket, $now);
  if (!wla_email_ok($cfg, $email)) { return null; }
  if (wl_rate_hits($pdo, $allBucket, $now - 3600) >= WLA_FORGOT_PER_HOUR_ALL) { return null; }
  wl_rate_add($pdo, $allBucket, $now);
  $token = wl_new_token();
  $pdo->prepare('DELETE FROM waitlist_admin_reset WHERE expires_at < ?')->execute([wl_ts($now - 86400)]);
  $pdo->prepare('INSERT INTO waitlist_admin_reset (token_hash, expires_at) VALUES (?, ?)')->execute([hash('sha256', $token), wl_ts($now + WLA_RESET_TTL)]);
  $link = wl_base_url($cfg) . '/intern/warteliste/?reset=' . $token;
  $body = "Hallo,\n\njemand hat für die interne Wartelisten-Übersicht ein neues Passwort angefordert. Mit diesem Link legst du ein neues fest:\n\n{$link}\n\n"
    . "Der Link gilt 30 Minuten und nur einmal. Wenn du das nicht warst, ignoriere diese Mail. Dein bisheriges Passwort bleibt dann gültig.\n\n"
    . saldwell_signature_text('de');
  return [wla_admin_email($cfg), 'Saldwell intern: neues Passwort festlegen', $body];
}

/** Antwort an den Browser abschließen, dann senden (LiteSpeed bzw. PHP-FPM; sonst einfach danach). */
function wla_send_later(array $cfg, array $mail): void {
  if (function_exists('litespeed_finish_request')) { litespeed_finish_request(); }
  elseif (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); }
  try {
    if (!wl_send_mail($cfg, ...$mail)) { error_log('warteliste intern: Reset-Mail nicht gesendet'); }
  } catch (Throwable $e) { error_log('warteliste intern: Reset-Mail ' . $e->getMessage()); }
}

/** Ist der Link (noch) gültig? */
function wla_reset_valid(PDO $pdo, string $token, int $now): bool {
  if (!wl_valid_token($token)) { return false; }
  $st = $pdo->prepare('SELECT id FROM waitlist_admin_reset WHERE token_hash = ? AND used_at IS NULL AND expires_at >= ?');
  $st->execute([hash('sha256', $token), wl_ts($now)]);
  return (bool)$st->fetchColumn();
}

/** Setzt das neue Passwort. Rückgabe: '' bei Erfolg, sonst Fehlertext. */
function wla_reset(PDO $pdo, array $cfg, string $token, string $pw1, string $pw2, string $ip, int $now): string {
  $bucket = wl_hmac($cfg, 'admin-reset|' . $ip);
  if (wl_rate_hits($pdo, $bucket, $now - 3600) >= WLA_RESET_PER_HOUR_IP) { return 'Zu viele Versuche. Bitte warte eine Stunde.'; }
  wl_rate_add($pdo, $bucket, $now);
  if (strlen($pw1) < WLA_PW_MIN) { return 'Das Passwort braucht mindestens 12 Zeichen.'; }
  if (strlen($pw1) > WLA_PW_MAX) { return 'Das Passwort ist zu lang (höchstens 200 Zeichen).'; }
  if (!hash_equals($pw1, $pw2)) { return 'Die beiden Passwörter sind nicht gleich.'; }
  if (!wl_valid_token($token)) { return 'expired'; }
  $pdo->beginTransaction();
  try {
    $st = $pdo->prepare('UPDATE waitlist_admin_reset SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at >= ?');
    $st->execute([wl_ts($now), hash('sha256', $token), wl_ts($now)]);
    if ($st->rowCount() !== 1) { $pdo->rollBack(); return 'expired'; }
    $pdo->prepare('UPDATE waitlist_admin_reset SET used_at = ? WHERE used_at IS NULL')->execute([wl_ts($now)]); // andere offene Links ungültig
    $pdo->exec('DELETE FROM waitlist_admin WHERE id = 1');
    $pdo->prepare('INSERT INTO waitlist_admin (id, pass_hash, changed_at) VALUES (1, ?, ?)')->execute([password_hash($pw1, PASSWORD_DEFAULT), wl_ts($now)]);
    $pdo->commit();
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) { $pdo->rollBack(); }
    throw $e;
  }
  return '';
}

// ---------------------------------------------------------------------------------------------
// Einträge entfernen

function wla_entry(PDO $pdo, int $id): ?array {
  $st = $pdo->prepare('SELECT id, name, email, status, lang FROM waitlist WHERE id = ?');
  $st->execute([$id]);
  return $st->fetch(PDO::FETCH_ASSOC) ?: null;
}

/** Löscht den Eintrag ganz. Ein bestätigter Platz wird damit wieder frei. */
function wla_delete(PDO $pdo, int $id): bool {
  $st = $pdo->prepare('DELETE FROM waitlist WHERE id = ?');
  $st->execute([$id]);
  $pdo->prepare('DELETE FROM waitlist_mailing_sent WHERE entry_id = ?')->execute([$id]); // auch das Versandprotokoll
  return $st->rowCount() === 1;
}

/**
 * Kurze, neutrale Info an die Person, wenn ein Eintrag entfernt wurde (nur auf Wunsch, Haken beim Entfernen).
 * Rückgabe: [an, Betreff, Text] oder null, wenn es keine Adresse gibt (abgemeldete Einträge).
 */
function wla_delete_mail(array $e): ?array {
  $to = wl_normalize_email((string)($e['email'] ?? ''));
  if ($to === null) { return null; }
  $lang = wl_lang($e['lang'] ?? 'de');
  $hi = wl_hello($lang, isset($e['name']) && $e['name'] !== '' ? (string)$e['name'] : null);
  $t = [
    'de' => ['Ihr Eintrag auf der Saldwell-Warteliste',
      "{$hi}\n\nwir haben Ihren Eintrag auf der Warteliste für Saldwell Plus und Pro gelöscht. Ihre Angaben dazu sind entfernt, Sie bekommen keine weiteren Mails zur Warteliste.\n\nBei Fragen erreichen Sie uns unter kontakt@saldwell.com.\n\n"],
    'en' => ['Your entry on the Saldwell waitlist',
      "{$hi}\n\nwe have deleted your entry on the waitlist for Saldwell Plus and Pro. Your details have been removed and you will not get any more emails about the waitlist.\n\nIf you have any questions, write to us at kontakt@saldwell.com.\n\n"],
    'tr' => ['Saldwell bekleme listesindeki kaydınız',
      "{$hi}\n\nSaldwell Plus ve Pro bekleme listesindeki kaydınızı sildik. Bilgileriniz kaldırıldı, bekleme listesiyle ilgili artık e-posta almayacaksınız.\n\nSorularınız için bize kontakt@saldwell.com adresinden ulaşabilirsiniz.\n\n"],
  ][$lang];
  return [$to, $t[0], $t[1] . saldwell_signature_text($lang)];
}

// ---------------------------------------------------------------------------------------------
// Rundmail an alle bestätigten Einträge

const WLA_MAIL_BATCH = 5;          // Mails pro Anfrage
const WLA_MAIL_PAUSE_MS = 3000;    // Pause zwischen zwei Anfragen im Browser
const WLA_SUBJECT_MAX = 150;
const WLA_BODY_MAX = 10000;

/** Betreff einzeilig, Text mit einheitlichen Zeilenumbrüchen. Rückgabe [Betreff, Text, Fehler]. */
function wla_mail_input(string $subject, string $body): array {
  $subject = trim((string)preg_replace('/[\p{C}\s]+/u', ' ', $subject));
  $body = trim(str_replace(["\r\n", "\r"], "\n", $body));
  if ($subject === '' || $body === '') { return [$subject, $body, 'Bitte Betreff und Text ausfüllen.']; }
  if (mb_strlen($subject) > WLA_SUBJECT_MAX) { return [$subject, $body, 'Der Betreff ist zu lang (höchstens 150 Zeichen).']; }
  if (mb_strlen($body) > WLA_BODY_MAX) { return [$subject, $body, 'Der Text ist zu lang.']; }
  return [$subject, $body, ''];
}

/** Empfänger: bestätigt und mit Adresse. */
function wla_recipients(PDO $pdo): array {
  return $pdo->query("SELECT id, name, email, lang, created_at FROM waitlist WHERE status = 'confirmed' AND email IS NOT NULL ORDER BY position, id")->fetchAll(PDO::FETCH_ASSOC);
}

/** Fertige Mail für einen Empfänger: {name} wird ersetzt, darunter Abmeldelink und Impressum in seiner Sprache. */
function wla_mail_render(array $cfg, string $subject, string $body, array $r, ?string $unsubUrl = null): array {
  $lang = wl_lang($r['lang'] ?? 'de');
  $unsub = $unsubUrl ?? wl_unsub_url($cfg, $lang, wl_unsub_token($cfg, (int)$r['id'], (string)$r['created_at']));
  $text = str_replace('{name}', (string)($r['name'] ?? ''), $body);
  return [$subject, $text . "\n\n" . wl_mail_footer($lang, $unsub), wl_unsub_headers($unsub)];
}

function wla_mail_hash(string $subject, string $body): string { return hash('sha256', $subject . "\n\0\n" . $body); }

/** Legt die Rundmail an oder findet die schon angelegte mit gleichem Inhalt. Rückgabe: id. */
function wla_mailing_start(PDO $pdo, string $subject, string $body, int $now): int {
  $hash = wla_mail_hash($subject, $body);
  try {
    $pdo->prepare('INSERT INTO waitlist_mailing (content_hash, subject, body, created_at) VALUES (?, ?, ?, ?)')->execute([$hash, $subject, $body, wl_ts($now)]);
  } catch (PDOException $e) {
    if ((string)$e->getCode() !== '23000') { throw $e; }
  }
  $st = $pdo->prepare('SELECT id FROM waitlist_mailing WHERE content_hash = ?');
  $st->execute([$hash]);
  return (int)$st->fetchColumn();
}

function wla_mailing(PDO $pdo, int $id): ?array {
  $st = $pdo->prepare('SELECT id, subject, body, created_at, finished_at FROM waitlist_mailing WHERE id = ?');
  $st->execute([$id]);
  return $st->fetch(PDO::FETCH_ASSOC) ?: null;
}

function wla_mailing_find(PDO $pdo, string $subject, string $body): ?array {
  $st = $pdo->prepare('SELECT id, subject, body, created_at, finished_at FROM waitlist_mailing WHERE content_hash = ?');
  $st->execute([wla_mail_hash($subject, $body)]);
  return $st->fetch(PDO::FETCH_ASSOC) ?: null;
}

const WLA_CLAIM_STALE = 600; // ein Versuch ohne Ergebnis (z. B. Zeitüberschreitung) wird nach 10 Minuten neu versucht

/** Empfänger einer Rundmail: bestätigt, mit Adresse und schon bestätigt, als die Rundmail angelegt wurde. */
const WLA_ELIGIBLE = "w.status = 'confirmed' AND w.email IS NOT NULL AND w.confirmed_at <= ?";

/** Stand: gesendet und offen (offen schließt gerade laufende Versuche ein). */
function wla_mailing_progress(PDO $pdo, array $m): array {
  $id = (int)$m['id'];
  $st = $pdo->prepare('SELECT COUNT(*) FROM waitlist_mailing_sent WHERE mailing_id = ? AND ok = 1');
  $st->execute([$id]);
  $sent = (int)$st->fetchColumn();
  $st = $pdo->prepare('SELECT COUNT(*) FROM waitlist w WHERE ' . WLA_ELIGIBLE . ' AND NOT EXISTS (SELECT 1 FROM waitlist_mailing_sent s WHERE s.mailing_id = ? AND s.entry_id = w.id AND s.ok = 1)');
  $st->execute([(string)$m['created_at'], $id]);
  return ['sent' => $sent, 'open' => (int)$st->fetchColumn()];
}

/**
 * Sendet den nächsten Schwung. Jeder Empfänger wird vor dem Senden eingetragen (eindeutig je Rundmail),
 * so kann auch ein doppelt abgeschickter Klick niemandem die Mail zweimal schicken. Lehnt der Mail-Dienst ab,
 * wird der Eintrag wieder freigegeben und der Schwung angehalten ('stopped'), später geht es dort weiter.
 */
function wla_mailing_batch(PDO $pdo, array $cfg, int $id, int $now, int $limit = WLA_MAIL_BATCH): array {
  $m = wla_mailing($pdo, $id);
  if ($m === null) { throw new RuntimeException('Rundmail nicht gefunden'); }
  $pdo->prepare('DELETE FROM waitlist_mailing_sent WHERE mailing_id = ? AND ok = 0 AND sent_at < ?')->execute([$id, wl_ts($now - WLA_CLAIM_STALE)]);
  $st = $pdo->prepare('SELECT w.id, w.name, w.email, w.lang, w.created_at FROM waitlist w WHERE ' . WLA_ELIGIBLE . ' AND NOT EXISTS (SELECT 1 FROM waitlist_mailing_sent s WHERE s.mailing_id = ? AND s.entry_id = w.id) ORDER BY w.position, w.id LIMIT ' . max(1, min(50, $limit)));
  $st->execute([(string)$m['created_at'], $id]);
  $stopped = false;
  foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
    try {
      $pdo->prepare('INSERT INTO waitlist_mailing_sent (mailing_id, entry_id, sent_at, ok) VALUES (?, ?, ?, 0)')->execute([$id, (int)$r['id'], wl_ts($now)]);
    } catch (PDOException $e) {
      if ((string)$e->getCode() === '23000') { continue; } // schon von einer anderen Anfrage übernommen
      throw $e;
    }
    $ok = false;
    try { $ok = wl_send_mail($cfg, (string)$r['email'], ...wla_mail_render($cfg, (string)$m['subject'], (string)$m['body'], $r)); }
    catch (Throwable $e) { error_log('warteliste rundmail: ' . $e->getMessage()); }
    if ($ok) {
      $pdo->prepare('UPDATE waitlist_mailing_sent SET ok = 1 WHERE mailing_id = ? AND entry_id = ?')->execute([$id, (int)$r['id']]);
    } else {
      $pdo->prepare('DELETE FROM waitlist_mailing_sent WHERE mailing_id = ? AND entry_id = ? AND ok = 0')->execute([$id, (int)$r['id']]);
      $stopped = true;
      break;
    }
  }
  $p = wla_mailing_progress($pdo, $m);
  if ($p['open'] === 0 && $m['finished_at'] === null) {
    $pdo->prepare('UPDATE waitlist_mailing SET finished_at = ? WHERE id = ?')->execute([wl_ts($now), $id]);
  }
  return $p + ['stopped' => $stopped];
}

/** Bisherige Rundmails, neueste zuerst. */
function wla_mailings(PDO $pdo): array {
  return $pdo->query('SELECT m.id, m.subject, m.created_at, m.finished_at, (SELECT COUNT(*) FROM waitlist_mailing_sent s WHERE s.mailing_id = m.id AND s.ok = 1) AS sent FROM waitlist_mailing m ORDER BY m.id DESC LIMIT 20')->fetchAll(PDO::FETCH_ASSOC);
}

/** Fehlversuche pro IP drosseln (gleiche Tabelle wie die Warteliste, nur HMAC der IP). */
function wla_login_allowed(PDO $pdo, array $cfg, string $ip, int $now): bool {
  return wl_rate_hits($pdo, wl_hmac($cfg, 'admin-login|' . $ip), $now - 3600) < WLA_LOGIN_PER_HOUR;
}

function wla_login_failed(PDO $pdo, array $cfg, string $ip, int $now): void {
  wl_rate_add($pdo, wl_hmac($cfg, 'admin-login|' . $ip), $now);
}

/** Alle Einträge, neueste zuerst. Abgemeldete ohne Personendaten. */
function wla_rows(PDO $pdo): array {
  $st = $pdo->query('SELECT id, name, email, plan, billing, lang, status, position, created_at, confirmed_at, unsubscribed_at FROM waitlist ORDER BY created_at DESC, id DESC');
  return $st->fetchAll(PDO::FETCH_ASSOC);
}

/** Zahlen für die Kopfzeile. */
function wla_stats(array $rows): array {
  $s = ['confirmed' => 0, 'pending' => 0, 'unsubscribed' => 0, 'plus' => 0, 'pro' => 0, 'unsure' => 0];
  foreach ($rows as $r) {
    $s[$r['status']] = ($s[$r['status']] ?? 0) + 1;
    if ($r['status'] === 'confirmed') { $s[$r['plan']] = ($s[$r['plan']] ?? 0) + 1; }
  }
  return $s;
}

/** UTC aus der DB in Berliner Zeit. */
function wla_time(?string $utc): string {
  if ($utc === null || $utc === '') { return ''; }
  $d = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', $utc, new DateTimeZone('UTC'));
  return $d ? $d->setTimezone(new DateTimeZone('Europe/Berlin'))->format('d.m.Y H:i') : '';
}

const WLA_STATUS = ['confirmed' => 'bestätigt', 'pending' => 'wartet auf Klick', 'unsubscribed' => 'abgemeldet'];

/** Rang unter den bestätigten Einträgen (1 = erster), wie auf der Website. */
function wla_ranks(array $rows): array {
  $pos = [];
  foreach ($rows as $r) { if ($r['status'] === 'confirmed' && $r['position'] !== null) { $pos[(int)$r['id']] = (int)$r['position']; } }
  asort($pos);
  $rank = [];
  $i = 0;
  foreach ($pos as $id => $_) { $rank[$id] = ++$i; }
  return $rank;
}

/** Zelle für Excel: Formeln entschärfen (CSV-Injection), Semikolon als Trenner. */
function wla_csv_cell(string $v): string {
  if ($v !== '' && strpbrk($v[0], "=+-@\t\r") !== false) { $v = "'" . $v; }
  return '"' . str_replace('"', '""', $v) . '"';
}

function wla_csv(array $rows): string {
  $rank = wla_ranks($rows);
  $out = "\xEF\xBB\xBF" . implode(';', array_map('wla_csv_cell', ['Platz', 'Name', 'E-Mail', 'Plan', 'Zahlweise', 'Sprache', 'Status', 'Eingetragen', 'Bestätigt'])) . "\r\n";
  foreach ($rows as $r) {
    $out .= implode(';', array_map('wla_csv_cell', [
      isset($rank[(int)$r['id']]) ? (string)$rank[(int)$r['id']] : '',
      (string)($r['name'] ?? ''),
      (string)($r['email'] ?? ''),
      WL_PLAN_DE[$r['plan']] ?? (string)$r['plan'],
      WL_BILLING_DE[(string)$r['billing']] ?? '',
      strtoupper((string)$r['lang']),
      WLA_STATUS[$r['status']] ?? (string)$r['status'],
      wla_time($r['created_at']),
      wla_time($r['confirmed_at']),
    ])) . "\r\n";
  }
  return $out;
}

/** Seitengerüst. $main ist bereits escaptes HTML. */
function wla_page(string $title, string $main, bool $script = false): string {
  $t = wl_e($title);
  $js = $script ? "\n  <script src=\"/js/intern.js?v=4\" defer></script>" : '';
  return <<<HTML
<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>{$t} | Saldwell intern</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/css/tokens.css?v=12">
  <link rel="stylesheet" href="/css/site.css?v=34">
  <link rel="stylesheet" href="/css/pages/intern.css?v=3">
  <script src="/js/theme.js?v=11"></script>{$js}
</head>
<body>
  <main id="main" class="wla">
    <div class="wrap">
{$main}
    </div>
  </main>
</body>
</html>
HTML;
}

const WLA_NOTICES = [
  'sent' => 'Wenn die Adresse stimmt, ist eine Mail mit einem Link unterwegs. Der Link gilt 30 Minuten.',
  'reset' => 'Dein neues Passwort ist gespeichert. Du kannst dich jetzt anmelden.',
  'deleted' => 'Der Eintrag ist entfernt.',
  'deleted-mailed' => 'Der Eintrag ist entfernt. Die Person bekommt eine kurze Mail.',
  'deleted-mail-failed' => 'Der Eintrag ist entfernt. Die Mail an die Person konnte nicht gesendet werden.',
  'test' => 'Die Testmail ist an dich unterwegs.',
  'test-failed' => 'Die Testmail konnte nicht gesendet werden. Bitte versuche es später noch einmal.',
];

function wla_notice_html(string $key, bool $isError = false): string {
  $t = WLA_NOTICES[$key] ?? $key;
  if ($t === '') { return ''; }
  return '<p class="form-status ' . ($isError ? 'err' : 'ok') . '" role="' . ($isError ? 'alert' : 'status') . '">' . wl_e($t) . '</p>';
}

function wla_login_html(string $csrf, string $error, string $state, string $notice = ''): string {
  if ($state !== 'ok') {
    // Bewusst ohne Datei- oder Schlüsselnamen (öffentlich erreichbar). Anleitung: Kopf dieser Datei.
    $msg = $state === 'short'
      ? 'Das eingetragene Passwort ist zu kurz. Es braucht mindestens 12 Zeichen.'
      : 'Der Zugang ist noch nicht eingerichtet.';
    $main = '<div class="wla-login"><h1>Warteliste intern</h1><p class="lead">' . $msg . '</p>'
      . '<p><a href="/intern/warteliste/?forgot=1">Passwort per E-Mail festlegen</a></p></div>';
    return wla_page('Warteliste', $main);
  }
  $msg = $error !== '' ? wla_notice_html($error, true) : ($notice !== '' ? wla_notice_html($notice) : '');
  $c = wl_e($csrf);
  $main = <<<HTML
      <div class="wla-login">
        <h1>Warteliste intern</h1>
        {$msg}
        <form class="contact-form" method="post" action="/intern/warteliste/">
          <input type="hidden" name="csrf" value="{$c}">
          <input type="hidden" name="do" value="login">
          <div class="field"><label for="wla-email">E-Mail</label><input id="wla-email" name="email" type="email" autocomplete="username" required></div>
          <div class="field"><label for="wla-pw">Passwort</label><input id="wla-pw" name="password" type="password" autocomplete="current-password" required></div>
          <button class="btn btn-primary" type="submit">Anmelden</button>
        </form>
        <p class="wla-small"><a href="/intern/warteliste/?forgot=1">Passwort vergessen?</a></p>
      </div>
HTML;
  return wla_page('Anmelden', $main);
}

function wla_forgot_html(string $error = '', string $notice = ''): string {
  $msg = $error !== '' ? wla_notice_html($error, true) : ($notice !== '' ? wla_notice_html($notice) : '');
  $main = <<<HTML
      <div class="wla-login">
        <h1>Passwort vergessen</h1>
        <p>Gib deine Anmelde-Adresse ein. Du bekommst einen Link, mit dem du ein neues Passwort festlegst.</p>
        {$msg}
        <form class="contact-form" method="post" action="/intern/warteliste/">
          <input type="hidden" name="do" value="forgot">
          <div class="field"><label for="wla-email">E-Mail</label><input id="wla-email" name="email" type="email" autocomplete="username" required></div>
          <button class="btn btn-primary" type="submit">Link senden</button>
        </form>
        <p class="wla-small"><a href="/intern/warteliste/">Zurück zur Anmeldung</a></p>
      </div>
HTML;
  return wla_page('Passwort vergessen', $main);
}

function wla_reset_html(string $token, string $error = ''): string {
  $msg = $error !== '' ? wla_notice_html($error, true) : '';
  $t = wl_e($token);
  $main = <<<HTML
      <div class="wla-login">
        <h1>Neues Passwort</h1>
        <p>Mindestens 12 Zeichen.</p>
        {$msg}
        <form class="contact-form" method="post" action="/intern/warteliste/">
          <input type="hidden" name="do" value="reset">
          <input type="hidden" name="token" value="{$t}">
          <div class="field"><label for="wla-pw1">Neues Passwort</label><input id="wla-pw1" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="200" required></div>
          <div class="field"><label for="wla-pw2">Noch einmal</label><input id="wla-pw2" name="password2" type="password" autocomplete="new-password" minlength="12" maxlength="200" required></div>
          <button class="btn btn-primary" type="submit">Passwort speichern</button>
        </form>
      </div>
HTML;
  return wla_page('Neues Passwort', $main);
}

function wla_reset_invalid_html(): string {
  $main = '<div class="wla-login"><h1>Link abgelaufen</h1><p>Dieser Link gilt nicht mehr. Er ist 30 Minuten gültig und nur einmal nutzbar.</p>'
    . '<p><a class="btn btn-primary" href="/intern/warteliste/?forgot=1">Neuen Link anfordern</a></p></div>';
  return wla_page('Link abgelaufen', $main);
}

function wla_list_html(array $rows, string $csrf, string $notice = ''): string {
  $s = wla_stats($rows);
  $rank = wla_ranks($rows);
  $c = wl_e($csrf);
  $msg = $notice !== '' ? wla_notice_html($notice, $notice === 'deleted-mail-failed') : '';
  $trs = '';
  foreach ($rows as $r) {
    $st = (string)$r['status'];
    $id = (int)$r['id'];
    $trs .= '<tr class="wla-' . wl_e($st) . '">'
      . '<td data-label="Platz">' . (isset($rank[$id]) ? (string)$rank[$id] : '') . '</td>'
      . '<td data-label="Name">' . wl_e((string)($r['name'] ?? '')) . '</td>'
      . '<td data-label="E-Mail">' . ($r['email'] ? '<a href="mailto:' . wl_e((string)$r['email']) . '">' . wl_e((string)$r['email']) . '</a>' : '') . '</td>'
      . '<td data-label="Plan">' . wl_e(WL_PLAN_DE[$r['plan']] ?? (string)$r['plan']) . '</td>'
      . '<td data-label="Zahlweise">' . wl_e(WL_BILLING_DE[(string)$r['billing']] ?? '') . '</td>'
      . '<td data-label="Sprache">' . wl_e(strtoupper((string)$r['lang'])) . '</td>'
      . '<td data-label="Status"><span class="wla-badge">' . wl_e(WLA_STATUS[$st] ?? $st) . '</span></td>'
      . '<td data-label="Eingetragen">' . wl_e(wla_time($r['created_at'])) . '</td>'
      . '<td data-label="Bestätigt">' . wl_e(wla_time($r['confirmed_at'])) . '</td>'
      . '<td data-label=""><a class="wla-remove" href="/intern/warteliste/?delete=' . $id . '">Entfernen</a></td>'
      . "</tr>\n";
  }
  if ($trs === '') { $trs = '<tr><td colspan="10">Noch keine Einträge.</td></tr>'; }
  $free = max(0, WL_LIMIT - $s['confirmed']);
  $main = <<<HTML
      <div class="wla-head">
        <h1>Warteliste</h1>
        <div class="wla-actions">
          <a class="btn btn-primary btn-sm" href="/intern/warteliste/?mail=1">Rundmail schreiben</a>
          <a class="btn btn-ghost btn-sm" href="/intern/warteliste/?export=csv">Als CSV herunterladen</a>
          <form method="post" action="/intern/warteliste/"><input type="hidden" name="csrf" value="{$c}"><input type="hidden" name="do" value="logout"><button class="btn btn-ghost btn-sm" type="submit">Abmelden</button></form>
        </div>
      </div>
      {$msg}
      <ul class="wla-stats">
        <li><strong>{$s['confirmed']}</strong> bestätigt</li>
        <li><strong>{$s['pending']}</strong> warten auf Klick</li>
        <li><strong>{$free}</strong> Gründerplätze frei</li>
        <li><strong>{$s['plus']}</strong> Plus, <strong>{$s['pro']}</strong> Pro, <strong>{$s['unsure']}</strong> unsicher</li>
      </ul>
      <div class="wla-table-wrap">
        <table class="wla-table">
          <thead><tr><th>Platz</th><th>Name</th><th>E-Mail</th><th>Plan</th><th>Zahlweise</th><th>Sprache</th><th>Status</th><th>Eingetragen</th><th>Bestätigt</th><th><span class="sr-only">Aktion</span></th></tr></thead>
          <tbody>
{$trs}
          </tbody>
        </table>
      </div>
      <p class="wla-hint">Unbestätigte Einträge löschen sich nach 7 Tagen von selbst. Bei Abmeldung werden Name und E-Mail sofort gelöscht.</p>
HTML;
  return wla_page('Warteliste', $main);
}

function wla_delete_html(array $e, string $csrf): string {
  $c = wl_e($csrf);
  $id = (int)$e['id'];
  $who = trim(wl_e((string)($e['name'] ?? '')) . ($e['email'] ? ' (' . wl_e((string)$e['email']) . ')' : ''));
  if ($who === '') { $who = 'Abgemeldeter Eintrag'; }
  $extra = $e['status'] === 'confirmed' ? ' Der Gründerplatz wird damit wieder frei.' : '';
  $notify = !empty($e['email'])
    ? '<label class="check"><input type="checkbox" name="notify" value="1"><span>Person per Mail informieren</span></label>'
    : '';
  $main = <<<HTML
      <div class="wla-login">
        <h1>Eintrag entfernen?</h1>
        <p><strong>{$who}</strong></p>
        <p>Der Eintrag wird ganz gelöscht und lässt sich nicht wiederherstellen.{$extra}</p>
        <form class="contact-form" method="post" action="/intern/warteliste/">
          <input type="hidden" name="csrf" value="{$c}">
          <input type="hidden" name="do" value="delete">
          <input type="hidden" name="id" value="{$id}">
          {$notify}
          <div class="wla-row">
            <button class="btn btn-danger" type="submit">Ja, entfernen</button>
            <a class="btn btn-ghost" href="/intern/warteliste/">Abbrechen</a>
          </div>
        </form>
      </div>
HTML;
  return wla_page('Eintrag entfernen', $main);
}

/** Rundmail schreiben. */
function wla_mail_form_html(string $csrf, int $count, string $subject = '', string $body = '', string $error = '', array $mailings = []): string {
  $c = wl_e($csrf);
  $msg = $error !== '' ? wla_notice_html($error, true) : '';
  $sub = wl_e($subject);
  $bod = wl_e($body);
  $hist = '';
  foreach ($mailings as $m) {
    $state = $m['finished_at'] ? 'fertig' : 'nicht fertig';
    // Abgebrochener Versand (Fenster geschlossen): hier geht es weiter, ohne dass jemand die Mail doppelt bekommt.
    $more = $m['finished_at'] ? '' : ' <a href="/intern/warteliste/?send=' . (int)$m['id'] . '">Weiter senden</a>';
    $hist .= '<li><strong>' . wl_e((string)$m['subject']) . '</strong> <span>' . wl_e(wla_time($m['created_at'])) . ', an ' . (int)$m['sent'] . ' gesendet, ' . $state . '</span>' . $more . '</li>';
  }
  $hist = $hist !== '' ? '<h2>Bisherige Rundmails</h2><ul class="wla-history">' . $hist . '</ul>' : '';
  $main = <<<HTML
      <div class="wla-mail">
        <p class="wla-small"><a href="/intern/warteliste/">Zurück zur Liste</a></p>
        <h1>Rundmail</h1>
        <p>Geht an alle <strong>{$count}</strong> bestätigten Personen. Unter jede Mail setzen wir automatisch den Abmeldelink und das Impressum. <code>{name}</code> wird durch den Namen ersetzt.</p>
        {$msg}
        <form class="contact-form" method="post" action="/intern/warteliste/">
          <input type="hidden" name="csrf" value="{$c}">
          <input type="hidden" name="do" value="mail-preview">
          <div class="field"><label for="wla-sub">Betreff</label><input id="wla-sub" name="subject" maxlength="150" required value="{$sub}"></div>
          <div class="field"><label for="wla-body">Text</label><textarea id="wla-body" name="body" rows="12" required>{$bod}</textarea></div>
          <button class="btn btn-primary" type="submit">Vorschau ansehen</button>
        </form>
        {$hist}
      </div>
HTML;
  return wla_page('Rundmail', $main);
}

/** Vorschau mit Testmail und Senden. $done: diese Rundmail wurde schon (teilweise) verschickt. */
function wla_mail_preview_html(string $csrf, int $count, string $subject, string $body, string $previewText, string $notice = '', ?array $done = null): string {
  $c = wl_e($csrf);
  $sub = wl_e($subject);
  $bod = wl_e($body);
  $pre = wl_e($previewText);
  $msg = $notice !== '' ? wla_notice_html($notice, $notice === 'test-failed') : '';
  $hidden = '<input type="hidden" name="csrf" value="' . $c . '"><input type="hidden" name="subject" value="' . $sub . '"><input type="hidden" name="body" value="' . $bod . '">';
  if ($done !== null && (int)($done['open'] ?? 0) === 0) {
    $send = '<p class="form-status err" role="alert">Diese Rundmail ist schon an alle verschickt. Für neu Bestätigte bitte Betreff oder Text ändern.</p>';
    $label = '';
    $count = 0;
  } elseif ($done !== null) {
    $send = '<p class="form-status err" role="alert">Diese Rundmail mit genau diesem Betreff und Text gibt es schon. Senden geht nur noch an Personen von damals, die sie noch nicht bekommen haben. Für neu Bestätigte bitte Betreff oder Text ändern.</p>';
    $label = 'Restliche Empfänger senden';
  } else {
    $send = '';
    $label = "Jetzt an {$count} Personen senden";
  }
  $sendForm = $count > 0 && $label !== ''
    ? '<form method="post" action="/intern/warteliste/">' . $hidden . '<input type="hidden" name="do" value="mail-start"><button class="btn btn-primary" type="submit">' . wl_e($label) . '</button></form>'
    : ($done !== null ? '' : '<p>Noch niemand bestätigt, es gibt keine Empfänger.</p>');
  $main = <<<HTML
      <div class="wla-mail">
        <h1>Vorschau</h1>
        <p>So sieht die Mail aus. Als Beispiel steht hier der Name Alex. Schick dir zuerst eine Testmail.</p>
        {$msg}
        <div class="wla-preview">
          <p class="wla-preview-subject">{$sub}</p>
          <pre>{$pre}</pre>
        </div>
        {$send}
        <div class="wla-row">
          <form method="post" action="/intern/warteliste/">{$hidden}<input type="hidden" name="do" value="mail-test"><button class="btn btn-ghost" type="submit">Testmail an mich</button></form>
          <form method="post" action="/intern/warteliste/">{$hidden}<input type="hidden" name="do" value="mail-edit"><button class="btn btn-ghost" type="submit">Ändern</button></form>
          {$sendForm}
        </div>
      </div>
HTML;
  return wla_page('Vorschau', $main);
}

/** Versandseite: der Browser holt sich Schwung für Schwung (js/intern.js), ohne JavaScript per Knopf. */
function wla_mail_send_html(string $csrf, array $m, array $p): string {
  $c = wl_e($csrf);
  $id = (int)$m['id'];
  $sub = wl_e((string)$m['subject']);
  $open = $p['open'];
  $doneText = $open === 0 ? 'Fertig. Alle Mails sind raus.' : 'Wird gesendet. Bitte die Seite offen lassen.';
  // Der Versand läuft nur, solange diese Seite offen ist. Fortsetzen: Seite wieder öffnen (auch über "Rundmail schreiben", Liste der bisherigen Rundmails).
  $resume = $open > 0 ? '<p class="wla-hint" data-mail-resume>Wird die Seite geschlossen, hält der Versand an. Beim erneuten Öffnen dieser Seite oder über „Weiter senden“ bei den bisherigen Rundmails geht es weiter. Niemand bekommt die Mail doppelt.</p>' : '';
  $title = $open === 0 ? 'Rundmail gesendet' : 'Rundmail wird gesendet';
  $pause = WLA_MAIL_PAUSE_MS;
  $btn = $open > 0 ? '<button class="btn btn-primary" type="submit" data-mail-next>Nächste senden</button>' : '';
  $main = <<<HTML
      <div class="wla-mail" data-mail-run="{$id}" data-pause="{$pause}">
        <p class="wla-small"><a href="/intern/warteliste/">Zurück zur Liste</a></p>
        <h1 data-mail-title>{$title}</h1>
        <p><strong>{$sub}</strong></p>
        <ul class="wla-stats">
          <li><strong data-mail-sent>{$p['sent']}</strong> gesendet</li>
          <li><strong data-mail-open>{$open}</strong> offen</li>
        </ul>
        <p data-mail-state role="status">{$doneText}</p>
        {$resume}
        <form method="post" action="/intern/warteliste/" data-mail-form>
          <input type="hidden" name="csrf" value="{$c}">
          <input type="hidden" name="do" value="mail-batch">
          <input type="hidden" name="id" value="{$id}">
          {$btn}
        </form>
      </div>
HTML;
  return wla_page('Rundmail', $main, $open > 0);
}
