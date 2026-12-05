# Saldwell Bausteine (components.css)

Gemeinsame Bausteine für die Unterseiten Preise, Wechseln, Ratgeber, Warteliste und E-Rechnung lesen.
Live-Beispiele mit allen Zuständen: `/design/` (intern, noindex).

## Einbinden

Nach `tokens.css` und `site.css`, vor der eigenen Seiten-CSS:

```html
<link rel="stylesheet" href="/css/tokens.css?v=11">
<link rel="stylesheet" href="/css/site.css?v=16">
<link rel="stylesheet" href="/css/components.css?v=1">
<link rel="stylesheet" href="/css/pages/<seite>.css?v=1">
```

`components.css` nutzt nur Tokens. Es ergänzt `site.css`, benennt nichts um und ändert die Startseite nicht (die Startseite lädt die Datei nicht).

### Was components.css an bestehenden Klassen aus site.css ergänzt

| Klasse aus site.css | Ergänzung |
|---|---|
| `.field input`, `.field textarea` | Rand `--field-border` (3:1 statt 1,55:1), Fehlerrand `--status-error`, Platzhalter in `--muted` |
| `.form-status.ok` / `.err` | Farben aus `--status-ok` / `--status-error` (dunkel lesbar) |
| `.billing .save` | bricht nicht mehr um |
| `.plans .plan-flag` | unter 360 px über dem Titel statt daneben (überlappte bei 280 px) |

### Neue Tokens (in components.css, Vorschlag für tokens.css)

| Token | Hell | Dunkel | Wofür |
|---|---|---|---|
| `--field-border` | `#848F8C` | `#62706D` | Rand von Eingabefeldern und Dropzone |
| `--status-ok` / `-soft` | `--accent` / `--accent-soft` | gleich | gültig, Erfolg |
| `--status-warn` / `-soft` | `#8A5A0A` / `#FFF6E5` | `#F0B860` / 12 % | Warnung |
| `--status-warn-ink` | `#5B3B0C` | `#F2D6A9` | Text in der Warn-Box |
| `--status-error` / `-soft` | `#A3453A` / `#FBEEEC` | `#EE8F84` / 12 % | Fehler |
| `--status-info` / `-soft` | `--muted` / `--bg-sunk` | gleich | neutraler Hinweis |

Alle Paare erreichen WCAG AA, hell und dunkel: `node tools/tokens-check.mjs`.

## Kollisionen geprüft

Diese Namen gibt es schon in `site.css` und sie bleiben, wie sie sind: `.field`, `.check`, `.form-status`, `.hp`, `.hint`, `.note`, `.tag`, `.steps`, `.step`, `.step-n`, `.hero*`, `.legal`, `.lead`, `.source`.
Darum heißen die neuen Bausteine `.callout` (nicht `.hint`), `.step-list` (nicht `.steps`), `.page-hero` (nicht `.hero`), `.badge` (nicht `.tag`).

---

## Unterseiten-Hero und Breadcrumb

Kleiner als der Startseiten-Hero. Eine `h1` pro Seite.

```html
<section class="page-hero" aria-labelledby="page-h">
  <div class="wrap">
    <nav class="breadcrumb" aria-label="Brotkrumen">
      <ol>
        <li><a href="/de/">Startseite</a></li>
        <li><a href="/de/ratgeber/">Ratgeber</a></li>
        <li><span aria-current="page">E-Rechnung erklärt</span></li>
      </ol>
    </nav>
    <h1 class="page-hero-title" id="page-h">E-Rechnung erklärt</h1>
    <p class="page-hero-lead">Was ab 2025 gilt und was du jetzt tun musst.</p>
    <div class="page-hero-actions">
      <a class="btn btn-primary" href="https://app.saldwell.com/konto/registrieren.html">Kostenlos Rechnung schreiben</a>
      <a class="btn btn-ghost" href="/de/e-rechnung-lesen/">E-Rechnung lesen</a>
    </div>
    <p class="page-hero-meta"><span>Stand: 04.12.2026</span><span>5 Minuten</span></p>
  </div>
</section>
```

- Zentriert: `class="page-hero page-hero-center"`.
- Die nächste `.section` direkt danach bekommt automatisch weniger Abstand oben.
- Optional als JSON-LD `BreadcrumbList` auszeichnen (erlaubt, wird nicht ausgeführt).

## Karten

```html
<div class="cards">
  <div class="card"><h3>Titel</h3><p>Text.</p></div>
  <div class="card card-raised"><h3>Wichtig</h3><p>Mit Schatten.</p></div>
  <a class="card" href="/de/ratgeber/xrechnung/"><h3>Ganze Karte als Link</h3><p>Text.</p></a>
</div>
```

`.cards` ist ein Raster, das sich selbst anpasst (Spalten ab 17 rem, bei 280 px eine Spalte).

## Formulare

```html
<form class="form-stack" action="/warteliste.php" method="post" novalidate>
  <div class="hp" aria-hidden="true"><label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>

  <div class="form-row">
    <div class="field">
      <label for="w-name">Name <span class="field-label-opt">(freiwillig)</span></label>
      <input id="w-name" name="name" type="text" autocomplete="name">
    </div>
    <div class="field">
      <label for="w-mail">E-Mail</label>
      <input id="w-mail" name="email" type="email" autocomplete="email" required aria-describedby="w-mail-err">
      <p class="field-error" id="w-mail-err" hidden>
        <svg viewBox="0 0 24 24" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
        Bitte gib eine gültige E-Mail-Adresse ein.
      </p>
    </div>
  </div>

  <div class="field">
    <label for="w-plan">Tarif</label>
    <div class="select-wrap">
      <select id="w-plan" name="plan" aria-describedby="w-plan-help">
        <option value="plus">Plus</option>
        <option value="pro">Pro</option>
      </select>
    </div>
    <p class="field-help" id="w-plan-help">Du kannst später noch wechseln.</p>
  </div>

  <fieldset class="fieldset">
    <legend>Abrechnung</legend>
    <label class="check"><input type="radio" name="billing" value="yearly" checked><span>Jährlich</span></label>
    <label class="check"><input type="radio" name="billing" value="monthly"><span>Monatlich</span></label>
  </fieldset>

  <label class="check"><input type="checkbox" name="consent" value="1" required><span>Ich habe die <a href="/datenschutz.html">Datenschutzerklärung</a> gelesen.</span></label>

  <div class="form-actions">
    <button class="btn btn-primary" type="submit">Auf die Warteliste</button>
    <p class="form-status" role="status" aria-live="polite"></p>
  </div>
</form>
```

Fehler zeigen (per JS): am Feld `aria-invalid="true"` setzen und `.field-error` sichtbar machen (`hidden` entfernen). Meldung zusätzlich in `.form-status` mit Klasse `ok` oder `err`.

Erfolgsmeldung nach dem Senden als Box:

```html
<div class="callout callout-ok" role="status">
  <svg viewBox="0 0 24 24" stroke-width="1.75" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/></svg>
  <div><p class="callout-title">Danke, du stehst auf der Warteliste.</p><p>Wir schreiben dir, sobald Plus startet.</p></div>
</div>
```

| Klasse | Zweck |
|---|---|
| `.form-stack` | senkrechter Abstand zwischen Feldern |
| `.form-row` | zwei oder mehr Felder nebeneinander, bricht von allein um |
| `.field` (site.css) | Label über Feld; gilt für `input`, `textarea`, `select` |
| `.select-wrap` | Wrapper um `select` für den Pfeil |
| `.field-help` | Hilfetext unter dem Feld (mit `aria-describedby` verbinden) |
| `.field-error` | Fehlertext unter dem Feld |
| `.field-label-opt` | „(freiwillig)“ im Label |
| `.fieldset` | Gruppe mit `legend`, z. B. Radio-Buttons; `.check` darin hat 44 px Klickhöhe |
| `.check` (site.css) | Checkbox oder Radio mit Text |
| `.form-actions` | Button plus Statuszeile; Button unter 480 px volle Breite |

## Hinweis-Boxen

```html
<div class="callout callout-info">
  <svg viewBox="0 0 24 24" stroke-width="1.75" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
  <div><p class="callout-title">Gut zu wissen</p><p>Keine Rechts- oder Steuerberatung. Stand: 04.12.2026.</p></div>
</div>
```

Varianten und Icons:

| Klasse | Icon (Pfade im `svg viewBox="0 0 24 24"`) |
|---|---|
| `.callout-info` | `<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.7v.2"/>` |
| `.callout-ok` | `<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/>` |
| `.callout-warn` | `<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.3v.2"/>` |
| `.callout-error` | `<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>` |

Titel ist optional. Ohne Icon geht auch (`<div class="callout"><div><p>…</p></div></div>`). `role="alert"` nur bei Fehlern, die gerade durch eine Aktion entstanden sind.

## Status-Badges

```html
<span class="badge badge-ok">Gültig</span>
<span class="badge badge-warn">Warnung</span>
<span class="badge badge-error">Fehler</span>
<span class="badge">Entwurf</span>
<span class="badge badge-plain">XRechnung 3.0</span>
```

Badges sind reiner Text, nie klickbar. Immer ein Wort dazu, nie nur Farbe.

## Tabellen

Scrollt bei Platzmangel in sich (die Seite selbst scrollt nie waagerecht):

```html
<div class="table-wrap" role="region" aria-label="Rechnungspositionen" tabindex="0">
  <table class="table">
    <caption>Rechnungspositionen</caption>
    <thead><tr><th scope="col">Leistung</th><th scope="col" class="num">Menge</th><th scope="col" class="num">Summe</th></tr></thead>
    <tbody>
      <tr><td>Webdesign</td><td class="num">12</td><td class="num">1.020,00 €</td></tr>
    </tbody>
  </table>
</div>
```

Gestapelt: unter 560 px wird jede Zeile zur Karte. Jede `td` braucht `data-label`, die erste Zelle ist `th scope="row"`:

```html
<div class="table-wrap" role="region" aria-label="Formate" tabindex="0">
  <table class="table table-stack">
    <thead><tr><th scope="col">Format</th><th scope="col">Art</th><th scope="col">Für wen</th></tr></thead>
    <tbody>
      <tr><th scope="row">XRechnung</th><td data-label="Art">Reine XML-Datei</td><td data-label="Für wen">Behörden und Firmen</td></tr>
    </tbody>
  </table>
</div>
```

`.num`: rechtsbündig, Ziffern gleich breit (tabular-nums), Schrift wie der Text. Beträge (`.amount`) stehen in der Display-Schrift, Gewicht 700; Währung (`.cur`) und Ankerpreis (`.anchor`) in der Body-Schrift. Mono (`--font-mono`) nur für Code, IDs und Token-Namen. `.table-compact`: weniger Innenabstand.

## Artikel und Ratgeber

```html
<article class="section">
  <div class="wrap">
    <p class="article-meta"><span>Stand: 04.12.2026</span><span>Lesezeit 4 Minuten</span></p>
    <nav class="toc" aria-label="Inhalt">
      <p class="toc-title">Inhalt</p>
      <ol><li><a href="#was">Was ist eine E-Rechnung?</a></li></ol>
    </nav>
    <div class="prose">
      <h2 id="was">Was ist eine E-Rechnung?</h2>
      <p>Text …</p>
      <ul><li>Punkt</li></ul>
      <blockquote><p>Zitat oder Merksatz.</p></blockquote>
      <hr>
      <ol class="source-list"><li>Quelle: <a href="https://…" rel="noopener">Bundesfinanzministerium</a></li></ol>
    </div>
  </div>
</article>
```

`.prose` setzt Überschriften, Listen, Zitate, `code`, `pre`, `hr`, `figure`, `abbr` automatisch. Breite max. 42 rem. Überschriften springen mit Abstand zum Header an. Weitere Helfer: `.stand` (kleines Stand-Datum), `.muted`.

## Datei-Dropzone

```html
<label class="dropzone" data-dropzone>
  <input class="dropzone-input" type="file" accept=".xml,.pdf,application/xml,application/pdf" aria-describedby="drop-help">
  <span class="dropzone-icon" aria-hidden="true"><svg viewBox="0 0 24 24" stroke-width="1.5"><path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/></svg></span>
  <span class="dropzone-title">Datei hierher ziehen oder <u>auswählen</u></span>
  <span class="dropzone-help" id="drop-help">XRechnung (XML) oder ZUGFeRD (PDF). Die Datei bleibt auf deinem Gerät.</span>
</label>
<p class="form-status" role="status" aria-live="polite"></p>
```

Zustände per JS: `.is-dragover` bei `dragenter`/`dragover`, entfernen bei `dragleave`/`drop` (immer `preventDefault()`), `.is-error` bei falscher Datei, `.is-disabled`. Fokus über das unsichtbare `input` (Tab, dann Leertaste).

## Schritt-Liste

```html
<ol class="step-list">
  <li>
    <p class="step-list-title">Daten sichern</p>
    <div class="step-list-body"><p>Lade deine Kunden als CSV herunter.</p></div>
  </li>
  <li>
    <p class="step-list-title">In Saldwell öffnen</p>
    <div class="step-list-body"><p>Öffne die App und wähle Kunden importieren.</p></div>
  </li>
</ol>
```

Senkrecht, nummeriert per CSS, mit Verbindungslinie. Für drei kurze Schritte nebeneinander bleibt `.steps` aus site.css.

## Bausteine aus site.css (nicht neu, zur Erinnerung)

| Baustein | Klassen |
|---|---|
| Buttons | `.btn` + `.btn-primary`, `.btn-ghost`, `.btn-soon` (mit `aria-disabled="true"`), `.btn-light` (nur auf dem Band), `.btn-sm`, `.btn-lg`, `svg.arr`; `.text-link` |
| Sektionen | `.section`, `.section-sunk`, `.section-intro`, `.wrap`, `.lead`, `.closing` |
| Preise | `.billing` mit `button[data-billing]`, `.plans`, `.plan`, `.plan-main`, `.plan-flag`, `.plan-price`, `.amount[data-monthly][data-yearly]`, `.per`, `.plan-note`, `.plan-list`, `.plan-plus`, `.price-foot` |
| FAQ | `.faq` mit `details` / `summary` |
| Vergleich | `.vs`, `.vs-card`, `.vs-them`, `.vs-us`, `.vs-label` |
| Funktionen | `.features`, `.feature`, `.f-icon` |
| Prüfstempel | `.stamp`, `.stamp-top`, `.stamp-mid`, `.stamp-bot` (immer `aria-hidden="true"`) |
| Sonstiges | `.tag`, `.hero-pill`, `.pill-dot`, `.note`, `.source`, `.hint`, `.sr-only`, `.skip-link`, `.mono` |

## Logo und Icons

Dateien in `assets/brand/`:

- `saldwell-logo-{light,dark,mono-ink,mono-white}.svg`: Bildmarke und Wortmarke nebeneinander
- `saldwell-mark-{…}.svg`: nur Bildmarke
- `saldwell-wordmark-{…}.svg`: nur Wortmarke (Text in Pfaden, keine Schrift nötig)
- `icon-192.png`, `icon-512.png`, `icon-maskable-192.png`, `icon-maskable-512.png`, `apple-touch-icon-180.png`, `favicon-32.png`, `favicon-48.png`, `favicon.ico`

Schutzraum rundum: ein Viertel der Höhe der Bildmarke. Mindestgröße: Bildmarke 16 px, Logo 20 px hoch, Wortmarke 72 px breit.
Neu bauen: `python3 tools/brand/build-logo.py` (braucht `pip install fonttools brotli uharfbuzz`), dann `node tools/brand/render-icons.mjs`.
