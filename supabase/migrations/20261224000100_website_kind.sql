-- A new enum value cannot be used in the transaction that adds it, so it has a migration of its own.
alter type public.agent_kind add value 'website';
