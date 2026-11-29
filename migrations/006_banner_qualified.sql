-- The "you qualified" message can show the banner too ('qualified'). On by default, and
-- turned on for existing contests; each contest can untick it in the panel.
ALTER TABLE contests ALTER COLUMN banner_messages SET DEFAULT '{welcome,intro,progress,qualified}';
UPDATE contests SET banner_messages = array_append(banner_messages, 'qualified')
 WHERE NOT ('qualified' = ANY (banner_messages));
