// Wege aus dem Editor ins Konto (web/js/konto-wege.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// konto-wege.js zieht store.js (Browser) nach sich: die reine Adressfunktion hier aus dem Quelltext prüfen
const quelle = readFileSync(new URL('../web/js/konto-wege.js', import.meta.url), 'utf8');
const KONTO_EINSTELLUNGEN = '/konto/einstellungen.html';
const einstellungenAdresse = new Function('KONTO_EINSTELLUNGEN',
  `return ${quelle.match(/export const einstellungenAdresse = ([\s\S]*?\);)\n/)[1]}`)(KONTO_EINSTELLUNGEN);

test('Zahnrad im Editor öffnet die Einstellungen beim Reiter Rechnung', () => {
  assert.equal(einstellungenAdresse(), '/konto/einstellungen.html#rechnung');
});

test('mit Feld bleibt es bei ?feld= (die Seite wählt den Reiter selbst)', () => {
  assert.equal(einstellungenAdresse('company.iban'), '/konto/einstellungen.html?feld=company.iban');
});
