// Reine Logik für das Farbrad (farbrad.js) und die Mini-Vorschau im Reiter „Rechnung“.
// Ohne DOM, damit sie mit node --test prüfbar ist. Farbrechnung kommt aus shared/color.js
// (dieselbe wie im Farbrad der Gratis-App).
import { hsvToHex, hexToHsv, normalizeHex, invoiceTheme, PRESET_COLORS, DEFAULT_COLOR } from '../../shared/color.js';

export { hsvToHex, hexToHsv, normalizeHex };

const grad = (h) => ((h % 360) + 360) % 360;
const klemme = (x) => Math.min(1, Math.max(0, x));

/**
 * Punkt im Rad (Abstand zur Mitte in px, Radius in px) → Farbton und Sättigung.
 * Farbton = Winkel (0° rechts, im Uhrzeigersinn wie im Bildschirm), Sättigung = Abstand zur Mitte.
 */
export function punktImRad(dx, dy, radius) {
  const h = grad((Math.atan2(dy, dx) * 180) / Math.PI);
  const s = radius > 0 ? klemme(Math.hypot(dx, dy) / radius) : 0;
  return { h, s };
}

/** Lage des Griffs in Prozent der Radgröße (für left/top). */
export function griffLage(h, s) {
  const rad = (grad(h) * Math.PI) / 180;
  const r = klemme(s) * 50;
  return { x: 50 + Math.cos(rad) * r, y: 50 + Math.sin(rad) * r };
}

/**
 * Tastatur am Griff (role=slider): links/rechts drehen den Farbton, hoch/runter ändern die Sättigung,
 * Bild auf/ab die Helligkeit. Mit Umschalt größere Schritte. Unbekannte Taste → null.
 */
export function tasteImRad(stand, taste, gross = false) {
  const schritt = gross ? 15 : 4;
  const { h, s, v } = stand;
  switch (taste) {
    case 'ArrowRight': return { h: grad(h + schritt), s, v };
    case 'ArrowLeft': return { h: grad(h - schritt), s, v };
    case 'ArrowUp': return { h, s: klemme(s + schritt / 100), v };
    case 'ArrowDown': return { h, s: klemme(s - schritt / 100), v };
    case 'PageUp': return { h, s, v: klemme(v + schritt / 100) };
    case 'PageDown': return { h, s, v: klemme(v - schritt / 100) };
    case 'Home': return { h: 0, s, v };
    case 'End': return { h: 359, s, v };
    default: return null;
  }
}

/** Wer bei sehr dunkler Helligkeit ins Rad tippt, will die angetippte Farbe sehen: dann kräftiger Wert. */
export function helligkeitNachTipp(v) {
  return v < 0.4 ? 0.75 : v;
}

/** Ansagetext für Screenreader, z. B. „#107569, Farbton 173 Grad, Sättigung 86 %“. */
export function radText({ h, s, v }) {
  return `${hsvToHex(h, s, v)}, Farbton ${Math.round(grad(h))} Grad, Sättigung ${Math.round(s * 100)} %`;
}

/** Gehört die Farbe zu den Vorgaben? Sonst zeigt der Kreis „Eigene Farbe“ sie an. */
export function istVorgabe(hex) {
  const n = normalizeHex(hex);
  return PRESET_COLORS.some((p) => p.hex === n);
}

/**
 * CSS-Variablen für die Mini-Vorschau (wie applyDesign in web/js/preview.js):
 * Titel in lesbarer Farbe, Tabellenkopf gefüllt oder hell, Gesamt leicht getönt.
 */
export function vorschauFarben(farbe, kopf) {
  const t = invoiceTheme(normalizeHex(farbe) ?? DEFAULT_COLOR);
  const hell = kopf === 'light';
  return {
    '--fr-titel': t.text,
    '--fr-kopf-grund': hell ? t.soft : t.accent,
    '--fr-kopf-schrift': hell ? t.text : t.onAccent,
    '--fr-kopf-linie': hell ? t.accent : 'transparent',
    '--fr-gesamt-grund': t.soft,
    '--fr-gesamt-schrift': t.text,
  };
}
