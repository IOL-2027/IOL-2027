-- The fee table of 24 Dec 2026 replaces the one of 19 Aug 2026. Only where the saved table is still exactly the old one:
-- rates Finance has changed by hand since are left alone. Invoices not paid yet follow when the fees are next saved in
-- the back office (Fees and invoice).
UPDATE settings
SET value = jsonb_set(value, '{teamFees}', '{
  "early_bird": {"previous_host": [1840, 3680], "accredited": [2070, 4140], "non_accredited": [4140]},
  "normal": {"previous_host": [2070, 4140], "accredited": [2300, 4600], "non_accredited": [4600]}
}'::jsonb), updated_at = now()
WHERE key = 'fees' AND value->'teamFees' = '{
  "early_bird": {"previous_host": [2200, 4400], "accredited": [2475, 4950], "non_accredited": [4950]},
  "normal": {"previous_host": [2475, 4950], "accredited": [2750, 5500], "non_accredited": [5500]}
}'::jsonb;
