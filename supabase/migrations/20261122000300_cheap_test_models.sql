-- Testing phase: run every agent on a very cheap model (about $0.03 per million input tokens and
-- $0.13 per million output tokens on OpenRouter). Switch agents back to stronger models in the
-- admin panel (or a later migration) before real customer use.

update public.agents set model = 'openai/gpt-oss-20b', updated_at = now();
