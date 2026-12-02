const prisma = require('../config/prisma')
const { logAudit } = require('../utils/auditLogger')
const { httpError, requiredString } = require('../utils/http')
const { getDailyRiderReport, parseReportDate } = require('../utils/dailyRiderReport')

exports.riderReport = async (req, res) => {
  const report = await getDailyRiderReport(req.user.id, req.query.date)
  const rider = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { codCashHeld: true },
  })
  return res.json({ ...report, codCashHeld: Number(rider.codCashHeld) })
}

exports.submitSettlement = async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const { date, dateKey } = parseReportDate(body.date)
  const note = typeof body.note === 'string' ? body.note.trim() : ''
  if (note.length > 1000) throw httpError(400, 'note must be 1,000 characters or fewer')

  try {
    const settlement = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${req.user.id} FOR UPDATE`
      const report = await getDailyRiderReport(req.user.id, date, tx)
      const unsettledOrderIds = report.orders
        .filter((order) => order.status === 'DELIVERED')
        .map((order) => order.id)
      if (unsettledOrderIds.length === 0 && report.unsettled.codCollected <= 0) {
        throw httpError(409, 'There are no unsettled deliveries or COD cash to hand over for this date')
      }

      const previousBatch = await tx.dailySettlement.findFirst({
        where: { riderId: req.user.id, reportDate: dateKey },
        orderBy: { batchNumber: 'desc' },
        select: { batchNumber: true },
      })
      const created = await tx.dailySettlement.create({
        data: {
          riderId: req.user.id,
          reportDate: dateKey,
          batchNumber: (previousBatch?.batchNumber || 0) + 1,
          codAmount: report.unsettled.codCollected.toFixed(2),
          riderNote: note || null,
        },
      })
      if (unsettledOrderIds.length > 0) {
        const linked = await tx.order.updateMany({
          where: {
            id: { in: unsettledOrderIds },
            riderId: req.user.id,
            settlementId: null,
          },
          data: { settlementId: created.id },
        })
        if (linked.count !== unsettledOrderIds.length) {
          throw httpError(409, 'Unsettled deliveries changed; refresh the report and try again')
        }
      }
      await tx.notification.create({
        data: {
          title: 'Rider cash handover requested',
          message: `${req.user.fullName} submitted batch ${created.batchNumber} with ${report.unsettled.codCollected.toFixed(2)} ETB COD for ${date}.`,
          category: 'PAYMENT',
          actionPath: '/admin/delivery-staff',
        },
      })
      await logAudit({
        req,
        user: req.user,
        action: 'SUBMIT_DAILY_COD_SETTLEMENT',
        entity: 'DailySettlement',
        entityId: created.id,
        details: `Submitted batch ${created.batchNumber} with ${report.unsettled.codCollected.toFixed(2)} ETB COD cash for ${date}.`,
        client: tx,
        throwOnError: true,
      })
      return created
    })
    return res.status(201).json({ settlement })
  } catch (error) {
    if (error.code === 'P2002') throw httpError(409, 'Could not create the next settlement batch; refresh and try again')
    throw error
  }
}

exports.adminRiderReport = async (req, res) => {
  const rider = await prisma.user.findFirst({
    where: { id: req.params.id, role: 'DELIVERY' },
    select: { id: true, fullName: true, codCashHeld: true },
  })
  if (!rider) throw httpError(404, 'Delivery rider not found')
  const report = await getDailyRiderReport(rider.id, req.query.date)
  return res.json({ ...report, rider: { ...rider, codCashHeld: Number(rider.codCashHeld) } })
}

exports.confirmSettlement = async (req, res) => {
  const settlementId = requiredString(req.params.id, 'settlementId')
  const settlement = await prisma.$transaction(async (tx) => {
    const existing = await tx.dailySettlement.findUnique({
      where: { id: settlementId },
      include: { rider: { select: { id: true, fullName: true } } },
    })
    if (!existing) throw httpError(404, 'Settlement request not found')
    if (existing.status !== 'SUBMITTED') throw httpError(409, 'This settlement is already settled')

    const amount = Number(existing.codAmount)
    const changed = await tx.user.updateMany({
      where: { id: existing.riderId, role: 'DELIVERY', codCashHeld: { gte: amount } },
      data: { codCashHeld: { decrement: amount } },
    })
    if (changed.count !== 1) {
      throw httpError(409, 'The rider held COD balance is lower than this settlement amount')
    }

    const updated = await tx.dailySettlement.updateMany({
      where: { id: existing.id, status: 'SUBMITTED' },
      data: { status: 'SETTLED', settledAt: new Date(), settledById: req.user.id },
    })
    if (updated.count !== 1) throw httpError(409, 'Settlement status changed; refresh and try again')
    const confirmed = await tx.dailySettlement.findUnique({
      where: { id: existing.id },
      include: {
        rider: { select: { id: true, fullName: true } },
        settledBy: { select: { id: true, fullName: true } },
      },
    })
    await logAudit({
      req,
      user: req.user,
      action: 'CONFIRM_DAILY_COD_SETTLEMENT',
      entity: 'DailySettlement',
      entityId: existing.id,
      details: `Confirmed receipt of ${amount.toFixed(2)} ETB COD cash from ${existing.rider.fullName} for ${existing.reportDate.toISOString().slice(0, 10)}.`,
      client: tx,
      throwOnError: true,
    })
    await tx.notification.create({
      data: {
        title: 'COD cash handover settled',
        message: `${amount.toFixed(2)} ETB was received from ${existing.rider.fullName}.`,
        category: 'PAYMENT',
        actionPath: '/admin/delivery-staff',
      },
    })
    return confirmed
  })
  return res.json({ settlement })
}
