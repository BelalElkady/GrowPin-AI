begin;
select plan(27);

create temp table fx as select
  tests.create_user('fs-owner@x.com') as owner_a,
  tests.create_user('fs-viewer@x.com') as viewer_a,
  tests.create_user('fs-other@x.com') as owner_b,
  '00000000-0000-0000-0000-000000040001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000040002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000040ca01'::uuid as c1;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx union all select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select c1, agency_a, 'Sahel', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select c1, viewer_a, agency_a from fx;
create temp table res(k text primary key, v uuid);
grant all on res to authenticated;
create function pg_temp.token(_platform text) returns text language sql as $$
  select d.decrypted_secret from public.client_accounts a join vault.decrypted_secrets d on d.id = a.secret_id
   where a.client_id = '00000000-0000-0000-0000-00000040ca01' and a.platform = _platform $$;

-- One Page ----------------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select connect_client_page((select c1 from fx), 'meta-1', '{"id":"p1","name":"Sahel Page","token":"tok-1","instagram":{"id":"178","username":"sahel","name":"Sahel"}}') $$, 'a Page with Instagram connects');
select tests.clear_authentication();
select is((select string_agg(platform || ':' || external_id || ':' || handle, ',' order by platform) from client_accounts where client_id = (select c1 from fx)),
          'facebook:p1:Sahel Page,instagram:178:sahel', 'both accounts are stored');
select is(pg_temp.token('facebook'), 'tok-1', 'the Page token is in Vault');
select is(pg_temp.token('instagram'), 'tok-1', 'and Instagram is read with it');
select is((select count(*)::int from client_accounts where client_id = (select c1 from fx) and token_expires_at is null), 2, 'neither has an expiry date');
select is((select count(*)::int from audit_events where action = 'account.connected' and agency_id = (select agency_a from fx)), 2, 'both are audited');
select is((select count(*)::int from audit_events where metadata::text like '%tok-1%'), 0, 'without the token');

-- A Page without Instagram takes the old one away
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select connect_client_page((select c1 from fx), 'meta-1', '{"id":"p2","name":"Other","token":"tok-2","instagram":null}') $$, 'a Page without Instagram connects');
select tests.clear_authentication();
select is((select string_agg(platform || ':' || external_id, ',') from client_accounts where client_id = (select c1 from fx)), 'facebook:p2', 'only the new Page is left');
select is((select count(*)::int from audit_events where action = 'account.disconnected' and metadata = '{"platform":"instagram","handle":"sahel"}'), 1, 'and losing Instagram is audited');
select is((select count(*)::int from vault.decrypted_secrets where decrypted_secret = 'tok-1'), 0, 'its token is gone');

-- Refusals ----------------------------------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select connect_client_page((select c1 from fx), 'm', '{"id":"p1","name":"N","token":"t"}') $$, 'P0001', 'GP:not_allowed', 'a viewer cannot connect');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select connect_client_page((select c1 from fx), 'm', '{"id":"p1","name":"N","token":"t"}') $$, 'P0001', 'GP:not_allowed', 'nor another agency');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select connect_client_page((select c1 from fx), 'm', '{"id":"p1","name":"N","token":"t"}') $$, '42501', null, 'nor a visitor');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select connect_client_page((select c1 from fx), 'm', '{"id":"p1","name":"N"}') $$, 'P0001', 'GP:invalid_input', 'a missing token');
select throws_ok($$ select connect_client_page((select c1 from fx), 'm', null) $$, 'P0001', 'GP:invalid_input', 'no page');
select throws_ok($$ select connect_client_page((select c1 from fx), 'm', '{"id":"p1","name":"N","token":"t","instagram":{"id":"1"}}') $$, 'P0001', 'GP:invalid_input', 'an Instagram account without a username');
select throws_ok($$ select connect_client_page((select c1 from fx), 'm', '{"id":"p1","name":"N","token":"t","instagram":"x"}') $$, 'P0001', 'GP:invalid_input', 'an Instagram account that is not an object');
select throws_ok($$ select connect_client_page((select c1 from fx), '', '{"id":"p1","name":"N","token":"t"}') $$, 'P0001', 'GP:invalid_input', 'no Meta user');

-- Choosing between Pages ----------------------------------------------------------------------------
insert into res select 'choice', stage_page_choice((select c1 from fx), 'meta-1',
  '[{"id":"p3","name":"Three","token":"tok-3","instagram":{"id":"179","username":"three","name":null}},{"id":"p4","name":"Four","token":"tok-4","instagram":null}]');
select is((select pages from page_choice((select v from res where k = 'choice'))),
          '[{"id":"p3","name":"Three","instagram":{"id":"179","username":"three","name":null}},{"id":"p4","name":"Four"}]'::jsonb, 'the choice shows the linked Instagram and no token');
select lives_ok($$ select choose_page((select v from res where k = 'choice'), 'p3') $$, 'a Page is chosen');
select tests.clear_authentication();
select is((select string_agg(platform || ':' || external_id || ':' || handle, ',' order by platform) from client_accounts where client_id = (select c1 from fx)),
          'facebook:p3:Three,instagram:179:three', 'it brings its Instagram account');
select is(pg_temp.token('instagram'), 'tok-3', 'with the token of that Page');
select is((select display_name from client_accounts where platform = 'instagram' and client_id = (select c1 from fx)), null, 'an account may have no name');
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select stage_page_choice((select c1 from fx), 'm', '[{"id":"p3","name":"Three","token":"t","instagram":{}},{"id":"p4","name":"Four","token":"t"}]') $$, 'P0001', 'GP:invalid_input', 'a waiting Page is checked the same way');
select throws_ok($$ select private.store_client_page((select c1 from fx), 'm', '{}') $$, '42501', null, 'the storing function is not for users');
select tests.clear_authentication();

-- Secrets go with their rows
delete from client_accounts where meta_user_id = 'meta-1';
select is((select count(*)::int from vault.decrypted_secrets where decrypted_secret in ('tok-3', 'tok-4')), 0, 'no token outlives its account');

select * from finish();
rollback;
