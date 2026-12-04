// Designsystem-Seite: nur Beispiele, nichts wird gesendet oder hochgeladen.

// Formular-Beispiel: E-Mail prüfen, Fehler am Feld oder Erfolgsmeldung zeigen
const dsForm = document.querySelector('[data-ds-form]');
if (dsForm) {
  const mail = dsForm.querySelector('#ds-mail');
  const err = dsForm.querySelector('#ds-mail-err');
  const status = dsForm.querySelector('[data-ds-status]');
  const success = dsForm.querySelector('[data-ds-success]');
  dsForm.addEventListener('submit', (e) => e.preventDefault());
  dsForm.querySelector('[data-ds-submit]').addEventListener('click', () => {
    const ok = mail.value.trim() !== '' && mail.checkValidity() && /\.[a-z]{2,}$/i.test(mail.value.trim());
    mail.setAttribute('aria-invalid', ok ? 'false' : 'true');
    err.hidden = ok;
    success.hidden = !ok;
    status.className = 'form-status ' + (ok ? 'ok' : 'err');
    status.textContent = ok ? 'Beispiel: alles ausgefüllt.' : 'Bitte prüfe die E-Mail-Adresse.';
    if (!ok) mail.focus();
  });
}

// Dropzone-Beispiel: Zustand beim Ziehen, Dateiname anzeigen
const zone = document.querySelector('[data-ds-dropzone]');
if (zone) {
  const input = zone.querySelector('input[type="file"]');
  const status = document.querySelector('[data-ds-drop-status]');
  const showName = (file) => {
    if (!file) return;
    const okType = /\.(xml|pdf)$/i.test(file.name);
    zone.classList.toggle('is-error', !okType);
    status.className = 'form-status ' + (okType ? 'ok' : 'err');
    status.textContent = okType ? `Gewählt: ${file.name} (Beispiel, nichts wird hochgeladen)` : `${file.name} ist keine XML- oder PDF-Datei.`;
  };
  ['dragenter', 'dragover'].forEach((t) => zone.addEventListener(t, (e) => { e.preventDefault(); zone.classList.add('is-dragover'); }));
  ['dragleave', 'drop'].forEach((t) => zone.addEventListener(t, (e) => { e.preventDefault(); zone.classList.remove('is-dragover'); }));
  zone.addEventListener('drop', (e) => showName(e.dataTransfer?.files?.[0]));
  input.addEventListener('change', () => showName(input.files[0]));
}
