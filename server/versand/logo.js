// Logo für das PDF am Server: data:-URL (PNG) → Rohpixel { width, height, rgb, alpha },
// so wie rasterizeLogo() in web/js/export.js sie im Browser per Canvas liefert.
// Die App verkleinert hochgeladene Logos auf höchstens 600 × 240 px und speichert sie als PNG
// (canvas.toDataURL). Solche PNGs dekodiert dieser Leser ohne Abhängigkeiten (zlib).
// SVG und andere Formate kann der Server nicht rastern: dann null, das PDF zeigt den Firmennamen.
import { inflateSync } from 'node:zlib';

const PNG_SIGNATUR = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PIXEL = 4096 * 4096;
// Kanäle je Farbtyp (PNG-Spezifikation)
const KANAELE = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Paeth-Prädiktor (PNG-Filter 4). */
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * Dekodiert ein PNG (nicht interlaced, Bittiefe 8 oder 16; Paletten auch mit 1, 2, 4 Bit)
 * zu RGBA mit 8 Bit je Kanal. Gibt null zurück, wenn das Bild nicht lesbar ist.
 */
export function pngDekodieren(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATUR)) return null;
  let pos = 8;
  let kopf = null;
  let palette = null;
  let transparenz = null;
  const daten = [];
  while (pos + 8 <= bytes.length) {
    const laenge = bytes.readUInt32BE(pos);
    const typ = bytes.toString('latin1', pos + 4, pos + 8);
    const inhalt = bytes.subarray(pos + 8, pos + 8 + laenge);
    if (inhalt.length !== laenge) return null;
    if (typ === 'IHDR') {
      kopf = {
        breite: inhalt.readUInt32BE(0), hoehe: inhalt.readUInt32BE(4), tiefe: inhalt[8], farbtyp: inhalt[9], interlace: inhalt[12],
      };
    } else if (typ === 'PLTE') palette = inhalt;
    else if (typ === 'tRNS') transparenz = inhalt;
    else if (typ === 'IDAT') daten.push(inhalt);
    else if (typ === 'IEND') break;
    pos += 12 + laenge;
  }
  if (!kopf || !daten.length) return null;
  const { breite, hoehe, tiefe, farbtyp, interlace } = kopf;
  const kanaele = KANAELE[farbtyp];
  if (!kanaele || interlace !== 0 || !breite || !hoehe || breite * hoehe > MAX_PIXEL) return null;
  if (farbtyp === 3 ? ![1, 2, 4, 8].includes(tiefe) : ![8, 16].includes(tiefe)) return null;
  if (farbtyp === 3 && !palette) return null;

  let roh;
  try { roh = inflateSync(Buffer.concat(daten)); } catch { return null; }
  const bpp = Math.max(1, (kanaele * tiefe) >> 3); // Bytes je Pixel für die Filter
  const zeile = Math.ceil((breite * kanaele * tiefe) / 8);
  if (roh.length < hoehe * (zeile + 1)) return null;

  // Filter rückgängig machen
  const pixel = Buffer.alloc(hoehe * zeile);
  for (let y = 0; y < hoehe; y++) {
    const filter = roh[y * (zeile + 1)];
    const quelle = y * (zeile + 1) + 1;
    const ziel = y * zeile;
    for (let x = 0; x < zeile; x++) {
      const r = roh[quelle + x];
      const a = x >= bpp ? pixel[ziel + x - bpp] : 0;
      const b = y > 0 ? pixel[ziel - zeile + x] : 0;
      const c = x >= bpp && y > 0 ? pixel[ziel - zeile + x - bpp] : 0;
      let v;
      switch (filter) {
        case 0: v = r; break;
        case 1: v = r + a; break;
        case 2: v = r + b; break;
        case 3: v = r + ((a + b) >> 1); break;
        case 4: v = r + paeth(a, b, c); break;
        default: return null;
      }
      pixel[ziel + x] = v & 0xff;
    }
  }

  // In RGBA mit 8 Bit umrechnen
  const rgba = new Uint8Array(breite * hoehe * 4);
  const probe = (y, x, k) => {
    // Kanal k von Pixel x in Zeile y (bei 16 Bit das höherwertige Byte)
    if (tiefe === 16) return pixel[y * zeile + (x * kanaele + k) * 2];
    if (tiefe === 8) return pixel[y * zeile + x * kanaele + k];
    const bit = x * tiefe;
    return (pixel[y * zeile + (bit >> 3)] >> (8 - tiefe - (bit & 7))) & ((1 << tiefe) - 1);
  };
  const wert16 = (off) => (tiefe === 16 ? transparenz.readUInt16BE(off) : transparenz.readUInt16BE(off) & 0xff);
  for (let y = 0; y < hoehe; y++) {
    for (let x = 0; x < breite; x++) {
      const i = (y * breite + x) * 4;
      let r; let g; let b; let a = 255;
      if (farbtyp === 3) {
        const idx = probe(y, x, 0);
        if (idx * 3 + 2 >= palette.length) return null;
        r = palette[idx * 3]; g = palette[idx * 3 + 1]; b = palette[idx * 3 + 2];
        if (transparenz && idx < transparenz.length) a = transparenz[idx];
      } else if (farbtyp === 0 || farbtyp === 4) {
        r = g = b = probe(y, x, 0);
        if (farbtyp === 4) a = probe(y, x, 1);
        else if (transparenz?.length >= 2) {
          const roh16 = tiefe === 16 ? (pixel[y * zeile + x * 2] << 8) | pixel[y * zeile + x * 2 + 1] : probe(y, x, 0);
          if (roh16 === wert16(0)) a = 0;
        }
      } else {
        r = probe(y, x, 0); g = probe(y, x, 1); b = probe(y, x, 2);
        if (farbtyp === 6) a = probe(y, x, 3);
        else if (transparenz?.length >= 6) {
          const gleich = tiefe === 16
            ? [0, 1, 2].every((k) => ((pixel[y * zeile + x * 6 + k * 2] << 8) | pixel[y * zeile + x * 6 + k * 2 + 1]) === transparenz.readUInt16BE(k * 2))
            : [r, g, b].every((v, k) => v === wert16(k * 2));
          if (gleich) a = 0;
        }
      }
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a;
    }
  }
  return { width: breite, height: hoehe, rgba };
}

/**
 * Wie rasterizeLogo() in web/js/export.js: Pixelgrafiken in Originalgröße, höchstens 1200 × 480 px
 * (größere werden mit nächstem Nachbarn verkleinert; die App verkleinert schon beim Hochladen auf 600 × 240).
 * @returns {{ width, height, rgb: Uint8Array, alpha: Uint8Array|null } | null}
 */
export function logoRaster(src) {
  if (typeof src !== 'string' || !src) return null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/]+=*)$/i.exec(src);
  if (!m) return null; // SVG, JPEG und andere: am Server nicht darstellbar
  const bild = pngDekodieren(Buffer.from(m[1], 'base64'));
  if (!bild) return null;
  const w0 = bild.width;
  const h0 = bild.height;
  const scale = Math.min(1, 1200 / w0, 480 / h0);
  const width = Math.max(1, Math.round(w0 * scale));
  const height = Math.max(1, Math.round(h0 * scale));
  const rgb = new Uint8Array(width * height * 3);
  const alpha = new Uint8Array(width * height);
  let transparent = false;
  for (let y = 0; y < height; y++) {
    const sy = scale === 1 ? y : Math.min(h0 - 1, Math.floor(y / scale));
    for (let x = 0; x < width; x++) {
      const sx = scale === 1 ? x : Math.min(w0 - 1, Math.floor(x / scale));
      const i = (sy * w0 + sx) * 4;
      const j = y * width + x;
      rgb[j * 3] = bild.rgba[i]; rgb[j * 3 + 1] = bild.rgba[i + 1]; rgb[j * 3 + 2] = bild.rgba[i + 2];
      alpha[j] = bild.rgba[i + 3];
      if (bild.rgba[i + 3] < 255) transparent = true;
    }
  }
  return { width, height, rgb, alpha: transparent ? alpha : null };
}
