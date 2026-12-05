/**
 * Schlüssel im localStorage, die mehrere Teile gemeinsam lesen: Gratis-App (web/js), Cloud-Brücke
 * und Einrichtung (konto/js). Eine Quelle, damit sich kein Name einzeln ändert.
 * web/js/boot.js ist ein klassisches Skript ohne Import und nennt 'rechnungen:v3' deshalb selbst.
 */

/** Speicherstand der Gratis-App: Einstellungen, Kunden, Rechnungen. */
export const STORE_KEY = 'rechnungen:v3';
/** Gemerkter Stand der Cloud-Brücke (konto/js/sync-logik.js). Vorhanden = hier war schon ein Konto angemeldet. */
export const CLOUD_KEY = 'saldwell:cloud:v1';
/** Merker für Einrichtung und ersten Export (konto/js/willkommen.js, web/js/erste-rechnung.js), bewusst getrennt vom Speicherstand. */
export const ONBOARDING_KEY = 'saldwell:onboarding:v1';
