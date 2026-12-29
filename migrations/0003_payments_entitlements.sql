-- Entitlements and Stripe fulfillment records shared by /api/pay/webhook and /api/pay/relay.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_sub TEXT,
  buyer_email TEXT,
  customer_id TEXT,
  tier TEXT,
  tier_id TEXT,
  price_id TEXT,
  currency TEXT,
  amount_cents INTEGER,
  amount_paid_usd REAL,
  stripe_session_id TEXT,
  payment_intent_id TEXT,
  subscription_id TEXT,
  invoice_id TEXT,
  livemode INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  paid_at INTEGER,
  current_period_end INTEGER,
  refunded_at INTEGER,
  refund_id TEXT,
  project_id TEXT,
  created_at INTEGER,
  updated_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_stripe_session ON orders(stripe_session_id);
CREATE INDEX IF NOT EXISTS idx_orders_payment_intent ON orders(payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_orders_subscription ON orders(subscription_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE,
  tier TEXT NOT NULL,
  tier_id TEXT NOT NULL,
  expires_at INTEGER,
  source TEXT NOT NULL,
  status TEXT,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_plans_user ON plans(user_id);

CREATE TABLE IF NOT EXISTS shipsite_payment_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_refunds (
  refund_id TEXT PRIMARY KEY,
  order_id TEXT,
  payment_intent_id TEXT,
  amount INTEGER,
  currency TEXT,
  status TEXT,
  created_at INTEGER
);
