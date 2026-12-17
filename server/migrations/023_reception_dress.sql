-- What each person wears to the royal reception at the opening ceremony (meeting of 15 Dec 2026): one of business
-- attire, national dress or the IOL 2027 jacket, and the jacket's size for those who choose it.
ALTER TABLE members ADD COLUMN IF NOT EXISTS reception_dress text;
ALTER TABLE members ADD COLUMN IF NOT EXISTS jacket_size text;
