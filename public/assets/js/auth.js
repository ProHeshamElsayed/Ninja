/* ============================================================
   صفحات الدخول والتسجيل
   ============================================================ */
(function () {
  'use strict';

  function nextUrl(fallback) {
    const raw = new URLSearchParams(location.search).get('next') || '';
    if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
    return fallback;
  }

  async function boot() {
    DLV.initTheme();
    DLV.initInteractions();
    DLV.registerSW();
    if (document.getElementById('loginForm')) initLogin();
    if (document.getElementById('registerForm')) initRegister();
    try {
      const meta = await DLV.loadMeta();
      DLV.initTheme();
      document.querySelectorAll('[data-site-name]').forEach((el) => (el.textContent = meta.settings.site_name || 'نينجا'));
      const vehicles = (meta.vehicles || []).filter((v) => v.active);
      const sel = document.querySelector('[data-vehicle-select]');
      if (sel && vehicles.length) {
        sel.innerHTML = vehicles.map((v) => `<option value="${DLV.attr(v.key)}">${DLV.esc(v.name)}</option>`).join('');
      }
      // آية القرآن مرة واحدة في الجلسة
      DLV.showQuran(meta.settings);
    } catch (e) { /* ignore */ }
  }

  function passwordToggle() {
    document.querySelectorAll('[data-toggle-pass]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = btn.parentElement.querySelector('input');
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.querySelector('i').className = show ? 'bi bi-eye-slash' : 'bi bi-eye';
      });
    });
  }

  function initLogin() {
    const form = document.getElementById('loginForm');
    passwordToggle();

    document.querySelector('[data-forgot]')?.addEventListener('click', (e) => {
      e.preventDefault();
      DLV.toast('لإعادة تعيين كلمة المرور تواصل مع الدعم على ' + (DLV.settings.support_phone || 'رقم الدعم'), 'info', 7000);
    });

    const demoBtn = document.querySelector('[data-demo-toggle]');
    const demoBox = document.querySelector('[data-demo-box]');
    if (demoBtn) {
      demoBtn.onclick = () => demoBox.classList.toggle('d-none');
      demoBox.querySelectorAll('.kv').forEach((row, i) => {
        row.style.cursor = 'pointer';
        row.title = 'اضغط للملء';
        row.addEventListener('click', () => {
          const creds = ['01000000000:admin123', '01011111111:captain123', '01033333333:customer123'][i] || '';
          const [phone, pass] = creds.split(':');
          form.phone.value = phone;
          form.password.value = pass;
          DLV.toast('تم ملء بيانات الحساب التجريبي', 'success');
        });
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const phone = form.phone.value.trim();
      const password = form.password.value;
      if (!phone || !password) return DLV.toast('اكتب رقم الهاتف وكلمة المرور', 'warning');
      const btn = form.querySelector('[type=submit]');
      DLV.btnLoading(btn, true, 'جارٍ الدخول');
      try {
        const data = await DLV.post('/api/auth/login', { phone, password });
        if (data.token) localStorage.setItem('dlv_token', data.token);
        DLV.toast(`أهلًا ${data.user.name} 👋`, 'success');
        const dest = nextUrl(data.redirect || '/app.html');
        setTimeout(() => (location.href = dest), 350);
      } catch (err) {
        DLV.toast(err.message, 'error');
        DLV.btnLoading(btn, false);
      }
    });

    // دخول سريع لو الجلسة شغالة
    DLV.loadMe().then((data) => {
      if (!data || !data.user) return;
      const home = data.user.role === 'admin' ? '/admin.html' : data.user.role === 'captain' ? '/captain.html' : '/app.html';
      if (nextUrl('') === '') {
        const bar = document.createElement('div');
        bar.className = 'alert d-flex align-items-center justify-content-between gap-2 mt-3 mb-0';
        bar.style.background = 'var(--brand-light)';
        bar.style.color = 'var(--brand-dark)';
        bar.innerHTML = `<span class="fs-13">مسجّل بالفعل كـ <b>${DLV.esc(data.user.name)}</b></span>
          <a class="btn btn-brand btn-sm" href="${home}">متابعة <i class="bi bi-arrow-left"></i></a>`;
        form.parentElement.appendChild(bar);
      }
    });
  }

  function initRegister() {
    const form = document.getElementById('registerForm');
    const roleInput = form.querySelector('[name=role]');
    const tabs = document.querySelectorAll('.role-tab');
    const capFields = document.querySelector('[data-captain-fields]');
    passwordToggle();

    const setRole = (role) => {
      roleInput.value = role;
      tabs.forEach((t) => t.classList.toggle('active', t.dataset.role === role));
      capFields.classList.toggle('d-none', role !== 'captain');
      const plate = form.querySelector('[name=plate_number]');
      if (plate) plate.required = role === 'captain';
      const submit = form.querySelector('[type=submit]');
      submit.innerHTML = role === 'captain'
        ? '<i class="bi bi-scooter me-1"></i> إرسال طلب الانضمام ككابتن'
        : '<i class="bi bi-person-plus me-1"></i> إنشاء حساب عميل';
    };
    const qRole = new URLSearchParams(location.search).get('role');
    setRole(qRole === 'captain' ? 'captain' : 'customer');
    tabs.forEach((t) => (t.onclick = () => setRole(t.dataset.role)));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(form).entries());
      if (!fd.name || fd.name.trim().length < 3) return DLV.toast('اكتب الاسم بالكامل', 'warning');
      if (!/^01\d{9}$/.test(String(fd.phone).replace(/\s|-/g, ''))) return DLV.toast('رقم الهاتف غير صحيح — اكتب رقم مصري مثل 01012345678', 'warning');
      if (!fd.password || fd.password.length < 6) return DLV.toast('كلمة المرور 6 أحرف على الأقل', 'warning');
      if (fd.password !== fd.password2) return DLV.toast('كلمتا المرور غير متطابقتين', 'warning');
      if (!form.querySelector('#terms').checked) return DLV.toast('لازم توافق على الشروط والأحكام', 'warning');
      if (fd.role === 'captain' && !String(fd.plate_number || '').trim()) return DLV.toast('اكتب رقم لوحة المركبة', 'warning');
      delete fd.password2;
      const btn = form.querySelector('[type=submit]');
      DLV.btnLoading(btn, true, 'جارٍ إنشاء الحساب');
      try {
        const data = await DLV.post('/api/auth/register', fd);
        if (data.token) localStorage.setItem('dlv_token', data.token);
        if (fd.role === 'captain') {
          DLV.toast('تم إرسال طلب الانضمام — في انتظار تفعيل الإدارة', 'success', 6000);
          setTimeout(() => (location.href = '/captain.html'), 900);
        } else {
          DLV.toast('تم إنشاء حسابك بنجاح 🎉', 'success');
          setTimeout(() => (location.href = nextUrl('/app.html#/new')), 700);
        }
      } catch (err) {
        DLV.toast(err.message, 'error', 6000);
        DLV.btnLoading(btn, false);
      }
    });
  }

  DLV.ready(boot);
})();
