// Setzt das gespeicherte Design vor dem ersten Zeichnen (verhindert Aufblitzen).
(function () {
  try {
    var t = localStorage.getItem('saldwell-theme');
    if (t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t);
    else if (window.matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.setAttribute('data-theme', 'dark');
  } catch (e) { /* Speicher gesperrt: Systemeinstellung gilt */ }
})();
