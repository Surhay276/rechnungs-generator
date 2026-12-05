// Ein Symbolsatz für alle Konto-Seiten: Lucide (https://lucide.dev), Formen aus lucide-static 1.88.0,
// Industriestandard wie bei Qonto, Stripe und Linear. 24 × 24, runde Enden. Lizenz ISC (Lucide Contributors), siehe unten.
// Die Formen erzeugt scripts/lucide-ikonen.mjs aus den Original-SVG-Dateien (nie von Hand abtippen).
//
// Verwendung
//   im Skript:  import { ikon } from './ikonen.js';  knopf.append(ikon('send'));
//   im HTML:    <span class="k-ikon-platz" data-ikon="send"></span>  (wird beim Laden durch das SVG ersetzt;
//               der Platzhalter hat schon die Größe, damit nichts springt)
// Ausgabe nur über DOM-Methoden (strenge CSP, kein innerHTML).
//
// Regeln
//   Strich nach Anzeigegröße (sichtbar etwa 1,4 bis 1,5 px): bis 16 px Strich 2, 17 bis 22 px Strich 1,75,
//   ab 23 px (Featured-Kacheln, große Leer- und Erfolgssymbole) Strich 1,5. Das regelt konto.css, nicht das Skript.
//   Keine gefüllten Symbole (auch nicht in der aktiven Navigation), keine Emojis oder Unicode-Zeichen
//   (✓ ✕ ⋮ ⓘ ⚠ …) als Symbol.
//   Größen: 16 px in Chips und kleinen Feldhinweisen (Klasse k-ikon--sm), 20 px in Navigation, Knöpfen
//   und Listen (k-ikon, Standard), 24 px nur in Featured-Icon-Kacheln (k-featured, siehe konto.css).
//   Featured Icon: <span class="k-featured k-featured--lg" aria-hidden="true"><span class="k-ikon-platz" data-ikon="file-text"></span></span>
//   Varianten --erfolg, --fehler, --warnung, --neutral; Größen --sm 32, --md 40, --lg 48, --xl 56 px.
//
// Bedeutung: ein Begriff, ein Symbol, überall gleich (Lucide-Namen)
//   Übersicht        house             Rechnung         file-text         Neue Rechnung    plus (Knopf), file-plus (Kachel)
//   Angebot          file-pen-line     Kunde            users             Neuer Kunde      plus
//   Team, einladen   user-plus         Einladung zurückziehen user-x      Serie            repeat
//   Archiv           archive           Export, Download download          ZIP              file-archive
//   CSV              file-spreadsheet  Doku             book-open         Konto, Person    user
//   Kleinunternehmer store             Firma            building-2        Steuer           percent
//   Bank             landmark          Geld eingegangen banknote          Kennzahlen       chart-column
//   Als Nächstes     list-todo         Einstellungen    settings          Cloud-Backup     cloud
//   Abo, Zahlung     credit-card       E-Mail (Kanal)   mail              Senden (Aktion)  send
//   Erinnerung       bell              Mahnung          bell-ring         Fällig, Zeit     clock
//   Verlauf          history           Passwort         lock              Datenschutz      shield-check
//   Bearbeiten       pencil            Entwürfe         file-pen          Löschen          trash-2
//   Mehr             ellipsis (immer waagrecht)          Stornieren       undo-2            Kopie            copy
//   Speichern        save              Vorschau         eye               E-Rechnung XML   file-code
//   Erfolg           circle-check (Haken allein: check)  Info             info              Warnung          triangle-alert
//   Fehler           circle-alert      Abgelehnt        circle-x          Schließen        x
//   Upgrade          sparkles          Neu laden        rotate-cw         Ansicht anpassen sliders-horizontal
//   Externer Link    arrow-up-right (nur extern)         interner Sprung  chevron-right     Zurück           arrow-left
//   Weiter           arrow-right       Standort         map-pin           Hell, Dunkel     sun, moon
//   Abmelden         log-out           Menü             menu              Suche            search
//   Hochladen        upload, cloud-upload
// Ältere Schlüssel (home, building, trash, alert, alert-triangle, check-circle, x-circle, more-horizontal)
// bleiben als zweite Schreibweise gültig, siehe ALIAS.
//
// ISC License. Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
// All other copyright (c) for Lucide are held by Lucide Contributors 2022. Permission to use, copy, modify,
// and/or distribute this software for any purpose with or without fee is hereby granted, provided that the
// above copyright notice and this permission notice appear in all copies.

const SVG_NS = 'http://www.w3.org/2000/svg';

// Formen je Symbol: Zeichenkette = path d, Objekt = anderes Element mit Attributen ({ line: {...} } usw.)
const c = (cx, cy, r) => ({ circle: { cx, cy, r } });
const r = (x, y, width, height, rx = 0) => ({ rect: { x, y, width, height, rx } });

const FORMEN = {
  // ---- Anfang: erzeugt von scripts/lucide-ikonen.mjs, nicht von Hand ändern ----
  // Navigation und Bereiche
  house: ['M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8', 'M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  'file-text': ['M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z', 'M14 2v5a1 1 0 0 0 1 1h5', 'M10 9H8', 'M16 13H8', 'M16 17H8'],
  'file-plus': ['M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z', 'M14 2v5a1 1 0 0 0 1 1h5', 'M9 15h6', 'M12 18v-6'],
  'file-pen-line': ['M14.364 13.634a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506l4.013-4.009a1 1 0 0 0-3.004-3.004z', 'M14.487 7.858A1 1 0 0 1 14 7V2', 'M20 19.645V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l2.516 2.516', 'M8 18h1'],
  'file-pen': ['M12.659 22H18a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v9.34', 'M14 2v5a1 1 0 0 0 1 1h5', 'M10.378 12.622a1 1 0 0 1 3 3.003L8.36 20.637a2 2 0 0 1-.854.506l-2.867.837a.5.5 0 0 1-.62-.62l.836-2.869a2 2 0 0 1 .506-.853z'],
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M16 3.128a4 4 0 0 1 0 7.744', 'M22 21v-2a4 4 0 0 0-3-3.87', c(9, 7, 4)],
  user: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', c(12, 7, 4)],
  'user-plus': ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', c(9, 7, 4), { line: { x1: 19, x2: 19, y1: 8, y2: 14 } }, { line: { x1: 22, x2: 16, y1: 11, y2: 11 } }],
  'user-x': ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', c(9, 7, 4), { line: { x1: 17, x2: 22, y1: 8, y2: 13 } }, { line: { x1: 22, x2: 17, y1: 8, y2: 13 } }],
  repeat: ['m17 2 4 4-4 4', 'M3 11v-1a4 4 0 0 1 4-4h14', 'm7 22-4-4 4-4', 'M21 13v1a4 4 0 0 1-4 4H3'],
  archive: [r(2, 3, 20, 5, 1), 'M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8', 'M10 12h4'],
  settings: ['M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915', c(12, 12, 3)],
  'building-2': ['M10 12h4', 'M10 8h4', 'M14 21v-3a2 2 0 0 0-4 0v3', 'M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2', 'M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16'],
  store: ['M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5', 'M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244', 'M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05'],
  'log-out': ['m16 17 5-5-5-5', 'M21 12H9', 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'],
  menu: ['M4 5h16', 'M4 12h16', 'M4 19h16'],
  'chart-column': ['M3 3v16a2 2 0 0 0 2 2h16', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
  'list-todo': ['M13 5h8', 'M13 12h8', 'M13 19h8', 'm3 17 2 2 4-4', r(3, 4, 6, 6, 1)],
  // Aktionen
  plus: ['M5 12h14', 'M12 5v14'],
  minus: ['M5 12h14'],
  send: ['M10.03 15.76a3 3 0 0 0-1.8-1.8l-5.71-2.08a1 1 0 0 1 .1-1.8l17-7a1 1 0 0 1 1.3 1.3l-7 17a1 1 0 0 1-1.86-.04z', 'M20.7 3.3 9.34 14.66'],
  download: ['M12 15V3', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5'],
  upload: ['M12 3v12', 'm17 8-5-5-5 5', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4'],
  'cloud-upload': ['M12 13v8', 'M5 16.75A7 7 0 1 1 15.71 9h1.79a4.5 4.5 0 0 1 1.5 8.742', 'm9 16 3-3 3 3'],
  image: [r(3, 3, 18, 18, 2), c(9, 9, 2), 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'],
  pencil: ['M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z', 'm15 5 4 4'],
  'trash-2': ['M10 11v6', 'M14 11v6', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M3 6h18', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
  copy: [r(8, 8, 14, 14, 2), 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'],
  save: ['M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7', 'M7 3v4a1 1 0 0 0 1 1h7'],
  eye: ['M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0', c(12, 12, 3)],
  'eye-off': ['M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49', 'M14.084 14.158a3 3 0 0 1-4.242-4.242', 'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143', 'm2 2 20 20'],
  search: ['m21 21-4.34-4.34', c(11, 11, 8)],
  'sliders-horizontal': ['M10 5H3', 'M12 19H3', 'M14 3v4', 'M16 17v4', 'M21 12h-9', 'M21 19h-5', 'M21 5h-7', 'M8 10v4', 'M8 12H3'],
  mail: ['m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7', r(2, 4, 20, 16, 2)],
  ellipsis: [c(12, 12, 1), c(19, 12, 1), c(5, 12, 1)],
  'undo-2': ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11'],
  'rotate-cw': ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
  pause: [r(14, 3, 5, 18, 1), r(5, 3, 5, 18, 1)],
  play: ['M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z'],
  'bookmark-plus': ['M12 7v6', 'M15 10H9', 'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z'],
  history: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 7v5l4 2'],
  // Dateien
  'file-code': ['M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z', 'M14 2v5a1 1 0 0 0 1 1h5', 'M10 12.5 8 15l2 2.5', 'm14 12.5 2 2.5-2 2.5'],
  'file-archive': ['M13.659 22H18a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v11.5', 'M14 2v5a1 1 0 0 0 1 1h5', 'M8 12v-1', 'M8 18v-2', 'M8 7V6', c(8, 20, 2)],
  'file-spreadsheet': ['M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z', 'M14 2v5a1 1 0 0 0 1 1h5', 'M8 13h2', 'M14 13h2', 'M8 17h2', 'M14 17h2'],
  // Richtung
  'chevron-down': ['m6 9 6 6 6-6'],
  'chevron-up': ['m18 15-6-6-6 6'],
  'chevron-right': ['m9 18 6-6-6-6'],
  'chevron-left': ['m15 18-6-6 6-6'],
  'arrow-left': ['m12 19-7-7 7-7', 'M19 12H5'],
  'arrow-right': ['M5 12h14', 'm12 5 7 7-7 7'],
  'arrow-up-right': ['M7 7h10v10', 'M7 17 17 7'],
  'map-pin': ['M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0', c(12, 10, 3)],
  // Zustände
  check: ['M20 6 9 17l-5-5'],
  'circle-check': [c(12, 12, 10), 'm16 9-5.5 5.5L8 12'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  'circle-x': [c(12, 12, 10), 'm15 9-6 6', 'm9 9 6 6'],
  info: [c(12, 12, 10), 'M12 16v-4', 'M12 8h.01'],
  'circle-alert': [c(12, 12, 10), { line: { x1: 12, x2: 12, y1: 8, y2: 12 } }, { line: { x1: 12, x2: 12.01, y1: 16, y2: 16 } }],
  'triangle-alert': ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'],
  clock: [c(12, 12, 10), 'M12 6v6l4 2'],
  lock: [r(3, 11, 18, 11, 2), 'M7 11V7a5 5 0 0 1 10 0v4'],
  'shield-check': ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z', 'm9 12 2 2 4-4'],
  cloud: ['M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9'],
  'cloud-check': ['m17 15-5.5 5.5L9 18', 'M5.516 16.07A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 3.501 7.327'],
  bell: ['M10.268 21a2 2 0 0 0 3.464 0', 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326'],
  'bell-ring': ['M10.268 21a2 2 0 0 0 3.464 0', 'M22 8c0-2.3-.8-4.3-2-6', 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326', 'M4 2C2.8 3.7 2 5.7 2 8'],
  banknote: [r(2, 6, 20, 12, 2), c(12, 12, 2), 'M6 12h.01M18 12h.01'],
  percent: [{ line: { x1: 19, x2: 5, y1: 5, y2: 19 } }, c(6.5, 6.5, 2.5), c(17.5, 17.5, 2.5)],
  landmark: ['M10 18v-7', 'M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z', 'M14 18v-7', 'M18 18v-7', 'M3 22h18', 'M6 18v-7'],
  'credit-card': [r(2, 5, 20, 14, 2), { line: { x1: 2, x2: 22, y1: 10, y2: 10 } }, 'M6 14h2'],
  'book-open': ['M12 5v16', 'M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z'],
  sparkles: ['M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z', 'M20 2v4', 'M22 4h-4', c(4, 20, 2)],
  sun: [c(12, 12, 4), 'M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'],
  moon: ['M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401'],
  // ---- Ende: erzeugt von scripts/lucide-ikonen.mjs ----
};

// Ältere Schlüssel als zweite Schreibweise (gleiche Formen, damit Bedeutung und Name nie auseinanderlaufen)
export const ALIAS = Object.freeze({
  home: 'house',
  building: 'building-2',
  trash: 'trash-2',
  alert: 'circle-alert',
  'alert-triangle': 'triangle-alert',
  'check-circle': 'circle-check',
  'x-circle': 'circle-x',
  'more-horizontal': 'ellipsis',
});

export const IKONEN = Object.freeze({
  ...FORMEN,
  ...Object.fromEntries(Object.entries(ALIAS).map(([alt, name]) => [alt, FORMEN[name]])),
});

/** Formen eines Symbols (Alias aufgelöst, Unbekanntes wird zum Fehler-Kreis). */
export function ikonFormen(name) {
  return IKONEN[name] ?? IKONEN['circle-alert'];
}

/**
 * Symbol als SVG-Element.
 * @param {string} name Schlüssel aus IKONEN
 * @param {string} [klasse] CSS-Klasse (Standard k-ikon: 20 px, Linie in currentColor; k-ikon k-ikon--sm: 16 px)
 */
export function ikon(name, klasse = 'k-ikon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', klasse);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const form of ikonFormen(name)) {
    if (typeof form === 'string') {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', form);
      svg.append(p);
    } else {
      const [tag, attr] = Object.entries(form)[0];
      const e = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attr)) e.setAttribute(k, String(v));
      svg.append(e);
    }
  }
  return svg;
}

/**
 * Featured Icon (Untitled UI): Symbol in heller runder Kachel mit Ring, für Schrittköpfe, Leerzustände,
 * Erfolg und Fehler. Rein dekorativ (aria-hidden), der Text daneben trägt die Aussage.
 * @param {string} name Schlüssel aus IKONEN
 * @param {{ groesse?: 'sm'|'md'|'lg'|'xl', ton?: ''|'erfolg'|'fehler'|'warnung'|'neutral' }} [o]
 */
export function featured(name, { groesse = 'lg', ton = '' } = {}) {
  const kachel = document.createElement('span');
  kachel.className = ['k-featured', `k-featured--${groesse}`, ton ? `k-featured--${ton}` : ''].filter(Boolean).join(' ');
  kachel.setAttribute('aria-hidden', 'true');
  kachel.append(ikon(name));
  return kachel;
}

/** Ersetzt alle Platzhalter <span data-ikon="name"> unterhalb von wurzel durch das SVG (behält die Klassen). */
export function ikonenEinsetzen(wurzel = document) {
  for (const platz of wurzel.querySelectorAll('[data-ikon]')) {
    const svg = ikon(platz.dataset.ikon, ['k-ikon', ...platz.classList].filter((k) => k !== 'k-ikon-platz').join(' '));
    platz.replaceWith(svg);
  }
}

// Seiten, die das Modul laden, bekommen ihre Platzhalter sofort ersetzt
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => ikonenEinsetzen());
  else ikonenEinsetzen();
}
