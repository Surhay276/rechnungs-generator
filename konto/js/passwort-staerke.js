// Passwort-Stärke für Registrierung und neue Passwörter.
// passwortStaerke() ist reine Logik ohne DOM (läuft auch in Node), bindeStaerke() zeichnet die Anzeige:
// 4 Segmente + ein Wort, aria-live. Der Server verlangt nur die Mindestlänge; „schwach“ ist erlaubt.

export const MIN_LAENGE = 10;
export const MAX_LAENGE = 200;

export const WOERTER = Object.freeze(['zu kurz', 'schwach', 'mittel', 'gut', 'stark']);

// Sehr häufige Passwörter und Bestandteile (klein geschrieben). Ganz gleich → höchstens „schwach“.
export const HAEUFIGE_PASSWOERTER = Object.freeze([
  'passwort', 'password', 'kennwort', 'saldwell', 'qwertz', 'qwerty', 'asdfgh', 'yxcvbn', 'letmein', 'iloveyou',
  'hallo', 'hallihallo', 'willkommen', 'welcome', 'geheim', 'admin', 'administrator', 'login', 'test', 'master',
  'sommer', 'winter', 'fruehling', 'herbst', 'schatz', 'schatzi', 'fussball', 'football', 'baseball', 'dragon',
  'monkey', 'sunshine', 'princess', 'abc', 'abcdef', 'rechnung', 'deutschland', 'berlin', 'hamburg', 'muenchen',
  '123456', '1234567', '12345678', '123456789', '1234567890', '0123456789', '987654321', '111111', '000000', '666666',
]);
const HAEUFIG = new Set(HAEUFIGE_PASSWOERTER);
// Bestandteile, die auch innerhalb eines längeren Passworts deutlich abwerten
const TEILE = ['passwort', 'password', 'kennwort', 'saldwell', 'qwertz', 'qwerty', '123456', 'letmein', 'iloveyou'];

const REIHEN = ['qwertzuiopü', 'asdfghjklöä', 'yxcvbnm', 'qwertyuiop', 'zxcvbnm', '1234567890', 'abcdefghijklmnopqrstuvwxyz'];

/** Folge aus mindestens 4 Zeichen: 1234, abcd, 4321, qwer, asdf … */
function hatFolge(klein) {
  const z = [...klein];
  for (let i = 0; i + 3 < z.length; i += 1) {
    const c = z.slice(i, i + 4).map((x) => x.codePointAt(0));
    const d = c[1] - c[0];
    if ((d === 1 || d === -1) && c[2] - c[1] === d && c[3] - c[2] === d) return true;
    const stueck = z.slice(i, i + 4).join('');
    const rueck = [...stueck].reverse().join('');
    if (REIHEN.some((r) => r.includes(stueck) || r.includes(rueck))) return true;
  }
  return false;
}

/** Wiederholungen: aaa oder abcabcabc oder sehr wenige verschiedene Zeichen. */
function hatWiederholung(pw) {
  if (/(.)\1{2,}/u.test(pw)) return true;
  if (/(.{2,})\1{2,}/u.test(pw)) return true;
  const zeichen = [...pw];
  return new Set(zeichen).size <= Math.ceil(zeichen.length / 3);
}

/** Teile der E-Mail vor dem @ (ganz und nach . _ - + getrennt), mindestens 3 Zeichen. */
function mailTeile(email) {
  const lokal = String(email ?? '').trim().toLowerCase().split('@')[0] ?? '';
  if (lokal.length < 3) return [];
  return [lokal, ...lokal.split(/[._+-]+/)].filter((t) => t.length >= 3);
}

/**
 * Schätzt die Stärke eines Passworts.
 * @param {string} pw
 * @param {{ email?: string }} [optionen] E-Mail-Teile im Passwort werten ab
 * @returns {{ stufe: 0|1|2|3|4, wort: string, ok: boolean }} ok = Länge passt für den Server
 */
export function passwortStaerke(pw, { email } = {}) {
  const text = typeof pw === 'string' ? pw : '';
  const laenge = [...text].length;
  const ok = laenge >= MIN_LAENGE && laenge <= MAX_LAENGE;
  if (laenge < MIN_LAENGE) return { stufe: 0, wort: WOERTER[0], ok };

  const klein = text.toLowerCase();
  // Grundpunkte aus der Länge
  let punkte = laenge >= 20 ? 4 : laenge >= 16 ? 3 : laenge >= 12 ? 2 : 1;
  // Zeichenklassen: klein, groß, Ziffer, sonstiges (höchstens 2 Bonuspunkte)
  const klassen = [/\p{Ll}/u, /\p{Lu}/u, /\p{Nd}/u, /[^\p{L}\p{Nd}]/u].filter((r) => r.test(text)).length;
  punkte += Math.min(2, klassen - 1);

  if (hatFolge(klein)) punkte -= 1;
  if (hatWiederholung(text)) punkte -= 1;
  if (TEILE.some((t) => klein.includes(t))) punkte -= 2;
  const teile = mailTeile(email);
  if (teile.some((t) => klein.includes(t))) punkte -= 2;

  let stufe = punkte <= 1 ? 1 : punkte <= 3 ? 2 : punkte === 4 ? 3 : 4;
  // Ganz ein häufiges Passwort (ohne Ziffern und Zeichen am Rand): höchstens schwach
  const kern = klein.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  if (HAEUFIG.has(klein) || HAEUFIG.has(kern) || HAEUFIG.has(klein.replace(/[^\p{L}\p{Nd}]/gu, ''))) stufe = 1;
  // Die ganze E-Mail vor dem @ im Passwort: höchstens schwach
  if (teile.length && klein.includes(teile[0])) stufe = 1;
  return { stufe, wort: WOERTER[stufe], ok };
}

/** Text unter dem Feld zum Ergebnis (kurz, ohne Gedankenstriche). */
export function staerkeText(pw, ergebnis) {
  const laenge = [...(typeof pw === 'string' ? pw : '')].length;
  if (laenge === 0) return `Mindestens ${MIN_LAENGE} Zeichen.`;
  if (laenge > MAX_LAENGE) return `Höchstens ${MAX_LAENGE} Zeichen.`;
  if (laenge < MIN_LAENGE) {
    const fehlt = MIN_LAENGE - laenge;
    return fehlt === 1 ? 'Zu kurz. Noch 1 Zeichen.' : `Zu kurz. Noch ${fehlt} Zeichen.`;
  }
  if (ergebnis.stufe === 1) return 'Schwach. Länger oder mit Ziffern und Zeichen ist sicherer.';
  return `Stärke: ${ergebnis.wort}`;
}

/**
 * Verbindet ein Passwortfeld mit der Stärke-Anzeige. Baut Balken (4 Segmente) und Wort,
 * falls das Element sie noch nicht enthält. Farben setzt CSS über data-stufe.
 * @param {HTMLInputElement} input
 * @param {HTMLElement} anzeige Behälter (.k-staerke)
 * @param {{ email?: string | (() => string) }} [optionen] E-Mail als Text oder Funktion
 * @returns {() => {stufe:number, wort:string, ok:boolean}} erneut auswerten (z. B. wenn sich die E-Mail ändert)
 */
export function bindeStaerke(input, anzeige, { email } = {}) {
  const doc = anzeige.ownerDocument;
  anzeige.classList.add('k-staerke');
  let balken = anzeige.querySelector('.k-staerke-balken');
  if (!balken) {
    balken = doc.createElement('div');
    balken.className = 'k-staerke-balken';
    balken.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i += 1) balken.append(doc.createElement('span'));
    anzeige.prepend(balken);
  }
  let wort = anzeige.querySelector('.k-staerke-wort');
  if (!wort) {
    wort = doc.createElement('p');
    wort.className = 'k-feld-hinweis k-staerke-wort';
    anzeige.append(wort);
  }
  wort.setAttribute('aria-live', 'polite');

  const aktualisieren = () => {
    const mail = typeof email === 'function' ? email() : email;
    const pw = input.value;
    const ergebnis = passwortStaerke(pw, { email: mail });
    anzeige.dataset.stufe = pw ? String(ergebnis.stufe) : 'leer';
    const text = staerkeText(pw, ergebnis);
    if (wort.textContent !== text) wort.textContent = text;
    if (ergebnis.ok) input.removeAttribute('aria-invalid');
    return ergebnis;
  };
  input.addEventListener('input', aktualisieren);
  aktualisieren();
  return aktualisieren;
}

const FOLGEN = ['01234567890123456789', '98765432109876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertzuiopasdfghjklyxcvbnm', 'qwertyuiopasdfghjklzxcvbnm'];

/** Gleiche Regel wie der Server (server/auth/passwort.js passwortZuBekannt): zu bekannt oder zu einfach. */
export function passwortZuBekannt(pw) {
  if (typeof pw !== 'string') return false;
  const kern = pw.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{Nd}]/gu, '');
  if (!kern) return true;
  if (HAEUFIG.has(kern)) return true;
  const ohneZiffern = kern.replace(/\d+$/u, '');
  if (ohneZiffern && HAEUFIG.has(ohneZiffern)) return true;
  if (/^(.)\1*$/u.test(kern)) return true;
  if ([kern, ohneZiffern].some((k) => k.length >= 4 && FOLGEN.some((f) => f.includes(k)))) return true;
  return false;
}

export const TEXT_ZU_BEKANNT = 'Dieses Passwort ist zu bekannt. Wähl bitte ein anderes.';
