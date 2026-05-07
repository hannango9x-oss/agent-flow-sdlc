# Domain Model

## Entities

- Shopper: registered customer who can log in and place orders.
- Account: identity record with email, password hash, failed attempt count, and lockout expiry.
- Session: authenticated browser session.
- Cart: collection of product items selected by shopper.
- Address: shipping destination selected during checkout.
- Payment Authorization: response from payment provider.
- Order: confirmed purchase created only after payment success.
- Inventory Reservation: stock movement linked to order confirmation.

## State Transitions

- Account: active -> temporarily_locked -> active.
- Cart: open -> checkout_started -> order_placed.
- Payment: pending -> authorized or failed.
- Order: draft -> confirmed.
