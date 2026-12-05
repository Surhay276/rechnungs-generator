/**
 * Wie kommt ein PDF zum Nutzer? Reine Logik ohne DOM (in Node testbar, siehe tests/geraet.test.js).
 *
 * Handy und Tablet: Pop-up-Tabs mit blob-Adressen gehen dort nicht (Android zeigt eine leere schwarze Seite).
 * Das gilt auch für Chrome am Android-Tablet oder mit „Desktop-Website“: dann meldet sich der Browser wie ein
 * PC (Linux, ohne „Android“), hat aber nur einen Touchscreen. In-App-Browser (Instagram, Facebook,
 * Android-WebView, eingebettete Ansichten unter iOS) speichern blob-Downloads oft gar nicht.
 */

/** Eingebettete Browser in Apps: Android-WebView („; wv)“) und bekannte App-Kennungen. */
const IN_APP = /; wv\)|FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Line\/|MicroMessenger|Snapchat|musical_ly|BytedanceWebview|Pinterest/i;
/** iPhone/iPad ohne „Safari/“ in der Kennung: WKWebView einer App (Safari, Chrome und Firefox unter iOS nennen Safari). */
const IOS_OHNE_SAFARI = /(iPhone|iPad|iPod)(?!.*Safari\/)/;

/**
 * @param {{ ua?: string, mobilHinweis?: boolean, touchPunkte?: number, nurTouch?: boolean }} g
 *   mobilHinweis: navigator.userAgentData.mobile; nurTouch: matchMedia('(hover: none) and (pointer: coarse)')
 */
export function istMobil({ ua = '', mobilHinweis = false, touchPunkte = 0, nurTouch = false } = {}) {
  if (mobilHinweis) return true;
  if (/Android|iPhone|iPad|iPod|Mobi|Silk|Kindle/i.test(ua)) return true;
  if (touchPunkte > 1 && /Macintosh/.test(ua)) return true; // iPadOS meldet sich als Mac
  return touchPunkte > 0 && nurTouch; // Android-Tablet oder „Desktop-Website“: Kennung wie am PC, aber nur Touch
}

/** In-App-Browser, in dem ein Download aus der Seite meist nicht ankommt. */
export const istInAppBrowser = (ua = '') => IN_APP.test(ua) || IOS_OHNE_SAFARI.test(ua);

/**
 * Welcher Weg nach dem Speichern?
 * - 'tab': das vorab geöffnete Fenster zeigt das PDF (PC)
 * - 'oeffnen': PC, Pop-up war blockiert: Knopf „Öffnen“ im Hinweis
 * - 'in-app': In-App-Browser: Hinweis, die Seite im Browser zu öffnen (mit „Teilen“, falls möglich)
 * - 'teilen': Handy mit Teilen-Menü
 * - 'downloads': Handy ohne Teilen-Menü
 * @param {{ mobil: boolean, inApp: boolean, tabOffen: boolean, teilenMoeglich: boolean }} lage
 */
export function ausgabeWeg({ mobil, inApp, tabOffen, teilenMoeglich }) {
  if (inApp) return 'in-app';
  if (tabOffen) return 'tab';
  if (!mobil) return 'oeffnen';
  return teilenMoeglich ? 'teilen' : 'downloads';
}
