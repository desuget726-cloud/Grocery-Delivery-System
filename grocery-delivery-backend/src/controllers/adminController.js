const prisma = require('../config/prisma')
const { httpError } = require('../utils/http')

exports.dashboard = async (req, res) => {
  const recentProductWindow = new Date()
  recentProductWindow.setUTCHours(0, 0, 0, 0)
  recentProductWindow.setUTCDate(recentProductWindow.getUTCDate() - 6)
  const [customers, deliveryStaff, orders, pendingOrders, stockCandidates, paidRevenue, recentOrders, recentTransactions, topSellingItems, orderStatuses, codCashPending, codCashCollected] = await Promise.all([
    prisma.user.count({ where: { role: 'CUSTOMER' } }),
    prisma.user.count({ where: { role: 'DELIVERY', status: 'ACTIVE' } }),
    prisma.order.count(),
    prisma.order.count({ where: { orderStatus: { in: ['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY'] } } }),
    prisma.product.findMany({ where: { isActive: true }, select: { stock: true, lowStockThreshold: true } }),
    prisma.transaction.aggregate({ where: { status: 'PAID' }, _sum: { amount: true } }),
    prisma.order.findMany({
      take: 100,
      orderBy: { createdAt: 'desc' },
      include: { customer: { select: { id: true, fullName: true } }, items: true },
    }),
    prisma.transaction.findMany({
      where: { status: 'PAID' },
      take: 16,
      orderBy: { createdAt: 'desc' },
      include: { order: { select: { orderCode: true } } },
    }),
    prisma.orderItem.groupBy({
      by: ['productId'],
      where: {
        order: {
          is: {
            orderStatus: { not: 'CANCELED' },
            createdAt: { gte: recentProductWindow },
          },
        },
      },
      _sum: { qty: true },
      orderBy: { _sum: { qty: 'desc' } },
      take: 8,
    }),
    prisma.order.groupBy({ by: ['orderStatus'], _count: { _all: true } }),
    prisma.order.aggregate({
      where: {
        paymentMethod: 'COD',
        paymentStatus: { not: 'PAID' },
        orderStatus: { notIn: ['DELIVERED', 'CANCELED'] },
      },
      _sum: { total: true },
    }),
    prisma.order.aggregate({
      where: { paymentMethod: 'COD', paymentStatus: 'PAID', orderStatus: 'DELIVERED' },
      _sum: { total: true },
    }),
  ])
  const products = topSellingItems.length
    ? await prisma.product.findMany({
      where: { id: { in: topSellingItems.map((item) => item.productId) } },
      select: { id: true, name: true, image: true },
    })
    : []
  const productsById = new Map(products.map((product) => [product.id, product]))
  return res.json({
    kpis: {
      customers,
      deliveryStaff,
      orders,
      pendingOrders,
      lowStockProducts: stockCandidates.filter((product) => product.stock <= product.lowStockThreshold).length,
      revenue: paidRevenue._sum.amount || 0,
    },
    recentOrders: recentOrders.map(({ deliveryOtp, ...order }) => order),
    recentTransactions,
    topSellingProducts: topSellingItems.flatMap((item) => {
      const product = productsById.get(item.productId)
      return product ? [{ ...product, itemsSold: item._sum.qty || 0 }] : []
    }),
    orderStatusCounts: Object.fromEntries(
      orderStatuses.map(({ orderStatus, _count }) => [orderStatus, _count._all]),
    ),
    codReconciliation: {
      pendingCollection: Number(codCashPending._sum.total || 0),
      collected: Number(codCashCollected._sum.total || 0),
    },
  })
}

exports.weeklyRevenue = async (req, res) => {
  const period = String(req.query.period || 'week').toLowerCase()
  if (!['week', 'month', 'year'].includes(period)) {
    throw httpError(400, 'period must be week, month, or year')
  }
  if (period !== 'week') {
    const now = new Date()
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const start = period === 'month'
      ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
      : new Date(Date.UTC(today.getUTCFullYear(), 0, 1))
    const end = new Date(today)
    end.setUTCDate(end.getUTCDate() + 1)
    const range = { gte: start, lt: end }
    const [transactions, orders] = await Promise.all([
      prisma.transaction.findMany({
        where: { status: 'PAID', createdAt: range },
        select: { amount: true, createdAt: true },
      }),
      prisma.order.findMany({
        where: { createdAt: range },
        select: { createdAt: true, orderStatus: true },
      }),
    ])
    const bucketCount = period === 'month' ? today.getUTCDate() : today.getUTCMonth() + 1
    const values = new Map()
    for (let offset = 0; offset < bucketCount; offset += 1) {
      const date = period === 'month'
        ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), offset + 1))
        : new Date(Date.UTC(today.getUTCFullYear(), offset, 1))
      const key = date.toISOString().slice(0, period === 'year' ? 7 : 10)
      values.set(key, {
        date: period === 'year' ? `${key}-01` : key,
        revenue: 0,
        orders: 0,
        pendingOrders: 0,
      })
    }
    const bucketKey = (date) => date.toISOString().slice(0, period === 'year' ? 7 : 10)
    for (const transaction of transactions) {
      const bucket = values.get(bucketKey(transaction.createdAt))
      if (bucket) bucket.revenue += Number(transaction.amount)
    }
    for (const order of orders) {
      const bucket = values.get(bucketKey(order.createdAt))
      if (!bucket) continue
      bucket.orders += 1
      if (['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY'].includes(order.orderStatus)) {
        bucket.pendingOrders += 1
      }
    }
    return res.json({
      stats: [...values.values()].map((bucket) => ({
        ...bucket,
        revenue: Number(bucket.revenue.toFixed(2)),
      })),
      previousPeriod: {},
    })
  }

  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const start = new Date(today)
  start.setUTCDate(start.getUTCDate() - 13)
  const end = new Date(today)
  end.setUTCDate(end.getUTCDate() + 1)
  const range = { gte: start, lt: end }
  const [transactions, orders, customers] = await Promise.all([
    prisma.transaction.findMany({
      where: { status: 'PAID', createdAt: range },
      select: { amount: true, createdAt: true },
    }),
    prisma.order.findMany({
      where: { createdAt: range },
      select: { createdAt: true, orderStatus: true },
    }),
    prisma.user.findMany({
      where: { role: 'CUSTOMER', createdAt: range },
      select: { createdAt: true },
    }),
  ])
  const values = new Map()
  for (let offset = 0; offset < 14; offset += 1) {
    const date = new Date(start)
    date.setUTCDate(start.getUTCDate() + offset)
    values.set(date.toISOString().slice(0, 10), {
      date: date.toISOString().slice(0, 10),
      revenue: 0,
      orders: 0,
      newCustomers: 0,
      pendingOrders: 0,
    })
  }
  for (const transaction of transactions) {
    const key = transaction.createdAt.toISOString().slice(0, 10)
    const day = values.get(key)
    if (day) day.revenue += Number(transaction.amount)
  }
  for (const order of orders) {
    const day = values.get(order.createdAt.toISOString().slice(0, 10))
    if (day) {
      day.orders += 1
      if (['PLACED', 'CONFIRMED', 'PREPARING', 'PACKED', 'OUT_FOR_DELIVERY'].includes(order.orderStatus)) {
        day.pendingOrders += 1
      }
    }
  }
  for (const customer of customers) {
    const day = values.get(customer.createdAt.toISOString().slice(0, 10))
    if (day) day.newCustomers += 1
  }
  const allDays = [...values.values()]
  const previousDays = allDays.slice(0, 7)
  const currentDays = allDays.slice(7)
  const totals = (days) => days.reduce((result, day) => ({
    revenue: result.revenue + day.revenue,
    orders: result.orders + day.orders,
    newCustomers: result.newCustomers + day.newCustomers,
    pendingOrders: result.pendingOrders + day.pendingOrders,
  }), { revenue: 0, orders: 0, newCustomers: 0, pendingOrders: 0 })
  return res.json({
    stats: currentDays.map((day) => ({ ...day, revenue: Number(day.revenue.toFixed(2)) })),
    previousPeriod: totals(previousDays),
  })
}

exports.listProductsInventory = async (req, res) => {
  const products = await prisma.product.findMany({
    where: { isActive: true },
    include: { category: true },
    orderBy: { stock: 'asc' },
  })
  return res.json({ products: products.filter((product) => product.stock <= product.lowStockThreshold) })
}

exports.listStockMovements = async (req, res) => {
  const movements = await prisma.stockMovement.findMany({
    take: 100,
    orderBy: { createdAt: 'desc' },
    include: {
      product: { select: { id: true, name: true, sku: true, unit: true } },
      creator: { select: { fullName: true } },
    },
  })
  return res.json({ movements })
}

exports.adminOrderDetail = async (req, res) => {
  const order = await prisma.order.findUnique({
    where: { id: req.params.id },
    include: { items: true, customer: { select: { id: true, fullName: true, email: true, phone: true } }, rider: { select: { id: true, fullName: true } }, transactions: true },
  })
  if (!order) throw httpError(404, 'Order not found')
  const { deliveryOtp, ...safeOrder } = order
  return res.json({ order: safeOrder })
}

exports.auditLogs = async (req, res) => {
  const page = Number(req.query.page || 1)
  const requestedLimit = Number(req.query.limit || 20)
  if (!Number.isInteger(page) || page < 1) throw httpError(400, 'page must be a positive integer')
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
    throw httpError(400, 'limit must be a positive integer')
  }
  const limit = Math.min(requestedLimit, 100)
  const dateFrom = req.query.from ? new Date(String(req.query.from)) : null
  if (dateFrom && Number.isNaN(dateFrom.getTime())) throw httpError(400, 'from must be a valid date')

  const baseWhere = dateFrom ? { createdAt: { gte: dateFrom } } : {}
  const filters = []
  const requestedRole = String(req.query.role || '').toUpperCase()
  if (requestedRole) {
    if (!['ADMIN', 'DELIVERY', 'CUSTOMER'].includes(requestedRole)) throw httpError(400, 'Invalid role filter')
    filters.push({ actorRole: { equals: requestedRole, mode: 'insensitive' } })
  }

  const category = String(req.query.category || '')
  const authAction = {
    OR: ['LOGIN', 'LOGOUT', 'PASSWORD', 'AUTH', 'SECURITY', 'RESET'].map((term) => ({
      action: { contains: term, mode: 'insensitive' },
    })),
  }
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
  const catalogOrderEntities = ['Order', 'Product', 'Inventory', 'Category', 'StoreSetting', 'DeliveryZone', 'Coupon']
  const [total, logs, authCount, adminStaffCount, catalogOrderCount, summaryTotal] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      include: { actor: { select: { email: true } } },
    }),
    prisma.auditLog.count({
      where: {
        ...baseWhere,
        ...authAction,
      },
    }),
    prisma.auditLog.count({
      where: { ...baseWhere, actorRole: { in: ['ADMIN', 'DELIVERY'] } },
    }),
    prisma.auditLog.count({
      where: { ...baseWhere, entity: { in: catalogOrderEntities } },
    }),
    prisma.auditLog.count({ where: baseWhere }),
  ])
  return res.json({
    logs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    summary: {
      total: summaryTotal,
      auth: authCount,
      adminStaff: adminStaffCount,
      catalogOrder: catalogOrderCount,
    },
  })
}
