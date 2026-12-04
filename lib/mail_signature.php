<?php
// Gemeinsame E-Mail-Signatur für alle Mails von Saldwell (Warteliste, Kontaktformular).
// Angaben wie im Impressum. Die letzte Zeile ist immer „Saldwell by Surhay.Design“ (Surhay-Vorgabe, 04.12.2026).
declare(strict_types=1);

if (!function_exists('saldwell_signature_text')) {
  /** Text-Signatur, beginnt mit dem üblichen Trenner "-- " (RFC 3676), damit Mailprogramme sie erkennen. */
  function saldwell_signature_text(string $lang = 'de'): string {
    $l = [
      'de' => ['Telefon', 'E-Mail', 'Web', 'USt-IdNr.', 'Deutschland'],
      'en' => ['Phone', 'Email', 'Web', 'VAT ID', 'Germany'],
      'tr' => ['Telefon', 'E-posta', 'Web', 'KDV No. (AB)', 'Almanya'],
    ][$lang] ?? ['Telefon', 'E-Mail', 'Web', 'USt-IdNr.', 'Deutschland'];
    return "-- \n"
      . "Saldwell\n"
      . "Hüseyin Surhay Yilmaz - Surhay\n"
      . "Kolonnenstraße 8, 10827 Berlin, {$l[4]}\n"
      . "{$l[0]}: +49 152 51780665\n"
      . "{$l[1]}: kontakt@saldwell.com\n"
      . "{$l[2]}: https://saldwell.com\n"
      . "{$l[3]}: DE460132065\n"
      . "\n"
      . "Saldwell by Surhay.Design\n";
  }
}
