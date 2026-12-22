/* ============================================================
   LUMINA — TÖMER · 🧩 CÜMLE KUR
   Karışık kelimelere dokunarak cümle kurma. Sorular grammar.json → topics[].order:
     { id, s: doğru cümle, tr: Türkçesi, miss?: eksik kelime, alt?: yanlış seçenekler, also?: diğer doğru sıralamalar }
   Kolay: bütün kelimeler verilir. Zor: bir kelime eksiktir, 4 seçenekten doğrusu seçilir.
   Test akışı, kayıt ve Hatalarım js/app/tomer.js içindedir; burada yalnızca soru ekranı ve kontrol var.
============================================================ */
const TomerOrder = (() => {
    const KEEP = /^(I|English)$|^I'/;      // cümle başında da büyük harfle kalan kelimeler
    const clean = w => w.replace(/,+$/, '');
    const words = s => s.replace(/[?.!]+$/, '').split(/\s+/).map(clean);
    const norm = list => list.join(' ').toLowerCase().replace(/’/g, "'");
    // Cümlenin ilk kelimesi büyük harfiyle kendini ele vermesin
    const soften = (w, first) => first && !KEEP.test(w) ? w.charAt(0).toLowerCase() + w.slice(1) : w;

    function mix(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
        return a;
    }

    // Test motorunun beklediği soru biçimi (q.o[0] = doğru cevap)
    function toQuestion(o, topic) {
        return { id: o.id, kind: 'order', topic: topic.id, tag: 'cümle kurma', q: o.tr, o: [o.s], ex: topic.rule || '', src: 'yeni', ord: o };
    }

    // Sorunun ekrandaki hâli: kelimeler (havuz), seçenekler ve kurulan sıra
    function prepare(o) {
        const all = words(o.s);
        const m = o.miss ? all.indexOf(o.miss) : -1;
        let chips = all.map((w, i) => ({ w: soften(w, i === 0), i })).filter(c => c.i !== m).map(c => c.w);
        const plain = chips.join(' ');
        for (let k = 0; k < 12 && chips.length > 2; k++) { chips = mix(chips); if (chips.join(' ') !== plain) break; }
        const opts = m >= 0 ? mix([o.miss, ...o.alt]).map(w => soften(w, m === 0)) : [];
        return { chips, opts, line: [] };  // line: 'c0', 'c3', 'o1' …
    }
    const textOf = (st, k) => (k[0] === 'c' ? st.chips : st.opts)[+k.slice(1)];
    const isFull = st => st.line.length === st.chips.length + (st.opts.length ? 1 : 0);
    const sentence = st => st.line.map(k => textOf(st, k));

    function toggle(st, k) {
        const at = st.line.indexOf(k);
        if (at >= 0) { st.line.splice(at, 1); return; }
        if (k[0] === 'o') {                 // tek eksik kelime: başka seçenek konmuşsa yerine geçer
            const old = st.line.findIndex(x => x[0] === 'o');
            if (old >= 0) { st.line[old] = k; return; }
        }
        st.line.push(k);
    }

    function check(q, st) {
        const mine = norm(sentence(st));
        return [q.ord.s, ...(q.ord.also || [])].some(a => norm(words(a)) === mine);
    }
    // Kullanıcının cümlesi (sonuç ekranında gösterilir)
    function display(q, st) {
        const t = sentence(st).join(' ');
        return t.charAt(0).toUpperCase() + t.slice(1) + (q.ord.s.match(/[?.!]+$/) || [''])[0];
    }

    // ── görünüm ──
    const chip = (st, k, cls = '', dis = false) =>
        `<button type="button" class="to-chip ${cls}" data-chip="${k}"${dis ? ' disabled' : ''}>${escapeHtml(textOf(st, k))}</button>`;

    function body(q, st, answered) {
        const end = (q.ord.s.match(/[?.!]+$/) || [''])[0];
        const hard = st.opts.length > 0;
        const used = k => st.line.includes(k);
        const cls = answered ? (answered.ok ? ' ok' : ' no') : '';
        return `
          <p class="to-level">${hard ? '🔥 Zor · bir kelime eksik, onu sen seç' : '🙂 Kolay · bütün kelimeler burada'}</p>
          <h2 class="tm-question to-tr">${escapeHtml(q.ord.tr)}</h2>
          <div class="to-line${cls}" aria-label="Kurduğun cümle" aria-live="polite">
            ${st.line.length ? st.line.map(k => chip(st, k, 'in' + (k[0] === 'o' ? ' miss' : ''), !!answered)).join('') : '<span class="to-empty">Kelimelere sırayla dokun</span>'}
            <span class="to-end">${end}</span>
          </div>
          ${answered ? '' : `
            <div class="to-pool">${st.chips.map((_, i) => 'c' + i).map(k => chip(st, k, used(k) ? 'used' : '', used(k))).join('')}</div>
            ${hard ? `<div class="to-miss"><span>＋ Eksik kelime</span><div>${st.opts.map((_, i) => 'o' + i).map(k => chip(st, k, 'miss' + (used(k) ? ' on' : ''))).join('')}</div></div>` : ''}
            <div class="tm-actions to-actions">
              <button type="button" class="btn-secondary" data-act="order-clear"${st.line.length ? '' : ' disabled'}>↺ Temizle</button>
              <button type="button" class="btn-primary" data-act="order-check"${isFull(st) ? '' : ' disabled'}>Kontrol Et</button>
            </div>`}`;
    }

    // Cevaptan sonra doğru cümle kelime kelime belirir; eksik olan kelime vurgulanır
    function solution(q) {
        const parts = q.ord.s.split(/\s+/);
        const m = q.ord.miss ? words(q.ord.s).indexOf(q.ord.miss) : -1;
        return `<div class="to-sol">${parts.map((w, i) => `<span class="${i === m ? 'miss' : ''}" style="--i:${i}">${escapeHtml(w)}</span>`).join('')}
            <button type="button" class="to-say" data-act="order-say" aria-label="Cümleyi dinle">🔊</button></div>`;
    }

    return { toQuestion, prepare, toggle, isFull, check, display, body, solution };
})();
