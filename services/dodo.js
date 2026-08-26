const DodoPayments = require('dodopayments');

function getDodo() {
  return new DodoPayments({
    bearerToken: process.env.DODO_PAYMENTS_API_KEY,
    environment: process.env.DODO_PAYMENTS_ENVIRONMENT || 'test_mode',
  });
}

async function createCheckoutSession({ userId, name, email, phone, amount }) {
  const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
  const session = await getDodo().checkoutSessions.create({
    product_cart: [{ product_id: process.env.DODO_PRODUCT_ID, quantity: 1, amount }],
    customer: { name, email, phone_number: '+91' + phone },
    billing_currency: 'INR',
    return_url: `${baseUrl}/payment/return?user_id=${userId}`,
    metadata: { user_id: String(userId) },
  });
  return session;
}

module.exports = { getDodo, createCheckoutSession };
