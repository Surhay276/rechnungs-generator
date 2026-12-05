// Ende-zu-Ende-Prüfung des ganzen Onboardings gegen einen lokal gestarteten Server.
//
// Aufruf:  DB_HOST=127.0.0.1 DB_USER=… DB_PASSWORD=… DB_NAME=saldwell_test npm run test:e2e
//
// Braucht eine eigene Test-Datenbank (DB_NAME enthält "test", wie bei den Server-Tests) und
// Playwright mit Chromium (wird nicht über package.json installiert, z. B. global: npm i -g playwright).
// Ablauf: Migrationen, Server über buildApp auf einem freien Port, ohne SMTP (Mails landen im Speicher),
// dann drei Abläufe im Browser:
//   1. Gast: Willkommensseite nur mit Datenschutz-Zustimmung, Firmendaten, Erfolg, beim Neuladen kein Willkommen,
//      neue Sitzung: Willkommen einmal, Firmendaten werden nicht noch einmal gefragt
//   2. Export: nur die Steuernummer fehlt, das Fenster „fehlende Angaben“ fragt genau diese ab
//   3. Konto: registrieren, bestätigen, Einrichtung mit Übernahme, Dashboard, keine Dubletten nach der Cloud-Brücke
// Angelegte Nutzer und Firmen werden danach wieder gelöscht (nur die eigenen, über ihre IDs).
// Bei Fehlern: Bildschirmfotos im Temp-Ordner, Exit-Code 1.
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

import { buildApp } from '../server/app.js';
import { createDb } from '../server/db/pool.js';
import { migrate } from '../server/db/migrate.js';
import { createMemoryMailer } from '../server/mail/index.js';
import { emptySettings, newInvoice, normalize, emptyCustomer } from '../web/js/store.js';
import { STORE_KEY, ONBOARDING_KEY } from '../shared/speicher-schluessel.js';

const env = process.env;
const PASSWORT = 'e2e-sehr-geheimes-passwort';
const STEUERNUMMER = '12/345/67890';
const TIMEOUT = 10_000;

// ---------- Ausgabe ----------

const fehler = [];
let fotoOrdner = null;
let aktuelleSeite = null;

const log = (text) => console.log(text);
const abschnitt = (titel) => console.log(`\n${titel}`);

class PruefFehler extends Error {}

function erwarte(bedingung, meldung) {
  if (!bedingung) throw new PruefFehler(meldung);
}

/** Ein Prüfschritt: ✓ bei Erfolg, ✗ mit Grund und Bildschirmfoto bei Fehler. Fehler brechen den Ablauf ab. */
async function schritt(name, fn) {
  try {
    const zusatz = await fn();
    log(`  ✓ ${name}${zusatz ? ` (${zusatz})` : ''}`);
  } catch (err) {
    const grund = err instanceof PruefFehler ? err.message : String(err?.message ?? err).split('\n')[0];
    let foto = '';
    if (aktuelleSeite && !aktuelleSeite.isClosed()) {
      try {
        fotoOrdner ??= await mkdtemp(join(tmpdir(), 'saldwell-e2e-'));
        const datei = join(fotoOrdner, `${String(fehler.length + 1).padStart(2, '0')}-${name.replace(/[^a-z0-9äöüß]+/gi, '-').slice(0, 60)}.png`);
        await aktuelleSeite.screenshot({ path: datei, fullPage: true });
        foto = `\n      Bildschirmfoto: ${datei}`;
      } catch { /* Foto ist nur eine Hilfe */ }
    }
    log(`  ✗ ${name}\n      ${grund}${foto}`);
    fehler.push(`${name}: ${grund}`);
    throw new AbbruchFehler();
  }
}
class AbbruchFehler extends Error {}

/** Führt einen Ablauf aus; ein fehlgeschlagener Schritt beendet nur diesen Ablauf. */
async function ablauf(titel, fn) {
  abschnitt(titel);
  try {
    await fn();
  } catch (err) {
    if (!(err instanceof AbbruchFehler)) {
      log(`  ✗ Unerwarteter Fehler: ${err?.stack ?? err}`);
      fehler.push(`${titel}: ${err?.message ?? err}`);
    }
  }
}

// ---------- Vorbereitung ----------

function pruefeUmgebung() {
  const fehlend = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'].filter((k) => env[k] === undefined || (k !== 'DB_PASSWORD' && env[k] === ''));
  if (fehlend.length) {
    console.error(`✗ Umgebungsvariable(n) fehlen: ${fehlend.join(', ')}. Beispiel:\n  DB_HOST=127.0.0.1 DB_USER=… DB_PASSWORD=… DB_NAME=saldwell_test npm run test:e2e`);
    process.exit(1);
  }
  if (!/test/i.test(env.DB_NAME)) {
    console.error('✗ DB_NAME enthält nicht "test". Zum Schutz der Produktionsdatenbank läuft die Prüfung nur gegen eine Test-Datenbank.');
    process.exit(1);
  }
}

function ladePlaywright() {
  try {
    return createRequire(import.meta.url)('playwright');
  } catch {
    console.error('✗ Playwright nicht gefunden. Bitte installieren (z. B. npm i -g playwright && npx playwright install chromium).');
    process.exit(1);
  }
}

function freierPort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

// ---------- Testdaten (Format wie web/js/store.js) ----------

function firma(extra = {}) {
  const s = emptySettings();
  Object.assign(s.company, { name: 'E2E Testfirma', street: 'Teststraße 1', zip: '10115', city: 'Berlin', legalForm: 'einzel', ...extra });
  return s;
}

function rechnung(base, kunde, beschreibung, preis) {
  const inv = newInvoice(base);
  inv.customer = { ...emptyCustomer(), ...kunde };
  inv.items = [{ description: beschreibung, details: '', quantity: '1', unit: 'H87', unitPrice: preis, taxType: 'S19', discount: null }];
  base.invoices.push(inv);
  return inv;
}

const KUNDE_A = { id: 'e2e-kunde-a', name: 'Kunde Muster GmbH', street: 'Hauptstraße 5', zip: '12043', city: 'Berlin' };
const KUNDE_B = { id: 'e2e-kunde-b', name: 'Beispiel Bäckerei', street: 'Marktplatz 2', zip: '20095', city: 'Hamburg' };

/** Gaststand mit einem Entwurf, bei dem nur die Steuernummer der eigenen Firma fehlt. */
function storeNurSteuerFehlt() {
  const base = { settings: firma(), customers: [], invoices: [] };
  const inv = rechnung(base, KUNDE_A, 'Beratung', '100,00');
  return normalize({ ...base, currentId: inv.id });
}

/** Gaststand mit vollständiger Firma, zwei Entwürfen und zwei Kunden (für die Übernahme ins Konto). */
function storeFuerUebernahme() {
  const base = { settings: firma({ taxId: STEUERNUMMER }), customers: [{ ...emptyCustomer(), ...KUNDE_A }, { ...emptyCustomer(), ...KUNDE_B }], invoices: [] };
  rechnung(base, KUNDE_A, 'Beratung', '100,00');
  const inv = rechnung(base, KUNDE_B, 'Webdesign', '850,00');
  return normalize({ ...base, currentId: inv.id });
}

/** Neuer Browser-Kontext; externe Adressen (Adresssuche, Kurse) werden blockiert, damit nichts hängt. */
async function neuerKontext(browser, baseURL, { store = null, onboarding = null } = {}) {
  const ctx = await browser.newContext({ baseURL, locale: 'de-DE', viewport: { width: 1280, height: 900 } });
  ctx.setDefaultTimeout(TIMEOUT);
  await ctx.route((url) => url.origin !== baseURL, (route) => route.abort());
  if (store || onboarding) {
    // Nur beim ersten Laden setzen, danach gehört der Speicher der App
    await ctx.addInitScript(({ keys, store: s, onboarding: o }) => {
      if (localStorage.getItem('e2e:vorbelegt')) return;
      localStorage.setItem('e2e:vorbelegt', '1');
      if (s) localStorage.setItem(keys.store, JSON.stringify(s));
      if (o) localStorage.setItem(keys.onboarding, JSON.stringify(o));
    }, { keys: { store: STORE_KEY, onboarding: ONBOARDING_KEY }, store, onboarding });
  }
  return ctx;
}

const leseStore = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), STORE_KEY);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wartet, bis die Gratis-App geladen ist: Startseite oder Editor sichtbar, .first-run entfernt. */
async function appBereit(page) {
  await page.waitForFunction(() => {
    const sichtbar = (el) => el && el.getClientRects().length > 0;
    const geladen = !document.documentElement.classList.contains('first-run') || document.getElementById('willkommen')?.open;
    return geladen && (sichtbar(document.getElementById('start')) || sichtbar(document.querySelector('.step[data-step="1"]')));
  });
}

/** Von der Startseite in den Editor („Weiter bearbeiten“), falls die Startseite zu sehen ist. */
async function zumEditor(page) {
  const weiter = page.locator('#start-weiter');
  if (await weiter.isVisible()) await weiter.click();
  await page.locator('.step[data-step="1"]').waitFor({ state: 'visible' });
}

/** Datenschutz-Zustimmung auf der Willkommensseite per Klick setzen (wie ein Nutzer). */
async function zustimmen(page) {
  const haken = page.locator('#wk-datenschutz');
  await haken.check().catch(async () => {
    // Falls das Kästchen selbst verdeckt gestaltet ist: auf den Text der Beschriftung klicken (nicht auf den Link)
    await page.locator('label.wk-haekchen').click({ position: { x: 8, y: 8 } });
  });
  erwarte(await haken.isChecked(), 'Datenschutz-Kästchen lässt sich nicht anhaken');
}

// ---------- Abläufe ----------

async function ablaufGast(browser, baseURL) {
  const ctx = await neuerKontext(browser, baseURL);
  const page = await ctx.newPage();
  aktuelleSeite = page;
  const dialog = page.locator('#willkommen');
  try {
    await schritt('Erster Besuch zeigt die Willkommensseite mit Wahl Konto oder ohne Konto', async () => {
      await page.goto('/');
      await dialog.waitFor({ state: 'visible' });
      await dialog.getByRole('heading', { name: 'Willkommen bei Saldwell' }).waitFor();
      await dialog.getByRole('link', { name: 'Kostenloses Konto erstellen' }).waitFor();
      await dialog.getByRole('button', { name: 'Ohne Konto weiter' }).waitFor();
      erwarte(!(await page.locator('#wk-datenschutz').isChecked()), 'Datenschutz ist schon angehakt');
    });
    await schritt('Ohne Zustimmung geht es nicht weiter (auch nicht mit Escape)', async () => {
      await dialog.getByRole('button', { name: 'Ohne Konto weiter' }).click();
      await page.locator('#wk-datenschutz-fehler').waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await pause(300);
      erwarte(await page.evaluate(() => document.getElementById('willkommen').open), 'Willkommensseite ließ sich ohne Zustimmung schließen');
      erwarte(await dialog.getByRole('heading', { name: 'Willkommen bei Saldwell' }).isVisible(), 'Firmendaten ohne Zustimmung erreicht');
      return (await page.locator('#wk-datenschutz-fehler').textContent())?.trim();
    });
    await schritt('Zustimmung anklicken, „Ohne Konto weiter“ öffnet Schritt 1 „Deine Firma“', async () => {
      await zustimmen(page);
      await dialog.getByRole('button', { name: 'Ohne Konto weiter' }).click();
      await dialog.getByRole('heading', { name: 'Deine Firma' }).waitFor();
      erwarte(await page.locator('#wk-datenschutz-fehler').isHidden(), 'Fehlermeldung zur Zustimmung bleibt stehen');
    });
    await schritt('Name und Anschrift eintragen, „Weiter“ zu Schritt 2 „Deine Steuer“', async () => {
      await dialog.getByLabel('Name oder Firma').fill('E2E Gastfirma');
      await dialog.getByLabel('Straße und Hausnummer').fill('Teststraße 1');
      await dialog.getByLabel('PLZ').fill('10115');
      await dialog.getByLabel('Ort').fill('Berlin');
      await dialog.getByRole('button', { name: 'Weiter' }).click();
      await dialog.getByRole('heading', { name: 'Deine Steuer' }).waitFor();
    });
    await schritt('Steuernummer eintragen und speichern', async () => {
      await dialog.getByLabel('Steuernummer oder USt-IdNr.').fill(STEUERNUMMER);
      await dialog.getByRole('button', { name: 'Speichern' }).click();
    });
    await schritt('Abschluss „Alles bereit.“ bleibt stehen, bis jemand wählt', async () => {
      await dialog.getByRole('heading', { name: 'Alles bereit.' }).waitFor();
      await pause(1500);
      erwarte(await page.evaluate(() => document.getElementById('willkommen').open), 'Abschluss hat sich von selbst geschlossen');
    });
    await schritt('„Erst umsehen“ schließt die Seite', async () => {
      await dialog.getByRole('button', { name: 'Erst umsehen' }).click();
      await dialog.waitFor({ state: 'hidden' });
    });
    await schritt('Fokus landet danach nicht auf body', async () => {
      const fokus = await page.evaluate(() => {
        const el = document.activeElement;
        return el && el !== document.body ? el.id || el.tagName : null;
      });
      erwarte(fokus, 'Fokus liegt auf body');
      return fokus;
    });
    await schritt('Firmendaten im Browser gespeichert', async () => {
      await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.settings?.company?.name === 'E2E Gastfirma', STORE_KEY);
      const c = (await leseStore(page)).settings.company;
      erwarte(c.street === 'Teststraße 1' && c.zip === '10115' && c.city === 'Berlin', `Anschrift falsch gespeichert: ${c.street}, ${c.zip} ${c.city}`);
      erwarte(c.taxId === STEUERNUMMER, `Steuernummer erwartet ${STEUERNUMMER}, gefunden "${c.taxId}"`);
    });
    await schritt('Nach dem Neuladen kein Willkommensfenster mehr', async () => {
      await page.reload();
      await appBereit(page);
      await pause(800);
      erwarte(!(await page.evaluate(() => document.getElementById('willkommen').open)), 'Willkommensfenster ist wieder offen');
    });
    await schritt('Neue Sitzung: Willkommen einmal, ohne Zustimmungsfeld, Firmendaten nicht noch einmal gefragt', async () => {
      // Neuer Tab = neuer sessionStorage, localStorage (Zustimmung, Firmendaten) bleibt
      const p2 = await ctx.newPage();
      aktuelleSeite = p2;
      await p2.goto('/');
      const w = p2.locator('#willkommen');
      await w.waitFor({ state: 'visible' });
      erwarte(await p2.locator('#wk-zustimmung').isHidden(), 'Zustimmung wird erneut abgefragt');
      await w.getByRole('button', { name: 'Ohne Konto weiter' }).click();
      await w.waitFor({ state: 'hidden' });
      erwarte(!(await p2.evaluate(() => document.getElementById('willkommen').open)), 'Firmendaten werden noch einmal abgefragt');
      await p2.close();
      aktuelleSeite = page;
    });
  } finally {
    await ctx.close();
  }
}

async function ablaufExport(browser, baseURL) {
  const store = storeNurSteuerFehlt();
  const onboarding = { gast: { gesehen: new Date().toISOString(), erledigt: null, datenschutz: new Date().toISOString() } };
  const ctx = await neuerKontext(browser, baseURL, { store, onboarding });
  const page = await ctx.newPage();
  aktuelleSeite = page;
  // Das PDF öffnet sich in einem neuen Tab: einfach wieder schließen
  ctx.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });
  const fa = page.locator('#fehlende-angaben');
  try {
    await schritt('Gast mit Entwurf und Zustimmung: Willkommen einmal pro Sitzung, „Ohne Konto weiter“, Firmendaten „Später“', async () => {
      await page.goto('/');
      const w = page.locator('#willkommen');
      await w.waitFor({ state: 'visible' });
      erwarte(await page.locator('#wk-zustimmung').isHidden(), 'Zustimmung wird trotz Zustimmung abgefragt');
      await w.getByRole('button', { name: 'Ohne Konto weiter' }).click();
      // Steuernummer fehlt: Firmendaten-Schritt, hier bewusst später
      await page.locator('#wk-spaeter').click();
      await w.waitFor({ state: 'hidden' });
      await appBereit(page);
      await page.reload();
      await appBereit(page);
      await pause(800);
      erwarte(!(await page.evaluate(() => document.getElementById('willkommen').open)), 'Willkommen erscheint in derselben Sitzung noch einmal');
    });
    await schritt('Export starten (Schritt 3, „PDF exportieren“)', async () => {
      await zumEditor(page);
      await page.locator('.step[data-step="3"]').click();
      await page.locator('#next-step').click();
      await fa.waitFor({ state: 'visible' });
    });
    await schritt('Fenster fragt nur die Steuernummer ab', async () => {
      const sichtbar = await fa.locator('.wk-feld:not([hidden]) input').evaluateAll((els) => els.map((e) => e.id));
      erwarte(sichtbar.length === 1 && sichtbar[0] === 'fa-steuer', `Sichtbare Felder: ${sichtbar.join(', ') || 'keine'}`);
      await fa.getByRole('heading', { name: 'Für die Rechnung fehlt noch' }).waitFor();
      return 'fa-steuer';
    });
    await schritt('Steuernummer eintragen, „Speichern und weiter“', async () => {
      await fa.getByLabel('Steuernummer oder USt-IdNr.').fill(STEUERNUMMER);
      await fa.getByRole('button', { name: 'Speichern und weiter' }).click();
      await fa.waitFor({ state: 'hidden' });
    });
    const fin = page.locator('#finalize');
    await schritt('Export läuft weiter: „Rechnung abschließen?“', async () => {
      await fin.waitFor({ state: 'visible' });
      await fin.getByRole('heading', { name: 'Rechnung abschließen?' }).waitFor();
    });
    await schritt('Abschließen erzeugt das PDF und schreibt die Rechnung fest', async () => {
      await fin.getByRole('button', { name: 'Abschließen & PDF exportieren' }).click();
      await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.invoices?.[0]?.status === 'erstellt', STORE_KEY, { timeout: 30_000 });
      const s = await leseStore(page);
      erwarte(s.settings.company.taxId === STEUERNUMMER, `Steuernummer nicht in den Firmendaten: "${s.settings.company.taxId}"`);
      erwarte(s.invoices[0].snapshot?.company?.taxId === STEUERNUMMER, 'Steuernummer fehlt in der festgeschriebenen Rechnung');
    });
  } finally {
    await ctx.close();
  }
}

async function ablaufKonto(browser, baseURL, { app, mailer, pool, angelegt }) {
  const store = storeFuerUebernahme();
  const gastIds = store.invoices.map((i) => i.id).sort();
  const email = `e2e-${randomBytes(6).toString('hex')}@test.example`;
  angelegt.emails.push(email);
  const ctx = await neuerKontext(browser, baseURL, { store });
  const page = await ctx.newPage();
  aktuelleSeite = page;
  const api = async (pfad) => {
    const r = await ctx.request.get(pfad);
    erwarte(r.ok(), `GET ${pfad}: HTTP ${r.status()}`);
    return r.json();
  };
  try {
    await schritt('Registrieren: Hinweis auf die Übernahme der Gast-Daten', async () => {
      // weiter geht über den Bestätigungslink und die Anmeldung mit (server/auth/index.js)
      await page.goto(`/konto/registrieren.html?weiter=${encodeURIComponent('/konto/willkommen.html')}`);
      // Der Firmenname geht ohne eigenes Feld mit (konto/js/registrieren.js), geprüft später über /api/firma
      await page.locator('#gast-hinweis').waitFor({ state: 'visible' });
      erwarte(await page.locator('#firma').count() === 0, 'Altes Feld #firma ist wieder da');
    });
    await schritt('Konto anlegen', async () => {
      await page.getByLabel('E-Mail').fill(email);
      await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
      await page.locator('#zustimmung').check();
      await page.getByRole('button', { name: 'Konto anlegen' }).click();
      await page.getByRole('heading', { name: 'Schau in dein Postfach' }).waitFor();
      const [[u]] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
      erwarte(u, 'Nutzer nicht in der Datenbank');
      angelegt.nutzer.push(u.id);
    });
    let link;
    await schritt('Bestätigungsmail mit Link', async () => {
      await app.kontoMailsAbwarten();
      const mail = mailer.outbox.findLast((m) => m.to === email);
      erwarte(mail, 'keine Mail im Postfach');
      link = /https?:\/\/\S+\/konto\/bestaetigen\.html#token=[A-Za-z0-9_-]+(?:&weiter=\S+)?/.exec(mail.text)?.[0];
      erwarte(link && /&weiter=%2Fkonto%2Fwillkommen\.html$/.test(link), `weiter fehlt im Link: ${link}`);
      erwarte(link?.startsWith(baseURL), `Link fehlt oder zeigt nicht auf ${baseURL}`);
    });
    await schritt('Link öffnen: „E-Mail bestätigt“', async () => {
      await page.goto(link);
      await page.getByRole('heading', { name: 'E-Mail bestätigt' }).waitFor();
    });
    await schritt('„Zur Anmeldung“, anmelden, weiter zu /konto/willkommen.html', async () => {
      // Bestätigen legt keine Sitzung an: erst anmelden, dann geht es zum weiter-Ziel
      await page.getByRole('link', { name: 'Zur Anmeldung' }).click();
      await page.waitForURL(/\/konto\/anmelden\.html/);
      await page.getByLabel('E-Mail').fill(email);
      await page.getByLabel('Passwort', { exact: true }).fill(PASSWORT);
      await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
      await page.waitForURL(/\/konto\/willkommen\.html/);
      await page.locator('#schritt-uebernahme').waitFor({ state: 'visible' });
      const fund = await page.locator('#fund-text').textContent();
      erwarte(/2 Rechnungen/.test(fund), `Fundtext: "${fund}"`);
      return fund;
    });
    await schritt('„In mein Konto übernehmen“ meldet die Anzahl', async () => {
      await page.getByRole('button', { name: 'In mein Konto übernehmen' }).click();
      const zeile = page.locator('#ergebnis-text');
      await zeile.waitFor({ state: 'visible', timeout: 20_000 });
      const text = await zeile.textContent();
      erwarte(/2 Rechnungen/.test(text) && /deine Firmendaten übernommen/.test(text), `Ergebnis: "${text}"`);
      return text;
    });
    const firmaSchritt = page.locator('#schritt-firma');
    const bezahlung = page.locator('#schritt-bezahlung');
    await schritt('Firmendaten aus der Gratis-App werden nicht noch einmal abgefragt', async () => {
      await page.locator('#uebernahme-weiter').click();
      await page.locator('#schritt-firma:not([hidden]), #schritt-bezahlung:not([hidden])').first().waitFor({ state: 'visible' });
      const soll = { name: 'E2E Testfirma', street: 'Teststraße 1', zip: '10115', city: 'Berlin', taxId: STEUERNUMMER };
      const { settings } = await api('/api/firma');
      const falsch = Object.keys(soll).filter((k) => settings?.company?.[k] !== soll[k]);
      erwarte(!falsch.length, `Im Konto abweichend: ${falsch.map((k) => `${k}="${settings?.company?.[k] ?? ''}"`).join(', ')}`);
      erwarte(await firmaSchritt.isHidden(), 'Schritt „Deine Firma“ fragt die schon übernommenen Firmendaten noch einmal ab');
      return 'direkt „Bezahlt werden“';
    });
    await schritt('Schritt „Bezahlt werden“ ist offen', async () => {
      await bezahlung.waitFor({ state: 'visible' });
    });
    await schritt('„Später erledigen“ führt zu „Alles bereit.“', async () => {
      await bezahlung.getByRole('button', { name: 'Später erledigen' }).click();
      await page.getByRole('heading', { name: 'Alles bereit.' }).waitFor();
    });
    await schritt('„Zur Übersicht“ öffnet /konto/', async () => {
      await page.locator('#schritt-fertig').locator('#zum-dashboard').click();
      await page.waitForURL((u) => u.pathname === '/konto/' || u.pathname === '/konto/index.html');
    });
    await schritt('Dashboard zeigt die Karte „Einrichtung“, solange etwas offen ist', async () => {
      const stand = await api('/api/konto/einrichtung');
      const offen = stand.schritte.filter((s) => !s.erledigt).map((s) => s.key);
      erwarte(!offen.includes('firma'), 'Übersicht fragt die Firmendaten noch einmal ab');
      if (stand.fertig || stand.ausgeblendet) return `nichts offen, Karte nicht nötig`;
      await page.locator('#einrichtung').waitFor({ state: 'visible' });
      return `offen: ${offen.join(', ')}`;
    });
    await schritt('API: Gastrechnungen im Konto', async () => {
      const { rechnungen } = await api('/api/rechnungen');
      const ids = rechnungen.map((r) => r.clientId).sort();
      erwarte(JSON.stringify(ids) === JSON.stringify(gastIds), `erwartet ${gastIds.join(', ')}, gefunden ${ids.join(', ') || 'keine'}`);
      return `${ids.length} Rechnungen`;
    });
    await schritt('Editor öffnen (Cloud-Brücke), kein Willkommensfenster', async () => {
      await page.goto('/?editor');
      await appBereit(page);
      erwarte(!(await page.evaluate(() => document.getElementById('willkommen').open)), 'Gast-Willkommen erscheint trotz Konto');
    });
    await schritt('Nach 5 s Abgleich: keine Dubletten', async () => {
      await pause(5000);
      const { rechnungen } = await api('/api/rechnungen');
      const ids = rechnungen.map((r) => r.clientId);
      const nummern = rechnungen.map((r) => r.number);
      erwarte(new Set(ids).size === ids.length && new Set(nummern).size === nummern.length, `doppelte Einträge: ${nummern.join(', ')}`);
      erwarte(JSON.stringify([...ids].sort()) === JSON.stringify(gastIds), `Server: ${ids.join(', ')}`);
      const lokal = (await leseStore(page)).invoices.filter((i) => i.items.some((it) => it.description));
      erwarte(lokal.length === gastIds.length, `im Browser ${lokal.length} Rechnungen mit Inhalt, erwartet ${gastIds.length}`);
      const { kunden } = await api('/api/kunden');
      const kn = kunden.map((k) => k.data?.name ?? k.clientId);
      erwarte(new Set(kunden.map((k) => k.clientId)).size === kunden.length && new Set(kn).size === kn.length, `doppelte Kunden: ${kn.join(', ')}`);
      erwarte(kn.length === 2, `erwartet 2 Kunden, gefunden ${kn.length}: ${kn.join(', ')}`);
      return `${ids.length} Rechnungen, ${kn.length} Kunden`;
    });
    await schritt('Neues Gerät (nur Sitzung, leerer Browser): kein Gast-Willkommen, kein Gast-Hinweis', async () => {
      const neu = await browser.newContext({ baseURL, locale: 'de-DE', viewport: { width: 390, height: 844 } });
      try {
        await neu.addCookies(await ctx.cookies());
        const p2 = await neu.newPage();
        // Zustand beim ersten Zeichnen festhalten, bevor die Cloud-Brücke /api/konto/ich kennt.
        // In sessionStorage, weil die Brücke nach dem Laden aus der Cloud die Seite einmal neu lädt.
        await p2.addInitScript(() => {
          document.addEventListener('DOMContentLoaded', () => {
            const w = document.getElementById('willkommen');
            const h = document.getElementById('start-hinweis');
            const merke = () => {
              if (w?.open) sessionStorage.setItem('e2e:gast-willkommen', '1');
              if (h && !h.hidden) sessionStorage.setItem('e2e:gast-hinweis', '1');
            };
            merke();
            new MutationObserver(merke).observe(document.body, { attributes: true, subtree: true, childList: true });
          });
        });
        await p2.goto('/?editor');
        await p2.waitForSelector('#sw-konto:not(.sw-konto--anmelden)', { state: 'attached' });
        await pause(1500);
        await p2.waitForSelector('#sw-konto:not(.sw-konto--anmelden)', { state: 'attached' });
        const funde = await p2.evaluate(() => ({ w: Boolean(sessionStorage.getItem('e2e:gast-willkommen')), h: Boolean(sessionStorage.getItem('e2e:gast-hinweis')) }));
        erwarte(!funde.w, 'Gast-Willkommen blitzt auf');
        erwarte(!funde.h, '„Deine Rechnungen liegen nur in diesem Browser“ erscheint trotz Konto');
      } finally {
        await neu.close();
      }
    });
  } finally {
    await ctx.close();
  }
}

// ---------- Aufräumen ----------

/** Löscht nur die eigenen Nutzer und deren Firmen, samt Rechnungen und Archiv (GoBD-Sperre nur für diese Verbindung aufgehoben). */
async function aufraeumen(pool, angelegt) {
  for (const email of angelegt.emails) {
    const [z] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    for (const { id } of z) if (!angelegt.nutzer.includes(id)) angelegt.nutzer.push(id);
  }
  const nutzer = angelegt.nutzer;
  if (!nutzer.length) return 0;
  const [f] = await pool.query(
    'SELECT id FROM companies WHERE owner_user_id IN (?) UNION SELECT company_id FROM company_members WHERE user_id IN (?)',
    [nutzer, nutzer],
  );
  const firmen = f.map((r) => r.id);
  // Firmen, in denen noch fremde Mitglieder sind, nie anfassen
  const [fremd] = firmen.length
    ? await pool.query('SELECT DISTINCT company_id FROM company_members WHERE company_id IN (?) AND user_id NOT IN (?)', [firmen, nutzer])
    : [[]];
  const eigene = firmen.filter((id) => !fremd.some((r) => String(r.company_id) === String(id)));
  const [spalten] = await pool.query(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME IN ('company_id', 'user_id') AND TABLE_NAME NOT IN ('companies', 'users')`,
  );
  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const { t, c } of spalten) {
      const ids = c === 'company_id' ? eigene : nutzer;
      if (ids.length) await conn.query(`DELETE FROM \`${t}\` WHERE \`${c}\` IN (?)`, [ids]);
    }
    if (eigene.length) await conn.query('DELETE FROM companies WHERE id IN (?)', [eigene]);
    await conn.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => {});
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = NULL').catch(() => {});
    conn.release();
  }
  return nutzer.length;
}

// ---------- Start ----------

async function main() {
  pruefeUmgebung();
  const { chromium } = ladePlaywright();
  console.log('Onboarding Ende-zu-Ende');

  const db = createDb(env, { connectionLimit: 5 });
  const angelegt = { emails: [], nutzer: [] };
  let app;
  let browser;
  try {
    abschnitt('Vorbereitung');
    await schritt(`Migrationen auf ${env.DB_NAME}`, async () => {
      const r = await migrate(db.pool);
      return `${r.applied.length} neu, ${r.alreadyApplied} bereits angewandt`;
    });
    const mailer = createMemoryMailer();
    let baseURL;
    await schritt('Server starten', async () => {
      const port = await freierPort();
      baseURL = `http://127.0.0.1:${port}`;
      app = await buildApp({ logger: false, production: false, noindex: true, db, mailer, appOrigin: baseURL });
      await app.listen({ port, host: '127.0.0.1' });
      return baseURL;
    });
    await schritt('Chromium starten', async () => { browser = await chromium.launch(); });

    await ablauf('1. Gast: Willkommensfenster', () => ablaufGast(browser, baseURL));
    await ablauf('2. Export: nur fehlende Angaben', () => ablaufExport(browser, baseURL));
    await ablauf('3. Konto: Registrierung und Einrichtung', () => ablaufKonto(browser, baseURL, { app, mailer, pool: db.pool, angelegt }));
  } catch (err) {
    if (!(err instanceof AbbruchFehler)) { log(`  ✗ ${err?.stack ?? err}`); fehler.push(String(err?.message ?? err)); }
  } finally {
    abschnitt('Aufräumen');
    await browser?.close().catch(() => {});
    await app?.close().catch(() => {});
    try {
      const n = await aufraeumen(db.pool, angelegt);
      log(`  ✓ ${n} angelegte(r) Nutzer samt Firma gelöscht`);
    } catch (err) {
      log(`  ✗ Aufräumen fehlgeschlagen: ${err.message} (Nutzer-IDs: ${angelegt.nutzer.join(', ') || 'keine'})`);
      fehler.push(`Aufräumen: ${err.message}`);
    }
    await db.close().catch(() => {});
  }

  if (fehler.length) {
    console.log(`\n✗ ${fehler.length} Fehler:`);
    for (const f of fehler) console.log(`  - ${f}`);
    if (fotoOrdner) console.log(`Bildschirmfotos: ${fotoOrdner}`);
    process.exit(1);
  }
  console.log('\n✓ Onboarding vollständig geprüft.');
  process.exit(0);
}

main();
