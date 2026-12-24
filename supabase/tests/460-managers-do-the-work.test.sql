begin;
select plan(24);

-- The agents ---------------------------------------------------------------------------------------------
select is((select count(*)::int from agents where key in ('sales_enablement', 'partnerships') and not active), 2, 'the two agents are switched off');
select is((select count(*)::int from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version where a.key in ('sales_enablement', 'partnerships')), 2, 'and keep their prompts for older runs');
select is((select count(*)::int from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version
            where a.key in ('sales_brief', 'bizdev_brief', 'sales_combine', 'bizdev_combine') and p.body like '%--- OWN WORK v1 ---%'), 4, 'the managers are told to do the work');
select is((select count(*)::int from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version
            where (a.key = 'sales_combine' and p.body like '%the reply to each common objection%Never write a testimonial%')
               or (a.key = 'bizdev_combine' and p.body like '%three to five partner types%Never present anyone as interested%')), 2, 'with the craft and the honesty rules of each');
select is((select count(*)::int from prompt_versions where agent_key in ('sales_combine', 'bizdev_combine') and body not like '%OWN WORK v1%' and version = 1), 2, 'and the earlier versions are kept');
select is_empty($$ select a.key from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version
                    where a.active and p.body ~ '(Sales Enablement|Partnerships)' $$, 'no working agent names the old roles');

-- The deliverables -----------------------------------------------------------------------------------------
select results_eq($$ select key, managers from deliverable_types where managers <> '{}' order by sort_order $$,
  $$ values ('sales_enablement', '{sales}'::text[]), ('business_development', '{bizdev}') $$, 'two deliverables name their manager');
select is_empty($$ select key from deliverable_types where core_agents || optional_agents && '{sales_enablement,partnerships}'::text[] $$, 'none names the old agents');
select throws_ok($$ update deliverable_types set managers = '{finance}' where key = 'custom' $$, '23514', null, 'a manager must exist');

-- Teams -------------------------------------------------------------------------------------------------------
select is(private.without_agents('{commercial,partnerships,seo,sales_enablement}', '{sales_enablement,partnerships}'), '{commercial,seo}'::text[], 'the old agents leave a team, in order');
select is(private.without_agents('{commercial,partnerships}', '{sales_enablement,partnerships}'), '{commercial}'::text[], 'which may leave only the consultant');
create temp table fx as select
  tests.create_user('mw-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-0000000f4601'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000fca61'::uuid as client_a;
create temp table ids (k text primary key, id uuid);
grant select on fx to authenticated;
grant all on ids to authenticated;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'A', owner_a from fx;
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 'test' from fx;
insert into client_facts(agency_id, client_id, field, source, contributed_by)
  select agency_a, client_a, f, 'missing', owner_a from fx, unnest(array['plan_period', 'target', 'budget', 'currency', 'sales_cycle', 'sales_process']) f;
select lives_ok($$ update clients set team = '{commercial}' where id = (select client_a from fx) $$, 'such a team is kept');
select throws_ok($$ update clients set team = '{}' where id = (select client_a from fx) $$, '23514', null, 'an empty one is not');

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select set_project_team((select client_a from fx), '{partnerships}') $$, 'P0001', 'GP:invalid_input', 'the old agents cannot be chosen again');
select set_project_team((select client_a from fx), '{strategy}');
insert into ids select 'kit', start_run((select client_a from fx), 'sales_enablement', 'en', '', '{}');
insert into ids select 'bd', start_run((select client_a from fx), 'business_development', 'en', '', '{}');
select is((select count(*)::int from ids), 2, 'a small team can make both: their managers join by themselves');
select tests.clear_authentication();
update runs set status = 'cancelled' where id in (select id from ids);

-- Re-runs ------------------------------------------------------------------------------------------------------
create function pg_temp.mk(_name text, _hands_on jsonb) returns void language plpgsql as $$
declare _id uuid := gen_random_uuid(); _a uuid := '00000000-0000-0000-0000-0000000f4601'; _c uuid := '00000000-0000-0000-0000-0000000fca61';
begin
  insert into public.runs(id, agency_id, client_id, type_key, language, status, flow, plan, context_snapshot, result, qa_verdict, cost_ceiling_usd, finished_at)
  values (_id, _a, _c, 'custom', 'en', 'needs_revision', 2, '{"managers":["marketing","bizdev"],"questions":[],"steps":[
      {"agent":"seo","by":"marketing","depends_on":[]},{"agent":"commercial","by":"commercial","depends_on":["seo"]}]}'::jsonb || _hands_on,
    '{"version":1}', '{"narrative":"FINAL","data":{}}', 'needs_revision', 2, now());
  insert into public.run_steps(run_id, agency_id, client_id, step_key, agent_key, depends_on, status, attempt, narrative, data)
  select _id, _a, _c, v.k, v.a, v.d::text[], 'completed', 1, upper(v.k), '{}'
    from (values ('plan', 'commercial_route', '{}'), ('brief:marketing', 'director_plan', '{}'), ('brief:bizdev', 'bizdev_brief', '{}'),
      ('spec:seo', 'seo', '{}'), ('spec:commercial', 'commercial', '{seo}'), ('combine:marketing', 'director_consolidate', '{}'),
      ('combine:bizdev', 'bizdev_combine', '{}'), ('consolidate', 'commercial_signoff', '{}'), ('qa', 'qa_reviewer', '{}')) v(k, a, d);
  insert into ids values (_name, _id);
end $$;
create function pg_temp.queued(_name text) returns text language sql as $$
  select string_agg(s.step_key, ' ' order by s.step_key) from public.run_steps s where s.run_id = (select id from ids where k = _name) and s.status = 'queued' $$;
select pg_temp.mk(n, '{"handsOn":["bizdev"]}') from unnest(array['consultant', 'seo', 'broken']) n;
select pg_temp.mk('old', '{}');

select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select id from ids where k = 'consultant'), 'spec:commercial') $$, 'from the consultant');
select tests.clear_authentication();
select is(pg_temp.queued('consultant'), 'combine:bizdev consolidate qa spec:commercial', 'the manager who used that work writes again');
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select id from ids where k = 'seo'), 'spec:seo') $$, 'from a specialist');
select tests.clear_authentication();
select is(pg_temp.queued('seo'), 'combine:bizdev combine:marketing consolidate qa spec:commercial spec:seo', 'both managers follow, one through the consultant');
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select id from ids where k = 'old'), 'spec:commercial') $$, 'an older run');
select tests.clear_authentication();
select is(pg_temp.queued('old'), 'consolidate qa spec:commercial', 'keeps its rules');

update run_steps set status = 'failed' where run_id = (select id from ids where k = 'broken') and step_key = 'spec:commercial';
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select rerun_run_from((select id from ids where k = 'broken'), 'combine:bizdev') $$, 'P0001', 'GP:previous_step_incomplete', 'a manager with work of its own needs the consultant''s');
select lives_ok($$ select rerun_run_from((select id from ids where k = 'broken'), 'combine:marketing') $$, 'a manager who only leads does not');
select tests.clear_authentication();
select hasnt_function('public', 'without_agents', 'the helper is private');

select * from finish();
rollback;
