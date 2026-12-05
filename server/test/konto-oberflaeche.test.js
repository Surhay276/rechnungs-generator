// Statische Prüfung der Konto-Oberfläche (konto/): strenge CSP, keine Inline-Skripte,
// alle Verweise vorhanden, keine Gedankenstriche, kein innerHTML.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');

const htmlDateien = readdirSync(KONTO).filter((n) => n.endsWith('.html')).sort();
const jsDateien = readdirSync(join(KONTO, 'js')).filter((n) => n.endsWith('.js')).sort();
const lies = (pfad) => readFileSync(pfad, 'utf8');

function cspMeta(html) {
  const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i);
  return m ? m[1] : null;
}

/** Sichtbarer Text grob: ohne Skripte, Styles, Kommentare und Tags; Attribute alt/title/aria-label/placeholder dazu. */
function sichtbareTexte(html) {
  const ohne = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content)="([^"]*)"/gi)].map((m) => m[1]);
  const text = ohne.replace(/<[^>]*>/g, ' ');
  return [text, ...attribute].join('\n');
}

/** Pfad aus src/href (z. B. /konto/js/x.js?v=1) auf eine Datei im Repo abbilden. */
function dateiZu(url) {
  const pfad = url.split(/[?#]/)[0];
  if (pfad.startsWith('/konto/')) return join(KONTO, pfad.slice('/konto/'.length));
  if (pfad.startsWith('/fonts/')) return join(WEB, pfad.slice(1));
  if (pfad.startsWith('/')) return join(WEB, pfad.slice(1));
  return join(KONTO, pfad);
}

test('es gibt die Anmelde-Seiten', () => {
  for (const name of ['anmelden.html', 'registrieren.html', 'bestaetigen.html', 'passwort-vergessen.html', 'passwort-neu.html']) {
    assert.ok(htmlDateien.includes(name), `${name} fehlt`);
  }
});

test('CSP-Meta in jeder Konto-Seite identisch zu web/index.html', () => {
  const soll = cspMeta(lies(join(WEB, 'index.html')));
  assert.ok(soll, 'CSP in web/index.html nicht gefunden');
  for (const name of htmlDateien) {
    assert.equal(cspMeta(lies(join(KONTO, name))), soll, `${name}: CSP weicht ab`);
  }
});

test('keine Inline-Skripte und keine Inline-Event-Handler', () => {
  for (const name of htmlDateien) {
    const html = lies(join(KONTO, name));
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      assert.match(m[1], /\ssrc="[^"]+"/, `${name}: <script> ohne src`);
      assert.equal(m[2].trim(), '', `${name}: <script src> mit Inhalt`);
    }
    const handler = html.match(/<[a-z][^>]*\son[a-z]+\s*=/i);
    assert.equal(handler, null, `${name}: Inline-Handler gefunden: ${handler?.[0]}`);
    assert.doesNotMatch(html, /javascript:/i, `${name}: javascript:-URL`);
  }
});

test('Grundgerüst: lang, robots noindex, Titel mit Saldwell', () => {
  for (const name of htmlDateien) {
    const html = lies(join(KONTO, name));
    assert.match(html, /<html lang="de">/, `${name}: lang="de" fehlt`);
    assert.match(html, /<meta name="robots" content="noindex">/, `${name}: robots noindex fehlt`);
    assert.match(html, /<title>[^<]+ · Saldwell<\/title>/, `${name}: Titel "… · Saldwell" fehlt`);
  }
});

test('alle referenzierten Skripte und Stylesheets existieren', () => {
  for (const name of htmlDateien) {
    const html = lies(join(KONTO, name));
    const verweise = [
      ...[...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]),
      ...[...html.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload|modulepreload)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1]),
    ];
    assert.ok(verweise.length > 0, `${name}: keine Verweise gefunden`);
    for (const url of verweise) {
      assert.doesNotMatch(url, /^(?:https?:)?\/\//, `${name}: externe Ressource ${url}`);
      assert.ok(existsSync(dateiZu(url)), `${name}: ${url} fehlt`);
    }
  }
});

test('Imports in konto/js lösen auf vorhandene Dateien auf', () => {
  for (const name of jsDateien) {
    const js = lies(join(KONTO, 'js', name));
    for (const m of js.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) {
      assert.ok(existsSync(join(KONTO, 'js', m[1])), `${name}: Import ${m[1]} fehlt`);
    }
  }
});

test('Schriften in konto.css zeigen auf vorhandene Dateien', () => {
  const css = lies(join(KONTO, 'css', 'konto.css'));
  const urls = [...css.matchAll(/url\("?(\/[^")]+)"?\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 1);
  for (const url of urls) assert.ok(existsSync(dateiZu(url)), `konto.css: ${url} fehlt`);
});

test('keine Gedankenstriche in sichtbaren Texten und Meldungen', () => {
  for (const name of htmlDateien) {
    const texte = sichtbareTexte(lies(join(KONTO, name)));
    assert.doesNotMatch(texte, /[–—]/, `${name}: Gedankenstrich im Text`);
  }
  for (const name of jsDateien) {
    // Zeichenketten in Skripten landen als Meldungen im DOM
    const strings = [...lies(join(KONTO, 'js', name)).matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
    for (const s of strings) assert.doesNotMatch(s, /[–—]/, `${name}: Gedankenstrich in "${s}"`);
  }
});

test('kein innerHTML, outerHTML, insertAdjacentHTML oder document.write in konto/js', () => {
  for (const name of jsDateien) {
    const js = lies(join(KONTO, 'js', name));
    assert.doesNotMatch(js, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, `${name}: unsichere DOM-Ausgabe`);
  }
});

test('Passwortfelder mit passendem autocomplete, Meldungen mit aria-live', () => {
  const erwartung = {
    'anmelden.html': ['current-password'],
    'registrieren.html': ['new-password'],
    'passwort-neu.html': ['new-password'],
  };
  for (const [name, werte] of Object.entries(erwartung)) {
    const html = lies(join(KONTO, name));
    for (const w of werte) assert.match(html, new RegExp(`type="password" autocomplete="${w}"`), `${name}: autocomplete ${w}`);
    assert.match(html, /id="meldung" aria-live="polite"/, `${name}: aria-live-Meldung fehlt`);
  }
  for (const name of ['anmelden.html', 'registrieren.html', 'passwort-vergessen.html']) {
    assert.match(lies(join(KONTO, name)), /type="email" autocomplete="email"/, `${name}: autocomplete email`);
  }
  // Jedes Eingabefeld hat ein Label
  for (const name of htmlDateien) {
    const html = lies(join(KONTO, name));
    for (const m of html.matchAll(/<input\b[^>]*\sid="([^"]+)"[^>]*>/g)) {
      const id = m[1];
      const imLabel = new RegExp(`<label[^>]*>\\s*<input[^>]*id="${id}"`).test(html);
      assert.ok(html.includes(`for="${id}"`) || imLabel, `${name}: Feld #${id} ohne Label`);
    }
  }
});

test('sicheresZiel lässt nur eigene Pfade zu, Fehlercodes haben Texte', async () => {
  // formular.js greift erst beim Aufruf auf DOM/location zu, daher hier importierbar
  const { sicheresZiel, fehlerText, FEHLERTEXTE } = await import('../../konto/js/formular.js');
  assert.equal(sicheresZiel('/konto/einstellungen'), '/konto/einstellungen');
  assert.equal(sicheresZiel('/?x=1#y'), '/?x=1#y');
  for (const boese of ['//boese.example', '/\\boese.example', 'https://boese.example', 'javascript:alert(1)', '', null, '/\t/boese.example', ' /x']) {
    assert.equal(sicheresZiel(boese), '/konto/', `durchgelassen: ${boese}`);
  }
  for (const code of ['auth_required', 'login_failed', 'weak_password', 'invalid_email', 'invalid_token', 'rate_limited', 'csrf', 'network']) {
    assert.equal(typeof FEHLERTEXTE[code], 'string', `Text für ${code} fehlt`);
    assert.equal(fehlerText({ code, status: 400 }), FEHLERTEXTE[code]);
  }
  assert.equal(fehlerText({ code: 'unbekannt', status: 409, message: 'Server sagt nein.' }), 'Server sagt nein.');
  assert.match(fehlerText({ code: 'http_500', status: 500, message: 'Interner Serverfehler' }), /nicht geklappt/);
  assert.match(fehlerText(new Error('x')), /nicht geklappt/);
});

test('api(): JSON, Cookies, Fehler als ApiFehler, Netzwerkfehler mit status 0', async () => {
  const { api, ApiFehler } = await import('../../konto/js/api.js');
  const altesFetch = globalThis.fetch;
  const aufrufe = [];
  try {
    globalThis.fetch = async (url, init) => {
      aufrufe.push({ url, init });
      if (url === '/ok') return new Response(JSON.stringify({ a: 1 }), { status: 200 });
      if (url === '/leer') return new Response(null, { status: 204 });
      if (url === '/fehler') return new Response(JSON.stringify({ error: 'Nein', status: 402, code: 'free_limit', grenze: 5 }), { status: 402 });
      if (url === '/kaputt') return new Response('<html>', { status: 502 });
      throw new TypeError('Failed to fetch');
    };
    assert.deepEqual(await api('POST', '/ok', { x: 1 }), { a: 1 });
    assert.equal(aufrufe[0].init.credentials, 'same-origin');
    assert.equal(aufrufe[0].init.headers['Content-Type'], 'application/json');
    assert.equal(aufrufe[0].init.body, '{"x":1}');

    assert.equal(await api('DELETE', '/leer'), null);
    assert.equal(aufrufe[1].init.body, undefined);

    await api('POST', '/ok', 'a;b\n1;2', { csv: true });
    assert.match(aufrufe[2].init.headers['Content-Type'], /^text\/csv/);
    assert.equal(aufrufe[2].init.body, 'a;b\n1;2');

    await assert.rejects(api('PUT', '/fehler', {}), (e) => e instanceof ApiFehler && e.status === 402 && e.code === 'free_limit' && e.daten.grenze === 5 && e.message === 'Nein');
    await assert.rejects(api('GET', '/kaputt'), (e) => e instanceof ApiFehler && e.status === 502 && e.code === 'http_502');
    await assert.rejects(api('GET', '/weg'), (e) => e instanceof ApiFehler && e.status === 0 && e.code === 'network');
  } finally {
    globalThis.fetch = altesFetch;
  }
});

test('Cloud-Brücke: Grenzen je Tarif, Entwürfe und Drosselung', () => {
  const js = lies(join(KONTO, 'js', 'cloud-bruecke.js'));
  // Monatsgrenze für alle Tarife, Entwurfsgrenze mit eigenem Hinweis
  for (const code of ['free_limit', 'plan_limit', 'draft_limit']) assert.match(js, new RegExp(`'${code}'`), `${code} fehlt`);
  assert.match(js, /zeigeEntwurfHinweis/);
  // 429 gilt als vorübergehend (wie Netzfehler), mit Pause statt endgültiger Ablehnung
  assert.match(js, /err\.status === 429/);
  assert.match(js, /pausiert\(\)/);
  assert.doesNotMatch(js, /err\.status === 0 \|\| err\.status >= 500\) return false/, 'Netzfehler ohne 429-Behandlung');
  // Grenzen kommen aus tarife.js (Free 3, Plus 200, Pro 800); kein "unbegrenzt" mehr
  assert.match(js, /import \{ TARIFE, NAECHSTER(, [A-Za-z_, ]+)? \} from '\.\/tarife\.js'/);
  assert.match(js, /kontakt@saldwell\.com/);
  assert.doesNotMatch(js, /unbegrenzt/);
});

test('Tarife: eine Quelle (tarife.js) mit Grenzen wie auf dem Server', async () => {
  const { GRENZEN } = await import('../daten/grenze.js');
  const quelle = lies(join(KONTO, 'js', 'tarife.js'));
  const { TARIFE, NAECHSTER } = await import('../../konto/js/tarife.js');
  for (const [plan, g] of Object.entries(GRENZEN)) {
    const m = new RegExp(`${plan}: Object\\.freeze\\(\\{ name: '[A-Za-z]+', grenze: (\\d+) \\}\\)`).exec(quelle);
    assert.ok(m, `tarife.js: Tarif ${plan} fehlt`);
    assert.equal(Number(m[1]), g.rechnungenMonat, `tarife.js: Grenze ${plan} weicht vom Server ab`);
    assert.equal(TARIFE[plan].grenze, g.rechnungenMonat);
  }
  assert.deepEqual(Object.keys(TARIFE).sort(), Object.keys(GRENZEN).sort());
  assert.deepEqual({ ...NAECHSTER }, { free: 'plus', plus: 'pro' });
  assert.deepEqual(TARIFE.free.name + TARIFE.plus.name + TARIFE.pro.name, 'FreePlusPro');
  // Die drei Module holen die Tarife aus tarife.js und haben keine eigenen Grenzen mehr
  for (const datei of ['dashboard-logik.js', 'einrichtung-logik.js', 'cloud-bruecke.js']) {
    const text = lies(join(KONTO, 'js', datei));
    assert.match(text, /import \{ TARIFE, NAECHSTER(, [A-Za-z_, ]+)? \} from '\.\/tarife\.js'/, `${datei}: Import aus tarife.js fehlt`);
    assert.doesNotMatch(text, /grenze: \d+/, `${datei}: eigene Tarifgrenze`);
    assert.doesNotMatch(text, /name: '(Free|Plus|Pro)'/, `${datei}: eigener Tarifname`);
  }
  const js = lies(join(KONTO, 'js', 'dashboard-logik.js'));
  assert.match(js, /export \{ TARIFE, NAECHSTER \}/);
  // Backup-Karte gekürzt (weniger Text): „2 von 3 diesen Monat gesichert“
  assert.match(js, /diesen Monat gesichert/);
  assert.doesNotMatch(js, /unbegrenzt/);
  assert.doesNotMatch(js, /'Free' : \(/, 'alte Planlogik free/Plus');
});

// ---------- Marke, Modus und Auth-Muster (Anmelde-Seiten verkaufsreif) ----------
const AUTH = ['anmelden.html', 'registrieren.html', 'passwort-vergessen.html', 'passwort-neu.html', 'bestaetigen.html', 'einladung.html'];

test('Saldwell-Zeichen im Kopf und als Favicon auf allen Konto-Seiten (kein Beleg-Symbol mehr)', () => {
  assert.ok(existsSync(join(KONTO, 'img', 'saldwell-zeichen.svg')));
  assert.ok(existsSync(join(KONTO, 'img', 'apple-touch-icon.png')));
  for (const name of htmlDateien) {
    const html = lies(join(KONTO, name));
    assert.match(html, /<link rel="icon" href="\/konto\/img\/saldwell-zeichen\.svg" type="image\/svg\+xml">/, `${name}: Favicon`);
    assert.match(html, /class="k-marke-zeichen" aria-hidden="true"><svg class="k-logo" viewBox="0 0 32 32">/, `${name}: Logo im Kopf`);
    const kopf = html.slice(html.indexOf('<header class="k-kopf">'), html.indexOf('</header>'));
    assert.doesNotMatch(kopf, /M4 2v20l3-2 3 2/, `${name}: altes Beleg-Symbol im Kopf`);
    assert.doesNotMatch(html.slice(0, html.indexOf('</head>')), /M4 2v20l3-2 3 2/, `${name}: altes Beleg-Favicon`);
  }
});

test('thema.js: klassisches Skript im head vor allen Stylesheets, liest den Schlüssel der App', () => {
  for (const name of htmlDateien) {
    const html = lies(join(KONTO, name));
    const iThema = html.indexOf('<script src="/konto/js/thema.js"></script>');
    assert.ok(iThema > 0, `${name}: thema.js fehlt`);
    assert.ok(iThema < html.indexOf('rel="stylesheet"'), `${name}: thema.js muss vor den Stylesheets stehen`);
    assert.ok(iThema < html.indexOf('</head>'));
  }
  const js = lies(join(KONTO, 'js', 'thema.js'));
  assert.match(js, /'rechnungen:theme'/);
  assert.match(js, /=== 'dark' \? 'dark' : 'light'/, 'ohne Schlüssel hell wie die App');
  assert.doesNotMatch(js, /\bimport\b|\bexport\b/, 'kein Modul (muss synchron laufen)');
});

test('konto.css und Zusatz-Stylesheets erzwingen beide Modi über data-theme', () => {
  const css = lies(join(KONTO, 'css', 'konto.css'));
  assert.match(css, /:root\[data-theme="dark"\] \{/);
  assert.match(css, /:root:not\(\[data-theme="light"\]\)/);
  for (const datei of readdirSync(join(KONTO, 'css'))) {
    const inhalt = lies(join(KONTO, 'css', datei));
    // Jede System-Regel für dunkel braucht ein Gegenstück für data-theme="dark"
    const system = (inhalt.match(/:root:not\(\[data-theme="light"\]\) \.[\w-]+/g) ?? []).filter((s) => !s.endsWith(' .k-'));
    for (const regel of system) {
      const klasse = regel.split(' ').pop();
      assert.ok(inhalt.includes(`:root[data-theme="dark"] ${klasse}`), `${datei}: ${klasse} fehlt für data-theme="dark"`);
    }
  }
});

test('Auth-Seiten: Modus-Knopf, Linkzeile auf einer Grundlinie, Fußzeile mit saldwell.com', () => {
  for (const name of AUTH) {
    const html = lies(join(KONTO, name));
    assert.match(html, /data-thema-knopf aria-label="Dunkles Design einschalten"/, `${name}: Modus-Knopf`);
    assert.match(html, /href="\/konto\/css\/bewegung\.css"/, `${name}: bewegung.css`);
  }
  for (const name of htmlDateien) {
    const html = lies(join(KONTO, name));
    assert.match(html, /href="https:\/\/saldwell\.com\/datenschutz\.html"[^>]*>Datenschutz</, `${name}: Datenschutz`);
    assert.match(html, /href="https:\/\/saldwell\.com\/nutzungsbedingungen\.html"[^>]*>AGB</, `${name}: AGB`);
    assert.match(html, /href="https:\/\/saldwell\.com\/impressum\.html"[^>]*>Impressum</, `${name}: Impressum`);
    assert.doesNotMatch(html, /saldwell\.de\/(?:agb|datenschutz|impressum)/, `${name}: alte Rechtslinks`);
  }
  const css = lies(join(KONTO, 'css', 'konto.css'));
  assert.match(css, /\.k-links \{[^}]*align-items: baseline/, 'Frage und Link auf einer Grundlinie');
  assert.match(css, /\.k-links > \* \{[^}]*min-height: 44px/, 'beide Teile gleich hoch (44 px)');
});

test('Cloud-Brücke: Konto-Knopf in der Kopfzeile der App, kein schwebendes Abzeichen über Formular oder Leiste', () => {
  const js = lies(join(KONTO, 'js', 'cloud-bruecke.js'));
  assert.match(js, /querySelector\('\.topbar-actions'\)/);
  // Ohne Sitzung kein Gastzustand mehr: weiter zur Anmeldung, danach zurück an dieselbe Stelle
  assert.doesNotMatch(js, /sw-konto--anmelden|zeigeAnmelden/);
  assert.match(js, /import \{ zurAnmeldung as zurAnmeldungWeg \} from '\.\/anmelde-weg\.js'/);
  assert.match(js, /menueKonto\(\)/, 'angemeldet: Cloud-Stand im Menü „Mehr“');
  const css = lies(join(KONTO, 'css', 'bruecke.css'));
  assert.doesNotMatch(css, /\.sw-cloud \{/, 'altes schwebendes Abzeichen');
  // Schwebend nur als Ausnahme ohne Kopfzeile
  const fest = [...css.matchAll(/([^{}]+)\{[^}]*position: fixed/g)].map((m) => m[1].trim());
  assert.ok(fest.every((s) => !s.includes('.sw-konto') || s.includes('sw-konto--schwebend')), fest.join(' | '));
});

// ---------- Runde 2: Kopf, Navigation, Fuß, Seitengerüst ----------
const NACH_LOGIN = ['index.html', 'rechnungen.html', 'kunden.html', 'angebote.html', 'serien.html', 'archiv.html', 'export.html', 'team.html', 'einstellungen.html', 'willkommen.html', 'senden.html', 'datev.html', 'cloud.html'];
const MIT_NAV = NACH_LOGIN.filter((n) => !['einstellungen.html', 'willkommen.html'].includes(n));

test('Nach dem Login: Modus-Knopf (Mond/Sonne) im Kopf, schon im HTML (kein Springen)', () => {
  for (const name of NACH_LOGIN) {
    const html = lies(join(KONTO, name));
    const kopf = html.slice(html.indexOf('<header class="k-kopf">'), html.indexOf('</header>'));
    assert.match(kopf, /class="k-kopf-aktionen"/, `${name}: Aktionen im Kopf`);
    assert.match(kopf, /class="[^"]*k-thema-knopf k-kopf-thema" data-thema-knopf aria-label="Dunkles Design einschalten"/, `${name}: Modus-Knopf`);
    assert.match(kopf, /k-thema-mond/, `${name}: Mond`);
    assert.match(kopf, /k-thema-sonne/, `${name}: Sonne`);
  }
  for (const name of MIT_NAV) {
    const html = lies(join(KONTO, name));
    assert.match(html, /<body class="k-seite k-seite--nav">/, `${name}: Navigation-Gerüst ab dem ersten Bild`);
    assert.match(html, /<nav class="k-nav" id="k-nav" aria-label="Bereiche"><\/nav>/, `${name}: nav#k-nav im HTML`);
  }
  // thema.js verbindet auch später eingefügte Knöpfe (Blatt „Mehr“) über einen Klick-Lauscher
  const js = lies(join(KONTO, 'js', 'thema.js'));
  assert.match(js, /closest\('\[data-thema-knopf\]'\)/);
});

test('Darstellung nur unter Einstellungen: kein Modus-Knopf in Kopf oder Blatt „Mehr“', () => {
  const js = lies(join(KONTO, 'js', 'navigation.js'));
  assert.doesNotMatch(js, /themaZeile|data-thema-knopf/);
  assert.match(js, /\{ id: 'einstellungen', text: 'Einstellungen', href: '\/konto\/einstellungen\.html', stb: true \}/);
  const css = lies(join(KONTO, 'css', 'navigation.css'));
  assert.match(css, /\.k-seite--nav \.k-kopf-thema \{ display: none; \}/);
  assert.match(lies(join(KONTO, 'einstellungen.html')), /class="k-knopf k-knopf--zweit k-knopf--klein e-thema" data-thema-knopf/);
});

test('Konto-Kopf: Marke ohne Namen unter 420 px, Firmenwahl mit Ellipse und Mindestbreite', () => {
  const nav = lies(join(KONTO, 'css', 'navigation.css'));
  assert.match(nav, /@media \(max-width: 419\.98px\) \{\s*\.k-seite--nav \.k-marke-name \{ display: none; \}/, 'statisch, nicht erst mit firmenwahl.css');
  const fw = lies(join(KONTO, 'css', 'firmenwahl.css'));
  assert.match(fw, /\.k-fw-name \{[^}]*min-width: 3\.5em;[^}]*text-overflow: ellipsis/);
  assert.match(fw, /\.k-fw-knopf \{ min-height: 44px; \}/, 'Touch: so hoch wie der Modus-Knopf');
  assert.match(fw, /\.mit-firmenwahl \.k-marke-name \{ display: none; \}/);
});

test('Seitengerüst gegen Layout-Sprünge: Kopf fest hoch, Fußzeile unter dem sichtbaren Bereich', () => {
  const css = lies(join(KONTO, 'css', 'navigation.css'));
  assert.match(css, /\.k-seite--nav \.k-kopf-aktionen \{ min-height: 36px; flex: 1 1 auto; justify-content: flex-end; \}/);
  assert.match(css, /\.k-seite--nav \.k-kopf-aktionen \{ min-height: 44px; \}/);
  // svh statt dvh: ändert sich beim Scrollen nicht, die Tab-Leiste bleibt ruhig
  assert.match(css, /\.k-seite--nav \.k-haupt \{ min-height: calc\(100svh - var\(--k-kopf-hoehe\)\); \}/);
  assert.doesNotMatch(css, /backdrop-filter:/);
  assert.match(css, /\.k-nav-email \{ min-height: 20px; \}/);
  assert.doesNotMatch(css, /\.k-nav-email:empty \{ display: none; \}/);
  // Einrichtungs-Karte: Platzhalter nur, wenn sie auf diesem Gerät zuletzt sichtbar war
  const ein = lies(join(KONTO, 'js', 'einrichtung-karte.js'));
  assert.match(ein, /localStorage\.getItem\(AUS_KEY\) === '0'/);
  assert.match(ein, /if \(warSichtbar\(\) && !container\.querySelector\('\.ei-laedt'\)\) \{/);
  const platz = lies(join(KONTO, 'js', 'einrichtung-platz.js'));
  assert.match(platz, /getItem\('saldwell:einrichtung:aus'\) === '0'/);
});

test('Trefferflächen: Textlinks außerhalb von Fließtext mindestens 24 px, auf Touch 44 px', () => {
  const css = lies(join(KONTO, 'css', 'konto.css'));
  assert.match(css, /\.k-fuss a \{ display: inline-flex;[^}]*min-height: 24px;/);
  assert.match(css, /\.k-fuss a, \.k-label-zeile \.k-link, \.u-kopfzeile \.k-link \{ --k-ziel: 24px; position: relative; \}/);
  assert.match(css, /inset: min\(0px, calc\(50% - var\(--k-ziel\) \/ 2\)\)/);
  assert.match(css, /\.k-fuss a, \.k-label-zeile \.k-link, \.u-kopfzeile \.k-link \{ --k-ziel: 44px; \}/);
  assert.match(css, /\.k-fuss a \{ display: inline-flex; align-items: center; justify-content: center; min-height: 44px; min-width: 44px; padding: 0 4px; \}/);
});

test('Cloud-Brücke bei 280 px: Ampel überdeckt „Saldwell“ nicht (Angebote/Serien-Knopf weicht)', () => {
  const css = lies(join(KONTO, 'css', 'bruecke.css'));
  assert.match(css, /@media \(max-width: 320px\) \{ \.topbar-actions \.sw-mehr \{ display: none; \} \}/);
});

// ---------- Registrierung: Passwort wiederholen, Stärke, Konto schon vorhanden, Bestätigung → Anmeldung ----------
test('Registrierung und neues Passwort: Wiederholen-Feld mit eigenem Auge und Stärke-Anzeige', () => {
  for (const name of ['registrieren.html', 'passwort-neu.html']) {
    const html = lies(join(KONTO, name));
    assert.equal((html.match(/type="password" autocomplete="new-password"/g) ?? []).length, 2, `${name}: zwei new-password-Felder`);
    assert.match(html, /<label class="k-label" for="passwort2">(?:Neues )?Passwort wiederholen<\/label>/, `${name}: Label`);
    assert.match(html, /data-passwort-fuer="passwort2"/, `${name}: Auge fürs Wiederholen`);
    assert.match(html, /id="passwort2-hinweis" aria-live="polite" hidden/, `${name}: Hinweis Wiederholen`);
    assert.match(html, /<div class="k-staerke" id="passwort-staerke" data-stufe="leer">/, `${name}: Stärke-Anzeige`);
    assert.equal((html.match(/<div class="k-staerke-balken" aria-hidden="true">(?:<span><\/span>){4}<\/div>/g) ?? []).length, 1, `${name}: 4 Segmente`);
    assert.match(html, /class="k-feld-hinweis k-staerke-wort" id="passwort-hinweis" aria-live="polite"/, `${name}: Wort mit aria-live`);
  }
  for (const name of ['registrieren.js', 'passwort-neu.js']) {
    const js = lies(join(KONTO, 'js', name));
    assert.match(js, /from '\.\/passwort-staerke\.js'/, `${name}: Stärke-Modul`);
    assert.match(js, /bindeStaerke\(passwort, document\.getElementById\('passwort-staerke'\)/, `${name}: Anzeige verbunden`);
    assert.match(js, /wiederholungBinden\(passwort, passwort2,/, `${name}: Wiederholung geprüft`);
  }
  const formular = lies(join(KONTO, 'js', 'formular.js'));
  // Der Text steht seit den Feldfehlern nach Untitled UI direkt unter dem Wiederholen-Feld (wiederholungBinden)
  assert.match(formular, /TEXT_UNGLEICH = 'Die Passwörter stimmen nicht überein\.'/, 'Text am Feld');
  assert.match(formular, /addEventListener\('blur'/, 'Prüfung nach dem Verlassen des Feldes');
  const css = lies(join(KONTO, 'css', 'konto.css'));
  assert.match(css, /\/\* Passwort-Stärke \(Registrierung\) \*\//);
  assert.match(css, /\.k-staerke\[data-stufe="1"\] \{ --k-staerke-farbe: var\(--error\); \}/);
});

test('Registrierung: schickt zustimmung:true und weiter, 409 email_taken führt zur Anmeldung', () => {
  const html = lies(join(KONTO, 'registrieren.html'));
  assert.match(html, /<div class="k-schon-konto" id="email-vorhanden" role="status" hidden>/);
  assert.match(html, /Mit dieser E-Mail gibt es schon ein Konto\./);
  assert.match(html, /id="vorhanden-anmelden" href="\/konto\/anmelden\.html">Anmelden</);
  assert.match(html, /id="vorhanden-vergessen" href="\/konto\/passwort-vergessen\.html">Passwort vergessen\?</);
  const js = lies(join(KONTO, 'js', 'registrieren.js'));
  assert.match(js, /zustimmung: true/);
  assert.match(js, /if \(weiter\) body\.weiter = weiter;/);
  assert.match(js, /sicheresZiel\(params\.get\('weiter'\), ''\)/);
  assert.match(js, /e\.code === 'email_taken'\) \{ zeigeVorhanden\(mail\); return; \}/);
  assert.match(js, /anmeldeAdresse\(\{ email: mail, weiter \}\)/);
  assert.match(js, /seite: '\/konto\/passwort-vergessen\.html'/);
});

test('Bestätigen: meldet direkt an, schon bestätigt zur Anmeldung, Fehler mit neuem Link', () => {
  const html = lies(join(KONTO, 'bestaetigen.html'));
  assert.match(html, /<h1 class="k-titel" id="titel-erfolg">E-Mail bestätigt<\/h1>/);
  assert.match(html, /Du bist angemeldet\. Gleich geht es weiter\./);
  assert.match(html, /id="erfolg-weiter" href="\/konto\/">Weiter zu meinem Konto</);
  // Schon bestätigt: Knopf zur Anmeldung
  assert.match(html, /id="ansicht-schon"[\s\S]*Schon bestätigt[\s\S]*id="schon-anmelden" href="\/konto\/anmelden\.html\?bestaetigt=1">Zur Anmeldung</);
  // Link abgelaufen oder ungültig: neuen Link direkt hier anfordern, Statuszeile mit reserviertem Platz
  assert.match(html, /id="ansicht-fehler"[\s\S]*<form class="k-formular" id="formular" novalidate>[\s\S]*type="email"[\s\S]*Neuen Link senden/);
  assert.match(html, /class="k-klein k-status-platz" id="gesendet" role="status"/);
  assert.doesNotMatch(html, /passwort-vergessen/);
  const js = lies(join(KONTO, 'js', 'bestaetigen.js'));
  assert.ok(js.indexOf("get('weiter')") < js.indexOf('const token = tokenAusHash()'), 'weiter vor dem Entfernen des Fragments lesen');
  assert.ok(js.indexOf('merkeAus(teile)') < js.indexOf('const token = tokenAusHash()'), 'Merker vor dem Entfernen des Fragments lesen');
  assert.match(js, /if \(!antwort\?\.angemeldet\)/);
  assert.match(js, /anmeldeAdresse\(\{ email: antwort\?\.email \?\? '', weiter, bestaetigt: true \}\)/);
  assert.match(js, /const ziel = sicheresZiel\(weiter\);/);
  assert.match(js, /setTimeout\(\(\) => location\.replace\(ziel\), AUTOMATISCH_MS\)/);
  assert.match(js, /api\('POST', '\/api\/konto\/bestaetigung-anfordern', body\)/);
});

test('Registrierung: Postfach-Ansicht nennt die Löschung nach 7 Tagen, Website-Merker gehen mit', () => {
  const html = lies(join(KONTO, 'registrieren.html'));
  assert.match(html, /id="ansicht-erfolg"[\s\S]*Ohne Bestätigung löschen wir das Konto nach 7 Tagen\./);
  const js = lies(join(KONTO, 'js', 'registrieren.js'));
  assert.match(js, /merkeAus\(params\);/);
  assert.match(js, /if \(plan\) body\.plan = plan;/);
  assert.match(js, /if \(von\) body\.von = von;/);
  assert.match(js, /locale: aktuelleSprache\(\)/);
});

test('Neues Passwort: abgelaufener Link fordert direkt einen neuen an', () => {
  const html = lies(join(KONTO, 'passwort-neu.html'));
  assert.match(html, /id="ansicht-fehler"[\s\S]*id="formular-neu"[\s\S]*type="email"[\s\S]*Neuen Link anfordern<\/button>/);
  assert.match(html, /class="k-klein k-status-platz" id="neu-status"/);
  const js = lies(join(KONTO, 'js', 'passwort-neu.js'));
  assert.match(js, /api\('POST', '\/api\/konto\/passwort-vergessen', \{ email: email\.value\.trim\(\) \}\)/);
});

test('Das war ich nicht: eigene Seite, erst nach Klick, dann zu „Neues Passwort“', () => {
  const html = lies(join(KONTO, 'email-zurueck.html'));
  assert.match(html, /src="\/konto\/js\/email-zurueck\.js"/);
  assert.match(html, /src="\/konto\/js\/sprache\.js"/);
  assert.match(html, /Änderung rückgängig machen<\/button>/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
  const js = lies(join(KONTO, 'js', 'email-zurueck.js'));
  assert.match(js, /const token = tokenAusHash\(\);/);
  // Erst beim Absenden (Klick) an den Server, nicht beim Laden
  assert.match(js, /beimAbsenden\([\s\S]*api\('POST', '\/api\/konto\/email-zuruecksetzen', \{ token \}\)/);
  assert.match(js, /\/konto\/passwort-neu\.html#token=\$\{antwort\.resetToken\}/);
  assert.doesNotMatch(js, /innerHTML/);
});

test('Sprache aus ?lang=: merken, aus der Adresse entfernen, Unbekanntes ignorieren', () => {
  const js = lies(join(KONTO, 'js', 'sprache.js'));
  assert.match(js, /function langAusAdresse\(\)/);
  assert.match(js, /istSprache\(wert\) \? wert : null/);
  assert.match(js, /url\.searchParams\.delete\('lang'\)/);
  assert.match(js, /history\.replaceState\(/);
  assert.match(js, /let sprache = langAusAdresse\(\) \?\? lies\(\);/);
});

test('Anmelden: E-Mail aus der Adresse, ruhige Erfolgszeile, Link zur Registrierung', () => {
  const html = lies(join(KONTO, 'anmelden.html'));
  assert.match(html, /<p class="k-bestaetigt" id="bestaetigt" role="status" hidden>.*E-Mail bestätigt\. Melde dich an\./);
  assert.match(html, /<span>Noch kein Konto\?<\/span> <a class="k-link" id="link-registrieren" href="\/konto\/registrieren\.html">Kostenlos registrieren<\/a>/);
  const js = lies(join(KONTO, 'js', 'anmelden.js'));
  assert.match(js, /params\.get\('email'\)/);
  assert.match(js, /passwort\.focus\(\)/);
  assert.match(js, /params\.get\('bestaetigt'\) === '1'/);
  assert.match(js, /link\.search = `\?weiter=\$\{encodeURIComponent\(ziel\)\}`/);
  const vergessen = lies(join(KONTO, 'js', 'passwort-vergessen.js'));
  assert.match(vergessen, /new URLSearchParams\(location\.search\)\.get\('email'\)/);
});

test('Anmelden ohne bestätigte E-Mail: ruhiger Hinweis am Formular mit „Mail erneut senden“', () => {
  const html = lies(join(KONTO, 'anmelden.html'));
  // kein farbiger Meldungsbalken, sondern der ruhige Block wie „Schon ein Konto“ bei der Registrierung
  assert.match(html, /<div class="k-schon-konto" id="unbestaetigt" hidden>\s*<p class="k-schon-konto-text">Bestätige zuerst deine E-Mail\.<\/p>/);
  assert.match(html, /<button type="button" class="k-knopf k-knopf--zweit k-knopf--klein" id="unbestaetigt-senden">Mail erneut senden<\/button>/);
  assert.match(html, /id="unbestaetigt-status" role="status" aria-live="polite"/);
  assert.ok(html.indexOf('id="unbestaetigt"') < html.indexOf('<form'), 'Hinweis steht über dem Formular, nicht darin');
  const js = lies(join(KONTO, 'js', 'anmelden.js'));
  assert.match(js, /e\.code === 'email_unverified'\) \{ zeigeUnbestaetigt\(mail\); return; \}/);
  assert.match(js, /api\('POST', '\/api\/konto\/bestaetigung-anfordern', body\)/);
  assert.match(js, /if \(ziel !== '\/konto\/'\) body\.weiter = ziel;/);

  const reg = lies(join(KONTO, 'registrieren.html'));
  assert.match(reg, /<button type="button" class="k-textknopf" id="erfolg-erneut">Erneut senden<\/button>/);
  assert.match(reg, /<p class="k-klein k-postfach-status" id="erfolg-status" role="status" aria-live="polite"><\/p>/);
  const regJs = lies(join(KONTO, 'js', 'registrieren.js'));
  assert.match(regJs, /api\('POST', '\/api\/konto\/bestaetigung-anfordern', body\)/);
  assert.match(regJs, /registriertMail = mail;/);

  const formular = lies(join(KONTO, 'js', 'formular.js'));
  assert.match(formular, /TEXT_MAIL_UNTERWEGS = 'Neue Mail ist unterwegs\. Schau auch im Spam-Ordner nach\.'/);
  assert.match(formular, /SPERRE_ERNEUT_MS = 60 \* 1000/);
});

test('Postfach-Ansicht nach der Registrierung: Anbieter-Knopf, Erneut senden, Ändern, Zurück zur Anmeldung', () => {
  const html = lies(join(KONTO, 'registrieren.html'));
  const a = html.indexOf('id="ansicht-erfolg"');
  const ansicht = html.slice(a, html.indexOf('</section>', a));
  assert.match(ansicht, /<span class="k-symbol" aria-hidden="true"><span class="k-ikon-platz" data-ikon="mail"><\/span><\/span>/);
  assert.match(ansicht, /<h1 class="k-titel" id="titel-erfolg">Bestätige deine E-Mail<\/h1>/);
  assert.match(ansicht, /Wir haben dir einen Link an <strong class="k-postfach-adresse" id="erfolg-email"><\/strong> geschickt\. Klick darauf, um dein Konto freizuschalten\./);
  // Anbieter-Knopf: neuer Tab ohne Opener und Referrer, Hinweis für Screenreader, erst per Skript sichtbar
  assert.match(ansicht, /<a class="k-knopf k-knopf--block" id="erfolg-anbieter" target="_blank" rel="noopener noreferrer" hidden>/);
  assert.match(ansicht, /<span class="k-nur-sr">\(öffnet in neuem Tab\)<\/span>/);
  assert.match(ansicht, /<a class="k-knopf k-knopf--block" id="erfolg-anmelden" href="\/konto\/anmelden\.html">Zur Anmeldung<\/a>/);
  assert.match(ansicht, /<span>Keine Mail bekommen\?<\/span> <button type="button" class="k-textknopf" id="erfolg-erneut">Erneut senden<\/button>/);
  assert.match(ansicht, /<span>Falsche Adresse\?<\/span> <button type="button" class="k-textknopf" id="erfolg-aendern">Ändern<\/button>/);
  assert.match(ansicht, /<p class="k-klein">Schau auch im Spam-Ordner nach\.<\/p>/);
  assert.match(ansicht, /<p class="k-nur-sr" id="erfolg-ansage" aria-live="polite"><\/p>/);
  assert.match(ansicht, /<a class="k-link k-postfach-zurueck" id="erfolg-zurueck" href="\/konto\/anmelden\.html" hidden><span class="k-ikon-platz k-ikon--sm" data-ikon="arrow-left"><\/span>Zurück zur Anmeldung<\/a>/);
  assert.ok(ansicht.indexOf('erfolg-anbieter') < ansicht.indexOf('erfolg-erneut'), 'Hauptknopf vor den Textknöpfen');
  assert.ok(ansicht.indexOf('erfolg-erneut') < ansicht.indexOf('erfolg-zurueck'), 'Zurück ganz unten');
  assert.doesNotMatch(ansicht, /k-knopf--zweit|k-knopf--geist/, 'kein zweiter großer Knopf');

  const js = lies(join(KONTO, 'js', 'registrieren.js'));
  assert.match(js, /import \{ mailAnbieter \} from '\.\/mail-anbieter\.js';/);
  assert.match(js, /`\$\{anbieter\.name\} öffnen`/);
  assert.match(js, /knopf\.hidden = !anbieter;/);
  assert.match(js, /getElementById\('erfolg-anmelden'\)\.hidden = Boolean\(anbieter\);/);
  assert.match(js, /getElementById\('erfolg-zurueck'\)\.hidden = !anbieter;/);
  assert.match(js, /getElementById\('erfolg-email'\)\.textContent = mail;/);
  assert.match(js, /countdown: \(zeit\) => `Erneut senden in \$\{zeit\}`/);
  assert.match(js, /statusText: 'Neue Mail ist unterwegs\.'/);
  assert.match(js, /ansage: document\.getElementById\('erfolg-ansage'\)/);
  // Ändern: zurück zum Formular, E-Mail vorbefüllt und fokussiert, Passwörter leer
  const aendern = js.slice(js.indexOf("getElementById('erfolg-aendern')"));
  assert.match(aendern, /email\.value = registriertMail;/);
  assert.match(aendern, /passwort\.value = '';\s*passwort2\.value = '';/);
  assert.match(aendern, /zeigeAnsicht\(document\.getElementById\('ansicht-erfolg'\), document\.getElementById\('ansicht-formular'\)\);\s*email\.focus\(\);/);
  assert.doesNotMatch(js, /innerHTML/);

  const css = lies(join(KONTO, 'css', 'konto.css'));
  assert.match(css, /\/\* Postfach-Ansicht nach Registrierung \*\//);
  assert.match(css, /\.k-textknopf\[aria-disabled="true"\]/);
  assert.match(css, /\.k-textknopf \{ --k-ziel: 44px; \}/);
});

test('erneutSendenKnopf: Statuszeile, Knopf gesperrt bis die Sperre abläuft, Fehler geben ihn sofort frei', async () => {
  // Kleiner Ersatz für DOM und bewegung.js-Animation (einblenden braucht nur classList und offsetWidth)
  const { erneutSendenKnopf, TEXT_MAIL_UNTERWEGS } = await import('../../konto/js/formular.js');
  const element = () => {
    const klassen = new Set();
    return {
      textContent: '', disabled: false, offsetWidth: 0, attribute: {}, hoerer: null,
      classList: { add: (k) => klassen.add(k), remove: (...k) => k.forEach((x) => klassen.delete(x)) },
      setAttribute(n, v) { this.attribute[n] = v; }, removeAttribute(n) { delete this.attribute[n]; },
      addEventListener(_typ, fn) { this.hoerer = fn; },
    };
  };
  const knopf = element();
  const status = element();
  let aufrufe = 0;
  let fehler = null;
  erneutSendenKnopf(knopf, status, async () => { aufrufe += 1; if (fehler) throw fehler; }, { sperreMs: 20 });
  await knopf.hoerer();
  assert.equal(aufrufe, 1);
  assert.equal(status.textContent, TEXT_MAIL_UNTERWEGS);
  assert.equal(knopf.disabled, true);
  await knopf.hoerer(); // gesperrt: kein zweiter Aufruf
  assert.equal(aufrufe, 1);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(knopf.disabled, false);
  fehler = Object.assign(new Error('x'), { code: 'rate_limited', status: 429 });
  await knopf.hoerer();
  assert.equal(aufrufe, 2);
  assert.match(status.textContent, /Zu viele Versuche/);
  assert.equal(knopf.disabled, false);
});

test('erneutSendenKnopf mit Countdown: zählt sichtbar herunter, bleibt fokussierbar, sagt nur Start und Ende an', async () => {
  const { erneutSendenKnopf, restZeit, TEXT_ERNEUT_FREI } = await import('../../konto/js/formular.js');
  assert.equal(restZeit(60000), '1:00');
  assert.equal(restZeit(59000), '0:59');
  assert.equal(restZeit(58001), '0:59');
  assert.equal(restZeit(5000), '0:05');
  assert.equal(restZeit(-1), '0:00');
  const element = (text = '') => {
    const klassen = new Set();
    return {
      textContent: text, disabled: false, offsetWidth: 0, attribute: {}, hoerer: null,
      classList: { add: (k) => klassen.add(k), remove: (...k) => k.forEach((x) => klassen.delete(x)) },
      setAttribute(n, v) { this.attribute[n] = v; }, removeAttribute(n) { delete this.attribute[n]; },
      addEventListener(_typ, fn) { this.hoerer = fn; },
    };
  };
  const knopf = element('Erneut senden');
  const status = element();
  const ansage = element();
  let aufrufe = 0;
  erneutSendenKnopf(knopf, status, async () => { aufrufe += 1; }, {
    sperreMs: 2500, statusText: 'Neue Mail ist unterwegs.', countdown: (z) => `Erneut senden in ${z}`, ansage,
  });
  await knopf.hoerer();
  assert.equal(aufrufe, 1);
  assert.equal(status.textContent, 'Neue Mail ist unterwegs.');
  assert.equal(knopf.textContent, 'Erneut senden in 0:03');
  assert.equal(knopf.disabled, false, 'nicht disabled: Fokus bleibt am Knopf');
  assert.equal(knopf.attribute['aria-disabled'], 'true');
  assert.equal(ansage.textContent, '', 'keine Ansage je Sekunde');
  await knopf.hoerer(); // gesperrt: kein zweiter Aufruf
  assert.equal(aufrufe, 1);
  await new Promise((r) => setTimeout(r, 1100));
  assert.match(knopf.textContent, /^Erneut senden in 0:0[12]$/);
  assert.equal(ansage.textContent, '');
  await new Promise((r) => setTimeout(r, 2100));
  assert.equal(knopf.textContent, 'Erneut senden');
  assert.equal(knopf.attribute['aria-disabled'], undefined);
  assert.equal(ansage.textContent, TEXT_ERNEUT_FREI);
  await knopf.hoerer();
  assert.equal(aufrufe, 2);
  assert.equal(ansage.textContent, '', 'Ansage beim neuen Start geleert');
});
