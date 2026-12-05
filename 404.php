<?php
// Fehlerseite je Sprache (ErrorDocument 404 in .htaccess): /tr/... Türkisch, saldwell.de und /de/... Deutsch, sonst Englisch.
declare(strict_types=1);

$uri = (string)($_SERVER['REDIRECT_URL'] ?? $_SERVER['REQUEST_URI'] ?? '/');
$host = strtolower((string)($_SERVER['HTTP_HOST'] ?? ''));
if (preg_match('#^/tr(/|$)#', $uri)) {
  $file = 'tr/404.html';
} elseif (preg_match('#^(www\.)?saldwell\.de$#', $host) || preg_match('#^/de(/|$)#', $uri)) {
  $file = 'de/404.html';
} else {
  $file = '404.html';
}
http_response_code(404);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
readfile(__DIR__ . '/' . $file);
