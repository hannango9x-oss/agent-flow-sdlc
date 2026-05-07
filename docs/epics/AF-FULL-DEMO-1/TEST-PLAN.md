# Test Plan

## Scope

Test login security and checkout conversion flow.

## Test Matrix

| ID | Area | Scenario | Type | Expected |
| --- | --- | --- | --- | --- |
| TC-LOGIN-01 | Login | valid credential login | integration | session created |
| TC-LOGIN-02 | Login | invalid password | integration | generic error |
| TC-LOGIN-03 | Login | three failed attempts | integration | account locked |
| TC-CHECKOUT-01 | Checkout | valid checkout | e2e | order confirmed |
| TC-CHECKOUT-02 | Checkout | payment failure | e2e | no confirmed order |
| TC-CHECKOUT-03 | Checkout | inventory update | integration | stock reduced once |

## Test Data

- shopper: demo.shopper@example.test
- password: ValidPass123!
- invalid password: WrongPass123!
- product: SKU-DEMO-LOGIN-CHECKOUT
- payment success card: 4242 4242 4242 4242
- payment failure card: 4000 0000 0000 0002

## Exit Criteria

- All P0/P1 scenarios pass.
- No unresolved blocker or major defect remains.
- Delivery readiness gate is READY.
