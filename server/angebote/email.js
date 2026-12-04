// Strenge Prüfung einer einzelnen E-Mail-Adresse für Empfänger von Angeboten und Serien.
// Kein Komma, Semikolon, keine spitzen Klammern oder Zeilenumbrüche (keine Kopfzeilen-Tricks),
// Domain mit mindestens einem Punkt und Endung aus Buchstaben.
const LOKAL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/** Bereinigte Adresse (getrimmt) oder null, wenn ungültig. */
export function emailPruefen(wert) {
  if (typeof wert !== 'string') return null;
  const a = wert.trim();
  if (!a || a.length > 254) return null;
  const at = a.lastIndexOf('@');
  if (at < 1 || a.indexOf('@') !== at) return null;
  const lokal = a.slice(0, at);
  const domain = a.slice(at + 1);
  if (!LOKAL.test(lokal) || lokal.startsWith('.') || lokal.endsWith('.') || lokal.includes('..')) return null;
  const teile = domain.split('.');
  if (teile.length < 2 || !teile.every((t) => LABEL.test(t)) || !/^[A-Za-z]{2,63}$/.test(teile.at(-1))) return null;
  return a;
}
