<?php
// Kontaktformular: leitet die Nachricht per E-Mail an kontakt@saldwell.com weiter. Es wird nichts gespeichert.
declare(strict_types=1);

const TO = 'kontakt@saldwell.com';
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

// Herkunft prüfen (gegen fremde Seiten, die das Formular absenden). Origin zählt vor Referer.
// Fehlen beide, wird durchgelassen: manche Datenschutz-Einstellungen entfernen sie.
function origin_ok(): bool {
  $hosts = ['saldwell.com', 'www.saldwell.com', 'saldwell.de', 'www.saldwell.de'];
  foreach (['HTTP_ORIGIN', 'HTTP_REFERER'] as $h) {
    $v = (string)($_SERVER[$h] ?? '');
    if ($v === '') { continue; }
    $host = parse_url($v, PHP_URL_HOST);
    return is_string($host) && in_array(strtolower($host), $hosts, true) && parse_url($v, PHP_URL_SCHEME) === 'https';
  }
  return true;
}
if (!origin_ok()) { done(false, 'origin', 403); }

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
require_once __DIR__ . '/lib/mail.php';
$cfgFile = __DIR__ . '/kontakt-config.php';
$cfg = is_file($cfgFile) ? (include $cfgFile) : null;

if (saldwell_mail_config() !== null) {
  // Versand über die Hostinger Mail API aus dem Saldwell-Postfach (signiert, kein Passwort im Code).
  // Die API kennt kein Reply-To (Felder laut SDK 1.20: to, cc, bcc, displayName, subject, text, html,
  // attachments, inReplyTo, forwardOf). Daher oben ein Antwort-Link, der die Antwort an den Absender öffnet.
  $re = ['de' => 'Re: Ihre Nachricht an Saldwell', 'en' => 'Re: Your message to Saldwell', 'tr' => 'Re: Saldwell’e mesajınız'][$lang];
  $reply = 'mailto:' . str_replace('%40', '@', rawurlencode($email)) . '?subject=' . rawurlencode($re);
  $plain = saldwell_with_signature("Antworten bitte an: {$email}\nAntwort schreiben: {$reply}\n\n" . $body);
  $sent = saldwell_mail_send(saldwell_inbox(), 'Kontaktformular saldwell.com: ' . mb_substr($name, 0, 60), $plain, null, 'Saldwell Kontaktformular');
} elseif (is_array($cfg) && !empty($cfg['smtp_user']) && !empty($cfg['smtp_pass'])) {
  // Versand über das Hostinger-Postfach (SMTP mit Anmeldung, von Hostinger signiert)
  $from = $cfg['smtp_user'];
  $headers = "From: Saldwell Kontakt <{$from}>\r\nReply-To: {$email}\r\nTo: " . TO . "\r\nSubject: {$subject}\r\n"
    . "Date: " . date('r') . "\r\nMessage-ID: <" . bin2hex(random_bytes(12)) . "@saldwell.com>\r\n"
    . "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n";
  $data = $headers . "\r\n" . chunk_split(base64_encode($body));
  $sent = smtp_send($cfg['smtp_host'] ?? 'smtp.hostinger.com', (int)($cfg['smtp_port'] ?? 465), $from, $cfg['smtp_pass'], $from, TO, $data);
} else {
  // Ersatzweg ohne Postfach: PHP mail() (unsigniert, wird oft abgelehnt)
  $hdr = ['From: Saldwell Kontakt <' . FROM . '>', 'Reply-To: ' . $email, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit'];
  $sent = mail(TO, $subject, $body, implode("\r\n", $hdr), '-f' . FROM);
}
done($sent, $sent ? 'ok' : 'send', $sent ? 200 : 500);

// Minimaler SMTP-Client über SSL (Port 465). Gibt nur true zurück, wenn der Server die Mail angenommen hat (250).
function smtp_send(string $host, int $port, string $user, string $pass, string $from, string $to, string $data): bool {
  $fp = @stream_socket_client("ssl://{$host}:{$port}", $errno, $err, 15);
  if (!$fp) { return false; }
  stream_set_timeout($fp, 15);
  $read = function () use ($fp): string { $r = ''; while (($l = fgets($fp, 515)) !== false) { $r .= $l; if (isset($l[3]) && $l[3] === ' ') { break; } } return $r; };
  $cmd = function (string $c, string $ok) use ($fp, $read): bool { fwrite($fp, $c . "\r\n"); return strpos($read(), $ok) === 0; };
  $ok = strpos($read(), '220') === 0
    && $cmd('EHLO saldwell.com', '250')
    && $cmd('AUTH LOGIN', '334') && $cmd(base64_encode($user), '334') && $cmd(base64_encode($pass), '235')
    && $cmd("MAIL FROM:<{$from}>", '250') && $cmd("RCPT TO:<{$to}>", '250') && $cmd('DATA', '354');
  if ($ok) {
    $data = preg_replace('/^\./m', '..', $data);
    $ok = $cmd(rtrim($data, "\r\n") . "\r\n.", '250');
  }
  @fwrite($fp, "QUIT\r\n");
  fclose($fp);
  return $ok;
}
