-- 0025: how big and how bold each typed slip line prints (lib/slips/text-style).
-- user_settings.text_style is the user's remembered choice; a new list copies it, then keeps its
-- own copy in voter_documents.text_style, like the slip lines (0013). Each holds only what differs
-- from the defaults, per layout ({"classic6": {"line1": {"size": 34, "weight": 900}}, …}), so '{}'
-- prints exactly as before. The app validates the shape (styleBookSchema); here only that it is
-- a small JSON object.

alter table user_settings
  add column text_style jsonb not null default '{}'::jsonb
    check (jsonb_typeof(text_style) = 'object' and pg_column_size(text_style) < 4096);

alter table voter_documents
  add column text_style jsonb not null default '{}'::jsonb
    check (jsonb_typeof(text_style) = 'object' and pg_column_size(text_style) < 4096);
