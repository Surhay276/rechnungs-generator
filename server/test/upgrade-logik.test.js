// Ruhige Upgrade-Hinweise (konto/js/upgrade-logik.js) und ihre Einbindung (upgrade-ui.js, navigation.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  tarifVon, monatAus, tarifKarte, pausiert, pauseAus, ruhigeSeite, upgradeZeigen, sperreTexte,
  PREISE_URL, PAUSE_TAGE, PAUSE_SCHLUESSEL,
} from '../../konto/js/upgrade-logik.js';

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const TAG = 864e5;
const JETZT = Date.UTC(2026, 11, 5, 12);

test('Tarif und Monat', () => {
  assert.equal(tarifVon('free'), 'free');
  assert.equal(tarifVon('pro'), 'pro');
  assert.equal(tarifVon('gold'), null);
  assert.equal(tarifVon(undefined), null);
  assert.equal(tarifVon('toString'), null);
  assert.equal(monatAus('2026-12'), 'Dezember');
  assert.equal(monatAus('2026-13'), '');
  assert.equal(monatAus(null), '');
});

test('Free: Nutzung als Satz, Balken und ein Link „Upgrade“ zur Preisseite', () => {
  const k = tarifKarte({ plan: 'free', erstellt: 2, grenze: 3, monat: '2026-12' });
  assert.equal(k.tarifName, 'Free');
  assert.equal(k.zeile, '2 von 3 Sicherungen im Dezember');
  assert.equal(k.kurz, '2 von 3 diesen Monat', 'knapp für die Seitenleiste');
  assert.equal(k.prozent, 67);
  assert.equal(k.voll, false);
  assert.deepEqual(k.upgrade, { ziel: 'plus', text: 'Plus ansehen', ton: 'normal', href: `${PREISE_URL}?plan=plus` });
  const voll = tarifKarte({ plan: 'free', erstellt: 5, grenze: 3, monat: '2026-01' });
  assert.equal(voll.prozent, 100);
  assert.equal(voll.voll, true);
  assert.equal(voll.zeile, '5 von 3 Sicherungen im Januar');
});

test('Plus sieht dezent Pro, Pro und Steuerberatung sehen nichts', () => {
  const plus = tarifKarte({ plan: 'plus', erstellt: 1200, grenze: 200 });
  assert.equal(plus.zeile, '1.200 von 200 Sicherungen diesen Monat');
  assert.deepEqual(plus.upgrade, { ziel: 'pro', text: 'Pro ansehen', ton: 'dezent', href: `${PREISE_URL}?plan=pro` });
  assert.equal(tarifKarte({ plan: 'pro', erstellt: 1, grenze: 800 }).upgrade, null);
  assert.equal(tarifKarte({ plan: 'free', erstellt: 1, grenze: 3 }, { rolle: 'accountant' }).upgrade, null);
  // Unbekannt oder leer: wie Free mit dessen Grenze, nie kaputt
  const leer = tarifKarte();
  assert.equal(leer.tarif, 'free');
  assert.equal(leer.zeile, '0 von 3 Sicherungen diesen Monat');
});

test('Wegklicken gilt 14 Tage, kaputte oder künftige Werte zählen nicht', () => {
  assert.equal(PAUSE_TAGE, 14);
  assert.equal(PAUSE_SCHLUESSEL, 'saldwell:upgrade:aus');
  assert.equal(pausiert(null, JETZT), false);
  assert.equal(pausiert('kaputt', JETZT), false);
  assert.equal(pausiert(String(JETZT - TAG), JETZT), true);
  assert.equal(pausiert(String(JETZT - 13.9 * TAG), JETZT), true);
  assert.equal(pausiert(String(JETZT - 14 * TAG), JETZT), false);
  assert.equal(pausiert(String(JETZT + TAG), JETZT), false);
  assert.equal(pauseAus('-3'), null);
});

test('Höchstens ein Hinweis pro Bildschirm, nie im Editor oder beim Senden', () => {
  const free = tarifKarte({ plan: 'free', erstellt: 2, grenze: 3 });
  const pro = tarifKarte({ plan: 'pro', erstellt: 2, grenze: 800 });
  assert.equal(upgradeZeigen({ karte: free, pfad: '/konto/rechnungen.html', jetzt: JETZT }), true);
  assert.equal(upgradeZeigen({ karte: pro, pfad: '/konto/rechnungen.html', jetzt: JETZT }), false);
  assert.equal(upgradeZeigen({ karte: null, pfad: '/konto/', jetzt: JETZT }), false);
  assert.equal(upgradeZeigen({ karte: free, pfad: '/konto/rechnungen.html', sperreSichtbar: true, jetzt: JETZT }), false);
  // Kein Wegklicken mehr (Surhay 05.12.): ein alter Pausen-Merker zählt nicht
  assert.equal(upgradeZeigen({ karte: free, pfad: '/konto/kunden.html', pause: String(JETZT - TAG), jetzt: JETZT }), true);
  assert.equal(upgradeZeigen({ karte: free, pfad: '/konto/', jetzt: JETZT }), true);
  for (const pfad of ['/', '/konto/senden.html', '/konto/senden.html?r=1', '/konto/cloud.html']) {
    assert.equal(ruhigeSeite(pfad), true, pfad);
    assert.equal(upgradeZeigen({ karte: free, pfad, jetzt: JETZT }), false, pfad);
  }
  assert.equal(ruhigeSeite('/konto/team.html'), false);
});

test('Gesperrte Funktion: Chip und Knopf nach Zieltarif', () => {
  assert.deepEqual(sperreTexte('Pro ansehen'), { ziel: 'pro', chip: 'Pro', knopf: 'Pro ansehen' });
  assert.deepEqual(sperreTexte('Plus ansehen', 'Das geht mit Saldwell Plus.'), { ziel: 'plus', chip: 'Plus', knopf: 'Plus ansehen' });
  assert.deepEqual(sperreTexte('', 'Team gibt es mit Saldwell Pro.'), { ziel: 'pro', chip: 'Pro', knopf: 'Pro ansehen' });
  assert.equal(sperreTexte().ziel, 'plus');
  // „Produkt“ ist kein Tarif
  assert.equal(sperreTexte('Produkte').ziel, 'plus');
});

test('Einbindung: keine Pop-ups, kein Countdown, Ausgabe nur per textContent, Lucide aus ikonen.js', () => {
  const ui = lies('konto/js/upgrade-ui.js');
  const logik = lies('konto/js/upgrade-logik.js');
  const nav = lies('konto/js/navigation.js');
  for (const text of [ui, logik]) {
    assert.doesNotMatch(text, /innerHTML|insertAdjacentHTML|showModal\(|alert\(|setInterval\(/);
    assert.doesNotMatch(text, /[–—]/);
    assert.doesNotMatch(text, /\?v=/);
    assert.doesNotMatch(text, /\d+,\d{2}\s*€/, 'keine Preise im Code, nur Link zur Preisseite');
  }
  assert.match(ui, /from '\.\/ikonen\.js'/);
  // Tarif-Hinweis bleibt immer: kein X zum Wegklicken
  assert.doesNotMatch(ui, /ausblenden|k-tarif-zu|-zu`/);
  assert.match(ui, /target: '_blank', rel: 'noopener'/);
  assert.match(nav, /from '\.\/upgrade-ui\.js'/);
  assert.match(nav, /ladeMitCache\('\/api\/nutzung'/);
  assert.match(nav, /starteUpgradeHinweise\(\)/);
  const css = lies('konto/css/navigation.css');
  for (const klasse of ['.k-tarif-karte', '.k-tarif-chip', '.r-plan.k-sperre', '.k-nav-blatt-tarif']) {
    assert.ok(css.includes(klasse), klasse);
  }
});
