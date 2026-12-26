/* Ustaworld · hesap ve oturum
   Hesaplar sunucuda tutulur (api/auth.ashx → MSSQL). Şifre sunucuda PBKDF2-SHA256 ile özetlenir;
   oturum, JavaScript'in okuyamadığı HttpOnly bir çerezle yürür.
   Tarayıcıda yalnızca hesabın profil bilgisinin bir kopyası (şifre / özet / belirteç YOK) ve
   "oturum açık" işareti tutulur; her sayfa açılışında sunucuya sorularak doğrulanır.
   Gönderi, üyelik, görev ve etkinlik kayıtları için bkz. sync.js. Kalan ekran verileri bu tarayıcıda durur. */
(function () {
  'use strict';
  const K = window.Core;
  const { KEYS, mode, buildWorkspace } = K;

  const API = 'api/auth.ashx';
  const PW_MAX = 128;
  const OWNER_KEY = KEYS.account + '-owner';   // yerel çalışma alanının hangi kullanıcıya ait olduğu

  /* ---------- depolama ---------- */
  const store = (area) => ({
    get(k) { try { return window[area].getItem(k); } catch (e) { return null; } },
    set(k, v) { try { window[area].setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { window[area].removeItem(k); } catch (e) { /* yok */ } }
  });
  const ls = store('localStorage'), ss = store('sessionStorage');
  const readJSON = (s, k) => { try { return JSON.parse(s.get(k)); } catch (e) { return null; } };

  /* ---------- sunucu ---------- */
  async function api(op, body) {
    const opt = body === undefined
      ? { method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } }
      : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Ustaworld': '1' }, body: JSON.stringify(body) };
    let r;
    try { r = await fetch(API + '?op=' + encodeURIComponent(op), opt); }
    catch (e) { return { ok: false, status: 0, error: 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.' }; }
    let j = null;
    try { j = await r.json(); } catch (e) { /* JSON değil */ }
    if (!j || typeof j !== 'object') j = { ok: false, error: r.status === 404 ? 'Hesap sunucusu bu adreste çalışmıyor. Hesapsız demoyu kullanabilirsin.' : 'Sunucudan beklenmeyen bir yanıt geldi.' };
    j.status = r.status;
    return j;
  }

  /* ---------- yerel kopya ---------- */
  let auth = readJSON(ls, KEYS.auth);
  // Eski sürümün tarayıcıda tuttuğu hesap (şifre özetiyle) artık kullanılmaz: silinir
  if (auth && auth.account && (auth.account.hash || auth.account.salt || auth.account.seeded)) {
    auth = null; ls.del(KEYS.auth); ls.del(KEYS.session); ss.del(KEYS.session); ss.del('baglanti-pending-reg');
  }
  function writeAuth() { if (auth) ls.set(KEYS.auth, JSON.stringify(auth)); else ls.del(KEYS.auth); }
  function session() {
    const s = readJSON(ls, KEYS.session), a = auth && auth.account;
    return s && a && s.username === a.username ? s : null;
  }
  function setSignedIn(account, remember) {
    auth = { account };
    writeAuth();
    ss.del(KEYS.session);
    ls.set(KEYS.session, JSON.stringify({ username: account.username, at: Date.now(), remember: !!remember }));
    // Başka bir kullanıcı giriş yaptıysa yerel çalışma alanı sıfırdan kurulur
    if (ls.get(OWNER_KEY) !== account.username || !ls.get(KEYS.account)) {
      ls.set(KEYS.account, JSON.stringify(buildWorkspace(account)));
      ls.set(OWNER_KEY, account.username);
    }
    ls.set(KEYS.active, 'account');
  }
  // Eski sürümün bu tarayıcıda tuttuğu mezun başvurusu (e-posta ve numara içerir) de silinir
  function clearLocal() {
    const u = auth && auth.account && auth.account.username;
    if (u && K.readApps().some((x) => x.username === u)) K.writeApps(K.readApps().filter((x) => x.username !== u));
    auth = null; ls.del(KEYS.auth); ls.del(KEYS.session); ss.del(KEYS.session);
  }
  function flash(msg) { ss.set(KEYS.flash, msg); }
  function takeFlash() { const m = ss.get(KEYS.flash); ss.del(KEYS.flash); return m; }
  const home = (a) => (a && a.siteAdmin ? '#/yonetici' : '#/akis');   // site yöneticisi kendi paneline girer
  function go(hash) { history.replaceState(null, '', hash); location.reload(); }

  // Açılışta oturumu sunucuya sor: süresi dolduysa ya da başka yerden kapatıldıysa girişe dön
  if (mode === 'account' && session()) {
    api('me').then((res) => {
      if (res.ok && res.account) {
        const may = (a) => (a && a.siteAdmin ? 2 : a ? (a.perms || []).join() + '|' + (a.tag || '') : 0), was = may(auth && auth.account);
        auth = { account: res.account }; writeAuth();
        if (was !== may(res.account) && window.App) window.App.render();   // yetki değişti: menü yenilensin
        return;
      }
      if (res.status === 401) { clearLocal(); flash('Oturumun sona erdi. Tekrar giriş yap.'); go('#/giris'); }
      // Ağ hatasında yerel kopyayla devam edilir; sunucu sonraki isteklerde yine denetler
    });
  }

  /* ---------- kurum e-postası ----------
     Şimdilik yalnızca Bursa Uludağ Üniversitesi: öğrenciler numara@ogr.uludag.edu.tr,
     akademik / idari personel ad@uludag.edu.tr. Alan adı TAM eşleşmelidir.
     Aynı kural sunucuda da uygulanır; buradaki denetim yalnızca anında geri bildirim içindir. */
  const EDU = [
    { domain: 'ogr.uludag.edu.tr', kind: 'ogrenci', role: 'uye', label: 'Öğrenci' },
    { domain: 'uludag.edu.tr', kind: 'personel', role: 'akademisyen', label: 'Akademik / idari personel' }
  ];
  function eduOf(email) {
    const m = /^([a-z0-9._%+-]{1,64})@([a-z0-9.-]+)$/.exec(String(email || '').trim().toLowerCase());
    if (!m) return null;
    const e = EDU.find((x) => x.domain === m[2]);
    return e ? { ...e, local: m[1] } : null;
  }

  /* ---------- doğrulama ---------- */
  const RX = { email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, username: /^[a-z0-9_.]{3,20}$/ };
  function strength(pw) {
    let s = 0;
    if (pw.length >= 8) s++;
    if (pw.length >= 12) s++;
    if (/[a-zçğıöşü]/.test(pw) && /[A-ZÇĞİÖŞÜ]/.test(pw)) s++;
    if (/\d/.test(pw)) s++;
    if (/[^\p{L}\p{N}]/u.test(pw)) s++;
    return { score: s, label: s <= 2 ? 'Zayıf' : s === 3 ? 'Orta' : 'Güçlü' };
  }
  function passwordError(pw) {
    if (pw.length < 8) return 'Şifre en az 8 karakter olmalı.';
    if (pw.length > PW_MAX) return `Şifre en fazla ${PW_MAX} karakter olabilir.`;
    if (!/\p{L}/u.test(pw) || !/\d/.test(pw)) return 'Şifre en az bir harf ve bir rakam içermeli.';
    return '';
  }
  function validateRegister(d) {
    const e = {};
    if (d.name.trim().length < 3 || d.name.trim().length > 40) e.name = 'Adını ve soyadını yaz (3–40 karakter).';
    if (!RX.username.test(d.username.trim().toLowerCase())) e.username = 'Kullanıcı adı 3–20 karakter olmalı; yalnızca a-z, rakam, nokta ve alt çizgi.';
    const edu = eduOf(d.email);
    if (!RX.email.test(d.email.trim()) || d.email.trim().length > 254) e.email = 'Geçerli bir e-posta adresi yaz.';
    else if (edu && edu.kind === 'ogrenci' && !/^\d{5,15}$/.test(edu.local)) e.email = 'Öğrenci e-postası öğrenci numaranla başlamalı (ör. 032190045@ogr.uludag.edu.tr).';
    // Okul dışı adreste kararı sunucu verir (site yöneticisi listesi yalnızca orada durur)
    if (edu) { d.role = edu.role; if (edu.kind === 'ogrenci') d.studentNo = edu.local; }
    const pe = passwordError(d.password); if (pe) e.password = pe;
    if (!e.password && d.password !== d.confirm) e.confirm = 'Şifreler eşleşmiyor.';
    if (edu && (K.ROLES[d.role] ? d.role : 'uye') === 'uye') {
      if (!d.grad && !(d.club && K.state.communities[d.club])) e.club = 'Üye olmak istediğin kulübü seç.';
      if ((d.dept || '').trim().length < 3) e.dept = 'Okulunu ve bölümünü yaz.';
      if (d.grad) {
        const y = +String(d.gradYear || '').trim(), now = new Date().getFullYear();
        if (!/^\d{4}$/.test(String(d.gradYear || '').trim()) || y < 1960 || y > now) e.gradYear = `Mezuniyet yılını yaz (1960–${now}).`;
      }
    }
    if (d.note && d.note.trim().length > 300) e.note = 'Tanıtım en fazla 300 karakter olabilir.';
    if (!d.consent) e.consent = 'Devam etmek için kullanım koşullarını ve aydınlatma metnini onayla.';
    return e;
  }

  /* ---------- e-posta kodu bekleyen işlem: kayıt, ilk girişte doğrulama, şifre sıfırlama ----------
     Sunucu bir "bilet" döndürür, kod e-postayla gider; ikisi birlikte geçerlidir. Bilet yalnızca bu sekmede durur. */
  const PEND_KEY = 'uw-pending-code';
  const HOUR = 3600000;
  function pendingRegister() {
    const p = readJSON(ss, PEND_KEY);
    if (!p || !p.ticket || p.exp + HOUR < Date.now()) { ss.del(PEND_KEY); return null; }
    return p;
  }
  function setPending(res) {
    ss.set(PEND_KEY, JSON.stringify({ ticket: res.ticket, kind: res.kind, email: res.email, exp: Date.now() + (res.minutes || 15) * 60000, triesLeft: res.tries }));
  }
  const cancelRegister = () => ss.del(PEND_KEY);
  // Ortak sonuç: başarılıysa oturum açılır, değilse kalan deneme güncellenir
  function finishCode(res, remember, msg) {
    if (res.ok && res.account) {
      ss.del(PEND_KEY);
      setSignedIn(res.account, remember);
      flash(msg(res.account));
      go(home(res.account));
      return { ok: true };
    }
    if (res.reset) ss.del(PEND_KEY);
    else if (typeof res.tries === 'number') { const p = pendingRegister(); if (p) { p.triesLeft = res.tries; ss.set(PEND_KEY, JSON.stringify(p)); } }
    return { ok: false, reset: !!res.reset, field: res.field || 'code', error: res.error || 'Kod doğrulanamadı.' };
  }
  async function verifyRegister(code) {
    const p = pendingRegister();
    if (!p) return { ok: false, reset: true, error: 'Bu işlemin süresi doldu. Baştan başla.' };
    const res = await api('verify', { ticket: p.ticket, code });
    if (res.ok && p.kind === 'register') ls.del(KEYS.account);   // yeni hesap: çalışma alanı sıfırdan kurulur
    return finishCode(res, false, (a) => `E-postan doğrulandı. Hoş geldin, ${a.name.split(' ')[0]}!`);
  }
  async function resendCode() {
    const p = pendingRegister();
    if (!p) return { ok: false, reset: true, error: 'Bu işlemin süresi doldu. Baştan başla.' };
    const res = await api('resend', { ticket: p.ticket, email: p.email });
    if (res.ok && res.pending) { setPending(res); return { ok: true }; }
    if (res.reset) ss.del(PEND_KEY);
    return { ok: false, reset: !!res.reset, error: res.error || 'Kod gönderilemedi.' };
  }
  async function forgotPassword(id) {
    const res = await api('forgot', { id: String(id).trim().toLowerCase() });
    if (!res.ok || !res.pending) return { ok: false, error: res.error || 'Kod gönderilemedi.' };
    setPending(res);
    return { ok: true };
  }
  async function resetPassword(code, password, confirm) {
    const p = pendingRegister();
    if (!p) return { ok: false, reset: true, error: 'Bu işlemin süresi doldu. Baştan başla.' };
    const pe = passwordError(password);
    if (pe) return { ok: false, field: 'password', error: pe };
    if (password !== confirm) return { ok: false, field: 'confirm', error: 'Şifreler eşleşmiyor.' };
    return finishCode(await api('reset', { ticket: p.ticket, code, password, confirm }), false, () => 'Şifren değişti ve giriş yapıldı. Diğer cihazlardaki oturumların kapatıldı.');
  }

  /* ---------- kayıt ----------
     E-posta servisi açıksa sunucu hesap yerine bilet döndürür ve hesap kod girilince açılır.
     Servis kapalıysa hesap doğrudan açılır ve "e-posta doğrulanmadı" olarak işaretlenir. */
  async function startRegister(d) {
    const errors = validateRegister(d);
    if (Object.keys(errors).length) return { ok: false, errors };
    const res = await api('register', {
      name: d.name, username: d.username.trim().toLowerCase(), email: d.email.trim().toLowerCase(), city: d.city || '',
      club: d.club || '', dept: d.dept || '', grad: !!d.grad, gradYear: d.gradYear || '', note: d.note || '',
      password: d.password, confirm: d.confirm, consent: !!d.consent
    });
    if (res.ok && res.pending) { setPending(res); return { ok: true, pending: true }; }
    if (!res.ok || !res.account) return { ok: false, errors: res.errors || null, error: res.error || 'Kayıt tamamlanamadı.' };
    const a = res.account;
    // Kulüp başvurusu sunucuda bekleyen üyelik olarak liderin listesine düşer.
    // Mezuniyet bir beyandır: doğrulaması henüz yok, yetkililere "beyan, doğrulanmadı" diye gösterilir.
    ls.del(KEYS.account);                     // yeni hesap: çalışma alanı sıfırdan kurulur
    setSignedIn(a, false);
    flash(`Hesabın oluşturuldu. Hoş geldin, ${a.name.split(' ')[0]}!`);
    go('#/akis');
    return { ok: true, created: true };
  }
  const register = startRegister;

  /* ---------- giriş / çıkış ---------- */
  async function login(id, pw, remember) {
    if (String(pw).length > PW_MAX) return { ok: false, error: 'E-posta / kullanıcı adı veya şifre hatalı.' };
    const res = await api('login', { id: String(id).trim().toLowerCase(), password: pw, remember: !!remember });
    if (res.ok && res.pending) { setPending(res); return { ok: true, pending: true }; }   // e-posta henüz doğrulanmamış
    if (!res.ok || !res.account) return { ok: false, error: res.error || 'Giriş yapılamadı.' };
    setSignedIn(res.account, remember);
    flash(`Tekrar hoş geldin, ${res.account.name.split(' ')[0]}!`);
    go(home(res.account));
    return { ok: true };
  }
  // Oturum çerezini yalnızca sunucu silebilir: yanıt gelmediyse "çıkış yapıldı" denmez
  async function endSession(force) {
    if (!session()) return true;
    const res = await api('logout', {});
    if (res.ok || res.status === 401 || force) { clearLocal(); return true; }
    const msg = 'Çıkış yapılamadı, oturumun hâlâ açık. Bağlantını kontrol edip tekrar dene.';
    if (window.App && window.App.toast) window.App.toast(msg, 'info'); else window.alert(msg);
    return false;
  }
  // force: sunucu oturumu zaten bitirmiş (401)
  async function logout(force) {
    if (!await endSession(force === true)) return false;
    if (mode === 'account') { clearLocal(); flash(force === true ? 'Oturumun sona erdi. Tekrar giriş yap.' : 'Çıkış yapıldı.'); }
    else { K.state.onboarded = false; K.save(); flash('Demodan çıkıldı.'); }
    go('#/giris');
    return true;
  }
  // Hata metni döner; başarılıysa sayfa girişe yönlenir
  async function deleteAccount(password) {
    const res = await api('delete', { password });
    if (!res.ok) return res.error || 'Hesap silinemedi.';
    clearLocal();
    ls.del(KEYS.account); ls.del(OWNER_KEY);
    ls.set(KEYS.active, 'demo');
    flash('Hesabın ve tüm verilerin silindi.');
    go('#/giris');
    return '';
  }
  async function switchToDemo(role) {
    if (!await endSession()) return;          // demoya geçen kişi hesabını açık bırakmasın
    const s = readJSON(ls, KEYS.demo) || window.SEED();
    s.onboarded = true; s.role = K.ROLES[role] ? role : 'uye';
    ls.set(KEYS.demo, JSON.stringify(s));
    ls.set(KEYS.active, 'demo');
    flash(`${K.ROLES[s.role].label} olarak demoya girildi.`);
    go('#/akis');
  }
  function resetWorkspace() {
    ls.set(KEYS.account, JSON.stringify(buildWorkspace(auth.account)));
    flash('Hesap verileri ilk haline döndürüldü.');
    go('#/akis');
  }
  // Hazır örnek hesap kaldırıldı: herkes kendi hesabıyla girer
  const sampleOpen = () => false;
  const loginSample = () => ({ ok: false, error: 'Örnek hesap kaldırıldı. Kendi hesabınla giriş yap ya da hesapsız demoya göz at.' });

  /* ---------- hesap ayarları ---------- */
  async function changePassword(oldPw, newPw) {
    if (!auth || !auth.account) return 'Oturum bulunamadı.';
    const pe = passwordError(newPw); if (pe) return pe;
    if (oldPw === newPw) return 'Yeni şifre mevcut şifreden farklı olmalı.';
    const s = session();
    const res = await api('change-password', { old: oldPw, new: newPw, remember: !!(s && s.remember) });
    if (!res.ok) return res.error || 'Şifre değiştirilemedi.';
    auth.account = res.account; writeAuth();   // diğer cihazlardaki oturumlar sunucuda kapatıldı
    return '';
  }
  function updateProfile(p) {
    if (!auth || !auth.account) return;
    const a = auth.account;
    if (typeof p.name === 'string' && p.name.trim().length >= 3) a.name = p.name.trim().slice(0, 40);
    if (typeof p.city === 'string') a.city = p.city.trim().slice(0, 30);
    if (typeof p.dept === 'string') a.dept = p.dept.trim().slice(0, 60);
    if (typeof p.phone === 'string') a.phone = p.phone.trim().slice(0, 20);
    writeAuth();
    api('profile', { name: a.name, city: a.city, dept: a.dept, phone: a.phone || '' }).then((res) => {
      if (res.ok && res.account) { auth = { account: res.account }; writeAuth(); }
      else window.alert('Profil sunucuya kaydedilemedi: ' + (res.error || 'bilinmeyen hata'));
    });
  }
  // Sunucudaki hesap kaydının tarayıcıya gönderilen kısmı (şifre özeti hiçbir zaman gönderilmez)
  function record() { return auth && auth.account ? { ...auth.account } : null; }

  window.Auth = {
    sampleOpen, loginSample,
    mode, strength, validateRegister, eduOf, EDU: EDU.map((x) => ({ ...x })),
    startRegister, verifyRegister, resendCode, cancelRegister, pendingRegister, forgotPassword, resetPassword,
    account: () => (auth && auth.account) || null,
    session,
    isAuthed: () => (mode === 'account' ? !!session() : !!K.state.onboarded),
    register, login, logout, deleteAccount, switchToDemo, resetWorkspace, changePassword, updateProfile, record, takeFlash,
    PW_MAX
  };
})();
