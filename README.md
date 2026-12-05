# Saldwell Website

Statische Landingpage für **Saldwell** (saldwell.com). Dieser Branch enthält nur die Website, getrennt vom Code der Rechnungs-App auf `main`.

- **Live:** https://saldwell.com (Hostinger Business, Auto-Deploy bei jedem Push auf diesen Branch)
- **Designsystem und Seitenstruktur:** Claude Doc „Saldwell Designsystem und One-Pager“
- **Grundlage:** Skills Neuro-Webdesign, Website-Aufbau-Audit, Marke-Designsystem, PageSpeed-SEO; MVP-Strukturplan

## Dateien
| Datei | Zweck |
| --- | --- |
| `index.html` | One-Pager: Hero, Vertrauensleiste, Vorteile, So geht's, E-Rechnung, Preise, Wechseln, FAQ, Abschluss |
| `impressum.html`, `datenschutz.html` | Rechtsseiten (noindex) |
| `404.php`, `404.html`, `de/404.html`, `tr/404.html` | Fehlerseite je Sprache: `404.php` (ErrorDocument) liefert Englisch, auf saldwell.de und unter /de/ Deutsch, unter /tr/ Türkisch |
| `css/tokens.css` | Design-Tokens (Farben hell/dunkel, Typo, Raum, Form, Bewegung) |
| `css/site.css` | Komponenten und Layout, nutzt nur Tokens |
| `js/theme.js` | setzt Hell/Dunkel vor dem ersten Zeichnen |
| `js/site.js` | Design-Umschalter, Menü, Preis-Umschalter |
| `.htaccess` | HTTPS, www- und .de/.eu-Weiterleitung, Caching, Komprimierung, Sicherheits-Header (CSP) |
| `assets/` | Schrift Inter (OFL), Logo, OG-Bild |

## Kerntokens
- Akzent Petrol `#107569` (dunkel `#2ED3B7`), Text `#1D1D1F`, Nebentext `#5A6463`, Fläche `#FFFFFF` / `#F6F8F7`
- Schrift Inter, Fließtext 16 px, Zeilenhöhe 1,6, max. 65 Zeichen
- Radius 8 / 12 / 20 px, Klickziele mindestens 44 px

## Lokal ansehen
```
python3 -m http.server 5180
```

## Regeln
- Keine Inline-Skripte oder Inline-Styles (CSP), keine externen Ressourcen, kein Tracking.
- Nach Änderungen an CSS/JS den Parameter `?v=` in den HTML-Dateien erhöhen (Cache).
- Symbole nur aus Lucide (lucide-static 1.88, ISC), Formen in `tools/icons.py`. Strich als Attribut am `svg` nach Anzeigegröße: bis 16 px 2, 17 bis 22 px 1.75, ab 23 px 1.5. Haken in Listen per CSS-Maske (`--i-check` in `css/site.css`).
- Texte: Du-Form, kurz, keine Gedankenstriche, nur wahre Aussagen (keine Fake-Knappheit).

## URL-Struktur (Stand 04.12.2026)

| Pfad | Inhalt |
|---|---|
| `/` | Startseite (One-Pager) |
| `/app/` | Kostenlose Rechnungs-App (Kopie der App-Dateien aus `main`, Version 49) |
| `/impressum.html`, `/datenschutz.html`, `/nutzungsbedingungen.html`, `/widerrufsbelehrung.html` | Rechtsseiten (DE verbindlich; EN/TR erzeugt `python3 tools/legal_pages.py`, z. B. `/withdrawal/`, `/tr/cayma-hakki/`). Die Fußzeile verlinkt außerdem „Verträge hier kündigen“ und „Vertrag widerrufen“ der Konto-App (`tools/subpages.py`) |
| `/de/preise/`, `/pricing/`, `/tr/fiyatlar/` | Preisseite (Umschalter, Funktionstabelle, Marktvergleich, Zahlungsarten, FAQ) |
| `/de/e-rechnung-lesen/`, `/e-invoice-viewer/`, `/tr/e-fatura-goruntule/` | E-Rechnungs-Leser und -Prüfer, läuft nur im Browser (`js/reader/`) |
| `/de/ratgeber/…`, `/guide/…`, `/tr/rehber/…` | Ratgeber E-Rechnung (erzeugt mit `python3 tools/ratgeber/build.py`) |
| `/de/wechseln/`, `/switch/`, `/tr/gecis/` | Wechseln von anderen Programmen |
| `/de/warteliste/`, `/waitlist/`, `/tr/bekleme-listesi/` | Warteliste mit Double-Opt-in (erzeugt mit `python3 tools/waitlist_pages.py`, Backend `warteliste.php` + `lib/waitlist.php`) |
| `/design/` | Designsystem (intern, noindex), Tokens in `design/tokens.json`, Prüfung `node tools/tokens-check.mjs` |

saldwell.de zeigt die deutschen Seiten selbst, ohne /de/ im Pfad (saldwell.de/ ist die deutsche Startseite, saldwell.de/preise/ liefert /de/preise/). Aufrufe von /de/… auf saldwell.de oder saldwell.com leiten mit 301 auf saldwell.de/… um, /tr/… auf saldwell.de geht nach saldwell.com/tr/…. saldwell.eu leitet mit 301 auf denselben Pfad unter saldwell.com weiter.

App aktualisieren: in `main` `npm run build:static` ausführen und `dist/` nach `app/` kopieren (ohne `404.html`). Behalten bzw. wieder einsetzen: `app/.htaccess` (eigene Sicherheitsrichtlinie), `app/LICENSE`, `app/js/lang.js` (Englisch, neue Texte dort ergänzen). In `app/index.html` per 3-Wege-Abgleich mit dem alten Stand: Saldwell-Adressen (`saldwell.com/app/` statt `surhay276.github.io/rechnungs-generator/`), `<script src="js/lang.js?v=N" defer>` nach `boot.js`, Footer mit relativen Rechtslinks und Sprachumschalter. In `app/css/style.css` die Regeln für `.first-run`, `.paper` (Zoom) und `.footer p` behalten.

## Unterseiten pflegen
- Navigation, Footer und Cache-Versionen aller Unterseiten gleicht `python3 tools/subpages.py` an (liest die Versionen aus `de/index.html`). Nach `tools/ratgeber/build.py` und `tools/waitlist_pages.py` immer ausführen.
- Links in die Konto-App (`https://app.saldwell.com/konto/...`) tragen immer `?lang=de|en|tr` (Sprache der Seite), auf der Preisseite zusätzlich `&plan=free`. Das setzen die Generatoren über `tools/applinks.py`; `subpages.py` ergänzt außerdem den Link „Anmelden“ im Kopf, im Handy-Menü und im Footer. `js/site.js` ergänzt `lang` nur, falls es im HTML fehlt.
- Tests: `node --test tools/tests/*.test.mjs` und `php tools/tests/waitlist.test.php`.

## Warteliste in Betrieb nehmen
- MySQL-Datenbank `u351395996_saldwell` (Nutzer gleichen Namens) ist bei Hostinger angelegt. Die Tabellen legt `lib/waitlist.php` beim ersten Aufruf selbst an (Schema in `sql/001_waitlist.sql`).
- Zugangsdaten stehen NICHT im Repo, sondern in `saldwell-config.php` eine Ebene über `public_html` (Vorlage: `config/saldwell-config.example.php`).
- `lib/`, `sql/`, `config/` und `tools/` sind per `.htaccess` gesperrt.
