# ForexGreek Trading Academy — Olympian Ascension

Production-ready course landing page + enrollment + Dodo Payments checkout + Make.com automation.

## Tech Stack
- **Frontend**: HTML + Tailwind CSS (CDN) + Vanilla JS
- **Backend**: Node.js + Express
- **Database**: MySQL via `mysql2`
- **Payments**: Dodo Payments (hosted checkout + webhooks)
- **Automation**: Make.com webhooks
- **Auth**: bcrypt + express-session

## Quick Start

```bash
npm install
cp .env.example .env   # fill in your keys
mysql -u root -p < database/schema.sql
npm start
```

### Dodo Payments setup
1. Create an account at [dodopayments.com](https://dodopayments.com) and grab your API key + webhook signing secret from the dashboard.
2. Create **one** product for the course ("Olympian Ascension Course") with **Pay What You Want** pricing enabled, bounded to cover both `COURSE_OFFER_PRICE` and `COURSE_ORIGINAL_PRICE`. Copy its `pdt_...` product ID.
3. Add a webhook endpoint in the dashboard pointing to `<BASE_URL>/api/payment/webhook`, subscribed to `payment.succeeded` and `payment.failed`.
4. Fill in `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`, `DODO_PAYMENTS_ENVIRONMENT` (`test_mode` or `live_mode`), and `DODO_PRODUCT_ID` in `.env`.

If you're upgrading an existing deployment that still has the Razorpay-era schema, run `database/migrate_dodo.sql` to rename the relevant column.

### Payment flow
Enrollment creates a Dodo Payments checkout session and redirects the browser to Dodo's hosted checkout page. Dodo confirms the payment asynchronously via a signed webhook (`/api/payment/webhook`); the customer is bounced back to `/payment/return`, which polls `/api/payment/status` until the webhook lands, then forwards to `/success`.

## Deploy on Railway
1. Push to GitHub
2. railway.app → New Project → Deploy from GitHub repo
3. Add MySQL plugin
4. Set all env vars from .env.example
5. Run schema.sql in Railway MySQL console
6. Set BASE_URL to your Railway domain
