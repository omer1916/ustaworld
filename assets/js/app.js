/* Ustaworld · yönlendirme, kabuk, etkileşimler */
(function () {
  'use strict';
  const K = window.Core;
  const { state, save, $, $$, esc, setHTML, replaceHTML, appendHTML, lower, num, uid, icon, avatar, media, timeAgo, entity, U, C, P, E, N, me } = K;
  const { V, UI, postCard, rail, cap } = window.Views;

  const els = { shell: $('#shell'), main: $('#main'), rail: $('#rail'), sidebar: $('#sidebar'), modal: $('#modal'), story: $('#story'), toasts: $('#toasts') };
  let lastRoute = '';

  /* =============== yardımcılar =============== */
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const [path, qs] = h.split('?');
    const dec = (x) => { try { return decodeURIComponent(x); } catch (e) { return ''; } };
    const parts = path.split('/').filter(Boolean).map(dec);
    // URL'den gelen değerler beyaz listeyle sınırlanır: rota/kimlik/sekme yalnızca harf, rakam, - ve _
    const SAFE = /^[a-z0-9_-]{1,40}$/i;
    const q = new URLSearchParams(qs || '');
    if (q.has('tab') && !SAFE.test(q.get('tab'))) q.delete('tab');
    if (q.has('q')) q.set('q', q.get('q').slice(0, 100));
    const name = SAFE.test(parts[0] || '') ? parts[0] : (parts[0] ? 'notfound' : 'akis');
    const id = parts[1] && SAFE.test(parts[1]) ? parts[1] : (parts[1] ? '__invalid__' : undefined);
    return { name, id, q, path };
  }
  function toast(msg, kind = 'ok') {
    const t = document.createElement('div');
    t.className = 'toast';
    setHTML(t, icon(kind === 'ok' ? 'check' : 'info') + `<span>${esc(msg)}</span>`);
    els.toasts.appendChild(t);
    // Açık pencere (dialog) her şeyin üstündedir; mesaj da üst katmana alınır ki arkasında kalmasın
    const d = [els.story, els.modal].find((x) => x && x.open);
    if (els.toasts.showPopover) { const on = els.toasts.matches(':popover-open'); if (on && d) els.toasts.hidePopover(); if (!on || d) els.toasts.showPopover(); }
    else { (d || document.body).appendChild(els.toasts); }
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 2800);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); } catch (e) { /* izin yoksa sessiz geç */ }
  }
  const embedded = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
  function downloadFile(name, content, type) {
    if (embedded) { toast('Bu paylaşılan önizlemede dosya indirme kapalı; yerel sürümde çalışır.', 'info'); return false; }
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  }
  const unreadNotifs = () => K.myNotifs().filter((n) => !n.read).length;
  const unreadMsgs = () => !K.canMessage() ? 0 : state.conversations.reduce((s, c) => s + (c.unread || 0), 0);
  function notify(type, text, link, extra = {}) {
    state.notifications.unshift({ id: uid('nt'), type, text, ts: Date.now(), read: false, link, ...extra });
  }

  /* =============== kabuk =============== */
  function navItems() {
    return [
      ['akis', '#/akis', 'home', 'Ana sayfa'],
      ['kesfet', '#/kesfet', 'compass', 'Keşfet ve ara'],
      ['topluluklar', '#/topluluklar', 'users', 'Topluluklar'],
      ['etkinlikler', '#/etkinlikler', 'calendar', 'Etkinlikler'],
      ['sponsorlar', '#/sponsorlar', 'gift', 'Sponsorlar & sayfalar'],
      ['ilanlar', '#/ilanlar', 'briefcase', 'İş & staj ilanları'],
      ['projeler', '#/projeler', 'layers', 'Projeler'],
      ['egitimler', '#/egitimler', 'school', 'Eğitimler', (state.trainings || []).filter((t) => t.status === 'pending' && K.isInstructor(t)).length],
      ['edergi', '#/edergi', 'file', 'E-dergi'],
      ['medya', '#/medya', 'image', 'Medya arşivi'],
      ['uyeler', '#/uyeler', 'userPlus', 'Kişiler', state.connections.incoming.length]
    ];
  }
  // Hesap menüsündeki görünüm geçişi (demo: tüm roller; gerçek hesap: yalnızca sahip olunan görünümler)
  function roleSwitch() {
    const roles = K.allowedRoles();
    if (roles.length < 2) return '';
    if (K.siteAdmin()) {   // tek düğme: diğer görünüme geç
      const personal = state.role === 'uye';
      return `<button data-action="set-role" data-role="${personal ? 'akademisyen' : 'uye'}">${icon(personal ? 'shield' : 'user')}${personal ? 'Yönetici paneline geç' : 'Kişisel sayfama geç'}</button>`;
    }
    const head = K.mode === 'account' ? 'Görünümü değiştir' : 'Demo rolü';
    return `<hr><div class="menu-label">${head}</div>
      ${roles.map((k) => `<button role="menuitemradio" aria-checked="${state.role === k}" data-action="set-role" data-role="${k}">${K.mode === 'account' && k === 'uye' ? 'Kişisel hesabım' : k === 'akademisyen' ? 'Akademisyen · topluluk yöneticisi' : K.ROLES[k].label}</button>`).join('')}`;
  }
  function renderShell(r) {
    // Gerçek hesapta sahip olunmayan görünümde kalınmaz (ör. görev geri alındıysa)
    if (K.mode === 'account' && !K.allowedRoles().includes(state.role)) { state.role = K.allowedRoles()[0] || 'uye'; K.sync(); save(); }
    const key = r.name === 'proje' ? 'projeler' : r.name === 'topluluk' ? 'topluluklar' : r.name === 'etkinlik' ? 'etkinlikler' : r.name === 'sayfa' && !(r.id === K.BRAND_PAGE && K.isBrand()) ? 'sponsorlar' : r.name;
    const m = me();
    setHTML(els.sidebar, navItems().map(([k, href, ic, label, count]) => `<a class="nav-link" data-sec="${k}" href="${href}" ${k === key ? 'aria-current="page"' : ''} title="${label}">${icon(ic)}<span>${label}</span>${count ? `<span class="count">${count}</span>` : ''}</a>`).join(''));

    // hesap menüsü (profil fotoğrafı): hesapla ilgili her şey burada
    const pending = state.reports.filter((x) => x.status === 'Bekliyor').length;
    const acc = [];
    if (K.isBrand()) acc.push(['sayfa:kuzey', '#/sayfa/' + K.BRAND_PAGE, 'chart', 'Sayfam & istatistik']);
    const boss = K.siteAdmin() && K.isAcademic();
    if (boss) acc.push(['yonetici', '#/yonetici', 'shield', 'Yönetici paneli', pending + V.pendingAll()]);
    if (K.siteViewer()) acc.push(['yonetici', '#/yonetici', 'shield', 'Yönetici paneli']);
    if (K.isManager() && !K.siteAdmin()) acc.push(['yonetim', '#/yonetim', 'shield', K.manageLabel(), pending]);
    if (!boss && K.isAcademic()) acc.push(['akademisyen', '#/akademisyen', 'school', 'Akademisyen paneli']);
    if (K.isSite()) acc.push(['admin-out', '#/admin', 'lock', 'Yönetici oturumu']);
    if (K.isSite()) acc.push(['site', '#/site', 'shield', 'Site yönetimi', K.readApps().filter((a) => a.status === 'review').length + state.memberRequests.filter((x) => x.stage === 'site').length + state.tagAlerts.filter((a) => a.status === 'open').length + (state.ads || []).filter((a) => a.status === 'review').length + (state.promos || []).filter((x) => x.status === 'review').length]);
    const waiting = V.myRequests().length;
    if (waiting) acc.push(['isteklerim', '#/topluluklar?tab=istekler', 'clock', 'Katılım isteklerim', waiting]);
    acc.push(['geribildirim', '#/geribildirim', 'message', 'Geri bildirim gönder']);
    acc.push(['kaydedilenler', '#/kaydedilenler', 'bookmark', 'Kaydedilenler'], ['ayarlar', '#/ayarlar', 'settings', 'Ayarlar & gizlilik']);
    const accKey = r.name === 'sayfa' && r.id === K.BRAND_PAGE && K.isBrand() ? 'sayfa:kuzey' : r.name;
    setHTML($('#account-btn'), avatar({ ...m, kind: 'user' }, 'sm'));
    $('#account-btn').toggleAttribute('data-active', ['profil', 'kaydedilenler', 'ayarlar', 'yonetim', 'site', 'yonetici', 'akademisyen', 'geribildirim'].includes(accKey) || accKey === 'sayfa:kuzey' || (r.name === 'kisi' && r.id === state.me));
    setHTML($('[data-popover="account"]'), `
      <a class="pop-me" href="#/profil">${avatar({ ...m, kind: 'user' }, 'md')}<span class="grow"><b>${esc(m.name)}</b><span>${K.mode === 'account' ? esc(window.Auth.account()?.email || '') : 'Demo modu · hesapsız'}</span><span>${esc(K.roleLabel(state.role))} · Profilini gör</span></span></a>
      <hr>
      ${acc.map(([k, href, ic, label, count]) => `<a href="${href}" ${k === accKey ? 'aria-current="page"' : ''}>${icon(ic)}<span class="grow">${label}</span>${count ? `<span class="count">${count}</span>` : ''}</a>`).join('')}
      <button data-action="toggle-theme">${icon(state.theme === 'dark' ? 'sun' : 'moon')}${state.theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}</button>
      ${roleSwitch()}
      <hr>
      <a href="#/sss">${icon('info')}Sık sorulan sorular</a>
      <a href="#/gizlilik">${icon('lock')}Aydınlatma metni</a>
      ${K.mode === 'account' ? '' : `<button data-action="reset-demo">${icon('refresh')}Demoyu sıfırla</button>`}
      <hr>
      ${K.mode === 'account' ? `<button data-action="logout">${icon('logout')}Çıkış yap</button>` : `<a href="#/kayit">${icon('userPlus')}Kayıt ol</a><button data-action="logout">${icon('logout')}Demodan çık</button>`}`);

    // üst çubuk: etkin sayfa
    $$('.topbar [data-top]').forEach((el) => { if (el.dataset.top === r.name) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); });

    // üyelerde mesaj simgesi gizli
    $$('[data-top="mesajlar"]').forEach((el) => { el.hidden = !K.canMessage(); });
    // rozetler
    const counts = { messages: unreadMsgs(), notifications: unreadNotifs() };
    $$('[data-badge]').forEach((el) => { const n = counts[el.dataset.badge]; if (n) el.setAttribute('data-badge-count', n > 9 ? '9+' : n); else el.removeAttribute('data-badge-count'); });
    // alt gezinme
    $$('.bottom-nav [data-nav]').forEach((el) => { if (el.dataset.nav === r.name) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); });
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#0B0D1A' : '#F5F4FA');
  }

  /* =============== yönlendirme =============== */
  const PUBLIC_ROUTES = ['hosgeldin', 'giris', 'kayit', 'sss', 'admin', 'hakkimizda', 'gizlilik'];
  function render(opts = {}) {
    const r = parseHash();
    if (!window.Auth.isAuthed() && !PUBLIC_ROUTES.includes(r.name) && !(r.name === 'site' && K.isSite())) { location.replace('#/giris'); return; }
    const fn = Object.prototype.hasOwnProperty.call(V, r.name) && !['discoverResults', 'galleryList', 'msgBubble', 'notfound'].includes(r.name) ? V[r.name] : V.notfound;
    const view = fn(r);
    const layout = view.layout || '';
    els.shell.className = 'shell ' + layout;
    document.body.classList.toggle('landing', layout === 'bare');
    document.body.dataset.route = r.name;
    setHTML(els.main, view.html);
    setHTML(els.rail, layout ? '' : (view.rail || rail()));
    renderShell(r);
    document.title = `${view.title} · Ustaworld`;
    const routeKey = r.path;
    els.main.classList.remove('route-enter');
    if (routeKey !== lastRoute && !opts.keepScroll) {
      void els.main.offsetWidth;   // animasyonu yeniden başlat
      els.main.classList.add('route-enter');
      window.scrollTo(0, 0);
      if (lastRoute) els.main.focus({ preventScroll: true });
    }
    lastRoute = routeKey;
    closeDrawer();
    if (view.after) view.after();
  }
  function refresh() { save(); render({ keepScroll: true }); }
  function rerenderPost(id) {
    const p = state.posts.find((x) => x.id === id);
    const el = document.getElementById('post-' + id);
    save();
    if (p && el) replaceHTML(el, postCard(p)); else render({ keepScroll: true });
    renderShell(parseHash());
  }

  /* =============== popover / çekmece =============== */
  let openPop = null;
  function closePopovers() {
    if (openPop) { openPop.pop.hidden = true; openPop.btn.setAttribute('aria-expanded', 'false'); openPop = null; }
  }
  function togglePopover(btn) {
    const pop = document.querySelector(`[data-popover="${btn.dataset.menu}"]`);
    if (!pop) return;
    const willOpen = pop.hidden;
    closePopovers();
    if (willOpen) { pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); openPop = { pop, btn }; }
  }
  function openDrawer() { els.sidebar.scrollTop = 0; document.body.classList.add('drawer-open'); $('.drawer-backdrop').hidden = false; }
  function closeDrawer() { document.body.classList.remove('drawer-open'); $('.drawer-backdrop').hidden = true; }

  /* =============== modal =============== */
  let onConfirm = null;
  function openModal({ title, body, foot = '', cls = '', form = '', formAttrs = '' }) {
    const m = els.modal;
    // Aynı pencere yeniden çiziliyorsa (ör. oluşturucuda sekme / seçenek değişimi) kaydırma yeri ve odak korunur
    const key = form || title;
    const same = m.open && m.dataset.key === key;
    const oldBody = same && m.querySelector('.modal-body');
    const top = oldBody ? oldBody.scrollTop : 0;
    const ae = document.activeElement;
    const fsel = same && ae && ae !== m && m.contains(ae) ? focusSel(ae) : '';
    m.dataset.key = key;
    m.className = 'modal ' + cls;
    const inner = `<div class="modal-head"><h2 id="modal-title">${title}</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Kapat">${icon('x')}</button></div><div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}`;
    setHTML(m, form ? `<form class="modal-form" data-form="${form}" ${formAttrs} novalidate>${inner}</form>` : inner);
    if (!m.open) m.showModal();
    if (same) {
      const nb = m.querySelector('.modal-body'); if (nb) nb.scrollTop = top;
      if (fsel) { const f = m.querySelector(fsel); if (f) f.focus({ preventScroll: true }); }
    }
  }
  // Yeniden çizimden sonra aynı öğeyi bulmak için seçici
  function focusSel(el) {
    const q = (v) => '"' + String(v).replace(/["\\]/g, '\\$&') + '"';
    if (el.id) return '#' + CSS.escape(el.id);
    const tag = el.tagName.toLowerCase();
    if (el.name && el.type !== 'radio' && el.type !== 'checkbox') return `${tag}[name=${q(el.name)}]`;
    let s = tag;
    for (const at of el.attributes) if (at.name.startsWith('data-') || (at.name === 'name')) s += `[${at.name}=${q(at.value)}]`;
    if ((el.type === 'radio' || el.type === 'checkbox') && el.value) s += `[value=${q(el.value)}]`;
    if (s !== tag) return s;
    return '';
  }
  function closeModal() { if (els.modal.open) els.modal.close(); }
  function confirmModal({ title, text, ok = 'Onayla', danger = false, onOk }) {
    onConfirm = onOk;
    openModal({ title, body: `<p>${text}</p>`, foot: `<button class="btn" data-action="close-modal">Vazgeç</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-ok">${ok}</button>` });
  }

  /* ---------- gönderi oluşturucu ---------- */
  let cs = null;
  const ALLOWED = { uye: ['post'], moderator: ['post', 'event', 'announcement'], yonetici: ['post', 'event', 'announcement', 'sponsor'], marka: ['post'], akademisyen: ['post', 'event', 'announcement', 'sponsor'] };
  // Yönettiği topluluk yoksa (ör. danışmanlık atanmamış akademisyen) yalnızca gönderi
  const TYPE_PERM = { event: 'event', announcement: 'announce', sponsor: 'need' };
  const toAll = () => K.can('announce') && (!K.siteAdmin() || K.isManager());   // tüm topluluklara duyuru
  const allowedTypes = () => (ALLOWED[state.role] || ['post']).filter((t) => t === 'post' || K.commsFor(TYPE_PERM[t]).length).concat(toAll() && !K.commsFor('announce').length ? ['announcement'] : []);
  const TYPE_LABEL = { post: 'Gönderi', event: 'Etkinlik', announcement: 'Duyuru', sponsor: 'Sponsor ihtiyacı' };
  const ALL = '*';   // duyuru hedefi: tüm topluluklar
  const canTarget = (type, id) => K.roleCan(id, TYPE_PERM[type]) || (id === ALL && type === 'announcement' && toAll());
  const firstTarget = (type) => K.commsFor(TYPE_PERM[type])[0] || (canTarget(type, ALL) ? ALL : '');
  const annVis = (id) => (id === ALL ? 'Herkese açık' : 'Topluluk üyeleri');
  const FEELINGS = ['😊 mutlu', '🤩 heyecanlı', '🙏 minnettar', '🏕️ kampta', '🎵 müzik dinliyor', '🚴 pedal çeviriyor', '☕ kahve molasında'];

  function openComposer(o = {}) {
    const allowed = allowedTypes();
    const editing = o.editId && state.posts.find((p) => p.id === o.editId);
    if (editing) {
      cs = { editId: editing.id, page: editing.author.kind === 'page' ? editing.author.id : '', type: editing.type, text: editing.text, media: editing.media.slice(), location: editing.location || '', feeling: editing.feeling || '', visibility: editing.visibility, target: editing.all ? ALL : editing.community || '', showLoc: !!editing.location, showFeel: !!editing.feeling, ev: {}, need: {} };
    } else {
      const type = allowed.includes(o.type) ? o.type : 'post';
      let target = o.community || '';
      if (type !== 'post' && !canTarget(type, target)) target = firstTarget(type);
      if (type === 'post' && target && !K.canPostIn(C(target))) target = '';
      cs = { type, text: '', media: [], location: '', feeling: '', visibility: type === 'announcement' ? annVis(target) : 'Herkese açık', target, showLoc: false, showFeel: !!o.feeling, ev: { title: '', date: '', time: '19:00', location: '', link: '', social: '', capacity: '', audience: 'herkes', partners: [], cover: '', formMode: 'none', formLink: '', form: { fields: ['phone'], questions: [] } }, need: { title: '', category: 'Ürün', goal: 10, deadline: '' } };
    }
    renderComposer();
    if (o.pick) setTimeout(() => $('#compose-file')?.click(), 50);
  }
  function composerIdentity() {
    if (cs.page && P(cs.page)) return { ...P(cs.page), kind: 'page' };
    if (K.isBrand()) return { ...P(K.BRAND_PAGE), kind: 'page' };
    if (cs.type === 'announcement' && window.Sync.active()) return { ...me(), kind: 'user' };   // sunucudaki duyuru yazanın adıyla görünür
    if (cs.type !== 'post' && cs.target) return { ...C(cs.target), kind: 'community' };
    return { ...me(), kind: 'user' };
  }
  // Önerilen hashtagler: ilgi alanları, gündemdekiler ve konular
  function csTags() {
    const has = K.hashtags(cs.text).map(K.fold), seen = new Set();
    return [...K.interests(), ...K.trends(4).map((x) => x.tag), ...K.TOPICS.map((x) => x.tag)].filter((t) => !seen.has(K.fold(t)) && seen.add(K.fold(t))).slice(0, 14).map((t) => `<button type="button" class="chip chip-sm" data-action="cs-tag" data-value="${esc(t)}" aria-pressed="${has.includes(K.fold(t))}">#${esc(t)}</button>`).join('');
  }
  function csTextChanged() {
    const n = cs.text.length, c = $('#cs-count'); if (c) { c.textContent = `${n} / 1000`; c.classList.toggle('warn', n > 950); }
    const has = K.hashtags(cs.text).map(K.fold); $$('#cs-tags [data-value]').forEach((b) => b.setAttribute('aria-pressed', String(has.includes(K.fold(b.dataset.value)))));
  }
  function renderComposer() {
    const allowed = allowedTypes();
    const who = composerIdentity();
    const max = 1000;
    const targets = cs.type === 'post'
      ? [['', K.isBrand() ? 'Sayfamda' : cs.page ? 'Sponsor sayfasında' : 'Profilimde'], ...Object.values(state.communities).filter((c) => K.canPostIn(c)).map((c) => [c.id, c.name])]
      : [...(cs.target === ALL || canTarget(cs.type, ALL) ? [[ALL, 'Tüm topluluklar']] : []), ...K.commsFor(TYPE_PERM[cs.type]).map((id) => [id, C(id).name])];
    if (cs.editId && cs.target && cs.target !== ALL && !targets.some(([v]) => v === cs.target)) targets.push([cs.target, C(cs.target).name]);   // yönetici başkasının gönderisini düzenlerken
    const srvMode = window.Sync.active();
    const evCover = cs.ev && cs.ev.coverFile instanceof Blob ? cs.ev.coverSrc : K.safePhoto(cs.ev && cs.ev.cover);
    const otherComms = Object.values(state.communities).filter((c) => c.id !== cs.target && c.type !== 'Gizli' && (!srvMode || K.roleCan(c.id, 'event')));
    const ph = { post: 'Aklından neler geçiyor?', event: 'Etkinliği kısaca anlat…', announcement: 'Duyurunu yaz…', sponsor: 'Topluluğun neye ihtiyaç duyuyor, neden?' }[cs.type];
    const body = `
      ${allowed.length > 1 && !cs.editId ? `<div class="seg" role="group" aria-label="Gönderi türü">${allowed.map((t) => `<button type="button" data-action="cs-type" data-value="${t}" aria-pressed="${cs.type === t}">${TYPE_LABEL[t]}</button>`).join('')}</div>` : ''}
      <div class="row">${avatar(who, 'md')}<div class="grow"><b>${esc(who.name)}</b>
        <div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap">
          <label class="sr-only" for="cs-target">Paylaşım yeri</label>
          <select class="select" id="cs-target" data-cs="target" style="width:auto;min-height:34px;padding:4px 32px 4px 10px;font-size:13px" ${cs.editId ? 'disabled' : ''}>${targets.map(([v, l]) => `<option value="${v}" ${cs.target === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
          <label class="sr-only" for="cs-vis">Görünürlük</label>
          <select class="select" id="cs-vis" data-cs="visibility" style="width:auto;min-height:34px;padding:4px 32px 4px 10px;font-size:13px">${(cs.target === ALL ? ['Herkese açık'] : ['Herkese açık', 'Topluluk üyeleri', 'Arkadaşlar', 'Sadece ben']).map((v) => `<option ${cs.visibility === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
        </div></div></div>
      ${cs.type === 'event' && !cs.editId ? `<div class="form-grid">
        <div class="field full"><label for="ev-title">Etkinlik adı *</label><input class="input" id="ev-title" data-cs="ev.title" value="${esc(cs.ev.title)}" required maxlength="80"></div>
        <div class="field"><label for="ev-date">Tarih *</label><input class="input" type="date" id="ev-date" data-cs="ev.date" value="${esc(cs.ev.date)}" required></div>
        <div class="field"><label for="ev-time">Saat</label><input class="input" type="time" id="ev-time" data-cs="ev.time" value="${esc(cs.ev.time)}"></div>
        <div class="field"><label for="ev-loc">Konum</label><input class="input" id="ev-loc" data-cs="ev.location" value="${esc(cs.ev.location)}" maxlength="80" placeholder="Mekân, ilçe"></div>
        <div class="field"><label for="ev-cap">Kontenjan <span class="muted">(isteğe bağlı)</span></label><input class="input" type="number" min="1" max="100000" id="ev-cap" data-cs="ev.capacity" value="${esc(cs.ev.capacity)}" placeholder="Sınırsız" inputmode="numeric"><span class="xs muted">Girersen katılım istekleri onayınla kesinleşir; doluluk çubuğu onayladıkça dolar.</span></div>
        <div class="field"><label for="ev-aud">Kimler katılabilir? *</label><select class="select" id="ev-aud" data-cs="ev.audience">${[['herkes', 'Herkes'], ['uyeler', 'Yalnızca topluluk üyeleri']].map(([v, l]) => `<option value="${v}" ${cs.ev.audience === v ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="xs muted">Etkinlik kartında herkese gösterilir; üyelere özelse diğerleri katılamaz.</span></div>
        <div class="field full"><label for="ev-link">Konum ya da toplantı bağlantısı <span class="muted">(isteğe bağlı)</span></label><input class="input" type="url" id="ev-link" data-cs="ev.link" value="${esc(cs.ev.link)}" maxlength="300" inputmode="url" placeholder="https://maps.app.goo.gl/… ya da https://meet.google.com/…"><span class="xs muted">Konum ya da bağlantıdan en az birini yaz. Çevrimiçi etkinlikte konumu boş bırakabilirsin.</span></div>
        <div class="field full"><label for="ev-social">Sosyal medya paylaşımı <span class="muted">(isteğe bağlı)</span></label><input class="input" type="url" id="ev-social" data-cs="ev.social" value="${esc(cs.ev.social || '')}" maxlength="300" inputmode="url" placeholder="https://www.instagram.com/p/…"><span class="xs muted">Etkinlikle ilgili Instagram, X, TikTok, YouTube, LinkedIn, Facebook ya da Threads paylaşımı varsa linkini ekle; kartta ikonun yanında görünür. Sonradan etkinlik sayfasından da ekleyebilirsin.</span></div>
        <div class="field full"><span class="label">Etkinlik fotoğrafı <span class="muted">(isteğe bağlı)</span></span>${evCover ? `<div class="ev-cover-prev"><img src="${esc(evCover)}" alt="Seçilen etkinlik fotoğrafı"><div class="btn-row"><label class="btn btn-sm">${icon('image', 'ico-sm')}Değiştir<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="cs-ev-cover"></label><button type="button" class="btn btn-sm btn-ghost" data-action="cs-ev-cover-del">Kaldır</button></div></div>` : `<label class="btn btn-sm" style="align-self:flex-start">${icon('image', 'ico-sm')}Fotoğraf seç<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="cs-ev-cover"></label><span class="xs muted">Seçmezsen kategoriye uygun bir çizim kullanılır. JPG, PNG ya da WebP · en fazla 10 MB.</span>`}</div>
        ${formBuilder()}
        ${!otherComms.length ? '' : `<fieldset class="field full" style="border:0;padding:0;margin:0"><legend class="label" style="margin-bottom:6px">Ortak etkinlik (isteğe bağlı)</legend><div class="row" style="flex-wrap:wrap;gap:6px">${otherComms.map((c) => `<label class="chip" style="cursor:pointer"><input type="checkbox" data-cs-partner value="${c.id}" ${cs.ev.partners.includes(c.id) ? 'checked' : ''} style="accent-color:var(--brand-strong)">${esc(c.name)}</label>`).join('')}</div></fieldset>`}
      </div>` : ''}
      ${cs.type === 'sponsor' && !cs.editId ? `<div class="form-grid">
        <div class="field full"><label for="nd-title">İhtiyaç başlığı *</label><input class="input" id="nd-title" data-cs="need.title" value="${esc(cs.need.title)}" required maxlength="80" placeholder="Örn. 40 adet uyku tulumu"></div>
        <div class="field"><label for="nd-cat">Kategori</label><select class="select" id="nd-cat" data-cs="need.category">${['Ürün', 'Ekipman', 'Mekân', 'Baskı', 'Ulaşım', 'İkram'].map((x) => `<option ${cs.need.category === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="field"><label for="nd-goal">Hedef miktar *</label><input class="input" type="number" min="1" id="nd-goal" data-cs="need.goal" value="${esc(cs.need.goal)}"></div>
        <div class="field full"><label for="nd-dl">Son tarih *</label><input class="input" type="date" id="nd-dl" data-cs="need.deadline" value="${esc(cs.need.deadline)}"></div>
      </div>` : ''}
      <div class="field"><label class="sr-only" for="cs-text">Gönderi metni</label>
        <textarea class="textarea compose-text" id="cs-text" data-cs="text" maxlength="${max}" placeholder="${ph}">${esc(cs.text)}</textarea>
        <div class="counter ${cs.text.length > max - 50 ? 'warn' : ''}" id="cs-count" aria-live="polite">${cs.text.length} / ${max}</div></div>
      <div class="field"><span class="label">Hashtag ekle <span class="muted">(Keşfet’te doğru konuda görünsün)</span></span><div class="chips" id="cs-tags" role="group" aria-label="Hashtag önerileri">${csTags()}</div></div>
      ${cs.media.length ? `<div class="attach-grid">${cs.media.map((m, i) => `<div class="attach">${m.src ? `<img src="${esc(m.src)}" alt="Önizleme ${i + 1}">` : media(m)}<button type="button" data-action="cs-remove-media" data-i="${i}" aria-label="Medyayı kaldır">${icon('x', 'ico-sm')}</button></div>`).join('')}</div>` : ''}
      ${cs.showLoc ? `<div class="field"><label for="cs-loc">Konum</label><input class="input" id="cs-loc" data-cs="location" value="${esc(cs.location)}" maxlength="80" placeholder="Örn. Uludağ, Bursa"></div>` : ''}
      ${cs.showFeel ? `<div class="field"><span class="label">Duygu / aktivite</span><div class="feeling-list">${FEELINGS.map((f) => `<button type="button" class="chip" data-action="cs-feel" data-value="${esc(f)}" aria-pressed="${cs.feeling === f}">${f}</button>`).join('')}</div></div>` : ''}
      <div class="tool-row"><span class="label">Gönderine ekle</span>
        <label class="tool-btn c1" title="Fotoğraf" style="cursor:pointer">${icon('image')}<span class="sr-only">Fotoğraf ekle</span><input type="file" id="compose-file" data-change="compose-file" accept="image/*" multiple hidden></label>
        <button type="button" class="tool-btn c2" data-action="cs-toggle" data-key="showLoc" aria-pressed="${cs.showLoc}" title="Konum">${icon('pin')}<span class="sr-only">Konum ekle</span></button>
        <button type="button" class="tool-btn c3" data-action="cs-toggle" data-key="showFeel" aria-pressed="${cs.showFeel}" title="Duygu / Aktivite">${icon('smile')}<span class="sr-only">Duygu veya aktivite ekle</span></button>
        ${srvMode ? '' : `<button type="button" class="tool-btn c4" data-action="cs-sample" title="Örnek görsel">${icon('sparkle')}<span class="sr-only">Örnek görsel ekle</span></button>`}
      </div>
      ${!cs.editId && state.drafts.length ? `<button type="button" class="callout" data-action="cs-load-draft" style="text-align:left">${icon('file')}<span>${state.drafts.length} kayıtlı taslağın var. <b>Son taslağı aç</b></span></button>` : ''}
      <p class="xs muted">${icon('info', 'ico-sm')} Yayınladıktan sonra düzenleyebilir veya silebilirsin.</p>`;
    const foot = `${cs.editId ? '' : '<button type="button" class="btn btn-ghost" data-action="cs-draft">Taslak olarak kaydet</button>'}<button type="submit" class="btn btn-primary">${cs.editId ? 'Kaydet' : 'Paylaş'}</button>`;
    const reopen = els.modal.open && els.modal.dataset.key === 'compose';
    openModal({ title: cs.editId ? 'Gönderiyi düzenle' : 'Yeni gönderi oluştur', body, foot, form: 'compose' });
    const ta = $('#cs-text');
    if (ta && !reopen && !(cs.type === 'event' || cs.type === 'sponsor')) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }
  // Etkinlik kayıt formu: sitede oluşturulan form ya da dışarıdaki hazır formun bağlantısı
  const FORM_TPL = {
    kamp: { name: 'Kamp / gezi kaydı', fields: ['phone', 'dept'], questions: [{ label: 'Kamp deneyimin', type: 'choice', options: 'İlk kez, Birkaç kez, Deneyimliyim', required: true }, { label: 'Acil durumda aranacak kişi ve telefonu', type: 'text', required: true }] },
    atolye: { name: 'Atölye / meetup kaydı', fields: ['studentNo', 'dept'], questions: [{ label: 'Seviyen', type: 'choice', options: 'Başlangıç, Orta, İleri', required: true }, { label: 'Etkinlikten beklentin', type: 'long', required: false }] },
    gonullu: { name: 'Gönüllü kaydı', fields: ['phone'], questions: [{ label: 'Hangi saatlerde yardım edebilirsin?', type: 'choice', options: 'Sabah, Öğleden sonra, Tüm gün', required: true }, { label: 'Daha önce gönüllü oldun mu?', type: 'choice', options: 'Evet, Hayır', required: false }] }
  };
  const Q_TYPES = [['text', 'Kısa yanıt'], ['long', 'Uzun yanıt'], ['choice', 'Seçenekli']];
  // Form alanları ve soru düzenleyicisi (oluşturucu ve şablon penceresi ortak kullanır; p: öznitelik öneki)
  function qEditor(f, p) {
    return `<div class="stack" style="gap:6px"><span class="xs muted">Her formda: Ad soyad ve e-posta. Ekle:</span><div class="row" style="flex-wrap:wrap;gap:6px">${Object.entries(K.FORM_FIELDS).map(([k, l]) => `<label class="chip" style="cursor:pointer"><input type="checkbox" data-${p}f="${k}" ${f.fields.includes(k) ? 'checked' : ''} style="accent-color:var(--brand-strong)">${l}</label>`).join('')}</div></div>
        <div class="stack q-list">${f.questions.map((q, i) => `<div class="q-row"><input class="input" data-${p}q="${i}:label" value="${esc(q.label)}" maxlength="120" placeholder="Soru ${i + 1}" aria-label="Soru ${i + 1}"><select class="select" data-${p}q="${i}:type" aria-label="Soru ${i + 1} türü">${Q_TYPES.map(([v, l]) => `<option value="${v}" ${q.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${q.type === 'choice' ? `<input class="input q-opts" data-${p}q="${i}:options" value="${esc(q.options)}" maxlength="300" placeholder="Seçenekler, virgülle ayır" aria-label="Soru ${i + 1} seçenekleri">` : ''}<label class="check small"><input type="checkbox" data-${p}q="${i}:required" ${q.required ? 'checked' : ''}>Zorunlu</label><button type="button" class="icon-btn" data-action="${p}-q-del" data-i="${i}" aria-label="Soru ${i + 1} sil">${icon('trash', 'ico-sm')}</button></div>`).join('')}</div>
        ${f.questions.length < 15 ? `<button type="button" class="btn btn-sm" data-action="${p}-q-add" style="align-self:flex-start">${icon('plus', 'ico-sm')}Soru ekle</button>` : ''}`;
  }
  const tplOptions = (comm) => { const mine = (state.formTemplates || []).filter((t) => t.community === comm); return `${mine.length ? `<optgroup label="Topluluğun şablonları">${mine.map((t) => `<option value="my:${t.id}">${esc(t.name)}</option>`).join('')}</optgroup>` : ''}<optgroup label="Hazır şablonlar">${Object.entries(FORM_TPL).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('')}</optgroup>`; };
  const tplById = (v) => String(v).startsWith('my:') ? (state.formTemplates || []).find((t) => 'my:' + t.id === v) : FORM_TPL[v];
  function formBuilder() {
    const ev = cs.ev; const f = ev.form;
    const modes = [['none', 'Form yok'], ['site', 'Kayıt formu oluştur']];
    let inner = '';
    if (ev.formMode === 'site') {
      inner = `<div class="row" style="gap:8px;flex-wrap:wrap"><label class="small" for="ev-tpl">Şablondan başlat</label><select class="select" id="ev-tpl" data-change="cs-form-tpl" style="width:auto"><option value="">Şablon seç…</option>${tplOptions(cs.target)}</select></div>
        ${qEditor(f, 'cs')}
        <div class="row tpl-save"><input class="input" data-cs="tplName" value="${esc(cs.tplName || '')}" maxlength="60" placeholder="Şablon adı (ör. Kamp kaydı)" aria-label="Şablon adı"><button type="button" class="btn btn-sm" data-action="cs-save-tpl">${icon('file', 'ico-sm')}Şablon olarak kaydet</button></div>
        <span class="xs muted">Yanıtlar etkinlik sayfasında ve Yönetim › Formlar &amp; kayıtlar’da listelenir, Excel’e indirilebilir. Yalnızca topluluğun moderatör ve yöneticileri görür.</span>`;
    }
    return `<fieldset class="field full ev-form"><legend class="label" style="margin-bottom:6px">Kayıt formu</legend><div class="seg" role="group" aria-label="Kayıt formu">${modes.map(([v, l]) => `<button type="button" data-action="cs-form" data-value="${v}" aria-pressed="${ev.formMode === v}">${l}</button>`).join('')}</div>${inner ? `<div class="stack" style="gap:10px;margin-top:10px">${inner}</div>` : ''}</fieldset>`;
  }
  function formInput(t, f, p, rerender, redraw) {
    if (!f) return;
    if (t.hasAttribute(`data-${p}f`)) { const k = t.getAttribute(`data-${p}f`); const fl = f.fields; f.fields = t.checked ? [...new Set([...fl, k])] : fl.filter((x) => x !== k); return; }
    const [i, k] = String(t.getAttribute(`data-${p}q`)).split(':'); const q = f.questions[+i]; if (!q) return;
    if (k === 'required') q.required = t.checked;
    else if (['label', 'type', 'options'].includes(k)) q[k] = t.value;
    if (k === 'type' && rerender) redraw();
  }
  function csFormInput(t, rerender) { if (cs && cs.ev && cs.ev.form) formInput(t, cs.ev.form, 'cs', rerender, renderComposer); }
  // Soruları temizle ve doğrula: { form } ya da { error }
  function cleanForm(f) {
    const qs = f.questions.filter((q) => String(q.label).trim()).map((q, i) => ({ id: 'q' + (i + 1), label: String(q.label).trim().slice(0, 120), type: Q_TYPES.some(([v]) => v === q.type) ? q.type : 'text', required: !!q.required, ...(q.type === 'choice' ? { options: [...new Set(String(q.options || '').split(',').map((o) => o.trim().slice(0, 60)).filter(Boolean))].slice(0, 12) } : {}) }));
    const bad = qs.find((q) => q.type === 'choice' && q.options.length < 2);
    if (bad) return { error: `“${bad.label}” sorusuna en az iki seçenek yaz.` };
    return { form: { fields: f.fields.filter((k) => K.FORM_FIELDS[k]), questions: qs } };
  }
  function setCs(path, val) {
    if (path === 'target' && cs.type === 'announcement' && val !== cs.target && (val === ALL || cs.target === ALL)) cs.visibility = annVis(val);
    const [a, b] = path.split('.');
    if (b) cs[a][b] = val; else cs[a] = val;
  }
  // Fotoğraflar küçültülmeden, tek tek depoya yüklenir: { ok, keys }. Tekrar denenirse yüklenmiş olan yeniden gönderilmez
  async function uploadAll(photos) {
    const keys = [];
    for (let i = 0; i < photos.length; i++) {
      const m = photos[i];
      if (!m.key) {
        if (photos.length > 1) toast(`Fotoğraf yükleniyor (${i + 1}/${photos.length})…`, 'info');
        const u = await window.Sync.uploadPhoto(m.file);
        if (!u.ok) return u;
        m.key = u.key;
      }
      keys.push(m.key);
    }
    return { ok: true, keys };
  }
  // Etkinlik sunucuya kaydedilir; akıştaki gönderisini de sunucu oluşturur
  async function sendEvent(e, link, soc, text) {
    const c = cs, ev = cs.ev;
    const photos = c.media.filter((m) => m.file || m.key);
    if (photos.length !== c.media.length) return toast('Örnek görseller paylaşılamaz; kendi fotoğrafını ekle.', 'info');
    if (e.start < Date.now()) return toast('Etkinlik tarihi geçmişte olamaz.', 'info');
    busyModal(true);
    let d = await uploadAll(photos);
    if (d.ok) {
      const keys = d.keys;
      if (ev.coverFile instanceof Blob && !ev.coverKey) { d = await window.Sync.uploadPhoto(ev.coverFile); if (d.ok) ev.coverKey = d.key; }
      if (d.ok) d = await window.Sync.eventCreate({ communities: e.communities, title: e.title, start: e.start, location: ev.location.trim(), link, desc: text, capacity: e.capacity, membersOnly: e.audience === 'uyeler', form: e.form, social: soc ? soc.url : '', cover: ev.coverKey || '', text, visibility: c.visibility, feeling: c.feeling, media: keys });
    }
    busyModal(false);
    if (!d.ok) return toast(d.error, 'info');
    dropDraft(c);
    closeModal(); UI.feedFilter = 'tumu';
    if (['akis', 'topluluk', 'etkinlikler', 'yonetim'].includes(parseHash().name)) refresh(); else { save(); location.hash = '#/etkinlikler'; }
    toast('Etkinlik oluşturuldu ve duyuruldu');
  }
  // Yayınlanan taslak listeden düşer (hesapta sunucudan da)
  const pushDrafts = () => { if (window.Sync.active()) window.Sync.prefs({ drafts: state.drafts.slice(0, 3).map((d) => ({ text: d.text || '', target: d.target || '', visibility: d.visibility || '', location: d.location || '', feeling: d.feeling || '' })) }); };
  const dropDraft = (c) => { if (c && c.draftIndex != null) { state.drafts.splice(c.draftIndex, 1); pushDrafts(); } };
  function submitComposer() {
    const text = cs.text.trim();
    const dateTs = (d, t = '10:00') => { if (!d) return null; const [y, mo, da] = d.split('-').map(Number); const [h, mi] = (t || '10:00').split(':').map(Number); return new Date(y, mo - 1, da, h, mi).getTime(); };
    if (cs.editId) {
      const p = state.posts.find((x) => x.id === cs.editId);
      if (!text && !cs.media.length && !p.event && !p.need) return toast('Gönderi boş olamaz.', 'info');
      if (window.Sync.isServerPost(p) && window.Sync.active()) {
        if (cs.media.some((m) => !m.key)) return toast('Düzenlerken yeni fotoğraf eklenemez; yeni fotoğrafları yeni gönderiyle paylaş.', 'info');
        const f = { text, visibility: cs.visibility, location: cs.location.trim(), feeling: cs.feeling, media: cs.media.map((m) => m.key) };
        busyModal(true);
        return window.Sync.editPost(p, f).then((d) => { busyModal(false); if (!d.ok) return toast(d.error, 'info'); closeModal(); refresh(); toast('Gönderi güncellendi'); });
      }
      Object.assign(p, { text, media: cs.media, visibility: cs.visibility, location: cs.location.trim(), feeling: cs.feeling, edited: true });
      closeModal(); refresh(); return toast('Gönderi güncellendi');
    }
    if (!cs.editId && cs.type === 'post' && cs.target && !K.canPostIn(C(cs.target))) return toast('Bu toplulukta yalnızca yönetici ve moderatörler paylaşım yapabilir.', 'info');
    // Hashtag bir kez sorulur, zorunlu değildir
    if (!cs.tagAsked && !K.hashtags(text).length && (text || cs.type !== 'post')) {
      cs.tagAsked = true;
      const box = $('#cs-tags'); if (box) box.scrollIntoView({ block: 'nearest' });
      return toast('Hashtag eklersen paylaşımın Keşfet’te öne çıkar. Eklemeden devam için tekrar Paylaş’a bas.', 'info');
    }
    // Hesapla giriş yapılmışken gönderiler ve duyurular sunucuya kaydedilir
    if (cs.type === 'sponsor' && window.Sync.active()) {
      const nd = cs.need, c = cs, dl = dateTs(nd.deadline, '23:59');
      if (nd.title.trim().length < 3 || !dl || !(+nd.goal > 0)) return toast('Başlık, hedef ve son tarih gerekli.', 'info');
      const photos = c.media.filter((m) => m.file || m.key);
      busyModal(true);
      return uploadAll(photos).then((u) => (u.ok ? window.Sync.itemSave('need', { community: c.target, title: nd.title.trim(), category: nd.category, desc: text, goal: Math.floor(+nd.goal), deadline: dl, visibility: c.visibility, media: u.keys }) : u)).then((d) => {
        busyModal(false);
        if (!d.ok) return toast(d.error, 'info');
        closeModal(); UI.feedFilter = 'tumu';
        if (['akis', 'topluluk', 'sponsorlar', 'yonetim'].includes(parseHash().name)) refresh(); else { save(); location.hash = '#/sponsorlar'; }
        toast('Sponsor ihtiyacı yayınlandı');
      });
    }
    if ((cs.type === 'post' || cs.type === 'announcement') && window.Sync.active()) {
      const photos = cs.media.filter((m) => m.file || m.key);
      if (photos.length !== cs.media.length) return toast('Örnek görseller paylaşılamaz; kendi fotoğrafını ekle.', 'info');
      if (!text && !photos.length) return toast('Bir şeyler yaz ya da fotoğraf ekle.', 'info');
      busyModal(true);
      const sendPost = async () => {
        const u = await uploadAll(photos);
        if (!u.ok) return u;
        const keys = u.keys;
        return window.Sync.createPost({ text, kind: cs.type === 'announcement' ? 'announcement' : '', target: cs.target, visibility: cs.visibility, location: cs.location.trim(), feeling: cs.feeling, page: K.isBrand(), media: keys });
      };
      return sendPost().then((d) => {
        busyModal(false);
        if (!d.ok) return toast(d.error, 'info');
        dropDraft(cs);
        const done = cs && cs.type === 'announcement' ? (cs.target === ALL ? 'Duyuru tüm topluluklarda yayınlandı' : 'Duyuru yayınlandı ve sabitlendi') : 'Gönderin paylaşıldı';
        closeModal(); UI.feedFilter = 'tumu';
        const r = parseHash();
        if (['akis', 'topluluk', 'profil', 'sayfa'].includes(r.name)) refresh(); else { save(); location.hash = '#/akis'; }
        toast(done);
      });
    }
    const post = { id: uid('p'), author: K.isBrand() ? { kind: 'page', id: K.BRAND_PAGE } : cs.type === 'post' ? { kind: 'user', id: state.me } : { kind: 'community', id: cs.target }, community: cs.target || null, ts: Date.now(), visibility: cs.visibility, type: cs.type, text, media: cs.media, location: cs.location.trim(), feeling: cs.feeling, likes: 0, liked: false, saved: false, shares: 0, comments: [] };
    if (cs.type === 'event') {
      const ev = cs.ev;
      const start = dateTs(ev.date, ev.time);
      const link = ev.link.trim() ? K.safeUrl(ev.link) : '';
      if (!ev.title.trim() || !start) return toast('Etkinlik adı ve tarih gerekli.', 'info');
      if (ev.link.trim() && !link) return toast('Bağlantı https:// ile başlayan geçerli bir adres olmalı.', 'info');
      if (!ev.location.trim() && !link) return toast('Konum ya da bağlantıdan en az birini yaz.', 'info');
      const soc = (ev.social || '').trim() ? K.socialOf(ev.social) : null;
      if ((ev.social || '').trim() && !soc) return toast(K.socialErr(ev.social), 'info');
      let form = null, formLink = '';
      if (ev.formMode === 'site') {
        const cf = cleanForm(ev.form);
        if (cf.error) return toast(cf.error, 'info');
        form = cf.form;
      }
      const e = { id: uid('e'), title: ev.title.trim(), communities: [cs.target, ...ev.partners], start, cover: K.safePhoto(ev.cover), location: ev.location.trim() || (/maps|goo\.gl|yandex/.test(link) ? 'Haritadaki konum' : 'Çevrimiçi'), locLink: link, form, formLink, responses: [], category: C(cs.target).category, going: 1, capacity: +ev.capacity > 0 ? Math.min(100000, Math.floor(+ev.capacity)) : 0, audience: ev.audience === 'uyeler' ? 'uyeler' : 'herkes', attending: true, interested: false, sponsors: [], scene: C(cs.target).scene, desc: text || 'Ayrıntılar yakında.', social: soc ? [{ id: uid('sm'), net: soc.net, url: soc.url, by: state.me, ts: Date.now() }] : [] };
      if (window.Sync.active()) return sendEvent(e, link, soc, text);
      state.events.push(e);
      post.event = e.id;
      if (!post.text) post.text = `Yeni etkinlik: ${e.title}`;
    } else if (cs.type === 'sponsor') {
      const nd = cs.need;
      const dl = dateTs(nd.deadline);
      if (!nd.title.trim() || !dl || !(+nd.goal > 0)) return toast('Başlık, hedef ve son tarih gerekli.', 'info');
      const n = { id: uid('n'), community: cs.target, title: nd.title.trim(), category: nd.category, desc: text || nd.title.trim(), goal: +nd.goal, progress: 0, deadline: dl, supporters: [] };
      state.needs.unshift(n);
      post.need = n.id;
    } else {
      if (!text && !cs.media.length) return toast('Bir şeyler yaz ya da medya ekle.', 'info');
      if (cs.type === 'announcement') C(cs.target).pinned = text.slice(0, 160);
    }
    state.posts.unshift(post);
    if (cs.draftIndex != null) state.drafts.splice(cs.draftIndex, 1);
    closeModal();
    UI.feedFilter = 'tumu';
    const r = parseHash();
    if (['akis', 'topluluk', 'profil', 'sayfa', 'etkinlikler', 'sponsorlar', 'yonetim'].includes(r.name)) refresh(); else location.hash = '#/akis';
    toast({ post: 'Gönderin paylaşıldı', event: 'Etkinlik oluşturuldu ve duyuruldu', announcement: 'Duyuru yayınlandı ve sabitlendi', sponsor: 'Sponsor ihtiyacı yayınlandı' }[cs.type]);
  }

  /* ---------- hikâye görüntüleyici ---------- */
  let sv = null;
  const STORY_MS = 5000;
  function openStory(id) {
    const list = state.stories.filter((s) => !s.hidden);
    const si = list.findIndex((s) => s.id === id);
    if (si < 0) return;
    sv = { list, si, ii: 0, timer: null, remaining: STORY_MS, started: 0, paused: false };
    els.story.showModal();
    renderStory();
  }
  function renderStory() {
    clearTimeout(sv.timer);
    const s = sv.list[sv.si], it = s.items[sv.ii], c = C(s.community);
    const manage = K.isManager() && K.MANAGED.includes(c.id);
    els.story.classList.toggle('paused', sv.paused);
    setHTML(els.story, `<div class="story-frame">
      ${media({ scene: it.scene, alt: it.caption })}
      <button class="story-nav prev" data-action="story-prev" aria-label="Önceki"></button>
      <button class="story-nav next" data-action="story-next" aria-label="Sonraki"></button>
      <div class="story-top">
        <div class="story-bars">${s.items.map((_, i) => `<i class="${i < sv.ii ? 'done' : i === sv.ii ? 'run' : ''}"><b></b></i>`).join('')}</div>
        <div class="story-who">${avatar({ ...c, kind: 'community' }, 'sm')}<div class="grow"><b>${esc(c.name)}</b><span>${timeAgo(it.ts)} · 24 saat görünür</span></div>
          <button data-action="story-pause" aria-label="${sv.paused ? 'Oynat' : 'Duraklat'}">${icon(sv.paused ? 'play' : 'pause')}</button>
          <button data-action="story-close" aria-label="Kapat">${icon('x')}</button></div>
      </div>
      <div class="story-cap">
        <p>${esc(it.caption)}</p>
        <div class="row"><span class="row" style="gap:6px">${manage ? `${icon('eye', 'ico-sm')} ${num(it.views)} görüntülenme` : 'Topluluk hikâyesi'}</span>
          <span class="btn-row"><button class="btn btn-sm" data-action="story-mute" data-id="${s.id}">${icon(s.muted ? 'volume' : 'volumeOff', 'ico-sm')}${s.muted ? 'Sesi aç' : 'Sessize al'}</button><button class="btn btn-sm" data-action="story-hide" data-id="${s.id}">${icon('eyeOff', 'ico-sm')}Gizle</button></span></div>
      </div>
    </div>`);
    sv.remaining = STORY_MS;
    if (!sv.paused) { sv.started = Date.now(); sv.timer = setTimeout(storyNext, STORY_MS); }
  }
  function storyNext() {
    if (!sv) return;
    const s = sv.list[sv.si];
    if (sv.ii < s.items.length - 1) { sv.ii++; return renderStory(); }
    s.seen = true; save();
    if (sv.si < sv.list.length - 1) { sv.si++; sv.ii = 0; return renderStory(); }
    closeStory();
  }
  function storyPrev() {
    if (sv.ii > 0) sv.ii--; else if (sv.si > 0) { sv.si--; sv.ii = 0; }
    renderStory();
  }
  function storyPause() {
    sv.paused = !sv.paused;
    if (sv.paused) { clearTimeout(sv.timer); sv.remaining -= Date.now() - sv.started; }
    else { sv.started = Date.now(); sv.timer = setTimeout(storyNext, Math.max(200, sv.remaining)); }
    els.story.classList.toggle('paused', sv.paused);
    const b = els.story.querySelector('[data-action="story-pause"]');
    if (b) { setHTML(b, icon(sv.paused ? 'play' : 'pause')); b.setAttribute('aria-label', sv.paused ? 'Oynat' : 'Duraklat'); }
  }
  function closeStory() {
    if (sv) { clearTimeout(sv.timer); sv.list[sv.si].seen = true; sv = null; }
    if (els.story.open) els.story.close();
    save();
    if (parseHash().name === 'akis') render({ keepScroll: true });
  }

  /* ---------- ışık kutusu ---------- */
  let lb = null;
  function openLightbox(items, i) {
    lb = { items, i };
    renderLightbox();
  }
  function renderLightbox() {
    const it = lb.items[lb.i];
    const many = lb.items.length > 1;
    openModal({
      title: `${esc(it.caption || 'Medya')}${many ? ` <span class="muted small">${lb.i + 1} / ${lb.items.length}</span>` : ''}`,
      cls: 'lightbox',
      body: media(it),
      foot: many ? `<button class="btn" data-action="lb-prev">${icon('chevronLeft', 'ico-sm')}Önceki</button><button class="btn" data-action="lb-next">Sonraki${icon('chevronRight', 'ico-sm')}</button>` : ''
    });
    els.modal.querySelector('.modal-body').style.padding = '0';
  }

  /* =============== eylemler =============== */
  const A = {};
  const post = (id) => state.posts.find((p) => p.id === id);

  A['toggle-menu'] = (el) => togglePopover(el);
  A['toggle-drawer'] = () => (document.body.classList.contains('drawer-open') ? closeDrawer() : openDrawer());
  A['close-drawer'] = closeDrawer;
  A['toggle-theme'] = () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(); save(true); refresh(); };
  A['close-modal'] = closeModal;
  A['confirm-ok'] = () => { const fn = onConfirm; onConfirm = null; closeModal(); fn && fn(); };
  A['set-role'] = (el) => { if (!K.allowedRoles().includes(el.dataset.role)) return toast('Bu görünüm için hesabında yetki yok', 'info'); state.role = el.dataset.role; K.sync();
    if (K.siteAdmin()) {   // yönetici paneli ile kişisel sayfa arasında geçiş
      const to = state.role === 'uye' ? '#/profil' : '#/yonetici';
      save();
      if (location.hash === to) render(); else location.hash = to;
      return toast(state.role === 'uye' ? 'Kişisel sayfandasın' : 'Yönetici panelindesin');
    }
    refresh(); toast(`Rol: ${K.ROLES[state.role].label}`); };

  /* ---------- site yöneticisi paneli (#/yonetici) ---------- */
  async function admLoad(what) {
    const a = UI.adm, seq = ++a.seq;
    a.busy = true; a.error = '';
    const key = what.startsWith('comm:') ? what.slice(5) : '';      // "topluluk|ay"
    const res = what === 'users' ? await window.Sync.admin('users', { q: a.q, page: a.page })
      : what === 'sponsors' ? await window.Sync.admin('sponsors')
      : what.startsWith('stats:') ? await window.Sync.admin('stats', { days: what.slice(6) })
      : what === 'comms' ? await window.Sync.admin('communities')
      : key ? await window.Sync.admin('community', { community: key.split('|')[0], month: key.split('|')[1] })
      : await window.Sync.admin('overview');
    if (seq !== a.seq) return;
    a.busy = false;
    if (!res.ok) a.error = res.error || 'Bilgiler alınamadı.';
    else if (what.startsWith('stats:')) a.stats = res; else if (what === 'users') a.users = res; else if (what === 'comms') a.comms = res; else if (what === 'sponsors') a.sponsors = res; else if (key) a.comm = { ...res, key }; else a.over = res;
    if (parseHash().name === 'yonetici') render({ keepScroll: true });
  }
  UI.admLoad = admLoad;
  A['adm-refresh'] = () => { UI.adm.users = UI.adm.over = UI.adm.comms = UI.adm.comm = UI.adm.sponsors = UI.adm.stats = null; UI.adm.error = ''; render({ keepScroll: true }); };
  A['adm-page'] = (el) => { UI.adm.page = Math.max(0, +el.dataset.page || 0); UI.adm.users = null; UI.adm.error = ''; render(); };
  // Yüklenen dosyaların türlere göre dökümü: yalnızca sayı ve boyut
  A['adm-files'] = async (el) => {
    el.disabled = true;
    const res = await window.Sync.admin('files');
    el.disabled = false;
    if (!res.ok) return toast(res.error, 'info');
    const KIND = { post: ['Gönderi fotoğrafları', 'Akışta ve topluluk sayfalarında'], video: ['Gönderi videoları', 'Akışta'], profile: ['Profil ve kapak fotoğrafları', 'Üyelerin profillerinde'],
      community: ['Topluluk logoları ve kapakları', 'Topluluk sayfalarında'], event: ['Etkinlik kapakları', 'Etkinlik sayfalarında'], page: ['Sponsor logoları ve kapakları', 'Sponsor sayfalarında'],
      task: ['Yapılacaklar görselleri', 'Yönetici panelinde, Yapılacaklar sekmesinde'], doc: ['Belgeler (PDF)', 'Yükleyenin belgelerinde'], message: ['Mesajlardaki fotoğraf ve PDF’ler', 'Yalnızca o sohbettekiler görür'],
      report: ['Şikâyet ekran görüntüleri', 'Şikâyetin içinde'], idle: ['Paylaşılmamış dosyalar', 'Hiçbir yerde görünmez; 2 saat sonra silinir'], other: ['Diğer', 'Bir sayfaya bağlı değil'] };
    const size = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.ceil(b / 1024) + ' KB');
    const rows = Object.keys(KIND).map((k) => ({ k, f: res.files.find((x) => x.kind === k) })).filter((x) => x.f).sort((a, b) => b.f.count - a.f.count);
    const sum = (p) => res.files.reduce((t, x) => t + x[p], 0);
    openModal({ title: 'Yüklenen dosyalar', body: `<div class="stack"><p class="small muted" style="margin:0">Toplam ${sum('count')} dosya, ${size(sum('bytes'))}. Silinenler sayılmaz.</p>
      ${rows.length ? `<div class="list">${rows.map(({ k, f }) => `<div class="list-item"><span class="grow" style="min-width:0"><b>${KIND[k][0]}</b><span>${KIND[k][1]}</span></span><span class="small" style="text-align:right;white-space:nowrap"><b>${f.count}</b><span class="xs muted" style="display:block">${size(f.bytes)}</span></span></div>`).join('')}</div>` : '<p class="small muted">Henüz dosya yok.</p>'}</div>` });
  };
  A['adm-user'] = async (el) => {
    el.disabled = true;
    const res = await window.Sync.admin('user', { user: +el.dataset.id });
    el.disabled = false;
    if (!res.ok) return toast(res.error, 'info');
    const u = res.user, n = u.counts;
    const day = (ts) => (ts ? new Date(ts).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
    const name = (id) => (C(id) ? C(id).name : id);
    const ROLE = { advisor: 'danışman', leader: 'lider', moderator: 'moderatör' };
    const row = (k, v) => `<div><dt>${k}</dt><dd>${esc(v || '—')}</dd></div>`;
    const kind = u.siteAdmin ? 'Site yöneticisi' : u.granted ? u.tag || 'Yetkili' : u.eduKind === 'personel' ? 'Personel' : u.eduKind === 'sponsor' ? 'Sponsor' : u.grad ? 'Mezun' : 'Öğrenci';
    UI.adm.member = u;
    openModal({ title: 'Üye bilgisi', body: `<div class="stack">
      <div><b style="font-size:18px">${esc(u.name)}</b> <span class="badge ${u.emailVerified ? 'green' : 'amber'}">${u.emailVerified ? 'Doğrulandı' : 'Doğrulanmadı'}</span><div class="small muted">@${esc(u.username)} · ${kind}</div></div>
      <dl class="kv">${row('E-posta', u.email)}${row('Telefon', u.phone)}${row('Öğrenci no', u.studentNo)}${row('Bölüm', u.dept)}${row('Şehir', u.city)}${u.grad ? row('Mezuniyet yılı', u.gradYear) : ''}${row('Kayıt tarihi', day(u.created))}${row('Son giriş', day(u.lastLogin))}
      ${row('Topluluklar', u.communities.map((c) => name(c.id) + (c.status === 'pending' ? ' (onay bekliyor)' : '')).join(', '))}${row('Görevler', Object.keys(u.roles).map((c) => `${name(c)} (${ROLE[u.roles[c]] || u.roles[c]})`).join(', '))}
      ${u.granted ? row('Tag', u.tag || 'Yok') + row('Yetkiler', V.permText(u.perms)) : ''}${row('Gönderi', String(n.posts))}${row('Katıldığı etkinlik', String(n.events))}${row('Yaptığı şikâyet', String(n.reports))}</dl>
      ${u.note ? `<div><b class="small">Kayıt notu</b><p class="small" style="margin:4px 0 0;overflow-wrap:anywhere">${esc(u.note)}</p></div>` : ''}</div>`, foot: `<button class="btn" data-action="close-modal">Kapat</button>${K.can('grant') && !u.siteAdmin && u.eduKind !== 'sponsor' && u.emailVerified ? `<button class="btn" data-action="adm-perms" data-id="${u.id}">${icon('shield', 'ico-sm')}Yetkiler</button>` : ''}${u.siteAdmin || !K.can('profile') ? '' : `<button class="btn btn-primary" data-action="adm-profile">${icon('edit', 'ico-sm')}Profili düzenle</button>`}` });
  };
  /* Yetkiler: kişiye tag ve ek yetki ("grant" yetkisi), topluluğa danışman / lider ("roles" yetkisi) */
  let pm = null;   // açık yetki penceresi: { tags, extra, mine }
  A['adm-perms'] = async (el) => {
    el.disabled = true;
    const [res, over] = await Promise.all([window.Sync.admin('user', { user: +el.dataset.id }), window.Sync.admin('overview')]);
    el.disabled = false;
    if (!res.ok || !over.ok) return toast(res.error || over.error, 'info');
    UI.adm.over = over;
    const u = res.user, roles = Object.keys(u.roles).filter((c) => C(c)), boss = K.siteAdmin();
    if (u.siteAdmin) return toast('Site yöneticisi zaten bütün yetkilere sahip', 'info');
    if (u.eduKind === 'sponsor') return toast('Sponsor hesabına yetki verilemez', 'info');
    if (!u.emailVerified) return toast('Önce üyenin e-postasını doğrulaması gerekiyor', 'info');
    // Tag verme yetkisi olan, yalnızca kendi yetkilerini aşmayanları verebilir (sunucu da denetler)
    const mine = (k) => boss || (k !== 'grant' && K.can(k));
    if (u.username === window.Auth.account().username || !(u.perms || []).every(mine)) return toast('Bu kişinin yetkilerini yalnızca site yöneticisi değiştirebilir', 'info');
    const tags = over.access.live.tags.filter((t) => t.perms.every(mine));
    pm = { tags, extra: new Set(u.extra || []), mine };
    const now = !u.granted ? 'off' : u.tagId || 'none';
    openModal({ title: 'Tag ve yetkiler', form: 'adm-perms', formAttrs: `data-id="${u.id}"`, body: `<div><b style="font-size:18px">${esc(u.name)}</b><div class="small muted" style="overflow-wrap:anywhere">@${esc(u.username)} · ${esc(u.email)}</div></div>
      <div class="field"><label for="ap-tag">Tag</label><select class="select" id="ap-tag" name="tag" data-change="adm-tag">${[['off', 'Yetkisi yok'], ...tags.map((t) => [t.id, t.name]), ['none', 'Tagsız · paneli izler + aşağıdakiler']].map(([v, l]) => `<option value="${esc(v)}" ${v === now ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${over.access.live.tags.length ? '' : '<span class="xs muted">Taglar, yetki formu onaylanınca burada çıkar.</span>'}</div>
      <div><b class="small">Yetkileri</b><p class="xs muted" style="margin:2px 0 0">Tagdan gelenler kilitlidir; bu kişiye özel ek yetki açabilirsin.</p><div id="ap-list">${permRows(now)}</div></div>
      ${roles.length ? `<p class="small muted">Topluluk görevleri: ${roles.map((c) => `${esc(C(c).name)} (${{ advisor: 'danışman', leader: 'lider', moderator: 'moderatör' }[u.roles[c]]})`).join(', ')}</p>` : ''}`,
      foot: '<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>' });
  };
  function permRows(v) {
    const t = pm.tags.find((x) => x.id === v), base = t ? t.perms : v === 'none' ? ['look'] : [];
    const needs = v !== 'off' && [...pm.extra].some((k) => !V.NO_LOOK.includes(k));
    return V.PERMS.filter(([k]) => pm.mine(k)).map(([k, l, d]) => {
      const auto = base.includes(k) || k === 'look', on = v !== 'off' && (base.includes(k) || pm.extra.has(k) || (k === 'look' && needs));
      return `<div class="setting-row"><div><b>${l}</b><span class="muted">${d}</span></div><label class="switch"><input type="checkbox" value="${k}" data-change="adm-perm" ${on ? 'checked' : ''} ${auto || v === 'off' ? 'disabled' : ''} aria-label="${l}"><span></span></label></div>`;
    }).join('');
  }
  /* Yetki formu (Yönetici paneli → Yetkiler) */
  const accDraw = () => { UI.access.dirty = true; render({ keepScroll: true }); };
  const accBar = () => { const b = $('#acc-bar'); if (b) setHTML(b, V.accessBar()); };
  const accSend = async (op, body, msg) => {
    const res = await window.Sync.admin(op, body);
    if (!res.ok) {
      toast(res.error, 'info');
      if (res.status === 409) { UI.access = null; const o = await window.Sync.admin('overview'); if (o.ok) UI.adm.over = o; closeModal(); render({ keepScroll: true }); }
      return false;
    }
    UI.access = null; UI.adm.over = res; UI.adm.users = null;
    render({ keepScroll: true }); if (msg) toast(msg);
    return true;
  };
  const accSave = (msg) => { const x = V.accessForm(); return accSend('access-save', { rev: x.rev, tags: x.tags, roles: x.roles }, msg); };
  A['acc-reset'] = () => { UI.access = null; render({ keepScroll: true }); };
  A['acc-save'] = async (el) => { el.disabled = true; if (!(await accSave('Kaydedildi · site yöneticisinin onayını bekliyor'))) el.disabled = false; };
  A['acc-ok'] = async (el) => {
    if (!V.accessForm()) return;
    el.disabled = true;
    if (UI.access.dirty && !(await accSave())) { el.disabled = false; return; }
    const diff = V.accessDiff(), rev = V.accessForm().rev;
    el.disabled = false;
    if (!diff.length) return toast('Geçerli düzenle aynı; değişen bir şey yok', 'info');
    openModal({ title: 'Yetkileri onayla', body: `<p class="small" style="margin:0">Onayladığın anda herkes için geçerli olur:</p><div class="list">${diff.map(([n, c, w, t]) => `<div class="list-item"><div class="grow stack" style="gap:4px;min-width:0"><div class="row" style="gap:6px;flex-wrap:wrap"><b>${esc(n)}</b><span class="badge ${c}">${w}</span></div><span class="small">${esc(t)}</span></div></div>`).join('')}</div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary" data-action="acc-approve" data-rev="${rev}">${icon('check', 'ico-sm')}Onayla ve aktifleştir</button>` });
  };
  A['acc-approve'] = async (el) => {
    el.disabled = true;
    if (await accSend('access-ok', { rev: +el.dataset.rev }, 'Yetkiler aktif')) { closeModal(); window.Sync.load(true); } else el.disabled = false;
  };
  A['acc-ready'] = () => {
    const x = V.accessForm(); if (!x) return;
    const add = V.readyLeft(x).slice(0, 10 - x.tags.length); if (!add.length) return toast('En fazla 10 tag olabilir', 'info');
    add.forEach(([id, name, perms]) => x.tags.push({ id, name, perms: perms.split(' ') }));
    accDraw(); toast(add.map((t) => t[1]).join(', ') + ' eklendi; tiklerini kontrol edip kaydet');
  };
  A['acc-del'] = (el) => {
    const x = V.accessForm(), t = x && x.tags.find((y) => y.id === el.dataset.id); if (!t) return;
    x.tags = x.tags.filter((y) => y !== t); accDraw(); toast(`“${t.name}” kaldırıldı; onaylanınca geçerli olur`);
  };
  A['acc-name'] = (el) => {
    const x = V.accessForm(), t = x && x.tags.find((y) => y.id === el.dataset.id); if (!t) return;
    openModal({ title: 'Tag adı', form: 'acc-name', formAttrs: `data-id="${esc(t.id)}"`, body: `<div class="field"><label for="acc-nm">Ad</label><input class="input" id="acc-nm" name="name" maxlength="24" value="${esc(t.name)}" autocomplete="off"></div>`, foot: '<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Tamam</button>' });
  };
  A['adm-comm-roles'] = (el) => {
    const c = C(el.dataset.id); if (!c || !UI.adm.over || !K.can('roles')) return;
    const adv = UI.adm.over.advisors.filter((y) => y.community === c.id), lead = c.admins.map(U).filter(Boolean);
    openModal({ title: c.name, body: `<div class="stack">
      <div><b>Danışman hoca</b>${adv.map((y) => `<div class="row" style="gap:8px;margin-top:8px"><span class="grow" style="min-width:0"><span class="small">${esc(y.name)}</span><span class="xs muted" style="display:block;overflow-wrap:anywhere">${esc(y.email)}</span></span><button class="btn btn-sm" data-action="adm-advisor-off" data-id="${c.id}" data-email="${esc(y.email)}" data-name="${esc(y.name)}">Kaldır</button></div>`).join('') || '<div class="small muted">Atanmadı</div>'}</div>
      <form data-form="adm-advisor" data-id="${c.id}" novalidate><label class="label" for="aa-mail">Danışman ekle</label><div class="row" style="gap:8px;flex-wrap:wrap"><input class="input grow" id="aa-mail" name="email" type="email" maxlength="254" autocomplete="off" placeholder="ad@uludag.edu.tr" style="min-width:180px"><button class="btn">Ekle</button></div><span class="xs muted">Hoca önce bu e-postayla siteye kaydolmalı.</span></form>
      <div style="border-top:1px solid var(--border);padding-top:14px"><b>Lider</b><div class="small ${lead.length ? '' : 'muted'}">${lead.length ? lead.map((u) => esc(u.name)).join(', ') : 'Atanmadı'}</div></div>
      <form class="lead-form" data-form="lead-assign" data-id="${c.id}" novalidate><label class="label" for="al-no">Lideri öğrenci numarasıyla ata</label><div class="row" style="gap:8px;flex-wrap:wrap"><input class="input grow" id="al-no" name="no" maxlength="15" inputmode="numeric" autocomplete="off" placeholder="Ör. 21360890" style="min-width:180px"><button class="btn">Lider yap</button></div><span class="xs muted">Önce kişiyi gösterip onayını isteriz. Eski lider moderatör olarak kalır.</span></form></div>`,
      foot: '<button class="btn" data-action="close-modal">Kapat</button>' });
  };
  A['adm-user-del'] = (el) => {
    const u = ((UI.adm.users || {}).users || []).find((x) => x.id === +el.dataset.id); if (!u) return;
    confirmModal({ title: 'Üyeyi sil', text: `<b>${esc(u.name)}</b> (${esc(u.email)}) hesabı; gönderileri, mesajları, fotoğrafları ve üyelikleriyle birlikte kalıcı olarak silinir. Bu işlem geri alınamaz.`, ok: 'Kalıcı olarak sil', danger: true, onOk: async () => {
      const res = await window.Sync.admin('user-del', { user: u.id });
      if (!res.ok) return toast(res.error, 'info');
      if (UI.adm.users && UI.adm.users.users.length === 1 && UI.adm.page) UI.adm.page--;
      UI.adm.users = UI.adm.over = UI.adm.comms = UI.adm.comm = UI.adm.sponsors = null; UI.adm.error = '';
      window.Sync.load(true); render({ keepScroll: true }); toast('Üye silindi');
    } });
  };
  A['adm-advisor-off'] = (el) => confirmModal({ title: 'Danışmanlığı kaldır', text: `<b>${esc(el.dataset.name)}</b> artık <b>${esc(C(el.dataset.id).name)}</b> topluluğunu yönetemez. Hesabı silinmez.`, ok: 'Kaldır', danger: true, onOk: async () => {
    const res = await window.Sync.admin('advisor', { community: el.dataset.id, email: el.dataset.email, on: false });
    if (!res.ok) return toast(res.error, 'info');
    UI.adm.over = res; render({ keepScroll: true }); toast('Danışmanlık kaldırıldı');
  } });
  A['enter-demo'] = (el) => {
    const r = el.dataset.role || 'uye';
    if (K.mode === 'account') return window.Auth.switchToDemo(r);
    state.onboarded = true; state.role = r; save(); location.hash = '#/akis'; toast(`${K.ROLES[state.role].label} olarak demoya girildi`);
  };
  A['reset-demo'] = () => confirmModal(K.mode === 'account'
    ? { title: 'Hesap verilerini sıfırla', text: 'Gönderilerin, mesajların ve ayarların ilk haline döner. Hesabın ve şifren silinmez.', ok: 'Sıfırla', danger: true, onOk: K.reset }
    : { title: 'Demoyu sıfırla', text: 'Yaptığın tüm değişiklikler silinecek ve demo ilk haline dönecek.', ok: 'Sıfırla', danger: true, onOk: K.reset });

  /* ---------- hesap ---------- */
  A.logout = () => window.Auth.logout();
  A['sample-login'] = () => {
    const f = $('[data-form="login"]');
    const res = window.Auth.loginSample(!!(f && f.remember.checked));
    if (!res.ok) toast(res.error, 'info');
  };
  A['toggle-pw'] = (el) => {
    const inp = document.getElementById(el.dataset.for); if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    el.setAttribute('aria-pressed', String(show));
    el.setAttribute('aria-label', show ? 'Şifreyi gizle' : 'Şifreyi göster');
    setHTML(el, icon(show ? 'eyeOff' : 'eye', 'ico-sm'));
  };
  A['forgot-password'] = () => {
    const f = $('[data-form="login"]');
    openModal({ title: 'Şifremi unuttum', body: `<form class="stack" id="fp-form" data-form="forgot" novalidate><p style="margin:0">Hesabının e-postasını ya da kullanıcı adını yaz; kayıtlı adresine 6 haneli bir kod gönderelim.</p><div class="field"><label for="fp-id">E-posta veya kullanıcı adı</label><input class="input" id="fp-id" name="id" autocomplete="username" maxlength="254" autocapitalize="none" spellcheck="false" value="${esc(f ? f.id.value.trim() : '')}" aria-describedby="fp-id-err"><span class="field-error" id="fp-id-err" role="alert"></span></div></form>`, foot: '<button class="btn btn-ghost" data-action="close-modal">Vazgeç</button><button class="btn btn-primary" form="fp-form">Kod gönder</button>' });
  };
  A['show-record'] = () => openModal({ title: 'Saklanan hesap kaydı', body: `<p class="small muted">Sunucuda tutulan hesap kaydının sana gösterilen kısmı. Şifren sunucuda yalnızca tuzlu bir özet olarak saklanır; özet tarayıcıya hiçbir zaman gönderilmez.</p><div class="table-wrap"><pre class="code">${esc(JSON.stringify(window.Auth.record(), (k, v) => (['created', 'lastLogin', 'prevLogin', 'lockUntil', 'pwChanged'].includes(k) && v ? new Date(v).toLocaleString('tr-TR') : v), 2))}</pre></div>`, foot: '<button class="btn btn-primary" data-action="close-modal">Kapat</button>' });

  A.compose = (el) => openComposer({ type: el.dataset.type, community: el.dataset.community, pick: !!el.dataset.pick, feeling: !!el.dataset.feeling });
  A['cs-type'] = (el) => { cs.type = el.dataset.value; if (cs.type !== 'post' && !canTarget(cs.type, cs.target)) cs.target = firstTarget(cs.type); if (cs.type === 'post') cs.target = ''; cs.visibility = cs.type === 'announcement' ? annVis(cs.target) : 'Herkese açık'; renderComposer(); };
  A['cs-ev-cover-del'] = () => { cs.ev.cover = ''; cs.ev.coverFile = null; cs.ev.coverKey = ''; renderComposer(); };
  A['cs-form'] = (el) => { cs.ev.formMode = el.dataset.value; renderComposer(); };
  A['cs-q-add'] = () => { if (cs.ev.form.questions.length >= 15) return; cs.ev.form.questions.push({ label: '', type: 'text', options: '', required: false }); renderComposer(); setTimeout(() => { const ins = $$('.q-row input[data-csq$=":label"]'); ins[ins.length - 1]?.focus(); }, 30); };
  A['cs-q-del'] = (el) => { cs.ev.form.questions.splice(+el.dataset.i, 1); renderComposer(); };
  A['cs-tag'] = (el) => {
    const ta = $('#cs-text'), t = el.dataset.value; if (!cs || !ta) return;
    if (el.getAttribute('aria-pressed') === 'true') cs.text = cs.text.replace(/\s?#([\p{L}\p{N}_]{2,40})/gu, (m, x) => (K.fold(x) === K.fold(t) ? '' : m)).trimStart();
    else { const n = cs.text + (cs.text && !/\s$/.test(cs.text) ? ' ' : '') + '#' + t + ' '; if (n.length > 1000) return toast('Metin sınırı doldu', 'info'); cs.text = n; }
    ta.value = cs.text; csTextChanged();
  };
  /* ---------- ilgi alanları ---------- */
  async function saveInterests(list, msg) {
    if (window.Sync.active()) { const d = await window.Sync.prefs({ interests: list }); if (!d.ok) return toast(d.error, 'info'); }
    state.interests = list; closeModal(); refresh(); if (msg) toast(msg);
  }
  const INT_MAX = 12;
  const intBox = (t, on) => `<label class="chip int-chip"><input type="checkbox" class="sr-only" name="t" value="${esc(t)}" ${on ? 'checked' : ''}>${esc(cap(t))}</label>`;
  A.interests = () => {
    const own = K.interests(), rest = K.TOPICS.map((x) => x.tag).filter((t) => !own.some((o) => K.fold(o) === K.fold(t)));
    openModal({ title: 'İlgi alanların', form: 'interests', body: `<p class="small muted" style="margin:0">Seçtiklerin akışında ve Keşfet’te önce görünür. Başka üyeler görmez. En fazla ${INT_MAX}.</p><div class="row" id="int-list" style="flex-wrap:wrap;gap:8px">${own.map((t) => intBox(t, true)).join('')}${rest.map((t) => intBox(t, false)).join('')}</div>
      <div class="field"><label for="int-new">Listede yoksa kendin ekle</label><div class="row" style="gap:8px"><input class="input grow" id="int-new" name="extra" maxlength="30" autocomplete="off" placeholder="Ör. dalış"><button type="button" class="btn" data-action="int-add">${icon('plus', 'ico-sm')}Ekle</button></div></div>`,
      foot: '<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>' });
  };
  A['interests-skip'] = () => saveInterests([]);
  // Yazılan konu listeye seçili eklenir; geçersizse false döner
  function addInterest() {
    const i = $('#int-new'), v = K.lower(i.value).replace(/[\s#]+/g, ''); if (!v) return true;
    if (!/^[\p{L}\p{N}_]{2,30}$/u.test(v)) { toast('Yalnızca harf ve rakam kullan (2–30 karakter)', 'info'); return false; }
    const old = $$('#int-list input').find((x) => K.fold(x.value) === K.fold(v));
    if (old) old.checked = true; else K.appendHTML($('#int-list'), intBox(v, true));
    i.value = ''; return true;
  }
  A['int-add'] = () => { addInterest(); };
  A['discover-topic'] = (el) => { UI.discover.topic = el.dataset.value; render({ keepScroll: true }); };
  A['cs-toggle'] = (el) => { cs[el.dataset.key] = !cs[el.dataset.key]; renderComposer(); };
  A['cs-feel'] = (el) => { cs.feeling = cs.feeling === el.dataset.value ? '' : el.dataset.value; renderComposer(); };
  A['cs-remove-media'] = (el) => { cs.media.splice(+el.dataset.i, 1); renderComposer(); };
  A['cs-sample'] = () => { const pool = ['mountain', 'camp', 'forest', 'sea', 'coffee', 'music', 'bike', 'city']; cs.media.push({ scene: pool[Math.floor(Math.random() * pool.length)] }); renderComposer(); };
  A['cs-draft'] = () => { if (!cs.text.trim() && !cs.media.length) return toast('Boş taslak kaydedilemez.', 'info'); const d = { ...cs }; delete d.draftIndex; d.media = (d.media || []).filter((m) => !m.file); state.drafts.unshift(JSON.parse(JSON.stringify(d))); if (window.Sync.active()) { state.drafts.length = Math.min(3, state.drafts.length); pushDrafts(); } save(); closeModal(); toast('Taslak kaydedildi'); };
  A['cs-load-draft'] = () => { cs = { ...cs, ...JSON.parse(JSON.stringify(state.drafts[0])), draftIndex: 0 }; if (cs.type === 'post' && cs.target && !K.canPostIn(C(cs.target))) cs.target = ''; if (!allowedTypes().includes(cs.type)) cs.type = 'post'; renderComposer(); };

  // Beğenenler: örnek veride beğenen listesi tutulmadığı için gönderiye göre sabit bir sırayla üyelerden seçilir
  A['show-likes'] = (el) => {
    const p = post(el.dataset.id); if (!p) return;
    // Sunucu beğenenlerin adını göndermez: uydurma liste yerine yalnızca sayı gösterilir
    if (window.Sync.isServerPost(p)) return openModal({ title: 'Beğenenler', body: `<p>${p.likes ? `Bu gönderiyi <b>${num(p.likes)}</b> kişi beğendi${p.liked ? '; biri sensin' : ''}.` : 'Bu gönderiyi henüz kimse beğenmedi.'}</p>`, foot: '<button class="btn btn-primary" data-action="close-modal">Kapat</button>' });
    const seed = [...p.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const others = Object.values(state.users).filter((u) => u.id !== state.me)
      .map((u, i) => ({ u, k: (seed * (i + 3) * 2654435761) >>> 0 })).sort((a, b) => a.k - b.k).map((x) => x.u);
    const shown = (p.liked ? [me()] : []).concat(others.slice(0, Math.max(0, Math.min(p.likes - (p.liked ? 1 : 0), others.length))));
    const rest = p.likes - shown.length;
    const isFriend = (id) => state.connections.friends.includes(id);
    openModal({
      title: `Beğenenler <span class="muted small">${num(p.likes)}</span>`,
      body: `<ul class="likers">${shown.map((u) => `<li><a class="liker" href="#/kisi/${u.id}" data-action="close-modal">${avatar({ ...u, kind: 'user' }, 'md')}<span class="grow"><b>${u.id === state.me ? 'Sen' : esc(u.name)}</b><span>@${esc(u.handle)} · ${esc(u.city || '')}${u.id !== state.me && isFriend(u.id) ? ' · Takip ediyorsun' : ''}</span></span><span class="like-dot" aria-hidden="true">${icon('heart')}</span></a></li>`).join('')}</ul>
        ${rest > 0 ? `<p class="small muted likers-more">ve ${num(rest)} kişi daha beğendi</p>` : ''}`,
      foot: '<button class="btn btn-primary" data-action="close-modal">Kapat</button>'
    });
  };
  A.like = (el) => {
    const p = post(el.dataset.id); p.liked = !p.liked; p.likes += p.liked ? 1 : -1; rerenderPost(p.id);
    // Sunucudaki gönderi: beğeni herkes için kaydedilir; olmazsa geri alınır
    if (window.Sync.isServerPost(p) && window.Sync.active()) window.Sync.like(p, p.liked).then((d) => { if (!d.ok) { p.liked = !p.liked; p.likes += p.liked ? 1 : -1; toast(d.error, 'info'); } rerenderPost(p.id); });
  };
  A.save = (el) => { const p = post(el.dataset.id); p.saved = !p.saved;
    if (p.srv && window.Sync.active()) { state.srvSaved = (state.srvSaved || []).filter((x) => x !== p.id); if (p.saved) state.srvSaved.push(p.id); state.srvSaved = state.srvSaved.slice(-200); window.Sync.prefs({ saved: state.srvSaved }); }
    rerenderPost(p.id); toast(p.saved ? 'Kaydedilenlere eklendi' : 'Kaydedilenlerden çıkarıldı'); };
  A.share = (el) => { const p = post(el.dataset.id); if (!p.srv) p.shares++; copy(location.href.split('#')[0] + '#/akis'); rerenderPost(p.id); toast('Gönderi bağlantısı kopyalandı'); };
  A['copy-link'] = (el) => { copy(location.href.split('#')[0] + (el.dataset.href || '#/akis')); toast('Bağlantı kopyalandı'); };
  const pushHidden = () => { if (window.Sync.active()) window.Sync.prefs({ hidden: state.hiddenPosts.filter((x) => /^s\d+$/.test(x)).slice(-200) }); };
  A['hide-post'] = (el) => { state.hiddenPosts.push(el.dataset.id); pushHidden(); rerenderPost(el.dataset.id); };
  A['unhide-post'] = (el) => { state.hiddenPosts = state.hiddenPosts.filter((x) => x !== el.dataset.id); pushHidden(); rerenderPost(el.dataset.id); };
  A['edit-post'] = (el) => openComposer({ editId: el.dataset.id });
  A['delete-post'] = (el) => confirmModal({ title: 'Gönderiyi sil', text: 'Bu gönderi kalıcı olarak silinecek. Bu işlem geri alınamaz.', ok: 'Sil', danger: true, onOk: async () => {
    const p = post(el.dataset.id);
    if (p && window.Sync.isServerPost(p) && window.Sync.active()) { const d = await window.Sync.deletePost(p); if (!d.ok) return toast(d.error, 'info'); }
    state.posts = state.posts.filter((x) => x.id !== el.dataset.id); refresh(); toast('Gönderi silindi');
  } });
  A['comm-settings'] = (el) => { if (!K.roleCan(el.dataset.id, 'posting')) return; UI.adminComm = el.dataset.id; location.hash = '#/yonetim?tab=ayarlar'; };
  A['mod-remove-post'] = (el) => confirmModal({ title: 'Gönderiyi kaldır', text: 'Gönderi topluluktan kalıcı olarak kaldırılacak ve paylaşan kişiye bildirim gidecek. İşlem denetim kayıtlarına eklenir.', ok: 'Gönderiyi kaldır', danger: true, onOk: () => { const p = state.posts.find((x) => x.id === el.dataset.id); if (!p || !p.community || !K.manages(p.community)) return; const who = entity(p.author)?.name || 'Bir üye'; state.posts = state.posts.filter((x) => x !== p); state.audit.push({ ts: Date.now(), who: state.me, text: `${who} kişisinin gönderisi kaldırıldı (${C(p.community).name})` }); refresh(); toast('Gönderi kaldırıldı'); } });
  let reportShot = '';
  A.report = (el) => {
    reportShot = '';
    const kind = el.dataset.kind;
    const reasons = ['Spam veya yanıltıcı', 'Taciz / nefret söylemi', 'Sahte hesap', 'Telif ihlali', 'Kişisel veri paylaşımı', 'Diğer'];
    const p = kind === 'Gönderi' ? post(el.dataset.id) : null;
    const cv = kind === 'Sohbet' ? state.conversations.find((x) => x.id === el.dataset.id) : null;
    const ms = kind === 'Mesaj' ? state.conversations.flatMap((x) => x.messages).find((x) => String(x.id) === el.dataset.id) : null;   // sohbetteki tek mesaj
    if (kind === 'Mesaj' && !ms) return;
    const target = kind === 'Profil' ? U(el.dataset.id) : cv && cv.kind === 'user' ? U(cv.with) : null;
    // Şikâyet ilgili topluluğun liderine ve site yöneticisine düşer: gönderide topluluk bellidir, üye şikâyetinde seçilir
    const comms = Object.values(state.communities).filter((c) => c.joined || K.MANAGED.includes(c.id) || (target && (c.moderators.includes(target.id) || c.admins.includes(target.id))));
    const commSel = ms || (p && p.community) ? '' : `<div class="field"><label for="rp-comm">Hangi toplulukla ilgili?</label><select class="select" id="rp-comm" name="comm">${comms.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}<option value="">Topluluktan bağımsız (yalnızca site yönetimi)</option></select><span class="xs muted">Şikâyet bu topluluğun liderine ve site yöneticisine iletilir.</span></div>`;
    openModal({ title: target ? `${esc(target.name)} kişisini şikâyet et` : `${esc(kind)} bildir`, form: 'report', formAttrs: `data-kind="${esc(kind)}" data-id="${esc(el.dataset.id)}"${target ? ` data-user="${esc(target.id)}"` : ''}`,
      body: `${ms ? `<div class="rep-msg"><p>${esc(ms.text || (ms.pdf ? ms.file : 'Fotoğraf'))}</p></div><p class="small muted">Site yönetimi yalnızca bu mesajı görür; sohbetin geri kalanı gizli kalır. Kimliğin mesajı yazan kişiye gösterilmez.</p>` : '<p class="small muted">Kimliğin şikâyet edilen kişiye gösterilmez. Topluluk lideri ve site yönetimi öncelik ve risk sınıfına göre inceler.</p>'}<div class="radio-list" role="radiogroup" aria-label="Bildirme nedeni">${reasons.map((x, i) => `<label class="radio-item"><input type="radio" name="reason" value="${x}" ${i === 0 ? 'checked' : ''}>${x}</label>`).join('')}</div>${commSel}<div class="field"><label for="rp-note">Ne oldu? ${target ? '' : '<span class="muted">(isteğe bağlı)</span>'}</label><textarea class="textarea" id="rp-note" name="note" maxlength="500" style="min-height:80px"></textarea></div>
        <div class="field"><span class="label">Ekran görüntüsü <span class="muted">(isteğe bağlı)</span></span><div id="rp-shot-box" class="rp-shot-box"><label class="btn btn-sm" style="align-self:flex-start">${icon('image', 'ico-sm')}Ekran görüntüsü ekle<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="report-shot"></label></div><span class="xs muted">JPG, PNG ya da WebP · en fazla 10 MB. Konum gibi gizli bilgiler silinir.</span></div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-danger">${target ? 'Şikâyet et' : 'Bildir'}</button>` });
  };
  A['report-shot-del'] = () => { reportShot = ''; const b = $('#rp-shot-box'); if (b) setHTML(b, `<label class="btn btn-sm" style="align-self:flex-start">${icon('image', 'ico-sm')}Ekran görüntüsü ekle<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="report-shot"></label>`); };
  A['report-shot'] = (el) => { const r = state.reports.find((x) => x.id === el.dataset.id); if (r && K.safePhoto(r.shot)) openLightbox([{ src: r.shot, alt: 'Şikâyet ekran görüntüsü', caption: r.target }], 0); };
  A.lightbox = (el) => { const p = post(el.dataset.post); openLightbox(p.media.map((m) => ({ ...m, caption: entity(p.author)?.name })), +el.dataset.i); };
  A['lightbox-gallery'] = (el) => openLightbox(window.Views.V.galleryList(), +el.dataset.i);
  A['lightbox-scene'] = (el) => openLightbox([{ scene: el.dataset.scene, caption: 'Medya' }], 0);
  A['lb-prev'] = () => { lb.i = (lb.i - 1 + lb.items.length) % lb.items.length; renderLightbox(); };
  A['lb-next'] = () => { lb.i = (lb.i + 1) % lb.items.length; renderLightbox(); };

  A['open-story'] = (el) => openStory(el.dataset.id);
  // Hikâye kapalıyken (sv=null) eski düğmelere gelen tıklamalar yok sayılır
  A['story-next'] = () => { if (sv) storyNext(); }; A['story-prev'] = () => { if (sv) storyPrev(); }; A['story-pause'] = () => { if (sv) storyPause(); }; A['story-close'] = closeStory;
  A['story-mute'] = (el) => { const s = state.stories.find((x) => x.id === el.dataset.id); if (!s || !sv) return; s.muted = !s.muted; save(); toast(s.muted ? 'Hikâye sessize alındı; listenin sonunda gösterilecek' : 'Sessiz kaldırıldı'); renderStory(); };
  A['story-hide'] = (el) => { const s = state.stories.find((x) => x.id === el.dataset.id); if (!s) return; s.hidden = true; save(); closeStory(); toast('Bu topluluğun hikâyeleri gizlendi'); };

  A.join = (el) => {
    const c = C(el.dataset.id);
    if (window.Sync.onCommunity(c.id)) return window.Sync.join(c.id).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast(c.joined ? `${c.name} topluluğuna katıldın` : 'Katılma isteğin yöneticiye iletildi'); });
    joinLocal(c);
  };
  const joinLocal = (c) => { if (c.type === 'Herkese açık') { c.joined = true; c.members++; toast(`${c.name} topluluğuna katıldın`); } else { c.requested = true; toast('Katılma isteğin yöneticiye iletildi'); } refresh(); };
  A['cancel-request'] = (el) => {
    if (window.Sync.onCommunity(el.dataset.id)) return window.Sync.withdraw(el.dataset.id).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); if (d.state === 'member') toast('İsteğin bu arada onaylanmış; artık topluluğun üyesisin', 'info'); else toast('İstek geri çekildi'); });
    C(el.dataset.id).requested = false; refresh(); toast('İstek geri çekildi');
  };
  // Etkinlik kaydı onay beklerken geri çekme (kayıt formuyla gönderilenler dahil)
  A['req-event'] = (el) => {
    const e = E(el.dataset.id), req = e && K.myRequest(e); if (!req || req.status !== 'pending') return refresh();
    confirmModal({ title: 'İsteği geri çek', text: `<b>${esc(e.title)}</b> için gönderdiğin katılım isteği geri çekilsin mi?${e.form ? ' Forma yazdığın yanıtlar da silinir.' : ''} İstersen sonra yeniden başvurabilirsin.`, ok: 'Geri çek', onOk: async () => {
      if (window.Sync.onEvent(e.id)) { const d = await window.Sync.rsvp(e.id, ''); if (!d.ok) return toast(d.error, 'info'); }
      else e.responses = e.responses.filter((x) => x !== req);
      refresh(); toast('Katılım isteğin geri çekildi');
    } });
  };
  A.leave = (el) => { const c = C(el.dataset.id); confirmModal({ title: 'Topluluktan ayrıl', text: `<b>${esc(c.name)}</b> topluluğundan ayrılmak istediğine emin misin? Gönderileri artık akışında görmeyeceksin.`, ok: 'Ayrıl', danger: true, onOk: async () => {
    if (window.Sync.onCommunity(c.id)) { const d = await window.Sync.leave(c.id); if (!d.ok) return toast(d.error, 'info'); }
    else { c.joined = false; c.members--; }
    refresh(); toast('Gruptan ayrıldın');
  } }); };
  A['follow-page'] = (el) => { const p = P(el.dataset.id); p.following = !p.following; p.followers += p.following ? 1 : -1; refresh(); toast(p.following ? `${p.name} takip ediliyor` : 'Takipten çıkıldı'); };
  A.rsvp = (el) => {
    const e = E(el.dataset.id); if (!e) return;
    if (el.dataset.kind !== 'going') {
      if (window.Sync.onEvent(e.id) && !e.attending) return window.Sync.rsvp(e.id, e.interested ? '' : 'interested').then((d) => { if (!d.ok) return toast(d.error, 'info'); toast(e.interested ? 'İlgilendiğin etkinliklere eklendi' : 'İlgi kaldırıldı'); refresh(); });
      e.interested = !e.interested; toast(e.interested ? 'İlgilendiğin etkinliklere eklendi' : 'İlgi kaldırıldı'); return refresh();
    }
    if (e.start < Date.now()) return toast('Etkinlik tamamlandı', 'info');
    if (!e.attending && !K.myRequest(e) && !K.canJoinEvent(e)) return toast(`Bu etkinlik yalnızca ${e.communities.map((id) => C(id)?.name).filter(Boolean).join(' ve ')} üyelerine açık`, 'info');
    const req = K.myRequest(e);
    const full = +e.capacity > 0 && e.going >= e.capacity;
    if (e.form && req) return toast(req.status === 'pending' ? 'Kaydın onay bekliyor' : req.status === 'rejected' ? 'Bu etkinlik için kaydın onaylanmadı' : 'Kayıt formunu gönderdin; katılımın kayıtlı', 'info');
    if (!e.attending && e.form) return full ? toast('Kontenjan dolu', 'info') : A['form-open'](el);
    if (!e.attending && K.needsApproval(e)) {
      if (req && req.status === 'rejected') return toast('Bu etkinlik için isteğin onaylanmadı', 'info');
      if (window.Sync.onEvent(e.id)) {
        if (req && req.status === 'pending') return window.Sync.rsvp(e.id, '').then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast('Katılım isteğin geri çekildi'); });
        if (full) return toast('Kontenjan dolu', 'info');
        return window.Sync.rsvp(e.id, 'going', { name: me().name, email: window.Auth.account()?.email || '' }).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast(d.mine === 'pending' ? 'Katılım isteğin gönderildi · topluluk onaylayınca kesinleşecek' : 'Katılımın kaydedildi'); });
      }
      if (req && req.status === 'pending') { e.responses = e.responses.filter((x) => x !== req); refresh(); return toast('Katılım isteğin geri çekildi'); }
      if (full) return toast('Kontenjan dolu', 'info');
      const m = me(); e.responses = e.responses || [];
      if (req) e.responses = e.responses.filter((x) => x !== req);
      e.responses.push({ id: uid('r'), user: state.me, ts: Date.now(), status: 'pending', a: { name: m.name, email: K.mode === 'account' ? (window.Auth.account()?.email || '') : '' } });
      e.interested = false; refresh();
      return toast('Katılım isteğin gönderildi · topluluk onaylayınca kesinleşecek');
    }
    if (!e.attending && full) return toast('Kontenjan dolu', 'info');
    if (window.Sync.onEvent(e.id)) return window.Sync.rsvp(e.id, e.attending ? '' : 'going').then((d) => { if (!d.ok) return toast(d.error, 'info'); toast(e.attending ? 'Katılımın kaydedildi · 1 gün önce hatırlatılacak' : 'Katılım iptal edildi'); refresh(); });
    e.attending = !e.attending; e.going = Math.max(0, e.going + (e.attending ? 1 : -1));
    if (e.attending) e.interested = false;
    else if (req) e.responses = e.responses.filter((x) => x !== req);   // iptal edilen onaylı istek: yeniden istenebilir
    toast(e.attending ? 'Katılımın kaydedildi · 1 gün önce hatırlatılacak' : 'Katılım iptal edildi');
    refresh();
  };
  // Kayıt formunu doldurma
  let formDraft = null;   // kontrol ekranından "Düzenle" ile dönülünce yazılanlar korunur
  A['form-open'] = (el) => {
    const e = E(el.dataset.id); if (!e || !e.form) return;
    const m = me(); const prev = (e.responses || []).find((x) => x.user === state.me);
    const src = formDraft && formDraft.id === e.id ? formDraft.a : prev ? prev.a : null;
    const v = (k, d = '') => esc(src ? (src[k] || '') : d);
    const email = K.mode === 'account' ? (window.Auth.account()?.email || '') : '';
    const std = { phone: `<div class="field"><label for="ef-phone">Telefon *</label><input class="input" type="tel" id="ef-phone" name="phone" value="${v('phone')}" maxlength="20" autocomplete="tel" inputmode="tel"></div>`, studentNo: `<div class="field"><label for="ef-studentNo">Öğrenci numarası *</label><input class="input" id="ef-studentNo" name="studentNo" value="${v('studentNo')}" maxlength="15" autocomplete="off" inputmode="numeric"></div>`, dept: `<div class="field"><label for="ef-dept">Okul / bölüm *</label><input class="input" id="ef-dept" name="dept" value="${v('dept', m.dept || '')}" maxlength="60"></div>` };
    const qs = e.form.questions.map((q) => {
      const req = q.required ? ' *' : '';
      if (q.type === 'choice') return `<fieldset class="field" style="border:0;padding:0;margin:0"><legend class="label" style="margin-bottom:6px">${esc(q.label)}${req}</legend><div class="radio-list">${q.options.map((o) => `<label class="radio-item"><input type="radio" name="${q.id}" value="${esc(o)}" ${src && src[q.id] === o ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div></fieldset>`;
      if (q.type === 'long') return `<div class="field"><label for="ef-${q.id}">${esc(q.label)}${req}</label><textarea class="textarea" id="ef-${q.id}" name="${q.id}" maxlength="600" rows="3">${v(q.id)}</textarea></div>`;
      return `<div class="field"><label for="ef-${q.id}">${esc(q.label)}${req}</label><input class="input" id="ef-${q.id}" name="${q.id}" value="${v(q.id)}" maxlength="200"></div>`;
    }).join('');
    openModal({ title: 'Kayıt formu', form: 'event-form', formAttrs: `data-id="${e.id}"`, body: `<p class="small muted"><b>${esc(e.title)}</b> · ${K.fmt.full(e.start)}</p>
      <div class="field"><label for="ef-name">Ad soyad *</label><input class="input" id="ef-name" name="name" value="${v('name', m.name)}" maxlength="40" autocomplete="name"></div>
      <div class="field"><label for="ef-email">E-posta *</label><input class="input" type="email" id="ef-email" name="email" value="${v('email', email)}" maxlength="254" autocomplete="email" inputmode="email"></div>
      ${e.form.fields.filter((k) => std[k]).map((k) => std[k]).join('')}${qs}
      <p class="xs muted" style="margin:0">${icon('lock', 'ico-sm')} Yanıtların yalnızca etkinliği düzenleyen topluluğun moderatör ve yöneticileriyle paylaşılır.</p>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Devam et</button>` });
  };
  A['form-back'] = (el) => A['form-open'](el);
  A['form-confirm'] = () => {
    const d = formDraft; const e = d && E(d.id); if (!e || !e.form) return closeModal();
    if (window.Sync.onEvent(e.id)) {
      const had = !!K.myRequest(e);
      return window.Sync.rsvp(e.id, 'going', d.a).then((x) => {
        if (!x.ok) return toast(x.error, 'info');
        formDraft = null; closeModal(); refresh();
        toast(had ? 'Yanıtın güncellendi' : x.mine === 'pending' ? 'Kaydın alındı · topluluk onaylayınca kesinleşecek' : 'Kaydın alındı · etkinlikten 1 gün önce hatırlatılacak');
      });
    }
    e.responses = e.responses || [];
    const prev = e.responses.find((x) => x.user === state.me);
    const appr = K.needsApproval(e);
    if (!prev && +e.capacity > 0 && e.going >= e.capacity && !e.attending) { formDraft = null; closeModal(); refresh(); return toast('Kontenjan doldu; kaydın alınamadı', 'info'); }
    if (prev) Object.assign(prev, { a: d.a, ts: Date.now() });
    else e.responses.push({ id: uid('r'), user: state.me, ts: Date.now(), status: appr && !e.attending ? 'pending' : 'approved', a: d.a });
    if (!appr && !e.attending) { e.attending = true; e.going++; }
    e.interested = false;
    formDraft = null;
    closeModal(); refresh(); toast(prev ? 'Yanıtın güncellendi' : appr && !e.attending ? 'Kaydın alındı · topluluk onaylayınca kesinleşecek' : 'Kaydın alındı · etkinlikten 1 gün önce hatırlatılacak');
  };
  // Her hücre tırnak içinde yazılır; formül gibi başlayan parçaların önüne ' konur (Excel çalıştırmasın)
  const csvCell = (v) => `"${String(v ?? '').replace(/(^|[;,\t\r\n])(\s*)([=+\-@＝＋－＠])/g, "$1$2'$3").replace(/"/g, '""')}"`;
  // Yanıtları Excel'in açtığı CSV olarak indir (Türkçe Excel: noktalı virgül, UTF-8 BOM)
  A['form-export'] = (el) => {
    const e = E(el.dataset.id); if (!e || !(e.form || K.needsApproval(e)) || !K.canSeeResponses(e)) return;
    const cols = V.formColumns(e);
    const ST = { pending: 'Bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi' };
    const appr = K.needsApproval(e);
    const acct = (e.responses || []).some((r) => r.srv);
    const rows = [[...(appr ? ['Durum'] : []), ...(acct ? ['Hesap adı', 'Kullanıcı adı', 'Hesap öğrenci no'] : []), ...cols.map(([, l]) => l), 'Gönderim zamanı'], ...(e.responses || []).slice().sort((a, b) => a.ts - b.ts).map((r) => [...(appr ? [ST[r.status || 'approved']] : []), ...(acct ? [U(r.user)?.name || '', U(r.user)?.handle || '', U(r.user)?.studentNo || ''] : []), ...cols.map(([k]) => r.a[k] || ''), new Date(r.ts).toLocaleString('tr-TR')])];
    const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
    const slug = lower(e.title).replace(/[ğüşöçı]/g, (c) => ({ ğ: 'g', ü: 'u', ş: 's', ö: 'o', ç: 'c', ı: 'i' })[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'etkinlik';
    if (downloadFile(`${slug}-kayitlar.csv`, csv, 'text/csv;charset=utf-8')) toast(`${e.responses.length} kayıt indirildi`);
  };
  // Aylık değerlendirme raporunu Excel'in açtığı CSV olarak indir
  A['rate-report'] = (el) => {
    if (!K.isManager() || !K.MANAGED.includes(el.dataset.id)) return;
    const comm = C(el.dataset.id); const now = Date.now();
    const evs = state.events.filter((x) => x.communities.includes(comm.id) && x.start < now).sort((a, b) => b.start - a.start);
    if (!evs.length) return toast('Rapor için geçmiş etkinlik yok', 'info');
    const rows = [['Ay', 'Etkinlik', 'Tarih', 'Katılımcı', 'Ortalama puan', 'Değerlendirme sayısı']];
    evs.forEach((x) => { const st = K.ratingStats(x); rows.push([new Intl.DateTimeFormat('tr-TR', { year: 'numeric', month: 'long' }).format(x.start), x.title, new Date(x.start).toLocaleDateString('tr-TR'), x.going, st.n ? st.avg.toFixed(2).replace('.', ',') : '', st.n]); });
    const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
    if (downloadFile(`${comm.id}-degerlendirme-raporu.csv`, csv, 'text/csv;charset=utf-8')) toast(`${evs.length} etkinliğin raporu indirildi`);
  };
  // Katılım istekleri: onay / ret / toplu onay
  const findReg = (el) => { const e = E(el.dataset.e); const r = e && (e.responses || []).find((x) => x.id === el.dataset.r); return e && r && K.canSeeResponses(e) ? { e, r } : null; };
  function approveReg(e, r) {
    if ((r.status || 'approved') === 'approved') return true;
    if (+e.capacity > 0 && e.going >= e.capacity) return false;
    r.status = 'approved'; r.decided = Date.now(); e.going++;
    if (r.user === state.me) { e.attending = true; e.interested = false; notify('event', `<b>${esc(e.title)}</b> katılımın onaylandı. Görüşmek üzere!`, '#/etkinlik/' + e.id); }
    return true;
  }
  // Sunucudaki kayıtta ad hesaptan alınır: formdaki ad başvuranın beyanıdır
  const regName = (r) => (r.srv && U(r.user)?.name) || r.a.name || U(r.user)?.name || 'Katılımcı';
  A['reg-ok'] = (el) => {
    const x = findReg(el); if (!x) return;
    if (x.r.srv) return window.Sync.eventDecide(x.e.id, x.r.uid, true).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast(`${regName(x.r)} onaylandı · ${(K.E(x.e.id) || x.e).going} / ${x.e.capacity}`); });
    if (!approveReg(x.e, x.r)) return toast('Kontenjan dolu. Kontenjanı artırabilir ya da bir kaydı iptal edebilirsin.', 'info');
    state.audit.push({ ts: Date.now(), who: state.me, text: `${x.e.title}: ${regName(x.r)} katılımı onaylandı` });
    refresh(); toast(`${regName(x.r)} onaylandı · ${x.e.going} / ${x.e.capacity}`);
  };
  A['reg-no'] = (el) => {
    const x = findReg(el); if (!x) return;
    const was = x.r.status || 'approved';
    const go = () => {
      if (x.r.srv) return window.Sync.eventDecide(x.e.id, x.r.uid, false).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast(was === 'approved' ? 'Kayıt iptal edildi; yer boşaldı' : 'İstek reddedildi'); });
      if (was === 'approved') { x.e.going = Math.max(0, x.e.going - 1); if (x.r.user === state.me) x.e.attending = false; }
      x.r.status = 'rejected'; x.r.decided = Date.now();
      if (x.r.user === state.me) notify('event', `<b>${esc(x.e.title)}</b> katılım isteğin onaylanmadı.`, '#/etkinlik/' + x.e.id);
      state.audit.push({ ts: Date.now(), who: state.me, text: `${x.e.title}: ${regName(x.r)} ${was === 'approved' ? 'kaydı iptal edildi' : 'isteği reddedildi'}` });
      refresh(); toast(was === 'approved' ? 'Kayıt iptal edildi; yer boşaldı' : 'İstek reddedildi');
    };
    if (was === 'approved') confirmModal({ title: 'Kaydı iptal et', text: `<b>${esc(regName(x.r))}</b> kişisinin onaylı kaydı iptal edilecek ve kontenjanda yer açılacak.`, ok: 'Kaydı iptal et', danger: true, onOk: go });
    else go();
  };
  A['reg-ok-all'] = (el) => {
    const e = E(el.dataset.e); if (!e || !K.canSeeResponses(e)) return;
    let n = 0, left = 0;
    const pend = (e.responses || []).filter((r) => r.status === 'pending').sort((a, b) => a.ts - b.ts);
    if (pend.some((r) => r.srv)) return (async () => {
      for (const r of pend) { const d = await window.Sync.eventDecide(e.id, r.uid, true); if (d.ok) n++; else left++; }
      refresh(); toast(left ? `${n} istek onaylandı · kontenjan doldu, ${left} istek bekliyor` : `${n} istek onaylandı`, left ? 'info' : 'ok');
    })();
    pend.forEach((r) => { if (approveReg(e, r)) n++; else left++; });
    if (n) state.audit.push({ ts: Date.now(), who: state.me, text: `${e.title}: ${n} katılım isteği onaylandı` });
    refresh(); toast(left ? `${n} istek onaylandı · kontenjan doldu, ${left} istek bekliyor` : `${n} istek onaylandı`, left ? 'info' : 'ok');
  };
  A['reg-filter'] = (el) => { UI.regFilter = el.dataset.value; render({ keepScroll: true }); };
  function openEventEdit(e) {
    const p2 = (n) => String(n).padStart(2, '0'); const t = new Date(e.start);
    openModal({ title: 'Etkinliği düzenle', form: 'ev-edit', formAttrs: `data-id="${e.id}"`, body: `<div class="form-grid">
      <div class="field full"><label for="ee-title">Etkinlik adı *</label><input class="input" id="ee-title" name="title" value="${esc(e.title)}" required maxlength="80"></div>
      <div class="field"><label for="ee-date">Tarih *</label><input class="input" type="date" id="ee-date" name="date" value="${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}" required></div>
      <div class="field"><label for="ee-time">Saat</label><input class="input" type="time" id="ee-time" name="time" value="${p2(t.getHours())}:${p2(t.getMinutes())}"></div>
      <div class="field"><label for="ee-loc">Konum</label><input class="input" id="ee-loc" name="loc" value="${esc(e.rawLocation)}" maxlength="80"></div>
      <div class="field"><label for="ee-cap">Kontenjan</label><input class="input" type="number" min="1" max="100000" id="ee-cap" name="cap" value="${+e.capacity > 0 ? +e.capacity : ''}" placeholder="Sınırsız" inputmode="numeric"></div>
      <div class="field full"><label for="ee-aud">Kimler katılabilir?</label><select class="select" id="ee-aud" name="aud">${[['herkes', 'Herkes'], ['uyeler', 'Yalnızca topluluk üyeleri']].map(([v, l]) => `<option value="${v}" ${e.audience === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field full"><label for="ee-link">Konum ya da toplantı bağlantısı</label><input class="input" type="url" id="ee-link" name="link" value="${esc(e.locLink || '')}" maxlength="300" inputmode="url"></div>
      <div class="field full"><label for="ee-desc">Açıklama</label><textarea class="textarea" id="ee-desc" name="desc" rows="4" maxlength="2000">${esc(e.rawDesc)}</textarea></div></div>`,
      foot: '<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>' });
  }
  A['ev-delete'] = (el) => {
    const e = E(el.dataset.id); if (!e || !e.srv) return;
    confirmModal({ title: 'Etkinliği sil', text: `<b>${esc(e.title)}</b> silinsin mi? Katılım kayıtları ve akıştaki gönderisi de silinir. Bu işlem geri alınamaz.`, ok: 'Sil', danger: true, onOk: async () => {
      const d = await window.Sync.eventDelete(e.id); if (!d.ok) return toast(d.error, 'info');
      if (parseHash().name === 'etkinlik') location.hash = '#/etkinlikler'; else refresh();
      toast('Etkinlik silindi');
    } });
  };
  A['cap-edit'] = (el) => {
    const e = E(el.dataset.id); if (!e || !(K.eventCan(e, 'event') || K.can('content'))) return;
    if (e.srv) return openEventEdit(e);
    if (window.Sync.onEvent(e.id)) return toast('Bu etkinliğin kontenjanı sabit; siteden değiştirilemiyor.', 'info');
    openModal({ title: 'Katılım ayarları', form: 'cap-edit', formAttrs: `data-id="${e.id}"`, body: `<div class="field"><label for="cap-aud">Kimler katılabilir?</label><select class="select" id="cap-aud" name="aud">${[['herkes', 'Herkes'], ['uyeler', 'Yalnızca topluluk üyeleri']].map(([v, l]) => `<option value="${v}" ${(e.audience || 'herkes') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div class="field"><label for="cap-n">${esc(e.title)} · kontenjan</label><input class="input" type="number" id="cap-n" name="cap" min="1" max="100000" value="${+e.capacity > 0 ? +e.capacity : ''}" placeholder="Sınırsız" inputmode="numeric"><span class="xs muted">Şu an ${e.going} onaylı katılımcı var; kontenjan bundan az olamaz. Boş bırakırsan sınır kalkar ve katılım onaysız kesinleşir.</span></div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>` });
  };
  // Form şablonları
  function saveTemplate({ id, community, name, form }) {
    state.formTemplates = state.formTemplates || [];
    const t = { id: id || uid('ft'), community, name, fields: form.fields, questions: form.questions.map((q) => ({ label: q.label, type: q.type, options: (q.options || []).join(', '), required: q.required })) };
    const i = state.formTemplates.findIndex((x) => x.id === t.id);
    if (i >= 0) state.formTemplates[i] = t; else state.formTemplates.push(t);
    state.audit.push({ ts: Date.now(), who: state.me, text: `${C(community).name}: “${name}” form şablonu kaydedildi` });
    save();
  }
  const tplCount = (c) => (state.formTemplates || []).filter((t) => t.community === c).length;
  A['cs-save-tpl'] = () => {
    if (!cs || !K.roleCan(cs.target, 'event')) return toast('Şablonu kaydetmek için yönettiğin bir topluluk seç.', 'info');
    const name = String(cs.tplName || '').trim().slice(0, 60);
    if (name.length < 2) return toast('Şablona bir ad ver.', 'info');
    if (tplCount(cs.target) >= 30) return toast('Bir toplulukta en fazla 30 şablon olabilir.', 'info');
    const r = cleanForm(cs.ev.form); if (r.error) return toast(r.error, 'info');
    if (!r.form.questions.length && !r.form.fields.length) return toast('Şablona en az bir soru ya da alan ekle.', 'info');
    saveTemplate({ community: cs.target, name, form: r.form });
    cs.tplName = ''; renderComposer(); toast(`“${name}” şablonu kaydedildi`);
  };
  let tp = null;
  function renderTpl() {
    openModal({ title: tp.id ? 'Form şablonunu düzenle' : 'Yeni form şablonu', form: 'tpl-save',
      body: `<div class="field"><label for="tp-name">Şablon adı *</label><input class="input" id="tp-name" data-tp="name" value="${esc(tp.name)}" maxlength="60" placeholder="Örn. Kamp kaydı" autocomplete="off"></div>
        <p class="xs muted" style="margin:0">${esc(C(tp.community).name)} · Her formda ad soyad ve e-posta otomatik sorulur.</p>
        ${tp.id ? '' : `<div class="row" style="gap:8px;flex-wrap:wrap"><label class="small" for="tp-tpl">Hazır şablondan başlat</label><select class="select" id="tp-tpl" data-change="tp-tpl" style="width:auto"><option value="">Seç…</option>${Object.entries(FORM_TPL).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('')}</select></div>`}
        <div class="stack ev-form" style="gap:10px">${qEditor(tp.form, 'tp')}</div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('check', 'ico-sm')}Şablonu kaydet</button>` });
  }
  A['tpl-new'] = () => {
    if (!K.roleCan(UI.adminComm, 'event')) return;
    if (tplCount(UI.adminComm) >= 30) return toast('Bir toplulukta en fazla 30 şablon olabilir.', 'info');
    tp = { id: '', community: UI.adminComm, name: '', form: { fields: [], questions: [{ label: '', type: 'text', options: '', required: true }] } }; renderTpl();
  };
  A['tpl-edit'] = (el) => {
    const t = (state.formTemplates || []).find((x) => x.id === el.dataset.id); if (!t || !K.roleCan(t.community, 'event')) return;
    tp = { id: t.id, community: t.community, name: t.name, form: { fields: t.fields.slice(), questions: t.questions.map((q) => ({ ...q })) } }; renderTpl();
  };
  A['tpl-del'] = (el) => {
    const t = (state.formTemplates || []).find((x) => x.id === el.dataset.id); if (!t || !K.roleCan(t.community, 'event')) return;
    confirmModal({ title: 'Şablonu sil', text: `<b>${esc(t.name)}</b> şablonu silinecek. Bu şablonla oluşturulmuş etkinliklerin formları değişmez.`, ok: 'Sil', danger: true, onOk: () => { state.formTemplates = state.formTemplates.filter((x) => x !== t); state.audit.push({ ts: Date.now(), who: state.me, text: `${C(t.community).name}: “${t.name}” form şablonu silindi` }); refresh(); toast('Şablon silindi'); } });
  };
  A['tp-q-add'] = () => { if (!tp || tp.form.questions.length >= 15) return; tp.form.questions.push({ label: '', type: 'text', options: '', required: false }); renderTpl(); };
  A['tp-q-del'] = (el) => { if (!tp) return; tp.form.questions.splice(+el.dataset.i, 1); renderTpl(); };
  A['share-event'] = (el) => { copy(location.href.split('#')[0] + '#/etkinlik/' + el.dataset.id); toast('Etkinlik bağlantısı kopyalandı'); };
  A['share-need'] = (el) => { copy(location.href.split('#')[0] + '#/sponsorlar'); toast('İhtiyaç bağlantısı kopyalandı'); };
  A.support = (el) => {
    const n = N(el.dataset.id); if (!n || !K.isBrand()) return;
    const pend = K.pendingPledges(n).reduce((t, p) => t + p.amount, 0);
    const left = n.goal - n.progress - pend;
    if (n.progress >= n.goal) return toast('Bu ihtiyaç tamamen karşılandı', 'info');
    if (left <= 0) return toast('Bekleyen desteklerle hedef doluyor; topluluğun onayını bekle', 'info');
    openModal({ title: 'Destek ol', form: 'support', formAttrs: `data-id="${n.id}"`,
      body: `<div class="callout">${icon('gift')}<span><b>${esc(n.title)}</b><br>${esc(C(n.community).name)} · ${num(n.progress)} / ${num(n.goal)} karşılandı${pend ? ` · ${num(pend)} onay bekliyor` : ''}</span></div>
        <p class="small muted" style="margin:0">Desteğin topluluk yöneticisine iletilir. Yönetici teslim aldığını onaylayınca karşılanma çubuğuna eklenir; istediğin zaman yeniden destek olabilirsin.</p>
        <div class="radio-list" role="radiogroup" aria-label="Destek türü">${['Ürün desteği', 'Mekân desteği', 'İndirim / kupon', 'Ulaşım desteği'].map((x, i) => `<label class="radio-item"><input type="radio" name="kind" value="${x}" ${i === 0 ? 'checked' : ''}>${x}</label>`).join('')}</div>
        <div class="field"><label for="sp-amt">Karşılanacak miktar (en fazla ${left})</label><input class="input" type="number" id="sp-amt" name="amount" min="1" max="${left}" value="${Math.min(left, 5)}" required></div>
        <div class="field"><label for="sp-note">Topluluğa not</label><textarea class="textarea" id="sp-note" name="note" style="min-height:80px" maxlength="400" placeholder="Teslimat ve iletişim bilgisi…"></textarea></div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Desteği gönder</button>` });
  };

  A['conn-accept'] = (el) => { const x = state.connections.incoming.splice(+el.dataset.i, 1)[0]; if (x.kind === 'user') state.connections.friends.push(x.id); else { C(x.id).joined = true; C(x.id).members++; } refresh(); toast(x.kind === 'user' ? 'İstek onaylandı' : 'Topluluk davetini kabul ettin'); };
  A['conn-decline'] = (el) => { state.connections.incoming.splice(+el.dataset.i, 1); refresh(); toast('İstek silindi'); };
  A['conn-withdraw'] = (el) => { state.connections.sent.splice(+el.dataset.i, 1); refresh(); toast('İstek geri çekildi'); };
  // Takip: tek yönlü, anında; tekrar dokununca takibi bırakır
  A.follow = (el) => {
    const id = el.dataset.id; const u = U(id); if (!u || id === state.me) return;
    const cn = state.connections;
    if (cn.friends.includes(id)) return confirmModal({ title: 'Takibi bırak', text: `<b>${esc(u.name)}</b> kişisini takip etmeyi bırakmak istiyor musun? Gönderileri artık “Takip” akışında görünmez.`, ok: 'Takibi bırak', danger: true, onOk: () => { cn.friends = cn.friends.filter((x) => x !== id); refresh(); toast(`${u.name} takipten çıkarıldı`); } });
    cn.friends.push(id); cn.suggestions = cn.suggestions.filter((s) => s.id !== id);
    refresh(); toast(`${u.name} takip ediliyor`);
  };
  A['follower-remove'] = (el) => {
    const id = el.dataset.id; const u = U(id); if (!u) return;
    confirmModal({ title: 'Takipçiyi çıkar', text: `<b>${esc(u.name)}</b> takipçilerinden çıkarılsın mı? Kendisine bildirim gitmez.`, ok: 'Çıkar', danger: true, onOk: () => { state.connections.followers = (state.connections.followers || []).filter((x) => x !== id); refresh(); toast('Takipçi çıkarıldı'); } });
  };
  A['conn-dismiss'] = (el) => { state.connections.suggestions = state.connections.suggestions.filter((s) => s.id !== el.dataset.id); refresh(); };

  A['notif-open'] = (el) => { const n = state.notifications.find((x) => x.id === el.dataset.id); n.read = true; save(); location.hash = n.link; if (location.hash === n.link) render(); };
  A['notif-read-all'] = () => { K.myNotifs().forEach((n) => (n.read = true)); refresh(); toast('Tüm bildirimler okundu'); };

  A['mod-act'] = (el) => { const r = state.reports.find((x) => x.id === el.dataset.id); if (!r || !(K.isSite() || K.roleCan(r.community, 'report'))) return; const ACTS = ['Uyarı verildi', 'Kaldırıldı', 'Reddedildi', 'İtiraz edildi']; if (!ACTS.includes(el.dataset.do)) return; r.status = el.dataset.do; state.audit.push({ ts: Date.now(), who: state.me, text: `${r.target}: ${r.status.toLocaleLowerCase('tr')} (${r.reason})` }); refresh(); toast(`Şikâyet sonuçlandı: ${r.status}`); };
  // Lider onaylarken üyeye kendi topluluğunun etiketlerinden atar
  function decideMember(ref, ok, tags = []) {
    if (!K.commsFor('members').length) return;
    let name, comm, given = [];
    if (ref.app) {   // kayıtta kulüp seçen üyenin başvurusu
      const apps = K.readApps(); const a = apps.find((x) => x.id === ref.app);
      if (!a || a.status !== 'pending') return refresh();
      comm = C(a.club); given = tags.filter((id) => state.tags.some((t) => t.id === id && t.community === a.club));
      a.status = ok ? 'approved' : 'rejected'; a.decided = Date.now(); if (ok) a.tags = given; K.writeApps(apps);
      name = a.name;
    } else {
      const x = state.memberRequests[+ref.i]; if (!x || x.stage === 'site') return refresh();
      if (x.srv) return window.Sync.memberDecide(x.community, x.uid, ok).then(async (d) => {
        if (!d.ok) { closeModal(); refresh(); return toast(d.error, 'info'); }
        const u = U(x.user);
        const g = tags.filter((id) => state.tags.some((t) => t.id === id && t.community === x.community));
        if (ok) for (const id of g) { const t = await window.Sync.itemAct(id, 'assign', { user: x.uid, on: true }); if (!t.ok) { toast(t.error, 'info'); break; } }
        if (ok && UI.adm.comm && UI.adm.comm.stat.id === x.community) UI.adm.comm.stat.members++;   // paneldeki sayı
        closeModal(); refresh(); toast(ok ? `${u ? u.name : 'Üye'} kulübe üye yapıldı` : 'Başvuru reddedildi');
      });
      state.memberRequests.splice(+ref.i, 1);
      const u = U(x.user); name = u.name; comm = C(x.community);
      given = tags.filter((id) => state.tags.some((t) => t.id === id && t.community === x.community));
      if (ok) { u.tags = [...new Set((u.tags || []).concat(given))]; u.clubs = [...new Set((u.clubs || []).concat(x.community))]; K.checkTagLoad(u.id); }
    }
    if (ok) comm.members++;
    const tn = given.map((id) => state.tags.find((t) => t.id === id).name);
    state.audit.push({ ts: Date.now(), who: state.me, text: `${name} üyelik başvurusu ${ok ? 'onaylandı' : 'reddedildi'} (${comm.name})${tn.length ? ' · etiketler: ' + tn.join(', ') : ''}` });
    closeModal(); refresh(); toast(ok ? `${name} kulübe üye yapıldı${tn.length ? `; ${tn.length} etiket atandı` : ''}` : 'Başvuru reddedildi');
  }
  A['member-req'] = (el) => {
    const ref = el.dataset.app ? { app: el.dataset.app } : { i: el.dataset.i };
    if (!el.dataset.ok) return decideMember(ref, false);
    let name, club;
    if (ref.app) { const a = K.readApps().find((x) => x.id === ref.app); if (!a) return refresh(); name = a.name; club = a.club; }
    else { const x = state.memberRequests[+ref.i]; if (!x) return refresh(); name = U(x.user).name; club = x.community; }
    const tags = state.tags.filter((t) => t.community === club && K.roleCan(club, 'tags'));
    openModal({ title: 'Üyeliği onayla', form: 'member-approve', body: `<p><b>${esc(name)}</b> · ${esc(C(club).name)} üyeliğini onaylıyorsun.</p>
      <input type="hidden" name="app" value="${esc(ref.app || '')}"><input type="hidden" name="i" value="${esc(ref.i ?? '')}">
      <div class="field"><span class="label">Etiket ata <span class="muted">(isteğe bağlı)</span></span>${tags.length ? `<div class="tag-pick">${tags.map((t) => `<label class="tag-check"><input type="checkbox" name="tags" value="${esc(t.id)}">${V.tagChip(t)}</label>`).join('')}</div><span class="xs muted">Atadığın etiketlerdeki iş ve staj ilanları üyeye “Sana uygun” olarak gösterilir.</span>` : `<span class="small muted">${K.roleCan(club, 'tags') ? 'Bu topluluğun henüz etiketi yok. <a class="link" href="#/yonetim?tab=etiketler">Etiketler</a> sekmesinden oluşturabilirsin.' : 'Bu toplulukta etiket verme yetkin yok.'}</span>`}</div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('check', 'ico-sm')}Onayla</button>` });
  };
  // Site yöneticisi: mezun başvurusunu doğrular, başvuru topluluk liderine geçer
  A['admin-logout'] = () => { window.Admin.logout(); location.hash = '#/admin'; refresh(); toast('Yönetici oturumu kapatıldı'); };
  A['admin-copy'] = (el) => { const t = $('#' + ((el && el.dataset.target) || 'am-line')); if (t && t.value) { copy(t.value); toast('Satır kopyalandı'); } };
  // Sahip (owner) hesabı: bir yöneticiyi kaldırmak için koda eklenecek satırı üretir
  A['admin-revoke'] = (el) => {
    if (!window.Admin.isOwner()) return;
    const line = window.Admin.revokeLine(el.dataset.user);
    if (!line) return toast('Bu hesap kaldırılamaz.', 'info');
    openModal({ title: 'Yöneticiyi kaldır', body: `<p class="small">Aşağıdaki satırı <b>assets/js/admin.js</b> içindeki <code>REVOKED</code> listesine ekle (ya da geliştiriciye gönder) ve yayına al. Sonra bu hesap bir daha giriş yapamaz; açık oturumu da geçersiz olur.</p><textarea class="textarea" id="rev-line" readonly rows="2" style="font-family:ui-monospace,monospace;font-size:12px">${esc(line)}</textarea>`, foot: `<button type="button" class="btn" data-action="close-modal">Kapat</button><button type="button" class="btn btn-primary" data-action="admin-copy" data-target="rev-line">Kopyala</button>` });
  };
  const siteBy = () => 'Site yöneticisi · ' + ((window.Admin.session() || {}).name || '');

  /* ---------- akademisyen: lideri öğrenci numarasıyla ata, topluluğu sil ---------- */
  const acadBy = (a) => `Akademisyen · ${a.title} ${a.name}`;
  A['comm-delete'] = (el) => {
    const a = K.myAcademic(); const c = C(el.dataset.id);
    if (!a || !c || !K.advises(c.id)) return toast('Yalnızca danışmanı olduğun topluluğu silebilirsin', 'info');
    if (window.Sync.onCommunity(c.id)) return toast('Bu topluluk sunucuda kayıtlı; kapatmak için site yöneticisine yaz.', 'info');
    const evs = state.events.filter((e) => e.communities.length === 1 && e.communities[0] === c.id).length;
    const shared = state.events.filter((e) => e.communities.length > 1 && e.communities.includes(c.id)).length;
    const posts = state.posts.filter((p) => p.community === c.id).length;
    confirmModal({ title: 'Topluluğu sil', text: `<b>${esc(c.name)}</b> kalıcı olarak silinecek: ${num(posts)} gönderi, ${num(evs)} etkinlik, sponsor ihtiyaçları, etiketleri ve topluluk sohbeti kaldırılır.${shared ? ` ${num(shared)} ortak etkinlikten yalnızca bu topluluk çıkarılır.` : ''} <b>Bu işlem geri alınamaz.</b>`, ok: 'Kalıcı olarak sil', danger: true, onOk: () => {
      const r = K.deleteCommunity(c.id); if (!r) return;
      state.audit.push({ ts: Date.now(), who: state.me, by: acadBy(a), text: `${r.name} topluluğu silindi` });
      notify('community', `<b>${esc(r.name)}</b> topluluğu danışman akademisyen tarafından kapatıldı`, '#/topluluklar');
      refresh(); toast(`${r.name} silindi`);
    } });
  };

  /* ---------- site yöneticisi: akademisyen ekle / kaldır / danışmanlık ---------- */
  const ACAD_TITLES = ['Prof. Dr.', 'Doç. Dr.', 'Dr. Öğr. Üyesi', 'Öğr. Gör.', 'Arş. Gör.'];
  A['acad-del'] = (el) => {
    if (!K.isSite()) return;
    const a = (state.academics || []).find((x) => x.id === el.dataset.id); if (!a) return;
    confirmModal({ title: 'Akademisyeni kaldır', text: `<b>${esc(a.title)} ${esc(a.name)}</b> sistemden kaldırılsın mı? Danışmanı olduğu topluluklar silinmez; yalnızca akademisyen yetkileri (lider atama, topluluk silme) sona erer.`, ok: 'Kaldır', danger: true, onOk: () => {
      state.academics = state.academics.filter((x) => x !== a);
      state.audit.push({ ts: Date.now(), who: state.me, by: siteBy(), text: `${a.title} ${a.name} akademisyen kaydı kaldırıldı` });
      refresh(); toast('Akademisyen kaldırıldı');
    } });
  };
  A['grad-review'] = (el) => {
    if (!K.isSite()) return;
    const ok = !!el.dataset.ok; let name, comm;
    if (el.dataset.app) {
      const apps = K.readApps(); const a = apps.find((x) => x.id === el.dataset.app);
      if (!a || a.status !== 'review') return refresh();
      a.status = ok ? (a.club ? 'pending' : 'approved') : 'rejected'; if (!ok || !a.club) a.decided = Date.now(); K.writeApps(apps);
      name = a.name; comm = a.club ? C(a.club) : null;
    } else {
      const x = state.memberRequests[+el.dataset.i]; if (!x || x.stage !== 'site') return refresh();
      if (ok) delete x.stage; else state.memberRequests.splice(+el.dataset.i, 1);
      name = U(x.user).name; comm = C(x.community);
    }
    state.audit.push({ ts: Date.now(), who: state.me, by: siteBy(), text: `${name} mezun başvurusu ${ok ? (comm ? 'doğrulandı, ' + comm.name + ' liderine iletildi' : 'doğrulandı; Mezun üye oldu') : 'reddedildi'}` });
    refresh(); toast(ok ? (comm ? `Başvuru ${comm.name} liderine iletildi` : `${name} Mezun üye olarak doğrulandı`) : 'Mezun başvurusu reddedildi');
  };
  A['alert-ok'] = (el) => {
    const a = K.isSite() && state.tagAlerts.find((x) => x.id === el.dataset.id); if (!a) return;
    a.status = 'ok'; a.decided = Date.now();
    state.audit.push({ ts: Date.now(), who: state.me, by: siteBy(), text: `${U(a.user).name} etiket uyarısı incelendi: sorun yok` });
    refresh(); toast('Uyarı kapatıldı');
  };
  A['alert-edit'] = (el) => {
    const a = K.isSite() && state.tagAlerts.find((x) => x.id === el.dataset.id); if (!a) return;
    const u = U(a.user); const ids = K.userTags(u);
    openModal({ title: 'Etiketleri düzenle', form: 'alert-tags', body: `<p><b>${esc(u.name)}</b> hesabında ${ids.length} etiket var; sınır ${K.tagLimit()}. Kalmasını istediklerini işaretli bırak.</p><input type="hidden" name="alert" value="${esc(a.id)}"><div class="tag-pick">${ids.map((id) => { const t = state.tags.find((x) => x.id === id); return `<label class="tag-check"><input type="checkbox" name="tags" value="${esc(id)}" checked>${V.tagChip(t)}</label>`; }).join('')}</div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>` });
  };

  A['mod-remove'] = (el) => { const c = C(UI.adminComm); if (!c || !K.roleCan(c.id, 'mod') || c.admins.includes(el.dataset.id) || !U(el.dataset.id)) return; if (window.Sync.onCommunity(c.id)) return window.Sync.modSet(c.id, el.dataset.id, false).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast('Moderatör yetkisi kaldırıldı'); }); c.moderators = c.moderators.filter((x) => x !== el.dataset.id); state.audit.push({ ts: Date.now(), who: state.me, text: `${U(el.dataset.id).name} moderatörlükten alındı (${c.name})` }); refresh(); toast('Moderatör yetkisi kaldırıldı'); };

  A.unblock = (el) => { state.privacy.blocked.splice(+el.dataset.i, 1); refresh(); toast('Engel kaldırıldı'); };
  // Engelleme henüz sunucuda değil: gerçek hesapta hiçbir etkisi olmayacağı için sunulmaz
  A['block-user'] = (el) => K.mode !== 'account' && confirmModal({ title: 'Kullanıcıyı engelle', text: `<b>${esc(el.dataset.name)}</b> seni bulamayacak, mesaj gönderemeyecek ve içeriklerini görmeyeceksin. Ayarlardan geri alabilirsin.`, ok: 'Engelle', danger: true, onOk: () => { state.privacy.blocked.push(el.dataset.name); refresh(); toast('Kullanıcı engellendi'); } });
  A['device-logout'] = (el) => { state.devices = state.devices.filter((d) => d.id !== el.dataset.id); refresh(); toast('Cihazdaki oturum kapatıldı'); };
  A['download-data'] = () => { const data = { hesap: K.mode === 'account' ? window.Auth.record() : 'demo modu', profil: me(), gonderiler: state.posts.filter((p) => p.author.id === state.me), mesajlar: state.conversations.map((c) => ({ sohbet: c.title, mesajlar: c.messages.filter((m) => m.from === 'me').map((m) => m.text || m.file || 'görsel') })), gizlilik: state.privacy, belgeler: state.docs.filter((d) => d.owner === state.me).map(({ data, ...rest }) => rest) }; if (downloadFile('baglanti-verilerim.json', JSON.stringify(data, null, 2), 'application/json')) toast('Verilerin indirildi'); };
  A.skip = (el, e) => { e.preventDefault(); els.main.focus(); };
  A['scroll-to'] = (el) => {
    const t = document.getElementById(el.dataset.target);
    if (!t) return;
    const y0 = scrollY;
    t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => { if (scrollY === y0) t.scrollIntoView({ block: 'start' }); }, 350);
  };
  A['close-account'] = () => (K.mode === 'account' && window.Auth.account()
    ? openModal({ title: 'Hesabını sil', form: 'close-account', body: `<p><b>${esc(window.Auth.account().email)}</b> hesabı, gönderilerin, üyeliklerin ve ayarların kalıcı olarak silinecek. Bu işlem geri alınamaz.</p><div class="field"><label for="ca-pw">Onaylamak için şifreni yaz</label><input class="input" type="password" id="ca-pw" name="password" autocomplete="current-password" required maxlength="128" aria-describedby="ca-pw-err"><span class="field-error" id="ca-pw-err" role="alert"></span></div>`, foot: '<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-danger">Hesabı kalıcı olarak sil</button>' })
    : openModal({ title: 'Hesabını kapat', body: `<p>Demo modunda kapatılacak bir hesap yok. Hesap kapatma akışını denemek için önce kayıt ol.</p>`, foot: '<button class="btn" data-action="close-modal">Vazgeç</button><a class="btn btn-primary" href="#/kayit">Kayıt ol</a>' }));
  A['change-password'] = () => openModal({ title: window.Auth.sampleOpen() ? 'Şifre belirle' : 'Şifre değiştir', form: 'password', body: `${window.Auth.sampleOpen() ? `<div class="callout">${icon('info')}<span>Örnek hesabın henüz şifresi yok. Şifre belirlersen tek tıkla giriş kapanır; sonraki girişlerde bu şifreyi kullanırsın.</span></div><input type="hidden" name="old" value="">` : `<div class="field"><label for="pw-old">Mevcut şifre</label><input class="input" type="password" id="pw-old" name="old" autocomplete="current-password" required maxlength="128"></div>`}<div class="field"><label for="pw-new">Yeni şifre</label><input class="input" type="password" id="pw-new" name="new" autocomplete="new-password" minlength="8" maxlength="128" required><span class="xs muted">En az 8 karakter; harf ve rakam içermeli.</span></div><div class="field"><label for="pw-new2">Yeni şifre (tekrar)</label><input class="input" type="password" id="pw-new2" name="new2" autocomplete="new-password" minlength="8" maxlength="128" required aria-describedby="pw-new2-err"><span class="field-error" id="pw-new2-err" role="alert"></span></div>`, foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Güncelle</button>` });
  const ppRow = (m) => `<div class="field"><span class="label">Profil fotoğrafı <span class="muted">(isteğe bağlı)</span></span><div class="pp-row" id="pp-row">${avatar({ ...m, kind: 'user' }, 'lg')}<label class="btn btn-sm">${icon('image', 'ico-sm')}${K.safePhoto(m.photo) ? 'Değiştir' : 'Fotoğraf seç'}<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-change="pp-file"></label>${K.safePhoto(m.photo) ? '<button type="button" class="btn btn-sm btn-ghost" data-action="pp-del">Kaldır</button>' : ''}</div><span class="xs muted">JPG, PNG ya da WebP · en fazla 10 MB. Kare olarak kırpılır.</span></div>`;
  A['edit-profile'] = () => { const m = me(); openModal({ title: 'Profili düzenle', form: 'profile', body: `${K.isBrand() ? '' : ppRow(m)}<div class="field"><label for="pf-name">Ad soyad</label><input class="input" id="pf-name" name="name" value="${esc(m.name)}" required maxlength="40"></div><div class="field"><label for="pf-city">Şehir</label><input class="input" id="pf-city" name="city" value="${esc(m.city)}" maxlength="30"></div>${K.isBrand() ? '' : `<div class="field"><label for="pf-dept">Okul / bölüm</label><input class="input" id="pf-dept" name="dept" value="${esc(m.dept || '')}" maxlength="60" placeholder="Uludağ Üni. · Bilgisayar Müh."></div>`}${K.isBrand() ? '' : `<div class="field"><label for="pf-phone">Telefon <span class="muted">(isteğe bağlı)</span></label><input class="input" type="tel" id="pf-phone" name="phone" value="${esc(m.phone || '')}" maxlength="20" autocomplete="tel" inputmode="tel" placeholder="05xx xxx xx xx" aria-describedby="pf-phone-hint pf-phone-err"><span class="xs muted" id="pf-phone-hint">${icon('lock', 'ico-sm')} Gizli bilgi: yalnızca Ayarlar › Profil görünürlüğü'nde seçtiğin kişiler görür (şu an: <b>${esc(state.privacy.visibility)}</b>).</span><span class="field-error" id="pf-phone-err" role="alert"></span></div>`}<div class="field"><label for="pf-bio">Kısa biyografi</label><textarea class="textarea" id="pf-bio" name="bio" maxlength="160" style="min-height:90px">${esc(m.bio)}</textarea></div>`, foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>` }); };
  const noMsg = () => { if (K.canMessage()) return false; toast('Mesajlaşma üyeler için şimdilik kapalı', 'info'); return true; };
  /* ---------- profil belgeleri ---------- */
  const DOC_MAX = 1.5 * 1024 * 1024;   // tarayıcı depolaması küçük olduğu için; sunucuda daha büyük olabilir
  A['doc-add'] = () => openModal({
    title: 'Belge ekle', form: 'doc-upload',
    body: `<div class="stack">
      <div class="field"><label for="doc-cat">Tür</label><select class="select" id="doc-cat" name="cat">${V.DOC_CATS.map(([k, l]) => `<option value="${k}">${l === 'CV' ? 'CV / özgeçmiş' : l.replace(/lar$/, '').replace(/ler$/, '')}</option>`).join('')}</select></div>
      <div class="field"><label for="doc-title">Başlık</label><input class="input" id="doc-title" name="title" maxlength="60" required placeholder="Ör. Python ile Veri Analizi Sertifikası" aria-describedby="doc-title-err"><span class="field-error" id="doc-title-err" role="alert"></span></div>
      <div class="field"><label for="doc-file">PDF dosyası</label><input class="input" type="file" id="doc-file" name="file" accept="application/pdf,.pdf" required aria-describedby="doc-file-err"><span class="xs muted">Yalnızca PDF · en fazla 1,5 MB</span><span class="field-error" id="doc-file-err" role="alert"></span></div>
    </div>`,
    foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Yükle</button>`
  });
  async function docUpload(f) {
    const file = f.file.files && f.file.files[0];
    const title = f.title.value.trim();
    const errs = {};
    if (title.length < 2) errs.title = 'Belgeye kısa bir başlık ver.';
    if (!file) errs.file = 'Bir PDF dosyası seç.';
    else if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) errs.file = 'Yalnızca PDF dosyası yüklenebilir.';
    else if (file.size > DOC_MAX) errs.file = 'Dosya 1,5 MB sınırını aşıyor.';
    else if (new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-') errs.file = 'Dosya geçerli bir PDF değil.';   // uzantıya değil içeriğe bak
    showFieldErrors(f, errs);
    if (Object.keys(errs).length) return;
    const cat = V.DOC_CATS.some(([k]) => k === f.cat.value) ? f.cat.value : 'sertifika';
    let data;
    try { data = await readURL(file); } catch (e) { showFieldErrors(f, { file: 'Dosya okunamadı.' }); return; }
    data = 'data:application/pdf;base64,' + data.slice(data.indexOf(',') + 1);
    const doc = { id: uid('d'), owner: state.me, cat, title: title.slice(0, 60), name: safeName(file.name).replace(/[\\/:*?"<>|]/g, '_'), size: file.size, ts: Date.now(), data };
    state.docs.push(doc);
    if (!save(true)) { state.docs.pop(); save(true); showFieldErrors(f, { file: 'Tarayıcı depolama alanı doldu. Daha küçük bir PDF dene ya da eski bir belgeyi sil.' }); return; }
    closeModal(); location.hash = '#/profil?tab=belgeler'; refresh(); toast('Belge profiline eklendi');
  };
  // Örnek belgeler için içerik yok: başlığı yazan tek sayfalık örnek PDF üret
  function samplePdf(d) {
    const tr = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U', '’': "'" };
    const t = (x) => String(x).replace(/[çÇğĞıİöÖşŞüÜ’]/g, (c) => tr[c]).replace(/[^\x20-\x7e]/g, '').replace(/([()\\])/g, '\\$1');
    const owner = U(d.owner);
    const stream = `BT /F1 22 Tf 72 720 Td (${t(d.title)}) Tj 0 -32 Td /F1 13 Tf (${t(owner ? owner.name : '')}) Tj 0 -24 Td (Baglanti - ornek belge) Tj ET`;
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    let out = '%PDF-1.4\n'; const off = [];
    objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
    return new TextEncoder().encode(out);
  }
  A['doc-open'] = (el) => {
    const d = state.docs.find((x) => x.id === el.dataset.id); if (!d) return;
    let bytes;
    if (d.data && d.data.startsWith('data:application/pdf;base64,')) { const bin = atob(d.data.slice(28)); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); }
    else bytes = samplePdf(d);
    if (downloadFile(d.name, bytes, 'application/pdf')) toast(`${d.name} indirildi`);
  };
  A['doc-del'] = (el) => {
    const d = state.docs.find((x) => x.id === el.dataset.id && x.owner === state.me); if (!d) return;
    confirmModal({ title: 'Belgeyi sil', text: `<b>${esc(d.title)}</b> profilinden kaldırılacak. Bu işlem geri alınamaz.`, ok: 'Sil', danger: true, onOk: () => { state.docs = state.docs.filter((x) => x !== d); save(); refresh(); toast('Belge silindi'); } });
  };

  A.dm = (el) => { if (noMsg()) return; const id = el.dataset.id; let c = state.conversations.find((x) => x.kind === 'user' && x.with === id); if (!c) { c = { id: uid('c'), kind: 'user', with: id, title: U(id).name, subtitle: U(id).city, online: Math.random() > 0.5, unread: 0, messages: [] }; state.conversations.unshift(c); save(); } location.hash = '#/mesajlar/' + c.id; };
  A['new-chat'] = () => noMsg() || openModal({ title: 'Yeni sohbet', body: `<div class="list">${Object.values(state.users).filter((u) => u.id !== state.me).map((u) => `<button class="list-item" style="width:100%;text-align:left" data-action="dm" data-id="${u.id}">${avatar({ ...u, kind: 'user' }, 'md')}<span class="grow"><b>${esc(u.name)}</b><span>${esc(u.city)}</span></span>${icon('chevronRight')}</button>`).join('')}</div>` });
  A['mute-chat'] = () => toast('Sohbet 8 saat sessize alındı');

  // filtreler
  A['feed-filter'] = (el) => { UI.feedFilter = el.dataset.value; render({ keepScroll: true }); };
  A['event-cat'] = (el) => { UI.eventCat = el.dataset.value; render({ keepScroll: true }); };
  /* ---------- iş & staj ilanları ---------- */
  const HEX = /^#[0-9a-f]{6}$/i;
  const jobsRender = () => render({ keepScroll: true });
  A['jobs-type'] = (el) => { UI.jobs.type = el.dataset.value; jobsRender(); };
  A['jobs-tag'] = (el) => { const t = UI.jobs.tags; const id = el.dataset.value; UI.jobs.tags = t.includes(id) ? t.filter((x) => x !== id) : [...t, id]; if (parseHash().name !== 'ilanlar') location.hash = '#/ilanlar'; else jobsRender(); };
  A['jobs-clear'] = () => { UI.jobs = { ...UI.jobs, type: 'Tümü', tags: [], mode: 'all', q: '', followed: false }; jobsRender(); };
  A['tag-follow'] = (el) => { const id = el.dataset.id; const on = state.followedTags.includes(id); state.followedTags = on ? state.followedTags.filter((x) => x !== id) : [...state.followedTags, id]; K.checkTagLoad(state.me); save(); jobsRender(); toast(on ? 'Etiket takipten çıkarıldı' : 'Etiket takip ediliyor; ilanlarda öne çıkar'); };
  const listing = (id) => state.listings.find((l) => l.id === id);
  A['job-save'] = (el) => { const l = listing(el.dataset.id); if (!l) return; l.saved = !l.saved; save(); jobsRender(); toast(l.saved ? 'İlan kaydedildi' : 'İlan kayıtlardan çıkarıldı'); };
  A['job-apply'] = (el) => {
    const l = listing(el.dataset.id); if (!l || l.applied || K.isBrand()) return;
    const docs = state.docs.filter((d) => d.owner === state.me).length;
    confirmModal({ title: 'İlana başvur', text: `<b>${esc(l.title)}</b> · ${esc(P(l.page).name)}<br><br>Başvurunla birlikte adın, kullanıcı adın ve profilindeki ${docs ? `<b>${docs} belge</b> (CV, sertifika, proje)` : 'belgeler'} ilan sahibiyle paylaşılır.${docs ? '' : ' Henüz belge eklemedin; önce <a class="link" href="#/profil?tab=belgeler">CV’ni eklemek</a> isteyebilirsin.'}`, ok: 'Başvur', onOk: () => { l.applied = true; l.applicants++; save(); jobsRender(); toast('Başvurun iletildi'); } });
  };
  A['job-del'] = (el) => {
    const l = listing(el.dataset.id); if (!l || !(K.isBrand() && l.page === K.BRAND_PAGE)) return;
    confirmModal({ title: 'İlanı kaldır', text: `<b>${esc(l.title)}</b> ilanı yayından kaldırılacak. Bu işlem geri alınamaz.`, ok: 'Kaldır', danger: true, onOk: () => { state.listings = state.listings.filter((x) => x !== l); save(); jobsRender(); toast('İlan kaldırıldı'); } });
  };
  A['job-new'] = () => {
    if (!K.isBrand()) return;
    const min = new Date(Date.now() + 86400000).toISOString().slice(0, 10), max = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);
    openModal({
      title: 'İlan ver', form: 'job-post',
      body: `<div class="stack">
        <div class="field"><label for="jp-title">İlan başlığı</label><input class="input" id="jp-title" name="title" maxlength="80" required placeholder="Ör. Grafik tasarım stajyeri" aria-describedby="jp-title-err"><span class="field-error" id="jp-title-err" role="alert"></span></div>
        <div class="form-grid">
          <div class="field"><label for="jp-type">İlan türü</label><select class="select" id="jp-type" name="type">${V.JOB_TYPES.map((t) => `<option>${t}</option>`).join('')}</select></div>
          <div class="field"><label for="jp-mode">Çalışma şekli</label><select class="select" id="jp-mode" name="mode">${V.JOB_MODES.map((t) => `<option>${t}</option>`).join('')}</select></div>
          <div class="field"><label for="jp-city">Şehir</label><input class="input" id="jp-city" name="city" maxlength="30" value="Bursa"></div>
          <div class="field"><label for="jp-deadline">Son başvuru</label><input class="input" type="date" id="jp-deadline" name="deadline" min="${min}" max="${max}" required aria-describedby="jp-deadline-err"><span class="field-error" id="jp-deadline-err" role="alert"></span></div>
        </div>
        <fieldset class="field" style="border:0;padding:0;margin:0"><legend style="font-weight:700;font-size:14px;margin-bottom:6px">Etiketler <span class="muted" style="font-weight:500">(1–5 tane · ilan yalnızca bu etiketlerle ilgilenenlerin filtresinde öne çıkar)</span></legend>
          ${state.tags.length ? '' : '<p class="small muted" style="margin:0">Henüz etiket yok; topluluk liderleri ekleyince seçebilirsin.</p>'}<div class="tag-pick" id="jp-tags" aria-describedby="jp-tags-err">${state.tags.map((t) => `<label class="tag-check"><input type="checkbox" name="tags" value="${esc(t.id)}">${V.tagChip(t)}</label>`).join('')}</div>
          <span class="field-error" id="jp-tags-err" role="alert"></span></fieldset>
        <div class="field"><label for="jp-desc">Açıklama</label><textarea class="textarea" id="jp-desc" name="desc" rows="4" maxlength="600" required placeholder="Görev, aranan nitelikler, çalışma saatleri…" aria-describedby="jp-desc-err"></textarea><span class="field-error" id="jp-desc-err" role="alert"></span></div>
      </div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('briefcase', 'ico-sm')}Yayınla</button>`
    });
  };
(el) => { UI.sponsorCat = el.dataset.value; render({ keepScroll: true }); };
  A['notif-filter'] = (el) => { UI.notifFilter = el.dataset.value; render({ keepScroll: true }); };
  A['mod-filter'] = (el) => { UI.modFilter = el.dataset.value; render({ keepScroll: true }); };

  /* =============== form gönderimleri =============== */
  const F = {};
  F.interests = (f) => {
    if (!addInterest()) return;
    const list = [...f.querySelectorAll('input[name="t"]:checked')].map((x) => x.value);
    if (list.length > INT_MAX) return toast(`En fazla ${INT_MAX} konu seçebilirsin; ${list.length - INT_MAX} tanesini kaldır.`, 'info');
    saveInterests(list, 'İlgi alanların kaydedildi');
  };
  /* ---------- 4: reklamlar ---------- */
  const AD_CTAS = ['İncele', 'Menüyü gör', 'Rezervasyon', 'Kirala', 'Randevu al', 'Hemen al', 'Kayıt ol'];
  const AD_SCENES = ['coffee', 'mountain', 'camp', 'bike', 'music', 'code', 'city', 'sea'];
  const AD = (id) => (state.ads || []).find((a) => a.id === id);
  const myAd = (el) => { const a = AD(el.dataset.id); return a && K.isBrand() && a.page === K.BRAND_PAGE ? a : null; };
  F['ad-save'] = (f) => {
    if (!K.isBrand()) return;
    const title = f.title.value.trim(), text = f.text.value.trim(), url = K.safeUrl(f.url.value);
    const errs = {};
    if (title.length < 4) errs.title = 'Başlık en az 4 karakter olmalı.';
    if (text.length < 15) errs.text = 'Metin en az 15 karakter olmalı.';
    if (!url) errs.url = 'https:// ile başlayan geçerli bir bağlantı yaz.';
    showFieldErrors(f, errs); if (Object.keys(errs).length) return;
    state.ads = state.ads || [];
    state.ads.unshift({ id: uid('ad'), page: K.BRAND_PAGE, title: title.slice(0, 60), text: text.slice(0, 220), cta: AD_CTAS.includes(f.cta.value) ? f.cta.value : 'İncele', url, scene: AD_SCENES.includes(f.scene.value) ? f.scene.value : 'coffee', status: 'draft', ts: Date.now(), views: 0, clicks: 0 });
    refresh(); toast('Taslak kaydedildi · önizleyip onaya gönderebilirsin');
  };
  A['ad-preview'] = (el) => { const a = AD(el.dataset.id); if (!a || !(K.isSite() || (K.isBrand() && a.page === K.BRAND_PAGE))) return; openModal({ title: 'Reklam önizlemesi', body: `<p class="small muted">Ana sayfada gönderilerin arasında böyle görünecek.</p>${window.Views.adCard(a, true)}` }); };
  A['ad-submit'] = (el) => { const a = myAd(el); if (!a || !['draft', 'rejected'].includes(a.status)) return; a.status = 'review'; a.note = ''; a.ts = Date.now(); notify('request', `<b>${esc(P(a.page).name)}</b> reklamı onaya gönderdi: ${esc(a.title)}`, '#/site?tab=reklam', { site: true }); refresh(); toast('Reklam site yönetiminin onayına gönderildi'); };
  A['ad-pause'] = (el) => { const a = myAd(el); if (!a || !['live', 'paused'].includes(a.status)) return; a.status = a.status === 'live' ? 'paused' : 'live'; refresh(); toast(a.status === 'live' ? 'Reklam yeniden yayında' : 'Reklam durduruldu'); };
  A['ad-del'] = (el) => { const a = myAd(el); if (!a || a.status === 'review') return; confirmModal({ title: 'Reklamı sil', text: `<b>${esc(a.title)}</b> reklamı silinsin mi? Bu işlem geri alınamaz.`, ok: 'Sil', danger: true, onOk: () => { state.ads = state.ads.filter((x) => x !== a); refresh(); toast('Reklam silindi'); } }); };
  A['ad-open'] = (el) => { const a = AD(el.dataset.id); const u = a && a.status === 'live' && K.safeUrl(a.url); if (!u) return; a.clicks = (a.clicks || 0) + 1; save(); window.open(u, '_blank', 'noopener,noreferrer'); };
  A['ad-decide'] = (el) => {
    if (!K.isSite()) return;
    const a = AD(el.dataset.id); if (!a) return;
    if (el.dataset.ok && a.status === 'review') { a.status = 'live'; a.decided = Date.now(); notify('sponsor', `Reklamın onaylandı ve yayında: <b>${esc(a.title)}</b>`, '#/sponsorlar?tab=reklamlar', { for: ['marka'] }); refresh(); return toast('Reklam onaylandı · akışta yayında'); }
    openModal({ title: a.status === 'live' ? 'Reklamı yayından kaldır' : 'Reklamı reddet', form: 'ad-reject', formAttrs: `data-id="${esc(a.id)}"`, body: `<p class="small"><b>${esc(a.title)}</b> · ${esc(P(a.page)?.name || '')}</p><div class="field"><label for="adr-note">Gerekçe (sponsora iletilir)</label><textarea class="textarea" id="adr-note" name="note" maxlength="300" required placeholder="Ör. Bağlantı çalışmıyor, metinde abartılı ifade var"></textarea></div>`, foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-danger">${a.status === 'live' ? 'Yayından kaldır' : 'Reddet'}</button>` });
  };
  F['ad-reject'] = (f) => {
    if (!K.isSite()) return closeModal();
    const a = AD(f.dataset.id); if (!a) return closeModal();
    const note = f.note.value.trim(); if (note.length < 5) return toast('Kısa bir gerekçe yaz.', 'info');
    a.status = 'rejected'; a.note = note.slice(0, 300); a.decided = Date.now();
    notify('sponsor', `Reklamın onaylanmadı: <b>${esc(a.title)}</b> · ${esc(a.note)}`, '#/sponsorlar?tab=reklamlar', { for: ['marka'] });
    closeModal(); refresh(); toast('Reklam reddedildi · sponsora bildirildi');
  };
  /* ---------- 4: öne çıkarma (promosyon) ---------- */
  const promoTarget = (kind, id) => {
    if (kind === 'event') { const e = E(id); return e && K.eventCan(e, 'promo') && !K.isPast(e) ? { title: e.title, community: e.communities.find((c) => K.roleCan(c, 'promo')) } : null; }
    if (kind === 'listing') { const l = (state.listings || []).find((x) => x.id === id); return l && K.isBrand() && l.page === K.BRAND_PAGE && l.deadline > Date.now() ? { title: l.title, page: l.page } : null; }
    return null;
  };
  A['promo-open'] = (el) => {
    const kind = el.dataset.kind, id = el.dataset.id, t = promoTarget(kind, id); if (!t) return;
    if (K.promoOf(kind, id) || K.promoPending(kind, id)) return toast('Bu içerik için zaten öne çıkarma var', 'info');
    openModal({ title: 'Öne çıkar', form: 'promo-buy', formAttrs: `data-kind="${kind}" data-id="${esc(id)}"`,
      body: `<p class="small"><b>${esc(t.title)}</b> ${kind === 'event' ? 'Etkinlikler sayfasında en üstte' : 'İlanlar sayfasında en üstte'} “Öne çıkan” rozetiyle gösterilir.</p>
        <div class="radio-list promo-packs" role="radiogroup" aria-label="Paket">${K.PROMO_PACKS.map((pk, i) => `<label class="radio-item"><input type="radio" name="pack" value="${pk.days}" ${i === 1 ? 'checked' : ''}><span class="grow"><b>${pk.days} gün</b><span class="xs muted" style="display:block">Günlük ₺${(pk.price / pk.days).toFixed(0)}</span></span><b>₺${num(pk.price)}</b></label>`).join('')}</div>
        <div class="callout">${icon('info')}<span>Talebin site yönetiminin onayına gider; onaylanınca süre başlar. <b>Ödeme</b>, sunucu ve ödeme altyapısı kurulunca alınacak; şu an kart bilgisi istenmez, yalnızca paket kayda geçer.</span></div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('sparkle', 'ico-sm')}Talep gönder</button>` });
  };
  F['promo-buy'] = (f) => {
    const kind = f.dataset.kind, id = f.dataset.id, t = promoTarget(kind, id); if (!t) return closeModal();
    const sel = f.querySelector('input[name="pack"]:checked'); const pk = K.PROMO_PACKS.find((x) => String(x.days) === (sel && sel.value)); if (!pk) return toast('Bir paket seç.', 'info');
    if (K.promoOf(kind, id) || K.promoPending(kind, id)) return closeModal();
    state.promos = state.promos || [];
    state.promos.unshift({ id: uid('pr'), kind, target: id, by: state.me, community: t.community || '', page: t.page || '', days: pk.days, price: pk.price, status: 'review', ts: Date.now() });
    notify('request', `Öne çıkarma talebi: <b>${esc(t.title)}</b> · ${pk.days} gün · ₺${num(pk.price)}`, '#/site?tab=reklam', { site: true });
    closeModal(); refresh(); toast('Öne çıkarma talebin site yönetimine iletildi');
  };
  A['promo-decide'] = (el) => {
    if (!K.isSite()) return;
    const x = (state.promos || []).find((y) => y.id === el.dataset.id); if (!x || x.status !== 'review') return;
    const ok = !!el.dataset.ok;
    x.status = ok ? 'live' : 'rejected'; x.decided = Date.now(); if (ok) x.until = Date.now() + x.days * 86400000;
    const title = x.kind === 'event' ? (E(x.target) || {}).title : ((state.listings || []).find((l) => l.id === x.target) || {}).title;
    notify(x.kind === 'event' ? 'event' : 'sponsor', `Öne çıkarma talebin ${ok ? 'onaylandı' : 'onaylanmadı'}: <b>${esc(title || '')}</b>${ok ? ` · ${x.days} gün` : ''}`, x.kind === 'event' ? '#/etkinlik/' + x.target : '#/ilanlar?tab=benim', x.kind === 'event' ? { community: x.community, for: ['yonetici'] } : { for: ['marka'] });
    refresh(); toast(ok ? `Öne çıkarma onaylandı · ${x.days} gün yayında` : 'Öne çıkarma reddedildi');
  };
  /* ---------- 7: sponsoru puanla (onaylanan destekten sonra lider ya da moderatör) ---------- */
  const ratablePledge = (el) => { const n = N(el.dataset.need); const p = n && (n.pledges || []).find((x) => x.id === el.dataset.id); return n && p && p.status === 'approved' && K.roleCan(n.community, 'rate') ? { n, p } : null; };
  A['pledge-rate'] = (el) => {
    const x = ratablePledge(el); if (!x) return; const { n, p } = x;
    openModal({ title: 'Sponsoru puanla', form: 'pledge-rate', formAttrs: `data-need="${n.id}" data-id="${esc(p.id)}"`,
      body: `<p class="small"><b>${esc(P(p.page)?.name || 'Sponsor')}</b> · ${esc(n.title)} · ${num(p.approved ?? p.amount)} adet ${esc(p.kind)}</p><div><span class="label" style="display:block;margin-bottom:4px">Puanın</span><div class="star-input">${[5, 4, 3, 2, 1].map((s) => `<input type="radio" id="pr-st${s}" name="stars" value="${s}" ${s === 5 ? 'checked' : ''}><label for="pr-st${s}" title="${s} yıldız">${icon('star')}<span class="sr-only">${s} yıldız</span></label>`).join('')}</div></div><div class="field"><label for="pr-text">Yorum <span class="muted">(isteğe bağlı, sponsorun sayfasında görünür)</span></label><textarea class="textarea" id="pr-text" name="text" maxlength="300" placeholder="Teslimat zamanında mıydı, iletişim nasıldı?"></textarea></div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('star', 'ico-sm')}Puanla</button>` });
  };
  F['pledge-rate'] = (f) => {
    const x = ratablePledge(f); if (!x) return closeModal(); const { n, p } = x;
    const sel = f.querySelector('input[name="stars"]:checked'); const stars = sel ? Math.round(+sel.value) : 0;
    if (!(stars >= 1 && stars <= 5)) return toast('Bir puan seç.', 'info');
    p.rating = { stars, text: f.text.value.trim().slice(0, 300), by: state.me, ts: Date.now() };
    state.audit.push({ ts: Date.now(), who: state.me, text: `${P(p.page)?.name || 'Sponsor'} ${stars} yıldızla puanlandı (${n.title})` });
    notify('sponsor', `<b>${esc(C(n.community).name)}</b> desteğini ${stars} yıldızla puanladı: “${esc(n.title)}”`, '#/sayfa/' + p.page + '?tab=hakkinda', { for: ['marka'] });
    closeModal(); refresh(); toast('Sponsor puanlandı · puan sponsorun sayfasında görünür');
  };
  /* ---------- 9: sertifika PDF (tuvale çizilir, JPEG olarak tek sayfalık PDF'e gömülür; dış kütüphane yok) ---------- */
  function jpegPdf(dataUrl, w, h, title) {
    const bin = atob(dataUrl.split(',')[1]); const img = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) img[i] = bin.charCodeAt(i);
    const enc = new TextEncoder(); const parts = []; const offs = []; let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n${body}\nendobj\n`); };
    const W = 842, H = 595;   // A4 yatay (pt)
    const safeT = String(title).replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '').slice(0, 80) || 'Sertifika';
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    offs[4] = len; push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`); push(img); push('\nendstream\nendobj\n');
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    obj(6, `<< /Title (${safeT}) /Producer (Baglanti) >>`);
    const xref = len;
    push(`xref\n0 7\n0000000000 65535 f \n${[1, 2, 3, 4, 5, 6].map((n) => String(offs[n]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF`);
    const out = new Uint8Array(len); let o = 0; parts.forEach((b) => { out.set(b, o); o += b.length; }); return out;
  }
  A['cert-pdf'] = async (el) => {
    const u = U(el.dataset.user); if (!u) return;
    const c = K.certsOf(u.id).find((x) => x.id === el.dataset.id); if (!c) return toast('Sertifika bulunamadı', 'info');
    try { await document.fonts.ready; } catch (e) { /* yazı tipi beklenemezse varsayılanla devam */ }
    const W = 1754, H = 1240; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    const F1 = '"Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    const grd = g.createLinearGradient(0, 0, W, 0); grd.addColorStop(0, '#0E1A4A'); grd.addColorStop(1, '#5A2FC2');
    g.fillStyle = grd; g.fillRect(0, 0, W, 26); g.fillRect(0, H - 26, W, 26);
    g.strokeStyle = '#d9def0'; g.lineWidth = 3; g.strokeRect(70, 80, W - 140, H - 160);
    g.textAlign = 'center'; g.fillStyle = '#5A2FC2'; g.font = `700 34px ${F1}`; g.fillText('USTAWORLD · ETKİNLİK PORTALI', W / 2, 190);
    g.fillStyle = '#14161c'; g.font = `800 92px ${F1}`; g.fillText(c.kind === 'training' ? 'Eğitim Sertifikası' : 'Katılım Sertifikası', W / 2, 330);
    g.fillStyle = '#5b6070'; g.font = `500 34px ${F1}`; g.fillText('Bu belge,', W / 2, 430);
    g.fillStyle = '#14161c'; g.font = `800 76px ${F1}`; g.fillText(u.name, W / 2, 540);
    g.fillStyle = '#5A2FC2'; g.fillRect(W / 2 - 220, 572, 440, 4);
    g.fillStyle = '#5b6070'; g.font = `500 34px ${F1}`;
    const line2 = c.kind === 'training' ? `“${c.title}” eğitimini${c.hours ? ` (${c.hours} saat)` : ''} başarıyla tamamladığını` : `“${c.title}” etkinliğine katıldığını`;
    const fit = (txt, size, weight, y, color) => { let s = size; do { g.font = `${weight} ${s}px ${F1}`; s -= 2; } while (g.measureText(txt).width > W - 300 && s > 18); g.fillStyle = color; g.fillText(txt, W / 2, y); };
    fit(line2, 40, 600, 660, '#14161c');
    g.fillStyle = '#5b6070'; g.font = `500 34px ${F1}`; g.fillText('belgeler.', W / 2, 720);
    fit(`${c.kind === 'training' ? 'Eğitmen' : 'Düzenleyen'}: ${c.by || '—'}`, 32, 600, 820, '#14161c');
    g.font = `500 30px ${F1}`; g.fillStyle = '#5b6070'; g.fillText(new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }).format(c.ts), W / 2, 870);
    g.textAlign = 'left'; g.font = `600 26px ${F1}`; g.fillStyle = '#8c909e'; g.fillText(`Doğrulama kodu: ${K.certCode(u.id, c.id)}`, 120, H - 130);
    g.textAlign = 'right'; g.fillText('Bu sertifika Ustaworld platformu üzerinden düzenlenmiştir.', W - 120, H - 130);
    g.beginPath(); g.arc(W - 250, 930, 78, 0, Math.PI * 2); g.fillStyle = grd; g.fill(); g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = `800 30px ${F1}`; g.fillText('ONAYLI', W - 250, 942);
    const pdf = jpegPdf(cv.toDataURL('image/jpeg', 0.92), W, H, `${c.title} - ${u.name}`);
    const slug = (x) => K.lower(x).replace(/[^a-z0-9ğüşıöç]+/g, '-').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/^-|-$/g, '').slice(0, 40);
    if (downloadFile(`sertifika-${slug(c.title)}.pdf`, pdf, 'application/pdf')) toast('Sertifika PDF olarak indirildi');
  };
  /* ---------- 10: projeler ---------- */
  const PJ = (id) => (state.projects || []).find((x) => x.id === id);
  const projConv = (x, create) => { let c = state.conversations.find((y) => y.id === x.conv); if (!c && create) { c = { id: x.conv, kind: 'group', project: x.id, title: x.title, subtitle: 'Proje grubu', online: false, unread: 0, messages: [] }; state.conversations.unshift(c); } return c; };
  A['project-new'] = () => {
    const comms = Object.values(state.communities).filter((c) => c.joined || K.MANAGED.includes(c.id));
    openModal({ title: 'Proje oluştur', form: 'project-new', body: `<p class="small muted">Proje oluşturunca otomatik bir proje grubu (sohbet) açılır ve sen proje lideri olursun. Katılmak isteyenleri sen onaylarsın.</p><div class="form-grid"><div class="field full"><label for="pj-title">Proje adı *</label><input class="input" id="pj-title" name="title" maxlength="70" required></div><div class="field full"><label for="pj-desc">Açıklama *</label><textarea class="textarea" id="pj-desc" name="desc" maxlength="500" required placeholder="Ne yapıyorsunuz, kimleri arıyorsunuz?"></textarea></div><div class="field full"><label for="pj-comm">Topluluk <span class="muted">(isteğe bağlı)</span></label><select class="select" id="pj-comm" name="comm"><option value="">Bağımsız proje</option>${comms.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div></div>`, foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('plus', 'ico-sm')}Oluştur</button>` });
  };
  F['project-new'] = (f) => {
    const title = f.title.value.trim().replace(/\s+/g, ' '), desc = f.desc.value.trim();
    if (title.length < 4) return toast('Proje adı en az 4 karakter olmalı.', 'info');
    if (desc.length < 15) return toast('Açıklamayı biraz daha ayrıntılı yaz (en az 15 karakter).', 'info');
    const x = { id: uid('pj'), title: title.slice(0, 70), desc: desc.slice(0, 500), owner: state.me, community: f.comm.value && C(f.comm.value) ? f.comm.value : '', members: [state.me], requests: [], ts: Date.now() };
    x.conv = 'c-' + x.id;
    state.projects = state.projects || []; state.projects.unshift(x);
    const c = projConv(x, true); c.messages.push({ from: 'me', text: `“${x.title}” proje grubu oluşturuldu. Proje lideri: ${me().name}.`, ts: Date.now() });
    closeModal(); save(); location.hash = '#/proje/' + x.id; toast('Proje ve proje grubu oluşturuldu · proje liderisin');
  };
  A['project-join'] = (el) => {
    const x = PJ(el.dataset.id); if (!x || x.members.includes(state.me)) return;
    x.requests = x.requests || [];
    if (x.requests.includes(state.me)) { x.requests = x.requests.filter((id) => id !== state.me); refresh(); return toast('Katılma isteğin geri çekildi'); }
    x.requests.push(state.me); refresh(); toast(`Katılma isteğin ${U(x.owner)?.name || 'proje liderine'} iletildi`);
  };
  A['project-chat'] = (el) => { const x = PJ(el.dataset.id); if (!x || !x.members.includes(state.me)) return; projConv(x, true); save(); };
  A['project-req'] = (el) => {
    const x = PJ(el.dataset.id); if (!x || x.owner !== state.me) return;
    const u = U(el.dataset.user); if (!u || !(x.requests || []).includes(u.id)) return;
    x.requests = x.requests.filter((id) => id !== u.id);
    if (el.dataset.ok) { x.members.push(u.id); const c = projConv(x, true); c.messages.push({ from: 'me', text: `${u.name} proje grubuna katıldı. Hoş geldin!`, ts: Date.now() }); }
    refresh(); toast(el.dataset.ok ? `${u.name} projeye eklendi · proje grubunda` : 'İstek reddedildi');
  };
  A['project-kick'] = (el) => {
    const x = PJ(el.dataset.id); const u = U(el.dataset.user); if (!x || !u || x.owner !== state.me || u.id === x.owner) return;
    confirmModal({ title: 'Projeden çıkar', text: `<b>${esc(u.name)}</b> projeden ve proje grubundan çıkarılsın mı?`, ok: 'Çıkar', danger: true, onOk: () => { x.members = x.members.filter((id) => id !== u.id); const c = projConv(x); if (c) c.messages.push({ from: 'me', text: `${u.name} projeden çıkarıldı.`, ts: Date.now() }); refresh(); toast('Üye projeden çıkarıldı'); } });
  };
  A['project-leave'] = (el) => {
    const x = PJ(el.dataset.id); if (!x || x.owner === state.me || !x.members.includes(state.me)) return;
    confirmModal({ title: 'Projeden ayrıl', text: `<b>${esc(x.title)}</b> projesinden ve proje grubundan ayrılmak istiyor musun?`, ok: 'Ayrıl', danger: true, onOk: () => { x.members = x.members.filter((id) => id !== state.me); state.conversations = state.conversations.filter((c) => c.id !== x.conv); refresh(); toast('Projeden ayrıldın'); } });
  };
  A['project-del'] = (el) => {
    const x = PJ(el.dataset.id); if (!x || x.owner !== state.me) return;
    confirmModal({ title: 'Projeyi kapat', text: `<b>${esc(x.title)}</b> projesi ve proje grubu sohbeti kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`, ok: 'Projeyi kapat', danger: true, onOk: () => { state.projects = state.projects.filter((y) => y !== x); state.conversations = state.conversations.filter((c) => c.id !== x.conv); save(); location.hash = '#/projeler'; toast('Proje kapatıldı'); } });
  };
  /* ---------- 11: eğitimler ---------- */
  const TRN = (id) => (state.trainings || []).find((t) => t.id === id);
  A['training-new'] = () => {
    if (!K.canCreateTraining()) return;
    const ac = K.myAcademic();
    const comms = K.isAdmin() ? K.MANAGED.map(C).filter(Boolean) : ac ? ac.communities.map(C).filter(Boolean) : Object.values(state.communities);
    if (!comms.length) return toast('Eğitim açabileceğin bir topluluk yok', 'info');
    const insOpts = K.isAcademic() && ac ? `<option value="academic:${esc(ac.id)}">${esc(ac.title + ' ' + ac.name)} (sen)</option>` : K.isBrand() ? `<option value="page:${K.BRAND_PAGE}">${esc(P(K.BRAND_PAGE).name)} (sayfan)</option>` : `<optgroup label="Hocalar">${(state.academics || []).map((a) => `<option value="academic:${esc(a.id)}">${esc(a.title + ' ' + a.name)}</option>`).join('')}</optgroup><optgroup label="Şirketler">${Object.values(state.pages).map((pg) => `<option value="page:${pg.id}">${esc(pg.name)}</option>`).join('')}</optgroup>`;
    openModal({ title: 'Eğitim aç', form: 'training-new', body: `<p class="small muted">${K.isAdmin() ? 'Eğitmeni seç; eğitim, <b>eğitmen onaylayınca</b> yayınlanır.' : 'Eğitmen sen olduğun için eğitim onayınla hemen yayınlanır.'}</p><div class="form-grid">
      <div class="field full"><label for="tr-title">Eğitim adı *</label><input class="input" id="tr-title" name="title" maxlength="80" required></div>
      <div class="field full"><label for="tr-desc">Açıklama *</label><textarea class="textarea" id="tr-desc" name="desc" maxlength="400" required></textarea></div>
      <div class="field"><label for="tr-ins">Eğitmen *</label><select class="select" id="tr-ins" name="ins">${insOpts}</select></div>
      <div class="field"><label for="tr-comm">Topluluk *</label><select class="select" id="tr-comm" name="comm">${comms.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="tr-date">Tarih *</label><input class="input" type="date" id="tr-date" name="date" required></div>
      <div class="field"><label for="tr-time">Saat</label><input class="input" type="time" id="tr-time" name="time" value="18:00"></div>
      <div class="field"><label for="tr-hours">Süre (saat)</label><input class="input" type="number" id="tr-hours" name="hours" min="1" max="40" value="2" inputmode="numeric"></div>
      <div class="field"><label for="tr-seats">Kontenjan</label><input class="input" type="number" id="tr-seats" name="seats" min="1" max="1000" value="30" inputmode="numeric"></div></div>`, foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('school', 'ico-sm')}Eğitimi aç</button>` });
  };
  F['training-new'] = (f) => {
    if (!K.canCreateTraining()) return closeModal();
    const title = f.title.value.trim(), desc = f.desc.value.trim();
    const [ik, iid] = String(f.ins.value).split(':');
    const instructor = { kind: ik === 'page' ? 'page' : 'academic', id: iid };
    const insOk = instructor.kind === 'page' ? !!state.pages[iid] : (state.academics || []).some((a) => a.id === iid);
    if (!insOk) return toast('Geçerli bir eğitmen seç.', 'info');
    if (K.isAcademic() && !(instructor.kind === 'academic' && (K.myAcademic() || {}).id === iid)) return toast('Akademisyen yalnızca kendi eğitimini açabilir.', 'info');
    if (K.isBrand() && !(instructor.kind === 'page' && iid === K.BRAND_PAGE)) return toast('Sponsor yalnızca kendi sayfası adına eğitim açabilir.', 'info');
    if (!C(f.comm.value) || (K.isAdmin() && !K.MANAGED.includes(f.comm.value))) return toast('Geçerli bir topluluk seç.', 'info');
    if (title.length < 4) return toast('Eğitim adı en az 4 karakter olmalı.', 'info');
    if (desc.length < 15) return toast('Açıklama en az 15 karakter olmalı.', 'info');
    const [y, mo, d] = String(f.date.value).split('-').map(Number); const [h, mi] = String(f.time.value || '18:00').split(':').map(Number);
    const start = y ? new Date(y, mo - 1, d, h || 0, mi || 0).getTime() : NaN;
    if (!(start > Date.now() && start < Date.now() + 366 * 86400000)) return toast('Bugünden sonra, en fazla bir yıl içinde bir tarih seç.', 'info');
    const t = { id: uid('tr'), title: title.slice(0, 80), desc: desc.slice(0, 400), community: f.comm.value, instructor, start, hours: Math.min(40, Math.max(1, Math.round(+f.hours.value || 2))), seats: Math.min(1000, Math.max(1, Math.round(+f.seats.value || 30))), status: 'pending', createdBy: state.me, enrolled: [], ts: Date.now() };
    if (K.isInstructor(t)) { t.status = 'published'; t.decided = Date.now(); }
    else notify('event', `<b>${esc(C(t.community).name)}</b> seni eğitmen olarak gösterdi: “${esc(t.title)}”. Onaylarsan yayınlanır.`, '#/egitimler?tab=onay', { for: [instructor.kind === 'page' ? 'marka' : 'akademisyen'] });
    state.trainings = state.trainings || []; state.trainings.unshift(t);
    closeModal(); location.hash = '#/egitimler?tab=' + (t.status === 'published' ? 'yayinda' : 'acilan'); refresh();
    toast(t.status === 'published' ? 'Eğitim yayınlandı' : 'Eğitim oluşturuldu · eğitmenin onayına gönderildi');
  };
  A['training-decide'] = (el) => {
    const t = TRN(el.dataset.id); if (!t || t.status !== 'pending' || !K.isInstructor(t)) return;
    const ok = !!el.dataset.ok;
    const go = () => { t.status = ok ? 'published' : 'declined'; t.decided = Date.now(); notify('event', `“${esc(t.title)}” eğitimi eğitmen tarafından ${ok ? 'onaylandı ve yayınlandı' : 'reddedildi'}`, '#/egitimler?tab=acilan', { community: t.community, for: ['yonetici'] }); refresh(); toast(ok ? 'Eğitim yayınlandı · kayıtlar açıldı' : 'Eğitim reddedildi'); };
    if (ok) go(); else confirmModal({ title: 'Eğitimi reddet', text: `<b>${esc(t.title)}</b> eğitimini vermeyi reddetmek istiyor musun? Eğitim yayınlanmaz.`, ok: 'Reddet', danger: true, onOk: go });
  };
  A['training-enroll'] = (el) => {
    const t = TRN(el.dataset.id); if (!t || t.status !== 'published' || t.start < Date.now()) return;
    t.enrolled = t.enrolled || [];
    if (t.enrolled.includes(state.me)) { t.enrolled = t.enrolled.filter((id) => id !== state.me); refresh(); return toast('Eğitim kaydın iptal edildi'); }
    if (t.enrolled.length >= (+t.seats || Infinity)) return toast('Kontenjan dolu', 'info');
    t.enrolled.push(state.me); refresh(); toast('Eğitime kayıt oldun · tamamlayınca sertifikan profilinde oluşur');
  };
  /* ---------- 12: e-dergi ---------- */
  A['mag-new'] = () => {
    if (!K.commsFor('learn').length) return;
    const now = Date.now();
    const evs = state.events.filter((e) => e.start < now && K.eventCan(e, 'learn')).sort((a, b) => b.start - a.start);
    if (!evs.length) return toast('Dergiye eklenecek geçmiş etkinlik yok', 'info');
    openModal({ title: 'Yeni e-dergi sayısı', form: 'mag-new', body: `<p class="small muted">Seçtiğin geçmiş etkinliklerin açıklaması, puanları, katılımcı yorumları ve sosyal medya paylaşımları dergi sayfasına otomatik eklenir.</p><div class="form-grid">
      <div class="field"><label for="mg-comm">Topluluk</label><select class="select" id="mg-comm" name="comm">${K.commsFor('learn').map((id) => `<option value="${id}">${esc(C(id).name)}</option>`).join('')}</select></div>
      <div class="field"><label for="mg-issue">Sayı</label><input class="input" id="mg-issue" name="issue" maxlength="30" value="Sayı ${((state.magazines || []).length + 1)}"></div>
      <div class="field full"><label for="mg-title">Başlık *</label><input class="input" id="mg-title" name="title" maxlength="70" required placeholder="Ör. Kış Bülteni"></div>
      <div class="field full"><label for="mg-intro">Giriş yazısı *</label><textarea class="textarea" id="mg-intro" name="intro" maxlength="800" required></textarea></div>
      <fieldset class="field full" style="border:0;padding:0;margin:0"><legend class="label" style="margin-bottom:6px">Etkinlikler (seçtiğin toplulukla ilgili olanlar)</legend><div class="stack" style="gap:6px">${evs.map((e) => `<label class="radio-item"><input type="checkbox" name="ev" value="${e.id}"><span class="grow">${esc(e.title)} <span class="xs muted">· ${e.communities.map((c) => esc(C(c)?.name || '')).join(' + ')} · ${K.fmt.short(e.start)}</span></span></label>`).join('')}</div></fieldset></div>`, foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('file', 'ico-sm')}Yayınla</button>` });
  };
  F['mag-new'] = (f) => {
    const comm = K.roleCan(f.comm.value, 'learn') ? f.comm.value : '';
    const evs = $$('input[name="ev"]:checked', f).map((x) => x.value).filter((id) => { const e = E(id); return e && e.start < Date.now() && e.communities.includes(comm); });
    const title = f.title.value.trim(), intro = f.intro.value.trim();
    if (!comm) return toast('Topluluk seç.', 'info');
    if (title.length < 3) return toast('Bir başlık yaz.', 'info');
    if (intro.length < 20) return toast('Giriş yazısı en az 20 karakter olmalı.', 'info');
    if (!evs.length) return toast('Seçtiğin toplulukla ilgili en az bir geçmiş etkinlik seç.', 'info');
    const m = { id: uid('mg'), community: comm, title: title.slice(0, 70), issue: (f.issue.value.trim() || 'Yeni sayı').slice(0, 30), intro: intro.slice(0, 800), events: evs, by: state.me, ts: Date.now() };
    state.magazines = state.magazines || []; state.magazines.unshift(m);
    state.audit.push({ ts: Date.now(), who: state.me, text: `E-dergi yayınlandı: ${m.title} (${C(comm).name})` });
    closeModal(); save(); location.hash = '#/edergi/' + m.id; toast('E-dergi sayısı yayınlandı');
  };
  A['mag-print'] = () => window.print();
  /* ---------- 12: kurumsal sayfalar (site yönetimi düzenler) ---------- */
  F['site-pages'] = (f) => {
    if (!K.isSite()) return;
    const sp = state.sitePages = state.sitePages || {};
    sp.about = f.about.value.trim().slice(0, 1500); sp.vision = f.vision.value.trim().slice(0, 1000);
    sp.values = f.values.value.split('\n').map((x) => x.trim().slice(0, 120)).filter(Boolean).slice(0, 10);
    const dom = f.domain.value.trim().toLowerCase();
    sp.domain = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(dom) ? dom.slice(0, 60) : '';
    refresh(); toast('Kurumsal sayfalar güncellendi');
  };
  F['team-add'] = (f) => {
    if (!K.isSite()) return;
    const name = f.name.value.trim(), role = f.role.value.trim();
    if (name.length < 3 || role.length < 2) return toast('Ad ve görev gerekli.', 'info');
    const sp = state.sitePages = state.sitePages || {}; sp.team = sp.team || [];
    if (sp.team.length >= 30) return toast('En fazla 30 ekip üyesi eklenebilir', 'info');
    sp.team.push({ name: name.slice(0, 60), role: role.slice(0, 60), bio: f.bio.value.trim().slice(0, 140) });
    refresh(); toast('Ekip üyesi eklendi');
  };
  A['team-del'] = (el) => { if (!K.isSite()) return; const sp = state.sitePages || {}; const i = +el.dataset.i; if (!sp.team || !sp.team[i]) return; confirmModal({ title: 'Ekip üyesini kaldır', text: `<b>${esc(sp.team[i].name)}</b> Takımımız sayfasından kaldırılsın mı?`, ok: 'Kaldır', danger: true, onOk: () => { sp.team.splice(i, 1); refresh(); toast('Kaldırıldı'); } }); };
  // Etkinlik sosyal medya linkleri: düzenleyen topluluğun moderatör/yöneticisi ekler ve kaldırır
  F['social-add'] = (f) => {
    const e = E(f.dataset.id); if (!e || !K.canSeeResponses(e)) return toast('Linkleri yalnızca etkinliği düzenleyen topluluğun yetkilileri ekleyebilir', 'info');
    const raw = f.url.value.trim();
    const ok = K.socialOf(raw);
    showFieldErrors(f, {});
    if (!raw) return showFieldErrors(f, { url: 'Paylaşımın linkini yapıştır.' });
    if (!ok) return showFieldErrors(f, { url: K.socialErr(raw) });
    e.social = (e.social || []).filter((s) => K.socialOf(s.url));
    if (e.social.length >= K.SOCIAL_MAX) return toast(`En fazla ${K.SOCIAL_MAX} link eklenebilir`, 'info');
    if (e.social.some((s) => s.url === ok.url)) return showFieldErrors(f, { url: 'Bu link zaten ekli.' });
    if (e.srv) return window.Sync.eventSocial(e.id, { url: ok.url }).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast(`${K.SOCIALS[ok.net].label} linki eklendi · etkinlik kartında görünüyor`); });
    e.social.push({ id: uid('sm'), net: ok.net, url: ok.url, by: state.me, ts: Date.now() });
    state.audit.push({ ts: Date.now(), who: state.me, text: `“${e.title}” etkinliğine ${K.SOCIALS[ok.net].label} paylaşım linki eklendi` });
    refresh(); toast(`${K.SOCIALS[ok.net].label} linki eklendi · etkinlik kartında görünüyor`);
  };
  A['social-del'] = (el) => {
    const e = E(el.dataset.e); if (!e || !K.canSeeResponses(e)) return;
    const s = (e.social || []).find((x) => x.id === el.dataset.id); if (!s) return;
    const label = (K.SOCIALS[s.net] || { label: 'Sosyal medya' }).label;
    confirmModal({ title: 'Linki kaldır', text: `<b>${esc(label)}</b> paylaşım linki etkinlik kartından kaldırılsın mı? Sosyal medyadaki gönderi etkilenmez.`, ok: 'Kaldır', danger: true, onOk: () => {
      if (e.srv) return window.Sync.eventSocial(e.id, { remove: s.id }).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast('Link kaldırıldı'); });
      e.social = e.social.filter((x) => x.id !== s.id);
      state.audit.push({ ts: Date.now(), who: state.me, text: `“${e.title}” etkinliğinden ${label} paylaşım linki kaldırıldı` });
      refresh(); toast('Link kaldırıldı');
    } });
  };
  // Akademisyen: lideri öğrenci numarasıyla ata · Site yöneticisi: akademisyen ekle
  F['adm-search'] = (f) => { UI.adm.q = f.q.value.trim(); UI.adm.page = 0; UI.adm.users = null; UI.adm.error = ''; render({ keepScroll: true }); };
  F['adm-perms'] = async (f) => {
    const v = f.tag.value, on = v !== 'off', b = f.querySelector('.btn-primary');
    const had = pm.tags.find((t) => t.id === v), perms = on ? [...pm.extra].filter((k) => !had || !had.perms.includes(k)) : [];
    b.disabled = true;
    const res = await window.Sync.admin('set', { user: +f.dataset.id, on, tag: had ? v : '', perms });
    if (!res.ok) { b.disabled = false; return toast(res.error, 'info'); }
    UI.adm.over = res; UI.adm.users = null; UI.adm.error = '';
    closeModal(); window.Sync.load(true); render({ keepScroll: true }); toast(on ? 'Yetkiler kaydedildi' : 'Bütün yetkileri alındı');
  };
  const accName = (f, skip) => {
    const x = V.accessForm(), n = f.name.value.trim().replace(/\s+/g, ' ');
    if (!x) return '';
    if (n.length < 2) { toast('Tag adı en az 2 karakter olmalı', 'info'); return ''; }
    if (x.tags.some((t) => t.id !== skip && lower(t.name) === lower(n))) { toast('Bu adla bir tag zaten var', 'info'); return ''; }
    return n;
  };
  F['acc-tag'] = (f) => {
    const n = accName(f); if (!n) return;
    const x = UI.access; if (x.tags.length >= 10) return toast('En fazla 10 tag olabilir', 'info');
    x.tags.push({ id: 't' + Math.random().toString(36).slice(2, 10), name: n, perms: [] }); accDraw(); toast(`“${n}” eklendi; şimdi yetkilerini tikle`);
  };
  F['acc-name'] = (f) => {
    const n = accName(f, f.dataset.id), t = n && UI.access.tags.find((y) => y.id === f.dataset.id); if (!t) return;
    t.name = n; closeModal(); accDraw();
  };
  F['adm-perm-find'] = async (f) => {
    const q = f.q.value.trim(); if (q.length < 2) return toast('Kişinin adını, kullanıcı adını ya da e-postasını yaz', 'info');
    const b = f.querySelector('button'); b.disabled = true;
    const res = await window.Sync.admin('users', { q, page: 0 });
    b.disabled = false;
    if (!res.ok) return toast(res.error, 'info');
    const list = res.users.filter((u) => !u.admin && u.kind !== 'sponsor').slice(0, 10);
    if (!list.length) return toast('Yetki verilebilecek bir üye bulunamadı', 'info');
    if (list.length === 1) { const x = document.createElement('button'); x.dataset.id = list[0].id; return A['adm-perms'](x); }
    openModal({ title: 'Kişi seç', body: `<div class="list">${list.map((u) => `<div class="list-item"><span class="grow" style="min-width:0"><b>${esc(u.name)}</b><span style="overflow-wrap:anywhere">@${esc(u.username)} · ${esc(u.email)}${u.verified ? '' : ' · doğrulanmadı'}</span></span><button class="btn btn-sm" data-action="adm-perms" data-id="${u.id}" ${u.verified ? '' : 'disabled'} aria-label="${esc(u.name)} kişisini seç">Seç</button></div>`).join('')}</div>${res.total > list.length ? '<p class="xs muted">Aradığın kişi yoksa aramayı daralt.</p>' : ''}`, foot: '<button class="btn" data-action="close-modal">Vazgeç</button>' });
  };
  F['adm-advisor'] = async (f) => {
    const email = f.email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) return toast('Hocanın e-postasını yaz', 'info');
    const b = f.querySelector('button'); b.disabled = true;
    const res = await window.Sync.admin('advisor', { community: f.dataset.id, email, on: true });
    if (!res.ok) { b.disabled = false; return toast(res.error, 'info'); }
    UI.adm.over = res; closeModal(); render({ keepScroll: true }); toast(`${res.name}, ${C(f.dataset.id).name} danışmanı oldu`);
  };
  F['lead-assign'] = (f) => {
    const a = K.myAcademic(); const c = C(f.dataset.id);
    if (!c || !(K.can('roles') || K.roleCan(c.id, 'lead'))) return toast('Bu topluluğun liderini atama yetkin yok', 'info');
    const no = f.no.value.trim();
    if (!/^[0-9A-Za-z]{4,15}$/.test(no)) return toast('Geçerli bir öğrenci numarası yaz (4–15 harf ya da rakam).', 'info');
    if (window.Sync.onCommunity(c.id)) return window.Sync.leadAssign(c.id, no).then((q) => {
      if (!q.ok || !q.candidate) return toast(q.error || 'Üye bulunamadı', 'info');
      const w = q.candidate, old = c.admins.map(U).filter(Boolean);
      const who = `<div class="callout">${icon('user')}<span><b>${esc(w.name)}</b> · @${esc(w.username)}<br>Öğr. no ${esc(w.studentNo)}${w.dept ? ' · ' + esc(w.dept) : ''}<br>Hesap ${esc(new Date(w.created).toLocaleDateString('tr-TR'))} tarihinde açıldı</span></div>${w.verified ? '' : '<p class="small"><b>Bu hesabın e-postası doğrulanmadı.</b> Öğrenci numarası tek başına kanıt değildir; atamadan önce kullanıcı adını kişinin kendisine sor.</p>'}`;
      confirmModal({ title: 'Lider ata', text: `${who}<p>Bu kişi <b>${esc(c.name)}</b> lideri olsun mu?${old.length ? ` Mevcut lider <b>${esc(old.map((x) => x.name).join(', '))}</b> moderatör olarak kalır.` : ''} Lider üyelik onaylarını, etkinlikleri ve moderatörleri yönetir.</p>`, ok: 'Lider yap', onOk: async () => {
        const d = await window.Sync.leadAssign(c.id, no, w.id);
        if (!d.ok) return toast(d.error, 'info');
        const u = d.assigned === d.me ? me() : U('x' + d.assigned);
        const name = u ? u.name : 'Üye';
        if (a) state.audit.push({ ts: Date.now(), who: state.me, by: acadBy(a), text: `${name} ${c.name} lideri olarak atandı` });
        refresh(); toast(`${name} artık ${c.name} lideri`);
      } });
    });
    const u = Object.values(state.users).find((x) => x.studentNo && String(x.studentNo).toLowerCase() === no.toLowerCase());
    if (!u) return toast('Bu öğrenci numarasıyla kayıtlı üye bulunamadı', 'info');
    if (c.admins.includes(u.id)) return toast(`${u.name} zaten ${c.name} lideri`, 'info');
    const old = c.admins.map(U).filter(Boolean);
    confirmModal({ title: 'Lider ata', text: `<b>${esc(u.name)}</b> (öğr. no ${esc(u.studentNo)}${u.dept ? ' · ' + esc(u.dept) : ''}) <b>${esc(c.name)}</b> lideri olsun mu?${old.length ? ` Mevcut lider <b>${esc(old.map((x) => x.name).join(', '))}</b> moderatör olarak kalır.` : ''} Lider üyelik onaylarını, etkinlikleri ve moderatörleri yönetir.`, ok: 'Lider yap', onOk: () => {
      c.admins = [u.id];
      c.moderators = [u.id, ...c.moderators.filter((x) => x !== u.id)];
      state.audit.push({ ts: Date.now(), who: state.me, by: acadBy(a), text: `${u.name} ${c.name} lideri olarak atandı` });
      notify('community', `<b>${esc(a.title)} ${esc(a.name)}</b>, <b>${esc(u.name)}</b> kişisini <b>${esc(c.name)}</b> lideri olarak atadı`, '#/topluluk/' + c.id + '?tab=hakkinda', { community: c.id, for: ['yonetici', 'moderator', 'akademisyen'] });
      refresh(); toast(`${u.name} artık ${c.name} lideri`);
    } });
  };
  F['acad-add'] = (f) => {
    if (!K.isSite()) return;
    const name = f.name.value.trim(), email = f.email.value.trim(), dept = f.dept.value.trim();
    const title = ACAD_TITLES.includes(f.title.value) ? f.title.value : ACAD_TITLES[0];
    if (name.length < 3) return toast('Akademisyenin adını ve soyadını yaz.', 'info');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return toast('Geçerli bir e-posta adresi yaz.', 'info');
    state.academics = state.academics || [];
    if (state.academics.some((x) => x.email.toLowerCase() === email.toLowerCase())) return toast('Bu e-postayla kayıtlı bir akademisyen zaten var.', 'info');
    const comms = $$('input[name="comms"]:checked', f).map((x) => x.value).filter((id) => C(id));
    state.academics.push({ id: uid('ak'), title, name: name.slice(0, 60), email: email.slice(0, 120), dept: dept.slice(0, 80), communities: comms, ts: Date.now() });
    state.audit.push({ ts: Date.now(), who: state.me, by: siteBy(), text: `${title} ${name} akademisyen olarak eklendi` });
    refresh(); toast(`${title} ${name} sisteme eklendi`);
  };
  F['admin-login'] = async (f) => {
    const box = $('#ad-alert'); const btn = f.querySelector('.btn-primary');
    if (btn) btn.disabled = true;
    const res = await window.Admin.login(f.user.value, f.password.value);
    if (btn) btn.disabled = false;
    if (!res.ok) { if (box) { box.textContent = res.error; box.hidden = false; } f.password.value = ''; return; }
    K.sync(); location.hash = '#/site'; toast(`Hoş geldin, ${res.name}`);
  };
  F['admin-make'] = async (f) => {
    const box = $('#am-alert'); const show = (t) => { if (box) { box.textContent = t; box.hidden = !t; } };
    if (f.password.value !== f.confirm.value) return show('Şifreler eşleşmiyor.');
    const res = await window.Admin.makeEntry(f.user.value, f.name.value, f.password.value, f.owner && f.owner.checked);
    if (!res.ok) return show(res.error);
    show(''); f.password.value = ''; f.confirm.value = '';
    const out = $('#am-out'); $('#am-line').value = res.line; out.hidden = false;
  };
  F['event-form'] = (f) => {
    const e = E(f.dataset.id); if (!e || !e.form) return closeModal();
    const val = (n) => { const el = f.elements[n]; if (!el) return ''; return String(el.value ?? '').trim(); };
    const a = { name: val('name'), email: val('email').toLowerCase() };
    if (a.name.length < 3) return toast('Adını ve soyadını yaz.', 'info');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(a.email)) return toast('Geçerli bir e-posta adresi yaz.', 'info');
    for (const k of e.form.fields) {
      a[k] = val(k);
      if (k === 'phone' && a[k].replace(/\D/g, '').length < 10) return toast('Telefon numaranı yaz (en az 10 rakam).', 'info');
      if (k === 'studentNo' && !/^[0-9A-Za-z]{4,15}$/.test(a[k])) return toast('Öğrenci numaranı yaz (4–15 harf ya da rakam).', 'info');
      if (k === 'dept' && a[k].length < 3) return toast('Okulunu ve bölümünü yaz.', 'info');
    }
    for (const q of e.form.questions) {
      a[q.id] = q.type === 'choice' ? (q.options.includes(val(q.id)) ? val(q.id) : '') : val(q.id);
      if (q.required && !a[q.id]) return toast(`“${q.label}” sorusunu yanıtla.`, 'info');
    }
    // Kontrol ekranı: yanıtlar listelenir, kişi emin olunca gönderir
    formDraft = { id: e.id, a };
    const prev = (e.responses || []).some((x) => x.user === state.me);
    const rows = V.formColumns(e).map(([k, l]) => `<div><dt>${esc(l)}</dt><dd>${esc(a[k] || '—')}</dd></div>`).join('');
    openModal({ title: 'Bilgilerini kontrol et', body: `<div data-keep></div><p class="small muted"><b>${esc(e.title)}</b> · Göndermeden önce bilgilerinin doğru olduğundan emin ol.</p><dl class="app-info review-list">${rows}</dl>`,
      foot: `<button type="button" class="btn" data-action="form-back" data-id="${e.id}">${icon('edit', 'ico-sm')}Düzenle</button><button type="button" class="btn btn-primary" data-action="form-confirm">${icon('check', 'ico-sm')}${prev ? 'Onayla ve güncelle' : 'Onayla ve gönder'}</button>` });
  };
  F['top-search'] = (f) => { const q = f.q.value.trim(); f.q.value = ''; f.q.blur(); UI.discover.q = q; location.hash = '#/kesfet' + (q ? '?q=' + encodeURIComponent(q) : ''); };
  F.discover = (f) => { f.querySelector('input').blur(); };
  F.noop = () => {};
  F.compose = () => submitComposer();
  F['jobs-search'] = (f) => { UI.jobs.q = f.q.value.trim().slice(0, 60); jobsRender(); };
  F['job-post'] = (f) => {
    if (!K.isBrand()) return;
    const title = f.title.value.trim(), desc = f.desc.value.trim();
    const tags = $$('input[name="tags"]:checked', f).map((x) => x.value).filter((id) => state.tags.some((t) => t.id === id));
    const dl = f.deadline.value ? new Date(f.deadline.value + 'T23:59').getTime() : NaN;
    const errs = {};
    if (title.length < 5) errs.title = 'Başlık en az 5 karakter olmalı.';
    if (!(dl > Date.now() && dl < Date.now() + 181 * 86400000)) errs.deadline = 'Bugünden sonra, en fazla 6 ay içinde bir tarih seç.';
    if (desc.length < 20) errs.desc = 'Açıklama en az 20 karakter olmalı.';
    showFieldErrors(f, errs);
    const tagErr = $('#jp-tags-err'); tagErr.textContent = !tags.length ? 'En az bir etiket seç.' : tags.length > 5 ? 'En fazla 5 etiket seçebilirsin.' : '';
    if (Object.keys(errs).length || tagErr.textContent) return;
    state.listings.unshift({ id: uid('l'), page: K.BRAND_PAGE, title: title.slice(0, 80), type: V.JOB_TYPES.includes(f.type.value) ? f.type.value : 'Staj', mode: V.JOB_MODES.includes(f.mode.value) ? f.mode.value : 'Yerinde', city: f.city.value.trim().slice(0, 30) || 'Bursa', tags, deadline: dl, ts: Date.now(), applicants: 0, applied: false, saved: false, desc: desc.slice(0, 600) });
    save(); closeModal(); UI.jobs.tab = 'benim'; location.hash = '#/ilanlar?tab=benim'; jobsRender(); toast('İlan yayınlandı');
  };
  F['tag-create'] = (f) => {
    if (!K.roleCan(UI.adminComm, 'tags')) return;
    const name = f.elements.name.value.trim().replace(/\s+/g, ' ');
    const sel = f.querySelector('input[name="color"]:checked');
    const color = sel && sel.value === 'custom' ? f.elements.custom.value : sel ? sel.value : '';
    const errs = {};
    if (name.length < 2 || name.length > 24) errs.name = 'Etiket adı 2–24 karakter olmalı.';
    else if (state.tags.some((t) => t.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) errs.name = 'Bu adla bir etiket zaten var.';
    showFieldErrors(f, errs);
    if (Object.keys(errs).length || !HEX.test(color)) return;
    state.tags.push({ id: uid('tg'), name, color: color.toUpperCase(), community: UI.adminComm, ts: Date.now() });
    state.audit.push({ ts: Date.now(), who: state.me, text: `“${name}” etiketi oluşturuldu (${C(UI.adminComm).name})` });
    save(); refresh(); toast('Etiket oluşturuldu');
  };
  F['doc-upload'] = docUpload;
  F.report = (f) => {
    const sel = f.querySelector('input[name="reason"]:checked');
    const REASONS = ['Spam veya yanıltıcı', 'Taciz / nefret söylemi', 'Sahte hesap', 'Telif ihlali', 'Kişisel veri paylaşımı', 'Diğer'];
    const reason = sel && REASONS.includes(sel.value) ? sel.value : 'Diğer';
    const pr = /Taciz/.test(reason) ? 'Yüksek' : /Spam|Sahte|Kişisel/.test(reason) ? 'Orta' : 'Düşük';
    const p = f.dataset.kind === 'Gönderi' ? post(f.dataset.id) : null;
    const target = f.dataset.user && U(f.dataset.user) ? U(f.dataset.user) : null;
    const note = f.note.value.trim().slice(0, 500);
    if (target && note.length < 10) return toast('Ne olduğunu kısaca anlat (en az 10 karakter).', 'info');
    const community = p && p.community ? p.community : (f.comm && C(f.comm.value) ? f.comm.value : '');
    const r = { id: uid('r'), target: target ? `Üye · ${target.name}` : `${f.dataset.kind}${p && p.community ? ' · ' + C(p.community).name : ''}`, preview: p ? `“${(p.text || '').slice(0, 60)}…”${note ? ' · ' + note : ''}` : (note || `${f.dataset.kind} bildirimi`), reason, reporter: state.me, priority: pr, risk: reason.split(' ')[0], community, user: target ? target.id : '', shot: K.safePhoto(reportShot) ? reportShot : '', ts: Date.now(), status: 'Bekliyor' };
    state.reports.unshift(r); reportShot = '';
    if (community) notify('community', `Yeni şikâyet: <b>${esc(r.target)}</b> · ${esc(reason)}${r.shot ? ' · ekran görüntüsü var' : ''}`, '#/yonetim?tab=moderasyon', { community, for: ['yonetici', 'moderator'] });
    notify('request', `Yeni şikâyet (site yönetimi): <b>${esc(r.target)}</b> · ${esc(reason)}`, '#/site?tab=sikayet', { site: true });
    closeModal(); save(); renderShell(parseHash()); toast(community ? `Şikâyetin ${C(community).name} liderine ve site yönetimine iletildi` : 'Şikâyetin site yönetimine iletildi');
  };
  F.support = (f) => {
    const n = N(f.dataset.id); if (!n || !K.isBrand()) return closeModal();
    const left = n.goal - n.progress - K.pendingPledges(n).reduce((t, p) => t + p.amount, 0);
    const want = Math.floor(+f.amount.value);
    if (!(want >= 1)) return toast('En az 1 adet yaz.', 'info');
    if (want > left) return toast(left > 0 ? `En fazla ${left} adet destek verebilirsin.` : 'Bekleyen desteklerle hedef doluyor.', 'info');
    const kinds = ['Ürün desteği', 'Mekân desteği', 'İndirim / kupon', 'Ulaşım desteği'];
    const kind = kinds.includes(f.kind.value) ? f.kind.value : kinds[0];
    const page = P(K.BRAND_PAGE);
    n.pledges = n.pledges || [];
    n.pledges.push({ id: uid('pl'), page: K.BRAND_PAGE, amount: want, kind, note: f.note.value.trim().slice(0, 400), ts: Date.now(), status: 'pending' });
    notify('sponsor', `<b>${esc(page.name)}</b> “${esc(n.title)}” ihtiyacına ${want} adet destek gönderdi (${esc(kind)}). Teslim aldığında onayla.`, '#/yonetim?tab=destekler', { community: n.community, for: ['yonetici'] });
    closeModal(); refresh(); toast(`Desteğin iletildi: ${want} adet · ${C(n.community).name} yöneticisi teslim alınca onaylayacak`);
  };
  // Sponsor desteği: yönetici teslim aldığını onaylar; çubuk ve kota yalnızca onayla ilerler
  const findPledge = (el) => { const n = N(el.dataset.need); const p = n && (n.pledges || []).find((x) => x.id === el.dataset.id); return n && p && p.status === 'pending' && K.canApproveSupport(n) ? { n, p } : null; };
  A['pledge-ok'] = (el) => {
    const x = findPledge(el); if (!x) return; const { n, p } = x;
    const amt = Math.max(0, Math.min(p.amount, n.goal - n.progress));
    p.status = 'approved'; p.approved = amt; p.decided = Date.now();
    n.progress += amt;
    if (!n.supporters.includes(p.page)) n.supporters.push(p.page);
    state.audit.push({ ts: Date.now(), who: state.me, text: `${P(p.page)?.name || 'Sponsor'} desteği onaylandı: ${n.title} · ${amt} adet` });
    notify('sponsor', `<b>${esc(C(n.community).name)}</b> desteğini teslim aldı ve onayladı: “${esc(n.title)}” · ${amt} adet`, '#/sponsorlar?tab=destekler', { for: ['marka'] });
    refresh(); toast(amt < p.amount ? `${amt} adet onaylandı (hedef doldu)` : `${amt} adet destek onaylandı · çubuk güncellendi`);
  };
  A['pledge-no'] = (el) => {
    const x = findPledge(el); if (!x) return; const { n, p } = x;
    confirmModal({ title: 'Desteği reddet', text: `<b>${esc(P(p.page)?.name || 'Sponsor')}</b> desteği (${p.amount} adet) reddedilsin mi? Karşılanma çubuğu değişmez, sponsora bildirim gider.`, ok: 'Reddet', danger: true, onOk: () => {
      p.status = 'rejected'; p.decided = Date.now();
      state.audit.push({ ts: Date.now(), who: state.me, text: `${P(p.page)?.name || 'Sponsor'} desteği reddedildi: ${n.title}` });
      notify('sponsor', `<b>${esc(C(n.community).name)}</b> “${esc(n.title)}” için gönderdiğin desteği onaylamadı`, '#/sponsorlar?tab=destekler', { for: ['marka'] });
      refresh(); toast('Destek reddedildi');
    } });
  };
  // Geri bildirim: moderatör ve topluluk yöneticisi → site yönetimi; site yönetimi yanıtlar
  const FB_CATS = ['Öneri', 'Hata bildirimi', 'Şikâyet', 'Diğer'];
  F['feedback-send'] = (f) => {
    const subject = f.subject.value.trim(), text = f.text.value.trim();
    if (subject.length < 3) return toast('Kısa bir başlık yaz.', 'info');
    if (text.length < 10) return toast('Mesajını biraz daha açık yaz (en az 10 karakter).', 'info');
    const comm = f.comm.value && C(f.comm.value) ? f.comm.value : '';
    const fb = { id: uid('fb'), from: state.me, role: state.role, community: comm, category: FB_CATS.includes(f.cat.value) ? f.cat.value : 'Diğer', subject: subject.slice(0, 80), text: text.slice(0, 1500), ts: Date.now(), status: 'open', reply: '', notified: true };
    state.feedback = state.feedback || []; state.feedback.push(fb);
    notify('request', `<b>${esc(me().name)}</b> (${esc(K.ROLES[state.role].short)}) geri bildirim gönderdi: ${esc(fb.subject)}`, '#/site?tab=geri', { site: true });
    refresh(); toast('Geri bildirimin site yönetimine iletildi');
  };
  F['feedback-reply'] = (f) => {
    if (!K.isSite()) return;
    const fb = (state.feedback || []).find((x) => x.id === f.dataset.id); if (!fb) return;
    const status = ['open', 'reviewing', 'resolved'].includes(f.status.value) ? f.status.value : fb.status;
    const reply = f.reply.value.trim().slice(0, 1500);
    if (status === fb.status && reply === (fb.reply || '')) return toast('Değişiklik yok', 'info');
    const newReply = reply && reply !== fb.reply;
    fb.status = status; fb.reply = reply; fb.updated = Date.now(); fb.by = (window.Admin.session() || {}).name || 'Site yönetimi';
    const label = { open: 'yeni', reviewing: 'inceleniyor', resolved: 'çözüldü' }[status];
    notify('request', newReply ? `Site yönetimi geri bildirimine yanıt verdi: <b>${esc(fb.subject)}</b>` : `Geri bildirimin <b>${esc(fb.subject)}</b> · durum: ${label}`, '#/yonetim?tab=geribildirim', { for: ['moderator', 'yonetici'] });
    refresh(); toast(newReply ? 'Yanıt gönderildi' : 'Durum güncellendi');
  };
  // Etkinlik değerlendirme: katılan üye 1-5 yıldız + isteğe bağlı yorum; bir kişi tek değerlendirme (güncellenebilir)
  F['rate-send'] = (f) => {
    const e = E(f.dataset.id); if (!e) return;
    if (!K.canRate(e)) return toast(K.isPast(e) ? 'Yalnızca etkinliğe katılanlar değerlendirebilir' : 'Etkinlik henüz tamamlanmadı', 'info');
    const picked = f.querySelector('input[name="stars"]:checked');
    const stars = picked ? +picked.value : 0;
    if (!(stars >= 1 && stars <= 5)) return toast('Lütfen 1-5 arası bir yıldız seç', 'info');
    const text = (f.text.value || '').trim().slice(0, 500);
    e.ratings = e.ratings || [];
    const prev = e.ratings.find((x) => x.user === state.me);
    if (prev) { prev.stars = stars; prev.text = text; prev.ts = Date.now(); }
    else e.ratings.push({ id: uid('rt'), user: state.me, stars, text, ts: Date.now() });
    save(); refresh(); toast(prev ? 'Değerlendirmen güncellendi' : 'Değerlendirmen kaydedildi · teşekkürler');
  };
  F.profile = (f) => { const m = me(); const dept = f.dept ? f.dept.value.trim() : null; if (dept !== null && dept.length < 3 && state.role === 'uye') return toast('Okulunu ve bölümünü yaz', 'info'); const phone = f.phone ? f.phone.value.trim() : null; if (phone && !/^\+?[0-9 ()-]{10,20}$/.test(phone)) return showFieldErrors(f, { phone: 'Telefonu rakamlarla yaz (ör. 0532 123 45 67) ya da boş bırak.' }); if (phone !== null) m.phone = phone; m.name = f.name.value.trim() || m.name; m.city = f.city.value.trim(); m.bio = f.bio.value.trim(); if (dept !== null) m.dept = dept; if (K.mode === 'account') window.Auth.updateProfile({ name: m.name, city: m.city, dept: m.dept, phone: m.phone || '' }); closeModal(); refresh(); toast('Profil güncellendi'); };
  F['close-account'] = async (f) => {
    const btn = f.closest('dialog')?.querySelector('.btn-danger'); if (btn) btn.disabled = true;
    const err = await window.Auth.deleteAccount(f.password.value);
    if (!err) return;                         // hesap silindi, sayfa girişe yönlenir
    if (btn) btn.disabled = false;
    showFieldErrors(f, { password: err });
  };
  F.password = async (f) => {
    // Yeni şifre iki kez yazılır; ikisi aynı değilse değişiklik yapılmaz
    if (f.new.value !== f.new2.value) return showFieldErrors(f, { new2: 'Şifreler eşleşmiyor. Yeni şifreyi iki alana da aynı yaz.' });
    showFieldErrors(f, {});
    if (K.mode === 'account' && window.Auth.account()) {
      const btn = f.closest('dialog')?.querySelector('.btn-primary'); if (btn) btn.disabled = true;
      const err = await window.Auth.changePassword(f.old.value, f.new.value);
      if (btn) btn.disabled = false;
      if (err) return toast(err, 'info');
      closeModal(); return toast('Şifren güncellendi');
    }
    if (f.new.value.length < 8) return toast('Yeni şifre en az 8 karakter olmalı.', 'info');
    closeModal(); toast('Demo modunda şifre yok; değişiklik kaydedilmedi', 'info');
  };
  function showFieldErrors(f, errors) {
    $$('.field-error', f).forEach((el) => { el.textContent = ''; });
    $$('[aria-invalid]', f).forEach((el) => el.removeAttribute('aria-invalid'));
    let first = null;
    Object.entries(errors).forEach(([k, msg]) => {
      const inp = f.elements[k]; const box = inp && document.getElementById((inp.getAttribute('aria-describedby') || '').split(' ').find((x) => x.endsWith('-err')) || '');
      if (box) box.textContent = msg;
      if (inp) { inp.setAttribute('aria-invalid', 'true'); first = first || inp; }
    });
    if (first) first.focus();
  }
  const busyModal = (on) => { const b = els.modal.querySelector('.btn-primary'); if (b) { b.disabled = on; b.toggleAttribute('aria-busy', on); } };
  const busy = (f, on) => { const b = f.querySelector('button.btn-primary'); if (b) { b.disabled = on; b.toggleAttribute('aria-busy', on); } };
  F.login = async (f) => {
    const alert = $('#lg-alert');
    const errs = {};
    if (!f.id.value.trim()) errs.id = 'E-posta veya kullanıcı adını yaz.';
    if (!f.password.value) errs.password = 'Şifreni yaz.';
    showFieldErrors(f, errs);
    alert.hidden = true;
    if (Object.keys(errs).length) return;
    busy(f, true);
    const res = await window.Auth.login(f.id.value, f.password.value, f.remember.checked);
    if (res.pending) { location.hash = '#/kayit'; return; }   // e-posta kodu istenecek
    if (!res.ok) busy(f, false);
    if (!res.ok) { alert.textContent = res.error; alert.hidden = false; f.password.value = ''; f.password.focus(); }
  };
  F['member-approve'] = (f) => decideMember(f.app.value ? { app: f.app.value } : { i: f.i.value }, true, $$('input[name="tags"]:checked', f).map((x) => x.value));
  F['alert-tags'] = (f) => {
    const a = K.isSite() && state.tagAlerts.find((x) => x.id === f.alert.value); if (!a) return closeModal();
    const u = U(a.user); const keep = $$('input[name="tags"]:checked', f).map((x) => x.value);
    const before = K.userTags(u).length;
    u.tags = (u.tags || []).filter((id) => keep.includes(id));
    if (u.id === state.me) state.followedTags = state.followedTags.filter((id) => keep.includes(id));
    const after = K.userTags(u).length;
    a.status = after < before ? 'trimmed' : 'ok'; a.count = after; a.decided = Date.now();
    state.audit.push({ ts: Date.now(), who: state.me, by: siteBy(), text: `${u.name} etiketleri ${before} → ${after} olarak düzenlendi` });
    closeModal(); refresh(); toast('Etiketler güncellendi');
  };
  F.register = (f) => {
    const grad = !!(f.querySelector('input[name="grad"]:checked') || {}).value;
    // Hesap türü formdan alınmaz: e-posta uzantısından gelir (ogr.uludag.edu.tr → öğrenci, uludag.edu.tr → personel)
    const edu = window.Auth.eduOf(f.email.value);
    const role = edu ? edu.role : 'uye';
    const d = { name: f.name.value, username: f.username.value, email: f.email.value, city: f.city.value, role, club: role === 'uye' ? f.club.value : '', dept: f.dept.value, grad: role === 'uye' && grad, gradYear: f.gradYear.value, studentNo: '', note: f.note.value, password: f.password.value, confirm: f.confirm.value, consent: f.consent.checked };
    const errs = window.Auth.validateRegister(d);
    showFieldErrors(f, errs);
    if (Object.keys(errs).length) return;
    const doRegister = async () => {
      busy(f, true);
      const res = await window.Auth.startRegister(d);
      if (!res.ok) { busy(f, false); if (res.errors) showFieldErrors(f, res.errors); if (res.error) toast(res.error, 'info'); return; }
      if (res.pending) { render(); window.scrollTo(0, 0); }
      // Pending değilse hesap sunucuda açıldı; sayfa akışa yönlenir
    };
    doRegister();
  };
  // E-postaya giden kod: kayıt ve ilk girişte doğrulama
  F['verify-code'] = async (f) => {
    const code = f.code.value.trim();
    if (!/^\d{6}$/.test(code)) return showFieldErrors(f, { code: 'Kod 6 haneli bir sayı olmalı.' });
    busy(f, true);
    const res = await window.Auth.verifyRegister(code);
    if (res.ok) return;                       // hesap açıldı, sayfa akışa yönlenir
    busy(f, false);
    if (res.reset) { render(); return toast(res.error, 'info'); }
    render();
    const nf = $('form[data-form="verify-code"]'); if (nf) { showFieldErrors(nf, { code: res.error }); nf.code.focus(); }
  };
  F.forgot = async (f) => {
    if (f.id.value.trim().length < 3) return showFieldErrors(f, { id: 'E-posta adresini ya da kullanıcı adını yaz.' });
    busy(f, true);
    const res = await window.Auth.forgotPassword(f.id.value);
    if (!res.ok) { busy(f, false); return showFieldErrors(f, { id: res.error }); }
    closeModal();
    location.hash = '#/kayit';
  };
  F['reset-password'] = async (f) => {
    const code = f.code.value.trim();
    if (!/^\d{6}$/.test(code)) return showFieldErrors(f, { code: 'Kod 6 haneli bir sayı olmalı.' });
    busy(f, true);
    const res = await window.Auth.resetPassword(code, f.password.value, f.confirm.value);
    if (res.ok) return;
    busy(f, false);
    if (res.reset) { render(); return toast(res.error, 'info'); }
    showFieldErrors(f, { [res.field]: res.error });
  };
  A['code-resend'] = async (el) => {
    el.disabled = true;
    const r = await window.Auth.resendCode();
    el.disabled = false;
    if (!r.ok) { if (r.reset) render(); return toast(r.error, 'info'); }
    render(); toast('Yeni kod gönderildi');
  };
  A['code-cancel'] = () => {
    const p = window.Auth.pendingRegister(), reg = !p || p.kind === 'register';
    const leave = () => { window.Auth.cancelRegister(); if (reg) render(); else location.hash = '#/giris'; };
    if (!reg) return leave();
    confirmModal({ title: 'E-postayı değiştir', text: 'Bekleyen kayıt iptal edilir ve formu yeniden doldurursun. Gönderilen kod geçersiz olur.', ok: 'Formu yeniden aç', onOk: leave });
  };
  F['block-add'] = (f) => { if (K.mode === 'account') return; const n = f.name.value.trim(); if (!n) return; state.privacy.blocked.push(n); refresh(); toast('Kullanıcı engellendi'); };
  F['assign-mod'] = (f) => { const c = C(UI.adminComm); const id = f.user.value; if (!c || !K.roleCan(c.id, 'mod') || !U(id)) return toast('Bu toplulukta moderatör atama yetkin yok', 'info'); if (window.Sync.onCommunity(c.id)) return window.Sync.modSet(c.id, id, true).then((d) => { if (!d.ok) return toast(d.error, 'info'); refresh(); toast(`${U(id).name} moderatör olarak atandı`); }); if (!c.moderators.includes(id)) c.moderators.push(id); state.audit.push({ ts: Date.now(), who: state.me, text: `${U(id).name} moderatör olarak atandı (${c.name})` }); refresh(); toast(`${U(id).name} moderatör olarak atandı`); };
  F.chat = (f) => {
    if (noMsg()) return;
    const conv = state.conversations.find((c) => c.id === f.dataset.id);
    const t = f.text.value.trim(); if (!t) return;
    conv.messages.push({ from: 'me', text: t, ts: Date.now() });
    f.text.value = '';
    save(); appendMessage(conv, conv.messages[conv.messages.length - 1]);
    fakeReply(conv);
  };

  function appendMessage(conv, m) {
    const body = $('#chat-body');
    if (!body) return;
    appendHTML(body, window.Views.msgBubble(m, conv));
    body.scrollTop = body.scrollHeight;
    const li = $(`#chat-items a[href="#/mesajlar/${conv.id}"] .grow span`);
    if (li) li.textContent = (m.from === 'me' ? 'Sen: ' : '') + (m.img ? '📷 Fotoğraf' : m.file ? '📎 ' + m.file : m.text);
  }
  const REPLIES = ['Harika, teşekkürler! 🙌', 'Tamamdır, etkinlikte görüşürüz.', 'Bunu topluluğa da iletiyorum.', 'Süper fikir 👍', 'Detayları akşam paylaşırım.'];
  function fakeReply(conv) {
    const body = $('#chat-body');
    if (!body) return;
    const from = conv.kind === 'user' ? conv.with : ['u3', 'u7', 'u2', 'u1'][Math.floor(Math.random() * 4)];
    const typing = document.createElement('div');
    typing.className = 'typing';
    typing.textContent = `${U(from).name.split(' ')[0]} yazıyor…`;
    setTimeout(() => { if (document.body.contains(body)) { body.appendChild(typing); body.scrollTop = body.scrollHeight; } }, 600);
    setTimeout(() => {
      typing.remove();
      const m = { from, text: REPLIES[Math.floor(Math.random() * REPLIES.length)], ts: Date.now() };
      conv.messages.push(m); save();
      if (parseHash().id === conv.id || ($('#chat-body') && document.querySelector(`.chat-item[aria-current="true"][href="#/mesajlar/${conv.id}"]`))) appendMessage(conv, m);
    }, 2000);
  }

  /* =============== değişiklik olayları =============== */
  const CH = {};
  const permDraw = (v, key) => { setHTML($('#ap-list'), permRows(v)); const x = key && $(`#ap-list input[value="${key}"]`); if (x) x.focus(); };
  CH['adm-tag'] = (el) => permDraw(el.value);
  CH['adm-perm'] = (el) => { if (el.checked) pm.extra.add(el.value); else pm.extra.delete(el.value); permDraw(el.form.tag.value, el.value); };
  // Yetki formunda tik: panel isteyen bir yetki açılınca "Paneli izleme" de açılır, o açıkken kapatılamaz
  CH['acc-tick'] = (el) => {
    const x = V.accessForm(); if (!x) return;
    const { group, id, perm } = el.dataset, tag = group === 'tag', t = tag && x.tags.find((y) => y.id === id), list = tag ? t && t.perms : x.roles[id];
    if (!list) return;
    const set = new Set(list); if (el.checked) set.add(perm); else set.delete(perm);
    if (tag && !set.has('look') && [...set].some((k) => !V.NO_LOOK.includes(k))) {
      set.add('look');
      if (perm === 'look') toast('Seçili diğer yetkiler panelde kullanılıyor; önce onları kapat', 'info');
      const box = $(`[data-change="acc-tick"][data-id="${id}"][data-perm="look"]`); if (box) box.checked = true;
    }
    // Sıra sunucudakiyle aynı kalsın: karşılaştırma sıraya bakar
    const next = (tag ? V.PERMS : V.COMM_PERMS).map(([k]) => k).filter((k) => set.has(k));
    if (tag) t.perms = next; else x.roles[id] = next;
    x.dirty = true; accBar();
  };
  CH['feed-sort'] = (el) => { UI.feedSort = el.value; render({ keepScroll: true }); };
  CH['discover-filter'] = (el) => { UI.discover[el.dataset.key] = el.value; const box = $('#discover-results'); if (box) setHTML(box, V.discoverResults(box.dataset.tab)); };
  CH['media-comm'] = (el) => { UI.mediaComm = el.value; render({ keepScroll: true }); };
  CH['admin-comm'] = (el) => { UI.adminComm = el.value; render({ keepScroll: true }); };
  CH['tag-preview'] = (el) => {
    const f = el.form; if (!f) return;
    if (el.name === 'custom') { const r = f.querySelector('input[name="color"][value="custom"]'); if (r) r.checked = true; }
    const sel = f.querySelector('input[name="color"]:checked');
    const color = sel && sel.value === 'custom' ? f.elements.custom.value : sel && sel.value;
    const prev = $('#tag-preview'); if (!prev) return;
    if (HEX.test(color || '')) prev.style.setProperty('--tag', color);
    prev.textContent = f.elements.name.value.trim() || 'Etiket önizleme';
  };
  CH['jobs-mode'] = (el) => { UI.jobs.mode = el.value; jobsRender(); };
  CH['jobs-sort'] = (el) => { UI.jobs.sort = el.value; jobsRender(); };
  CH['jobs-followed'] = (el) => { UI.jobs.followed = el.checked; jobsRender(); };
  CH['tag-color'] = (el) => {
    const t = state.tags.find((x) => x.id === el.dataset.id);
    if (!t || !K.roleCan(t.community, 'tags') || !HEX.test(el.value)) return;
    t.color = el.value.toUpperCase(); save(); refresh(); toast(`“${t.name}” rengi güncellendi`);
  };
  A['tag-del'] = (el) => {
    const t = state.tags.find((x) => x.id === el.dataset.id);
    if (!t || !K.roleCan(t.community, 'tags')) return;
    const used = state.listings.filter((l) => l.tags.includes(t.id)).length;
    confirmModal({ title: 'Etiketi sil', text: `<b>${esc(t.name)}</b> etiketi silinecek${used ? ` ve ${used} ilandan kaldırılacak` : ''}. Bu işlem geri alınamaz.`, ok: 'Sil', danger: true, onOk: () => {
      state.tags = state.tags.filter((x) => x !== t);
      state.listings.forEach((l) => { l.tags = l.tags.filter((x) => x !== t.id); });
      state.followedTags = state.followedTags.filter((x) => x !== t.id);
      UI.jobs.tags = UI.jobs.tags.filter((x) => x !== t.id);
      state.audit.push({ ts: Date.now(), who: state.me, text: `“${t.name}” etiketi silindi` });
      save(); refresh(); toast('Etiket silindi');
    } });
  };
  CH['cs-ev-cover'] = async (el) => {
    const file = photoFile(el); if (!file || !cs) return;
    if (window.Sync.active()) {   // hesapla: küçültülmez, etkinlik oluşturulurken depoya yüklenir
      try { const blob = await window.Sync.cleanPhoto(file); if (!cs) return; cs.ev.coverFile = blob; cs.ev.coverSrc = URL.createObjectURL(blob); cs.ev.coverKey = ''; } catch (e) { return toast('Görsel okunamadı', 'info'); }
      return renderComposer();
    }
    try { cs.ev.cover = await cleanImage(file, 1600, true); } catch (e) { return toast('Görsel okunamadı', 'info'); }
    renderComposer();
  };
  CH['comm-setting'] = (el) => {
    const c = C(UI.adminComm); if (!c || !K.roleCan(c.id, 'posting') || el.dataset.key !== 'memberPosts') return;
    c.memberPosts = el.checked;
    state.audit.push({ ts: Date.now(), who: state.me, text: `${c.name}: üye paylaşımı ${el.checked ? 'açıldı' : 'kapatıldı'}` });
    save(); toast(el.checked ? 'Üyeler artık toplulukta paylaşım yapabilir' : 'Toplulukta yalnızca yönetici ve moderatörler paylaşım yapabilir');
  };
  F['ev-edit'] = async (f) => {
    const e = E(f.dataset.id); if (!e || !e.srv) return closeModal();
    const x = f.elements; const start = new Date(`${x.date.value}T${x.time.value || '10:00'}`).getTime();
    const link = x.link.value.trim() ? K.safeUrl(x.link.value) : '';
    if (x.title.value.trim().length < 3 || !start) return toast('Etkinlik adı ve tarih gerekli.', 'info');
    if (x.link.value.trim() && !link) return toast('Bağlantı https:// ile başlayan geçerli bir adres olmalı.', 'info');
    if (!x.loc.value.trim() && !link) return toast('Konum ya da bağlantıdan en az birini yaz.', 'info');
    busyModal(true);
    const d = await window.Sync.eventEdit(e.id, { title: x.title.value.trim(), start, location: x.loc.value.trim(), link, desc: x.desc.value.trim(), capacity: Math.max(0, Math.floor(+x.cap.value || 0)), membersOnly: x.aud.value === 'uyeler' });
    busyModal(false);
    if (!d.ok) return toast(d.error, 'info');
    closeModal(); refresh(); toast('Etkinlik güncellendi');
  };
  F['cap-edit'] = (f) => {
    const e = E(f.dataset.id); if (!e || !K.canSeeResponses(e)) return closeModal();
    const v = String(f.elements.cap.value || '').trim(); const n = v === '' ? 0 : Math.floor(+v);
    if (v !== '' && (!Number.isFinite(n) || n < 1 || n > 100000)) return toast('1 ile 100.000 arasında bir sayı yaz.', 'info');
    if (n && n < e.going) return toast(`Kontenjan ${e.going} onaylı katılımcıdan az olamaz.`, 'info');
    if (!n && (e.responses || []).some((r) => r.status === 'pending')) return toast('Sınırı kaldırmadan önce bekleyen istekleri sonuçlandır.', 'info');
    const aud = f.elements.aud && f.elements.aud.value === 'uyeler' ? 'uyeler' : 'herkes';
    const changed = [];
    if (n !== (+e.capacity || 0)) changed.push(`kontenjan ${n ? n : 'sınırsız'}`);
    if (aud !== (e.audience || 'herkes')) changed.push(aud === 'uyeler' ? 'yalnızca üyelere açık' : 'herkese açık');
    e.capacity = n; e.audience = aud;
    if (changed.length) state.audit.push({ ts: Date.now(), who: state.me, text: `${e.title}: ${changed.join(', ')} yapıldı` });
    closeModal(); refresh(); toast(changed.length ? 'Katılım ayarları kaydedildi' : 'Değişiklik yok');
  };
  CH['tp-tpl'] = (el) => { const t = FORM_TPL[el.value]; if (!t || !tp) return; tp.form = { fields: t.fields.slice(), questions: t.questions.map((q) => ({ ...q })) }; if (!tp.name.trim()) tp.name = t.name; renderTpl(); };
  F['tpl-save'] = () => {
    if (!tp || !K.roleCan(tp.community, 'event')) return closeModal();
    const name = String(tp.name || '').trim().slice(0, 60);
    if (name.length < 2) return toast('Şablona bir ad ver.', 'info');
    const r = cleanForm(tp.form); if (r.error) return toast(r.error, 'info');
    if (!r.form.questions.length && !r.form.fields.length) return toast('Şablona en az bir soru ya da alan ekle.', 'info');
    saveTemplate({ id: tp.id, community: tp.community, name, form: r.form });
    tp = null; closeModal(); refresh(); toast(`“${name}” şablonu kaydedildi`);
  };
  CH['cs-form-tpl'] = (el) => { const t = tplById(el.value); if (!t) return; cs.ev.form = { fields: t.fields.slice(), questions: t.questions.map((q) => ({ ...q })) }; renderComposer(); toast(`“${t.name}” şablonu eklendi; soruları düzenleyebilirsin`); };
  CH['rg-grad'] = (el) => { const g = !!el.value; const cl = $('#rg-club-label'); if (cl) setHTML(cl, g ? 'Kulüp <span class="muted">(isteğe bağlı)</span>' : 'Kulüp'); const s = $('#rg-studentNo'); if (s) s.closest('.field').hidden = g; const y = $('#rg-gradYear-box'); if (y) y.hidden = !g; const n = $('#rg-grad-note'); if (n) n.hidden = !g; };
  CH['tag-limit'] = (el) => { if (!K.isSite()) return; const n = +el.value; if (![5, 6, 8, 10, 12, 15].includes(n)) return; state.tagLimit = n; Object.values(state.users).forEach((u) => K.checkTagLoad(u.id)); K.sync(); refresh(); toast(`Etiket sınırı: ${n}`); };
  CH['notif-setting'] = (el) => { state.notifSettings[el.dataset.key] = el.checked; save(); toast(el.checked ? 'Bildirim türü açıldı' : 'Bildirim türü sessize alındı'); };
  CH['notif-freq'] = (el) => { state.notifSettings.frequency = el.value; save(); toast(`Bildirim sıklığı: ${el.value}`); };
  CH['notif-quiet'] = (el) => { state.notifSettings.quiet = el.checked; save(); toast(el.checked ? 'Sessiz saatler açık' : 'Sessiz saatler kapalı'); };
  CH['acad-comm'] = (el) => {
    if (!K.isSite()) return;
    const a = (state.academics || []).find((x) => x.id === el.dataset.id); const c = C(el.dataset.comm); if (!a || !c) return;
    a.communities = a.communities.filter((x) => x !== c.id); if (el.checked) a.communities.push(c.id);
    state.audit.push({ ts: Date.now(), who: state.me, by: siteBy(), text: `${a.title} ${a.name}: ${c.name} danışmanlığı ${el.checked ? 'verildi' : 'kaldırıldı'}` });
    refresh(); toast(el.checked ? `${c.name} danışmanlığı verildi` : `${c.name} danışmanlığı kaldırıldı`);
  };
  CH['rate-month'] = (el) => { UI.rateMonth = el.value; render({ keepScroll: true }); };
  CH['member-role'] = (el) => {
    if (!K.roleCan(UI.adminComm, 'mod')) return;
    const c = C(UI.adminComm); const id = el.dataset.id; const u = U(id);
    if (!c || !u || id === state.me || c.admins.includes(id)) return;
    const mod = el.value === 'moderator';
    if (mod === c.moderators.includes(id)) return;
    if (window.Sync.onCommunity(c.id)) return window.Sync.modSet(c.id, id, mod).then((d) => { if (!d.ok) { render({ keepScroll: true }); return toast(d.error, 'info'); } render({ keepScroll: true }); toast(mod ? `${u.name}, ${c.name} moderatörü oldu` : `${u.name} artık üye`); });
    c.moderators = c.moderators.filter((x) => x !== id); if (mod) c.moderators.push(id);
    state.audit.push({ ts: Date.now(), who: state.me, text: `${u.name} ${mod ? 'moderatör olarak atandı' : 'moderatörlükten alındı'} (${c.name})` });
    render({ keepScroll: true }); toast(mod ? `${u.name}, ${c.name} moderatörü oldu` : `${u.name} artık üye`);
  };
  CH['privacy-vis'] = (el) => { state.privacy.visibility = el.value; save(); toast(`Öğrenci numaran ve telefonun: ${K.VIS_DESC[el.value] || el.value}`); };
  CH['privacy-toggle'] = (el) => { state.privacy[el.dataset.key] = el.checked; refresh(); toast('Ayar kaydedildi'); };
  CH['report-shot'] = async (el) => {
    const file = photoFile(el); if (!file) return;
    try { reportShot = await cleanImage(file, 1280, true); } catch (e) { return toast('Görsel okunamadı', 'info'); }
    const b = $('#rp-shot-box'); if (b) setHTML(b, `<div class="rp-shot-prev"><img src="${reportShot}" alt="Eklenen ekran görüntüsü"><button type="button" class="btn btn-sm btn-ghost" data-action="report-shot-del">${icon('trash', 'ico-sm')}Kaldır</button></div>`);
  };
  CH.theme = (el) => { state.theme = el.checked ? 'dark' : 'light'; applyTheme(); save(); };
  /* Yükleme güvenliği: yalnızca izinli türler; fotoğraflar tuvalde yeniden çizilir.
     Böylece EXIF/GPS konumu, kamera bilgisi gibi gizli üst veriler silinir ve boyut küçülür. */
  const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
  const readURL = (file) => new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.onerror = rej; rd.readAsDataURL(file); });
  async function cleanImage(file, max = 1600, jpeg = false) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL(file.type === 'image/png' && !jpeg ? 'image/png' : 'image/jpeg', 0.86);
    } finally { URL.revokeObjectURL(url); }
  }
  const safeName = (n) => String(n || 'dosya').replace(/[\u0000-\u001f]/g, '').slice(0, 80);
  // Profil / logo için ortadan kare kırpılmış küçük görsel; kapak için geniş görsel
  async function squareImage(file, size = 320) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = c.height = Math.min(size, side);
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.88);
    } finally { URL.revokeObjectURL(url); }
  }
  const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const photoFile = (el) => {
    const file = el.files && el.files[0]; el.value = '';
    if (!file) return null;
    if (!PHOTO_TYPES.includes(file.type)) { toast('Yalnızca JPG, PNG ya da WebP yüklenebilir', 'info'); return null; }
    if (file.size > 10 * 1024 * 1024) { toast('Görsel 10 MB sınırını aşıyor', 'info'); return null; }
    return file;
  };
  const canManage = (c) => c && K.roleCan(c.id, 'profile');
  CH['pp-file'] = async (el) => {
    const file = photoFile(el); if (!file) return;
    const m = me(); if (K.isBrand()) return;
    try { m.photo = await squareImage(file); } catch (e) { return toast('Görsel okunamadı', 'info'); }
    save(); refresh();
    const row = $('#pp-row'); if (row) replaceHTML(row.closest('.field'), ppRow(m));
    toast('Profil fotoğrafı güncellendi');
  };
  A['pp-del'] = () => { const m = me(); delete m.photo; save(); refresh(); const row = $('#pp-row'); if (row) replaceHTML(row.closest('.field'), ppRow(m)); toast('Profil fotoğrafı kaldırıldı'); };
  CH['user-cover'] = async (el) => {
    const file = photoFile(el); if (!file) return;
    const m = me(); if (K.isBrand()) return;
    try { m.cover = await cleanImage(file, 1600, true); } catch (e) { return toast('Görsel okunamadı', 'info'); }
    save(); refresh(); toast('Kapak fotoğrafı güncellendi');
  };
  A['user-cover-del'] = () => { const m = me(); delete m.cover; save(); refresh(); toast('Kapak fotoğrafı kaldırıldı'); };
  CH['comm-photo'] = async (el) => {
    const c = C(el.dataset.id); if (!canManage(c)) return;
    const file = photoFile(el); if (!file) return;
    const cover = el.dataset.kind === 'cover';
    try { c[cover ? 'cover' : 'photo'] = cover ? await cleanImage(file, 1600, true) : await squareImage(file); } catch (e) { return toast('Görsel okunamadı', 'info'); }
    state.audit.push({ ts: Date.now(), who: state.me, text: `${c.name} ${cover ? 'kapak fotoğrafı' : 'logosu'} güncellendi` });
    save(); refresh(); toast(cover ? 'Kapak fotoğrafı güncellendi' : 'Logo güncellendi');
  };
  A['comm-photo-del'] = (el) => {
    const c = C(el.dataset.id); if (!canManage(c)) return;
    delete c[el.dataset.kind === 'cover' ? 'cover' : 'photo'];
    save(); refresh(); toast('Kapak fotoğrafı kaldırıldı');
  };
  CH['compose-file'] = async (el) => {
    const files = Array.from(el.files || []).slice(0, 6);
    el.value = '';
    for (const file of files) {
      if (!IMG_TYPES.includes(file.type)) { toast(`${safeName(file.name)}: yalnızca fotoğraf yüklenebilir`, 'info'); continue; }
      if (file.size > 15 * 1024 * 1024) { toast(`${safeName(file.name)} 15 MB sınırını aşıyor`, 'info'); continue; }
      try {
        const alt = safeName(file.name).replace(/\.[a-z0-9]+$/i, '');
        if (window.Sync.active()) {
          // Hesapla: fotoğraf küçültülmez; yalnızca konum vb. gizli bilgiler silinir, paylaşınca depoya yüklenir
          if (file.type === 'image/avif') { toast(`${safeName(file.name)}: AVIF desteklenmiyor; JPG ya da PNG seç`, 'info'); continue; }
          const blob = await window.Sync.cleanPhoto(file);
          cs?.media.push({ file: blob, src: URL.createObjectURL(blob), alt });
        } else {
          const src = file.type !== 'image/gif' ? await cleanImage(file) : await readURL(file);
          cs?.media.push({ src, alt });
        }
      } catch (e) { toast(`${safeName(file.name)} okunamadı`, 'info'); }
    }
    if (cs) renderComposer();
  };
  CH['chat-file'] = (el) => {
    if (noMsg()) return;
    const file = el.files && el.files[0];
    if (!file) return;
    const conv = state.conversations.find((c) => c.id === el.dataset.id);
    const push = (m) => { conv.messages.push(m); save(); appendMessage(conv, m); fakeReply(conv); };
    if (IMG_TYPES.includes(file.type) && file.type !== 'image/gif' && file.size < 15 * 1024 * 1024) {
      cleanImage(file, 1280).then((img) => push({ from: 'me', img, ts: Date.now() })).catch(() => toast('Görsel okunamadı', 'info'));
    } else push({ from: 'me', file: `${safeName(file.name)} (${Math.max(1, Math.round(file.size / 1024))} KB)`, ts: Date.now() });
    el.value = '';
  };

  /* =============== olay dinleyicileri =============== */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (openPop && !(el && el.dataset.action === 'toggle-menu') && !e.target.closest('.popover')) closePopovers();
    if (!el) return;
    const act = el.dataset.action;
    if (!Object.prototype.hasOwnProperty.call(A, act)) return;
    if (el.tagName === 'A' && !el.getAttribute('href')) e.preventDefault();
    if (act !== 'toggle-menu') closePopovers();
    A[act](el, e);
  });
  // Başka sekmede çıkış / hesap silme / şifre değişikliği olursa bu sekme de güncellensin
  window.addEventListener('storage', (e) => {
    if ([K.KEYS.auth, K.KEYS.session, K.KEYS.active].includes(e.key) && !window.Auth.isAuthed() && !PUBLIC_ROUTES.includes(parseHash().name)) { history.replaceState(null, '', '#/giris'); location.reload(); }
  });
  // popover içindeki bağlantılar menüyü kapatsın
  document.addEventListener('click', (e) => { if (e.target.closest('.popover a')) closePopovers(); });

  // Yön değiştiren görünmez Unicode karakterleri (ör. U+202E) metni ters gösterip adları taklit etmeye yarar
  const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/g;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if ((t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.type !== 'file' && BIDI.test(t.value)) { BIDI.lastIndex = 0; t.value = t.value.replace(BIDI, ''); }
    BIDI.lastIndex = 0;
  }, true);
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    // Tarayıcı sınırı (maxlength) betikle aşılsa bile kaydedilen metin sınırlı kalsın
    for (const el of f.elements) {
      if ((el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') || ['file', 'checkbox', 'radio', 'hidden'].includes(el.type)) continue;
      let v = el.value.replace(BIDI, ''); const max = el.maxLength > 0 ? el.maxLength : 2000;
      if (v.length > max) v = v.slice(0, max);
      if (v !== el.value) el.value = v;
    }
    const fn = Object.prototype.hasOwnProperty.call(F, f.dataset.form) && F[f.dataset.form];
    if (fn) fn(f, e);
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change]');
    if (el && Object.prototype.hasOwnProperty.call(CH, el.dataset.change)) CH[el.dataset.change](el, e);
    if (e.target.matches('[data-csq], [data-csf]')) csFormInput(e.target, true);
    if (e.target.matches('[data-tpq], [data-tpf]') && tp) formInput(e.target, tp.form, 'tp', true, renderTpl);
    if (e.target.matches('[data-cs-partner]') && cs) {
      const v = e.target.value;
      cs.ev.partners = e.target.checked ? [...cs.ev.partners, v] : cs.ev.partners.filter((x) => x !== v);
    }
    if (e.target.matches('[data-cs]') && cs) {
      setCs(e.target.dataset.cs, e.target.value);
      if (e.target.dataset.cs === 'target') renderComposer();
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('[data-csq]') && t.type !== 'checkbox' && t.tagName !== 'SELECT') csFormInput(t, false);
    if (t.matches('[data-tpq]') && t.type !== 'checkbox' && t.tagName !== 'SELECT' && tp) formInput(t, tp.form, 'tp', false, renderTpl);
    if (t.matches('[data-tp]') && tp) tp[t.dataset.tp] = t.value.slice(0, 60);
    if (t.matches('[data-cs]') && cs) {
      setCs(t.dataset.cs, t.value);
      if (t.dataset.cs === 'text') csTextChanged();
    }
    if (t.id === 'discover-q') {
      UI.discover.q = t.value;
      const box = $('#discover-results');
      if (box) setHTML(box, V.discoverResults(box.dataset.tab));
      const params = new URLSearchParams(); if (box && box.dataset.tab !== 'tumu') params.set('tab', box.dataset.tab); if (t.value) params.set('q', t.value);
      history.replaceState(null, '', '#/kesfet' + (params.toString() ? '?' + params : ''));
    }
    if (t.closest('[data-form="login"], [data-form="register"], [data-form="verify-code"]') && t.hasAttribute('aria-invalid')) {
      t.removeAttribute('aria-invalid');
      const box = document.getElementById((t.getAttribute('aria-describedby') || '').split(' ').find((x) => x.endsWith('-err')) || ''); if (box) box.textContent = '';
    }
    if (t.id === 'rg-email') {
      // Hesap türü e-posta uzantısından anında gösterilir; personelde kulüp başvurusu kutusu gizlenir
      const edu = window.Auth.eduOf(t.value), kind = $('#rg-kind'), box = $('#rg-club-box');
      if (kind) { kind.dataset.kind = edu ? edu.kind : ''; setHTML(kind, edu ? `${icon(edu.kind === 'personel' ? 'school' : 'user', 'ico-sm')}${esc(edu.label)}` : `${icon('info', 'ico-sm')}E-postana göre belirlenir`); }
      if (box) box.hidden = !!edu && edu.kind === 'personel';
    }
    if (t.id === 'vc-code') { const v = t.value.replace(/\D/g, '').slice(0, 6); if (v !== t.value) t.value = v; }
    if (t.id === 'rg-pass') {
      const s = window.Auth.strength(t.value);
      const box = $('#rg-strength');
      if (box) {
        box.dataset.level = t.value ? (s.score <= 2 ? 'weak' : s.score === 3 ? 'mid' : 'strong') : '';
        $$('.strength-bar i', box).forEach((i, n) => i.classList.toggle('on', t.value && n < Math.max(1, s.score)));
        box.querySelector('span').textContent = t.value ? `Şifre gücü: ${s.label}` : 'En az 8 karakter; harf ve rakam içermeli.';
      }
    }
    if (t.id === 'member-q') {
      UI.memberQ = t.value;
      const pos = t.selectionStart;
      render({ keepScroll: true });
      const n = $('#member-q'); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    }
    if (t.id === 'chat-q') {
      const q = lower(t.value);
      $$('#chat-items li').forEach((li) => { li.hidden = q && !li.dataset.title.includes(q); });
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closePopovers(); closeDrawer(); }
    if (els.modal.open && els.modal.classList.contains('lightbox') && lb) {
      if (e.key === 'ArrowRight') A['lb-next'](); if (e.key === 'ArrowLeft') A['lb-prev']();
    }
    if (els.story.open && sv) {
      if (e.key === 'ArrowRight') storyNext(); if (e.key === 'ArrowLeft') storyPrev(); if (e.key === ' ') { e.preventDefault(); storyPause(); }
    }
    // "/" ile aramaya odaklan
    if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]')) {
      const s = $('#discover-q') || $('.top-search input');
      if (s && s.offsetParent) { e.preventDefault(); s.focus(); }
    }
  });

  els.modal.addEventListener('click', (e) => { if (e.target === els.modal && !els.modal.querySelector('form, [data-keep]')) closeModal(); });
  els.modal.addEventListener('close', () => { if (els.modal.open) return; cs = null; lb = null; els.modal.replaceChildren(); });
  els.story.addEventListener('close', () => { if (sv) closeStory(); });
  els.story.addEventListener('click', (e) => { if (e.target === els.story) closeStory(); });

  window.addEventListener('hashchange', () => { closeModal(); render(); });
  matchMedia('(max-width: 720px)').addEventListener('change', () => { if (parseHash().name === 'mesajlar') render({ keepScroll: true }); });

  /* =============== başlat =============== */
  function hydrateIcons() { $$('[data-icon]').forEach((el) => { replaceHTML(el, icon(el.dataset.icon)); }); }
  // live.js (hesap modu) bu işleyicilerin yerine sunucuya kaydedenleri koyar
  window.App = {
    toast, render, A, F, CH, openModal, closeModal, confirmModal, refresh, renderShell, renderTpl, renderComposer, parseHash, cleanForm, cleanImage, squareImage, photoFile, showFieldErrors, busyModal, appendMessage, safeName, ppRow, openLightbox, applyTheme, DOC_MAX,
    get cs() { return cs; }, get tp() { return tp; }, set tp(v) { tp = v; }
  };
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  applyTheme();
  hydrateIcons();
  render();
  window.Sync.load(true);   // hesapla girişte sunucudaki gönderi, üyelik ve katılımları getir
  const flashMsg = window.Auth.takeFlash();
  if (flashMsg) toast(flashMsg);
})();
