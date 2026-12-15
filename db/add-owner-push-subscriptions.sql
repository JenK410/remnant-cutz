CREATE TABLE IF NOT EXISTS owner_push_subscriptions (
  id bigserial PRIMARY KEY,
  owner_id bigint NOT NULL REFERENCES owner_profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  subscription jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
