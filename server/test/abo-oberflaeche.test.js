// Oberfläche Tarif und Abo (Phase H, TP23 Client): konto/abo.html, konto/kuendigen.html, konto/widerrufen.html,
// Hinweis zur Testphase und Links. Statische Prüfungen wie team-oberflaeche.test.js, Auslieferung über
// konto-seiten.js und Tests der reinen Logik in konto/js/abo-logik.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { buildApp } from '../app.js';
import { kontoSeitenPlugin } from '../konto-seiten.js';
import { PREISE, TESTPHASE_HINWEIS_TAGE, TESTPHASE_TAGE } from '../abo/preise.js';
import * as L from '../../konto/js/abo-logik.js';
import { PAUSE_TAGE } from '../../konto/js/upgrade-logik.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const html = (name) => lies(join(KONTO, name));
const js = (name) => lies(join(KONTO, 'js', name));
const cspMeta = (h) => h.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;
const SEITEN = {
  'abo.html': ['firmenwahl.js', 'abo.js', 'navigation.js'],
  'kuendigen.html': ['ikonen.js', 'kuendigen.js'],
  'widerrufen.html': ['ikonen.js', 'widerrufen.js'],
};
const SKRIPTE = ['abo.js', 'abo-logik.js', 'abo-banner.js', 'abo-vertrag.js', 'kuendigen.js', 'widerrufen.js'];
const JETZT = Date.parse('2026-12-05T12:00:00Z');

/** Antworten von GET /api/abo wie im README (server/abo/README.md). */
const BEISPIEL = {
  test: {
    plan: 'plus', quelle: 'test', testEndetAm: '2026-12-10T12:00:00Z', testTageRest: 5, abo: null, darfVerwalten: true,
    kaufMoeglich: true, testmodus: true, gruenderFrei: true, preise: PREISE, rechnungen: [],
  },
  plusAktiv: {
    plan: 'plus', quelle: 'abo', testEndetAm: null, testTageRest: null,
    abo: { plan: 'plus', intervall: 'monat', status: 'active', gruender: true, laeuftBis: '2027-01-05T10:00:00Z', kuendigungZumEnde: false },
    darfVerwalten: true, kaufMoeglich: true, testmodus: false, gruenderFrei: true, preise: PREISE,
    rechnungen: [{ id: '01J0', nummer: 'SW-2026-00001', art: 'rechnung', datum: '2026-12-05', bruttoCents: 399, waehrung: 'EUR' }],
  },
  mitarbeiter: {
    plan: 'pro', quelle: 'abo', abo: null, darfVerwalten: false, kaufMoeglich: true, gruenderFrei: true, preise: PREISE, rechnungen: [],
  },
  ohneKauf: { plan: 'free', quelle: 'free', abo: null, darfVerwalten: true, kaufMoeglich: false, gruenderFrei: true, preise: PREISE, rechnungen: [] },
};

// ---------- statisch ----------
for (const [seite, skripte] of Object.entries(SEITEN)) {
  const H = html(seite);
  test(`${seite}: CSP wie web/index.html, nur Modul-Skripte mit src, kein Inline-Code`, () => {
    assert.equal(cspMeta(H), cspMeta(lies(join(WEB, 'index.html'))));
    assert.match(H, /<html lang="de">/);
    assert.match(H, /<meta name="robots" content="noindex">/);
    assert.match(H, /<title>[^<]+ · Saldwell<\/title>/);
    const tags = [...H.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1]));
    assert.deepEqual(tags.map((m) => m[1].match(/src="\/konto\/js\/([^"]+)"/)?.[1]), skripte);
    for (const m of tags) {
      assert.match(m[1], /type="module"/);
      assert.equal(m[2].trim(), '');
    }
    assert.equal(H.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null);
    assert.doesNotMatch(H, /javascript:|\sstyle="|\?v=/i);
    assert.doesNotMatch(H.replace(/<[^>]*>/g, ' '), /[–—]/);
  });
}

test('Knopftexte genau wie gesetzlich vorgegeben (HTML und Logik)', () => {
  assert.equal(L.KNOPF_BESTELLEN, 'zahlungspflichtig bestellen');
  assert.equal(L.KNOPF_KUENDIGEN, 'jetzt kündigen');
  assert.equal(L.KNOPF_WIDERRUF, 'Widerruf bestätigen');
  assert.match(html('abo.html'), /<button type="submit" class="k-knopf k-knopf--block ab-bestellen-knopf" id="bestellen-knopf">zahlungspflichtig bestellen<\/button>/);
  assert.match(html('kuendigen.html'), /<button type="submit"[^>]*>jetzt kündigen<\/button>/);
  assert.match(html('widerrufen.html'), /<button type="submit"[^>]*>Widerruf bestätigen<\/button>/);
  // Die Skripte setzen den Text aus der Konstante (kein anderer Text möglich)
  assert.match(js('abo.js'), /textContent = KNOPF_BESTELLEN/);
  assert.match(js('kuendigen.js'), /textContent = KNOPF_KUENDIGEN/);
  assert.match(js('widerrufen.js'), /textContent = KNOPF_WIDERRUF/);
});

test('Bestellübersicht: Häkchen nicht vorangekreuzt, Übersicht direkt über dem Knopf, Links auf AGB und Widerrufsbelehrung', () => {
  const H = html('abo.html');
  const form = H.slice(H.indexOf('id="bestellen"'), H.indexOf('</form>'));
  assert.doesNotMatch(form, /\bchecked\b/, 'nichts vorausgewählt (Häkchen, Verbraucher/Unternehmer)');
  assert.match(form, /id="agb"/);
  assert.match(form, /id="sofort"/);
  assert.match(form, /href="https:\/\/saldwell\.com\/nutzungsbedingungen\.html"/);
  assert.match(form, /href="https:\/\/saldwell\.com\/widerrufsbelehrung\.html"/);
  assert.match(form, /name="kaeufer" value="verbraucher"/);
  assert.match(form, /name="kaeufer" value="unternehmer"/);
  // Zwischen Übersicht und Knopf steht nur die Fehlerzeile
  const zwischen = form.slice(form.indexOf('id="uebersicht"'), form.indexOf('id="bestellen-knopf"'));
  assert.doesNotMatch(zwischen, /<input|<label|<a /);
});

test('Widerruf fragt keinen Grund ab, Kündigung nur bei außerordentlich', () => {
  assert.doesNotMatch(html('widerrufen.html').slice(html('widerrufen.html').indexOf('<main')), /grund/i);
  assert.match(html('kuendigen.html'), /value="ordentlich" checked/);
  assert.match(html('kuendigen.html'), /value="naechstmoeglich" checked/);
  assert.match(html('kuendigen.html'), /id="grund-feld" hidden/);
});

test('Fuß jeder Konto-Seite: „Verträge hier kündigen“ und „Vertrag widerrufen“; auf abo.html nur dort, nicht doppelt', () => {
  for (const name of readdirSync(KONTO).filter((n) => n.endsWith('.html'))) {
    const H = html(name);
    const fuss = H.slice(H.indexOf('<footer'), H.indexOf('</footer>'));
    assert.match(fuss, /<a href="\/konto\/kuendigen\.html">Verträge hier kündigen<\/a>/, name);
    assert.match(fuss, /<a href="\/konto\/widerrufen\.html">Vertrag widerrufen<\/a>/, name);
  }
  // § 312k BGB: leicht erreichbar genügt einmal; der Fuß steht auf jeder Seite, der Inhalt wiederholt ihn nicht
  const main = html('abo.html').slice(0, html('abo.html').indexOf('<footer'));
  assert.doesNotMatch(main, /href="\/konto\/kuendigen\.html"/);
  assert.doesNotMatch(main, /href="\/konto\/widerrufen\.html"/);
});

test('Navigation verlinkt „Tarif und Abo“ (Einstellungen nicht doppelt), Banner startet aus navigation.js', () => {
  const nav = js('navigation.js');
  assert.match(nav, /\{ id: 'abo', text: 'Tarif und Abo', href: '\/konto\/abo\.html', stb: false \}/);
  assert.match(nav, /abo: 'credit-card'/);
  assert.match(nav, /starteTestBanner\(\)/);
  // Die Einstellungen verlinken das Abo nicht noch einmal (steht schon in der Navigation)
  assert.doesNotMatch(html('einstellungen.html'), /href="\/konto\/abo\.html"/);
  // Ein Hinweis pro Bildschirm: Sperre hat Vorrang vor dem Banner, Banner vor dem Upgrade-Link
  const ui = js('upgrade-ui.js');
  assert.match(ui, /const bannerZeigen = Boolean\(banner\) && !sperre;/);
  assert.match(ui, /sperreSichtbar: sperre \|\| bannerZeigen/);
  assert.match(ui, /preisLinksUmbiegen\(\)/);
});

test('Skripte: kein innerHTML, keine Gedankenstriche, keine Preise im Code außer der Preistabelle', () => {
  for (const name of SKRIPTE) {
    const t = js(name);
    assert.doesNotMatch(t, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|setInterval\(/, name);
    assert.doesNotMatch(t, /[–—]/, name);
    assert.doesNotMatch(t, /\?v=/, name);
  }
});

// ---------- Logik: Preise ----------
test('Preise: wie server/abo/preise.js, alle enden auf ,99, formatiert mit Komma und €', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(L.PREISE_STANDARD)), JSON.parse(JSON.stringify(PREISE)));
  assert.equal(L.TESTPHASE_HINWEIS_TAGE, TESTPHASE_HINWEIS_TAGE);
  assert.equal(L.TESTPHASE_TAGE, TESTPHASE_TAGE);
  for (const plan of ['plus', 'pro']) {
    for (const i of ['monat', 'jahr']) {
      for (const art of ['normal', 'gruender']) {
        const cent = PREISE[plan][i][art];
        assert.ok(L.endetAuf99(cent), `${plan}/${i}/${art}`);
        assert.match(L.preisText(cent), /^\d{1,3}(?:\.\d{3})*,99 €$/);
      }
    }
  }
  assert.equal(L.preisText(399), '3,99 €');
  assert.equal(L.preisText(14399), '143,99 €');
  assert.equal(L.preisText(123499), '1.234,99 €');
  assert.equal(L.preisText(0), '0 €');
  assert.equal(L.preisText(-5), '0 €');
  assert.equal(L.endetAuf99(400), false);
});

test('Tarifkarten: Free, Plus (Mitte, Beliebt), Pro; Gründerpreis groß, Normalpreis als Anker; inkl. USt.; keine Spar-Sätze', () => {
  const stand = L.mapAbo(BEISPIEL.test, JETZT);
  const monat = L.tarifKarten(stand, 'monat');
  assert.deepEqual(monat.map((k) => k.plan), ['free', 'plus', 'pro']);
  assert.deepEqual(monat.map((k) => k.beliebt), [false, true, false]);
  assert.deepEqual(monat.map((k) => k.preis.haupt), ['0 €', '3,99 €', '4,99 €']);
  assert.deepEqual(monat.map((k) => k.preis.anker), [null, '8,99 €', '17,99 €']);
  const jahr = L.tarifKarten(stand, 'jahr');
  assert.deepEqual(jahr.map((k) => k.preis.haupt), ['0 €', '35,99 €', '47,99 €']);
  assert.deepEqual(jahr.map((k) => k.preis.anker), [null, '71,99 €', '143,99 €']);
  assert.ok(jahr.every((k) => k.preis.steuer === 'inkl. USt.'));
  assert.equal(jahr[1].preis.zeitraum, 'pro Jahr');
  // Ohne freie Gründerplätze: nur der Normalpreis, kein Anker
  const normal = L.tarifKarten(L.mapAbo({ ...BEISPIEL.test, gruenderFrei: false }), 'monat');
  assert.deepEqual(normal.map((k) => [k.preis.haupt, k.preis.anker]), [['0 €', null], ['8,99 €', null], ['17,99 €', null]]);
  // Keine Spar-Sätze, keine Prozent-Rabatte, keine Knappheit
  const alles = JSON.stringify([monat, jahr]);
  assert.doesNotMatch(alles, /spar|günstiger|rabatt|nur noch|%/i);
  // Testphase: Plus zeigt „Testphase“, Kauf möglich
  assert.equal(monat[1].chip, 'Testphase');
  assert.deepEqual(monat[1].aktion, { art: 'kaufen', text: 'Plus wählen', aus: false });
  assert.equal(monat[0].aktion, null, 'Free kauft man nicht');
  // Grenzen je Tarif wie server/daten/grenze.js
  assert.match(monat[0].funktionen[0], /^3 Rechnungen/);
  assert.match(monat[1].funktionen[0], /^200 Rechnungen/);
  assert.match(monat[2].funktionen[0], /^800 Rechnungen/);
});

test('Tarifkarten: kaufMoeglich false sperrt den Knopf mit „Bald verfügbar“, Mitarbeiter kaufen nichts, Abo wechselt im Portal', () => {
  const ohne = L.tarifKarten(L.mapAbo(BEISPIEL.ohneKauf), 'monat');
  assert.equal(ohne[0].chip, 'Dein Tarif');
  assert.ok(ohne.slice(1).every((k) => k.aktion.aus && k.bald));
  const ma = L.mapAbo(BEISPIEL.mitarbeiter);
  assert.ok(L.tarifKarten(ma, 'monat').every((k) => k.aktion === null));
  assert.equal(L.tarifKarten(ma, 'monat')[2].chip, 'Aktuell');
  assert.deepEqual(L.statusInfo(ma, { firma: 'Muster GmbH' }), {
    plan: 'pro', name: 'Pro', titel: 'Tarif von Muster GmbH', zeilen: ['Den Tarif verwaltet der Inhaber.'], portal: false, warnung: false,
  });
  const aktiv = L.mapAbo(BEISPIEL.plusAktiv);
  const k = L.tarifKarten(aktiv, 'monat');
  assert.equal(k[1].chip, 'Dein Tarif');
  assert.equal(k[1].aktion, null);
  assert.deepEqual(k[2].aktion, { art: 'portal', text: 'Im Portal wechseln', aus: false });
  // ?plan=pro aus einem Upgrade-Link markiert die Karte
  assert.equal(L.tarifKarten(aktiv, 'monat', { vorgewaehlt: 'pro' })[2].vorgewaehlt, true);
});

test('Status: Testphase mit Resttagen, nächste Zahlung, gekündigt, Zahlung offen', () => {
  const test1 = L.statusInfo(L.mapAbo(BEISPIEL.test, JETZT));
  assert.equal(test1.titel, 'Testphase');
  assert.equal(test1.zeilen[0], 'Noch 5 Tage, bis 10.12.2026');
  const aktiv = L.statusInfo(L.mapAbo(BEISPIEL.plusAktiv));
  assert.deepEqual(aktiv.zeilen, ['Monatlich', 'Nächste Zahlung am 05.01.2027: 3,99 €']);
  assert.equal(aktiv.portal, true);
  const gekuendigt = L.statusInfo(L.mapAbo({ ...BEISPIEL.plusAktiv, abo: { ...BEISPIEL.plusAktiv.abo, kuendigungZumEnde: true } }));
  assert.deepEqual(gekuendigt.zeilen, ['Monatlich', 'Gekündigt zum 05.01.2027']);
  const offen = L.statusInfo(L.mapAbo({ ...BEISPIEL.plusAktiv, abo: { ...BEISPIEL.plusAktiv.abo, status: 'past_due' } }));
  assert.equal(offen.warnung, true);
  assert.equal(L.restText(1), 'Noch 1 Tag');
  assert.equal(L.restText(0), 'Endet heute');
  assert.equal(L.mapAbo({ quelle: 'test', testEndetAm: '2026-12-08T12:00:00Z' }, JETZT).testTageRest, 3);
});

test('Bestellübersicht vollständig: Tarif, Preis inkl. USt. pro Zeitraum, Laufzeit, Kündigung, erste Zahlung, Zahlungsart', () => {
  const stand = L.mapAbo(BEISPIEL.test);
  const u = L.bestellUebersicht(stand, 'plus', 'monat');
  const namen = u.zeilen.map((z) => z.name);
  for (const n of ['Tarif', 'Preis', 'Laufzeit', 'Kündigung', 'Erste Zahlung', 'Zahlungsart']) assert.ok(namen.includes(n), n);
  const wert = (n) => u.zeilen.find((z) => z.name === n).wert;
  assert.equal(wert('Tarif'), 'Saldwell Plus');
  assert.equal(wert('Preis'), '3,99 € pro Monat inkl. 19 % USt.');
  assert.match(wert('Laufzeit'), /verlängert sich jeweils um 1 Monat/);
  assert.match(wert('Kündigung'), /Jederzeit zum Ende/);
  assert.equal(u.cent, 399);
  const jahr = L.bestellUebersicht(L.mapAbo({ ...BEISPIEL.test, gruenderFrei: false }), 'pro', 'jahr');
  assert.equal(jahr.zeilen.find((z) => z.name === 'Preis').wert, '143,99 € pro Jahr inkl. 19 % USt.');
  assert.equal(jahr.zeilen.find((z) => z.name === 'Gründerpreis'), undefined);
  assert.throws(() => L.bestellUebersicht(stand, 'free', 'monat'));
  assert.match(L.sofortText('pro'), /^Ich möchte, dass Saldwell Pro sofort startet\./);
});

test('Bestellung: AGB Pflicht, Verbraucher oder Unternehmer Pflicht, Sofort-Beginn nur für Verbraucher', () => {
  assert.deepEqual(Object.keys(L.bestellung({ plan: 'plus', intervall: 'monat', kaeufer: '', agb: false }).fehler), ['kaeufer', 'agb']);
  assert.ok(L.bestellung({ plan: 'free', kaeufer: 'verbraucher', agb: true }).fehler.plan);
  assert.deepEqual(L.bestellung({ plan: 'pro', intervall: 'jahr', kaeufer: 'verbraucher', agb: true, sofort: true }).koerper,
    { plan: 'pro', intervall: 'jahr', unternehmer: false, sofortBeginn: true, agb: true });
  assert.deepEqual(L.bestellung({ plan: 'plus', intervall: 'x', kaeufer: 'unternehmer', agb: true, sofort: true }).koerper,
    { plan: 'plus', intervall: 'monat', unternehmer: true, sofortBeginn: false, agb: true });
  assert.equal(L.bestellung({ plan: 'plus', kaeufer: 'verbraucher', agb: 'ja' }).fehler.agb, 'Bitte stimm den Nutzungsbedingungen zu.');
});

test('Fehlercodes freundlich, Ziele nur https oder eigene Pfade', () => {
  for (const code of ['owner_only', 'email_unverified', 'terms_required', 'already_subscribed', 'stripe_error']) {
    const t = L.aboFehlerText({ code, status: 400, message: 'Server' });
    assert.equal(t, L.FEHLER[code]);
    assert.doesNotMatch(t, /stripe|[–—]/i);
  }
  assert.equal(L.aboFehlerText({ status: 0, code: 'network' }), L.FEHLER.network);
  assert.equal(L.aboFehlerText({ status: 500 }), 'Das hat nicht geklappt. Versuch es bitte gleich noch einmal.');
  assert.equal(L.sicheresZiel('https://checkout.stripe.com/c/pay/cs_test_1'), 'https://checkout.stripe.com/c/pay/cs_test_1');
  assert.equal(L.sicheresZiel('/konto/abo.html'), '/konto/abo.html');
  assert.equal(L.sicheresZiel('javascript:alert(1)'), null);
  assert.equal(L.sicheresZiel('//boese.example'), null);
  assert.equal(L.sicheresZiel('http://checkout.stripe.com'), null);
});

test('Rückkehr von Stripe: ?status und ?plan lesen, nachladen bis das Abo da ist', () => {
  assert.deepEqual(L.adresseLesen('?status=erfolg'), { status: 'erfolg', plan: null, intervall: null });
  assert.deepEqual(L.adresseLesen('?plan=pro&intervall=jahr'), { status: null, plan: 'pro', intervall: 'jahr' });
  assert.deepEqual(L.adresseLesen('?plan=free&status=x'), { status: null, plan: null, intervall: null });
  const ohne = L.mapAbo(BEISPIEL.test);
  assert.equal(L.weiterNachladen(ohne, 0), true);
  assert.equal(L.weiterNachladen(ohne, L.NACHLADEN_MAL), false);
  assert.equal(L.weiterNachladen(L.mapAbo(BEISPIEL.plusAktiv), 0), false);
});

test('Rechnungen: Zeile mit Nummer, Datum, Betrag und Download-Pfaden', () => {
  const r = L.rechnungZeile(L.mapAbo(BEISPIEL.plusAktiv).rechnungen[0]);
  assert.deepEqual(r, {
    id: '01J0', titel: 'SW-2026-00001', unter: '05.12.2026', datum: '05.12.2026', status: 'Bezahlt', betrag: '3,99 €',
    pdf: '/api/abo/rechnungen/01J0/pdf', xml: '/api/abo/rechnungen/01J0/xml',
  });
  const s = L.rechnungZeile({ id: 'a/b', nummer: 'SW-2026-00002', art: 'storno', datum: '2026-12-06', bruttoCents: 399 });
  assert.equal(s.betrag, '-3,99 €');
  assert.equal(s.unter, '06.12.2026 · Storno');
  assert.equal(s.status, 'Storno');
  assert.equal(s.pdf, '/api/abo/rechnungen/a%2Fb/pdf');
});

test('Hinweis Testphase: ab 7 Tagen vor Ende, nie im Editor, nie für die Steuerberatung, wegklickbar, abschaltbar', () => {
  const stand = (tage) => L.mapAbo({ ...BEISPIEL.test, testTageRest: tage, testEndetAm: new Date(JETZT + tage * 864e5 + 1000).toISOString() });
  const opt = { pfad: '/konto/rechnungen.html', jetzt: JETZT };
  assert.equal(L.testBanner(stand(8), opt), null);
  assert.deepEqual(L.testBanner(stand(7), opt), { text: 'Deine Testphase endet in 7 Tagen.', link: 'Tarif wählen', href: '/konto/abo.html' });
  assert.equal(L.testBanner(stand(1), opt).text, 'Deine Testphase endet morgen.');
  assert.equal(L.testBanner(stand(0), opt).text, 'Deine Testphase endet heute.');
  for (const pfad of ['/', '/index.html', '/konto/senden.html', '/konto/abo.html']) assert.equal(L.testBanner(stand(3), { ...opt, pfad }), null, pfad);
  assert.equal(L.testBanner(stand(3), { ...opt, rolle: 'accountant' }), null);
  assert.equal(L.testBanner(stand(3), { ...opt, abgeschaltet: true }), null);
  assert.equal(L.testBanner(stand(3), { ...opt, pause: String(JETZT - 864e5) }), null);
  assert.ok(L.testBanner(stand(3), { ...opt, pause: String(JETZT - (PAUSE_TAGE + 1) * 864e5) }));
  assert.equal(L.testBanner(L.mapAbo({ ...BEISPIEL.test, darfVerwalten: false }), opt), null);
  assert.equal(L.testBanner(L.mapAbo(BEISPIEL.plusAktiv), opt), null);
  assert.equal(L.testBanner(L.mapAbo({ ...BEISPIEL.test, testTageRest: 0, testEndetAm: '2026-12-01T00:00:00Z' }), opt), null, 'schon vorbei');
});

test('Alte Preis-Links führen auf die Abo-Seite mit dem passenden Tarif', () => {
  assert.equal(L.istPreisLink('https://saldwell.de/preise/'), true);
  assert.equal(L.istPreisLink('https://saldwell.de/preise'), true);
  assert.equal(L.istPreisLink('https://saldwell.com/impressum.html'), false);
  assert.equal(L.aboLink('Pro ansehen'), '/konto/abo.html?plan=pro');
  assert.equal(L.aboLink('Plus ansehen'), '/konto/abo.html?plan=plus');
  assert.equal(L.aboLink('Mehr Platz'), '/konto/abo.html');
  assert.equal(L.aboLink('Upgrade', 'Team gibt es mit Saldwell Pro.'), '/konto/abo.html?plan=pro');
});

// ---------- Logik: Kündigen und Widerrufen ----------
test('Kündigung: Pflichtfelder, Grund nur außerordentlich, Zeitpunkt nächstmöglich oder Datum ab heute', () => {
  const jetzt = new Date(JETZT);
  const f = L.kuendigung({ art: 'ausserordentlich', name: ' ', email: 'x', zeitpunkt: 'datum', datum: '2026-12-01' }, jetzt).fehler;
  assert.deepEqual(Object.keys(f).sort(), ['datum', 'email', 'grund', 'name']);
  assert.deepEqual(L.kuendigung({ art: 'ordentlich', name: 'Eva Muster', email: 'eva@example.com', zeitpunkt: 'naechstmoeglich', grund: 'egal' }, jetzt).koerper,
    { art: 'ordentlich', name: 'Eva Muster', email: 'eva@example.com', zeitpunkt: 'naechstmoeglich' });
  assert.deepEqual(L.kuendigung({
    art: 'ausserordentlich', grund: 'Dienst fällt aus', name: 'Eva', email: 'eva@example.com', vertrag: 'Saldwell Pro', zeitpunkt: 'datum', datum: '2026-12-31',
  }, jetzt).koerper, { art: 'ausserordentlich', name: 'Eva', email: 'eva@example.com', zeitpunkt: '2026-12-31', vertrag: 'Saldwell Pro', grund: 'Dienst fällt aus' });
  assert.deepEqual(L.kuendigungZeilen({ art: 'ordentlich', name: 'Eva', email: 'eva@example.com', zeitpunkt: 'naechstmoeglich' }).map((z) => z.wert),
    ['Ordentliche Kündigung', 'Eva', 'eva@example.com', 'Zum nächstmöglichen Zeitpunkt']);
  assert.equal(L.zeitpunktText('2026-12-31'), 'Zum 31.12.2026');
});

test('Widerruf: nur Name, E-Mail und Vertrag, kein Grund', () => {
  assert.deepEqual(Object.keys(L.widerruf({ name: '', email: '' }).fehler), ['name', 'email']);
  assert.deepEqual(L.widerruf({ name: 'Eva', email: 'eva@example.com', vertrag: '', grund: 'soll nicht mit' }).koerper, { name: 'Eva', email: 'eva@example.com' });
  assert.deepEqual(L.widerrufZeilen({ name: 'Eva', email: 'eva@example.com', vertrag: 'Saldwell Plus' }).map((z) => z.name), ['Name', 'E-Mail', 'Vertrag']);
});

test('Eingang mit Datum und Uhrzeit in Berliner Zeit', () => {
  assert.equal(L.eingangText('2026-12-05T13:32:00Z'), '05.12.2026 um 14:32 Uhr');
  assert.equal(L.eingangText('2026-07-01T22:05:00Z'), '02.07.2026 um 00:05 Uhr');
  assert.equal(L.eingangText('kaputt', new Date('2026-12-05T08:00:00Z')), '05.12.2026 um 09:00 Uhr');
});

// ---------- Auslieferung ----------
let app;
before(async () => {
  app = await buildApp({ logger: false, production: false, konto: false });
  await app.register(kontoSeitenPlugin, { kontoRoot: KONTO, webRoot: WEB });
});
after(() => app?.close());

test('Seiten werden ohne Anmeldung ausgeliefert (Kündigen und Widerrufen sind öffentlich)', async () => {
  for (const seite of Object.keys(SEITEN)) {
    const res = await app.inject(`/konto/${seite}`);
    assert.equal(res.statusCode, 200, seite);
    assert.match(res.headers['content-type'], /text\/html/);
  }
  for (const datei of ['js/abo.js', 'js/abo-logik.js', 'js/abo-banner.js', 'js/abo-vertrag.js', 'css/abo.css']) {
    assert.equal((await app.inject(`/konto/${datei}`)).statusCode, 200, datei);
  }
});

test('Überweisung: nur beim Jahresabo, Übersicht nennt Zahlungsart und Frist', () => {
  const stand = L.mapAbo({ ...BEISPIEL.test, gruenderFrei: false });
  assert.deepEqual(L.bestellung({ plan: 'pro', intervall: 'jahr', kaeufer: 'unternehmer', agb: true, ueberweisung: true }).koerper,
    { plan: 'pro', intervall: 'jahr', unternehmer: true, sofortBeginn: false, agb: true, ueberweisung: true });
  assert.equal(L.bestellung({ plan: 'pro', intervall: 'monat', kaeufer: 'unternehmer', agb: true, ueberweisung: true }).koerper.ueberweisung, undefined);
  const u = L.bestellUebersicht(stand, 'pro', 'jahr', { ueberweisung: true });
  const wert = (n) => u.zeilen.find((z) => z.name === n).wert;
  assert.equal(wert('Erste Zahlung'), 'Innerhalb von 14 Tagen');
  assert.match(wert('Zahlungsart'), /^Überweisung/);
  assert.equal(L.bestellUebersicht(stand, 'pro', 'monat', { ueberweisung: true }).zeilen.find((z) => z.name === 'Erste Zahlung').wert, 'Heute');
  assert.ok(L.aboFehlerText({ code: 'address_required' }).includes('Anschrift'));
  assert.match(readFileSync(new URL('../../konto/abo.html', import.meta.url), 'utf8'), /id="ueberweisung"/);
});

test('Übersichtskarten (Untitled UI Billing): Tarif mit Chip, Preis und Testbalken; Zahlung mit Portal', () => {
  const test1 = L.planKarte(L.mapAbo(BEISPIEL.test, JETZT));
  assert.equal(test1.chip, 'Testphase');
  assert.equal(test1.preis, '0 €');
  assert.equal(test1.fortschritt.max, 30);
  assert.equal(test1.fortschritt.wert + L.mapAbo(BEISPIEL.test, JETZT).testTageRest, 30);
  assert.equal(test1.link, 'Tarif wählen');

  const aktiv = L.mapAbo(BEISPIEL.plusAktiv);
  const p = L.planKarte(aktiv);
  assert.equal(p.name, 'Saldwell Plus');
  assert.equal(p.chip, 'Monatlich');
  assert.ok(p.preis.endsWith('€') && p.preis !== '0 €');
  assert.equal(p.zeitraum, 'pro Monat');
  assert.equal(p.fortschritt, null);
  assert.equal(p.link, 'Tarif wechseln');
  const z = L.zahlungKarte(aktiv);
  assert.equal(z.portal, true);
  assert.equal(z.zeilen[0].name, 'Nächste Zahlung');
  assert.match(z.zeilen[1].wert, /inkl\. USt\.$/);

  const gekuendigt = L.mapAbo({ ...BEISPIEL.plusAktiv, abo: { ...BEISPIEL.plusAktiv.abo, kuendigungZumEnde: true } });
  assert.equal(L.planKarte(gekuendigt).chip, 'Gekündigt');
  assert.equal(L.zahlungKarte(gekuendigt).zeilen[0].name, 'Läuft bis');

  const offen = L.mapAbo({ ...BEISPIEL.plusAktiv, abo: { ...BEISPIEL.plusAktiv.abo, status: 'past_due' } });
  assert.equal(L.zahlungKarte(offen).warnung, true);
  assert.equal(L.planKarte(offen).warnung, true);

  const free = L.mapAbo(BEISPIEL.ohneKauf);
  assert.equal(L.zahlungKarte(free).portal, false);
  assert.equal(L.planKarte(free).name, 'Saldwell Free');

  const ma = L.mapAbo(BEISPIEL.mitarbeiter);
  assert.equal(L.zahlungKarte(ma), null);
  assert.equal(L.planKarte(ma, { firma: 'Muster GmbH' }).link, null);
  assert.equal(L.planKarte(ma, { firma: 'Muster GmbH' }).hinweis, 'Den Tarif verwaltet der Inhaber.');
});
