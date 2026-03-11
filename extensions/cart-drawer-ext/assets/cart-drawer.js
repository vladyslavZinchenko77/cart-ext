(function() {
  class SimpleCartDrawer extends HTMLElement {
    constructor() {
      super();
      this.dialog = this.querySelector('#simple-cart-dialog');
      this.closeBtn = this.querySelector('[data-close-drawer]');
      this.cartContent = this.querySelector('[data-cart-content]');
      this.autoOpen = this.dataset.autoOpen === 'true';
      this.moneyFormat = this.dataset.moneyFormat || '{{amount}}';

      // Recommendations settings
      this.enableRecommendations = this.dataset.enableRecommendations === 'true';
      this.recommendationsScrollableMobile = this.dataset.recommendationsScrollableMobile === 'true';
      this.recommendationsLimit = parseInt(this.dataset.recommendationsLimit || '6', 10);
      this.recommendationsAddText = this.dataset.recommendationsAddText || '+ Add';

      // Apply scrollable recommendations class for CSS
      if (this.recommendationsScrollableMobile) {
        this.classList.add('simple-cart-drawer--scrollable-recs');
      }
      this.recommendationsPanel = this.querySelector('[data-recommendations-panel]');
      this.recommendationsList = this.querySelector('[data-recommendations-list]');
      this.recommendationsMobileList = this.querySelector('[data-recommendations-mobile-list]');
      this.recommendationsCache = null;
      this.recommendationsCacheKey = null;
      this.recommendationsTitle = this.querySelector('.simple-cart-drawer__recommendations-mobile-title')?.textContent?.trim() || 'You may also like';

      // Customizable text strings (from Liquid settings via data attributes)
      this.texts = {
        empty: this.dataset.emptyText || 'Your cart is currently empty.',
        continueShopping: this.dataset.continueText || 'Continue shopping',
        continueUrl: this.dataset.continueUrl || '/collections/all',
        productLabel: this.dataset.productLabel || 'PRODUCT',
        totalLabel: this.dataset.totalLabel || 'TOTAL',
        subtotal: this.dataset.subtotalText || 'Estimated subtotal',
        checkout: this.dataset.checkoutText || 'Check out',
        checkoutUrl: this.dataset.checkoutUrl || '/checkout',
      };

      // Store limit items info (product_id -> isLimit)
      this.limitItems = new Map();

      // SVG Icons
      this.icons = {
        trash: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14zM10 11v6M14 11v6"/></svg>',
        minus: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="8" x2="12" y2="8"></line></svg>',
        plus: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="4" x2="8" y2="12"></line><line x1="4" y1="8" x2="12" y2="8"></line></svg>'
      };

      this.bindEvents();
      this.injectCartButton();
      this.disableNativeDrawers();
      this.initLimitItems();
    }

    bindEvents() {
      // Close button
      this.closeBtn?.addEventListener('click', () => this.close());

      // Click outside to close
      this.dialog?.addEventListener('click', (e) => {
        if (e.target === this.dialog) {
          this.close();
        }
      });

      // Escape key to close
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.dialog?.open) {
          this.close();
        }
      });

      // Quantity buttons & Discount apply
      this.addEventListener('click', (e) => {
        const decreaseBtn = e.target.closest('[data-decrease-qty]');
        const increaseBtn = e.target.closest('[data-increase-qty]');
        const removeBtn = e.target.closest('[data-remove-item]');
        const applyDiscountBtn = e.target.closest('[data-apply-discount]');

        const addRecBtn = e.target.closest('[data-add-recommended]');

        if (decreaseBtn) {
          this.updateQuantity(decreaseBtn.dataset.lineKey, -1);
        } else if (increaseBtn) {
          this.updateQuantity(increaseBtn.dataset.lineKey, 1);
        } else if (removeBtn) {
          this.removeItem(removeBtn.dataset.lineKey);
        } else if (applyDiscountBtn) {
          this.handleApplyDiscount();
        } else if (addRecBtn) {
          this.addRecommendedToCart(addRecBtn.dataset.variantId, addRecBtn);
        }
      });

      // Enter key on discount input
      this.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.matches('[data-discount-input]')) {
          e.preventDefault();
          this.handleApplyDiscount();
        }
      });

      // Listen for various cart events (works with different themes)
      const cartEvents = [
        'productAddedOpenDrawer',
        'cart:add',
        'cart:updated',
        'ajaxProduct:added'
      ];

      cartEvents.forEach(eventName => {
        document.addEventListener(eventName, () => {
          if (this.autoOpen) {
            // Open drawer immediately, refresh data in background
            this.open();
            this.refreshCart();
          }
        });
      });

      // Also listen for form submissions on add-to-cart forms
      this.observeAddToCartForms();
    }

    observeAddToCartForms() {
      const self = this;

      // Intercept form submissions
      document.addEventListener('submit', (e) => {
        const form = e.target;
        if (form.action?.includes('/cart/add')) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();

          self.addToCart(form);
        }
      }, true);

      // Intercept AJAX add to cart (for themes using JS)
      const originalFetch = window.fetch;
      self._ownFetch = false;
      window.fetch = function(url, options) {
        const result = originalFetch.apply(this, arguments);

        if (url && url.toString().includes('/cart/add') && !self._ownFetch) {
          result.then(() => {
            // Open drawer immediately, refresh data in background
            self.open();
            self.refreshCart();
          });
        }

        return result;
      };

      // Intercept XMLHttpRequest (older themes)
      const originalXHROpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url) {
        this._url = url;
        return originalXHROpen.apply(this, arguments);
      };

      const originalXHRSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function(body) {
        if (this._url && this._url.includes('/cart/add')) {
          this.addEventListener('load', () => {
            // Open drawer immediately, refresh data in background
            self.open();
            self.refreshCart();
          });
        }
        return originalXHRSend.apply(this, arguments);
      };
    }

    injectCartButton() {
      const self = this;

      // Intercept ALL clicks on cart links using capture phase (runs BEFORE theme handlers)
      document.addEventListener('click', (e) => {
        const link = e.target.closest('a[href*="/cart"], button[data-cart], [data-cart-trigger], .cart-icon, .header-cart, [class*="cart-icon"], [class*="cart-link"]');

        if (!link) return;

        // Skip if inside our drawer
        if (link.closest('simple-cart-drawer')) return;

        // Skip checkout links
        if (link.href && link.href.includes('checkout')) return;

        // Skip "view cart" type links that explicitly go to cart page
        if (link.href && link.href.endsWith('/cart') && link.textContent.toLowerCase().includes('view')) return;

        // Block everything else and open our drawer
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        self.open();

      }, true); // TRUE = capture phase, runs before other handlers
    }

    initLimitItems() {
      // Collect limit info from initial render (data-is-limit attributes)
      this.querySelectorAll('[data-line-item]').forEach(item => {
        const productId = item.dataset.productId;
        const isLimit = item.dataset.isLimit === 'true';
        if (productId) {
          this.limitItems.set(Number(productId), isLimit);
        }
      });
    }

    async fetchLimitInfoForNewItems(items) {
      // Find items whose product_id is not yet cached
      const newItems = items.filter(item => !this.limitItems.has(item.product_id));

      if (newItems.length === 0) return;

      // Deduplicate by product_id
      const seen = new Set();
      const unique = newItems.filter(item => {
        if (seen.has(item.product_id)) return false;
        seen.add(item.product_id);
        return true;
      });

      // Fetch product info for new items to check for limit tag
      const fetchPromises = unique.map(async (item) => {
        try {
          const response = await fetch('/products/' + item.handle + '.js');
          if (response.ok) {
            const product = await response.json();
            const isLimit = product.tags && product.tags.includes('limit');
            this.limitItems.set(item.product_id, isLimit);
          } else {
            this.limitItems.set(item.product_id, false);
          }
        } catch (error) {
          console.error('Error fetching product info:', error);
          this.limitItems.set(item.product_id, false);
        }
      });

      await Promise.all(fetchPromises);
    }

    disableNativeDrawers() {
      // Common native cart drawer selectors
      const nativeDrawerSelectors = [
        'cart-drawer:not(simple-cart-drawer)',
        '#cart-drawer',
        '#CartDrawer',
        '.drawer--cart',
        '[data-cart-drawer]',
        '.cart-drawer-container',
        '.mini-cart',
        '.side-cart',
        '#sidebar-cart',
        '.cart-flyout',
        '#cart-flyout',
        'cart-notification',
        '.cart-notification'
      ];

      // Remove native drawers from DOM
      nativeDrawerSelectors.forEach(selector => {
        document.querySelectorAll(selector).forEach(el => {
          if (!el.closest('simple-cart-drawer')) {
            el.remove();
          }
        });
      });

      // Override native cart drawer open functions
      if (window.Shopify && window.Shopify.theme) {
        // Dawn theme
        if (typeof window.CartDrawer !== 'undefined') {
          window.CartDrawer.prototype.open = () => this.open();
        }
      }

      // Block common cart drawer triggers
      const self = this;
      document.addEventListener('click', (e) => {
        const trigger = e.target.closest('[data-cart-drawer-trigger], [data-open-cart], .js-cart-drawer-trigger, .cart-drawer-trigger, [aria-controls*="cart"], [data-drawer-toggle*="cart"]');
        if (trigger && !trigger.closest('simple-cart-drawer')) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          self.open();
        }
      }, true);

      // Block programmatic navigation to /cart
      const originalPushState = history.pushState;
      history.pushState = function(state, title, url) {
        if (url && url.toString().includes('/cart') && !url.toString().includes('checkout')) {
          self.open();
          return;
        }
        return originalPushState.apply(history, arguments);
      };

      const originalReplaceState = history.replaceState;
      history.replaceState = function(state, title, url) {
        if (url && url.toString().includes('/cart') && !url.toString().includes('checkout')) {
          self.open();
          return;
        }
        return originalReplaceState.apply(history, arguments);
      };

      // Intercept add-to-cart button clicks
      document.addEventListener('click', (e) => {
        const addBtn = e.target.closest('[type="submit"][name="add"], .add-to-cart, .product-form__submit, [data-add-to-cart], .btn-add-to-cart, button[name="add"], .shopify-payment-button__button--unbranded');

        if (addBtn && !addBtn.closest('simple-cart-drawer')) {
          const form = addBtn.closest('form[action*="/cart/add"]');
          if (form) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            self.addToCart(form);
          }
        }
      }, true);

    }

    async open() {
      if (!this.dialog) return;

      if (!this.dialog.open) {
        this.dialog.showModal();
      }
      document.body.style.overflow = 'hidden';

      // Load dynamic checkout buttons
      this.loadAdditionalCheckout();

      // Refresh cart to update free shipping bar
      try {
        const response = await fetch('/cart.js');
        const cart = await response.json();
        this.updateFreeShipping(cart);
        this.updateCurrencyNotice(cart);
      } catch (error) {
        console.error('Error fetching cart on open:', error);
      }

      // Trigger open animation on next frame
      requestAnimationFrame(() => {
        this.dialog.classList.add('is-open');
      });

      // Load recommendations
      if (this.enableRecommendations) {
        this.ensureInlineRecommendations();
        this.fetchRecommendations();
      }
    }

    close() {
      if (!this.dialog) return;

      // Remove open class and add closing class
      this.dialog.classList.remove('is-open');
      this.dialog.classList.add('is-closing');

      // Wait for animation to finish before closing
      setTimeout(() => {
        this.dialog.close();
        this.dialog.classList.remove('is-closing');
        document.body.style.overflow = '';
      }, 400);
    }

    formatMoney(cents) {
      // Use Shopify's built-in formatter if available
      if (window.Shopify?.formatMoney) {
        return window.Shopify.formatMoney(cents, this.moneyFormat);
      }

      // Fallback formatting
      const amount = (cents / 100).toFixed(2);
      const amountWithComma = amount.replace('.', ',');
      const amountNoDecimals = Math.floor(cents / 100).toString();

      var formatted = this.moneyFormat;
      formatted = formatted.replace(/\{\{\s*amount_with_comma_separator\s*\}\}/g, amountWithComma);
      formatted = formatted.replace(/\{\{\s*amount_no_decimals\s*\}\}/g, amountNoDecimals);
      formatted = formatted.replace(/\{\{\s*amount\s*\}\}/g, amount);

      return formatted;
    }

    updateQuantity(lineKey, change) {
      const item = this.querySelector('[data-line-key="' + lineKey + '"]');
      const quantityEl = item?.querySelector('[data-quantity-value]');
      const currentQty = parseInt(quantityEl?.textContent || '1', 10);
      const newQty = Math.max(0, currentQty + change);

      if (newQty === 0) {
        return this.removeItem(lineKey);
      }

      // Optimistic UI: update quantity immediately
      if (quantityEl) quantityEl.textContent = newQty;

      // Debounce: wait for user to finish clicking, then send one API call
      if (!this._qtyPending) this._qtyPending = {};
      this._qtyPending[lineKey] = newQty;

      clearTimeout(this._qtyDebounceTimer);
      this._qtyDebounceTimer = setTimeout(() => {
        this._flushQuantityUpdates();
      }, 400);
    }

    async _flushQuantityUpdates() {
      const pending = this._qtyPending;
      this._qtyPending = {};

      // Get the last pending update (typically one item at a time)
      const entries = Object.entries(pending);
      if (entries.length === 0) return;

      var lastLineKey = entries[entries.length - 1][0];
      var lastQty = entries[entries.length - 1][1];

      var item = this.querySelector('[data-line-key="' + lastLineKey + '"]');
      item?.classList.add('is-loading');

      try {
        const response = await fetch('/cart/change.js', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: lastLineKey, quantity: lastQty }),
        });

        if (response.ok) {
          const cart = await response.json();
          this.updateCartUI(cart);
          await this.renderCartItems(cart);
          if (this.enableRecommendations) {
            this.recommendationsCacheKey = null;
            this.ensureInlineRecommendations();
            this.fetchRecommendations();
          }
        }
      } catch (error) {
        console.error('Error updating quantity:', error);
        // Revert on error: re-fetch cart
        this.refreshCart();
      }
    }

    async removeItem(lineKey) {
      const item = this.querySelector('[data-line-key="' + lineKey + '"]');

      // Optimistic: remove from DOM immediately
      if (item) item.remove();

      try {
        const response = await fetch('/cart/change.js', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: lineKey, quantity: 0 }),
        });

        if (response.ok) {
          const cart = await response.json();
          this.updateCartUI(cart);
          await this.renderCartItems(cart);
          if (this.enableRecommendations) {
            this.recommendationsCacheKey = null;
            this.ensureInlineRecommendations();
            this.fetchRecommendations();
          }
        }
      } catch (error) {
        console.error('Error removing item:', error);
        // Revert on error: re-fetch cart
        this.refreshCart();
      }
    }

    async addToCart(form) {
      try {
        const formData = new FormData(form);
        const data = {};

        // Convert FormData to object
        for (var pair of formData.entries()) {
          data[pair[0]] = pair[1];
        }

        // Ensure we have required fields
        if (!data.id && formData.get('id')) {
          data.id = formData.get('id');
        }

        if (!data.quantity) {
          data.quantity = 1;
        }

        this._ownFetch = true;
        var addResponse;
        try {
          addResponse = await fetch('/cart/add.js', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            body: JSON.stringify(data)
          });
        } finally {
          this._ownFetch = false;
        }

        if (!addResponse.ok) {
          const errorData = await addResponse.json();
          this.showNotification(errorData.description || 'Could not add to cart', 'error');
          return;
        }

        await addResponse.json();

        // Open drawer immediately for instant feedback
        this.open();
        // Refresh cart data in background
        this.refreshCart();

      } catch (error) {
        console.error('[Cart Drawer] Add to cart error:', error);
      }
    }

    async refreshCart() {
      try {
        const response = await fetch('/cart.js');
        const cart = await response.json();
        this.updateCartUI(cart);
        await this.renderCartItems(cart);
        // Re-fetch recommendations (ensures inline recs are populated on small screens after empty→non-empty transition)
        if (this.enableRecommendations) {
          this.recommendationsCacheKey = null;
          this.ensureInlineRecommendations();
          this.fetchRecommendations();
        }
      } catch (error) {
        console.error('Error refreshing cart:', error);
      }
    }

    updateCartUI(cart) {
      // Update drawer count
      const drawerCount = this.querySelector('[data-cart-count]');
      if (drawerCount) {
        drawerCount.textContent = cart.item_count;
      }

      // Update subtotal
      const subtotalEl = this.querySelector('[data-cart-subtotal]');
      if (subtotalEl) {
        subtotalEl.innerHTML = this.formatMoney(cart.total_price);
      }

      // Update individual items
      cart.items.forEach((item) => {
        const itemEl = this.querySelector('[data-line-key="' + item.key + '"]');
        if (itemEl) {
          const priceEl = itemEl.querySelector('.simple-cart-drawer__item-price');
          const qtyEl = itemEl.querySelector('[data-quantity-value]');
          if (priceEl) priceEl.innerHTML = this.formatMoney(item.final_line_price);
          if (qtyEl) qtyEl.textContent = item.quantity;
        }
      });

      // Show/hide empty state
      var footer = this.querySelector('.simple-cart-drawer__footer');
      var itemsContainer = this.querySelector('.simple-cart-drawer__items');
      const content = this.querySelector('[data-cart-content]');
      const inner = this.querySelector('.simple-cart-drawer__inner');
      const mobileRecommendations = this.querySelector('[data-recommendations-mobile]');
      const desktopRecommendations = this.recommendationsPanel;

      if (cart.item_count === 0) {
        if (footer) footer.style.display = 'none';
        if (itemsContainer) itemsContainer.style.display = 'none';
        if (mobileRecommendations) mobileRecommendations.style.display = 'none';
        if (desktopRecommendations) desktopRecommendations.style.display = 'none';
        if (content && !content.querySelector('.simple-cart-drawer__empty')) {
          content.innerHTML = '\
            <div class="simple-cart-drawer__empty">\
              <p>' + this.escapeHtml(this.texts.empty) + '</p>\
              <a href="' + this.texts.continueUrl + '" class="simple-cart-drawer__continue-link">' + this.escapeHtml(this.texts.continueShopping) + '</a>\
            </div>\
          ';
        }
      } else {
        // Transition from empty to non-empty: build missing structure
        if (!itemsContainer && content) {
          const emptyEl = content.querySelector('.simple-cart-drawer__empty');
          if (emptyEl) emptyEl.remove();

          content.innerHTML = '\
            <div class="simple-cart-drawer__table-header">\
              <span class="simple-cart-drawer__col-product">' + this.escapeHtml(this.texts.productLabel) + '</span>\
              <span class="simple-cart-drawer__col-total">' + this.escapeHtml(this.texts.totalLabel) + '</span>\
            </div>\
            <div class="simple-cart-drawer__items" data-cart-items></div>\
          ';
          itemsContainer = content.querySelector('.simple-cart-drawer__items');
          if (this.enableRecommendations) {
            this.ensureInlineRecommendations();
            this.syncInlineRecommendations();
          }
        }

        if (!footer && inner) {
          const showDiscount = this.dataset.showDiscount === 'true';
          footer = document.createElement('div');
          footer.className = 'simple-cart-drawer__footer';
          footer.innerHTML =
            (showDiscount ?
              '<div class="simple-cart-drawer__discount-section" data-discount-section>' +
                '<label class="simple-cart-drawer__discount-label">Discount code</label>' +
                '<div class="simple-cart-drawer__discount-form">' +
                  '<input type="text" class="simple-cart-drawer__discount-input" placeholder="Enter discount code" data-discount-input>' +
                  '<button type="button" class="simple-cart-drawer__discount-btn" data-apply-discount>Apply</button>' +
                '</div>' +
                '<div class="simple-cart-drawer__discount-message" data-discount-message role="status" aria-live="polite"></div>' +
              '</div>'
            : '') +
            '<div class="simple-cart-drawer__subtotal">' +
              '<span class="simple-cart-drawer__subtotal-label">' + this.escapeHtml(this.texts.subtotal) + '</span>' +
              '<span class="simple-cart-drawer__subtotal-value" data-cart-subtotal>' + this.formatMoney(cart.total_price) + '</span>' +
            '</div>' +
            '<div class="simple-cart-drawer__savings" data-cart-savings style="display:none"></div>' +
            '<div class="simple-cart-drawer__currency-notice" data-currency-notice style="display:none"></div>' +
            '<a href="' + this.texts.checkoutUrl + '" class="simple-cart-drawer__checkout-btn">' + this.escapeHtml(this.texts.checkout) + '</a>' +
            '<div class="simple-cart-drawer__additional-checkout" data-additional-checkout></div>';
          inner.appendChild(footer);
          this.loadAdditionalCheckout();
        }

        if (footer) footer.style.display = '';
        if (itemsContainer) itemsContainer.style.display = '';
        if (mobileRecommendations) mobileRecommendations.style.display = '';
        if (desktopRecommendations) desktopRecommendations.style.display = '';
      }

      // Update currency notice
      this.updateCurrencyNotice(cart);

      // Update applied discounts
      this.renderAppliedDiscounts(cart);

      // Update savings
      this.updateSavings(cart);

      // Update free shipping progress bar
      this.updateFreeShipping(cart);

      // Try to update theme's cart count
      this.updateThemeCartCount(cart.item_count);
    }

    updateFreeShipping(cart) {
      const usContainer = this.querySelector('[data-free-shipping]');
      const intlContainer = this.querySelector('[data-free-shipping-intl]');

      // Determine if customer is US-based (geolocation only)
      var geo = localStorage.getItem('geo');

      if (!geo) {
        // Geolocation not available yet — hide both bars
        if (usContainer) usContainer.style.display = 'none';
        if (intlContainer) intlContainer.style.display = 'none';
        return;
      }

      var isUS = geo === 'US';

      // Toggle visibility based on geolocation
      if (usContainer) usContainer.style.display = isUS ? '' : 'none';
      if (intlContainer) intlContainer.style.display = isUS ? 'none' : '';

      // Update the active container
      var container = isUS ? usContainer : intlContainer;
      if (!container) return;

      this._updateShippingBar(container, cart);
    }

    _updateShippingBar(container, cart) {
      const thresholds = container.dataset.shippingThresholds.split(',').map(Number);
      const labels = container.dataset.shippingLabels.split('|||');
      const messageTemplate = container.dataset.shippingMessage;
      const successMessage = container.dataset.shippingSuccess;
      const total = cart.total_price;

      // Update segment fills
      const segments = container.querySelectorAll('.simple-cart-drawer__free-shipping-segment-fill');
      const fillColor = container.dataset.fillColor || '#ffffff';
      var prevThreshold = 0;

      segments.forEach((segment, i) => {
        const threshold = thresholds[i];
        var fill = 0;

        if (total >= threshold) {
          fill = 100;
        } else if (total > prevThreshold) {
          fill = ((total - prevThreshold) / (threshold - prevThreshold)) * 100;
        }

        segment.style.width = fill + '%';
        segment.style.backgroundColor = fillColor;
        segment.style.height = '12px';
        segment.style.display = 'block';
        segment.style.position = 'relative';
        segment.style.zIndex = '1';
        prevThreshold = threshold;
      });

      // Update message
      const messageEl = container.querySelector('[data-shipping-message-el]');
      if (!messageEl) return;

      var nextThresholdIndex = -1;
      for (var i = 0; i < thresholds.length; i++) {
        if (total < thresholds[i]) {
          nextThresholdIndex = i;
          break;
        }
      }

      if (nextThresholdIndex === -1) {
        // All thresholds reached
        messageEl.innerHTML = '<strong>' + successMessage + '</strong>';
      } else {
        const remaining = thresholds[nextThresholdIndex] - total;
        const label = labels[nextThresholdIndex];

        // Use window.EXCHANGE if available (for multi-currency), fallback to formatMoney
        const formattedRemaining = window.EXCHANGE && window.EXCHANGE.ex
          ? window.EXCHANGE.ex(remaining)
          : this.formatMoney(remaining);

        const msg = messageTemplate
          .replace('##value##', formattedRemaining)
          .replace('##label##', label);
        messageEl.innerHTML = msg;
      }
    }

    updateThemeCartCount(count) {
      // 1. Direct DOM update — common selectors (instant, for themes where badge exists)
      const selectors = [
        '.cart-count',
        '.cart-count-bubble',
        '.cart-count-bubble span',
        '#cart-icon-bubble span',
        '[data-cart-count]',
        '[data-cart-count-bubble]',
        '.cart-item-count',
        '.header-cart-count',
        '.cart__count',
        '.site-header__cart-count',
        '.js-cart-count',
        '.cart-link__count',
        '.cart-link__bubble-num'
      ];

      selectors.forEach(selector => {
        document.querySelectorAll(selector).forEach(el => {
          if (!el.closest('simple-cart-drawer')) {
            el.textContent = count;
            el.style.display = count > 0 ? '' : 'none';
          }
        });
      });

      // 2. Always also refresh via Section Rendering API
      this.refreshCartBubbleViaSection();
    }

    refreshCartBubbleViaSection() {
      if (this._bubbleRefreshPending) return;
      this._bubbleRefreshPending = true;

      // Find Shopify sections containing cart links
      const sectionIds = new Set();
      document.querySelectorAll('[id^="shopify-section-"]').forEach(el => {
        if (el.closest('simple-cart-drawer')) return;
        if (el.querySelector('a[href*="/cart"]') || el.querySelector('[class*="cart-icon"], [class*="cart-count"], [data-cart-count]')) {
          sectionIds.add(el.id.replace('shopify-section-', ''));
        }
      });

      if (sectionIds.size === 0) {
        this._bubbleRefreshPending = false;
        return;
      }

      fetch('/?sections=' + [...sectionIds].join(','))
        .then(r => r.json())
        .then(sections => {
          Object.entries(sections).forEach(([id, html]) => {
            const currentSection = document.getElementById('shopify-section-' + id);
            if (!currentSection || currentSection.closest('simple-cart-drawer')) return;

            const temp = document.createElement('div');
            temp.innerHTML = html;

            // Swap only cart link contents to preserve event listeners on other elements
            const currentLinks = currentSection.querySelectorAll('a[href*="/cart"]');
            const freshLinks = temp.querySelectorAll('a[href*="/cart"]');

            currentLinks.forEach((link, i) => {
              if (link.closest('simple-cart-drawer')) return;
              if (freshLinks[i]) {
                link.innerHTML = freshLinks[i].innerHTML;
              }
            });
          });
        })
        .catch(() => {})
        .finally(() => {
          this._bubbleRefreshPending = false;
        });
    }

    async renderCartItems(cart) {
      const itemsContainer = this.querySelector('[data-cart-items]');
      if (!itemsContainer) return;

      if (cart.item_count === 0) {
        itemsContainer.innerHTML = '';
        return;
      }

      // Check for new items that need limit info
      await this.fetchLimitInfoForNewItems(cart.items);

      itemsContainer.innerHTML = cart.items
        .map((item) => {
          const hasDiscount = item.original_line_price > item.final_line_price;
          const isLimit = this.limitItems.get(item.product_id) || false;

          // Build discount badges HTML (AJAX API uses line_level_discount_allocations with full discount_application object)
          var discountBadgesHtml = '';
          var allocations = item.line_level_discount_allocations || [];
          if (allocations.length > 0) {
            discountBadgesHtml = '<div class="simple-cart-drawer__item-discounts">' +
              allocations.map(function(da) {
                var title = (da.discount_application && da.discount_application.title) || '';
                if (!title) return '';
                return '<span class="simple-cart-drawer__item-discount-badge">' +
                  '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><circle cx="7" cy="7" r="1.5" fill="#fff"/></svg>' +
                  this.escapeHtml(title) +
                '</span>';
              }.bind(this)).join('') +
            '</div>';
          }

          return '\
          <div class="simple-cart-drawer__item" data-line-item data-line-key="' + item.key + '" data-is-limit="' + isLimit + '">\
            <div class="simple-cart-drawer__item-image">' +
              (item.image ?
                '<img src="' + item.image.replace(/\.(jpg|jpeg|png|gif|webp)/, '_200x.$1') + '"' +
                     ' alt="' + this.escapeHtml(item.title) + '" width="100" height="100" loading="lazy">'
                : '<div class="simple-cart-drawer__item-placeholder"></div>') +
            '</div>\
            <div class="simple-cart-drawer__item-details">\
              <div class="simple-cart-drawer__item-header">\
                <div class="simple-cart-drawer__item-info">\
                  <h3 class="simple-cart-drawer__item-title">\
                    <a href="' + item.url + '">' + this.escapeHtml(item.product_title) + '</a>\
                  </h3>' +
                  (item.variant_title && item.variant_title !== 'Default Title' ?
                    '<p class="simple-cart-drawer__item-variant">' + this.escapeHtml(item.variant_title) + '</p>' : '') +
                  '<div class="simple-cart-drawer__item-prices">' +
                    (hasDiscount ? '<span class="simple-cart-drawer__item-price-compare">' + this.formatMoney(item.original_line_price) + '</span>' : '') +
                    '<span class="simple-cart-drawer__item-price ' + (hasDiscount ? 'simple-cart-drawer__item-price--sale' : '') + '">' + this.formatMoney(item.final_line_price) + '</span>\
                  </div>' +
                  discountBadgesHtml +
                '</div>\
                <button type="button" class="simple-cart-drawer__remove" data-remove-item data-line-key="' + item.key + '" aria-label="Remove item">' +
                  this.icons.trash +
                '</button>\
              </div>\
              <div class="simple-cart-drawer__item-actions">\
                <div class="simple-cart-drawer__quantity' + (isLimit ? ' hidden' : '') + '">\
                  <button type="button" class="simple-cart-drawer__quantity-btn" data-decrease-qty data-line-key="' + item.key + '">' +
                    this.icons.minus +
                  '</button>\
                  <span class="simple-cart-drawer__quantity-value" data-quantity-value>' + item.quantity + '</span>\
                  <button type="button" class="simple-cart-drawer__quantity-btn" data-increase-qty data-line-key="' + item.key + '">' +
                    this.icons.plus +
                  '</button>\
                </div>\
              </div>\
            </div>\
          </div>';
        }).join('');
    }

    // -- Recommendations ("You may also like") --

    ensureInlineRecommendations() {
      const content = this.querySelector('[data-cart-content]');
      if (!content || !this.enableRecommendations) return;

      let inline = content.querySelector('[data-recommendations-inline]');
      if (!inline) {
        const mobileRec = this.querySelector('[data-recommendations-mobile]');
        inline = document.createElement('div');
        inline.className = 'simple-cart-drawer__recommendations-inline';
        inline.setAttribute('data-recommendations-inline', '');
        if (mobileRec) {
          // Copy CSS custom properties but not display which would override CSS media queries
          inline.style.cssText = mobileRec.style.cssText;
        }
        // Start hidden — renderRecommendations() will show when there are results
        inline.style.display = 'none';
        inline.innerHTML =
          '<h3 class="simple-cart-drawer__recommendations-mobile-title">' + this.escapeHtml(this.recommendationsTitle) + '</h3>' +
          '<div class="simple-cart-drawer__recommendations-mobile-slider" data-recommendations-inline-list></div>';
        content.appendChild(inline);
      }
    }

    syncInlineRecommendations() {
      const inlineList = this.querySelector('[data-recommendations-inline-list]');
      if (inlineList && this.recommendationsMobileList) {
        inlineList.innerHTML = this.recommendationsMobileList.innerHTML;
      }
    }

    async fetchRecommendations() {
      const hasDesktopList = !!this.recommendationsList;
      const hasMobileList = !!this.recommendationsMobileList;

      if (!hasDesktopList && !hasMobileList) return;

      try {
        // Get current cart
        const cartResponse = await fetch('/cart.js');
        const cart = await cartResponse.json();

        if (cart.item_count === 0) {
          if (hasDesktopList) this.recommendationsList.innerHTML = '';
          if (hasMobileList) this.recommendationsMobileList.innerHTML = '';
          var inlineRec = this.querySelector('[data-recommendations-inline]');
          if (inlineRec) inlineRec.style.display = 'none';
          this.syncInlineRecommendations();
          return;
        }

        // Build cache key from product IDs in cart
        const cartProductIds = cart.items.map(item => item.product_id);
        const cacheKey = cartProductIds.sort().join(',');

        // Use cache if valid
        if (this.recommendationsCacheKey === cacheKey && this.recommendationsCache) {
          this.renderRecommendations(this.recommendationsCache, cartProductIds);
          return;
        }

        // Show loader
        const loaderHtml = '<div class="simple-cart-drawer__rec-loader"></div>';
        if (hasDesktopList) this.recommendationsList.innerHTML = loaderHtml;
        if (hasMobileList) this.recommendationsMobileList.innerHTML = loaderHtml;
        const inlineList = this.querySelector('[data-recommendations-inline-list]');
        if (inlineList) inlineList.innerHTML = loaderHtml;

        // Fetch recommendations for each cart product
        const fetchPromises = cart.items.map(item =>
          fetch('/recommendations/products.json?product_id=' + item.product_id + '&limit=' + this.recommendationsLimit)
            .then(r => r.json())
            .then(data => data.products || [])
            .catch(() => [])
        );

        const results = await Promise.all(fetchPromises);
        const allProducts = results.flat();

        // Deduplicate and filter out items already in cart
        const seen = new Set();
        const uniqueProducts = [];
        for (const product of allProducts) {
          if (!seen.has(product.id) && !cartProductIds.includes(product.id)) {
            seen.add(product.id);
            uniqueProducts.push(product);
          }
        }

        // Limit results
        const limitedProducts = uniqueProducts.slice(0, this.recommendationsLimit);

        // Cache
        this.recommendationsCache = limitedProducts;
        this.recommendationsCacheKey = cacheKey;

        this.renderRecommendations(limitedProducts, cartProductIds);
      } catch (error) {
        console.error('[Cart Drawer] Error fetching recommendations:', error);
        if (this.recommendationsList) this.recommendationsList.innerHTML = '';
        if (this.recommendationsMobileList) this.recommendationsMobileList.innerHTML = '';
        this.syncInlineRecommendations();
      }
    }

    renderRecommendations(products, cartProductIds) {
      const hasDesktopList = !!this.recommendationsList;
      const hasMobileList = !!this.recommendationsMobileList;
      var inlineRec = this.querySelector('[data-recommendations-inline]');

      if (!hasDesktopList && !hasMobileList) return;

      if (!products || products.length === 0) {
        if (hasDesktopList) this.recommendationsList.innerHTML = '';
        if (hasMobileList) this.recommendationsMobileList.innerHTML = '';
        if (inlineRec) inlineRec.style.display = 'none';
        this.syncInlineRecommendations();
        return;
      }

      // Filter out any products that are now in cart
      const filtered = cartProductIds
        ? products.filter(p => !cartProductIds.includes(p.id))
        : products;

      if (filtered.length === 0) {
        if (hasDesktopList) this.recommendationsList.innerHTML = '';
        if (hasMobileList) this.recommendationsMobileList.innerHTML = '';
        if (inlineRec) inlineRec.style.display = 'none';
        this.syncInlineRecommendations();
        return;
      }

      // Show inline recs container when we have results
      if (inlineRec) inlineRec.style.removeProperty('display');

      // Desktop version (vertical list with horizontal card layout)
      if (hasDesktopList) {
        this.recommendationsList.innerHTML = filtered.map(product => {
          const variant = product.variants?.[0];
          if (!variant) return '';

          const hasComparePrice = product.compare_at_price && product.compare_at_price > product.price;
          const image = product.featured_image || product.images?.[0];

          return '\
            <div class="simple-cart-drawer__rec-card" data-rec-product-id="' + product.id + '">\
              <div class="simple-cart-drawer__rec-image">' +
                (image ? '<img src="' + image + '" alt="' + this.escapeHtml(product.title) + '" width="70" height="70" loading="lazy">' : '') +
              '</div>\
              <div class="simple-cart-drawer__rec-info">\
                <h4 class="simple-cart-drawer__rec-name">\
                  <a href="' + product.url + '">' + this.escapeHtml(product.title) + '</a>\
                </h4>\
                <div class="simple-cart-drawer__rec-prices">' +
                  (hasComparePrice ? '<span class="simple-cart-drawer__rec-price-compare">' + this.formatMoney(product.compare_at_price) + '</span>' : '') +
                  '<span class="simple-cart-drawer__rec-price ' + (hasComparePrice ? 'simple-cart-drawer__rec-price--sale' : '') + '">' + this.formatMoney(product.price) + '</span>\
                </div>\
                <button type="button" class="simple-cart-drawer__rec-add-btn" data-add-recommended data-variant-id="' + variant.id + '">' + this.recommendationsAddText + '</button>\
              </div>\
            </div>';
        }).join('');
      }

      // Mobile version (horizontal slider with horizontal card layout)
      if (hasMobileList) {
        this.recommendationsMobileList.innerHTML = filtered.map(product => {
          const variant = product.variants?.[0];
          if (!variant) return '';

          const hasComparePrice = product.compare_at_price && product.compare_at_price > product.price;
          const image = product.featured_image || product.images?.[0];

          return '\
            <div class="simple-cart-drawer__rec-card-mobile" data-rec-product-id="' + product.id + '">\
              <div class="simple-cart-drawer__rec-card-mobile-image">' +
                (image ? '<img src="' + image + '" alt="' + this.escapeHtml(product.title) + '" width="70" height="70" loading="lazy">' : '') +
              '</div>\
              <div class="simple-cart-drawer__rec-card-mobile-info">\
                <h4 class="simple-cart-drawer__rec-card-mobile-name">\
                  <a href="' + product.url + '">' + this.escapeHtml(product.title) + '</a>\
                </h4>\
                <div class="simple-cart-drawer__rec-card-mobile-prices">' +
                  (hasComparePrice ? '<span class="simple-cart-drawer__rec-card-mobile-price-compare">' + this.formatMoney(product.compare_at_price) + '</span>' : '') +
                  '<span class="simple-cart-drawer__rec-card-mobile-price ' + (hasComparePrice ? 'simple-cart-drawer__rec-card-mobile-price--sale' : '') + '">' + this.formatMoney(product.price) + '</span>\
                </div>\
                <button type="button" class="simple-cart-drawer__rec-card-mobile-add-btn" data-add-recommended data-variant-id="' + variant.id + '">' + this.recommendationsAddText + '</button>\
              </div>\
            </div>';
        }).join('');
      }

      this.syncInlineRecommendations();
    }

    async addRecommendedToCart(variantId, buttonEl) {
      if (!variantId) return;

      // Support both desktop and mobile cards
      const card = buttonEl?.closest('.simple-cart-drawer__rec-card') || buttonEl?.closest('.simple-cart-drawer__rec-card-mobile');
      buttonEl?.classList.add('is-loading');
      card?.classList.add('is-loading');

      try {
        this._ownFetch = true;
        var recResponse;
        try {
          recResponse = await fetch('/cart/add.js', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            body: JSON.stringify({ id: parseInt(variantId, 10), quantity: 1 })
          });
        } finally {
          this._ownFetch = false;
        }

        if (!recResponse.ok) {
          const errorData = await recResponse.json();
          this.showNotification(errorData.description || 'Could not add to cart', 'error');
          return;
        }

        // Remove the card with animation
        if (card) {
          card.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
          card.style.opacity = '0';
          card.style.transform = 'translateX(-10px)';
          setTimeout(() => card.remove(), 200);
        }

        // Refresh cart
        await this.refreshCart();

        // Re-fetch recommendations to update the list
        if (this.enableRecommendations) {
          this.fetchRecommendations();
        }
      } catch (error) {
        console.error('[Cart Drawer] Add recommended error:', error);
      } finally {
        buttonEl?.classList.remove('is-loading');
        card?.classList.remove('is-loading');
      }
    }

    // -- Dynamic checkout buttons (PayPal, Google Pay, Shop Pay, etc.) --

    loadAdditionalCheckout() {
      const container = this.querySelector('[data-additional-checkout]');
      if (!container || container.classList.contains('is-loaded')) return;

      fetch('/cart?view=ajax_additional', { method: 'GET', credentials: 'same-origin' })
        .then(r => r.text())
        .then(html => {
          const trimmed = html.trim();
          if (trimmed) {
            container.innerHTML = trimmed;
            container.classList.add('is-loaded');
          }
        })
        .catch(err => {
          console.error('[Cart Drawer] Failed to load additional checkout buttons:', err);
        });
    }

    // -- Discount code logic --

    setDiscountBusy(isBusy) {
      const section = this.querySelector('[data-discount-section]');
      const btn = this.querySelector('[data-apply-discount]');
      const input = this.querySelector('[data-discount-input]');

      if (section) {
        section.classList.toggle('is-disabled', isBusy);
        section.setAttribute('aria-busy', isBusy ? 'true' : 'false');
      }
      if (btn) {
        btn.classList.toggle('is-loading', isBusy);
        btn.disabled = isBusy;
      }
      if (input) input.disabled = isBusy;
    }

    showDiscountMessage(type, text) {
      const el = this.querySelector('[data-discount-message]');
      if (!el) return;
      el.textContent = text;
      el.className = 'simple-cart-drawer__discount-message';
      if (type === 'error') el.classList.add('is-error');
      if (type === 'success') el.classList.add('is-success');
    }

    clearDiscountMessage() {
      const el = this.querySelector('[data-discount-message]');
      if (!el) return;
      el.textContent = '';
      el.className = 'simple-cart-drawer__discount-message';
    }

    async applyDiscountCode(code) {
      const cleaned = (code || '').trim();
      if (!cleaned) return { status: 'empty_code', applied: false };

      const lower = cleaned.toLowerCase();
      const getCart = () =>
        fetch('/cart.js', { credentials: 'same-origin', cache: 'no-store' }).then(r => r.json());

      await fetch('/discount/' + encodeURIComponent(cleaned), {
        method: 'GET',
        credentials: 'same-origin',
        redirect: 'follow'
      });

      var cart = await getCart();
      var codes = cart.discount_codes || [];
      var applied = codes.some(d => d.applicable === true && (d.code || '').toLowerCase() === lower);

      if (!applied) {
        await new Promise(r => setTimeout(r, 300));
        cart = await getCart();
        codes = cart.discount_codes || [];
        applied = codes.some(d => d.applicable === true && (d.code || '').toLowerCase() === lower);
      }

      var status = 'not_found';
      const matches = codes.filter(d => (d.code || '').toLowerCase() === lower);
      if (applied) status = 'applied';
      else if (matches.length > 0) status = 'not_applicable';

      return { status: status, applied: applied, code: cleaned, cart: cart };
    }

    async handleApplyDiscount() {
      const input = this.querySelector('[data-discount-input]');
      const code = (input?.value || '').trim().toUpperCase();

      if (!code) {
        this.showDiscountMessage('error', 'Please enter a discount code.');
        return;
      }

      this.clearDiscountMessage();
      this.setDiscountBusy(true);

      try {
        const result = await this.applyDiscountCode(code);
        this.updateCartUI(result.cart);
        await this.renderCartItems(result.cart);
        this.renderAppliedDiscounts(result.cart);

        if (result.status === 'applied') {
          this.showDiscountMessage('success', 'Discount "' + result.code + '" applied!');
          if (input) input.value = '';
        } else {
          this.showDiscountMessage('error', 'Please enter a valid discount code.');
        }
      } catch (err) {
        console.error('[Cart Drawer] Discount error:', err);
        this.showDiscountMessage('error', 'Something went wrong. Please try again.');
      } finally {
        this.setDiscountBusy(false);
      }
    }

    updateSavings(cart) {
      const savingsEl = this.querySelector('[data-cart-savings]');
      if (!savingsEl) return;

      var totalSavings = 0;

      // Line-level savings (compare_at_price vs price)
      (cart.items || []).forEach(item => {
        if (item.original_line_price > item.final_line_price) {
          totalSavings += item.original_line_price - item.final_line_price;
        }
      });

      // Cart-level discount savings
      (cart.cart_level_discount_applications || []).forEach(d => {
        totalSavings += d.total_allocated_amount;
      });

      if (totalSavings > 0) {
        const originalTotal = cart.original_total_price || (cart.total_price + totalSavings);
        const percent = originalTotal > 0 ? Math.round((totalSavings / originalTotal) * 100) : 0;
        savingsEl.innerHTML = 'You saved ' + this.formatMoney(totalSavings) + ' (' + percent + '% OFF)';
        savingsEl.style.display = '';
      } else {
        savingsEl.style.display = 'none';
      }
    }

    updateCurrencyNotice(cart) {
      const noticeEl = this.querySelector('[data-currency-notice]');
      if (!noticeEl) return;

      // Determine if customer is US-based (geolocation only)
      var geo = localStorage.getItem('geo');

      if (!geo || geo === 'US') {
        noticeEl.style.display = 'none';
        return;
      }

      // Calculate USD subtotal
      var usdCents = cart.total_price;

      if (cart.currency && cart.currency === 'USD') {
        // Cart prices already in USD (theme uses client-side conversion like EXCHANGE)
        usdCents = cart.total_price;
      } else if (window.Shopify?.currency?.rate && window.Shopify.currency.rate > 0) {
        // Shopify Markets: convert back to USD using rate
        usdCents = Math.round(cart.total_price / window.Shopify.currency.rate);
      } else if (window.EXCHANGE && window.EXCHANGE.currencies) {
        // EXCHANGE object: use rate to convert back
        var curData = window.EXCHANGE.currencies[activeCurrency];
        if (curData && curData.rate && curData.rate > 0) {
          usdCents = Math.round(cart.total_price / curData.rate);
        }
      }

      var usdFormatted = '$' + (usdCents / 100).toFixed(2);
      noticeEl.textContent = 'Checkout will be in USD, your subtotal is ' + usdFormatted;
      noticeEl.style.display = '';
    }

    renderAppliedDiscounts(cart) {
      const footer = this.querySelector('.simple-cart-drawer__footer');
      if (!footer) return;

      // Remove existing applied discounts block
      const existing = this.querySelector('[data-applied-discounts]');
      if (existing) existing.remove();

      const discounts = cart.cart_level_discount_applications || [];
      if (discounts.length === 0) return;

      const discountSection = this.querySelector('[data-discount-section]');
      const subtotalSection = this.querySelector('.simple-cart-drawer__subtotal');
      const insertBefore = subtotalSection || discountSection?.nextElementSibling;

      const html = '<div class="simple-cart-drawer__applied-discounts" data-applied-discounts>' +
        discounts.map(d =>
          '<div class="simple-cart-drawer__applied-discount">' +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>' +
            '<span>' + this.escapeHtml(d.title) + '</span>' +
            '<span class="simple-cart-drawer__discount-amount">(-' + this.formatMoney(d.total_allocated_amount) + ')</span>' +
          '</div>'
        ).join('') +
      '</div>';

      if (insertBefore) {
        insertBefore.insertAdjacentHTML('beforebegin', html);
      }
    }

    showNotification(message, type) {
      const existing = this.querySelector('.simple-cart-drawer__notification');
      if (existing) existing.remove();

      const el = document.createElement('div');
      el.className = 'simple-cart-drawer__notification simple-cart-drawer__notification--' + (type || 'error');
      el.setAttribute('role', 'alert');
      el.textContent = message;

      const content = this.querySelector('[data-cart-content]');
      if (content) {
        content.insertAdjacentElement('beforebegin', el);
      }

      setTimeout(() => el.remove(), 4000);
    }

    escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }
  }

  if (!customElements.get('simple-cart-drawer')) {
    customElements.define('simple-cart-drawer', SimpleCartDrawer);
  }
})();
