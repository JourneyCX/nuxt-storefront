// A store's /shop page. Themes name that slot "collection" (the theme slot list has no "shop"), so a store that has no page called
// "shop" serves its "collection" page at /shop. A page called "shop" always wins.
export function fallbackSlug(slug: string): string | null {
  return slug === 'shop' ? 'collection' : null
}
