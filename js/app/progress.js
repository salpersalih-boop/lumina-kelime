/* ============================================================
   LUMINA — İLERLEME
   Aktif dil yardımcıları ve localStorage ilerleme kaydı (senkron: auth.js → SyncManager)
============================================================ */

// ── DYNAMIC HELPERS ──
function activeTotalGroups() {
    const lang = LANGUAGE_BY_CODE[state.lang];
    return groupCounts[state.lang] || (lang && lang.defaultGroups) || 1;
}

function activeLSKey() {
    // Kullanıcıya özel anahtar: lumina_progress_<dil>_<uid> (misafir: kullanıcısız anahtar)
    return AuthManager.progressKey(state.lang);
}

// Grup kartı: özel adlı gruplarda (TÖMER 13. ünite fiilleri) büyük numara ve kısa etiket
function groupCardNum(i) {
    const lang = LANGUAGE_BY_CODE[state.lang];
    const n = lang && lang.groupCards && lang.groupCards[i];
    return n ? n.num : i;
}
function groupCardLabel(i) {
    const lang = LANGUAGE_BY_CODE[state.lang];
    const n = lang && lang.groupCards && lang.groupCards[i];
    return n ? n.label : activeGroupName(i);
}

function activeGroupName(i) {
    const lang = LANGUAGE_BY_CODE[state.lang];
    if (lang && lang.groupNames && lang.groupNames[i]) return lang.groupNames[i];
    return `${(lang && lang.groupLabel) || 'Grup'} ${i}`;
}

// ── LOCALSTORAGE HELPERS ──
function loadProgress() {
    try {
        const raw = localStorage.getItem(activeLSKey());
        if (!raw) return buildEmptyProgress();
        const p = JSON.parse(raw);
        // Kelime listesi yenilendiyse eski kimliklere ait ilerleme yanlış kelimeleri işaretler: sıfırdan başla
        const lang = LANGUAGE_BY_CODE[state.lang];
        if (lang && lang.wordsVersion && p.wv !== lang.wordsVersion) return buildEmptyProgress();
        if (!p.timeLogs) p.timeLogs = [];
        // Kendi listeleri: kelime eklenip silindiyse ilerleme yeni sıraya taşınır (js/app/my-lists.js)
        if (lang && lang.userList) return MyLists.remap(state.lang, p) || buildEmptyProgress();
        return p;
    } catch {
        return buildEmptyProgress();
    }
}

function buildEmptyProgress() {
    const p = { timeLogs: [] };
    const lang = LANGUAGE_BY_CODE[state.lang];
    if (lang && lang.wordsVersion) p.wv = lang.wordsVersion;
    for (let i = 1; i <= activeTotalGroups(); i++) {
        p[`group${i}`] = { known: [], errors: [], unsure: [], testErrors: [], writeErrors: [] };
    }
    return p;
}

function saveProgress(progress) {
    const key = activeLSKey();
    if (LANGUAGE_BY_CODE[state.lang]?.userList) MyLists.stampProgress(state.lang, progress);
    localStorage.setItem(key, JSON.stringify(progress));
    SyncManager.touch(key);
    SyncManager.schedulePush(state.lang);
}

function resetActiveProgress() {
    const key = activeLSKey();
    localStorage.removeItem(key);
    localStorage.removeItem('lumina_ts_' + key);
    SyncManager.remove(state.lang);
}

// Kartlar "biliyorum" kelimesini gruptaki SIRASIYLA (0, 1, 2 …) kaydeder; test ve yazı ise kelime KİMLİĞİ ister
function knownWordIds(gp, wordsInGroup) {
    return (gp.known || []).map(i => wordsInGroup[i]?.id).filter(id => id !== undefined);
}

function getGroupProgress(progress, groupNum) {
    const key = `group${groupNum}`;
    if (!progress[key]) progress[key] = { known: [], errors: [], unsure: [], testErrors: [], writeErrors: [] };
    if (!progress[key].unsure) progress[key].unsure = [];
    if (!progress[key].errors) progress[key].errors = [];
    if (!progress[key].known) progress[key].known = [];
    if (!progress[key].testErrors) progress[key].testErrors = [];
    if (!progress[key].writeErrors) progress[key].writeErrors = [];
    return progress[key];
}
