begin;
select plan(81);

create temp table fx as select
  tests.create_user('wf-owner@x.com') as owner_a,
  tests.create_user('wf-strat@x.com') as strat_a,
  tests.create_user('wf-other@x.com') as strat_other,
  tests.create_user('wf-viewer@x.com') as viewer_a,
  tests.create_user('wf-support@x.com') as support,
  tests.create_user('wf-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000f1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000f2001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000fca01'::uuid as client_a,
  '00000000-0000-0000-0000-0000000fca02'::uuid as client_a2,
  '00000000-0000-0000-0000-0000000fcb01'::uuid as client_b;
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

-- Object names: a1..a9 and b1.. belong to client_a; the others are wrong in one way.
create function pg_temp.path(_n int, _ext text, _client uuid default '00000000-0000-0000-0000-0000000fca01',
                             _agency uuid default '00000000-0000-0000-0000-0000000f1001') returns text
language sql as $$ select _agency || '/' || _client || '/' || lpad(_n::text, 8, '0') || '-0000-0000-0000-000000000000.' || _ext $$;
grant execute on function pg_temp.path(int, text, uuid, uuid) to authenticated, anon, service_role;
create temp table p(id uuid);
grant all on p to authenticated, anon;

-- The bucket -----------------------------------------------------------------
select results_eq($$ select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'work-files' $$,
  $$ values (false, 52428800::bigint, array['image/png','image/jpeg','image/webp','image/gif','video/mp4','application/pdf']) $$,
  'the bucket is private, holds 50 MB a file and only the six types');

-- Uploading ------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
insert into p select create_post((select client_a from fx), 'instagram', 'en', '{"topic":"Launch"}', null, null);
select lives_ok($$ insert into storage.objects (bucket_id, name, metadata)
  select 'work-files', pg_temp.path(n, e), jsonb_build_object('size', 1000)
    from (values (1,'png'),(2,'mp4'),(3,'pdf'),(4,'jpg'),(5,'gif'),(6,'webp'),(7,'png'),(8,'png'),(9,'png'),(10,'png'),(11,'png'),(12,'png'),(13,'png'),(14,'png'),(15,'png')) v(n, e) $$,
  'an editor uploads for their client');
select throws_ok($$ insert into storage.objects (bucket_id, name) select 'work-files', pg_temp.path(20, 'svg') $$, '42501', null, 'not an SVG name');
select throws_ok($$ insert into storage.objects (bucket_id, name) select 'work-files', pg_temp.path(20, 'mov') $$, '42501', null, 'nor a MOV name');
select throws_ok($$ insert into storage.objects (bucket_id, name) select 'work-files', pg_temp.path(20, 'png', client_a2) from fx $$, '42501', null, 'not for a client the strategist is not assigned to');
select throws_ok($$ insert into storage.objects (bucket_id, name) select 'work-files', pg_temp.path(20, 'png', client_a, agency_b) from fx $$, '42501', null, 'not under another agency''s folder');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ insert into storage.objects (bucket_id, name) select 'work-files', pg_temp.path(20, 'png') $$, '42501', null, 'a viewer cannot upload');
select isnt_empty($$ select 1 from storage.objects where bucket_id = 'work-files' $$, 'a viewer reads the objects');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from storage.objects where bucket_id = 'work-files' $$, 'another agency sees none');
select tests.clear_authentication();

-- Objects made as the owner of the database, for what the policies keep users from doing.
insert into storage.objects (bucket_id, name, metadata)
  select 'work-files', pg_temp.path(30, 'png', client_a2), '{"size":1000}'::jsonb from fx union all
  select 'work-files', pg_temp.path(31, 'png', client_a, agency_b), '{"size":1000}'::jsonb from fx union all
  select 'work-files', pg_temp.path(32, 'png'), '{"size":52428801}'::jsonb;

-- Registering ----------------------------------------------------------------
-- An object may be registered until it is 45 minutes old; the sweep takes it only after an hour.
update storage.objects set created_at = now() - interval '44 minutes' where name = pg_temp.path(1, 'png');
update storage.objects set created_at = now() - interval '46 minutes' where name = pg_temp.path(13, 'png');
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(99, 'png'), 'a.png', 'image/png') $$, 'P0001', 'GP:not_found', 'a missing object is refused');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(30, 'png', (select client_a2 from fx)), 'a.png', 'image/png') $$, 'P0001', 'GP:invalid_input', 'a path of another client is refused');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(31, 'png', _agency => (select agency_b from fx)), 'a.png', 'image/png') $$, 'P0001', 'GP:invalid_input', 'a path under another agency is refused');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(1, 'png'), 'a.png', 'image/jpeg') $$, 'P0001', 'GP:unsupported_type', 'a type that does not match the extension is refused');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(1, 'png'), 'a.png', 'image/svg+xml') $$, 'P0001', 'GP:unsupported_type', 'so is a type that is not allowed');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(1, 'png'), 'a.png', null) $$, 'P0001', 'GP:unsupported_type', 'and no type');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(32, 'png'), 'a.png', 'image/png') $$, 'P0001', 'GP:file_too_large', 'over 50 MB is refused');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(1, 'png'), '  ', 'image/png') $$, 'P0001', 'GP:invalid_input', 'a name is needed');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(1, 'png'), repeat('x', 256), 'image/png') $$, 'P0001', 'GP:invalid_input', 'of at most 255 characters');
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(1, 'png'), 'تصميم.png', 'image/png') $$, 'an editor registers a design');
select results_eq($$ select kind, name, mime, size_bytes, position, url, removed_at, uploaded_by, agency_id, client_id from work_files $$,
  $$ select 'file'::text, 'تصميم.png'::text, 'image/png'::text, 1000::bigint, 1, null::text, null::timestamptz, strat_a, agency_a, client_a from fx $$,
  'with the size Storage reports');
select is((select edit_version from posts), 2, 'the post has a new edit version');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(1, 'png'), 'again.png', 'image/png') $$, 'P0001', 'GP:invalid_input', 'an object is registered once');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(13, 'png'), 'late.png', 'image/png') $$, 'P0001', 'GP:not_found', 'an object older than 45 minutes is no longer registered');
-- Another post registers the same object between the check and the insert, stood in for by a
-- trigger that gets its row in first.
select tests.clear_authentication();
create function pg_temp.race() returns trigger language plpgsql as $$
declare _other public.work_files;
begin
  if pg_trigger_depth() = 1 then
    _other := new;
    _other.id := gen_random_uuid();
    insert into public.work_files select (_other).*;
  end if;
  return new;
end $$;
create trigger race before insert on public.work_files for each row execute function pg_temp.race();
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(14, 'png'), 'race.png', 'image/png') $$, 'P0001', 'GP:invalid_input', 'two registrations at once give the same refusal');
select tests.clear_authentication();
drop trigger race on public.work_files;
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(2, 'mp4'), 'clip.mp4', 'video/mp4') $$, 'a video');
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(3, 'pdf'), 'deck.pdf', 'application/pdf') $$, 'a PDF');
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(4, 'jpg'), 'a.jpg', 'image/jpeg') $$, 'a JPEG');
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(5, 'gif'), 'a.gif', 'image/gif') $$, 'a GIF');
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(6, 'webp'), 'a.webp', 'image/webp') $$, 'a WebP');

-- Links ----------------------------------------------------------------------
select lives_ok($$ select add_work_link((select id from p), 'https://drive.example.com/file?id=1', 'Raw video') $$, 'an editor adds a link');
select results_eq($$ select kind, url, storage_path, size_bytes, position from work_files where kind = 'link' $$,
  $$ values ('link'::text, 'https://drive.example.com/file?id=1'::text, null::text, null::bigint, 7) $$, 'after the files');
select throws_ok($$ select add_work_link((select id from p), 'http://example.com', 'x') $$, 'P0001', 'GP:invalid_input', 'only https');
select throws_ok($$ select add_work_link((select id from p), 'javascript:alert(1)', 'x') $$, 'P0001', 'GP:invalid_input', 'no script address');
select throws_ok($$ select add_work_link((select id from p), 'https://exa mple.com', 'x') $$, 'P0001', 'GP:invalid_input', 'no spaces');
select throws_ok($$ select add_work_link((select id from p), 'https://example.com/' || repeat('x', 1981), 'x') $$, 'P0001', 'GP:invalid_input', 'at most 2,000 characters');
select throws_ok($$ select add_work_link((select id from p), 'https://example.com', '') $$, 'P0001', 'GP:invalid_input', 'a link has a name');

-- Ten per post ---------------------------------------------------------------
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(n, 'png'), 'x.png', 'image/png') from generate_series(7, 9) n $$, 'ten items fit');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(10, 'png'), 'x.png', 'image/png') $$, 'P0001', 'GP:invalid_input', 'an eleventh file does not');
select throws_ok($$ select add_work_link((select id from p), 'https://example.com', 'x') $$, 'P0001', 'GP:invalid_input', 'nor an eleventh link');

-- Removing -------------------------------------------------------------------
select lives_ok($$ select remove_work_file((select id from work_files where kind = 'link')) $$, 'an editor removes an item of a post never sent');
select is((select count(*)::int from work_files), 9, 'its row is gone');
select tests.clear_authentication();
-- As if the post was sent with two of its files: only its versions say which.
update posts set revision = 1 where id = (select id from p);
insert into post_revisions(agency_id, client_id, post_id, number, content, files)
  select agency_a, client_a, (select id from p), 1, '{}',
         (select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name)) from work_files f where f.name in ('deck.pdf', 'a.gif')) from fx;
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select remove_work_file((select id from work_files where name = 'deck.pdf')) $$, 'and one that was sent');
select isnt((select removed_at from work_files where name = 'deck.pdf'), null, 'whose row is kept, marked removed');
select throws_ok($$ select remove_work_file((select id from work_files where name = 'deck.pdf')) $$, 'P0001', 'GP:not_found', 'it is removed once');
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(10, 'png'), 'x.png', 'image/png') from generate_series(1, 1) $$, 'a removed item does not count toward the ten');
select lives_ok($$ select add_work_link((select id from p), 'https://example.com', 'x') $$, 'two places were free');
select lives_ok($$ select remove_work_file((select id from work_files where kind = 'link')) $$, 'make room again');
select is_empty($$ select 1 from work_files where kind = 'link' $$, 'an item added after the post was sent, and never sent itself, leaves no row');

-- Storage per plan -----------------------------------------------------------
select tests.clear_authentication();
select results_eq($$ select storage_gb from plans order by sort_order $$, $$ values (5), (5), (5), (5) $$, 'every plan starts with 5 GB');
select tests.authenticate_as(viewer_a) from fx;
select results_eq($$ select used_bytes, limit_bytes from agency_storage((select agency_a from fx)) $$,
  $$ values (10000::bigint, 5368709120::bigint) $$, 'members see what is used, removed files included while they exist');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select * from agency_storage((select agency_a from fx)) $$, 'P0001', 'GP:not_allowed', 'another agency does not');
select throws_ok($$ select admin_set_plan_storage('trial', 10) $$, 'P0001', 'GP:not_allowed', 'only platform admins set a plan''s storage');
select tests.clear_authentication();
select tests.authenticate_as(support) from fx;
select throws_ok($$ select admin_set_plan_storage('trial', 0) $$, 'P0001', 'GP:invalid_input', 'at least 1 GB');
select throws_ok($$ select admin_set_plan_storage('trial', 10001) $$, 'P0001', 'GP:invalid_input', 'at most 10,000');
select throws_ok($$ select admin_set_plan_storage('trial', null) $$, 'P0001', 'GP:invalid_input', 'and a number');
select throws_ok($$ select admin_set_plan_storage('nope', 1) $$, 'P0001', 'GP:not_found', 'of a plan that exists');
select lives_ok($$ select admin_set_plan_storage('trial', 1) $$, 'an admin sets it');
select tests.clear_authentication();
-- 1 GB, all but 1,000 bytes of it taken.
update work_files set size_bytes = 1073741824 - 9000 - 1000 where name = 'تصميم.png';
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(11, 'png'), 'last.png', 'image/png') $$, 'a file that takes the last space fits');
select lives_ok($$ select remove_work_file((select id from work_files where name = 'a.gif')) $$, 'removing a file that was sent');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(12, 'png'), 'over.png', 'image/png') $$, 'P0001', 'GP:limit_storage', 'frees no storage, so the next is refused');
select lives_ok($$ select remove_work_file((select id from work_files where storage_path = pg_temp.path(7, 'png'))) $$, 'removing one of the same post that was never sent');
select is((select limit_bytes - used_bytes from agency_storage((select agency_a from fx))), 1000::bigint, 'frees its storage at once');
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(15, 'png'), 'fits.png', 'image/png') $$, 'and the next one fits');

-- Status ---------------------------------------------------------------------
select tests.clear_authentication();
update work_files set size_bytes = 1000 where name = 'تصميم.png';
update posts set status = 'approved' where id = (select id from p);
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select register_work_file((select id from p), pg_temp.path(12, 'png'), 'new.png', 'image/png') $$, 'a file is added to an approved post');
select is((select status from posts), 'draft', 'which becomes a draft again');
select tests.clear_authentication();
update posts set status = 'ready' where id = (select id from p);
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select remove_work_file((select id from work_files where name = 'new.png')) $$, 'a file is removed from a ready post');
select is((select status from posts), 'draft', 'which becomes a draft again too');
select tests.clear_authentication();
update posts set status = 'with_client' where id = (select id from p);
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(13, 'png'), 'n.png', 'image/png') $$, 'P0001', 'GP:post_locked', 'no file while the client has it');
select throws_ok($$ select add_work_link((select id from p), 'https://example.com', 'x') $$, 'P0001', 'GP:post_locked', 'no link either');
select throws_ok($$ select remove_work_file((select id from work_files where name = 'clip.mp4')) $$, 'P0001', 'GP:post_locked', 'and nothing is removed');

-- Who may --------------------------------------------------------------------
select tests.clear_authentication();
update posts set status = 'draft' where id = (select id from p);
select tests.authenticate_as(viewer_a) from fx;
select isnt_empty($$ select 1 from work_files $$, 'a viewer reads the files');
select throws_ok($$ select register_work_file((select id from p), pg_temp.path(13, 'png'), 'n.png', 'image/png') $$, 'P0001', 'GP:not_allowed', 'and cannot add one');
select throws_ok($$ select add_work_link((select id from p), 'https://example.com', 'x') $$, 'P0001', 'GP:not_allowed', 'nor a link');
select throws_ok($$ select remove_work_file((select id from work_files where name = 'clip.mp4')) $$, 'P0001', 'GP:not_allowed', 'nor remove one');
select throws_ok($$ delete from work_files $$, '42501', null, 'no direct writes');
select tests.clear_authentication();
select tests.authenticate_as(strat_other) from fx;
select is_empty($$ select 1 from work_files $$, 'an unassigned strategist sees none');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select 1 from work_files $$, '42501', null, 'anon has no access');
select tests.clear_authentication();

-- Objects stay ---------------------------------------------------------------
-- The Storage API sets this before it deletes; without it no SQL delete is allowed at all.
select set_config('storage.allow_delete_query', 'true', true);
select tests.authenticate_as(owner_a) from fx;
delete from storage.objects where bucket_id = 'work-files';
update storage.objects set name = name || '.x' where bucket_id = 'work-files';
select tests.clear_authentication();
select is((select count(*)::int from storage.objects where bucket_id = 'work-files' and name not like '%.x'), 18, 'no signed-in user can delete or rename an object');

-- Orphans --------------------------------------------------------------------
update storage.objects set created_at = now() - interval '2 hours' where bucket_id = 'work-files' and name <> pg_temp.path(14, 'png');
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select * from worker_orphan_objects(10) $$, '42501', null, 'only the worker lists orphans');
select tests.clear_authentication();
select tests.authenticate_service();
select set_eq($$ select path from worker_orphan_objects(100) where bucket = 'work-files' $$,
  $$ select pg_temp.path(n, 'png') from unnest(array[7, 12, 13, 32]) n
     union all select pg_temp.path(30, 'png', client_a2) from fx union all select pg_temp.path(31, 'png', client_a, agency_b) from fx $$,
  'old objects with no row, removed ones that were never sent included: never a sent file''s, never a new upload');
select is((select count(*)::int from worker_orphan_objects(2)), 2, 'as many as asked');
select tests.clear_authentication();

select * from finish();
rollback;
