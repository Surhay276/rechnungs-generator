// Gemeinsame Navigation der angemeldeten Konto-Seiten: konto/js/navigation.js und konto/css/navigation.css.
// Statische Prüfungen: jede Seite bindet Stil und Skript genau einmal ein, reserviert den Platz
// (body.k-seite--nav, leeres nav#k-nav) und alle Ziele der Navigation gibt es unter konto/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO = join(REPO_ROOT, 'konto');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const SEITEN = ['rechnungen.html', 'kunden.html', 'angebote.html', 'serien.html', 'archiv.html', 'export.html', 'team.html', 'senden.html', 'datev.html', 'cloud.html'];
const NAV_JS = lies(join(KONTO, 'js', 'navigation.js'));
const NAV_CSS = lies(join(KONTO, 'css', 'navigation.css'));
const STIL = '<link rel="stylesheet" href="/konto/css/navigation.css">';
const SKRIPT = '<script type="module" src="/konto/js/navigation.js"></script>';

const anzahl = (text, teil) => text.split(teil).length - 1;

for (const name of SEITEN) {
  const H = lies(join(KONTO, name));

  test(`${name}: Navigation einmal im head, Platz reserviert, kein alter Rücksprung`, () => {
    const kopfEnde = H.indexOf('</head>');
    assert.equal(anzahl(H, STIL), 1, 'navigation.css');
    assert.equal(anzahl(H, SKRIPT), 1, 'navigation.js');
    assert.ok(H.indexOf(STIL) < kopfEnde && H.indexOf(SKRIPT) < kopfEnde, 'beides im head');
    assert.ok(H.indexOf('/konto/css/konto.css') < H.indexOf(STIL), 'nach konto.css');
    assert.match(H, /<body class="k-seite k-seite--nav">/);
    assert.equal(anzahl(H, '<nav class="k-nav" id="k-nav" aria-label="Bereiche"></nav>'), 1);
    // nav direkt nach dem Kopf
    assert.match(H, /<\/header>\s*<nav class="k-nav" id="k-nav"/);
    assert.doesNotMatch(H, /href="\/konto\/">Übersicht<\/a>/);
    // Die Seiten-Skripte schreiben weiter in #email
    assert.match(H, /id="email"/);
  });
}

test('navigation.js: kein innerHTML, keine Gedankenstriche, API über api.js', () => {
  assert.doesNotMatch(NAV_JS, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/);
  assert.doesNotMatch(NAV_JS, /[–—]/);
  assert.doesNotMatch(NAV_CSS, /[–—]/);
  assert.match(NAV_JS, /import \{ api \} from '\.\/api\.js'/);
  // fetch nur im Vorladen (eine Stelle, nie an die API)
  assert.equal(anzahl(NAV_JS, 'fetch('), 1);
  assert.match(NAV_JS, /const hole = \(url\) => fetch\(url, \{ credentials: 'same-origin', priority: 'low' \}\)/);
  assert.doesNotMatch(NAV_JS, /fetch\([^)]*\/api\//);
});

test('navigation.js: jedes Ziel gibt es unter konto/, Neue Rechnung führt in den Editor', () => {
  const hrefs = [...NAV_JS.matchAll(/href: '([^']+)'/g)].map((m) => m[1]);
  const konto = hrefs.filter((h) => h.startsWith('/konto/'));
  assert.ok(konto.length >= 8, 'acht Bereiche');
  for (const h of konto) {
    const ohneAnker = h.split('#')[0];
    const datei = ohneAnker === '/konto/' ? 'index.html' : ohneAnker.slice('/konto/'.length);
    assert.ok(existsSync(join(KONTO, datei)), `${h} fehlt`);
  }
  // Neue Rechnung: direkter Weg in einen frischen Entwurf (web/js/start.js wertet ?neu= aus)
  // außerhalb von /konto/ nur der Editor und der Sprunglink „Zum Inhalt“
  for (const h of hrefs.filter((x) => !x.startsWith('/konto/') && x !== '#inhalt')) assert.equal(h, '/?neu=rechnung');
  assert.match(NAV_JS, /klasse: 'k-sprunglink', href: '#inhalt', text: 'Zum Inhalt'/);
  // beide Wege zur neuen Rechnung sind schreibend markiert
  assert.equal(anzahl(NAV_JS, "href: '/?neu=rechnung', 'data-schreibt': true"), 1);
  assert.match(NAV_JS, /'aria-label': 'Neue Rechnung'[^\n]*'data-schreibt': true/);
});

test('navigation.js: Rollen, Blatt, Abmelden und Schnittstelle', () => {
  assert.match(NAV_JS, /'konto:firma'/);
  assert.match(NAV_JS, /dataset\.rolle/);
  assert.match(NAV_JS, /showModal\(\)/);
  assert.match(NAV_JS, /'cancel'/);
  assert.match(NAV_JS, /'aria-current': ist \? 'page'/);
  assert.match(NAV_JS, /api\('POST', '\/api\/konto\/abmelden'\)/);
  // Lokale Merker räumt die gemeinsame Funktion (auch nach der Kontolöschung genutzt)
  assert.match(NAV_JS, /import \{ raeumeLokalAuf, nurLokal \} from '\.\/anmelde-weg\.js'/);
  assert.match(NAV_JS, /await raeumeLokalAuf\(\);/);
  // Vorher: letzter Abgleich (nur mit Cloud-Brücke) und Rückfrage, wenn Daten nur in diesem Browser liegen
  assert.ok(NAV_JS.indexOf('await letzterAbgleich()') < NAV_JS.indexOf("api('POST', '/api/konto/abmelden')"));
  assert.match(NAV_JS, /nurLokal\(await import\('\.\/sync-logik\.js'\)\)/);
  assert.match(NAV_JS, /globalThis\.saldwellLetzterAbgleich/);
  assert.match(NAV_JS, /location\.replace\('\/konto\/anmelden\.html'\)/);
  assert.match(NAV_JS, /id: 'nav-backup'/);
  for (const name of ['ich', 'backupSlot', 'zeigeBackupMini', 'abmelden', 'aktiverBereich', 'baueNavigation']) {
    assert.match(NAV_JS, new RegExp(`export (?:async )?function ${name}\\(`), name);
  }
  // Steuerberater: Angebote, Serien und Team sind ausgeblendet
  for (const id of ['angebote', 'serien', 'team']) assert.match(NAV_JS, new RegExp(`id: '${id}'[^\\n]*stb: false`), id);
  for (const id of ['uebersicht', 'rechnungen', 'kunden', 'archiv', 'export']) assert.match(NAV_JS, new RegExp(`id: '${id}'[^\\n]*stb: true`), id);
});

test('navigation.css: Tokens, Breakpoint 900 px, ruhige Bewegung, Druck', () => {
  assert.match(NAV_CSS, /@media \(min-width: 900px\)/);
  assert.match(NAV_CSS, /--k-nav-breite: 232px/);
  assert.match(NAV_CSS, /\.k-seite--nav \{ padding-left: var\(--k-nav-breite\); \}/);
  assert.match(NAV_CSS, /env\(safe-area-inset-bottom\)/);
  assert.match(NAV_CSS, /var\(--ring\)/);
  assert.match(NAV_CSS, /prefers-reduced-motion: reduce/);
  assert.match(NAV_CSS, /@media print \{\s*\.k-nav \{ display: none !important; \}/);
  assert.match(NAV_CSS, /\[data-rolle="accountant"\] \.k-nav \[data-ohne-stb\]/);
});

test('navigation.js: Kunden nach Rechnungen, Tabs Übersicht, Rechnungen, Kunden, Mehr; Angebote zuerst im Blatt', () => {
  const ids = [...NAV_JS.matchAll(/\{ id: '([a-z]+)', text: '[^']+', href:/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['uebersicht', 'rechnungen', 'kunden', 'angebote', 'serien', 'archiv', 'export', 'backup', 'team', 'abo', 'einstellungen']);
  assert.match(NAV_JS, /\{ id: 'kunden', text: 'Kunden', href: '\/konto\/kunden\.html', stb: true \}/);
  assert.match(NAV_JS, /const TABS = \['uebersicht', 'rechnungen', 'kunden'\];/);
  assert.match(NAV_JS, /const TABS_STB = \['uebersicht', 'rechnungen', 'archiv'\];/);
  assert.match(NAV_JS, /\n {2}kunden: 'users',/, 'eigenes Symbol');
  // Im Blatt: alles, was nicht für beide Rollen ein Tab ist; Angebote ist damit der erste Eintrag
  const blatt = ids.filter((id) => !['uebersicht', 'rechnungen'].includes(id));
  assert.equal(blatt.filter((id) => id !== 'kunden')[0], 'angebote');
  assert.match(NAV_JS, /if \(TABS\.includes\(b\.id\)\) a\.setAttribute\('data-nur-stb', ''\)/);
  assert.match(NAV_JS, /if \(!TABS_STB\.includes\(id\)\) a\.setAttribute\('data-ohne-stb', ''\)/);
});

test('navigation.js: Symbole nur aus ikonen.js (Lucide), keine eigenen Pfade', () => {
  assert.match(NAV_JS, /import \{ ikon \} from '\.\/ikonen\.js'/);
  assert.doesNotMatch(NAV_JS, /createElementNS|SVG_NS|'M\d/);
  const ikonen = lies(join(KONTO, 'js', 'ikonen.js'));
  const symbole = [...NAV_JS.matchAll(/ikon\('([a-z-]+)'/g)].map((m) => m[1]);
  const block = NAV_JS.match(/const SYMBOL = \{([\s\S]*?)\};/)[1];
  symbole.push(...[...block.matchAll(/: '([a-z-]+)'/g)].map((m) => m[1]));
  for (const name of ['house', 'file-text', 'users', 'file-pen-line', 'repeat', 'archive', 'download', 'settings', 'plus', 'ellipsis', 'log-out', 'x', 'chevron-right']) {
    assert.ok(symbole.includes(name), `${name} wird genutzt`);
  }
  for (const name of new Set(symbole)) assert.match(ikonen, new RegExp(`\\n {2}'?${name}'?: \\[`), `${name} fehlt in ikonen.js`);
  // Strich nach Größe überall gleich: die 20-px-Symbole der Navigation übernehmen den Strich aus .k-ikon (1,75);
  // eigenen Strich haben nur der runde Knopf (24 px: 1,5) und das Schloss (16 px: 2)
  assert.doesNotMatch(NAV_CSS, /vector-effect/);
  const striche = [...NAV_CSS.matchAll(/([^{}\n]+)\{[^{}]*stroke-width: ([\d.]+)/g)].map((m) => `${m[1].trim()} ${m[2]}`);
  assert.deepEqual(striche, ['.k-nav-fab .k-ikon 1.5', '.k-sperre-zeichen .k-ikon 2']);
});

test('navigation.js: Blatt „Mehr“ als Listen ohne Überschriften mit Pfeil, Abmelden unten; Seitenleiste mit Trennlinie, Konto unten', () => {
  assert.match(NAV_JS, /pfeil \? ikon\('chevron-right', 'k-ikon k-nav-pfeil'\) : null/);
  assert.match(NAV_JS, /blattGruppe\(\[\.\.\.imBlatt\(ABLAGE\), BACKUP\], aktiv\)/);
  assert.match(NAV_JS, /blattGruppe\(imBlatt\(KONTO\), aktiv\)/);
  const blatt = NAV_JS.slice(NAV_JS.indexOf('function baueBlatt('));
  assert.ok(blatt.indexOf('imBlatt(KONTO)') < blatt.indexOf("kontoZeile('k-nav-abmelden-blatt')"), 'Abmelden ganz unten');
  // Untitled UI: keine Gruppenüberschriften in der Seitenleiste, Ablage nach einer Linie, Team/Tarif/Einstellungen unten
  const leiste = NAV_JS.slice(NAV_JS.indexOf('function baueLeiste('), NAV_JS.indexOf('function baueTabs('));
  assert.doesNotMatch(NAV_JS, /k-nav-gruppe/);
  assert.match(leiste, /trenner\(\),\s*liste\(ABLAGE/);
  assert.match(leiste, /trenner\(\),\s*liste\(KONTO/);
  assert.match(leiste, /klasse: 'k-nav-unten' \}, \[slot, kontoZeile\('k-nav-abmelden'\)\]/);
  // Nutzerbereich in einer Zeile: Initiale, E-Mail, Abmelden als Symbol mit Namen
  assert.match(NAV_JS, /klasse: 'k-nav-avatar', 'data-nav-avatar': true, 'aria-hidden': 'true'/);
  assert.match(NAV_JS, /klasse: 'k-nav-abmelden', id, 'aria-label': 'Abmelden', title: 'Abmelden' \}, \[ikon\('log-out'\)\]/);
  // Aktive Markierung überall im Markengrün: Seitenleiste und Blatt mit zartem Grün, Tab mit grüner Pille
  assert.match(NAV_CSS, /\.k-nav-punkt\[aria-current="page"\] \{ background: var\(--primary-soft\); color: var\(--primary\); font-weight: 600; \}/);
  assert.match(NAV_CSS, /\.k-nav-tab\[aria-current="page"\], \.k-nav-tab\.ist-aktiv, \.k-nav-mehr\[aria-expanded="true"\] \{ color: var\(--primary\); font-weight: 600; \}/);
  assert.match(NAV_CSS, /\.k-nav-tab\[aria-current="page"\] \.k-ikon[^{]*\{ background: var\(--primary-soft-2\); color: var\(--primary\); \}/);
  assert.doesNotMatch(NAV_CSS, /aria-current="page"\][^{]*\{[^}]*color: var\(--text\)/, 'aktiv nie schwarz');
  // Eigene Hauptaktion der Seite blendet den runden Knopf aus
  assert.match(NAV_CSS, /\.k-seite--nav:has\(\.k-haupt \[data-hauptaktion\]:not\(\[hidden\]\)\) \.k-nav-fab \{ display: none; \}/);
});

test('navigation.js: Cloud-Backup im Blatt „Mehr“ mit Stand aus zeigeBackupMini, ohne eigene Anfrage', () => {
  assert.match(NAV_JS, /\{ id: 'backup', text: 'Cloud-Backup', href: '\/konto\/cloud\.html', stb: true \}/);
  assert.match(NAV_JS, /\n {2}backup: 'cloud',/);
  assert.match(NAV_JS, /blattGruppe\(\[\.\.\.imBlatt\(ABLAGE\), BACKUP\], aktiv\)/);
  // nicht in der Seitenleiste (dort steht die kleine Karte)
  assert.doesNotMatch(NAV_JS.slice(NAV_JS.indexOf('function baueLeiste('), NAV_JS.indexOf('function baueTabs(')), /BACKUP/);
  // eigene Seite: konto/cloud.html
  assert.ok(lies(join(KONTO, 'cloud.html')).includes('id="k-nav"'));
  // Stand nur aus vorhandenen Zahlen: genau eine Anfrage an /api/nutzung (wie bisher für die Seitenleiste)
  assert.equal(anzahl(NAV_JS, "'/api/nutzung'"), 1);
  assert.match(NAV_JS, /z\.textContent = `\$\{zahl\(e\)\} von \$\{zahl\(g\)\}`/);
});

test('navigation.js: Blatt „Mehr“ per Runterwischen schließen, ruhig ohne Bewegung', () => {
  assert.match(NAV_JS, /function verdrahteWischen\(blatt\)/);
  assert.match(NAV_JS, /'touchmove'[\s\S]*?\{ passive: false \}/);
  assert.match(NAV_JS, /blatt\.scrollTop > 0/);
  assert.match(NAV_JS, /const WISCH_ANTEIL = 0\.25;/);
  assert.match(NAV_JS, /klasse: 'k-nav-griff', 'aria-hidden': 'true'/);
  // Escape und X bleiben
  assert.match(NAV_JS, /'cancel', \(e\) => \{ e\.preventDefault\(\); schliesseBlatt\(\); \}/);
  assert.match(NAV_JS, /zu\.addEventListener\('click', \(\) => schliesseBlatt\(\)\)/);
  assert.match(NAV_CSS, /\.k-nav-blatt::backdrop \{[^}]*opacity: var\(--k-nav-zug, 1\)/);
  assert.match(NAV_CSS, /\.k-nav-griff \{[^}]*touch-action: none/);
  assert.match(NAV_CSS, /\.k-nav-blatt, \.k-nav-blatt::backdrop \{ animation: none !important; transition: none !important; \}/);
});

test('navigation.js: Vorladen bei Absicht und im Leerlauf, Ereignis für das Daten-Vorladen', () => {
  assert.match(NAV_JS, /export function vorladen\(href, \{ grund = 'absicht' \} = \{\}\)/);
  assert.match(NAV_JS, /const VORLADE_VERZUG = 65;/);
  // Maus erst nach kurzem Verweilen, Finger, Maustaste und Tastatur sofort
  for (const ereignis of ['pointerover', 'pointerout', 'pointerdown', 'touchstart', 'focusin']) {
    assert.match(NAV_JS, new RegExp(`document\\.addEventListener\\('${ereignis}'`), ereignis);
  }
  assert.match(NAV_JS, /e\.pointerType !== 'mouse'/);
  // Jede Adresse nur einmal, nur eigene Seiten (Konto und App-Start), nicht die aktuelle
  assert.match(NAV_JS, /if \(!ziel \|\| vorgeladen\.has\(ziel\)\) return false;/);
  assert.match(NAV_JS, /url\.origin !== location\.origin/);
  // Ereignis: window, 'saldwell:vorladen', detail { bereich, href, grund }
  assert.match(NAV_JS, /dispatchEvent\(new CustomEvent\('saldwell:vorladen', \{ detail: \{ bereich, href: ziel, grund \} \}\)\)/);
  // Leerlauf: Hauptbereiche, nicht bei Daten sparen oder 2G, nicht im Hintergrund-Tab
  assert.match(NAV_JS, /const HAUPT = \['uebersicht', 'rechnungen', 'kunden'\];/);
  assert.match(NAV_JS, /requestIdleCallback\(leerlauf/);
  assert.match(NAV_JS, /c\.saveData \|\| \/2g\$\/\.test\(c\.effectiveType/);
  assert.match(NAV_JS, /document\.visibilityState !== 'visible'/);
  assert.match(NAV_JS, /vorladen\(b\.href, \{ grund: 'leerlauf' \}\)/);
  // Teile der Zielseite: begrenzt, nur gleicher Ursprung, Module nach Importen durchsucht
  assert.match(NAV_JS, /const TEILE_GRENZE = 40;/);
  assert.match(NAV_JS, /u\.origin === location\.origin/);
  assert.match(NAV_JS, /new DOMParser\(\)\.parseFromString/);
  // Keine Spekulationsregeln (bräuchten ein Inline-Skript, das die CSP verbietet)
  assert.doesNotMatch(NAV_JS, /speculationrules|textContent = JSON/);
});

test('navigation.js: Import-Suche findet relative Module mit und ohne Version', () => {
  const quelle = NAV_JS.match(/const IMPORT = (\/.*\/g);/)[1];
  const IMPORT = new Function(`return ${quelle}`)();
  const text = "import { api } from './api.js';\nimport * as m from '../../shared/money.js?v=abc';\nimport './seite.js';\nexport { x } from \"./x.js\";\nimport y from 'https://fremd.example/y.js';";
  assert.deepEqual([...text.matchAll(IMPORT)].map((m) => m[1]), ['./api.js', '../../shared/money.js?v=abc', './seite.js', './x.js']);
});

test('navigation.css: sanfter Seitenwechsel per View Transitions, Kopf und Navigation bleiben stehen', () => {
  assert.match(NAV_CSS, /@view-transition \{ navigation: auto; \}/);
  assert.match(NAV_CSS, /@media \(prefers-reduced-motion: reduce\) \{\s*@view-transition \{ navigation: none; \}/);
  assert.match(NAV_CSS, /\.k-seite--nav \.k-kopf \{ view-transition-name: k-kopf; \}/);
  assert.match(NAV_CSS, /\.k-nav-leiste \{ view-transition-name: k-nav-leiste; \}/);
  assert.match(NAV_CSS, /\.k-nav-tabs \{ view-transition-name: k-nav-tabs; \}/);
  // Kurz: höchstens 150 ms
  for (const [, ms] of NAV_CSS.matchAll(/::view-transition[^{]*\{[^}]*animation-duration: (\d+)ms/g)) assert.ok(Number(ms) <= 150, `${ms} ms`);
  assert.match(NAV_CSS, /::view-transition-new\(\*\) \{ animation-duration: 150ms;/);
});

test('navigation.css: Platzhalter für Leiste und Tab-Leiste, solange die Navigation noch leer ist', () => {
  assert.match(NAV_CSS, /@media \(min-width: 900px\) \{\s*\.k-nav:empty::before \{[^}]*position: fixed;[^}]*width: var\(--k-nav-breite\)/);
  assert.match(NAV_CSS, /\.k-nav:empty::after \{[^}]*background: var\(--primary\)/);
  assert.match(NAV_CSS, /@media \(max-width: 899\.98px\) \{\s*\/\*[^*]*\*\/\s*\.k-nav:empty::before \{[^}]*height: calc\(var\(--k-tab-hoehe\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(NAV_CSS, /\[data-rolle="accountant"\] \.k-nav:empty::after \{ display: none; \}/);
  // Seiten bringen ihr eigenes Skelett mit (bewegung.css), die Übersicht ihre Platzhalter-Zeilen
  // cloud.html hat Platzhalter direkt im fertigen Layout (skelett-zeile), die übrigen ein eigenes Seiten-Skelett
  for (const name of SEITEN) assert.match(lies(join(KONTO, name)), name === 'cloud.html' ? /class="skelett-zeile/ : /class="k-seiten-skelett"/, name);
  assert.match(lies(join(KONTO, 'index.html')), /class="skelett-zeile/);
});

test('Konto-Seiten bleiben Back-Forward-Cache-fähig', () => {
  // Keine unload-Handler in den Konto-Skripten (sperren den bfcache)
  for (const datei of readdirSync(join(KONTO, 'js')).filter((n) => n.endsWith('.js'))) {
    const js = lies(join(KONTO, 'js', datei));
    assert.doesNotMatch(js, /addEventListener\(\s*['"]unload['"]|\bonunload\b/, datei);
  }
  // HTML der Konto-Seiten: no-cache (prüfen), nie no-store
  const server = lies(join(REPO_ROOT, 'server', 'konto-seiten.js'));
  assert.match(server, /if \(pfad\.endsWith\('\.html'\)\) reply\.header\('Cache-Control', 'no-cache'\);/);
  // Aus dem Cache zurück: offenes Blatt „Mehr“ schließen, runden Knopf zeigen
  assert.match(NAV_JS, /addEventListener\('pageshow', \(e\) => \{\s*if \(!e\.persisted\) return;/);
});
