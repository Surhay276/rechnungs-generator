// Muster-Verfahrensdokumentation nach GoBD (BMF-Schreiben vom 28.11.2019, zuletzt geändert am 14.07.2025, Rz. 151 ff.).
// Erzeugt ein vollständiges, statisches HTML-Dokument (kein Skript, keine externen Ressourcen, Stil im <style>-Block).
// Alle eingesetzten Werte laufen durch escapeHtml. Sprachen: de, en, tr (unbekannt → de).
// Die Texte beschreiben nur, was Saldwell tatsächlich tut. Keine Zertifizierung, kein Testat.

/** Version der Mustervorlage (bei inhaltlichen Änderungen erhöhen). */
export const MUSTER_VERSION = '1.0';

const SPRACHEN = ['de', 'en', 'tr'];
const spracheVon = (lang) => (SPRACHEN.includes(lang) ? lang : 'de');

/** HTML-Escaping für Text und Attributwerte. */
export function escapeHtml(wert) {
  return String(wert ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const DATEINAMEN = { de: 'verfahrensdokumentation.html', en: 'procedural-documentation.html', tr: 'usul-belgesi.html' };

/** Dateiname für den Download je Sprache. */
export function verfahrensdokuDateiname(lang) {
  return DATEINAMEN[spracheVon(lang)];
}

const PLATZHALTER = { de: '[bitte ergänzen]', en: '[please complete]', tr: '[lütfen doldurun]' };
const LOCALE = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' };
const LAENDER = {
  de: { DE: 'Deutschland', AT: 'Österreich', CH: 'Schweiz', TR: 'Türkei' },
  en: { DE: 'Germany', AT: 'Austria', CH: 'Switzerland', TR: 'Türkiye' },
  tr: { DE: 'Almanya', AT: 'Avusturya', CH: 'İsviçre', TR: 'Türkiye' },
};

function datumText(stand, l) {
  const d = stand instanceof Date && !Number.isNaN(stand.getTime()) ? stand : new Date();
  return new Intl.DateTimeFormat(LOCALE[l], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' }).format(d);
}

const leer = (v) => String(v ?? '').trim() === '';

/** Firmendaten mit Platzhaltern für fehlende Felder (noch nicht escaped). */
function firmaFelder(firma, l) {
  const ph = PLATZHALTER[l];
  const f = firma ?? {};
  const wert = (v) => (leer(v) ? ph : String(v).trim());
  const land = leer(f.land) ? ph : (LAENDER[l][String(f.land).trim().toUpperCase()] ?? String(f.land).trim());
  const ortZeile = leer(f.plz) && leer(f.ort) ? ph : [f.plz, f.ort].filter((x) => !leer(x)).map((x) => String(x).trim()).join(' ');
  return {
    name: wert(f.name),
    strasse: wert(f.strasse),
    ortZeile,
    land,
    ustId: wert(f.ustId),
    steuernummer: wert(f.steuernummer),
  };
}

// Bausteine: ['p', text] | ['ul', [text]] | ['ol', [text]] | ['luecke', [frage]] | ['tab', [kopf], [[zelle]]]

/* ---------- Deutsch ---------- */
function inhaltDe({ f, stand, schutzAktiv, ph }) {
  return {
    titel: 'Verfahrensdokumentation',
    untertitel: 'Erstellung, Festschreibung und Aufbewahrung von Ausgangsrechnungen mit Saldwell',
    hinweisTitel: 'Wichtiger Hinweis',
    hinweis: [
      'Dies ist ein Muster. Es ist keine Steuerberatung und keine Rechtsberatung.',
      'Passe das Muster an deine tatsächlichen Abläufe an und lass es von deiner Steuerberaterin oder deinem Steuerberater prüfen, bevor du es verwendest.',
      'Gelb markierte Felder musst du selbst ausfüllen. Die Beschreibung von Saldwell gibt den Stand vom ' + stand + ' wieder. Ändern sich deine Abläufe oder das System, aktualisiere die Dokumentation.',
      'Saldwell ist nicht zertifiziert und hat kein Testat (etwa nach IDW PS 880). Die Ordnungsmäßigkeit ergibt sich immer aus dem gesamten Verfahren im Unternehmen, nicht aus der Software allein.',
    ],
    versionZeile: 'Mustervorlage Saldwell, Version ' + MUSTER_VERSION + '. Stand: ' + stand + '.',
    firmaTitel: 'Unternehmen',
    firmaZeilen: [
      ['Name', f.name], ['Straße', f.strasse], ['PLZ und Ort', f.ortZeile], ['Land', f.land],
      ['USt-IdNr.', f.ustId], ['Steuernummer', f.steuernummer],
    ],
    lueckeLabel: 'Bitte ergänzen',
    abschnitte: [
      { titel: 'Allgemeine Beschreibung', teile: [
        { titel: 'Zweck', bloecke: [
          ['p', 'Diese Verfahrensdokumentation beschreibt, wie das Unternehmen ' + f.name + ' Ausgangsrechnungen mit der Software Saldwell erstellt, abschließt, aufbewahrt und für eine Außenprüfung bereitstellt.'],
          ['p', 'Sie folgt der Gliederung der GoBD (BMF-Schreiben vom 28.11.2019, zuletzt geändert am 14.07.2025, Rz. 151 ff.): allgemeine Beschreibung, Anwenderdokumentation, technische Systemdokumentation und Betriebsdokumentation. Ergänzt wird sie um das interne Kontrollsystem (Rz. 100 ff.).'],
        ] },
        { titel: 'Geltungsbereich', bloecke: [
          ['p', 'Die Dokumentation gilt für Ausgangsrechnungen, die das Unternehmen im Saldwell-Konto erstellt und abschließt.'],
          ['p', 'Sie gilt nicht für Eingangsrechnungen, die Finanzbuchhaltung, Kassenaufzeichnungen und für Rechnungen, die nur in der Gratis-App ohne Konto erstellt und lokal im Browser gespeichert werden. Diese Bereiche beschreibt das Unternehmen gesondert.'],
        ] },
        { titel: 'Rechtsgrundlagen', bloecke: [
          ['ul', [
            '§§ 145 bis 147 AO: Ordnungsvorschriften für Buchführung und Aufzeichnungen, Aufbewahrung, Datenzugriff.',
            '§ 14 und § 14a UStG: Pflichtangaben in Rechnungen, elektronische Rechnung.',
            '§ 14b UStG: Aufbewahrung von Rechnungen.',
            '§§ 238, 257 HGB, soweit das Unternehmen buchführungspflichtig ist.',
            'GoBD: BMF-Schreiben vom 28.11.2019, geändert am 11.03.2024 und am 14.07.2025 (E-Rechnung).',
          ]],
        ] },
        { titel: 'Organisation und Verantwortliche', bloecke: [
          ['luecke', [
            'Verantwortlich für die Rechnungsstellung (Name, Funktion):',
            'Vertretung bei Abwesenheit:',
            'Verantwortlich für diese Dokumentation und ihre Aktualisierung:',
            'Steuerberatung (Kanzlei, Ansprechperson):',
          ]],
        ] },
        { titel: 'Überblick über den Ablauf', bloecke: [
          ['ol', [
            'Erfassung der Rechnung im Editor (Entwurf).',
            'Maschinelle Prüfung der Pflichtangaben.',
            'Abschluss: Festschreibung mit Prüfsumme und endgültiger Rechnungsnummer.',
            'Erzeugung von PDF und E-Rechnung, Ablage als unveränderte Originale.',
            'Versand an den Kunden.',
            'Aufbewahrung für die gesetzliche Frist.',
            'Bereitstellung für die Außenprüfung (Einsicht und Export).',
          ]],
        ] },
      ] },
      { titel: 'Anwenderdokumentation', teile: [
        { titel: 'Erfassung', bloecke: [
          ['p', 'Rechnungen werden im Editor von Saldwell erfasst: Kunde, Leistungen mit Menge, Einheit und Einzelpreis, Steuersatz, Leistungsdatum oder Leistungszeitraum, Zahlungsbedingungen. Die eigenen Firmendaten stammen aus den Einstellungen.'],
          ['p', 'Saldwell rechnet Beträge in ganzen Cent sowie Mengen und Preise mit festen Nachkommastellen, nicht mit Gleitkommazahlen. Solange eine Rechnung ein Entwurf ist, kann sie geändert oder gelöscht werden. Ein Entwurf ist keine ausgestellte Rechnung.'],
        ] },
        { titel: 'Prüfung der Pflichtangaben', bloecke: [
          ['p', 'Vor dem Export prüft Saldwell die erfassten Angaben auf Vollständigkeit und Form nach § 14 Abs. 4 UStG. Fehlende oder ungültige Pflichtangaben verhindern den Export, auffällige Eingaben erscheinen als Hinweis. Geprüft werden unter anderem:'],
          ['ul', [
            'Name und Anschrift des leistenden Unternehmens und des Leistungsempfängers.',
            'Steuernummer oder Umsatzsteuer-Identifikationsnummer.',
            'Ausstellungsdatum und Rechnungsnummer.',
            'Menge und Art der Leistung, Zeitpunkt oder Zeitraum der Leistung.',
            'Entgelt nach Steuersätzen, Steuersatz und Steuerbetrag oder Hinweis auf eine Steuerbefreiung, zum Beispiel Kleinunternehmerregelung oder Steuerschuldnerschaft des Leistungsempfängers.',
          ]],
          ['p', 'Die maschinelle Prüfung ersetzt keine fachliche Kontrolle. Ob Leistung, Preis und Steuersatz inhaltlich richtig sind, verantwortet das Unternehmen.'],
        ] },
        { titel: 'Abschluss und Festschreibung', bloecke: [
          ['p', 'Mit dem Abschluss wird eine Rechnung ausgestellt. Dabei geschieht Folgendes:'],
          ['ul', [
            'Der Status wechselt von Entwurf auf abgeschlossen. Bearbeiten und Löschen sind ab dann in der App gesperrt.',
            'Firmendaten, Kleinunternehmer-Status und Gestaltung werden mit der Rechnung eingefroren. Spätere Änderungen in den Einstellungen gelten nur für neue Rechnungen.',
            'Die Rechnungsdaten werden als Original gespeichert und mit einer SHA-256-Prüfsumme versehen.',
            'Die Rechnungsnummer wird endgültig vergeben. Dieselbe Nummer kann im Unternehmen kein zweites Mal vergeben werden.',
            'Der Vorgang wird im Änderungsprotokoll eingetragen.',
          ]],
        ] },
        { titel: 'Originale: PDF und E-Rechnung', bloecke: [
          ['p', 'PDF und E-Rechnung (XRechnung als XML oder ZUGFeRD als PDF/A-3 mit eingebetteter XML) werden einmal erzeugt und als Original mit SHA-256-Prüfsumme abgelegt. Spätere Downloads liefern genau diese Bytes und keine Neuberechnung. Ein abgelegtes Original kann nicht durch eine abweichende Datei ersetzt werden.'],
          ['p', 'Bei einer E-Rechnung ist der strukturierte Teil (XML) das maßgebliche Original und wird unverändert aufbewahrt.'],
        ] },
        { titel: 'Versand', bloecke: [
          ['luecke', [
            'Wie werden Rechnungen versendet (E-Mail, Portal, Post)?',
            'Wer versendet sie, und wie wird der Versand nachgewiesen?',
          ]],
        ] },
        { titel: 'Korrektur und Stornorechnung', bloecke: [
          ['p', 'Eine abgeschlossene Rechnung wird nicht geändert. Ist sie fehlerhaft, erstellt das Unternehmen eine Stornorechnung mit eigener, neuer Rechnungsnummer. Sie verweist auf Nummer und Datum der ursprünglichen Rechnung und übernimmt deren Positionen. Für eine Teilkorrektur lassen sich die Positionen im Entwurf der Stornorechnung anpassen.'],
          ['p', 'Danach wird bei Bedarf eine neue, korrigierte Rechnung mit neuer Nummer erstellt. Ursprüngliche Rechnung, Stornorechnung und neue Rechnung bleiben gemeinsam archiviert.'],
        ] },
        { titel: 'Nummernkreis', bloecke: [
          ['p', 'Rechnungsnummern folgen einem einstellbaren Muster (zum Beispiel RE-2026-0001) und laufen je Serie fortlaufend. Saldwell schlägt die nächste Nummer vor. Beim Abschluss wird die Nummer im Nummernkreis gebucht; übersprungene Nummern erkennt das System als Lücke.'],
          ['p', 'Lücken werden im Archiv angezeigt. Das Unternehmen begründet jede Lücke dort. Die Begründung wird einmal gespeichert, kann nicht überschrieben werden und wird im Änderungsprotokoll eingetragen.'],
          ['luecke', ['Eigene Regeln für Nummernkreise (Muster, Serien, Umgang mit Lücken):']],
        ] },
        { titel: 'Eigene Abläufe im Unternehmen', bloecke: [
          ['luecke', [
            'Wer erstellt Rechnungen, und wer gibt sie frei (zum Beispiel Vier-Augen-Prinzip)?',
            'Wie gehen Papierbelege ein, und wie werden sie digitalisiert (ersetzendes Scannen, Verfahrensanweisung)?',
            'Wie werden Eingangsrechnungen und E-Rechnungen empfangen, geprüft und aufbewahrt?',
            'Wie gelangen die Rechnungsdaten in die Buchhaltung (Programm, Steuerberatung, Rhythmus)?',
          ]],
        ] },
      ] },
      { titel: 'Technische Systemdokumentation', teile: [
        { titel: 'Systemüberblick', bloecke: [
          ['p', 'Saldwell besteht aus einer Anwendung im Browser und einem Server (Node.js, Fastify). Der Server speichert die Daten in einer MySQL-Datenbank. Jede Abfrage ist auf das jeweilige Unternehmen beschränkt. Die Anmeldung erfolgt mit E-Mail-Adresse und Passwort; Passwörter werden nur als scrypt-Hash gespeichert.'],
        ] },
        { titel: 'Festschreibung im Detail', bloecke: [
          ['ul', [
            'Prüfsumme: SHA-256 über die UTF-8-Bytes der Rechnungsdaten in kanonischer JSON-Form (Schlüssel sortiert, ohne Leerzeichen).',
            'Die Prüfsumme und die endgültige Nummer werden bei der Rechnung gespeichert, die Daten zusätzlich als Original vom Typ JSON.',
            'Ein eindeutiger Schlüssel aus Unternehmen und Rechnungsnummer verhindert doppelte Nummern.',
            'Rechnungen, die vor Einführung dieser Festschreibung abgeschlossen wurden, werden bei der nächsten Prüfung nachträglich festgeschrieben. Der Zeitpunkt steht im Änderungsprotokoll.',
          ]],
        ] },
        { titel: 'Ablage der Originale', bloecke: [
          ['p', 'Originale werden nur neu angelegt, nie überschrieben: je Rechnung höchstens ein JSON, ein PDF und ein XML. Beim Ablegen wird die Prüfsumme gegen die gelieferten Bytes geprüft und das Format grob kontrolliert. Originale lassen sich nur zu abgeschlossenen Rechnungen ablegen.'],
        ] },
        { titel: 'Änderungsprotokoll als Hash-Kette', bloecke: [
          ['p', 'Jeder Protokolleintrag enthält eine laufende Nummer, den Zeitpunkt (UTC, Millisekunden), den Benutzer, die Aktion, die betroffene Rechnung, Details und die Prüfsumme des vorherigen Eintrags. Aus diesen Feldern wird die Prüfsumme (SHA-256) des Eintrags gebildet.'],
          ['p', 'Wird ein Eintrag nachträglich verändert, entfernt oder eingefügt, passt die Kette nicht mehr, und die Prüfung meldet den Fehler. Die Hash-Kette macht Veränderungen erkennbar; sie allein verhindert sie nicht. Protokolliert werden unter anderem: Festschreibung, Lücke im Nummernkreis, Begründung einer Lücke, Ablage eines Originals.'],
        ] },
        { titel: 'Integritätsprüfung', bloecke: [
          ['p', 'Im Archiv kann jederzeit eine Prüfung gestartet werden. Sie rechnet für jedes Original die Prüfsumme nach, vergleicht das JSON-Original mit den gespeicherten Rechnungsdaten, prüft, dass jede Rechnung weiterhin abgeschlossen ist, und rechnet die Hash-Kette nach. Abweichungen werden einzeln gemeldet.'],
        ] },
        { titel: 'Schutz vor Änderungen', bloecke: schutzAktiv ? [
          ['p', 'Die App ändert festgeschriebene Rechnungen, Originale und Protokolleinträge nicht.'],
          ['p', 'Zusätzlich ist eine Sperre in der Datenbank (Trigger) eingerichtet: Sie weist Änderungen an festgeschriebenen Rechnungen sowie Änderungen und Löschungen von Originalen und Protokolleinträgen zurück, auch wenn diese nicht über die App erfolgen. Ausgenommen ist nur das Löschen nach Ablauf der Aufbewahrungsfrist.'],
        ] : [
          ['p', 'Die App ändert festgeschriebene Rechnungen, Originale und Protokolleinträge nicht. Veränderungen außerhalb der App würden durch die Integritätsprüfung erkannt.'],
        ] },
        { titel: 'Datenformate', bloecke: [
          ['ul', [
            'Rechnungsdaten: JSON (UTF-8).',
            'E-Rechnung: XRechnung 3.0 (XML nach EN 16931) oder ZUGFeRD (PDF/A-3 mit eingebetteter XML).',
            'Export: ZIP mit Originalen, CSV-Dateien (UTF-8, Semikolon als Trenner), Prüfsummenliste im Format von sha256sum.',
          ]],
          ['p', 'Da Originale gespeichert und nicht neu berechnet werden, wirken sich spätere Programmänderungen nicht auf bereits ausgestellte Rechnungen aus.'],
        ] },
      ] },
      { titel: 'Betriebsdokumentation', teile: [
        { titel: 'Speicherort und Datensicherung', bloecke: [
          ['p', 'Die Daten liegen auf Servern des Hosting-Anbieters Hostinger in einem Rechenzentrum in Frankfurt am Main, Deutschland. Die Verbindung zwischen Browser und Server ist verschlüsselt (HTTPS). Die Datenbank wird täglich gesichert.'],
          ['p', 'Ergänzend empfiehlt sich ein regelmäßiger eigener Export (siehe Datenzugriff).'],
          ['luecke', ['Eigene zusätzliche Sicherung (Rhythmus, Speicherort, verantwortlich):']],
        ] },
        { titel: 'Aufbewahrung', bloecke: [
          ['p', 'Rechnungen und Buchungsbelege werden 8 Jahre aufbewahrt (§ 147 Abs. 1 Nr. 4 und Abs. 3 AO, § 14b Abs. 1 UStG, in der Fassung des Vierten Bürokratieentlastungsgesetzes, gültig seit 1.1.2025). Die Frist beginnt mit dem Schluss des Kalenderjahres, in dem die Rechnung ausgestellt wurde. Sie läuft nicht ab, solange die Unterlagen für Steuern von Bedeutung sind, deren Festsetzungsfrist noch nicht abgelaufen ist (§ 147 Abs. 3 AO).'],
          ['p', 'Saldwell bewahrt abgeschlossene Rechnungen, Originale und Protokoll für diese Frist auf, auch nach einer Kündigung des Kontos. Gelöscht wird erst nach Ablauf der Frist. Vor einer Kündigung sollte das Unternehmen trotzdem einen vollständigen Export sichern.'],
          ['p', 'Für andere Unterlagen gelten eigene Fristen, zum Beispiel 10 Jahre für Bücher und Jahresabschlüsse und 6 Jahre für empfangene und abgesandte Handels- und Geschäftsbriefe, soweit sie keine Buchungsbelege sind.'],
        ] },
        { titel: 'Datenzugriff bei der Außenprüfung (§ 147 Abs. 6 AO)', bloecke: [
          ['ul', [
            'Unmittelbarer Datenzugriff (Z1): Einsicht in das Archiv in Saldwell. Das Archiv zeigt abgeschlossene Rechnungen, Originale, Protokoll und Lücken im Nummernkreis nur lesend an.',
            'Mittelbarer Datenzugriff (Z2): Das Unternehmen erstellt Auswertungen nach Vorgabe der Prüfung, zum Beispiel aus den CSV-Dateien.',
            'Datenträgerüberlassung (Z3): Export als ZIP mit allen Originalen (JSON, PDF, XML), Rechnungsliste und Protokoll als CSV, Prüfsummenliste, Liste der Lücken im Nummernkreis, dieser Verfahrensdokumentation und einer Erläuterung.',
          ]],
          ['luecke', ['Ansprechperson für die Prüfung, wer erstellt den Export:']],
        ] },
        { titel: 'Zugriffsschutz', bloecke: [
          ['p', 'Zugriff haben nur angemeldete Benutzer des Kontos. Anmeldungen laufen nach 30 Tagen ohne Nutzung ab.'],
          ['luecke', ['Wer hat Zugang zum Konto? Wie werden Zugangsdaten verwaltet und bei Ausscheiden entzogen?']],
        ] },
      ] },
      { titel: 'Internes Kontrollsystem', teile: [
        { titel: 'Kontrollen im System', bloecke: [
          ['ul', [
            'Prüfung der Pflichtangaben vor dem Export.',
            'Sperre abgeschlossener Rechnungen in der App.',
            'Eindeutige Rechnungsnummern je Unternehmen.',
            'Erkennung von Lücken im Nummernkreis mit Begründung.',
            'SHA-256-Prüfsummen für Rechnungsdaten und Originale.',
            'Änderungsprotokoll als Hash-Kette.',
            'Integritätsprüfung auf Abruf.',
          ].concat(schutzAktiv ? ['Sperre in der Datenbank (Trigger).'] : [])],
        ] },
        { titel: 'Organisatorische Kontrollen', bloecke: [
          ['luecke', [
            'Rhythmus der Integritätsprüfung (Vorschlag: monatlich) und verantwortlich:',
            'Wer begründet Lücken im Nummernkreis, und bis wann?',
            'Wer gibt Stornorechnungen frei?',
            'Abgleich mit Buchhaltung und Zahlungseingang (wer, wie oft):',
            'Wo werden die Ergebnisse der Kontrollen festgehalten?',
          ]],
        ] },
      ] },
      { titel: 'Grenzen', teile: [
        { titel: null, bloecke: [
          ['ul', [
            'Saldwell ist nicht zertifiziert und hat kein Testat. Die Finanzverwaltung erteilt keine Zertifikate oder verbindlichen Auskünfte zur GoBD-Konformität von Software (GoBD Rz. 179 ff.).',
            'Die Ordnungsmäßigkeit hängt vom gesamten Verfahren im Unternehmen ab, auch von den Abläufen außerhalb von Saldwell.',
            'Nicht abgedeckt sind Eingangsrechnungen, Buchführung, Kasse und Rechnungen, die nur in der Gratis-App ohne Konto lokal im Browser liegen.',
          ]],
        ] },
      ] },
      { titel: 'Änderungshistorie und Freigabe', teile: [
        { titel: null, bloecke: [
          ['tab', ['Version', 'Datum', 'Änderung', 'Verantwortlich'], [
            ['1.0', stand, 'Erstfassung auf Basis der Saldwell-Mustervorlage ' + MUSTER_VERSION, ph],
            [ph, ph, ph, ph],
          ]],
          ['luecke', ['Freigabe durch die Geschäftsleitung (Ort, Datum, Name, Unterschrift):']],
        ] },
      ] },
    ],
  };
}

/* ---------- English ---------- */
function inhaltEn({ f, stand, schutzAktiv, ph }) {
  return {
    titel: 'Procedural documentation',
    untertitel: 'Issuing, locking and retaining outgoing invoices with Saldwell',
    hinweisTitel: 'Important notice',
    hinweis: [
      'This is a template. It is not tax advice and not legal advice.',
      'Adapt the template to your actual processes and have it reviewed by your tax adviser before you use it.',
      'You must complete the fields highlighted in yellow yourself. The description of Saldwell reflects the status as of ' + stand + '. Update the documentation whenever your processes or the system change.',
      'Saldwell is not certified and holds no audit attestation (such as IDW PS 880). Compliance always depends on the company\'s entire procedure, not on the software alone.',
    ],
    versionZeile: 'Saldwell template, version ' + MUSTER_VERSION + '. Status as of: ' + stand + '.',
    firmaTitel: 'Company',
    firmaZeilen: [
      ['Name', f.name], ['Street', f.strasse], ['Postcode and city', f.ortZeile], ['Country', f.land],
      ['VAT ID', f.ustId], ['Tax number', f.steuernummer],
    ],
    lueckeLabel: 'Please complete',
    abschnitte: [
      { titel: 'General description', teile: [
        { titel: 'Purpose', bloecke: [
          ['p', 'This procedural documentation describes how ' + f.name + ' (the company) creates, finalises, retains and provides outgoing invoices for a tax audit using the Saldwell software.'],
          ['p', 'It follows the structure of the German GoBD (Federal Ministry of Finance circular of 28 November 2019, last amended on 14 July 2025, para. 151 ff.): general description, user documentation, technical system documentation and operating documentation. It is supplemented by a description of the internal control system (para. 100 ff.).'],
        ] },
        { titel: 'Scope', bloecke: [
          ['p', 'This documentation applies to outgoing invoices that the company creates and finalises in its Saldwell account.'],
          ['p', 'It does not cover incoming invoices, financial accounting, cash records, or invoices created only in the free app without an account and stored locally in the browser. The company documents these areas separately.'],
        ] },
        { titel: 'Legal basis', bloecke: [
          ['ul', [
            'Sections 145 to 147 AO (German Fiscal Code): bookkeeping rules, retention, data access.',
            'Sections 14 and 14a UStG (German VAT Act): mandatory invoice details, electronic invoices.',
            'Section 14b UStG: retention of invoices.',
            'Sections 238 and 257 HGB (German Commercial Code), where the company is required to keep books.',
            'GoBD: circular of 28 November 2019, amended on 11 March 2024 and on 14 July 2025 (e-invoicing).',
          ]],
        ] },
        { titel: 'Organisation and responsibilities', bloecke: [
          ['luecke', [
            'Responsible for invoicing (name, role):',
            'Deputy in case of absence:',
            'Responsible for this documentation and its updates:',
            'Tax adviser (firm, contact person):',
          ]],
        ] },
        { titel: 'Process overview', bloecke: [
          ['ol', [
            'Entering the invoice in the editor (draft).',
            'Automatic check of mandatory details.',
            'Finalisation: locking with checksum and final invoice number.',
            'Generation of PDF and e-invoice, storage as unaltered originals.',
            'Sending to the customer.',
            'Retention for the statutory period.',
            'Provision for the tax audit (viewing and export).',
          ]],
        ] },
      ] },
      { titel: 'User documentation', teile: [
        { titel: 'Data entry', bloecke: [
          ['p', 'Invoices are entered in the Saldwell editor: customer, items with quantity, unit and unit price, tax rate, date or period of supply, payment terms. The company\'s own details come from the settings.'],
          ['p', 'Saldwell calculates amounts in whole cents and quantities and prices with fixed decimal places, not with floating point numbers. As long as an invoice is a draft, it can be changed or deleted. A draft is not an issued invoice.'],
        ] },
        { titel: 'Check of mandatory details', bloecke: [
          ['p', 'Before export, Saldwell checks the entered details for completeness and form under section 14 (4) UStG. Missing or invalid mandatory details block the export; unusual entries are shown as a warning. The checks include:'],
          ['ul', [
            'Name and address of the supplier and of the recipient.',
            'Tax number or VAT identification number.',
            'Date of issue and invoice number.',
            'Quantity and type of supply, date or period of supply.',
            'Net amount per tax rate, tax rate and tax amount, or a note on an exemption, for example the small business scheme or reverse charge.',
          ]],
          ['p', 'The automatic check does not replace a review of content. The company is responsible for whether supply, price and tax rate are correct.'],
        ] },
        { titel: 'Finalisation and locking', bloecke: [
          ['p', 'Finalising an invoice issues it. The following happens:'],
          ['ul', [
            'The status changes from draft to finalised. From then on, editing and deleting are blocked in the app.',
            'Company details, small business status and layout are frozen with the invoice. Later changes in the settings only apply to new invoices.',
            'The invoice data is stored as an original with a SHA-256 checksum.',
            'The invoice number is assigned permanently. The same number cannot be assigned a second time within the company.',
            'The event is recorded in the change log.',
          ]],
        ] },
        { titel: 'Originals: PDF and e-invoice', bloecke: [
          ['p', 'The PDF and the e-invoice (XRechnung as XML or ZUGFeRD as PDF/A-3 with embedded XML) are generated once and stored as originals with a SHA-256 checksum. Later downloads return exactly these bytes, not a recalculation. A stored original cannot be replaced by a different file.'],
          ['p', 'For an e-invoice, the structured part (XML) is the authoritative original and is retained unaltered.'],
        ] },
        { titel: 'Sending', bloecke: [
          ['luecke', [
            'How are invoices sent (email, portal, post)?',
            'Who sends them, and how is sending documented?',
          ]],
        ] },
        { titel: 'Corrections and cancellation invoices', bloecke: [
          ['p', 'A finalised invoice is never changed. If it is incorrect, the company creates a cancellation invoice with its own new invoice number. It refers to the number and date of the original invoice and takes over its items. For a partial correction, the items can be adjusted in the draft of the cancellation invoice.'],
          ['p', 'If needed, a new corrected invoice with a new number is then created. The original invoice, the cancellation invoice and the new invoice all remain in the archive.'],
        ] },
        { titel: 'Invoice number sequence', bloecke: [
          ['p', 'Invoice numbers follow a configurable pattern (for example RE-2026-0001) and run consecutively per series. Saldwell suggests the next number. On finalisation the number is recorded in the number sequence; the system detects skipped numbers as gaps.'],
          ['p', 'Gaps are shown in the archive. The company gives a reason for each gap there. The reason is stored once, cannot be overwritten and is recorded in the change log.'],
          ['luecke', ['Company rules for number sequences (pattern, series, handling of gaps):']],
        ] },
        { titel: 'Company processes', bloecke: [
          ['luecke', [
            'Who creates invoices, and who approves them (for example dual control)?',
            'How do paper documents arrive, and how are they digitised (replacement scanning, work instruction)?',
            'How are incoming invoices and e-invoices received, checked and retained?',
            'How does invoice data get into the accounts (software, tax adviser, frequency)?',
          ]],
        ] },
      ] },
      { titel: 'Technical system documentation', teile: [
        { titel: 'System overview', bloecke: [
          ['p', 'Saldwell consists of an application in the browser and a server (Node.js, Fastify). The server stores data in a MySQL database. Every query is restricted to the respective company. Users sign in with email address and password; passwords are stored only as scrypt hashes.'],
        ] },
        { titel: 'Locking in detail', bloecke: [
          ['ul', [
            'Checksum: SHA-256 over the UTF-8 bytes of the invoice data in canonical JSON form (keys sorted, no whitespace).',
            'The checksum and the final number are stored with the invoice; the data is additionally stored as an original of type JSON.',
            'A unique key on company and invoice number prevents duplicate numbers.',
            'Invoices finalised before this locking was introduced are locked retrospectively at the next check. The time is recorded in the change log.',
          ]],
        ] },
        { titel: 'Storage of originals', bloecke: [
          ['p', 'Originals are only ever added, never overwritten: at most one JSON, one PDF and one XML per invoice. On storage, the checksum is verified against the bytes supplied and the format is checked roughly. Originals can only be stored for finalised invoices.'],
        ] },
        { titel: 'Change log as a hash chain', bloecke: [
          ['p', 'Each log entry contains a sequence number, the time (UTC, milliseconds), the user, the action, the invoice concerned, details and the checksum of the previous entry. The entry\'s own checksum (SHA-256) is calculated from these fields.'],
          ['p', 'If an entry is later changed, removed or inserted, the chain no longer matches and the check reports the error. The hash chain makes changes detectable; on its own it does not prevent them. Logged events include: locking, gap in the number sequence, reason for a gap, storage of an original.'],
        ] },
        { titel: 'Integrity check', bloecke: [
          ['p', 'A check can be started in the archive at any time. It recalculates the checksum of every original, compares the JSON original with the stored invoice data, verifies that each invoice is still finalised and recalculates the hash chain. Deviations are reported individually.'],
        ] },
        { titel: 'Protection against changes', bloecke: schutzAktiv ? [
          ['p', 'The app does not change locked invoices, originals or log entries.'],
          ['p', 'In addition, a lock in the database (triggers) is in place: it rejects changes to locked invoices as well as changes to and deletion of originals and log entries, even when they do not come from the app. The only exception is deletion after the retention period has expired.'],
        ] : [
          ['p', 'The app does not change locked invoices, originals or log entries. Changes made outside the app would be detected by the integrity check.'],
        ] },
        { titel: 'Data formats', bloecke: [
          ['ul', [
            'Invoice data: JSON (UTF-8).',
            'E-invoice: XRechnung 3.0 (XML under EN 16931) or ZUGFeRD (PDF/A-3 with embedded XML).',
            'Export: ZIP with originals, CSV files (UTF-8, semicolon as separator), checksum list in sha256sum format.',
          ]],
          ['p', 'Since originals are stored and not recalculated, later software changes do not affect invoices already issued.'],
        ] },
      ] },
      { titel: 'Operating documentation', teile: [
        { titel: 'Storage location and backup', bloecke: [
          ['p', 'The data is held on servers of the hosting provider Hostinger in a data centre in Frankfurt am Main, Germany. The connection between browser and server is encrypted (HTTPS). The database is backed up daily.'],
          ['p', 'A regular export of your own is recommended in addition (see data access).'],
          ['luecke', ['Additional own backup (frequency, location, responsible person):']],
        ] },
        { titel: 'Retention', bloecke: [
          ['p', 'Invoices and accounting vouchers are retained for 8 years (section 147 (1) no. 4 and (3) AO, section 14b (1) UStG, as amended by the Fourth Bureaucracy Relief Act, in force since 1 January 2025). The period starts at the end of the calendar year in which the invoice was issued. It does not expire as long as the documents are relevant for taxes whose assessment period has not yet expired (section 147 (3) AO).'],
          ['p', 'Saldwell retains finalised invoices, originals and the log for this period, even after the account is cancelled. Deletion only takes place after the period has expired. Before cancelling, the company should nevertheless save a complete export.'],
          ['p', 'Other records have their own periods, for example 10 years for books and annual financial statements and 6 years for business letters received and sent, where they are not accounting vouchers.'],
        ] },
        { titel: 'Data access during a tax audit (section 147 (6) AO)', bloecke: [
          ['ul', [
            'Direct access (Z1): viewing the archive in Saldwell. The archive shows finalised invoices, originals, the log and gaps in the number sequence in read-only form.',
            'Indirect access (Z2): the company produces evaluations as specified by the auditor, for example from the CSV files.',
            'Provision of data (Z3): export as ZIP with all originals (JSON, PDF, XML), invoice list and log as CSV, checksum list, list of gaps in the number sequence, this procedural documentation and an explanatory note.',
          ]],
          ['luecke', ['Contact person for the audit, who creates the export:']],
        ] },
        { titel: 'Access control', bloecke: [
          ['p', 'Only signed-in users of the account have access. Sign-ins expire after 30 days without use.'],
          ['luecke', ['Who has access to the account? How are credentials managed and revoked when someone leaves?']],
        ] },
      ] },
      { titel: 'Internal control system', teile: [
        { titel: 'Controls in the system', bloecke: [
          ['ul', [
            'Check of mandatory details before export.',
            'Lock on finalised invoices in the app.',
            'Unique invoice numbers per company.',
            'Detection of gaps in the number sequence with reasons.',
            'SHA-256 checksums for invoice data and originals.',
            'Change log as a hash chain.',
            'Integrity check on demand.',
          ].concat(schutzAktiv ? ['Lock in the database (triggers).'] : [])],
        ] },
        { titel: 'Organisational controls', bloecke: [
          ['luecke', [
            'Frequency of the integrity check (suggestion: monthly) and responsible person:',
            'Who gives reasons for gaps in the number sequence, and by when?',
            'Who approves cancellation invoices?',
            'Reconciliation with accounts and incoming payments (who, how often):',
            'Where are the results of the controls recorded?',
          ]],
        ] },
      ] },
      { titel: 'Limitations', teile: [
        { titel: null, bloecke: [
          ['ul', [
            'Saldwell is not certified and holds no audit attestation. The tax authorities do not issue certificates or binding rulings on the GoBD compliance of software (GoBD para. 179 ff.).',
            'Compliance depends on the company\'s entire procedure, including processes outside Saldwell.',
            'Not covered: incoming invoices, bookkeeping, cash records and invoices kept only locally in the browser in the free app without an account.',
          ]],
        ] },
      ] },
      { titel: 'Revision history and approval', teile: [
        { titel: null, bloecke: [
          ['tab', ['Version', 'Date', 'Change', 'Responsible'], [
            ['1.0', stand, 'First version based on the Saldwell template ' + MUSTER_VERSION, ph],
            [ph, ph, ph, ph],
          ]],
          ['luecke', ['Approval by management (place, date, name, signature):']],
        ] },
      ] },
    ],
  };
}

/* ---------- Türkisch ---------- */
function inhaltTr({ f, stand, schutzAktiv, ph }) {
  return {
    titel: 'Usul belgesi (Verfahrensdokumentation)',
    untertitel: 'Saldwell ile giden faturaların düzenlenmesi, kesinleştirilmesi ve saklanması',
    hinweisTitel: 'Önemli not',
    hinweis: [
      'Bu bir örnektir. Vergi danışmanlığı veya hukuki danışmanlık değildir.',
      'Örneği kendi gerçek iş süreçlerine uyarla ve kullanmadan önce vergi danışmanına kontrol ettir.',
      'Sarı ile işaretli alanları kendin doldurmalısın. Saldwell ile ilgili açıklamalar ' + stand + ' tarihindeki durumu yansıtır. Süreçlerin veya sistem değişirse belgeyi güncelle.',
      'Saldwell sertifikalı değildir ve bir denetim onayına (örneğin IDW PS 880) sahip değildir. Usule uygunluk her zaman işletmedeki sürecin bütününe bağlıdır, yalnızca yazılıma değil.',
    ],
    versionZeile: 'Saldwell örnek şablonu, sürüm ' + MUSTER_VERSION + '. Tarih: ' + stand + '.',
    firmaTitel: 'İşletme',
    firmaZeilen: [
      ['Ad', f.name], ['Sokak', f.strasse], ['Posta kodu ve şehir', f.ortZeile], ['Ülke', f.land],
      ['KDV kimlik no. (USt-IdNr.)', f.ustId], ['Vergi numarası (Steuernummer)', f.steuernummer],
    ],
    lueckeLabel: 'Lütfen doldurun',
    abschnitte: [
      { titel: 'Genel açıklama', teile: [
        { titel: 'Amaç', bloecke: [
          ['p', 'Bu usul belgesi, ' + f.name + ' işletmesinin giden faturalarını Saldwell yazılımı ile nasıl düzenlediğini, kesinleştirdiğini, sakladığını ve vergi denetimi için nasıl hazır tuttuğunu açıklar.'],
          ['p', 'Belge, GoBD yapısını izler (Alman Maliye Bakanlığı genelgesi, 28.11.2019, son değişiklik 14.07.2025, Rz. 151 vd.): genel açıklama, kullanıcı belgeleri, teknik sistem belgeleri ve işletim belgeleri. Ek olarak iç kontrol sistemi açıklanır (Rz. 100 vd.).'],
        ] },
        { titel: 'Kapsam', bloecke: [
          ['p', 'Bu belge, işletmenin Saldwell hesabında düzenleyip kesinleştirdiği giden faturalar için geçerlidir.'],
          ['p', 'Gelen faturalar, finansal muhasebe, kasa kayıtları ve hesap olmadan yalnızca ücretsiz uygulamada oluşturulup tarayıcıda yerel olarak saklanan faturalar kapsam dışındadır. İşletme bu alanları ayrıca belgeler.'],
        ] },
        { titel: 'Yasal dayanaklar', bloecke: [
          ['ul', [
            'AO § 145 ile § 147 arası (Alman Vergi Usul Kanunu): defter tutma kuralları, saklama, veri erişimi.',
            'UStG § 14 ve § 14a (Alman KDV Kanunu): faturada zorunlu bilgiler, elektronik fatura.',
            'UStG § 14b: faturaların saklanması.',
            'İşletme defter tutmakla yükümlüyse HGB § 238 ve § 257 (Alman Ticaret Kanunu).',
            'GoBD: 28.11.2019 tarihli genelge, 11.03.2024 ve 14.07.2025 (e-fatura) tarihlerinde değiştirildi.',
          ]],
        ] },
        { titel: 'Organizasyon ve sorumlular', bloecke: [
          ['luecke', [
            'Faturalamadan sorumlu kişi (ad, görev):',
            'Yokluğunda vekil:',
            'Bu belgeden ve güncellenmesinden sorumlu kişi:',
            'Vergi danışmanı (büro, ilgili kişi):',
          ]],
        ] },
        { titel: 'Sürece genel bakış', bloecke: [
          ['ol', [
            'Faturanın editörde girilmesi (taslak).',
            'Zorunlu bilgilerin otomatik kontrolü.',
            'Kesinleştirme: sağlama toplamı ve kesin fatura numarası ile kilitleme.',
            'PDF ve e-faturanın oluşturulması, değiştirilmemiş asıllar olarak saklanması.',
            'Müşteriye gönderim.',
            'Yasal süre boyunca saklama.',
            'Vergi denetimi için hazır tutma (görüntüleme ve dışa aktarma).',
          ]],
        ] },
      ] },
      { titel: 'Kullanıcı belgeleri', teile: [
        { titel: 'Veri girişi', bloecke: [
          ['p', 'Faturalar Saldwell editöründe girilir: müşteri, miktar, birim ve birim fiyatlı kalemler, vergi oranı, teslim tarihi veya hizmet dönemi, ödeme koşulları. İşletmenin kendi bilgileri ayarlardan gelir.'],
          ['p', 'Saldwell tutarları tam kuruş (cent) olarak, miktar ve fiyatları sabit ondalık basamaklarla hesaplar; kayan noktalı sayılar kullanılmaz. Fatura taslak olduğu sürece değiştirilebilir veya silinebilir. Taslak, düzenlenmiş bir fatura değildir.'],
        ] },
        { titel: 'Zorunlu bilgilerin kontrolü', bloecke: [
          ['p', 'Dışa aktarmadan önce Saldwell, girilen bilgileri UStG § 14 Abs. 4 uyarınca eksiksizlik ve biçim açısından kontrol eder. Eksik veya geçersiz zorunlu bilgiler dışa aktarmayı engeller; dikkat çekici girişler uyarı olarak gösterilir. Kontrol edilenler arasında şunlar vardır:'],
          ['ul', [
            'Hizmeti veren işletmenin ve alıcının adı ve adresi.',
            'Vergi numarası veya KDV kimlik numarası.',
            'Düzenleme tarihi ve fatura numarası.',
            'Hizmetin miktarı ve türü, teslim tarihi veya dönemi.',
            'Vergi oranlarına göre bedel, vergi oranı ve vergi tutarı veya bir muafiyet notu, örneğin küçük işletme düzenlemesi ya da vergi borcunun alıcıya geçmesi.',
          ]],
          ['p', 'Otomatik kontrol içerik denetiminin yerini tutmaz. Hizmetin, fiyatın ve vergi oranının doğruluğundan işletme sorumludur.'],
        ] },
        { titel: 'Kesinleştirme ve kilitleme', bloecke: [
          ['p', 'Kesinleştirme ile fatura düzenlenmiş olur. Bu sırada şunlar gerçekleşir:'],
          ['ul', [
            'Durum taslaktan kesinleşmişe geçer. Bundan sonra uygulamada düzenleme ve silme kilitlenir.',
            'İşletme bilgileri, küçük işletme durumu ve tasarım faturayla birlikte dondurulur. Ayarlardaki sonraki değişiklikler yalnızca yeni faturalar için geçerlidir.',
            'Fatura verileri asıl olarak SHA-256 sağlama toplamı ile saklanır.',
            'Fatura numarası kesin olarak verilir. Aynı numara işletme içinde ikinci kez verilemez.',
            'İşlem değişiklik kaydına yazılır.',
          ]],
        ] },
        { titel: 'Asıllar: PDF ve e-fatura', bloecke: [
          ['p', 'PDF ve e-fatura (XML olarak XRechnung veya gömülü XML içeren PDF/A-3 olarak ZUGFeRD) bir kez oluşturulur ve SHA-256 sağlama toplamı ile asıl olarak saklanır. Sonraki indirmeler yeniden hesaplama değil, tam olarak bu baytları verir. Saklanmış bir asıl farklı bir dosya ile değiştirilemez.'],
          ['p', 'E-faturada yapılandırılmış kısım (XML) esas alınan asıldır ve değiştirilmeden saklanır.'],
        ] },
        { titel: 'Gönderim', bloecke: [
          ['luecke', [
            'Faturalar nasıl gönderilir (e-posta, portal, posta)?',
            'Kim gönderir ve gönderim nasıl kanıtlanır?',
          ]],
        ] },
        { titel: 'Düzeltme ve iptal faturası', bloecke: [
          ['p', 'Kesinleşmiş bir fatura değiştirilmez. Hatalıysa işletme kendi yeni numarası olan bir iptal faturası (Stornorechnung) düzenler. İptal faturası asıl faturanın numarasına ve tarihine atıfta bulunur ve kalemlerini devralır. Kısmi düzeltme için kalemler iptal faturasının taslağında uyarlanabilir.'],
          ['p', 'Gerekirse ardından yeni numaralı, düzeltilmiş yeni bir fatura düzenlenir. Asıl fatura, iptal faturası ve yeni fatura birlikte arşivde kalır.'],
        ] },
        { titel: 'Numara dizisi', bloecke: [
          ['p', 'Fatura numaraları ayarlanabilir bir kalıbı izler (örneğin RE-2026-0001) ve her seri içinde ardışık ilerler. Saldwell bir sonraki numarayı önerir. Kesinleştirmede numara numara dizisine işlenir; atlanan numaraları sistem boşluk olarak tanır.'],
          ['p', 'Boşluklar arşivde gösterilir. İşletme her boşluğun gerekçesini orada yazar. Gerekçe bir kez kaydedilir, üzerine yazılamaz ve değişiklik kaydına işlenir.'],
          ['luecke', ['Numara dizileri için işletme kuralları (kalıp, seriler, boşlukların ele alınması):']],
        ] },
        { titel: 'İşletmedeki süreçler', bloecke: [
          ['luecke', [
            'Faturaları kim düzenler, kim onaylar (örneğin dört göz ilkesi)?',
            'Kâğıt belgeler nasıl gelir ve nasıl dijitalleştirilir (ikame edici tarama, çalışma talimatı)?',
            'Gelen faturalar ve e-faturalar nasıl alınır, kontrol edilir ve saklanır?',
            'Fatura verileri muhasebeye nasıl aktarılır (program, vergi danışmanı, sıklık)?',
          ]],
        ] },
      ] },
      { titel: 'Teknik sistem belgeleri', teile: [
        { titel: 'Sisteme genel bakış', bloecke: [
          ['p', 'Saldwell, tarayıcıda çalışan bir uygulama ve bir sunucudan (Node.js, Fastify) oluşur. Sunucu verileri bir MySQL veritabanında saklar. Her sorgu ilgili işletmeyle sınırlıdır. Giriş e-posta adresi ve parola ile yapılır; parolalar yalnızca scrypt özeti olarak saklanır.'],
        ] },
        { titel: 'Kilitlemenin ayrıntıları', bloecke: [
          ['ul', [
            'Sağlama toplamı: Kanonik JSON biçimindeki fatura verilerinin UTF-8 baytları üzerinden SHA-256 (anahtarlar sıralı, boşluksuz).',
            'Sağlama toplamı ve kesin numara faturayla birlikte saklanır; veriler ayrıca JSON türünde bir asıl olarak saklanır.',
            'İşletme ve fatura numarasından oluşan benzersiz bir anahtar mükerrer numaraları önler.',
            'Bu kilitleme getirilmeden önce kesinleşmiş faturalar bir sonraki kontrolde sonradan kilitlenir. Zamanı değişiklik kaydında yer alır.',
          ]],
        ] },
        { titel: 'Asılların saklanması', bloecke: [
          ['p', 'Asıllar yalnızca yeni eklenir, asla üzerine yazılmaz: fatura başına en fazla bir JSON, bir PDF ve bir XML. Saklarken sağlama toplamı gelen baytlarla karşılaştırılır ve biçim kabaca kontrol edilir. Asıllar yalnızca kesinleşmiş faturalar için saklanabilir.'],
        ] },
        { titel: 'Özet zinciri olarak değişiklik kaydı', bloecke: [
          ['p', 'Her kayıt; sıra numarası, zaman (UTC, milisaniye), kullanıcı, işlem, ilgili fatura, ayrıntılar ve önceki kaydın sağlama toplamını içerir. Kaydın kendi sağlama toplamı (SHA-256) bu alanlardan hesaplanır.'],
          ['p', 'Bir kayıt sonradan değiştirilir, silinir veya araya eklenirse zincir artık tutmaz ve kontrol hatayı bildirir. Özet zinciri değişiklikleri fark edilebilir kılar; tek başına engellemez. Kaydedilen olaylar arasında şunlar vardır: kilitleme, numara dizisinde boşluk, boşluk gerekçesi, bir aslın saklanması.'],
        ] },
        { titel: 'Bütünlük kontrolü', bloecke: [
          ['p', 'Arşivde istenildiği zaman bir kontrol başlatılabilir. Kontrol her aslın sağlama toplamını yeniden hesaplar, JSON aslını saklanan fatura verileriyle karşılaştırır, her faturanın hâlâ kesinleşmiş olduğunu doğrular ve özet zincirini yeniden hesaplar. Sapmalar tek tek bildirilir.'],
        ] },
        { titel: 'Değişikliğe karşı koruma', bloecke: schutzAktiv ? [
          ['p', 'Uygulama kilitli faturaları, asılları ve kayıtları değiştirmez.'],
          ['p', 'Ayrıca veritabanında bir kilit (tetikleyici, trigger) kuruludur: Kilitli faturalardaki değişiklikleri, asılların ve kayıtların değiştirilmesini veya silinmesini uygulama dışından gelse bile reddeder. Tek istisna saklama süresi dolduktan sonra silmedir.'],
        ] : [
          ['p', 'Uygulama kilitli faturaları, asılları ve kayıtları değiştirmez. Uygulama dışında yapılan değişiklikler bütünlük kontrolü ile fark edilir.'],
        ] },
        { titel: 'Veri biçimleri', bloecke: [
          ['ul', [
            'Fatura verileri: JSON (UTF-8).',
            'E-fatura: XRechnung 3.0 (EN 16931 uyumlu XML) veya ZUGFeRD (gömülü XML içeren PDF/A-3).',
            'Dışa aktarma: asılları içeren ZIP, CSV dosyaları (UTF-8, ayırıcı olarak noktalı virgül), sha256sum biçiminde sağlama toplamı listesi.',
          ]],
          ['p', 'Asıllar saklandığı ve yeniden hesaplanmadığı için sonraki yazılım değişiklikleri düzenlenmiş faturaları etkilemez.'],
        ] },
      ] },
      { titel: 'İşletim belgeleri', teile: [
        { titel: 'Saklama yeri ve yedekleme', bloecke: [
          ['p', 'Veriler, barındırma sağlayıcısı Hostinger\'ın Almanya\'da Frankfurt am Main\'daki veri merkezinde bulunan sunucularda tutulur. Tarayıcı ile sunucu arasındaki bağlantı şifrelidir (HTTPS). Veritabanı her gün yedeklenir.'],
          ['p', 'Buna ek olarak düzenli olarak kendi dışa aktarmanı almanı öneririz (bkz. veri erişimi).'],
          ['luecke', ['Ek kendi yedeğin (sıklık, yer, sorumlu kişi):']],
        ] },
        { titel: 'Saklama', bloecke: [
          ['p', 'Faturalar ve muhasebe belgeleri 8 yıl saklanır (AO § 147 Abs. 1 Nr. 4 ve Abs. 3, UStG § 14b Abs. 1; Dördüncü Bürokrasiyi Azaltma Kanunu ile değişik hâliyle, 1.1.2025 tarihinden beri geçerli). Süre, faturanın düzenlendiği takvim yılının sonunda başlar. Belgeler, tarh süresi henüz dolmamış vergiler için önem taşıdığı sürece süre dolmaz (AO § 147 Abs. 3).'],
          ['p', 'Saldwell kesinleşmiş faturaları, asılları ve değişiklik kaydını hesap feshedildikten sonra da bu süre boyunca saklar. Silme yalnızca süre dolduktan sonra yapılır. İşletme yine de fesihten önce eksiksiz bir dışa aktarmayı güvenceye almalıdır.'],
          ['p', 'Diğer belgeler için ayrı süreler geçerlidir; örneğin defterler ve yıllık mali tablolar için 10 yıl, muhasebe belgesi niteliği taşımayan gelen ve giden ticari yazışmalar için 6 yıl.'],
        ] },
        { titel: 'Vergi denetiminde veri erişimi (AO § 147 Abs. 6)', bloecke: [
          ['ul', [
            'Doğrudan erişim (Z1): Saldwell\'deki arşivin görüntülenmesi. Arşiv kesinleşmiş faturaları, asılları, kaydı ve numara dizisindeki boşlukları yalnızca okunur biçimde gösterir.',
            'Dolaylı erişim (Z2): İşletme, denetimin istediği değerlendirmeleri hazırlar, örneğin CSV dosyalarından.',
            'Veri teslimi (Z3): Tüm asılları (JSON, PDF, XML), CSV olarak fatura listesini ve kaydı, sağlama toplamı listesini, numara dizisindeki boşlukların listesini, bu usul belgesini ve bir açıklamayı içeren ZIP dışa aktarması.',
          ]],
          ['luecke', ['Denetim için ilgili kişi, dışa aktarmayı kim hazırlar:']],
        ] },
        { titel: 'Erişim koruması', bloecke: [
          ['p', 'Yalnızca hesaba giriş yapmış kullanıcılar erişebilir. Girişler 30 gün kullanılmazsa sona erer.'],
          ['luecke', ['Hesaba kimin erişimi var? Erişim bilgileri nasıl yönetilir ve ayrılan kişilerden nasıl geri alınır?']],
        ] },
      ] },
      { titel: 'İç kontrol sistemi', teile: [
        { titel: 'Sistemdeki kontroller', bloecke: [
          ['ul', [
            'Dışa aktarmadan önce zorunlu bilgilerin kontrolü.',
            'Kesinleşmiş faturaların uygulamada kilitlenmesi.',
            'İşletme başına benzersiz fatura numaraları.',
            'Numara dizisindeki boşlukların tespiti ve gerekçelendirilmesi.',
            'Fatura verileri ve asıllar için SHA-256 sağlama toplamları.',
            'Özet zinciri olarak değişiklik kaydı.',
            'İstek üzerine bütünlük kontrolü.',
          ].concat(schutzAktiv ? ['Veritabanında kilit (tetikleyici).'] : [])],
        ] },
        { titel: 'Organizasyonel kontroller', bloecke: [
          ['luecke', [
            'Bütünlük kontrolünün sıklığı (öneri: aylık) ve sorumlu kişi:',
            'Numara dizisindeki boşlukları kim, ne zamana kadar gerekçelendirir?',
            'İptal faturalarını kim onaylar?',
            'Muhasebe ve tahsilatlarla mutabakat (kim, ne sıklıkla):',
            'Kontrollerin sonuçları nerede kayıt altına alınır?',
          ]],
        ] },
      ] },
      { titel: 'Sınırlar', teile: [
        { titel: null, bloecke: [
          ['ul', [
            'Saldwell sertifikalı değildir ve bir denetim onayına sahip değildir. Mali idare, yazılımın GoBD uygunluğu hakkında sertifika veya bağlayıcı görüş vermez (GoBD Rz. 179 vd.).',
            'Usule uygunluk, Saldwell dışındaki süreçler de dahil olmak üzere işletmedeki sürecin bütününe bağlıdır.',
            'Kapsam dışı: gelen faturalar, muhasebe, kasa ve hesap olmadan yalnızca ücretsiz uygulamada tarayıcıda yerel olarak tutulan faturalar.',
          ]],
        ] },
      ] },
      { titel: 'Değişiklik geçmişi ve onay', teile: [
        { titel: null, bloecke: [
          ['tab', ['Sürüm', 'Tarih', 'Değişiklik', 'Sorumlu'], [
            ['1.0', stand, 'Saldwell örnek şablonu ' + MUSTER_VERSION + ' temelinde ilk sürüm', ph],
            [ph, ph, ph, ph],
          ]],
          ['luecke', ['Yönetim onayı (yer, tarih, ad, imza):']],
        ] },
      ] },
    ],
  };
}

const INHALT = { de: inhaltDe, en: inhaltEn, tr: inhaltTr };

const STIL = `
@page { size: A4; margin: 18mm 16mm 20mm; }
* { box-sizing: border-box; }
body { font-family: Georgia, "Times New Roman", serif; font-size: 11pt; line-height: 1.45; color: #111; background: #fff; margin: 0; }
main { max-width: 180mm; margin: 0 auto; padding: 12mm 8mm; }
h1 { font-size: 20pt; margin: 0 0 2mm; }
.untertitel { font-size: 12pt; margin: 0 0 6mm; color: #333; }
h2 { font-size: 14pt; margin: 9mm 0 3mm; border-bottom: 1px solid #999; padding-bottom: 1mm; break-after: avoid; page-break-after: avoid; }
h3 { font-size: 11.5pt; margin: 5mm 0 2mm; break-after: avoid; page-break-after: avoid; }
p, li { margin: 0 0 2mm; }
ul, ol { margin: 0 0 3mm; padding-left: 6mm; }
.hinweis { border: 2px solid #b00020; background: #fff4f4; padding: 4mm 5mm; margin: 0 0 6mm; }
.hinweis h2 { border: 0; margin: 0 0 2mm; padding: 0; color: #b00020; font-size: 12pt; }
.version { font-size: 9.5pt; color: #444; margin: 2mm 0 0; }
table { border-collapse: collapse; width: 100%; margin: 0 0 4mm; font-size: 10pt; }
th, td { border: 1px solid #999; padding: 1.5mm 2mm; text-align: left; vertical-align: top; }
th { background: #f0f0f0; }
.firma th { width: 38%; }
.luecke { border: 1px dashed #8a6d00; background: #fff8d6; padding: 3mm 4mm; margin: 0 0 4mm; break-inside: avoid; page-break-inside: avoid; }
.luecke-titel { font-weight: bold; color: #6b5400; margin: 0 0 2mm; }
.luecke-frage { margin: 0 0 1mm; }
.luecke-linie { border-bottom: 1px solid #8a6d00; height: 7mm; margin: 0 0 2mm; }
.platzhalter { background: #fff8d6; color: #6b5400; }
footer { margin-top: 10mm; font-size: 9pt; color: #555; border-top: 1px solid #ccc; padding-top: 2mm; }
@media print {
  main { max-width: none; padding: 0; }
  .hinweis, .luecke, .platzhalter, th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tr, li { break-inside: avoid; page-break-inside: avoid; }
}
`;

/** Zelle oder Wert: Platzhalter hervorheben, sonst nur escapen. */
function zelle(wert, ph) {
  const t = escapeHtml(wert);
  return wert === ph ? `<span class="platzhalter">${t}</span>` : t;
}

function blockHtml(block, ctx) {
  const [art, a, b] = block;
  if (art === 'p') return `<p>${escapeHtml(a)}</p>`;
  if (art === 'ul' || art === 'ol') return `<${art}>${a.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</${art}>`;
  if (art === 'luecke') {
    const fragen = a.map((x) => `<p class="luecke-frage">${escapeHtml(x)}</p><div class="luecke-linie"></div>`).join('');
    return `<div class="luecke"><p class="luecke-titel">${escapeHtml(ctx.lueckeLabel)}</p>${fragen}</div>`;
  }
  if (art === 'tab') {
    const kopf = a.map((x) => `<th>${escapeHtml(x)}</th>`).join('');
    const zeilen = b.map((z) => `<tr>${z.map((x) => `<td>${zelle(x, ctx.ph)}</td>`).join('')}</tr>`).join('');
    return `<table><thead><tr>${kopf}</tr></thead><tbody>${zeilen}</tbody></table>`;
  }
  throw new Error(`Unbekannter Baustein: ${art}`);
}

/**
 * Muster-Verfahrensdokumentation als vollständiges HTML-Dokument.
 * @param {{ firma?: object, lang?: string, stand?: Date, schutzAktiv?: boolean }} opts
 * @returns {string}
 */
export function verfahrensdokuHtml({ firma, lang = 'de', stand = new Date(), schutzAktiv = false } = {}) {
  const l = spracheVon(lang);
  const ph = PLATZHALTER[l];
  const f = firmaFelder(firma, l);
  const standText = datumText(stand, l);
  const t = INHALT[l]({ f, stand: standText, schutzAktiv: schutzAktiv === true, ph });
  const ctx = { ph, lueckeLabel: t.lueckeLabel };

  const firmaTabelle = `<table class="firma"><tbody>${t.firmaZeilen
    .map(([k, v]) => `<tr><th scope="row">${escapeHtml(k)}</th><td>${zelle(v, ph)}</td></tr>`)
    .join('')}</tbody></table>`;

  const abschnitte = t.abschnitte.map((abschnitt, i) => {
    const nr = i + 1;
    const teile = abschnitt.teile.map((teil, j) => {
      const kopf = teil.titel ? `<h3>${nr}.${j + 1} ${escapeHtml(teil.titel)}</h3>` : '';
      return kopf + teil.bloecke.map((b) => blockHtml(b, ctx)).join('\n');
    }).join('\n');
    return `<section>\n<h2>${nr}. ${escapeHtml(abschnitt.titel)}</h2>\n${teile}\n</section>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(l)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(t.titel)}: ${escapeHtml(f.name)}</title>
<style>${STIL}</style>
</head>
<body>
<main>
<div class="hinweis">
<h2>${escapeHtml(t.hinweisTitel)}</h2>
${t.hinweis.map((x) => `<p>${escapeHtml(x)}</p>`).join('\n')}
<p class="version">${escapeHtml(t.versionZeile)}</p>
</div>
<h1>${escapeHtml(t.titel)}</h1>
<p class="untertitel">${escapeHtml(t.untertitel)}</p>
<h2>${escapeHtml(t.firmaTitel)}</h2>
${firmaTabelle}
${abschnitte}
<footer>${escapeHtml(t.versionZeile)}</footer>
</main>
</body>
</html>
`;
}

/** Firmenangaben aus companies.settings.company (Felder der App) für die Verfahrensdokumentation. */
export function firmaFuerDoku(firma, settings) {
  const company = settings?.company && typeof settings.company === 'object' ? settings.company : {};
  const { logo, ...ohneLogo } = company; // eslint-disable-line no-unused-vars
  return {
    ...ohneLogo,
    name: company.name || firma?.name || '',
    plan: firma?.plan,
    strasse: company.street ?? '',
    plz: company.zip ?? '',
    ort: company.city ?? '',
    land: company.country ?? '',
    ustId: company.vatId ?? '',
    steuernummer: company.taxId ?? '',
  };
}
