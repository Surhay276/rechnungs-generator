# Erklärung zur Barrierefreiheit (ENTWURF, nicht veröffentlichen)

> Interne Vorlage. Nicht eingebunden und nicht verlinkt.
>
> **Offene Frage an Surhay:** Gilt für Saldwell die Ausnahme für Kleinstunternehmen nach § 3 Abs. 3 BFSG
> (weniger als 10 Beschäftigte **und** Jahresumsatz oder Jahresbilanzsumme höchstens 2 Mio. Euro)?
> Die Ausnahme gilt nur für **Dienstleistungen**. Saldwell ist eine Dienstleistung im elektronischen
> Geschäftsverkehr (Vertrag über Website oder App, Bezahl-Tarife). Greift die Ausnahme, ist eine Erklärung
> nach § 14 BFSG in Verbindung mit Anlage 3 nicht Pflicht; freiwillig veröffentlichen ist trotzdem sinnvoll
> (Vertrauen, Ausschreibungen, B2G-Kunden). Fällt die Ausnahme weg (Wachstum, mehr Personal), gilt die Pflicht
> ab diesem Zeitpunkt. Bitte mit Rechtsberatung klären und das Ergebnis in `docs/recht/rechtspruefung.md` eintragen.
>
> Platzhalter stehen in eckigen Klammern. Datum, Stand und Kontaktwege vor dem Veröffentlichen prüfen.

---

## Erklärung zur Barrierefreiheit

Saldwell bemüht sich, seine Website und die Web-Anwendung (Gratis-App unter saldwell.com/app und das Konto
unter [Adresse des Kontos]) barrierefrei zugänglich zu machen. Grundlage sind das
Barrierefreiheitsstärkungsgesetz (BFSG), die Verordnung zum BFSG (BFSGV) sowie die harmonisierte Norm
EN 301 549 V3.2.1, die für Webinhalte die Erfolgskriterien der WCAG 2.1 auf Stufe AA übernimmt.

### Geltungsbereich

Diese Erklärung gilt für:

- die Gratis-App zum Schreiben von Rechnungen und E-Rechnungen (XRechnung, ZUGFeRD),
- die Seiten des Saldwell-Kontos (Anmelden, Registrieren, Übersicht, Rechnungen, Angebote, Serien, Kunden,
  Archiv, Export, Team, Einstellungen).

Nicht umfasst sind erzeugte Dokumente (PDF-Rechnungen, XML-Dateien) und Inhalte Dritter.

### Stand der Vereinbarkeit

Die Anwendung ist **[weitgehend / teilweise]** mit den Anforderungen vereinbar.

Grundlage ist eine Selbstbewertung vom **[Datum]** mit automatischer Prüfung (axe-core, Regeln WCAG 2.0/2.1
A und AA) und manueller Prüfung mit Tastatur, Zoom bis 400 %, geänderten Textabständen, hellem und dunklem
Modus sowie der Einstellung „Bewegung reduzieren“. Ein Test mit Screenreadern (NVDA, VoiceOver) steht noch aus.

### Was gut funktioniert

- Alle Funktionen sind mit der Tastatur bedienbar, mit sichtbarem Fokusring (Kontrast mindestens 3 : 1).
- Ein Sprunglink „Zum Inhalt“ führt direkt zum Inhalt der App.
- Nach dem Wechsel eines Schritts, dem Schließen eines Dialogs oder dem Löschen eines Eintrags bleibt der
  Fokus an einer sinnvollen Stelle.
- Fehler in Formularen werden am Feld angezeigt, im Text benannt und mit dem Feld verknüpft.
- Speichern, Hinweise und der Rechnungsbetrag werden Screenreadern angesagt.
- Die Seiten passen sich bis 320 Pixel Breite an, ohne waagerechtes Scrollen.
- Bewegungen und Animationen entfallen, wenn im System „Bewegung reduzieren“ eingestellt ist.
- Heller und dunkler Modus erfüllen die Kontrastanforderungen für Text.

### Nicht barrierefreie Inhalte

Folgende Punkte sind bekannt und in Arbeit **[vor dem Veröffentlichen aktualisieren]**:

1. **Rahmen von Eingabefeldern** haben im hellen Modus einen Kontrast von etwa 1,5 : 1 zum Hintergrund
   (WCAG 1.4.11). Felder sind über ihre Beschriftung erkennbar. Geplant: [Termin].
2. **Ruhige Knöpfe im Konto** („Zurückziehen“ u. ä.) zeigen beim Fokus mit der Tastatur keinen Ring
   (WCAG 2.4.7). Geplant: [Termin].
3. **Links in der Übersicht und Kundenliste** tragen einen zugänglichen Namen, der den sichtbaren Text nicht
   vollständig enthält (WCAG 2.5.3). Geplant: [Termin].
4. **PDF-Rechnungen** sind PDF/A-3b, aber nicht als getaggtes PDF (PDF/UA) aufgebaut. Für die E-Rechnung ist die
   eingebettete XML-Datei maßgeblich, die maschinenlesbar ist.
5. Ein Test mit Screenreadern durch Menschen mit Behinderung steht noch aus.

### Feedback und Kontakt

Ist dir ein Mangel aufgefallen oder brauchst du Inhalte in anderer Form? Schreib uns:

- E-Mail: [kontakt@saldwell.com]
- Kontaktformular: [https://saldwell.com/kontakt.html]

Wir antworten in der Regel innerhalb von [14] Tagen.

### Marktüberwachung (Durchsetzungsverfahren)

Zuständig für die Überwachung nach dem BFSG ist die Marktüberwachungsstelle der Länder für die
Barrierefreiheit von Produkten und Dienstleistungen (MLBF), Sitz in Magdeburg:

- [Anschrift und Kontaktdaten der MLBF vor dem Veröffentlichen prüfen]

Erfüllt Saldwell die Anforderungen nicht, kannst du dich dort beschweren oder bei der MLBF beantragen, dass
sie Maßnahmen ergreift (§ 32 BFSG). Verbraucherverbände und anerkannte Verbände können ebenfalls tätig
werden (§ 33 BFSG).

### Beschreibung der Dienstleistung (Anlage 3 BFSG, in allgemein verständlicher Form)

Saldwell ist ein Programm im Browser zum Schreiben von Rechnungen, Angeboten und E-Rechnungen. In der
Gratis-App bleiben alle Daten im Browser. Mit einem Konto werden Rechnungen in der Cloud gesichert und
können per E-Mail versendet, als bezahlt markiert, gemahnt und für die Steuerberatung exportiert werden.
Bedienung: Formular in drei Schritten (Details, Leistungen, Zahlung) mit Vorschau. Die Bedienung ist mit
Maus, Touch und Tastatur möglich und funktioniert mit Bildschirmvergrößerung und Screenreadern.

---

Erstellt am: [Datum] · Zuletzt geprüft: [Datum]
