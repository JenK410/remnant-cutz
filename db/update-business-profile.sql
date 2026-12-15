-- Apply once to an existing Remnant Cutz database to set the prices and split shifts supplied by the owner.
ALTER TABLE business_hours ADD COLUMN IF NOT EXISTS second_opening_time time;
ALTER TABLE business_hours ADD COLUMN IF NOT EXISTS second_closing_time time;
ALTER TABLE business_hours DROP CONSTRAINT IF EXISTS business_hours_second_pair;
ALTER TABLE business_hours ADD CONSTRAINT business_hours_second_pair CHECK (
  (second_opening_time IS NULL AND second_closing_time IS NULL) OR
  (is_open AND second_opening_time IS NOT NULL AND second_closing_time IS NOT NULL AND second_closing_time>second_opening_time AND second_opening_time>=closing_time)
);
UPDATE services SET starting_price=65 WHERE id='haircut-beard';
UPDATE services SET starting_price=55 WHERE id='bald-beard';
UPDATE services SET starting_price=50 WHERE id='cutz';
INSERT INTO business_hours(day_of_week,is_open,opening_time,closing_time,second_opening_time,second_closing_time) VALUES
 (0,true,'08:00','14:00',NULL,NULL),(1,true,'10:00','14:00','15:00','19:00'),
 (2,false,NULL,NULL,NULL,NULL),(3,true,'10:00','14:00','15:00','19:30'),
 (4,true,'09:00','14:00','15:00','21:00'),(5,true,'09:00','14:00','15:00','22:00'),
 (6,false,NULL,NULL,NULL,NULL)
ON CONFLICT(day_of_week) DO UPDATE SET is_open=EXCLUDED.is_open,opening_time=EXCLUDED.opening_time,
 closing_time=EXCLUDED.closing_time,second_opening_time=EXCLUDED.second_opening_time,second_closing_time=EXCLUDED.second_closing_time;
