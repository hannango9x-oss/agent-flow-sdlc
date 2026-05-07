# Test Script - Login and Checkout

## Scenario UAT-LOGIN-01: Valid Login

Prerequisite: account demo.shopper@example.test exists and is active.

Steps:
1. Open login page.
2. Enter demo.shopper@example.test.
3. Enter ValidPass123!.
4. Submit login form.

Expected Result:
- Shopper is redirected to account overview.
- Session is created.
- No error message is shown.

## Scenario UAT-LOGIN-02: Invalid Login And Lockout

Steps:
1. Open login page.
2. Enter demo.shopper@example.test.
3. Enter WrongPass123!.
4. Submit login form three times within five minutes.

Expected Result:
- Generic invalid credential message is shown.
- Account is temporarily locked.
- Audit event login_lockout is recorded.

## Scenario UAT-CHECKOUT-01: Successful Checkout

Steps:
1. Log in as demo.shopper@example.test.
2. Add SKU-DEMO-LOGIN-CHECKOUT to cart.
3. Start checkout.
4. Select default shipping address.
5. Use success test card.
6. Submit payment.

Expected Result:
- Confirmation page shows order number.
- Inventory is reduced once.
- Audit event payment_authorized is recorded.

## Scenario UAT-CHECKOUT-02: Payment Failure

Steps:
1. Log in as demo.shopper@example.test.
2. Add SKU-DEMO-LOGIN-CHECKOUT to cart.
3. Start checkout.
4. Use failure test card.
5. Submit payment.

Expected Result:
- Payment failure message is shown.
- No confirmed order is created.
- Cart remains recoverable.
