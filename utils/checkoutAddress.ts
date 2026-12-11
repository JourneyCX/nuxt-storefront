// Decision Log #163 (point 2): a shopper can have a delivery address and a different billing address. The delivery address
// is typed once, on /cart (it prices delivery) and is shown, read-only, on /checkout; the billing address is the same unless
// the shopper says otherwise. The order's shipping address is always the cart's, never what was typed for billing.
// Pure, tested in tests/checkoutAddress.test.ts.

export interface PostalAddress {
  address_1: string
  city: string
  state: string
  postcode: string
  country: string
}

export interface CheckoutContact {
  first_name: string
  last_name: string
  email: string
  phone: string
}

/** True when street, city, postal code and country are all given (a province is checked separately: not every country has them). */
export function addressComplete(a: PostalAddress): boolean {
  return [a.address_1, a.city, a.postcode, a.country].every(v => v.trim() !== '')
}

function place(a: PostalAddress): PostalAddress {
  return { address_1: a.address_1, city: a.city, state: a.state, postcode: a.postcode, country: a.country }
}

/** `billing` null: the shopper's billing address is the delivery address. */
export function orderAddresses(contact: CheckoutContact, delivery: PostalAddress, billing: PostalAddress | null) {
  const who = { first_name: contact.first_name, last_name: contact.last_name }
  return {
    billing_address: { ...who, email: contact.email, phone: contact.phone, ...place(billing ?? delivery) },
    shipping_address: { ...who, ...place(delivery) },
  }
}
