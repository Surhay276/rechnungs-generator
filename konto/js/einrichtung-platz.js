// Hält beim Seitenaufbau der Übersicht den Platz der Karte "Einrichtung" frei (konto/index.html).
// Bewusst ein kleines, klassisches Skript direkt hinter <section id="einrichtung">: es läuft, bevor
// der Rest der Seite gezeichnet wird. War die Karte zuletzt aus (Merker von einrichtung-karte.js),
// bleibt der Bereich zu; sonst steht der Platzhalter in echter Größe, und später springt nichts.
(function () {
  var platz = document.getElementById('einrichtung');
  if (!platz) return;
  var aus = false;
  try { aus = localStorage.getItem('saldwell:einrichtung:aus') === '1'; } catch (e) { /* ohne Speicher: Platz zeigen */ }
  platz.hidden = aus;
}());
