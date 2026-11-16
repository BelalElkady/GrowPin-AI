-- Future public objects must be granted explicitly; nothing leaks to anon/authenticated by default.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public;
-- Functions created outside the schema-scoped default (global PUBLIC execute):
alter default privileges revoke execute on functions from public;
