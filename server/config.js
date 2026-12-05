// Konfiguration des Servers – ausschließlich aus Umgebungsvariablen.
// Secrets (z. B. DB_PASSWORD) haben bewusst KEINEN Standardwert.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { zweitdomainsAusEnv } from './lib/zweitdomain.js';

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Lädt eine lokale .env-Datei (nur Entwicklung), falls vorhanden.
 * Nutzt das eingebaute process.loadEnvFile (Node ≥ 20.12), keine Abhängigkeit.
 * Bereits gesetzte Variablen werden nicht überschrieben.
 */
export function ladeEnvDatei(pfad = join(REPO_ROOT, '.env')) {
  if (typeof process.loadEnvFile !== 'function' || !existsSync(pfad)) return false;
  process.loadEnvFile(pfad);
  return true;
}

function zahl(wert, standard) {
  if (wert === undefined || wert === '') return standard;
  const n = Number.parseInt(wert, 10);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`Ungültige Portangabe: ${wert}`);
  return n;
}

/**
 * Sollen Suchmaschinen ausgesperrt werden? Nur APP_ENV=production erlaubt die Indexierung.
 * Bewusst getrennt von NODE_ENV: auch test.saldwell.com läuft mit NODE_ENV=production.
 */
export function sperreSuchmaschinen(env = process.env) {
  return (env.APP_ENV || '').trim().toLowerCase() !== 'production';
}

/** Standard-Absender, falls MAIL_FROM fehlt. */
export const MAIL_FROM_STANDARD = 'Saldwell <kontakt@saldwell.com>';

/**
 * E-Mail-Einstellungen (SMTP, z. B. Hostinger-Postfach). Ohne SMTP_HOST ist host null,
 * dann schreibt server/mail/ die Mails nur ins Log. SMTP_PASSWORD hat keinen Standardwert.
 * secure: Port 465 = direktes TLS; Port 587 = STARTTLS (secure false, TLS trotzdem Pflicht).
 * SMTP_SECURE=1/0 überschreibt die Ableitung aus dem Port.
 */
export function mailKonfig(env = process.env) {
  const host = (env.SMTP_HOST || '').trim() || null;
  const port = zahl(env.SMTP_PORT, 465);
  const sec = (env.SMTP_SECURE || '').trim().toLowerCase();
  let secure = port === 465;
  if (['1', 'true', 'ja', 'yes'].includes(sec)) secure = true;
  else if (['0', 'false', 'nein', 'no'].includes(sec)) secure = false;
  return Object.freeze({
    host,
    port,
    user: (env.SMTP_USER || '').trim() || null,
    password: env.SMTP_PASSWORD || null,
    from: (env.MAIL_FROM || '').trim() || MAIL_FROM_STANDARD,
    secure,
  });
}

/** Liest die Konfiguration aus env (Standard: process.env). */
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const production = nodeEnv === 'production';
  return Object.freeze({
    nodeEnv,
    production,
    appEnv: env.APP_ENV || null,
    noindex: sperreSuchmaschinen(env),
    port: zahl(env.PORT, 3000),
    host: env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    appOrigin: env.APP_ORIGIN || null,
    // Zweitdomains, die auf APP_ORIGIN weiterleiten (server/lib/zweitdomain.js)
    zweitdomains: zweitdomainsAusEnv(env.WEITERLEITUNG_HOSTS),
    // Datenbank: nur durchgereicht, Verwendung in server/db/
    db: Object.freeze({
      host: env.DB_HOST || null,
      port: env.DB_PORT ? zahl(env.DB_PORT, 3306) : null,
      name: env.DB_NAME || null,
      user: env.DB_USER || null,
      password: env.DB_PASSWORD || null,
    }),
    // E-Mail: Verwendung in server/mail/
    mail: mailKonfig(env),
  });
}
