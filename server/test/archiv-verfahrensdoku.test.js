// Tests für die Muster-Verfahrensdokumentation (statisches HTML, drei Sprachen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verfahrensdokuHtml, verfahrensdokuDateiname, escapeHtml } from '../archiv/verfahrensdoku.js';

const STAND = new Date('2026-12-04T10:00:00Z');
const FIRMA = { name: 'Muster GmbH', strasse: 'Hauptstraße 1', plz: '10115', ort: 'Berlin', land: 'DE', ustId: 'DE123456789', steuernummer: '12/345/67890' };
const SPRACHEN = ['de', 'en', 'tr'];
const PLATZHALTER = { de: '[bitte ergänzen]', en: '[please complete]', tr: '[lütfen doldurun]' };
const SCHUTZ = { de: 'Sperre in der Datenbank (Trigger)', en: 'lock in the database (triggers)', tr: 'veritabanında bir kilit (tetikleyici' };

/** Sichtbarer Text ohne Tags (für Prüfungen auf Zeichen im Ausgabetext). */
const nurText = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');

test('alle drei Sprachen erzeugen ein vollständiges HTML-Dokument', () => {
  for (const lang of SPRACHEN) {
    const html = verfahrensdokuHtml({ firma: FIRMA, lang, stand: STAND });
    assert.match(html, /^<!DOCTYPE html>\n<html lang="(de|en|tr)">/);
    assert.ok(html.includes(`<html lang="${lang}">`));
    assert.match(html, /<style>[\s\S]*@media print[\s\S]*<\/style>/);
    assert.match(html, /size: A4/);
    assert.ok(html.trimEnd().endsWith('</html>'));
    assert.ok(html.includes('Muster GmbH'));
  }
});

test('kein Skript, keine Event-Handler, keine externen Ressourcen', () => {
  for (const lang of SPRACHEN) {
    for (const schutzAktiv of [true, false]) {
      const html = verfahrensdokuHtml({ firma: FIRMA, lang, stand: STAND, schutzAktiv });
      assert.doesNotMatch(html, /<script/i);
      assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
      assert.doesNotMatch(html, /<(link|img)\b[^>]*(src|href)\s*=\s*["']?\s*(https?:)?\/\//i);
      assert.doesNotMatch(html, /<link\b/i);
      assert.doesNotMatch(html, /@import|url\(/i);
    }
  }
});

test('eingesetzte Werte werden escaped', () => {
  const boese = `<b>Böse & Co "GmbH" 'x'</b><script>alert(1)</script>`;
  for (const lang of SPRACHEN) {
    const html = verfahrensdokuHtml({ firma: { name: boese, strasse: '<img src=x onerror=alert(1)>', ort: 'A&B' }, lang, stand: STAND });
    assert.ok(!html.includes('<b>Böse'));
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('<img'));
    assert.ok(html.includes('&lt;b&gt;Böse &amp; Co &quot;GmbH&quot; &#39;x&#39;&lt;/b&gt;'));
    assert.ok(html.includes('A&amp;B'));
  }
  assert.equal(escapeHtml(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
});

test('keine Gedankenstriche im Ausgabetext', () => {
  for (const lang of SPRACHEN) {
    for (const schutzAktiv of [true, false]) {
      const html = verfahrensdokuHtml({ firma: FIRMA, lang, stand: STAND, schutzAktiv });
      assert.ok(!/[–—]/.test(html), `Gedankenstrich in ${lang}`);
      assert.ok(!/[–—]/.test(nurText(html)));
    }
  }
});

test('Platzhalter bei fehlenden Feldern', () => {
  for (const lang of SPRACHEN) {
    const ph = PLATZHALTER[lang];
    const voll = verfahrensdokuHtml({ firma: FIRMA, lang, stand: STAND });
    const teil = verfahrensdokuHtml({ firma: { name: 'Nur Name' }, lang, stand: STAND });
    const ohne = verfahrensdokuHtml({ lang, stand: STAND });
    // Firmentabelle: im vollständigen Fall kein Platzhalter in der Tabelle
    const tabelle = (html) => html.match(/<table class="firma">[\s\S]*?<\/table>/)[0];
    assert.ok(!tabelle(voll).includes(ph));
    // Straße, Ort, Land, USt-IdNr., Steuernummer fehlen: 5 Platzhalter
    assert.equal(tabelle(teil).split(ph).length - 1, 5);
    assert.ok(tabelle(teil).includes('Nur Name'));
    // ohne Firma: auch der Name ist Platzhalter
    assert.equal(tabelle(ohne).split(ph).length - 1, 6);
    // Lücken zum Selbstausfüllen sind markiert
    assert.ok((voll.match(/class="luecke"/g) ?? []).length >= 8);
  }
});

test('Satz zur Datenbank-Sperre nur bei schutzAktiv', () => {
  for (const lang of SPRACHEN) {
    const an = verfahrensdokuHtml({ firma: FIRMA, lang, stand: STAND, schutzAktiv: true });
    const aus = verfahrensdokuHtml({ firma: FIRMA, lang, stand: STAND, schutzAktiv: false });
    const standard = verfahrensdokuHtml({ firma: FIRMA, lang, stand: STAND });
    assert.ok(an.toLowerCase().includes(SCHUTZ[lang].toLowerCase()), lang);
    assert.ok(!aus.toLowerCase().includes(SCHUTZ[lang].toLowerCase()), lang);
    assert.ok(!/trigger|tetikleyici/i.test(aus), lang);
    assert.equal(standard, aus);
  }
});

test('unbekannte Sprache fällt auf Deutsch zurück', () => {
  const xx = verfahrensdokuHtml({ firma: FIRMA, lang: 'xx', stand: STAND });
  const de = verfahrensdokuHtml({ firma: FIRMA, lang: 'de', stand: STAND });
  assert.equal(xx, de);
  assert.ok(xx.includes('<html lang="de">'));
  assert.equal(verfahrensdokuDateiname('xx'), 'verfahrensdokumentation.html');
});

test('Aufbewahrung 8 Jahre, Hinweise und Stand', () => {
  const erwartet = {
    de: ['8 Jahre', 'keine Steuerberatung', 'Steuerberater', '4. Dezember 2026', 'Version 1.0', '§ 14b', '§ 147', 'Frankfurt', 'nicht zertifiziert'],
    en: ['8 years', 'not tax advice', 'tax adviser', '4 December 2026', 'version 1.0', '14b', '147', 'Frankfurt', 'not certified'],
    tr: ['8 yıl', 'Vergi danışmanlığı', 'vergi danışmanına', '4 Aralık 2026', 'sürüm 1.0', '§ 14b', '§ 147', 'Frankfurt', 'sertifikalı değildir'],
  };
  for (const lang of SPRACHEN) {
    const html = verfahrensdokuHtml({ firma: FIRMA, lang, stand: STAND });
    for (const teil of erwartet[lang]) assert.ok(html.includes(teil), `${lang}: ${teil}`);
  }
});

test('Dateinamen je Sprache', () => {
  assert.equal(verfahrensdokuDateiname('de'), 'verfahrensdokumentation.html');
  assert.equal(verfahrensdokuDateiname('en'), 'procedural-documentation.html');
  assert.equal(verfahrensdokuDateiname('tr'), 'usul-belgesi.html');
  assert.equal(verfahrensdokuDateiname(), 'verfahrensdokumentation.html');
});

test('ungültiges Datum fällt auf heute zurück, ohne Fehler', () => {
  const html = verfahrensdokuHtml({ firma: FIRMA, stand: new Date('kaputt') });
  assert.ok(html.includes('Stand: '));
  assert.ok(!html.includes('Invalid'));
});
