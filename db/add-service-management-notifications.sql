-- Add owner SMS destination and enable the owner notification controls.
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS owner_phone text NOT NULL DEFAULT '';
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS email_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS sms_enabled boolean NOT NULL DEFAULT false;
UPDATE notification_settings SET owner_email='remnantcutz@gmail.com', email_enabled=true WHERE id=1;
UPDATE owner_profiles SET email=lower(email), name='Jun' WHERE lower(email)='remnantcutz@gmail.com';
UPDATE business_settings SET barber_name='Jun', policy=replace(policy,'June','Jun') WHERE id=1;
