-- 0002: original file name, for display only (storage keys are always server-generated).
alter table voter_documents add column file_name text check (char_length(file_name) <= 200);
