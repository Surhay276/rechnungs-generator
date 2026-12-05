// Welcher Mail-Anbieter steckt hinter einer Adresse? Reine Zuordnung ohne DOM (läuft auch in Node für die Tests).
// Die Postfach-Ansicht nach der Registrierung zeigt damit einen Knopf „Gmail öffnen“ usw. (Industriestandard
// wie bei Linear, Notion, Stripe). Unbekannte Domains (z. B. Firmenadressen) bekommen keinen Knopf.

// Länderdomains wie hotmail.co.uk oder yahoo.com.tr zählen mit, Subdomains fremder Firmen (live.firma.de) nicht.
const ANBIETER = [
  { name: 'Gmail', url: 'https://mail.google.com/mail/u/0/#search/from%3Asaldwell', passt: /^(?:gmail|googlemail)\.com$/ },
  { name: 'Outlook', url: 'https://outlook.live.com/mail/', passt: /^(?:(?:outlook|hotmail|live)(?:\.com?)?\.[a-z]{2,}|msn\.com)$/ },
  { name: 'GMX', url: 'https://www.gmx.net/', passt: /^gmx\.(?:de|net)$/ },
  { name: 'WEB.DE', url: 'https://web.de/', passt: /^web\.de$/ },
  { name: 'Yahoo Mail', url: 'https://mail.yahoo.com/', passt: /^yahoo(?:\.com?)?\.[a-z]{2,}$/ },
  { name: 'iCloud Mail', url: 'https://www.icloud.com/mail', passt: /^(?:icloud|me|mac)\.com$/ },
  { name: 'T-Online', url: 'https://email.t-online.de/', passt: /^t-online\.de$/ },
];

/**
 * Anbieter zur E-Mail-Adresse.
 * @param {string} email
 * @returns {{ name: string, url: string } | null} null, wenn die Domain keinem bekannten Anbieter gehört
 */
export function mailAnbieter(email) {
  const text = String(email ?? '').trim().toLowerCase();
  const at = text.lastIndexOf('@');
  if (at < 1) return null;
  const domain = text.slice(at + 1).replace(/\.$/, '');
  for (const { name, url, passt } of ANBIETER) {
    if (passt.test(domain)) return { name, url };
  }
  return null;
}
