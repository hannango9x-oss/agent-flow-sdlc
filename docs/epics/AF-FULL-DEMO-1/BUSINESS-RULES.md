# Business Rules

- BR-LOGIN-01: Login must succeed only when email and password are valid and the account is not locked.
- BR-LOGIN-02: Invalid login responses must use a generic error message.
- BR-LOGIN-03: Three failed login attempts within five minutes must lock the account for fifteen minutes.
- BR-CHECKOUT-01: Checkout requires an authenticated shopper and non-empty cart.
- BR-CHECKOUT-02: Payment failure must not create a confirmed order.
- BR-CHECKOUT-03: Successful checkout must create an order number, reduce inventory, and display confirmation.
- BR-CHECKOUT-04: All login lockout and payment outcomes must be written to audit log.
