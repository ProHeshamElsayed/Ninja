/* ============================================================
   نينجا — NINJA Core
   مكتبة مشتركة: API، الثيم، التنبيهات، المودالات، الخرائط، الرسوم
   ============================================================ */
(function () {
  'use strict';

  const DLV = (window.DLV = window.DLV || {});
  DLV.version = '1.0.0';
  DLV.meta = null;
  DLV.me = null;
  DLV.captain = null;
  DLV.settings = {};
  DLV.socket = null;

  /* ------------------------------ API ------------------------------ */
  DLV.token = () => localStorage.getItem('dlv_token') || '';

  DLV.api = async function (path, options = {}) {
    const opts = Object.assign({ method: 'GET', credentials: 'same-origin', headers: {} }, options);
    if (opts.body !== undefined && !(opts.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const token = DLV.token();
    if (token) opts.headers['X-Auth-Token'] = token;
    let res;
    try {
      res = await fetch(path, opts);
    } catch (err) {
      throw new Error('تعذر الاتصال بالخادم — تأكد من الإنترنت أو حاول لاحقًا');
    }
    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) data = await res.json().catch(() => null);
    if (res.status === 401 && !/\/api\/auth\/(login|register)/.test(path)) {
      DLV.token() && localStorage.removeItem('dlv_token');
      if (!location.pathname.endsWith('login.html')) {
        const back = encodeURIComponent(location.pathname + location.hash);
        setTimeout(() => (location.href = '/login.html?next=' + back), 60);
      }
    }
    if (!res.ok) {
      const e = new Error((data && (data.error || data.message)) || 'حدث خطأ غير متوقع');
      e.status = res.status;
      e.data = data;
      throw e;
    }
    return data || {};
  };
  DLV.get = (p) => DLV.api(p);
  DLV.post = (p, body) => DLV.api(p, { method: 'POST', body: body || {} });
  DLV.patch = (p, body) => DLV.api(p, { method: 'PATCH', body: body || {} });
  DLV.del = (p) => DLV.api(p, { method: 'DELETE' });

  /* ------------------------------ أدوات نصية ------------------------------ */
  DLV.esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  };
  DLV.attr = (s) => DLV.esc(s).replace(/\n/g, ' ');

  DLV.num = (n, d = 0) => {
    const v = Number(n);
    return Number.isFinite(v) ? v : d;
  };
  DLV.money = function (n) {
    const v = Number(n) || 0;
    const chunk = v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
    return chunk;
  };
  DLV.cash = (n) => `${DLV.money(n)} <small>${DLV.esc(DLV.settings.currency || 'ج.م')}</small>`;

  DLV.date = function (iso, withTime = true) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    const opts = { day: 'numeric', month: 'short', year: 'numeric' };
    if (withTime) { opts.hour = '2-digit'; opts.minute = '2-digit'; }
    return d.toLocaleString('ar-EG', opts);
  };
  DLV.time = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  };
  DLV.timeAgo = function (iso) {
    if (!iso) return '—';
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return 'الآن';
    if (diff < 3600) return `منذ ${Math.floor(diff / 60)} دقيقة`;
    if (diff < 86400) return `منذ ${Math.floor(diff / 3600)} ساعة`;
    if (diff < 604800) return `منذ ${Math.floor(diff / 86400)} يوم`;
    return DLV.date(iso, false);
  };
  DLV.todayKey = () => new Date().toISOString().slice(0, 10);

  DLV.debounce = (fn, ms = 300) => {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  };

  DLV.copy = async function (text, label) {
    try {
      await navigator.clipboard.writeText(String(text));
      DLV.toast(`تم نسخ ${label || 'النص'} ✅`, 'success');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = String(text);
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      DLV.toast('تم النسخ ✅', 'success');
    }
  };

  /* ------------------------------ هوية بصرية ------------------------------ */
  function shade(hex, percent) {
    const h = String(hex || '#0E7C66').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const num = parseInt(full, 16);
    if (isNaN(num)) return hex;
    let r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
    r = Math.max(0, Math.min(255, Math.round(r + (percent / 100) * 255)));
    g = Math.max(0, Math.min(255, Math.round(g + (percent / 100) * 255)));
    b = Math.max(0, Math.min(255, Math.round(b + (percent / 100) * 255)));
    return '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('');
  }

  DLV.applyBranding = function (settings) {
    if (!settings) return;
    const root = document.documentElement;
    if (/^#[0-9a-f]{6}$/i.test(settings.primary_color || '')) {
      root.style.setProperty('--brand', settings.primary_color);
      root.style.setProperty('--brand-dark', shade(settings.primary_color, -18));
      root.style.setProperty('--brand-light', shade(settings.primary_color, 78));
      root.style.setProperty('--brand-glow', settings.primary_color + '38');
      root.style.setProperty('--success', settings.primary_color);
    }
    if (/^#[0-9a-f]{6}$/i.test(settings.accent_color || '')) {
      root.style.setProperty('--accent', settings.accent_color);
      root.style.setProperty('--accent-dark', shade(settings.accent_color, -22));
      root.style.setProperty('--accent-light', shade(settings.accent_color, 84));
    }
    if (settings.radius && /^\d+(\.\d+)?$/.test(String(settings.radius))) {
      root.style.setProperty('--radius', settings.radius + 'px');
    }
  };

  DLV.initTheme = function () {
    let theme = localStorage.getItem('dlv_theme');
    if (!theme) {
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const def = DLV.settings.dark_default;
      theme = def === '1' || (def === undefined && prefersDark) ? 'dark' : 'light';
    }
    DLV.setTheme(theme);
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-theme-toggle]');
      if (!btn) return;
      e.preventDefault();
      DLV.setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      if (!localStorage.getItem('dlv_theme')) DLV.setTheme(e.matches ? 'dark' : 'light');
    });
  };
  DLV.setTheme = function (theme) {
    document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
    document.querySelectorAll('[data-theme-toggle] i').forEach((i) => {
      i.className = theme === 'dark' ? 'bi bi-sun-fill' : 'bi bi-moon-stars-fill';
    });
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#07110f' : '#0E7C66';
  };
  DLV.toggleTheme = () => DLV.setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');

  /* ------------------------------ Meta & session ------------------------------ */
  DLV.loadMeta = async function (force) {
    if (DLV.meta && !force) return DLV.meta;
    const data = await DLV.get('/api/meta');
    DLV.meta = data;
    DLV.settings = data.settings || {};
    DLV.applyBranding(DLV.settings);
    if (data.app) document.title = (data.app.name || 'نينجا') + ' — ' + (document.title.split('—')[0].trim() || 'توصيل سريع');
    return data;
  };
  DLV.loadMe = async function () {
    try {
      const data = await DLV.get('/api/auth/me');
      DLV.me = data.user;
      DLV.captain = data.captain || null;
      return data;
    } catch (err) {
      if (err.status === 401) return null;
      throw err;
    }
  };
  DLV.logout = async function () {
    try { await DLV.post('/api/auth/logout'); } catch (e) {}
    localStorage.removeItem('dlv_token');
    location.href = '/login.html';
  };
  DLV.guard = async function (role) {
    await DLV.loadMeta();
    const data = await DLV.loadMe();
    if (!data || !data.user) {
      const next = encodeURIComponent(location.pathname + location.hash);
      location.replace('/login.html?next=' + next);
      return null;
    }
    if (role && data.user.role !== role) {
      const home = data.user.role === 'admin' ? '/admin.html' : data.user.role === 'captain' ? '/captain.html' : '/app.html';
      location.replace(home);
      return null;
    }
    return data;
  };

  /* ------------------------------ Toasts ------------------------------ */
  DLV.toast = function (message, type = 'info', ms = 4200) {
    let stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'toast-stack';
      document.body.appendChild(stack);
    }
    const icons = { success: 'check-circle-fill', error: 'exclamation-octagon-fill', warning: 'exclamation-triangle-fill', info: 'info-circle-fill', money: 'cash-coin' };
    const el = document.createElement('div');
    el.className = 'toast-item ' + type;
    el.innerHTML = `<i class="bi bi-${icons[type] || icons.info}"></i><div class="flex-grow-1">${DLV.esc(message)}</div>
      <button class="btn-close btn-close-sm ms-auto" style="font-size:.6rem"></button>`;
    const close = () => { el.style.opacity = '0'; el.style.transform = 'translateY(8px)'; setTimeout(() => el.remove(), 250); };
    el.querySelector('button').onclick = close;
    stack.appendChild(el);
    setTimeout(close, ms);
  };

  /* ------------------------------ Dialogs ------------------------------ */
  DLV.confirm = function (opts = {}) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'dlv-dialog-backdrop';
      wrap.innerHTML = `<div class="dlv-dialog" role="dialog" aria-modal="true">
        <div class="d-flex align-items-start gap-3 mb-2">
          <div class="stat-card p-2 mb-0" style="width:44px;height:44px;border:0;background:${opts.danger ? 'color-mix(in srgb,var(--danger) 12%,transparent)' : 'var(--brand-light)'};display:grid;place-items:center">
            <i class="bi bi-${opts.icon || (opts.danger ? 'exclamation-triangle' : 'question-circle')}" style="color:${opts.danger ? 'var(--danger)' : 'var(--brand)'}"></i>
          </div>
          <div><h5 class="mb-1">${DLV.esc(opts.title || 'تأكيد')}</h5>
          <p class="mb-0">${opts.html || DLV.esc(opts.text || 'هل تريد المتابعة؟')}</p></div>
        </div>
        <div class="d-flex gap-2 justify-content-end mt-3">
          <button class="btn btn-ghost" data-cancel>${DLV.esc(opts.cancelText || 'إلغاء')}</button>
          <button class="btn ${opts.danger ? 'btn-danger' : 'btn-brand'}" data-ok>${DLV.esc(opts.okText || 'تأكيد')}</button>
        </div></div>`;
      document.body.appendChild(wrap);
      const done = (v) => { wrap.remove(); resolve(v); };
      wrap.querySelector('[data-cancel]').onclick = () => done(false);
      wrap.querySelector('[data-ok]').onclick = () => done(true);
      wrap.addEventListener('click', (e) => { if (e.target === wrap) done(false); });
      setTimeout(() => wrap.querySelector('[data-ok]').focus(), 50);
    });
  };

  DLV.ask = function (opts = {}) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'dlv-dialog-backdrop';
      wrap.innerHTML = `<div class="dlv-dialog" role="dialog" aria-modal="true">
        <h5 class="mb-1">${DLV.esc(opts.title || 'إدخال')}</h5>
        <p class="mb-2">${DLV.esc(opts.text || '')}</p>
        <textarea class="form-control mb-3" rows="${opts.rows || 3}" placeholder="${DLV.attr(opts.placeholder || '')}">${DLV.esc(opts.value || '')}</textarea>
        <div class="d-flex gap-2 justify-content-end">
          <button class="btn btn-ghost" data-cancel>إلغاء</button>
          <button class="btn btn-brand" data-ok>${DLV.esc(opts.okText || 'حفظ')}</button>
        </div></div>`;
      document.body.appendChild(wrap);
      const ta = wrap.querySelector('textarea');
      const done = (v) => { wrap.remove(); resolve(v); };
      wrap.querySelector('[data-cancel]').onclick = () => done(null);
      wrap.querySelector('[data-ok]').onclick = () => done(ta.value.trim());
      wrap.addEventListener('click', (e) => { if (e.target === wrap) done(null); });
      setTimeout(() => ta.focus(), 50);
    });
  };

  DLV.btnLoading = function (btn, loading, label) {
    if (!btn) return;
    if (loading) {
      btn.dataset.html = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-ring"></span> ${DLV.esc(label || 'جارٍ...')}`;
    } else {
      btn.disabled = false;
      if (btn.dataset.html) btn.innerHTML = btn.dataset.html;
    }
  };

  /* ------------------------------ حالة الطلب ------------------------------ */
  DLV.statusMap = {
    pending: { label: 'بانتظار كابتن', icon: 'hourglass-split', cls: 'pending' },
    accepted: { label: 'تم القبول', icon: 'check2-circle', cls: 'accepted' },
    arrived: { label: 'الكابتن وصل', icon: 'geo-alt-fill', cls: 'arrived' },
    in_progress: { label: 'جاري التوصيل', icon: 'truck', cls: 'in_progress' },
    completed: { label: 'تم التوصيل', icon: 'check-circle-fill', cls: 'completed' },
    cancelled: { label: 'ملغي', icon: 'x-circle-fill', cls: 'cancelled' }
  };
  DLV.statusPill = function (status, label) {
    const s = DLV.statusMap[status] || { label: label || status, icon: 'circle', cls: 'pending' };
    return `<span class="status-pill status-${s.cls}"><i class="bi bi-${s.icon}"></i>${DLV.esc(label || s.label)}</span>`;
  };
  DLV.paymentPill = function (status) {
    const map = {
      paid: { t: 'مدفوع', c: 'success', i: 'check-circle-fill' },
      unpaid: { t: 'غير مدفوع', c: 'danger', i: 'x-circle' },
      pending_review: { t: 'بانتظار التأكيد', c: 'warning', i: 'clock-history' },
      rejected: { t: 'مرفوض', c: 'danger', i: 'x-octagon' }
    };
    const s = map[status] || { t: status, c: 'info', i: 'circle' };
    return `<span class="badge-soft ${s.c}"><i class="bi bi-${s.i}"></i> ${DLV.esc(s.t)}</span>`;
  };
  DLV.stars = function (rating) {
    const r = Math.round(Number(rating) || 0);
    let out = '';
    for (let i = 1; i <= 5; i++) out += `<i class="bi bi-star${i <= r ? '-fill' : ''}"></i>`;
    return `<span class="stars">${out}</span>`;
  };
  DLV.starsInput = function (name, value = 5) {
    return `<div class="d-flex gap-2 fs-4" data-stars="${name}">${[1,2,3,4,5]
      .map((i) => `<button type="button" class="btn p-0 border-0 bg-transparent lh-1" data-star="${i}" style="color:${i <= value ? 'var(--accent)' : 'var(--line)'}"><i class="bi bi-star-fill"></i></button>`)
      .join('')}<input type="hidden" name="${name}" value="${value}"></div>`;
  };

  DLV.initials = function (name) {
    return String(name || '؟').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  };
  DLV.avatar = function (user, cls) {
    if (!user) return `<span class="avatar ${cls || ''}">؟</span>`;
    return `<span class="avatar ${cls || ''}">${user.avatar ? `<img src="${DLV.attr(user.avatar)}" alt="">` : DLV.esc(DLV.initials(user.name))}</span>`;
  };

  DLV.payIcon = function (key) {
    return { cash: 'cash-stack', vodafone: 'phone-fill', instapay: 'lightning-charge-fill', bank: 'bank2' }[key] || 'credit-card';
  };
  DLV.vehicleIcon = function (key) {
    return { motorcycle: 'scooter', bike: 'bicycle', tuktuk: 'taxi-front', tricycle: 'truck' }[key] || 'truck';
  };
  DLV.serviceImg = function (key) {
    return { people: '/assets/img/service-people.svg', food: '/assets/img/service-food.svg', parcel: '/assets/img/service-parcel.svg' }[key] || '/assets/img/service-parcel.svg';
  };
  DLV.vehicleImg = function (key) {
    return { motorcycle: '/assets/img/vehicle-motorcycle.svg', bike: '/assets/img/vehicle-bike.svg', tuktuk: '/assets/img/vehicle-tuktuk.svg', tricycle: '/assets/img/vehicle-tricycle.svg' }[key] || '/assets/img/vehicle-motorcycle.svg';
  };

  /* ------------------------------ آية قرآنية ------------------------------ */
  DLV.showQuran = function (settings) {
    return new Promise((resolve) => {
      if (!settings || String(settings.quran_enabled) !== '1' || !settings.quran_text) return resolve();
      const freq = settings.quran_frequency || 'session';
      const key = 'dlv_quran_' + freq;
      const store = freq === 'session' ? sessionStorage : localStorage;
      // always: عرض الآية عند كل فتح/تحميل للتطبيق لجميع المستخدمين.
      if (freq !== 'always') {
        if (store.getItem(key)) return resolve();
        store.setItem(key, String(Date.now()));
      }
      const id = 'quranModal';
      document.getElementById(id)?.remove();
      const wrap = document.createElement('div');
      wrap.className = 'modal fade quran-modal';
      wrap.id = id;
      wrap.tabIndex = -1;
      wrap.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-lg"><div class="modal-content">
        <div class="modal-body p-4 p-md-5">
          <div class="ornament mb-2"><i class="bi bi-moon-stars"></i></div>
          <div class="verse mb-3">﴿ ${DLV.esc(settings.quran_text)} ﴾</div>
          <div class="ref mb-4">${DLV.esc(settings.quran_ref || '')}</div>
          <button class="btn btn-accent rounded-pill px-4" data-bs-dismiss="modal">اللهم آمين — تابع</button>
        </div></div></div></div>`;
      document.body.appendChild(wrap);
      const modal = new bootstrap.Modal(wrap, { backdrop: 'static', keyboard: false });
      wrap.addEventListener('hidden.bs.modal', () => {
        wrap.remove();
        resolve();
      });
      modal.show();
      const dur = Number(settings.quran_duration) || 0;
      if (dur > 0) setTimeout(() => { try { modal.hide(); } catch (e) {} }, dur * 1000);
    });
  };

  /* ------------------------------ نوافذ العروض ------------------------------ */
  DLV.showPopups = function (popups, role) {
    if (!popups || !popups.length || !document.body) return;
    const eligible = popups.filter((p) => !p.audience || p.audience === 'all' || p.audience === role);
    const next = eligible.find((p) => {
      const freq = p.frequency || 'once_day';
      if (freq === 'always') return true;
      const key = 'dlv_popup_' + p.id + '_' + freq;
      const store = freq === 'once_session' ? sessionStorage : localStorage;
      if (freq === 'once_day') {
        const seen = localStorage.getItem(key);
        return seen !== DLV.todayKey();
      }
      return !store.getItem(key);
    });
    if (!next) return;
    const freq = next.frequency || 'once_day';
    const key = 'dlv_popup_' + next.id + '_' + freq;
    if (freq === 'once_day') localStorage.setItem(key, DLV.todayKey());
    else (freq === 'once_session' ? sessionStorage : localStorage).setItem(key, '1');

    const wrap = document.createElement('div');
    wrap.className = 'modal fade popup-modal';
    wrap.tabIndex = -1;
    wrap.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      ${next.image ? `<img src="${DLV.attr(next.image)}" class="popup-img" alt="">` : ''}
      <div class="popup-body text-center">
        <h4 class="mb-2">${DLV.esc(next.title)}</h4>
        <p class="mb-4">${DLV.esc(next.body)}</p>
        <div class="d-flex gap-2 justify-content-center">
          <button class="btn btn-ghost" data-bs-dismiss="modal">لاحقًا</button>
          ${next.cta_text ? `<a href="${DLV.attr(next.cta_link || '#')}" class="btn btn-brand">${DLV.esc(next.cta_text)} <i class="bi bi-arrow-left"></i></a>` : ''}
        </div>
      </div></div></div></div>`;
    document.body.appendChild(wrap);
    const modal = new bootstrap.Modal(wrap);
    wrap.addEventListener('hidden.bs.modal', () => wrap.remove());
    modal.show();
  };

  /* ------------------------------ فرض التحديث ------------------------------ */
  DLV.checkVersion = async function () {
    try {
      const v = await DLV.get('/api/version');
      const cmp = (a, b) => {
        const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
        for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
        return 0;
      };
      const must = v.force && cmp(v.latest, DLV.version) > 0;
      if (!must) return;
      const div = document.createElement('div');
      div.className = 'force-update-overlay';
      div.innerHTML = `<div class="force-update-card">
        <div class="stat-card mb-3 mx-auto" style="width:72px;height:72px;display:grid;place-items:center"><i class="bi bi-cloud-arrow-down-fill fs-2 text-brand"></i></div>
        <h4>تحديث جديد مطلوب</h4>
        <p class="mb-3">${DLV.esc(v.notes || 'تحديث مهم لتجربة أفضل وأسرع.')}</p>
        <div class="d-flex flex-column gap-2">
          ${v.android_url ? `<a class="btn btn-brand" href="${DLV.attr(v.android_url)}" target="_blank" rel="noopener"><i class="bi bi-android2"></i> تحديث أندرويد</a>` : ''}
          ${v.ios_url ? `<a class="btn btn-brand" href="${DLV.attr(v.ios_url)}" target="_blank" rel="noopener"><i class="bi bi-apple"></i> تحديث آيفون</a>` : ''}
          <button class="btn btn-ghost" onclick="location.reload(true)"><i class="bi bi-arrow-clockwise"></i> إعادة تحميل</button>
        </div></div>`;
      document.body.appendChild(div);
    } catch (e) { /* ignore */ }
  };

  /* ------------------------------ Socket ------------------------------ */
  DLV.connect = function () {
    if (DLV.socket) return DLV.socket;
    if (typeof io === 'undefined') return null;
    DLV.socket = io({ auth: { token: DLV.token() }, withCredentials: true, transports: ['websocket', 'polling'] });
    DLV.socket.on('connect', () => (DLV.socketConnected = true));
    DLV.socket.on('disconnect', () => (DLV.socketConnected = false));
    DLV.socket.on('notification', (n) => {
      DLV.toast(n.title || n.body || 'إشعار جديد', 'info');
      document.dispatchEvent(new CustomEvent('dlv:notification', { detail: n }));
    });
    DLV.socket.on('force:update', () => DLV.checkVersion());
    return DLV.socket;
  };

  /* ------------------------------ الخرائط ------------------------------ */
  DLV.mapDefaults = () => ({
    lat: Number(DLV.settings.map_center_lat) || 31.1643,
    lng: Number(DLV.settings.map_center_lng) || 31.735,
    zoom: Number(DLV.settings.map_zoom) || 14
  });

  DLV.createMap = function (el, opts = {}) {
    const node = typeof el === 'string' ? document.querySelector(el) : el;
    if (!node) return null;
    if (typeof L === 'undefined') {
      node.innerHTML = '<div class="d-flex align-items-center justify-content-center h-100 text-muted-2"><i class="bi bi-map me-2"></i> الخريطة تحتاج اتصالاً بالإنترنت</div>';
      return null;
    }
    const def = DLV.mapDefaults();
    const map = L.map(node, {
      center: opts.center || [def.lat, def.lng],
      zoom: opts.zoom || def.zoom,
      zoomControl: opts.zoomControl !== false,
      attributionControl: true,
      scrollWheelZoom: opts.scrollWheelZoom !== false
    });
    const provider = String(DLV.settings.maps_provider || 'google').toLowerCase();
    if (provider === 'osm') {
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap'
      }).addTo(map);
    } else {
      // خرائط جوجل — طبقة بلاطات مباشرة (تعمل بدون مفتاح API)
      L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=ar&x={x}&y={y}&z={z}', {
        subdomains: ['0', '1', '2', '3'],
        maxZoom: 20,
        attribution: '&copy; Google Maps'
      }).addTo(map);
    }
    setTimeout(() => map.invalidateSize(), 250);
    return map;
  };

  /* ------------------------------ البحث الجغرافي ------------------------------ */
  DLV.geocode = async function (query) {
    const q = String(query || '').trim();
    if (q.length < 3) return [];
    try {
      const url =
        'https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=ar&countrycodes=eg&limit=6&q=' +
        encodeURIComponent(q);
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) return [];
      const rows = await res.json();
      return (rows || []).map((r) => ({
        label: r.display_name,
        lat: Number(r.lat),
        lng: Number(r.lon)
      }));
    } catch (e) {
      return [];
    }
  };

  DLV.reverseGeocode = async function (lat, lng) {
    try {
      const url =
        'https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=ar&zoom=18&lat=' +
        encodeURIComponent(lat) +
        '&lon=' +
        encodeURIComponent(lng);
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) return '';
      const data = await res.json();
      return data.display_name || '';
    } catch (e) {
      return '';
    }
  };

  /* ------------------------------ أدوات واجهة ------------------------------ */
  DLV.empty = function (title, text, icon) {
    return `<div class="empty-state"><div class="empty-ico mb-2"><i class="bi bi-${icon || 'inbox'}"></i></div>
      <h5>${DLV.esc(title || 'لا يوجد شيء هنا')}</h5><p>${DLV.esc(text || '')}</p></div>`;
  };

  DLV.paymentDetails = function (method) {
    const list = (DLV.meta && DLV.meta.payment_methods) || [];
    const m = list.find((x) => x.key === method);
    if (!m) return '';
    let rows = '';
    if (m.key === 'vodafone')
      rows = `<div class="kv"><span>رقم فودافون كاش</span><span data-copy="${DLV.attr(m.number)}" style="cursor:pointer">${DLV.esc(m.number)} <i class="bi bi-copy"></i></span></div>`;
    if (m.key === 'instapay')
      rows = `<div class="kv"><span>عنوان إنستاباي</span><span data-copy="${DLV.attr(m.handle)}" style="cursor:pointer">${DLV.esc(m.handle)} <i class="bi bi-copy"></i></span></div>`;
    if (m.key === 'bank')
      rows = `<div class="kv"><span>البنك</span><span>${DLV.esc(m.bank || '')}</span></div>
        <div class="kv"><span>اسم الحساب</span><span>${DLV.esc(m.owner || '')}</span></div>
        <div class="kv"><span>رقم الحساب</span><span data-copy="${DLV.attr(m.account)}" style="cursor:pointer">${DLV.esc(m.account)} <i class="bi bi-copy"></i></span></div>`;
    if (m.key === 'cash') rows = `<div class="kv"><span>الدفع</span><span>نقدًا للكابتن عند الاستلام</span></div>`;
    const note = DLV.settings.payment_note
      ? `<div class="help-text mt-2"><i class="bi bi-info-circle"></i> ${DLV.esc(DLV.settings.payment_note)}</div>`
      : '';
    return `<div class="pay-details">${rows}${note}</div>`;
  };

  DLV.paymentCards = function (selected) {
    const list = (DLV.meta && DLV.meta.payment_methods) || [];
    return list
      .map(
        (m) => `<div class="col-6 col-md-3">
        <label class="pay-card ${m.key === selected ? 'selected' : ''}" data-pay="${DLV.attr(m.key)}">
          <input type="radio" name="payment_method" value="${DLV.attr(m.key)}" class="d-none" ${m.key === selected ? 'checked' : ''}>
          <span class="ico"><i class="bi bi-${DLV.payIcon(m.key)}"></i></span>
          <span><strong>${DLV.esc(m.name)}</strong><small>${DLV.esc(m.description || '')}</small></span>
        </label></div>`
      )
      .join('');
  };

  DLV.upload = async function (file) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/admin/upload', {
      method: 'POST',
      body: fd,
      credentials: 'same-origin',
      headers: DLV.token() ? { 'X-Auth-Token': DLV.token() } : {}
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'فشل رفع الصورة');
    return data.url;
  };

  DLV.download = function (url, name) {
    const a = document.createElement('a');
    a.href = url;
    if (name) a.download = name;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  DLV.csv = function (filename, rows) {
    const body = rows
      .map((r) => r.map((c) => `"${String(c === null || c === undefined ? '' : c).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    DLV.download(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  DLV.initShell = function () {
    const sidebar = document.querySelector('.app-sidebar');
    const overlay = document.querySelector('.sidebar-overlay');
    document.querySelectorAll('[data-shell-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sidebar?.classList.toggle('show');
        overlay?.classList.toggle('show');
      });
    });
    overlay?.addEventListener('click', () => {
      sidebar?.classList.remove('show');
      overlay.classList.remove('show');
    });
    document.querySelectorAll('.app-nav a[href^="#/"]').forEach((a) => {
      a.addEventListener('click', () => {
        sidebar?.classList.remove('show');
        overlay?.classList.remove('show');
      });
    });
  };

  DLV.markActive = function () {
    const hash = (location.hash || '#/home').split('?')[0];
    const base = hash.split('/').slice(0, 2).join('/');
    document.querySelectorAll('[data-nav]').forEach((a) => {
      const val = a.getAttribute('data-nav');
      a.classList.toggle('active', val === hash || val === base || (val === '#/home' && hash === '#/'));
    });
  };

  DLV.onlineCaptainsCount = function (count) {
    document.querySelectorAll('[data-online-captains]').forEach((el) => {
      el.textContent = String(count);
    });
  };

  DLV.pinIcon = function (kind) {
    const bg = kind === 'dropoff' ? 'var(--accent)' : kind === 'captain' ? '#0f2c26' : 'var(--brand)';
    const icon = kind === 'dropoff' ? 'flag-fill' : kind === 'captain' ? 'scooter' : 'shop';
    return L.divIcon({
      className: '',
      html: `<div class="map-pin ${kind || 'pickup'}"><span style="color:#fff"><i class="bi bi-${icon}"></i></span></div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 30],
      popupAnchor: [0, -28]
    });
  };
  DLV.captainMarkerIcon = function () {
    return L.divIcon({
      className: '',
      html: `<div style="width:38px;height:38px;border-radius:50%;background:#0f2c26;border:3px solid #fff;display:grid;place-items:center;box-shadow:0 6px 16px rgba(0,0,0,.3)"><i class="bi bi-scooter" style="color:#f5a524;font-size:17px"></i></div>`,
      iconSize: [38, 38],
      iconAnchor: [19, 19]
    });
  };
  DLV.fitMap = function (map, points) {
    if (!map) return;
    const pts = points.filter((p) => p && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])));
    if (!pts.length) return;
    if (pts.length === 1) map.setView(pts[0], 15);
    else map.fitBounds(pts, { padding: [38, 38], maxZoom: 16 });
  };

  /* ------------------------------ رسوم بيانية ------------------------------ */
  DLV.lineChart = function (canvas, labels, series) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 600, h = canvas.clientHeight || 240;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    const pad = { t: 18, r: 12, b: 30, l: 36 };
    const max = Math.max(1, ...series.flatMap((s) => s.values.map(Number)));
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
    const styles = getComputedStyle(document.documentElement);
    const brand = styles.getPropertyValue('--brand').trim() || '#0E7C66';
    const accent = styles.getPropertyValue('--accent').trim() || '#F5A524';
    const line = styles.getPropertyValue('--line').trim() || '#e4edea';
    const muted = styles.getPropertyValue('--muted').trim() || '#6b7f7a';
    ctx.strokeStyle = line; ctx.fillStyle = muted; ctx.font = '10px Cairo, sans-serif'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (ch / 4) * i;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.fillText(String(Math.round(max - (max / 4) * i)), 2, y + 3);
    }
    const stepX = labels.length > 1 ? cw / (labels.length - 1) : cw;
    ctx.textAlign = 'center';
    labels.forEach((l, i) => ctx.fillText(String(l).slice(0, 6), pad.l + stepX * i, h - 8));
    series.forEach((s, si) => {
      const color = s.color || (si === 0 ? brand : accent);
      const pts = s.values.map((v, i) => [pad.l + stepX * i, pad.t + ch - (Number(v) / max) * ch]);
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
      const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch);
      grad.addColorStop(0, color + '33'); grad.addColorStop(1, color + '00');
      ctx.lineTo(pts[pts.length - 1][0], pad.t + ch); ctx.lineTo(pts[0][0], pad.t + ch); ctx.closePath();
      ctx.fillStyle = grad; ctx.fill();
      pts.forEach((p) => { ctx.beginPath(); ctx.arc(p[0], p[1], 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); });
    });
  };

  DLV.barChart = function (canvas, labels, values) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 400, h = canvas.clientHeight || 220;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    const styles = getComputedStyle(document.documentElement);
    const brand = styles.getPropertyValue('--brand').trim() || '#0E7C66';
    const muted = styles.getPropertyValue('--muted').trim() || '#6b7f7a';
    const line = styles.getPropertyValue('--line').trim() || '#e4edea';
    const pad = { t: 14, r: 8, b: 28, l: 32 };
    const max = Math.max(1, ...values.map(Number));
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
    ctx.strokeStyle = line; ctx.fillStyle = muted; ctx.font = '10px Cairo, sans-serif'; ctx.textAlign = 'center';
    for (let i = 0; i <= 3; i++) {
      const y = pad.t + (ch / 3) * i;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.textAlign = 'left'; ctx.fillText(String(Math.round(max - (max / 3) * i)), 2, y + 3); ctx.textAlign = 'center';
    }
    const bw = cw / values.length;
    values.forEach((v, i) => {
      const bh = (Number(v) / max) * ch;
      const x = pad.l + bw * i + bw * 0.2;
      const y = pad.t + ch - bh;
      const grad = ctx.createLinearGradient(0, y, 0, pad.t + ch);
      grad.addColorStop(0, brand); grad.addColorStop(1, brand + '66');
      ctx.fillStyle = grad;
      const r = Math.min(6, bw * 0.18);
      ctx.beginPath();
      ctx.roundRect(x, y, bw * 0.6, Math.max(bh, 2), [r, r, 2, 2]);
      ctx.fill();
      ctx.fillStyle = muted; ctx.fillText(String(labels[i] || '').slice(0, 7), x + bw * 0.3, h - 8);
    });
  };

  /* ------------------------------ تفاعلات عامة ------------------------------ */
  DLV.initInteractions = function () {
    // reveal on scroll
    const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { threshold: 0.12 }) : null;
    document.querySelectorAll('.reveal').forEach((el, i) => {
      if (io) io.observe(el); else el.classList.add('in');
    });
    // header scroll
    const header = document.querySelector('.site-header');
    if (header) {
      const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 16);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
    }
    // numbers animation
    document.querySelectorAll('[data-count]').forEach((el) => {
      const target = Number(el.dataset.count) || 0;
      let cur = 0;
      const dur = 900, step = Math.max(1, Math.round(target / 22));
      const tick = () => { cur = Math.min(target, cur + step); el.textContent = cur.toLocaleString('en-US'); if (cur < target) setTimeout(tick, 38); };
      setTimeout(tick, 350);
    });
    // copy chips
    document.addEventListener('click', (e) => {
      const c = e.target.closest('[data-copy]');
      if (c) { e.preventDefault(); DLV.copy(c.dataset.copy, c.dataset.copyLabel); }
    });
    // offline banner
    const syncOnline = () => {
      let b = document.querySelector('.offline-banner');
      if (!navigator.onLine && !b) {
        b = document.createElement('div');
        b.className = 'offline-banner';
        b.innerHTML = '<i class="bi bi-wifi-off me-1"></i> لا يوجد اتصال بالإنترنت — بعض الميزات غير متاحة';
        document.body.prepend(b);
      } else if (navigator.onLine && b) b.remove();
    };
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    syncOnline();
    // stars
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-star]');
      if (!btn) return;
      const box = btn.closest('[data-stars]');
      const val = Number(btn.dataset.star);
      box.dataset.value = val;
      box.querySelector('input').value = val;
      box.querySelectorAll('[data-star]').forEach((b) => {
        b.style.color = Number(b.dataset.star) <= val ? 'var(--accent)' : 'var(--line)';
      });
    });
    // lazy images
    document.querySelectorAll('img[data-src]').forEach((img) => { img.src = img.dataset.src; img.removeAttribute('data-src'); });
  };

  DLV.registerSW = function () {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  };

  DLV.ready = function (fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  };
})();
