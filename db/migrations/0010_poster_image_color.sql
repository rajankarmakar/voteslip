-- 0010: candidate photo + symbol on the poster in black & white (default, like the reference) or colour.
alter table slip_formats
  add column image_color text not null default 'bw' check (image_color in ('bw', 'color'));
