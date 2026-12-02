# E-commerce Support

A standalone outdoor gear storefront and customer support assistant. Next.js handles the storefront, chat interface, and staff dashboard. Python owns chat orchestration, order access, and exchange rules.

## Website preview

### Storefront

![Field & Trail homepage with featured outdoor gear](docs/screenshots/home.jpg)

### Product catalog

![Field & Trail catalog with category filters and gear cards](docs/screenshots/shop.jpg)

### Field Desk shopping assistant

![Field Desk finds an Everyday Runner in US 10 within the shopper’s budget](docs/screenshots/field-desk.jpg)

## Run locally

Start the API from the project root with Python 3.12.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m uvicorn backend.main:app --reload
```

In another terminal, start the website with Node.js 22.

```sh
cd web
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The API status at http://127.0.0.1:8000/health is fetched by the Next.js server. Use another web port with `npm run dev -- --port 3001` if the portfolio is running.

## Architecture

- Browser → Next.js → FastAPI → Supabase Postgres. The Next.js server handles the web session and forwards the user's access token for private API calls. FastAPI verifies the token and checks role and ownership. Database policies enforce record ownership on user-scoped access.
- Supabase Auth manages sign-in. Schema migrations will cover catalog, inventory, orders, exchanges, staff cases, and audit history.
- FastAPI handles tool calling through Groq. Public questions use catalog fields and policy text. The model can prepare a proposed exchange. Only an authenticated confirmation can commit it. A database transaction rechecks availability and records the inventory and audit changes together.
- Host Next.js on Vercel as its own project and deploy FastAPI on the VPS or a managed Python host. Keep the database separate from the portfolio and link the storefront from the portfolio case study.

## Build order

1. Design the catalog, product page, chat, and staff queue. Add database migrations and seed fictional products and orders.
2. Implement sign-in, order lookup, and a same-price size exchange through regular website controls. Verify ownership, unavailable stock, and repeated confirmations.
3. Connect the assistant to product and policy search, signed-in order lookup, and an exchange confirmation card.
4. Add a staff exception queue, a customer-visible status update, and audit history. Verify that two signed-in customers see only their own records.
5. Deploy and verify the complete flow, then add the portfolio link and record the Fiverr walkthrough.

## Storefront milestone

The website provides searchable categories, price sorting, product details, and a session shopping bag. FastAPI serves GET /products from a persistent SQLite database at backend/store.sqlite3. Set STORE_DB_PATH to choose another database file. First startup seeds eight illustrative products. Subsequent startups preserve inventory.

Products hold descriptions and image URLs. Variants hold unique SKUs, labels, integer prices in cents, and currency. Inventory tracks on-hand and reserved units with constraints preventing negative available quantities. This local schema is the starting point for the planned Postgres migration.

The shopping bag persists in browser storage. Staff inventory management, customer sign-in, and sample checkout are available. Support chat and same-price size exchanges are available. The storefront includes locally hosted product artwork for all eight products and illustrated landscape panels. See ASSETS.md for credits. Backend database checks and the web production build are covered in initial verification; browser interactions require visual verification.


## Staff inventory

Open /staff to sign in and manage stock. The local staff password is in .env.staff, which is ignored by Git. Start the Python service after exporting STAFF_PASSWORD from this file. Authentication uses eight-hour opaque sessions, stored as hashes in SQLite, and an HttpOnly same-site cookie on the website. This is a single local operator account. Supabase user accounts and per-user roles remain planned for deployment.

Stock adjustments require a reason, reject stale edits and quantities below reserved stock, and write a history record in the same database transaction. Refresh the storefront to see updated availability. The shopping bag now persists in local browser storage and is reconciled against stock on reload.


## Customer accounts and orders

Open /account or use Account & orders in the storefront header. Create a local account with a name, email address, and password of at least 12 characters. Add products to the shopping bag, review the order, and select Place sample order. These orders collect no payment and create no shipment. Each signed-in customer sees their own order history.

The local Python service stores salted PBKDF2-SHA256 password hashes and hashed eight-hour session tokens. The Next.js proxy stores the session in an HttpOnly same-site cookie. Customer sessions and staff sessions have separate authorization. This local account implementation has no email verification or password recovery yet. The deployment plan still calls for Supabase Auth.

Checkout calculates prices from the database and stores an immutable snapshot of each line. Stock deduction, order creation, and inventory history commit in one SQLite transaction. A per-customer checkout request ID makes repeated submissions safe. Concurrent purchases cannot consume the same last unit. Orders are capped at 100 lines returned in the account history.

Validated the production build, registration and login, cross-customer order denial, customer-to-staff denial, server-calculated prices, duplicate requests, failed-order rollback, logout, and concurrent last-unit checkout against an isolated database. Browser verification covered account rendering and the sign-up form.


## Razorpay payments

Razorpay test checkout is connected. The backend loads credentials from the root .env. Account checkout creates a stock reservation and opens Razorpay. Captured payments are verified on the backend before the order becomes paid. The account page offers resume, cancel, and payment status actions.

Read docs/payments.md for the architecture, source map, test procedure, webhook activation, and remaining limitations. A successful INR 799 test payment was verified through the browser. Public webhook delivery still requires hosting and dashboard configuration.

## Support chat

Open /support from the storefront or account page. Visitors can search the live catalog and ask about exchange, payment, and shipping policies. Signed-in customers can look up orders and review eligible one-unit size exchanges. Each confirmation uses the same authenticated transaction as the account page. Exchange details appear in order history.

Set GROQ_API_KEY in the backend environment or root .env and restart FastAPI to enable Groq tool selection. GROQ_MODEL defaults to llama-3.3-70b-versatile. The router sends the current message and up to six recent chat turns to Groq. The backend retrieves store data and creates the reply. Without credentials or when Groq is unavailable, local keyword routing supports the same store tools. Chat history stays in page memory.
