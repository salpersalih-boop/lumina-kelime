/* ============================================================
   LUMINA — LİSTELERİM (kullanıcının kendi kelime listeleri)
   En çok 2 liste, toplam 200 kelime; kelimeler 100'erli gruplara bölünür (150 → 100 + 50).
   Kart, test, yazı, eşleştirme ve yarış hazır dillerle aynı kodu kullanır: her liste
   LANGUAGES'e gizli bir dil (liste1, liste2) olarak eklenir.

   Kayıt: localStorage (lumina_lists_<uid>) + Firestore users/{uid}/lists/mine
     { l1: LİSTE, l2: LİSTE, updatedAt }
     LİSTE = { id, name, lang, next, at, words: ["kimlik\tkelime\tanlam", …] }  (boş yuva: id = '')
   Sınırı artırmak için: buradaki MAX_WORDS ve firestore.rules → lists bölümündeki sayı BİRLİKTE değişir.

   İlerleme kartlarda sıra numarasıyla tutulur. Kelime silinince/eklenince kaymasın diye
   ilerlemenin yanına o andaki kelime kimlikleri (ids) yazılır, okunurken yeni sıraya taşınır (remap).
============================================================ */
const MyLists = (() => {
    const MAX_LISTS = 2, MAX_WORDS = 200, GROUP = 100;
    const SLOTS = ['l1', 'l2'];
    const EDIT = 'myListEditScreen';
    const emptyList = (at = 0) => ({ id: '', name: '', lang: 'en', next: 1, at, words: [] });

    const $ = id => document.getElementById(id);
    const uid = () => { const s = AuthManager.getSession(); return s && s.uid ? s.uid : ''; };
    const storeKey = () => 'lumina_lists' + (uid() ? '_' + uid() : '');
    const flagKey = n => `lumina_${n}` + (uid() ? '_' + uid() : '');
    const flag = (n, v) => { try { return v === undefined ? localStorage.getItem(flagKey(n)) : localStorage.setItem(flagKey(n), v); } catch { return null; } };
    const codeOf = slot => 'liste' + slot.slice(1);
    const slotOf = code => /^liste[12]$/.test(code || '') ? 'l' + code.slice(5) : null;
    const isMine = code => !!slotOf(code);

    const clean = (s, max) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
    const keyOf = s => s.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();

    // ── veri ──
    let synced = null;        // bulutla eşitlenen hesabın uid'si
    let syncProblem = false;

    function sanitize(l) {
        if (!l || !l.id || !Array.isArray(l.words)) return emptyList(+(l && l.at) || 0);
        const seen = new Set();
        const words = l.words.map(String).filter(w => { const id = parseInt(w, 10); if (!(id > 0) || seen.has(id) || w.split('\t').length < 3) return false; seen.add(id); return true; }).slice(0, MAX_WORDS);
        return { id: String(l.id), name: clean(l.name, 40) || 'Listem', lang: baseLang(l.lang).code, next: Math.max(+l.next || 1, ...[...seen].map(i => i + 1), 1), at: +l.at || 0, words };
    }
    function load() {
        let raw = {};
        try { raw = JSON.parse(localStorage.getItem(storeKey()) || '{}') || {}; } catch { /* yoksay */ }
        return { l1: sanitize(raw.l1), l2: sanitize(raw.l2) };
    }
    function store(d) { localStorage.setItem(storeKey(), JSON.stringify(d)); refreshLanguages(); }

    const parseWord = (w) => { const [id, en, tr] = w.split('\t'); return { id: +id, en: clean(en, 80), tr: clean(tr, 120) }; };
    const live = (d = load()) => SLOTS.filter(s => d[s].id);
    const total = (d = load()) => SLOTS.reduce((n, s) => n + d[s].words.length, 0);

    const studyLangs = () => LANGUAGES.filter(l => !l.module && !l.hidden && !l.soon);
    function baseLang(code) { return LANGUAGES.find(l => l.code === code && !l.module && !l.hidden) || LANGUAGE_BY_CODE.en; }

    // ── dil kaydı: hazır dillerin kullandığı bütün ekranlar listeyi bir dil gibi görür ──
    SLOTS.forEach(slot => {
        const code = codeOf(slot);
        const lang = {
            code, key: 'Liste' + slot.slice(1), hidden: true, userList: true, csv: 'liste', api: null, defaultGroups: 1,
            loader: async () => slot,
            parse: s => ({ words: load()[s].words.map(parseWord).map((w, i) => ({ id: w.id, groupId: Math.floor(i / GROUP) + 1, english: w.en, turkish: w.tr })), verbs: [] })
        };
        LANGUAGES.push(lang);
        LANGUAGE_BY_CODE[code] = lang;
        LANGUAGE_BY_KEY[lang.key] = lang;
    });
    function refreshLanguages() {
        const d = load();
        SLOTS.forEach(slot => {
            const lang = LANGUAGE_BY_CODE[codeOf(slot)], b = baseLang(d[slot].lang);
            Object.assign(lang, { label: d[slot].name || 'Listem', upper: d[slot].name, flag: b.flag, short: b.short, tts: b.tts, theme: b.theme, sub: `📒 ${d[slot].name}` });
            delete wordCache[lang.key];
        });
    }

    // ── ilerlemeyi yeni kelime sırasına taşı (js/app/progress.js çağırır) ──
    const orderOf = slot => load()[slot].words.map(w => parseInt(w, 10));
    function stampProgress(code, p) {
        const slot = slotOf(code);
        p.lid = load()[slot].id;
        p.ids = orderOf(slot);
    }
    function remap(code, p) {
        const slot = slotOf(code), list = load()[slot];
        if (p.lid && p.lid !== list.id) return null;            // bu yuvadaki eski listenin ilerlemesi
        const now = orderOf(slot), old = p.ids;
        if (!old || old.length === now.length && old.every((v, i) => v === now[i])) return p;
        const at = new Map(now.map((id, i) => [id, i]));
        const byId = new Map(list.words.map(parseWord).map(w => [w.id, w]));
        const out = { timeLogs: p.timeLogs || [], lid: list.id, ids: now };
        const grp = i => { const k = `group${Math.floor(i / GROUP) + 1}`; return out[k] || (out[k] = { known: [], errors: [], unsure: [], testErrors: [], writeErrors: [] }); };
        Object.keys(p).filter(k => /^group\d+$/.test(k)).forEach(k => {
            const base = (parseInt(k.slice(5), 10) - 1) * GROUP;
            ['known', 'errors', 'unsure'].forEach(f => (p[k][f] || []).forEach(i => {
                const pos = at.get(old[base + i]);
                if (pos !== undefined) grp(pos)[f].push(pos % GROUP);
            }));
            ['testErrors', 'writeErrors'].forEach(f => (p[k][f] || []).forEach(e => {
                const id = typeof e === 'object' ? e.id : e, pos = at.get(id);
                if (pos !== undefined) grp(pos)[f].push(typeof e === 'object' ? { ...e, en: byId.get(id).en, tr: byId.get(id).tr } : e);
            }));
        });
        return out;
    }
    function knownPct(slot, d) {
        try {
            const raw = localStorage.getItem(AuthManager.progressKey(codeOf(slot)));
            const p = raw && remap(codeOf(slot), JSON.parse(raw));
            if (!p) return 0;
            const known = Object.keys(p).filter(k => k.startsWith('group')).reduce((n, k) => n + (p[k].known || []).length, 0);
            return Math.round(known / Math.max(1, d[slot].words.length) * 100);
        } catch { return 0; }
    }

    // ── bulut ──
    function docRef(user) {
        const db = AuthManager.getDb();
        return user && db ? db.collection('users').doc(user).collection('lists').doc('mine') : null;
    }
    // İki cihazın listelerini birleştir: aynı yuvada yeni olan kazanır.
    // Yuvada iki ayrı liste varsa (biri çevrimdışı eklenmiş) boş yuva varken ikisi de korunur.
    function merge(local, remote) {
        const out = {};
        const extra = [];
        SLOTS.forEach(s => {
            const a = local[s], b = remote[s];
            const [win, lose] = a.at > b.at ? [a, b] : [b, a];
            out[s] = win;
            if (win.id && lose.id && win.id !== lose.id) extra.push(lose);
        });
        extra.forEach(l => {
            const free = SLOTS.find(s => !out[s].id);
            if (free && !SLOTS.some(s => out[s].id === l.id) && total(out) + l.words.length <= MAX_WORDS) out[free] = { ...l, at: Date.now() };
        });
        return out;
    }
    async function pull(user = uid()) {
        const ref = docRef(user);
        if (!ref) return;
        const snap = await ref.get();
        if (user !== uid()) return;                               // bu arada hesap değişti
        const local = load();
        const r = snap.exists ? snap.data() : {};
        const remote = { l1: sanitize(r.l1), l2: sanitize(r.l2) };
        const merged = merge(local, remote);
        if (JSON.stringify(merged) !== JSON.stringify(local)) store(merged);
        synced = user;
        if (JSON.stringify(merged) !== JSON.stringify(remote) && (live(merged).length || snap.exists)) await push();
        else syncProblem = false;
        renderHome();
    }
    async function push() {
        const ref = docRef(uid());
        if (!ref) return;
        try {
            await ref.set({ ...load(), updatedAt: Date.now() });
            syncProblem = false;
        } catch (e) {
            syncProblem = true;
            console.warn('Listeler hesaba gönderilemedi:', e.code || e.message);
        }
        renderHome();
    }
    let pulling = null;
    // Açılışta/girişte: önce liste, sonra (auth.js) ilerleme çekilir
    function start(user) {
        refreshLanguages();
        renderHome();
        pulling = pull(user).catch(e => { syncProblem = e.code === 'permission-denied' && live().length > 0; renderHome(); console.warn('Listeler okunamadı:', e.code || e.message); });
        return pulling;
    }
    const settle = ms => Promise.race([pulling || Promise.resolve(), new Promise(r => setTimeout(r, ms))]);

    // ── ana sayfa bölümü ──
    function renderHome() {
        const box = $('myLists');
        if (!box) return;
        const d = load(), slots = live(d), used = total(d), left = MAX_WORDS - used;
        const cards = slots.map(s => {
            const l = d[s], b = baseLang(l.lang), groups = Math.max(1, Math.ceil(l.words.length / GROUP));
            return `
            <div class="ml-card">
              <button type="button" class="ml-open" data-ml="open" data-slot="${s}">
                <span class="ml-flag"><span class="flag-emoji${isFlagEmoji(b.flag) ? ' is-flag' : ''}">${b.flag}</span><span class="flag-code">${escapeHtml(b.short)}</span></span>
                <span class="ml-info"><b>${escapeHtml(l.name)}</b><small>${l.words.length} kelime · ${groups} grup · %${knownPct(s, d)} biliniyor</small></span>
              </button>
              <button type="button" class="ml-edit" data-ml="edit" data-slot="${s}" aria-label="${escapeHtml(l.name)} listesini düzenle" title="Düzenle">✏️</button>
            </div>`;
        }).join('');
        const canAdd = slots.length < MAX_LISTS && left > 0;
        const add = canAdd ? `
            <button type="button" class="ml-add" data-ml="new">
              <span class="ml-plus" aria-hidden="true">＋</span>
              <span class="ml-info"><b>${slots.length ? 'Yeni liste ekle' : 'Kendi listeni ekle'}</b><small>${slots.length ? `${left} kelimelik yerin var` : 'Excel yükle, yapıştır ya da tek tek yaz'}</small></span>
            </button>` : '';
        const more = !canAdd ? (flag('wantmore')
            ? '<p class="ml-more">✅ İsteğini aldık. Sınır artınca burada göreceksin.</p>'
            : `<p class="ml-more">${left > 0 ? `En çok ${MAX_LISTS} liste açılıyor` : `Şimdilik ${MAX_WORDS} kelime`}, yakında artacak. <button type="button" data-ml="want">Daha fazla istiyorum</button></p>`) : '';
        box.innerHTML = `
            <div class="ml-top"><h2 class="lang-section-title" id="myListsTitle">Listelerim</h2>
              <span class="ml-count"><i style="--p:${Math.min(100, used / MAX_WORDS * 100)}%"></i>${used} / ${MAX_WORDS} kelime</span></div>
            <div class="ml-grid" data-count="${slots.length + (canAdd ? 1 : 0)}">${cards}${add}</div>${more}
            ${syncProblem ? '<p class="ml-more">⚠️ Listelerin şimdilik yalnızca bu cihazda kayıtlı, hesabına gönderilemedi. İnternetini kontrol edip sayfayı yenile.</p>' : ''}`;
    }

    async function open(slot) {
        if (!load()[slot]?.id) return false;
        refreshLanguages();
        await selectLanguage(codeOf(slot));
        return true;
    }

    async function wantMore() {
        flag('wantmore', '1');
        renderHome();
        showToast('İsteğin alındı', '🙌');
        const db = AuthManager.getDb();
        // Kaç kişinin istediği: Firebase Console → users → wantsMoreWords alanı olanlar
        if (db && uid()) db.collection('users').doc(uid()).set({ wantsMoreWords: Date.now() }, { merge: true }).catch(() => { });
    }

    // İlk giriş: hiç çalışmamış ve listesi olmayan kullanıcıya bir kez sorulur
    let allPulled = null;     // liste ve ilerlemesi inen hesap (auth.js → pullAll sonunda bildirir)
    async function maybeWelcome(pulledUid) {
        if (pulledUid) allPulled = pulledUid;
        if (!uid() || synced !== uid() || allPulled !== uid() || flag('welcome') || live().length) return;
        if (!$('languageScreen')?.classList.contains('active') || Router.isRestoring()) return;
        const studied = LANGUAGES.some(l => { try { return localStorage.getItem(AuthManager.progressKey(l.code)); } catch { return false; } })
            || ['tomergr', 'dersgr'].some(c => localStorage.getItem(AuthManager.progressKey(c)));
        flag('welcome', '1');
        if (studied) return;
        if (await askConfirm('Kendi kelimelerini ekleyebilir ya da hazır dil listelerinden birini seçebilirsin. İkisini de sonradan yapabilirsin.',
            { title: 'Nasıl başlamak istersin?', icon: '📒', ok: 'Kendi listemi ekle', cancel: 'Hazır listeler' })) openEditor(null);
    }

    /* ══════════════ DÜZENLEYİCİ (yeni liste / listeyi düzenle) ══════════════ */
    let dr = null;   // { slot, name, lang, rows:[{key,id,en,tr,on,imp}], tab, filter, imp, dirty, next }
    let rowKey = 1;
    const newRow = (en, tr, extra = {}) => ({ key: rowKey++, id: 0, en: clean(en, 80), tr: clean(tr, 120), on: true, ...extra });

    function openEditor(slot) {
        const d = load();
        if (slot && !d[slot].id) return;
        // Kaydedilmemiş taslak (tarayıcının geri tuşuyla çıkılmış) aynı liste içinse kaybolmasın
        if (dr && dr.dirty && dr.slot === slot && dr.uid === uid()) { renderEditor(); showScreen(EDIT); showToast('Kaydetmediğin değişiklikler duruyor', '📝'); return; }
        if (!slot && live(d).length >= MAX_LISTS) { showMessage(`En çok ${MAX_LISTS} liste açabilirsin. Var olan listene kelime ekleyebilir ya da birini silebilirsin.`, { title: 'Liste hakkın doldu', icon: '📒' }); return; }
        const l = slot ? d[slot] : null;
        dr = { uid: uid(), slot, listId: l ? l.id : '', name: l ? l.name : '', lang: l ? l.lang : 'en', rows: l ? l.words.map(parseWord).map(w => newRow(w.en, w.tr, { id: w.id })) : [], tab: 'file', filter: 'all', imp: null, dirty: false };
        renderEditor();
        showScreen(EDIT);
    }

    // Bu listeye en çok kaç kelime sığar (öteki listenin kullandığı düşülür)
    function room() { const d = load(); return MAX_WORDS - SLOTS.filter(s => s !== dr.slot).reduce((n, s) => n + d[s].words.length, 0); }

    // Her satırın durumu: ok | miss (kelime ya da anlam eksik) | dup (daha önce yazılmış)
    function check() {
        const seen = new Set();
        const c = { ok: 0, miss: 0, dup: 0, on: 0 };
        dr.rows.forEach(r => {
            if (!r.en || !r.tr) r.st = 'miss';
            else if (seen.has(keyOf(r.en))) r.st = 'dup';
            else { r.st = 'ok'; seen.add(keyOf(r.en)); }
            c[r.st]++;
        });
        const max = room();
        c.over = c.ok > max;
        if (!c.over) dr.rows.forEach(r => { r.on = true; });
        else {
            let n = 0;
            dr.rows.forEach(r => { if (r.st === 'ok' && r.on && ++n > max) r.on = false; });
        }
        c.on = dr.rows.filter(r => r.st === 'ok' && r.on).length;
        c.max = max;
        return c;
    }

    function renderEditor() {
        const wrap = $(EDIT)?.querySelector('.tm-wrap');
        if (!wrap || !dr) return;
        const tab = (id, label) => `<button type="button" role="tab" aria-selected="${dr.tab === id}" class="ml-tab" data-ml="tab" data-tab="${id}">${label}</button>`;
        wrap.innerHTML = `
          <button type="button" class="tm-back" data-ml="back">← Geri</button>
          <div class="tm-head"><h1>${dr.slot ? 'Listeyi düzenle' : 'Yeni liste'}</h1></div>
          <div class="ml-box ml-fields">
            <label>Liste adı<input type="text" id="mlName" maxlength="40" placeholder="Ör. İngilizce 5. Ünite" value="${escapeHtml(dr.name)}" autocomplete="off"></label>
            <label>Kelimelerin dili<select id="mlLang">${studyLangs().map(l => `<option value="${l.code}"${l.code === dr.lang ? ' selected' : ''}>${escapeHtml(l.label)}</option>`).join('')}</select></label>
          </div>
          <div class="ml-box">
            <div class="ml-tabs" role="tablist">${tab('file', '📄 Excel')}${tab('paste', '📋 Yapıştır')}${tab('one', '✍️ Tek tek')}</div>
            <div id="mlPane"></div>
          </div>
          <div class="ml-box" id="mlRowsBox"></div>
          ${dr.slot ? '<button type="button" class="ml-del" data-ml="delete">🗑️ Bu listeyi sil</button>' : ''}
          <div class="ml-save"><span id="mlSum"></span><button type="button" class="btn-primary" data-ml="save" id="mlSave">Kaydet</button></div>`;
        renderPane();
        renderRows();
    }

    function renderPane() {
        const p = $('mlPane');
        if (dr.tab === 'file') p.innerHTML = `
            <label class="ml-drop" id="mlDrop"><input type="file" id="mlFile" accept=".xlsx,.csv,.txt,.tsv,.xls" >
              <span class="ml-drop-ic" aria-hidden="true">📄</span><b>Excel ya da CSV dosyası seç</b>
              <small>Bir sütunda kelime, yanındaki sütunda Türkçesi olsun</small></label>`;
        else if (dr.tab === 'paste') p.innerHTML = `
            <textarea id="mlPaste" rows="6" spellcheck="false" placeholder="apple - elma&#10;to run - koşmak&#10;&#10;Excel'den kopyaladığın iki sütunu da yapıştırabilirsin"></textarea>
            <button type="button" class="btn-primary" data-ml="paste">Listeye ekle</button>`;
        else p.innerHTML = `
            <form class="ml-one" id="mlOne"><input type="text" id="mlEn" maxlength="80" placeholder="Kelime" aria-label="Kelime" autocomplete="off" autocapitalize="off">
              <input type="text" id="mlTr" maxlength="120" placeholder="Türkçesi" aria-label="Türkçesi" autocomplete="off" autocapitalize="off">
              <button type="submit" class="btn-primary">Ekle</button></form>
            <p class="ml-hint" id="mlOneMsg">Enter'a basarak arka arkaya ekleyebilirsin.</p>`;
    }

    function rowHtml(r, i, c) {
        const tag = r.st === 'miss' ? '<em class="ml-tag miss">eksik</em>' : r.st === 'dup' ? '<em class="ml-tag dup">tekrar</em>' : '';
        const lead = c.over && r.st === 'ok' ? `<input type="checkbox" data-f="on" aria-label="Bu kelimeyi al"${r.on ? ' checked' : ''}>` : `<span class="ml-no">${i + 1}</span>`;
        return `<li class="ml-row ${r.st}${c.over && !r.on && r.st === 'ok' ? ' off' : ''}" data-key="${r.key}">${lead}
            <input type="text" data-f="en" maxlength="80" value="${escapeHtml(r.en)}" placeholder="Kelime" aria-label="Kelime" autocomplete="off" autocapitalize="off">
            <input type="text" data-f="tr" maxlength="120" value="${escapeHtml(r.tr)}" placeholder="Türkçesi" aria-label="Türkçesi" autocomplete="off" autocapitalize="off">
            <button type="button" data-ml="rm" aria-label="Satırı sil" title="Sil">✕</button>${tag}</li>`;
    }

    function renderRows() {
        const box = $('mlRowsBox'), c = check();
        if (!dr.rows.length) {
            box.innerHTML = '<p class="ml-empty">Henüz kelime yok. Yukarıdan eklediklerin burada görünecek, kaydetmeden önce düzeltebilirsin.</p>';
            renderSum(c);
            return;
        }
        if (dr.filter !== 'all' && !c[dr.filter]) dr.filter = 'all';
        const chip = (f, label) => `<button type="button" class="ml-chip ${f}" aria-pressed="${dr.filter === f}" data-ml="filter" data-f="${f}">${label}</button>`;
        const imp = dr.imp;
        const cols = imp ? [...Array(imp.width).keys()] : [];
        const colName = i => { const s = imp.rows.slice(0, 3).map(r => r[i]).filter(Boolean).join(', '); return `${i + 1}. sütun${s ? ` (${s.slice(0, 26)}${s.length > 26 ? '…' : ''})` : ''}`; };
        const sel = (f, v) => `<select data-col="${f}" aria-label="${f === 'word' ? 'Kelime sütunu' : 'Türkçe sütunu'}">${cols.map(i => `<option value="${i}"${i === v ? ' selected' : ''}>${escapeHtml(colName(i))}</option>`).join('')}</select>`;
        box.innerHTML = `
            <div class="ml-chips">${chip('all', `Tümü ${dr.rows.length}`)}${c.miss ? chip('miss', `⚠️ Eksik ${c.miss}`) : ''}${c.dup ? chip('dup', `🔁 Tekrar ${c.dup}`) : ''}</div>
            ${imp ? `<div class="ml-map">${imp.width > 2 ? `<span>Kelime ${sel('word', imp.word)}</span><span>Türkçesi ${sel('tr', imp.tr)}</span>` : ''}<button type="button" class="btn-secondary" data-ml="swap">⇄ Kelime ile Türkçesi ters mi?</button></div>` : ''}
            ${c.over ? `<p class="ml-warn">Bu listeye en çok <b>${c.max}</b> kelime sığıyor, ilk ${c.max} kelimeyi seçtik. İstemediğinin işaretini kaldırıp başkasını seçebilirsin.</p>` : ''}
            ${c.miss || c.dup ? '<p class="ml-hint">Eksik ve tekrar satırlar kaydedilmez. Eksikleri burada tamamlayabilirsin.</p>' : ''}
            <ol class="ml-rows">${dr.rows.map((r, i) => dr.filter === 'all' || r.st === dr.filter ? rowHtml(r, i, c) : '').join('')}</ol>`;
        renderSum(c);
    }
    function renderSum(c) {
        const g = Math.ceil(c.on / GROUP);
        const parts = g > 1 ? ` · ${[...Array(g).keys()].map(i => Math.min(GROUP, c.on - i * GROUP)).join(' + ')}` : '';
        $('mlSum').innerHTML = `<b>${c.on}</b> / ${c.max} kelime${parts}`;
        $('mlSave').disabled = c.on === 0;
    }

    function addRows(list) { dr.rows.push(...list); dr.dirty = true; dr.filter = 'all'; }

    function addImport(res) {
        const g = ListImport.guess(res.rows);
        dr.impNo = (dr.impNo || 0) + 1;
        dr.imp = { rows: g.header ? res.rows.slice(1) : res.rows, word: g.word, tr: g.tr, width: g.width, no: dr.impNo };
        addRows(importRows());
        renderRows();
        if (res.cut) showMessage('Dosya çok uzun, ilk 2.000 satırı okundu.', { title: 'Dosyanın başı alındı', icon: '✂️' });
        $('mlRowsBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    const importRows = () => dr.imp.rows.map(r => newRow(r[dr.imp.word], r[dr.imp.tr], { imp: dr.imp.no })).filter(r => r.en || r.tr);
    function remapImport() {
        const first = dr.rows.findIndex(r => r.imp === dr.imp.no);
        const rest = dr.rows.filter(r => r.imp !== dr.imp.no);
        rest.splice(first < 0 ? rest.length : first, 0, ...importRows());
        dr.rows = rest;
        dr.dirty = true;
        renderRows();
    }

    async function readFile(file) {
        if (!file) return;
        const drop = $('mlDrop');
        drop?.classList.add('busy');
        try {
            const res = await ListImport.fromFile(file);
            if (!dr) return;
            if (!dr.name) { dr.name = clean(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), 40); $('mlName').value = dr.name; }
            addImport(res);
        } catch (e) {
            if (!(e instanceof ListImport.ImportError)) console.warn('Dosya okunamadı:', e);
            showMessage(e instanceof ListImport.ImportError ? e.message : 'Dosya okunamadı. Kelimeleri kopyalayıp "Yapıştır" bölümüne koymayı dene.', { title: 'Dosya açılamadı', tone: 'warn' });
        } finally {
            drop?.classList.remove('busy');
            const inp = $('mlFile');
            if (inp) inp.value = '';
        }
    }

    function addOne() {
        const en = clean($('mlEn').value, 80), tr = clean($('mlTr').value, 120), msg = $('mlOneMsg');
        if (!en || !tr) { msg.textContent = '⚠️ Hem kelimeyi hem Türkçesini yaz.'; (en ? $('mlTr') : $('mlEn')).focus(); return; }
        if (dr.rows.some(r => keyOf(r.en) === keyOf(en))) { msg.textContent = `🔁 "${en}" listende zaten var.`; $('mlEn').select(); return; }
        if (check().ok >= room()) { msg.textContent = `⚠️ Yer kalmadı: bu listeye en çok ${room()} kelime sığıyor.`; return; }
        addRows([newRow(en, tr)]);
        renderRows();
        msg.textContent = `✅ "${en}" eklendi.`;
        $('mlEn').value = $('mlTr').value = '';
        $('mlEn').focus();
    }

    async function save() {
        const btn = $('mlSave');
        if (btn.disabled) return;
        const c = check();
        if (c.miss && !await askConfirm(`${c.miss} satırda kelime ya da Türkçesi eksik. Bunlar listeye alınmayacak.`, { title: 'Eksik satırlar var', icon: '⚠️', ok: `${c.on} kelimeyi kaydet`, cancel: 'Tamamlayayım' })) { dr.filter = 'miss'; renderRows(); return; }
        btn.disabled = true;
        btn.textContent = 'Kaydediliyor…';
        try {
            // Yeni cihazda hesaptaki listeler inmeden yazılırsa üstüne binmesin
            if (synced !== uid()) await settle(5000);
            const d = load();
            let slot = dr.slot;
            if (slot && d[slot].id !== dr.listId) slot = SLOTS.find(s => d[s].id === dr.listId) || null;   // başka cihazda yer değişmiş/silinmiş
            if (!slot) slot = SLOTS.find(s => !d[s].id);
            const others = SLOTS.filter(s => s !== slot).reduce((n, s) => n + d[s].words.length, 0);
            if (!slot || others + c.on > MAX_WORDS) {
                await showMessage('Hesabında başka cihazdan eklenmiş listeler var ve yer yetmiyor. Kelimelerin burada duruyor, birazını kaldırıp tekrar dene.', { title: 'Yer yetmedi', tone: 'warn' });
                renderRows();
                return;
            }
            const old = d[slot].id === dr.listId && dr.listId ? d[slot] : null;
            let next = old ? old.next : 1;
            const words = dr.rows.filter(r => r.st === 'ok' && r.on).map(r => `${r.id || next++}\t${r.en}\t${r.tr}`);
            d[slot] = { id: old ? old.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: clean(dr.name, 40) || 'Listem', lang: dr.lang, next, at: Date.now(), words };
            store(d);
            flag('welcome', '1');
            push();
            dr = null;
            showToast(`${words.length} kelime kaydedildi`);
            Nav.dropCurrent();
            await open(slot);
        } catch (e) {
            console.error(e);
            showMessage('Liste kaydedilemedi. Tarayıcının depolama alanı dolu olabilir.', { title: 'Kaydedilemedi', tone: 'error' });
        } finally {
            if (btn.isConnected) { btn.textContent = 'Kaydet'; if (dr) renderSum(check()); }
        }
    }

    async function remove() {
        const slot = dr.slot, d = load(), l = d[slot];
        if (!await askConfirm(`"${l.name}" listesi, ${l.words.length} kelimesi ve bu listedeki ilerlemen silinecek. Bu geri alınamaz.`, { title: 'Liste silinsin mi?', icon: '🗑️', ok: 'Sil', danger: true })) return;
        d[slot] = emptyList(Date.now());
        store(d);
        const key = AuthManager.progressKey(codeOf(slot));
        localStorage.removeItem(key);
        localStorage.removeItem('lumina_ts_' + key);
        SyncManager.remove(codeOf(slot));
        push();
        dr = null;
        showScreen('languageScreen');
        showToast('Liste silindi', '🗑️');
    }

    async function leave() {
        if (dr && dr.dirty && !await askConfirm('Yaptığın değişiklikler kaydedilmedi.', { title: 'Kaydetmeden çıkılsın mı?', icon: '📝', ok: 'Çık', cancel: 'Kal', danger: true })) return;
        const slot = dr && dr.slot;
        dr = null;
        // Düzenlemeye liste ekranından gelindiyse oraya, ana sayfadan gelindiyse ana sayfaya
        if (slot && state.lang === codeOf(slot) && Nav.has('dashboard')) renderDashboard();
        else showScreen('languageScreen');
    }

    // ── olaylar ──
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-ml]');
        if (!b) return;
        const a = b.dataset.ml, slot = b.dataset.slot;
        if (a === 'open') open(slot);
        else if (a === 'edit') openEditor(slot);
        else if (a === 'edit-current') openEditor(slotOf(state.lang));
        else if (a === 'new') openEditor(null);
        else if (a === 'want') wantMore();
        else if (!dr) return;
        else if (a === 'back') leave();
        else if (a === 'tab') { dr.tab = b.dataset.tab; document.querySelectorAll('.ml-tab').forEach(t => t.setAttribute('aria-selected', t === b)); renderPane(); ($('mlPaste') || $('mlEn'))?.focus({ preventScroll: true }); }
        else if (a === 'filter') { dr.filter = b.dataset.f; renderRows(); }
        else if (a === 'swap') { [dr.imp.word, dr.imp.tr] = [dr.imp.tr, dr.imp.word]; remapImport(); }
        else if (a === 'paste') {
            const res = ListImport.fromText($('mlPaste').value);
            if (!res.rows.length) { $('mlPaste').focus(); showToast('Önce kelimeleri yapıştır', '📋'); return; }
            $('mlPaste').value = '';
            addImport(res);
        }
        else if (a === 'rm') { const key = +b.closest('.ml-row').dataset.key; dr.rows = dr.rows.filter(r => r.key !== key); dr.dirty = true; renderRows(); }
        else if (a === 'save') save();
        else if (a === 'delete') remove();
    });
    const scr = $(EDIT);
    scr?.addEventListener('submit', e => { e.preventDefault(); if (dr) addOne(); });
    scr?.addEventListener('input', e => {
        const t = e.target;
        if (!dr) return;
        if (t.id === 'mlName') { dr.name = t.value; dr.dirty = true; }
        const li = t.closest('.ml-row');
        if (li && t.type === 'text') { const r = dr.rows.find(x => x.key === +li.dataset.key); r[t.dataset.f] = clean(t.value, t.maxLength); dr.dirty = true; renderSum(check()); }
    });
    scr?.addEventListener('change', e => {
        const t = e.target;
        if (!dr) return;
        if (t.id === 'mlFile') { readFile(t.files[0]); return; }
        if (t.id === 'mlLang') { dr.lang = t.value; dr.dirty = true; return; }
        if (t.dataset.col) {
            const other = t.dataset.col === 'word' ? 'tr' : 'word', prev = dr.imp[t.dataset.col];
            dr.imp[t.dataset.col] = +t.value;
            if (dr.imp[other] === +t.value) dr.imp[other] = prev;
            remapImport();
            return;
        }
        const li = t.closest('.ml-row');
        if (!li) return;
        const r = dr.rows.find(x => x.key === +li.dataset.key);
        if (t.type === 'checkbox') {
            const c = check();
            if (t.checked && c.on >= c.max) { t.checked = false; showToast(`En çok ${c.max} kelime seçebilirsin`, '✋'); return; }
            r.on = t.checked;
            li.classList.toggle('off', !r.on);
            renderSum(check());
            return;
        }
        // Yazma bitince satırların durumu (eksik/tekrar) yenilenir; odak yeni kutuda kalır
        setTimeout(() => {
            const f = document.activeElement, fk = f?.closest?.('.ml-row')?.dataset.key, ff = f?.dataset?.f;
            if (!dr || !scr.classList.contains('active')) return;
            renderRows();
            if (fk && ff) scr.querySelector(`.ml-row[data-key="${fk}"] [data-f="${ff}"]`)?.focus({ preventScroll: true });
        }, 0);
    });
    ['dragover', 'dragleave', 'drop'].forEach(ev => scr?.addEventListener(ev, e => {
        const z = e.target.closest?.('.ml-drop');
        if (!z) return;
        e.preventDefault();
        z.classList.toggle('over', ev === 'dragover');
        if (ev === 'drop') readFile(e.dataTransfer.files[0]);
    }));
    window.addEventListener('beforeunload', e => { if (dr && dr.dirty && scr?.classList.contains('active')) e.preventDefault(); });
    AuthManager.onChange(s => { if (!s) { dr = null; synced = null; } refreshLanguages(); renderHome(); });

    refreshLanguages();
    renderHome();

    return {
        start, renderHome, maybeWelcome, openEditor, open, isMine, remap, stampProgress,
        // ── adres (js/app/router.js) ──  /my-lists/new · /my-lists/1 · /my-lists/1/edit
        segments: code => ['my-lists', code.slice(5)],
        route: () => dr && dr.slot ? ['my-lists', dr.slot.slice(1), 'edit'] : ['my-lists', 'new'],
        async restore(segs) {
            if (segs[0] === 'new') { openEditor(null); return null; }
            const slot = 'l' + segs[0];
            if (!SLOTS.includes(slot)) return null;
            if (!load()[slot].id) await settle(5000);
            if (!load()[slot].id) return null;
            if (segs[1] === 'edit') { openEditor(slot); return null; }
            return codeOf(slot);
        },
        refresh(id) {
            if (id !== EDIT) return false;
            if (dr) { renderEditor(); showScreen(EDIT); } else showScreen('languageScreen');
            return true;
        },
        clearCloud: async user => { const ref = docRef(user); if (ref) await ref.delete(); }
    };
})();
