// Läuft im <head> der Übersicht (konto/index.html), bevor etwas gezeichnet wird: ausgeblendete Bereiche
// (Merker von ansicht.js, Liste wie ansicht-logik.js PER_CSS) kommen als <html data-d-aus="kacheln backup">
// an, dashboard.css lässt sie weg. So springt beim Laden nichts. Bewusst ein kleines, klassisches Skript.
(function () {
  var erlaubt = ['kacheln', 'schritte', 'backup', 'rechnungen'];
  var aus = [];
  try {
    aus = String(localStorage.getItem('saldwell:ansicht:aus') || '').split(/\s+/)
      .filter(function (k) { return erlaubt.indexOf(k) >= 0; });
  } catch (e) { /* ohne Speicher: alles zeigen */ }
  if (aus.length) document.documentElement.setAttribute('data-d-aus', aus.join(' '));
}());
