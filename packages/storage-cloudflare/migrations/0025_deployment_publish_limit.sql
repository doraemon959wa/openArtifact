-- Optional instance-wide override for per-person publishes in any rolling 24 hours; NULL uses the default (300).
ALTER TABLE deployment_settings ADD COLUMN publishes_per_person_per_day INTEGER CHECK (publishes_per_person_per_day IS NULL OR publishes_per_person_per_day >= 1);
