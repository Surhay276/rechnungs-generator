-- 003_schutz: Logos und andere große Bilder nur einmal je Firma speichern.
-- Jede abgeschlossene Rechnung friert die Firmendaten ein (snapshot), also auch
-- das Logo als data:-URL (bis einige hundert KB). Statt es in jeder Rechnung zu
-- wiederholen, steht es einmal hier; in der Rechnung steht nur noch
-- "asset:sha256:<hex>". Beim Lesen setzt der Server das Bild wieder ein.
-- Einträge werden nie geändert (gleicher Hash = gleicher Inhalt).

CREATE TABLE company_assets (
  company_id CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sha256     CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  data       MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  bytes      INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (company_id, sha256),
  CONSTRAINT fk_company_assets_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
