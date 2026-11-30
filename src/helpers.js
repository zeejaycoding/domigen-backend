import { ObjectId } from 'mongodb'
import { collections } from './db.js'

const LOGO_URL = '/images/main%20logo.jpeg?v=20261130'

export const DEFAULT_SETTINGS = {
  name: 'DOMIGEN',
  tagline: 'Gaming . accounts . tools',
  logo: LOGO_URL,
}

// Product credentials are never included in public product payloads or socket
// broadcasts. Only these known keys are copied in/out of storage.
const CREDENTIAL_FIELDS = [
  'accountLogin',
  'accountPassword',
  'emailProvider',
  'emailLogin',
  'emailPassword',
]

export function credentialFields(value) {
  const source = value && typeof value === 'object' ? value : {}
  return CREDENTIAL_FIELDS.reduce((fields, key) => {
    fields[key] = String(source[key] ?? '').trim().slice(0, 500)
    return fields
  }, {})
}

export function hasCredentials(value) {
  return Object.values(credentialFields(value)).some(Boolean)
}

// Only keys actually present in the incoming object are changed. This lets the
// admin form send a blank password meaning "keep the current one".
function mergeCredentials(incoming, existing) {
  const source = incoming && typeof incoming === 'object' ? incoming : {}
  return CREDENTIAL_FIELDS.reduce((fields, key) => {
    const provided = Object.prototype.hasOwnProperty.call(source, key)
      && source[key] !== undefined
      && source[key] !== null
    fields[key] = provided
      ? String(source[key]).trim().slice(0, 500)
      : String(existing?.[key] ?? '').trim().slice(0, 500)
    return fields
  }, {})
}

export function isEmail(value) {
  return /^\S+@\S+\.\S+$/.test(String(value || '').trim())
}

export function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function asNumber(value, fallback) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function publicId(doc) {
  if (doc?.id !== undefined && doc.id !== null && doc.id !== '') {
    const numeric = asNumber(doc.id, null)
    return numeric === null ? String(doc.id) : numeric
  }
  return doc?._id ? String(doc._id) : ''
}

async function toObjectId(value) {
  try {
    return ObjectId.isValid(value) ? new ObjectId(value) : null
  } catch {
    return null
  }
}

export async function findById(collection, id) {
  if (id === undefined || id === null || id === '') return null

  const objectId = await toObjectId(id)
  const clauses = [{ id: String(id) }]
  const numeric = asNumber(id, null)
  // NEVER add { id: null }: MongoDB matches missing fields for null, so that
  // clause would match every document in collections without an `id` field
  // (tickets), making findOne return the wrong record.
  if (numeric !== null) clauses.push({ id: numeric })
  if (objectId) clauses.push({ _id: objectId })
  return collection.findOne({ $or: clauses })
}

export async function nextNumericId(collection) {
  const docs = await collection.find({}, { projection: { id: 1 } }).toArray()
  return docs.reduce((max, doc) => Math.max(max, asNumber(doc.id, 0)), 0) + 1
}

export async function nextOrderId() {
  const docs = await collections.payments()
    .find({}, { projection: { id: 1 } })
    .toArray()
  const highest = docs.reduce((max, doc) => {
    const match = String(doc.id || '').match(/\d+$/)
    return Math.max(max, match ? Number(match[0]) : 0)
  }, 1041)
  return `NG-${highest + 1}`
}

export function publicProduct(doc) {
  if (!doc) return null
  const { _id, passwordHash, credentials, ...rest } = doc
  const product = { ...rest }
  // Credentials are delivered only by the purchase-gated member endpoint.
  // A boolean lets admin/product lists show whether a set is configured.
  product.hasCredentials = hasCredentials(credentials)
  product.id = publicId(doc)
  product.images = Array.isArray(product.images) ? product.images.filter(Boolean) : []
  if (!product.images.length && product.image) product.images = [product.image]
  product.features = Array.isArray(product.features) ? product.features.filter(Boolean) : []
  product.video = typeof product.video === 'string' ? product.video : ''
  product.published = product.published || new Date().toISOString().slice(0, 10)
  product.publishedAt = product.publishedAt || `${product.published} 00:00:00`
  product.badge = product.badge || ''
  if (String(product.badge).toLowerCase() === 'free') product.price = 0
  product.contact = product.contact || 'DOMIGEN Team'
  product.version = product.version || '1.0'
  product.sold = Math.max(0, asNumber(product.sold, 0))
  product.featured = Boolean(
    product.featured || ['Featured', 'Bestseller'].includes(product.badge),
  )
  product.latest = Boolean(product.latest || product.badge === 'New')
  product.slug = product.slug || `${product.id}-${slugify(product.title)}`
  return product
}

/** Admin-only product view: public fields plus the editable credential set. */
export function adminProduct(doc) {
  const product = publicProduct(doc)
  if (!product) return null
  product.credentials = credentialFields(doc?.credentials)
  return product
}

export function normalizeProductInput(body = {}, existing = {}) {
  const title = String(body.title ?? existing.title ?? '').trim()
  const id = publicId(existing) || asNumber(body.id, 0)
  const published = String(body.published ?? existing.published ?? new Date().toISOString().slice(0, 10))
  const providedSlug = String(body.slug ?? '').trim()
  const slug = providedSlug || `${id}-${slugify(title)}`
  const badge = String(body.badge ?? existing.badge ?? '').trim()
  const price = badge.toLowerCase() === 'free'
    ? 0
    : Math.max(0, asNumber(body.price ?? existing.price ?? 0, 0))

  const product = {
    id: asNumber(id, String(existing._id || '')),
    slug,
    title,
    game: String(body.game ?? existing.game ?? 'MW3').trim(),
    category: String(body.category ?? existing.category ?? 'Mod').trim(),
    price,
    badge,
    contact: String(body.contact ?? existing.contact ?? 'DOMIGEN Team').trim() || 'DOMIGEN Team',
    published,
    publishedAt: String(
      body.publishedAt ??
        existing.publishedAt ??
        `${published} ${new Date().toISOString().slice(11, 19)}`,
    ),
    version: String(body.version ?? existing.version ?? '1.0').trim() || '1.0',
    description: String(body.description ?? existing.description ?? '').trim(),
    image: typeof body.image === 'string' ? body.image : existing.image || '',
    images: Array.isArray(body.images)
      ? body.images.filter((item) => typeof item === 'string' && item)
      : existing.images || [],
    video: typeof body.video === 'string' ? body.video.trim() : existing.video || '',
    features: Array.isArray(body.features)
      ? body.features.filter((item) => typeof item === 'string' && item)
      : existing.features || [],
    // Empty strings clear a field; omitted keys keep the previously saved
    // value (the admin form leaves passwords blank when editing).
    credentials: mergeCredentials(body.credentials, existing.credentials),
    // Sales count is managed by checkout, never by the product form.
    sold: Math.max(0, asNumber(existing.sold, 0)),
  }

  product.featured = Boolean(
    body.featured ?? existing.featured ?? ['Featured', 'Bestseller'].includes(product.badge),
  )
  product.latest = Boolean(body.latest ?? existing.latest ?? product.badge === 'New')

  if (!product.images.length && product.image) product.images = [product.image]
  return product
}

export function publicPayment(doc) {
  if (!doc) return null
  const { _id, ...rest } = doc
  const payment = { ...rest }
  payment.id = payment.id || String(_id)
  payment.amount = asNumber(payment.amount, 0)
  payment.status = payment.status || ''
  payment.date = payment.date || new Date().toISOString().slice(0, 10)
  // Card details are copied only from the Stripe-backed fields.
  payment.cardBrand = payment.stripeCardBrand || ''
  payment.cardLast4 = payment.stripeCardLast4 || ''
  return payment
}

export function publicUser(doc) {
  if (!doc) return null
  const {
    _id,
    passwordHash,
    password,
    passwordVersion,
    resetTokenHash,
    resetTokenExpires,
    emailVerifyTokenHash,
    emailVerifyExpires,
    emailVerifySentAt,
    notifications,
    ...rest
  } = doc
  const user = { ...rest }
  user.id = publicId(doc)
  user.name = user.name || user.username || String(user.email || 'Member').split('@')[0]
  user.email = user.email || ''
  user.role = user.role || 'Member'
  user.status = user.status || (user.active === false ? 'Suspended' : 'Active')
  user.joined = user.joined || String(user.createdAt || new Date().toISOString()).slice(0, 10)
  return user
}

function ticketReplies(doc, response) {
  if (Array.isArray(doc.replies)) {
    return doc.replies
      .filter((item) => item && typeof item === 'object')
      .map((item, index) => ({
        id: String(item.id || `reply-${index}`),
        author: item.author === 'admin' ? 'admin' : 'member',
        authorName: String(item.authorName || (item.author === 'admin' ? 'Admin' : 'Member')),
        body: String(item.body || ''),
        createdAt: item.createdAt || null,
      }))
      .filter((item) => item.body)
  }

  // Tickets created before reply threads existed only stored the original
  // message and the latest admin response. Show both as the starting thread.
  const replies = []
  if (doc.message) {
    replies.push({
      id: 'initial-message',
      author: 'member',
      authorName: String(doc.name || 'Member'),
      body: String(doc.message),
      createdAt: doc.createdAt || doc.date || null,
    })
  }
  if (response) {
    replies.push({
      id: 'legacy-response',
      author: 'admin',
      authorName: 'Admin',
      body: response,
      createdAt: doc.respondedAt || doc.updatedAt || null,
    })
  }
  return replies
}

export function publicTicket(doc) {
  if (!doc) return null
  const { _id, ...rest } = doc
  const response = String(rest.response || '')
  const replies = ticketReplies(rest, response)
  return {
    ...rest,
    id: String(_id),
    name: String(rest.name || ''),
    subject: String(rest.subject || ''),
    message: String(rest.message || ''),
    status: ['Open', 'In Progress', 'Closed'].includes(rest.status) ? rest.status : 'Open',
    response,
    replies,
    lastReplyBy: replies.length ? replies[replies.length - 1].author : '',
    date: String(rest.date || String(rest.createdAt || '').slice(0, 10)),
  }
}

export function publicSettings(doc) {
  return {
    ...DEFAULT_SETTINGS,
    name: String(doc?.name ?? DEFAULT_SETTINGS.name).slice(0, 60),
    tagline: String(doc?.tagline ?? DEFAULT_SETTINGS.tagline).slice(0, 80),
    logo: DEFAULT_SETTINGS.logo,
  }
}

export function sanitizeSettings(body = {}) {
  return {
    name: String(body.name ?? DEFAULT_SETTINGS.name).trim().slice(0, 60) || DEFAULT_SETTINGS.name,
    tagline: String(body.tagline ?? DEFAULT_SETTINGS.tagline).trim().slice(0, 80) || DEFAULT_SETTINGS.tagline,
    logo: DEFAULT_SETTINGS.logo,
  }
}

export function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}
