/* ============================================================
   LUMINA — LİSTE OKUYUCU (Excel / CSV / yapıştırılan metin → satırlar)
   Ekranla ilgisi yoktur; "Listelerim" (js/app/my-lists.js) kullanır.
     ListImport.fromFile(file)  → { rows: [[hücre, …], …] }
     ListImport.fromText(metin) → { rows }
     ListImport.guess(rows)     → { word, tr, header }  (hangi sütun kelime, hangisi anlam)
   Dışarıdan kütüphane kullanmaz: .xlsx aslında zip içinde XML'dir, tarayıcı ikisini de açabilir.
============================================================ */
const ListImport = (() => {
    const MAX_FILE = 5 * 1024 * 1024;
    const MAX_ROWS = 2000;

    class ImportError extends Error { }

    // ── metin çözme: UTF-8, UTF-16 (Excel "Unicode metin") ya da Windows-1254 ──
    function decode(buf) {
        const b = new Uint8Array(buf);
        if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(buf);
        if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(buf);
        try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
        catch { return new TextDecoder('windows-1254').decode(buf); }
    }

    // ── zip ──
    async function inflate(bytes) {
        if (typeof DecompressionStream === 'undefined') throw new ImportError('Tarayıcın Excel dosyasını açamıyor. Kelimeleri kopyalayıp "Yapıştır" bölümüne koyabilirsin.');
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    function zipEntries(buf) {
        const v = new DataView(buf);
        let end = -1;
        for (let i = buf.byteLength - 22; i >= 0 && i > buf.byteLength - 66000; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
        if (end < 0) throw new ImportError('Bu dosya açılamadı. Excel\'de "Farklı Kaydet → .xlsx" yapıp tekrar dene.');
        const files = {};
        let p = v.getUint32(end + 16, true);
        for (let n = v.getUint16(end + 10, true); n > 0 && v.getUint32(p, true) === 0x02014b50; n--) {
            const nameLen = v.getUint16(p + 28, true);
            const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
            files[name] = { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), full: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) };
            p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
        }
        return {
            has: n => !!files[n],
            async xml(n) {
                const f = files[n];
                if (!f) return null;
                if (f.full > 60 * 1024 * 1024) throw new ImportError('Dosya çok büyük.');
                const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
                const raw = new Uint8Array(buf, start, f.size);
                const text = new TextDecoder().decode(f.method === 8 ? await inflate(raw) : raw);
                return new DOMParser().parseFromString(text, 'application/xml');
            }
        };
    }

    // ── xlsx ──
    const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
    // Hücre metni: <t> parçaları; Japonca okunuş notları (<rPh>) alınmaz
    const textOf = node => tags(node, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
    const colIndex = ref => [...String(ref).replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

    async function readXlsx(buf) {
        const zip = zipEntries(buf);
        const book = await zip.xml('xl/workbook.xml');
        if (!book) throw new ImportError('Bu bir Excel (.xlsx) dosyası değil.');
        const rels = {};
        const relDoc = await zip.xml('xl/_rels/workbook.xml.rels');
        if (relDoc) tags(relDoc, 'Relationship').forEach(r => { rels[r.getAttribute('Id')] = r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/'); });
        const shared = await zip.xml('xl/sharedStrings.xml');
        const strings = shared ? tags(shared, 'si').map(textOf) : [];

        // İçinde en az iki sütunlu veri olan ilk sayfa
        let best = [];
        for (const s of tags(book, 'sheet')) {
            const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
            const doc = await zip.xml(rels[rid]);
            if (!doc) continue;
            const rows = [];
            for (const r of tags(doc, 'row')) {
                const cells = [];
                tags(r, 'c').forEach((c, i) => {
                    const v = tags(c, 'v')[0]?.textContent ?? '';
                    const t = c.getAttribute('t');
                    const at = c.getAttribute('r') ? colIndex(c.getAttribute('r')) : i;
                    if (at > 25) return;
                    cells[at] = t === 's' ? strings[+v] ?? '' : t === 'inlineStr' ? textOf(c) : v;
                });
                rows.push(Array.from(cells, x => x ?? ''));
                if (rows.length > MAX_ROWS) break;
            }
            const clean = tidy(rows);
            if (clean.some(r => r.filter(Boolean).length >= 2)) return clean;
            if (clean.length > best.length) best = clean;
        }
        return best;
    }

    // ── düz metin ──
    const tidy = rows => rows.map(r => r.map(c => String(c).replace(/\s+/g, ' ').trim())).filter(r => r.some(Boolean));

    // "apple - elma", "apple = elma", "apple: elma", "1. apple, elma" …
    const LINE_SEPS = [/\s*=\s*/, /\s+[-–—]\s+/, /\s*[–—]\s*/, /\s*:\s+/, /\s*:\s*/, /\s*,\s*/];
    function splitLines(text) {
        const lines = text.split(/\r?\n/).map(l => l.replace(/^\s*(?:\d+\s*[.)]\s*|[•*▪·-]\s+)/, '').trim()).filter(Boolean);
        const cut = (l, re) => { const m = re.exec(l); return m && m.index > 0 ? [l.slice(0, m.index), l.slice(m.index + m[0].length)] : null; };
        let any = false;
        const out = lines.map(l => {
            for (const re of LINE_SEPS) { const r = cut(l, re); if (r) { any = true; return r; } }
            return [l, ''];
        });
        // Hiçbir satırda başka ayraç yoksa bitişik tire de ayraçtır: "apple-elma"
        return any ? out : lines.map(l => cut(l, /-/) || [l, '']);
    }

    function fromText(text) {
        text = String(text || '').replace(/^\uFEFF/, '');
        const lines = text.split(/\r?\n/).filter(l => l.trim());
        const share = ch => lines.filter(l => l.includes(ch)).length / Math.max(1, lines.length);
        let rows;
        if (share('\t') > .5) rows = parseDelimited(text, '\t');
        else if (share(';') > .5) rows = parseDelimited(text, ';');
        else rows = splitLines(text);
        return { rows: tidy(rows).slice(0, MAX_ROWS), cut: lines.length > MAX_ROWS };
    }

    // Virgüllü CSV: her satırda aynı sayıda alan varsa tablo, yoksa "kelime, anlam" satırları
    function fromCsv(text) {
        text = text.replace(/^\uFEFF/, '').replace(/^sep=.\r?\n/i, '');
        if (!/[\t;]/.test(text) && text.includes(',')) {
            const rows = tidy(parseDelimited(text, ','));
            if (rows.length && rows.filter(r => r.length === rows[0].length).length / rows.length > .9) return { rows: rows.slice(0, MAX_ROWS), cut: rows.length > MAX_ROWS };
        }
        return fromText(text);
    }

    async function fromFile(file) {
        const name = (file.name || '').toLowerCase();
        if (file.size > MAX_FILE) throw new ImportError('Dosya 5 MB\'tan büyük. Yalnızca kelimelerin olduğu daha küçük bir dosya seç.');
        if (/\.(docx?|pdf|png|jpe?g)$/.test(name)) throw new ImportError('Bu dosya türü okunamıyor. Kelimeleri kopyalayıp "Yapıştır" bölümüne koyabilirsin.');
        const buf = await file.arrayBuffer();
        const head = new Uint8Array(buf.slice(0, 4));
        if (head[0] === 0xD0 && head[1] === 0xCF) throw new ImportError('Bu eski tip bir Excel dosyası (.xls). Excel\'de "Farklı Kaydet → .xlsx" yapıp tekrar dene.');
        let res;
        if (head[0] === 0x50 && head[1] === 0x4B) { const rows = await readXlsx(buf); res = { rows: rows.slice(0, MAX_ROWS), cut: rows.length > MAX_ROWS }; }
        else res = fromCsv(decode(buf));
        if (!res.rows.length) throw new ImportError('Dosyada kelime bulunamadı.');
        return res;
    }

    // ── sütun tahmini ──
    const H_TR = /^(türkçe|turkce|turkish|tr|anlam|anlamı|anlami|türkçesi|turkcesi|türkçe anlamı|karşılığı|karşılık|çeviri|meaning|translation)$/i;
    const H_WORD = /^(kelime|kelimeler|word|words|sözcük|yabancı|ingilizce|english|en|almanca|deutsch|german|fransızca|french|ispanyolca|spanish|italyanca|italian|rusça|russian|term|front)$/i;
    function guess(rows) {
        const width = Math.max(...rows.map(r => r.length), 1);
        if (width === 1) return { word: 0, tr: 1, header: false, width: 2 };
        const h = rows[0].map(c => c.trim());
        const hTr = h.findIndex(c => H_TR.test(c)), hWord = h.findIndex(c => H_WORD.test(c));
        const header = hTr >= 0 && hWord >= 0 || (hTr >= 0 || hWord >= 0) && h.length > 1 && h.every(c => c.length < 24) && rows.length > 2;
        const body = header ? rows.slice(1) : rows;
        const filled = i => body.filter(r => r[i]).length;
        // Sıra numarası ve boş sütunlar elenir
        const cols = [...Array(width).keys()].filter(i => filled(i) > body.length * .2 && body.filter(r => /^[\d.,]+$/.test(r[i] || '')).length < filled(i) * .7);
        let word = hWord >= 0 && header ? hWord : -1, tr = hTr >= 0 && header ? hTr : -1;
        if (word < 0) word = cols.find(i => i !== tr) ?? 0;
        if (tr < 0) tr = cols.find(i => i !== word) ?? (word === 0 ? 1 : 0);
        // Başlık yoksa: Türkçeye özgü harfler (ğ ı ş İ) ilk sütundaysa yer değiştir
        if (!header) {
            const trLetters = i => body.filter(r => /[ğışİĞŞ]/.test(r[i] || '')).length;
            if (trLetters(word) > 2 * trLetters(tr) + 1) [word, tr] = [tr, word];
        }
        return { word, tr, header, width };
    }

    return { fromFile, fromText, guess, ImportError };
})();
