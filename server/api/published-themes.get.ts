import { fetchPublishedThemesChecked } from '~/server/utils/stratum'

// Same-origin route for the public theme gallery (pages/themes/index.vue). config.stratumInternalUrl is server-only, so the page
// cannot call Stratum itself once it runs in the browser (an in-app visit); it asks this route instead (Decision Log #154).
// 200 {themes} (possibly empty), 502 when the call itself failed.
export default defineEventHandler(async () => {
  const themes = await fetchPublishedThemesChecked(useRuntimeConfig().stratumInternalUrl)
  if (themes === null) throw createError({ statusCode: 502, statusMessage: 'The themes could not be loaded.' })
  return { themes }
})
