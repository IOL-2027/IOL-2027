-- The website's Jury and Volunteers pages show people (1 Jan 2027). Staff add each one in the back office: someone who
-- registered in the portal comes with their name and photo, anyone else is typed in. The page's own text can be changed
-- there too. Safe to run more than once.
CREATE TABLE IF NOT EXISTS site_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page text NOT NULL CHECK (page IN ('jury', 'volunteers')),
  position integer NOT NULL DEFAULT 0,
  -- Whose registration this came from. The consent ticked there decides whether the person may be shown, and someone
  -- whose registration is gone is no longer shown (from_registration stays true when member_id empties).
  member_id uuid REFERENCES members(id) ON DELETE SET NULL,
  from_registration boolean NOT NULL DEFAULT false,
  name text NOT NULL,
  role text,
  country text,
  about text,
  -- The website's own copy of the photo, so the private upload is never served to the public.
  photo_path text,
  photo_type text,
  -- The upload the photo was copied from, to tell staff when the person has sent a newer one.
  source_attachment_id uuid,
  published boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS site_people_member_idx ON site_people (page, member_id) WHERE member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS site_people_page_idx ON site_people (page, position, created_at);

-- A page's text once staff have changed it. With no row, the website shows the text it was built with.
CREATE TABLE IF NOT EXISTS site_page_texts (
  page text PRIMARY KEY CHECK (page IN ('jury', 'volunteers')),
  intro text NOT NULL,
  sections jsonb NOT NULL DEFAULT '[]',
  updated_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
