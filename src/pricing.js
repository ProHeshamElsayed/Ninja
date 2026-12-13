'use strict';

const { all, get } = require('./db');
const { round2, toNum, haversineKm, roadDistance, ApiError } = require('./utils');
const { getSettings, getNum } = require('./settings');

function findService(key) {
  const s = get('SELECT * FROM services WHERE key = ? AND active = 1', [key]);
  if (!s) throw new ApiError(400, 'نوع الخدمة غير متاح حاليًا');
  return s;
}

function findVehicle(key) {
  const v = get('SELECT * FROM vehicles WHERE key = ? AND active = 1', [key]);
  if (!v) throw new ApiError(400, 'نوع المركبة غير متاح حاليًا');
  return v;
}

function activeZone() {
  return get('SELECT * FROM zones WHERE active = 1 ORDER BY id LIMIT 1') || null;
}

function isOutsideArea(fromLat, fromLng, toLat, toLng) {
  const settings = getSettings();
  const zone = activeZone();
  const cLat = toNum(zone?.center_lat ?? settings.map_center_lat, 31.1643);
  const cLng = toNum(zone?.center_lng ?? settings.map_center_lng, 31.735);
  const radius = toNum(zone?.radius_km ?? settings.service_radius_km, 12);
  const dFrom = haversineKm(cLat, cLng, toNum(fromLat), toNum(fromLng));
  const dTo = haversineKm(cLat, cLng, toNum(toLat), toNum(toLng));
  return { outside: dFrom > radius || dTo > radius, dFrom: round2(dFrom), dTo: round2(dTo), radius, center: { lat: cLat, lng: cLng } };
}

function computeBreakdown({ serviceKey, vehicleKey, distanceKm, durationMin = 0, outside = false }) {
  const service = findService(serviceKey);
  const vehicle = findVehicle(vehicleKey);
  const settings = getSettings();
  const commissionRate = toNum(settings.commission_rate, 0.15);
  const outsideMultiplier = toNum(settings.outside_multiplier, 1.5);

  const baseFare = round2(Number(service.base_fare) * Number(service.multiplier));
  const distancePart = round2(Number(service.per_km) * distanceKm * Number(service.multiplier));
  const timePart = round2(Number(service.per_min) * durationMin * Number(service.multiplier));
  let subtotal = round2((baseFare + distancePart + timePart) * Number(vehicle.multiplier));
  const beforeMin = subtotal;
  subtotal = Math.max(Number(service.min_fare), subtotal);
  if (outside) subtotal = round2(subtotal * outsideMultiplier);

  const price = round2(subtotal);
  const commission = round2(price * commissionRate);
  const captainNet = round2(price - commission);

  return {
    service: { key: service.key, name: service.name, icon: service.icon },
    vehicle: { key: vehicle.key, name: vehicle.name, icon: vehicle.icon },
    base_fare: baseFare,
    per_km: Number(service.per_km),
    distance_km: round2(distanceKm),
    duration_min: Math.round(durationMin || 0),
    distance_part: distancePart,
    time_part: timePart,
    min_fare: Number(service.min_fare),
    vehicle_multiplier: Number(vehicle.multiplier),
    outside,
    outside_multiplier: outside ? outsideMultiplier : 1,
    min_applied: beforeMin < Number(service.min_fare) && !outside,
    price,
    commission_rate: commissionRate,
    commission,
    captain_net: captainNet,
    currency: settings.currency || 'ج.م'
  };
}

async function estimate({ serviceKey, vehicleKey, fromLat, fromLng, toLat, toLng }) {
  if ([fromLat, fromLng, toLat, toLng].some((v) => v == null || String(v).trim() === '')) {
    throw new ApiError(400, 'حدد مكان الاستلام والتسليم على الخريطة أولًا');
  }
  const route = await roadDistance(toNum(fromLat), toNum(fromLng), toNum(toLat), toNum(toLng));
  const area = isOutsideArea(fromLat, fromLng, toLat, toLng);
  const quote = computeBreakdown({
    serviceKey,
    vehicleKey,
    distanceKm: route.distanceKm,
    durationMin: route.durationMin,
    outside: area.outside
  });
  return {
    ...quote,
    route_source: route.source,
    area: { outside: area.outside, radius_km: area.radius, center: area.center },
    from: { lat: toNum(fromLat), lng: toNum(fromLng) },
    to: { lat: toNum(toLat), lng: toNum(toLng) }
  };
}

function paymentMethods() {
  const s = getSettings();
  return [
    {
      key: 'cash',
      name: 'كاش عند الاستلام',
      enabled: String(s.cash_enabled) === '1',
      description: 'ادفع نقدًا للكابتن عند استلام الطلب.',
      icon: 'cash'
    },
    {
      key: 'vodafone',
      name: 'فودافون كاش',
      enabled: !!s.vodafone_number,
      description: 'تحويل على رقم فودافون كاش.',
      number: s.vodafone_number,
      icon: 'phone'
    },
    {
      key: 'instapay',
      name: 'إنستاباي',
      enabled: !!s.instapay_handle,
      description: 'تحويل فوري عبر إنستاباي.',
      handle: s.instapay_handle,
      icon: 'bank'
    },
    {
      key: 'bank',
      name: 'تحويل بنكي',
      enabled: !!s.bank_account,
      description: 'تحويل على الحساب البنكي.',
      bank: s.bank_name,
      account: s.bank_account,
      owner: s.bank_owner,
      icon: 'building'
    }
  ].filter((m) => m.enabled);
}

module.exports = { findService, findVehicle, activeZone, isOutsideArea, computeBreakdown, estimate, paymentMethods };
