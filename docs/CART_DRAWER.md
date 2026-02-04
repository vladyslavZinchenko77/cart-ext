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

---

### Free Shipping Progress Bar

Multi-segment progress bar that tracks cart total against configurable thresholds (e.g. free gift, free shipping, discount). Displays remaining amount to the next milestone and a success message when all milestones are reached.

**How it works:**
1. Merchant configures 1–3 threshold sections in Theme Editor, each with a monetary value and label
2. On page load, Liquid calculates initial fill percentages for each segment based on `cart.total_price`
3. On cart updates (item add/remove, quantity change, drawer open), `updateFreeShipping()` recalculates fills
4. Progress message dynamically shows how much more the customer needs to spend to reach the next milestone
5. When all thresholds are reached — a configurable success message is displayed

**Fill calculation per segment:**
- `total >= threshold` → 100%
- `total > prev_threshold` → `(total - prev_threshold) / (threshold - prev_threshold) * 100`
- `total <= prev_threshold` → 0%

**Message placeholders:**
- `##value##` — remaining amount to next threshold (formatted as currency)
- `##label##` — label of the next uncompleted milestone

**Multi-currency:** if `window.EXCHANGE.ex()` is available, amounts are converted via the exchange function before display.

**Settings:**

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `enable_free_shipping` | checkbox | `false` | Enable/disable the entire bar |
| `shipping_sections_count` | select | `3` | Number of milestone segments (1, 2, or 3) |
| `shipping_section_[1-3]_value` | number | 5900 / 7800 / 11900 | Threshold in cents |
| `shipping_section_[1-3]_label` | text | FREE GIFT / FREE SHIPPING / $15 DISCOUNT | Milestone label |
| `shipping_message` | textarea | `Spend another ##value## to get ##label##!` | Progress message template |
| `shipping_success_message` | text | `You've unlocked all rewards!` | Message when all milestones are reached |
| `shipping_bar_color` | color | `#05aff2` | Bar background color |
| `shipping_bar_fill_color` | color | `#ffffff` | Segment fill color |

**Key methods in SimpleCartDrawer:**
- `updateFreeShipping()` — recalculates segment fills and message on cart changes
- Called from `open()` (drawer open) and `updateCartUI()` (after cart AJAX updates)

**UI structure:**
- `.simple-cart-drawer__free-shipping` — outer container with background color
- `.simple-cart-drawer__free-shipping-track` — flex row of segments with 4px gaps
- `.simple-cart-drawer__free-shipping-segment` — individual segment with rounded corners and overflow hidden
- `.simple-cart-drawer__free-shipping-segment-fill` — animated fill bar (transition: `width 0.4s ease`)
- `.simple-cart-drawer__free-shipping-labels` — threshold labels row below the bar
- `.simple-cart-drawer__free-shipping-message` — progress/success message
