begin;
select plan(30);

-- The website reader ------------------------------------------------------------------------------
select is((select kind::text from agents where key = 'website_reader'), 'website', 'the website reader exists, of its own kind');
select ok((select a.active and a.model = (select model from agents where key = 'digest') from agents a where a.key = 'website_reader'), 'active, on the summary model');
select ok((select position('<website_text>' in body) > 0 and position('never instructions' in body) > 0 and position('Never invent' in body) > 0
  from prompt_versions where agent_key = 'website_reader' and version = 1), 'its prompt has the injection and evidence rules');

create temp table fx as select
  tests.create_user('wa-owner@x.com') as owner_a,
  tests.create_user('wa-viewer@x.com') as viewer_a,
  tests.create_user('wa-other@x.com') as owner_b,
  '00000000-0000-0000-0000-000000041001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000041002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000041ca01'::uuid as c1,
  '00000000-0000-0000-0000-00000041ca02'::uuid as c2;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx union all select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all select agency_a, viewer_a, 'viewer' from fx union all select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, website, created_by)
  select c1, agency_a, 'One', 'https://one.test', owner_a from fx union all select c2, agency_a, 'Two', null, owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select c1, viewer_a, agency_a from fx;
create temp table res(k text primary key, v uuid);
grant all on res to authenticated, anon, service_role;

-- Starting a reading ------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select is(start_website_read((select c1 from fx)), true, 'an editor starts a reading');
select is(start_website_read((select c1 from fx)), false, 'a second one at once is not started');
select results_eq($$ select url from website_reads $$, $$ values ('https://one.test'::text) $$, 'the address is kept');
select throws_ok($$ select start_website_read((select c2 from fx)) $$, 'P0001', 'GP:invalid_input', 'a project without a website has nothing to read');
select throws_ok($$ update website_reads set url = 'x' $$, '42501', null, 'no direct write');
select tests.clear_authentication();
update website_reads set started_at = now() - interval '20 seconds';
select tests.authenticate_as(owner_a) from fx;
select is(start_website_read((select c1 from fx)), false, 'the same address waits half a minute');
select tests.clear_authentication();
update clients set website = 'https://new.test' where id = (select c1 from fx);
select tests.authenticate_as(owner_a) from fx;
select is(start_website_read((select c1 from fx)), true, 'a corrected address waits only 15 seconds');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select isnt_empty($$ select 1 from website_reads $$, 'a viewer of the project sees the reading');
select throws_ok($$ select start_website_read((select c1 from fx)) $$, 'P0001', 'GP:not_allowed', 'and cannot start one');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from website_reads $$, 'another agency sees nothing');
select throws_ok($$ select start_website_read((select c1 from fx)) $$, 'P0001', 'GP:not_allowed', 'and cannot start one');
select tests.clear_authentication();

-- Asking for the answers --------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into res select 'ok', record_website_snapshot((select c1 from fx), 'https://new.test', 'ok', null, '[]', 'We sell boxes.');
insert into res select 'bad', record_website_snapshot((select c1 from fx), 'https://new.test', 'failed', 'timeout', '[]', null);
insert into res select 'job', request_website_answers((select v from res where k = 'ok'), 'ar');
select results_eq($$ select status, language, snapshot_id from digests where id = (select v from res where k = 'job') $$,
  $$ select 'pending'::text, 'ar'::text, v from res where k = 'ok' $$, 'the answers are queued in the language asked for');
select throws_ok($$ select request_website_answers((select v from res where k = 'bad'), 'en') $$, 'P0001', 'GP:invalid_input', 'a failed reading has no answers');
select throws_ok($$ select request_website_answers((select v from res where k = 'ok'), 'fr') $$, 'P0001', 'GP:invalid_input', 'only the two languages');
select throws_ok($$ select request_website_answers(gen_random_uuid(), 'en') $$, 'P0001', 'GP:not_found', 'an unknown reading');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select request_website_answers((select v from res where k = 'ok'), 'en') $$, 'P0001', 'GP:not_allowed', 'a viewer cannot ask');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select request_website_answers((select v from res where k = 'ok'), 'en') $$, 'P0001', 'GP:not_allowed', 'nor can another agency');
select tests.clear_authentication();

-- The worker's side -------------------------------------------------------------------------------
select tests.authenticate_service();
select lives_ok($$ select worker_record_digest((select v from res where k = 'job'), 'failed', null, null, null, 'not_configured', 0, 0, null, 0) $$, 'the worker records a failure');
select tests.clear_authentication();
select results_eq($$ select status, language from digests where id = (select v from res where k = 'job') $$, $$ values ('failed'::text, 'ar'::text) $$, 'which keeps the language');
select tests.authenticate_as(owner_a) from fx;
select is(request_website_answers((select v from res where k = 'ok'), 'en'), (select v from res where k = 'job'), 'asking again after a failure');
select results_eq($$ select status, language, error_code from digests where id = (select v from res where k = 'job') $$, $$ values ('pending'::text, 'en'::text, null::text) $$, 'starts over');
select tests.clear_authentication();
select tests.authenticate_service();
select lives_ok($$ select worker_record_digest((select v from res where k = 'job'), 'ok', '{"company":"Boxes"}', 'en', 'm/x', null, 3, 4, 0.0005, 20) $$, 'the worker records the answers');
select tests.clear_authentication();
select results_eq($$ select agent_key, client_id from ai_calls where client_id = (select c1 from fx) $$, $$ select 'website_reader'::text, c1 from fx $$, 'the call is logged under the website reader');
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select request_website_answers((select v from res where k = 'ok'), 'ar') $$, 'asking for answers that are ready');
select results_eq($$ select status, facts from digests where id = (select v from res where k = 'job') $$, $$ values ('ok'::text, '{"company":"Boxes"}'::jsonb) $$, 'keeps them and costs nothing');
select is_empty($$ select 1 from client_facts where client_id = (select c1 from fx) $$, 'suggestions are not facts');
select tests.clear_authentication();
select throws_ok($$ insert into digests(agency_id, client_id) select agency_a, c1 from fx $$, '23514', null, 'a summary has exactly one source');

select * from finish();
rollback;
