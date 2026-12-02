export function getCouponDiscount(coupon, subtotal) {
  if (!coupon) return 0
  const amount = coupon.discountType === 'PERCENTAGE'
    ? subtotal * Number(coupon.value) / 100
    : coupon.discountType === 'FIXED'
      ? Number(coupon.value)
      : 0
  return Math.round(Math.min(subtotal, amount) * 100) / 100
}

export function getDeliveryFee(settings, subtotal, freeDelivery = false, zoneDeliveryFee) {
  if (!settings) return null

  const threshold = Number(settings.freeDeliveryThreshold)
  if (!Number.isFinite(threshold)) return null

  if (subtotal === 0 || subtotal >= threshold || freeDelivery) {
    return 0
  }

  const fee = Number(zoneDeliveryFee === undefined ? settings.standardFee : zoneDeliveryFee)
  return Number.isFinite(fee) && fee >= 0 ? fee : null
}
