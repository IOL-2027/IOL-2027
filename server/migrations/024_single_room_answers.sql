-- Single-room answers never given (feedback of 17 Dec 2026). A registration could make its invoice and send the
-- proof before saving Team and observers; the proof locks the answers, so the Team Leaders and observers stayed
-- "Not chosen yet" in People with no way to answer, and Submit asked for them. The invoice charged no single room,
-- so a missing answer is "no" for those registrations. From now on the invoice waits for the first step.
WITH locked AS (
  SELECT d.id,
    greatest(CASE WHEN d.kind = 'country' THEN d.number_of_teams ELSE 1 END,
             (SELECT count(*) FROM members m WHERE m.delegation_id = d.id AND m.role IN ('team_leader', 'jury', 'volunteer'))::int,
             jsonb_array_length(coalesce(d.single_rooms -> 'teamLeaders', '[]'::jsonb))) AS leaders,
    greatest(d.number_of_observers,
             (SELECT count(*) FROM members m WHERE m.delegation_id = d.id AND m.role = 'observer')::int,
             jsonb_array_length(coalesce(d.single_rooms -> 'observers', '[]'::jsonb))) AS observers
  FROM delegations d
  WHERE EXISTS (SELECT 1 FROM payments p WHERE p.delegation_id = d.id AND p.status IN ('awaiting_review', 'approved', 'rejected'))
)
UPDATE delegations d
SET single_rooms = d.single_rooms
  || jsonb_build_object('teamLeaders', (SELECT coalesce(jsonb_agg(coalesce(d.single_rooms -> 'teamLeaders' -> i, 'false'::jsonb) ORDER BY i), '[]'::jsonb)
                                          FROM generate_series(0, l.leaders - 1) AS i))
  || jsonb_build_object('observers', (SELECT coalesce(jsonb_agg(coalesce(d.single_rooms -> 'observers' -> i, 'false'::jsonb) ORDER BY i), '[]'::jsonb)
                                        FROM generate_series(0, l.observers - 1) AS i)),
    updated_at = now()
FROM locked l
WHERE l.id = d.id
  AND (jsonb_array_length(coalesce(d.single_rooms -> 'teamLeaders', '[]'::jsonb)) < l.leaders
    OR jsonb_array_length(coalesce(d.single_rooms -> 'observers', '[]'::jsonb)) < l.observers);

-- The people follow their registration's answers, as the server's syncSingleRooms does.
UPDATE members m
SET room_type_preference = 'shared', updated_at = now()
WHERE m.room_type_preference IS NULL
  AND m.role IN ('team_leader', 'observer', 'jury', 'volunteer')
  AND EXISTS (SELECT 1 FROM payments p WHERE p.delegation_id = m.delegation_id AND p.status IN ('awaiting_review', 'approved', 'rejected'));
