<?php
// Kontaktformular: leitet die Nachricht per E-Mail an Saldwell weiter. Es wird nichts gespeichert.
declare(strict_types=1);

const TO = 'service@surhay.de';
const FROM = 'no-reply@saldwell.com';

$lang = in_array($_POST['lang'] ?? '', ['de', 'en', 'tr'], true) ? $_POST['lang'] : 'de';
$home = ['de' => '/de/', 'en' => '/', 'tr' => '/tr/'][$lang];
$wantsJson = (strpos($_SERVER["HTTP_ACCEPT"] ?? "", "application/json") !== false);

function done(bool $ok, string $code, int $status = 200): void {
  global $home, $wantsJson;
  http_response_code($status);
  if ($wantsJson) {
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => $ok, 'code' => $code]);
  } else {
    header('Location: ' . $home . '?kontakt=' . ($ok ? 'ok' : 'fehler') . '#kontakt', true, 303);
  }
  exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { done(false, 'method', 405); }

// Spam-Falle: echte Menschen sehen dieses Feld nicht.
if (trim((string)($_POST['website'] ?? '')) !== '') { done(true, 'ok'); }

$name = trim((string)($_POST['name'] ?? ''));
$email = trim((string)($_POST['email'] ?? ''));
$message = trim((string)($_POST['message'] ?? ''));
$consent = ($_POST['consent'] ?? '') === '1';

$name = preg_replace('/[\r\n\t]+/', ' ', $name);
if ($name === '' || mb_strlen($name) > 100) { done(false, 'name', 422); }
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 200 || preg_match('/[\r\n]/', $email)) { done(false, 'email', 422); }
if ($message === '' || mb_strlen($message) > 5000) { done(false, 'message', 422); }
if (!$consent) { done(false, 'consent', 422); }

// Einfache Drosselung: höchstens 5 Nachrichten pro IP und Stunde (nur ein Hash, keine Klartext-IP).
$dir = sys_get_temp_dir() . '/saldwell-kontakt';
if (!is_dir($dir)) { @mkdir($dir, 0700, true); }
$key = $dir . '/' . hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . date('YmdH'));
$count = is_file($key) ? (int)file_get_contents($key) : 0;
if ($count >= 5) { done(false, 'rate', 429); }
@file_put_contents($key, (string)($count + 1));
foreach (glob($dir . '/*') ?: [] as $f) { if (filemtime($f) < time() - 7200) { @unlink($f); } }

$subject = '=?UTF-8?B?' . base64_encode('Kontaktformular saldwell.com: ' . mb_substr($name, 0, 60)) . '?=';
$body = "Neue Nachricht über das Kontaktformular auf saldwell.com\n\n"
  . "Name: {$name}\nE-Mail: {$email}\nSprache: {$lang}\nZeit: " . date('d.m.Y H:i') . "\n"
  . "Datenschutz bestätigt: ja\n\n{$message}\n";
$headers = [
  'From: Saldwell Kontakt <' . FROM . '>',
  'Reply-To: ' . $email,
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=UTF-8',
  'Content-Transfer-Encoding: 8bit',
];

$sent = mail(TO, $subject, $body, implode("\r\n", $headers), '-f' . FROM);
done($sent, $sent ? 'ok' : 'send', $sent ? 200 : 500);
