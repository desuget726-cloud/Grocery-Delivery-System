const crypto = require('crypto')
const prisma = require('../config/prisma')
const { logAudit } = require('../utils/auditLogger')
const { httpError, positiveInteger, requiredString } = require('../utils/http')
const { couponDiscount, validateCouponEligibility } = require('../utils/coupon')

const orderStatusValues = ['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELED']
const orderStatusAliases = {
  PENDING: 'PLACED',
  CONFIRM: 'CONFIRMED',
  ON_THE_WAY: 'OUT_FOR_DELIVERY',
  ACCEPTED: 'CONFIRMED',
  PICKED_UP: 'PREPARING',
  CANCELLED: 'CANCELED',
}
const codMaxOrderTotal = Number(process.env.COD_MAX_ORDER_TOTAL || 5000)
if (!Number.isFinite(codMaxOrderTotal) || codMaxOrderTotal < 0) {
  throw new Error('COD_MAX_ORDER_TOTAL must be a non-negative number')
}

function normalizeOrderStatus(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw httpError(400, 'status is required')
  }
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, '_')
  const orderStatus = orderStatusAliases[normalized] || normalized
  if (!orderStatusValues.includes(orderStatus)) {
    throw httpError(400, `Invalid order status "${value}". Expected one of: ${orderStatusValues.join(', ')}`)
  }
  return orderStatus
}

function paymentMethod(value) {
  const methods = {
    TELEBIRR: 'TELEBIRR',
    'CBE BIRR': 'CBE_BIRR',
    CBE_BIRR: 'CBE_BIRR',
    CHAPA: 'CHAPA',
    'CHAPA CARD': 'CHAPA',
    COD: 'COD',
    'CASH ON DELIVERY': 'COD',
  }
  const method = methods[String(value || '').trim().toUpperCase()]
  if (!method) throw httpError(400, 'paymentMethod must be Telebirr, CBE Birr, Chapa, or COD')
  return method
}

function normalizedItems(bodyItems) {
  if (!Array.isArray(bodyItems) || bodyItems.length === 0) throw httpError(400, 'At least one order item is required')
  const quantities = new Map()
  for (const item of bodyItems) {
    const productId = item && (item.productId || item.id)
    if (typeof productId !== 'string' || !productId.trim()) throw httpError(400, 'Each item must include a productId')
    const qty = positiveInteger(item.qty ?? item.quantity, 'item quantity')
    quantities.set(productId, (quantities.get(productId) || 0) + qty)
  }
  return [...quantities.entries()].map(([productId, qty]) => ({ productId, qty }))
}

function orderCode() {
  return `GDS-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
}

function deliveryOtp() {
  return crypto.randomInt(1000, 10000).toString()
}

function withoutDeliveryOtp(order) {
  const { deliveryOtp: _deliveryOtp, ...safeOrder } = order
  return safeOrder
}

async function applyCoupon(tx, code, subtotal, userId) {
  if (!code) return { coupon: null, discount: 0, freeDelivery: false }
  const coupon = await tx.coupon.findUnique({ where: { code: String(code).trim().toUpperCase() } })
  await validateCouponEligibility(tx, coupon, subtotal, userId)
  const updated = await tx.coupon.updateMany({
    where: {
      id: coupon.id,
      isActive: true,
      ...(coupon.usageLimit === null ? {} : { usedCount: { lt: coupon.usageLimit } }),
    },
    data: { usedCount: { increment: 1 } },
  })
  if (updated.count !== 1) throw httpError(409, `Coupon ${coupon.code} usage limit has been reached.`)
  return {
    coupon,
    discount: couponDiscount(coupon, subtotal),
    freeDelivery: coupon.discountType === 'FREE_DELIVERY',
  }
}

exports.createOrder = async (req, res) => {
  const items = normalizedItems(req.body.items)
  const address = req.body.address && typeof req.body.address === 'object' ? req.body.address : {}
  const deliveryZone = requiredString(req.body.deliveryZone || address.zone, 'deliveryZone')
  const deliveryStreet = requiredString(req.body.deliveryStreet || address.street, 'deliveryStreet')
  const customerPhone = requiredString(req.body.customerPhone || address.phone || req.user.phone, 'customerPhone')
  const timeSlot = requiredString(req.body.timeSlot || req.body.deliverySlot, 'timeSlot')
  const method = paymentMethod(req.body.paymentMethod)
  if (method === 'CHAPA') {
    const chapaKey = process.env.CHAPA_SECRET_KEY?.trim()
    if (!chapaKey) {
      throw httpError(400, 'Chapa payments are not configured. Admin: set CHAPA_SECRET_KEY in the backend .env file.')
    }
    if (!/^CHASECK(?:_TEST)?-/.test(chapaKey)) {
      throw httpError(400, 'CHAPA_SECRET_KEY must be a Chapa Test Mode (CHASECK_TEST-...) or Live Mode (CHASECK-...) secret key.')
    }
  }

  const order = await prisma.$transaction(async (tx) => {
    const settings = await tx.storeSetting.findFirst()
    if (!settings) throw httpError(503, 'Store settings have not been initialized')
    if (!settings.isStoreOpen) throw httpError(409, 'The store is currently closed')
    const zone = await tx.deliveryZone.findFirst({
      where: { name: deliveryZone, isActive: true },
    })
    if (!zone) throw httpError(400, 'The selected delivery zone is unavailable')

    const itemRecords = []
    let subtotal = 0
    for (const item of items) {
      const changed = await tx.product.updateMany({
        where: { id: item.productId, isActive: true, stock: { gte: item.qty } },
        data: { stock: { decrement: item.qty } },
      })
      if (changed.count !== 1) {
        const product = await tx.product.findUnique({ where: { id: item.productId }, select: { name: true, stock: true } })
        if (!product) throw httpError(404, 'One or more products are unavailable')
        throw httpError(409, `Insufficient stock for ${product.name}`)
      }
      const product = await tx.product.findUnique({ where: { id: item.productId } })
      if (!product || !product.isActive) throw httpError(404, 'One or more products are unavailable')
      subtotal += Number(product.price) * item.qty
      itemRecords.push({
        productId: product.id,
        name: product.name,
        unit: product.unit,
        image: product.image,
        price: product.price,
        qty: item.qty,
      })
    }

    const minOrderAmount = Number(settings.minOrderAmount)
    if (subtotal < minOrderAmount) throw httpError(400, `The minimum order amount is ${minOrderAmount} ETB`)
    const couponCode = req.body.couponCode || req.body.promoCode
    const couponResult = await applyCoupon(tx, couponCode, subtotal, req.user.id)
    const threshold = Number(settings.freeDeliveryThreshold)
    const regularDeliveryFee = subtotal >= threshold ? 0 : Number(zone.deliveryFee)
    const deliveryFee = couponResult.freeDelivery ? 0 : regularDeliveryFee
    const discount = couponResult.discount
    const total = Math.max(0, subtotal - discount + deliveryFee)
    if (method === 'COD' && total > codMaxOrderTotal) {
      throw httpError(400, `Orders over ${codMaxOrderTotal.toLocaleString('en-US')} ETB require online payment via Chapa`)
    }
    const code = orderCode()
    const txRef = method === 'CHAPA' ? `GDS-${code}-${Date.now()}` : null
    const created = await tx.order.create({
      data: {
        orderCode: code,
        customerId: req.user.id,
        subtotal: subtotal.toFixed(2),
        discount: discount.toFixed(2),
        deliveryFee: deliveryFee.toFixed(2),
        total: total.toFixed(2),
        couponCode: couponResult.coupon ? couponResult.coupon.code : null,
        deliveryZone: zone.name,
        deliveryStreet,
        customerPhone,
        timeSlot,
        paymentMethod: method,
        paymentStatus: 'PENDING',
        orderStatus: 'PLACED',
        deliveryOtp: deliveryOtp(),
        items: { create: itemRecords },
      },
      include: { items: true, customer: { select: { id: true, fullName: true, email: true, phone: true } } },
    })

    if (couponResult.coupon) {
      await tx.couponRedemption.create({
        data: {
          couponId: couponResult.coupon.id,
          orderId: created.id,
          userId: req.user.id,
          discountAmount: (discount + Math.max(0, regularDeliveryFee - deliveryFee)).toFixed(2),
        },
      })
    }

    await tx.transaction.create({
      data: {
        txnCode: `TXN-${code}`,
        orderId: created.id,
        userId: req.user.id,
        method,
        amount: total.toFixed(2),
        status: method === 'COD' ? 'PENDING_COD' : 'PENDING',
        txRef,
      },
    })
    await tx.notification.create({
      data: {
        title: 'New order received',
        message: `${code} was placed for ${total.toFixed(2)} ETB.`,
        category: 'ORDER',
        priority: 'NORMAL',
        actionPath: '/admin/orders',
      },
    })
    return created
  }, { isolationLevel: 'Serializable' })

  await logAudit({
    req,
    user: req.user,
    action: 'PLACE_ORDER',
    entity: 'Order',
    entityId: order.id,
    details: `Placed order ${order.orderCode}.`,
  })
  return res.status(201).json({ order })
}

exports.myOrders = async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { customerId: req.user.id },
    include: {
      items: {
        include: {
          reviews: { where: { userId: req.user.id }, select: { id: true, rating: true, comment: true, status: true } },
        },
      },
      rider: { select: { id: true, fullName: true, phone: true, rating: true } },
      transactions: true,
    },
    orderBy: { createdAt: 'desc' },
  })
  return res.json({
    orders: orders.map((order) => ({
      ...order,
      rider: order.rider ? { ...order.rider, name: order.rider.fullName } : null,
    })),
  })
}

exports.submitOrderReviews = async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const submissions = body.items === undefined ? [] : body.items
  if (!Array.isArray(submissions)) throw httpError(400, 'items must be an array')

  const normalizedReviews = submissions.map((submission) => {
    if (!submission || typeof submission !== 'object' || Array.isArray(submission)) {
      throw httpError(400, 'Each item review must be an object')
    }
    const orderItemId = requiredString(submission.orderItemId, 'orderItemId')
    const rating = Number(submission.rating)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw httpError(400, 'Each item rating must be an integer from 1 to 5')
    }
    const comment = requiredString(submission.comment, 'comment')
    if (comment.length > 2000) throw httpError(400, 'Review comments must be 2,000 characters or fewer')
    return { orderItemId, rating, comment }
  })
  if (new Set(normalizedReviews.map((review) => review.orderItemId)).size !== normalizedReviews.length) {
    throw httpError(400, 'An order item can only be reviewed once per submission')
  }

  const deliveryRating = body.deliveryRating === undefined || body.deliveryRating === null
    ? null
    : Number(body.deliveryRating)
  if (deliveryRating !== null && (!Number.isInteger(deliveryRating) || deliveryRating < 1 || deliveryRating > 5)) {
    throw httpError(400, 'deliveryRating must be an integer from 1 to 5')
  }
  if (!normalizedReviews.length && deliveryRating === null) {
    throw httpError(400, 'Provide at least one product review or delivery rating')
  }

  let order
  try {
    order = await prisma.$transaction(async (tx) => {
      const existing = await tx.order.findFirst({
        where: {
          id: req.params.id,
          customerId: req.user.id,
          orderStatus: 'DELIVERED',
        },
        include: {
          items: {
            include: { reviews: { where: { userId: req.user.id }, select: { id: true } } },
          },
        },
      })
      if (!existing) throw httpError(404, 'Delivered order not found')

      const itemsById = new Map(existing.items.map((item) => [item.id, item]))
      for (const submission of normalizedReviews) {
        const item = itemsById.get(submission.orderItemId)
        if (!item) throw httpError(400, 'A reviewed item does not belong to this order')
        if (item.reviews.length) throw httpError(409, 'You have already reviewed one of these order items')
        await tx.review.create({
          data: {
            orderItemId: item.id,
            productId: item.productId,
            userId: req.user.id,
            orderCode: existing.orderCode,
            rating: submission.rating,
            comment: submission.comment,
            status: 'PENDING',
          },
        })
      }

      if (deliveryRating !== null) {
        if (existing.deliveryRating !== null) throw httpError(409, 'You have already rated this delivery')
        const updated = await tx.order.updateMany({
          where: { id: existing.id, orderStatus: 'DELIVERED', deliveryRating: null },
          data: { deliveryRating, deliveryRatedAt: new Date() },
        })
        if (updated.count !== 1) throw httpError(409, 'This delivery has already been rated')
      }

      return tx.order.findUnique({
        where: { id: existing.id },
        include: {
          items: {
            include: {
              reviews: { where: { userId: req.user.id }, select: { id: true, rating: true, comment: true, status: true } },
            },
          },
          rider: { select: { id: true, fullName: true, phone: true, rating: true } },
          transactions: true,
        },
      })
    }, { isolationLevel: 'Serializable' })
  } catch (error) {
    if (error?.code === 'P2002' || error?.code === 'P2034') {
      throw httpError(409, 'The review was submitted concurrently; refresh your order and try again')
    }
    throw error
  }

  await logAudit({
    req,
    user: req.user,
    action: 'SUBMIT_ORDER_REVIEWS',
    entity: 'Order',
    entityId: order.id,
    details: `Submitted product or delivery feedback for ${order.orderCode}.`,
  })
  return res.json({ order })
}

exports.cancelOrder = async (req, res) => {
  const order = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findFirst({
      where: { id: req.params.id, customerId: req.user.id },
      include: { items: true, transactions: true },
    })
    if (!existing) throw httpError(404, 'Order not found')
    if (!['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED'].includes(existing.orderStatus)) {
      throw httpError(409, 'This order can no longer be canceled')
    }
    if (existing.paymentStatus === 'PAID') {
      throw httpError(409, 'Paid orders require payment refund processing before cancellation')
    }
    if (existing.transactions.some((transaction) =>
      transaction.method === 'CHAPA' && transaction.txRef && transaction.status === 'PENDING')) {
      throw httpError(409, 'A Chapa payment is in progress; verify or resolve it before canceling')
    }
    const updated = await tx.order.updateMany({
      where: {
        id: existing.id,
        orderStatus: { in: ['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED'] },
        paymentStatus: { not: 'PAID' },
      },
      data: { orderStatus: 'CANCELED', paymentStatus: 'FAILED', canceledAt: new Date() },
    })
    if (updated.count !== 1) throw httpError(409, 'Order status changed; refresh and try again')
    await tx.transaction.updateMany({
      where: { orderId: existing.id, status: { in: ['PENDING', 'PENDING_COD'] } },
      data: { status: 'FAILED' },
    })
    for (const item of existing.items) {
      await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.qty } } })
    }
    if (existing.couponCode) {
      await tx.coupon.updateMany({
        where: { code: existing.couponCode, usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      })
    }
    await tx.notification.create({
      data: {
        title: 'Order canceled',
        message: `${existing.orderCode} was canceled by the customer.`,
        category: 'ORDER',
        actionPath: '/admin/orders',
      },
    })
    return tx.order.findUnique({ where: { id: existing.id }, include: { items: true } })
  })
  await logAudit({
    req,
    user: req.user,
    action: 'CANCEL_ORDER',
    entity: 'Order',
    entityId: order.id,
    details: `Canceled order ${order.orderCode}.`,
  })
  return res.json({ order })
}

exports.listOrders = async (req, res) => {
  const where = {}
  if (req.query.status) {
    where.orderStatus = String(req.query.status).toUpperCase()
    if (!['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELED'].includes(where.orderStatus)) {
      throw httpError(400, 'Invalid order status')
    }
  }
  if (req.query.search) {
    where.OR = [
      { orderCode: { contains: String(req.query.search), mode: 'insensitive' } },
      { customer: { fullName: { contains: String(req.query.search), mode: 'insensitive' } } },
      { customer: { email: { contains: String(req.query.search), mode: 'insensitive' } } },
    ]
  }
  const orders = await prisma.order.findMany({
    where,
    include: {
      items: true,
      customer: { select: { id: true, fullName: true, email: true, phone: true } },
      rider: { select: { id: true, fullName: true, phone: true } },
      transactions: true,
    },
    orderBy: { createdAt: 'desc' },
  })
  return res.json({ orders: orders.map(({ deliveryOtp, ...order }) => order) })
}

exports.updateOrderStatus = async (req, res) => {
  const body = req.body || {}
  const orderStatus = normalizeOrderStatus(body.status ?? body.orderStatus)
  const { existing, order } = await prisma.$transaction(async (tx) => {
    const current = await tx.order.findUnique({
      where: { id: req.params.id },
      include: { items: true, transactions: true },
    })
    if (!current) throw httpError(404, 'Order not found')
    if (current.orderStatus === orderStatus) throw httpError(409, 'Order is already in this status')
    const transitions = {
      PLACED: ['CONFIRMED', 'CANCELED'],
      CONFIRMED: ['PREPARING', 'CANCELED'],
      PREPARING: ['OUT_FOR_DELIVERY', 'CANCELED'],
      PACKED: ['OUT_FOR_DELIVERY', 'CANCELED'],
      OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELED'],
    }
    if (!(transitions[current.orderStatus] || []).includes(orderStatus)) {
      throw httpError(409, `Cannot change an order from ${current.orderStatus} to ${orderStatus}`)
    }
    if (orderStatus === 'OUT_FOR_DELIVERY' && !current.riderId) {
      throw httpError(409, 'Assign a rider before moving this order out for delivery')
    }
    if (orderStatus === 'DELIVERED' && current.paymentMethod === 'COD' && current.paymentStatus !== 'PAID') {
      throw httpError(409, 'Collect the COD cash before marking this order delivered')
    }
    if (orderStatus === 'CANCELED' && current.paymentStatus === 'PAID') {
      throw httpError(409, 'Paid orders require payment refund processing before cancellation')
    }
    if (orderStatus === 'CANCELED' && current.transactions.some((transaction) =>
      transaction.method === 'CHAPA' && transaction.txRef && transaction.status === 'PENDING')) {
      throw httpError(409, 'A Chapa payment is in progress; verify or resolve it before canceling')
    }
    const now = new Date()
    const changed = await tx.order.updateMany({
      where: {
        id: current.id,
        orderStatus: current.orderStatus,
        ...(orderStatus === 'CANCELED' ? { paymentStatus: { not: 'PAID' } } : {}),
      },
      data: {
        orderStatus,
        ...(orderStatus === 'OUT_FOR_DELIVERY' && !/^\d{4}$/.test(current.deliveryOtp)
          ? { deliveryOtp: deliveryOtp() }
          : {}),
        ...(orderStatus === 'DELIVERED' ? { deliveredAt: now } : {}),
        ...(orderStatus === 'CANCELED' ? { paymentStatus: 'FAILED', canceledAt: now } : {}),
      },
    })
    if (!changed.count) throw httpError(409, 'Order status changed; refresh and try again')
    if (orderStatus === 'CANCELED') {
      for (const item of current.items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.qty } },
        })
      }
      await tx.transaction.updateMany({
        where: { orderId: current.id, status: { in: ['PENDING', 'PENDING_COD'] } },
        data: { status: 'FAILED' },
      })
      if (current.couponCode) {
        await tx.coupon.updateMany({
          where: { code: current.couponCode, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 } },
        })
      }
    }
    const updatedOrder = await tx.order.findUnique({
      where: { id: current.id },
      include: {
        items: true,
        customer: { select: { id: true, fullName: true, email: true } },
        rider: { select: { id: true, fullName: true, phone: true } },
      },
    })
    return { existing: current, order: updatedOrder }
  })
  await logAudit({
    req,
    user: req.user,
    action: 'UPDATE_ORDER_STATUS',
    entity: 'Order',
    entityId: order.id,
    details: `Changed order ${order.orderCode} status from ${existing.orderStatus} to ${orderStatus}.`,
  })
  return res.json({ order: withoutDeliveryOtp(order) })
}

exports.collectCodCash = async (req, res) => {
  const order = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: req.params.id },
      select: { id: true, orderCode: true, paymentMethod: true, paymentStatus: true, orderStatus: true, total: true, riderId: true },
    })
    if (!existing) throw httpError(404, 'Order not found')
    if (existing.paymentMethod !== 'COD') throw httpError(409, 'Only COD orders can be settled with cash')
    if (existing.orderStatus !== 'OUT_FOR_DELIVERY') {
      throw httpError(409, 'COD cash can only be collected for an order out for delivery')
    }
    if (!['PENDING', 'PENDING_COD'].includes(existing.paymentStatus)) {
      throw httpError(409, 'COD payment is no longer pending')
    }
    const paidAt = new Date()
    const changed = await tx.order.updateMany({
      where: {
        id: existing.id,
        paymentMethod: 'COD',
        paymentStatus: { in: ['PENDING', 'PENDING_COD'] },
        orderStatus: 'OUT_FOR_DELIVERY',
      },
      data: { paymentStatus: 'PAID', orderStatus: 'DELIVERED', deliveredAt: paidAt, paidAt },
    })
    if (changed.count !== 1) throw httpError(409, 'Order status changed; refresh and try again')
    const settled = await tx.transaction.updateMany({
      where: { orderId: existing.id, method: 'COD', status: 'PENDING_COD' },
      data: { status: 'PAID' },
    })
    if (settled.count !== 1) throw httpError(409, 'COD payment record is missing or already settled')
    if (existing.riderId) {
      await tx.user.update({
        where: { id: existing.riderId },
        data: { codCashHeld: { increment: existing.total } },
      })
    }
    await tx.notification.create({
      data: {
        title: 'COD cash collected',
        message: `${existing.orderCode} was delivered and ${Number(existing.total).toFixed(2)} ETB cash was collected.`,
        category: 'PAYMENT',
        actionPath: '/admin/orders',
      },
    })
    const updatedOrder = await tx.order.findUnique({
      where: { id: existing.id },
      include: {
        items: true,
        customer: { select: { id: true, fullName: true, email: true, phone: true } },
        rider: { select: { id: true, fullName: true, phone: true } },
        transactions: true,
      },
    })
    if (!updatedOrder) throw httpError(500, 'Settled order could not be loaded')
    await logAudit({
      req,
      user: req.user,
      action: 'COLLECT_COD_CASH',
      entity: 'Order',
      entityId: updatedOrder.id,
      details: `Collected ${Number(existing.total).toFixed(2)} ETB COD cash and delivered order ${existing.orderCode}.`,
      client: tx,
      throwOnError: true,
    })
    return updatedOrder
  })
  return res.json({ order: withoutDeliveryOtp(order) })
}

exports.assignRider = async (req, res) => {
  const body = req.body || {}
  const hasRiderId = Object.prototype.hasOwnProperty.call(body, 'riderId')
  const riderIdValue = hasRiderId
    ? body.riderId
    : [body.deliveryId, body.driverId, body.userId].find((value) => typeof value === 'string' && value.trim())
  const riderId = riderIdValue === null ? null : requiredString(riderIdValue, 'riderId')
  const rider = riderId
    ? await prisma.user.findFirst({ where: { id: riderId, role: 'DELIVERY', status: 'ACTIVE' } })
    : null
  if (riderId && !rider) throw httpError(404, 'Active delivery staff member not found')
  const existing = await prisma.order.findUnique({
    where: { id: req.params.id },
    select: { orderStatus: true, riderId: true },
  })
  if (!existing) throw httpError(404, 'Order not found')
  const assignableStatuses = ['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED']
  if (!assignableStatuses.includes(existing.orderStatus)) {
    throw httpError(409, 'Only active or delivered orders can be assigned to a delivery rider')
  }
  await prisma.$transaction(async (tx) => {
    const changed = await tx.order.updateMany({
      where: {
        id: req.params.id,
        orderStatus: { in: assignableStatuses },
        riderId: existing.riderId,
      },
      data: { riderId },
    })
    if (!changed.count) throw httpError(409, 'Order was not found or is no longer assignable')
    if (existing.riderId && existing.riderId !== riderId) {
      await tx.deliveryAssignment.updateMany({
        where: { orderId: req.params.id, riderId: existing.riderId, unassignedAt: null },
        data: { unassignedAt: new Date() },
      })
    }
    if (riderId && existing.riderId !== riderId) {
      await tx.deliveryAssignment.create({
        data: { orderId: req.params.id, riderId },
      })
    }
  })
  const order = await prisma.order.findUnique({
    where: { id: req.params.id },
    include: { rider: { select: { id: true, fullName: true, phone: true } }, items: true },
  })
  await logAudit({
    req,
    user: req.user,
    action: 'ASSIGN_RIDER',
    entity: 'Order',
    entityId: order.id,
    details: rider
      ? `Assigned ${rider.fullName} to order ${order.orderCode}.`
      : `Unassigned the delivery rider from order ${order.orderCode}.`,
  })
  return res.json({ order: withoutDeliveryOtp(order) })
}

exports.deliveryDashboard = async (req, res) => {
  const [user, orders] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.user.id }, select: { isOnline: true, codCashHeld: true, assignedZone: true } }),
    prisma.order.findMany({
      where: { riderId: req.user.id },
      include: { items: true, customer: { select: { id: true, fullName: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
    }),
  ])
  return res.json({
    availability: user.isOnline,
    codCashHeld: user.codCashHeld,
    assignedZone: user.assignedZone,
    activeOrders: orders
      .filter((order) => !['DELIVERED', 'CANCELED'].includes(order.orderStatus))
      .map(withoutDeliveryOtp),
    completedOrders: orders
      .filter((order) => order.orderStatus === 'DELIVERED')
      .map(withoutDeliveryOtp),
  })
}

exports.deliveryAuditLogs = async (req, res) => {
  const page = Number(req.query.page || 1)
  const requestedLimit = Number(req.query.limit || 20)
  if (!Number.isInteger(page) || page < 1) throw httpError(400, 'page must be a positive integer')
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
    throw httpError(400, 'limit must be a positive integer')
  }
  const limit = Math.min(requestedLimit, 100)
  const dateFrom = req.query.from ? new Date(String(req.query.from)) : null
  if (dateFrom && Number.isNaN(dateFrom.getTime())) throw httpError(400, 'from must be a valid date')

  const baseWhere = {
    actorId: req.user.id,
    ...(dateFrom ? { createdAt: { gte: dateFrom } } : {}),
  }
  const filters = []
  const requestedRole = String(req.query.role || '').toUpperCase()
  if (requestedRole) {
    if (!['ADMIN', 'DELIVERY', 'CUSTOMER'].includes(requestedRole)) throw httpError(400, 'Invalid role filter')
    filters.push({ actorRole: { equals: requestedRole, mode: 'insensitive' } })
  }

  const authAction = {
    OR: ['LOGIN', 'LOGOUT', 'PASSWORD', 'AUTH', 'SECURITY', 'RESET'].map((term) => ({
      action: { contains: term, mode: 'insensitive' },
    })),
  }
  const category = String(req.query.category || '')
  const categoryFilters = {
    Auth: authAction,
    Orders: { entity: { contains: 'Order', mode: 'insensitive' } },
    Products: {
      OR: ['Product', 'Inventory', 'Category'].map((entity) => ({
        entity: { contains: entity, mode: 'insensitive' },
      })),
    },
    Users: {
      AND: [
        {
          OR: ['User', 'Customer', 'Delivery', 'Staff', 'Account'].map((entity) => ({
            entity: { contains: entity, mode: 'insensitive' },
          })),
        },
        { NOT: authAction },
      ],
    },
    Settings: {
      OR: ['Setting', 'Coupon'].map((entity) => ({
        entity: { contains: entity, mode: 'insensitive' },
      })),
    },
  }
  if (category && category !== 'All') {
    if (!categoryFilters[category]) throw httpError(400, 'Invalid category filter')
    filters.push(categoryFilters[category])
  }

  const search = String(req.query.search || '').trim()
  if (search) {
    if (search.length > 120) throw httpError(400, 'search must be 120 characters or fewer')
    filters.push({
      OR: [
        { actorName: { contains: search, mode: 'insensitive' } },
        { action: { contains: search, mode: 'insensitive' } },
        { entity: { contains: search, mode: 'insensitive' } },
        { entityId: { contains: search, mode: 'insensitive' } },
        { details: { contains: search, mode: 'insensitive' } },
        { actor: { is: { email: { contains: search, mode: 'insensitive' } } } },
      ],
    })
  }

  const where = filters.length ? { AND: [baseWhere, ...filters] } : baseWhere
  const [total, logs, authCount, adminStaffCount, catalogOrderCount, summaryTotal] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      include: { actor: { select: { email: true } } },
    }),
    prisma.auditLog.count({ where: { ...baseWhere, ...authAction } }),
    prisma.auditLog.count({ where: { ...baseWhere, actorRole: 'DELIVERY' } }),
    prisma.auditLog.count({
      where: {
        ...baseWhere,
        entity: { in: ['Order', 'Product', 'Inventory', 'Category', 'StoreSetting', 'Coupon'] },
      },
    }),
    prisma.auditLog.count({ where: baseWhere }),
  ])
  return res.json({
    logs,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    summary: {
      total: summaryTotal,
      auth: authCount,
      adminStaff: adminStaffCount,
      catalogOrder: catalogOrderCount,
    },
  })
}

exports.updateAvailability = async (req, res) => {
  if (typeof req.body.isOnline !== 'boolean') throw httpError(400, 'isOnline must be a boolean')
  const user = await prisma.user.update({
    where: { id: req.user.id },
    data: { isOnline: req.body.isOnline },
    select: { id: true, isOnline: true },
  })
  await logAudit({
    req,
    user: req.user,
    action: 'UPDATE_DELIVERY_AVAILABILITY',
    entity: 'User',
    entityId: user.id,
    details: `Delivery staff availability set to ${user.isOnline ? 'online' : 'offline'}.`,
  })
  return res.json({ user })
}

exports.advanceDelivery = async (req, res) => {
  const body = req.body || {}
  const requestedStatus = body.status ?? body.nextStatus
  const nextStatus = typeof requestedStatus === 'string' && !requestedStatus.trim()
    ? ''
    : requestedStatus == null
      ? ''
      : normalizeOrderStatus(requestedStatus)
  const transitions = { PLACED: 'CONFIRMED', CONFIRMED: 'PREPARING', PREPARING: 'OUT_FOR_DELIVERY', PACKED: 'OUT_FOR_DELIVERY' }
  const requested = nextStatus || undefined
  const order = await prisma.order.findFirst({ where: { id: req.params.id, riderId: req.user.id } })
  if (!order) throw httpError(404, 'Assigned order not found')
  const target = requested || transitions[order.orderStatus]
  if (!target || transitions[order.orderStatus] !== target) {
    throw httpError(409, `Cannot advance an order from ${order.orderStatus}`)
  }
  const result = await prisma.order.updateMany({
    where: { id: order.id, riderId: req.user.id, orderStatus: order.orderStatus },
    data: {
      orderStatus: target,
      ...(target === 'OUT_FOR_DELIVERY' && !/^\d{4}$/.test(order.deliveryOtp)
        ? { deliveryOtp: deliveryOtp() }
        : {}),
    },
  })
  if (result.count !== 1) throw httpError(409, 'Order status changed; refresh and try again')
  const updatedOrder = await prisma.order.findUnique({ where: { id: order.id }, include: { items: true } })
  await logAudit({
    req,
    user: req.user,
    action: 'UPDATE_DELIVERY_STATUS',
    entity: 'Order',
    entityId: updatedOrder.id,
    details: `Advanced order ${updatedOrder.orderCode} to ${target}.`,
  })
  return res.json({ order: withoutDeliveryOtp(updatedOrder) })
}

exports.declineDelivery = async (req, res) => {
  await prisma.$transaction(async (tx) => {
    const result = await tx.order.updateMany({
      where: { id: req.params.id, riderId: req.user.id, orderStatus: 'PLACED' },
      data: { riderId: null },
    })
    if (result.count !== 1) throw httpError(409, 'Only newly assigned orders can be declined')
    await tx.deliveryAssignment.updateMany({
      where: { orderId: req.params.id, riderId: req.user.id, unassignedAt: null },
      data: { unassignedAt: new Date() },
    })
  })
  await logAudit({
    req,
    user: req.user,
    action: 'DECLINE_DELIVERY',
    entity: 'Order',
    entityId: req.params.id,
    details: `Declined delivery assignment for order ${req.params.id}.`,
  })
  return res.json({ message: 'Order assignment declined' })
}

exports.completeDelivery = async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {}
  const submittedOtp = body.deliveryOtp ?? body.otp
  const otp = typeof submittedOtp === 'string'
    ? submittedOtp.trim()
    : Number.isInteger(submittedOtp)
      ? String(submittedOtp)
      : ''
  if (!/^\d{4}$/.test(otp)) throw httpError(400, 'deliveryOtp must be a four-digit code')
  try {
    const order = await prisma.$transaction(async (tx) => {
      const existing = await tx.order.findFirst({
        where: { id: req.params.id, riderId: req.user.id },
        include: { items: true },
      })
      if (!existing) throw httpError(404, 'Assigned order not found')
      if (existing.orderStatus !== 'OUT_FOR_DELIVERY') throw httpError(409, 'Order must be out for delivery before completion')
      if (typeof existing.deliveryOtp !== 'string' || !/^\d{4}$/.test(existing.deliveryOtp)) {
        throw httpError(400, 'This order does not have a valid delivery OTP')
      }
      if (existing.deliveryOtp !== otp) throw httpError(400, 'Delivery OTP is incorrect')
      const verifiedItemIds = body.verifiedItemIds
      if (
        existing.items.length === 0
        || !Array.isArray(verifiedItemIds)
        || verifiedItemIds.length !== existing.items.length
        || verifiedItemIds.some((id) => typeof id !== 'string')
        || existing.items.some((item) => !verifiedItemIds.includes(item.id))
      ) {
        throw httpError(400, 'Verify every grocery item before completing delivery')
      }
      if (existing.paymentMethod === 'COD' && body.cashCollected !== true) {
        throw httpError(400, 'Confirm that the COD cash was collected')
      }
      if (existing.paymentMethod === 'COD' && !['PENDING', 'PENDING_COD'].includes(existing.paymentStatus)) {
        throw httpError(409, 'COD payment is no longer pending')
      }
      const paidAt = existing.paymentMethod === 'COD' ? new Date() : undefined
      const changed = await tx.order.updateMany({
        where: { id: existing.id, riderId: req.user.id, orderStatus: 'OUT_FOR_DELIVERY', deliveryOtp: otp },
        data: {
          orderStatus: 'DELIVERED',
          deliveredAt: new Date(),
          paymentStatus: existing.paymentMethod === 'COD' ? 'PAID' : existing.paymentStatus,
          ...(paidAt ? { paidAt } : {}),
          deliveryNote: typeof body.note === 'string' ? body.note.trim() : existing.deliveryNote,
        },
      })
      if (changed.count !== 1) throw httpError(409, 'Order status changed; refresh and try again')
      if (existing.paymentMethod === 'COD') {
        await tx.user.update({ where: { id: req.user.id }, data: { codCashHeld: { increment: existing.total } } })
        const settledTransactions = await tx.transaction.updateMany({
          where: { orderId: existing.id, status: 'PENDING_COD' },
          data: { status: 'PAID' },
        })
        if (settledTransactions.count !== 1) {
          throw httpError(409, 'COD payment record is missing or already settled')
        }
      }
      await tx.notification.create({
        data: {
          title: 'Order delivered',
          message: `${existing.orderCode} was delivered successfully.`,
          category: 'ORDER',
          actionPath: '/admin/orders',
        },
      })
      const deliveredOrder = await tx.order.findUnique({
        where: { id: existing.id },
        include: { items: true },
      })
      if (!deliveredOrder) throw httpError(500, 'Delivered order could not be loaded')
      await logAudit({
        req,
        user: req.user,
        action: 'COMPLETE_DELIVERY',
        entity: 'Order',
        entityId: deliveredOrder.id,
        details: `Completed order ${deliveredOrder.orderCode}.`,
        client: tx,
        throwOnError: true,
      })
      return deliveredOrder
    })
    return res.status(200).json({ order: withoutDeliveryOtp(order) })
  } catch (error) {
    if (!Number.isInteger(error?.status) || error.status >= 500) {
      console.error(`Failed to complete delivery for order ${req.params.id}:`, error)
    }
    throw error
  }
}

exports.reportDeliveryIssue = async (req, res) => {
  const issueReport = requiredString(req.body.issue || req.body.reason, 'issue')
  const result = await prisma.order.updateMany({
    where: { id: req.params.id, riderId: req.user.id, orderStatus: { notIn: ['DELIVERED', 'CANCELED'] } },
    data: { issueReport, issueReportedAt: new Date() },
  })
  if (!result.count) throw httpError(404, 'Active assigned order not found')
  await logAudit({
    req,
    user: req.user,
    action: 'REPORT_DELIVERY_ISSUE',
    entity: 'Order',
    entityId: req.params.id,
    details: `Reported a delivery issue for order ${req.params.id}.`,
  })
  await prisma.notification.create({
    data: {
      title: 'Delivery issue reported',
      message: `Order ${req.params.id}: ${issueReport}`,
      category: 'ORDER',
      priority: 'HIGH',
      actionPath: '/admin/orders',
    },
  })
  return res.json({ message: 'Delivery issue reported' })
}
