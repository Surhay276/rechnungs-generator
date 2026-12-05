<?php
// Interne Übersicht der Warteliste. Nicht verlinkt, nicht indexiert, nur mit E-Mail und Passwort.
// Logik und HTML: lib/waitlist_admin.php. Zugang: siehe Kopf dieser Datei dort.
declare(strict_types=1);

require dirname(__DIR__, 2) . '/lib/waitlist_admin.php';

header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');
// same-origin statt no-referrer: Bei no-referrer schicken Browser beim Login "Origin: null", dann schlug die Herkunftsprüfung fehl.
header('Referrer-Policy: same-origin');

const WLA_URL = '/intern/warteliste/';

$now = time();
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');

function wla_go(string $query = ''): void {
  header('Location: ' . WLA_URL . ($query !== '' ? '?' . $query : ''), true, 303);
  exit;
}

try {
  $cfg = wl_load_config([(string)getenv('SALDWELL_CONFIG'), dirname(__DIR__, 3) . '/saldwell-config.php']);
} catch (Throwable $e) {
  error_log('warteliste intern: ' . $e->getMessage());
  http_response_code(503);
  echo wla_page('Warteliste', '<h1>Warteliste intern</h1><p class="lead">Die Konfiguration fehlt oder ist fehlerhaft.</p>');
  exit;
}

session_name('sw_admin');
session_set_cookie_params(['lifetime' => 0, 'path' => '/intern/', 'secure' => true, 'httponly' => true, 'samesite' => 'Strict']);

$origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
$req = ['origin' => $origin === 'null' ? '' : $origin, 'referer' => (string)($_SERVER['HTTP_REFERER'] ?? '')];
$error = '';
$do = $method === 'POST' ? wl_str($_POST['do'] ?? '') : '';
$wantsJson = str_contains((string)($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json');

// Das Sitzungs-Cookie entsteht erst beim Anmelden (so steht es in der Datenschutzerklärung).
// Ohne Cookie: keine Sitzung. Anmelden, "Passwort vergessen" und "Neues Passwort" kommen ohne CSRF-Token aus
// und prüfen stattdessen streng die Herkunft (Origin oder Referer muss da sein und zu saldwell passen).
$hasSession = isset($_COOKIE['sw_admin']) && preg_match('/^[A-Za-z0-9,-]{20,128}$/', (string)$_COOKIE['sw_admin']);
if ($hasSession) { session_start(); }
$csrf = $hasSession ? (string)($_SESSION['csrf'] ?? '') : '';

try {
  $pdo = wl_pdo($cfg);
  $cfg['pdo'] = $pdo;
  $stored = wl_with_schema($cfg, fn(array $c): ?array => wla_stored(wl_pdo($c)));
  $state = wla_setup_state($cfg, $stored);
  $since = $hasSession ? (int)($_SESSION['since'] ?? 0) : 0;
  $loggedIn = $hasSession && !empty($_SESSION['admin']) && $since > $now - WLA_SESSION_TTL && $since >= wla_changed_at($stored);

  if ($method === 'POST') {
    $originSeen = $req['origin'] !== '' || $req['referer'] !== '';
    $public = in_array($do, ['login', 'forgot', 'reset'], true);
    $okPublic = $public && $originSeen && wl_origin_ok($req, $cfg);
    $okOther = !$public && $loggedIn && $csrf !== '' && hash_equals($csrf, wl_str($_POST['csrf'] ?? '')) && wl_origin_ok($req, $cfg);
    if (!($okPublic || $okOther)) {
      http_response_code(403);
      if ($wantsJson) { header('Content-Type: application/json'); echo '{"ok":false}'; exit; }
      echo wla_login_html($csrf, 'Sitzung abgelaufen. Bitte lade die Seite neu.', $state);
      exit;
    }

    if ($do === 'login') {
      if ($state !== 'ok') { wla_go(); }
      if (!wla_login_allowed($pdo, $cfg, $ip, $now)) {
        $error = 'Zu viele Versuche. Bitte warte eine Stunde.';
      } elseif (wla_login_ok($cfg, wl_str($_POST['email'] ?? ''), wl_str($_POST['password'] ?? ''), $stored)) {
        if (session_status() !== PHP_SESSION_ACTIVE) { session_start(); }
        session_regenerate_id(true);
        $_SESSION['admin'] = true;
        $_SESSION['since'] = $now;
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        wla_go();
      } else {
        wla_login_failed($pdo, $cfg, $ip, $now);
        $error = 'E-Mail oder Passwort stimmt nicht.';
      }
      http_response_code(401);
      echo wla_login_html($csrf, $error, $state);
      exit;
    }

    if ($do === 'forgot') {
      $mail = wla_forgot($pdo, $cfg, wl_str($_POST['email'] ?? ''), $ip, $now);
      if ($mail === false) {
        http_response_code(429);
        echo wla_forgot_html('Zu viele Anfragen. Bitte warte eine Stunde.');
        exit;
      }
      echo wla_forgot_html('', 'sent');
      if (is_array($mail)) { wla_send_later($cfg, $mail); }
      exit;
    }

    if ($do === 'reset') {
      $token = wl_str($_POST['token'] ?? '');
      $err = wla_reset($pdo, $cfg, $token, wl_str($_POST['password'] ?? ''), wl_str($_POST['password2'] ?? ''), $ip, $now);
      if ($err === '') {
        if ($hasSession) { $_SESSION = []; session_destroy(); }
        wla_go('m=reset');
      }
      if ($err === 'expired') { http_response_code(410); echo wla_reset_invalid_html(); exit; }
      http_response_code(400);
      echo wla_reset_html($token, $err);
      exit;
    }

    if ($do === 'logout') {
      $_SESSION = [];
      session_destroy();
      setcookie('sw_admin', '', ['expires' => time() - 3600, 'path' => '/intern/', 'secure' => true, 'httponly' => true, 'samesite' => 'Strict']);
      wla_go();
    }

    if ($do === 'delete') {
      $id = (int)wl_str($_POST['id'] ?? '0');
      $entry = wla_entry($pdo, $id); // vor dem Löschen, für die optionale Info-Mail
      $deleted = wla_delete($pdo, $id);
      $mail = $deleted && $entry !== null && wl_str($_POST['notify'] ?? '') === '1' ? wla_delete_mail($entry) : null;
      if ($mail === null) { wla_go('m=deleted'); }
      $ok = false;
      try { $ok = wl_send_mail($cfg, ...$mail); } catch (Throwable $e) { error_log('warteliste intern: Lösch-Mail ' . $e->getMessage()); }
      wla_go($ok ? 'm=deleted-mailed' : 'm=deleted-mail-failed');
    }

    if (in_array($do, ['mail-preview', 'mail-edit', 'mail-test', 'mail-start'], true)) {
      [$subject, $body, $err] = wla_mail_input(wl_str($_POST['subject'] ?? ''), wl_str($_POST['body'] ?? ''));
      $count = count(wla_recipients($pdo));
      if ($err !== '' || $do === 'mail-edit') {
        echo wla_mail_form_html($csrf, $count, $subject, $body, $err, wla_mailings($pdo));
        exit;
      }
      $sample = ['id' => 0, 'name' => 'Alex', 'lang' => 'de', 'created_at' => ''];
      $sampleUnsub = wl_base_url($cfg) . '/warteliste.php?action=unsubscribe&t=BEISPIEL&lang=de';
      [, $previewText] = wla_mail_render($cfg, $subject, $body, $sample, $sampleUnsub);
      $notice = '';
      if ($do === 'mail-test') {
        $ok = false;
        try { $ok = wl_send_mail($cfg, wla_admin_email($cfg), '[Test] ' . $subject, $previewText); } catch (Throwable $e) { error_log('warteliste intern: Testmail ' . $e->getMessage()); }
        $notice = $ok ? 'test' : 'test-failed';
      }
      if ($do === 'mail-start' && $count > 0) {
        $id = wla_mailing_start($pdo, $subject, $body, $now);
        wla_go('send=' . $id);
      }
      $existing = wla_mailing_find($pdo, $subject, $body);
      echo wla_mail_preview_html($csrf, $count, $subject, $body, $previewText, $notice, $existing !== null ? wla_mailing_progress($pdo, $existing) : null);
      exit;
    }

    if ($do === 'mail-batch') {
      $id = (int)wl_str($_POST['id'] ?? '0');
      $p = wla_mailing_batch($pdo, $cfg, $id, $now);
      if ($wantsJson) {
        header('Content-Type: application/json');
        echo json_encode(['ok' => true] + $p);
        exit;
      }
      wla_go('send=' . $id);
    }

    wla_go();
  }

  // GET
  if (isset($_GET['reset'])) {
    $token = wl_str($_GET['reset']);
    if (!wla_reset_valid($pdo, $token, $now)) { http_response_code(410); echo wla_reset_invalid_html(); exit; }
    echo wla_reset_html($token);
    exit;
  }
  if (isset($_GET['forgot'])) {
    echo wla_forgot_html();
    exit;
  }
  $m = wl_str($_GET['m'] ?? '');
  if (!$loggedIn) {
    echo wla_login_html($csrf, '', $state, $m === 'reset' ? 'reset' : '');
    exit;
  }

  if (isset($_GET['delete'])) {
    $e = wla_entry($pdo, (int)wl_str($_GET['delete']));
    if ($e === null) { wla_go(); }
    echo wla_delete_html($e, $csrf);
    exit;
  }
  if (isset($_GET['mail'])) {
    echo wla_mail_form_html($csrf, count(wla_recipients($pdo)), '', '', '', wla_mailings($pdo));
    exit;
  }
  if (isset($_GET['send'])) {
    $mm = wla_mailing($pdo, (int)wl_str($_GET['send']));
    if ($mm === null) { wla_go(); }
    echo wla_mail_send_html($csrf, $mm, wla_mailing_progress($pdo, $mm));
    exit;
  }

  $rows = wla_rows($pdo);
  if (($_GET['export'] ?? '') === 'csv') {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="saldwell-warteliste-' . gmdate('Y-m-d') . '.csv"');
    echo wla_csv($rows);
    exit;
  }
  echo wla_list_html($rows, $csrf, in_array($m, ['deleted', 'deleted-mailed', 'deleted-mail-failed'], true) ? $m : '');
} catch (Throwable $e) {
  error_log('warteliste intern: ' . get_class($e) . ': ' . $e->getMessage());
  http_response_code(503);
  echo wla_page('Warteliste', '<h1>Warteliste intern</h1><p class="lead">Die Datenbank ist gerade nicht erreichbar (' . wl_e(wl_reason($e)) . ').</p>');
}
