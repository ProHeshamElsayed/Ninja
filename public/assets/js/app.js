/* ============================================================
   تطبيق العميل — NINJA Customer App
   ============================================================ */
(function () {
  'use strict';

  const q = (sel, root = document) => root.querySelector(sel);
  const qa = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = DLV.esc;
  const attr = DLV.attr;
  const G = {
    me: null,
    meta: null,
    services: [],
    vehicles: [],
    dashboard: null,
    detail: null,
    map: null,
    markers: {},
    chatOrderId: null,
    notifTimer: null,
    wiz: null,
    wizMap: null,
    wizMarkers: {},
    wizLine: null,
    wizPick: 'from',
    wizSearch: { from: [], to: [] },
    quoteToken: 0,
    deferredPrompt: null
  };

  function loader() {
    return '<div class="text-center py-5"><span class="spinner-ring dark"></span><div class="mt-3 text-muted-2 fs-13">جارٍ التحميل…</div></div>';
  }

  function setHeader(title, sub) {
    const t = q('#pageTitle');
    const s = q('#pageSub');
    if (t) t.textContent = title;
    if (s) s.textContent = sub || '';
  }

  function parseHash() {
    const raw = (location.hash || '#/home').replace(/^#\/?/, '');
    const [path, qs] = raw.split('?');
    return {
      parts: path.split('/').filter(Boolean).map(decodeURIComponent),
      query: new URLSearchParams(qs || '')
    };
  }

  function setActiveNav(route) {
    const base = route === 'order' ? 'orders' : route;
    qa('[data-nav]').forEach((a) => {
      const val = String(a.dataset.nav || '').replace(/^#\/?/, '').split('/')[0];
      a.classList.toggle('active', val === base);
    });
  }

  function updateBadges(count) {
    const n = Number(count) || 0;
    qa('[data-notif-badge], [data-notif-count]').forEach((el) => {
      el.textContent = n > 99 ? '99+' : String(n);
      el.hidden = n <= 0;
      el.classList.toggle('d-none', n <= 0);
    });
  }

  function firstMoney(v) {
    return `${DLV.money(v)} <small>${esc(DLV.settings.currency || 'ج.م')}</small>`;
  }

  /* ============================================================
     Boot & shell
     ============================================================ */
  async function boot() {
    DLV.initTheme();
    DLV.initInteractions();
    DLV.registerSW();

    try {
      const session = await DLV.guard('customer');
      if (!session) return;
      G.me = session.user;
      G.meta = await DLV.loadMeta();
      G.services = (G.meta.services || []).filter((s) => s.active);
      G.vehicles = G.meta.vehicles || [];

      DLV.initTheme();
      applyShell();

      DLV.initShell();
      bindGlobal();
      bindSocket();

      window.addEventListener('hashchange', onRoute);
      onRoute();
      DLV.showQuran(G.meta.settings);
      setTimeout(() => DLV.showPopups(G.meta.popups, 'customer'), 1300);      DLV.checkVersion();
      pollNotifications();
      G.notifTimer = setInterval(pollNotifications, 60000);
    } catch (err) {
      setHeader('تعذر التحميل', 'حاول تحديث الصفحة');
      const v = q('#view');
      if (v) v.innerHTML = errorBlock(err);
    }
  }

  function applyShell() {
    const name = G.me?.name || 'عميل';
    const initials = DLV.initials(name);
    qa('[data-site-name]').forEach((el) => (el.textContent = DLV.settings.site_name || 'نينجا'));
    qa('[data-user-name]').forEach((el) => (el.textContent = name));
    qa('[data-top-name]').forEach((el) => (el.textContent = name));
    qa('[data-user-avatar], [data-top-avatar]').forEach((el) => {
      el.classList.add('avatar');
      el.textContent = initials;
    });
  }

  function bindGlobal() {
    document.addEventListener('click', async (e) => {
      if (e.target.closest('[data-logout]')) {
        e.preventDefault();
        const ok = await DLV.confirm({
          title: 'تسجيل الخروج',
          text: 'هل تريد الخروج من حسابك؟',
          okText: 'خروج',
          danger: true,
          icon: 'box-arrow-right'
        });
        if (ok) DLV.logout();
        return;
      }
      if (e.target.closest('[data-install]')) {
        e.preventDefault();
        if (G.deferredPrompt) {
          G.deferredPrompt.prompt();
          const choice = await G.deferredPrompt.userChoice;
          if (choice.outcome === 'accepted') DLV.toast('أهلًا بك في التطبيق 🎉', 'success');
          G.deferredPrompt = null;
        } else {
          DLV.toast('افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».', 'info', 7000);
        }
      }
    });
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      G.deferredPrompt = e;
    });
    document.addEventListener('dlv:notification', () => pollNotifications());
  }

  function bindSocket() {
    const socket = DLV.connect();
    if (!socket) return;
    socket.on('order:updated', (payload) => {
      const id = Number(payload?.id || payload?.order?.id);
      if (!id) return;
      if (G.detail && Number(G.detail.order.id) === id) {
        reloadDetail(id, true);
      } else if (payload?.status) {
        DLV.toast('تحديث على أحد طلباتك — افتح «طلباتي» للمتابعة.', 'info');
      }
    });
    socket.on('captain:location', (payload) => {
      if (!G.detail || !payload) return;
      if (Number(payload.order_id) !== Number(G.detail.order.id)) return;
      moveCaptainMarker(payload.lat, payload.lng);
    });
    socket.on('chat:message', (msg) => {
      if (!msg) return;
      if (G.chatOrderId && Number(msg.order_id) === Number(G.chatOrderId)) {
        appendChatMessage({ ...msg, mine: Number(msg.sender_id) === Number(G.me.id) });
      } else if (Number(msg.sender_id) !== Number(G.me.id)) {
        DLV.toast(`رسالة جديدة من ${msg.sender_name || 'الكابتن'} 💬`, 'info');
      }
    });
  }

  async function pollNotifications() {
    try {
      const data = await DLV.get('/api/customer/notifications?limit=1');
      updateBadges(data.unread);
    } catch (e) { /* ignore */ }
  }

  /* ============================================================
     Router
     ============================================================ */
  function onRoute() {
    const { parts, query } = parseHash();
    const route = parts[0] || 'home';
    G.chatOrderId = null;
    G.detail = null;
    setActiveNav(route);
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    const v = q('#view');
    if (v) v.innerHTML = loader();

    let run;
    if (route === 'home') run = renderHome;
    else if (route === 'new') run = () => renderNew(query);
    else if (route === 'orders') run = renderOrders;
    else if (route === 'order') run = () => renderOrder(Number(parts[1]));
    else if (route === 'captains') run = renderCaptains;
    else if (route === 'notifications') run = renderNotifications;
    else if (route === 'profile') run = renderProfile;
    else run = async () => {
      setHeader('غير موجود', 'الصفحة غير موجودة');
      v.innerHTML = DLV.empty('الصفحة غير موجودة', 'اختر صفحة من القائمة.', 'compass');
    };

    Promise.resolve()
      .then(run)
      .catch((err) => {
        if (err && err.status === 401) return;
        setHeader('حدث خطأ', 'حاول مرة أخرى');
        v.innerHTML = errorBlock(err);
      });
  }

  function errorBlock(err) {
    return `<div class="card-soft p-4 text-center">
      <div class="empty-ico mb-3" style="background:color-mix(in srgb,var(--danger) 12%,transparent);color:var(--danger)"><i class="bi bi-wifi-off"></i></div>
      <h5>تعذر تحميل البيانات</h5>
      <p class="mb-3">${esc(err?.message || 'حدث خطأ غير متوقع')}</p>
      <button class="btn btn-brand" onclick="location.reload()"><i class="bi bi-arrow-clockwise me-1"></i> إعادة المحاولة</button>
    </div>`;
  }

  /* ============================================================
     Home
     ============================================================ */
  async function renderHome() {
    setHeader('الرئيسية', `أهلًا ${String(G.me.name || '').split(' ')[0]} 👋`);
    const data = await DLV.get('/api/customer/dashboard');
    G.dashboard = data;
    updateBadges(data.stats?.notifications_unread);
    qa('[data-online-captains]').forEach((el) => (el.textContent = Number(data.stats?.online_captains) || 0));

    const active = data.active_order;
    const stats = data.stats || {};
    const recent = data.recent_orders || [];

    q('#view').innerHTML = `
      <div class="page-enter">
        ${active ? activeOrderHero(active) : newOrderHero(data)}
        <div class="row g-3 mb-4">
          ${statCard('receipt', 'إجمالي الطلبات', stats.total || 0, 'طلب من إنشاء الحساب')}
          ${statCard('bag-check', 'طلبات نشطة', stats.active || 0, 'قيد التنفيذ حاليًا', 'accent')}
          ${statCard('cash-coin', 'إجمالي المصروف', null, 'على الطلبات المكتملة', 'info', stats.spent)}
        </div>

        <div class="d-flex align-items-center justify-content-between mb-2">
          <div><h5 class="section-title-sm mb-0">اطلب بسرعة</h5><small class="text-muted-2 fs-13">اختار نوع الخدمة وابدأ</small></div>
          <a href="#/new" class="btn btn-ghost btn-sm">كل الخدمات <i class="bi bi-arrow-left"></i></a>
        </div>
        ${servicesStrip()}
        ${bannersBlock()}

        <div class="row g-3 mt-1">
          <div class="col-lg-7">
            <div class="d-flex align-items-center justify-content-between mb-2">
              <h5 class="section-title-sm mb-0">آخر الطلبات</h5>
              <a href="#/orders" class="btn btn-ghost btn-sm">عرض الكل</a>
            </div>
            <div data-home-recent>
              ${recent.length ? recent.map((o) => orderCard(o)).join('') : DLV.empty('لا توجد طلبات بعد', 'ابدأ أول طلب دلوقتي واستمتع بالتوصيل السريع.', 'receipt')}
            </div>
          </div>
          <div class="col-lg-5">
            <div class="card-soft p-3 mb-3">
              <div class="d-flex align-items-center gap-3">
                <div class="stat-card p-0 mb-0 border-0 bg-transparent" style="width:48px;height:48px"><div class="ico mb-0"><i class="bi bi-headset"></i></div></div>
                <div class="flex-grow-1">
                  <h6 class="mb-0">محتاج مساعدة؟</h6>
                  <small class="text-muted-2 fs-13">فريق الدعم متاح 24 ساعة</small>
                </div>
              </div>
              <a class="btn btn-brand w-100 mt-3" href="tel:${attr(DLV.settings.support_phone || '')}"><i class="bi bi-telephone-fill me-1"></i> اتصل بالدعم</a>
            </div>
            <div class="card-soft p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <h6 class="mb-0"><i class="bi bi-people-fill text-brand me-1"></i> كباتن متاحين الآن</h6>
                <span class="chip success"><span class="dot"></span> ${Number(stats.online_captains) || 0}</span>
              </div>
              <p class="fs-13 mb-3">فريقنا منتشر في ${esc(DLV.settings.default_city || 'برمبال القديمة والرياض')} وجاهز لخدمتك.</p>
              <a class="btn btn-ghost w-100" href="#/captains">شوف الكباتن على الخريطة <i class="bi bi-arrow-left"></i></a>
            </div>
          </div>
        </div>
      </div>`;
    qa('.reveal').forEach((el) => el.classList.add('in'));
  }

  function statCard(icon, label, value, sub, tone, money) {
    return `<div class="col-md-4">
      <div class="stat-card h-100">
        <div class="d-flex align-items-start justify-content-between">
          <div class="ico ${tone || ''}"><i class="bi bi-${icon}"></i></div>
        </div>
        <div class="value">${money !== undefined ? DLV.cash(money) : Number(value || 0).toLocaleString('en-US')}</div>
        <div class="label">${esc(label)}</div>
        ${sub ? `<div class="trend text-muted-2 mt-1"><i class="bi bi-graph-up-arrow me-1"></i>${esc(sub)}</div>` : ''}
      </div>
    </div>`;
  }

  function newOrderHero(data) {
    const online = Number(data.stats?.online_captains) || 0;
    return `<div class="card-soft p-3 p-md-4 mb-4" style="background:
        radial-gradient(ellipse 70% 80% at 85% 10%, rgba(47,195,162,.28), transparent 65%),
        radial-gradient(ellipse 60% 70% at 5% 95%, rgba(245,165,36,.16), transparent 65%),
        linear-gradient(135deg,#0a5c4c,#07231e); color:#fff; border:0; position:relative; overflow:hidden">
      <div class="row align-items-center g-3">
        <div class="col-md-7">
          <span class="chip" style="background:rgba(255,255,255,.12);color:#fff"><span class="dot" style="background:#2fc3a2"></span> ${online} كابتن متاح الآن</span>
          <h2 class="text-white mt-3 mb-2" style="font-size:clamp(1.5rem,3vw,2.1rem)">اطلب توصيلك في دقيقة</h2>
          <p class="mb-3" style="color:rgba(255,255,255,.72)">أفراد، طلبات، وشحنات صغيرة — موتوسيكل سريع وآمن مع تتبع لحظي على الخريطة.</p>
          <div class="d-flex flex-wrap gap-2">
            <a href="#/new" class="btn btn-accent rounded-pill px-4"><i class="bi bi-plus-circle me-1"></i> طلب جديد</a>
            <a href="#/orders" class="btn btn-ghost rounded-pill px-4" style="color:#fff;border-color:rgba(255,255,255,.25)">طلباتي</a>
          </div>
        </div>
        <div class="col-md-5 text-center">
          <img src="/assets/img/hero.svg" alt="" style="max-height:190px" class="anim-float-1">
        </div>
      </div>
    </div>`;
  }

  function activeOrderHero(o) {
    const isPending = o.status === 'pending';
    return `<div class="availability-hero mb-4">
      <div class="d-flex align-items-start justify-content-between gap-2 flex-wrap">
        <div>
          <div class="d-flex align-items-center gap-2 mb-2">
            <span class="avail-pill on"><span class="live-dot"></span> ${isPending ? 'جاري البحث عن كابتن' : 'رحلة نشطة'}</span>
            ${DLV.statusPill(o.status)}
            <span class="badge-soft" style="background:rgba(255,255,255,.12);color:#fff">#${esc(o.code)}</span>
          </div>
          <h2 class="mb-1">${esc(isPending ? 'طلبك في انتظار كابتن' : o.status_label)}</h2>
          <p class="mb-3">${esc(o.service_name)} • ${esc(o.vehicle_name)} • ${esc(DLV.settings.default_city || '')}</p>
        </div>
        <div class="text-end">
          <div class="tiny" style="color:rgba(255,255,255,.55)">قيمة الطلب</div>
          <div class="fw-black" style="font-size:1.6rem">${DLV.cash(o.price)}</div>
        </div>
      </div>
      <div class="order-route-big mb-3" style="position:relative;z-index:2">
        <div class="dots"><span class="d1"></span><span class="ln"></span><span class="d2"></span></div>
        <div class="txt flex-grow-1" style="color:#fff">
          <div style="color:#fff">${esc(o.from_address)}</div>
          <div style="color:rgba(255,255,255,.78);margin-top:.8rem">${esc(o.to_address)}</div>
        </div>
      </div>
      <div class="d-flex flex-wrap gap-2" style="position:relative;z-index:2">
        <a href="#/order/${o.id}" class="btn btn-accent rounded-pill px-4"><i class="bi bi-geo-alt-fill me-1"></i> تتبع الطلب</a>
        ${o.captain?.phone ? `<a href="tel:${attr(o.captain.phone)}" class="btn btn-ghost rounded-pill" style="color:#fff;border-color:rgba(255,255,255,.3)"><i class="bi bi-telephone me-1"></i> اتصل بالكابتن</a>` : ''}
      </div>
    </div>`;
  }

  function servicesStrip() {
    return `<div class="scroll-x mb-2">
      ${G.services.map((s) => `<a href="#/new?service=${encodeURIComponent(s.key)}" class="home-service">
        <img src="${DLV.serviceImg(s.key)}" alt="">
        <span>${esc(s.name)}</span>
      </a>`).join('')}
    </div>`;
  }

  function bannersBlock() {
    const banners = (G.meta?.banners || []).filter((b) => b.placement === 'app');
    if (!banners.length) return '';
    return `<div class="banner-track mb-2 mt-3">
      ${banners.map((b) => `<div class="banner-slide" style="min-height:180px">
        ${b.image ? `<img class="banner-bg" src="${attr(b.image)}" alt="">` : ''}
        <div class="banner-body p-4">
          <span class="chip" style="background:rgba(255,255,255,.16);color:#fff"><i class="bi bi-stars"></i> عرض</span>
          <h3 class="mt-2 mb-1" style="font-size:1.3rem">${esc(b.title)}</h3>
          <p class="mb-2 fs-13">${esc(b.subtitle || '')}</p>
          ${b.link ? `<a href="${attr(b.link)}" class="btn btn-accent btn-sm rounded-pill">${esc(b.cta || 'اعرف المزيد')}</a>` : ''}
        </div>
      </div>`).join('')}
    </div>`;
  }

  /* ============================================================
     Order card
     ============================================================ */
  function orderCard(o) {
    return `<a href="#/order/${o.id}" class="order-card d-block text-reset mb-2 page-enter">
      <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
        <div class="min-w-0">
          <div class="order-code">#${esc(o.code)} • ${esc(DLV.timeAgo(o.created_at))}</div>
          <div class="fs-13 text-muted-2 line-clamp-1"><i class="bi bi-bag me-1"></i>${esc(o.service_name)} • ${esc(o.vehicle_name)}</div>
        </div>
        <div class="text-end flex-shrink-0">
          ${DLV.statusPill(o.status)}
          <div class="price mt-1">${DLV.money(o.price)} <small class="tiny text-muted-2">${esc(DLV.settings.currency || 'ج.م')}</small></div>
        </div>
      </div>
      <div class="route-line">
        <div class="route-dots"><span></span><span></span></div>
        <div class="route-text">
          <div><i class="bi bi-circle-fill tiny text-brand me-1"></i> ${esc(o.from_address)}</div>
          <div><i class="bi bi-geo-alt-fill tiny me-1" style="color:var(--accent)"></i> ${esc(o.to_address)}</div>
        </div>
      </div>
      <div class="d-flex justify-content-between align-items-center mt-2 pt-2" style="border-top:1px dashed var(--line)">
        <span class="fs-13 text-muted-2"><i class="bi bi-signpost-2 me-1"></i>${DLV.num(o.distance_km).toFixed(1)} كم • ${DLV.num(o.duration_min)} دقيقة</span>
        <span class="fs-13 text-brand fw-bold">التفاصيل <i class="bi bi-arrow-left"></i></span>
      </div>
    </a>`;
  }

  /* ============================================================
     New order wizard
     ============================================================ */
  function freshWizard(serviceKey) {
    const methods = G.meta.payment_methods || [];
    const firstService = G.services.some((s) => s.key === serviceKey) ? serviceKey : G.services[0]?.key || 'people';
    return {
      step: 1,
      service_key: firstService,
      vehicle_key: G.vehicles.find((v) => v.active)?.key || 'motorcycle',
      from: { address: '', lat: null, lng: null, phone: G.me.phone || '', notes: '' },
      to: { address: '', lat: null, lng: null, phone: G.me.phone || '', notes: '' },
      payment: methods.find((m) => m.key === 'cash')?.key || methods[0]?.key || 'cash',
      details: '',
      package_desc: '',
      package_weight: '',
      payment_ref: '',
      quote: null,
      quoteLoading: false,
      quoteError: '',
      terms: false,
      submitting: false
    };
  }

  function renderNew(query) {
    setHeader('طلب جديد', 'حدد الخدمة والمسار وسيب الباقي علينا');
    G.wiz = freshWizard(query.get('service') || '');
    G.wizMap = null;
    G.wizMarkers = {};
    G.wizLine = null;
    G.wizPick = 'from';

    q('#view').innerHTML = `
      <div class="page-enter">
        ${G.dashboard?.active_order ? `<div class="alert d-flex align-items-center gap-2 mb-3" style="background:var(--accent-light);color:var(--accent-dark);border:0">
          <i class="bi bi-info-circle-fill"></i>
          <div class="fs-13 flex-grow-1">لديك طلب نشط بالفعل. يمكنك إنشاء طلب جديد لكن الأفضل متابعة طلبك الحالي.</div>
          <a class="btn btn-sm btn-ghost" href="#/order/${G.dashboard.active_order.id}">متابعة</a>
        </div>` : ''}
        <div class="row g-3">
          <div class="col-lg-8">
            <div class="card-soft p-3 p-md-4">
              <div class="wizard-steps" data-wizard-steps>
                ${['الخدمة', 'المواقع', 'التفاصيل والدفع', 'تأكيد'].map((label, i) => `<div class="w-step ${i === 0 ? 'active' : ''}" data-wstep-ind="${i + 1}"><span class="n">${i + 1}</span><span class="lbl">${label}</span></div>`).join('')}
              </div>

              <section data-wstep="1">
                <h5 class="mb-1">اختار نوع الخدمة</h5>
                <p class="fs-13 mb-3">إيه اللي محتاج توصّله؟</p>
                <div class="row g-2 mb-4" data-service-grid>
                  ${G.services.map((s) => `<div class="col-md-4">
                    <div class="choice-card h-100 ${s.key === G.wiz.service_key ? 'selected' : ''}" data-service="${attr(s.key)}">
                      <div class="choice-icon"><img src="${DLV.serviceImg(s.key)}" alt=""></div>
                      <h6>${esc(s.name)}</h6>
                      <p>${esc(s.description || '')}</p>
                      <div class="fs-13 text-brand fw-bold mt-2">من ${DLV.cash(s.min_fare)}</div>
                    </div>
                  </div>`).join('')}
                </div>
                <h5 class="mb-1">نوع المركبة</h5>
                <p class="fs-13 mb-3">متاح حاليًا موتوسيكل — والباقي قريبًا.</p>
                <div class="row g-2" data-vehicle-grid>
                  ${G.vehicles.map((v) => `<div class="col-sm-6">
                    <div class="choice-card h-100 d-flex align-items-center gap-2 ${v.active ? '' : 'disabled'} ${v.key === G.wiz.vehicle_key ? 'selected' : ''}" data-vehicle="${attr(v.key)}" ${v.active ? '' : 'aria-disabled="true"'}>
                      <div class="choice-icon mb-0" style="width:56px;height:56px"><img src="${DLV.vehicleImg(v.key)}" alt=""></div>
                      <div><h6 class="mb-0">${esc(v.name)}</h6><p>${esc(v.capacity || v.description || '')}</p></div>
                      ${v.active ? '<i class="bi bi-check-circle-fill ms-auto text-brand"></i>' : '<span class="badge-soft warning ms-auto">قريبًا</span>'}
                    </div>
                  </div>`).join('')}
                </div>
              </section>

              <section data-wstep="2" class="d-none">
                <div class="d-flex align-items-center justify-content-between mb-2 flex-wrap gap-2">
                  <div><h5 class="mb-0">حدد المسار</h5><p class="fs-13 mb-0">اكتب العنوان أو دوس على الخريطة.</p></div>
                  <div class="pill-tabs" data-pick-tabs>
                    <button type="button" class="active" data-pick="from"><i class="bi bi-shop me-1"></i> الاستلام</button>
                    <button type="button" data-pick="to"><i class="bi bi-flag me-1"></i> التسليم</button>
                  </div>
                </div>
                <div class="row g-2 mb-2">
                  ${wizPlaceField('from', 'مكان الاستلام', 'مثال: شارع بورسعيد، برمبال القديمة')}
                  ${wizPlaceField('to', 'مكان التسليم', 'مثال: شارع الجمهورية، الرياض')}
                </div>
                <div class="position-relative mb-2">
                  <div class="map-picker" id="wizMap"></div>
                  <div class="pick-mode"><i class="bi bi-crosshair me-1"></i> حدد <b data-pick-label>الاستلام</b> بالضغط على الخريطة</div>
                </div>
                <div class="map-actions mb-2">
                  <button type="button" class="btn btn-ghost btn-sm" data-geo-me="from"><i class="bi bi-crosshair me-1"></i> موقعي الحالي للاستلام</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-geo-me="to"><i class="bi bi-crosshair me-1"></i> موقعي الحالي للتسليم</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-fill-address><i class="bi bi-geo me-1"></i> عنوان من الخريطة</button>
                </div>
                <div class="row g-2">
                  <div class="col-md-6"><label class="form-label fs-13">رقم هاتف المستلم</label><input class="form-control" id="w-to-phone" value="${attr(G.wiz.to.phone)}" placeholder="01xxxxxxxxx"></div>
                  <div class="col-md-6"><label class="form-label fs-13">ملاحظات للكابتن (اختياري)</label><input class="form-control" id="w-to-notes" placeholder="علامة مميزة، دور، رقم شقة…"></div>
                </div>
              </section>

              <section data-wstep="3" class="d-none">
                <h5 class="mb-1">تفاصيل الطلب</h5>
                <p class="fs-13 mb-3">ساعد الكابتن يوصل بسرعة ودقة.</p>
                <label class="form-label fs-13">تفاصيل إضافية</label>
                <textarea class="form-control mb-3" id="w-details" rows="3" maxlength="2000" placeholder="اكتب وصف الطلب أو أي تعليمات مهمة…">${esc(G.wiz.details)}</textarea>
                <div class="${G.wiz.service_key === 'parcel' ? '' : 'd-none'}" data-package-fields>
                  <div class="row g-2 mb-3">
                    <div class="col-md-7"><label class="form-label fs-13">وصف الشحنة</label><input class="form-control" id="w-package-desc" value="${attr(G.wiz.package_desc)}" placeholder="مثال: كرتونة مستلزمات"></div>
                    <div class="col-md-5"><label class="form-label fs-13">الوزن التقريبي</label><input class="form-control" id="w-package-weight" value="${attr(G.wiz.package_weight)}" placeholder="مثال: 3 كجم"></div>
                  </div>
                </div>

                <h5 class="mb-1 mt-4">طريقة الدفع</h5>
                <p class="fs-13 mb-3">اختار الطريقة المناسبة — بدون محفظة داخلية.</p>
                <div class="row g-2" data-pay-grid>${DLV.paymentCards(G.wiz.payment)}</div>
                <div id="wizPayDetails">${DLV.paymentDetails(G.wiz.payment)}</div>
                <div class="${G.wiz.payment === 'cash' ? 'd-none' : ''}" id="wizRefWrap">
                  <label class="form-label fs-13 mt-2">رقم العملية / مرجع التحويل</label>
                  <input class="form-control" id="w-payment-ref" value="${attr(G.wiz.payment_ref)}" placeholder="اكتب رقم العملية بعد التحويل (اختياري الآن)">
                  <div class="help-text mt-1"><i class="bi bi-info-circle"></i> يمكنك رفع إثبات التحويل من صفحة الطلب بعد إنشائه.</div>
                </div>
              </section>

              <section data-wstep="4" class="d-none">
                <h5 class="mb-1">راجع طلبك</h5>
                <p class="fs-13 mb-3">كل حاجة تمام؟ اضغط تأكيد الطلب.</p>
                <div data-wiz-review></div>
                <label class="d-flex align-items-start gap-2 mt-3 fs-13">
                  <input type="checkbox" class="form-check-input mt-1" id="w-terms">
                  <span>أوافق على <a href="/#terms" target="_blank">الشروط والأحكام</a> وسياسة الاستخدام، وأتحمل صحة بيانات الطلب.</span>
                </label>
              </section>

              <div class="d-flex align-items-center justify-content-between gap-2 mt-4 pt-3" style="border-top:1px solid var(--line)">
                <button type="button" class="btn btn-ghost" data-wiz-prev><i class="bi bi-arrow-right me-1"></i> السابق</button>
                <div class="d-flex gap-2">
                  <button type="button" class="btn btn-brand" data-wiz-next>التالي <i class="bi bi-arrow-left ms-1"></i></button>
                  <button type="button" class="btn btn-accent d-none" data-wiz-submit><i class="bi bi-check2-circle me-1"></i> تأكيد الطلب</button>
                </div>
              </div>
            </div>
          </div>
          <div class="col-lg-4">
            <div class="price-summary sticky-top" style="top:90px" id="wizSummary">${quoteBox()}</div>
            <div class="card-soft p-3 mt-3">
              <h6 class="mb-2"><i class="bi bi-shield-check text-brand me-1"></i> ليه نينجا؟</h6>
              <ul class="list-clean fs-13 d-grid gap-2">
                <li><i class="bi bi-check2 text-brand me-1"></i> تتبع لحظي على الخريطة</li>
                <li><i class="bi bi-check2 text-brand me-1"></i> كباتن موثّقين ومقيّمين</li>
                <li><i class="bi bi-check2 text-brand me-1"></i> شات مباشر مع الكابتن</li>
                <li><i class="bi bi-check2 text-brand me-1"></i> دفع كاش أو تحويل</li>
              </ul>
            </div>
          </div>
        </div>
      </div>`;

    bindWizard();
    showWizardStep(1);
  }

  function wizPlaceField(kind, title, placeholder) {
    const v = G.wiz[kind];
    return `<div class="col-md-6">
      <div class="card-soft p-3 h-100">
        <div class="d-flex align-items-center gap-2 mb-2">
          <span class="chip ${kind === 'from' ? 'brand' : 'accent'} py-1"><i class="bi bi-${kind === 'from' ? 'shop' : 'flag-fill'}"></i></span>
          <strong class="fs-13">${esc(title)}</strong>
          <button type="button" class="btn btn-ghost btn-sm ms-auto py-0 px-2" data-pick="${kind}" title="اختيار من الخريطة"><i class="bi bi-pin-map"></i></button>
        </div>
        <div class="location-search">
          <input class="form-control form-control-sm" id="w-${kind}-search" placeholder="${attr(placeholder)}" autocomplete="off">
          <div class="map-search-results d-none" data-results="${kind}"></div>
        </div>
        <textarea class="form-control form-control-sm mt-2" id="w-${kind}-address" rows="2" placeholder="العنوان بالتفصيل">${esc(v.address)}</textarea>
        <div class="d-flex align-items-center gap-2 mt-2">
          <span class="tiny text-muted-2" data-coord="${kind}">${v.lat ? `📍 ${Number(v.lat).toFixed(4)}, ${Number(v.lng).toFixed(4)}` : 'لم يتم تحديد الموقع على الخريطة'}</span>
          <button type="button" class="btn btn-ghost btn-sm ms-auto py-0 px-2" data-clear-point="${kind}" title="مسح"><i class="bi bi-x-lg"></i></button>
        </div>
      </div>
    </div>`;
  }

  function quoteBox() {
    const w = G.wiz;
    if (!w) return '';
    if (w.quoteLoading) {
      return `<h6 class="mb-3">ملخص السعر</h6><div class="text-center py-3"><span class="spinner-ring dark"></span><div class="fs-13 text-muted-2 mt-2">جارٍ حساب السعر…</div></div>`;
    }
    if (w.quoteError) {
      return `<h6 class="mb-2">ملخص السعر</h6><div class="alert mb-0 fs-13" style="background:color-mix(in srgb,var(--danger) 10%,transparent);color:var(--danger);border:0">${esc(w.quoteError)}</div>`;
    }
    if (!w.quote) {
      return `<h6 class="mb-2">ملخص السعر</h6>
        <p class="fs-13 mb-2 text-muted-2">حدد مكان الاستلام والتسليم على الخريطة لعرض السعر والمسافة.</p>
        <div class="divider-dashed my-2"></div>
        <ul class="list-clean fs-13 d-grid gap-2 mt-2">
          <li><i class="bi bi-check2-circle text-brand me-1"></i> سعر واضح قبل التأكيد</li>
          <li><i class="bi bi-check2-circle text-brand me-1"></i> لا توجد رسوم خفية</li>
          <li><i class="bi bi-check2-circle text-brand me-1"></i> الدفع كاش أو تحويل</li>
        </ul>`;
    }
    const quote = w.quote;
    return `<h6 class="mb-3">ملخص السعر</h6>
      <div class="row-line"><span>الخدمة</span><span>${esc(quote.service?.name || '')}</span></div>
      <div class="row-line"><span>المسافة</span><span>${DLV.num(quote.distance_km).toFixed(1)} كم</span></div>
      <div class="row-line"><span>الزمن المتوقع</span><span>${DLV.num(quote.duration_min)} دقيقة</span></div>
      <div class="row-line"><span>المركبة</span><span>${esc(quote.vehicle?.name || '')}</span></div>
      ${quote.outside ? `<div class="alert mt-2 mb-0 py-2 px-3 fs-13" style="background:var(--accent-light);color:var(--accent-dark);border:0"><i class="bi bi-exclamation-triangle me-1"></i> الوجهة خارج نطاق الخدمة — سعر خارج البلد مطبق.</div>` : ''}
      <div class="row-line total"><span>الإجمالي</span><b>${DLV.cash(quote.price)}</b></div>
      <div class="fs-13 text-muted-2 mt-2"><i class="bi bi-info-circle me-1"></i> السعر النهائي يشمل أجرة التوصيل. الدفع عند الاستلام أو بالتحويل.</div>`;
  }

  function updateQuoteUI() {
    const box = q('#wizSummary');
    if (box) box.innerHTML = quoteBox();
  }

  function bindWizard() {
    const root = q('#view');
    const w = G.wiz;

    root.addEventListener('click', async (e) => {
      const svc = e.target.closest('[data-service]');
      if (svc) {
        G.wiz.service_key = svc.dataset.service;
        qa('[data-service]', root).forEach((el) => el.classList.toggle('selected', el === svc));
        const pkg = q('[data-package-fields]', root);
        if (pkg) pkg.classList.toggle('d-none', G.wiz.service_key !== 'parcel');
        return;
      }
      const veh = e.target.closest('[data-vehicle]');
      if (veh) {
        if (veh.classList.contains('disabled')) return;
        G.wiz.vehicle_key = veh.dataset.vehicle;
        qa('[data-vehicle]', root).forEach((el) => el.classList.toggle('selected', el === veh));
        G.wiz.quote = null;
        updateQuoteUI();
        return;
      }
      const pick = e.target.closest('[data-pick]');
      if (pick) {
        setWizPick(pick.dataset.pick);
        return;
      }
      const geo = e.target.closest('[data-geo-me]');
      if (geo) {
        locateMe(geo.dataset.geoMe);
        return;
      }
      const fill = e.target.closest('[data-fill-address]');
      if (fill) {
        fillFromMap();
        return;
      }
      const clear = e.target.closest('[data-clear-point]');
      if (clear) {
        clearPoint(clear.dataset.clearPoint);
        return;
      }
      const geoRow = e.target.closest('[data-geo-index]');
      if (geoRow) {
        const kind = geoRow.dataset.geoKind;
        const idx = Number(geoRow.dataset.geoIndex);
        const row = G.wizSearch[kind]?.[idx];
        if (row) {
          setPoint(kind, row.lat, row.lng, row.label);
          hideResults(kind);
        }
        return;
      }
      const pay = e.target.closest('[data-pay]');
      if (pay) {
        G.wiz.payment = pay.dataset.pay;
        qa('.pay-card', root).forEach((el) => el.classList.toggle('selected', el === pay));
        qa('input[name="payment_method"]', root).forEach((inp) => (inp.checked = inp.value === G.wiz.payment));
        const details = q('#wizPayDetails');
        if (details) details.innerHTML = DLV.paymentDetails(G.wiz.payment);
        q('#wizRefWrap')?.classList.toggle('d-none', G.wiz.payment === 'cash');
        return;
      }
      if (e.target.closest('[data-wiz-next]')) {
        nextStep();
        return;
      }
      if (e.target.closest('[data-wiz-prev]')) {
        showWizardStep(G.wiz.step - 1);
        return;
      }
      if (e.target.closest('[data-wiz-submit]')) {
        submitOrder();
        return;
      }
      if (e.target.closest('[data-pick-tabs] button')) {
        return;
      }
    });

    root.addEventListener('input', (e) => {
      const id = e.target.id || '';
      if (id === 'w-from-address' || id === 'w-to-address') {
        const kind = id.includes('from') ? 'from' : 'to';
        G.wiz[kind].address = e.target.value;
        G.wiz.quote = null;
        return;
      }
      if (id === 'w-from-search' || id === 'w-to-search') {
        const kind = id.includes('from') ? 'from' : 'to';
        const value = e.target.value;
        clearTimeout(e.target._timer);
        if (value.trim().length < 3) { hideResults(kind); return; }
        e.target._timer = setTimeout(() => searchPlace(kind, value), 420);
        return;
      }
      if (id === 'w-details') G.wiz.details = e.target.value;
      if (id === 'w-package-desc') G.wiz.package_desc = e.target.value;
      if (id === 'w-package-weight') G.wiz.package_weight = e.target.value;
      if (id === 'w-payment-ref') G.wiz.payment_ref = e.target.value;
      if (id === 'w-to-phone') G.wiz.to.phone = e.target.value;
      if (id === 'w-to-notes') G.wiz.to.notes = e.target.value;
      if (id === 'w-terms') G.wiz.terms = e.target.checked;
    });

    root.addEventListener('change', (e) => {
      if (e.target.id === 'w-terms') G.wiz.terms = e.target.checked;
    });

    root.addEventListener('focusout', async (e) => {
      if (e.target.id === 'w-from-address' || e.target.id === 'w-to-address') {
        const kind = e.target.id.includes('from') ? 'from' : 'to';
        const addr = e.target.value.trim();
        G.wiz[kind].address = addr;
        if (addr.length >= 3 && !G.wiz[kind].lat) {
          const rows = await DLV.geocode(addr);
          if (rows.length) setPoint(kind, rows[0].lat, rows[0].lng, rows[0].label);
        }
      }
    });
  }

  function setWizPick(kind) {
    G.wizPick = kind;
    qa('[data-pick-tabs] button').forEach((b) => b.classList.toggle('active', b.dataset.pick === kind));
    const label = q('[data-pick-label]');
    if (label) label.textContent = kind === 'from' ? 'الاستلام' : 'التسليم';
  }

  function showWizardStep(n) {
    const step = Math.max(1, Math.min(4, n));
    G.wiz.step = step;
    qa('[data-wstep]').forEach((el) => el.classList.toggle('d-none', Number(el.dataset.wstep) !== step));
    qa('[data-wstep-ind]').forEach((el) => {
      const i = Number(el.dataset.wstepInd);
      el.classList.toggle('active', i === step);
      el.classList.toggle('done', i < step);
    });
    q('[data-wiz-prev]')?.classList.toggle('invisible', step === 1);
    const next = q('[data-wiz-next]');
    const submit = q('[data-wiz-submit]');
    if (next) {
      next.classList.toggle('d-none', step === 4);
      next.innerHTML = step === 3 ? 'المراجعة <i class="bi bi-arrow-left ms-1"></i>' : 'التالي <i class="bi bi-arrow-left ms-1"></i>';
    }
    if (submit) submit.classList.toggle('d-none', step !== 4);
    if (step === 2) {
      setTimeout(() => {
        initWizardMap();
        drawWizRoute();
      }, 60);
    }
    if (step === 3) {
      captureWizard();
      if (G.wiz.from.lat && G.wiz.to.lat) doEstimate();
    }
    if (step === 4) {
      captureWizard();
      renderWizardReview();
    }
    document.querySelector('.app-content')?.scrollTo?.(0, 0);
  }

  function captureWizard() {
    if (!G.wiz) return;
    const val = (sel) => q(sel)?.value ?? '';
    G.wiz.from.address = val('#w-from-address').trim();
    G.wiz.to.address = val('#w-to-address').trim();
    G.wiz.to.phone = val('#w-to-phone').trim();
    G.wiz.to.notes = val('#w-to-notes').trim();
    G.wiz.details = val('#w-details').trim();
    G.wiz.package_desc = val('#w-package-desc').trim();
    G.wiz.package_weight = val('#w-package-weight').trim();
    G.wiz.payment_ref = val('#w-payment-ref').trim();
    G.wiz.terms = !!q('#w-terms')?.checked;
  }

  async function nextStep() {
    captureWizard();
    if (G.wiz.step === 1) {
      if (!G.wiz.service_key) return DLV.toast('اختار نوع الخدمة', 'warning');
      if (!G.wiz.vehicle_key) return DLV.toast('اختار نوع المركبة', 'warning');
      showWizardStep(2);
      return;
    }
    if (G.wiz.step === 2) {
      if (G.wiz.from.address.length < 3) return DLV.toast('اكتب عنوان الاستلام بالتفصيل', 'warning');
      if (G.wiz.to.address.length < 3) return DLV.toast('اكتب عنوان التسليم بالتفصيل', 'warning');
      if (!G.wiz.from.lat || !G.wiz.from.lng) return DLV.toast('حدد مكان الاستلام على الخريطة', 'warning');
      if (!G.wiz.to.lat || !G.wiz.to.lng) return DLV.toast('حدد مكان التسليم على الخريطة', 'warning');
      showWizardStep(3);
      await doEstimate();
      return;
    }
    if (G.wiz.step === 3) {
      if (!G.wiz.quote) {
        await doEstimate();
        if (!G.wiz.quote) return DLV.toast(G.wiz.quoteError || 'تعذر حساب السعر — تحقق من المواقع', 'error');
      }
      showWizardStep(4);
      return;
    }
  }

  function renderWizardReview() {
    const w = G.wiz;
    const qte = w.quote || {};
    const box = q('[data-wiz-review]');
    if (!box) return;
    box.innerHTML = `
      <div class="card-soft p-3 mb-2">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="badge-soft info"><i class="bi bi-bag me-1"></i>${esc(qte.service?.name || G.services.find((s) => s.key === w.service_key)?.name || '')}</span>
          <span class="badge-soft"><i class="bi bi-scooter me-1"></i>${esc(qte.vehicle?.name || 'موتوسيكل')}</span>
        </div>
        <div class="order-route-big">
          <div class="dots"><span class="d1"></span><span class="ln"></span><span class="d2"></span></div>
          <div class="txt flex-grow-1">
            <div>${esc(w.from.address)}<small>الاستلام • ${esc(w.from.phone || G.me.phone)}</small></div>
            <div class="mt-2">${esc(w.to.address)}<small>التسليم • ${esc(w.to.phone)}</small></div>
          </div>
        </div>
        ${w.details ? `<div class="divider-dashed my-2"></div><div class="fs-13"><b>تفاصيل:</b> ${esc(w.details)}</div>` : ''}
        ${w.package_desc || w.package_weight ? `<div class="fs-13 mt-1"><b>الشحنة:</b> ${esc(w.package_desc || '')} ${w.package_weight ? '• ' + esc(w.package_weight) : ''}</div>` : ''}
      </div>
      <div class="row g-2">
        <div class="col-sm-6"><div class="card-soft p-3"><div class="tiny text-muted-2">طريقة الدفع</div><div class="fw-bold fs-13 mt-1"><i class="bi bi-${DLV.payIcon(w.payment)} me-1 text-brand"></i>${esc((G.meta.payment_methods || []).find((m) => m.key === w.payment)?.name || w.payment)}</div></div></div>
        <div class="col-sm-6"><div class="card-soft p-3"><div class="tiny text-muted-2">المسافة / الزمن</div><div class="fw-bold fs-13 mt-1">${DLV.num(qte.distance_km).toFixed(1)} كم • ${DLV.num(qte.duration_min)} دقيقة</div></div></div>
      </div>
      <div class="price-summary mt-3">
        <div class="row-line"><span>أجرة التوصيل</span><span>${DLV.cash(qte.price || 0)}</span></div>
        ${qte.outside ? '<div class="fs-13" style="color:var(--accent-dark)"><i class="bi bi-exclamation-triangle me-1"></i>السعر يشمل زيادة خارج نطاق الخدمة.</div>' : ''}
        <div class="row-line total"><span>الإجمالي</span><b>${DLV.cash(qte.price || 0)}</b></div>
      </div>
      ${w.payment !== 'cash' ? `<div class="transfer-box mt-2 fs-13"><i class="bi bi-info-circle text-brand me-1"></i> بعد تأكيد الطلب حوّل <b>${DLV.cash(qte.price || 0)}</b> على ${esc((G.meta.payment_methods || []).find((m) => m.key === w.payment)?.name || '')} وأرسل رقم العملية من صفحة الطلب.</div>` : ''}`;
  }

  async function submitOrder() {
    if (G.wiz.submitting) return;
    captureWizard();
    if (!G.wiz.terms) return DLV.toast('لازم توافق على الشروط والأحكام', 'warning');
    if (!G.wiz.quote) return DLV.toast('انتظر حساب السعر أولًا', 'warning');
    const btn = q('[data-wiz-submit]');
    G.wiz.submitting = true;
    DLV.btnLoading(btn, true, 'جارٍ إنشاء الطلب');
    try {
      const payload = {
        service_key: G.wiz.service_key,
        vehicle_key: G.wiz.vehicle_key,
        from: {
          address: G.wiz.from.address,
          lat: G.wiz.from.lat,
          lng: G.wiz.from.lng,
          phone: G.wiz.from.phone || G.me.phone,
          notes: G.wiz.from.notes
        },
        to: {
          address: G.wiz.to.address,
          lat: G.wiz.to.lat,
          lng: G.wiz.to.lng,
          phone: G.wiz.to.phone || G.me.phone,
          notes: G.wiz.to.notes
        },
        payment_method: G.wiz.payment,
        payment_ref: G.wiz.payment === 'cash' ? '' : G.wiz.payment_ref,
        details: G.wiz.details,
        package_desc: G.wiz.package_desc,
        package_weight: G.wiz.package_weight
      };
      const data = await DLV.post('/api/customer/orders', payload);
      DLV.toast('تم إنشاء طلبك — جاري البحث عن كابتن 🛵', 'success', 6000);
      location.hash = '#/order/' + data.order.id;
    } catch (err) {
      DLV.toast(err.message, 'error', 6000);
      DLV.btnLoading(btn, false);
      G.wiz.submitting = false;
    }
  }

  /* ============================================================
     Wizard map helpers
     ============================================================ */
  function initWizardMap() {
    if (G.wizMap || !q('#wizMap')) return;
    G.wizMap = DLV.createMap('#wizMap', { zoom: 14 });
    if (!G.wizMap) return;
    G.wizMap.on('click', async (e) => {
      const kind = G.wizPick;
      const addr = await DLV.reverseGeocode(e.latlng.lat, e.latlng.lng);
      setPoint(kind, e.latlng.lat, e.latlng.lng, addr || `${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`);
    });
    Object.entries({ from: G.wiz.from, to: G.wiz.to }).forEach(([kind, p]) => {
      if (p.lat && p.lng) setMarker(kind, p.lat, p.lng);
    });
  }

  function setMarker(kind, lat, lng) {
    if (!G.wizMap) return;
    if (G.wizMarkers[kind]) {
      G.wizMarkers[kind].setLatLng([lat, lng]);
    } else {
      G.wizMarkers[kind] = L.marker([lat, lng], { icon: DLV.pinIcon(kind), draggable: true }).addTo(G.wizMap);
      G.wizMarkers[kind].on('dragend', async (ev) => {
        const p = ev.target.getLatLng();
        const addr = await DLV.reverseGeocode(p.lat, p.lng);
        setPoint(kind, p.lat, p.lng, addr || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`);
      });
    }
  }

  function setPoint(kind, lat, lng, address) {
    G.wiz[kind].lat = Number(lat);
    G.wiz[kind].lng = Number(lng);
    if (address) G.wiz[kind].address = String(address);
    const addrInput = q('#w-' + kind + '-address');
    if (addrInput && address) addrInput.value = address;
    const coord = q(`[data-coord="${kind}"]`);
    if (coord) coord.textContent = `📍 ${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`;
    G.wiz.quote = null;
    setMarker(kind, lat, lng);
    if (G.wizMap) {
      drawWizRoute();
      G.wizMap.panTo([lat, lng], { animate: true });
    }
    updateQuoteUI();
    if (G.wiz.from.lat && G.wiz.to.lat && G.wiz.step >= 3) doEstimate();
  }

  function clearPoint(kind) {
    G.wiz[kind].lat = null;
    G.wiz[kind].lng = null;
    G.wiz[kind].address = '';
    const addr = q('#w-' + kind + '-address');
    if (addr) addr.value = '';
    const coord = q(`[data-coord="${kind}"]`);
    if (coord) coord.textContent = 'لم يتم تحديد الموقع على الخريطة';
    if (G.wizMarkers[kind] && G.wizMap) { G.wizMap.removeLayer(G.wizMarkers[kind]); delete G.wizMarkers[kind]; }
    G.wiz.quote = null;
    drawWizRoute();
    updateQuoteUI();
  }

  function drawWizRoute() {
    if (!G.wizMap) return;
    if (G.wizLine) { G.wizMap.removeLayer(G.wizLine); G.wizLine = null; }
    const pts = [];
    if (G.wiz.from.lat) pts.push([G.wiz.from.lat, G.wiz.from.lng]);
    if (G.wiz.to.lat) pts.push([G.wiz.to.lat, G.wiz.to.lng]);
    if (pts.length === 2) {
      G.wizLine = L.polyline(pts, { color: '#0E7C66', weight: 4, dashArray: '7 7', opacity: 0.8 }).addTo(G.wizMap);
    }
    if (pts.length) DLV.fitMap(G.wizMap, pts);
  }

  async function searchPlace(kind, value) {
    const box = q(`[data-results="${kind}"]`);
    if (!box) return;
    box.classList.remove('d-none');
    box.innerHTML = '<div class="p-2 fs-13 text-muted-2"><span class="spinner-ring dark" style="width:14px;height:14px"></span> جارٍ البحث…</div>';
    const rows = await DLV.geocode(value);
    G.wizSearch[kind] = rows;
    if (!rows.length) {
      box.innerHTML = '<div class="p-2 fs-13 text-muted-2">لا توجد نتائج — جرّب اسم أقرب شارع أو علامة مميزة.</div>';
      return;
    }
    box.innerHTML = rows.map((r, i) => `<button type="button" data-geo-kind="${kind}" data-geo-index="${i}"><i class="bi bi-geo-alt me-1"></i>${esc(r.label)}</button>`).join('');
  }

  function hideResults(kind) {
    const box = q(`[data-results="${kind}"]`);
    if (box) box.classList.add('d-none');
  }

  function locateMe(kind) {
    if (!navigator.geolocation) return DLV.toast('جهازك لا يدعم تحديد الموقع', 'warning');
    DLV.toast('جارٍ تحديد موقعك…', 'info');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const addr = await DLV.reverseGeocode(pos.coords.latitude, pos.coords.longitude);
        setPoint(kind, pos.coords.latitude, pos.coords.longitude, addr || 'موقعي الحالي');
        DLV.toast('تم تحديد موقعك على الخريطة ✅', 'success');
      },
      () => DLV.toast('تعذر تحديد موقعك — اسمح بالوصول للموقع أو اضغط على الخريطة.', 'error', 6000),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  }

  async function fillFromMap() {
    if (!G.wizMap) return;
    const c = G.wizMap.getCenter();
    const kind = G.wizPick;
    const addr = await DLV.reverseGeocode(c.lat, c.lng);
    setPoint(kind, c.lat, c.lng, addr || `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`);
  }

  async function doEstimate() {
    const w = G.wiz;
    if (!w || !w.from.lat || !w.to.lat) return;
    const token = ++G.quoteToken;
    w.quoteLoading = true;
    w.quoteError = '';
    updateQuoteUI();
    try {
      const data = await DLV.post('/api/estimate', {
        service_key: w.service_key,
        vehicle_key: w.vehicle_key,
        from_lat: w.from.lat,
        from_lng: w.from.lng,
        to_lat: w.to.lat,
        to_lng: w.to.lng
      });
      if (token !== G.quoteToken) return;
      w.quote = data.quote;
      w.quoteLoading = false;
      updateQuoteUI();
    } catch (err) {
      if (token !== G.quoteToken) return;
      w.quoteLoading = false;
      w.quote = null;
      w.quoteError = err.message || 'تعذر حساب السعر';
      updateQuoteUI();
    }
  }

  /* ============================================================
     Orders list
     ============================================================ */
  async function renderOrders() {
    setHeader('طلباتي', 'تابع كل طلباتك وتفاصيلها');
    G.orders = { page: 1, status: 'all', q: '', total: 0, items: [], loading: false };
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="filter-bar mb-3">
          <div class="row g-2 align-items-center">
            <div class="col-lg-5">
              <div class="input-icon position-relative">
                <i class="bi bi-search"></i>
                <input class="form-control" id="ordersSearch" placeholder="ابحث برقم الطلب أو العنوان…">
              </div>
            </div>
            <div class="col-lg-7">
              <div class="status-tabs" data-order-filters>
                ${[['all', 'الكل'], ['active', 'النشطة'], ['pending', 'بانتظار كابتن'], ['in_progress', 'جاري التوصيل'], ['completed', 'مكتملة'], ['cancelled', 'ملغية']]
                  .map(([k, l], i) => `<button type="button" class="${i === 0 ? 'active' : ''}" data-filter="${k}">${l}</button>`).join('')}
              </div>
            </div>
          </div>
        </div>
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="fs-13 text-muted-2" id="ordersCount">—</span>
          <a href="#/new" class="btn btn-brand btn-sm"><i class="bi bi-plus-circle me-1"></i> طلب جديد</a>
        </div>
        <div id="ordersList"></div>
        <div class="text-center mt-3"><button class="btn btn-ghost d-none" id="ordersMore">تحميل المزيد</button></div>
      </div>`;

    q('#ordersSearch').addEventListener('input', DLV.debounce((e) => {
      G.orders.q = e.target.value.trim();
      loadOrders(true);
    }, 400));
    q('[data-order-filters]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      G.orders.status = b.dataset.filter;
      qa('[data-filter]').forEach((x) => x.classList.toggle('active', x === b));
      loadOrders(true);
    });
    q('#ordersMore').addEventListener('click', () => loadOrders(false));
    await loadOrders(true);
  }

  async function loadOrders(reset) {
    const o = G.orders;
    if (!o || o.loading) return;
    o.loading = true;
    if (reset) { o.page = 1; o.items = []; }
    const list = q('#ordersList');
    if (list && reset) list.innerHTML = `<div class="text-center py-4"><span class="spinner-ring dark"></span></div>`;
    try {
      const params = new URLSearchParams({ page: o.page, limit: 12 });
      if (o.status && o.status !== 'all') params.set('status', o.status);
      if (o.q) params.set('q', o.q);
      const data = await DLV.get('/api/customer/orders?' + params.toString());
      o.items = reset ? data.orders : o.items.concat(data.orders);
      o.total = data.total;
      o.loading = false;
      const count = q('#ordersCount');
      if (count) count.textContent = `${data.total} طلب`;
      if (list) {
        list.innerHTML = o.items.length
          ? o.items.map((x) => orderCard(x)).join('')
          : DLV.empty(o.q || (o.status && o.status !== 'all') ? 'لا توجد نتائج' : 'لا توجد طلبات بعد', 'جرّب تغيير الفلتر أو ابدأ طلبًا جديدًا.', 'receipt');
      }
      const more = q('#ordersMore');
      if (more) more.classList.toggle('d-none', o.items.length >= o.total);
    } catch (err) {
      o.loading = false;
      if (list) list.innerHTML = errorBlock(err);
      DLV.toast(err.message, 'error');
    }
  }

  /* ============================================================
     Order details & tracking
     ============================================================ */
  async function renderOrder(id) {
    if (!id) { location.hash = '#/orders'; return; }
    setHeader('تفاصيل الطلب', 'تابع الرحلة وتواصل مع الكابتن');
    const data = await DLV.get(`/api/customer/orders/${id}`);
    G.detail = { order: data.order, events: data.events || [], captain_live: data.captain_live };

    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-2">
          <a href="#/orders" class="btn btn-ghost btn-sm"><i class="bi bi-arrow-right me-1"></i> رجوع للطلبات</a>
          <div class="d-flex gap-2">
            <button class="btn btn-ghost btn-sm" data-copy="#${attr(data.order.code)}" data-copy-label="رقم الطلب"><i class="bi bi-copy me-1"></i> نسخ رقم الطلب</button>
            ${data.order.status !== 'cancelled' && data.order.status !== 'completed' ? '<button class="btn btn-ghost btn-sm text-danger" data-cancel-order><i class="bi bi-x-circle me-1"></i> إلغاء</button>' : ''}
          </div>
        </div>

        ${orderHeader(data.order)}
        <div class="row g-3 mt-1">
          <div class="col-lg-8">
            <div class="card-soft p-3 mb-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <h6 class="mb-0"><i class="bi bi-map text-brand me-1"></i> تتبع الرحلة</h6>
                ${data.order.captain ? '<span class="chip success"><span class="dot"></span> الكابتن متصل</span>' : '<span class="chip"><i class="bi bi-hourglass-split"></i> بانتظار كابتن</span>'}
              </div>
              <div class="map-picker" id="detailMap" style="height:330px"></div>
              <div class="row g-2 mt-2">
                <div class="col-md-6"><div class="mini-stat"><i class="bi bi-signpost-2 text-brand me-1"></i> المسافة <b>${DLV.num(data.order.distance_km).toFixed(1)} كم</b></div></div>
                <div class="col-md-6"><div class="mini-stat"><i class="bi bi-clock-history text-brand me-1"></i> الوقت المتوقع <b>${DLV.num(data.order.duration_min)} دقيقة</b></div></div>
              </div>
            </div>

            <div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-signpost-split text-brand me-1"></i> تفاصيل المسار</h6>
              <div class="order-route-big">
                <div class="dots"><span class="d1"></span><span class="ln"></span><span class="d2"></span></div>
                <div class="txt flex-grow-1">
                  <div>${esc(data.order.from_address)}<small>الاستلام ${data.order.from_phone ? '• ' + esc(data.order.from_phone) : ''}</small></div>
                  <div class="mt-3">${esc(data.order.to_address)}<small>التسليم ${data.order.to_phone ? '• ' + esc(data.order.to_phone) : ''}</small></div>
                </div>
              </div>
              ${data.order.from_notes || data.order.to_notes ? `<div class="divider-dashed my-2"></div><div class="fs-13 text-muted-2"><i class="bi bi-chat-left-text me-1"></i> ${esc([data.order.from_notes, data.order.to_notes].filter(Boolean).join(' • '))}</div>` : ''}
            </div>

            ${data.order.details || data.order.package_desc || data.order.package_weight ? `<div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-box-seam text-brand me-1"></i> تفاصيل إضافية</h6>
              ${data.order.details ? `<p class="fs-13 mb-2">${esc(data.order.details)}</p>` : ''}
              ${data.order.package_desc ? `<div class="kv-line"><span>وصف الشحنة</span><span>${esc(data.order.package_desc)}</span></div>` : ''}
              ${data.order.package_weight ? `<div class="kv-line"><span>الوزن التقريبي</span><span>${esc(data.order.package_weight)}</span></div>` : ''}
            </div>` : ''}

            ${data.order.captain ? chatPanel(data.order) : ''}

            <div class="card-soft p-3">
              <h6 class="mb-3"><i class="bi bi-list-check text-brand me-1"></i> سجل الطلب</h6>
              <ul class="timeline">
                ${(data.events || []).map((ev) => `<li class="done"><span class="dot"></span><div class="t-title">${esc(ev.text || ev.type)}</div><div class="t-time">${esc(DLV.date(ev.created_at))}</div></li>`).join('') || '<li><span class="dot"></span><div class="t-title">تم إنشاء الطلب</div></li>'}
              </ul>
            </div>
          </div>

          <div class="col-lg-4">
            <div class="card-soft p-3 mb-3">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <h6 class="mb-0">قيمة الطلب</h6>
                ${DLV.statusPill(data.order.status)}
              </div>
              <div class="fw-black" style="font-size:2rem;color:var(--brand)">${DLV.cash(data.order.price)}</div>
              <div class="kv-line mt-2"><span>طريقة الدفع</span><span><i class="bi bi-${DLV.payIcon(data.order.payment_method)} me-1"></i>${esc(data.order.payment_method_label)}</span></div>
              <div class="kv-line"><span>حالة الدفع</span><span>${DLV.paymentPill(data.order.payment_status)}</span></div>
              <div class="kv-line"><span>رقم الطلب</span><span class="copy-inline" data-copy="${attr(data.order.code)}">#${esc(data.order.code)}</span></div>
              <div class="kv-line"><span>تاريخ الإنشاء</span><span>${DLV.date(data.order.created_at)}</span></div>
              ${data.order.delivery_otp ? `<div class="alert mt-3 mb-0 d-flex align-items-center gap-2" style="background:var(--brand-light);color:var(--brand-dark);border:0"><i class="bi bi-shield-lock-fill fs-5"></i><div><b>كود التسليم: <span dir="ltr" style="letter-spacing:.2em">${esc(data.order.delivery_otp)}</span></b><small class="d-block">لا تشارك الكود إلا بعد استلام طلبك.</small></div></div>` : ''}
              ${paymentAction(data.order)}
            </div>

            ${captainCard(data.order)}
            <div class="card-soft p-3 mt-3">
              <h6 class="mb-2"><i class="bi bi-shield-check text-brand me-1"></i> محتاج مساعدة؟</h6>
              <p class="fs-13 mb-2">لو فيه أي مشكلة في الطلب تواصل مع الدعم فورًا.</p>
              <a class="btn btn-ghost w-100" href="tel:${attr(DLV.settings.support_phone || '')}"><i class="bi bi-headset me-1"></i> ${esc(DLV.settings.support_phone || 'الدعم')}</a>
            </div>
          </div>
        </div>
      </div>`;

    bindOrderActions(data.order);
    initDetailMap(data.order, data.captain_live);
    if (data.order.captain) loadChat(data.order.id);
    const socket = DLV.connect();
    socket?.emit('order:join', { orderId: data.order.id });
  }

  function orderHeader(o) {
    return `<div class="card-soft p-3 p-md-4">
      <div class="d-flex align-items-start justify-content-between gap-2 flex-wrap">
        <div>
          <div class="d-flex align-items-center gap-2 mb-1 flex-wrap">
            ${DLV.statusPill(o.status)}
            <span class="badge-soft">#${esc(o.code)}</span>
            <span class="fs-13 text-muted-2">${esc(DLV.timeAgo(o.created_at))}</span>
          </div>
          <h4 class="mb-1">${esc(o.service_name)} <small class="fs-13 text-muted-2">• ${esc(o.vehicle_name)}</small></h4>
          <div class="fs-13 text-muted-2">${o.outside_city ? '<i class="bi bi-exclamation-triangle text-accent me-1"></i> خارج نطاق الخدمة' : `<i class="bi bi-geo-alt me-1"></i>${esc(DLV.settings.default_city || '')}`}</div>
        </div>
        <div class="text-end"><div class="tiny text-muted-2">الإجمالي</div><div class="fw-black fs-4 text-brand">${DLV.cash(o.price)}</div></div>
      </div>
      ${statusSteps(o)}
    </div>`;
  }

  function statusSteps(o) {
    if (o.status === 'cancelled') {
      return `<div class="alert mt-3 mb-0 d-flex align-items-center gap-2" style="background:color-mix(in srgb,var(--danger) 10%,transparent);color:var(--danger);border:0"><i class="bi bi-x-circle-fill"></i><div><b>الطلب ملغي</b>${o.cancel_reason ? ` — ${esc(o.cancel_reason)}` : ''}</div></div>`;
    }
    const stage = o.status === 'pending' ? 0 : o.status === 'accepted' ? 1 : o.status === 'arrived' || o.status === 'in_progress' ? 2 : 3;
    const steps = [
      { icon: 'receipt', label: 'تم الطلب' },
      { icon: 'person-check-fill', label: 'قبول الكابتن' },
      { icon: 'truck', label: 'في الطريق' },
      { icon: 'house-check-fill', label: 'تم التوصيل' }
    ];
    return `<div class="status-steps mt-3">
      ${steps.map((s, i) => `<div class="st ${i < stage ? 'done' : ''} ${i === stage ? 'current' : ''}"><i class="bi bi-${s.icon}"></i>${s.label}</div>`).join('')}
    </div>`;
  }

  function captainCard(o) {
    if (!o.captain) {
      return `<div class="card-soft p-3">
        <div class="text-center py-2">
          <div class="empty-ico mb-2"><i class="bi bi-hourglass-split"></i></div>
          <h6 class="mb-1">بنبحث لك عن كابتن</h6>
          <p class="fs-13 mb-0">أول ما يتم القبول هيتحدّث الطلب تلقائيًا وتقدر تتابع الكابتن.</p>
        </div>
      </div>`;
    }
    const c = o.captain;
    return `<div class="card-soft p-3">
      <h6 class="mb-2"><i class="bi bi-person-badge text-brand me-1"></i> الكابتن</h6>
      <div class="d-flex align-items-center gap-3 mb-3">
        ${DLV.avatar({ name: c.name, avatar: null })}
        <div class="flex-grow-1 min-w-0">
          <div class="fw-bold">${esc(c.name)}</div>
          <div class="fs-13 text-muted-2">${esc(c.vehicle_model || c.vehicle_type || 'موتوسيكل')} • ${esc(c.plate_number || '—')}</div>
          <div class="mt-1">${DLV.stars(c.rating_avg)} <span class="fs-13 text-muted-2">${DLV.num(c.rating_avg).toFixed(1)}</span></div>
        </div>
      </div>
      <div class="d-flex gap-2">
        ${c.phone ? `<a class="btn btn-brand flex-grow-1" href="tel:${attr(c.phone)}"><i class="bi bi-telephone-fill me-1"></i> اتصل</a>` : ''}
        ${c.phone ? `<a class="btn btn-ghost" href="https://wa.me/2${attr(String(c.phone).replace(/\D/g, ''))}" target="_blank" rel="noopener"><i class="bi bi-whatsapp"></i></a>` : ''}
        <button class="btn btn-ghost" data-scroll-chat><i class="bi bi-chat-dots"></i></button>
      </div>
    </div>`;
  }

  function paymentAction(o) {
    if (o.status === 'cancelled') return '';
    if (o.payment_status === 'paid') {
      return `<div class="alert mt-2 mb-0 d-flex align-items-center gap-2 fs-13" style="background:color-mix(in srgb,var(--success) 12%,transparent);color:var(--success);border:0"><i class="bi bi-check-circle-fill"></i> تم تأكيد الدفع — شكرًا لك.</div>`;
    }
    const methods = G.meta.payment_methods || [];
    if (o.payment_method === 'cash') {
      return `<div class="transfer-box mt-2 fs-13"><i class="bi bi-cash-stack text-brand me-1"></i> ادفع <b>${DLV.cash(o.price)}</b> نقدًا للكابتن عند الاستلام. الدفع لا يحتاج تأكيد مسبق.</div>`;
    }
    if (o.payment_status === 'pending_review') {
      return `<div class="alert mt-2 mb-0 fs-13" style="background:var(--accent-light);color:var(--accent-dark);border:0"><i class="bi bi-clock-history me-1"></i> بيانات التحويل بانتظار تأكيد الإدارة${o.payment_ref ? ` — مرجع: <b>${esc(o.payment_ref)}</b>` : ''}.</div>`;
    }
    return `<div class="transfer-box mt-2">
      <div class="fs-13 mb-2"><i class="bi bi-info-circle text-brand me-1"></i> حوّل <b>${DLV.cash(o.price)}</b> عبر ${esc(o.payment_method_label)} ثم أرسل رقم العملية.</div>
      ${DLV.paymentDetails(o.payment_method)}
      <div class="mt-2">
        <label class="form-label fs-13">رقم العملية / المرجع</label>
        <div class="input-group">
          <input class="form-control" id="payRef" value="${attr(o.payment_ref || '')}" placeholder="مثال: 123456789">
          <button class="btn btn-brand" data-send-payment><i class="bi bi-send me-1"></i> إرسال</button>
        </div>
      </div>
    </div>`;
  }

  function bindOrderActions(o) {
    const root = q('#view');
    root.addEventListener('click', async (e) => {
      if (e.target.closest('[data-cancel-order]')) {
        e.preventDefault();
        const reason = await DLV.ask({ title: 'إلغاء الطلب', text: 'اكتب سبب الإلغاء (اختياري)', placeholder: 'مثال: غيرت رأيي', okText: 'تأكيد الإلغاء' });
        if (reason === null) return;
        try {
          await DLV.post(`/api/customer/orders/${o.id}/cancel`, { reason: reason || 'ألغى العميل الطلب' });
          DLV.toast('تم إلغاء الطلب', 'success');
          reloadDetail(o.id);
        } catch (err) { DLV.toast(err.message, 'error'); }
        return;
      }
      if (e.target.closest('[data-send-payment]')) {
        const ref = q('#payRef')?.value.trim() || '';
        if (!ref) return DLV.toast('اكتب رقم العملية بعد التحويل', 'warning');
        try {
          await DLV.post(`/api/customer/orders/${o.id}/payment`, { payment_method: o.payment_method, payment_ref: ref });
          DLV.toast('تم إرسال بيانات التحويل — في انتظار التأكيد ✅', 'success', 6000);
          reloadDetail(o.id);
        } catch (err) { DLV.toast(err.message, 'error'); }
        return;
      }
      if (e.target.closest('[data-scroll-chat]')) {
        document.getElementById('chatPanel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => q('[data-chat-form] input')?.focus(), 500);
        return;
      }
      if (e.target.closest('[data-copy]')) {
        const el = e.target.closest('[data-copy]');
        DLV.copy(el.dataset.copy, el.dataset.copyLabel || 'النص');
        return;
      }
    });

    const reviewForm = q('[data-review-form]');
    if (reviewForm) {
      reviewForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(reviewForm);
        const rating = Number(fd.get('rating'));
        if (!rating) return DLV.toast('اختار تقييم من 1 إلى 5 نجوم', 'warning');
        const btn = reviewForm.querySelector('[type=submit]');
        DLV.btnLoading(btn, true, 'جارٍ الإرسال');
        try {
          await DLV.post(`/api/customer/orders/${o.id}/review`, { rating, comment: fd.get('comment') });
          DLV.toast('شكرًا لتقييمك ⭐', 'success');
          reloadDetail(o.id);
        } catch (err) {
          DLV.toast(err.message, 'error');
          DLV.btnLoading(btn, false);
        }
      });
    }
    const chatForm = q('[data-chat-form]');
    if (chatForm) chatForm.addEventListener('submit', sendChat);
  }

  async function reloadDetail(id, silent) {
    if (!id) return;
    if (silent) DLV.toast('تم تحديث حالة الطلب', 'info');
    try {
      if (q('#view')) q('#view').innerHTML = loader();
      await renderOrder(id);
    } catch (err) {
      if (q('#view')) q('#view').innerHTML = errorBlock(err);
    }
  }

  function initDetailMap(o, live) {
    const map = DLV.createMap('#detailMap', { zoom: 14 });
    if (!map) return;
    G.map = map;
    G.markers = {};
    const pts = [];
    const from = [Number(o.from_lat), Number(o.from_lng)];
    const to = [Number(o.to_lat), Number(o.to_lng)];
    if (from.every(Number.isFinite)) {
      G.markers.from = L.marker(from, { icon: DLV.pinIcon('pickup') }).addTo(map).bindPopup('مكان الاستلام');
      pts.push(from);
    }
    if (to.every(Number.isFinite)) {
      G.markers.to = L.marker(to, { icon: DLV.pinIcon('dropoff') }).addTo(map).bindPopup('مكان التسليم');
      pts.push(to);
    }
    if (pts.length === 2) L.polyline(pts, { color: '#0E7C66', weight: 4, dashArray: '7 7', opacity: 0.8 }).addTo(map);
    const capLat = Number(live?.lat ?? o.captain?.current_lat);
    const capLng = Number(live?.lng ?? o.captain?.current_lng);
    if (o.captain && Number.isFinite(capLat) && Number.isFinite(capLng) && capLat && capLng) {
      moveCaptainMarker(capLat, capLng);
      pts.push([capLat, capLng]);
    }
    DLV.fitMap(map, pts);
    setTimeout(() => map.invalidateSize(), 300);
  }

  function moveCaptainMarker(lat, lng) {
    if (!G.map) return;
    const p = [Number(lat), Number(lng)];
    if (!p.every(Number.isFinite)) return;
    if (G.markers.captain) G.markers.captain.setLatLng(p);
    else G.markers.captain = L.marker(p, { icon: DLV.captainMarkerIcon() }).addTo(G.map).bindPopup('الكابتن');
  }

  /* ============================================================
     Chat
     ============================================================ */
  function chatPanel(o) {
    return `<div class="card-soft p-3 mb-3" id="chatPanel">
      <div class="d-flex align-items-center justify-content-between mb-2">
        <h6 class="mb-0"><i class="bi bi-chat-dots text-brand me-1"></i> محادثة مع الكابتن</h6>
        <span class="chip success small"><span class="dot"></span> مباشر</span>
      </div>
      <div class="chat-panel">
        <div class="chat-body" data-chat-body>
          <div class="chat-empty">جارٍ تحميل الرسائل…</div>
        </div>
        <form class="chat-input" data-chat-form>
          <input class="form-control" maxlength="1500" placeholder="اكتب رسالتك للكابتن…" autocomplete="off">
          <button class="btn btn-brand" type="submit" aria-label="إرسال"><i class="bi bi-send-fill"></i></button>
        </form>
      </div>
      <div class="tiny text-muted-2 mt-2"><i class="bi bi-shield-lock me-1"></i> المحادثة خاصة بينك وبين كابتن الرحلة.</div>
    </div>`;
  }

  async function loadChat(orderId) {
    G.chatOrderId = orderId;
    const body = q('[data-chat-body]');
    if (body) body.innerHTML = '<div class="chat-empty">جارٍ تحميل الرسائل…</div>';
    try {
      const data = await DLV.get(`/api/chat/${orderId}/messages`);
      if (G.chatOrderId !== orderId || !body) return;
      body.innerHTML = '';
      if (!data.messages.length) {
        body.innerHTML = '<div class="chat-empty"><i class="bi bi-chat-heart d-block fs-3 mb-1"></i>ابدأ المحادثة مع الكابتن</div>';
      } else {
        data.messages.forEach((m) => appendChatMessage({ ...m, mine: m.mine || Number(m.sender_id) === Number(G.me.id) }, false));
      }
      body.scrollTop = body.scrollHeight;
    } catch (e) {
      if (body) body.innerHTML = '<div class="chat-empty">تعذر تحميل الرسائل — حاول لاحقًا.</div>';
    }
  }

  function appendChatMessage(m, scroll = true) {
    const body = q('[data-chat-body]');
    if (!body) return;
    if (m.id && body.querySelector(`[data-msg-id="${m.id}"]`)) return;
    body.querySelector('.chat-empty')?.remove();
    const mine = !!m.mine || Number(m.sender_id) === Number(G.me.id);
    const el = document.createElement('div');
    el.className = 'chat-msg' + (mine ? ' mine' : '');
    if (m.id) el.dataset.msgId = m.id;
    el.innerHTML = `${esc(m.body)}<time>${esc(DLV.time(m.created_at))}${mine ? ' • أنت' : ''}</time>`;
    body.appendChild(el);
    if (scroll) body.scrollTop = body.scrollHeight;
  }

  async function sendChat(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const input = form.querySelector('input');
    const body = String(input.value || '').trim();
    if (!body) return;
    if (!G.chatOrderId) return;
    const orderId = G.chatOrderId;
    input.value = '';
    try {
      const data = await DLV.post(`/api/chat/${orderId}/messages`, { body });
      appendChatMessage({ ...data.message, mine: true });
    } catch (err) {
      input.value = body;
      DLV.toast(err.message, 'error');
    }
  }

  /* ============================================================
     Captains
     ============================================================ */
  async function renderCaptains() {
    setHeader('الكباتن المتاحين', 'شوف الكباتن القريبين منك على الخريطة');
    const data = await DLV.get('/api/captains');
    const captains = data.captains || [];
    const online = captains.filter((c) => c.online);
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="row g-3">
          <div class="col-lg-5">
            <div class="card-soft p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <h6 class="mb-0"><i class="bi bi-people-fill text-brand me-1"></i> الكباتن</h6>
                <span class="chip success"><span class="dot"></span> ${online.length} متاح</span>
              </div>
              <div id="captainsList">
                ${captains.length ? captains.map((c) => `<div class="captain-mini d-flex align-items-center gap-2 p-2 mb-2" style="border:1px solid var(--line);border-radius:14px">
                  ${DLV.avatar({ name: c.name, avatar: c.avatar })}
                  <div class="flex-grow-1 min-w-0">
                    <div class="d-flex align-items-center gap-2"><strong class="fs-13">${esc(c.name)}</strong>
                      <span class="chip ${c.online ? 'success' : ''} py-0">${c.online ? '<span class="dot"></span> متاح' : 'مشغول'}</span></div>
                    <div class="fs-13 text-muted-2 line-clamp-1">${esc(c.vehicle_model || c.vehicle_type || 'موتوسيكل')} • ${esc(c.plate_number || '—')}</div>
                    <div class="fs-13">${DLV.stars(c.rating_avg)} <span class="text-muted-2">${DLV.num(c.total_trips)} رحلة</span></div>
                  </div>
                </div>`).join('') : DLV.empty('لا يوجد كباتن مسجلين', 'فريق الكباتن هيظهر هنا بعد التفعيل.', 'people')}
              </div>
            </div>
          </div>
          <div class="col-lg-7">
            <div class="card-soft p-3">
              <h6 class="mb-2"><i class="bi bi-map text-brand me-1"></i> خريطة الكباتن</h6>
              <div class="map-picker" id="captainsMap" style="height:470px"></div>
              <div class="tiny text-muted-2 mt-2"><i class="bi bi-info-circle me-1"></i> المواقع تقديرية لحماية خصوصية الكباتن، ويتم تحديثها أثناء الرحلة.</div>
            </div>
          </div>
        </div>
      </div>`;

    const map = DLV.createMap('#captainsMap', { zoom: 13 });
    if (!map) return;
    const pts = [];
    online.filter((c) => c.current_lat && c.current_lng).forEach((c) => {
      const p = [Number(c.current_lat), Number(c.current_lng)];
      pts.push(p);
      L.marker(p, { icon: DLV.captainMarkerIcon() }).addTo(map)
        .bindPopup(`<b>${esc(c.name)}</b><br>${esc(c.vehicle_model || c.vehicle_type || 'موتوسيكل')} — ${esc(c.plate_number || '')}<br>${DLV.stars(c.rating_avg)}`);
    });
    if (pts.length) DLV.fitMap(map, pts);
  }

  /* ============================================================
     Notifications
     ============================================================ */
  async function renderNotifications() {
    setHeader('الإشعارات', 'آخر التحديثات والرسائل');
    const data = await DLV.get('/api/customer/notifications?limit=50');
    updateBadges(data.unread);
    const rows = data.notifications || [];
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <span class="fs-13 text-muted-2">${rows.length ? `${rows.length} إشعار` : ''} ${data.unread ? `• ${data.unread} غير مقروء` : ''}</span>
          <button class="btn btn-ghost btn-sm" data-mark-all ${data.unread ? '' : 'disabled'}><i class="bi bi-check2-all me-1"></i> تعليم الكل كمقروء</button>
        </div>
        <div data-notifs>
          ${rows.length ? rows.map((n) => notifItem(n)).join('') : DLV.empty('لا توجد إشعارات', 'هنبلغك بكل تحديث على طلباتك هنا.', 'bell')}
        </div>
      </div>`;

    q('[data-mark-all]')?.addEventListener('click', async () => {
      try {
        await DLV.post('/api/customer/notifications/read', {});
        updateBadges(0);
        renderNotifications();
      } catch (e) { DLV.toast(e.message, 'error'); }
    });

    q('[data-notifs]')?.addEventListener('click', async (e) => {
      const item = e.target.closest('[data-notif-id]');
      if (!item) return;
      e.preventDefault();
      try {
        await DLV.post('/api/customer/notifications/read', { id: Number(item.dataset.notifId) });
        updateBadges(Math.max(0, Number(data.unread) - 1));
      } catch (err) { /* ignore */ }
      goLink(item.dataset.notifLink);
      item.classList.remove('unread');
    });
  }

  function notifItem(n) {
    const icons = {
      order: 'receipt-cutoff',
      success: 'check-circle-fill',
      warning: 'exclamation-triangle-fill',
      money: 'cash-coin',
      message: 'chat-dots-fill',
      info: 'info-circle-fill',
      captain: 'scooter',
      customer: 'person-plus-fill',
      payment: 'credit-card-2-front-fill'
    };
    return `<a href="${n.link ? attr(n.link) : '#'}" class="notif-item text-reset ${n.read_at ? '' : 'unread'}" data-notif-id="${n.id}" data-notif-link="${attr(n.link || '')}">
      <div class="ico"><i class="bi bi-${icons[n.type] || 'bell-fill'}"></i></div>
      <div class="flex-grow-1 min-w-0">
        <h6>${esc(n.title)}</h6>
        ${n.body ? `<p class="text-muted-2">${esc(n.body)}</p>` : ''}
        <time>${esc(DLV.timeAgo(n.created_at))}</time>
      </div>
      ${n.read_at ? '' : '<span class="live-dot text-brand align-self-center" style="color:var(--brand)"></span>'}
    </a>`;
  }

  function goLink(link) {
    if (!link) return;
    let target = String(link);
    if (target.startsWith('/app.html')) {
      const hash = target.slice('/app.html'.length) || '#/home';
      location.hash = hash;
      return;
    }
    if (target.startsWith('#')) {
      location.hash = target;
      return;
    }
    location.href = target;
  }

  /* ============================================================
     Profile
     ============================================================ */
  async function renderProfile() {
    setHeader('حسابي', 'بياناتك الشخصية وإعدادات الأمان');
    const data = await DLV.get('/api/customer/profile');
    const u = G.me;
    const stats = data.stats || {};
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="row g-3">
          <div class="col-lg-4">
            <div class="card-soft p-4 text-center mb-3">
              <div class="avatar lg mx-auto mb-2">${esc(DLV.initials(u.name))}</div>
              <h5 class="mb-1">${esc(u.name)}</h5>
              <div class="text-muted-2 fs-13">${esc(u.phone)}</div>
              <span class="chip success mt-2"><i class="bi bi-patch-check-fill"></i> حساب موثّق</span>
              <div class="row g-2 mt-3">
                <div class="col-6"><div class="mini-stat text-center"><div class="fw-black fs-5">${stats.total || 0}</div><div class="tiny text-muted-2">طلب</div></div></div>
                <div class="col-6"><div class="mini-stat text-center"><div class="fw-black fs-5 text-brand">${DLV.money(stats.spent || 0)}</div><div class="tiny text-muted-2">${esc(DLV.settings.currency || 'ج.م')} مصروف</div></div></div>
              </div>
            </div>
            <div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-gear text-brand me-1"></i> إعدادات سريعة</h6>
              <button class="btn btn-ghost w-100 mb-2 d-flex align-items-center gap-2" data-theme-toggle><i class="bi bi-moon-stars-fill"></i> تبديل الوضع الليلي/النهاري</button>
              <button class="btn btn-ghost w-100 mb-2 d-flex align-items-center gap-2" data-install><i class="bi bi-download"></i> تثبيت التطبيق على الجهاز</button>
              <a class="btn btn-ghost w-100 d-flex align-items-center gap-2 mb-2" href="#/notifications"><i class="bi bi-bell"></i> الإشعارات</a>
              <button class="btn btn-ghost w-100 text-danger d-flex align-items-center gap-2" data-logout><i class="bi bi-box-arrow-right"></i> تسجيل الخروج</button>
            </div>
            <div class="card-soft p-3">
              <h6 class="mb-2"><i class="bi bi-headset text-brand me-1"></i> التواصل مع الدعم</h6>
              <div class="kv-line"><span>الهاتف</span><a class="copy-inline" href="tel:${attr(DLV.settings.support_phone || '')}">${esc(DLV.settings.support_phone || '—')}</a></div>
              <div class="kv-line"><span>واتساب</span><a class="copy-inline" href="https://wa.me/${attr(String(DLV.settings.whatsapp || '').replace(/\D/g, ''))}" target="_blank" rel="noopener">${esc(DLV.settings.whatsapp || '—')}</a></div>
              <div class="kv-line"><span>البريد</span><span>${esc(DLV.settings.email || '—')}</span></div>
            </div>
          </div>

          <div class="col-lg-8">
            <div class="card-soft p-3 p-md-4 mb-3">
              <h5 class="mb-1">البيانات الشخصية</h5>
              <p class="fs-13 mb-3">خلّي بياناتك محدثة عشان الكابتن يوصلك بسهولة.</p>
              <form id="profileForm" class="row g-2">
                <div class="col-md-6"><label class="form-label fs-13">الاسم بالكامل</label><input class="form-control" name="name" value="${attr(u.name)}" required></div>
                <div class="col-md-6"><label class="form-label fs-13">رقم الهاتف</label><input class="form-control" value="${attr(u.phone)}" disabled></div>
                <div class="col-md-6"><label class="form-label fs-13">البريد الإلكتروني</label><input class="form-control" name="email" type="email" value="${attr(u.email || '')}" placeholder="اختياري"></div>
                <div class="col-md-6"><label class="form-label fs-13">المدينة / المنطقة</label><input class="form-control" name="city" value="${attr(u.city || DLV.settings.default_city || '')}"></div>
                <div class="col-12"><label class="form-label fs-13">العنوان الافتراضي</label><textarea class="form-control" name="address" rows="2" placeholder="العنوان بالتفصيل لتسهيل الطلبات القادمة">${esc(u.address || '')}</textarea></div>
                <div class="col-12 text-end mt-2"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ التغييرات</button></div>
              </form>
            </div>

            <div class="card-soft p-3 p-md-4 mb-3">
              <h5 class="mb-1">تغيير كلمة المرور</h5>
              <p class="fs-13 mb-3">استخدم كلمة مرور قوية للحفاظ على أمان حسابك.</p>
              <form id="passwordForm" class="row g-2">
                <div class="col-md-4"><label class="form-label fs-13">كلمة المرور الحالية</label><input class="form-control" name="current_password" type="password" required></div>
                <div class="col-md-4"><label class="form-label fs-13">كلمة المرور الجديدة</label><input class="form-control" name="new_password" type="password" minlength="6" required></div>
                <div class="col-md-4"><label class="form-label fs-13">تأكيد كلمة المرور</label><input class="form-control" name="confirm_password" type="password" minlength="6" required></div>
                <div class="col-12 text-end mt-2"><button class="btn btn-ghost" type="submit"><i class="bi bi-shield-lock me-1"></i> تحديث كلمة المرور</button></div>
              </form>
            </div>

            <div class="card-soft p-3 p-md-4">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <h5 class="mb-0">تقييماتي</h5>
                <span class="fs-13 text-muted-2">${(data.reviews || []).length} تقييم</span>
              </div>
              ${(data.reviews || []).length
                ? data.reviews.map((r) => `<div class="card-soft p-2 mb-2" style="background:var(--surface-2)">
                    <div class="d-flex justify-content-between"><strong class="fs-13">${esc(r.captain_name || 'الكابتن')}</strong>${DLV.stars(r.rating)}</div>
                    ${r.comment ? `<p class="fs-13 mb-0 mt-1">${esc(r.comment)}</p>` : ''}
                    <div class="tiny text-muted-2 mt-1">${esc(DLV.date(r.created_at))}</div>
                  </div>`).join('')
                : `<p class="fs-13 text-muted-2 mb-0">لسه مقيّمتش أي رحلة — رأيك بيساعدنا نتحسن.</p>`}
            </div>
          </div>
        </div>
      </div>`;

    q('#profileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      const btn = e.target.querySelector('[type=submit]');
      DLV.btnLoading(btn, true, 'جارٍ الحفظ');
      try {
        const res = await DLV.patch('/api/auth/me', fd);
        G.me = res.user;
        DLV.me = res.user;
        applyShell();
        DLV.toast('تم تحديث بياناتك ✅', 'success');
      } catch (err) {
        DLV.toast(err.message, 'error');
      } finally {
        DLV.btnLoading(btn, false);
      }
    });

    q('#passwordForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      if (fd.new_password !== fd.confirm_password) return DLV.toast('كلمتا المرور غير متطابقتين', 'warning');
      const btn = e.target.querySelector('[type=submit]');
      DLV.btnLoading(btn, true, 'جارٍ التحديث');
      try {
        await DLV.post('/api/auth/change-password', { current_password: fd.current_password, new_password: fd.new_password });
        e.target.reset();
        DLV.toast('تم تحديث كلمة المرور ✅', 'success');
      } catch (err) {
        DLV.toast(err.message, 'error');
      } finally {
        DLV.btnLoading(btn, false);
      }
    });
  }

  DLV.ready(boot);
})();
