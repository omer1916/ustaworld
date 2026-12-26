/* Ustaworld · hesap modu işleyicileri
   Demo modunda düğme ve formlar app.js'teki yerel karşılıklarıyla çalışır. Gerçek hesapta aynı düğmelerin
   yerine buradakiler geçer: işlem sunucuya gider, dönen güncel durum ekrana yazılır. Yetkiyi her zaman sunucu denetler. */
(function () {
  'use strict';
  const K = window.Core;
  if (K.mode !== 'account') return;
  const { state, save, $, $$, esc, num, setHTML, icon, avatar, C, P, E, N, U, me } = K;
  const S = window.Sync, X = window.App, { V, UI } = window.Views;
  const { A, F, CH, toast, refresh, render, openModal, closeModal, confirmModal, parseHash, showFieldErrors, photoFile } = X;
  const say = (d) => toast(d.error || 'İşlem tamamlanamadı', 'info');

  // Aynı işlem bitmeden ikinci kez gönderilmez; başarısızsa ekran sunucudaki hale döner
  const running = new Set();
  async function run(key, work, { msg = '', close = false, to = '', done = null } = {}) {
    if (running.has(key)) return false;
    running.add(key); if (close) X.busyModal(true);
    let d;
    try { d = await work(); } catch (e) { d = { ok: false }; }
    running.delete(key); if (close) X.busyModal(false);
    if (!d || !d.ok) { say(d || {}); if (d && (d.status === 409 || d.status === 404)) S.load(true); else render({ keepScroll: true }); return false; }
    if (done) done(d);
    if (close) closeModal();
    if (to && location.hash !== to) { save(true); location.hash = to; } else refresh();
    if (msg) toast(msg);
    return true;
  }
  const act = (id, what, body, opt) => run('act:' + id, () => S.itemAct(id, what, body), opt);
  const add = (kind, body, opt) => run('add:' + kind, () => S.itemSave(kind, body), opt);
  const ask = (title, text, ok, id, opt, work) => confirmModal({ title, text, ok, danger: true, onOk: () => run('del:' + id, work || (() => S.itemDel(id)), opt) });
  const find = (list, id) => (state[list] || []).find((x) => x.id === id);

  // Fotoğraf: gizli bilgileri sil, küçültmeden yükle
  async function put(file, blob) {
    try { blob = blob || await S.cleanPhoto(file); } catch (e) { return { ok: false, error: 'Görsel okunamadı.' }; }
    return S.uploadPhoto(blob);
  }
  const toBlob = (dataUrl) => { const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return new Blob([b], { type: 'image/jpeg' }); };
  // Profil fotoğrafı ve logo: ortadan kare kırpılır
  async function putSquare(file) { let b; try { b = toBlob(await X.squareImage(file, 1024)); } catch (e) { return { ok: false, error: 'Görsel okunamadı.' }; } return S.uploadPhoto(b); }

  /* ---------- reklam ve öne çıkarma ---------- */
  F['ad-save'] = (f) => {
    const title = f.title.value.trim(), text = f.text.value.trim(), url = K.safeUrl(f.url.value), errs = {};
    if (title.length < 4) errs.title = 'Başlık en az 4 karakter olmalı.';
    if (text.length < 15) errs.text = 'Metin en az 15 karakter olmalı.';
    if (!url) errs.url = 'https:// ile başlayan geçerli bir bağlantı yaz.';
    showFieldErrors(f, errs); if (Object.keys(errs).length) return;
    add('ad', { title, text, url, cta: f.cta.value, scene: f.scene.value, days: +f.days.value }, { msg: 'Taslak kaydedildi · önizleyip onaya gönderebilirsin' });
  };
  // Gösterim: reklamın en az yarısı ekranda görününce, sayfa açılışı başına bir kez sayılır
  const seen = new Set();
  const eye = 'IntersectionObserver' in window && new IntersectionObserver((list) => {
    const ids = list.filter((x) => x.isIntersecting).map((x) => { eye.unobserve(x.target); return x.target.dataset.ad; }).filter((id) => !seen.has(id));
    if (!ids.length) return;
    ids.forEach((id) => seen.add(id)); S.adHit([...new Set(ids)], false);
  }, { threshold: 0.5 });
  UI.watchAds = () => { if (eye) $$('.ad-card[data-ad]').forEach((x) => { const a = find('ads', x.dataset.ad); if (a && a.page !== state.myPage && !seen.has(a.id)) eye.observe(x); }); };
  A['ad-preview'] = (el) => { const a = find('ads', el.dataset.id); if (a) openModal({ title: 'Reklam önizlemesi', body: `<p class="small muted">Ana sayfada gönderilerin arasında böyle görünecek.</p>${window.Views.adCard(a, true)}` }); };
  A['ad-submit'] = (el) => act(el.dataset.id, 'submit', {}, { msg: 'Reklam site yönetiminin onayına gönderildi' });
  A['ad-pause'] = (el) => { const a = find('ads', el.dataset.id); if (a) act(a.id, a.status === 'live' ? 'pause' : 'resume', {}, { msg: a.status === 'live' ? 'Reklam durduruldu' : 'Reklam yeniden yayında' }); };
  A['ad-del'] = (el) => { const a = find('ads', el.dataset.id); if (a) ask('Reklamı sil', `<b>${esc(a.title)}</b> reklamı silinsin mi? Bu işlem geri alınamaz.`, 'Sil', a.id, { msg: 'Reklam silindi' }); };
  A['ad-open'] = (el) => { const a = find('ads', el.dataset.id), u = a && a.status === 'live' && K.safeUrl(a.url); if (!u) return; S.adHit([a.id], true); window.open(u, '_blank', 'noopener,noreferrer'); };
  A['ad-decide'] = (el) => {
    const a = find('ads', el.dataset.id); if (!a) return;
    if (el.dataset.ok) return act(a.id, 'ok', {}, { msg: `Reklam onaylandı · ${a.days} gün yayında` });
    const off = a.status !== 'review';
    openModal({ title: off ? 'Reklamı yayından kaldır' : 'Reklamı reddet', form: 'ad-reject', formAttrs: `data-id="${esc(a.id)}"`, body: `<p class="small"><b>${esc(a.title)}</b> · ${esc(P(a.page)?.name || '')}</p><div class="field"><label for="adr-note">Gerekçe (sponsora iletilir)</label><textarea class="textarea" id="adr-note" name="note" maxlength="300" required placeholder="Ör. Bağlantı çalışmıyor"></textarea></div>`, foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-danger">${off ? 'Yayından kaldır' : 'Reddet'}</button>` });
  };
  F['ad-reject'] = (f) => { const note = f.note.value.trim(); if (note.length < 5) return toast('Kısa bir gerekçe yaz.', 'info'); act(f.dataset.id, 'no', { note }, { close: true, msg: 'Reklam yayında değil · sponsora bildirildi' }); };
  const promoTarget = (kind, id) => {
    if (kind === 'event') { const e = E(id); return e && K.eventCan(e, 'promo') && !K.isPast(e) ? e.title : ''; }
    const l = find('listings', id); return l && l.page === K.BRAND_PAGE && l.deadline > Date.now() ? l.title : '';
  };
  A['promo-open'] = (el) => {
    const kind = el.dataset.kind, id = el.dataset.id, title = promoTarget(kind, id); if (!title) return;
    if (K.promoOf(kind, id) || K.promoPending(kind, id)) return toast('Bu içerik için zaten öne çıkarma var', 'info');
    openModal({ title: 'Öne çıkar', form: 'promo-buy', formAttrs: `data-kind="${esc(kind)}" data-id="${esc(id)}"`,
      body: `<p class="small"><b>${esc(title)}</b>, ${kind === 'event' ? 'Etkinlikler' : 'İlanlar'} sayfasının üstünde dönüşümlü olarak “Öne çıkan” rozetiyle gösterilir.</p>
        <div class="radio-list promo-packs" role="radiogroup" aria-label="Süre">${[3, 7, 14].map((n) => `<label class="radio-item"><input type="radio" name="pack" value="${n}" ${n === 7 ? 'checked' : ''}><span class="grow"><b>${n} gün</b></span></label>`).join('')}</div>
        <div class="callout">${icon('info')}<span>Talebin site yönetiminin onayına gider; süre onaylanınca başlar.</span></div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('sparkle', 'ico-sm')}Talep gönder</button>` });
  };
  F['promo-buy'] = (f) => {
    const type = f.dataset.kind, target = f.dataset.id, title = promoTarget(type, target); if (!title) return closeModal();
    const sel = f.querySelector('input[name="pack"]:checked');
    add('promo', { type, target, title, days: +(sel ? sel.value : 7) }, { close: true, msg: 'Öne çıkarma talebin site yönetimine iletildi' });
  };
  A['promo-decide'] = (el) => act(el.dataset.id, el.dataset.ok ? 'ok' : 'no', {}, { msg: el.dataset.ok ? 'Öne çıkarma onaylandı' : 'Öne çıkarma kapatıldı' });

  /* ---------- sponsor desteği, sayfa ve hesabı ---------- */
  F.support = (f) => {
    const n = N(f.dataset.id); if (!n) return closeModal();
    const left = n.goal - n.progress - K.pendingPledges(n).reduce((t, p) => t + p.amount, 0), amount = Math.floor(+f.amount.value);
    if (!(amount >= 1)) return toast('En az 1 adet yaz.', 'info');
    if (amount > left) return toast(left > 0 ? `En fazla ${left} adet destek verebilirsin.` : 'Bekleyen desteklerle hedef doluyor.', 'info');
    add('pledge', { id: n.id, amount, type: f.kind.value, note: f.note.value.trim() }, { close: true, msg: `Desteğin iletildi · ${C(n.community).name} teslim alınca onaylayacak` });
  };
  A['pledge-ok'] = (el) => act(el.dataset.id, 'ok', {}, { msg: 'Destek onaylandı · çubuk güncellendi' });
  A['pledge-no'] = (el) => ask('Desteği reddet', 'Bu destek reddedilsin mi? Karşılanma çubuğu değişmez, sponsora bildirim gider.', 'Reddet', el.dataset.id, { msg: 'Destek reddedildi' }, () => S.itemAct(el.dataset.id, 'no'));
  F['pledge-rate'] = (f) => { const s = f.querySelector('input[name="stars"]:checked'); if (!s) return toast('Bir puan seç.', 'info'); act(f.dataset.id, 'rate', { stars: +s.value, text: f.text.value.trim() }, { close: true, msg: 'Sponsor puanlandı' }); };
  A['need-del'] = (el) => { const n = N(el.dataset.id); if (n) ask('İhtiyacı kaldır', `<b>${esc(n.title)}</b> ihtiyacı, gönderisi ve gelen destek kayıtları silinecek. Bu işlem geri alınamaz.`, 'Kaldır', n.id, { msg: 'İhtiyaç kaldırıldı' }); };
  A['follow-page'] = (el) => { const p = P(el.dataset.id); if (p && !p.closed) act(p.id, 'follow', { on: !p.following }, { msg: p.following ? 'Takipten çıkıldı' : `${p.name} takip ediliyor` }); };
  A['page-edit'] = () => {
    const p = P(K.BRAND_PAGE); if (!p || !p.srv) return;
    openModal({ title: 'Sayfayı düzenle', form: 'page-edit', body: `<div class="field"><label for="pg-name">Sayfa adı</label><input class="input" id="pg-name" name="name" value="${esc(p.name)}" required maxlength="40"></div><div class="field"><label for="pg-cat">Kategori</label><input class="input" id="pg-cat" name="category" value="${esc(p.category)}" maxlength="40" placeholder="Ör. Kafe & mekân"></div><div class="field"><label for="pg-city">Şehir</label><input class="input" id="pg-city" name="city" value="${esc(p.city)}" maxlength="30"></div><div class="field"><label for="pg-desc">Açıklama</label><textarea class="textarea" id="pg-desc" name="desc" maxlength="400">${esc(p.desc)}</textarea></div>`,
      foot: '<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>' });
  };
  F['page-edit'] = (f) => { const x = f.elements; if (x.name.value.trim().length < 2) return toast('Sayfa adını yaz.', 'info'); add('page', { name: x.name.value, category: x.category.value, city: x.city.value, desc: x.desc.value }, { close: true, msg: 'Sayfa güncellendi' }); };
  /* Sayfanın paylaşımlarını düzenleyebilecekler (sponsor belirler) */
  const editors = (body, msg) => act(K.BRAND_PAGE, 'editors', body, { msg });
  F['page-editor'] = (f) => { const n = f.username.value.trim().replace(/^@/, ''); if (!n) return toast('Kullanıcı adını yaz.', 'info'); editors({ username: n }, 'Kişi görevlendirildi'); };
  A['page-editor-del'] = (el) => editors({ remove: S.uidOf(el.dataset.id) }, 'Kişi çıkarıldı');
  CH['page-comm'] = (el) => editors({ comm: el.checked }, el.checked ? 'Topluluk yöneticileri düzenleyebilir' : 'Topluluk yöneticilerinin izni kapatıldı');
  /* Etkinlik ekibi */
  F['ev-staff'] = (f) => { const n = f.username.value.trim().replace(/^@/, ''); if (!n) return toast('Kullanıcı adını yaz.', 'info'); run('staff', () => S.manage('event-staff', { event: f.dataset.id, username: n, role: f.role.value }), { msg: 'Ekibe eklendi' }); };
  A['ev-staff-del'] = (el) => run('staff', () => S.manage('event-staff', { event: el.dataset.e, user: S.uidOf(el.dataset.id), role: '' }), { msg: 'Görev kaldırıldı' });
  CH['page-photo'] = (el) => {
    const slot = el.dataset.kind === 'cover' ? 'cover' : 'photo', file = photoFile(el); if (!file) return;
    toast('Fotoğraf yükleniyor…', 'info');
    run('page-photo', async () => { const u = await (slot === 'cover' ? put(file) : putSquare(file)); return u.ok ? S.itemSave('page', { [slot]: u.key }) : u; }, { msg: 'Fotoğraf güncellendi' });
  };
  F['sponsor-add'] = (f) => {
    const x = f.elements, email = x.email.value.trim(), name = x.name.value.trim();
    if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email)) return toast('Sayfa adını ve e-postayı yaz.', 'info');
    let mailed = false;
    run('sponsor', () => S.manage('sponsor-add', { email, name, category: x.category.value.trim() }), { done: (d) => { mailed = !!d.mailed; UI.adm.sponsors = null; f.reset(); } }).then((ok) => { if (ok) toast(mailed ? 'Sponsor hesabı açıldı · davet e-postası gönderildi' : 'Hesap açıldı ama e-posta gönderilemedi; sponsor “Şifremi unuttum” ile şifresini belirlesin', mailed ? 'ok' : 'info'); });
  };
  A['page-toggle'] = (el) => {
    const p = P(el.dataset.id); if (!p) return;
    if (p.closed) return act(p.id, 'open', {}, { msg: 'Sponsor sayfası yeniden açıldı' });
    ask('Sponsor sayfasını kapat', `<b>${esc(p.name)}</b> sayfası gizlenecek; reklamları ve öne çıkarmaları yayından kalkacak.`, 'Kapat', p.id, { msg: 'Sponsor sayfası kapatıldı' }, () => S.itemAct(p.id, 'close'));
  };

  /* ---------- ilanlar ---------- */
  F['job-post'] = (f) => {
    const title = f.title.value.trim(), desc = f.desc.value.trim(), tags = $$('input[name="tags"]:checked', f).map((x) => x.value), errs = {};
    const deadline = f.deadline.value ? new Date(f.deadline.value + 'T23:59').getTime() : NaN;
    if (title.length < 5) errs.title = 'Başlık en az 5 karakter olmalı.';
    if (!(deadline > Date.now() && deadline < Date.now() + 182 * 86400000)) errs.deadline = 'Bugünden sonra, en fazla 6 ay içinde bir tarih seç.';
    if (desc.length < 20) errs.desc = 'Açıklama en az 20 karakter olmalı.';
    showFieldErrors(f, errs);
    const te = $('#jp-tags-err'); te.textContent = state.tags.length && !tags.length ? 'En az bir etiket seç.' : tags.length > 5 ? 'En fazla 5 etiket seçebilirsin.' : '';
    if (Object.keys(errs).length || te.textContent) return;
    add('listing', { title, desc, type: f.type.value, mode: f.mode.value, city: f.city.value.trim(), tags, deadline }, { close: true, to: '#/ilanlar?tab=benim', msg: 'İlan yayınlandı' });
  };
  A['job-save'] = (el) => { const l = find('listings', el.dataset.id); if (l) act(l.id, 'save', { on: !l.saved }, { msg: l.saved ? 'İlan kayıtlardan çıkarıldı' : 'İlan kaydedildi' }); };
  A['job-apply'] = (el) => {
    const l = find('listings', el.dataset.id); if (!l || l.applied || K.isBrand()) return;
    const n = state.docs.filter((d) => d.owner === state.me).length;
    confirmModal({ title: 'İlana başvur', text: `<b>${esc(l.title)}</b> · ${esc(P(l.page).name)}<br><br>Adın, profilin ve ${n ? `<b>${n} belgen</b> (CV, sertifika, proje)` : 'ekleyeceğin belgeler'} ilan sahibiyle paylaşılır.${n ? '' : ' Henüz belge eklemedin; önce <a class="link" href="#/profil?tab=belgeler">CV’ni ekleyebilirsin</a>.'}`, ok: 'Başvur', onOk: () => act(l.id, 'apply', {}, { msg: 'Başvurun iletildi' }) });
  };
  A['job-del'] = (el) => { const l = find('listings', el.dataset.id); if (l) ask('İlanı kaldır', `<b>${esc(l.title)}</b> ilanı ve başvuruları kaldırılacak. Bu işlem geri alınamaz.`, 'Kaldır', l.id, { msg: 'İlan kaldırıldı' }); };
  A['job-people'] = (el) => {
    const l = find('listings', el.dataset.id); if (!l) return;
    openModal({ title: `Başvuranlar <span class="muted small">${l.people.length}</span>`, body: l.people.length ? `<div class="list">${l.people.map((id) => U(id)).filter(Boolean).map((u) => `<a class="list-item" href="#/kisi/${u.id}?tab=belgeler">${avatar({ ...u, kind: 'user' }, 'md')}<span class="grow"><b>${esc(u.name)}</b><span>${esc(u.dept || '')}</span></span><span class="small link">Belgeleri</span></a>`).join('')}</div>` : '<p class="muted">Henüz başvuru yok.</p>', foot: '<button class="btn btn-primary" data-action="close-modal">Kapat</button>' });
  };

  /* ---------- etiketler ---------- */
  A['tag-follow'] = (el) => { const id = el.dataset.id, on = state.followedTags.includes(id); act(id, 'follow', { on: !on }, { msg: on ? 'Etiket takipten çıkarıldı' : 'Etiket takip ediliyor' }); };
  F['tag-create'] = (f) => {
    const name = f.elements.name.value.trim().replace(/\s+/g, ' '), sel = f.querySelector('input[name="color"]:checked');
    const color = sel && sel.value === 'custom' ? f.elements.custom.value : sel ? sel.value : '';
    showFieldErrors(f, name.length < 2 || name.length > 24 ? { name: 'Etiket adı 2–24 karakter olmalı.' } : {});
    if (name.length < 2 || name.length > 24 || !/^#[0-9a-f]{6}$/i.test(color)) return;
    add('tag', { community: UI.adminComm, name, color }, { msg: 'Etiket oluşturuldu' });
  };
  CH['tag-color'] = (el) => { if (/^#[0-9a-f]{6}$/i.test(el.value)) run('tag:' + el.dataset.id, () => S.itemSave('tag', { id: el.dataset.id, color: el.value }), { msg: 'Etiket rengi güncellendi' }); };
  A['tag-del'] = (el) => { const t = find('tags', el.dataset.id); if (t) ask('Etiketi sil', `<b>${esc(t.name)}</b> etiketi üyelerden ve ilanlardan kaldırılacak. Bu işlem geri alınamaz.`, 'Sil', t.id, { msg: 'Etiket silindi' }); };

  /* ---------- projeler ---------- */
  F['project-new'] = (f) => {
    const title = f.title.value.trim().replace(/\s+/g, ' '), desc = f.desc.value.trim();
    if (title.length < 4) return toast('Proje adı en az 4 karakter olmalı.', 'info');
    if (desc.length < 15) return toast('Açıklamayı biraz daha ayrıntılı yaz (en az 15 karakter).', 'info');
    add('project', { title, desc, community: f.comm.value }, { close: true }).then((ok) => { const x = ok && state.projects.find((p) => p.owner === state.me); if (x) { location.hash = '#/proje/' + x.id; toast('Proje ve proje grubu oluşturuldu'); } });
  };
  A['project-join'] = (el) => { const x = find('projects', el.dataset.id); if (!x) return; const on = !x.requests.includes(state.me); act(x.id, 'join', { on }, { msg: on ? 'Katılma isteğin proje liderine iletildi' : 'Katılma isteğin geri çekildi' }); };
  A['project-chat'] = () => {};
  A['project-req'] = (el) => act(el.dataset.id, el.dataset.ok ? 'ok' : 'no', { user: S.uidOf(el.dataset.user) }, { msg: el.dataset.ok ? 'Projeye eklendi' : 'İstek reddedildi' });
  A['project-kick'] = (el) => { const u = U(el.dataset.user); if (u) ask('Projeden çıkar', `<b>${esc(u.name)}</b> projeden ve proje grubundan çıkarılsın mı?`, 'Çıkar', el.dataset.id, { msg: 'Üye projeden çıkarıldı' }, () => S.itemAct(el.dataset.id, 'kick', { user: S.uidOf(u.id) })); };
  A['project-leave'] = (el) => ask('Projeden ayrıl', 'Projeden ve proje grubundan ayrılmak istiyor musun?', 'Ayrıl', el.dataset.id, { msg: 'Projeden ayrıldın' }, () => S.itemAct(el.dataset.id, 'leave'));
  A['project-del'] = (el) => ask('Projeyi kapat', 'Proje ve proje grubu sohbeti kalıcı olarak silinsin mi? Bu işlem geri alınamaz.', 'Projeyi kapat', el.dataset.id, { to: '#/projeler', msg: 'Proje kapatıldı' });

  /* ---------- eğitim ve e-dergi ---------- */
  A['training-new'] = () => {
    if (!K.canCreateTraining()) return;
    const ac = (state.academics || []).find((a) => a.id === 'akme'), self = K.isAcademic() && ac && ac.personel, lead = K.commsFor('learn').length > 0;
    const comms = lead && !self ? K.commsFor('learn').map(C).filter(Boolean) : Object.values(state.communities);
    const opt = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;
    const ins = K.isBrand() ? opt('p' + K.BRAND_PAGE.slice(1), P(K.BRAND_PAGE).name + ' (sayfan)')
      : (self ? opt('u' + ac.uid, ac.name + ' (sen)') : '') + (lead ? state.academics.filter((a) => a.id !== 'akme' && !a.former).map((a) => opt('u' + a.uid, a.name)).join('') + Object.values(state.pages).filter((p) => p.srv && !p.closed).map((p) => opt('p' + p.id.slice(1), p.name)).join('') : '');
    if (!ins || !comms.length) return toast('Eğitmen seçilebilmesi için sitede kayıtlı bir hoca ya da sponsor olmalı', 'info');
    openModal({ title: 'Eğitim aç', form: 'training-new', body: `<p class="small muted">Eğitmen sensen eğitim hemen, başkasıysa <b>eğitmen onaylayınca</b> yayınlanır.</p><div class="form-grid">
      <div class="field full"><label for="tr-title">Eğitim adı *</label><input class="input" id="tr-title" name="title" maxlength="80" required></div>
      <div class="field full"><label for="tr-desc">Açıklama *</label><textarea class="textarea" id="tr-desc" name="desc" maxlength="400" required></textarea></div>
      <div class="field"><label for="tr-ins">Eğitmen *</label><select class="select" id="tr-ins" name="ins">${ins}</select></div>
      <div class="field"><label for="tr-comm">Topluluk *</label><select class="select" id="tr-comm" name="comm">${comms.map((c) => opt(c.id, c.name)).join('')}</select></div>
      <div class="field"><label for="tr-date">Tarih *</label><input class="input" type="date" id="tr-date" name="date" required></div>
      <div class="field"><label for="tr-time">Saat</label><input class="input" type="time" id="tr-time" name="time" value="18:00"></div>
      <div class="field"><label for="tr-hours">Süre (saat)</label><input class="input" type="number" id="tr-hours" name="hours" min="1" max="40" value="2" inputmode="numeric"></div>
      <div class="field"><label for="tr-seats">Kontenjan</label><input class="input" type="number" id="tr-seats" name="seats" min="1" max="1000" value="30" inputmode="numeric"></div></div>`, foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${icon('school', 'ico-sm')}Eğitimi aç</button>` });
  };
  F['training-new'] = (f) => {
    const title = f.title.value.trim(), desc = f.desc.value.trim(), start = f.date.value ? new Date(`${f.date.value}T${f.time.value || '18:00'}`).getTime() : NaN;
    if (title.length < 4) return toast('Eğitim adı en az 4 karakter olmalı.', 'info');
    if (desc.length < 15) return toast('Açıklama en az 15 karakter olmalı.', 'info');
    if (!(start > Date.now() && start < Date.now() + 366 * 86400000)) return toast('Bugünden sonra, en fazla bir yıl içinde bir tarih seç.', 'info');
    add('training', { community: f.comm.value, ins: f.ins.value, title, desc, start, hours: Math.floor(+f.hours.value || 0), seats: Math.floor(+f.seats.value || 0) }, { close: true, to: '#/egitimler?tab=acilan', msg: 'Eğitim kaydedildi' });
  };
  A['training-decide'] = (el) => { const id = el.dataset.id; if (el.dataset.ok) return act(id, 'ok', {}, { msg: 'Eğitim yayınlandı · kayıtlar açıldı' }); ask('Eğitimi reddet', 'Bu eğitimi vermeyi reddetmek istiyor musun? Eğitim yayınlanmaz.', 'Reddet', id, { msg: 'Eğitim reddedildi' }, () => S.itemAct(id, 'no')); };
  A['training-enroll'] = (el) => { const t = find('trainings', el.dataset.id); if (!t) return; const on = !t.enrolled.includes(state.me); act(t.id, 'enroll', { on }, { msg: on ? 'Eğitime kayıt oldun' : 'Eğitim kaydın iptal edildi' }); };
  A['training-del'] = (el) => { const t = find('trainings', el.dataset.id); if (t) ask('Eğitimi sil', `<b>${esc(t.title)}</b> eğitimi ve kayıtları silinecek. Bu işlem geri alınamaz.`, 'Sil', t.id, { msg: 'Eğitim silindi' }); };
  F['mag-new'] = (f) => {
    const community = f.comm.value, events = $$('input[name="ev"]:checked', f).map((x) => x.value).filter((id) => { const e = E(id); return e && e.communities.includes(community); });
    if (f.title.value.trim().length < 3) return toast('Bir başlık yaz.', 'info');
    if (f.intro.value.trim().length < 20) return toast('Giriş yazısı en az 20 karakter olmalı.', 'info');
    if (!events.length) return toast('Seçtiğin toplulukla ilgili en az bir geçmiş etkinlik seç.', 'info');
    add('magazine', { community, title: f.title.value, issue: f.issue.value, intro: f.intro.value, events }, { close: true, to: '#/edergi', msg: 'E-dergi sayısı yayınlandı' });
  };
  A['mag-del'] = (el) => ask('Sayıyı sil', 'Bu e-dergi sayısı silinsin mi? Bu işlem geri alınamaz.', 'Sil', el.dataset.id, { to: '#/edergi', msg: 'Sayı silindi' });

  /* ---------- kurumsal sayfalar ---------- */
  F['site-pages'] = (f) => add('site', { about: f.about.value.trim(), vision: f.vision.value.trim(), values: f.values.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 10), domain: f.domain.value.trim().toLowerCase() }, { msg: 'Kurumsal sayfalar güncellendi' });
  const team = () => (state.sitePages.team || []).map(({ name, role, bio }) => ({ name, role, bio }));
  F['team-add'] = (f) => { const x = f.elements, name = x.name.value.trim(), role = x.role.value.trim(); if (name.length < 3 || role.length < 2) return toast('Ad ve görev gerekli.', 'info'); add('site', { team: team().concat({ name, role, bio: x.bio.value.trim() }) }, { msg: 'Ekip üyesi eklendi' }); };
  A['team-del'] = (el) => { const t = team(), i = +el.dataset.i; if (t[i]) ask('Ekip üyesini kaldır', `<b>${esc(t[i].name)}</b> Takımımız sayfasından kaldırılsın mı?`, 'Kaldır', 'team', { msg: 'Kaldırıldı' }, () => S.itemSave('site', { team: t.filter((x, k) => k !== i) })); };

  /* ---------- belgeler ---------- */
  F['doc-upload'] = async (f) => {
    const file = f.file.files && f.file.files[0], title = f.title.value.trim(), errs = {};
    if (title.length < 2) errs.title = 'Belgeye kısa bir başlık ver.';
    if (!file) errs.file = 'Bir PDF dosyası seç.';
    else if (file.size > X.DOC_MAX) errs.file = 'Dosya 1,5 MB sınırını aşıyor.';
    else if (new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-') errs.file = 'Dosya geçerli bir PDF değil.';
    showFieldErrors(f, errs); if (Object.keys(errs).length) return;
    const cat = f.cat.value;
    run('add:doc', async () => { const u = await S.uploadPhoto(new Blob([file], { type: 'application/pdf' })); return u.ok ? S.itemSave('doc', { title, cat, name: X.safeName(file.name), size: file.size, key: u.key }) : u; }, { close: true, to: '#/profil?tab=belgeler', msg: 'Belge profiline eklendi' });
  };
  A['doc-open'] = (el) => { const d = find('docs', el.dataset.id); if (d && d.src) window.open(d.src, '_blank', 'noopener,noreferrer'); };
  A['doc-del'] = (el) => { const d = find('docs', el.dataset.id); if (d) ask('Belgeyi sil', `<b>${esc(d.title)}</b> profilinden kaldırılacak. Bu işlem geri alınamaz.`, 'Sil', d.id, { msg: 'Belge silindi' }); };

  /* ---------- şikâyet, geri bildirim, puan ---------- */
  let shot = null;
  const openReport = A.report;
  A.report = (el) => { shot = null; openReport(el); };
  const delShot = A['report-shot-del'];
  A['report-shot-del'] = () => { shot = null; delShot(); };
  CH['report-shot'] = async (el) => {
    const file = photoFile(el); if (!file) return;
    try { shot = await S.cleanPhoto(file); } catch (e) { return toast('Görsel okunamadı', 'info'); }
    const b = $('#rp-shot-box'); if (b) setHTML(b, `<div class="rep-shot"><img src="${URL.createObjectURL(shot)}" alt="Seçilen ekran görüntüsü"></div><button type="button" class="btn btn-sm btn-ghost" data-action="report-shot-del">Kaldır</button>`);
  };
  F.report = (f) => {
    const sel = f.querySelector('input[name="reason"]:checked'), kind = f.dataset.kind, note = f.note.value.trim(), user = f.dataset.user;
    if (user && note.length < 10) return toast('Ne olduğunu kısaca anlat (en az 10 karakter).', 'info');
    const srvPost = kind === 'Gönderi' && /^s\d+$/.test(f.dataset.id);
    const body = { what: srvPost ? 'post' : kind === 'Mesaj' ? 'message' : user ? 'user' : 'other', target: srvPost ? f.dataset.id.slice(1) : kind === 'Mesaj' ? f.dataset.id : '', user: user ? S.uidOf(user) : 0, label: kind, community: f.comm ? f.comm.value : '', reason: sel ? sel.value : 'Diğer', note };
    run('add:report', async () => { if (shot) { const u = await S.uploadPhoto(shot); if (!u.ok) return u; body.shot = u.key; } return S.itemSave('report', body); }, { close: true, msg: 'Şikâyetin iletildi' });
  };
  A['mod-act'] = (el) => act(el.dataset.id, el.dataset.do, {}, { msg: `Şikâyet sonuçlandı: ${el.dataset.do}` });
  F['feedback-send'] = (f) => {
    const subject = f.subject.value.trim(), text = f.text.value.trim();
    if (subject.length < 3) return toast('Kısa bir başlık yaz.', 'info');
    if (text.length < 10) return toast('Mesajını biraz daha açık yaz (en az 10 karakter).', 'info');
    add('feedback', { category: f.cat.value, subject, text, community: f.comm.value }, { msg: 'Geri bildirimin site yönetimine iletildi' });
  };
  F['feedback-reply'] = (f) => act(f.dataset.id, 'reply', { status: f.status.value, reply: f.reply.value.trim() }, { msg: 'Kaydedildi · gönderene bildirildi' });
  F['rate-send'] = (f) => {
    const e = E(f.dataset.id), s = f.querySelector('input[name="stars"]:checked'); if (!e) return;
    if (!s) return toast('Lütfen 1-5 arası bir yıldız seç', 'info');
    add('rating', { event: e.id, stars: +s.value, text: (f.text.value || '').trim() }, { msg: 'Değerlendirmen kaydedildi · teşekkürler' });
  };

  /* ---------- profil ve topluluk fotoğrafları, ayarlar ---------- */
  const baseProfile = F.profile;
  F.profile = (f) => {
    const bio = f.bio ? f.bio.value.trim() : null;
    baseProfile(f);
    if (bio !== null && !$('#modal').open) S.prefs({ bio }).then((d) => { if (!d.ok) say(d); });
  };
  const setPhoto = (slot, work, msg) => run('photo:' + slot, async () => { const u = work ? await work() : { ok: true, key: '' }; return u.ok ? S.call('photo-set', { slot, key: u.key }) : u; }, { msg, done: (d) => { me()[slot] = d.src || ''; } }).then(() => { const row = $('#pp-row'); if (row && slot === 'photo') K.replaceHTML(row.closest('.field'), X.ppRow(me())); });
  CH['pp-file'] = (el) => { const file = photoFile(el); if (file) { toast('Fotoğraf yükleniyor…', 'info'); setPhoto('photo', () => putSquare(file), 'Profil fotoğrafı güncellendi'); } };
  A['pp-del'] = () => setPhoto('photo', null, 'Profil fotoğrafı kaldırıldı');
  CH['user-cover'] = (el) => { const file = photoFile(el); if (file) { toast('Fotoğraf yükleniyor…', 'info'); setPhoto('cover', () => put(file), 'Kapak fotoğrafı güncellendi'); } };
  A['user-cover-del'] = () => setPhoto('cover', null, 'Kapak fotoğrafı kaldırıldı');
  CH['comm-photo'] = (el) => {
    const slot = el.dataset.kind === 'cover' ? 'cover' : 'photo', community = el.dataset.id, file = photoFile(el); if (!file) return;
    toast('Fotoğraf yükleniyor…', 'info');
    run('comm-photo', async () => { const u = await (slot === 'cover' ? put(file) : putSquare(file)); return u.ok ? S.itemSave('comm', { community, [slot]: u.key }) : u; }, { msg: slot === 'cover' ? 'Kapak fotoğrafı güncellendi' : 'Logo güncellendi' });
  };
  A['comm-photo-del'] = (el) => add('comm', { community: el.dataset.id, [el.dataset.kind === 'cover' ? 'cover' : 'photo']: '' }, { msg: 'Fotoğraf kaldırıldı' });
  CH['comm-setting'] = (el) => add('comm', { community: UI.adminComm, memberPosts: el.checked }, { msg: el.checked ? 'Üyeler artık toplulukta paylaşım yapabilir' : 'Toplulukta yalnızca yönetici ve moderatörler paylaşım yapabilir' });
  const pref = (body, msg) => S.prefs(body).then((d) => (d.ok ? msg && toast(msg) : say(d)));
  CH['privacy-vis'] = (el) => { state.privacy.visibility = el.value; save(true); pref({ vis: { Herkes: 'all', Topluluklar: 'members' }[el.value] || 'staff' }, 'Görünürlük kaydedildi'); };
  CH['notif-setting'] = (el) => { const n = state.notifSettings; n[el.dataset.key] = el.checked; save(true); X.renderShell(parseHash()); pref({ notif: { like: n.like, community: n.community, event: n.event, request: n.request, sponsor: n.sponsor } }, el.checked ? 'Bildirim türü açıldı' : 'Bildirim türü kapatıldı'); };
  const baseTheme = CH.theme, baseToggle = A['toggle-theme'];
  CH.theme = (el) => { baseTheme(el); S.prefs({ theme: state.theme }); };
  A['toggle-theme'] = (el) => { baseToggle(el); S.prefs({ theme: state.theme }); };

  /* ---------- form şablonları ---------- */
  const tplBody = (form) => ({ fields: form.fields, questions: form.questions.map((q) => ({ label: q.label, type: q.type, options: (q.options || []).join(', '), required: !!q.required })) });
  const tplCheck = (name, raw) => { if (name.length < 2) { toast('Şablona bir ad ver.', 'info'); return null; } const r = X.cleanForm(raw); if (r.error) { toast(r.error, 'info'); return null; } if (!r.form.questions.length && !r.form.fields.length) { toast('Şablona en az bir soru ya da alan ekle.', 'info'); return null; } return tplBody(r.form); };
  A['cs-save-tpl'] = async () => {
    const cs = X.cs; if (!cs || !K.roleCan(cs.target, 'event')) return toast('Şablonu kaydetmek için yönettiğin bir topluluk seç.', 'info');
    const name = String(cs.tplName || '').trim(), b = tplCheck(name, cs.ev.form); if (!b) return;
    const d = await S.itemSave('template', { community: cs.target, name, ...b });
    if (!d.ok) return say(d);
    save(true); if (X.cs) { X.cs.tplName = ''; X.renderComposer(); } toast(`“${name}” şablonu kaydedildi`);
  };
  F['tpl-save'] = () => { const tp = X.tp; if (!tp) return closeModal(); const name = String(tp.name || '').trim(), b = tplCheck(name, tp.form); if (b) add('template', { ...(tp.id ? { id: tp.id } : {}), community: tp.community, name, ...b }, { close: true, msg: `“${name}” şablonu kaydedildi`, done: () => { X.tp = null; } }); };
  A['tpl-del'] = (el) => { const t = find('formTemplates', el.dataset.id); if (t) ask('Şablonu sil', `<b>${esc(t.name)}</b> şablonu silinecek. Bu şablonla oluşturulmuş etkinliklerin formları değişmez.`, 'Sil', t.id, { msg: 'Şablon silindi' }); };

  /* ---------- kişiler: takip, engelleme, arama ---------- */
  A.follow = (el) => {
    const id = el.dataset.id, u = U(id); if (!u || id === state.me) return;
    const go = (on) => run('follow:' + id, () => S.manage('follow', { user: S.uidOf(id), on }), { msg: on ? `${u.name} takip ediliyor` : `${u.name} takipten çıkarıldı` });
    if (!state.connections.friends.includes(id)) return go(true);
    confirmModal({ title: 'Takibi bırak', text: `<b>${esc(u.name)}</b> kişisini takip etmeyi bırakmak istiyor musun?`, ok: 'Takibi bırak', danger: true, onOk: () => go(false) });
  };
  A['follower-remove'] = (el) => { const u = U(el.dataset.id); if (u) ask('Takipçiyi çıkar', `<b>${esc(u.name)}</b> takipçilerinden çıkarılsın mı? Kendisine bildirim gitmez.`, 'Çıkar', u.id, { msg: 'Takipçi çıkarıldı' }, () => S.manage('follower-remove', { user: S.uidOf(u.id) })); };
  A['conn-dismiss'] = (el) => { S.dismissed.add(el.dataset.id); state.connections.suggestions = state.connections.suggestions.filter((s) => s.id !== el.dataset.id); refresh(); };
  const block = (user, on, msg) => run('block:' + user, () => S.manage('block', { user, on }), { msg });
  A['block-user'] = (el) => { const u = U(el.dataset.id); if (u) confirmModal({ title: 'Kullanıcıyı engelle', text: `<b>${esc(u.name)}</b> sana mesaj gönderemez ve seni takip edemez. Ayarlardan geri alabilirsin.`, ok: 'Engelle', danger: true, onOk: () => block(S.uidOf(u.id), true, 'Kullanıcı engellendi') }); };
  A.unblock = (el) => { const id = state.privacy.blockedIds[+el.dataset.i]; if (id) block(id, false, 'Engel kaldırıldı'); };
  F['block-add'] = async (f) => {
    const name = f.name.value.trim().replace(/^@/, '').toLowerCase(); if (!name) return;
    const d = await S.people(name, 0); if (!d.ok) return say(d);
    const p = d.people.find((x) => x.username.toLowerCase() === name);
    if (!p || S.personKey(p) === state.me) return toast('Bu kullanıcı adıyla biri bulunamadı.', 'info');
    f.reset(); block(p.id, true, `${p.name} engellendi`);
  };
  UI.peopleLoad = async (q, page) => {
    const x = UI.people; if (x.busy) return;
    x.busy = true; x.q = q; x.error = '';
    const d = await S.people(q, page);
    x.busy = false;
    if (!d.ok) { x.error = d.error; x.keys = x.keys || []; } else Object.assign(x, { keys: d.keys, total: d.total, page: d.page, size: d.size });
    render({ keepScroll: true });
  };
  F['people-search'] = (f) => UI.peopleLoad(f.q.value.trim(), 0);
  A['people-page'] = (el) => UI.peopleLoad(UI.people.q, +el.dataset.page);
  UI.personLoad = async (key) => {
    const at = UI.personAt[key]; if (at && Date.now() - at < 60000) return;
    UI.personAt[key] = Date.now();
    const d = await S.person(key);
    if (!d.ok) UI.personErr[key] = d.error || 'Kişi bulunamadı.'; else delete UI.personErr[key];
    const r = parseHash(); if (r.name === 'kisi' && r.id === key) render({ keepScroll: true });
  };

  /* ---------- bildirimler ---------- */
  // Yetkili ekrana giden bildirim: gerekiyorsa o görünüme geçilir
  function roleFor(link) {
    const roles = K.allowedRoles(), pick = (l) => { const k = l.find((x) => roles.includes(x)); if (k && !l.includes(state.role)) { state.role = k; K.sync(); } };
    if (/^#\/yonetici/.test(link) || /egitimler\?tab=onay/.test(link)) pick(['akademisyen', 'marka']);
    else if (/^#\/yonetim/.test(link)) pick(['akademisyen', 'yonetici', 'moderator']);
  }
  A['notif-open'] = (el) => {
    const n = state.notifications.find((x) => x.id === el.dataset.id); if (!n) return;
    if (!n.read) { n.read = true; S.noticesRead(+n.id.slice(1)); }
    roleFor(n.link); save(true);
    if (location.hash === n.link) render(); else location.hash = n.link;
    S.load(false);
  };
  A['notif-read-all'] = () => run('notices', () => S.noticesRead(0), { msg: 'Tüm bildirimler okundu' });

  /* ---------- site yöneticisi: başkasının paylaştığını düzenleme ve silme ---------- */
  const dayOf = (ts) => { const d = new Date(ts), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const clockOf = (ts) => { const d = new Date(ts), p = (n) => String(n).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())}`; };
  // Alan: [ad, etiket, tür, seçenek]. Tür: t metin · a uzun metin · n sayı · d gün · dt gün ve saat · s liste · c onay kutusu
  const EDIT = {
    needs: ['İhtiyacı', [['title', 'Başlık', 't', 80], ['category', 'Tür', 't', 30], ['desc', 'Açıklama', 'a', 500], ['goal', 'Hedef miktar', 'n', 100000], ['deadline', 'Son tarih', 'd']]],
    listings: ['İlanı', [['title', 'Başlık', 't', 80], ['desc', 'Açıklama', 'a', 600], ['type', 'Tür', 's', ['İş', 'Staj', 'Yarı zamanlı', 'Gönüllü']], ['mode', 'Çalışma şekli', 's', ['Yerinde', 'Hibrit', 'Uzaktan']], ['city', 'Şehir', 't', 30], ['deadline', 'Son başvuru', 'd']]],
    ads: ['Reklamı', [['title', 'Başlık', 't', 60], ['text', 'Metin', 'a', 220], ['url', 'Bağlantı', 't', 300], ['cta', 'Düğme', 's', ['İncele', 'Menüyü gör', 'Rezervasyon', 'Kirala', 'Randevu al', 'Hemen al', 'Kayıt ol']]]],
    trainings: ['Eğitimi', [['title', 'Eğitim adı', 't', 80], ['desc', 'Açıklama', 'a', 400], ['start', 'Tarih ve saat', 'dt'], ['hours', 'Süre (saat)', 'n', 40], ['seats', 'Kontenjan', 'n', 1000]]],
    projects: ['Projeyi', [['title', 'Proje adı', 't', 70], ['desc', 'Açıklama', 'a', 500]]],
    magazines: ['Sayıyı', [['title', 'Başlık', 't', 70], ['issue', 'Sayı', 't', 30], ['intro', 'Giriş yazısı', 'a', 800]]],
    pages: ['Sayfayı', [['name', 'Sayfa adı', 't', 40], ['category', 'Kategori', 't', 40], ['city', 'Şehir', 't', 30], ['desc', 'Açıklama', 'a', 400], ['noPhoto', 'Logoyu kaldır', 'c', 'photo'], ['noCover', 'Kapak fotoğrafını kaldır', 'c', 'cover']]],
    pledges: ['Desteği', [['note', 'Not', 'a', 400]]],
    ratings: ['Yorumu', [['text', 'Yorum', 'a', 500]]],
    docs: ['Belgeyi', [['title', 'Başlık', 't', 60]]],
    promos: ['Öne çıkarmayı', null], reports: ['Şikâyeti', null], feedback: ['Geri bildirimi', null], tasks: ['İşi', null]
  };
  const listOf = (k) => (k === 'pages' ? Object.values(state.pages) : k === 'pledges' ? state.needs.flatMap((n) => n.pledges || []) : k === 'ratings' ? state.events.flatMap((e) => e.ratings || []) : state[k] || []);
  function locate(id) { for (const k of Object.keys(EDIT)) { const x = listOf(k).find((y) => y.id === id); if (x) return { k, x }; } return null; }
  function editField([name, label, type, opt], x) {
    const id = 'ae-' + name, v = x[name] === '—' ? '' : x[name] ?? '';
    if (type === 'c') return x[opt] ? `<label class="check"><input type="checkbox" name="${name}">${label}</label>` : '';
    const lab = `<label for="${id}">${label}</label>`;
    if (type === 'a') return `<div class="field">${lab}<textarea class="textarea" id="${id}" name="${name}" maxlength="${opt}" style="min-height:100px">${esc(v)}</textarea></div>`;
    if (type === 's') return `<div class="field">${lab}<select class="select" id="${id}" name="${name}">${opt.map((o) => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
    if (type === 'dt') return `<div class="field">${lab}<div class="row" style="gap:8px"><input class="input" type="date" id="${id}" name="${name}" value="${dayOf(v)}" required><input class="input" type="time" name="${name}-time" value="${clockOf(v)}" aria-label="Saat" required></div></div>`;
    return `<div class="field">${lab}<input class="input" id="${id}" name="${name}" ${type === 'n' ? `type="number" inputmode="numeric" min="1" max="${opt}" value="${v}"` : type === 'd' ? `type="date" value="${dayOf(v)}" required` : `maxlength="${opt}" value="${esc(v)}"`}></div>`;
  }
  // İçerik yetkisi paylaşımları, yapılacaklar yetkisi işleri kapsar; kalanı yalnızca site yöneticisinindir
  const mayTouch = (k) => K.siteAdmin() || (k === 'tasks' ? K.can('task') : k === 'pages' ? K.can('sponsor') : ['needs', 'listings', 'trainings', 'projects', 'magazines', 'ratings'].includes(k) && K.can('content'));
  A['adm-edit'] = (el) => {
    const hit = locate(el.dataset.id); if (!hit || !mayTouch(hit.k) || !EDIT[hit.k][1]) return;
    openModal({ title: EDIT[hit.k][0] + ' düzenle', form: 'adm-edit', formAttrs: `data-id="${esc(hit.x.id)}"`,
      body: `<div class="stack">${EDIT[hit.k][1].map((f) => editField(f, hit.x)).join('')}<p class="xs muted" style="margin:0">Site yönetimi adına düzenliyorsun. Sahibine bildirim gider ve denetim kaydına yazılır.</p></div>`,
      foot: '<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>' });
  };
  // Başkasının belgesi kişi sayfasıyla gelir; işlemden sonra o sayfa yeniden istenir
  const docsAgain = (k, x) => { if (k !== 'docs') return; state.docs = state.docs.filter((d) => d.id !== x.id || d.owner === state.me); delete UI.personAt[x.owner]; };
  F['adm-edit'] = (f) => {
    const hit = locate(f.dataset.id); if (!hit) return closeModal();
    const body = {};
    for (const [name, , type] of EDIT[hit.k][1]) {
      const i = f.elements[name]; if (!i) continue;
      if (type === 'c') body[name] = i.checked;
      else if (type === 'n') body[name] = Math.floor(+i.value || 0);
      else if (type === 'd' || type === 'dt') {
        const old = hit.x[name], time = type === 'dt' ? f.elements[name + '-time'].value : '23:59';
        if (!i.value || !time) return toast('Tarih seç.', 'info');
        // Değişmeyen tarih olduğu gibi gider: geçmişte kalan kaydın diğer alanları da düzenlenebilsin
        body[name] = i.value === dayOf(old) && (type === 'd' || time === clockOf(old)) ? old : new Date(`${i.value}T${time}`).getTime();
      } else body[name] = i.value.trim();
    }
    run('edit:' + hit.x.id, () => S.itemEdit(hit.x.id, body), { close: true, msg: 'Değişiklikler kaydedildi', done: () => docsAgain(hit.k, hit.x) });
  };
  A['adm-del'] = (el) => {
    const hit = locate(el.dataset.id); if (!hit || !mayTouch(hit.k)) return;
    const what = EDIT[hit.k][0], name = hit.x.title || hit.x.name || hit.x.subject || hit.x.target || '', r = parseHash();
    const to = hit.k === 'projects' && r.name === 'proje' ? '#/projeler' : hit.k === 'magazines' && r.name === 'edergi' ? '#/edergi' : '';
    const extra = { needs: 'Gönderisi ve gelen destek kayıtları da silinir. ', projects: 'Proje grubu sohbeti de silinir. ', pledges: hit.x.status === 'approved' ? 'Onaylanan miktar ihtiyacın çubuğundan düşülür. ' : '' }[hit.k] || '';
    ask(what + ' sil', `${name ? `<b>${esc(name)}</b> silinsin mi? ` : 'Bu kayıt silinsin mi? '}${extra}Bu işlem geri alınamaz.`, 'Sil', hit.x.id, { to, msg: 'Silindi', done: () => docsAgain(hit.k, hit.x) });
  };
  // Üyenin profilinde paylaştıkları (yönetici paneli › Üyeler › Bilgi)
  A['adm-profile'] = () => {
    const u = UI.adm.member; if (!u) return;
    openModal({ title: 'Profili düzenle', form: 'adm-profile', formAttrs: `data-id="${u.id}"`, body: `<div class="stack"><p class="small" style="margin:0"><b>${esc(u.name)}</b> · @${esc(u.username)}</p><div class="field"><label for="ap-bio">Hakkında yazısı</label><textarea class="textarea" id="ap-bio" name="bio" maxlength="160">${esc(u.bio || '')}</textarea></div>${u.photo ? '<label class="check"><input type="checkbox" name="noPhoto">Profil fotoğrafını kaldır</label>' : ''}${u.cover ? '<label class="check"><input type="checkbox" name="noCover">Kapak fotoğrafını kaldır</label>' : ''}<p class="xs muted" style="margin:0">Üyeye bildirim gider ve denetim kaydına yazılır.</p></div>`,
      foot: '<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">Kaydet</button>' });
  };
  F['adm-profile'] = (f) => {
    const x = f.elements, id = +f.dataset.id;
    run('profile:' + id, () => S.call('admin-profile', { user: id, bio: x.bio.value.trim(), noPhoto: !!(x.noPhoto && x.noPhoto.checked), noCover: !!(x.noCover && x.noCover.checked) }), { close: true, msg: 'Profil güncellendi', done: () => { delete UI.personAt['x' + id]; S.load(true); } });
  };

  /* ---------- site yöneticisi: yapılacaklar listesi ---------- */
  const TASK_PHOTOS = 6;
  let tk = null;   // açık pencere: { id, photos: [{ key, src }] ya da [{ blob, src }] }
  const taskPhotos = () => { const b = $('#tk-photos'); if (b) setHTML(b, tk.photos.map((p, i) => `<span class="task-photo"><img src="${esc(p.src)}" alt="Fotoğraf ${i + 1}"><button type="button" class="task-photo-x" data-action="task-photo-del" data-i="${i}" aria-label="${i + 1}. fotoğrafı kaldır">${icon('x', 'ico-sm')}</button></span>`).join('') + (tk.photos.length < TASK_PHOTOS ? `<label class="btn btn-sm">${icon('image', 'ico-sm')}Fotoğraf ekle<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" multiple data-change="task-photos"></label>` : '')); };
  function taskModal(x) {
    tk = { id: x ? x.id : '', photos: x ? x.photos.slice() : [] };
    openModal({ title: x ? 'İşi düzenle' : 'Yeni iş', form: 'task-save', body: `<div class="stack"><div class="field"><label for="tk-title">Yapılacak iş *</label><input class="input" id="tk-title" name="title" maxlength="120" required value="${esc(x ? x.title : '')}" autocomplete="off"></div><div class="field"><label for="tk-note">Not</label><textarea class="textarea" id="tk-note" name="note" maxlength="1000">${esc(x ? x.note : '')}</textarea></div><div class="field"><span class="label">Fotoğraflar <span class="muted">(en fazla ${TASK_PHOTOS})</span></span><div class="task-photos" id="tk-photos"></div></div></div>`,
      foot: `<button type="button" class="btn" data-action="close-modal">Vazgeç</button><button class="btn btn-primary">${x ? 'Kaydet' : 'Ekle'}</button>` });
    taskPhotos();
  }
  A['task-new'] = () => taskModal(null);
  A['task-edit'] = (el) => { const x = find('tasks', el.dataset.id); if (x) taskModal(x); };
  A['task-photo-del'] = (el) => { if (tk) { tk.photos.splice(+el.dataset.i, 1); taskPhotos(); } };
  A['task-photo'] = (el) => { const x = find('tasks', el.dataset.id); if (x) X.openLightbox(x.photos.map((p) => ({ src: p.src, alt: x.title, caption: x.title })), +el.dataset.i); };
  A['task-toggle'] = (el) => { const x = find('tasks', el.dataset.id); if (x) act(x.id, x.done ? 'open' : 'done', {}, { msg: x.done ? 'İş yeniden açıldı' : 'İş tamamlandı' }); };
  CH['task-photos'] = async (el) => {
    const files = [...(el.files || [])], cur = tk; el.value = ''; if (!cur) return;
    for (const file of files) {
      if (cur.photos.length >= TASK_PHOTOS) { toast(`En fazla ${TASK_PHOTOS} fotoğraf eklenebilir`, 'info'); break; }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast('Yalnızca JPG, PNG ya da WebP yüklenebilir', 'info'); continue; }
      if (file.size > 10 * 1024 * 1024) { toast('Görsel 10 MB sınırını aşıyor', 'info'); continue; }
      try { const blob = await S.cleanPhoto(file); cur.photos.push({ blob, src: URL.createObjectURL(blob) }); } catch (e) { toast('Görsel okunamadı', 'info'); }
    }
    if (tk === cur) taskPhotos();
  };
  F['task-save'] = (f) => {
    const title = f.elements.title.value.trim(), note = f.elements.note.value.trim(), cur = tk; if (!cur) return closeModal();
    if (title.length < 2) return toast('Yapılacak işi yaz.', 'info');
    run('task', async () => {
      // Yüklenen fotoğraf anahtarını saklar: kayıt başarısız olursa yeniden denemede ikinci kez yüklenmez
      for (const p of cur.photos) if (!p.key) { const u = await S.uploadPhoto(p.blob); if (!u.ok) return u; p.key = u.key; }
      return S.itemSave('task', { ...(cur.id ? { id: cur.id } : {}), title, note, photos: cur.photos.map((p) => p.key) });
    }, { close: true, msg: cur.id ? 'İş güncellendi' : 'İş eklendi' });
  };

  /* ---------- mesajlar ---------- */
  const openConv = () => { const f = $('form[data-form="chat"]'); return f ? state.conversations.find((c) => c.id === f.dataset.id) : null; };
  X.onPoll = (added, fresh) => {
    const r = parseHash();
    if (r.name === 'mesajlar') {
      const cur = openConv();
      added.forEach((x) => { if (x.conv === cur) X.appendMessage(cur, x.m); });
      if (cur && added.some((x) => x.conv === cur)) S.chatRead(cur);
      const ul = $('#chat-items'); if (ul) setHTML(ul, V.chatItems(cur ? cur.id : ''));
    } else if (r.name === 'bildirimler' && fresh) render({ keepScroll: true });
    X.renderShell(r);
  };
  A.dm = (el) => {
    const key = el.dataset.id, u = U(key); if (!u || key === state.me) return;
    let c = S.conv(key) || state.conversations.find((x) => x.draft && x.with === key);
    if (!c) { c = { id: 'y-' + key, draft: true, kind: 'user', with: key, title: u.name, subtitle: u.dept || 'Üye', online: false, unread: 0, messages: [] }; state.conversations.unshift(c); }
    closeModal(); location.hash = '#/mesajlar/' + c.id;
  };
  const sendMsg = async (conv, body) => {
    const d = await (conv.draft ? S.chatTo(conv.with, body) : S.chatSend(conv, body));
    if (!d.ok) { say(d); return false; }
    if (conv.draft) { state.conversations = state.conversations.filter((c) => c !== conv); location.hash = '#/mesajlar/' + d.convId; } else X.onPoll(d.added, false);
    return true;
  };
  F.chat = async (f) => {
    const conv = state.conversations.find((c) => c.id === f.dataset.id), text = f.text.value.trim();
    if (!conv || !text || running.has('chat')) return;
    running.add('chat'); f.text.value = '';
    if (!(await sendMsg(conv, { text })) && !f.text.value) f.text.value = text;     // gönderilemeyen metin kaybolmaz
    running.delete('chat');
  };
  CH['chat-file'] = async (el) => {
    const file = el.files && el.files[0], conv = state.conversations.find((c) => c.id === el.dataset.id); el.value = '';
    if (!file || !conv) return;
    const pdf = file.type === 'application/pdf';
    if (!pdf && !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) return toast('Fotoğraf ya da PDF gönderebilirsin.', 'info');
    if (file.size > (pdf ? X.DOC_MAX : 15 * 1024 * 1024)) return toast(pdf ? 'PDF 1,5 MB sınırını aşıyor' : 'Fotoğraf 15 MB sınırını aşıyor', 'info');
    toast('Dosya yükleniyor…', 'info');
    const u = pdf ? await S.uploadPhoto(new Blob([file], { type: file.type })) : await put(file);
    if (!u.ok) return say(u);
    sendMsg(conv, { text: '', key: u.key, name: X.safeName(file.name) });
  };
  A['chat-older'] = async (el) => {
    const c = state.conversations.find((x) => x.id === el.dataset.id), b = $('#chat-body'); if (!c || running.has('older')) return;
    running.add('older'); const h = b ? b.scrollHeight : 0; const d = await S.chatOlder(c); running.delete('older');
    if (!d.ok) return say(d);
    render({ keepScroll: true });
    const n = $('#chat-body'); if (n) n.scrollTop = n.scrollHeight - h;
  };
  A['mute-chat'] = (el) => { const c = state.conversations.find((x) => x.id === el.dataset.id); if (c && c.srv) run('mute', () => S.chatMute(c, !c.muted), { done: () => toast(c.muted ? 'Sohbet sessize alındı' : 'Sohbetin sesi açıldı') }); };
  const pickRow = (id) => { const u = U(id); return u && id !== state.me ? `<button type="button" class="list-item" style="width:100%;text-align:left" data-action="dm" data-id="${u.id}">${avatar({ ...u, kind: 'user' }, 'md')}<span class="grow"><b>${esc(u.name)}</b><span>@${esc(u.handle)}${u.dept ? ' · ' + esc(u.dept) : ''}</span></span>${icon('chevronRight')}</button>` : ''; };
  A['new-chat'] = () => {
    const ids = [...new Set(state.connections.friends.concat(state.connections.followers))].slice(0, 30);
    openModal({ title: 'Yeni sohbet', form: 'chat-find', body: `<div class="row" style="gap:8px"><label class="sr-only" for="cf-q">Kişi ara</label><input class="input grow" id="cf-q" name="q" type="search" maxlength="60" placeholder="Ad ya da kullanıcı adı" autocomplete="off"><button class="btn btn-primary">Ara</button></div><div class="list" id="cf-list">${ids.map(pickRow).join('') || '<div class="list-item muted">Yazmak istediğin kişiyi ara.</div>'}</div>` });
  };
  F['chat-find'] = async (f) => { const d = await S.people(f.q.value.trim(), 0); if (!d.ok) return say(d); const b = $('#cf-list'); if (b) setHTML(b, d.keys.map(pickRow).join('') || '<div class="list-item muted">Kimse bulunamadı.</div>'); };
})();
