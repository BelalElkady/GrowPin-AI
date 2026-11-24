-- Reports were walls of text with few figures and no graphics. Specialists and the consolidation
-- now get a short block of report standards appended to their ACTIVE prompt, as a new version, so
-- any edits made in the admin panel are kept and the earlier version stays one click away.
-- The block is added once (it carries a marker), so running this twice changes nothing.

do $migration$
declare
  _marker constant text := '--- REPORT STANDARDS v1 ---';
  _specialists constant text := $b$

--- REPORT STANDARDS v1 ---
Always apply these on top of everything above:
- Be short. The narrative is at most about 350 words: a two-sentence summary of your recommendation first, then short sections with Markdown headings and bullets. No long paragraphs, no filler, no repeated advice.
- Numbers first. Return at least 3 metrics and at least 1 chart in "data". Charts use real numbers from the client's data, or targets, assumptions and benchmarks that are labelled as such.
- Pick the chart that fits: "funnel" for stages (visitors, leads, bookings), "bar" to compare channels or budgets, "stacked_bar" for a split over time, "line" for a trend over weeks or months, "donut" for shares of a whole, "table" for a compact comparison or plan.
- Add a roadmap of 3 to 6 items (with start_week and end_week) when your work has steps over time. For content work, add a calendar of dated entries instead.
- Never leave "data" empty. If you lack numbers, give "unknown" metrics that say exactly what data is needed, and chart the structure you do know (for example the planned budget split as targets).
$b$;
  _director constant text := $b$

--- REPORT STANDARDS v1 ---
Always apply these on top of everything above:
- The narrative is at most about 300 words: an executive summary first (three sentences: what to do, why, and the expected result), then three to five short sections with Markdown headings and bullets. Never a wall of text.
- "data" must carry 3 to 4 headline metrics, 2 to 3 charts, and the roadmap (or the calendar for a content deliverable), taken from the specialists' data. Do not return empty arrays when the specialists gave figures.
- Pick the chart that fits: funnel for stages, bar to compare, stacked_bar for a split over time, line for a trend, donut for shares, table for a compact comparison.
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
    values (_key, _v, _body || case when _key = 'director_consolidate' then _director else _specialists end,
            'Report standards: short narrative, figures and charts in every answer');
    update public.agents set active_version = _v, updated_at = now() where key = _key;
  end loop;
end
$migration$;
