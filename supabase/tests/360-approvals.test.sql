begin;
select plan(256);

create temp table fx as select
  tests.create_user('ap-owner@x.com') as owner_a,
  tests.create_user('ap-strat@x.com') as strat_a,
  tests.create_user('ap-other@x.com') as strat_other,
  tests.create_user('ap-viewer@x.com') as viewer_a,
  tests.create_user('ap-support@x.com') as support,
  tests.create_user('ap-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-000000036001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000036002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000036ca01'::uuid as client_a,
  '00000000-0000-0000-0000-00000036ca02'::uuid as client_a2,
  '00000000-0000-0000-0000-00000036cb01'::uuid as client_b;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, strat_other, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a, agency_a, 'Sahel Dental', owner_a from fx union all
  select client_a2, agency_a, 'Nakhla', owner_a from fx union all
  select client_b, agency_b, 'B', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a, strat_a, agency_a from fx union all
  select client_a, viewer_a, agency_a from fx;
insert into platform_admins(user_id) select support from fx;

create temp table p(name text primary key, id uuid);
create temp table k(name text primary key, id uuid);
create temp table l(name text primary key, id uuid, token text);
grant all on p, k, l to authenticated, anon, service_role;

create function pg_temp.post(_name text) returns uuid language sql as $$ select id from p where name = _name $$;
create function pg_temp.contact(_name text) returns uuid language sql as $$ select id from k where name = _name $$;
create function pg_temp.link(_name text) returns uuid language sql as $$ select id from l where name = _name $$;
create function pg_temp.tok(_name text) returns text language sql as $$ select token from l where name = _name $$;
create function pg_temp.posts(variadic _names text[]) returns uuid[] language sql as
  $$ select array_agg(p.id order by n.o) from unnest(_names) with ordinality n(name, o) join p on p.name = n.name $$;
-- The edit each post is in now, in the same order; null for a post that is not there.
create function pg_temp.bases(_posts uuid[]) returns int[] language sql security definer as
  $$ select array_agg((select edit_version from public.posts where id = x.id) order by x.o) from unnest(_posts) with ordinality x(id, o) $$;
create function pg_temp.make(_name text) returns void language sql as
  $$ insert into p select _name, public.create_post((select client_a from fx), 'instagram', 'en', jsonb_build_object('topic', _name, 'caption_en', 'Hello'), null, null) $$;
create function pg_temp.send(_name text, variadic _posts text[]) returns void language plpgsql as $$
declare
  _ids uuid[] := pg_temp.posts(variadic _posts);
  _id uuid := public.create_approval_link(pg_temp.contact('mona'), _ids, pg_temp.bases(_ids));
begin
  insert into l values (_name, _id, public.approval_link_token(_id));
end $$;
-- Read past the access rules: the open or answered item of a post in a link, and a post's row.
create function pg_temp.item(_link text, _post text) returns uuid language sql security definer as
  $$ select i.id from public.approval_items i where i.link_id = (select id from l where name = _link) and i.post_id = (select id from p where name = _post) $$;
create function pg_temp.st(_name text) returns text language sql security definer as
  $$ select status || '|' || revision from public.posts where id = (select id from p where name = _name) $$;
create function pg_temp.ev(_name text) returns int language sql security definer as
  $$ select edit_version from public.posts where id = (select id from p where name = _name) $$;
-- Everything a decision or a reading could change, as one text.
create function pg_temp.everything() returns text language sql security definer as $$
  select md5((select string_agg(x::text, ';' order by x.id) from public.posts x)
    || (select string_agg(x::text, ';' order by x.id) from public.approval_items x)
    || (select string_agg(x::text, ';' order by x.id) from public.approval_links x)) $$;

grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- Who can call what ----------------------------------------------------------
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is for signed-in people only')
  from unnest(array[
    'public.create_post(uuid, text, text, jsonb, date, time)', 'public.save_post(uuid, int, jsonb)',
    'public.schedule_post(uuid, date, time)', 'public.submit_for_review(uuid)', 'public.approve_internal(uuid, int)',
    'public.return_to_draft(uuid)', 'public.mark_posted(uuid)', 'public.unmark_posted(uuid)', 'public.delete_post(uuid)',
    'public.add_post_comment(uuid, text)', 'public.add_calendar_posts(uuid, int, int[], boolean)',
    'public.register_work_file(uuid, text, text, text)', 'public.add_work_link(uuid, text, text)', 'public.remove_work_file(uuid)',
    'public.create_approval_link(uuid, uuid[], int[])', 'public.approval_link_token(uuid)', 'public.withdraw_approval_link(uuid)',
    'public.retry_approval_previews(uuid)', 'public.record_approval(uuid, uuid, int, text)', 'public.delete_client_contact(uuid)']) f;
select ok(has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is public')
  from unnest(array['public.get_approval_page(text)', 'public.decide_approval(text, uuid[], text, text)']) f;
select is_empty($$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
     and p.proname in ('lock_post', 'lock_client_work', 'close_links', 'new_revision', 'link_files', 'has_visible_text', 'link_is_live', 'check_sendable', 'refuse_update', 'posted_needs_approval') $$,
  'the helpers are not callable');
select is_empty($$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and (p.proname like '%approval%' or p.proname like 'worker\_%preview%')
     and (not p.prosecdef or not coalesce(p.proconfig @> array['search_path=""'], false)) $$,
  'every approval function is security definer with an empty search path');
select is((select provolatile::text from pg_proc where proname = 'get_approval_page'), 's', 'reading the page is stable, so it cannot write');

select is_empty($$ select t from unnest(array['post_revisions', 'approval_links', 'approval_items', 'approval_previews']) t
  where not exists (select 1 from pg_index x join pg_attribute a on a.attrelid = x.indrelid and a.attnum = x.indkey[0]
                     where x.indrelid = ('public.' || t)::regclass and a.attname = 'client_id') $$, 'each table is indexed by client, for its deletion');

-- Setting up -----------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into k select 'other', save_client_contact((select client_a2 from fx), null, 'Omar', '', 'en', null, null);
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
insert into k select 'mona', save_client_contact((select client_a from fx), null, 'Mona', 'Owner', 'ar', 'mona@secret.example', '+201001234567');
select pg_temp.make(n) from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) n;
insert into p select 'full', create_post((select client_a from fx), 'tiktok', 'en',
  '{"topic":"T","caption_en":"C","format":"Reel","cta":"Book","sound":"S","category":"SECRETCAT","pillar":"SECRETPIL","visual_direction":"SECRETVIS","aspect_ratio":"SECRETASP","image_prompt":"SECRETIMG"}', '2027-01-04', '18:30');
select lives_ok($$ select add_post_comment(pg_temp.post('full'), 'SECRETCOMMENT') $$, 'a team comment');
select lives_ok($$ select add_work_link(pg_temp.post('full'), 'https://drive.example.com/x', 'Raw video') $$, 'an outside link');
select tests.clear_authentication();
insert into work_files(agency_id, client_id, post_id, kind, name, url, position, removed_at)
  select agency_a, client_a, pg_temp.post('full'), 'link', 'REMOVED', 'https://removed.example.com', 9, now() from fx;
select tests.authenticate_as(owner_a) from fx;
insert into p select 'elsewhere', create_post((select client_a2 from fx), 'x', 'en', '{"topic":"E"}', null, null);
select tests.clear_authentication();

-- What a link needs ----------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('a'), pg_temp.bases(pg_temp.posts('a'))) $$, 'P0001', 'GP:brand_kit_missing', 'a brand kit is needed first');
select tests.clear_authentication();
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select create_approval_link(pg_temp.contact('other'), pg_temp.posts('a'), pg_temp.bases(pg_temp.posts('a'))) $$, 'P0001', 'GP:invalid_input', 'a contact of another client');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('a', 'elsewhere'), pg_temp.bases(pg_temp.posts('a', 'elsewhere'))) $$, 'P0001', 'GP:invalid_input', 'posts of two clients');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), array[pg_temp.post('a'), gen_random_uuid()], '{1,1}') $$, 'P0001', 'GP:invalid_input', 'an unknown post');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('a', 'a'), pg_temp.bases(pg_temp.posts('a', 'a'))) $$, 'P0001', 'GP:invalid_input', 'a post twice');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), '{}', '{}') $$, 'P0001', 'GP:invalid_input', 'no post');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), null, '{}') $$, 'P0001', 'GP:invalid_input', 'nothing at all');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), array[pg_temp.post('a'), null], '{1,1}') $$, 'P0001', 'GP:invalid_input', 'a missing id');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), array(select gen_random_uuid() from generate_series(1, 61)), array(select 1 from generate_series(1, 61))) $$, 'P0001', 'GP:invalid_input', 'more than 60');
select throws_ok($$ select create_approval_link(null, pg_temp.posts('a'), pg_temp.bases(pg_temp.posts('a'))) $$, 'P0001', 'GP:not_allowed', 'no contact');
select is((select count(*)::int from post_revisions), 0, 'a refusal leaves no version behind');
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select create_approval_link(pg_temp.contact('mona'), x.ids, pg_temp.bases(x.ids)) from (select array(select create_post((select client_a from fx), 'x', 'en', '{}', null, null) from generate_series(1, 60)) as ids) x $$, '60 posts fit');
select tests.clear_authentication();
delete from approval_links;
delete from posts where channel = 'x' and client_id = (select client_a from fx);

-- Send, approve, post --------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select pg_temp.send('one', 'a', 'full') $$, 'an editor sends two drafts');
select ok(pg_temp.tok('one') ~ '^[0-9a-f]{64}$', 'the token is 64 hex characters');
select is(pg_temp.st('a') || ' ' || pg_temp.st('full'), 'with_client|1 with_client|1', 'both are with the client, in version 1');
select is(pg_temp.ev('a'), 2, 'sending is a new edit version');
select throws_ok($$ select save_post(pg_temp.post('a'), 1, '{"topic":"x"}') $$, 'P0001', 'GP:post_locked', 'and the text is locked');
select results_eq($$ select preview_status, contact_name, language, expires_at, created_by, contact_id from approval_links $$,
  $$ select 'ready'::text, 'Mona'::text, 'ar'::text, now() + interval '14 days', strat_a, pg_temp.contact('mona') from fx $$,
  'no stored file: ready at once, for 14 days, in the contact''s language');
select results_eq($$ select number, content ->> 'category', scheduled_on, scheduled_time, created_by, files -> 0 ->> 'name', jsonb_array_length(files),
    array(select jsonb_object_keys(files -> 0) order by 1) from post_revisions where post_id = pg_temp.post('full') $$,
  $$ select 1, 'SECRETCAT'::text, '2027-01-04'::date, '18:30'::time, strat_a, 'Raw video'::text, 1, array['id','kind','mime','name','path','size','url'] from fx $$,
  'the version is a full copy without removed files');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('b', 'a'), pg_temp.bases(pg_temp.posts('b', 'a'))) $$, 'P0001', 'GP:post_locked', 'a post waits in one live link');
select is(pg_temp.st('b'), 'draft|0', 'and the other post was not sent');
select tests.clear_authentication();

select tests.authenticate_anon();
create temp table page as select get_approval_page(pg_temp.tok('one')) as j;
grant all on page to authenticated, anon;
select is((select array(select jsonb_object_keys(j) order by 1) from page), array['brand','client_name','contact_name','items','language','preparing','team','time_zone'], 'the page has exactly these parts');
select is((select j - 'items' - 'brand' from page), '{"client_name":"Sahel Dental","contact_name":"Mona","language":"ar","time_zone":"UTC","preparing":false,"team":false}'::jsonb, 'names, language and time zone');
select is((select j -> 'brand' ->> 'display_name' from page), 'Nile Studio', 'the agency brand');
select is((select array(select jsonb_object_keys(j #> '{items,1}') order by 1) from page),
  array['channel','content','decision','files','id','language','note','scheduled_on','scheduled_time'], 'an item has exactly these parts');
select is((select j #> '{items,1,content}' from page), '{"topic":"T","caption_en":"C","format":"Reel","cta":"Book","sound":"S"}'::jsonb, 'the text without the five team-only parts');
select is((select j #> '{items,1,files}' from page) #- '{0,id}', '[{"kind":"link","name":"Raw video","mime":null,"url":"https://drive.example.com/x"}]'::jsonb, 'an outside link keeps its own address');
select is((select array[j #>> '{items,0,content,topic}', j #>> '{items,1,scheduled_on}', j #>> '{items,1,scheduled_time}'] from page), array['a', '2027-01-04', '18:30:00'], 'in the order chosen, with the date');
select ok((select j::text !~* 'secret|removed|20100|storage_path|"path"|token' from page), 'no comment, email, phone, production note or path');

-- Reading changes nothing
create temp table before as select pg_temp.everything() as sum;
grant all on before to anon;
do $$ begin for i in 1..10 loop perform public.get_approval_page(pg_temp.tok('one')); end loop; end $$;
select is(pg_temp.everything(), (select sum from before), 'reading the page ten times changes nothing');

-- Deciding ---------------------------------------------------------------------
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a')], 'maybe', null) $$, 'P0001', 'GP:invalid_input', 'an unknown decision');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a')], null, null) $$, 'P0001', 'GP:invalid_input', 'no decision');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), '{}', 'approved', null) $$, 'P0001', 'GP:invalid_input', 'no item');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a'), pg_temp.item('one', 'a')], 'approved', null) $$, 'P0001', 'GP:invalid_input', 'an item twice');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a')], 'approved', repeat('x', 2001)) $$, 'P0001', 'GP:invalid_input', 'a note over 2,000 characters');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a')], 'changes', null) $$, 'P0001', 'GP:invalid_input', 'changes need a note');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a')], 'changes', E' \n\t') $$, 'P0001', 'GP:invalid_input', 'that is not blank');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a')], 'changes', chr(8203) || chr(65279) || ' ' || chr(8206)) $$, 'P0001', 'GP:invalid_input', 'nor made of characters nobody sees');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a'), pg_temp.item('one', 'full')], 'changes', 'Fix') $$, 'P0001', 'GP:invalid_input', 'changes are asked one post at a time');
select is(pg_temp.everything(), (select sum from before), 'refusals change nothing');
select lives_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a')], 'approved', chr(8203)) $$, 'the client approves');
select is(pg_temp.st('a'), 'approved|1', 'the post is approved');
select is(pg_temp.ev('a'), 3, 'a decision is a new edit version');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'a')], 'changes', 'No!') $$, 'P0001', 'GP:already_answered', 'a second answer is refused');
create temp table before2 as select pg_temp.everything() as sum;
grant all on before2 to anon;
select throws_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'full'), pg_temp.item('one', 'a')], 'approved', null) $$, 'P0001', 'GP:already_answered', 'one answered item refuses them all');
select is(pg_temp.everything(), (select sum from before2), 'and changes nothing at all');
select tests.clear_authentication();
select results_eq($$ select decision, note, decided_via, decided_at, recorded_by, closed_at from approval_items where id = pg_temp.item('one', 'a') $$,
  $$ values ('approved'::text, null::text, 'link'::text, now(), null::uuid, null::timestamptz) $$, 'the first answer stays, an invisible note is none');
select is((select actor_id is null and metadata @> '{"via":"link","decision":"approved","contact":"Mona"}' from audit_events where action = 'approval.decided'), true, 'the decision is audited');
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select save_post(pg_temp.post('a'), 2, '{"topic":"stale"}') $$, 'P0001', 'GP:post_conflict', 'a page from before the answer cannot cancel the approval');
select is(pg_temp.st('a'), 'approved|1', 'which stays');
select lives_ok($$ select mark_posted(pg_temp.post('a')) $$, 'an approved post is marked as posted');
select tests.clear_authentication();

-- Ask for changes, edit, send again, approve -----------------------------------
select tests.authenticate_anon();
select lives_ok($$ select decide_approval(pg_temp.tok('one'), array[pg_temp.item('one', 'full')], 'changes', '  Brighter ') $$, 'the client asks for changes');
select is(pg_temp.st('full') || '|' || pg_temp.ev('full'), 'changes_requested|1|4', 'the post says so');
select is((select get_approval_page(pg_temp.tok('one')) #>> '{items,1,note}'), 'Brighter', 'the page shows what they wrote');
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
select is(save_post(pg_temp.post('full'), 4, '{"topic":"T2","caption_en":"C2"}'), 5, 'the text is fixed');
select lives_ok($$ select pg_temp.send('two', 'full') $$, 'and sent again');
select tests.clear_authentication();
select tests.authenticate_anon();
select lives_ok($$ select decide_approval(pg_temp.tok('two'), array[pg_temp.item('two', 'full')], 'approved', 'Great') $$, 'and approved');
select is((select get_approval_page(pg_temp.tok('one')) #>> '{items,1,content,topic}'), 'T', 'the first link still shows the first version');
select tests.clear_authentication();
select results_eq($$ select r.number, r.content ->> 'topic', i.decision, i.note from approval_items i join post_revisions r on r.id = i.revision_id where i.post_id = pg_temp.post('full') order by 1 $$,
  $$ values (1, 'T'::text, 'changes'::text, 'Brighter'::text), (2, 'T2', 'approved', 'Great') $$, 'each version keeps its own answer');

-- Editing after approval removes it --------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select is(save_post(pg_temp.post('full'), pg_temp.ev('full'), '{"topic":"T3"}'), 8, 'an approved post is edited');
select throws_ok($$ select mark_posted(pg_temp.post('full')) $$, 'P0001', 'GP:not_approved', 'and can no longer be posted');
select tests.clear_authentication();

-- Nothing becomes posted except from approved -----------------------------------
select throws_ok($$ update posts set status = 'posted' where id = pg_temp.post('full') $$, 'P0001', 'GP:not_approved', 'not even by a direct update');
select throws_ok($$ insert into posts(agency_id, client_id, channel, language, content, status) select agency_a, client_a, 'x', 'en', '{}', 'posted' from fx $$, 'P0001', 'GP:not_approved', 'nor by an insert');
select lives_ok($$ update posts set created_by = null where id = pg_temp.post('a') $$, 'a posted row can still be touched');
select is(pg_temp.st('a'), 'posted|1', 'and stays posted');

-- Versions never change -----------------------------------------------------------
select throws_ok($$ update post_revisions set content = '{}' $$, 'P0001', 'GP:not_allowed', 'a version is never updated, even as the owner of the database');
select throws_ok($$ update post_revisions set number = number $$, 'P0001', 'GP:not_allowed', 'not even to the same value');

-- Withdrawing ---------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select pg_temp.send('w', 'b', 'c') $$, 'two more are sent');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select decide_approval(pg_temp.tok('w'), array[pg_temp.item('two', 'full')], 'approved', null) $$, 'P0001', 'GP:link_unavailable', 'an item of another link');
select throws_ok($$ select decide_approval(pg_temp.tok('w'), array[pg_temp.item('w', 'b'), gen_random_uuid()], 'approved', null) $$, 'P0001', 'GP:link_unavailable', 'or an unknown one');
select lives_ok($$ select decide_approval(pg_temp.tok('w'), array[pg_temp.item('w', 'b')], 'approved', null) $$, 'one is approved');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select withdraw_approval_link(pg_temp.link('w')) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot withdraw');
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select withdraw_approval_link(pg_temp.link('w')) $$, 'an editor withdraws the link');
select is(pg_temp.st('b') || ' ' || pg_temp.st('c'), 'approved|1 ready|1', 'the unanswered post is ready, the answered one stays approved');
select is(pg_temp.ev('c'), 2, 'withdrawing changes no text, so no new edit version');
select lives_ok($$ select withdraw_approval_link(pg_temp.link('w')) $$, 'a second withdrawal does nothing');
select throws_ok($$ select save_post(pg_temp.post('c'), 1, '{"topic":"stale"}') $$, 'P0001', 'GP:post_conflict', 'a page from before the sending still cannot save over it');
select throws_ok($$ select withdraw_approval_link(gen_random_uuid()) $$, 'P0001', 'GP:not_allowed', 'an unknown link looks like someone else''s');
select tests.clear_authentication();
select results_eq($$ select post_id = pg_temp.post('c'), closed_at is not null, decision from approval_items where link_id = pg_temp.link('w') order by position $$,
  $$ values (false, false, 'approved'::text), (true, true, null) $$, 'only the unanswered item is closed');
select tests.authenticate_anon();
select is(get_approval_page(pg_temp.tok('w')), null, 'the page is gone');
select throws_ok($$ select decide_approval(pg_temp.tok('w'), array[pg_temp.item('w', 'c')], 'approved', null) $$, 'P0001', 'GP:link_unavailable', 'and a late tap is refused');
select is(pg_temp.st('c'), 'ready|1', 'the post stays ready');
create temp table bad_tokens as select * from (values (repeat('0', 64), 'an unknown token'), ('abc', 'a short one'), (repeat('Z', 64), 'a malformed one'), ('', 'an empty one'), (null, 'none')) v(t, d);
select is(get_approval_page(t), null, 'no page for ' || d) from bad_tokens;
select throws_ok(format('select decide_approval(%L, array[gen_random_uuid()], ''approved'', null)', t), 'P0001', 'GP:link_unavailable', 'no decision for ' || d) from bad_tokens;
select tests.clear_authentication();

-- Expiry ----------------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select pg_temp.send('x', 'c', 'd', 'e') $$, 'three are sent, one of them again');
select tests.clear_authentication();
select is((select max(number) from post_revisions where post_id = pg_temp.post('c')), 2, 'as version 2');
select tests.authenticate_anon();
select lives_ok($$ select decide_approval(pg_temp.tok('x'), array[pg_temp.item('x', 'e')], 'approved', null) $$, 'one is answered in time');
select tests.clear_authentication();
update approval_links set expires_at = now() where id = pg_temp.link('x');
select tests.authenticate_anon();
select is(get_approval_page(pg_temp.tok('x')), null, 'an expired link has no page');
select throws_ok($$ select decide_approval(pg_temp.tok('x'), array[pg_temp.item('x', 'd')], 'approved', null) $$, 'P0001', 'GP:link_unavailable', 'and takes no decision, before any sweep');
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
-- The base is the one from before the expiry: closing the link in the same call must not refuse it.
select is(save_post(pg_temp.post('d'), 2, '{"topic":"Edited"}'), 3, 'saving first closes the client''s expired links');
select is(pg_temp.st('c') || ' ' || pg_temp.st('d') || ' ' || pg_temp.st('e'), 'ready|2 draft|1 approved|1', 'every unanswered post of the link is free again');
select tests.clear_authentication();
select is((select actor_id is null and target_id = pg_temp.link('x')::text from audit_events where action = 'approval.expired'), true, 'expiry is audited, and nobody did it');
select isnt((select expired_at from approval_links where id = pg_temp.link('x')), null, 'the link is marked expired');

-- Sending closes them as well.
insert into approval_links(agency_id, client_id, contact_name, language, token, expires_at, preview_status)
  select agency_a, client_a, 'Old', 'en', repeat('a', 64), now() - interval '1 day', 'ready' from fx;
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('h'), pg_temp.bases(pg_temp.posts('h'))) $$, 'sending');
select tests.clear_authentication();
select isnt((select expired_at from approval_links where contact_name = 'Old'), null, 'closes expired links too');

-- A post stuck in an expired link can be sent again at once.
update approval_links set expires_at = now() where id = (select link_id from approval_items where post_id = pg_temp.post('h'));
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select pg_temp.send('h2', 'h') $$, 'a post of an expired link is sent again');
select tests.clear_authentication();
update approval_links set expires_at = now() where id = pg_temp.link('h2');
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select add_work_link(pg_temp.post('h'), 'https://x.example', 'x') $$, 'or gets a file');
select is(pg_temp.st('h'), 'draft|2', 'and is a draft again');
select lives_ok($$ select pg_temp.send('h3', 'h') $$, 'sent a third time');
select tests.clear_authentication();
update approval_links set expires_at = now() where id = pg_temp.link('h3');
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select withdraw_approval_link(pg_temp.link('h3')) $$, 'withdrawing a link past its date');
select tests.clear_authentication();
select results_eq($$ select withdrawn_at is null, expired_at is null from approval_links where id = pg_temp.link('h3') $$, $$ values (true, false) $$, 'records that it expired');
select is(pg_temp.st('h'), 'ready|3', 'and frees the post');

-- Internal review --------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select submit_for_review(pg_temp.post('f')) $$, 'a post in internal review');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('f'), pg_temp.bases(pg_temp.posts('f'))) $$, 'P0001', 'GP:post_locked', 'is not sent, even with review switched off since');
select set_client_internal_review((select client_a from fx), true);
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('f'), pg_temp.bases(pg_temp.posts('f'))) $$, 'P0001', 'GP:review_required', 'with review on it must be approved first');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('g'), pg_temp.bases(pg_temp.posts('g'))) $$, 'P0001', 'GP:review_required', 'so must a draft');
select throws_ok($$ select record_approval(pg_temp.post('g'), pg_temp.contact('mona'), pg_temp.ev('g'), null) $$, 'P0001', 'GP:review_required', 'also when recording an approval');
select tests.clear_authentication();
update posts set status = 'changes_requested' where id = pg_temp.post('g');
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('g'), pg_temp.bases(pg_temp.posts('g'))) $$, 'P0001', 'GP:review_required', 'and a post with changes requested');
select lives_ok($$ select approve_internal(pg_temp.post('f'), 1) $$, 'once approved internally');
select lives_ok($$ select pg_temp.send('f', 'f') $$, 'it is sent');

-- Recording an approval ----------------------------------------------------------------
select throws_ok($$ select record_approval(pg_temp.post('f'), pg_temp.contact('other'), pg_temp.ev('f'), null) $$, 'P0001', 'GP:invalid_input', 'the contact must be the client''s');
select throws_ok($$ select record_approval(pg_temp.post('f'), null, pg_temp.ev('f'), null) $$, 'P0001', 'GP:invalid_input', 'and is required');
select throws_ok($$ select record_approval(pg_temp.post('f'), pg_temp.contact('mona'), pg_temp.ev('f'), repeat('x', 2001)) $$, 'P0001', 'GP:invalid_input', 'a note is at most 2,000 characters');
select lives_ok($$ select record_approval(pg_temp.post('f'), pg_temp.contact('mona'), pg_temp.ev('f'), 'TEAMNOTE by phone') $$, 'an approval given by phone, for a post in a live link');
select results_eq($$ select decision, decided_via, recorded_by, note, link_id from approval_items where post_id = pg_temp.post('f') $$,
  $$ select 'approved'::text, 'recorded'::text, owner_a, 'TEAMNOTE by phone'::text, pg_temp.link('f') from fx $$, 'is stored as recorded, by whom');
select is(pg_temp.st('f') || '|' || pg_temp.ev('f'), 'approved|1|3', 'it counts, for the version already sent');
select throws_ok($$ select record_approval(pg_temp.post('f'), pg_temp.contact('mona'), pg_temp.ev('f'), null) $$, 'P0001', 'GP:post_locked', 'an approved post needs no second one');
select set_client_internal_review((select client_a from fx), false);
select tests.clear_authentication();
select tests.authenticate_anon();
select is((select get_approval_page(pg_temp.tok('f')) #> '{items,0}' ->> 'decision'), 'approved', 'the client''s page shows the item as answered');
select ok((select get_approval_page(pg_temp.tok('f'))::text !~ 'TEAMNOTE'), 'without the team''s note');
select throws_ok($$ select decide_approval(pg_temp.tok('f'), array[pg_temp.item('f', 'f')], 'changes', 'No') $$, 'P0001', 'GP:already_answered', 'and the client cannot answer again');
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select record_approval(pg_temp.post('g'), pg_temp.contact('mona'), pg_temp.ev('g'), chr(8203)) $$, 'an approval with no link at all');
select results_eq($$ select i.link_id, i.decided_via, i.recorded_by, i.note, r.number, r.content ->> 'topic' from approval_items i join post_revisions r on r.id = i.revision_id where i.post_id = pg_temp.post('g') $$,
  $$ select null::uuid, 'recorded'::text, strat_a, null::text, 1, 'g'::text from fx $$, 'makes its own version');
select is(pg_temp.st('g') || '|' || pg_temp.ev('g'), 'approved|1|2', 'the post is approved, in a new edit version');
select lives_ok($$ select mark_posted(pg_temp.post('g')) $$, 'a recorded approval is enough to post');
select throws_ok($$ select record_approval(pg_temp.post('g'), pg_temp.contact('mona'), pg_temp.ev('g'), null) $$, 'P0001', 'GP:post_locked', 'a posted post is not approved again');
select throws_ok($$ select record_approval(gen_random_uuid(), pg_temp.contact('mona'), 1, null) $$, 'P0001', 'GP:not_allowed', 'nor an unknown one');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action = 'approval.recorded' and metadata @> '{"via":"recorded","decision":"approved","contact":"Mona"}'), 2, 'both are audited');

-- Readers ---------------------------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select isnt_empty($$ select id, contact_name, expires_at, preview_status from approval_links $$, 'a viewer reads the links');
select isnt_empty($$ select * from approval_items $$, 'the answers');
select isnt_empty($$ select * from post_revisions $$, 'and the versions');
select throws_ok($$ select token from approval_links $$, '42501', null, 'but not the token');
select throws_ok($$ select lease_token from approval_links $$, '42501', null, 'nor the worker''s lease');
select throws_ok($$ select lease_until from approval_links $$, '42501', null, 'or its end');
select throws_ok($$ select * from approval_previews $$, '42501', null, 'nor the preview addresses');
select throws_ok($$ select approval_link_token(pg_temp.link('f')) $$, 'P0001', 'GP:not_allowed', 'and cannot ask for the token');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('c'), pg_temp.bases(pg_temp.posts('c'))) $$, 'P0001', 'GP:not_allowed', 'or send');
select throws_ok($$ select record_approval(pg_temp.post('c'), pg_temp.contact('mona'), pg_temp.ev('c'), null) $$, 'P0001', 'GP:not_allowed', 'or record');
select throws_ok($$ select retry_approval_previews(pg_temp.link('f')) $$, 'P0001', 'GP:not_allowed', 'or retry');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select token from approval_links $$, '42501', null, 'an owner does not read it from the table either');
select throws_ok($$ insert into approval_items(agency_id, client_id, post_id, revision_id, position) select agency_a, client_a, pg_temp.post('c'), gen_random_uuid(), 1 from fx $$, '42501', null, 'no direct item');
select throws_ok($$ update approval_items set decision = 'approved' $$, '42501', null, 'no direct answer');
select throws_ok($$ update approval_links set withdrawn_at = null $$, '42501', null, 'no direct link change');
select throws_ok($$ insert into post_revisions(agency_id, client_id, post_id, number, content) select agency_a, client_a, pg_temp.post('c'), 9, '{}' from fx $$, '42501', null, 'no direct version');
select grant_support_access((select client_a from fx), 24);
select tests.clear_authentication();
select tests.authenticate_as(support) from fx;
select isnt_empty($$ select id from approval_links $$, 'support reads');
select throws_ok($$ select approval_link_token(pg_temp.link('f')) $$, 'P0001', 'GP:not_allowed', 'and gets no token');
select tests.clear_authentication();
select tests.authenticate_as(strat_other) from fx;
select is((select count(*)::int from approval_items) + (select count(*)::int from post_revisions) + (select count(id)::int from approval_links), 0, 'an unassigned strategist reads nothing');
select throws_ok($$ select withdraw_approval_link(pg_temp.link('f')) $$, 'P0001', 'GP:not_allowed', 'and withdraws nothing');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is((select count(*)::int from approval_items) + (select count(*)::int from post_revisions) + (select count(id)::int from approval_links), 0, 'nor does another agency');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('c'), pg_temp.bases(pg_temp.posts('c'))) $$, 'P0001', 'GP:not_allowed', 'which cannot send');
select throws_ok($$ select approval_link_token(pg_temp.link('f')) $$, 'P0001', 'GP:not_allowed', 'or get the token');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok('select 1 from ' || t, '42501', null, 'anon has no access to ' || t) from unnest(array['post_revisions', 'approval_links', 'approval_items', 'approval_previews']) t;
select tests.clear_authentication();

-- The token never leaves
select is((select count(*)::int from audit_events a, approval_links x where a::text like '%' || x.token || '%'), 0, 'no audit row holds a token');
select results_eq($$ select action, count(*)::int from audit_events where action like 'approval.%' and agency_id = (select agency_a from fx) group by 1 order by 1 $$,
  $$ values ('approval.decided', 5), ('approval.expired', 5), ('approval.recorded', 2), ('approval.sent', 9), ('approval.withdrawn', 1) $$, 'every step is audited once');

-- An approval is recorded only for the version on screen ----------------------------------------
create temp table seen(sum text);
grant all on seen to authenticated;
select tests.authenticate_as(strat_a) from fx;
select pg_temp.make(n) from unnest(array['r1', 'r2']) n;
-- A colleague saves between the phone call and the click.
select is(save_post(pg_temp.post('r1'), 1, '{"topic":"Never seen"}'), 2, 'a post changes after the client heard it');
insert into seen select pg_temp.everything();
select throws_ok($$ select record_approval(pg_temp.post('r1'), pg_temp.contact('mona'), 1, null) $$, 'P0001', 'GP:post_conflict', 'the approval of the old text is refused');
select throws_ok($$ select record_approval(pg_temp.post('r1'), pg_temp.contact('mona'), null, null) $$, 'P0001', 'GP:post_conflict', 'so is one that names no edit');
select is(pg_temp.everything(), (select sum from seen), 'and nothing changed');
-- Withdrawn, edited and sent again between the two.
select lives_ok($$ select pg_temp.send('r2a', 'r2') $$, 'a post is sent, in edit 2');
select lives_ok($$ select withdraw_approval_link(pg_temp.link('r2a')) $$, 'withdrawn');
select is(save_post(pg_temp.post('r2'), 2, '{"topic":"Second"}'), 3, 'edited');
select lives_ok($$ select pg_temp.send('r2b', 'r2') $$, 'and sent again');
truncate seen;
insert into seen select pg_temp.everything();
select throws_ok($$ select record_approval(pg_temp.post('r2'), pg_temp.contact('mona'), 2, null) $$, 'P0001', 'GP:post_conflict', 'an approval of version 1 does not land on version 2');
select throws_ok($$ select record_approval(pg_temp.post('r2'), pg_temp.contact('mona'), null, null) $$, 'P0001', 'GP:post_conflict', 'nor one that names no edit');
select is(pg_temp.everything(), (select sum from seen), 'and nothing changed there either');
select lives_ok($$ select record_approval(pg_temp.post('r2'), pg_temp.contact('mona'), 4, null) $$, 'the version on screen is approved');
select is(pg_temp.st('r2'), 'approved|2', 'as version 2');
select tests.clear_authentication();
-- What a send that commits just before the lock looks like to this call: with the client, but in no
-- link it holds. The edit is the right one, so only that check refuses it.
update posts set status = 'with_client' where id = pg_temp.post('r1');
truncate seen;
insert into seen select pg_temp.everything();
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select record_approval(pg_temp.post('r1'), pg_temp.contact('mona'), pg_temp.ev('r1'), null) $$, 'P0001', 'GP:post_conflict', 'a post waiting in a link this call does not hold is refused');
select is(pg_temp.everything(), (select sum from seen), 'and stays as it was');
select tests.clear_authentication();

-- Sending names the edits on the sender's screen ----------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select pg_temp.make(n) from unnest(array['s1', 's2']) n;
select is(save_post(pg_temp.post('s2'), 1, '{"topic":"Never seen"}'), 2, 'one of two posts changes after the sender read it');
truncate seen;
insert into seen select pg_temp.everything();
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1', 's2'), '{1,1}') $$, 'P0001', 'GP:post_conflict', 'an older edit refuses the whole link');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1', 's2'), '{2,1}') $$, 'P0001', 'GP:post_conflict', 'each number belongs to the post in its place');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1', 's2'), '{1,3}') $$, 'P0001', 'GP:post_conflict', 'an edit that does not exist yet is no better');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1', 's2'), '{1,null}') $$, 'P0001', 'GP:post_conflict', 'nor is a missing one');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1', 's2'), '{1}') $$, 'P0001', 'GP:invalid_input', 'one number too few');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1', 's2'), '{1,2,3}') $$, 'P0001', 'GP:invalid_input', 'one too many');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1', 's2'), '{}') $$, 'P0001', 'GP:invalid_input', 'none');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1', 's2'), null) $$, 'P0001', 'GP:invalid_input', 'or no list');
select is(pg_temp.everything(), (select sum from seen), 'and nothing changed');
select lives_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s2', 's1'), '{2,1}') $$, 'the edits on screen, in the order of the posts, are sent');
select is(pg_temp.st('s1') || ' ' || pg_temp.st('s2'), 'with_client|1 with_client|1', 'both of them');
select tests.clear_authentication();
-- An expired link keeps the edit number, so a page that shows its posts as ready can send, save and
-- record with what it shows.
update approval_links set expires_at = now() where id = (select link_id from approval_items where post_id = pg_temp.post('s1'));
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('s1'), '{2}') $$, 'a post of an expired link is sent with the number it had');
select lives_ok($$ select record_approval(pg_temp.post('s2'), pg_temp.contact('mona'), 3, null) $$, 'and the other one recorded');
select is(pg_temp.st('s1') || ' ' || pg_temp.st('s2'), 'with_client|2 approved|2', 'each in a new version');
select tests.clear_authentication();

-- The client answers, not the agency's team ---------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select pg_temp.make(n) from unnest(array['t1', 't2', 't3']) n;
select pg_temp.send('t', 't1', 't2', 't3');
select tests.clear_authentication();
truncate seen;
insert into seen select pg_temp.everything();
grant all on seen to anon;
create temp table reader(place int, name text, id uuid);
insert into reader select x.place, x.name, x.id from fx, lateral (values (1, 'the owner', owner_a), (2, 'an assigned strategist', strat_a),
  (3, 'an assigned viewer', viewer_a), (4, 'support with a grant', support)) x(place, name, id);
create temp table told(name text, page jsonb, refusal text);
grant all on reader, told to authenticated, anon;
do $$ declare _r record; _refusal text; begin
  for _r in select * from reader order by place loop
    perform tests.authenticate_as(_r.id);
    foreach _refusal in array array['approved', 'changes'] loop
      begin
        perform public.decide_approval(pg_temp.tok('t'), array[pg_temp.item('t', 't1')], _refusal, 'Tapped by a colleague');
        insert into told values (_r.name, public.get_approval_page(pg_temp.tok('t')), 'none');
      exception when raise_exception then
        insert into told values (_r.name, public.get_approval_page(pg_temp.tok('t')), sqlerrm);
      end;
    end loop;
    perform tests.clear_authentication();
  end loop;
end $$;
select is((select array_agg(refusal) from told t where t.name = r.name), array['GP:not_allowed', 'GP:not_allowed'], r.name || ' cannot answer for the client') from reader r order by place;
select is((select array_agg(distinct page -> 'team') from told t where t.name = r.name), array['true'::jsonb], 'and the page knows it') from reader r order by place;
select is(pg_temp.everything(), (select sum from seen), 'nothing was recorded');
select tests.authenticate_anon();
select is((select get_approval_page(pg_temp.tok('t')) - 'team'), (select page - 'team' from told limit 1), 'a visitor sees the same posts');
select is((select get_approval_page(pg_temp.tok('t')) -> 'team'), 'false'::jsonb, 'and is not the team');
select lives_ok($$ select decide_approval(pg_temp.tok('t'), array[pg_temp.item('t', 't1')], 'approved', null) $$, 'who is signed out answers');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is((select get_approval_page(pg_temp.tok('t')) -> 'team'), 'false'::jsonb, 'another agency''s owner is not the team');
select lives_ok($$ select decide_approval(pg_temp.tok('t'), array[pg_temp.item('t', 't2')], 'approved', null) $$, 'and answers like any holder of the link');
select tests.clear_authentication();
select tests.authenticate_as(strat_other) from fx;
select is((select get_approval_page(pg_temp.tok('t')) -> 'team'), 'false'::jsonb, 'nor is a colleague who cannot see this client');
select lives_ok($$ select decide_approval(pg_temp.tok('t'), array[pg_temp.item('t', 't3')], 'changes', 'Brighter') $$, 'who answers too');
select tests.clear_authentication();
select is(pg_temp.st('t1') || ' ' || pg_temp.st('t2') || ' ' || pg_temp.st('t3'), 'approved|1 approved|1 changes_requested|1', 'all three count');

-- An approval taken away -----------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select return_to_draft(pg_temp.post('t1')) $$, 'the team takes a post back to draft after the client approved it');
select throws_ok($$ select record_approval(pg_temp.post('t1'), pg_temp.contact('mona'), 3, null) $$, 'P0001', 'GP:post_conflict', 'a page from before cannot record an approval');
select throws_ok($$ select create_approval_link(pg_temp.contact('mona'), pg_temp.posts('t1'), '{3}') $$, 'P0001', 'GP:post_conflict', 'or send it');
select throws_ok($$ select mark_posted(pg_temp.post('t1')) $$, 'P0001', 'GP:not_approved', 'or mark it as posted');
select is((select decision from approval_items where id = pg_temp.item('t', 't1')), 'approved', 'what the client answered stays on record');
select tests.clear_authentication();

-- A contact that is deleted leaves the record ------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select delete_client_contact(pg_temp.contact('mona')) $$, 'a contact with links is deleted');
select results_eq($$ select distinct contact_id, contact_name from approval_links where contact_name <> 'Old' $$, $$ values (null::uuid, 'Mona'::text) $$, 'and the links keep the name');

-- Comments and dates that say nothing ----------------------------------------------------------
select throws_ok($$ select add_post_comment(pg_temp.post('c'), chr(8203) || chr(8288) || chr(160)) $$, 'P0001', 'GP:invalid_input', 'a comment nobody can see');
select throws_ok($$ select add_post_comment(pg_temp.post('c'), E'\n\t') $$, 'P0001', 'GP:invalid_input', 'or of line breaks only');
select lives_ok($$ select add_post_comment(pg_temp.post('c'), 'م' || chr(8204) || 'ن') $$, 'a joiner inside a word is fine');
select lives_ok($$ select add_post_comment(pg_temp.post('c'), '👍') $$, 'and so is an emoji');
select throws_ok($$ select schedule_post(pg_temp.post('c'), 'infinity', null) $$, 'P0001', 'GP:invalid_input', 'a post has a real date');
select throws_ok($$ select schedule_post(pg_temp.post('c'), '-infinity', '10:00') $$, 'P0001', 'GP:invalid_input', 'on either side');
select throws_ok($$ select create_post((select client_a from fx), 'x', 'en', '{}', 'infinity', null) $$, 'P0001', 'GP:invalid_input', 'also when it is made');
select tests.clear_authentication();
insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, options, counts_toward_usage, cost_ceiling_usd)
  select '00000000-0000-0000-0000-00000036dd01', agency_a, client_a, 'content_calendar', 'en', 'completed', 'pass',
         '{"data":{"calendar":[{"date":"infinity","channel_key":"x","topic":"T"}]}}', '{"channel":"x","language":"en"}', false, 2 from fx;
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select add_calendar_posts('00000000-0000-0000-0000-00000036dd01', 1, '{1}', false) $$, 'P0001', 'GP:invalid_input', 'or added from a calendar');
select tests.clear_authentication();

-- The client goes, and everything with it --------------------------------------------------------
select lives_ok($$ delete from clients where id = (select client_a from fx) $$, 'a client with versions, links and answers can be deleted');
select is((select count(*)::int from approval_items) + (select count(*)::int from post_revisions) + (select count(*)::int from approval_links), 0, 'nothing stays');

select * from finish();
rollback;
