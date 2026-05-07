# PRD - Login and Checkout

## Problem

Shoppers need a secure login and reliable checkout path. Business needs fewer failed purchases and clear support signals when login or payment fails.

## Goals

- Enable secure login for registered shoppers.
- Prevent account enumeration.
- Support checkout for authenticated shoppers.
- Prevent confirmed orders when payment fails.
- Provide audit trail for lockout and payment outcomes.

## User Flow

1. Shopper opens login page.
2. Shopper submits credentials.
3. System creates session or shows generic error.
4. Shopper opens cart and starts checkout.
5. Shopper selects shipping address and payment method.
6. System authorizes payment.
7. System creates order and confirmation page.

## Acceptance Criteria

See ACCEPTANCE-CRITERIA.md.

## Non Functional Requirements

- Login response must be under 800 ms at p95 in QA load profile.
- Checkout submit must be idempotent.
- Payment and lockout events must be auditable.
- Error messages must not expose sensitive data.
