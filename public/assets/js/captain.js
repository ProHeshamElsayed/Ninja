/* ============================================================
   تطبيق الكابتن — NINJA Captain App
   ============================================================ */
(function () {
  'use strict';

  const q = (sel, root = document) => root.querySelector(sel);
  const qa = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = DLV.esc;
  const attr = DLV.attr;

  const G = {
    me: null,
    cap: null,
    meta: null,
    dash: null,
    trip: null,
    requests: null,
    earnings: null,
    map: null,
    markers: {},
    watchId: null,
    lastPos: null,
    lastSentAt: 0,
    chatOrderId: null,
    socketJoined: null,
    notifTimer: null,
    routeTimer: null
  };

  const PRESETS = [
    ['today', 'اليوم'],
    ['week', 'الأسبوع'],
    ['month', 'الشهر'],
    ['year', 'السنة']
  ];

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
      const val = String(a.dataset.nav || '').replace(/^#\//, '').split('/')[0];
      a.classList.toggle('active', val === base);
    });
  }

  function errorBlock(err) {
    return `<div class="card-soft p-4 text-center">
      <div class="empty-ico mb-3" style="background:color-mix(in srgb,var(--danger) 12%,transparent);color:var(--danger)"><i class="bi bi-wifi-off"></i></div>
      <h5>تعذر تحميل البيانات</h5>
      <p class="mb-3">${esc(err?.message || 'حدث خطأ غير متوقع')}</p>
      <button class="btn btn-brand" data-retry><i class="bi bi-arrow-clockwise me-1"></i> إعادة المحاولة</button>
    </div>`;
  }

  function money(n) {
    return `<b>${DLV.money(n)}</b> <small>${esc(DLV.settings.currency || 'ج.م')}</small>`;
  }
  function cash(n) {
    return `${DLV.money(n)} ${esc(DLV.settings.currency || 'ج.م')}`;
  }

  function initialsAvatar(user, cls) {
    return `<span class="avatar ${cls || ''}">${esc(DLV.initials(user?.name))}</span>`;
  }

  /* ============================================================
     Boot
     ============================================================ */
  async function boot() {
    DLV.initTheme();
    DLV.initInteractions();
    DLV.registerSW();

    try {
      const session = await DLV.guard('captain');
      if (!session) return;
      G.me = session.user;
      G.cap = session.captain;
      G.meta = await DLV.loadMeta();
      DLV.initTheme();

      await refreshDashboard();
      applyShell();
      DLV.initShell();
      bindGlobal();
      bindSocket();

      window.addEventListener('hashchange', onRoute);
      onRoute();
      DLV.showQuran(G.meta.settings);
      if (G.cap?.online || G.dash?.current_trip) startLocationWatch();
      pollNotifications();
      G.notifTimer = setInterval(pollNotifications, 60000);
      DLV.checkVersion();
    } catch (err) {
      const v = q('#view');
      setHeader('تعذر التحميل', 'حاول تحديث الصفحة');
      if (v) v.innerHTML = errorBlock(err);
    }
  }

  async function refreshDashboard() {
    const data = await DLV.get('/api/captain/dashboard');
    G.dash = data;
    G.cap = data.captain;
    DLV.captain = data.captain;
    updateShell();
    return data;
  }

  function applyShell() {
    qa('[data-site-name]').forEach((el) => (el.textContent = DLV.settings.site_name || 'نينجا'));
    qa('[data-user-name]').forEach((el) => (el.textContent = G.me.name || 'كابتن'));
    qa('[data-top-name]').forEach((el) => (el.textContent = G.me.name || 'كابتن'));
    qa('[data-user-avatar], [data-top-avatar]').forEach((el) => {
      el.classList.add('avatar');
      el.textContent = DLV.initials(G.me.name);
    });
    const vl = q('[data-vehicle-label]');
    if (vl) vl.textContent = G.cap ? `${G.cap.vehicle_type || 'موتوسيكل'} • ${G.cap.plate_number || ''}`.trim() : 'كابتن';
  }

  function updateShell() {
    const cap = G.cap || {};
    qa('[data-avail-pill]').forEach((el) => {
      const on = !!cap.online;
      el.classList.toggle('on', on);
      el.classList.toggle('off', !on);
    });
    qa('[data-avail-text]').forEach((el) => {
      el.textContent = cap.online ? (cap.available ? 'متاح الآن' : 'مشغول') : 'غير متصل';
    });
    const reqBadge = q('[data-req-count]');
    if (reqBadge) {
      const n = Number(G.dash?.requests_count) || 0;
      reqBadge.textContent = n > 99 ? '99+' : String(n);
      reqBadge.hidden = n <= 0;
      reqBadge.classList.toggle('d-none', n <= 0);
    }
    updateBadges(Number(G.dash?.notifications_unread) || 0);
    applyShell();
  }

  function updateBadges(n) {
    const count = Number(n) || 0;
    qa('[data-notif-badge], [data-notif-count]').forEach((el) => {
      el.textContent = count > 99 ? '99+' : String(count);
      el.hidden = count <= 0;
      el.classList.toggle('d-none', count <= 0);
    });
  }

  function bindGlobal() {
    const root = q('#view') || document;

    root.addEventListener('click', async (e) => {
      const retry = e.target.closest('[data-retry]');
      if (retry) return onRoute();

      const onlineBtn = e.target.closest('[data-set-online]');
      if (onlineBtn) return setOnline(onlineBtn.dataset.setOnline === '1');

      const availableBtn = e.target.closest('[data-set-available]');
      if (availableBtn) return setAvailable(availableBtn.dataset.setAvailable === '1');

      const accept = e.target.closest('[data-accept-order]');
      if (accept) return acceptOrder(Number(accept.dataset.acceptOrder), accept);

      const tripAction = e.target.closest('[data-trip-action]');
      if (tripAction) return tripAction_(tripAction.dataset.tripAction, tripAction);

      const abandon = e.target.closest('[data-abandon-order]');
      if (abandon) return abandonOrder(Number(abandon.dataset.abandonOrder));

      const copyEl = e.target.closest('[data-copy]');
      if (copyEl) return DLV.copy(copyEl.dataset.copy, copyEl.dataset.copyLabel);

      const scrollChat = e.target.closest('[data-scroll-chat]');
      if (scrollChat) {
        document.getElementById('chatPanel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return setTimeout(() => q('[data-chat-form] input')?.focus(), 450);
      }
    });

    document.addEventListener('click', async (e) => {
      if (e.target.closest('[data-logout]')) {
        e.preventDefault();
        const ok = await DLV.confirm({
          title: 'تسجيل الخروج',
          text: 'هل تريد الخروج من لوحة الكابتن؟',
          okText: 'خروج',
          danger: true,
          icon: 'box-arrow-right'
        });
        if (ok) {
          stopLocationWatch();
          DLV.logout();
        }
      }
    });

    document.addEventListener('change', async (e) => {
      if (e.target.matches('[data-earnings-preset]')) {
        G.earnings = null;
        return renderEarnings(e.target.value);
      }
      if (e.target.id === 'earnFrom' || e.target.id === 'earnTo') {
        const from = q('#earnFrom')?.value;
        const to = q('#earnTo')?.value;
        if (from && to) renderEarnings('custom', from, to);
      }
    });

    document.addEventListener('submit', async (e) => {
      if (e.target.matches('[data-chat-form]')) return sendChat(e);
      if (e.target.id === 'profileForm') return saveProfile(e);
      if (e.target.id === 'vehicleForm') return saveVehicle(e);
      if (e.target.id === 'passwordForm') return savePassword(e);
      if (e.target.id === 'documentForm') return uploadDocument(e);
    });

    document.addEventListener('dlv:notification', () => pollNotifications());
  }

  function bindSocket() {
    const socket = DLV.connect();
    if (!socket) return;
    socket.on('order:new', (req) => {
      if (!req) return;
      if (G.cap?.online && G.cap?.verified) {
        DLV.toast(`طلب جديد على ${req.vehicle_name || 'موتوسيكل'} — ${cash(req.earning || 0)}`, 'info', 5000);
        refreshDashboard().then(() => {
          if ((location.hash || '').includes('/requests')) renderRequests();
        });
      }
    });
    socket.on('order:taken', (payload) => {
      const id = Number(payload?.id);
      if (!id) return;
      qa(`[data-request-id="${id}"]`).forEach((el) => el.remove());
      refreshDashboard().catch(() => {});
      if ((location.hash || '').includes('/requests') && !q('[data-request-id]')) renderRequests();
    });
    socket.on('order:updated', (payload) => {
      if (!G.trip) return;
      if (Number(payload?.id) !== Number(G.trip.id)) return;
      if (G.trip.status !== 'completed' && G.trip.status !== 'cancelled') {
        clearTimeout(G.routeTimer);
        G.routeTimer = setTimeout(async () => {
          await refreshDashboard().catch(() => {});
          if (G.dash?.current_trip?.id === G.trip.id) renderTrip(G.trip.id);
          else onRoute();
        }, 900);
      }
    });
    socket.on('chat:message', (msg) => {
      if (!msg) return;
      if (G.chatOrderId && Number(msg.order_id) === Number(G.chatOrderId)) {
        appendChatMessage({ ...msg, mine: Number(msg.sender_id) === Number(G.me.id) });
      } else if (Number(msg.sender_id) !== Number(G.me.id)) {
        DLV.toast(`رسالة جديدة من ${msg.sender_name || 'العميل'} 💬`, 'info');
      }
    });
    socket.on('notification', () => refreshDashboard().catch(() => {}));
  }

  async function pollNotifications() {
    try {
      const data = await DLV.get('/api/captain/notifications?limit=1');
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
    setActiveNav(route);
    window.scrollTo(0, 0);
    const v = q('#view');
    if (v) v.innerHTML = loader();

    let run;
    if (route === 'home') run = renderHome;
    else if (route === 'requests') run = renderRequests;
    else if (route === 'trip') run = () => renderTrip(parts[1] ? Number(parts[1]) : null);
    else if (route === 'orders') run = () => renderOrders(query);
    else if (route === 'earnings') run = () => renderEarnings(query.get('preset') || 'week');
    else if (route === 'settlements') run = renderSettlements;
    else if (route === 'reviews') run = renderReviews;
    else if (route === 'notifications') run = renderNotifications;
    else if (route === 'profile') run = renderProfile;
    else run = async () => {
      v.innerHTML = DLV.empty('الصفحة غير موجودة', 'اختر صفحة من القائمة.', 'compass');
    };

    Promise.resolve()
      .then(run)
      .catch(async (err) => {
        if (err && err.status === 401) return;
        setHeader('حدث خطأ', 'حاول مرة أخرى');
        if (v) v.innerHTML = errorBlock(err);
      });
  }

  /* ============================================================
     Online / availability
     ============================================================ */
  async function setOnline(online) {
    try {
      const data = await DLV.post('/api/captain/online', { online });
      G.cap = { ...(G.cap || {}), ...data.captain };
      G.dash = { ...(G.dash || {}), requests_count: online ? await requestsCount() : 0 };
      updateShell();
      DLV.toast(online ? 'بدأت استقبال الطلبات ✅' : 'تم إيقاف استقبال الطلبات', online ? 'success' : 'info');
      if (online) startLocationWatch();
      else if (!G.dash?.current_trip) stopLocationWatch();
      if ((location.hash || '').includes('/home')) renderHome();
      else if ((location.hash || '').includes('/requests')) renderRequests();
      else onRoute();
    } catch (err) {
      DLV.toast(err.message, 'error', 6000);
    }
  }

  async function requestsCount() {
    try {
      const data = await DLV.get('/api/captain/requests');
      return (data.requests || []).length;
    } catch (e) {
      return 0;
    }
  }

  async function setAvailable(available) {
    try {
      await DLV.post('/api/captain/availability', { available });
      G.cap = { ...(G.cap || {}), available };
      updateShell();
      DLV.toast(available ? 'أنت متاح لاستقبال الطلبات' : 'تم إيقاف التوفر مؤقتًا', available ? 'success' : 'info');
      renderHome();
    } catch (err) {
      DLV.toast(err.message, 'error');
    }
  }

  /* ============================================================
     Location
     ============================================================ */
  function startLocationWatch() {
    if (!navigator.geolocation || G.watchId !== null) return;
    G.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        G.lastPos = { lat, lng, at: Date.now() };
        moveCaptainMarker(lat, lng);
        const shouldSend = G.cap?.online || G.dash?.current_trip;
        if (shouldSend && Date.now() - G.lastSentAt > 10000) {
          G.lastSentAt = Date.now();
          DLV.post('/api/captain/location', { lat, lng }).catch(() => {});
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 }
    );
  }

  function stopLocationWatch() {
    if (G.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(G.watchId);
    G.watchId = null;
  }

  function moveCaptainMarker(lat, lng) {
    if (!G.map) return;
    const p = [Number(lat), Number(lng)];
    if (!p.every(Number.isFinite)) return;
    if (G.markers.captain) G.markers.captain.setLatLng(p);
    else G.markers.captain = L.marker(p, { icon: DLV.captainMarkerIcon() }).addTo(G.map).bindPopup('موقعك');
  }

  /* ============================================================
     Home
     ============================================================ */
  async function renderHome() {
    setHeader('لوحة الكابتن', `أهلًا ${String(G.me.name || '').split(' ')[0]} 👋`);
    const data = await refreshDashboard().catch((err) => {
      throw err;
    });
    const cap = data.captain || {};
    const earn = data.earnings || {};
    const current = data.current_trip;
    const recent = data.recent_orders || [];

    q('#view').innerHTML = `
      <div class="page-enter">
        ${!cap.verified ? `<div class="card-soft p-3 mb-3 d-flex align-items-center gap-3" style="border-color:var(--accent);background:var(--accent-light)">
          <i class="bi bi-hourglass-split fs-4" style="color:var(--accent-dark)"></i>
          <div class="flex-grow-1"><b>حسابك قيد المراجعة</b><div class="fs-13">سيتم تفعيل حسابك قريبًا من الإدارة. هتقدر تستقبل الطلبات بعد التفعيل.</div></div>
        </div>` : ''}

        <div class="availability-hero mb-4">
          <div class="d-flex align-items-start justify-content-between gap-3 flex-wrap" style="position:relative;z-index:2">
            <div>
              <span class="avail-pill ${cap.online ? 'on' : 'off'}"><span class="live-dot"></span> ${cap.online ? (cap.available ? 'متاح الآن' : 'مشغول برحلة') : 'غير متصل'}</span>
              <h2 class="mt-3 mb-1">${cap.online ? 'جاهز للانطلاق 🛵' : 'فعّل استقبال الطلبات'}</h2>
              <p class="mb-3">${cap.online ? 'هتوصلك الطلبات المتاحة في منطقتك على طول. خليك قريب من الخريطة.' : 'ابدأ يومك بضغطة واحدة وابدأ استقبال طلبات التوصيل.'}</p>
              <div class="d-flex flex-wrap gap-2">
                ${cap.online
                  ? `<button class="btn ${cap.available ? 'btn-ghost' : 'btn-accent'} rounded-pill px-4" data-set-available="${cap.available ? '0' : '1'}" ${current ? 'disabled' : ''}>
                      <i class="bi bi-toggle-${cap.available ? 'on' : 'off'} me-1"></i> ${cap.available ? 'إيقاف التوفر مؤقتًا' : 'أنا متاح'}
                    </button>
                    <button class="btn btn-ghost rounded-pill" style="color:#fff;border-color:rgba(255,255,255,.3)" data-set-online="0"><i class="bi bi-power me-1"></i> إيقاف الاستقبال</button>`
                  : `<button class="btn btn-accent rounded-pill px-4" data-set-online="1" ${!cap.verified ? 'disabled' : ''}><i class="bi bi-power me-1"></i> تشغيل استقبال الطلبات</button>`}
                <a href="#/requests" class="btn btn-ghost rounded-pill" style="color:#fff;border-color:rgba(255,255,255,.3)">
                  <i class="bi bi-inboxes me-1"></i> الطلبات المتاحة ${data.requests_count ? `<span class="badge-soft danger ms-1">${data.requests_count}</span>` : ''}
                </a>
              </div>
            </div>
            <div class="text-center d-none d-md-block">
              <img src="/assets/img/hero.svg" alt="" style="max-height:170px" class="anim-float-1">
            </div>
          </div>
        </div>

        ${current ? currentTripCard(current) : ''}

        <div class="row g-3 mb-4">
          ${kpi('wallet2', 'أرباح اليوم', money(earn.today), `${earn.today_trips || 0} رحلة مكتملة`, 'brand')}
          ${kpi('calendar-week', 'أرباح الأسبوع', money(earn.week), `${earn.week_trips || 0} رحلة`, 'info')}
          ${kpi('graph-up-arrow', 'أرباح الشهر', money(earn.month), `${earn.month_trips || 0} رحلة`, 'accent')}
          ${kpi('star-fill', 'تقييمك', `${DLV.num(cap.rating_avg).toFixed(1)} <small class="fs-13">/ 5</small>`, `${cap.rating_count || 0} تقييم`, 'brand')}
        </div>

        <div class="row g-3">
          <div class="col-lg-7">
            <div class="card-soft p-3 mb-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <div><h5 class="section-title-sm mb-0">طلبات قريبة منك</h5><small class="text-muted-2 fs-13">${cap.online ? 'اضغط قبول قبل ما حد يسبقك' : 'فعّل الاستقبال لعرض الطلبات'}</small></div>
                <a href="#/requests" class="btn btn-ghost btn-sm">الكل <i class="bi bi-arrow-left"></i></a>
              </div>
              <div data-home-requests>
                ${cap.online ? '<div class="text-center py-4"><span class="spinner-ring dark"></span></div>' : DLV.empty('الاستقبال متوقف', 'شغّل استقبال الطلبات عشان تلاقي رحلات جديدة.', 'power')}
              </div>
            </div>

            <div class="card-soft p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <h5 class="section-title-sm mb-0">آخر الرحلات</h5>
                <a href="#/orders" class="btn btn-ghost btn-sm">السجل</a>
              </div>
              ${recent.length
                ? recent.map((o) => `<a href="#/trip/${o.id}" class="order-card d-block text-reset mb-2">
                    <div class="d-flex justify-content-between align-items-start gap-2">
                      <div class="min-w-0">
                        <div class="order-code">#${esc(o.code)} • ${esc(DLV.timeAgo(o.completed_at || o.created_at))}</div>
                        <div class="fs-13 text-muted-2 line-clamp-1"><i class="bi bi-geo-alt me-1"></i>${esc(o.from_address)} → ${esc(o.to_address)}</div>
                      </div>
                      <div class="text-end flex-shrink-0">
                        <div class="price">${money(o.captain_net ?? o.price)}</div>
                        <div class="fs-13 text-muted-2">${esc(o.status_label || '')}</div>
                      </div>
                    </div>
                  </a>`).join('')
                : DLV.empty('لا توجد رحلات بعد', 'أول رحلة هتظهر هنا بعد الاكتمال.', 'clock-history')}
            </div>
          </div>

          <div class="col-lg-5">
            <div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-person-badge text-brand me-1"></i> بياناتك</h6>
              <div class="d-flex align-items-center gap-3 mb-3">
                ${initialsAvatar(cap)}
                <div class="flex-grow-1 min-w-0">
                  <div class="fw-bold">${esc(cap.name || G.me.name)}</div>
                  <div class="fs-13 text-muted-2">${esc(cap.vehicle_model || cap.vehicle_type || 'موتوسيكل')} • ${esc(cap.plate_number || '—')}</div>
                  <div class="mt-1">${DLV.stars(cap.rating_avg)} <span class="fs-13 text-muted-2">${DLV.num(cap.total_trips)} رحلة</span></div>
                </div>
              </div>
              <div class="kv-line"><span>حالة الحساب</span><span>${cap.verified ? '<span class="badge-soft success">مُفعّل</span>' : '<span class="badge-soft warning">قيد المراجعة</span>'}</span></div>
              <div class="kv-line"><span>التوفر</span><span>${cap.online ? '<span class="badge-soft success">مستقبل طلبات</span>' : '<span class="badge-soft">متوقف</span>'}</span></div>
              <div class="kv-line"><span>مستحقات غير محوّلة</span><span class="text-brand fw-bold">${cash(earn.pending_payout || 0)}</span></div>
              <a href="#/earnings" class="btn btn-ghost w-100 mt-2"><i class="bi bi-wallet2 me-1"></i> تفاصيل الأرباح</a>
            </div>

            <div class="card-soft p-3">
              <h6 class="mb-2"><i class="bi bi-lightbulb text-brand me-1"></i> نصائح للكابتن</h6>
              <ul class="list-clean fs-13 d-grid gap-2">
                <li><i class="bi bi-check2-circle text-brand me-1"></i> اقبل الطلب بسرعة — القبول الأولوية.</li>
                <li><i class="bi bi-check2-circle text-brand me-1"></i> اتصل بالعميل عند الوصول للاستلام.</li>
                <li><i class="bi bi-check2-circle text-brand me-1"></i> حدّث حالة الرحلة أولًا بأول.</li>
                <li><i class="bi bi-check2-circle text-brand me-1"></i> خلّي الموقع مفتوح لتتبع دقيق.</li>
              </ul>
            </div>
          </div>
        </div>
      </div>`;

    if (cap.online) loadHomeRequests();
  }

  function kpi(icon, label, val, sub, tone) {
    return `<div class="col-6 col-xl-3">
      <div class="kpi ${tone || ''}">
        <div class="ico"><i class="bi bi-${icon}"></i></div>
        <div class="lbl">${esc(label)}</div>
        <div class="val">${val}</div>
        <div class="sub">${esc(sub || '')}</div>
      </div>
    </div>`;
  }

  function currentTripCard(o) {
    return `<div class="card-soft p-3 p-md-4 mb-4" style="border-color:var(--brand)">
      <div class="d-flex align-items-start justify-content-between gap-2 flex-wrap mb-2">
        <div>
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <span class="avail-pill on" style="background:var(--brand-light);color:var(--brand)"><span class="live-dot"></span> رحلة نشطة</span>
            ${DLV.statusPill(o.status)}
            <span class="badge-soft">#${esc(o.code)}</span>
          </div>
          <h4 class="mt-2 mb-1">${esc(o.status_label)}</h4>
          <div class="fs-13 text-muted-2">${esc(o.service_name)} • ${esc(o.vehicle_name)}</div>
        </div>
        <div class="text-end"><div class="tiny text-muted-2">صافي الرحلة</div><div class="fw-black fs-4 text-brand">${money(o.captain_net ?? o.price)}</div></div>
      </div>
      <div class="order-route-big mb-3">
        <div class="dots"><span class="d1"></span><span class="ln"></span><span class="d2"></span></div>
        <div class="txt flex-grow-1">
          <div>${esc(o.from_address)}<small>الاستلام</small></div>
          <div class="mt-2">${esc(o.to_address)}<small>التسليم</small></div>
        </div>
      </div>
      <div class="d-flex flex-wrap gap-2">
        <a href="#/trip/${o.id}" class="btn btn-brand rounded-pill px-4"><i class="bi bi-geo-alt-fill me-1"></i> متابعة الرحلة</a>
        ${o.customer?.phone ? `<a href="tel:${attr(o.customer.phone)}" class="btn btn-ghost rounded-pill"><i class="bi bi-telephone me-1"></i> اتصل بالعميل</a>` : ''}
      </div>
    </div>`;
  }

  async function loadHomeRequests() {
    const box = q('[data-home-requests]');
    if (!box) return;
    try {
      const data = await DLV.get('/api/captain/requests');
      G.requests = data.requests || [];
      if (!box.isConnected) return;
      box.innerHTML = G.requests.length
        ? G.requests.slice(0, 3).map((r) => requestCard(r, true)).join('')
        : DLV.empty('لا توجد طلبات متاحة الآن', 'خليك متاح — أول طلب جديد هيظهر هنا فورًا.', 'inboxes');
    } catch (err) {
      if (box.isConnected) box.innerHTML = `<div class="fs-13 text-muted-2 py-2">${esc(err.message)}</div>`;
    }
  }

  /* ============================================================
     Requests
     ============================================================ */
  async function renderRequests() {
    setHeader('الطلبات المتاحة', 'اقبل الطلب المناسب لك وابدأ الرحلة');
    const data = await DLV.get('/api/captain/requests');
    G.requests = data.requests || [];
    const cap = G.cap || {};
    if (G.dash) G.dash.requests_count = G.requests.length;

    q('#view').innerHTML = `
      <div class="page-enter">
        ${!cap.verified ? `<div class="card-soft p-3 mb-3 text-center">
          <div class="empty-ico mb-2"><i class="bi bi-shield-lock"></i></div>
          <h5 class="mb-1">حسابك قيد المراجعة</h5>
          <p class="fs-13 mb-0">انتظر تفعيل الإدارة لحسابك عشان تقدر تستقبل الطلبات.</p>
        </div>` : !cap.online ? `<div class="card-soft p-3 mb-3 text-center">
          <div class="empty-ico mb-2"><i class="bi bi-power"></i></div>
          <h5 class="mb-1">استقبال الطلبات متوقف</h5>
          <p class="fs-13 mb-2">شغّل الاستقبال عشان تظهر لك الطلبات المتاحة في منطقتك.</p>
          <button class="btn btn-brand" data-set-online="1"><i class="bi bi-power me-1"></i> تشغيل الاستقبال</button>
        </div>` : `
          <div class="filter-bar mb-3">
            <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
              <div class="d-flex align-items-center gap-2">
                <span class="chip success"><span class="dot"></span> ${cap.available ? 'متاح الآن' : 'مشغول'}</span>
                <span class="fs-13 text-muted-2">${data.message ? esc(data.message) : `${G.requests.length} طلب متاح`}</span>
              </div>
              <div class="d-flex gap-2">
                <button class="btn btn-ghost btn-sm" data-set-available="${cap.available ? '0' : '1'}" ${G.dash?.current_trip ? 'disabled' : ''}>
                  <i class="bi bi-toggle-${cap.available ? 'on' : 'off'} me-1"></i> ${cap.available ? 'إيقاف التوفر' : 'أنا متاح'}
                </button>
                <button class="btn btn-ghost btn-sm" onclick="location.reload()"><i class="bi bi-arrow-clockwise me-1"></i> تحديث</button>
              </div>
            </div>
          </div>
          <div class="row g-3" data-requests-list>
            ${G.requests.length
              ? G.requests.map((r) => `<div class="col-lg-6">${requestCard(r)}</div>`).join('')
              : `<div class="col-12">${DLV.empty('لا توجد طلبات متاحة الآن', 'هنبلغك أول ما يظهر طلب جديد في منطقتك.', 'inboxes')}</div>`}
          </div>`}
      </div>`;

    updateShell();
    if (G.requests.length) {
      const pts = G.requests.filter((r) => r.from_lat && r.from_lng).map((r) => [Number(r.from_lat), Number(r.from_lng)]);
      if (pts.length) {
        const mapEl = q('#requestsMap');
        if (mapEl) {
          const map = DLV.createMap('#requestsMap', { zoom: 13 });
          pts.forEach((p, i) => {
            L.marker(p, { icon: DLV.pinIcon('pickup') }).addTo(map).bindPopup(`#${esc(G.requests[i].code)} — ${esc(G.requests[i].from_address)}`);
          });
          DLV.fitMap(map, pts);
        }
      }
    }
  }

  function requestCard(r, compact) {
    return `<div class="captain-request mb-2 ${compact ? 'new' : ''}" data-request-id="${r.id}">
      <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
        <div class="min-w-0">
          <div class="order-code">#${esc(r.code)} • ${esc(DLV.timeAgo(r.created_at))}</div>
          <div class="fs-13 text-muted-2">${esc(r.service_name)} • ${esc(r.vehicle_name)}</div>
        </div>
        <div class="earn text-end">${money(r.earning)}<div class="tiny text-muted-2">صافي الرحلة</div></div>
      </div>
      <div class="order-route-big mb-2">
        <div class="dots"><span class="d1"></span><span class="ln"></span><span class="d2"></span></div>
        <div class="txt flex-grow-1">
          <div>${esc(r.from_address)}</div>
          <div class="mt-2">${esc(r.to_address)}</div>
        </div>
      </div>
      <div class="d-flex flex-wrap align-items-center gap-2 fs-13 text-muted-2 mb-2">
        <span><i class="bi bi-signpost-2 me-1"></i>${DLV.num(r.distance_km).toFixed(1)} كم</span>
        <span><i class="bi bi-clock me-1"></i>${DLV.num(r.duration_min)} دقيقة</span>
        <span><i class="bi bi-${DLV.payIcon(r.payment_method)} me-1"></i>${esc(r.payment_method_label)}</span>
        ${r.outside_city ? '<span class="badge-soft warning"><i class="bi bi-exclamation-triangle"></i> خارج النطاق</span>' : ''}
      </div>
      ${r.details ? `<div class="fs-13 mb-2"><i class="bi bi-chat-left-text text-brand me-1"></i>${esc(r.details)}</div>` : ''}
      ${r.to_notes ? `<div class="fs-13 text-muted-2 mb-2"><i class="bi bi-info-circle me-1"></i>${esc(r.to_notes)}</div>` : ''}
      <div class="d-flex gap-2">
        <button class="btn btn-brand flex-grow-1" data-accept-order="${r.id}" ${G.dash?.current_trip ? 'disabled' : ''}>
          <i class="bi bi-check2-circle me-1"></i> قبول الطلب
        </button>
        <a class="btn btn-ghost" href="https://www.google.com/maps/dir/?api=1&destination=${r.from_lat},${r.from_lng}" target="_blank" rel="noopener" title="الاتجاهات"><i class="bi bi-geo-alt"></i></a>
      </div>
    </div>`;
  }

  async function acceptOrder(id, btn) {
    if (!id) return;
    const ok = await DLV.confirm({
      title: 'قبول الطلب',
      text: 'بالقبول هتكون مسؤول عن الرحلة. تأكد إنك قريب من مكان الاستلام.',
      okText: 'قبول',
      icon: 'check2-circle'
    });
    if (!ok) return;
    DLV.btnLoading(btn, true, 'جارٍ القبول');
    try {
      const data = await DLV.post(`/api/captain/orders/${id}/accept`, {});
      DLV.toast('تم قبول الطلب — ابدأ الرحلة 🛵', 'success');
      await refreshDashboard().catch(() => {});
      location.hash = '#/trip/' + data.order.id;
    } catch (err) {
      DLV.toast(err.message, 'error', 6000);
      DLV.btnLoading(btn, false);
    }
  }

  /* ============================================================
     Trip
     ============================================================ */
  async function renderTrip(id) {
    setHeader('الرحلة الحالية', 'تابع التفاصيل وحدّث حالة الرحلة');
    let order;
    let events = [];
    if (!id && G.dash?.current_trip) {
      order = G.dash.current_trip;
      try {
        const data = await DLV.get(`/api/captain/orders/${order.id}`);
        order = data.order;
        events = data.events || [];
      } catch (e) { /* keep dashboard copy */ }
    } else {
      if (!id) {
        await refreshDashboard();
        if (G.dash?.current_trip) return renderTrip(G.dash.current_trip.id);
        q('#view').innerHTML = DLV.empty('لا توجد رحلة نشطة', 'روح للطلبات المتاحة واقبل أول طلب يناسبك.', 'geo-alt') +
          '<div class="text-center mt-2"><a href="#/requests" class="btn btn-brand"><i class="bi bi-inboxes me-1"></i> الطلبات المتاحة</a></div>';
        return;
      }
      const data = await DLV.get(`/api/captain/orders/${id}`);
      order = data.order;
      events = data.events || [];
    }
    if (!order) {
      q('#view').innerHTML = DLV.empty('الطلب غير موجود', 'ربما تم إلغاؤه أو ليس مسندًا إليك.', 'receipt');
      return;
    }
    G.trip = order;
    const active = ['accepted', 'arrived', 'in_progress'].includes(order.status);
    const customer = order.customer || {};

    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-2">
          <a href="#/home" class="btn btn-ghost btn-sm"><i class="bi bi-arrow-right me-1"></i> رجوع</a>
          <div class="d-flex gap-2">
            ${active ? `<button class="btn btn-ghost btn-sm text-danger" data-abandon-order="${order.id}"><i class="bi bi-x-circle me-1"></i> اعتذار عن الطلب</button>` : ''}
            <button class="btn btn-ghost btn-sm" data-copy="${attr(order.code)}" data-copy-label="رقم الطلب"><i class="bi bi-copy me-1"></i> #${esc(order.code)}</button>
          </div>
        </div>

        <div class="card-soft p-3 p-md-4 mb-3">
          <div class="d-flex justify-content-between align-items-start flex-wrap gap-2">
            <div>
              <div class="d-flex align-items-center gap-2 flex-wrap mb-1">
                ${DLV.statusPill(order.status)}
                <span class="badge-soft">#${esc(order.code)}</span>
                <span class="fs-13 text-muted-2">${esc(DLV.timeAgo(order.created_at))}</span>
              </div>
              <h4 class="mb-1">${esc(order.service_name)} <small class="fs-13 text-muted-2">• ${esc(order.vehicle_name)}</small></h4>
              <div class="fs-13 text-muted-2"><i class="bi bi-${DLV.payIcon(order.payment_method)} me-1"></i>${esc(order.payment_method_label)} ${DLV.paymentPill(order.payment_status)}</div>
            </div>
            <div class="text-end"><div class="tiny text-muted-2">صافي الرحلة</div><div class="fw-black fs-3 text-brand">${money(order.captain_net ?? order.price)}</div></div>
          </div>
          ${statusSteps(order)}
        </div>

        <div class="row g-3">
          <div class="col-lg-8">
            <div class="card-soft p-3 mb-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <h6 class="mb-0"><i class="bi bi-map text-brand me-1"></i> خريطة الرحلة</h6>
                ${active ? '<span class="chip success"><span class="dot"></span> تتبع مباشر</span>' : ''}
              </div>
              <div class="map-picker" id="tripMap" style="height:330px"></div>
              <div class="row g-2 mt-2">
                <div class="col-md-6"><div class="mini-stat"><i class="bi bi-signpost-2 text-brand me-1"></i> المسافة <b>${DLV.num(order.distance_km).toFixed(1)} كم</b></div></div>
                <div class="col-md-6"><div class="mini-stat"><i class="bi bi-clock-history text-brand me-1"></i> الوقت المتوقع <b>${DLV.num(order.duration_min)} دقيقة</b></div></div>
              </div>
            </div>

            <div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-signpost-split text-brand me-1"></i> تفاصيل المسار</h6>
              <div class="order-route-big">
                <div class="dots"><span class="d1"></span><span class="ln"></span><span class="d2"></span></div>
                <div class="txt flex-grow-1">
                  <div>${esc(order.from_address)}<small>الاستلام — ${esc(customer.name || 'العميل')}</small></div>
                  <div class="mt-3">${esc(order.to_address)}<small>التسليم ${order.to_phone ? '• ' + esc(order.to_phone) : ''}</small></div>
                </div>
              </div>
              ${order.from_notes || order.to_notes ? `<div class="divider-dashed my-2"></div><div class="fs-13 text-muted-2"><i class="bi bi-chat-left-text me-1"></i>${esc([order.from_notes, order.to_notes].filter(Boolean).join(' • '))}</div>` : ''}
              <div class="d-flex flex-wrap gap-2 mt-3">
                <a class="btn btn-brand btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${order.from_lat},${order.from_lng}"><i class="bi bi-geo-alt me-1"></i> اتجاهات الاستلام</a>
                <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${order.to_lat},${order.to_lng}"><i class="bi bi-flag me-1"></i> اتجاهات التسليم</a>
              </div>
            </div>

            ${order.details || order.package_desc ? `<div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-box-seam text-brand me-1"></i> تفاصيل الطلب</h6>
              ${order.details ? `<p class="fs-13 mb-2">${esc(order.details)}</p>` : ''}
              ${order.package_desc ? `<div class="kv-line"><span>وصف الشحنة</span><span>${esc(order.package_desc)}</span></div>` : ''}
              ${order.package_weight ? `<div class="kv-line"><span>الوزن</span><span>${esc(order.package_weight)}</span></div>` : ''}
            </div>` : ''}

            ${customer.id ? chatPanel() : ''}

            <div class="card-soft p-3">
              <h6 class="mb-3"><i class="bi bi-list-check text-brand me-1"></i> سجل الرحلة</h6>
              <ul class="timeline">
                ${events.length
                  ? events.map((ev) => `<li class="done"><span class="dot"></span><div class="t-title">${esc(ev.text || ev.type)}</div><div class="t-time">${esc(DLV.date(ev.created_at))}</div></li>`).join('')
                  : '<li><span class="dot"></span><div class="t-title">تم قبول الطلب</div></li>'}
              </ul>
            </div>
          </div>

          <div class="col-lg-4">
            <div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-person-fill text-brand me-1"></i> العميل</h6>
              <div class="d-flex align-items-center gap-3 mb-3">
                ${initialsAvatar(customer)}
                <div class="flex-grow-1 min-w-0">
                  <div class="fw-bold">${esc(customer.name || 'العميل')}</div>
                  <div class="fs-13 text-muted-2">${esc(customer.phone || '—')}</div>
                </div>
              </div>
              <div class="d-flex gap-2">
                ${customer.phone ? `<a class="btn btn-brand flex-grow-1" href="tel:${attr(customer.phone)}"><i class="bi bi-telephone-fill me-1"></i> اتصال</a>` : ''}
                ${customer.phone ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/2${attr(String(customer.phone).replace(/\D/g, ''))}"><i class="bi bi-whatsapp"></i></a>` : ''}
                <button class="btn btn-ghost" data-scroll-chat><i class="bi bi-chat-dots"></i></button>
              </div>
            </div>

            ${active ? `<div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-arrow-repeat text-brand me-1"></i> تحديث الحالة</h6>
              <div class="d-grid gap-2">
                ${tripActions(order)}
              </div>
              <div class="help-text mt-2"><i class="bi bi-info-circle"></i> حدّث الحالة فورًا عشان العميل يتابعك بدقة.</div>
            </div>` : `<div class="card-soft p-3 mb-3">
              <div class="text-center py-2">
                <div class="empty-ico mb-2" style="background:color-mix(in srgb,var(--success) 12%,transparent);color:var(--success)"><i class="bi bi-check-circle-fill"></i></div>
                <h6 class="mb-1">${order.status === 'completed' ? 'رحلة مكتملة' : 'الطلب ملغي'}</h6>
                <p class="fs-13 mb-0">${order.status === 'completed' ? `صافي الرحلة ${cash(order.captain_net ?? 0)}` : esc(order.cancel_reason || '')}</p>
              </div>
            </div>`}

            <div class="card-soft p-3">
              <div class="kv-line"><span>طريقة الدفع</span><span>${esc(order.payment_method_label)}</span></div>
              <div class="kv-line"><span>حالة الدفع</span><span>${DLV.paymentPill(order.payment_status)}</span></div>
              <div class="kv-line"><span>قيمة الطلب</span><span>${cash(order.price || 0)}</span></div>
              <div class="kv-line"><span>صافي مستحق لك</span><span class="text-brand fw-bold">${cash(order.captain_net || 0)}</span></div>
              ${order.payment_method === 'cash' ? `<div class="help-text mt-2"><i class="bi bi-cash-stack"></i> حصّل ${cash(order.price || 0)} من العميل نقدًا. مستحقات المنصة تُسوّى عند التحصيل.</div>` : ''}
            </div>
          </div>
        </div>
      </div>`;

    initTripMap(order);
    if (customer.id) loadChat(order.id);
    const socket = DLV.connect();
    socket?.emit('order:join', { orderId: order.id });
    updateShell();
  }

  function statusSteps(o) {
    if (o.status === 'cancelled') {
      return `<div class="alert mt-3 mb-0 d-flex align-items-center gap-2" style="background:color-mix(in srgb,var(--danger) 10%,transparent);color:var(--danger);border:0"><i class="bi bi-x-circle-fill"></i><div><b>الطلب ملغي</b>${o.cancel_reason ? ` — ${esc(o.cancel_reason)}` : ''}</div></div>`;
    }
    const stage = o.status === 'accepted' ? 1 : o.status === 'arrived' ? 2 : o.status === 'in_progress' ? 2 : 3;
    const steps = [
      { icon: 'receipt', label: 'الطلب' },
      { icon: 'person-check-fill', label: 'قبول' },
      { icon: 'truck', label: 'في الطريق' },
      { icon: 'house-check-fill', label: 'تم التسليم' }
    ];
    return `<div class="status-steps mt-3">
      ${steps.map((s, i) => `<div class="st ${i < stage ? 'done' : ''} ${i === stage ? 'current' : ''}"><i class="bi bi-${s.icon}"></i>${s.label}</div>`).join('')}
    </div>`;
  }

  function tripActions(o) {
    if (o.status === 'accepted') {
      return `<button class="btn btn-brand" data-trip-action="arrived" data-order-id="${o.id}"><i class="bi bi-geo-alt-fill me-1"></i> وصلت لمكان الاستلام</button>
        <button class="btn btn-accent" data-trip-action="in_progress" data-order-id="${o.id}"><i class="bi bi-play-fill me-1"></i> بدء الرحلة</button>`;
    }
    if (o.status === 'arrived') {
      return `<button class="btn btn-brand" data-trip-action="in_progress" data-order-id="${o.id}"><i class="bi bi-play-fill me-1"></i> بدء الرحلة والانطلاق</button>`;
    }
    if (o.status === 'in_progress') {
      return `<button class="btn btn-brand" data-trip-action="completed" data-order-id="${o.id}"><i class="bi bi-check2-circle me-1"></i> تم التوصيل</button>`;
    }
    return '';
  }

  async function tripAction_(status, btn) {
    const orderId = Number(btn.dataset.orderId || G.trip?.id);
    if (!orderId) return;
    let delivery_otp = '';
    if (status === 'completed') {
      delivery_otp = await DLV.ask({
        title: 'تأكيد كود التسليم',
        text: 'اطلب كود التسليم من العميل بعد تسليمه الطلب.',
        placeholder: 'اكتب الكود المكوّن من 4 أرقام',
        okText: 'تأكيد الكود',
        rows: 1
      });
      if (!delivery_otp) return;
      if (!/^\d{4}$/.test(delivery_otp)) {
        DLV.toast('كود التسليم يجب أن يكون 4 أرقام.', 'warning');
        return;
      }
    }
    const labels = { arrived: 'تأكيد الوصول للاستلام', in_progress: 'بدء الرحلة', completed: 'إنهاء الرحلة' };
    const ok = await DLV.confirm({
      title: labels[status] || 'تحديث الحالة',
      text: status === 'completed' ? 'تأكد إنك سلّمت الطلب للعميل واستلمت المبلغ (لو الدفع كاش).' : 'تأكيد تحديث حالة الرحلة؟',
      okText: 'تأكيد',
      icon: status === 'completed' ? 'check2-circle' : 'arrow-repeat'
    });
    if (!ok) return;
    DLV.btnLoading(btn, true, 'جارٍ التحديث');
    try {
      const data = await DLV.post(`/api/captain/orders/${orderId}/status`, { status, delivery_otp });
      DLV.toast(
        status === 'completed' ? `تم إنهاء الرحلة — صافي ${cash(data.order.captain_net || 0)} ✅` : 'تم تحديث حالة الرحلة',
        'success',
        5500
      );
      await refreshDashboard().catch(() => {});
      if (status === 'completed') location.hash = '#/home';
      else renderTrip(orderId);
    } catch (err) {
      DLV.toast(err.message, 'error', 6000);
      DLV.btnLoading(btn, false);
    }
  }

  async function abandonOrder(id) {
    const reason = await DLV.ask({
      title: 'الاعتذار عن الطلب',
      text: 'اكتب سبب الاعتذار — هيتم إرجاع الطلب للكباتن الآخرين.',
      placeholder: 'مثال: عطل في الموتوسيكل',
      okText: 'تأكيد الاعتذار',
      rows: 2
    });
    if (reason === null) return;
    try {
      await DLV.post(`/api/captain/orders/${id}/abandon`, { reason: reason || 'اعتذر الكابتن عن الطلب' });
      DLV.toast('تم إرجاع الطلب للكباتن الآخرين', 'info');
      await refreshDashboard().catch(() => {});
      location.hash = '#/home';
    } catch (err) {
      DLV.toast(err.message, 'error');
    }
  }

  function initTripMap(o) {
    const el = q('#tripMap');
    if (!el) return;
    G.map = DLV.createMap('#tripMap', { zoom: 14 });
    G.markers = {};
    if (!G.map) return;
    const pts = [];
    const from = [Number(o.from_lat), Number(o.from_lng)];
    const to = [Number(o.to_lat), Number(o.to_lng)];
    if (from.every(Number.isFinite)) {
      G.markers.from = L.marker(from, { icon: DLV.pinIcon('pickup') }).addTo(G.map).bindPopup('مكان الاستلام');
      pts.push(from);
    }
    if (to.every(Number.isFinite)) {
      G.markers.to = L.marker(to, { icon: DLV.pinIcon('dropoff') }).addTo(G.map).bindPopup('مكان التسليم');
      pts.push(to);
    }
    if (pts.length === 2) L.polyline(pts, { color: '#0E7C66', weight: 4, dashArray: '7 7', opacity: 0.85 }).addTo(G.map);
    if (G.lastPos) {
      moveCaptainMarker(G.lastPos.lat, G.lastPos.lng);
      pts.push([G.lastPos.lat, G.lastPos.lng]);
    }
    DLV.fitMap(G.map, pts);
    setTimeout(() => G.map?.invalidateSize(), 300);
  }

  /* ============================================================
     Orders history
     ============================================================ */
  async function renderOrders(query) {
    setHeader('سجل الرحلات', 'كل رحلاتك المكتملة والملغية');
    const state = { page: 1, status: query.get('status') || '', total: 0, items: [], loading: false };
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="filter-bar mb-3">
          <div class="status-tabs" data-order-filters>
            ${[['', 'الكل'], ['completed', 'مكتملة'], ['cancelled', 'ملغية'], ['in_progress', 'جارية']]
              .map(([k, l]) => `<button type="button" class="${state.status === k ? 'active' : ''}" data-filter="${k}">${l}</button>`).join('')}
          </div>
        </div>
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="fs-13 text-muted-2" data-orders-count>—</span>
          <a href="#/requests" class="btn btn-brand btn-sm"><i class="bi bi-inboxes me-1"></i> الطلبات المتاحة</a>
        </div>
        <div data-orders-list></div>
        <div class="text-center mt-3"><button class="btn btn-ghost d-none" data-more>تحميل المزيد</button></div>
      </div>`;

    const list = q('[data-orders-list]');
    const more = q('[data-more]');
    const countEl = q('[data-orders-count]');

    async function load(reset) {
      if (state.loading) return;
      state.loading = true;
      if (reset) { state.page = 1; state.items = []; }
      if (reset) list.innerHTML = '<div class="text-center py-4"><span class="spinner-ring dark"></span></div>';
      try {
        const params = new URLSearchParams({ page: state.page, limit: 15 });
        if (state.status) params.set('status', state.status);
        const data = await DLV.get('/api/captain/orders?' + params.toString());
        state.items = reset ? data.orders : state.items.concat(data.orders);
        state.total = data.total;
        state.loading = false;
        countEl.textContent = `${data.total} رحلة`;
        list.innerHTML = state.items.length
          ? state.items.map((o) => `<a href="#/trip/${o.id}" class="order-card d-block text-reset mb-2">
              <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                <div class="min-w-0">
                  <div class="order-code">#${esc(o.code)} • ${esc(DLV.date(o.completed_at || o.created_at))}</div>
                  <div class="fs-13 text-muted-2">${esc(o.service_name)} • ${esc(o.vehicle_name)}</div>
                </div>
                <div class="text-end flex-shrink-0">${DLV.statusPill(o.status)}<div class="price mt-1">${money(o.captain_net ?? o.price)}</div></div>
              </div>
              <div class="route-line">
                <div class="route-dots"><span></span><span></span></div>
                <div class="route-text">
                  <div>${esc(o.from_address)}</div>
                  <div>${esc(o.to_address)}</div>
                </div>
              </div>
              <div class="d-flex justify-content-between mt-2 pt-2 fs-13 text-muted-2" style="border-top:1px dashed var(--line)">
                <span><i class="bi bi-signpost-2 me-1"></i>${DLV.num(o.distance_km).toFixed(1)} كم</span>
                <span><i class="bi bi-${DLV.payIcon(o.payment_method)} me-1"></i>${esc(o.payment_method_label)}</span>
              </div>
            </a>`).join('')
          : DLV.empty('لا توجد رحلات', 'هتلاقي كل رحلاتك هنا بعد ما تكملها.', 'clock-history');
        more.classList.toggle('d-none', state.items.length >= state.total);
      } catch (err) {
        state.loading = false;
        list.innerHTML = errorBlock(err);
      }
    }

    q('[data-order-filters]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      state.status = b.dataset.filter;
      qa('[data-filter]').forEach((x) => x.classList.toggle('active', x === b));
      load(true);
    });
    more.addEventListener('click', () => { state.page++; load(false); });
    await load(true);
  }

  /* ============================================================
     Earnings
     ============================================================ */
  async function renderEarnings(preset = 'week', from, to) {
    setHeader('الأرباح', 'صافي أرباحك من الرحلات المكتملة');
    const params = new URLSearchParams({ preset });
    if (preset === 'custom' && from && to) { params.set('from', from); params.set('to', to); }
    const data = await DLV.get('/api/captain/earnings?' + params.toString());
    G.earnings = data;
    const s = data.summary || {};
    const days = data.days || [];
    const orders = data.orders || [];
    const inPreset = PRESETS.map(([k, l]) => [k, l]).find(([k]) => k === preset);

    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="earnings-big mb-4">
          <div class="d-flex align-items-start justify-content-between flex-wrap gap-3" style="position:relative;z-index:2">
            <div>
              <div class="tiny" style="color:rgba(255,255,255,.6)">صافي الأرباح — ${esc(inPreset ? inPreset[1] : `من ${esc(data.range.start)} إلى ${esc(data.range.end)}`)}</div>
              <div class="amt mt-2">${DLV.money(s.net || 0)} <small>${esc(DLV.settings.currency || 'ج.م')}</small></div>
              <div class="sub mt-1">${s.trips || 0} رحلة مكتملة في الفترة</div>
            </div>
            <div class="text-end">
              <div class="badge-soft success mb-2"><i class="bi bi-check-circle"></i> صافي مستحق</div>
              <div class="tiny" style="color:rgba(255,255,255,.6)">مستحقات غير محوّلة</div>
              <div class="fw-black fs-4">${cash(s.pending_payout || 0)}</div>
            </div>
          </div>
        </div>

        <div class="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-2">
          <div class="pill-tabs">
            ${PRESETS.map(([k, l]) => `<button type="button" class="${preset === k ? 'active' : ''}" data-earnings-preset="${k}">${l}</button>`).join('')}
          </div>
          <div class="d-flex gap-2 align-items-center">
            <input type="date" class="form-control form-control-sm" id="earnFrom" value="${attr(data.range.start)}" style="max-width:150px">
            <span class="text-muted-2 tiny">إلى</span>
            <input type="date" class="form-control form-control-sm" id="earnTo" value="${attr(data.range.end)}" style="max-width:150px">
          </div>
        </div>

        <div class="row g-3 mb-4">
          ${kpi('wallet2', 'إجمالي صافي', money(s.net || 0), `${s.trips || 0} رحلة`, 'brand')}
          ${kpi('cash-stack', 'كاش محصّل', money(s.cash_net || 0), 'من الطلبات النقدية', 'accent')}
          ${kpi('credit-card', 'تحويلات', money(s.online_net || 0), 'طلبات مدفوعة أونلاين', 'info')}
          ${kpi('clock-history', 'مستحقات معلّقة', money(s.pending_payout || 0), 'بانتظار التسوية', 'brand')}
        </div>

        <div class="row g-3">
          <div class="col-lg-7">
            <div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-bar-chart-line text-brand me-1"></i> صافي الأرباح يوميًا</h6>
              <div class="chart-box" style="height:240px"><canvas id="earnChart"></canvas></div>
            </div>
            <div class="card-soft p-3">
              <h6 class="mb-2"><i class="bi bi-receipt text-brand me-1"></i> تفاصيل الأيام</h6>
              <div class="table-responsive">
                <table class="table table-modern align-middle mb-0">
                  <thead><tr><th>اليوم</th><th>الرحلات</th><th>الصافي</th></tr></thead>
                  <tbody>
                    ${days.length
                      ? days.map((d) => `<tr><td>${esc(d.day)}</td><td>${d.trips}</td><td class="fw-bold text-brand">${cash(d.net)}</td></tr>`).join('')
                      : '<tr><td colspan="3" class="text-center text-muted-2 py-3">لا توجد أرباح في الفترة المحددة</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="col-lg-5">
            <div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-info-circle text-brand me-1"></i> طريقة التسوية</h6>
              <p class="fs-13 mb-2">الأرباح هنا هي <b>صافي مستحقاتك</b>. تسويات الكاش والتحويلات بتتم مع الإدارة بشكل دوري.</p>
              <ul class="list-clean fs-13 d-grid gap-2">
                <li><i class="bi bi-cash-stack text-brand me-1"></i> الكاش اللي بتحصله: يُسوّى مع الإدارة.</li>
                <li><i class="bi bi-credit-card text-brand me-1"></i> الطلبات المدفوعة أونلاين: بتتحول لك كاملة.</li>
                <li><i class="bi bi-shield-check text-brand me-1"></i> كل تسوية بتظهر في صفحة التسويات.</li>
              </ul>
              <a href="#/settlements" class="btn btn-ghost w-100 mt-2"><i class="bi bi-cash-coin me-1"></i> تسوياتي</a>
            </div>
            <div class="card-soft p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <h6 class="mb-0"><i class="bi bi-list-check text-brand me-1"></i> رحلات الفترة</h6>
                <span class="fs-13 text-muted-2">${orders.length}</span>
              </div>
              ${orders.length
                ? orders.slice().reverse().slice(0, 12).map((o) => `<a href="#/trip/${o.id}" class="d-flex align-items-center justify-content-between gap-2 py-2 text-reset" style="border-bottom:1px solid var(--line)">
                    <div class="min-w-0"><div class="fs-13 fw-bold line-clamp-1">#${esc(o.code)} • ${esc(o.from_address)}</div><div class="tiny text-muted-2">${esc(DLV.date(o.completed_at || o.created_at))}</div></div>
                    <div class="text-nowrap fs-13 fw-bold text-brand">${cash(o.captain_net || 0)}</div>
                  </a>`).join('')
                : '<p class="fs-13 text-muted-2 mb-0">لا توجد رحلات في الفترة.</p>'}
            </div>
          </div>
        </div>
      </div>`;

    const canvas = q('#earnChart');
    if (canvas) {
      const labels = days.length ? days.map((d) => String(d.day).slice(5)) : ['—'];
      const values = days.length ? days.map((d) => Number(d.net) || 0) : [0];
      requestAnimationFrame(() => DLV.barChart(canvas, labels, values));
    }
  }

  /* ============================================================
     Settlements
     ============================================================ */
  async function renderSettlements() {
    setHeader('التسويات', 'مستحقاتك والتحويلات التي تمت');
    const data = await DLV.get('/api/captain/settlements');
    const rows = data.settlements || [];
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="row g-3 mb-4">
          ${kpi('clock-history', 'مستحقات معلّقة', money(data.pending_payout || 0), 'بانتظار تسوية الإدارة', 'brand')}
          ${kpi('check-circle', 'تسويات مدفوعة', money(rows.filter((r) => r.status === 'paid').reduce((a, r) => a + Number(r.amount || 0), 0)), `${rows.filter((r) => r.status === 'paid').length} تسوية`, 'info')}
        </div>
        <div class="card-soft p-3">
          <div class="d-flex align-items-center justify-content-between mb-2">
            <h6 class="mb-0"><i class="bi bi-cash-coin text-brand me-1"></i> سجل التسويات</h6>
            <span class="fs-13 text-muted-2">${rows.length} تسوية</span>
          </div>
          <div class="table-responsive">
            <table class="table table-modern align-middle mb-0">
              <thead><tr><th>الفترة</th><th>الرحلات</th><th>المبلغ</th><th>الطريقة</th><th>الحالة</th></tr></thead>
              <tbody>
                ${rows.length
                  ? rows.map((r) => `<tr>
                      <td class="nowrap"><div class="fs-13">${esc(String(r.period_start || '').slice(0, 10))}</div><div class="tiny text-muted-2">إلى ${esc(String(r.period_end || '').slice(0, 10))}</div></td>
                      <td>${r.orders_count || 0}</td>
                      <td class="fw-bold text-brand nowrap">${cash(r.amount || 0)}</td>
                      <td>${esc(r.method === 'cash' ? 'كاش' : 'تحويل')}</td>
                      <td>${settlePill(r.status)}</td>
                    </tr>`).join('')
                  : '<tr><td colspan="5" class="text-center text-muted-2 py-4">لا توجد تسويات بعد — أول تسوية هتظهر هنا.</td></tr>'}
              </tbody>
            </table>
          </div>
          <div class="help-text mt-3"><i class="bi bi-info-circle"></i> تسويات التحويل بتتم لصافي أرباحك. أي ملاحظة تواصل مع الدعم.</div>
        </div>
      </div>`;
  }

  function settlePill(status) {
    const map = {
      paid: ['success', 'تم التحويل', 'check-circle-fill'],
      pending: ['warning', 'قيد التنفيذ', 'clock-history'],
      cancelled: ['danger', 'ملغية', 'x-circle']
    };
    const m = map[status] || ['info', status, 'circle'];
    return `<span class="badge-soft ${m[0]}"><i class="bi bi-${m[2]}"></i> ${esc(m[1])}</span>`;
  }

  /* ============================================================
     Reviews
     ============================================================ */
  async function renderReviews() {
    setHeader('التقييمات', 'رأي العملاء في رحلاتك');
    const data = await DLV.get('/api/captain/reviews?limit=30');
    const rows = data.reviews || [];
    const s = data.summary || {};
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="card-soft p-4 mb-3">
          <div class="row align-items-center g-3">
            <div class="col-md-4 text-center">
              <div class="rating-big">${DLV.num(s.avg).toFixed(1)}</div>
              ${DLV.stars(s.avg)}
              <div class="fs-13 text-muted-2 mt-1">${s.count || 0} تقييم</div>
            </div>
            <div class="col-md-8">
              <div class="d-flex align-items-start gap-3">
                <div class="empty-ico" style="background:var(--brand-light);color:var(--brand)"><i class="bi bi-star-fill"></i></div>
                <div>
                  <h5 class="mb-1">تقييمك يهمنا</h5>
                  <p class="fs-13 mb-0">الالتزام بالوقت والتواصل الجيد بيرفع تقييمك ويزوّد طلباتك. استمر 👌</p>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="row g-3">
          ${rows.length
            ? rows.map((r) => `<div class="col-lg-6"><div class="review-card h-100">
                <div class="d-flex align-items-center gap-2 mb-2">
                  <span class="avatar sm">${esc(DLV.initials(r.customer_name))}</span>
                  <div class="flex-grow-1"><div class="fw-bold fs-13">${esc(r.customer_name || 'عميل')}</div><div class="tiny text-muted-2">${esc(DLV.date(r.created_at))}</div></div>
                  ${DLV.stars(r.rating)}
                </div>
                <p class="quote mb-0">${esc(r.comment || 'بدون تعليق')}</p>
              </div></div>`).join('')
            : `<div class="col-12">${DLV.empty('لا توجد تقييمات بعد', 'أكمل رحلاتك وهتلاقي تقييمات العملاء هنا.', 'star')}</div>`}
        </div>
      </div>`;
  }

  /* ============================================================
     Notifications
     ============================================================ */
  async function renderNotifications() {
    setHeader('الإشعارات', 'آخر التحديثات على رحلاتك');
    const data = await DLV.get('/api/captain/notifications?limit=50');
    updateBadges(data.unread);
    const rows = data.notifications || [];
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <span class="fs-13 text-muted-2">${rows.length ? `${rows.length} إشعار` : ''} ${data.unread ? `• ${data.unread} غير مقروء` : ''}</span>
          <button class="btn btn-ghost btn-sm" data-mark-all ${data.unread ? '' : 'disabled'}><i class="bi bi-check2-all me-1"></i> تعليم الكل كمقروء</button>
        </div>
        <div data-notifs>
          ${rows.length
            ? rows.map((n) => `<a href="${n.link ? attr(n.link) : '#'}" class="notif-item text-reset ${n.read_at ? '' : 'unread'}" data-notif-id="${n.id}">
                <div class="ico"><i class="bi bi-${notifIcon(n.type)}"></i></div>
                <div class="flex-grow-1 min-w-0">
                  <h6>${esc(n.title)}</h6>
                  ${n.body ? `<p class="text-muted-2">${esc(n.body)}</p>` : ''}
                  <time>${esc(DLV.timeAgo(n.created_at))}</time>
                </div>
                ${n.read_at ? '' : '<span class="live-dot text-brand align-self-center" style="color:var(--brand)"></span>'}
              </a>`).join('')
            : DLV.empty('لا توجد إشعارات', 'تحديثات الرحلات والمستحقات هتظهر هنا.', 'bell')}
        </div>
      </div>`;

    q('[data-mark-all]')?.addEventListener('click', async () => {
      try {
        await DLV.post('/api/captain/notifications/read', {});
        renderNotifications();
      } catch (e) {
        DLV.toast(e.message, 'error');
      }
    });

    q('[data-notifs]')?.addEventListener('click', async (e) => {
      const item = e.target.closest('[data-notif-id]');
      if (!item) return;
      try {
        await DLV.post('/api/captain/notifications/read', { id: Number(item.dataset.notifId) });
      } catch (err) { /* ignore */ }
      pollNotifications();
    });
  }

  function notifIcon(type) {
    return {
      order: 'receipt-cutoff',
      success: 'check-circle-fill',
      warning: 'exclamation-triangle-fill',
      money: 'cash-coin',
      message: 'chat-dots-fill',
      info: 'info-circle-fill',
      captain: 'scooter',
      customer: 'person-plus-fill',
      payment: 'credit-card-2-front-fill'
    }[type] || 'bell-fill';
  }

  /* ============================================================
     Chat
     ============================================================ */
  function chatPanel() {
    return `<div class="card-soft p-3 mb-3" id="chatPanel">
      <div class="d-flex align-items-center justify-content-between mb-2">
        <h6 class="mb-0"><i class="bi bi-chat-dots text-brand me-1"></i> محادثة مع العميل</h6>
        <span class="chip success small"><span class="dot"></span> مباشر</span>
      </div>
      <div class="chat-panel">
        <div class="chat-body" data-chat-body><div class="chat-empty">جارٍ تحميل الرسائل…</div></div>
        <form class="chat-input" data-chat-form>
          <input class="form-control" maxlength="1500" placeholder="اكتب رسالتك للعميل…" autocomplete="off">
          <button class="btn btn-brand" type="submit" aria-label="إرسال"><i class="bi bi-send-fill"></i></button>
        </form>
      </div>
      <div class="tiny text-muted-2 mt-2"><i class="bi bi-shield-lock me-1"></i> المحادثة خاصة بينك وبين العميل.</div>
    </div>`;
  }

  async function loadChat(orderId) {
    G.chatOrderId = orderId;
    const body = q('[data-chat-body]');
    try {
      const data = await DLV.get(`/api/chat/${orderId}/messages`);
      if (G.chatOrderId !== orderId || !body) return;
      body.innerHTML = '';
      if (!data.messages.length) {
        body.innerHTML = '<div class="chat-empty"><i class="bi bi-chat-heart d-block fs-3 mb-1"></i>ابدأ المحادثة مع العميل</div>';
      } else {
        data.messages.forEach((m) => appendChatMessage({ ...m, mine: m.mine || Number(m.sender_id) === Number(G.me.id) }, false));
      }
      body.scrollTop = body.scrollHeight;
    } catch (e) {
      if (body) body.innerHTML = '<div class="chat-empty">تعذر تحميل الرسائل.</div>';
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
    const form = e.target;
    const input = form.querySelector('input');
    const body = String(input.value || '').trim();
    if (!body || !G.chatOrderId) return;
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
     Profile
     ============================================================ */
  async function renderProfile() {
    setHeader('الملف الشخصي', 'بياناتك وبيانات مركبتك');
    if (!G.dash) await refreshDashboard();
    const cap = G.cap || {};
    const earn = G.dash?.earnings || {};
    let documents = [];
    try { documents = (await DLV.get('/api/captain/documents')).documents || []; } catch (e) { /* يظهر النموذج حتى لو تعذر التحميل */ }
    q('#view').innerHTML = `
      <div class="page-enter">
        <div class="row g-3">
          <div class="col-lg-4">
            <div class="card-soft p-4 text-center mb-3">
              <div class="avatar lg mx-auto mb-2">${esc(DLV.initials(G.me.name))}</div>
              <h5 class="mb-1">${esc(G.me.name)}</h5>
              <div class="text-muted-2 fs-13">${esc(G.me.phone)}</div>
              <div class="mt-2 d-flex justify-content-center gap-2 flex-wrap">
                ${cap.verified ? '<span class="chip success"><i class="bi bi-patch-check-fill"></i> حساب موثّق</span>' : '<span class="chip accent"><i class="bi bi-hourglass-split"></i> قيد المراجعة</span>'}
                <span class="chip"><i class="bi bi-star-fill" style="color:var(--accent)"></i> ${DLV.num(cap.rating_avg).toFixed(1)}</span>
              </div>
              <div class="row g-2 mt-3">
                <div class="col-6"><div class="mini-stat text-center"><div class="fw-black fs-5">${DLV.num(cap.total_trips)}</div><div class="tiny text-muted-2">رحلة</div></div></div>
                <div class="col-6"><div class="mini-stat text-center"><div class="fw-black fs-5 text-brand">${DLV.money(earn.total || 0)}</div><div class="tiny text-muted-2">صافي إجمالي</div></div></div>
              </div>
            </div>
            <div class="card-soft p-3 mb-3">
              <h6 class="mb-2"><i class="bi bi-person-vcard text-brand me-1"></i> بيانات المركبة</h6>
              <div class="kv-line"><span>النوع</span><span>${esc(cap.vehicle_type || '—')}</span></div>
              <div class="kv-line"><span>الموديل</span><span>${esc(cap.vehicle_model || '—')}</span></div>
              <div class="kv-line"><span>اللون</span><span>${esc(cap.vehicle_color || '—')}</span></div>
              <div class="kv-line"><span>اللوحة</span><span>${esc(cap.plate_number || '—')}</span></div>
              <div class="kv-line"><span>الرخصة</span><span>${esc(cap.license_number || '—')}</span></div>
            </div>
            <div class="card-soft p-3">
              <button class="btn btn-ghost w-100 mb-2 d-flex align-items-center gap-2" data-theme-toggle><i class="bi bi-moon-stars-fill"></i> تبديل الوضع</button>
              <a class="btn btn-ghost w-100 mb-2 d-flex align-items-center gap-2" href="#/notifications"><i class="bi bi-bell"></i> الإشعارات</a>
              <button class="btn btn-ghost w-100 text-danger d-flex align-items-center gap-2" data-logout><i class="bi bi-box-arrow-right"></i> تسجيل الخروج</button>
            </div>
          </div>

          <div class="col-lg-8">
            <div class="card-soft p-3 p-md-4 mb-3">
              <h5 class="mb-1">البيانات الشخصية</h5>
              <p class="fs-13 mb-3">خلّي بياناتك محدثة عشان الإدارة تقدر تتواصل معاك.</p>
              <form id="profileForm" class="row g-2">
                <div class="col-md-6"><label class="form-label fs-13">الاسم بالكامل</label><input class="form-control" name="name" value="${attr(G.me.name)}" required></div>
                <div class="col-md-6"><label class="form-label fs-13">رقم الهاتف</label><input class="form-control" value="${attr(G.me.phone)}" disabled></div>
                <div class="col-md-6"><label class="form-label fs-13">البريد الإلكتروني</label><input class="form-control" name="email" type="email" value="${attr(G.me.email || '')}" placeholder="اختياري"></div>
                <div class="col-md-6"><label class="form-label fs-13">المدينة / المنطقة</label><input class="form-control" name="city" value="${attr(G.me.city || DLV.settings.default_city || '')}"></div>
                <div class="col-12"><label class="form-label fs-13">العنوان</label><textarea class="form-control" name="address" rows="2">${esc(G.me.address || '')}</textarea></div>
                <div class="col-12 text-end mt-2"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ البيانات</button></div>
              </form>
            </div>

            <div class="card-soft p-3 p-md-4 mb-3">
              <h5 class="mb-1"><i class="bi bi-file-earmark-lock2 text-brand me-1"></i> مستندات التوثيق</h5>
              <p class="fs-13 mb-3">ارفع صورة واضحة أو PDF لكل مستند. الإدارة تراجع الملفات قبل تفعيل استقبال الطلبات.</p>
              <div class="d-grid gap-2 mb-3">
                ${documents.length ? documents.map((d) => `<div class="d-flex align-items-center justify-content-between gap-2 p-2 rounded-3" style="background:var(--surface-2)">
                  <span class="fs-13"><i class="bi bi-file-earmark-text text-brand me-1"></i>${esc(documentLabel(d.type))}</span>
                  <span class="chip ${d.status === 'verified' ? 'success' : d.status === 'rejected' ? 'danger' : 'accent'}">${esc(documentStatus(d.status))}</span>
                </div>`).join('') : '<div class="help-text">لم ترفع مستندات بعد.</div>'}
              </div>
              <form id="documentForm" class="row g-2" enctype="multipart/form-data">
                <div class="col-md-5"><select class="form-select" name="type" required>
                  <option value="">اختر نوع المستند</option>
                  <option value="national_id">البطاقة الشخصية</option>
                  <option value="criminal_record">صحيفة الحالة الجنائية</option>
                  <option value="driving_license">رخصة القيادة</option>
                  <option value="vehicle_license">رخصة المركبة</option>
                  <option value="vehicle_photo">صورة المركبة</option>
                  <option value="selfie">صورة شخصية</option>
                </select></div>
                <div class="col-md-5"><input class="form-control" type="file" name="file" accept="image/png,image/jpeg,image/webp,application/pdf" required></div>
                <div class="col-md-2"><button class="btn btn-brand w-100" type="submit"><i class="bi bi-upload"></i> رفع</button></div>
              </form>
            </div>

            <div class="card-soft p-3 p-md-4 mb-3">
              <h5 class="mb-1">بيانات المركبة</h5>
              <p class="fs-13 mb-3">أي تعديل على المركبة يحتاج مراجعة الإدارة.</p>
              <form id="vehicleForm" class="row g-2">
                <div class="col-md-6"><label class="form-label fs-13">نوع المركبة</label>
                  <select class="form-select" name="vehicle_type">
                    ${['motorcycle', 'bike', 'tuktuk', 'tricycle'].map((k) => `<option value="${k}" ${cap.vehicle_type === k ? 'selected' : ''}>${k === 'motorcycle' ? 'موتوسيكل' : k === 'bike' ? 'دراجة' : k === 'tuktuk' ? 'توك توك' : 'تروسيكل'}</option>`).join('')}
                  </select>
                </div>
                <div class="col-md-6"><label class="form-label fs-13">موديل المركبة</label><input class="form-control" name="vehicle_model" value="${attr(cap.vehicle_model || '')}"></div>
                <div class="col-md-6"><label class="form-label fs-13">اللون</label><input class="form-control" name="vehicle_color" value="${attr(cap.vehicle_color || '')}"></div>
                <div class="col-md-6"><label class="form-label fs-13">رقم اللوحة</label><input class="form-control" name="plate_number" value="${attr(cap.plate_number || '')}"></div>
                <div class="col-12"><label class="form-label fs-13">نبذة عنك</label><textarea class="form-control" name="bio" rows="2" placeholder="خبرتك في التوصيل…">${esc(cap.bio || '')}</textarea></div>
                <div class="col-12 text-end mt-2"><button class="btn btn-ghost" type="submit"><i class="bi bi-check2 me-1"></i> حفظ بيانات المركبة</button></div>
              </form>
            </div>

            <div class="card-soft p-3 p-md-4">
              <h5 class="mb-1">تغيير كلمة المرور</h5>
              <p class="fs-13 mb-3">حافظ على أمان حسابك بكلمة مرور قوية.</p>
              <form id="passwordForm" class="row g-2">
                <div class="col-md-4"><label class="form-label fs-13">كلمة المرور الحالية</label><input class="form-control" name="current_password" type="password" required></div>
                <div class="col-md-4"><label class="form-label fs-13">الجديدة</label><input class="form-control" name="new_password" type="password" minlength="6" required></div>
                <div class="col-md-4"><label class="form-label fs-13">تأكيد الجديدة</label><input class="form-control" name="confirm_password" type="password" minlength="6" required></div>
                <div class="col-12 text-end mt-2"><button class="btn btn-ghost" type="submit"><i class="bi bi-shield-lock me-1"></i> تحديث كلمة المرور</button></div>
              </form>
            </div>
          </div>
        </div>
      </div>`;
  }

  function documentLabel(type) {
    return {
      national_id: 'البطاقة الشخصية',
      criminal_record: 'صحيفة الحالة الجنائية',
      driving_license: 'رخصة القيادة',
      vehicle_license: 'رخصة المركبة',
      vehicle_photo: 'صورة المركبة',
      selfie: 'صورة شخصية'
    }[type] || type || 'مستند';
  }

  function documentStatus(status) {
    return { verified: 'معتمد', rejected: 'مرفوض', pending: 'قيد المراجعة' }[status] || status || '—';
  }

  async function uploadDocument(e) {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('[type=submit]');
    const body = new FormData(form);
    DLV.btnLoading(btn, true, 'جارٍ الرفع');
    try {
      await DLV.api('/api/captain/documents', { method: 'POST', body });
      DLV.toast('تم رفع المستند وإرساله للمراجعة ✅', 'success');
      await renderProfile();
    } catch (err) {
      DLV.toast(err.message, 'error', 6000);
      DLV.btnLoading(btn, false);
    }
  }

  async function saveProfile(e) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const btn = e.target.querySelector('[type=submit]');
    DLV.btnLoading(btn, true, 'جارٍ الحفظ');
    try {
      const res = await DLV.patch('/api/auth/me', fd);
      G.me = { ...G.me, ...res.user };
      DLV.me = G.me;
      applyShell();
      DLV.toast('تم تحديث بياناتك ✅', 'success');
    } catch (err) {
      DLV.toast(err.message, 'error');
    } finally {
      DLV.btnLoading(btn, false);
    }
  }

  async function saveVehicle(e) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const btn = e.target.querySelector('[type=submit]');
    DLV.btnLoading(btn, true, 'جارٍ الحفظ');
    try {
      await DLV.patch('/api/auth/me', fd);
      await refreshDashboard();
      DLV.toast('تم حفظ بيانات المركبة ✅', 'success');
      renderProfile();
    } catch (err) {
      DLV.toast(err.message, 'error');
      DLV.btnLoading(btn, false);
    }
  }

  async function savePassword(e) {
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
  }

  DLV.ready(boot);
})();
