/* ============================================================
   LUMINA — TÖMER KUR ATLAMA SINAVLARI (A1 → A2 denemeleri)
   İçerik: data/tomer/<seviye>/exams.json (yerel, .gitignore) ya da Firestore tomer/<seviye>_exams
   Biçim: Speakout Achievement test düzeni — Listening, Grammar, Vocabulary, Function, Reading, Writing (100 puan)
   - Dinleme: metni tarayıcı İngilizce sesle okur; her kayıt en fazla 2 kez dinlenir (gerçek sınavdaki gibi).
   - Süre: sınav süresi bitince geçen her dakika için 1 puan düşer (sınav kapanmaz).
   - Writing: noktalama/büyük harf görevi otomatik puanlanır; paragrafta kelime sayısı otomatik,
     geri kalanı örnek cevap + kontrol listesiyle kullanıcı kendisi puanlar.
   - Yarım kalan sınav saklanır (süre işlemeye devam eder); sonuçlar ve son deneme cevapları
     TÖMER ilerlemesinde (progress/tomergr → exams) tutulur.
   Bölüm tipleri: select (listeden harf), tf (True/False), choice (şık), text (yazma),
                   multi (iki doğru şık), rewrite (büyük harf + virgül), essay (paragraf)
============================================================ */
const TomerExam = (() => {
    let ctx = null;            // TomerModule'den: level(), loadProgress(), saveProgress(), loadExams(), showTopic(id), showLevel(), topicTitle(id)
    let data = null;           // exams.json
    let exam = null;           // açık sınav
    let ses = null;            // { examId, lv, startedAt, sec, answers, plays, order }
    let timerId = null;
    let lastResult = null;     // sonuç ekranında gösterilen deneme
    let playing = false;

    const $ = id => document.getElementById(id);
    const wrap = id => $(id)?.querySelector('.tm-wrap');
    const esc = s => escapeHtml(String(s ?? ''));
    const LEVEL_TR = { kolay: 'Kolay', orta: 'Orta', zor: 'Zor' };

    // ── metin karşılaştırma ──
    function norm(s) {
        return String(s || '').toLowerCase()
            .replace(/[’‘`´]/g, "'")
            .replace(/\bcan't\b|\bcannot\b/g, 'can not')
            .replace(/\bwon't\b/g, 'will not')
            .replace(/\bshan't\b/g, 'shall not')
            .replace(/n't\b/g, ' not')
            .replace(/\b(he|she|it|there|that|what|who|where|how)'s (got|been|never|ever|just|already)\b/g, '$1 has $2')
            .replace(/\b(he|she|it|there|that|what|who|where|how|here)'s\b/g, '$1 is')
            .replace(/'m\b/g, ' am').replace(/'re\b/g, ' are').replace(/'ve\b/g, ' have').replace(/'ll\b/g, ' will')
            .replace(/[.,!?;:"()]/g, ' ')
            .replace(/\s+/g, ' ').trim();
    }
    const textOk = (ans, accepted) => !!norm(ans) && accepted.some(a => norm(a) === norm(ans));
    const words = s => String(s || '').trim().split(/\s+/).filter(Boolean);

    // Büyük harf + virgül görevi: modele göre kelime kelime hizala (LCS), her büyük harf ve virgül bir puan
    function rewriteScore(user, model) {
        const tok = s => words(s).map(w => ({ raw: w, low: w.toLowerCase().replace(/[^a-z0-9']/g, ''), cap: /^[A-Z]/.test(w), comma: /,$/.test(w) })).filter(t => t.low);
        const m = tok(model), u = tok(user);
        const n = m.length, k = u.length;
        const L = Array.from({ length: n + 1 }, () => new Int16Array(k + 1));
        for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--)
            L[i][j] = m[i].low === u[j].low ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
        const pair = new Array(n).fill(null);
        for (let i = 0, j = 0; i < n && j < k;) {
            if (m[i].low === u[j].low) { pair[i] = u[j]; i++; j++; }
            else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
        }
        let total = 0, ok = 0;
        const missed = [];
        m.forEach((t, i) => {
            const v = pair[i];
            if (t.cap) { total++; if (v && v.cap) ok++; else missed.push(t.raw.replace(/[,.!]$/, '')); }
            if (t.comma) { total++; if (v && v.comma) ok++; else missed.push(t.raw.replace(/[.!]$/, '') + ' (virgül)'); }
            if (!t.cap && v && v.cap && i > 0) { total++; missed.push(v.raw + ' (büyük harf olmamalı)'); }
        });
        return { ratio: total ? ok / total : 0, ok, total, missed };
    }

    // ── veri ──
    async function ensureData() {
        const lv = ctx.level();
        if (data && data._lv === lv.id) return data;
        data = await ctx.loadExams(lv.id);
        if (data) data._lv = lv.id;
        return data;
    }
    const sesKey = () => AuthManager.progressKey('tomerexam');
    function loadSes() { try { return JSON.parse(localStorage.getItem(sesKey()) || 'null'); } catch { return null; } }
    function saveSes() { if (ses) localStorage.setItem(sesKey(), JSON.stringify(ses)); }
    function clearSes() { localStorage.removeItem(sesKey()); ses = null; }
    const eKey = id => `${ctx.level().id}:${id}`;

    // ── süre ──
    const elapsed = () => Math.floor((Date.now() - ses.startedAt) / 1000);
    function overMinutes(sec, minutes) { const o = sec - minutes * 60; return o > 0 ? Math.ceil(o / 60) : 0; }
    const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    function tick() {
        const el = $('txTimer');
        if (!el || !ses || !exam || !$('tomerExamScreen')?.classList.contains('active')) { stopTimer(); return; }
        const left = exam.minutes * 60 - elapsed();
        if (left >= 0) { el.textContent = '⏱ ' + mmss(left); el.className = 'tx-timer' + (left < 300 ? ' warn' : ''); }
        else { const o = overMinutes(elapsed(), exam.minutes); el.textContent = `⏰ +${mmss(-left)} · −${o} puan`; el.className = 'tx-timer over'; }
    }
    function startTimer() { stopTimer(); tick(); timerId = setInterval(tick, 1000); }
    function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; }

    // ── liste ekranı ──
    async function showList() {
        try { await ensureData(); } catch (e) { data = null; }
        const w = wrap('tomerExamsScreen');
        const lv = ctx.level();
        if (!data || !data.exams || !data.exams.length) {
            w.innerHTML = `${ctx.backBtn('TÖMER ' + lv.label, 'level')}
              <header class="tm-head"><h1>Kur Atlama Sınavı</h1><p>Bu seviye için sınav dosyası (exams.json) bulunamadı.</p></header>`;
            showScreen('tomerExamsScreen');
            return;
        }
        const p = ctx.loadProgress();
        const cur = loadSes();
        const groups = ['kolay', 'orta', 'zor'];
        w.innerHTML = `
          ${ctx.backBtn('TÖMER ' + lv.label, 'level')}
          <header class="tm-head"><h1>🎓 Kur Atlama Sınavı</h1><p>${esc(data.title || '')}</p></header>
          <section class="tm-card tx-rules">
            <h3>Sınav kuralları</h3>
            <ul>
              <li>⏱ Her sınav <strong>${data.exams[0].minutes} dakika</strong>. Süre bitince sınav kapanmaz ama geçen <strong>her dakika 1 puan</strong> düşer.</li>
              <li>🎧 Dinleme metinlerini en fazla <strong>2 kez</strong> dinleyebilirsin. Soruları dinlemeden önce oku.</li>
              <li>✍️ Writing: noktalama görevi otomatik puanlanır; paragrafını bitince örnek cevapla karşılaştırıp kendin puanlarsın.</li>
              <li>💾 Yarıda bırakırsan kaldığın yer saklanır, ama süre işlemeye devam eder.</li>
            </ul>
          </section>
          ${groups.map(g => {
              const list = data.exams.filter(x => x.level === g);
              if (!list.length) return '';
              return `<section class="tm-unit"><h3>${LEVEL_TR[g]} <span>${g === 'kolay' ? 'Kitaptaki test seviyesi' : g === 'orta' ? 'Biraz daha zor, daha çok konu karışık' : 'Sınavdan zor: tuzaklı şıklar, uzun metinler'}</span></h3>
                ${list.map(x => {
                    const r = (p.exams || {})[eKey(x.id)];
                    const going = cur && cur.examId === x.id && cur.lv === lv.id;
                    const pill = going ? `<span class="tm-pill mid">Devam ediyor</span>`
                        : r ? `<span class="tm-pill ${r.last >= 70 ? 'good' : r.last >= 50 ? 'mid' : 'bad'}">${r.last}/100${r.att > 1 ? ' · en iyi ' + r.best : ''}</span>` : '<span class="tm-pill">Yeni</span>';
                    return `<div class="tx-exam-row">
                      <button type="button" class="tm-topic" data-xstart="${esc(x.id)}">
                        <span class="tm-topic-code tx-lv ${esc(g)}">${esc(x.no || '')}</span>
                        <span class="tm-topic-name"><strong>${esc(x.title)}</strong><small>${x.minutes} dk · 100 puan · ${x.sections.length} bölüm${r ? ` · ${r.att} kez çözüldü` : ''}</small></span>
                        ${pill}
                      </button>
                      ${r && !going ? `<button type="button" class="tm-mini" data-xreview="${esc(x.id)}">Sonuç</button>` : ''}
                      ${going ? `<button type="button" class="tm-mini" data-xreset="${esc(x.id)}">Sıfırla</button>` : ''}
                    </div>`;
                }).join('')}</section>`;
          }).join('')}`;
        showScreen('tomerExamsScreen');
    }

    // ── sınavı başlat / devam et ──
    async function start(id) {
        await ensureData();
        exam = (data.exams || []).find(x => x.id === id);
        if (!exam) return;
        const lv = ctx.level().id;
        const cur = loadSes();
        if (cur && cur.examId === id && cur.lv === lv) ses = cur;
        else {
            if (cur && cur.examId && !await askConfirm('Yarım kalan başka bir sınavın var. Bu sınava başlarsan onun cevapları silinir.', { title: 'Diğer sınav silinsin mi?', icon: '📝', ok: 'Sil ve başla', danger: true })) { showList(); return; }
            if (!await askConfirm(`Süren ${exam.minutes} dakika. Başladığın anda işlemeye başlar.`, { title: exam.title, icon: '⏱️', ok: 'Başla', cancel: 'Sonra' })) return;
            ses = { examId: id, lv, startedAt: Date.now(), sec: 0, answers: {}, plays: {}, order: {} };
            // şıkların yeri her denemede karışır
            exam.sections.forEach(s => {
                if (s.type !== 'choice' && s.type !== 'multi') return;
                ses.order[s.id] = s.items.map(it => shuffleIdx(it.o.length));
            });
            saveSes();
        }
        renderSection();
        showScreen('tomerExamScreen');
        startTimer();
    }
    function shuffleIdx(n) {
        const a = [...Array(n).keys()];
        for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
        return a;
    }

    const ans = (s, i) => ((ses.answers[s.id] || {})[i]);
    function setAns(s, i, v) { (ses.answers[s.id] || (ses.answers[s.id] = {}))[i] = v; saveSes(); }
    function answeredCount(s) {
        const a = ses.answers[s.id] || {};
        if (s.type === 'rewrite' || s.type === 'essay') return words(a[0]).length ? 1 : 0;
        return s.items.filter((it, i) => {
            const v = a[i];
            return s.type === 'multi' ? Array.isArray(v) && v.length === 2 : (v !== undefined && v !== null && String(v).trim() !== '');
        }).length;
    }
    const itemCount = s => (s.type === 'rewrite' || s.type === 'essay') ? 1 : s.items.length;

    // ── bölüm ekranı ──
    function renderSection() {
        const s = exam.sections[ses.sec];
        const w = wrap('tomerExamScreen');
        const parts = exam.sections.map((x, k) => {
            const done = answeredCount(x), all = itemCount(x);
            return `<button type="button" class="tx-nav-dot${k === ses.sec ? ' on' : ''}${done === all ? ' done' : done ? ' half' : ''}" data-xsec="${k}" title="${esc(x.part)} ${x.no}">${x.no}</button>`;
        }).join('');
        w.innerHTML = `
          <div class="tx-top">
            <button type="button" class="tm-back" data-act="x-leave">← Çık</button>
            <span id="txTimer" class="tx-timer">⏱</span>
            <button type="button" class="btn-primary tx-finish" data-act="x-finish">Bitir</button>
          </div>
          <nav class="tx-nav">${parts}</nav>
          <section class="tx-sec">
            <p class="tx-part">${esc(s.part)} · ${s.points} puan</p>
            <h2 class="tx-title">${s.no} ${esc(s.title)}</h2>
            ${s.tr ? `<p class="tx-tr">${esc(s.tr)}</p>` : ''}
            ${s.audio ? audioBox(s) : ''}
            ${s.box ? `<div class="tx-box">${s.box.map(b => `<span>${esc(b)}</span>`).join('')}</div>` : ''}
            ${s.list ? `<ul class="tx-list">${s.list.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
            ${s.passage && s.type !== 'select' ? `<article class="tx-passage">${passageHtml(s.passage)}</article>` : ''}
            ${s.passage && s.type === 'select' ? `<article class="tx-passage">${passageHtml(s.passage)}</article>` : ''}
            <div class="tx-items">${itemsHtml(s)}</div>
          </section>
          <div class="tx-pager">
            <button type="button" class="btn-secondary" data-act="x-prev"${ses.sec === 0 ? ' disabled' : ''}>← Önceki</button>
            <span>${ses.sec + 1} / ${exam.sections.length}</span>
            ${ses.sec + 1 < exam.sections.length
                ? `<button type="button" class="btn-primary" data-act="x-next">Sonraki →</button>`
                : `<button type="button" class="btn-primary" data-act="x-finish">Sınavı Bitir ✓</button>`}
          </div>`;
        tick();
        bindInputs(s);
    }

    function passageHtml(text) {
        return String(text).split(/\n\n+/).map(par => `<p>${esc(par).replace(/\n/g, '<br>').replace(/\[(\d+|[A-Z])\]/g, '<b class="tx-gapno">$1</b>').replace(/_{3,}/g, '<span class="tm-blank">______</span>')}</p>`).join('');
    }

    function audioBox(s) {
        const n = ses.plays[s.id] || 0;
        const left = Math.max(0, 2 - n);
        const can = !!window.speechSynthesis;
        return `<div class="tx-audio">
            <button type="button" class="btn-primary" data-xplay="${esc(s.id)}"${!can || left === 0 || playing ? ' disabled' : ''}>${playing ? '🔊 Çalıyor…' : left === 0 ? '🔇 Dinleme hakkın bitti' : n ? '▶ Tekrar dinle' : '▶ Dinle'}</button>
            <span class="tx-plays">Kalan dinleme: <b>${left}</b> / 2</span>
            ${can ? '' : `<p class="tm-warn">Bu tarayıcıda İngilizce ses yok. Metin sınavdan sonra sonuç ekranında görünür; bu bölümü atlayabilirsin.</p>`}
          </div>`;
    }

    function itemsHtml(s) {
        const a = ses.answers[s.id] || {};
        switch (s.type) {
            case 'select': return s.items.map((it, i) => `
                <div class="tx-item"><div class="tx-q">${esc(it.q)}</div>
                  <div class="tx-chips">${s.keys.map(k => `<button type="button" class="tx-chip${a[i] === k ? ' on' : ''}" data-xi="${i}" data-xv="${esc(k)}">${esc(k)}</button>`).join('')}</div></div>`).join('');
            case 'tf': return s.items.map((it, i) => `
                <div class="tx-item tx-row"><div class="tx-q">${i + 1}. ${esc(it.q)}</div>
                  <div class="tx-chips">${['T', 'F'].map(k => `<button type="button" class="tx-chip tf${a[i] === k ? ' on' : ''}" data-xi="${i}" data-xv="${k}">${k === 'T' ? 'True' : 'False'}</button>`).join('')}</div></div>`).join('');
            case 'choice': return s.items.map((it, i) => `
                <div class="tx-item"><div class="tx-q">${i + 1}. ${qHtml(it.q)}</div>
                  <div class="tx-chips">${ses.order[s.id][i].map(k => `<button type="button" class="tx-chip${a[i] === k ? ' on' : ''}" data-xi="${i}" data-xv="${k}">${esc(it.o[k])}</button>`).join('')}</div></div>`).join('');
            case 'multi': return s.items.map((it, i) => `
                <div class="tx-item"><div class="tx-q">${i + 1}. ${esc(it.q)} <small>(iki tane seç)</small></div>
                  <div class="tx-chips col">${ses.order[s.id][i].map(k => `<button type="button" class="tx-chip${(a[i] || []).includes(k) ? ' on' : ''}" data-xi="${i}" data-xm="${k}">${esc(it.o[k])}</button>`).join('')}</div></div>`).join('');
            case 'text': return s.items.map((it, i) => `
                <div class="tx-item"><label class="tx-q" for="txIn${i}">${i + 1}. ${qHtml(it.q)}</label>
                  <input id="txIn${i}" class="auth-input tx-input" data-xt="${i}" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(a[i] || '')}" placeholder="Cevabını yaz"></div>`).join('');
            case 'rewrite': return `
                <div class="tx-item"><p class="tx-orig">${esc(s.text)}</p>
                  <textarea class="auth-input tx-area" data-xt="0" rows="8" placeholder="${esc(s.start || '')}">${esc(a[0] || '')}</textarea></div>`;
            case 'essay': return `
                <div class="tx-item">
                  ${s.prompts.map(p => `<p class="tx-prompt">✏️ ${esc(p)}</p>`).join('')}
                  <textarea class="auth-input tx-area" data-xt="0" rows="12" placeholder="Paragraflarını buraya yaz…">${esc(a[0] || '')}</textarea>
                  <p class="tx-count" id="txCount">${wordInfo(s, a[0])}</p></div>`;
        }
        return '';
    }
    const qHtml = q => esc(q).replace(/_{3,}/g, '<span class="tm-blank">_____</span>');
    function wordInfo(s, text) {
        const n = words(text).length;
        const ok = n >= s.min && n <= s.max;
        return `${n} kelime · hedef ${s.min}–${s.max} ${ok ? '✅' : n ? '⚠️' : ''}`;
    }

    function bindInputs(s) {
        wrap('tomerExamScreen').querySelectorAll('[data-xt]').forEach(el => {
            el.addEventListener('input', () => {
                setAns(s, +el.dataset.xt, el.value);
                if (s.type === 'essay') { const c = $('txCount'); if (c) c.textContent = wordInfo(s, el.value); }
                refreshDots();
            });
        });
    }
    function refreshDots() {
        wrap('tomerExamScreen').querySelectorAll('[data-xsec]').forEach(b => {
            const x = exam.sections[+b.dataset.xsec];
            const done = answeredCount(x), all = itemCount(x);
            b.classList.toggle('done', done === all);
            b.classList.toggle('half', done > 0 && done < all);
        });
    }

    // ── dinleme (Web Speech) ──
    function pickVoices() {
        const vs = (window.speechSynthesis.getVoices() || []).filter(v => /^en(-|_|$)/i.test(v.lang));
        const gb = vs.filter(v => /GB/i.test(v.lang)), us = vs.filter(v => /US/i.test(v.lang));
        const a = gb[0] || us[0] || vs[0] || null;
        const b = vs.find(v => v !== a && /female|zira|samantha|susan|hazel|libby|sonia|aria|jenny/i.test(v.name)) || us.find(v => v !== a) || vs.find(v => v !== a) || a;
        return { a, b };
    }
    function play(secId) {
        const s = exam.sections.find(x => x.id === secId);
        if (!s || !s.audio || playing || !window.speechSynthesis) return;
        if ((ses.plays[s.id] || 0) >= 2) return;
        ses.plays[s.id] = (ses.plays[s.id] || 0) + 1; saveSes();
        const synth = window.speechSynthesis;
        synth.cancel();
        const { a, b } = pickVoices();
        const speakers = [...new Set(s.audio.map(l => l[0]))];
        const rate = exam.level === 'kolay' ? 0.88 : exam.level === 'orta' ? 0.95 : 1.0;
        playing = true; renderSection();
        s.audio.forEach(([sp, text], k) => {
            const u = new SpeechSynthesisUtterance(text);
            const idx = speakers.indexOf(sp);
            const v = idx % 2 === 0 ? a : b;
            if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
            u.rate = rate;
            u.pitch = idx % 2 === 0 ? 1 : (v === a ? 1.25 : 1.05);
            if (k === s.audio.length - 1) u.onend = u.onerror = () => { playing = false; if (exam && $('tomerExamScreen')?.classList.contains('active')) renderSection(); };
            synth.speak(u);
        });
    }

    // ── tıklamalar (sınav ekranı) ──
    function onExamClick(e) {
        const t = e.target;
        const nav = t.closest('[data-xsec]');
        if (nav) { go(+nav.dataset.xsec); return; }
        const pl = t.closest('[data-xplay]');
        if (pl && !pl.disabled) { play(pl.dataset.xplay); return; }
        const s = exam && exam.sections[ses.sec];
        const ch = t.closest('[data-xv]');
        if (ch && s) {
            const i = +ch.dataset.xi, v = s.type === 'choice' ? +ch.dataset.xv : ch.dataset.xv;
            setAns(s, i, ans(s, i) === v ? null : v);
            ch.parentElement.querySelectorAll('.tx-chip').forEach(b => b.classList.toggle('on', b === ch && ans(s, i) === v));
            refreshDots();
            return;
        }
        const mm = t.closest('[data-xm]');
        if (mm && s) {
            const i = +mm.dataset.xi, v = +mm.dataset.xm;
            let cur = (ans(s, i) || []).slice();
            if (cur.includes(v)) cur = cur.filter(x => x !== v);
            else { cur.push(v); if (cur.length > 2) cur.shift(); }
            setAns(s, i, cur);
            mm.parentElement.querySelectorAll('.tx-chip').forEach(b => b.classList.toggle('on', cur.includes(+b.dataset.xm)));
            refreshDots();
            return;
        }
        switch (t.closest('[data-act]')?.dataset.act) {
            case 'x-prev': go(ses.sec - 1); break;
            case 'x-next': go(ses.sec + 1); break;
            case 'x-finish': finish(); break;
            case 'x-leave':
                askConfirm('Cevapların saklanır ama süre işlemeye devam eder.', { title: 'Sınavdan çıkılsın mı?', icon: '🚪', ok: 'Çık', cancel: 'Sınava dön' })
                    .then(yes => { if (yes) { stopSpeech(); stopTimer(); showList(); } });
                break;
        }
    }
    function go(k) {
        if (!exam || k < 0 || k >= exam.sections.length) return;
        stopSpeech();
        ses.sec = k; saveSes();
        renderSection();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function stopSpeech() { if (playing && window.speechSynthesis) window.speechSynthesis.cancel(); playing = false; }

    // ── puanlama ──
    function gradeSection(s, a) {
        a = a || {};
        const items = [];
        let ratio = 0;
        switch (s.type) {
            case 'select': case 'tf':
                s.items.forEach((it, i) => items.push({ ok: a[i] === it.a, your: a[i] ?? '', right: it.a }));
                break;
            case 'choice':
                s.items.forEach((it, i) => items.push({ ok: a[i] === it.a, your: a[i] != null ? it.o[a[i]] : '', right: it.o[it.a] }));
                break;
            case 'multi':
                s.items.forEach((it, i) => {
                    const v = (a[i] || []).slice().sort(), r = it.a.slice().sort();
                    items.push({ ok: v.length === 2 && v[0] === r[0] && v[1] === r[1], your: v.map(k => it.o[k]).join(' + '), right: r.map(k => it.o[k]).join(' + ') });
                });
                break;
            case 'text':
                s.items.forEach((it, i) => items.push({ ok: textOk(a[i], it.a), your: a[i] || '', right: it.a[0] }));
                break;
            case 'rewrite': {
                const r = rewriteScore(a[0] || '', s.model);
                return { score: Math.round(s.points * r.ratio * 2) / 2, items: [], rw: r };
            }
            case 'essay': {
                const n = words(a[0]).length;
                const auto = n >= s.min && n <= s.max ? 2 : (n >= s.min - 5 && n <= s.max + 5 && n > 0) ? 1 : 0;
                return { score: auto, auto, n, items: [] };
            }
        }
        if (items.length) ratio = items.filter(x => x.ok).length / items.length;
        return { score: Math.round(s.points * ratio * 10) / 10, items };
    }
    function essaySelfPoints(s, self) { return (self || []).filter(Boolean).length * 2; }

    function computeTotal(run) {
        let raw = 0;
        exam.sections.forEach(s => {
            const g = run.grades[s.id];
            raw += g.score + (s.type === 'essay' ? essaySelfPoints(s, run.essaySelf) : 0);
        });
        raw = Math.round(raw);
        return { raw, total: Math.max(0, raw - run.pen) };
    }

    async function finish() {
        const empty = exam.sections.reduce((n, s) => n + (itemCount(s) - answeredCount(s)), 0);
        const current = ses;
        if (!await askConfirm(empty ? `${empty} soru boş. Bitirirsen o sorulardan puan alamazsın.` : 'Bütün soruları cevapladın. Bitirince puanını göreceksin.',
            { title: 'Sınav bitirilsin mi?', icon: empty ? '⚠️' : '🏁', ok: 'Bitir', cancel: 'Sınava dön' })) return;
        if (!ses || ses !== current) return;   // pencere açıkken sınavdan çıkılmış olabilir
        stopSpeech(); stopTimer();
        const dur = elapsed();
        const run = { at: Date.now(), dur, pen: overMinutes(dur, exam.minutes), answers: ses.answers, order: ses.order, grades: {}, essaySelf: [] };
        exam.sections.forEach(s => { run.grades[s.id] = gradeSection(s, ses.answers[s.id]); });
        const t = computeTotal(run);
        run.raw = t.raw; run.score = t.total;
        // kaydet
        const p = ctx.loadProgress();
        if (!p.exams) p.exams = {};
        const r = p.exams[eKey(exam.id)] || (p.exams[eKey(exam.id)] = { att: 0, best: 0, last: 0, hist: [] });
        r.att++; r.last = run.score; r.best = Math.max(r.best, run.score);
        r.hist.push({ at: run.at, s: run.score, pen: run.pen, dur });
        if (r.hist.length > 20) r.hist = r.hist.slice(-20);
        r.lastRun = run;
        ctx.saveProgress(p);
        clearSes();
        lastResult = run;
        showResult();
    }

    // ── sonuç ve inceleme ──
    async function review(id) {
        await ensureData();
        exam = (data.exams || []).find(x => x.id === id);
        const r = (ctx.loadProgress().exams || {})[eKey(id)];
        if (!exam || !r || !r.lastRun) { showList(); return; }
        lastResult = r.lastRun;
        showResult();
    }

    function showResult() {
        const run = lastResult;
        const essay = exam.sections.find(s => s.type === 'essay');
        const t = computeTotal(run);
        const byPart = {};
        exam.sections.forEach(s => {
            const g = run.grades[s.id];
            const got = g.score + (s.type === 'essay' ? essaySelfPoints(s, run.essaySelf) : 0);
            const b = byPart[s.part] || (byPart[s.part] = { got: 0, max: 0 });
            b.got += got; b.max += s.points;
        });
        // konulara göre hatalar
        const topicErr = {};
        exam.sections.forEach(s => (run.grades[s.id].items || []).forEach((g, i) => {
            if (g.ok) return;
            const tp = s.items[i].t || s.t;
            if (tp) topicErr[tp] = (topicErr[tp] || 0) + 1;
        }));
        const topics = Object.entries(topicErr).sort((a, b) => b[1] - a[1]);
        const grade = t.total >= 70 ? 'good' : t.total >= 50 ? 'mid' : 'bad';
        wrap('tomerExamResultScreen').innerHTML = `
          ${ctx.backBtn('Sınavlar', 'x-list')}
          <header class="tm-head"><h1>${esc(exam.title)}</h1><p>${new Date(run.at).toLocaleString('tr-TR')} · süre ${mmss(run.dur)}</p></header>
          <section class="tm-card tx-score ${grade}">
            <div class="tx-big">${t.total}<small>/100</small></div>
            <p>${t.total >= 70 ? 'Çok iyi! Kur atlama seviyesindesin. 🎉' : t.total >= 50 ? 'Fena değil, aşağıdaki konuları tekrar et.' : 'Biraz daha çalışmalısın; hatalı konulara bak.'}</p>
            ${run.pen ? `<p class="tm-warn">⏰ Süreyi ${run.pen} dk aştın: −${run.pen} puan (ham puan ${t.raw}).</p>` : ''}
            ${essay && !(run.essaySelf || []).length ? `<p class="tm-warn">✍️ Paragrafını henüz puanlamadın (aşağıda, en fazla +${essay.rubric.length * 2} puan).</p>` : ''}
          </section>
          <section class="tm-card"><h3>📊 Bölümlere göre</h3>
            <div class="tx-parts">${Object.entries(byPart).map(([k, b]) => {
                const pc = Math.round(b.got / b.max * 100);
                return `<div class="tx-part-row"><span>${esc(k)}</span><div class="tm-progress"><div style="width:${pc}%"></div></div><b>${Math.round(b.got * 10) / 10}/${b.max}</b></div>`;
            }).join('')}</div>
          </section>
          ${topics.length ? `<section class="tm-card"><h3>🎯 Yaptığın hataların konuları</h3>
            <ul class="tm-feedback-list">${topics.map(([tp, n]) => `<li class="bad"><span>${esc(ctx.topicTitle(tp))} · <b>${n}</b> hata</span>${ctx.hasTopic(tp) ? `<button type="button" class="tm-mini" data-xtopic="${esc(tp)}">Çalış</button>` : ''}</li>`).join('')}</ul></section>` : ''}
          ${exam.sections.map(s => reviewSection(s, run)).join('')}
          <div class="tm-actions">
            <button type="button" class="btn-primary" data-xstart="${esc(exam.id)}">🔁 Tekrar Çöz</button>
            <button type="button" class="btn-secondary" data-act="x-list">Sınavlar</button>
          </div>`;
        showScreen('tomerExamResultScreen');
    }

    function reviewSection(s, run) {
        const g = run.grades[s.id];
        const a = run.answers[s.id] || {};
        const head = `<summary><span>${s.no}. ${esc(s.part)} · ${esc(s.title)}</span><b>${s.type === 'essay' ? g.score + essaySelfPoints(s, run.essaySelf) : g.score}/${s.points}</b></summary>`;
        let body = '';
        if (s.audio) body += `<details class="tx-script"><summary>🎧 Dinleme metnini göster</summary>${s.audio.map(([sp, tx]) => `<p><b>${esc(sp)}:</b> ${esc(tx)}</p>`).join('')}</details>`;
        if (s.type === 'rewrite') {
            body += `<p><b>Senin metnin:</b></p><p class="tx-your">${esc(a[0] || '—')}</p>
              <p><b>Doğrusu:</b></p><p class="tx-model">${esc(s.model)}</p>
              <p class="tx-tr">${g.rw.ok}/${g.rw.total} büyük harf ve virgül doğru.${g.rw.missed.length ? ' Eksik/yanlış: ' + esc(g.rw.missed.slice(0, 20).join(', ')) : ''}</p>`;
        } else if (s.type === 'essay') {
            const self = run.essaySelf || [];
            body += `<p><b>Senin paragrafın</b> (${g.n} kelime · kelime sayısı puanı ${g.auto}/2):</p><p class="tx-your">${esc(a[0] || '—').replace(/\n/g, '<br>')}</p>
              <p><b>Kendini puanla</b> (her madde 2 puan):</p>
              <div class="tx-rubric">${s.rubric.map((r, k) => `<label><input type="checkbox" data-xrub="${k}"${self[k] ? ' checked' : ''}> ${esc(r)}</label>`).join('')}</div>
              <p><b>Örnek cevap:</b></p><p class="tx-model">${esc(s.model).replace(/\n/g, '<br>')}</p>
              <div class="tm-actions"><button type="button" class="btn-secondary" data-act="x-copy">📋 Paragrafımı kopyala (Claude'a göndermek için)</button></div>`;
        } else {
            body += `<ol class="tx-rev">${s.items.map((it, i) => {
                const r = g.items[i];
                const yours = r.your === '' || r.your == null ? '— (boş)' : r.your;
                return `<li class="${r.ok ? 'ok' : 'no'}"><div class="tx-q">${esc(it.q)}</div>
                  <div>${r.ok ? '✅' : '❌'} Senin cevabın: <b>${esc(yours)}</b>${r.ok ? '' : ` · Doğrusu: <b>${esc(r.right)}</b>`}</div>
                  ${it.ex && !r.ok ? `<div class="tx-ex">${esc(it.ex)}</div>` : ''}</li>`;
            }).join('')}</ol>`;
        }
        const open = s.type === 'essay' || (g.items && g.items.some(x => !x.ok));
        return `<details class="tm-card tx-revsec"${open && s.type === 'essay' ? ' open' : ''}>${head}${body}</details>`;
    }

    function onResultClick(e) {
        const rb = e.target.closest('[data-xrub]');
        if (rb) {
            const run = lastResult;
            run.essaySelf = run.essaySelf || [];
            run.essaySelf[+rb.dataset.xrub] = rb.checked;
            const t = computeTotal(run);
            run.raw = t.raw; run.score = t.total;
            const p = ctx.loadProgress();
            const r = (p.exams || {})[eKey(exam.id)];
            if (r && r.lastRun && r.lastRun.at === run.at) {
                r.lastRun = run; r.last = run.score;
                const h = r.hist.find(x => x.at === run.at); if (h) h.s = run.score;
                r.best = Math.max(...r.hist.map(x => x.s));
                ctx.saveProgress(p);
            }
            const open = [...wrap('tomerExamResultScreen').querySelectorAll('details')].map(d => d.open);
            showResult();
            wrap('tomerExamResultScreen').querySelectorAll('details').forEach((d, k) => { if (open[k]) d.open = true; });
            return;
        }
        const tp = e.target.closest('[data-xtopic]');
        if (tp) { ctx.showTopic(tp.dataset.xtopic); return; }
        if (e.target.closest('[data-act="x-copy"]')) {
            const s = exam.sections.find(x => x.type === 'essay');
            const text = `Kur atlama denemesi (${exam.title}) paragrafım — konu: ${s.prompts.join(' / ')}\n\n${(lastResult.answers[s.id] || {})[0] || ''}`;
            const manual = () => showMessage(text, { title: 'Metni elle kopyala', icon: '📋' });
            if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => showToast('Paragrafın kopyalandı'), manual);
            else manual();
        }
    }

    // ── liste tıklamaları ──
    function onListClick(e) {
        const st = e.target.closest('[data-xstart]');
        if (st) { start(st.dataset.xstart); return; }
        const rv = e.target.closest('[data-xreview]');
        if (rv) { review(rv.dataset.xreview); return; }
        const rs = e.target.closest('[data-xreset]');
        if (rs) {
            askConfirm('Verdiğin cevaplar silinir.', { title: 'Yarım kalan sınav silinsin mi?', icon: '🗑️', ok: 'Sil', danger: true })
                .then(yes => { if (yes) { clearSes(); showList(); } });
            return;
        }
        if (e.target.closest('[data-act="x-list"]')) showList();
    }

    function init(c) {
        ctx = c;
        $('tomerExamsScreen')?.addEventListener('click', onListClick);
        $('tomerExamScreen')?.addEventListener('click', onExamClick);
        $('tomerExamResultScreen')?.addEventListener('click', e => { onResultClick(e); onListClick(e); });
        if (window.speechSynthesis) window.speechSynthesis.getVoices();
    }

    return {
        init, showList, start, review,
        currentId: () => exam && exam.id,
        // adresten açılınca: yarım kalan sınav buysa kaldığı yerden devam (yeni sınavı kendiliğinden başlatmaz)
        async resumeIfOpen(id) {
            const cur = loadSes();
            if (cur && cur.examId === id && cur.lv === ctx.level().id) await start(id);
        },
        refreshExam() {
            if (!exam || !ses) return false;
            renderSection(); startTimer(); return true;
        },
        // ekrandan ayrılınca (geri tuşu vb.) süreyi gösteren sayaç ve ses dursun
        leave() { stopSpeech(); stopTimer(); },
        hasData: async () => { try { await ensureData(); return !!(data && data.exams && data.exams.length); } catch { return false; } },
        _test: { norm, textOk, rewriteScore }
    };
})();
