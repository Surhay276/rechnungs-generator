# UI/UX-Prüfung (Rundgang)

Wiederholbare Gesamtprüfung der Oberfläche: Gratis-App (`/`) und Konto (`/konto/…`) bei sechs Breiten,
hell und dunkel. Ändert keinen Produktcode und läuft gegen jeden Stand, nur die Basis-URL ändert sich.

| Datei | Inhalt |
|---|---|
| `rundgang.mjs` | Playwright-Rundgang, Bilder, Zusammenfassung (`befund.json`, `befund.md`) |
| `analyse.js` | Prüfungen, die im Browser laufen (per `page.evaluate`, die CSP der Seite bleibt unberührt) |
| `testdaten.mjs` | Testkonto mit Testdaten über die API (auch einzeln aufrufbar) |
| `bausteine.mjs` | Erhebung der Bausteine: berechnete Stile von Knöpfen, Links, H1/H2 und Chips je Seite, gleiche Varianten zusammengefasst (`--breite`, `--modus dunkel`, `--json`) |

## Start

```bash
# einmalig: Test-Datenbank und .env (DB_* auf eine eigene Test-DB, PORT=3199, APP_ORIGIN=http://127.0.0.1:3199, SMTP_HOST leer)
npm install && npm run db:migrate
npm start > /tmp/ag-pruefung-server.log 2>&1 &        # Server ohne SMTP: Mails landen im Log

# Testdaten (legt beim ersten Mal das Konto an, danach wird es wiederverwendet)
node scripts/pruefung/testdaten.mjs --basis http://127.0.0.1:3199 --log /tmp/ag-pruefung-server.log

# Rundgang
node scripts/pruefung/rundgang.mjs --basis http://127.0.0.1:3199 --aus /mnt/project-files/saldwell/design-recht/pruefung/<zeitstempel>/
```

Ohne `--aus` schreibt der Rundgang nach `/mnt/project-files/saldwell/design-recht/pruefung/<zeitstempel>/`.
Laufzeit mit 6 parallelen Seiten etwa 2 bis 3 Minuten für 324 Ansichten (27 Seiten x 6 Breiten x 2 Modi).

Optionen:

| Option | Standard | Bedeutung |
|---|---|---|
| `--basis` | `http://127.0.0.1:3199` | Server, gegen den geprüft wird |
| `--aus` | Netzlaufwerk mit Zeitstempel | Ausgabeordner (mit Schrägstrich am Ende) |
| `--parallel` | 6 | gleichzeitige Seiten |
| `--breiten` | `280,360,390,717,1024,1280` | Viewport-Breiten |
| `--modi` | `hell,dunkel` | Farbmodi |
| `--seiten` | alle | Filter nach Seiten-ID (Teilstring, kommagetrennt), z. B. `app,anmelden` |
| `--log` | `/tmp/ag-pruefung-server.log` | Server-Log mit der Bestätigungsmail (nur beim ersten Anlegen nötig) |
| `--zustand` | `/tmp/saldwell-pruefung-konto.json` | Zugang und Sitzung des Testkontos (nie ins Repo) |
| `--ohne-bilder` | aus | keine Bildschirmfotos (schneller) |
| `--beispiele` | 15 | Zahl der markierten Beispielbilder in 2x |
| `--streng` | aus | Exit-Code 1, wenn es P1-Funde gibt (für CI oder Schleifen) |

## Testdaten

`testdaten.mjs` registriert ein Konto, liest den Bestätigungslink aus dem Server-Log (ohne `SMTP_HOST` loggt der
Server jede Mail im Klartext; der Token steht in der DB nur als SHA-256), bestätigt, setzt den Tarif in der
Test-DB auf Pro (`--plan`, sonst greift die Free-Grenze von 3 Rechnungen im Monat) und legt über die API an:
Firmendaten, 3 Kunden (einer mit langem Namen, einer aus DK), Rechnungen überfällig, bezahlt, teilbezahlt,
offen und Entwurf, ein Angebot, eine Monatsserie, Team-Einladungen (Mitglied, Steuerberater).
Zugang und Sitzungs-Cookie stehen in `/tmp/saldwell-pruefung-konto.json` (Modus 600).

Der Server drosselt Anmeldungen (10 je 15 Minuten und IP) und Registrierungen (5 je Stunde und IP). Darum nutzt
das Skript die gemerkte Sitzung und meldet nur bei Bedarf neu an. Bei 429 bricht es ab, statt ein neues Konto
anzulegen; dann kurz warten oder den Test-Server neu starten. Die Datenbank `u351395996_surhay_admin` wird nie
benutzt (das Skript bricht dort ab).

## Seiten

App (ohne Anmeldung, frischer Speicher): `app-gast-onboarding` (Willkommensseite beim ersten Besuch), `app-gast-zustimmung`
(„Ohne Konto weiter“ ohne Haken: Fehlermeldung zur Datenschutz-Zustimmung), `app-gast-firma` (Zustimmung per Klick,
dann Schritt „Firmendaten“), `app-start` (Startseite: Zustimmung, „Ohne Konto weiter“, Firmendaten „Später“), dann über
„Neue Rechnung“ in den Editor: `app-schritt1`, `app-schritt2`, `app-schritt3`, `app-vorschau`, `app-einstellungen`,
`app-archiv`; dazu `app-angemeldet` (Startseite mit Cloud-Brücke). Vor der Prüfung wartet der Rundgang, bis kurze
Meldungen (Toast „RE-… angelegt“) verschwunden sind. Konto ohne Anmeldung: `anmelden`,
`registrieren`, `passwort-vergessen`, `passwort-neu`, `bestaetigen` (ungültiger Token), `einladung` (echter Token
aus den Testdaten). Angemeldet: `konto-uebersicht`, `konto-willkommen`, `konto-rechnungen`, `konto-angebote`,
`konto-kunden`, `konto-serien`, `konto-archiv`, `konto-team`, `konto-export`, `konto-einstellungen`.

Breiten unter 1024 px laufen mit Touch (`hasTouch`, also `pointer: coarse`), 717 px ist das Fold 3. Ab 1024 px Maus.

Dunkel heißt: `colorScheme: dark`, in App und Konto `localStorage['rechnungen:theme']='dark'` (das Konto folgt über `konto/js/thema.js` demselben Schlüssel), im Konto zusätzlich
`<html data-theme="dark">`. Zusätzlich prüft ein Modus-Abgleich mit gleicher Einstellung App und Konto im selben
Browser (System dunkel ohne App-Wahl, System hell mit App dunkel, System dunkel mit App hell). Sprachen: App und
Anmelden mit Browser-Sprache de-DE, en-US, tr-TR.

## Regeln und Prioritäten

P1 sichtbar kaputt, P2 unschön oder inkonsistent, P3 Feinschliff.

| Regel | Was | Prio |
|---|---|---|
| `ueberlauf-horizontal` | Seite oder Haupt-Scrollbereich breiter als der Viewport | P1 |
| `ausserhalb-viewport` | Element ragt teilweise links/rechts heraus (ohne kappenden Vorfahren); feste Elemente auch oben/unten | P1 (Text, Bedienelement, fest), sonst P2 |
| `feste-elemente-ueberlappen` | zwei fixed/sticky-Elemente überlappen (bei offenem Dialog nur, was über dem Dialog liegt) | P1 |
| `ueberdeckt` | Bedienelement an keiner Scrollposition klickbar (`elementFromPoint` am Mittelpunkt, Haupt-Scrollbereich in 100-px-Schritten, auch innere Scroller wie `#scroller`) | P1 |
| `trefferflaeche` | Knöpfe, Links außerhalb Fließtext unter dem Ziel (Pseudo-Elemente mit negativem Inset zählen mit). Ziel auf Touch 44x44; mit Maus über 640 px wie `konto.css`: Knöpfe 36 (absichtlich 40, klein 36), Links 24 (WCAG 2.5.8) | P2 unter 24px, sonst P3 |
| `name-ohne-text` | `aria-label` enthält nicht jede sichtbare Textzeile des Knopfs oder Links (WCAG 2.5.3 Label in Name) | P2 |
| `kontrast` | Text unter 4.5:1 (groß 3:1), Hintergrund aus gemischten Ebenen, Deckkraft der Vorfahren | P1 unter 2, P2 unter 3, sonst P3; gedimmt oder im Rechnungspapier P3 |
| `eingabe-ohne-label` | Eingabe ohne Label/aria-label/title (nur Platzhalter zählt nicht) | P2 |
| `knopf-ohne-name` | Knopf oder Link ohne zugänglichen Namen | P2 |
| `text-abgeschnitten` | Ellipse, line-clamp oder overflow hidden mit verstecktem Inhalt; Bedienelement vom Vorfahren gekappt | P2 (P3, wenn der volle Text im `title` steht), gekappter Knopf P1 |
| `text-ueberdeckt` | Text (am Anfang, in der Mitte, am Ende) wird beim Laden von einem anderen Element derselben Ebene verdeckt, z. B. „Saldwell“ unter der Firmenwahl | P1 |
| `versatz` | Link/Knopf steht nicht auf einer Linie mit dem Text davor (z. B. „Noch kein Konto?“ „Konto anlegen“) | P2 |
| `beschriftung-uneinheitlich` | gleichartige Knöpfe, teils mit, teils ohne sichtbare Beschriftung (z. B. Stepper) | P2 |
| `modus-bruch` | Seite folgt dem angeforderten Modus nicht; App und Konto unterschiedlich bei gleicher Einstellung | P1 |
| `layout-sprung` | CLS (PerformanceObserver `layout-shift`) beim Laden | P1 über 0.25, P2 über 0.1 |
| `konsole`, `csp`, `request` | Konsolenfehler, CSP-Verstöße, Antworten ab 400 und abgebrochene Requests (erwartete: `/api/konto/ich` 401 ohne Anmeldung, ungültige Tokens, 429 durch die Drosselung bei vielen Läufen, z. B. Einladungs-Token; stehen in `befund.json` unter `ansichtenDetail[].erwartet`) | P1 |
| `marke` | Kopf-Logo ist das Beleg-Icon statt der Saldwell-Marke | P2 |
| `text-gedankenstrich`, `text-sie-form` | Regeln aus CLAUDE.md (außerhalb des Rechnungspapiers) | P3 |
| `sprache` | bei EN/TR bleibt alles deutsch, keine Sprachwahl | P3 |

Gleiche Regel, Priorität, Seite und Element werden über Breiten und Modi zusammengefasst. `befund.md` enthält
außerdem einen Konsistenz-Vergleich (Marke, Favicon, Primärknopf, Linkfarbe, Schrift, H1, Hintergrund) und eine
Begriffsliste (Anmelden/Registrieren/Zur App …) über alle Seiten.

## Ausgabe

```
<aus>/befund.md          Bericht, nach Priorität
<aus>/befund.json        alle Funde mit Vorkommen, Kennzahlen je Ansicht, Konsistenz, Modus-Abgleich
<aus>/bilder/<seite>/<breite>-<modus>.png   Viewport-Foto je Ansicht (1x)
<aus>/beispiele/NNN-<regel>-<seite>-<breite>-<modus>.png   wichtigste Funde in 2x, Element magenta umrandet
```

Zwei Läufe vergleichen: `befund.json` → `funde[]` hat stabile Schlüssel (`regel`, `seite`, `selektor`).
