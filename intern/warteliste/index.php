<?php
// Interne Übersicht der Warteliste. Nicht verlinkt, nicht indexiert, nur mit Passwort.
// Logik: lib/waitlist_admin.php. Passwort: 'admin_password' in saldwell-config.php (eine Ebene über public_html).
declare(strict_types=1);

require dirname(__DIR__, 2) . '/lib/waitlist_admin.php';

header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');
// same-origin statt no-referrer: Bei no-referrer schicken Browser beim Login "Origin: null", dann schlug die Herkunftsprüfung fehl.
header('Referrer-Policy: same-origin');

$now = time();
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');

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

// Das Sitzungs-Cookie entsteht erst beim Anmelden (so steht es in der Datenschutzerklärung).
// Ohne Cookie: keine Sitzung, das Login-Formular kommt ohne CSRF-Token aus. Der Login prüft
// stattdessen streng die Herkunft (Origin oder Referer muss da sein und zu saldwell passen).
$hasSession = isset($_COOKIE['sw_admin']) && preg_match('/^[A-Za-z0-9,-]{20,128}$/', (string)$_COOKIE['sw_admin']);
if ($hasSession) { session_start(); }
$csrf = $hasSession ? (string)($_SESSION['csrf'] ?? '') : '';
$loggedIn = $hasSession && !empty($_SESSION['admin']) && (int)($_SESSION['since'] ?? 0) > $now - WLA_SESSION_TTL;

try {
  if ($method === 'POST') {
    $originSeen = $req['origin'] !== '' || $req['referer'] !== '';
    $okLogin = $do === 'login' && $originSeen && wl_origin_ok($req, $cfg);
    $okOther = $csrf !== '' && hash_equals($csrf, wl_str($_POST['csrf'] ?? '')) && wl_origin_ok($req, $cfg);
    if (!($okLogin || $okOther)) {
      http_response_code(403);
      echo wla_login_html($csrf, 'Sitzung abgelaufen. Bitte lade die Seite neu.', wla_setup_state($cfg));
      exit;
    }
    if ($do === 'logout') {
      $_SESSION = [];
      session_destroy();
      setcookie('sw_admin', '', ['expires' => time() - 3600, 'path' => '/intern/', 'secure' => true, 'httponly' => true, 'samesite' => 'Strict']);
      header('Location: /intern/warteliste/', true, 303);
      exit;
    }
    if ($do === 'login' && wla_configured($cfg)) {
      $pdo = wl_pdo($cfg);
      $ok = wl_with_schema($cfg, function (array $c) use ($ip, $now): bool { return wla_login_allowed(wl_pdo($c), $c, $ip, $now); });
      if (!$ok) {
        $error = 'Zu viele Versuche. Bitte warte eine Stunde.';
      } elseif (wla_password_ok($cfg, wl_str($_POST['password'] ?? ''))) {
        if (session_status() !== PHP_SESSION_ACTIVE) { session_start(); }
        session_regenerate_id(true);
        $_SESSION['admin'] = true;
        $_SESSION['since'] = $now;
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        header('Location: /intern/warteliste/', true, 303);
        exit;
      } else {
        wla_login_failed($pdo, $cfg, $ip, $now);
        $error = 'Das Passwort stimmt nicht.';
      }
    }
  }

  if (!$loggedIn) {
    http_response_code($error !== '' ? 401 : 200);
    echo wla_login_html($csrf, $error, wla_setup_state($cfg));
    exit;
  }

  $rows = wl_with_schema($cfg, fn(array $c): array => wla_rows(wl_pdo($c)));
  if (($_GET['export'] ?? '') === 'csv') {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="saldwell-warteliste-' . gmdate('Y-m-d') . '.csv"');
    echo wla_csv($rows);
    exit;
  }
  echo wla_list_html($rows, $csrf);
} catch (Throwable $e) {
  error_log('warteliste intern: ' . get_class($e) . ': ' . $e->getMessage());
  http_response_code(503);
  echo wla_page('Warteliste', '<h1>Warteliste intern</h1><p class="lead">Die Datenbank ist gerade nicht erreichbar (' . wl_e(wl_reason($e)) . ').</p>');
}
