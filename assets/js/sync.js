/* Ustaworld · sunucu eşitlemesi (yalnızca hesapla giriş yapılmışken)
   Sunucuda tutulanlar: kullanıcı gönderileri ve beğenileri, topluluk üyelikleri, etkinliğe katılım / ilgi,
   topluluk ekipleri (danışman, lider, moderatör), üyelik başvuruları, etkinlik kayıtları ve form yanıtları.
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
  const onEvent = (id) => active() && EVENTS.includes(id);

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
    j.status = r.status;
    if (r.status === 401) { window.Auth.logout(); }   // oturum sunucuda bitmiş: girişe dön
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
    Object.assign(u, { name: p.name, handle: p.username, city: p.city || '', dept: p.dept || '' });
    if (p.studentNo !== undefined) u.studentNo = p.studentNo;
    if (p.grad !== undefined) { u.grad = !!p.grad; u.gradYear = p.gradYear || ''; }
    return id;
  }
  const authorKey = (sp) => personKey({ id: sp.userId, name: sp.name, username: sp.username, city: sp.city, dept: sp.dept });
  function toPost(sp, prev) {
    return {
      id: 's' + sp.id, srv: true, author: { kind: 'user', id: authorKey(sp) }, community: sp.community || null, ts: sp.ts,
      visibility: sp.visibility, type: 'post', text: sp.text, media: (sp.media || []).filter((m) => /^https:\/\/[^\s"'<>]+$/.test(m.src)).map((m) => ({ src: m.src, key: m.key, alt: 'Gönderi fotoğrafı' })), location: sp.location || '', feeling: sp.feeling || '',
      likes: sp.likes, liked: !!sp.liked, saved: !!(prev && prev.saved), shares: (prev && prev.shares) || 0, comments: [], edited: !!sp.edited
    };
  }
  function putPost(sp) {
    const i = state.posts.findIndex((p) => p.id === 's' + sp.id);
    const np = toPost(sp, i >= 0 ? state.posts[i] : null);
    if (i >= 0) state.posts[i] = np; else state.posts.unshift(np);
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
    const m = d.manage || { requests: [], regs: {} };
    state.memberRequests = (m.requests || []).map((q) => ({ srv: true, uid: q.user.id, user: personKey(q.user), community: q.community, ts: q.ts, dept: q.user.dept, studentNo: q.user.studentNo, grad: !!q.user.grad, gradYear: q.user.gradYear || '' }));
    Object.keys(m.regs || {}).forEach((ev) => {
      const e = K.E(ev); if (!e) return;
      e.responses = m.regs[ev].map((g) => regOf(g.user.id, personKey(g.user), g));
    });
  }

  function merge(d) {
    myId = d.me;
    const prev = new Map(state.posts.filter(isServerPost).map((p) => [p.id, p]));
    state.posts = state.posts.filter((p) => !isServerPost(p));
    d.posts.forEach((sp) => state.posts.push(toPost(sp, prev.get('s' + sp.id))));
    state.posts.sort((a, b) => b.ts - a.ts);
    COMMUNITIES.forEach((id) => applyMembership(id, d.memberships[id] || '', d.memberCounts[id] || 0));
    EVENTS.forEach((id) => { const e = K.E(id); if (e) e.responses = []; });
    applyTeams(d);
    EVENTS.forEach((id) => applyRsvp(id, d.rsvp[id] || { going: 0, interested: 0, mine: '' }));
    K.sync();                                  // yönetilen topluluklar sunucudaki rollere göre yeniden hesaplanır
    if (!K.allowedRoles().includes(state.role)) state.role = 'uye';
    K.save(true);
  }

  let last = 0, loading = null;
  function load(force) {
    if (!active()) return Promise.resolve(false);
    if (loading) return loading;
    if (!force && Date.now() - last < 30000) return Promise.resolve(false);
    loading = call('state').then((d) => {
      loading = null; last = Date.now();
      if (!d.ok) return false;
      merge(d);
      if (window.App) window.App.render({ keepScroll: true });
      return true;
    });
    return loading;
  }
  // Sekmeye dönünce akışı tazele (en fazla 30 saniyede bir)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(false); });

  /* ---------- işlemler: sonuç { ok, error } ---------- */
  async function createPost(cs) {
    const d = await call('post', { text: cs.text, community: cs.target || '', visibility: cs.visibility, location: cs.location, feeling: cs.feeling, media: cs.media || [] });
    if (!d.ok) return d;
    myId = d.post.userId;
    return { ok: true, post: putPost(d.post) };
  }
  async function editPost(p, f) {
    const d = await call('post-edit', { id: serverId(p), text: f.text, visibility: f.visibility, location: f.location, feeling: f.feeling, media: f.media || [] });
    if (d.ok) putPost(d.post);
    return d;
  }
  async function deletePost(p) {
    const d = await call('post-delete', { id: serverId(p) });
    if (d.ok) state.posts = state.posts.filter((x) => x.id !== p.id);
    return d;
  }
  async function like(p, on) {
    const d = await call('like', { id: serverId(p), like: !!on });
    if (d.ok) putPost(d.post);
    return d;
  }
  async function join(id) { const d = await call('join', { community: id }); if (d.ok) applyMembership(id, d.status, d.count); return d; }
  async function leave(id) { const d = await call('leave', { community: id }); if (d.ok) applyMembership(id, d.status, d.count); return d; }
  async function rsvp(id, status, answers) {
    const d = await call('rsvp', { event: id, status, answers: answers || null });
    if (d.ok) { applyRsvp(id, d); K.save(true); }
    return d;
  }
  // Yetkili işlemleri: sunucu güncel durumu döndürür, olduğu gibi işlenir
  async function manage(op, body) { const d = await call(op, body); if (d.ok) merge(d); return d; }
  const uidOf = (key) => (key === state.me ? myId : +String(key).replace(/^x/, ''));
  const memberDecide = (community, uid, ok) => manage('member-decide', { community, user: uid, ok: !!ok });
  const modSet = (community, key, on) => manage('mod-set', { community, user: uidOf(key), on: !!on });
  const leadAssign = (community, studentNo) => manage('lead-assign', { community, studentNo });
  const eventDecide = (event, uid, ok) => manage('event-decide', { event, user: uid, ok: !!ok });

  /* ---------- fotoğraf: üst veriyi temizle, küçültmeden yükle ----------
     Görüntü verisine dokunulmaz (kalite aynı kalır). Silinen: GPS konumu, cihaz modeli, çekim tarihi, XMP/IPTC.
     JPEG'de yalnızca yön (Orientation) bilgisi korunur; yoksa iPhone fotoğrafları yan görünür. */
  function jpegClean(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    const out = [b.subarray(0, 2)];
    let orientation = 1, i = 2;
    const rd16 = (o, le) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xda) { out.push(b.subarray(i)); break; }            // görüntü verisi: olduğu gibi kopyala
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (len < 2 || i + 2 + len > b.length) return null;
      const seg = b.subarray(i, i + 2 + len);
      const isExif = m === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66;
      if (isExif) {
        try {
          const t = i + 10, le = b[t] === 0x49, ifd = t + (le ? (b[t + 4] | (b[t + 5] << 8) | (b[t + 6] << 16) | (b[t + 7] << 24)) : ((b[t + 4] << 24) | (b[t + 5] << 16) | (b[t + 6] << 8) | b[t + 7]));
          const n = rd16(ifd, le);
          for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (rd16(e, le) === 0x0112) { orientation = rd16(e + 8, le); break; } }
        } catch (e) { /* yön okunamadı */ }
      }
      // APP1 (EXIF / XMP) ve APP13 (IPTC) atılır; JFIF, ICC renk profili ve görüntü tabloları kalır
      if (!(m === 0xe1 || m === 0xed)) out.push(seg);
      i += 2 + len;
    }
    if (orientation > 1 && orientation <= 8) {
      // Yalnızca yön etiketini içeren küçük bir EXIF bloğu (büyük-endian TIFF)
      const x = new Uint8Array([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
      out.splice(1, 0, x);
    }
    return out;
  }
  function pngClean(b) {
    if (b[0] !== 0x89 || b[1] !== 0x50) return null;
    const out = [b.subarray(0, 8)];
    let i = 8;
    while (i + 12 <= b.length) {
      const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
      const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (i + 12 + len > b.length) return null;
      if (!['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME'].includes(type)) out.push(b.subarray(i, i + 12 + len));
      i += 12 + len;
      if (type === 'IEND') break;
    }
    return out;
  }
  function webpClean(b) {
    const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    if (tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return null;
    const parts = [];
    let i = 12, size = 4;
    while (i + 8 <= b.length) {
      const len = b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24);
      const total = 8 + len + (len & 1);
      if (i + total > b.length + 1) return null;
      const t = tag(i);
      if (t !== 'EXIF' && t !== 'XMP ') {
        const chunk = b.slice(i, Math.min(b.length, i + total));
        if (t === 'VP8X') chunk[8] &= ~0x0c;                              // EXIF/XMP bayraklarını kapat
        parts.push(chunk); size += chunk.length;
      }
      i += total;
    }
    const head = new Uint8Array(12); head.set(b.subarray(0, 12));
    head[4] = size & 255; head[5] = (size >> 8) & 255; head[6] = (size >> 16) & 255; head[7] = (size >>> 24) & 255;
    return [head, ...parts];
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
    if (file.type === 'image/gif') return file;
    const b = new Uint8Array(await file.arrayBuffer());
    const parts = file.type === 'image/jpeg' ? jpegClean(b) : file.type === 'image/png' ? pngClean(b) : file.type === 'image/webp' ? webpClean(b) : null;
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

  window.Sync = { active, onCommunity, onEvent, load, cleanPhoto, uploadPhoto, isServerPost, createPost, editPost, deletePost, like, join, leave, rsvp, memberDecide, modSet, leadAssign, eventDecide };
})();
