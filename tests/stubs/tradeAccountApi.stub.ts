// Stand-in for server/utils/tradeAccountApi.ts in tests/tradeAccountRoutes.test.ts: records what the route asked for and answers with fixed data.
export const calls: Array<{ action: string; body: Record<string, unknown> }> = []

export async function accountCall(_event: unknown, action: string, body: Record<string, unknown> = {}): Promise<any> {
  calls.push({ action, body })
  if (action === 'account_invoices') return { status_filter: body.status, rows: [], next_after: null }
  return { success: true, opening_minor: 0, closing_minor: 0, lines: [], truncated: false }
}
