const prisma = require('../config/prisma')
const { logAudit } = require('../utils/auditLogger')
const { httpError, requiredString } = require('../utils/http')

function zonePayload(body, { create = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw httpError(400, 'A delivery zone object is required')
  }
  const data = {}
  if (create || Object.prototype.hasOwnProperty.call(body, 'name')) {
    data.name = requiredString(body.name, 'name')
    if (data.name.length > 100) throw httpError(400, 'name must be 100 characters or fewer')
  }
  if (create || Object.prototype.hasOwnProperty.call(body, 'deliveryFee')) {
    const fee = body.deliveryFee === undefined && create ? 0 : Number(body.deliveryFee)
    if (!Number.isFinite(fee) || fee < 0) throw httpError(400, 'deliveryFee must be a non-negative number')
    data.deliveryFee = fee
  }
  if (Object.prototype.hasOwnProperty.call(body, 'isActive')) {
    if (typeof body.isActive !== 'boolean') throw httpError(400, 'isActive must be a boolean')
    data.isActive = body.isActive
  }
  if (!Object.keys(data).length) throw httpError(400, 'Provide at least one delivery zone field to update')
  return data
}

async function ensureUniqueName(name, excludeId) {
  const duplicate = await prisma.deliveryZone.findFirst({
    where: {
      name: { equals: name, mode: 'insensitive' },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  })
  if (duplicate) throw httpError(409, 'A delivery zone with this name already exists')
}

function isUniqueConstraintError(error) {
  return error && error.code === 'P2002'
}

exports.listActive = async (req, res) => {
  const zones = await prisma.deliveryZone.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
  })
  return res.json({ zones })
}

exports.listAll = async (req, res) => {
  const zones = await prisma.deliveryZone.findMany({ orderBy: { name: 'asc' } })
  return res.json({ zones })
}

exports.create = async (req, res) => {
  const data = zonePayload(req.body, { create: true })
  await ensureUniqueName(data.name)
  let zone
  try {
    zone = await prisma.deliveryZone.create({ data })
  } catch (error) {
    if (isUniqueConstraintError(error)) throw httpError(409, 'A delivery zone with this name already exists')
    throw error
  }
  await logAudit({
    req,
    user: req.user,
    action: 'CREATE_DELIVERY_ZONE',
    entity: 'DeliveryZone',
    entityId: zone.id,
    details: `Created delivery zone ${zone.name}.`,
  })
  return res.status(201).json({ zone })
}

exports.update = async (req, res) => {
  const data = zonePayload(req.body)
  if (data.name !== undefined) await ensureUniqueName(data.name, req.params.id)
  let zone
  try {
    zone = await prisma.deliveryZone.update({ where: { id: req.params.id }, data })
  } catch (error) {
    if (isUniqueConstraintError(error)) throw httpError(409, 'A delivery zone with this name already exists')
    if (error?.code === 'P2025') throw httpError(404, 'Delivery zone not found')
    throw error
  }
  await logAudit({
    req,
    user: req.user,
    action: 'UPDATE_DELIVERY_ZONE',
    entity: 'DeliveryZone',
    entityId: zone.id,
    details: `Updated delivery zone ${zone.name}.`,
  })
  return res.json({ zone })
}

exports.remove = async (req, res) => {
  let zone
  try {
    zone = await prisma.deliveryZone.delete({ where: { id: req.params.id } })
  } catch (error) {
    if (error?.code === 'P2025') throw httpError(404, 'Delivery zone not found')
    throw error
  }
  await logAudit({
    req,
    user: req.user,
    action: 'DELETE_DELIVERY_ZONE',
    entity: 'DeliveryZone',
    entityId: zone.id,
    details: `Deleted delivery zone ${zone.name}.`,
  })
  return res.json({ message: 'Delivery zone deleted' })
}
