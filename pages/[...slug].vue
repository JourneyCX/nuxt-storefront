<script setup lang="ts">
import type { PuckPageData } from '~/server/utils/stratum'
import { viewState, errorStatus } from '~/utils/viewState'
import { fallbackSlug } from '~/utils/pageFallback'

// tenantId is populated by the server middleware (event.context.tenantId).
// useRequestEvent() returns the H3 event during SSR and null on the client;
// the factory runs once on the server and the value is serialised into the
// payload, so client-side hydration picks it up without calling it again.
const tenantId = useState<number>('sb_tenantId', () => {
  const ev = useRequestEvent()
  return (ev?.context?.tenantId as number) ?? 0
})

const route  = useRoute()

const slug = computed(() =>
  Array.isArray(route.params.slug)
    ? route.params.slug.join('/') || 'home'
    : route.params.slug || 'home'
)

if (!tenantId.value) {
  throw createError({ statusCode: 404, statusMessage: 'Store not found' })
}

// Same-origin fetch to this app's own /api/published-page, NOT a direct call to config.stratumInternalUrl: that value is server-only
// and is undefined the moment this code runs in the browser. Going from a trade order's "Continue shopping" to the home page is an
// in-app navigation, ran the old direct call in the browser, got nothing and threw a (non-fatal) 404, which left the header and footer
// with no page between them (Decision Log #154). Product and blog pages already work this way.
const requestFetch = useRequestFetch()

type Answer = { state: 'ok'; page: PuckPageData } | { state: 'missing' } | { state: 'failed' }
const { data: answer, status, refresh } = await useAsyncData<Answer>(
  `page-${tenantId.value}-${slug.value}`,
  async () => {
    const one = async (name: string): Promise<Answer> => {
      try {
        const page = await requestFetch<PuckPageData>('/api/published-page', { query: { tenantId: tenantId.value, slug: name } })
        return page?.puckJson ? { state: 'ok', page } : { state: 'missing' }
      } catch (e) {
        // 404 = Stratum answered "no such page". Anything else (network, 5xx) is a failed call, which must never read as "not found".
        return errorStatus(e) === 404 ? { state: 'missing' } : { state: 'failed' }
      }
    }
    const own = await one(slug.value)
    // /shop with no page of that name: the theme's collection page serves it (utils/pageFallback.ts). A page called "shop" always wins.
    const alt = fallbackSlug(slug.value)
    return own.state === 'missing' && alt ? one(alt) : own
  },
  // On the server the page waits for the answer (so the status code and the HTML are right); in the browser an in-app visit shows the
  // loading state instead of freezing the old page while it waits.
  { server: true, lazy: import.meta.client }
)

const view = computed(() => viewState({
  answered: status.value === 'success' || status.value === 'error',
  failed: answer.value?.state === 'failed' || status.value === 'error',
  hasData: answer.value?.state === 'ok',
  nothingIs: 'missing',
}))

// Not found only once Stratum really answered "nothing". Fatal, so the 404 page replaces the layout and the response status is 404.
if (view.value === 'missing') {
  throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
}
watch(view, (v) => {
  if (v === 'missing') showError(createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true }))
})
if (import.meta.server && view.value === 'failed') setResponseStatus(useRequestEvent()!, 502)

const puckJson = computed(() => (answer.value?.state === 'ok' ? answer.value.page.puckJson : null))
</script>

<template>
  <StorefrontRenderer v-if="view === 'ready' && puckJson" :puck-json="puckJson" />

  <div v-else-if="view === 'failed'" role="alert" data-testid="page-failed" style="max-width:480px;margin:96px auto;padding:0 16px;text-align:center;color:#4a5568">
    <p style="font-size:18px;margin:0 0 16px">This page could not be loaded just now.</p>
    <button type="button" style="background:#2b6cb0;color:#fff;border:none;border-radius:6px;padding:10px 22px;font-weight:600;cursor:pointer" @click="refresh()">Try again</button>
  </div>

  <div v-else role="status" aria-live="polite" data-testid="page-loading" style="max-width:1100px;margin:48px auto;padding:0 16px">
    <div style="height:320px;border-radius:8px;background:#edf2f7" />
    <p style="color:#a0aec0;font-size:14px;text-align:center;margin:16px 0 0">Loading…</p>
  </div>
</template>
