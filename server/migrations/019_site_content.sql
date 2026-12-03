-- 3 Dec 2026, after the meeting of 1 Dec: content editors run the homepage slides and the gallery themselves, and the
-- results-staff role goes (the organisers do not score the contests). Safe to run more than once.

-- Results staff: any such account becomes a disabled viewer, then the role is no longer allowed.
DELETE FROM sessions s USING accounts a WHERE s.account_id = a.id AND a.role = 'results_staff';
UPDATE accounts SET role = 'viewer', disabled_at = COALESCE(disabled_at, now()), updated_at = now() WHERE role = 'results_staff';
ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_role_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_role_check CHECK (role IN (
  'team_leader', 'participant', 'registration_admin', 'finance_admin', 'checkin_staff',
  'welfare_staff', 'content_editor', 'viewer', 'super_admin'
));

-- The homepage slides, in the order they show. A slide without its own picture shows the IOL 2027 artwork.
CREATE TABLE IF NOT EXISTS site_slides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  position integer NOT NULL DEFAULT 0,
  tag text,
  shown_date date,
  title text NOT NULL,
  body text,
  link_url text,
  link_label text,
  image_path text,
  image_type text,
  published boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The two slides the homepage had before, so it looks the same until an editor changes it.
INSERT INTO site_slides (position, tag, shown_date, title, body)
SELECT * FROM (VALUES
  (1, 'Registration', DATE '2027-01-18', 'Early bird registration opens', 'Fee information is released and the early bird registration period begins.'),
  (2, 'Registration', DATE '2027-03-12', 'Early bird registration closes', 'The early bird period ends. Regular registration runs from 13 March to 30 April 2027.')
) AS seed(position, tag, shown_date, title, body)
WHERE NOT EXISTS (SELECT 1 FROM site_slides);

-- Gallery photos (resized in the browser before upload, never cropped) and videos (a YouTube link).
CREATE TABLE IF NOT EXISTS gallery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('photo', 'video')),
  taken_on date NOT NULL,
  caption text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}',
  credit text,
  image_path text,
  thumb_path text,
  width integer,
  height integer,
  size_bytes integer,
  video_id text,
  published boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'video' OR (image_path IS NOT NULL AND thumb_path IS NOT NULL)),
  CHECK (kind = 'photo' OR video_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS gallery_items_taken_idx ON gallery_items (taken_on DESC, created_at DESC);
