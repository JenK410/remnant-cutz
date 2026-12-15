-- Add owner SMS destination and enable the owner notification controls.
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS owner_phone text NOT NULL DEFAULT '';
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS email_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS sms_enabled boolean NOT NULL DEFAULT false;
UPDATE notification_settings SET owner_email='Remnantcutz@gmail.com', email_enabled=true WHERE id=1;
