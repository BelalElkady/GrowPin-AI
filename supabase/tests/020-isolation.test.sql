begin;
select plan(44);

-- Fixture (as postgres) ---------------------------------------------------
create temp table fx as select
  tests.create_user('ownerA@x.com') as owner_a,
  tests.create_user('adminA@x.com') as admin_a,
  tests.create_user('strat1@x.com') as strat_a1,
  tests.create_user('strat2@x.com') as strat_a2,
  tests.create_user('viewerA@x.com') as viewer_a,
  tests.create_user('ownerB@x.com') as owner_b,
  tests.create_user('support@x.com') as support,
  tests.create_user('support2@x.com') as support2,
  tests.create_user('support3@x.com') as support3,
  '00000000-0000-0000-0000-00000000a001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000000b001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000ca001'::uuid as client_a1,
  '00000000-0000-0000-0000-0000000ca002'::uuid as client_a2,
  '00000000-0000-0000-0000-0000000cb001'::uuid as client_b1;
grant select on fx to authenticated, anon;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, admin_a, 'admin' from fx union all
  select agency_a, strat_a1, 'strategist' from fx union all
  select agency_a, strat_a2, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a1, agency_a, 'A1', owner_a from fx union all
  select client_a2, agency_a, 'A2', owner_a from fx union all
  select client_b1, agency_b, 'B1', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a1, strat_a1, agency_a from fx union all
  select client_a1, viewer_a, agency_a from fx;
insert into invitations(agency_id, email, role, created_by) select agency_a, 'new@x.com', 'viewer', owner_a from fx;
insert into audit_events(agency_id, actor_id, action) select agency_a, owner_a, 'test' from fx;
insert into support_grants(client_id, agency_id, grantee_id, granted_by, expires_at)
  select client_a1, agency_a, support, owner_a, now() + interval '1 day' from fx;
insert into support_grants(client_id, agency_id, grantee_id, granted_by, expires_at, created_at)
  select client_a1, agency_a, support2, owner_a, now() - interval '1 hour', now() - interval '2 hours' from fx;
insert into support_grants(client_id, agency_id, grantee_id, granted_by, expires_at, revoked_at)
  select client_a1, agency_a, support3, owner_a, now() + interval '1 day', now() from fx;

-- Cross-agency ------------------------------------------------------------
select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from agencies where id = (select agency_a from fx) $$, 'B cannot see agency A');
select is_empty($$ select 1 from agency_members where agency_id = (select agency_a from fx) $$, 'B cannot see A members');
select is_empty($$ select 1 from clients where agency_id = (select agency_a from fx) $$, 'B cannot see A clients');
select is_empty($$ select 1 from invitations where agency_id = (select agency_a from fx) $$, 'B cannot see A invitations');
select is_empty($$ select 1 from audit_events where agency_id = (select agency_a from fx) $$, 'B cannot see A audit events');
select is_empty($$ select 1 from profiles where id = (select owner_a from fx) $$, 'B cannot see A profiles');
select is_empty($$ select 1 from support_grants $$, 'B cannot see A support grants');
select tests.clear_authentication();

-- Assignment --------------------------------------------------------------
select tests.authenticate_as(strat_a2) from fx;
select results_eq($$ select count(*)::int from agencies $$, $$ values (1) $$, 'unassigned strategist sees own agency');
select is_empty($$ select 1 from clients $$, 'unassigned strategist sees no clients');
select is_empty($$ select 1 from client_members $$, 'unassigned strategist sees no client_members');
select isnt_empty($$ select 1 from profiles where id = (select admin_a from fx) $$, 'co-members see each other profiles');
select tests.clear_authentication();

select tests.authenticate_as(strat_a1) from fx;
select results_eq($$ select id from clients $$, $$ select client_a1 from fx $$, 'assigned strategist sees only assigned client');
select is_empty($$ select 1 from invitations $$, 'strategist cannot see invitations');
select is_empty($$ select 1 from audit_events $$, 'strategist cannot see audit events');
select tests.clear_authentication();

select tests.authenticate_as(admin_a) from fx;
select results_eq($$ select count(*)::int from clients $$, $$ values (2) $$, 'admin sees all agency clients');
select isnt_empty($$ select 1 from invitations $$, 'admin sees invitations');
select isnt_empty($$ select 1 from audit_events $$, 'admin sees audit events');
select isnt_empty($$ select 1 from support_grants $$, 'admin sees support grants');
select tests.clear_authentication();

select tests.authenticate_as(viewer_a) from fx;
select results_eq($$ select id from clients $$, $$ select client_a1 from fx $$, 'assigned viewer sees assigned client');
select tests.clear_authentication();

-- Write rights ------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select results_eq($$ with u as (update clients set name = 'x' where id = (select client_a1 from fx) returning 1) select count(*)::int from u $$, $$ values (0) $$, 'viewer cannot update client');
select results_eq($$ with d as (delete from clients where id = (select client_a1 from fx) returning 1) select count(*)::int from d $$, $$ values (0) $$, 'viewer cannot delete client');
select tests.clear_authentication();

select tests.authenticate_as(strat_a1) from fx;
select results_eq($$ with u as (update clients set name = 'x' where id = (select client_a1 from fx) returning 1) select count(*)::int from u $$, $$ values (1) $$, 'assigned strategist can update client');
select results_eq($$ with u as (update clients set name = 'x' where id = (select client_a2 from fx) returning 1) select count(*)::int from u $$, $$ values (0) $$, 'strategist cannot update unassigned client');
select results_eq($$ with d as (delete from clients where id = (select client_a1 from fx) returning 1) select count(*)::int from d $$, $$ values (0) $$, 'strategist cannot delete client');
select throws_ok($$ insert into agency_members(agency_id,user_id,role) select agency_a, support, 'viewer' from fx $$, '42501', null, 'strategist cannot insert agency_members');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ insert into agency_members(agency_id,user_id,role) select agency_a, support, 'viewer' from fx $$, '42501', null, 'owner cannot insert agency_members directly');
select tests.clear_authentication();

-- Support access ----------------------------------------------------------
select tests.authenticate_as(support) from fx;
select results_eq($$ select id from clients $$, $$ select client_a1 from fx $$, 'active support grant reads client');
select results_eq($$ with u as (update clients set name = 'x' where id = (select client_a1 from fx) returning 1) select count(*)::int from u $$, $$ values (0) $$, 'support grant is read-only');
select tests.clear_authentication();
select tests.authenticate_as(support2) from fx;
select is_empty($$ select 1 from clients $$, 'expired grant gives no access');
select tests.clear_authentication();
select tests.authenticate_as(support3) from fx;
select is_empty($$ select 1 from clients $$, 'revoked grant gives no access');
select tests.clear_authentication();

-- Preferences -------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ update user_preferences set last_agency_id = (select agency_b from fx) where user_id = (select owner_a from fx) $$, '42501', null, 'cannot point last_agency_id at a foreign agency');
select results_eq($$ with u as (update user_preferences set theme = 'light' where user_id = (select owner_b from fx) returning 1) select count(*)::int from u $$, $$ values (0) $$, 'cannot update another user preferences');
select results_eq($$ with u as (update user_preferences set last_agency_id = (select agency_a from fx) where user_id = (select owner_a from fx) returning 1) select count(*)::int from u $$, $$ values (1) $$, 'can set last_agency_id to own agency');
select results_eq($$ with u as (update profiles set full_name = 'Z' where id = (select admin_a from fx) returning 1) select count(*)::int from u $$, $$ values (0) $$, 'cannot update another profile');
select tests.clear_authentication();

-- Anonymous: no privileges at all -----------------------------------------
select tests.authenticate_anon();
select throws_ok(format('select 1 from public.%I', t), '42501', null, 'anon denied on ' || t)
  from unnest(array['profiles','agencies','agency_members','user_preferences','invitations','clients','client_members','support_grants','platform_admins','audit_events']) t;
select tests.clear_authentication();

select * from finish();
rollback;
