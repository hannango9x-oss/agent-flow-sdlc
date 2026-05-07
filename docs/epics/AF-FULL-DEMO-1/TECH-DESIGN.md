# Technical Design

## Components

- Auth controller: handles login request and session creation.
- Account security service: tracks failed attempts and lockout expiry.
- Checkout controller: validates cart, address, and payment request.
- Payment adapter: calls payment provider or QA stub.
- Order service: creates confirmed order after authorization.
- Inventory service: decrements stock after order confirmation.
- Audit logger: writes lockout and payment outcome events.

## Data Changes

- Account fields: failed_attempt_count, failed_attempt_window_start, locked_until.
- Order fields: order_number, status, payment_authorization_id.
- Audit event fields: event_type, actor_id, entity_id, metadata, created_at.

## Error Handling

- Invalid login always returns generic message.
- Payment failure returns recoverable checkout error.
- Duplicate checkout submit uses idempotency key.

## Rollback

Feature can be disabled by turning off checkout submit and login lockout enforcement flags.
