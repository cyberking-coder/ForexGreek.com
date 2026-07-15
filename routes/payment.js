const express = require('express');
const router = express.Router();
const { Webhook } = require('standardwebhooks');
const pool = require('../services/db');
const { createCheckoutSession } = require('../services/dodo');
const { makeWebhook } = require('../services/makeWebhook');

router.get('/order', async (req, res) => {
  const userId = parseInt(req.query.user_id, 10);
  if (!userId) return res.status(400).json({ error: 'Missing user_id' });
  try {
    const [rows] = await pool.query(
      'SELECT id, name, email, phone, plan_price, payment_status FROM students WHERE id = ?',
      [userId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Student not found' });
    const s = rows[0];
    if (s.payment_status === 'paid') return res.status(409).json({ error: 'Payment already completed' });

    const amount = s.plan_price * 100;
    const session = await createCheckoutSession({ userId: s.id, name: s.name, email: s.email, phone: s.phone, amount });
    await pool.query('UPDATE students SET dodo_payment_id = ? WHERE id = ?', [session.payment_id || session.session_id, s.id]);

    return res.json({ user_id: s.id, name: s.name, email: s.email, phone: s.phone, amount, checkout_url: session.checkout_url });
  } catch (err) {
    console.error('[Payment] Order error:', err.message);
    return res.status(500).json({ error: 'Server error' });
  }
});

router.get('/status', async (req, res) => {
  const userId = parseInt(req.query.user_id, 10);
  if (!userId) return res.status(400).json({ error: 'Missing user_id' });
  try {
    const [rows] = await pool.query('SELECT payment_status FROM students WHERE id = ?', [userId]);
    if (!rows.length) return res.status(404).json({ error: 'Student not found' });
    return res.json({ payment_status: rows[0].payment_status });
  } catch (err) {
    return res.status(500).json({ error: 'Server error' });
  }
});

router.post('/webhook', async (req, res) => {
  try {
    const webhook = new Webhook(process.env.DODO_PAYMENTS_WEBHOOK_KEY);
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);
    const headers = {
      'webhook-id': req.headers['webhook-id'],
      'webhook-signature': req.headers['webhook-signature'],
      'webhook-timestamp': req.headers['webhook-timestamp'],
    };
    await webhook.verify(rawBody, headers);
  } catch (err) {
    console.error('[Dodo Webhook] Signature verification failed:', err.message);
    return res.status(401).json({ error: 'Invalid signature' });
  }

  const event = req.body;
  const userId = parseInt(event?.data?.metadata?.user_id, 10);
  const paymentId = event?.data?.payment_id;

  if (!userId) return res.status(200).json({ received: true });

  try {
    if (event.type === 'payment.succeeded') {
      await pool.query(
        "UPDATE students SET payment_status = 'paid', payment_id = ?, payment_completed_at = NOW() WHERE id = ? AND payment_status != 'paid'",
        [paymentId, userId]
      );
      const [rows] = await pool.query('SELECT * FROM students WHERE id = ?', [userId]);
      if (rows.length > 0) await makeWebhook('paid', rows[0]);
    } else if (event.type === 'payment.failed') {
      await pool.query("UPDATE students SET payment_status = 'failed' WHERE id = ? AND payment_status != 'paid'", [userId]);
      const [rows] = await pool.query('SELECT * FROM students WHERE id = ?', [userId]);
      if (rows.length > 0) await makeWebhook('failed', rows[0]);
    }
    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('[Dodo Webhook] Processing error:', err.message);
    return res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
