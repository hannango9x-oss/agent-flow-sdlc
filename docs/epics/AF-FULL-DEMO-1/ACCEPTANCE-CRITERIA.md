# Acceptance Criteria

## Login

- AC-LOGIN-01: Given an active registered account, when the shopper submits valid email and password, then the system creates a session and redirects to account overview.
- AC-LOGIN-02: Given an unknown email or wrong password, when the shopper submits the login form, then the system shows a generic invalid credential message.
- AC-LOGIN-03: Given three failed attempts within five minutes, when the shopper tries again, then the account is locked for fifteen minutes and an audit event is recorded.

## Checkout

- AC-CHECKOUT-01: Given a logged-in shopper with a non-empty cart, when shipping address and valid card payment are submitted, then the system confirms the order and displays an order number.
- AC-CHECKOUT-02: Given payment provider rejects authorization, when the shopper submits checkout, then no confirmed order is created and the cart remains recoverable.
- AC-CHECKOUT-03: Given checkout succeeds, when the order is confirmed, then inventory is reduced and a payment audit event is recorded.
