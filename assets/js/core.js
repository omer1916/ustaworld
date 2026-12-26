/* Ustaworld · çekirdek: durum, yardımcılar, ikonlar, illüstrasyonlar, ortak bileşenler */
(function () {
  'use strict';
  /* İki ayrı çalışma alanı var:
     - demo:    hesapsız göz atma (rol seçerek)
     - account: kayıtlı tek hesabın verileri
     Hangisinin açık olduğu `baglanti-active` anahtarında tutulur. */
  const KEYS = { active: 'baglanti-active', auth: 'baglanti-auth-v1', session: 'baglanti-session', flash: 'baglanti-flash', demo: 'baglanti-demo-v1', account: 'baglanti-account-v1', apps: 'baglanti-applications-v1' };
  const mode = (() => { try { return localStorage.getItem(KEYS.active) === 'account' ? 'account' : 'demo'; } catch (e) { return 'demo'; } })();
  const KEY = KEYS[mode];

  /* Bir hesap için başlangıç verisi: örnek dünya + hesabın kendi profili */
  function buildWorkspace(acc) {
    const s = window.SEED();
    s.onboarded = true;
    s.role = (acc && acc.role) || 'uye';
    if (acc && !acc.seeded) {
      Object.assign(s.users.u0, { name: acc.name, handle: acc.username, city: acc.city || 'Bursa', dept: acc.dept || '', tags: [], grad: !!acc.grad, gradYear: acc.gradYear || '', gradVerified: false, bio: 'Ustaworld’e yeni katıldım.', joined: String(new Date(acc.created).getFullYear()), studentNo: acc.grad ? '' : (acc.studentNo || '') });
      s.posts = s.posts.filter((p) => !(p.author.kind === 'user' && p.author.id === 'u0'));
      s.posts.forEach((p) => { p.comments = p.comments.filter((c) => c.user !== 'u0'); });
      s.docs = s.docs.filter((d) => d.owner !== 'u0');
      s.followedTags = [];   // yeni hesap: ilgi alanlarını kendisi seçer
      // Yeni üye hiçbir topluluğun üyesi olarak başlamaz (demo üyelikleri devralınmaz)
      if (s.role === 'uye') Object.values(s.communities).forEach((c) => { if (c.joined) { c.joined = false; c.members = Math.max(0, c.members - 1); } c.requested = false; });
      // @uludag.edu.tr ile kaydolan personel: kendi akademisyen kaydıyla başlar (demo hocanın yerine geçmez)
      if (s.role === 'akademisyen') {
        (s.academics || []).forEach((x) => { delete x.demo; });
        (s.academics = s.academics || []).unshift({ id: 'akme', title: '', name: acc.name, email: acc.email, dept: acc.dept || 'Uludağ Üni.', communities: [], demo: true, ts: Date.now() });
      }
      s.notifications.unshift({ id: 'nt-welcome', type: 'community', text: '<b>Ustaworld</b>’e hoş geldin! Profilini tamamla; sertifika, proje ve CV’ni Belgeler sekmesine ekle.', ts: Date.now(), read: false, link: '#/profil?tab=belgeler' });
      const club = acc.club && s.communities[acc.club];
      if (club) {
        club.joined = false; club.requested = true;
        s.notifications.unshift({ id: 'nt-app', type: 'request', text: `<b>${club.name}</b> üyelik başvurun kulüp yöneticisine iletildi. Onaylanınca bildirim alacaksın.`, ts: Date.now() + 1, read: false, link: '#/topluluk/' + club.id, community: club.id });
      }
    }
    return s;
  }

  /* ---------------- durum ---------------- */
  /* Tarayıcıya yazılacak hal: sunucudan gelen başkalarına ait veriler (gönderiler, başvurular, öğrenci numaraları,
     kayıt formu yanıtları, üye listeleri) diske yazılmaz; her açılışta sunucudan yeniden gelir. Böylece ortak
     bilgisayarda çıkış yapıldıktan sonra geride kalmaz. Kullanıcının kendi taslak ve belgeleri yerelde durur. */
  // Hesap modunda bu listelerin tamamı sunucudan gelir: açılışta boşaltılır, tarayıcıya da yazılmaz (sync.js doldurur)
  const SERVER_LISTS = ['ads', 'promos', 'needs', 'listings', 'trainings', 'projects', 'magazines', 'tags', 'followedTags', 'formTemplates', 'reports', 'audit', 'feedback', 'stories', 'conversations', 'notifications', 'docs', 'tagAlerts', 'schedule', 'tasks'];
  function dropServerData(s) {
    SERVER_LISTS.forEach((k) => { s[k] = []; });
    s.pages = {}; s.myPage = ''; s.myReqs = {};
    s.connections = { incoming: [], sent: [], suggestions: [], friends: [], followers: [] };
    s.academics = (s.academics || []).filter((a) => a.id === 'akme');
    s.sitePages = { ...window.SEED().sitePages, team: [], domain: '' };
    s.privacy = { ...s.privacy, blocked: [], blockedIds: [] };
    return s;
  }
  function pack(s) {
    const srv = (s.posts || []).filter((p) => p.srv);
    if (srv.length) {
      const keep = new Set(s.srvSaved || []);
      srv.forEach((p) => (p.saved ? keep.add(p.id) : keep.delete(p.id)));
      s.srvSaved = [...keep].slice(-500);
    }
    const out = dropServerData({ ...s, users: undefined });
    out.posts = (s.posts || []).filter((p) => !p.srv);
    out.memberRequests = (s.memberRequests || []).filter((x) => !x.srv);
    out.events = (s.events || []).map((e) => ({ ...e, responses: (e.responses || []).filter((r) => !r.srv), ratings: [] }));
    const local = (id) => !/^x\d+$/.test(id);
    out.communities = {};
    Object.keys(s.communities || {}).forEach((id) => {
      const { roster, photo, cover, ...c } = s.communities[id];
      out.communities[id] = { ...c, admins: (c.admins || []).filter(local), moderators: (c.moderators || []).filter(local) };
    });
    const rest = JSON.stringify(out);
    // Sunucudaki kişiler: yalnızca yerelde adı geçenler (ör. takip edilenler) ve yalnızca herkese açık alanları
    const users = {};
    Object.keys(s.users || {}).forEach((id) => {
      if (local(id)) { const { photo, cover, ...u } = s.users[id]; users[id] = u; return; }
      if (!rest.includes(`"${id}"`)) return;
      const { studentNo, grad, gradYear, phone, docs, photo, cover, ...u } = s.users[id];
      users[id] = u;
    });
    return rest.slice(0, -1) + ',"users":' + JSON.stringify(users) + '}';
  }
  // Önceki sürümün diske yazdığı sunucu verilerini temizle (hangi modda açılırsa açılsın)
  try {
    const old = localStorage.getItem(KEYS.account);
    if (old && /"srv":true|"roster":/.test(old)) localStorage.setItem(KEYS.account, pack(JSON.parse(old)));
  } catch (e) { try { localStorage.removeItem(KEYS.account); } catch (x) { /* depolama kapalı */ } }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { const s = JSON.parse(raw); if (s && s.version === 1) return s; }
    } catch (e) { /* depolama kapalı olabilir */ }
    if (mode === 'account') {
      try { const a = JSON.parse(localStorage.getItem(KEYS.auth)); if (a && a.account) return buildWorkspace(a.account); } catch (e) { /* yok */ }
    }
    return window.SEED();
  }
  const state = load();
  // Kaldırılan özellikler: eski kayıtlardaki yorum bildirimlerini temizle
  state.notifications = state.notifications.filter((n) => n.type !== 'comment');
  if (state.notifSettings) delete state.notifSettings.comment;
  if (!state.docs) state.docs = window.SEED().docs || [];
  if (!state.tags) { const s0 = window.SEED(); state.tags = s0.tags; state.listings = s0.listings; state.followedTags = s0.followedTags; }
  if (state.themeV !== 2) { state.theme = 'light'; state.themeV = 2; } // açık tema varsayılan oldu
  if (!state.memberRequests) state.memberRequests = [{ user: 'u4', community: 'kodkahve', ts: Date.now() - 50 * 60000 }, { user: 'u8', community: 'doga', ts: Date.now() - 300 * 60000 }];
  const RQ = { u4: ['Uludağ Üni. · Bilgisayar Müh.', '032190045'], u8: ['Bursa Teknik Üni. · Peyzaj Mimarlığı', '22051017'] };
  state.memberRequests.forEach((x) => { if (!x.dept && RQ[x.user]) [x.dept, x.studentNo] = RQ[x.user]; });
  if (state.formV2 !== 1) {   // alerji / beslenme sorusu formlardan kaldırıldı
    state.events.forEach((e) => {
      if (!e.form) return;
      const gone = e.form.questions.filter((q) => /alerji/i.test(q.label)).map((q) => q.id);
      if (!gone.length) return;
      e.form.questions = e.form.questions.filter((q) => !gone.includes(q.id));
      (e.responses || []).forEach((r) => gone.forEach((id) => delete r.a[id]));
    });
    state.formV2 = 1;
  }
  if (state.formV !== 1) {   // örnek etkinliklere kayıt formu
    const se = window.SEED().events;
    state.events.forEach((e) => { const x = se.find((y) => y.id === e.id); if (x && x.form && !e.form) { e.form = x.form; e.responses = x.responses; } });
    state.formV = 1;
  }
  if (state.regV !== 1) {   // katılım istekleri: durum alanı, örnek bekleyen istekler, form şablonları
    const se = window.SEED();
    state.events.forEach((e) => {
      e.responses = e.responses || [];
      e.responses.forEach((r) => { if (!r.status) r.status = 'approved'; });
      const x = se.events.find((y) => y.id === e.id);
      if (x) (x.responses || []).filter((r) => r.status === 'pending' && !e.responses.some((m) => m.id === r.id || m.user === r.user) && r.user !== state.me).forEach((r) => e.responses.push({ ...r, a: { ...r.a } }));
    });
    if (!Array.isArray(state.formTemplates)) state.formTemplates = se.formTemplates || [];
    state.regV = 1;
  }
  // Profil görünürlüğü: "Sadece ben" yerine yalnızca yetkililer (moderatör, topluluk yöneticisi, sponsor)
  if (state.privacy && state.privacy.visibility === 'Sadece ben') state.privacy.visibility = 'Yetkililer';
  if (state.role === 'site') state.role = 'uye';
  if (state.noGroupV !== 1) {   // grup kavramı ve video kaldırıldı: hepsi topluluk, medya yalnızca fotoğraf
    const se = window.SEED();
    Object.values(state.communities || {}).forEach((c) => { if (c.kind === 'grup') c.kind = 'topluluk'; const x = se.communities[c.id]; if (x) c.rules = x.rules.slice(); });
    if (state.privacy && state.privacy.visibility === 'Gruplar') state.privacy.visibility = 'Topluluklar';
    (state.posts || []).forEach((p) => { if (Array.isArray(p.media)) p.media = p.media.filter((m) => !m.video); });
    (state.gallery || []).forEach((g) => { if (g.kind === 'Video') g.kind = 'Fotoğraf'; });
    (state.conversations || []).forEach((cv) => { const x = se.conversations.find((y) => y.id === cv.id); if (x) { cv.title = x.title; cv.subtitle = x.subtitle; } });
    (state.notifications || []).forEach((n) => { if (typeof n.text === 'string') n.text = n.text.replace(' grubuna ', ' topluluğuna '); });
    const u3 = state.users && state.users.u3; if (u3 && /grubu/.test(u3.bio || '')) u3.bio = se.users.u3.bio;
    state.noGroupV = 1;
  }
  if (state.followV !== 1) {   // bağlantı istekleri yerine takip: takipçiler + takip edilenler, geri alınabilir
    const cn = state.connections || (state.connections = { incoming: [], sent: [], suggestions: [], friends: [] });
    cn.friends = cn.friends || []; cn.incoming = cn.incoming || []; cn.sent = cn.sent || []; cn.suggestions = cn.suggestions || [];
    const fol = new Set(cn.followers || []);
    cn.friends.forEach((id) => fol.add(id));
    cn.incoming.filter((x) => x.kind === 'user').forEach((x) => fol.add(x.id));
    cn.followers = [...fol];
    cn.sent.filter((x) => x.kind === 'user').forEach((x) => { if (!cn.friends.includes(x.id)) cn.friends.push(x.id); });
    cn.incoming = cn.incoming.filter((x) => x.kind !== 'user'); cn.sent = cn.sent.filter((x) => x.kind !== 'user');
    const e2 = (state.events || []).find((e) => e.id === 'e2'); if (e2 && !e2.audience) e2.audience = 'uyeler';
    state.followV = 1;
  }
  if (state.supportV !== 1) {   // sponsor destekleri: yönetici teslim alıp onaylayınca çubuğa eklenir
    const se = window.SEED();
    (state.needs || []).forEach((n) => { n.pledges = n.pledges || []; const x = se.needs.find((y) => y.id === n.id); if (x && x.pledges) x.pledges.forEach((p) => { if (!n.pledges.some((q) => q.id === p.id)) n.pledges.push({ ...p }); }); });
    se.notifications.filter((n) => n.for && !state.notifications.some((m) => m.id === n.id)).forEach((n) => state.notifications.push({ ...n }));
    state.notifications.forEach((n) => { if (n.id === 'nt3' && /üyelik isteği gönderdi/.test(n.text)) n.text = '<b>Mert Arslan</b> seni takip etmeye başladı'; });
    state.supportV = 1;
  }
  if (state.rateV !== 1) {   // etkinlik puanlama: geçmiş etkinliklere katılımcı değerlendirmeleri
    const se = window.SEED();
    (state.events || []).forEach((e) => {
      if (Array.isArray(e.ratings)) return;
      const x = se.events.find((y) => y.id === e.id);
      e.ratings = x && Array.isArray(x.ratings) ? x.ratings.map((r) => ({ ...r })) : [];
    });
    state.rateV = 1;
  }
  if (state.listV !== 1) {   // reklam, öne çıkarma, eğitim, proje, e-dergi, kurumsal sayfalar, sponsor puanları
    const se = window.SEED();
    const cp = (x) => JSON.parse(JSON.stringify(x));
    ['ads', 'promos', 'trainings', 'projects', 'magazines'].forEach((k) => { if (!Array.isArray(state[k])) state[k] = cp(se[k] || []); });
    if (!state.sitePages) state.sitePages = cp(se.sitePages);
    state.conversations = state.conversations || [];
    se.conversations.filter((c) => c.project && !state.conversations.some((m) => m.id === c.id)).forEach((c) => state.conversations.push(cp(c)));
    (state.needs || []).forEach((n) => { const x = se.needs.find((y) => y.id === n.id); if (!x) return; n.pledges = n.pledges || []; (x.pledges || []).filter((q) => q.status === 'approved').forEach((q) => { if (!n.pledges.some((m) => m.id === q.id)) n.pledges.unshift(cp(q)); }); });
    state.listV = 1;
  }
  if (state.socialV !== 1) {   // etkinlik sosyal medya paylaşım linkleri
    const se = window.SEED();
    (state.events || []).forEach((e) => {
      if (Array.isArray(e.social)) return;
      const x = se.events.find((y) => y.id === e.id);
      e.social = x && Array.isArray(x.social) ? x.social.map((s) => ({ ...s })) : [];
    });
    state.socialV = 1;
  }
  if (state.acadV !== 1) {   // akademisyen rolü: öğrenci numaraları ve site yöneticisinin eklediği akademisyenler
    const se = window.SEED();
    Object.values(state.users || {}).forEach((u) => { if (u.studentNo === undefined && u.id !== 'u0' && se.users[u.id]) u.studentNo = se.users[u.id].studentNo || ''; });
    const u0 = state.users && state.users.u0;
    if (u0 && u0.studentNo === undefined) {
      let acc = null; if (mode === 'account') { try { acc = JSON.parse(localStorage.getItem(KEYS.auth)).account; } catch (e) { /* yok */ } }
      u0.studentNo = acc && !acc.seeded ? (acc.grad ? '' : (acc.studentNo || '')) : (se.users.u0.studentNo || '');
    }
    if (!Array.isArray(state.academics)) state.academics = (se.academics || []).map((a) => ({ ...a, communities: a.communities.filter((id) => state.communities[id]) }));
    state.acadV = 1;
  }
  if (!Array.isArray(state.feedback)) state.feedback = window.SEED().feedback || [];   // yöneticiden site yönetimine geri bildirim
  if (state.tagLimitV !== 2) {   // etiket sınırı 8 oldu
    state.tagLimit = 8;
    if (state.tagAlerts) state.tagAlerts = state.tagAlerts.filter((a) => a.status !== 'open' || a.count > 8);
    state.tagLimitV = 2;
  }
  if (state.gradV !== 1) { const z = state.users.u6; if (z && z.grad === undefined) Object.assign(z, { grad: true, gradYear: '2021', gradVerified: true }); state.gradV = 1; }
  if (state.tagsV !== 1) {
    const sd = window.SEED();
    Object.values(state.users).forEach((u) => { if (!u.tags) u.tags = (sd.users[u.id] && sd.users[u.id].tags) || []; });
    if (!state.tagAlerts) state.tagAlerts = sd.tagAlerts;
    if (!state.tagLimit) state.tagLimit = sd.tagLimit;
    if (!state.memberRequests.some((x) => x.grad)) state.memberRequests.push({ user: 'u6', community: 'doga', ts: Date.now() - 90 * 60000, grad: true, gradYear: '2021', dept: 'Ege Üni. · Sosyal Hizmet', stage: 'site' });
    state.tagsV = 1;
  }
  // Profillerde okul / bölüm gösteriliyor: eski kayıtlara ekle (kendi hesabın kayıttaki bilgiden gelir)
  if (state.deptV !== 1) {
    const sd = window.SEED().users;
    let acc = null; if (mode === 'account') { try { acc = JSON.parse(localStorage.getItem(KEYS.auth)).account; } catch (e) { /* yok */ } }
    Object.values(state.users).forEach((u) => {
      if (u.dept !== undefined) return;
      if (u.id === 'u0' && acc && !acc.seeded) u.dept = acc.dept || '';
      else if (sd[u.id] && sd[u.id].dept) u.dept = sd[u.id].dept;
    });
    state.deptV = 1;
  }

  /* Gerçek hesapta örnek kişilerin içeriği gösterilmez: örnek gönderi, hikâye, sohbet, bildirim, başvuru,
     şikâyet, etkinlik kaydı ve puanları kaldırılır. Topluluk / etkinlik kataloğu kalır; ekipleri, üye ve
     katılımcı sayıları sunucudan gelir (sync.js). Demo modu olduğu gibi kalır.
     Yukarıdaki geçişler örnek veri ekleyebildiği için bu adım en sonda çalışmalı. */
  if (mode === 'account' && state.realV !== 1) {
    const me0 = state.me;
    state.posts = (state.posts || []).filter((p) => p.srv || (p.author.kind === 'user' && p.author.id === me0 && !/^p\d+$/.test(String(p.id))));
    state.posts.forEach((p) => { p.comments = (p.comments || []).filter((c) => c.user === me0); });
    ['stories', 'conversations', 'memberRequests', 'reports', 'audit', 'feedback', 'gallery', 'activity', 'tagAlerts'].forEach((k) => { state[k] = []; });
    state.notifications = (state.notifications || []).filter((n) => /^nt-(welcome|app|res-)/.test(n.id));
    state.devices = [{ id: 'dv-here', name: 'Bu tarayıcı', place: 'şu an aktif', current: true }];
    if (state.privacy) state.privacy.blocked = [];
    state.connections = { incoming: [], sent: [], suggestions: [], friends: [], followers: [] };
    const seed = window.SEED();               // yalnızca örnek katalog sıfırlanır; hesabın kendi oluşturdukları kalır
    (state.events || []).filter((e) => seed.events.some((x) => x.id === e.id)).forEach((e) => { e.responses = []; e.ratings = []; e.attending = false; e.interested = false; e.going = 0; });
    Object.values(state.communities || {}).filter((c) => seed.communities[c.id]).forEach((c) => { c.admins = []; c.moderators = []; c.members = 0; c.joined = false; });
    state.realV = 1;
  }

  // Gerçek hesapta örnek sponsor, reklam, ilan, sohbet vb. hiçbir zaman gösterilmez; gerçekleri sunucudan gelir
  if (mode === 'account') {
    dropServerData(state);
    (state.events || []).forEach((e) => { e.sponsors = []; e.ratings = []; });
    Object.values(state.communities || {}).forEach((c) => { c.sponsors = []; delete c.photo; delete c.cover; });
    Object.values(state.users || {}).forEach((u) => { u.tags = []; });
    state.connections.incoming = [];
  }

  let warnedQuota = false;
  function save(quiet) {
    try { localStorage.setItem(KEY, mode === 'account' ? pack(state) : JSON.stringify(state)); return true; }
    catch (e) {
      if (!quiet && !warnedQuota) { warnedQuota = true; App.toast('Tarayıcı depolama alanı doldu; son değişiklikler yalnızca bu oturumda saklanacak.', 'info'); }
      return false;
    }
  }
  function reset() {
    if (mode === 'account' && window.Auth && window.Auth.account()) return window.Auth.resetWorkspace();
    try { localStorage.removeItem(KEY); } catch (e) { /* yok */ }
    history.replaceState(null, '', '#/giris'); location.reload();
  }

  /* ---------------- yardımcılar ---------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- güvenli HTML yazma ----------------
     Şablonlardaki her değişken esc() ile kaçışlanır. Ek bir savunma katmanı olarak, DOM'a giren
     tüm işaretleme yalnızca bu yardımcılardan geçer:
       1) Trusted Types: CSP "require-trusted-types-for 'script'" ile zorunlu; "baglanti" politikası dışında
          hiçbir HTML yazma işlemi çalışmaz (destekleyen tarayıcılarda).
       2) Ayrıştırma betik çalıştırmayan ayrı bir belgede (DOMParser) yapılır, ardından temizlenir:
          tehlikeli etiketler, on* olay öznitelikleri ve javascript:/vbscript:/izinsiz data: adresleri silinir. */
  const ttPolicy = (() => {
    try { return window.trustedTypes ? window.trustedTypes.createPolicy('baglanti', { createHTML: (s) => s }) : null; } catch (e) { return null; }
  })();
  const BAD_TAGS = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'meta', 'link', 'style', 'noscript', 'foreignobject', 'template']);
  const URL_ATTRS = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'cite', 'srcset']);
  const SAFE_DATA = /^data:image\/(png|jpe?g|gif|webp|avif);base64,/;
  function sanitize(root) {
    const kill = [];
    const walker = (root.ownerDocument || document).createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (BAD_TAGS.has(n.localName.toLowerCase())) { kill.push(n); continue; }
      for (const a of Array.from(n.attributes)) {
        const name = a.name.toLowerCase();
        if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') { n.removeAttribute(a.name); continue; }
        if (URL_ATTRS.has(name)) {
          const v = a.value.replace(/[\u0000- ]/g, '').toLowerCase();
          const bad = /^(javascript|vbscript):/.test(v) || (v.startsWith('data:') && (name === 'href' || name === 'xlink:href' || name === 'action' || !SAFE_DATA.test(v)));
          if (bad) n.removeAttribute(a.name);
        }
      }
    }
    kill.forEach((n) => n.remove());
    return root;
  }
  // HTML, sayfadan ayrı ve betik çalıştırmayan bir belgede (DOMParser) ayrıştırılır; burada <script> çalışmaz,
  // görsel yüklenmez, olay işleyici tetiklenmez. Temizlenen düğümler sonra sayfaya taşınır. innerHTML kullanılmaz.
  const parser = new DOMParser();
  function fragment(html) {
    const doc = parser.parseFromString(ttPolicy ? ttPolicy.createHTML(String(html)) : String(html), 'text/html');
    sanitize(doc.body);   // önce etkisiz belgede temizle; sayfaya taşınan düğüm (örn. <img>) hemen yüklenmeye başlar
    const frag = document.createDocumentFragment();
    frag.append(...doc.body.childNodes);
    return frag;
  }

  /* Ustaworld logosu: kep giymiş “U”, yörünge ve yıldız. Lacivert kısım currentColor (koyu temada açık renk),
     mor vurgu --logo-violet. Her örnek kendi mask kimliğini alır (gizli bir kopyaya bağlanmasın diye). */
  let logoN = 0;
  const LOGO = { U: 'M17 23H25.4V36.5A6.6 6.6 0 0 0 38.6 36.5V22.6Q38.6 22 39.2 22H46.4Q47 22 47 22.6V36.5A15 15 0 0 1 17 36.5Z', BAND: 'M15.8 21.6Q23 17.5 31 18.1L32.7 20.6Q29 21.3 27 23.6V25.2H17.2Z', BOARD: 'M8.5 22.4L20.2 13.2L34.5 13.4L28.2 18.4Z', TASSEL: 'M11.2 22.4H12.4V27.6L12.9 28L13.5 32.6H10.2L10.8 28L11.2 27.6Z', ORBIT: 'M10.96 38.49A24 6 -16.4 1 0 48.3 26.6', STAR: 'M55.1 17.4Q55.6 21 59.3 21.65Q55.6 22.3 55.1 25.9Q54.6 22.3 50.9 21.65Q54.6 21 55.1 17.4Z' };
  const logo = (cls = '') => {
    const id = 'uwm' + (++logoN);
    return `<span class="brand-mark${cls ? ' ' + cls : ''}" aria-hidden="true"><svg viewBox="2.2 0.3 64 64" focusable="false"><mask id="${id}" maskUnits="userSpaceOnUse"><rect x="0" y="0" width="70" height="70" fill="#fff"/><path d="${LOGO.ORBIT}" fill="none" stroke="#000" stroke-width="7.4" stroke-linecap="round"/></mask><g fill="currentColor"><path mask="url(#${id})" d="${LOGO.U}"/><path d="${LOGO.BAND}"/><path d="${LOGO.BOARD}"/><path d="${LOGO.TASSEL}"/></g><g class="bl-accent"><path d="${LOGO.ORBIT}" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/><path d="${LOGO.STAR}" fill="currentColor"/></g></svg></span>`;
  };
  const wordmark = (sub = 'Etkinlik Portalı') => `<span class="brand-text"><span class="brand-word">Usta<b>world</b></span>${sub ? `<small>${sub}</small>` : ''}</span>`;
  const setHTML = (el, html) => { el.replaceChildren(fragment(html)); return el; };
  const replaceHTML = (el, html) => { el.replaceWith(fragment(html)); };
  const appendHTML = (el, html) => { el.append(fragment(html)); };
  const lower = (s) => String(s || '').toLocaleLowerCase('tr');
  /* ---------------- hashtag ve ilgi alanları ---------------- */
  // "#Eğitim" ile "#egitim" aynı sayılır (sunucu: Stats.Fold)
  const fold = (s) => lower(s).replace(/[çğıöşüâîû]/g, (c) => 'cgiosuaiu'['çğıöşüâîû'.indexOf(c)]);
  const hashtags = (t) => { const seen = new Map(); for (const m of String(t || '').matchAll(/#([\p{L}\p{N}_]{2,40})/gu)) if (!seen.has(fold(m[1]))) seen.set(fold(m[1]), lower(m[1])); return [...seen.values()]; };
  const words = (t) => fold(t).split(/[^\p{L}\p{N}_]+/u).filter((x) => x.length > 1);
  // Konular: ad ve aynı konuya sayılan etiketler
  const TOPICS = [
    ['eğitim', 'ders', 'kurs', 'atölye', 'seminer', 'sertifika'], ['spor', 'bisiklet', 'futbol', 'basketbol', 'voleybol', 'koşu', 'fitness', 'yüzme'], ['gezi', 'seyahat', 'tur', 'rota', 'keşif'],
    ['müzik', 'konser', 'jam', 'gitar', 'açıksahne', 'koro'], ['teknoloji', 'yazılım', 'kod', 'meetup', 'yapayzeka', 'robotik'], ['sanat', 'sergi', 'resim', 'tiyatro', 'sinema', 'dans'],
    ['doğa', 'kamp', 'yürüyüş', 'dağcılık', 'uludağ', 'çevre'], ['fotoğraf', 'fotoyürüyüşü', 'kamera'], ['gönüllülük', 'yardım', 'gönüllü', 'sosyalsorumluluk'], ['kariyer', 'staj', 'iş', 'girişimcilik', 'mülakat'],
    ['bilim', 'araştırma', 'proje', 'deney'], ['kitap', 'edebiyat', 'şiir', 'okuma'], ['oyun', 'espor', 'satranç'], ['yemek', 'kahve', 'mutfak']
  ].map((l) => ({ tag: l[0], keys: l.map(fold) }));
  const topicKeys = (tag) => (TOPICS.find((t) => t.keys[0] === fold(tag)) || { keys: [fold(tag)] }).keys;
  const interests = () => state.interests || [];
  const commKeys = (c) => (c ? [...(c.tags || []).map(fold), ...words(c.category)] : []);
  const eventKeys = (e) => (e ? [...words(e.category), ...hashtags(e.desc).map(fold), ...(e.communities || []).flatMap((id) => commKeys(state.communities[id]))] : []);
  const postKeys = (p) => [...hashtags(p.text).map(fold), ...commKeys(state.communities[p.community]), ...(p.event ? eventKeys(state.events.find((e) => e.id === p.event)) : [])];
  const onTopic = (keys, tags) => tags.some((t) => topicKeys(t).some((k) => keys.includes(k)));
  const forMe = (keys) => interests().length > 0 && onTopic(keys, interests());
  // Paylaşımlardaki hashtagler: [{ tag, n, likes }], çok kullanılandan aza
  function tagStats(posts) {
    const by = new Map();
    posts.forEach((p) => hashtags(p.text).forEach((t) => { const x = by.get(fold(t)) || { tag: t, n: 0, likes: 0, ts: 0 }; x.n++; x.likes += p.likes || 0; x.ts = Math.max(x.ts, p.ts); by.set(fold(t), x); }));
    return [...by.values()].sort((a, b) => b.n - a.n || b.likes - a.likes || b.ts - a.ts);
  }
  // Gündem: son 30 günde görebildiğin paylaşımlar; hiç yoksa bütün paylaşımlar
  const trends = (n = 8) => { const now = tagStats(state.posts.filter((p) => Date.now() - p.ts < 30 * 864e5)); return (now.length ? now : tagStats(state.posts)).slice(0, n); };
  const nf = new Intl.NumberFormat('tr-TR');
  const num = (n) => nf.format(n);
  const uid = (p = 'id') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function initials(name) {
    const w = String(name).replace(/[&·]/g, ' ').split(/\s+/).filter(Boolean);
    return ((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toLocaleUpperCase('tr');
  }
  function timeAgo(ts) {
    const d = Math.max(0, Date.now() - ts), m = Math.floor(d / 60000);
    if (m < 1) return 'şimdi';
    if (m < 60) return m + ' dk önce';
    const h = Math.floor(m / 60);
    if (h < 24) return h + ' saat önce';
    const g = Math.floor(h / 24);
    if (g === 1) return 'Dün';
    if (g < 7) return g + ' gün önce';
    return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(ts);
  }
  const fmt = {
    day: (ts) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric' }).format(ts),
    mon: (ts) => new Intl.DateTimeFormat('tr-TR', { month: 'short' }).format(ts).replace('.', ''),
    full: (ts) => new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }).format(ts),
    time: (ts) => new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(ts),
    short: (ts) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', weekday: 'short' }).format(ts),
    clock: (ts) => new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(ts)
  };
  function daysLeft(ts) { const d = Math.ceil((ts - Date.now()) / 86400000); return d <= 0 ? 'Bugün sona eriyor' : d + ' gün kaldı'; }

  /* ---------------- roller ---------------- */
  const ROLES = {
    uye: { label: 'Bireysel kullanıcı', short: 'Üye', desc: 'İçeriklere erişir, etkinliklere katılır, üye olduğu topluluklarla senkron kalır.' },
    moderator: { label: 'Topluluk moderatörü', short: 'Moderatör', desc: 'İçerik performansını ve etkileşimi takip eder, şikâyetleri inceler.' },
    yonetici: { label: 'Topluluk yöneticisi', short: 'Yönetici', desc: 'Kuralları uygular; üyeleri, etkinlikleri, etiketleri ve moderatörleri yönetir.' },
    marka: { label: 'Sponsor', short: 'Sponsor', desc: 'Topluluk sponsorluğunu üstlenir, toplulukların ihtiyaçlarını karşılar.' },
    akademisyen: { label: 'Akademisyen', short: 'Akademisyen', desc: 'En yetkili topluluk yöneticisi: danışmanı olduğu topluluklarda liderin tüm yetkilerine sahiptir; ayrıca lideri öğrenci numarasıyla atar, gerekirse topluluğu siler.' },
    site: { label: 'Site yöneticisi', short: 'Site yön.', desc: 'Mezun başvurularını doğrular, etiket uyarılarını inceler.' }
  };
  const MANAGED = ['doga', 'kodkahve'];
  // Akademisyen bir topluluğu silerse demo yöneticisinin listesinden de düşer
  for (let i = MANAGED.length - 1; i >= 0; i--) if (!state.communities[MANAGED[i]]) MANAGED.splice(i, 1);
  /* Gerçek hesapta (account modu) yönetilen topluluklar demo listesinden değil, hesabın kendi
     görevlerinden gelir: lider görünümünde lideri olduğu, moderatör görünümünde lideri ya da
     moderatörü olduğu topluluklar. Görev yoksa liste boştur ve yetkili ekranlar açılmaz. */
  const DEMO_MANAGED = MANAGED.slice();
  function recomputeManaged() {
    const me = state.me, comms = Object.values(state.communities);
    let ids;
    if (state.role === 'akademisyen') {
      // Akademisyen en yetkili topluluk yöneticisidir: danışmanı olduğu topluluklar (hesapta ayrıca
      // lider/moderatör görevleri) tek görünümde toplanır; lider yetkilerine ek olarak silebilir.
      const a = (state.academics || []).find((x) => x.demo) || (state.academics || [])[0];
      ids = comms.filter((c) => (a && a.communities.includes(c.id)) || (mode === 'account' && ((c.admins || []).includes(me) || (c.moderators || []).includes(me)))).map((c) => c.id);
    } else if (mode !== 'account') {
      ids = DEMO_MANAGED.filter((id) => state.communities[id]);
    } else {
      // Yönetici görünümü yalnızca lideri olduğu, moderatör görünümü yalnızca moderatörü olduğu toplulukları yönetir
      const list = state.role === 'yonetici' ? 'admins' : state.role === 'moderator' ? 'moderators' : null;
      ids = list ? comms.filter((c) => (c[list] || []).includes(me)).map((c) => c.id) : [];
    }
    MANAGED.splice(0, MANAGED.length, ...ids);
  }
  recomputeManaged();
  // Sponsorun kendi sayfası: demoda örnek sayfa, hesapta sunucudaki sayfası (gelene kadar boş yer tutucu)
  const isSponsorAccount = () => mode === 'account' && ((window.Auth && window.Auth.account && window.Auth.account()) || {}).role === 'marka';
  const brandPage = () => {
    if (mode !== 'account') return 'kuzey';
    if (state.myPage && state.pages[state.myPage]) return state.myPage;
    if (!state.pages.own) state.pages.own = { id: 'own', name: me().name, category: 'Sponsor', verified: true, followers: 0, following: false, hue: 3, scene: 'city', desc: '', city: '', closed: true };
    return 'own';
  };
  const role = () => state.role;
  // Lider yetkisi: topluluk yöneticisi ve akademisyen (akademisyen ayrıca topluluğu silebilir)
  const leads = () => state.role === 'yonetici' || state.role === 'akademisyen';
  const isManager = () => (state.role === 'moderator' || leads()) && MANAGED.length > 0;
  const isAdmin = () => leads() && MANAGED.length > 0;
  // Akademisyen (demo rolü): site yöneticisinin eklediği kayıtlardan "demo" işaretli olan, yoksa ilki
  const isAcademic = () => state.role === 'akademisyen';
  const myAcademic = () => (isAcademic() ? ((state.academics || []).find((a) => a.demo) || (state.academics || [])[0] || null) : null);
  const advises = (id) => { const a = myAcademic(); return !!(a && a.communities.includes(id) && own(state.communities, id)); };
  // Üyeler şimdilik kimseye mesaj gönderemez (rahatsız edici / siyasi içerik riskine karşı)
  const canMessage = () => true;   // üyeler arası mesajlaşma açık (madde 6)
  const isBrand = () => state.role === 'marka';
  /* Profil görünürlüğü yalnızca kişisel bilgileri (öğrenci numarası, telefon) kapsar; gönderiler ve
     paylaşımlar her zaman görünür. Herkes: herkes · Topluluklar: ortak topluluktakiler ve yetkililer ·
     Yetkililer: moderatör, topluluk yöneticisi, akademisyen ve sponsorlar. */
  const VIS_DESC = { Herkes: 'Platformdaki herkes', Topluluklar: 'Ortak topluluklarındaki üyeler ve yetkililer', Yetkililer: mode === 'account' ? 'Yalnızca üyesi olduğun toplulukların yetkilileri ve site yöneticisi' : 'Yalnızca moderatörler, topluluk yöneticileri, akademisyenler ve sponsorlar' };
  const visibilityOf = (u) => (u && u.id === state.me ? state.privacy.visibility : (u && u.visibility)) || 'Topluluklar';
  const canSeePrivate = (u) => {
    if (!u) return false;
    if (u.id === state.me) return true;
    if (mode === 'account') return !!u.open;   // sunucu yalnızca görme hakkı olana gönderir
    const v = visibilityOf(u);
    const staff = isManager() || isAcademic() || isBrand();
    if (v === 'Herkes' || staff) return true;
    if (v === 'Topluluklar') return Object.values(state.communities).some((c) => c.joined && ((c.admins || []).includes(u.id) || (c.moderators || []).includes(u.id) || (c.members || []).includes(u.id)));
    return false;
  };
  // Etkinlik katılım kapsamı: 'herkes' ya da yalnızca düzenleyen toplulukların üyeleri
  // Bildirimin hedef rolü (yoksa herkese): sponsor desteği yöneticiye, onay sonucu sponsora gider
  // Akademisyen lider yetkisi taşıdığı için yöneticiye giden bildirimleri de görür
  const myNotifs = () => state.notifications.filter((n) => (mode !== 'account' || !state.notifSettings || state.notifSettings[n.type] !== false) && (!n.for || n.for.includes(state.role) || (state.role === 'akademisyen' && n.for.includes('yonetici'))) && (!n.site || isSite()));
  const pendingPledges = (n) => (n.pledges || []).filter((p) => p.status === 'pending');
  const canApproveSupport = (n) => !!n && roleCan(n.community, 'need');
  const membersOnly = (e) => !!e && e.audience === 'uyeler';
  const canJoinEvent = (e) => !membersOnly(e) || e.communities.some((id) => state.communities[id] && state.communities[id].joined) || (isManager() && e.communities.some((id) => MANAGED.includes(id)));
  // Site yöneticisi demo rolü değil: ayrı yönetici girişiyle (#/admin) açılan oturum
  // Topluluk ayarı: üyeler toplulukta paylaşım yapabilir mi (yönetici ve moderatörler her zaman yapabilir)
  const manages = (id) => isManager() && MANAGED.includes(id);
  // Topluluktaki görevinin bu işe yetkisi var mı (sunucu: Access.Comm; site yönetiminin onayladığı yetki formundan gelir)
  const DEMO_MOD = ['announce', 'event', 'regs', 'rate', 'report', 'profile'];
  const roleCan = (id, perm) => manages(id) && (mode === 'account' ? (((state.may || {})[id]) || []).includes(perm) : leads() || DEMO_MOD.includes(perm));
  const commsFor = (perm) => MANAGED.filter((id) => roleCan(id, perm));
  // Etkinlik ekibi (yalnızca o etkinlikte): lider düzenler ve kayıtları onaylar, moderatör kayıtları onaylar
  const eventRole = (e) => (e && mode === 'account' && (state.eventMay || {})[e.id]) || '';
  const eventMan = (e, perm) => !!e && e.communities.some((id) => roleCan(id, perm));
  const eventCan = (e, perm) => eventMan(e, perm) || (perm === 'regs' && !!eventRole(e)) || (perm === 'event' && eventRole(e) === 'lead');
  const canPostIn = (c) => !!c && c.joined && (c.memberPosts !== false || manages(c.id));
  // Sunucudaki site yöneticisi hesabı (web.config "SiteAdmins"). Yalnızca ekranı açar; yetkiyi her istekte sunucu denetler.
  const siteAdmin = () => mode === 'account' && !!((window.Auth && window.Auth.account && window.Auth.account()) || {}).siteAdmin;
  // Yetkili hesap: yönetici panelini izler, ayrıca kendisine verilen yetkileri kullanır (her işlemi sunucu da denetler)
  const siteViewer = () => !siteAdmin() && mode === 'account' && !!((window.Auth && window.Auth.account && window.Auth.account()) || {}).adminTag;
  // Tagından ya da ayrıca verilen yetki (sunucu: Access.Site). Site yöneticisi hepsine sahiptir.
  const can = (perm) => siteAdmin() || (mode === 'account' && (((window.Auth && window.Auth.account && window.Auth.account()) || {}).perms || []).includes(perm));
  const roleLabel = (k) => (siteAdmin() && k === 'akademisyen' ? 'Site yöneticisi' : ROLES[k].label);
  const manageLabel = () => 'Yönetim paneli';
  const isSite = () => !!(window.Admin && window.Admin.session());

  /* ---------------- etkinlik kayıt formu ---------------- */
  // Yalnızca https bağlantılar (javascript:, data: vb. engellenir)
  const safeUrl = (u) => { try { const x = new URL(String(u || '').trim()); return x.protocol === 'https:' && x.hostname.includes('.') ? x.href : ''; } catch (e) { return ''; } };
  // Etkinlik sosyal medya paylaşımı: yalnızca bilinen platformların https bağlantıları kabul edilir
  const SOCIALS = {
    instagram: { label: 'Instagram', hosts: ['instagram.com', 'instagr.am'] },
    x: { label: 'X', hosts: ['x.com', 'twitter.com'], icon: 'xlogo' },
    tiktok: { label: 'TikTok', hosts: ['tiktok.com'] },
    youtube: { label: 'YouTube', hosts: ['youtube.com', 'youtu.be'] },
    linkedin: { label: 'LinkedIn', hosts: ['linkedin.com', 'lnkd.in'] },
    facebook: { label: 'Facebook', hosts: ['facebook.com', 'fb.com', 'fb.watch'] },
    threads: { label: 'Threads', hosts: ['threads.net', 'threads.com'] }
  };
  const SOCIAL_MAX = 4;
  // Eksik ya da http:// ile yazılan adres https'e çevrilir ("instagram.com/p/…" da kabul edilir)
  const httpsOf = (u) => { const t = String(u || '').trim(); return !t ? '' : /^https?:\/\//i.test(t) ? t.replace(/^http:/i, 'https:') : /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : 'https://' + t; };
  const SOCIAL_HELP = 'Instagram, X, TikTok, YouTube, LinkedIn, Facebook ya da Threads paylaşımının linkini yapıştır.';
  // Kabul edilmeyen link için anlaşılır uyarı
  const socialErr = (u) => {
    let x; try { x = new URL(httpsOf(u)); } catch (e) { return SOCIAL_HELP; }
    const h = x.hostname.toLowerCase();
    const p = Object.values(SOCIALS).find((q) => q.hosts.some((d) => h === d || h.endsWith('.' + d)));
    return p && x.pathname.length < 2 ? `Bu ${p.label} ana sayfası. Paylaşımın ya da hesabın kendi linkini yapıştır.` : SOCIAL_HELP;
  };
  const socialOf = (u) => {
    const s = safeUrl(httpsOf(u)); if (!s || s.length > 300) return null;
    const x = new URL(s);
    if (x.username || x.password || x.port || x.pathname.length < 2) return null;
    const h = x.hostname.toLowerCase();
    const net = Object.keys(SOCIALS).find((k) => SOCIALS[k].hosts.some((d) => h === d || h.endsWith('.' + d)));
    return net ? { net, url: s } : null;
  };
  const FORM_FIELDS = { phone: 'Telefon', studentNo: 'Öğrenci numarası', dept: 'Okul / bölüm' };
  // Etkinliği düzenleyen toplulukların moderatör ve yöneticileri yanıtları görür
  // Kontenjanı belirlenmiş etkinlikte katılım istekleri topluluk yöneticilerinin onayıyla kesinleşir
  const needsApproval = (e) => !!e && +e.capacity > 0 && e.approval !== false;
  const myRequest = (e) => ((e && e.responses) || []).find((x) => x.user === state.me) || null;
  const canSeeResponses = (e) => eventCan(e, 'regs');

  /* ---------------- etkinlik değerlendirme (puanlama + yorum) ----------------
     Etkinlik bittikten sonra katılan üyeler 1-5 yıldız verir, isteğe bağlı yorum yazar.
     Herkes ortalamayı ve yorumları görür; düzenleyen topluluk Yönetim'de aylık rapor alır. */
  const isPast = (e) => !!e && e.start < Date.now();
  const myRating = (e) => ((e && e.ratings) || []).find((x) => x.user === state.me) || null;
  function ratingStats(e) {
    const rs = (e && e.ratings) || [];
    const n = rs.length;
    const dist = [0, 0, 0, 0, 0];
    let sum = 0;
    rs.forEach((x) => { const s = Math.round(+x.stars); if (s >= 1 && s <= 5) { dist[s - 1]++; sum += s; } });
    return { n, avg: n ? sum / n : 0, dist };
  }
  const attendedEvent = (e) => { if (!e) return false; if (e.attending) return true; const r = myRequest(e); return !!(r && (r.status || 'approved') === 'approved'); };
  const canRate = (e) => isPast(e) && attendedEvent(e);

  /* ---------------- etiketler ----------------
     Topluluk lideri onayda etiket atar (kullanıcının "tags" alanı); üye ayrıca İş & staj sayfasında
     kendi ilgi alanı etiketlerini seçer (followedTags). İkisinin toplamı sınırı aşarsa site yöneticisine uyarı. */
  const tagLimit = () => state.tagLimit || 8;
  const userTags = (u) => {
    if (!u) return [];
    const ids = (u.tags || []).concat(u.id === state.me ? state.followedTags : []);
    return [...new Set(ids)].filter((id) => state.tags.some((t) => t.id === id));
  };
  const myTags = () => userTags(U(state.me));
  function checkTagLoad(userId) {
    const u = U(userId); if (!u) return;
    const n = userTags(u).length;
    const open = state.tagAlerts.find((a) => a.user === userId && a.status === 'open');
    if (open) open.count = n;
    else if (n > tagLimit()) state.tagAlerts.push({ id: uid('ta'), user: userId, count: n, ts: Date.now(), status: 'open' });
  }

  /* ---------------- topluluk silme (akademisyen) ---------------- */
  function deleteCommunity(id) {
    const c = own(state.communities, id); if (!c) return null;
    const evGone = state.events.filter((e) => e.communities.length === 1 && e.communities[0] === id).map((e) => e.id);
    state.events = state.events.filter((e) => !evGone.includes(e.id));
    state.events.forEach((e) => { e.communities = e.communities.filter((x) => x !== id); });
    const tagGone = state.tags.filter((t) => t.community === id).map((t) => t.id);
    state.tags = state.tags.filter((t) => !tagGone.includes(t.id));
    Object.values(state.users).forEach((u) => { if (Array.isArray(u.tags)) u.tags = u.tags.filter((t) => !tagGone.includes(t)); });
    state.followedTags = (state.followedTags || []).filter((t) => !tagGone.includes(t));
    (state.listings || []).forEach((l) => { l.tags = (l.tags || []).filter((t) => !tagGone.includes(t)); });
    const needGone = state.needs.filter((n) => n.community === id).map((n) => n.id);
    state.needs = state.needs.filter((n) => n.community !== id);
    const before = state.posts.length;
    state.posts = state.posts.filter((p) => p.community !== id && !(p.author && p.author.kind === 'community' && p.author.id === id) && !(p.event && evGone.includes(p.event)) && !(p.need && needGone.includes(p.need)));
    state.stories = (state.stories || []).filter((x) => x.community !== id);
    state.conversations = (state.conversations || []).filter((x) => x.community !== id);
    state.formTemplates = (state.formTemplates || []).filter((t) => t.community !== id);
    state.memberRequests = (state.memberRequests || []).filter((x) => x.community !== id);
    state.gallery = (state.gallery || []).filter((g) => g.community !== id);
    state.reports = (state.reports || []).filter((x) => x.community !== id);
    const deadLinks = ['#/topluluk/' + id, ...evGone.map((e) => '#/etkinlik/' + e)];
    state.notifications = state.notifications.filter((n) => n.community !== id && !deadLinks.includes(n.link));
    (state.feedback || []).forEach((f) => { if (f.community === id) f.community = ''; });
    const cn = state.connections || {};
    cn.incoming = (cn.incoming || []).filter((x) => !(x.kind === 'community' && x.id === id));
    cn.sent = (cn.sent || []).filter((x) => !(x.kind === 'community' && x.id === id));
    (state.academics || []).forEach((a) => { a.communities = a.communities.filter((x) => x !== id); });
    state.trainings = (state.trainings || []).filter((t) => t.community !== id);
    state.magazines = (state.magazines || []).filter((m) => m.community !== id);
    (state.projects || []).forEach((pj) => { if (pj.community === id) pj.community = ''; });
    state.promos = (state.promos || []).filter((x) => !(x.kind === 'event' && evGone.includes(x.target)) && x.community !== id);
    delete state.communities[id];
    const i = MANAGED.indexOf(id); if (i >= 0) MANAGED.splice(i, 1);
    return { name: c.name, events: evGone.length, posts: before - state.posts.length };
  }

  /* ---------------- varlıklar ---------------- */
  // Yalnızca nesnenin kendi anahtarları: "__proto__", "constructor" gibi URL değerleri prototipe ulaşmasın
  const own = (obj, id) => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(obj, id) ? obj[id] : undefined);
  const U = (id) => own(state.users, id);
  const C = (id) => own(state.communities, id);
  const P = (id) => own(state.pages, id);
  const E = (id) => state.events.find((e) => e.id === id);
  const N = (id) => state.needs.find((n) => n.id === id);
  const me = () => U(state.me);

  function entity(ref) {
    if (!ref) return null;
    if (ref.kind === 'user') { const u = U(ref.id); return u && { ...u, kind: 'user', href: ref.id === state.me ? '#/profil' : '#/kisi/' + ref.id }; }
    if (ref.kind === 'community') { const c = C(ref.id); return c && { ...c, kind: 'community', href: '#/topluluk/' + ref.id }; }
    if (ref.kind === 'page') { const p = P(ref.id); return p && { ...p, kind: 'page', href: '#/sayfa/' + ref.id }; }
    return null;
  }
  // Yalnızca tarayıcıda yeniden çizilmiş (canvas) görsel kabul edilir
  // ya da depodaki (https) dosya adresi; adres ters eğik çizgi, tırnak ve boşluk içeremez
  const safePhoto = (p) => (typeof p === 'string' && /^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s"'<>\\()]+)$/.test(p) ? p : '');
  function avatar(ent, size = 'md', extra = '') {
    if (!ent) return '';
    const sq = ent.kind && ent.kind !== 'user' ? ' sq' : '';
    const ph = safePhoto(ent.photo);
    if (ph) return `<span class="av av-${size} has-img${sq} ${extra}" aria-hidden="true"><img src="${ph}" alt=""></span>`;
    return `<span class="av av-${size} g${(ent.hue || 0) % 6}${sq} ${extra}" aria-hidden="true">${esc(initials(ent.name))}</span>`;
  }
  const verified = (on) => on ? `<span class="verified" title="Doğrulanmış">${icon('badgeCheck', 'ico-sm')}<span class="sr-only">Doğrulanmış</span></span>` : '';

  /* ---------------- ikonlar ---------------- */
  const IC = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14a6 6 0 0 1 3.5 6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    userPlus: '<circle cx="10" cy="8" r="4"/><path d="M2 21a8 8 0 0 1 16 0"/><path d="M19 8v6M16 11h6"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    message: '<path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.4A8.5 8.5 0 1 1 21 12z"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    heart: '<path d="M12 20.5s-8-4.7-8-11A4.5 4.5 0 0 1 12 6.6a4.5 4.5 0 0 1 8 2.9c0 6.3-8 11-8 11z"/>',
    comment: '<path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.4A8.5 8.5 0 1 1 21 12z"/>',
    share: '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M12 3v12M7 8l5-5 5 5"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-2.6 3.4M6.6 6.6A17 17 0 0 0 2.5 12s3.5 7 9.5 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    eye: '<path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    lock: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>',
    chevronLeft: '<path d="m15 18-6-6 6-6"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    send: '<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4z"/>',
    clip: '<path d="m21 11.5-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/>',
    megaphone: '<path d="M3 10v4h4l8 5V5L7 10z"/><path d="M18.5 9a4 4 0 0 1 0 6"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v9h14v-9"/><path d="M12 8S10.5 3 8 3a2.5 2.5 0 0 0 0 5M12 8s1.5-5 4-5a2.5 2.5 0 0 1 0 5"/>',
    star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    volume: '<path d="M4 9.5v5h4l5 4v-13l-5 4z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>',
    volumeOff: '<path d="M4 9.5v5h4l5 4v-13l-5 4z"/><path d="m17 9.5 5 5M22 9.5l-5 5"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.7c0 1.7-2.4 2.3-2.4 3.8"/><path d="M12 17h.01"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    logout: '<path d="M15 4h4v16h-4M10 17l5-5-5-5M15 12H3"/>',
    video: '<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 10.5 6-3.5v10l-6-3.5z"/>',
    filter: '<path d="M3 5h18l-7 8.5V20l-4-2v-4.5z"/>',
    badgeCheck: '<path d="M12 2.5l2.6 1.9 3.2-.1 1 3.1 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3.1-3.2-.1L12 22.3l-2.6-1.9-3.2.1-1-3.1-2.6-1.9 1-3.1-1-3.1 2.6-1.9 1-3.1 3.2.1z" fill="currentColor" stroke="none"/><path d="m8.5 12.3 2.3 2.3 4.7-4.8" stroke="#fff"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    file: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    hash: '<path d="M5 9h15M4 15h15M10 3 8 21M16 3l-2 18"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M14.5 8.5l2 2"/>',
    devices: '<rect x="2" y="4" width="14" height="10" rx="2"/><path d="M6 18h6"/><rect x="17" y="8" width="5" height="12" rx="1.5"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    crown: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
    sparkle: '<path d="M12 3c.6 4.5 2.5 6.4 7 7-4.5.6-6.4 2.5-7 7-.6-4.5-2.5-6.4-7-7 4.5-.6 6.4-2.5 7-7z"/>',
    building: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3"/>',
    school: '<path d="M22 9 12 4 2 9l10 5 10-5z"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6"/>',
    // sosyal medya (sade çizgi ikonları)
    instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>',
    xlogo: '<path d="M4 4h4.5L20 20h-4.5z"/><path d="M20 4l-6.6 7.2M4 20l6.6-7.2"/>',
    tiktok: '<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.5 2.8 2.3 4.5 5 4.8"/>',
    youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="m10 9 5 3-5 3z"/>',
    linkedin: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10.5V17M8 7.5h.01M12 17v-6.5M12 13.5a2.5 2.5 0 0 1 5 0V17"/>',
    facebook: '<circle cx="12" cy="12" r="9"/><path d="M15 8h-1.5A2.5 2.5 0 0 0 11 10.5V21M8.5 13H15"/>',
    threads: '<path d="M16.5 11.5c-.4-2.6-2-4-4.4-4-2.8 0-4.6 2-4.6 4.5s1.8 4.5 4.6 4.5c2 0 3.4-1 3.4-2.6 0-1.8-1.7-2.6-3.6-2.4-1.5.2-2.4 1-2.4 2"/><circle cx="12" cy="12" r="9"/>'
  };
  function icon(name, cls = '') { return `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[name] || ''}</svg>`; }

  /* ---------------- illüstrasyonlar ---------------- */
  let sid = 0;
  function sceneSVG(name) {
    const id = 'sc' + (++sid);
    const lg = (n, a, b, vert = true) => `<linearGradient id="${id}${n}" ${n === 'a' ? 'gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="300"' : `x1="0" y1="0" x2="${vert ? 0 : 1}" y2="${vert ? 1 : 0}"`}><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
    const u = (n) => `url(#${id}${n})`;
    let d = '', b = '';
    switch (name) {
      case 'mountain':
        d = lg('a', '#2c3f8f', '#f4a36c') + lg('b', '#24305c', '#121a33');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><circle cx="292" cy="118" r="34" fill="#ffd9a0"/><path d="M-1200 262H-100L0 230 90 120l50 55 70-95 110 130 80-60 120 100H1600V300H-1200z" fill="#3b4a86" opacity=".85"/><path d="m210 80 24 32-13-5-11 12-8-14-13 7z" fill="#fff" opacity=".9"/><path d="M-1200 300V262H-80L0 250l70-60 60 45 90-90 80 80 50-30 50 40 100 27H1600V300z" fill="${u('b')}"/><rect x="-1200" y="299" width="2800" height="1300" fill="#121a33"/>`; break;
      case 'camp':
        d = lg('a', '#0b1230', '#2a2f6b') + lg('b', '#f5be4f', '#f46799');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/>${[[40, 40], [90, 70], [150, 30], [220, 60], [300, 35], [350, 80], [260, 100], [120, 110], [30, 120], [-60, 50], [-130, 95], [-210, 40], [450, 45], [520, 100], [600, 60]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#fff" opacity=".8"/>`).join('')}<circle cx="330" cy="60" r="18" fill="#f4f7fc" opacity=".9"/><path d="M-1200 228H0L80 170l60 30 70-50 90 60 100-40 120 45H1600V300H-1200z" fill="#182457"/><rect x="-1200" y="250" width="2800" height="1300" fill="#0d1636"/><path d="M110 250 170 160l60 90z" fill="#40cddc"/><path d="m170 160 0 90-14 0z" fill="#2a9fb0"/><path d="M160 250 170 214l10 36z" fill="#0d1636"/><path d="M270 250c-8-18 2-26 10-38 4 12 18 20 8 38z" fill="${u('b')}"/><path d="M256 252h44" stroke="#7a4a2a" stroke-width="5" stroke-linecap="round"/><circle cx="279" cy="232" r="40" fill="#f5be4f" opacity=".12"/>`; break;
      case 'forest':
        d = lg('a', '#123d3a', '#47c391') + lg('b', '#0f2a2a', '#0b1d1f');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><circle cx="90" cy="80" r="28" fill="#e8fff4" opacity=".7"/>${[30, 80, 130, 190, 240, 300, 350].map((x, i) => `<path d="M${x} ${300 - (i % 2 ? 40 : 10)} ${x + 30} ${110 + (i % 3) * 25} ${x + 60} ${300 - (i % 2 ? 40 : 10)}z" fill="#1f6b55" opacity=".9"/>`).join('')}<path d="M0 300V240c80-20 160 10 240-10s120 0 160 10v60z" fill="${u('b')}"/><rect x="-1200" y="240" width="1200" height="1300" fill="#0e2727"/><rect x="400" y="240" width="1200" height="1300" fill="#0e2727"/><rect x="-1200" y="299" width="2800" height="1300" fill="#0b1d1f"/>${[10, 110, 210, 320].map((x) => `<path d="M${x} 300 ${x + 40} 150 ${x + 80} 300z" fill="#0d3b31"/>`).join('')}`; break;
      case 'sea':
        d = lg('a', '#f46799', '#f5be4f') + lg('b', '#2b4ea8', '#14204a');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><circle cx="200" cy="170" r="54" fill="#ffe3b0"/><rect x="-1200" y="170" width="2800" height="130" fill="${u('b')}"/><rect x="-1200" y="299" width="2800" height="1300" fill="#14204a"/>${[190, 210, 232, 256].map((y, i) => `<path d="M${120 - i * 20} ${y}h${160 + i * 40}" stroke="#ffd9a0" stroke-width="3" stroke-linecap="round" opacity="${0.7 - i * 0.15}"/>`).join('')}<path d="M300 168l20-30 4 30z" fill="#14204a"/><path d="M296 170h36l-6 8h-26z" fill="#14204a"/>`; break;
      case 'coffee':
        d = lg('a', '#3a2418', '#8a5a3c') + lg('b', '#f4f7fc', '#cfd8e6');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><circle cx="320" cy="60" r="70" fill="#f5be4f" opacity=".15"/><ellipse cx="200" cy="248" rx="120" ry="18" fill="#000" opacity=".25"/><ellipse cx="200" cy="232" rx="100" ry="20" fill="${u('b')}"/><path d="M130 130h140l-12 92a20 20 0 0 1-20 18h-76a20 20 0 0 1-20-18z" fill="${u('b')}"/><path d="M270 150c40 0 40 50 0 50" fill="none" stroke="#e1e7f0" stroke-width="12"/><ellipse cx="200" cy="132" rx="70" ry="12" fill="#5a3522"/><path d="M175 110c-10-14 10-22 0-38M205 108c-10-14 10-22 0-38M235 110c-10-14 10-22 0-38" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" opacity=".5"/>`; break;
      case 'code':
        d = lg('a', '#111a33', '#1f2a52');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><rect x="70" y="50" width="260" height="170" rx="12" fill="#0b1124" stroke="#2c3a66" stroke-width="3"/><circle cx="92" cy="70" r="5" fill="#f46799"/><circle cx="108" cy="70" r="5" fill="#f5be4f"/><circle cx="124" cy="70" r="5" fill="#47c391"/>${[[90, 96, 60, '#9970f5'], [158, 96, 90, '#40cddc'], [110, 118, 120, '#437ef5'], [110, 140, 70, '#47c391'], [188, 140, 80, '#f5be4f'], [110, 162, 140, '#40cddc'], [90, 184, 50, '#9970f5']].map(([x, y, w, c]) => `<rect x="${x}" y="${y}" width="${w}" height="9" rx="4.5" fill="${c}" opacity=".9"/>`).join('')}<path d="M40 232h320l-24 26H64z" fill="#2c3a66"/>`; break;
      case 'music':
        d = lg('a', '#1b0f3a', '#4b2a8a') + lg('b', '#f46799', '#9970f5');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><path d="M80 0 140 260H20zM320 0 380 260H260z" fill="#fff" opacity=".07"/><path d="M200 0 250 260H150z" fill="#40cddc" opacity=".12"/>${Array.from({ length: 13 }, (_, i) => { const h = [40, 70, 110, 80, 140, 100, 160, 120, 90, 130, 70, 50, 30][i]; return `<rect x="${62 + i * 22}" y="${230 - h}" width="12" height="${h}" rx="6" fill="${u('b')}"/>`; }).join('')}<rect x="-1200" y="240" width="2800" height="1360" fill="#120a28"/>`; break;
      case 'bike':
        d = lg('a', '#40cddc', '#437ef5');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><circle cx="320" cy="70" r="30" fill="#fff" opacity=".85"/><path d="M0 230c100-30 300-30 400 0v70H0z" fill="#1f2a52"/><rect x="-1200" y="230" width="1200" height="1370" fill="#1f2a52"/><rect x="400" y="230" width="1200" height="1370" fill="#1f2a52"/><rect x="-1200" y="299" width="2800" height="1300" fill="#1f2a52"/><path d="M-1200 262h2800" stroke="#f5be4f" stroke-width="4" stroke-dasharray="18 14"/><g fill="none" stroke="#0d1220" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><circle cx="140" cy="190" r="40"/><circle cx="270" cy="190" r="40"/><path d="M140 190 185 125h65l20 65M185 125l35 65 50-65M178 110h22M250 125l-6-18h20"/></g>`; break;
      case 'photo':
        d = lg('a', '#9970f5', '#f46799');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><rect x="100" y="90" width="200" height="140" rx="22" fill="#0d1220"/><rect x="150" y="72" width="70" height="30" rx="8" fill="#0d1220"/><circle cx="200" cy="160" r="46" fill="#1f2a52"/><circle cx="200" cy="160" r="30" fill="#40cddc"/><circle cx="188" cy="148" r="9" fill="#fff" opacity=".8"/><circle cx="270" cy="112" r="7" fill="#f5be4f"/>`; break;
      case 'city':
        d = lg('a', '#f5be4f', '#f46799');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/><circle cx="110" cy="110" r="40" fill="#fff4dd" opacity=".8"/>${[[20, 150, 50], [75, 120, 40], [120, 170, 60], [185, 100, 45], [235, 140, 55], [295, 90, 40], [340, 160, 60]].map(([x, y, w]) => `<rect x="${x}" y="${y}" width="${w}" height="${300 - y}" fill="#2a1f45"/>${Array.from({ length: Math.floor((300 - y) / 26) }, (_, r) => `<rect x="${x + 10}" y="${y + 14 + r * 26}" width="${w - 20}" height="8" fill="#f5be4f" opacity=".35"/>`).join('')}`).join('')}<path d="M185 100l22-30 23 30z" fill="#2a1f45"/><rect x="-1200" y="288" width="2800" height="1312" fill="#2a1f45"/>`; break;
      case 'volunteer':
        d = lg('a', '#47c391', '#40cddc');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/>${[[110, '#437ef5'], [170, '#9970f5'], [230, '#f46799'], [290, '#f5be4f']].map(([x, c]) => `<circle cx="${x}" cy="150" r="22" fill="#0d1220"/><path d="M${x - 34} 260a34 46 0 0 1 68 0z" fill="${c}"/>`).join('')}<path d="M200 70c-12-22-46-10-34 16l34 30 34-30c12-26-22-38-34-16z" fill="#f46799" stroke="#fff" stroke-width="4"/>`; break;
      default:
        d = lg('a', '#437ef5', '#9970f5');
        b = `<rect x="-1200" y="-1200" width="2800" height="2700" fill="${u('a')}"/>`;
    }
    return `<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false"><defs>${d}</defs>${b}</svg>`;
  }
  const SCENE_ALT = { mountain: 'Dağ manzarası', camp: 'Gece kamp alanı', forest: 'Orman', sea: 'Gün batımında deniz', coffee: 'Kahve fincanı', code: 'Kod editörü', music: 'Konser sahnesi', bike: 'Bisiklet', photo: 'Fotoğraf makinesi', city: 'Şehir silueti', volunteer: 'Gönüllüler' };
  function media(m, cls = '') {
    if (m && m.src) {
      return m.video
        ? `<div class="scene ${cls}"><video src="${m.src}" muted playsinline preload="metadata" aria-label="${esc(m.alt || 'Video')}"></video></div>`
        : `<div class="scene ${cls}"><img src="${m.src}" alt="${esc(m.alt || 'Yüklenen görsel')}" loading="lazy"></div>`;
    }
    const s = (m && m.scene) || 'default';
    return `<div class="scene ${cls}" role="img" aria-label="${esc((m && m.alt) || SCENE_ALT[s] || 'Görsel')}">${sceneSVG(s)}</div>`;
  }

  /* ---------------- kulüp başvuruları ----------------
     Kayıtta seçilen kulübe yapılan başvurular, iki çalışma alanının (hesap ve demo yönetici) ortak
     gördüğü ayrı bir anahtarda tutulur. Gerçek sistemde bu liste sunucuda, ilgili kulübün yöneticisine gider. */
  function readApps() {
    try { const v = JSON.parse(localStorage.getItem(KEYS.apps)); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function writeApps(list) {
    try { localStorage.setItem(KEYS.apps, JSON.stringify(list.slice(-100))); } catch (e) { /* depolama kapalı */ }
  }
  function syncApps() {
    const list = readApps();
    let changed = false;
    if (isSite()) {   // site yöneticisine mezun başvuruları ve etiket uyarıları
      state.notifiedApps = state.notifiedApps || [];
      list.filter((a) => a.status === 'review' && !state.notifiedApps.includes('r-' + a.id)).forEach((a) => {
        state.notifiedApps.push('r-' + a.id);
        state.notifications.unshift({ id: 'nt-r-' + a.id, type: 'request', text: `<b>${esc(a.name)}</b> mezun olarak katılmak istiyor; doğrulaman bekleniyor`, ts: a.ts, read: false, link: '#/site' });
        changed = true;
      });
      (state.feedback || []).filter((f) => f.status === 'open' && !f.notified).forEach((f) => {
        f.notified = true;
        state.notifications.unshift({ id: 'nt-fb-' + f.id, type: 'request', text: `<b>${esc(U(f.from)?.name || 'Bir topluluk yetkilisi')}</b> geri bildirim gönderdi: ${esc(f.subject)}`, ts: f.ts, read: false, link: '#/site?tab=geri', site: true });
        changed = true;
      });
      state.tagAlerts.filter((a) => a.status === 'open' && !a.notified && U(a.user)).forEach((a) => {
        a.notified = true;
        state.notifications.unshift({ id: 'nt-' + a.id, type: 'request', text: `<b>${esc(U(a.user).name)}</b> hesabında ${a.count} etiket birikti (sınır ${tagLimit()})`, ts: a.ts, read: false, link: '#/site?tab=etiket' });
        changed = true;
      });
    }
    if (isAdmin()) {   // yöneticiye yeni başvuruların bildirimi
      state.notifiedApps = state.notifiedApps || [];
      list.filter((a) => a.status === 'pending' && !state.notifiedApps.includes(a.id) && state.communities[a.club]).forEach((a) => {
        state.notifiedApps.push(a.id);
        state.notifications.unshift({ id: 'nt-' + a.id, type: 'request', text: `<b>${esc(a.name)}</b>, <b>${esc(state.communities[a.club].name)}</b> için üyelik başvurusu yaptı`, ts: a.ts, read: false, link: '#/yonetim?tab=uyelik', community: a.club });
        changed = true;
      });
    }
    if (mode === 'account') {   // başvuru sahibine sonucun bildirimi
      let acc = null; try { acc = JSON.parse(localStorage.getItem(KEYS.auth)).account; } catch (e) { /* yok */ }
      const app = acc && acc.appId && list.find((a) => a.id === acc.appId);
      const c = app && state.communities[app.club];
      if (app && !app.club && app.grad && (app.status === 'approved' || app.status === 'rejected') && state.appResult !== app.status) {
        state.appResult = app.status;
        if (me()) me().gradVerified = app.status === 'approved';
        state.notifications.unshift({ id: 'nt-res-' + app.id, type: 'request', text: app.status === 'approved' ? 'Mezun üyeliğin doğrulandı. Kulüplere göz atıp istediğine başvurabilirsin.' : 'Mezun üyelik başvurun bu kez doğrulanamadı.', ts: app.decided || Date.now(), read: false, link: '#/topluluklar' });
        changed = true;
      }
      if (c && (app.status === 'approved' || app.status === 'rejected') && state.appResult !== app.status) {
        state.appResult = app.status;
        c.requested = false;
        if (app.status === 'approved') { c.joined = true; c.members++; if (me()) { if (app.grad) me().gradVerified = true; me().tags = (app.tags || []).filter((id) => state.tags.some((t) => t.id === id)); checkTagLoad(state.me); } }
        state.notifications.unshift({ id: 'nt-res-' + app.id, type: 'request', text: app.status === 'approved' ? `<b>${esc(c.name)}</b> üyeliğin onaylandı. Kulübe hoş geldin!` : `<b>${esc(c.name)}</b> üyelik başvurun bu kez onaylanmadı.`, ts: app.decided || Date.now(), read: false, link: '#/topluluk/' + c.id, community: c.id });
        changed = true;
      }
    }
    if (changed) save();
  }
  const sync = () => { recomputeManaged(); return syncApps(); };
  /* Görünüm geçişi: demo modunda tüm roller denenebilir. Gerçek hesapta yalnızca hesabın sahip
     olduğu görünümler listelenir: herkes “Bireysel kullanıcı”; @uludag.edu.tr personeli
     “Akademisyen”; lideri olduğu topluluk varsa “Topluluk yöneticisi”; moderatörlüğü varsa
     “Topluluk moderatörü”. Böylece tek hesapla kişisel sayfa ve yetkili ekranlar karışmaz. */
  function allowedRoles() {
    const all = Object.keys(ROLES).filter((k) => k !== 'site');
    if (mode !== 'account') return all;
    const acc = (window.Auth && window.Auth.account && window.Auth.account()) || {};
    if (acc.role === 'marka') return ['marka'];   // sponsor hesabı yalnızca sayfası adına çalışır
    const me = state.me, comms = Object.values(state.communities);
    const set = new Set(['uye']);
    // Akademisyende iki seçenek: kişisel hesap ve yönettiği topluluklar (lider/moderatör görevleri de buraya katılır)
    if (acc.siteAdmin || acc.role === 'akademisyen' || acc.eduKind === 'personel') set.add('akademisyen');
    else {
      if (comms.some((c) => (c.admins || []).includes(me))) set.add('yonetici');
      if (comms.some((c) => (c.moderators || []).includes(me))) set.add('moderator');
    }
    return all.filter((k) => set.has(k));
  }

  /* ---------------- dışa aktar ---------------- */
  /* ---------------- reklam & öne çıkarma ---------------- */
  const PROMO_PACKS = [{ days: 3, price: 149 }, { days: 7, price: 299 }, { days: 14, price: 499 }];
  const liveAds = () => (state.ads || []).filter((a) => a.status === 'live' && (!a.until || a.until > Date.now()) && state.pages[a.page] && !state.pages[a.page].closed);
  const promoOf = (kind, id) => (state.promos || []).find((x) => x.kind === kind && x.target === id && x.status === 'live' && x.until > Date.now()) || null;
  const promoPending = (kind, id) => (state.promos || []).find((x) => x.kind === kind && x.target === id && x.status === 'review') || null;

  /* ---------------- eğitimler ---------------- */
  const instructorOf = (t) => !t || !t.instructor ? null : t.instructor.kind === 'academic' ? (() => { const a = (state.academics || []).find((x) => x.id === t.instructor.id); return a ? { kind: 'academic', name: a.title + ' ' + a.name, sub: a.dept || 'Akademisyen', a } : null; })() : (() => { const pg = state.pages[t.instructor.id]; return pg ? { kind: 'page', name: pg.name, sub: pg.category, pg } : null; })();
  const isInstructor = (t) => !!t && !!t.instructor && ((t.instructor.kind === 'academic' && isAcademic() && (myAcademic() || {}).id === t.instructor.id) || (t.instructor.kind === 'page' && isBrand() && t.instructor.id === brandPage()));
  const canCreateTraining = () => commsFor('learn').length > 0 || isAcademic() || isBrand();

  /* ---------------- sertifikalar (bu site üzerinden kazanılan) ---------------- */
  // Geçmiş etkinliğe katılım ve tamamlanan eğitim, dijital PDF sertifika olarak profilde görünür
  function certsOf(uid) {
    const now = Date.now();
    const far = mode === 'account' && uid !== state.me ? (state.users[uid] || {}) : null;   // başkasının katılımları profil isteğiyle gelir
    const out = [];
    state.events.filter((e) => e.start < now).forEach((e) => {
      const ok = far ? (far.events || []).includes(e.id) : uid === state.me ? attendedEvent(e) : (e.responses || []).some((r) => r.user === uid && (r.status || 'approved') === 'approved') || (e.ratings || []).some((r) => r.user === uid);
      if (ok) out.push({ id: 'ev-' + e.id, kind: 'event', title: e.title, by: e.communities.map((id) => (state.communities[id] || {}).name).filter(Boolean).join(' + '), ts: e.start, ref: e.id });
    });
    (state.trainings || []).filter((t) => t.status === 'published' && t.start < now && (far ? (far.trainings || []).includes(t.id) : (t.enrolled || []).includes(uid))).forEach((t) => {
      const ins = instructorOf(t);
      out.push({ id: 'tr-' + t.id, kind: 'training', title: t.title, by: ins ? ins.name : '', hours: t.hours, ts: t.start, ref: t.id });
    });
    return out.sort((a, b) => b.ts - a.ts);
  }
  // Doğrulama kodu: kişi + sertifika kimliğinden türetilen kısa kod (sunucu gelince imzalı doğrulamaya geçer)
  const certCode = (uid, cid) => { let h = 2166136261; for (const ch of uid + '|' + cid) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return 'BGL-' + (h >>> 0).toString(36).toUpperCase().padStart(7, '0'); };

  /* ---------------- sponsor puanları ---------------- */
  function sponsorScore(pageId) {
    const rs = state.needs.flatMap((n) => (n.pledges || []).filter((p) => p.page === pageId && p.rating).map((p) => ({ ...p.rating, community: n.community, need: n.title })));
    return { n: rs.length, avg: rs.length ? rs.reduce((t, r) => t + (+r.stars || 0), 0) / rs.length : 0, list: rs.sort((a, b) => b.ts - a.ts) };
  }

  window.Core = {
    state, save, reset, mode, KEYS, buildWorkspace, allowedRoles, logo, wordmark, VIS_DESC, visibilityOf, canSeePrivate, $, $$, esc, setHTML, replaceHTML, appendHTML, lower, num, uid, initials, timeAgo, fmt, daysLeft,
    ROLES, MANAGED, get BRAND_PAGE() { return brandPage(); }, isSponsorAccount, role, isManager, isAdmin, isBrand, isSite, siteAdmin, siteViewer, can, roleCan, commsFor, eventCan, eventMan, eventRole, fold, hashtags, TOPICS, interests, commKeys, eventKeys, postKeys, onTopic, forMe, tagStats, trends, words, roleLabel, manageLabel, isAcademic, myAcademic, advises, deleteCommunity, canMessage, manages, canPostIn, safeUrl, PROMO_PACKS, liveAds, promoOf, promoPending, instructorOf, isInstructor, canCreateTraining, certsOf, certCode, sponsorScore, SOCIALS, SOCIAL_MAX, socialOf, socialErr, FORM_FIELDS, canSeeResponses, needsApproval, myRequest, membersOnly, canJoinEvent, myNotifs, pendingPledges, canApproveSupport, isPast, myRating, ratingStats, attendedEvent, canRate, tagLimit, userTags, myTags, checkTagLoad, sync,
    U, C, P, E, N, me, entity, avatar, safePhoto, verified, icon, sceneSVG, media, readApps, writeApps
  };
  syncApps();
})();
