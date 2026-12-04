<?php
// Tests für lib/waitlist.php mit SQLite im Speicher und abgefangenem Mailversand.
// Aufruf: php tools/tests/waitlist.test.php   (Exit-Code 0 = alles grün)
declare(strict_types=1);

require dirname(__DIR__, 2) . '/lib/waitlist.php';

$failures = 0;
$passes = 0;
function check(bool $cond, string $msg): void {
  global $failures, $passes;
  if ($cond) { $passes++; return; }
  $failures++;
  fwrite(STDERR, "FEHLER: {$msg}\n");
}

function sqlite_schema(PDO $pdo): void {
  // Entspricht sql/001_waitlist.sql, ENUM als CHECK, da SQLite keine ENUMs kennt.
  $pdo->exec("CREATE TABLE waitlist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email VARCHAR(254) NULL UNIQUE,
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
  )");
  $pdo->exec('CREATE TABLE waitlist_counter (id INTEGER PRIMARY KEY, last_position INTEGER NOT NULL DEFAULT 0)');
  $pdo->exec('INSERT INTO waitlist_counter (id, last_position) VALUES (1, 0)');
  $pdo->exec('CREATE TABLE waitlist_rate (id INTEGER PRIMARY KEY AUTOINCREMENT, bucket CHAR(64) NOT NULL, created_at DATETIME NOT NULL)');
}

/** Frische Umgebung: DB, Konfiguration, Postfach. */
function env(): array {
  $pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
  sqlite_schema($pdo);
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
    'post' => array_merge(['email' => 'Anna@Example.org', 'plan' => 'plus', 'billing' => 'yearly', 'consent' => '1', 'lang' => 'de', 'website' => ''], $fields),
    'ip' => '203.0.113.7', 'wants_json' => true, 'origin' => 'https://saldwell.com', 'referer' => '',
  ], $over);
}

function get(string $action, array $q = []): array {
  return ['method' => 'GET', 'action' => $action, 'get' => $q, 'post' => [], 'ip' => '203.0.113.7', 'wants_json' => false, 'origin' => '', 'referer' => ''];
}

function body(array $res): array { return json_decode($res['body'], true) ?? []; }

function token_from(string $mailBody, string $action): ?string {
  return preg_match('~/warteliste\.php\?action=' . $action . '&t=([A-Za-z0-9_-]{43})~', $mailBody, $m) ? $m[1] : null;
}

function row(PDO $pdo, int $id = 1): array {
  $st = $pdo->prepare('SELECT * FROM waitlist WHERE id = ?');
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
check(strpos($mail['body'], 'ignoriere diese Mail') !== false && strpos($mail['body'], '7 Tage') !== false, 'Hinweistexte in der Mail');
check(strpos($mail['subject'], 'bestätige') !== false, 'deutscher Betreff');
check(in_array('List-Unsubscribe-Post: List-Unsubscribe=One-Click', $mail['headers'], true), 'List-Unsubscribe-Header');
check($r['token_hash'] === hash('sha256', (string)$token) && strpos(json_encode($r), (string)$token) === false, 'nur Hash des Tokens gespeichert');
check(!preg_match('/[\x{2013}\x{2014}]/u', $mail['body'] . $mail['subject']), 'keine Gedankenstriche in der Mail');

// 2. Bestätigung: confirmed, Position 1, Weiterleitung mit p=1
$res = wl_handle(get('confirm', ['t' => $token, 'lang' => 'de']), $cfg, $T0 + 60);
check($res['status'] === 303 && $res['headers']['Location'] === '/de/warteliste/bestaetigt/?p=1', 'confirm leitet auf bestaetigt/?p=1 weiter: ' . ($res['headers']['Location'] ?? ''));
$r = row($pdo);
check($r['status'] === 'confirmed' && (int)$r['position'] === 1 && $r['confirmed_at'] !== null, 'confirmed mit Position 1');

// 3. Zweiter Klick: idempotent
$res = wl_handle(get('confirm', ['t' => $token]), $cfg, $T0 + 120);
check($res['headers']['Location'] === '/de/warteliste/bestaetigt/?p=1', 'zweiter Klick gleiche Seite');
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
check($a['headers']['Location'] === '/de/warteliste/pruefen/', 'ohne JS auf pruefen/');

// 6. Abgelaufener Token
[$pdo, $cfg, $box] = env();
wl_handle(post(['lang' => 'en']), $cfg, $T0);
$tok = token_from($box[0]['body'], 'confirm');
check(strpos($box[0]['subject'], 'confirm') !== false, 'englische Mail');
$res = wl_handle(get('confirm', ['t' => $tok]), $cfg, $T0 + WL_TOKEN_TTL + 1);
check($res['headers']['Location'] === '/waitlist/error/?r=expired', 'abgelaufen leitet auf EN-Fehlerseite: ' . $res['headers']['Location']);
check(row($pdo)['status'] === 'pending', 'abgelaufen bleibt pending');
// Aufräumen löscht ihn bei der nächsten Anmeldung
wl_handle(post(['email' => 'other@example.org'], ['ip' => '198.51.100.9']), $cfg, $T0 + WL_TOKEN_TTL + 5);
check(row($pdo) === [], 'abgelaufener pending-Eintrag aufgeräumt');

// 7. Ungültiger Token
$res = wl_handle(get('confirm', ['t' => 'abc', 'lang' => 'tr']), $cfg, $T0);
check($res['headers']['Location'] === '/tr/bekleme-listesi/hata/?r=invalid', 'kaputter Token, TR-Fehlerseite');
$res = wl_handle(get('confirm', ['t' => str_repeat('A', 43)]), $cfg, $T0);
check($res['headers']['Location'] === '/de/warteliste/fehler/?r=invalid', 'unbekannter Token');

// 8. Erneute Anmeldung einer pending-Adresse: neuer Token, alter ungültig
[$pdo, $cfg, $box] = env();
wl_handle(post([]), $cfg, $T0);
wl_handle(post(['plan' => 'pro', 'billing' => 'monthly']), $cfg, $T0 + 10);
$old = token_from($box[0]['body'], 'confirm');
$new = token_from($box[1]['body'], 'confirm');
check($old !== $new && token_from($box[0]['body'], 'unsubscribe') === token_from($box[1]['body'], 'unsubscribe'), 'neuer Bestätigungstoken, gleicher Abmeldelink');
check(row($pdo)['plan'] === 'pro' && row($pdo)['billing'] === 'monthly', 'pending: Plan aktualisiert');
check(wl_handle(get('confirm', ['t' => $old]), $cfg, $T0 + 20)['headers']['Location'] === '/de/warteliste/fehler/?r=invalid', 'alter Token ungültig');
check(wl_handle(get('confirm', ['t' => $new]), $cfg, $T0 + 20)['headers']['Location'] === '/de/warteliste/bestaetigt/?p=1', 'neuer Token gültig');

// 9. Abmeldung: anonymisiert, idempotent, Zähler sinkt, Nachrücken
$u1 = token_from($box[1]['body'], 'unsubscribe');
wl_handle(post(['email' => 'b@example.org'], ['ip' => '198.51.100.2']), $cfg, $T0 + 30);
$t2 = token_from($box[2]['body'], 'confirm');
check(wl_handle(get('confirm', ['t' => $t2]), $cfg, $T0 + 40)['headers']['Location'] === '/de/warteliste/bestaetigt/?p=2', 'zweite Person Platz 2');
$res = wl_handle(get('unsubscribe', ['t' => $u1]), $cfg, $T0 + 50);
check($res['headers']['Location'] === '/de/warteliste/abgemeldet/', 'Abmeldung leitet auf abgemeldet/');
$r = row($pdo, 1);
check($r['status'] === 'unsubscribed' && $r['email'] === null && $r['token_hash'] === null && $r['ip_hash'] === null && $r['unsubscribed_at'] !== null, 'E-Mail, Token, IP-Hash gelöscht');
check(wl_handle(get('unsubscribe', ['t' => $u1]), $cfg, $T0 + 60)['headers']['Location'] === '/de/warteliste/abgemeldet/', 'zweite Abmeldung idempotent');
check(body(wl_handle(get('count'), $cfg, $T0))['confirmed'] === 1, 'count nach Abmeldung 1');
check(wl_handle(get('confirm', ['t' => $t2]), $cfg, $T0 + 70)['headers']['Location'] === '/de/warteliste/bestaetigt/?p=1', 'zweite Person rückt auf Platz 1');
check(wl_handle(get('confirm', ['t' => $new]), $cfg, $T0 + 70)['headers']['Location'] === '/de/warteliste/fehler/?r=invalid', 'Bestätigungslink nach Abmeldung ungültig');
// One-Click-Abmeldung per POST (RFC 8058)
$u2 = token_from($box[2]['body'], 'unsubscribe');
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
check($res['status'] === 303 && $res['headers']['Location'] === '/de/warteliste/#fehler-consent', 'ohne JS: zurück mit Fehleranker');
$res = wl_handle(post(['plan' => 'unsure', 'billing' => ''], ['ip' => '10.0.0.5']), $cfg, $T0);
check(body($res)['ok'] === true && row($pdo)['billing'] === null && row($pdo)['plan'] === 'unsure', 'noch unsicher ohne Abrechnung ok');
check(count($box) === 1, 'nur gültige Anmeldung bekam Mail');

// 12. Methode, Herkunft (CSRF)
$res = wl_handle(get('subscribe'), $cfg, $T0);
check($res['status'] === 303 && $res['headers']['Location'] === '/de/warteliste/#fehler-method', 'GET subscribe abgelehnt');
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
  check(body($res) === ['ok' => true, 'code' => 'pending'], "gleiche Adresse Versuch {$i}: gleiche Antwort");
}
check(count($box) === 3, 'höchstens 3 Mails pro Adresse und Tag (gesendet: ' . count($box) . ')');
check((int)$pdo->query("SELECT COUNT(*) FROM waitlist_rate WHERE bucket LIKE '%203.0%'")->fetchColumn() === 0, 'Drosseltabelle ohne Klartext-IP');

// 14. Position über 100: Weiterleitung ohne p
[$pdo, $cfg, $box] = env();
$pdo->exec('UPDATE waitlist_counter SET last_position = 100');
for ($i = 1; $i <= 100; $i++) {
  $pdo->prepare("INSERT INTO waitlist (email, plan, lang, status, created_at, consent_text_version, position, confirmed_at) VALUES (?, 'plus', 'de', 'confirmed', '2026-12-01 00:00:00', 'x', ?, '2026-12-01 00:00:00')")->execute(["f{$i}@example.org", $i]);
}
check(body(wl_handle(get('count'), $cfg, $T0)) === ['confirmed' => 100, 'limit' => 100, 'remaining' => 0], 'count bei 100: remaining 0');
wl_handle(post(['email' => 'late@example.org']), $cfg, $T0);
$res = wl_handle(get('confirm', ['t' => token_from($box[0]['body'], 'confirm')]), $cfg, $T0 + 5);
check($res['headers']['Location'] === '/de/warteliste/bestaetigt/', 'Platz 101 ohne Positionsangabe');
check(body(wl_handle(get('count'), $cfg, $T0))['remaining'] === 0, 'remaining nie negativ');

// 15. Admin-Info bei Bestätigung (ohne E-Mail-Adresse der Person)
[$pdo, $cfg, $box] = env();
$cfg['admin_to'] = 'admin@example.org';
wl_handle(post([]), $cfg, $T0);
wl_handle(get('confirm', ['t' => token_from($box[0]['body'], 'confirm')]), $cfg, $T0 + 5);
check(count($box) === 2 && $box[1]['to'] === 'admin@example.org' && strpos($box[1]['body'], 'anna@') === false, 'Admin-Info ohne Personendaten');

// 16. Mailfehler wird gemeldet, DB-Fehler ergibt 503 ohne Details
[$pdo, $cfg, $box] = env();
$cfg['mailer'] = fn() => false;
$res = wl_handle(post([]), $cfg, $T0);
check($res['status'] === 500 && body($res)['code'] === 'send', 'Mailfehler: 500 send');
$broken = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$cfgB = ['pdo' => $broken, 'secret' => str_repeat('k', 64), 'cleanup_probability' => 0];
ini_set('error_log', '/dev/null');
$res = wl_handle(get('count'), $cfgB, $T0);
check($res['status'] === 503 && body($res) === ['ok' => false, 'code' => 'unavailable'], 'count bei DB-Fehler 503');
$res = wl_handle(post([]), $cfgB, $T0);
check($res['status'] === 503 && strpos($res['body'], 'no such table') === false, 'subscribe bei DB-Fehler 503 ohne Details');
$res = wl_handle(get('confirm', ['t' => str_repeat('A', 43)]), $cfgB, $T0);
check($res['headers']['Location'] === '/de/warteliste/fehler/?r=server', 'confirm bei DB-Fehler auf Fehlerseite');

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
$res = wl_handle(get('confirm', ['t' => ['x'], 'lang' => ['en']]), $cfg, $T0);
check($res['headers']['Location'] === '/de/warteliste/fehler/?r=invalid', 'Array als Token abgelehnt');

// 19. GET ohne Aktion leitet aufs Formular
check(wl_handle(get('', ['lang' => 'en']), $cfg, $T0)['headers']['Location'] === '/waitlist/', 'ohne Aktion zum Formular');

echo $failures === 0 ? "OK: {$passes} Prüfungen bestanden\n" : "{$failures} Fehler, {$passes} bestanden\n";
exit($failures === 0 ? 0 : 1);
