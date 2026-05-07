# Requirement - AF-FULL-DEMO-1

## Feature 1: Login

REQ-LOGIN-01: A registered shopper must be able to log in with a valid email and password.

REQ-LOGIN-02: The system must reject invalid credentials without revealing whether the email exists.

REQ-LOGIN-03: After three failed login attempts in five minutes, the account must be temporarily locked for fifteen minutes.

## Feature 2: Checkout

REQ-CHECKOUT-01: A logged-in shopper with items in cart must be able to select shipping address, choose payment method, and place an order.

REQ-CHECKOUT-02: Checkout must reject payment failures without creating a confirmed order.

REQ-CHECKOUT-03: Successful checkout must reduce inventory, create an order number, and show confirmation to the shopper.

## Business Goal

Reduce checkout drop-off while keeping authentication and payment flows secure, auditable, and easy to support.
