'use strict';

const bcrypt = require('bcryptjs');
const { all, get, run, tx, close } = require('./db');
const { DEFAULT_SETTINGS, VEHICLES, SERVICES, FAQS, BANNERS, POPUPS, PAGES } = require('./defaults');
const { setSettings, getSettings } = require('./settings');
const { nowISO, orderCode, round2, cairoStartISO, cairoDateKey } = require('./utils');

const hash = (pwd) => bcrypt.hashSync(pwd, 10);
const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function seedSettings() {
  const existing = new Set(all('SELECT key FROM settings').map((r) => r.key));
  const obj = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (!existing.has(k)) obj[k] = v;
  }
  if (Object.keys(obj).length) setSettings(obj);
}

function seedCatalog() {
  for (const s of SERVICES) {
    run(
      `INSERT INTO services(key,name,description,icon,base_fare,per_km,per_min,min_fare,multiplier,active,sort)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(key) DO NOTHING`,
      [s.key, s.name, s.description, s.icon, s.base_fare, s.per_km, s.per_min, s.min_fare, s.multiplier, s.active, s.sort]
    );
  }
  for (const v of VEHICLES) {
    run(
      `INSERT INTO vehicles(key,name,description,icon,multiplier,capacity,active,sort)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(key) DO NOTHING`,
      [v.key, v.name, v.description, v.icon, v.multiplier, v.capacity, v.active, v.sort]
    );
  }
  if (!get('SELECT id FROM zones LIMIT 1')) {
    run(
      `INSERT INTO zones(name,center_lat,center_lng,radius_km,outside_multiplier,active) VALUES(?,?,?,?,?,1)`,
      ['برمبال القديمة والرياض', 31.1643, 31.735, 12, 1.5]
    );
  }
  if (!get('SELECT id FROM faqs LIMIT 1')) {
    FAQS.forEach((f, i) => run('INSERT INTO faqs(question,answer,sort,active) VALUES(?,?,?,1)', [f.question, f.answer, i + 1]));
  }
  if (!get('SELECT id FROM banners LIMIT 1')) {
    BANNERS.forEach((b) =>
      run(
        'INSERT INTO banners(title,subtitle,image,link,cta,placement,active,sort,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        [b.title, b.subtitle, b.image, b.link, b.cta, b.placement, b.active, b.sort, nowISO()]
      )
    );
  }
  if (!get('SELECT id FROM popups LIMIT 1')) {
    POPUPS.forEach((p) =>
      run(
        'INSERT INTO popups(title,body,image,cta_text,cta_link,audience,frequency,active,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        [p.title, p.body, p.image, p.cta_text, p.cta_link, p.audience, p.frequency, p.active, nowISO()]
      )
    );
  }
  for (const p of PAGES) {
    run(
      `INSERT INTO pages(key,title,body,active,updated_at) VALUES(?,?,?,1,?)
       ON CONFLICT(key) DO NOTHING`,
      [p.key, p.title, p.body, nowISO()]
    );
  }
}

function createUser({ role, name, phone, password, city, address, email, status = 'active' }) {
  const t = nowISO();
  const id = run(
    `INSERT INTO users(role,name,phone,email,password_hash,city,address,status,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
    [role, name, phone, email || null, hash(password), city || null, address || null, status, t, t]
  ).lastInsertRowid;
  return id;
}

function createCaptain(userId, data) {
  run(
    `INSERT INTO captains(user_id,vehicle_type,plate_number,license_number,vehicle_model,vehicle_color,online,available,verified,rating_avg,rating_count,total_trips,current_lat,current_lng,last_seen,city,bio,commission_due,created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      userId,
      data.vehicle_type || 'motorcycle',
      data.plate_number || null,
      data.license_number || null,
      data.vehicle_model || null,
      data.vehicle_color || null,
      data.online ? 1 : 0,
      data.available ? 1 : 0,
      data.verified ? 1 : 0,
      data.rating_avg || 0,
      data.rating_count || 0,
      data.total_trips || 0,
      data.current_lat || null,
      data.current_lng || null,
      nowISO(),
      data.city || 'برمبال القديمة والرياض',
      data.bio || null,
      0,
      nowISO()
    ]
  );
}

function priceFor(serviceKey, distanceKm, vehicleKey, outside = false) {
  const s = get('SELECT * FROM services WHERE key = ?', [serviceKey]);
  const v = get('SELECT * FROM vehicles WHERE key = ?', [vehicleKey]);
  const base = Number(s ? s.base_fare : 10);
  const perKm = Number(s ? s.per_km : 5);
  const minFare = Number(s ? s.min_fare : 15);
  const sMul = Number(s ? s.multiplier : 1);
  const vMul = Number(v ? v.multiplier : 1);
  const outsideMul = outside ? 1.5 : 1;
  let price = (base + perKm * distanceKm) * sMul * vMul * outsideMul;
  price = Math.max(minFare, price);
  return round2(price);
}

function insertOrder(o) {
  const createdAt = o.created_at || nowISO();
  const price = round2(o.price);
  const commissionRate = 0.15;
  const commission = round2(price * commissionRate);
  const captainNet = round2(price - commission);
  const id = run(
    `INSERT INTO orders(code,customer_id,captain_id,service_key,vehicle_key,status,from_address,from_lat,from_lng,from_phone,from_notes,to_address,to_lat,to_lng,to_phone,to_notes,distance_km,duration_min,details,package_desc,package_weight,payment_method,payment_status,payment_ref,price,commission_rate,commission,captain_net,outside_city,created_at,accepted_at,started_at,completed_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      o.code,
      o.customer_id,
      o.captain_id || null,
      o.service_key,
      o.vehicle_key,
      o.status,
      o.from_address,
      o.from_lat,
      o.from_lng,
      o.from_phone || null,
      o.from_notes || null,
      o.to_address,
      o.to_lat,
      o.to_lng,
      o.to_phone || null,
      o.to_notes || null,
      o.distance_km,
      o.duration_min,
      o.details || null,
      o.package_desc || null,
      o.package_weight || null,
      o.payment_method,
      o.payment_status || 'unpaid',
      o.payment_ref || null,
      price,
      commissionRate,
      commission,
      captainNet,
      o.outside_city ? 1 : 0,
      createdAt,
      o.accepted_at || null,
      o.started_at || null,
      o.completed_at || null
    ]
  ).lastInsertRowid;
  const events = [
    ['created', 'تم إنشاء الطلب', createdAt],
    ...(o.accepted_at ? [['accepted', 'قبل الكابتن الطلب', o.accepted_at]] : []),
    ...(o.started_at ? [['started', 'بدأت الرحلة', o.started_at]] : []),
    ...(o.completed_at ? [['completed', 'تم إتمام الطلب', o.completed_at]] : [])
  ];
  for (const e of events) {
    run('INSERT INTO order_events(order_id,type,text,actor_id,created_at) VALUES(?,?,?,?,?)', [id, e[0], e[1], o.customer_id, e[2]]);
  }
  return id;
}

function seedDemo() {
  if (get('SELECT id FROM users LIMIT 1')) return false;

  const adminId = createUser({
    role: 'admin',
    name: 'مدير المنصة',
    phone: '01000000000',
    password: 'admin123',
    city: 'المنصورة',
    email: 'admin@ninja-delivery.app'
  });

  const capUser1 = createUser({
    role: 'captain',
    name: 'محمد أحمد',
    phone: '01011111111',
    password: 'captain123',
    city: 'برمبال القديمة والرياض',
    address: 'شارع السوق، الرياض'
  });
  createCaptain(capUser1, {
    vehicle_type: 'motorcycle',
    plate_number: 'د ق 4821',
    license_number: 'DL-99321',
    vehicle_model: 'Honda CG 150',
    vehicle_color: 'أسود',
    online: 1,
    available: 1,
    verified: 1,
    rating_avg: 4.8,
    rating_count: 37,
    total_trips: 41,
    current_lat: 31.1661,
    current_lng: 31.7342,
    bio: 'كابتن محترف — 5 سنوات خبرة في الطرق الداخلية والقرى المجاورة.'
  });

  const capUser2 = createUser({
    role: 'captain',
    name: 'أحمد سامي',
    phone: '01022222222',
    password: 'captain123',
    city: 'برمبال القديمة والرياض',
    address: 'شارع الجامع، برمبال القديمة'
  });
  createCaptain(capUser2, {
    vehicle_type: 'motorcycle',
    plate_number: 'د ر 1188',
    license_number: 'DL-77120',
    vehicle_model: 'Yamaha 125',
    vehicle_color: 'أحمر',
    online: 1,
    available: 1,
    verified: 1,
    rating_avg: 4.6,
    rating_count: 19,
    total_trips: 22,
    current_lat: 31.1618,
    current_lng: 31.738,
    bio: 'متاح يوميًا من 8 صباحًا حتى منتصف الليل.'
  });

  const customer1 = createUser({
    role: 'customer',
    name: 'سارة علي',
    phone: '01033333333',
    password: 'customer123',
    city: 'برمبال القديمة والرياض',
    address: 'شارع الجامع الكبير، برمبال القديمة',
    email: 'sara@example.com'
  });
  const customer2 = createUser({
    role: 'customer',
    name: 'محمود حسن',
    phone: '01044444444',
    password: 'customer123',
    city: 'برمبال القديمة والرياض',
    address: 'بجوار محطة القطار، الرياض'
  });

  const d1 = 2.1;
  const id1 = insertOrder({
    code: orderCode(),
    customer_id: customer1,
    captain_id: capUser1,
    service_key: 'food',
    vehicle_key: 'motorcycle',
    status: 'completed',
    from_address: 'مطعم البركة — شارع السوق، الرياض',
    from_lat: 31.1672,
    from_lng: 31.7338,
    from_phone: '01033333333',
    to_address: 'شارع الجامع الكبير، برمبال القديمة',
    to_lat: 31.1602,
    to_lng: 31.7382,
    to_phone: '01033333333',
    distance_km: d1,
    duration_min: 9,
    details: 'وجبة عشاء — 2 ساندوتش + بيبسي، يرجى الاتصال قبل الوصول.',
    package_desc: 'طلب مطعم',
    payment_method: 'cash',
    payment_status: 'paid',
    price: priceFor('food', d1, 'motorcycle'),
    created_at: isoAgo(2 * DAY),
    accepted_at: isoAgo(2 * DAY - 4 * MIN),
    started_at: isoAgo(2 * DAY - 8 * MIN),
    completed_at: isoAgo(2 * DAY - 22 * MIN)
  });

  const id2 = insertOrder({
    code: orderCode(),
    customer_id: customer2,
    captain_id: capUser2,
    service_key: 'parcel',
    vehicle_key: 'motorcycle',
    status: 'completed',
    from_address: 'صيدلية العزبي — برمبال القديمة',
    from_lat: 31.1598,
    from_lng: 31.7361,
    from_phone: '01044444444',
    to_address: 'شارع الترعة، الرياض',
    to_lat: 31.1712,
    to_lng: 31.7402,
    to_phone: '01044444444',
    distance_km: 2.6,
    duration_min: 11,
    details: 'شحن مستندات داخل ظرف مغلق.',
    package_desc: 'ظرف مستندات',
    package_weight: 'أقل من 1 كجم',
    payment_method: 'vodafone',
    payment_status: 'paid',
    payment_ref: 'VFC-889231',
    price: priceFor('parcel', 2.6, 'motorcycle'),
    created_at: isoAgo(DAY + 3 * HOUR),
    accepted_at: isoAgo(DAY + 3 * HOUR - 3 * MIN),
    started_at: isoAgo(DAY + 3 * HOUR - 6 * MIN),
    completed_at: isoAgo(DAY + 3 * HOUR - 25 * MIN)
  });

  const d3 = 4.2;
  const id3 = insertOrder({
    code: orderCode(),
    customer_id: customer1,
    captain_id: capUser1,
    service_key: 'people',
    vehicle_key: 'motorcycle',
    status: 'completed',
    from_address: 'شارع الجامع الكبير، برمبال القديمة',
    from_lat: 31.1602,
    from_lng: 31.7382,
    from_phone: '01033333333',
    to_address: 'مدرسة الرياض الإعدادية',
    to_lat: 31.1689,
    to_lng: 31.7325,
    to_phone: '01033333333',
    distance_km: d3,
    duration_min: 13,
    details: 'توصيل شخصين — راكب واحد فقط.',
    payment_method: 'cash',
    payment_status: 'paid',
    price: priceFor('people', d3, 'motorcycle'),
    created_at: isoAgo(4 * HOUR),
    accepted_at: isoAgo(4 * HOUR - 2 * MIN),
    started_at: isoAgo(4 * HOUR - 4 * MIN),
    completed_at: isoAgo(4 * HOUR - 20 * MIN)
  });

  const d4 = 3.1;
  const id4 = insertOrder({
    code: orderCode(),
    customer_id: customer2,
    captain_id: capUser1,
    service_key: 'food',
    vehicle_key: 'motorcycle',
    status: 'in_progress',
    from_address: 'سوبر ماركت الأمانة — الرياض',
    from_lat: 31.1655,
    from_lng: 31.7308,
    from_phone: '01044444444',
    to_address: 'بجوار محطة القطار، الرياض',
    to_lat: 31.1626,
    to_lng: 31.7372,
    to_phone: '01044444444',
    distance_km: d4,
    duration_min: 10,
    details: 'طلبات بقالة: 3 أكياس — ممنوع الكسر.',
    package_desc: 'طلبات بقالة',
    package_weight: 'حوالي 5 كجم',
    payment_method: 'cash',
    payment_status: 'unpaid',
    price: priceFor('food', d4, 'motorcycle'),
    created_at: isoAgo(45 * MIN),
    accepted_at: isoAgo(38 * MIN),
    started_at: isoAgo(22 * MIN)
  });

  insertOrder({
    code: orderCode(),
    customer_id: customer1,
    service_key: 'parcel',
    vehicle_key: 'motorcycle',
    status: 'pending',
    from_address: 'شارع الجامع الكبير، برمبال القديمة',
    from_lat: 31.1602,
    from_lng: 31.7382,
    from_phone: '01033333333',
    to_address: 'مركز شباب الرياض',
    to_lat: 31.1699,
    to_lng: 31.7311,
    to_phone: '01033333333',
    distance_km: 2.2,
    duration_min: 9,
    details: 'شحن شنطة ملابس خفيفة — يفضل التغليف.',
    package_desc: 'شنطة ملابس',
    package_weight: 'حوالي 3 كجم',
    payment_method: 'instapay',
    payment_status: 'unpaid',
    price: priceFor('parcel', 2.2, 'motorcycle'),
    created_at: isoAgo(8 * MIN)
  });

  // طلبات إضافية للتقارير
  const days = [4, 6, 9, 14, 21, 27];
  days.forEach((d, i) => {
    const dist = 2 + i * 0.9;
    const completed = isoAgo(d * DAY + 2 * HOUR);
    insertOrder({
      code: orderCode(),
      customer_id: i % 2 === 0 ? customer2 : customer1,
      captain_id: i % 2 === 0 ? capUser1 : capUser2,
      service_key: i % 3 === 0 ? 'parcel' : i % 2 === 0 ? 'food' : 'people',
      vehicle_key: 'motorcycle',
      status: 'completed',
      from_address: i % 2 === 0 ? 'الرياض — شارع السوق' : 'برمبال القديمة — شارع الجامع',
      from_lat: 31.166,
      from_lng: 31.733,
      to_address: 'وجهة داخل نطاق الخدمة',
      to_lat: 31.171,
      to_lng: 31.741,
      distance_km: dist,
      duration_min: Math.round(dist * 3),
      payment_method: i % 3 === 0 ? 'cash' : 'bank',
      payment_status: 'paid',
      price: priceFor(i % 3 === 0 ? 'parcel' : i % 2 === 0 ? 'food' : 'people', dist, 'motorcycle'),
      created_at: completed,
      accepted_at: completed,
      started_at: completed,
      completed_at: completed
    });
  });

  // تقييمات
  run('INSERT INTO reviews(order_id,customer_id,captain_id,rating,comment,status,created_at) VALUES(?,?,?,?,?,?,?)', [
    id1,
    customer1,
    capUser1,
    5,
    'كابتن سريع ومحترم، وصل قبل الميعاد. شكرًا!',
    'published',
    isoAgo(2 * DAY - 30 * MIN)
  ]);
  run('INSERT INTO reviews(order_id,customer_id,captain_id,rating,comment,status,created_at) VALUES(?,?,?,?,?,?,?)', [
    id3,
    customer1,
    capUser1,
    4,
    'رحلة مريحة والسعر مناسب.',
    'published',
    isoAgo(3 * HOUR)
  ]);
  run('INSERT INTO reviews(order_id,customer_id,captain_id,rating,comment,status,created_at) VALUES(?,?,?,?,?,?,?)', [
    id2,
    customer2,
    capUser2,
    5,
    'التوصيل سريع والتغليف ممتاز.',
    'published',
    isoAgo(DAY)
  ]);

  // إشعارات
  const notifyRows = [
    [customer1, 'أهلًا بيك في نينجا 👋', 'استمتع بأول رحلة توصيل مع كباتننا المعتمدين.', 'success'],
    [capUser1, 'طلب جديد في منطقتك', 'يوجد طلب توصيل متاح الآن — افتح لوحة الكابتن.', 'info'],
    [adminId, 'مرحبًا بك في لوحة التحكم', 'تقدر تتابع الطلبات، الكباتن، والأرباح من مكان واحد.', 'info']
  ];
  for (const n of notifyRows) {
    run('INSERT INTO notifications(user_id,title,body,type,created_at) VALUES(?,?,?,?,?)', [n[0], n[1], n[2], n[3], nowISO()]);
  }

  run('INSERT INTO contact_messages(name,phone,email,subject,body,status,created_at) VALUES(?,?,?,?,?,?,?)', [
    'أم كريم',
    '01055555555',
    'omkarim@example.com',
    'استفسار عن التوصيل للمطرية',
    'هل الخدمة متاحة للتوصيل من الرياض إلى المطرية؟ وكم التكلفة تقريبًا؟',
    'new',
    isoAgo(5 * HOUR)
  ]);

  run('INSERT INTO audit_logs(user_id,action,entity,entity_id,meta,ip,created_at) VALUES(?,?,?,?,?,?,?)', [
    adminId,
    'seed',
    'system',
    'initial',
    JSON.stringify({ note: 'تهيئة أولية للبيانات التجريبية' }),
    '127.0.0.1',
    nowISO()
  ]);

  // تحديث إحصائيات الكباتن من الطلبات المكتملة
  for (const cap of all('SELECT * FROM captains')) {
    const stats = get(
      `SELECT COUNT(*) trips, COALESCE(SUM(captain_net),0) net, COALESCE(SUM(commission),0) commission
       FROM orders WHERE captain_id = ? AND status = 'completed'`,
      [cap.user_id]
    );
    run('UPDATE captains SET total_trips = ?, commission_due = ? WHERE id = ?', [
      Number(stats.trips) + (cap.total_trips || 0),
      round2(Number(stats.commission)),
      cap.id
    ]);
  }

  return true;
}

function seedAll({ reset = false } = {}) {
  if (reset) {
    tx(() => {
      const tables = [
        'settlement_orders',
        'settlements',
        'order_events',
        'messages',
        'reviews',
        'notifications',
        'orders',
        'sessions',
        'audit_logs',
        'contact_messages',
        'captains',
        'users',
        'banners',
        'popups',
        'faqs',
        'pages',
        'services',
        'vehicles',
        'zones',
        'settings'
      ];
      for (const t of tables) run(`DELETE FROM ${t}`);
      run("DELETE FROM sqlite_sequence WHERE name IN ('users','captains','orders','messages','reviews','notifications','banners','popups','faqs','pages','services','vehicles','zones','settlements','contact_messages','audit_logs','order_events')");
    });
  }
  seedSettings();
  seedCatalog();
  const created = seedDemo();
  return { created };
}

if (require.main === module) {
  const reset = process.argv.includes('--reset');
  const out = seedAll({ reset });
  console.log(reset ? '✅ تم إعادة تهيئة قاعدة البيانات والبيانات التجريبية' : out.created ? '✅ تم إنشاء البيانات التجريبية' : 'ℹ️ قاعدة البيانات موجودة بالفعل — لم يتم تغيير شيء');
  close();
}

module.exports = { seedAll };
