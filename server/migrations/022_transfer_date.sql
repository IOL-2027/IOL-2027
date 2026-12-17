-- The early bird rate goes by the day of the bank transfer, not the day its proof is uploaded (meeting of 15 Dec
-- 2026): the representative gives that day with the proof, and Finance checks it against the bank statement.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS transferred_on date;
