# نشر نينجا

## GitHub

أنشئ مستودعًا خاصًا ثم نفّذ:

```bash
git init
git add .
git commit -m "Initial Ninja delivery app"
git branch -M main
git remote add origin https://github.com/USERNAME/REPOSITORY.git
git push -u origin main
```

ملف `.github/workflows/ci.yml` يفحص JavaScript تلقائيًا عند كل رفع.

## Firebase Hosting

```bash
npm install -g firebase-tools
firebase login
copy .firebaserc.example .firebaserc
# عدّل project id داخل .firebaserc
firebase use PROJECT_ID
firebase deploy --only hosting
```

> Firebase Hosting يستضيف الواجهة فقط. واجهات `/api` وSocket.IO تحتاج خادم
> Node.js منفصلًا، ولا يجب رفع قاعدة SQLite إلى Firebase Hosting.

## Cloudflare Pages

اربط مستودع GitHub في Cloudflare Pages واستخدم:

- Build command: فارغ
- Build output directory: `public`

ملف `public/_headers` جاهز لرؤوس الحماية والتخزين المؤقت.

> Cloudflare Pages يستضيف الواجهة فقط. الشات والطلبات والتتبع تحتاج Backend
> Node.js منفصلًا. عند الإطلاق الحقيقي يُفضّل PostgreSQL بدل SQLite.
