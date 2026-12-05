// Sprache der App: Deutsch (Original) oder Englisch. Reihenfolge:
// 1. ?lang=de|en in der Adresse (wird gemerkt), 2. gemerkte Wahl, 3. Herkunft: kommt man von einer
// deutschen Seite (/de/… oder z. B. /impressum.html), Deutsch (wird gemerkt), 4. Domain: saldwell.de → Deutsch,
// sonst Englisch (auch von /tr/, die App gibt es nur auf Deutsch und Englisch).
// Übersetzt nur die Bedienoberfläche. Die Rechnung selbst (#preview, PDF, E-Rechnung) bleibt Deutsch,
// weil sie nach deutschem Recht ausgestellt wird.
(() => {
  const KEY = 'saldwell:app-lang';
  const ok = (v) => v === 'de' || v === 'en';
  const remember = (v) => { try { localStorage.setItem(KEY, v); } catch { /* ignorieren */ } };
  const fromReferrer = () => {
    try {
      const r = new URL(document.referrer);
      if (r.hostname !== location.hostname && !/(^|\.)saldwell\.(com|de)$/i.test(r.hostname)) return null;
      if (/^saldwell\.de$/i.test(r.hostname)) return 'de';
      return /^\/de(\/|$)/.test(r.pathname) || /^\/(?!index\.html$)[^/]+\.html$/.test(r.pathname) ? 'de' : null;
    } catch { return null; }
  };
  const pick = () => {
    const q = new URLSearchParams(location.search).get('lang');
    if (ok(q)) { remember(q); return q; }
    try { const saved = localStorage.getItem(KEY); if (ok(saved)) return saved; } catch { /* ignorieren */ }
    const ref = fromReferrer();
    if (ref) { remember(ref); return ref; }
    return /saldwell\.de$/i.test(location.hostname) ? 'de' : (/saldwell\.com$/i.test(location.hostname) ? 'en' : 'de');
  };
  const lang = pick();
  // Umschalter im Footer zeigt auf die jeweils andere Sprache
  const other = lang === 'en' ? 'de' : 'en';
  const setSwitch = () => {
    const a = document.getElementById('app-lang');
    if (!a) return;
    a.href = `?lang=${other}`; a.lang = other; a.hreflang = other;
    a.textContent = other === 'de' ? 'Deutsch' : 'English';
    a.setAttribute('data-no-i18n', '');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setSwitch); else setSwitch();
  if (lang !== 'en') return;
  document.documentElement.lang = 'en';

  const D = {
    'Saldwell Website': 'Saldwell website',
    'Übersicht': 'Overview', 'Womit möchtest du anfangen?': 'Where would you like to start?', 'Name und Anschrift für deine Rechnungen.': 'Name and address for your invoices.', 'Erste Rechnung schreiben': 'Write your first invoice', 'Als PDF und E-Rechnung, in wenigen Minuten.': 'As PDF and e-invoice, in a few minutes.', 'Sicherung laden': 'Load backup', 'Hol deine Rechnungen aus einer Sicherung zurück.': 'Restore your invoices from a backup.', 'Noch keine Rechnungen': 'No invoices yet', 'Zum Korrigieren stornieren oder als Kopie neu anlegen.': 'To correct it, cancel it or create a copy.', 'Leitweg-ID oder Referenz': 'Leitweg-ID or reference', 'Behörde mit Leitweg-ID.': 'Public authority with Leitweg-ID.', 'Noch keine IBAN': 'No IBAN yet', 'QR-Code zum Bezahlen per Banking-App.': 'QR code for paying with a banking app.', 'Erst eine IBAN eintragen.': 'Enter an IBAN first.', 'Erst eine gültige IBAN eintragen.': 'Enter a valid IBAN first.', 'Pflicht bei Bauleistungen für Privatkunden.': 'Required for construction work for private customers.', 'Zum Versenden und Ausdrucken.': 'For sending and printing.', 'Für Behörden und Rechnungsportale.': 'For public authorities and invoice portals.', 'Danach kannst du': 'You can no longer change', 'nicht mehr ändern.': 'after this.', 'Deine Rechnung ist fertig': 'Your invoice is ready', 'E-Mail des Kunden': 'Customer email', 'Das PDF liegt in deinen Downloads. Häng es an die E-Mail an.': 'The PDF is in your downloads. Attach it to the email.', 'Fertig': 'Done', 'Du kannst ihn später unter Rechnungen weiter bearbeiten.': 'You can continue editing it later under Invoices.', 'Deine erste Rechnung in 5 Minuten.': 'Your first invoice in 5 minutes.', 'Ich stimme der': 'I agree to the', 'Datenschutzerklärung': 'privacy policy', 'zu.': 'of Saldwell.', 'Dann erscheinen Straßen in deiner Nähe zuerst.': 'Streets near you will then appear first.', 'Ein auf ca. 1 km gerundeter Punkt geht beim Suchen an den Adressdienst Photon (OpenStreetMap) und wird nicht gespeichert. Freiwillig, jederzeit in den Einstellungen abschaltbar (Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG).': 'A point rounded to about 1 km is sent to the address service Photon (OpenStreetMap) when you search and is not stored. Voluntary, can be switched off in the settings at any time (Art. 6 (1)(a) GDPR, § 25 (1) TDDDG).', 'E-Rechnung': 'E-invoice', 'E-Rechnung im PDF mitsenden': 'Include the e-invoice in the PDF', 'Über OpenStreetMap.': 'Via OpenStreetMap.', 'Zurück zur Übersicht': 'Back to overview', 'Info: E-Rechnung': 'Info: e-invoice', 'Dein PDF enthält die E-Rechnung gleich mit (ZUGFeRD). Ab 2027/28 Pflicht für Firmenkunden.': 'Your PDF already contains the e-invoice (ZUGFeRD). Mandatory for business customers from 2027/28.', 'Abgeschlossen, bleibt erhalten': 'Finalised, will be kept', 'Abgeschlossene Rechnungen bleiben. Entwürfe, Kunden und Einstellungen werden ersetzt.': 'Finalised invoices stay. Drafts, customers and settings will be replaced.', 'Achtung: Das gespeicherte Original wurde verändert.': 'Warning: the stored original has been changed.', 'Alle Daten löschen?': 'Delete all data?', 'Alles löschen': 'Delete everything', 'Anmelden': 'Sign in', 'Bitte stimm der Datenschutzerklärung zu.': 'Please accept the privacy policy.', 'Das PDF hat nicht geklappt. Bitte die Seite neu laden.': 'The PDF did not work. Please reload the page.', 'Diese E-Mail-Adresse stimmt nicht.': 'This email address is not valid.', 'Einmal eintragen. Den Rest ergänzt du in den Einstellungen.': 'Enter it once. You can add the rest in the settings.', 'Entwurf verworfen': 'Draft discarded', 'Entwürfe, Kunden und Einstellungen werden gelöscht.': 'Drafts, customers and settings will be deleted.', 'Erst den Wechselkurs laden.': 'Load the exchange rate first.', 'Erstellen hat nicht geklappt. Die Rechnung bleibt ein Entwurf.': 'Creating did not work. The invoice stays a draft.', 'Falls kein PDF gespeichert wurde: Öffne die Seite in Chrome oder Safari.': 'If no PDF was saved: open the page in Chrome or Safari.', 'Kostenloses Konto erstellen': 'Create a free account', 'Los geht’s': 'Let’s go', 'Löschen': 'Delete', 'Noch keine Kunden. Du speicherst sie direkt in der Rechnung.': 'No customers yet. You save them directly in the invoice.', 'Noch keine Sicherung.': 'No backup yet.', 'Ohne Konto weiter': 'Continue without account', 'PDF senden': 'Send PDF', 'Per E-Mail senden': 'Send by email', 'Pflicht auf jeder Rechnung. Wird in deinen Firmendaten gespeichert.': 'Required on every invoice. Saved in your business details.', 'Pflicht für Rechnung und E-Rechnung. Wird in deinen Firmendaten gespeichert.': 'Required for invoice and e-invoice. Saved in your business details.', 'Pflicht für die E-Rechnung. Wird in deinen Firmendaten gespeichert.': 'Required for the e-invoice. Saved in your business details.', 'QR-Code mit dem Betrag in Euro.': 'QR code with the amount in euros.', 'Rückgängig': 'Undo', 'Schon ein Konto?': 'Already have an account?', 'Teilen hat nicht geklappt.': 'Sharing did not work.', 'Teilen': 'Share', 'Telefon': 'Phone', 'Texte und Preisart gelten jetzt für neue Rechnungen': 'Texts and price type now apply to new invoices', 'Vollständig': 'Complete', 'Öffentlicher Auftraggeber': 'Public-sector client', 'Öffnen': 'Open', 'Schönes Wochenende': 'Have a nice weekend', 'Einen schönen Morgen': 'Have a nice morning', 'Fast Wochenende': 'Almost the weekend', 'Fleißig zu später Stunde': 'Busy late at night', 'Frisch in den Tag': 'Fresh start to the day', 'Guten Abend': 'Good evening', 'Guten Morgen': 'Good morning', 'Guten Nachmittag': 'Good afternoon', 'Guten Start in die Woche': 'Have a good start to the week', 'Hallo Nachteule': 'Hello, night owl', 'Mahlzeit': 'Enjoy your lunch', 'Noch fleißig?': 'Still at it?', 'Noch wach?': 'Still awake?', 'Schönen Abend': 'Have a nice evening', 'Schönen Mittag': 'Have a nice lunch', 'Schönen Nachmittag': 'Have a nice afternoon', 'Stornorechnung': 'Cancellation invoice', 'Rechnung': 'Invoice', 'Mit einem': 'With a', 'sind deine Rechnungen sicher gespeichert.': 'your invoices are stored safely.', 'In deinem Konto gesichert.': 'Backed up in your account.',
    'Zum Inhalt': 'Skip to content', 'Start': 'Home', 'Hallo': 'Hello', 'Schreib deine erste Rechnung in 5 Minuten.': 'Write your first invoice in 5 minutes.', 'Keine Rechnungen': 'No invoices', 'Entwürfe': 'Drafts', 'Alles erledigt': 'All done', 'Einrichtung': 'Setup', 'Ersten Kunden anlegen': 'Add your first customer', 'Erste Rechnung abschließen': 'Finalise your first invoice', 'Letzte Rechnungen': 'Recent invoices', 'Alle anzeigen': 'Show all', 'Hier erscheinen deine Rechnungen, sobald du die erste angelegt hast.': 'Your invoices will appear here once you have created the first one.', 'Deine Rechnungen liegen nur in diesem Browser.': 'Your invoices are stored only in this browser.', 'Willkommen bei Saldwell': 'Welcome to Saldwell', 'Rechnungen nach deutschem Recht in 5 Minuten.': 'Invoices under German law in 5 minutes.', 'Deine Daten bleiben in diesem Browser. Kein Konto nötig.': 'Your data stays in this browser. No account needed.', 'Erst mal umsehen': 'Just look around', 'Deine Firmendaten': 'Your business details', 'Name oder Firma': 'Name or company', 'Steuernummer oder USt-IdNr.': 'Tax number or VAT ID', 'Später': 'Later', 'Fertig.': 'Done.', 'Deine Firmendaten stehen jetzt auf jeder Rechnung.': 'Your business details now appear on every invoice.', 'Deine erste Rechnung ist fertig.': 'Your first invoice is ready.', 'Für die Rechnung fehlt noch': 'Still missing for the invoice', 'Für die E-Rechnung fehlt noch': 'Still missing for the e-invoice', 'Einmal eintragen, dann bist du fertig.': 'Enter it once and you are done.', 'Einmal eintragen. Den Rest ergänzt du danach in den Einstellungen.': 'Enter it once. You can add the rest later in the settings.', 'Deine USt-IdNr.': 'Your VAT ID', 'Deine Steuernummer': 'Your tax number', 'Deine E-Mail-Adresse': 'Your email address', 'Deine Telefonnummer': 'Your phone number', 'IBAN für die Zahlung': 'IBAN for payment', 'Speichern und weiter': 'Save and continue', 'Zur Startseite': 'To the home screen', 'Zur Übersicht': 'To the overview', 'Überblick': 'Overview', 'Ich bin Kleinunternehmer': 'I am a small business (Kleinunternehmer)', 'Kostenlos sichern mit Konto': 'Back up free with an account', 'Sichere deine Daten ab und zu: Einstellungen, Sicherung.': 'Back up your data now and then: Settings, Backup.', 'Deine Rechnungen werden in deinem Konto gesichert.': 'Your invoices are backed up in your account.', 'Zahlungen verfolgen, erinnern und in der Cloud sichern: mit einem': 'Track payments, send reminders and back up to the cloud: with a', 'kostenlosen Konto': 'free account', 'Diesen Monat noch keine Rechnung.': 'No invoice this month yet.', 'Leg hier eine neue Rechnung an.': 'Create a new invoice here.', 'Kein Kunde': 'No customer', 'Ohne Nummer': 'No number', 'noch nicht fertig': 'not finished yet', 'Erstellt': 'Created', 'Zahlung und Texte': 'Payment and texts', 'Weiter bearbeiten': 'Continue editing', 'Die XRechnung verlangt Kontaktdaten und Bankverbindung des Rechnungsstellers. Wir speichern sie in deinen Firmendaten.': 'XRechnung requires the seller’s contact and bank details. We save them in your business details.', 'Pflichtangaben auf jeder Rechnung (§ 14 Abs. 4 UStG), für die XRechnung dazu Kontakt und Bankverbindung. Wir speichern sie in deinen Firmendaten.': 'Mandatory on every invoice (§\u00a014 (4) UStG), plus contact and bank details for XRechnung. We save them in your business details.', 'Pflichtangaben auf jeder Rechnung (§ 14 Abs. 4 UStG). Wir speichern sie in deinen Firmendaten.': 'Mandatory on every invoice (§\u00a014 (4) UStG). We save them in your business details.', 'Kleinunternehmer nach § 19 UStG bist du, wenn dein Umsatz im Vorjahr höchstens 25.000 € betrug und im laufenden Jahr 100.000 € nicht übersteigt. Dann weist du keine Umsatzsteuer aus. Auf der Rechnung steht stattdessen der Hinweis auf § 19 UStG.': 'You are a small business under § 19 UStG if your turnover was at most 25,000\u00a0€ last year and does not exceed 100,000\u00a0€ this year. You then charge no VAT. Instead, the invoice carries a note referring to § 19 UStG.',
    '(netto)': '(net)', '. Ohne Standort sortiert die App nach deinem Firmensitz.': '. Without location the app sorts by your business address.',
    '0 % Nullsteuersatz (§ 12 Abs. 3 UStG)': '0 % zero rate (§ 12 (3) UStG)', '14 Tage': '14 days', '30 Tage': '30 days', '45 Tage': '45 days', '60 Tage': '60 days', '7 Tage': '7 days',
    'Abbrechen': 'Cancel', 'Abgeschlossen, nicht mehr änderbar': 'Finalised, can no longer be changed', 'Abschlagsrechnung': 'Partial invoice', 'Abschlagsrechnung übernehmen': 'Apply partial invoice',
    'Abschließen & PDF exportieren': 'Finalise & export PDF', 'Adressvorschläge': 'Address suggestions', 'Alles liegt nur in diesem Browser. Regelmäßig sichern.': 'Everything is stored only in this browser. Back up regularly.',
    'Als Entwurf speichern': 'Save as draft', 'Als Kopie neu anlegen': 'Create as a new copy', 'Anderer Tag': 'Another day', 'Anfang': 'Start', 'Anmerkungen': 'Notes', 'Ansicht': 'View', 'Ansprechpartner': 'Contact person',
    'Anthrazit': 'Anthracite', 'Ausfuhrlieferung (Drittland)': 'Export delivery (non-EU)',
    'Ausgestellte Rechnungen dürfen nicht mehr verändert werden. Für eine Korrektur legst du eine Stornorechnung oder eine Kopie mit neuer Nummer an.': 'Issued invoices must not be changed. To correct one, create a cancellation invoice or a copy with a new number.',
    'Ausstellungsdatum': 'Issue date', 'Bank': 'Bank', 'Bankverbindung': 'Bank details', 'Bearbeiten': 'Edit', 'Beere': 'Berry', 'Behörden verlangen eine E-Rechnung mit Leitweg-ID.': 'German authorities require an e-invoice with a Leitweg-ID.',
    'Beispieldaten ansehen': 'View sample data', 'Bereits gezahlte Abschläge': 'Partial payments already made', 'Bernstein': 'Amber', 'Betrag': 'Amount',
    'Bitte Name oder Firma angeben.': 'Please enter a name or company.', 'Bitte Name oder Firma des Kunden angeben.': 'Please enter the customer’s name or company.',
    'Bitte Steuernummer oder USt-IdNr. angeben.': 'Please enter a tax number or VAT ID.', 'Bitte Straße und Hausnummer angeben.': 'Please enter street and number.',
    'Bitte Straße und Hausnummer des Kunden angeben.': 'Please enter the customer’s street and number.', 'Bitte den Ort angeben.': 'Please enter the city.', 'Bitte den Ort des Kunden angeben.': 'Please enter the customer’s city.',
    'Bitte die Postleitzahl angeben.': 'Please enter the postcode.', 'Bitte die Postleitzahl des Kunden angeben.': 'Please enter the customer’s postcode.', 'Bitte wählen …': 'Please choose …',
    'Bitte das rot markierte Feld prüfen.': 'Please check the field marked in red.', 'Brutto (inkl. USt)': 'Gross (incl. VAT)', 'Danach ist': 'After that,',
    'Dann erscheinen Straßen in deiner Nähe zuerst. Danach fragt dein Browser einmal nach der Freigabe.': 'Streets near you will then appear first. Your browser will ask for permission once.',
    'Daten': 'Data', 'Daten löschen …': 'Delete data …', 'Datum wählen': 'Choose date', 'Dein Unternehmen': 'Your business', 'Details': 'Details', 'Differenzbesteuerung (§ 25a UStG)': 'Margin scheme (§ 25a UStG)',
    'Dokumentart': 'Document type', 'Dunkles Design': 'Dark theme', 'Dunkles Design einschalten': 'Switch to dark theme', 'Duplizieren': 'Duplicate', 'E-Mail': 'Email',
    'E-Rechnung (XML)': 'E-invoice (XML)', 'E-Rechnung (XML) herunterladen': 'Download e-invoice (XML)', 'E-Rechnung (XRechnung)': 'E-invoice (XRechnung)', 'E-Rechnung ins PDF einbetten (ZUGFeRD)': 'Embed e-invoice in the PDF (ZUGFeRD)',
    'EZB‑Kurs zum Rechnungsdatum, automatisch geladen.': 'ECB rate on the invoice date, loaded automatically.', 'Eigene Farbe wählen': 'Choose your own colour', 'Einheit': 'Unit', 'Einstellungen': 'Settings', 'Einstellungen öffnen': 'Open settings',
    'Einstellungen → Daten': 'Settings → Data', 'Eintragen': 'Add', 'Einzelunternehmen / Freiberufler': 'Sole trader / freelancer', 'Ende': 'End', 'Entfernen': 'Remove', 'Entwurf': 'Draft', 'Entwurf speichern': 'Save draft',
    'Er wird beim Suchen an den Adressdienst Photon (komoot, OpenStreetMap-Daten) gesendet, nicht gespeichert und nicht an andere weitergegeben.': 'When searching, it is sent to the address service Photon (komoot, OpenStreetMap data), not stored and not shared with anyone else.',
    'Euro (EUR)': 'Euro (EUR)', 'Export': 'Export', 'Exportieren': 'Export', 'Farbcode (Hex)': 'Colour code (hex)', 'Farbe': 'Colour', 'Farbton und Sättigung, mit den Pfeiltasten ändern': 'Hue and saturation, change with the arrow keys',
    'Firmendaten eintragen': 'Add your business details', 'Format': 'Format', 'Freiwillig und jederzeit widerrufbar unter': 'Voluntary and can be withdrawn at any time under', 'Fällig am': 'Due on', 'Für neue Rechnungen merken': 'Remember for new invoices',
    'Ganze Seite anzeigen': 'Show whole page', 'Gebaut von': 'Built by', 'Gefüllt': 'Filled', 'Genutzt wird nur ein auf ca. 1 km gerundeter Punkt.': 'Only a point rounded to about 1 km is used.', 'Gesamt': 'Total', 'Geschäftsführer': 'Managing directors',
    'Gespeicherte Kunden': 'Saved customers', 'Gespeicherter Kunde': 'Saved customer', 'GiroCode auf der Rechnung': 'GiroCode (payment QR) on the invoice', 'Grund der Steuerbefreiung': 'Reason for VAT exemption',
    'Hell': 'Light', 'Helles Design': 'Light theme', 'Helles Design einschalten': 'Switch to light theme', 'Helligkeit': 'Brightness', 'Hinweis auf Aufbewahrungspflicht': 'Note on retention obligation', 'Hochladen': 'Upload',
    'In Kundenliste speichern': 'Save to customer list', 'Info: Abschläge': 'Info: partial payments', 'Info: Daten': 'Info: data', 'Info: Export': 'Info: export', 'Info: Gesamtrabatt': 'Info: total discount', 'Info: Gespeicherter Kunde': 'Info: saved customer',
    'Info: Leistungsdatum': 'Info: service date', 'Info: Rechnungsnummern': 'Info: invoice numbers', 'Info: Steuer': 'Info: VAT', 'Info: Steuerbefreiung': 'Info: VAT exemption', 'Info: Unternehmen': 'Info: business', 'Info: Wechselkurs': 'Info: exchange rate',
    'Innergemeinschaftliche Lieferung (EU)': 'Intra-EU delivery', 'Kein Kunde': 'No customer', 'Keine Umsatzsteuer auf der Rechnung (§ 19 UStG).': 'No VAT on the invoice (§ 19 UStG).', 'Kleinunternehmer': 'Small business (no VAT)',
    'Kleinunternehmer: max. 25.000 € Umsatz im Vorjahr, 100.000 € im laufenden Jahr.': 'Small business: max. €25,000 turnover last year, €100,000 this year.', 'Kopfzeile': 'Header text', 'Kunde': 'Customer', 'Kunde bearbeiten': 'Edit customer', 'Kunde entfernen': 'Remove customer',
    'Käuferreferenz / Leitweg-ID': 'Buyer reference / Leitweg-ID', 'Königsblau': 'Royal blue', 'Land': 'Country', 'Leistung': 'Item', 'Leistung 1': 'Item 1', 'Leistung entfernen': 'Remove item', 'Leistung hinzufügen': 'Add item', 'Leistungen': 'Items', 'Leistungsdatum': 'Service date',
    'Liter': 'Litre', 'Logo': 'Logo', 'Löschen': 'Delete', 'Manuell hinzufügen': 'Add manually', 'Menge': 'Quantity', 'Monat': 'Month', 'Muss auf der Rechnung stehen.': 'Must appear on the invoice.', 'Nachlass bei schneller Zahlung.': 'Discount for early payment.',
    'Nahe Straßen zuerst. Einschalten gilt als Einwilligung.': 'Nearby streets first. Switching on counts as consent.', 'Name / Firma': 'Name / company', 'Netto': 'Net', 'Neu laden': 'Reload', 'Neue Rechnung': 'New invoice', 'Nicht jetzt': 'Not now',
    'Nicht verfügbar: keine IBAN eingetragen.': 'Not available: no IBAN entered.', 'Nicht verfügbar: zuerst den Wechselkurs laden.': 'Not available: load the exchange rate first.', 'Noch bearbeiten': 'Keep editing', 'Noch keine IBAN hinterlegt': 'No IBAN added yet',
    'Noch keine Kunden gespeichert. Speichere einen Kunden direkt in der Rechnung.': 'No customers saved yet. Save a customer directly in the invoice.', 'Noch keine Sicherung heruntergeladen.': 'No backup downloaded yet.', 'Nächste Nummer:': 'Next number:', 'Ort': 'City',
    'PDF exportieren': 'Export PDF', 'PDF mit eingebetteter E‑Rechnung. Ab 2027/28 Pflicht für Firmenkunden.': 'PDF with embedded e-invoice. Mandatory for business customers in Germany from 2027/28.',
    'PDF/A mit eingebetteter E-Rechnung (ZUGFeRD) zum Versenden, Ausdrucken und Archivieren.': 'PDF/A with embedded e-invoice (ZUGFeRD) for sending, printing and archiving.', 'PLZ': 'Postcode', 'Pausch.': 'Flat', 'Petrol': 'Petrol',
    'Pflicht bei Bau- und Grundstücksleistungen an Privatkunden (§ 14b UStG).': 'Required for construction and property services to private customers (§ 14b UStG).', 'Pflichtangabe: wann geliefert oder geleistet wurde.': 'Required: when goods were delivered or work was done.',
    'Preis fehlt.': 'Price missing.', 'Preis pro Einheit': 'Price per unit', 'Preise eingeben als': 'Enter prices as',
    'QR-Code, den dein Kunde mit der Banking-App scannt. Betrag, IBAN und Verwendungszweck sind dann ausgefüllt.': 'A QR code your customer scans with their banking app. Amount, IBAN and reference are filled in automatically.',
    'Quellcode auf GitHub': 'Source code on GitHub', 'Rabatt': 'Discount', 'Rabatt als Betrag oder Prozent': 'Discount as amount or percent', 'Rabatt als Prozent oder Betrag': 'Discount as percent or amount', 'Rabatt auf Gesamtbetrag': 'Discount on total',
    'Rabatt auf den Gesamtbetrag': 'Discount on the total', 'Rabatt auf diese Leistung': 'Discount on this item', 'Rabatt entfernen': 'Remove discount', 'Rabatt hinzufügen': 'Add discount', 'Rechnung': 'Invoice', 'Rechnung abschließen?': 'Finalise invoice?',
    'Rechnung bearbeiten': 'Edit invoice', 'Rechnungen': 'Invoices', 'Rechnungen anzeigen': 'Show invoices', 'Rechnungsbetrag': 'Invoice total', 'Rechnungsdesign': 'Invoice design', 'Rechnungsdetails': 'Invoice details', 'Rechnungsnummer': 'Invoice number',
    'Rechnungsnummern': 'Invoice numbers', 'Rechtsform': 'Legal form', 'Rechtsform & Handelsregister': 'Legal form & commercial register', 'Rechtsgrundlage: deine Einwilligung (Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG).': 'Legal basis: your consent (Art. 6(1)(a) GDPR, § 25(1) TDDDG).',
    'Registergericht': 'Register court', 'Registernummer': 'Register number', 'Reverse-Charge (§ 13b UStG)': 'Reverse charge (§ 13b UStG)', 'Schließen': 'Close', 'Schlussrechnung': 'Final invoice', 'Schritte': 'Steps',
    'Sendet nur den Adresstext an OpenStreetMap-Dienste.': 'Only sends the address text to OpenStreetMap services.', 'Sicherung einspielen': 'Restore backup', 'Sicherung herunterladen': 'Download backup', 'Skonto anbieten': 'Offer early-payment discount', 'Skonto in %': 'Early-payment discount in %',
    'Sofort': 'Immediately', 'Sonstige': 'Other', 'Standard': 'Standard', 'Standort freigeben': 'Share location', 'Standort für Adressvorschläge': 'Location for address suggestions', 'Standort für Adressvorschläge nutzen?': 'Use location for address suggestions?',
    'Std.': 'hrs', 'Steht auf jeder Rechnung. E‑Rechnung braucht E‑Mail und Telefon.': 'Shown on every invoice. E-invoices need email and phone.', 'Steht nach dem Zahlungshinweis, z. B. Dank und Grußformel.': 'Appears after the payment note, e.g. thanks and closing.', 'Steht vor den Leistungen.': 'Appears before the items.',
    'Stellen': 'Digits', 'Steuer': 'VAT', 'Steuerfrei (§ 4 UStG)': 'VAT exempt (§ 4 UStG)', 'Steuernummer': 'Tax number', 'Stk.': 'pcs', 'Stornieren': 'Cancel invoice', 'Stornobetrag': 'Cancellation total', 'Stornoentwurf': 'Cancellation draft', 'Stornorechnung zu': 'Cancellation of', 'Storniert durch': 'Cancelled by', 'Storniert Rechnung Nr.': 'Cancels invoice no.', 'Stornorechnung / Korrektur': 'Cancellation / correction',
    'Straße und Hausnummer': 'Street and number', 'Tabellenkopf': 'Table header', 'Tag': 'Day', 'Tannengrün': 'Forest green', 'Telefon': 'Phone', 'Texte': 'Texts', 'Titel': 'Title', 'Titel fehlt.': 'Title missing.', 'Trag zuerst deine Firmendaten ein': 'Add your business details first',
    'Treffer in meiner Nähe zuerst': 'Results near me first', 'USt-IdNr.': 'VAT ID', 'USt-IdNr. des Kunden': 'Customer’s VAT ID', 'Umsatzsteuer': 'VAT', 'Vergrößern': 'Zoom in', 'Vergrößern (Strg/⌘ + Mausrad)': 'Zoom in (Ctrl/⌘ + scroll)', 'Verkleinern': 'Zoom out',
    'Verkleinern (Strg/⌘ + Mausrad)': 'Zoom out (Ctrl/⌘ + scroll)', 'Violett': 'Violet', 'Vollständig': 'Complete', 'Vor- und Nachname, mehrere mit Komma': 'First and last name, separate several with commas', 'Vorschau': 'Preview', 'Vorschau der Rechnung': 'Invoice preview',
    'Weinrot': 'Wine red', 'Weiter': 'Next', 'Weitere Angaben': 'More details', 'Werden samt enthaltener Umsatzsteuer abgezogen.': 'Deducted including the VAT they contain.', 'Wie Rechnungsdatum': 'Same as invoice date', 'Wird anteilig auf die Steuersätze verteilt.': 'Split proportionally across the VAT rates.',
    'Wird automatisch gespeichert.': 'Saved automatically.', 'Wird automatisch hochgezählt.': 'Counts up automatically.', 'Währung': 'Currency', 'XML-Datei nach EN 16931 für Behörden und Rechnungsportale.': 'XML file under EN 16931 for authorities and invoice portals.',
    'Zahlung': 'Payment', 'Zahlung & Texte': 'Payment & texts', 'Zahlung innerhalb von … Tagen': 'Payment within … days', 'Zahlungsfrist': 'Payment terms', 'Zeitraum': 'Period', 'Zoom der Vorschau': 'Preview zoom', 'Zurück': 'Back', 'Zusätzliche Beschreibung': 'Additional description',
    'e. K. (eingetragener Kaufmann)': 'e. K. (registered merchant)', 'e. V. (Verein)': 'e. V. (association)',
    'festgeschrieben und kann nicht mehr geändert oder gelöscht werden. PDF und E-Rechnung werden dabei als Original in diesem Browser abgelegt. Korrekturen laufen über eine Stornorechnung.': 'is locked and can no longer be changed or deleted. The PDF and e-invoice are stored as originals in this browser. Corrections are made with a cancellation invoice.',
    'nur für die E-Rechnung nötig': 'only needed for e-invoices', 'nötig bei Reverse-Charge und EU-Lieferungen': 'needed for reverse charge and EU deliveries', 'optional': 'optional', 'vom': 'dated',
    'z. B. Amtsgericht Charlottenburg': 'e.g. Amtsgericht Charlottenburg', 'z. B. Hauptstraße 5': 'e.g. 5 High Street', 'z. B. Musterstraße 12': 'e.g. 12 Sample Street', 'z. B. Steuerfreie Heilbehandlung nach § 4 Nr. 14 UStG': 'e.g. VAT-exempt medical treatment under § 4 No. 14 UStG',
    'z. B. Webdesign Startseite': 'e.g. Website homepage design', '{JJJJ} Jahr, {MM} Monat, {NR} laufende Nummer.': '{JJJJ} year, {MM} month, {NR} running number.',
    '· Alle Daten bleiben lokal in deinem Browser.': '· All data stays in your browser.',
    'Impressum': 'Imprint', 'Datenschutz': 'Privacy', 'Nutzungsbedingungen': 'Terms', 'Kontakt': 'Contact',
    'Die App fragt nur diese Dienste ab: den getippten Adresstext bei Photon (komoot) für Adressvorschläge, die PLZ bei der OpenPLZ API für den Ort und bei Fremdwährung Währung und Datum bei Frankfurter (EZB-Kurse). Deinen Standort, auf ca. 1 km gerundet, nur wenn du ihn freigibst.': 'The app only contacts these services: Photon (komoot) with the typed address text for address suggestions, OpenPLZ API with the postcode for the city, and for foreign currencies Frankfurter (ECB rates) with currency and date. Your location, rounded to about 1 km, only if you allow it.',
    'Ändern': 'Change', 'Änderungen gelten für alle offenen Rechnungen.': 'Changes apply to all open invoices.', 'Öffentlicher Auftraggeber': 'Public-sector customer', 'Übernehmen': 'Apply', '＋ Neuer Kunde': '＋ New customer', 'Öffnen': 'Open', 'Rückgängig': 'Undo',
    'Achtung: Das gespeicherte Original stimmt nicht mehr mit seiner Prüfsumme überein.': 'Warning: the stored original no longer matches its checksum.', 'Aus der Kundenliste entfernt': 'Removed from customer list',
    'Ausfuhrlieferungen gehen nur an Kunden außerhalb der EU.': 'Export deliveries only go to customers outside the EU.', 'Bitte ein Bild im Format PNG, JPG, SVG oder WebP wählen.': 'Please choose a PNG, JPG, SVG or WebP image.',
    'Bitte zuerst den Namen des Kunden eingeben.': 'Please enter the customer’s name first.', 'Das Bild ist größer als 5 MB.': 'The image is larger than 5 MB.', 'Das Bild konnte nicht gelesen werden.': 'The image could not be read.',
    'Das Dokument konnte nicht erstellt werden. Die Rechnung bleibt ein Entwurf. Bitte erneut versuchen.': 'The document could not be created. The invoice stays a draft. Please try again.', 'Das PDF konnte nicht erstellt werden. Bitte die Seite neu laden und erneut versuchen.': 'The PDF could not be created. Please reload the page and try again.',
    'Dein Browser stellt keinen Standort bereit.': 'Your browser does not provide a location.', 'Die Sicherung konnte nicht erstellt werden.': 'The backup could not be created.', 'E-Rechnung (XRechnung 3.0) heruntergeladen': 'E-invoice (XRechnung 3.0) downloaded',
    'Innergemeinschaftliche Lieferungen gehen nur an Kunden in einem anderen EU-Land.': 'Intra-EU deliveries only go to customers in another EU country.', 'Kopfzeile, Anmerkungen und Preisart werden für neue Rechnungen übernommen': 'Header text, notes and price type will be used for new invoices',
    'Leistung entfernt': 'Item removed', 'Logo übernommen': 'Logo applied', 'Rechnung gelöscht': 'Invoice deleted', 'Standort im Browser nicht freigegeben. Die Vorschläge funktionieren trotzdem.': 'Location not shared in the browser. Suggestions still work.',
    'Standort wird nicht mehr genutzt': 'Location is no longer used', 'Straßen in deiner Nähe erscheinen jetzt zuerst': 'Streets near you now appear first',
    // Gast-Onboarding (Willkommen, Firma, Steuer, Fertig), Startseite „Erste Schritte“, Profil
    'Deine Firma': 'Your business', 'Deine Steuer': 'Your tax details', 'Deine erste Rechnung': 'Your first invoice', 'Ohne Konto. Deine Daten bleiben in diesem Browser.': 'No account. Your data stays in this browser.',
    'Steht oben auf jeder Rechnung.': 'Shown at the top of every invoice.', 'So steht es auf deiner Rechnung': 'How it looks on your invoice', 'PLZ Ort': 'Postcode City', 'Name oder Firma · Straße und Hausnummer · PLZ Ort': 'Name or company · Street and number · Postcode City',
    'Pflicht auf jeder Rechnung.': 'Required on every invoice.', 'Umsatzsteuer auf deinen Rechnungen': 'VAT on your invoices', 'Mit Umsatzsteuer': 'With VAT', 'Rechnungen mit 19 % oder 7 %.': 'Invoices with 19\u00a0% or 7\u00a0% VAT.',
    'Ohne Umsatzsteuer, nach § 19 UStG.': 'No VAT, under § 19 UStG.', 'Info: Kleinunternehmer': 'Info: small business', 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.': 'No VAT is charged under § 19 UStG.', 'Speichern': 'Save',
    'Alles bereit.': 'All set.', 'Deine Firma steht jetzt auf jeder Rechnung.': 'Your business now appears on every invoice.', 'Erst umsehen': 'Look around first',
    'Erste Schritte': 'Getting started', 'Firma eintragen': 'Add your business', 'Als PDF speichern': 'Save as PDF', 'Noch ein Schritt bis zur ersten Rechnung.': 'One more step to your first invoice.',
    'Konto': 'Account', 'Konto: anmelden oder registrieren': 'Account: sign in or sign up', 'Dein Konto': 'Your account', 'Mit einem kostenlosen Konto sind deine Rechnungen auf jedem Gerät da.': 'With a free account, your invoices are on every device.',
    'Konto erstellen': 'Create account', 'Ohne Konto bleiben deine Daten in diesem Browser.': 'Without an account, your data stays in this browser.', 'Konten kommen bald.': 'Accounts are coming soon.', 'Benachrichtigen lassen': 'Get notified',
    'Nur in diesem Browser': 'Only in this browser', 'keine USt (Kleinunternehmer)': 'no VAT (small business)', 'Als Kleinunternehmer wird keine Umsatzsteuer ausgewiesen': 'As a small business you charge no VAT',
    // Ältere Lücken (Startseite, Entwurf-Frage, Texte im Editor)
    'Diesen Monat': 'This month', 'Dieses Jahr': 'This year', 'Entwurf behalten?': 'Keep draft?', 'Entwurf behalten': 'Keep draft', 'Verwerfen': 'Discard', 'Text vor den Leistungen': 'Text before the items', 'Text am Ende': 'Closing text',
    // Länder
    'Albanien': 'Albania', 'Australien': 'Australia', 'Belgien': 'Belgium', 'Bosnien und Herzegowina': 'Bosnia and Herzegovina', 'Bulgarien': 'Bulgaria', 'China': 'China', 'Deutschland': 'Germany', 'Dänemark': 'Denmark', 'Estland': 'Estonia', 'Finnland': 'Finland',
    'Frankreich': 'France', 'Griechenland': 'Greece', 'Indien': 'India', 'Irland': 'Ireland', 'Island': 'Iceland', 'Italien': 'Italy', 'Japan': 'Japan', 'Kanada': 'Canada', 'Kroatien': 'Croatia', 'Lettland': 'Latvia', 'Liechtenstein': 'Liechtenstein', 'Litauen': 'Lithuania',
    'Luxemburg': 'Luxembourg', 'Malta': 'Malta', 'Marokko': 'Morocco', 'Niederlande': 'Netherlands', 'Nordmazedonien': 'North Macedonia', 'Norwegen': 'Norway', 'Polen': 'Poland', 'Portugal': 'Portugal', 'Rumänien': 'Romania', 'Schweden': 'Sweden', 'Schweiz': 'Switzerland',
    'Serbien': 'Serbia', 'Slowakei': 'Slovakia', 'Slowenien': 'Slovenia', 'Spanien': 'Spain', 'Tschechien': 'Czechia', 'Türkei': 'Türkiye', 'Ukraine': 'Ukraine', 'Ungarn': 'Hungary', 'Vereinigte Arabische Emirate': 'United Arab Emirates', 'Vereinigte Staaten': 'United States',
    'Vereinigtes Königreich': 'United Kingdom', 'Zypern': 'Cyprus', 'Österreich': 'Austria',
  };
  const P = [
    [/^Letzte Sicherung: (.+)$/, 'Last backup: $1'],
    [/^Stornorechnung (.+) angelegt$/, 'Cancellation invoice $1 created'],
    [/^Gelöscht werden Entwürfe und Kunden\. (\d+) abgeschlossene Rechnungen? (bleibt|bleiben) erhalten \(Aufbewahrungspflicht\)\.$/, (m, n) => `Drafts and customers will be deleted. ${n} finalised ${n === '1' ? 'invoice is' : 'invoices are'} kept (retention duty).`],
    [/^Diesen Monat hast du (\d+) Rechnungen? erstellt\.$/, (m, n) => `This month you have created ${n} ${n === '1' ? 'invoice' : 'invoices'}.`],
    [/^(\d+) in Fremdwährung, nicht summiert$/, '$1 in foreign currency, not included'],
    [/^Schritt (\d) von 3: (.+)$/, (m, n, x) => `Step ${n} of 3: ${D[x] || x}`],
    [/^Schritt (\d+) von (\d+)$/, 'Step $1 of $2'],
    [/^(\d+) von (\d+)$/, '$1 of $2'], [/^(\d+) von (\d+) erledigt$/, '$1 of $2 done'],
    [/^Noch (\d+) Schritte bis zur ersten Rechnung\.$/, '$1 more steps to your first invoice.'],
    [/^(.+), erledigt$/, (m, a) => `${D[a] || a}, done`],
    [/^Steuernummer: (.+)$/, 'Tax number: $1'], [/^USt-IdNr\.: (.+)$/, 'VAT ID: $1'],
    [/^(\d+) (Rechnung|Rechnungen)$/, (m, n) => `${n} ${n === '1' ? 'invoice' : 'invoices'}`],
    [/^(.+) angelegt$/, '$1 created'],
    [/^Entwurf · gespeichert um (.+)$/, 'Draft · saved at $1'],
    [/^(\d+) Angaben fehlen oder sind ungültig\. Sie sind rot markiert\.$/, '$1 details are missing or invalid. They are marked in red.'],
    [/^(\d+) Angaben fehlen oder sind ungültig$/, '$1 details are missing or invalid'],
    [/^Bitte die (\d+) rot markierten Felder prüfen\.$/, 'Please check the $1 fields marked in red.'],
    [/^Fällig am (.+)\.$/, 'Due on $1.'],
    [/^(\d+) %, ganze Seite anzeigen$/, '$1 %, show whole page'],
    [/^(.+) als Entwurf gespeichert$/, '$1 saved as draft'],
    [/^(.+) duplizieren$/, 'Duplicate $1'], [/^(.+) löschen$/, 'Delete $1'], [/^(.+) bearbeiten$/, 'Edit $1'], [/^(.+) entfernen$/, 'Remove $1'],
    [/^Kurs: 1 EUR = (.+)$/, 'Rate: 1 EUR = $1'],
    [/^Eine Angabe fehlt oder ist ungültig: (.+)$/, (m, a) => 'One detail is missing or invalid: ' + (D[a] || a)],
    [/^„(.+)“ entfernt$/, '“$1” removed'], [/^„(.+)“ in der Kundenliste gespeichert$/, '“$1” saved to customer list'],
    [/^Sicherung mit (\d+) Rechnungen und (\d+) Originalen heruntergeladen$/, 'Backup with $1 invoices and $2 originals downloaded'],
    [/^(.+)\. Du findest es in deinen Downloads\.$/, (m, a) => (D[a] || a) + '. You’ll find it in your downloads.'],
  ];
  const tr = (s) => {
    const t = s.replace(/\s+/g, ' ').trim();
    if (!t) return null;
    if (D[t]) return D[t];
    for (const [re, rep] of P) if (re.test(t)) return t.replace(re, rep);
    return null;
  };
  const skip = (el) => !el || el.closest('#preview, script, style, svg, [data-no-i18n]');
  const ATTRS = ['placeholder', 'aria-label', 'title', 'data-tip', 'aria-valuetext'];
  // Links auf deutsche Seiten, die die App selbst setzt (z. B. Warteliste im Profil, profil.js)
  const HREF = { '/de/warteliste/': '/waitlist/' };
  const doText = (n) => {
    if (skip(n.parentElement)) return;
    const v = n.nodeValue; const out = tr(v);
    if (out && out !== v.trim()) { const lead = v.match(/^\s*/)[0]; const tail = v.match(/\s*$/)[0]; n.nodeValue = lead + out + tail; }
  };
  const doEl = (el) => {
    if (skip(el)) return;
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const out = tr(v); if (out && out !== v) el.setAttribute(a, out); } }
    if (el.tagName === 'A') { const h = el.getAttribute('href'); const en = el.dataset.enHref || HREF[h]; if (en && en !== h) el.setAttribute('href', en); }
  };
  const walk = (root) => {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1) return;
    doEl(root);
    root.querySelectorAll('*').forEach(doEl);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) doText(n);
  };
  let busy = false;
  const mo = new MutationObserver((list) => {
    if (busy) return; busy = true;
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doEl(m.target);
      else m.addedNodes.forEach(walk);
    }
    mo.takeRecords(); busy = false;
  });
  const start = () => {
    document.title = 'Saldwell · Free invoice generator';
    document.querySelectorAll('a[data-en-href]').forEach((a) => { a.href = a.dataset.enHref; });
    walk(document.body);
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
