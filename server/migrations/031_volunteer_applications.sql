-- Volunteers apply with a form on the website instead of by email (meeting of 24 Dec 2026). The organisers download the
-- applications for the people who choose; whoever is chosen then gets the volunteer code and registers in the portal.
CREATE TABLE IF NOT EXISTS volunteer_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number integer GENERATED ALWAYS AS IDENTITY,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  country text NOT NULL,
  -- On 21 July 2027, the arrival day: volunteers are 20 or over then.
  age_on_arrival integer NOT NULL,
  -- University or workplace; left blank by those who have neither.
  organisation text,
  languages text NOT NULL,
  -- The days of July 2027 they can help, 21 to 28.
  available_days integer[] NOT NULL,
  about text,
  cv_path text NOT NULL,
  cv_filename text NOT NULL,
  cv_size integer NOT NULL,
  -- Their answers as a PDF, made when they apply, so that downloading everyone's stays quick.
  application_path text NOT NULL,
  -- Who sent it, hashed, only to stop one sender filling the list.
  sender_hash text,
  -- Set when the same email applies again: the newest application counts, and the earlier one is kept but not listed.
  replaced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS volunteer_applications_email ON volunteer_applications (lower(email));
CREATE INDEX IF NOT EXISTS volunteer_applications_created ON volunteer_applications (created_at);
