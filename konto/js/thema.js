// Hell oder dunkel wie in der Gratis-App: gleicher Schlüssel in localStorage ('rechnungen:theme',
// siehe web/js/boot.js). 'dark' = dunkel, alles andere = hell. Fehlt der Schlüssel, bleibt es hell wie die App.
// Klassisches Skript (kein Modul), synchron im <head> vor den Stylesheets, damit nichts aufblitzt.
// Knöpfe mit [data-thema-knopf] schalten um und schreiben denselben Schlüssel (auch später eingefügte Knöpfe).
(function () {
  'use strict';
  var SCHLUESSEL = 'rechnungen:theme';
  var FARBE = { light: '#FFFFFF', dark: '#16171A' };
  var wurzel = document.documentElement;

  function lies() {
    try { return localStorage.getItem(SCHLUESSEL) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
  }

  function knoepfeAktualisieren(modus) {
    var text = modus === 'dark' ? 'Helles Design einschalten' : 'Dunkles Design einschalten';
    var knoepfe = document.querySelectorAll('[data-thema-knopf]');
    for (var i = 0; i < knoepfe.length; i++) {
      knoepfe[i].setAttribute('aria-label', text);
      knoepfe[i].setAttribute('title', text);
    }
  }

  function setze(modus) {
    wurzel.setAttribute('data-theme', modus);
    // Browserleiste passend färben (beide theme-color-Einträge, egal welches System-Schema)
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', FARBE[modus]);
    knoepfeAktualisieren(modus);
  }

  setze(lies());

  // Andere Tabs (App oder Konto) ändern den Modus: sofort übernehmen
  window.addEventListener('storage', function (ev) {
    if (ev.key === SCHLUESSEL || ev.key === null) setze(lies());
  });

  // Ein Klick-Lauscher für alle Knöpfe, auch für später eingefügte (z. B. im Blatt „Mehr“ der Navigation)
  document.addEventListener('click', function (ev) {
    var ziel = ev.target && ev.target.closest ? ev.target.closest('[data-thema-knopf]') : null;
    if (!ziel) return;
    var neu = wurzel.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(SCHLUESSEL, neu); } catch (e) { /* privat: nur für diese Seite */ }
    setze(neu);
  });

  // Seitenwechsel (View Transition) nur, wenn die Navigation der neuen Seite schon steht. Ist sie noch leer
  // (Browser ohne blocking="render", etwa Safari), wechselt die Seite ohne Überblenden: sonst blendet sie
  // erst in den Platzhalter und springt danach noch einmal (Ruckeln, 05.12.).
  // Klassisches Skript im <head>, damit der Lauscher vor dem ersten Bild steht.
  window.addEventListener('pagereveal', function (ev) {
    var uebergang = ev.viewTransition;
    var nav = document.getElementById('k-nav');
    if (uebergang && nav && !nav.firstElementChild) uebergang.skipTransition();
  });

  function verbinde() {
    knoepfeAktualisieren(lies());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', verbinde, { once: true });
  else verbinde();
})();
