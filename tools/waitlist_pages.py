#!/usr/bin/env python3
"""Erzeugt die statischen Seiten der Warteliste (DE, EN, TR): Formular, Mail prüfen, bestätigt, abgemeldet, Fehler.

Aufruf im Repo-Ordner:  python3 tools/waitlist_pages.py
Header und Footer entsprechen de/index.html (Stand 04.12.2026). Texte hier ändern, dann neu erzeugen.
"""
from html import escape
from pathlib import Path
import json

from applinks import with_lang  # Links in die Konto-App bekommen ?lang= der Seite
from icons import ICONS  # Lucide-Formen (ISC)

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://saldwell.com"
DE_SITE = "https://saldwell.de"  # deutsche Seiten laufen unter saldwell.de, ohne /de davor


def full(lang, page):
    """Absolute Adresse einer Wartelisten-Seite (DE unter saldwell.de, EN/TR unter saldwell.com)."""
    path = PATHS[lang][page]
    return DE_SITE + path[3:] if lang == "de" else SITE + path


PATHS = {
    "de": {"form": "/de/warteliste/", "check": "/de/warteliste/pruefen/", "confirmed": "/de/warteliste/bestaetigt/", "unsubscribed": "/de/warteliste/abgemeldet/", "error": "/de/warteliste/fehler/"},
    "en": {"form": "/waitlist/", "check": "/waitlist/check/", "confirmed": "/waitlist/confirmed/", "unsubscribed": "/waitlist/unsubscribed/", "error": "/waitlist/error/"},
    "tr": {"form": "/tr/bekleme-listesi/", "check": "/tr/bekleme-listesi/kontrol/", "confirmed": "/tr/bekleme-listesi/onaylandi/", "unsubscribed": "/tr/bekleme-listesi/cikis/", "error": "/tr/bekleme-listesi/hata/"},
}
HOME = {"de": "/de/", "en": "/", "tr": "/tr/"}
LOCALE = {"de": "de_DE", "en": "en_GB", "tr": "tr_TR"}
FLAG = {"de": "flag-de.svg", "en": "flag-gb.svg", "tr": "flag-tr.svg"}
LANG_NAME = {"de": "Deutsch", "en": "English", "tr": "Türkçe"}

UI = {
    "de": {
        "skip": "Zum Inhalt springen", "home": "Saldwell Startseite", "mainnav": "Hauptnavigation",
        "nav": [("funktionen", "Funktionen"), ("e-rechnung", "E-Rechnung"), ("preise", "Preise"), ("faq", "FAQ"), ("kontakt", "Kontakt")],
        "navcta": "Kostenlos Rechnung schreiben", "headcta": "Kostenlos starten", "langlabel": "Sprache wählen: Deutsch",
        "theme": "Dunkles Design einschalten", "menu": "Menü öffnen",
        "claim": "Rechnungen nach deutschem Recht und EU-Norm. Gemacht in Berlin.", "pages": "Seiten", "legal": "Rechtliches",
        "foot": [("funktionen", "Funktionen"), ("preise", "Preise"), ("faq", "FAQ"), ("kontakt", "Kontakt")], "toapp": "Zur App",
        "imprint": "Impressum", "privacy": "Datenschutz",
    },
    "en": {
        "skip": "Skip to content", "home": "Saldwell home", "mainnav": "Main navigation",
        "nav": [("funktionen", "Features"), ("e-rechnung", "E-invoicing"), ("preise", "Pricing"), ("faq", "FAQ"), ("kontakt", "Contact")],
        "navcta": "Write an invoice for free", "headcta": "Start for free", "langlabel": "Choose language: English",
        "theme": "Switch to dark mode", "menu": "Open menu",
        "claim": "Invoices under German law and EU standard. Made in Berlin.", "pages": "Pages", "legal": "Legal",
        "foot": [("funktionen", "Features"), ("preise", "Pricing"), ("faq", "FAQ"), ("kontakt", "Contact")], "toapp": "Open the app",
        "imprint": "Legal notice", "privacy": "Privacy policy",
    },
    "tr": {
        "skip": "İçeriğe geç", "home": "Saldwell ana sayfa", "mainnav": "Ana menü",
        "nav": [("funktionen", "Özellikler"), ("e-rechnung", "E-fatura"), ("preise", "Fiyatlar"), ("faq", "FAQ"), ("kontakt", "İletişim")],
        "navcta": "Ücretsiz fatura oluşturun", "headcta": "Ücretsiz başlayın", "langlabel": "Dil seçin: Türkçe",
        "theme": "Koyu temayı açın", "menu": "Menüyü açın",
        "claim": "Alman hukuku ve AB standardına uygun faturalar. Berlin’de yapıldı.", "pages": "Sayfalar", "legal": "Yasal",
        "foot": [("funktionen", "Özellikler"), ("preise", "Fiyatlar"), ("faq", "SSS"), ("kontakt", "İletişim")], "toapp": "Uygulamaya gidin",
        "imprint": "Künye", "privacy": "Gizlilik",
    },
}

ARROW = '<svg class="arr" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.75" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>'
# Preise inkl. USt. pro Monat. Gründerpreis gilt bei jährlicher Zahlung, dauerhaft für die ersten 100 (Surhay, 04.12.2026).
# Monatlich zahlen: Gründerpreis 1 € mehr als jährlich (Surhay, 04.12.2026).
PRICES = {"plus": {"founder": 2.99, "founder_m": 3.99, "yearly": 5.99, "monthly": 8.99, "year_total": 35.99}, "pro": {"founder": 3.99, "founder_m": 4.99, "yearly": 11.99, "monthly": 17.99, "year_total": 47.99}}


def eur(lang, x):
    return f"€{x:.2f}" if lang == "en" else f"{x:.2f}".replace(".", ",") + " €"


CHECK = '<svg viewBox="0 0 24 24" width="14" height="14" stroke-width="2" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'

# --- Texte der Formularseite -------------------------------------------------------------------
FORM = {
    "de": {
        "title": "Warteliste für Saldwell Plus und Pro | Saldwell",
        "desc": "Tragen Sie sich für Saldwell Plus und Pro ein. Die ersten 100 bestätigten Anmeldungen auf der Warteliste bekommen den Gründerpreis: Plus für 2,99 €, Pro für 3,99 € im Monat bei jährlicher Zahlung.",
        "ogtitle": "Warteliste für Saldwell Plus und Pro",
        "pill": "Plus und Pro kommen bald",
        "h1": "Sichern Sie sich den Gründerpreis.",
        "lead": "Die ersten 100 bestätigten Anmeldungen zahlen dauerhaft weniger. Heute eintragen, später entscheiden.",
        "founder_label": "Gründerpreis",
        "offer_label": {"plus": "Gründerpreis für Plus", "pro": "Gründerpreis für Pro", "unsure": "Gründerpreise"}, "offer_instead": "statt", "offer_per": "im Monat, jährlich bezahlt. Dauerhaft für die ersten 100.",
        "offer_per_monthly": "im Monat. Jederzeit kündbar. Dauerhaft für die ersten 100.", "offer_nudge": "Jährlich sogar nur {price} im Monat.", "offer_switch": "Jährlich wählen", "perks": ["Jetzt nichts bezahlen", "Kein Abo, keine Verpflichtung", "Abmelden mit einem Klick"],
        # FREIGABE durch Surhay: Formulierung Gründerpreis
        "founder": "Die ersten 100 bestätigten Anmeldungen auf der Warteliste sichern sich den Gründerpreis: Plus für 2,99 €, Pro für 3,99 € im Monat bei jährlicher Zahlung, dauerhaft.",
        "count": "Noch {free} von 100 Gründerplätzen frei", "count_full": "Alle 100 Gründerplätze sind vergeben. Sie können sich trotzdem eintragen.",
        "plans_h": "Was Sie erwartet",
        "card_per": "/ Monat", "card_year": "Gründerpreis: {y} im Jahr", "card_month": "Monatlich bezahlt: {f} statt {n}", "card_normal": "Normalpreis", "card_pick": "Unsere Empfehlung",
        "plus_for": "Für Selbstständige, die Zeit sparen wollen.", "pro_for": "Für Teams und mehrere Firmen.",
        "plus_list": ["Per E-Mail senden", "Sehen, wer bezahlt hat", "Angebote und Erinnerungen", "Archiv für 8 Jahre", "Hilfe von echten Menschen"],
        "pro_list": ["Alles aus Plus", "3 Nutzer und 3 Firmen", "Zugang für Steuerberater", "Mahnungen automatisch", "Umzug durch uns"],
        "vat": "Alle Preise inkl. USt. Monatlich kündbar.",
        "form_h": "Auf die Warteliste",
        "email": "E-Mail", "name": "Name", "name_ac": "name",
        "plan_q": "Welcher Plan interessiert Sie?", "plan_opts": [("plus", "Plus"), ("pro", "Pro"), ("unsure", "Noch unsicher")],
        "bill_q": "Wie möchten Sie zahlen?", "bill_opts": [("yearly", "Jährlich"), ("monthly", "Monatlich")],
        "consent": 'Ja, ich möchte per E-Mail zum Start und zum Gründerpreis informiert werden. Abmelden geht jederzeit. <a href="/datenschutz.html#warteliste">Datenschutz</a>',
        "submit": "Gründerpreis sichern", "submit_full": "Auf die Warteliste",
        "note": "Sie bekommen gleich eine E-Mail mit einem Link. Erst nach dem Klick stehen Sie auf der Liste.",
        "msgs": {
            "recent": "Wir haben Ihnen gerade schon eine Mail geschickt. Bitte sehen Sie auch im Spam-Ordner nach.",
            "email": "Bitte geben Sie eine gültige E-Mail-Adresse ein.",
            "name": "Bitte geben Sie Ihren Namen ein.",
            "consent": "Bitte bestätigen Sie noch die Einwilligung.",
            "rate": "Zu viele Versuche in kurzer Zeit. Bitte versuchen Sie es später noch einmal.",
            "err": "Das hat leider nicht geklappt. Bitte versuchen Sie es später noch einmal oder schreiben Sie uns an kontakt@saldwell.com.",
            "sending": "Wird gesendet …",
        },
        "faq_h": "Gut zu wissen",
        "faq": [
            ("Kostet die Warteliste etwas?", "Nein. Sie gehen keine Verpflichtung ein. Ein Abo schließen Sie später nur ab, wenn Sie es selbst möchten."),
            ("Wie funktioniert der Gründerpreis?", "Die ersten 100 bestätigten Anmeldungen auf der Warteliste bekommen Plus für 2,99 € oder Pro für 3,99 € im Monat bei jährlicher Zahlung, bei monatlicher Zahlung 3,99 € oder 4,99 €, dauerhaft. Bestätigt ist Ihre Anmeldung, sobald Sie den Link in unserer E-Mail geklickt haben. Meldet sich jemand ab, rückt die nächste Anmeldung nach."),
            ("Was passiert mit meiner E-Mail-Adresse?", "Wir nutzen sie nur für Nachrichten zum Start von Plus und Pro. Mit einem Klick auf den Abmeldelink in jeder Mail löschen wir sie."),
            ("Kann ich Saldwell schon jetzt nutzen?", "Ja. Die kostenlose Version läuft im Browser, mit kostenlosem Konto. Ihre Daten nehmen Sie später mit."),
        ],
        "free_cta": "Kostenlos Rechnung schreiben",
    },
    "en": {
        "title": "Waitlist for Saldwell Plus and Pro | Saldwell",
        "desc": "Join the waitlist for Saldwell Plus and Pro. The first 100 confirmed sign-ups on the waitlist get the founder price: Plus for €2.99, Pro for €3.99 a month, billed yearly.",
        "ogtitle": "Waitlist for Saldwell Plus and Pro",
        "pill": "Plus and Pro are coming soon",
        "h1": "Lock in the founder price.",
        "lead": "The first 100 confirmed sign-ups pay less, for good. Join today, decide later.",
        "founder_label": "Founder price",
        "offer_label": {"plus": "Founder price for Plus", "pro": "Founder price for Pro", "unsure": "Founder prices"}, "offer_instead": "instead of", "offer_per": "a month, billed yearly. For good, for the first 100.",
        "offer_per_monthly": "a month. Cancel any time. For good, for the first 100.", "offer_nudge": "Billed yearly, only {price} a month.", "offer_switch": "Choose yearly", "perks": ["Pay nothing now", "No subscription, no commitment", "Unsubscribe with one click"],
        "founder": "The first 100 confirmed sign-ups on the waitlist get the founder price: Plus for €2.99, Pro for €3.99 a month, billed yearly, for good.",
        "count": "{free} of 100 founder spots left", "count_full": "All 100 founder spots are taken. You can still join the waitlist.",
        "plans_h": "What to expect",
        "card_per": "/ month", "card_year": "Founder price: {y} a year", "card_month": "Billed monthly: {f} instead of {n}", "card_normal": "Regular price", "card_pick": "Our pick",
        "plus_for": "For freelancers who want to save time.", "pro_for": "For teams and several businesses.",
        "plus_list": ["Send by email", "See who has paid", "Quotes and reminders", "8-year archive", "Help from real people"],
        "pro_list": ["Everything in Plus", "3 users and 3 businesses", "Tax adviser access", "Automatic dunning", "We move your data"],
        "vat": "All prices incl. VAT. Cancel monthly.",
        "form_h": "Join the waitlist",
        "email": "Email", "name": "Name", "name_ac": "name",
        "plan_q": "Which plan are you interested in?", "plan_opts": [("plus", "Plus"), ("pro", "Pro"), ("unsure", "Not sure yet")],
        "bill_q": "How would you like to pay?", "bill_opts": [("yearly", "Yearly"), ("monthly", "Monthly")],
        "consent": 'Yes, email me about the launch and the founder price. Unsubscribe any time. <a href="/privacy/#warteliste">Privacy</a>',
        "submit": "Claim founder price", "submit_full": "Join the waitlist",
        "note": "We will send you an email with a link. You are only on the list after you click it.",
        "msgs": {
            "recent": "We have just sent you an email. Please also check your spam folder.",
            "email": "Please enter a valid email address.",
            "name": "Please enter your name.",
            "consent": "Please tick the consent box.",
            "rate": "Too many attempts in a short time. Please try again later.",
            "err": "Sorry, that didn’t work. Please try again later or email us at kontakt@saldwell.com.",
            "sending": "Sending …",
        },
        "faq_h": "Good to know",
        "faq": [
            ("Does the waitlist cost anything?", "No. You are not committing to anything. You only take out a subscription later if you want to."),
            ("How does the founder price work?", "The first 100 confirmed sign-ups on the waitlist get Plus for €2.99 or Pro for €3.99 a month billed yearly, or €3.99 or €4.99 billed monthly, for good. Your sign-up is confirmed once you click the link in our email. If someone unsubscribes, the next sign-up moves up."),
            ("What happens to my email address?", "We only use it for news about the launch of Plus and Pro. One click on the unsubscribe link in any email deletes it."),
            ("Can I use Saldwell now?", "Yes. The free version runs in your browser with a free account. You can take your data with you later."),
        ],
        "free_cta": "Write an invoice for free",
    },
    "tr": {
        "title": "Saldwell Plus ve Pro için bekleme listesi | Saldwell",
        "desc": "Saldwell Plus ve Pro için bekleme listesine katılın. Bekleme listesindeki ilk 100 onaylı kayıt kurucu fiyatını alır: Plus ayda 2,99 €, Pro ayda 3,99 €, yıllık ödemeyle.",
        "ogtitle": "Saldwell Plus ve Pro için bekleme listesi",
        "pill": "Plus ve Pro yakında geliyor",
        "h1": "Kurucu fiyatını kaçırmayın.",
        "lead": "İlk 100 onaylı kayıt kalıcı olarak daha az öder. Bugün katılın, sonra karar verin.",
        "founder_label": "Kurucu fiyatı",
        "offer_label": {"plus": "Plus için kurucu fiyatı", "pro": "Pro için kurucu fiyatı", "unsure": "Kurucu fiyatları"}, "offer_instead": "yerine", "offer_per": "ayda, yıllık ödemeyle. İlk 100 kişiye kalıcı olarak.",
        "offer_per_monthly": "ayda. İstediğiniz zaman iptal edilebilir. İlk 100 kişiye kalıcı olarak.", "offer_nudge": "Yıllık ödemeyle ayda sadece {price}.", "offer_switch": "Yıllık seçin", "perks": ["Şimdi hiçbir şey ödemeyin", "Abonelik yok, yükümlülük yok", "Tek tıkla listeden çıkın"],
        "founder": "Bekleme listesindeki ilk 100 onaylı kayıt kurucu fiyatını alır: Plus ayda 2,99 €, Pro ayda 3,99 €, yıllık ödemeyle, kalıcı olarak.",
        "count": "100 kurucu yerinden {free} tanesi boş", "count_full": "100 kurucu yerinin hepsi doldu. Yine de listeye katılabilirsiniz.",
        "plans_h": "Sizi neler bekliyor",
        "card_per": "/ ay", "card_year": "Kurucu fiyatı: yılda {y}", "card_month": "Aylık ödemede: {n} yerine {f}", "card_normal": "Normal fiyat", "card_pick": "Önerimiz",
        "plus_for": "Zaman kazanmak isteyen serbest çalışanlar için.", "pro_for": "Ekipler ve birden fazla firma için.",
        "plus_list": ["E-postayla gönderin", "Kimin ödediğini görün", "Teklifler ve hatırlatmalar", "8 yıllık arşiv", "Gerçek insanlardan destek"],
        "pro_list": ["Plus’taki her şey", "3 kullanıcı ve 3 firma", "Mali müşavir erişimi", "Otomatik ihtarlar", "Verilerinizi biz taşırız"],
        "vat": "Tüm fiyatlara KDV dahildir. Aylık iptal edilebilir.",
        "form_h": "Bekleme listesine katılın",
        "email": "E-posta", "name": "Ad soyad", "name_ac": "name",
        "plan_q": "Hangi plan ilginizi çekiyor?", "plan_opts": [("plus", "Plus"), ("pro", "Pro"), ("unsure", "Henüz emin değilim")],
        "bill_q": "Nasıl ödemek istersiniz?", "bill_opts": [("yearly", "Yıllık"), ("monthly", "Aylık")],
        "consent": 'Evet, başlangıç ve kurucu fiyatı hakkında e-postayla bilgilendirilmek istiyorum. İstediğim zaman çıkabilirim. <a href="/tr/gizlilik/#warteliste">Gizlilik</a>',
        "submit": "Kurucu fiyatını alın", "submit_full": "Listeye katılın",
        "note": "Size bir bağlantı içeren bir e-posta göndereceğiz. Listeye ancak tıkladıktan sonra eklenirsiniz.",
        "msgs": {
            "recent": "Size az önce zaten bir e-posta gönderdik. Lütfen spam klasörüne de bakın.",
            "email": "Lütfen geçerli bir e-posta adresi girin.",
            "name": "Lütfen adınızı girin.",
            "consent": "Lütfen onay kutusunu işaretleyin.",
            "rate": "Kısa sürede çok fazla deneme. Lütfen daha sonra tekrar deneyin.",
            "err": "Maalesef olmadı. Lütfen daha sonra tekrar deneyin ya da kontakt@saldwell.com adresine yazın.",
            "sending": "Gönderiliyor …",
        },
        "faq_h": "Bilmekte fayda var",
        "faq": [
            ("Bekleme listesi ücretli mi?", "Hayır. Hiçbir yükümlülüğe girmiyorsunuz. Abonelik ancak sonra siz isterseniz başlar."),
            ("Kurucu fiyatı nasıl işliyor?", "Bekleme listesindeki ilk 100 onaylı kayıt Plus’ı ayda 2,99 €’ya, Pro’yu ayda 3,99 €’ya alır (yıllık ödeme; aylık ödemede 3,99 € ve 4,99 €), kalıcı olarak. E-postamızdaki bağlantıya tıkladığınızda kaydınız onaylanır. Biri listeden çıkarsa sıradaki kayıt yer kazanır."),
            ("E-posta adresime ne olacak?", "Onu yalnızca Plus ve Pro’nun başlangıcıyla ilgili haberler için kullanırız. Her e-postadaki çıkış bağlantısına tek tıkla onu sileriz."),
            ("Saldwell’i şimdiden kullanabilir miyim?", "Evet. Ücretsiz sürüm tarayıcıda, ücretsiz bir hesapla çalışır. Verilerinizi daha sonra yanınızda götürürsünüz."),
        ],
        "free_cta": "Ücretsiz fatura oluşturun",
    },
}

# Fehlertexte für Formularfehler ohne JavaScript (Weiterleitung auf #fehler-<code>, per CSS :target sichtbar)
NOJS_ERRORS = {"email": "email", "name": "name", "consent": "consent", "rate": "rate", "plan": "err", "send": "err", "server": "err", "origin": "err", "method": "err"}

# --- Texte der Unterseiten ---------------------------------------------------------------------
SUB = {
    "de": {
        "check": ("Bitte prüfen Sie Ihr Postfach | Saldwell", "Fast geschafft.", ["Bitte bestätigen Sie den Link in Ihrer E-Mail. Erst dann stehen Sie auf der Warteliste.", "Keine Mail da? Sehen Sie auch im Spam-Ordner nach. Der Link gilt 7 Tage."]),
        "confirmed": ("Sie sind auf der Warteliste | Saldwell", "Sie sind auf der Warteliste.", ["Wir schreiben Ihnen, sobald Plus und Pro starten. Bis dahin können Sie Saldwell kostenlos nutzen."]),
        # FREIGABE durch Surhay: Formulierung Gründerplatz
        "rank": "Sie sind Nummer {n} von 100. Damit haben Sie sich den Gründerpreis gesichert: Plus für 2,99 € oder Pro für 3,99 € im Monat bei jährlicher Zahlung, dauerhaft.",
        "unsubscribed": ("Sie sind abgemeldet | Saldwell", "Sie sind abgemeldet.", ["Wir haben Ihre E-Mail-Adresse von der Warteliste gelöscht. Sie bekommen dazu keine Mails mehr von uns."]),
        "error": ("Link funktioniert nicht | Saldwell", "Dieser Link funktioniert nicht.", ["Vielleicht ist er abgelaufen (Bestätigungslinks gelten 7 Tage) oder wurde nicht vollständig kopiert. Fordern Sie einfach einen neuen Link an."]),
        "resend": "Neuen Link anfordern",
        "resent": "Wenn diese Adresse auf der Warteliste steht, ist eine neue Mail unterwegs. Bitte sehen Sie auch im Spam-Ordner nach.",
        "server": "Gerade gibt es ein technisches Problem. Bitte versuchen Sie es später noch einmal.",
        "again": "Noch einmal eintragen", "back": "Zur Startseite",
    },
    "en": {
        "check": ("Please check your inbox | Saldwell", "Almost done.", ["Please confirm the link in your email. Only then are you on the waitlist.", "No email? Please also check your spam folder. The link is valid for 7 days."]),
        "confirmed": ("You are on the waitlist | Saldwell", "You are on the waitlist.", ["We will email you as soon as Plus and Pro launch. Until then you can use Saldwell for free."]),
        "rank": "You are number {n} of 100. That means you have secured the founder price: Plus for €2.99 or Pro for €3.99 a month, billed yearly, for good.",
        "unsubscribed": ("You have unsubscribed | Saldwell", "You have unsubscribed.", ["We have deleted your email address from the waitlist. You will not get any more emails from us about it."]),
        "error": ("This link does not work | Saldwell", "This link does not work.", ["It may have expired (confirmation links are valid for 7 days) or was not copied completely. Just request a new link."]),
        "resend": "Request a new link",
        "resent": "If this address is on the waitlist, a new email is on its way. Please also check your spam folder.",
        "server": "There is a technical problem right now. Please try again later.",
        "again": "Sign up again", "back": "Back to the home page",
    },
    "tr": {
        "check": ("Lütfen e-postanızı kontrol edin | Saldwell", "Neredeyse bitti.", ["Lütfen e-postanızdaki bağlantıyı onaylayın. Ancak o zaman bekleme listesinde olursunuz.", "E-posta gelmedi mi? Lütfen spam klasörüne de bakın. Bağlantı 7 gün geçerlidir."]),
        "confirmed": ("Bekleme listesindesiniz | Saldwell", "Bekleme listesindesiniz.", ["Plus ve Pro başlar başlamaz size yazacağız. O zamana kadar Saldwell’i ücretsiz kullanabilirsiniz."]),
        "rank": "Sıranız: {n} / 100. Böylece kurucu fiyatını güvenceye aldınız: Plus ayda 2,99 € ya da Pro ayda 3,99 €, yıllık ödemeyle, kalıcı olarak.",
        "unsubscribed": ("Listeden çıktınız | Saldwell", "Listeden çıktınız.", ["E-posta adresinizi bekleme listesinden sildik. Bu konuda bizden artık e-posta almayacaksınız."]),
        "error": ("Bu bağlantı çalışmıyor | Saldwell", "Bu bağlantı çalışmıyor.", ["Süresi dolmuş olabilir (onay bağlantıları 7 gün geçerlidir) ya da eksik kopyalanmış olabilir. Yeni bir bağlantı isteyebilirsiniz."]),
        "resend": "Yeni bağlantı isteyin",
        "resent": "Bu adres bekleme listesindeyse yeni bir e-posta yolda. Lütfen spam klasörüne de bakın.",
        "server": "Şu anda teknik bir sorun var. Lütfen daha sonra tekrar deneyin.",
        "again": "Yeniden katılın", "back": "Ana sayfaya dönün",
    },
}

for _l in ("de", "en", "tr"):
    # Statuszeile mit JavaScript sagt dasselbe wie die Seite "Mail prüfen" ohne JavaScript (Überschrift und beide Absätze).
    _t, _h1, _ps = SUB[_l]["check"]
    FORM[_l]["msgs"]["ok"] = " ".join([_h1] + _ps)


def head(lang, page, title, desc, index):
    url = full(lang, page)
    alts = "\n".join(f'  <link rel="alternate" hreflang="{l}" href="{full(l, page)}">' for l in ("de", "en", "tr"))
    return f"""<!doctype html>
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{escape(title)}</title>
  <meta name="description" content="{escape(desc)}">
  <meta name="robots" content="{'index, follow' if index else 'noindex, follow'}">
  <link rel="canonical" href="{url}">
{alts}
  <link rel="alternate" hreflang="x-default" href="{full('en', page)}">
  <meta name="theme-color" content="#0F6E63">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="{LOCALE[lang]}">
  <meta property="og:site_name" content="Saldwell">
  <meta property="og:title" content="{escape(title.split(' | ')[0])}">
  <meta property="og:description" content="{escape(desc)}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{SITE}/assets/img/og.png">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preload" href="/assets/fonts/schibsted-grotesk-var.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/tokens.css?v=12">
  <link rel="stylesheet" href="/css/site.css?v=32">
  <link rel="stylesheet" href="/css/pages/warteliste.css?v=10">
  <script src="/js/theme.js?v=11"></script>
  <script src="/js/site.js?v=22" defer></script>
  <script src="/js/waitlist.js?v=8" defer></script>
</head>
"""


def header(lang, page):
    u = UI[lang]
    home = HOME[lang]
    nav = "\n".join(f'          <li><a href="{home}#{a}">{escape(t)}</a></li>' for a, t in u["nav"])
    langs = "\n".join(
        f'            <li><a href="{full(l, page)}" hreflang="{l}" lang="{l}"{" aria-current=\"true\"" if l == lang else ""}><img src="/assets/img/{FLAG[l]}" alt="" width="20" height="14">{LANG_NAME[l]}</a></li>'
        for l in ("de", "en", "tr"))
    return f"""<body>
  <a class="skip-link" href="#main">{escape(u['skip'])}</a>

  <header class="site-header" data-header>
    <div class="wrap header-inner">
      <a href="{home}" class="logo" aria-label="{escape(u['home'])}">
        <img src="/assets/img/logo-mark.svg" alt="" width="28" height="28">
        <span>Saldwell</span>
      </a>
      <nav class="main-nav" id="main-nav" aria-label="{escape(u['mainnav'])}" data-nav>
        <ul>
{nav}
          <li class="nav-cta"><a class="btn btn-primary" href="https://app.saldwell.com/konto/registrieren.html">{escape(u['navcta'])}</a></li>
        </ul>
      </nav>
      <div class="header-actions">
        <details class="lang" data-lang>
          <summary aria-label="{escape(u['langlabel'])}"><img src="/assets/img/{FLAG[lang]}" alt="" width="20" height="14"><span class="lang-code">{lang.upper()}</span></summary>
          <ul class="lang-menu">
{langs}
          </ul>
        </details>
        <button class="icon-btn" type="button" data-theme-toggle aria-label="{escape(u['theme'])}">
          <svg class="i-moon" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.75" aria-hidden="true"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg>
          <svg class="i-sun" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.75" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
        </button>
        <a class="btn btn-primary btn-sm header-cta" href="https://app.saldwell.com/konto/registrieren.html">{escape(u['headcta'])}</a>
        <button class="icon-btn menu-btn" type="button" aria-expanded="false" aria-controls="main-nav" data-menu-toggle aria-label="{escape(u['menu'])}">
          <svg viewBox="0 0 24 24" width="20" height="20" stroke-width="1.75" aria-hidden="true"><path class="i-bars" d="M4 5h16M4 12h16M4 19h16"/><path class="i-x" d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
    </div>
  </header>
"""


def footer(lang):
    u = UI[lang]
    home = HOME[lang]
    links = "\n".join(f'          <li><a href="{home}#{a}">{escape(t)}</a></li>' for a, t in u["foot"])
    return f"""
  <footer class="site-footer">
    <div class="wrap footer-grid">
      <div>
        <a href="{home}" class="logo" aria-label="{escape(u['home'])}">
          <img src="/assets/img/logo-mark.svg" alt="" width="24" height="24">
          <span>Saldwell</span>
        </a>
        <p class="footer-claim">{escape(u['claim'])}</p>
      </div>
      <nav aria-label="{escape(u['pages'])}">
        <ul>
{links}
          <li><a href="https://app.saldwell.com/konto/registrieren.html">{escape(u['toapp'])}</a></li>
        </ul>
      </nav>
      <nav aria-label="{escape(u['legal'])}">
        <ul>
          <li><a href="/impressum.html">{escape(u['imprint'])}</a></li>
          <li><a href="/datenschutz.html">{escape(u['privacy'])}</a></li>
          <li><a href="mailto:kontakt@saldwell.com">kontakt@saldwell.com</a></li>
        </ul>
      </nav>
    </div>
    <div class="wrap footer-bottom">
      <p>© <span data-year>2026</span> Hüseyin Surhay Yilmaz - Surhay</p>
    </div>
  </footer>
</body>
</html>
"""


def plan_card(lang, t, plan, for_, items, main=False):
    """Plan-Karte wie auf der Preisseite: Gründerpreis groß, Normalpreis durchgestrichen, darunter zwei kurze Zeilen."""
    pr = PRICES[plan]
    name = plan.capitalize()
    lis = "".join(f"<li>{escape(i)}</li>" for i in items)
    cls = "wl-plan wl-plan-main" if main else "wl-plan"
    num = f"{pr['founder']:.2f}" if lang == "en" else f"{pr['founder']:.2f}".replace(".", ",")
    amount = (f'<span class="cur">€</span><span class="amount">{num}</span>' if lang == "en"
              else f'<span class="amount">{num}</span><span class="cur">€</span>')
    pick = f' <span class="wl-plan-pick">{escape(t["card_pick"])}</span>' if main else ""
    year = t["card_year"].replace("{y}", eur(lang, pr["year_total"]))
    month = t["card_month"].replace("{f}", eur(lang, pr["founder_m"])).replace("{n}", eur(lang, pr["monthly"]))
    return (f'<article class="{cls}"><div class="wl-plan-name"><h3>{name}</h3>{pick}</div>'
            f'<p class="wl-plan-for">{escape(for_)}</p>'
            f'<p class="plan-price"><span class="sr-only">{escape(t["card_normal"])}</span><s class="anchor">{eur(lang, pr["yearly"])}</s>'
            f'<span class="sr-only">, {escape(t["founder_label"])}</span>{amount}<span class="per">{escape(t["card_per"])}</span></p>'
            f'<p class="wl-plan-note wl-plan-founder">{escape(year)}</p><p class="wl-plan-note">{escape(month)}</p>'
            f'<ul class="plan-list">{lis}</ul></article>')


def radios(name, opts, checked, legend):
    items = "\n".join(
        f'              <label class="wl-opt"><input type="radio" name="{name}" value="{v}"{" checked" if v == checked else ""}><span>{escape(t)}</span></label>'
        for v, t in opts)
    return f"""          <fieldset class="wl-choice" data-wl-{name}>
            <legend>{escape(legend)}</legend>
            <div class="wl-opts">
{items}
            </div>
          </fieldset>"""


def offer_blocks(lang, t):
    """Angebot je Auswahl (Plan und Zahlweise). Ohne JavaScript sichtbar: Plus jährlich."""
    def price(plan, new, old=None):
        o = f' <span class="sr-only">{escape(t["offer_instead"])}</span> <s class="wl-offer-old">{escape(eur(lang, old))}</s>' if old else ""
        return f'<span class="wl-offer-new">{escape(eur(lang, new))}</span>{o}'
    out = []
    for plan in ("plus", "pro"):
        pr = PRICES[plan]
        out.append(f"""            <div class="wl-offer" data-offer="{plan}-yearly"{"" if plan == "plus" else " hidden"}>
              <p class="wl-offer-label">{escape(t['offer_label'][plan])}</p>
              <p class="wl-offer-price">{price(plan, pr['founder'], pr['yearly'])}</p>
              <p class="wl-offer-per">{escape(t['offer_per'])}</p>
            </div>""")
        out.append(f"""            <div class="wl-offer" data-offer="{plan}-monthly" hidden>
              <p class="wl-offer-label">{escape(t['offer_label'][plan])}</p>
              <p class="wl-offer-price">{price(plan, pr['founder_m'], pr['monthly'])}</p>
              <p class="wl-offer-per">{escape(t['offer_per_monthly'])}</p>
              <p class="wl-offer-nudge">{escape(t['offer_nudge'].replace('{price}', eur(lang, pr['founder'])))} <button class="wl-offer-switch" type="button" data-wl-yearly>{escape(t['offer_switch'])}</button></p>
            </div>""")
    for billing, fkey, okey, per in (("yearly", "founder", "yearly", t["offer_per"]), ("monthly", "founder_m", "monthly", t["offer_per_monthly"])):
        duo = "".join(f'<p class="wl-offer-price"><span class="wl-offer-plan">{name}</span> {price(plan, PRICES[plan][fkey], PRICES[plan][okey])}</p>' for plan, name in (("plus", "Plus"), ("pro", "Pro")))
        out.append(f"""            <div class="wl-offer" data-offer="unsure-{billing}" hidden>
              <p class="wl-offer-label">{escape(t['offer_label']['unsure'])}</p>
              <div class="wl-offer-duo">{duo}</div>
              <p class="wl-offer-per">{escape(per)}</p>
            </div>""")
    return "\n".join(out)


def form_page(lang):
    t = FORM[lang]
    msgs = t["msgs"]
    errs = "\n".join(f'          <p class="wl-nojs-error" id="fehler-{code}" role="alert">{escape(msgs[key])}</p>' for code, key in NOJS_ERRORS.items())
    count_msgs = {"count": t["count"], "full": t["count_full"]}
    perks = "".join(f'<li><svg viewBox="0 0 24 24" width="14" height="14" stroke-width="2" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>{escape(x)}</li>' for x in t["perks"])
    faq = "\n".join(f"""            <details>
              <summary>{escape(q)}</summary>
              <p>{escape(a)}</p>
            </details>""" for q, a in t["faq"])
    offers = offer_blocks(lang, t)
    body = f"""
  <main id="main">
    <section class="wl-hero" aria-labelledby="wl-h1">
      <div class="wrap wl-grid">
        <div class="wl-intro">
          <h1 id="wl-h1" class="wl-title">{escape(t['h1'])}</h1>
          <p class="lead">{escape(t['lead'])}</p>
          <div class="wl-founder">
{offers}
            <div class="wl-counter" data-wl-counter data-msgs="{escape(json.dumps(count_msgs, ensure_ascii=False))}" hidden>
              <progress max="100" value="0" data-wl-progress></progress>
              <p class="wl-counter-text" data-wl-count-text></p>
            </div>
            <ul class="wl-perks">{perks}</ul>
          </div>
        </div>

        <form class="contact-form wl-form" id="anmelden" action="/warteliste.php?action=subscribe" method="post" data-waitlist novalidate data-msgs="{escape(json.dumps(msgs, ensure_ascii=False))}" aria-labelledby="wl-form-h">
          <h2 id="wl-form-h" class="wl-form-h">{escape(t['form_h'])}</h2>
{errs}
          <input type="hidden" name="lang" value="{lang}">
          <div class="hp" aria-hidden="true"><label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
          <div class="field"><label for="wl-name">{escape(t['name'])}</label><input id="wl-name" name="name" type="text" autocomplete="name" required maxlength="100" aria-describedby="wl-name-err"><p class="form-status err" id="wl-name-err" data-field-error="name"></p></div>
          <div class="field"><label for="wl-mail">{escape(t['email'])}</label><input id="wl-mail" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254" aria-describedby="wl-mail-err"><p class="form-status err" id="wl-mail-err" data-field-error="email"></p></div>
{radios('plan', t['plan_opts'], 'plus', t['plan_q'])}
{radios('billing', t['bill_opts'], 'yearly', t['bill_q'])}
          <label class="check"><input type="checkbox" name="consent" value="1" required aria-describedby="wl-consent-err"><span>{t['consent']}</span></label>
          <p class="form-status err" id="wl-consent-err" data-field-error="consent"></p>
          <button class="btn btn-primary btn-lg" type="submit" data-full-label="{escape(t['submit_full'])}">{escape(t['submit'])}</button>
          <p class="form-status" role="status" aria-live="polite" data-status></p>
        </form>
      </div>
    </section>

    <section class="section section-sunk" aria-labelledby="wl-plans-h">
      <div class="wrap">
        <h2 id="wl-plans-h" class="wl-h2">{escape(t['plans_h'])}</h2>
        <div class="wl-plans">
          {plan_card(lang, t, 'plus', t['plus_for'], t['plus_list'], True)}
          {plan_card(lang, t, 'pro', t['pro_for'], t['pro_list'])}
        </div>
        <p class="wl-vat">{escape(t['vat'])}</p>
      </div>
    </section>

    <section class="section" aria-labelledby="wl-faq-h">
      <div class="wrap faq-grid">
        <div>
          <h2 id="wl-faq-h">{escape(t['faq_h'])}</h2>
        </div>
        <div>
          <div class="faq">
{faq}
          </div>
          <p class="section-more"><a class="text-link" href="https://app.saldwell.com/konto/registrieren.html">{escape(t['free_cta'])}</a></p>
        </div>
      </div>
    </section>
  </main>
"""
    return head(lang, "form", t["title"], t["desc"], True) + header(lang, "form") + body + footer(lang)


def sub_page(lang, page):
    s = SUB[lang]
    title, h1, paras = s[page]
    ps = "\n".join(f'        <p class="lead">{escape(p)}</p>' for p in paras)
    extra = ""
    if page == "confirmed":
        extra = f'\n        <p class="wl-rank" data-wl-rank data-msg="{escape(s["rank"])}" hidden></p>'
    if page == "check":
        # Ohne JavaScript per Anker sichtbar (#schon-gesendet, #neuer-link), gleiche Texte wie die Statuszeile mit JavaScript
        extra = (f'\n        <p class="lead wl-note" id="schon-gesendet">{escape(FORM[lang]["msgs"]["recent"])}</p>'
                 f'\n        <p class="lead wl-note" id="neuer-link">{escape(s["resent"])}</p>')
    if page == "error":
        extra = f'\n        <p class="lead wl-server" data-wl-server hidden>{escape(s["server"])}</p>'
    icon = ICONS[{"check": "mail", "confirmed": "circle-check", "unsubscribed": "log-out", "error": "circle-alert"}[page]]
    resend = ""
    if page == "error":
        m = FORM[lang]["msgs"]
        msgs = {"email": m["email"], "rate": m["rate"], "err": m["err"], "sending": m["sending"], "recent": m["recent"], "resent": s["resent"]}
        errs = "\n".join(f'          <p class="wl-nojs-error" id="fehler-{k}" role="alert">{escape(msgs[k])}</p>' for k in ("email", "rate", "err"))
        resend = f"""
        <form class="contact-form wl-resend" action="/warteliste.php?action=resend" method="post" data-wl-resend novalidate data-msgs="{escape(json.dumps(msgs, ensure_ascii=False))}">
{errs}
          <input type="hidden" name="lang" value="{lang}">
          <div class="hp" aria-hidden="true"><label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
          <div class="field"><label for="wl-mail">{escape(FORM[lang]['email'])}</label><input id="wl-mail" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254" aria-describedby="wl-mail-err"><p class="form-status err" id="wl-mail-err" data-field-error="email"></p></div>
          <button class="btn btn-primary btn-lg" type="submit">{escape(s['resend'])} {ARROW}</button>
          <p class="form-status" role="status" aria-live="polite" data-status></p>
        </form>"""
        actions = f'<a class="btn btn-ghost btn-lg" href="{PATHS[lang]["form"]}">{escape(s["again"])}</a>'
    elif page in ("check", "confirmed"):
        actions = f'<a class="btn btn-primary btn-lg" href="https://app.saldwell.com/konto/registrieren.html">{escape(FORM[lang]["free_cta"])} {ARROW}</a><a class="btn btn-ghost btn-lg" href="{HOME[lang]}">{escape(s["back"])}</a>'
    else:
        actions = f'<a class="btn btn-primary btn-lg" href="{PATHS[lang]["form"]}">{escape(s["again"])} {ARROW}</a><a class="btn btn-ghost btn-lg" href="{HOME[lang]}">{escape(s["back"])}</a>'
    body = f"""
  <main id="main">
    <section class="wl-done" aria-labelledby="wl-h1">
      <div class="wrap wl-done-inner wl-done-{page}">
        <span class="wl-done-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" stroke-width="1.5">{icon}</svg></span>
        <h1 id="wl-h1" class="wl-title">{escape(h1)}</h1>{extra}
{ps}{resend}
        <div class="wl-actions">{actions}</div>
      </div>
    </section>
  </main>
"""
    return head(lang, page, title, paras[0], False) + header(lang, page) + body + footer(lang)


def main():
    for lang in ("de", "en", "tr"):
        pages = {"form": form_page(lang)}
        for p in ("check", "confirmed", "unsubscribed", "error"):
            pages[p] = sub_page(lang, p)
        for p, html in pages.items():
            out = ROOT / PATHS[lang][p].strip("/") / "index.html"
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(with_lang(html, lang), encoding="utf-8")
            print(out.relative_to(ROOT))


if __name__ == "__main__":
    main()
