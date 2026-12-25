begin;
select plan(39);

-- Fixture (as postgres) ---------------------------------------------------
create temp table fx as select
  tests.create_user('dp-owner@x.com') as owner_a,
  tests.create_user('dp-admin@x.com') as admin_a,
  tests.create_user('dp-strat@x.com') as strat,
  tests.create_user('dp-viewer@x.com') as viewer,
  tests.create_user('dp-other@x.com') as owner_b,
  tests.create_user('dp-support@x.com') as support,
  '00000000-0000-0000-0000-00000045a001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000045b001'::uuid as agency_b,
  '00000000-0000-0000-0000-00000045c001'::uuid as doomed,
  '00000000-0000-0000-0000-00000045c002'::uuid as kept,
  '00000000-0000-0000-0000-00000045c003'::uuid as spaced;
grant select on fx to authenticated, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx union all select agency_b, 'B', owner_b from fx;
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 't' from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, admin_a, 'admin' from fx union all
  select agency_a, strat, 'strategist' from fx union all
  select agency_a, viewer, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select doomed, agency_a, 'Nile Café', owner_a from fx union all
  select kept, agency_a, 'Kept', owner_a from fx union all
  select spaced, agency_a, 'Two  spaces', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select doomed, strat, agency_a from fx union all select doomed, viewer, agency_a from fx;
insert into support_grants(agency_id, client_id, grantee_id, granted_by, expires_at)
  select agency_a, doomed, support, owner_a, now() + interval '1 day' from fx;
insert into runs(agency_id, client_id, type_key, language, cost_ceiling_usd, status, created_by)
  select agency_a, doomed, 'custom', 'en', 1, 'running', owner_a from fx;
insert into client_documents(agency_id, client_id, file_name, mime, size_bytes, storage_path, uploaded_by)
  select agency_a, c, 'a.pdf', 'application/pdf', 10, agency_a || '/' || c || '/00000000-0000-0000-0000-000000000001.pdf', owner_a from fx, unnest(array[doomed, kept]) c;

-- Old files of both projects, and names that belong to nobody.
insert into storage.objects(bucket_id, name)
  select b, agency_a || '/' || c || '/00000000-0000-0000-0000-000000000001.pdf' from fx, unnest(array['client-files', 'report-pdfs']) b, unnest(array[doomed, kept]) c;
insert into storage.objects(bucket_id, name) values ('client-files', 'odd-450.pdf'), ('report-pdfs', 'x/' || repeat('-', 36) || '/450.pdf');
update storage.objects set created_at = now() - interval '2 hours' where bucket_id in ('client-files', 'report-pdfs');

-- Access ------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.delete_project(uuid, text)', 'execute'), 'a visitor cannot delete');
select ok(not has_function_privilege('anon', 'public.project_contents(uuid)', 'execute'), 'or count');
select ok(not has_table_privilege('authenticated', 'public.clients', 'delete'), 'nobody deletes a project around the function');
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:not_authenticated', 'signing in is required');
select throws_ok($$ select * from project_contents((select doomed from fx)) $$, 'P0001', 'GP:not_authenticated', 'also to count');
select tests.authenticate_as(strat) from fx;
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:not_allowed', 'a strategist cannot delete');
select throws_ok($$ select * from project_contents((select doomed from fx)) $$, 'P0001', 'GP:not_allowed', 'or count');
select tests.authenticate_as(viewer) from fx;
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:not_allowed', 'a viewer cannot delete');
select tests.authenticate_as(support) from fx;
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:not_allowed', 'support access cannot delete');
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:not_found', 'another agency learns nothing');
select throws_ok($$ select * from project_contents((select doomed from fx)) $$, 'P0001', 'GP:not_found', 'from the counts either');

-- Counting and refusing ---------------------------------------------------
select tests.authenticate_as(admin_a) from fx;
select results_eq($$ select reports, posts, approvals, files, contacts, accounts, busy from project_contents((select doomed from fx)) $$,
  $$ values (0, 0, 0, 1, 0, 0, true) $$, 'an admin sees what is in it, and that a run is going');
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:project_busy', 'not while a run is running');
select tests.clear_authentication();
update runs set status = 'queued' where client_id = (select doomed from fx);
select tests.authenticate_as(admin_a) from fx;
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:project_busy', 'or queued');
select tests.clear_authentication();
update runs set status = 'waiting_for_input' where client_id = (select doomed from fx);
select tests.authenticate_as(admin_a) from fx;
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:project_busy', 'or waiting for an answer');
select tests.clear_authentication();
update runs set status = 'needs_revision', result = '{}' where client_id = (select doomed from fx);
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'A', '#112233', '#ffaa00' from fx;
insert into share_links(run_id, agency_id, client_id, token, version) select r.id, r.agency_id, r.client_id, repeat('a', 64), 1 from runs r where r.client_id = (select doomed from fx);
select isnt(get_shared_report(repeat('a', 64)), null, 'its report is shared');
select tests.authenticate_as(admin_a) from fx;
select results_eq($$ select reports, busy from project_contents((select doomed from fx)) $$, $$ values (1, false) $$, 'a finished run is a report');
select throws_ok($$ select delete_project((select doomed from fx), 'Kept') $$, 'P0001', 'GP:name_mismatch', 'the name must be this project''s');
select throws_ok($$ select delete_project((select doomed from fx), 'nile café') $$, 'P0001', 'GP:name_mismatch', 'in the same letters');
select throws_ok($$ select delete_project((select doomed from fx), '') $$, 'P0001', 'GP:name_mismatch', 'not empty');
select throws_ok($$ select delete_project((select doomed from fx), null) $$, 'P0001', 'GP:name_mismatch', 'not missing');
select throws_ok($$ select delete_project(null, 'Nile Café') $$, 'P0001', 'GP:not_found', 'no project');
select is((select count(*)::int from clients), 3, 'nothing was deleted so far');

-- Deleting ----------------------------------------------------------------
select tests.clear_authentication();
select tests.authenticate_service();
select is_empty($$ select 1 from worker_orphan_objects(1000) where bucket in ('client-files', 'report-pdfs') $$, 'the sweep leaves files of existing projects and odd names');
select tests.clear_authentication();
select tests.authenticate_as(admin_a) from fx;
-- The accent as a separate character, and spaces around.
select lives_ok($$ select delete_project((select doomed from fx), '  Nile Cafe' || chr(769) || ' ') $$, 'an admin deletes it');
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select delete_project((select spaced from fx), 'Two spaces') $$, 'an owner deletes one whose name is shown with a single space');
select throws_ok($$ select delete_project((select doomed from fx), 'Nile Café') $$, 'P0001', 'GP:not_found', 'a second time there is nothing');
select results_eq($$ select id from clients $$, $$ select kept from fx $$, 'the other project stays');
select is((select clients_used from agency_entitlements((select agency_a from fx))), 1, 'its place on the plan is free');
select is((select runs_used from agency_entitlements((select agency_a from fx))), 1, 'its run still counts');
select tests.clear_authentication();
select is((select count(*)::int from runs where client_id = (select doomed from fx)), 0, 'runs go with it');
select is((select count(*)::int from client_documents where client_id = (select doomed from fx)), 0, 'and documents');
select is(get_shared_report(repeat('a', 64)), null, 'the shared report is gone');
select is((select count(*)::int from support_grants where client_id = (select doomed from fx)), 0, 'and support access');
select results_eq($$ select actor_id, target_type, target_id, metadata from audit_events where action = 'client.deleted' and target_id = (select doomed::text from fx) $$,
  $$ select admin_a, 'client', doomed::text, '{"name": "Nile Café"}'::jsonb from fx $$, 'the log says who deleted what');

-- Files ---------------------------------------------------------------------
select tests.authenticate_service();
select set_eq($$ select bucket, path from worker_orphan_objects(1000) where bucket in ('client-files', 'report-pdfs') $$,
  $$ select b, agency_a || '/' || doomed || '/00000000-0000-0000-0000-000000000001.pdf' from fx, unnest(array['client-files', 'report-pdfs']) b $$,
  'the sweep takes the files of the deleted project only');
select tests.clear_authentication();
update storage.objects set created_at = now() where bucket_id = 'client-files';
select tests.authenticate_service();
select is_empty($$ select 1 from worker_orphan_objects(1000) where bucket = 'client-files' $$, 'never one younger than an hour');
select tests.clear_authentication();
select ok(not has_function_privilege('authenticated', 'public.worker_orphan_objects(int)', 'execute'), 'only the worker lists them');
select ok(has_function_privilege('service_role', 'public.worker_orphan_objects(int)', 'execute'), 'and it still can');

select * from finish();
rollback;
