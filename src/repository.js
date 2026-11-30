import { collections } from './db.js'
import {
  adminProduct,
  DEFAULT_SETTINGS,
  publicPayment,
  publicProduct,
  publicSettings,
  publicTicket,
  publicUser,
} from './helpers.js'

export async function listProducts() {
  const docs = await collections.products().find({}).sort({ _id: 1 }).toArray()
  return docs.map(publicProduct)
}

/** Admin catalogue: includes credentials that publicProduct strips out. */
export async function listAdminProducts() {
  const docs = await collections.products().find({}).sort({ _id: 1 }).toArray()
  return docs.map(adminProduct)
}

export async function listPayments() {
  const docs = await collections.payments().find({}).sort({ date: -1, id: -1 }).toArray()
  return docs.map(publicPayment)
}

export async function listUsers() {
  const docs = await collections.users()
    .find({ status: { $ne: 'Deleted' } })
    .sort({ _id: 1 })
    .toArray()
  return docs.map(publicUser)
}

export async function listTickets() {
  const docs = await collections.tickets()
    .find({})
    .sort({ createdAt: -1, _id: -1 })
    .limit(500)
    .toArray()
  return docs.map(publicTicket)
}

export async function getSettings() {
  const doc = await collections.settings().findOne({ key: 'site' })
  return publicSettings(doc)
}

export async function publicBootstrap() {
  const [products, settings] = await Promise.all([listProducts(), getSettings()])
  return { products, settings }
}

export async function adminBootstrap() {
  const [products, payments, users, tickets, settings] = await Promise.all([
    listAdminProducts(),
    listPayments(),
    listUsers(),
    listTickets(),
    getSettings(),
  ])
  return { products, payments, users, tickets, settings, defaults: DEFAULT_SETTINGS }
}
