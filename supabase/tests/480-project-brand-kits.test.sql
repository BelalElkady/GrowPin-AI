begin;
select no_plan();

create temp table fx as select
  tests.create_user('pb-owner@x.com') as owner_a,
  tests.create_user('pb-strat@x.com') as strat_a,
  tests.create_user('pb-other@x.com') as strat_other,
  tests.create_user('pb-viewer@x.com') as viewer_a,
  tests.create_user('pb-ownerb@x.com') as owner_b,
  tests.create_user('pb-support@x.com') as support,
  '00000000-0000-0000-0000-000000048001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000048002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000048ca01'::uuid as c1,
  '00000000-0000-0000-0000-00000048ca02'::uuid as c2,
  '00000000-0000-0000-0000-00000048a001'::uuid as run1,
  '00000000-0000-0000-0000-00000048a002'::uuid as run2,
  '/00000000-0000-0000-0000-00000048f001.png'::text as file;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx union all select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, strat_other, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select c1, agency_a, 'Sahel Dental', owner_a from fx union all
  select c2, agency_a, 'Nakhla', owner_a from fx;
insert into client_members(client_id, user_id, agency_id)
  select c1, strat_a, agency_a from fx union all
  select c2, strat_a, agency_a from fx union all
  select c1, viewer_a, agency_a from fx;
insert into support_grants(client_id, agency_id, grantee_id, granted_by, expires_at)
  select c1, agency_a, support, owner_a, now() + interval '1 day' from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, counts_toward_usage, cost_ceiling_usd)
  select r, agency_a, c, 'custom', 'en', 'completed'::run_status, 'pass'::qa_verdict, '{"narrative":"Text","data":{}}'::jsonb, false, 2
    from fx, lateral (values (run1, c1), (run2, c2)) v(r, c);
create temp table res(k text primary key, v text);
grant all on res to authenticated, anon, service_role;
create function pg_temp.r(_k text) returns text language sql as $$ select v from res where k = _k $$;
create function pg_temp.save(_client uuid, _name text, _primary text default '#112233', _logo text default null) returns void language sql as
  $$ select save_project_brand_kit(_client, _name, _primary, '#FFAA00', 'hi@sahel.test', 'Thanks', _logo, null) $$;
grant execute on function pg_temp.r(text), pg_temp.save(uuid, text, text, text) to public;

-- No kit anywhere ---------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select create_share_link((select run1 from fx), 1, false, null, false) $$, 'P0001', 'GP:brand_kit_missing', 'sharing needs a kit');
select throws_ok($$ select request_pdf_export((select run1 from fx), 1, false, false) $$, 'P0001', 'GP:brand_kit_missing', 'so does a PDF');
select throws_ok($$ select authorize_report_download((select run1 from fx), 1, 'pptx', false, false) $$, 'P0001', 'GP:brand_kit_missing', 'and a deck');

-- Saving -------------------------------------------------------------------------
select lives_ok($$ select pg_temp.save((select c1 from fx), ' Sahel ', '#AABBCC', (select c1 || file from fx)) $$, 'an assigned strategist saves the project''s kit');
select results_eq($$ select display_name, primary_color, accent_color, logo_light from client_brand_kits $$,
  $$ select 'Sahel'::text, '#aabbcc'::text, '#ffaa00'::text, c1 || file from fx $$, 'trimmed, with colours in lower case');
select lives_ok($$ select pg_temp.save((select c1 from fx), 'Sahel', '#aabbcc') $$, 'and saves it again');
select is((select count(*)::int from client_brand_kits), 1, 'one kit per project');
select throws_ok($$ select pg_temp.save((select c1 from fx), '  ') $$, 'P0001', 'GP:invalid_input', 'a blank name is refused');
select throws_ok($$ select pg_temp.save((select c1 from fx), 'X', 'red') $$, 'P0001', 'GP:invalid_input', 'so is a bad colour');
select throws_ok($$ select pg_temp.save((select c1 from fx), 'X', '#112233', (select agency_a || file from fx)) $$, 'P0001', 'GP:invalid_input', 'the agency''s logo file is not the project''s');
select throws_ok($$ select pg_temp.save((select c1 from fx), 'X', '#112233', (select c2 || file from fx)) $$, 'P0001', 'GP:invalid_input', 'nor is another project''s');
select throws_ok($$ insert into client_brand_kits(client_id, agency_id, display_name, primary_color, accent_color) select c2, agency_a, 'x', '#000000', '#000000' from fx $$, '42501', null, 'no direct insert');
select throws_ok($$ update client_brand_kits set display_name = 'x' $$, '42501', null, 'no direct update');
select throws_ok($$ select * from private.project_brand((select c1 from fx)) $$, '42501', null, 'the kit a client sees is not asked for directly');
select ok(brand_logo_allowed((select c1 || file from fx)), 'the strategist may write a logo of the project');
select ok(not brand_logo_allowed((select agency_a || file from fx)), 'but none of the agency');

select tests.authenticate_as(strat_other) from fx;
select throws_ok($$ select pg_temp.save((select c1 from fx), 'X') $$, 'P0001', 'GP:not_allowed', 'a strategist of other projects cannot save');
select ok(not brand_logo_allowed((select c1 || file from fx)), 'nor write a logo');
select is((select count(*)::int from client_brand_kits), 0, 'nor read it');
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select pg_temp.save((select c1 from fx), 'X') $$, 'P0001', 'GP:not_allowed', 'nor can a viewer save');
select is((select count(*)::int from client_brand_kits), 1, 'who may read it');
select tests.authenticate_as(support) from fx;
select throws_ok($$ select pg_temp.save((select c1 from fx), 'X') $$, 'P0001', 'GP:not_allowed', 'support access is read-only');
select ok(not brand_logo_allowed((select c1 || file from fx)), 'for logos too');
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select pg_temp.save((select c1 from fx), 'X') $$, 'P0001', 'GP:not_allowed', 'another agency cannot save');
select is((select count(*)::int from client_brand_kits), 0, 'nor read');

-- What a client sees -----------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ insert into res select 's1', create_share_link((select run1 from fx), 1, false, null, false) $$, 'the project''s kit is enough to share');
select lives_ok($$ select request_pdf_export((select run1 from fx), 1, false, false) $$, 'and for a PDF');
select lives_ok($$ select authorize_report_download((select run1 from fx), 1, 'pptx', false, false) $$, 'and a deck');
select throws_ok($$ select reset_project_brand_kit((select c1 from fx)) $$, 'P0001', 'GP:brand_kit_missing', 'with no agency kit there is nothing to go back to');
select throws_ok($$ select create_share_link((select run2 from fx), 1, false, null, false) $$, 'P0001', 'GP:brand_kit_missing', 'of that project only');
select tests.authenticate_as(owner_a) from fx;
select save_brand_kit((select agency_a from fx), 'Agency', '#000001', '#000002', '', '', null, null);
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ insert into res select 's2', create_share_link((select run2 from fx), 1, false, null, false) $$, 'another project uses the agency''s');
select tests.clear_authentication();
select results_eq($$ select get_shared_report(pg_temp.r('s1')) #>> '{brand,display_name}', get_shared_report(pg_temp.r('s1')) #>> '{brand,contact_line}', get_shared_report(pg_temp.r('s2')) #>> '{brand,display_name}' $$,
  $$ values ('Sahel', 'hi@sahel.test', 'Agency') $$, 'each shared report shows its project''s kit');

select tests.authenticate_as(strat_a) from fx;
insert into res select 'p' || n, create_post(c, 'instagram', 'en', '{"topic":"T","caption_en":"Hello"}', null, null) from fx, lateral (values (1, c1), (2, c2)) v(n, c);
insert into res select 'm' || n, save_client_contact(c, null, 'Mona', '', 'en', null, null) from fx, lateral (values (1, c1), (2, c2)) v(n, c);
insert into res select 'l' || n, create_approval_link(pg_temp.r('m' || n)::uuid, array[pg_temp.r('p' || n)::uuid],
  array[(select edit_version from posts where id = pg_temp.r('p' || n)::uuid)]) from generate_series(1, 2) n;
-- On its own: a stable function does not see a link made in the same statement.
insert into res select 'a' || n, approval_link_token(pg_temp.r('l' || n)::uuid) from generate_series(1, 2) n;
select tests.clear_authentication();
select results_eq($$ select get_approval_page(pg_temp.r('a1')) #>> '{brand,display_name}', get_approval_page(pg_temp.r('a2')) #>> '{brand,display_name}' $$,
  $$ values ('Sahel', 'Agency') $$, 'and so does each approval page');

-- Back to the agency's kit -----------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select reset_project_brand_kit((select c1 from fx)) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot take a project back to the agency''s kit');
select tests.authenticate_as(support) from fx;
select throws_ok($$ select reset_project_brand_kit((select c1 from fx)) $$, 'P0001', 'GP:not_allowed', 'nor can support');
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select reset_project_brand_kit((select c1 from fx)) $$, 'P0001', 'GP:not_allowed', 'nor another agency');
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select reset_project_brand_kit((select c1 from fx)) $$, 'an assigned strategist can');
select lives_ok($$ select reset_project_brand_kit((select c1 from fx)) $$, 'and again, which changes nothing');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action = 'project.brand_kit_reset' and agency_id = (select agency_a from fx)), 1, 'recorded once');
select is(get_shared_report(pg_temp.r('s1')) #>> '{brand,display_name}', 'Agency', 'a link already sent shows the agency''s kit');
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select pg_temp.save((select c1 from fx), 'Sahel') $$, 'the project can have its own again');
select tests.clear_authentication();

-- The setup ---------------------------------------------------------------------------
select is((select setup_step::int from clients where id = (select c1 from fx)), 8, 'a finished project is at the eighth step');

-- Deleting ------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select save_brand_kit(agency_a, 'Agency', '#112233', '#ffaa00', '', '', agency_a || file, null) from fx;
select pg_temp.save(c, 'Kit', '#112233', c || file) from fx, unnest(array[c1, c2]) c;
select tests.clear_authentication();
insert into storage.objects (bucket_id, name) select 'brand-logos', x || file from fx, unnest(array[c1, c2, agency_a]::text[]) x;
insert into storage.objects (bucket_id, name) values ('brand-logos', 'junk.png');
update storage.objects set created_at = now() - interval '2 hours' where bucket_id = 'brand-logos';
delete from clients where id = (select c1 from fx);
select is((select count(*)::int from client_brand_kits where client_id = (select c1 from fx)), 0, 'a deleted project takes its kit along');
select tests.authenticate_service();
select set_eq($$ select path from worker_orphan_objects(1000) where bucket = 'brand-logos' and (path = 'junk.png' or path like '%48f001.png') $$,
  $$ select c1 || file from fx $$, 'and its logos are swept, never those of a project or an agency that exists');
select tests.clear_authentication();

select * from finish();
rollback;
