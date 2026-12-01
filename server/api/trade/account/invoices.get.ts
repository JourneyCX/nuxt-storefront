import { getRawQuery } from '~/server/utils/http-compat'
import { accountCall } from '~/server/utils/tradeAccountApi'
import { getRawQuery } from '~/server/utils/http-compat'
import { parseInvoiceQuery } from '~/utils/tradeAccount'

// getRawQuery(), NOT h3's getQuery(): on this runtime event.node.req.url is a path, so getQuery() throws ERR_INVALID_URL (see http-compat.ts).
// GET /api/trade/account/invoices?status=open&after=... -- a page of the company's invoices and credit notes. Filter and cursor are validated here
// and again by the back office; a company is never named by the browser.
export default defineEventHandler(async (event) => {
  const { status, after } = parseInvoiceQuery(getRawQuery(event))
  const d = await accountCall(event, 'account_invoices', { status, ...(after ? { after } : {}) })
  return { status: d.status_filter, rows: d.rows, next_after: d.next_after }
})
