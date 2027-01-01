-- "I currently live in Thailand" (the user, 1 Jan 2027), asked of a jury member, their observer and a volunteer in
-- Travel. The organisers' pickup is from the airport only, so someone who lives here comes on their own, and the rest
-- of Travel is not asked.
ALTER TABLE members ADD COLUMN IF NOT EXISTS lives_in_thailand boolean NOT NULL DEFAULT false;

-- Someone registering themselves has one record of their own. Since 1 Jan 2027 it is made when Your details is first
-- saved, and two saves at once must not make two.
CREATE UNIQUE INDEX IF NOT EXISTS members_own_record_idx ON members (delegation_id) WHERE role IN ('jury', 'volunteer');
