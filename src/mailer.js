import nodemailer from 'nodemailer'
import { config } from './config.js'
import { getSettings } from './repository.js'

function sendgridConfigured() {
  return Boolean(config.sendgridApiKey && config.emailFrom)
}

function smtpConfigured() {
  return Boolean(config.smtpHost && config.smtpUser && config.smtpPass && config.smtpFrom)
}

export function emailConfigured() {
  return sendgridConfigured() || smtpConfigured()
}

function createTransport() {
  return nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth: {
      user: config.smtpUser,
      pass: config.smtpPass,
    },
  })
}

async function sendWithSendGrid({ to, siteName, subject, text, html }) {
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.sendgridApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: config.emailFrom, name: siteName },
      subject,
      content: [
        { type: 'text/plain', value: text },
        { type: 'text/html', value: html },
      ],
    }),
  })

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300)
    throw new Error(`SendGrid rejected the email (${response.status}): ${detail}`)
  }
}

async function sendMail(message) {
  if (!emailConfigured()) {
    throw new Error('Email delivery is not configured on the server.')
  }
  if (sendgridConfigured()) {
    return sendWithSendGrid(message)
  }
  return createTransport().sendMail({
    from: config.smtpFrom,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  })
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function siteName() {
  const settings = await getSettings()
  return settings.name || 'DOMIGEN'
}

function greetingFor(name) {
  return name ? `Hi ${name},` : 'Hi,'
}

export async function sendPasswordResetEmail({ to, name, token }) {
  const site = await siteName()
  const minutes = Number.isFinite(config.resetTokenTtlMinutes)
    ? Math.max(1, config.resetTokenTtlMinutes)
    : 30
  const link = `${config.frontendUrl}/reset-password?token=${encodeURIComponent(token)}`
  const greeting = greetingFor(name)

  await sendMail({
    to,
    siteName: site,
    subject: `Reset your ${site} password`,
    text: [
      greeting,
      '',
      `Use the link below to choose a new ${site} password. It expires in ${minutes} minutes.`,
      link,
      '',
      'If you did not request this, you can ignore this email.',
    ].join('\n'),
    html: `
      <p>${escapeHtml(greeting)}</p>
      <p>Use the button below to choose a new ${escapeHtml(site)} password. It expires in ${minutes} minutes.</p>
      <p><a href="${escapeHtml(link)}" style="background:#06a7ea;color:#fff;padding:12px 20px;text-decoration:none;border-radius:3px;display:inline-block">Reset password</a></p>
      <p>If you did not request this, you can ignore this email.</p>
    `,
  })
}

export async function sendVerificationEmail({ to, name, token }) {
  const site = await siteName()
  const minutes = Number.isFinite(config.verifyTokenTtlMinutes)
    ? Math.max(1, config.verifyTokenTtlMinutes)
    : 60
  const link = `${config.frontendUrl}/verify-email?token=${encodeURIComponent(token)}`
  const greeting = greetingFor(name)

  await sendMail({
    to,
    siteName: site,
    subject: `Verify your ${site} email`,
    text: [
      greeting,
      '',
      `Welcome to ${site}! Open the link below to verify your email address, then sign in to your account.`,
      link,
      '',
      `This link expires in ${minutes} minutes. If you did not create this account, you can ignore this email.`,
    ].join('\n'),
    html: `
      <p>${escapeHtml(greeting)}</p>
      <p>Welcome to ${escapeHtml(site)}! Verify your email address before signing in.</p>
      <p><a href="${escapeHtml(link)}" style="background:#06a7ea;color:#fff;padding:12px 20px;text-decoration:none;border-radius:3px;display:inline-block">Verify email</a></p>
      <p>This link expires in ${minutes} minutes. If you did not create this account, you can ignore this email.</p>
    `,
  })
}

function formatAmount(amount, currency) {
  const value = Number(amount) || 0
  const code = String(currency || 'USD').toUpperCase()
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).format(value)
  } catch {
    return `${code} ${value.toFixed(2)}`
  }
}

function formatOrderDate(value) {
  if (!value) return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return parsed.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function formatCard(brand, last4) {
  const raw = String(brand || '').trim()
  if (!raw || !last4) return ''
  const name = raw.toLowerCase() === 'amex'
    ? 'American Express'
    : raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase()
  return `${name} •••• ${last4}`
}

/**
 * Owner notification for a completed purchase. Sent to config.orderNotifyEmail
 * for both Stripe and free orders; failures are logged by the caller.
 */
export async function sendPurchaseNotificationEmail({ order }) {
  const site = await siteName()
  const id = String(order?.id ?? '')
  const customer = String(order?.customer ?? '')
  const product = String(order?.product ?? '')
  const amount = formatAmount(order?.amount, order?.currency)
  const method = String(order?.method ?? '')
  const status = String(order?.status ?? '')
  const date = formatOrderDate(order?.date || order?.stripeCreated)
  const card = formatCard(
    order?.cardBrand || order?.stripeCardBrand,
    order?.cardLast4 || order?.stripeCardLast4,
  )
  const stripeSessionId = String(order?.stripeSessionId ?? '')
  const rawSource = String(order?.source ?? '')
  const source = rawSource === 'stripe'
    ? 'Stripe checkout'
    : rawSource === 'free-order'
      ? 'Free claim'
      : rawSource

  const rows = [
    ['Order', id],
    ['Date', date],
    ['Customer', customer],
    ['Payment method', method],
    ['Card', card],
    ['Status', status],
    ['Source', source],
    ['Payment reference', stripeSessionId],
  ].filter(([, value]) => value)

  const text = [
    `New order on ${site}`,
    '',
    product || 'Purchase',
    amount,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    `This is an automated order notification from ${site}.`,
  ].join('\n')

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>New order</title>
  </head>
  <body style="margin:0;padding:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#1a2433">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;padding:24px 12px">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e3e9f2;border-radius:10px;overflow:hidden">
            <tr>
              <td style="background:#0b1220;padding:22px 28px">
                <div style="color:#ffffff;font-size:18px;font-weight:bold;letter-spacing:0.5px">${escapeHtml(site)}</div>
                <div style="color:#93b4cc;font-size:12px;margin-top:4px">New purchase notification</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px">
                <p style="margin:0 0 8px;color:#5b6b80;font-size:13px;text-transform:uppercase;letter-spacing:0.6px">New order received</p>
                <h1 style="margin:0 0 10px;font-size:22px;line-height:1.3;color:#111a29">${escapeHtml(product || 'Purchase')}</h1>
                <div style="display:inline-block;background:#e8f6fd;color:#0384bb;font-size:24px;font-weight:bold;padding:8px 14px;border-radius:8px;margin-bottom:22px">${escapeHtml(amount)}</div>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
                  ${rows.map(([label, value]) => `
                    <tr>
                      <td style="padding:10px 0;border-top:1px solid #eef2f7;color:#6b7a8d;white-space:nowrap;vertical-align:top;width:150px">${escapeHtml(label)}</td>
                      <td style="padding:10px 0;border-top:1px solid #eef2f7;color:#111a29;word-break:break-word">${escapeHtml(value)}</td>
                    </tr>
                  `).join('')}
                </table>
              </td>
            </tr>
            <tr>
              <td style="background:#f7f9fc;border-top:1px solid #e3e9f2;padding:16px 28px;color:#8a97a8;font-size:12px;line-height:1.5">
                Automated order notification from ${escapeHtml(site)}. Please do not reply to this email.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  await sendMail({
    to: config.orderNotifyEmail,
    siteName: site,
    subject: product ? `New order: ${product}` : `New order ${id}`.trim(),
    text,
    html,
  })
}
