"""Erzeugt die englische (/index.html) und türkische (/tr/index.html) Startseite aus der deutschen Vorlage /de/index.html.
Aufruf im Website-Ordner: python3 tools/i18n.py"""
import json, re

SRC = 'de/index.html'
T = {
 'en': {
  'E-Rechnung in 2 Minuten, kostenlos im Browser | Saldwell': 'E-invoices in 2 minutes, free in your browser | Saldwell',
  'E-Rechnungen (XRechnung, ZUGFeRD) in 2 Minuten. Vor dem Versand geprüft, kostenlos im Browser, ohne Anmeldung.': 'Create German e-invoices (XRechnung, ZUGFeRD) in 2 minutes. Checked before sending, free in your browser, no sign-up.',
  'Saldwell: In 2 Minuten zur fertigen E-Rechnung': 'Saldwell: A finished e-invoice in 2 minutes',
  'Vor dem Versand geprüft. Kostenlos im Browser, ohne Anmeldung.': 'Checked before sending. Free in your browser, no sign-up.',
  'Rechnungen und E-Rechnungen (XRechnung, ZUGFeRD) nach deutschem Recht und EU-Norm, kostenlos im Browser.': 'Invoices and e-invoices (XRechnung, ZUGFeRD) under German law and EU standard, free in your browser.',
  'Zum Inhalt springen': 'Skip to content',
  'Saldwell Startseite': 'Saldwell home',
  'Hauptnavigation': 'Main navigation',
  'Funktionen': 'Features', 'Wechseln': 'Switch', '>E-Rechnung<': '>E-invoicing<', '>Preise<': '>Pricing<',
  'Kostenlos Rechnung schreiben': 'Write an invoice for free',
  'Kostenlos starten': 'Start for free',
  'Dunkles Design einschalten': 'Switch to dark mode',
  'Menü öffnen': 'Open menu',
  'Sprache wählen: Deutsch': 'Choose language: English',
  'Bereit für die E-Rechnungspflicht': 'Ready for mandatory e-invoicing',
  'In 2 Minuten zur fertigen E&#8209;Rechnung.': 'A finished e‑invoice in 2 minutes.',
  'Geprüft vor dem Versand, damit sie beim ersten Mal stimmt.': 'Checked before sending, so it is right the first time.',
  'Ohne Anmeldung': 'No sign-up', 'XRechnung und ZUGFeRD': 'XRechnung and ZUGFeRD', 'Unbegrenzt kostenlos': 'Free without limits',
  'Saldwell im Browser: links die Kundendaten, rechts die Live-Vorschau der Rechnung mit GiroCode.': 'Saldwell in the browser: customer details on the left, live invoice preview with GiroCode on the right.',
  'Saldwell auf dem Handy: Vorschau der Rechnung mit Rechnungsbetrag 1.495,99 Euro.': 'Saldwell on a phone: invoice preview with a total of 1,495.99 euros.',
  '>Geprüft<': '>Checked<', '0 Fehler': '0 errors',
  'Echte Ansicht der App mit Beispieldaten.': 'Real view of the app with sample data.',
  'Formate und Standards': 'Formats and standards', 'Ohne Tracking': 'No tracking',
  'Alles, was eine Rechnung braucht.': 'Everything an invoice needs.',
  'Und nichts, was du nicht brauchst.': 'And nothing you do not.',
  'Prüfung vor dem Versand': 'Checked before sending',
  'Fehlt eine Pflichtangabe nach § 14 UStG, sagt Saldwell es dir in einem Satz.': 'If a mandatory detail under German VAT law is missing, Saldwell tells you in one sentence.',
  'Beide E-Rechnungsformate, geprüft mit dem amtlichen KoSIT-Validator.': 'Both e-invoice formats, checked with the official KoSIT validator.',
  'Jeder Steuerfall': 'Every tax case',
  '19 %, 7 %, Reverse-Charge und Kleinunternehmer nach § 19.': '19 %, 7 %, reverse charge and small business exemption.',
  'GiroCode auf der Rechnung': 'GiroCode on the invoice',
  'Dein Kunde scannt und überweist. Ohne Tippfehler.': 'Your customer scans and pays. No typos.',
  'Festschreibung nach GoBD': 'Locked under GoBD',
  'Versendete Rechnungen sind gesperrt. Änderungen nur per Korrektur.': 'Sent invoices are locked. Changes only by correction.',
  'Daten bleiben bei dir': 'Your data stays with you',
  'Gespeichert in deinem Browser. Kein Konto, kein Tracking.': 'Stored in your browser. No account, no tracking.',
  'Genervt von Preiserhöhungen und Laufzeiten?': 'Tired of price hikes and lock-in contracts?',
  'aria-label="Vergleich"': 'aria-label="Comparison"',
  'Oft woanders': 'Often elsewhere', 'Bei Saldwell': 'With Saldwell',
  '>Preis<': '>Price<', 'steigt nach einem Jahr': 'goes up after a year', '24 Monate garantiert': 'guaranteed for 24 months',
  '>Kostenlos<': '>Free plan<', '3 bis 4 Rechnungen': '3 to 4 invoices', 'unbegrenzt im Browser': 'unlimited in the browser',
  'Kündigen': 'Cancel', 'Laufzeit und Formular': 'minimum term and paperwork', 'monatlich, ein Klick': 'monthly, one click',
  'Archiv danach': 'Archive after', 'kostet extra': 'costs extra', '8 Jahre kostenlos': '8 years free',
  'Die E-Rechnungspflicht kommt. Du bist bereit.': 'E-invoicing becomes mandatory. You are ready.',
  '>heute<': '>today<',
  'Alle Firmen müssen E-Rechnungen <strong>empfangen</strong>.': 'All businesses must <strong>receive</strong> e-invoices.',
  '<strong>Senden</strong> ab 800.000 € Umsatz.': '<strong>Sending</strong> above 800,000 € revenue.',
  '<strong>Senden</strong> für alle Firmen.': '<strong>Sending</strong> for all businesses.',
  'Rechnungen zwischen Unternehmen in Deutschland. Keine Steuerberatung. Quelle:': 'Invoices between businesses in Germany. Not tax advice. Source:',
  '>Bundesfinanzministerium<': '>German Federal Ministry of Finance<',
  'Kostenlos anfangen. Fair bleiben.': 'Start free. Stay fair.',
  'Monatlich kündbar. Alle Preise zzgl. USt.': 'Cancel monthly. All prices plus VAT.',
  'aria-label="Abrechnung"': 'aria-label="Billing"', '>Monatlich<': '>Monthly<', 'Jährlich': 'Yearly',
  'Für alle, die einfach Rechnungen schreiben.': 'For everyone who simply writes invoices.',
  'für immer': 'forever', 'Unbegrenzt Rechnungen im Browser': 'Unlimited invoices in the browser',
  'Prüfung vor dem Versand<': 'Check before sending<', 'E-Rechnungen lesen': 'Read e-invoices',
  'Beliebt': 'Popular', 'Für Selbstständige mit Archiv und Versand.': 'For freelancers who want archive and sending.',
  '/ Monat': '/ month', 'monatlich abgerechnet': 'billed monthly', 'pro Jahr': 'per year', 'Bald verfügbar': 'Coming soon',
  'Alles aus Free, dazu:': 'Everything in Free, plus:', 'Archiv in der Cloud, 8 Jahre nach GoBD': 'Cloud archive, 8 years under GoBD',
  'Versand per E-Mail mit Zahlstatus': 'Send by email with payment status', 'Angebote, Serienrechnungen, Erinnerungen': 'Quotes, recurring invoices, reminders',
  'Antwort von Menschen am nächsten Werktag': 'Reply from real people the next working day',
  'Für Teams und Steuerberatung.': 'For teams and tax advisers.', 'Alles aus Plus, dazu:': 'Everything in Plus, plus:',
  '3 Nutzer, bis zu 3 Firmen': '3 users, up to 3 companies', 'Zugang für Steuerberatung, DATEV-Export': 'Access for your tax adviser, DATEV export',
  'Mahnungen mit Verzugszinsen': 'Dunning with late payment interest', 'Persönlicher Umzug aus deinem alten Programm': 'Personal move from your old software',
  'Gründerpreis:': 'Founder price:', 'Die ersten 100 Kunden zahlen für Plus 4,99 € im Monat (jährlich), dauerhaft.': 'The first 100 customers pay 4.99 € a month for Plus (billed yearly), for good.',
  'Häufige Fragen': 'Frequently asked questions', 'Noch etwas offen?': 'Anything else?',
  'Ist Saldwell wirklich kostenlos?': 'Is Saldwell really free?',
  'Ja. Im Browser unbegrenzt, ohne Anmeldung und ohne Werbung auf deinen Rechnungen.': 'Yes. Unlimited in the browser, no sign-up and no ads on your invoices.',
  'Wo liegen meine Daten?': 'Where is my data stored?',
  'Nur in deinem Browser. Eine Sicherung lädst du jederzeit als Datei herunter.': 'Only in your browser. You can download a backup file at any time.',
  'Welche Formate erstellt Saldwell?': 'Which formats does Saldwell create?',
  'PDF und E-Rechnung nach EN 16931: XRechnung 3.0 oder ZUGFeRD (PDF/A-3).': 'PDF and e-invoice under EN 16931: XRechnung 3.0 or ZUGFeRD (PDF/A-3).',
  'Kann ich Plus und Pro jederzeit kündigen?': 'Can I cancel Plus and Pro at any time?',
  'Ja, monatlich mit einem Klick. Dein Archiv bleibt 8 Jahre kostenlos lesbar.': 'Yes, monthly with one click. Your archive stays readable for free for 8 years.',
  'Wann kommen Plus und Pro?': 'When will Plus and Pro launch?',
  'Beide sind in Vorbereitung. Deine Daten aus der kostenlosen Version nimmst du mit.': 'Both are in the works. You can take your data from the free version with you.',
  'Rechnung raus. Kopf frei.': 'Invoice sent. Mind clear.',
  'Rechnungen nach deutschem Recht und EU-Norm. Gemacht in Berlin.': 'Invoices under German law and EU standard. Made in Berlin.',
  'aria-label="Seiten"': 'aria-label="Pages"', 'aria-label="Rechtliches"': 'aria-label="Legal"',
  'Zur App': 'Open the app', '>Impressum<': '>Legal notice (German)<', '>Datenschutz<': '>Privacy policy (German)<',
 },
 'tr': {
  'E-Rechnung in 2 Minuten, kostenlos im Browser | Saldwell': '2 dakikada e-fatura, tarayıcıda ücretsiz | Saldwell',
  'E-Rechnungen (XRechnung, ZUGFeRD) in 2 Minuten. Vor dem Versand geprüft, kostenlos im Browser, ohne Anmeldung.': 'Almanya için e-faturalar (XRechnung, ZUGFeRD) 2 dakikada. Göndermeden önce kontrol edilir, tarayıcıda ücretsiz, kayıt gerekmez.',
  'Saldwell: In 2 Minuten zur fertigen E-Rechnung': 'Saldwell: 2 dakikada hazır e-fatura',
  'Vor dem Versand geprüft. Kostenlos im Browser, ohne Anmeldung.': 'Göndermeden önce kontrol edilir. Tarayıcıda ücretsiz, kayıt gerekmez.',
  'Rechnungen und E-Rechnungen (XRechnung, ZUGFeRD) nach deutschem Recht und EU-Norm, kostenlos im Browser.': 'Alman hukuku ve AB standardına uygun faturalar ve e-faturalar (XRechnung, ZUGFeRD), tarayıcıda ücretsiz.',
  'Zum Inhalt springen': 'İçeriğe geç',
  'Saldwell Startseite': 'Saldwell ana sayfa',
  'Hauptnavigation': 'Ana menü',
  'Funktionen': 'Özellikler', 'Wechseln': 'Geçiş', '>E-Rechnung<': '>E-fatura<', '>Preise<': '>Fiyatlar<',
  'Kostenlos Rechnung schreiben': 'Ücretsiz fatura oluştur',
  'Kostenlos starten': 'Ücretsiz başla',
  'Dunkles Design einschalten': 'Koyu temayı aç',
  'Menü öffnen': 'Menüyü aç',
  'Sprache wählen: Deutsch': 'Dil seç: Türkçe',
  'Bereit für die E-Rechnungspflicht': 'E-fatura zorunluluğuna hazır',
  'In 2 Minuten zur fertigen E&#8209;Rechnung.': '2 dakikada hazır e‑fatura.',
  'Geprüft vor dem Versand, damit sie beim ersten Mal stimmt.': 'Göndermeden önce kontrol edilir, ilk seferde doğru olur.',
  'Ohne Anmeldung': 'Kayıt gerekmez', 'XRechnung und ZUGFeRD': 'XRechnung ve ZUGFeRD', 'Unbegrenzt kostenlos': 'Sınırsız ücretsiz',
  'Saldwell im Browser: links die Kundendaten, rechts die Live-Vorschau der Rechnung mit GiroCode.': 'Tarayıcıda Saldwell: solda müşteri bilgileri, sağda GiroCode ile canlı fatura önizlemesi.',
  'Saldwell auf dem Handy: Vorschau der Rechnung mit Rechnungsbetrag 1.495,99 Euro.': 'Telefonda Saldwell: 1.495,99 Euro tutarlı fatura önizlemesi.',
  '>Geprüft<': '>Kontrol edildi<', '0 Fehler': '0 hata',
  'Echte Ansicht der App mit Beispieldaten.': 'Örnek verilerle uygulamanın gerçek görünümü.',
  'Formate und Standards': 'Formatlar ve standartlar', 'Ohne Tracking': 'Takip yok',
  'Alles, was eine Rechnung braucht.': 'Bir faturanın ihtiyacı olan her şey.',
  'Und nichts, was du nicht brauchst.': 'Ve ihtiyacın olmayan hiçbir şey.',
  'Prüfung vor dem Versand': 'Göndermeden önce kontrol',
  'Fehlt eine Pflichtangabe nach § 14 UStG, sagt Saldwell es dir in einem Satz.': 'Alman KDV kanununa göre zorunlu bir bilgi eksikse, Saldwell bunu tek cümleyle söyler.',
  'Beide E-Rechnungsformate, geprüft mit dem amtlichen KoSIT-Validator.': 'İki e-fatura formatı, resmi KoSIT doğrulayıcısıyla kontrol edilir.',
  'Jeder Steuerfall': 'Her vergi durumu',
  '19 %, 7 %, Reverse-Charge und Kleinunternehmer nach § 19.': '%19, %7, ters ibraz (reverse charge) ve küçük işletme muafiyeti.',
  'GiroCode auf der Rechnung': 'Faturada GiroCode',
  'Dein Kunde scannt und überweist. Ohne Tippfehler.': 'Müşterin tarar ve öder. Yazım hatası olmadan.',
  'Festschreibung nach GoBD': 'GoBD’ye göre kilitleme',
  'Versendete Rechnungen sind gesperrt. Änderungen nur per Korrektur.': 'Gönderilen faturalar kilitlenir. Değişiklik sadece düzeltme faturasıyla.',
  'Daten bleiben bei dir': 'Verilerin sende kalır',
  'Gespeichert in deinem Browser. Kein Konto, kein Tracking.': 'Tarayıcında saklanır. Hesap yok, takip yok.',
  'Genervt von Preiserhöhungen und Laufzeiten?': 'Zamlardan ve uzun sözleşmelerden bıktın mı?',
  'aria-label="Vergleich"': 'aria-label="Karşılaştırma"',
  'Oft woanders': 'Çoğu yerde', 'Bei Saldwell': 'Saldwell’de',
  '>Preis<': '>Fiyat<', 'steigt nach einem Jahr': 'bir yıl sonra artar', '24 Monate garantiert': '24 ay garantili',
  '>Kostenlos<': '>Ücretsiz plan<', '3 bis 4 Rechnungen': '3 ila 4 fatura', 'unbegrenzt im Browser': 'tarayıcıda sınırsız',
  'Kündigen': 'İptal', 'Laufzeit und Formular': 'süre ve form', 'monatlich, ein Klick': 'aylık, tek tıkla',
  'Archiv danach': 'Sonrasında arşiv', 'kostet extra': 'ek ücretli', '8 Jahre kostenlos': '8 yıl ücretsiz',
  'Die E-Rechnungspflicht kommt. Du bist bereit.': 'E-fatura zorunlu oluyor. Sen hazırsın.',
  '>heute<': '>bugün<',
  'Alle Firmen müssen E-Rechnungen <strong>empfangen</strong>.': 'Tüm firmalar e-fatura <strong>alabilmeli</strong>.',
  '<strong>Senden</strong> ab 800.000 € Umsatz.': '800.000 € ciro üzeri <strong>gönderim</strong>.',
  '<strong>Senden</strong> für alle Firmen.': 'Tüm firmalar için <strong>gönderim</strong>.',
  'Rechnungen zwischen Unternehmen in Deutschland. Keine Steuerberatung. Quelle:': 'Almanya’da firmalar arası faturalar. Vergi danışmanlığı değildir. Kaynak:',
  '>Bundesfinanzministerium<': '>Alman Maliye Bakanlığı<',
  'Kostenlos anfangen. Fair bleiben.': 'Ücretsiz başla. Adil kal.',
  'Monatlich kündbar. Alle Preise zzgl. USt.': 'Aylık iptal edilebilir. Tüm fiyatlara KDV eklenir.',
  'aria-label="Abrechnung"': 'aria-label="Ödeme dönemi"', '>Monatlich<': '>Aylık<', 'Jährlich': 'Yıllık',
  'Für alle, die einfach Rechnungen schreiben.': 'Sadece fatura yazmak isteyen herkes için.',
  'für immer': 'süresiz', 'Unbegrenzt Rechnungen im Browser': 'Tarayıcıda sınırsız fatura',
  'Prüfung vor dem Versand<': 'Göndermeden önce kontrol<', 'E-Rechnungen lesen': 'E-fatura okuma',
  'Beliebt': 'Popüler', 'Für Selbstständige mit Archiv und Versand.': 'Arşiv ve gönderim isteyen serbest çalışanlar için.',
  '/ Monat': '/ ay', 'monatlich abgerechnet': 'aylık faturalandırılır', 'pro Jahr': 'yıllık', 'Bald verfügbar': 'Yakında',
  'Alles aus Free, dazu:': 'Free’deki her şey, ayrıca:', 'Archiv in der Cloud, 8 Jahre nach GoBD': 'Bulutta arşiv, GoBD’ye göre 8 yıl',
  'Versand per E-Mail mit Zahlstatus': 'Ödeme durumuyla e-posta gönderimi', 'Angebote, Serienrechnungen, Erinnerungen': 'Teklifler, tekrarlayan faturalar, hatırlatmalar',
  'Antwort von Menschen am nächsten Werktag': 'Ertesi iş günü gerçek insanlardan yanıt',
  'Für Teams und Steuerberatung.': 'Ekipler ve mali müşavirler için.', 'Alles aus Plus, dazu:': 'Plus’taki her şey, ayrıca:',
  '3 Nutzer, bis zu 3 Firmen': '3 kullanıcı, en fazla 3 firma', 'Zugang für Steuerberatung, DATEV-Export': 'Mali müşavir erişimi, DATEV aktarımı',
  'Mahnungen mit Verzugszinsen': 'Gecikme faizli ihtarlar', 'Persönlicher Umzug aus deinem alten Programm': 'Eski programından kişisel taşıma',
  'Gründerpreis:': 'Kurucu fiyatı:', 'Die ersten 100 Kunden zahlen für Plus 4,99 € im Monat (jährlich), dauerhaft.': 'İlk 100 müşteri Plus için ayda 4,99 € öder (yıllık), kalıcı olarak.',
  'Häufige Fragen': 'Sık sorulan sorular', 'Noch etwas offen?': 'Başka sorun mu var?',
  'Ist Saldwell wirklich kostenlos?': 'Saldwell gerçekten ücretsiz mi?',
  'Ja. Im Browser unbegrenzt, ohne Anmeldung und ohne Werbung auf deinen Rechnungen.': 'Evet. Tarayıcıda sınırsız, kayıt olmadan ve faturalarında reklam olmadan.',
  'Wo liegen meine Daten?': 'Verilerim nerede saklanıyor?',
  'Nur in deinem Browser. Eine Sicherung lädst du jederzeit als Datei herunter.': 'Sadece tarayıcında. İstediğin zaman yedek dosyası indirebilirsin.',
  'Welche Formate erstellt Saldwell?': 'Saldwell hangi formatları oluşturur?',
  'PDF und E-Rechnung nach EN 16931: XRechnung 3.0 oder ZUGFeRD (PDF/A-3).': 'PDF ve EN 16931’e göre e-fatura: XRechnung 3.0 veya ZUGFeRD (PDF/A-3).',
  'Kann ich Plus und Pro jederzeit kündigen?': 'Plus ve Pro’yu istediğim zaman iptal edebilir miyim?',
  'Ja, monatlich mit einem Klick. Dein Archiv bleibt 8 Jahre kostenlos lesbar.': 'Evet, aylık ve tek tıkla. Arşivin 8 yıl boyunca ücretsiz okunabilir kalır.',
  'Wann kommen Plus und Pro?': 'Plus ve Pro ne zaman geliyor?',
  'Beide sind in Vorbereitung. Deine Daten aus der kostenlosen Version nimmst du mit.': 'İkisi de hazırlanıyor. Ücretsiz sürümdeki verilerini yanında götürürsün.',
  'Rechnung raus. Kopf frei.': 'Fatura gitti. Kafa rahat.',
  'Rechnungen nach deutschem Recht und EU-Norm. Gemacht in Berlin.': 'Alman hukuku ve AB standardına uygun faturalar. Berlin’de yapıldı.',
  'aria-label="Seiten"': 'aria-label="Sayfalar"', 'aria-label="Rechtliches"': 'aria-label="Yasal"',
  'Zur App': 'Uygulamaya git', '>Impressum<': '>Künye (Almanca)<', '>Datenschutz<': '>Gizlilik (Almanca)<',
 },
}
META = {
 'en': dict(lang='en', locale='en_GB', url='https://saldwell.com/', flag='gb', code='EN'),
 'tr': dict(lang='tr', locale='tr_TR', url='https://saldwell.com/tr/', flag='tr', code='TR'),
}
src = open(SRC, encoding='utf-8').read()
for lang, table in T.items():
    m = META[lang]; s = src
    # JSON-LD nach Übersetzung neu aufbauen
    ld_m = re.search(r'<script type="application/ld\+json">(.*?)</script>', s, re.S)
    ld = json.loads(ld_m.group(1))
    def tr(x):
        return table.get(x, x)
    ld[0]['description'] = tr(ld[0]['description']); ld[0]['url'] = m['url']
    for q in ld[1]['mainEntity']:
        q['name'] = tr(q['name']); q['acceptedAnswer']['text'] = tr(q['acceptedAnswer']['text'])
    s = s[:ld_m.start(1)] + '\x00LD\x00' + s[ld_m.end(1):]
    for de in sorted(table, key=len, reverse=True):
        s = s.replace(de, table[de])
    s = s.replace('\x00LD\x00', json.dumps(ld, ensure_ascii=False))
    s = s.replace('<html lang="de">', f'<html lang="{m["lang"]}">')
    s = s.replace('<link rel="canonical" href="https://saldwell.com/de/">', f'<link rel="canonical" href="{m["url"]}">')
    s = s.replace('<meta property="og:url" content="https://saldwell.com/de/">', f'<meta property="og:url" content="{m["url"]}">')
    s = s.replace('<meta property="og:locale" content="de_DE">', f'<meta property="og:locale" content="{m["locale"]}">')
    # Umschalter: aktuelle Sprache markieren
    s = s.replace(' aria-current="true"', '')
    s = s.replace(f'hreflang="{lang}" lang="{lang}"', f'hreflang="{lang}" lang="{lang}" aria-current="true"')
    s = s.replace('<summary aria-label', '<summary aria-label', 1)
    s = re.sub(r'(<summary[^>]*>)<img src="/assets/img/flag-de.svg" alt="" width="20" height="14"><span class="lang-code">DE</span>',
               rf'\1<img src="/assets/img/flag-{m["flag"]}.svg" alt="" width="20" height="14"><span class="lang-code">{m["code"]}</span>', s)
    s = s.replace('<a href="/de/" class="logo"', '<a href="%s" class="logo"' % ('/' if lang == 'en' else '/tr/'))
    out = 'index.html' if lang == 'en' else 'tr/index.html'
    import os; os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
    open(out, 'w', encoding='utf-8').write(s)
    left = [x for x in re.findall(r'>([^<>]*[äöüßÄÖÜ][^<>]*)<', s)]
    print(lang, out, 'verbleibend mit Umlaut:', left[:12])
