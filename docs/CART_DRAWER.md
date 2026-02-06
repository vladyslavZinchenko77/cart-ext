# Cart Drawer

Custom cart drawer built on Web Components (`<simple-cart-drawer>`). Renders as an app block in `<body>`, hijacks the native theme cart drawer and replaces it. Works with any theme without modifying theme code. Feature logic (discount code, dynamic checkout, limit tag) ported from the boyzsh theme.

## File Structure

```
extensions/cart-drawer-ext/
├── assets/
│   ├── cart-drawer.css                  — all styles (layout, animations, responsive)
│   └── cart-drawer.js                   — SimpleCartDrawer Web Component class
├── blocks/
│   └── cart_drawer.liquid               — main block: HTML scaffold, snippet includes, schema
├── snippets/
│   ├── cart-drawer-item.liquid          — single cart item row (used in {% for item in cart.items %})
│   ├── cart-drawer-shipping-bar.liquid  — free shipping progress bar
│   ├── cart-drawer-discount.liquid      — discount code input + applied discounts
│   ├── cart-drawer-recommendations.liquid — "You may also like" panel
│   ├── icon-trash.liquid                — trash SVG icon
│   ├── icon-close.liquid                — close (X) SVG icon
│   ├── icon-minus.liquid                — minus SVG icon
│   └── icon-plus.liquid                 — plus SVG icon
├── locales/
│   └── en.default.json
└── shopify.extension.toml
```

**Architecture:** `cart_drawer.liquid` is the orchestrator — it sets up the `<simple-cart-drawer>` custom element with `data-*` attributes (settings from schema), includes snippets for each UI section, and loads `cart-drawer.js` via `asset_url`. All runtime logic lives in the JS file; Liquid handles only server-side rendering. The JS reads configuration exclusively from `data-*` attributes, so it has no Liquid dependencies.

## Implemented Features

### Discount Code

Logic ported from the boyzsh theme, adapted for Web Component architecture. Implementation in `assets/cart-drawer.js`, markup in `snippets/cart-drawer-discount.liquid`.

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

**Key methods in `assets/cart-drawer.js`:**
- `handleApplyDiscount()` — main handler
- `applyDiscountCode(code)` — API call + verification
- `renderAppliedDiscounts(cart)` — renders applied discount badges
- `updateSavings(cart)` — dynamically calculates total savings
- `setDiscountBusy(bool)` / `showDiscountMessage(type, text)` — UI helpers

---

### Dynamic Checkout Buttons (PayPal, Google Pay, Shop Pay)

Implementation in `assets/cart-drawer.js` (`loadAdditionalCheckout` method).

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
- Server render: `snippets/cart-drawer-item.liquid` checks `item.product.tags` for the `limit` tag
- JS render (after cart updates): `fetchLimitInfoForNewItems()` in `assets/cart-drawer.js` fetches `/products/{handle}.js` and checks `product.tags.includes('limit')`
- If the tag is found — the quantity block (+/-) is hidden via the `hidden` CSS class

**Storage:** `this.limitItems` — a Map where key = `item.key`, value = `boolean`

---

### Free Shipping Progress Bar

Multi-segment progress bar that tracks cart total against configurable thresholds (e.g. free gift, free shipping, discount). Displays remaining amount to the next milestone and a success message when all milestones are reached. Markup in `snippets/cart-drawer-shipping-bar.liquid`, runtime updates in `assets/cart-drawer.js`.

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

**Key methods in `assets/cart-drawer.js`:**
- `updateFreeShipping()` — recalculates segment fills and message on cart changes
- Called from `open()` (drawer open) and `updateCartUI()` (after cart AJAX updates)

**UI structure:**
- `.simple-cart-drawer__free-shipping` — outer container with background color
- `.simple-cart-drawer__free-shipping-track` — flex row of segments with 4px gaps
- `.simple-cart-drawer__free-shipping-segment` — individual segment with rounded corners and overflow hidden
- `.simple-cart-drawer__free-shipping-segment-fill` — animated fill bar (transition: `width 0.4s ease`)
- `.simple-cart-drawer__free-shipping-labels` — threshold labels row below the bar
- `.simple-cart-drawer__free-shipping-message` — progress/success message

---

### USD Currency Notice

Displays a message "Checkout will be in USD, your subtotal is $XX.XX" when the customer's active currency is not USD. Ported from the boyzsh theme (where it uses CSS `::after` on `.cart-drawer__footer`). In the extension, implemented as a real HTML element with JS-based currency detection for reliability.

**How it works:**
1. On drawer open and on every cart update, `updateCurrencyNotice(cart)` runs
2. Determines the customer's active currency by checking (in priority order):
   - `window.EXCHANGE.current_currency` (boyzsh theme's client-side currency converter)
   - `document.documentElement.dataset.currency` (HTML `data-currency` attribute set by theme)
   - `window.Shopify.currency.active` (Shopify Markets)
   - `cart.currency` (from `/cart.js` response)
3. If currency is USD — the notice is hidden
4. If not USD — calculates the USD subtotal and displays the message

**USD price calculation:**
- If `cart.currency === 'USD'` — `cart.total_price` is already in USD (boyzsh production store uses client-side conversion, Cart API always returns USD)
- If `Shopify.currency.rate` is available — divides by rate to convert back to USD (Shopify Markets)
- If `EXCHANGE.currencies[currency].rate` is available — divides by rate (EXCHANGE fallback)

**Position:** between the savings display and the checkout button in the cart footer.

**Key method in `assets/cart-drawer.js`:**
- `updateCurrencyNotice(cart)` — determines currency, calculates USD total, shows/hides notice
- Called from `open()` and `updateCartUI()`

**UI structure:**
- `.simple-cart-drawer__currency-notice` — bordered box with centered text, styled to match the boyzsh theme implementation

---

### Product Recommendations ("You may also like")

Side panel that appears to the left of the cart drawer on desktop, showing product recommendations based on items currently in the cart. Uses Shopify's Product Recommendations API. Markup in `snippets/cart-drawer-recommendations.liquid`, logic in `assets/cart-drawer.js`.

**How it works:**
1. When the drawer opens and the cart is not empty, `fetchRecommendations()` fires
2. For each cart item: `GET /recommendations/products.json?product_id={id}&limit={limit}`
3. Results are flattened, deduplicated, and filtered to exclude products already in cart
4. Limited to `recommendations_limit` (configurable, default 6)
5. Results are cached — cache key is the sorted list of product IDs in cart. Invalidated on `refreshCart()`

**Animation:**
- Panel starts off-screen: `transform: translateX(100%); opacity: 0`
- On drawer open (with `.is-open` class), slides in with 0.5s delay: `transform: translateX(0); opacity: 1; transition: 0.3s ease-out`
- On drawer close — immediately hides (no delay)

**Add to cart from recommendations:**
1. Click "+ Add" → `addRecommendedToCart(variantId, button)` is called
2. `POST /cart/add.js` with the first available variant ID and quantity 1
3. Card animates out (opacity + translateX), then is removed from DOM
4. Cart refreshes, recommendations re-fetch to reflect updated cart

**Mobile behavior:** panel is hidden on screens < 769px (`display: none`). Desktop only.

**Settings:**

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `enable_recommendations` | checkbox | `false` | Enable/disable the panel |
| `recommendations_title` | text | `You may also like` | Panel heading |
| `recommendations_limit` | range (1–10) | `6` | Max number of products to show |
| `recommendations_add_text` | text | `+ Add` | Button label |
| `recommendations_bg_color` | color | `#f5f5f5` | Panel background color |
| `recommendations_card_bg_color` | color | `#ffffff` | Product card background color |

**Key methods in `assets/cart-drawer.js`:**
- `fetchRecommendations()` — fetches, deduplicates, caches, and renders recommendations
- `renderRecommendations(products, cartProductIds)` — generates product card HTML
- `addRecommendedToCart(variantId, buttonEl)` — adds recommended product, animates card removal, refreshes cart

**UI structure:**
- `.simple-cart-drawer__recommendations` — outer panel, positioned `absolute; right: calc(100% + 8px)` (8px gap from drawer)
- `.simple-cart-drawer__recommendations-title` — centered heading
- `.simple-cart-drawer__recommendations-list` — scrollable list container
- `.simple-cart-drawer__rec-card` — individual product card (horizontal layout: image left, info right)
- `.simple-cart-drawer__rec-image` — product image (70×70)
- `.simple-cart-drawer__rec-info` — product name, prices, add button
- `.simple-cart-drawer__rec-price-compare` — strikethrough compare-at price
- `.simple-cart-drawer__rec-price--sale` — sale price in accent color
- `.simple-cart-drawer__rec-add-btn` — add-to-cart button with loading spinner state
- `.simple-cart-drawer__rec-loader` — initial loading spinner
