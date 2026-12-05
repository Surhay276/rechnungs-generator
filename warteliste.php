<?php
// Warteliste mit Double-Opt-in: Anmeldung (POST), neuer Link (POST action=resend), Bestätigung und Abmeldung (GET mit Token), Zähler (GET action=count).
// Die Logik liegt in lib/waitlist.php. Zugangsdaten stehen in einer Datei außerhalb des Webroots
// (eine Ebene über public_html: saldwell-config.php) oder im Pfad aus der Umgebungsvariable SALDWELL_CONFIG.
declare(strict_types=1);

require __DIR__ . '/lib/waitlist.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$req = [
  'method' => $method,
  'action' => wl_str($_GET['action'] ?? ($_POST['action'] ?? '')),
  'get' => $_GET,
  'post' => $_POST,
  'ip' => (string)($_SERVER['REMOTE_ADDR'] ?? ''),
  'wants_json' => strpos((string)($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json') !== false,
  'origin' => (string)($_SERVER['HTTP_ORIGIN'] ?? ''),
  'referer' => (string)($_SERVER['HTTP_REFERER'] ?? ''),
];

try {
  $cfg = wl_load_config([(string)getenv('SALDWELL_CONFIG'), dirname(__DIR__) . '/saldwell-config.php']);
  $res = wl_handle($req, $cfg);
} catch (Throwable $e) {
  error_log('warteliste: ' . $e->getMessage());
  $lang = wl_lang($method === 'POST' ? ($_POST['lang'] ?? null) : ($_GET['lang'] ?? null));
  if ($req['action'] === 'count' || $req['wants_json']) {
    $res = wl_json(503, $req['action'] === 'count' ? ['ok' => false, 'code' => 'unavailable', 'reason' => wl_reason($e)] : ['ok' => false, 'code' => 'server']);
  } elseif ($req['action'] === 'resend') {
    $res = wl_resend_result($req, $lang, false, 'server', 503);
  } elseif ($method === 'POST') {
    $res = wl_redirect(wl_page($lang, 'form') . '#fehler-server');
  } else {
    $res = wl_redirect(wl_page($lang, 'error') . '?r=server');
  }
}

http_response_code($res['status']);
header('X-Robots-Tag: noindex, nofollow');
foreach ($res['headers'] as $name => $value) { header($name . ': ' . $value); }
if ($method !== 'HEAD') { echo $res['body']; }
