-- 0015: the slip text starts filled in with the approved design's sample text (artifact
-- R2fjGHWRua6CfDbNkMydNQ), so the home form's fields are never blank; the user changes them.
-- Keep in step with DEFAULT_SLIP_TEXT (lib/validation/slip.ts).

alter table user_settings
  alter column slip_line1 set default 'আসন্ন ত্রয়োদশ জাতীয় সংসদ নির্বাচন-২০২৬',
  alter column slip_line2 set default 'কুমিল্লা-০৭ (চান্দিনা) আসন',
  alter column slip_footer set default 'কম্পিউটার ভিশন ট্রেড — ০১৮৯৪৮৯২১৬৪';

-- Settings saved before this, whose slip text was never typed (all three lines blank).
update user_settings
  set slip_line1 = 'আসন্ন ত্রয়োদশ জাতীয় সংসদ নির্বাচন-২০২৬',
      slip_line2 = 'কুমিল্লা-০৭ (চান্দিনা) আসন',
      slip_footer = 'কম্পিউটার ভিশন ট্রেড — ০১৮৯৪৮৯২১৬৪'
  where slip_line1 = '' and slip_line2 = '' and slip_footer = '';
