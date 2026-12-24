begin;
select plan(32);

-- Agents ----------------------------------------------------------------------------------------------
select results_eq($$ select key, kind::text from agents where key ~ '^(commercial|sales|bizdev)_(route|signoff|brief|combine)$' order by key $$,
  $$ values ('bizdev_brief', 'planner'), ('bizdev_combine', 'consolidator'), ('commercial_route', 'planner'),
            ('commercial_signoff', 'consolidator'), ('sales_brief', 'planner'), ('sales_combine', 'consolidator') $$, 'the managers plan and write');
select is((select count(*)::int from agents a join agents d on d.key = case a.kind when 'planner' then 'director_plan' else 'director_consolidate' end
            where a.key ~ '^(commercial|sales|bizdev)_(route|signoff|brief|combine)$' and (a.model, a.max_tokens, a.temperature) = (d.model, d.max_tokens, d.temperature)), 6, 'with the marketing manager''s model and limits');
select is((select count(*)::int from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version
            where a.key in ('commercial_signoff', 'sales_combine', 'bizdev_combine') and p.body like '%REPORT STANDARDS v1%REPORT STANDARDS v2%'), 3, 'those who write carry the report standards');
select matches((select name_en from agents where key = 'director_plan'), '^Marketing Manager', 'the Marketing Director is the Marketing Manager on screen');

-- Fixture ---------------------------------------------------------------------------------------------
create temp table fx as select
  tests.create_user('th-owner@x.com') as owner_a,
  tests.create_user('th-viewer@x.com') as viewer_a,
  '00000000-0000-0000-0000-0000000f4001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000fca31'::uuid as client_a;
create temp table ids (k text primary key, id uuid);
grant select on fx to authenticated, service_role;
grant all on ids to authenticated;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx union all select agency_a, viewer_a, 'viewer' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'A', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select client_a, viewer_a, agency_a from fx;
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 'test' from fx;
insert into client_facts(agency_id, client_id, field, source, contributed_by)
  select agency_a, client_a, f, 'missing', owner_a from fx, unnest(array['target', 'budget', 'currency']) f;

-- The flow a run starts with ---------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into ids select 'started', start_run((select client_a from fx), 'lead_gen_90', 'en', 'B', '{}');
insert into ids select 'calendar', start_run((select client_a from fx), 'content_calendar', 'en', 'B', '{}');
select is((select flow::int from runs where id = (select id from ids where k = 'started')), 2, 'a new run has managers');
select is((select flow::int from runs where id = (select id from ids where k = 'calendar')), 1, 'a calendar does not');
select throws_ok($$ update runs set flow = 1 $$, '42501', null, 'nobody changes it directly');
select tests.clear_authentication();
update runs set status = 'cancelled' where id in (select id from ids);

-- A finished run with two managers -----------------------------------------------------------------------
create function pg_temp.mk(_name text, _plan boolean default true) returns uuid language plpgsql as $$
declare _id uuid := gen_random_uuid(); _a uuid := '00000000-0000-0000-0000-0000000f4001'; _c uuid := '00000000-0000-0000-0000-0000000fca31';
begin
  insert into public.runs(id, agency_id, client_id, type_key, language, status, flow, plan, questions, answers, context_snapshot, result, qa_verdict, cost_ceiling_usd, finished_at)
  values (_id, _a, _c, 'custom', 'en', 'needs_revision', 2,
    case when _plan then '{"managers":["marketing","sales"],"questions":["Q?"],"steps":[
      {"agent":"strategy","by":"marketing","depends_on":[]},{"agent":"seo","by":"marketing","depends_on":[]},
      {"agent":"b2b_sales","by":"sales","depends_on":["strategy"]},{"agent":"commercial","by":"commercial","depends_on":["strategy","seo","b2b_sales"]}]}'::jsonb end,
    '["Q?"]', '["A"]', '{"version":1}', '{"narrative":"FINAL","data":{}}', 'needs_revision', 2, now());
  insert into public.run_steps(run_id, agency_id, client_id, step_key, agent_key, depends_on, status, attempt, narrative, data)
  select _id, _a, _c, v.k, v.a, v.d::text[], 'completed', 1, upper(v.k), '{}'
    from (values ('plan', 'commercial_route', '{}'), ('brief:marketing', 'director_plan', '{}'), ('brief:sales', 'sales_brief', '{}'),
      ('spec:strategy', 'strategy', '{}'), ('spec:seo', 'seo', '{}'), ('spec:b2b_sales', 'b2b_sales', '{strategy}'),
      ('spec:commercial', 'commercial', '{strategy,seo,b2b_sales}'),
      ('combine:marketing', 'director_consolidate', '{}'), ('combine:sales', 'sales_combine', '{}'),
      ('consolidate', 'commercial_signoff', '{}'), ('qa', 'qa_reviewer', '{}'), ('consolidate_r1', 'commercial_signoff', '{}'), ('qa_r1', 'qa_reviewer', '{}')) v(k, a, d);
  insert into ids values (_name, _id);
  return _id;
end $$;
create function pg_temp.queued(_name text) returns text language sql as $$
  select string_agg(s.step_key, ' ' order by s.step_key) from public.run_steps s where s.run_id = (select id from ids where k = _name) and s.status = 'queued' $$;
create function pg_temp.kept(_name text) returns text language sql as $$
  select string_agg(s.step_key, ' ' order by s.step_key) from public.run_steps s where s.run_id = (select id from ids where k = _name) and s.status = 'completed' $$;
select pg_temp.mk(n) from unnest(array['seo', 'strategy', 'combine', 'brief', 'plan', 'broken']) n;
select pg_temp.mk('unplanned', false);

-- Re-runs -----------------------------------------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select rerun_run_from((select id from ids where k = 'seo'), 'brief:sales') $$, 'P0001', 'GP:not_allowed', 'a viewer cannot re-run a brief');
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select rerun_run_from((select id from ids where k = 'seo'), 'brief:bizdev') $$, 'P0001', 'GP:invalid_input', 'a manager that is not in the run');
select throws_ok($$ select rerun_run_from((select id from ids where k = 'seo'), 'brief:commercial') $$, 'P0001', 'GP:invalid_input', 'the consultant has no manager');

select lives_ok($$ select rerun_run_from((select id from ids where k = 'seo'), 'spec:seo') $$, 'from a specialist');
select tests.clear_authentication();
select is(pg_temp.queued('seo'), 'combine:marketing consolidate qa spec:commercial spec:seo', 'its own manager, the consultant and the final report follow');
select is(pg_temp.kept('seo'), 'brief:marketing brief:sales combine:sales plan spec:b2b_sales spec:strategy', 'the other department is kept, the old revision is gone');

select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select id from ids where k = 'strategy'), 'spec:strategy') $$, 'from a specialist another department waits for');
select tests.clear_authentication();
select is(pg_temp.queued('strategy'), 'combine:marketing combine:sales consolidate qa spec:b2b_sales spec:commercial spec:strategy', 'both departments follow');

select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select id from ids where k = 'combine'), 'combine:sales') $$, 'from a department report');
select tests.clear_authentication();
select is(pg_temp.queued('combine'), 'combine:sales consolidate qa', 'the final report and its check follow');
select ok((select plan is not null and answers is not null from runs where id = (select id from ids where k = 'combine')), 'the plan and the answers stay');

update run_steps set status = 'failed', error_code = 'upstream' where run_id = (select id from ids where k = 'brief') and step_key = 'brief:marketing';
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select id from ids where k = 'brief'), 'brief:sales') $$, 'from a brief');
select tests.clear_authentication();
select is(pg_temp.queued('brief'), 'brief:marketing brief:sales', 'with any brief that had failed');
select is(pg_temp.kept('brief'), 'plan', 'and nothing after the briefs is left');
select results_eq($$ select plan is null, questions is null, answers is null, context_snapshot is null, result is null from runs where id = (select id from ids where k = 'brief') $$,
  $$ values (true, true, true, false, true) $$, 'the merged plan and its questions are made again, from the same client data');

select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select id from ids where k = 'plan'), 'plan') $$, 'from the direction');
select tests.clear_authentication();
select is((select string_agg(step_key || ' ' || status::text, ',') from run_steps where run_id = (select id from ids where k = 'plan')), 'plan queued', 'everything starts again');
select is((select flow::int from runs where id = (select id from ids where k = 'plan')), 2, 'on the same flow');

update run_steps set status = 'failed' where run_id = (select id from ids where k = 'broken') and step_key = 'combine:sales';
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select rerun_run_from((select id from ids where k = 'broken'), 'consolidate') $$, 'P0001', 'GP:previous_step_incomplete', 'the final report needs every department');
select lives_ok($$ select rerun_run_from((select id from ids where k = 'broken'), 'combine:marketing') $$, 'a department report needs only its own specialists');
select throws_ok($$ select rerun_run_from((select id from ids where k = 'unplanned'), 'consolidate') $$, 'P0001', 'GP:previous_step_incomplete', 'nothing after the briefs runs before they are one plan');
select tests.clear_authentication();

-- The shared report ---------------------------------------------------------------------------------------
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'A', '#112233', '#445566' from fx on conflict do nothing;
insert into share_links(run_id, agency_id, client_id, version, include_appendices, token, created_by)
  select pg_temp.mk('shared'), agency_a, client_a, 1, true, repeat('a', 64), owner_a from fx;
select tests.authenticate_anon();
select is((select string_agg(x ->> 'agent', ' ' order by n) from jsonb_array_elements(get_shared_report(repeat('a', 64)) -> 'appendices') with ordinality e(x, n)),
  'marketing_manager sales_manager b2b_sales commercial seo strategy', 'the departments'' parts come first, then the specialists');
select ok(get_shared_report(repeat('a', 64))::text not like '%BRIEF:%' and get_shared_report(repeat('a', 64))::text not like '%commercial_route%', 'the briefs and the direction are not shared');
select tests.clear_authentication();

-- The checks a run must pass to be completed are unchanged ---------------------------------------------------
insert into ids select 'open', gen_random_uuid();
insert into runs(id, agency_id, client_id, type_key, language, status, flow, cost_ceiling_usd) select (select id from ids where k = 'open'), agency_a, client_a, 'custom', 'en', 'running', 2, 2 from fx;
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status) select (select id from ids where k = 'open'), agency_a, client_a, 'consolidate', 'commercial_signoff', 'completed' from fx;
select throws_ok($$ update runs set status = 'completed', qa_verdict = 'pass' where id = (select id from ids where k = 'open') $$, 'P0001', 'GP:invalid_input', 'the Commercial Director''s signature does not replace the quality check');
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status) select (select id from ids where k = 'open'), agency_a, client_a, 'qa', 'qa_reviewer', 'completed' from fx;
select lives_ok($$ update runs set status = 'completed', qa_verdict = 'pass' where id = (select id from ids where k = 'open') $$, 'a checked run completes');

select * from finish();
rollback;
