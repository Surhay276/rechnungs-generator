/**
 * Umzugsseite: Vorab-Prüfung im <head>, klassisches Skript (kein Modul, kein defer), damit es
 * vor dem ersten Bild läuft. Liegen in diesem Browser keine Saldwell-Daten, geht es sofort zur
 * Registrierung (location.replace, also ohne Eintrag in der Historie). Liegen Daten da, bleibt die
 * Seite verdeckt, bis umzug.js sie aufgebaut hat (Klasse u-pruefen, siehe umzug.css).
 *
 * Die Regel ist dieselbe wie hatDaten(leseStand(...)) in umzug-logik.js. Ein Modul kann dieses
 * Skript nicht importieren, deshalb gleicht tests/umzug.test.js beide Fassungen gegeneinander ab.
 * Ohne JavaScript oder bei gesperrtem Speicher passiert hier nichts: die neutrale Seite bleibt sichtbar.
 */
(function () {
  'use strict';

  // Wie STORE_KEY in shared/speicher-schluessel.js (der Test prüft das)
  var STORE_KEY = 'rechnungen:v3';

  function istObjekt(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function gefuellt(x) { return String(x == null ? '' : x).trim() !== ''; }

  function istLeererEntwurf(inv) {
    if (inv.status === 'erstellt') return false;
    if (gefuellt(inv.customer && inv.customer.name)) return false;
    var posten = Array.isArray(inv.items) ? inv.items : [];
    for (var i = 0; i < posten.length; i++) {
      var it = posten[i];
      if (gefuellt(it && it.description) || gefuellt(it && it.unitPrice)) return false;
    }
    return true;
  }

  function hatDaten(roh) {
    if (typeof roh !== 'string' || !roh) return false;
    var stand;
    try { stand = JSON.parse(roh); } catch (e) { return false; }
    if (!istObjekt(stand) || !istObjekt(stand.settings) || !Array.isArray(stand.invoices)) return false;
    if (gefuellt(stand.settings.company && stand.settings.company.name)) return true;
    var kunden = Array.isArray(stand.customers) ? stand.customers : [];
    for (var k = 0; k < kunden.length; k++) if (istObjekt(kunden[k]) && gefuellt(kunden[k].name)) return true;
    for (var r = 0; r < stand.invoices.length; r++) {
      if (istObjekt(stand.invoices[r]) && !istLeererEntwurf(stand.invoices[r])) return true;
    }
    return false;
  }

  /** Wie spracheAus in umzug-logik.js: ?lang= dieser Seite, sonst Sprache des Browsers, sonst de. */
  function spracheAus(suche, browser) {
    var sprachen = ['de', 'en', 'tr'];
    var m = /[?&]lang=([^&#]*)/.exec(String(suche == null ? '' : suche));
    var wunsch = m ? decodeURIComponent(m[1]).slice(0, 2).toLowerCase() : '';
    if (sprachen.indexOf(wunsch) >= 0) return wunsch;
    var b = String(browser == null ? '' : browser).slice(0, 2).toLowerCase();
    return sprachen.indexOf(b) >= 0 ? b : 'de';
  }

  /** Wie registrierenUrl in umzug-logik.js; null bei falsch gebauter Seite. */
  function registrierenUrl(roh, sprache) {
    var url;
    try { url = new URL(String(roh == null ? '' : roh).trim()); } catch (e) { return null; }
    var lokal = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && lokal)) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.origin + url.pathname.replace(/\/+$/, '') + '/konto/registrieren.html?lang=' + sprache + '&von=umzug';
  }

  // Vom Konto zum Übergeben geöffnet (?an=konto): immer stehen bleiben, umzug.js übernimmt
  var suche = (window.location && window.location.search) || '';
  if (/[?&]an=konto(?:&|$)/.test(suche)) return;

  var meta = document.querySelector('meta[name="saldwell-app-url"]');
  var nav = window.navigator;
  var ziel = registrierenUrl(meta && meta.content, spracheAus(suche, nav && nav.language));
  if (!ziel) return;

  var roh;
  try { roh = window.localStorage.getItem(STORE_KEY); } catch (e) { return; }

  document.documentElement.classList.add('u-pruefen');
  if (!hatDaten(roh)) location.replace(ziel);
})();
