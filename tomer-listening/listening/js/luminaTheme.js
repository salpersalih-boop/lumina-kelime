/* Lumina ile aynı tema: Lumina'nın kaydettiği mod (lumina_theme) ve renk paleti
   (lumina_palette) burada da uygulanır. Böylece dinleme sayfası Lumina'da seçtiğin
   açık/koyu temayı ve renkleri kullanır; buradaki tema düğmesi de Lumina'nın ayarını değiştirir.
   Bu dosya <body>'nin hemen başında, ilk boyamadan önce çalışır (yanıp sönmeyi önler). */
(function () {
  var MODE_KEY = 'lumina_theme', PALETTE_KEY = 'lumina_palette';
  var CLASSIC = { base: '#0d0f18', surface: '#13162a', card: '#1a1e35', elevated: '#20253f', text: '#e8eaf5', muted: '#6b7280', dim: '#9ca3af' };
  var HEX = /^#[0-9a-f]{6}$/i;
  var applied = [];

  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function mode() { var m = read(MODE_KEY); return m === 'light' || m === 'system' ? m : 'dark'; }
  function isLight() {
    var m = mode();
    return m === 'light' || (m === 'system' && window.matchMedia && !window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function palette() {
    try {
      var p = JSON.parse(read(PALETTE_KEY) || 'null');
      if (p && HEX.test(p.a1) && HEX.test(p.a2) && p.id !== 'lumina') return p;
    } catch (e) { /* bozuk kayıt */ }
    return null;
  }
  function rgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
  function rgba(h, a) { var c = rgb(h); return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + a + ')'; }
  function hue(h) {
    var c = rgb(h).map(function (x) { return x / 255; }), r = c[0], g = c[1], b = c[2];
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!d) return 230;
    var x = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return Math.round((x * 60 + 360) % 360);
  }
  function set(n, v) { document.body.style.setProperty(n, v, 'important'); applied.push(n); }

  function apply() {
    var body = document.body, light = isLight(), p = palette();
    body.classList.toggle('light-theme', light);
    applied.forEach(function (n) { body.style.removeProperty(n); });
    applied = [];
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', light ? '#f0f2f9' : '#161c42');
    if (!p) return;
    var a1 = p.a1, a2 = p.a2;
    set('--accent-1', a1);
    set('--accent-2', a2);
    set('--border', rgba(a1, light ? 0.28 : 0.3));
    set('--border-hover', rgba(a1, light ? 0.6 : 0.65));
    set('--shadow-glow', '0 0 24px ' + rgba(a1, 0.3));
    if (!light) {
      var h = hue(a1), c = p.id === 'klasik' ? CLASSIC : null;
      set('--bg-base', c ? c.base : 'hsl(' + h + ', 42%, 13%)');
      set('--bg-surface', c ? c.surface : 'hsl(' + h + ', 42%, 17%)');
      set('--bg-card', c ? c.card : 'hsl(' + h + ', 42%, 22%)');
      set('--bg-elevated', c ? c.elevated : 'hsl(' + h + ', 42%, 27%)');
      set('--text-primary', c ? c.text : 'hsl(' + h + ', 60%, 96%)');
      set('--text-muted', c ? c.muted : 'hsl(' + h + ', 30%, 72%)');
      set('--text-dim', c ? c.dim : 'hsl(' + h + ', 35%, 82%)');
      var k = c ? [0.12, 0.07] : [0.35, 0.28];
      set('background-image', 'radial-gradient(ellipse 80% 60% at 50% -10%, ' + rgba(a1, k[0]) + ' 0%, transparent 70%), ' +
        'radial-gradient(ellipse 60% 50% at 90% 90%, ' + rgba(a2, k[1]) + ' 0%, transparent 60%)');
    } else {
      set('background-image', 'radial-gradient(ellipse 80% 60% at 50% -10%, ' + rgba(a1, 0.15) + ' 0%, transparent 70%), ' +
        'radial-gradient(ellipse 50% 40% at 90% 90%, ' + rgba(a2, 0.1) + ' 0%, transparent 60%)');
    }
  }

  // Düğme: açık ↔ koyu (Lumina'daki tema düğmesiyle aynı davranış)
  function toggle() {
    try { localStorage.setItem(MODE_KEY, isLight() ? 'dark' : 'light'); } catch (e) { /* gizli mod */ }
    apply();
  }

  // Lumina başka bir sekmede temayı değiştirirse burası da güncellenir
  window.addEventListener('storage', function (e) { if (e.key === MODE_KEY || e.key === PALETTE_KEY) apply(); });

  window.LuminaTheme = { apply: apply, toggle: toggle, isLight: isLight };
  apply();
})();
