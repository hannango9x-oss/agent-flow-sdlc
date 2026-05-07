# Gap Analysis

## Resolved For Demo

- Login scope is email/password only.
- Checkout scope requires logged-in shopper.
- Payment provider is represented by QA stub.

## Risks

- Payment provider latency can cause duplicate submit risk.
- Lockout policy must be coordinated with support process.
- Inventory update must be idempotent to avoid double deduction.

## Required Clarifications Before Production

- Confirm final copy for generic login error.
- Confirm analytics events for checkout drop-off.
- Confirm support unlock procedure.
