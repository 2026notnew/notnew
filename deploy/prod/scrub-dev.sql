-- Run against the DEV copy only (never prod) after restoring a prod dump.
-- Removes what a developer machine should not hold: member emails, private message text,
-- feedback text, flag notes, and the tokens that let someone act as a member.
\set ON_ERROR_STOP on
begin;
update "User" set email = 'user-' || id || '@example.invalid';
update "Message" set body = '[private message removed]';
update "Feedback" set body = '[removed]', note = null;
update "Flag" set notes = null;
update "UserPreference" set "alertToken" = md5(random()::text || "userId"), "messageToken" = md5(random()::text || "userId")
  where true;
commit;
-- verification (must all be 0)
select 'users with a real-looking email' k, count(*) from "User" where email not like '%@example.invalid'
union all select 'messages with original text', count(*) from "Message" where body <> '[private message removed]'
union all select 'feedback with text', count(*) from "Feedback" where body <> '[removed]' or note is not null
union all select 'flags with notes', count(*) from "Flag" where notes is not null;
