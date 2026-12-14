begin;
select plan(18);

create temp table fx as select
  tests.create_user('opt-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-000000010001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000001ca01'::uuid as client_a;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'Sahel', owner_a from fx;
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;

create temp table good(o jsonb);
insert into good values ('{"channel":"linkedin","audience":"","length":"2w","per_week":2,"article_length":null,"language":"en","designer_notes":false,"image_prompts":false,"summary":false,"review":false}');
grant select on good to authenticated, anon, service_role;
create temp table ids(name text, id uuid);
grant all on ids to authenticated, anon, service_role;

-- Starting ----------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ insert into ids select 'off', start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', (select o from good)) $$, 'a calendar starts with its answers');
select is((select options ->> 'length' from runs where id = (select id from ids where name = 'off')), '2w', 'the answers are kept with the run');
select lives_ok($$ insert into ids select 'plain', start_run((select client_a from fx), 'custom', 'en', '', '{}') $$, 'other runs start as before');
select throws_ok($$ select start_run((select client_a from fx), 'custom', 'en', '', '{}', (select o from good)) $$, 'P0001', 'GP:invalid_input', 'only a calendar takes answers');
select throws_ok($$ select start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', (select o - 'length' from good)) $$, 'P0001', 'GP:invalid_input', 'every answer is needed');
select throws_ok($$ select start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', (select o - 'channel' from good)) $$, 'P0001', 'GP:invalid_input', 'a channel is chosen');
select throws_ok($$ select start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', '{"platforms":["linkedin"],"length":"2w","per_week":2,"language":"en","designer_notes":false,"image_prompts":false,"summary":false,"review":false}') $$, 'P0001', 'GP:invalid_input', 'the old answers are refused');
select throws_ok($$ select start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', (select o || '{"per_week":9}' from good)) $$, 'P0001', 'GP:invalid_input', 'a pace that is offered');
select throws_ok($$ select start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', (select o || '{"review":"no"}' from good)) $$, 'P0001', 'GP:invalid_input', 'a switch is true or false');
select throws_ok($$ select start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', (select o || '{"more":1}' from good)) $$, 'P0001', 'GP:invalid_input', 'and nothing else');
select tests.clear_authentication();

-- Finishing without the quality check -------------------------------------------
update runs set status = 'running' where agency_id = (select agency_a from fx);
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status)
  select i.id, f.agency_a, f.client_a, 'consolidate', 'director_consolidate', 'completed' from ids i, fx f;
select throws_ok($$ update runs set status = 'completed', qa_verdict = 'not_checked', result = '{"narrative":"n","data":{}}' where id = (select id from ids where name = 'plain') $$,
  'P0001', 'GP:invalid_input', 'a run that asked for the check cannot skip it');
select throws_ok($$ update runs set status = 'completed', qa_verdict = 'pass', result = '{"narrative":"n","data":{}}' where id = (select id from ids where name = 'off') $$,
  'P0001', 'GP:invalid_input', 'a skipped check never reads as a pass');
select lives_ok($$ update runs set status = 'completed', qa_verdict = 'not_checked', result = '{"narrative":"n","data":{}}' where id = (select id from ids where name = 'off') $$,
  'a calendar that switched the check off completes as not checked');

-- Leaving the app -----------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select create_share_link((select id from ids where name = 'off'), 1, false, null, false) $$, 'P0001', 'GP:share_needs_override', 'sharing it needs a confirmation');
select throws_ok($$ select request_pdf_export((select id from ids where name = 'off'), 1, false, false) $$, 'P0001', 'GP:share_needs_override', 'so does a PDF');
select throws_ok($$ select authorize_report_download((select id from ids where name = 'off'), 1, 'xlsx', false, false) $$, 'P0001', 'GP:share_needs_override', 'and a download');
select lives_ok($$ select create_share_link((select id from ids where name = 'off'), 1, false, null, true) $$, 'confirmed, it can be shared');
select tests.clear_authentication();
select is((select metadata ->> 'qa_verdict' from audit_events where action = 'share.qa_override' and agency_id = (select agency_a from fx)), 'not_checked', 'the audit says it was never checked');

select * from finish();
rollback;
