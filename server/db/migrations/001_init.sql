-- 001_init: Fundament für Konten (Phase D) und GoBD-Archiv (Phase E).
-- Läuft auf MySQL 8.0 und MariaDB 10.6+ (Hostinger), InnoDB, utf8mb4_unicode_ci.
--
-- IDs: CHAR(26) ASCII-binär mit ULID (Zeitstempel + Zufall, Crockford-Base32).
--   Gründe: zeitlich sortierbar (gute B-Baum-Lokalität wie Auto-Increment),
--   ohne Umwandlung lesbar in Logs, URLs und phpMyAdmin, keine
--   UUID_TO_BIN/HEX-Funktionen nötig (MariaDB/MySQL unterscheiden sich da),
--   nicht erratbar wie fortlaufende Nummern. 10 Byte mehr als BINARY(16)
--   sind bei unseren Datenmengen egal. Die App erzeugt die IDs.
-- Hashes (Sitzungs-Token, E-Mail-Token, IP): BINARY(32) = SHA-256 roh.
-- Zeitstempel: DATETIME(3) in UTC. Der Pool setzt time_zone = '+00:00',
--   daher liefert CURRENT_TIMESTAMP(3) UTC. Die App setzt Zeiten trotzdem
--   möglichst selbst.
-- Bewusst keine Rechnungs-Tabellen: kommen in TP13/TP15.

CREATE TABLE users (
  id                CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  email             VARCHAR(254) NOT NULL,
  email_verified_at DATETIME(3) NULL,
  password_hash     VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale            ENUM('de','en','tr') NOT NULL DEFAULT 'de',
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at        DATETIME(3) NULL,
  PRIMARY KEY (id),
  -- unicode_ci: Groß-/Kleinschreibung zählt nicht, a@x.de = A@X.de
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sessions (
  -- SHA-256 des Sitzungs-Tokens; der Token selbst wird nie gespeichert
  id           BINARY(32) NOT NULL,
  user_id      CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at   DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  user_agent   VARCHAR(255) NULL,
  ip_hash      BINARY(32) NULL,
  PRIMARY KEY (id),
  KEY ix_sessions_user (user_id),
  KEY ix_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE email_tokens (
  token_hash BINARY(32) NOT NULL,
  user_id    CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  purpose    ENUM('verify','reset') NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  used_at    DATETIME(3) NULL,
  PRIMARY KEY (token_hash),
  KEY ix_email_tokens_user (user_id, purpose),
  KEY ix_email_tokens_expires (expires_at),
  CONSTRAINT fk_email_tokens_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE companies (
  id            CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  owner_user_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name          VARCHAR(200) NOT NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_companies_owner (owner_user_id),
  -- RESTRICT: ein Nutzer mit Firma wird nicht still mitgelöscht (GoBD)
  CONSTRAINT fk_companies_owner FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE company_members (
  company_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id    CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  role       ENUM('owner','member','accountant') NOT NULL DEFAULT 'member',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (company_id, user_id),
  KEY ix_company_members_user (user_id),
  CONSTRAINT fk_company_members_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT fk_company_members_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Protokoll: nur INSERT. Die App führt hier nie UPDATE oder DELETE aus.
-- Bewusst ohne Fremdschlüssel, damit Einträge Löschungen überdauern und
-- das Schreiben des Protokolls nie an einer Referenz scheitert.
CREATE TABLE audit_log (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  user_id    CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NULL,
  action     VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  entity     VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  entity_id  VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  details    JSON NULL,
  PRIMARY KEY (id),
  KEY ix_audit_company (company_id, created_at),
  KEY ix_audit_user (user_id, created_at),
  KEY ix_audit_entity (entity, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
