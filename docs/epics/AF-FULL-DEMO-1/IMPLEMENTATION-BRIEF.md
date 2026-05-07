# Implementation Brief

Implement login and checkout as a guarded SDLC demo.

## Login Scope

- Validate credentials.
- Track failed attempts.
- Lock account after three failed attempts in five minutes.
- Use generic invalid credential message.
- Emit audit event for lockout.

## Checkout Scope

- Require authenticated shopper.
- Validate non-empty cart and shipping address.
- Authorize payment before order confirmation.
- Create order number only after payment success.
- Reduce inventory after confirmation.
- Preserve cart on payment failure.

## QA Focus

- Positive login.
- Invalid login.
- Lockout.
- Positive checkout.
- Payment failure.
- Inventory update after success.
