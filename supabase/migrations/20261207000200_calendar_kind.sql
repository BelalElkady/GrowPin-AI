-- The calendar writer is its own kind of agent: it answers with whole posts, in both languages.
-- A new enum value cannot be used in the transaction that adds it, so it is seeded in the next file.
alter type public.agent_kind add value if not exists 'calendar';
