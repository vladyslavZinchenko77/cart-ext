# Cart Drawer

Custom cart drawer built on Web Components (`<simple-cart-drawer>`). Renders as an app block in `<body>`, hijacks the native theme cart drawer and replaces it. Works with any theme without modifying theme code. Feature logic (discount code, dynamic checkout, limit tag) ported from the boyzsh theme.

## Implemented Features

### Discount Code

Logic ported from the boyzsh theme (`assets/global.js` → `setupCartDrawerDiscount`), adapted for Web Component architecture.

**How it works:**
1. User enters a promo code and clicks "Apply" (or presses Enter)
2. `GET /discount/{code}` — standard Shopify endpoint to apply the code
3. `GET /cart.js` — checks `cart.discount_codes` array for a matching code with `applicable: true`
4. If not applied immediately — retries after 300ms (Shopify sometimes processes with a delay)
5. UI updates: subtotal, savings, applied discounts

**UI states:**
- Loading — button shows a spinner, input is disabled
- Success — green message, input is cleared
- Error — red message "Please enter a valid discount code."

**Applied discounts** are displayed between the promo code section and subtotal, showing a tag icon and discount amount. Rendered from `cart.cart_level_discount_applications`.

**Setting:** `show_discount_code` checkbox in Theme Editor (default: `true`). Hides the entire promo code section including applied discounts when unchecked.

**Key methods in SimpleCartDrawer:**
- `handleApplyDiscount()` — main handler
- `applyDiscountCode(code)` — API call + verification
- `renderAppliedDiscounts(cart)` — renders applied discount badges
- `updateSavings(cart)` — dynamically calculates total savings
- `setDiscountBusy(bool)` / `showDiscountMessage(type, text)` — UI helpers

---

### Dynamic Checkout Buttons (PayPal, Google Pay, Shop Pay)

Logic ported from the boyzsh theme (`assets/cart-drawer.js`).

**How it works:**
1. On drawer open, `loadAdditionalCheckout()` is called
2. `GET /cart?view=ajax_additional` — fetches Shopify dynamic checkout buttons
3. HTML is injected into the `[data-additional-checkout]` container
4. Loaded only once (tracked via `is-loaded` class)

**Theme dependency:** requires `templates/cart.ajax_additional.liquid` in the active store theme:
```liquid
{% layout none %}
{{ content_for_additional_checkout_buttons }}
```

**Store settings dependency:** buttons only appear if alternative payment methods are enabled in Settings → Payments (PayPal, Shop Pay, etc.).

If the template is missing or no payment methods are configured — the container stays empty and is hidden via CSS (`:empty { display: none }`).

---

### Limit Tag

Products tagged with `limit` hide the quantity selector — fixed at 1 unit.

**How it works:**
- Server render: Liquid checks `item.product.tags` for the `limit` tag
- JS render (after cart updates): `fetchLimitInfoForNewItems()` fetches `/products/{handle}.js` and checks `product.tags.includes('limit')`
- If the tag is found — the quantity block (+/-) is hidden via the `hidden` CSS class

**Storage:** `this.limitItems` — a Map where key = `item.key`, value = `boolean`
