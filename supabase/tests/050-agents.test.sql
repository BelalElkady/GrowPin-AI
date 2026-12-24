begin;
select plan(36);

-- Seeded registry (as postgres, before fixtures add test agents) -----------------
select results_eq($$ select count(*)::int from agents $$, $$ values (27) $$, 'seeded 27 agents');
select results_eq($$ select kind::text, count(*)::int from agents group by kind order by kind::text $$,
  $$ values ('analyst', 1), ('calendar', 2), ('consolidator', 4), ('digest', 1), ('planner', 4), ('qa', 1), ('specialist', 13), ('website', 1) $$, 'kinds');
select set_eq($$ select key from agents $$, $$ values ('director_plan'), ('director_consolidate'), ('qa_reviewer'), ('digest'),
  ('strategy'), ('paid_media'), ('crm_automation'), ('commercial'), ('seo'), ('content_social'), ('b2b_sales'),
  ('analytics'), ('cro'), ('creative'), ('calendar_writer'), ('article_writer'), ('account_analyst'), ('website_reader'),
  ('commercial_route'), ('commercial_signoff'), ('sales_brief'), ('sales_combine'), ('bizdev_brief'), ('bizdev_combine'), ('sales_planner'), ('sales_enablement'), ('partnerships') $$, 'exact key set');
select is_empty($$ select key from agents a where active_version is null or not exists
  (select 1 from prompt_versions p where p.agent_key = a.key and p.version = a.active_version) $$, 'every agent has its active version');
select is_empty($$ select key from agents where name_ar = name_en or name_ar !~ '[؀-ۿ]' $$, 'Arabic names are Arabic');
select is_empty($$ select agent_key from prompt_versions where version = 1 and length(body) < 1500 $$, 'starting prompts are substantial');

create temp table fx as select
  tests.create_user('admin@x.com') as admin,
  tests.create_user('ownerA@x.com') as owner_a,
  '00000000-0000-0000-0000-00000000a001'::uuid as agency_a;
grant select on fx to authenticated, anon;
insert into platform_admins(user_id) select admin from fx;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into agents(key, kind, name_en, name_ar, description_en, description_ar, model, max_tokens, temperature, active_version)
  values ('test_spec', 'specialist', 'T', 'ت', 'd', 'و', 'a/b', 1000, 0.5, 1),
         ('test_qa', 'qa', 'Q', 'ق', 'd', 'و', 'a/b', 1000, 0.1, 1);
insert into prompt_versions(agent_key, version, body) values ('test_spec', 1, 'v1 body'), ('test_qa', 1, 'qa body');

-- Agency owner (not a platform admin) ---------------------------------------
select tests.authenticate_as(owner_a) from fx;
select is_empty($$ select 1 from agents $$, 'agency owner sees no agents');
select is_empty($$ select 1 from prompt_versions $$, 'agency owner sees no prompts');
select is_empty($$ select 1 from ai_calls $$, 'agency owner sees no AI calls');
select throws_ok($$ select admin_save_prompt('test_spec', 'x', null, true) $$, 'P0001', 'GP:not_allowed', 'owner cannot save a prompt');
select throws_ok($$ select admin_update_agent('test_spec', 'a/b', 1000, 0.5, true) $$, 'P0001', 'GP:not_allowed', 'owner cannot update an agent');
select throws_ok($$ select admin_activate_prompt('test_spec', 1) $$, 'P0001', 'GP:not_allowed', 'owner cannot activate');
select throws_ok($$ select admin_record_test_call('test_spec', 1, 'a/b', 1, 1, 0.01, 10, 'ok') $$, 'P0001', 'GP:not_allowed', 'owner cannot record a call');
select tests.clear_authentication();

select tests.authenticate_anon();
select throws_ok($$ select admin_save_prompt('test_spec', 'x', null, true) $$, '42501', null, 'anon cannot execute admin RPCs');
select tests.clear_authentication();

-- Platform admin ------------------------------------------------------------
select tests.authenticate_as(admin) from fx;
select isnt_empty($$ select 1 from agents where key = 'test_spec' $$, 'admin reads agents');
select results_eq($$ select admin_save_prompt('test_spec', 'v2 body', 'first edit', false) $$, $$ values (2) $$, 'first save is version 2');
select results_eq($$ select admin_save_prompt('test_spec', 'v3 body', null, true) $$, $$ values (3) $$, 'second save is version 3');
select results_eq($$ select active_version from agents where key = 'test_spec' $$, $$ values (3) $$, 'save and activate moves the pointer');
select lives_ok($$ select admin_activate_prompt('test_spec', 1) $$, 'rollback to version 1');
select results_eq($$ select active_version from agents where key = 'test_spec' $$, $$ values (1) $$, 'version 1 is active again');
select results_eq($$ select count(*)::int from prompt_versions where agent_key = 'test_spec' $$, $$ values (3) $$, 'nothing was deleted');
select throws_ok($$ select admin_activate_prompt('test_spec', 99) $$, 'P0001', 'GP:not_found', 'unknown version');
select throws_ok($$ select admin_save_prompt('test_spec', '', null, false) $$, 'P0001', 'GP:invalid_input', 'empty body');
select throws_ok($$ select admin_save_prompt('nope', 'x', null, false) $$, 'P0001', 'GP:not_found', 'unknown agent');
select throws_ok($$ select admin_update_agent('test_spec', 'Not A Model', 1000, 0.5, true) $$, 'P0001', 'GP:invalid_input', 'bad model id');
select throws_ok($$ select admin_update_agent('test_spec', 'a/b', 100, 0.5, true) $$, 'P0001', 'GP:invalid_input', 'max tokens too small');
select throws_ok($$ select admin_update_agent('test_qa', 'a/b', 1000, 0.5, false) $$, 'P0001', 'GP:invalid_input', 'non-specialist stays active');
select lives_ok($$ select admin_update_agent('test_spec', 'anthropic/claude-x', 2000, 0.3, false) $$, 'valid update');
select results_eq($$ select model from agents where key = 'test_spec' $$, $$ values ('anthropic/claude-x') $$, 'model stored');
select throws_ok($$ insert into prompt_versions(agent_key, version, body) values ('test_spec', 9, 'x') $$, '42501', null, 'no direct insert on prompt_versions');
select throws_ok($$ update agents set model = 'a/c' where key = 'test_spec' $$, '42501', null, 'no direct update on agents');
select isnt_empty($$ select admin_record_test_call('test_spec', 1, 'a/b', 10, 5, 0.0012, 120, 'ok') $$, 'records a test call');
select isnt_empty($$ select 1 from ai_calls where purpose = 'admin_test' and agency_id is null $$, 'admin reads the call');
select throws_ok($$ select admin_record_test_call('test_spec', 1, 'a/b', 1, 1, 0, 1, 'Bad Outcome!') $$, 'P0001', 'GP:invalid_input', 'bad outcome');
select tests.clear_authentication();

select isnt_empty($$ select 1 from audit_events where action in ('prompt.saved', 'prompt.activated', 'agent.updated') and agency_id is null $$, 'admin changes are audited');
select results_eq($$ select count(*)::int from audit_events where action = 'prompt.saved' and metadata->>'agent' = 'test_spec' $$, $$ values (2) $$, 'two saves audited');

select * from finish();
rollback;
