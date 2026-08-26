-- Run this once against an existing database that still has the Razorpay-era schema.
ALTER TABLE students CHANGE razorpay_order_id dodo_payment_id VARCHAR(255);

-- Password reset flow (safe to skip if these columns already exist).
ALTER TABLE students
  ADD COLUMN reset_token VARCHAR(64) NULL,
  ADD COLUMN reset_token_expires DATETIME NULL;
