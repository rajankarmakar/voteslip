-- 0018: a second slip design per list. 'classic' is the approved SlipCard (2 columns, QR code);
-- 'banner' puts the list's picture across the top of each slip, 3 columns × 2 rows, always
-- 6 per page (lib/pdf/slip.ts). Existing lists stay classic.

alter table voter_documents
  add column design text not null default 'classic' check (design in ('classic', 'banner')),
  add constraint voter_documents_banner_six check (design <> 'banner' or per_page = 6);
