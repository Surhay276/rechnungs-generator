// Ein Symbolsatz für alle Konto-Seiten: Lucide (https://lucide.dev), Industriestandard wie bei Qonto,
// Untitled UI, Linear. 24 × 24, Linie 2 px, runde Enden. Lizenz ISC (Lucide Contributors), siehe unten.
//
// Verwendung
//   im Skript:  import { ikon } from './ikonen.js';  knopf.append(ikon('send'));
//   im HTML:    <span class="k-ikon-platz" data-ikon="send"></span>  (wird beim Laden durch das SVG ersetzt;
//               der Platzhalter hat schon die Größe, damit nichts springt)
// Ausgabe nur über DOM-Methoden (strenge CSP, kein innerHTML).
//
// Regeln (nach Untitled UI)
//   Strich immer 2 (nie 1,5, 1,75, 2,5 oder 3 mischen), keine gefüllten Symbole, keine Emojis oder
//   Unicode-Zeichen (✓ ✕ ⋮ ⓘ ⚠ …) als Symbol.
//   Größen: 16 px in Chips und kleinen Feldhinweisen (Klasse k-ikon--sm), 20 px in Navigation, Knöpfen
//   und Listen (k-ikon, Standard), 24 px nur in Featured-Icon-Kacheln (k-featured, siehe konto.css).
//   Featured Icon: <span class="k-featured k-featured--lg" aria-hidden="true"><span class="k-ikon-platz" data-ikon="file-text"></span></span>
//   Varianten --erfolg, --fehler, --warnung, --neutral; Größen --sm 32, --md 40, --lg 48, --xl 56 px.
//
// Bedeutung: ein Begriff, ein Symbol, überall gleich
//   Übersicht       home              Rechnung        file-text         Neue Rechnung   file-plus
//   Angebot         file-check        Kunde           users             Serie           repeat
//   Firma           building          Steuer          percent           Bank, Zahlung   landmark
//   Geld eingegangen banknote         Archiv          archive           Export          download
//   ZIP/Paket       file-archive      Doku            book-open         Team            user-plus
//   Person, Konto   user              Einstellungen   settings          Cloud-Backup    cloud
//   E-Mail          mail              Senden          send              Erinnerung      bell
//   Fällig, Zeit    clock             Passwort        lock              Datenschutz     shield
//   Bearbeiten      pencil            Löschen         trash             Mehr            more-horizontal
//   Erfolg, fertig  check-circle (Haken allein: check)                  Info            info
//   Warnung         alert-triangle    Fehler          alert (Kreis mit Ausrufezeichen)
//   Upgrade, Plus   sparkles          Neu laden       rotate-cw         Ansicht anpassen sliders-horizontal
//
// ISC License. Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
// All other copyright (c) for Lucide are held by Lucide Contributors 2022. Permission to use, copy, modify,
// and/or distribute this software for any purpose with or without fee is hereby granted, provided that the
// above copyright notice and this permission notice appear in all copies.

const SVG_NS = 'http://www.w3.org/2000/svg';

// Formen je Symbol: Zeichenkette = path d, Objekt = anderes Element mit Attributen ({ circle: {...} } usw.)
const c = (cx, cy, r) => ({ circle: { cx, cy, r } });
const r = (x, y, width, height, rx = 0) => ({ rect: { x, y, width, height, rx } });

export const IKONEN = Object.freeze({
  // Navigation
  home: ['M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8', 'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  'file-text': ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M10 9H8', 'M16 13H8', 'M16 17H8'],
  'file-check': ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'm9 15 2 2 4-4'],
  'file-plus': ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M9 15h6', 'M12 18v-6'],
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', c(9, 7, 4), 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  user: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', c(12, 7, 4)],
  'user-plus': ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', c(9, 7, 4), 'M19 8v6', 'M22 11h-6'],
  repeat: ['m17 2 4 4-4 4', 'M3 11v-1a4 4 0 0 1 4-4h14', 'm7 22-4-4 4-4', 'M21 13v1a4 4 0 0 1-4 4H3'],
  archive: [r(2, 3, 20, 5, 1), 'M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8', 'M10 12h4'],
  settings: ['M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z', c(12, 12, 3)],
  building: ['M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z', 'M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2', 'M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2', 'M10 6h4', 'M10 10h4', 'M10 14h4', 'M10 18h4'],
  'log-out': ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9'],
  menu: ['M4 12h16', 'M4 6h16', 'M4 18h16'],

  // Aktionen
  plus: ['M5 12h14', 'M12 5v14'],
  // „Senden“ zeigt den Umschlag (Lucide mail): Kunden bekommen die Rechnung per E-Mail
  send: ['m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7', r(2, 4, 20, 16, 2)],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
  upload: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm17 8-5-5-5 5', 'M12 3v12'],
  'cloud-upload': ['M12 13v8', 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242', 'm8 17 4-4 4 4'],
  image: [r(3, 3, 18, 18, 2), c(9, 9, 2), 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'],
  pencil: ['M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z', 'm15 5 4 4'],
  trash: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2', 'M10 11v6', 'M14 11v6'],
  copy: [r(8, 8, 14, 14, 2), 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'],
  eye: ['M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0', c(12, 12, 3)],
  search: [c(11, 11, 8), 'm21 21-4.3-4.3'],
  filter: ['M22 3H2l8 9.46V19l4 2v-8.54L22 3z'],
  'sliders-horizontal': ['M21 4h-7', 'M10 4H3', 'M21 12h-9', 'M8 12H3', 'M21 20h-5', 'M12 20H3', 'M14 2v4', 'M8 10v4', 'M16 18v4'],
  mail: [r(2, 4, 20, 16, 2), 'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7'],
  phone: ['M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z'],
  'more-horizontal': [c(12, 12, 1), c(19, 12, 1), c(5, 12, 1)],
  'more-vertical': [c(12, 12, 1), c(12, 5, 1), c(12, 19, 1)],
  'external-link': ['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
  'rotate-ccw': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
  ban: [c(12, 12, 10), 'm4.9 4.9 14.2 14.2'],
  pause: [r(14, 4, 4, 16, 1), r(6, 4, 4, 16, 1)],
  play: ['m6 3 14 9-14 9V3z'],

  // Richtung
  'chevron-down': ['m6 9 6 6 6-6'],
  'chevron-up': ['m18 15-6-6-6 6'],
  'chevron-right': ['m9 18 6-6-6-6'],
  'chevron-left': ['m15 18-6-6 6-6'],
  'arrow-left': ['m12 19-7-7 7-7', 'M19 12H5'],
  'arrow-right': ['M5 12h14', 'm12 5 7 7-7 7'],
  'arrow-up-right': ['M7 7h10v10', 'M7 17 17 7'],

  // Zustände
  check: ['M20 6 9 17l-5-5'],
  'check-circle': [c(12, 12, 10), 'm9 12 2 2 4-4'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  info: [c(12, 12, 10), 'M12 16v-4', 'M12 8h.01'],
  alert: [c(12, 12, 10), 'M12 8v4', 'M12 16h.01'],
  'alert-triangle': ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'],
  clock: [c(12, 12, 10), 'M12 6v6l4 2'],
  lock: [r(3, 11, 18, 11, 2), 'M7 11V7a5 5 0 0 1 10 0v4'],
  cloud: ['M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z'],
  'cloud-check': ['m17 15-5.5 5.5L9 18', 'M5 17.743A7 7 0 1 1 15.71 10h1.79a4.5 4.5 0 0 1 1.5 8.742'],
  bell: ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'],
  calendar: [r(3, 4, 18, 18, 2), 'M16 2v4', 'M8 2v4', 'M3 10h18'],
  wallet: ['M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1', 'M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4'],
  banknote: [r(2, 6, 20, 12, 2), c(12, 12, 2), 'M6 12h.01M18 12h.01'],
  receipt: ['M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z', 'M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8', 'M12 17.5v-11'],
  'file-archive': ['M10 12v-1', 'M10 18v-2', 'M10 7V6', 'M14 2v4a2 2 0 0 0 2 2h4', 'M15.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v16a2 2 0 0 0 .274 1.01', c(10, 20, 2)],
  sun: [c(12, 12, 4), 'M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'],
  moon: ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'],
  shield: ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'],
  // Ergänzt für Nachrichtenvorlagen im Versand
  'bookmark-plus': ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z', 'M12 7v6', 'M15 10H9'],
  // Ergänzt für Passwortfelder (Anmelden, Registrieren, Einladung)
  'eye-off': ['M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49', 'M14.084 14.158a3 3 0 0 1-4.242-4.242', 'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143', 'm2 2 20 20'],

  // Ergänzt für die Bedeutungstabelle oben (Steuer, Bank, Doku, Upgrade, Fehler, Neu laden)
  percent: ['M19 5 5 19', c(6.5, 6.5, 2.5), c(17.5, 17.5, 2.5)],
  landmark: ['M10 18v-7', 'M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z', 'M14 18v-7', 'M18 18v-7', 'M3 22h18', 'M6 18v-7'],
  'credit-card': [r(2, 5, 20, 14, 2), 'M2 10h20'],
  'book-open': ['M12 7v14', 'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z'],
  sparkles: ['M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z', 'M20 3v4', 'M22 5h-4', 'M4 17v2', 'M5 18H3'],
  'x-circle': [c(12, 12, 10), 'm15 9-6 6', 'm9 9 6 6'],
  'rotate-cw': ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
  'user-round': [c(12, 8, 5), 'M20 21a8 8 0 0 0-16 0'],
  list: ['M3 12h.01', 'M3 18h.01', 'M3 6h.01', 'M8 12h13', 'M8 18h13', 'M8 6h13'],
});

// Lucide-Namen als zweite Schreibweise (gleiche Formen, damit Bedeutung und Name nie auseinanderlaufen)
const ALIAS = Object.freeze({
  'building-2': 'building',
  'circle-check': 'check-circle',
  'circle-alert': 'alert',
  'circle-x': 'x-circle',
  'triangle-alert': 'alert-triangle',
  ellipsis: 'more-horizontal',
});

/** Formen eines Symbols (Alias aufgelöst, Unbekanntes wird zum Fehler-Kreis). */
export function ikonFormen(name) {
  return IKONEN[name] ?? IKONEN[ALIAS[name]] ?? IKONEN.alert;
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
