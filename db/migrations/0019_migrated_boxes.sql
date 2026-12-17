-- 0019: a "মাইগ্রেট হয়েছে" box keeps its serial in the government list but is not a voter
-- (the voter moved away). The scan stores it for the order check; when the list passes, such
-- boxes are dropped and the voters numbered 1..n again, so nothing else ever sees them.
alter table voters add column migrated boolean not null default false;
