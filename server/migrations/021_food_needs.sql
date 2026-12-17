-- Food options (testers' feedback, 14 Dec 2026, and the meeting of 15 Dec 2026): religious and vegetarian diets and
-- the food allergies the kitchen must know about, so the list reads as needs rather than preferences. People who
-- ticked an option that is gone keep it in words: its name goes in front of their food details (what they wrote for
-- "Other" is there already). Gluten-free and lactose-free become "Other food allergy"; "No pork", "No beef" and
-- "Other" are dropped, so anyone left with nothing ticked is asked for their food again.
WITH old AS (
  SELECT id,
         ARRAY(SELECT x FROM unnest(diet) AS x WHERE x IN ('No pork', 'No beef', 'Gluten-free', 'Lactose-free')) AS gone,
         ARRAY(SELECT DISTINCT CASE WHEN x IN ('Gluten-free', 'Lactose-free') THEN 'Other food allergy' ELSE x END
                 FROM unnest(diet) AS x WHERE x NOT IN ('No pork', 'No beef', 'Other')) AS kept
    FROM members
   WHERE diet && ARRAY['No pork', 'No beef', 'Gluten-free', 'Lactose-free', 'Other']
)
UPDATE members m
   SET diet = old.kept,
       food_allergy_notes = NULLIF(concat_ws(' ', NULLIF(array_to_string(old.gone, ', '), '') || '.', NULLIF(btrim(m.food_allergy_notes), '')), ''),
       updated_at = now()
  FROM old
 WHERE m.id = old.id;
