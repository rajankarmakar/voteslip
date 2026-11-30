-- 0004: why a voter row needs review (OCR flag codes, e.g. 'dob_mixed_digits'), shown on the review screen.
alter table voters add column review_reasons text[] not null default '{}'
  check (cardinality(review_reasons) <= 12);
