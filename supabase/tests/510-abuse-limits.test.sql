begin;
select plan(36);

create temp table fx as select
  tests.create_user('al-owner@x.com') as owner_a,
  tests.create_user('al-other@x.com') as owner_b,
  '00000000-0000-0000-0000-000000051001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000051002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000051ca01'::uuid as c1,
  '00000000-0000-0000-0000-00000051ca02'::uuid as c2,
  '00000000-0000-0000-0000-00000051d001'::uuid as d1,
  '00000000-0000-0000-0000-00000051d002'::uuid as d2;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx union all select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx union all select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, website, created_by)
  select c1, agency_a, 'One', 'https://one.test', owner_a from fx union all select c2, agency_b, 'Two', null, owner_b from fx;
insert into client_documents(id, agency_id, client_id, file_name, mime, size_bytes, storage_path, parse_status, uploaded_by)
  select d1, agency_a, c1, 'a.pdf', 'application/pdf', 1, agency_a || '/' || c1 || '/' || d1 || '.pdf', 'parsed', owner_a from fx union all
  select d2, agency_b, c2, 'b.pdf', 'application/pdf', 1, agency_b || '/' || c2 || '/' || d2 || '.pdf', 'parsed', owner_b from fx;
create temp table res(k text primary key, v uuid);
grant all on res to authenticated, anon, service_role;

-- AI summaries and website answers -----------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into res select 'job', request_digest('document', d1) from fx;
select tests.clear_authentication();
-- The worker puts its own job back: that is not another request.
update digests set status = 'failed' where id = (select v from res where k = 'job');
select tests.authenticate_service();
select lives_ok($$ select worker_record_digest((select v from res where k = 'job'), 'pending', null, null, null, 'timeout', 0, 0, null, 0) $$, 'the worker puts a job back');
select tests.clear_authentication();
select is((select count(*)::int from private.summary_requests where agency_id = (select agency_a from fx)), 1, 'which does not count');

select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select request_digest('document', d1) from fx, generate_series(1, 98) $$, 'an agency may ask up to 99 times in a day');
insert into res select 'snap', record_website_snapshot((select c1 from fx), 'https://one.test', 'ok', null, '[]', 'We sell boxes.');
select lives_ok($$ select request_website_answers((select v from res where k = 'snap'), 'en') $$, 'the 100th may be a website''s answers');
select lives_ok($$ select request_website_answers((select v from res where k = 'snap'), 'en') $$, 'asking for ones already on their way costs nothing');
select throws_ok($$ select request_digest('document', d1) from fx $$, 'P0001', 'GP:limit_summaries', 'the 101st is refused');
insert into res select 'snap2', record_website_snapshot((select c1 from fx), 'https://one.test', 'ok', null, '[]', 'We sell boxes.');
select throws_ok($$ select request_website_answers((select v from res where k = 'snap2'), 'en') $$, 'P0001', 'GP:limit_summaries', 'for a website too');
select tests.authenticate_as(owner_b) from fx;
select lives_ok($$ select request_digest('document', d2) from fx $$, 'another agency is not held back');
select tests.clear_authentication();
update private.summary_requests set created_at = now() - interval '25 hours';
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select request_digest('document', d1) from fx $$, 'a day later there is room again');
select tests.clear_authentication();
select is((select count(*)::int from private.summary_requests where agency_id = (select agency_a from fx)), 1, 'and the old requests are forgotten');
update agencies set created_at = now() - interval '90 days' where id = (select agency_a from fx);
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select request_digest('document', d1) from fx $$, 'P0001', 'GP:trial_ended', 'an agency whose trial ended asks for nothing');
select tests.clear_authentication();
update agencies set created_at = now() where id = (select agency_a from fx);
select is((select relrowsecurity from pg_class where oid = 'private.summary_requests'::regclass), true, 'the count is closed to browsers');

-- Invitations --------------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select invite_member((select agency_a from fx), 'one@x.com', 'viewer') from generate_series(1, 5) $$, 'the same address may be invited five times in a day');
select throws_ok($$ select invite_member((select agency_a from fx), ' ONE@x.com', 'viewer') $$, 'P0001', 'GP:limit_invitations', 'not a sixth time');
select is((select count(*)::int from invitations where email = 'one@x.com' and revoked_at is null), 1, 'and the invitation it has stays open');
select lives_ok($$ select invite_member((select agency_a from fx), 'two@x.com', 'viewer') $$, 'another address can be');
select tests.clear_authentication();
insert into invitations(agency_id, email, role, created_by, revoked_at) select agency_a, 'n' || n || '@x.com', 'viewer', owner_a, now() from fx, generate_series(1, 44) n;
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select invite_member((select agency_a from fx), 'three@x.com', 'viewer') $$, 'P0001', 'GP:limit_invitations', 'an agency sends 50 in a day');
select tests.clear_authentication();
update invitations set created_at = now() - interval '25 hours' where revoked_at is not null;
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select invite_member((select agency_a from fx), 'one@x.com', 'viewer') $$, 'a day later it can again');
select tests.clear_authentication();

-- Files nobody registered --------------------------------------------------------------------------
create function pg_temp.obj(_n int, _ext text) returns text language sql as $$
  select agency_a || '/' || c1 || '/00000000-0000-0000-0000-0000005100' || lpad(_n::text, 2, '0') || '.' || _ext from fx $$;
insert into storage.objects(bucket_id, name, metadata, created_at)
  select 'client-files', storage_path, '{"size": 1}', now() - interval '2 hours' from client_documents where id = (select d1 from fx);
grant execute on function pg_temp.obj(int, text) to public;
insert into storage.objects(bucket_id, name, metadata, created_at) values
  ('client-files', pg_temp.obj(1, 'pdf'), '{"size": 1}', now() - interval '2 hours'),
  ('client-files', pg_temp.obj(2, 'csv'), '{"size": 1}', now() - interval '50 minutes'),
  ('client-files', pg_temp.obj(3, 'csv'), '{"size": 1}', now() - interval '40 minutes');
select tests.authenticate_service();
select set_eq($$ select path from worker_orphan_objects(1000) where bucket = 'client-files' and path like (select agency_a from fx) || '/%' $$,
  $$ select pg_temp.obj(1, 'pdf') $$, 'the sweep takes a client file without a row after an hour, never one with a row');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select register_client_data_file((select c1 from fx), pg_temp.obj(2, 'csv'), 'x.csv', 'crm') $$, 'P0001', 'GP:not_found', 'one about to be swept can no longer be registered');
select lives_ok($$ select register_client_data_file((select c1 from fx), pg_temp.obj(3, 'csv'), 'x.csv', 'crm') $$, 'a younger one can');
select tests.clear_authentication();
update storage.objects set created_at = now() - interval '2 hours' where name = pg_temp.obj(3, 'csv');
select tests.authenticate_service();
select is_empty($$ select 1 from worker_orphan_objects(1000) where path = pg_temp.obj(3, 'csv') $$, 'and then stays');
select tests.clear_authentication();

-- Logos no kit uses --------------------------------------------------------------------------------
create function pg_temp.logo(_folder uuid, _n int) returns text language sql as $$
  select _folder || '/00000000-0000-0000-0000-00000051f00' || _n || '.png' $$;
insert into storage.objects(bucket_id, name, created_at)
  select 'brand-logos', pg_temp.logo(f, n), now() - interval '2 hours' from fx, unnest(array[agency_a, c1]) f, generate_series(1, 3) n;
grant execute on function pg_temp.logo(uuid, int) to public;
insert into brand_kits(agency_id, display_name, primary_color, accent_color, logo_light, logo_dark)
  select agency_a, 'A', '#112233', '#ffaa00', pg_temp.logo(agency_a, 1), pg_temp.logo(agency_a, 2) from fx;
insert into client_brand_kits(client_id, agency_id, display_name, primary_color, accent_color, logo_light, logo_dark)
  select c1, agency_a, 'C', '#112233', '#ffaa00', pg_temp.logo(c1, 1), pg_temp.logo(c1, 2) from fx;
select tests.authenticate_service();
select set_eq($$ select path from worker_orphan_objects(1000) where bucket = 'brand-logos' and path like '%51f00%' $$,
  $$ select pg_temp.logo(f, 3) from fx, unnest(array[agency_a, c1]) f $$, 'the sweep takes logos no kit uses, and leaves the light and dark ones in use');
select tests.clear_authentication();

-- How many files an hour ---------------------------------------------------------------------------
update storage.objects set created_at = now() - interval '2 hours' where bucket_id in ('client-files', 'work-files', 'brand-logos');
create function pg_temp.up(_bucket text, _folder text, _ext text, _count int) returns void language sql as $$
  insert into storage.objects(bucket_id, name) select _bucket, _folder || '/' || gen_random_uuid() || '.' || _ext from generate_series(1, _count) $$;
grant execute on function pg_temp.up(text, text, text, int) to public;
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select pg_temp.up('client-files', agency_a || '/' || c1, 'pdf', 1) from fx, generate_series(1, 100) $$, 'a project takes 100 client files in an hour');
select throws_ok($$ select pg_temp.up('client-files', agency_a || '/' || c1, 'pdf', 1) from fx $$, '42501', null, 'not more');
select lives_ok($$ select pg_temp.up('work-files', agency_a || '/' || c1, 'png', 1) from fx, generate_series(1, 300) $$, 'and 300 designs');
select throws_ok($$ select pg_temp.up('work-files', agency_a || '/' || c1, 'png', 1) from fx $$, '42501', null, 'not more');
select lives_ok($$ select pg_temp.up('brand-logos', agency_a::text, 'png', 1) from fx, generate_series(1, 100) $$, 'and a kit 100 logos');
select throws_ok($$ select pg_temp.up('brand-logos', agency_a::text, 'png', 1) from fx $$, '42501', null, 'not more');
select tests.clear_authentication();
update storage.objects set created_at = now() - interval '61 minutes' where bucket_id = 'client-files';
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select pg_temp.up('client-files', agency_a || '/' || c1, 'pdf', 1) from fx $$, 'an hour later there is room again');
select tests.clear_authentication();

-- Meta's deletion requests -------------------------------------------------------------------------
-- Signed with the secret "app-secret" outside the database: {"algorithm":"HMAC-SHA256","user_id":"42","issued_at":2}
create temp table sr as select 'rB9gdVNZ4p5l2waVTdhRJEeFH_sSgP-2adDZ4VweQOI.eyJhbGdvcml0aG0iOiJITUFDLVNIQTI1NiIsInVzZXJfaWQiOiI0MiIsImlzc3VlZF9hdCI6Mn0'::text as good;
grant select on sr to anon, authenticated, service_role;
select tests.authenticate_anon();
select lives_ok($$ select request_meta_deletion('junk') $$, 'before the worker has given the app secret, a request is kept for it to check');
select throws_ok($$ select worker_set_meta_secret('x') $$, '42501', null, 'a visitor cannot give the secret');
select tests.clear_authentication();
select tests.authenticate_service();
select worker_set_meta_secret('an old one');
select lives_ok($$ select worker_set_meta_secret('app-secret') $$, 'the worker gives the secret, and a new one replaces it');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select request_meta_deletion(x) from sr, unnest(array['junk', 'junk.' || split_part(good, '.', 2)]) x $$, 'P0001', 'GP:invalid_input', 'then nobody can file a request Meta did not sign');
select isnt((select request_meta_deletion(good) from sr), null, 'and one Meta signed is filed');
select tests.clear_authentication();
select is((select count(*)::int from vault.secrets where name = 'meta_app_secret'), 1, 'the secret is kept once, in Vault');

select * from finish();
rollback;
