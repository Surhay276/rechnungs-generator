// Einheitliche Anfragefehler. Der Fehler-Handler in server/app.js antwortet mit
// { error: <message>, status, code } (code nur, wenn gesetzt).

/**
 * @param {number} status HTTP-Status (4xx)
 * @param {string} code   kurzer Maschinen-Code, z. B. 'auth_required', 'free_limit'
 * @param {string} message Text für Nutzer, Deutsch, Du-Form, ohne Gedankenstriche
 * @param {object} [extra] zusätzliche Felder für die Antwort (z. B. { limit: 5 })
 */
export function anfragefehler(status, code, message, extra) {
  const err = new Error(message);
  err.statusCode = status;
  err.code = code;
  if (extra) err.extra = extra;
  return err;
}
