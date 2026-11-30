-- 0006: the slip design a user picked on /designs (layout is the existing default_layout).
-- Composite FKs keep the ids inside the user's own tenant; deleting the candidate or
-- format clears only that column (PG 15+ column list), never owner_id.

alter table slip_formats add constraint slip_formats_id_owner unique (id, owner_id);

alter table user_settings
  add column slip_candidate_id uuid,
  add column slip_format_id uuid,
  add constraint user_settings_slip_candidate
    foreign key (slip_candidate_id, owner_id) references candidates (id, owner_id)
    on delete set null (slip_candidate_id),
  add constraint user_settings_slip_format
    foreign key (slip_format_id, owner_id) references slip_formats (id, owner_id)
    on delete set null (slip_format_id);
