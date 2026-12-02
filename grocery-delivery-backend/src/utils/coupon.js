const { httpError } = require('./http')

function dateStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

function dateString(date) {
  return date.toISOString().slice(0, 10)
}

function marketDateStart(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return new Date(`${values.year}-${values.month}-${values.day}T00:00:00.000Z`)
}

function money(value) {
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })
}

async function validateCouponEligibility(db, coupon, subtotal, userId, now = new Date()) {
  if (!coupon) throw httpError(400, 'Coupon code was not found.')
  if (!coupon.isActive) throw httpError(400, `Coupon ${coupon.code} is paused and cannot be used.`)

  const today = marketDateStart(now)
  if (coupon.startDate && dateStart(coupon.startDate) > today) {
    throw httpError(400, `Coupon ${coupon.code} is scheduled to start on ${dateString(coupon.startDate)}.`)
  }
  if (coupon.expiryDate && dateStart(coupon.expiryDate) < today) {
    throw httpError(400, `Coupon ${coupon.code} expired on ${dateString(coupon.expiryDate)}.`)
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    throw httpError(400, `Coupon ${coupon.code} usage limit has been reached.`)
  }
  if (subtotal < Number(coupon.minOrder)) {
    throw httpError(
      400,
      `Minimum order of ${money(coupon.minOrder)} ETB required for ${coupon.code}.`,
    )
  }
  if (coupon.firstOrderOnly) {
    const previousOrders = await db.order.count({
      where: { customerId: userId, orderStatus: { not: 'CANCELED' } },
    })
    if (previousOrders > 0) {
      throw httpError(400, `Coupon ${coupon.code} is available for first orders only.`)
    }
  }
}

function couponDiscount(coupon, subtotal) {
  const amount = coupon.discountType === 'PERCENTAGE'
    ? subtotal * Number(coupon.value) / 100
    : coupon.discountType === 'FIXED'
      ? Number(coupon.value)
      : 0
  return Math.round(Math.min(subtotal, amount) * 100) / 100
}

module.exports = { couponDiscount, marketDateStart, validateCouponEligibility }
