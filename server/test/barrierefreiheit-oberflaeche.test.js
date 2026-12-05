// Barrierefreiheit (WCAG 2.1 AA, EN 301 549): statische Prüfungen für Gratis-App und Konto-Dialoge.
// Bericht: docs/recht/barrierefreiheitserklaerung-entwurf.md (Entwurf) und Prüfbericht im Projektordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const lies = (...teile) => readFileSync(join(REPO_ROOT, ...teile), 'utf8');
const index = lies('web', 'index.html');
const stil = lies('web', 'css', 'style.css');
const app = lies('web', 'js', 'app.js');
const modul = lies('web', 'js', 'barrierefrei.js');

test('App: Sprache Deutsch, Sprunglink als erstes fokussierbares Element, Ziel vorhanden', () => {
  assert.match(index, /<html lang="de">/);
  const body = index.slice(index.indexOf('<body>'));
  const erster = body.match(/<(a|button|input|select|textarea)\b[^>]*>/)[0];
  assert.match(erster, /id="sprunglink"/);
  assert.match(erster, /href="#inhalt"/);
  assert.match(index, /<main [^>]*id="inhalt"/);
  assert.match(body, />Zum Inhalt</);
});

test('App: Startseite hat Hauptbereich und genau eine h1, Unterüberschriften h2', () => {
  assert.match(index, /<section id="start"[^>]*role="main"/);
  assert.match(index, /<h1 id="start-titel" tabindex="-1">/);
  assert.match(index, /<h2 id="start-schritte-titel">/);
  assert.match(index, /<h2 id="start-letzte-titel">/);
  assert.doesNotMatch(index, /<h3 id="start-/);
  assert.match(stil, /\.start-kopf h1 \{/);
});

test('App: Name des Zurück-Knopfs enthält den sichtbaren Text (WCAG 2.5.3)', () => {
  assert.match(index, /id="open-start"[^>]*aria-label="Zurück zur Übersicht"[^>]*>.*<span class="zurueck-text">Übersicht<\/span>/);
});

test('App: Modul barrierefrei.js wird geladen und schreibt nur über textContent', () => {
  assert.match(app, /import '\.\/barrierefrei\.js\?v=\d+';/);
  assert.match(index, /<link rel="modulepreload" href="js\/barrierefrei\.js\?v=\d+">/);
  assert.doesNotMatch(modul, /innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(modul, /aria-live/);
});

test('App: Fokusring mit Primärfarbe, auch für Knöpfe mit eigenem Schatten', () => {
  assert.match(stil, /:root:root \{ --ring: 0 0 0 2px var\(--surface\), 0 0 0 4px var\(--primary\); \}/);
  assert.match(stil, /\.btn:focus-visible, \.tab:focus-visible[^{]*\{ box-shadow: var\(--ring\); \}/);
});

test('App: Schalter aus mit 3 : 1, Abstand zu festen Leisten', () => {
  assert.match(stil, /\.switch-track \{ background: #878F9F; \}/);
  assert.match(stil, /\[data-theme="dark"\] \.switch-track \{ background: #6B6C74; \}/);
  assert.match(stil, /html \{ scroll-padding-top: calc\(var\(--header-h, 65px\) \+ 16px\); scroll-padding-bottom: 96px; \}/);
  assert.match(stil, /\.scroller \{ scroll-padding-top: 80px;/);
});

test('App: weiches Scrollen nur ohne „Bewegung reduzieren“', () => {
  for (const datei of ['settings-panel.js', 'app.js']) {
    const quelle = lies('web', 'js', datei);
    for (const m of quelle.matchAll(/scrollIntoView\(\{[^}]*\}/g)) {
      if (/smooth/.test(m[0])) assert.match(m[0], /prefersReducedMotion\(\)/, `${datei}: ${m[0]}`);
    }
  }
});

test('Konto: Seiten mit Dialogen laden dialog-fokus.js', () => {
  for (const seite of ['rechnungen.html', 'angebote.html', 'serien.html', 'team.html', 'einstellungen.html']) {
    assert.match(lies('konto', seite), /<script type="module" src="\/konto\/js\/dialog-fokus\.js"><\/script>/, seite);
  }
  const quelle = lies('konto', 'js', 'dialog-fokus.js');
  assert.doesNotMatch(quelle, /innerHTML|insertAdjacentHTML/);
  assert.match(quelle, /addEventListener\('close'[\s\S]*, true\);/);
});

test('Konto: Fehler und Einheiten sind mit den Feldern verknüpft', () => {
  const rechnungen = lies('konto', 'rechnungen.html');
  assert.match(rechnungen, /id="zahlung-datum"[^>]*aria-describedby="zahlung-fehler"/);
  assert.match(rechnungen, /id="zahlung-fehler"/);
  // Erinnerungen und Mahnungen (Einstellungen): die Einheit steht im Label selbst
  const einstellungen = lies('konto', 'einstellungen.html');
  for (const feld of ['er-erste', 'er-abstand', 'er-max', 'me-ziel']) assert.match(einstellungen, new RegExp(`for="${feld}"`), feld);
  assert.match(lies('konto', 'team.html'), /id="einladen-email"[^>]*aria-describedby="einladen-fehler"/);
});

test('Konto: Platzhalter voll deckend, Fokus nicht unter Tab-Leiste, ruhiges Scrollen im Export', () => {
  const css = lies('konto', 'css', 'konto.css');
  assert.match(css, /\.k-eingabe::placeholder \{ color: var\(--text-3\); opacity: 1; \}/);
  assert.match(css, /html:has\(\.k-seite--nav\) \{ scroll-padding-bottom:/);
  assert.doesNotMatch(lies('konto', 'js', 'export.js'), /behavior: 'smooth'/);
});

test('Texte der neuen Teile ohne Gedankenstriche', () => {
  for (const quelle of [modul, lies('konto', 'js', 'dialog-fokus.js')]) assert.doesNotMatch(quelle, /[–—]/);
});
