// PDF-Ausgabe je Gerät (web/js/geraet.js): Handy, Tablet mit „Desktop-Website“, In-App-Browser, PC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istMobil, istInAppBrowser, ausgabeWeg } from '../web/js/geraet.js';

const UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidDesktopModus: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  androidWebView: 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  instagram: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  iphoneApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipadOs: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

test('Handy: Android und iPhone sind mobil, PC nicht', () => {
  assert.equal(istMobil({ ua: UA.androidChrome }), true);
  assert.equal(istMobil({ ua: UA.iphoneSafari }), true);
  assert.equal(istMobil({ ua: UA.windows }), false);
  assert.equal(istMobil({ ua: UA.windows, mobilHinweis: true }), true);
});

test('Android mit „Desktop-Website“ und iPad: mobil über Touch (sonst schwarzer Tab statt PDF)', () => {
  assert.equal(istMobil({ ua: UA.androidDesktopModus, touchPunkte: 5, nurTouch: true }), true);
  assert.equal(istMobil({ ua: UA.ipadOs, touchPunkte: 5 }), true);
  // Laptop mit Touchscreen und Maus bleibt PC
  assert.equal(istMobil({ ua: UA.windows, touchPunkte: 10, nurTouch: false }), false);
  assert.equal(istMobil({ ua: UA.androidDesktopModus, touchPunkte: 0, nurTouch: false }), false);
});

test('In-App-Browser erkennen, normale Browser nicht', () => {
  for (const ua of [UA.androidWebView, UA.instagram, UA.iphoneApp]) assert.equal(istInAppBrowser(ua), true, ua);
  for (const ua of [UA.androidChrome, UA.iphoneSafari, UA.iphoneChrome, UA.ipadOs, UA.windows, '']) assert.equal(istInAppBrowser(ua), false, ua);
});

test('Ausgabeweg', () => {
  assert.equal(ausgabeWeg({ mobil: false, inApp: false, tabOffen: true, teilenMoeglich: false }), 'tab');
  assert.equal(ausgabeWeg({ mobil: false, inApp: false, tabOffen: false, teilenMoeglich: true }), 'oeffnen');
  assert.equal(ausgabeWeg({ mobil: true, inApp: false, tabOffen: false, teilenMoeglich: true }), 'teilen');
  assert.equal(ausgabeWeg({ mobil: true, inApp: false, tabOffen: false, teilenMoeglich: false }), 'downloads');
  assert.equal(ausgabeWeg({ mobil: true, inApp: true, tabOffen: false, teilenMoeglich: true }), 'in-app');
});
