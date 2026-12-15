---
id: checkout-smoke
target: local
source: docs/specs/SPEC-20261201-checkout.md
approved: 2026-12-15, by user
---

# Checkout smoke test

Four scenarios for the checkout flow. Text here, before the first scenario, is ignored.

### Q-1 Guest adds an item to the cart

Traces: AC-1, AC-2
Target: local
Viewport: desktop
Risk: none

Steps:
1. Open `/products/1`.
2. Click "Add to cart".
3. Open `/cart`.

Expected: The cart badge shows 1 and the cart page lists the item.

### Q-2 Guest places an order

Traces: AC-3
Target: local
Viewport: mobile
Risk: 4 writes data

Steps:
1. Open `/cart` with one item in it.
2. Click "Checkout".
3. Fill the guest form with the test address.
4. Click "Place order".

Expected: The order page shows an order number and the cart is empty.

### Q-3 Member signs in and sees past orders

Traces: AC-4
Target: local
Viewport: 1024x768
Risk: 2 logs in

Steps:
1. Open `/account`.
2. Sign in with the test member.
3. Open `/account/orders`.

Expected: The list shows the order placed in Q-2.

### Q-4 Look around the catalog

Traces: exploratory
Target: local
Viewport: desktop
Risk: none

Steps:
1. Open `/products` and try the filters and the sort order.

Expected: No page shows an error, a broken image or an empty list for a filter that has results.
