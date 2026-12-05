// Logo-Feld der Einstellungen (Reiter Rechnung) nach dem Muster „File upload“ aus Untitled UI:
// Die ganze Fläche ist die Upload-Zone (Tippen, Klicken, Enter/Leertaste oder Datei hineinziehen).
// Mit Logo zeigt die Zone das Bild als Vorschau, darunter „Ersetzen“ und „Entfernen“.
// Prüfung (Format, Größe) und Verkleinern wie bisher in einstellungen-firma.js.
// Ausgabe ins DOM nur über DOM-Methoden und textContent (strenge CSP).

export const LOGO_TYPEN = Object.freeze(['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp']);
export const SVG_GRENZE = 300 * 1024; // SVG bleibt unverändert, darf daher nicht zu groß sein

export const LOGO_TEXTE = Object.freeze({
  format: 'Dieses Format geht leider nicht. Nimm bitte PNG, JPG, SVG oder WebP.',
  gross: 'Das SVG ist größer als 300 KB. Nimm bitte eine kleinere Datei oder ein PNG.',
  kaputt: 'Dieses Bild lässt sich nicht verwenden.',
  hochladen: 'Logo hochladen',
  ersetzen: 'Logo ersetzen',
});

/**
 * Prüft eine Datei vor dem Einlesen (reine Logik, auch in Node testbar).
 * @param {{ type?: string, size?: number }} datei
 * @returns {'format' | 'gross' | null} Fehlerschlüssel aus LOGO_TEXTE oder null
 */
export function pruefeLogoDatei(datei) {
  if (!datei || !LOGO_TYPEN.includes(datei.type)) return 'format';
  if (datei.type === 'image/svg+xml' && (datei.size ?? 0) > SVG_GRENZE) return 'gross';
  return null;
}

/** Verkleinert Logos auf höchstens 600 × 240 px (wie die Gratis-App), SVG bis 300 KB unverändert. */
export function verkleinere(datei) {
  return new Promise((fertig, fehler) => {
    const problem = pruefeLogoDatei(datei);
    if (problem) { fehler(Object.assign(new Error(problem), { schluessel: problem })); return; }
    const leser = new FileReader();
    leser.onerror = fehler;
    leser.onload = () => {
      if (datei.type === 'image/svg+xml') { fertig(leser.result); return; }
      const bild = new Image();
      bild.onerror = fehler;
      bild.onload = () => {
        const faktor = Math.min(1, 600 / bild.width, 240 / bild.height);
        const leinwand = document.createElement('canvas');
        leinwand.width = Math.max(1, Math.round(bild.width * faktor));
        leinwand.height = Math.max(1, Math.round(bild.height * faktor));
        leinwand.getContext('2d').drawImage(bild, 0, 0, leinwand.width, leinwand.height);
        fertig(leinwand.toDataURL('image/png'));
      };
      bild.src = leser.result;
    };
    leser.readAsDataURL(datei);
  });
}

/**
 * Verdrahtet das Logo-Feld aus konto/einstellungen.html.
 * @param {{ beiAenderung: (logo: string) => void }} optionen beiAenderung bekommt die Data-URL oder '' (entfernt)
 * @returns {{ zeige: (logo: string | null) => void }}
 */
export function logoFeld({ beiAenderung }) {
  const $ = (id) => document.getElementById(id);
  const feld = $('logo-feld');
  const zone = $('logo-zone');
  const eingabe = $('logo-datei');
  const vorschau = $('logo-vorschau');
  const aktionen = $('logo-aktionen');
  const fehlerZeile = $('logo-fehler');
  const leer = zone.querySelector('.lf-leer');

  function setzeFehler(schluessel) {
    fehlerZeile.textContent = schluessel ? (LOGO_TEXTE[schluessel] ?? LOGO_TEXTE.kaputt) : '';
    feld.classList.toggle('ist-fehler', Boolean(schluessel));
    if (schluessel) zone.setAttribute('aria-invalid', 'true');
    else zone.removeAttribute('aria-invalid');
  }

  function zeige(logo) {
    setzeFehler(null);
    const hat = Boolean(logo);
    if (hat) {
      const img = document.createElement('img');
      img.src = logo;
      img.alt = 'Dein Logo';
      vorschau.replaceChildren(img);
    } else {
      vorschau.replaceChildren();
    }
    vorschau.hidden = !hat;
    leer.hidden = hat;
    aktionen.hidden = !hat;
    feld.classList.toggle('hat-logo', hat);
    zone.setAttribute('aria-label', hat ? LOGO_TEXTE.ersetzen : LOGO_TEXTE.hochladen);
  }

  async function uebernimm(datei) {
    if (!datei) return;
    setzeFehler(null);
    let logo;
    try {
      logo = await verkleinere(datei);
    } catch (e) {
      setzeFehler(e?.schluessel ?? 'kaputt');
      return;
    }
    zeige(logo);
    beiAenderung(logo);
  }

  const oeffne = () => eingabe.click();
  zone.addEventListener('click', oeffne);
  $('logo-ersetzen').addEventListener('click', oeffne);
  $('logo-entfernen').addEventListener('click', () => {
    zeige('');
    beiAenderung('');
    zone.focus();
  });
  eingabe.addEventListener('change', () => {
    const datei = eingabe.files?.[0];
    eingabe.value = '';
    uebernimm(datei);
  });

  // Drag and Drop (Desktop): Zähler, weil dragenter/dragleave auch für Kindelemente feuern
  let tiefe = 0;
  const ziehen = (an) => feld.classList.toggle('ist-ziehen', an);
  const hatDateien = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  zone.addEventListener('dragenter', (e) => {
    if (!hatDateien(e)) return;
    e.preventDefault();
    tiefe += 1;
    ziehen(true);
  });
  zone.addEventListener('dragover', (e) => {
    if (!hatDateien(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  zone.addEventListener('dragleave', () => {
    tiefe = Math.max(0, tiefe - 1);
    if (tiefe === 0) ziehen(false);
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    tiefe = 0;
    ziehen(false);
    uebernimm(e.dataTransfer?.files?.[0]);
  });

  return { zeige };
}
