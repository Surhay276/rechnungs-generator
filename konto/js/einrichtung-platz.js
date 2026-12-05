// Hält beim Seitenaufbau der Übersicht den Platz der Karte "Einrichtung" frei (konto/index.html).
// Bewusst ein kleines, klassisches Skript direkt hinter <section id="einrichtung">: es läuft, bevor
// der Rest der Seite gezeichnet wird. War die Karte zuletzt aus (Merker von einrichtung-karte.js),
// bleibt der Bereich zu. Nur wenn sie auf diesem Gerät zuletzt sichtbar war, steht der Platzhalter in echter Größe.
// Unbekannt (neues Gerät) heißt kein Platzhalter: die meisten Konten sind fertig eingerichtet, sonst springt die Seite.
(function () {
  var platz = document.getElementById('einrichtung');
  if (!platz) return;
  var sichtbar = false;
  try { sichtbar = localStorage.getItem('saldwell:einrichtung:aus') === '0'; } catch (e) { /* ohne Speicher: kein Platzhalter */ }
  platz.hidden = !sichtbar;
}());
