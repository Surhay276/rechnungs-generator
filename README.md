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
| `404.html` | Fehlerseite |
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
- Texte: Du-Form, kurz, keine Gedankenstriche, nur wahre Aussagen (keine Fake-Knappheit).
