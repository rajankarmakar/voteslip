-- 0020: each list chooses its sheet's orientation, A4 portrait or landscape, for either design
-- (lib/slips/sheet). Existing lists keep the orientation they always printed in: the banner
-- design at 4 per page was portrait, everything else landscape.

alter table voter_documents
  add column orientation text not null default 'landscape' check (orientation in ('landscape', 'portrait'));

update voter_documents set orientation = 'portrait' where design = 'banner' and per_page = 4;
