// Angebots-PDF im Editor (konto/js/angebot-modus.js): Fehler des Servers werden klar gemeldet,
// eine Fehler- oder Anmeldeseite wird nie als .pdf gespeichert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ladeAngebotPdf, pdfFehlerText, istPdfKopf } from '../../konto/js/angebot-modus.js';

const kopf = (text) => new TextEncoder().encode(text);

test('PDF-Kopf erkannt', () => {
  assert.equal(istPdfKopf(kopf('%PDF-1.7 …')), true);
  assert.equal(istPdfKopf(kopf('<!DOCTYPE html>')), false);
  assert.equal(istPdfKopf(new Uint8Array(0)), false);
});

test('Fehlertexte: abgemeldet, Tarif mit Text vom Server, sonst kurzer Satz', () => {
  assert.match(pdfFehlerText(401), /abgemeldet/);
  assert.equal(pdfFehlerText(402, { error: 'Das geht mit Saldwell Plus.' }), 'Das geht mit Saldwell Plus.');
  assert.match(pdfFehlerText(500, { error: 'intern' }), /konnte gerade nicht erstellt werden/);
  assert.match(pdfFehlerText(0), /konnte gerade nicht erstellt werden/);
});

async function mitFetch(antwort, fn) {
  const alt = globalThis.fetch;
  globalThis.fetch = async () => antwort;
  try { return await fn(); } finally { globalThis.fetch = alt; }
}

test('Server meldet 401: Hinweis statt Datei', async () => {
  const meldungen = [];
  const ok = await mitFetch(new Response(JSON.stringify({ error: 'Bitte melde dich an.' }), { status: 401, headers: { 'Content-Type': 'application/json' } }),
    () => ladeAngebotPdf({ id: 'a1', url: '/api/angebote/a1/pdf', speichern: async () => true, meldung: (t) => meldungen.push(t) }));
  assert.equal(ok, false);
  assert.match(meldungen[0], /abgemeldet/);
});

test('Antwort ohne PDF-Kopf (z. B. Anmeldeseite eines WLANs): kein Download', async () => {
  const meldungen = [];
  const ok = await mitFetch(new Response('<!DOCTYPE html><p>Login</p>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    () => ladeAngebotPdf({ id: 'a1', url: '/api/angebote/a1/pdf', speichern: async () => true, meldung: (t) => meldungen.push(t) }));
  assert.equal(ok, false);
  assert.match(meldungen[0], /konnte gerade nicht erstellt werden/);
});
