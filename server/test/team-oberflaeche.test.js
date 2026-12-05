// Oberfläche Team und Firmen (Phase G, Teil 5): konto/team.html, konto/einladung.html, konto/js/firmenwahl.js.
// Statische Prüfungen wie rechnungen-oberflaeche.test.js, Auslieferung über konto-seiten.js
// und Tests der reinen Logik in konto/js/team-logik.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { buildApp } from '../app.js';
import { kontoSeitenPlugin } from '../konto-seiten.js';
import * as L from '../../konto/js/team-logik.js';
import { sicheresZiel } from '../../konto/js/formular.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const html = (name) => lies(join(KONTO, name));
const js = (name) => lies(join(KONTO, 'js', name));
const SEITEN = { 'team.html': ['team.js', 'firmenwahl.js', 'navigation.js', 'dialog-fokus.js'], 'einladung.html': ['ikonen.js', 'einladung.js'] };
const SKRIPTE = ['team.js', 'team-logik.js', 'einladung.js', 'firmenwahl.js'];

const cspMeta = (h) => h.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;

function sichtbareTexte(h) {
  const ohne = h.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content|data-tip)="([^"]*)"/gi)].map((m) => m[1]);
  return [ohne.replace(/<[^>]*>/g, ' '), ...attribute].join('\n');
}

function dateiZu(url) {
  const pfad = url.split(/[?#]/)[0];
  if (pfad.startsWith('/konto/')) return join(KONTO, pfad.slice('/konto/'.length));
  return join(WEB, pfad.replace(/^\//, ''));
}

// ---------- statisch ----------
for (const [seite, skripte] of Object.entries(SEITEN)) {
  const H = html(seite);

  test(`${seite}: CSP wie web/index.html, Grundgerüst, nur Modul-Skripte mit src`, () => {
    assert.equal(cspMeta(H), cspMeta(lies(join(WEB, 'index.html'))));
    assert.match(H, /<html lang="de">/);
    assert.match(H, /<meta name="robots" content="noindex">/);
    assert.match(H, /<title>[^<]+ · Saldwell<\/title>/);
    const tags = [...H.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1])) /* Thema: klassisches Skript vor den Stylesheets */;
    assert.deepEqual(tags.map((m) => m[1].match(/src="\/konto\/js\/([^"]+)"/)?.[1]), skripte);
    for (const m of tags) {
      assert.match(m[1], /type="module"/);
      assert.equal(m[2].trim(), '');
    }
    assert.equal(H.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null);
    assert.doesNotMatch(H, /javascript:/i);
    assert.doesNotMatch(H, /\sstyle="/i);
  });

  test(`${seite}: Verweise existieren, gleiche Stile wie rechnungen.html`, () => {
    const verweise = [
      ...[...H.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]),
      ...[...H.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1]),
    ];
    for (const soll of ['/konto/css/konto.css', '/konto/css/rechnungen.css', '/konto/css/team.css']) assert.ok(verweise.includes(soll), soll);
    for (const url of verweise) {
      assert.doesNotMatch(url, /^(?:https?:)?\/\//);
      assert.ok(existsSync(dateiZu(url)), `${url} fehlt`);
    }
  });

  test(`${seite}: keine Gedankenstriche, jede ID nur einmal`, () => {
    assert.doesNotMatch(sichtbareTexte(H), /[–—]/);
    const ids = [...H.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, 'doppelte IDs');
  });
}

test('alle IDs aus team.js und einladung.js gibt es im HTML', () => {
  for (const [name, seite] of [['team.js', 'team.html'], ['einladung.js', 'einladung.html']]) {
    const ids = new Set([...html(seite).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    const feste = [...js(name).matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]);
    assert.ok(feste.length > 10, `${name}: keine IDs gefunden`);
    for (const id of feste) assert.ok(ids.has(id), `${name}: #${id} fehlt in ${seite}`);
  }
  // dynamische IDs mit Präfix (Plan-Hinweise in team.js)
  const team = html('team.html');
  for (const p of ['plan', 'einladen-plan', 'rolle-plan']) {
    for (const id of [p, `${p}-link`, `${p}-text`]) assert.match(team, new RegExp(`id="${id}"`), id);
  }
});

test('team.html: Dialoge nativ, Rollen als Auswahlkarten mit einem Satz, Meldung mit aria-live, Plan-Link', () => {
  const H = html('team.html');
  for (const id of ['dlg-einladen', 'dlg-rolle', 'dlg-frage']) assert.match(H, new RegExp(`<dialog\\b[^>]*id="${id}"`));
  // Kurze Meldungen als Toast aus zustaende.js (aria-live-Bereich)
  assert.match(lies(join(KONTO, "js", "team.js")), /zeigeToast/);
  assert.match(H, /type="email"[^>]*required/);
  assert.match(H, /href="\/konto\/abo\.html\?plan=pro" target="_blank" rel="noopener">Pro ansehen/);
  // Vereinfacht: Rollen im Dialog als Karten mit kurzem Satz statt i-Knöpfen; Text gleich wie in der Logik
  assert.doesNotMatch(H, /data-tip=/);
  for (const r of ['member', 'accountant']) {
    assert.equal(H.split(`data-rolle-tipp="${r}">${L.ROLLEN_TIPP[r]}<`).length - 1, 2, r);
  }
  // Offene Einladungen stehen mit in der Personenliste, Grenzen als eine Zeile
  assert.doesNotMatch(H, /id="einladungen-karte"/);
  assert.match(H, /<p class="k-klein t-grenzen" id="grenzen" hidden><\/p>/);
});

test('einladung.html: Passwort wie bei der Registrierung, Anmeldelink mit Rücksprung ohne Token', () => {
  const H = html('einladung.html');
  assert.match(H, /type="password" autocomplete="new-password" required minlength="10" maxlength="200"/);
  assert.match(H, /id="meldung" aria-live="polite"/);
  assert.match(H, /id="zustimmung"/);
  const href = H.match(/id="anmelden-link" href="([^"]+)"/)?.[1];
  assert.equal(href, L.ANMELDEN_MIT_RUECKSPRUNG);
  const weiter = new URL(href, 'https://x.example').searchParams.get('weiter');
  assert.equal(sicheresZiel(weiter), '/konto/einladung.html');
  assert.doesNotMatch(href, /token/);
  // Token nur aus dem Fragment, danach sessionStorage; nie in eine Adresse schreiben
  const e = js('einladung.js');
  assert.match(e, /tokenAusHash\(\)/);
  assert.match(e, /sessionStorage/);
  assert.doesNotMatch(e, /token=\$\{|#token|\?token/);
  assert.match(e, /location\.replace\('\/konto\/'\)/);
});

test('Firmenwahl: im Kopf aller angemeldeten Konto-Seiten, nicht auf Einladung und Anmelden', () => {
  const zeile = '<script type="module" src="/konto/js/firmenwahl.js"></script>';
  for (const name of ['index.html', 'angebote.html', 'serien.html', 'archiv.html', 'team.html', 'rechnungen.html', 'export.html', 'senden.html', 'datev.html', 'cloud.html']) {
    const H = html(name);
    assert.equal(H.split(zeile).length - 1, 1, name);
    assert.ok(H.indexOf(zeile) < H.indexOf('</head>'), name);
    assert.match(H, /class="k-kopf-aktionen"/, name);
  }
  for (const name of ['einladung.html', 'anmelden.html']) assert.ok(!html(name).includes(zeile), name);
  const f = js('firmenwahl.js');
  assert.match(f, /querySelector\('\.k-kopf-aktionen'\)/);
  assert.match(f, /dataset\.rolle/);
  assert.match(f, /role: 'menu'/);
  assert.match(f, /'menuitemradio'/);
  assert.match(f, /'Escape'/);
  assert.match(f, /location\.reload\(\)/);
  assert.ok(existsSync(join(KONTO, 'css', 'firmenwahl.css')));
  assert.match(f, /'\/konto\/css\/firmenwahl\.css'/);
  // „Firma anlegen“ ist eine Vollbild-Seite mit Rücksprung, kein Pop-up mehr; Symbole aus ikonen.js
  assert.match(f, /'\/konto\/firma-neu\.html'/);
  assert.match(f, /\?zurueck=\$\{encodeURIComponent\(location\.pathname \+ location\.search\)\}/);
  assert.doesNotMatch(f, /showModal|'dialog'|PFADE\.firmen\b/);
  assert.match(f, /import \{ ikon \} from '\.\/ikonen\.js'/);
  for (const name of ['building', 'chevron-down', 'check', 'plus']) assert.ok(f.includes(`ikon('${name}'`), name);
  assert.doesNotMatch(f, /createElementNS|viewBox/, 'keine selbstgemalten Symbole');
});

test('Steuerberater: konto.css blendet data-schreibt aus, schreibende Knöpfe sind markiert', () => {
  assert.match(lies(join(KONTO, 'css', 'konto.css')), /\[data-rolle="accountant"\] \[data-schreibt\] \{ display: none !important; \}/);
  assert.match(html('index.html'), /<a class="k-knopf" href="\/\?neu=rechnung" data-schreibt[ >]/);
  assert.match(html('einstellungen.html'), /id="umzug-karte"[^>]*data-schreibt/);
  // Team ist über die gemeinsame Navigation erreichbar (konto/js/navigation.js)
  assert.match(js('navigation.js'), /\/konto\/team\.html/);
  assert.match(html('index.html'), /href="\/konto\/export\.html"/);
  assert.match(html('angebote.html'), /an-neu" href="\/\?neu=angebot" data-schreibt[ >]/);
  assert.match(html('serien.html'), /an-neu" href="\/\?neu=serie" data-schreibt[ >]/);
  for (const [name, weg] of [['angebote.html', 'angebot'], ['serien.html', 'serie']]) {
    assert.match(html(name), new RegExp(`id="leer-neu" href="/\\?neu=${weg}" data-schreibt[ >]`), name);
  }
  // Angebote: alle schreibenden Menüpunkte (Bearbeiten, Senden, Umwandeln, Status, Löschen) markiert
  assert.ok((js('angebote.js').match(/schreibt/g) ?? []).length >= 6);
  // Serien: alle Aktionen im Menü „…“, das Menü und seine Punkte schreiben alle
  assert.ok((js('serien.js').match(/data-schreibt/g) ?? []).length >= 1);
  assert.ok((js('serien.js').match(/schreibt: true/g) ?? []).length >= 4);
  assert.match(js('archiv.js'), /a-luecke-form', novalidate: '', 'data-schreibt'/);
  assert.match(js('uebersicht.js'), /'data-schreibt'/);
  // rechnungen.html und export.html markieren ihre schreibenden Knöpfe ebenfalls
  assert.match(html('rechnungen.html'), /data-schreibt/);
});

test('Skripte: kein innerHTML, keine Gedankenstriche, API über api.js, Pfade nur in team-logik.js', () => {
  for (const name of SKRIPTE) {
    const t = js(name);
    assert.doesNotMatch(t, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, name);
    for (const m of t.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) assert.doesNotMatch(m[2], /[–—]/, `${name}: "${m[2]}"`);
    if (name !== 'team-logik.js') {
      assert.match(t, /import \{ api \} from '\.\/api\.js'/, name);
      assert.doesNotMatch(t, /\bfetch\(/, name);
      assert.doesNotMatch(t, /'\/api\//, `${name}: API-Pfade gehören in team-logik.js`);
    }
  }
  for (const css of ['team.css', 'firmenwahl.css']) assert.doesNotMatch(lies(join(KONTO, 'css', css)), /content:\s*"[^"]*[–—]/);
  assert.doesNotMatch(js('team-logik.js'), /\bdocument\b|\bwindow\b|\blocalStorage\b|\bsessionStorage\b/);
});

// ---------- Auslieferung ----------
let app;
before(async () => {
  app = await buildApp({ logger: false, production: false, konto: false });
  await app.register(kontoSeitenPlugin, { kontoRoot: KONTO, webRoot: WEB });
  await app.ready();
});
after(() => app?.close());

test('konto-seiten.js liefert die neuen Seiten und Dateien ohne Änderung aus', async () => {
  for (const url of ['/konto/team.html', '/konto/einladung.html', '/konto/js/firmenwahl.js', '/konto/js/team-logik.js', '/konto/css/firmenwahl.css', '/konto/css/team.css']) {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 200, url);
  }
  const res = await app.inject('/konto/team.html');
  assert.match(res.headers['content-type'], /^text\/html/);
  assert.equal(res.headers['cache-control'], 'no-cache');
});

// ---------- Logik ----------
test('Rollen: Namen, Tipps und Rechte', () => {
  assert.equal(L.rollenName('owner'), 'Inhaber');
  assert.equal(L.rollenName('member'), 'Mitarbeiter');
  assert.equal(L.rollenName('accountant'), 'Steuerberater');
  assert.equal(L.rollenName('x'), '');
  for (const r of L.ROLLEN) assert.ok(L.ROLLEN_TIPP[r].length > 20);
  assert.deepEqual(L.rechte('owner'), { verwalten: true, schreiben: true, verlassen: false, nurLesen: false });
  assert.deepEqual(L.rechte('member'), { verwalten: false, schreiben: true, verlassen: true, nurLesen: false });
  assert.deepEqual(L.rechte('accountant'), { verwalten: false, schreiben: false, verlassen: true, nurLesen: true });
});

test('mapTeam: Felder, Sortierung, Grenzen mit Vorgaben', () => {
  const t = L.mapTeam({
    mitglieder: [
      { userId: 'u3', email: 'zoe@x.de', role: 'accountant', seit: '2026-03-01T10:00:00Z', ich: false },
      { userId: 'u2', email: 'ich@x.de', role: 'member', seit: '2026-02-01T10:00:00Z', ich: true },
      { userId: 'u1', email: 'chef@x.de', role: 'owner', seit: '2026-01-01T10:00:00Z' },
      { email: 'ohne-id@x.de' },
    ],
    einladungen: [
      { id: 'e1', email: 'a@x.de', role: 'member', erstelltAm: '2026-11-01T00:00:00Z', laeuftAb: '2026-11-08T00:00:00Z' },
      { id: 'e2', email: 'b@x.de', role: 'owner', erstelltAm: '2026-12-01T00:00:00Z', laeuftAb: '2026-12-08T00:00:00Z' },
    ],
    grenzen: { nutzer: { belegt: 3, max: 3 }, steuerberater: { belegt: 1 } },
  });
  assert.deepEqual(t.mitglieder.map((m) => m.userId), ['u1', 'u2', 'u3']);
  assert.equal(t.mitglieder[1].ich, true);
  assert.equal(t.mitglieder[0].ich, false);
  assert.deepEqual(t.einladungen.map((e) => [e.id, e.rolle]), [['e2', 'member'], ['e1', 'member']]);
  assert.deepEqual(t.grenzen, { nutzer: { belegt: 3, max: 3 }, steuerberater: { belegt: 1, max: 3 } });
  assert.deepEqual(L.mapTeam(null), { mitglieder: [], einladungen: [], grenzen: { nutzer: { belegt: 0, max: 3 }, steuerberater: { belegt: 0, max: 3 } } });
  assert.equal(L.meineRolle(t, { company: { role: 'owner' } }), 'owner');
  assert.equal(L.meineRolle(t, {}), 'member');
});

test('Grenzen: Text, Platz, Hinweis bei voller Grenze', () => {
  const g = { nutzer: { belegt: 2, max: 3 }, steuerberater: { belegt: 3, max: 3 } };
  assert.equal(L.grenzeText(g.nutzer, 'nutzer'), '2 von 3 Personen');
  assert.equal(L.grenzeText(g.steuerberater, 'steuerberater'), '3 von 3 Steuerberatern');
  assert.equal(L.grenzeText({ belegt: 0, max: 1 }, 'nutzer'), '0 von 1 Person');
  assert.equal(L.grenzenZeile(g), '2 von 3 Personen · 3 von 3 Steuerberatern');
  assert.equal(L.hatPlatz(g, 'member'), true);
  assert.equal(L.hatPlatz(g, 'accountant'), false);
  assert.equal(L.vollText(g, 'member'), '');
  assert.match(L.vollText(g, 'accountant'), /3 von 3 Steuerberatern/);
  assert.match(L.vollText({ ...g, nutzer: { belegt: 3, max: 3 } }, 'member'), /^Dein Team ist voll: 3 von 3 Personen\./);
});

test('Aktionen je Eintrag: Inhaber verwaltet andere, alle anderen nur sich selbst', () => {
  const owner = { rolle: 'owner', ich: false };
  const ichOwner = { rolle: 'owner', ich: true };
  const member = { rolle: 'member', ich: false };
  const ichMember = { rolle: 'member', ich: true };
  assert.deepEqual(L.mitgliedAktionen(member, 'owner'), { rolleAendern: true, entfernen: true, verlassen: false });
  assert.deepEqual(L.mitgliedAktionen(ichOwner, 'owner'), { rolleAendern: false, entfernen: false, verlassen: false });
  assert.deepEqual(L.mitgliedAktionen(owner, 'member'), { rolleAendern: false, entfernen: false, verlassen: false });
  assert.deepEqual(L.mitgliedAktionen(ichMember, 'member'), { rolleAendern: false, entfernen: false, verlassen: true });
  assert.deepEqual(L.mitgliedAktionen({ rolle: 'accountant', ich: true }, 'accountant'), { rolleAendern: false, entfernen: false, verlassen: true });
  assert.deepEqual(L.mitgliedAktionen(member, 'accountant'), { rolleAendern: false, entfernen: false, verlassen: false });
});

test('Anfragekörper und Pfade', () => {
  assert.deepEqual(L.einladungKoerper('  a@b.de ', 'accountant'), { email: 'a@b.de', role: 'accountant', sprache: 'de' });
  assert.deepEqual(L.einladungKoerper('a@b.de', 'owner'), { email: 'a@b.de', role: 'member', sprache: 'de' });
  assert.deepEqual(L.rolleKoerper('accountant'), { role: 'accountant' });
  assert.deepEqual(L.rolleKoerper('owner'), { role: 'member' });
  assert.deepEqual(L.firmaKoerper('  Neue GmbH '), { name: 'Neue GmbH' });
  assert.deepEqual(L.firmaWechselKoerper('c1'), { companyId: 'c1' });
  assert.equal(L.PFADE.mitglied('a/b'), '/api/team/mitglieder/a%2Fb');
  assert.equal(L.PFADE.erneut('e 1'), '/api/team/einladungen/e%201/erneut');
  assert.equal(L.PFADE.einladungLesen('abc'), '/api/team/einladung/abc');
  assert.equal(L.siehtAusWieEmail('a@b.de'), true);
  assert.equal(L.siehtAusWieEmail('a@b'), false);
});

test('Fehler: 401, 402 plan_required, 409 limit_reached, Codes und Netz', () => {
  assert.equal(L.fehlerArt({ status: 401 }), 'abgemeldet');
  assert.equal(L.fehlerArt({ status: 402, code: 'plan_required' }), 'plan');
  assert.equal(L.fehlerArt({ status: 409, code: 'limit_reached' }), 'grenze');
  assert.equal(L.fehlerArt({ status: 0, code: 'network' }), 'netz');
  assert.equal(L.fehlerText({ status: 402, code: 'plan_required' }), 'Das geht mit Saldwell Pro.');
  const g = { nutzer: { belegt: 3, max: 3 }, steuerberater: { belegt: 0, max: 3 } };
  assert.match(L.fehlerText({ status: 409, code: 'limit_reached', message: 'x' }, { grenzen: g, rolle: 'member' }), /3 von 3 Personen/);
  assert.equal(L.fehlerText({ status: 409, code: 'already_member', message: 'x' }), 'Diese Person gehört schon zu deiner Firma.');
  assert.equal(L.fehlerText({ status: 403, code: 'read_only', message: 'x' }), 'Als Steuerberater siehst du hier alles, änderst aber nichts.');
  assert.equal(L.fehlerText({ status: 400, code: 'etwas', message: 'Vom Server.' }), 'Vom Server.');
  assert.match(L.fehlerText({ status: 500, message: 'intern' }), /nicht geklappt/);
  assert.equal(L.firmaFehlerText({ status: 402, code: 'plan_required' }), 'Mehrere Firmen gibt es mit Saldwell Pro.');
  assert.match(L.firmaFehlerText({ status: 409, code: 'limit_reached' }), /eigene Firmen/);
  assert.equal(L.upgradeUrl({ upgradeUrl: 'https://saldwell.de/preise?pro' }), 'https://saldwell.de/preise?pro');
  assert.equal(L.upgradeUrl({ upgradeUrl: 'javascript:alert(1)' }), L.UPGRADE_URL_STANDARD);
  assert.equal(L.upgradeUrl(null), '/konto/abo.html');
  assert.equal(L.upgradeUrl({ upgradeUrl: '/konto/abo.html?plan=pro' }), '/konto/abo.html?plan=pro');
  assert.equal(L.upgradeUrl({ upgradeUrl: '//evil.example/konto/abo.html' }), '/konto/abo.html');
});

test('Einladung: Token, Mapping, Satz und Ansicht je Anmeldestand', () => {
  const tok = 'abcDEF0123456789_-xyz';
  assert.equal(L.tokenAus(`#token=${tok}`), tok);
  assert.equal(L.tokenAus(`token=${tok}`), tok);
  assert.equal(L.tokenAus('token=kurz'), '');
  assert.equal(L.tokenAus('token=<script>alert(1)</script>xxxxxxxx'), '');
  const e = L.mapEinladung({ firma: 'Muster GmbH', rolle: 'accountant', email: 'StB@Kanzlei.de', kontoVorhanden: true });
  assert.equal(L.einladungsSatz(e), 'Muster GmbH lädt dich als Steuerberater ein.');
  assert.equal(L.einladungsSatz(L.mapEinladung({ firma: 'A', rolle: 'member' })), 'A lädt dich als Mitarbeiter ein.');
  assert.equal(L.mapEinladung({ rolle: 'owner' }).rolle, 'member');
  assert.equal(L.einladungsAnsicht(e, { user: { email: 'stb@kanzlei.de ' } }), 'annehmen');
  assert.equal(L.einladungsAnsicht(e, { user: { email: 'andere@x.de' } }), 'andere');
  assert.equal(L.einladungsAnsicht(e, null), 'anmelden');
  assert.equal(L.einladungsAnsicht({ ...e, kontoVorhanden: false }, null), 'registrieren');
});

test('mapFirmen: aktive zuerst, Rollen, fehlende aktive ergänzt', () => {
  const r = L.mapFirmen({
    company: { id: 'c2', name: 'Beta', plan: 'pro', role: 'accountant' },
    firmen: [{ id: 'c3', name: 'Gamma', plan: 'pro', role: 'member' }, { id: 'c1', name: 'Alpha', plan: 'pro', role: 'owner' }, { id: 'c2', name: 'Beta', plan: 'pro', role: 'accountant' }],
  });
  assert.equal(r.aktiv.rolle, 'accountant');
  assert.deepEqual(r.firmen.map((f) => f.id), ['c2', 'c1', 'c3']);
  const nur = L.mapFirmen({ company: { id: 'c9', name: '', role: 'owner' } });
  assert.deepEqual(nur.firmen.map((f) => [f.id, f.name]), [['c9', 'Deine Firma']]);
  assert.deepEqual(L.mapFirmen({ company: null }), { aktiv: null, firmen: [] });
});

test('datumText: Berliner Kalendertag', () => {
  assert.equal(L.datumText('2026-12-31T23:30:00Z'), '01.01.2027');
  assert.equal(L.datumText('2026-03-05'), '05.03.2026');
  assert.equal(L.datumText(''), '');
  assert.equal(L.datumText('quatsch'), '');
});
