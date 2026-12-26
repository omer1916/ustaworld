/* Ustaworld · ekranlar ve bileşenler */
(function () {
  'use strict';
  const K = window.Core;
  const { state, esc, lower, num, timeAgo, fmt, daysLeft, icon, avatar, verified, media, entity, U, C, P, E, N, me } = K;

  const LIVE = K.mode === 'account';   // gerçek hesap: örnek veri ve uydurma sayılar gösterilmez

  const UI = window.UI = {
    feedFilter: 'tumu', feedSort: 'onerilen',
    discover: { q: '', date: 'all', loc: 'all', priv: 'all', topic: '' },
    jobs: { type: 'Tümü', tags: [], mode: 'all', q: '', followed: false, sort: 'yeni' },
    eventCat: 'Tümü', mediaComm: 'all', notifFilter: 'all', sponsorCat: 'Tümü', memberQ: '', adminComm: 'kodkahve', modFilter: 'all',
    adm: { over: null, users: null, comms: null, comm: null, sponsors: null, stats: null, q: '', page: 0, busy: false, error: '', seq: 0 },   // yönetici paneli: yalnızca bellekte
    people: { q: '', keys: null, total: 0, page: 0, size: 1, busy: false, error: '' }, personAt: {}, personErr: {}
  };

  /* =============== ortak parçalar =============== */
  const VIS_ICON = { 'Herkese açık': 'globe', 'Topluluk üyeleri': 'users', 'Arkadaşlar': 'users', 'Sadece ben': 'lock' };
  const TYPE_BADGE = { event: '<span class="badge blue">Etkinlik</span>', announcement: '<span class="badge amber">Duyuru</span>', sponsor: '<span class="badge pink">Sponsor ihtiyacı</span>' };

  function tabs(items, active, base) {
    return `<div class="tabs" role="tablist">${items.map(([k, label]) => `<a class="tab" role="tab" href="${base}?tab=${esc(k)}" aria-selected="${k === active}">${label}</a>`).join('')}</div>`;
  }
  function chips(items, active, action, key) {
    return `<div class="chips" role="group">${items.map(([v, label]) => `<button class="chip" data-action="${action}" data-key="${key || ''}" data-value="${esc(v)}" aria-pressed="${String(v) === String(active)}">${label}</button>`).join('')}</div>`;
  }
  function empty(ic, title, text, extra = '') {
    return `<div class="empty">${icon(ic)}<b>${title}</b><span>${text}</span>${extra}</div>`;
  }
  function richText(t) {
    return esc(t).replace(/#([\p{L}\p{N}_]+)/gu, (m, tag) => `<a class="tag" href="#/kesfet?q=${encodeURIComponent('#' + tag)}">#${tag}</a>`);
  }
  function mediaBtn(m, attrs, label) {
    return media(m).replace(/^<div class="scene ([^"]*)"[^>]*>/, (s, cls) => `<button type="button" class="scene ${cls}" ${attrs} aria-label="${esc(label)}">`).replace(/<\/div>$/, '</button>');
  }
  const openPages = () => Object.values(state.pages).filter((p) => !p.closed);
  const mutual = (n) => (LIVE ? `${n} ortak topluluk` : `${n} ortak takipçi`);
  // Rastgele sıra sayfa açılışında bir kez belirlenir; gezinirken değişmez
  const luck = new Map();
  const luckOf = (id) => { if (!luck.has(id)) luck.set(id, Math.random()); return luck.get(id); };
  // Öne çıkanlardan rastgele 3 tanesi başa gelir; kalanlar rozetiyle kendi sırasında durur
  function promoTop(kind, list) {
    const top = list.filter((x) => K.promoOf(kind, x.id)).sort((a, b) => luckOf(a.id) - luckOf(b.id)).slice(0, 3);
    return top.concat(list.filter((x) => !top.includes(x)));
  }
  function dateBlock(ts) { return `<div class="date-block" aria-hidden="true"><span>${fmt.mon(ts)}</span><b>${fmt.day(ts)}</b></div>`; }

  function isMine(p) {
    if (p.author.kind === 'user' && p.author.id === state.me) return true;
    if (K.isBrand() && p.author.kind === 'page' && p.author.id === K.BRAND_PAGE) return true;
    if (K.isManager() && p.author.kind === 'community' && K.MANAGED.includes(p.author.id)) return true;
    return false;
  }
  const canModerate = (p) => K.isManager() && p.community && K.MANAGED.includes(p.community);

  // İçerik yetkisinin kapsadığı kayıt mı (sunucu: Items.Shared)
  const isShared = (id) => ['needs', 'listings', 'trainings', 'projects', 'magazines'].some((k) => (state[k] || []).some((x) => x.id === id)) || state.events.some((e) => (e.ratings || []).some((x) => x.id === id));
  // Site yöneticisi her kaydı, içerik yetkilisi paylaşımları düzenleyip silebilir (live.js: adm-edit / adm-del). kinds: 'ed' düzenle · 'd' sil
  function admBtns(id, kinds = 'ed', what = 'Kaydı') {
    if (!LIVE || !id || !(K.siteAdmin() || (K.can('content') && isShared(id)) || (K.can('sponsor') && state.pages[id]))) return '';
    return (kinds.includes('e') ? `<button class="btn btn-sm btn-ghost" data-action="adm-edit" data-id="${esc(id)}" title="Site yönetimi: düzenle" aria-label="${what} düzenle">${icon('edit', 'ico-sm')}</button>` : '') + (kinds.includes('d') ? `<button class="btn btn-sm btn-ghost" data-action="adm-del" data-id="${esc(id)}" title="Site yönetimi: sil" aria-label="${what} sil">${icon('trash', 'ico-sm')}</button>` : '');
  }

  // Etkinliğin yüklenen fotoğrafı; yoksa kategori çizimi
  const evMedia = (e, cls = '') => media(K.safePhoto(e.cover) ? { src: e.cover, alt: e.title + ' fotoğrafı' } : e.coverSrc ? { src: e.coverSrc, alt: e.title + ' fotoğrafı' } : { scene: e.scene }, cls);
  // Instagram tarzı takip düğmesi: Takip et / Geri takip et / Takip ediliyor (dokununca bırakılır)
  function followBtn(id, small = true) {
    const u = U(id); if (!u || id === state.me) return '';
    const cn = state.connections; const sz = small ? ' btn-sm' : '';
    if (cn.friends.includes(id)) return `<button class="btn${sz}" data-action="follow" data-id="${id}" aria-pressed="true" title="Takibi bırakmak için dokun">Takip ediliyor</button>`;
    return `<button class="btn${sz} btn-primary" data-action="follow" data-id="${id}" aria-pressed="false">${(cn.followers || []).includes(id) ? 'Geri takip et' : 'Takip et'}</button>`;
  }
  const audienceBadge = (e) => K.membersOnly(e) ? `<span class="badge amber">${icon('lock', 'ico-sm')}Yalnızca topluluk üyeleri</span>` : `<span class="badge green">${icon('globe', 'ico-sm')}Herkes katılabilir</span>`;
  function rsvpButtons(ev, small = true) {
    const sz = small ? ' btn-sm' : '';
    if (ev.start < Date.now()) return `<span class="badge">Tamamlandı</span>`;
    const full = +ev.capacity > 0 && ev.going >= ev.capacity && !ev.attending;
    const req = K.myRequest(ev);
    const appr = K.needsApproval(ev);
    const star = `<button class="btn${sz} ${ev.interested ? 'btn-soft' : ''}" data-action="rsvp" data-id="${ev.id}" data-kind="interested" aria-pressed="${ev.interested}">${icon('star', 'ico-sm')}${ev.interested ? 'İlgileniyorsun' : 'İlgileniyorum'}</button>`;
    // Onay bekleyen istek bu düğmeyle geri çekilir
    if (req && req.status === 'pending') return `<div class="btn-row"><button class="btn${sz} btn-wait" data-action="req-event" data-id="${ev.id}" title="İsteği geri çekmek için dokun">${icon('clock', 'ico-sm')}Onay bekliyor · geri çek</button>${ev.form ? '' : star}</div>`;
    if (req && req.status === 'rejected') return `<div class="btn-row"><button class="btn${sz}" disabled>${icon('x', 'ico-sm')}İsteğin onaylanmadı</button></div>`;
    // Kayıt formunu gönderen kişi katılımı bu düğmeyle değiştiremez (yanıtını formdan günceller)
    if (ev.form && req) return `<div class="btn-row"><button class="btn${sz} btn-success" disabled title="Kayıt formunu gönderdin">${icon('check', 'ico-sm')}${appr ? 'Kaydın onaylandı' : 'Kaydın alındı'}</button></div>`;
    if (!ev.attending && !K.canJoinEvent(ev)) return `<div class="btn-row"><button class="btn${sz}" disabled title="Bu etkinliğe yalnızca düzenleyen topluluğun üyeleri katılabilir">${icon('lock', 'ico-sm')}Yalnızca üyeler</button>${star}</div>`;
    return `<div class="btn-row">
      <button class="btn${sz} ${ev.attending ? 'btn-success' : 'btn-primary'}" data-action="rsvp" data-id="${ev.id}" data-kind="going" aria-pressed="${ev.attending}" ${full ? 'disabled' : ''}>${ev.attending ? icon('check', 'ico-sm') + 'Katılıyorsun' : full ? 'Kontenjan dolu' : 'Katılıyorum'}</button>
      ${star}
    </div>`;
  }
  // Kontenjan çubuğu: onaylanan katılımcılarla dolar; yetkililer bekleyen istekleri taralı olarak görür
  function capBar(e) {
    if (!(+e.capacity > 0)) return `<span class="small muted">${num(e.going)} katılımcı · kontenjan sınırı yok</span>`;
    const pct = Math.min(100, e.going / e.capacity * 100);
    const pend = K.canSeeResponses(e) ? (e.responses || []).filter((r) => r.status === 'pending').length : 0;
    const pp = Math.min(100 - pct, pend / e.capacity * 100);
    const left = Math.max(0, e.capacity - e.going);
    return `<div class="cap-bar"><div class="progress" role="progressbar" aria-label="Kontenjan doluluğu" aria-valuemin="0" aria-valuemax="${e.capacity}" aria-valuenow="${Math.min(e.going, e.capacity)}"><span style="width:${pct}%"></span>${pp > 0 ? `<i style="left:${pct}%;width:${pp}%"></i>` : ''}</div><div class="cap-meta"><span><b>${num(e.going)}</b> / ${num(e.capacity)} ${K.needsApproval(e) ? 'onaylı katılımcı' : 'katılımcı'}</span><span class="muted">${left ? `${num(left)} yer kaldı` : 'Kontenjan doldu'}${pend ? ` · <b class="wait">${pend} istek bekliyor</b>` : ''}</span></div></div>`;
  }
  function eventOrganizers(ev) {
    return ev.communities.map((id) => C(id)).filter(Boolean).map((c) => `<a href="#/topluluk/${c.id}">${esc(c.name)}</a>`).join(' + ');
  }

  /* ---------- gönderi kartı ---------- */
  function postCard(p) {
    if (state.hiddenPosts.includes(p.id)) {
      return `<article class="card post card-pad" id="post-${p.id}"><div class="row-between"><span class="muted small">${icon('eyeOff', 'ico-sm')} Gönderi gizlendi. Akışında bu tür içerikleri daha az göreceksin.</span><button class="btn btn-sm" data-action="unhide-post" data-id="${p.id}">Geri al</button></div></article>`;
    }
    const a = entity(p.author) || { name: 'Silinmiş hesap', hue: 0 };
    const comm = p.community && C(p.community);
    const mine = isMine(p);
    const extras = [];
    if (p.feeling) extras.push(`${esc(p.feeling)} hissediyor`);
    if (p.location) extras.push(`${icon('pin', 'ico-sm')} ${esc(p.location)}`);
    const commLink = comm && p.author.kind !== 'community' ? `<span aria-hidden="true">›</span><a href="#/topluluk/${comm.id}">${esc(comm.name)}</a>` : p.all ? '<span aria-hidden="true">›</span><span>Tüm topluluklar</span>' : '';
    const ev = p.event && E(p.event);
    const need = p.need && N(p.need);
    const m = p.media || [];

    return `<article class="card post" id="post-${p.id}" aria-label="${esc(a.name)} gönderisi">
      <header class="post-head">
        <a href="${a.href || '#'}" tabindex="-1">${avatar(a, 'md')}</a>
        <div class="post-who">
          <div class="row" style="gap:6px;flex-wrap:wrap"><a class="name" href="${a.href || '#'}">${esc(a.name)}</a>${verified(a.verified)} ${commLink ? `<span class="post-meta" style="margin:0">${commLink}</span>` : ''} ${TYPE_BADGE[p.type] || ''}</div>
          <div class="post-meta"><time datetime="${new Date(p.ts).toISOString()}">${timeAgo(p.ts)}</time><span aria-hidden="true">·</span>${icon(VIS_ICON[p.visibility] || 'globe', 'ico-sm')}<span>${esc(p.visibility)}</span>${p.edited ? '<span aria-hidden="true">·</span><span>düzenlendi</span>' : ''}${extras.length ? '<span aria-hidden="true">·</span>' + extras.join(' <span aria-hidden="true">·</span> ') : ''}</div>
        </div>
        <div class="menu-wrap">
          <button class="icon-btn" data-action="toggle-menu" data-menu="pm-${p.id}" aria-haspopup="true" aria-expanded="false" aria-label="Gönderi seçenekleri">${icon('more')}</button>
          <div class="popover" data-popover="pm-${p.id}" hidden>
            <button data-action="save" data-id="${p.id}">${icon('bookmark')}${p.saved ? 'Kaydedilenlerden çıkar' : 'Gönderiyi kaydet'}</button>
            <button data-action="copy-link" data-id="${p.id}">${icon('link')}Bağlantıyı kopyala</button>
            ${mine ? `<hr><button data-action="edit-post" data-id="${p.id}">${icon('edit')}Düzenle</button><button class="danger" data-action="delete-post" data-id="${p.id}">${icon('trash')}Sil</button>` : `<button data-action="hide-post" data-id="${p.id}">${icon('eyeOff')}Gönderiyi gizle</button><button data-action="report" data-kind="Gönderi" data-id="${p.id}">${icon('flag')}Bildir</button>`}
            ${!mine && p.srv && p.author.kind === 'page' && (P(p.author.id) || {}).canEdit && !K.can('content') ? `<hr><div class="menu-label">Sponsor izniyle</div><button data-action="edit-post" data-id="${p.id}">${icon('edit')}Düzenle</button>` : ''}
            ${K.can('content') && !mine && p.srv ? `<hr><div class="menu-label">Site yönetimi</div><button data-action="edit-post" data-id="${p.id}">${icon('edit')}Düzenle</button><button class="danger" data-action="delete-post" data-id="${p.id}">${icon('trash')}Sil</button>` : canModerate(p) && !mine ? `<hr><div class="menu-label">Moderasyon</div><button class="danger" data-action="mod-remove-post" data-id="${p.id}">${icon('trash')}Gönderiyi kaldır</button>` : ''}
          </div>
        </div>
      </header>
      ${p.text ? `<div class="post-body">${richText(p.text)}</div>` : '<div style="height:12px"></div>'}
      ${ev ? `<div class="embed">
          <div class="embed-date"><b>${fmt.day(ev.start)}</b><span>${fmt.mon(ev.start)}</span></div>
          <div class="embed-body">
            <h3><a href="#/etkinlik/${ev.id}">${esc(ev.title)}</a></h3>
            <div class="meta-line">${icon('clock')}${fmt.short(ev.start)} · ${fmt.time(ev.start)}</div>
            <div class="meta-line">${icon('pin')}<span class="ellipsis">${esc(ev.location)}</span></div>
            ${socialLinks(ev)}
            <div class="row-between" style="flex-wrap:wrap"><span class="small muted">${num(ev.going)} katılımcı${ev.communities.length > 1 ? ' · <span class="badge cyan">Ortak etkinlik</span>' : ''}</span>${rsvpButtons(ev)}</div>
          </div></div>` : ''}
      ${need ? `<div class="embed embed-need"><div class="embed-body">
          <div class="row-between"><h3>${esc(need.title)}</h3><span class="badge">${esc(need.category)}</span></div>
          <div class="progress" role="progressbar" aria-valuenow="${need.progress}" aria-valuemin="0" aria-valuemax="${need.goal}" aria-label="Karşılanma oranı"><span style="width:${Math.min(100, need.progress / need.goal * 100)}%"></span></div>
          <div class="row-between small muted"><span>${num(need.progress)} / ${num(need.goal)} karşılandı</span><span>${daysLeft(need.deadline)}</span></div>
          ${K.isBrand() ? `<div class="btn-row"><button class="btn btn-sm btn-primary" data-action="support" data-id="${need.id}">${icon('gift', 'ico-sm')}Destek ol</button></div>` : ''}
        </div></div>` : ''}
      ${m.length ? `<div class="post-media n${Math.min(m.length, 3)}">${m.slice(0, 3).map((x, i) => mediaBtn(x, `data-action="lightbox" data-post="${p.id}" data-i="${i}"`, 'Görseli büyüt')).join('')}</div>` : ''}
      <div class="post-stats">
        <span class="likes">${p.likes ? `<button type="button" class="likes-btn" data-action="show-likes" data-id="${p.id}" aria-label="${num(p.likes)} beğeni · beğenenleri gör"><span class="like-dot">${icon('heart')}</span>${num(p.likes)}</button>` : ''}</span>
        <span>${p.shares} paylaşım</span>
      </div>
      <div class="post-actions">
        <button data-action="like" data-id="${p.id}" aria-pressed="${p.liked}">${icon('heart')}<span>Beğen</span></button>
        <button data-action="share" data-id="${p.id}">${icon('share')}<span>Paylaş</span></button>
      </div>
    </article>`;
  }

  /* ---------- sağ sütun ---------- */
  function rail() {
    const groups = Object.values(state.communities).filter((c) => !c.joined && !c.requested && c.type !== 'Gizli').sort((a, b) => K.forMe(K.commKeys(b)) - K.forMe(K.commKeys(a))).slice(0, 3);
    const events = state.events.filter((e) => e.start > Date.now()).sort((a, b) => a.start - b.start).slice(0, 3);
    const people = state.connections.suggestions.filter((s) => !state.connections.friends.includes(s.id) && U(s.id)).slice(0, 3);
    return `
      <section class="card"><div class="card-head"><h2 class="card-title">Senin için · Önerilen topluluklar</h2></div>
        <div class="rail-list">${groups.map((c) => `<div class="rail-item">${avatar({ ...c, kind: 'community' }, 'md')}<a class="grow" href="#/topluluk/${c.id}"><b class="ellipsis">${esc(c.name)}</b><span>${num(c.members)} üye · ${esc(c.type)}</span></a>${joinButton(c, true)}</div>`).join('')}</div>
        <div style="padding:0 16px 14px"><a class="link small" href="#/topluluklar?tab=kesfet">Tümünü gör</a></div></section>
      <section class="card"><div class="card-head"><h2 class="card-title">Yaklaşan etkinlikler</h2></div>
        <div class="rail-list">${events.map((e) => `<a class="rail-item" href="#/etkinlik/${e.id}">${dateBlock(e.start)}<span class="grow"><b class="ellipsis">${esc(e.title)}</b><span>${fmt.time(e.start)} · ${num(e.going)} katılımcı</span></span></a>`).join('')}</div></section>
      ${state.role === 'uye' && people.length ? `<section class="card"><div class="card-head"><h2 class="card-title">Tanıyor olabileceğin kişiler</h2></div>
        <div class="rail-list">${people.map((s) => { const u = U(s.id); return `<div class="rail-item">${avatar({ ...u, kind: 'user' }, 'md')}<a class="grow" href="#/kisi/${u.id}"><b>${esc(u.name)}</b><span>${mutual(s.mutual)}</span></a>${followBtn(u.id)}</div>`; }).join('')}</div></section>` : ''}
      <p class="rail-foot"><a href="#/hakkimizda">Hakkımızda</a> · <a href="#/hakkimizda?tab=takim">Takımımız</a> · <a href="#/hakkimizda?tab=vizyon">Vizyonumuz</a> · <a href="#/geribildirim">Geri bildirim</a><br>Ustaworld © 2026</p>`;
  }

  function joinButton(c, small) {
    const sz = small ? ' btn-sm' : '';
    if (c.joined) return `<button class="btn${sz} btn-success" data-action="leave" data-id="${c.id}" aria-label="${esc(c.name)} topluluğundan ayrıl">${icon('check', 'ico-sm')}Üyesin</button>`;
    if (c.requested) return `<button class="btn${sz}" data-action="cancel-request" data-id="${c.id}" title="Onay bekliyor; geri çekmek için dokun">${small ? 'İsteği geri çek' : icon('clock', 'ico-sm') + 'Onay bekliyor · geri çek'}</button>`;
    return `<button class="btn${sz} btn-soft" data-action="join" data-id="${c.id}">${c.type === 'Herkese açık' ? 'Katıl' : 'Katılma isteği'}</button>`;
  }

  /* =============== EKRANLAR =============== */
  const V = {};

  const FAQS = [
    ['Ustaworld nedir?', 'Toplulukların etkinlik duyurularını, sosyal içeriklerini ve sponsor ihtiyaçlarını paylaştığı; üyelerin keşfettiği ve katıldığı bir topluluk platformudur.'],
    ['Bir topluluğa nasıl katılırım?', 'Herkese açık topluluklara “Katıl” ile hemen üye olursun. Özel topluluklar yönetici onayı ister; gizli topluluklar yalnızca davetle görünür. Onay bekleyen isteklerini Topluluklar › İsteklerim sekmesinden görüp geri çekebilirsin.'],
    ['Ortak etkinlik nedir?', 'Birden fazla topluluğun birlikte düzenlediği etkinliklerdir. Her iki topluluğun üyeleri de etkinliği akışında görür ve katılabilir.'],
    ['Sponsor ihtiyacı nasıl yayınlanır?', 'Topluluk yöneticileri gönderi oluştururken “Sponsor ihtiyacı” türünü seçer; hedef miktar ve son tarih belirtir. Sponsorlar “Destek ol” ile katkı sunar.'],
    ['Gönderimi kimler görebilir?', 'Her gönderide görünürlüğü sen seçersin: Herkese açık, Topluluk üyeleri, Arkadaşlar veya Sadece ben. Yayınladıktan sonra düzenleyebilir ya da silebilirsin.'],
    ['Uygunsuz bir içeriği nasıl bildiririm?', 'Gönderinin ⋯ menüsünden “Bildir”i seç; sohbette mesajın altındaki bayrağa dokun. Bildirdiğin mesajı yalnızca site yönetimi görür. Bildirimler öncelik ve risk sınıfına göre moderatör kuyruğuna düşer; sonuç sana bildirilir.'],
    ['Bildirimleri nasıl azaltırım?', LIVE ? 'Bildirimler sayfasından istemediğin türleri kapatabilirsin.' : 'Bildirimler sayfasından tür bazında kapatabilir, sıklığı günlük/haftalık özete çevirebilir ve sessiz saatleri açabilirsin.'],
    ['Verilerimi indirebilir miyim?', 'Evet. Ayarlar › Veri kontrolleri bölümünden tüm verilerini indirebilir veya hesabını kapatabilirsin.']
  ];

  /* ---------- açılış: tanıtım sayfası kaldırıldı; eski bağlantılar giriş ekranına gider ---------- */
  V.hosgeldin = () => { location.replace(window.Auth.isAuthed() ? '#/akis' : '#/giris'); return { title: 'Giriş yap', layout: 'bare', html: '' }; };

  /* ---------- giriş & kayıt ---------- */
  function authShell(inner, side) {
    return `<div class="auth-wrap">
      <aside class="auth-side">
        <a class="brand" href="#/giris">${K.logo()}${K.wordmark()}</a>
        <div class="auth-side-body">${side}</div>
      </aside>
      <div class="auth-main"><div class="auth-card">${inner}</div></div>
    </div>`;
  }
  const authSideDefault = () => `
    <h2>Topluluğunun etkinlikleri, tek hesapta.</h2>
    <ul class="auth-points">
      <li>${icon('calendar')}<span><b>Etkinliklere katıl</b>Katılımını bildir, hatırlatma al.</span></li>
      <li>${icon('users')}<span><b>Topluluklarınla senkron kal</b>Üye olduğun toplulukların duyuruları akışında.</span></li>
      <li>${icon('shield')}<span><b>Gizliliğin senin elinde</b>Kim neyi görür, sen seçersin.</span></li>
    </ul>
    ${state.events.length ? `<div class="auth-mini">${dateBlock(state.events[0].start)}<div><b>${esc(state.events[0].title)}</b><span>${num(state.events[0].going)} katılımcı · ortak etkinlik</span></div></div>` : ''}`;
  const pwField = (id, name, label, ac, extra = '') => `<div class="field"><label for="${id}">${label}</label><div class="pw-wrap"><input class="input" type="password" id="${id}" name="${name}" autocomplete="${ac}" required maxlength="128" aria-describedby="${id}-err"${extra}><button type="button" class="pw-toggle" data-action="toggle-pw" data-for="${id}" aria-label="Şifreyi göster" aria-pressed="false">${icon('eye', 'ico-sm')}</button></div><span class="field-error" id="${id}-err" role="alert"></span></div>`;

  V.giris = () => {
    return {
      title: 'Giriş yap', layout: 'bare',
      html: authShell(`
        <div class="stack" style="gap:6px"><h1>Giriş yap</h1><p class="muted">Hesabın yok mu? <a class="link" href="#/kayit">Kayıt ol</a></p></div>
        <form class="stack-lg" data-form="login" novalidate>
          <div class="field"><label for="lg-id">E-posta veya kullanıcı adı</label><input class="input" id="lg-id" name="id" autocomplete="username" required maxlength="254" autocapitalize="none" spellcheck="false" aria-describedby="lg-id-err"><span class="field-error" id="lg-id-err" role="alert"></span></div>
          ${pwField('lg-pass', 'password', 'Şifre', 'current-password')}
          <div class="row-between" style="flex-wrap:wrap"><label class="check"><input type="checkbox" name="remember" id="lg-remember"> Beni hatırla <span class="xs muted">(30 gün)</span></label><button type="button" class="link small" data-action="forgot-password">Şifremi unuttum</button></div>
          <div class="form-alert" id="lg-alert" role="alert" hidden></div>
          <button class="btn btn-primary btn-lg btn-block">Giriş yap</button>
        </form>
        <div class="or"><span>veya</span></div>
        <div class="stack">
          ${window.Auth.sampleOpen() ? `<button type="button" class="btn btn-block" data-action="sample-login">${icon('user', 'ico-sm')}Örnek hesapla giriş yap</button>` : ''}
          <button type="button" class="btn btn-ghost btn-block" data-action="enter-demo" data-role="uye">Hesapsız demoya göz at</button>
        </div>
        <p class="xs muted" style="text-align:center;margin:0"><a class="link" href="#/sss">Sık sorulan sorular</a> · <a class="link" href="#/hakkimizda">Hakkımızda</a> · <a class="link" href="#/gizlilik">Aydınlatma metni</a></p>`, authSideDefault())
    };
  };

  // E-postaya giden 6 haneli kod: kayıt, ilk girişte doğrulama ve şifre sıfırlama
  function verifyStep(p) {
    const mins = Math.max(0, Math.ceil((p.exp - Date.now()) / 60000)), reset = p.kind === 'reset';
    const lead = reset ? `<b>${esc(p.email)}</b> için bir hesap varsa kayıtlı e-postasına 6 haneli bir kod gönderdik.` : `<b>${esc(p.email)}</b> adresine 6 haneli bir doğrulama kodu gönderdik.`;
    return `
      <div class="stack" style="gap:6px"><h1>${reset ? 'Yeni şifre belirle' : 'E-postanı doğrula'}</h1>
        <p class="muted">${lead} ${mins > 0 ? `Kod ${mins} dakika daha geçerli.` : 'Kodun süresi doldu; yeni kod iste.'}</p></div>
      <div class="callout">${icon('info')}<span>İleti birkaç dakika içinde gelmezse <b>istenmeyen (spam)</b> klasörüne bak.${p.kind === 'verify' ? ' Hesabın e-posta doğrulamasından önce açılmış; bu adım yalnızca bir kez istenir.' : ''}</span></div>
      <form class="stack-lg" data-form="${reset ? 'reset-password' : 'verify-code'}" novalidate>
        <div class="field"><label for="vc-code">${reset ? 'E-postana gelen kod' : 'Doğrulama kodu'}</label><input class="input verify-input" id="vc-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="••••••" required aria-describedby="vc-code-err"><span class="field-error" id="vc-code-err" role="alert"></span></div>
        ${reset ? pwField('vc-pass', 'password', 'Yeni şifre', 'new-password', ' minlength="8"') + pwField('vc-confirm', 'confirm', 'Yeni şifre (tekrar)', 'new-password') : ''}
        ${reset ? '' : `<p class="xs muted" style="margin:0">Kalan deneme: ${+p.triesLeft}</p>`}
        <button class="btn btn-primary btn-lg btn-block">${reset ? 'Şifreyi değiştir ve giriş yap' : p.kind === 'verify' ? 'Doğrula ve giriş yap' : 'Doğrula ve hesabı oluştur'}</button>
      </form>
      <div class="row-between" style="flex-wrap:wrap;gap:8px">
        <button type="button" class="btn btn-ghost btn-sm" data-action="code-resend">${icon('refresh', 'ico-sm')}Kodu yeniden gönder</button>
        <button type="button" class="link small" data-action="code-cancel">${p.kind === 'register' ? 'E-postayı değiştir' : 'Vazgeç'}</button>
      </div>`;
  }
  V.kayit = () => {
    const a = window.Auth.account();
    const pend = window.Auth.pendingRegister && window.Auth.pendingRegister();
    if (pend) return { title: pend.kind === 'reset' ? 'Yeni şifre belirle' : 'E-postanı doğrula', layout: 'bare', html: authShell(verifyStep(pend), authSideDefault()) };
    return {
      title: 'Kayıt ol', layout: 'bare',
      html: authShell(`
        <div class="stack" style="gap:6px"><h1>Hesap oluştur</h1><p class="muted">Zaten hesabın var mı? <a class="link" href="#/giris">Giriş yap</a></p></div>
        ${a && window.Auth.isAuthed() ? `<div class="callout">${icon('info')}<span>Şu an <b>${esc(a.email)}</b> hesabıyla oturumun açık. Yeni hesap oluşturursan bu oturum kapanır; eski hesabın silinmez.</span></div>` : ''}
        <form class="stack-lg" data-form="register" novalidate>
          <div class="form-grid">
            <div class="field"><label for="rg-name">Ad soyad</label><input class="input" id="rg-name" name="name" autocomplete="name" required maxlength="40" aria-describedby="rg-name-err"><span class="field-error" id="rg-name-err" role="alert"></span></div>
            <div class="field"><label for="rg-username">Kullanıcı adı</label><input class="input" id="rg-username" name="username" autocomplete="username" required maxlength="20" autocapitalize="none" spellcheck="false" placeholder="ornek_ad" aria-describedby="rg-username-err"><span class="field-error" id="rg-username-err" role="alert"></span></div>
            <div class="field full"><label for="rg-email">Uludağ Üniversitesi e-postan</label><input class="input" type="email" id="rg-email" name="email" autocomplete="email" required maxlength="254" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="032190045@ogr.uludag.edu.tr" aria-describedby="rg-email-hint rg-email-err"><span class="xs muted" id="rg-email-hint">Öğrenciler <b>numara@ogr.uludag.edu.tr</b>, akademik ve idari personel <b>ad@uludag.edu.tr</b> ile kaydolur.</span><span class="field-error" id="rg-email-err" role="alert"></span></div>
            <div class="field"><label for="rg-city">Şehir</label><input class="input" id="rg-city" name="city" autocomplete="address-level2" maxlength="30" placeholder="Bursa"></div>
            <div class="field"><span class="label">Hesap türü</span><div class="rg-kind" id="rg-kind" aria-live="polite">${icon('info', 'ico-sm')}E-postana göre belirlenir</div></div>
          </div>
          <fieldset class="club-box stack" id="rg-club-box">
            <legend>Kulüp başvurusu</legend>
            <p class="small muted" style="margin:0">Başvurun seçtiğin kulübün yöneticisine gider. Yönetici bilgilerine bakıp onaylayınca kulübe üye olursun.</p>
            <div class="seg" role="radiogroup" aria-label="Öğrenim durumu"><label class="seg-opt"><input type="radio" name="grad" value="" data-change="rg-grad" checked><span>Öğrenciyim</span></label><label class="seg-opt"><input type="radio" name="grad" value="1" data-change="rg-grad"><span>Mezunum</span></label></div>
            <p class="small muted" id="rg-grad-note" style="margin:0" hidden>Mezuniyetin şimdilik doğrulanmıyor; kulüp yetkililerine “beyan, doğrulanmadı” notuyla gösterilir. Kulüp seçtiysen başvurun kulüp liderine iletilir; seçmezsen kulüplere sonra da başvurabilirsin.</p>
            <div class="form-grid">
              <div class="field full"><label for="rg-club" id="rg-club-label">Kulüp</label><select class="select" id="rg-club" name="club" aria-describedby="rg-club-err"><option value="">Kulüp seç…</option>${Object.values(state.communities).filter((c) => c.type !== 'Gizli').map((c) => `<option value="${esc(c.id)}">${esc(c.name)} · ${esc(c.category)}</option>`).join('')}</select><span class="field-error" id="rg-club-err" role="alert"></span></div>
              <div class="field"><label for="rg-dept">Okul / bölüm</label><input class="input" id="rg-dept" name="dept" maxlength="60" aria-required="true" placeholder="Uludağ Üni. · Bilgisayar Müh." aria-describedby="rg-dept-err"><span class="field-error" id="rg-dept-err" role="alert"></span></div>
              <div class="field" id="rg-gradYear-box" hidden><label for="rg-gradYear">Mezuniyet yılı</label><input class="input" id="rg-gradYear" name="gradYear" maxlength="4" inputmode="numeric" autocomplete="off" placeholder="2022" aria-describedby="rg-gradYear-err"><span class="field-error" id="rg-gradYear-err" role="alert"></span></div>
              <div class="field full"><label for="rg-note">Kendini kısaca tanıt <span class="muted">(isteğe bağlı)</span></label><textarea class="textarea" id="rg-note" name="note" rows="3" maxlength="300" placeholder="İlgi alanların, kulüpte ne yapmak istediğin…" aria-describedby="rg-note-err"></textarea><span class="field-error" id="rg-note-err" role="alert"></span></div>
            </div>
          </fieldset>
          ${pwField('rg-pass', 'password', 'Şifre', 'new-password', ' minlength="8"')}
          <div class="strength" id="rg-strength" aria-live="polite"><div class="strength-bar"><i></i><i></i><i></i><i></i><i></i></div><span>En az 8 karakter; harf ve rakam içermeli.</span></div>
          ${pwField('rg-confirm', 'confirm', 'Şifre (tekrar)', 'new-password')}
          <div class="field"><label class="check" style="align-items:flex-start"><input type="checkbox" name="consent" id="rg-consent" aria-describedby="rg-consent-err"><span><a class="link" href="#/gizlilik" target="_blank" rel="noopener">Kişisel verilerin korunması aydınlatma metnini ve kullanım kurallarını</a> okudum; kurallara uymayı kabul ediyorum.</span></label><span class="field-error" id="rg-consent-err" role="alert"></span></div>
          <button class="btn btn-primary btn-lg btn-block">Hesabı oluştur</button>
        </form>`, authSideDefault())
    };
  };

  /* ---------- ana sayfa / akış ---------- */
  V.akis = () => {
    let posts = state.posts.slice();
    const f = UI.feedFilter;
    if (f === 'takip') posts = posts.filter((p) => p.all || (p.community && C(p.community)?.joined) || (p.author.kind === 'page' && P(p.author.id)?.following) || p.author.id === state.me || state.connections.friends.includes(p.author.id));
    if (f === 'etkinlik') posts = posts.filter((p) => p.type === 'event');
    if (f === 'duyuru') posts = posts.filter((p) => p.type === 'announcement');
    if (f === 'sponsor') posts = posts.filter((p) => p.type === 'sponsor');
    if (UI.feedSort === 'yeni') posts.sort((a, b) => b.ts - a.ts);
    else {
      // Önerilen: etkileşim / yaş; ilgi alanındaki gönderiler öne geçer, kendi yeni gönderin en üstte kalır
      const score = (p) => (isMine(p) && Date.now() - p.ts < 30 * 60000 ? 1e6 : 0) + (p.all && Date.now() - p.ts < 7 * 864e5 ? 1e5 : 0) + (p.likes + p.shares * 2 + (K.forMe(K.postKeys(p)) ? 4 : 0)) / Math.pow((Date.now() - p.ts) / 3600000 + 2, 1.2);
      posts.sort((a, b) => score(b) - score(a));
    }
    const stories = state.stories.filter((s) => !s.hidden).sort((a, b) => (a.muted - b.muted) || (a.seen - b.seen));
    return {
      title: 'Ana sayfa',
      html: `
      <h1 class="sr-only">Ana sayfa · Haber akışı</h1>
      ${stories.length ? `<section class="card edge" aria-label="Topluluk hikâyeleri">
        <div class="stories">
          ${stories.map((s) => { const c = C(s.community); return `<button class="story-btn" data-action="open-story" data-id="${s.id}" aria-label="${esc(c.name)} hikâyesi${s.seen ? ' (izlendi)' : ''}${s.muted ? ' (sessize alındı)' : ''}" style="${s.muted ? 'opacity:.5' : ''}"><span class="story-ring ${s.seen ? 'seen' : ''}">${avatar({ ...c, kind: 'community' }, 'lg')}</span><span class="ellipsis">${esc(s.label)}</span></button>`; }).join('')}
        </div>
      </section>` : ''}
      <section class="card edge composer" aria-label="Gönderi oluştur">
        <div class="row">${avatar({ ...me(), kind: 'user' }, 'md')}<button class="composer-input" data-action="compose">Aklından neler geçiyor, ${esc(me().name.split(' ')[0])}?</button></div>
      </section>
      ${interestAsk()}
      <div class="feed-filter">
        ${chips([['tumu', 'Tümü'], ['takip', 'Takip ettiklerim'], ['etkinlik', 'Etkinlikler'], ['duyuru', 'Duyurular'], ['sponsor', 'Sponsor ihtiyaçları']], f, 'feed-filter')}
        <label class="sr-only" for="feed-sort">Sıralama</label>
        <select class="select" id="feed-sort" data-change="feed-sort" style="width:auto;min-height:36px;padding-top:4px;padding-bottom:4px;font-size:13px;flex:none">
          <option value="onerilen" ${UI.feedSort === 'onerilen' ? 'selected' : ''}>Önerilen</option>
          <option value="yeni" ${UI.feedSort === 'yeni' ? 'selected' : ''}>En yeni</option>
        </select>
      </div>
      ${posts.length ? feedWithAds(posts, f) : window.Sync.pending() ? '<div class="card card-pad muted" role="status">Gönderiler yükleniyor…</div>' : `<div class="card">${empty('layers', 'Bu filtrede gönderi yok', 'Başka bir filtre seç veya yeni topluluklara katıl.')}</div>`}
      <p class="muted small" style="text-align:center;padding:16px">Hepsi bu kadar.</p>`,
      after() { if (UI.watchAds) UI.watchAds(); }
    };
  };

  // Her 4 gönderiden sonra onaylı bir reklam (rastgele sırada; hepsi bir kez gösterilmeden tekrar etmez); yalnızca Tümü ve Takip ettiklerim akışında
  function feedWithAds(posts, f) {
    const ads = ['tumu', 'takip'].includes(f) ? K.liveAds().sort((a, b) => luckOf(a.id) - luckOf(b.id)) : [];
    let k = 0;
    return posts.map((p, i) => { let h = postCard(p); if (ads.length && (i + 1) % 4 === 0) { const ad = ads[k++ % ads.length]; if (!LIVE) ad.views = (ad.views || 0) + 1; h += adCard(ad); } return h; }).join('');
  }
  function adCard(ad, preview = false) {
    const pg = P(ad.page) || { name: 'Sponsor', hue: 0 };
    return `<article class="card post ad-card" ${preview ? '' : `data-ad="${esc(ad.id)}"`} aria-label="${esc(pg.name)} reklamı">
      <header class="post-head">${avatar({ ...pg, kind: 'page' }, 'md')}<div class="post-who"><div class="row" style="gap:6px"><a class="name" href="#/sayfa/${esc(ad.page)}">${esc(pg.name)}</a>${verified(pg.verified)}</div><div class="post-meta"><span class="ad-label">Sponsorlu</span></div></div></header>
      <div class="post-body"><b>${esc(ad.title)}</b><br>${esc(ad.text)}</div>
      <div class="ad-media">${media({ scene: ad.scene || pg.scene || 'city' })}</div>
      <div class="ad-foot"><span class="small muted ellipsis">${esc(adHost(ad.url))}</span>${preview ? `<span class="btn btn-sm btn-primary" aria-hidden="true">${esc(ad.cta)}</span>` : `<button class="btn btn-sm btn-primary" data-action="ad-open" data-id="${esc(ad.id)}">${esc(ad.cta)}${icon('arrowRight', 'ico-sm')}</button>`}</div>
    </article>`;
  }
  const adHost = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  V.adCard = adCard;

  /* ---------- ilgi alanları ---------- */
  const tagUrl = (t) => '#/kesfet?q=' + encodeURIComponent('#' + t);
  const cap = (t) => t.charAt(0).toLocaleUpperCase('tr') + t.slice(1);
  // Bir kez sorulur; "Şimdi değil" denirse tekrar çıkmaz, profilden açılır
  function interestAsk() {
    if (state.interests || window.Sync.pending() || K.isBrand() || K.siteAdmin()) return '';
    return `<section class="card card-pad stack int-ask"><div><h2 style="font-size:16px">Nelerle ilgileniyorsun?</h2><p class="small muted" style="margin:2px 0 0">Birkaç konu seç; akışında ve Keşfet’te önce onlar görünsün.</p></div><div class="btn-row"><button class="btn btn-primary" data-action="interests">${icon('sparkle', 'ico-sm')}Konuları seç</button><button class="btn btn-ghost" data-action="interests-skip">Şimdi değil</button></div></section>`;
  }
  // Yalnızca kişinin kendi profilinde görünür
  function interestCard(posts) {
    const l = K.interests(), st = K.tagStats(posts).slice(0, 8);
    return `<section class="card card-pad stack"><div class="row-between" style="gap:8px"><h2 style="font-size:16px">İlgi alanlarım</h2><button class="btn btn-sm" data-action="interests">${icon('edit', 'ico-sm')}${l.length ? 'Düzenle' : 'Seç'}</button></div>
      ${l.length ? `<div class="row" style="flex-wrap:wrap;gap:8px">${l.map((t) => `<a class="chip" href="${tagUrl(t)}">#${esc(t)}</a>`).join('')}</div>` : '<p class="small muted" style="margin:0">Seçtiğin konular akışında ve Keşfet’te öne çıkar.</p>'}
      ${st.length ? `<h3 style="font-size:15px;margin:8px 0 0">Paylaşımlarındaki hashtagler</h3>${hbars(st.map((x) => ['#' + x.tag, x.n, `${num(x.likes)} beğeni`]), ' paylaşım')}` : ''}
      <span class="xs muted">${icon('lock', 'ico-sm')} Bu bölümü yalnızca sen görürsün.</span></section>`;
  }

  /* ---------- keşfet & arama ---------- */
  function discoverResults(tab) {
    const d = UI.discover;
    const raw = d.q.trim();
    const q = lower(raw.replace(/^#/, ''));
    // "#kamp" yalnızca hashtag, etiket ve kategoriye bakar; düz kelime her yerde aranır
    const tagQ = raw[0] === '#' ? K.fold(q) : '';
    const hit = (...fields) => !q || (!tagQ && fields.some((x) => lower(x).includes(q)));
    const tagged = (keys) => !!tagQ && keys.some((k) => k.startsWith(tagQ));
    const mineT = K.interests();
    const topicOk = (keys) => !d.topic || K.onTopic(keys, d.topic === 'me' ? mineT : [d.topic]);
    const first = (keysOf) => (a, b) => K.forMe(keysOf(b)) - K.forMe(keysOf(a));       // ilgi alanındakiler önce
    const now = Date.now();
    const inDate = (ts, future) => {
      if (d.date === 'all') return true;
      const span = d.date === 'week' ? 7 : 30;
      return future ? ts - now <= span * 86400000 && ts >= now - 86400000 : now - ts <= span * 86400000;
    };
    const locOk = (city) => d.loc === 'all' || city === d.loc;
    const privOk = (t) => d.priv === 'all' || t === d.priv;

    const comms = Object.values(state.communities).filter((c) => (c.type !== 'Gizli' || c.joined) && (hit(c.name, c.desc, c.category, c.tags.join(' ')) || tagged(K.commKeys(c))) && topicOk(K.commKeys(c)) && locOk(c.city) && privOk(c.type)).sort(first(K.commKeys));
    const topl = comms;
    const pages = openPages().filter((p) => (hit(p.name, p.desc, p.category) || tagged(K.words(p.category))) && topicOk(K.words(p.category)) && locOk(p.city));
    const posts = state.posts.filter((p) => {
      const a = entity(p.author);
      if (!hit(p.text, a?.name, p.community ? C(p.community).name : '') && !tagged(K.hashtags(p.text).map(K.fold))) return false;
      if (!topicOk(K.postKeys(p))) return false;
      if (!inDate(p.ts, false)) return false;
      if (d.priv !== 'all' && p.visibility !== d.priv) return false;
      return true;
    }).sort(first(K.postKeys));
    const events = state.events.filter((e) => (hit(e.title, e.location, e.category, e.desc) || tagged(K.eventKeys(e))) && topicOk(K.eventKeys(e)) && inDate(e.start, true) && (d.loc === 'all' || e.location.includes(d.loc))).sort(first(K.eventKeys));

    const commRow = (c) => `<div class="list-item">${avatar({ ...c, kind: 'community' }, 'md')}<a class="grow" href="#/topluluk/${c.id}"><b>${esc(c.name)}</b><span>${num(c.members)} üye · ${esc(c.type)} · ${esc(c.city)}${LIVE ? '' : ` · ${Math.max(1, (c.members % 17))} tanıdık üye`}</span></a><div class="btn-row">${joinButton(c, true)}</div></div>`;
    const pageRow = (p) => `<div class="list-item">${avatar({ ...p, kind: 'page' }, 'md')}<a class="grow" href="#/sayfa/${p.id}"><b>${esc(p.name)} ${verified(p.verified)}</b><span>${esc(p.category)} · ${num(p.followers)} takipçi</span></a><div class="btn-row"><button class="btn btn-sm ${p.following ? 'btn-success' : 'btn-soft'}" data-action="follow-page" data-id="${p.id}">${p.following ? 'Takip ediliyor' : 'Takip et'}</button></div></div>`;
    const eventRow = (e) => `<a class="event-row" href="#/etkinlik/${e.id}">${dateBlock(e.start)}<span class="grow"><b class="ellipsis" style="display:block">${esc(e.title)}</b><span class="small muted">${fmt.time(e.start)} · ${esc(e.location)} · ${num(e.going)} katılımcı</span></span>${icon('chevronRight')}</a>`;
    const section = (title, count, body, more) => `<section class="card"><div class="card-head"><h2>${title} <span class="muted small">(${count})</span></h2>${more ? `<a class="link small" href="#/kesfet?tab=${more}&q=${encodeURIComponent(raw)}">Tümü</a>` : ''}</div><div class="list" style="margin-top:6px">${body}</div></section>`;

    if (tab === 'topluluklar') return topl.length ? `<section class="card"><div class="list">${topl.map(commRow).join('')}</div></section>` : `<div class="card">${empty('search', 'Sonuç bulunamadı', 'Farklı bir kelime veya filtre dene.')}</div>`;
    if (tab === 'sayfalar') return pages.length ? `<section class="card"><div class="list">${pages.map(pageRow).join('')}</div></section>` : `<div class="card">${empty('search', 'Sonuç bulunamadı', 'Farklı bir kelime veya filtre dene.')}</div>`;
    if (tab === 'etkinlikler') return events.length ? `<section class="card"><div class="list">${events.map(eventRow).join('')}</div></section>` : `<div class="card">${empty('calendar', 'Etkinlik bulunamadı', 'Tarih veya konum filtresini genişlet.')}</div>`;
    if (tab === 'gonderiler') return posts.length ? posts.map(postCard).join('') : `<div class="card">${empty('search', 'Gönderi bulunamadı', 'Anahtar kelimeyi veya tarih aralığını değiştir.')}</div>`;

    const total = topl.length + pages.length + posts.length + events.length;
    if (!total) return `<div class="card">${empty('search', raw ? `“${esc(raw)}” için sonuç yok` : 'Bu konuda henüz paylaşım yok', raw ? 'Yazımı kontrol et ya da daha genel bir kelime dene.' : 'Başka bir konu seç ya da bu konuda ilk paylaşımı sen yap.')}</div>`;
    return [
      topl.length ? section('Topluluklar', topl.length, topl.slice(0, 3).map(commRow).join(''), 'topluluklar') : '',
      events.length ? section('Etkinlikler', events.length, events.slice(0, 3).map(eventRow).join(''), 'etkinlikler') : '',
      pages.length ? section('Sayfalar', pages.length, pages.slice(0, 3).map(pageRow).join(''), 'sayfalar') : '',
      posts.length ? `<h2 class="card-title pad-x" style="margin:20px 4px 0">Gönderiler (${posts.length})</h2>` + posts.slice(0, 3).map(postCard).join('') : ''
    ].join('');
  }
  V.discoverResults = discoverResults;

  V.kesfet = (r) => {
    const tab = r.q.get('tab') || 'tumu';
    if (r.q.has('q')) UI.discover.q = r.q.get('q');
    const d = UI.discover;
    const sel = (key, label, opts) => `<label class="field" style="flex:1;min-width:140px"><span class="sr-only">${label}</span><select class="select" data-change="discover-filter" data-key="${key}" aria-label="${label}">${opts.map(([v, l]) => `<option value="${v}" ${d[key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
    const trending = K.trends(), own = K.interests(), known = K.TOPICS.map((t) => t.tag);
    if (d.topic === 'me' && !own.length) d.topic = '';
    const topics = own.concat(known.filter((t) => !own.some((x) => K.fold(x) === K.fold(t))));
    return {
      title: 'Keşfet',
      html: `
      <div class="page-head"><div><h1>Keşfet ve ara</h1><p>Topluluk, gönderi, sayfa ve etkinlik araması tek noktadan.</p></div></div>
      <section class="card card-pad stack">
        <form class="top-search" style="max-width:none;height:50px;margin:0" data-form="discover" role="search">
          ${icon('search')}<input type="search" name="q" id="discover-q" value="${esc(d.q)}" placeholder="Kamp ekipmanları, topluluklar veya etkinlikler ara…" aria-label="Ara" autocomplete="off">
        </form>
        <div class="row" style="flex-wrap:wrap;gap:8px">
          ${sel('date', 'Tarih', [['all', 'Her zaman'], ['week', 'Bu hafta'], ['month', 'Bu ay']])}
          ${sel('loc', 'Konum', [['all', 'Tüm şehirler'], ['Bursa', 'Bursa'], ['İstanbul', 'İstanbul'], ['İzmir', 'İzmir'], ['Ankara', 'Ankara']])}
          ${sel('priv', 'Gizlilik', [['all', 'Tüm gizlilik'], ['Herkese açık', 'Herkese açık'], ['Topluluk üyeleri', 'Topluluk üyeleri']])}
        </div>
        <div class="row" style="gap:8px"><div class="grow" style="min-width:0">${chips([['', 'Tümü'], ...(own.length ? [['me', 'Senin için']] : []), ...topics.map((t) => [t, esc(cap(t))])], d.topic, 'discover-topic')}</div><button type="button" class="icon-btn" data-action="interests" aria-label="İlgi alanlarını düzenle" title="İlgi alanlarını düzenle">${icon('edit', 'ico-sm')}</button></div>
        ${!d.q && trending.length ? `<div class="row" style="flex-wrap:wrap;gap:8px"><span class="small muted">Gündemde:</span>${trending.map((t) => `<a class="chip" href="${tagUrl(t.tag)}">#${esc(t.tag)} <span class="muted">${t.n}</span></a>`).join('')}</div>` : ''}
      </section>
      ${interestAsk()}
      <section class="card" style="overflow:hidden">${tabs([['tumu', 'Tümü'], ['topluluklar', 'Topluluklar'], ['gonderiler', 'Gönderiler'], ['sayfalar', 'Sayfalar'], ['etkinlikler', 'Etkinlikler']], tab, '#/kesfet')}</section>
      <div id="discover-results" class="stack-lg" data-tab="${esc(tab)}">${discoverResults(tab)}</div>`
    };
  };

  /* ---------- topluluklar listesi ---------- */
  // Kişinin onay bekleyen istekleri: topluluk üyeliği, etkinlik kaydı ve proje
  function myRequests() {
    const at = state.myReqs || {}, out = [];
    Object.values(state.communities).filter((c) => c.requested && !c.joined).forEach((c) => out.push({ kind: 'Topluluk üyeliği', act: 'cancel-request', id: c.id, title: c.name, href: '#/topluluk/' + c.id, who: 'Topluluk yöneticisi onaylayacak', ts: at['c:' + c.id], av: avatar({ ...c, kind: 'community' }, 'md') }));
    state.events.filter((e) => e.start > Date.now() && (K.myRequest(e) || {}).status === 'pending').forEach((e) => out.push({ kind: 'Etkinlik kaydı', act: 'req-event', id: e.id, title: e.title, href: '#/etkinlik/' + e.id, who: `${fmt.short(e.start)} · düzenleyen topluluk onaylayacak`, ts: at['e:' + e.id] || K.myRequest(e).ts, av: dateBlock(e.start) }));
    (state.projects || []).filter((x) => (x.requests || []).includes(state.me)).forEach((x) => out.push({ kind: 'Proje', act: 'project-join', id: x.id, title: x.title, href: '#/proje/' + x.id, who: 'Proje lideri onaylayacak', ts: at['p:' + String(x.id).slice(1)], av: `<span class="av av-md sq tpl-ic">${icon('layers')}</span>` }));
    return out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }
  V.myRequests = myRequests;
  function requestsTab() {
    const list = myRequests();
    if (!list.length) return `<div class="card">${empty('clock', 'Bekleyen isteğin yok', 'Topluluk, etkinlik ya da projeye gönderdiğin katılım istekleri onaylanana kadar burada görünür.', '<a class="btn btn-primary" href="#/topluluklar?tab=kesfet">Toplulukları keşfet</a>')}</div>`;
    return `<section class="card"><div class="card-head"><h2>Onay bekleyen isteklerin <span class="muted small">(${list.length})</span></h2></div><div class="list" style="margin-top:6px">${list.map((x) => `<div class="list-item app-item">${x.av}<div class="grow stack" style="gap:4px;min-width:0"><div class="row" style="gap:8px;flex-wrap:wrap"><a href="${x.href}"><b>${esc(x.title)}</b></a><span class="badge amber">${icon('clock', 'ico-sm')}Onay bekliyor</span></div><span class="small muted">${x.kind} · ${x.who}</span>${x.ts ? `<span class="xs muted">${timeAgo(x.ts)} gönderildi</span>` : ''}</div><button class="btn btn-sm" data-action="${x.act}" data-id="${esc(x.id)}" aria-label="${esc(x.title)} isteğini geri çek">İsteği geri çek</button></div>`).join('')}</div></section>`;
  }
  V.topluluklar = (r) => {
    const tab = r.q.get('tab') || 'uyelik', waiting = myRequests().length;
    let list = Object.values(state.communities);
    if (tab === 'uyelik') list = list.filter((c) => c.joined);
    if (tab === 'kesfet') list = list.filter((c) => !c.joined && c.type !== 'Gizli');
    if (tab === 'yonetilen') list = K.isManager() ? list.filter((c) => K.MANAGED.includes(c.id)) : [];
    const card = (c) => `<article class="card ccard">
      ${media(K.safePhoto(c.cover) ? { src: c.cover, alt: c.name + ' kapak fotoğrafı' } : { scene: c.scene })}
      <div class="ccard-body">${avatar({ ...c, kind: 'community' }, 'lg')}
        <h3><a href="#/topluluk/${c.id}">${esc(c.name)}</a></h3>
        <div class="row small muted" style="gap:6px;flex-wrap:wrap"><span class="badge ${c.type === 'Herkese açık' ? 'green' : c.type === 'Özel' ? 'amber' : 'pink'}">${icon(c.type === 'Herkese açık' ? 'globe' : 'lock', 'ico-sm')}${esc(c.type)}</span><span>${num(c.members)} üye</span><span>· ${c.kind === 'grup' ? 'Grup' : 'Topluluk'}</span></div>
        <p class="small muted">${esc(c.desc)}</p>
      </div>
      <div class="ccard-foot">${joinButton(c, true)}<a class="btn btn-sm" href="#/topluluk/${c.id}">Görüntüle</a></div>
    </article>`;
    return {
      title: 'Topluluklar',
      html: `
      <div class="page-head"><div><h1>Topluluklar</h1><p>Ortak ilgi alanları etrafında içerik, tartışma ve etkinlik alanları.</p></div></div>
      <section class="card" style="overflow:hidden">${tabs([['uyelik', 'Üye olduklarım'], ['kesfet', 'Keşfet'], ...(K.isManager() ? [['yonetilen', 'Yönettiklerim']] : []), ['istekler', 'İsteklerim' + (waiting ? ` (${waiting})` : '')]], tab, '#/topluluklar')}</section>
      ${tab === 'istekler' ? requestsTab() : list.length ? `<div class="grid-cards">${list.map(card).join('')}</div>` : `<div class="card">${empty('users', 'Burada henüz bir şey yok', 'Keşfet sekmesinden ilgi alanına uygun topluluklara katıl.')}</div>`}
      <div class="callout pad-x">${icon('info')}<span><b>Topluluk türleri:</b> Herkese açık topluluklara doğrudan katılınır, özel topluluklar yönetici onayı ister, gizli topluluklar yalnızca davetle görünür.</span></div>`
    };
  };

  /* ---------- topluluk profili ---------- */
  V.topluluk = (r) => {
    const c = C(r.id);
    if (!c) return V.notfound();
    const tab = (r.q.get('tab') === 'departmanlar' ? '' : r.q.get('tab')) || 'gonderiler';   // kaldırılan sekmenin eski bağlantıları
    const base = '#/topluluk/' + c.id;
    const canSee = c.type === 'Herkese açık' || c.joined;
    const manage = K.isManager() && K.MANAGED.includes(c.id);
    let body = '';
    if (!canSee && ['gonderiler', 'medya'].includes(tab)) {
      body = `<div class="card">${empty('lock', 'Bu topluluk ' + lower(c.type), 'Gönderileri görmek için üye olman gerekiyor.', joinButton(c))}</div>`;
    } else if (tab === 'gonderiler') {
      const posts = state.posts.filter((p) => p.community === c.id || p.all);
      body = `${c.pinned ? `<div class="pinned">${icon('pin')}<div><b>Sabitlenmiş duyuru</b><p class="small">${esc(c.pinned)}</p></div></div>` : ''}
        ${K.canPostIn(c) ? `<section class="card edge composer"><div class="row">${avatar({ ...me(), kind: 'user' }, 'md')}<button class="composer-input" data-action="compose" data-community="${c.id}">${esc(c.name)} topluluğunda paylaş…</button></div></section>` : c.joined ? `<div class="callout">${icon('lock')}<span>Bu toplulukta yalnızca yönetici ve moderatörler paylaşım yapabilir.</span></div>` : ''}
        ${posts.length ? posts.map(postCard).join('') : `<div class="card">${empty('layers', 'Henüz gönderi yok', 'İlk paylaşımı sen yap.')}</div>`}`;
    } else if (tab === 'hakkinda') {
      const mods = c.moderators.map((id) => U(id)).filter(Boolean);
      const acs = (state.academics || []).filter((a) => a.communities.includes(c.id));
      body = `<section class="card card-pad stack-lg">
          <div class="stack"><h2 style="font-size:16px">Hakkında</h2><p>${esc(c.desc)}</p>
          <div class="stack small"><div class="meta-line">${icon(c.type === 'Herkese açık' ? 'globe' : 'lock')}<span><b>${esc(c.type)}</b> — ${c.type === 'Herkese açık' ? 'Herkes gönderileri görebilir.' : c.type === 'Özel' ? 'Yalnızca üyeler gönderileri görebilir; üyelik yönetici onayı ister.' : 'Yalnızca davetliler grubu görebilir.'}</span></div>
          <div class="meta-line">${icon('pin')}${esc(c.city)}</div><div class="meta-line">${icon('clock')}${esc(c.created)} yılından beri</div></div></div>
          <div class="stack"><h3 style="font-size:15px">Konu etiketleri</h3><div class="row" style="flex-wrap:wrap;gap:8px">${c.tags.map((t) => `<a class="chip" href="#/kesfet?q=${encodeURIComponent('#' + t)}">#${esc(t)}</a>`).join('')}</div></div>
          <div class="stack"><h3 style="font-size:15px">Topluluk kuralları</h3><ol style="margin:0;padding-left:20px;display:grid;gap:6px">${c.rules.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>
          <div class="stack"><h3 style="font-size:15px">Lider ve moderatörler</h3>${mods.map((u) => `<div class="row">${avatar({ ...u, kind: 'user' }, 'sm')}<a class="grow" href="#/kisi/${u.id}"><b class="small">${esc(u.name)}</b></a><span class="badge ${c.admins.includes(u.id) ? 'amber' : 'cyan'}">${c.admins.includes(u.id) ? 'Lider' : 'Moderatör'}</span></div>`).join('') || '<span class="small muted">Henüz lider atanmadı.</span>'}</div>
          ${acs.length ? `<div class="stack"><h3 style="font-size:15px">Akademik danışman</h3>${acs.map(acadRow).join('')}</div>` : ''}
        </section>`;
    } else if (tab === 'etkinlikler') {
      const evs = state.events.filter((e) => e.communities.includes(c.id)).sort((a, b) => a.start - b.start);
      body = evs.length ? `<section class="card"><div class="list">${evs.map((e) => `<a class="event-row" href="#/etkinlik/${e.id}">${dateBlock(e.start)}<span class="grow"><b style="display:block">${esc(e.title)}</b><span class="small muted">${fmt.time(e.start)} · ${esc(e.location)}${e.communities.length > 1 ? ' · Ortak etkinlik' : ''}</span></span>${e.start < Date.now() ? '<span class="badge">Geçmiş</span>' : e.attending ? '<span class="badge green">Katılıyorsun</span>' : ''}</a>`).join('')}</div></section>` : `<div class="card">${empty('calendar', 'Planlanmış etkinlik yok', 'Yeni etkinlikler burada görünür.')}</div>`;
      if (K.roleCan(c.id, 'event')) body = `<div class="btn-row pad-x"><button class="btn btn-primary" data-action="compose" data-type="event" data-community="${c.id}">${icon('plus')}Etkinlik oluştur</button></div>` + body;
    } else if (tab === 'medya') {
      const items = galleryItems().filter((g) => g.community === c.id);
      body = items.length ? `<div class="gallery">${items.map((g) => galleryTile(g, items)).join('')}</div>` : `<div class="card">${empty('image', 'Medya arşivi boş', 'Paylaşılan fotoğraflar burada toplanır.')}</div>`;
    } else if (tab === 'sponsorlar') {
      const sp = c.sponsors.map(P).filter(Boolean);
      const needs = state.needs.filter((n) => n.community === c.id);
      body = `<section class="card"><div class="card-head"><h2>Sponsorlar</h2></div><div class="list" style="margin-top:6px">${sp.length ? sp.map((p) => `<a class="list-item" href="#/sayfa/${p.id}">${avatar({ ...p, kind: 'page' }, 'md')}<span class="grow"><b>${esc(p.name)} ${verified(p.verified)}</b><span>${esc(p.category)}</span></span>${icon('chevronRight')}</a>`).join('') : `<div class="list-item muted">Henüz sponsor yok.</div>`}</div></section>
        <section class="card"><div class="card-head"><h2>İhtiyaçlar</h2>${K.roleCan(c.id, 'need') ? `<button class="btn btn-sm btn-soft" data-action="compose" data-type="sponsor" data-community="${c.id}">${icon('plus', 'ico-sm')}İhtiyaç ekle</button>` : ''}</div><div class="stack" style="padding:12px 16px 16px">${needs.length ? needs.map(needCard).join('') : '<span class="muted small">Açık ihtiyaç yok.</span>'}</div></section>`;
    }
    return {
      title: c.name,
      html: `
      <section class="card edge profile-head">
        <div class="cover-wrap">${media(K.safePhoto(c.cover) ? { src: c.cover, alt: c.name + ' kapak fotoğrafı' } : { scene: c.scene }, 'profile-cover')}${K.roleCan(c.id, 'profile') ? `<div class="cover-tools"><label class="btn btn-sm cover-btn">${icon('image', 'ico-sm')}${c.cover ? 'Kapağı değiştir' : 'Kapak fotoğrafı ekle'}<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="comm-photo" data-id="${c.id}" data-kind="cover"></label>${c.cover ? `<button class="btn btn-sm cover-btn" data-action="comm-photo-del" data-id="${c.id}" data-kind="cover">Kaldır</button>` : ''}</div>` : ''}</div>
        <div class="profile-info">
          <div class="av-wrap">${avatar({ ...c, kind: 'community' }, 'xl')}${K.roleCan(c.id, 'profile') ? `<label class="av-edit" title="Logoyu değiştir">${icon('image', 'ico-sm')}<span class="sr-only">Logoyu değiştir</span><input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="comm-photo" data-id="${c.id}" data-kind="photo"></label>` : ''}</div>
          <div class="grow"><h1>${esc(c.name)}</h1><p class="muted small">${esc(c.city)} · ${num(c.members)} üye · ${esc(c.type)} topluluk</p></div>
          <div class="profile-actions">${joinButton(c)}${K.canMessage() && (!LIVE || state.conversations.some((x) => x.community === c.id)) ? `<a class="btn" href="#/mesajlar${LIVE ? '/c-' + c.id : ''}">${icon('message', 'ico-sm')}Mesaj</a>` : ''}
            <div class="menu-wrap"><button class="btn" data-action="toggle-menu" data-menu="cm-${c.id}" aria-label="Diğer seçenekler" aria-haspopup="true" aria-expanded="false">${icon('more')}</button>
              <div class="popover" data-popover="cm-${c.id}" hidden><button data-action="copy-link" data-href="${base}">${icon('link')}Bağlantıyı kopyala</button><button data-action="report" data-kind="Topluluk" data-id="${c.id}">${icon('flag')}Topluluğu bildir</button>${manage && K.siteAdmin() ? `<hr><a href="#/yonetici?tab=topluluklar&c=${c.id}">${icon('shield')}Topluluğu yönet</a>` : manage ? `<hr>${K.roleCan(c.id, 'posting') ? `<button data-action="comm-settings" data-id="${c.id}">${icon('settings')}Topluluk ayarları</button>` : ''}<a href="#/yonetim">${icon('shield')}Yönetim paneli</a>` : ''}</div></div>
          </div>
        </div>
        ${tabs([['gonderiler', 'Gönderiler'], ['hakkinda', 'Hakkında'], ['etkinlikler', 'Etkinlikler'], ['medya', 'Medya'], ['sponsorlar', 'Sponsorlar']], tab, base)}
      </section>
      ${body}`
    };
  };

  /* ---------- etkinlikler ---------- */
  V.etkinlikler = (r) => {
    const tab = r.q.get('tab') || 'yaklasan';
    const now = Date.now();
    let evs = state.events.slice();
    if (tab === 'yaklasan') evs = evs.filter((e) => e.start >= now);
    if (tab === 'katildiklarim') evs = evs.filter((e) => e.attending || e.interested);
    if (tab === 'ortak') evs = evs.filter((e) => e.communities.length > 1);
    if (tab === 'gecmis') evs = evs.filter((e) => e.start < now);
    if (UI.eventCat !== 'Tümü') evs = evs.filter((e) => e.category === UI.eventCat);
    evs.sort((a, b) => tab === 'gecmis' ? b.start - a.start : a.start - b.start);
    if (tab !== 'gecmis') evs = promoTop('event', evs);
    const cats = ['Tümü', ...new Set(state.events.map((e) => e.category))];
    return {
      title: 'Etkinlikler',
      html: `
      <div class="page-head"><div><h1>Etkinlikler</h1><p>Topluluk etkinlikleri, ortak etkinlikler ve hatırlatmalar.</p></div>${K.commsFor('event').length ? `<button class="btn btn-primary" data-action="compose" data-type="event">${icon('plus')}Etkinlik oluştur</button>` : ''}</div>
      <section class="card" style="overflow:hidden">${tabs([['yaklasan', 'Yaklaşan'], ['katildiklarim', 'Katıldıklarım'], ['ortak', 'Ortak etkinlikler'], ['gecmis', 'Geçmiş']], tab, '#/etkinlikler')}</section>
      ${chips(cats.map((c) => [c, c]), UI.eventCat, 'event-cat')}
      ${evs.length ? `<div class="stack">${evs.map((e) => `<article class="card event-card">
          ${evMedia(e)}
          <div class="event-card-body">
            <div class="row" style="gap:6px;flex-wrap:wrap">${K.promoOf('event', e.id) ? `<span class="badge promo">${icon('sparkle', 'ico-sm')}Öne çıkan</span>` : ''}<span class="badge blue">${esc(e.category)}</span>${audienceBadge(e)}${e.communities.length > 1 ? '<span class="badge cyan">Ortak etkinlik</span>' : ''}${e.sponsors.length ? `<span class="badge pink">${icon('gift', 'ico-sm')}Sponsorlu</span>` : ''}</div>
            <h3><a href="#/etkinlik/${e.id}">${esc(e.title)}</a></h3>
            <div class="meta-line">${icon('calendar')}${fmt.full(e.start)} · ${fmt.time(e.start)}</div>
            <div class="meta-line">${icon('pin')}${esc(e.location)}</div>
            <div class="meta-line">${icon('users')}<span>${eventOrganizers(e)}</span></div>
            ${socialLinks(e)}
            ${capBar(e)}
            <div class="row" style="justify-content:flex-end">${rsvpButtons(e)}</div>
          </div></article>`).join('')}</div>` : `<div class="card">${empty('calendar', 'Etkinlik bulunamadı', 'Başka bir sekme ya da kategori seç.')}</div>`}`
    };
  };

  // Konum bağlantısı: verilen link (harita / çevrimiçi toplantı) ya da adresten harita araması
  function locLink(e) {
    const u = K.safeUrl(e.locLink);
    if (u) {
      const h = new URL(u).hostname;
      const label = /maps|goo\.gl|yandex|apple\.com/.test(h) || /\/maps/.test(u) ? 'Haritada aç' : /meet|zoom|teams|webex|discord/.test(h) ? 'Toplantıya katıl' : 'Bağlantıyı aç';
      const text = e.location ? esc(e.location) : label === 'Haritada aç' ? 'Konum' : 'Çevrimiçi etkinlik';
      return `${text} · <a class="link" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }
    return e.location ? `${esc(e.location)} · <a class="link" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(e.location)}" target="_blank" rel="noopener noreferrer">Haritada aç</a>` : 'Konum belirtilmedi';
  }
  // Öne çıkarma düğmesi: yayında → kalan gün; onayda → bekliyor; yoksa paket seçimi
  function promoBtn(kind, id, can) {
    if (!can) return '';
    const live = K.promoOf(kind, id), pend = K.promoPending(kind, id);
    if (live) return `<span class="badge promo">${icon('sparkle', 'ico-sm')}Öne çıkarıldı · ${Math.max(1, Math.ceil((live.until - Date.now()) / 86400000))} gün kaldı</span>`;
    if (pend) return `<span class="badge amber">${icon('clock', 'ico-sm')}Öne çıkarma onay bekliyor</span>`;
    return `<button class="btn" data-action="promo-open" data-kind="${kind}" data-id="${esc(id)}">${icon('sparkle', 'ico-sm')}Öne çıkar</button>`;
  }
  V.promoBtn = promoBtn;
  // Sosyal medya paylaşım linkleri: platform ikonunun yanında link (yalnızca bilinen platformlar, yeni sekmede açılır)
  function socialList(e) { return (e.social || []).map((s) => ({ s, ok: K.socialOf(s.url) })).filter((x) => x.ok); }
  function socialShort(url) { const u = new URL(url); const p = u.pathname.replace(/\/$/, ''); const t = u.hostname.replace(/^(www|m)\./, '') + p + (p.length < 10 ? u.search : ''); return t.length > 40 ? t.slice(0, 39) + '…' : t; }
  function socialChip(ok, full) {
    const p = K.SOCIALS[ok.net];
    return `<a class="soc-chip soc-${ok.net}" href="${esc(ok.url)}" target="_blank" rel="noopener noreferrer nofollow ugc" title="${esc(p.label)} paylaşımını yeni sekmede aç">${icon(p.icon || ok.net, 'ico-sm')}<span class="soc-name">${esc(p.label)}</span>${full ? `<span class="soc-url">${esc(socialShort(ok.url))}</span>` : ''}</a>`;
  }
  function socialLinks(e, full = false) {
    const list = socialList(e);
    return list.length ? `<div class="soc-links" aria-label="Sosyal medya paylaşımları">${list.map((x) => socialChip(x.ok, full)).join('')}</div>` : '';
  }
  // Düzenleyen topluluğun moderatör ve yöneticileri link ekler / kaldırır
  function socialManage(e) {
    if (!K.eventCan(e, 'event')) return '';
    const list = socialList(e);
    const left = K.SOCIAL_MAX - list.length;
    return `<section class="card card-pad stack" id="sosyal"><div><h2 class="row" style="font-size:16px;gap:6px">${icon('share', 'ico-sm')}Sosyal medya paylaşımları</h2><p class="small muted" style="margin:2px 0 0">Etkinlik fotoğraflarını sosyal medyada paylaştıysanız linkini ekleyin; etkinlik kartında platform ikonunun yanında görünür. İsteğe bağlı · en fazla ${K.SOCIAL_MAX} link.</p></div>
      ${list.length ? `<div class="soc-manage">${list.map(({ s, ok }) => `<div class="soc-row">${socialChip(ok, true)}<span class="xs muted soc-meta">${s.by && U(s.by) ? esc(s.by === state.me ? 'Sen' : U(s.by).name) + ' · ' : ''}${timeAgo(s.ts || Date.now())}</span><button type="button" class="btn btn-sm btn-ghost" data-action="social-del" data-e="${e.id}" data-id="${esc(s.id)}" aria-label="${esc(K.SOCIALS[ok.net].label)} linkini kaldır">${icon('trash', 'ico-sm')}Kaldır</button></div>`).join('')}</div>` : ''}
      ${left > 0 ? `<form class="soc-form" data-form="social-add" data-id="${e.id}" novalidate><label class="sr-only" for="soc-url">Paylaşım linki</label><input class="input" type="url" id="soc-url" name="url" maxlength="300" inputmode="url" placeholder="https://www.instagram.com/p/…" required aria-describedby="soc-url-err"><button class="btn btn-primary">${icon('link', 'ico-sm')}Link ekle</button><span class="field-error" id="soc-url-err" role="alert"></span></form><span class="xs muted">${Object.values(K.SOCIALS).map((p) => p.label).join(', ')} desteklenir.</span>` : `<span class="xs muted">En fazla ${K.SOCIAL_MAX} link eklenebilir; yenisi için birini kaldır.</span>`}
    </section>`;
  }
  V.socialLinks = socialLinks;
  const myResponse = (e) => (e.responses || []).find((x) => x.user === state.me);
  function eventFormCard(e) {
    if (!e.form) return '';
    const mine = myResponse(e);
    const past = e.start < Date.now();
    const full = !mine && +e.capacity > 0 && e.going >= e.capacity;
    const st = mine && K.needsApproval(e) ? ({ pending: ' · onay bekliyor', approved: ' · onaylandı', rejected: ' · onaylanmadı' })[mine.status || 'approved'] : '';
    return `<section class="card card-pad stack"><div class="row-between" style="flex-wrap:wrap;gap:10px"><div><h2 style="font-size:16px">Kayıt formu</h2><p class="small muted" style="margin:0">${mine ? `Formu doldurdun · ${timeAgo(mine.ts)}${st}` : past ? 'Etkinlik tamamlandı; kayıtlar kapandı.' : full ? 'Kontenjan doldu; yeni kayıt alınmıyor.' : K.needsApproval(e) ? 'Katılmak için kısa bir form doldur; topluluk onaylayınca kaydın kesinleşir.' : 'Katılmak için kısa bir form doldurman gerekiyor.'}</p></div>${past || full || (mine && mine.status === 'rejected') ? '' : `<button class="btn ${mine ? '' : 'btn-primary'}" data-action="form-open" data-id="${e.id}">${icon(mine ? 'edit' : 'file', 'ico-sm')}${mine ? 'Yanıtını güncelle' : 'Formu doldur'}</button>`}</div></section>`;
  }
  function formColumns(e) {
    return [['name', 'Ad soyad'], ['email', 'E-posta'], ...(e.form ? [...e.form.fields.filter((k) => K.FORM_FIELDS[k]).map((k) => [k, K.FORM_FIELDS[k]]), ...e.form.questions.map((q) => [q.id, q.label])] : [])];
  }
  const REG = { pending: ['amber', 'Bekliyor'], approved: ['green', 'Onaylandı'], rejected: ['', 'Reddedildi'] };
  function eventResponses(e) {
    const appr = K.needsApproval(e);
    if (!(e.form || appr || !K.eventMan(e, 'regs')) || !K.canSeeResponses(e)) return '';
    const all = (e.responses || []).slice().sort((a, b) => b.ts - a.ts);
    const cnt = { pending: 0, approved: 0, rejected: 0 }; all.forEach((r) => { cnt[r.status || 'approved'] = (cnt[r.status || 'approved'] || 0) + 1; });
    const f = appr && ['pending', 'approved', 'rejected'].includes(UI.regFilter) ? UI.regFilter : 'all';
    const rs = f === 'all' ? all : all.filter((r) => (r.status || 'approved') === f);
    const past = e.start < Date.now();
    const cols = formColumns(e);
    const acts = (r) => { const st = r.status || 'approved'; return `<div class="btn-row" style="flex-wrap:nowrap">${st !== 'approved' ? `<button class="btn btn-sm btn-primary" data-action="reg-ok" data-e="${e.id}" data-r="${r.id}">${icon('check', 'ico-sm')}Onayla</button>` : ''}${st !== 'rejected' ? `<button class="btn btn-sm" data-action="reg-no" data-e="${e.id}" data-r="${r.id}">${st === 'approved' ? 'Kaydı iptal et' : 'Reddet'}</button>` : ''}</div>`; };
    const showAct = appr && !past;
    // Başvuranın gerçek hesabı: formdaki ad ve e-posta kişinin kendi beyanıdır
    const acct = all.some((r) => r.srv);
    const who = (r) => { const u = U(r.user); return u ? `<td><b>${esc(u.name)}</b><br><span class="xs muted">@${esc(u.handle)}${u.studentNo ? ' · ' + esc(u.studentNo) : ''}</span></td>` : '<td>—</td>'; };
    const secs = K.eventMan(e, 'regs') ? '' : ' ve etkinlik ekibi';
    return `<section class="card" id="kayitlar"><div class="card-head" style="flex-wrap:wrap;gap:10px"><div><h2>${appr ? 'Katılım istekleri' : 'Kayıt yanıtları'} <span class="muted">(${all.length})</span></h2><span class="small muted">${appr ? 'Onayladıkça kontenjan çubuğu dolar. ' : ''}Yalnızca düzenleyen topluluğun yetkilileri${secs} görür</span></div><div class="btn-row">${showAct && cnt.pending ? `<button class="btn btn-sm btn-primary" data-action="reg-ok-all" data-e="${e.id}">${icon('check', 'ico-sm')}Bekleyenleri onayla</button>` : ''}${all.length ? `<button class="btn btn-sm" data-action="form-export" data-id="${e.id}">${icon('download', 'ico-sm')}Excel’e indir</button>` : ''}</div></div>
      ${appr && all.length ? `<div class="reg-filter">${chips([['all', `Tümü · ${all.length}`], ['pending', `Bekleyen · ${cnt.pending}`], ['approved', `Onaylanan · ${cnt.approved}`], ['rejected', `Reddedilen · ${cnt.rejected}`]], f, 'reg-filter')}</div>` : ''}
      ${rs.length ? `<div class="table-wrap"><table class="resp-table"><thead><tr>${appr ? '<th>Durum</th>' : ''}${showAct ? '<th>İşlem</th>' : ''}${acct ? '<th>Hesap</th>' : ''}${cols.map(([, l]) => `<th>${esc(l)}${acct ? ' <span class="muted">(formda)</span>' : ''}</th>`).join('')}<th>Gönderim</th></tr></thead><tbody>${rs.map((r) => `<tr>${appr ? `<td><span class="badge ${REG[r.status || 'approved'][0]}">${REG[r.status || 'approved'][1]}</span></td>` : ''}${showAct ? `<td>${acts(r)}</td>` : ''}${acct ? who(r) : ''}${cols.map(([k]) => `<td>${esc(r.a[k] || '—')}</td>`).join('')}<td class="muted">${timeAgo(r.ts)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="card-pad muted small">${all.length ? 'Bu filtrede kayıt yok.' : appr ? 'Henüz katılım isteği yok. “Katılıyorum” diyenler burada onayına düşer.' : 'Henüz yanıt yok. Form doldurulunca burada listelenir.'}</div>`}</section>`;
  }
  // Etkinlik ekibi: herkes görür; topluluğun etkinlik yetkilileri lider ve moderatör, etkinlik lideri yalnızca moderatör seçer
  const EV_ROLE = { lead: ['blue', 'Etkinlik lideri'], mod: ['', 'Etkinlik moderatörü'] };
  function eventTeam(e) {
    if (!LIVE) return '';
    const list = ((state.eventStaff || {})[e.id] || []).filter((x) => U(x.user)), full = K.eventMan(e, 'event'), lead = full || K.eventRole(e) === 'lead';
    if (!list.length && !lead) return '';
    const rows = list.slice().sort((a, b) => (b.role === 'lead') - (a.role === 'lead')).map((x) => { const u = U(x.user), self = x.user === state.me; return `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<a class="grow" style="min-width:0" href="${self ? '#/profil' : '#/kisi/' + esc(u.id)}"><b>${esc(u.name)}</b><span><span class="badge ${EV_ROLE[x.role][0]}">${EV_ROLE[x.role][1]}</span></span></a>${full || self || (lead && x.role === 'mod') ? `<button class="btn btn-sm btn-ghost" data-action="ev-staff-del" data-e="${e.id}" data-id="${esc(u.id)}" aria-label="${self ? 'Görevi bırak' : esc(u.name) + ' kişisini ekipten çıkar'}">${self ? 'Görevi bırak' : 'Çıkar'}</button>` : ''}</div>`; }).join('');
    return `<section class="card"><div class="card-head"><div><h2>Etkinlik ekibi</h2>${lead ? '<span class="small muted">Lider etkinliği düzenler ve kayıtları onaylar; moderatör kayıtları onaylar. Yalnızca bu etkinlikte geçerlidir.</span>' : ''}</div></div>
      ${rows ? `<div class="list" style="margin-top:6px">${rows}</div>` : ''}
      ${lead ? `<form class="row card-pad" data-form="ev-staff" data-id="${e.id}" style="gap:8px;flex-wrap:wrap" novalidate><label class="sr-only" for="es-user">Kullanıcı adı</label><input class="input grow" id="es-user" name="username" maxlength="40" autocomplete="off" autocapitalize="none" placeholder="Topluluk üyesinin kullanıcı adı" style="min-width:180px"><label class="sr-only" for="es-role">Görev</label><select class="select" id="es-role" name="role" style="width:auto">${full ? '<option value="lead">Etkinlik lideri</option>' : ''}<option value="mod">Etkinlik moderatörü</option></select><button class="btn btn-primary">${icon('plus', 'ico-sm')}Ekle</button></form>` : ''}</section>`;
  }
  V.formColumns = formColumns;
  V.capBar = capBar;

  /* ---------- etkinlik değerlendirme ---------- */
  // Dolu yıldız ölçer: gri yıldızların üzerine, ortalamaya göre genişliği kısılmış altın yıldız katmanı
  function starMeter(avg, lg = false) {
    const pct = Math.max(0, Math.min(100, (avg / 5) * 100));
    const cls = lg ? '' : 'ico-sm';
    const five = () => [0, 0, 0, 0, 0].map(() => icon('star', cls)).join('');
    return `<span class="starmeter${lg ? ' lg' : ''}" aria-hidden="true"><span class="sm-row sm-bg">${five()}</span><span class="sm-fill" style="width:${pct}%"><span class="sm-row">${five()}</span></span></span>`;
  }
  const star1 = (avg) => avg.toFixed(1).replace('.', ',');
  function ratingBlock(e) {
    if (!K.isPast(e)) return '';
    const { n, avg, dist } = K.ratingStats(e);
    const mine = K.myRating(e);
    const can = K.canRate(e);
    const withText = (e.ratings || []).filter((r) => (r.text || '').trim()).sort((a, b) => b.ts - a.ts);
    const max = Math.max(1, ...dist);
    const summary = n
      ? `<div class="rate-summary"><div class="rate-avg"><b>${star1(avg)}</b>${starMeter(avg, true)}<span class="xs muted">${num(n)} değerlendirme · ${star1(avg)} / 5</span></div>
          <div class="rate-dist">${[5, 4, 3, 2, 1].map((s) => `<div class="rate-dist-row"><span class="xs muted">${s}★</span><span class="rate-dist-bar"><i style="width:${dist[s - 1] / max * 100}%"></i></span><span class="xs muted">${dist[s - 1]}</span></div>`).join('')}</div></div>`
      : `<p class="small muted">Bu etkinlik için henüz değerlendirme yok.${can ? ' İlk değerlendiren sen ol 👇' : ''}</p>`;
    const form = can
      ? `<form class="rate-form stack" data-form="rate-send" data-id="${e.id}">
          <div><span class="label" style="display:block;margin-bottom:4px">${mine ? 'Puanını güncelle' : 'Bu etkinliği puanla'}</span>
            <div class="star-input">${[5, 4, 3, 2, 1].map((s) => `<input type="radio" id="rate-st${s}" name="stars" value="${s}" ${mine && mine.stars === s ? 'checked' : ''}><label for="rate-st${s}" title="${s} yıldız">${icon('star')}<span class="sr-only">${s} yıldız</span></label>`).join('')}</div></div>
          <div class="field" style="margin:0"><label class="sr-only" for="rate-text">Yorumun</label><textarea class="input" id="rate-text" name="text" rows="3" maxlength="500" placeholder="Etkinlik hakkında birkaç kelime yaz (isteğe bağlı)">${mine ? esc(mine.text || '') : ''}</textarea></div>
          <div><button class="btn btn-primary">${icon(mine ? 'edit' : 'star', 'ico-sm')}${mine ? 'Değerlendirmeni güncelle' : 'Değerlendir'}</button></div>
        </form>`
      : (!mine ? `<p class="xs muted row" style="gap:6px">${icon('info', 'ico-sm')}<span>Yalnızca etkinliğe katılan üyeler değerlendirme yapabilir.</span></p>` : '');
    const comments = withText.length
      ? `<div class="rate-comments stack"><b class="small">Katılımcı yorumları</b>${withText.map((r) => { const u = U(r.user) || { name: 'Üye', hue: 0 }; return `<div class="rate-item">${avatar({ ...u, kind: 'user' }, 'sm')}<div class="grow" style="min-width:0"><div class="row" style="gap:6px;flex-wrap:wrap">${r.user === state.me ? '<b class="small">Sen</b>' : `<a class="small" href="#/kisi/${r.user}" style="font-weight:700">${esc(u.name)}</a>`}${starMeter(r.stars)}<span class="xs muted">${timeAgo(r.ts)}</span></div><p class="small" style="margin:4px 0 0">${esc(r.text)}</p></div>${admBtns(r.id, 'ed', 'Yorumu')}</div>`; }).join('')}</div>`
      : '';
    return `<section class="card card-pad stack"><h2 class="row" style="font-size:16px;gap:6px">${icon('star', 'ico-sm')}Değerlendirmeler</h2>${summary}${form}${comments}</section>`;
  }
  V.starMeter = starMeter;

  V.etkinlik = (r) => {
    const e = E(r.id);
    if (!e) return V.notfound();
    const posts = state.posts.filter((p) => p.event === e.id);
    const attendees = Object.values(state.users).slice(1, 7);
    return {
      title: e.title,
      html: `
      <section class="card edge profile-head">
        ${evMedia(e, 'profile-cover')}
        <div class="card-pad stack">
          <div class="row" style="gap:6px;flex-wrap:wrap">${K.promoOf('event', e.id) ? `<span class="badge promo">${icon('sparkle', 'ico-sm')}Öne çıkan</span>` : ''}<span class="badge blue">${esc(e.category)}</span>${audienceBadge(e)}${e.communities.length > 1 ? '<span class="badge cyan">Ortak etkinlik</span>' : ''}</div>
          <h1 style="font-size:clamp(22px,3vw,28px)">${esc(e.title)}</h1>
          <div class="meta-line">${icon('calendar')}${fmt.full(e.start)} · ${fmt.time(e.start)}</div>
          <div class="meta-line">${icon('pin')}<span>${locLink(e)}</span></div>
          <div class="meta-line">${icon('users')}<span>Düzenleyen: ${eventOrganizers(e)}</span></div>
          ${socialLinks(e, true)}
          <div class="meta-line">${icon(K.membersOnly(e) ? 'lock' : 'globe')}<span>${K.membersOnly(e) ? `Yalnızca ${e.communities.map((id) => esc(C(id)?.name || '')).join(' ve ')} üyeleri katılabilir` : 'Herkes katılabilir'}</span></div>
          <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:4px">${rsvpButtons(e, false)}<button class="btn" data-action="share-event" data-id="${e.id}">${icon('share', 'ico-sm')}Paylaş</button>${promoBtn('event', e.id, K.eventCan(e, 'promo') && !K.isPast(e))}</div>
        </div>
      </section>
      <section class="card card-pad stack"><h2 style="font-size:16px">Etkinlik hakkında</h2><p>${esc(e.desc)}</p></section>
      ${socialManage(e)}
      ${ratingBlock(e)}
      ${eventFormCard(e)}
      ${eventResponses(e)}
      ${eventTeam(e)}
      <section class="card card-pad stack">
        <div class="row-between" style="flex-wrap:wrap;gap:8px"><h2 style="font-size:16px">Katılımcılar</h2>${K.canSeeResponses(e) || K.eventCan(e, 'event') || K.eventCan(e, 'eventdel') || (K.can('content') && e.srv) ? `<div class="btn-row">${(window.Sync.onEvent(e.id) && !e.srv) || !(K.eventCan(e, 'event') || K.can('content')) ? '' : `<button class="btn btn-sm btn-ghost" data-action="cap-edit" data-id="${e.id}">${icon('edit', 'ico-sm')}${e.srv ? 'Etkinliği düzenle' : 'Katılım ayarları'}</button>`}${e.srv && ((e.mine && K.eventMan(e, 'event')) || K.eventCan(e, 'eventdel') || K.can('content')) ? `<button class="btn btn-sm btn-ghost" data-action="ev-delete" data-id="${e.id}">${icon('trash', 'ico-sm')}Sil</button>` : ''}${K.eventMan(e, 'regs') ? `<a class="btn btn-sm" href="#/yonetim?tab=formlar&ev=${e.id}">${icon('users', 'ico-sm')}Katılımcı listesi</a>` : ''}</div>` : ''}</div>
        ${capBar(e)}
        ${K.mode === 'account' ? '' : `<div class="row"><div class="av-stack">${attendees.map((u) => avatar({ ...u, kind: 'user' }, 'sm')).join('')}</div><span class="small muted">${esc(attendees[0].name)}, ${esc(attendees[1].name)} ve ${num(Math.max(0, e.going - 2))} kişi daha</span></div>`}
      </section>
      ${e.sponsors.length ? `<section class="card"><div class="card-head"><h2>Sponsorlar</h2></div><div class="list" style="margin-top:6px">${e.sponsors.map(P).map((p) => `<a class="list-item" href="#/sayfa/${p.id}">${avatar({ ...p, kind: 'page' }, 'md')}<span class="grow"><b>${esc(p.name)} ${verified(p.verified)}</b><span>${esc(p.category)}</span></span>${icon('chevronRight')}</a>`).join('')}</div></section>` : ''}
      <h2 class="card-title pad-x" style="margin:20px 4px 0">Etkinlik paylaşımları</h2>
      ${posts.length ? posts.map(postCard).join('') : `<div class="card">${empty('message', 'Henüz paylaşım yok', 'Etkinlikle ilgili ilk gönderiyi sen paylaş.')}</div>`}`
    };
  };

  /* ---------- sponsorlar ---------- */
  // Sponsor desteği satırı: yönetici teslim alınca onaylar ya da reddeder
  function pledgeRow(n, p, withNeed = false) {
    const pg = P(p.page) || { name: 'Sponsor', id: p.page };
    const st = { pending: ['amber', 'Onay bekliyor'], approved: ['green', 'Onaylandı'], rejected: ['', 'Reddedildi'] }[p.status] || ['', p.status];
    return `<div class="pledge-row">${avatar({ ...pg, kind: 'page' }, 'sm')}<div class="grow"><b>${esc(pg.name)}</b> · ${num(p.amount)} adet · ${esc(p.kind)}${withNeed ? `<span class="xs muted" style="display:block">${esc(C(n.community).name)} · ${esc(n.title)}</span>` : ''}${p.note ? `<span class="xs muted" style="display:block">“${esc(p.note)}”</span>` : ''}<span class="xs muted" style="display:block">${timeAgo(p.ts)}</span></div>`
      + (p.status === 'approved' && K.roleCan(n.community, 'rate') ? (p.rating ? `<span class="pledge-rate" title="${esc(p.rating.text || '')}">${starMeter(p.rating.stars)}<span class="xs muted">${esc(U(p.rating.by)?.name || 'Yetkili')} puanladı</span></span>` : `<button class="btn btn-sm" data-action="pledge-rate" data-need="${n.id}" data-id="${p.id}">${icon('star', 'ico-sm')}Sponsoru puanla</button>`) : '')
      + (p.status === 'pending' && K.canApproveSupport(n) ? `<div class="btn-row"><button class="btn btn-sm btn-primary" data-action="pledge-ok" data-need="${n.id}" data-id="${p.id}">${icon('check', 'ico-sm')}Teslim alındı · onayla</button><button class="btn btn-sm" data-action="pledge-no" data-need="${n.id}" data-id="${p.id}">Reddet</button></div>` : `<span class="badge ${st[0]}">${st[1]}${p.status === 'approved' && p.approved !== undefined && p.approved !== p.amount ? ` · ${num(p.approved)} adet` : ''}</span>`) + admBtns(p.id, 'ed', 'Desteği') + '</div>';
  }
  function needCard(n) {
    const c = C(n.community);
    const done = n.progress >= n.goal;
    const pend = K.pendingPledges(n);
    const mine = (n.pledges || []).filter((p) => p.page === K.BRAND_PAGE);
    const sum = (arr, k = 'amount') => arr.reduce((t, p) => t + (+p[k] || 0), 0);
    const myPend = sum(mine.filter((p) => p.status === 'pending')), myOk = sum(mine.filter((p) => p.status === 'approved'), 'approved');
    const approver = K.canApproveSupport(n);
    const pendNote = (approver ? sum(pend) : K.isBrand() ? myPend : 0);
    const brandBtn = done ? `<span class="badge green">${icon('check', 'ico-sm')}Tamamlandı</span>` : `<button class="btn btn-sm btn-primary" data-action="support" data-id="${n.id}">${icon('gift', 'ico-sm')}${mine.length ? 'Tekrar destek ol' : 'Destek ol'}</button>`;
    return `<article class="card card-pad stack" style="box-shadow:none">
      <div class="row">${avatar({ ...c, kind: 'community' }, 'sm')}<a class="grow small" href="#/topluluk/${c.id}"><b>${esc(c.name)}</b></a><span class="badge">${esc(n.category)}</span></div>
      <h3 style="font-size:16px">${esc(n.title)}</h3>
      <p class="small muted">${esc(n.desc)}</p>
      <div class="progress" role="progressbar" aria-valuenow="${n.progress}" aria-valuemin="0" aria-valuemax="${n.goal}" aria-label="Karşılanma"><span style="width:${Math.min(100, n.progress / n.goal * 100)}%"></span></div>
      <div class="row-between small"><span><b>${num(n.progress)}</b> / ${num(n.goal)} karşılandı${pendNote ? ` <span class="muted">· ${num(pendNote)} onay bekliyor</span>` : ''}</span><span class="muted">${done ? 'Tamamlandı' : daysLeft(n.deadline)}</span></div>
      ${K.isBrand() && mine.length ? `<div class="row" style="gap:6px;flex-wrap:wrap">${myPend ? `<span class="badge amber">${icon('clock', 'ico-sm')}${num(myPend)} adet onay bekliyor</span>` : ''}${myOk ? `<span class="badge green">${icon('check', 'ico-sm')}${num(myOk)} adet onaylandı</span>` : ''}${mine.some((p) => p.status === 'rejected') ? '<span class="badge">Onaylanmayan destek var</span>' : ''}</div>` : ''}
      ${approver && pend.length ? `<div class="pledge-list"><b class="small">Onay bekleyen destekler</b>${pend.map((p) => pledgeRow(n, p)).join('')}</div>` : ''}
      <div class="row-between" style="flex-wrap:wrap">
        <div class="row" style="gap:6px">${n.supporters.length ? `<div class="av-stack">${n.supporters.map((id) => avatar({ ...P(id), kind: 'page' }, 'xs')).join('')}</div><span class="xs muted">${n.supporters.map((id) => esc(P(id).name)).join(', ')}</span>` : '<span class="xs muted">İlk destekçi sen ol</span>'}</div>
        ${K.isBrand() ? brandBtn : `<div class="btn-row"><button class="btn btn-sm" data-action="share-need" data-id="${n.id}">${icon('share', 'ico-sm')}Paylaş</button>${admBtns(n.id, LIVE && approver ? 'e' : 'ed', 'İhtiyacı')}${LIVE && approver ? `<button class="btn btn-sm btn-ghost" data-action="need-del" data-id="${n.id}" aria-label="${esc(n.title)} ihtiyacını kaldır">${icon('trash', 'ico-sm')}</button>` : ''}</div>`}
      </div>
    </article>`;
  }
  V.sponsorlar = (r) => {
    const seesActivity = K.isBrand() || K.siteAdmin();   // topluluk aktifliği yalnızca sponsora ve site yöneticisine
    const tab = r.q.get('tab') === 'bagislar' || (r.q.get('tab') === 'aktiflik' && !seesActivity) ? 'ihtiyaclar' : r.q.get('tab') || 'ihtiyaclar';
    const cats = ['Tümü', ...new Set(state.needs.map((n) => n.category))];
    let needs = state.needs.slice();
    if (UI.sponsorCat !== 'Tümü') needs = needs.filter((n) => n.category === UI.sponsorCat);
    if (tab === 'destekler') needs = needs.filter((n) => (n.pledges || []).some((p) => p.page === K.BRAND_PAGE) || n.supporters.includes(K.BRAND_PAGE));
    const pages = openPages();
    return {
      title: 'Sponsorlar',
      html: `
      <div class="page-head"><div><h1>Sponsorlar ve sayfalar</h1><p>Topluluklar ihtiyaçlarını yayınlar, sponsorlar destek olur.</p></div>${K.commsFor('need').length ? `<button class="btn btn-primary" data-action="compose" data-type="sponsor">${icon('plus')}İhtiyaç yayınla</button>` : ''}</div>
      ${K.isBrand() ? `<div class="callout">${icon('building')}<span><b>${esc((P(K.BRAND_PAGE) || {}).name || '')}</b> sayfası adına görüntülüyorsun. “Destek ol” ile toplulukların ihtiyaçlarını karşılayabilirsin; topluluk yöneticisi teslim alıp onaylayınca çubuk ilerler.</span></div>` : ''}
      <section class="card" style="overflow:hidden">${tabs([['ihtiyaclar', 'Açık ihtiyaçlar'], ['markalar', 'Sponsorlar'], ...(seesActivity ? [['aktiflik', 'Topluluk aktifliği']] : []), ...(K.isBrand() ? [['destekler', 'Desteklerim'], ['reklamlar', 'Reklamlarım']] : [])], tab, '#/sponsorlar')}</section>
      ${tab === 'aktiflik' ? activityTable() : tab === 'reklamlar' && K.isBrand() ? myAds() : tab === 'markalar'
        ? `<div class="grid-cards">${pages.map((p) => `<article class="card ccard">${media({ scene: p.scene })}<div class="ccard-body">${avatar({ ...p, kind: 'page' }, 'lg')}<h3><a href="#/sayfa/${p.id}">${esc(p.name)}</a> ${verified(p.verified)}</h3><span class="small muted">${esc(p.category)} · ${num(p.followers)} takipçi</span>${(() => { const sc = K.sponsorScore(p.id); return sc.n ? `<span class="row small" style="gap:6px;justify-content:center">${starMeter(sc.avg)}<b>${star1(sc.avg)}</b><span class="muted">· ${sc.n} topluluk puanı</span></span>` : ''; })()}<p class="small muted">${esc(p.desc)}</p></div><div class="ccard-foot"><button class="btn btn-sm ${p.following ? 'btn-success' : 'btn-soft'}" data-action="follow-page" data-id="${p.id}">${p.following ? 'Takip ediliyor' : 'Takip et'}</button><a class="btn btn-sm" href="#/sayfa/${p.id}">Sayfa</a></div></article>`).join('')}</div>`
        : `${chips(cats.map((c) => [c, c]), UI.sponsorCat, 'sponsor-cat')}
           ${needs.length ? `<div class="grid-cards">${needs.map((n) => `<div class="card" style="overflow:hidden">${needCard(n).replace('class="card card-pad stack" style="box-shadow:none"', 'class="card-pad stack"')}</div>`).join('')}</div>` : `<div class="card">${empty('gift', 'Burada ihtiyaç yok', 'Farklı bir kategori seç.')}</div>`}`}`
    };
  };

  // Bağış tablosu (yönetici paneli → Sponsorlar): hangi topluluğa hangi sponsor ne kadar (onaylanan) destek verdi
  function donationTable() {
    const rows = state.needs.flatMap((n) => (n.pledges || []).filter((p) => p.status === 'approved' && C(n.community)).map((p) => ({ n, p, c: C(n.community), pg: P(p.page) || { name: 'Sponsor', hue: 0 } })));
    if (!rows.length) return `<div class="card">${empty('gift', 'Henüz onaylanan bağış yok', 'Topluluk liderleri teslim aldıkları desteği onayladıkça burada listelenir.')}</div>`;
    const byComm = {};
    rows.forEach((x) => { (byComm[x.c.id] = byComm[x.c.id] || []).push(x); });
    const total = rows.reduce((t, x) => t + (+x.p.approved || +x.p.amount || 0), 0);
    return `<p class="callout pad-x">${icon('gift')}<span>Topluluklara yapılan ve <b>topluluk liderince teslim alındığı onaylanan</b> bağışlar. Toplam ${num(rows.length)} bağış · ${num(total)} adet. Puanlar destek sonrası lider ya da moderatörce verilir.</span></p>
      ${Object.values(byComm).map((list) => { const c = list[0].c; const sum = list.reduce((t, x) => t + (+x.p.approved || +x.p.amount || 0), 0); return `<section class="card"><div class="card-head"><div class="row" style="gap:10px">${avatar({ ...c, kind: 'community' }, 'sm')}<div><h2><a href="#/topluluk/${c.id}">${esc(c.name)}</a></h2><span class="small muted">${list.length} bağış · ${num(sum)} adet</span></div></div></div>
        <div class="table-wrap"><table><thead><tr><th>Sponsor</th><th>İhtiyaç</th><th>Tür</th><th>Miktar</th><th>Tarih</th><th>Topluluk puanı</th><th aria-label="İşlemler"></th></tr></thead><tbody>${list.sort((a, b) => (b.p.decided || b.p.ts) - (a.p.decided || a.p.ts)).map((x) => `<tr><td><a class="link" href="#/sayfa/${esc(x.p.page)}">${esc(x.pg.name)}</a></td><td>${esc(x.n.title)}</td><td>${esc(x.p.kind)}</td><td><b>${num(x.p.approved ?? x.p.amount)}</b> adet</td><td class="muted">${fmt.short(x.p.decided || x.p.ts)}</td><td>${x.p.rating ? `<span class="row" style="gap:4px">${starMeter(x.p.rating.stars)}</span>` : '<span class="muted">—</span>'}</td><td><div class="btn-row" style="flex-wrap:nowrap">${admBtns(x.p.id, 'ed', 'Desteği')}</div></td></tr>`).join('')}</tbody></table></div></section>`; }).join('')}`;
  }
  // Topluluk aktifliği: etkinlik sayısı, katılan kişi sayısı ve kimlerin katıldığı (onaylı kayıtlar)
  function activityTable() {
    const now = Date.now();
    const comms = Object.values(state.communities).map((c) => { const evs = state.events.filter((e) => e.communities.includes(c.id)); const past = evs.filter((e) => e.start < now); const m30 = evs.filter((e) => Math.abs(now - e.start) <= 30 * 86400000); return { c, evs, past, m30, going: evs.reduce((t, e) => t + (+e.going || 0), 0) }; }).sort((a, b) => b.going - a.going);
    const who = (e) => (e.responses || []).filter((r) => (r.status || 'approved') === 'approved').map((r) => U(r.user)).filter(Boolean);
    return `<p class="callout pad-x">${icon('users')}<span>Toplulukların aktifliği: kaç etkinlik yaptığı, etkinliklere kaç kişinin katıldığı ve kayıt formuyla onaylanan katılımcılar. Sponsorluk kararı verirken kullanabilirsin.</span></p>
      <section class="card"><div class="table-wrap"><table><thead><tr><th>Topluluk</th><th>Üye</th><th>Etkinlik</th><th>Son 30 gün</th><th>Toplam katılım</th></tr></thead><tbody>${comms.map((x) => `<tr><td><a class="link" href="#/topluluk/${x.c.id}">${esc(x.c.name)}</a></td><td>${num(x.c.members)}</td><td>${x.evs.length}</td><td>${x.m30.length}</td><td><b>${num(x.going)}</b></td></tr>`).join('')}</tbody></table></div></section>
      ${comms.filter((x) => x.evs.length).map((x) => `<section class="card"><div class="card-head"><h2>${esc(x.c.name)} · etkinlikler</h2></div><div class="list" style="margin-top:6px">${x.evs.sort((a, b) => b.start - a.start).map((e) => { const ws = who(e); return `<details class="act-ev"><summary class="list-item">${dateBlock(e.start)}<span class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(e.title)}</b><span class="small muted">${e.start < now ? 'Tamamlandı' : 'Yaklaşan'} · <b>${num(e.going)}</b> katılımcı${ws.length ? ` · ${ws.length} kayıtlı kişi` : ''}</span></span>${icon('chevronDown', 'ico-sm')}</summary><div class="act-who">${ws.length ? ws.map((u) => `<a class="chip chip-sm" href="#/kisi/${u.id}">${avatar({ ...u, kind: 'user' }, 'xs')}${esc(u.name)}</a>`).join('') : '<span class="small muted">Bu etkinlikte kayıt formu yok; yalnızca katılımcı sayısı tutuluyor.</span>'}</div></details>`; }).join('')}</div></section>`).join('')}`;
  }
  // Sponsorun reklamları: taslak → onaya gönder → site yönetimi onaylar → akışta yayında
  const AD_ST = { draft: ['', 'Taslak'], review: ['amber', 'Onay bekliyor'], live: ['green', 'Yayında'], rejected: ['pink', 'Reddedildi'], paused: ['', 'Durduruldu'], ended: ['', 'Süresi doldu'] };
  const AD_SCENES = [['coffee', 'Kafe'], ['mountain', 'Dağ'], ['camp', 'Kamp'], ['bike', 'Bisiklet'], ['music', 'Müzik'], ['code', 'Teknoloji'], ['city', 'Şehir'], ['sea', 'Deniz']];
  function myAds() {
    const ads = (state.ads || []).filter((a) => a.page === K.BRAND_PAGE).sort((a, b) => b.ts - a.ts);
    const pg = P(K.BRAND_PAGE);
    return `<p class="callout pad-x">${icon('megaphone')}<span>Reklam önce <b>taslak</b> olarak kaydedilir; önizleyip <b>onaya gönderirsin</b>. Site yönetimi onaylayınca ana sayfada gönderilerin arasında “Sponsorlu” etiketiyle görünür.${LIVE ? ' Süre onayla başlar; dolunca reklam kendiliğinden kalkar.' : ''}</span></p>
      <section class="card card-pad stack"><h2 style="font-size:16px">Yeni reklam taslağı</h2>
        <form class="stack" data-form="ad-save" novalidate><div class="form-grid">
          <div class="field full"><label for="ad-title">Başlık *</label><input class="input" id="ad-title" name="title" maxlength="60" required placeholder="Ör. Kış menüsü geldi" aria-describedby="ad-title-err"><span class="field-error" id="ad-title-err" role="alert"></span></div>
          <div class="field full"><label for="ad-text">Metin *</label><textarea class="textarea" id="ad-text" name="text" maxlength="220" required placeholder="Kısa ve net bir teklif yaz (en fazla 220 karakter)" aria-describedby="ad-text-err"></textarea><span class="field-error" id="ad-text-err" role="alert"></span></div>
          <div class="field"><label for="ad-cta">Düğme</label><select class="select" id="ad-cta" name="cta">${['İncele', 'Menüyü gör', 'Rezervasyon', 'Kirala', 'Randevu al', 'Hemen al', 'Kayıt ol'].map((x) => `<option>${x}</option>`).join('')}</select></div>
          <div class="field"><label for="ad-scene">Görsel</label><select class="select" id="ad-scene" name="scene">${AD_SCENES.map(([v, l]) => `<option value="${v}" ${v === (pg && pg.scene) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          ${LIVE ? '<div class="field"><label for="ad-days">Yayın süresi</label><select class="select" id="ad-days" name="days"><option value="3">3 gün</option><option value="7" selected>7 gün</option><option value="14">14 gün</option></select></div>' : ''}
          <div class="field full"><label for="ad-url">Bağlantı *</label><input class="input" type="url" id="ad-url" name="url" maxlength="300" required inputmode="url" placeholder="https://…" aria-describedby="ad-url-err"><span class="field-error" id="ad-url-err" role="alert"></span></div>
        </div><div><button class="btn btn-primary">${icon('file', 'ico-sm')}Taslak olarak kaydet</button></div></form></section>
      <section class="card"><div class="card-head"><h2>Reklamlarım <span class="muted small">(${ads.length})</span></h2></div><div class="list" style="margin-top:6px">${ads.length ? ads.map((a) => { const [cls, lbl] = AD_ST[a.status] || ['', a.status]; return `<div class="list-item app-item"><span class="av av-md sq tpl-ic">${icon('megaphone')}</span><div class="grow stack" style="gap:6px;min-width:0"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${esc(a.title)}</b><span class="badge ${cls}">${lbl}</span><span class="xs muted">${timeAgo(a.ts)}</span></div><span class="small muted">${esc(a.text)}</span>${['live', 'paused', 'ended'].includes(a.status) ? `<span class="xs muted">${LIVE ? (a.status === 'live' && a.until ? fmt.short(a.until) + ' tarihine kadar · ' : a.days + ' gün · ') : ''}${num(a.views || 0)} gösterim · ${num(a.clicks || 0)} tıklama · %${(a.views ? (a.clicks || 0) / a.views * 100 : 0).toFixed(1).replace('.', ',')} tıklama oranı</span>` : ''}${a.status === 'rejected' && a.note ? `<span class="small" style="color:var(--danger)">Site yönetimi: ${esc(a.note)}</span>` : ''}</div><div class="btn-row"><button class="btn btn-sm btn-ghost" data-action="ad-preview" data-id="${esc(a.id)}">${icon('eye', 'ico-sm')}Önizle</button>${['draft', 'rejected', 'ended'].includes(a.status) ? `<button class="btn btn-sm btn-primary" data-action="ad-submit" data-id="${esc(a.id)}">${icon('send', 'ico-sm')}Onaya gönder</button>` : ''}${a.status === 'live' ? `<button class="btn btn-sm" data-action="ad-pause" data-id="${esc(a.id)}">Durdur</button>` : a.status === 'paused' ? `<button class="btn btn-sm" data-action="ad-pause" data-id="${esc(a.id)}">Yeniden yayınla</button>` : ''}${a.status !== 'review' ? `<button class="btn btn-sm btn-ghost" data-action="ad-del" data-id="${esc(a.id)}" aria-label="${esc(a.title)} reklamını sil">${icon('trash', 'ico-sm')}</button>` : ''}</div></div>`; }).join('') : '<div class="list-item muted">Henüz reklam yok.</div>'}</div></section>`;
  }

  /* ---------- işletme sayfası ---------- */
  V.sayfa = (r) => {
    const p = P(r.id);
    if (!p) return V.notfound();
    const own = K.isBrand() && p.id === K.BRAND_PAGE;
    if (p.closed && !own && !K.siteAdmin()) return V.notfound();
    const tab = r.q.get('tab') || (own ? 'istatistik' : 'gonderiler');
    const base = '#/sayfa/' + p.id;
    let body = '';
    if (tab === 'gonderiler') {
      const posts = state.posts.filter((x) => x.author.kind === 'page' && x.author.id === p.id);
      body = (own ? `<section class="card edge composer"><div class="row">${avatar({ ...p, kind: 'page' }, 'md')}<button class="composer-input" data-action="compose">${esc(p.name)} olarak paylaş…</button></div></section>` : '') + (posts.length ? posts.map(postCard).join('') : `<div class="card">${empty('layers', 'Henüz gönderi yok', 'Sayfa paylaşımları burada görünür.')}</div>`);
    } else if (tab === 'hakkinda') {
      const sponsored = Object.values(state.communities).filter((c) => c.sponsors.includes(p.id));
      body = `<section class="card card-pad stack-lg"><div class="stack"><h2 style="font-size:16px">Hakkında</h2><p>${esc(p.desc)}</p><div class="meta-line">${icon('tag')}${esc(p.category)}</div><div class="meta-line">${icon('pin')}${esc(p.city)}</div><div class="meta-line">${icon('badgeCheck')}${p.verified ? 'Doğrulanmış sponsor' : 'Doğrulama bekliyor'}</div></div>
        ${(() => { const sc = K.sponsorScore(p.id); return `<div class="stack"><h3 style="font-size:15px">Topluluk puanları</h3>${sc.n ? `<div class="row" style="gap:8px">${starMeter(sc.avg, true)}<b style="font-size:20px">${star1(sc.avg)}</b><span class="small muted">${sc.n} değerlendirme · destek sonrası topluluk lider ve moderatörleri verir</span></div>${sc.list.map((r) => `<div class="rate-item">${avatar({ ...(C(r.community) || { name: '?', hue: 0 }), kind: 'community' }, 'sm')}<div class="grow" style="min-width:0"><div class="row" style="gap:6px;flex-wrap:wrap"><b class="small">${esc(C(r.community)?.name || 'Topluluk')}</b>${starMeter(r.stars)}<span class="xs muted">${esc(r.need)} · ${timeAgo(r.ts)}</span></div>${r.text ? `<p class="small" style="margin:4px 0 0">${esc(r.text)}</p>` : ''}</div></div>`).join('')}` : '<span class="small muted">Henüz puan yok. Topluluklar, onaylanan destekten sonra sponsoru puanlar.</span>'}</div>`; })()}
        <div class="stack"><h3 style="font-size:15px">Sponsor olduğu topluluklar</h3>${sponsored.length ? sponsored.map((c) => `<a class="row" href="#/topluluk/${c.id}">${avatar({ ...c, kind: 'community' }, 'sm')}<b class="small">${esc(c.name)}</b></a>`).join('') : '<span class="muted small">Henüz yok.</span>'}</div></section>`;
    } else if (tab === 'medya') {
      const shots = state.posts.filter((x) => x.author.kind === 'page' && x.author.id === p.id).flatMap((x) => x.media.map((m, i) => `<button class="tile" data-action="lightbox" data-post="${x.id}" data-i="${i}" aria-label="Görseli büyüt">${media(m)}</button>`));
      body = LIVE ? (shots.length ? `<div class="gallery">${shots.join('')}</div>` : `<div class="card">${empty('image', 'Medya yok', 'Sayfanın paylaştığı fotoğraflar burada toplanır.')}</div>`) : `<div class="gallery">${[p.scene, 'coffee', 'music', 'code', 'city', 'photo'].map((s, i) => `<button class="tile" data-action="lightbox-scene" data-scene="${s}" aria-label="Görseli büyüt">${media({ scene: s })}</button>`).join('')}</div>`;
    } else if (tab === 'istatistik' && own && LIVE) {
      const posts = state.posts.filter((x) => x.author.kind === 'page' && x.author.id === p.id), ads = state.ads.filter((a) => a.page === p.id);
      const sum = (l, k) => l.reduce((t, x) => t + (+x[k] || 0), 0), ok = state.needs.flatMap((n) => n.pledges || []).filter((x) => x.page === p.id && x.status === 'approved');
      body = `<div class="stat-grid">${[['Takipçi', p.followers], ['Gönderi', posts.length], ['Beğeni', sum(posts, 'likes')], ['Reklam gösterimi', sum(ads, 'views')], ['Reklam tıklaması', sum(ads, 'clicks')], ['Onaylı destek', ok.length], ['Açık ilan', state.listings.filter((l) => l.page === p.id && l.deadline > Date.now()).length]].map(([l, v]) => `<div class="card stat"><div class="label">${l}</div><div class="value">${num(v)}</div></div>`).join('')}</div>
        <section class="card card-pad stack"><h2 style="font-size:16px">Sayfanı yönet</h2><div class="btn-row"><button class="btn" data-action="page-edit">${icon('edit', 'ico-sm')}Bilgileri düzenle</button><a class="btn" href="#/sponsorlar?tab=reklamlar">${icon('megaphone', 'ico-sm')}Reklamlarım</a><a class="btn" href="#/ilanlar?tab=benim">${icon('briefcase', 'ico-sm')}İlanlarım</a><a class="btn" href="#/sponsorlar">${icon('gift', 'ico-sm')}Açık ihtiyaçlar</a></div></section>
        <section class="card"><div class="card-head"><div><h2>Paylaşımlarını kimler düzenleyebilir?</h2><span class="small muted">Sen her zaman düzenlersin. Eklediklerin yalnızca düzeltir; yeni paylaşım yapamaz, silemez.</span></div></div>
          ${p.editors.length ? `<div class="list" style="margin-top:6px">${p.editors.filter(U).map((id) => { const u = U(id); return `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<a class="grow" href="#/kisi/${esc(id)}"><b>${esc(u.name)}</b><span>@${esc(u.handle || '')}</span></a><button class="btn btn-sm btn-ghost" data-action="page-editor-del" data-id="${esc(id)}" aria-label="${esc(u.name)} kişisini çıkar">Çıkar</button></div>`; }).join('')}</div>` : ''}
          <div class="card-pad stack"><form class="row" data-form="page-editor" style="gap:8px;flex-wrap:wrap" novalidate><label class="sr-only" for="pe-user">Kullanıcı adı</label><input class="input grow" id="pe-user" name="username" maxlength="40" autocomplete="off" autocapitalize="none" placeholder="Görevlendireceğin kişinin kullanıcı adı" style="min-width:180px"><button class="btn btn-primary">${icon('plus', 'ico-sm')}Görevlendir</button></form>
          <div class="setting-row"><div><b>Desteklediğim toplulukların yöneticileri</b><span class="muted">Onaylanmış desteğin olan topluluğun danışmanı ve lideri de düzenleyebilir.</span></div><label class="switch"><input type="checkbox" data-change="page-comm" ${p.commEdit ? 'checked' : ''} aria-label="Desteklediğim toplulukların yöneticileri düzenleyebilsin"><span></span></label></div></div></section>`;
    } else if (tab === 'istatistik' && own) {
      const st = p.stats;
      body = `<div class="stat-grid">
          <div class="card stat"><div class="label">Erişim (30 gün)</div><div class="value">${num(st.reach)}</div><div class="delta">▲ %12</div></div>
          <div class="card stat"><div class="label">Etkileşim oranı</div><div class="value">%${String(st.engagement).replace('.', ',')}</div><div class="delta">▲ 0,8 puan</div></div>
          <div class="card stat"><div class="label">Yeni takipçi</div><div class="value">+${num(st.growth)}</div><div class="delta">▲ %5</div></div>
        </div>
        <section class="card"><div class="card-head"><h2>Yayın takvimi</h2><button class="btn btn-sm btn-soft" data-action="compose">${icon('plus', 'ico-sm')}Planla</button></div>
          <div class="list" style="margin-top:6px">${state.schedule.filter((s) => s.page === p.id).sort((a, b) => a.when - b.when).map((s) => `<div class="list-item">${dateBlock(s.when)}<span class="grow"><b>${esc(s.text)}</b><span>${fmt.short(s.when)} · ${fmt.time(s.when)} · zamanlanmış</span></span></div>`).join('')}</div></section>
        <section class="card"><div class="card-head"><h2>Sayfa rolleri</h2></div>
          <div class="list" style="margin-top:6px">${[[me(), 'Yönetici', 'Tüm yetkiler'], [U('u5'), 'Editör', 'Gönderi ve takvim'], [U('u2'), 'Analist', 'Yalnızca istatistik']].map(([u, rl, d]) => `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<span class="grow"><b>${esc(u.name)}</b><span>${d}</span></span><span class="badge ${rl === 'Yönetici' ? 'amber' : 'blue'}">${rl}</span></div>`).join('')}</div></section>`;
    }
    return {
      title: p.name,
      html: `
      <section class="card edge profile-head">
        <div class="cover-wrap">${media(K.safePhoto(p.cover) ? { src: p.cover, alt: p.name + ' kapak fotoğrafı' } : { scene: p.scene }, 'profile-cover')}${own && p.srv ? `<div class="cover-tools"><label class="btn btn-sm cover-btn">${icon('image', 'ico-sm')}${p.cover ? 'Kapağı değiştir' : 'Kapak fotoğrafı ekle'}<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="page-photo" data-kind="cover"></label></div>` : ''}</div>
        <div class="profile-info">
          <div class="av-wrap">${avatar({ ...p, kind: 'page' }, 'xl')}${own && p.srv ? `<label class="av-edit" title="Logoyu değiştir">${icon('image', 'ico-sm')}<span class="sr-only">Logoyu değiştir</span><input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="page-photo" data-kind="photo"></label>` : ''}</div>
          <div class="grow"><h1>${esc(p.name)} ${verified(p.verified)}</h1><p class="muted small">${p.closed ? '<span class="badge pink">Kapalı sayfa</span> ' : ''}${esc(p.category)} · ${num(p.followers)} takipçi</p><p class="small" style="margin-top:4px">${esc(p.desc)}</p></div>
          <div class="profile-actions">${own ? `<button class="btn btn-primary" data-action="compose">${icon('plus', 'ico-sm')}Gönderi</button>` : `<button class="btn ${p.following ? 'btn-success' : 'btn-primary'}" data-action="follow-page" data-id="${p.id}">${p.following ? icon('check', 'ico-sm') + 'Takip ediliyor' : 'Takip et'}</button>${!K.canMessage() ? '' : LIVE ? (U(p.owner) ? `<button class="btn" data-action="dm" data-id="${esc(p.owner)}">${icon('message', 'ico-sm')}Mesaj gönder</button>` : '') + (K.siteAdmin() && p.srv ? `<button class="btn" data-action="adm-edit" data-id="${p.id}">${icon('edit', 'ico-sm')}Sayfayı düzenle</button>` : '') : `<a class="btn" href="#/mesajlar">${icon('message', 'ico-sm')}Mesaj gönder</a>`}`}${K.siteAdmin() && !own && p.srv && !K.canMessage() ? admBtns(p.id, 'e', 'Sayfayı') : ''}</div>
        </div>
        ${tabs([...(own ? [['istatistik', 'İstatistik & yönetim']] : []), ['gonderiler', 'Gönderiler'], ['hakkinda', 'Hakkında'], ['medya', 'Medya']], tab, base)}
      </section>
      ${body}`
    };
  };

  /* ---------- kişiler: takip, takipçiler, üye listesi ---------- */
  V.uyeler = (r) => {
    const cn = state.connections; cn.followers = cn.followers || [];
    const sugg = state.role === 'uye';   // kişi önerileri yalnızca bireysel kullanıcılara
    const invites = cn.incoming.map((x, i) => ({ x, i })).filter(({ x }) => x.kind === 'community' && C(x.id));
    let tab = r.q.get('tab') || 'takipciler';
    if (tab === 'gelen') tab = 'takipciler';
    if (tab === 'gonderilen') tab = 'takip';
    if ((tab === 'oneriler' && !sugg) || (tab === 'davetler' && !invites.length) || !['takipciler', 'takip', 'davetler', 'oneriler', 'liste'].includes(tab)) tab = 'takipciler';
    const person = (id, extra = '') => { const u = U(id); if (!u) return ''; return `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<a class="grow" href="#/kisi/${u.id}"><b>${esc(u.name)}</b><span>@${esc(u.handle)} · ${esc(u.city)}</span></a><div class="btn-row">${followBtn(u.id)}${extra}</div></div>`; };
    let body = '';
    if (tab === 'takipciler') {
      body = cn.followers.length ? `<section class="card"><div class="list">${cn.followers.map((id) => person(id, `<button class="btn btn-sm btn-ghost" data-action="follower-remove" data-id="${id}" aria-label="${esc(U(id)?.name || '')} takipçilerinden çıkar">Çıkar</button>`)).join('')}</div></section>` : `<div class="card">${empty('users', 'Henüz takipçin yok', 'Seni takip edenler burada görünür.')}</div>`;
    } else if (tab === 'takip') {
      body = cn.friends.length ? `<section class="card"><div class="list">${cn.friends.map((id) => person(id)).join('')}</div></section>` : `<div class="card">${empty('userPlus', 'Kimseyi takip etmiyorsun', 'Üye listesinden kişileri takip edebilirsin; istediğin zaman takibi bırakırsın.')}</div>`;
    } else if (tab === 'davetler') {
      body = `<section class="card"><div class="list">${invites.map(({ x, i }) => { const c = C(x.id); return `<div class="list-item">${avatar({ ...c, kind: 'community' }, 'md')}<a class="grow" href="#/topluluk/${c.id}"><b>${esc(c.name)}</b><span>${esc(x.note || 'Topluluk davetiyesi')}</span></a><div class="btn-row"><button class="btn btn-sm btn-primary" data-action="conn-accept" data-i="${i}">Katıl</button><button class="btn btn-sm" data-action="conn-decline" data-i="${i}">Sil</button></div></div>`; }).join('')}</div></section>`;
    } else if (tab === 'oneriler') {
      const list = cn.suggestions.filter((s) => !cn.friends.includes(s.id) && U(s.id));
      body = list.length ? `<div class="grid-cards">${list.map((s) => { const u = U(s.id); return `<article class="card card-pad stack" style="justify-items:center;text-align:center">${avatar({ ...u, kind: 'user' }, 'xl')}<div><b>${esc(u.name)}</b><p class="small muted">${esc(u.city)} · ${mutual(s.mutual)}</p></div><div class="btn-row" style="width:100%;justify-content:center">${followBtn(u.id)}<button class="btn btn-sm" data-action="conn-dismiss" data-id="${u.id}" aria-label="Öneriyi kaldır">${icon('x', 'ico-sm')}</button></div></article>`; }).join('')}</div>` : `<div class="card">${empty('users', 'Şimdilik öneri yok', 'Yeni topluluklara katıldıkça öneriler gelir.')}</div>`;
    } else if (LIVE) {
      const x = UI.people, last = Math.max(0, Math.ceil(x.total / (x.size || 1)) - 1);
      const pg = (n, l, off) => `<button class="btn btn-sm" data-action="people-page" data-page="${n}" ${off ? 'disabled' : ''}>${l}</button>`;
      body = `<form class="card card-pad row" data-form="people-search" role="search" style="gap:8px;flex-wrap:wrap"><label class="sr-only" for="pp-q">Üyelerde ara</label><input class="input grow" id="pp-q" name="q" type="search" maxlength="60" value="${esc(x.q)}" placeholder="Ad, kullanıcı adı, şehir ya da bölüm" autocomplete="off" style="min-width:200px"><button class="btn btn-primary">Ara</button></form>
        <section class="card"><div class="list">${!x.keys ? '<div class="list-item muted" role="status">Yükleniyor…</div>' : x.error ? `<div class="list-item muted">${esc(x.error)}</div>` : x.keys.map((id) => { const u = U(id); return u ? `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<a class="grow" href="${id === state.me ? '#/profil' : '#/kisi/' + id}"><b>${esc(u.name)}${id === state.me ? ' (sen)' : ''}</b><span>@${esc(u.handle)}${u.dept ? ' · ' + esc(u.dept) : u.city ? ' · ' + esc(u.city) : ''}</span></a><div class="btn-row">${followBtn(id)}</div></div>` : ''; }).join('') || '<div class="list-item muted">Sonuç yok.</div>'}</div>
        ${x.keys && last ? `<div class="row card-pad" style="gap:8px;justify-content:center">${pg(x.page - 1, 'Önceki', !x.page)}<span class="small muted">${x.page + 1} / ${last + 1}</span>${pg(x.page + 1, 'Sonraki', x.page >= last)}</div>` : ''}</section>`;
    } else {
      const q = lower(UI.memberQ);
      const lead = K.commsFor('mod'), admin = lead.length > 0;
      if (admin && !lead.includes(UI.adminComm)) UI.adminComm = lead[0];
      const comm = admin ? C(UI.adminComm) : null;
      const roleOf = (id) => { for (const c of Object.values(state.communities)) { if (c.admins.includes(id)) return ['Yönetici', 'amber', c.name]; } for (const c of Object.values(state.communities)) { if (c.moderators.includes(id)) return ['Moderatör', 'cyan', c.name]; } return ['Üye', '', '']; };
      const roleCtl = (u) => {
        if (!admin || u.id === state.me) { const [rl, cls] = roleOf(u.id); return `<span class="badge ${cls}">${rl}</span>`; }
        if (comm.admins.includes(u.id)) return '<span class="badge amber">Yönetici</span>';
        return `<label class="sr-only" for="mr-${u.id}">${esc(u.name)} · ${esc(comm.name)} yetkisi</label><select class="select role-sel" id="mr-${u.id}" data-change="member-role" data-id="${u.id}">${[['uye', 'Üye'], ['moderator', 'Moderatör']].map(([v, l]) => `<option value="${v}" ${(v === 'moderator') === comm.moderators.includes(u.id) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      };
      const list = Object.values(state.users).filter((u) => !q || lower(u.name + ' ' + u.city).includes(q));
      body = `<section class="card"><div class="card-pad stack" style="padding-bottom:8px"><form class="top-search" style="max-width:none;margin:0" data-form="noop" role="search">${icon('search')}<input type="search" id="member-q" value="${esc(UI.memberQ)}" placeholder="Üyelerde ara…" aria-label="Üyelerde ara" autocomplete="off"></form>
          ${admin ? `<div class="role-bar">${icon('shield', 'ico-sm')}<span>Yetki verdiğin topluluk</span><label class="sr-only" for="admin-comm">Topluluk</label><select class="select" id="admin-comm" data-change="admin-comm" style="width:auto">${lead.map((id) => `<option value="${id}" ${UI.adminComm === id ? 'selected' : ''}>${esc(C(id).name)}</option>`).join('')}</select><span class="xs muted">Üyeyi moderatör yapınca gönderileri kaldırabilir, etkinlik oluşturabilir ve şikâyetleri inceler.</span></div>` : ''}</div>
        <div class="list" id="member-list">${list.map((u) => { const where = roleOf(u.id)[2]; return `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<a class="grow" href="${u.id === state.me ? '#/profil' : '#/kisi/' + u.id}"><b>${esc(u.name)}${u.id === state.me ? ' (sen)' : ''}</b><span>${esc(u.city)}${where ? ' · ' + esc(where) : ''}</span></a><div class="btn-row">${roleCtl(u)}${followBtn(u.id)}</div></div>`; }).join('') || '<div class="list-item muted">Sonuç yok.</div>'}</div></section>`;
    }
    const T = [['takipciler', `Takipçiler (${cn.followers.length})`], ['takip', `Takip edilenler (${cn.friends.length})`], ...(invites.length ? [['davetler', `Topluluk davetleri (${invites.length})`]] : []), ...(sugg ? [['oneriler', 'Öneriler']] : []), ['liste', 'Üye listesi']];
    return {
      title: 'Kişiler',
      html: `<div class="page-head"><div><h1>Kişiler</h1><p>Takipçilerin, takip ettiklerin ve platformdaki üyeler. Takibi istediğin zaman bırakabilirsin.</p></div></div>
        <section class="card" style="overflow:hidden">${tabs(T, tab, '#/uyeler')}</section>
        ${body}`,
      after() { if (LIVE && tab === 'liste' && !UI.people.keys && !UI.people.busy && UI.peopleLoad) UI.peopleLoad('', 0); }
    };
  };

  /* ---------- mesajlar ---------- */
  const convAvatar = (c, size) => c.kind === 'user' ? avatar({ ...U(c.with), kind: 'user' }, size) : avatar({ ...(C(c.community) || { name: c.title, hue: 2 }), kind: 'community' }, size);
  function chatItems(activeId) {
    const last = (c) => c.messages[c.messages.length - 1];
    const preview = (m) => !m ? '' : (m.from === 'me' ? 'Sen: ' : '') + (m.img || (m.src && !m.pdf) ? '📷 Fotoğraf' : m.file ? '📎 ' + m.file : m.text);
    return state.conversations.map((c) => `<li data-title="${esc(lower(c.title))}"><a class="chat-item" href="#/mesajlar/${c.id}" aria-current="${c.id === activeId}"><span class="${c.online ? 'online-dot' : ''}">${convAvatar(c, 'md')}</span><span class="grow"><b class="ellipsis">${esc(c.title)}</b><span class="ellipsis">${esc(preview(last(c)))}</span></span><span style="display:grid;justify-items:end;gap:4px"><span class="xs muted">${last(c) ? timeAgo(last(c).ts).replace(' önce', '') : ''}</span>${c.unread ? `<span class="unread">${c.unread}</span>` : ''}</span></a></li>`).join('');
  }
  V.chatItems = chatItems;
  V.mesajlar = (r) => {
    if (!K.canMessage()) return { title: 'Mesajlar', html: `<div class="page-head"><div><h1>Mesajlar</h1></div></div><section class="card">${empty('lock', 'Mesajlaşma şimdilik kapalı', 'Topluluğun huzuru için üyeler arası özel mesajlaşma şu an kapalı. Duyuruları ve etkinlikleri akışından, gelişmeleri bildirimlerden takip edebilirsin.', '<a class="btn btn-primary" href="#/akis">Akışa dön</a>')}</section>` };
    const mobile = matchMedia('(max-width: 720px)').matches;
    const activeId = r.id || (mobile ? null : state.conversations[0]?.id);
    const conv = state.conversations.find((c) => c.id === activeId);
    if (conv && conv.unread) { if (conv.srv) window.Sync.chatRead(conv); conv.unread = 0; K.save(); }
    return {
      title: 'Mesajlar', layout: 'wide',
      html: `<h1 class="sr-only">Mesajlar</h1>
      <section class="card chat ${r.id ? 'has-active' : ''}">
        <div class="chat-list">
          <div class="chat-list-head"><div class="row-between"><h2 style="font-size:18px">Sohbetler</h2><button class="icon-btn" data-action="new-chat" aria-label="Yeni sohbet">${icon('edit')}</button></div>
            <form class="top-search" style="max-width:none;margin:0;height:40px" data-form="noop" role="search">${icon('search', 'ico-sm')}<input type="search" id="chat-q" placeholder="Sohbetlerde ara" aria-label="Sohbetlerde ara"></form></div>
          <ul id="chat-items">${chatItems(activeId)}</ul>
        </div>
        <div class="chat-pane">
          ${conv ? `
          <div class="chat-head">
            <a class="icon-btn only-mobile" href="#/mesajlar" aria-label="Sohbetlere dön">${icon('chevronLeft')}</a>
            <span class="${conv.online ? 'online-dot' : ''}">${convAvatar(conv, 'md')}</span>
            <div class="grow"><b class="ellipsis">${esc(conv.title)}</b><span class="${conv.online ? '' : 'muted'}" style="${conv.online ? '' : 'color:var(--muted)'}">${esc(conv.subtitle)}${conv.online ? ' · çevrimiçi' : ''}</span></div>
            <div class="menu-wrap"><button class="icon-btn" data-action="toggle-menu" data-menu="chm" aria-label="Sohbet seçenekleri" aria-haspopup="true" aria-expanded="false">${icon('more')}</button>
              <div class="popover" data-popover="chm" hidden>${LIVE && !conv.srv ? '' : `<button data-action="mute-chat" data-id="${conv.id}">${icon('volumeOff')}${conv.muted ? 'Sesini aç' : 'Sessize al'}</button>`}<button data-action="report" data-kind="Sohbet" data-id="${conv.id}">${icon('flag')}Bildir</button>${conv.kind === 'user' ? `<button class="danger" data-action="block-user" data-id="${esc(conv.with || '')}" data-name="${esc(conv.title)}">${icon('ban')}Engelle</button>` : ''}</div></div>
          </div>
          <div class="chat-body" id="chat-body" aria-live="polite">
            ${LIVE ? (conv.srv && conv.more && conv.messages.length >= 20 ? `<button type="button" class="btn btn-sm btn-ghost" style="align-self:center" data-action="chat-older" data-id="${conv.id}">Daha eski mesajlar</button>` : conv.messages.length ? '' : '<span class="chat-day">Henüz mesaj yok</span>') : '<span class="chat-day">Demo sohbeti</span>'}
            ${conv.messages.map((m) => msgBubble(m, conv)).join('')}
          </div>
          <form class="chat-input" data-form="chat" data-id="${conv.id}">
            <label class="icon-btn" title="Görsel veya dosya ekle" style="cursor:pointer">${icon('clip')}<span class="sr-only">Görsel veya dosya ekle</span><input type="file" data-change="chat-file" data-id="${conv.id}" accept="${LIVE ? 'image/jpeg,image/png,image/webp,image/gif,application/pdf' : 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt'}" hidden></label>
            <label class="sr-only" for="chat-text">Mesaj yaz</label>
            <input class="input" id="chat-text" name="text" placeholder="Mesaj yaz…" autocomplete="off" maxlength="2000">
            <button class="btn btn-primary" aria-label="Gönder" style="width:44px;padding:0;border-radius:50%">${icon('send')}</button>
          </form>` : `<div class="chat-empty">${icon('message', 'ico-lg')}<b>Bir sohbet seç</b><span>Bire bir ve topluluk sohbetlerin burada.</span></div>`}
        </div>
      </section>`,
      after() { const b = document.getElementById('chat-body'); if (b) b.scrollTop = b.scrollHeight; }
    };
  };
  function msgBubble(m, conv) {
    const out = m.from === 'me';
    const u = !out && U(m.from);
    const showName = !out && conv.kind === 'group';
    const src = K.safePhoto(m.src);
    const content = src ? (m.pdf ? `<a class="msg-file" href="${esc(src)}" target="_blank" rel="noopener noreferrer">${icon('file')}${esc(m.file || 'Belge.pdf')}</a>` : `<a href="${esc(src)}" target="_blank" rel="noopener noreferrer"><img src="${esc(src)}" alt="Gönderilen fotoğraf"></a>`) + (m.text ? `<span style="display:block">${esc(m.text)}</span>` : '') : m.img ? `<img src="${esc(m.img)}" alt="Gönderilen görsel">` : m.file ? `<span class="msg-file">${icon('file')}${esc(m.file)}</span>` : esc(m.text);
    return `<div class="msg ${out ? 'out' : 'in'}">${showName ? `<span class="from">${esc(u ? u.name : 'Üye')}</span>` : ''}${content}<small>${fmt.clock(m.ts)}${LIVE && !out && conv.srv ? `<button type="button" class="msg-flag" data-action="report" data-kind="Mesaj" data-id="${esc(m.id)}" title="Mesajı bildir" aria-label="Bu mesajı bildir">${icon('flag', 'ico-sm')}</button>` : ''}</small></div>`;
  }
  V.msgBubble = msgBubble;

  /* ---------- bildirimler ---------- */
  const NT = { like: ['heart', 'var(--pink)', 'Beğeni'], community: ['users', 'var(--green)', 'Topluluk'], event: ['calendar', 'var(--purple)', 'Etkinlik'], request: ['userPlus', 'var(--cyan)', 'Üyelik'], sponsor: ['gift', 'var(--amber)', 'Sponsor'] };
  V.bildirimler = () => {
    const f = UI.notifFilter;
    const s = state.notifSettings;
    let list = K.myNotifs().slice().sort((a, b) => b.ts - a.ts);
    if (f === 'unread') list = list.filter((n) => !n.read);
    else if (f === 'social') list = list.filter((n) => n.type === 'like');
    else if (f !== 'all') list = list.filter((n) => n.type === f);
    const toggles = Object.entries(NT).map(([k, [ic, , label]]) => `<div class="setting-row"><div class="row" style="gap:10px">${icon(ic)}<b>${label}</b></div><label class="switch"><input type="checkbox" data-change="notif-setting" data-key="${k}" ${s[k] ? 'checked' : ''} aria-label="${label} bildirimleri"><span></span></label></div>`).join('');
    return {
      title: 'Bildirimler',
      html: `<div class="page-head"><div><h1>Bildirimler</h1><p>Önemli gelişmeler tek yerde; yoğunluğu sen yönetirsin.</p></div><button class="btn" data-action="notif-read-all">${icon('check', 'ico-sm')}Tümünü okundu işaretle</button></div>
        ${chips([['all', 'Tümü'], ['unread', 'Okunmamış'], ['social', 'Beğeni'], ['community', 'Topluluk'], ['event', 'Etkinlik'], ['request', 'Üyelik'], ['sponsor', 'Sponsor']], f, 'notif-filter')}
        <section class="card" style="overflow:hidden">${list.length ? list.map((n) => { const [ic, col] = NT[n.type]; const who = n.who ? { ...U(n.who), kind: 'user' } : n.community ? { ...C(n.community), kind: 'community' } : { name: NT[n.type][2], hue: 1, kind: 'page' }; return `<button class="notif ${n.read ? '' : 'unread'}" data-action="notif-open" data-id="${n.id}"><span class="notif-ico">${avatar(who, 'md')}<span class="type" style="background:${col}">${icon(ic)}</span></span><span class="grow">${n.text}<span class="when">${timeAgo(n.ts)}</span></span>${n.read ? '' : '<span class="dot-unread" aria-label="Okunmadı"></span>'}</button>`; }).join('') : empty('bell', 'Bildirim yok', 'Bu filtrede gösterilecek bir şey kalmadı.')}</section>
        <section class="card card-pad only-narrow-settings">${notifSettingsHTML(toggles, s)}</section>`,
      rail: `<section class="card card-pad">${notifSettingsHTML(toggles, s)}</section>`
    };
  };
  function notifSettingsHTML(toggles, s) {
    return `<h2 style="font-size:16px;margin-bottom:4px">Bildirim ayarları</h2><p class="small muted" style="margin-bottom:8px">${LIVE ? 'İstemediğin türleri kapatabilirsin.' : 'Türe göre sessize al, sıklığı belirle.'}</p>${toggles}${LIVE ? '' : `
      <div class="setting-row"><div><b>Sıklık</b><span class="muted">Özet olarak da alabilirsin</span></div><select class="select" style="width:auto" data-change="notif-freq" aria-label="Bildirim sıklığı">${['Anında', 'Günlük özet', 'Haftalık özet'].map((x) => `<option ${s.frequency === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="setting-row"><div><b>Sessiz saatler</b><span class="muted">23:00 – 08:00 arası bildirim gönderme</span></div><label class="switch"><input type="checkbox" data-change="notif-quiet" ${s.quiet ? 'checked' : ''} aria-label="Sessiz saatler"><span></span></label></div>`}`;
  }

  /* ---------- medya arşivi ---------- */
  function galleryItems() {
    const fromPosts = [];
    state.posts.forEach((p) => p.media.forEach((m) => { if (p.community) fromPosts.push({ ...m, community: p.community, caption: (p.text || '').slice(0, 60), kind: 'Fotoğraf' }); }));
    return [...fromPosts.filter((m) => m.src && !m.video), ...state.gallery.filter((g) => g.kind !== 'Video')];
  }
  let galleryCache = [];
  function galleryTile(g, list) {
    galleryCache = list;
    const i = list.indexOf(g);
    return `<button class="tile" data-action="lightbox-gallery" data-i="${i}" aria-label="${esc(g.caption)} — büyüt">${media(g)}<span class="tile-cap">${esc(g.caption)}</span></button>`;
  }
  V.galleryList = () => galleryCache;
  V.medya = () => {
    let items = galleryItems();
    if (UI.mediaComm !== 'all') items = items.filter((g) => g.community === UI.mediaComm);
    const comms = Object.values(state.communities).filter((c) => c.joined || c.type === 'Herkese açık');
    return {
      title: 'Medya arşivi',
      html: `<div class="page-head"><div><h1>Medya arşivi ve galeri</h1><p>Toplulukların paylaştığı fotoğraflar tek arşivde.</p></div></div>
        <div class="row pad-x" style="flex-wrap:wrap;gap:8px">
          <label class="sr-only" for="media-comm">Topluluk</label>
          <select class="select" id="media-comm" data-change="media-comm" style="width:auto;flex:1;min-width:200px"><option value="all">Tüm topluluklar</option>${comms.map((c) => `<option value="${c.id}" ${UI.mediaComm === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        </div>
        ${items.length ? `<div class="gallery">${items.map((g) => galleryTile(g, items)).join('')}</div>` : `<div class="card">${empty('image', 'Medya bulunamadı', 'Filtreleri değiştir.')}</div>`}
        <div class="callout pad-x">${icon('info')}<span>Görsellerde alternatif metin desteği bulunur; yüklenen fotoğrafların konum bilgisi silinir.</span></div>`
    };
  };

  /* ---------- profil ---------- */
  V.profil = (r) => V.kisi({ ...r, id: state.me });
  // Kişisel bilgiler (öğrenci no, telefon): profil görünürlüğüne göre gösterilir; gönderiler etkilenmez
  const privateInfo = (u, self) => {
    const rows = [u.studentNo ? ['Öğrenci numarası', u.studentNo] : null, u.phone ? ['Telefon', u.phone] : null].filter(Boolean);
    if (self) {
      const v = K.visibilityOf(u);
      return `<div class="private-box"><div class="row" style="gap:8px">${icon('lock', 'ico-sm')}<b class="small">Kişisel bilgiler</b><span class="badge">${esc(v)}</span></div>
        ${rows.length ? rows.map(([k, x]) => `<div class="meta-line"><span class="muted">${k}:</span> ${esc(x)}</div>`).join('') : '<p class="xs muted" style="margin:0">Öğrenci numaran ya da telefonun kayıtlı değil.</p>'}
        <p class="xs muted" style="margin:0">Bunları ${v === 'Herkes' ? '' : 'yalnızca '}<b>${esc(K.VIS_DESC[v] || v).replace(/^Yalnızca /, '').toLocaleLowerCase('tr')}</b> görür. Gönderilerin ve paylaşımların bu ayardan etkilenmez. <a class="link" href="#/ayarlar">Değiştir</a>${u.phone ? '' : ' · <button class="link" type="button" data-action="edit-profile">Telefon ekle</button>'}</p></div>`;
    }
    if (!rows.length) return '';
    return K.canSeePrivate(u) ? rows.map(([k, x]) => `<div class="meta-line">${icon('lock', 'ico-sm')}<span class="muted">${k}:</span> ${esc(x)}</div>`).join('') : `<div class="meta-line muted">${icon('lock', 'ico-sm')}Kişisel bilgileri gizli</div>`;
  };
  V.kisi = (r) => {
    const u = U(r.id);
    const ask = LIVE && r.id !== state.me && /^x\d+$/.test(r.id) ? () => UI.personLoad && UI.personLoad(r.id) : undefined;
    if (ask && UI.personErr[r.id]) return { title: 'Kişi', html: `<div class="card">${empty('user', 'Profil açılamadı', esc(UI.personErr[r.id]), '<a class="btn btn-primary" href="#/uyeler?tab=liste">Üye listesi</a>')}</div>` };
    if (!u && ask) return { title: 'Kişi', html: '<div class="card card-pad muted" role="status">Profil yükleniyor…</div>', after: ask };
    if (!u) return V.notfound();
    const self = u.id === state.me;
    const tab = r.q.get('tab') || 'gonderiler';
    const base = self ? '#/profil' : '#/kisi/' + u.id;
    const cn = state.connections;
    const myComms = Object.values(state.communities).filter((c) => self ? c.joined : (c.moderators.includes(u.id) || c.admins.includes(u.id)));
    const posts = state.posts.filter((p) => p.author.kind === 'user' && p.author.id === u.id);
    let body = '';
    if (tab === 'gonderiler') body = posts.length ? posts.map(postCard).join('') : `<div class="card">${empty('layers', 'Henüz gönderi yok', self ? 'İlk paylaşımını yap!' : 'Bu kişi henüz paylaşım yapmadı.', self ? `<button class="btn btn-primary" data-action="compose">Gönderi oluştur</button>` : '')}</div>`;
    else if (tab === 'hakkinda') body = `<section class="card card-pad stack"><h2 style="font-size:16px">Hakkında</h2><p>${esc(u.bio || '')}</p>${u.dept ? `<div class="meta-line">${icon('school')}${esc(u.dept)}</div>` : ''}${u.grad ? `<div class="meta-line">${icon('school')}Mezun${u.gradYear ? ` (${esc(u.gradYear)})` : ''}</div>` : ''}<div class="meta-line">${icon('pin')}${esc(u.city)}</div>${u.title ? `<div class="meta-line">${icon('shield')}${esc(u.title)}</div>` : ''}<div class="meta-line">${icon('clock')}${u.joined || !LIVE ? esc(u.joined || '2023') + ' yılından beri üye' : 'Ustaworld üyesi'}</div>${privateInfo(u, self)}${(() => { const assigned = (u.tags || []).map(T).filter(Boolean); const own = self ? state.followedTags.filter((id) => !(u.tags || []).includes(id)).map(T).filter(Boolean) : []; return assigned.length || own.length ? `<h3 style="font-size:15px;margin-top:8px">Etiketler</h3>${assigned.length ? `<div class="stack" style="gap:6px"><span class="xs muted">Topluluk liderinin atadığı</span><div class="tag-row">${assigned.map((t) => tagChip(t)).join('')}</div></div>` : ''}${own.length ? `<div class="stack" style="gap:6px"><span class="xs muted">Kendi seçtiğin ilgi alanları</span><div class="tag-row">${own.map((t) => tagChip(t)).join('')}</div></div>` : ''}` : ''; })()}${(() => { const pj = (state.projects || []).filter((x) => x.members.includes(u.id)); return pj.length ? `<h3 style="font-size:15px;margin-top:8px">Projeler</h3><div class="stack">${pj.map((x) => `<a class="row" href="#/proje/${x.id}"><span class="av av-sm sq tpl-ic">${icon('layers', 'ico-sm')}</span><b class="small grow">${esc(x.title)}</b>${x.owner === u.id ? '<span class="badge amber">Proje lideri</span>' : '<span class="badge">Üye</span>'}</a>`).join('')}</div>` : ''; })()}<h3 style="font-size:15px;margin-top:8px">Topluluklar</h3><div class="stack">${myComms.map((c) => `<a class="row" href="#/topluluk/${c.id}">${avatar({ ...c, kind: 'community' }, 'sm')}<b class="small">${esc(c.name)}</b></a>`).join('') || '<span class="muted small">—</span>'}</div>${self ? `<div class="callout">${icon('eye')}<span>Profil görünürlüğün: <b>${esc(state.privacy.visibility)}</b>. <a class="link" href="#/ayarlar">Değiştir</a></span></div>` : ''}</section>`;
    if (tab === 'hakkinda' && self && !K.isBrand()) body += interestCard(posts);
    if (tab === 'fotograflar') { const imgs = posts.flatMap((p) => p.media.map((m, i) => ({ m, p, i }))); body = imgs.length ? `<div class="gallery">${imgs.map(({ m, p, i }) => `<button class="tile" data-action="lightbox" data-post="${p.id}" data-i="${i}" aria-label="Görseli büyüt">${media(m)}</button>`).join('')}</div>` : `<div class="card">${empty('image', 'Fotoğraf yok', 'Paylaşılan fotoğraflar burada görünür.')}</div>`; }
    else if (tab === 'etkinlikler') { const evs = self ? state.events.filter((e) => e.attending || e.interested) : LIVE ? state.events.filter((e) => (u.events || []).includes(e.id)) : state.events.slice(0, 2); body = `<section class="card"><div class="list">${evs.map((e) => `<a class="event-row" href="#/etkinlik/${e.id}">${dateBlock(e.start)}<span class="grow"><b style="display:block">${esc(e.title)}</b><span class="small muted">${esc(e.location)}</span></span>${!self && LIVE ? '' : e.attending ? '<span class="badge green">Katılıyor</span>' : e.interested ? '<span class="badge blue">İlgileniyor</span>' : ''}</a>`).join('') || `<div class="list-item muted">${!self && LIVE && !u.open ? 'Bu kişinin etkinlikleri gizli.' : 'Etkinlik yok.'}</div>`}</div></section>`; }
    else if (tab === 'belgeler') body = docsTab(u, self);
    return {
      title: u.name,
      html: `<section class="card edge profile-head">
        <div class="cover-wrap">${K.safePhoto(u.cover) ? media({ src: u.cover, alt: u.name + ' kapak fotoğrafı' }, 'profile-cover') : `<div class="scene profile-cover g${(u.hue || 0) % 6}"></div>`}${self && !K.isBrand() ? `<div class="cover-tools"><label class="btn btn-sm cover-btn">${icon('image', 'ico-sm')}${K.safePhoto(u.cover) ? 'Kapağı değiştir' : 'Kapak fotoğrafı ekle'}<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="user-cover"></label>${K.safePhoto(u.cover) ? '<button class="btn btn-sm cover-btn" data-action="user-cover-del">Kaldır</button>' : ''}</div>` : ''}</div>
        <div class="profile-info">
          <div class="av-wrap">${avatar({ ...u, kind: 'user' }, 'xl')}${self ? `<label class="av-edit" title="Profil fotoğrafı">${icon('image', 'ico-sm')}<span class="sr-only">Profil fotoğrafını değiştir</span><input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="pp-file"></label>` : ''}</div>
          <div class="grow"><h1>${esc(u.name)}${gradBadge(u, self)}</h1>${(() => { const tg = [...new Set([...(u.tags || []), ...(self ? state.followedTags : [])])].map(T).filter(Boolean); return tg.length ? `<div class="tag-row profile-tags" aria-label="Etiketler">${tg.slice(0, 8).map((t) => tagChip(t)).join('')}</div>` : ''; })()}<p class="muted small">@${esc(u.handle)} · ${esc(u.city)} · ${posts.length} gönderi · ${self ? (cn.followers || []).length : LIVE ? num(u.followersN || 0) : 14 + (u.hue || 0) * 3} takipçi · ${self ? cn.friends.length : LIVE ? num(u.followingN || 0) : 9 + (u.hue || 0)} takip</p></div>
          <div class="profile-actions">${self ? `<button class="btn" data-action="edit-profile">${icon('edit', 'ico-sm')}Profili düzenle</button><a class="btn" href="#/ayarlar" aria-label="Gizlilik ayarları">${icon('lock', 'ico-sm')}Gizlilik</a>` : `${followBtn(u.id, false)}${K.canMessage() ? `<button class="btn" data-action="dm" data-id="${u.id}">${icon('message', 'ico-sm')}Mesaj</button>` : ''}
            <div class="menu-wrap"><button class="btn" data-action="toggle-menu" data-menu="um" aria-label="Diğer" aria-haspopup="true" aria-expanded="false">${icon('more')}</button><div class="popover" data-popover="um" hidden><button data-action="report" data-kind="Profil" data-id="${u.id}">${icon('flag')}Profili bildir</button><button class="danger" data-action="block-user" data-id="${u.id}" data-name="${esc(u.name)}">${icon('ban')}Engelle</button>${LIVE && K.siteAdmin() ? `<hr><div class="menu-label">Site yöneticisi</div><button data-action="adm-user" data-id="${window.Sync.uidOf(u.id)}">${icon('shield')}Üye bilgisi ve düzenleme</button>` : ''}</div></div>`}</div>
        </div>
        ${tabs([['gonderiler', 'Gönderiler'], ['hakkinda', 'Hakkında'], ['belgeler', 'Belgeler'], ['fotograflar', 'Fotoğraflar'], ['etkinlikler', 'Etkinlikler']], tab, base)}
      </section>${body}`,
      after: ask
    };
  };

  /* ---------- profil belgeleri (sertifika, proje, CV · PDF) ---------- */
  const DOC_CATS = [['sertifika', 'Sertifikalar', 'badgeCheck'], ['proje', 'Projeler', 'layers'], ['cv', 'CV', 'file']];
  const kb = (n) => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  // Bu site üzerinden kazanılan sertifikalar (etkinlik katılımı, eğitim): dijital PDF olarak indirilir
  function siteCerts(u, self) {
    const list = K.certsOf(u.id);
    return `<section class="card card-pad stack cert-sec"><div class="row-between" style="flex-wrap:wrap;gap:8px"><div><h2 class="row" style="font-size:16px;gap:6px">${icon('badgeCheck', 'ico-sm')}Ustaworld sertifikaları</h2><p class="small muted" style="margin:0">${self ? 'Bu site üzerinden katıldığın etkinlik ve tamamladığın eğitimlerin sertifikaları. PDF olarak indirip CV’ne ekleyebilirsin.' : 'Bu site üzerinden kazanılan sertifikalar.'}</p></div></div>
      ${list.length ? `<div class="cert-list">${list.map((c) => `<div class="cert-item"><span class="cert-seal" aria-hidden="true">${icon(c.kind === 'training' ? 'school' : 'calendar')}</span><span class="grow" style="min-width:0"><b>${esc(c.title)}</b><span class="xs muted">${c.kind === 'training' ? 'Eğitim' : 'Etkinlik katılımı'} · ${esc(c.by)} · ${fmt.short(c.ts)}${c.hours ? ` · ${c.hours} saat` : ''}</span><span class="xs muted">Doğrulama kodu: <code>${K.certCode(u.id, c.id)}</code></span></span><button class="btn btn-sm" data-action="cert-pdf" data-user="${esc(u.id)}" data-id="${esc(c.id)}">${icon('download', 'ico-sm')}PDF</button></div>`).join('')}</div>` : `<p class="small muted" style="margin:0">${self ? 'Henüz sertifikan yok. Etkinliklere katılıp eğitimleri tamamladıkça burada otomatik olarak oluşur.' : 'Henüz sertifika yok.'}</p>`}</section>`;
  }
  function docsTab(u, self) {
    const docs = state.docs.filter((d) => d.owner === u.id).sort((a, b) => b.ts - a.ts);
    const head = `<div class="row-between" style="flex-wrap:wrap;gap:8px"><div><h2 style="font-size:16px">Belgeler</h2><p class="small muted" style="margin:0">${self ? 'Sertifikalarını, yaptığın projeleri ve CV’ni PDF olarak ekle.' : 'Sertifikalar, projeler ve CV.'}</p></div>${self ? `<button class="btn btn-primary" data-action="doc-add">${icon('plus', 'ico-sm')}Belge ekle</button>` : ''}</div>`;
    if (!docs.length) return siteCerts(u, self) + `<section class="card card-pad stack">${head}${empty('file', 'Henüz belge yok', self ? 'İlk PDF’ini ekleyerek profilini güçlendir.' : LIVE && !u.docsOpen ? 'Bu kişinin belgeleri sana kapalı ya da henüz belge eklemedi.' : 'Bu kişi henüz belge eklemedi.')}</section>`;
    return siteCerts(u, self) + `<section class="card card-pad stack">${head}${DOC_CATS.map(([k, label, ic]) => { const list = docs.filter((d) => d.cat === k); return list.length ? `<div class="stack" style="gap:8px"><h3 class="doc-cat">${icon(ic, 'ico-sm')}${label} <span class="muted">${list.length}</span></h3><div class="doc-list">${list.map((d) => `<div class="doc-item"><span class="doc-ico" aria-hidden="true">PDF</span><span class="grow"><b>${esc(d.title)}</b><span class="xs muted">${esc(d.name)} · ${kb(d.size)} · ${timeAgo(d.ts)}</span></span><div class="btn-row"><button class="btn btn-sm" data-action="doc-open" data-id="${esc(d.id)}">${icon('download', 'ico-sm')}Aç</button>${self ? `<button class="icon-btn" data-action="doc-del" data-id="${esc(d.id)}" aria-label="${esc(d.title)} belgesini sil">${icon('trash')}</button>` : admBtns(d.id, 'ed', 'Belgeyi')}</div></div>`).join('')}</div></div>` : ''; }).join('')}
      ${self ? `<p class="xs muted" style="margin:0">${icon('eye', 'ico-sm')} Belgelerini, kişisel bilgilerini görebilenler açabilir (<b>${esc(state.privacy.visibility)}</b>).${LIVE ? ' İlanına başvurduğun sponsor da görür.' : ''} <a class="link" href="#/ayarlar">Değiştir</a></p>` : ''}</section>`;
  }
  V.DOC_CATS = DOC_CATS;

  /* ---------- etiketler ve iş & staj ilanları ---------- */
  const JOB_TYPES = ['İş', 'Staj', 'Yarı zamanlı', 'Gönüllü'];
  const JOB_MODES = ['Yerinde', 'Hibrit', 'Uzaktan'];
  const HEXC = /^#[0-9a-f]{6}$/i;
  const T = (id) => state.tags.find((t) => t.id === id);
  function tagChip(t, attrs = '') {
    if (!t) return '';
    const c = HEXC.test(t.color) ? t.color : '#437EF5';
    return attrs ? `<button type="button" class="tag-chip" style="--tag:${c}" ${attrs}>${esc(t.name)}</button>` : `<span class="tag-chip" style="--tag:${c}">${esc(t.name)}</span>`;
  }
  function jobCard(l) {
    const pg = P(l.page) || { name: 'Silinmiş sayfa', hue: 0 };
    const own = K.isBrand() && l.page === K.BRAND_PAGE;
    const followed = l.tags.some((id) => K.myTags().includes(id));
    return `<article class="card job-card" aria-label="${esc(l.title)}">
      <div class="job-head">${avatar({ ...pg, kind: 'page' }, 'md')}<div class="grow"><h3><span>${esc(l.title)}</span></h3><div class="small muted"><a href="#/sayfa/${esc(l.page)}">${esc(pg.name)}</a>${verified(pg.verified)} · ${timeAgo(l.ts)}</div></div>${K.promoOf('listing', l.id) ? `<span class="badge promo">${icon('sparkle', 'ico-sm')}Öne çıkan</span>` : ''}${followed && !own ? '<span class="badge green">Sana uygun</span>' : ''}</div>
      <div class="job-meta"><span class="badge blue">${esc(l.type)}</span><span class="badge">${esc(l.mode)}</span><span class="meta-line">${icon('pin', 'ico-sm')}${esc(l.city)}</span><span class="meta-line">${icon('clock', 'ico-sm')}${daysLeft(l.deadline)}</span></div>
      <p class="job-desc">${esc(l.desc)}</p>
      <div class="tag-row">${l.tags.map((id) => tagChip(T(id), `data-action="jobs-tag" data-value="${esc(id)}" aria-label="${esc(T(id) ? T(id).name : '')} etiketine göre filtrele"`)).join('')}</div>
      <div class="job-foot"><span class="small muted">${num(l.applicants)} başvuru</span><div class="btn-row">${own ? `${LIVE ? `<button class="btn btn-sm" data-action="job-people" data-id="${esc(l.id)}">${icon('users', 'ico-sm')}Başvuranlar</button>` : ''}${promoBtn('listing', l.id, l.deadline > Date.now()).replace('class="btn"', 'class="btn btn-sm"')}<button class="btn btn-sm btn-danger" data-action="job-del" data-id="${esc(l.id)}">${icon('trash', 'ico-sm')}Kaldır</button>` : `<button class="btn btn-sm ${l.saved ? 'btn-soft' : ''}" data-action="job-save" data-id="${esc(l.id)}" aria-pressed="${!!l.saved}">${icon('bookmark', 'ico-sm')}${l.saved ? 'Kaydedildi' : 'Kaydet'}</button>${K.isBrand() ? '' : `<button class="btn btn-sm ${l.applied ? 'btn-success' : 'btn-primary'}" data-action="job-apply" data-id="${esc(l.id)}" ${l.applied ? 'disabled' : ''}>${l.applied ? icon('check', 'ico-sm') + 'Başvuruldu' : 'Başvur'}</button>`}${admBtns(l.id, 'ed', 'İlanı')}`}</div></div>
    </article>`;
  }
  V.ilanlar = (r) => {
    const J = UI.jobs;
    const brand = K.isBrand();
    const tab = r.q.get('tab') || 'tum';
    const now = Date.now();
    let list = state.listings.slice();
    if (tab === 'benim') list = list.filter((l) => l.page === K.BRAND_PAGE);
    else if (tab === 'kaydedilen') list = list.filter((l) => l.saved || l.applied);
    else list = list.filter((l) => l.deadline > now);
    if (J.type !== 'Tümü') list = list.filter((l) => l.type === J.type);
    if (J.mode !== 'all') list = list.filter((l) => l.mode === J.mode);
    if (J.tags.length) list = list.filter((l) => l.tags.some((id) => J.tags.includes(id)));
    if (J.followed && K.myTags().length) list = list.filter((l) => l.tags.some((id) => K.myTags().includes(id)));
    if (J.q) { const q = lower(J.q); list = list.filter((l) => lower(l.title + ' ' + l.desc + ' ' + l.city + ' ' + ((P(l.page) || {}).name || '')).includes(q)); }
    list.sort(J.sort === 'son' ? (a, b) => a.deadline - b.deadline : (a, b) => b.ts - a.ts);
    if (tab !== 'benim') list = promoTop('listing', list);
    const active = J.type !== 'Tümü' || J.mode !== 'all' || J.tags.length || J.followed || J.q;
    const T3 = [['tum', 'Tüm ilanlar'], ['kaydedilen', brand ? 'Kaydettiklerim' : 'Kaydettiklerim & başvurularım'], ...(brand ? [['benim', 'İlanlarım']] : [])];
    const followedTags = state.tags.filter((t) => K.myTags().includes(t.id));
    const assigned = (me().tags || []);
    const tagFollow = `<h2 style="font-size:16px;margin-bottom:4px">Etiket takibi</h2><p class="small muted" style="margin-bottom:10px">İlgi alanlarını seç; bu etiketlerdeki ve topluluk liderinin sana atadığı etiketlerdeki ilanlar “Sana uygun” olarak işaretlenir.</p><div class="list">${state.tags.map((t) => { const lead = assigned.includes(t.id); const on = state.followedTags.includes(t.id); return `<div class="list-item" style="padding:6px 0">${tagChip(t)}<span class="grow"></span>${lead ? `<span class="badge green" title="Topluluk liderin atadı">${icon('shield', 'ico-sm')}Liderin atadı</span>` : `<button class="btn btn-sm ${on ? 'btn-soft' : ''}" data-action="tag-follow" data-id="${esc(t.id)}" aria-pressed="${on}">${on ? 'Takipte' : 'Takip et'}</button>`}</div>`; }).join('') || '<p class="small muted">Henüz etiket yok; topluluk yöneticileri oluşturduğunda burada görünür.</p>'}</div>`;
    return {
      title: 'İş & staj ilanları',
      html: `<div class="page-head"><div><h1>İş ve staj ilanları</h1><p>Sponsorların iş, staj ve gönüllülük ilanları. Etiket seçerek sana uygun olanları bul.</p></div>${brand ? `<button class="btn btn-primary" data-action="job-new">${icon('plus', 'ico-sm')}İlan ver</button>` : ''}</div>
        <section class="card" style="overflow:hidden">${tabs(T3, tab, '#/ilanlar')}</section>
        <section class="card card-pad stack job-filters" aria-label="İlan filtreleri">
          <form class="top-search job-search" role="search" data-form="jobs-search"><span aria-hidden="true">${icon('search')}</span><input type="search" name="q" value="${esc(J.q)}" placeholder="Pozisyon, sponsor veya şehir ara" aria-label="İlanlarda ara" autocomplete="off"></form>
          ${chips([['Tümü', 'Tüm türler'], ...JOB_TYPES.map((t) => [t, t])], J.type, 'jobs-type')}
          ${!state.tags.length ? '' : `<div><div class="xs muted" style="margin-bottom:6px">Etiketler <span>(birden fazla seçebilirsin)</span></div><div class="tag-row">${state.tags.map((t) => tagChip(t, `data-action="jobs-tag" data-value="${esc(t.id)}" aria-pressed="${J.tags.includes(t.id)}"`)).join('')}</div></div>`}
          <div class="row" style="gap:10px;flex-wrap:wrap">
            <select class="select" style="width:auto" data-change="jobs-mode" aria-label="Çalışma şekli"><option value="all">Tüm çalışma şekilleri</option>${JOB_MODES.map((m) => `<option ${J.mode === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
            <select class="select" style="width:auto" data-change="jobs-sort" aria-label="Sıralama"><option value="yeni" ${J.sort === 'yeni' ? 'selected' : ''}>En yeni</option><option value="son" ${J.sort === 'son' ? 'selected' : ''}>Son başvurusu yakın</option></select>
            ${followedTags.length ? `<label class="check small"><input type="checkbox" data-change="jobs-followed" ${J.followed ? 'checked' : ''}>Yalnızca takip ettiğim etiketler</label>` : ''}
            ${active ? `<button class="btn btn-sm btn-ghost" data-action="jobs-clear">${icon('x', 'ico-sm')}Filtreleri temizle</button>` : ''}
          </div>
        </section>
        <p class="small muted" aria-live="polite" style="margin:0 4px">${list.length} ilan</p>
        ${list.length ? list.map(jobCard).join('') : `<div class="card">${empty('briefcase', tab === 'benim' ? 'Henüz ilan vermedin' : 'Bu filtrelere uyan ilan yok', tab === 'benim' ? 'İlk ilanını ver; etiket seçerek doğru kişilere ulaştır.' : 'Etiket veya türü değiştirerek tekrar dene.', tab === 'benim' ? `<button class="btn btn-primary" data-action="job-new">İlan ver</button>` : active ? `<button class="btn" data-action="jobs-clear">Filtreleri temizle</button>` : '')}</div>`}
        <section class="card card-pad only-narrow-settings">${tagFollow}</section>`,
      rail: `<section class="card card-pad">${tagFollow}</section>`
    };
  };
  Object.assign(V, { JOB_TYPES, JOB_MODES, tagChip });

  V.kaydedilenler = () => {
    const posts = state.posts.filter((p) => p.saved);
    return { title: 'Kaydedilenler', html: `<div class="page-head"><div><h1>Kaydedilenler</h1><p>Daha sonra dönmek için kaydettiğin gönderiler.</p></div></div>${posts.length ? posts.map(postCard).join('') : `<div class="card">${empty('bookmark', 'Kaydedilen gönderi yok', 'Gönderi menüsünden “Kaydet”i seçerek buraya ekleyebilirsin.')}</div>`}` };
  };

  /* ---------- ayarlar ---------- */
  function accountCard() {
    const A = window.Auth;
    const a = A.account();
    if (A.mode !== 'account' || !a) {
      return `<section class="card card-pad row-between" style="flex-wrap:wrap"><div class="row" style="gap:12px">${icon('user')}<div><b>Demo modundasın</b><p class="small muted">Değişiklikler hesapsız demo alanına kaydediliyor. Kendi hesabınla devam etmek için kayıt ol.</p></div></div><div class="btn-row"><a class="btn btn-sm" href="#/giris">Giriş yap</a><a class="btn btn-sm btn-primary" href="#/kayit">Kayıt ol</a></div></section>`;
    }
    const d = (ts) => ts ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(ts) : '—';
    const s = A.session();
    return `<section class="card card-pad stack">
      <div class="row-between" style="flex-wrap:wrap"><h2 style="font-size:16px">${icon('user')} Hesap</h2><span class="badge green">${icon('check', 'ico-sm')}Oturum açık${s && s.remember ? ' · hatırlanıyor' : ''}</span></div>
      <dl class="kv">
        <div><dt>Ad soyad</dt><dd>${esc(a.name)}</dd></div>
        <div><dt>Kullanıcı adı</dt><dd>@${esc(a.username)}</dd></div>
        <div><dt>E-posta</dt><dd>${esc(a.email)}</dd></div>
        <div><dt>Hesap türü</dt><dd>${esc(K.ROLES[a.role]?.label || '')}</dd></div>
        <div><dt>Kayıt tarihi</dt><dd>${d(a.created)}</dd></div>
        <div><dt>Önceki giriş</dt><dd>${d(a.prevLogin)}</dd></div>
      </dl>
      <div class="btn-row"><button class="btn btn-sm" data-action="logout">${icon('logout', 'ico-sm')}Çıkış yap</button></div>
    </section>`;
  }
  V.ayarlar = () => {
    const pv = state.privacy;
    return {
      title: 'Ayarlar', layout: 'wide',
      html: `<div class="page-head"><div><h1>Gizlilik ve hesap ayarları</h1><p>Hangi bilginin kimlerce görüleceğini kolayca anla ve değiştir.</p></div></div>
      <div class="callout">${icon('shield')}<span><b>Varsayılan yaklaşım:</b> En az veri, açık rıza, anlaşılır seçenekler ve geri alınabilir tercihler.</span></div>
      ${accountCard()}
      <div class="split" style="display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));align-items:start">
        <div class="stack-lg">
          <section class="card card-pad stack"><h2 style="font-size:16px">${icon('eye')} Profil görünürlüğü</h2><p class="small muted">Kişisel bilgilerini kimler görebilir?</p>
            <div class="vis-scope">
              <div><b class="small">${icon('lock', 'ico-sm')} Bu ayarla gizlenenler</b><ul><li>Öğrenci numaran</li><li>Telefon numaran</li></ul></div>
              <div><b class="small">${icon('eye', 'ico-sm')} Her zaman görünenler</b><ul><li>Adın ve profil fotoğrafın</li><li>Gönderilerin ve paylaşımların</li><li>Okul / bölüm ve şehir</li></ul></div>
            </div>
            <div class="radio-list" role="radiogroup" aria-label="Kişisel bilgilerimi kimler görebilir">${['Herkes', 'Topluluklar', 'Yetkililer'].map((v) => [v, K.VIS_DESC[v]]).map(([v, d]) => `<label class="radio-item"><input type="radio" name="vis" value="${v}" data-change="privacy-vis" ${pv.visibility === v ? 'checked' : ''}><span><b>${v}</b><br><span class="small muted">${d}</span></span></label>`).join('')}</div>
            <p class="xs muted" style="margin:0">Etkinlik kayıt formuna yazdığın telefon ve öğrenci numarası ise yalnızca o etkinliği düzenleyen topluluğun yöneticileri ve moderatörlerine gider.</p></section>
          ${LIVE ? '' : `<section class="card card-pad"><h2 style="font-size:16px;margin-bottom:6px">${icon('tag')} Etiketleme</h2>
            <div class="setting-row"><div><b>Etiketleri onayla</b><span class="muted">Etiketlendiğin gönderiler önce onayına gelsin</span></div><label class="switch"><input type="checkbox" data-change="privacy-toggle" data-key="tagApprove" ${pv.tagApprove ? 'checked' : ''} aria-label="Etiketleri onayla"><span></span></label></div>
            <div class="setting-row"><div><b>Zaman tünelinde göster</b><span class="muted">Onaylanan etiketler profilinde görünsün</span></div><label class="switch"><input type="checkbox" data-change="privacy-toggle" data-key="tagTimeline" ${pv.tagTimeline ? 'checked' : ''} aria-label="Etiketleri zaman tünelinde göster"><span></span></label></div></section>`}
          <section class="card card-pad stack"><h2 style="font-size:16px">${icon('ban')} Engelleme</h2><p class="small muted">Engellenen kişiler sana mesaj gönderemez, seni takip edemez.</p>
            <form class="row" data-form="block-add"><label class="sr-only" for="block-name">Engellenecek kullanıcı</label><input class="input" id="block-name" name="name" placeholder="Kullanıcı adı" required maxlength="40" autocomplete="off"><button class="btn">Engelle</button></form>
            <div class="list">${pv.blocked.length ? pv.blocked.map((b, i) => `<div class="list-item" style="padding:10px 0;flex-wrap:nowrap"><span class="av av-sm" style="background:var(--surface-3);color:var(--muted)">${icon('ban', 'ico-sm')}</span><span class="grow"><b class="small">${esc(b)}</b></span><button class="btn btn-sm" data-action="unblock" data-i="${i}">Engeli kaldır</button></div>`).join('') : '<span class="small muted">Engellenen kimse yok.</span>'}</div></section>
        </div>
        <div class="stack-lg">
          <section class="card card-pad"><h2 style="font-size:16px;margin-bottom:6px">${icon('key')} Oturum güvenliği</h2>
            <div class="setting-row"><div><b>Şifre</b><span class="muted">${K.mode !== 'account' ? 'Demo modunda şifre yok' : (window.Auth.account() || {}).pwChanged ? 'Son değişiklik ' + timeAgo(window.Auth.account().pwChanged) : 'Hesap açıldığından beri değişmedi'}</span></div><button class="btn btn-sm" data-action="change-password">Değiştir</button></div>
            ${K.mode === 'account' ? '' : `<div class="setting-row"><div><b>İki aşamalı doğrulama</b><span class="muted">${pv.twoFactor ? 'Açık · doğrulama uygulaması' : 'Hesabını ekstra koruma altına al'}</span></div><label class="switch"><input type="checkbox" data-change="privacy-toggle" data-key="twoFactor" ${pv.twoFactor ? 'checked' : ''} aria-label="İki aşamalı doğrulama"><span></span></label></div>`}
            <h3 class="card-title" style="margin:14px 0 4px">Cihazlar</h3>
            ${state.devices.map((d) => `<div class="setting-row"><div class="row" style="gap:10px">${icon('devices')}<div><b>${esc(d.name)}</b><span class="muted">${esc(d.place)}</span></div></div>${d.current ? '<span class="badge green">Bu cihaz</span>' : `<button class="btn btn-sm" data-action="device-logout" data-id="${d.id}">Oturumu kapat</button>`}</div>`).join('')}</section>
          <section class="card card-pad"><h2 style="font-size:16px;margin-bottom:6px">${icon('download')} Veri kontrolleri</h2>
            <div class="setting-row"><div><b>Verilerini indir</b><span class="muted">Gönderi, mesaj ve profil bilgilerin (JSON)</span></div><button class="btn btn-sm" data-action="download-data">İndir</button></div>
            ${window.Auth.mode === 'account' && window.Auth.account() ? `<div class="setting-row"><div><b>Hesabını sil</b><span class="muted">Hesabın ve tüm verilerin kalıcı olarak silinir</span></div><button class="btn btn-sm btn-danger" data-action="close-account">Hesabı sil</button></div>` : `<div class="setting-row"><div><b>Hesabını kapat</b><span class="muted">Demo modunda kapatılacak hesap yok</span></div><button class="btn btn-sm btn-danger" data-action="close-account">Hesabı kapat</button></div>`}</section>
          <section class="card card-pad"><h2 style="font-size:16px;margin-bottom:6px">${icon('sun')} Görünüm</h2>
            <div class="setting-row"><div><b>Koyu tema</b><span class="muted">Sistem ayarından bağımsız</span></div><label class="switch"><input type="checkbox" data-change="theme" ${state.theme === 'dark' ? 'checked' : ''} aria-label="Koyu tema"><span></span></label></div>
            <div class="setting-row"><div><b>Bildirim tercihleri</b><span class="muted">${LIVE ? 'Hangi türleri göreceğini seç' : 'Tür, sıklık, sessiz saatler'}</span></div><a class="btn btn-sm" href="#/bildirimler">Aç</a></div>
            ${LIVE ? '' : `<div class="setting-row"><div><b>Demo verisini sıfırla</b><span class="muted">Tüm değişiklikler silinir</span></div><button class="btn btn-sm" data-action="reset-demo">${icon('refresh', 'ico-sm')}Sıfırla</button></div>`}</section>
        </div>
      </div>`
    };
  };

  /* ---------- yönetim paneli ---------- */
  /* ---------- yönetim sayfası ile yönetici panelinin ortak bölümleri ---------- */
  const appInfo = (rows) => `<dl class="app-info">${rows.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
  const appBtns = (attr, admin) => !admin ? '<span class="badge">Onaylama yetkin yok</span>' : `<div class="btn-row"><button class="btn btn-sm btn-primary" data-action="member-req" ${attr} data-ok="1">${icon('check', 'ico-sm')}Onayla</button><button class="btn btn-sm" data-action="member-req" ${attr}>Reddet</button></div>`;
  const appItem = (av, name, club, ts, rows, note, attr, admin) => `<div class="list-item app-item">${av}<div class="grow stack" style="gap:8px"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${name}</b><span class="badge blue">${esc(C(club).name)}</span><span class="xs muted">${timeAgo(ts)}</span></div>${appInfo(rows)}${note ? `<p class="app-note">${esc(note)}</p>` : ''}</div>${appBtns(attr, admin)}</div>`;
  const appGrad = (g, srv) => (!g ? '' : srv ? ' <span class="badge amber">Mezun · beyan, doğrulanmadı</span>' : ' <span class="badge purple">Mezun · site yöneticisi doğruladı</span>');
  // Sunucudaki üyelik istekleri; data-i dizideki yerdir (member-req)
  const requestRows = (cid) => {
    return state.memberRequests.map((x, i) => [x, i]).filter(([x]) => x.stage !== 'site' && (!cid || x.community === cid)).map(([x, i]) => { const u = U(x.user); return appItem(avatar({ ...u, kind: 'user' }, 'md'), `<a href="#/kisi/${u.id}">${esc(u.name)}</a>` + appGrad(x.grad, x.srv), x.community, x.ts, [['Kullanıcı adı', '@' + u.handle], ['Okul / bölüm', x.dept], x.grad ? ['Mezuniyet yılı', x.gradYear] : ['Öğrenci no', x.studentNo], ['Şehir', u.city]], u.bio, `data-i="${i}"`, K.roleCan(x.community, 'members')); });
  };
  const pendingRegs = (e) => (e.responses || []).filter((y) => y.status === 'pending').length;
  const pendingOf = (cid) => state.memberRequests.filter((x) => x.stage !== 'site' && x.community === cid).length + state.events.filter((e) => e.communities.includes(cid)).reduce((t, e) => t + pendingRegs(e), 0);
  const pendingAll = () => state.memberRequests.filter((x) => x.stage !== 'site').length + state.events.reduce((t, e) => t + pendingRegs(e), 0);
  V.pendingAll = pendingAll;
  function regDetail(ev, back, backLabel) {
    return `<div class="row pad-x" style="gap:8px;flex-wrap:wrap"><a class="btn btn-sm btn-ghost" href="${back}">${icon('chevronLeft', 'ico-sm')}${backLabel}</a><a class="btn btn-sm" href="#/etkinlik/${ev.id}">Etkinlik sayfası</a></div>
      <section class="card card-pad stack"><div class="row" style="gap:12px;align-items:center">${dateBlock(ev.start)}<div class="grow" style="min-width:0"><h2 style="font-size:17px">${esc(ev.title)}</h2><span class="small muted">${fmt.time(ev.start)} · ${esc(ev.location)}</span></div>${window.Sync.onEvent(ev.id) && !ev.srv ? '' : `<button class="btn btn-sm btn-ghost" data-action="cap-edit" data-id="${ev.id}">${icon('edit', 'ico-sm')}${ev.srv ? 'Etkinliği düzenle' : 'Katılım ayarları'}</button>`}</div>${capBar(ev)}</section>
      ${eventResponses(ev) || `<div class="card">${empty('users', 'Bu etkinlikte onay gerekmiyor', 'Kontenjan ve kayıt formu yok; “Katılıyorum” diyenler doğrudan katılımcı sayılır. Kontenjan belirlersen istekler burada onayına düşer.', `<button class="btn btn-primary" data-action="cap-edit" data-id="${ev.id}">Kontenjan belirle</button>`)}</div>`}`;
  }
  function auditList() {
    return `<section class="card"><div class="card-head"><h2>Denetim kayıtları</h2><span class="small muted">Tüm moderasyon işlemleri izlenebilir</span></div><div class="list" style="margin-top:6px">${state.audit.slice().sort((a, b) => b.ts - a.ts).map((a) => `<div class="list-item">${avatar({ ...U(a.who), kind: 'user' }, 'sm')}<span class="grow"><b class="small">${esc(a.text)}</b><span>${esc(a.by || U(a.who).name)} · ${timeAgo(a.ts)}</span></span></div>`).join('') || '<div class="list-item muted">Henüz kayıt yok.</div>'}</div></section>`;
  }
  // Site yöneticisinin ayrı yönetim sayfası yoktur: eski bağlantılar ve bildirimler paneldeki yerine gider
  function toPanel(r) {
    const t = r.q.get('tab') || '', ev = t === 'formlar' && E(r.q.get('ev')), q = new URLSearchParams();
    const waits = Object.keys(state.communities).filter(pendingOf);
    q.set('tab', { moderasyon: 'sikayet', geribildirim: 'geri', kayitlar: 'denetim' }[t] || (t ? 'topluluklar' : 'genel'));
    if (ev) { q.set('c', ev.communities[0]); q.set('ev', ev.id); } else if (t === 'uyelik' && waits.length === 1) q.set('c', waits[0]);
    history.replaceState(null, '', '#/yonetici?' + q);
    return V.yonetici(Object.assign(r, { name: 'yonetici', path: 'yonetici', q }));
  }
  V.yonetim = (r) => {
    if (K.siteAdmin()) return toPanel(r);
    if ((state.role === 'moderator' || state.role === 'yonetici') && !K.MANAGED.length) {
      return { title: 'Yönetim', html: `<div class="page-head"><div><h1>${K.manageLabel()}</h1><p>Moderatör ve topluluk yöneticilerine özel alan.</p></div></div><div class="card">${empty('shield', 'Yönettiğin topluluk kalmadı', LIVE ? 'Şu an yönettiğin bir topluluk yok.' : 'Yönettiğin topluluklar danışman akademisyen tarafından silindi. Demoyu sıfırlayarak örnek verilere dönebilirsin.', LIVE ? '' : `<div class="btn-row" style="justify-content:center"><button class="btn btn-primary" data-action="reset-demo">${icon('refresh', 'ico-sm')}Demoyu sıfırla</button></div>`)}</div>` };
    }
    if (K.isAcademic() && !K.MANAGED.length) {
      return { title: 'Yönetim', html: `<div class="page-head"><div><h1>${K.manageLabel()}</h1><p>Akademisyen · topluluk yöneticisi</p></div></div><div class="card">${empty('school', 'Danışmanı olduğun topluluk yok', 'Site yönetimi seni bir topluluğa danışman olarak eklediğinde o topluluğu buradan yönetirsin.')}</div>` };
    }
    if (!K.isManager()) {
      return { title: 'Yönetim', html: `<div class="page-head"><div><h1>${K.manageLabel()}</h1><p>Moderatör ve topluluk yöneticilerine özel alan.</p></div></div><div class="card">${empty('shield', 'Bu alan için yetkin yok', LIVE ? 'Bir topluluğun moderatörü ya da yöneticisi olduğunda burası açılır.' : 'Demoda rolünü değiştirerek paneli inceleyebilirsin.', LIVE ? '' : `<div class="btn-row" style="justify-content:center"><button class="btn btn-primary" data-action="set-role" data-role="yonetici">Yönetici olarak gör</button><button class="btn" data-action="set-role" data-role="moderator">Moderatör olarak gör</button></div>`)}</div>` };
    }
    const admin = K.isAdmin();
    // Yetki isteyen sekmeler: yalnızca o yetkisi olan topluluklar seçilebilir
    const NEEDS = { moderasyon: ['report'], ayarlar: ['posting'], etiketler: ['tags'], moderatorler: ['mod', 'lead'] };
    const pick = (t) => K.MANAGED.filter((id) => !NEEDS[t] || NEEDS[t].some((p) => K.roleCan(id, p)));
    let tab = (r.q.get('tab') === 'departmanlar' ? '' : r.q.get('tab')) || 'genel';
    if (!pick(tab).length) tab = 'genel';
    const comms = pick(tab);
    const T = [['genel', 'Genel bakış'], ['moderasyon', 'Moderasyon'], ['uyelik', 'Üyelik istekleri'], ['formlar', 'Formlar & kayıtlar'], ['destekler', `Sponsor destekleri${admin ? (() => { const k = state.needs.filter((n) => K.MANAGED.includes(n.community)).reduce((t, n) => t + K.pendingPledges(n).length, 0); return k ? ' (' + k + ')' : ''; })() : ''}`], ['ayarlar', 'Topluluk ayarları'], ['etiketler', 'Etiketler'], ['moderatorler', 'Moderatörler'], ['geribildirim', 'Site yönetimine yaz'], ['kayitlar', 'Denetim kayıtları']].filter(([k]) => pick(k).length);
    if (!comms.includes(UI.adminComm)) UI.adminComm = comms[0];
    const comm = C(UI.adminComm);
    const commSel = `<label class="sr-only" for="admin-comm">Topluluk</label><select class="select" id="admin-comm" data-change="admin-comm" style="width:auto">${comms.map((id) => `<option value="${id}" ${UI.adminComm === id ? 'selected' : ''}>${esc(C(id).name)}</option>`).join('')}</select>`;
    let body = '';
    if (tab === 'genel') {
      // Gerçek hesapta sayılar gerçek gönderi, üyelik ve kayıtlardan hesaplanır; demoda örnek değerler gösterilir
      const real = K.mode === 'account';
      const day0 = new Date(); day0.setHours(0, 0, 0, 0);
      const activity = !real ? state.activity : Array.from({ length: 7 }, (_, i) => {
        const a = new Date(day0); a.setDate(a.getDate() - 6 + i); const b = new Date(a); b.setDate(b.getDate() + 1);
        return { d: new Intl.DateTimeFormat('tr-TR', { weekday: 'short' }).format(a), posts: state.posts.filter((p) => K.MANAGED.includes(p.community) && p.ts >= +a && p.ts < +b).length };
      });
      const max = Math.max(1, ...activity.map((a) => a.posts));
      const open = state.reports.filter((x) => x.status === 'Bekliyor').length;
      const top = state.posts.filter((p) => p.community && K.MANAGED.includes(p.community)).sort((a, b) => b.likes - a.likes).slice(0, 4);
      body = `<div class="stat-grid">
          ${real ? [['Üye', K.MANAGED.reduce((t, id) => t + C(id).members, 0)], ['Bugün gönderi', activity[6].posts], ['Bekleyen üyelik', state.memberRequests.filter((x) => K.MANAGED.includes(x.community)).length], ['Bekleyen etkinlik kaydı', state.events.filter((e) => K.canSeeResponses(e)).reduce((t, e) => t + (e.responses || []).filter((r) => r.status === 'pending').length, 0)], ['Açık şikâyet', open]].map(([l, v]) => `<div class="card stat"><div class="label">${l}</div><div class="value">${num(v)}</div></div>`).join('') : `
          <div class="card stat"><div class="label">Aktif kullanıcı</div><div class="value">${num(2184)}</div><div class="delta">▲ %9 bu hafta</div></div>
          <div class="card stat"><div class="label">7 / 30 gün geri dönüş</div><div class="value">%46 / %31</div><div class="delta">▲ 3 puan</div></div>
          <div class="card stat"><div class="label">Bugün gönderi</div><div class="value">${activity[6].posts}</div><div class="delta">▲ %6 dünden</div></div>
          <div class="card stat"><div class="label">Şikâyet çözüm süresi</div><div class="value">3,2 sa</div><div class="delta">${open} açık şikâyet</div></div>
          <div class="card stat"><div class="label">Kullanıcı memnuniyeti</div><div class="value">4,6 / 5</div><div class="delta">▲ 0,2</div></div>
          `}
        </div>
        <section class="card card-pad stack">
          <div class="row-between"><h2 style="font-size:16px">Haftalık gönderi sayısı</h2><span class="small muted">Son 7 gün · tüm yönetilen topluluklar</span></div>
          <div class="bars" role="img" aria-label="Haftalık gönderi sayısı: ${activity.map((a) => a.d + ' ' + a.posts).join(', ')}">${activity.map((a) => `<div class="bar" tabindex="0" style="--h:${a.posts / max * 100}%"><span style="height:${a.posts / max * 100}%"></span><em class="tip" style="font-style:normal">${a.d}: ${a.posts} gönderi</em></div>`).join('')}</div>
          <div class="bars-x" aria-hidden="true">${activity.map((a) => `<span>${a.d}</span>`).join('')}</div>
          <details class="small"><summary class="link" style="cursor:pointer">Tablo olarak göster</summary><div class="table-wrap"><table><thead><tr><th>Gün</th><th>Gönderi</th></tr></thead><tbody>${activity.map((a) => `<tr><td>${a.d}</td><td>${a.posts}</td></tr>`).join('')}</tbody></table></div></details>
        </section>
        <section class="card"><div class="card-head"><h2>İçerik performansı</h2><span class="small muted">En çok etkileşim alanlar</span></div>
          <div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>Gönderi</th><th>Topluluk</th><th>Beğeni</th><th>Paylaşım</th></tr></thead><tbody>${top.map((p) => `<tr><td style="max-width:260px"><a class="link ellipsis" style="display:block" href="#/topluluk/${p.community}">${esc((p.text || '').slice(0, 48))}…</a></td><td>${esc(C(p.community).name)}</td><td>${num(p.likes)}</td><td>${p.shares}</td></tr>`).join('')}</tbody></table></div></section>`;
    } else if (tab === 'moderasyon') {
      let reps = state.reports.filter((x) => K.MANAGED.includes(x.community)).sort((a, b) => ({ Yüksek: 0, Orta: 1, Düşük: 2 }[a.priority] - { Yüksek: 0, Orta: 1, Düşük: 2 }[b.priority]) || b.ts - a.ts);
      if (UI.modFilter === 'open') reps = reps.filter((x) => x.status === 'Bekliyor');
      if (UI.modFilter === 'done') reps = reps.filter((x) => x.status !== 'Bekliyor');
      const pc = { Yüksek: 'pink', Orta: 'amber', Düşük: '' };
      body = `${chips([['all', 'Tümü'], ['open', 'Bekleyen'], ['done', 'Sonuçlanan']], UI.modFilter, 'mod-filter')}
        <section class="card"><div class="card-head"><h2>Kural ihlali kuyruğu</h2><span class="small muted">Öncelik ve risk sınıflamasına göre</span></div>
          <div class="list" style="margin-top:6px">${reps.length ? reps.map((x) => `<div class="list-item" style="align-items:flex-start">
            <span class="av av-md sq" style="background:var(--${x.priority === 'Yüksek' ? 'danger' : x.priority === 'Orta' ? 'warning' : 'surface-3'}-soft, var(--surface-3));color:var(--text)">${icon('alert')}</span>
            <div class="grow stack" style="gap:4px"><div class="row" style="gap:6px;flex-wrap:wrap"><b>${esc(x.target)}</b><span class="badge ${pc[x.priority]}">${x.priority} öncelik</span><span class="badge">${esc(x.risk)}</span>${x.status !== 'Bekliyor' ? `<span class="badge green">${esc(x.status)}</span>` : ''}</div>
              <span class="small" style="color:var(--text-2)">${esc(x.preview)}</span>${reportExtra(x)}<span class="xs muted">Bildiren: ${esc(U(x.reporter)?.name || (LIVE ? 'Gizli' : 'Sen'))} · ${esc(C(x.community)?.name || '')} · ${timeAgo(x.ts)}</span></div>
            ${x.status === 'Bekliyor' ? `<div class="btn-row"><button class="btn btn-sm" data-action="mod-act" data-id="${x.id}" data-do="Uyarı verildi">Uyar</button><button class="btn btn-sm btn-danger" data-action="mod-act" data-id="${x.id}" data-do="Kaldırıldı">Kaldır</button><button class="btn btn-sm btn-ghost" data-action="mod-act" data-id="${x.id}" data-do="Reddedildi">Reddet</button></div>` : x.status !== 'İtiraz edildi' ? `<div class="btn-row"><button class="btn btn-sm btn-ghost" data-action="mod-act" data-id="${x.id}" data-do="İtiraz edildi">İtirazı işle</button></div>` : ''}
          </div>`).join('') : '<div class="list-item muted">Kuyruk boş 🎉</div>'}</div></section>
        <div class="grid-cards">
          <section class="card card-pad stack"><h3 class="card-title">Kullanıcı araçları</h3>${['Şikâyet et / bildir', 'Engelle ve sessize al', 'İçeriği gizle'].map((x) => `<span class="row small">${icon('check', 'ico-sm')}${x}</span>`).join('')}</section>
          <section class="card card-pad stack"><h3 class="card-title">Topluluk kuralları</h3>${['Nefret ve taciz yasağı', 'Spam ve sahte hesap önleme', 'Telif ve kişisel veri koruması', 'Şeffaf yaptırım politikası'].map((x) => `<span class="row small">${icon('shield', 'ico-sm')}${x}</span>`).join('')}</section>
        </div>`;
    } else if (tab === 'uyelik') {
      const apps = K.readApps().filter((a) => C(a.club));
      const pending = apps.filter((a) => a.status === 'pending').sort((a, b) => b.ts - a.ts);
      const decided = apps.filter((a) => a.status !== 'pending').sort((a, b) => (b.decided || 0) - (a.decided || 0)).slice(0, 5);
      const rowsA = pending.map((a) => appItem(avatar({ name: a.name, hue: 5, kind: 'user' }, 'md'), esc(a.name) + ' <span class="badge green">Yeni kayıt</span>' + appGrad(a.grad), a.club, a.ts, [['Kullanıcı adı', '@' + a.username], ['E-posta', a.email], ['Okul / bölüm', a.dept], a.grad ? ['Mezuniyet yılı', a.gradYear] : ['Öğrenci no', a.studentNo], ['Şehir', a.city]], a.note, `data-app="${esc(a.id)}"`, K.roleCan(a.club, 'members')));
      const rowsS = requestRows('');
      const total = rowsA.length + rowsS.length;
      body = `<section class="card"><div class="card-head"><h2>Üyelik başvuruları</h2><span class="small muted">${total ? total + ' bekleyen başvuru · ' + (K.commsFor('members').length ? 'onaylarken üyeye etiket atayabilirsin' : 'onay kulüp liderinde') : 'Kayıtta kulüp seçen üyeler burada listelenir'}</span></div><div class="list" style="margin-top:6px">${total ? rowsA.join('') + rowsS.join('') : '<div class="list-item muted">Bekleyen başvuru yok.</div>'}</div></section>
        ${decided.length ? `<section class="card"><div class="card-head"><h2>Son kararlar</h2></div><div class="list" style="margin-top:6px">${decided.map((a) => `<div class="list-item">${avatar({ name: a.name, hue: 5, kind: 'user' }, 'sm')}<span class="grow"><b>${esc(a.name)}</b> · ${esc(C(a.club).name)}</span><span class="badge ${a.status === 'approved' ? 'green' : ''}">${a.status === 'approved' ? 'Onaylandı' : 'Reddedildi'}</span></div>`).join('')}</div></section>` : ''}`;
    } else if (tab === 'destekler') {
      const rows = state.needs.filter((n) => K.MANAGED.includes(n.community)).flatMap((n) => (n.pledges || []).map((p) => ({ n, p })));
      const pend = rows.filter((x) => x.p.status === 'pending').sort((a, b) => a.p.ts - b.p.ts);
      const done = rows.filter((x) => x.p.status !== 'pending').sort((a, b) => (b.p.decided || b.p.ts) - (a.p.decided || a.p.ts));
      body = `<p class="callout pad-x">${icon('gift')}<span>Sponsor “Destek ol” dediğinde destek burada bekler. ${K.commsFor('need').length ? 'Teslim aldığında onayla; karşılanma çubuğu ve kota yalnızca onaylanan destekle ilerler.' : 'Onayı topluluk lideri verir.'} Onaylanan destekten sonra lider ya da moderatör <b>sponsoru puanlar</b>; puan sponsorun sayfasında görünür.</span></p>
        <section class="card"><div class="card-head"><h2>Onay bekleyen destekler <span class="muted small">(${pend.length})</span></h2></div><div class="list pledge-list" style="margin-top:6px">${pend.map(({ n, p }) => pledgeRow(n, p, true)).join('') || `<div class="list-item muted">Bekleyen destek yok.</div>`}</div></section>
        ${done.length ? `<section class="card"><div class="card-head"><h2>Sonuçlanan destekler</h2></div><div class="list pledge-list" style="margin-top:6px">${done.map(({ n, p }) => pledgeRow(n, p, true)).join('')}</div></section>` : ''}`;
    } else if (tab === 'moderatorler') {
      const mods = comm.moderators.map(U).filter(Boolean);
      // Sunucudaki toplulukta adaylar gerçek üye listesinden gelir (comm.roster)
      const cands = (comm.roster ? comm.roster.map(U).filter(Boolean) : Object.values(state.users)).filter((u) => !comm.moderators.includes(u.id) && u.id !== state.me);
      const acs = (state.academics || []).filter((a) => a.communities.includes(comm.id));
      body = `<div class="row pad-x">${commSel}</div>
        <section class="card"><div class="card-head"><h2>${esc(comm.name)} · ekip</h2></div><div class="list" style="margin-top:6px">${mods.map((u) => `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<span class="grow"><b>${esc(u.name)}</b><span>${comm.admins.includes(u.id) ? 'Lider · akademisyen atadı' : 'Moderatör'}${u.studentNo ? ' · öğr. no ' + esc(u.studentNo) : ''}</span></span><div class="btn-row">${comm.admins.includes(u.id) ? '<span class="badge amber">Lider</span>' : K.roleCan(comm.id, 'mod') ? `<button class="btn btn-sm" data-action="mod-remove" data-id="${u.id}">Yetkiyi kaldır</button>` : '<span class="badge">Moderatör</span>'}</div></div>`).join('')}</div></section>
        ${K.roleCan(comm.id, 'lead') && !K.isAcademic() ? `<section class="card card-pad stack"><h2 style="font-size:16px">Lider ata</h2><form class="lead-form" data-form="lead-assign" data-id="${comm.id}" novalidate><label class="label" for="ml-no">Öğrenci numarası</label><div class="row" style="gap:8px;flex-wrap:wrap"><input class="input grow" id="ml-no" name="no" maxlength="15" inputmode="numeric" autocomplete="off" placeholder="Ör. 21360890" style="min-width:180px"><button class="btn">Lider yap</button></div><span class="xs muted">Önce kişiyi gösterip onayını isteriz. Eski lider moderatör olarak kalır.</span></form></section>` : ''}${!K.roleCan(comm.id, 'mod') ? '' : `
        <section class="card card-pad stack"><div><h2 style="font-size:16px">Moderatör ata</h2><p class="small muted" style="margin:0">Lider kendi moderatörlerini seçer. Lideri, topluluğun danışman akademisyeni öğrenci numarasıyla atar${acs.length ? ` (${acs.map((a) => esc(a.title + ' ' + a.name)).join(', ')})` : ''}.</p></div><form class="row" style="flex-wrap:wrap" data-form="assign-mod"><label class="sr-only" for="mod-user">Üye</label><select class="select grow" id="mod-user" name="user" style="min-width:200px">${cands.map((u) => `<option value="${u.id}">${esc(u.name)}${u.studentNo ? ' · ' + esc(u.studentNo) : ''}</option>`).join('')}</select><button class="btn btn-primary">${icon('shield', 'ico-sm')}Moderatör yap</button></form></section>`}`;
    } else if (tab === 'etiketler') {
      const SW = ['#437EF5', '#9970F5', '#E0579A', '#F46767', '#F08A24', '#D9A400', '#2FA36B', '#14A3B8'];
      const mine = state.tags.filter((t) => comms.includes(t.community));
      const others = state.tags.filter((t) => !comms.includes(t.community));
      const usage = (t) => state.listings.filter((l) => l.tags.includes(t.id)).length;
      body = `<section class="card card-pad stack">
          <div class="row-between" style="flex-wrap:wrap;gap:8px"><div><h2 style="font-size:16px">Yeni etiket</h2><p class="small muted" style="margin:0">Sponsorlar ilan verirken etiket seçer; üyeler ilanları etiketlere göre filtreler. Böylece ilan doğru kişilere ulaşır.</p></div>${commSel}</div>
          <form class="stack" data-form="tag-create" novalidate>
            <div class="field"><label for="tag-name">Etiket adı</label><input class="input" id="tag-name" name="name" maxlength="24" required placeholder="Ör. Mobil geliştirme" data-change="tag-preview" aria-describedby="tag-name-err"><span class="field-error" id="tag-name-err" role="alert"></span></div>
            <fieldset class="field" style="border:0;padding:0;margin:0"><legend style="font-weight:700;font-size:14px;margin-bottom:6px">Yazı rengi</legend>
              <div class="swatches">${SW.map((c, i) => `<label class="swatch" title="${c}"><input type="radio" name="color" value="${c}" ${i === 0 ? 'checked' : ''} data-change="tag-preview"><span style="--tag:${c}"></span><span class="sr-only">${c}</span></label>`).join('')}
                <label class="swatch swatch-custom" title="Özel renk"><input type="radio" name="color" value="custom" data-change="tag-preview"><span class="small">Özel</span><input type="color" name="custom" value="#437EF5" data-change="tag-preview" aria-label="Özel renk seç"></label></div></fieldset>
            <div class="row" style="gap:10px;flex-wrap:wrap"><span class="small muted">Önizleme:</span><span class="tag-chip" id="tag-preview" style="--tag:#437EF5">Etiket önizleme</span></div>
            <div><button class="btn btn-primary">${icon('plus', 'ico-sm')}Etiket oluştur</button></div>
          </form>
        </section>
        <section class="card"><div class="card-head"><h2>Topluluklarının etiketleri</h2><span class="small muted">Rengi değiştirmek için renk kutusuna tıkla</span></div>
          <div class="list" style="margin-top:6px">${mine.length ? mine.map((t) => `<div class="list-item">${tagChip(t)}<span class="grow small muted">${esc(C(t.community).name)} · ${usage(t)} ilan · ${state.followedTags.includes(t.id) ? 'takip ediyorsun' : ''}</span><label class="color-edit" title="Rengi değiştir"><input type="color" value="${esc(t.color)}" data-change="tag-color" data-id="${esc(t.id)}" aria-label="${esc(t.name)} rengini değiştir"></label><button class="icon-btn" data-action="tag-del" data-id="${esc(t.id)}" aria-label="${esc(t.name)} etiketini sil">${icon('trash')}</button></div>`).join('') : '<div class="list-item muted">Henüz etiket yok.</div>'}</div></section>
        ${others.length ? `<section class="card card-pad stack"><h3 class="card-title">Diğer toplulukların etiketleri</h3><div class="tag-row">${others.map(tagChip).join('')}</div></section>` : ''}`;
    } else if (tab === 'formlar') {
      const evId = r.q.get('ev'); const ev = evId && /^[a-z0-9_-]{1,40}$/i.test(evId) ? E(evId) : null;
      if (ev && K.canSeeResponses(ev)) {
        body = regDetail(ev, '#/yonetim?tab=formlar', 'Tüm etkinlikler');
      } else {
        const now = Date.now();
        const evs = state.events.filter((x) => x.communities.includes(comm.id)).sort((a, b) => ((a.start < now) - (b.start < now)) || (a.start < now ? b.start - a.start : a.start - b.start));
        const tpls = (state.formTemplates || []).filter((t) => t.community === comm.id);
        const row = (x) => { const pend = pendingRegs(x); const rs = K.ratingStats(x); return `<div class="list-item reg-row">${dateBlock(x.start)}<div class="grow stack" style="gap:6px;min-width:0"><div class="row" style="gap:6px;flex-wrap:wrap"><b>${esc(x.title)}</b>${x.start < now ? '<span class="badge">Geçmiş</span>' : ''}${x.form ? '<span class="badge purple">Kayıt formu</span>' : ''}${pend ? `<span class="badge amber">${pend} bekleyen</span>` : ''}${x.start < now && rs.n ? `<span class="badge amber">${icon('star', 'ico-sm')}${star1(rs.avg)} · ${rs.n}</span>` : ''}</div>${capBar(x)}</div><a class="btn btn-sm" href="#/yonetim?tab=formlar&ev=${x.id}">Kayıtları yönet</a></div>`; };
        // Aylık değerlendirme raporu: geçmiş etkinlikleri aya göre grupla, puan ortalaması ve katılımı göster
        const mKey = (ts) => { const d = new Date(ts); return d.getFullYear() * 12 + d.getMonth(); };
        const mLabel = (ts) => new Intl.DateTimeFormat('tr-TR', { year: 'numeric', month: 'long' }).format(ts);
        const pastEvs = evs.filter((x) => x.start < now);
        const months = [...new Set(pastEvs.map((x) => mKey(x.start)))].sort((a, b) => b - a);
        const rep = `<section class="card"><div class="card-head" style="flex-wrap:wrap;gap:8px"><div><h2>Aylık değerlendirme raporu</h2><span class="small muted">Geçmiş etkinliklerin puan ortalaması ve katılımı · ${esc(comm.name)}</span></div>${pastEvs.length ? `<button class="btn btn-sm" data-action="rate-report" data-id="${comm.id}">${icon('download', 'ico-sm')}Excel’e indir</button>` : ''}</div>
            ${pastEvs.length ? months.map((mk) => { const list = pastEvs.filter((x) => mKey(x.start) === mk).sort((a, b) => b.start - a.start); const all = list.flatMap((x) => x.ratings || []); const avg = all.length ? all.reduce((t, r) => t + r.stars, 0) / all.length : 0; return `<div class="rep-month"><div class="rep-month-head"><b>${mLabel(list[0].start)}</b><span class="small muted">${list.length} etkinlik${all.length ? ` · ort. ${star1(avg)} ★ · ${all.length} değerlendirme` : ' · değerlendirme yok'}</span></div><div class="table-wrap"><table><thead><tr><th>Etkinlik</th><th>Katılımcı</th><th>Ortalama</th><th>Değerlendirme</th></tr></thead><tbody>${list.map((x) => { const st = K.ratingStats(x); return `<tr><td style="max-width:220px"><a class="link ellipsis" style="display:block" href="#/etkinlik/${x.id}">${esc(x.title)}</a></td><td>${num(x.going)}</td><td>${st.n ? star1(st.avg) + ' ★' : '—'}</td><td>${st.n || 0}</td></tr>`; }).join('')}</tbody></table></div></div>`; }).join('') : `<div class="card-pad muted small">${esc(comm.name)} için geçmiş etkinlik yok.</div>`}</section>`;
        body = `<div class="row pad-x">${commSel}</div>
          <section class="card"><div class="card-head" style="flex-wrap:wrap;gap:8px"><div><h2>Etkinlik kayıtları</h2><span class="small muted">Katılım isteklerini onayla, kayıtları takip et, Excel’e indir</span></div></div>
            <div class="list" style="margin-top:6px">${evs.length ? evs.map(row).join('') : `<div class="list-item muted small">${esc(comm.name)} için etkinlik yok.</div>`}</div></section>
          ${rep}
          <section class="card"><div class="card-head" style="flex-wrap:wrap;gap:8px"><div><h2>Form şablonları</h2><span class="small muted">Kaydettiğin şablonlar etkinlik oluştururken “Şablondan başlat” listesinde çıkar</span></div>${K.roleCan(comm.id, 'event') ? `<button class="btn btn-sm btn-primary" data-action="tpl-new">${icon('plus', 'ico-sm')}Yeni şablon</button>` : ''}</div>
            <div class="list" style="margin-top:6px">${tpls.length ? tpls.map((t) => `<div class="list-item"><span class="av av-md sq tpl-ic">${icon('file')}</span><span class="grow" style="min-width:0"><b>${esc(t.name)}</b><span>${t.questions.length} soru${t.fields.length ? ' · ' + t.fields.map((k) => esc(K.FORM_FIELDS[k] || '')).join(', ') : ''}</span></span>${K.roleCan(comm.id, 'event') ? `<div class="btn-row"><button class="btn btn-sm" data-action="tpl-edit" data-id="${t.id}">${icon('edit', 'ico-sm')}Düzenle</button><button class="btn btn-sm btn-ghost" data-action="tpl-del" data-id="${t.id}" aria-label="${esc(t.name)} şablonunu sil">${icon('trash', 'ico-sm')}</button></div>` : ''}</div>`).join('') : `<div class="list-item muted small">Henüz kayıtlı şablon yok. Hazır şablonlar (kamp, atölye, gönüllülük) her zaman kullanılabilir.</div>`}</div></section>`;
      }
    } else if (tab === 'ayarlar') {
      const on = comm.memberPosts !== false;
      body = `<div class="row pad-x">${commSel}</div>
        <section class="card card-pad stack"><h2 style="font-size:16px">${esc(comm.name)} · paylaşım izinleri</h2>
          <div class="setting-row"><div><b>Üyeler toplulukta gönderi paylaşabilir</b><span class="muted">Kapatırsan toplulukta yalnızca sen ve moderatörler paylaşım yapar; üyeler gönderileri görmeye, beğenmeye ve yorumlamaya devam eder.</span></div><label class="switch"><input type="checkbox" data-change="comm-setting" data-key="memberPosts" ${on ? 'checked' : ''} aria-label="Üyeler toplulukta gönderi paylaşabilir"><span></span></label></div>
        </section>
        <section class="card card-pad stack"><h2 style="font-size:16px">Üye gönderilerini kaldırma</h2><p class="small muted" style="margin:0">Toplulukta kurallara uymayan bir gönderiyi, gönderinin <b>⋯</b> menüsünden <b>Gönderiyi kaldır</b> ile silebilirsin. Moderatörler de kaldırabilir; her işlem denetim kayıtlarına yazılır.</p><a class="btn btn-sm" style="justify-self:start;align-self:flex-start" href="#/topluluk/${comm.id}">${icon('arrowRight', 'ico-sm')}Topluluğun gönderilerine git</a></section>${K.advises(comm.id) ? `
        <section class="card card-pad stack"><h2 style="font-size:16px">Danışman akademisyen yetkisi</h2><div class="acad-danger"><div><b class="small">Topluluğu sil</b><span class="xs muted" style="display:block">Gönderiler, etkinlikler, sponsor ihtiyaçları ve sohbet kalıcı olarak kaldırılır.</span></div><button class="btn btn-sm btn-danger" data-action="comm-delete" data-id="${comm.id}">${icon('trash', 'ico-sm')}Topluluğu sil</button></div></section>` : ''}`;
    } else if (tab === 'geribildirim') {
      const mine = (state.feedback || []).filter((f) => f.from === state.me).sort((a, b) => b.ts - a.ts);
      body = `<section class="card card-pad stack"><div><h2 style="font-size:16px">Site yönetimine geri bildirim</h2><p class="small muted" style="margin:0">Öneri, hata ya da şikâyetini sitenin yöneticilerine ilet. Yanıt gelince bildirim alırsın.</p></div>
          <form class="stack" data-form="feedback-send"><div class="form-grid">
            <div class="field"><label for="fb-cat">Tür</label><select class="select" id="fb-cat" name="cat">${FB_CATS.map((c) => `<option>${c}</option>`).join('')}</select></div>
            <div class="field"><label for="fb-comm">Topluluk</label><select class="select" id="fb-comm" name="comm">${K.MANAGED.map((id) => `<option value="${id}" ${UI.adminComm === id ? 'selected' : ''}>${esc(C(id).name)}</option>`).join('')}<option value="">Genel (topluluktan bağımsız)</option></select></div>
            <div class="field full"><label for="fb-subj">Başlık *</label><input class="input" id="fb-subj" name="subject" maxlength="80" required placeholder="Örn. Etkinlik formuna dosya alanı"></div>
            <div class="field full"><label for="fb-text">Mesajın *</label><textarea class="textarea" id="fb-text" name="text" maxlength="1500" required style="min-height:120px" placeholder="Ne oldu, ne öneriyorsun?"></textarea></div>
          </div><div class="row" style="justify-content:flex-end"><button class="btn btn-primary">${icon('send', 'ico-sm')}Gönder</button></div></form></section>
        <section class="card"><div class="card-head"><h2>Gönderdiklerin <span class="muted small">(${mine.length})</span></h2></div><div class="list" style="margin-top:6px">${mine.map((f) => fbItem(f)).join('') || '<div class="list-item muted">Henüz geri bildirim göndermedin.</div>'}</div></section>`;
    } else if (tab === 'kayitlar') {
      body = auditList();
    }
    return {
      title: 'Yönetim', layout: 'wide',
      html: `<div class="page-head"><div><h1>${K.manageLabel()}</h1><p>${K.isAcademic() ? 'Akademisyen · topluluk yöneticisi' : admin ? 'Topluluk yöneticisi' : 'Topluluk moderatörü'} · ${K.MANAGED.map((id) => esc(C(id).name)).join(', ')}</p></div>${K.commsFor('announce').length ? `<button class="btn btn-primary" data-action="compose" data-type="announcement">${icon('megaphone')}Duyuru yayınla</button>` : ''}</div>
        <section class="card" style="overflow:hidden">${tabs(T, tab, '#/yonetim')}</section>
        ${body}`
    };
  };

  // Şikâyet ayrıntısı: şikâyet edilen üye ve ekran görüntüsü (dokununca büyür)
  function reportExtra(x) {
    const u = x.user && U(x.user);
    const what = x.msg ? `<div class="rep-msg"><span class="xs muted">${esc(x.place)} · bildirilen mesaj</span>${x.message ? `<p>${esc(x.message)}</p>` : ''}${x.file ? (x.pdf ? `<a class="link small" href="${esc(x.file)}" target="_blank" rel="noopener noreferrer">${esc(x.fileName || 'Belge.pdf')}</a>` : `<a class="rep-shot" href="${esc(x.file)}" target="_blank" rel="noopener noreferrer"><img src="${esc(x.file)}" alt="Bildirilen mesajdaki fotoğraf"></a>`) : x.fileName ? `<span class="small muted">${esc(x.fileName)}</span>` : ''}</div>` : '';
    return `${what}${u ? `<span class="small">Şikâyet edilen: <a class="link" href="#/kisi/${u.id}">${esc(u.name)}</a></span>` : ''}${K.safePhoto(x.shot) ? `<button class="rep-shot" data-action="report-shot" data-id="${esc(x.id)}" aria-label="Ekran görüntüsünü büyüt"><img src="${x.shot}" alt="Şikâyete eklenen ekran görüntüsü"></button>` : ''}`;
  }
  V.reportExtra = reportExtra;
  // Kulübe girmemiş mezun: "Mezun üye" rozeti; doğrulanmamışsa yalnızca kendisi bekleme notunu görür
  function gradBadge(u, self) {
    if (!u || !u.grad) return '';
    if (!u.gradVerified) return self ? ' <span class="badge" style="vertical-align:middle">Mezun · doğrulanmadı</span>' : '';
    const inClub = self ? Object.values(state.communities).some((c) => c.joined) : !!(u.clubs && u.clubs.length);
    return inClub ? '' : ' <span class="badge purple" style="vertical-align:middle">Mezun üye</span>';
  }

  /* ---------- yönetici girişi (ortaklar) ---------- */
  V.admin = (r) => {
    const setup = r.q.has('kurulum');
    const sess = window.Admin.session();
    const side = `<h2>Site yönetimi</h2><ul class="auth-points"><li>${icon('lock')}<span><b>Ortaklara özel</b>Üye hesabından ayrı giriş.</span></li><li>${icon('school')}<span><b>Mezun başvuruları</b>Doğrula, kulüp liderine ilet.</span></li><li>${icon('tag')}<span><b>Etiket uyarıları</b>Fazla etiket alan hesapları incele.</span></li></ul>`;
    let inner;
    if (setup) {
      inner = `<div class="stack" style="gap:6px"><h1>Yönetici şifresi oluştur</h1><p class="muted">Şifren hiçbir yere gönderilmez. Aşağıda şifrenin geri çevrilemez özetini içeren bir satır oluşur; bu satırı site geliştiricisine gönder.</p></div>
        <form class="stack-lg" data-form="admin-make" novalidate autocomplete="off">
          <div class="form-grid"><div class="field"><label for="am-user">Kullanıcı adı</label><input class="input" id="am-user" name="user" maxlength="20" autocapitalize="none" spellcheck="false" placeholder="omer"></div><div class="field"><label for="am-name">Görünecek ad</label><input class="input" id="am-name" name="name" maxlength="40" placeholder="Ömer"></div></div>
          ${pwField('am-pass', 'password', 'Şifre (en az 12 karakter)', 'new-password', ' minlength="12"')}
          ${pwField('am-confirm', 'confirm', 'Şifre (tekrar)', 'new-password')}
          <label class="row" style="gap:8px;align-items:flex-start;font-size:13.5px;line-height:1.4"><input type="checkbox" name="owner" style="width:auto;margin-top:2px"><span>Bu hesap <b>sahip (owner)</b> olsun — diğer yöneticileri Site yönetimi ekranından kaldırabilir. Yalnızca sende olsun.</span></label>
          <div class="form-alert" id="am-alert" role="alert" hidden></div>
          <button class="btn btn-primary btn-lg btn-block">Satırı oluştur</button>
        </form>
        <div class="field" id="am-out" hidden><label for="am-line">Geliştiriciye gönderilecek satır</label><textarea class="textarea" id="am-line" rows="4" readonly style="font-family:ui-monospace,monospace;font-size:12px"></textarea><button type="button" class="btn" data-action="admin-copy">${icon('link', 'ico-sm')}Kopyala</button></div>
        <a class="link small" href="#/admin">Yönetici girişine dön</a>`;
    } else if (sess) {
      inner = `<div class="stack" style="gap:6px"><h1>Hoş geldin, ${esc(sess.name)}</h1><p class="muted">Yönetici oturumun açık.</p></div><a class="btn btn-primary btn-lg btn-block" href="#/site">Site yönetimine git</a><button class="btn btn-block" data-action="admin-logout">${icon('logout', 'ico-sm')}Oturumu kapat</button>`;
    } else {
      inner = `<div class="stack" style="gap:6px"><h1>Yönetici girişi</h1><p class="muted">Üye misin? <a class="link" href="#/giris">Üye girişi</a></p></div>
        ${window.Admin.count() ? '' : `<div class="callout">${icon('info')}<span>Henüz yönetici hesabı tanımlı değil. Her ortak <a class="link" href="#/admin?kurulum">yönetici şifresi oluştur</a> sayfasında kendi satırını oluşturup geliştiriciye göndermeli.</span></div>`}
        <form class="stack-lg" data-form="admin-login" novalidate>
          <div class="field"><label for="ad-user">Kullanıcı adı</label><input class="input" id="ad-user" name="user" autocomplete="username" maxlength="20" autocapitalize="none" spellcheck="false"></div>
          ${pwField('ad-pass', 'password', 'Şifre', 'current-password')}
          <div class="form-alert" id="ad-alert" role="alert" hidden></div>
          <button class="btn btn-primary btn-lg btn-block">Giriş yap</button>
        </form>
        <p class="xs muted" style="margin:0">Yönetici oturumu tarayıcı kapanınca ya da 8 saat sonra kapanır. 5 hatalı denemede giriş geçici olarak kilitlenir.</p>
        <a class="link small" href="#/admin?kurulum">Yeni yönetici şifresi oluştur</a>`;
    }
    return { title: 'Yönetici girişi', layout: 'bare', html: authShell(inner, side) };
  };

  /* ---------- site yönetimi ---------- */
  // Geri bildirim kartı: yönetici kendi gönderdiklerini, site yönetimi tümünü (yanıt formuyla) görür
  const FB_CATS = ['Öneri', 'Hata bildirimi', 'Şikâyet', 'Diğer'];
  const FB_ST = { open: ['amber', 'Yeni'], reviewing: ['blue', 'İnceleniyor'], resolved: ['green', 'Çözüldü'] };
  function fbItem(f, site = false) {
    const u = U(f.from) || { name: 'Silinmiş kullanıcı', hue: 0 };
    const [cls, lbl] = FB_ST[f.status] || ['', f.status];
    const head = `<div class="row" style="gap:8px;flex-wrap:wrap"><b>${esc(f.subject)}</b><span class="badge ${cls}">${lbl}</span><span class="badge">${esc(f.category)}</span>${f.community && C(f.community) ? `<span class="badge blue">${esc(C(f.community).name)}</span>` : ''}<span class="xs muted">${timeAgo(f.ts)}</span></div>`;
    const who = site ? `<span class="small muted">${esc(u.name)} · ${esc((K.ROLES[f.role] || {}).short || '')}</span>` : '';
    const reply = f.reply ? `<div class="fb-reply">${icon('shield', 'ico-sm')}<span><b>Site yönetimi</b>${f.by ? ` · ${esc(f.by)}` : ''}: ${esc(f.reply)}</span></div>` : '';
    const form = site ? `<form class="fb-form" data-form="feedback-reply" data-id="${f.id}"><label class="sr-only" for="fbs-${f.id}">Durum</label><select class="select" id="fbs-${f.id}" name="status" style="width:auto">${Object.entries(FB_ST).map(([k, [, l]]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select><label class="sr-only" for="fbr-${f.id}">Yanıt</label><textarea class="textarea" id="fbr-${f.id}" name="reply" maxlength="1500" placeholder="Yanıtın (isteğe bağlı)">${esc(f.reply || '')}</textarea><button class="btn btn-sm btn-primary">Kaydet</button>${admBtns(f.id, 'd', 'Geri bildirimi').replace('<button ', '<button type="button" ')}</form>` : '';
    return `<div class="list-item app-item">${avatar({ ...u, kind: 'user' }, 'md')}<div class="grow stack" style="gap:6px;min-width:0">${head}${who}<p class="app-note">${esc(f.text)}</p>${reply}${form}</div></div>`;
  }
  V.site = (r) => {
    if (!K.isSite()) {
      return { title: 'Site yönetimi', html: `<div class="page-head"><div><h1>Site yönetimi</h1><p>Site yöneticisine özel alan.</p></div></div><div class="card">${empty('shield', 'Bu alan için yetkin yok', 'Bu bölüm sitenin ortaklarına özel; yönetici girişiyle açılır.', `<div class="btn-row" style="justify-content:center"><a class="btn btn-primary" href="#/admin">${icon('lock', 'ico-sm')}Yönetici girişi</a></div>`)}</div>` };
    }
    const tab = r.q.get('tab') || 'mezun';
    const apps = K.readApps().filter((a) => a.status === 'review' && (!a.club || C(a.club)));
    const reqs = state.memberRequests.map((x, i) => [x, i]).filter(([x]) => x.stage === 'site' && U(x.user) && C(x.community));
    const open = state.tagAlerts.filter((a) => a.status === 'open' && U(a.user));
    const fbOpen = (state.feedback || []).filter((f) => f.status !== 'resolved').length;
    const owner = window.Admin.isOwner();
    const adQ = (state.ads || []).filter((a) => a.status === 'review').length + (state.promos || []).filter((x) => x.status === 'review').length;
    const repQ = state.reports.filter((x) => x.status === 'Bekliyor').length;
    const TB = [['mezun', `Mezun başvuruları${apps.length + reqs.length ? ` (${apps.length + reqs.length})` : ''}`], ['etiket', `Etiket uyarıları${open.length ? ` (${open.length})` : ''}`], ['geri', `Geri bildirimler${fbOpen ? ` (${fbOpen})` : ''}`], ['akademisyen', 'Akademisyenler'], ['puanlar', 'Topluluk puanları'], ['istatistik', 'İstatistik'], ['reklam', `Reklam & öne çıkarma${adQ ? ` (${adQ})` : ''}`], ['sikayet', `Şikâyetler${repQ ? ` (${repQ})` : ''}`], ['sayfalar', 'Kurumsal sayfalar'], ...(owner ? [['yoneticiler', 'Yöneticiler']] : [])];
    const info = (rows) => `<dl class="app-info">${rows.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
    let body = '';
    if (tab === 'istatistik') body = siteStats(r);
    else if (tab === 'reklam') body = siteAds();
    else if (tab === 'sikayet') body = siteReports();
    else if (tab === 'sayfalar') body = sitePagesEdit();
    else if (tab === 'akademisyen') {
      const acs = (state.academics || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
      const comms = Object.values(state.communities);
      body = `<p class="callout pad-x">${icon('school')}<span>Akademisyenleri sisteme sen eklersin. Akademisyen, danışmanı olduğu toplulukların <b>liderini öğrenci numarasıyla</b> atar ve gerekirse <b>topluluğu siler</b>; lider de kendi moderatörlerini seçer.</span></p>
        <section class="card card-pad stack"><h2 style="font-size:16px">Akademisyen ekle</h2>
          <form class="stack" data-form="acad-add" novalidate><div class="form-grid">
            <div class="field"><label for="ac-title">Unvan</label><select class="select" id="ac-title" name="title">${ACAD_TITLES.map((t) => `<option>${t}</option>`).join('')}</select></div>
            <div class="field"><label for="ac-name">Ad soyad</label><input class="input" id="ac-name" name="name" maxlength="60" required placeholder="Ör. Ayşe Yılmaz" autocomplete="off"></div>
            <div class="field"><label for="ac-email">Kurumsal e-posta</label><input class="input" id="ac-email" name="email" type="email" maxlength="120" required placeholder="ad.soyad@uni.edu.tr" autocomplete="off" spellcheck="false"></div>
            <div class="field"><label for="ac-dept">Üniversite / bölüm</label><input class="input" id="ac-dept" name="dept" maxlength="80" placeholder="Ör. Uludağ Üni. · Fizik"></div>
          </div>
          <fieldset class="field" style="border:0;padding:0;margin:0"><legend class="label" style="margin-bottom:6px">Danışmanı olduğu topluluklar</legend><div class="row" style="flex-wrap:wrap;gap:6px">${comms.map((c) => `<label class="chip" style="cursor:pointer"><input type="checkbox" name="comms" value="${c.id}" style="accent-color:var(--brand-strong)">${esc(c.name)}</label>`).join('')}</div></fieldset>
          <div><button class="btn btn-primary">${icon('plus', 'ico-sm')}Akademisyeni ekle</button></div></form></section>
        <section class="card"><div class="card-head"><h2>Akademisyenler <span class="muted small">(${acs.length})</span></h2><span class="small muted">Danışmanlıkları kutucuklarla aç / kapat</span></div><div class="list" style="margin-top:6px">${acs.length ? acs.map((a) => `<div class="list-item app-item">${acadAvatar()}<div class="grow stack" style="gap:6px;min-width:0"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${esc(a.title)} ${esc(a.name)}</b>${a.demo ? '<span class="badge">Demo rolü</span>' : ''}<span class="xs muted">${esc(a.email)}${a.dept ? ' · ' + esc(a.dept) : ''}</span></div><div class="row" style="flex-wrap:wrap;gap:6px">${comms.map((c) => `<label class="chip chip-sm" style="cursor:pointer"><input type="checkbox" data-change="acad-comm" data-id="${esc(a.id)}" data-comm="${c.id}" ${a.communities.includes(c.id) ? 'checked' : ''} style="accent-color:var(--brand-strong)">${esc(c.name)}</label>`).join('')}</div></div><div class="btn-row"><button class="btn btn-sm btn-ghost" data-action="acad-del" data-id="${esc(a.id)}" aria-label="${esc(a.title + ' ' + a.name)} kaydını kaldır">${icon('trash', 'ico-sm')}Kaldır</button></div></div>`).join('') : '<div class="list-item muted">Henüz akademisyen eklenmedi.</div>'}</div></section>`;
    } else if (tab === 'puanlar') {
      // Ay sonu: hangi topluluğun etkinlikleri kaç puan aldı (geçmiş etkinlik değerlendirmeleri)
      const now = Date.now();
      const past = state.events.filter((e) => e.start < now);
      const months = [...new Set(past.map((e) => monthKey(e.start)))].sort((a, b) => b - a);
      const sel = months.includes(+UI.rateMonth) ? +UI.rateMonth : months[0];
      const rows = Object.values(state.communities).map((c) => {
        const evs = past.filter((e) => e.communities.includes(c.id) && monthKey(e.start) === sel);
        const rs = evs.flatMap((e) => e.ratings || []);
        return { c, evs, n: rs.length, avg: rs.length ? rs.reduce((t, x) => t + (+x.stars || 0), 0) / rs.length : 0 };
      }).filter((x) => x.evs.length).sort((a, b) => b.avg - a.avg || b.n - a.n);
      body = `<p class="callout pad-x">${icon('star')}<span>Ay sonunda toplulukların etkinlik puan ortalamaları. Puanları etkinliğe katılan üyeler verir; topluluk lideri kendi raporunu Yönetim › Formlar & kayıtlar’da görür.</span></p>
        <section class="card"><div class="card-head" style="flex-wrap:wrap;gap:8px"><div><h2>Topluluk puanları</h2><span class="small muted">Seçili ayda etkinliği olan topluluklar, puana göre sıralı</span></div>${months.length ? `<label class="sr-only" for="rate-month">Ay</label><select class="select" id="rate-month" data-change="rate-month" style="width:auto">${months.map((k) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${monthName(k)}</option>`).join('')}</select>` : ''}</div>
          ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Topluluk</th><th>Etkinlik</th><th>Değerlendirme</th><th>Ortalama</th></tr></thead><tbody>${rows.map((x, i) => `<tr><td class="muted">${i + 1}</td><td><a class="link" href="#/topluluk/${x.c.id}">${esc(x.c.name)}</a></td><td>${x.evs.length}</td><td>${x.n}</td><td>${x.n ? `<span class="row" style="gap:6px">${starMeter(x.avg)}<b>${star1(x.avg)}</b></span>` : '<span class="muted">Puan yok</span>'}</td></tr>`).join('')}</tbody></table></div>` : `<div class="card-pad muted small">${months.length ? 'Bu ayda etkinlik yok.' : 'Henüz tamamlanmış etkinlik yok.'}</div>`}</section>`;
    } else if (tab === 'yoneticiler' && owner) {
      const list = window.Admin.admins();
      body = `<p class="callout pad-x">${icon('lock')}<span>Yalnızca <b>sahip (owner)</b> hesabının gördüğü alan. Bir yöneticiyi kaldırmak için satırını üret, <b>admin.js</b> içindeki <code>REVOKED</code> listesine ekle (ya da geliştiriciye gönder) ve yayına al; o hesap bir daha giremez.</span></p>
        <section class="card"><div class="card-head"><h2>Yöneticiler <span class="muted small">(${list.length})</span></h2></div><div class="list" style="margin-top:6px">${list.map((a) => `<div class="list-item">${avatar({ name: a.name, hue: 5, kind: 'user' }, 'md')}<span class="grow"><b>${esc(a.name)}</b><span>@${esc(a.user)}</span></span><div class="btn-row">${a.owner ? `<span class="badge amber">${icon('shield', 'ico-sm')}Sahip</span>` : a.revoked ? '<span class="badge">Kaldırıldı</span>' : `<button class="btn btn-sm btn-danger" data-action="admin-revoke" data-user="${esc(a.user)}">Kaldır</button>`}</div></div>`).join('') || '<div class="list-item muted">Kayıt yok.</div>'}</div></section>`;
    } else if (tab === 'geri') {
      const ord = { open: 0, reviewing: 1, resolved: 2 };
      const list = (state.feedback || []).slice().sort((a, b) => ord[a.status] - ord[b.status] || b.ts - a.ts);
      body = `<p class="callout pad-x">${icon('message')}<span>Üyelerin, sponsorların, akademisyenlerin, moderatörlerin ve topluluk yöneticilerinin gönderdiği geri bildirimler. Durumu güncelle ya da yanıt yaz; gönderen bildirim alır.</span></p>
        <section class="card"><div class="list">${list.map((f) => fbItem(f, true)).join('') || '<div class="list-item muted">Henüz geri bildirim yok.</div>'}</div></section>`;
    } else if (tab === 'etiket') {
      const done = state.tagAlerts.filter((a) => a.status !== 'open' && U(a.user)).sort((a, b) => (b.decided || 0) - (a.decided || 0)).slice(0, 5);
      body = `<section class="card card-pad stack"><div class="row-between" style="flex-wrap:wrap;gap:10px"><div><h2 style="font-size:16px">Etiket sınırı</h2><p class="small muted" style="margin:0">Bir kişinin etiket sayısı (liderin atadıkları + kendi seçtikleri) bu sınırı aşarsa sana uyarı düşer.</p></div><label class="row small" style="gap:8px">Kişi başı en fazla<select class="select" style="width:auto" data-change="tag-limit" aria-label="Etiket sınırı">${[5, 6, 8, 10, 12, 15].map((n) => `<option value="${n}" ${K.tagLimit() === n ? 'selected' : ''}>${n}</option>`).join('')}</select>etiket</label></div></section>
        <section class="card"><div class="card-head"><h2>Açık uyarılar</h2><span class="small muted">${open.length ? 'İncele: gerçek ilgi alanı mı, ilanları toplamak için mi?' : ''}</span></div><div class="list" style="margin-top:6px">${open.length ? open.map((a) => { const u = U(a.user); const tags = K.userTags(u); return `<div class="list-item app-item">${avatar({ ...u, kind: 'user' }, 'md')}<div class="grow stack" style="gap:8px"><div class="row" style="gap:8px;flex-wrap:wrap"><a href="#/kisi/${u.id}"><b>${esc(u.name)}</b></a><span class="badge amber">${tags.length} etiket · sınır ${K.tagLimit()}</span><span class="xs muted">${timeAgo(a.ts)}</span></div><div class="tag-row">${tags.map((id) => tagChip(T(id))).join('')}</div></div><div class="btn-row"><button class="btn btn-sm btn-primary" data-action="alert-edit" data-id="${esc(a.id)}">${icon('edit', 'ico-sm')}Etiketleri düzenle</button><button class="btn btn-sm" data-action="alert-ok" data-id="${esc(a.id)}">Sorun yok</button></div></div>`; }).join('') : '<div class="list-item muted">Açık uyarı yok.</div>'}</div></section>
        ${done.length ? `<section class="card"><div class="card-head"><h2>Son kararlar</h2></div><div class="list" style="margin-top:6px">${done.map((a) => `<div class="list-item">${avatar({ ...U(a.user), kind: 'user' }, 'sm')}<span class="grow"><b>${esc(U(a.user).name)}</b></span><span class="badge ${a.status === 'trimmed' ? 'green' : ''}">${a.status === 'trimmed' ? 'Etiketler azaltıldı' : 'Sorun yok'}</span></div>`).join('')}</div></section>` : ''}`;
    } else {
      const btns = (attr) => `<div class="btn-row"><button class="btn btn-sm btn-primary" data-action="grad-review" ${attr} data-ok="1">${icon('check', 'ico-sm')}Doğrula, lidere ilet</button><button class="btn btn-sm" data-action="grad-review" ${attr}>Reddet</button></div>`;
      const item = (av, name, club, ts, rows, note, attr) => `<div class="list-item app-item">${av}<div class="grow stack" style="gap:8px"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${name}</b><span class="badge purple">Mezun</span>${club && C(club) ? `<span class="badge blue">${esc(C(club).name)}</span>` : '<span class="badge">Kulüp seçmedi</span>'}<span class="xs muted">${timeAgo(ts)}</span></div>${info(rows)}${note ? `<p class="app-note">${esc(note)}</p>` : ''}</div>${btns(attr)}</div>`;
      const rows = apps.map((a) => item(avatar({ name: a.name, hue: 5, kind: 'user' }, 'md'), esc(a.name), a.club, a.ts, [['Kullanıcı adı', '@' + a.username], ['E-posta', a.email], ['Okul / bölüm', a.dept], ['Mezuniyet yılı', a.gradYear], ['Şehir', a.city]], a.note, `data-app="${esc(a.id)}"`))
        .concat(reqs.map(([x, i]) => { const u = U(x.user); return item(avatar({ ...u, kind: 'user' }, 'md'), `<a href="#/kisi/${u.id}">${esc(u.name)}</a>`, x.community, x.ts, [['Kullanıcı adı', '@' + u.handle], ['Okul / bölüm', x.dept], ['Mezuniyet yılı', x.gradYear], ['Şehir', u.city]], u.bio, `data-i="${i}"`); }));
      body = `<section class="card"><div class="card-head"><h2>Mezun başvuruları</h2><span class="small muted">Kulüp seçen mezunun başvurusu doğrulayınca kulüp liderine gider; kulüp seçmeyen “Mezun üye” olur.</span></div><div class="list" style="margin-top:6px">${rows.length ? rows.join('') : '<div class="list-item muted">Bekleyen mezun başvurusu yok.</div>'}</div></section>`;
    }
    return {
      title: 'Site yönetimi', layout: 'wide',
      html: `<div class="page-head"><div><h1>Site yönetimi</h1><p>Başvurular, uyarılar, geri bildirimler, akademisyenler, puanlar, istatistikler, reklamlar ve şikâyetler · ${esc((window.Admin.session() || {}).name || '')}</p></div><button class="btn" data-action="admin-logout">${icon('logout', 'ico-sm')}Yönetici oturumunu kapat</button></div>
        <section class="card" style="overflow:hidden">${tabs(TB, tab, '#/site')}</section>
        ${body}`
    };
  };

  /* ---------- akademisyen paneli ---------- */
  const ACAD_TITLES = ['Prof. Dr.', 'Doç. Dr.', 'Dr. Öğr. Üyesi', 'Öğr. Gör.', 'Arş. Gör.'];
  const acadAvatar = () => `<span class="av av-md acad-av" aria-hidden="true">${icon('school')}</span>`;
  function acadRow(a) { return `<div class="row"><span class="av av-sm acad-av" aria-hidden="true">${icon('school', 'ico-sm')}</span><span class="grow" style="min-width:0"><b class="small">${esc(a.title)} ${esc(a.name)}</b>${a.dept ? `<span class="xs muted" style="display:block">${esc(a.dept)}</span>` : ''}</span><span class="badge purple">Akademisyen</span></div>`; }
  function acadCard(c) {
    const leaders = c.admins.map(U).filter(Boolean);
    const mods = c.moderators.filter((id) => !c.admins.includes(id)).map(U).filter(Boolean);
    const evN = state.events.filter((e) => e.communities.includes(c.id)).length;
    return `<section class="card acad-card">
      <div class="card-pad stack">
        <div class="row" style="gap:12px">${avatar({ ...c, kind: 'community' }, 'lg')}<div class="grow" style="min-width:0"><h2 style="font-size:17px"><a href="#/topluluk/${c.id}">${esc(c.name)}</a></h2><span class="small muted">${num(c.members)} üye · ${esc(c.type)} · ${evN} etkinlik</span></div></div>
        <div class="acad-lead"><span class="label">Lider</span>${leaders.length ? leaders.map((u) => `<div class="row" style="gap:8px">${avatar({ ...u, kind: 'user' }, 'sm')}<span class="grow" style="min-width:0"><a href="#/kisi/${u.id}"><b class="small">${esc(u.name)}</b></a><span class="xs muted" style="display:block">Öğr. no ${esc(u.studentNo || '—')}${u.dept ? ' · ' + esc(u.dept) : ''}</span></span><span class="badge amber">${icon('crown', 'ico-sm')}Lider</span></div>`).join('') : '<span class="small muted">Lider atanmamış.</span>'}
          <span class="xs muted">${mods.length ? `Moderatörler (lider seçer): ${mods.map((u) => esc(u.name)).join(', ')}` : 'Moderatörleri lider seçer.'}</span></div>
        ${!K.roleCan(c.id, 'lead') ? '' : `<form class="lead-form" data-form="lead-assign" data-id="${c.id}" novalidate><label class="label" for="ln-${c.id}">Lideri öğrenci numarasıyla ata</label><div class="row" style="gap:8px;flex-wrap:wrap"><input class="input grow" id="ln-${c.id}" name="no" maxlength="15" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="Ör. 21360890" style="min-width:170px" aria-describedby="ln-${c.id}-h"><button class="btn btn-primary">${icon('crown', 'ico-sm')}Lider yap</button></div><span class="xs muted" id="ln-${c.id}-h">Öğrenci numarası kayıtta alınır; yalnızca akademisyen, lider ve site yöneticisi görür. Önce kişiyi gösterip onayını isteriz.</span></form>`}
      </div>
      <div class="acad-danger"><div><b class="small">Topluluğu sil</b><span class="xs muted" style="display:block">Gönderiler, etkinlikler, sponsor ihtiyaçları ve sohbet kalıcı olarak kaldırılır.</span></div><button class="btn btn-sm btn-danger" data-action="comm-delete" data-id="${c.id}">${icon('trash', 'ico-sm')}Topluluğu sil</button></div>
    </section>`;
  }
  V.akademisyen = () => {
    const head = (p) => `<div class="page-head"><div><h1>Akademisyen paneli</h1><p>${p}</p></div></div>`;
    if (!K.isAcademic()) return { title: 'Akademisyen paneli', html: head('Akademisyenlere özel alan.') + `<div class="card">${empty('school', 'Bu alan akademisyenlere özel', 'Akademisyenleri site yöneticisi ekler. Demoda rolünü değiştirerek paneli inceleyebilirsin.', '<div class="btn-row" style="justify-content:center"><button class="btn btn-primary" data-action="set-role" data-role="akademisyen">Akademisyen olarak gör</button></div>')}</div>` };
    const a = K.myAcademic();
    if (!a) return { title: 'Akademisyen paneli', html: head('Akademisyenlere özel alan.') + `<div class="card">${empty('school', 'Akademisyen kaydın yok', 'Site yöneticisi seni sisteme eklediğinde danışmanı olduğun topluluklar burada listelenir.')}</div>` };
    const comms = a.communities.map(C).filter(Boolean);
    return { title: 'Akademisyen paneli', html: head(`${esc(a.title)} ${esc(a.name)}${a.dept ? ' · ' + esc(a.dept) : ''}`) + `
      <div class="callout">${icon('school')}<span>Site yöneticisi seni akademisyen olarak ekledi. Danışmanı olduğun toplulukların <b>liderini öğrenci numarasıyla</b> atarsın; lider kendi moderatörlerini seçer. Gerekirse topluluğu silebilirsin.</span></div>
      ${comms.length ? comms.map(acadCard).join('') : `<div class="card">${empty('users', 'Danışmanı olduğun topluluk yok', 'Site yöneticisi sana topluluk atadığında burada görünür.')}</div>`}` };
  };
  /* ---------- topluluk istatistikleri (yönetici paneli → Topluluklar) ---------- */
  const ayName = (m, o) => new Intl.DateTimeFormat('tr-TR', o || { month: 'long', year: 'numeric' }).format(new Date(+m.slice(0, 4), +m.slice(5) - 1, 1));
  const statCard = (l, x, s) => `<div class="card stat"><span class="label">${l}</span><div class="value">${x}</div>${s ? `<span class="xs muted">${s}</span>` : ''}</div>`;
  function commStats(data) {
    const list = data.communities.filter((x) => C(x.id)).sort((x, y) => y.events - x.events || y.going - x.going || y.members - x.members);
    const last = list.length ? list[0].months.slice(-6) : [], cur = last.length - 1;
    const sum = (f) => list.reduce((t, x) => t + f(x), 0);
    return `<div class="stat-grid">${statCard('Topluluk', num(list.length))}${statCard('Bu ay etkinlik', num(sum((x) => x.months[11].events)))}${statCard('Son 12 ay etkinlik', num(sum((x) => x.events - later(x))))}${statCard('Yaklaşan etkinlik', num(sum((x) => x.upcoming)))}${statCard('Etkinlik katılımı', num(sum((x) => x.going)), 'onaylı kayıt')}</div>
      <section class="card"><div class="card-head"><h2>Aylık etkinlik sayısı</h2><span class="small muted">Ayrıntı için topluluğa tıkla</span></div>
      <div class="table-wrap"><table class="comm-table"><thead><tr><th>Topluluk</th>${last.map((m, i) => `<th class="n">${i === cur ? 'Bu ay' : ayName(m.m, { month: 'short' })}</th>`).join('')}<th class="n">Yaklaşan</th><th class="n">Katılım</th><th class="n">Üye</th><th aria-label="Ayrıntı"></th></tr></thead><tbody>${list.map((x) => {
        const c = C(x.id), href = '#/yonetici?tab=topluluklar&c=' + x.id, wait = pendingOf(x.id);
        return `<tr><td><a class="row comm-cell" href="${href}">${avatar({ ...c, kind: 'community' }, 'sm')}<b>${esc(c.name)}</b>${wait ? `<span class="badge amber">${wait} bekleyen</span>` : ''}</a></td>${x.months.slice(-6).map((m) => `<td class="n">${m.events ? `<a class="comm-n" href="${href}&ay=${m.m}" aria-label="${esc(c.name)}, ${ayName(m.m)}: ${m.events} etkinlik">${m.events}</a>` : '<span class="muted">0</span>'}</td>`).join('')}<td class="n">${num(x.upcoming)}</td><td class="n">${num(x.going)}</td><td class="n">${num(x.members)}</td><td><a class="btn btn-sm" href="${href}">Ayrıntı</a></td></tr>`;
      }).join('')}</tbody></table></div></section>
      <p class="small muted" style="margin:0">Sitede oluşturulan etkinlikler sayılır; hazır örnek etkinlikler sayılmaz.</p>`;
  }
  // Gelecek aylara düşen etkinlikler aylık çizelgede yer almaz
  const later = (x) => x.events - x.months.reduce((t, m) => t + m.events, 0);
  function commStat(data, over) {
    const x = data.stat, c = C(x.id), base = '#/yonetici?tab=topluluklar', href = base + '&c=' + x.id, ay = data.month;
    const max = Math.max(1, ...x.months.map((m) => m.events)), when = ay ? ayName(ay) : 'Son 12 ay ve yaklaşanlar';
    const adv = over.advisors.filter((y) => y.community === c.id), lead = c.admins.map(U).filter(Boolean);
    const reqs = requestRows(c.id), waitEv = state.events.filter((e) => e.communities.includes(c.id) && pendingRegs(e)), pastEv = state.events.some((e) => e.communities.includes(c.id) && e.start < Date.now());
    UI.adminComm = c.id;
    const done = x.months.reduce((t, m) => t + m.events, 0), day = (ts) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ts);
    return `<div class="row" style="gap:12px;flex-wrap:wrap"><a class="btn btn-sm" href="${base}">‹ Tüm topluluklar</a></div>
      <section class="card card-pad row" style="gap:12px;flex-wrap:wrap">${avatar({ ...c, kind: 'community' }, 'md')}<div class="grow" style="min-width:0"><h2 style="font-size:18px">${esc(c.name)}</h2><span class="small muted">Lider: ${lead.length ? lead.map((u) => esc(u.name)).join(', ') : 'atanmadı'} · Danışman: ${adv.length ? adv.map((y) => esc(y.name)).join(', ') : 'atanmadı'}</span></div><div class="btn-row"><a class="btn btn-sm" href="#/yonetici?tab=yetki">Danışman ve lider</a><a class="btn btn-sm" href="#/topluluk/${c.id}">Topluluk sayfası</a></div></section>
      <div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,130px),1fr))">${statCard('Üye', num(x.members), reqs.length ? num(reqs.length) + ' başvuru bekliyor' : '')}${statCard('Bu ay etkinlik', num(x.months[11].events))}${statCard('Aylık ortalama', (done / 12).toFixed(1).replace('.', ','), 'son 12 ay')}${statCard('Yaklaşan', num(x.upcoming), 'etkinlik')}${statCard('Etkinlik başına', x.events ? num(Math.round(x.going / x.events)) : '0', 'katılımcı')}${statCard('Gönderi', num(x.posts), 'son 30 gün')}</div>
      ${reqs.length ? `<section class="card"><div class="card-head"><h2>Üyelik istekleri <span class="muted small">(${reqs.length})</span></h2></div><div class="list" style="margin-top:6px">${reqs.join('')}</div></section>` : ''}
      ${waitEv.length ? `<section class="card"><div class="card-head"><h2>Onay bekleyen etkinlik kayıtları</h2></div><div class="list" style="margin-top:6px">${waitEv.map((e) => `<a class="list-item" href="${href}&ev=${e.id}"><span class="grow" style="min-width:0"><b>${esc(e.title)}</b><span>${day(e.start)}</span></span><span class="badge amber">${pendingRegs(e)} bekleyen</span></a>`).join('')}</div></section>` : ''}
      <section class="card card-pad stack"><div class="row-between" style="flex-wrap:wrap;gap:8px"><h2 style="font-size:16px">Aylık etkinlik sayısı</h2><span class="small muted">Aya tıkla, o ayın katılımcılarını gör</span></div>
        <div class="bars bars-12">${x.months.map((m) => `<a class="bar" href="${href}${m.m === ay ? '' : '&ay=' + m.m}" ${m.m === ay ? 'aria-current="true"' : ''} aria-label="${ayName(m.m)}: ${m.events} etkinlik, ${m.going} katılım" style="--h:${m.events / max * 82}%"><b class="bar-n">${m.events || ''}</b><span style="height:${m.events / max * 82}%"></span></a>`).join('')}</div>
        <div class="bars-x bars-12" aria-hidden="true">${x.months.map((m) => `<span>${ayName(m.m, { month: 'short' })}</span>`).join('')}</div></section>
      ${ay ? `<div class="row" style="gap:8px;flex-wrap:wrap"><span class="badge">${when}</span><a class="btn btn-sm" href="${href}">Tüm ayları göster</a></div>` : ''}
      <section class="card"><div class="card-head"><h2>En çok katılan üyeler</h2><span class="small muted">${when} · ${num(data.people)} kişi</span></div>
        ${data.top.length ? `<div class="list" style="margin-top:6px">${data.top.map((u, i) => `<div class="list-item"><b class="comm-rank">${i + 1}</b><span class="grow" style="min-width:0"><b>${esc(u.name)}</b><span>@${esc(u.username)}${u.dept ? ' · ' + esc(u.dept) : ''}${u.member ? '' : ' · üye değil'}</span></span><span class="small" style="text-align:right"><b>${num(u.count)} etkinlik</b>${u.count > u.past ? `<span class="xs muted" style="display:block">${num(u.count - u.past)} tanesi yaklaşan</span>` : ''}</span><button class="btn btn-sm" data-action="adm-user" data-id="${u.id}" aria-label="${esc(u.name)} bilgileri">Bilgi</button></div>`).join('')}</div>` : empty('users', 'Henüz katılım yok', 'Etkinliklere kaydolan üyeler burada sıralanır.')}</section>
      <section class="card"><div class="card-head"><div><h2>Etkinlikler</h2><span class="small muted">${when} · kayıtlar için etkinliğe tıkla</span></div>${pastEv ? `<button class="btn btn-sm" data-action="rate-report" data-id="${c.id}">${icon('download', 'ico-sm')}Puan raporu</button>` : ''}</div>
        ${data.events.length ? `<div class="list" style="margin-top:6px">${data.events.map((e) => `<a class="list-item" href="${E(e.id) ? href + '&ev=' : '#/etkinlik/'}${esc(e.id)}"><span class="grow" style="min-width:0"><b>${esc(e.title)}</b><span>${day(e.start)}${e.start > Date.now() ? ' · yaklaşan' : ''}</span></span><b class="small">${num(e.going)}${e.capacity ? ' / ' + num(e.capacity) : ''} katılımcı</b></a>`).join('')}</div>` : empty('calendar', 'Etkinlik yok', 'Bu dönemde sitede oluşturulmuş etkinlik bulunmuyor.')}</section>
      <section class="card card-pad"><div class="setting-row"><div><b>Üyeler toplulukta gönderi paylaşabilir</b><span class="muted">Kapatırsan yalnızca yöneticiler ve moderatörler paylaşır.</span></div><label class="switch"><input type="checkbox" data-change="comm-setting" data-key="memberPosts" ${c.memberPosts !== false ? 'checked' : ''} aria-label="Üyeler toplulukta gönderi paylaşabilir"><span></span></label></div></section>`;
  }

  /* ---------- site yöneticisi paneli: sunucudaki gerçek veriler (server/App_Code/Admin.cs) ---------- */
  // Site yetkileri (sunucu: Access.Site) ve topluluk görevi yetkileri (Access.Comm); sıra sunucuyla aynıdır
  const PERMS = [
    ['look', 'Paneli izleme', 'Yönetici panelini açar; üyeleri, sayıları ve kayıtları görür.'],
    ['task', 'Yapılacaklar', 'İş ekler, düzenler, tamamlar ve siler.'],
    ['report', 'Şikâyetler', 'Şikâyetleri sonuçlandırır; şikâyet edilen gönderiyi kaldırabilir.'],
    ['feedback', 'Geri bildirimler', 'Geri bildirimleri yanıtlar.'],
    ['content', 'Paylaşımlar', 'Gönderi, etkinlik, ilan, proje, eğitim, e-dergi ve yorumları düzenler, siler.'],
    ['ads', 'Reklam onayı', 'Reklam ve öne çıkarma taleplerini onaylar, reddeder.'],
    ['roles', 'Danışman ve lider atama', 'Topluluklara danışman hoca ve lider atar.'],
    ['grant', 'Tag verme', 'Üyelere tag verir, alır. Kendisinde olmayan yetkiyi ve bu yetkiyi veremez.'],
    ['announce', 'Tüm topluluklara duyuru', 'Bütün sitede görünen duyuru paylaşır.'],
    ['sponsor', 'Sponsor hesapları', 'Sponsor hesabı açar; sayfasını düzenler, kapatır.'],
    ['pages', 'Kurumsal sayfalar', 'Hakkımızda, Takımımız ve Vizyonumuz yazılarını düzenler.'],
    ['profile', 'Üye profili düzenleme', 'Üyenin hakkında yazısını ve fotoğraflarını düzenler.'],
    ['private', 'Telefon ve kayıt notu', 'Üyenin telefonunu ve kayıt notunu görür.'],
    ['messages', 'Bildirilen özel mesajlar', 'Yalnızca şikâyet edilen özel mesajları görür ve sonuçlandırır.'],
    ['delete', 'Üye silme', 'Üyeyi bütün verileriyle kalıcı olarak siler.']
  ];
  const COMM_PERMS = [
    ['lead', 'Lider atama'], ['mod', 'Moderatör atama'], ['members', 'Üyelik başvurusu onayı'], ['tags', 'Üye etiketi oluşturma ve verme'], ['announce', 'Topluluğa duyuru'],
    ['event', 'Etkinlik oluşturma ve düzenleme'], ['eventdel', 'Başkasının etkinliğini silme'], ['regs', 'Etkinlik kaydı onayı'], ['promo', 'Etkinliği öne çıkarma talebi'],
    ['need', 'Sponsor ihtiyacı açma, destek onayı'], ['rate', 'Sponsoru puanlama'], ['learn', 'Eğitim ve e-dergi açma'], ['report', 'Topluluk şikâyetlerini inceleme'],
    ['profile', 'Logo ve kapak fotoğrafı'], ['posting', 'Üyelerin paylaşımını açma / kapatma']
  ];
  const COMM_ROLES = [['advisor', 'Danışman'], ['leader', 'Lider'], ['moderator', 'Moderatör']];
  V.COMM_PERMS = COMM_PERMS;
  V.NO_LOOK = ['content', 'announce'];   // panele girmeden kullanılabilenler
  V.PERMS = PERMS;
  V.permText = (list) => PERMS.filter(([k]) => (list || []).includes(k)).map(([, l]) => l).join(', ') || 'Yok';

  /* Yetki formu: UI.access üzerinde çalışılan kopyadır. Kaydet = öneri (hiçbir şey değişmez), onay = hemen geçerli. */
  const same = (x, y) => JSON.stringify([x.tags, x.roles]) === JSON.stringify([y.tags, y.roles]);
  V.accessForm = () => {
    const src = UI.adm.over && UI.adm.over.access; if (!src) return null;
    if (!UI.access || (!UI.access.dirty && UI.access.src !== src)) UI.access = { src, rev: src.rev, dirty: false, ...JSON.parse(JSON.stringify({ tags: src.draft.tags, roles: src.draft.roles })) };
    return UI.access;
  };
  // Geçerli düzenle öneri arasındaki farklar (onay penceresinde ve formda gösterilir)
  V.accessDiff = () => {
    const x = V.accessForm(), live = x.src.live, out = [];
    const cmp = (name, was, now, all) => {
      const nm = (ks) => ks.map((k) => (all.find(([y]) => y === k) || [k, k])[1]).join(', ');
      const add = now.filter((k) => !was.includes(k)), off = was.filter((k) => !now.includes(k));
      if (add.length) out.push([name, 'green', 'Eklenecek', nm(add)]);
      if (off.length) out.push([name, 'pink', 'Kalkacak', nm(off)]);
    };
    x.tags.forEach((t) => {
      const o = live.tags.find((y) => y.id === t.id);
      if (!o) return out.push([t.name, 'green', 'Yeni tag', V.permText(t.perms)]);
      if (o.name !== t.name) out.push([t.name, 'blue', 'Yeni ad', 'Eski adı: ' + o.name]);
      cmp(t.name, o.perms, t.perms, PERMS);
    });
    live.tags.filter((t) => !x.tags.some((y) => y.id === t.id)).forEach((t) => { const n = UI.adm.over.staff.filter((u) => u.tag === t.id).length; out.push([t.name, 'pink', 'Tag silinecek', n ? n + ' kişiden de kalkar' : 'Kimsede yok']); });
    COMM_ROLES.forEach(([k, l]) => cmp(l, live.roles[k], x.roles[k], COMM_PERMS));
    return out;
  };
  V.accessBar = () => {
    const x = V.accessForm(), s = x.src, boss = K.siteAdmin(), waits = !same(s.live, s.draft), when = (ts) => fmt.short(ts) + ' ' + fmt.time(ts);
    const [cls, txt, sub] = x.dirty ? ['blue', 'Kaydedilmedi', 'Seçimlerin henüz yalnızca bu ekranda.']
      : waits ? ['amber', 'Onay bekliyor', (s.draftBy ? `${esc(s.draftBy)} önerdi · ${when(s.draftAt)}. ` : 'Hazır taslak. ') + 'Onaylanana kadar hiçbir yetki değişmez.']
        : ['green', 'Aktif', s.liveBy ? `${esc(s.liveBy)} onayladı · ${when(s.liveAt)}` : 'Şu an geçerli olan düzen.'];
    return `<div class="grow" style="min-width:200px"><span class="badge ${cls}">${txt}</span> <span class="small muted">${sub}</span></div><div class="btn-row">${x.dirty ? `<button class="btn" data-action="acc-reset">Vazgeç</button><button class="btn ${boss ? '' : 'btn-primary'}" data-action="acc-save">${boss ? 'Kaydet' : 'Öneriyi kaydet'}</button>` : ''}${boss && (x.dirty || waits) ? `<button class="btn btn-primary" data-action="acc-ok">${icon('check', 'ico-sm')}Onayla ve aktifleştir</button>` : ''}</div>`;
  };
  // Hazır profiller: forma eksik olanlar eklenir, onaylanana kadar geçerli olmaz (sunucu: Access.Seed)
  V.READY = [['ust', 'Üst admin', ''], ['admin', 'Admin', 'look task report feedback'], ['dev', 'Developer', 'look task feedback'], ['web', 'Webmaster', 'look task feedback content pages'], ['mod', 'Site moderatörü', 'look report content']];
  V.readyLeft = (x) => V.READY.filter(([id, n, p]) => p && !x.tags.some((t) => t.id === id || lower(t.name) === lower(n)));
  const FIXED = [['Site yöneticisi', 'Bütün yetkiler. Formu yalnızca o onaylar.'], ['Danışman akademisyen', 'Danışmanı olduğu toplulukta, aşağıdaki tabloda tikli işler.'], ['Akademisyen', 'Eğitim açar, topluluklara danışman atanabilir. Danışman değilse topluluk yönetmez.'], ['Topluluk lideri ve moderatörü', 'Kendi topluluğunda, aşağıdaki tabloda tikli işler.'], ['Etkinlik lideri', 'Yalnızca görevli olduğu etkinliği düzenler, kayıtları onaylar, etkinlik moderatörü seçer. Etkinlik sayfasından atanır.'], ['Etkinlik moderatörü', 'Yalnızca görevli olduğu etkinliğin kayıtlarını görür ve onaylar. Etkinlik sayfasından atanır.'], ['Sponsor', 'Kendi sayfasını ve paylaşımlarını yönetir; paylaşımlarını düzenleyecek kişileri sayfasından seçer.']];
  function accessForm() {
    const x = V.accessForm(), stick = 'position:sticky;left:0;z-index:1;background:var(--surface);min-width:170px;max-width:300px';
    const box = (g, id, k, on, label) => `<td style="text-align:center"><label style="display:inline-grid;place-items:center;width:40px;height:40px;cursor:pointer"><input type="checkbox" data-change="acc-tick" data-group="${g}" data-id="${id}" data-perm="${k}" ${on ? 'checked' : ''} aria-label="${esc(label)}" style="width:20px;height:20px;accent-color:var(--accent)"></label></td>`;
    const table = (first, heads, rows) => `<div class="table-wrap"><table style="min-width:${190 + heads.length * 108}px"><thead><tr><th style="${stick}">${first}</th>${heads.join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
    const tagHead = (t) => `<th style="text-align:center;min-width:104px"><span style="display:block;overflow-wrap:anywhere">${esc(t.name)}</span><span class="row" style="justify-content:center;gap:0"><button type="button" class="icon-btn" data-action="acc-name" data-id="${esc(t.id)}" aria-label="${esc(t.name)} tagının adını değiştir">${icon('edit', 'ico-sm')}</button><button type="button" class="icon-btn" data-action="acc-del" data-id="${esc(t.id)}" aria-label="${esc(t.name)} tagını sil">${icon('trash', 'ico-sm')}</button></span></th>`;
    return `<div class="stack"><section class="card"><div class="card-head"><div><h2>Yetki formu</h2><span class="small muted">Tikleri seçip kaydedin. Site yöneticisi onaylayınca yetkiler kendiliğinden aktif olur.</span></div></div>
        <form class="row card-pad" data-form="acc-tag" style="gap:8px;flex-wrap:wrap" novalidate><label class="sr-only" for="acc-new">Yeni tag adı</label><input class="input grow" id="acc-new" name="name" maxlength="24" autocomplete="off" placeholder="Yeni tag adı, ör. Sosyal medyacı" style="min-width:200px"><button class="btn">${icon('plus', 'ico-sm')}Tag ekle</button>${V.readyLeft(x).length ? `<button type="button" class="btn" data-action="acc-ready">Hazır profilleri ekle (${V.readyLeft(x).length})</button>` : ''}</form>
        ${x.tags.length ? table('Site yetkisi', x.tags.map(tagHead), PERMS.map(([k, l, d]) => `<tr><td style="${stick}"><b class="small">${l}</b><span class="xs muted" style="display:block">${d}</span></td>${x.tags.map((t) => box('tag', esc(t.id), k, t.perms.includes(k), t.name + ': ' + l)).join('')}</tr>`)) : '<p class="card-pad small muted" style="margin:0">Henüz tag yok. Yukarıdan ekle.</p>'}</section>
      <section class="card"><div class="card-head"><div><h2>Topluluk görevlerinin yetkileri</h2><span class="small muted">Herkes yalnızca görevli olduğu toplulukta kullanır. Aynı formun parçasıdır, birlikte onaylanır.</span></div></div>
        ${table('Toplulukta', COMM_ROLES.map(([, l]) => `<th style="text-align:center">${l}</th>`), COMM_PERMS.map(([k, l]) => `<tr><td style="${stick}"><b class="small">${l}</b></td>${COMM_ROLES.map(([g, n]) => box('role', g, k, x.roles[g].includes(k), n + ': ' + l)).join('')}</tr>`))}</section>
      <section class="card"><div class="card-head"><div><h2>Sabit profiller</h2><span class="small muted">Bunlar tag değildir; görev verildiğinde kendiliğinden geçerli olur.</span></div></div><div class="list">${FIXED.map(([n, t]) => `<div class="list-item"><div class="grow"><b>${n}</b><span>${t}</span></div></div>`).join('')}</div></section>
      <section class="card card-pad row acc-bar" id="acc-bar" aria-live="polite">${V.accessBar()}</section></div>`;
  }
  // Yetkiler sekmesi: kim neyi yapabiliyor, hangi topluluğun danışmanı ve lideri kim
  function sitePerms(data) {
    const boss = K.can('grant'), tagOf = (u) => data.access.live.tags.find((t) => t.id === u.tag), staff = data.staff.slice().sort((x, y) => y.admin - x.admin || x.name.localeCompare(y.name, 'tr'));
    const comms = Object.values(state.communities).filter((c) => window.Sync.onCommunity(c.id)).sort((x, y) => x.name.localeCompare(y.name, 'tr'));
    const badges = (u) => (u.admin ? '<span class="badge green">Site yöneticisi · bütün yetkiler</span>' : (tagOf(u) ? `<span class="badge purple">${esc(tagOf(u).name)}</span>` : '') + PERMS.filter(([k]) => (tagOf(u) ? u.extra : u.perms).includes(k)).map(([k, l]) => `<span class="badge ${k === 'look' ? '' : 'blue'}">${tagOf(u) ? '+ ' : ''}${l}</span>`).join(''));
    return `<section class="card"><div class="card-head"><div><h2>Yetkili kişiler <span class="muted small">(${staff.length})</span></h2><span class="small muted">Yönetici panelinde kimin neyi yapabildiği</span></div></div>
        ${boss ? `<form class="row card-pad" data-form="adm-perm-find" style="gap:8px;flex-wrap:wrap" novalidate><label class="sr-only" for="pf-q">Yetki verilecek üye</label><input class="input grow" id="pf-q" name="q" type="search" maxlength="60" autocomplete="off" placeholder="Yetki verilecek üye: ad, kullanıcı adı ya da e-posta" style="min-width:200px"><button class="btn btn-primary">${icon('plus', 'ico-sm')}Tag / yetki ver</button></form>` : ''}
        <div class="list">${staff.map((u) => `<div class="list-item"><div class="grow stack" style="gap:6px;min-width:0"><div><b>${esc(u.name)}</b><span style="display:block;overflow-wrap:anywhere">@${esc(u.username)} · ${esc(u.email)}</span></div><div class="row" style="gap:6px;flex-wrap:wrap">${badges(u)}</div></div>${u.admin ? '' : `<button class="btn btn-sm" data-action="adm-perms" data-id="${u.id}" aria-label="${esc(u.name)} yetkilerini düzenle">Düzenle</button>`}</div>`).join('')}</div></section>
      <section class="card"><div class="card-head"><div><h2>Topluluk görevleri</h2><span class="small muted">Her topluluğun danışman hocası ve lideri. Moderatörleri lider seçer.</span></div></div>
        <div class="table-wrap"><table style="min-width:560px"><thead><tr><th>Topluluk</th><th>Danışman</th><th>Lider</th><th aria-label="İşlemler"></th></tr></thead><tbody>${comms.map((c) => {
          const adv = data.advisors.filter((y) => y.community === c.id).map((y) => esc(y.name)).join(', '), lead = c.admins.map(U).filter(Boolean).map((u) => esc(u.name)).join(', '), none = '<span class="muted">Atanmadı</span>';
          return `<tr><td><b>${esc(c.name)}</b></td><td>${adv || none}</td><td>${lead || none}</td><td><button class="btn btn-sm" data-action="adm-comm-roles" data-id="${c.id}" aria-label="${esc(c.name)} danışman ve liderini düzenle">Düzenle</button></td></tr>`;
        }).join('')}</tbody></table></div></section>
      ${accessForm()}`;
  }
  // Yetkili hesapta (site yöneticisi değil) izni olmayan düğme ve formlar kaldırılır; işlemleri sunucu zaten reddeder
  const LOOK_OK = ['adm-refresh', 'adm-files', 'adm-page', 'adm-user', 'toggle-menu', 'task-photo', 'report-shot', 'ad-preview', 'adm-edit', 'adm-del', 'acc-tag', 'acc-name', 'acc-del', 'acc-save', 'acc-reset', 'acc-ready'];
  const PERM_OK = { task: ['task-new', 'task-edit', 'task-toggle'], report: ['mod-act'], feedback: ['feedback-reply'], ads: ['ad-decide', 'promo-decide'], roles: ['adm-comm-roles'], grant: ['adm-perms', 'adm-perm-find'], announce: ['compose'], sponsor: ['sponsor-add', 'page-toggle'], pages: ['site-pages', 'team-add', 'team-del'], delete: ['adm-user-del'] };
  function lookOnly() {
    const ok = LOOK_OK.concat('adm-search', ...Object.keys(PERM_OK).filter(K.can).map((k) => PERM_OK[k]));
    document.querySelectorAll('main form').forEach((f) => { if (!ok.includes(f.dataset.form)) f.remove(); });
    document.querySelectorAll('main [data-action]').forEach((b) => { if (!ok.includes(b.dataset.action)) b.remove(); });
    document.querySelectorAll('main [data-change="comm-setting"]').forEach((x) => { x.disabled = true; });
  }
  /* İstatistik sekmesi: günlük grafikler, üye dağılımı, hashtag ve ilgi alanları */
  function siteCharts(d) {
    const d0 = new Date(d.from + 'T12:00:00'), day = (i) => new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i, 12);
    const fmtD = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }), sum = (l) => l.reduce((t, x) => t + x, 0);
    const S4 = [['users', 'Yeni üye'], ['posts', 'Paylaşım'], ['joins', 'Topluluğa katılım'], ['regs', 'Etkinlik kaydı']];
    // 90 günde haftalık toplanır: çubuklar telefonda da okunur
    const step = d.days === 90 ? 7 : 1;
    const group = (l) => { const out = []; for (let e = l.length; e > 0; e -= step) { const s = Math.max(0, e - step); out.unshift([s, e - 1, sum(l.slice(s, e))]); } return out; };
    const label = ([s, e]) => (s === e ? fmtD.format(day(s)) : `${fmtD.format(day(s))} – ${fmtD.format(day(e))}`);
    const diff = (k) => { const n = sum(d.series[k]) - d.before[k]; return `önceki ${d.days} güne göre ${n > 0 ? '+' : ''}${num(n)}`; };
    const chart = ([k, l]) => {
      const g = group(d.series[k]), max = Math.max(1, ...g.map((x) => x[2])), top = g.reduce((m, x) => (x[2] > m[2] ? x : m), g[0]);
      return `<section class="card card-pad stack"><div class="row-between" style="gap:8px"><h2 style="font-size:16px">${l}</h2><span class="small muted">${top[2] ? `En yüksek: ${num(top[2])} · ${label(top)}` : 'Kayıt yok'}</span></div>
        <div class="vbars" role="img" aria-label="${l}, son ${d.days} gün: toplam ${num(sum(d.series[k]))}">${g.map((x) => `<span title="${label(x)}: ${num(x[2])}"><i style="height:${x[2] / max * 100}%"></i></span>`).join('')}</div>
        <div class="row-between xs muted"><span>${fmtD.format(day(0))}</span><span>${step === 7 ? 'haftalık' : 'günlük'}</span><span>${fmtD.format(day(d.days - 1))}</span></div></section>`;
    };
    const box = (title, sub, rows, unit, none) => `<section class="card card-pad stack"><div><h2 style="font-size:16px">${title}</h2>${sub ? `<span class="small muted">${sub}</span>` : ''}</div>${rows.length ? hbars(rows, unit) : `<p class="small muted" style="margin:0">${none}</p>`}</section>`;
    const table = group(d.series.users).map((x, i) => [label(x), ...S4.map(([k]) => group(d.series[k])[i][2])]).reverse();
    return `<div class="seg" role="group" aria-label="Dönem">${[7, 30, 90].map((n) => `<a class="seg-a" href="#/yonetici?tab=istatistik&gun=${n}" aria-selected="${n === d.days}" ${n === d.days ? 'aria-current="true"' : ''}>Son ${n} gün</a>`).join('')}</div>
      <div class="stat-grid">${S4.map(([k, l]) => statCard(l, num(sum(d.series[k])), diff(k))).join('')}</div>
      <div class="chart-grid">${S4.map(chart).join('')}
        ${box('Üye türleri', 'Bütün üyeler', d.kinds, '', 'Üye yok.')}
        ${box('Bölümler', 'En kalabalık 10 bölüm', d.depts, '', 'Bölüm bilgisi yok.')}
        ${box('Öne çıkan hashtagler', `Son ${d.days} gün · yalnızca herkese açık paylaşımlar`, d.tags.map((x) => ['#' + x.tag, x.n, `${num(x.likes)} beğeni`]), ' paylaşım', 'Bu dönemde hashtagli paylaşım yok.')}
        ${box('İlgi alanları', `${num(d.chosen)} üye seçti · kimin ne seçtiği gösterilmez`, d.interests.map((x) => ['#' + x.tag, x.n]), ' üye', 'Henüz seçen yok.')}</div>
      <section class="card"><div class="card-head"><h2>Tablo</h2></div><div class="table-wrap"><table><thead><tr><th>Tarih</th>${S4.map(([, l]) => `<th class="n">${l}</th>`).join('')}</tr></thead><tbody>${table.map((r) => `<tr><td>${r[0]}</td>${r.slice(1).map((n) => `<td class="n ${n ? '' : 'muted'}">${num(n)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }
  V.yonetici = (r) => {
    const title = 'Yönetici paneli';
    const top = (p, extra = '') => `<div class="page-head"><div><h1>${title}</h1><p>${p}</p></div>${extra}</div>`;
    const look = K.siteViewer();   // yetkili hesap: izler ve verilen yetkileri kullanır
    if (!K.siteAdmin() && !look) return { title, html: top('Site yöneticisine özel alan.') + `<div class="card">${empty('lock', 'Bu alan site yöneticisine özel', 'Yönetici hesabıyla giriş yaptığında açılır.', '<a class="btn btn-primary" href="#/akis">Ana sayfaya dön</a>')}</div>` };
    if (!look && !K.isAcademic()) return { title, html: top('Şu an kişisel sayfandasın.') + `<div class="card">${empty('shield', 'Yönetici paneline geç', 'Site ve topluluk yönetimi yönetici görünümünde açılır.', '<button class="btn btn-primary" data-action="set-role" data-role="akademisyen">Yönetici paneline geç</button>')}</div>` };
    const a = UI.adm, wait = (n) => (n ? ` (${n})` : '');
    const TB = [['genel', 'Genel durum'], ['istatistik', 'İstatistik'], ['yapilacak', 'Yapılacaklar' + wait((state.tasks || []).filter((x) => !x.done).length)], ['uyeler', 'Üyeler'], ['yetki', 'Yetkiler'], ['topluluklar', 'Topluluklar' + wait(pendingAll())], ['sponsorlar', 'Sponsorlar'],
      ['reklam', 'Reklam & öne çıkarma' + wait(state.ads.concat(state.promos).filter((x) => x.status === 'review').length)], ['sikayet', 'Şikâyetler' + wait(state.reports.filter((x) => x.status === 'Bekliyor').length)],
      ['geri', 'Geri bildirimler' + wait(state.feedback.filter((x) => x.status !== 'resolved').length)], ['sayfalar', 'Kurumsal sayfalar'], ['denetim', 'Denetim kayıtları']];
    if (!K.can('pages')) TB.splice(TB.findIndex(([k]) => k === 'sayfalar'), 1);   // bu sekme yalnızca düzenleme formudur
    const tab = TB.some(([k]) => k === r.q.get('tab')) ? r.q.get('tab') : 'genel';
    const cid = tab === 'topluluklar' && C(r.q.get('c')) ? r.q.get('c') : '', key = cid + '|' + (/^20\d\d-\d\d$/.test(r.q.get('ay') || '') ? r.q.get('ay') : '');
    if (tab === 'topluluklar' && r.q.get('c') && !cid) r.q.delete('c');
    const comm = a.comm && a.comm.key === key ? a.comm : null;
    // Topluluk ayrıntısı iki yanıt ister: istatistik ve danışman listesi
    const days = ['7', '90'].includes(r.q.get('gun')) ? +r.q.get('gun') : 30;
    const need = tab === 'istatistik' ? 'stats:' + days : tab === 'uyeler' ? 'users' : tab === 'sponsorlar' ? 'sponsors' : tab !== 'topluluklar' ? 'over' : !cid ? 'comms' : a.over ? 'comm:' + key : 'over';
    const data = tab === 'istatistik' ? a.stats && a.stats.days === days && a.stats : tab === 'uyeler' ? a.users : tab === 'sponsorlar' ? a.sponsors : tab !== 'topluluklar' ? a.over : !cid ? a.comms : a.over && comm;
    const ev = cid && E(r.q.get('ev')), evOk = ev && ev.communities.includes(cid) && K.canSeeResponses(ev);
    const extra = evOk ? () => regDetail(ev, '#/yonetici?tab=topluluklar&c=' + cid, esc(C(cid).name)) : { yapilacak: siteTasks, sponsorlar: siteSponsors, reklam: siteAds, sikayet: siteReports, sayfalar: sitePagesEdit, geri: siteFeedback, denetim: auditList }[tab];
    let body;
    if (extra) body = extra();
    else if (!data) body = `<div class="card">${a.error ? empty('info', 'Bilgiler alınamadı', esc(a.error), '<button class="btn btn-primary" data-action="adm-refresh">Tekrar dene</button>') : empty('refresh', 'Yükleniyor…', 'Bilgiler sunucudan alınıyor.')}</div>`;
    else if (tab === 'genel') {
      const n = data.counts, mb = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1048576) + ' MB');
      const card = (l, v, s) => `<div class="card stat"><span class="label">${l}</span><div class="value">${v}</div><span class="xs muted">${s}</span></div>`;
      const line = (l, ok, yes, no) => `<div class="list-item"><span class="grow"><b class="small">${l}</b></span><span class="badge ${ok ? 'green' : 'amber'}">${ok ? yes : no}</span></div>`;
      body = `<div class="stat-grid">${card('Üye', num(n.users), `${num(n.verified)} doğrulanmış`)}${card('Yeni üye', num(n.newUsers), 'son 7 gün')}${card('Giriş yapan', num(n.active), 'son 7 gün')}${card('Gönderi', num(n.posts), 'toplam')}${card('Bekleyen başvuru', num(n.pendingMembers), 'topluluk üyeliği')}${card('Bekleyen kayıt', num(n.pendingRsvps), 'etkinlik')}<button class="card stat stat-btn" data-action="adm-files"><span class="label">Yüklenen dosya</span><span class="value">${num(n.photos)}</span><span class="xs muted">${mb(n.photoBytes)} / ${mb(n.photoLimit)}</span><span class="xs stat-more">Dökümü gör</span></button></div>
        <section class="card"><div class="card-head"><h2>Servisler</h2></div><div class="list">${line('E-posta gönderimi', data.mail, 'Ayarlı', 'Kapalı')}${line('Fotoğraf deposu', data.photos, 'Ayarlı', 'Kapalı')}</div></section>
        ${data.mailErrors.length ? `<section class="card card-pad stack"><h2 style="font-size:16px">Son e-posta hataları</h2>${data.mailErrors.map((x) => `<p class="xs muted" style="margin:0;overflow-wrap:anywhere">${esc(x)}</p>`).join('')}</section>` : ''}`;
    } else if (tab === 'istatistik') body = siteCharts(data);
    else if (tab === 'yetki') body = sitePerms(data);
    else if (tab === 'uyeler') {
      const last = Math.max(0, Math.ceil(data.total / data.size) - 1);
      const date = (ts) => (ts ? new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }).format(ts) : '—');
      body = `<form class="card card-pad row" data-form="adm-search" style="gap:8px;flex-wrap:wrap"><label class="sr-only" for="adm-q">Üye ara</label><input class="input grow" id="adm-q" name="q" type="search" maxlength="60" value="${esc(a.q)}" placeholder="Ad, kullanıcı adı, e-posta ya da öğrenci no" style="min-width:200px"><button class="btn btn-primary">Ara</button></form>
        <section class="card"><div class="card-head"><h2>Üyeler <span class="muted small">(${num(data.total)})</span></h2></div>
        ${data.users.length ? `<div class="table-wrap"><table style="min-width:820px"><thead><tr><th>Ad</th><th>E-posta</th><th>Tür</th><th>Bölüm</th><th>Kayıt</th><th>Son giriş</th><th aria-label="İşlemler"></th></tr></thead><tbody>${data.users.map((u) => `<tr><td><b>${esc(u.name)}</b><span class="xs muted" style="display:block">@${esc(u.username)}</span></td><td>${esc(u.email)}${u.verified ? '' : ' <span class="badge amber">Doğrulanmadı</span>'}</td><td>${u.admin ? 'Site yöneticisi' : u.tag ? `<span class="badge green">${esc(u.tagName || 'Yetkili')}</span>` : u.kind === 'personel' ? 'Personel' : u.kind === 'sponsor' ? 'Sponsor' : 'Öğrenci'}</td><td>${esc(u.dept || '—')}</td><td>${date(u.created)}</td><td>${date(u.last)}</td><td><div class="stack" style="gap:6px;min-width:96px">${u.admin || (look && u.tag) ? '' : `<button class="btn btn-sm btn-danger" data-action="adm-user-del" data-id="${u.id}" aria-label="${esc(u.name)} adlı üyeyi sil">Üyeyi sil</button>`}<button class="btn btn-sm" data-action="adm-user" data-id="${u.id}" aria-label="${esc(u.name)} bilgileri">Bilgi</button></div></td></tr>`).join('')}</tbody></table></div>` : empty('users', 'Üye bulunamadı', 'Aramayı değiştirip tekrar dene.')}
        ${last ? `<div class="row card-pad" style="gap:8px;justify-content:center"><button class="btn btn-sm" data-action="adm-page" data-page="${data.page - 1}" ${data.page ? '' : 'disabled'}>Önceki</button><span class="small muted">${data.page + 1} / ${last + 1}</span><button class="btn btn-sm" data-action="adm-page" data-page="${data.page + 1}" ${data.page < last ? '' : 'disabled'}>Sonraki</button></div>` : ''}</section>`;
    } else body = r.q.get('c') ? commStat(data, a.over) : commStats(data);
    return { title, layout: 'wide',
      html: top(look ? (window.Auth.account().tag ? esc(window.Auth.account().tag) + ' · ' : '') + 'Yetkilerin: ' + V.permText(window.Auth.account().perms) + '.' : 'Üyeler, topluluklar ve site durumu.', `<div class="btn-row"><button class="btn" data-action="compose" data-type="announcement" data-community="*">${icon('plus', 'ico-sm')}Duyuru yap</button><button class="btn" data-action="adm-refresh">${icon('refresh', 'ico-sm')}Yenile</button><button class="btn btn-primary" data-action="set-role" data-role="uye">Kişisel sayfama geç</button></div>`) + tabs(TB, tab, '#/yonetici') + `<div class="stack">${body}</div>`,
      after: () => { if (look) lookOnly(); if ((!extra || tab === 'sponsorlar') && !data && !a.busy && !a.error) UI.admLoad(need); } };
  };
  // Ay anahtarı (yıl*12+ay) ve Türkçe ay adı: aylık puan raporları için
  const monthKey = (ts) => { const d = new Date(ts); return d.getFullYear() * 12 + d.getMonth(); };
  const monthName = (k) => new Intl.DateTimeFormat('tr-TR', { year: 'numeric', month: 'long' }).format(new Date(Math.floor(k / 12), k % 12, 1));

  /* ---------- site yönetimi: istatistik, reklam onayı, şikâyetler, kurumsal sayfalar ---------- */
  function hbars(rows, unit = '') {
    const max = Math.max(1, ...rows.map((x) => x[1]));
    return `<div class="hbars">${rows.map(([l, v, sub]) => `<div class="hbar-row"><span class="hbar-l ellipsis" title="${esc(l)}">${esc(l)}</span><span class="hbar"><i style="width:${v / max * 100}%"></i></span><b class="hbar-v">${num(v)}${unit}</b>${sub ? `<span class="xs muted hbar-s">${sub}</span>` : ''}</div>`).join('')}</div>`;
  }
  function siteStats(r) {
    const st = ['topluluk', 'sponsor', 'grup'].includes(r.q.get('st')) ? r.q.get('st') : 'topluluk';
    const sub = `<div class="seg" role="tablist" aria-label="İstatistik türü">${[['topluluk', 'Topluluklar'], ['sponsor', 'Sponsorlar'], ['grup', 'Proje grupları']].map(([k, l]) => `<a role="tab" class="seg-a" href="#/site?tab=istatistik&st=${k}" aria-selected="${k === st}">${l}</a>`).join('')}</div>`;
    const now = new Date();
    const months = [5, 4, 3, 2, 1, 0].map((i) => monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1).getTime()));
    let body = '';
    if (st === 'topluluk') {
      const comms = Object.values(state.communities);
      const per = comms.map((c) => { const evs = state.events.filter((e) => e.communities.includes(c.id)); return { c, evs, byM: months.map((m) => evs.filter((e) => monthKey(e.start) === m).length), going: evs.reduce((t, e) => t + (+e.going || 0), 0), posts: state.posts.filter((p) => p.community === c.id).length }; });
      const thisM = per.map((x) => [x.c.name, x.byM[5]]);
      body = `<div class="stat-grid"><div class="card stat"><div class="label">Topluluk</div><div class="value">${comms.length}</div></div><div class="card stat"><div class="label">Bu ay etkinlik</div><div class="value">${per.reduce((t, x) => t + x.byM[5], 0)}</div></div><div class="card stat"><div class="label">Toplam katılım</div><div class="value">${num(per.reduce((t, x) => t + x.going, 0))}</div></div><div class="card stat"><div class="label">Toplam üye</div><div class="value">${num(comms.reduce((t, c) => t + (+c.members || 0), 0))}</div></div></div>
        <section class="card card-pad stack"><div class="row-between"><h2 style="font-size:16px">Aktiflik · ${monthName(months[5])}</h2><span class="small muted">Her topluluğun bu ay yaptığı etkinlik sayısı</span></div>${hbars(thisM.sort((a, b) => b[1] - a[1]), ' etkinlik')}</section>
        <section class="card"><div class="card-head"><h2>Aylık etkinlik sayısı</h2><span class="small muted">Son 6 ay</span></div><div class="table-wrap"><table><thead><tr><th>Topluluk</th>${months.map((m) => `<th>${monthName(m).split(' ')[0].slice(0, 3)}</th>`).join('')}<th>Katılım</th><th>Gönderi</th></tr></thead><tbody>${per.sort((a, b) => b.evs.length - a.evs.length).map((x) => `<tr><td><a class="link" href="#/topluluk/${x.c.id}">${esc(x.c.name)}</a></td>${x.byM.map((n) => `<td class="${n ? '' : 'muted'}">${n}</td>`).join('')}<td><b>${num(x.going)}</b></td><td>${x.posts}</td></tr>`).join('')}</tbody></table></div></section>`;
    } else if (st === 'sponsor') {
      const pages = Object.values(state.pages).map((pg) => { const pl = state.needs.flatMap((n) => (n.pledges || []).filter((p) => p.page === pg.id).map((p) => ({ n, p }))); const ok = pl.filter((x) => x.p.status === 'approved'); const ads = (state.ads || []).filter((a) => a.page === pg.id); const sc = K.sponsorScore(pg.id); return { pg, pl, ok, amount: ok.reduce((t, x) => t + (+x.p.approved || +x.p.amount || 0), 0), comms: new Set(ok.map((x) => x.n.community)).size, ads, views: ads.reduce((t, a) => t + (a.views || 0), 0), clicks: ads.reduce((t, a) => t + (a.clicks || 0), 0), listings: (state.listings || []).filter((l) => l.page === pg.id).length, sc }; });
      body = `<div class="stat-grid"><div class="card stat"><div class="label">Sponsor</div><div class="value">${pages.length}</div></div><div class="card stat"><div class="label">Onaylı bağış</div><div class="value">${pages.reduce((t, x) => t + x.ok.length, 0)}</div></div><div class="card stat"><div class="label">Yayındaki reklam</div><div class="value">${K.liveAds().length}</div></div><div class="card stat"><div class="label">Açık ilan</div><div class="value">${(state.listings || []).filter((l) => l.deadline > Date.now()).length}</div></div></div>
        <section class="card card-pad stack"><h2 style="font-size:16px">Onaylanan bağış miktarı</h2>${hbars(pages.map((x) => [x.pg.name, x.amount, x.comms ? x.comms + ' topluluk' : '']).sort((a, b) => b[1] - a[1]), ' adet')}</section>
        <section class="card"><div class="card-head"><h2>Sponsor tablosu</h2></div><div class="table-wrap"><table><thead><tr><th>Sponsor</th><th>Bağış</th><th>Miktar</th><th>Topluluk</th><th>Puan</th><th>Reklam</th><th>Gösterim / tıklama</th><th>İlan</th></tr></thead><tbody>${pages.map((x) => `<tr><td><a class="link" href="#/sayfa/${x.pg.id}">${esc(x.pg.name)}</a></td><td>${x.ok.length}${x.pl.length > x.ok.length ? ` <span class="muted">(+${x.pl.length - x.ok.length})</span>` : ''}</td><td>${num(x.amount)}</td><td>${x.comms}</td><td>${x.sc.n ? star1(x.sc.avg) + ' ★' : '—'}</td><td>${x.ads.length}</td><td>${num(x.views)} / ${num(x.clicks)}</td><td>${x.listings}</td></tr>`).join('')}</tbody></table></div></section>`;
    } else {
      const pj = (state.projects || []);
      body = `<div class="stat-grid"><div class="card stat"><div class="label">Proje grubu</div><div class="value">${pj.length}</div></div><div class="card stat"><div class="label">Toplam üye</div><div class="value">${pj.reduce((t, x) => t + x.members.length, 0)}</div></div><div class="card stat"><div class="label">Bekleyen katılma isteği</div><div class="value">${pj.reduce((t, x) => t + (x.requests || []).length, 0)}</div></div><div class="card stat"><div class="label">Bu ay açılan</div><div class="value">${pj.filter((x) => monthKey(x.ts) === months[5]).length}</div></div></div>
        ${pj.length ? `<section class="card card-pad stack"><h2 style="font-size:16px">Grup büyüklüğü</h2>${hbars(pj.map((x) => [x.title, x.members.length]).sort((a, b) => b[1] - a[1]), ' üye')}</section>
        <section class="card"><div class="card-head"><h2>Proje grupları</h2></div><div class="table-wrap"><table><thead><tr><th>Proje</th><th>Lider</th><th>Topluluk</th><th>Üye</th><th>İstek</th><th>Açılış</th></tr></thead><tbody>${pj.map((x) => `<tr><td><a class="link" href="#/proje/${x.id}">${esc(x.title)}</a></td><td>${esc(U(x.owner)?.name || '—')}</td><td>${esc(C(x.community)?.name || '—')}</td><td>${x.members.length}</td><td>${(x.requests || []).length}</td><td class="muted">${fmt.short(x.ts)}</td></tr>`).join('')}</tbody></table></div></section>` : `<div class="card">${empty('layers', 'Henüz proje grubu yok', 'Üyeler proje oluşturdukça burada görünür.')}</div>`}`;
    }
    return `<div class="pad-x">${sub}</div>${body}`;
  }
  // Site yöneticilerinin ortak yapılacaklar listesi: fotoğraflı işler; işaretlenen iş "Tamamlananlar"a geçer
  function siteTasks() {
    const all = (state.tasks || []).slice().sort((a, b) => b.ts - a.ts), open = all.filter((x) => !x.done), done = all.filter((x) => x.done).sort((a, b) => b.doneAt - a.doneAt);
    const who = (id) => esc(id === state.me ? 'Sen' : (U(id) || {}).name || 'Yönetici');
    const row = (x) => `<div class="list-item app-item task-item${x.done ? ' is-done' : ''}"><button type="button" class="task-check" data-action="task-toggle" data-id="${esc(x.id)}" role="checkbox" aria-checked="${x.done}" aria-label="${esc(x.title)}: ${x.done ? 'yeniden aç' : 'tamamlandı olarak işaretle'}">${icon('check', 'ico-sm')}</button>
      <div class="grow stack" style="gap:6px;min-width:0"><b class="task-title">${esc(x.title)}</b>${x.note ? `<p class="small task-note">${esc(x.note)}</p>` : ''}${x.photos.length ? `<div class="task-photos">${x.photos.map((f, i) => (f.src ? `<button type="button" class="task-photo" data-action="task-photo" data-id="${esc(x.id)}" data-i="${i}" aria-label="Fotoğrafı büyüt"><img src="${esc(f.src)}" alt="${esc(x.title)} fotoğrafı ${i + 1}" loading="lazy"></button>` : '')).join('')}</div>` : ''}<span class="xs muted">${who(x.by)} ekledi · ${timeAgo(x.ts)}${x.done ? ` · ${who(x.doneBy)} tamamladı · ${timeAgo(x.doneAt)}` : ''}</span></div>
      ${K.can('task') ? `<div class="btn-row"><button class="btn btn-sm btn-ghost" data-action="task-edit" data-id="${esc(x.id)}" aria-label="${esc(x.title)} işini düzenle">${icon('edit', 'ico-sm')}</button><button class="btn btn-sm btn-ghost" data-action="adm-del" data-id="${esc(x.id)}" aria-label="${esc(x.title)} işini sil">${icon('trash', 'ico-sm')}</button></div>` : ''}</div>`;
    return `<section class="card"><div class="card-head"><div><h2>Yapılacaklar <span class="muted small">(${open.length})</span></h2><span class="small muted">Site yöneticileri ve yetkililer görür. Bitince kutucuğu işaretle.</span></div><button class="btn btn-primary" data-action="task-new">${icon('plus', 'ico-sm')}İş ekle</button></div>
        <div class="list" style="margin-top:6px">${open.map(row).join('') || '<div class="list-item muted">Açık iş yok.</div>'}</div></section>
      ${done.length ? `<section class="card"><div class="card-head"><h2>Tamamlananlar <span class="muted small">(${done.length})</span></h2></div><div class="list" style="margin-top:6px">${done.map(row).join('')}</div></section>` : ''}`;
  }
  function siteFeedback() {
    const ord = { open: 0, reviewing: 1, resolved: 2 };
    const list = state.feedback.slice().sort((a, b) => ord[a.status] - ord[b.status] || b.ts - a.ts);
    return `<section class="card"><div class="list">${list.map((f) => fbItem(f, true)).join('') || '<div class="list-item muted">Henüz geri bildirim yok.</div>'}</div></section>`;
  }
  // Sponsor aktifliği (sunucu: Admin.Sponsors). Durum, sponsorun kendi yaptığı son işe göredir; girişi tek başına sayılmaz.
  function sponsorStats(pages, data) {
    const by = new Map(((data && data.sponsors) || []).map((x) => ['i' + x.id, x])), month = Date.now() - 30 * 86400000;
    const sum = (f) => [...by.values()].reduce((t, x) => t + f(x), 0);
    const status = (p, x) => p.closed ? ['pink', 'Kapalı'] : !x ? null : x.last > month ? ['green', 'Aktif'] : !x.login ? ['amber', 'Hiç giriş yapmadı'] : ['', x.last ? 'Sessiz' : 'Henüz bir şey yapmadı'];
    const cell = (v, ...sub) => `<td><b class="small">${v}</b>${sub.filter(Boolean).map((t) => `<span class="xs muted" style="display:block;white-space:nowrap">${t}</span>`).join('')}</td>`;
    const rows = pages.slice().sort((a, b) => !!a.closed - !!b.closed || ((by.get(b.id) || {}).last || 0) - ((by.get(a.id) || {}).last || 0));
    const note = data ? 'Son 30 günde bir şey paylaşan ya da bağış yapan “Aktif” görünür' : UI.adm.error ? esc(UI.adm.error) : 'Aktiflik bilgileri yükleniyor…';
    return `${data && pages.length ? `<div class="stat-grid">${statCard('Sponsor', num(pages.length))}${statCard('Aktif', num(pages.filter((p) => !p.closed && (by.get(p.id) || {}).last > month).length), 'son 30 gün')}${statCard('Onaylanan bağış', num(sum((x) => x.pledges)), num(sum((x) => x.amount)) + ' adet')}${statCard('Gönderi', num(sum((x) => x.posts30)), 'son 30 gün')}</div>` : ''}
      <section class="card"><div class="card-head" style="flex-wrap:wrap;gap:8px"><div><h2>Sponsor aktifliği <span class="muted small">(${pages.length})</span></h2>${pages.length ? `<span class="small muted">${note}</span>` : ''}</div></div>
      ${rows.length ? `<div class="table-wrap"><table style="min-width:900px"><thead><tr><th>Sponsor</th><th>Durum</th><th>Bağış</th><th>Gönderi</th><th>İlan</th><th>Reklam</th><th>Son işlem</th><th>Son giriş</th><th aria-label="İşlemler"></th></tr></thead><tbody>${rows.map((p) => {
        const x = by.get(p.id), st = status(p, x), ago = (ts) => (ts ? timeAgo(ts) : '—');
        return `<tr><td style="min-width:190px"><a class="row comm-cell" href="#/sayfa/${p.id}">${avatar({ ...p, kind: 'page' }, 'sm')}<span><b>${esc(p.name)}</b><span class="xs muted" style="display:block">${esc(p.category)} · ${num(p.followers)} takipçi</span></span></a></td><td>${st ? `<span class="badge ${st[0]}">${st[1]}</span>` : '—'}</td>${x
          ? cell(num(x.pledges), x.pledges && `${num(x.amount)} adet · ${num(x.communities)} topluluk`, x.pledgesPending && num(x.pledgesPending) + ' bekliyor') + cell(num(x.posts), x.posts ? num(x.posts30) + ' son 30 gün' : '') + cell(num(x.listings), x.listings ? num(x.listingsOpen) + ' açık' : '') + cell(num(x.ads), x.ads && num(x.adsLive) + ' yayında', x.ads && `${num(x.views)} gösterim · ${num(x.clicks)} tıklama`) + `<td class="small" style="white-space:nowrap">${ago(x.last)}</td><td class="small" style="white-space:nowrap">${ago(x.login)}</td>`
          : '<td>—</td>'.repeat(6)}<td><button class="btn btn-sm" data-action="page-toggle" data-id="${p.id}">${p.closed ? 'Yeniden aç' : 'Kapat'}</button> ${admBtns(p.id, 'e', 'Sayfayı')}</td></tr>`;
      }).join('')}</tbody></table></div>` : '<div class="list"><div class="list-item muted">Henüz sponsor yok.</div></div>'}</section>`;
  }
  function siteSponsors() {
    const pages = Object.values(state.pages).filter((p) => p.srv).sort((a, b) => !!a.closed - !!b.closed || a.name.localeCompare(b.name, 'tr'));
    return `<section class="card card-pad stack"><div><h2 style="font-size:16px">Sponsor hesabı aç</h2><p class="small muted" style="margin:0">Sponsora davet e-postası gider; kendi şifresini belirleyip sayfasını yönetir.</p></div>
        <form class="stack" data-form="sponsor-add" novalidate><div class="form-grid"><div class="field"><label for="sa-name">Sponsor adı *</label><input class="input" id="sa-name" name="name" maxlength="40" required autocomplete="off"></div><div class="field"><label for="sa-cat">Kategori</label><input class="input" id="sa-cat" name="category" maxlength="40" placeholder="Ör. Kafe & mekân" autocomplete="off"></div><div class="field full"><label for="sa-email">E-posta *</label><input class="input" type="email" id="sa-email" name="email" maxlength="254" required autocomplete="off" spellcheck="false"></div></div><div><button class="btn btn-primary">${icon('plus', 'ico-sm')}Hesap aç</button></div></form></section>
      ${sponsorStats(pages, UI.adm.sponsors)}
      <h2 style="font-size:18px;margin:8px 0 0">Bağış tablosu</h2>
      ${donationTable()}`;
  }
  function siteAds() {
    const ads = (state.ads || []).slice().sort((a, b) => ({ review: 0, live: 1 }[a.status] ?? 2) - ({ review: 0, live: 1 }[b.status] ?? 2) || b.ts - a.ts).filter((a) => a.status !== 'draft');
    const promos = (state.promos || []).slice().sort((a, b) => (a.status === 'review' ? 0 : 1) - (b.status === 'review' ? 0 : 1) || b.ts - a.ts);
    const target = (x) => x.kind === 'event' ? (E(x.target) ? `<a class="link" href="#/etkinlik/${x.target}">${esc(E(x.target).title)}</a> <span class="badge">Etkinlik</span>` : '<span class="muted">Silinmiş etkinlik</span>') : ((state.listings || []).find((l) => l.id === x.target) ? `<a class="link" href="#/ilanlar">${esc(state.listings.find((l) => l.id === x.target).title)}</a> <span class="badge">İlan</span>` : '<span class="muted">Silinmiş ilan</span>');
    const owner = (x) => x.kind === 'event' ? esc(C(x.community)?.name || '') : esc(P(x.page)?.name || '');
    const PST = { review: ['amber', 'Onay bekliyor'], live: ['green', 'Yayında'], rejected: ['pink', 'Reddedildi'], ended: ['', 'Süresi doldu'] };
    return `<p class="callout pad-x">${icon('megaphone')}<span>Sponsorların onaya gönderdiği reklamlar ve öne çıkarma talepleri. Onayladığın reklam ana sayfada gönderilerin arasında “Sponsorlu” olarak görünür.${LIVE ? ' Süre onayla başlar.' : ' <b>Ödeme</b> sunucu ve ödeme altyapısı kurulunca bağlanacak; şimdilik paket ve tutar kayda geçer.'}</span></p>
      <section class="card"><div class="card-head"><h2>Reklamlar</h2></div><div class="list" style="margin-top:6px">${ads.length ? ads.map((a) => { const [cls, lbl] = AD_ST[a.status] || ['', a.status]; return `<div class="list-item app-item">${avatar({ ...(P(a.page) || { name: '?', hue: 0 }), kind: 'page' }, 'md')}<div class="grow stack" style="gap:6px;min-width:0"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${esc(a.title)}</b><span class="badge ${cls}">${lbl}</span><span class="xs muted">${esc(P(a.page)?.name || '')} · ${timeAgo(a.ts)}</span></div><span class="small muted">${esc(a.text)}</span><span class="xs muted">${LIVE ? a.days + ' gün · ' : ''}${esc(a.url)}${a.status === 'live' ? ` · ${num(a.views || 0)} gösterim · ${num(a.clicks || 0)} tıklama` : ''}</span></div><div class="btn-row"><button class="btn btn-sm btn-ghost" data-action="ad-preview" data-id="${esc(a.id)}">${icon('eye', 'ico-sm')}Önizle</button>${a.status === 'review' ? `<button class="btn btn-sm btn-primary" data-action="ad-decide" data-id="${esc(a.id)}" data-ok="1">${icon('check', 'ico-sm')}Onayla</button><button class="btn btn-sm" data-action="ad-decide" data-id="${esc(a.id)}">Reddet</button>` : a.status === 'live' ? `<button class="btn btn-sm" data-action="ad-decide" data-id="${esc(a.id)}">Yayından kaldır</button>` : ''}${admBtns(a.id, 'ed', 'Reklamı')}</div></div>`; }).join('') : '<div class="list-item muted">Onaya gönderilmiş reklam yok.</div>'}</div></section>
      <section class="card"><div class="card-head"><h2>Öne çıkarma talepleri</h2></div><div class="list" style="margin-top:6px">${promos.length ? promos.map((x) => { const st = x.status === 'live' && x.until <= Date.now() ? 'ended' : x.status; const [cls, lbl] = PST[st] || ['', st]; return `<div class="list-item app-item"><span class="av av-md sq promo-ic">${icon('sparkle')}</span><div class="grow stack" style="gap:6px;min-width:0"><div class="row" style="gap:8px;flex-wrap:wrap">${target(x)}<span class="badge ${cls}">${lbl}</span></div><span class="small muted">${owner(x)} · ${x.days} gün · ${LIVE ? '' : `₺${num(x.price)} · `}${timeAgo(x.ts)}${st === 'live' ? ` · ${fmt.short(x.until)} tarihine kadar` : ''}</span></div>${x.status === 'review' ? `<div class="btn-row"><button class="btn btn-sm btn-primary" data-action="promo-decide" data-id="${esc(x.id)}" data-ok="1">${icon('check', 'ico-sm')}Onayla</button><button class="btn btn-sm" data-action="promo-decide" data-id="${esc(x.id)}">Reddet</button></div>` : admBtns(x.id, 'd', 'Öne çıkarmayı')}</div>`; }).join('') : '<div class="list-item muted">Öne çıkarma talebi yok.</div>'}</div></section>`;
  }
  function siteReports() {
    const ord = { Yüksek: 0, Orta: 1, Düşük: 2 };
    const reps = state.reports.slice().sort((a, b) => (a.status === 'Bekliyor' ? 0 : 1) - (b.status === 'Bekliyor' ? 0 : 1) || ord[a.priority] - ord[b.priority] || b.ts - a.ts);
    const pc = { Yüksek: 'pink', Orta: 'amber', Düşük: '' };
    return `<p class="callout pad-x">${icon('flag')}<span>Üyelerin şikâyetleri hem ilgili topluluğun liderine (Yönetim › Moderasyon) hem sana düşer. Ekran görüntüsüne dokununca büyür.${LIVE ? ' “Kaldır” dersen şikâyet edilen gönderi ya da mesaj da silinir. Bildirilen mesajı yalnızca site yöneticileri görür; sohbetin geri kalanı gizli kalır.' : ''}</span></p>
      <section class="card"><div class="list">${reps.length ? reps.map((x) => `<div class="list-item" style="align-items:flex-start"><span class="av av-md sq" style="background:var(--surface-3);color:var(--text)">${icon('alert')}</span><div class="grow stack" style="gap:4px;min-width:0"><div class="row" style="gap:6px;flex-wrap:wrap"><b>${esc(x.target)}</b><span class="badge ${pc[x.priority] || ''}">${esc(x.priority)} öncelik</span><span class="badge">${esc(x.reason)}</span>${x.status !== 'Bekliyor' ? `<span class="badge green">${esc(x.status)}</span>` : ''}</div><span class="small" style="color:var(--text-2)">${esc(x.preview)}</span>${reportExtra(x)}<span class="xs muted">Bildiren: ${esc(U(x.reporter)?.name || '—')} · ${esc(C(x.community)?.name || 'Topluluk yok')} · ${timeAgo(x.ts)}</span></div>${x.status === 'Bekliyor' ? `<div class="btn-row"><button class="btn btn-sm" data-action="mod-act" data-id="${x.id}" data-do="Uyarı verildi">Uyar</button><button class="btn btn-sm btn-danger" data-action="mod-act" data-id="${x.id}" data-do="Kaldırıldı">Kaldır</button><button class="btn btn-sm btn-ghost" data-action="mod-act" data-id="${x.id}" data-do="Reddedildi">Reddet</button></div>` : admBtns(x.id, 'd', 'Şikâyeti')}</div>`).join('') : '<div class="list-item muted">Şikâyet yok.</div>'}</div></section>`;
  }
  function sitePagesEdit() {
    const sp = state.sitePages || {};
    return `<p class="callout pad-x">${icon('file')}<span>Hakkımızda, Takımımız ve Vizyonumuz sayfalarının içeriği. Kaydettiğinde herkese açık sayfalar güncellenir: <a class="link" href="#/hakkimizda">sayfayı gör</a>.</span></p>
      <section class="card card-pad stack"><form class="stack" data-form="site-pages" novalidate>
        <div class="field"><label for="sp-about">Hakkımızda</label><textarea class="textarea" id="sp-about" name="about" maxlength="1500" style="min-height:110px">${esc(sp.about || '')}</textarea></div>
        <div class="field"><label for="sp-vision">Vizyonumuz</label><textarea class="textarea" id="sp-vision" name="vision" maxlength="1000" style="min-height:90px">${esc(sp.vision || '')}</textarea></div>
        <div class="field"><label for="sp-values">Değerlerimiz <span class="muted">(her satıra bir tane)</span></label><textarea class="textarea" id="sp-values" name="values" maxlength="1000" style="min-height:90px">${esc((sp.values || []).join('\n'))}</textarea></div>
        <div class="field"><label for="sp-domain">Alan adı</label><input class="input" id="sp-domain" name="domain" maxlength="60" value="${esc(sp.domain || '')}" placeholder="ornek.net" spellcheck="false"></div>
        <div><button class="btn btn-primary">${icon('check', 'ico-sm')}Kaydet</button></div></form></section>
      <section class="card card-pad stack"><h2 style="font-size:16px">Takımımız</h2>
        <div class="list">${(sp.team || []).map((m, i) => `<div class="list-item">${avatar({ name: m.name, hue: i % 6, kind: 'user' }, 'md')}<span class="grow"><b>${esc(m.name)}</b><span>${esc(m.role)}${m.bio ? ' · ' + esc(m.bio) : ''}</span></span><button class="btn btn-sm btn-ghost" data-action="team-del" data-i="${i}" aria-label="${esc(m.name)} kaydını kaldır">${icon('trash', 'ico-sm')}</button></div>`).join('') || '<div class="list-item muted">Henüz ekip üyesi eklenmedi.</div>'}</div>
        <form class="stack" data-form="team-add" novalidate><div class="form-grid"><div class="field"><label for="tm-name">Ad soyad</label><input class="input" id="tm-name" name="name" maxlength="60" required></div><div class="field"><label for="tm-role">Görev</label><input class="input" id="tm-role" name="role" maxlength="60" required placeholder="Ör. Kurucu ortak · Yazılım"></div><div class="field full"><label for="tm-bio">Kısa tanıtım <span class="muted">(isteğe bağlı)</span></label><input class="input" id="tm-bio" name="bio" maxlength="140"></div></div><div><button class="btn">${icon('plus', 'ico-sm')}Ekip üyesi ekle</button></div></form></section>`;
  }

  /* ---------- projeler (madde 10) ---------- */
  V.projeler = (r) => {
    const tab = r.q.get('tab') === 'benim' ? 'benim' : 'tumu';
    let list = (state.projects || []).slice().sort((a, b) => b.ts - a.ts);
    if (tab === 'benim') list = list.filter((x) => x.members.includes(state.me) || (x.requests || []).includes(state.me));
    return {
      title: 'Projeler',
      html: `<div class="page-head"><div><h1>Projeler</h1><p>Proje oluşturduğunda otomatik bir <b>proje grubu</b> açılır ve sen <b>proje lideri</b> olursun. Katılmak isteyenleri sen onaylarsın.</p></div><button class="btn btn-primary" data-action="project-new">${icon('plus')}Proje oluştur</button></div>
        <section class="card" style="overflow:hidden">${tabs([['tumu', 'Tüm projeler'], ['benim', 'Projelerim']], tab, '#/projeler')}</section>
        ${list.length ? `<div class="grid-cards">${list.map(projectCard).join('')}</div>` : `<div class="card">${empty('layers', tab === 'benim' ? 'Henüz bir projede değilsin' : 'Henüz proje yok', 'Bir proje oluştur ya da açık projelere katılma isteği gönder.', `<button class="btn btn-primary" data-action="project-new">Proje oluştur</button>`)}</div>`}`
    };
  };
  function projectState(x) { return x.members.includes(state.me) ? (x.owner === state.me ? 'lead' : 'member') : (x.requests || []).includes(state.me) ? 'req' : 'none'; }
  function projectCard(x) {
    const lead = U(x.owner) || { name: '—', hue: 0 };
    const st = projectState(x);
    return `<article class="card card-pad stack project-card"><div class="row" style="gap:10px"><span class="av av-md sq tpl-ic">${icon('layers')}</span><div class="grow" style="min-width:0"><h3 style="font-size:16px"><a href="#/proje/${x.id}">${esc(x.title)}</a></h3><span class="xs muted">${x.community && C(x.community) ? esc(C(x.community).name) + ' · ' : ''}${timeAgo(x.ts)}</span></div></div>
      <p class="small muted" style="margin:0">${esc(x.desc)}</p>
      <div class="row" style="gap:8px">${avatar({ ...lead, kind: 'user' }, 'xs')}<span class="small"><b>${esc(lead.name)}</b> · proje lideri</span></div>
      <div class="row-between" style="flex-wrap:wrap;gap:8px"><div class="row" style="gap:6px"><div class="av-stack">${x.members.slice(0, 5).map((id) => U(id)).filter(Boolean).map((u) => avatar({ ...u, kind: 'user' }, 'xs')).join('')}</div><span class="xs muted">${x.members.length} üye</span></div>${projectAction(x, st, true)}</div></article>`;
  }
  function projectAction(x, st, small) {
    const sz = small ? ' btn-sm' : '';
    if (st === 'lead' || st === 'member') return `<a class="btn${sz}" href="#/mesajlar/${esc(x.conv)}" data-action="project-chat" data-id="${x.id}">${icon('message', 'ico-sm')}Proje grubu</a>`;
    if (st === 'req') return `<button class="btn${sz}" data-action="project-join" data-id="${x.id}">İstek gönderildi · geri çek</button>`;
    return `<button class="btn${sz} btn-primary" data-action="project-join" data-id="${x.id}">${icon('userPlus', 'ico-sm')}Katılmak istiyorum</button>`;
  }
  V.proje = (r) => {
    const x = (state.projects || []).find((y) => y.id === r.id);
    if (!x) return V.notfound();
    const st = projectState(x);
    const lead = st === 'lead';
    const members = x.members.map(U).filter(Boolean);
    const reqs = (x.requests || []).map(U).filter(Boolean);
    return {
      title: x.title,
      html: `<div class="row pad-x"><a class="btn btn-sm btn-ghost" href="#/projeler">${icon('chevronLeft', 'ico-sm')}Projeler</a></div>
        <section class="card card-pad stack"><div class="row" style="gap:12px"><span class="av av-lg sq tpl-ic">${icon('layers')}</span><div class="grow" style="min-width:0"><h1 style="font-size:clamp(20px,3vw,26px)">${esc(x.title)}</h1><span class="small muted">${x.community && C(x.community) ? `<a href="#/topluluk/${x.community}">${esc(C(x.community).name)}</a> · ` : ''}${fmt.short(x.ts)} tarihinde açıldı · ${members.length} üye</span></div></div>
          <p>${esc(x.desc)}</p>
          <div class="row" style="gap:8px;flex-wrap:wrap">${projectAction(x, st)}${lead ? `<button class="btn btn-ghost" data-action="project-del" data-id="${x.id}">${icon('trash', 'ico-sm')}Projeyi kapat</button>` : st === 'member' ? `<button class="btn btn-ghost" data-action="project-leave" data-id="${x.id}">Projeden ayrıl</button>` : ''}${admBtns(x.id, lead ? 'e' : 'ed', 'Projeyi')}</div></section>
        ${lead && reqs.length ? `<section class="card"><div class="card-head"><h2>Katılma istekleri <span class="muted small">(${reqs.length})</span></h2><span class="small muted">Proje lideri olarak sen onaylarsın</span></div><div class="list" style="margin-top:6px">${reqs.map((u) => `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<a class="grow" href="#/kisi/${u.id}"><b>${esc(u.name)}</b><span>${esc(u.dept || u.city || '')}</span></a><div class="btn-row"><button class="btn btn-sm btn-primary" data-action="project-req" data-id="${x.id}" data-user="${u.id}" data-ok="1">${icon('check', 'ico-sm')}Onayla</button><button class="btn btn-sm" data-action="project-req" data-id="${x.id}" data-user="${u.id}">Reddet</button></div></div>`).join('')}</div></section>` : ''}
        <section class="card"><div class="card-head"><h2>Proje ekibi</h2></div><div class="list" style="margin-top:6px">${members.map((u) => `<div class="list-item">${avatar({ ...u, kind: 'user' }, 'md')}<a class="grow" href="${u.id === state.me ? '#/profil' : '#/kisi/' + u.id}"><b>${esc(u.name)}${u.id === state.me ? ' (sen)' : ''}</b><span>${esc(u.dept || u.city || '')}</span></a><div class="btn-row">${u.id === x.owner ? `<span class="badge amber">${icon('crown', 'ico-sm')}Proje lideri</span>` : lead ? `<button class="btn btn-sm btn-ghost" data-action="project-kick" data-id="${x.id}" data-user="${u.id}">Çıkar</button>` : '<span class="badge">Üye</span>'}</div></div>`).join('')}</div></section>`
    };
  };

  /* ---------- eğitimler (madde 11) ---------- */
  const TR_ST = { pending: ['amber', 'Eğitmen onayı bekliyor'], published: ['green', 'Yayında'], declined: ['pink', 'Eğitmen reddetti'] };
  V.egitimler = (r) => {
    const all = (state.trainings || []).filter((t) => C(t.community) || t.community === '');
    const mineToApprove = all.filter((t) => t.status === 'pending' && K.isInstructor(t));
    const myCreated = all.filter((t) => t.createdBy === state.me || K.roleCan(t.community, 'learn'));
    const T2 = [['yayinda', 'Yayındaki eğitimler'], ['kayitlarim', 'Kayıtlarım'], ...(K.isAcademic() || K.isBrand() ? [['onay', `Onayımı bekleyenler${mineToApprove.length ? ` (${mineToApprove.length})` : ''}`]] : []), ...(K.canCreateTraining() ? [['acilan', 'Açtığım eğitimler']] : [])];
    let tab = r.q.get('tab') || (mineToApprove.length ? 'onay' : 'yayinda'); if (!T2.some(([k]) => k === tab)) tab = 'yayinda';
    const now = Date.now();
    let list = tab === 'onay' ? mineToApprove : tab === 'acilan' ? myCreated : tab === 'kayitlarim' ? all.filter((t) => (t.enrolled || []).includes(state.me)) : all.filter((t) => t.status === 'published');
    list = list.slice().sort((a, b) => (a.start < now) - (b.start < now) || a.start - b.start);
    return {
      title: 'Eğitimler',
      html: `<div class="page-head"><div><h1>Eğitimler</h1><p>Hocaların ve şirketlerin verdiği eğitimler. Bir eğitim, <b>eğitimi verenin onayıyla</b> yayınlanır; tamamlayanlar profilinde PDF sertifika alır.</p></div>${K.canCreateTraining() ? `<button class="btn btn-primary" data-action="training-new">${icon('plus')}Eğitim aç</button>` : ''}</div>
        <section class="card" style="overflow:hidden">${tabs(T2, tab, '#/egitimler')}</section>
        ${tab === 'onay' ? `<p class="callout pad-x">${icon('school')}<span>Bu eğitimlerde <b>eğitmen olarak sen</b> gösterildin. Onaylarsan yayınlanır ve kayıt açılır; reddedersen yayınlanmaz.</span></p>` : ''}
        ${list.length ? `<div class="stack">${list.map(trainingCard).join('')}</div>` : `<div class="card">${empty('school', tab === 'onay' ? 'Onayını bekleyen eğitim yok' : tab === 'kayitlarim' ? 'Henüz bir eğitime kayıt olmadın' : 'Eğitim yok', tab === 'yayinda' ? 'Eğitmenin onayladığı eğitimler burada yayınlanır.' : '')}</div>`}`
    };
  };
  function trainingCard(t) {
    const ins = K.instructorOf(t);
    const now = Date.now();
    const past = t.start < now;
    const enrolled = (t.enrolled || []).includes(state.me);
    const full = (t.enrolled || []).length >= (+t.seats || Infinity);
    const [cls, lbl] = TR_ST[t.status] || ['', t.status];
    const insAv = ins ? (ins.kind === 'page' ? avatar({ ...ins.pg, kind: 'page' }, 'sm') : `<span class="av av-sm acad-av" aria-hidden="true">${icon('school', 'ico-sm')}</span>`) : '';
    let act = '';
    if (t.status === 'pending' && K.isInstructor(t)) act = `<button class="btn btn-primary" data-action="training-decide" data-id="${t.id}" data-ok="1">${icon('check', 'ico-sm')}Onayla ve yayınla</button><button class="btn" data-action="training-decide" data-id="${t.id}">Reddet</button>`;
    else if (t.status === 'published' && !past) act = enrolled ? `<button class="btn btn-success" data-action="training-enroll" data-id="${t.id}">${icon('check', 'ico-sm')}Kayıtlısın · iptal et</button>` : full ? '<button class="btn" disabled>Kontenjan dolu</button>' : `<button class="btn btn-primary" data-action="training-enroll" data-id="${t.id}">Kayıt ol</button>`;
    else if (t.status === 'published' && past && enrolled) act = `<a class="btn" href="#/profil?tab=belgeler">${icon('badgeCheck', 'ico-sm')}Sertifikam</a>`;
    const canDel = LIVE && (t.createdBy === state.me || K.roleCan(t.community, 'learn'));
    act += admBtns(t.id, canDel ? 'e' : 'ed', 'Eğitimi');
    if (canDel) act += `<button class="btn btn-ghost" data-action="training-del" data-id="${t.id}">${icon('trash', 'ico-sm')}Sil</button>`;
    return `<article class="card training-card">${dateBlock(t.start)}<div class="grow stack" style="gap:6px;min-width:0">
      <div class="row" style="gap:6px;flex-wrap:wrap"><span class="badge ${cls}">${lbl}</span>${past && t.status === 'published' ? '<span class="badge">Tamamlandı</span>' : ''}${C(t.community) ? `<span class="badge blue">${esc(C(t.community).name)}</span>` : ''}</div>
      <h3 style="font-size:16px">${esc(t.title)}</h3><p class="small muted" style="margin:0">${esc(t.desc)}</p>
      <div class="row" style="gap:8px">${insAv}<span class="small"><b>${esc(ins ? ins.name : 'Eğitmen silinmiş')}</b>${ins ? ` · ${esc(ins.sub)}` : ''}</span></div>
      <div class="meta-line">${icon('clock')}${fmt.full(t.start)} · ${fmt.time(t.start)} · ${t.hours} saat</div>
      <div class="meta-line">${icon('users')}${(t.enrolled || []).length} / ${t.seats || '∞'} kayıt</div>
      ${act ? `<div class="btn-row">${act}</div>` : ''}</div></article>`;
  }

  /* ---------- e-dergi (madde 12) ---------- */
  V.edergi = (r) => {
    const mags = (state.magazines || []).filter((m) => C(m.community)).sort((a, b) => b.ts - a.ts);
    if (r.id) {
      const m = mags.find((x) => x.id === r.id); if (!m) return V.notfound();
      const c = C(m.community);
      const evs = m.events.map(E).filter(Boolean);
      return {
        title: m.title,
        html: `<div class="row pad-x"><a class="btn btn-sm btn-ghost" href="#/edergi">${icon('chevronLeft', 'ico-sm')}E-dergi</a></div>
          <article class="card mag">
            <header class="mag-cover">${media({ scene: c.scene })}<div class="mag-cover-txt"><span class="mag-kicker">${esc(c.name)} · ${esc(m.issue)}</span><h1>${esc(m.title)}</h1><span class="mag-date">${fmt.full(m.ts)}</span></div></header>
            <div class="mag-body">
              <p class="mag-lede">${esc(m.intro)}</p>
              ${evs.map((e) => { const rs = K.ratingStats(e); const quotes = (e.ratings || []).filter((x) => (x.text || '').trim()).slice(0, 3); return `<section class="mag-art"><span class="mag-kicker">${esc(e.category)} · ${fmt.full(e.start)}</span><h2><a href="#/etkinlik/${e.id}">${esc(e.title)}</a></h2><p class="mag-meta">${icon('pin', 'ico-sm')}${esc(e.location)} · ${icon('users', 'ico-sm')}${num(e.going)} katılımcı${rs.n ? ` · ${icon('star', 'ico-sm')}${star1(rs.avg)} / 5 (${rs.n} değerlendirme)` : ''}</p><div class="mag-fig">${media(e.cover && K.safePhoto(e.cover) ? { src: e.cover, alt: e.title } : { scene: e.scene })}</div><p>${esc(e.desc)}</p>${quotes.length ? `<div class="mag-quotes">${quotes.map((q) => `<blockquote>“${esc(q.text)}”<cite>— ${esc(U(q.user)?.name || 'Katılımcı')}</cite></blockquote>`).join('')}</div>` : ''}${socialLinks(e, true)}</section>`; }).join('')}
              <footer class="mag-foot small muted">${esc(c.name)} e-dergisi · Hazırlayan: ${esc(U(m.by)?.name || c.name)}</footer>
            </div>
          </article>
          <div class="row pad-x" style="justify-content:flex-end;gap:8px">${admBtns(m.id, K.roleCan(m.community, 'learn') ? 'e' : 'ed', 'Sayıyı')}${LIVE && K.roleCan(m.community, 'learn') ? `<button class="btn btn-ghost" data-action="mag-del" data-id="${m.id}">${icon('trash', 'ico-sm')}Sil</button>` : ''}<button class="btn" data-action="mag-print">${icon('download', 'ico-sm')}Yazdır / PDF olarak kaydet</button></div>`
      };
    }
    return {
      title: 'E-dergi',
      html: `<div class="page-head"><div><h1>E-dergi</h1><p>Toplulukların etkinliklerinden hazırladığı dijital dergi sayıları: izlenimler, puanlar, katılımcı yorumları ve sosyal medya paylaşımları.</p></div>${K.commsFor('learn').length ? `<button class="btn btn-primary" data-action="mag-new">${icon('plus')}Yeni sayı hazırla</button>` : ''}</div>
        ${mags.length ? `<div class="grid-cards">${mags.map((m) => { const c = C(m.community); return `<a class="card mag-card" href="#/edergi/${m.id}">${media({ scene: c.scene })}<div class="card-pad stack" style="gap:4px"><span class="xs muted">${esc(c.name)} · ${esc(m.issue)}</span><b>${esc(m.title)}</b><span class="small muted">${m.events.length} etkinlik · ${fmt.short(m.ts)}</span></div></a>`; }).join('')}</div>` : `<div class="card">${empty('file', 'Henüz e-dergi yok', 'Topluluk yöneticileri geçmiş etkinliklerinden bir sayı hazırlayabilir.')}</div>`}`
    };
  };

  /* ---------- kurumsal sayfalar: Hakkımızda / Takımımız / Vizyonumuz (madde 12) ---------- */
  V.hakkimizda = (r) => {
    const sp = state.sitePages || {};
    const tab = ['hakkimizda', 'takim', 'vizyon'].includes(r.q.get('tab')) ? r.q.get('tab') : 'hakkimizda';
    const team = sp.team || [];
    const body = tab === 'takim'
      ? (team.length ? `<div class="grid-cards">${team.map((m, i) => `<article class="card card-pad stack" style="justify-items:center;text-align:center">${avatar({ name: m.name, hue: i % 6, kind: 'user' }, 'xl')}<div><b>${esc(m.name)}</b><p class="small muted" style="margin:2px 0 0">${esc(m.role)}</p></div>${m.bio ? `<p class="small">${esc(m.bio)}</p>` : ''}</article>`).join('')}</div>` : `<div class="card">${empty('users', 'Ekip tanıtımı hazırlanıyor', 'Ekip üyeleri site yönetimi tarafından eklenecek.')}</div>`)
      : tab === 'vizyon'
        ? `<section class="card card-pad stack about-sec"><h2>Vizyonumuz</h2><p class="about-lede">${esc(sp.vision || '')}</p>${(sp.values || []).length ? `<h3 style="font-size:15px">Değerlerimiz</h3><ul class="about-values">${sp.values.map((v) => `<li>${icon('check', 'ico-sm')}<span>${esc(v)}</span></li>`).join('')}</ul>` : ''}</section>`
        : `<section class="card card-pad stack about-sec"><h2>Hakkımızda</h2><p class="about-lede">${esc(sp.about || '')}</p><div class="stat-grid"><div class="card stat"><div class="label">Topluluk</div><div class="value">${Object.keys(state.communities).length}</div></div><div class="card stat"><div class="label">Etkinlik</div><div class="value">${state.events.length}</div></div><div class="card stat"><div class="label">Sponsor</div><div class="value">${openPages().length}</div></div></div>${sp.domain ? `<p class="small muted">${icon('globe', 'ico-sm')} ${esc(sp.domain)}</p>` : ''}</section>`;
    return {
      title: { takim: 'Takımımız', vizyon: 'Vizyonumuz' }[tab] || 'Hakkımızda',
      html: `<div class="page-head"><div><h1>Ustaworld</h1><p>Toplulukları, öğrencileri, akademisyenleri ve sponsorları buluşturan platform.</p></div></div>
        <section class="card" style="overflow:hidden">${tabs([['hakkimizda', 'Hakkımızda'], ['takim', 'Takımımız'], ['vizyon', 'Vizyonumuz']], tab, '#/hakkimizda')}</section>${body}`
    };
  };

  /* ---------- geri bildirim: herkese açık (madde 13) ---------- */
  V.geribildirim = () => {
    const mine = (state.feedback || []).filter((f) => f.from === state.me).sort((a, b) => b.ts - a.ts);
    const comms = Object.values(state.communities).filter((c) => c.joined || K.MANAGED.includes(c.id));
    return {
      title: 'Geri bildirim',
      html: `<div class="page-head"><div><h1>Geri bildirim</h1><p>Öneri, hata ya da şikâyetini sitenin yöneticilerine ilet. Yanıt gelince bildirim alırsın.</p></div></div>
        <section class="card card-pad stack"><form class="stack" data-form="feedback-send"><div class="form-grid">
          <div class="field"><label for="fb-cat">Tür</label><select class="select" id="fb-cat" name="cat">${FB_CATS.map((c) => `<option>${c}</option>`).join('')}</select></div>
          <div class="field"><label for="fb-comm">Topluluk</label><select class="select" id="fb-comm" name="comm"><option value="">Genel (topluluktan bağımsız)</option>${comms.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
          <div class="field full"><label for="fb-subj">Başlık *</label><input class="input" id="fb-subj" name="subject" maxlength="80" required placeholder="Örn. Etkinlik takviminde filtre"></div>
          <div class="field full"><label for="fb-text">Mesajın *</label><textarea class="textarea" id="fb-text" name="text" maxlength="1500" required style="min-height:120px" placeholder="Ne oldu, ne öneriyorsun?"></textarea></div>
        </div><div class="row" style="justify-content:flex-end"><button class="btn btn-primary">${icon('send', 'ico-sm')}Gönder</button></div></form></section>
        <section class="card"><div class="card-head"><h2>Gönderdiklerin <span class="muted small">(${mine.length})</span></h2></div><div class="list" style="margin-top:6px">${mine.map((f) => fbItem(f)).join('') || '<div class="list-item muted">Henüz geri bildirim göndermedin.</div>'}</div></section>`
    };
  };

  /* ---------- SSS ---------- */
  // SSS artık tanıtım sayfasında; eski #/sss bağlantısı oradaki bölüme götürür
  V.sss = () => {
    const faq = `<div class="card faq">${FAQS.map(([q, a], i) => `<details ${i === 0 ? 'open' : ''}><summary>${q}${icon('chevronDown')}</summary><div class="answer">${a}</div></details>`).join('')}</div>`;
    if (!window.Auth.isAuthed()) return { title: 'Sık sorulan sorular', layout: 'bare', html: authShell(`<div class="stack" style="gap:6px"><h1>Sık sorulan sorular</h1><p class="muted"><a class="link" href="#/giris">Giriş ekranına dön</a></p></div>${faq}`, authSideDefault()) };
    return { title: 'Sık sorulan sorular', html: `<div class="page-head"><div><h1>Sık sorulan sorular</h1><p>Ustaworld hakkında merak edilenler.</p></div></div>${faq}` };
  };

  /* ---------- KVKK aydınlatma metni ----------
     Sunucunun gerçekten sakladığı verilerle birebir tutulmalı (server/App_Code/Schema.cs). */
  const PRIVACY = [
    ['Veri sorumlusu', 'Bu site, Ustaworld proje ekibi tarafından işletilen bir test yayınıdır. Veri sorumlusunun açık adı ve iletişim adresi resmî yayından önce bu bölüme eklenecektir.'],
    ['Hangi verileri saklıyoruz', '<ul><li><b>Hesap:</b> ad soyad, kullanıcı adı, üniversite e-postası, öğrenci numarası (öğrenci e-postasından alınır), şehir, okul / bölüm, yazdıysan telefon, mezuniyet yılı ve tanıtım notu.</li><li><b>Güvenlik:</b> şifrenin geri çevrilemeyen özeti, oturum kaydı, giriş zamanların ve hatalı giriş sayısı.</li><li><b>İçerik:</b> gönderilerin, beğenilerin ve yüklediğin fotoğraflar. Fotoğraflardaki konum ve cihaz bilgisi yüklenmeden önce tarayıcında silinir.</li><li><b>Topluluk:</b> üyeliklerin, başvuruların, görevlerin, etkinlik kayıtların ve kayıt formuna yazdığın yanıtlar.</li><li><b>Mesajlar:</b> kişilerle, topluluk ve proje gruplarında yazdıkların ile gönderdiğin fotoğraf ve PDF’ler. Mesajlar uçtan uca şifreli değildir.</li><li><b>Profil ve bağlantılar:</b> hakkında yazın, profil ve kapak fotoğrafın, eklediğin PDF belgeler, takip ettiklerin, engellediklerin, etiketlerin, seçtiğin ilgi alanları (yalnızca akışını ve Keşfet’i sana göre sıralamak için; başka üyelere gösterilmez, yönetim yalnızca toplam sayıları görür), kaydettiğin ve gizlediğin gönderiler, taslakların ve ayarların.</li><li><b>Diğer işlemler:</b> proje, eğitim ve ilan başvuruların, etkinlik puanların, şikâyet ve geri bildirimlerin ile bildirimlerin. Reklamlarda yalnızca toplam gösterim ve tıklama sayısı tutulur; kimin tıkladığı yazılmaz.</li></ul>'],
    ['Neden işliyoruz', 'Hesabını açmak ve korumak, paylaşımlarını göstermek, topluluk başvurularını ve etkinlik kayıtlarını yürütmek için. Hukuki sebepler: üyelik ilişkisinin kurulması ve yürütülmesi ile hizmetin güvenliğine ilişkin meşru menfaat (KVKK m. 5/2-c ve f). Verilerin reklam amacıyla satılmaz.'],
    ['Kimler görür', '<ul><li>Adın, kullanıcı adın, şehrin, bölümün ve paylaşımların, seçtiğin görünürlüğe göre diğer üyelere görünür.</li><li>Başvurduğun topluluğun lideri, moderatörleri ve danışman akademisyeni başvurunu öğrenci numaranla birlikte görür.</li><li>Etkinlik kayıt yanıtlarını yalnızca etkinliği düzenleyen toplulukların yetkilileri görür.</li><li>Mesajlarını yalnızca o sohbetteki kişiler sitede görür. Sohbetteki biri bir mesajı bildirirse yalnızca o mesaj site yöneticisine gösterilir; sohbetin geri kalanı gösterilmez. Öğrenci numaran, telefonun ve belgelerin Ayarlar’daki profil görünürlüğüne göre açılır; bir ilana başvurursan belgelerini ilan sahibi de görür.</li><li>Şikâyetini, seçtiğin topluluğun yetkilileri adın olmadan, site yöneticisi adınla görür. Geri bildirimlerini site yöneticisi görür.</li><li>Site yöneticisi; üye listesini (ad, kullanıcı adı, e-posta, öğrenci numarası, bölüm, kayıt ve son giriş zamanı), başvuruları ve etkinlik kayıtlarını siteyi yönetmek için görür; paylaşılan içerikleri ve profil bilgilerini düzenleyebilir ya da silebilir. İçerik sahibine bildirim gider.</li></ul>'],
    ['Nerede saklanır', 'Hesap ve içerik verileri barındırma hizmetimizin veritabanında tutulur. Fotoğraflar ve PDF belgeler Cloudflare R2 depolama hizmetinde tutulur; bu hizmetin sunucuları yurt dışında olabilir. Doğrulama ve şifre sıfırlama kodlarını göndermek için e-posta adresin, e-posta gönderim hizmetimize (Brevo; sunucuları yurt dışında olabilir) iletilir. Fotoğraf ve belgeler süreli adreslerle gösterilir; bu adresi eline geçiren biri, süresi dolana kadar (en fazla iki gün) dosyayı açabilir.'],
    ['Ne kadar saklanır', 'Verilerin hesabın açık kaldığı sürece saklanır. Kodla tamamlanmayan kayıt bilgileri, süresi dolduktan sonra silinir. <b>Ayarlar › Hesabım</b> bölümünden hesabını sildiğinde hesap bilgilerin, gönderilerin, mesajların, belgelerin, üyeliklerin ve etkinlik kayıtların veritabanından silinir; fotoğraf ve belgelerinin de depodan silinmesi istenir. Barındırma hizmetinin yedeklerinde bir süre daha kalabilir.'],
    ['Çerezler ve tarayıcı deposu', 'Yalnızca oturumunu açık tutan zorunlu bir çerez kullanılır. Tarayıcında yalnızca görünüm tercihlerin ve kendi profil özetin tutulur. Mesajlar, belgeler ile başkalarına ait gönderi, başvuru ve kayıt bilgileri tarayıcıya kaydedilmez. Reklam ya da izleme çerezi yoktur.'],
    ['Hakların', 'KVKK’nın 11. maddesi uyarınca verilerinin işlenip işlenmediğini öğrenebilir, bilgi isteyebilir, düzeltilmesini ya da silinmesini talep edebilir ve işlemeye itiraz edebilirsin. Profil bilgilerini sitede değiştirebilir, hesabını istediğin an silebilirsin.'],
    ['Kullanım kuralları', '<ul><li>Hesabını kendi adına ve kendi üniversite e-postanla aç.</li><li>Nefret söylemi, taciz, spam ve başkasına ait kişisel bilgi paylaşma.</li><li>Yalnızca paylaşma hakkın olan fotoğraf ve metinleri yükle.</li><li>Kurallara aykırı içerik ve hesaplar kaldırılabilir.</li></ul>']
  ];
  V.gizlilik = () => {
    const body = `<section class="card card-pad stack about-sec">${PRIVACY.map(([h, t]) => `<div><h2 style="font-size:16px">${h}</h2>${t.startsWith('<ul>') ? t : `<p>${t}</p>`}</div>`).join('')}<p class="xs muted">Son güncelleme: 26 Aralık 2026</p></section>`;
    const title = 'Kişisel verilerin korunması';
    if (!window.Auth.isAuthed()) return { title, layout: 'bare', html: authShell(`<div class="stack" style="gap:6px"><h1>${title}</h1><p class="muted">Aydınlatma metni ve kullanım kuralları · <a class="link" href="#/kayit">Kayıt ekranına dön</a></p></div>${body}`, authSideDefault()) };
    return { title, html: `<div class="page-head"><div><h1>${title}</h1><p>Aydınlatma metni ve kullanım kuralları.</p></div></div>${body}` };
  };

  V.notfound = () => ({ title: 'Bulunamadı', html: `<div class="card">${empty('compass', 'Sayfa bulunamadı', 'Aradığın içerik kaldırılmış ya da taşınmış olabilir.', '<a class="btn btn-primary" href="#/akis">Ana sayfaya dön</a>')}</div>` });

  window.Views = { V, UI, tagUrl, cap, postCard, rail, joinButton, needCard, galleryItems, msgBubble, adCard };
})();
