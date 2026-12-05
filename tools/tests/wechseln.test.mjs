// Statische Prüfungen der Wechseln-Seite (DE, EN, TR). Aufruf: node --test tools/tests/wechseln.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p) => readFileSync(root + p, 'utf8');
const pages = {
  de: { file: 'de/wechseln/index.html', url: 'https://saldwell.de/wechseln/', pricing: '/de/preise/' },
  en: { file: 'switch/index.html', url: 'https://saldwell.com/switch/', pricing: '/pricing/' },
  tr: { file: 'tr/gecis/index.html', url: 'https://saldwell.com/tr/gecis/', pricing: '/tr/fiyatlar/' },
};

for (const [lang, p] of Object.entries(pages)) {
  const html = read(p.file);
  test(`${lang}: Grundgerüst, Sprache, Canonical, hreflang`, () => {
    assert.match(html, new RegExp(`<html lang="${lang}">`));
    assert.ok(html.includes(`<link rel="canonical" href="${p.url}">`));
    for (const u of Object.values(pages)) assert.ok(html.includes(`href="${u.url}"`), u.url);
    assert.ok(html.includes('hreflang="x-default" href="https://saldwell.com/switch/"'));
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    assert.ok(html.includes('/css/pages/wechseln.css?v='));
    assert.ok(html.includes(`href="${p.pricing}"`));
    assert.ok(html.includes(`href="https://app.saldwell.com/konto/registrieren.html?lang=${lang}&amp;von=wechseln"`), 'Registrierung mit Sprache der Seite');
    assert.ok(html.includes(`href="https://app.saldwell.com/konto/anmelden.html?lang=${lang}"`), 'Anmelden-Link für bestehende Konten');
  });
  test(`${lang}: CSP-tauglich (keine Inline-Styles, keine Inline-Skripte, nichts von außen)`, () => {
    assert.doesNotMatch(html, /style=|<style|\son[a-z]+=/i);
    const scripts = [...html.matchAll(/<script([^>]*)>/g)].map((m) => m[1]);
    for (const s of scripts) assert.ok(/src="\/js\//.test(s) || /type="application\/ld\+json"/.test(s), s);
    assert.doesNotMatch(html, /<(link|script|img)[^>]+(src|href)="https?:\/\/(?!(app\.)?saldwell\.(com|de))/);
  });
  test(`${lang}: keine Gedankenstriche`, () => {
    // Der Bindestrich im Firmennamen „Hüseyin Surhay Yilmaz - Surhay“ gehört zum Namen
    const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replaceAll('Hüseyin Surhay Yilmaz - Surhay', '');
    assert.doesNotMatch(text, /[–—]| - /);
  });
  test(`${lang}: externe Quellen mit rel="nofollow noopener"`, () => {
    const ext = [...html.matchAll(/<a href="(https?:\/\/[^"]+)"([^>]*)>/g)].filter((m) => !/^https:\/\/(app\.)?saldwell\.(com|de)/.test(m[1]));
    for (const m of ext) assert.match(m[2], /rel="nofollow noopener"/, m[1]);
  });
  test(`${lang}: JSON-LD HowTo und FAQPage passen zur Seite`, () => {
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1]));
    const howto = blocks.find((b) => b['@type'] === 'HowTo');
    const faq = blocks.find((b) => b['@type'] === 'FAQPage');
    assert.equal(howto.step.length, 3);
    const summaries = [...html.matchAll(/<summary>([^<]+)<\/summary>/g)].map((m) => m[1]);
    assert.deepEqual(faq.mainEntity.map((q) => q.name), summaries);
    assert.ok(summaries.length >= 3 && summaries.length <= 8);
  });
}

for (const [lang, p] of Object.entries(pages)) {
  const html = read(p.file);
  test(`${lang}: Kunden-Import per CSV, Wechsler-Knöpfe mit Sprache und Herkunft`, () => {
    // Hero und Abschluss führen mit ?lang= und &von=wechseln in die Konto-App
    const reg = `https://app.saldwell.com/konto/registrieren.html?lang=${lang}&amp;von=wechseln`;
    assert.equal(html.split(`href="${reg}"`).length - 1, 2);
    // Kein „kommt bald“/„gibt es noch nicht“ mehr beim Import, CSV und Kunden-importieren-Seite genannt
    assert.doesNotMatch(html, /Kunden-Import kommt bald|gibt es noch nicht|Customer import is coming soon|not available yet|Müşteri aktarımı yakında|henüz yok/);
    assert.ok(html.includes('Kunden importieren'));
    assert.match(html, /CSV/);
  });
}

test('CSS nutzt nur Tokens (keine festen Farben)', () => {
  const css = read('css/pages/wechseln.css');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(/i);
});
