# Abo und Zahlung (Phase H: TP22, TP23, TP24)

Vertrag für alle Teile von Phase H. Schema: `server/db/migrations/011_abo.sql` (lesen, nicht ändern; fehlt
etwas, Absprache mit der Integration). Konventionen wie in `server/plus/README.md` und `server/pro/README.md`:
IDs per `ulid()` (`server/lib/ids.js`), Fehler per `anfragefehler(status, code, meldung, extra)`
(`server/lib/fehler.js`), Transaktionen per `inTransaktion` (`server/daten/repo.js`), Zeiten als `Date` (UTC),
Kalendertage nach Berliner Zeit (`server/daten/grenze.js`). Texte für Nutzer: Deutsch, Du-Form, keine
Gedankenstriche; Konto-Seiten und Mails in DE, EN, TR. Geld nur in Cent (ganze Zahlen). Keine neuen
npm-Abhängigkeiten: Stripe wird per `fetch` angesprochen. Gratis-App (`web/`, `shared/`) bleibt byte-gleich.
Keine Secrets im Repo.

**Fertig heißt (Plan):** TP22 „jedes Konto verhält sich wie in der Preistabelle“. TP23 „alles im Testmodus
durchgespielt“ (Karte, SEPA, Apple Pay, Google Pay, PayPal, Klarna; Überweisung nur Jahresabo; Kundenportal;
Lesemodus). TP24 „eigene Abo-Rechnungen bestehen KoSIT“.

## Grundsätze

- **Das Abo gehört der Person**, die Firmen besitzt (Inhaber, `companies.owner_user_id`). Pro deckt ihre bis zu
  3 eigenen Firmen ab. Mitarbeiter und Steuerberater kaufen nichts; sie arbeiten im Tarif des Inhabers.
- **`companies.plan` ist der wirksame Tarif** (Zwischenspeicher). Alle bisherigen Module lesen weiter
  `firma.plan` bzw. `request.konto.company.plan`. Gesetzt wird er nur über `planAktualisieren` (unten).
- Wirksamer Tarif des Inhabers, in dieser Reihenfolge:
  1. `users.plan_manual`, falls gesetzt.
  2. Abo mit Status `active`, `trialing` oder `past_due` (Stripe versucht noch zu kassieren): `subscriptions.plan`.
     Gekündigt zum Laufzeitende bleibt bis dahin `active`.
  3. Testphase: `users.trial_ends_at > jetzt` → `plus`.
  4. sonst `free`.
- **Schalter:** `TARIFE_DURCHSETZEN=1` (`tarifeAktiv()` in `server/plus/tarif.js`) schaltet Sperren *und*
  Testphase ein. Ohne den Schalter startet keine Testphase und alle Funktionen bleiben offen (so läuft
  app.saldwell.com heute). Kaufen geht, sobald `STRIPE_SECRET_KEY` gesetzt ist (`aboKonfig().kaufMoeglich`),
  unabhängig vom Schalter, damit test.saldwell.com im Stripe-Testmodus alles durchspielen kann. Webhooks setzen
  den Tarif immer.
- **Lesemodus** nach Ende von Abo oder Testphase = Tarif Free: Archiv ansehen, exportieren, Daten mitnehmen
  bleibt; neue Rechnungen nur bis zur Free-Grenze (`server/daten/grenze.js`), Plus/Pro-Funktionen gesperrt (402).
  Nichts wird gelöscht.

## Umgebungsvariablen (nur in hPanel, nie im Repo)

| Variable | Bedeutung |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` bzw. `sk_live_…`. Ohne: kein Kauf (`kaufMoeglich: false`) |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` des Webhook-Endpunkts `/api/abo/webhook` |
| `GRUENDER_MAX` | optional, Standard 100 |
| `TARIFE_DURCHSETZEN` | `1` = Sperren und Testphase an |

`server/abo/konfig.js`: `aboKonfig(env) → { secretKey, webhookSecret, kaufMoeglich, testmodus, gruenderMax, appOrigin }`.

## Gemeinsame Bausteine (fertig)

- `server/abo/preise.js`: `PREISE` (Cent, brutto), `lookupKey(plan, intervall, gruender)`, `ausLookupKey`,
  `preisCent`, `nettoAusBrutto`, `TESTPHASE_TAGE` (30), `TESTPHASE_HINWEIS_TAGE` (7), `GRUENDER_MAX_STANDARD`.
- Migration `011_abo.sql`: `users.trial_ends_at|trial_reminded_at|plan_manual`, `subscriptions` (je Person),
  `stripe_events`, `billing_invoices`, `billing_counters`, `contract_notices`.

## Teile und Zuständigkeit

| Teil | Dateien | Exporte |
|---|---|---|
| A Planlogik (TP22) | `server/abo/plan.js`, `server/abo/testphase.js`, Mails in `server/abo/mails.js`, Änderungen in `server/plus/tarif.js`, `server/auth/index.js` (Registrierung), `server/firmen/index.js` (neue Firma), `server/datenschutz/` (Export), `konto/js/upgrade-logik.js` | siehe A |
| B Stripe (TP23 Server) | `server/abo/konfig.js`, `server/abo/stripe.js`, `server/abo/index.js` (Plugin), `server/abo/webhook.js`, `server/abo/vertrag.js` (Kündigen/Widerrufen), `scripts/stripe-einrichten.mjs` | siehe B |
| C Oberfläche (TP23 Client) | `konto/abo.html`, `konto/js/abo*.js`, `konto/css/abo.css`, `konto/kuendigen.html`, `konto/widerrufen.html`, Banner Testphase, Links in Navigation/Einstellungen/Upgrade-Karte | siehe C |
| D Abo-Rechnungen (TP24) | `server/abo/rechnung.js`, `server/abo/verkaeufer.js`, Beispiel in `scripts/xrechnung-samples.mjs` (falls ohne Bruch von `check:app` möglich, sonst eigenes Skript + CI-Schritt) | siehe D |
| Integration | `server/app.js`, `server/index.js` (Zeitplan-Jobs), `server/db/migrations/`, `.github/workflows/ci.yml`, `DEPLOY.md`, `CLAUDE.md` | |

### A Planlogik (`server/abo/plan.js`, `server/abo/testphase.js`)

- `wirksamerPlan({ planManual, trialEndsAt, abo }, jetzt) → { plan: 'free'|'plus'|'pro', quelle: 'manuell'|'abo'|'test'|'free' }` (rein, ohne DB).
- `planLesen(db, userId, jetzt) → { plan, quelle, testEndetAm: Date|null, abo: Zeile|null }`.
- `planAktualisieren(db, userId, jetzt = new Date()) → plan`: berechnet und schreibt `companies.plan` für **alle**
  Firmen mit `owner_user_id = userId`. Idempotent. Wird aufgerufen von Webhook (B), Testphase-Job (A),
  Registrierung und neuer Firma.
- `testphaseStarten(db, userId, jetzt)`: nur wenn `tarifeAktiv()`, `trial_ends_at IS NULL` und kein Abo; setzt
  `trial_ends_at = jetzt + 30 Tage`, dann `planAktualisieren`.
- Job `testphaseLauf(pool, { jetzt, log, mailer, appOrigin })` (stündlich, idempotent): startet die Testphase für
  Inhaber ohne Testphase und ohne Abo (deckt bestehende Konten ab, sobald der Schalter an ist); schickt ab
  `trial_ends_at − 7 Tage` einmal die Hinweis-Mail (`trial_reminded_at`); setzt nach Ablauf den Tarif zurück
  (`planAktualisieren`). Mail-Sprache `users.locale` (DE/EN/TR), Link `APP_ORIGIN + /konto/abo.html`.
- `server/plus/tarif.js`: `UPGRADE_URL = '/konto/abo.html'` (relativ; Mails setzen `APP_ORIGIN` davor).
  `konto/js/upgrade-logik.js`: `PREISE_URL` ebenso auf `/konto/abo.html`.
- Neue Firma (`server/firmen/index.js`) übernimmt den wirksamen Tarif ihres Inhabers statt fest `free`.
- DSGVO-Export (`server/datenschutz/`) enthält Abo-Stand und Liste der eigenen Rechnungen (ohne Binärdaten).
- Upgrade-Momente: 402 `plan_required` und Grenzfehler führen über `upgradeUrl` auf `/konto/abo.html`
  (mit `?plan=plus|pro`).

### B Stripe (`server/abo/stripe.js`, `server/abo/index.js`, `server/abo/webhook.js`, `server/abo/vertrag.js`)

- `stripe.js`: kleiner Client ohne SDK: `stripeAnfrage(konfig, methode, pfad, params)` (form-encoded, verschachtelte
  Parameter `a[b][0]=…`, `Idempotency-Key` für POST), `pruefeSignatur(rohKoerper: Buffer, kopf, secret, { toleranzSek = 300, jetzt })`
  (HMAC-SHA256, `timingSafeEqual`), Fehler als `anfragefehler(502, 'stripe_error', …)`. Tests mit gefälschtem `fetch`.
- `aboPlugin(app, { pool, mailer, env, fetch? })`, Routen (Sitzung + CSRF wie andere Konto-Routen, außer Webhook und Vertrag):
  - `GET /api/abo` → `{ plan, quelle, testEndetAm, testTageRest, abo: { plan, intervall, status, gruender, laeuftBis, kuendigungZumEnde } | null, darfVerwalten, kaufMoeglich, testmodus, gruenderFrei, preise: PREISE, rechnungen: [{ id, nummer, art, datum, bruttoCents, waehrung }] }`.
    `darfVerwalten`: aktive Firma gehört mir (bzw. ich habe keine Firma eines anderen aktiv). Mitarbeiter sehen den Tarif des Inhabers.
  - `POST /api/abo/checkout` `{ plan, intervall, unternehmer: bool, sofortBeginn: bool, agb: true }` → `{ url }`.
    Nur Inhaber (403 `owner_only`), E-Mail bestätigt (403 `email_unverified`), `agb` Pflicht (400 `terms_required`),
    laufendes Abo → 409 `already_subscribed` (Wechsel über Portal). Gründerpreis, wenn Zahl der Abos mit `founder = 1`
    und Status aktiv/past_due/trialing < `GRUENDER_MAX`. Checkout Session `mode=subscription`, `line_items[0][price]`
    per lookup_key (Preise einmal je Prozess über `GET /v1/prices?lookup_keys[]=…` holen und zwischenspeichern),
    `client_reference_id = userId`, `customer` wiederverwenden oder `customer_email`, `locale` aus `users.locale`,
    `billing_address_collection=required`, `tax_id_collection[enabled]=true`, `metadata` (userId, plan, intervall,
    gruender, unternehmer, sofortBeginn), `subscription_data[metadata]` gleich, `success_url = APP_ORIGIN/konto/abo.html?status=erfolg`,
    `cancel_url = …?status=abbruch`, `custom_text[submit][message]` mit Hinweis auf zahlungspflichtige Bestellung.
    Zahlungsarten bestimmt Stripe aus dem Dashboard (dynamische Zahlungsarten); Überweisung (`customer_balance`) nur bei `jahr`.
  - `POST /api/abo/portal` → `{ url }` (Stripe-Kundenportal: Zahlungsart, Tarif wechseln, kündigen zum Laufzeitende).
  - `POST /api/abo/webhook` (ohne Sitzung, roher Körper, Signatur Pflicht, 400 bei falscher Signatur). Events:
    `checkout.session.completed`, `customer.subscription.created|updated|deleted`, `invoice.paid`,
    `invoice.payment_failed`, `charge.refunded`. Einmal je Event (`stripe_events`), ältere Events als
    `stripe_event_created` werden für das Abo übergangen. Danach `planAktualisieren`. `invoice.paid` → D
    `aboRechnungErstellen`; `charge.refunded` → D `aboStornoErstellen`. `invoice.payment_failed` → Mail an Kunden.
    Antwort 200 schnell; Fehler in der Verarbeitung → 500, damit Stripe erneut zustellt.
  - Konto löschen (`server/datenschutz/`): laufendes Abo bei Stripe sofort beenden (Hook `aboBeenden(pool, userId)`).
- `vertrag.js` (Kündigungsbutton § 312k BGB, Widerrufsbutton § 356a BGB), ohne Anmeldung, gedrosselt:
  - `POST /api/vertrag/kuendigung` `{ art: 'ordentlich'|'ausserordentlich', name, email, vertrag?, zeitpunkt: 'naechstmoeglich'|ISO-Datum, grund? }`
  - `POST /api/vertrag/widerruf` `{ name, email, vertrag? }` (kein Grund abfragen)
  - Speichert in `contract_notices`, schickt sofort eine Eingangsbestätigung mit Inhalt, Datum und Uhrzeit an die
    angegebene Adresse (dauerhafter Datenträger) und eine Kopie an `kontakt@saldwell.com`. Passt die Adresse zu
    einem Konto mit laufendem Abo: Kündigung → `cancel_at_period_end` bei Stripe; Widerruf → Abo sofort beenden,
    Erstattung bleibt manuell (Mail an kontakt@ sagt das). Antwort immer gleich (kein Verraten, ob Konto existiert):
    `{ ok: true, eingegangenAm }`.
- `server/abo/katalog.js`: legt Produkte „Saldwell Plus“/„Saldwell Pro“ und alle 8 Preise
  (`tax_behavior=inclusive`, EUR, lookup_keys aus `preise.js`) idempotent an. Der Server ruft das beim Start auf
  (`katalog-start.js`, nur mit `STRIPE_SECRET_KEY`, abschaltbar mit `STRIPE_KATALOG_AUTO=0`, Fehler nur im Log).
  `scripts/stripe-einrichten.mjs` macht dasselbe von Hand und legt mit `--webhook` den Endpunkt an.

### C Oberfläche (`konto/abo.html`)

- Seite „Tarif und Abo“: aktueller Tarif, Testphase mit Resttagen, drei Karten Free / Plus (Mitte, „Beliebt“) / Pro,
  Umschalter Monat/Jahr, Gründerpreis groß, Normalpreis durchgestrichen, alle Preise „inkl. USt.“, keine
  Spar-Sätze. Alle Beträge mit `,99`.
- Bestellübersicht vor dem Weg zu Stripe (Button-Lösung § 312j BGB): Tarif, Preis inkl. USt. pro Zeitraum,
  Laufzeit und Verlängerung, Kündigung jederzeit zum Ende der Laufzeit, Häkchen AGB (Pflicht, Links auf
  Nutzungsbedingungen und Widerrufsbelehrung), Häkchen „sofort starten“ (nicht vorangekreuzt, § 356 Abs. 4 BGB),
  Auswahl Verbraucher/Unternehmer. Knopf genau **„zahlungspflichtig bestellen“**.
- Mit Abo: Status, nächste Zahlung, Knopf „Abo verwalten“ (Portal), Liste „Deine Rechnungen“ (PDF/XML laden).
- Rückkehr `?status=erfolg|abbruch`: kurze Meldung, Stand neu laden (Webhook kann wenige Sekunden brauchen).
- Mitarbeiter/Steuerberater: nur Anzeige „Tarif von <Firma>“, kein Kauf.
- `konto/kuendigen.html`, `konto/widerrufen.html`: ohne Anmeldung erreichbar, Formulare wie oben, danach
  Bestätigung mit Datum und Uhrzeit. Links „Verträge hier kündigen“ und „Vertrag widerrufen“ im Fuß jeder
  Konto-Seite und auf `abo.html`.
- Banner Testphase ab Tag 23 (dezent, höchstens ein Hinweis pro Bildschirm wie `upgrade-logik.js`), Navigation
  und Einstellungen verlinken „Tarif und Abo“, Upgrade-Karte zeigt auf `abo.html`.
- Strenge CSP, nur `textContent`, Seiten in DE/EN/TR wie die übrigen Konto-Seiten.

### Stand nach der Umsetzung (Abweichungen vom ersten Entwurf)

- Überweisung: Stripe Checkout kann `customer_balance` nicht im Abo-Modus. `POST /api/abo/checkout` mit
  `ueberweisung: true` (nur `jahr`) legt das Abo direkt an (`collection_method=send_invoice`, 14 Tage) und liefert die
  gehostete Rechnungsseite als `url` (`art: 'ueberweisung'`). Braucht die Firmenanschrift (400 `address_required`).
- Stornos: je Stripe-Erstattung eine Stornorechnung, eindeutig über `stripe_refund_id`, mit `stripe_invoice_id = NULL`
  (Bezug in `data.reference`). `charge.refunded` legt für jede Erstattung der Charge eine an (älteste zuerst).
- Widerruf über den Knopf beendet nur Verbraucher-Abos innerhalb von 15 Tagen sofort, sonst `outcome = 'pruefung'`
  (von Hand), damit niemand mit einer fremden E-Mail-Adresse fremde Abos beendet. Außerordentliche Kündigungen ebenso.
- Mails zu Abo und Vertrag: `server/abo/mails.js` (Testphase) und `server/abo/vorlagen.js` (Zahlung, Vertrag).
- Beispiel-Abo-Rechnungen für KoSIT/veraPDF: `scripts/abo-rechnung-samples.mjs` (eigenes Skript, damit `check:app`
  byte-gleich bleibt).
- Migration `012_abo_bestand.sql`: von Hand gesetzte Tarife werden einmalig `users.plan_manual`.

### Verbraucherrecht im Abo (Phase I, TP25)

- **Vertragsbestätigung (§ 312f BGB):** nach `checkout.session.completed` (Überweisung: `customer.subscription.created`
  mit `send_invoice`) einmal je Abo eine Mail an die Person (`bestellBestaetigungMail` in `vorlagen.js`, DE/EN/TR nach
  `users.locale`): Tarif, Preis inkl. USt., Zahlweise, Beginn, Laufzeit und Verlängerung, Kündigungs- und Widerrufslink,
  Verbraucher oder Unternehmer. Verbraucher bekommen die Widerrufsbelehrung mit Muster-Formular im Mailtext
  (`rechtstexte/widerrufsbelehrung.js`, Wortlaut der Website), alle die AGB als Anhang
  (`rechtstexte/nutzungsbedingungen.txt`, Fassung `AGB_FASSUNG`). Einmal je Abo über `audit_log`
  (`action = 'abo.bestaetigung'`, `entity_id` = Stripe-Abo-ID), Eintrag erst nach dem Versand. Ändern sich AGB oder
  Belehrung auf der Website, beide Dateien und `AGB_FASSUNG` nachziehen.
- **Kündigung mit Monatsfrist (§ 309 Nr. 9 BGB, `kuendigung.js`):** Jahresabo, als Verbraucher bestellt
  (`business` nicht 1), schon verlängert (laufende Periode beginnt ≥ 300 Tage nach `start_date`): Ende = Erklärung
  + 1 Kalendermonat, bei Stripe `cancel_at` mit `proration_behavior=none`, danach Refund auf die letzte bezahlte Rechnung
  über `amount_paid × Resttage / Periode`, ganzzahlig und zugunsten der Kundin aufgerundet. Die Stornorechnung entsteht wie
  jede Erstattung über `charge.refunded`. Beide Wege: Knopf (`vertrag.js`, outcome `gekuendigt_monatsfrist`,
  Eingangsbestätigung nennt Ende und Betrag) und Kundenportal (Webhook `customer.subscription.updated`, eigene Mail).
  `subscriptions.current_period_end` hält dann das tatsächliche Ende (`cancel_at`). Schlägt der Refund fehl, bleibt das
  Ende stehen und die Erstattung geht von Hand (Log, Kopie an kontakt@). Unternehmer, Monatsabos und Jahresabos im
  ersten Jahr: unverändert zum Laufzeitende.

### D Abo-Rechnungen (`server/abo/rechnung.js`)

- `aboRechnungErstellen(db, { userId, stripeInvoice, jetzt }) → { id, nummer }`: idempotent über
  `stripe_invoice_id`. Nummer `SW-<Jahr>-<5 Stellen>` aus `billing_counters` (in der Transaktion, `FOR UPDATE`).
  Verkäufer aus `server/abo/verkaeufer.js` (Impressumsangaben), Käufer aus `subscriptions.billing` bzw. Stripe-
  Rechnungsanschrift/Steuer-ID. Positionen: „Saldwell Plus|Pro, monatlich|jährlich, Zeitraum TT.MM.JJJJ bis TT.MM.JJJJ“,
  Bruttopreis inkl. 19 % USt. Rechnet mit `shared/` (wie die App, Bruttopreise), erzeugt XRechnung (CII/UBL wie
  die App) und ZUGFeRD-PDF über die vorhandenen Funktionen (vgl. `server/versand/` `rechnungsDateien`).
  Bereits bezahlt: Zahlungshinweis „Bezahlt über Stripe am …“, fällig 0.
- `aboStornoErstellen(db, { userId, stripeInvoiceId, refund, jetzt })`: Rechnungskorrektur/Storno mit Bezug auf
  die Originalnummer (Art `storno`, Typcode 381 bzw. wie die App Storno macht).
- `aboRechnungSenden(db, mailer, id)`: Mail mit PDF und XML an `billing.email` bzw. Konto-E-Mail, setzt `sent_at`.
- Download-Routen (B bindet ein oder D liefert `aboRechnungRouten(app, { pool })`):
  `GET /api/abo/rechnungen/:id/pdf|xml`, nur eigene (`user_id`), sonst 404.
- KoSIT: Beispiel-Abo-Rechnung (normal, Gründerpreis, Unternehmer mit USt-IdNr., Storno) muss in der CI durch
  den KoSIT-Validator und veraPDF laufen.
