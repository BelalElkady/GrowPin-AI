begin;
select plan(28);

-- The new specialists ------------------------------------------------------------------------------
select results_eq($$ select key, kind::text from agents where key in ('sales_planner', 'sales_enablement', 'partnerships') order by key $$,
  $$ values ('partnerships', 'specialist'), ('sales_enablement', 'specialist'), ('sales_planner', 'specialist') $$, 'three new specialists');
select is((select count(*)::int from agents a join agents b on b.key = 'b2b_sales'
            where a.key in ('sales_planner', 'sales_enablement', 'partnerships') and (a.model, a.max_tokens, a.temperature) = (b.model, b.max_tokens, b.temperature)), 3, 'with the B2B Sales model and limits');
select is((select count(*)::int from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version
            where a.key in ('sales_planner', 'sales_enablement', 'partnerships') and p.body like '%Evidence discipline%REPORT STANDARDS v1%REPORT STANDARDS v2%'), 3, 'who follow the evidence rules and the report standards');

-- The deliverables -----------------------------------------------------------------------------------
select results_eq($$ select key, core_agents, optional_agents from deliverable_types where key in ('go_to_market', 'sales_plan', 'sales_enablement', 'business_development') order by sort_order $$,
  $$ values ('go_to_market', '{strategy,commercial,sales_planner}'::text[], '{paid_media,content_social}'::text[]),
            ('sales_plan', '{sales_planner,commercial}', '{b2b_sales,crm_automation}'),
            ('sales_enablement', '{}', '{b2b_sales,creative}'),
            ('business_development', '{commercial}', '{b2b_sales,sales_planner}') $$, 'who works on each, and who joins when on the team');
select is_empty($$ select 1 from deliverable_types t, unnest(t.core_agents || t.optional_agents) a where not exists (select 1 from agents g where g.key = a and g.kind = 'specialist') $$, 'every one of them is a specialist');
select results_eq($$ select key, required_inputs from deliverable_types order by sort_order $$,
  $$ values ('lead_gen_90', '{target,budget,currency}'::text[]),
            ('go_to_market', '{business_model,plan_period,target,budget,currency,sales_cycle,sales_process}'),
            ('paid_ads', '{plan_period,target,budget,currency}'),
            ('content_calendar', '{}'),
            ('sales_plan', '{plan_period,target,budget,currency,sales_cycle,sales_process}'),
            ('sales_enablement', '{currency,sales_cycle,sales_process}'),
            ('business_development', '{plan_period,target,budget,currency,sales_cycle,sales_process}'),
            ('custom', '{}') $$, 'what each needs to know');

-- Fixture --------------------------------------------------------------------------------------------
create temp table fx as select
  tests.create_user('sd-owner@x.com') as owner_a,
  tests.create_user('sd-viewer@x.com') as viewer_a,
  tests.create_user('sd-admin@x.com') as padmin,
  '00000000-0000-0000-0000-0000000f4301'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000fca41'::uuid as client_a,
  '00000000-0000-0000-0000-0000000fca42'::uuid as client_b;
grant select on fx to authenticated;
insert into platform_admins(user_id) select padmin from fx;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx union all select agency_a, viewer_a, 'viewer' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'A', owner_a from fx union all select client_b, agency_a, 'B', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select client_a, viewer_a, agency_a from fx;
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 'test' from fx;

-- What must be known before a run starts ----------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select start_run((select client_a from fx), 'paid_ads', 'en', '', '{}') $$, 'P0001', 'GP:inputs_missing', 'no run before the questions are answered');
select is((select count(*)::int from runs), 0, 'and nothing is started');
select lives_ok($$ select start_run((select client_a from fx), 'custom', 'en', '', '{}') $$, 'a custom brief asks for nothing');
select lives_ok($$ select start_run((select client_a from fx), 'content_calendar', 'en', '', '{}') $$, 'nor does a calendar, which has its own questions');
select set_client_fact((select client_a from fx), 'currency', '"EGP"'::jsonb, 'client_provided');
select set_client_fact((select client_a from fx), 'target', '{"measure":"leads","amount":100,"period":"month"}'::jsonb, 'client_provided');
select set_client_fact((select client_a from fx), 'budget', '{"amount":5000,"currency":"EGP","period":"month"}'::jsonb, 'client_provided');
select lives_ok($$ select start_run((select client_a from fx), 'lead_gen_90', 'en', '', '{}') $$, 'a 90-day plan does not ask for the period');
select throws_ok($$ select start_run((select client_a from fx), 'paid_ads', 'en', '', '{}') $$, 'P0001', 'GP:inputs_missing', 'one answer short is still short');
select set_client_fact((select client_a from fx), 'plan_period', null, 'missing');
select lives_ok($$ select start_run((select client_a from fx), 'paid_ads', 'en', '', '{}') $$, '"I don''t have this" is an answer');
select throws_ok($$ select start_run((select client_a from fx), 'sales_plan', 'en', '', '{}') $$, 'P0001', 'GP:inputs_missing', 'sales work also needs the sales cycle and process');
select set_client_fact((select client_a from fx), 'sales_cycle', '"3 weeks"'::jsonb, 'client_provided');
select set_client_fact((select client_a from fx), 'sales_process', null, 'missing');
select lives_ok($$ select start_run((select client_a from fx), 'sales_plan', 'en', '', '{}') $$, 'then it starts');
select throws_ok($$ select start_run((select client_b from fx), 'sales_plan', 'en', '', '{}') $$, 'P0001', 'GP:inputs_missing', 'another project''s answers do not count');

select set_client_fact((select client_a from fx), 'business_model', '"b2b"'::jsonb, 'client_provided');
-- Optional specialists -----------------------------------------------------------------------------------
select set_project_team((select client_a from fx), '{strategy,sales_planner}');
select lives_ok($$ select start_run((select client_a from fx), 'go_to_market', 'en', '', '{}') $$, 'a team without the optional agents can still make it');
select throws_ok($$ select start_run((select client_a from fx), 'lead_gen_90', 'en', '', '{}') $$, 'P0001', 'GP:agent_not_on_team', 'a core one must be on the team');
select set_project_team((select client_a from fx), array(select k from active_specialists() k));
select lives_ok($$ select start_run((select client_a from fx), 'custom', 'en', '', array(select k from active_specialists() k)) $$, 'all eleven specialists can be asked for');
select is((select max(cardinality(requested_agents)) from runs), 11, 'and are kept');
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select start_run((select client_a from fx), 'sales_plan', 'en', '', '{}') $$, 'P0001', 'GP:not_allowed', 'a viewer still cannot start one');

-- The platform's settings -----------------------------------------------------------------------------------
select throws_ok($$ select admin_update_deliverable_type('sales_plan', '{sales_planner}', true, '{seo}') $$, 'P0001', 'GP:not_allowed', 'only a platform admin changes them');
select tests.authenticate_as(padmin) from fx;
select throws_ok($$ select admin_update_deliverable_type('sales_plan', '{sales_planner}', true, '{sales_planner}') $$, 'P0001', 'GP:invalid_input', 'no one is both core and optional');
select throws_ok($$ select admin_update_deliverable_type('sales_plan', '{sales_planner}', true, '{qa_reviewer}') $$, 'P0001', 'GP:invalid_input', 'an optional one must be a specialist');
select lives_ok($$ select admin_update_deliverable_type('sales_plan', '{sales_planner}', true, '{seo,creative}') $$, 'both lists are saved');
select lives_ok($$ select admin_update_deliverable_type('sales_plan', '{sales_planner,seo}', true) $$, 'without the second list it is kept');
select results_eq($$ select core_agents, optional_agents from deliverable_types where key = 'sales_plan' $$, $$ values ('{sales_planner,seo}'::text[], '{creative}'::text[]) $$, 'less the one that became core');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select admin_update_deliverable_type('sales_plan', '{}', true, '{}') $$, '42501', null, 'anon cannot execute it');

select * from finish();
rollback;
