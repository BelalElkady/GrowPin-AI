-- Go-to-market strategies follow a playbook for how the client sells: to companies, to consumers or to
-- both. The worker picks it from business_model (src/lib/runs/playbook.ts) and holds the playbooks
-- (src/worker/core/playbooks.ts).

-- Projects made before the guided setup may not have said how they sell.
update public.deliverable_types
   set required_inputs = array_prepend('business_model', required_inputs), updated_at = now()
 where key = 'go_to_market' and not ('business_model' = any (required_inputs));

-- A client that sells to both needs up to nine specialists and three managers.
create or replace function private.run_cost_ceiling_usd(_type text) returns numeric
language sql immutable set search_path = '' as $$
  select case when _type in ('content_calendar', 'go_to_market') then 4::numeric else private.default_run_cost_ceiling_usd() end
$$;

-- The standards limit how long an answer is. A playbook asks for more, so its limits apply when there is
-- one. Appended to each ACTIVE prompt as a new version: admin edits are kept and the earlier version stays
-- one click away. Added once: the block carries a marker.
do $migration$
declare
  _marker constant text := '--- REPORT STANDARDS v4 ---';
  _specialist constant text := $b$

--- REPORT STANDARDS v4 ---
Only when the input has a "GO-TO-MARKET PLAYBOOK" with your part: cover each of its points, and the narrative may be up to about 700 words. Tables and short bullets, never padding.
$b$;
  _writer constant text := $b$

--- REPORT STANDARDS v4 ---
Only when the input has a "GO-TO-MARKET PLAYBOOK": where it gives you your part, cover each of its points in up to about 700 words. Where it gives "REPORT SECTIONS", those headings, their order and their length replace the number of sections and the word limit above.
$b$;
  _key text;
  _kind public.agent_kind;
  _body text;
  _v int;
begin
  for _key, _kind, _body in
    select a.key, a.kind, pv.body
      from public.agents a
      join public.prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
     where a.kind in ('specialist', 'consolidator')
  loop
    if position(_marker in _body) > 0 then continue; end if;
    select coalesce(max(version), 0) + 1 into _v from public.prompt_versions where agent_key = _key;
    insert into public.prompt_versions (agent_key, version, body, note)
    values (_key, _v, _body || case when _kind = 'consolidator' then _writer else _specialist end,
            'Report standards v4: room for a go-to-market playbook');
    update public.agents set active_version = _v, updated_at = now() where key = _key;
  end loop;
end
$migration$;
