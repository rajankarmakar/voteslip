-- 0017: the slimmed Settings page. The user's profile (name, phone, address) and the app's
-- language live on user_settings. The login email stays in Clerk and is never stored here.
-- All optional; the old digits / OCR-language / retention / slip-default columns keep their
-- values and defaults (they are just no longer on the Settings page).

alter table user_settings
  add column full_name text check (char_length(full_name) <= 100),
  add column phone text check (phone ~ '^\+?[0-9]{6,15}$'),
  add column address text check (char_length(address) <= 300),
  add column ui_lang text not null default 'bn' check (ui_lang in ('bn', 'en'));
