<?php
// Tests für lib/waitlist.php mit SQLite im Speicher und abgefangenem Mailversand.
// Aufruf: php tools/tests/waitlist.test.php   (Exit-Code 0 = alles grün)
declare(strict_types=1);

require dirname(__DIR__, 2) . '/lib/waitlist.php';
require dirname(__DIR__, 2) . '/lib/waitlist_admin.php';
ini_set('display_errors', 'stderr');
ini_set('error_log', '/dev/null'); // erwartete Fehler- und Installationsmeldungen nicht ausgeben

$failures = 0;
$passes = 0;
function check(bool $cond, string $msg): void {
  global $failures, $passes;
  if ($cond) { $passes++; return; }
  $failures++;
  fwrite(STDERR, "FEHLER: {$msg}\n");
}

/** Frische Umgebung: DB, Konfiguration, Postfach. */
function env(): array {
  $pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
  // Kein Schema: lib/waitlist.php legt die Tabellen beim ersten Aufruf selbst an.
  $box = new ArrayObject();
  $cfg = [
    'pdo' => $pdo,
    'secret' => str_repeat('k', 64),
    'base_url' => 'https://saldwell.com',
    'cleanup_probability' => 0,
    'mailer' => function (string $to, string $subject, string $body, array $headers) use ($box): bool {
      $box[] = compact('to', 'subject', 'body', 'headers');
      return true;
    },
  ];
  return [$pdo, $cfg, $box];
}

function post(array $fields, array $over = []): array {
  return array_merge([
    'method' => 'POST', 'action' => 'subscribe', 'get' => [],
    'post' => array_merge(['email' => 'Anna@Example.org', 'name' => 'Anna Beispiel', 'plan' => 'plus', 'billing' => 'yearly', 'consent' => '1', 'lang' => 'de', 'website' => ''], $fields),
    'ip' => '203.0.113.7', 'wants_json' => true, 'origin' => 'https://saldwell.com', 'referer' => '',
  ], $over);
}

function get(string $action, array $q = []): array {
  return ['method' => 'GET', 'action' => $action, 'get' => $q, 'post' => [], 'ip' => '203.0.113.7', 'wants_json' => false, 'origin' => '', 'referer' => ''];
}

/** Knopf auf der Bestätigungs- bzw. Abmeldeseite: POST mit t im Formular. */
function cpost(array $fields, array $over = []): array {
  return array_merge(['method' => 'POST', 'action' => 'confirm', 'get' => [], 'post' => $fields, 'ip' => '203.0.113.7', 'wants_json' => false, 'origin' => 'https://saldwell.com', 'referer' => ''], $over);
}
function upost(array $fields, array $over = []): array { return cpost($fields, ['action' => 'unsubscribe'] + $over); }

function body(array $res): array { return json_decode($res['body'], true) ?? []; }

function token_from(string $mailBody, string $action): ?string {
  return preg_match('~/warteliste\.php\?action=' . $action . '&t=([A-Za-z0-9_-]{43})~', $mailBody, $m) ? $m[1] : null;
}

/** Token aus der neuesten Mail an $to, die einen Link dieser Art enthält. */
function tok_for(ArrayObject $box, string $to, string $action): ?string {
  foreach (array_reverse($box->getArrayCopy()) as $m) {
    if ($m['to'] === $to && ($t = token_from($m['body'], $action)) !== null) { return $t; }
  }
  return null;
}

function row(PDO $pdo, int $id = 1): array {
  try { $st = $pdo->prepare('SELECT * FROM waitlist WHERE id = ?'); } catch (PDOException $e) { return []; } // noch kein Schema
  $st->execute([$id]);
  return $st->fetch() ?: [];
}

$T0 = 1796000000; // fester Zeitpunkt (Dez. 2026)

// 1. Anmeldung: pending, Mail mit Link, kein Klartext-Token in der DB
[$pdo, $cfg, $box] = env();
$res = wl_handle(post([]), $cfg, $T0);
check($res['status'] === 200 && body($res) === ['ok' => true, 'code' => 'pending'], 'subscribe JSON ok');
$r = row($pdo);
check(($r['status'] ?? '') === 'pending', 'Status pending');
check(($r['email'] ?? '') === 'anna@example.org', 'E-Mail kleingeschrieben');
check($r['plan'] === 'plus' && $r['billing'] === 'yearly' && $r['lang'] === 'de', 'Plan, Abrechnung, Sprache gespeichert');
check($r['consent_text_version'] === WL_CONSENT_VERSION, 'Einwilligungsversion gespeichert');
check(strlen((string)$r['ip_hash']) === 64 && strpos((string)$r['ip_hash'], '203.0') === false, 'IP nur als Hash');
check(count($box) === 1 && $box[0]['to'] === 'anna@example.org', 'genau eine Mail an die Adresse');
$mail = $box[0];
$token = token_from($mail['body'], 'confirm');
$unsub = token_from($mail['body'], 'unsubscribe');
check($token !== null, 'Bestätigungslink in der Mail');
check($unsub !== null, 'Abmeldelink in der Mail');
check(strpos($mail['body'], 'https://saldwell.com/warteliste.php?action=confirm&t=') !== false, 'Link zeigt auf saldwell.com');
check(strpos($mail['body'], 'ignorieren Sie diese Mail') !== false && strpos($mail['body'], '7 Tage') !== false, 'Hinweistexte in der Mail');
check(strpos($mail['subject'], 'bestätige') !== false, 'deutscher Betreff');
check(in_array('List-Unsubscribe-Post: List-Unsubscribe=One-Click', $mail['headers'], true), 'List-Unsubscribe-Header');
check($r['token_hash'] === hash('sha256', (string)$token) && strpos(json_encode($r), (string)$token) === false, 'nur Hash des Tokens gespeichert');
check(!preg_match('/[\x{2013}\x{2014}]/u', $mail['body'] . $mail['subject']), 'keine Gedankenstriche in der Mail');

// 2. Bestätigung: confirmed, Position 1, Weiterleitung mit p=1
$res = wl_handle(cpost(['t' => $token, 'lang' => 'de']), $cfg, $T0 + 60);
check($res['status'] === 303 && $res['headers']['Location'] === 'https://saldwell.de/warteliste/bestaetigt/?p=1', 'confirm leitet auf bestaetigt/?p=1 weiter: ' . ($res['headers']['Location'] ?? ''));
$r = row($pdo);
check($r['status'] === 'confirmed' && (int)$r['position'] === 1 && $r['confirmed_at'] !== null, 'confirmed mit Position 1');

// 3. Zweiter Klick: idempotent
$res = wl_handle(cpost(['t' => $token]), $cfg, $T0 + 120);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/bestaetigt/?p=1', 'zweiter Klick gleiche Seite');
check((int)$pdo->query('SELECT last_position FROM waitlist_counter')->fetchColumn() === 1, 'Zähler nicht doppelt erhöht');

// 4. count
$res = wl_handle(get('count'), $cfg, $T0);
check($res['status'] === 200 && body($res) === ['confirmed' => 1, 'limit' => 100, 'remaining' => 99], 'count liefert echte Zahl');
check($res['headers']['Cache-Control'] === 'public, max-age=60', 'count Cache-Control');

// 5. Doppelte Anmeldung einer bestätigten Adresse: gleiche Antwort, Info-Mail, keine Änderung
$box->exchangeArray([]);
$res = wl_handle(post(['email' => 'anna@example.org', 'plan' => 'pro']), $cfg, $T0 + 200);
check(body($res) === ['ok' => true, 'code' => 'pending'] && $res['status'] === 200, 'bestätigte Adresse: gleiche Antwort wie neu');
check(row($pdo)['status'] === 'confirmed' && row($pdo)['plan'] === 'plus', 'bestätigter Eintrag unverändert');
check(count($box) === 1 && token_from($box[0]['body'], 'confirm') === null && token_from($box[0]['body'], 'unsubscribe') === $unsub, 'Info-Mail ohne Bestätigungslink, mit gleichem Abmeldelink');
// gleiche Antwort auch ohne JS
$a = wl_handle(post(['email' => 'anna@example.org'], ['wants_json' => false]), $cfg, $T0 + 210);
$b = wl_handle(post(['email' => 'neu@example.org'], ['wants_json' => false, 'ip' => '198.51.100.1']), $cfg, $T0 + 210);
check($a['status'] === 303 && $a['headers'] === $b['headers'], 'Weiterleitung ohne JS identisch für bekannt und neu');
check($a['headers']['Location'] === 'https://saldwell.de/warteliste/pruefen/', 'ohne JS auf pruefen/');

// 6. Abgelaufener Token
[$pdo, $cfg, $box] = env();
wl_handle(post(['lang' => 'en']), $cfg, $T0);
$tok = token_from($box[0]['body'], 'confirm');
check(strpos($box[0]['subject'], 'confirm') !== false, 'englische Mail');
$res = wl_handle(cpost(['t' => $tok]), $cfg, $T0 + WL_TOKEN_TTL + 1);
check($res['headers']['Location'] === '/waitlist/error/?r=expired', 'abgelaufen leitet auf EN-Fehlerseite: ' . $res['headers']['Location']);
check(row($pdo)['status'] === 'pending', 'abgelaufen bleibt pending');
// Aufräumen löscht ihn bei der nächsten Anmeldung
wl_handle(post(['email' => 'other@example.org'], ['ip' => '198.51.100.9']), $cfg, $T0 + WL_TOKEN_TTL + 5);
check(row($pdo) === [], 'abgelaufener pending-Eintrag aufgeräumt');

// 7. Ungültiger Token
$res = wl_handle(cpost(['t' => 'abc', 'lang' => 'tr']), $cfg, $T0);
check($res['headers']['Location'] === '/tr/bekleme-listesi/hata/?r=invalid', 'kaputter Token, TR-Fehlerseite');
$res = wl_handle(cpost(['t' => str_repeat('A', 43)]), $cfg, $T0);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=invalid', 'unbekannter Token');

// 8. Erneute Anmeldung einer pending-Adresse: neuer Token, alter ungültig
[$pdo, $cfg, $box] = env();
wl_handle(post([]), $cfg, $T0);
wl_handle(post(['plan' => 'pro', 'billing' => 'monthly']), $cfg, $T0 + 10);
$old = token_from($box[0]['body'], 'confirm');
$new = token_from($box[1]['body'], 'confirm');
check($old !== $new && token_from($box[0]['body'], 'unsubscribe') === token_from($box[1]['body'], 'unsubscribe'), 'neuer Bestätigungstoken, gleicher Abmeldelink');
check(row($pdo)['plan'] === 'pro' && row($pdo)['billing'] === 'monthly', 'pending: Plan aktualisiert');
check(wl_handle(cpost(['t' => $old]), $cfg, $T0 + 20)['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=invalid', 'alter Token ungültig');
check(wl_handle(cpost(['t' => $new]), $cfg, $T0 + 20)['headers']['Location'] === 'https://saldwell.de/warteliste/bestaetigt/?p=1', 'neuer Token gültig');

// 9. Abmeldung: anonymisiert, idempotent, Zähler sinkt, Nachrücken
$u1 = token_from($box[1]['body'], 'unsubscribe');
wl_handle(post(['email' => 'b@example.org'], ['ip' => '198.51.100.2']), $cfg, $T0 + 30);
$t2 = tok_for($box, 'b@example.org', 'confirm');
check(wl_handle(cpost(['t' => $t2]), $cfg, $T0 + 40)['headers']['Location'] === 'https://saldwell.de/warteliste/bestaetigt/?p=2', 'zweite Person Platz 2');
$res = wl_handle(upost(['t' => $u1]), $cfg, $T0 + 50);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/abgemeldet/', 'Abmeldung leitet auf abgemeldet/');
$r = row($pdo, 1);
check($r['status'] === 'unsubscribed' && $r['email'] === null && $r['token_hash'] === null && $r['ip_hash'] === null && $r['unsubscribed_at'] !== null, 'E-Mail, Token, IP-Hash gelöscht');
check(wl_handle(upost(['t' => $u1]), $cfg, $T0 + 60)['headers']['Location'] === 'https://saldwell.de/warteliste/abgemeldet/', 'zweite Abmeldung idempotent');
check(body(wl_handle(get('count'), $cfg, $T0))['confirmed'] === 1, 'count nach Abmeldung 1');
check(wl_handle(cpost(['t' => $t2]), $cfg, $T0 + 70)['headers']['Location'] === 'https://saldwell.de/warteliste/bestaetigt/?p=1', 'zweite Person rückt auf Platz 1');
check(wl_handle(cpost(['t' => $new]), $cfg, $T0 + 70)['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=invalid', 'Bestätigungslink nach Abmeldung ungültig');
// One-Click-Abmeldung per POST (RFC 8058)
$u2 = tok_for($box, 'b@example.org', 'unsubscribe');
$res = wl_handle(['method' => 'POST', 'action' => 'unsubscribe', 'get' => ['t' => $u2], 'post' => ['List-Unsubscribe' => 'One-Click']] + get('x'), $cfg, $T0 + 80);
check($res['status'] === 200 && body($res)['ok'] === true && row($pdo, 2)['status'] === 'unsubscribed', 'One-Click-Abmeldung per POST');
// Wieder anmelden nach Abmeldung geht
$box->exchangeArray([]);
check(body(wl_handle(post([], ['ip' => '198.51.100.3']), $cfg, $T0 + 90))['ok'] === true && count($box) === 1, 'neu anmelden nach Abmeldung');

// 10. Honeypot: Erfolg vortäuschen, nichts speichern, keine Mail
[$pdo, $cfg, $box] = env();
$res = wl_handle(post(['website' => 'http://spam.example']), $cfg, $T0);
check(body($res)['ok'] === true && row($pdo) === [] && count($box) === 0, 'Honeypot: nichts gespeichert, keine Mail');

// 11. Ungültige Eingaben
foreach (['', 'kein-at', "a@b.de\r\nBcc: x@y.de", 'a@b', str_repeat('a', 250) . '@b.de', 'a b@c.de'] as $bad) {
  $res = wl_handle(post(['email' => $bad], ['ip' => bin2hex(random_bytes(4))]), $cfg, $T0);
  check($res['status'] === 422 && body($res)['code'] === 'email', 'ungültige E-Mail abgelehnt: ' . json_encode($bad));
}
$res = wl_handle(post(['plan' => 'gold'], ['ip' => '10.0.0.1']), $cfg, $T0);
check($res['status'] === 422 && body($res)['code'] === 'plan', 'unbekannter Plan abgelehnt');
$res = wl_handle(post(['billing' => 'weekly'], ['ip' => '10.0.0.2']), $cfg, $T0);
check($res['status'] === 422 && body($res)['code'] === 'plan', 'unbekannte Abrechnung abgelehnt');
$res = wl_handle(post(['consent' => ''], ['ip' => '10.0.0.3']), $cfg, $T0);
check($res['status'] === 422 && body($res)['code'] === 'consent', 'ohne Einwilligung abgelehnt');
$res = wl_handle(post(['consent' => ''], ['ip' => '10.0.0.4', 'wants_json' => false]), $cfg, $T0);
check($res['status'] === 303 && $res['headers']['Location'] === 'https://saldwell.de/warteliste/#fehler-consent', 'ohne JS: zurück mit Fehleranker');
$res = wl_handle(post(['plan' => 'unsure', 'billing' => ''], ['ip' => '10.0.0.5']), $cfg, $T0);
check(body($res)['ok'] === true && row($pdo)['billing'] === null && row($pdo)['plan'] === 'unsure', 'noch unsicher ohne Abrechnung ok');
check(count($box) === 1, 'nur gültige Anmeldung bekam Mail');

// 12. Methode, Herkunft (CSRF)
$res = wl_handle(get('subscribe'), $cfg, $T0);
check($res['status'] === 303 && $res['headers']['Location'] === 'https://saldwell.de/warteliste/#fehler-method', 'GET subscribe abgelehnt');
$res = wl_handle(post([], ['origin' => 'https://evil.example']), $cfg, $T0);
check($res['status'] === 403 && body($res)['code'] === 'origin', 'fremder Origin abgelehnt');
$res = wl_handle(post([], ['origin' => '', 'referer' => 'https://evil.example/form']), $cfg, $T0);
check($res['status'] === 403, 'fremder Referer abgelehnt');
$res = wl_handle(post([], ['origin' => 'null']), $cfg, $T0);
check($res['status'] === 403, 'Origin null abgelehnt');
$res = wl_handle(post([], ['origin' => 'http://saldwell.com']), $cfg, $T0);
check($res['status'] === 403, 'http statt https abgelehnt');
$res = wl_handle(post(['email' => 'de@example.org'], ['origin' => '', 'referer' => 'https://saldwell.de/de/warteliste/', 'ip' => '10.0.0.6']), $cfg, $T0);
check($res['status'] === 200, 'saldwell.de als Referer erlaubt');

// 13. Drosselung: 5 pro Stunde und IP, 3 Mails pro Tag und Adresse
[$pdo, $cfg, $box] = env();
for ($i = 0; $i < 5; $i++) {
  $res = wl_handle(post(['email' => "p{$i}@example.org"]), $cfg, $T0 + $i);
  check($res['status'] === 200, "Anmeldung {$i} innerhalb der Grenze");
}
$res = wl_handle(post(['email' => 'p6@example.org']), $cfg, $T0 + 10);
check($res['status'] === 429 && body($res)['code'] === 'rate', 'sechste Anmeldung pro Stunde gedrosselt');
check(wl_handle(post(['email' => 'p6@example.org']), $cfg, $T0 + 3700)['status'] === 200, 'nach einer Stunde wieder frei');
$box->exchangeArray([]);
for ($i = 0; $i < 5; $i++) {
  $res = wl_handle(post(['email' => 'same@example.org'], ['ip' => "192.0.2.{$i}"]), $cfg, $T0 + 4000 + $i);
  // Ab der vierten Anfrage: keine Mail, aber ehrliche Rückmeldung "gerade schon gesendet"
  check(body($res) === ['ok' => true, 'code' => $i < 3 ? 'pending' : 'recent'] && $res['status'] === 200, "gleiche Adresse Versuch {$i}: Antwort");
}
$res = wl_handle(post(['email' => 'same@example.org'], ['ip' => '192.0.2.9', 'wants_json' => false]), $cfg, $T0 + 4010);
check($res['status'] === 303 && $res['headers']['Location'] === 'https://saldwell.de/warteliste/pruefen/#schon-gesendet', 'ohne JS: Hinweis "schon gesendet" auf pruefen/');
$res = wl_handle(post(['email' => 'same@example.org', 'lang' => 'en'], ['ip' => '192.0.2.10', 'wants_json' => false]), $cfg, $T0 + 4011);
check($res['headers']['Location'] === '/waitlist/check/#schon-gesendet', 'ohne JS: EN-Hinweis');
check(count($box) === 3, 'höchstens 3 Mails pro Adresse und Tag (gesendet: ' . count($box) . ')');
check((int)$pdo->query("SELECT COUNT(*) FROM waitlist_rate WHERE bucket LIKE '%203.0%'")->fetchColumn() === 0, 'Drosseltabelle ohne Klartext-IP');

// 14. Position über 100: Weiterleitung ohne p
[$pdo, $cfg, $box] = env();
wl_install_schema($pdo);
$pdo->exec('UPDATE waitlist_counter SET last_position = 100');
for ($i = 1; $i <= 100; $i++) {
  $pdo->prepare("INSERT INTO waitlist (email, plan, lang, status, created_at, consent_text_version, position, confirmed_at) VALUES (?, 'plus', 'de', 'confirmed', '2026-12-01 00:00:00', 'x', ?, '2026-12-01 00:00:00')")->execute(["f{$i}@example.org", $i]);
}
check(body(wl_handle(get('count'), $cfg, $T0)) === ['confirmed' => 100, 'limit' => 100, 'remaining' => 0], 'count bei 100: remaining 0');
wl_handle(post(['email' => 'late@example.org']), $cfg, $T0);
$res = wl_handle(cpost(['t' => token_from($box[0]['body'], 'confirm')]), $cfg, $T0 + 5);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/bestaetigt/', 'Platz 101 ohne Positionsangabe');
check(body(wl_handle(get('count'), $cfg, $T0))['remaining'] === 0, 'remaining nie negativ');

// 15. Admin-Info bei Anmeldung und Bestätigung, mit Name und E-Mail; Signatur in allen Mails
[$pdo, $cfg, $box] = env();
$cfg['admin_to'] = 'admin@example.org';
wl_handle(post(['name' => "  Anna \t Beispiel\x07 "]), $cfg, $T0);
check(count($box) === 2 && $box[1]['to'] === 'admin@example.org', 'Admin-Info bei Anmeldung');
check(strpos($box[1]['body'], 'Name: Anna Beispiel') !== false && strpos($box[1]['body'], 'E-Mail: anna@example.org') !== false, 'Admin-Info mit Name (bereinigt) und E-Mail');
check(strpos($box[1]['subject'], 'Anna Beispiel') !== false && strpos($box[1]['body'], 'Plan: Plus') !== false && strpos($box[1]['body'], 'Zahlweise: jährlich') !== false, 'Admin-Info Betreff und Plan');
check(strpos($box[0]['body'], 'Hallo Anna Beispiel,') === 0, 'Bestätigungsmail mit Namen');
check(strpos($box[0]['body'], 'USt-IdNr.: DE460132065') !== false && str_ends_with($box[0]['body'], "Saldwell by Surhay.Design\n"), 'Signatur am Ende der Mail');
wl_handle(cpost(['t' => token_from($box[0]['body'], 'confirm')]), $cfg, $T0 + 5);
check(count($box) === 4 && $box[3]['to'] === 'admin@example.org' && strpos($box[3]['subject'], 'Platz 1') !== false && strpos($box[3]['body'], 'anna@example.org') !== false, 'Admin-Info bei Bestätigung');
check($box[2]['to'] === 'anna@example.org' && strpos($box[2]['body'], 'Platz 1 der Warteliste') !== false, 'Mail nach Bestätigung an die Person');
$st = $pdo->query("SELECT name FROM waitlist"); check($st->fetchColumn() === 'Anna Beispiel', 'Name gespeichert');
// Name fehlt oder zu lang: 422 name
[$pdo, $cfg, $box] = env();
$res = wl_handle(post(['name' => '   ']), $cfg, $T0);
check($res['status'] === 422 && body($res)['code'] === 'name' && count($box) === 0, 'Name leer: 422');
$res = wl_handle(post(['name' => str_repeat('ä', 101)]), $cfg, $T0);
check($res['status'] === 422 && body($res)['code'] === 'name', 'Name zu lang: 422');
check(wl_clean_name(str_repeat('ä', 100)) === str_repeat('ä', 100) && wl_clean_name("\xff") === null, 'Name: 100 Zeichen ok, ungültiges UTF-8 abgelehnt');
// Ältere Tabelle ohne Spalte name wird nachgerüstet
[$pdo, $cfg, $box] = env();
foreach (WL_SCHEMA_SQLITE as $q) { $pdo->exec($q); }
$pdo->exec('DROP TABLE waitlist');
$pdo->exec(str_replace("    name VARCHAR(100) NULL,\n", '', WL_SCHEMA_SQLITE[0]));
$res = wl_handle(post([]), $cfg, $T0);
check($res['status'] === 200 && $pdo->query('SELECT name FROM waitlist')->fetchColumn() === 'Anna Beispiel', 'Spalte name wird nachgerüstet');
// Abmeldung löscht den Namen
[$pdo, $cfg, $box] = env();
wl_handle(post([]), $cfg, $T0);
wl_handle(upost(['t' => token_from($box[0]['body'], 'unsubscribe')]), $cfg, $T0 + 5);
check($pdo->query('SELECT name FROM waitlist')->fetchColumn() === null, 'Abmeldung löscht den Namen');

// 15b. Interne Übersicht: Passwort, Tabelle, CSV
check(!wla_configured([]) && !wla_configured(['admin_password' => 'kurz']) && wla_configured(['admin_password' => str_repeat('x', 12)]), 'Zugang erst ab 12 Zeichen');
check(wla_setup_state([]) === 'missing' && wla_setup_state(['admin_password' => 'kurz']) === 'short' && wla_setup_state(['admin_password' => str_repeat('x', 12)]) === 'ok', 'Einrichtungsstand erkennbar');
check(str_contains(wla_login_html('', '', 'short'), 'zu kurz') && str_contains(wla_login_html('', '', 'missing'), 'nicht eingerichtet') && !str_contains(wla_login_html('', '', 'short'), 'admin_password'), 'Hinweis ohne Schlüsselnamen');
check(wla_password_ok(['admin_password' => 'richtig-langes-pw'], 'richtig-langes-pw') && !wla_password_ok(['admin_password' => 'richtig-langes-pw'], 'falsch') && !wla_password_ok(['admin_password' => 'richtig-langes-pw'], ''), 'Passwortprüfung');
check(wla_password_ok(['admin_pass_hash' => password_hash('geheim-geheim', PASSWORD_DEFAULT)], 'geheim-geheim'), 'Passwort-Hash');
[$pdo, $cfg, $box] = env();
wl_handle(post(['name' => '=HYPERLINK("x") <b>']), $cfg, $T0);
wl_handle(post(['email' => 'bob@example.org', 'name' => 'Bob', 'plan' => 'pro', 'billing' => 'monthly']), $cfg, $T0 + 1);
wl_handle(cpost(['t' => token_from($box[1]['body'], 'confirm')]), $cfg, $T0 + 2);
$rows = wla_rows($pdo);
check(count($rows) === 2 && $rows[0]['email'] === 'bob@example.org', 'Übersicht: neueste zuerst');
$csv = wla_csv($rows);
check(str_starts_with($csv, "\xEF\xBB\xBF") && strpos($csv, "\"'=HYPERLINK(\"\"x\"\") <b>\"") !== false && strpos($csv, '"1";"Bob";"bob@example.org";"Pro";"monatlich"') !== false, 'CSV: BOM, Formel entschärft, Platz');
$html = wla_list_html($rows, 'tok');
check(strpos($html, '&lt;b&gt;') !== false && strpos($html, '<b>') === false && strpos($html, '<strong>1</strong> bestätigt') !== false, 'Übersicht escaped und zählt');
check(wla_login_allowed($pdo, $cfg, '198.51.100.1', $T0), 'Login erlaubt');
for ($i = 0; $i < WLA_LOGIN_PER_HOUR; $i++) { wla_login_failed($pdo, $cfg, '198.51.100.1', $T0); }
check(!wla_login_allowed($pdo, $cfg, '198.51.100.1', $T0 + 60) && wla_login_allowed($pdo, $cfg, '198.51.100.1', $T0 + 3700), 'Login gedrosselt, nach einer Stunde wieder frei');

// 16. Mailfehler wird gemeldet, DB-Fehler ergibt 503 ohne Details
[$pdo, $cfg, $box] = env();
$cfg['mailer'] = fn() => false;
$res = wl_handle(post([]), $cfg, $T0);
check($res['status'] === 500 && body($res)['code'] === 'send', 'Mailfehler: 500 send');
$broken = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$broken->exec('CREATE TABLE waitlist (x INTEGER)'); // kaputtes Schema: kein automatisches Anlegen, sondern Fehler
$cfgB = ['pdo' => $broken, 'secret' => str_repeat('k', 64), 'cleanup_probability' => 0];
ini_set('error_log', '/dev/null');
$res = wl_handle(get('count'), $cfgB, $T0);
check($res['status'] === 503 && body($res) === ['ok' => false, 'code' => 'unavailable', 'reason' => 'db'], 'count bei DB-Fehler 503');
check(wl_reason(new RuntimeException('Keine Konfigurationsdatei gefunden')) === 'config_missing', 'reason config_missing');
check(wl_reason(new RuntimeException('secret ist zu kurz (mind. 32 Zeichen)')) === 'config_invalid', 'reason config_invalid');
check(wl_reason(new ParseError('syntax error')) === 'config_invalid', 'reason Syntaxfehler in Config');
check(wl_reason(new PDOException("SQLSTATE[HY000] [1045] Access denied for user 'x'@'localhost'")) === 'db_login', 'reason db_login');
check(wl_reason(new PDOException('SQLSTATE[HY000] [2002] No such file or directory')) === 'db_connect', 'reason db_connect');
check(wl_reason(new PDOException("SQLSTATE[HY000] [1049] Unknown database 'x'")) === 'db_name', 'reason db_name');
$res = wl_handle(post([]), $cfgB, $T0);
check($res['status'] === 503 && strpos($res['body'], 'no such column') === false, 'subscribe bei DB-Fehler 503 ohne Details');
$res = wl_handle(cpost(['t' => str_repeat('A', 43)]), $cfgB, $T0);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=server', 'confirm bei DB-Fehler auf Fehlerseite');

// 17. Mail-Transport "log" schreibt in Datei
[$pdo, $cfg, $box] = env();
unset($cfg['mailer']);
$cfg['mail_transport'] = 'log';
$cfg['mail_log'] = tempnam(sys_get_temp_dir(), 'wl');
wl_handle(post([]), $cfg, $T0);
$logged = json_decode(trim((string)file_get_contents($cfg['mail_log'])), true);
check(($logged['to'] ?? '') === 'anna@example.org' && token_from($logged['body'] ?? '', 'confirm') !== null, 'Log-Transport schreibt Mail');
@unlink($cfg['mail_log']);

// 18. Konfiguration
try { wl_load_config(['/nicht/da.php']); check(false, 'fehlende Config muss werfen'); } catch (RuntimeException $e) { check(true, ''); }
$tmp = tempnam(sys_get_temp_dir(), 'wlc') . '.php';
file_put_contents($tmp, "<?php return ['db_dsn' => 'sqlite::memory:', 'secret' => 'kurz'];");
try { wl_load_config([$tmp]); check(false, 'zu kurzes secret muss werfen'); } catch (RuntimeException $e) { check(true, ''); }
file_put_contents($tmp, "<?php return ['db_dsn' => 'sqlite::memory:', 'secret' => '" . str_repeat('x', 40) . "'];");
check(wl_load_config(['', $tmp])['db_dsn'] === 'sqlite::memory:', 'Config aus zweitem Kandidaten');
@unlink($tmp);
try { wl_load_config([dirname(__DIR__, 2) . '/config/saldwell-config.example.php']); check(false, 'Beispiel-Config darf nicht laufen'); } catch (RuntimeException $e) { check(true, ''); }

// 18b. Arrays statt Text (name[]=...) führen nicht zu Fehlern
[$pdo, $cfg, $box] = env();
$res = wl_handle(post(['email' => ['a@b.de'], 'lang' => ['de']]), $cfg, $T0);
check($res['status'] === 422 && body($res)['code'] === 'email', 'Array als E-Mail abgelehnt');
$res = wl_handle(cpost(['t' => ['x'], 'lang' => ['en']]), $cfg, $T0);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=invalid', 'Array als Token abgelehnt');

// 19. GET ohne Aktion leitet aufs Formular
check(wl_handle(get('', ['lang' => 'en']), $cfg, $T0)['headers']['Location'] === '/waitlist/', 'ohne Aktion zum Formular');

// 20. Mail-Scanner: GET zeigt nur eine Knopf-Seite und ändert nichts
[$pdo, $cfg, $box] = env();
wl_handle(post(['lang' => 'tr']), $cfg, $T0);
$tok = token_from($box[0]['body'], 'confirm');
$unsubTok = token_from($box[0]['body'], 'unsubscribe');
$res = wl_handle(get('confirm', ['t' => $tok, 'lang' => 'tr']), $cfg, $T0 + 5);
check($res['status'] === 200 && str_starts_with($res['headers']['Content-Type'], 'text/html'), 'GET confirm: HTML-Seite');
check($res['headers']['Cache-Control'] === 'no-store', 'Knopf-Seite nicht cachen');
check(row($pdo)['status'] === 'pending', 'GET confirm ändert nichts');
check(strpos($res['body'], 'Kaydı onayla') !== false && strpos($res['body'], '<html lang="tr">') !== false, 'Knopf-Seite in der Sprache des Eintrags');
check(strpos($res['body'], 'name="t" value="' . $tok . '"') !== false && strpos($res['body'], 'name="action" value="confirm"') !== false && strpos($res['body'], 'method="post"') !== false, 'Formular sendet Token per POST');
check(strpos($res['body'], 'noindex') !== false, 'Knopf-Seite noindex');
check(!preg_match('/<script(?![^>]*\ssrc=)|\sstyle=|<style|\son[a-z]+=/i', $res['body']), 'Knopf-Seite ohne Inline-Skript oder -Style');
preg_match_all('/(?:href|src)="([^"]+)"/', $res['body'], $m);
check(count(array_filter($m[1], fn($u) => !str_starts_with($u, '/'))) === 0, 'nur eigene Ressourcen');
for ($i = 0; $i < 3; $i++) { wl_handle(get('confirm', ['t' => $tok]), $cfg, $T0 + 6); }
check(row($pdo)['status'] === 'pending' && (int)$pdo->query('SELECT last_position FROM waitlist_counter')->fetchColumn() === 0, 'mehrfaches Öffnen bestätigt nicht');
// POST mit fremder Herkunft bestätigt nicht
$res = wl_handle(cpost(['t' => $tok], ['origin' => 'https://evil.example']), $cfg, $T0 + 7);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=origin' && row($pdo)['status'] === 'pending', 'POST confirm von fremder Seite abgelehnt');
$res = wl_handle(cpost(['t' => $tok, 'lang' => 'tr']), $cfg, $T0 + 8);
check($res['headers']['Location'] === '/tr/bekleme-listesi/onaylandi/?p=1' && row($pdo)['status'] === 'confirmed', 'Knopf (POST) bestätigt');
$res = wl_handle(get('confirm', ['t' => $tok]), $cfg, $T0 + 9);
check($res['status'] === 303 && $res['headers']['Location'] === '/tr/bekleme-listesi/onaylandi/?p=1', 'GET nach Bestätigung leitet direkt weiter');
// Abmelden: GET zeigt Knopf, ändert nichts; POST meldet ab
$res = wl_handle(get('unsubscribe', ['t' => $unsubTok]), $cfg, $T0 + 10);
check($res['status'] === 200 && strpos($res['body'], 'Listeden çık') !== false && strpos($res['body'], 'name="action" value="unsubscribe"') !== false, 'GET unsubscribe: Knopf-Seite');
check(row($pdo)['status'] === 'confirmed', 'GET unsubscribe ändert nichts');
$res = wl_handle(upost(['t' => $unsubTok], ['origin' => '', 'referer' => 'https://evil.example/']), $cfg, $T0 + 11);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=origin' && row($pdo)['status'] === 'confirmed', 'POST unsubscribe von fremder Seite abgelehnt');
$res = wl_handle(upost(['t' => $unsubTok]), $cfg, $T0 + 12);
check($res['headers']['Location'] === '/tr/bekleme-listesi/cikis/' && row($pdo)['status'] === 'unsubscribed', 'Knopf (POST) meldet ab');
check(wl_handle(get('unsubscribe', ['t' => $unsubTok]), $cfg, $T0 + 13)['headers']['Location'] === '/tr/bekleme-listesi/cikis/', 'GET nach Abmeldung leitet direkt weiter');
// GET mit ungültigem oder abgelaufenem Token wie bisher
check(wl_handle(get('confirm', ['t' => 'kaputt']), $cfg, $T0)['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=invalid', 'GET ungültiger Token');
check(wl_handle(get('unsubscribe', ['t' => str_repeat('B', 43), 'lang' => 'en']), $cfg, $T0)['headers']['Location'] === '/waitlist/error/?r=invalid', 'GET unbekannter Abmeldetoken');
wl_handle(post(['email' => 'late@example.org'], ['ip' => '198.51.100.77']), $cfg, $T0);
$late = token_from($box[count($box) - 1]['body'], 'confirm');
check(wl_handle(get('confirm', ['t' => $late]), $cfg, $T0 + WL_TOKEN_TTL + 1)['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/?r=expired', 'GET abgelaufener Token');
// Ausgaben escaped
$page = wl_action_page('confirm', '"><script>', 'a"<b>');
check(strpos($page, '<script>') === false && strpos($page, 'a&quot;&lt;b&gt;') !== false && strpos($page, 'lang="de"') !== false, 'Knopf-Seite escaped Eingaben');

// 21. Schema legt sich selbst an, idempotent, und entspricht sql/001_waitlist.sql
[$pdo, $cfg, $box] = env();
check(body(wl_handle(get('count'), $cfg, $T0)) === ['confirmed' => 0, 'limit' => 100, 'remaining' => 100], 'count auf leerer DB legt Schema an');
wl_install_schema($pdo); wl_install_schema($pdo);
check((int)$pdo->query('SELECT COUNT(*) FROM waitlist_counter')->fetchColumn() === 1, 'Schema-Installation idempotent');
[$pdo2, $cfg2] = env();
check(body(wl_handle(post([]), $cfg2, $T0))['ok'] === true, 'Anmeldung auf leerer DB legt Schema an');
$sqlFile = (string)file_get_contents(dirname(__DIR__, 2) . '/sql/001_waitlist.sql');
$stmts = wl_mysql_statements();
check(count($stmts) === 8 && str_starts_with($stmts[2], 'INSERT IGNORE INTO waitlist_counter'), 'SQL-Datei: 7 Tabellen und Zähler-Zeile');
foreach ($stmts as $st) { check(strpos($st, '--') === false, 'keine Kommentare in Anweisungen'); }
foreach (['waitlist', 'waitlist_counter', 'waitlist_rate', 'waitlist_admin', 'waitlist_admin_reset', 'waitlist_mailing', 'waitlist_mailing_sent'] as $table) {
  preg_match('/CREATE TABLE IF NOT EXISTS ' . $table . ' \((.*?)\n\) ENGINE/s', $sqlFile, $mm);
  $mysqlCols = []; $mysqlUnique = [];
  foreach (explode("\n", $mm[1] ?? '') as $line) {
    if (preg_match('/^\s*(\w+)\s+(?:INT|TINYINT|BIGINT|VARCHAR|CHAR|ENUM|DATETIME|TEXT)\b/', $line, $c)) { $mysqlCols[] = $c[1]; }
    if (preg_match('/UNIQUE KEY \w+ \(([\w, ]+)\)/', $line, $u)) { $mysqlUnique[] = str_replace(' ', '', $u[1]); }
  }
  $liteCols = array_column($pdo->query("PRAGMA table_info($table)")->fetchAll(), 'name');
  check($mysqlCols !== [] && $mysqlCols === $liteCols, "Spalten {$table} gleich: " . implode(',', $mysqlCols) . ' / ' . implode(',', $liteCols));
  $liteUnique = [];
  foreach ($pdo->query("PRAGMA index_list($table)")->fetchAll() as $ix) {
    if ((int)$ix['unique'] === 1 && $ix['origin'] !== 'pk') { $liteUnique[] = implode(',', array_column($pdo->query("PRAGMA index_info('" . $ix['name'] . "')")->fetchAll(), 'name')); }
  }
  sort($mysqlUnique); sort($liteUnique);
  check($mysqlUnique === $liteUnique, "eindeutige Schlüssel {$table} gleich");
}
// Fehlende Tabelle mitten im Betrieb (z. B. gelöscht): wird neu angelegt, Anfrage einmal wiederholt
$pdo->exec('DROP TABLE waitlist_rate');
check(body(wl_handle(post(['email' => 'x@example.org']), $cfg, $T0))['ok'] === true, 'fehlende Tabelle wird nachgelegt');
$e = new PDOException('x'); $e->errorInfo = ['42S02', 1146, "Table 'db.waitlist' doesn't exist"];
check(wl_is_missing_table($e), 'MySQL 42S02 erkannt');
$e2 = new PDOException('x'); $e2->errorInfo = ['42S22', 1054, 'Unknown column'];
check(!wl_is_missing_table($e2), 'andere Fehler lösen keine Installation aus');

// 22. Interner Zugang: E-Mail und Passwort, Passwort vergessen
function forgot(PDO $pdo, array $cfg, string $email, string $ip, int $now): array|false|null {
  $mail = wla_forgot($pdo, $cfg, $email, $ip, $now);
  if (is_array($mail)) { wl_send_mail($cfg, ...$mail); }
  return $mail;
}
[$pdo, $cfg, $box] = env();
wl_install_schema($pdo);
$cfg['admin_password'] = 'altes-passwort-123';
$cfg['admin_to'] = 'Chef@Example.org';
check(wla_admin_email($cfg) === 'chef@example.org' && wla_admin_email(['admin_email' => 'a@b.de'] + $cfg) === 'a@b.de' && wla_admin_email([]) === 'kontakt@saldwell.com', 'Anmelde-Adresse: admin_email, admin_to, Standard');
check(wla_login_ok($cfg, ' CHEF@example.org ', 'altes-passwort-123') && !wla_login_ok($cfg, 'x@example.org', 'altes-passwort-123') && !wla_login_ok($cfg, 'chef@example.org', 'falsch-falsch-1'), 'Login braucht E-Mail und Passwort');
check(wla_stored($pdo) === null && wla_setup_state([], null) === 'missing' && wla_setup_state([], ['pass_hash' => 'x', 'changed_at' => '2026-01-01 00:00:00']) === 'ok', 'Gespeicherter Hash zählt als eingerichtet');
// falsche Adresse: neutrale Antwort, keine Mail
check(forgot($pdo, $cfg, 'fremd@example.org', '198.51.100.9', $T0) === null && count($box) === 0, 'Passwort vergessen: falsche Adresse ohne Mail');
check(is_array(forgot($pdo, $cfg, 'chef@example.org', '198.51.100.9', $T0)) && count($box) === 1 && $box[0]['to'] === 'chef@example.org', 'Passwort vergessen: Mail nur an Anmelde-Adresse');
preg_match('~\?reset=([A-Za-z0-9_-]{43})~', $box[0]['body'], $mm); $tok = $mm[1] ?? '';
check($tok !== '' && wla_reset_valid($pdo, $tok, $T0 + 60) && !wla_reset_valid($pdo, $tok, $T0 + WLA_RESET_TTL + 1), 'Link gilt 30 Minuten');
check((int)$pdo->query('SELECT COUNT(*) FROM waitlist_admin_reset WHERE token_hash = ' . $pdo->quote($tok))->fetchColumn() === 0, 'Token nur als Hash gespeichert');
check(wla_reset($pdo, $cfg, $tok, 'kurz', 'kurz', '198.51.100.9', $T0 + 60) !== '' && wla_reset($pdo, $cfg, $tok, 'neues-passwort-456', 'anderes-passwort-456', '198.51.100.9', $T0 + 60) !== '', 'Neues Passwort: Länge und Wiederholung geprüft');
check(wla_reset($pdo, $cfg, $tok, 'neues-passwort-456', 'neues-passwort-456', '198.51.100.9', $T0 + WLA_RESET_TTL + 5) === 'expired', 'Abgelaufener Link wird abgelehnt');
forgot($pdo, $cfg, 'chef@example.org', '198.51.100.9', $T0 + 100);
preg_match('~\?reset=([A-Za-z0-9_-]{43})~', $box[1]['body'], $mm); $tok2 = $mm[1] ?? '';
check(wla_reset_valid($pdo, $tok, $T0 + 120) && wla_reset_valid($pdo, $tok2, $T0 + 120), 'Mehrere Links gleichzeitig gültig (niemand kann deinen Link wegklicken)');
check(wla_reset($pdo, $cfg, $tok2, 'neues-passwort-456', 'neues-passwort-456', '198.51.100.9', $T0 + 200) === '', 'Neues Passwort gesetzt');
$stored = wla_stored($pdo);
check($stored !== null && str_starts_with((string)$stored['pass_hash'], '$') && strpos((string)$stored['pass_hash'], 'neues-passwort') === false, 'Passwort nur gehasht gespeichert');
check(wla_login_ok($cfg, 'chef@example.org', 'neues-passwort-456', $stored) && !wla_login_ok($cfg, 'chef@example.org', 'altes-passwort-123', $stored), 'Nach Reset gilt nur das neue Passwort');
check(wla_reset($pdo, $cfg, $tok2, 'drittes-passwort-789', 'drittes-passwort-789', '198.51.100.9', $T0 + 210) === 'expired' && !wla_reset_valid($pdo, $tok, $T0 + 210), 'Link nur einmal nutzbar, andere offene Links danach ungültig');
check(wla_changed_at($stored) === $T0 + 200, 'Änderungszeit für Sitzungsende');
// Drosselung
[$pdo, $cfg, $box] = env(); wl_install_schema($pdo); $cfg['admin_to'] = 'chef@example.org';
for ($i = 0; $i < WLA_FORGOT_PER_HOUR_IP; $i++) { forgot($pdo, $cfg, 'x@example.org', '198.51.100.20', $T0); }
check(forgot($pdo, $cfg, 'chef@example.org', '198.51.100.20', $T0 + 10) === false && count($box) === 0, 'Passwort vergessen gedrosselt je IP');
for ($i = 0; $i < 25; $i++) { forgot($pdo, $cfg, 'chef@example.org', '198.51.100.' . (30 + $i), $T0); }
check(count($box) === WLA_FORGOT_PER_HOUR_ALL, 'Höchstens 20 Reset-Mails pro Stunde insgesamt');
$html = wla_login_html('', '', 'ok');
check(strpos($html, 'name="email"') !== false && strpos($html, '?forgot=1') !== false, 'Login-Formular mit E-Mail und Passwort vergessen');

// 23. Einträge entfernen
[$pdo, $cfg, $box] = env();
wl_handle(post([]), $cfg, $T0);
wl_handle(cpost(['t' => token_from($box[0]['body'], 'confirm')]), $cfg, $T0 + 1);
check(body(wl_handle(get('count'), $cfg, $T0 + 2))['confirmed'] === 1, 'vor dem Entfernen 1 bestätigt');
check(wla_entry($pdo, 1)['email'] === 'anna@example.org' && wla_delete($pdo, 1) && wla_entry($pdo, 1) === null && !wla_delete($pdo, 1), 'Eintrag entfernt');
check(body(wl_handle(get('count'), $cfg, $T0 + 3))['confirmed'] === 0, 'Platz wieder frei');
check(strpos(wla_delete_html(['id' => 5, 'name' => '<b>X</b>', 'email' => 'x@example.org', 'status' => 'confirmed'], 'tok'), '&lt;b&gt;') !== false, 'Sicherheitsabfrage escaped');

// 24. Rundmail
[$pdo, $cfg, $box] = env();
wl_handle(post([]), $cfg, $T0);
wl_handle(cpost(['t' => token_from($box[0]['body'], 'confirm')]), $cfg, $T0 + 1);
wl_handle(post(['email' => 'bob@example.org', 'name' => 'Bob', 'lang' => 'en']), $cfg, $T0 + 2);
wl_handle(cpost(['t' => tok_for($box, 'bob@example.org', 'confirm')]), $cfg, $T0 + 3);
wl_handle(post(['email' => 'cem@example.org', 'name' => 'Cem']), $cfg, $T0 + 4); // nur angemeldet, nicht bestätigt
$cemToken = (string)tok_for($box, 'cem@example.org', 'confirm');
$box->exchangeArray([]);
[$sub, $bod, $err] = wla_mail_input("Neu\r\nBcc: x@y.z", "Hallo {name},\r\nes geht los.");
check($err === '' && $sub === 'Neu Bcc: x@y.z' && $bod === "Hallo {name},\nes geht los.", 'Betreff einzeilig, Zeilenumbrüche vereinheitlicht');
check(wla_mail_input('', 'x')[2] !== '' && wla_mail_input(str_repeat('a', 151), 'x')[2] !== '', 'Leerer oder zu langer Betreff abgelehnt');
check(count(wla_recipients($pdo)) === 2, 'Nur bestätigte Empfänger');
$id = wla_mailing_start($pdo, $sub, $bod, $T0 + 10);
check($id > 0 && wla_mailing_start($pdo, $sub, $bod, $T0 + 11) === $id && (int)$pdo->query('SELECT COUNT(*) FROM waitlist_mailing')->fetchColumn() === 1, 'Gleicher Inhalt ergibt keine zweite Rundmail');
$p = wla_mailing_batch($pdo, $cfg, $id, $T0 + 12, 1);
check($p === ['sent' => 1, 'open' => 1, 'stopped' => false] && count($box) === 1, 'Schwung 1');
$p = wla_mailing_batch($pdo, $cfg, $id, $T0 + 13);
check($p === ['sent' => 2, 'open' => 0, 'stopped' => false] && count($box) === 2, 'Schwung 2, fertig');
$p = wla_mailing_batch($pdo, $cfg, $id, $T0 + 14);
check(count($box) === 2 && $p['open'] === 0 && wla_mailing($pdo, $id)['finished_at'] !== null, 'Kein Doppelversand');
check($box[0]['to'] === 'anna@example.org' && str_starts_with($box[0]['body'], "Hallo Anna Beispiel,\nes geht los.") && strpos($box[0]['body'], 'Abmelden mit einem Klick') !== false, 'Name ersetzt, deutscher Fuß');
check(strpos($box[1]['body'], 'Unsubscribe with one click') !== false && in_array('List-Unsubscribe-Post: List-Unsubscribe=One-Click', $box[1]['headers'], true), 'Englischer Fuß und Abmelde-Kopfzeilen');
$ut = token_from($box[1]['body'], 'unsubscribe');
wl_handle(upost(['t' => (string)$ut]), $cfg, $T0 + 20);
check(row($pdo, 2)['status'] === 'unsubscribed', 'Abmeldelink aus der Rundmail funktioniert');
// Neuer Bestätigter bekommt beim Fortsetzen die Mail, Fehler werden gezählt
$box->exchangeArray([]);
wl_handle(cpost(['t' => $cemToken]), $cfg, $T0 + 21);
$box->exchangeArray([]); // Mail nach Bestätigung an Cem
$p = wla_mailing_batch($pdo, $cfg, $id, $T0 + 22);
check(count($box) === 0 && $p['open'] === 0, 'Alte Rundmail erreicht später Bestätigte nicht');
$cfg['mailer'] = fn() => false;
$id2 = wla_mailing_start($pdo, 'Zweite', 'Text', $T0 + 30);
$p = wla_mailing_batch($pdo, $cfg, $id2, $T0 + 31);
check($p === ['sent' => 0, 'open' => 2, 'stopped' => true], 'Mail-Dienst lehnt ab: Schwung hält an, nichts verloren');
$sentBox = new ArrayObject();
$cfg['mailer'] = function (string $to) use ($sentBox): bool { $sentBox[] = $to; return true; };
$p = wla_mailing_batch($pdo, $cfg, $id2, $T0 + 40);
check($p === ['sent' => 2, 'open' => 0, 'stopped' => false] && count($sentBox) === 2, 'Später fortgesetzt, alle erreicht');
// Hängengebliebener Versuch wird nach 10 Minuten neu versucht
$id3 = wla_mailing_start($pdo, 'Dritte', 'Text', $T0 + 50);
$pdo->prepare('INSERT INTO waitlist_mailing_sent (mailing_id, entry_id, sent_at, ok) VALUES (?, 1, ?, 0)')->execute([$id3, wl_ts($T0 + 51)]);
$p = wla_mailing_batch($pdo, $cfg, $id3, $T0 + 60);
check($p['open'] === 1 && $p['sent'] === 1, 'Laufender Versuch wird nicht doppelt gesendet');
$p = wla_mailing_batch($pdo, $cfg, $id3, $T0 + 51 + WLA_CLAIM_STALE + 1);
check($p['open'] === 0 && $p['sent'] === 2, 'Hängengebliebener Versuch nach 10 Minuten neu');
check(count(wla_mailings($pdo)) === 3, 'Verlauf der Rundmails');
wla_delete($pdo, 1);
check((int)$pdo->query('SELECT COUNT(*) FROM waitlist_mailing_sent WHERE entry_id = 1')->fetchColumn() === 0, 'Entfernen löscht auch das Versandprotokoll');
$html = wla_mail_preview_html('tok', 2, 'Betreff <i>', 'Text', "Text <script>", '', null);
check(strpos($html, '&lt;script&gt;') !== false && strpos($html, '<script>') === false && strpos($html, 'Jetzt an 2 Personen senden') !== false, 'Vorschau escaped');
check(strpos(wla_mail_preview_html('tok', 2, 'B', 'T', 'T', '', ['sent' => 1, 'open' => 1]), 'gibt es schon') !== false, 'Vorschau warnt bei schon gesendeter Rundmail');
check(strpos($h = wla_mail_preview_html('tok', 2, 'B', 'T', 'T', '', ['sent' => 2, 'open' => 0]), 'schon an alle') !== false && strpos($h, 'mail-start') === false, 'Fertige Rundmail ohne Senden-Knopf');

// 25. Drosselung je IP zählt nur gültige Versuche
[$pdo, $cfg, $box] = env();
wl_install_schema($pdo);
for ($i = 0; $i < 8; $i++) { wl_handle(post(['email' => 'kaputt' . $i]), $cfg, $T0 + $i); }
wl_handle(post(['consent' => '']), $cfg, $T0 + 9);
wl_handle(post(['name' => '']), $cfg, $T0 + 9);
check((int)$pdo->query('SELECT COUNT(*) FROM waitlist_rate')->fetchColumn() === 0, 'ungültige Eingaben zählen nicht');
for ($i = 0; $i < 5; $i++) { check(wl_handle(post(['email' => "ok{$i}@example.org"]), $cfg, $T0 + 10 + $i)['status'] === 200, "gültiger Versuch {$i} nach Tippfehlern erlaubt"); }
check(wl_handle(post(['email' => 'ok9@example.org']), $cfg, $T0 + 20)['status'] === 429, 'sechster gültiger Versuch gedrosselt');
check(wl_handle(post(['email' => 'kaputt']), $cfg, $T0 + 21)['status'] === 422, 'Tippfehler bekommt weiter die Feldmeldung');
// Honeypot bleibt still
$res = wl_handle(post(['website' => 'x']), $cfg, $T0 + 22);
check(body($res) === ['ok' => true, 'code' => 'pending'], 'Honeypot weiter still (pending)');

// 26. Bestätigungsmail erklärt den Knopf; Mail nach Bestätigung nur einmal und nur bei echter Bestätigung
[$pdo, $cfg, $box] = env();
wl_handle(post([]), $cfg, $T0);
check(strpos($box[0]['body'], 'Knopf „Eintrag bestätigen“') !== false, 'Bestätigungsmail nennt den Knopf');
$tok = token_from($box[0]['body'], 'confirm');
wl_handle(get('confirm', ['t' => $tok]), $cfg, $T0 + 1);
check(count($box) === 1, 'GET (Mail-Scanner) schickt keine Mail');
wl_handle(cpost(['t' => $tok]), $cfg, $T0 + 2);
check(count($box) === 2 && $box[1]['to'] === 'anna@example.org', 'nach Bestätigung eine Mail');
$w = $box[1];
check(strpos($w['body'], 'Hallo Anna Beispiel,') === 0 && strpos($w['body'], 'Platz 1 der Warteliste') !== false && strpos($w['body'], 'Platz 1 bis 100') !== false && strpos($w['body'], 'Wir melden uns') !== false, 'Inhalt: Platz, Gründerpreis, nächster Schritt');
check(token_from($w['body'], 'unsubscribe') === token_from($box[0]['body'], 'unsubscribe') && in_array('List-Unsubscribe-Post: List-Unsubscribe=One-Click', $w['headers'], true), 'Mail nach Bestätigung mit Abmeldelink');
check(!preg_match('/[\x{2013}\x{2014}]/u', $w['body'] . $w['subject']), 'keine Gedankenstriche');
wl_handle(cpost(['t' => $tok]), $cfg, $T0 + 3);
check(count($box) === 2, 'zweiter Klick: keine zweite Mail');
[, $en] = wl_mail_welcome($cfg, 'en', 101, str_repeat('A', 43));
check(strpos($en, 'number 101') !== false && strpos($en, 'already taken') !== false, 'Platz über 100: kein Gründerpreis versprochen');
[, $tr] = wl_mail_welcome($cfg, 'tr', 3, str_repeat('A', 43));
check(strpos($tr, '3. sıradasınız') !== false, 'türkische Mail');
// Mailfehler nach Bestätigung bricht die Bestätigung nicht ab
[$pdo, $cfg, $box] = env();
wl_handle(post([]), $cfg, $T0);
$tok = token_from($box[0]['body'], 'confirm');
$cfg['mailer'] = fn() => false;
$res = wl_handle(cpost(['t' => $tok]), $cfg, $T0 + 1);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/bestaetigt/?p=1' && row($pdo)['status'] === 'confirmed', 'Mailfehler nach Bestätigung: trotzdem bestätigt');

// 27. Deutsche Weiterleitungen direkt auf saldwell.de, EN/TR wie bisher
check(wl_page('de', 'confirmed') === 'https://saldwell.de/warteliste/bestaetigt/' && wl_page('en', 'error') === '/waitlist/error/' && wl_page('tr', 'check') === '/tr/bekleme-listesi/kontrol/', 'wl_page');
check(wl_page('xx', 'form') === 'https://saldwell.de/warteliste/', 'unbekannte Sprache: Deutsch');

// 28. Neuen Link anfordern (nur E-Mail)
function rpost(array $fields, array $over = []): array {
  return array_merge(['method' => 'POST', 'action' => 'resend', 'get' => [], 'post' => array_merge(['email' => 'anna@example.org', 'lang' => 'de', 'website' => ''], $fields),
    'ip' => '203.0.113.50', 'wants_json' => true, 'origin' => 'https://saldwell.de', 'referer' => ''], $over);
}
[$pdo, $cfg, $box] = env();
wl_handle(post(['plan' => 'pro', 'billing' => 'monthly', 'lang' => 'en']), $cfg, $T0);
$old = token_from($box[0]['body'], 'confirm');
check(wl_handle(cpost(['t' => $old]), $cfg, $T0 + WL_TOKEN_TTL + 5)['headers']['Location'] === '/waitlist/error/?r=expired', 'Link abgelaufen');
$res = wl_handle(rpost(['email' => ' Anna@Example.org ']), $cfg, $T0 + WL_TOKEN_TTL + 10);
check($res['status'] === 200 && body($res) === ['ok' => true, 'code' => 'resent'], 'neuer Link: neutrale Antwort');
check(count($box) === 2 && $box[1]['to'] === 'anna@example.org' && strpos($box[1]['subject'], 'confirm') !== false, 'neue Mail in der Sprache des Eintrags');
$new = token_from($box[1]['body'], 'confirm');
check($new !== null && $new !== $old && strpos($box[1]['body'], 'Hi Anna Beispiel,') === 0, 'neuer Token, Name übernommen');
$r = row($pdo);
check($r['plan'] === 'pro' && $r['billing'] === 'monthly' && $r['lang'] === 'en' && $r['status'] === 'pending', 'Plan, Zahlweise, Sprache bleiben');
check(wl_handle(cpost(['t' => $old, 'lang' => 'en']), $cfg, $T0 + WL_TOKEN_TTL + 20)['headers']['Location'] === '/waitlist/error/?r=invalid', 'alter Link ungültig');
check(wl_handle(cpost(['t' => $new]), $cfg, $T0 + WL_TOKEN_TTL + 20)['headers']['Location'] === '/waitlist/confirmed/?p=1', 'neuer Link bestätigt');
// unbekannte Adresse: gleiche Antwort, keine Mail, kein Eintrag
$box->exchangeArray([]);
$a = wl_handle(rpost(['email' => 'niemand@example.org'], ['ip' => '203.0.113.51']), $cfg, $T0 + WL_TOKEN_TTL + 30);
check(body($a) === ['ok' => true, 'code' => 'resent'] && count($box) === 0 && (int)$pdo->query('SELECT COUNT(*) FROM waitlist')->fetchColumn() === 1, 'unbekannte Adresse: gleiche Antwort, nichts gesendet');
// bestätigte Adresse: Info-Mail statt Link, gleiche Antwort
$b = wl_handle(rpost([], ['ip' => '203.0.113.51']), $cfg, $T0 + WL_TOKEN_TTL + 31);
check(body($b) === body($a) && count($box) === 1 && token_from($box[0]['body'], 'confirm') === null && token_from($box[0]['body'], 'unsubscribe') !== null, 'bestätigte Adresse: Info-Mail, gleiche Antwort');
// ohne JavaScript: identische Weiterleitung für bekannt und unbekannt
$a = wl_handle(rpost(['email' => 'niemand2@example.org'], ['ip' => '203.0.113.52', 'wants_json' => false]), $cfg, $T0 + WL_TOKEN_TTL + 32);
$b = wl_handle(rpost(['lang' => 'de'], ['ip' => '203.0.113.52', 'wants_json' => false]), $cfg, $T0 + WL_TOKEN_TTL + 33);
check($a['status'] === 303 && $a['headers'] === $b['headers'] && $a['headers']['Location'] === 'https://saldwell.de/warteliste/pruefen/#neuer-link', 'ohne JS: gleiche Weiterleitung auf pruefen/#neuer-link');
// Fehler ohne JavaScript: zurück zur Fehlerseite
$res = wl_handle(rpost(['email' => 'kaputt'], ['wants_json' => false]), $cfg, $T0);
check($res['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/#fehler-email', 'ohne JS: Tippfehler zurück zur Fehlerseite');
$res = wl_handle(rpost(['lang' => 'tr'], ['wants_json' => false, 'origin' => 'https://evil.example']), $cfg, $T0);
check($res['status'] === 303 && $res['headers']['Location'] === '/tr/bekleme-listesi/hata/#fehler-err', 'ohne JS: fremde Herkunft');
check(wl_handle(['method' => 'GET', 'action' => 'resend'] + get('resend'), $cfg, $T0)['headers']['Location'] === 'https://saldwell.de/warteliste/fehler/#fehler-err', 'GET resend abgelehnt');
// Honeypot still, gleiche Drosselregeln
$box->exchangeArray([]);
check(body(wl_handle(rpost(['website' => 'x']), $cfg, $T0))['code'] === 'resent' && count($box) === 0, 'Honeypot: still');
[$pdo, $cfg, $box] = env();
wl_handle(post([]), $cfg, $T0);
for ($i = 0; $i < 2; $i++) { check(body(wl_handle(rpost([], ['ip' => "198.51.100.{$i}"]), $cfg, $T0 + 1 + $i))['code'] === 'resent', "neuer Link {$i}"); }
check(count($box) === 3, 'Anmeldung plus zwei neue Links: drei Mails');
$res = wl_handle(rpost([], ['ip' => '198.51.100.7']), $cfg, $T0 + 5);
check(body($res) === ['ok' => true, 'code' => 'recent'] && count($box) === 3, 'vierte Mail am Tag: keine Mail, Hinweis "schon gesendet"');
$res = wl_handle(rpost(['email' => 'zzz@example.org'], ['ip' => '198.51.100.7']), $cfg, $T0 + 5);
for ($i = 0; $i < 3; $i++) { wl_handle(rpost(['email' => 'zzz@example.org'], ['ip' => '198.51.100.7']), $cfg, $T0 + 6); }
check(body(wl_handle(rpost(['email' => 'zzz@example.org'], ['ip' => '198.51.100.8']), $cfg, $T0 + 7))['code'] === 'recent', 'auch unbekannte Adresse wird je Adresse gezählt (verrät nichts)');
for ($i = 0; $i < 5; $i++) { wl_handle(rpost(['email' => "r{$i}@example.org"], ['ip' => '198.51.100.20']), $cfg, $T0 + 10); }
check(wl_handle(rpost(['email' => 'r9@example.org'], ['ip' => '198.51.100.20']), $cfg, $T0 + 11)['status'] === 429, 'neuer Link: 5 pro Stunde und IP');
check(wl_handle(rpost(['email' => 'kaputt'], ['ip' => '198.51.100.21']), $cfg, $T0 + 11)['status'] === 422 && (int)$pdo->query("SELECT COUNT(*) FROM waitlist_rate")->fetchColumn() > 0, 'neuer Link: Tippfehler 422');

// 29. Entfernen mit Info-Mail (optional)
$e = ['id' => 3, 'name' => 'Cem', 'email' => 'cem@example.org', 'status' => 'confirmed', 'lang' => 'tr'];
[$to, $subj, $txt] = wla_delete_mail($e);
check($to === 'cem@example.org' && strpos($txt, 'Merhaba Cem,') === 0 && strpos($txt, 'kontakt@saldwell.com') !== false && str_ends_with($txt, "Saldwell by Surhay.Design\n"), 'Lösch-Mail in der Sprache des Eintrags, mit Signatur');
[, , $txt] = wla_delete_mail(['email' => 'a@example.org', 'name' => null, 'lang' => 'de']);
check(strpos($txt, 'Hallo,') === 0 && strpos($txt, 'Ihren Eintrag') !== false && !preg_match('/[\x{2013}\x{2014}]/u', $txt), 'Lösch-Mail DE, gesiezt, ohne Gedankenstriche');
check(wla_delete_mail(['email' => null, 'lang' => 'de']) === null, 'abgemeldeter Eintrag: keine Mail');
$h = wla_delete_html($e, 'tok');
check(strpos($h, 'name="notify" value="1"') !== false && strpos($h, 'checked') === false, 'Haken "Person per Mail informieren", Standard aus');
check(strpos(wla_delete_html(['id' => 4, 'name' => null, 'email' => null, 'status' => 'unsubscribed'], 'tok'), 'notify') === false, 'ohne Adresse kein Haken');

// 30. Rundmail: Hinweis zum Fortsetzen, Link bei unfertigen Rundmails
$h = wla_mail_send_html('tok', ['id' => 7, 'subject' => 'S'], ['sent' => 1, 'open' => 3]);
check(strpos($h, 'data-mail-resume') !== false && strpos($h, 'intern.js?v=4') !== false, 'Versandseite: Hinweis zum Fortsetzen');
check(strpos(wla_mail_send_html('tok', ['id' => 7, 'subject' => 'S'], ['sent' => 4, 'open' => 0]), 'data-mail-resume') === false, 'fertig: kein Hinweis');
$h = wla_mail_form_html('tok', 2, '', '', '', [['id' => 7, 'subject' => 'S', 'created_at' => '2026-12-01 10:00:00', 'finished_at' => null, 'sent' => 1], ['id' => 8, 'subject' => 'T', 'created_at' => '2026-12-01 10:00:00', 'finished_at' => '2026-12-01 11:00:00', 'sent' => 2]]);
check(strpos($h, '?send=7">Weiter senden') !== false && strpos($h, '?send=8') === false, 'Verlauf: Weiter senden nur bei unfertigen');

echo $failures === 0 ? "OK: {$passes} Prüfungen bestanden\n" : "{$failures} Fehler, {$passes} bestanden\n";
exit($failures === 0 ? 0 : 1);
