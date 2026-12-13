import { defineEventHandler, createError } from 'h3'
import { SHOPPER_ACCOUNTS_ENABLED, shopperAccountRoute } from '~/utils/shopperAccounts'

// Launch (Decision Log 165): shopper sign-up and sign-in are off until a password reset exists. Enforced on the server,
// not only by hiding the header icon. Runs before trade.ts (alphabetical); /trade/* is never matched.
export default defineEventHandler((event) => {
  if (SHOPPER_ACCOUNTS_ENABLED) return
  const route = shopperAccountRoute(event.path ?? '')
  if (!route) return
  if (route === 'api') throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const res = event.node.res
  res.statusCode = 302
  res.setHeader('Location', '/')
  res.end()
})
