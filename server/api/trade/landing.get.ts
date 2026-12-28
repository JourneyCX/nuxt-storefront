import { tradeState } from '~/server/utils/tradeContext'
import { fetchPublishedPage } from '~/server/utils/stratum'
import { decideLanding } from '~/utils/tradeLanding'
import { getRawQuery } from '~/server/utils/http-compat'

// GET /api/trade/landing?next=... -- the page to open after a trade sign-in. The home page counts only if Stratum has it published;
// without one (a store with no pages) the buyer goes to the trade account instead of a 404. Only for a store with trade pages.
export default defineEventHandler(async (event) => {
  const t = tradeState(event)
  if (!t.enabled) throw createError({ statusCode: 404, statusMessage: 'Page not found' })
  const tenantId = (event.context.tenantId as number) ?? 0
  const home = tenantId ? await fetchPublishedPage(useRuntimeConfig(event).stratumInternalUrl as string, tenantId, 'home') : null
  const hasHome = !!(home && (home as any).puckJson)
  return { path: decideLanding(getRawQuery(event).next, hasHome) }
})
