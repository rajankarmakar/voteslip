-- 0012: voters are boxes, not text. The slip shows the government's own box, copied unchanged,
-- so no voter detail is read or stored any more: a voter row is the box's position (page +
-- fractions), its serial (from position), and the serial OCR read on the box (the order check).
-- Text already stored (names, numbers, addresses…) is dropped with its columns.

alter table voters
  drop column name,
  drop column voter_no,
  drop column father,
  drop column mother,
  drop column profession,
  drop column dob,
  drop column address,
  drop column ocr_confidence,
  drop column needs_review, -- also drops voters_owner_review
  drop column reviewed,
  drop column review_reasons,
  add column read_serial int check (read_serial between 1 and 1000000);

-- A list whose boxes cannot be trusted (missing, extra, out of order, total mismatch) is
-- 'failed' with a reason, and never printed. 'reviewed' (the old review step) is retired.
alter type doc_status add value if not exists 'failed';
update voter_documents set status = 'ocr_done' where status = 'reviewed';
alter table voter_documents add column problem text check (char_length(problem) <= 2000);
