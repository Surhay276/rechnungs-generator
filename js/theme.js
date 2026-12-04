// Hell ist Standard. Dunkel nur, wenn es jemand über den Umschalter gewählt hat.
(function () {
  var d = document.documentElement;
  d.classList.add('js');
  try {
    if (localStorage.getItem('saldwell-theme') === 'dark') d.setAttribute('data-theme', 'dark');
  } catch (e) { /* Speicher gesperrt: hell bleibt */ }
})();
