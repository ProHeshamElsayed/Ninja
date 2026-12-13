/* ============================================================
   لوحة التحكم الإدارية — NINJA Admin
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
    dash: null,
    settings: null,
    captainsList: null,
    audienceUsers: null,
    logsPage: 1,
    logsAction: ''
  };

  const ORDER_TABS = [
    ['', 'الكل'],
    ['active', 'النشطة'],
    ['pending', 'بانتظار كابتن'],
    ['accepted', 'مقبول'],
    ['arrived', 'وصل'],
    ['in_progress', 'جاري التوصيل'],
    ['completed', 'مكتمل'],
    ['cancelled', 'ملغي']
  ];

  const PRESETS = [
    ['today', 'اليوم'],
    ['week', 'الأسبوع'],
    ['month', 'الشهر'],
    ['year', 'السنة']
  ];

  const CONTACT_STATUS = {
    new: ['danger', 'جديدة'],
    read: ['info', 'مقروءة'],
    replied: ['success', 'تم الرد'],
    closed: ['', 'مغلقة']
  };

  const SETTLE_STATUS = {
    pending: ['warning', 'قيد التنفيذ'],
    paid: ['success', 'مدفوعة'],
    cancelled: ['danger', 'ملغية']
  };

  /* ============================================================
     أدوات مساعدة
     ============================================================ */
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
    const raw = (location.hash || '#/dashboard').replace(/^#\/?/, '');
    const [path, qs] = raw.split('?');
    return {
      parts: path.split('/').filter(Boolean).map(decodeURIComponent),
      query: new URLSearchParams(qs || '')
    };
  }

  function go(hash) {
    if (location.hash === hash) onRoute();
    else location.hash = hash;
  }

  function setActiveNav(route) {
    qa('[data-nav]').forEach((a) => {
      const val = String(a.dataset.nav || '').replace(/^#\//, '').split('?')[0];
      a.classList.toggle('active', val === route);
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

  function kpi(icon, label, value, sub, tone) {
    return `<div class="kpi ${tone || ''}">
      <div class="d-flex align-items-start justify-content-between mb-2">
        <div class="ico"><i class="bi bi-${icon}"></i></div>
      </div>
      <div class="lbl">${esc(label)}</div>
      <div class="val">${value}</div>
      <div class="sub">${esc(sub || '')}</div>
    </div>`;
  }

  function avatarOf(name, cls) {
    return `<span class="avatar ${cls || ''}">${esc(DLV.initials(name))}</span>`;
  }

  function userStatusPill(status) {
    const map = {
      active: ['success', 'نشط', 'check-circle-fill'],
      suspended: ['danger', 'موقوف', 'slash-circle-fill'],
      pending: ['warning', 'قيد المراجعة', 'hourglass-split']
    };
    const m = map[status] || ['', status || '—', 'circle'];
    return `<span class="badge-soft ${m[0]}"><i class="bi bi-${m[2]}"></i> ${esc(m[1])}</span>`;
  }

  function verifyPill(v) {
    return v
      ? '<span class="badge-soft success"><i class="bi bi-patch-check-fill"></i> مُفعّل</span>'
      : '<span class="badge-soft warning"><i class="bi bi-hourglass-split"></i> غير مفعّل</span>';
  }

  function onlinePill(on) {
    return on
      ? '<span class="badge-soft success"><span class="live-dot"></span> متصل</span>'
      : '<span class="badge-soft"><i class="bi bi-wifi-off"></i> غير متصل</span>';
  }

  function settlePill(status) {
    const m = SETTLE_STATUS[status] || ['', status || '—'];
    return `<span class="badge-soft ${m[0]}">${esc(m[1])}</span>`;
  }

  function contactPill(status) {
    const m = CONTACT_STATUS[status] || ['', status || '—'];
    return `<span class="badge-soft ${m[0]}">${esc(m[1])}</span>`;
  }

  function payLabel(key) {
    const list = (DLV.meta && DLV.meta.payment_methods) || [];
    const m = list.find((x) => x.key === key);
    return m ? m.name : key || '—';
  }

  function serviceLabel(key) {
    const m = ((DLV.meta && DLV.meta.services) || []).find((x) => x.key === key);
    return m ? m.name : key || '—';
  }

  function vehicleLabel(key) {
    const m = ((DLV.meta && DLV.meta.vehicles) || []).find((x) => x.key === key);
    return m ? m.name : key || '—';
  }

  function roleLabel(role) {
    return { admin: 'إدارة', captain: 'كابتن', customer: 'عميل', system: 'النظام' }[role] || role || '—';
  }

  function pager(page, limit, total) {
    const pages = Math.max(1, Math.ceil(Number(total) / Number(limit)));
    if (pages <= 1) return '';
    return `<div class="d-flex justify-content-between align-items-center mt-3 flex-wrap gap-2">
      <span class="fs-13 text-muted-2">صفحة ${page} من ${pages} • ${total} سجل</span>
      <div class="d-flex gap-1">
        <button class="btn btn-ghost btn-sm" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>السابق</button>
        <button class="btn btn-ghost btn-sm" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>التالي</button>
      </div>
    </div>`;
  }

  function tableHead(cols) {
    return `<thead><tr>${cols.map((c) => `<th class="${c.cls || ''}">${esc(c.label)}</th>`).join('')}</tr></thead>`;
  }

  function tableCard(inner) {
    return `<div class="card-soft p-0 overflow-hidden"><div class="table-responsive">${inner}</div></div>`;
  }

  function emptyRow(cols, text) {
    return `<tr><td colspan="${cols}" class="text-center text-muted-2 py-4">${esc(text || 'لا توجد بيانات')}</td></tr>`;
  }

  function formatBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return `${v} B`;
    if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
    if (v < 1024 * 1024 * 1024) return `${(v / 1024 / 1024).toFixed(2)} MB`;
    return `${(v / 1024 / 1024 / 1024).toFixed(2)} GB`;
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

  function statusTabs(attrName, list, active) {
    return `<div class="status-tabs">${list
      .map(([k, l]) => `<button type="button" data-${attrName}="${attr(k)}" class="${String(active) === String(k) ? 'active' : ''}">${esc(l)}</button>`)
      .join('')}</div>`;
  }

  function options(rows, valueKey, labelKey, selected) {
    return rows
      .map((r) => `<option value="${attr(r[valueKey])}" ${String(r[valueKey]) === String(selected) ? 'selected' : ''}>${esc(r[labelKey])}</option>`)
      .join('');
  }

  /* ============================================================
     مودال / دراور / رفع صور
     ============================================================ */
  function openModal(opts = {}) {
    document.getElementById('adminModal')?.remove();
    const el = document.createElement('div');
    el.id = 'adminModal';
    el.className = 'modal fade';
    el.tabIndex = -1;
    el.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable ${opts.size ? 'modal-' + opts.size : ''}">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">${esc(opts.title || '')}</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="إغلاق"></button>
        </div>
        <div class="modal-body">${opts.body || ''}</div>
        ${opts.footer ? `<div class="modal-footer">${opts.footer}</div>` : ''}
      </div>
    </div>`;
    document.body.appendChild(el);
    const modal = new bootstrap.Modal(el, opts.static ? { backdrop: 'static' } : undefined);
    el.addEventListener('hidden.bs.modal', () => el.remove());
    modal.show();
    if (opts.onMount) {
      requestAnimationFrame(() => {
        try {
          opts.onMount(el, modal);
        } catch (e) {
          console.error(e);
        }
      });
    }
    return { el, modal };
  }

  function openDrawer(title, html) {
    const drawer = document.getElementById('adminDrawer');
    if (!drawer) return;
    q('#drawerTitle').textContent = title;
    q('#drawerBody').innerHTML = html;
    drawer.classList.add('open');
    const panel = q('.panel', drawer);
    if (panel) panel.scrollTop = 0;
  }

  function closeDrawer() {
    document.getElementById('adminDrawer')?.classList.remove('open');
  }

  function bindUploaders(root) {
    qa('[data-upload]', root).forEach((inp) => {
      inp.addEventListener('change', async () => {
        const file = inp.files && inp.files[0];
        if (!file) return;
        const name = inp.dataset.upload;
        const input = root.querySelector(`[data-img-input="${name}"]`);
        const preview = root.querySelector(`[data-img-preview="${name}"]`);
        try {
          DLV.toast('جارٍ رفع الصورة…', 'info', 1600);
          const url = await DLV.upload(file);
          if (input) {
            input.value = url;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (preview) preview.src = url;
          DLV.toast('تم رفع الصورة ✅', 'success');
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
        inp.value = '';
      });
    });
    qa('[data-img-input]', root).forEach((inp) => {
      inp.addEventListener('input', () => {
        const preview = root.querySelector(`[data-img-preview="${inp.dataset.imgInput}"]`);
        if (preview) preview.src = inp.value || '';
      });
    });
  }

  function imageField(name, label, value) {
    return `<div class="col-12">
      <label class="form-label fs-13 fw-bold">${esc(label)}</label>
      <div class="d-flex gap-2 align-items-center flex-wrap">
        <input class="form-control flex-grow-1" name="${attr(name)}" data-img-input="${attr(name)}" value="${attr(value || '')}" placeholder="/assets/img/banner-fast.svg" style="min-width:180px">
        <label class="btn btn-ghost mb-0 flex-shrink-0"><i class="bi bi-upload me-1"></i> رفع
          <input type="file" accept="image/*" class="d-none" data-upload="${attr(name)}">
        </label>
        <img src="${attr(value || '')}" data-img-preview="${attr(name)}" alt="" style="width:72px;height:48px;object-fit:cover;border-radius:9px;border:1px solid var(--line);background:var(--surface-2)">
      </div>
    </div>`;
  }

  /* ============================================================
     إعدادات
     ============================================================ */
  async function getSettings(force) {
    if (G.settings && !force) return G.settings;
    const data = await DLV.get('/api/admin/settings');
    G.settings = data.settings || {};
    return G.settings;
  }

  function onFlag(v) {
    return String(v) === '1' || v === true;
  }

  function textInput(key, label, opts = {}) {
    const S = G.settings || {};
    const val = opts.value !== undefined ? opts.value : S[key] !== undefined ? S[key] : '';
    const attrs = [
      `data-setting="${attr(key)}"`,
      opts.type ? `type="${opts.type}"` : '',
      opts.percent ? 'data-percent="1"' : '',
      opts.min !== undefined ? `min="${opts.min}"` : '',
      opts.max !== undefined ? `max="${opts.max}"` : '',
      opts.step ? `step="${opts.step}"` : '',
      opts.rows ? '' : `value="${attr(val)}"`,
      `placeholder="${attr(opts.ph || '')}"`
    ]
      .filter(Boolean)
      .join(' ');
    const input = opts.rows
      ? `<textarea class="form-control" rows="${opts.rows}" ${attrs}>${esc(val)}</textarea>`
      : `<input class="form-control" ${attrs}>`;
    return `<div class="${opts.col || 'col-md-6'}"><label class="form-label fs-13 fw-bold">${esc(label)}</label>${input}${
      opts.help ? `<div class="help-text mt-1">${esc(opts.help)}</div>` : ''
    }</div>`;
  }

  function switchInput(key, label, help, col) {
    const S = G.settings || {};
    return `<div class="${col || 'col-md-6'}"><div class="form-check form-switch">
      <input class="form-check-input" type="checkbox" id="sw-${attr(key)}" data-setting="${attr(key)}" ${onFlag(S[key]) ? 'checked' : ''}>
      <label class="form-check-label fw-bold fs-13" for="sw-${attr(key)}">${esc(label)}</label>
      ${help ? `<div class="help-text mt-1">${esc(help)}</div>` : ''}
    </div></div>`;
  }

  function collectSettings(form) {
    const payload = {};
    qa('[data-setting]', form).forEach((el) => {
      const key = el.dataset.setting;
      if (el.type === 'checkbox') {
        payload[key] = el.checked ? '1' : '0';
      } else if (el.dataset.percent === '1') {
        const v = Number(el.value);
        payload[key] = String(Number.isFinite(v) ? Math.round((v / 100) * 10000) / 10000 : 0);
      } else {
        payload[key] = el.value;
      }
    });
    return payload;
  }

  async function saveSettingsForm(form, btn, after) {
    const payload = collectSettings(form);
    DLV.btnLoading(btn, true, 'جارٍ الحفظ');
    try {
      const res = await DLV.patch('/api/admin/settings', payload);
      G.settings = res.settings || { ...(G.settings || {}), ...payload };
      DLV.settings = { ...(DLV.settings || {}), ...G.settings };
      DLV.applyBranding(DLV.settings);
      applyShell();
      DLV.toast('تم حفظ الإعدادات ✅', 'success');
      if (after) after(res);
    } catch (err) {
      DLV.toast(err.message, 'error', 6500);
    } finally {
      DLV.btnLoading(btn, false);
    }
  }

  /* ============================================================
     Boot / Shell
     ============================================================ */
  async function boot() {
    DLV.registerSW();
    try {
      const session = await DLV.guard('admin');
      if (!session) return;
      G.me = session.user;
      G.meta = DLV.meta || (await DLV.loadMeta());
      DLV.initTheme();
      DLV.initInteractions();
      applyShell();
      DLV.initShell();
      bindGlobal();
      bindSocket();

      await DLV.showQuran(DLV.settings);
      window.addEventListener('hashchange', onRoute);
      onRoute();
      refreshBars().catch(() => {});
      setInterval(() => refreshBars().catch(() => {}), 90000);
      DLV.checkVersion();
    } catch (err) {
      setHeader('تعذر التحميل', 'حاول تحديث الصفحة');
      const v = q('#view');
      if (v) v.innerHTML = errorBlock(err);
    }
  }

  function applyShell() {
    qa('[data-site-name]').forEach((el) => (el.textContent = DLV.settings.site_name || 'نينجا'));
    qa('[data-user-name]').forEach((el) => (el.textContent = G.me?.name || 'مدير'));
    qa('[data-top-name]').forEach((el) => (el.textContent = G.me?.name || 'مدير'));
    qa('[data-user-avatar], [data-top-avatar]').forEach((el) => {
      el.classList.add('avatar');
      el.textContent = DLV.initials(G.me?.name || 'مدير');
    });
  }

  function updateBars(dash) {
    const c = (dash && dash.counts) || {};
    const pending = Number(c.pending_orders) || 0;
    qa('[data-pending-orders]').forEach((el) => {
      el.textContent = pending > 99 ? '99+' : String(pending);
      el.classList.toggle('d-none', pending <= 0);
    });
    qa('[data-pending-orders-badge]').forEach((el) => {
      el.textContent = pending > 99 ? '99+' : String(pending);
      el.hidden = pending <= 0;
    });
    const msgs = Number(c.new_messages) || 0;
    qa('[data-new-messages]').forEach((el) => {
      el.textContent = msgs > 99 ? '99+' : String(msgs);
      el.classList.toggle('d-none', msgs <= 0);
    });
  }

  async function refreshBars() {
    const d = await DLV.get('/api/admin/dashboard');
    G.dash = d;
    updateBars(d);
    return d;
  }

  function bindGlobal() {
    document.addEventListener('click', async (e) => {
      if (e.target.closest('[data-retry]')) {
        e.preventDefault();
        return onRoute();
      }
      if (e.target.closest('[data-drawer-close]')) {
        e.preventDefault();
        return closeDrawer();
      }
      if (e.target.closest('[data-logout]')) {
        e.preventDefault();
        const ok = await DLV.confirm({
          title: 'تسجيل الخروج',
          text: 'هل تريد الخروج من لوحة التحكم؟',
          okText: 'خروج',
          danger: true,
          icon: 'box-arrow-right'
        });
        if (ok) DLV.logout();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeDrawer();
    });
    document.addEventListener('dlv:notification', () => refreshBars().catch(() => {}));
  }

  function bindSocket() {
    const socket = DLV.connect();
    if (!socket) return;
    socket.on('order:new', (payload) => {
      DLV.toast(`طلب جديد #${payload?.code || ''} — ${payload?.from_address || ''}`, 'info', 6000);
      refreshBars().catch(() => {});
      if ((location.hash || '').includes('/dashboard')) onRoute();
    });
    socket.on('order:updated', (payload) => {
      refreshBars().catch(() => {});
      if ((location.hash || '').includes('/dashboard')) onRoute();
      else if ((location.hash || '').includes('/orders') && payload?.status) {
        DLV.toast(`تحديث طلب #${payload?.code || payload?.id || ''}: ${DLV.statusMap?.[payload.status] || payload.status}`, 'info');
      }
    });
    socket.on('notification', (payload) => {
      DLV.toast(payload?.title || 'إشعار جديد', 'info');
      refreshBars().catch(() => {});
    });
    socket.on('captains:changed', () => {
      if ((location.hash || '').includes('/captains')) onRoute();
    });
  }

  /* ============================================================
     Router
     ============================================================ */
  function onRoute() {
    const { parts, query } = parseHash();
    const route = parts[0] || 'dashboard';
    closeDrawer();
    setActiveNav(route);
    window.scrollTo(0, 0);
    const v = q('#view');
    if (v) v.innerHTML = loader();

    let run;
    if (route === 'dashboard') run = renderDashboard;
    else if (route === 'orders') run = () => renderOrders(query);
    else if (route === 'captains') run = () => renderCaptains(query);
    else if (route === 'customers') run = () => renderCustomers(query);
    else if (route === 'services') run = () => renderServices(query);
    else if (route === 'settlements') run = () => renderSettlements(query);
    else if (route === 'reports') run = () => renderReports(query);
    else if (route === 'reviews') run = () => renderReviews(query);
    else if (route === 'messages') run = () => renderMessages(query);
    else if (route === 'notifications') run = () => renderNotifications(query);
    else if (route === 'banners') run = renderBanners;
    else if (route === 'popups') run = renderPopups;
    else if (route === 'faqs') run = renderFaqs;
    else if (route === 'pages') run = renderPages;
    else if (route === 'appearance') run = renderAppearance;
    else if (route === 'payments') run = renderPayments;
    else if (route === 'quran') run = renderQuran;
    else if (route === 'settings') run = renderSettings;
    else if (route === 'security') run = () => renderSecurity(query);
    else if (route === 'backup') run = renderBackup;
    else if (route === 'update') run = renderUpdate;
    else
      run = async () => {
        v.innerHTML = DLV.empty('الصفحة غير موجودة', 'اختر صفحة من قائمة اللوحة.', 'compass');
      };

    Promise.resolve()
      .then(run)
      .catch((err) => {
        if (err && err.status === 401) return;
        setHeader('حدث خطأ', 'حاول مرة أخرى');
        if (v) v.innerHTML = errorBlock(err);
      });
  }

  /* ============================================================
     لوحة المعلومات
     ============================================================ */
  async function renderDashboard() {
    setHeader('نظرة عامة', 'ملخص أداء المنصة وأحدث الطلبات');
    const d = await DLV.get('/api/admin/dashboard');
    G.dash = d;
    updateBars(d);
    const t = d.today || {};
    const m = d.month || {};
    const c = d.counts || {};
    const o = d.outstanding || {};
    const series = d.series || [];
    const recent = d.recent_orders || [];
    const tops = d.top_captains || [];
    const methods = d.payment_methods || [];

    q('#view').innerHTML = `<div class="page-enter">
      <div class="earnings-big mb-4">
        <div class="d-flex align-items-start justify-content-between flex-wrap gap-3" style="position:relative;z-index:2">
          <div>
            <div class="tiny" style="color:rgba(255,255,255,.62)">إجمالي اليوم • ${esc(DLV.date(new Date().toISOString(), false))}</div>
            <div class="amt mt-2">${DLV.money(t.gross || 0)} <small>${esc(DLV.settings.currency || 'ج.م')}</small></div>
            <div class="sub mt-1">${t.orders || 0} طلب مكتمل • عمولة ${cash(t.commission || 0)}</div>
          </div>
          <div class="text-end">
            <div class="badge-soft mb-2" style="background:rgba(255,255,255,.14);color:#fff"><i class="bi bi-calendar3"></i> هذا الشهر</div>
            <div class="fw-black fs-4">${cash(m.gross || 0)}</div>
            <div class="tiny" style="color:rgba(255,255,255,.62)">${m.orders || 0} طلب • صافي كباتن ${cash(m.net || 0)}</div>
          </div>
        </div>
        <div class="d-flex flex-wrap gap-2 mt-3" style="position:relative;z-index:2">
          <a href="#/orders?status=active" class="btn btn-accent rounded-pill px-3"><i class="bi bi-lightning-charge-fill me-1"></i> الطلبات النشطة (${c.active_orders || 0})</a>
          <a href="#/orders?status=pending" class="btn btn-ghost rounded-pill" style="color:#fff;border-color:rgba(255,255,255,.3)"><i class="bi bi-hourglass-split me-1"></i> بانتظار كابتن (${c.pending_orders || 0})</a>
          <a href="#/settlements" class="btn btn-ghost rounded-pill" style="color:#fff;border-color:rgba(255,255,255,.3)"><i class="bi bi-cash-coin me-1"></i> التسويات</a>
        </div>
      </div>

      <div class="kpi-grid mb-4">
        ${kpi('receipt-cutoff', 'طلبات اليوم', DLV.num(t.orders), `من إجمالي ${DLV.num(c.total_orders)} طلب`, 'brand')}
        ${kpi('person-badge-fill', 'الكباتن', DLV.num(c.captains), `${DLV.num(c.online_captains)} متصل الآن`, 'info')}
        ${kpi('people-fill', 'العملاء', DLV.num(c.customers), 'حسابات نشطة', 'accent')}
        ${kpi('credit-card-2-front-fill', 'دفعات بانتظار تأكيد', DLV.num(c.pending_payments), cash(d.pending_payments_value || 0), 'danger')}
      </div>

      <div class="row g-3 mb-3">
        <div class="col-lg-8">
          <div class="card-soft p-3 h-100">
            <div class="d-flex align-items-center justify-content-between mb-2">
              <div><h5 class="section-title-sm mb-0">أداء آخر 7 أيام</h5><small class="text-muted-2 fs-13">إجمالي الطلبات وصافي الكباتن</small></div>
              <span class="badge-soft success"><i class="bi bi-graph-up-arrow"></i> ${cash(m.commission || 0)} عمولة الشهر</span>
            </div>
            <div class="chart-box" style="padding:.4rem;border:0;background:transparent"><canvas id="dashChart"></canvas></div>
          </div>
        </div>
        <div class="col-lg-4">
          <div class="card-soft p-3 mb-3">
            <h6 class="mb-2"><i class="bi bi-credit-card text-brand me-1"></i> طرق الدفع</h6>
            ${methods.length
              ? methods.map((p) => `<div class="d-flex justify-content-between align-items-center py-2" style="border-bottom:1px dashed var(--line)">
                  <div><i class="bi bi-${DLV.payIcon(p.key)} text-brand me-1"></i> ${esc(p.label)}</div>
                  <div class="text-end"><div class="fw-bold fs-13">${cash(p.gross)}</div><div class="tiny text-muted-2">${p.count} طلب</div></div>
                </div>`).join('')
              : '<p class="text-muted-2 fs-13 mb-0">لا توجد بيانات دفع بعد.</p>'}
          </div>
          <div class="card-soft p-3">
            <h6 class="mb-2"><i class="bi bi-exclamation-diamond text-brand me-1"></i> مستحقات معلّقة</h6>
            <div class="kv-line"><span>عمولات كاش غير محصّلة</span><span class="text-danger">${cash(o.commission || 0)}</span></div>
            <div class="kv-line"><span>صافي كباتن غير محوّل</span><span class="text-brand">${cash(o.payout || 0)}</span></div>
            <a href="#/settlements" class="btn btn-ghost w-100 mt-2"><i class="bi bi-cash-coin me-1"></i> إدارة التسويات</a>
          </div>
        </div>
      </div>

      <div class="row g-3">
        <div class="col-lg-8">
          <div class="card-soft p-3">
            <div class="d-flex align-items-center justify-content-between mb-2">
              <h5 class="section-title-sm mb-0">أحدث الطلبات</h5>
              <a href="#/orders" class="btn btn-ghost btn-sm">كل الطلبات <i class="bi bi-arrow-left"></i></a>
            </div>
            <div class="table-responsive">
              <table class="table table-modern align-middle mb-0">
                ${tableHead([{ label: 'الطلب' }, { label: 'العميل' }, { label: 'الكابتن' }, { label: 'الحالة' }, { label: 'القيمة' }, { label: '', cls: 'text-end' }])}
                <tbody>
                  ${recent.length
                    ? recent.map((ord) => `<tr>
                        <td><div class="fw-bold">#${esc(ord.code)}</div><div class="tiny text-muted-2">${esc(DLV.timeAgo(ord.created_at))}</div></td>
                        <td><div class="fs-13 fw-bold">${esc(ord.customer?.name || '—')}</div><div class="tiny text-muted-2">${esc(ord.customer?.phone || '')}</div></td>
                        <td>${ord.captain ? `<div class="fs-13 fw-bold">${esc(ord.captain.name)}</div><div class="tiny text-muted-2">${esc(ord.captain.plate_number || '')}</div>` : '<span class="badge-soft warning">بدون كابتن</span>'}</td>
                        <td>${DLV.statusPill(ord.status)}</td>
                        <td class="fw-bold text-brand nowrap">${cash(ord.price)}</td>
                        <td class="text-end"><button class="actions-btn" data-view-order="${ord.id}" aria-label="تفاصيل"><i class="bi bi-eye"></i></button></td>
                      </tr>`).join('')
                    : emptyRow(6, 'لا توجد طلبات بعد')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="col-lg-4">
          <div class="card-soft p-3 mb-3">
            <h6 class="mb-2"><i class="bi bi-trophy text-brand me-1"></i> أفضل الكباتن هذا الشهر</h6>
            ${tops.length
              ? tops.map((cp, i) => `<div class="d-flex align-items-center gap-2 py-2" style="border-bottom:1px dashed var(--line)">
                  <span class="badge-soft ${i === 0 ? 'success' : ''}">${i + 1}</span>
                  <div class="flex-grow-1 min-w-0"><div class="fs-13 fw-bold line-clamp-1">${esc(cp.name)}</div><div class="tiny text-muted-2">${cp.trips} رحلة • ${DLV.stars(cp.rating_avg)}</div></div>
                  <div class="text-brand fw-bold fs-13 nowrap">${cash(cp.net)}</div>
                </div>`).join('')
              : '<p class="text-muted-2 fs-13 mb-0">لا توجد رحلات مكتملة هذا الشهر.</p>'}
          </div>
          <div class="card-soft p-3">
            <h6 class="mb-2"><i class="bi bi-grid-1x2 text-brand me-1"></i> ملخص سريع</h6>
            <div class="kv-line"><span>إجمالي الطلبات</span><span>${DLV.num(c.total_orders)}</span></div>
            <div class="kv-line"><span>مكتملة</span><span class="text-brand">${DLV.num(c.completed_orders)}</span></div>
            <div class="kv-line"><span>ملغية</span><span class="text-danger">${DLV.num(c.cancelled_orders)}</span></div>
            <div class="kv-line"><span>إجمالي المبيعات</span><span>${cash(d.totals?.gross || 0)}</span></div>
            <div class="kv-line"><span>عمولات المنصة</span><span class="text-brand">${cash(d.totals?.commission || 0)}</span></div>
            <div class="kv-line"><span>رسائل جديدة</span><span>${DLV.num(c.new_messages)}</span></div>
          </div>
        </div>
      </div>
    </div>`;

    const canvas = q('#dashChart');
    if (canvas && series.length) {
      requestAnimationFrame(() =>
        DLV.lineChart(
          canvas,
          series.map((s) => String(s.day).slice(5)),
          [
            { values: series.map((s) => Number(s.gross) || 0) },
            { values: series.map((s) => Number(s.net) || 0) }
          ]
        )
      );
    }

    q('#view').onclick = (e) => {
      const b = e.target.closest('[data-view-order]');
      if (b) openOrderDrawer(Number(b.dataset.viewOrder));
    };
  }
  /* ============================================================
     الطلبات
     ============================================================ */
  const ORDER_STATUS_OPTS = {
    pending: 'بانتظار كابتن',
    accepted: 'مقبول',
    arrived: 'وصل',
    in_progress: 'جاري التوصيل',
    completed: 'مكتمل',
    cancelled: 'ملغي'
  };
  const PAY_STATUS_OPTS = {
    unpaid: 'غير مدفوع',
    pending_review: 'بانتظار تأكيد الدفع',
    paid: 'مدفوع',
    rejected: 'مرفوض'
  };

  function orderRow(ord) {
    return `<tr>
      <td><div class="fw-bold">#${esc(ord.code)}</div><div class="tiny text-muted-2 nowrap">${esc(DLV.date(ord.created_at))}</div></td>
      <td><div class="fs-13 fw-bold">${esc(ord.customer?.name || '—')}</div><div class="tiny text-muted-2">${esc(ord.customer?.phone || '')}</div></td>
      <td>${ord.captain
        ? `<div class="fs-13 fw-bold">${esc(ord.captain.name)}</div><div class="tiny text-muted-2">${esc(ord.captain.plate_number || '')}</div>`
        : '<span class="badge-soft warning">بدون كابتن</span>'}</td>
      <td class="d-none d-lg-table-cell" style="max-width:230px"><div class="fs-13 line-clamp-1">${esc(ord.from_address)}</div><div class="tiny text-muted-2 line-clamp-1">${esc(ord.to_address)}</div></td>
      <td class="d-none d-xl-table-cell"><div class="fs-13">${esc(ord.service_name)}</div><div class="tiny text-muted-2">${esc(ord.vehicle_name)}</div></td>
      <td class="nowrap"><div class="fw-bold text-brand">${cash(ord.price)}</div><div class="tiny text-muted-2">عمولة ${cash(ord.commission || 0)}</div></td>
      <td class="nowrap"><div class="fs-13"><i class="bi bi-${DLV.payIcon(ord.payment_method)} me-1"></i>${esc(ord.payment_method_label)}</div><div class="mt-1">${DLV.paymentPill(ord.payment_status)}</div></td>
      <td>${DLV.statusPill(ord.status)}</td>
      <td class="text-end nowrap">
        <div class="row-actions justify-content-end">
          <button class="actions-btn" data-view-order="${ord.id}" title="تفاصيل"><i class="bi bi-eye"></i></button>
          <button class="actions-btn" data-edit-order="${ord.id}" title="تعديل"><i class="bi bi-pencil"></i></button>
        </div>
      </td>
    </tr>`;
  }

  async function renderOrders(query) {
    setHeader('الطلبات', 'إدارة كل الطلبات ومتابعة حالتها');
    const state = {
      page: Number(query.get('page')) || 1,
      status: query.get('status') || '',
      q: query.get('q') || '',
      payment_status: query.get('payment_status') || '',
      payment_method: query.get('payment_method') || '',
      captain_id: query.get('captain_id') || '',
      from: query.get('from') || '',
      to: query.get('to') || '',
      limit: 20,
      total: 0,
      items: []
    };
    const methods = (DLV.meta && DLV.meta.payment_methods) || [];
    q('#view').innerHTML = `<div class="page-enter">
      <form class="filter-bar mb-3" data-orders-filter>
        ${statusTabs('status', ORDER_TABS, state.status)}
        <div class="row g-2 mt-1 align-items-end">
          <div class="col-md-4"><label class="form-label fs-13 fw-bold">بحث</label>
            <input id="ordQ" class="form-control" value="${attr(state.q)}" placeholder="رقم الطلب، عنوان، عميل، كابتن…"></div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">حالة الدفع</label>
            <select id="ordPay" class="form-select"><option value="">الكل</option>
              ${Object.entries(PAY_STATUS_OPTS).map(([k, l]) => `<option value="${k}" ${state.payment_status === k ? 'selected' : ''}>${l}</option>`).join('')}
            </select></div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">طريقة الدفع</label>
            <select id="ordMethod" class="form-select"><option value="">الكل</option>
              ${methods.map((m) => `<option value="${attr(m.key)}" ${state.payment_method === m.key ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
            </select></div>
          <div class="col-md-2 d-flex gap-2">
            <button class="btn btn-brand flex-grow-1" type="submit">تطبيق</button>
            <button class="btn btn-ghost" type="button" data-reset>مسح</button>
          </div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">من تاريخ</label><input type="date" id="ordFrom" class="form-control" value="${attr(state.from)}"></div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">إلى تاريخ</label><input type="date" id="ordTo" class="form-control" value="${attr(state.to)}"></div>
          <div class="col-md-6 text-md-end"><span class="fs-13 text-muted-2" data-orders-count>—</span></div>
        </div>
      </form>
      <div data-orders-box>${loader()}</div>
    </div>`;

    const box = q('[data-orders-box]');
    const form = q('[data-orders-filter]');
    const countEl = q('[data-orders-count]');

    async function load() {
      box.innerHTML = loader();
      const params = new URLSearchParams({ page: state.page, limit: state.limit });
      for (const k of ['status', 'q', 'payment_status', 'payment_method', 'captain_id', 'from', 'to']) {
        if (state[k]) params.set(k, state[k]);
      }
      try {
        const data = await DLV.get('/api/admin/orders?' + params.toString());
        state.items = data.orders || [];
        state.total = Number(data.total) || 0;
        countEl.textContent = `${state.total} طلب في النتائج الحالية`;
        box.innerHTML = `<div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
            <span class="fs-13 text-muted-2">${state.items.length} طلب في هذه الصفحة</span>
            <button class="btn btn-ghost btn-sm" data-export-orders><i class="bi bi-filetype-csv me-1"></i> تصدير CSV</button>
          </div>
          ${tableCard(`<table class="table table-modern align-middle mb-0">
            ${tableHead([{ label: 'الطلب' }, { label: 'العميل' }, { label: 'الكابتن' }, { label: 'المسار', cls: 'd-none d-lg-table-cell' }, { label: 'الخدمة', cls: 'd-none d-xl-table-cell' }, { label: 'القيمة' }, { label: 'الدفع' }, { label: 'الحالة' }, { label: '', cls: 'text-end' }])}
            <tbody>${state.items.length ? state.items.map(orderRow).join('') : emptyRow(9, 'لا توجد طلبات مطابقة')}</tbody>
          </table>`)}
          ${pager(state.page, state.limit, state.total)}`;
      } catch (err) {
        box.innerHTML = errorBlock(err);
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state.q = q('#ordQ').value.trim();
      state.payment_status = q('#ordPay').value;
      state.payment_method = q('#ordMethod').value;
      state.from = q('#ordFrom').value;
      state.to = q('#ordTo').value;
      state.page = 1;
      load();
    });
    form.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-status]');
      if (tab) {
        state.status = tab.dataset.status;
        state.page = 1;
        qa('[data-status]', form).forEach((b) => b.classList.toggle('active', b === tab));
        load();
      }
      if (e.target.closest('[data-reset]')) {
        state.q = '';
        state.status = '';
        state.payment_status = '';
        state.payment_method = '';
        state.from = '';
        state.to = '';
        state.page = 1;
        q('#ordQ').value = '';
        q('#ordPay').value = '';
        q('#ordMethod').value = '';
        q('#ordFrom').value = '';
        q('#ordTo').value = '';
        qa('[data-status]', form).forEach((b) => b.classList.toggle('active', b.dataset.status === ''));
        load();
      }
    });
    box.addEventListener('click', (e) => {
      const pg = e.target.closest('[data-page]');
      if (pg) {
        state.page = Number(pg.dataset.page) || 1;
        load();
        return;
      }
      const view = e.target.closest('[data-view-order]');
      if (view) return openOrderDrawer(Number(view.dataset.viewOrder));
      const edit = e.target.closest('[data-edit-order]');
      if (edit) return openOrderEdit(Number(edit.dataset.editOrder), false);
      if (e.target.closest('[data-export-orders]')) {
        DLV.csv(
          `orders-${DLV.todayKey()}.csv`,
          [
            ['رقم الطلب', 'التاريخ', 'العميل', 'الهاتف', 'الكابتن', 'من', 'إلى', 'الخدمة', 'المركبة', 'القيمة', 'العمولة', 'صافي الكابتن', 'الدفع', 'حالة الدفع', 'الحالة'],
            ...state.items.map((o) => [
              o.code, DLV.date(o.created_at), o.customer?.name || '', o.customer?.phone || '', o.captain?.name || '',
              o.from_address, o.to_address, o.service_name, o.vehicle_name, o.price, o.commission, o.captain_net,
              o.payment_method_label, o.payment_status_label, o.status_label
            ])
          ]
        );
      }
    });

    await load();
  }

  async function patchOrder(id, payload) {
    const data = await DLV.patch('/api/admin/orders/' + id, payload);
    refreshBars().catch(() => {});
    return data;
  }

  async function openOrderDrawer(id) {
    openDrawer('تفاصيل الطلب', loader());
    let data;
    try {
      data = await DLV.get('/api/admin/orders/' + id);
    } catch (err) {
      openDrawer('خطأ', errorBlock(err));
      return;
    }
    const ord = data.order;
    const events = data.events || [];
    const messages = data.messages || [];
    const active = ['pending', 'accepted', 'arrived', 'in_progress'].includes(ord.status);
    const nextStatuses = [];
    if (ord.status === 'pending') nextStatuses.push('accepted');
    if (ord.status === 'accepted') nextStatuses.push('arrived', 'in_progress');
    if (ord.status === 'arrived') nextStatuses.push('in_progress');
    if (ord.status === 'in_progress') nextStatuses.push('completed');

    openDrawer(`الطلب #${ord.code}`, `<div class="page-enter">
      <div class="d-flex align-items-start justify-content-between flex-wrap gap-2 mb-3">
        <div>
          <div class="d-flex align-items-center gap-2 flex-wrap mb-1">${DLV.statusPill(ord.status)}<span class="badge-soft">#${esc(ord.code)}</span></div>
          <h5 class="mb-1">${esc(ord.service_name)} <small class="text-muted-2 fs-13">• ${esc(ord.vehicle_name)}</small></h5>
          <div class="fs-13 text-muted-2">${esc(DLV.date(ord.created_at))}</div>
        </div>
        <div class="text-end"><div class="tiny text-muted-2">قيمة الطلب</div><div class="fw-black fs-3 text-brand">${cash(ord.price)}</div></div>
      </div>

      <div class="d-flex flex-wrap gap-2 mb-3">
        <button class="btn btn-brand btn-sm" data-edit-order="${ord.id}"><i class="bi bi-pencil me-1"></i> تعديل الطلب</button>
        <button class="btn btn-ghost btn-sm" data-assign-captain="${ord.id}"><i class="bi bi-person-plus me-1"></i> ${ord.captain ? 'تغيير الكابتن' : 'تعيين كابتن'}</button>
        ${ord.payment_status === 'pending_review' ? `<button class="btn btn-accent btn-sm" data-confirm-payment="${ord.id}"><i class="bi bi-check2-circle me-1"></i> تأكيد الدفع</button>` : ''}
        ${nextStatuses.map((s) => `<button class="btn btn-ghost btn-sm" data-order-status="${s}" data-order-id="${ord.id}">${esc(ORDER_STATUS_OPTS[s] || s)}</button>`).join('')}
        ${active ? `<button class="btn btn-ghost btn-sm text-danger" data-order-status="cancelled" data-order-id="${ord.id}">إلغاء الطلب</button>` : ''}
      </div>

      <div class="row g-2 mb-2">
        <div class="col-6"><div class="drawer-section mb-0"><h6><i class="bi bi-person-fill"></i> العميل</h6>
          <div class="fw-bold fs-13">${esc(ord.customer?.name || '—')}</div>
          <div class="fs-13 text-muted-2">${esc(ord.customer?.phone || '—')}</div>
          ${ord.customer_phone_full ? `<div class="d-flex gap-1 mt-2"><a class="btn btn-ghost btn-sm" href="tel:${attr(ord.customer_phone_full)}"><i class="bi bi-telephone"></i></a><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://wa.me/2${attr(String(ord.customer_phone_full).replace(/\D/g, ''))}"><i class="bi bi-whatsapp"></i></a></div>` : ''}
        </div></div>
        <div class="col-6"><div class="drawer-section mb-0"><h6><i class="bi bi-person-badge-fill"></i> الكابتن</h6>
          ${ord.captain ? `<div class="fw-bold fs-13">${esc(ord.captain.name)}</div><div class="fs-13 text-muted-2">${esc(ord.captain.phone || '—')}</div><div class="tiny text-muted-2 mt-1">${esc(ord.captain.vehicle_type || '')} • ${esc(ord.captain.plate_number || '')}</div>` : '<div class="fs-13 text-muted-2">لم يتم التعيين بعد</div>'}
          ${ord.captain_phone_full ? `<div class="d-flex gap-1 mt-2"><a class="btn btn-ghost btn-sm" href="tel:${attr(ord.captain_phone_full)}"><i class="bi bi-telephone"></i></a><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://wa.me/2${attr(String(ord.captain_phone_full).replace(/\D/g, ''))}"><i class="bi bi-whatsapp"></i></a></div>` : ''}
        </div></div>
      </div>

      <div class="drawer-section">
        <h6><i class="bi bi-signpost-split"></i> المسار</h6>
        <div class="order-route-big mb-3">
          <div class="dots"><span class="d1"></span><span class="ln"></span><span class="d2"></span></div>
          <div class="txt flex-grow-1"><div>${esc(ord.from_address)}<small>الاستلام</small></div><div class="mt-2">${esc(ord.to_address)}<small>التسليم</small></div></div>
        </div>
        <div class="d-flex flex-wrap gap-2 fs-13 text-muted-2 mb-2">
          <span><i class="bi bi-signpost-2 me-1"></i>${DLV.num(ord.distance_km).toFixed(1)} كم</span>
          <span><i class="bi bi-clock me-1"></i>${DLV.num(ord.duration_min)} دقيقة</span>
          ${ord.outside_city ? '<span class="badge-soft warning">خارج النطاق</span>' : ''}
        </div>
        ${ord.from_notes || ord.to_notes || ord.details ? `<div class="fs-13 text-muted-2 mb-2"><i class="bi bi-chat-left-text me-1"></i>${esc([ord.from_notes, ord.to_notes, ord.details].filter(Boolean).join(' • '))}</div>` : ''}
        <div class="map-picker" id="orderMap" style="height:230px"></div>
      </div>

      <div class="drawer-section">
        <h6><i class="bi bi-credit-card-2-front"></i> الدفع</h6>
        <div class="kv-line"><span>الطريقة</span><span>${esc(ord.payment_method_label)}</span></div>
        <div class="kv-line"><span>حالة الدفع</span><span>${DLV.paymentPill(ord.payment_status)}</span></div>
        <div class="kv-line"><span>السعر</span><span>${cash(ord.price)}</span></div>
        <div class="kv-line"><span>العمولة ${ord.commission_rate ? `(${Math.round(ord.commission_rate * 100)}%)` : ''}</span><span class="text-brand">${cash(ord.commission || 0)}</span></div>
        <div class="kv-line"><span>صافي الكابتن</span><span>${cash(ord.captain_net || 0)}</span></div>
        ${ord.payment_ref ? `<div class="kv-line"><span>رقم العملية</span><span><code class="copy-chip" data-copy="${attr(ord.payment_ref)}">${esc(ord.payment_ref)}</code></span></div>` : ''}
        ${ord.payment_note ? `<div class="help-text mt-1">${esc(ord.payment_note)}</div>` : ''}
      </div>

      ${ord.admin_notes ? `<div class="drawer-section"><h6><i class="bi bi-journal-text"></i> ملاحظات الإدارة</h6><p class="fs-13 mb-0">${esc(ord.admin_notes)}</p></div>` : ''}
      ${ord.cancel_reason ? `<div class="drawer-section"><h6><i class="bi bi-x-circle"></i> سبب الإلغاء</h6><p class="fs-13 mb-0">${esc(ord.cancel_reason)}</p></div>` : ''}

      <div class="drawer-section">
        <h6><i class="bi bi-list-check"></i> سجل الأحداث</h6>
        <ul class="timeline mb-0">
          ${events.length
            ? events.map((ev) => `<li class="done"><span class="dot"></span><div class="t-title">${esc(ev.text || ev.type)}</div><div class="t-time">${esc(DLV.date(ev.created_at))}</div></li>`).join('')
            : '<li><span class="dot"></span><div class="t-title">لا توجد أحداث مسجلة</div></li>'}
        </ul>
      </div>

      <div class="drawer-section mb-0">
        <h6><i class="bi bi-chat-dots"></i> المحادثة (${messages.length})</h6>
        ${messages.length
          ? `<div style="max-height:260px;overflow:auto" class="d-grid gap-2">${messages.map((mm) => `<div class="p-2 rounded-3" style="background:${mm.sender_role === 'admin' ? 'var(--brand-light)' : 'var(--surface)'};border:1px solid var(--line)">
              <div class="d-flex justify-content-between gap-2 tiny text-muted-2"><span>${esc(mm.sender_name)} — ${esc(roleLabel(mm.sender_role))}</span><span>${esc(DLV.time(mm.created_at))}</span></div>
              <div class="fs-13 mt-1">${esc(mm.body)}</div>
            </div>`).join('')}</div>`
          : '<p class="fs-13 text-muted-2 mb-0">لا توجد رسائل على هذا الطلب.</p>'}
      </div>
    </div>`);

    initOrderMap(ord);

    const body = q('#drawerBody');
    body.onclick = async (e) => {
      const edit = e.target.closest('[data-edit-order]');
      if (edit) return openOrderEdit(Number(edit.dataset.editOrder), true);
      const assign = e.target.closest('[data-assign-captain]');
      if (assign) return openAssignCaptain(Number(assign.dataset.assignCaptain), ord.captain_id);
      const confirmPay = e.target.closest('[data-confirm-payment]');
      if (confirmPay) {
        const ok = await DLV.confirm({ title: 'تأكيد الدفع', text: 'تأكيد استلام/مراجعة الدفع لهذا الطلب؟', okText: 'تأكيد الدفع', icon: 'credit-card' });
        if (!ok) return;
        DLV.btnLoading(confirmPay, true, 'جارٍ التأكيد');
        try {
          await patchOrder(ord.id, { payment_status: 'paid' });
          DLV.toast('تم تأكيد الدفع ✅', 'success');
          openOrderDrawer(ord.id);
        } catch (err) {
          DLV.toast(err.message, 'error');
          DLV.btnLoading(confirmPay, false);
        }
        return;
      }
      const st = e.target.closest('[data-order-status]');
      if (st) {
        const status = st.dataset.orderStatus;
        let reason = '';
        if (status === 'cancelled') {
          reason = await DLV.ask({ title: 'إلغاء الطلب', text: 'اكتب سبب الإلغاء (اختياري):', placeholder: 'سبب الإلغاء', okText: 'تأكيد الإلغاء', rows: 2 });
          if (reason === null) return;
        } else {
          const ok = await DLV.confirm({ title: 'تحديث الحالة', text: `تغيير حالة الطلب إلى «${ORDER_STATUS_OPTS[status]}»؟`, okText: 'تأكيد', icon: 'arrow-repeat' });
          if (!ok) return;
        }
        DLV.btnLoading(st, true, 'جارٍ التحديث');
        try {
          await patchOrder(ord.id, status === 'cancelled' ? { status, cancel_reason: reason || 'ألغي بواسطة الإدارة' } : { status });
          DLV.toast('تم تحديث حالة الطلب ✅', 'success');
          openOrderDrawer(ord.id);
        } catch (err) {
          DLV.toast(err.message, 'error');
          DLV.btnLoading(st, false);
        }
      }
    };
  }

  function initOrderMap(ord) {
    if (!q('#orderMap')) return;
    const map = DLV.createMap('#orderMap', { zoom: 13 });
    if (!map) return;
    const pts = [];
    const from = [Number(ord.from_lat), Number(ord.from_lng)];
    const to = [Number(ord.to_lat), Number(ord.to_lng)];
    if (from.every(Number.isFinite)) {
      L.marker(from, { icon: DLV.pinIcon('pickup') }).addTo(map).bindPopup('الاستلام');
      pts.push(from);
    }
    if (to.every(Number.isFinite)) {
      L.marker(to, { icon: DLV.pinIcon('dropoff') }).addTo(map).bindPopup('التسليم');
      pts.push(to);
    }
    if (ord.captain && ord.captain.current_lat && ord.captain.current_lng) {
      const cp = [Number(ord.captain.current_lat), Number(ord.captain.current_lng)];
      if (cp.every(Number.isFinite)) {
        L.marker(cp, { icon: DLV.captainMarkerIcon() }).addTo(map).bindPopup(ord.captain.name || 'الكابتن');
        pts.push(cp);
      }
    }
    DLV.fitMap(map, pts);
    setTimeout(() => map.invalidateSize(), 300);
  }

  async function openOrderEdit(id, reopen) {
    let data;
    let captains = [];
    try {
      const [orderRes, caps] = await Promise.all([DLV.get('/api/admin/orders/' + id), loadCaptainsList()]);
      data = orderRes.order;
      captains = caps;
    } catch (err) {
      return DLV.toast(err.message, 'error');
    }
    const ord = data;
    closeDrawer();
    const modal = openModal({
      title: `تعديل الطلب #${ord.code}`,
      size: 'lg',
      body: `<form id="orderEditForm" class="row g-2">
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الحالة</label>
          <select class="form-select" name="status">${Object.entries(ORDER_STATUS_OPTS).map(([k, l]) => `<option value="${k}" ${ord.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الكابتن</label>
          <select class="form-select" name="captain_id"><option value="">بدون كابتن</option>
            ${captains.map((cp) => `<option value="${cp.user_id}" ${String(cp.user_id) === String(ord.captain_id) ? 'selected' : ''}>${esc(cp.name)} — ${esc(cp.phone)} ${cp.verified ? '' : '(غير مفعّل)'}</option>`).join('')}
          </select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">حالة الدفع</label>
          <select class="form-select" name="payment_status">${Object.entries(PAY_STATUS_OPTS).map(([k, l]) => `<option value="${k}" ${ord.payment_status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">طريقة الدفع</label>
          <select class="form-select" name="payment_method">${((DLV.meta && DLV.meta.payment_methods) || []).map((m) => `<option value="${attr(m.key)}" ${ord.payment_method === m.key ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">رقم العملية / المرجع</label><input class="form-control" name="payment_ref" value="${attr(ord.payment_ref || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">سبب الإلغاء (إن ألغيت)</label><input class="form-control" name="cancel_reason" value="${attr(ord.cancel_reason || '')}" placeholder="يُستخدم عند اختيار حالة ملغي"></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">ملاحظات الإدارة</label><textarea class="form-control" name="admin_notes" rows="3">${esc(ord.admin_notes || '')}</textarea></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ التعديلات</button></div>
      </form>`,
      onMount(el) {
        q('#orderEditForm', el).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const fd = Object.fromEntries(new FormData(form).entries());
          const payload = {};
          if (fd.status !== ord.status) payload.status = fd.status;
          if (fd.status === 'cancelled' && ord.status !== 'cancelled') payload.cancel_reason = fd.cancel_reason || 'ألغي بواسطة الإدارة';
          if (String(fd.captain_id || '') !== String(ord.captain_id || '')) payload.captain_id = fd.captain_id ? Number(fd.captain_id) : null;
          if (fd.payment_status !== ord.payment_status) payload.payment_status = fd.payment_status;
          if (fd.payment_method !== ord.payment_method) payload.payment_method = fd.payment_method;
          if ((fd.payment_ref || '') !== (ord.payment_ref || '')) payload.payment_ref = fd.payment_ref;
          if ((fd.admin_notes || '') !== (ord.admin_notes || '')) payload.admin_notes = fd.admin_notes;
          if (!Object.keys(payload).length) return DLV.toast('لا توجد تغييرات لحفظها', 'warning');
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            await patchOrder(ord.id, payload);
            DLV.toast('تم حفظ تعديلات الطلب ✅', 'success');
            modal.modal.hide();
            if (reopen) openOrderDrawer(ord.id);
            else onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
    return modal;
  }

  async function openAssignCaptain(orderId, currentId) {
    let captains = [];
    try {
      captains = await loadCaptainsList();
    } catch (err) {
      return DLV.toast(err.message, 'error');
    }
    closeDrawer();
    openModal({
      title: 'تعيين كابتن للطلب',
      body: `<form id="assignForm">
        <label class="form-label fs-13 fw-bold">اختر الكابتن</label>
        <select class="form-select" name="captain_id" required>
          <option value="">— اختر —</option>
          ${captains.filter((cp) => cp.verified).map((cp) => `<option value="${cp.user_id}" ${String(cp.user_id) === String(currentId || '') ? 'selected' : ''}>${esc(cp.name)} — ${esc(cp.phone)} • ${esc(cp.plate_number || '')} ${cp.online ? '🟢' : ''}</option>`).join('')}
        </select>
        <div class="help-text mt-2"><i class="bi bi-info-circle"></i> تعيين كابتن لطلب بانتظار سيحوّله تلقائيًا إلى «مقبول».</div>
        <div class="text-end mt-3"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> تعيين</button></div>
      </form>`,
      onMount(el, modal) {
        q('#assignForm', el).addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = e.target.querySelector('[type=submit]');
          const capId = Number(new FormData(e.target).get('captain_id'));
          if (!capId) return DLV.toast('اختر كابتن', 'warning');
          DLV.btnLoading(btn, true, 'جارٍ التعيين');
          try {
            await patchOrder(orderId, { captain_id: capId });
            DLV.toast('تم تعيين الكابتن ✅', 'success');
            modal.modal.hide();
            openOrderDrawer(orderId);
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }

  /* ============================================================
     الكباتن
     ============================================================ */
  async function loadCaptainsList(force) {
    if (G.captainsList && !force) return G.captainsList;
    const data = await DLV.get('/api/admin/captains?limit=300');
    G.captainsList = data.captains || [];
    return G.captainsList;
  }

  function captainRow(cp) {
    return `<tr>
      <td><div class="d-flex align-items-center gap-2">${avatarOf(cp.name, 'sm')}
        <div class="min-w-0"><div class="fw-bold fs-13">${esc(cp.name)}</div><div class="tiny text-muted-2">${esc(cp.phone)}</div></div></div></td>
      <td><div class="fs-13">${esc(vehicleLabel(cp.vehicle_type))}</div><div class="tiny text-muted-2">${esc(cp.plate_number || '—')}</div></td>
      <td>${DLV.stars(cp.rating_avg)}<div class="tiny text-muted-2">${cp.rating_count || 0} تقييم</div></td>
      <td>${DLV.num(cp.total_trips)}</td>
      <td class="nowrap"><div class="fw-bold text-brand">${cash(cp.net_earnings)}</div><div class="tiny text-danger">مستحق ${cash(cp.commission_due)}</div></td>
       <td><div class="d-flex flex-column gap-1">${onlinePill(cp.online)}${verifyPill(cp.verified)}${cp.documents_pending ? `<span class="chip accent"><i class="bi bi-file-earmark-text"></i> ${cp.documents_pending} مستند</span>` : cp.documents_total ? `<span class="chip success"><i class="bi bi-files"></i> ${cp.documents_total} مستند</span>` : '<span class="chip">بدون مستندات</span>'}</div></td>
      <td>${userStatusPill(cp.status)}</td>
      <td class="text-end nowrap"><div class="row-actions justify-content-end">
        <button class="actions-btn" data-view-captain="${cp.id}" title="تفاصيل"><i class="bi bi-eye"></i></button>
        <button class="actions-btn" data-edit-captain="${cp.id}" title="تعديل"><i class="bi bi-pencil"></i></button>
      </div></td>
    </tr>`;
  }

  async function renderCaptains(query) {
    setHeader('الكباتن', 'إدارة حسابات الكباتن والتوثيق والأرباح');
    const state = {
      page: Number(query.get('page')) || 1,
      q: query.get('q') || '',
      status: query.get('status') || '',
      online: query.get('online') || '',
      verified: query.get('verified') || '',
      vehicle: query.get('vehicle') || '',
      limit: 20,
      total: 0,
      items: []
    };
    const vehicles = (DLV.meta && DLV.meta.vehicles) || [];
    q('#view').innerHTML = `<div class="page-enter">
      <form class="filter-bar mb-3" data-captains-filter>
        <div class="row g-2 align-items-end">
          <div class="col-md-4"><label class="form-label fs-13 fw-bold">بحث</label><input id="capQ" class="form-control" value="${attr(state.q)}" placeholder="اسم، هاتف، لوحة، رخصة…"></div>
          <div class="col-md-2"><label class="form-label fs-13 fw-bold">الحالة</label><select id="capStatus" class="form-select"><option value="">الكل</option><option value="active" ${state.status === 'active' ? 'selected' : ''}>نشط</option><option value="pending" ${state.status === 'pending' ? 'selected' : ''}>قيد المراجعة</option><option value="suspended" ${state.status === 'suspended' ? 'selected' : ''}>موقوف</option></select></div>
          <div class="col-md-2"><label class="form-label fs-13 fw-bold">التوثيق</label><select id="capVerified" class="form-select"><option value="">الكل</option><option value="1" ${state.verified === '1' ? 'selected' : ''}>مُفعّل</option><option value="0" ${state.verified === '0' ? 'selected' : ''}>غير مفعّل</option></select></div>
          <div class="col-md-2"><label class="form-label fs-13 fw-bold">الاتصال</label><select id="capOnline" class="form-select"><option value="">الكل</option><option value="1" ${state.online === '1' ? 'selected' : ''}>متصل</option><option value="0" ${state.online === '0' ? 'selected' : ''}>غير متصل</option></select></div>
          <div class="col-md-2"><label class="form-label fs-13 fw-bold">المركبة</label><select id="capVehicle" class="form-select"><option value="">الكل</option>${vehicles.map((v) => `<option value="${attr(v.key)}" ${state.vehicle === v.key ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
          <div class="col-12 d-flex gap-2 justify-content-end"><button class="btn btn-ghost" type="button" data-reset>مسح</button><button class="btn btn-brand" type="submit"><i class="bi bi-search me-1"></i> بحث</button></div>
        </div>
      </form>
      <div class="d-flex justify-content-between align-items-center mb-2"><span class="fs-13 text-muted-2" data-caps-count>—</span><button class="btn btn-ghost btn-sm" data-export-caps><i class="bi bi-filetype-csv me-1"></i> تصدير CSV</button></div>
      <div data-caps-box>${loader()}</div>
    </div>`;

    const box = q('[data-caps-box]');
    const form = q('[data-captains-filter]');
    const countEl = q('[data-caps-count]');

    async function load() {
      box.innerHTML = loader();
      const params = new URLSearchParams({ page: state.page, limit: state.limit });
      for (const k of ['q', 'status', 'online', 'verified', 'vehicle']) if (state[k]) params.set(k, state[k]);
      try {
        const data = await DLV.get('/api/admin/captains?' + params.toString());
        state.items = data.captains || [];
        state.total = Number(data.total) || 0;
        countEl.textContent = `${state.total} كابتن`;
        box.innerHTML = tableCard(`<table class="table table-modern align-middle mb-0">
          ${tableHead([{ label: 'الكابتن' }, { label: 'المركبة' }, { label: 'التقييم' }, { label: 'الرحلات' }, { label: 'الأرباح' }, { label: 'الحالة' }, { label: 'الحساب' }, { label: '', cls: 'text-end' }])}
          <tbody>${state.items.length ? state.items.map(captainRow).join('') : emptyRow(8, 'لا يوجد كباتن مطابقون')}</tbody>
        </table>`) + pager(state.page, state.limit, state.total);
      } catch (err) {
        box.innerHTML = errorBlock(err);
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state.q = q('#capQ').value.trim();
      state.status = q('#capStatus').value;
      state.verified = q('#capVerified').value;
      state.online = q('#capOnline').value;
      state.vehicle = q('#capVehicle').value;
      state.page = 1;
      load();
    });
    form.addEventListener('click', (e) => {
      if (!e.target.closest('[data-reset]')) return;
      state.q = state.status = state.verified = state.online = state.vehicle = '';
      state.page = 1;
      q('#capQ').value = '';
      q('#capStatus').value = '';
      q('#capVerified').value = '';
      q('#capOnline').value = '';
      q('#capVehicle').value = '';
      load();
    });
    box.addEventListener('click', (e) => {
      const pg = e.target.closest('[data-page]');
      if (pg) {
        state.page = Number(pg.dataset.page) || 1;
        load();
        return;
      }
      const view = e.target.closest('[data-view-captain]');
      if (view) return openCaptainDrawer(Number(view.dataset.viewCaptain));
      const edit = e.target.closest('[data-edit-captain]');
      if (edit) return openCaptainEdit(Number(edit.dataset.editCaptain), false);
    });
    q('[data-export-caps]').addEventListener('click', () => {
      DLV.csv(
        `captains-${DLV.todayKey()}.csv`,
        [
          ['الاسم', 'الهاتف', 'المركبة', 'اللوحة', 'التقييم', 'الرحلات', 'صافي الأرباح', 'العمولة المستحقة', 'مفعّل', 'متصل', 'الحساب'],
          ...state.items.map((c) => [c.name, c.phone, c.vehicle_type, c.plate_number, c.rating_avg, c.total_trips, c.net_earnings, c.commission_due, c.verified ? 'نعم' : 'لا', c.online ? 'نعم' : 'لا', c.status])
        ]
      );
    });

    await load();
  }

  async function openCaptainDrawer(id) {
    openDrawer('بيانات الكابتن', loader());
    let data;
    try {
      data = await DLV.get('/api/admin/captains/' + id);
    } catch (err) {
      openDrawer('خطأ', errorBlock(err));
      return;
    }
    const cp = data.captain;
    const orders = data.orders || [];
    const reviews = data.reviews || [];
    const settlements = data.settlements || [];
    const documents = data.documents || [];
    const documentNames = {
      national_id: 'البطاقة الشخصية',
      criminal_record: 'صحيفة الحالة الجنائية',
      driving_license: 'رخصة القيادة',
      vehicle_license: 'رخصة المركبة',
      vehicle_photo: 'صورة المركبة',
      selfie: 'صورة شخصية'
    };
    openDrawer(cp.name, `<div class="page-enter">
      <div class="d-flex align-items-center gap-3 mb-3">
        ${avatarOf(cp.name, 'lg')}
        <div class="flex-grow-1 min-w-0">
          <h5 class="mb-1">${esc(cp.name)}</h5>
          <div class="fs-13 text-muted-2">${esc(cp.phone)} • ${esc(cp.email || 'بدون بريد')}</div>
          <div class="d-flex flex-wrap gap-1 mt-2">${onlinePill(cp.online)}${verifyPill(cp.verified)}${userStatusPill(cp.status)}</div>
        </div>
        <div class="text-center"><div class="rating-big">${DLV.num(cp.rating_avg).toFixed(1)}</div>${DLV.stars(cp.rating_avg)}</div>
      </div>

      <div class="d-flex flex-wrap gap-2 mb-3">
        <button class="btn btn-brand btn-sm" data-edit-captain="${cp.id}"><i class="bi bi-pencil me-1"></i> تعديل البيانات</button>
        <a class="btn btn-ghost btn-sm" href="#/orders?captain_id=${cp.user_id}"><i class="bi bi-receipt me-1"></i> طلباته</a>
        <a class="btn btn-ghost btn-sm" href="#/settlements"><i class="bi bi-cash-coin me-1"></i> التسويات</a>
      </div>

      <div class="drawer-section">
        <h6><i class="bi bi-wallet2"></i> المحاسبة</h6>
        <div class="kv-line"><span>صافي أرباحه</span><span class="text-brand">${cash(cp.net_earnings)}</span></div>
        <div class="kv-line"><span>إجمالي المبيعات</span><span>${cash(cp.gross_total)}</span></div>
        <div class="kv-line"><span>إجمالي العمولات</span><span>${cash(cp.commission_total)}</span></div>
        <div class="kv-line"><span>عمولة مستحقة غير محصّلة</span><span class="text-danger">${cash(cp.commission_due)}</span></div>
        <div class="kv-line"><span>الرحلات المكتملة</span><span>${DLV.num(cp.trips_done)}</span></div>
      </div>

      <div class="drawer-section">
        <h6><i class="bi bi-person-vcard"></i> البيانات والمركبة</h6>
        <div class="kv-line"><span>المركبة</span><span>${esc(vehicleLabel(cp.vehicle_type))} ${esc(cp.vehicle_model || '')}</span></div>
        <div class="kv-line"><span>اللون</span><span>${esc(cp.vehicle_color || '—')}</span></div>
        <div class="kv-line"><span>اللوحة</span><span>${esc(cp.plate_number || '—')}</span></div>
        <div class="kv-line"><span>الرخصة</span><span>${esc(cp.license_number || '—')}</span></div>
        <div class="kv-line"><span>المدينة</span><span>${esc(cp.city || '—')}</span></div>
        <div class="kv-line"><span>العنوان</span><span>${esc(cp.address || '—')}</span></div>
        <div class="kv-line"><span>آخر ظهور</span><span>${esc(cp.last_seen ? DLV.date(cp.last_seen) : '—')}</span></div>
        ${cp.bio ? `<p class="fs-13 text-muted-2 mt-2 mb-0">${esc(cp.bio)}</p>` : ''}
        ${cp.notes ? `<div class="help-text mt-2"><i class="bi bi-journal-text"></i> ${esc(cp.notes)}</div>` : ''}
      </div>

      ${cp.lat && cp.lng ? `<div class="drawer-section"><h6><i class="bi bi-geo-alt"></i> آخر موقع</h6><div class="map-picker" id="capMap" style="height:210px"></div></div>` : ''}

      <div class="drawer-section">
        <h6><i class="bi bi-file-earmark-lock2"></i> مستندات التوثيق (${documents.length})</h6>
        ${documents.length ? `<div class="d-grid gap-2">${documents.map((d) => `<div class="p-2 rounded-3" style="background:var(--surface);border:1px solid var(--line)">
          <div class="d-flex align-items-center justify-content-between gap-2"><b class="fs-13">${esc(documentNames[d.type] || d.type)}</b><span class="chip ${d.status === 'verified' ? 'success' : d.status === 'rejected' ? 'danger' : 'accent'}">${d.status === 'verified' ? 'معتمد' : d.status === 'rejected' ? 'مرفوض' : 'قيد المراجعة'}</span></div>
          <div class="d-flex gap-2 mt-2">${d.file_url ? `<a class="btn btn-ghost btn-sm" href="${attr(d.file_url)}" target="_blank" rel="noopener"><i class="bi bi-eye me-1"></i> عرض</a>` : ''}
            ${d.status !== 'verified' ? `<button class="btn btn-brand btn-sm" data-doc-review="${d.id}" data-doc-status="verified"><i class="bi bi-check2 me-1"></i> اعتماد</button>` : ''}
            ${d.status !== 'rejected' ? `<button class="btn btn-ghost btn-sm text-danger" data-doc-review="${d.id}" data-doc-status="rejected"><i class="bi bi-x me-1"></i> رفض</button>` : ''}
          </div>
        </div>`).join('')}</div>` : '<p class="fs-13 text-muted-2 mb-0">لم يرفع الكابتن مستندات بعد.</p>'}
      </div>

      <div class="drawer-section">
        <h6><i class="bi bi-receipt-cutoff"></i> آخر الطلبات</h6>
        ${orders.length
          ? `<div class="table-responsive"><table class="table table-modern mb-0"><thead><tr><th>الطلب</th><th>القيمة</th><th>الحالة</th><th></th></tr></thead><tbody>
              ${orders.map((o) => `<tr><td><div class="fs-13 fw-bold">#${esc(o.code)}</div><div class="tiny text-muted-2">${esc(DLV.date(o.created_at))}</div></td><td class="nowrap">${cash(o.price)}</td><td>${DLV.statusPill(o.status)}</td><td class="text-end"><button class="actions-btn" data-view-order="${o.id}"><i class="bi bi-eye"></i></button></td></tr>`).join('')}
            </tbody></table></div>`
          : '<p class="fs-13 text-muted-2 mb-0">لا توجد طلبات بعد.</p>'}
      </div>

      <div class="drawer-section">
        <h6><i class="bi bi-star"></i> التقييمات (${reviews.length})</h6>
        ${reviews.length
          ? `<div class="d-grid gap-2">${reviews.slice(0, 8).map((r) => `<div class="p-2 rounded-3" style="background:var(--surface);border:1px solid var(--line)">
              <div class="d-flex justify-content-between gap-2"><span class="fs-13 fw-bold">${esc(r.customer_name)}</span>${DLV.stars(r.rating)}</div>
              <div class="fs-13 text-muted-2">${esc(r.comment || 'بدون تعليق')}</div>
            </div>`).join('')}</div>`
          : '<p class="fs-13 text-muted-2 mb-0">لا توجد تقييمات.</p>'}
      </div>

      <div class="drawer-section mb-0">
        <h6><i class="bi bi-cash-stack"></i> التسويات (${settlements.length})</h6>
        ${settlements.length
          ? settlements.map((s) => `<div class="kv-line"><span>${esc(String(s.period_start || '').slice(0, 10))} → ${esc(String(s.period_end || '').slice(0, 10))} ${settlePill(s.status)}</span><span>${cash(s.direction === 'collect' ? s.commission : s.net)}</span></div>`).join('')
          : '<p class="fs-13 text-muted-2 mb-0">لا توجد تسويات.</p>'}
      </div>
    </div>`);

    if (cp.lat && cp.lng) {
      const map = DLV.createMap('#capMap', { zoom: 15, center: [cp.lat, cp.lng] });
      if (map) {
        L.marker([cp.lat, cp.lng], { icon: DLV.captainMarkerIcon() }).addTo(map).bindPopup(cp.name);
        setTimeout(() => map.invalidateSize(), 300);
      }
    }

    const body = q('#drawerBody');
    body.onclick = async (e) => {
      const edit = e.target.closest('[data-edit-captain]');
      if (edit) openCaptainEdit(Number(edit.dataset.editCaptain), true);
      const view = e.target.closest('[data-view-order]');
      if (view) openOrderDrawer(Number(view.dataset.viewOrder));
      const review = e.target.closest('[data-doc-review]');
      if (review) {
        review.disabled = true;
        try {
          await DLV.patch('/api/admin/captain-documents/' + review.dataset.docReview, { status: review.dataset.docStatus });
          DLV.toast(review.dataset.docStatus === 'verified' ? 'تم اعتماد المستند ✅' : 'تم رفض المستند', review.dataset.docStatus === 'verified' ? 'success' : 'warning');
          openCaptainDrawer(cp.id);
        } catch (err) {
          review.disabled = false;
          DLV.toast(err.message, 'error');
        }
      }
    };
  }

  async function openCaptainEdit(id, reopen) {
    let cp;
    try {
      const data = await DLV.get('/api/admin/captains/' + id);
      cp = data.captain;
    } catch (err) {
      return DLV.toast(err.message, 'error');
    }
    closeDrawer();
    const vehicles = (DLV.meta && DLV.meta.vehicles) || [];
    openModal({
      title: `تعديل الكابتن — ${cp.name}`,
      size: 'lg',
      body: `<form id="captainForm" class="row g-2">
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الاسم</label><input class="form-control" name="name" value="${attr(cp.name)}" required></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الهاتف</label><input class="form-control" value="${attr(cp.phone)}" disabled></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">البريد</label><input class="form-control" name="email" type="email" value="${attr(cp.email || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">المدينة</label><input class="form-control" name="city" value="${attr(cp.city || '')}"></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">العنوان</label><input class="form-control" name="address" value="${attr(cp.address || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">نوع المركبة</label><select class="form-select" name="vehicle_type">${vehicles.map((v) => `<option value="${attr(v.key)}" ${cp.vehicle_type === v.key ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">موديل المركبة</label><input class="form-control" name="vehicle_model" value="${attr(cp.vehicle_model || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">لون المركبة</label><input class="form-control" name="vehicle_color" value="${attr(cp.vehicle_color || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">رقم اللوحة</label><input class="form-control" name="plate_number" value="${attr(cp.plate_number || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">رقم الرخصة</label><input class="form-control" name="license_number" value="${attr(cp.license_number || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">حالة الحساب</label><select class="form-select" name="status"><option value="active" ${cp.status === 'active' ? 'selected' : ''}>نشط</option><option value="pending" ${cp.status === 'pending' ? 'selected' : ''}>قيد المراجعة</option><option value="suspended" ${cp.status === 'suspended' ? 'selected' : ''}>موقوف</option></select></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">نبذة</label><textarea class="form-control" name="bio" rows="2">${esc(cp.bio || '')}</textarea></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">ملاحظات الإدارة</label><textarea class="form-control" name="notes" rows="2">${esc(cp.notes || '')}</textarea></div>
        <div class="col-md-4"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="verified" id="capVerifiedSw" ${cp.verified ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="capVerifiedSw">حساب مفعّل</label></div></div>
        <div class="col-md-4"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="online" id="capOnlineSw" ${cp.online ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="capOnlineSw">متصل</label></div></div>
        <div class="col-md-4"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="available" id="capAvailSw" ${cp.available ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="capAvailSw">متاح للطلبات</label></div></div>
        <div class="col-12 text-end mt-2"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ البيانات</button></div>
      </form>`,
      onMount(el, modal) {
        q('#captainForm', el).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const fd = new FormData(form);
          const payload = Object.fromEntries(fd.entries());
          payload.verified = form.querySelector('[name=verified]').checked;
          payload.online = form.querySelector('[name=online]').checked;
          payload.available = form.querySelector('[name=available]').checked;
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            await DLV.patch('/api/admin/captains/' + cp.id, payload);
            G.captainsList = null;
            DLV.toast('تم تحديث بيانات الكابتن ✅', 'success');
            modal.modal.hide();
            refreshBars().catch(() => {});
            if (reopen) openCaptainDrawer(cp.id);
            else onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6500);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }
  /* ============================================================
     العملاء
     ============================================================ */
  function customerRow(cu) {
    return `<tr>
      <td><div class="d-flex align-items-center gap-2">${avatarOf(cu.name, 'sm')}
        <div class="min-w-0"><div class="fw-bold fs-13">${esc(cu.name)}</div><div class="tiny text-muted-2">${esc(cu.phone)}</div></div></div></td>
      <td><div class="fs-13">${esc(cu.city || '—')}</div><div class="tiny text-muted-2">${esc(cu.email || '')}</div></td>
      <td>${DLV.num(cu.orders_count)} <span class="tiny text-muted-2">(${DLV.num(cu.completed_count)} مكتمل)</span></td>
      <td class="fw-bold text-brand nowrap">${cash(cu.total_spent)}</td>
      <td class="tiny text-muted-2 nowrap">${cu.last_order_at ? esc(DLV.date(cu.last_order_at)) : '—'}</td>
      <td>${userStatusPill(cu.status)}</td>
      <td class="text-end nowrap"><div class="row-actions justify-content-end">
        <button class="actions-btn" data-view-customer="${cu.id}" title="تفاصيل"><i class="bi bi-eye"></i></button>
        <button class="actions-btn" data-edit-customer="${cu.id}" title="تعديل"><i class="bi bi-pencil"></i></button>
      </div></td>
    </tr>`;
  }

  async function renderCustomers(query) {
    setHeader('العملاء', 'قاعدة بيانات العملاء وحساباتهم');
    const state = {
      page: Number(query.get('page')) || 1,
      q: query.get('q') || '',
      status: query.get('status') || '',
      limit: 20,
      total: 0,
      items: []
    };
    q('#view').innerHTML = `<div class="page-enter">
      <form class="filter-bar mb-3" data-customers-filter>
        <div class="row g-2 align-items-end">
          <div class="col-md-6"><label class="form-label fs-13 fw-bold">بحث</label><input id="cusQ" class="form-control" value="${attr(state.q)}" placeholder="اسم، هاتف، بريد، مدينة…"></div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">الحالة</label><select id="cusStatus" class="form-select"><option value="">الكل</option><option value="active" ${state.status === 'active' ? 'selected' : ''}>نشط</option><option value="pending" ${state.status === 'pending' ? 'selected' : ''}>قيد المراجعة</option><option value="suspended" ${state.status === 'suspended' ? 'selected' : ''}>موقوف</option></select></div>
          <div class="col-md-3 d-flex gap-2"><button class="btn btn-brand flex-grow-1" type="submit"><i class="bi bi-search me-1"></i> بحث</button><button class="btn btn-ghost" type="button" data-reset>مسح</button></div>
        </div>
      </form>
      <div class="d-flex justify-content-between align-items-center mb-2">
        <span class="fs-13 text-muted-2" data-cus-count>—</span>
        <button class="btn btn-ghost btn-sm" data-export-cus><i class="bi bi-filetype-csv me-1"></i> تصدير CSV</button>
      </div>
      <div data-cus-box>${loader()}</div>
    </div>`;

    const box = q('[data-cus-box]');
    const form = q('[data-customers-filter]');
    const countEl = q('[data-cus-count]');

    async function load() {
      box.innerHTML = loader();
      const params = new URLSearchParams({ page: state.page, limit: state.limit });
      if (state.q) params.set('q', state.q);
      if (state.status) params.set('status', state.status);
      try {
        const data = await DLV.get('/api/admin/customers?' + params.toString());
        state.items = data.customers || [];
        state.total = Number(data.total) || 0;
        countEl.textContent = `${state.total} عميل`;
        box.innerHTML = tableCard(`<table class="table table-modern align-middle mb-0">
          ${tableHead([{ label: 'العميل' }, { label: 'المدينة / البريد' }, { label: 'الطلبات' }, { label: 'إجمالي الإنفاق' }, { label: 'آخر طلب' }, { label: 'الحالة' }, { label: '', cls: 'text-end' }])}
          <tbody>${state.items.length ? state.items.map(customerRow).join('') : emptyRow(7, 'لا يوجد عملاء مطابقون')}</tbody>
        </table>`) + pager(state.page, state.limit, state.total);
      } catch (err) {
        box.innerHTML = errorBlock(err);
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state.q = q('#cusQ').value.trim();
      state.status = q('#cusStatus').value;
      state.page = 1;
      load();
    });
    form.addEventListener('click', (e) => {
      if (!e.target.closest('[data-reset]')) return;
      state.q = state.status = '';
      state.page = 1;
      q('#cusQ').value = '';
      q('#cusStatus').value = '';
      load();
    });
    box.addEventListener('click', (e) => {
      const pg = e.target.closest('[data-page]');
      if (pg) {
        state.page = Number(pg.dataset.page) || 1;
        load();
        return;
      }
      const view = e.target.closest('[data-view-customer]');
      if (view) return openCustomerDrawer(Number(view.dataset.viewCustomer));
      const edit = e.target.closest('[data-edit-customer]');
      if (edit) return openCustomerEdit(Number(edit.dataset.editCustomer), false);
    });
    q('[data-export-cus]').addEventListener('click', () => {
      DLV.csv(
        `customers-${DLV.todayKey()}.csv`,
        [
          ['الاسم', 'الهاتف', 'البريد', 'المدينة', 'العنوان', 'الطلبات', 'المكتملة', 'إجمالي الإنفاق', 'الحالة', 'تاريخ التسجيل'],
          ...state.items.map((c) => [c.name, c.phone, c.email || '', c.city || '', c.address || '', c.orders_count, c.completed_count, c.total_spent, c.status, DLV.date(c.created_at, false)])
        ]
      );
    });

    await load();
  }

  async function openCustomerDrawer(id) {
    openDrawer('بيانات العميل', loader());
    let data;
    try {
      data = await DLV.get('/api/admin/customers/' + id);
    } catch (err) {
      openDrawer('خطأ', errorBlock(err));
      return;
    }
    const cu = data.customer;
    const orders = data.orders || [];
    const reviews = data.reviews || [];
    openDrawer(cu.name, `<div class="page-enter">
      <div class="d-flex align-items-center gap-3 mb-3">
        ${avatarOf(cu.name, 'lg')}
        <div class="flex-grow-1 min-w-0">
          <h5 class="mb-1">${esc(cu.name)}</h5>
          <div class="fs-13 text-muted-2">${esc(cu.phone)} • ${esc(cu.email || 'بدون بريد')}</div>
          <div class="mt-2">${userStatusPill(cu.status)}</div>
        </div>
        <button class="btn btn-brand btn-sm" data-edit-customer="${cu.id}"><i class="bi bi-pencil me-1"></i> تعديل</button>
      </div>

      <div class="row g-2 mb-3">
        <div class="col-4"><div class="mini-stat text-center"><div class="fw-black fs-5">${DLV.num(cu.orders_count)}</div><div class="tiny text-muted-2">طلب</div></div></div>
        <div class="col-4"><div class="mini-stat text-center"><div class="fw-black fs-5 text-brand">${DLV.num(cu.completed_count)}</div><div class="tiny text-muted-2">مكتمل</div></div></div>
        <div class="col-4"><div class="mini-stat text-center"><div class="fw-black fs-5">${DLV.money(cu.total_spent)}</div><div class="tiny text-muted-2">إنفاق</div></div></div>
      </div>

      <div class="drawer-section">
        <h6><i class="bi bi-person-lines-fill"></i> البيانات</h6>
        <div class="kv-line"><span>المدينة</span><span>${esc(cu.city || '—')}</span></div>
        <div class="kv-line"><span>العنوان</span><span>${esc(cu.address || '—')}</span></div>
        <div class="kv-line"><span>آخر طلب</span><span>${esc(cu.last_order_at ? DLV.date(cu.last_order_at) : '—')}</span></div>
        <div class="kv-line"><span>تاريخ التسجيل</span><span>${esc(DLV.date(cu.created_at))}</span></div>
        ${cu.notes ? `<div class="help-text mt-2"><i class="bi bi-journal-text"></i> ${esc(cu.notes)}</div>` : ''}
      </div>

      <div class="drawer-section">
        <h6><i class="bi bi-receipt-cutoff"></i> آخر الطلبات</h6>
        ${orders.length
          ? `<div class="table-responsive"><table class="table table-modern mb-0"><thead><tr><th>الطلب</th><th>القيمة</th><th>الحالة</th><th></th></tr></thead><tbody>
              ${orders.map((o) => `<tr><td><div class="fs-13 fw-bold">#${esc(o.code)}</div><div class="tiny text-muted-2">${esc(DLV.date(o.created_at))}</div></td><td class="nowrap">${cash(o.price)}</td><td>${DLV.statusPill(o.status)}</td><td class="text-end"><button class="actions-btn" data-view-order="${o.id}"><i class="bi bi-eye"></i></button></td></tr>`).join('')}
            </tbody></table></div>`
          : '<p class="fs-13 text-muted-2 mb-0">لا توجد طلبات بعد.</p>'}
      </div>

      <div class="drawer-section mb-0">
        <h6><i class="bi bi-star"></i> تقييماته (${reviews.length})</h6>
        ${reviews.length
          ? `<div class="d-grid gap-2">${reviews.slice(0, 8).map((r) => `<div class="p-2 rounded-3" style="background:var(--surface);border:1px solid var(--line)">
              <div class="d-flex justify-content-between gap-2"><span class="fs-13 fw-bold">كابتن: ${esc(r.captain_name)}</span>${DLV.stars(r.rating)}</div>
              <div class="fs-13 text-muted-2">${esc(r.comment || 'بدون تعليق')}</div>
            </div>`).join('')}</div>`
          : '<p class="fs-13 text-muted-2 mb-0">لا توجد تقييمات.</p>'}
      </div>
    </div>`);

    const body = q('#drawerBody');
    body.onclick = (e) => {
      const edit = e.target.closest('[data-edit-customer]');
      if (edit) openCustomerEdit(Number(edit.dataset.editCustomer), true);
      const view = e.target.closest('[data-view-order]');
      if (view) openOrderDrawer(Number(view.dataset.viewOrder));
    };
  }

  async function openCustomerEdit(id, reopen) {
    let cu;
    try {
      const data = await DLV.get('/api/admin/customers/' + id);
      cu = data.customer;
    } catch (err) {
      return DLV.toast(err.message, 'error');
    }
    closeDrawer();
    openModal({
      title: `تعديل العميل — ${cu.name}`,
      body: `<form id="customerForm" class="row g-2">
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الاسم</label><input class="form-control" name="name" value="${attr(cu.name)}" required></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الهاتف</label><input class="form-control" value="${attr(cu.phone)}" disabled></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">البريد</label><input class="form-control" name="email" type="email" value="${attr(cu.email || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">المدينة</label><input class="form-control" name="city" value="${attr(cu.city || '')}"></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">العنوان</label><textarea class="form-control" name="address" rows="2">${esc(cu.address || '')}</textarea></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">حالة الحساب</label><select class="form-select" name="status"><option value="active" ${cu.status === 'active' ? 'selected' : ''}>نشط</option><option value="pending" ${cu.status === 'pending' ? 'selected' : ''}>قيد المراجعة</option><option value="suspended" ${cu.status === 'suspended' ? 'selected' : ''}>موقوف</option></select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">ملاحظات الإدارة</label><input class="form-control" name="notes" value="${attr(cu.notes || '')}"></div>
        <div class="col-12 text-end mt-2"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ</button></div>
      </form>`,
      onMount(el, modal) {
        q('#customerForm', el).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const payload = Object.fromEntries(new FormData(form).entries());
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            await DLV.patch('/api/admin/customers/' + cu.id, payload);
            DLV.toast('تم تحديث بيانات العميل ✅', 'success');
            modal.modal.hide();
            if (reopen) openCustomerDrawer(cu.id);
            else onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }

  /* ============================================================
     الخدمات والأسعار
     ============================================================ */
  async function renderServices(query) {
    const tab = ['services', 'vehicles', 'zones'].includes(query.get('tab')) ? query.get('tab') : 'services';
    setHeader('الخدمات والأسعار', 'الخدمات والمركبات ونطاق التشغيل');
    const data = await DLV.get('/api/admin/services');
    const services = data.services || [];
    const vehicles = data.vehicles || [];
    const zones = data.zones || [];
    let adminS = DLV.settings || {};
    try {
      adminS = await getSettings();
    } catch (e) {
      /* تجاهل — سيظهر 0% */
    }

    let body = '';
    if (tab === 'services') {
      body = `<div class="d-flex justify-content-between align-items-center mb-2">
          <span class="fs-13 text-muted-2">${services.length} خدمة</span>
          <button class="btn btn-brand btn-sm" data-add-service><i class="bi bi-plus-lg me-1"></i> خدمة جديدة</button>
        </div>
        ${tableCard(`<table class="table table-modern align-middle mb-0">
          ${tableHead([{ label: 'الخدمة' }, { label: 'الوصف' }, { label: 'أجرة أساسية' }, { label: 'لكل كم' }, { label: 'أقل سعر' }, { label: 'معامل' }, { label: 'الحالة' }, { label: 'الترتيب' }, { label: '', cls: 'text-end' }])}
          <tbody>${services.length
            ? services.map((s) => `<tr>
                <td><div class="fw-bold fs-13">${esc(s.name)}</div><div class="tiny text-muted-2">${esc(s.key)}</div></td>
                <td class="d-none d-lg-table-cell" style="max-width:260px"><div class="fs-13 text-muted-2 line-clamp-2">${esc(s.description || '')}</div></td>
                <td>${cash(s.base_fare)}</td>
                <td>${cash(s.per_km)}</td>
                <td>${cash(s.min_fare)}</td>
                <td>×${DLV.num(s.multiplier)}</td>
                <td>${s.active ? '<span class="badge-soft success">مفعّلة</span>' : '<span class="badge-soft">متوقفة</span>'}</td>
                <td>${s.sort}</td>
                <td class="text-end"><button class="actions-btn" data-edit-service="${s.id}"><i class="bi bi-pencil"></i></button></td>
              </tr>`).join('')
            : emptyRow(9, 'لا توجد خدمات')}</tbody>
        </table>`)}`;
    } else if (tab === 'vehicles') {
      body = `<div class="d-flex justify-content-between align-items-center mb-2">
          <span class="fs-13 text-muted-2">${vehicles.length} مركبة</span>
          <button class="btn btn-brand btn-sm" data-add-vehicle><i class="bi bi-plus-lg me-1"></i> مركبة جديدة</button>
        </div>
        ${tableCard(`<table class="table table-modern align-middle mb-0">
          ${tableHead([{ label: 'المركبة' }, { label: 'الوصف' }, { label: 'السعة' }, { label: 'معامل السعر' }, { label: 'الحالة' }, { label: 'الترتيب' }, { label: '', cls: 'text-end' }])}
          <tbody>${vehicles.length
            ? vehicles.map((v) => `<tr>
                <td><div class="d-flex align-items-center gap-2"><img src="${attr(DLV.vehicleImg(v.key))}" alt="" style="width:38px;height:38px;object-fit:contain"><div><div class="fw-bold fs-13">${esc(v.name)}</div><div class="tiny text-muted-2">${esc(v.key)}</div></div></div></td>
                <td class="d-none d-lg-table-cell" style="max-width:260px"><div class="fs-13 text-muted-2 line-clamp-2">${esc(v.description || '')}</div></td>
                <td>${esc(v.capacity || '—')}</td>
                <td>×${DLV.num(v.multiplier)}</td>
                <td>${v.active ? '<span class="badge-soft success">مفعّلة</span>' : '<span class="badge-soft">متوقفة</span>'}</td>
                <td>${v.sort}</td>
                <td class="text-end"><button class="actions-btn" data-edit-vehicle="${v.id}"><i class="bi bi-pencil"></i></button></td>
              </tr>`).join('')
            : emptyRow(7, 'لا توجد مركبات')}</tbody>
        </table>`)}`;
    } else {
      body = `<div class="card-soft p-3 mb-3 d-flex gap-2 align-items-center" style="background:var(--accent-light);border-color:var(--accent)">
          <i class="bi bi-info-circle text-accent-dark"></i>
          <div class="fs-13">نطاق التشغيل يحدد مركز الخدمة ونصف القطر. الطلبات خارج النطاق تُسعّر بمعامل إضافي.</div>
        </div>
        ${tableCard(`<table class="table table-modern align-middle mb-0">
          ${tableHead([{ label: 'المنطقة' }, { label: 'المركز' }, { label: 'نصف القطر' }, { label: 'معامل خارج النطاق' }, { label: 'الحالة' }, { label: '', cls: 'text-end' }])}
          <tbody>${zones.length
            ? zones.map((z) => `<tr>
                <td class="fw-bold fs-13">${esc(z.name)}</td>
                <td class="tiny text-muted-2">${DLV.num(z.center_lat, 0).toFixed(4)}, ${DLV.num(z.center_lng, 0).toFixed(4)}</td>
                <td>${DLV.num(z.radius_km)} كم</td>
                <td>×${DLV.num(z.outside_multiplier)}</td>
                <td>${z.active ? '<span class="badge-soft success">مفعّلة</span>' : '<span class="badge-soft">متوقفة</span>'}</td>
                <td class="text-end"><button class="actions-btn" data-edit-zone="${z.id}"><i class="bi bi-pencil"></i></button></td>
              </tr>`).join('')
            : emptyRow(6, 'لا توجد مناطق')}</tbody>
        </table>`)}`;
    }

    q('#view').innerHTML = `<div class="page-enter">
      <div class="card-soft p-3 mb-3">
        <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
          <h6 class="mb-0"><i class="bi bi-percent text-brand me-1"></i> إعدادات التسعير العامة</h6>
          <span class="tiny text-muted-2">تُطبَّق على كل الطلبات الجديدة</span>
        </div>
        <div class="row g-2 align-items-end">
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">نسبة عمولة المنصة (%)</label>
            <input class="form-control" type="number" id="priceCommission" min="0" max="90" step="0.5" value="${attr((DLV.num(adminS.commission_rate) * 100).toFixed(1).replace('.0', ''))}"></div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">معامل خارج النطاق</label>
            <input class="form-control" type="number" id="priceOutside" min="1" max="5" step="0.1" value="${attr(adminS.outside_multiplier || 1.5)}"></div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">نطاق الخدمة (كم)</label>
            <input class="form-control" type="number" id="priceRadius" min="0" step="0.5" value="${attr(adminS.service_radius_km || 12)}"></div>
          <div class="col-md-3"><button class="btn btn-brand w-100" type="button" data-save-pricing><i class="bi bi-check2 me-1"></i> حفظ التسعير</button></div>
        </div>
      </div>
      <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
        <div class="pill-tabs">
          <button type="button" class="${tab === 'services' ? 'active' : ''}" data-svc-tab="services"><i class="bi bi-sliders2 me-1"></i> الخدمات</button>
          <button type="button" class="${tab === 'vehicles' ? 'active' : ''}" data-svc-tab="vehicles"><i class="bi bi-scooter me-1"></i> المركبات</button>
          <button type="button" class="${tab === 'zones' ? 'active' : ''}" data-svc-tab="zones"><i class="bi bi-geo-alt me-1"></i> المناطق والنطاق</button>
        </div>
        <span class="fs-13 text-muted-2"><i class="bi bi-percent me-1"></i> العمولة الحالية ${Math.round(DLV.num(adminS.commission_rate) * 100)}%</span>
      </div>
      <div data-svc-body>${body}</div>
    </div>`;

    q('#view').onclick = async (e) => {
      const tabBtn = e.target.closest('[data-svc-tab]');
      if (tabBtn) return go('#/services?tab=' + tabBtn.dataset.svcTab);
      if (e.target.closest('[data-save-pricing]')) {
        const btn = e.target.closest('[data-save-pricing]');
        const commission = Number(q('#priceCommission').value);
        const outside = Number(q('#priceOutside').value);
        const radius = Number(q('#priceRadius').value);
        if (!Number.isFinite(commission) || commission < 0 || commission > 90) return DLV.toast('نسبة العمولة يجب أن تكون بين 0 و 90', 'warning');
        if (!Number.isFinite(outside) || outside < 1 || outside > 5) return DLV.toast('معامل خارج النطاق يجب أن يكون بين 1 و 5', 'warning');
        DLV.btnLoading(btn, true, 'جارٍ الحفظ');
        try {
          const res = await DLV.patch('/api/admin/settings', {
            commission_rate: Math.round(commission * 100) / 10000,
            outside_multiplier: outside,
            service_radius_km: radius || 12
          });
          G.settings = res.settings || G.settings;
          DLV.settings = { ...DLV.settings, ...(res.settings || {}) };
          DLV.toast('تم حفظ إعدادات التسعير ✅', 'success');
          onRoute();
        } catch (err) {
          DLV.toast(err.message, 'error', 6000);
          DLV.btnLoading(btn, false);
        }
        return;
      }
      if (e.target.closest('[data-add-service]')) return openServiceModal();
      if (e.target.closest('[data-add-vehicle]')) return openVehicleModal();
      const s = e.target.closest('[data-edit-service]');
      if (s) return openServiceModal(services.find((x) => x.id === Number(s.dataset.editService)));
      const v = e.target.closest('[data-edit-vehicle]');
      if (v) return openVehicleModal(vehicles.find((x) => x.id === Number(v.dataset.editVehicle)));
      const z = e.target.closest('[data-edit-zone]');
      if (z) return openZoneModal(zones.find((x) => x.id === Number(z.dataset.editZone)));
    };
  }

  function moneyField(label, name, value, opts = {}) {
    return `<div class="${opts.col || 'col-md-4'}"><label class="form-label fs-13 fw-bold">${esc(label)}</label>
      <input class="form-control" type="number" min="0" step="${opts.step || '0.5'}" name="${attr(name)}" value="${attr(value ?? 0)}"></div>`;
  }

  function openServiceModal(s) {
    const isNew = !s;
    const x = s || { name: '', key: '', description: '', icon: 'bag', base_fare: 10, per_km: 5, per_min: 0, min_fare: 15, multiplier: 1, sort: 0, active: 1 };
    openModal({
      title: isNew ? 'خدمة جديدة' : `تعديل الخدمة — ${x.name}`,
      size: 'lg',
      body: `<form id="serviceForm" class="row g-2">
        ${isNew ? `<div class="col-md-4"><label class="form-label fs-13 fw-bold">المفتاح (إنجليزي)</label><input class="form-control" name="key" required placeholder="people"></div>` : ''}
        <div class="col-md-4"><label class="form-label fs-13 fw-bold">الاسم</label><input class="form-control" name="name" value="${attr(x.name)}" required></div>
        <div class="col-md-4"><label class="form-label fs-13 fw-bold">الأيقونة (bootstrap)</label><input class="form-control" name="icon" value="${attr(x.icon || 'bag')}" placeholder="bag"></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">الوصف</label><input class="form-control" name="description" value="${attr(x.description || '')}"></div>
        ${moneyField('الأجرة الأساسية', 'base_fare', x.base_fare)}
        ${moneyField('سعر الكيلومتر', 'per_km', x.per_km)}
        ${moneyField('سعر الدقيقة', 'per_min', x.per_min)}
        ${moneyField('أقل سعر', 'min_fare', x.min_fare)}
        ${moneyField('معامل السعر', 'multiplier', x.multiplier, { step: '0.05' })}
        ${moneyField('الترتيب', 'sort', x.sort, { step: '1' })}
        <div class="col-md-4 d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" name="active" id="svcActive" ${x.active ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="svcActive">مفعّلة</label></div></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ</button></div>
      </form>`,
      onMount(el, modal) {
        q('#serviceForm', el).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.active = form.querySelector('[name=active]').checked;
          ['base_fare', 'per_km', 'per_min', 'min_fare', 'multiplier', 'sort'].forEach((k) => (payload[k] = Number(payload[k])));
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            if (isNew) await DLV.post('/api/admin/services', payload);
            else await DLV.patch('/api/admin/services/' + x.id, payload);
            DLV.meta = null;
            await DLV.loadMeta(true);
            DLV.toast('تم حفظ الخدمة ✅', 'success');
            modal.modal.hide();
            onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }

  function openVehicleModal(v) {
    const isNew = !v;
    const x = v || { name: '', key: '', description: '', capacity: '', multiplier: 1, sort: 0, active: 1 };
    openModal({
      title: isNew ? 'مركبة جديدة' : `تعديل المركبة — ${x.name}`,
      body: `<form id="vehicleForm" class="row g-2">
        ${isNew ? `<div class="col-md-6"><label class="form-label fs-13 fw-bold">المفتاح (إنجليزي)</label><input class="form-control" name="key" required placeholder="motorcycle"></div>` : ''}
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الاسم</label><input class="form-control" name="name" value="${attr(x.name)}" required></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">الوصف</label><input class="form-control" name="description" value="${attr(x.description || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">السعة</label><input class="form-control" name="capacity" value="${attr(x.capacity || '')}" placeholder="حتى 15 كجم"></div>
        ${moneyField('معامل السعر', 'multiplier', x.multiplier, { col: 'col-md-3', step: '0.05' })}
        ${moneyField('الترتيب', 'sort', x.sort, { col: 'col-md-3', step: '1' })}
        <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="active" id="vehActive" ${x.active ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="vehActive">مفعّلة</label></div></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ</button></div>
      </form>`,
      onMount(el, modal) {
        q('#vehicleForm', el).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.active = form.querySelector('[name=active]').checked;
          payload.multiplier = Number(payload.multiplier);
          payload.sort = Number(payload.sort);
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            if (isNew) await DLV.post('/api/admin/vehicles', payload);
            else await DLV.patch('/api/admin/vehicles/' + x.id, payload);
            DLV.meta = null;
            await DLV.loadMeta(true);
            DLV.toast('تم حفظ المركبة ✅', 'success');
            modal.modal.hide();
            onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }

  function openZoneModal(z) {
    openModal({
      title: `تعديل المنطقة — ${z.name}`,
      body: `<form id="zoneForm" class="row g-2">
        <div class="col-12"><label class="form-label fs-13 fw-bold">اسم المنطقة</label><input class="form-control" name="name" value="${attr(z.name)}" required></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">خط العرض (Lat)</label><input class="form-control" type="number" step="0.0001" name="center_lat" value="${attr(z.center_lat)}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">خط الطول (Lng)</label><input class="form-control" type="number" step="0.0001" name="center_lng" value="${attr(z.center_lng)}"></div>
        <div class="col-md-4"><label class="form-label fs-13 fw-bold">نصف القطر (كم)</label><input class="form-control" type="number" min="0" step="0.5" name="radius_km" value="${attr(z.radius_km)}"></div>
        <div class="col-md-4"><label class="form-label fs-13 fw-bold">معامل خارج النطاق</label><input class="form-control" type="number" min="1" max="5" step="0.1" name="outside_multiplier" value="${attr(z.outside_multiplier)}"></div>
        <div class="col-md-4 d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" name="active" id="zoneActive" ${z.active ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="zoneActive">مفعّلة</label></div></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ</button></div>
      </form>`,
      onMount(el, modal) {
        q('#zoneForm', el).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.active = form.querySelector('[name=active]').checked;
          ['center_lat', 'center_lng', 'radius_km', 'outside_multiplier'].forEach((k) => (payload[k] = Number(payload[k])));
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            await DLV.patch('/api/admin/zones/' + z.id, payload);
            DLV.meta = null;
            await DLV.loadMeta(true);
            DLV.toast('تم حفظ المنطقة ✅', 'success');
            modal.modal.hide();
            onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }
  /* ============================================================
     التسويات المالية
     ============================================================ */
  function firstOfMonth() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
  }

  function directionPill(dir) {
    return dir === 'collect'
      ? '<span class="badge-soft info"><i class="bi bi-arrow-down-circle"></i> تحصيل عمولة</span>'
      : '<span class="badge-soft accent"><i class="bi bi-arrow-up-circle"></i> صرف مستحقات</span>';
  }

  function settlementAmount(s) {
    return s.direction === 'collect' ? s.commission : s.net;
  }

  async function renderSettlements(query) {
    setHeader('التسويات المالية', 'تحصيل عمولات الكاش وصرف صافي مستحقات الكباتن');
    const state = {
      captain_id: query.get('captain_id') || '',
      status: query.get('status') || '',
      direction: query.get('direction') || ''
    };
    const captains = await loadCaptainsList();
    q('#view').innerHTML = `<div class="page-enter">
      <div class="row g-2 mb-3">
        <div class="col-md-4"><div class="card-soft p-3 h-100"><div class="d-flex align-items-center gap-2">
          <div class="empty-ico mb-0" style="width:42px;height:42px;font-size:1.1rem;background:var(--accent-light);color:var(--accent-dark)"><i class="bi bi-arrow-down-circle"></i></div>
          <div><div class="fw-bold fs-13">تحصيل عمولة</div><div class="tiny text-muted-2">طلبات الكاش — العمولة مستحقة للمنصة</div></div>
        </div></div></div>
        <div class="col-md-4"><div class="card-soft p-3 h-100"><div class="d-flex align-items-center gap-2">
          <div class="empty-ico mb-0" style="width:42px;height:42px;font-size:1.1rem"><i class="bi bi-arrow-up-circle"></i></div>
          <div><div class="fw-bold fs-13">صرف مستحقات</div><div class="tiny text-muted-2">صافي الكابتن عن الطلبات المدفوعة تحويلًا</div></div>
        </div></div></div>
        <div class="col-md-4 d-flex align-items-center justify-content-end">
          <button class="btn btn-brand w-100" data-new-settlement><i class="bi bi-plus-lg me-1"></i> تسوية جديدة</button>
        </div>
      </div>

      <form class="filter-bar mb-3" data-st-filter>
        <div class="row g-2 align-items-end">
          <div class="col-md-4"><label class="form-label fs-13 fw-bold">الكابتن</label>
            <select id="stCaptain" class="form-select"><option value="">الكل</option>
              ${captains.map((cp) => `<option value="${cp.user_id}" ${String(cp.user_id) === String(state.captain_id) ? 'selected' : ''}>${esc(cp.name)} — ${esc(cp.phone)}</option>`).join('')}
            </select></div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">النوع</label>
            <select id="stDirection" class="form-select"><option value="">الكل</option>
              <option value="collect" ${state.direction === 'collect' ? 'selected' : ''}>تحصيل عمولة</option>
              <option value="payout" ${state.direction === 'payout' ? 'selected' : ''}>صرف مستحقات</option>
            </select></div>
          <div class="col-md-3"><label class="form-label fs-13 fw-bold">الحالة</label>
            <select id="stStatus" class="form-select"><option value="">الكل</option>
              <option value="pending" ${state.status === 'pending' ? 'selected' : ''}>قيد التنفيذ</option>
              <option value="paid" ${state.status === 'paid' ? 'selected' : ''}>مدفوعة</option>
              <option value="cancelled" ${state.status === 'cancelled' ? 'selected' : ''}>ملغية</option>
            </select></div>
          <div class="col-md-2 d-flex gap-2">
            <button class="btn btn-brand flex-grow-1" type="submit">تصفية</button>
            <button class="btn btn-ghost" type="button" data-reset>مسح</button>
          </div>
        </div>
      </form>

      <div data-st-box>${loader()}</div>
    </div>`;

    const box = q('[data-st-box]');
    const form = q('[data-st-filter]');

    async function load() {
      box.innerHTML = loader();
      const params = new URLSearchParams();
      for (const k of ['captain_id', 'status', 'direction']) if (state[k]) params.set(k, state[k]);
      try {
        const data = await DLV.get('/api/admin/settlements?' + params.toString());
        const rows = data.settlements || [];
        const pending = rows.filter((r) => r.status === 'pending');
        const sum = (list) => list.reduce((a, r) => a + Number(settlementAmount(r) || 0), 0);
        box.innerHTML = `<div class="kpi-grid mb-3">
            ${kpi('cash-coin', 'تسويات قيد التنفيذ', DLV.num(pending.length), cash(sum(pending)), 'brand')}
            ${kpi('check2-circle', 'مسوّاة', DLV.num(rows.filter((r) => r.status === 'paid').length), 'تم إغلاقها بنجاح', 'info')}
          </div>
          ${tableCard(`<table class="table table-modern align-middle mb-0">
            ${tableHead([{ label: 'الكابتن' }, { label: 'الفترة' }, { label: 'النوع' }, { label: 'الطلبات' }, { label: 'الإجمالي' }, { label: 'العمولة' }, { label: 'المبلغ' }, { label: 'الطريقة' }, { label: 'الحالة' }, { label: '', cls: 'text-end' }])}
            <tbody>${rows.length
              ? rows.map((s) => `<tr>
                  <td><div class="fw-bold fs-13">${esc(s.captain_name)}</div><div class="tiny text-muted-2">${esc(s.captain_phone || '')}</div></td>
                  <td class="tiny text-muted-2 nowrap">${esc(String(s.period_start || '').slice(0, 10))}<br>${esc(String(s.period_end || '').slice(0, 10))}</td>
                  <td>${directionPill(s.direction)}</td>
                  <td>${DLV.num(s.orders_count)}</td>
                  <td class="nowrap">${cash(s.gross)}</td>
                  <td class="nowrap">${cash(s.commission)}</td>
                  <td class="nowrap fw-bold text-brand">${cash(settlementAmount(s))}</td>
                  <td class="fs-13"><i class="bi bi-${DLV.payIcon(s.method)} me-1"></i>${esc(payLabel(s.method))}</td>
                  <td>${settlePill(s.status)}</td>
                  <td class="text-end nowrap"><div class="row-actions justify-content-end">
                    <button class="actions-btn" data-view-settlement="${s.id}" title="تفاصيل"><i class="bi bi-eye"></i></button>
                    ${s.status === 'pending' ? `<button class="actions-btn" data-pay-settlement="${s.id}" title="تأكيد الدفع/التحصيل"><i class="bi bi-check2-circle"></i></button>
                    <button class="actions-btn text-danger" data-cancel-settlement="${s.id}" title="إلغاء"><i class="bi bi-x-circle"></i></button>` : ''}
                  </div></td>
                </tr>`).join('')
              : emptyRow(10, 'لا توجد تسويات بعد')}</tbody>
          </table>`)}`;
        state.rows = rows;
      } catch (err) {
        box.innerHTML = errorBlock(err);
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state.captain_id = q('#stCaptain').value;
      state.direction = q('#stDirection').value;
      state.status = q('#stStatus').value;
      load();
    });
    form.addEventListener('click', (e) => {
      if (!e.target.closest('[data-reset]')) return;
      state.captain_id = state.direction = state.status = '';
      q('#stCaptain').value = '';
      q('#stDirection').value = '';
      q('#stStatus').value = '';
      load();
    });

    q('#view').onclick = async (e) => {
      if (e.target.closest('[data-new-settlement]')) return openSettlementModal(captains);
      const view = e.target.closest('[data-view-settlement]');
      if (view) return openSettlementDrawer((state.rows || []).find((s) => s.id === Number(view.dataset.viewSettlement)));
      const pay = e.target.closest('[data-pay-settlement]');
      if (pay) {
        const row = (state.rows || []).find((s) => s.id === Number(pay.dataset.paySettlement));
        if (!row) return;
        const ok = await DLV.confirm({
          title: row.direction === 'collect' ? 'تأكيد تحصيل العمولة' : 'تأكيد صرف المستحقات',
          text: `تأكيد ${row.direction === 'collect' ? 'تحصيل' : 'تحويل'} مبلغ ${cash(settlementAmount(row))} ${row.direction === 'collect' ? 'من' : 'إلى'} ${row.captain_name}؟`,
          okText: 'تأكيد',
          icon: 'cash-coin'
        });
        if (!ok) return;
        DLV.btnLoading(pay, true, 'جارٍ');
        try {
          await DLV.patch('/api/admin/settlements/' + row.id, { status: 'paid' });
          DLV.toast('تم تأكيد التسوية ✅', 'success');
          load();
        } catch (err) {
          DLV.toast(err.message, 'error');
          DLV.btnLoading(pay, false);
        }
        return;
      }
      const cancel = e.target.closest('[data-cancel-settlement]');
      if (cancel) {
        const row = (state.rows || []).find((s) => s.id === Number(cancel.dataset.cancelSettlement));
        if (!row) return;
        const note = await DLV.ask({ title: 'إلغاء التسوية', text: 'سيتم تحرير الطلبات المرتبطة بها لتسويتها لاحقًا. اكتب سبب الإلغاء (اختياري):', okText: 'إلغاء التسوية', placeholder: 'سبب الإلغاء' });
        if (note === null) return;
        try {
          await DLV.patch('/api/admin/settlements/' + row.id, { status: 'cancelled', note });
          DLV.toast('تم إلغاء التسوية وتحرير طلباتها', 'success');
          load();
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
      }
    };

    await load();
  }

  async function openSettlementModal(captains) {
    openModal({
      title: 'تسوية مالية جديدة',
      size: 'lg',
      body: `<form id="stForm" class="row g-2">
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الكابتن</label>
          <select class="form-select" name="captain_id" required>
            <option value="">— اختر —</option>
            ${captains.map((cp) => `<option value="${cp.user_id}">${esc(cp.name)} — ${esc(cp.phone)} • مستحق ${DLV.money(cp.commission_due)}</option>`).join('')}
          </select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">نوع التسوية</label>
          <select class="form-select" name="direction" id="stDir">
            <option value="collect">تحصيل عمولة (كاش)</option>
            <option value="payout">صرف مستحقات (تحويل)</option>
          </select></div>
        <div class="col-md-4"><label class="form-label fs-13 fw-bold">من</label><input class="form-control" type="date" name="from" id="stFrom" value="${firstOfMonth()}"></div>
        <div class="col-md-4"><label class="form-label fs-13 fw-bold">إلى</label><input class="form-control" type="date" name="to" id="stTo" value="${DLV.todayKey()}"></div>
        <div class="col-md-4 d-flex align-items-end"><button class="btn btn-ghost w-100" type="button" id="stPreviewBtn"><i class="bi bi-search me-1"></i> معاينة</button></div>
        <div class="col-md-6" id="stMethodWrap"><label class="form-label fs-13 fw-bold">طريقة التحصيل/التحويل</label>
          <select class="form-select" name="method"><option value="cash">كاش</option><option value="bank">تحويل بنكي</option><option value="instapay">إنستاباي</option><option value="vodafone">فودافون كاش</option></select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">ملاحظة</label><input class="form-control" name="note" placeholder="اختياري"></div>
        <div class="col-12" id="stPreview"></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit" disabled><i class="bi bi-check2 me-1"></i> إنشاء التسوية</button></div>
      </form>`,
      onMount(el, modal) {
        const form = q('#stForm', el);
        const preview = q('#stPreview', el);
        const submit = form.querySelector('[type=submit]');
        let lastPreview = null;
        const params = () => ({
          captain_id: form.captain_id.value,
          from: q('#stFrom', el).value,
          to: q('#stTo', el).value
        });
        async function doPreview() {
          const p = params();
          if (!p.captain_id) return DLV.toast('اختر الكابتن أولًا', 'warning');
          const dir = q('#stDir', el).value;
          preview.innerHTML = loader();
          submit.disabled = true;
          try {
            const data = await DLV.get('/api/admin/settlements/preview?' + new URLSearchParams(p).toString());
            lastPreview = data;
            const c = data[dir];
            preview.innerHTML = `<div class="card-soft p-3" style="background:var(--surface-2)">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <span class="fw-bold fs-13">${dir === 'collect' ? 'عمولات كاش مستحقة التحصيل' : 'صافي مستحقات مدفوعة تحويلًا'}</span>
                <span class="badge-soft ${c.count ? 'success' : 'warning'}">${c.count} طلب</span>
              </div>
              <div class="kv-line"><span>إجمالي قيمة الطلبات</span><span>${cash(c.gross)}</span></div>
              <div class="kv-line"><span>العمولة</span><span>${cash(c.commission)}</span></div>
              <div class="kv-line"><span>صافي الكابتن</span><span>${cash(c.net)}</span></div>
              <div class="kv-line fw-black"><span>${dir === 'collect' ? 'المبلغ المطلوب تحصيله' : 'المبلغ المطلوب تحويله'}</span><span class="text-brand">${cash(dir === 'collect' ? c.commission : c.net)}</span></div>
              ${c.count ? '' : '<div class="help-text mt-2"><i class="bi bi-exclamation-circle"></i> لا توجد طلبات غير مسوّاة في هذه الفترة لهذا النوع.</div>'}
            </div>`;
            submit.disabled = !c.count;
          } catch (err) {
            preview.innerHTML = `<div class="help-text text-danger">${esc(err.message)}</div>`;
          }
        }
        q('#stPreviewBtn', el).addEventListener('click', doPreview);
        q('#stDir', el).addEventListener('change', () => lastPreview && doPreview());
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const p = params();
          if (!lastPreview) return DLV.toast('اعمل معاينة أولًا', 'warning');
          const dir = q('#stDir', el).value;
          const amount = dir === 'collect' ? lastPreview.collect.commission : lastPreview.payout.net;
          const ok = await DLV.confirm({
            title: 'إنشاء تسوية',
            text: `سيتم إنشاء تسوية بمبلغ ${cash(amount)} لـ ${lastPreview.captain.name} عن ${lastPreview[dir].count} طلب.`,
            okText: 'إنشاء',
            icon: 'cash-coin'
          });
          if (!ok) return;
          DLV.btnLoading(submit, true, 'جارٍ الإنشاء');
          try {
            await DLV.post('/api/admin/settlements', { ...p, direction: dir, method: form.method.value, note: form.note.value });
            DLV.toast('تم إنشاء التسوية ✅', 'success');
            modal.modal.hide();
            G.captainsList = null;
            onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(submit, false);
          }
        });
      }
    });
  }

  function openSettlementDrawer(s) {
    if (!s) return;
    openDrawer('تفاصيل التسوية', `<div class="page-enter">
      <div class="d-flex justify-content-between align-items-start mb-3">
        <div><h5 class="mb-1">${esc(s.captain_name)}</h5><div class="fs-13 text-muted-2">${esc(s.captain_phone || '')}</div></div>
        <div class="text-end"><div class="tiny text-muted-2">المبلغ</div><div class="fw-black fs-3 text-brand">${cash(settlementAmount(s))}</div></div>
      </div>
      <div class="drawer-section">
        <h6><i class="bi bi-info-circle"></i> بيانات التسوية</h6>
        <div class="kv-line"><span>النوع</span><span>${directionPill(s.direction)}</span></div>
        <div class="kv-line"><span>الحالة</span><span>${settlePill(s.status)}</span></div>
        <div class="kv-line"><span>الفترة</span><span class="fs-13">${esc(DLV.date(s.period_start, false))} → ${esc(DLV.date(s.period_end, false))}</span></div>
        <div class="kv-line"><span>عدد الطلبات</span><span>${DLV.num(s.orders_count)}</span></div>
        <div class="kv-line"><span>إجمالي الطلبات</span><span>${cash(s.gross)}</span></div>
        <div class="kv-line"><span>العمولة</span><span>${cash(s.commission)}</span></div>
        <div class="kv-line"><span>صافي الكابتن</span><span>${cash(s.net)}</span></div>
        <div class="kv-line"><span>طريقة التسوية</span><span><i class="bi bi-${DLV.payIcon(s.method)} me-1"></i>${esc(payLabel(s.method))}</span></div>
        <div class="kv-line"><span>تاريخ الإنشاء</span><span>${esc(DLV.date(s.created_at))}</span></div>
        ${s.paid_at ? `<div class="kv-line"><span>تاريخ الدفع</span><span>${esc(DLV.date(s.paid_at))}</span></div>` : ''}
        ${s.note ? `<div class="help-text mt-2"><i class="bi bi-journal-text"></i> ${esc(s.note)}</div>` : ''}
      </div>
      <a class="btn btn-ghost w-100" href="#/orders?captain_id=${s.captain_id}"><i class="bi bi-receipt me-1"></i> طلبات هذا الكابتن</a>
    </div>`);
  }

  /* ============================================================
     التقارير
     ============================================================ */
  async function renderReports(query) {
    setHeader('التقارير', 'تحليلات الإيرادات والعمولات وأداء الكباتن');
    const state = {
      preset: query.get('preset') || 'month',
      from: query.get('from') || '',
      to: query.get('to') || ''
    };
    q('#view').innerHTML = `<div class="page-enter">
      <form class="filter-bar mb-3" data-report-filter>
        <div class="d-flex flex-wrap gap-2 align-items-center">
          <div class="pill-tabs">
            ${PRESETS.map(([k, l]) => `<button type="button" data-preset="${k}" class="${state.preset === k ? 'active' : ''}">${l}</button>`).join('')}
          </div>
          <div class="d-flex gap-2 align-items-center flex-wrap ms-auto">
            <input type="date" id="repFrom" class="form-control form-control-sm" style="width:auto" value="${attr(state.from)}">
            <span class="tiny text-muted-2">إلى</span>
            <input type="date" id="repTo" class="form-control form-control-sm" style="width:auto" value="${attr(state.to)}">
            <button class="btn btn-brand btn-sm" type="submit">تحديث</button>
            <button class="btn btn-ghost btn-sm" type="button" data-rep-export><i class="bi bi-filetype-csv me-1"></i> تصدير</button>
          </div>
        </div>
      </form>
      <div data-rep-box>${loader()}</div>
    </div>`;

    const box = q('[data-rep-box]');
    const form = q('[data-report-filter]');
    let last = null;

    async function load() {
      box.innerHTML = loader();
      const params = new URLSearchParams({ preset: state.preset });
      if (state.from) params.set('from', state.from);
      if (state.to) params.set('to', state.to);
      try {
        const d = await DLV.get('/api/admin/reports?' + params.toString());
        last = d;
        const t = d.totals || {};
        const st = d.settlements || {};
        box.innerHTML = `<div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
            <span class="badge-soft"><i class="bi bi-calendar3"></i> ${esc(DLV.date(d.range.start, false))} → ${esc(DLV.date(d.range.end, false))}</span>
            <span class="tiny text-muted-2">عملاء جدد: ${DLV.num(d.new_customers)} • كباتن جدد: ${DLV.num(d.new_captains)}</span>
          </div>
          <div class="kpi-grid mb-3">
            ${kpi('cash-stack', 'إجمالي الإيرادات', cash(t.gross), `${DLV.num(t.completed)} طلب مكتمل`, 'brand')}
            ${kpi('percent', 'عمولة المنصة', cash(t.commission), `متوسط الطلب ${cash(t.avg_order)}`, 'accent')}
            ${kpi('person-badge-fill', 'صافي الكباتن', cash(t.captain_net), `${DLV.num(t.orders_created)} طلب منشأ`, 'info')}
            ${kpi('x-circle-fill', 'طلبات ملغية', DLV.num(t.cancelled), 'خلال الفترة', 'danger')}
          </div>

          <div class="row g-3 mb-3">
            <div class="col-lg-8"><div class="card-soft p-3 h-100">
              <h6 class="mb-2"><i class="bi bi-graph-up-arrow text-brand me-1"></i> حركة الإيرادات</h6>
              <div class="chart-box" style="border:0;background:transparent;padding:0"><canvas id="repChart"></canvas></div>
            </div></div>
            <div class="col-lg-4"><div class="card-soft p-3 h-100">
              <h6 class="mb-2"><i class="bi bi-wallet2 text-brand me-1"></i> ملخص التسويات</h6>
              <div class="kv-line"><span>صرف مستحقات مدفوع</span><span class="text-brand">${cash(st.payout_paid)}</span></div>
              <div class="kv-line"><span>عمولات محصّلة</span><span class="text-brand">${cash(st.collect_paid)}</span></div>
              <div class="kv-line"><span>عمولات غير محصّلة</span><span class="text-danger">${cash(st.outstanding_commission)}</span></div>
              <div class="kv-line"><span>مستحقات غير مصروفة</span><span class="text-accent-dark">${cash(st.outstanding_payout)}</span></div>
              <a href="#/settlements" class="btn btn-ghost btn-sm w-100 mt-2"><i class="bi bi-cash-coin me-1"></i> إدارة التسويات</a>
            </div></div>
          </div>

          <div class="row g-3">
            <div class="col-lg-6"><div class="card-soft p-3 h-100">
              <h6 class="mb-2"><i class="bi bi-person-badge-fill text-brand me-1"></i> أداء الكباتن</h6>
              <div class="table-responsive"><table class="table table-modern mb-0">
                ${tableHead([{ label: 'الكابتن' }, { label: 'رحلات' }, { label: 'إجمالي' }, { label: 'عمولة' }, { label: 'صافي' }])}
                <tbody>${(d.by_captain || []).length
                  ? d.by_captain.map((c) => `<tr><td class="fw-bold fs-13">${esc(c.name)}</td><td>${DLV.num(c.orders)}</td><td class="nowrap">${cash(c.gross)}</td><td class="nowrap">${cash(c.commission)}</td><td class="nowrap text-brand fw-bold">${cash(c.net)}</td></tr>`).join('')
                  : emptyRow(5, 'لا توجد بيانات')}</tbody>
              </table></div>
            </div></div>
            <div class="col-lg-6"><div class="card-soft p-3 h-100">
              <h6 class="mb-2"><i class="bi bi-grid-1x2 text-brand me-1"></i> حسب الخدمة وطريقة الدفع</h6>
              <div class="table-responsive"><table class="table table-modern mb-2">
                ${tableHead([{ label: 'الخدمة' }, { label: 'طلبات' }, { label: 'إيرادات' }])}
                <tbody>${(d.by_service || []).length
                  ? d.by_service.map((s) => `<tr><td class="fw-bold fs-13">${esc(serviceLabel(s.key))}</td><td>${DLV.num(s.orders)}</td><td class="nowrap">${cash(s.gross)}</td></tr>`).join('')
                  : emptyRow(3, 'لا توجد بيانات')}</tbody>
              </table></div>
              <div class="table-responsive"><table class="table table-modern mb-0">
                ${tableHead([{ label: 'طريقة الدفع' }, { label: 'طلبات' }, { label: 'إيرادات' }, { label: 'عمولة' }])}
                <tbody>${(d.by_method || []).length
                  ? d.by_method.map((m) => `<tr><td class="fs-13"><i class="bi bi-${DLV.payIcon(m.key)} me-1"></i>${esc(payLabel(m.key))}</td><td>${DLV.num(m.orders)}</td><td class="nowrap">${cash(m.gross)}</td><td class="nowrap">${cash(m.commission)}</td></tr>`).join('')
                  : emptyRow(4, 'لا توجد بيانات')}</tbody>
              </table></div>
            </div></div>
          </div>`;

        if ((d.series || []).length) {
          requestAnimationFrame(() =>
            DLV.lineChart(
              q('#repChart'),
              d.series.map((s) => String(s.day).slice(5)),
              [
                { values: d.series.map((s) => Number(s.gross) || 0) },
                { values: d.series.map((s) => Number(s.commission) || 0) },
                { values: d.series.map((s) => Number(s.net) || 0) }
              ]
            )
          );
        }
      } catch (err) {
        box.innerHTML = errorBlock(err);
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state.from = q('#repFrom').value;
      state.to = q('#repTo').value;
      if (state.from && state.to) state.preset = 'custom';
      else if (!state.from && !state.to && state.preset === 'custom') state.preset = 'month';
      load();
    });
    form.addEventListener('click', (e) => {
      const p = e.target.closest('[data-preset]');
      if (p) {
        state.preset = p.dataset.preset;
        state.from = state.to = '';
        qa('[data-preset]', form).forEach((b) => b.classList.toggle('active', b === p));
        q('#repFrom').value = '';
        q('#repTo').value = '';
        load();
        return;
      }
      if (e.target.closest('[data-rep-export]')) {
        if (!last) return DLV.toast('لا توجد بيانات للتصدير', 'warning');
        const rows = [['القسم', 'الاسم/المفتاح', 'الطلبات', 'الإجمالي', 'العمولة', 'الصافي']];
        rows.push(['الإجمالي', '—', last.totals.completed, last.totals.gross, last.totals.commission, last.totals.captain_net]);
        (last.by_captain || []).forEach((c) => rows.push(['كابتن', c.name, c.orders, c.gross, c.commission, c.net]));
        (last.by_service || []).forEach((s) => rows.push(['خدمة', serviceLabel(s.key), s.orders, s.gross, '', '']));
        (last.by_method || []).forEach((m) => rows.push(['طريقة دفع', payLabel(m.key), m.orders, m.gross, m.commission, '']));
        (last.series || []).forEach((s) => rows.push(['يوم', s.day, s.orders, s.gross, s.commission, s.net]));
        DLV.csv(`report-${state.preset}-${DLV.todayKey()}.csv`, rows);
      }
    });

    await load();
  }

  /* ============================================================
     التقييمات
     ============================================================ */
  const REVIEW_STATUS = { published: ['success', 'منشور'], hidden: ['danger', 'مخفي'] };

  async function renderReviews(query) {
    setHeader('التقييمات', 'مراجعة تقييمات العملاء للكباتن');
    const state = {
      page: Number(query.get('page')) || 1,
      q: query.get('q') || '',
      status: query.get('status') || '',
      limit: 20,
      total: 0,
      items: []
    };
    q('#view').innerHTML = `<div class="page-enter">
      <form class="filter-bar mb-3" data-rev-filter>
        ${statusTabs('rev-status', [['', 'الكل'], ['published', 'منشور'], ['hidden', 'مخفي']], state.status)}
        <div class="row g-2 mt-1 align-items-end">
          <div class="col-md-8"><label class="form-label fs-13 fw-bold">بحث</label><input id="revQ" class="form-control" value="${attr(state.q)}" placeholder="تعليق، اسم عميل، اسم كابتن…"></div>
          <div class="col-md-4 d-flex gap-2"><button class="btn btn-brand flex-grow-1" type="submit">بحث</button><button class="btn btn-ghost" type="button" data-reset>مسح</button></div>
        </div>
      </form>
      <div data-rev-box>${loader()}</div>
    </div>`;

    const box = q('[data-rev-box]');
    const form = q('[data-rev-filter]');

    async function load() {
      box.innerHTML = loader();
      const params = new URLSearchParams({ limit: state.limit, offset: (state.page - 1) * state.limit });
      if (state.q) params.set('q', state.q);
      if (state.status) params.set('status', state.status);
      try {
        const data = await DLV.get('/api/admin/reviews?' + params.toString());
        state.items = data.reviews || [];
        state.total = Number(data.summary?.count) || 0;
        const avg = Number(data.summary?.avg) || 0;
        box.innerHTML = `<div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
            <div class="d-flex align-items-center gap-2">
              <div class="rating-big">${avg.toFixed(1)}</div>
              <div>${DLV.stars(avg)}<div class="tiny text-muted-2">${DLV.num(state.total)} تقييم</div></div>
            </div>
            <span class="fs-13 text-muted-2">${state.items.length} في هذه الصفحة</span>
          </div>
          <div class="row g-3">
            ${state.items.length
              ? state.items.map((r) => `<div class="col-md-6 col-xl-4"><div class="review-card h-100">
                  <div class="d-flex justify-content-between align-items-start mb-2">
                    <div><div class="fw-bold fs-13">${esc(r.customer_name)}</div><div class="tiny text-muted-2">كابتن: ${esc(r.captain_name)}</div></div>
                    <span class="badge-soft ${REVIEW_STATUS[r.status]?.[0] || ''}">${esc(REVIEW_STATUS[r.status]?.[1] || r.status)}</span>
                  </div>
                  <div class="d-flex align-items-center justify-content-between mb-2">
                    ${DLV.stars(r.rating)}
                    <span class="tiny text-muted-2">#${esc(r.order_code)} • ${esc(DLV.date(r.created_at, false))}</span>
                  </div>
                  <p class="fs-13 text-muted-2 mb-3" style="min-height:44px">${esc(r.comment || 'بدون تعليق')}</p>
                  <div class="d-flex gap-2">
                    <button class="btn btn-ghost btn-sm" data-view-order="${r.order_id}"><i class="bi bi-eye me-1"></i> الطلب</button>
                    ${r.status === 'published'
                      ? `<button class="btn btn-ghost btn-sm text-danger ms-auto" data-review-status="hidden" data-review-id="${r.id}"><i class="bi bi-eye-slash me-1"></i> إخفاء</button>`
                      : `<button class="btn btn-ghost btn-sm text-success ms-auto" data-review-status="published" data-review-id="${r.id}"><i class="bi bi-eye me-1"></i> نشر</button>`}
                  </div>
                </div></div>`).join('')
              : `<div class="col-12">${DLV.empty('لا توجد تقييمات', 'ستظهر تقييمات العملاء هنا بعد إتمام الرحلات.', 'star')}</div>`}
          </div>
          ${pager(state.page, state.limit, state.total)}`;
      } catch (err) {
        box.innerHTML = errorBlock(err);
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state.q = q('#revQ').value.trim();
      state.page = 1;
      load();
    });
    form.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-rev-status]');
      if (tab) {
        state.status = tab.dataset.revStatus;
        state.page = 1;
        qa('[data-rev-status]', form).forEach((b) => b.classList.toggle('active', b === tab));
        load();
        return;
      }
      if (e.target.closest('[data-reset]')) {
        state.q = state.status = '';
        state.page = 1;
        q('#revQ').value = '';
        qa('[data-rev-status]', form).forEach((b) => b.classList.toggle('active', b.dataset.revStatus === ''));
        load();
      }
    });
    q('#view').onclick = async (e) => {
      const pg = e.target.closest('[data-page]');
      if (pg) {
        state.page = Number(pg.dataset.page) || 1;
        load();
        return;
      }
      const view = e.target.closest('[data-view-order]');
      if (view) return openOrderDrawer(Number(view.dataset.viewOrder));
      const st = e.target.closest('[data-review-status]');
      if (st) {
        const status = st.dataset.reviewStatus;
        const ok = await DLV.confirm({ title: status === 'hidden' ? 'إخفاء التقييم' : 'نشر التقييم', text: 'تأكيد تغيير حالة ظهور التقييم؟', okText: 'تأكيد', icon: 'star' });
        if (!ok) return;
        DLV.btnLoading(st, true, 'جارٍ');
        try {
          await DLV.patch('/api/admin/reviews/' + st.dataset.reviewId, { status });
          DLV.toast('تم تحديث حالة التقييم ✅', 'success');
          load();
        } catch (err) {
          DLV.toast(err.message, 'error');
          DLV.btnLoading(st, false);
        }
      }
    };

    await load();
  }
  /* ============================================================
     الرسائل والتواصل
     ============================================================ */
  async function renderMessages(query) {
    const tab = query.get('tab') === 'chats' ? 'chats' : 'contact';
    setHeader('الرسائل', 'رسائل التواصل والمحادثات بين العملاء والكباتن');
    q('#view').innerHTML = `<div class="page-enter">
      <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
        <div class="pill-tabs">
          <button type="button" class="${tab === 'contact' ? 'active' : ''}" data-msg-tab="contact"><i class="bi bi-envelope-fill me-1"></i> رسائل التواصل</button>
          <button type="button" class="${tab === 'chats' ? 'active' : ''}" data-msg-tab="chats"><i class="bi bi-chat-dots-fill me-1"></i> محادثات الطلبات</button>
        </div>
        <span class="fs-13 text-muted-2" data-msg-count>—</span>
      </div>
      <div data-msg-box>${loader()}</div>
    </div>`;

    const box = q('[data-msg-box]');
    const countEl = q('[data-msg-count]');
    const state = { status: query.get('status') || '', items: [] };

    async function loadContact() {
      box.innerHTML = loader();
      const params = new URLSearchParams();
      if (state.status) params.set('status', state.status);
      const data = await DLV.get('/api/admin/contact-messages?' + params.toString());
      state.items = data.messages || [];
      countEl.textContent = `${state.items.length} رسالة`;
      box.innerHTML = `<form class="filter-bar mb-3" data-contact-filter>
          ${statusTabs('c-status', [['', 'الكل'], ['new', 'جديدة'], ['read', 'مقروءة'], ['replied', 'تم الرد'], ['closed', 'مغلقة']], state.status)}
        </form>
        ${state.items.length
          ? `<div class="row g-3">${state.items.map((m) => `<div class="col-md-6"><div class="card-soft p-3 h-100">
              <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                <div class="min-w-0"><div class="fw-bold fs-13">${esc(m.name)}</div>
                  <div class="tiny text-muted-2">${esc(m.phone || m.email || '')} • ${esc(DLV.date(m.created_at))}</div></div>
                ${contactPill(m.status)}
              </div>
              ${m.subject ? `<div class="fw-bold fs-13 mb-1">${esc(m.subject)}</div>` : ''}
              <p class="fs-13 text-muted-2 mb-2" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(m.body)}</p>
              <div class="d-flex gap-2">
                <button class="btn btn-ghost btn-sm" data-view-contact="${m.id}"><i class="bi bi-eye me-1"></i> عرض</button>
                ${m.phone ? `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://wa.me/2${attr(String(m.phone).replace(/\D/g, ''))}"><i class="bi bi-whatsapp"></i></a>` : ''}
                ${m.email ? `<a class="btn btn-ghost btn-sm" href="mailto:${attr(m.email)}"><i class="bi bi-envelope"></i></a>` : ''}
                ${m.status === 'new' ? `<button class="btn btn-ghost btn-sm ms-auto" data-contact-status="read" data-contact-id="${m.id}">تحديد كمقروءة</button>` : ''}
              </div>
            </div></div>`).join('')}</div>`
          : DLV.empty('لا توجد رسائل', 'رسائل نموذج التواصل في الموقع ستظهر هنا.', 'envelope')}`;

      const form = q('[data-contact-filter]', box);
      form.addEventListener('click', (e) => {
        const t = e.target.closest('[data-c-status]');
        if (!t) return;
        state.status = t.dataset.cStatus;
        go('#/messages?tab=contact' + (state.status ? '&status=' + state.status : ''));
      });
    }

    async function loadChats() {
      box.innerHTML = loader();
      const data = await DLV.get('/api/admin/chats');
      state.items = data.messages || [];
      countEl.textContent = `${state.items.length} رسالة`;
      const groups = new Map();
      for (const m of state.items) {
        const key = m.order_id || 'general';
        if (!groups.has(key)) groups.set(key, { order_id: m.order_id, order_code: m.order_code, messages: [] });
        groups.get(key).messages.push(m);
      }
      box.innerHTML = `<div class="card-soft p-3 mb-3 d-flex gap-2 align-items-center" style="background:var(--brand-light);border-color:transparent">
          <i class="bi bi-info-circle text-brand"></i>
          <div class="fs-13">المحادثات هنا للاطلاع فقط — التواصل يتم مباشرة بين العميل والكابتن داخل التطبيق.</div>
        </div>
        ${groups.size
          ? [...groups.values()].map((g) => `<div class="card-soft p-3 mb-3">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <div class="fw-bold fs-13"><i class="bi bi-receipt me-1 text-brand"></i>${g.order_id ? `طلب #${esc(g.order_code || g.order_id)}` : 'محادثة عامة'}</div>
                ${g.order_id ? `<button class="btn btn-ghost btn-sm" data-view-order="${g.order_id}"><i class="bi bi-eye me-1"></i> الطلب</button>` : ''}
              </div>
              <div class="d-grid gap-2">${g.messages.slice(0, 6).reverse().map((m) => `<div class="p-2 rounded-3" style="background:var(--surface);border:1px solid var(--line)">
                <div class="d-flex justify-content-between gap-2 tiny text-muted-2 mb-1"><span>${esc(m.sender_name)} — ${esc(roleLabel(m.sender_role))}</span><span>${esc(DLV.date(m.created_at))}</span></div>
                <div class="fs-13">${esc(m.body)}</div>
              </div>`).join('')}</div>
            </div>`).join('')
          : DLV.empty('لا توجد محادثات', 'ستظهر محادثات العملاء والكباتن هنا.', 'chat-dots')}`;
    }

    async function load() {
      try {
        if (tab === 'chats') await loadChats();
        else await loadContact();
      } catch (err) {
        box.innerHTML = errorBlock(err);
      }
    }

    q('#view').onclick = async (e) => {
      const t = e.target.closest('[data-msg-tab]');
      if (t) return go('#/messages?tab=' + t.dataset.msgTab);
      const v = e.target.closest('[data-view-contact]');
      if (v) return openContactDrawer((state.items || []).find((m) => m.id === Number(v.dataset.viewContact)), load);
      const st = e.target.closest('[data-contact-status]');
      if (st) {
        try {
          await DLV.patch('/api/admin/contact-messages/' + st.dataset.contactId, { status: st.dataset.contactStatus });
          DLV.toast('تم تحديث حالة الرسالة ✅', 'success');
          load();
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
        return;
      }
      const order = e.target.closest('[data-view-order]');
      if (order) openOrderDrawer(Number(order.dataset.viewOrder));
    };

    await load();
  }

  function openContactDrawer(m, onChange) {
    if (!m) return;
    openDrawer('رسالة تواصل', `<div class="page-enter">
      <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
        <div><h5 class="mb-1">${esc(m.name)}</h5>
          <div class="fs-13 text-muted-2">${esc(m.phone || '')} ${m.email ? '• ' + esc(m.email) : ''}</div></div>
        ${contactPill(m.status)}
      </div>
      ${m.subject ? `<div class="drawer-section"><h6><i class="bi bi-tag"></i> الموضوع</h6><p class="fs-13 mb-0 fw-bold">${esc(m.subject)}</p></div>` : ''}
      <div class="drawer-section"><h6><i class="bi bi-chat-left-text"></i> نص الرسالة</h6><p class="fs-13 mb-0" style="white-space:pre-wrap">${esc(m.body)}</p>
        <div class="tiny text-muted-2 mt-2">${esc(DLV.date(m.created_at))}</div></div>
      <div class="d-flex flex-wrap gap-2">
        ${m.phone ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="tel:${attr(m.phone)}"><i class="bi bi-telephone me-1"></i> اتصال</a>
        <a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/2${attr(String(m.phone).replace(/\D/g, ''))}"><i class="bi bi-whatsapp me-1"></i> واتساب</a>` : ''}
        ${m.email ? `<a class="btn btn-ghost" href="mailto:${attr(m.email)}"><i class="bi bi-envelope me-1"></i> بريد</a>` : ''}
      </div>
      <div class="drawer-section mt-3 mb-0">
        <h6><i class="bi bi-check2-square"></i> تحديث الحالة</h6>
        <div class="d-flex flex-wrap gap-2">
          ${['new', 'read', 'replied', 'closed'].map((s) => `<button class="btn btn-sm ${m.status === s ? 'btn-brand' : 'btn-ghost'}" data-contact-set="${s}" data-contact-id="${m.id}">${esc(CONTACT_STATUS[s]?.[1] || s)}</button>`).join('')}
        </div>
      </div>
    </div>`);
    q('#drawerBody').onclick = async (e) => {
      const b = e.target.closest('[data-contact-set]');
      if (!b) return;
      try {
        await DLV.patch('/api/admin/contact-messages/' + b.dataset.contactId, { status: b.dataset.contactSet });
        DLV.toast('تم تحديث حالة الرسالة ✅', 'success');
        closeDrawer();
        if (onChange) onChange();
      } catch (err) {
        DLV.toast(err.message, 'error');
      }
    };
  }

  /* ============================================================
     الإشعارات
     ============================================================ */
  async function renderNotifications() {
    setHeader('الإشعارات', 'إرسال إشعارات فورية للعملاء والكباتن');
    let data;
    try {
      data = await DLV.get('/api/admin/notifications');
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const sent = data.sent || [];
    q('#view').innerHTML = `<div class="page-enter">
      <div class="row g-3">
        <div class="col-lg-5">
          <div class="card-soft p-3">
            <h5 class="section-title-sm mb-3"><i class="bi bi-send-fill text-brand me-1"></i> إشعار جديد</h5>
            <form id="notifForm" class="row g-2">
              <div class="col-12"><label class="form-label fs-13 fw-bold">العنوان</label><input class="form-control" name="title" maxlength="150" required placeholder="مثال: خصم على أول رحلة"></div>
              <div class="col-12"><label class="form-label fs-13 fw-bold">نص الإشعار</label><textarea class="form-control" name="body" rows="3" maxlength="1000" placeholder="تفاصيل الإشعار…"></textarea></div>
              <div class="col-12"><label class="form-label fs-13 fw-bold">الجمهور</label>
                <select class="form-select" name="audience" id="notifAudience">
                  <option value="all">الجميع</option>
                  <option value="customers">العملاء</option>
                  <option value="captains">الكباتن</option>
                  <option value="user">مستخدم محدد</option>
                </select></div>
              <div class="col-12 d-none" id="notifUserWrap"><label class="form-label fs-13 fw-bold">المستخدم</label>
                <select class="form-select" name="user_id" id="notifUser"><option value="">— اختر —</option></select></div>
              <div class="col-md-6"><label class="form-label fs-13 fw-bold">النوع</label>
                <select class="form-select" name="type">
                  <option value="info">معلومات</option><option value="success">نجاح</option><option value="warning">تحذير</option>
                  <option value="money">مالي</option><option value="order">طلب</option>
                </select></div>
              <div class="col-md-6"><label class="form-label fs-13 fw-bold">الرابط (اختياري)</label><input class="form-control" name="link" placeholder="/app.html#/orders"></div>
              <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-send me-1"></i> إرسال الإشعار</button></div>
            </form>
          </div>
        </div>
        <div class="col-lg-7">
          <div class="card-soft p-3">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <h5 class="section-title-sm mb-0">الإشعارات المرسلة</h5>
              <span class="badge-soft">${sent.length} مجموعة</span>
            </div>
            ${sent.length
              ? `<div class="d-grid gap-2" style="max-height:620px;overflow:auto">${sent.map((n) => `<div class="notif-item">
                  <div class="ico"><i class="bi bi-${DLV.payIcon ? notifIcon(n.type) : 'bell-fill'}"></i></div>
                  <div class="flex-grow-1 min-w-0">
                    <div class="fw-bold fs-13">${esc(n.title)}</div>
                    <div class="fs-13 text-muted-2 line-clamp-2">${esc(n.body || '')}</div>
                    <div class="tiny text-muted-2 mt-1">${esc(DLV.date(n.created_at))} • ${DLV.num(n.recipients)} مستلم • ${DLV.num(n.unread)} غير مقروء</div>
                  </div>
                </div>`).join('')}</div>`
              : DLV.empty('لا توجد إشعارات مرسلة', 'أرسل أول إشعار للعملاء أو الكباتن.', 'bell')}
          </div>
        </div>
      </div>
    </div>`;

    let usersLoaded = false;
    async function loadUsers() {
      if (usersLoaded) return;
      usersLoaded = true;
      const sel = q('#notifUser');
      sel.innerHTML = '<option value="">جارٍ التحميل…</option>';
      try {
        const [cus, caps] = await Promise.all([DLV.get('/api/admin/customers?limit=300'), DLV.get('/api/admin/captains?limit=300')]);
        const opts = [
          '<option value="">— اختر —</option>',
          ...(cus.customers || []).map((u) => `<option value="${u.id}">عميل: ${esc(u.name)} — ${esc(u.phone)}</option>`),
          ...(caps.captains || []).map((u) => `<option value="${u.user_id}">كابتن: ${esc(u.name)} — ${esc(u.phone)}</option>`)
        ];
        sel.innerHTML = opts.join('');
      } catch (err) {
        sel.innerHTML = '<option value="">تعذر تحميل المستخدمين</option>';
        usersLoaded = false;
      }
    }
    q('#notifAudience').addEventListener('change', (e) => {
      const isUser = e.target.value === 'user';
      q('#notifUserWrap').classList.toggle('d-none', !isUser);
      if (isUser) loadUsers();
    });

    q('#notifForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const fd = Object.fromEntries(new FormData(form).entries());
      if (!fd.title.trim()) return DLV.toast('اكتب عنوان الإشعار', 'warning');
      if (fd.audience === 'user' && !fd.user_id) return DLV.toast('اختر المستخدم', 'warning');
      const ok = await DLV.confirm({ title: 'إرسال الإشعار', text: 'سيصل الإشعار فورًا للمستخدمين المحددين. متابعة؟', okText: 'إرسال', icon: 'send' });
      if (!ok) return;
      const btn = form.querySelector('[type=submit]');
      DLV.btnLoading(btn, true, 'جارٍ الإرسال');
      try {
        const res = await DLV.post('/api/admin/notifications/send', fd);
        DLV.toast(`تم إرسال الإشعار إلى ${res.recipients} مستخدم ✅`, 'success');
        onRoute();
      } catch (err) {
        DLV.toast(err.message, 'error', 6000);
        DLV.btnLoading(btn, false);
      }
    });
  }
  /* ============================================================
     البنرات
     ============================================================ */
  function isoOrNull(v) {
    if (!v) return null;
    const d = new Date(v);
    return isNaN(d) ? null : d.toISOString();
  }

  function dtLocal(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  async function renderBanners() {
    setHeader('البنرات', 'إدارة البنرات الإعلانية في الموقع والتطبيق');
    let data;
    try {
      data = await DLV.get('/api/admin/banners');
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const items = data.banners || [];
    q('#view').innerHTML = `<div class="page-enter">
      <div class="d-flex justify-content-between align-items-center mb-3">
        <span class="fs-13 text-muted-2">${items.length} بنر • تظهر البنرات المفعّلة في المكان المحدد</span>
        <button class="btn btn-brand btn-sm" data-add-banner><i class="bi bi-plus-lg me-1"></i> بنر جديد</button>
      </div>
      ${items.length
        ? `<div class="row g-3">${items.map((b) => `<div class="col-md-6 col-xl-4"><div class="card-soft overflow-hidden h-100">
            <div class="position-relative">
              <img src="${attr(b.image || '/assets/img/banner-fast.svg')}" alt="" style="width:100%;height:150px;object-fit:cover;background:var(--surface-2)">
              <span class="badge-soft ${b.active ? 'success' : ''} position-absolute" style="top:10px;inset-inline-start:10px">${b.active ? 'مفعّل' : 'متوقف'}</span>
              <span class="badge-soft info position-absolute" style="top:10px;inset-inline-end:10px">${b.placement === 'app' ? 'التطبيق' : 'الموقع'}</span>
            </div>
            <div class="p-3">
              <div class="fw-bold">${esc(b.title)}</div>
              <div class="fs-13 text-muted-2 mt-1" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(b.subtitle || '')}</div>
              <div class="d-flex align-items-center justify-content-between mt-2">
                <span class="tiny text-muted-2">ترتيب ${DLV.num(b.sort)} • ${esc(b.cta || '')}</span>
                <div class="row-actions">
                  <button class="actions-btn" data-edit-banner="${b.id}" title="تعديل"><i class="bi bi-pencil"></i></button>
                  <button class="actions-btn" data-toggle-banner="${b.id}" title="تفعيل/إيقاف"><i class="bi bi-${b.active ? 'pause-circle' : 'play-circle'}"></i></button>
                  <button class="actions-btn text-danger" data-del-banner="${b.id}" title="حذف"><i class="bi bi-trash"></i></button>
                </div>
              </div>
            </div>
          </div></div>`).join('')}</div>`
        : DLV.empty('لا توجد بنرات', 'أضف بنرًا إعلانيًا ليظهر في الصفحة الرئيسية أو التطبيق.', 'images')}
    </div>`;

    q('#view').onclick = async (e) => {
      if (e.target.closest('[data-add-banner]')) return openBannerModal();
      const edit = e.target.closest('[data-edit-banner]');
      if (edit) return openBannerModal(items.find((b) => b.id === Number(edit.dataset.editBanner)));
      const toggle = e.target.closest('[data-toggle-banner]');
      if (toggle) {
        const b = items.find((x) => x.id === Number(toggle.dataset.toggleBanner));
        if (!b) return;
        try {
          await DLV.patch('/api/admin/banners/' + b.id, { active: !b.active });
          DLV.toast('تم تحديث حالة البنر ✅', 'success');
          onRoute();
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
        return;
      }
      const del = e.target.closest('[data-del-banner]');
      if (del) {
        const ok = await DLV.confirm({ title: 'حذف البنر', text: 'لا يمكن التراجع عن الحذف. متابعة؟', okText: 'حذف', danger: true, icon: 'trash' });
        if (!ok) return;
        try {
          await DLV.del('/api/admin/banners/' + del.dataset.delBanner);
          DLV.toast('تم حذف البنر', 'success');
          onRoute();
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
      }
    };
  }

  function openBannerModal(b) {
    const isNew = !b;
    const x = b || { title: '', subtitle: '', image: '/assets/img/banner-fast.svg', link: '/app.html#/new', cta: 'اطلب الآن', placement: 'landing', sort: 0, active: 1 };
    openModal({
      title: isNew ? 'بنر جديد' : 'تعديل البنر',
      size: 'lg',
      body: `<form id="bannerForm" class="row g-2">
        <div class="col-12"><label class="form-label fs-13 fw-bold">العنوان</label><input class="form-control" name="title" value="${attr(x.title)}" required></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">الوصف</label><textarea class="form-control" name="subtitle" rows="2">${esc(x.subtitle || '')}</textarea></div>
        ${imageField('image', 'صورة البنر', x.image)}
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الرابط</label><input class="form-control" name="link" value="${attr(x.link || '')}" placeholder="/app.html#/new"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">نص الزر</label><input class="form-control" name="cta" value="${attr(x.cta || '')}"></div>
        <div class="col-md-4"><label class="form-label fs-13 fw-bold">الموضع</label><select class="form-select" name="placement"><option value="landing" ${x.placement === 'landing' ? 'selected' : ''}>الموقع الرئيسي</option><option value="app" ${x.placement === 'app' ? 'selected' : ''}>تطبيق العميل</option></select></div>
        <div class="col-md-4"><label class="form-label fs-13 fw-bold">الترتيب</label><input class="form-control" type="number" name="sort" value="${attr(x.sort)}"></div>
        <div class="col-md-4 d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" name="active" id="banActive" ${x.active ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="banActive">مفعّل</label></div></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ</button></div>
      </form>`,
      onMount(el, modal) {
        bindUploaders(el);
        const form = q('#bannerForm', el);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.active = form.querySelector('[name=active]').checked;
          payload.sort = Number(payload.sort) || 0;
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            if (isNew) await DLV.post('/api/admin/banners', payload);
            else await DLV.patch('/api/admin/banners/' + x.id, payload);
            DLV.toast('تم حفظ البنر ✅', 'success');
            modal.modal.hide();
            DLV.meta = null;
            onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }

  /* ============================================================
     النوافذ المنبثقة
     ============================================================ */
  const POPUP_AUDIENCE = { all: 'الجميع', customer: 'العملاء', captain: 'الكباتن' };
  const POPUP_FREQ = { once_session: 'مرة كل جلسة', once_day: 'مرة كل يوم', always: 'دائمًا' };

  async function renderPopups() {
    setHeader('النوافذ المنبثقة', 'عروض وإعلانات تظهر عند فتح التطبيق');
    let data;
    try {
      data = await DLV.get('/api/admin/popups');
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const items = data.popups || [];
    q('#view').innerHTML = `<div class="page-enter">
      <div class="d-flex justify-content-between align-items-center mb-3">
        <span class="fs-13 text-muted-2">${items.length} نافذة • تظهر حسب الجمهور والتكرار والفترة</span>
        <button class="btn btn-brand btn-sm" data-add-popup><i class="bi bi-plus-lg me-1"></i> نافذة جديدة</button>
      </div>
      ${items.length
        ? `<div class="row g-3">${items.map((p) => `<div class="col-md-6 col-xl-4"><div class="card-soft overflow-hidden h-100">
            <img src="${attr(p.image || '/assets/img/popup-offer.svg')}" alt="" style="width:100%;height:140px;object-fit:cover;background:var(--surface-2)">
            <div class="p-3">
              <div class="d-flex justify-content-between align-items-start gap-2">
                <div class="fw-bold fs-13">${esc(p.title)}</div>
                <span class="badge-soft ${p.active ? 'success' : ''}">${p.active ? 'مفعّل' : 'متوقف'}</span>
              </div>
              <p class="fs-13 text-muted-2 mt-1 mb-2 line-clamp-2">${esc(p.body || '')}</p>
              <div class="d-flex flex-wrap gap-1 mb-2">
                <span class="badge-soft info">${esc(POPUP_AUDIENCE[p.audience] || p.audience)}</span>
                <span class="badge-soft">${esc(POPUP_FREQ[p.frequency] || p.frequency)}</span>
                ${p.starts_at || p.ends_at ? `<span class="badge-soft warning">${esc(DLV.date(p.starts_at, false))} → ${esc(DLV.date(p.ends_at, false))}</span>` : ''}
              </div>
              <div class="row-actions justify-content-end">
                <button class="actions-btn" data-edit-popup="${p.id}" title="تعديل"><i class="bi bi-pencil"></i></button>
                <button class="actions-btn" data-toggle-popup="${p.id}" title="تفعيل/إيقاف"><i class="bi bi-${p.active ? 'pause-circle' : 'play-circle'}"></i></button>
                <button class="actions-btn text-danger" data-del-popup="${p.id}" title="حذف"><i class="bi bi-trash"></i></button>
              </div>
            </div>
          </div></div>`).join('')}</div>`
        : DLV.empty('لا توجد نوافذ منبثقة', 'أضف عرضًا أو إعلانًا يظهر للمستخدمين.', 'window-stack')}
    </div>`;

    q('#view').onclick = async (e) => {
      if (e.target.closest('[data-add-popup]')) return openPopupModal();
      const edit = e.target.closest('[data-edit-popup]');
      if (edit) return openPopupModal(items.find((p) => p.id === Number(edit.dataset.editPopup)));
      const toggle = e.target.closest('[data-toggle-popup]');
      if (toggle) {
        const p = items.find((x) => x.id === Number(toggle.dataset.togglePopup));
        if (!p) return;
        try {
          await DLV.patch('/api/admin/popups/' + p.id, { active: !p.active });
          DLV.toast('تم تحديث حالة النافذة ✅', 'success');
          onRoute();
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
        return;
      }
      const del = e.target.closest('[data-del-popup]');
      if (del) {
        const ok = await DLV.confirm({ title: 'حذف النافذة', text: 'لا يمكن التراجع عن الحذف. متابعة؟', okText: 'حذف', danger: true, icon: 'trash' });
        if (!ok) return;
        try {
          await DLV.del('/api/admin/popups/' + del.dataset.delPopup);
          DLV.toast('تم حذف النافذة', 'success');
          onRoute();
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
      }
    };
  }

  function openPopupModal(p) {
    const isNew = !p;
    const x = p || { title: '', body: '', image: '/assets/img/popup-offer.svg', cta_text: 'اطلب الآن', cta_link: '/app.html#/new', audience: 'all', frequency: 'once_day', active: 1, starts_at: null, ends_at: null };
    openModal({
      title: isNew ? 'نافذة منبثقة جديدة' : 'تعديل النافذة المنبثقة',
      size: 'lg',
      body: `<form id="popupForm" class="row g-2">
        <div class="col-12"><label class="form-label fs-13 fw-bold">العنوان</label><input class="form-control" name="title" value="${attr(x.title)}" required></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">النص</label><textarea class="form-control" name="body" rows="3">${esc(x.body || '')}</textarea></div>
        ${imageField('image', 'صورة النافذة', x.image)}
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">نص الزر</label><input class="form-control" name="cta_text" value="${attr(x.cta_text || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">رابط الزر</label><input class="form-control" name="cta_link" value="${attr(x.cta_link || '')}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الجمهور</label><select class="form-select" name="audience">${Object.entries(POPUP_AUDIENCE).map(([k, l]) => `<option value="${k}" ${x.audience === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">التكرار</label><select class="form-select" name="frequency">${Object.entries(POPUP_FREQ).map(([k, l]) => `<option value="${k}" ${x.frequency === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">تبدأ من (اختياري)</label><input class="form-control" type="datetime-local" name="starts_at" value="${attr(dtLocal(x.starts_at))}"></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">تنتهي في (اختياري)</label><input class="form-control" type="datetime-local" name="ends_at" value="${attr(dtLocal(x.ends_at))}"></div>
        <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="active" id="popActive" ${x.active ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="popActive">مفعّلة</label></div></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ</button></div>
      </form>`,
      onMount(el, modal) {
        bindUploaders(el);
        const form = q('#popupForm', el);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.active = form.querySelector('[name=active]').checked;
          payload.starts_at = isoOrNull(payload.starts_at);
          payload.ends_at = isoOrNull(payload.ends_at);
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            if (isNew) await DLV.post('/api/admin/popups', payload);
            else await DLV.patch('/api/admin/popups/' + x.id, payload);
            DLV.toast('تم حفظ النافذة ✅', 'success');
            modal.modal.hide();
            onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }

  /* ============================================================
     الأسئلة الشائعة
     ============================================================ */
  async function renderFaqs() {
    setHeader('الأسئلة الشائعة', 'أسئلة تظهر للعملاء في الموقع والتطبيق');
    let data;
    try {
      data = await DLV.get('/api/admin/faqs');
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const items = data.faqs || [];
    q('#view').innerHTML = `<div class="page-enter">
      <div class="d-flex justify-content-between align-items-center mb-3">
        <span class="fs-13 text-muted-2">${items.length} سؤال</span>
        <button class="btn btn-brand btn-sm" data-add-faq><i class="bi bi-plus-lg me-1"></i> سؤال جديد</button>
      </div>
      ${items.length
        ? `<div class="d-grid gap-2">${items.map((f) => `<div class="card-soft p-3">
            <div class="d-flex justify-content-between align-items-start gap-2">
              <div class="min-w-0">
                <div class="fw-bold">${esc(f.question)}</div>
                <div class="fs-13 text-muted-2 mt-1" style="white-space:pre-wrap">${esc(f.answer)}</div>
                <div class="tiny text-muted-2 mt-2">ترتيب ${DLV.num(f.sort)}</div>
              </div>
              <div class="text-end flex-shrink-0">
                <span class="badge-soft ${f.active ? 'success' : ''}">${f.active ? 'ظاهر' : 'مخفي'}</span>
                <div class="row-actions mt-2 justify-content-end">
                  <button class="actions-btn" data-edit-faq="${f.id}" title="تعديل"><i class="bi bi-pencil"></i></button>
                  <button class="actions-btn" data-toggle-faq="${f.id}" title="إظهار/إخفاء"><i class="bi bi-${f.active ? 'eye-slash' : 'eye'}"></i></button>
                  <button class="actions-btn text-danger" data-del-faq="${f.id}" title="حذف"><i class="bi bi-trash"></i></button>
                </div>
              </div>
            </div>
          </div>`).join('')}</div>`
        : DLV.empty('لا توجد أسئلة', 'أضف أسئلة شائعة تساعد العملاء.', 'patch-question')}
    </div>`;

    q('#view').onclick = async (e) => {
      if (e.target.closest('[data-add-faq]')) return openFaqModal();
      const edit = e.target.closest('[data-edit-faq]');
      if (edit) return openFaqModal(items.find((f) => f.id === Number(edit.dataset.editFaq)));
      const toggle = e.target.closest('[data-toggle-faq]');
      if (toggle) {
        const f = items.find((x) => x.id === Number(toggle.dataset.toggleFaq));
        if (!f) return;
        try {
          await DLV.patch('/api/admin/faqs/' + f.id, { active: !f.active });
          DLV.toast('تم تحديث حالة السؤال ✅', 'success');
          onRoute();
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
        return;
      }
      const del = e.target.closest('[data-del-faq]');
      if (del) {
        const ok = await DLV.confirm({ title: 'حذف السؤال', text: 'سيتم حذف السؤال نهائيًا. متابعة؟', okText: 'حذف', danger: true, icon: 'trash' });
        if (!ok) return;
        try {
          await DLV.del('/api/admin/faqs/' + del.dataset.delFaq);
          DLV.toast('تم حذف السؤال', 'success');
          onRoute();
        } catch (err) {
          DLV.toast(err.message, 'error');
        }
      }
    };
  }

  function openFaqModal(f) {
    const isNew = !f;
    const x = f || { question: '', answer: '', sort: 99, active: 1 };
    openModal({
      title: isNew ? 'سؤال جديد' : 'تعديل السؤال',
      body: `<form id="faqForm" class="row g-2">
        <div class="col-12"><label class="form-label fs-13 fw-bold">السؤال</label><input class="form-control" name="question" value="${attr(x.question)}" required></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">الإجابة</label><textarea class="form-control" name="answer" rows="4" required>${esc(x.answer)}</textarea></div>
        <div class="col-md-6"><label class="form-label fs-13 fw-bold">الترتيب</label><input class="form-control" type="number" name="sort" value="${attr(x.sort)}"></div>
        <div class="col-md-6 d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" name="active" id="faqActive" ${x.active ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="faqActive">ظاهر للعملاء</label></div></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ</button></div>
      </form>`,
      onMount(el, modal) {
        const form = q('#faqForm', el);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.active = form.querySelector('[name=active]').checked;
          payload.sort = Number(payload.sort) || 0;
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            if (isNew) await DLV.post('/api/admin/faqs', payload);
            else await DLV.patch('/api/admin/faqs/' + x.id, payload);
            DLV.toast('تم حفظ السؤال ✅', 'success');
            modal.modal.hide();
            DLV.meta = null;
            onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }

  /* ============================================================
     الصفحات القانونية
     ============================================================ */
  async function renderPages() {
    setHeader('الصفحات', 'تعديل صفحات النبذة والشروط والخصوصية');
    let data;
    try {
      data = await DLV.get('/api/admin/pages');
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const pages = data.pages || [];
    const names = { about: 'نبذة عن التطبيق', terms: 'الشروط والأحكام', privacy: 'سياسة الخصوصية' };
    q('#view').innerHTML = `<div class="page-enter">
      <div class="row g-3">
        ${pages.map((p) => `<div class="col-md-6 col-xl-4"><div class="card-soft p-3 h-100 d-flex flex-column">
          <div class="d-flex align-items-center justify-content-between mb-2">
            <div class="d-flex align-items-center gap-2">
              <div class="empty-ico mb-0" style="width:40px;height:40px;font-size:1.05rem"><i class="bi bi-file-earmark-text"></i></div>
              <div><div class="fw-bold fs-13">${esc(names[p.key] || p.title)}</div><div class="tiny text-muted-2">/${esc(p.key)}</div></div>
            </div>
            <span class="badge-soft ${p.active ? 'success' : ''}">${p.active ? 'ظاهرة' : 'مخفية'}</span>
          </div>
          <p class="fs-13 text-muted-2 flex-grow-1 mb-2" style="display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden">${esc(p.body || '')}</p>
          <div class="d-flex align-items-center justify-content-between">
            <span class="tiny text-muted-2">${p.updated_at ? esc(DLV.date(p.updated_at)) : ''}</span>
            <button class="btn btn-ghost btn-sm" data-edit-page="${attr(p.key)}"><i class="bi bi-pencil me-1"></i> تعديل</button>
          </div>
        </div></div>`).join('')}
      </div>
    </div>`;

    q('#view').onclick = (e) => {
      const b = e.target.closest('[data-edit-page]');
      if (b) openPageModal(pages.find((p) => p.key === b.dataset.editPage));
    };
  }

  function openPageModal(p) {
    if (!p) return;
    openModal({
      title: `تعديل صفحة — ${p.title}`,
      size: 'lg',
      body: `<form id="pageForm" class="row g-2">
        <div class="col-md-8"><label class="form-label fs-13 fw-bold">عنوان الصفحة</label><input class="form-control" name="title" value="${attr(p.title)}" required></div>
        <div class="col-md-4 d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" name="active" id="pageActive" ${p.active ? 'checked' : ''}><label class="form-check-label fw-bold fs-13" for="pageActive">ظاهرة للزوار</label></div></div>
        <div class="col-12"><label class="form-label fs-13 fw-bold">المحتوى</label><textarea class="form-control" name="body" rows="12">${esc(p.body || '')}</textarea>
          <div class="help-text mt-1">يمكن استخدام أسطر جديدة لفصل الفقرات.</div></div>
        <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ الصفحة</button></div>
      </form>`,
      onMount(el, modal) {
        const form = q('#pageForm', el);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.active = form.querySelector('[name=active]').checked;
          const btn = form.querySelector('[type=submit]');
          DLV.btnLoading(btn, true, 'جارٍ الحفظ');
          try {
            await DLV.patch('/api/admin/pages/' + p.key, payload);
            DLV.toast('تم حفظ الصفحة ✅', 'success');
            modal.modal.hide();
            DLV.meta = null;
            onRoute();
          } catch (err) {
            DLV.toast(err.message, 'error', 6000);
            DLV.btnLoading(btn, false);
          }
        });
      }
    });
  }
  /* ============================================================
     المظهر والألوان
     ============================================================ */
  const COLOR_PRESETS = [
    ['#0E7C66', '#F5A524'],
    ['#2563EB', '#F59E0B'],
    ['#7C3AED', '#EC4899'],
    ['#DC2626', '#F59E0B'],
    ['#0F766E', '#84CC16'],
    ['#1D4ED8', '#22C55E']
  ];

  async function renderAppearance() {
    setHeader('المظهر والألوان', 'الهوية البصرية وألوان الواجهة');
    try {
      await getSettings();
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const S = G.settings;
    q('#view').innerHTML = `<div class="page-enter">
      <form data-appearance-form>
        <div class="row g-3">
          <div class="col-lg-7">
            <div class="settings-section mb-3">
              <h6><i class="bi bi-brush"></i> الهوية</h6>
              <div class="row g-2">
                ${textInput('site_name', 'اسم الموقع (عربي)')}
                ${textInput('site_name_en', 'الاسم الإنجليزي')}
                ${textInput('logo_emoji', 'شعار نصي (إيموجي)', { ph: '🥷' })}
                ${textInput('tagline', 'الوصف المختصر')}
              </div>
            </div>
            <div class="settings-section mb-3">
              <h6><i class="bi bi-palette"></i> الألوان</h6>
              <div class="row g-2">
                <div class="col-md-6">
                  <label class="form-label fs-13 fw-bold">اللون الأساسي</label>
                  <div class="d-flex gap-2 align-items-center">
                    <input type="color" class="form-control form-control-color" data-setting="primary_color" data-color-live value="${attr(S.primary_color || '#0E7C66')}" style="width:52px">
                    <input class="form-control" data-color-text="primary_color" value="${attr(S.primary_color || '#0E7C66')}" maxlength="7">
                  </div>
                </div>
                <div class="col-md-6">
                  <label class="form-label fs-13 fw-bold">اللون المميز</label>
                  <div class="d-flex gap-2 align-items-center">
                    <input type="color" class="form-control form-control-color" data-setting="accent_color" data-color-live value="${attr(S.accent_color || '#F5A524')}" style="width:52px">
                    <input class="form-control" data-color-text="accent_color" value="${attr(S.accent_color || '#F5A524')}" maxlength="7">
                  </div>
                </div>
                <div class="col-12">
                  <label class="form-label fs-13 fw-bold">ألوان جاهزة</label>
                  <div class="d-flex flex-wrap gap-2">
                    ${COLOR_PRESETS.map(([p, a]) => `<button type="button" class="btn p-0 border-0" data-preset-colors="${p}|${a}" title="${p} / ${a}">
                      <span style="display:inline-flex;border-radius:10px;overflow:hidden;border:1px solid var(--line)">
                        <span style="width:28px;height:28px;background:${p}"></span><span style="width:28px;height:28px;background:${a}"></span>
                      </span></button>`).join('')}
                  </div>
                </div>
                <div class="col-md-6"><label class="form-label fs-13 fw-bold">استدارة الحواف (px)</label>
                  <input class="form-control" type="number" min="0" max="34" data-setting="radius" value="${attr(S.radius || 18)}"></div>
                <div class="col-md-6 d-flex align-items-end">${switchInput('dark_default', 'الوضع الليلي افتراضيًا', 'يُطبَّق على الزوار الجدد', 'col-12')}</div>
              </div>
            </div>
            <div class="d-flex gap-2">
              <button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ المظهر</button>
              <button class="btn btn-ghost" type="button" data-appearance-reset><i class="bi bi-arrow-counterclockwise me-1"></i> استعادة الافتراضي</button>
            </div>
          </div>
          <div class="col-lg-5">
            <div class="card-soft p-3">
              <h6 class="mb-3"><i class="bi bi-eye text-brand me-1"></i> معاينة مباشرة</h6>
              <div class="p-3 rounded-4 mb-3" style="background:var(--brand);color:#fff">
                <div class="d-flex align-items-center gap-2">
                  <span style="font-size:1.8rem" data-preview-emoji>${esc(S.logo_emoji || '🥷')}</span>
                  <div><div class="fw-black" data-preview-name>${esc(S.site_name || 'نينجا')}</div>
                  <div class="tiny" style="opacity:.75" data-preview-tagline>${esc(S.tagline || '')}</div></div>
                </div>
              </div>
              <div class="d-flex gap-2 flex-wrap mb-3">
                <span class="btn btn-brand btn-sm">زر أساسي</span>
                <span class="btn btn-accent btn-sm">زر مميز</span>
                <span class="btn btn-ghost btn-sm">زر ثانوي</span>
              </div>
              <div class="d-flex gap-2 mb-2"><span class="badge-soft success">مكتمل</span><span class="badge-soft warning">قيد التنفيذ</span><span class="badge-soft danger">ملغي</span></div>
              <div class="help-text"><i class="bi bi-info-circle"></i> الألوان تُطبَّق على كل الصفحات والتطبيقات فور الحفظ.</div>
            </div>
          </div>
        </div>
      </form>
    </div>`;

    const form = q('[data-appearance-form]');
    const syncPreview = () => {
      const emoji = q('[data-setting=logo_emoji]', form)?.value || '🥷';
      const name = q('[data-setting=site_name]', form)?.value || '';
      const tag = q('[data-setting=tagline]', form)?.value || '';
      q('[data-preview-emoji]').textContent = emoji;
      q('[data-preview-name]').textContent = name;
      q('[data-preview-tagline]').textContent = tag;
      DLV.applyBranding({
        ...G.settings,
        primary_color: q('[data-setting=primary_color]').value,
        accent_color: q('[data-setting=accent_color]').value,
        radius: q('[data-setting=radius]').value
      });
    };
    form.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.colorText) {
        const other = q(`[data-setting="${t.dataset.colorText}"]`, form);
        if (/^#[0-9a-f]{6}$/i.test(t.value)) {
          other.value = t.value;
          syncPreview();
        }
        return;
      }
      if (t.dataset.colorLive) {
        const text = q(`[data-color-text="${t.dataset.setting}"]`, form);
        if (text) text.value = t.value;
      }
      if (t.dataset.setting) syncPreview();
    });
    form.addEventListener('click', (e) => {
      const p = e.target.closest('[data-preset-colors]');
      if (p) {
        const [primary, accent] = p.dataset.presetColors.split('|');
        q('[data-setting=primary_color]').value = primary;
        q('[data-color-text=primary_color]').value = primary;
        q('[data-setting=accent_color]').value = accent;
        q('[data-color-text=accent_color]').value = accent;
        syncPreview();
        return;
      }
      if (e.target.closest('[data-appearance-reset]')) {
        const p = q('[data-setting=primary_color]');
        p.value = '#0E7C66';
        q('[data-color-text=primary_color]').value = '#0E7C66';
        const a = q('[data-setting=accent_color]');
        a.value = '#F5A524';
        q('[data-color-text=accent_color]').value = '#F5A524';
        q('[data-setting=radius]').value = 18;
        syncPreview();
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      await saveSettingsForm(form, btn, () => {
        qa('[data-site-name]').forEach((el) => (el.textContent = G.settings.site_name || 'نينجا'));
      });
    });
  }

  /* ============================================================
     طرق الدفع
     ============================================================ */
  async function renderPayments() {
    setHeader('طرق الدفع', 'أرقام فودافون كاش وإنستاباي والحساب البنكي');
    try {
      await getSettings();
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const S = G.settings;
    q('#view').innerHTML = `<div class="page-enter">
      <form data-payments-form>
        <div class="row g-3">
          <div class="col-lg-7">
            <div class="settings-section mb-3">
              <h6><i class="bi bi-phone"></i> فودافون كاش</h6>
              <div class="row g-2">${textInput('vodafone_number', 'رقم المحفظة', { ph: '01xxxxxxxxx', col: 'col-md-8' })}</div>
            </div>
            <div class="settings-section mb-3">
              <h6><i class="bi bi-lightning-charge"></i> إنستاباي</h6>
              <div class="row g-2">${textInput('instapay_handle', 'عنوان إنستاباي (IPA)', { ph: 'name@instapay', col: 'col-md-8' })}</div>
            </div>
            <div class="settings-section mb-3">
              <h6><i class="bi bi-bank2"></i> تحويل بنكي</h6>
              <div class="row g-2">
                ${textInput('bank_name', 'اسم البنك')}
                ${textInput('bank_owner', 'اسم صاحب الحساب')}
                ${textInput('bank_account', 'رقم الحساب / IBAN')}
              </div>
            </div>
            <div class="settings-section mb-3">
              <h6><i class="bi bi-cash-stack"></i> الكاش والإعدادات العامة</h6>
              <div class="row g-2">
                ${switchInput('cash_enabled', 'تفعيل الدفع كاش عند الاستلام', 'عند الإيقاف يختفي خيار الكاش من التطبيق')}
                ${textInput('payment_note', 'ملاحظة تظهر بعد اختيار طريقة الدفع', { rows: 2, col: 'col-12' })}
              </div>
            </div>
            <button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ إعدادات الدفع</button>
          </div>
          <div class="col-lg-5">
            <div class="card-soft p-3">
              <h6 class="mb-3"><i class="bi bi-eye text-brand me-1"></i> معاينة بيانات الدفع</h6>
              <div class="d-grid gap-2" data-pay-preview></div>
              <div class="help-text mt-3"><i class="bi bi-shield-check"></i> لا يتم حفظ أي بيانات بطاقات — التأكيد يدوي من لوحة الطلبات.</div>
            </div>
          </div>
        </div>
      </form>
    </div>`;

    const form = q('[data-payments-form]');
    const preview = () => {
      const v = (k) => q(`[data-setting="${k}"]`, form)?.value || '';
      q('[data-pay-preview]').innerHTML = `
        <div class="p-2 rounded-3" style="border:1px solid var(--line)"><div class="tiny text-muted-2"><i class="bi bi-phone me-1"></i> فودافون كاش</div><div class="fw-bold" dir="ltr">${esc(v('vodafone_number') || '—')}</div></div>
        <div class="p-2 rounded-3" style="border:1px solid var(--line)"><div class="tiny text-muted-2"><i class="bi bi-lightning-charge me-1"></i> إنستاباي</div><div class="fw-bold" dir="ltr">${esc(v('instapay_handle') || '—')}</div></div>
        <div class="p-2 rounded-3" style="border:1px solid var(--line)"><div class="tiny text-muted-2"><i class="bi bi-bank2 me-1"></i> ${esc(v('bank_name') || 'البنك')}</div><div class="fw-bold">${esc(v('bank_owner') || '—')}</div><div class="fs-13" dir="ltr">${esc(v('bank_account') || '—')}</div></div>
        <div class="p-2 rounded-3" style="border:1px solid var(--line)"><div class="tiny text-muted-2"><i class="bi bi-cash-stack me-1"></i> كاش</div><div class="fw-bold">${q('[data-setting=cash_enabled]', form)?.checked ? 'مفعّل' : 'غير مفعّل'}</div></div>`;
    };
    form.addEventListener('input', preview);
    form.addEventListener('change', preview);
    preview();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      await saveSettingsForm(form, btn, async () => {
        DLV.meta = null;
        await DLV.loadMeta(true);
        preview();
      });
    });
  }

  /* ============================================================
     الآية القرآنية
     ============================================================ */
  async function renderQuran() {
    setHeader('الآية القرآنية', 'الآية التي تظهر عند فتح التطبيق');
    try {
      await getSettings();
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const S = G.settings;
    q('#view').innerHTML = `<div class="page-enter">
      <form data-quran-form>
        <div class="row g-3">
          <div class="col-lg-7">
            <div class="settings-section mb-3">
              <h6><i class="bi bi-book-half"></i> الإعدادات</h6>
              <div class="row g-2">
                ${switchInput('quran_enabled', 'إظهار الآية عند فتح التطبيق', 'تظهر مرة واحدة حسب التكرار المحدد', 'col-12')}
                ${textInput('quran_text', 'نص الآية', { rows: 3, col: 'col-12' })}
                ${textInput('quran_ref', 'المرجع (السورة والآية)', { ph: 'سورة النحل — الآية 90' })}
                ${textInput('quran_duration', 'مدة الظهور بالثواني (0 = بدون إغلاق تلقائي)', { type: 'number', min: 0, max: 120 })}
                <div class="col-md-6"><label class="form-label fs-13 fw-bold">التكرار</label>
                  <select class="form-select" data-setting="quran_frequency">
                    <option value="session" ${S.quran_frequency === 'session' ? 'selected' : ''}>كل جلسة جديدة</option>
                    <option value="device" ${S.quran_frequency !== 'session' ? 'selected' : ''}>مرة واحدة على الجهاز</option>
                  </select></div>
              </div>
            </div>
            <div class="d-flex gap-2">
              <button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ الإعدادات</button>
              <button class="btn btn-ghost" type="button" data-quran-preview><i class="bi bi-play-circle me-1"></i> معاينة الآية</button>
            </div>
          </div>
          <div class="col-lg-5">
            <div class="card-soft p-4 text-center h-100" style="background:linear-gradient(160deg,color-mix(in srgb,var(--brand) 12%,var(--surface)),var(--surface))">
              <div class="mb-2" style="font-size:2rem;color:var(--accent)"><i class="bi bi-moon-stars"></i></div>
              <div class="fs-4 fw-bold mb-3" dir="rtl" style="line-height:2" data-quran-preview-text>﴿ ${esc(S.quran_text || '')} ﴾</div>
              <div class="text-muted-2 fs-13" data-quran-preview-ref>${esc(S.quran_ref || '')}</div>
            </div>
          </div>
        </div>
      </form>
    </div>`;

    const form = q('[data-quran-form]');
    const syncPreview = () => {
      q('[data-quran-preview-text]').textContent = '﴿ ' + (q('[data-setting=quran_text]', form).value || '') + ' ﴾';
      q('[data-quran-preview-ref]').textContent = q('[data-setting=quran_ref]', form).value || '';
    };
    form.addEventListener('input', syncPreview);
    form.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-quran-preview]')) return;
      sessionStorage.removeItem('dlv_quran_session');
      localStorage.removeItem('dlv_quran_device');
      const values = collectSettings(form);
      await DLV.showQuran({ ...G.settings, ...values, quran_enabled: '1' });
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      await saveSettingsForm(form, btn);
    });
  }

  /* ============================================================
     إعدادات الموقع
     ============================================================ */
  async function renderSettings() {
    setHeader('إعدادات الموقع', 'بيانات التواصل والخريطة والتشغيل');
    try {
      await getSettings();
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const S = G.settings;
    q('#view').innerHTML = `<div class="page-enter">
      <form data-site-settings>
        <div class="row g-3">
          <div class="col-lg-6">
            <div class="settings-section mb-3">
              <h6><i class="bi bi-globe2"></i> بيانات الموقع</h6>
              <div class="row g-2">
                ${textInput('default_city', 'المدينة / منطقة الخدمة')}
                ${textInput('currency', 'رمز العملة')}
                ${textInput('about_title', 'عنوان النبذة', { col: 'col-12' })}
                ${textInput('about_text', 'نص النبذة', { rows: 3, col: 'col-12' })}
              </div>
            </div>
            <div class="settings-section mb-3">
              <h6><i class="bi bi-headset"></i> التواصل</h6>
              <div class="row g-2">
                ${textInput('support_phone', 'رقم الدعم')}
                ${textInput('whatsapp', 'واتساب (بصيغة دولية)', { ph: '201000000000' })}
                ${textInput('email', 'البريد الإلكتروني', { type: 'email' })}
                ${textInput('working_hours', 'ساعات العمل')}
                ${textInput('address', 'العنوان', { col: 'col-12' })}
                ${textInput('social_facebook', 'فيسبوك', { col: 'col-md-4' })}
                ${textInput('social_instagram', 'إنستجرام', { col: 'col-md-4' })}
                ${textInput('social_tiktok', 'تيك توك', { col: 'col-md-4' })}
              </div>
            </div>
          </div>
          <div class="col-lg-6">
            <div class="settings-section mb-3">
              <h6><i class="bi bi-geo-alt"></i> الخريطة والنطاق</h6>
              <div class="row g-2">
                ${textInput('map_center_lat', 'خط عرض المركز', { type: 'number', step: '0.0001' })}
                ${textInput('map_center_lng', 'خط طول المركز', { type: 'number', step: '0.0001' })}
                ${textInput('map_zoom', 'تكبير الخريطة', { type: 'number', min: 3, max: 19 })}
                <div class="col-md-6"><label class="form-label fs-13 fw-bold">مزوّد الخرائط</label>
                  <select class="form-select" data-setting="maps_provider">
                    <option value="auto" ${S.maps_provider === 'auto' ? 'selected' : ''}>تلقائي (Leaflet/OSM)</option>
                    <option value="google" ${S.maps_provider === 'google' ? 'selected' : ''}>Google Maps</option>
                    <option value="osm" ${S.maps_provider === 'osm' ? 'selected' : ''}>OpenStreetMap</option>
                  </select></div>
                ${textInput('service_radius_km', 'نطاق الخدمة (كم)', { type: 'number', step: '0.5', min: 0 })}
                ${textInput('google_maps_key', 'مفتاح Google Maps (اختياري)', { col: 'col-12', ph: 'AIza…' })}
              </div>
            </div>
            <div class="settings-section mb-3">
              <h6><i class="bi bi-tools"></i> التشغيل</h6>
              <div class="row g-2">
                ${switchInput('maintenance_mode', 'وضع الصيانة', 'إظهار رسالة الصيانة للزوار', 'col-12')}
                ${textInput('maintenance_text', 'نص رسالة الصيانة', { rows: 2, col: 'col-12' })}
                ${switchInput('brand_phone_visible', 'إظهار رقم الدعم للجميع', 'يظهر في الموقع والتطبيق')}
                ${switchInput('notification_sound', 'تشغيل صوت الإشعارات للكباتن', 'تنبيه صوتي عند وصول طلب')}
              </div>
            </div>
          </div>
        </div>
        <div class="d-flex gap-2 mt-3">
          <button class="btn btn-brand" type="submit"><i class="bi bi-check2 me-1"></i> حفظ الإعدادات</button>
          <span class="fs-13 text-muted-2 align-self-center"><i class="bi bi-info-circle me-1"></i> التغييرات تُطبَّق فورًا على الموقع والتطبيقات.</span>
        </div>
      </form>
    </div>`;

    const form = q('[data-site-settings]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      await saveSettingsForm(form, btn, async () => {
        DLV.meta = null;
        await DLV.loadMeta(true);
        qa('[data-site-name]').forEach((el) => (el.textContent = G.settings.site_name || 'نينجا'));
      });
    });
  }
  /* ============================================================
     الأمان والسجل
     ============================================================ */
  async function renderSecurity(query) {
    setHeader('الأمان والسجل', 'مراقبة الجلسات وسجل عمليات الإدارة');
    const state = { page: Number(query.get('page')) || 1, action: query.get('action') || '', limit: 40, total: 0 };
    let overview;
    try {
      overview = await DLV.get('/api/admin/security/overview');
    } catch (err) {
      overview = {};
    }
    q('#view').innerHTML = `<div class="page-enter">
      <div class="kpi-grid mb-3">
        ${kpi('shield-check', 'جلسات نشطة', DLV.num(overview.active_sessions), 'حاليًا على المنصة', 'brand')}
        ${kpi('person-gear', 'حسابات الإدارة', DLV.num(overview.admins), 'مدير نظام', 'info')}
        ${kpi('person-slash', 'حسابات موقوفة', DLV.num(overview.suspended_users), 'عملاء وكباتن', 'danger')}
        ${kpi('clock-history', 'أحداث دخول (7 أيام)', DLV.num(overview.login_events_week), 'تسجيل دخول وخروج', 'accent')}
      </div>
      <div class="filter-bar mb-3">
        <form class="row g-2 align-items-end" data-logs-filter>
          <div class="col-md-6"><label class="form-label fs-13 fw-bold">فلترة حسب نوع العملية</label>
            <input id="logAction" class="form-control" value="${attr(state.action)}" placeholder="مثال: admin.order أو admin.login"></div>
          <div class="col-md-6 d-flex gap-2"><button class="btn btn-brand" type="submit"><i class="bi bi-search me-1"></i> بحث</button>
            <button class="btn btn-ghost" type="button" data-reset>مسح</button></div>
        </form>
      </div>
      <div data-logs-box>${loader()}</div>
    </div>`;

    const box = q('[data-logs-box]');
    const form = q('[data-logs-filter]');

    async function load() {
      box.innerHTML = loader();
      const params = new URLSearchParams({ page: state.page, limit: state.limit });
      if (state.action) params.set('action', state.action);
      try {
        const data = await DLV.get('/api/admin/logs?' + params.toString());
        state.total = Number(data.total) || 0;
        const rows = data.logs || [];
        box.innerHTML = tableCard(`<table class="table table-modern align-middle mb-0">
          ${tableHead([{ label: 'التاريخ' }, { label: 'المستخدم' }, { label: 'العملية' }, { label: 'العنصر' }, { label: 'IP', cls: 'd-none d-lg-table-cell' }, { label: 'تفاصيل', cls: 'd-none d-xl-table-cell' }])}
          <tbody>${rows.length
            ? rows.map((l) => `<tr>
                <td class="tiny text-muted-2 nowrap">${esc(DLV.date(l.created_at))}</td>
                <td><div class="fs-13 fw-bold">${esc(l.user_name || 'النظام')}</div><div class="tiny text-muted-2">${esc(roleLabel(l.user_role))}</div></td>
                <td><span class="badge-soft info" dir="ltr">${esc(l.action)}</span></td>
                <td class="fs-13">${esc(l.entity || '—')} ${l.entity_id ? `<span class="tiny text-muted-2">#${esc(l.entity_id)}</span>` : ''}</td>
                <td class="tiny text-muted-2 d-none d-lg-table-cell" dir="ltr">${esc(l.ip || '—')}</td>
                <td class="tiny text-muted-2 d-none d-xl-table-cell" style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${attr(l.meta || '')}">${esc(l.meta || '')}</td>
              </tr>`).join('')
            : emptyRow(6, 'لا توجد عمليات مسجلة')}</tbody>
        </table>`) + pager(state.page, state.limit, state.total);
      } catch (err) {
        box.innerHTML = errorBlock(err);
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state.action = q('#logAction').value.trim();
      state.page = 1;
      load();
    });
    form.addEventListener('click', (e) => {
      if (!e.target.closest('[data-reset]')) return;
      state.action = '';
      state.page = 1;
      q('#logAction').value = '';
      load();
    });
    box.onclick = (e) => {
      const pg = e.target.closest('[data-page]');
      if (pg) {
        state.page = Number(pg.dataset.page) || 1;
        load();
      }
    };

    await load();
  }

  /* ============================================================
     النسخ الاحتياطي والمزامنة
     ============================================================ */
  async function renderBackup() {
    setHeader('النسخ الاحتياطي', 'إنشاء وتنزيل واستعادة قاعدة البيانات');
    let info;
    try {
      info = await DLV.get('/api/admin/backup/info');
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const backups = info.backups || [];
    const counts = info.counts || {};
    q('#view').innerHTML = `<div class="page-enter">
      <div class="card-soft p-3 mb-3 d-flex gap-2 align-items-start" style="background:var(--accent-light);border-color:var(--accent)">
        <i class="bi bi-exclamation-triangle-fill text-accent-dark fs-5"></i>
        <div class="fs-13"><b>استعادة نسخة تمسح البيانات الحالية.</b> أنشئ نسخة احتياطية جديدة قبل أي استعادة، وتأكد أن الملف بصيغة JSON المصدّرة من نفس النظام.</div>
      </div>
      <div class="kpi-grid mb-3">
        ${kpi('database', 'حجم قاعدة البيانات', formatBytes(info.db_size), 'SQLite WAL', 'brand')}
        ${kpi('people-fill', 'المستخدمون', DLV.num(counts.users), 'عملاء وكباتن وإدارة', 'info')}
        ${kpi('receipt-cutoff', 'الطلبات', DLV.num(counts.orders), 'كل الطلبات', 'accent')}
        ${kpi('person-badge-fill', 'حسابات الكباتن', DLV.num(counts.captains), 'ملفات الكباتن', 'success')}
      </div>
      <div class="row g-3">
        <div class="col-lg-5">
          <div class="card-soft p-3 h-100">
            <h6 class="mb-2"><i class="bi bi-cloud-arrow-down text-brand me-1"></i> إنشاء نسخة</h6>
            <div class="d-grid gap-2">
              <button class="btn btn-brand" data-backup-db><i class="bi bi-database-add me-1"></i> نسخة قاعدة بيانات (.db)</button>
              <button class="btn btn-ghost" data-backup-json><i class="bi bi-filetype-json me-1"></i> تصدير كل البيانات (JSON)</button>
            </div>
            <div class="help-text mt-2"><i class="bi bi-info-circle"></i> نسخة JSON مناسبة للنقل بين الأجهزة أما ملف .db فهو نسخة كاملة.</div>
            <hr>
            <h6 class="mb-2"><i class="bi bi-upload text-brand me-1"></i> استعادة من JSON</h6>
            <input type="file" class="form-control mb-2" id="restoreFile" accept="application/json,.json">
            <button class="btn btn-danger w-100" data-restore disabled><i class="bi bi-arrow-counterclockwise me-1"></i> استعادة البيانات</button>
          </div>
        </div>
        <div class="col-lg-7">
          <div class="card-soft p-3 h-100">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <h6 class="mb-0"><i class="bi bi-archive text-brand me-1"></i> النسخ المحفوظة</h6>
              <span class="badge-soft">${backups.length} نسخة</span>
            </div>
            ${backups.length
              ? `<div class="table-responsive"><table class="table table-modern mb-0">
                  <thead><tr><th>الملف</th><th>الحجم</th><th>التاريخ</th><th></th></tr></thead>
                  <tbody>${backups.map((b) => `<tr>
                    <td class="fs-13" dir="ltr" style="word-break:break-all">${esc(b.name)}</td>
                    <td class="tiny text-muted-2 nowrap">${formatBytes(b.size)}</td>
                    <td class="tiny text-muted-2 nowrap">${esc(DLV.date(b.at))}</td>
                    <td class="text-end"><button class="actions-btn" data-backup-download="${attr(b.name)}" title="تنزيل"><i class="bi bi-download"></i></button></td>
                  </tr>`).join('')}</tbody>
                </table></div>`
              : DLV.empty('لا توجد نسخ محفوظة', 'أنشئ أول نسخة احتياطية الآن.', 'archive')}
          </div>
        </div>
      </div>
    </div>`;

    const fileInput = q('#restoreFile');
    const restoreBtn = q('[data-restore]');
    let restoreData = null;
    fileInput.addEventListener('change', async () => {
      restoreData = null;
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        restoreBtn.disabled = true;
        return;
      }
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        if (!json || !json.tables) throw new Error('الملف لا يحتوي على بيانات صالحة');
        restoreData = json;
        restoreBtn.disabled = false;
        DLV.toast('تم تحميل الملف — راجع البيانات ثم اضغط استعادة', 'info', 5000);
      } catch (err) {
        restoreBtn.disabled = true;
        DLV.toast('ملف غير صالح: ' + err.message, 'error', 6000);
      }
    });

    q('#view').onclick = async (e) => {
      if (e.target.closest('[data-backup-db]')) {
        const btn = e.target.closest('[data-backup-db]');
        DLV.btnLoading(btn, true, 'جارٍ الإنشاء');
        try {
          const res = await DLV.post('/api/admin/backup/db', {});
          DLV.toast('تم إنشاء نسخة احتياطية ✅', 'success');
          DLV.download(res.url, res.name);
          onRoute();
        } catch (err) {
          DLV.toast(err.message, 'error', 6000);
          DLV.btnLoading(btn, false);
        }
        return;
      }
      if (e.target.closest('[data-backup-json]')) {
        DLV.download('/api/admin/backup/json', `delevary-export-${DLV.todayKey()}.json`);
        DLV.toast('جارٍ تصدير البيانات…', 'info');
        return;
      }
      const dl = e.target.closest('[data-backup-download]');
      if (dl) {
        DLV.download('/api/admin/backup/file/' + encodeURIComponent(dl.dataset.backupDownload), dl.dataset.backupDownload);
        return;
      }
      if (e.target.closest('[data-restore]')) {
        if (!restoreData) return DLV.toast('اختر ملف النسخة أولًا', 'warning');
        const typed = await DLV.ask({
          title: 'تأكيد الاستعادة',
          text: 'سيتم استبدال البيانات الحالية بالكامل. اكتب RESTORE للتأكيد:',
          placeholder: 'RESTORE',
          rows: 1,
          okText: 'استعادة الآن'
        });
        if (typed === null) return;
        if (typed !== 'RESTORE') return DLV.toast('لم يتم التأكيد — اكتب RESTORE بالحروف الإنجليزية', 'warning', 5000);
        DLV.btnLoading(restoreBtn, true, 'جارٍ الاستعادة');
        try {
          const res = await DLV.post('/api/admin/backup/restore', { confirm: 'RESTORE', data: restoreData });
          DLV.toast(`تم استعادة ${res.tables} جدول بنجاح ✅`, 'success');
          setTimeout(() => location.reload(), 1200);
        } catch (err) {
          DLV.toast(err.message, 'error', 7000);
          DLV.btnLoading(restoreBtn, false);
        }
      }
    };
  }

  /* ============================================================
     فرض التحديث
     ============================================================ */
  async function renderUpdate() {
    setHeader('فرض التحديث', 'إصدار التطبيق الحالي وإجبار المستخدمين على التحديث');
    try {
      await getSettings();
    } catch (err) {
      q('#view').innerHTML = errorBlock(err);
      return;
    }
    const S = G.settings;
    q('#view').innerHTML = `<div class="page-enter">
      <div class="row g-3">
        <div class="col-lg-6">
          <form data-update-form class="card-soft p-3">
            <h6 class="mb-3"><i class="bi bi-arrow-repeat text-brand me-1"></i> إصدار جديد</h6>
            <div class="row g-2">
              <div class="col-md-6"><label class="form-label fs-13 fw-bold">رقم الإصدار</label>
                <input class="form-control" name="version" value="${attr(S.latest_app_version || '1.0.0')}" placeholder="1.2.0" dir="ltr" required>
                <div class="help-text mt-1">بصيغة x.y.z مثل 1.2.0</div></div>
              <div class="col-md-6 d-flex align-items-end"><div class="form-check form-switch mb-2">
                <input class="form-check-input" type="checkbox" name="force" id="forceSw" ${onFlag(S.force_update) ? 'checked' : ''}>
                <label class="form-check-label fw-bold fs-13" for="forceSw">فرض التحديث</label></div></div>
              <div class="col-12"><label class="form-label fs-13 fw-bold">ملاحظات التحديث</label>
                <textarea class="form-control" name="notes" rows="3">${esc(S.update_notes || '')}</textarea></div>
              <div class="col-12"><label class="form-label fs-13 fw-bold">رابط أندرويد (اختياري)</label>
                <input class="form-control" name="android_url" value="${attr(S.android_url || '')}" placeholder="https://play.google.com/..." dir="ltr"></div>
              <div class="col-12"><label class="form-label fs-13 fw-bold">رابط iOS (اختياري)</label>
                <input class="form-control" name="ios_url" value="${attr(S.ios_url || '')}" placeholder="https://apps.apple.com/..." dir="ltr"></div>
              <div class="col-12 text-end"><button class="btn btn-brand" type="submit"><i class="bi bi-upload me-1"></i> نشر الإصدار</button></div>
            </div>
          </form>
        </div>
        <div class="col-lg-6">
          <div class="card-soft p-3 mb-3">
            <h6 class="mb-2"><i class="bi bi-info-circle text-brand me-1"></i> الحالة الحالية</h6>
            <div class="kv-line"><span>آخر إصدار منشور</span><b dir="ltr">${esc(S.latest_app_version || '1.0.0')}</b></div>
            <div class="kv-line"><span>أقل إصدار مسموح</span><b dir="ltr">${esc(S.min_app_version || '1.0.0')}</b></div>
            <div class="kv-line"><span>فرض التحديث</span><span class="badge-soft ${onFlag(S.force_update) ? 'danger' : 'success'}">${onFlag(S.force_update) ? 'مفعّل' : 'غير مفعّل'}</span></div>
            <div class="kv-line"><span>إصدار التطبيق الحالي</span><b dir="ltr">${esc(DLV.version || '1.0.0')}</b></div>
            ${S.update_notes ? `<div class="help-text mt-2"><i class="bi bi-journal-text"></i> ${esc(S.update_notes)}</div>` : ''}
          </div>
          <div class="card-soft p-3">
            <h6 class="mb-2"><i class="bi bi-phone text-brand me-1"></i> كيف يعمل فرض التحديث؟</h6>
            <ul class="fs-13 text-muted-2 mb-0" style="line-height:2">
              <li>عند تفعيله، يرى المستخدمون شاشة تطالبهم بالتحديث ولا يمكنهم المتابعة قبل التحديث.</li>
              <li>يتم إرسال إشعار لكل الحسابات النشطة بالإصدار الجديد.</li>
              <li>ارفع ملفات الواجهة الجديدة على السيرفر ثم حدّث رقم الإصدار هنا.</li>
              <li>للتطبيقات المغلّفة (PWA/Capacitor) استخدم روابط المتاجر أعلاه.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>`;

    const form = q('[data-update-form]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(form).entries());
      const force = form.querySelector('[name=force]').checked;
      if (!/^\d+\.\d+\.\d+$/.test(fd.version.trim())) return DLV.toast('اكتب إصدارًا صحيحًا مثل 1.2.0', 'warning');
      const ok = await DLV.confirm({
        title: force ? 'نشر إصدار إجباري' : 'نشر إصدار',
        text: force ? `سيُطلب من كل المستخدمين التحديث إلى ${fd.version} فورًا. متابعة؟` : `سيتم تحديث آخر إصدار إلى ${fd.version}. متابعة؟`,
        okText: 'نشر',
        danger: force,
        icon: 'arrow-repeat'
      });
      if (!ok) return;
      const btn = form.querySelector('[type=submit]');
      DLV.btnLoading(btn, true, 'جارٍ النشر');
      try {
        await DLV.post('/api/admin/force-update', { ...fd, force });
        G.settings = null;
        DLV.meta = null;
        DLV.toast('تم نشر الإصدار ✅', 'success');
        onRoute();
      } catch (err) {
        DLV.toast(err.message, 'error', 6000);
        DLV.btnLoading(btn, false);
      }
    });
  }
  /* ============================================================
     تشغيل اللوحة
     ============================================================ */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
