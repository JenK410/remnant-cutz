-- Apply once to an existing booking database when enabling owner-configurable
-- appointment duration and reset-buffer values.
ALTER TABLE business_settings DROP CONSTRAINT IF EXISTS business_settings_appointment_duration_check;
ALTER TABLE business_settings DROP CONSTRAINT IF EXISTS business_settings_buffer_minutes_check;
ALTER TABLE business_settings ADD CONSTRAINT business_settings_appointment_duration_check
  CHECK (appointment_duration BETWEEN 15 AND 240);
ALTER TABLE business_settings ADD CONSTRAINT business_settings_buffer_minutes_check
  CHECK (buffer_minutes BETWEEN 0 AND 120);

-- Appointment durations and buffers are stored from the booking-time settings;
-- fixed 90/105-minute checks would reject otherwise valid customized bookings.
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_check;
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_check1;
