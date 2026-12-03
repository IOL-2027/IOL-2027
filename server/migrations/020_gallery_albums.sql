-- Gallery albums (4 Dec 2026): content editors put each photo or video in one or more of the Gallery page's albums,
-- the eight days of the Olympiad (day-01 to day-08) and the three venues (hotel, kasetsart, chulalongkorn). An item in
-- no album shows under "From the organisers", by date. The API checks the album names.
ALTER TABLE gallery_items ADD COLUMN IF NOT EXISTS albums text[] NOT NULL DEFAULT '{}';

-- Until now an item dated 21-28 July 2027 went into that day's album by itself; keep those where they were.
UPDATE gallery_items
   SET albums = ARRAY['day-' || lpad((taken_on - DATE '2027-07-20')::text, 2, '0')]
 WHERE albums = '{}' AND taken_on BETWEEN DATE '2027-07-21' AND DATE '2027-07-28';
