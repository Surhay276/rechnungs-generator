<?php
// Interne Übersicht der Warteliste (/intern/warteliste/): Login, Tabelle, CSV-Export.
// Reine Logik ohne Ausgabe, damit sie sich testen lässt (tools/tests/waitlist.test.php).
// Zugang: in saldwell-config.php 'admin_password' (mind. 12 Zeichen) oder 'admin_pass_hash' (password_hash).
declare(strict_types=1);

require_once __DIR__ . '/waitlist.php';

const WLA_LOGIN_PER_HOUR = 10;
const WLA_SESSION_TTL = 8 * 3600;

/** Ist ein Zugang eingerichtet? */
function wla_configured(array $cfg): bool {
  return wla_setup_state($cfg) === 'ok';
}

/** 'ok', 'short' (Passwort eingetragen, aber unter 12 Zeichen) oder 'missing'. */
function wla_setup_state(array $cfg): string {
  if (!empty($cfg['admin_pass_hash'])) { return 'ok'; }
  $pw = (string)($cfg['admin_password'] ?? '');
  if ($pw === '') { return 'missing'; }
  return strlen($pw) >= 12 ? 'ok' : 'short';
}

function wla_password_ok(array $cfg, string $given): bool {
  if ($given === '') { return false; }
  if (!empty($cfg['admin_pass_hash'])) { return password_verify($given, (string)$cfg['admin_pass_hash']); }
  $pw = (string)($cfg['admin_password'] ?? '');
  return strlen($pw) >= 12 && hash_equals($pw, $given);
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
function wla_page(string $title, string $main): string {
  $t = wl_e($title);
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
  <link rel="stylesheet" href="/css/site.css?v=20">
  <link rel="stylesheet" href="/css/pages/intern.css?v=1">
  <script src="/js/theme.js?v=11"></script>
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

function wla_login_html(string $csrf, string $error, string $state): string {
  if ($state !== 'ok') {
    // Bewusst ohne Datei- oder Schlüsselnamen (öffentlich erreichbar). Anleitung: Kopf dieser Datei.
    $msg = $state === 'short'
      ? 'Das eingetragene Passwort ist zu kurz. Es braucht mindestens 12 Zeichen.'
      : 'Der Zugang ist noch nicht eingerichtet.';
    $main = '<h1>Warteliste intern</h1><p class="lead">' . $msg . '</p>';
    return wla_page('Warteliste', $main);
  }
  $err = $error !== '' ? '<p class="form-status err" role="alert">' . wl_e($error) . '</p>' : '';
  $c = wl_e($csrf);
  $main = <<<HTML
      <div class="wla-login">
        <h1>Warteliste intern</h1>
        <form class="contact-form" method="post" action="/intern/warteliste/">
          <input type="hidden" name="csrf" value="{$c}">
          <input type="hidden" name="do" value="login">
          <div class="field"><label for="wla-pw">Passwort</label><input id="wla-pw" name="password" type="password" autocomplete="current-password" required></div>
          <button class="btn btn-primary" type="submit">Anmelden</button>
          {$err}
        </form>
      </div>
HTML;
  return wla_page('Anmelden', $main);
}

function wla_list_html(array $rows, string $csrf): string {
  $s = wla_stats($rows);
  $rank = wla_ranks($rows);
  $c = wl_e($csrf);
  $trs = '';
  foreach ($rows as $r) {
    $st = (string)$r['status'];
    $trs .= '<tr class="wla-' . wl_e($st) . '">'
      . '<td data-label="Platz">' . (isset($rank[(int)$r['id']]) ? (string)$rank[(int)$r['id']] : '') . '</td>'
      . '<td data-label="Name">' . wl_e((string)($r['name'] ?? '')) . '</td>'
      . '<td data-label="E-Mail">' . ($r['email'] ? '<a href="mailto:' . wl_e((string)$r['email']) . '">' . wl_e((string)$r['email']) . '</a>' : '') . '</td>'
      . '<td data-label="Plan">' . wl_e(WL_PLAN_DE[$r['plan']] ?? (string)$r['plan']) . '</td>'
      . '<td data-label="Zahlweise">' . wl_e(WL_BILLING_DE[(string)$r['billing']] ?? '') . '</td>'
      . '<td data-label="Sprache">' . wl_e(strtoupper((string)$r['lang'])) . '</td>'
      . '<td data-label="Status"><span class="wla-badge">' . wl_e(WLA_STATUS[$st] ?? $st) . '</span></td>'
      . '<td data-label="Eingetragen">' . wl_e(wla_time($r['created_at'])) . '</td>'
      . '<td data-label="Bestätigt">' . wl_e(wla_time($r['confirmed_at'])) . '</td>'
      . "</tr>\n";
  }
  if ($trs === '') { $trs = '<tr><td colspan="9">Noch keine Einträge.</td></tr>'; }
  $free = max(0, WL_LIMIT - $s['confirmed']);
  $main = <<<HTML
      <div class="wla-head">
        <h1>Warteliste</h1>
        <div class="wla-actions">
          <a class="btn btn-primary btn-sm" href="/intern/warteliste/?export=csv">Als CSV herunterladen</a>
          <form method="post" action="/intern/warteliste/"><input type="hidden" name="csrf" value="{$c}"><input type="hidden" name="do" value="logout"><button class="btn btn-ghost btn-sm" type="submit">Abmelden</button></form>
        </div>
      </div>
      <ul class="wla-stats">
        <li><strong>{$s['confirmed']}</strong> bestätigt</li>
        <li><strong>{$s['pending']}</strong> warten auf Klick</li>
        <li><strong>{$free}</strong> Gründerplätze frei</li>
        <li><strong>{$s['plus']}</strong> Plus, <strong>{$s['pro']}</strong> Pro, <strong>{$s['unsure']}</strong> unsicher</li>
      </ul>
      <div class="wla-table-wrap">
        <table class="wla-table">
          <thead><tr><th>Platz</th><th>Name</th><th>E-Mail</th><th>Plan</th><th>Zahlweise</th><th>Sprache</th><th>Status</th><th>Eingetragen</th><th>Bestätigt</th></tr></thead>
          <tbody>
{$trs}
          </tbody>
        </table>
      </div>
      <p class="wla-hint">Unbestätigte Einträge löschen sich nach 7 Tagen von selbst. Bei Abmeldung werden Name und E-Mail sofort gelöscht.</p>
HTML;
  return wla_page('Warteliste', $main);
}
