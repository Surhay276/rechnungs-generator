// Tests für server/archiv/zip.js: Struktur, CRC, UTF-8-Namen, Determinismus, Grenzen.
// Gegenprobe mit python3 (zipfile) und `unzip -t`, falls vorhanden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import zlib from 'node:zlib';
import { zipErstellen, crc32, crc32Tabelle, dosZeit } from '../archiv/zip.js';

const hat = (befehl, args) => spawnSync(befehl, args, { stdio: 'ignore' }).status === 0;
const PYTHON = hat('python3', ['-c', 'import zipfile']);
const UNZIP = hat('unzip', ['-v']);

const DATUM = new Date(Date.UTC(2026, 11, 4, 13, 45, 31));

/** Einfacher Leser für unsere ZIPs (über das zentrale Verzeichnis). */
function lesen(buf) {
  const ende = buf.length - 22;
  assert.equal(buf.readUInt32LE(ende), 0x06054b50, 'Ende-Signatur');
  const anzahl = buf.readUInt16LE(ende + 10);
  const zGroesse = buf.readUInt32LE(ende + 12);
  let p = buf.readUInt32LE(ende + 16);
  assert.equal(p + zGroesse, ende, 'zentrales Verzeichnis direkt vor dem Ende');
  const eintraege = [];
  for (let i = 0; i < anzahl; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const flags = buf.readUInt16LE(p + 8);
    const methode = buf.readUInt16LE(p + 10);
    const zeit = buf.readUInt16LE(p + 12);
    const datum = buf.readUInt16LE(p + 14);
    const crc = buf.readUInt32LE(p + 16);
    const komp = buf.readUInt32LE(p + 20);
    const roh = buf.readUInt32LE(p + 24);
    const nLen = buf.readUInt16LE(p + 28);
    const xLen = buf.readUInt16LE(p + 30);
    const kLen = buf.readUInt16LE(p + 32);
    const lokal = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nLen).toString('utf8');
    assert.equal(xLen, 0, 'keine Extra-Felder');
    assert.equal(kLen, 0);
    // Lokaler Kopf passt zum zentralen Eintrag
    assert.equal(buf.readUInt32LE(lokal), 0x04034b50);
    assert.equal(buf.readUInt16LE(lokal + 6), flags);
    assert.equal(buf.readUInt16LE(lokal + 8), methode);
    assert.equal(buf.readUInt32LE(lokal + 14), crc);
    assert.equal(buf.readUInt32LE(lokal + 18), komp);
    assert.equal(buf.readUInt32LE(lokal + 22), roh);
    assert.equal(buf.readUInt16LE(lokal + 28), 0);
    const start = lokal + 30 + buf.readUInt16LE(lokal + 26);
    const daten = buf.subarray(start, start + komp);
    const bytes = methode === 8 ? zlib.inflateRawSync(daten) : Buffer.from(daten);
    assert.equal(bytes.length, roh);
    assert.equal(crc32(bytes), crc, `CRC von ${name}`);
    eintraege.push({ name, flags, methode, zeit, datum, bytes });
    p += 46 + nLen + xLen + kLen;
  }
  return eintraege;
}

function mitDatei(buf, fn) {
  const ordner = mkdtempSync(join(tmpdir(), 'saldwell-zip-'));
  try {
    const datei = join(ordner, 'test.zip');
    writeFileSync(datei, buf);
    return fn(datei, ordner);
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

test('CRC32: zlib und eigene Tabelle stimmen überein', () => {
  const proben = [Buffer.alloc(0), Buffer.from('123456789'), Buffer.from('Grüße aus Köln ✓'), Buffer.alloc(70_000, 0xa5)];
  for (const b of proben) assert.equal(crc32Tabelle(b), crc32(b));
  assert.equal(crc32Tabelle(Buffer.from('123456789')), 0xcbf43926); // Prüfwert aus der Spezifikation
});

test('DOS-Datum aus UTC', () => {
  const { zeit, datum } = dosZeit(DATUM);
  assert.equal(datum >> 9, 2026 - 1980);
  assert.equal((datum >> 5) & 0xf, 12);
  assert.equal(datum & 0x1f, 4);
  assert.equal(zeit >> 11, 13);
  assert.equal((zeit >> 5) & 0x3f, 45);
  assert.equal((zeit & 0x1f) * 2, 30);
  assert.deepEqual(dosZeit(new Date(Date.UTC(1970, 0, 1))), { zeit: 0, datum: (1 << 5) | 1 });
  assert.throws(() => dosZeit(new Date('kaputt')));
});

test('Struktur, UTF-8-Namen, leere Datei, große komprimierbare Datei', () => {
  const gross = Buffer.from('Rechnung RE-2026-0001;Muster GmbH;119,00\r\n'.repeat(50_000));
  const zufall = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 2654435761) >>> 24));
  const buf = zipErstellen([
    { name: 'LIESMICH.txt', bytes: 'Hallo', datum: DATUM },
    { name: 'leer.txt', bytes: Buffer.alloc(0), datum: DATUM },
    { name: 'rechnungen/Größe_ÄÖÜ_ß_ğüşıöç.json', bytes: '{"a":1}', datum: DATUM },
    { name: 'gross.csv', bytes: gross, datum: DATUM },
    { name: 'zufall.bin', bytes: new Uint8Array(zufall), datum: DATUM },
  ]);
  const e = lesen(buf);
  assert.deepEqual(e.map((x) => x.name), ['LIESMICH.txt', 'leer.txt', 'rechnungen/Größe_ÄÖÜ_ß_ğüşıöç.json', 'gross.csv', 'zufall.bin']);
  for (const x of e) assert.equal(x.flags & 0x0800, 0x0800, 'UTF-8-Flag');
  assert.equal(e[1].bytes.length, 0);
  assert.equal(e[1].methode, 0, 'leere Datei wird gespeichert');
  assert.equal(e[3].methode, 8, 'große Datei wird komprimiert');
  assert.ok(buf.length < gross.length / 50, 'Kompression wirkt');
  assert.ok(e[3].bytes.equals(gross));
  assert.ok(e[4].bytes.equals(zufall));
  assert.equal(e[0].bytes.toString('utf8'), 'Hallo');
});

test('Dateien, die nicht kleiner werden, bleiben unkomprimiert (STORE)', () => {
  const buf = zipErstellen([{ name: 'a', bytes: 'x', datum: DATUM }]);
  assert.equal(lesen(buf)[0].methode, 0);
});

test('deterministisch: zweimal gleiche Bytes', () => {
  const eintraege = () => [
    { name: 'a.txt', bytes: 'Inhalt '.repeat(1000), datum: DATUM },
    { name: 'b/c.pdf', bytes: Buffer.from('%PDF-1.7\n...'), datum: new Date(Date.UTC(2025, 0, 2, 3, 4, 5)) },
  ];
  const a = zipErstellen(eintraege());
  const b = zipErstellen(eintraege());
  assert.ok(a.equals(b));
  // Anderes Datum gibt andere Bytes
  const c = zipErstellen([{ ...eintraege()[0], datum: new Date(Date.UTC(2027, 0, 1)) }, eintraege()[1]]);
  assert.ok(!a.equals(c));
});

test('Fehler: doppelte Namen, unzulässige Namen, fehlender Inhalt, zu viele Einträge', () => {
  assert.throws(() => zipErstellen([{ name: 'a', bytes: '1', datum: DATUM }, { name: 'a', bytes: '2', datum: DATUM }]), /doppelt/);
  assert.throws(() => zipErstellen([{ name: '../a', bytes: '1', datum: DATUM }]), /unzulässig/);
  assert.throws(() => zipErstellen([{ name: '/a', bytes: '1', datum: DATUM }]), /unzulässig/);
  assert.throws(() => zipErstellen([{ name: 'a\\b', bytes: '1', datum: DATUM }]), /unzulässig/);
  assert.throws(() => zipErstellen([{ name: '', bytes: '1', datum: DATUM }]), /Namen/);
  assert.throws(() => zipErstellen([{ name: 'a', bytes: null, datum: DATUM }]), /Inhalt/);
  const viele = { length: 65_536 }; // nur die Länge zählt, geprüft wird vor dem ersten Eintrag
  assert.throws(() => zipErstellen(Object.assign([], viele)), /65535/);
});

test('leeres Archiv ist gültig', () => {
  const buf = zipErstellen([]);
  assert.equal(buf.length, 22);
  assert.equal(lesen(buf).length, 0);
});

test('python3 zipfile liest das Archiv (CRC, Namen, Inhalte)', { skip: !PYTHON && 'python3 fehlt' }, () => {
  const gross = Buffer.from('abc;'.repeat(100_000));
  const buf = zipErstellen([
    { name: 'leer.txt', bytes: '', datum: DATUM },
    { name: 'ordner/Rechnung Nr. 1 · Köln.json', bytes: '{"ü":"ß"}', datum: DATUM },
    { name: 'gross.csv', bytes: gross, datum: DATUM },
  ]);
  const skript = [
    'import sys, zipfile, json, hashlib',
    'z = zipfile.ZipFile(sys.argv[1])',
    'assert z.testzip() is None',
    'print(json.dumps([[i.filename, i.file_size, list(i.date_time), hashlib.sha256(z.read(i)).hexdigest()] for i in z.infolist()]))',
  ].join('\n');
  mitDatei(buf, (datei) => {
    const aus = JSON.parse(execFileSync('python3', ['-I', '-c', skript, datei], { encoding: 'utf8' }));
    assert.deepEqual(aus.map((x) => x[0]), ['leer.txt', 'ordner/Rechnung Nr. 1 · Köln.json', 'gross.csv']);
    assert.deepEqual(aus.map((x) => x[1]), [0, Buffer.byteLength('{"ü":"ß"}'), gross.length]);
    assert.deepEqual(aus[0][2], [2026, 12, 4, 13, 45, 30]);
  });
});

test('unzip -t meldet keine Fehler', { skip: !UNZIP && 'unzip fehlt' }, () => {
  const buf = zipErstellen([
    { name: 'a.txt', bytes: 'Hallo Welt\n'.repeat(500), datum: DATUM },
    { name: 'b/Ä.txt', bytes: '', datum: DATUM },
  ]);
  mitDatei(buf, (datei) => {
    const aus = execFileSync('unzip', ['-t', datei], { encoding: 'utf8' });
    assert.match(aus, /No errors detected/);
  });
});
