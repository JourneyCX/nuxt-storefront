// Decision Log #164: "Collect from us". Stratum marks the rate (is_collection) and carries the collection address and
// instructions the merchant wrote. Pure, shared by pages/cart.vue and pages/checkout.vue; tested in tests/collection.test.ts.

export const COLLECTION_METHOD_ID = 'stratum_collect'

interface RateLike {
  service_code?: string | null
  is_collection?: boolean
  collection_info?: string | null
}

export function isCollectionRate(rate: RateLike | null | undefined): boolean {
  return !!rate && (rate.is_collection === true || rate.service_code === COLLECTION_METHOD_ID)
}

export function collectionInfo(rate: RateLike | null | undefined): string {
  return isCollectionRate(rate) ? (rate?.collection_info ?? '').trim() : ''
}

/** What the Cash on Delivery option says: nothing is "delivered" on a collection order. */
export function codDescription(rate: RateLike | null | undefined): string {
  return isCollectionRate(rate) ? 'Pay in cash when you collect your order.' : 'Pay in cash when your order is delivered.'
}
