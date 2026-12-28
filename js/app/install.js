/* ============================================================
   LUMINA — UYGULAMAYI KUR
   Chrome/Edge "bu site kurulabilir" deyince (beforeinstallprompt) iki yerde tuş çıkar:
   ana sayfadaki şerit (✕ ile kapatılabilir) ve sağ üstteki hesap menüsü.
   iPhone/iPad'de tarayıcı kurulum penceresi açtırmaz; tuş orada nasıl ekleneceğini anlatır.
   Kurulu uygulamanın içinde tuş görünmez. Ad, simge ve renk: manifest.webmanifest
============================================================ */
const InstallApp = (() => {
    const HIDE_KEY = 'lumina_install_hidden';
    let offer = null;      // Chrome'un kurulum teklifi (bir kez kullanılabilir)
    let done = false;

    const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const stripHidden = () => { try { return !!localStorage.getItem(HIDE_KEY); } catch { return false; } };

    function update() {
        const can = !done && !standalone() && (!!offer || isIos);
        document.getElementById('btnInstallApp')?.classList.toggle('hidden', !can);
        document.getElementById('installStrip')?.classList.toggle('hidden', !can || stripHidden());
    }

    async function run() {
        document.getElementById('userDropdownMenu')?.classList.add('hidden');
        if (isIos && !offer) {
            showMessage('Safari\'de Paylaş simgesine bas (yukarı oklu kare; görünmüyorsa önce ⋯). Açılan listeden "Ana Ekrana Ekle"yi, sonra "Ekle"yi seç. Uygulamada bir kez daha giriş yapman gerekebilir.', { title: 'iPhone\'a ekle', icon: '📲', ok: 'Anladım' });
            return;
        }
        if (!offer) return;
        const o = offer;
        offer = null;
        o.prompt();
        try { await o.userChoice; } catch { /* pencere kapandı */ }
        update();          // vazgeçildiyse tuş, Chrome yeniden teklif edince geri gelir
    }

    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; update(); });
    window.addEventListener('appinstalled', () => { offer = null; done = true; update(); showToast('Lumina kuruldu', '📲'); });
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-install]');
        if (!b) return;
        if (b.dataset.install === 'hide') { try { localStorage.setItem(HIDE_KEY, '1'); } catch { /* yoksay */ } update(); }
        else run();
    });

    // Telefonun üst çubuğu seçili tasarımın zemin rengini alsın
    const meta = document.querySelector('meta[name="theme-color"]');
    const paint = () => {
        const c = getComputedStyle(document.body).getPropertyValue('--bg-base').trim();
        if (meta && c && meta.content !== c) meta.content = c;
    };
    const watch = new MutationObserver(paint);
    [document.documentElement, document.body].forEach(n => watch.observe(n, { attributes: true, attributeFilter: ['class', 'style'] }));
    paint();
    update();
    return { update };
})();
