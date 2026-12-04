<?php
// Gemeinsamer Mailversand für saldwell.com über die Hostinger Mail API (Postfach kontakt@saldwell.com, Alias kontakt@saldwell.com).
// Zugangsdaten liegen nur auf dem Server in public_html/kontakt-config.php (nicht im Repository, per .htaccess gesperrt):
//   return ['mail_api_token' => '...', 'mailbox_id' => 'AC...', 'to' => 'kontakt@saldwell.com'];
declare(strict_types=1);

function saldwell_mail_config(): ?array {
  static $cfg = false;
  if ($cfg === false) {
    $f = dirname(__DIR__) . '/kontakt-config.php';
    $c = is_file($f) ? (include $f) : null;
    $cfg = (is_array($c) && !empty($c['mail_api_token']) && !empty($c['mailbox_id'])) ? $c : null;
  }
  return $cfg;
}

// Hängt die gemeinsame Signatur an, falls lib/mail_signature.php vorhanden ist.
function saldwell_with_signature(string $text): string {
  $sig = __DIR__ . '/mail_signature.php';
  if (is_file($sig)) { require_once $sig; }
  return function_exists('saldwell_signature_text') ? rtrim($text) . "\n\n" . saldwell_signature_text() : $text;
}

// Sendet eine Mail aus dem Saldwell-Postfach. Gibt nur true zurück, wenn die Mail API die Nachricht angenommen hat.
// $html ist optional; ohne $html wird nur Text gesendet.
function saldwell_mail_send(string $to, string $subject, string $text, ?string $html = null, string $displayName = 'Saldwell'): bool {
  $cfg = saldwell_mail_config();
  if ($cfg === null || !function_exists('curl_init')) { return false; }
  $payload = ['to' => [$to], 'displayName' => $displayName, 'subject' => $subject, 'text' => $text];
  if ($html !== null) { $payload['html'] = $html; }
  $ch = curl_init('https://api.mail.hostinger.com/api/v1/mailboxes/' . rawurlencode((string)$cfg['mailbox_id']) . '/send');
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $cfg['mail_api_token'], 'Content-Type: application/json', 'Accept: application/json'],
    CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 20,
  ]);
  $res = curl_exec($ch);
  $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
  curl_close($ch);
  if ($code < 200 || $code >= 300) { error_log('saldwell_mail_send ' . $code . ' ' . substr((string)$res, 0, 300)); return false; }
  return true;
}

// Empfänger für interne Benachrichtigungen (Kontaktformular, Warteliste).
function saldwell_inbox(): string {
  $cfg = saldwell_mail_config();
  return (string)($cfg['to'] ?? 'kontakt@saldwell.com');
}
