-- Which flight a pickup was planned for (1 Jan 2027). A traveller can change their flight until the travel deadline;
-- without this, the old pickup time stayed on the new flight and was emailed again as if it were right.
ALTER TABLE travel_records ADD COLUMN IF NOT EXISTS loc_planned_for text;
-- Pickups planned before this column existed are taken to fit their flight as it is today.
UPDATE travel_records tr SET loc_planned_for = concat_ws('|', tr.transport, tr.travel_point, tr.flight_service_number, tr.local_date, tr.local_time)
  WHERE tr.loc_planned_for IS NULL AND tr.loc_pickup_time IS NOT NULL;
