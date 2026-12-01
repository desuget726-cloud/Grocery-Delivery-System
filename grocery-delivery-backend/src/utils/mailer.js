const nodemailer = require('nodemailer')

function getTransport() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com'
  const port = Number(process.env.SMTP_PORT) || 465
  const secure = process.env.SMTP_SECURE === undefined
    ? port === 465
    : process.env.SMTP_SECURE.toLowerCase() === 'true'
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS

  if (!user || !pass) {
    throw new Error('Configure SMTP_USER with your Gmail address and SMTP_PASS with your 16-character Gmail App Password in grocery-delivery-backend/.env.')
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  })
}

async function sendPasswordResetEmail({ to, name, otp }) {
  const transport = getTransport()
  const from = process.env.SMTP_FROM || `Grocery Delivery System <${process.env.SMTP_USER}>`
  const safeName = String(name || 'there').replace(/[<>&"']/g, '')
  await transport.sendMail({
    from,
    to,
    subject: 'Your Grocery Delivery System verification code',
    text: `Hello ${safeName},\n\nYour password reset verification code is ${otp}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px;background:#f3f7f4;font-family:Arial,sans-serif;color:#243128">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden">
      <tr><td style="padding:24px 32px;background:#0e532b;color:#fff;font-size:20px;font-weight:700">Grocery Delivery System</td></tr>
      <tr><td style="padding:32px">
        <p style="margin:0 0 16px;font-size:16px">Hello ${safeName},</p>
        <p style="margin:0 0 24px;color:#526057;line-height:1.6">Use the verification code below to reset your password.</p>
        <div style="padding:18px;text-align:center;border-radius:12px;background:#edf7ef;color:#0e532b;font-size:36px;font-weight:700;letter-spacing:10px">${otp}</div>
        <p style="margin:20px 0 0;color:#526057;line-height:1.6">This code expires in <strong>10 minutes</strong>. If you did not request a password reset, you can safely ignore this email.</p>
        <p style="margin:28px 0 0;color:#7a867d;font-size:12px">For your security, do not share this code with anyone.</p>
      </td></tr>
    </table>
  </body>
</html>`,
  })
}

module.exports = { sendPasswordResetEmail }
