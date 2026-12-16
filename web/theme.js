// Theme before the first paint: dark (the default), light, or whatever the device prefers.
// A classic script in <head>, so the page never flashes in the wrong colours. The settings page calls spoolcoreTheme.set().
(function () {
  var KEY = 'spoolcore-theme';
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

  function pref() {
    try {
      var v = localStorage.getItem(KEY);
      return v === 'light' || v === 'system' ? v : 'dark';
    } catch (e) {
      return 'dark';
    }
  }

  function apply() {
    var p = pref();
    var mode = p === 'system' ? (media && media.matches ? 'light' : 'dark') : p;
    var root = document.documentElement;
    if (mode === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'light' ? '#f3f4f9' : '#060610');
    // The Android app colours its status bar and loading screen to match (older apps lack theme()).
    try { if (window.LupznApp && typeof window.LupznApp.theme === 'function') window.LupznApp.theme(mode); } catch (e) {}
    return mode;
  }

  window.spoolcoreTheme = {
    pref: pref,
    set: function (p) {
      try { localStorage.setItem(KEY, p); } catch (e) {}
      return apply();
    },
  };
  if (media && media.addEventListener) media.addEventListener('change', function () { if (pref() === 'system') apply(); });
  apply();
})();
