'use strict';

const express = require('express');
const { all, get, run, tx } = require('../db');
const {
  hashPassword,
  verifyPassword,
  createSession,
  setSessionCookie,
  destroySession,
  requireAuth,
  publicUser,
  rateLimit,
  audit
} = require('../auth');
const { ApiError, asyncHandler, nowISO, normalizePhone, isValidPhone, isEmail, pickDefined } = require('../utils');
const { captainView } = require('../serializers');
const notify = require('../notify');

const router = express.Router();

function captainRow(userId) {
  return get(
    `SELECT c.*, u.name, u.phone, u.email, u.avatar, u.status, u.created_at
     FROM captains c JOIN users u ON u.id = c.user_id WHERE c.user_id = ?`,
    [userId]
  );
}

router.post(
  '/register',
  rateLimit('register', 10, 15 * 60_000),
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const role = b.role === 'captain' ? 'captain' : 'customer';
    const name = String(b.name || '').trim();
    const phone = normalizePhone(b.phone);
    const password = String(b.password || '');
    const city = String(b.city || '').trim() || 'برمبال القديمة والرياض';
    const address = String(b.address || '').trim();
    const email = String(b.email || '').trim();

    if (name.length < 3) throw new ApiError(400, 'اكتب الاسم بالكامل (3 أحرف على الأقل)');
    if (!isValidPhone(phone)) throw new ApiError(400, 'رقم الهاتف غير صحيح — اكتب رقم مصري صحيح مثل 01012345678');
    if (password.length < 6) throw new ApiError(400, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل');
    if (email && !isEmail(email)) throw new ApiError(400, 'البريد الإلكتروني غير صحيح');
    if (get('SELECT id FROM users WHERE phone = ?', [phone])) throw new ApiError(409, 'رقم الهاتف مسجل بالفعل — جرب تسجيل الدخول');

    let vehicle = {};
    if (role === 'captain') {
      vehicle = {
        vehicle_type: String(b.vehicle_type || 'motorcycle'),
        plate_number: String(b.plate_number || '').trim(),
        license_number: String(b.license_number || '').trim(),
        vehicle_model: String(b.vehicle_model || '').trim(),
        vehicle_color: String(b.vehicle_color || '').trim(),
        bio: String(b.bio || '').trim().slice(0, 500)
      };
      if (!vehicle.plate_number) throw new ApiError(400, 'اكتب رقم لوحة المركبة');
      if (!get('SELECT id FROM vehicles WHERE key = ? AND active = 1', [vehicle.vehicle_type])) {
        throw new ApiError(400, 'نوع المركبة غير متاح للتسجيل حاليًا');
      }
    }

    const t = nowISO();
    const userId = tx(() => {
      const uid = run(
        `INSERT INTO users(role,name,phone,email,password_hash,city,address,status,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?, 'active',?,?)`,
        [role, name, phone, email || null, hashPassword(password), city, address || null, t, t]
      ).lastInsertRowid;
      if (role === 'captain') {
        run(
          `INSERT INTO captains(user_id,vehicle_type,plate_number,license_number,vehicle_model,vehicle_color,online,available,verified,city,bio,created_at)
           VALUES(?,?,?,?,?,?,0,0,0,?,?,?)`,
          [
            uid,
            vehicle.vehicle_type,
            vehicle.plate_number,
            vehicle.license_number || null,
            vehicle.vehicle_model || null,
            vehicle.vehicle_color || null,
            city,
            vehicle.bio || null,
            t
          ]
        );
      }
      return uid;
    });

    const user = get('SELECT * FROM users WHERE id = ?', [userId]);
    const { token, expires } = createSession(user.id, req);
    setSessionCookie(res, token, expires);
    audit({ ...req, user }, 'register', 'user', user.id, { role });
    notify.pushAdmins({
      title: role === 'captain' ? 'طلب انضمام كابتن جديد 🛵' : 'عميل جديد سجّل في التطبيق',
      body: `${name} — ${phone}${role === 'captain' ? ` — ${vehicle.plate_number}` : ''}`,
      link: '/admin.html#/captains',
      type: role === 'captain' ? 'captain' : 'customer'
    });
    if (role === 'customer') {
      notify.push(user.id, {
        title: 'أهلًا بيك في نينجا 👋',
        body: 'حسابك جاهز. اطلب أول رحلة دلوقتي واستمتع بالتوصيل السريع.',
        link: '/app.html#/new',
        type: 'success'
      });
    } else {
      notify.push(user.id, {
        title: 'تم استلام طلب انضمامك',
        body: 'فريقنا هيراجع بياناتك ويتواصل معاك لتفعيل حساب الكابتن قريبًا.',
        link: '/captain.html',
        type: 'info'
      });
    }

    res.status(201).json({
      ok: true,
      token,
      user: publicUser(user),
      captain: role === 'captain' ? captainView(captainRow(userId), 'captain', { viewerId: userId }) : null
    });
  })
);

router.post(
  '/login',
  rateLimit('login', 12, 10 * 60_000),
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const phone = normalizePhone(b.phone);
    const password = String(b.password || '');
    if (!phone || !password) throw new ApiError(400, 'اكتب رقم الهاتف وكلمة المرور');
    const user = get('SELECT * FROM users WHERE phone = ?', [phone]);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new ApiError(401, 'رقم الهاتف أو كلمة المرور غير صحيحة');
    }
    if (user.status !== 'active') throw new ApiError(403, 'حسابك موقوف — تواصل مع الدعم');
    const { token, expires } = createSession(user.id, req);
    setSessionCookie(res, token, expires);
    audit({ ...req, user }, 'login', 'user', user.id, null);
    res.json({
      ok: true,
      token,
      user: publicUser(user),
      captain: user.role === 'captain' ? captainView(captainRow(user.id), 'captain', { viewerId: user.id }) : null,
      redirect: user.role === 'admin' ? '/admin.html' : user.role === 'captain' ? '/captain.html' : '/app.html'
    });
  })
);

router.post('/logout', requireAuth, (req, res) => {
  audit(req, 'logout', 'user', req.user.id, null);
  destroySession(req, res);
  res.json({ ok: true });
});

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = publicUser(req.user);
    let captain = null;
    if (req.user.role === 'captain') {
      captain = captainView(captainRow(req.user.id), 'captain', { viewerId: req.user.id });
      if (captain) delete captain.commission_due;
    }
    res.json({ ok: true, user, captain });
  })
);

router.patch(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const allowed = pickDefined(b, ['name', 'email', 'city', 'address', 'avatar']);
    if (allowed.name !== undefined) {
      allowed.name = String(allowed.name).trim();
      if (allowed.name.length < 3) throw new ApiError(400, 'الاسم قصير جدًا');
    }
    if (allowed.email && !isEmail(allowed.email)) throw new ApiError(400, 'البريد الإلكتروني غير صحيح');
    if (!Object.keys(allowed).length) throw new ApiError(400, 'لا يوجد بيانات للتحديث');
    const sets = Object.keys(allowed).map((k) => `${k} = ?`).join(', ');
    run(`UPDATE users SET ${sets}, updated_at = ? WHERE id = ?`, [...Object.values(allowed), nowISO(), req.user.id]);
    if (req.user.role === 'captain') {
      if (b.vehicle_model !== undefined || b.vehicle_color !== undefined || b.vehicle_type !== undefined) {
        const cap = get('SELECT * FROM captains WHERE user_id = ?', [req.user.id]);
        if (cap) {
          const fields = pickDefined(b, ['vehicle_type', 'vehicle_model', 'vehicle_color', 'plate_number', 'bio']);
          if (Object.keys(fields).length) {
            const csets = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
            run(`UPDATE captains SET ${csets} WHERE user_id = ?`, [...Object.values(fields), req.user.id]);
          }
        }
      }
    }
    const user = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
    audit(req, 'profile.update', 'user', req.user.id, allowed);
    res.json({ ok: true, user: publicUser(user) });
  })
);

router.post(
  '/change-password',
  requireAuth,
  rateLimit('pwd', 10, 15 * 60_000),
  asyncHandler(async (req, res) => {
    const { current_password, new_password } = req.body || {};
    if (!verifyPassword(current_password, req.user.password_hash)) throw new ApiError(400, 'كلمة المرور الحالية غير صحيحة');
    if (String(new_password || '').length < 6) throw new ApiError(400, 'كلمة المرور الجديدة قصيرة');
    run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hashPassword(new_password), nowISO(), req.user.id]);
    run('DELETE FROM sessions WHERE user_id = ? AND token <> ?', [req.user.id, req._sessionToken || '']);
    audit(req, 'password.change', 'user', req.user.id, null);
    res.json({ ok: true });
  })
);

module.exports = { router, captainRow };
