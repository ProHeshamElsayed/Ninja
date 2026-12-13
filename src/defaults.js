'use strict';

/**
 * كل إعدادات الموقع القابلة للتحكم من لوحة التحكم.
 * القيم نصية دائمًا (تُخزَّن في جدول settings) لتسهيل التعديل.
 */
const DEFAULT_SETTINGS = {
  site_name: 'نينجا',
  site_name_en: 'NINJA',
  tagline: 'توصيل سريع وآمن — برمبال القديمة والرياض',
  logo_emoji: '🥷',
  primary_color: '#0E7C66',
  accent_color: '#F5A524',
  dark_default: '0',
  radius: '18',
  font_family: 'Cairo',
  currency: 'ج.م',
  default_city: 'برمبال القديمة والرياض',
  commission_rate: '0.15',
  outside_multiplier: '1.5',

  about_title: 'نبذة عن نينجا',
  about_text:
    'نينجا هو تطبيق توصيل ذكي يخدم أهالي برمبال القديمة والرياض. بنوصّل الأفراد، الطلبات من المطاعم والصيدليات والأسواق، والشحنات الصغيرة — بسرعة وأمان، وبأسعار واضحة من غير مفاجآت. فريق الكباتن عندنا متاح 24 ساعة طوال أيام الأسبوع، وكل رحلة بتتم متابعتها لحظة بلحظة على الخريطة.',
  services_title: 'خدماتنا',
  services_text:
    'توصيل أفراد • توصيل طلبات خاصة (مطاعم، صيدليات، أسواق) • شحن أغراض وشحنات صغيرة. اختار الخدمة، حدّد من فين لفين، وسيب الباقي علينا.',

  support_phone: '01000000000',
  whatsapp: '201000000000',
  email: 'support@ninja-delivery.app',
  address: 'برمبال القديمة — الرياض، الدقهلية',
  working_hours: '24 ساعة طوال أيام الأسبوع',
  social_facebook: 'https://facebook.com',
  social_instagram: 'https://instagram.com',
  social_tiktok: 'https://tiktok.com',

  map_center_lat: '31.1643',
  map_center_lng: '31.7350',
  map_zoom: '14',
  maps_provider: 'auto',
  google_maps_key: '',
  service_radius_km: '12',

  quran_enabled: '1',
  quran_text:
    'سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَٰذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ',
  quran_ref: 'سورة الزخرف — الآيتان 13–14',
  quran_duration: '12',
  quran_frequency: 'always',

  vodafone_number: '01000000000',
  instapay_handle: 'ninja@instapay',
  bank_name: 'البنك الأهلي المصري',
  bank_account: '1234567890123456',
  bank_owner: 'نينجا لتوصيل الطلبات',
  cash_enabled: '1',
  payment_note: 'بعد إتمام التحويل أضف رقم العملية أو صورة الإيصال داخل الطلب ليتم تأكيد الدفع.',

  min_app_version: '1.0.0',
  latest_app_version: '1.0.0',
  force_update: '0',
  update_notes: 'تحسينات في الأداء والسرعة وإصلاح بعض الملاحظات.',
  android_url: '',
  ios_url: '',

  maintenance_mode: '0',
  maintenance_text: 'التطبيق تحت الصيانة حاليًا، هنرجع لك بأسرع وقت. شكرًا لصبركم.',
  notification_sound: '1',
  brand_phone_visible: '1'
};

/** إعدادات لا تُرسل للواجهة العامة (سرية أو إدارية فقط) */
const ADMIN_ONLY_SETTINGS = ['commission_rate', 'outside_multiplier', 'notification_sound'];

/** إعدادات حساسة تظهر في لوحة التحكم فقط ولا تظهر في meta العام */
const SECRET_SETTINGS = ['google_maps_key'];

const VEHICLES = [
  { key: 'motorcycle', name: 'موتوسيكل', description: 'الأسرع والأفضل للشوارع الضيقة والطلبات الصغيرة', icon: 'scooter', multiplier: 1, capacity: 'حتى 15 كجم', active: 1, sort: 1 },
  { key: 'bike', name: 'دراجة', description: 'للمسافات القصيرة والطلبات الخفيفة جدًا', icon: 'bicycle', multiplier: 0.8, capacity: 'حتى 5 كجم', active: 0, sort: 2 },
  { key: 'tuktuk', name: 'توك توك', description: 'مناسب للأغراض الأكبر وزنًا', icon: 'tuktuk', multiplier: 1.3, capacity: 'حتى 80 كجم', active: 0, sort: 3 },
  { key: 'tricycle', name: 'تروسيكل', description: 'لحمل الشحنات والأغراض المتوسطة', icon: 'truck', multiplier: 1.6, capacity: 'حتى 200 كجم', active: 0, sort: 4 }
];

const SERVICES = [
  {
    key: 'people',
    name: 'توصيل أفراد',
    description: 'وصّل نفسك أو أفراد العائلة بأمان وسرعة',
    icon: 'person',
    base_fare: 10,
    per_km: 6,
    per_min: 0,
    min_fare: 20,
    multiplier: 1,
    active: 1,
    sort: 1
  },
  {
    key: 'food',
    name: 'توصيل طلبات',
    description: 'طلبات المطاعم والصيدليات والأسواق وأي طلب خاص',
    icon: 'bag',
    base_fare: 8,
    per_km: 5,
    per_min: 0,
    min_fare: 15,
    multiplier: 1,
    active: 1,
    sort: 2
  },
  {
    key: 'parcel',
    name: 'شحن أغراض وشحنات صغيرة',
    description: 'شحن مستندات وأغراض وشحنات حتى 200 كجم',
    icon: 'box',
    base_fare: 12,
    per_km: 7,
    per_min: 0,
    min_fare: 25,
    multiplier: 1.1,
    active: 1,
    sort: 3
  }
];

const FAQS = [
  {
    question: 'إزاي أطلب توصيل؟',
    answer: 'سجّل دخولك كعميل، اختار نوع الخدمة والمركبة، حدّد مكان الاستلام والتسليم على الخريطة، اكتب تفاصيل الطلب، واختار طريقة الدفع. أول ما كابتن يقبل الطلب هتظهر لك بياناته وتقدر تتابعه على الخريطة وتتواصل معاه مباشرة.'
  },
  {
    question: 'الدفع بيتم إزاي؟',
    answer: 'متاح الدفع نقدًا عند الاستلام، أو التحويل عبر فودافون كاش، إنستاباي، أو تحويل بنكي. أرقام التحويل بتظهر لك داخل صفحة الطلب وأيضًا في صفحة الدفع، وبعد التحويل بتضيف رقم العملية ليتم تأكيده.'
  },
  {
    question: 'هل التطبيق شغال 24 ساعة؟',
    answer: 'أيوه، الخدمة متاحة 24 ساعة طوال أيام الأسبوع. وإذا كان كل الكباتن مشغولين، هيتحجز طلبك وتوصلك رسالة أول ما كابتن يكون متاح.'
  },
  {
    question: 'إزاي أتابع الكابتن؟',
    answer: 'بمجرد قبول الكابتن للطلب، افتح صفحة "طلباتي" → "تتبع الطلب" وهتلاقي مكان الكابتن بيتحدّث لحظة بلحظة على الخريطة مع حالة الرحلة.'
  },
  {
    question: 'هل يمكن إلغاء الطلب؟',
    answer: 'تقدر تلغي الطلب مجانًا طالما الكابتن لسه ما بدأش الرحلة. بعد بدء الرحلة، يتم التواصل مع الدعم لحل أي مشكلة.'
  },
  {
    question: 'إزاي أشتغل كابتن معاكم؟',
    answer: 'اضغط على "انضم ككابتن" وسجّل بياناتك وبيانات المركبة. هيراجع فريقنا الطلب ويتواصل معاك لتفعيل الحساب. حاليًا الخدمة متاحة بالموتوسيكل فقط في برمبال القديمة والرياض، والتوسع جاي بإذن الله.'
  }
];

const BANNERS = [
  {
    title: 'أول رحلة توصيل؟',
    subtitle: 'اطلب دلوقتي واستمتع بتجربة سريعة وآمنة مع كباتننا المعتمدين.',
    image: '/assets/img/banner-fast.svg',
    link: '/app.html#/new',
    cta: 'اطلب الآن',
    placement: 'landing',
    active: 1,
    sort: 1
  },
  {
    title: 'وصل طلباتك من أي مكان',
    subtitle: 'مطاعم، صيدليات، أسواق، وشحنات صغيرة — كل ده على موتوسيكل واحد.',
    image: '/assets/img/banner-parcel.svg',
    link: '/app.html#/new',
    cta: 'جرّب الخدمة',
    placement: 'app',
    active: 1,
    sort: 1
  },
  {
    title: 'توصيل أفراد بأمان',
    subtitle: 'كابتن موثّق، خريطة مباشرة، وتواصل لحظي من أول دقيقة.',
    image: '/assets/img/banner-people.svg',
    link: '/register.html?role=customer',
    cta: 'انضم إلينا',
    placement: 'landing',
    active: 1,
    sort: 2
  }
];

const POPUPS = [
  {
    title: 'عرض الافتتاح بمناسبة الانطلاق 🎉',
    body: 'خصم خاص على أول 3 رحلات لكل عميل جديد. اطلب دلوقتي واستمتع بتوصيل سريع لباب بيتك. العرض لفترة محدودة!',
    image: '/assets/img/popup-offer.svg',
    cta_text: 'اطلب الآن',
    cta_link: '/app.html#/new',
    audience: 'customer',
    frequency: 'once_day',
    active: 1
  }
];

const PAGES = [
  {
    key: 'about',
    title: 'نبذة عن نينجا',
    body: 'نينجا تطبيق توصيل ذكي انطلق لخدمة أهالي برمبال القديمة والرياض. هدفنا نوفر وسيلة توصيل سريعة وآمنة وبأسعار عادلة للأفراد والطلبات والشحنات الصغيرة، مع متابعة لحظية وتواصل مباشر بين العميل والكابتن.\n\nبنبدأ بالموتوسيكل فقط، ومع نجاح المشروع هنوسّع الخدمة تدريجيًا للقرى المجاورة من المنصورة حتى المطرية، ونضيف مركبات جديدة وخدمات أكتر.'
  },
  {
    key: 'terms',
    title: 'الشروط والأحكام',
    body: 'باستخدامك لتطبيق نينجا فإنك توافق على: تقديم بيانات صحيحة عند التسجيل، استخدام الخدمة في الأغراض المشروعة فقط، عدم إرسال مواد ممنوعة أو خطرة، والالتزام بسداد قيمة الرحلة المتفق عليها.\n\nالأسعار تُحسب حسب المسافة ونوع الخدمة والمركبة، وتظهر للعميل قبل تأكيد الطلب. يحق للإدارة تعديل الأسعار أو إيقاف الحساب عند المخالفة.'
  },
  {
    key: 'privacy',
    title: 'سياسة الخصوصية',
    body: 'نحترم خصوصيتك. نقوم بجمع البيانات اللازمة لتشغيل الخدمة فقط (الاسم، رقم الهاتف، العنوان، وبيانات الرحلة) ولا نبيعها لأي طرف ثالث.\n\nبيانات الدفع تُستخدم لتأكيد التحويلات فقط ولا نحتفظ ببيانات بطاقات بنكية داخل التطبيق. يمكنك طلب تعديل أو حذف بياناتك بالتواصل مع الدعم.'
  }
];

module.exports = { DEFAULT_SETTINGS, ADMIN_ONLY_SETTINGS, SECRET_SETTINGS, VEHICLES, SERVICES, FAQS, BANNERS, POPUPS, PAGES };
