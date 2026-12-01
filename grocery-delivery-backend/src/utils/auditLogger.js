const os = require('os')
const prisma = require('../config/prisma')

function getLanIPv4Address() {
  const addresses = Object.values(os.networkInterfaces()).reduce(
    (all, entries) => all.concat(entries || []),
    [],
  )
  const ipv4Addresses = addresses.filter((entry) => (
    !entry.internal && (entry.family === 'IPv4' || entry.family === 4)
  ))
  const isPrivateAddress = (entry) => {
    const octets = entry.address.split('.').map(Number)
    return octets[0] === 10
      || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
      || (octets[0] === 192 && octets[1] === 168)
  }
  return ipv4Addresses.find(isPrivateAddress)?.address || ipv4Addresses[0]?.address || null
}

function getClientMetadata(req) {
  const forwardedFor = req?.headers?.['x-forwarded-for']
  const forwardedAddress = typeof forwardedFor === 'string'
    ? forwardedFor.split(',')[0].trim()
    : Array.isArray(forwardedFor) && typeof forwardedFor[0] === 'string'
      ? forwardedFor[0].split(',')[0].trim()
      : ''
  const address = [
    forwardedAddress,
    req?.headers?.['x-real-ip'],
    req?.ip,
    req?.socket?.remoteAddress,
  ].find((candidate) => typeof candidate === 'string' && candidate.trim())
  let ipAddress = address ? address.trim().replace(/^::ffff:/i, '') : null
  const isLoopback = ['::1', '127.0.0.1', '0:0:0:0:0:0:0:1'].includes(ipAddress)

  if (isLoopback && process.env.NODE_ENV !== 'production') {
    ipAddress = getLanIPv4Address() || '127.0.0.1'
  }

  return {
    ipAddress,
    userAgent: req?.get?.('user-agent') || req?.headers?.['user-agent'] || null,
  }
}

async function logAudit({
  req,
  user,
  action,
  entity,
  entityId,
  details,
  client = prisma,
  throwOnError = false,
}) {
  const actor = user || req?.user
  try {
    const clientMetadata = getClientMetadata(req)
    await client.auditLog.create({
      data: {
        actorId: typeof actor?.id === 'string' ? actor.id : null,
        actorName: actor?.fullName || actor?.name || 'System',
        actorRole: actor?.role || 'SYSTEM',
        action,
        entity,
        entityId: entityId || null,
        details: typeof details === 'string' ? details : String(details ?? ''),
        ...clientMetadata,
      },
    })
  } catch (error) {
    if (throwOnError) throw error
    console.error('Unable to write audit log:', error)
  }
}

module.exports = { logAudit, getClientMetadata }
