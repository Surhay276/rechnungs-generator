// Cloud-Brücke: läuft im Editor der Gratis-App, aber nur, wenn der Server sie ausliefert
// (server/konto-seiten.js fügt die Skriptzeile in die Antwort ein, web/ bleibt unverändert).
// Angemeldet: gleicht den Speicherstand der App (localStorage 'rechnungen:v3') mit der Cloud ab.
// Nicht angemeldet: kleiner Link "Anmelden" unten rechts.
import { api, ApiFehler } from './api.js';
import {
  STORE_KEY, CLOUD_KEY, ladeZustand, brauchtDetails, mischeCloud, ermittleAenderungen,
} from './sync-logik.js';

const NEU_GELADEN_KEY = 'saldwell:cloud:neu-geladen';
const PREISE_URL = 'https://saldwell.de/preise';
const TAKT_MS = 3000;

let gemerkt = null;
let letzterText = null;
let laeuft = false;
let gestoppt = false;
let konflikt = false;

// ---------- kleine DOM-Hilfen (nur textContent, keine Inline-Handler) ----------
function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const kind of kinder) if (kind) e.append(kind);
  return e;
}

function ladeStil() {
  if (document.querySelector('link[data-saldwell-bruecke]')) return;
  const link = el('link', { rel: 'stylesheet', href: '/konto/css/bruecke.css?v=1', 'data-saldwell-bruecke': '' });
  document.head.append(link);
}

let abzeichen = null;
function zeigeAbzeichen(zustand) {
  const texte = {
    laedt: 'Cloud: verbindet…',
    gespeichert: 'Cloud: gespeichert',
    speichert: 'Cloud: speichert…',
    offline: 'Cloud: offline',
    konflikt: 'Cloud: neuere Fassung da',
    bestaetigen: 'Cloud: E-Mail bestätigen',
    lokal: 'Cloud: nur im Browser',
  };
  if (!abzeichen) {
    abzeichen = el('div', { klasse: 'sw-cloud', role: 'status', 'aria-live': 'polite' });
    document.body.append(abzeichen);
  }
  const link = el('a', { klasse: 'sw-cloud-link', href: '/konto/', title: 'Zur Konto-Übersicht' }, [
    el('span', { klasse: 'sw-cloud-punkt', 'aria-hidden': 'true' }),
    el('span', { klasse: 'sw-cloud-lang', text: texte[zustand] ?? texte.gespeichert }),
    el('span', { klasse: 'sw-cloud-kurz', 'aria-hidden': 'true', text: 'Cloud' }),
  ]);
  link.setAttribute('aria-label', texte[zustand] ?? texte.gespeichert);
  const teile = [link];
  if (zustand === 'konflikt') {
    const knopf = el('button', { type: 'button', klasse: 'sw-cloud-knopf', text: 'Neu laden' });
    knopf.addEventListener('click', () => location.reload());
    teile.push(knopf);
  }
  abzeichen.dataset.zustand = zustand;
  abzeichen.replaceChildren(...teile);
}

function zeigeAnmelden() {
  const link = el('a', { klasse: 'sw-cloud sw-cloud--anmelden', href: '/konto/anmelden.html?weiter=/', text: 'Anmelden' });
  link.title = 'Mit Konto: Rechnungen auf Handy und PC';
  document.body.append(link);
}

let dialog = null;
function zeigeGrenzeHinweis(daten) {
  const grenze = Number.isInteger(daten?.grenze) ? daten.grenze : 5;
  const url = typeof daten?.upgradeUrl === 'string' && daten.upgradeUrl.startsWith('https://') ? daten.upgradeUrl : PREISE_URL;
  if (!dialog) {
    dialog = el('dialog', { klasse: 'sw-cloud-dialog', 'aria-labelledby': 'sw-cloud-dialog-titel' });
    document.body.append(dialog);
  }
  const ok = el('button', { type: 'button', klasse: 'sw-cloud-dialog-ok', text: 'Alles klar' });
  ok.addEventListener('click', () => dialog.close());
  dialog.replaceChildren(
    el('h2', { id: 'sw-cloud-dialog-titel', text: 'Deine Rechnung ist sicher' }),
    el('p', { text: `Du hast diesen Monat ${grenze} Rechnungen in der Cloud erstellt. Die Rechnung ist in deinem Browser gespeichert. Mit Plus speicherst du unbegrenzt.` }),
    el('div', { klasse: 'sw-cloud-dialog-knoepfe' }, [
      ok,
      el('a', { klasse: 'sw-cloud-dialog-plus', href: url, target: '_blank', rel: 'noopener', text: 'Plus ansehen' }),
    ]),
  );
  if (!dialog.open) {
    try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
  }
}

// ---------- Speicher ----------
function leseStore() {
  try {
    const text = localStorage.getItem(STORE_KEY);
    const s = text ? JSON.parse(text) : null;
    if (s?.settings && Array.isArray(s.invoices)) return { text, store: s };
  } catch { /* nicht lesbar */ }
  return { text: null, store: null };
}

function merke() {
  try { localStorage.setItem(CLOUD_KEY, JSON.stringify(gemerkt)); } catch { /* Speicher voll: beim nächsten Mal neu abgleichen */ }
}

/** Wartet, bis die App ihren Stand geschrieben hat (beim ersten Besuch erst nach dem Start). */
async function warteAufStore() {
  const ende = Date.now() + 4000;
  // Die App speichert 250 ms nach dem Start; etwas mehr abwarten, damit nichts überschrieben wird
  await new Promise((r) => setTimeout(r, 500));
  while (Date.now() < ende) {
    if (leseStore().store) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return Boolean(leseStore().store);
}

/** Schutz gegen Neuladen in einer Schleife: höchstens zweimal in 30 Sekunden. */
function darfNeuLaden() {
  try {
    const jetzt = Date.now();
    const liste = (JSON.parse(sessionStorage.getItem(NEU_GELADEN_KEY)) ?? []).filter((t) => jetzt - t < 30000);
    if (liste.length >= 2) return false;
    liste.push(jetzt);
    sessionStorage.setItem(NEU_GELADEN_KEY, JSON.stringify(liste));
    return true;
  } catch {
    return false;
  }
}

function entferneParameter() {
  const url = new URL(location.href);
  if (!url.searchParams.has('rechnung')) return;
  url.searchParams.delete('rechnung');
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

// ---------- Laden aus der Cloud ----------
async function ladeAusCloud() {
  const { store } = leseStore();
  if (!store) return false;
  const [liste, kunden, firma] = await Promise.all([
    api('GET', '/api/rechnungen'), api('GET', '/api/kunden'), api('GET', '/api/firma'),
  ]);
  const zeilen = Array.isArray(liste?.rechnungen) ? liste.rechnungen : [];
  const ids = brauchtDetails(store, zeilen, gemerkt);
  const details = await Promise.all(ids.map((id) => api('GET', `/api/rechnungen/${encodeURIComponent(id)}`).catch(() => null)));
  const alleGeladen = details.every(Boolean);
  const ergebnis = mischeCloud(store, {
    rechnungen: details.filter(Boolean),
    liste: alleGeladen ? zeilen : undefined, // Löschungen nur bei vollständigem Stand
    kunden: Array.isArray(kunden?.kunden) ? kunden.kunden : undefined,
    firma,
  }, gemerkt);
  gemerkt = ergebnis.gemerkt;
  let { geaendert } = ergebnis;
  const neu = ergebnis.store;

  // ?rechnung=<id>: diese Rechnung im Editor öffnen
  const gewuenscht = new URL(location.href).searchParams.get('rechnung');
  if (gewuenscht) {
    if (neu.invoices.some((i) => i.id === gewuenscht) && neu.currentId !== gewuenscht) {
      neu.currentId = gewuenscht;
      geaendert = true;
    }
    entferneParameter();
  }
  merke();

  if (geaendert && darfNeuLaden()) {
    const text = JSON.stringify(neu);
    try {
      localStorage.setItem(STORE_KEY, text);
    } catch {
      return false; // Speicher voll: lieber nichts ändern
    }
    // Falls die App beim Verlassen noch speichert, gewinnt der gemischte Stand
    addEventListener('pagehide', () => { try { localStorage.setItem(STORE_KEY, text); } catch { /* egal */ } }, { once: true });
    location.reload();
    return true;
  }
  return false;
}

// ---------- Hochladen ----------
async function ladeRechnungHoch(r, zweiterVersuch = false) {
  const body = r.version != null ? { data: r.data, version: r.version } : { data: r.data };
  try {
    const res = await api('PUT', `/api/rechnungen/${encodeURIComponent(r.id)}`, body);
    gemerkt.rechnungen[r.id] = { v: res?.version ?? r.version, h: r.hash, status: res?.status ?? r.data.status };
    return true;
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    const alt = gemerkt.rechnungen[r.id] ?? { v: null };
    if (err.status === 404 && r.version != null && !zweiterVersuch) {
      // In der Cloud gelöscht, im Browser noch da: neu anlegen
      return ladeRechnungHoch({ ...r, version: null }, true);
    }
    if (err.status === 409 && err.code === 'locked') {
      gemerkt.rechnungen[r.id] = { ...alt, h: r.hash, status: 'erstellt' };
      return true;
    }
    if (err.status === 409 && err.code === 'conflict') {
      let aktuell = err.daten?.aktuell;
      if (!aktuell) aktuell = await api('GET', `/api/rechnungen/${encodeURIComponent(r.id)}`).catch(() => null);
      if (!aktuell) return false;
      const cloudNeuer = Number(aktuell.data?.updatedAt ?? 0) > Number(r.data.updatedAt ?? 0);
      if (cloudNeuer || zweiterVersuch) {
        // Cloud gewinnt: nicht überschreiben. Alte Version behalten, damit das Neuladen die Cloud-Fassung holt.
        gemerkt.rechnungen[r.id] = { ...alt, h: r.hash };
        konflikt = true;
        return true;
      }
      return ladeRechnungHoch({ ...r, version: aktuell.version }, true);
    }
    if (err.status === 402 && err.code === 'free_limit') {
      gemerkt.rechnungen[r.id] = { ...alt, h: r.hash, limit: true };
      if (!gemerkt.hinweis[r.id]) {
        gemerkt.hinweis[r.id] = true;
        zeigeGrenzeHinweis(err.daten);
      }
      return true;
    }
    if (err.status === 401 || err.status === 403) { gestoppt = true; return false; }
    if (err.status === 0 || err.status >= 500) return false;
    // Sonstige Ablehnung (z. B. ungültige Daten): nicht im Takt wiederholen
    gemerkt.rechnungen[r.id] = { ...alt, h: r.hash };
    return true;
  }
}

async function ladeKundeHoch(k, zweiterVersuch = false) {
  const body = k.version != null ? { data: k.data, version: k.version } : { data: k.data };
  try {
    const res = await api('PUT', `/api/kunden/${encodeURIComponent(k.id)}`, body);
    gemerkt.kunden[k.id] = { v: res?.version ?? k.version, h: k.hash };
    return true;
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    if (err.status === 404 && k.version != null && !zweiterVersuch) return ladeKundeHoch({ ...k, version: null }, true);
    if (err.status === 409 && !zweiterVersuch) {
      let version = err.daten?.aktuell?.version;
      if (version == null) {
        const alle = await api('GET', '/api/kunden').catch(() => null);
        version = alle?.kunden?.find((x) => x.clientId === k.id)?.version;
      }
      if (version != null) return ladeKundeHoch({ ...k, version }, true);
    }
    if (err.status === 401 || err.status === 403) { gestoppt = true; return false; }
    if (err.status === 0 || err.status >= 500) return false;
    gemerkt.kunden[k.id] = { v: gemerkt.kunden[k.id]?.v ?? null, h: k.hash };
    return true;
  }
}

async function loesche(art, id) {
  const bereich = art === 'rechnungen' ? gemerkt.rechnungen : gemerkt.kunden;
  try {
    await api('DELETE', `/api/${art}/${encodeURIComponent(id)}`);
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    if (err.status === 409 && art === 'rechnungen') { bereich[id] = { ...bereich[id], status: 'erstellt' }; return true; }
    if (err.status === 401 || err.status === 403) { gestoppt = true; return false; }
    if (err.status === 0 || err.status >= 500) return false;
    // 404 und andere: nicht weiter nachverfolgen
  }
  delete bereich[id];
  return true;
}

async function ladeEinstellungenHoch(e, zweiterVersuch = false) {
  try {
    const res = await api('PUT', '/api/firma/einstellungen', { settings: e.settings, version: e.version ?? 0 });
    gemerkt.einstellungen = { v: res?.settingsVersion ?? e.version, h: e.hash };
    return true;
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    if (err.status === 409 && !zweiterVersuch) {
      let version = err.daten?.aktuell?.version;
      if (version == null) version = (await api('GET', '/api/firma').catch(() => null))?.settingsVersion;
      if (version != null) return ladeEinstellungenHoch({ ...e, version }, true);
    }
    if (err.status === 401 || err.status === 403) { gestoppt = true; return false; }
    if (err.status === 0 || err.status >= 500) return false;
    gemerkt.einstellungen = { v: gemerkt.einstellungen?.v ?? null, h: e.hash };
    return true;
  }
}

async function abgleich() {
  if (laeuft || gestoppt) return;
  const { text, store } = leseStore();
  if (!store || text === letzterText) return;
  laeuft = true;
  try {
    const a = ermittleAenderungen(store, gemerkt);
    const anzahl = a.rechnungen.length + a.kunden.length + a.loeschen.rechnungen.length + a.loeschen.kunden.length + (a.einstellungen ? 1 : 0);
    if (anzahl) zeigeAbzeichen('speichert');
    let alles = true;
    // Einstellungen und Kunden zuerst, dann Rechnungen
    if (a.einstellungen) alles = (await ladeEinstellungenHoch(a.einstellungen)) && alles;
    for (const k of a.kunden) alles = (await ladeKundeHoch(k)) && alles;
    for (const r of a.rechnungen) alles = (await ladeRechnungHoch(r)) && alles;
    for (const id of a.loeschen.kunden) alles = (await loesche('kunden', id)) && alles;
    for (const id of a.loeschen.rechnungen) alles = (await loesche('rechnungen', id)) && alles;
    merke();
    if (alles) letzterText = text;
    if (gestoppt) zeigeAbzeichen('lokal');
    else if (konflikt) zeigeAbzeichen('konflikt');
    else zeigeAbzeichen(alles ? 'gespeichert' : 'offline');
  } catch {
    zeigeAbzeichen('offline');
  } finally {
    laeuft = false;
  }
}

// ---------- Start ----------
async function start() {
  ladeStil();
  let ich;
  try {
    ich = await api('GET', '/api/konto/ich');
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) zeigeAnmelden();
    return; // Server ohne Konten oder offline: die Gratis-App läuft wie immer
  }
  if (!ich?.user?.id) { zeigeAnmelden(); return; }
  if (!ich.user.emailVerified) { zeigeAbzeichen('bestaetigen'); return; }
  zeigeAbzeichen('laedt');

  if (!(await warteAufStore())) { zeigeAbzeichen('offline'); return; }
  try { gemerkt = ladeZustand(localStorage.getItem(CLOUD_KEY), ich.user.id); } catch { gemerkt = ladeZustand(null, ich.user.id); }
  // Wegen der Free-Grenze abgelehnte Rechnungen bei jedem Seitenaufruf einmal neu versuchen
  for (const g of Object.values(gemerkt.rechnungen)) if (g.limit) { g.h = null; delete g.limit; }

  try {
    if (await ladeAusCloud()) return; // Seite lädt neu
  } catch (err) {
    if (err instanceof ApiFehler && (err.status === 401 || err.status === 403)) { zeigeAbzeichen('lokal'); return; }
    zeigeAbzeichen('offline');
  }
  await abgleich();
  setInterval(abgleich, TAKT_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') abgleich(); });
  addEventListener('pagehide', () => { abgleich(); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { start(); }, { once: true });
else start();
