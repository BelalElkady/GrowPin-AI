begin;
select plan(27);

-- The prompts -----------------------------------------------------------------------------------------
select is_empty($$ select a.key from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version
  where (a.kind in ('specialist', 'consolidator')) <> (p.body like '%REPORT STANDARDS v3%') $$, 'everyone who writes a part of a report knows what an activity is, and nobody else is told');
select is_empty($$ select a.key from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version
  where a.kind = 'consolidator' and p.body not like '%Write ONE list for the whole plan%' $$, 'the writers make one list');
select is_empty($$ select a.key from agents a
  where a.kind in ('specialist', 'consolidator') and not exists (select 1 from prompt_versions p where p.agent_key = a.key and p.body not like '%REPORT STANDARDS v3%'
    and p.version = (select min(f.version) - 1 from prompt_versions f where f.agent_key = a.key and f.body like '%REPORT STANDARDS v3%')) $$, 'the version before is kept as it was');

-- Fixture ----------------------------------------------------------------------------------------------
create temp table fx as select
  tests.create_user('nb-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-0000000f4401'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000fca44'::uuid as client_a;
create temp table ids (k text primary key, id uuid);
grant select on fx, ids to authenticated, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'A', owner_a from fx;
create function pg_temp.mk(_k text, _over jsonb default '{}') returns void language plpgsql as $$
declare _id uuid := gen_random_uuid(); _entries jsonb := coalesce(_over -> 'entries', '[
  {"date":"2027-01-03","channel":"Instagram","channel_key":"instagram","format":"Reel","topic":"One","category":"engagement","caption_en":"Hello"},
  {"date":"2027-01-06","channel":"Instagram","channel_key":"instagram","format":"Post","topic":"Two","category":"engagement","caption_en":"Second"}]');
begin
  insert into public.runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, options, created_by, finished_at)
  select _id, agency_a, client_a, coalesce(_over ->> 'type', 'content_calendar'), 'en', coalesce(_over ->> 'status', 'completed')::public.run_status,
    coalesce(_over ->> 'verdict', 'pass')::public.qa_verdict,
    jsonb_build_object('narrative', 'n', 'data', jsonb_build_object('narrative', 'n', 'data', jsonb_build_object('calendar', _entries))),
    case when _over ? 'type' then null else '{"channel":"instagram","language":"en"}'::jsonb end, owner_a, now() from fx;
  insert into ids values (_k, _id);
end $$;
create function pg_temp.send(_k text) returns int language sql as $$ select public.worker_send_calendar((select id from ids where k = _k)) $$;
create function pg_temp.posts(_k text) returns int language sql as $$ select count(*)::int from public.posts where source_run_id = (select id from ids where k = _k) $$;
select pg_temp.mk('ok');
select pg_temp.mk('revise', '{"verdict":"needs_revision","status":"needs_revision"}');
select pg_temp.mk('unchecked', '{"verdict":"not_checked"}');
select pg_temp.mk('blocked', '{"verdict":"blocked","status":"blocked"}');
select pg_temp.mk('running', '{"status":"running"}');
select pg_temp.mk('plan', '{"type":"paid_ads"}');
select pg_temp.mk('mixed', '{"entries":[{"date":"2027-01-03","channel":"Instagram","format":"Reel","topic":"One"}]}');
select pg_temp.mk('empty', '{"entries":[]}');
select pg_temp.mk('bad', '{"entries":[{"date":"2027-01-03","channel":"Instagram","channel_key":"instagram","caption_en":"Good"},{"date":"infinity","channel":"Instagram","channel_key":"instagram","caption_en":"Bad"}]}');
select pg_temp.mk('chosen');

-- Sending ------------------------------------------------------------------------------------------------
select is(pg_temp.send('ok'), 2, 'a calendar that passed goes to the board');
select results_eq($$ select status, channel, scheduled_on, created_by from posts where source_run_id = (select id from ids where k = 'ok') order by source_position $$,
  $$ select 'draft'::text, 'instagram'::text, d::date, owner_a from fx, unnest(array['2027-01-03', '2027-01-06']) d $$, 'as drafts on their dates, from whoever started it');
select is(pg_temp.send('ok'), 0, 'once');
delete from posts where source_run_id = (select id from ids where k = 'ok') and source_position = 1;
select is(pg_temp.send('ok'), 0, 'a deleted post does not come back');
select is(pg_temp.posts('ok'), 1, 'and the other stays');
update runs set calendar_version = 2 where id = (select id from ids where k = 'ok');
select is(pg_temp.send('ok'), 2, 'a calendar written again is a new one');
select is(pg_temp.send('revise'), 0, 'one that needs a revision waits for a person');
select is(pg_temp.send('unchecked'), 0, 'so does one nobody checked');
select is(pg_temp.send('blocked'), 0, 'and a blocked one');
select is(pg_temp.send('running'), 0, 'and one that is not finished');
select is(pg_temp.send('plan'), 0, 'only a calendar');
select is(pg_temp.send('mixed'), 0, 'not one that mixes platforms');
select is(pg_temp.send('empty'), 0, 'nor an empty one');
select is(public.worker_send_calendar(gen_random_uuid()), 0, 'nor an unknown run');
select throws_ok($$ select pg_temp.send('bad') $$, 'P0001', 'GP:invalid_input', 'an entry that cannot be a post stops it');
select is(pg_temp.posts('bad'), 0, 'whole');
select ok((select calendar_sent_version is null from runs where id = (select id from ids where k = 'bad')), 'so the button still works');

-- Someone was first, and who may ----------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select is(add_calendar_posts((select id from ids where k = 'chosen'), 1, '{2}', false), 1, 'a person picks one post');
select is(add_calendar_posts((select id from ids where k = 'unchecked'), 1, '{1}', true), 1, 'the button is there for the rest');
select throws_ok($$ select worker_send_calendar((select id from ids where k = 'ok')) $$, '42501', null, 'only the worker sends');
select throws_ok($$ update runs set calendar_sent_version = null $$, '42501', null, 'nobody resets it');
select tests.clear_authentication();
select is(pg_temp.send('chosen'), 0, 'their choice stands');
select is(pg_temp.posts('chosen'), 1, 'nothing is added to it');
select is((select count(*)::int from audit_events where action = 'post.qa_override' and target_id = (select id::text from ids where k = 'unchecked')), 1, 'going past the check is still recorded');

select * from finish();
rollback;
