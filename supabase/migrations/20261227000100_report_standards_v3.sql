-- Plans gain a list of activities (who does what, when, what it costs and what it should bring), and more
-- figures. How many a report needs is said in the worker's input ("WHAT THE REPORT MUST CARRY"), so these
-- prompts say what an activity is. Appended to each ACTIVE prompt as a new version: admin edits are kept
-- and the earlier version stays one click away. Added once: the block carries a marker.

do $migration$
declare
  _marker constant text := '--- REPORT STANDARDS v3 ---';
  _shared constant text := $b$

--- REPORT STANDARDS v3 ---
"activities" is the part of the plan people act on. It is empty for a content calendar; for any other work:
- One activity is one piece of work somebody can be asked to do, named in at most 15 words. "owner" is a role, never an invented person.
- "start_week" and "end_week" stay inside the plan's period.
- "cost" is what the whole activity costs from start to end, media spend included, in the project's currency as a three-letter code. It is 0 when it takes only the team's own time. "note" says how you worked it out.
- "kpi" is the one measure that shows it worked. "result" is what that measure should reach by the end: a number and its unit, tagged target or assumption with the reason in "note".
- When you cannot support a cost or a result, give value null, origin "unknown", and say in "note" what is needed. Never make up a figure to fill a field or to reach a count.
$b$;
  _specialist constant text := $b$- Break the work you propose into 4 to 8 activities. When the input gives the budget for the whole plan, leave room in it for the other specialists' work.
$b$;
  _writer constant text := $b$- Write ONE list for the whole plan. Two specialists proposing the same work make one activity, and its cost is counted once. Keep each figure's origin as you received it.
- The costs together must fit the budget given in the input: they are added up after you answer.
- Where "WHAT THE REPORT MUST CARRY" in the input gives numbers, they replace the counts of metrics and charts above.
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
    values (_key, _v, _body || _shared || case when _kind = 'consolidator' then _writer else _specialist end,
            'Report standards v3: activities with owners, weeks, costs and results');
    update public.agents set active_version = _v, updated_at = now() where key = _key;
  end loop;
end
$migration$;
