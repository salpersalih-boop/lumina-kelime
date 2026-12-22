/* ============================================================
   LUMINA — MESAJ PENCERELERİ
   Tarayıcının "… web sitesinin mesajı" kutusu yerine kullanılır. alert/confirm KULLANMA:
     showMessage('Metin', { title, icon, tone })            → Tamam'a basılınca biter
     await askConfirm('Metin', { title, icon, ok, cancel, danger })  → true / false
     showToast('Kopyalandı')                                → kısa bilgi, kendiliğinden kaybolur
   tone: 'info' | 'ok' | 'warn' | 'error'. Stiller: css/style.css → "MESAJ PENCERELERİ"
============================================================ */
const LuminaDialog = (() => {
    let el = null, done = null, lastFocus = null;
    const queue = [];

    function build() {
        el = document.createElement('div');
        el.className = 'ld-overlay hidden';
        el.innerHTML = `
          <div class="ld-card" role="alertdialog" aria-modal="true" aria-labelledby="ldTitle" aria-describedby="ldText">
            <div class="ld-icon" aria-hidden="true"></div>
            <h3 id="ldTitle"></h3>
            <p id="ldText"></p>
            <div class="ld-btns">
              <button type="button" class="btn-secondary" data-ld="no"></button>
              <button type="button" class="btn-primary" data-ld="yes"></button>
            </div>
          </div>`;
        document.body.appendChild(el);
        el.addEventListener('click', e => {
            const b = e.target.closest('[data-ld]');
            if (b) close(b.dataset.ld === 'yes');
            else if (e.target === el) close(false);
        });
        // Pencere açıkken tuşlar alttaki ekrana (kart çevirme, sonraki soru) gitmesin
        document.addEventListener('keydown', e => {
            if (!done) return;
            e.stopImmediatePropagation();
            if (e.key === 'Escape') { e.preventDefault(); close(false); }
            else if (e.key === 'Tab') {
                e.preventDefault();
                const bs = [...el.querySelectorAll('button:not(.hidden)')];
                bs[(bs.indexOf(document.activeElement) + 1) % bs.length].focus();
            } else if (!el.contains(document.activeElement)) e.preventDefault();
        }, true);
        window.addEventListener('popstate', () => { if (done) close(false); });
    }

    function next() {
        if (done || !queue.length) return;
        const { text, o, resolve } = queue.shift();
        if (!el) build();
        done = resolve;
        lastFocus = document.activeElement;
        el.querySelector('.ld-card').dataset.tone = o.danger ? 'error' : o.tone || 'info';
        el.querySelector('.ld-icon').textContent = o.icon || { ok: '✅', warn: '⚠️', error: '⛔' }[o.tone] || (o.ask ? '❓' : '💡');
        el.querySelector('#ldTitle').textContent = o.title || (o.ask ? 'Emin misin?' : 'Bilgi');
        el.querySelector('#ldText').textContent = text;
        const [no, yes] = el.querySelectorAll('[data-ld]');
        no.textContent = o.cancel || 'Vazgeç';
        no.classList.toggle('hidden', !o.ask);
        yes.textContent = o.ok || (o.ask ? 'Evet' : 'Tamam');
        yes.classList.toggle('danger', !!o.danger);
        el.classList.remove('hidden');
        (o.danger ? no : yes).focus();      // silme sorularında Enter yanlışlıkla silmesin
    }

    function close(result) {
        if (!done) return;
        const r = done;
        done = null;
        el.classList.add('hidden');
        if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
        r(result);
        setTimeout(next, 0);
    }

    const open = (text, o) => new Promise(resolve => { queue.push({ text: String(text), o, resolve }); next(); });

    let toastEl = null, toastTimer = 0;
    function toast(text, icon = '✅') {
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.className = 'ld-toast';
            toastEl.setAttribute('role', 'status');
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = `${icon} ${text}`;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
    }

    return { message: (t, o = {}) => open(t, o), confirm: (t, o = {}) => open(t, { ...o, ask: true }), toast };
})();
const showMessage = LuminaDialog.message;
const askConfirm = LuminaDialog.confirm;
const showToast = LuminaDialog.toast;
