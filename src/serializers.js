'use strict';

const { all } = require('./db');

const ORDER_STATUS = {
  pending: 'بانتظار كابتن',
  accepted: 'تم قبول الطلب',
  arrived: 'الكابتن وصل',
  in_progress: 'جاري التوصيل',
  completed: 'تم التوصيل',
  cancelled: 'ملغي'
};

const PAYMENT_METHODS = {
  vodafone: 'فودافون كاش',
  instapay: 'إنستاباي',
  bank: 'تحويل بنكي',
  cash: 'كاش عند الاستلام'
};

const PAYMENT_STATUS = {
  unpaid: 'غير مدفوع',
  pending_review: 'بانتظار تأكيد الدفع',
  paid: 'مدفوع',
  rejected: 'مرفوض'
};

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function captainView(cap, viewerRole, opts = {}) {
  if (!cap) return null;
  const isAdmin = viewerRole === 'admin';
  const isSelf = viewerRole === 'captain' && cap.user_id === opts.viewerId;
  const showContact = isAdmin || isSelf || opts.contact === true;
  const out = {
    id: cap.id,
    user_id: cap.user_id,
    name: cap.name,
    avatar: cap.avatar || null,
    vehicle_type: cap.vehicle_type,
    vehicle_model: cap.vehicle_model,
    vehicle_color: cap.vehicle_color,
    plate_number: cap.plate_number,
    online: !!cap.online,
    available: !!cap.available,
    verified: !!cap.verified,
    rating_avg: num(cap.rating_avg),
    rating_count: num(cap.rating_count),
    total_trips: num(cap.total_trips),
    city: cap.city,
    bio: cap.bio,
    current_lat: cap.current_lat,
    current_lng: cap.current_lng,
    last_seen: cap.last_seen,
    status: cap.status,
    created_at: cap.created_at
  };
  if (showContact) {
    out.phone = cap.phone;
    out.email = cap.email;
    out.license_number = cap.license_number;
  }
  if (isAdmin) {
    out.commission_due = num(cap.commission_due);
  }
  return out;
}

function orderView(order, viewer = {}) {
  if (!order) return null;
  const role = viewer.role || 'customer';
  const isAdmin = role === 'admin';
  const isAssignedCaptain = role === 'captain' && order.captain_id === viewer.id;
  const isCaptain = role === 'captain';
  const isCustomerOwner = role === 'customer' && order.customer_id === viewer.id;
  const contactVisible = isAdmin || isAssignedCaptain || isCustomerOwner;

  const out = {
    id: order.id,
    code: order.code,
    status: order.status,
    status_label: ORDER_STATUS[order.status] || order.status,
    service_key: order.service_key,
    service_name: order.service_name || order.service_key,
    service_icon: order.service_icon || null,
    vehicle_key: order.vehicle_key,
    vehicle_name: order.vehicle_name || order.vehicle_key,
    from_address: order.from_address,
    from_lat: order.from_lat,
    from_lng: order.from_lng,
    from_notes: order.from_notes,
    to_address: order.to_address,
    to_lat: order.to_lat,
    to_lng: order.to_lng,
    to_notes: order.to_notes,
    distance_km: num(order.distance_km),
    duration_min: num(order.duration_min),
    details: order.details,
    package_desc: order.package_desc,
    package_weight: order.package_weight,
    payment_method: order.payment_method,
    payment_method_label: PAYMENT_METHODS[order.payment_method] || order.payment_method,
    payment_status: order.payment_status,
    payment_status_label: PAYMENT_STATUS[order.payment_status] || order.payment_status,
    price: num(order.price),
    created_at: order.created_at,
    accepted_at: order.accepted_at,
    started_at: order.started_at,
    completed_at: order.completed_at,
    cancelled_at: order.cancelled_at,
    cancel_reason: order.cancel_reason,
    outside_city: !!order.outside_city,
    customer_id: order.customer_id,
    captain_id: order.captain_id,
    customer: {
      id: order.customer_id,
      name: order.customer_name,
      phone: isAdmin || isAssignedCaptain ? order.customer_phone : isCustomerOwner ? order.customer_phone : null
    },
    captain:
      order.captain_id && (isAdmin || isCustomerOwner || isAssignedCaptain)
        ? {
            id: order.captain_id,
            name: order.captain_name,
            phone: isAdmin || isCustomerOwner || isAssignedCaptain ? order.captain_phone : null,
            vehicle_type: order.captain_vehicle,
            vehicle_model: order.captain_vehicle_model,
            plate_number: order.captain_plate,
            rating_avg: num(order.captain_rating),
            current_lat: order.captain_lat,
            current_lng: order.captain_lng
          }
        : null,
    review: order.review_rating
      ? {
          rating: num(order.review_rating),
          comment: order.review_comment,
          created_at: order.review_created_at
        }
      : null
  };

  if (isAdmin || isAssignedCaptain) {
    out.captain_net = num(order.captain_net);
  }
  if (isAdmin) {
    out.commission = num(order.commission);
    out.commission_rate = num(order.commission_rate);
    out.payment_ref = order.payment_ref;
    out.payment_note = order.payment_note;
    out.admin_notes = order.admin_notes;
    out.customer_email = order.customer_email;
    out.customer_phone_full = order.customer_phone;
    out.captain_phone_full = order.captain_phone;
  }
  if (isCustomerOwner) {
    out.from_phone = order.from_phone;
    out.to_phone = order.to_phone;
    out.payment_ref = order.payment_ref;
    out.payment_note = order.payment_note;
    out.can_review = order.status === 'completed' && !order.review_rating;
    if (order.delivery_otp && ['accepted', 'arrived', 'in_progress'].includes(order.status)) {
      out.delivery_otp = order.delivery_otp;
    }
  }

  return out;
}

/** عرض مختصر للطلب للكباتن قبل القبول (بدون بيانات اتصال أو تفاصيل العمولة) */
function captainRequestView(order) {
  if (!order) return null;
  return {
    id: order.id,
    code: order.code,
    service_key: order.service_key,
    service_name: order.service_name,
    service_icon: order.service_icon,
    vehicle_key: order.vehicle_key,
    vehicle_name: order.vehicle_name,
    from_address: order.from_address,
    from_lat: order.from_lat,
    from_lng: order.from_lng,
    from_notes: order.from_notes,
    to_address: order.to_address,
    to_lat: order.to_lat,
    to_lng: order.to_lng,
    to_notes: order.to_notes,
    distance_km: num(order.distance_km),
    duration_min: num(order.duration_min),
    details: order.details,
    package_desc: order.package_desc,
    package_weight: order.package_weight,
    payment_method: order.payment_method,
    payment_method_label: PAYMENT_METHODS[order.payment_method] || order.payment_method,
    payment_status: order.payment_status,
    payment_status_label: PAYMENT_STATUS[order.payment_status] || order.payment_status,
    created_at: order.created_at,
    customer_name: order.customer_name,
    earning: num(order.captain_net),
    outside_city: !!order.outside_city
  };
}

function reviewView(r) {
  return {
    id: r.id,
    order_id: r.order_id,
    order_code: r.order_code,
    customer_name: r.customer_name,
    captain_id: r.captain_id,
    captain_name: r.captain_name,
    rating: num(r.rating),
    comment: r.comment,
    status: r.status,
    created_at: r.created_at
  };
}

function settingsForRole(allSettings, role) {
  const out = { ...allSettings };
  if (role !== 'admin') {
    delete out.commission_rate;
    delete out.outside_multiplier;
  }
  return out;
}

module.exports = {
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  captainView,
  captainRequestView,
  orderView,
  reviewView,
  settingsForRole
};
