const prisma = require('../config/prisma')
const { httpError } = require('./http')

function parseReportDate(value) {
  const timeZone = process.env.DAILY_REPORT_TIME_ZONE || 'Africa/Addis_Ababa'
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const localParts = (instant) => Object.fromEntries(
    formatter.formatToParts(instant)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  )
  const localDate = localParts(new Date())
  const date = value || [
    String(localDate.year).padStart(4, '0'),
    String(localDate.month).padStart(2, '0'),
    String(localDate.day).padStart(2, '0'),
  ].join('-')
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw httpError(400, 'date must use YYYY-MM-DD format')
  }
  const dateKey = new Date(`${date}T00:00:00.000Z`)
  if (Number.isNaN(dateKey.getTime()) || dateKey.toISOString().slice(0, 10) !== date) {
    throw httpError(400, 'date must be a valid calendar date')
  }
  const toLocalMidnightUtc = (dayKey) => {
    const midnightUtc = new Date(dayKey)
    const parts = localParts(midnightUtc)
    const representedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    )
    return new Date(midnightUtc.getTime() - (representedAsUtc - midnightUtc.getTime()))
  }
  const nextDateKey = new Date(dateKey)
  nextDateKey.setUTCDate(nextDateKey.getUTCDate() + 1)
  return {
    date,
    dateKey,
    start: toLocalMidnightUtc(dateKey),
    end: toLocalMidnightUtc(nextDateKey),
  }
}

async function getDailyRiderReport(riderId, dateValue, client = prisma) {
  const { date, dateKey, start, end } = parseReportDate(dateValue)
  const dayRange = { gte: start, lt: end }
  const activity = [
    { deliveredAt: dayRange },
    { issueReportedAt: dayRange },
    { canceledAt: dayRange },
  ]
  const [assignments, orders, settlements] = await Promise.all([
    client.deliveryAssignment.findMany({
      where: { riderId, assignedAt: dayRange },
      select: { orderId: true },
      distinct: ['orderId'],
    }),
    client.order.findMany({
      where: {
        OR: activity,
        AND: [{
          OR: [
            { riderId },
            { assignments: { some: { riderId } } },
          ],
        }],
      },
      include: {
        customer: { select: { fullName: true } },
        assignments: {
          where: { riderId },
          select: { assignedAt: true, unassignedAt: true },
        },
      },
      orderBy: [{ deliveredAt: 'desc' }, { issueReportedAt: 'desc' }, { canceledAt: 'desc' }],
    }),
    client.dailySettlement.findMany({
      where: { riderId, reportDate: dateKey },
      include: { settledBy: { select: { id: true, fullName: true } } },
      orderBy: { batchNumber: 'desc' },
    }),
  ])
  const reportOrders = orders.flatMap((order) => {
    const assignedAtEvent = (eventAt) => {
      if (!eventAt) return false
      if (order.assignments.length === 0) return order.riderId === riderId
      return order.assignments.some((assignment) => (
        assignment.assignedAt <= eventAt
        && (!assignment.unassignedAt || assignment.unassignedAt >= eventAt)
      ))
    }
    const deliveredToday = order.deliveredAt >= start && order.deliveredAt < end
      && assignedAtEvent(order.deliveredAt)
    const issueReportedToday = order.issueReportedAt >= start && order.issueReportedAt < end
      && assignedAtEvent(order.issueReportedAt)
    const canceledToday = order.canceledAt >= start && order.canceledAt < end
      && assignedAtEvent(order.canceledAt)
    if (!deliveredToday && !issueReportedToday && !canceledToday) return []
    return [{ order, deliveredToday, issueReportedToday, canceledToday }]
  })
  const delivered = reportOrders.filter(({ deliveredToday }) => deliveredToday)
  const codCollectedCents = delivered
    .filter(({ order }) => order.paymentMethod === 'COD')
    .reduce((sum, { order }) => sum + Math.round(Number(order.total) * 100), 0)
  const unsettledDelivered = delivered.filter(({ order }) => order.settlementId === null)
  const unsettledCodCents = unsettledDelivered
    .filter(({ order }) => order.paymentMethod === 'COD')
    .reduce((sum, { order }) => sum + Math.round(Number(order.total) * 100), 0)

  const formatOrder = ({ order, deliveredToday, issueReportedToday, canceledToday }) => ({
    id: order.id,
    orderCode: order.orderCode,
    customerName: order.customer.fullName,
    zone: order.deliveryZone,
    paymentMethod: order.paymentMethod,
    amount: Number(order.total),
    status: deliveredToday ? 'DELIVERED' : issueReportedToday ? 'ISSUE_REPORTED' : canceledToday ? 'CANCELED' : order.orderStatus,
    eventAt: deliveredToday ? order.deliveredAt : issueReportedToday ? order.issueReportedAt : order.canceledAt,
    issueReport: issueReportedToday ? order.issueReport : null,
  })

  const settledBatches = settlements.map((settlement) => ({
    ...settlement,
    codAmount: Number(settlement.codAmount),
    orders: reportOrders
      .filter(({ order }) => order.settlementId === settlement.id)
      .map(formatOrder),
  }))

  return {
    date,
    totals: {
      assigned: assignments.length,
      delivered: delivered.length,
      failedOrIssueReported: reportOrders.filter(({ issueReportedToday }) => issueReportedToday).length,
      canceled: reportOrders.filter(({ canceledToday }) => canceledToday).length,
      codCollected: codCollectedCents / 100,
      onlineDelivered: delivered.filter(({ order }) => order.paymentMethod !== 'COD').length,
    },
    unsettled: {
      deliveries: unsettledDelivered.length,
      codCollected: unsettledCodCents / 100,
      onlineDelivered: unsettledDelivered.filter(({ order }) => order.paymentMethod !== 'COD').length,
    },
    orders: reportOrders
      .filter(({ order }) => order.settlementId === null)
      .map(formatOrder),
    settlements: settledBatches,
  }
}

module.exports = { getDailyRiderReport, parseReportDate }
