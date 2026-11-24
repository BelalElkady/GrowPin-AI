-- Charts and the roadmap are now drawn richly (grouped columns, stacked bars, donut with shares,
-- a winding-road roadmap), but they only look right when the model writes the data in the right
-- shape: categories as points, comparisons as series, and roadmap text in full sentences.
-- Appended to each ACTIVE prompt as a new version (admin edits are kept, the earlier version stays
-- one click away). Added once: the block carries a marker, so running this twice changes nothing.

do $migration$
declare
  _marker constant text := '--- REPORT STANDARDS v2 ---';
  _block constant text := $b$

--- REPORT STANDARDS v2 ---
How to shape charts and the roadmap so they draw well:
- In a chart, every point is a CATEGORY (a channel, a funnel stage, a month, a segment) and every series is ONE THING BEING COMPARED (for example "Baseline" and "Target", or two years). Never write one series per category with a single point each.
- Give at least one chart that compares two series (for example baseline vs target for the same stages or channels), and use a different chart type for each chart you return when the data allows it.
- Keep category labels short (one to three words). Put units and totals in the chart title.
- Roadmap: "workstream" is a short phase or stream name of at most four words. "item" is ONE complete sentence of at most 25 words that says what is delivered and what it achieves; never cut it off. "owner" is a role. List the items in the order the work happens, and spread start_week and end_week over the whole plan.
$b$;
  _key text;
  _body text;
  _v int;
begin
  for _key, _body in
    select a.key, pv.body
      from public.agents a
      join public.prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
     where a.key in ('strategy', 'paid_media', 'crm_automation', 'commercial', 'seo', 'content_social', 'b2b_sales', 'analytics', 'cro', 'creative', 'director_consolidate')
  loop
    if position(_marker in _body) > 0 then continue; end if;
    select coalesce(max(version), 0) + 1 into _v from public.prompt_versions where agent_key = _key;
    insert into public.prompt_versions (agent_key, version, body, note)
    values (_key, _v, _body || _block, 'Report standards v2: chart shape and readable roadmap items');
    update public.agents set active_version = _v, updated_at = now() where key = _key;
  end loop;
end
$migration$;
