const bcrypt = require('bcryptjs')
const crypto = require('crypto')
const prisma = require('../config/prisma')
const { logAudit } = require('../utils/auditLogger')
const { httpError, requiredString } = require('../utils/http')
const { couponDiscount, marketDateStart, validateCouponEligibility } = require('../utils/coupon')

function couponData(body, partial) {
  const fields = [
    'code', 'description', 'discountType', 'value', 'minOrder', 'usageLimit',
    'startDate', 'expiryDate', 'firstOrderOnly', 'isActive',
  ]
  const data = {}
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) data[field] = body[field]
  }
  if (!partial && (!data.code || !data.discountType || data.value === undefined)) {
    throw httpError(400, 'code, discountType, and value are required')
  }
  if (data.code !== undefined) data.code = requiredString(data.code, 'code').toUpperCase()
  if (data.discountType !== undefined && !['PERCENTAGE', 'FIXED', 'FREE_DELIVERY'].includes(data.discountType)) {
    throw httpError(400, 'discountType must be PERCENTAGE, FIXED, or FREE_DELIVERY')
  }
  for (const field of ['value', 'minOrder']) {
    if (data[field] !== undefined && (!Number.isFinite(Number(data[field])) || Number(data[field]) < 0)) {
      throw httpError(400, `${field} must be a non-negative number`)
    }
    if (data[field] !== undefined) data[field] = Number(data[field])
  }
  if (
    data.discountType !== undefined &&
    data.value !== undefined &&
    data.discountType !== 'FREE_DELIVERY' &&
    data.value <= 0
  ) {
    throw httpError(400, 'value must be greater than zero for percentage and fixed coupons')
  }
  if (data.discountType === 'PERCENTAGE' && data.value !== undefined && data.value > 100) {
    throw httpError(400, 'Percentage coupon value cannot exceed 100')
  }
  if (data.usageLimit !== undefined && data.usageLimit !== null &&
      (!Number.isInteger(Number(data.usageLimit)) || Number(data.usageLimit) < 1)) {
    throw httpError(400, 'usageLimit must be a positive integer or null')
  }
  if (data.usageLimit !== undefined && data.usageLimit !== null) data.usageLimit = Number(data.usageLimit)
  for (const field of ['startDate', 'expiryDate']) {
    if (data[field] === null && field === 'startDate') {
      throw httpError(400, 'startDate is required')
    }
    if (data[field] !== undefined && data[field] !== null) {
      const datePart = typeof data[field] === 'string' ? data[field].slice(0, 10) : ''
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) throw httpError(400, `${field} must be a valid date`)
      const date = new Date(`${datePart}T00:00:00.000Z`)
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== datePart) {
        throw httpError(400, `${field} must be a valid date`)
      }
      data[field] = date
    }
  }
  if (data.firstOrderOnly !== undefined && typeof data.firstOrderOnly !== 'boolean') {
    throw httpError(400, 'firstOrderOnly must be a boolean')
  }
  if (data.isActive !== undefined && typeof data.isActive !== 'boolean') throw httpError(400, 'isActive must be a boolean')
  return data
}

exports.listCoupons = async (req, res) => {
  const today = marketDateStart(new Date())
  const isAdmin = req.user && req.user.role === 'ADMIN'
  const where = isAdmin
    ? undefined
    : {
        isActive: true,
        startDate: { lte: today },
        OR: [{ expiryDate: null }, { expiryDate: { gte: today } }],
      }
  const [coupons, redemptionTotals] = await Promise.all([
    prisma.coupon.findMany({ where, orderBy: { code: 'asc' } }),
    isAdmin
      ? prisma.couponRedemption.groupBy({
          by: ['couponId'],
          where: { order: { is: { orderStatus: { not: 'CANCELED' } } } },
          _sum: { discountAmount: true },
        })
      : Promise.resolve([]),
  ])
  if (!isAdmin) return res.json({ coupons })
  const discountByCouponId = new Map(
    redemptionTotals.map(({ couponId, _sum }) => [
      couponId,
      Math.round(Number(_sum.discountAmount || 0) * 100) / 100,
    ]),
  )
  const couponsWithTotals = coupons.map((coupon) => ({
    ...coupon,
    discountGiven: discountByCouponId.get(coupon.id) || 0,
  }))
  return res.json({ coupons: couponsWithTotals })
}

exports.createCoupon = async (req, res) => {
  try {
    const data = couponData(req.body, false)
    if (data.discountType !== 'FREE_DELIVERY' && data.value <= 0) {
      throw httpError(400, 'value must be greater than zero for percentage and fixed coupons')
    }
    if (data.discountType === 'PERCENTAGE' && data.value > 100) {
      throw httpError(400, 'Percentage coupon value cannot exceed 100')
    }
    if (data.startDate && data.expiryDate && data.expiryDate < data.startDate) {
      throw httpError(400, 'expiryDate must be on or after startDate')
    }
    const coupon = await prisma.coupon.create({ data })
    return res.status(201).json({ coupon })
  } catch (error) {
    if (error.code === 'P2002') throw httpError(409, 'A coupon with this code already exists')
    throw error
  }
}

exports.updateCoupon = async (req, res) => {
  const data = couponData(req.body, true)
  if (!Object.keys(data).length) throw httpError(400, 'Provide at least one coupon field to update')
  try {
    const current = await prisma.coupon.findUnique({ where: { id: req.params.id } })
    if (!current) throw httpError(404, 'Coupon not found')
    const merged = { ...current, ...data }
    if (merged.discountType !== 'FREE_DELIVERY' && Number(merged.value) <= 0) {
      throw httpError(400, 'value must be greater than zero for percentage and fixed coupons')
    }
    if (merged.discountType === 'PERCENTAGE' && Number(merged.value) > 100) {
      throw httpError(400, 'Percentage coupon value cannot exceed 100')
    }
    if (merged.expiryDate && merged.expiryDate < merged.startDate) {
      throw httpError(400, 'expiryDate must be on or after startDate')
    }
    const coupon = await prisma.coupon.update({ where: { id: req.params.id }, data })
    return res.json({ coupon })
  } catch (error) {
    if (error.code === 'P2025') throw httpError(404, 'Coupon not found')
    if (error.code === 'P2002') throw httpError(409, 'A coupon with this code already exists')
    throw error
  }
}

exports.deleteCoupon = async (req, res) => {
  try {
    await prisma.coupon.delete({ where: { id: req.params.id } })
    return res.json({ message: 'Coupon deleted' })
  } catch (error) {
    if (error.code === 'P2025') throw httpError(404, 'Coupon not found')
    throw error
  }
}

exports.validateCoupon = async (req, res) => {
  const code = requiredString(req.body.code, 'code').toUpperCase()
  const subtotal = Number(req.body.subtotal)
  if (!Number.isFinite(subtotal) || subtotal < 0) throw httpError(400, 'subtotal must be a non-negative number')
  const coupon = await prisma.coupon.findUnique({ where: { code } })
  await validateCouponEligibility(prisma, coupon, subtotal, req.user.id)
  const discount = couponDiscount(coupon, subtotal)
  return res.json({ coupon, discount, freeDelivery: coupon.discountType === 'FREE_DELIVERY' })
}

function chapaSecret() {
  const secret = process.env.CHAPA_SECRET_KEY?.trim()
  if (!secret) {
    throw httpError(400, 'Chapa payments are not configured. Admin: set CHAPA_SECRET_KEY in the backend .env file.')
  }
  if (!/^CHASECK(?:_TEST)?-/.test(secret)) {
    throw httpError(400, 'CHAPA_SECRET_KEY must be a Chapa Test Mode (CHASECK_TEST-...) or Live Mode (CHASECK-...) secret key.')
  }
  return secret
}

function makeTxRef(orderCode) {
  return `GDS-${orderCode}-${Date.now()}`
}

function chapaUrl(name, fallback) {
  return (process.env[name]?.trim() || fallback).replace(/\/+$/, '')
}

async function chapaRequest(url, options) {
  let response
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) })
  } catch (error) {
    throw httpError(error.name === 'TimeoutError' ? 504 : 502, 'Unable to reach the Chapa payment service')
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    throw httpError(502, 'Chapa returned an invalid payment response')
  }
  if (!response.ok || !payload || String(payload.status).toLowerCase() !== 'success') {
    throw httpError(502, 'Chapa payment request failed')
  }
  return payload
}

async function initializeChapaTransaction(req, order, transaction) {
  const secret = chapaSecret()
  if (order.paymentStatus !== 'PENDING' || order.orderStatus === 'CANCELED' || transaction.status !== 'PENDING') {
    throw httpError(409, 'This order is no longer awaiting Chapa payment')
  }
  const txRef = transaction.txRef || makeTxRef(order.orderCode)
  if (!transaction.txRef) {
    const attached = await prisma.transaction.updateMany({
      where: { id: transaction.id, txRef: null, status: 'PENDING' },
      data: { txRef },
    })
    if (attached.count !== 1) throw httpError(409, 'Payment reference changed; retry the request')
  }
  const [firstName, ...lastParts] = order.customer.fullName.trim().split(/\s+/)
  const frontendUrl = new URL(chapaUrl('FRONTEND_URL', process.env.CLIENT_URL || 'http://localhost:5173'))
  const backendUrl = new URL(chapaUrl('BACKEND_URL', 'http://localhost:5000'))
  if (!['http:', 'https:'].includes(frontendUrl.protocol)) {
    throw httpError(500, 'FRONTEND_URL must use HTTP or HTTPS')
  }
  if (!['http:', 'https:'].includes(backendUrl.protocol)) {
    throw httpError(500, 'BACKEND_URL must use HTTP or HTTPS')
  }
  const returnUrl = new URL('/payment/chapa/callback', frontendUrl)
  returnUrl.searchParams.set('tx_ref', txRef)
  returnUrl.searchParams.set('orderId', order.id)
  const initializePayload = {
    amount: Number(order.total).toFixed(2),
    currency: 'ETB',
    email: order.customer.email,
    first_name: firstName,
    last_name: lastParts.join(' ') || firstName,
    phone_number: order.customerPhone || order.customer.phone || '',
    tx_ref: txRef,
    callback_url: new URL('/api/payments/chapa/webhook', backendUrl).toString(),
    return_url: returnUrl.toString(),
    customization: { title: 'Grocery order', description: order.orderCode },
  }
  if (process.env.NODE_ENV === 'development') {
    console.info('[Chapa] Initialize payload:', {
      ...initializePayload,
      email: initializePayload.email ? '[redacted]' : '',
      first_name: '[redacted]',
      last_name: '[redacted]',
      phone_number: initializePayload.phone_number ? '[redacted]' : '',
    })
  }
  const initialized = await chapaRequest('https://api.chapa.co/v1/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(initializePayload),
  })
  const checkoutUrl = initialized.data?.checkout_url
  let parsedCheckoutUrl
  try {
    parsedCheckoutUrl = new URL(checkoutUrl)
  } catch {
    throw httpError(502, 'Chapa did not return a valid checkout URL')
  }
  if (
    parsedCheckoutUrl.protocol !== 'https:'
    || (parsedCheckoutUrl.hostname !== 'chapa.co' && !parsedCheckoutUrl.hostname.endsWith('.chapa.co'))
  ) {
    throw httpError(502, 'Chapa returned an unexpected checkout URL')
  }
  await logAudit({
    req,
    user: req.user,
    action: 'INITIALIZE_PAYMENT',
    entity: 'Transaction',
    entityId: transaction.id,
    details: `Initialized Chapa payment for order ${order.orderCode}.`,
  })
  return { txRef, checkoutUrl: parsedCheckoutUrl.toString(), order }
}

exports.initializeChapa = async (req, res) => {
  chapaSecret()
  const orderId = requiredString(req.body.orderId, 'orderId')
  const order = await prisma.order.findFirst({
    where: { id: orderId, customerId: req.user.id, paymentMethod: 'CHAPA' },
    include: { customer: true, transactions: true },
  })
  if (!order) throw httpError(404, 'Chapa order not found')
  const transaction = order.transactions
    .filter((item) => item.method === 'CHAPA' && item.status === 'PENDING')
    .sort((left, right) => right.createdAt - left.createdAt)[0]
  if (!transaction) throw httpError(409, 'Pending Chapa payment transaction not found')
  return res.json(await initializeChapaTransaction(req, order, transaction))
}

exports.retryChapa = async (req, res) => {
  chapaSecret()
  const order = await prisma.order.findFirst({
    where: { id: req.params.id, customerId: req.user.id, paymentMethod: 'CHAPA' },
    include: { customer: true, transactions: true },
  })
  if (!order) throw httpError(404, 'Chapa order not found')
  if (order.paymentStatus === 'PAID') throw httpError(409, 'This order has already been paid')
  if (order.orderStatus === 'CANCELED') throw httpError(409, 'Canceled orders cannot be paid; place a new order')

  const attempts = order.transactions
    .filter((item) => item.method === 'CHAPA')
    .sort((left, right) => right.createdAt - left.createdAt)
  let transaction = attempts[0]
  if (transaction?.status === 'PENDING') {
    return res.json(await initializeChapaTransaction(req, order, transaction))
  }
  if (transaction && transaction.status !== 'FAILED') {
    throw httpError(409, 'This order is not eligible for a Chapa payment retry')
  }

  const txRef = `${makeTxRef(order.orderCode)}-${crypto.randomBytes(3).toString('hex')}`
  transaction = await prisma.$transaction(async (tx) => {
    const changed = await tx.order.updateMany({
      where: {
        id: order.id,
        orderStatus: { not: 'CANCELED' },
        paymentStatus: { in: ['PENDING', 'FAILED'] },
      },
      data: { paymentStatus: 'PENDING' },
    })
    if (changed.count !== 1) throw httpError(409, 'This order is no longer eligible for a Chapa payment retry')
    return tx.transaction.create({
      data: {
        txnCode: `TXN-${order.orderCode}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        orderId: order.id,
        userId: req.user.id,
        method: 'CHAPA',
        amount: order.total,
        status: 'PENDING',
        txRef,
      },
    })
  })
  order.paymentStatus = 'PENDING'
  return res.json(await initializeChapaTransaction(req, order, transaction))
}

async function verifyChapaTransaction(req, txRef) {
  const secret = chapaSecret()
  const transaction = await prisma.transaction.findFirst({
    where: { txRef, method: 'CHAPA' },
    include: { order: true },
  })
  if (!transaction || (req.user && req.user.role !== 'ADMIN' && transaction.userId !== req.user.id)) {
    throw httpError(404, 'Payment transaction not found')
  }
  if (transaction.status === 'PAID') {
    return {
      verified: true,
      status: 'PAID',
      order: await prisma.order.findUnique({ where: { id: transaction.orderId } }),
      transaction,
    }
  }
  const verified = await chapaRequest(
    `https://api.chapa.co/v1/transaction/verify/${encodeURIComponent(txRef)}`,
    { headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' } },
  )
  const result = verified.data || {}
  const providerTxRef = result.tx_ref || result.txRef
  if (providerTxRef && providerTxRef !== txRef) throw httpError(409, 'Chapa returned a different payment reference')
  const providerStatus = String(result.status || '').toLowerCase()
  if (providerStatus !== 'success') {
    if (['failed', 'canceled', 'cancelled'].includes(providerStatus)) {
      await prisma.$transaction(async (tx) => {
        const failed = await tx.transaction.updateMany({
          where: { id: transaction.id, status: { in: ['PENDING', 'FAILED'] } },
          data: { status: 'FAILED' },
        })
        if (failed.count) {
          await tx.order.updateMany({
            where: { id: transaction.orderId, paymentStatus: 'PENDING' },
            data: { paymentStatus: 'FAILED' },
          })
        }
      })
      return { verified: false, status: 'FAILED' }
    }
    return { verified: false, status: 'PENDING' }
  }
  const paidAmount = Number(result.amount)
  if (!Number.isFinite(paidAmount) || Math.round(paidAmount * 100) < Math.round(Number(transaction.order.total) * 100)) {
    throw httpError(409, 'Verified payment amount is less than the order total')
  }
  if (result.currency && String(result.currency).toUpperCase() !== 'ETB') {
    throw httpError(409, 'Verified payment currency does not match ETB')
  }

  const paid = await prisma.$transaction(async (tx) => {
    const changed = await tx.transaction.updateMany({
      where: { id: transaction.id, status: { in: ['PENDING', 'FAILED'] } },
      data: { status: 'PAID' },
    })
    if (changed.count) {
      const orderUpdated = await tx.order.updateMany({
        where: {
          id: transaction.orderId,
          paymentStatus: { in: ['PENDING', 'FAILED'] },
          orderStatus: { not: 'CANCELED' },
        },
        data: { paymentStatus: 'PAID', paidAt: new Date() },
      })
      if (orderUpdated.count !== 1) {
        throw httpError(409, 'This order is no longer eligible for Chapa payment')
      }
      await logAudit({
        req,
        user: req.user,
        action: 'PAYMENT_VERIFIED_CHAPA',
        entity: 'Transaction',
        entityId: transaction.id,
        details: `Payment verified via Chapa for order ${transaction.order.orderCode}.`,
        client: tx,
        throwOnError: true,
      })
    }
    return {
      order: await tx.order.findUnique({ where: { id: transaction.orderId } }),
      transaction: await tx.transaction.findUnique({ where: { id: transaction.id } }),
    }
  })
  return { verified: paid.transaction.status === 'PAID', status: paid.transaction.status, ...paid }
}

exports.verifyChapa = async (req, res) => {
  const txRef = requiredString(req.body?.txRef || req.params.txRef, 'txRef')
  return res.json(await verifyChapaTransaction(req, txRef))
}

function validWebhookSignature(req) {
  const secret = process.env.CHAPA_WEBHOOK_SECRET?.trim()
  if (!secret) return true

  const supplied = [req.get('chapa-signature'), req.get('x-chapa-signature')]
    .filter((signature) => typeof signature === 'string')
    .map((signature) => signature.replace(/^sha256=/i, '').trim().toLowerCase())
  const body = JSON.stringify(req.body || {})
  const expected = [
    crypto.createHmac('sha256', secret).update(body).digest('hex'),
    crypto.createHmac('sha256', secret).update(secret).digest('hex'),
  ]
  return supplied.some((signature) => expected.some((candidate) => {
    const received = Buffer.from(signature, 'hex')
    const expectedHash = Buffer.from(candidate, 'hex')
    return received.length === expectedHash.length && crypto.timingSafeEqual(received, expectedHash)
  }))
}

exports.chapaWebhook = async (req, res) => {
  if (!validWebhookSignature(req)) throw httpError(401, 'Invalid Chapa webhook signature')
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const txRef = requiredString(body.tx_ref || body.data?.tx_ref, 'tx_ref')
  const result = await verifyChapaTransaction(req, txRef)
  return res.status(200).json({ received: true, ...result })
}

exports.listReviews = async (req, res) => {
  const where = req.user && req.user.role === 'ADMIN'
    ? {}
    : { status: 'PUBLISHED' }
  if (req.user && req.user.role === 'ADMIN' && req.query.status) {
    where.status = String(req.query.status).toUpperCase()
    if (!['PENDING', 'PUBLISHED', 'HIDDEN'].includes(where.status)) throw httpError(400, 'Invalid review status')
  }
  if (req.query.productId) where.productId = String(req.query.productId)
  const reviews = await prisma.review.findMany({
    where,
    include: {
      user: { select: { id: true, fullName: true, avatar: true } },
      product: { select: { id: true, name: true, image: true } },
    },
    orderBy: { createdAt: 'desc' },
  })
  return res.json({ reviews })
}

exports.reviewSummary = async (req, res) => {
  const publishedRatingsWhere = { status: 'PUBLISHED' }
  const [totalReviews, pendingCount, lowRatingCount, ratingCounts, deliveryAggregate, deliveryRatingCount] = await Promise.all([
    prisma.review.count(),
    prisma.review.count({ where: { status: 'PENDING' } }),
    prisma.review.count({ where: { status: { not: 'HIDDEN' }, rating: { lte: 2 } } }),
    prisma.review.groupBy({
      by: ['rating'],
      where: publishedRatingsWhere,
      _count: { _all: true },
    }),
    prisma.order.aggregate({
      where: { orderStatus: 'DELIVERED', deliveryRating: { not: null } },
      _avg: { deliveryRating: true },
    }),
    prisma.order.count({ where: { orderStatus: 'DELIVERED', deliveryRating: { not: null } } }),
  ])
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let visibleRatingCount = 0
  let ratingTotal = 0
  for (const entry of ratingCounts) {
    const count = entry._count._all
    distribution[entry.rating] = count
    visibleRatingCount += count
    ratingTotal += entry.rating * count
  }
  const distributionPercentages = Object.fromEntries(
    Object.entries(distribution).map(([rating, count]) => [
      rating,
      visibleRatingCount ? Math.round((count / visibleRatingCount) * 100) : 0,
    ]),
  )

  return res.json({
    totalReviews,
    pendingCount,
    lowRatingCount,
    overallRating: visibleRatingCount ? ratingTotal / visibleRatingCount : 0,
    ratingCount: visibleRatingCount,
    distribution,
    distributionPercentages,
    deliveryExperienceAverage: Number(deliveryAggregate._avg.deliveryRating || 0),
    deliveryRatingCount,
  })
}

exports.createReview = async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const orderItemId = body.orderItemId === undefined ? null : requiredString(body.orderItemId, 'orderItemId')
  const productId = orderItemId ? null : requiredString(body.productId, 'productId')
  const orderCode = orderItemId ? null : requiredString(body.orderCode, 'orderCode')
  const rating = Number(body.rating)
  const comment = requiredString(body.comment, 'comment')
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw httpError(400, 'rating must be an integer from 1 to 5')
  if (comment.length > 2000) throw httpError(400, 'Review comments must be 2,000 characters or fewer')
  const order = await prisma.order.findFirst({
    where: {
      customerId: req.user.id,
      orderStatus: 'DELIVERED',
      ...(orderItemId
        ? { items: { some: { id: orderItemId } } }
        : { orderCode, items: { some: { productId } } }),
    },
    include: {
      items: {
        where: orderItemId ? { id: orderItemId } : { productId },
        select: { id: true, productId: true },
        orderBy: { id: 'asc' },
      },
    },
  })
  if (!order) throw httpError(403, 'Reviews can only be submitted for products in your delivered orders')
  const orderItem = order.items[0]
  try {
    const review = await prisma.review.create({
      data: {
        orderItemId: orderItem.id,
        productId: orderItem.productId,
        userId: req.user.id,
        orderCode: order.orderCode,
        rating,
        comment,
        status: 'PENDING',
      },
    })
    return res.status(201).json({ review })
  } catch (error) {
    if (error.code === 'P2002') throw httpError(409, 'You have already reviewed this product for that order')
    if (error.code === 'P2003') throw httpError(404, 'Product not found')
    throw error
  }
}

exports.moderateReview = async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const data = {}
  if (body.status !== undefined) {
    const status = String(body.status).toUpperCase()
    if (!['PENDING', 'PUBLISHED', 'HIDDEN'].includes(status)) throw httpError(400, 'Invalid review status')
    data.status = status
  }
  if (body.adminReply !== undefined) {
    if (body.adminReply !== null && typeof body.adminReply !== 'string') throw httpError(400, 'adminReply must be a string or null')
    if (typeof body.adminReply === 'string' && body.adminReply.length > 2000) {
      throw httpError(400, 'adminReply must be 2,000 characters or fewer')
    }
    data.adminReply = body.adminReply
  }
  if (!Object.keys(data).length) throw httpError(400, 'Provide status or adminReply')
  try {
    return res.json({ review: await prisma.review.update({ where: { id: req.params.id }, data }) })
  } catch (error) {
    if (error.code === 'P2025') throw httpError(404, 'Review not found')
    throw error
  }
}

exports.deleteReview = async (req, res) => {
  try {
    await prisma.review.delete({ where: { id: req.params.id } })
    return res.json({ message: 'Review deleted' })
  } catch (error) {
    if (error.code === 'P2025') throw httpError(404, 'Review not found')
    throw error
  }
}

exports.createSupportTicket = async (req, res) => {
  const name = requiredString(req.body.name || (req.user && req.user.fullName), 'name')
  const email = requiredString(req.body.email || (req.user && req.user.email), 'email').toLowerCase()
  const phone = requiredString(req.body.phone || (req.user && req.user.phone), 'phone')
  const topic = requiredString(req.body.topic, 'topic')
  const initialMessage = requiredString(req.body.message, 'message')
  const ticketCode = `TKT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
  const ticket = await prisma.supportTicket.create({
    data: {
      ticketCode,
      userId: req.user ? req.user.id : null,
      name,
      email,
      phone,
      orderCode: typeof req.body.orderCode === 'string' ? req.body.orderCode.trim() : null,
      topic,
      messages: [{ sender: 'customer', message: initialMessage, createdAt: new Date().toISOString() }],
    },
  })
  return res.status(201).json({ ticket })
}

exports.listSupportTickets = async (req, res) => {
  const where = req.user.role === 'ADMIN' ? undefined : { userId: req.user.id }
  const tickets = await prisma.supportTicket.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  })
  return res.json({ tickets })
}

exports.updateSupportTicket = async (req, res) => {
  const existing = await prisma.supportTicket.findUnique({ where: { id: req.params.id } })
  if (!existing) throw httpError(404, 'Support ticket not found')
  if (req.user.role !== 'ADMIN' && existing.userId !== req.user.id) {
    throw httpError(404, 'Support ticket not found')
  }
  if (req.user.role !== 'ADMIN' && req.body.status !== undefined) {
    throw httpError(403, 'Only administrators can change ticket status')
  }
  const data = {}
  if (req.body.status !== undefined) {
    const status = String(req.body.status).toUpperCase()
    if (!['OPEN', 'IN_PROGRESS', 'RESOLVED'].includes(status)) throw httpError(400, 'Invalid support ticket status')
    data.status = status
  }
  if (req.body.message !== undefined) {
    const message = requiredString(req.body.message, 'message')
    const messages = Array.isArray(existing.messages) ? existing.messages : []
    data.messages = [...messages, {
      sender: req.user.role === 'ADMIN' ? 'support' : 'customer',
      message,
      createdAt: new Date().toISOString(),
    }]
  }
  if (!Object.keys(data).length) throw httpError(400, 'Provide a status or message')
  const result = await prisma.supportTicket.update({ where: { id: existing.id }, data })
  return res.json({ ticket: result })
}

exports.deleteSupportTicket = async (req, res) => {
  try {
    await prisma.supportTicket.delete({ where: { id: req.params.id } })
    return res.json({ message: 'Support ticket deleted' })
  } catch (error) {
    if (error.code === 'P2025') throw httpError(404, 'Support ticket not found')
    throw error
  }
}

exports.listNotifications = async (req, res) => {
  const notifications = await prisma.notification.findMany({ orderBy: { createdAt: 'desc' } })
  return res.json({ notifications })
}

exports.createNotification = async (req, res) => {
  const title = requiredString(req.body.title, 'title')
  const message = requiredString(req.body.message, 'message')
  const category = requiredString(req.body.category, 'category')
  const notification = await prisma.notification.create({
    data: {
      title,
      message,
      category,
      priority: typeof req.body.priority === 'string' ? req.body.priority : 'NORMAL',
      actionPath: typeof req.body.actionPath === 'string' ? req.body.actionPath : null,
    },
  })
  return res.status(201).json({ notification })
}

exports.markNotificationRead = async (req, res) => {
  try {
    const notification = await prisma.notification.update({ where: { id: req.params.id }, data: { isRead: true } })
    return res.json({ notification })
  } catch (error) {
    if (error.code === 'P2025') throw httpError(404, 'Notification not found')
    throw error
  }
}

exports.markAllNotificationsRead = async (req, res) => {
  const result = await prisma.notification.updateMany({ where: { isRead: false }, data: { isRead: true } })
  return res.json({ updated: result.count })
}

exports.deleteNotification = async (req, res) => {
  try {
    await prisma.notification.delete({ where: { id: req.params.id } })
    return res.json({ message: 'Notification deleted' })
  } catch (error) {
    if (error.code === 'P2025') throw httpError(404, 'Notification not found')
    throw error
  }
}

exports.publicSettings = async (req, res) => {
  const settings = await prisma.storeSetting.findFirst()
  if (!settings) throw httpError(404, 'Store settings have not been initialized')
  const paymentGateways = settings.paymentGateways && typeof settings.paymentGateways === 'object'
    ? Object.fromEntries(Object.entries(settings.paymentGateways).filter(([, value]) => typeof value === 'boolean'))
    : {}
  return res.json({
    settings: {
      id: settings.id,
      storeName: settings.storeName,
      tagline: settings.tagline,
      supportEmail: settings.supportEmail,
      supportPhone: settings.supportPhone,
      warehouseAddress: settings.warehouseAddress,
      logoUrl: settings.logoUrl,
      isStoreOpen: settings.isStoreOpen,
      maintenanceMessage: settings.maintenanceMessage,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
      standardFee: settings.standardFee,
      expressFee: settings.expressFee,
      minOrderAmount: settings.minOrderAmount,
      vatRate: settings.vatRate,
      requireDeliveryOtp: settings.requireDeliveryOtp,
      paymentGateways,
      timeSlots: settings.timeSlots,
    },
  })
}

exports.updateSettings = async (req, res) => {
  const fields = [
    'storeName', 'tagline', 'supportEmail', 'supportPhone', 'warehouseAddress', 'logoUrl',
    'isStoreOpen', 'maintenanceMessage', 'freeDeliveryThreshold', 'standardFee', 'expressFee',
    'minOrderAmount', 'vatRate', 'requireDeliveryOtp', 'paymentGateways', 'timeSlots',
  ]
  const data = {}
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) data[field] = req.body[field]
  }
  if (!Object.keys(data).length) throw httpError(400, 'Provide at least one setting to update')
  for (const field of ['freeDeliveryThreshold', 'standardFee', 'expressFee', 'minOrderAmount', 'vatRate']) {
    if (data[field] !== undefined && (!Number.isFinite(Number(data[field])) || Number(data[field]) < 0)) {
      throw httpError(400, `${field} must be a non-negative number`)
    }
  }
  for (const field of ['isStoreOpen', 'requireDeliveryOtp']) {
    if (data[field] !== undefined && typeof data[field] !== 'boolean') throw httpError(400, `${field} must be a boolean`)
  }
  for (const field of ['timeSlots']) {
    if (data[field] !== undefined && !Array.isArray(data[field])) throw httpError(400, `${field} must be an array`)
  }
  if (data.paymentGateways !== undefined &&
      (!data.paymentGateways || typeof data.paymentGateways !== 'object' || Array.isArray(data.paymentGateways))) {
    throw httpError(400, 'paymentGateways must be an object')
  }
  const current = await prisma.storeSetting.findFirst()
  if (!current) throw httpError(404, 'Store settings have not been initialized')
  const settings = await prisma.storeSetting.update({ where: { id: current.id }, data })
  await logAudit({
    req,
    user: req.user,
    action: 'UPDATE_SETTINGS',
    entity: 'StoreSetting',
    entityId: settings.id,
    details: `Updated store settings fields: ${Object.keys(data).join(', ')}.`,
  })
  return res.json({ settings })
}

function staffData(body, isNew, role) {
  const data = {}
  for (const field of ['fullName', 'email', 'phone', 'status', 'isOnline', 'vehicleType', 'plateNumber', 'assignedZone']) {
    if (Object.prototype.hasOwnProperty.call(body, field)) data[field] = body[field]
  }
  if (isNew) {
    data.fullName = requiredString(data.fullName, 'fullName')
    data.email = requiredString(data.email, 'email').toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw httpError(400, 'A valid email is required')
    const password = requiredString(body.password, 'password')
    if (password.length < 8) throw httpError(400, 'Password must be at least 8 characters')
    data.passwordHash = bcrypt.hashSync(password, 12)
    data.role = role
    delete data.status
  }
  if (data.status !== undefined && !['ACTIVE', 'SUSPENDED'].includes(String(data.status).toUpperCase())) {
    throw httpError(400, 'status must be ACTIVE or SUSPENDED')
  }
  if (data.status !== undefined) data.status = String(data.status).toUpperCase()
  if (data.isOnline !== undefined && typeof data.isOnline !== 'boolean') {
    throw httpError(400, 'isOnline must be a boolean')
  }
  if (!isNew && !Object.keys(data).length) throw httpError(400, 'Provide at least one user field to update')
  if (role === 'CUSTOMER') {
    delete data.isOnline
    delete data.vehicleType
    delete data.plateNumber
    delete data.assignedZone
  }
  return data
}

exports.listStaff = async (req, res) => {
  const role = req.params.group === 'customers' ? 'CUSTOMER' : 'DELIVERY'
  if (req.query.status && !['ACTIVE', 'SUSPENDED'].includes(String(req.query.status).toUpperCase())) {
    throw httpError(400, 'status must be ACTIVE or SUSPENDED')
  }
  const users = await prisma.user.findMany({
    where: { role, ...(req.query.status ? { status: String(req.query.status).toUpperCase() } : {}) },
    select: {
      id: true, fullName: true, email: true, phone: true, role: true, status: true,
      isOnline: true, vehicleType: true, plateNumber: true, assignedZone: true,
      rating: true, codCashHeld: true, loyaltyTier: true, createdAt: true,
      addresses: { select: { zone: true, street: true } },
      customerOrders: {
        where: { orderStatus: { not: 'CANCELED' } },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { orderCode: true, total: true, orderStatus: true, createdAt: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  })
  if (role !== 'CUSTOMER') return res.json({ users })

  const orderTotals = await prisma.order.groupBy({
    by: ['customerId'],
    where: { orderStatus: { not: 'CANCELED' } },
    _count: { _all: true },
    _sum: { total: true },
  })
  const totalsByCustomer = new Map(orderTotals.map((item) => [item.customerId, item]))
  const customers = users.map(({ customerOrders, ...user }) => {
    const totals = totalsByCustomer.get(user.id)
    return {
      ...user,
      orderCount: totals?._count._all || 0,
      totalSpent: totals?._sum.total || 0,
      recentOrders: customerOrders.map((order) => ({
        id: order.orderCode,
        date: order.createdAt,
        amount: order.total,
        status: order.orderStatus,
      })),
    }
  })
  return res.json({ users: customers })
}

exports.createStaff = async (req, res) => {
  const role = req.params.group === 'customers' ? 'CUSTOMER' : 'DELIVERY'
  try {
    const user = await prisma.user.create({
      data: staffData(req.body, true, role),
      select: { id: true, fullName: true, email: true, phone: true, role: true, status: true },
    })
    await logAudit({
      req,
      user: req.user,
      action: 'CREATE_USER',
      entity: 'User',
      entityId: user.id,
      details: `Created ${role.toLowerCase()} account for ${user.fullName}.`,
    })
    return res.status(201).json({ user })
  } catch (error) {
    if (error.code === 'P2002') throw httpError(409, 'An account with this email already exists')
    throw error
  }
}

exports.updateStaff = async (req, res) => {
  const role = req.params.group === 'customers' ? 'CUSTOMER' : 'DELIVERY'
  const data = staffData(req.body, false, role)
  const existing = await prisma.user.findFirst({
    where: { id: req.params.id, role },
    select: { id: true, fullName: true, status: true },
  })
  if (!existing) throw httpError(404, 'User not found')
  if (data.email !== undefined) {
    data.email = requiredString(data.email, 'email').toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw httpError(400, 'A valid email is required')
  }
  if (data.fullName !== undefined) data.fullName = requiredString(data.fullName, 'fullName')
  try {
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data,
      select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, isOnline: true, vehicleType: true, plateNumber: true, assignedZone: true },
    })
    const action = existing.status !== 'SUSPENDED' && user.status === 'SUSPENDED'
      ? 'SUSPEND_USER'
      : existing.status === 'SUSPENDED' && user.status === 'ACTIVE'
        ? 'RESTORE_USER'
        : 'UPDATE_USER'
    await logAudit({
      req,
      user: req.user,
      action,
      entity: 'User',
      entityId: user.id,
      details: `Updated ${role.toLowerCase()} account fields: ${Object.keys(data).join(', ')}.`,
    })
    return res.json({ user })
  } catch (error) {
    if (error.code === 'P2025') throw httpError(404, 'User not found')
    if (error.code === 'P2002') throw httpError(409, 'An account with this email already exists')
    throw error
  }
}

exports.deleteStaff = async (req, res) => {
  const role = req.params.group === 'customers' ? 'CUSTOMER' : 'DELIVERY'
  const user = await prisma.user.findFirst({ where: { id: req.params.id, role }, select: { id: true, fullName: true } })
  if (!user) throw httpError(404, 'User not found')
  try {
    await prisma.user.delete({ where: { id: user.id } })
    await logAudit({
      req,
      user: req.user,
      action: 'DELETE_USER',
      entity: 'User',
      entityId: user.id,
      details: `Deleted ${role.toLowerCase()} account for ${user.fullName}.`,
    })
    return res.json({ message: 'User deleted' })
  } catch (error) {
    if (error.code === 'P2003') throw httpError(409, 'This user has related records and cannot be deleted')
    throw error
  }
}
