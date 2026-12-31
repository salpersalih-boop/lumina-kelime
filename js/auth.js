/* ============================================================
   LUMINA — KİMLİK DOĞRULAMA (Firebase Authentication) + İLERLEME SENKRONU
   - E-posta/şifre, Google, şifre sıfırlama (gerçek e-posta), e-posta doğrulama
   - İlerleme: localStorage (hızlı) + Firestore (cihazlar arası)
   Gerekenler: js/firebase-config.js ve js/utils.js (önce yüklenir), Firebase compat SDK'ları
============================================================ */

// Şifre kuralı: en az 8 karakter, en az bir harf ve bir rakam
function passwordProblem(p) {
    p = p || '';
    if (p.length < 8) return 'Şifre en az 8 karakter olmalı.';
    if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(p)) return 'Şifre en az bir harf içermeli.';
    if (!/\d/.test(p)) return 'Şifre en az bir rakam içermeli.';
    return null;
}
// 0–4 arası güç puanı (gösterge için)
function passwordScore(p) {
    p = p || '';
    let sc = 0;
    if (p.length >= 8) sc++;
    if (p.length >= 12) sc++;
    if (/[a-zçğıöşü]/.test(p) && /[A-ZÇĞİÖŞÜ]/.test(p)) sc++;
    if (/\d/.test(p)) sc++;
    if (/[^A-Za-z0-9ÇĞİÖŞÜçğıöşü]/.test(p)) sc++;
    if (passwordProblem(p)) sc = Math.min(sc, 1);
    return Math.min(4, sc);
}

const PROGRESS_BASE_KEYS = {
    en: 'lumina_progress_en',
    es: 'lumina_progress_es',
    de: 'lumina_progress_de',
    fr: 'lumina_progress_fr',
    no: 'lumina_progress_no',
    sv: 'lumina_progress_sv',
    it: 'lumina_progress_it',
    pt: 'lumina_progress_pt',
    ru: 'lumina_progress_ru',
    nl: 'lumina_progress_nl',
    tomer: 'lumina_progress_tomer',
    tomergr: 'lumina_progress_tomergr',
    tomera1: 'lumina_progress_tomera1',
    tomera2: 'lumina_progress_tomera2',
    tomerb1: 'lumina_progress_tomerb1',
    tomerb2: 'lumina_progress_tomerb2',
    dersgr: 'lumina_progress_dersgr',
    futbol: 'lumina_progress_futbol',
    liste1: 'lumina_progress_liste1',
    liste2: 'lumina_progress_liste2'
};

// Kişisel bölümleri (TÖMER, Derslerim, Futbol) gören tek hesap
const OWNER_EMAIL = 'salpersalih@gmail.com';

const AuthManager = (() => {
    const GUEST_FLAG = 'lumina_guest';
    const cfg = (window.LUMINA_CONFIG && window.LUMINA_CONFIG.firebase) || {};
    const configured = typeof firebase !== 'undefined'
        && !!cfg.apiKey && !/BURAYA|YOUR_|PROJE_ID/i.test(cfg.apiKey + (cfg.projectId || ''));

    let auth = null;
    let db = null;
    let session = null;
    let firstStateSeen = false;
    const changeListeners = [];

    let resolveReady;
    const ready = new Promise(res => { resolveReady = res; });

    function setGuestFlag(on) {
        try { on ? localStorage.setItem(GUEST_FLAG, '1') : localStorage.removeItem(GUEST_FLAG); } catch { /* yoksay */ }
    }

    function buildSession(user, role) {
        const providers = (user.providerData || []).map(p => p.providerId);
        const isGoogle = providers.includes('google.com') && !providers.includes('password');
        return {
            uid: user.uid,
            guest: false,
            email: user.email || '',
            name: user.displayName || (user.email ? user.email.split('@')[0] : 'Kullanıcı'),
            picture: user.photoURL || '',
            role: role || 'user',
            authProvider: isGoogle ? 'google' : 'password',
            emailVerified: !!user.emailVerified
        };
    }

    function emit() { changeListeners.forEach(fn => { try { fn(session); } catch (e) { console.error(e); } }); }

    // ── Hata mesajları (Türkçe) ──
    const ERRORS = {
        'auth/invalid-email': 'Geçerli bir e-posta adresi girin.',
        'auth/missing-email': 'Lütfen e-posta adresinizi girin.',
        'auth/user-disabled': 'Bu hesap devre dışı bırakılmış.',
        'auth/user-not-found': 'Bu e-posta ile kayıtlı hesap bulunamadı.',
        'auth/wrong-password': 'E-posta veya şifre hatalı.',
        'auth/invalid-credential': 'E-posta veya şifre hatalı.',
        'auth/invalid-login-credentials': 'E-posta veya şifre hatalı.',
        'auth/email-already-in-use': 'Bu e-posta adresi zaten kayıtlı. Giriş yapmayı deneyin.',
        'auth/weak-password': 'Şifre en az 8 karakter olmalı, harf ve rakam içermelidir.',
        'auth/too-many-requests': 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.',
        'auth/network-request-failed': 'İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edin.',
        'auth/requires-recent-login': 'Güvenlik için lütfen çıkış yapıp tekrar giriş yapın.',
        'auth/account-exists-with-different-credential': 'Bu e-posta başka bir giriş yöntemiyle kayıtlı. O yöntemle giriş yapın.',
        'auth/unauthorized-domain': 'Bu alan adı Firebase\'de yetkilendirilmemiş (Authentication → Settings → Authorized domains).',
        'auth/operation-not-allowed': 'Bu giriş yöntemi Firebase Console\'da etkin değil.',
        'auth/popup-blocked': 'Tarayıcı açılır pencereyi engelledi.',
        'permission-denied': 'Bu işlem için yetkiniz yok.'
    };
    function errText(e) {
        const code = e && e.code;
        return ERRORS[code] || ('Beklenmeyen bir hata oluştu' + (code ? ` (${code})` : '') + '.');
    }
    function notConfigured() {
        return { ok: false, error: 'Firebase henüz yapılandırılmadı. firebase-config.js dosyasına proje ayarlarınızı girin' };
    }

    // ── Firestore: kullanıcı profili + rol ──
    async function loadRoleAndTouchProfile(user) {
        if (!db) return 'user';
        const ref = db.collection('users').doc(user.uid);
        let role = 'user';
        try {
            const snap = await ref.get();
            if (snap.exists && snap.data().role === 'admin') role = 'admin';
            await ref.set({
                email: user.email || '',
                name: user.displayName || '',
                photoURL: user.photoURL || '',
                lastLoginAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
        } catch (e) {
            console.warn('Kullanıcı profili okunamadı/yazılamadı:', e.code || e.message);
        }
        return role;
    }

    // Eski sürümde e-postaya göre tutulan ilerlemeyi yeni (uid) anahtara taşı
    function migrateLegacyProgress(user) {
        if (!user.email) return;
        const email = user.email.toLowerCase();
        Object.values(PROGRESS_BASE_KEYS).forEach(base => {
            try {
                const newKey = `${base}_${user.uid}`;
                const oldKey = `${base}_${email}`;
                if (!localStorage.getItem(newKey) && localStorage.getItem(oldKey)) {
                    localStorage.setItem(newKey, localStorage.getItem(oldKey));
                }
            } catch { /* yoksay */ }
        });
    }

    function init() {
        if (!configured) {
            console.info('ℹ️ Firebase yapılandırılmadı: giriş yapılamaz.');
            session = null;
            firstStateSeen = true;
            resolveReady(session);
            return;
        }

        firebase.initializeApp(cfg);
        auth = firebase.auth();
        auth.languageCode = 'tr';
        db = firebase.firestore();

        setGuestFlag(false);   // misafir modu kaldırıldı: eski misafir oturumları sonlanır
        auth.onAuthStateChanged(async (user) => {
            if (user) {
                migrateLegacyProgress(user);
                const role = await loadRoleAndTouchProfile(user);
                session = buildSession(user, role);
                SyncManager.pullAll(session).catch(e => console.warn('Senkron hatası:', e.message));
            } else {
                session = null;
            }
            if (!firstStateSeen) {
                firstStateSeen = true;
                resolveReady(session);
            } else {
                emit();
            }
        });

        // Google yönlendirme akışından dönüşte hataları yakala
        auth.getRedirectResult().catch(e => {
            if (e && e.code) authShowMsg('siError', '⚠️ ' + errText(e));
        });
    }

    // ── Herkese açık işlemler ──
    async function signUp(email, password, name) {
        email = (email || '').trim().toLowerCase();
        if (!email || !password) return { ok: false, error: 'E-posta ve şifre zorunludur.' };
        const weak = passwordProblem(password);
        if (weak) return { ok: false, error: weak };
        if (!auth) return notConfigured();
        try {
            const cred = await auth.createUserWithEmailAndPassword(email, password);
            const displayName = (name || '').trim() || email.split('@')[0];
            await cred.user.updateProfile({ displayName });
            cred.user.sendEmailVerification().catch(() => { /* kritik değil */ });
            await refreshSession();
            return { ok: true, user: session };
        } catch (e) {
            return { ok: false, error: errText(e) };
        }
    }

    async function signIn(email, password) {
        email = (email || '').trim().toLowerCase();
        if (!auth) return notConfigured();
        try {
            await auth.signInWithEmailAndPassword(email, password);
            await refreshSession();
            return { ok: true, user: session };
        } catch (e) {
            return { ok: false, error: errText(e) };
        }
    }

    async function signInWithGoogle() {
        if (!auth) return notConfigured();
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        try {
            const cred = await auth.signInWithPopup(provider);
            await refreshSession();
            return { ok: true, user: session, isNewUser: !!(cred && cred.additionalUserInfo && cred.additionalUserInfo.isNewUser) };
        } catch (e) {
            if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') {
                return { ok: false, silent: true };
            }
            if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
                try { await auth.signInWithRedirect(provider); return { ok: false, silent: true }; }
                catch (e2) { return { ok: false, error: errText(e2) }; }
            }
            return { ok: false, error: errText(e) };
        }
    }

    async function sendPasswordReset(email) {
        email = (email || '').trim();
        if (!email) return { ok: false, error: 'Lütfen e-posta adresinizi girin.' };
        if (!auth) return notConfigured();
        try {
            await auth.sendPasswordResetEmail(email);
        } catch (e) {
            // Hesap var/yok bilgisini sızdırmamak için "user-not-found" başarı gibi gösterilir
            if (e.code !== 'auth/user-not-found') return { ok: false, error: errText(e) };
        }
        return { ok: true, message: '✅ Bu adres kayıtlıysa şifre sıfırlama bağlantısı gönderildi. Gelen kutunuzu ve spam klasörünü kontrol edin.' };
    }

    async function updateProfileName(newName) {
        if (!auth || !auth.currentUser) return { ok: false, error: 'Oturum bulunamadı.' };
        const user = auth.currentUser;
        const name = (newName || '').trim() || (user.email ? user.email.split('@')[0] : 'Kullanıcı');
        try {
            await user.updateProfile({ displayName: name });
            if (db) db.collection('users').doc(user.uid).set({ name }, { merge: true }).catch(() => { });
            await refreshSession();
            return { ok: true, user: session };
        } catch (e) {
            return { ok: false, error: errText(e) };
        }
    }

    async function changePassword(oldPassword, newPassword) {
        if (!auth || !auth.currentUser) return { ok: false, error: 'Oturum bulunamadı.' };
        if (!oldPassword || !newPassword) return { ok: false, error: 'Lütfen tüm alanları doldurun.' };
        const weak = passwordProblem(newPassword);
        if (weak) return { ok: false, error: 'Yeni şifre: ' + weak };
        const user = auth.currentUser;
        try {
            const cred = firebase.auth.EmailAuthProvider.credential(user.email, oldPassword);
            await user.reauthenticateWithCredential(cred);
            await user.updatePassword(newPassword);
            return { ok: true };
        } catch (e) {
            if (e.code === 'auth/wrong-password' || e.code === 'auth/invalid-credential') {
                return { ok: false, error: 'Mevcut şifreniz hatalı.' };
            }
            return { ok: false, error: errText(e) };
        }
    }

    // Hesapta e-posta/şifre girişi var mı? (Google ile açılan hesapta yoktur)
    function hasPassword() {
        const user = auth && auth.currentUser;
        if (!user) return false;
        return (user.providerData || []).some(p => p.providerId === 'password');
    }

    // Oturumdaki kullanıcının kendi e-postasına şifre sıfırlama / belirleme bağlantısı gönderir.
    // Google hesabında bu bağlantıyla şifre belirlenince e-posta + şifre girişi de açılır.
    async function sendOwnPasswordLink() {
        const user = auth && auth.currentUser;
        if (!user || !user.email) return { ok: false, error: 'Oturum bulunamadı.' };
        try { await auth.sendPasswordResetEmail(user.email); return { ok: true, email: user.email }; }
        catch (e) { return { ok: false, error: errText(e) }; }
    }

    async function refreshSession() {
        if (auth && auth.currentUser) {
            await auth.currentUser.reload().catch(() => { });
            const role = session && session.uid === auth.currentUser.uid ? session.role : 'user';
            session = buildSession(auth.currentUser, role);
        }
        return session;
    }

    // ── E-posta doğrulama ──
    async function resendVerification() {
        if (!auth || !auth.currentUser) return { ok: false, error: 'Oturum bulunamadı.' };
        try { await auth.currentUser.sendEmailVerification(); return { ok: true }; }
        catch (e) { return { ok: false, error: errText(e) }; }
    }

    // ── Hesabı kalıcı olarak sil (KVKK silme hakkı) ──
    // Önce kimlik yeniden doğrulanır (Firebase son giriş ister), sonra buluttaki ilerleme,
    // profil belgesi ve hesap silinir; bu cihazdaki hesaba ait kayıtlar da temizlenir.
    async function deleteAccount(password) {
        const user = auth && auth.currentUser;
        if (!user) return { ok: false, error: 'Oturum bulunamadı.' };
        const uid = user.uid;
        const usesPassword = (user.providerData || []).some(p => p.providerId === 'password');
        try {
            if (usesPassword) {
                if (!password) return { ok: false, error: 'Onaylamak için şifreni gir.' };
                await user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email, password));
            } else {
                await user.reauthenticateWithPopup(new firebase.auth.GoogleAuthProvider());
            }
        } catch (e) {
            if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return { ok: false, error: 'Google doğrulaması tamamlanmadı.' };
            if (e.code === 'auth/wrong-password' || e.code === 'auth/invalid-credential') return { ok: false, error: 'Şifren hatalı.' };
            return { ok: false, error: errText(e) };
        }
        let cloudLeft = false;
        if (db) {
            try {
                const snap = await db.collection('users').doc(uid).collection('progress').get();
                await Promise.all(snap.docs.map(d => d.ref.delete()));
            } catch (e) { cloudLeft = true; console.warn('İlerleme silinemedi:', e.code || e); }
            try { if (typeof MyLists !== 'undefined') await MyLists.clearCloud(uid); }
            catch (e) { cloudLeft = true; console.warn('Listeler silinemedi:', e.code || e); }
            try { await db.collection('users').doc(uid).delete(); }
            catch (e) { cloudLeft = true; console.warn('Profil silinemedi:', e.code || e); }
        }
        try { await user.delete(); }
        catch (e) { return { ok: false, error: errText(e) }; }
        try {
            Object.keys(localStorage).forEach(k => { if (k.endsWith('_' + uid) || k.includes(uid)) localStorage.removeItem(k); });
            localStorage.removeItem('lumina_consent');
        } catch { /* yoksay */ }
        session = null;
        return { ok: true, cloudLeft };
    }

    // KVKK onayı verilmeyen yeni (Google) hesabı geri al: hesabı sil ve çıkış yap
    async function discardNewAccount() {
        const user = auth && auth.currentUser;
        try { if (user) await user.delete(); } catch (e) { console.warn('Hesap silinemedi:', e.code || e.message); try { await auth.signOut(); } catch { /* yoksay */ } }
        session = null;
    }

    async function signOut() {
        await SyncManager.flush().catch(() => { });
        setGuestFlag(false);
        if (auth) { try { await auth.signOut(); } catch (e) { console.warn(e); } }
        session = null;
    }

    function progressKey(langCode) {
        const base = PROGRESS_BASE_KEYS[langCode] || `lumina_progress_${langCode}`;
        return session && !session.guest && session.uid ? `${base}_${session.uid}` : base;
    }

    return {
        ready,
        init,
        isConfigured: () => configured,
        getSession: () => session,
        isLoggedIn: () => session !== null,
        isOwner() { const s = AuthManager.getSession(); return !!(s && !s.guest && (s.email || '').toLowerCase() === OWNER_EMAIL); },
        onChange: fn => changeListeners.push(fn),
        getDb: () => db,
        signUp, signIn, signInWithGoogle, sendPasswordReset,
        updateProfile: updateProfileName,
        changePassword, hasPassword, sendOwnPasswordLink, discardNewAccount, resendVerification, deleteAccount, refreshSession, signOut, progressKey
    };
})();

/* ============================================================
   İLERLEME SENKRONU — users/{uid}/progress/{lang}  {json, updatedAt}
============================================================ */
const SyncManager = (() => {
    const timers = {};
    const TS_PREFIX = 'lumina_ts_';
    let pending = new Set();

    function docRef(uid, lang) {
        const db = AuthManager.getDb();
        return db ? db.collection('users').doc(uid).collection('progress').doc(lang) : null;
    }
    function currentSession() {
        const s = AuthManager.getSession();
        return s && !s.guest && s.uid ? s : null;
    }
    function getTs(key) { try { return Number(localStorage.getItem(TS_PREFIX + key)) || 0; } catch { return 0; } }

    async function push(lang) {
        const s = currentSession();
        const ref = s && docRef(s.uid, lang);
        if (!ref) return;
        const key = AuthManager.progressKey(lang);
        const json = localStorage.getItem(key);
        if (!json) return;
        await ref.set({ json, updatedAt: getTs(key) || Date.now() });
        pending.delete(lang);
    }

    function schedulePush(lang) {
        if (!currentSession()) return;
        pending.add(lang);
        clearTimeout(timers[lang]);
        timers[lang] = setTimeout(() => push(lang).catch(e => console.warn('İlerleme yedeklenemedi:', e.code || e.message)), 1500);
    }

    async function flush() {
        const langs = [...pending];
        pending = new Set();
        langs.forEach(l => clearTimeout(timers[l]));
        await Promise.all(langs.map(l => push(l).catch(() => { })));
    }

    async function remove(lang) {
        const s = currentSession();
        const ref = s && docRef(s.uid, lang);
        if (ref) { try { await ref.delete(); } catch (e) { console.warn(e.code || e.message); } }
    }

    // Eşitlenecek kodlar: sabit liste + js/app/data.js'teki bütün diller.
    // Yeni dil eklenince burada ayrıca bir şey yapmak gerekmez.
    function syncCodes() {
        const langs = typeof LANGUAGES !== 'undefined' ? LANGUAGES.map(l => l.code) : [];
        return [...new Set([...Object.keys(PROGRESS_BASE_KEYS), ...langs])];
    }

    // Girişten sonra: sunucudaki ile yereli karşılaştır, yeni olan kazanır
    async function pullAll(session) {
        if (!session || session.guest) return;
        if (typeof MyLists !== 'undefined') { await MyLists.start(session.uid); }   // önce kendi listeleri, sonra ilerleme
        let changedLocal = false;
        const db = AuthManager.getDb();
        if (!db) return;
        // Tüm diller tek okumada gelir (dil başına ayrı istek yok)
        const cloud = {};
        (await db.collection('users').doc(session.uid).collection('progress').get()).docs.forEach(d => { cloud[d.id] = d.data(); });
        if (currentSession()?.uid !== session.uid) return;   // bu sırada çıkış yapıldıysa dokunma
        for (const lang of syncCodes()) {
            const key = AuthManager.progressKey(lang);
            const localJson = localStorage.getItem(key);
            const localTs = getTs(key);
            const remote = cloud[lang];
            if (remote) {
                if (!localJson || (remote.updatedAt || 0) > localTs) {
                    try { JSON.parse(remote.json); } catch { continue; }
                    localStorage.setItem(key, remote.json);
                    localStorage.setItem(TS_PREFIX + key, String(remote.updatedAt || Date.now()));
                    changedLocal = true;
                } else if (localTs > (remote.updatedAt || 0)) {
                    schedulePush(lang);
                }
            } else if (localJson) {
                if (!localTs) localStorage.setItem(TS_PREFIX + key, String(Date.now()));
                schedulePush(lang);
            }
        }
        if (typeof MyLists !== 'undefined') MyLists.maybeWelcome(session.uid);   // yeni kullanıcı mı, artık belli
        if (changedLocal && document.getElementById('dashboard')?.classList.contains('active')
            && typeof renderDashboard === 'function') {
            renderDashboard();
        }
    }

    window.addEventListener('pagehide', () => { flush(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

    return { schedulePush, flush, remove, pullAll, touch: key => { try { localStorage.setItem(TS_PREFIX + key, String(Date.now())); } catch { } } };
})();

/* ============================================================
   AUTH ARAYÜZ FONKSİYONLARI
============================================================ */
function authShowPanel(panel) {
    document.querySelectorAll('.auth-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));

    ['siError', 'suError', 'suSuccess', 'fpError', 'fpSuccess'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.classList.add('hidden'); el.textContent = ''; }
    });

    if (panel === 'signin') {
        document.getElementById('panelSignIn').classList.add('active');
        document.getElementById('tabSignIn').classList.add('active');
        document.getElementById('siEmail').focus();
    } else if (panel === 'signup') {
        document.getElementById('panelSignUp').classList.add('active');
        document.getElementById('tabSignUp').classList.add('active');
        document.getElementById('suName').focus();
    } else if (panel === 'forgot') {
        document.getElementById('panelForgot').classList.add('active');
        document.getElementById('fpEmail').focus();
    }
}

function authSetLoading(btnId, loading) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.disabled = loading;
    btn.style.opacity = loading ? '0.7' : '1';
}

function authShowMsg(id, msg) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
}

// KVKK onayı: yalnızca yeni hesap açacaklar için zorunlu; kayıtta (ya da yeni Google hesabında) bu cihazda saklanır
const CONSENT_KEY = 'lumina_consent';
function authHasConsent() {
    try { return !!JSON.parse(localStorage.getItem(CONSENT_KEY) || 'null'); } catch { return false; }
}
function authSaveConsent() {
    try { localStorage.setItem(CONSENT_KEY, JSON.stringify({ v: 1, at: Date.now() })); } catch { /* yoksay */ }
}
function authConsentOk(checkboxId, errorId) {
    if (authHasConsent() || document.getElementById(checkboxId)?.checked) return true;
    authShowMsg(errorId, '⚠️ Devam etmek için KVKK Aydınlatma Metni ve Kullanım Koşulları\'nı onaylaman gerekir.');
    return false;
}

async function authSignIn() {
    document.getElementById('siInfo')?.classList.add('hidden');
    const email = document.getElementById('siEmail').value;
    const password = document.getElementById('siPassword').value;
    document.getElementById('siError').classList.add('hidden');

    if (!email || !password) { authShowMsg('siError', '⚠️ Lütfen tüm alanları doldurun.'); return; }

    authSetLoading('btnSignIn', true);
    const result = await AuthManager.signIn(email, password);
    authSetLoading('btnSignIn', false);
    if (result.ok) authGoToDashboard(result.user);
    else authShowMsg('siError', '⚠️ ' + result.error);
}

async function authSignUp() {
    const name = document.getElementById('suName').value;
    const email = document.getElementById('suEmail').value;
    const password = document.getElementById('suPassword').value;

    document.getElementById('suError').classList.add('hidden');
    document.getElementById('suSuccess').classList.add('hidden');

    if (!email || !password) { authShowMsg('suError', '⚠️ E-posta ve şifre zorunludur.'); return; }
    if (!document.getElementById('suConsent')?.checked) {
        authShowMsg('suError', '⚠️ Kayıt için KVKK Aydınlatma Metni ve Kullanım Koşulları\'nı onaylaman gerekir.');
        return;
    }

    authSetLoading('btnSignUp', true);
    const result = await AuthManager.signUp(email, password, name);
    authSetLoading('btnSignUp', false);
    if (result.ok) {
        authSaveConsent();
        authShowMsg('suSuccess', '✅ Hesabınız oluşturuldu! Doğrulama e-postası gönderildi. Giriş yapılıyor…');
        setTimeout(() => authGoToDashboard(result.user), 900);
    } else {
        authShowMsg('suError', '⚠️ ' + result.error);
    }
}

async function authForgotPassword() {
    const email = document.getElementById('fpEmail').value;
    document.getElementById('fpError').classList.add('hidden');
    document.getElementById('fpSuccess').classList.add('hidden');

    authSetLoading('btnForgot', true);
    const result = await AuthManager.sendPasswordReset(email);
    authSetLoading('btnForgot', false);
    if (result.ok) authShowMsg('fpSuccess', result.message);
    else authShowMsg('fpError', '⚠️ ' + result.error);
}

async function googleSignIn(panel) {
    // Onay yalnızca YENİ hesap açacaklar için zorunlu. Kayıt panelinden basıldıysa kutu önceden aranır;
    // giriş panelinden basılan Google girişi mevcut hesaba girerse onay istenmez, yeni hesap açarsa sonradan istenir.
    const signup = panel === 'signup';
    if (signup && !authConsentOk('suConsent', 'suError')) return;
    const errId = signup ? 'suError' : 'siError';
    const result = await AuthManager.signInWithGoogle();
    if (!result.ok) { if (!result.silent) authShowMsg(errId, '⚠️ ' + result.error); return; }
    if (result.isNewUser && !signup && !authHasConsent()) {
        const accepted = await authAskConsent();
        if (!accepted) {
            await AuthManager.discardNewAccount();
            authShowMsg('siError', '⚠️ Yeni hesap açmak için KVKK Aydınlatma Metni ve Kullanım Koşulları\'nı okuyup onaylaman gerekir. Hesap oluşturulmadı.');
            return;
        }
    }
    if (signup || result.isNewUser) authSaveConsent();   // onay yalnızca yeni hesapta verilmiş sayılır
    authGoToDashboard(result.user);
}

function authToggleEye(inputId, btnId) {
    const input = document.getElementById(inputId);
    const btn = typeof btnId === 'string' ? document.getElementById(btnId) : btnId;
    if (!input) return;
    if (input.type === 'password') { input.type = 'text'; if (btn) btn.textContent = '🙈'; }
    else { input.type = 'password'; if (btn) btn.textContent = '👁'; }
}

function authGoToDashboard(user) {
    updateUserUI(user);
    const topBar = document.getElementById('globalTopBar');
    if (topBar) topBar.classList.remove('hidden');
    authUpdateVerifyBanner(user);
    NotificationManager.addNotification('Hoş Geldiniz', `${user.name || user.email} ile oturum açıldı.`, '👋');
    if (typeof Router !== 'undefined') Router.afterLogin();   // giriş öncesi açılan adres varsa oraya
    else showScreen('languageScreen');
}

document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    const activePanel = document.querySelector('.auth-panel.active');
    if (!activePanel || !document.getElementById('authScreen')?.classList.contains('active')) return;
    if (activePanel.id === 'panelSignIn') { authSignIn(); e.preventDefault(); }
    if (activePanel.id === 'panelSignUp') { authSignUp(); e.preventDefault(); }
    if (activePanel.id === 'panelForgot') { authForgotPassword(); e.preventDefault(); }
});

// ── Profil / şifre modalları ──
async function saveProfileChanges() {
    const errEl = document.getElementById('maError');
    const succEl = document.getElementById('maSuccess');
    errEl.classList.add('hidden');
    succEl.classList.add('hidden');

    const result = await AuthManager.updateProfile(document.getElementById('maNameInput').value);
    if (result.ok) {
        updateUserUI(result.user);
        NotificationManager.addNotification('Profil Güncellendi', 'İsminiz başarıyla güncellendi.', '✏️');
        succEl.textContent = '✅ Profil bilgileriniz kaydedildi!';
        succEl.classList.remove('hidden');
        setTimeout(() => closeModal('manageAccountModal'), 1000);
    } else {
        errEl.textContent = '⚠️ ' + result.error;
        errEl.classList.remove('hidden');
    }
}

// Hesabı Yönet / Şifre Değiştir: kendi e-postana şifre bağlantısı gönder
async function sendAccountPasswordLink(btn, where) {
    const box = where === 'cp' ? null : document.getElementById('maPwMsg');
    const errEl = where === 'cp' ? document.getElementById('cpError') : null;
    const succEl = where === 'cp' ? document.getElementById('cpSuccess') : null;
    if (btn) { btn.disabled = true; }
    const r = await AuthManager.sendOwnPasswordLink();
    if (btn) { setTimeout(() => { btn.disabled = false; }, 30000); }   // art arda göndermeyi engelle
    const text = r.ok
        ? '✅ ' + r.email + ' adresine bağlantı gönderildi. Gelen kutunu ve spam klasörünü kontrol et.'
        : '⚠️ ' + r.error;
    if (box) {
        box.textContent = text;
        box.classList.toggle('ok', !!r.ok);
        box.classList.remove('hidden');
    } else {
        errEl.classList.add('hidden'); succEl.classList.add('hidden');
        const el = r.ok ? succEl : errEl;
        el.textContent = text; el.classList.remove('hidden');
    }
    if (!r.ok && btn) btn.disabled = false;
}

async function savePasswordChanges() {
    const oldPass = document.getElementById('cpOldPassword').value;
    const newPass = document.getElementById('cpNewPassword').value;
    const confPass = document.getElementById('cpConfirmPassword').value;
    const errEl = document.getElementById('cpError');
    const succEl = document.getElementById('cpSuccess');
    errEl.classList.add('hidden');
    succEl.classList.add('hidden');

    if (newPass !== confPass) {
        errEl.textContent = '⚠️ Yeni şifreler birbiriyle eşleşmiyor.';
        errEl.classList.remove('hidden');
        return;
    }
    const result = await AuthManager.changePassword(oldPass, newPass);
    if (result.ok) {
        NotificationManager.addNotification('Şifre Değiştirildi', 'Şifreniz başarıyla güncellendi.', '🔑');
        succEl.textContent = '✅ Şifreniz başarıyla değiştirildi!';
        succEl.classList.remove('hidden');
        setTimeout(() => closeModal('changePasswordModal'), 1000);
    } else {
        errEl.textContent = '⚠️ ' + result.error;
        errEl.classList.remove('hidden');
    }
}

function resetToAuthScreen() {
    if (typeof TypingRace !== 'undefined') TypingRace.cleanup();
    if (typeof QuickQuiz !== 'undefined') QuickQuiz.cleanup();
    if (typeof SpeedMatch !== 'undefined') SpeedMatch.cleanup();

    document.body.classList.remove('google-user');
    document.getElementById('globalTopBar')?.classList.add('hidden');
    document.getElementById('verifyBanner')?.classList.add('hidden');
    document.getElementById('userDropdownMenu')?.classList.add('hidden');
    document.querySelector('.user-dropdown-wrapper')?.classList.remove('active');
    document.getElementById('notifPopover')?.classList.add('hidden');

    ['siEmail', 'siPassword', 'suEmail', 'suPassword', 'suName', 'fpEmail'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    authShowPanel('signin');
    showScreen('authScreen');
}

window.authSignOut = function () { openModal('logoutConfirmModal'); };

window.executeSignOut = async function () {
    closeModal('logoutConfirmModal');
    await AuthManager.signOut();
    resetToAuthScreen();
};

// Başka sekmede çıkış yapılırsa bu sekmeyi de çıkışa al
AuthManager.onChange(s => {
    if (!s) resetToAuthScreen();
    else { if (typeof updateUserUI === 'function') updateUserUI(s); authUpdateVerifyBanner(s); }
});

AuthManager.init();



// ── KVKK / Kullanım Koşulları penceresi ──────────────────────────
// Metin yeni sekmede değil uygulama içinde açılır; "Okudum" düğmesi en az 5 sn sonra aktif olur.
// İki metin de okunmadan onay kutusu işaretlenemez.
const LEGAL_DOCS = { kvkk: 'legal/kvkk.html', terms: 'legal/terms.html' };
const LEGAL_TITLES = { kvkk: 'KVKK Aydınlatma Metni', terms: 'Kullanım Koşulları ve Gizlilik' };
const LEGAL_WAIT_SEC = 5;
const legalRead = { kvkk: false, terms: false };
const legalCache = {};
let legalCurrent = null, legalTimer = null, legalFromCheckbox = false, legalResolve = null;

async function authOpenLegal(doc, fromCheckbox) {
    if (!LEGAL_DOCS[doc]) return;
    legalCurrent = doc;
    legalFromCheckbox = !!fromCheckbox;
    const body = document.getElementById('legalBody');
    document.getElementById('legalTitle').textContent = LEGAL_TITLES[doc];
    body.innerHTML = '<p>Yükleniyor…</p>';
    body.scrollTop = 0;
    openModal('legalModal');
    authLegalStartTimer();
    try {
        if (!legalCache[doc]) {
            const html = await (await fetch(LEGAL_DOCS[doc], { cache: 'no-cache' })).text();
            const main = new DOMParser().parseFromString(html, 'text/html').querySelector('main');
            main?.querySelector('.back')?.remove();
            legalCache[doc] = main ? main.innerHTML : '';
        }
        if (!legalCache[doc]) throw new Error('boş');
        if (legalCurrent === doc) body.innerHTML = legalCache[doc];
    } catch {
        body.innerHTML = '<p>Metin yüklenemedi. İnternet bağlantını kontrol edip tekrar dene.</p>';
    }
}

// Geri sayım: metin yüklenmiş olsun olmasın düğme 5 sn sonra açılır
function authLegalStartTimer() {
    const btn = document.getElementById('legalOk');
    clearInterval(legalTimer);
    let left = LEGAL_WAIT_SEC;
    btn.disabled = true;
    btn.textContent = `Okudum (${left})`;
    legalTimer = setInterval(() => {
        left -= 1;
        if (left > 0) { btn.textContent = `Okudum (${left})`; return; }
        clearInterval(legalTimer);
        btn.textContent = 'Okudum';
        btn.disabled = false;
    }, 1000);
}

function authLegalDone() {
    const btn = document.getElementById('legalOk');
    if (btn.disabled || !legalCurrent) return;
    legalRead[legalCurrent] = true;
    const from = legalFromCheckbox;
    clearInterval(legalTimer);
    closeModal('legalModal');
    const next = ['kvkk', 'terms'].find(d => !legalRead[d]);
    if (!next) { const c = document.getElementById('suConsent'); if (c) c.checked = true; if (legalResolve) { legalResolve(true); legalResolve = null; } return; }
    if (from) setTimeout(() => authOpenLegal(next, true), 250);   // kutudan başladıysa sıradaki metne geç
}

// Bağlantılar (data-legal) ve onay kutuları
document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-legal]');
    if (link) { e.preventDefault(); authOpenLegal(link.dataset.legal); return; }
    const inner = e.target.closest('#legalBody a[href$="kvkk.html"], #legalBody a[href$="terms.html"]');
    if (inner) { e.preventDefault(); authOpenLegal(inner.getAttribute('href').includes('kvkk') ? 'kvkk' : 'terms'); }
});
document.getElementById('suConsent')?.addEventListener('click', (e) => {
    if (!e.target.checked || (legalRead.kvkk && legalRead.terms)) return;
    e.preventDefault();                                        // önce metinler okunmalı
    authOpenLegal(legalRead.kvkk ? 'terms' : 'kvkk', true);
});

// Yeni Google hesabı için zorunlu onay: iki metin de okunup "Okudum"a basılırsa true, pencere kapatılırsa false
function authAskConsent() {
    return new Promise((resolve) => {
        const modal = document.getElementById('legalModal');
        let finished = false;
        const finish = (v) => {
            if (finished) return;
            finished = true; obs.disconnect(); legalResolve = null; resolve(v);
        };
        // İki metin arasında pencere kısa süre kapanıp açılır; 600 ms içinde yeniden açılmazsa vazgeçilmiş sayılır
        const obs = new MutationObserver(() => {
            if (!modal.classList.contains('hidden')) return;
            setTimeout(() => { if (modal.classList.contains('hidden')) finish(false); }, 600);
        });
        obs.observe(modal, { attributes: true, attributeFilter: ['class'] });
        legalResolve = finish;
        authOpenLegal(legalRead.kvkk ? 'terms' : 'kvkk', true);
    });
}


// ── E-posta doğrulama bandı ──────────────────────────────────────
// Şifreyle kayıt olup e-postasını doğrulamamış kullanıcıya üstte hatırlatma gösterilir (Google hesapları zaten doğrulanmış).
let verifyBannerDismissed = false;
function authUpdateVerifyBanner(s) {
    const el = document.getElementById('verifyBanner');
    if (!el) return;
    const show = !!(s && !s.guest && s.authProvider === 'password' && !s.emailVerified && !verifyBannerDismissed);
    el.classList.toggle('hidden', !show);
    if (show) document.getElementById('vbEmail').textContent = s.email || '';
}
async function authResendVerify() {
    const btn = document.getElementById('vbResend');
    btn.disabled = true;
    const r = await AuthManager.resendVerification();
    document.getElementById('vbMsg').textContent = r.ok ? '✅ Doğrulama e-postası yeniden gönderildi. Spam klasörüne de bak.' : '⚠️ ' + r.error;
    setTimeout(() => { btn.disabled = false; }, r.ok ? 30000 : 2000);
}
async function authCheckVerified() {
    const s = await AuthManager.refreshSession();
    if (s && s.emailVerified) {
        document.getElementById('verifyBanner').classList.add('hidden');
        NotificationManager.addNotification('E-posta doğrulandı', 'Hesabın artık doğrulanmış.', '✅');
    } else {
        document.getElementById('vbMsg').textContent = 'Henüz doğrulanmamış görünüyor. E-postadaki bağlantıya tıkladıktan sonra tekrar dene.';
    }
}
function authDismissVerify() { verifyBannerDismissed = true; document.getElementById('verifyBanner').classList.add('hidden'); }

// ── Şifre gücü göstergesi (kayıt ve şifre değiştirme) ──────────
const PW_LABELS = ['Çok zayıf', 'Zayıf', 'Orta', 'Güçlü', 'Çok güçlü'];
function authBindPwMeter(inputId, meterId) {
    const input = document.getElementById(inputId), meter = document.getElementById(meterId);
    if (!input || !meter) return;
    const upd = () => {
        const v = input.value, sc = passwordScore(v), prob = passwordProblem(v);
        meter.dataset.score = v ? sc : '';
        meter.querySelector('.pw-label').textContent = v ? (prob ? prob : PW_LABELS[sc]) : 'En az 8 karakter, harf ve rakam';
    };
    input.addEventListener('input', upd); upd();
}
authBindPwMeter('suPassword', 'suPwMeter');
authBindPwMeter('cpNewPassword', 'cpPwMeter');

// ── Hesabı sil penceresi ─────────────────────────────────────────
function openDeleteAccountModal() {
    const s = AuthManager.getSession();
    if (!s) return;
    closeModal('manageAccountModal');
    const pw = s.authProvider === 'password';
    document.getElementById('daPwGroup').classList.toggle('hidden', !pw);
    document.getElementById('daGoogleNote').classList.toggle('hidden', pw);
    ['daPassword', 'daConfirm'].forEach(id => { document.getElementById(id).value = ''; });
    document.getElementById('daError').classList.add('hidden');
    document.getElementById('daBtn').disabled = true;
    openModal('deleteAccountModal');
    setTimeout(() => document.getElementById('daConfirm').focus(), 200);
}
document.getElementById('daConfirm')?.addEventListener('input', e => {
    document.getElementById('daBtn').disabled = e.target.value.trim().toLocaleUpperCase('tr-TR') !== 'SİL';
});
async function confirmDeleteAccount() {
    const btn = document.getElementById('daBtn'), err = document.getElementById('daError');
    if (btn.disabled) return;
    err.classList.add('hidden');
    authSetLoading('daBtn', true);
    const r = await AuthManager.deleteAccount(document.getElementById('daPassword').value);
    authSetLoading('daBtn', false);
    if (!r.ok) { err.textContent = '⚠️ ' + r.error; err.classList.remove('hidden'); return; }
    closeModal('deleteAccountModal');
    resetToAuthScreen();
    authShowMsg('siInfo', r.cloudLeft
        ? '✅ Hesabın silindi. Buluttaki bazı kayıtlar silinemedi; tamamen silinmesi için salpersalih@gmail.com adresine yazabilirsin.'
        : '✅ Hesabın ve tüm verilerin kalıcı olarak silindi. Seni tekrar görmek isteriz!');
}
