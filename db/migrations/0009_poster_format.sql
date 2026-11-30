-- 0009: slip formats become the campaign poster's texts (components/Poster.tsx).
-- Existing formats keep their header/footer text where it maps; other fields get the defaults.

alter table slip_formats
  add column line1 text check (char_length(line1) <= 80),
  add column line2 text check (char_length(line2) <= 100),
  add column post_title text check (char_length(post_title) <= 40),
  add column candidacy text check (char_length(candidacy) <= 60),
  add column slogan text check (char_length(slogan) <= 150),
  add column symbol_left text check (char_length(symbol_left) <= 30),
  add column symbol_right text check (char_length(symbol_right) <= 30),
  add column badge text check (char_length(badge) <= 20),
  add column call_to_action text check (char_length(call_to_action) <= 80),
  add column footer text check (char_length(footer) <= 80);

update slip_formats set
  line1 = coalesce(header1, 'বিসমিল্লাহির রাহমানির রাহিম'),
  line2 = coalesce(header2, 'আসন্ন ০১ নং ইউনিয়ন পরিষদ নির্বাচনে'),
  post_title = 'চেয়ারম্যান',
  candidacy = 'পদপ্রার্থী (স্বতন্ত্র)',
  slogan = E'মাদক,\nসন্ত্রাস, চাঁদাবাজ ও\nসন্ত্রাস মুক্ত সমাজ গড়তে',
  symbol_left = 'মাছ, মার্কায়',
  symbol_right = 'ভোট দিন',
  badge = 'ভাই কে',
  call_to_action = 'মাছ মার্কায় ভোট দিয়ে জয় যুক্ত করুন',
  footer = coalesce(footer1, 'প্রচারে: ০১ নং আসনের সর্বস্তরের জনগণ');

alter table slip_formats
  drop column header1, drop column header2,
  drop column body1, drop column body2, drop column body3,
  drop column footer1, drop column footer2;
