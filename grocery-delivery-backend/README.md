# Grocery Delivery Backend

Node.js, Express, PostgreSQL, and Prisma API for the Grocery Delivery System.

## Setup

1. Install Node.js 20+ and PostgreSQL.
2. From this directory, install dependencies with `npm install`.
3. Generate the Prisma client with `npm run db:generate`. This explicit step is required when npm skips dependency install scripts.
4. Copy `.env.example` to `.env` and set `DATABASE_URL` and a private `JWT_SECRET`.
   Set `SMTP_USER` to your Gmail address and `SMTP_PASS` to a 16-character Gmail App Password
   to send password-reset verification codes. The default SMTP server is Gmail on port 465.
5. Create the database named in `DATABASE_URL`.
6. Run the existing Prisma migrations with `npx prisma migrate deploy`. `npx prisma db seed` inserts the five initial delivery zones only when the zone table is empty; it does not create sample or demo accounts.
   Populate the database with verified store data, store settings, and authorized user accounts before operating the application.
   For an already initialized database, run the required Prisma migrations after pulling schema changes.
7. Start the API with `npm run dev` or `npm start`.

The health endpoint is `GET /api/health`; it verifies database connectivity.
No demo accounts or fixture data are provided.

## API

The API is mounted under `/api`. Authenticated requests use `Authorization: Bearer <token>`.
Roles are `CUSTOMER`, `DELIVERY`, and `ADMIN`; account passwords are never returned.

- `/auth`: registration, login, profile, addresses, password change, and password reset
- `/products`, `/categories`, `/wishlist`: catalog and customer wishlist
- `/orders`, `/delivery`: customer orders, admin order management, and rider workflows
- `/delivery-zones`: public active-zone list; `/admin/delivery-zones`: admin zone CRUD
- `/coupons`, `/payments`: coupon management/validation, Chapa initialize/verify, and COD reconciliation
- `/reviews`, `/support`, `/notifications`, `/settings`: customer/admin workflows and store configuration
- `/admin`: dashboard KPIs, weekly revenue, low-stock inventory, customer management, delivery staff management, and paginated audit logs (`GET /admin/audit-logs`, 20 latest by default)

Order creation accepts `items` containing `{ productId, qty }` (or `id`, `quantity`), a `paymentMethod`,
`deliveryZone`, `deliveryStreet`, `customerPhone`, and `timeSlot`. Product prices and stock are always
read and checked by the server. The selected delivery zone must exist and be active; its zone-specific
delivery fee is used unless the free-delivery threshold or coupon applies. Stock changes and order/payment
records are committed atomically.

Cash on Delivery orders are created as `PENDING`, reserve product stock at placement, and are limited to
`COD_MAX_ORDER_TOTAL` ETB (defaults to 5,000). Set the matching frontend `VITE_COD_MAX_ORDER_TOTAL`
value when changing this limit. Admin COD collection is recorded when an order is marked delivered;
customer/rider delivery completion continues to verify the delivery OTP and cash collection.

Set `CHAPA_SECRET_KEY` to a Chapa Test Mode (`CHASECK_TEST-...`) or Live Mode (`CHASECK-...`) key.
`BACKEND_URL` and `FRONTEND_URL` configure Chapa's webhook and payment-return URLs;
`CHAPA_WEBHOOK_SECRET` is optional and should match the webhook secret hash configured in Chapa.
After schema changes, apply migrations with `npx prisma migrate deploy` and regenerate the Prisma client
with `npx prisma generate`.
Password resets use emailed, database-backed six-digit codes that expire after ten minutes; for a
local database that has not yet been synchronized with the current schema, run `npx prisma db push`.

To test a payment, configure a Chapa Test Mode secret key in the backend `.env`, start the API and
frontend, enable Chapa in store payment settings, and place a Chapa order. Checkout redirects to
Chapa's hosted test checkout; complete or cancel the test transaction and return to
`/payment/chapa/callback`. The callback and `/api/payments/chapa/webhook` both verify with Chapa's
Verify API before changing an order to `PAID`. Never mark an order paid based on the browser return
or webhook payload alone.
