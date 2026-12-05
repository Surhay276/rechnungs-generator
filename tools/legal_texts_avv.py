#!/usr/bin/env python3
"""Englische und türkische Fassungen von Auftragsverarbeitungsvertrag (avv.html) und TOMs (toms.html).

Gleiches Format wie TEXT und PAGES in tools/legal_pages.py: je Seite (Titel, Beschreibung, HTML).
Deutsch ist die verbindliche Fassung. Ändert sich dort der Inhalt, hier nachziehen.
"""
from __future__ import annotations

# Seite: deutsche Datei, englischer Pfad, türkischer Pfad
PAGES_AVV = {
    "dpa": ("/avv.html", "/dpa/", "/tr/veri-isleme-sozlesmesi/"),
    "toms": ("/toms.html", "/toms/", "/tr/teknik-tedbirler/"),
}

MAIL = '<a href="mailto:kontakt@saldwell.com">kontakt@saldwell.com</a>'

TEXT_AVV = {
"en": {
"dpa": ("Data processing agreement (DPA)", "Data processing agreement (DPA) under Art. 28 GDPR for your customers’ data in your Saldwell account.", f"""
      <h1>Data processing agreement (DPA)</h1>
      <p class="lead">Agreement under Art. 28 (3) GDPR on the processing of personal data in your Saldwell account. It is an annex to the <a href="/terms/">terms of use</a>.</p>

      <h2>1. Parties and conclusion</h2>
      <p>This agreement applies between you as a user of Saldwell (“you”, controller) and Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Germany, see <a href="/imprint/">legal notice</a> (“we”, processor).</p>
      <p>The agreement is concluded when you accept the terms of use at registration or when you accept it in the app under Settings with the button provided. We store in your account which version you accepted and when. The agreement is concluded electronically (Art. 28 (9) GDPR).</p>
      <p>If several people work together in a company as a team, the owner of the company is the controller. Invited persons act on the owner’s behalf (see <a href="/terms/">terms of use, section 5</a>).</p>

      <h2>2. Subject matter and duration</h2>
      <p>We provide you with the app at app.saldwell.com. With it you create, store, send and archive invoices and quotes. In doing so we process personal data for which you are responsible.</p>
      <p>The agreement runs as long as your user contract and ends automatically with it. The obligations of confidentiality and deletion (section 12) continue to apply until all data has been deleted.</p>

      <h2>3. Nature and purpose of the processing</h2>
      <ul>
        <li><strong>Nature:</strong> collecting (through your input or an import), storing, organising, displaying, generating PDFs and e-invoices, sending by email to the recipients you specify, exporting, archiving, backing up and deleting.</li>
        <li><strong>Purpose:</strong> solely to provide the functions of the app to you. We do not use the data for our own purposes or for advertising, and we do not pass it on to third parties other than the sub-processors in section 9.</li>
        <li><strong>Location:</strong> The data in your account is stored in a data centre in Frankfurt am Main. Transfers to third countries only take place under the conditions of Art. 44 et seq. GDPR (see section 9 and <a href="/privacy/">privacy policy, section 2</a>).</li>
      </ul>

      <h2>4. Types of data</h2>
      <ul>
        <li>Master and contact data of your customers and their contact persons, such as name, company, address, email address, phone number, customer number and VAT ID.</li>
        <li>Invoice and quote data, such as numbers, dates, line items, amounts, payment status, payments, payment reminders and dunning notices.</li>
        <li>Payment details on invoices, such as IBAN and BIC.</li>
        <li>Email sending data: recipient, copy, subject, text, attachments, time and result of sending.</li>
        <li>Data of team members: email address, role and the actions recorded in the company’s log.</li>
      </ul>

      <h2>5. Categories of data subjects</h2>
      <ul>
        <li>Your customers and prospects to whom you send invoices or quotes</li>
        <li>Contact persons at your customers and other recipients of your emails</li>
        <li>Members of your team, including your tax adviser</li>
      </ul>

      <h2>6. Instructions</h2>
      <p>We process the data only on your documented instructions. Your instruction is your use of the functions and settings of the app. You give us further instructions in text form by email to {MAIL}. We carry out instructions that go beyond the functions of the app as far as this is technically possible and reasonable for us.</p>
      <p>If in our opinion an instruction infringes data protection law, we tell you without delay. If a law obliges us to process data, we inform you beforehand unless the law prohibits this (Art. 28 (3) (a) GDPR).</p>

      <h2>7. Confidentiality</h2>
      <p>Persons who have access to your data on our side are committed to confidentiality or are under a statutory obligation of confidentiality (Art. 28 (3) (b) GDPR). They only process the data as far as necessary for operating the app, for security or for your requests.</p>

      <h2>8. Technical and organisational measures</h2>
      <p>We protect the data with the measures under Art. 32 GDPR described in annex 2: <a href="/toms/">Technical and organisational measures (TOMs)</a>. We adapt the measures to the state of the art. The level of protection does not decrease in the process.</p>

      <h2 id="unterauftrag">9. Sub-processors (annex 1)</h2>
      <p>You agree to the following sub-processors:</p>
      <ul>
        <li><strong>Hostinger International Ltd.</strong>, 61 Lordou Vironos Street, 6023 Larnaca, Cyprus: hosting of the app and database, storage of backups, sending of emails. Location: data centre in Frankfurt am Main, Germany. Hostinger uses its own sub-processors, including some based in the USA. The European Commission’s standard contractual clauses apply to them (Art. 46 (2) (c) GDPR).</li>
        <li><strong>GitHub, Inc.</strong>, 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA: storage of a second, independent backup copy. GitHub only receives the data encrypted. GitHub does not have the key. The transfer is based on the European Commission’s adequacy decision (EU-US Data Privacy Framework) and on standard contractual clauses.</li>
      </ul>
      <p>Stripe Payments Europe, Limited, Ireland, only handles the payment of your own Saldwell subscription and only receives your data as our customer for this, not the data of your customers. Stripe is therefore not a sub-processor under this agreement (see <a href="/privacy/#zahlung">privacy policy, section 8</a>).</p>
      <p>Some convenience functions, such as address suggestions, are called by your browser directly from external services. These services do not receive any data from our servers. What your browser sends to them is described in the <a href="/privacy/#browser">privacy policy, section 13</a>.</p>
      <p>We contractually bind every sub-processor to the same data protection obligations as in this agreement (Art. 28 (4) GDPR).</p>
      <p><strong>New sub-processors:</strong> Before we add or replace a sub-processor, we inform you by email at least 30 days in advance. You can object within this period. If we go ahead with the change despite your objection, you can terminate the user contract and any running subscription extraordinarily with effect from the date of the change.</p>

      <h2>10. Assistance</h2>
      <ul>
        <li><strong>Rights of data subjects:</strong> In the app you can view, correct, export and delete your customers’ data at any time, unless a retention obligation prevents this. If a data subject contacts us directly, we forward the request to you without delay and do not answer it ourselves.</li>
        <li><strong>Art. 32 to 36 GDPR:</strong> With the information available to us, we assist you with the security of processing, with notifications and communications after personal data breaches, with a data protection impact assessment and with a prior consultation of the supervisory authority.</li>
      </ul>

      <h2>11. Personal data breaches</h2>
      <p>If we become aware of a breach of the security of your data, we report it to you without undue delay, at the latest 48 hours after we become aware of it, by email to the address of the owner of the company. As far as known, the report contains the information under Art. 33 (3) GDPR. We provide anything we do not yet know later. We immediately take the necessary measures to secure the data and mitigate possible consequences.</p>

      <h2>12. Deletion and return after the end of the agreement</h2>
      <p>Before the agreement ends, you can download all data in your account as a file under Settings in the app. Above all, download the archive of your invoices.</p>
      <p>After the agreement ends, we delete the data as described in the <a href="/privacy/#loeschen">privacy policy, section 12</a>:</p>
      <ul>
        <li>If your company does not yet have a completed invoice, we delete all data immediately and permanently.</li>
        <li>If there are completed invoices, we delete customers, drafts, quotes, series, invitations and settings immediately. The finalised invoices, their originals and the associated log remain stored in blocked form until the statutory retention period has expired (§ 147 AO, § 14b UStG). We then delete them.</li>
      </ul>
      <p>We do not use data that is only stored to meet a retention obligation for anything else. In the backups, deleted data is removed when the retention period of the backups expires (see <a href="/toms/#sicherung">TOMs, section 3</a>).</p>

      <h2>13. Evidence and audits</h2>
      <ul>
        <li>We provide you with the information you need to demonstrate compliance with this agreement (Art. 28 (3) (h) GDPR). This includes this agreement, the <a href="/toms/">TOMs</a> document and, on request, a written self-declaration.</li>
        <li>If this is not sufficient, you or an auditor you appoint who is bound to confidentiality can carry out an on-site audit. Announce it with reasonable notice. The audit takes place during normal business hours and must not disrupt operations unnecessarily. We cannot open the data centres of our sub-processors. For these we refer to their evidence and certificates.</li>
        <li>Each party bears its own costs of an audit.</li>
      </ul>

      <h2>14. Liability</h2>
      <p>Art. 82 GDPR applies to damage suffered by data subjects. Between you and us, Art. 82 (4) and (5) GDPR apply. Otherwise <a href="/terms/">section 8 of the terms of use</a> applies.</p>

      <h2>15. Order of precedence and final provisions</h2>
      <p>If this agreement and the terms of use contradict each other on data protection matters, this agreement prevails. We notify you of changes to this agreement in the same way as changes to the terms of use (section 9 there). Otherwise the final provisions of the terms of use apply.</p>
      <p class="hint">Last updated: 5 December 2026</p>"""),
"toms": ("Technical and organisational measures (TOMs)", "Technical and organisational measures (TOMs) under Art. 32 GDPR with which Saldwell protects your data.", """
      <h1>Technical and organisational measures (TOMs)</h1>
      <p class="lead">Measures under Art. 32 GDPR with which we protect the data in your Saldwell account. This document is annex 2 to the <a href="/dpa/">data processing agreement</a>.</p>

      <h2>1. Confidentiality</h2>
      <ul>
        <li><strong>Physical access:</strong> The app and database run in a Hostinger data centre in Frankfurt am Main. Hostinger controls physical access. According to Hostinger, its information security management is certified to ISO 27001. We do not operate any servers of our own.</li>
        <li><strong>System access:</strong> We only store passwords as a hash using the scrypt method with a random salt per password. A password has at least 10 characters. For sessions we only store a SHA-256 hash of the key. The session cookie is set HttpOnly, Secure and SameSite=Lax. The server only accepts write requests from the app’s own address (protection against CSRF). Login attempts, registrations and password resets are rate-limited per IP address and email address.</li>
        <li><strong>Data access:</strong> Every person has their own account. Within a company there are the roles owner, member and tax adviser. Only the owner manages the company and the team; the tax adviser can only read and export. The server checks the role with every request.</li>
        <li><strong>Separation:</strong> Every request is limited to the active company; data of other companies cannot be reached. The test and production environments each have their own database with its own user. We do not process real customer data in the test environment.</li>
      </ul>

      <h2>2. Integrity</h2>
      <ul>
        <li><strong>Transmission:</strong> Connections between the browser and the app are encrypted with TLS (HTTPS). The server requires this of browsers with HSTS. We also only send emails over TLS.</li>
        <li><strong>Protection of the interface:</strong> A strict content security policy only allows scripts from the app’s own address. The app cannot be embedded in other websites.</li>
        <li><strong>Log:</strong> The server records important account events with a timestamp in a log (audit_log), such as registration, confirmation of the email address, login, logout and password changes.</li>
        <li><strong>GoBD archive:</strong> When an invoice is completed, the server stores an original of the invoice data with a SHA-256 checksum. After that the app no longer changes the invoice. Originals are only added, never overwritten. Every change in the archive is recorded in a log whose entries are chained by checksums.</li>
      </ul>

      <h2 id="sicherung">3. Availability and resilience</h2>
      <p><strong>Backup and recovery</strong></p>
      <ul>
        <li>The app server backs up the complete database every day. The backup is compressed and encrypted with AES-256-GCM. The key is only stored as an environment variable at the hosting provider and offline with the provider of Saldwell, never in the code.</li>
        <li>The backups are stored on the Hostinger server in Frankfurt am Main in a folder outside the web directory. We keep the last 14 daily backups and one monthly backup for 12 months.</li>
        <li>In addition, Hostinger makes automatic backups.</li>
        <li>Every day we store a second, independent, encrypted copy in a private repository at GitHub and keep it for 30 days. GitHub does not have the key.</li>
        <li>We automatically test whether a backup can be restored with every code change and every day. These tests run with test data.</li>
      </ul>
      <p><strong>Monitoring</strong></p>
      <ul>
        <li>Every 30 minutes an automatic test checks whether the app and the database are reachable.</li>
        <li>If something fails or the last backup is older than 26 hours, we receive an email.</li>
        <li>We do not use an external monitoring service for this.</li>
      </ul>

      <h2>4. Procedure for regular review</h2>
      <ul>
        <li>All tests run automatically with every code change. In the process we check the generated e-invoices with the official KoSIT validator (XRechnung) and with veraPDF (PDF/A-3 for ZUGFeRD).</li>
        <li>The app needs few dependencies. The server only uses four third-party packages, the interface in the browser none.</li>
        <li>We review these measures whenever the app changes significantly and adapt them to the state of the art.</li>
      </ul>
      <p class="hint">Last updated: 5 December 2026</p>"""),
},
"tr": {
"dpa": ("Veri işleme sözleşmesi (AVV)", "Saldwell hesabınızdaki müşteri verileri için GDPR md. 28 uyarınca veri işleme sözleşmesi (AVV).", f"""
      <h1>Veri işleme sözleşmesi (AVV)</h1>
      <p class="lead">Saldwell hesabınızdaki kişisel verilerin işlenmesine ilişkin GDPR md. 28 (3) uyarınca sözleşme. <a href="/tr/kullanim-kosullari/">Kullanım koşullarının</a> ekidir.</p>

      <h2>1. Taraflar ve sözleşmenin kurulması</h2>
      <p>Bu sözleşme, Saldwell kullanıcısı olarak siz (“siz”, veri sorumlusu) ile Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Almanya (bkz. <a href="/tr/kunye/">künye</a>) (“biz”, veri işleyen) arasında geçerlidir.</p>
      <p>Sözleşme, kayıt sırasında kullanım koşullarını kabul ettiğinizde veya uygulamada Ayarlar bölümündeki düğmeyle kabul ettiğinizde kurulur. Hangi sürümü ne zaman kabul ettiğinizi hesabınızda saklarız. Sözleşme elektronik olarak kurulur (GDPR md. 28 (9)).</p>
      <p>Bir firmada birden fazla kişi ekip olarak çalışıyorsa veri sorumlusu firmanın sahibidir. Davet edilen kişiler onun adına hareket eder (bkz. <a href="/tr/kullanim-kosullari/">kullanım koşulları, bölüm 5</a>).</p>

      <h2>2. Konu ve süre</h2>
      <p>Size app.saldwell.com adresindeki uygulamayı sunarız. Bununla fatura ve teklif oluşturur, saklar, gönderir ve arşivlersiniz. Bu sırada sorumluluğu sizde olan kişisel verileri işleriz.</p>
      <p>Sözleşme, kullanım sözleşmeniz sürdüğü sürece geçerlidir ve onunla birlikte kendiliğinden sona erer. Gizlilik ve silme yükümlülükleri (bölüm 12) tüm veriler silinene kadar geçerliliğini korur.</p>

      <h2>3. İşlemenin türü ve amacı</h2>
      <ul>
        <li><strong>Tür:</strong> toplama (sizin girişiniz veya içe aktarma yoluyla), saklama, düzenleme, görüntüleme, PDF ve e-fatura oluşturma, belirttiğiniz alıcılara e-posta ile gönderme, dışa aktarma, arşivleme, yedekleme ve silme.</li>
        <li><strong>Amaç:</strong> yalnızca uygulamanın işlevlerini size sunmak. Verileri kendi amaçlarımız veya reklam için kullanmayız ve bölüm 9’daki alt işleyenler dışında üçüncü kişilere aktarmayız.</li>
        <li><strong>Yer:</strong> Hesabınızdaki veriler Frankfurt am Main’deki bir veri merkezinde bulunur. Üçüncü ülkelere aktarım yalnızca GDPR md. 44 vd. koşullarıyla yapılır (bkz. bölüm 9 ve <a href="/tr/gizlilik/">gizlilik politikası, bölüm 2</a>).</li>
      </ul>

      <h2>4. Veri türleri</h2>
      <ul>
        <li>Müşterilerinizin ve onlardaki irtibat kişilerinin kimlik ve iletişim verileri, örneğin ad, firma, adres, e-posta adresi, telefon numarası, müşteri numarası ve KDV kimlik numarası.</li>
        <li>Fatura ve teklif verileri, örneğin numaralar, tarihler, kalemler, tutarlar, ödeme durumu, ödemeler, ödeme hatırlatmaları ve ihtarlar.</li>
        <li>Faturalardaki ödeme bilgileri, örneğin IBAN ve BIC.</li>
        <li>E-posta gönderim verileri: alıcı, kopya, konu, metin, ekler, gönderim zamanı ve sonucu.</li>
        <li>Ekip üyelerinin verileri: e-posta adresi, rol ve firmanın kaydında yer alan işlemler.</li>
      </ul>

      <h2>5. İlgili kişi grupları</h2>
      <ul>
        <li>Fatura veya teklif gönderdiğiniz müşterileriniz ve potansiyel müşterileriniz</li>
        <li>Müşterilerinizdeki irtibat kişileri ve e-postalarınızın diğer alıcıları</li>
        <li>Mali müşaviriniz dahil ekibinizin üyeleri</li>
      </ul>

      <h2>6. Talimatlar</h2>
      <p>Verileri yalnızca belgelenmiş talimatınız üzerine işleriz. Talimatınız, uygulamanın işlevlerini ve ayarlarını kullanmanızdır. Diğer talimatları bize metin biçiminde {MAIL} adresine e-posta ile verirsiniz. Uygulamanın işlevlerini aşan talimatları teknik olarak mümkün ve bizim için makul olduğu ölçüde yerine getiririz.</p>
      <p>Bir talimatın bize göre veri koruma hukukuna aykırı olması halinde bunu size gecikmeden bildiririz. Bir kanun bizi bir işlemeye zorunlu kılarsa, kanun yasaklamadıkça bunu size önceden bildiririz (GDPR md. 28 (3) (a)).</p>

      <h2>7. Gizlilik</h2>
      <p>Bizde verilerinize erişimi olan kişiler gizlilik yükümlülüğü altına alınmıştır veya yasal bir sır saklama yükümlülüğüne tabidir (GDPR md. 28 (3) (b)). Verileri yalnızca uygulamanın işletimi, güvenlik veya talepleriniz için gerekli olduğu ölçüde işlerler.</p>

      <h2>8. Teknik ve idari tedbirler</h2>
      <p>Verileri, ek 2’de açıklanan GDPR md. 32 kapsamındaki tedbirlerle koruruz: <a href="/tr/teknik-tedbirler/">Teknik ve idari tedbirler (TOMs)</a>. Tedbirleri teknolojinin güncel durumuna uyarlarız. Bu sırada koruma düzeyi düşmez.</p>

      <h2 id="unterauftrag">9. Alt işleyenler (ek 1)</h2>
      <p>Aşağıdaki alt işleyenleri kabul etmiş olursunuz:</p>
      <ul>
        <li><strong>Hostinger International Ltd.</strong>, 61 Lordou Vironos Street, 6023 Larnaka, Kıbrıs: uygulama ve veri tabanının barındırılması, yedeklerin saklanması, e-posta gönderimi. Yer: Frankfurt am Main, Almanya’daki veri merkezi. Hostinger, ABD merkezli olanlar dahil kendi alt işleyenlerini kullanır. Bunlar için Avrupa Komisyonu’nun standart sözleşme maddeleri geçerlidir (GDPR md. 46 (2) (c)).</li>
        <li><strong>GitHub, Inc.</strong>, 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, ABD: ikinci, bağımsız bir yedek kopyanın saklanması. GitHub verileri yalnızca şifrelenmiş olarak alır. Anahtar GitHub’da değildir. Aktarım, Avrupa Komisyonu’nun yeterlilik kararına (EU-US Data Privacy Framework) ve standart sözleşme maddelerine dayanır.</li>
      </ul>
      <p>Stripe Payments Europe, Limited, İrlanda, yalnızca kendi Saldwell aboneliğinizin ödemesini yürütür ve bunun için yalnızca müşterimiz olarak sizin verilerinizi alır, müşterilerinizin verilerini almaz. Bu nedenle Stripe bu sözleşme kapsamında alt işleyen değildir (bkz. <a href="/tr/gizlilik/#zahlung">gizlilik politikası, bölüm 8</a>).</p>
      <p>Adres önerileri gibi bazı kolaylık işlevlerini tarayıcınız doğrudan harici hizmetlerden çağırır. Bu hizmetler sunucularımızdan veri almaz. Tarayıcınızın oraya ne gönderdiği <a href="/tr/gizlilik/#browser">gizlilik politikası, bölüm 13</a>’te yazılıdır.</p>
      <p>Her alt işleyeni sözleşmeyle bu sözleşmedeki veri koruma yükümlülüklerinin aynısına bağlarız (GDPR md. 28 (4)).</p>
      <p><strong>Yeni alt işleyenler:</strong> Bir alt işleyen eklemeden veya değiştirmeden önce sizi en az 30 gün önceden e-posta ile bilgilendiririz. Bu süre içinde itiraz edebilirsiniz. İtirazınıza rağmen değişiklikte ısrar edersek, kullanım sözleşmesini ve devam eden bir aboneliği değişiklik tarihi itibarıyla olağanüstü feshedebilirsiniz.</p>

      <h2>10. Destek</h2>
      <ul>
        <li><strong>İlgili kişilerin hakları:</strong> Uygulamada müşterilerinizin verilerini, saklama yükümlülüğü engel olmadıkça, istediğiniz zaman görüntüleyebilir, düzeltebilir, dışa aktarabilir ve silebilirsiniz. Bir ilgili kişi doğrudan bize başvurursa talebi gecikmeden size iletiriz ve kendimiz yanıtlamayız.</li>
        <li><strong>GDPR md. 32 ila 36:</strong> Elimizdeki bilgilerle işleme güvenliği, veri ihlallerinden sonra yapılacak bildirimler, veri koruma etki değerlendirmesi ve denetim makamına ön danışma konularında size destek oluruz.</li>
      </ul>

      <h2>11. Veri ihlalleri</h2>
      <p>Verilerinizin güvenliğinin ihlal edildiğini öğrenirsek bunu size kusurlu bir gecikme olmaksızın, en geç öğrendikten sonra 48 saat içinde, firma sahibinin adresine e-posta ile bildiririz. Bildirim, bilindiği ölçüde GDPR md. 33 (3)’teki bilgileri içerir. Henüz bilmediklerimizi sonradan iletiriz. Verileri güvenceye almak ve olası sonuçları azaltmak için gerekli tedbirleri hemen alırız.</p>

      <h2>12. Sözleşme sona erdikten sonra silme ve iade</h2>
      <p>Sözleşme sona ermeden önce uygulamada Ayarlar bölümünden hesabınızdaki tüm verileri dosya olarak indirebilirsiniz. Özellikle faturalarınızın arşivini indirin.</p>
      <p>Sözleşme sona erdikten sonra verileri <a href="/tr/gizlilik/#loeschen">gizlilik politikası, bölüm 12</a>’de açıklandığı şekilde sileriz:</p>
      <ul>
        <li>Firmanızın henüz tamamlanmış bir faturası yoksa tüm verileri hemen ve kalıcı olarak sileriz.</li>
        <li>Tamamlanmış faturalar varsa müşterileri, taslakları, teklifleri, serileri, davetleri ve ayarları hemen sileriz. Kesinleştirilmiş faturalar, asılları ve ilgili kayıt, yasal saklama süresi dolana kadar kilitli olarak saklanır (§ 147 AO, § 14b UStG). Ardından bunları sileriz.</li>
      </ul>
      <p>Yalnızca bir saklama yükümlülüğünü yerine getirmek için saklanan verileri başka hiçbir şey için kullanmayız. Yedeklerde silinen veriler, yedeklerin saklama süresi dolduğunda kaldırılır (bkz. <a href="/tr/teknik-tedbirler/#sicherung">TOMs, bölüm 3</a>).</p>

      <h2>13. Kanıtlar ve denetimler</h2>
      <ul>
        <li>Bu sözleşmeye uyulduğunu kanıtlamanız için gereken bilgileri size sağlarız (GDPR md. 28 (3) (h)). Bunlara bu sözleşme, <a href="/tr/teknik-tedbirler/">TOMs</a> belgesi ve talep üzerine yazılı bir öz beyan dahildir.</li>
        <li>Bu yeterli değilse siz veya sır saklama yükümlülüğü altındaki, sizin görevlendirdiğiniz bir denetçi yerinde denetim yapabilir. Denetimi makul bir süre önceden bildirin. Denetim olağan çalışma saatlerinde yapılır ve işleyişi gereksiz yere aksatmamalıdır. Alt işleyenlerimizin veri merkezlerini açamayız. Bunlar için onların kanıtlarına ve sertifikalarına atıfta bulunuruz.</li>
        <li>Her taraf bir denetimin kendi masraflarını kendisi karşılar.</li>
      </ul>

      <h2>14. Sorumluluk</h2>
      <p>İlgili kişilerin zararları için GDPR md. 82 geçerlidir. Sizinle aramızdaki ilişkide GDPR md. 82 (4) ve (5) geçerlidir. Bunun dışında <a href="/tr/kullanim-kosullari/">kullanım koşullarının 8. bölümü</a> geçerlidir.</p>

      <h2>15. Öncelik sırası ve son hükümler</h2>
      <p>Bu sözleşme ile kullanım koşulları veri koruma konularında çelişirse bu sözleşme önceliklidir. Bu sözleşmedeki değişiklikleri size kullanım koşullarındaki değişikliklerle aynı şekilde bildiririz (orada bölüm 9). Bunun dışında kullanım koşullarının son hükümleri geçerlidir.</p>
      <p class="hint">Son güncelleme: 5 Aralık 2026</p>"""),
"toms": ("Teknik ve idari tedbirler (TOMs)", "Saldwell’in verilerinizi koruduğu, GDPR md. 32 uyarınca teknik ve idari tedbirler (TOMs).", """
      <h1>Teknik ve idari tedbirler (TOMs)</h1>
      <p class="lead">Saldwell hesabınızdaki verileri koruduğumuz, GDPR md. 32 kapsamındaki tedbirler. Bu belge <a href="/tr/veri-isleme-sozlesmesi/">veri işleme sözleşmesinin</a> 2 numaralı ekidir.</p>

      <h2>1. Gizlilik</h2>
      <ul>
        <li><strong>Fiziksel giriş:</strong> Uygulama ve veri tabanı, Hostinger’ın Frankfurt am Main’deki bir veri merkezinde çalışır. Fiziksel girişi Hostinger düzenler. Hostinger’ın açıklamasına göre bilgi güvenliği yönetimi ISO 27001 sertifikalıdır. Kendimize ait sunucu işletmiyoruz.</li>
        <li><strong>Sisteme erişim:</strong> Parolaları yalnızca scrypt yöntemiyle ve her parola için rastgele bir tuzla karma değer olarak saklarız. Bir parola en az 10 karakterden oluşur. Oturumlardan yalnızca anahtarın SHA-256 karma değerini saklarız. Oturum çerezi HttpOnly, Secure ve SameSite=Lax olarak ayarlanır. Sunucu, yazma isteklerini yalnızca uygulamanın kendi adresinden kabul eder (CSRF’ye karşı koruma). Giriş denemeleri, kayıtlar ve parola sıfırlamaları IP adresi ve e-posta adresi başına sınırlandırılır.</li>
        <li><strong>Verilere erişim:</strong> Her kişinin kendi hesabı vardır. Bir firmada sahip, üye ve mali müşavir rolleri bulunur. Firmayı ve ekibi yalnızca sahip yönetir; mali müşavir yalnızca okuyabilir ve dışa aktarabilir. Sunucu rolü her istekte kontrol eder.</li>
        <li><strong>Ayrım:</strong> Her istek aktif firmayla sınırlıdır; diğer firmaların verilerine ulaşılamaz. Test ve canlı ortamın her birinin kendi kullanıcısıyla ayrı bir veri tabanı vardır. Test ortamında gerçek müşteri verisi işlemeyiz.</li>
      </ul>

      <h2>2. Bütünlük</h2>
      <ul>
        <li><strong>İletim:</strong> Tarayıcı ile uygulama arasındaki bağlantılar TLS (HTTPS) ile şifrelenir. Sunucu bunu tarayıcılara HSTS ile zorunlu kılar. E-postaları da yalnızca TLS üzerinden göndeririz.</li>
        <li><strong>Arayüzün korunması:</strong> Sıkı bir içerik güvenliği politikası (Content Security Policy) yalnızca uygulamanın kendi adresinden gelen betiklere izin verir. Uygulama başka sitelere gömülemez.</li>
        <li><strong>Kayıt:</strong> Sunucu önemli hesap olaylarını, örneğin kayıt, e-posta adresinin onaylanması, giriş, çıkış ve parola değişikliğini, zaman bilgisiyle bir kayda (audit_log) yazar.</li>
        <li><strong>GoBD arşivi:</strong> Bir fatura tamamlandığında sunucu, fatura verilerinin aslını SHA-256 sağlama toplamıyla saklar. Bundan sonra uygulama faturayı artık değiştirmez. Asıllar yalnızca eklenir, asla üzerine yazılmaz. Arşivdeki her değişiklik, kayıtları sağlama toplamlarıyla birbirine zincirlenmiş bir günlüğe yazılır.</li>
      </ul>

      <h2 id="sicherung">3. Erişilebilirlik ve dayanıklılık</h2>
      <p><strong>Yedekleme ve geri yükleme</strong></p>
      <ul>
        <li>Uygulama sunucusu her gün veri tabanının tamamını yedekler. Yedek sıkıştırılır ve AES-256-GCM ile şifrelenir. Anahtar yalnızca barındırma sağlayıcısında ortam değişkeni olarak ve Saldwell sağlayıcısında çevrim dışı olarak bulunur, asla kodda yer almaz.</li>
        <li>Yedekler, Hostinger’ın Frankfurt am Main’deki sunucusunda web dizininin dışındaki bir klasörde bulunur. Son 14 günlük yedeği ve 12 ay boyunca her ay için bir aylık yedeği saklarız.</li>
        <li>Ayrıca Hostinger otomatik yedekleme yapar.</li>
        <li>Her gün ikinci, bağımsız ve şifrelenmiş bir kopyayı GitHub’daki özel bir depoya koyar ve 30 gün saklarız. Anahtar GitHub’da değildir.</li>
        <li>Bir yedeğin geri yüklenip yüklenemediğini her kod değişikliğinde ve her gün otomatik olarak test ederiz. Bu testler test verileriyle çalışır.</li>
      </ul>
      <p><strong>İzleme</strong></p>
      <ul>
        <li>Her 30 dakikada bir otomatik bir test, uygulamanın ve veri tabanının erişilebilir olup olmadığını kontrol eder.</li>
        <li>Bir şey çökerse veya son yedek 26 saatten eskiyse bize e-posta gelir.</li>
        <li>Bunun için harici bir izleme hizmeti kullanmayız.</li>
      </ul>

      <h2>4. Düzenli gözden geçirme süreci</h2>
      <ul>
        <li>Her kod değişikliğinde tüm testler otomatik olarak çalışır. Bu sırada oluşturulan e-faturaları resmi KoSIT doğrulayıcısı (XRechnung) ve veraPDF (ZUGFeRD için PDF/A-3) ile kontrol ederiz.</li>
        <li>Uygulama az sayıda bağımlılıkla çalışır. Sunucu yalnızca dört harici paket kullanır, tarayıcıdaki arayüz hiç kullanmaz.</li>
        <li>Bu tedbirleri uygulama önemli ölçüde değiştiğinde gözden geçirir ve teknolojinin güncel durumuna uyarlarız.</li>
      </ul>
      <p class="hint">Son güncelleme: 5 Aralık 2026</p>"""),
},
}
