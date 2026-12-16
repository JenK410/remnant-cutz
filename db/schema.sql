CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS services (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL,
  starting_price numeric(8,2) NOT NULL CHECK (starting_price >= 0),
  duration_minutes integer NOT NULL DEFAULT 90 CHECK (duration_minutes = 90),
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0
);
INSERT INTO services(id,name,description,starting_price,display_order) VALUES
 ('haircut-beard','Haircuts & Beard','A complete grooming experience combining a precision haircut with carefully detailed beard work. Every element is considered, from your hairline and shape to the final beard finish.',65,1),
 ('bald-beard','Bald Head & Beard','Clean, intentional bald-head grooming paired with detailed beard maintenance. A refined finish designed to complement your features and maintain a sharp appearance.',55,2),
 ('cutz','Cutz','A precision cut built around your texture, head shape, and lifestyle. Every detail considered from first clip to final finish.',50,3)
ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS owner_profiles (
  id bigserial PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL,
  password_hash text, setup_token_hash text, setup_token_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, owner_id bigint NOT NULL REFERENCES owner_profiles(id) ON DELETE CASCADE,
  csrf_token text NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS business_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id=1), business_name text NOT NULL DEFAULT 'Remnant Cutz',
  barber_name text NOT NULL DEFAULT 'Jun', timezone text NOT NULL DEFAULT 'America/Chicago',
  appointment_duration integer NOT NULL DEFAULT 90 CHECK (appointment_duration BETWEEN 15 AND 240),
  buffer_minutes integer NOT NULL DEFAULT 15 CHECK (buffer_minutes BETWEEN 0 AND 120),
  minimum_notice_hours integer NOT NULL DEFAULT 12, maximum_advance_days integer NOT NULL DEFAULT 60,
  pending_expiration_minutes integer NOT NULL DEFAULT 1440,
  booking_enabled boolean NOT NULL DEFAULT true,
  policy text NOT NULL DEFAULT 'Appointment requests are reviewed by Jun. Your time is reserved once confirmed. Please provide notice if you need to cancel.'
);
ALTER TABLE business_settings ADD COLUMN IF NOT EXISTS booking_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE business_settings DROP CONSTRAINT IF EXISTS business_settings_appointment_duration_check;
ALTER TABLE business_settings DROP CONSTRAINT IF EXISTS business_settings_buffer_minutes_check;
ALTER TABLE business_settings ADD CONSTRAINT business_settings_appointment_duration_check CHECK (appointment_duration BETWEEN 15 AND 240);
ALTER TABLE business_settings ADD CONSTRAINT business_settings_buffer_minutes_check CHECK (buffer_minutes BETWEEN 0 AND 120);
INSERT INTO business_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS business_hours (
  day_of_week integer PRIMARY KEY CHECK(day_of_week BETWEEN 0 AND 6),
  is_open boolean NOT NULL DEFAULT false, opening_time time, closing_time time,
  second_opening_time time, second_closing_time time,
  CHECK ((is_open AND opening_time IS NOT NULL AND closing_time IS NOT NULL AND closing_time>opening_time) OR NOT is_open)
);
ALTER TABLE business_hours ADD COLUMN IF NOT EXISTS second_opening_time time;
ALTER TABLE business_hours ADD COLUMN IF NOT EXISTS second_closing_time time;
ALTER TABLE business_hours DROP CONSTRAINT IF EXISTS business_hours_second_pair;
ALTER TABLE business_hours ADD CONSTRAINT business_hours_second_pair CHECK (
  (second_opening_time IS NULL AND second_closing_time IS NULL) OR
  (is_open AND second_opening_time IS NOT NULL AND second_closing_time IS NOT NULL AND second_closing_time>second_opening_time AND second_opening_time>=closing_time)
);
INSERT INTO business_hours(day_of_week,is_open,opening_time,closing_time,second_opening_time,second_closing_time) VALUES
 (0,true,'08:00','14:00',NULL,NULL),(1,true,'10:00','14:00','15:00','19:00'),
 (2,false,NULL,NULL,NULL,NULL),(3,true,'10:00','14:00','15:00','19:30'),
 (4,true,'09:00','14:00','15:00','21:00'),(5,true,'09:00','14:00','15:00','22:00'),
 (6,false,NULL,NULL,NULL,NULL)
ON CONFLICT(day_of_week) DO NOTHING;
CREATE TABLE IF NOT EXISTS blocked_times (
  id bigserial PRIMARY KEY, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  reason text NOT NULL DEFAULT 'Unavailable', CHECK(ends_at>starts_at)
);
CREATE TABLE IF NOT EXISTS appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_name text NOT NULL,
  customer_email text NOT NULL, customer_phone text NOT NULL,
  service_id text NOT NULL REFERENCES services(id), starts_at timestamptz NOT NULL,
  service_ends_at timestamptz NOT NULL, occupied_until timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','declined','cancelled','completed','no-show')),
  customer_notes text NOT NULL DEFAULT '', owner_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(extract(epoch from service_ends_at)-extract(epoch from starts_at)=5400),
  CHECK(extract(epoch from occupied_until)-extract(epoch from starts_at)=6300)
);
CREATE INDEX IF NOT EXISTS appointments_start_idx ON appointments(starts_at);
CREATE INDEX IF NOT EXISTS appointments_status_idx ON appointments(status,starts_at);
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_no_overlap;
ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap EXCLUDE USING gist
  (tstzrange(starts_at,occupied_until,'[)') WITH &&) WHERE (status IN ('pending','confirmed'));
CREATE TABLE IF NOT EXISTS notification_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK(id=1), owner_email text NOT NULL DEFAULT 'remnantcutz@gmail.com',
  owner_phone text NOT NULL DEFAULT '', email_enabled boolean NOT NULL DEFAULT true, sms_enabled boolean NOT NULL DEFAULT false
);
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS owner_phone text NOT NULL DEFAULT '';
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS email_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS sms_enabled boolean NOT NULL DEFAULT false;
INSERT INTO notification_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS owner_push_subscriptions (
  id bigserial PRIMARY KEY,
  owner_id bigint NOT NULL REFERENCES owner_profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  subscription jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
