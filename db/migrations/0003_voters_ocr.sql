-- 0003: OCR results are saved even when a field could not be read, flagged
-- needs_review, so the review screen can fix them. Format checks still apply
-- whenever a value is present.
alter table voters alter column name drop not null;
alter table voters alter column voter_no drop not null;
-- bbox is stored as fractions of the page (0..1), independent of render DPI.
alter table voters add constraint voters_bbox_shape check (
  jsonb_typeof(bbox) = 'object'
  and (bbox ? 'x') and (bbox ? 'y') and (bbox ? 'w') and (bbox ? 'h')
);
create index voters_owner_doc_page on voters (owner_id, document_id, page_no);
