begin;
select plan(100);

-- Fixture (as postgres) ---------------------------------------------------
create temp table fx as select
  tests.create_user('ownerA@x.com') as owner_a,
  tests.create_user('adminA@x.com') as admin_a,
  tests.create_user('adminA2@x.com') as admin_a2,
  tests.create_user('strat1@x.com') as strat_a1,
  tests.create_user('strat2@x.com') as strat_a2,
  tests.create_user('strat3@x.com') as strat_a3,
  tests.create_user('viewerA@x.com') as viewer_a,
  tests.create_user('ownerB@x.com') as owner_b,
  tests.create_user('founder@x.com') as founder,
  tests.create_user('owner2@x.com') as owner2,
  tests.create_user('sara@agency.com') as sara,
  tests.create_user('twice@x.com') as twice,
  tests.create_user('unconf@x.com', false) as unconf,
  tests.create_user('other@x.com') as other,
  tests.create_user('exp@x.com') as expu,
  tests.create_user('ownerB2@x.com') as owner_b2,
  tests.create_user('multi@x.com') as multi,
  '00000000-0000-0000-0000-00000000a001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000000b001'::uuid as agency_b;
grant select on fx to authenticated, anon;

-- Scratch table for ids and tokens captured while authenticated.
create temp table tok (k text primary key, id uuid, token uuid);
grant all on tok to authenticated, anon;

insert into agencies(id, name, created_by) select agency_a, 'A name', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
-- These tests exercise the RPCs, not plan limits: both agencies are on the pilot plan.
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 't' from fx union all select agency_b, 'pilot', 't' from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, admin_a, 'admin' from fx union all
  select agency_a, admin_a2, 'admin' from fx union all
  select agency_a, strat_a1, 'strategist' from fx union all
  select agency_a, strat_a2, 'strategist' from fx union all
  select agency_a, strat_a3, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_a, multi, 'strategist' from fx union all
  select agency_b, owner_b, 'owner' from fx union all
  select agency_b, owner_b2, 'owner' from fx union all
  select agency_b, multi, 'strategist' from fx;
insert into clients(id, agency_id, name, created_by)
  select '00000000-0000-0000-0000-0000000ca001'::uuid, agency_a, 'A1', owner_a from fx union all
  select '00000000-0000-0000-0000-0000000cb001'::uuid, agency_b, 'B1', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select '00000000-0000-0000-0000-0000000ca001'::uuid, strat_a1, agency_a from fx union all
  select '00000000-0000-0000-0000-0000000ca001'::uuid, multi, agency_a from fx union all
  select '00000000-0000-0000-0000-0000000cb001'::uuid, multi, agency_b from fx;

-- create_agency ----------------------------------------------------------
select tests.authenticate_as(founder) from fx;
insert into tok select 'founded', create_agency('Founded', 'EG'), null;
select tests.clear_authentication();
select results_eq($$ select role from agency_members where agency_id = (select id from tok where k = 'founded') and user_id = (select founder from fx) $$,
  $$ values ('owner') $$, 'create_agency makes caller owner');
select results_eq($$ select last_agency_id from user_preferences where user_id = (select founder from fx) $$,
  $$ select id from tok where k = 'founded' $$, 'create_agency sets last_agency_id');
select results_eq($$ select count(*)::int from audit_events where action = 'agency.created' and agency_id = (select id from tok where k = 'founded') and actor_id = (select founder from fx) $$,
  $$ values (1) $$, 'create_agency writes audit row');

-- update_agency ----------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select throws_ok($$ select update_agency((select agency_a from fx), 'Nope', 'EG') $$, 'P0001', 'GP:not_allowed', 'strategist cannot update_agency');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select update_agency((select agency_a from fx), 'A name', 'EG') $$, 'owner updates agency');
select tests.clear_authentication();

-- invite_member ----------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select throws_ok($$ select * from invite_member((select agency_a from fx), 'v@x.com', 'viewer') $$, 'P0001', 'GP:not_allowed', 'strategist cannot invite');
select tests.clear_authentication();
select tests.authenticate_as(admin_a) from fx;
select throws_ok($$ select * from invite_member((select agency_a from fx), 'v@x.com', 'admin') $$, 'P0001', 'GP:not_allowed', 'admin cannot invite admin');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select * from invite_member((select agency_a from fx), 'newadmin@x.com', 'admin') $$, 'owner invites admin');
insert into tok select 'sara', invitation_id, token from invite_member((select agency_a from fx), ' Sara@Agency.com ', 'strategist');
select throws_ok($$ select * from invite_member((select agency_a from fx), 'ADMINA@x.com', 'viewer') $$, 'P0001', 'GP:already_member', 'cannot invite existing member');
select tests.clear_authentication();
select results_eq($$ select count(*)::int from invitations where email = 'sara@agency.com' and agency_id = (select agency_a from fx) $$,
  $$ values (1) $$, 'email stored normalized');

select tests.authenticate_as(sara) from fx;
select lives_ok($$ select accept_invitation((select token from tok where k = 'sara')) $$, 'sara accepts');
select results_eq($$ select role from agency_members where user_id = (select sara from fx) and agency_id = (select agency_a from fx) $$,
  $$ values ('strategist') $$, 'sara becomes strategist');
-- idempotent re-accept
select results_eq($$ select accept_invitation((select token from tok where k = 'sara')) $$,
  $$ select agency_a from fx $$, 'second accept returns same agency id');
select tests.clear_authentication();
update user_preferences set last_agency_id = null where user_id = (select sara from fx);
select tests.authenticate_as(sara) from fx;
select results_eq($$ select accept_invitation((select token from tok where k = 'sara')) $$,
  $$ select agency_a from fx $$, 're-accept after clearing returns agency id');
select tests.clear_authentication();
select results_eq($$ select last_agency_id from user_preferences where user_id = (select sara from fx) $$,
  $$ select agency_a from fx $$, 're-accept sets last_agency_id again');
select results_eq($$ select count(*)::int from agency_members where user_id = (select sara from fx) $$,
  $$ values (1) $$, 'no duplicate member row');
-- a removed member cannot replay the used token to rejoin
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select remove_member((select agency_a from fx), (select sara from fx)) $$, 'owner removes sara');
select tests.clear_authentication();
select tests.authenticate_as(sara) from fx;
select throws_ok($$ select accept_invitation((select token from tok where k = 'sara')) $$, 'P0001', 'GP:invitation_invalid', 'removed member cannot replay accepted token');
select tests.clear_authentication();
select is_empty($$ select 1 from agency_members where user_id = (select sara from fx) and agency_id = (select agency_a from fx) $$, 'replay did not restore membership');

-- re-invite revokes the first token ---------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into tok select 't1', invitation_id, token from invite_member((select agency_a from fx), 'twice@x.com', 'viewer');
insert into tok select 't2', invitation_id, token from invite_member((select agency_a from fx), 'twice@x.com', 'viewer');
select tests.clear_authentication();
select tests.authenticate_as(twice) from fx;
select throws_ok($$ select accept_invitation((select token from tok where k = 't1')) $$, 'P0001', 'GP:invitation_invalid', 'old token invalid after re-invite');
select lives_ok($$ select accept_invitation((select token from tok where k = 't2')) $$, 'new token accepted');
select tests.clear_authentication();

-- accept rules -------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into tok select 'unconf', invitation_id, token from invite_member((select agency_a from fx), 'unconf@x.com', 'viewer');
insert into tok select 'mm', invitation_id, token from invite_member((select agency_a from fx), 'mm@x.com', 'viewer');
insert into tok select 'exp', invitation_id, token from invite_member((select agency_a from fx), 'exp@x.com', 'viewer');
select tests.clear_authentication();
update invitations set expires_at = now() - interval '1 hour' where id = (select id from tok where k = 'exp');
select tests.authenticate_as(unconf) from fx;
select throws_ok($$ select accept_invitation((select token from tok where k = 'unconf')) $$, 'P0001', 'GP:email_unconfirmed', 'unconfirmed email rejected');
select tests.clear_authentication();
select tests.authenticate_as(other) from fx;
select throws_ok($$ select accept_invitation((select token from tok where k = 'mm')) $$, 'P0001', 'GP:invitation_email_mismatch', 'other email rejected');
select tests.clear_authentication();
select tests.authenticate_as(expu) from fx;
select throws_ok($$ select accept_invitation((select token from tok where k = 'exp')) $$, 'P0001', 'GP:invitation_invalid', 'expired invitation rejected');
select tests.clear_authentication();

-- existing admin accepting a viewer invitation keeps role -------------------
insert into invitations(agency_id, email, role, created_by, token)
  select agency_a, 'admina@x.com', 'viewer', owner_a, '00000000-0000-0000-0000-00000000d001' from fx;
select tests.authenticate_as(admin_a) from fx;
select lives_ok($$ select accept_invitation('00000000-0000-0000-0000-00000000d001') $$, 'existing admin accepts viewer invitation');
select tests.clear_authentication();
select results_eq($$ select role from agency_members where user_id = (select admin_a from fx) and agency_id = (select agency_a from fx) $$,
  $$ values ('admin') $$, 'existing role unchanged');
select results_eq($$ select metadata from audit_events where action = 'invitation.accepted'
    and target_id = (select id::text from invitations where token = '00000000-0000-0000-0000-00000000d001') $$,
  $$ values ('{"role":"admin"}'::jsonb) $$, 'accept audit records the effective role');
select results_eq($$ select metadata from audit_events where action = 'invitation.accepted'
    and target_id = (select id::text from tok where k = 't2') $$,
  $$ values ('{"role":"viewer"}'::jsonb) $$, 'accept audit records the invited role for a new member');

-- invitation_preview / revoke_invitation ------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into tok select 'prev', invitation_id, token from invite_member((select agency_a from fx), 'prev@x.com', 'strategist');
select tests.clear_authentication();
select tests.authenticate_anon();
select results_eq($$ select agency_name, role, status from invitation_preview((select token from tok where k = 'prev')) $$,
  $$ values ('A name', 'strategist', 'valid') $$, 'anon preview shows valid invitation');
select tests.clear_authentication();
select tests.authenticate_as(strat_a1) from fx;
select throws_ok($$ select revoke_invitation((select id from tok where k = 'prev')) $$, 'P0001', 'GP:not_allowed', 'strategist cannot revoke');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select revoke_invitation((select id from tok where k = 'prev')) $$, 'owner revokes');
select tests.clear_authentication();
select tests.authenticate_anon();
select results_eq($$ select status from invitation_preview((select token from tok where k = 'prev')) $$,
  $$ values ('revoked') $$, 'preview shows revoked');
select is_empty($$ select * from invitation_preview(gen_random_uuid()) $$, 'unknown token gives zero rows');
select tests.clear_authentication();

-- only owners manage admin invitations ------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into tok select 'adm', invitation_id, token from invite_member((select agency_a from fx), 'pendadmin@x.com', 'admin');
insert into tok select 'admexp', invitation_id, token from invite_member((select agency_a from fx), 'expadmin@x.com', 'admin');
insert into tok select 'adm2', invitation_id, token from invite_member((select agency_a from fx), 'pendadmin2@x.com', 'admin');
select tests.clear_authentication();
update invitations set expires_at = now() - interval '1 hour' where id = (select id from tok where k = 'admexp');
select tests.authenticate_as(admin_a) from fx;
select throws_ok($$ select revoke_invitation((select id from tok where k = 'adm')) $$, 'P0001', 'GP:not_allowed', 'admin cannot revoke an admin invitation');
select throws_ok($$ select * from invite_member((select agency_a from fx), 'PendAdmin@x.com', 'viewer') $$, 'P0001', 'GP:not_allowed', 'admin re-invite cannot replace a pending admin invitation');
select lives_ok($$ select * from invite_member((select agency_a from fx), 'expadmin@x.com', 'viewer') $$, 'admin re-invite may replace an expired admin invitation');
select tests.clear_authentication();
select results_eq($$ select revoked_at is null from invitations where id = (select id from tok where k = 'adm') $$,
  $$ values (true) $$, 'pending admin invitation untouched');
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select revoke_invitation((select id from tok where k = 'adm')) $$, 'owner revokes an admin invitation');
select lives_ok($$ select * from invite_member((select agency_a from fx), 'pendadmin2@x.com', 'viewer') $$, 'owner re-invite replaces a pending admin invitation');
select tests.clear_authentication();

-- last owner ---------------------------------------------------------------
select tests.authenticate_as(founder) from fx;
select throws_ok($$ select change_member_role((select id from tok where k = 'founded'), (select founder from fx), 'admin') $$, 'P0001', 'GP:last_owner', 'cannot demote last owner');
select throws_ok($$ select remove_member((select id from tok where k = 'founded'), (select founder from fx)) $$, 'P0001', 'GP:last_owner', 'cannot remove last owner');
select tests.clear_authentication();
insert into agency_members(agency_id, user_id, role) select (select id from tok where k = 'founded'), owner2, 'owner' from fx;
select tests.authenticate_as(founder) from fx;
select lives_ok($$ select change_member_role((select id from tok where k = 'founded'), (select founder from fx), 'admin') $$, 'can demote an owner when another exists');
select tests.clear_authentication();

-- admin limits and role change audit ------------------------------------------
select tests.authenticate_as(admin_a) from fx;
select throws_ok($$ select change_member_role((select agency_a from fx), (select admin_a2 from fx), 'viewer') $$, 'P0001', 'GP:not_allowed', 'admin cannot change an admin');
select lives_ok($$ select change_member_role((select agency_a from fx), (select strat_a2 from fx), 'viewer') $$, 'admin changes strategist to viewer');
select tests.clear_authentication();
select results_eq($$ select metadata from audit_events where action = 'member.role_changed' and target_id = (select strat_a2::text from fx) $$,
  $$ values ('{"from":"strategist","to":"viewer"}'::jsonb) $$, 'role change audit metadata');

-- admin and strategist escalation -------------------------------------------------
select tests.authenticate_as(admin_a) from fx;
select throws_ok($$ select change_member_role((select agency_a from fx), (select strat_a3 from fx), 'admin') $$, 'P0001', 'GP:not_allowed', 'admin cannot promote strategist to admin');
select throws_ok($$ select change_member_role((select agency_a from fx), (select strat_a3 from fx), 'owner') $$, 'P0001', 'GP:not_allowed', 'admin cannot promote strategist to owner');
select throws_ok($$ select change_member_role((select agency_a from fx), (select owner_a from fx), 'viewer') $$, 'P0001', 'GP:not_allowed', 'admin cannot demote an owner');
select throws_ok($$ select change_member_role((select agency_a from fx), (select admin_a from fx), 'owner') $$, 'P0001', 'GP:not_allowed', 'admin cannot promote itself to owner');
select throws_ok($$ select remove_member((select agency_a from fx), (select owner_a from fx)) $$, 'P0001', 'GP:not_allowed', 'admin cannot remove an owner');
select throws_ok($$ select remove_member((select agency_a from fx), (select admin_a2 from fx)) $$, 'P0001', 'GP:not_allowed', 'admin cannot remove another admin');
select tests.clear_authentication();
select tests.authenticate_as(strat_a3) from fx;
select throws_ok($$ select change_member_role((select agency_a from fx), (select viewer_a from fx), 'strategist') $$, 'P0001', 'GP:not_allowed', 'strategist cannot change another role');
select throws_ok($$ select change_member_role((select agency_a from fx), (select strat_a3 from fx), 'admin') $$, 'P0001', 'GP:not_allowed', 'strategist cannot promote itself');
select throws_ok($$ select change_member_role((select agency_a from fx), (select strat_a3 from fx), 'strategist') $$, 'P0001', 'GP:not_allowed', 'strategist cannot call change_member_role on itself');
select tests.clear_authentication();
select results_eq($$ select role from agency_members where agency_id = (select agency_a from fx) and user_id in ((select owner_a from fx), (select admin_a from fx), (select admin_a2 from fx), (select strat_a3 from fx)) order by role $$,
  $$ values ('admin'), ('admin'), ('owner'), ('strategist') $$, 'roles unchanged after denied escalations');

-- cross-agency: the owner of B cannot act on agency A ---------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into tok select 'xa', invitation_id, token from invite_member((select agency_a from fx), 'crossa@x.com', 'viewer');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select update_agency((select agency_a from fx), 'Taken', 'EG') $$, 'P0001', 'GP:not_allowed', 'cross-agency update_agency denied');
select throws_ok($$ select * from invite_member((select agency_a from fx), 'evil@x.com', 'viewer') $$, 'P0001', 'GP:not_allowed', 'cross-agency invite_member denied');
select throws_ok($$ select revoke_invitation((select id from tok where k = 'xa')) $$, 'P0001', 'GP:not_allowed', 'cross-agency revoke_invitation denied');
select throws_ok($$ select change_member_role((select agency_a from fx), (select viewer_a from fx), 'strategist') $$, 'P0001', 'GP:not_allowed', 'cross-agency change_member_role denied');
select throws_ok($$ select remove_member((select agency_a from fx), (select viewer_a from fx)) $$, 'P0001', 'GP:not_allowed', 'cross-agency remove_member denied');
select throws_ok($$ select create_client((select agency_a from fx), 'Planted') $$, 'P0001', 'GP:not_allowed', 'cross-agency create_client denied');
select throws_ok($$ select set_client_members('00000000-0000-0000-0000-0000000ca001', array[(select owner_b from fx)]) $$, 'P0001', 'GP:not_allowed', 'cross-agency set_client_members denied');
select tests.clear_authentication();
select results_eq($$ select name from agencies where id = (select agency_a from fx) $$, $$ values ('A name') $$, 'agency A unchanged by cross-agency calls');

-- leaving ---------------------------------------------------------------------
select tests.authenticate_as(owner_b2) from fx;
select lives_ok($$ select remove_member((select agency_b from fx), (select owner_b2 from fx)) $$, 'owner leaves when a second owner remains');
select tests.clear_authentication();
select results_eq($$ select user_id from agency_members where agency_id = (select agency_b from fx) and role = 'owner' $$,
  $$ select owner_b from fx $$, 'remaining owner keeps the agency');
select tests.authenticate_as(admin_a2) from fx;
select lives_ok($$ select remove_member((select agency_a from fx), (select admin_a2 from fx)) $$, 'admin leaves agency');
select tests.clear_authentication();
select is_empty($$ select 1 from agency_members where user_id = (select admin_a2 from fx) and agency_id = (select agency_a from fx) $$, 'admin membership removed');
select tests.authenticate_as(multi) from fx;
select lives_ok($$ select remove_member((select agency_a from fx), (select multi from fx)) $$, 'multi-agency member leaves agency A');
select tests.clear_authentication();
select is_empty($$ select 1 from client_members where user_id = (select multi from fx) and agency_id = (select agency_a from fx) $$, 'agency A client assignments removed');
select results_eq($$ select client_id from client_members where user_id = (select multi from fx) $$,
  $$ values ('00000000-0000-0000-0000-0000000cb001'::uuid) $$, 'agency B client assignments survive leaving A');
select results_eq($$ select count(*)::int from agency_members where user_id = (select multi from fx) and agency_id = (select agency_b from fx) $$,
  $$ values (1) $$, 'agency B membership survives leaving A');
select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select remove_member((select agency_a from fx), (select strat_a1 from fx)) $$, 'strategist leaves agency');
select tests.clear_authentication();
select is_empty($$ select 1 from agency_members where user_id = (select strat_a1 from fx) and agency_id = (select agency_a from fx) $$, 'membership removed');
select is_empty($$ select 1 from client_members where user_id = (select strat_a1 from fx) and agency_id = (select agency_a from fx) $$, 'client_members removed on leave');

-- create_client ---------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select create_client((select agency_a from fx), 'V') $$, 'P0001', 'GP:not_allowed', 'viewer cannot create client');
select tests.clear_authentication();
select tests.authenticate_as(strat_a3) from fx;
insert into tok select 'client', create_client((select agency_a from fx), 'Mine', 'https://m.com'), null;
select results_eq($$ select count(*)::int from clients where id = (select id from tok where k = 'client') $$, $$ values (1) $$, 'creator can select the new client');
select throws_ok($$ select create_client((select agency_a from fx), 'Bad', 'ftp://x') $$, 'P0001', 'GP:invalid_input', 'bad website rejected');
select lives_ok($$ select create_client((select agency_a from fx), 'Upper', 'HTTPS://ok.com') $$, 'uppercase scheme accepted');
select throws_ok($$ update clients set website = 'javascript:alert(1)' where id = (select id from tok where k = 'client') $$, '23514', null, 'direct update to non-http website rejected');
-- column-level update grants
select throws_ok($$ update clients set created_by = (select strat_a3 from fx) where id = (select id from tok where k = 'client') $$, '42501', null, 'cannot forge clients.created_by');
select results_eq($$ with u as (update clients set name = 'Renamed' where id = (select id from tok where k = 'client') returning 1) select count(*)::int from u $$, $$ values (1) $$, 'strategist can still rename client');
select results_eq($$ with u as (update profiles set full_name = 'Strat Three' where id = (select strat_a3 from fx) returning 1) select count(*)::int from u $$, $$ values (1) $$, 'user can update own full_name');
select throws_ok($$ update profiles set created_at = now() where id = (select strat_a3 from fx) $$, '42501', null, 'cannot forge profiles.created_at');
select tests.clear_authentication();

-- set_client_members --------------------------------------------------------------
select tests.authenticate_as(strat_a3) from fx;
select throws_ok($$ select set_client_members((select id from tok where k = 'client'), array[(select strat_a3 from fx)]) $$, 'P0001', 'GP:not_allowed', 'strategist cannot set client members');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select set_client_members((select id from tok where k = 'client'), array[(select owner_b from fx)]) $$, 'P0001', 'GP:invalid_input', 'foreign user rejected');
select lives_ok($$ select set_client_members((select id from tok where k = 'client'), array[(select admin_a from fx)]) $$, 'owner sets client members');
select tests.clear_authentication();
select results_eq($$ select user_id from client_members where client_id = (select id from tok where k = 'client') $$,
  $$ select admin_a from fx $$, 'set is replaced');

-- agency_team ----------------------------------------------------------------------
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select * from agency_team((select agency_a from fx)) $$, 'P0001', 'GP:not_allowed', 'non-member cannot read team');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select results_eq($$ select email from agency_team((select agency_a from fx)) where user_id = (select owner_a from fx) $$,
  $$ values ('ownerA@x.com') $$, 'member reads team emails');
-- private schema is not reachable
select throws_ok($$ select private.log_audit(null, 'x', 'y', 'z') $$, '42501', null, 'private.log_audit not callable');
select tests.clear_authentication();

-- anon denied ---------------------------------------------------------------------------
select tests.authenticate_anon();
select throws_ok(s, '42501', null, 'anon denied: ' || s)
  from unnest(array[
    $$ select public.create_agency('x') $$,
    $$ select public.update_agency(gen_random_uuid(), 'x', 'EG') $$,
    $$ select * from public.invite_member(gen_random_uuid(), 'a@b.co', 'viewer') $$,
    $$ select public.revoke_invitation(gen_random_uuid()) $$,
    $$ select public.accept_invitation(gen_random_uuid()) $$,
    $$ select public.change_member_role(gen_random_uuid(), gen_random_uuid(), 'viewer') $$,
    $$ select public.remove_member(gen_random_uuid(), gen_random_uuid()) $$,
    $$ select * from public.agency_team(gen_random_uuid()) $$,
    $$ select public.create_client(gen_random_uuid(), 'x') $$,
    $$ select public.set_client_members(gen_random_uuid(), array[]::uuid[]) $$
  ]) s;
select tests.clear_authentication();

select * from finish();
rollback;
