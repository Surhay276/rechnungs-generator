// ZIP-Archiv ohne Abhängigkeiten (GoBD-Export, TP16).
// Deterministisch: gleiche Einträge (Name, Bytes, Datum) geben immer gleiche Bytes.
// Kein ZIP64, keine Extra-Felder, keine Verschlüsselung. Namen in UTF-8 (Flag 0x0800).
// Kompression: Deflate (zlib.deflateRawSync); wird eine Datei dadurch nicht kleiner, STORE.
import zlib from 'node:zlib';

const MAX_32 = 0xffffffff;
const MAX_EINTRAEGE = 0xffff;
const FLAG_UTF8 = 0x0800;
const METHODE_STORE = 0;
const METHODE_DEFLATE = 8;
const VERSION = 20; // 2.0: Deflate und Ordner

// ---------- CRC32 ----------

let tabelle = null;
function crcTabelle() {
  if (tabelle) return tabelle;
  tabelle = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabelle[n] = c >>> 0;
  }
  return tabelle;
}

/** CRC32 mit eigener Tabelle (Ersatz, wenn zlib.crc32 fehlt; Node vor 22.2). */
export function crc32Tabelle(bytes) {
  const t = crcTabelle();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** CRC32 (wie in ZIP und gzip), vorzeichenlos. */
export function crc32(bytes) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(bytes) >>> 0;
  return crc32Tabelle(bytes);
}

// ---------- DOS-Datum ----------

/**
 * Date → DOS-Zeit und DOS-Datum (UTC, Sekunden auf 2 gerundet nach unten).
 * DOS kennt nur 1980 bis 2107; außerhalb wird auf die Grenze gesetzt.
 */
export function dosZeit(datum) {
  const d = datum instanceof Date ? datum : new Date(datum ?? 0);
  if (Number.isNaN(d.getTime())) throw new Error('ZIP: ungültiges Datum.');
  let jahr = d.getUTCFullYear();
  let monat = d.getUTCMonth() + 1;
  let tag = d.getUTCDate();
  let std = d.getUTCHours();
  let min = d.getUTCMinutes();
  let sek = d.getUTCSeconds();
  if (jahr < 1980) { jahr = 1980; monat = 1; tag = 1; std = 0; min = 0; sek = 0; }
  if (jahr > 2107) { jahr = 2107; monat = 12; tag = 31; std = 23; min = 59; sek = 58; }
  return {
    zeit: (std << 11) | (min << 5) | (sek >> 1),
    datum: ((jahr - 1980) << 9) | (monat << 5) | tag,
  };
}

// ---------- Archiv ----------

function nameBytes(name) {
  if (typeof name !== 'string' || name === '') throw new Error('ZIP: Eintrag ohne Namen.');
  if (name.startsWith('/') || name.includes('\\') || name.includes('\0')
    || name.split('/').some((teil) => teil === '..' || teil === '.')) {
    throw new Error(`ZIP: unzulässiger Name "${name}".`);
  }
  const b = Buffer.from(name, 'utf8');
  if (b.length > 0xffff) throw new Error('ZIP: Name zu lang.');
  return b;
}

/**
 * Baut ein ZIP-Archiv im Speicher.
 * @param {{ name: string, bytes: Buffer|Uint8Array|string, datum: Date }[]} eintraege
 *   Reihenfolge bleibt erhalten. Texte werden als UTF-8 gespeichert.
 * @returns {Buffer}
 */
export function zipErstellen(eintraege) {
  if (!Array.isArray(eintraege)) throw new Error('ZIP: Einträge fehlen.');
  if (eintraege.length > MAX_EINTRAEGE) throw new Error('ZIP: mehr als 65535 Einträge (ZIP64 nicht unterstützt).');
  const namen = new Set();
  const teile = [];
  const zentral = [];
  let offset = 0;

  for (const e of eintraege) {
    const name = nameBytes(e?.name);
    if (namen.has(e.name)) throw new Error(`ZIP: doppelter Name "${e.name}".`);
    namen.add(e.name);
    const roh = typeof e.bytes === 'string' ? Buffer.from(e.bytes, 'utf8')
      : Buffer.isBuffer(e.bytes) ? e.bytes
        : e.bytes instanceof Uint8Array ? Buffer.from(e.bytes.buffer, e.bytes.byteOffset, e.bytes.byteLength)
          : null;
    if (!roh) throw new Error(`ZIP: Inhalt von "${e.name}" fehlt.`);
    if (roh.length > MAX_32) throw new Error(`ZIP: "${e.name}" ist größer als 4 GB (ZIP64 nicht unterstützt).`);

    const crc = crc32(roh);
    let methode = METHODE_STORE;
    let daten = roh;
    if (roh.length > 0) {
      // Feste Stufe, damit das Ergebnis nicht von Standardwerten abhängt
      const komprimiert = zlib.deflateRawSync(roh, { level: 9, memLevel: 8, windowBits: 15, strategy: zlib.constants.Z_DEFAULT_STRATEGY });
      if (komprimiert.length < roh.length) { methode = METHODE_DEFLATE; daten = komprimiert; }
    }
    const { zeit, datum } = dosZeit(e.datum);

    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(VERSION, 4);
    lokal.writeUInt16LE(FLAG_UTF8, 6);
    lokal.writeUInt16LE(methode, 8);
    lokal.writeUInt16LE(zeit, 10);
    lokal.writeUInt16LE(datum, 12);
    lokal.writeUInt32LE(crc, 14);
    lokal.writeUInt32LE(daten.length, 18);
    lokal.writeUInt32LE(roh.length, 22);
    lokal.writeUInt16LE(name.length, 26);
    lokal.writeUInt16LE(0, 28); // keine Extra-Felder

    const z = Buffer.alloc(46);
    z.writeUInt32LE(0x02014b50, 0);
    z.writeUInt16LE((3 << 8) | VERSION, 4); // erstellt unter Unix (für Dateirechte)
    z.writeUInt16LE(VERSION, 6);
    z.writeUInt16LE(FLAG_UTF8, 8);
    z.writeUInt16LE(methode, 10);
    z.writeUInt16LE(zeit, 12);
    z.writeUInt16LE(datum, 14);
    z.writeUInt32LE(crc, 16);
    z.writeUInt32LE(daten.length, 20);
    z.writeUInt32LE(roh.length, 24);
    z.writeUInt16LE(name.length, 28);
    z.writeUInt16LE(0, 30); // Extra
    z.writeUInt16LE(0, 32); // Kommentar
    z.writeUInt16LE(0, 34); // Disk
    z.writeUInt16LE(0, 36); // interne Attribute
    z.writeUInt32LE((0o100644 << 16) >>> 0, 38); // normale Datei, rw-r--r--
    if (offset > MAX_32) throw new Error('ZIP: Archiv größer als 4 GB (ZIP64 nicht unterstützt).');
    z.writeUInt32LE(offset, 42);

    teile.push(lokal, name, daten);
    zentral.push(z, name);
    offset += lokal.length + name.length + daten.length;
  }

  const zentralGroesse = zentral.reduce((s, b) => s + b.length, 0);
  if (offset > MAX_32 || offset + zentralGroesse > MAX_32) {
    throw new Error('ZIP: Archiv größer als 4 GB (ZIP64 nicht unterstützt).');
  }
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0);
  ende.writeUInt16LE(0, 4);
  ende.writeUInt16LE(0, 6);
  ende.writeUInt16LE(eintraege.length, 8);
  ende.writeUInt16LE(eintraege.length, 10);
  ende.writeUInt32LE(zentralGroesse, 12);
  ende.writeUInt32LE(offset, 16);
  ende.writeUInt16LE(0, 20);
  return Buffer.concat([...teile, ...zentral, ende]);
}
