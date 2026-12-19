<script setup lang="ts">
import { rateEtaLabel } from '~/utils/shippingEta'
import type { WcCheckoutPayload, WcOrder } from '~/server/utils/woocommerce'
import { rateTitle } from '~/utils/shippingLabel'
import { countedPriceMinor, priceToMinor } from '~/utils/shippingChoice'
import { orderAddresses, addressComplete } from '~/utils/checkoutAddress'
import { isCollectionRate, collectionInfo, codDescription } from '~/utils/collection'
import { PAYMENT_UNAVAILABLE_MESSAGE, usablePaymentMethods, noPaymentMethod, paymentChoiceValid, checkoutErrorText } from '~/utils/paymentAvailability'

const { cart, cartLoading, cartLoaded, itemCount, fetchCart } = useCart()
// The courier/rate choice is now made on /cart (before any contact/billing
// details exist -- see docs on that page), not here. quoteAddress carries
// the city/postcode/country/state already given there so this page doesn't
// ask twice.
const { quoteAddress, selectedRate } = useShippingQuote()

// Matches the fix in cart.vue -- NOT cart.value?.needs_shipping (WooCommerce's
// own native-zones flag, false whenever the store has zero WC zones
// regardless of an external provider like Courier Guy being active). See
// cart.vue's cartNeedsShipping for the full explanation; both pages must
// agree on this or a cart /cart correctly treats as needing shipping could
// reach this page and have its city/postcode/country requirement silently
// skipped by canSubmit below.
const cartNeedsShipping = computed(() => itemCount.value > 0)

const { account, fetchAccount } = useAccount()

// "VAT Included" is shown only for a merchant that is VAT-registered today (Stratum decides). Not registered: no VAT wording.
const { data: vatInfo } = useFetch<{ vatApplies: boolean }>('/api/vat-info', { lazy: true, server: false })

onMounted(async () => {
  await fetchCart()
  // Landed here directly (no /cart visit this session, or a hard refresh
  // that dropped the in-memory selection) with a cart that still needs a
  // courier choice -- bounce back to /cart rather than let placeOrder()
  // submit with no shipping resolved.
  // #163: nor with a choice the cart does not count -- /cart applies it again.
  // Nor without the cart's address: it is the order's address, and this page cannot type one.
  if (cartNeedsShipping.value && (!selectedRate.value || !shippingCounted.value || !addressComplete(quoteAddress))) {
    navigateTo('/cart')
  }

  // Prefill from a logged-in shopper's account: who is ordering, and their saved billing address (shown, editable). The
  // delivery address is only ever the one given on /cart (#163, utils/checkoutAddress.ts).
  await fetchAccount()
  if (account.value?.billing) {
    const b = account.value.billing
    form.first_name = b.first_name || form.first_name
    form.last_name  = b.last_name  || form.last_name
    form.email      = account.value.email || form.email
    form.phone      = b.phone      || form.phone
    if (b.address_1) {
      Object.assign(billing, { address_1: b.address_1, city: b.city ?? '', state: b.state ?? '', postcode: b.postcode ?? '', country: b.country || billing.country })
      billingSame.value = false
    }
  }
})

// Matches server/api/orders/[id].get.ts's OrderConfirmation exactly (the
// REST v3-backed, guest-safe order lookup originally built for the PayFast
// return flow) -- reused here for the COD confirmation screen too, since
// the Store API checkout response itself doesn't actually carry total/
// currency/payment_method_title (see WcOrder's docblock).
interface OrderConfirmation {
  id: number
  status: string
  currency: string
  total: string
  firstName: string
  email: string
  paymentMethodTitle: string
}

const order   = ref<OrderConfirmation | null>(null)
const orderCurrencySymbol = ref('')
const loading = ref(false)
const error   = ref('')

// The delivery address is the one given on /cart, already used to price delivery, and is shown read-only below (see
// the redirect guard above and the Change link). The billing address is its own, the same unless the shopper unticks it.
const form = reactive({
  first_name: '',
  last_name:  '',
  email:      '',
  phone:      '',
})

const billingSame = ref(true)
const billing = reactive({ address_1: '', city: '', state: '', postcode: '', country: quoteAddress.country })
const billingProvinceOptions = computed(() => STATE_OPTIONS[billing.country] ?? null)
const billingComplete = computed(() => billingSame.value || (addressComplete(billing) && (!billingProvinceOptions.value || !!billing.state)))
const provinceOptions = computed(() => STATE_OPTIONS[quoteAddress.country] ?? null)
const collecting = computed(() => isCollectionRate(selectedRate.value))

// Discount/coupon amounts were already applied to the real cart on /cart --
// cart.totals below already reflects them, same as total_shipping does for
// a woocommerce_native rate.
const discountMinor = computed(() => parseFloat(cart.value?.totals.total_discount ?? '0') || 0)

// #163: a WooCommerce rate counts only when the real cart charges it (utils/shippingChoice.ts).
const shippingCounted = computed(() => {
  const rate = selectedRate.value
  if (!rate) return false
  return rate.provider !== 'woocommerce_native' || countedPriceMinor(cart.value, rate.service_code) !== null
})
const shippingResolved = computed(() => !cartNeedsShipping.value || (!!selectedRate.value && shippingCounted.value))

// A WooCommerce rate shows what the real cart charges for it, never the quoted price in its place (#163). External
// providers never touch that cart, so their price is shown from the selection carried over from /cart.
const shippingMinor = computed(() => {
  const rate = selectedRate.value
  if (!rate) return 0
  if (rate.provider === 'woocommerce_native') return countedPriceMinor(cart.value, rate.service_code) ?? 0
  return priceToMinor(rate.price, cart.value?.totals.currency_minor_unit ?? 2)
})

const shippingDisplayPrice = computed(() => {
  if (!selectedRate.value) return null
  return String(shippingMinor.value) // minor-unit string, as formatPrice() expects
})

// cart.totals.total_price is NOT a safe "products only" base -- WooCommerce
// auto-selects a default shipping-zone rate against the store's base address
// the moment the cart needs shipping, so total_price can already carry an
// estimated shipping cost unrelated to what's actually being charged. Sum
// the line items directly instead so Subtotal is always products-only.
const cartSubtotal = computed(() => {
  const items = cart.value?.items ?? []
  return items.reduce((sum, item) => sum + parseFloat(item.prices.price) * item.quantity, 0)
})

// Total = products subtotal − discount + shipping. The real, authoritative
// total is still confirmed by placeOrder()'s order.total after
// courier (external) options are switched off (#167, utils/deliveryPricing.ts).
const displayTotal = computed(() => {
  const base = cartSubtotal.value - discountMinor.value
  if (!cartNeedsShipping.value || !selectedRate.value) return String(base)
  return String(base + shippingMinor.value)
})

// ── Payment method ────────────────────────────────────────────────────────
// Driven by cart.payment_methods (the Store API's live view of which
// gateways are actually enabled+available right now), not a hardcoded list --
// a store with only COD configured sees just COD, exactly as before; a store
// with PayFast configured (Store Builder ▸ Payment) sees both. Unknown
// gateway ids (anything without copy below) are filtered out rather than
// shown with a blank label. A store that reports NONE has none (Row 174): there is
// no Cash on delivery fallback any more (WooCommerce refused it), the page says so
// and Place Order stays disabled (utils/paymentAvailability.ts).
const paymentMethodMeta: Record<string, { label: string; description: string }> = {
  cod: {
    label: 'Cash on Delivery',
    description: 'Pay in cash when your order is delivered.', // codDescription() words it for a collection
  },
  payfast: {
    label: 'Card / EFT (PayFast)',
    description: 'Pay securely online via PayFast. You’ll be redirected to complete payment, then brought back here.',
  },
}
const availablePaymentMethods = computed(() => usablePaymentMethods(cart.value?.payment_methods, Object.keys(paymentMethodMeta)))
const noPayment = computed(() => noPaymentMethod(cartLoaded.value && !cartLoading.value && (cart.value?.items_count ?? 0) > 0, availablePaymentMethods.value))
const selectedPaymentMethod = ref('')
watch(availablePaymentMethods, (methods) => {
  if (!methods.includes(selectedPaymentMethod.value)) {
    selectedPaymentMethod.value = methods[0] ?? ''
  }
}, { immediate: true })

// WooCommerce's Store API checkout endpoint rejects the order outright with
// "Province is required" if the destination country defines a state list
// and state is blank -- confirmed live. /cart's own canProceed already
// enforces this before a shopper ever reaches this page (see
// provinceResolved there), so this is a safety net, not the primary gate.
const canSubmit = computed(() =>
  form.first_name && form.last_name && form.email &&
  // the address only ever gets populated (quoteAddress,
  // via /cart's delivery step) when cartNeedsShipping is true -- /cart's own
  // Delivery Options section is gated on that same flag, so a cart WC
  // reports as not needing shipping (e.g. no shipping zones configured at
  // all for the store, confirmed live for tenant 80 -- WC_Cart::needs_shipping()
  // short-circuits to false when wc_get_shipping_method_count() is 0,
  // regardless of the product itself needing shipping) never gets asked for
  // them, so requiring them unconditionally here permanently disabled Place
  // Order for any such cart.
  (!cartNeedsShipping.value || (addressComplete(quoteAddress) && (!provinceOptions.value || quoteAddress.state))) &&
  billingComplete.value &&
  (cart.value?.items_count ?? 0) > 0 &&
  paymentChoiceValid(selectedPaymentMethod.value, availablePaymentMethods.value) &&
  shippingResolved.value
)

function formatPrice(amount: string | null | undefined, symbol: string) {
  if (amount == null) return `${symbol}0.00`
  return `${symbol}${(parseFloat(amount) / 100).toFixed(2)}`
}

async function placeOrder() {
  if (!canSubmit.value || loading.value) return
  loading.value = true
  error.value   = ''
  try {
    const payload: WcCheckoutPayload = {
      ...orderAddresses(form, quoteAddress, billingSame.value ? null : billing),
      payment_method: selectedPaymentMethod.value,
    }
    // Captured before fetchCart() below empties the cart -- OrderConfirmation
    // has no currency symbol of its own (only a currency code), and this is
    // simpler and just as correct as a code->symbol lookup table.
    orderCurrencySymbol.value = cart.value?.totals.currency_symbol ?? ''

    const result = await $fetch<WcOrder>('/api/cart/checkout', {
      method: 'POST',
      body:   payload,
    })

    // F12 (2026-10-15): an external shipping rate (Courier Guy/Bob Go) is now attached ON THE SERVER inside
    // /api/cart/checkout itself (and verified), before this response is returned -- it used to be a browser call here, which
    // a closed tab or a failed request silently dropped, leaving the order at WooCommerce's native rate. If the attach
    // fails the server cancels the order and answers with an error, so this code only ever sees a correctly priced order,
    // and the PayFast redirect below can only happen after the attach succeeded.

    // Off-site gateways (anything but COD) need the shopper's browser sent
    // to redirect_url (WooCommerce's "pay for order" page, which itself
    // auto-submits to PayFast) instead of showing the inline confirmation
    // below -- the order isn't actually paid yet at this point, only
    // created. COD's redirect_url is ignored entirely (unchanged from
    // before this gateway existed): its process_payment() completes
    // synchronously, so the inline confirmation is already correct.
    if (selectedPaymentMethod.value !== 'cod' && result.payment_result?.redirect_url) {
      window.location.href = result.payment_result.redirect_url
      return
    }

    // Re-fetch through REST v3 (order_key proves ownership) rather than
    // trusting the checkout response directly -- see WcOrder's docblock and
    // OrderConfirmation above. The order already exists and (for COD) is
    // already paid regardless of whether this lookup succeeds, so a failure
    // here falls back to a minimal confirmation built from what the
    // checkout response does reliably carry, rather than silently dropping
    // back to the order form and risking a shopper re-submitting.
    order.value = await $fetch<OrderConfirmation>(`/api/orders/${result.order_id}`, {
      query: { key: result.order_key },
    }).catch(() => ({
      id: result.order_id,
      status: result.status,
      currency: '',
      total: '',
      firstName: result.billing_address.first_name,
      email: result.billing_address.email,
      paymentMethodTitle: paymentMethodMeta[result.payment_method]?.label ?? result.payment_method,
    }))

    await fetchCart()
  } catch (err: unknown) {
    // The response body's message carries the real WooCommerce reason in full (Row 174: the status text cannot carry an
    // em dash, so it used to arrive with the words run together); the status text is the fallback.
    error.value = checkoutErrorText(err)
  } finally {
    loading.value = false
  }
}

useHead({ title: 'Checkout' })
</script>

<template>
  <!-- Order confirmation -->
  <div v-if="order" style="max-width:680px;margin:80px auto;padding:0 24px;text-align:center">
    <div style="font-size:56px;margin-bottom:16px">✅</div>
    <h1 style="font-size:28px;font-weight:700;color:#1a202c;margin:0 0 12px">Order Confirmed!</h1>
    <p style="font-size:16px;color:#4a5568;margin:0 0 8px">
      Thank you, <strong>{{ order.firstName }}</strong>. Your order <strong>#{{ order.id }}</strong> has been placed.
    </p>
    <p style="font-size:14px;color:#718096;margin:0 0 32px">
      A confirmation email will be sent to <strong>{{ order.email }}</strong>.
    </p>
    <div style="background:#f7f8fa;border-radius:12px;padding:24px;margin-bottom:32px;text-align:left">
      <div v-if="order.total" style="display:flex;justify-content:space-between;margin-bottom:8px">
        <span style="color:#718096">Order total</span>
        <strong style="color:#1a202c">{{ orderCurrencySymbol }}{{ order.total }}</strong>
      </div>
      <div style="display:flex;justify-content:space-between">
        <span style="color:#718096">Payment</span>
        <span style="color:#1a202c">{{ order.paymentMethodTitle }}</span>
      </div>
    </div>
    <a href="/" style="display:inline-block;background:#2b6cb0;color:#fff;padding:14px 32px;border-radius:8px;font-weight:700;text-decoration:none;font-size:16px">
      Continue Shopping
    </a>
  </div>

  <!-- Checkout form -->
  <div v-else style="max-width:1100px;margin:0 auto;padding:48px 24px">
    <nav style="font-size:13px;color:#718096;margin-bottom:32px">
      <a href="/" style="color:#3182ce;text-decoration:none">Home</a>
      <span style="margin:0 8px">›</span>
      <a href="/cart" style="color:#3182ce;text-decoration:none">Cart</a>
      <span style="margin:0 8px">›</span>
      <span>Checkout</span>
    </nav>

    <h1 style="font-size:28px;font-weight:700;color:#1a202c;margin:0 0 32px">Checkout</h1>

    <!-- sb-grid (assets/css/responsive.css) stacks the order-summary sidebar
         below the billing form on mobile instead of squeezing a 380px
         sidebar onto a 375px screen. -->
    <div class="sb-grid" style="display:grid;grid-template-columns:1fr 380px;gap:48px;align-items:start">

      <!-- Billing form -->
      <div>
        <h2 style="font-size:18px;font-weight:600;color:#2d3748;margin:0 0 20px">Your details</h2>

        <!-- sb-grid stacks First/Last Name to 1 column on mobile -->
        <div class="sb-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
          <div>
            <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">
              First Name <span style="color:#e53e3e">*</span>
            </label>
            <input v-model="form.first_name" type="text" placeholder="Jane"
              style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box" />
          </div>
          <div>
            <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">
              Last Name <span style="color:#e53e3e">*</span>
            </label>
            <input v-model="form.last_name" type="text" placeholder="Smith"
              style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box" />
          </div>
        </div>

        <!-- sb-grid stacks Email/Phone to 1 column on mobile -->
        <div class="sb-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
          <div>
            <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">
              Email <span style="color:#e53e3e">*</span>
            </label>
            <input v-model="form.email" type="email" placeholder="jane@example.com"
              style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box" />
          </div>
          <div>
            <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">Phone</label>
            <input v-model="form.phone" type="tel" placeholder="+27 82 000 0000"
              style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box" />
          </div>
        </div>

        <div v-if="cartNeedsShipping" style="margin-bottom:20px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
            <h3 style="font-size:15px;font-weight:600;color:#2d3748;margin:0">{{ collecting ? 'Your address' : 'Delivery address' }}</h3>
            <a href="/cart" style="font-size:12px;color:#3182ce;text-decoration:none">Change</a>
          </div>
          <div style="background:#f7f8fa;border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;font-size:14px;color:#2d3748">
            <div>{{ quoteAddress.address_1 }}</div>
            <div>{{ quoteAddress.city }}</div>
            <div v-if="quoteAddress.state">{{ provinceOptions?.[quoteAddress.state] ?? quoteAddress.state }}</div>
            <div>{{ quoteAddress.postcode }}</div>
            <div>{{ COUNTRY_OPTIONS.find(c => c.code === quoteAddress.country)?.label ?? quoteAddress.country }}</div>
          </div>
        </div>

        <div style="margin-bottom:28px">
          <h3 style="font-size:15px;font-weight:600;color:#2d3748;margin:0 0 10px">Billing address</h3>
          <label style="display:flex;align-items:center;gap:8px;font-size:14px;color:#2d3748;cursor:pointer;margin-bottom:12px">
            <input v-model="billingSame" type="checkbox" style="width:16px;height:16px;accent-color:#3182ce" />
            Same as the delivery address
          </label>
          <template v-if="!billingSame">
            <div style="margin-bottom:12px">
              <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">Street address <span style="color:#e53e3e">*</span></label>
              <input v-model="billing.address_1" type="text" placeholder="Street address" autocomplete="billing street-address"
                style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box" />
            </div>
            <div class="sb-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:12px">
              <div>
                <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">City <span style="color:#e53e3e">*</span></label>
                <input v-model="billing.city" type="text" placeholder="City" autocomplete="billing address-level2"
                  style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box" />
              </div>
              <div>
                <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">Postal code <span style="color:#e53e3e">*</span></label>
                <input v-model="billing.postcode" type="text" placeholder="Postal code" autocomplete="billing postal-code"
                  style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box" />
              </div>
              <div>
                <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">Country <span style="color:#e53e3e">*</span></label>
                <select v-model="billing.country" @change="billing.state = ''"
                  style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box">
                  <option v-for="c in COUNTRY_OPTIONS" :key="c.code" :value="c.code">{{ c.label }}</option>
                </select>
              </div>
              <div v-if="billingProvinceOptions">
                <label style="display:block;font-size:13px;font-weight:600;color:#4a5568;margin-bottom:6px">Province <span style="color:#e53e3e">*</span></label>
                <select v-model="billing.state"
                  style="width:100%;padding:10px 12px;border:1px solid #e2e8f0;border-radius:6px;font-size:14px;box-sizing:border-box">
                  <option value="">Select province</option>
                  <option v-for="(label, code) in billingProvinceOptions" :key="code" :value="code">{{ label }}</option>
                </select>
              </div>
            </div>
          </template>
        </div>

        <!-- Delivery (already chosen on /cart) -->
        <template v-if="cartNeedsShipping">
          <h2 style="font-size:18px;font-weight:600;color:#2d3748;margin:0 0 16px">{{ collecting ? 'Collection' : 'Delivery' }}</h2>
          <div v-if="selectedRate" style="display:flex;align-items:center;justify-content:space-between;border:1.5px solid #3182ce;background:#ebf4ff;border-radius:8px;padding:12px 16px;margin-bottom:24px">
            <span style="font-size:14px;color:#2d3748">
              {{ rateTitle(selectedRate) }}
              <span v-if="rateEtaLabel(selectedRate)" style="color:#a0aec0">({{ rateEtaLabel(selectedRate) }})</span>
            </span>
            <strong style="font-size:14px;color:#2d3748">
              {{ collecting ? 'Free' : formatPrice(shippingDisplayPrice, cart?.totals.currency_symbol ?? '') }}
            </strong>
          </div>
          <div v-if="collectionInfo(selectedRate)" style="margin:-12px 0 24px;font-size:13px;color:#4a5568">
            <strong>Collect your order from:</strong>
            <div style="white-space:pre-line">{{ collectionInfo(selectedRate) }}</div>
          </div>
        </template>

        <!-- Payment method -->
        <h2 style="font-size:18px;font-weight:600;color:#2d3748;margin:0 0 16px">Payment</h2>
        <div v-if="noPayment" id="no-payment-method" role="alert"
          style="background:#fff5f5;border:1px solid #fed7d7;border-radius:8px;padding:12px 16px;margin-bottom:16px;color:#c53030;font-size:14px">
          {{ PAYMENT_UNAVAILABLE_MESSAGE }}
        </div>
        <label v-for="method in availablePaymentMethods" :key="method"
          style="display:block;border:2px solid #e2e8f0;border-radius:8px;padding:16px;margin-bottom:12px;cursor:pointer"
          :style="{ borderColor: selectedPaymentMethod === method ? '#3182ce' : '#e2e8f0', background: selectedPaymentMethod === method ? '#ebf4ff' : '#fff' }">
          <span style="display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;color:#2b6cb0">
            <input type="radio" name="payment_method" :value="method" v-model="selectedPaymentMethod"
              style="width:16px;height:16px;accent-color:#3182ce" />
            {{ paymentMethodMeta[method]?.label ?? method }}
          </span>
          <p style="margin:8px 0 0 26px;font-size:13px;color:#4a5568">
            {{ method === 'cod' ? codDescription(selectedRate) : paymentMethodMeta[method]?.description }}
          </p>
        </label>

        <div v-if="error" style="background:#fff5f5;border:1px solid #fed7d7;border-radius:8px;padding:12px 16px;margin-bottom:16px;color:#c53030;font-size:14px">
          {{ error }}
        </div>

        <button
          @click="placeOrder"
          :disabled="!canSubmit || noPayment || loading || cartLoading"
          :style="{
            width: '100%', padding: '16px', background: canSubmit ? '#2b6cb0' : '#a0aec0',
            color: '#fff', border: 'none', borderRadius: '8px',
            fontSize: '18px', fontWeight: 700, cursor: canSubmit ? 'pointer' : 'not-allowed',
          }"
        >
          {{ loading ? 'Placing Order…' : 'Place Order' }}
        </button>
      </div>

      <!-- Order summary -->
      <div style="background:#f7f8fa;border-radius:12px;padding:24px;position:sticky;top:24px">
        <h2 style="font-size:16px;font-weight:700;color:#1a202c;margin:0 0 16px">Order Summary</h2>

        <div v-if="cartLoading || !cartLoaded" style="text-align:center;padding:32px;color:#a0aec0;font-size:14px">
          Loading cart…
        </div>

        <div v-else-if="!cart || cart.items.length === 0" style="text-align:center;padding:24px;color:#a0aec0;font-size:14px">
          Your cart is empty. <a href="/" style="color:#3182ce">Shop now</a>
        </div>

        <div v-else>
          <div v-for="item in cart.items" :key="item.key"
            style="display:flex;gap:12px;padding:12px 0;border-bottom:1px solid #e2e8f0">
            <img v-if="item.images?.[0]"
              :src="item.images[0].src" :alt="item.name"
              style="width:56px;height:56px;object-fit:cover;border-radius:6px;flex-shrink:0" />
            <div v-else style="width:56px;height:56px;background:#e2e8f0;border-radius:6px;flex-shrink:0" />
            <div style="flex:1;min-width:0">
              <p style="margin:0 0 2px;font-size:13px;font-weight:600;color:#2d3748;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                {{ item.name }}
              </p>
              <p v-if="item.variation?.length" style="margin:0 0 2px;font-size:12px;color:#4a5568">{{ item.variation.map(v => `${v.attribute}: ${v.value}`).join(', ') }}</p>
              <p style="margin:0;font-size:12px;color:#718096">Qty: {{ item.quantity }}</p>
            </div>
            <span style="font-size:13px;font-weight:700;color:#2d3748;white-space:nowrap;flex-shrink:0">
              {{ item.prices.currency_symbol }}{{ (parseFloat(item.prices.price) / 10 ** item.prices.currency_minor_unit).toFixed(2) }}
            </span>
          </div>

          <div style="display:flex;justify-content:space-between;padding-top:12px;font-size:13px;color:#4a5568">
            <span>Subtotal</span>
            <span>{{ formatPrice(String(cartSubtotal), cart.totals.currency_symbol) }}</span>
          </div>

          <div v-if="discountMinor > 0" style="display:flex;justify-content:space-between;padding-top:8px;font-size:13px;color:#276749">
            <span>Discount</span>
            <span>−{{ formatPrice(String(discountMinor), cart.totals.currency_symbol) }}</span>
          </div>

          <div v-if="cartNeedsShipping" style="display:flex;justify-content:space-between;padding-top:8px;font-size:13px;color:#4a5568">
            <span>{{ collecting ? 'Collection' : 'Shipping' }}</span>
            <span v-if="!selectedRate">Not available</span>
            <span v-else-if="collecting">{{ selectedRate.service_name }} — Free</span>
            <span v-else>{{ formatPrice(shippingDisplayPrice, cart.totals.currency_symbol) }}</span>
          </div>

          <div style="display:flex;justify-content:space-between;padding-top:16px">
            <span style="font-size:16px;font-weight:600;color:#1a202c">Total <span v-if="vatInfo?.vatApplies" style="font-weight:400;font-size:12px;color:#a0aec0">(VAT Included)</span></span>
            <strong style="font-size:18px;color:#1a202c">
              {{ formatPrice(displayTotal, cart.totals.currency_symbol) }}
            </strong>
          </div>
        </div>
      </div>

    </div>
  </div>
</template>
