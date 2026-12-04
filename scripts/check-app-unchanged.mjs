/**
 * Nachweis „Gratis-App unverändert“: erzeugt die Beispiel-E-Rechnungen (XRechnung-XML und
 * ZUGFeRD-PDFs) mit scripts/xrechnung-samples.mjs in einen Temp-Ordner, bildet SHA-256 je Datei
 * und vergleicht mit der Referenz aus dem alten Stand (tests/fixtures/app-baseline/hashes.json).
 *
 * Aufruf:
 *   node scripts/check-app-unchanged.mjs                 Vergleich, Exit-Code 1 bei Abweichung
 *   node scripts/check-app-unchanged.mjs --update [root] Referenz neu schreiben (root = Checkout
 *                                                        des alten Stands, Standard: dieses Repo)
 *   node scripts/check-app-unchanged.mjs --keep          Temp-Ordner nicht löschen (zum Nachsehen)
 *
 * Normalisierung (nur PDFs, nur diese Felder): Die PDFs tragen den Erzeugungszeitpunkt
 * (createInvoicePdf: date = new Date()). Davon hängen ab: /CreationDate und /ModDate im
 * Info-Verzeichnis, /ModDate der eingebetteten factur-x.xml, xmp:CreateDate/xmp:ModifyDate in den
 * XMP-Metadaten und die Dokument-ID im Trailer (/ID, aus Titel|Datum|Länge berechnet). Diese
 * Werte werden vor dem Hashen durch feste Platzhalter gleicher Länge ersetzt; alle anderen Bytes
 * (auch Länge und Querverweistabelle) gehen unverändert in den Hash ein.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const referenceFile = join(repo, 'tests', 'fixtures', 'app-baseline', 'hashes.json');
const args = process.argv.slice(2);
const update = args.includes('--update');
const keep = args.includes('--keep');
const root = resolve(args.find((a) => !a.startsWith('--')) ?? repo);

/** Ersetzt die zeitabhängigen Felder eines PDFs (latin1: ein Zeichen je Byte, Länge bleibt gleich). */
export function normalizePdf(buf) {
  let s = Buffer.from(buf).toString('latin1');
  s = s.replace(/\/(CreationDate|ModDate) \(D:\d{14}\+00'00'\)/g, "/$1 (D:20000101000000+00'00')");
  s = s.replace(/<xmp:(CreateDate|ModifyDate)>\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00<\/xmp:\1>/g, '<xmp:$1>2000-01-01T00:00:00+00:00</xmp:$1>');
  s = s.replace(/\/ID \[<[0-9A-F]{32}> <[0-9A-F]{32}>\]/g, `/ID [<${'0'.repeat(32)}> <${'0'.repeat(32)}>]`);
  return Buffer.from(s, 'latin1');
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

/** Erzeugt die Ausgaben mit dem Beispielskript des angegebenen Stands und liefert { Pfad: Hash }. */
function generate(base) {
  const tmp = mkdtempSync(join(tmpdir(), 'saldwell-app-check-'));
  const run = spawnSync(process.execPath, [join(base, 'scripts', 'xrechnung-samples.mjs'), tmp, '--pdf'], {
    cwd: base, encoding: 'utf8', env: { ...process.env, TZ: 'UTC' },
  });
  if (run.status !== 0) {
    console.error(run.stdout, run.stderr);
    rmSync(tmp, { recursive: true, force: true });
    throw new Error(`xrechnung-samples.mjs ist fehlgeschlagen (Exit-Code ${run.status})`);
  }
  const hashes = {};
  for (const file of listFiles(tmp).sort()) {
    const rel = relative(tmp, file).split('\\').join('/');
    const data = readFileSync(file);
    hashes[rel] = sha256(rel.endsWith('.pdf') ? normalizePdf(data) : data);
  }
  if (keep) console.log(`Ausgaben liegen in ${tmp}`);
  else rmSync(tmp, { recursive: true, force: true });
  return hashes;
}

if (args.includes('--visual')) {
  await visualCheck();
  process.exit(process.exitCode ?? 0);
}

const actual = generate(root);

if (update) {
  mkdirSync(dirname(referenceFile), { recursive: true });
  const reference = {
    beschreibung: 'SHA-256 der Beispiel-E-Rechnungen des alten Stands (origin/main vor TP9); PDFs mit normalisierten Zeitfeldern, siehe scripts/check-app-unchanged.mjs',
    befehl: 'node scripts/xrechnung-samples.mjs <ordner> --pdf (TZ=UTC)',
    node: process.version,
    erzeugt: new Date().toISOString().slice(0, 10),
    files: actual,
  };
  writeFileSync(referenceFile, `${JSON.stringify(reference, null, 2)}\n`);
  console.log(`Referenz geschrieben: ${relative(repo, referenceFile)} (${Object.keys(actual).length} Dateien)`);
  process.exit(0);
}

const expected = JSON.parse(readFileSync(referenceFile, 'utf8')).files;
const problems = [];
for (const [file, hash] of Object.entries(expected)) {
  if (!(file in actual)) problems.push(`fehlt:      ${file}`);
  else if (actual[file] !== hash) problems.push(`abweichend: ${file}\n            erwartet ${hash}\n            erhalten ${actual[file]}`);
}
for (const file of Object.keys(actual)) if (!(file in expected)) problems.push(`zusätzlich: ${file}`);

if (problems.length) {
  console.error(`✗ Gratis-App weicht vom alten Stand ab (${problems.length} von ${Object.keys(expected).length} Dateien):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`✓ Gratis-App unverändert: ${Object.keys(expected).length} Dateien (XML + ZUGFeRD-PDF) bytegleich zum alten Stand`);

/**
 * Optischer Vergleich (nur lokal, braucht Playwright und python3; nicht Teil von npm run check:app):
 *   node scripts/check-app-unchanged.mjs --visual --old=<Checkout alter Stand> [--out=<ordner>/]
 * Liefert den alten Stand (Root) und dieses Repo (Pfad /web/) per python3 -m http.server aus,
 * fotografiert beide in 1440x900 und 390x844 (ganze Seite), sammelt Konsolenfehler und
 * fehlgeschlagene Anfragen und vergleicht die Bilder pixelweise (Dekodierung per Canvas im Browser).
 */
async function visualCheck() {
  const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const oldRoot = opt('old');
  if (!oldRoot) throw new Error('--old=<Checkout des alten Stands> fehlt');
  const outDir = opt('out') ?? mkdtempSync(join(tmpdir(), 'saldwell-visual-'));
  mkdirSync(outDir, { recursive: true });
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  let playwright;
  try { playwright = require('playwright'); } catch {
    playwright = createRequire(join(process.env.NODE_PATH?.split(':')[0] ?? '/opt/node-tools/node_modules', 'x.js'))('playwright');
  }
  const { spawn } = await import('node:child_process');
  const serve = (dir, port) => spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: dir, stdio: 'ignore' });
  const servers = [serve(resolve(oldRoot), 8701), serve(repo, 8702)];
  await new Promise((r) => setTimeout(r, 1200));
  const targets = { vorher: 'http://127.0.0.1:8701/', nachher: 'http://127.0.0.1:8702/web/' };
  const sizes = {
    desktop: { viewport: { width: 1440, height: 900 } },
    mobil: { viewport: { width: 390, height: 844 } },
    'mobil-vorschau': { viewport: { width: 390, height: 844 }, action: (page) => page.locator('button[data-view="preview"]').click() },
  };
  const browser = await playwright.chromium.launch();
  let failed = false;
  try {
    for (const [sizeName, { viewport, action }] of Object.entries(sizes)) {
      const shots = {};
      for (const [stand, url] of Object.entries(targets)) {
        const context = await browser.newContext({ viewport, reducedMotion: 'reduce', locale: 'de-DE', timezoneId: 'Europe/Berlin' });
        const page = await context.newPage();
        const errors = [];
        page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`console.${m.type()}: ${m.text()}`); });
        page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
        page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
        page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
        await page.goto(url, { waitUntil: 'networkidle' });
        await page.evaluate(() => document.fonts.ready);
        if (action) await action(page);
        await page.waitForTimeout(800);
        const file = join(outDir, `${stand}-${sizeName}.png`);
        const png = await page.screenshot({ path: file, fullPage: true });
        shots[stand] = png;
        console.log(`${stand} ${sizeName}: ${errors.length ? errors.length + ' Fehler' : 'keine Konsolenfehler'}`);
        for (const e of errors) console.log(`    ${e}`);
        if (errors.length && stand === 'nachher') failed = true;
        await context.close();
      }
      const page = await browser.newPage();
      const result = await page.evaluate(async ([a, b]) => {
        const load = async (b64) => createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const w = Math.max(ia.width, ib.width); const h = Math.max(ia.height, ib.height);
        const px = (img) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
        const da = px(ia); const db = px(ib);
        const out = new OffscreenCanvas(w, h); const ox = out.getContext('2d'); const diff = ox.createImageData(w, h);
        let count = 0;
        for (let i = 0; i < da.length; i += 4) {
          const same = da[i] === db[i] && da[i + 1] === db[i + 1] && da[i + 2] === db[i + 2] && da[i + 3] === db[i + 3];
          if (!same) count++;
          diff.data.set(same ? [da[i], da[i + 1], da[i + 2], 40] : [255, 0, 0, 255], i);
        }
        ox.putImageData(diff, 0, 0);
        const blob = await out.convertToBlob({ type: 'image/png' });
        const bytes = new Uint8Array(await blob.arrayBuffer()); let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { sizeA: [ia.width, ia.height], sizeB: [ib.width, ib.height], count, total: w * h, diff: count ? btoa(bin) : null };
      }, [shots.vorher.toString('base64'), shots.nachher.toString('base64')]);
      await page.close();
      const same = result.count === 0 && result.sizeA.join() === result.sizeB.join();
      if (!same) {
        failed = true;
        if (result.diff) writeFileSync(join(outDir, `diff-${sizeName}.png`), Buffer.from(result.diff, 'base64'));
      }
      console.log(`${same ? '✓' : '✗'} ${sizeName}: vorher ${result.sizeA.join('x')}, nachher ${result.sizeB.join('x')}, abweichende Pixel ${result.count} von ${result.total}`);
    }
  } finally {
    await browser.close();
    servers.forEach((s) => s.kill());
  }
  console.log(`Screenshots: ${outDir}`);
  if (failed) process.exitCode = 1;
}
