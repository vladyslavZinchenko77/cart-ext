# Cart Drawer Extension - Implementation Context

## Overview

Shopify Theme App Extension с минималистичной корзиной-drawer на Web Components. Работает с любой темой без модификации кода темы.

## Extension Structure

```
extensions/cart-drawer-ext/
├── blocks/
│   ├── cart_drawer.liquid     # Main cart drawer block
│   └── star_rating.liquid     # Other block (example)
├── snippets/
│   └── stars.liquid
├── assets/
│   └── thumbs-up.png
├── locales/
│   └── en.default.json
└── shopify.extension.toml
```

## Cart Drawer Block

### Location
`extensions/cart-drawer-ext/blocks/cart_drawer.liquid`

### Target
`body` - рендерится в конце body, работает как overlay

### Features

1. **Auto-open on add to cart** - Слушает несколько событий:
   - `productAddedOpenDrawer`
   - `cart:add`
   - `cart:updated`
   - `ajaxProduct:added`
   - Form submit на `/cart/add`

2. **Universal cart icon hijacking** - Автоматически перехватывает клики на cart иконки в любой теме

3. **Full cart management**:
   - View items
   - Change quantity (+/-)
   - Remove items
   - Go to checkout
   - View cart page

4. **Customizable via Theme Editor**:
   - All texts
   - Colors (background, text, borders, buttons)
   - Drawer width
   - Auto-open behavior

## How It Works

### 1. Initialization

```javascript
class SimpleCartDrawer extends HTMLElement {
  constructor() {
    // Find dialog and controls
    // Bind events
    // Inject cart button handler
  }
}
customElements.define('simple-cart-drawer', SimpleCartDrawer);
```

### 2. Cart Icon Hijacking

Extension автоматически находит cart links в header:
```javascript
injectCartButton() {
  const cartLinks = document.querySelectorAll('a[href*="/cart"]');
  cartLinks.forEach(link => {
    if (isCartIcon) {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        this.open();
      });
    }
  });
}
```

### 3. Cart Events

Слушает события от разных тем:
```javascript
const cartEvents = [
  'productAddedOpenDrawer',  // Draft theme
  'cart:add',                // Dawn, Debut
  'cart:updated',            // Various
  'ajaxProduct:added'        // Ajax carts
];
```

### 4. Shopify Cart API

```javascript
// Update quantity
POST /cart/change.js
{ id: lineKey, quantity: newQty }

// Get cart
GET /cart.js
```

## Schema Settings

```json
{
  "name": "Cart Drawer",
  "target": "body",
  "settings": [
    // Behavior
    { "id": "auto_open", "type": "checkbox" },

    // Texts (all customizable)
    { "id": "title", "type": "text" },
    { "id": "subtotal_text", ... },
    { "id": "checkout_text", ... },
    ...

    // Styling
    { "id": "drawer_width", "type": "range" },
    { "id": "background_color", "type": "color" },
    { "id": "text_color", "type": "color" },
    ...
  ]
}
```

## Usage in Theme Editor

1. Install app on store
2. Go to Theme Editor
3. Add "Cart Drawer" block from App Blocks
4. Customize settings
5. Save

## Compatibility

### Works with themes:
- Dawn (and Dawn-based themes)
- Debut
- Minimal
- Brooklyn
- Custom themes with standard cart links

### Requirements:
- Theme must have cart icon/link in header
- Standard Shopify Cart API
- JavaScript enabled

## Reference Implementation

This extension is based on implementation in draft-theme:
```
/Users/vladyslavzinchenko/Documents/PROJECTS/REPOSITORIES_INT/draft-theme/
├── src/snippets/simple-cart-drawer.liquid
├── src/sections/simple-cart-drawer.liquid
└── docs/SIMPLE_CART_DRAWER.md
```

And inspired by Horizon theme:
```
/Users/vladyslavzinchenko/Documents/PROJECTS/APPS/themes-for-cart-app/horizon-for-cart/
├── assets/cart-drawer.js
├── assets/component-cart-items.js
└── snippets/header-actions.liquid
```

## Future Improvements

### Potential additions:
1. **Progress bar** - Free shipping threshold
2. **Upsells/Recommendations** - Product recommendations in drawer
3. **Discount codes** - Apply promo codes
4. **Animations** - Fly-to-cart, confetti
5. **Multi-currency** - Better currency formatting
6. **Cart notes** - Order notes field

### Known Limitations:
1. Some themes with custom cart implementations may need additional event listeners
2. Money formatting assumes standard Shopify format
3. No real-time inventory checking

## Development

### Testing locally
```bash
cd /Users/vladyslavzinchenko/Documents/PROJECTS/APPS/cart-drawer-extension
shopify app dev
```

### Deploy
```bash
shopify app deploy
```

## Files to Modify

### When adding new features:
1. `blocks/cart_drawer.liquid` - Main block code
2. `locales/en.default.json` - Translations (if needed)

### Extension config:
`shopify.extension.toml` - Extension metadata
