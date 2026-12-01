# Razorpay test checkout

## Components

The browser renders Next.js pages and opens Razorpay Standard Checkout. Next.js route handlers forward authenticated requests to the Python FastAPI service. Python reads catalog prices and inventory from SQLite and creates orders through Razorpay's API. Supabase Postgres remains the deployment target.

The browser receives the public Razorpay Key ID and provider order ID. The Key Secret stays in the backend environment. Customer session tokens travel in HttpOnly cookies to Next.js, then as bearer tokens to Python. Python checks customer ownership on every payment operation.

## Procedure

1. A signed-in customer reviews the bag and selects Pay with Razorpay.
2. Python calculates the total from product prices in the database. Amounts use integer paise. The existing price_cents column name represents minor currency units, so 79900 represents INR 799.
3. One transaction creates a pending_payment order, snapshots its lines, and reserves inventory for 15 minutes. A request ID identifies retries of the same bag for the same customer.
4. Python creates a Razorpay order with the same amount, currency, and local receipt ID. Concurrent calls reuse the stored provider order ID.
5. Next.js opens Razorpay Checkout. Test mode shows a visible Test Mode label.
6. On success, the browser sends the payment ID and signature to Python. Python computes HMAC-SHA256 using the stored provider order ID and secret, then fetches the payment from Razorpay. The payment must match this order, amount, and currency and be captured before settlement.
7. Settlement removes the reservation, deducts on-hand stock, writes an inventory history entry, and marks the order paid in one transaction. Repeated verification or webhook delivery reuses the existing result.
8. If the browser closes, the customer can resume payment, cancel the order, or check payment status from order history.

## Order states

pending_payment means stock is held. paid means the provider's captured payment has been verified. cancelled and expired mean the hold was released. Existing historical sample orders retain confirmed status.

Expiration runs when the catalog or payment lifecycle is accessed. A production deployment should also schedule this cleanup. A payment arriving after release can use currently available stock. When stock has since been allocated elsewhere, the order becomes paid_needs_review and needs an operator-arranged refund or replacement. Automated refunds are a future feature.

Closing the payment window leaves the order available to resume. Cancel order first checks Razorpay for a captured payment, then releases an unpaid reservation. A later capture is reconciled through the same settlement rules.

## Files to follow

- backend/config.py loads local environment files without exposing values.
- backend/customers.py prepares authenticated orders and line snapshots.
- backend/payments.py creates provider orders, verifies signatures, reconciles payments, releases holds, and handles webhooks.
- backend/database.py opens SQLite with foreign key checks.
- web/app/account/page.tsx provides checkout and order history actions.
- web/app/account/razorpay.ts loads the provider's checkout script.
- web/app/api/customer/[...path]/route.ts forwards customer requests with session credentials.
- web/app/api/payments/webhook/route.ts forwards the original webhook bytes and signature.

## Local configuration

The root .env contains RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET. Only keys starting with rzp_test_ are accepted by the payment integration. Restart Python after changing the environment. Start the backend with the existing uvicorn command and the website with SUPPORT_API_URL=http://127.0.0.1:8004 on port 3001.

## Test payments

Create an account on /account, add a product, and select Pay with Razorpay. In the provider's Test Mode checkout, select netbanking and a bank. The simulated bank offers Success and Failure buttons. No real money moves.

A successful browser test completed for an Everyday Cap at INR 799 on 2026-11-30 under the local Payment QA account. The resulting order is FT-5C6248E1BEE7. One unit was deducted from local inventory. The QA account and order are retained for inspection.

Run tests/check_payments.py with a Python environment containing requirements.txt and httpx. It uses temporary SQLite storage and fake provider responses. It checks reservation, repeated checkout, invalid signatures, mismatched amounts, authorization vs capture, duplicate webhook delivery, cross-customer denial, expiry, cancellation, and late capture without overselling. The Next.js production build also passed.

## Webhook activation

The webhook handler is implemented and tested with signed fixtures. External webhook delivery is pending a public HTTPS endpoint and dashboard configuration.

1. Deploy the app or use a provider-supported public HTTPS forwarding service. Razorpay must reach /api/payments/webhook.
2. Generate a strong webhook secret and save it as RAZORPAY_WEBHOOK_SECRET in the backend environment. Restart Python.
3. In Razorpay Test Mode, configure the public URL with that same secret and subscribe to payment.captured and order.paid.
4. Make a test payment and check the dashboard's delivery result. Confirm the order and inventory change only once even if the event is retried.

Keep the webhook secret distinct from the API Key Secret. Signature checking uses the original request bytes. The local store's Check payment status action also reconciles payments through an authenticated provider API request.

## Remaining integrations

Email verification, password recovery, hosted identity, and automatic refunds remain pending. SQLite and single-operator staff authentication currently support local development.

## References

- https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/
- https://razorpay.com/docs/api/orders/create/
- https://razorpay.com/docs/api/payments/fetch-with-id/
- https://razorpay.com/docs/webhooks/validate-test/
