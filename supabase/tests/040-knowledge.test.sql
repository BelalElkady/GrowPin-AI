begin;
select plan(127);

-- Fixture (as postgres) ---------------------------------------------------
create temp table fx as select
  tests.create_user('ownerA@x.com') as owner_a,
  tests.create_user('strat1@x.com') as strat_a1,
  tests.create_user('strat2@x.com') as strat_a2,
  tests.create_user('viewerA@x.com') as viewer_a,
  tests.create_user('ownerB@x.com') as owner_b,
  '00000000-0000-0000-0000-00000000a001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000000b001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000ca001'::uuid as client_a1,
  '00000000-0000-0000-0000-0000000cb001'::uuid as client_b1;
grant select on fx to authenticated, anon;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a1, 'strategist' from fx union all
  select agency_a, strat_a2, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a1, agency_a, 'A1', owner_a from fx union all
  select client_b1, agency_b, 'B1', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a1, strat_a1, agency_a from fx union all
  select client_a1, viewer_a, agency_a from fx;

-- Editor writes -----------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"Retail"', 'client_provided') $$, 'assigned strategist sets a fact');
select results_eq($$ select value from client_facts where client_id = (select client_a1 from fx) and field = 'industry' $$, $$ values ('"Retail"'::jsonb) $$, 'fact value stored');
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"Fashion"', 'verified') $$, 'setting again upserts');
select results_eq($$ select count(*)::int from client_facts where field = 'industry' $$, $$ values (1) $$, 'upsert keeps one row');
select tests.clear_authentication();

-- Read-only and outsiders -------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"X"', 'verified') $$, 'P0001', 'GP:not_allowed', 'viewer cannot set a fact');
select isnt_empty($$ select 1 from client_facts $$, 'viewer reads facts');
select tests.clear_authentication();

select tests.authenticate_as(strat_a2) from fx;
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"X"', 'verified') $$, 'P0001', 'GP:not_allowed', 'unassigned strategist cannot set a fact');
select is_empty($$ select 1 from client_facts $$, 'unassigned strategist sees no facts');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"X"', 'verified') $$, 'P0001', 'GP:not_allowed', 'other agency cannot set a fact');
select is_empty($$ select 1 from client_facts $$, 'other agency sees no facts');
select tests.clear_authentication();

-- Validation --------------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'ai_suggestion') $$, 'P0001', 'GP:invalid_input', 'ai_suggestion cannot be set');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'verified', '{"document_id":"00000000-0000-0000-0000-000000000001"}') $$, 'P0001', 'GP:invalid_input', 'user label rejects a source ref');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_document', jsonb_build_object('document_id', gen_random_uuid())) $$, 'P0001', 'GP:invalid_input', 'from_document needs a real document');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'Bad-Key', '"v"', 'verified') $$, '23514', null, 'invalid field key rejected');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'budget', '"v"', 'missing') $$, '23514', null, 'missing needs a null value');
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'budget', null, 'missing') $$, 'missing with null value is allowed');
select throws_ok($$ insert into client_facts(agency_id, client_id, field, value, source, contributed_by) select agency_a, client_a1, 'y', '"v"', 'verified', strat_a1 from fx $$, '42501', null, 'no direct insert');

-- Clear -------------------------------------------------------------------
select lives_ok($$ select clear_client_fact((select client_a1 from fx), 'industry') $$, 'editor clears a fact');
select is_empty($$ select 1 from client_facts where field = 'industry' $$, 'cleared fact is gone');
select tests.clear_authentication();

-- Audit -------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select isnt_empty($$ select 1 from audit_events where action = 'fact.set' $$, 'fact.set is audited');
select isnt_empty($$ select 1 from audit_events where action = 'fact.cleared' $$, 'fact.cleared is audited');
select tests.clear_authentication();

-- Client files: fixtures (as postgres) ------------------------------------
insert into clients(id, agency_id, name, created_by)
  select '00000000-0000-0000-0000-0000000ca002', agency_a, 'A2', owner_a from fx;
insert into client_members(client_id, user_id, agency_id)
  select '00000000-0000-0000-0000-0000000ca002', strat_a1, agency_a from fx;

create temp table fp as select
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf2,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf_big,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf_missing,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.csv' as csv_doc,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.xlsx' as xlsx,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.xlsx' as xlsx2,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.xlsx' as xlsx_big,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf_data,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf_up,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf_up2,
  agency_b || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf_wrong_agency,
  agency_a || '/' || '00000000-0000-0000-0000-0000000ca002' || '/' || gen_random_uuid() || '.pdf' as pdf_a2,
  agency_a || '/' || client_a1 || '/' || gen_random_uuid() || '.pdf' as pdf_new
from fx;
grant select on fp to authenticated, anon;

insert into storage.objects (bucket_id, name, metadata)
  select 'client-files', pdf, '{"size":1000,"mimetype":"application/pdf"}'::jsonb from fp union all
  select 'client-files', pdf2, '{"size":1000,"mimetype":"application/pdf"}'::jsonb from fp union all
  select 'client-files', pdf_big, '{"size":10485761,"mimetype":"application/pdf"}'::jsonb from fp union all
  select 'client-files', csv_doc, '{"size":1000,"mimetype":"text/csv"}'::jsonb from fp union all
  select 'client-files', xlsx, '{"size":1000,"mimetype":"application/vnd.ms-excel"}'::jsonb from fp union all
  select 'client-files', xlsx2, '{"size":1000,"mimetype":"application/vnd.ms-excel"}'::jsonb from fp union all
  select 'client-files', xlsx_big, '{"size":26214401,"mimetype":"application/vnd.ms-excel"}'::jsonb from fp union all
  select 'client-files', pdf_data, '{"size":1000,"mimetype":"application/pdf"}'::jsonb from fp union all
  select 'client-files', pdf_wrong_agency, '{"size":1000,"mimetype":"application/pdf"}'::jsonb from fp union all
  select 'client-files', pdf_a2, '{"size":1000,"mimetype":"application/pdf"}'::jsonb from fp;
insert into client_documents (id, agency_id, client_id, file_name, mime, size_bytes, storage_path, uploaded_by)
  select '00000000-0000-0000-0000-00000000d0a2', agency_a, '00000000-0000-0000-0000-0000000ca002', 'a2.pdf', 'application/pdf', 1000, pdf_a2, strat_a1 from fx, fp;

-- Path predicate ----------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select ok(client_file_allowed((select pdf_new from fp), true), 'assigned strategist may write a well-formed own-client path');
select ok(not client_file_allowed((select pdf_wrong_agency from fp), true), 'agency/client mismatch is denied');
select ok(not client_file_allowed('../' || (select client_a1 from fx) || '/x.pdf', false), 'malformed path is denied without error');
select ok(not client_file_allowed('------------------------------------/------------------------------------/------------------------------------.pdf', false), 'uuid-shaped garbage is denied without error');
select ok(not client_file_allowed(null, false) and not client_file_allowed((select pdf from fp), null), 'null inputs are denied');
select ok(not client_file_allowed((select replace(pdf, '.pdf', '.exe') from fp), true), 'unsupported extension is denied');
select tests.clear_authentication();

select tests.authenticate_as(viewer_a) from fx;
select ok(not client_file_allowed((select pdf from fp), true), 'viewer cannot write');
select ok(client_file_allowed((select pdf from fp), false), 'viewer can read');
select tests.clear_authentication();

select tests.authenticate_as(strat_a2) from fx;
select ok(not client_file_allowed((select pdf from fp), false), 'unassigned strategist cannot read');
select throws_ok($$ insert into storage.objects (bucket_id, name) select 'client-files', pdf_up2 from fp $$, '42501', null, 'unassigned strategist cannot upload');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from storage.objects where bucket_id = 'client-files' $$, 'other agency sees no stored files');
select throws_ok($$ select register_client_document((select client_a1 from fx), (select pdf from fp), 'x.pdf') $$, 'P0001', 'GP:not_allowed', 'other agency cannot register a document');
select tests.clear_authentication();

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ insert into storage.objects (bucket_id, name) select 'client-files', pdf_up2 from fp $$, '42501', null, 'viewer cannot upload');
select isnt_empty($$ select 1 from storage.objects where bucket_id = 'client-files' $$, 'viewer reads stored files');
select throws_ok($$ select register_client_document((select client_a1 from fx), (select pdf from fp), 'x.pdf') $$, 'P0001', 'GP:not_allowed', 'viewer cannot register a document');
select tests.clear_authentication();

select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ insert into storage.objects (bucket_id, name, metadata) select 'client-files', pdf_up, '{"size":1000,"mimetype":"application/pdf"}'::jsonb from fp $$, 'assigned strategist uploads');
select tests.clear_authentication();

select tests.authenticate_anon();
select throws_ok($$ select client_file_allowed('x', false) $$, '42501', null, 'anon cannot call the path predicate');
select throws_ok($$ select 1 from public.client_documents $$, '42501', null, 'anon denied on client_documents');
select throws_ok($$ select 1 from public.client_data_files $$, '42501', null, 'anon denied on client_data_files');
select tests.clear_authentication();

-- Documents ---------------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select register_client_document((select client_a1 from fx), (select pdf from fp), 'تقرير.pdf') $$, 'editor registers a document');
select results_eq($$ select parse_status, size_bytes, mime, file_name from client_documents where storage_path = (select pdf from fp) $$, $$ values ('pending'::text, 1000::bigint, 'application/pdf'::text, 'تقرير.pdf'::text) $$, 'registered document is pending with stored metadata');
select throws_ok($$ select register_client_document((select client_a1 from fx), (select csv_doc from fp), 'x.csv') $$, 'P0001', 'GP:unsupported_type', 'a csv is not a document');
select throws_ok($$ select register_client_document((select client_a1 from fx), (select pdf_big from fp), 'big.pdf') $$, 'P0001', 'GP:file_too_large', 'oversized document rejected');
select throws_ok($$ select register_client_document((select client_a1 from fx), (select pdf_missing from fp), 'x.pdf') $$, 'P0001', 'GP:not_found', 'document without an object rejected');
select throws_ok($$ select register_client_document((select client_a1 from fx), (select pdf_wrong_agency from fp), 'x.pdf') $$, 'P0001', 'GP:invalid_input', 'path of another agency rejected');
select throws_ok($$ select register_client_document((select client_a1 from fx), (select pdf_a2 from fp), 'x.pdf') $$, 'P0001', 'GP:invalid_input', 'path of another client rejected');
select throws_ok($$ select register_client_document((select client_a1 from fx), (select pdf from fp), 'again.pdf') $$, 'P0001', 'GP:invalid_input', 'same object cannot be registered twice');
select lives_ok($$ select register_client_document((select client_a1 from fx), (select pdf2 from fp), 'second.pdf') $$, 'second document registered');
select tests.clear_authentication();

select tests.authenticate_as(strat_a2) from fx;
select throws_ok($$ select finish_client_document((select id from client_documents where storage_path = (select pdf from fp)), 'x', 1) $$, 'P0001', 'GP:not_allowed', 'unassigned strategist cannot finish a document');
select tests.clear_authentication();

select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select finish_client_document((select id from client_documents where storage_path = (select pdf from fp)), 'hello', 1) $$, 'editor finishes a document');
select results_eq($$ select parse_status, text_content, page_count from client_documents where storage_path = (select pdf from fp) $$, $$ values ('parsed'::text, 'hello'::text, 1) $$, 'finished document stores text');
select throws_ok($$ select finish_client_document((select id from client_documents where storage_path = (select pdf from fp)), 'again', 1) $$, 'P0001', 'GP:invalid_input', 'a parsed document cannot be finished again');
select throws_ok($$ select fail_client_document((select id from client_documents where storage_path = (select pdf2 from fp)), 'whatever') $$, 'P0001', 'GP:invalid_input', 'unknown parse error code rejected');
select lives_ok($$ select fail_client_document((select id from client_documents where storage_path = (select pdf2 from fp)), 'no_text') $$, 'editor fails a document');
select throws_ok($$ select fail_client_document((select id from client_documents where storage_path = (select pdf2 from fp)), 'corrupt') $$, 'P0001', 'GP:invalid_input', 'a failed document cannot fail again');
select throws_ok($$ select finish_client_document(gen_random_uuid(), 'x', 1) $$, 'P0001', 'GP:not_allowed', 'unknown document id is rejected');
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"Retail"', 'from_document', jsonb_build_object('document_id', (select id from client_documents where storage_path = (select pdf from fp)))) $$, 'fact can cite a document of the same client');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_document', '{"document_id":"00000000-0000-0000-0000-00000000d0a2"}') $$, 'P0001', 'GP:invalid_input', 'fact cannot cite a document of another client');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_document', '{"document_id":"nope"}') $$, 'P0001', 'GP:invalid_input', 'malformed document ref rejected');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_website', '{"snapshot_id":"00000000-0000-0000-0000-000000000001"}') $$, 'P0001', 'GP:invalid_input', 'from_website needs a real snapshot');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from client_documents $$, 'other agency sees no documents');
select tests.clear_authentication();

select tests.authenticate_as(viewer_a) from fx;
select isnt_empty($$ select 1 from client_documents $$, 'viewer reads documents');
select throws_ok($$ select delete_client_document((select id from client_documents where storage_path = (select pdf from fp))) $$, 'P0001', 'GP:not_allowed', 'viewer cannot delete a document');
select tests.clear_authentication();

select tests.authenticate_as(strat_a1) from fx;
select results_eq($$ select delete_client_document((select id from client_documents where storage_path = (select pdf from fp))) $$, $$ select pdf from fp $$, 'delete returns the storage path');
select results_eq($$ select source::text, source_ref from client_facts where field = 'industry' $$, $$ values ('outdated'::text, null::jsonb) $$, 'facts from a deleted document become outdated');
select tests.clear_authentication();

-- Data files --------------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select register_client_data_file((select client_a1 from fx), (select xlsx from fp), 'ads.xlsx', 'ad_platform', '2026-01-01', '2026-01-31') $$, 'editor registers a data file');
select throws_ok($$ select register_client_data_file((select client_a1 from fx), (select pdf_data from fp), 'x.pdf', 'crm') $$, 'P0001', 'GP:unsupported_type', 'a pdf is not a data file');
select throws_ok($$ select register_client_data_file((select client_a1 from fx), (select xlsx_big from fp), 'big.xlsx', 'crm') $$, 'P0001', 'GP:file_too_large', 'oversized data file rejected');
select throws_ok($$ select register_client_data_file((select client_a1 from fx), (select xlsx2 from fp), 'x.xlsx', 'bogus') $$, 'P0001', 'GP:invalid_input', 'unknown data kind rejected');
select throws_ok($$ select register_client_data_file((select client_a1 from fx), (select xlsx2 from fp), 'x.xlsx', 'crm', '2026-02-01', '2026-01-01') $$, 'P0001', 'GP:invalid_input', 'inverted period rejected');
select tests.clear_authentication();

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select register_client_data_file((select client_a1 from fx), (select xlsx2 from fp), 'x.xlsx', 'crm') $$, 'P0001', 'GP:not_allowed', 'viewer cannot register a data file');
select tests.clear_authentication();

select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select finish_client_data_file((select id from client_data_files where storage_path = (select xlsx from fp)), '{"rows":3}', array['email'], '[]') $$, 'editor finishes a data file');
select throws_ok($$ select finish_client_data_file((select id from client_data_files where storage_path = (select xlsx from fp)), '{}', array[]::text[], '[]') $$, 'P0001', 'GP:invalid_input', 'a parsed data file cannot be finished again');
select throws_ok($$ select fail_client_data_file((select id from client_data_files where storage_path = (select xlsx from fp)), 'corrupt') $$, 'P0001', 'GP:invalid_input', 'a parsed data file cannot fail');
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'budget', '"5000"', 'from_data_file', jsonb_build_object('data_file_id', (select id from client_data_files where storage_path = (select xlsx from fp)))) $$, 'fact can cite a data file of the same client');
select results_eq($$ select delete_client_data_file((select id from client_data_files where storage_path = (select xlsx from fp))) $$, $$ select xlsx from fp $$, 'delete returns the data file path');
select results_eq($$ select source::text, source_ref from client_facts where field = 'budget' $$, $$ values ('outdated'::text, null::jsonb) $$, 'facts from a deleted data file become outdated');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from client_data_files $$, 'other agency sees no data files');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select isnt_empty($$ select 1 from audit_events where action = 'document.uploaded' $$, 'document.uploaded is audited');
select isnt_empty($$ select 1 from audit_events where action = 'data_file.uploaded' $$, 'data_file.uploaded is audited');
select isnt_empty($$ select 1 from audit_events where action = 'document.deleted' $$, 'document.deleted is audited');
select isnt_empty($$ select 1 from audit_events where action = 'data_file.deleted' $$, 'data_file.deleted is audited');
select tests.clear_authentication();

-- Website snapshots -------------------------------------------------------
create temp table ws (ok_id uuid, failed_id uuid, other_id uuid);
grant select, insert, update on ws to authenticated;

select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ insert into ws (ok_id) select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[{"url":"https://nile.example/","fetchedAt":"2026-11-21T00:00:00Z"}]', 'hello') $$, 'editor records an ok snapshot');
select lives_ok($$ update ws set failed_id = record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'failed', 'blocked', '[]', null) $$, 'editor records a failed snapshot');
select lives_ok($$ update ws set other_id = record_website_snapshot('00000000-0000-0000-0000-0000000ca002', 'https://other.example/', 'ok', null, '[]', 'x') $$, 'editor records a snapshot for another client');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'failed', 'nope', '[]', null) $$, 'P0001', 'GP:invalid_input', 'unknown snapshot error rejected');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'failed', null, '[]', null) $$, 'P0001', 'GP:invalid_input', 'failed snapshot needs an error');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', 'blocked', '[]', 'x') $$, 'P0001', 'GP:invalid_input', 'ok snapshot cannot carry an error');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'ftp://nile.example/', 'ok', null, '[]', 'x') $$, 'P0001', 'GP:invalid_input', 'non-http url rejected');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '{}', 'x') $$, 'P0001', 'GP:invalid_input', 'pages must be an array');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'failed', 'timeout', '[]', 'leftover text') $$, 'P0001', 'GP:invalid_input', 'failed snapshot cannot carry text');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'failed', 'timeout', '[{"url":"https://nile.example/"}]', null) $$, 'P0001', 'GP:invalid_input', 'failed snapshot cannot carry pages');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[]', '   ') $$, 'P0001', 'GP:invalid_input', 'ok snapshot needs non-blank text');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[]', null) $$, 'P0001', 'GP:invalid_input', 'ok snapshot needs text');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/a b', 'ok', null, '[]', 'x') $$, 'P0001', 'GP:invalid_input', 'url with whitespace rejected');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/' || chr(10) || 'x', 'ok', null, '[]', 'x') $$, 'P0001', 'GP:invalid_input', 'url with a control character rejected');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[{"url":"https://a.example/"},{"url":"https://a.example/"},{"url":"https://a.example/"},{"url":"https://a.example/"},{"url":"https://a.example/"},{"url":"https://a.example/"}]', 'x') $$, 'P0001', 'GP:invalid_input', 'more than 5 pages rejected');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '["https://a.example/"]', 'x') $$, 'P0001', 'GP:invalid_input', 'a page must be an object');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[{"url":"ftp://a.example/"}]', 'x') $$, 'P0001', 'GP:invalid_input', 'a page url must be http(s)');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[{"url":5}]', 'x') $$, 'P0001', 'GP:invalid_input', 'a page url must be a string');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, jsonb_build_array(jsonb_build_object('url', 'https://a.example/' || repeat('a', 2040))), 'x') $$, 'P0001', 'GP:invalid_input', 'a page url over 2048 characters rejected');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[{"url":"https://a.example/","fetchedAt":5}]', 'x') $$, 'P0001', 'GP:invalid_input', 'fetchedAt must be a string');
select lives_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[{"url":"https://a.example/","fetchedAt":"2026-11-21T00:00:00Z"},{"url":"https://a.example/b"},{"url":"https://a.example/c"},{"url":"https://a.example/d"},{"url":"https://a.example/e"}]', 'five pages') $$, 'five valid pages accepted');
select lives_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'failed', 'timeout', '[]', null) $$, 'valid failed snapshot accepted');
select lives_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://big.example/', 'ok', null, '[]', repeat('a', 600000)) $$, 'oversized text is accepted and truncated');
select results_eq($$ select char_length(text_content) from website_snapshots where url = 'https://big.example/' $$, $$ values (500000) $$, 'snapshot text is capped at 500000 characters');
select throws_ok($$ insert into website_snapshots (agency_id, client_id, url, status, created_by) select agency_a, client_a1, 'https://x.example/', 'ok', strat_a1 from fx $$, '42501', null, 'no direct snapshot insert');
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'website_summary', '"Fresh food"', 'from_website', jsonb_build_object('snapshot_id', (select ok_id from ws), 'junk', 1)) $$, 'fact can cite an ok snapshot of the same client');
select results_eq($$ select source_ref from client_facts where field = 'website_summary' $$, $$ select jsonb_build_object('snapshot_id', ok_id) from ws $$, 'website ref is normalised to the snapshot id only');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_website', jsonb_build_object('snapshot_id', (select failed_id from ws))) $$, 'P0001', 'GP:invalid_input', 'fact cannot cite a failed snapshot');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_website', jsonb_build_object('snapshot_id', (select other_id from ws))) $$, 'P0001', 'GP:invalid_input', 'fact cannot cite a snapshot of another client');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_website', jsonb_build_object('document_id', (select ok_id from ws))) $$, 'P0001', 'GP:invalid_input', 'wrong ref shape rejected for from_website');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_website', '{"snapshot_id":"nope"}') $$, 'P0001', 'GP:invalid_input', 'malformed snapshot id rejected');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_website') $$, 'P0001', 'GP:invalid_input', 'from_website without a ref rejected');
select tests.clear_authentication();

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[]', 'x') $$, 'P0001', 'GP:not_allowed', 'viewer cannot record a snapshot');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_website', jsonb_build_object('snapshot_id', (select ok_id from ws))) $$, 'P0001', 'GP:not_allowed', 'viewer cannot cite a snapshot');
select isnt_empty($$ select 1 from website_snapshots $$, 'viewer reads snapshots');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from website_snapshots $$, 'other agency sees no snapshots');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[]', 'x') $$, 'P0001', 'GP:not_allowed', 'other agency cannot record a snapshot');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_website', jsonb_build_object('snapshot_id', (select ok_id from ws))) $$, 'P0001', 'GP:not_allowed', 'other agency cannot cite a snapshot');
select tests.clear_authentication();

select tests.authenticate_as(strat_a2) from fx;
select is_empty($$ select 1 from website_snapshots $$, 'unassigned strategist sees no snapshots');
select throws_ok($$ select record_website_snapshot((select client_a1 from fx), 'https://nile.example/', 'ok', null, '[]', 'x') $$, 'P0001', 'GP:not_allowed', 'unassigned strategist cannot record a snapshot');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select isnt_empty($$ select 1 from audit_events where action = 'website.read' $$, 'website.read is audited');
select tests.clear_authentication();

select tests.authenticate_anon();
select throws_ok($$ select 1 from public.website_snapshots $$, '42501', null, 'anon denied on website_snapshots');
select throws_ok($$ select record_website_snapshot('00000000-0000-0000-0000-0000000ca001', 'https://nile.example/', 'ok', null, '[]', 'x') $$, '42501', null, 'anon cannot record a snapshot');
select tests.clear_authentication();

-- Anonymous ---------------------------------------------------------------
select tests.authenticate_anon();
select throws_ok($$ select 1 from public.client_facts $$, '42501', null, 'anon denied on client_facts');
select tests.clear_authentication();

select * from finish();
rollback;
