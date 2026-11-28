-- Which messages show the contest's banner picture: 'welcome' (the channel list),
-- 'intro' (after the channel check) and 'progress' (the link card). All by default.
ALTER TABLE contests ADD COLUMN banner_messages text[] NOT NULL DEFAULT '{welcome,intro,progress}';
