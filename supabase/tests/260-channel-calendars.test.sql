begin;
select plan(19);

create temp table fx as select
  tests.create_user('chan-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-000000026001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000026ca01'::uuid as client_a;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'Sahel', owner_a from fx;

create temp table answers(name text primary key, o jsonb);
insert into answers values
  ('social', '{"channel":"instagram","audience":"","length":"2w","per_week":2,"article_length":null,"language":"en","designer_notes":false,"image_prompts":false,"summary":false,"review":true}'),
  ('blog', '{"channel":"blog","audience":"Clinic owners","length":"3m","per_week":2,"article_length":"long","language":"both","designer_notes":false,"image_prompts":true,"summary":false,"review":true}');
grant select on answers to authenticated, anon, service_role;
create temp table ids(name text, id uuid);
grant all on ids to authenticated, anon, service_role;

-- The answers ---------------------------------------------------------------------
select ok(private.valid_calendar_options((select o from answers where name = 'social')), 'a social calendar');
select ok(private.valid_calendar_options((select o from answers where name = 'blog')), 'a blog calendar');
select ok(not private.valid_calendar_options((select o || '{"designer_notes":true}' from answers where name = 'blog')), 'a blog has no designer notes');
select ok(not private.valid_calendar_options((select o || '{"per_week":3}' from answers where name = 'blog')), 'a blog is one or two a week');
select ok(not private.valid_calendar_options((select o || '{"article_length":null}' from answers where name = 'blog')), 'an article has a length');
select ok(not private.valid_calendar_options((select o || '{"per_week":1}' from answers where name = 'social')), 'social is two to four a week');
select ok(not private.valid_calendar_options((select o || '{"article_length":"short"}' from answers where name = 'social')), 'only a blog has an article length');
select ok(not private.valid_calendar_options((select o || '{"channel":"pinterest"}' from answers where name = 'social')), 'a known channel');
select ok(not private.valid_calendar_options((select o || jsonb_build_object('audience', repeat('a', 501)) from answers where name = 'social')), 'a short audience note');
select ok(not private.valid_calendar_options('{"platforms":["linkedin"],"length":"2w","per_week":2,"language":"en","designer_notes":false,"image_prompts":false,"summary":false,"review":true}'), 'the old answers start nothing new');

-- The ceiling ----------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into ids select 'blog', start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', (select o from answers where name = 'blog'));
insert into ids select 'small', start_run((select client_a from fx), 'content_calendar', 'en', '', '{}',
  (select o || '{"length":"2w","per_week":1,"article_length":"short","language":"en"}' from answers where name = 'blog'));
insert into ids select 'social', start_run((select client_a from fx), 'content_calendar', 'en', '', '{}', (select o from answers where name = 'social'));
select tests.clear_authentication();
select is((select cost_ceiling_usd from runs where id = (select id from ids where name = 'blog')), 14.4000, 'the largest blog has room for its articles');
select is((select cost_ceiling_usd from runs where id = (select id from ids where name = 'small')), 4.0000, 'a small blog keeps a calendar''s ceiling');
select is((select cost_ceiling_usd from runs where id = (select id from ids where name = 'social')), 4.0000, 'so does a social calendar');

-- A re-run gets the blog's budget again on top of what was spent, not a plain calendar's.
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, cost_usd)
  select (select id from ids where name = 'blog'), f.agency_a, f.client_a, 'plan', 'qa_reviewer', 'completed', 10 from fx f;
update runs set status = 'failed' where id = (select id from ids where name = 'blog');
select tests.authenticate_as(owner_a) from fx;
select rerun_run_from((select id from ids where name = 'blog'), 'plan');
select tests.clear_authentication();
select is((select cost_ceiling_usd from runs where id = (select id from ids where name = 'blog')), 24.4000, 'a re-run of a large blog gets its budget again');

-- The agents ------------------------------------------------------------------------
select is((select kind::text from agents where key = 'article_writer'), 'calendar', 'the article writer exists');
select ok((select length(pv.body) > 100 from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
  where a.key = 'article_writer' and a.active and a.model = (select model from agents where key = 'content_social')), 'on the content model, with a prompt');
select is((select count(*)::int from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
  where a.key in ('calendar_writer', 'content_social', 'qa_reviewer') and position('--- CHANNEL v1 ---' in pv.body) > 0), 3, 'the guide is followed by those who plan, write and check');

-- Word downloads ------------------------------------------------------------------------
update runs set status = 'running' where id = (select id from ids where name = 'social');
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status)
  select (select id from ids where name = 'social'), f.agency_a, f.client_a, 'qa', 'qa_reviewer', 'completed' from fx f;
update runs set status = 'completed', qa_verdict = 'pass', result = '{"narrative":"n","data":{}}' where id = (select id from ids where name = 'social');
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select authorize_report_download((select id from ids where name = 'social'), 1, 'docx', false, false) $$, 'a Word file is a known format');
select throws_ok($$ select authorize_report_download((select id from ids where name = 'social'), 1, 'zip', false, false) $$, 'P0001', 'GP:invalid_input', 'nothing else is');
select tests.clear_authentication();

select * from finish();
rollback;
