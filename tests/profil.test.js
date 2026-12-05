import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KONTO_ZIELE, WARTELISTE, PROFIL_TEXTE, statischeKopie, kontoWege } from '../web/js/profil.js';

const docMit = (bruecke) => ({ querySelector: (sel) => (bruecke && sel.includes('cloud-bruecke') ? {} : null) });

test('statischeKopie: unter /app/ immer, sonst nur ohne Cloud-Brücke', () => {
  assert.equal(statischeKopie(docMit(false), '/app/'), true);
  assert.equal(statischeKopie(docMit(true), '/app/index.html'), true);
  assert.equal(statischeKopie(docMit(false), '/'), true);
  assert.equal(statischeKopie(docMit(true), '/'), false);
});

test('Konto-Wege: Ziele an einer Stelle, statisch zur Warteliste', () => {
  assert.deepEqual(kontoWege(true), { art: 'bald', warteliste: '/de/warteliste/' });
  assert.equal(WARTELISTE, '/de/warteliste/');
  assert.deepEqual(kontoWege(false), { art: 'konto', registrieren: KONTO_ZIELE.registrieren, anmelden: KONTO_ZIELE.anmelden });
  assert.ok(Object.isFrozen(KONTO_ZIELE));
  for (const t of Object.values(PROFIL_TEXTE)) assert.doesNotMatch(t, /[\u2013\u2014]/);
});

test('Profil im HTML: Knopf rechts außen nach Ordner und Zahnrad, Symbol aus dem Sprite, Fenster mit Texten', () => {
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const aktionen = html.slice(html.indexOf('<div class="topbar-actions">'), html.indexOf('</header>'));
  assert.deepEqual([...aktionen.matchAll(/<button[^>]*id="([\w-]+)"/g)].map((m) => m[1]), ['open-archive', 'open-settings', 'profil-knopf']);
  assert.match(aktionen, /id="profil-knopf"[^>]*aria-haspopup="dialog"[^>]*><svg class="icon"><use href="#i-user"\/>/);
  assert.match(html, /<symbol id="i-user" viewBox="0 0 24 24">/);
  const fenster = html.slice(html.indexOf('<dialog id="profil"'), html.indexOf('</dialog>', html.indexOf('<dialog id="profil"')));
  assert.match(fenster, /class="modal blatt profil-fenster"/);
  for (const text of ['Dein Konto', 'Mit einem kostenlosen Konto sind deine Rechnungen auf jedem Gerät da.', 'Konto erstellen', 'Anmelden', 'Ohne Konto bleiben deine Daten in diesem Browser.']) {
    assert.ok(fenster.includes(text), text);
  }
  assert.doesNotMatch(fenster, /\son[a-z]+=|\sstyle=|[\u2013\u2014]/);
  assert.match(html, /<link rel="modulepreload" href="js\/profil\.js\?v=\d+">/);
});
