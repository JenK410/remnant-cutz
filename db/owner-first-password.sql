-- Enable the one-time owner password setup flow on an existing database.
ALTER TABLE owner_profiles ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE owner_profiles ADD COLUMN IF NOT EXISTS setup_token_hash text;
ALTER TABLE owner_profiles ADD COLUMN IF NOT EXISTS setup_token_expires_at timestamptz;
