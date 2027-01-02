// Pre-paint theme preference so there is no colour flash before React mounts.
// Kept as an external file (instead of an inline script) so the Content-Security-Policy
// can use script-src 'self' without 'unsafe-inline'. Fixed English/LTR site.
(function () {
  try {
    var d = document.documentElement;
    d.lang = 'en';
    d.dir = 'ltr';
    if (localStorage.getItem('oy-theme') === 'blue') d.setAttribute('data-theme', 'blue');
  } catch (e) {}
})();
