/* Ustaworld · sunucu eşitlemesi (yalnızca hesapla giriş yapılmışken)
   Kullanıcının oluşturduğu her şey sunucudadır: gönderi, beğeni, üyelik, etkinlik, kayıt, takip, mesaj, bildirim,
   sponsor ihtiyacı ve destek, ilan, reklam, eğitim, proje, e-dergi, etiket, şikâyet, geri bildirim, belge, ayarlar.
   Hesap modunda sayılar yalnızca gerçek kullanıcılardan gelir (örnek üye / katılımcı sayıları eklenmez).
   Örnek (demo) topluluk, etkinlik ve gönderiler temel katalog olarak tarayıcıda kalır; sunucudaki gerçek
   veriler bu kataloğun üstüne eklenir. Demo modunda hiçbir şey sunucuya gitmez. */
(function () {
  'use strict';
  const K = window.Core;
  const { state } = K;
  const API = 'api/data.ashx';
  const active = () => K.mode === 'account' && !!(window.Auth && window.Auth.session());
  // Sunucunun tanıdığı katalog (server/App_Code/Social.cs ile aynı). Tarayıcıda sonradan oluşturulanlar yerelde kalır.
  const COMMUNITIES = ['doga', 'kodkahve', 'bisiklet', 'muzik', 'foto', 'gonullu'];
  const EVENTS = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'];
  const onCommunity = (id) => active() && COMMUNITIES.includes(id);
  const SRV_EV = /^v\d+$/;                      // sitede oluşturulup sunucuda saklanan etkinlik
  const onEvent = (id) => active() && (EVENTS.includes(id) || SRV_EV.test(id));

  async function call(op, body) {
    const opt = body === undefined
      ? { method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } }
      : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Ustaworld': '1' }, body: JSON.stringify(body) };
    let r;
    try { r = await fetch(API + '?op=' + encodeURIComponent(op), opt); }
    catch (e) { return { ok: false, status: 0, error: 'Sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene.' }; }
    let j = null;
    try { j = await r.json(); } catch (e) { /* JSON değil */ }
    if (!j || typeof j !== 'object') j = { ok: false, error: 'Sunucudan beklenmeyen bir yanıt geldi.' };
    if (typeof j.status === 'string') j.state = j.status;     // sunucunun kendi "status" alanı (üyelik durumu) HTTP koduyla ezilmesin
    j.status = r.status;
    if (r.status === 401) { window.Auth.logout(true); }   // oturum sunucuda bitmiş: girişe dön
    return j;
  }

  let myId = 0;
  const isServerPost = (p) => !!p && typeof p.id === 'string' && p.id.startsWith('s');
  const serverId = (p) => +String(p.id).slice(1);

  // Sunucudaki kişiyi uygulamanın kullanıcı listesine ekle (kendisi ise state.me)
  function personKey(p) {
    if (!p || !p.id) return null;
    if (p.id === myId) return state.me;
    const id = 'x' + p.id;
    const u = state.users[id] || (state.users[id] = { id, hue: p.id % 6, bio: '', tags: [] });
    if (p.name !== undefined) Object.assign(u, { name: p.name, handle: p.username, city: p.city || '', dept: p.dept || '' });
    if (p.photo !== undefined) u.photo = K.safePhoto(p.photo);
    if (p.followers !== undefined) { u.followersN = p.followers; u.followingN = p.following; }
    if (p.studentNo !== undefined) u.studentNo = p.studentNo;
    if (p.grad !== undefined) { u.grad = !!p.grad; u.gradYear = p.gradYear || ''; }
    return id;
  }
  // Kimliği bilinen ama kartı gelmemiş kişi (hesabı silinmiş olabilir)
  function userKey(uid) {
    if (!uid) return '';
    if (uid === myId) return state.me;
    const id = 'x' + uid;
    if (!state.users[id]) state.users[id] = { id, hue: uid % 6, bio: '', tags: [], name: 'Üye', handle: '', city: '', dept: '' };
    return id;
  }
  const authorKey = (sp) => personKey({ id: sp.userId, name: sp.name, username: sp.username, city: sp.city, dept: sp.dept });
  function toPost(sp, prev) {
    const who = authorKey(sp);
    const pg = sp.kind === 'page' ? Object.values(state.pages).find((x) => x.owner === who) : null;
    return {
      id: 's' + sp.id, srv: true, mine: who === state.me, author: pg ? { kind: 'page', id: pg.id } : { kind: 'user', id: who }, community: sp.community && sp.community !== '*' ? sp.community : null, all: sp.community === '*', ts: sp.ts,
      visibility: sp.visibility, type: ['announcement', 'event', 'sponsor'].includes(sp.kind) ? sp.kind : 'post', event: sp.kind === 'event' ? sp.event || undefined : undefined, need: sp.kind === 'sponsor' ? sp.event : undefined, text: sp.text, media: (sp.media || []).filter((m) => /^https:\/\/[^\s"'<>]+$/.test(m.src)).map((m) => ({ src: m.src, key: m.key, alt: 'Gönderi fotoğrafı' })), location: sp.location || '', feeling: sp.feeling || '',
      likes: sp.likes, liked: !!sp.liked, saved: (state.srvSaved || []).includes('s' + sp.id), shares: (prev && prev.shares) || 0, comments: [], edited: !!sp.edited
    };
  }
  function toEvent(s, prev) {
    const comms = (s.communities || []).filter((id) => K.C(id));
    const c = K.C(comms[0]); if (!c) return null;
    const link = K.safeUrl(s.link);
    return {
      id: s.id, srv: true, mine: !!s.mine, title: s.title, communities: comms, start: s.start, cover: '', coverSrc: /^https:\/\/[^\s"'<>]+$/.test(s.cover) ? s.cover : '',
      location: s.location || (/maps|goo\.gl|yandex/.test(link) ? 'Haritadaki konum' : 'Çevrimiçi'), rawLocation: s.location || '', locLink: link, category: c.category, scene: c.scene,
      desc: s.desc || 'Ayrıntılar yakında.', rawDesc: s.desc || '', capacity: s.capacity || 0, audience: s.membersOnly ? 'uyeler' : 'herkes',
      form: s.form && Array.isArray(s.form.questions) && Array.isArray(s.form.fields) ? s.form : null, formLink: '', responses: [], going: 0, attending: false, interested: false, sponsors: [],
      social: (s.social || []).map((x) => { const ok = K.socialOf(x.url); return ok && { id: x.id, net: ok.net, url: ok.url, by: x.by === myId ? state.me : '', ts: x.ts }; }).filter(Boolean),
      ratings: (prev && prev.ratings) || []
    };
  }
  function applyEvents(list) {
    const prev = new Map(state.events.filter((e) => SRV_EV.test(e.id)).map((e) => [e.id, e]));
    // Etkinlikler sunucuya taşınmadan önce bu tarayıcıda oluşturulanlar: başka kimse göremez, gönderileriyle birlikte kaldırılır
    const stale = state.events.filter((e) => !SRV_EV.test(e.id) && !EVENTS.includes(e.id) && e.communities.every((c) => COMMUNITIES.includes(c))).map((e) => e.id);
    if (stale.length) state.posts = state.posts.filter((p) => !stale.includes(p.event));
    state.events = state.events.filter((e) => !SRV_EV.test(e.id) && !stale.includes(e.id)).concat((list || []).map((s) => toEvent(s, prev.get(s.id))).filter(Boolean));
  }
  // Topluluk sayfasında sabitlenen duyuru: topluluğa ya da tüm topluluklara yapılan en yeni duyuru
  const pinned0 = {};
  function repin() {
    COMMUNITIES.forEach((id) => {
      const c = K.C(id); if (!c) return;
      if (!(id in pinned0)) pinned0[id] = c.pinnedSrv ? '' : c.pinned || '';
      const a = state.posts.filter((p) => p.srv && p.type === 'announcement' && p.text && (p.all || p.community === id)).sort((x, y) => y.ts - x.ts)[0];
      c.pinned = a ? a.text.slice(0, 160) : pinned0[id];
      c.pinnedSrv = !!a;
    });
  }
  function putPost(sp) {
    const i = state.posts.findIndex((p) => p.id === 's' + sp.id);
    const np = toPost(sp, i >= 0 ? state.posts[i] : null);
    if (i >= 0) state.posts[i] = np; else state.posts.unshift(np);
    repin();
    return np;
  }

  function applyMembership(id, status, count) {
    const c = K.C(id); if (!c) return;
    c.members = count || 0;
    c.joined = status === 'member';
    c.requested = status === 'pending';
  }
  const REG = { going: 'approved', pending: 'pending', rejected: 'rejected' };
  const regOf = (uid, key, g) => ({ id: 'sr' + uid, srv: true, uid, user: key, ts: g.ts || Date.now(), status: REG[g.status], a: g.answers || {} });
  // Kendi kaydı: yöneticiye tüm liste gelmediyse e.responses yalnızca kendi isteğini taşır
  function applyRsvp(id, r) {
    const e = K.E(id); if (!e) return;
    e.going = r.going || 0;
    e.attending = r.mine === 'going';
    e.interested = r.mine === 'interested';
    e.responses = (e.responses || []).filter((x) => x.srv && x.user !== state.me);
    if (REG[r.mine]) e.responses.push(regOf(myId, state.me, { status: r.mine, answers: r.answers, ts: (K.myRequest(e) || {}).ts }));
  }
  function applyTeams(d) {
    const teams = d.teams || {};
    const roster = (d.manage && d.manage.rosters) || {};
    COMMUNITIES.forEach((id) => {
      const c = K.C(id); if (!c) return;
      const t = teams[id] || [];
      c.admins = t.filter((x) => x.role === 'leader').map(personKey);
      c.moderators = c.admins.concat(t.filter((x) => x.role === 'moderator').map(personKey));
      if (roster[id]) c.roster = roster[id].map(personKey); else delete c.roster;
    });
    // Danışman akademisyen: hesabın akademisyen kaydına sunucudaki danışmanlıklar yazılır
    const a = (state.academics || []).find((x) => x.demo);
    if (a && K.mode === 'account') a.communities = (d.advises || []).slice();
    state.may = d.may || {};
    state.eventMay = d.eventMay || {};
    state.eventStaff = {};
    Object.keys(d.eventStaff || {}).forEach((ev) => { state.eventStaff[ev] = d.eventStaff[ev].map((p) => ({ user: personKey(p), role: p.role })); });
    const m = d.manage || { requests: [], regs: {} };
    state.memberRequests = (m.requests || []).map((q) => ({ srv: true, uid: q.user.id, user: personKey(q.user), community: q.community, ts: q.ts, dept: q.user.dept, studentNo: q.user.studentNo, grad: !!q.user.grad, gradYear: q.user.gradYear || '' }));
    Object.keys(m.regs || {}).forEach((ev) => {
      const e = K.E(ev); if (!e) return;
      e.responses = m.regs[ev].map((g) => regOf(g.user.id, personKey(g.user), g));
    });
  }

  /* ---------- sponsor, ilan, proje, eğitim vb. (sunucudaki "items") ---------- */
  const HTTPS = /^https:\/\/[^\s"'<>\\()]+$/;
  const photoOf = (u) => (HTTPS.test(u || '') ? u : '');
  const iid = (n) => 'i' + n;
  function applyItems(d) {
    const by = {};
    (d.items || []).forEach((x) => { (by[x.kind] = by[x.kind] || []).push(x); });
    const all = (k) => by[k] || [];
    const mine = (x, k) => !!(x.links && (x.links[k] || []).includes(myId));
    const keys = (x, k) => ((x.links && x.links[k]) || []).map(userKey);
    const count = (x, k) => (x.counts && x.counts[k]) || 0;
    const hasC = (x) => !!K.C(x.community);

    state.pages = {}; state.myPage = '';
    all('page').forEach((x) => {
      const f = x.data, id = iid(x.id), owner = userKey(x.owner);
      state.pages[id] = { id, srv: true, name: f.name, category: f.category || 'Sponsor', verified: true, followers: count(x, 'follow'), following: mine(x, 'follow'), hue: x.id % 6, scene: 'city', desc: f.desc || '', city: f.city || '', photo: photoOf(f.photo), cover: photoOf(f.cover), owner, closed: x.status !== 'active', canEdit: !!f.canEdit, editors: (f.editors || []).map(userKey), commEdit: !!f.commEdit };
      if (x.owner === myId) state.myPage = id;
    });
    // Kapatılmış ya da silinmiş sponsorun eski desteği / ilanı görünmeye devam edebilir
    const pageId = (n) => { const id = iid(n); if (!state.pages[id]) state.pages[id] = { id, name: 'Eski sponsor', category: '', verified: false, followers: 0, following: false, hue: 0, scene: 'city', desc: '', city: '', owner: '', closed: true }; return id; };

    const pledges = all('pledge').slice().reverse();
    state.needs = all('need').filter(hasC).map((x) => {
      const pl = pledges.filter((p) => p.ref === iid(x.id)).map((p) => ({ id: iid(p.id), page: pageId(p.data.page), amount: p.data.amount, kind: p.data.kind, note: p.data.note || '', ts: p.ts, status: p.status, approved: p.data.approved, decided: p.data.decided, rating: p.data.rating }));
      return { id: iid(x.id), srv: true, community: x.community, title: x.data.title, category: x.data.category, desc: x.data.desc, goal: x.data.goal, progress: x.data.progress || 0, deadline: x.ends, ts: x.ts, pledges: pl, supporters: [...new Set(pl.filter((p) => p.status === 'approved').map((p) => p.page))] };
    });
    state.listings = all('listing').map((x) => ({ id: iid(x.id), srv: true, page: pageId(x.data.page), title: x.data.title, desc: x.data.desc, type: x.data.type, mode: x.data.mode, city: x.data.city || '—', tags: (x.data.tags || []).map(iid), deadline: x.ends, ts: x.ts, applicants: count(x, 'apply'), applied: mine(x, 'apply'), saved: mine(x, 'save'), people: x.owner === myId ? keys(x, 'apply') : [] }));
    const ended = (x) => x.status === 'live' && x.ends && x.ends <= Date.now();
    state.ads = all('ad').map((x) => ({ id: iid(x.id), srv: true, page: pageId(x.data.page), title: x.data.title, text: x.data.text, url: K.safeUrl(x.data.url), cta: x.data.cta, scene: x.data.scene, days: x.data.days, note: x.data.note || '', status: ended(x) ? 'ended' : x.status, until: x.ends || 0, ts: x.ts, decided: x.data.decided, views: x.views || 0, clicks: x.clicks || 0 }));
    state.promos = all('promo').map((x) => ({ id: iid(x.id), srv: true, kind: x.data.type, target: x.ref, title: x.data.title, community: x.community, page: x.data.page ? pageId(x.data.page) : '', by: userKey(x.owner), days: x.data.days, status: x.status, until: x.ends || 0, ts: x.ts }));

    // Akademisyenler: kendi kaydı "akme", diğerleri "ak<uid>"
    const own = (state.academics || []).filter((a) => a.id === 'akme');
    state.academics = own.concat((d.academics || []).filter((a) => a.id !== myId || !own.length).map((a) => ({ id: a.id === myId ? 'akme' : 'ak' + a.id, uid: a.id, title: '', name: a.name, dept: a.dept, communities: [], ts: 0 })));
    if (own.length) { own[0].uid = myId; own[0].personel = (d.academics || []).some((a) => a.id === myId); }
    const instr = (ref) => {
      const n = +ref.slice(1);
      if (ref[0] === 'p') return { kind: 'page', id: pageId(n) };
      if (n !== myId && !state.academics.some((a) => a.uid === n)) state.academics.push({ id: 'ak' + n, uid: n, title: '', name: (state.users['x' + n] || {}).name || 'Akademisyen', dept: '', communities: [], ts: 0, former: true });
      return { kind: 'academic', id: n === myId ? 'akme' : 'ak' + n };
    };
    state.trainings = all('training').map((x) => {
      const en = keys(x, 'enroll'); const n = count(x, 'enroll');
      while (en.length < n) en.push('');         // kimlikleri yalnızca yetkililer görür; sayı herkese doğru görünür
      return { id: iid(x.id), srv: true, title: x.data.title, desc: x.data.desc, community: x.community, instructor: instr(x.ref), start: x.data.start, hours: x.data.hours, seats: x.data.seats, status: x.status, createdBy: userKey(x.owner), enrolled: en, ts: x.ts };
    });
    state.projects = all('project').map((x) => ({ id: iid(x.id), srv: true, title: x.data.title, desc: x.data.desc, owner: userKey(x.owner), community: x.community, members: keys(x, 'member'), requests: keys(x, 'request'), conv: 'p-' + x.id, ts: x.ts }));
    state.magazines = all('magazine').filter(hasC).map((x) => ({ id: iid(x.id), srv: true, community: x.community, title: x.data.title, issue: x.data.issue, intro: x.data.intro, events: x.data.events || [], by: userKey(x.owner), ts: x.ts }));

    Object.values(state.users).forEach((u) => { if (!u.far) u.tags = []; });
    state.tags = all('tag').filter(hasC).map((x) => ({ id: iid(x.id), srv: true, name: x.data.name, color: /^#[0-9A-F]{6}$/i.test(x.data.color) ? x.data.color : '#437EF5', community: x.community, ts: x.ts })).reverse();
    state.followedTags = all('tag').filter((x) => mine(x, 'follow')).map((x) => iid(x.id));
    all('tag').forEach((x) => keys(x, 'member').forEach((k) => { const u = state.users[k]; if (u && !u.tags.includes(iid(x.id))) u.tags.push(iid(x.id)); }));
    state.formTemplates = all('template').map((x) => ({ id: iid(x.id), srv: true, community: x.community, name: x.data.name, fields: x.data.fields || [], questions: x.data.questions || [] })).reverse();

    state.reports = all('report').map((x) => ({ id: iid(x.id), srv: true, target: x.data.target, preview: x.data.preview || '', reason: x.data.reason, risk: x.data.reason, priority: x.data.priority, reporter: userKey(x.owner), user: x.data.user ? userKey(x.data.user) : '', post: x.data.post ? 's' + x.data.post : '', shot: photoOf(x.data.shot), community: x.community, ts: x.ts, status: x.data.verdict || 'Bekliyor', msg: x.data.msg || 0, message: x.data.message || '', place: x.data.place || '', file: photoOf(x.data.file), fileName: x.data.fileName || '', pdf: !!x.data.pdf }));
    // Yapılacaklar listesi: yalnızca site yöneticilerine gelir
    state.tasks = all('task').map((x) => ({ id: iid(x.id), srv: true, by: userKey(x.owner), title: x.data.title, note: x.data.note || '', photos: (x.data.photos || []).map((f) => ({ key: f.key, src: photoOf(f.src) })), done: x.status === 'done', doneBy: x.data.doneBy ? userKey(x.data.doneBy) : '', doneAt: x.data.doneAt || 0, ts: x.ts }));
    state.feedback = all('feedback').map((x) => ({ id: iid(x.id), srv: true, from: userKey(x.owner), role: x.data.role, community: x.community, category: x.data.category, subject: x.data.subject, text: x.data.text, reply: x.data.reply || '', status: x.status, ts: x.ts }));
    state.audit = all('audit').map((x) => ({ ts: x.ts, who: userKey(x.owner), text: x.data.text + (K.C(x.community) ? ' · ' + K.C(x.community).name : '') }));
    state.docs = state.docs.filter((x) => x.owner !== state.me).concat(all('doc').map((x) => ({ id: iid(x.id), srv: true, owner: state.me, cat: x.data.cat, title: x.data.title, name: x.data.name, size: x.data.size, src: photoOf(x.data.key), ts: x.ts })));

    state.events.forEach((e) => { e.ratings = []; });
    all('rating').forEach((x) => { const e = K.E(x.ref); if (e) e.ratings.push({ id: iid(x.id), user: userKey(x.owner), stars: x.data.stars, text: x.data.text || '', ts: x.updated || x.ts }); });
    COMMUNITIES.forEach((id) => {
      const c = K.C(id); if (!c) return;
      const f = (all('comm').find((x) => x.community === id) || { data: {} }).data;
      c.photo = photoOf(f.photo); c.cover = photoOf(f.cover); c.memberPosts = f.memberPosts !== false;
      c.sponsors = [...new Set(state.needs.filter((n) => n.community === id).flatMap((n) => n.supporters))].filter((p) => !state.pages[p].closed);
    });
    const site = all('site')[0];
    const base = { ...window.SEED().sitePages, team: [], domain: '' };
    state.sitePages = site ? { ...base, ...site.data, team: site.data.team || [] } : base;
  }

  /* ---------- kişiler, takip, ayarlar ---------- */
  function applyPeople(d) {
    (d.people || []).forEach((p) => { if (p.id === myId) Object.assign(K.me(), { followersN: p.followers, followingN: p.following }); else personKey(p); });
  }
  const dismissed = new Set();                  // bu oturumda kapatılan takip önerileri
  const VIS = { staff: 'Yetkililer', members: 'Topluluklar', all: 'Herkes' };
  function applySocial(d) {
    state.connections = { incoming: [], sent: [], friends: (d.following || []).map(userKey), followers: (d.followers || []).map(userKey), suggestions: (d.suggestions || []).map((s) => ({ id: userKey(s.id), mutual: s.shared })).filter((s) => !dismissed.has(s.id)) };
    state.privacy.blockedIds = (d.blocked || []).slice();
    state.privacy.blocked = state.privacy.blockedIds.map((id) => state.users[userKey(id)].name);
    const p = d.prefs || {}, x = p.data || {}, u = K.me();
    u.bio = p.bio || ''; u.photo = photoOf(p.photo); u.cover = photoOf(p.cover);
    state.privacy.visibility = VIS[p.vis] || 'Yetkililer';
    if (x.notif) Object.assign(state.notifSettings, x.notif);
    if (x.theme) state.theme = x.theme === 'dark' ? 'dark' : 'light';
    state.interests = Array.isArray(x.interests) ? x.interests.slice() : null;      // null: henüz sorulmadı
    state.srvSaved = (x.saved || []).slice();
    state.hiddenPosts = (x.hidden || []).slice();
    state.drafts = (x.drafts || []).map((r) => ({ type: 'post', community: r.target || null, ...r }));
  }
  function applyNotices(list) {
    state.notifications = (list || []).map((n) => {
      const who = n.who ? state.users[userKey(n.who)] : null, c = K.C(n.community);
      return { id: 'n' + n.id, srv: true, type: n.kind, text: (who ? `<b>${K.esc(who.name)}</b> ` : c ? `<b>${K.esc(c.name)}</b>: ` : '') + K.esc(n.text), ts: n.ts, read: !!n.read, link: /^#\/[\w\-/?=&]*$/.test(n.link || '') ? n.link : '#/bildirimler' };
    });
  }

  /* ---------- sohbetler ----------
     Sunucudaki kimlikler "u:1:2" (kişi), "c:doga" (topluluk), "p:5" (proje); adres çubuğunda ":" yerine "-" kullanılır. */
  const cid = (s) => s.replace(/:/g, '-');
  const sid = (s) => s.replace(/-/g, ':');
  let lastMsg = 0;
  const toMsg = (m) => ({ id: m.id, from: m.from === myId ? 'me' : userKey(m.from), text: m.text || '', ts: m.ts, src: photoOf(m.src), file: m.file || '', pdf: !!m.pdf });
  function describe(c) {
    if (c.kind === 'user') { const u = state.users[c.with] || {}; c.title = u.name || 'Üye'; c.subtitle = u.dept || 'Üye'; return; }
    if (c.community) { const k = K.C(c.community); c.title = k.name; c.subtitle = K.num(k.members) + ' üye · topluluk sohbeti'; return; }
    const p = state.projects.find((x) => x.conv === c.id); c.title = p ? p.title : 'Proje grubu'; c.subtitle = p ? p.members.length + ' üye · proje grubu' : 'Proje grubu';
  }
  function putMsgs(c, list) {
    const seen = new Set(c.messages.map((m) => m.id));
    const add = list.filter((m) => !seen.has(m.id));
    if (add.length) { c.messages = c.messages.concat(add).sort((a, b) => a.id - b.id); }
    return add;
  }
  // full: sunucunun gönderdiği liste tamdır (artık üyesi olunmayan sohbetler düşer)
  function applyChat(chat) {
    const added = [];
    if (!chat) return added;
    const prev = new Map(state.conversations.filter((c) => c.srv).map((c) => [c.id, c]));
    const drafts = state.conversations.filter((c) => c.draft);
    state.conversations = (chat.convs || []).map((s) => {
      const id = cid(s.id);
      const c = prev.get(id) || { id, srv: true, kind: s.id[0] === 'u' ? 'user' : 'group', online: false, messages: [], more: true };
      if (s.with) c.with = userKey(s.with);
      if (s.id[0] === 'c') c.community = s.id.slice(2);
      if (s.id[0] === 'p') c.project = 'i' + s.id.slice(2);
      c.muted = !!s.muted; c.unread = s.unread || 0; c.read = s.read || 0;
      return c;
    }).filter((c) => !c.community || K.C(c.community));
    const map = new Map(state.conversations.map((c) => [c.id, c]));
    const groups = {};
    (chat.messages || []).forEach((m) => { lastMsg = Math.max(lastMsg, m.id); (groups[cid(m.conv)] = groups[cid(m.conv)] || []).push(toMsg(m)); });
    Object.keys(groups).forEach((id) => { const c = map.get(id); if (c) putMsgs(c, groups[id]).forEach((m) => added.push({ conv: c, m })); });
    // Henüz ilk mesajı gönderilmemiş yeni sohbet: sunucuda karşılığı oluşana kadar listede kalır
    state.conversations = drafts.filter((c) => !state.conversations.some((x) => x.with === c.with)).concat(state.conversations);
    state.conversations.forEach(describe);
    const at = (c) => (c.draft ? Infinity : c.messages.length ? c.messages[c.messages.length - 1].ts : 0);
    state.conversations.sort((a, b) => (at(b) > at(a)) - (at(b) < at(a)));
    return added;
  }

  function merge(d) {
    myId = d.me;
    applyPeople(d);
    applyEvents(d.events);
    COMMUNITIES.forEach((id) => applyMembership(id, d.memberships[id] || '', d.memberCounts[id] || 0));
    state.myReqs = d.requests || {};
    applyItems(d);
    applySocial(d);
    applyNotices(d.notices);
    applyChat(d.chat);
    const prev = new Map(state.posts.filter(isServerPost).map((p) => [p.id, p]));
    state.posts = state.posts.filter((p) => !isServerPost(p));
    d.posts.forEach((sp) => state.posts.push(toPost(sp, prev.get('s' + sp.id))));
    state.posts.sort((a, b) => b.ts - a.ts);
    repin();
    const evIds = state.events.map((e) => e.id).filter(onEvent);
    evIds.forEach((id) => { K.E(id).responses = []; });
    applyTeams(d);
    evIds.forEach((id) => applyRsvp(id, d.rsvp[id] || { going: 0, interested: 0, mine: '' }));
    K.sync();                                  // yönetilen topluluklar sunucudaki rollere göre yeniden hesaplanır
    if (!K.allowedRoles().includes(state.role)) state.role = K.allowedRoles()[0];
    K.save(true);
  }

  let last = 0, loading = null;
  function load(force) {
    if (!active()) return Promise.resolve(false);
    if (loading) return loading;
    if (!force && Date.now() - last < 30000) return Promise.resolve(false);
    loading = call('state').then((d) => {
      loading = null; last = Date.now(); lastPoll = last;
      if (!d.ok) { if (window.App && d.status !== 401) window.App.render({ keepScroll: true }); return false; }
      merge(d);
      if (window.App) window.App.render({ keepScroll: true });
      return true;
    });
    return loading;
  }
  const pending = () => active() && !last;      // ilk eşitleme henüz bitmedi
  // Sekmeye dönünce akışı tazele (en fazla 30 saniyede bir)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(false); });

  /* ---------- işlemler: sonuç { ok, error } ---------- */
  async function createPost(cs) {
    const d = await call('post', { text: cs.text, kind: cs.kind || '', community: cs.target || '', visibility: cs.visibility, location: cs.location, feeling: cs.feeling, page: !!cs.page, media: cs.media || [] });
    if (!d.ok) return d;
    myId = d.post.userId;
    return { ok: true, post: putPost(d.post) };
  }
  async function editPost(p, f) {
    const d = await call('post-edit', { id: serverId(p), text: f.text, visibility: f.visibility, location: f.location, feeling: f.feeling, media: f.media || [] });
    // Yöneticinin düzenlediği gönderi artık ona görünmüyorsa sunucu gönderiyi döndürmez
    if (d.ok) { if (d.post) putPost(d.post); else state.posts = state.posts.filter((x) => x.id !== p.id); }
    return d;
  }
  async function deletePost(p) {
    const d = await call('post-delete', { id: serverId(p) });
    if (d.ok) { state.posts = state.posts.filter((x) => x.id !== p.id); repin(); }
    return d;
  }
  async function like(p, on) {
    const d = await call('like', { id: serverId(p), like: !!on });
    if (d.ok) putPost(d.post);
    return d;
  }
  async function join(id) { const d = await call('join', { community: id }); if (d.ok) applyMembership(id, d.state, d.count); return d; }
  async function leave(id) { const d = await call('leave', { community: id }); if (d.ok) applyMembership(id, d.state, d.count); return d; }
  // Yalnızca bekleyen isteği geri çeker; istek bu arada onaylandıysa üyelik kalır (d.state 'member' döner)
  async function withdraw(id) { const d = await call('leave', { community: id, pending: true }); if (d.ok) { applyMembership(id, d.state, d.count); K.save(true); } return d; }
  async function rsvp(id, status, answers) {
    const d = await call('rsvp', { event: id, status, answers: answers || null });
    if (d.ok) { applyRsvp(id, d); K.save(true); }
    return d;
  }
  // Yetkili işlemleri: sunucu güncel durumu döndürür, olduğu gibi işlenir
  async function manage(op, body) { const d = await call(op, body); if (d.ok) merge(d); return d; }
  const uidOf = (key) => (key === state.me ? myId : +String(key).replace(/^x/, ''));
  const itemSave = (kind, body) => manage('item-save', { ...body, kind });
  const itemAct = (id, act, body) => manage('item-act', { ...body, id, act });
  const itemDel = (id) => manage('item-del', { id });
  const itemEdit = (id, body) => manage('item-edit', { ...body, id });      // site yöneticisi
  // Kişisel ayarlar sırayla gönderilir; hızlı ardışık değişikliklerde eskisi yenisini ezmesin
  let prefsQ = Promise.resolve();
  const prefs = (body) => { const go = () => call('prefs-set', body); prefsQ = prefsQ.then(go, go); return prefsQ; };
  const adHit = (ids, click) => { if (active() && ids.length) call('ad-hit', { ids, click: !!click }); };

  // Üye listesi ve profil ayrıntısı istendikçe gelir
  async function people(q, page) {
    const d = await call('people', { q: q || '', page: page || 0 });
    if (d.ok) d.keys = (d.people || []).map((p) => (p.id === myId ? state.me : personKey(p)));
    return d;
  }
  async function person(key) {
    const d = await call('person', { user: uidOf(key) });
    if (!d.ok || !d.person) return d;
    const p = d.person, u = state.users[personKey(p)];
    if (p.id === myId) return d;
    Object.assign(u, { far: true, bio: p.bio || '', cover: photoOf(p.cover), open: !!p.open, joined: p.joined ? String(p.joined) : '', phone: p.phone || '', events: p.events || [], trainings: (p.trainings || []).map(iid), tags: (p.tags || []).map(iid).filter((id) => state.tags.some((t) => t.id === id)), docsOpen: Array.isArray(p.docs) });
    state.docs = state.docs.filter((x) => x.owner !== u.id).concat((p.docs || []).map((x) => ({ ...x, id: iid(x.id), srv: true, owner: u.id, src: photoOf(x.src) })));
    return d;
  }

  /* ---------- mesajlar ---------- */
  function onChat(d) { applyPeople(d); const add = applyChat(d.chat); return add; }
  async function send(to, body) {
    const d = await call('chat-send', { ...body, ...to, after: lastMsg });
    if (d.ok) { d.added = onChat(d); d.convId = cid(d.conv); }
    return d;
  }
  const chatSend = (conv, body) => send({ conv: sid(conv.id) }, body);
  const chatTo = (key, body) => send({ to: uidOf(key) }, body);
  async function chatOlder(conv) {
    const d = await call('chat-older', { conv: sid(conv.id), before: conv.messages.length ? conv.messages[0].id : 0 });
    if (d.ok) { applyPeople(d); putMsgs(conv, (d.messages || []).map(toMsg)); conv.more = !!d.more; }
    return d;
  }
  function chatRead(conv) {
    const m = conv.messages[conv.messages.length - 1];
    conv.unread = 0;
    if (!m || m.id <= (conv.read || 0)) return;
    conv.read = m.id;
    call('chat-read', { conv: sid(conv.id), id: m.id });
  }
  async function chatMute(conv, on) { const d = await call('chat-mute', { conv: sid(conv.id), on: !!on }); if (d.ok) conv.muted = !!on; return d; }
  async function noticesRead(id) {
    const d = await call('notices-read', { id: id || 0 });
    if (d.ok) state.notifications.forEach((n) => { if (!id || n.id === 'n' + id) n.read = true; });
    return d;
  }
  // Yeni mesaj ve bildirimler: mesajlar sayfasında 12 saniyede, diğer yerlerde dakikada bir; yalnızca sekme görünürken
  let polling = false, lastPoll = 0;
  async function poll() {
    if (!active() || !last || polling || document.visibilityState !== 'visible') return;
    const every = /^#\/mesajlar/.test(location.hash) ? 12000 : 60000;
    if (Date.now() - lastPoll < every) return;
    polling = true; lastPoll = Date.now();
    const d = await call('poll', { after: lastMsg });
    polling = false;
    if (!d.ok) return;
    const before = state.notifications.filter((n) => !n.read).length;
    applyPeople(d);
    applyNotices(d.notices);
    const added = applyChat(d.chat);
    if (window.App && window.App.onPoll) window.App.onPoll(added, state.notifications.filter((n) => !n.read).length > before);
  }
  setInterval(poll, 3000);
  const memberDecide = (community, uid, ok) => manage('member-decide', { community, user: uid, ok: !!ok });
  const modSet = (community, key, on) => manage('mod-set', { community, user: uidOf(key), on: !!on });
  // confirm verilmezse atama yapılmaz; sunucu yalnızca bulunan hesabı döndürür: { ok, candidate }
  async function leadAssign(community, studentNo, confirm) {
    const d = await call('lead-assign', { community, studentNo, confirm: confirm || '' });
    if (d.ok && !d.candidate) merge(d);
    return d;
  }
  const eventDecide = (event, uid, ok) => manage('event-decide', { event, user: uid, ok: !!ok });

  const eventCreate = (body) => manage('event-create', body);
  const eventEdit = (id, body) => manage('event-edit', { ...body, event: id });
  const eventDelete = (id) => manage('event-delete', { event: id });
  const eventSocial = (id, body) => manage('event-social', { ...body, event: id });

  /* ---------- fotoğraf: üst veriyi temizle, küçültmeden yükle ----------
     Görüntü verisine dokunulmaz (kalite aynı kalır). Yalnızca görüntüyü çizmek için gereken bölümler geçer;
     tanınmayan her şey atılır (GPS konumu, cihaz modeli, çekim tarihi, XMP / IPTC, yorumlar, gömülü önizlemeler,
     dosyanın sonuna eklenmiş ikinci görüntü ya da video). Beklenmedik yapıda null döner ve dosya yeniden kodlanır.
     JPEG'de yalnızca yön (Orientation) bilgisi korunur; yoksa iPhone fotoğrafları yan görünür. */
  const ascii = (b, o, n) => { let t = ''; for (let k = 0; k < n; k++) t += String.fromCharCode(b[o + k]); return t; };
  function jpegClean(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    const out = [b.subarray(0, 2)];
    let orientation = 1, i = 2, scans = 0;
    const rd16 = (o, le) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
    const TABLES = [0xdb, 0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xce, 0xcf, 0xdc, 0xdd, 0xda];
    for (;;) {
      if (i + 2 > b.length || b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }                             // dolgu baytı
      if (m === 0xd9) { out.push(b.subarray(i, i + 2)); break; }     // görüntünün sonu: sonrasındaki her şey atılır
      const len = (b[i + 2] << 8) | b[i + 3];
      if (!(len >= 2) || i + 2 + len > b.length) return null;
      const p = i + 4;
      if (m === 0xe1 && ascii(b, p, 4) === 'Exif') {
        const t = i + 10, le = b[t] === 0x49, ifd = t + (le ? (b[t + 4] | (b[t + 5] << 8) | (b[t + 6] << 16) | (b[t + 7] << 24)) : ((b[t + 4] << 24) | (b[t + 5] << 16) | (b[t + 6] << 8) | b[t + 7]));
        const n = rd16(ifd, le);
        for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (rd16(e, le) === 0x0112) { orientation = rd16(e + 8, le); break; } }
      } else if (m === 0xe0 && len >= 16 && ascii(b, p, 5) === 'JFIF\0') {
        const j = b.slice(i, i + 18); j[2] = 0; j[3] = 16; j[16] = 0; j[17] = 0;   // gömülü küçük resim olmadan
        out.push(j);
      } else if ((m === 0xe2 && ascii(b, p, 12) === 'ICC_PROFILE\0') || (m === 0xee && ascii(b, p, 5) === 'Adobe') || TABLES.includes(m)) {
        out.push(b.subarray(i, i + 2 + len));
      }
      i += 2 + len;
      if (m === 0xda) {                                              // sıkıştırılmış görüntü verisi: bir sonraki işarete kadar
        const from = i; scans++;
        while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && b[i + 1] !== 0xff && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
        if (i + 1 >= b.length) { out.push(b.subarray(from), new Uint8Array([0xff, 0xd9])); break; }   // sonu eksik dosya
        out.push(b.subarray(from, i));
      }
    }
    if (!scans) return null;
    if (orientation > 1 && orientation <= 8) {
      // Yalnızca yön etiketini içeren küçük bir EXIF bloğu (büyük-endian TIFF)
      const x = new Uint8Array([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
      out.splice(1, 0, x);
    }
    return out;
  }
  const PNG_KEEP = ['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT'];
  function pngClean(b) {
    if (b[0] !== 0x89 || ascii(b, 1, 3) !== 'PNG') return null;
    const out = [b.subarray(0, 8)];
    let i = 8;
    while (i + 12 <= b.length) {
      const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
      const type = ascii(b, i + 4, 4);
      if (i + 12 + len > b.length) return null;
      if (PNG_KEEP.includes(type)) out.push(b.subarray(i, i + 12 + len));
      i += 12 + len;
      if (type === 'IEND') return out;
    }
    return null;
  }
  const WEBP_KEEP = ['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP'];
  function webpChunks(b, i, end, keep) {
    const parts = [];
    while (i + 8 <= end) {
      const len = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
      if (i + 8 + len > end) return null;
      const t = ascii(b, i, 4);
      if (keep.includes(t)) {
        const c = new Uint8Array(8 + len + (len & 1)); c.set(b.subarray(i, i + 8 + len));
        if (t === 'VP8X') c[8] &= ~0x0c;                               // EXIF / XMP bayraklarını kapat
        if (t === 'ANMF') {                                          // canlandırma karesinin içindeki bölümler
          const inner = len >= 16 && webpChunks(b, i + 24, i + 8 + len, ['ALPH', 'VP8 ', 'VP8L']);
          if (!inner || !inner.length) return null;
          const n = 16 + inner.reduce((s, x) => s + x.length, 0), f = new Uint8Array(8 + n);
          f.set(b.subarray(i, i + 24)); f.set([n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24], 4);
          let o = 24; inner.forEach((x) => { f.set(x, o); o += x.length; });
          parts.push(f);
        } else parts.push(c);
      }
      i += 8 + len + (len & 1);
    }
    return parts;
  }
  function webpClean(b) {
    if (ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
    const riff = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
    const parts = webpChunks(b, 12, Math.min(b.length, 8 + riff), WEBP_KEEP);
    if (!parts || !parts.length) return null;
    const size = 4 + parts.reduce((s, x) => s + x.length, 0);
    const head = b.slice(0, 12); head.set([size & 255, (size >> 8) & 255, (size >> 16) & 255, size >>> 24], 4);
    return [head, ...parts];
  }
  // GIF: yorumlar ve uygulama blokları (XMP dahil) atılır; yalnızca canlandırma tekrar sayısı kalır
  function gifClean(b) {
    if (!/^GIF8[79]a$/.test(ascii(b, 0, 6)) || b.length < 14) return null;
    let i = 13 + (b[10] & 0x80 ? 3 * (2 << (b[10] & 7)) : 0), frames = 0;
    const out = [b.subarray(0, i)];
    const skip = (o) => { while (o < b.length && b[o] !== 0) o += b[o] + 1; return o < b.length ? o + 1 : -1; };   // alt blokların sonu
    while (i < b.length) {
      const from = i;
      if (b[i] === 0x3b) { out.push(b.subarray(i, i + 1)); return frames ? out : null; }
      if (b[i] === 0x21) {
        const label = b[i + 1]; i = skip(i + 2);
        if (i < 0) return null;
        if (label === 0xf9) out.push(b.subarray(from, i));
        else if (label === 0xff && b[from + 2] === 11 && ['NETSCAPE2.0', 'ANIMEXTS1.0'].includes(ascii(b, from + 3, 11)) && b[from + 14] === 3) out.push(b.subarray(from, from + 18), new Uint8Array([0]));
      } else if (b[i] === 0x2c) {
        i = skip(i + 10 + (b[i + 9] & 0x80 ? 3 * (2 << (b[i + 9] & 7)) : 0) + 1);
        if (i < 0) return null;
        frames++; out.push(b.subarray(from, i));
      } else return null;
    }
    return frames ? out.concat(new Uint8Array([0x3b])) : null;
  }
  // Ayrıştırılamayan dosya: aynı çözünürlükte yeniden kodla (küçültme yok, üst veri silinir)
  async function reencode(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.95));
    } finally { URL.revokeObjectURL(url); }
  }
  async function cleanPhoto(file) {
    const b = new Uint8Array(await file.arrayBuffer());
    const parts = file.type === 'image/jpeg' ? jpegClean(b) : file.type === 'image/png' ? pngClean(b) : file.type === 'image/webp' ? webpClean(b) : file.type === 'image/gif' ? gifClean(b) : null;
    return parts ? new Blob(parts, { type: file.type }) : reencode(file);
  }
  // Depoya yükle: sunucu bu dosya için 10 dakikalık imzalı adres verir, tarayıcı dosyayı doğrudan gönderir
  async function uploadPhoto(blob) {
    const d = await call('upload-url', { type: blob.type, size: blob.size });
    if (!d.ok) return d;
    try {
      const r = await fetch(d.url, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob, credentials: 'omit' });
      if (!r.ok) return { ok: false, error: 'Fotoğraf yüklenemedi (' + r.status + '). Tekrar dene.' };
    } catch (e) { return { ok: false, error: 'Fotoğraf yüklenemedi. Bağlantını kontrol edip tekrar dene.' }; }
    return { ok: true, key: d.key, src: d.src };
  }

  // Site yöneticisi paneli: yanıtlar yalnızca bellekte tutulur, tarayıcıya kaydedilmez
  const admin = (op, body) => call('admin-' + op, body || {});

  const conv = (key) => state.conversations.find((c) => c.srv && c.kind === 'user' && c.with === key);
  window.Sync = { withdraw, itemEdit, call, merge, manage, personKey, uidOf, itemSave, itemAct, itemDel, prefs, dismissed, adHit, people, person, conv, chatSend, chatTo, chatOlder, chatRead, chatMute, noticesRead, active, admin, onCommunity, onEvent, load, pending, cleanPhoto, uploadPhoto, isServerPost, createPost, editPost, deletePost, like, join, leave, rsvp, memberDecide, modSet, leadAssign, eventDecide, eventCreate, eventEdit, eventDelete, eventSocial };
})();
