const bcrypt = require('bcryptjs')
const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const { OAuth2Client } = require('google-auth-library')
const prisma = require('../config/prisma')
const { logAudit } = require('../utils/auditLogger')
const { httpError, requiredString, safeUser } = require('../utils/http')
const { sendPasswordResetEmail } = require('../utils/mailer')

const googleOAuthClient = new OAuth2Client()

const userSelect = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
  role: true,
  avatar: true,
  status: true,
  loyaltyTier: true,
  isOnline: true,
  vehicleType: true,
  plateNumber: true,
  assignedZone: true,
  rating: true,
  codCashHeld: true,
  createdAt: true,
}

function issueToken(user) {
  if (!process.env.JWT_SECRET) throw httpError(500, 'JWT_SECRET is not configured')
  return jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' })
}

function authResponse(user) {
  return { token: issueToken(user), user: safeUser(user) }
}

async function verifyGoogleIdentity({ credential, accessToken }) {
  if (!process.env.GOOGLE_CLIENT_ID?.trim()) {
    throw httpError(503, 'Google Sign-In is not configured on the server.')
  }

  let payload
  if (typeof credential === 'string' && credential.trim()) {
    try {
      const ticket = await googleOAuthClient.verifyIdToken({
        idToken: credential.trim(),
        audience: process.env.GOOGLE_CLIENT_ID.trim(),
      })
      payload = ticket.getPayload()
    } catch {
      throw httpError(401, 'The Google sign-in credential is invalid or expired.')
    }
  } else if (typeof accessToken === 'string' && accessToken.trim()) {
    let tokenInfo
    try {
      tokenInfo = await googleOAuthClient.getTokenInfo(accessToken.trim())
    } catch {
      throw httpError(401, 'The Google access token is invalid or expired.')
    }
    if (tokenInfo.aud !== process.env.GOOGLE_CLIENT_ID.trim()) {
      throw httpError(401, 'The Google access token was issued to a different application.')
    }

    let response
    try {
      response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${accessToken.trim()}` },
      })
    } catch {
      throw httpError(502, 'Unable to verify your Google account right now.')
    }
    if (!response.ok) {
      throw httpError(
        response.status === 401 || response.status === 403 ? 401 : 502,
        response.status === 401 || response.status === 403
          ? 'The Google access token is invalid or expired.'
          : 'Unable to verify your Google account right now.',
      )
    }
    payload = await response.json()
  } else {
    throw httpError(400, 'A Google credential is required.')
  }

  if (
    !payload ||
    payload.email_verified !== true ||
    typeof payload.email !== 'string' ||
    typeof payload.sub !== 'string' ||
    !payload.sub.trim()
  ) {
    throw httpError(401, 'Google must provide a verified email address to sign in.')
  }

  const email = payload.email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(401, 'Google did not provide a valid email address.')
  }

  return {
    googleId: payload.sub,
    email,
    fullName: typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : email.split('@')[0],
    avatar: typeof payload.picture === 'string' && payload.picture.trim()
      ? payload.picture.trim()
      : null,
  }
}

async function linkGoogleUser(user, identity) {
  if (user.status === 'SUSPENDED') {
    throw httpError(403, 'This account has been suspended')
  }
  if (user.googleId && user.googleId !== identity.googleId) {
    throw httpError(409, 'This email is already linked to a different Google account.')
  }

  const data = {}
  if (!user.googleId) data.googleId = identity.googleId
  if (!user.avatar && identity.avatar) data.avatar = identity.avatar
  if (!Object.keys(data).length) return user

  try {
    return await prisma.user.update({
      where: { id: user.id },
      data,
      select: userSelect,
    })
  } catch (error) {
    if (error.code === 'P2002') {
      throw httpError(409, 'This Google account is already linked to another user.')
    }
    throw error
  }
}

function hashResetOtp(email, otp) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET)
    .update(`${email}:${otp}`)
    .digest()
}

exports.register = async (req, res) => {
  const fullName = requiredString(req.body.fullName, 'fullName')
  const email = requiredString(req.body.email, 'email').toLowerCase()
  const password = requiredString(req.body.password, 'password')
  const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'A valid email is required')
  if (password.length < 8) throw httpError(400, 'Password must be at least 8 characters')
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw httpError(409, 'An account with this email already exists')
  }

  try {
    const user = await prisma.user.create({
      data: { fullName, email, phone, passwordHash: await bcrypt.hash(password, 12), role: 'CUSTOMER' },
      select: userSelect,
    })
    return res.status(201).json(authResponse(user))
  } catch (error) {
    if (error.code === 'P2002') throw httpError(409, 'An account with this email already exists')
    throw error
  }
}

exports.login = async (req, res) => {
  const email = requiredString(req.body.email, 'email').toLowerCase()
  const password = requiredString(req.body.password, 'password')
  const user = await prisma.user.findUnique({ where: { email } })
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw httpError(401, 'Invalid email or password')
  }
  if (user.status === 'SUSPENDED') throw httpError(403, 'This account has been suspended')
  const response = authResponse(user)
  await logAudit({
    req,
    user,
    action: 'LOGIN',
    entity: 'User',
    entityId: user.id,
    details: `${user.role === 'ADMIN' ? 'Administrator' : user.role === 'DELIVERY' ? 'Delivery staff member' : 'Customer'} signed in.`,
  })
  return res.json(response)
}

exports.google = async (req, res) => {
  const identity = await verifyGoogleIdentity(req.body || {})
  let user = await prisma.user.findUnique({
    where: { googleId: identity.googleId },
    select: { ...userSelect, googleId: true },
  })

  if (!user) {
    user = await prisma.user.findUnique({
      where: { email: identity.email },
      select: { ...userSelect, googleId: true },
    })
  }

  if (user) {
    user = await linkGoogleUser(user, identity)
  } else {
    try {
      user = await prisma.user.create({
        data: {
          fullName: identity.fullName,
          email: identity.email,
          passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12),
          googleId: identity.googleId,
          avatar: identity.avatar,
          role: 'CUSTOMER',
        },
        select: userSelect,
      })
    } catch (error) {
      if (error.code !== 'P2002') throw error

      user = await prisma.user.findUnique({
        where: { googleId: identity.googleId },
        select: { ...userSelect, googleId: true },
      }) || await prisma.user.findUnique({
        where: { email: identity.email },
        select: { ...userSelect, googleId: true },
      })
      if (!user) throw error
      user = await linkGoogleUser(user, identity)
    }
  }

  await logAudit({
    req,
    user,
    action: 'Signed in with Google',
    entity: 'User',
    entityId: user.id,
    details: 'Signed in with Google.',
  })
  return res.json(authResponse(user))
}

exports.logout = async (req, res) => {
  await logAudit({
    req,
    user: req.user,
    action: 'LOGOUT',
    entity: 'User',
    entityId: req.user.id,
    details: 'User signed out.',
  })
  return res.json({ message: 'Signed out successfully' })
}

exports.me = async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { ...userSelect, addresses: { orderBy: { isDefault: 'desc' } } },
  })
  return res.json({ user })
}

exports.updateProfile = async (req, res) => {
  const data = {}
  for (const field of ['fullName', 'phone', 'avatar']) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) {
      if (req.body[field] !== null && typeof req.body[field] !== 'string') {
        throw httpError(400, `${field} must be a string or null`)
      }
      data[field] = req.body[field] === null ? null : req.body[field].trim()
      if (field === 'fullName' && !data[field]) throw httpError(400, 'fullName cannot be empty')
    }
  }
  if (!Object.keys(data).length) throw httpError(400, 'Provide at least one profile field to update')
  const user = await prisma.user.update({ where: { id: req.user.id }, data, select: userSelect })
  await logAudit({
    req,
    user: req.user,
    action: 'UPDATE_PROFILE',
    entity: 'User',
    entityId: user.id,
    details: `Updated profile fields: ${Object.keys(data).join(', ')}.`,
  })
  return res.json({ user })
}

exports.changePassword = async (req, res) => {
  const currentPassword = requiredString(req.body.currentPassword, 'currentPassword')
  const newPassword = requiredString(req.body.newPassword, 'newPassword')
  if (newPassword.length < 8) throw httpError(400, 'New password must be at least 8 characters')
  const user = await prisma.user.findUnique({ where: { id: req.user.id } })
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw httpError(400, 'Current password is incorrect')
  }
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(newPassword, 12) },
    }),
    prisma.passwordResetOtp.updateMany({
      where: { email: user.email, used: false },
      data: { used: true },
    }),
  ])
  await logAudit({
    req,
    user: req.user,
    action: 'CHANGE_PASSWORD',
    entity: 'User',
    entityId: user.id,
    details: 'Password changed.',
  })
  return res.json({ message: 'Password changed successfully' })
}

exports.createAddress = async (req, res) => {
  const label = requiredString(req.body.label, 'label')
  const zone = requiredString(req.body.zone, 'zone')
  const street = requiredString(req.body.street, 'street')
  const address = await prisma.$transaction(async (tx) => {
    const count = await tx.address.count({ where: { userId: req.user.id } })
    if (req.body.isDefault === true || count === 0) {
      await tx.address.updateMany({ where: { userId: req.user.id }, data: { isDefault: false } })
    }
    return tx.address.create({
      data: { userId: req.user.id, label, zone, street, isDefault: req.body.isDefault === true || count === 0 },
    })
  })
  return res.status(201).json({ address })
}

exports.setDefaultAddress = async (req, res) => {
  const address = await prisma.$transaction(async (tx) => {
    const existing = await tx.address.findFirst({ where: { id: req.params.id, userId: req.user.id } })
    if (!existing) throw httpError(404, 'Address not found')
    await tx.address.updateMany({ where: { userId: req.user.id }, data: { isDefault: false } })
    return tx.address.update({ where: { id: existing.id }, data: { isDefault: true } })
  })
  return res.json({ address })
}

exports.deleteAddress = async (req, res) => {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.address.findFirst({ where: { id: req.params.id, userId: req.user.id } })
    if (!existing) throw httpError(404, 'Address not found')
    await tx.address.delete({ where: { id: existing.id } })
    if (existing.isDefault) {
      const next = await tx.address.findFirst({ where: { userId: req.user.id }, orderBy: { id: 'asc' } })
      if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } })
    }
    return existing.id
  })
  return res.json({ message: 'Address deleted', id: result })
}

exports.forgotPassword = async (req, res) => {
  const email = requiredString(req.body.email, 'email').toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'A valid email is required')

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, fullName: true },
  })
  const genericResponse = {
    message: 'If an account exists for this email, a verification code will be sent.',
  }
  if (!user) return res.json(genericResponse)
  if (!process.env.JWT_SECRET) throw httpError(500, 'JWT_SECRET is not configured')

  const now = new Date()
  const otp = crypto.randomInt(100000, 999999).toString()
  const codeHash = hashResetOtp(email, otp).toString('hex')
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000)
  const otpRecord = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "email" = ${email} FOR UPDATE`
    const latestOtp = await tx.passwordResetOtp.findFirst({
      where: { email },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    })
    if (latestOtp) {
      const secondsSinceLastRequest = Math.floor((now.getTime() - latestOtp.createdAt.getTime()) / 1000)
      if (secondsSinceLastRequest < 60) {
        const retryAfter = 60 - Math.max(secondsSinceLastRequest, 0)
        throw httpError(429, `Please wait ${retryAfter} seconds before requesting another code.`)
      }
    }

    await tx.passwordResetOtp.updateMany({
      where: { email, used: false },
      data: { used: true },
    })
    return tx.passwordResetOtp.create({
      data: { email, codeHash, expiresAt },
    })
  })

  try {
    await sendPasswordResetEmail({ to: user.email, name: user.fullName, otp })
  } catch (error) {
    await prisma.passwordResetOtp.updateMany({
      where: { id: otpRecord.id, used: false },
      data: { used: true },
    })
    console.error('Unable to send password reset email:', error)
    const isDevelopment = process.env.NODE_ENV !== 'production'
    const message = isDevelopment
      ? `Unable to send the verification email. ${error.message}`
      : 'Unable to send a verification email right now. Please try again later.'
    const responseError = httpError(503, message)
    responseError.expose = isDevelopment
    throw responseError
  }
  return res.json(genericResponse)
}

exports.verifyOtp = async (req, res) => {
  const email = requiredString(req.body.email, 'email').toLowerCase()
  const otp = requiredString(req.body.otp, 'otp')
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  const record = user && await prisma.passwordResetOtp.findFirst({
    where: { email, used: false },
    orderBy: { createdAt: 'desc' },
  })
  if (!record || record.expiresAt <= new Date()) {
    throw httpError(400, 'The verification code is invalid or expired. Request a new code.')
  }
  if (record.attempts >= 5) {
    throw httpError(429, 'Too many incorrect attempts. Request a new verification code.')
  }
  if (!/^\d{6}$/.test(otp)) {
    await prisma.passwordResetOtp.updateMany({
      where: { id: record.id, used: false, attempts: { lt: 5 } },
      data: { attempts: { increment: 1 } },
    })
    throw httpError(400, 'Enter the 6-digit verification code.')
  }

  const provided = hashResetOtp(email, otp)
  const stored = Buffer.from(record.codeHash, 'hex')
  if (provided.length !== stored.length || !crypto.timingSafeEqual(provided, stored)) {
    await prisma.passwordResetOtp.updateMany({
      where: { id: record.id, used: false, attempts: { lt: 5 } },
      data: { attempts: { increment: 1 } },
    })
    throw httpError(400, 'The verification code is incorrect or expired. Please check the code and try again.')
  }

  if (!process.env.JWT_SECRET) throw httpError(500, 'JWT_SECRET is not configured')
  const resetToken = jwt.sign(
    { sub: user.id, email, otpId: record.id, purpose: 'password-reset' },
    process.env.JWT_SECRET,
    { expiresIn: '10m' },
  )
  return res.json({ verified: true, resetToken, message: 'Verification code is valid' })
}

exports.resetPassword = async (req, res) => {
  const resetToken = requiredString(req.body.resetToken, 'resetToken')
  const password = requiredString(req.body.newPassword || req.body.password, 'newPassword')
  if (password.length < 8) throw httpError(400, 'Password must be at least 8 characters')
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    throw httpError(400, 'Password must include lowercase and uppercase letters and a number.')
  }

  if (!process.env.JWT_SECRET) throw httpError(500, 'JWT_SECRET is not configured')
  let claims
  try {
    claims = jwt.verify(resetToken, process.env.JWT_SECRET)
  } catch {
    throw httpError(400, 'Your reset session is invalid or expired. Verify your code again.')
  }
  if (
    typeof claims !== 'object' ||
    claims.purpose !== 'password-reset' ||
    typeof claims.sub !== 'string' ||
    typeof claims.email !== 'string' ||
    typeof claims.otpId !== 'string'
  ) {
    throw httpError(400, 'Your reset session is invalid or expired. Verify your code again.')
  }

  const passwordHash = await bcrypt.hash(password, 12)
  const user = await prisma.$transaction(async (tx) => {
    const otpRecord = await tx.passwordResetOtp.findUnique({ where: { id: claims.otpId } })
    const now = new Date()
    if (
      !otpRecord ||
      otpRecord.email !== claims.email ||
      otpRecord.used ||
      otpRecord.expiresAt <= now
    ) {
      throw httpError(400, 'Your reset session is invalid or expired. Verify your code again.')
    }
    const markedUsed = await tx.passwordResetOtp.updateMany({
      where: { id: otpRecord.id, used: false, expiresAt: { gt: now } },
      data: { used: true },
    })
    if (markedUsed.count !== 1) {
      throw httpError(400, 'Your reset session is invalid or expired. Verify your code again.')
    }
    return tx.user.update({
      where: { id: claims.sub, email: claims.email },
      data: { passwordHash },
      select: { id: true, fullName: true, role: true },
    })
  })
  await logAudit({
    req,
    user,
    action: 'Password reset',
    entity: 'User',
    entityId: user.id,
    details: 'Password reset using a verified recovery code.',
  })
  return res.json({ message: 'Password reset successfully' })
}
