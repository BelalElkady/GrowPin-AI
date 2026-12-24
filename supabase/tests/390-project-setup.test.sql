begin;
select plan(49);

-- Fixture (as postgres) ---------------------------------------------------
create temp table fx as select
  tests.create_user('ps-owner@x.com') as owner_a,
  tests.create_user('ps-strat@x.com') as strat,
  tests.create_user('ps-viewer@x.com') as viewer,
  tests.create_user('ps-other@x.com') as owner_b,
  tests.create_user('ps-multi@x.com') as multi,
  tests.create_user('ps-support@x.com') as support,
  '00000000-0000-0000-0000-00000039a001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000039b001'::uuid as agency_b,
  '00000000-0000-0000-0000-00000039c001'::uuid as agency_c,
  '00000000-0000-0000-0000-00000039d001'::uuid as old_client;
grant select on fx to authenticated;
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx union all select agency_b, 'B', owner_b from fx union all select agency_c, 'C', multi from fx;
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 't' from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat, 'strategist' from fx union all
  select agency_a, viewer, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx union all
  -- Owned two agencies before the rule.
  select agency_b, multi, 'owner' from fx union all
  select agency_c, multi, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select old_client, agency_a, 'Old', owner_a from fx;
insert into client_facts(agency_id, client_id, field, source, contributed_by)
  select agency_a, old_client, f, 'missing', owner_a from fx, unnest(array['target', 'budget', 'currency']) f;

-- One owned agency ---------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select create_agency('Second') $$, 'P0001', 'GP:agency_limit', 'an owner cannot create a second agency');
select tests.authenticate_as(multi) from fx;
select throws_ok($$ select create_agency('Third') $$, 'P0001', 'GP:agency_limit', 'an owner of several cannot create another');
select is((select count(*)::int from agency_members where user_id = (select multi from fx) and role = 'owner'), 2, 'an owner of several keeps them');
select tests.authenticate_as(strat) from fx;
select lives_ok($$ insert into ids select 'mine', create_agency('Mine') $$, 'an invited member can create their own agency');
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select change_member_role((select agency_a from fx), (select strat from fx), 'owner') $$, 'P0001', 'GP:agency_limit', 'someone who owns an agency cannot be made owner of another');
select lives_ok($$ select change_member_role((select agency_a from fx), (select strat from fx), 'admin') $$, 'other roles are not limited');
select lives_ok($$ select change_member_role((select agency_a from fx), (select strat from fx), 'strategist') $$, 'and back');
select lives_ok($$ select change_member_role((select agency_a from fx), (select viewer from fx), 'owner') $$, 'someone who owns none can be made owner');
select lives_ok($$ select change_member_role((select agency_a from fx), (select viewer from fx), 'owner') $$, 'an owner stays owner of the same agency');
select lives_ok($$ select change_member_role((select agency_a from fx), (select viewer from fx), 'viewer') $$, 'back to viewer');

-- Existing clients ----------------------------------------------------------
select ok((select setup_completed_at is not null and team is null from clients where id = (select old_client from fx)), 'a client from before counts as set up, with every agent');
select lives_ok($$ insert into ids select 'oldrun', start_run((select old_client from fx), 'lead_gen_90', 'en', '', '{seo}') $$, 'and can start a run');
select ok((select team is null from runs where id = (select id from ids where k = 'oldrun')), 'whose team is every agent');
select lives_ok($$ insert into ids select 'plain', create_client((select agency_a from fx), 'Plain') $$, 'create_client still works');
select ok((select setup_completed_at is not null from clients where id = (select id from ids where k = 'plain')), 'and needs no setup');

-- A new project ---------------------------------------------------------------
select tests.authenticate_as(viewer) from fx;
select throws_ok($$ select create_project((select agency_a from fx), 'P') $$, 'P0001', 'GP:not_allowed', 'a viewer cannot create a project');
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select create_project((select agency_a from fx), 'P') $$, 'P0001', 'GP:not_allowed', 'nor can another agency');
select tests.authenticate_as(strat) from fx;
select lives_ok($$ insert into ids select 'p', create_project((select agency_a from fx), ' Nile ', 'https://nile.example') $$, 'a strategist creates a project');
select results_eq($$ select name, website, setup_step::int, setup_completed_at is null, team is null from clients where id = (select id from ids where k = 'p') $$,
  $$ values ('Nile', 'https://nile.example', 2, true, true) $$, 'its setup is open at step 2');
select throws_ok($$ select start_run((select id from ids where k = 'p'), 'custom', 'en', '', '{}') $$, 'P0001', 'GP:setup_incomplete', 'no run before the setup is finished');
select throws_ok($$ update clients set setup_completed_at = now() where id = (select id from ids where k = 'p') $$, '42501', null, 'the setup cannot be finished by a direct write');
select throws_ok($$ update clients set team = '{seo,commercial}' where id = (select id from ids where k = 'p') $$, '42501', null, 'nor the team set by one');

-- Steps -------------------------------------------------------------------------
select throws_ok($$ select save_setup_step((select id from ids where k = 'p'), 4) $$, 'P0001', 'GP:invalid_input', 'no jumping ahead');
select lives_ok($$ select save_setup_step((select id from ids where k = 'p'), 3) $$, 'the next step opens');
select lives_ok($$ select save_setup_step((select id from ids where k = 'p'), 2) $$, 'an earlier step can be saved again');
select is((select setup_step::int from clients where id = (select id from ids where k = 'p')), 3, 'without going back');
select throws_ok($$ select save_setup_step((select id from ids where k = 'p'), 9) $$, 'P0001', 'GP:invalid_input', 'there is no step 9');

-- Team ----------------------------------------------------------------------------
select throws_ok($$ select set_project_team((select id from ids where k = 'p'), '{}') $$, 'P0001', 'GP:invalid_input', 'a team needs someone besides Commercial');
select throws_ok($$ select set_project_team((select id from ids where k = 'p'), '{commercial}') $$, 'P0001', 'GP:invalid_input', 'Commercial alone is not a team');
select throws_ok($$ select set_project_team((select id from ids where k = 'p'), '{seo,qa_reviewer}') $$, 'P0001', 'GP:invalid_input', 'only specialists join a team');
select throws_ok($$ select set_project_team((select id from ids where k = 'p'), array['seo', null]) $$, 'P0001', 'GP:invalid_input', 'an empty name is refused');
select throws_ok($$ select complete_project_setup((select id from ids where k = 'p')) $$, 'P0001', 'GP:setup_incomplete', 'the setup needs a team and the facts');
select lives_ok($$ select set_project_team((select id from ids where k = 'p'), '{seo,content_social,seo}') $$, 'a team is chosen');
select results_eq($$ select team from clients where id = (select id from ids where k = 'p') $$, $$ values ('{commercial,content_social,seo}'::text[]) $$, 'with Commercial added');

select ok((select array_agg(k) @> '{commercial,seo}' and not (array_agg(k) && '{qa_reviewer,digest}') from active_specialists() k), 'anyone signed in can see which agents a team can have');

-- Finishing ------------------------------------------------------------------------
select set_client_fact((select id from ids where k = 'p'), f, '"x"'::jsonb, 'client_provided')
  from unnest(array['company', 'country', 'industry', 'business_model', 'products', 'ideal_customers', 'objectives']) f;
select set_client_fact((select id from ids where k = 'p'), 'currency', null, 'missing');
select throws_ok($$ select complete_project_setup((select id from ids where k = 'p')) $$, 'P0001', 'GP:setup_incomplete', 'a required fact marked missing is not an answer');
select set_client_fact((select id from ids where k = 'p'), 'currency', '"EGP"'::jsonb, 'client_provided');
select tests.authenticate_as(viewer) from fx;
select throws_ok($$ select complete_project_setup((select id from ids where k = 'p')) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot finish the setup');
select throws_ok($$ select set_project_team((select id from ids where k = 'p'), '{seo}') $$, 'P0001', 'GP:not_allowed', 'nor change the team');
select throws_ok($$ select save_setup_step((select id from ids where k = 'p'), 2) $$, 'P0001', 'GP:not_allowed', 'nor save a step');
select tests.clear_authentication();
insert into support_grants(client_id, agency_id, grantee_id, granted_by, expires_at)
  select (select id from ids where k = 'p'), agency_a, support, owner_a, now() + interval '1 day' from fx;
select tests.authenticate_as(support) from fx;
select throws_ok($$ select set_project_team((select id from ids where k = 'p'), '{seo}') $$, 'P0001', 'GP:not_allowed', 'support access is read-only');
select tests.authenticate_as(strat) from fx;
select throws_ok($$ select complete_project_setup((select id from ids where k = 'p')) $$, 'P0001', 'GP:setup_incomplete', 'nor is it finished without a brand kit');
select save_project_brand_kit((select id from ids where k = 'p'), 'Nile', '#112233', '#ffaa00', '', '', null, null);
select lives_ok($$ select complete_project_setup((select id from ids where k = 'p')) $$, 'the setup is finished');
select is((select setup_step::int from clients where id = (select id from ids where k = 'p')), 8, 'at its last step');
select lives_ok($$ select complete_project_setup((select id from ids where k = 'p')) $$, 'finishing twice changes nothing');

-- Runs follow the team ----------------------------------------------------------------
select throws_ok($$ select start_run((select id from ids where k = 'p'), 'lead_gen_90', 'en', '', '{}') $$, 'P0001', 'GP:agent_not_on_team', 'a deliverable needs its core agents on the team');
select throws_ok($$ select start_run((select id from ids where k = 'p'), 'custom', 'en', '', '{creative}') $$, 'P0001', 'GP:agent_not_on_team', 'so does a requested agent');
select lives_ok($$ insert into ids select 'run', start_run((select id from ids where k = 'p'), 'content_calendar', 'en', '', '{}') $$, 'a calendar needs only its content specialist');
select lives_ok($$ select set_project_team((select id from ids where k = 'p'), '{creative}') $$, 'the team can change later');
select results_eq($$ select team from runs where id = (select id from ids where k = 'run') $$, $$ values ('{commercial,content_social,seo}'::text[]) $$, 'a run keeps the team it started with');

select tests.clear_authentication();
select * from finish();
rollback;
