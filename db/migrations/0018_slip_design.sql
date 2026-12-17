-- 0018: a second slip design per list. 'classic' is the approved SlipCard (2 columns, QR code);
-- 'banner' puts the list's picture across the top of each slip: 6 per page as 3 columns × 2 rows
-- on A4 landscape, or 4 per page as 2 × 2 on A4 portrait (lib/slips/banner-layout). Existing
-- lists stay classic.

alter table voter_documents
  add column design text not null default 'classic' check (design in ('classic', 'banner'));
