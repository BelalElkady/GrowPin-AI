begin;
select plan(117);

create temp table fx as select
  tests.create_user('aw-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-000000037001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000037ca01'::uuid as client_a;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'Sahel Dental', owner_a from fx;
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;

create temp table p(name text primary key, id uuid);
create temp table l(name text primary key, id uuid, token text);
create temp table c(n int, link_id uuid, lease_token uuid, attempt int, expires_at timestamptz, files jsonb);
create temp table contact(id uuid);
grant all on p, l, c, contact to authenticated, anon, service_role;

create function pg_temp.post(_name text) returns uuid language sql as $$ select id from p where name = _name $$;
create function pg_temp.link(_name text) returns uuid language sql as $$ select id from l where name = _name $$;
create function pg_temp.tok(_name text) returns text language sql as $$ select token from l where name = _name $$;
create function pg_temp.fpath(_n int, _ext text) returns text language sql as
  $$ select agency_a || '/' || client_a || '/' || lpad(_n::text, 8, '0') || '-0000-0000-0000-000000000000.' || _ext from fx $$;
create function pg_temp.make(_name text, _n int) returns void language plpgsql as $$
begin
  insert into p select _name, public.create_post((select client_a from fx), 'instagram', 'en', jsonb_build_object('topic', _name), null, null);
  if _n is not null then
    perform public.register_work_file(pg_temp.post(_name), pg_temp.fpath(_n, 'png'), _name || '.png', 'image/png');
  end if;
end $$;
create function pg_temp.send(_name text, variadic _posts text[]) returns void language plpgsql as $$
declare _id uuid := public.create_approval_link((select id from contact), array(select pg_temp.post(x) from unnest(_posts) x),
  array(select (select p.edit_version from public.posts p where p.id = pg_temp.post(x)) from unnest(_posts) x));
begin
  insert into l values (_name, _id, public.approval_link_token(_id));
end $$;
create function pg_temp.st(_name text) returns text language sql security definer as
  $$ select preview_status || ':' || attempts from public.approval_links where id = (select id from l where name = _name) $$;
create function pg_temp.items(_name text) returns uuid[] language sql security definer as
  $$ select array_agg(id order by position) from public.approval_items where link_id = (select id from l where name = _name) $$;
create function pg_temp.claim(_n int, _seconds int default 300) returns int language sql as
  $$ with x as (insert into c select _n, w.* from public.worker_claim_previews(_seconds) w returning 1) select count(*)::int from x $$;
create function pg_temp.lease(_n int) returns uuid language sql as $$ select lease_token from c where n = _n $$;
-- What the worker sends back for a claim's files.
create function pg_temp.done(_n int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('file_id', f ->> 'id', 'path', x.path,
           'signed_path', '/storage/v1/object/sign/approval-previews/' || x.path || '?token=sig'))
    from c, jsonb_array_elements(c.files) f, lateral (select c.link_id || '/' || (f ->> 'id') || '.png' as path) x where c.n = _n $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- The bucket --------------------------------------------------------------------
select results_eq($$ select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'approval-previews' $$,
  $$ select false, file_size_limit, allowed_mime_types from storage.buckets where id = 'work-files' $$, 'a private bucket with the same types and size');
select is_empty($$ select policyname from pg_policies where schemaname = 'storage' and (qual like '%approval-previews%' or with_check like '%approval-previews%') $$, 'that no policy opens');

-- Only the worker -----------------------------------------------------------------
select ok(has_function_privilege('service_role', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('authenticated', p.oid, 'execute'), p.proname || ' is the worker''s only')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
   and p.proname in ('worker_claim_previews', 'worker_renew_previews', 'worker_finish_previews', 'worker_fail_previews',
                     'worker_claim_preview_cleanup', 'worker_finish_preview_cleanup', 'worker_expire_approvals', 'worker_orphan_objects') order by p.proname;
select is_empty($$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'worker\_%'
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) $$, 'and so is every other worker function');

-- A link with files ----------------------------------------------------------------
insert into storage.objects (bucket_id, name, metadata) select 'work-files', pg_temp.fpath(n, 'png'), '{"size":1000}'::jsonb from generate_series(1, 9) n;
select tests.authenticate_as(owner_a) from fx;
insert into contact select save_client_contact((select client_a from fx), null, 'Mona', '', 'en', null, null);
select pg_temp.make(v.n, v.f) from (values ('a', 1), ('b', 2), ('c', 3), ('d', 4), ('e', 5), ('f', 6), ('plain', null)) v(n, f);
select lives_ok($$ select add_work_link(pg_temp.post('a'), 'https://drive.example.com/x', 'Raw') $$, 'a post with a file and an outside link');
select lives_ok($$ select register_work_file(pg_temp.post('a'), pg_temp.fpath(7, 'png'), 'gone.png', 'image/png') $$, 'and a file');
select lives_ok($$ select remove_work_file((select id from work_files where name = 'gone.png')) $$, 'that is removed again');
select lives_ok($$ select pg_temp.send('one', 'a', 'b') $$, 'is sent with another');
select is(pg_temp.st('one'), 'queued:0', 'its previews are queued');
select throws_ok($$ select retry_approval_previews(pg_temp.link('one')) $$, 'P0001', 'GP:invalid_input', 'there is nothing to retry yet');
select tests.clear_authentication();
select tests.authenticate_anon();
select is((select get_approval_page(pg_temp.tok('one')) - 'brand'), '{"client_name":"Sahel Dental","contact_name":"Mona","language":"en","time_zone":"UTC","preparing":true,"team":false,"items":[]}'::jsonb, 'the page is preparing and shows no item');
select throws_ok($$ select decide_approval(pg_temp.tok('one'), pg_temp.items('one'), 'approved', null) $$, 'P0001', 'GP:link_unavailable', 'no answer is taken before the files are there');
select tests.clear_authentication();

-- Claiming, a worker that dies, finishing ----------------------------------------------
select tests.authenticate_service();
select is(pg_temp.claim(1), 1, 'the worker claims it');
select results_eq($$ select link_id, attempt, expires_at, (select array_agg(f ->> 'path' order by f ->> 'path') from jsonb_array_elements(files) f), (select array_agg(distinct k) from jsonb_array_elements(files) f, jsonb_object_keys(f) k) from c where n = 1 $$,
  $$ select pg_temp.link('one'), 1, now() + interval '14 days', array[pg_temp.fpath(1, 'png'), pg_temp.fpath(2, 'png')], array['id', 'path'] $$,
  'with the stored files only, not the link or the removed file');
select is(pg_temp.claim(2), 0, 'nobody else gets it while the lease holds');
select is(worker_renew_previews(pg_temp.link('one'), pg_temp.lease(1), 300), true, 'the lease is renewed');
select is(worker_renew_previews(pg_temp.link('one'), gen_random_uuid(), 300), false, 'not by a stranger');
select tests.clear_authentication();
select is((select lease_until from approval_links where id = pg_temp.link('one')), now() + interval '300 seconds', 'for as long as asked');
update approval_links set lease_until = now() - interval '1 second' where id = pg_temp.link('one');
select tests.authenticate_service();
select is(pg_temp.claim(3), 1, 'a lease that ran out is claimed again');
select is((select attempt from c where n = 3), 2, 'as attempt 2');
select is(worker_finish_previews(pg_temp.link('one'), pg_temp.lease(1), pg_temp.done(1)), false, 'the old token can no longer finish');
select is(worker_renew_previews(pg_temp.link('one'), pg_temp.lease(1), 300), false, 'or renew');
select is(worker_fail_previews(pg_temp.link('one'), pg_temp.lease(1), false), false, 'or fail');
select is(pg_temp.st('one'), 'running:2', 'nothing changed');
select throws_ok($$ select worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), null) $$, 'P0001', 'GP:invalid_input', 'finishing needs the files');
select throws_ok($$ select worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), '{}') $$, 'P0001', 'GP:invalid_input', 'as a list');
select throws_ok($$ select worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), pg_temp.done(3) - 0) $$, 'P0001', 'GP:invalid_input', 'every one of them');
select throws_ok($$ select worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), pg_temp.done(3) || (pg_temp.done(3) -> 0)) $$, 'P0001', 'GP:invalid_input', 'each once');
select throws_ok($$ select worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), jsonb_set(pg_temp.done(3), '{0,file_id}', to_jsonb(gen_random_uuid()))) $$, 'P0001', 'GP:invalid_input', 'and no other');
select throws_ok($$ select worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), jsonb_set(pg_temp.done(3), '{0,path}', '"x/y.png"')) $$, 'P0001', 'GP:invalid_input', 'under the link''s own folder');
select throws_ok($$ select worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), jsonb_set(pg_temp.done(3), '{0,signed_path}', '"https://evil.example/approval-previews/x"')) $$, 'P0001', 'GP:invalid_input', 'signed as a path, never another site');
select is(worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), pg_temp.done(3)), true, 'the holder finishes');
select is(worker_finish_previews(pg_temp.link('one'), pg_temp.lease(3), pg_temp.done(3)), false, 'once');
select tests.clear_authentication();
select is(pg_temp.st('one'), 'ready:2', 'the link is ready');
select tests.authenticate_anon();
create temp table page as select get_approval_page(pg_temp.tok('one')) as j;
select is((select j -> 'preparing' from page), 'false'::jsonb, 'the page is no longer preparing');
select ok((select j #>> '{items,0,files,0,url}' like '/storage/v1/object/sign/approval-previews/%?token=sig' and j #>> '{items,0,files,1,url}' = 'https://drive.example.com/x' from page),
  'a file has its signed address, an outside link its own');
select is((select array(select jsonb_object_keys(j #> '{items,0,files,0}') order by 1) from page), array['id','kind','mime','name','url'], 'and no path');
select ok((select strpos(j::text, (select agency_a::text from fx)) = 0 from page), 'the place of the original is not shown');
select lives_ok($$ select decide_approval(pg_temp.tok('one'), pg_temp.items('one'), 'approved', null) $$, 'now answers are taken, all at once');
select tests.clear_authentication();
select is((select count(*)::int from posts where status = 'approved' and id in (pg_temp.post('a'), pg_temp.post('b'))), 2, 'both posts are approved');

-- Failing and trying again ----------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select pg_temp.send('two', 'c');
select tests.clear_authentication();
select tests.authenticate_service();
select is(pg_temp.claim(4), 1, 'attempt 1');
select is(worker_fail_previews(pg_temp.link('two'), pg_temp.lease(4), true), true, 'a failure that may pass');
select is(pg_temp.st('two'), 'queued:1', 'goes back in the queue');
select is(pg_temp.claim(5), 0, 'and is not claimed at once');
select tests.clear_authentication();
select is((select lease_until from approval_links where id = pg_temp.link('two')), now() + interval '30 seconds', 'it waits 30 seconds after attempt 1');
update approval_links set lease_until = now() + interval '1 second' where id = pg_temp.link('two');
select tests.authenticate_service();
select is(pg_temp.claim(5), 0, 'not before the wait is over');
select tests.clear_authentication();
update approval_links set lease_until = now() where id = pg_temp.link('two');
select tests.authenticate_service();
select is(pg_temp.claim(5), 1, 'attempt 2');
select is(worker_fail_previews(pg_temp.link('two'), pg_temp.lease(5), true), true, 'again');
select tests.clear_authentication();
select is((select lease_until from approval_links where id = pg_temp.link('two')), now() + interval '2 minutes', '2 minutes after attempt 2');
update approval_links set lease_until = now() - interval '1 second' where id = pg_temp.link('two');
select tests.authenticate_service();
select is(pg_temp.claim(6), 1, 'attempt 3');
select is(worker_fail_previews(pg_temp.link('two'), pg_temp.lease(6), true), true, 'and again');
select is(pg_temp.st('two'), 'failed:3', 'after 3 attempts it has failed');
select is(pg_temp.claim(7), 0, 'and is not claimed');
select tests.clear_authentication();
select tests.authenticate_anon();
select is((select get_approval_page(pg_temp.tok('two')) -> 'preparing'), 'true'::jsonb, 'the client still sees it as preparing');
select throws_ok($$ select decide_approval(pg_temp.tok('two'), pg_temp.items('two'), 'approved', null) $$, 'P0001', 'GP:link_unavailable', 'and cannot answer');
select tests.clear_authentication();
update approval_links set lease_until = now() + interval '1 hour' where id = pg_temp.link('two');
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select retry_approval_previews(pg_temp.link('two')) $$, 'an editor tries again');
select is(pg_temp.st('two'), 'queued:0', 'from the start');
select tests.clear_authentication();
select tests.authenticate_service();
select is(pg_temp.claim(8), 1, 'it is claimed');
select is(worker_fail_previews(pg_temp.link('two'), pg_temp.lease(8), false), true, 'a failure that cannot pass');
select is(pg_temp.st('two'), 'failed:1', 'fails at once');
select tests.clear_authentication();
update approval_links set preview_status = 'running', attempts = 3, lease_token = gen_random_uuid(), lease_until = now() - interval '1 second' where id = pg_temp.link('two');
select tests.authenticate_service();
select is(pg_temp.claim(9), 0, 'a worker that died on attempt 3 leaves nothing to claim');
select is(pg_temp.st('two'), 'failed:3', 'the link has failed');
select tests.clear_authentication();

-- Withdrawn while it is copied, and the clean-up --------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select pg_temp.send('three', 'd');
select tests.clear_authentication();
select tests.authenticate_service();
select is(pg_temp.claim(10), 1, 'a link is being copied');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select withdraw_approval_link(pg_temp.link('three')) $$, 'and is withdrawn');
select throws_ok($$ select retry_approval_previews(pg_temp.link('three')) $$, 'P0001', 'GP:link_unavailable', 'a withdrawn link is not retried');
select lives_ok($$ select withdraw_approval_link(pg_temp.link('two')) $$, 'so is the failed one');
select tests.clear_authentication();
select tests.authenticate_service();
select is(worker_renew_previews(pg_temp.link('three'), pg_temp.lease(10), 300), false, 'its lease is not renewed');
select results_eq($$ select * from worker_claim_preview_cleanup(10) $$, $$ select pg_temp.link('two') $$, 'clean-up waits for a link still being copied');
select is_empty($$ select * from worker_claim_preview_cleanup(10) $$, 'and lists a link once');
select is(worker_finish_previews(pg_temp.link('three'), pg_temp.lease(10), pg_temp.done(10)), false, 'the copy cannot finish after the withdrawal');
select results_eq($$ select * from worker_claim_preview_cleanup(10) $$, $$ select pg_temp.link('three') $$, 'which frees it for clean-up');
select lives_ok($$ select worker_finish_preview_cleanup(pg_temp.link('three')) $$, 'cleaned');
select tests.clear_authentication();
update approval_links set lease_until = now() - interval '1 second' where id = pg_temp.link('two');
select tests.authenticate_service();
select results_eq($$ select * from worker_claim_preview_cleanup(10) $$, $$ select pg_temp.link('two') $$, 'a clean-up that never finished is listed again later, a finished one is not');
select is_empty($$ select * from worker_claim_preview_cleanup(0) $$, 'as many as asked');
select worker_finish_preview_cleanup(pg_temp.link('two'));
select lives_ok($$ select worker_finish_preview_cleanup(pg_temp.link('one')) $$, 'cleaning a live link');
select tests.clear_authentication();
select is((select previews_deleted_at from approval_links where id = pg_temp.link('one')), null, 'does nothing to it');
select is((select count(*)::int from approval_previews where link_id = pg_temp.link('one')), 2, 'its addresses stay');

-- Given back by a worker that is stopping, and withdrawn while waiting ------------------------
select tests.authenticate_as(owner_a) from fx;
select pg_temp.send('back', 'f');
select tests.clear_authentication();
select tests.authenticate_service();
select is(pg_temp.claim(20), 1, 'a link is claimed by a worker that then stops');
select is(worker_fail_previews(pg_temp.link('back'), gen_random_uuid(), false, true), false, 'only the holder gives it back');
select is(pg_temp.st('back'), 'running:1', 'nothing changed by a stranger');
select is(worker_fail_previews(pg_temp.link('back'), pg_temp.lease(20), false, true), true, 'the holder does');
select is(pg_temp.st('back'), 'queued:0', 'without using the attempt');
select is(worker_fail_previews(pg_temp.link('back'), pg_temp.lease(20), false, true), false, 'once');
select is(pg_temp.claim(21), 1, 'and it is claimed again at once');
select tests.clear_authentication();
update approval_links set attempts = 0 where id = pg_temp.link('back');
select tests.authenticate_service();
select is(worker_fail_previews(pg_temp.link('back'), pg_temp.lease(21), false, true), true, 'given back');
select is(pg_temp.st('back'), 'queued:0', 'attempts never go below 0');
select is(pg_temp.claim(22), 1, 'claimed');
select is(worker_fail_previews(pg_temp.link('back'), pg_temp.lease(22), true), true, 'and fails');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select withdraw_approval_link(pg_temp.link('back')) $$, 'a link waiting to retry is withdrawn');
select tests.clear_authentication();
select is((select lease_until from approval_links where id = pg_temp.link('back')), now() + interval '30 seconds', 'its wait is not made longer');
update approval_links set lease_until = now() - interval '1 second' where id = pg_temp.link('back');
select tests.authenticate_service();
select results_eq($$ select * from worker_claim_preview_cleanup(10) $$, $$ select pg_temp.link('back') $$, 'and once it is over the link is cleared');
select worker_finish_preview_cleanup(pg_temp.link('back'));
select tests.clear_authentication();
select is((select count(*)::int from pg_proc where proname = 'worker_fail_previews'), 1, 'there is one way to fail');

-- Expiry ---------------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select pg_temp.send('four', 'e');
select pg_temp.send('five', 'plain');
select tests.clear_authentication();
select is(pg_temp.st('five'), 'ready:0', 'a link with no files needs no worker');
select tests.authenticate_service();
select is(worker_expire_approvals(), 0, 'nothing has expired');
select tests.clear_authentication();
update approval_links set expires_at = now() where id in (pg_temp.link('one'), pg_temp.link('four'));
select tests.authenticate_service();
select is(pg_temp.claim(11), 0, 'an expired link is not copied');
select is(worker_expire_approvals(), 2, 'both expire');
select is(worker_expire_approvals(), 0, 'once');
select set_eq($$ select * from worker_claim_preview_cleanup(10) $$, $$ values (pg_temp.link('one')), (pg_temp.link('four')) $$, 'and are listed for clean-up');
select worker_finish_preview_cleanup(pg_temp.link('one'));
select tests.clear_authentication();
select is((select count(*)::int from approval_previews where link_id = pg_temp.link('one')), 0, 'cleaning removes the signed addresses');
select set_eq($$ select id, status from posts where id in (pg_temp.post('a'), pg_temp.post('e'), pg_temp.post('plain')) $$,
  $$ values (pg_temp.post('a'), 'approved'::text), (pg_temp.post('e'), 'ready'), (pg_temp.post('plain'), 'with_client') $$, 'only the unanswered posts of expired links are ready again');

-- A file that was sent stays ------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select remove_work_file((select id from work_files where name = 'e.png')) $$, 'a file that was sent is removed from its post');
select pg_temp.send('six', 'e');
select tests.clear_authentication();
select results_eq($$ select number, jsonb_array_length(files) from post_revisions where post_id = pg_temp.post('e') order by 1 $$, $$ values (1, 1), (2, 0) $$, 'the next version is without it, the first still has it');
insert into storage.objects (bucket_id, name) select 'approval-previews', x || '/00000000-0000-0000-0000-000000000001.png'
  from unnest(array[pg_temp.link('five')::text, '00000000-0000-0000-0000-00000000dead', 'junk', repeat('-', 36), repeat('z', 8) || '-0000-0000-0000-000000000000',
                    upper(pg_temp.link('six')::text), pg_temp.link('one')::text, pg_temp.link('four')::text, pg_temp.link('six')::text]) x;
insert into storage.objects (bucket_id, name) values ('approval-previews', 'no-folder.png'), ('approval-previews', '/' || pg_temp.link('five') || '.png');
update storage.objects set created_at = now() - interval '2 hours' where bucket_id in ('work-files', 'approval-previews');
insert into storage.objects (bucket_id, name) values ('approval-previews', '00000000-0000-0000-0000-00000000beef/00000000-0000-0000-0000-000000000001.png');
select tests.authenticate_service();
select set_eq($$ select bucket, path from worker_orphan_objects(100) where path like '00000000-0000-0000-0000-000000037001/%' or bucket = 'approval-previews' $$,
  $$ select 'work-files', pg_temp.fpath(n, 'png') from generate_series(7, 9) n union all
     select 'approval-previews', x || '/00000000-0000-0000-0000-000000000001.png' from unnest(array['00000000-0000-0000-0000-00000000dead', 'junk', repeat('-', 36), repeat('z', 8) || '-0000-0000-0000-000000000000']) x union all
     select 'approval-previews', x from unnest(array['no-folder.png', '/' || pg_temp.link('five') || '.png']) x union all
     select 'approval-previews', pg_temp.link('one') || '/00000000-0000-0000-0000-000000000001.png' $$,
  'the sweep takes old objects with no row or no link, whatever their name, and late copies of a cleared link, never a sent file');
select is_empty($$ select 1 from worker_orphan_objects(100) where split_part(path, '/', 1) in (pg_temp.link('four')::text, pg_temp.link('six')::text) $$,
  'never the copies of a live link, or of an ended one not yet cleared');
select tests.clear_authentication();
update storage.objects set created_at = now() where name like pg_temp.link('one') || '/%';
select tests.authenticate_service();
select is_empty($$ select 1 from worker_orphan_objects(100) where path like pg_temp.link('one') || '/%' $$, 'nor a late copy younger than an hour');
select tests.clear_authentication();

-- Removing files while a link is copied -------------------------------------------------------------
insert into storage.objects (bucket_id, name, metadata) select 'work-files', pg_temp.fpath(n, 'png'), '{"size":1000}'::jsonb from generate_series(10, 11) n;
select tests.authenticate_as(owner_a) from fx;
select pg_temp.make('busy', 10);
select pg_temp.send('busy', 'busy');
select tests.clear_authentication();
select tests.authenticate_service();
select is(pg_temp.claim(20), 1, 'the worker starts copying a link');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select withdraw_approval_link(pg_temp.link('busy'));
select lives_ok($$ select register_work_file(pg_temp.post('busy'), pg_temp.fpath(11, 'png'), 'late.png', 'image/png') $$, 'the link is withdrawn meanwhile and the post gets another file');
select lives_ok($$ select remove_work_file(f.id) from work_files f where f.post_id = pg_temp.post('busy') $$, 'both files are removed');
select tests.clear_authentication();
select results_eq($$ select name, removed_at is not null from work_files where post_id = pg_temp.post('busy') $$, $$ values ('busy.png', true) $$, 'the one being copied keeps its row, the one never sent does not');
update storage.objects set created_at = now() - interval '2 hours' where bucket_id = 'work-files';
select tests.authenticate_service();
select set_eq($$ select path from worker_orphan_objects(100) where path in (pg_temp.fpath(10, 'png'), pg_temp.fpath(11, 'png')) $$, $$ select pg_temp.fpath(11, 'png') $$, 'so the sweep takes only the one no copy can need');
select tests.clear_authentication();

select * from finish();
rollback;
