-- Run this once against an existing database that still has the Razorpay-era schema.
ALTER TABLE students CHANGE razorpay_order_id dodo_payment_id VARCHAR(255);
