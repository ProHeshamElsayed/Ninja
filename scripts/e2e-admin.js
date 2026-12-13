'use strict';
const BASE = 'http://localhost:3000';

async function main() {
  const login = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: '01000000000', password: 'admin123' })
  }).then((r) => r.json());
  if (!login.token) throw new Error('login failed');
  const H = { 'Content-Type': 'application/json', 'X-Auth-Token': login.token };
  const api = async (path, method = 'GET', body) => {
    const res = await fetch(BASE + path, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(method + ' ' + path + ' -> ' + res.status + ' ' + (data.error || ''));
    return data;
  };
  const out = {};

  // Branding/settings roundtrip
  const s = await api('/api/admin/settings');
  out.settings = await api('/api/admin/settings', 'PATCH', {
    site_name: s.settings.site_name,
    tagline: s.settings.tagline,
    commission_rate: s.settings.commission_rate,
    outside_multiplier: s.settings.outside_multiplier,
    quran_enabled: s.settings.quran_enabled
  });

  // Banner lifecycle
  const createdBanner = await api('/api/admin/banners', 'POST', {
    title: 'بنر اختبار مؤقت', subtitle: 'اختبار', placement: 'app', active: false, sort: 99, cta: 'تجربة'
  });
  const banner = createdBanner.banners[createdBanner.banners.length - 1];
  out.bannerCreated = banner && banner.title;
  await api('/api/admin/banners/' + banner.id, 'PATCH', { title: 'بنر اختبار معدل', active: true });
  await api('/api/admin/banners/' + banner.id, 'DELETE');
  out.bannerDeleted = true;

  // Popup lifecycle
  const createdPopup = await api('/api/admin/popups', 'POST', {
    title: 'نافذة اختبار', body: 'اختبار', audience: 'all', frequency: 'once_day', active: false
  });
  const popup = createdPopup.popups[createdPopup.popups.length - 1];
  out.popupCreated = popup && popup.title;
  await api('/api/admin/popups/' + popup.id, 'PATCH', { title: 'نافذة اختبار معدلة', active: true });
  await api('/api/admin/popups/' + popup.id, 'DELETE');
  out.popupDeleted = true;

  // FAQ lifecycle
  const createdFaq = await api('/api/admin/faqs', 'POST', { question: 'سؤال اختبار؟', answer: 'إجابة اختبار', sort: 99, active: true });
  const faq = createdFaq.faqs[createdFaq.faqs.length - 1];
  out.faqCreated = faq && faq.question;
  await api('/api/admin/faqs/' + faq.id, 'PATCH', { question: 'سؤال اختبار معدل؟' });
  await api('/api/admin/faqs/' + faq.id, 'DELETE');
  out.faqDeleted = true;

  // Page edit (same body)
  const pages = await api('/api/admin/pages');
  const about = pages.pages.find((p) => p.key === 'about');
  await api('/api/admin/pages/about', 'PATCH', { title: about.title, body: about.body, active: about.active });
  out.pageUpdated = true;

  // Settlement create -> cancel
  const today = new Date();
  const fmt = (d) => d.toISOString().slice(0, 10);
  const from = new Date(today.getTime() - 9 * 86400000);
  const preview = await api(`/api/admin/settlements/preview?captain_id=2&from=${fmt(from)}&to=${fmt(today)}`);
  out.preview = { collect: preview.collect.commission, payout: preview.payout.net };
  const direction = preview.collect.count ? 'collect' : 'payout';
  const created = await api('/api/admin/settlements', 'POST', {
    captain_id: 2, direction, from: fmt(from), to: fmt(today), method: 'cash', note: 'اختبار تلقائي'
  });
  out.settlementCreated = created.id;
  await api('/api/admin/settlements/' + created.id, 'PATCH', { status: 'cancelled' });
  out.settlementCancelled = true;

  // Notification send
  out.notification = await api('/api/admin/notifications/send', 'POST', {
    title: 'اختبار إشعار', body: 'نص عربي سليم', audience: 'customers', type: 'info'
  });

  // Backup create + info
  const backup = await api('/api/admin/backup/db', 'POST', {});
  out.backup = backup.name;
  const info = await api('/api/admin/backup/info');
  out.backupCount = info.backups.length;

  // Force update settings without changing version
  out.update = await api('/api/admin/force-update', 'POST', {
    version: s.settings.latest_app_version || '1.0.0',
    force: false,
    notes: s.settings.update_notes,
    android_url: s.settings.android_url,
    ios_url: s.settings.ios_url
  });

  // Public endpoint and page fetch
  const meta = await fetch(BASE + '/api/meta').then((r) => r.json());
  out.meta = { name: meta.settings.site_name, pages: meta.pages.length, faqs: meta.faqs.length, banners: meta.banners.length };
  const aboutPage = await fetch(BASE + '/api/pages/about').then((r) => r.json());
  out.pageFetch = aboutPage.page.title;

  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error('TEST FAILED:', err.message);
  process.exit(1);
});
