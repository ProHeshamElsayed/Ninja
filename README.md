# نينجا — NINJA Delivery 🥷🏍️

تطبيق توصيل كامل لخدمة **برمبال القديمة والرياض** — ويب + موبايل (PWA)، بواجهات عربية RTL، وضع ليلي، تتبع لحظي على الخريطة، ودفع كاش أو تحويل. يشمل:

- **موقع تعريفي** (Landing) بالخدمات والأسعار وآراء العملاء والأسئلة الشائعة والتواصل.
- **تطبيق العميل**: طلب توصيل، تسعير فوري، كباتن متاحين، تتبع الطلب، شات، تقييم، إشعارات، ملف شخصي.
- **تطبيق الكابتن**: تشغيل/إيقاف الاستقبال، قبول/اعتذار، تدرج حالة الرحلة، شات، محفظة أرباح صافي، تسويات، تقييمات، ورفع مستندات التوثيق.
- **أمان التسليم**: كود تسليم من 4 أرقام يُنشأ لكل طلب جديد ولا يمكن للكابتن إنهاء الرحلة بدونه.
- **مركز الإرشادات**: دليل تفاعلي للعميل والكابتن، قوائم مهام، بروتوكول الرحلة ونصائح الأمان على `/guide.html`.
- **لوحة تحكم إدارية**: طلبات، كباتن، عملاء، خدمات وأسعار، تسويات مالية، تقارير، تقييمات، رسائل، إشعارات، بنرات وبوب أب، FAQ، صفحات، مظهر وألوان، طرق دفع، آية قرآنية، إعدادات، أمان وسجل، نسخ احتياطي، فرض التحديث.

---

## 1) التقنيات

| الطبقة | التقنية |
| --- | --- |
| الواجهة | HTML5 / CSS3 / JavaScript / jQuery / Bootstrap 5 RTL / Bootstrap Icons |
| الخرائط | Leaflet + بلاطات OpenStreetMap أو Google (بدون مفتاح) |
| الخادم | Node.js + Express |
| اللحظي | Socket.IO |
| قاعدة البيانات | SQLite المدمجة (`node:sqlite` — `DatabaseSync`) |
| الجلسات | Token + Cookie HttpOnly + bcryptjs |
| PWA | `manifest.webmanifest` + Service Worker + Offline shell |
| الخطوط | Cairo محليًا (بدون CDN) |

> **مهم:** التطبيق يستخدم `require('node:sqlite')` المدمج، لذا يحتاج **Node.js 22.5 أو أحدث**. تم التطوير والاختبار على Node **26.15**.

---

## 2) التشغيل السريع

```bash
# 1. تثبيت الحزم
npm install

# 2. تشغيل الخادم
npm start
```

ثم افتح:

| الواجهة | الرابط |
| --- | --- |
| الموقع التعريفي | http://localhost:3000/ |
| تطبيق العميل | http://localhost:3000/app.html |
| تطبيق الكابتن | http://localhost:3000/captain.html |
| لوحة التحكم | http://localhost:3000/admin.html |
| دخول / تسجيل | http://localhost:3000/login.html / `register.html` |

للتطوير مع إعادة التشغيل التلقائي:

```bash
npm run dev
```

### تغيير المنفذ

```bash
# Windows (PowerShell)
$env:PORT=8080; npm start

# Linux / macOS
PORT=8080 npm start
```

فحص حالة الخدمة للمراقبة والاستضافة:

```text
GET /health
```

### حسابات تجريبية

| الدور | الهاتف | كلمة المرور |
| --- | --- | --- |
| مدير | `01000000000` | `admin123` |
| كابتن | `01011111111` | `captain123` |
| عميل | `01033333333` | `customer123` |
| عميل إضافي | `01044444444` | `customer123` |

> الظهور في شاشة الخادم يوضح الحسابات الموجودة فعلًا في قاعدة البيانات.

### إعادة تهيئة البيانات التجريبية

```bash
npm run seed          # تعبئة الناقص فقط
npm run seed:reset    # حذف كل البيانات وإعادة الزرع (تحذير: يمسح الطلبات والمستخدمين)
```

---

## 3) هيكل المشروع

```
Delevaryyy/
├── server.js                 # Express + Socket.IO + static + error handling
├── package.json
├── scripts/
│   └── e2e-admin.js          # اختبار شامل لواجهات الإدارة (npm run test:e2e)
├── src/
│   ├── db.js                 # فتح SQLite + المخطط + migrations خفيفة
│   ├── defaults.js           # الإعدادات الافتراضية والخدمات والمركبات والمناطق
│   ├── seed.js               # زرع حسابات وبيانات تجريبية
│   ├── settings.js           # قراءة/كتابة الإعدادات + public settings
│   ├── utils.js              # أدوات + ApiError + asyncHandler + paging
│   ├── auth.js               # جلسات، bcrypt، middleware
│   ├── pricing.js            # حساب المسافة والسعر ونطاق الخدمة
│   ├── orderQuery.js         # استعلامات الطلبات المشتركة
│   ├── serializers.js        # orderView / captainView / reviewView (إخفاء الحساس)
│   ├── events.js             # سجل أحداث الطلب
│   ├── notify.js             # إشعارات + Socket.IO
│   ├── realtime.js           # تهيئة Socket.IO + المصادقة
│   └── routes/
│       ├── auth.js           # register / login / logout / me / password
│       ├── public.js         # meta / services / faqs / pages / captains / contact / pay
│       ├── customer.js       # طلبات العميل + الإلغاء + التقييم
│       ├── captain.js        # طلبات الكابتن + الحالة + الموقع + المحفظة + التسويات
│       ├── chat.js           # رسائل الطلب
│       └── admin.js          # كل واجهات لوحة التحكم
├── data/
│   ├── delevary.db           # قاعدة البيانات (WAL)
│   ├── uploads/              # الصور والمرفوعات
│   └── backups/              # النسخ الاحتياطية .db
└── public/
    ├── index.html            # الموقع التعريفي
    ├── login.html / register.html
    ├── app.html              # تطبيق العميل (SPA hash routing)
    ├── captain.html          # تطبيق الكابتن (SPA)
    ├── admin.html            # هيكل لوحة التحكم
    ├── guide.html            # الإرشادات والأمان للعميل والكابتن
    ├── 404.html
    ├── manifest.webmanifest
    ├── sw.js
    └── assets/
        ├── css/app.css       # نظام التصميم الكامل + dark mode
        ├── js/core.js        # DLV: API/Theme/Dialogs/Map/Charts/Socket/PWA
        ├── js/landing.js
        ├── js/auth.js
        ├── js/app.js
        ├── js/captain.js
        ├── js/admin.js
        ├── fonts/            # Cairo woff2
        └── img/              # SVG/PNG: شعار، بنرات، أيقونات PWA
```

---

## 4) المصادقة والأمان

- تسجيل الدخول يُرجع **token** ويضبط **Cookie HttpOnly**؛ الـ API يقبل `X-Auth-Token` أو الكوكي.
- كلمات المرور مشفّرة بـ **bcryptjs**.
- `DLV.guard('admin' | 'captain' | 'customer')` يحمي كل واجهة عند التحميل.
- حد لمعدل المحاولات (rate limit) على تسجيل الدخول/التسجيل/التواصل.
- رؤوس أمان: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`، وHSTS عند `COOKIE_SECURE=1`.
- **العمولة و`commission_rate` لا تُرسل للعميل ولا للكابتن** — تظهر فقط في لوحة التحكم.
- كل عمليات الإدارة تُسجَّل في `audit_logs` وتظهر تحت «الأمان والسجل».

---

## 5) التسعير والعمولة والتسويات

### التسعير

- لكل خدمة: `base_fare`, `per_km`, `per_min`, `min_fare`, `multiplier`.
- لكل مركبة معامل سعر مستقل.
- **المناطق**: مركز + نصف قطر + `outside_multiplier` للسعر خارج النطاق.
- إعدادات عامة من لوحة التحكم: نسبة العمولة، معامل خارج النطاق، نطاق الخدمة.

### العمولة

- `commission_rate` افتراضيًا **15%** وقابل للتعديل (0–90%).
- يحسب الخادم `commission` و`captain_net` لكل طلب مكتمل.

### التسويات المالية (اتجاهان)

| الاتجاه | المعنى | المبلغ |
| --- | --- | --- |
| `collect` | الكابتن حصّل كاش، والمنصة تستحق عمولتها | `commission` |
| `payout` | العميل دفع تحويلًا، والمنصة تدين للكابتن بصافي ربحه | `net` |

- «معاينة» تحسب الطلبات غير المسوّاة في فترة محددة قبل الإنشاء.
- جدول `settlement_orders` يمنع تسوية الطلب مرتين؛ إلغاء التسوية يحرر طلباتها.
- تسجيل الحالة: `pending → paid` أو `cancelled`.

---

## 6) دورة حياة الطلب

```
pending → accepted → arrived → in_progress → completed
        ↘ cancelled
```

- **العميل** ينشئ الطلب ويحدد النقطتين على الخريطة (أو بالبحث/الموقع الحالي).
- **الكابتن** يرى الطلبات القريبة، يقبل/يعتذر، ثم يحدّث الحالة ويشارك موقعه اللحظي.
- **الإدارة** تستطيع تعديل الطلب، تعيين كابتن، تغيير الحالة، تأكيد الدفع، وإضافة ملاحظات.
- الشات مرتبط بالطلب بين العميل والكابتن، والإدارة تستطيع الاطلاع فقط.

---

## 7) لوحة التحكم — الأقسام

| القسم | أهم الوظائف |
| --- | --- |
| نظرة عامة | KPIs اليوم/الشهر، أحدث الطلبات، أفضل الكباتن، رسم الإيرادات، طرق الدفع |
| الطلبات | فلاتر وبحث، تفاصيل + خريطة + شات + سجل، تعديل/تعيين/حالة/دفع/إلغاء |
| الكباتن | قائمة وتفاصيل، محاسبة، تعليق/تفعيل، تعديل بيانات ومركبة |
| العملاء | قائمة وتفاصيل، طلبات وإنفاق، تعديل/تعليق |
| الخدمات والأسعار | خدمات، مركبات، مناطق، نسبة العمولة ومعامل خارج النطاق |
| التسويات المالية | معاينة وإنشاء وتأكيد وإلغاء تحصيل العمولة وصرف المستحقات |
| التقارير | فترات جاهزة/مخصصة، إيرادات وعمولات، حسب الخدمة/الكابتن/طريقة الدفع، تصدير CSV |
| التقييمات | عرض/نشر/إخفاء تقييمات العملاء |
| الرسائل | رسائل نموذج التواصل + محادثات الطلبات (اطلاع فقط) |
| الإشعارات | إرسال للكل/العملاء/الكباتن/مستخدم محدد + سجل الإرسال |
| البنرات / البوب أب | صور وروابط وموضع (موقع/تطبيق)، جمهور وتكرار وفترة |
| الأسئلة الشائعة / الصفحات | إدارة FAQ وصفحات النبذة والشروط والخصوصية |
| المظهر والألوان | اسم الموقع، الشعار النصي، الألوان، الاستدارة، الوضع الليلي + معاينة حية |
| طرق الدفع | فودافون كاش، إنستاباي، بنك، كاش، ملاحظة الدفع |
| الآية القرآنية | النص والمرجع والتكرار والمدة + معاينة |
| إعدادات الموقع | التواصل، الخريطة والنطاق، الصيانة، صوت الإشعارات |
| الأمان والسجل | جلسات نشطة، حسابات موقوفة، سجل عمليات قابل للفلترة |
| النسخ الاحتياطي | نسخة `.db` أو JSON، تنزيل، استعادة بتأكيد `RESTORE` |
| فرض التحديث | إصدار جديد + فرض التحديث + روابط المتاجر + إشعار الجميع |

> إعدادات حساسة أو إدارية فقط: `commission_rate`, `outside_multiplier`, `notification_sound`, `google_maps_key`.

---

## 8) الـ API (مختصر)

كل الاستجابات JSON بالشكل `{ ok: true, ... }` أو `{ ok: false, error }`.

### عام

```
GET  /api/meta                 # إعدادات عامة + خدمات + FAQ + بنرات + بوب أب + صفحات
GET  /api/services             # الخدمات والمركبات
GET  /api/faqs
GET  /api/pages/:key
GET  /api/captains             # كباتن متاحون (بيانات عامة)
GET  /api/version              # إصدار التطبيق + فرض التحديث
POST /api/contact              # نموذج تواصل
POST /api/payments/report      # إبلاغ عن تحويل/دفع
```

### مصادقة

```
POST /api/auth/register
POST /api/auth/login
POST /api/auth/logout
GET  /api/auth/me
POST /api/auth/password
```

### العميل (`/api/customer`)

```
GET  /orders
POST /orders
GET  /orders/:id
POST /orders/:id/cancel
POST /orders/:id/review
GET  /notifications
POST /notifications/read
PATCH /profile
```

### الكابتن (`/api/captain`)

```
GET  /dashboard
POST /online
GET  /requests
GET  /orders
GET  /orders/:id
POST /orders/:id/accept
POST /orders/:id/decline
POST /orders/:id/status
POST /orders/:id/location
GET  /earnings
GET  /settlements
GET  /reviews
GET  /notifications
```

### الإدارة (`/api/admin`)

```
GET/PATCH /settings
GET  /dashboard
GET/POST/PATCH /orders[/:id]
GET/PATCH /captains[/:id]
GET/PATCH /customers[/:id]
GET/POST/PATCH/DELETE /services|vehicles|zones[/:id]
GET  /settlements
GET  /settlements/preview
POST/PATCH /settlements[/:id]
GET  /reports
GET/PATCH /reviews[/:id]
GET/PATCH /contact-messages[/:id]
GET  /chats
GET  /notifications
POST /notifications/send
GET/POST/PATCH/DELETE /banners|popups|faqs[/:id]
GET/PATCH /pages[/:key]
GET  /logs
GET  /security/overview
GET  /backup/info
POST /backup/db
GET  /backup/json
GET  /backup/file/:name
POST /backup/restore
POST /force-update
POST /upload
```

### الشات (`/api/chat`)

```
GET  /:orderId/messages
POST /:orderId/messages
```

### Socket.IO

أحداث مهمة: `order:new`, `order:updated`, `captain:location`, `notification`, `captains:changed`, `force:update`.

---

## 9) PWA وتغليف الموبايل

- الموقع يسجّل `sw.js` تلقائيًا عند التشغيل عبر HTTP/HTTPS.
- استراتيجية التخزين: صفحات = Network First، أصول = Stale While Revalidate، خطوط = Cache First.
- `/api`, `/socket.io`, `/uploads` لا تُخزَّن في الكاش.
- التثبيت: من Chrome/Edge → «تثبيت التطبيق»، أو Safari → «إضافة إلى الشاشة الرئيسية».
- `manifest.webmanifest` يحتوي أيقونات 192/512 واختصارات «طلب جديد / الكابتن / الإدارة».

### تغليف Capacitor (اختياري)

```bash
npm i -D @capacitor/cli @capacitor/core
npx cap init "نينجا" com.ninja.delivery --web-dir=public
npx cap add android
npx cap add ios
npx cap sync
npx cap open android
```

غيّر `start_url` إن احتجت مسارًا مختلفًا، وتأكد من استخدام HTTPS وخادم API حقيقي في الإنتاج (بدل `localhost`).

---

## 10) النسخ الاحتياطي والاستعادة

| النوع | الاستخدام |
| --- | --- |
| `.db` | نسخة كاملة من SQLite (تُنشأ بـ `VACUUM INTO`) — الأفضل للنقل/الاستعادة الكاملة |
| JSON | تصدير الجداول كبيانات — مناسب للترحيل بين إصدارات/أجهزة |

- الاستعادة تتطلب كتابة `RESTORE` يدويًا، وتستبدل البيانات الحالية.
- يُنصح بأخذ نسخة `.db` قبل أي ترقية أو استعادة.
- مجلد النسخ: `data/backups` (يُعرض في اللوحة مع الحجم والتاريخ).

---

## 11) الاختبارات والتحقق

```bash
# فحص صياغة كل ملفات JS
node --check public/assets/js/admin.js
node --check public/assets/js/app.js
node --check public/assets/js/captain.js
node --check public/assets/js/core.js

# اختبار E2E لواجهات الإدارة (يتطلب تشغيل الخادم)
npm run test:e2e
```

تم التحقق أثناء التطوير من:
- تحميل كل صفحات الإدارة (21 قسمًا) بدون أخطاء JS.
- تحميل كل مسارات العميل والكابتن (بما فيها تفاصيل طلب وخريطة).
- فتح دراور الطلب/الكابتن/العميل، مودال التسوية والمعاينة، إشعارات مستخدم محدد.
- عمل Manifest وService Worker والكاش.

---

## 12) استكشاف الأخطاء

| المشكلة | الحل |
| --- | --- |
| `EADDRINUSE` | المنفذ مستخدم: غيّر `PORT` أو أوقف العملية القديمة (`Get-Process node | Stop-Process`). |
| `disk I/O error` عند SQLite | أوقف الخادم، احتفظ بنسخة من `data/delevary.db*`, ثم أعد التشغيل. الملفات `-wal/-shm` يجب أن تكون قابلة للكتابة. |
| `require('node:sqlite')` غير موجود | استخدم Node 22.5+ (يفضل 24/26) وتأكد من `node -v`. |
| الخريطة لا تظهر | تحتاج إنترنت لبلاطات Leaflet/OSM/Google. جرّب تغيير مزوّد الخرائط من الإعدادات. |
| الصفحة تطلب تسجيل الدخول دائمًا | امسح `dlv_token` من LocalStorage، وتأكد من الكوكي إن كنت خلف بروكسي. |
| تغييرات الواجهة لا تظهر | امسح كاش Service Worker أو أعد التحميل بـ `Ctrl+F5`. رقم كاش `sw.js` في `VERSION`. |

---

## 13) الإنتاج

1. شغّل خلف HTTPS (Nginx / Caddy) واضبط:
   ```bash
   COOKIE_SECURE=1
   PORT=3000
   ```
2. لا تفتح ملفات `data/` أو `src/` للعامة — `public/` فقط هي المجلد الثابت.
3. جدولة نسخ احتياطي يومي من `data/backups` أو عبر اللوحة.
4. حدّث `latest_app_version` وفعّل «فرض التحديث» بعد رفع الواجهة الجديدة.
5. راقب «الأمان والسجل» وحسابات الكباتن الموقوفة بانتظام.

---

## 14) ملاحظات تصميمية

- نظام ألوان موحّد: أساسي `#0E7C66`، مميز `#F5A524`، مع متغيرات CSS قابلة للتغيير من اللوحة.
- كل الواجهات RTL ومتجاوبة (موبايل/تابلت/ديسكتوب) مع Bottom Nav للعميل والكابتن.
- الآية القرآنية تظهر عند الدخول حسب التكرار (جلسة/جهاز) وقابلة للتعطيل.
- زر الإشعارات، صوت التنبيه للكباتن، والوضع الليلي كلها قابلة للتحكم.
- لا توجد محفظة داخلية: الدفع الخارجي (فودافون/إنستاباي/بنك/كاش) والتأكيد إداري/يدوي.

---

صُنع بعناية لخدمة **برمبال القديمة والرياض** 🚀  
لأي تعديل: ابدأ من `public/assets/css/app.css` للهوية، و`src/routes/admin.js` للوظائف الإدارية.
