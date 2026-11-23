begin;
select plan(25);

create temp table fx as select
  tests.create_user('sa-owner@x.com') as owner_a,
  tests.create_user('sa-admin@x.com') as admin_a,
  tests.create_user('sa-strat@x.com') as strat_a,
  tests.create_user('sa-support@x.com') as support,
  tests.create_user('sa-plain@x.com') as plain,
  '00000000-0000-0000-0000-0000000f1a01'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000fca11'::uuid as client_1,
  '00000000-0000-0000-0000-0000000fca12'::uuid as client_2;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'Agency A', owner_a from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, admin_a, 'admin' from fx union all
  select agency_a, strat_a, 'strategist' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_1, agency_a, 'Client One', owner_a from fx union all
  select client_2, agency_a, 'Client Two', owner_a from fx;
insert into platform_admins(user_id) select support from fx;

-- Granting -------------------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select grant_support_access((select client_1 from fx), 72) $$, 'P0001', 'GP:not_allowed', 'a strategist cannot grant support access');
select tests.clear_authentication();
select tests.authenticate_as(admin_a) from fx;
select throws_ok($$ select grant_support_access((select client_1 from fx), 72) $$, 'P0001', 'GP:not_allowed', 'nor can an admin: only owners');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select grant_support_access((select client_1 from fx), 100) $$, 'P0001', 'GP:invalid_input', 'only 24 hours, 72 hours or 7 days');
select throws_ok($$ select grant_support_access('00000000-0000-0000-0000-00000000dead', 72) $$, 'P0001', 'GP:not_found', 'an unknown client');
create temp table g1(id uuid);
grant all on g1 to authenticated, service_role;
insert into g1 select grant_support_access((select client_1 from fx), 72);
select is((select count(*)::int from support_grants where revoked_at is null), 1, 'the owner sees the grant');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action = 'support.granted' and agency_id = (select agency_a from fx)), 1, 'granting is audited');

-- What support can and cannot do ------------------------------------------------------------
select tests.authenticate_as(support) from fx;
select is((select count(*)::int from clients), 1, 'support sees exactly the one client');
select is((select name from clients), 'Client One', 'the granted one');
select is((select can_access_client((select client_2 from fx))), false, 'not the agency''s other client');
select is((select can_edit_client((select client_1 from fx))), false, 'and may not edit it');
select is((select count(*)::int from agency_members), 0, 'support does not see the team');
select throws_ok($$ select start_run((select client_1 from fx), 'custom', 'en', 'x', '{}') $$, 'P0001', 'GP:not_allowed', 'support cannot start runs');
select is((select count(*)::int from support_agency_access((select agency_a from fx))), 1, 'support finds its access for the agency');
select lives_ok($$ select record_support_view((select agency_a from fx)) $$, 'a view is recorded');
select lives_ok($$ select record_support_view((select agency_a from fx)) $$, 'every view, not one per session');
select is((select count(*)::int from admin_list_support_grants()), 1, 'the platform admin lists what is open to support');
select tests.clear_authentication();

select tests.authenticate_as(plain) from fx;
select is((select count(*)::int from clients), 0, 'an ordinary user sees nothing');
select is((select count(*)::int from support_agency_access((select agency_a from fx))), 0, 'and has no support access');
select lives_ok($$ select record_support_view((select agency_a from fx)) $$, 'recording a view without access is harmless');
select throws_ok($$ select * from admin_list_support_grants() $$, 'P0001', 'GP:not_allowed', 'only platform admins list grants');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select is((select count(*)::int from audit_events where action = 'support.viewed'), 2, 'the owner sees both views in the audit log');
select tests.clear_authentication();

-- Revoking, expiring and replacing ------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
create temp table g2(id uuid);
grant all on g2 to authenticated;
insert into g2 select grant_support_access((select client_1 from fx), 24);
select is((select count(*)::int from support_grants where revoked_at is null), 1, 'a new grant replaces the old one');
select lives_ok($$ select revoke_support_access((select id from g2)) $$, 'the owner revokes it');
select tests.clear_authentication();
select tests.authenticate_as(support) from fx;
select is((select count(*)::int from clients), 0, 'support has no access after revoking');
select tests.clear_authentication();

insert into support_grants(client_id, agency_id, grantee_id, granted_by, expires_at, created_at)
  select client_1, agency_a, null, owner_a, now() - interval '1 hour', now() - interval '2 hours' from fx;
select tests.authenticate_as(support) from fx;
select is((select count(*)::int from clients), 0, 'an expired grant gives nothing');
select tests.clear_authentication();

select * from finish();
rollback;
