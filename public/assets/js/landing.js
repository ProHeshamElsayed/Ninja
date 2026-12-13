/* ============================================================
   الصفحة الرئيسية — Landing
   ============================================================ */
(function () {
  'use strict';
  const { $, meta, settings } = window;
  const q = (sel, root = document) => root.querySelector(sel);
  const qa = (sel, root = document) => [...root.querySelectorAll(sel)];

  let landingMap = null;
  let captainsMap = null;

  async function boot() {
    DLV.initTheme();
    DLV.initInteractions();
    DLV.registerSW();
    try {
      const data = await DLV.loadMeta();
      const me = await DLV.loadMe().catch(() => null);
      DLV.initTheme();
      renderSettings(data, me);
      renderServices(data);
      renderVehicles(data);
      renderPricing(data);
      renderBanners(data);
      renderFaqs(data.faqs || []);
      renderAuthArea(me);

      // إحصائيات مباشرة
      renderStats(data.stats || {});

      // الخريطة والكباتن
      initMaps(data);

      // التقييمات
      loadReviews();

      // الصفحات القانونية
      bindPageLinks();

      // آية القرآن ثم العروض
      await DLV.showQuran(settings);
      setTimeout(() => DLV.showPopups(data.popups, me && me.user ? me.user.role : 'customer'), 1100);

      // تحديث الإحصائيات
      setInterval(refreshStats, 60000);
      DLV.checkVersion();
      DLV.connect();
    } catch (err) {
      DLV.toast(err.message || 'تعذر تحميل بيانات الموقع', 'error', 6000);
    }
  }

  function renderSettings(data, me) {
    const s = data.settings || {};
    qa('[data-site-name]').forEach((el) => (el.textContent = s.site_name || 'نينجا'));
    qa('[data-default-city]').forEach((el) => (el.textContent = s.default_city || 'برمبال القديمة والرياض'));
    qa('[data-hours]').forEach((el) => (el.textContent = s.working_hours || '24 ساعة'));
    qa('[data-about-text]').forEach((el) => (el.textContent = s.about_text || ''));
    const st = q('[data-services-text]');
    if (st && s.services_text) st.textContent = s.services_text;
    qa('[data-year]').forEach((el) => (el.textContent = new Date().getFullYear()));

    const phone = s.support_phone || '';
    qa('[data-contact-phone]').forEach((el) => {
      el.textContent = phone || '—';
      el.href = phone ? 'tel:' + phone.replace(/\s/g, '') : '#';
    });
    const wa = String(s.whatsapp || '').replace(/\D/g, '');
    qa('[data-contact-wa]').forEach((el) => {
      el.textContent = wa ? '+' + wa : '—';
      el.href = wa ? `https://wa.me/${wa}` : '#';
    });
    qa('[data-contact-email]').forEach((el) => {
      el.textContent = s.email || '—';
      el.href = s.email ? 'mailto:' + s.email : '#';
    });
    qa('[data-contact-address]').forEach((el) => (el.textContent = s.address || '—'));
    qa('[data-contact-hours]').forEach((el) => (el.textContent = s.working_hours || '—'));
    qa('[data-social]').forEach((el) => {
      const key = el.dataset.social;
      const url = s['social_' + key];
      if (url) el.href = url;
    });
    const note = q('[data-payment-note]');
    if (note && s.payment_note) note.textContent = s.payment_note;

    const cta = q('[data-cta-order]');
    if (cta) {
      cta.href = me && me.user ? (me.user.role === 'customer' ? '/app.html#/new' : me.user.role === 'captain' ? '/captain.html' : '/admin.html') : '/app.html#/new';
    }

    // اتصال نموذج التواصل
    const form = q('#contactForm');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = form.querySelector('[type=submit]');
        const fd = Object.fromEntries(new FormData(form).entries());
        if (!fd.name || !fd.body) return DLV.toast('اكتب اسمك ورسالتك', 'warning');
        if (!fd.phone && !fd.email) return DLV.toast('اكتب رقم هاتف أو بريد إلكتروني', 'warning');
        DLV.btnLoading(btn, true, 'جارٍ الإرسال');
        try {
          const res = await DLV.post('/api/contact', fd);
          form.reset();
          DLV.toast(res.message || 'تم إرسال رسالتك ✅', 'success');
        } catch (err) {
          DLV.toast(err.message, 'error');
        } finally {
          DLV.btnLoading(btn, false);
        }
      });
    }
  }

  function renderAuthArea(me) {
    const area = q('[data-auth-area]');
    if (!area) return;
    if (me && me.user) {
      const home = me.user.role === 'admin' ? '/admin.html' : me.user.role === 'captain' ? '/captain.html' : '/app.html';
      area.innerHTML = `<a href="${home}" class="btn btn-brand btn-sm"><i class="bi bi-person-circle me-1"></i> ${DLV.esc(me.user.name.split(' ')[0])}</a>`;
    }
  }

  function renderStats(stats) {
    const values = {
      completed: Number(stats.completed_orders) || 0,
      customers: Number(stats.customers) || 0,
      rating: (Number(stats.rating) || 0).toFixed(1)
    };
    qa('[data-stat]').forEach((el) => {
      const key = el.dataset.stat;
      if (key === 'rating') el.textContent = values.rating;
      else el.textContent = Number(values[key] || 0).toLocaleString('en-US');
    });
    qa('[data-online-count]').forEach((el) => (el.textContent = Number(stats.online_captains) || 0));
    qa('[data-rating]').forEach((el) => (el.textContent = `${values.rating} ★`));
  }

  async function refreshStats() {
    try {
      const data = await DLV.get('/api/meta');
      renderStats(data.stats || {});
      window.meta = data;
      DLV.meta = data;
    } catch (e) { /* ignore */ }
  }

  function renderServices(data) {
    const grid = q('[data-services-grid]');
    if (!grid) return;
    const services = (data.services || []).filter((s) => s.active);
    if (!services.length) { grid.innerHTML = ''; return; }
    grid.innerHTML = services.map((s, i) => {
      const from = Number(s.min_fare) || Number(s.base_fare) || 0;
      return `<div class="col-md-6 col-lg-4 reveal reveal-delay-${(i % 3) + 1}">
        <div class="service-card">
          <div class="service-icon"><img src="${DLV.serviceImg(s.key)}" alt="${DLV.attr(s.name)}"></div>
          <h3>${DLV.esc(s.name)}</h3>
          <p>${DLV.esc(s.description || '')}</p>
          <div class="d-flex align-items-center justify-content-between">
            <span class="price-from"><i class="bi bi-tag-fill"></i> يبدأ من ${DLV.cash(from)}</span>
            <a href="/app.html#/new?service=${encodeURIComponent(s.key)}" class="stretched-link" aria-label="اطلب ${DLV.attr(s.name)}"><i class="bi bi-arrow-left fs-5"></i></a>
          </div>
        </div></div>`;
    }).join('');
    DLV.initInteractions();
  }

  function renderVehicles(data) {
    const grid = q('[data-vehicles-grid]');
    if (!grid) return;
    const vehicles = data.vehicles || [];
    grid.innerHTML = vehicles.map((v, i) => {
      const active = !!v.active;
      return `<div class="col-sm-6 col-lg-3 reveal reveal-delay-${(i % 4) + 1}">
        <div class="vehicle-card ${active ? '' : 'disabled'}">
          <img src="${DLV.vehicleImg(v.key)}" alt="${DLV.attr(v.name)}">
          <div class="flex-grow-1">
            <h5>${DLV.esc(v.name)} ${active ? '' : '<span class="badge-soft warning">قريبًا</span>'}</h5>
            <div class="cap">${DLV.esc(v.capacity || '')}</div>
            <div class="fs-13 text-muted-2 mt-1">${DLV.esc(v.description || '')}</div>
          </div>
        </div></div>`;
    }).join('');
    DLV.initInteractions();
  }

  function renderPricing(data) {
    const body = q('[data-price-body]');
    if (body) {
      body.innerHTML = (data.services || []).filter((s) => s.active).map((s) => `<tr>
        <td><div class="d-flex align-items-center gap-2"><img src="${DLV.serviceImg(s.key)}" width="34" height="34" style="border-radius:9px" alt=""> <b>${DLV.esc(s.name)}</b></div></td>
        <td>${DLV.cash(s.base_fare)}</td>
        <td>${DLV.cash(s.per_km)}</td>
        <td>${DLV.cash(s.min_fare)}</td>
      </tr>`).join('');
    }
    const pay = q('[data-pay-methods]');
    if (pay && data.payment_methods) {
      pay.innerHTML = data.payment_methods.map((m) => `<div class="pay-card">
        <div class="ico"><i class="bi bi-${DLV.payIcon(m.key)}"></i></div>
        <div><strong>${DLV.esc(m.name)}</strong><small>${DLV.esc(m.description || '')}</small></div>
      </div>`).join('');
    }
  }

  function renderBanners(data) {
    const track = q('[data-banner-track]');
    if (!track) return;
    const banners = (data.banners || []).filter((b) => b.placement === 'landing');
    if (!banners.length) {
      const wrap = q('[data-banners]');
      if (wrap) wrap.closest('.section-sm').style.display = 'none';
      return;
    }
    const lightOnes = ['banner-parcel.svg'];
    track.innerHTML = banners.map((b) => {
      const isLight = lightOnes.some((x) => String(b.image || '').includes(x));
      return `<div class="banner-slide ${isLight ? 'banner-light' : ''}">
        ${b.image ? `<img class="banner-bg" src="${DLV.attr(b.image)}" alt="">` : ''}
        <div class="banner-body">
          <span class="chip" style="background:${isLight ? 'var(--brand-light)' : 'rgba(255,255,255,.14)'};color:${isLight ? 'var(--brand)' : '#fff'}"><i class="bi bi-stars"></i> عرض خاص</span>
          <h3 class="mt-3">${DLV.esc(b.title)}</h3>
          <p>${DLV.esc(b.subtitle || '')}</p>
          ${b.link ? `<a href="${DLV.attr(b.link)}" class="btn ${isLight ? 'btn-brand' : 'btn-accent'}">${DLV.esc(b.cta || 'اعرف المزيد')} <i class="bi bi-arrow-left"></i></a>` : ''}
        </div></div>`;
    }).join('');

    const wrap = q('[data-banners]');
    if (banners.length > 1) {
      const dots = document.createElement('div');
      dots.className = 'banner-dots';
      dots.innerHTML = banners.map((_, i) => `<button data-dot="${i}" class="${i === 0 ? 'active' : ''}" aria-label="بنر ${i + 1}"></button>`).join('');
      wrap.appendChild(dots);
      const navPrev = document.createElement('button');
      navPrev.className = 'banner-nav prev';
      navPrev.innerHTML = '<i class="bi bi-chevron-right"></i>';
      const navNext = document.createElement('button');
      navNext.className = 'banner-nav next';
      navNext.innerHTML = '<i class="bi bi-chevron-left"></i>';
      wrap.append(navPrev, navNext);
      let idx = 0;
      const go = (i) => {
        idx = (i + banners.length) % banners.length;
        const slide = track.children[idx];
        if (slide) slide.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        dots.querySelectorAll('button').forEach((b, bi) => b.classList.toggle('active', bi === idx));
      };
      navPrev.onclick = () => go(idx - 1);
      navNext.onclick = () => go(idx + 1);
      dots.onclick = (e) => { const b = e.target.closest('[data-dot]'); if (b) go(Number(b.dataset.dot)); };
      let timer = setInterval(() => go(idx + 1), 6500);
      wrap.addEventListener('pointerenter', () => clearInterval(timer));
      wrap.addEventListener('pointerleave', () => (timer = setInterval(() => go(idx + 1), 6500)));
      track.addEventListener('scroll', DLV.debounce(() => {
        const w = track.clientWidth;
        const i = Math.round(track.scrollLeft / (w * -1 || 1));
        const ci = Math.abs(i);
        if (ci < banners.length) dots.querySelectorAll('button').forEach((b, bi) => b.classList.toggle('active', bi === ci));
      }, 150));
    }
  }

  function renderFaqs(faqs) {
    const box = q('[data-faqs]');
    if (!box) return;
    if (!faqs.length) {
      box.innerHTML = '<div class="empty-state"><p>لا توجد أسئلة منشورة حاليًا.</p></div>';
      return;
    }
    box.innerHTML = faqs.map((f, i) => `<div class="accordion-item">
      <h2 class="accordion-header"><button class="accordion-button ${i ? 'collapsed' : ''}" type="button" data-bs-toggle="collapse" data-bs-target="#faq${i}">
        <i class="bi bi-patch-question me-2 text-brand"></i> ${DLV.esc(f.question)}</button></h2>
      <div id="faq${i}" class="accordion-collapse collapse ${i ? '' : 'show'}" data-bs-parent="#faqAccordion">
        <div class="accordion-body">${DLV.esc(f.answer)}</div>
      </div></div>`).join('');
  }

  async function loadReviews() {
    const grid = q('[data-reviews-grid]');
    if (!grid) return;
    try {
      const data = await DLV.get('/api/reviews?limit=6');
      const reviews = data.reviews || [];
      if (!reviews.length) {
        grid.innerHTML = `<div class="col-12"><div class="empty-state"><img src="/assets/img/empty.svg" alt=""><h5>لسه مفيش تقييمات منشورة</h5><p>كن أول من يقيّم تجربته مع نينجا.</p></div></div>`;
        return;
      }
      grid.innerHTML = reviews.map((r, i) => `<div class="col-md-6 col-lg-4 reveal reveal-delay-${(i % 3) + 1}">
        <div class="review-card">
          <div class="d-flex align-items-center justify-content-between mb-2">
            <span class="quote"><i class="bi bi-quote"></i></span>
            ${DLV.stars(r.rating)}
          </div>
          <p>${DLV.esc(r.comment || 'تجربة ممتازة وسريعة، شكرًا نينجا.')}</p>
          <div class="d-flex align-items-center gap-2">
            <span class="avatar sm">${DLV.esc(DLV.initials(r.customer_name))}</span>
            <div><strong class="fs-13 d-block">${DLV.esc(r.customer_name || 'عميل')}</strong>
            <small class="text-muted-2 fs-13">${DLV.esc(DLV.timeAgo(r.created_at))}</small></div>
          </div>
        </div></div>`).join('');
      DLV.initInteractions();
    } catch (e) {
      grid.innerHTML = '';
    }
  }

  function bindPageLinks() {
    document.addEventListener('click', async (e) => {
      const link = e.target.closest('[data-page]');
      if (!link) return;
      e.preventDefault();
      try {
        const data = await DLV.get('/api/pages/' + encodeURIComponent(link.dataset.page));
        q('[data-page-title]').textContent = data.page.title;
        q('[data-page-body]').textContent = data.page.body;
        bootstrap.Modal.getOrCreateInstance(q('#pageModal')).show();
      } catch (err) {
        DLV.toast(err.message, 'error');
      }
    });
  }

  function initMaps(data) {
    const s = data.settings || {};
    const def = { lat: Number(s.map_center_lat) || 31.1643, lng: Number(s.map_center_lng) || 31.735 };
    const lm = q('#landingMap');
    if (lm) {
      landingMap = DLV.createMap(lm, { zoom: Number(s.map_zoom) || 14 });
      if (landingMap) {
        // مسار توضيحي
        const a = [def.lat + 0.004, def.lng - 0.003];
        const b = [def.lat - 0.003, def.lng + 0.004];
        L.polyline([a, [def.lat + 0.001, def.lng + 0.001], b], { color: '#0E7C66', weight: 4, dashArray: '7 7', opacity: 0.75 }).addTo(landingMap);
        L.marker(a, { icon: DLV.pinIcon('pickup') }).addTo(landingMap).bindPopup('نقطة الاستلام');
        L.marker(b, { icon: DLV.pinIcon('dropoff') }).addTo(landingMap).bindPopup('نقطة التسليم');
        const cap = L.marker([def.lat + 0.002, def.lng + 0.002], { icon: DLV.captainMarkerIcon() }).addTo(landingMap);
        cap.bindPopup('كابتن في الطريق');
        DLV.fitMap(landingMap, [a, b]);
      }
    }

    const cm = q('#captainsMap');
    if (cm) captainsMap = DLV.createMap(cm, { zoom: Number(s.map_zoom) || 13 });

    loadCaptains(def);
  }

  async function loadCaptains(def) {
    try {
      const data = await DLV.get('/api/captains');
      const captains = data.captains || [];
      const list = q('[data-captains-list]');
      const online = captains.filter((c) => c.online);
      if (list) {
        if (!online.length) {
          list.innerHTML = `<div class="empty-state py-3"><img src="/assets/img/empty.svg" alt=""><h5>الكباتن متاحين قريبًا</h5><p>كل الكباتن مشغولين حاليًا — جرّب بعد شوية.</p></div>`;
        } else {
          list.innerHTML = online.slice(0, 4).map((c) => `<div class="captain-mini">
            ${DLV.avatar({ name: c.name, avatar: c.avatar })}
            <div class="flex-grow-1 min-w-0">
              <div class="d-flex align-items-center gap-2"><strong class="fs-13">${DLV.esc(c.name)}</strong> <span class="chip success py-0"><span class="dot"></span> متاح</span></div>
              <div class="fs-13 text-muted-2">${DLV.esc(c.vehicle_model || c.vehicle_type || 'موتوسيكل')} • ${DLV.esc(c.plate_number || '—')}</div>
            </div>
            <div class="text-end"><div>${DLV.stars(c.rating_avg)}</div><small class="text-muted-2 fs-13">${Number(c.total_trips) || 0} رحلة</small></div>
          </div>`).join('');
        }
      }
      if (captainsMap) {
        const pts = [];
        online.filter((c) => c.current_lat && c.current_lng).forEach((c) => {
          const pt = [Number(c.current_lat), Number(c.current_lng)];
          pts.push(pt);
          L.marker(pt, { icon: DLV.captainMarkerIcon() }).addTo(captainsMap)
            .bindPopup(`<b>${DLV.esc(c.name)}</b><br>${DLV.esc(c.vehicle_model || 'موتوسيكل')} — ${DLV.esc(c.plate_number || '')}<br>${DLV.stars(c.rating_avg)}`);
        });
        if (pts.length) DLV.fitMap(captainsMap, pts);
        else if (captainsMap) captainsMap.setView([def.lat, def.lng], 13);
      }
    } catch (e) { /* ignore */ }
  }

  DLV.ready(boot);
})();
