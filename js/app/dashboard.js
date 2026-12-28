/* ============================================================
   LUMINA — EKRANLAR VE ANA PANEL
   Ekran geçişleri, dil kelime sayıları, dashboard çizimi
============================================================ */

// ── EKRAN YÜKSEKLİĞİ ──
// Ekranların üstündeki sabit alan (üst çubuk + varsa e-posta doğrulama şeridi) ölçülür;
// css/style.css'te .screen yüksekliği bundan düşülür, böylece alttaki düğmeler ekranın dışına taşmaz.
function updateChromeHeight() {
    const h = ['.global-top-bar', '.verify-banner'].reduce((sum, sel) => sum + (document.querySelector(sel)?.offsetHeight || 0), 0);
    document.documentElement.style.setProperty('--chrome-h', h + 'px');
}
if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(updateChromeHeight);
    document.querySelectorAll('.global-top-bar, .verify-banner').forEach(el => ro.observe(el));
}
window.addEventListener('resize', updateChromeHeight);

// ── SCREENS MANAGER ──
const screenScroll = {};   // ekran id'si → en son kaydırma yeri

// Ekran geçişi "Sırayla": görünen kutular yukarıdan aşağı teker teker belirir.
// Kutusuz sarmalayıcılar (liste, ızgara) içindekilere açılır; kendi hareketi olan ve sabit duran parçalara dokunulmaz.
function revealScreen(screen) {
    if (!screen.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const items = [];
    const walk = (parent, depth) => {
        for (const el of parent.children) {
            const cs = getComputedStyle(el), r = el.getBoundingClientRect();
            if (cs.position === 'fixed' || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
            const isBox = cs.backgroundImage !== 'none' || cs.borderTopWidth !== '0px' || !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(cs.backgroundColor);
            const isWrap = !isBox && depth < 4 && /^(DIV|SECTION|MAIN|UL|OL)$/.test(el.tagName) && el.children.length > 0
                && !el.matches('.card-scene') && (r.height > 130 || el.children.length > 3);
            if (isWrap) walk(el, depth + 1);
            else if (cs.animationName === 'none' || el.matches('.card-scene')) items.push(el);
        }
    };
    walk(screen, 0);
    items.forEach((el, i) => el.animate(
        [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: cssOpacity(el), transform: 'none' }],
        { duration: 260, delay: Math.min(i, 14) * 34, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' }));
}
const cssOpacity = el => getComputedStyle(el).opacity;

function showScreen(id) {
    const prevId = document.querySelector('.screen.active')?.id;
    if (prevId) screenScroll[prevId] = window.scrollY;
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const el = document.getElementById(id);
    if (!el) return;
    const isBack = Nav.recordScreen(id);   // geri hareketi / fare geri tuşu için (js/app/nav.js)
    el.classList.add('active');

    const topBar = document.getElementById('globalTopBar');
    const switchLangBtn = document.getElementById('btnSwitchLang');

    if (topBar) {
        if (id === 'authScreen') {
            topBar.classList.add('hidden');
        } else {
            topBar.classList.remove('hidden');
            const session = AuthManager.getSession();
            if (session) updateUserUI(session);
        }
    }
    updateChromeHeight();

    if (switchLangBtn) {
        if (id === 'authScreen' || id === 'languageScreen') {
            switchLangBtn.classList.add('hidden');
        } else {
            switchLangBtn.classList.remove('hidden');
        }
    }

    // Geri dönülen ekran bırakıldığı yerden, yeni açılan ekran en üstten başlar; sayfa göz önünde kaymaz
    if (prevId !== id) {
        const y = isBack ? screenScroll[id] || 0 : 0;
        const place = () => window.scrollTo({ top: y, behavior: 'instant' });
        place();
        requestAnimationFrame(() => {
            if (!el.classList.contains('active')) return;
            place();
            revealScreen(el);
        });
    }

    // Dil seçim ekranı açılınca kelime sayılarını güncelle
    if (id === 'languageScreen') {
        renderLanguageCards();
        fetchAndShowLangCounts();
        if (typeof MyLists !== 'undefined') { MyLists.renderHome(); setTimeout(() => MyLists.maybeWelcome(), 400); }
    }
}

// Dil butonlarındaki kelime sayılarını (API veya CSV'den) günceller
async function fetchAndShowLangCounts() {
    const targets = LANGUAGES.filter(l => !l.soon && !l.hidden && !l.module).map(l => ({ lang: l.key, el: 'langDesc' + langIdSuffix(l.code) }));

    await Promise.all(targets.map(async ({ lang, el }) => {
        const p = document.getElementById(el);
        if (!p) return;
        try {
            const { words } = await fetchLanguageWords(lang);
            const cfg = LANGUAGE_BY_KEY[lang];
            const groups = groupCountFor(words.length);
            if (cfg && words.length > 0) groupCounts[cfg.code] = groups;
            p.textContent = words.length > 0
                ? `${words.length.toLocaleString('tr-TR')} kelime`
                : 'Veri yüklenemedi';
        } catch (e) {
            p.textContent = 'Veri yüklenemedi';
        }
    }));
}

// ── DİL SEÇİM EKRANI ──
// Kartlar LANGUAGES listesinden üretilir. İki bölüm:
//   #langModules → çalışma alanları (TÖMER, Derslerim, Dinleyerek Öğren): geniş, yatay kartlar
//   #langGrid    → kelime dilleri
// TÖMER ve Derslerim yalnızca içeriği açık olan hesapta (yerel klasör ya da hesaba özel bulut) görünür.
const MODULE_INFO = {
    futbol:    { desc: 'Futbol terimleri · Kart, test, yazı ve yarış', tag: 'Kişisel' },
    tomer:     { desc: 'Kelime · Gramer · Testler · Dinleme', tag: 'Kişisel' },
    dersler:   { desc: 'Ders notları · normal ve klasik sorular', tag: 'Kişisel' },
    listening: { desc: 'İspanyolca · Portekizce · Kolay, Orta, Zor metinler', tag: 'Yeni' },
};

// Windows bayrak emojilerini çizmez ("🇬🇧" → "GB" harfleri). Öyleyse <html>'e sınıf ekle:
// kartlarda harf bayrak gizlenir, yalnızca dil kodu büyük gösterilir (css: html.no-flag-emoji).
const isFlagEmoji = s => /^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test(s);
(function detectFlagEmoji() {
    try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.textBaseline = 'top';
        ctx.font = '20px sans-serif';
        ctx.fillStyle = '#000';
        ctx.fillText('\u{1F1F9}\u{1F1F7}', 0, 0);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let colored = false;
        for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] > 0 && (Math.abs(d[i] - d[i + 1]) > 20 || Math.abs(d[i + 1] - d[i + 2]) > 20)) { colored = true; break; }
        }
        document.documentElement.classList.toggle('no-flag-emoji', !colored);
    } catch { /* canvas yoksa olduğu gibi kalsın */ }
})();

function langCard(l) {
    const sfx = langIdSuffix(l.code);
    const info = MODULE_INFO[l.code];
    const cls = ['lang-btn', l.module ? 'module-btn' : '', l.theme ? `${l.theme}-theme` : '', l.code === 'listening' ? 'listening-theme' : ''].filter(Boolean).join(' ');
    return `
      <button class="${cls}" id="btnLang${sfx}" data-lang="${l.code}">
        <div class="lang-icon-wrap ${l.code}">
          <span class="flag-emoji${isFlagEmoji(l.flag) ? ' is-flag' : ''}">${l.flag}</span>
          <span class="flag-code">${escapeHtml(l.short)}</span>
        </div>
        <div class="lang-info">
          <h3>${escapeHtml(l.label)}</h3>
          <p id="langDesc${sfx}">${info ? escapeHtml(info.desc) : 'Yükleniyor...'}</p>
        </div>
        ${info ? `<span class="module-tag">${info.tag}</span><span class="module-go" aria-hidden="true">→</span>` : ''}
      </button>`;
}

const HOME_LANGS = 8;       // ana sayfada ilk bakışta görünen dil sayısı
let showAllLangs = false;

function renderLanguageCards() {
    const grid = document.getElementById('langGrid');
    const modules = document.getElementById('langModules');
    if (!grid || !modules) return;
    const ready = {
        tomer: typeof TomerModule !== 'undefined' && TomerModule.isAvailable(),
        dersler: typeof DerslerModule !== 'undefined' && DerslerModule.isAvailable(),
    };
    const visible = LANGUAGES.filter(l => !l.hidden && ready[l.code] !== false && (!l.ownerOnly || AuthManager.isOwner()));
    const mods = visible.filter(l => l.module);
    modules.innerHTML = mods.map(langCard).join('');
    modules.dataset.count = String(mods.length);
    const all = visible.filter(l => !l.module);
    // Çalışılan diller öne gelir; geri kalanı "Tüm diller" ile açılır
    const studied = l => { try { return localStorage.getItem(AuthManager.progressKey(l.code)) !== null; } catch { return false; } };
    const langs = [...all.filter(studied), ...all.filter(l => !studied(l))];
    const shown = showAllLangs ? langs : langs.slice(0, Math.max(HOME_LANGS, all.filter(studied).length));
    grid.innerHTML = shown.map(langCard).join('');
    const more = document.getElementById('btnAllLangs');
    if (more) {
        more.classList.toggle('hidden', !showAllLangs && shown.length === langs.length);
        more.setAttribute('aria-expanded', String(showAllLangs));
        more.textContent = showAllLangs ? 'Daha az göster' : `Tüm diller (${langs.length})`;
        more.onclick = () => { showAllLangs = !showAllLangs; renderLanguageCards(); fetchAndShowLangCounts(); };
    }

    document.querySelectorAll('#langModules .lang-btn, #langGrid .lang-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const lang = LANGUAGE_BY_CODE[btn.dataset.lang];
            if (!lang) return;
            if (lang.code === 'tomer') TomerModule.open();
            else if (lang.code === 'dersler') DerslerModule.open();
            else if (lang.code === 'listening') location.assign(Router.LISTENING + 'languages.html');
            else selectLanguage(lang.code);
        });
    });
}

async function selectLanguage(code) {
    const lang = LANGUAGE_BY_CODE[code];
    if (!lang || lang.soon || (lang.ownerOnly && !AuthManager.isOwner())) return false;
    state.lang = code;
    document.body.classList.remove(...LANGUAGES.filter(l => l.theme).map(l => `theme-${l.theme}`));
    if (lang.theme) document.body.classList.add(`theme-${lang.theme}`);
    await loadLanguageData(lang.key);
    renderDashboard();
    return true;
}

renderLanguageCards();

// ── DASHBOARD RENDER ──
function renderDashboard() {
    const progress = loadProgress();
    const grid = document.getElementById('groupsGrid');
    grid.innerHTML = '';

    let totalWords = 0;
    let totalKnown = 0;
    let totalErrors = 0;

    const totalGrp = activeTotalGroups();

    for (let i = 1; i <= totalGrp; i++) {
        const key = `group${i}`;
        const words = activeWords()[key] || [];
        const gp = getGroupProgress(progress, i);
        const wordCount = words.length;

        totalWords += wordCount;
        totalKnown += gp.known.length;
        totalErrors += (gp.errors.length + gp.unsure.length);

        const newCount = wordCount - gp.known.length - gp.errors.length - gp.unsure.length;
        const pct = wordCount > 0 ? Math.round((gp.known.length / wordCount) * 100) : 0;
        const circumference = 2 * Math.PI * 18;
        const offset = circumference - (pct / 100) * circumference;

        let ringColor = 'var(--accent-1)';   // renk paletine uyar
        if (pct === 100) ringColor = '#4ee8a0';
        else if (pct >= 60) ringColor = '#5ec4f5';

        const hasKnown = gp.known.length > 0;
        const hasErrors = gp.errors.length > 0;
        const hasUnsure = gp.unsure.length > 0;

        const dotsHTML = `
      <div class="group-status-dots">
        <div class="dot ${hasKnown ? 'ok' : ''}"></div>
        <div class="dot ${hasErrors ? 'err' : (hasUnsure ? 'unsure' : '')}"></div>
        <div class="dot ${newCount > 0 ? '' : 'ok'}"></div>
      </div>`;

        const card = document.createElement('button');
        card.className = 'group-card';
        card.id = `groupCard${i}`;
        card.setAttribute('aria-label', `${activeGroupName(i)} – ${wordCount} kelime`);
        card.innerHTML = `
      <div class="group-ring-wrap">
        <svg viewBox="0 0 44 44">
          <circle class="ring-bg"   cx="22" cy="22" r="18"/>
          <circle class="ring-fill" cx="22" cy="22" r="18"
            style="stroke:${ringColor}"
            stroke-dasharray="${circumference}"
            stroke-dashoffset="${offset}"/>
        </svg>
        <div class="ring-pct">${wordCount > 0 ? pct + '%' : '—'}</div>
      </div>
      <span class="group-num">${groupCardNum(i)}</span>
      <span class="group-label" style="font-size:0.6rem; text-align:center; max-width:90px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${activeGroupName(i)}">${groupCardLabel(i)}</span>
      <span class="group-label" style="font-size:0.65rem; color:var(--accent-1);">${wordCount || '—'} kelime</span>
      ${dotsHTML}
    `;
        card.addEventListener('click', () => openGroup(i));
        grid.appendChild(card);
    }

    const pctTotal = totalWords > 0 ? Math.round((totalKnown / totalWords) * 100) : 0;
    document.getElementById('totalProgress').textContent =
        `📚 Toplam: ${totalWords} kelime  ·  ✅ ${totalKnown} biliniyor  ·  🔴 ${totalErrors} hatalı  ·  Genel % ${pctTotal}`;

    // Timeline Rendering
    const timeLogs = progress.timeLogs || [];
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86400000;
    const startOfWeek = startOfToday - (6 * 86400000);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const logsYesterday = timeLogs.filter(l => l.ts >= startOfYesterday && l.ts < startOfToday).sort((a, b) => b.ts - a.ts);
    const logsWeek = timeLogs.filter(l => l.ts >= startOfWeek).sort((a, b) => b.ts - a.ts);
    const logsMonth = timeLogs.filter(l => l.ts >= startOfMonth).sort((a, b) => b.ts - a.ts);

    const renderTLList = (logs, listId, countId) => {
        const cEl = document.getElementById(countId);
        const lEl = document.getElementById(listId);
        if (!cEl || !lEl) return;

        const countOk = logs.filter(x => (!x.type || x.type === 'correct')).length;
        const countUnsure = logs.filter(x => x.type === 'unsure').length;
        const countWrong = logs.filter(x => x.type === 'wrong').length;

        cEl.innerHTML = `✅ ${countOk} | 🤔 ${countUnsure} | ❌ ${countWrong}`;

        if (logs.length === 0) {
            lEl.innerHTML = '<div class="tl-empty">Henüz kelime logu yok.</div>';
        } else {
            lEl.innerHTML = logs.map(l => {
                let icon = '✅';
                if (l.type === 'wrong') icon = '❌';
                else if (l.type === 'unsure') icon = '🤔';
                return `
                <div class="tl-item type-${l.type || 'correct'}">
                    <span class="tl-item-en" style="display:flex; align-items:center; gap:6px;">${icon} ${escapeHtml(l.en)}</span>
                    <span class="tl-item-tr">${escapeHtml(l.tr)}</span>
                </div>
                `;
            }).join('');
        }
    };

    renderTLList(logsYesterday, 'tlListYesterday', 'tlCountYesterday');
    renderTLList(logsWeek, 'tlListWeek', 'tlCountWeek');
    renderTLList(logsMonth, 'tlListMonth', 'tlCountMonth');

    // Header title & sub-text updates
    const dashLogoTitle = document.querySelector('#dashboard .logo-title');
    if (dashLogoTitle) {
        dashLogoTitle.textContent = 'Lumina';
    }

    const dashLogoSub = document.querySelector('#dashboard .logo-sub');
    if (dashLogoSub) {
        const sub = (LANGUAGE_BY_CODE[state.lang] || LANGUAGE_BY_CODE.en).sub;
        dashLogoSub.textContent = `${sub} · ${totalGrp} Grup · ${totalWords} Kelime`;
    }

    document.getElementById('btnEditList')?.classList.toggle('hidden', !LANGUAGE_BY_CODE[state.lang]?.userList);

    const modulesSection = document.querySelector('.modules-section');
    if (modulesSection) modulesSection.style.display = '';

    showScreen('dashboard');
}
