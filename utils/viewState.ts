// What a page that waits for data should show (Decision Log #154). "Not found" and "empty" are answers, not the absence of one:
// they may only be shown after the data call has really returned. Until then the page shows a loading state, and a call that
// FAILED (as opposed to returning nothing) shows a retry, never a not-found.
export type ViewState = 'loading' | 'ready' | 'empty' | 'missing' | 'failed'

export interface ViewStateInput {
  /** The data call has returned (successfully or with a failure) at least once. */
  answered: boolean
  /** The call failed (network, server error), as opposed to returning "nothing". */
  failed: boolean
  /** The answer contained something to show. */
  hasData: boolean
  /** What "nothing" means here: a page that does not exist ('missing') or a list with no entries ('empty'). */
  nothingIs?: 'missing' | 'empty'
}

export function viewState(i: ViewStateInput): ViewState {
  if (i.failed) return 'failed'
  if (!i.answered) return 'loading'
  if (i.hasData) return 'ready'
  return i.nothingIs ?? 'empty'
}

/** A fetch error's HTTP status, whatever shape the error has (ofetch's FetchError, an h3 error, or nothing). */
export function errorStatus(e: unknown): number {
  const x = e as { statusCode?: number; status?: number; response?: { status?: number } } | null
  return Number(x?.statusCode ?? x?.status ?? x?.response?.status ?? 0)
}
