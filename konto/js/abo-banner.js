// Ruhiger Hinweis zum Ende der Testphase auf den Konto-Seiten: „Deine Testphase endet in 5 Tagen. Tarif wählen“.
// Ab 7 Tagen vor dem Ende, nur für Inhaber, nie im Editor und beim Senden, wegklickbar (14 Tage), unter
// „Anpassen“ mit dem Tarif-Hinweis abschaltbar. Höchstens ein Hinweis pro Bildschirm: upgrade-ui.js blendet
// den Hinweis aus, solange eine gesperrte Funktion zu sehen ist, und den Upgrade-Link, solange dieser Hinweis steht.
// Regeln: testBanner() in abo-logik.js. Daten: GET /api/abo (Zwischenspeicher wie /api/nutzung).
import { ladeMitCache } from './zwischenspeicher.js';
import { ikon } from './ikonen.js';
import { mapAbo, testBanner, BANNER_PAUSE_SCHLUESSEL, PFADE } from './abo-logik.js';
import { ruhigeSeite } from './upgrade-logik.js';
import { MERKER as ANSICHT_MERKER, ausMerker } from './ansicht-logik.js';
import { hinweiseAbgleichen } from './upgrade-ui.js';

const lies = (schluessel) => { try { return localStorage.getItem(schluessel); } catch { return null; } };

function zeige(stand) {
  const hinweis = testBanner(mapAbo(stand), {
    pfad: location.pathname,
    rolle: document.documentElement.dataset.rolle ?? null,
    pause: lies(BANNER_PAUSE_SCHLUESSEL),
    abgeschaltet: ausMerker(lies(ANSICHT_MERKER)).includes('upgrade'),
  });
  document.querySelector('[data-test-banner]')?.remove();
  const main = document.getElementById('inhalt');
  if (!hinweis || !main) { hinweiseAbgleichen(); return; }
  const text = document.createElement('p');
  text.className = 'ab-banner-text';
  const link = document.createElement('a');
  link.className = 'k-link';
  link.href = hinweis.href;
  link.textContent = hinweis.link;
  text.append(document.createTextNode(hinweis.text), link);
  const zu = document.createElement('button');
  zu.type = 'button';
  zu.className = 'ab-banner-zu';
  zu.setAttribute('aria-label', 'Hinweis ausblenden');
  zu.append(ikon('x'));
  const banner = document.createElement('div');
  banner.className = 'ab-banner';
  banner.setAttribute('role', 'note');
  banner.setAttribute('data-test-banner', '');
  banner.hidden = true; // hinweiseAbgleichen entscheidet (eine sichtbare Sperre hat Vorrang)
  banner.append(ikon('clock'), text, zu);
  zu.addEventListener('click', () => {
    try { localStorage.setItem(BANNER_PAUSE_SCHLUESSEL, String(Date.now())); } catch { /* nur für diese Seite */ }
    banner.remove();
    hinweiseAbgleichen();
  });
  main.prepend(banner);
  hinweiseAbgleichen();
}

/** Lädt den Abo-Stand (aus dem Zwischenspeicher) und zeigt den Hinweis, falls er dran ist. */
export function starteTestBanner() {
  if (ruhigeSeite(location.pathname)) return;
  if (document.documentElement.dataset.rolle === 'accountant') return;
  ladeMitCache(PFADE.abo, { beiFrisch: (d) => { if (d) zeige(d); } })
    .then((d) => { if (d) zeige(d); })
    .catch(() => { /* ohne Hinweis */ });
}
