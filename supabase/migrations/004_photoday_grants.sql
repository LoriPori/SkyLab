-- Explicit grants — service_role must be able to read/write everything.
-- RLS still applies to anon/authenticated; service_role bypasses RLS.

grant usage on schema public to anon, authenticated, service_role;

grant all on table photos           to service_role;
grant all on table daily_photos     to service_role;
grant all on table photo_reports    to service_role;
grant all on table moderation_log   to service_role;
grant all on table wikimedia_cache  to service_role;
grant all on table photoday_users   to service_role;

grant usage, select on sequence moderation_log_id_seq to service_role;

-- Sanity check: run this in SQL Editor afterwards, must return 6 rows:
--   select table_name, privilege_type
--     from information_schema.table_privileges
--    where grantee = 'service_role'
--      and table_name in ('photos','daily_photos','photo_reports','moderation_log','wikimedia_cache','photoday_users');