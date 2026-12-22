begin;
select plan(42);

create temp table fx as select
  tests.create_user('ct-owner@x.com') as owner_a,
  tests.create_user('ct-strat@x.com') as strat_a,
  tests.create_user('ct-other@x.com') as strat_other,
  tests.create_user('ct-viewer@x.com') as viewer_a,
  tests.create_user('ct-support@x.com') as support,
  tests.create_user('ct-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000d1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000d2001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000dca01'::uuid as client_a,
  '00000000-0000-0000-0000-0000000dcb01'::uuid as client_b;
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
  select client_b, agency_b, 'B', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a, strat_a, agency_a from fx union all
  select client_a, viewer_a, agency_a from fx;
insert into platform_admins(user_id) select support from fx;
create temp table c(id uuid);
grant all on c to authenticated;

-- An editor creates and edits ------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
insert into c select save_client_contact((select client_a from fx), null, '  Mona Adel  ', 'Owner', 'ar', 'mona@example.com', '+201001234567');
select is((select name from client_contacts where id = (select id from c)), 'Mona Adel', 'an editor creates a contact, trimmed');
select is((select phone from client_contact_details where contact_id = (select id from c)), '+201001234567', 'the editor reads the phone');
select is(save_client_contact((select client_a from fx), (select id from c), 'Mona A.', '', 'en', '', null), (select id from c), 'editing returns the same id');
select is((select name || '|' || role || '|' || language from client_contacts), 'Mona A.||en', 'the edit is stored');
select is((select count(*)::int from client_contact_details where email is null and phone is null), 1, 'empty email and phone are stored as null');
select lives_ok($$ select save_client_contact((select client_a from fx), (select id from c), 'Mona A.', '', 'en', 'mona@example.com', '+201001234567') $$, 'the details are set again');
select throws_ok($$ select save_client_contact((select client_a from fx), null, '   ', '', 'en', null, null) $$, 'P0001', 'GP:invalid_input', 'a name is required');
select throws_ok($$ select save_client_contact((select client_a from fx), null, 'X', '', 'fr', null, null) $$, 'P0001', 'GP:invalid_input', 'the language is ar or en');
select throws_ok($$ select save_client_contact((select client_a from fx), null, 'X', '', 'en', null, '01001234567') $$, 'P0001', 'GP:invalid_input', 'a phone needs a country code');
select throws_ok($$ select save_client_contact((select client_a from fx), null, 'X', '', 'en', 'nonsense', null) $$, 'P0001', 'GP:invalid_input', 'a malformed email is refused');
select throws_ok($$ insert into client_contacts(agency_id, client_id, name, language) select agency_a, client_a, 'X', 'en' from fx $$, '42501', null, 'no direct insert');
select throws_ok($$ update client_contact_details set phone = null $$, '42501', null, 'no direct update');
select throws_ok($$ select set_client_internal_review((select client_a from fx), true) $$, 'P0001', 'GP:not_allowed', 'a strategist cannot switch internal review');
select throws_ok($$ update clients set internal_review = true $$, '42501', null, 'nor by updating the column');
select throws_ok($$ select set_agency_time_zone((select agency_a from fx), 'Africa/Cairo') $$, 'P0001', 'GP:not_allowed', 'a strategist cannot set the time zone');
select tests.clear_authentication();

-- Readers without edit rights ------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select is((select name from client_contacts), 'Mona A.', 'a viewer reads the name');
select is((select count(*)::int from client_contact_details), 0, 'but not the email or phone');
select throws_ok($$ select save_client_contact((select client_a from fx), null, 'X', '', 'en', null, null) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot save');
select throws_ok($$ select delete_client_contact((select id from c)) $$, 'P0001', 'GP:not_allowed', 'nor delete');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select grant_support_access((select client_a from fx), 24) $$, 'support access is granted');
select tests.clear_authentication();
select tests.authenticate_as(support) from fx;
select is((select count(*)::int from client_contacts), 1, 'a support grantee reads the name');
select is((select count(*)::int from client_contact_details), 0, 'but not the email or phone');
select throws_ok($$ select save_client_contact((select client_a from fx), (select id from c), 'X', '', 'en', null, null) $$, 'P0001', 'GP:not_allowed', 'support cannot save');
select tests.clear_authentication();

select tests.authenticate_as(strat_other) from fx;
select is((select count(*)::int from client_contacts) + (select count(*)::int from client_contact_details), 0, 'an unassigned strategist reads nothing');
select throws_ok($$ select save_client_contact((select client_a from fx), (select id from c), 'X', '', 'en', null, null) $$, 'P0001', 'GP:not_allowed', 'and saves nothing');
select throws_ok($$ select delete_client_contact((select id from c)) $$, 'P0001', 'GP:not_allowed', 'or deletes');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is((select count(*)::int from client_contacts) + (select count(*)::int from client_contact_details), 0, 'another agency reads nothing');
select throws_ok($$ select save_client_contact((select client_a from fx), (select id from c), 'X', '', 'en', null, null) $$, 'P0001', 'GP:not_allowed', 'its owner cannot save a contact of this client');
select throws_ok($$ select delete_client_contact((select id from c)) $$, 'P0001', 'GP:not_allowed', 'or delete it');
select throws_ok($$ select save_client_contact((select client_b from fx), (select id from c), 'X', '', 'en', null, null) $$, 'P0001', 'GP:not_found', 'a contact cannot be moved to another client');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select * from client_contacts $$, '42501', null, 'anon has no access');
select tests.clear_authentication();

-- Manager settings -------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select set_client_internal_review((select client_a from fx), true) $$, 'a manager switches internal review on');
select is((select internal_review from clients where id = (select client_a from fx)), true, 'it is stored');
select throws_ok($$ select set_client_internal_review((select client_b from fx), true) $$, 'P0001', 'GP:not_allowed', 'not for another agency''s client');
select lives_ok($$ select set_agency_time_zone((select agency_a from fx), 'Africa/Cairo') $$, 'a manager sets the time zone');
select is((select time_zone from agencies where id = (select agency_a from fx)), 'Africa/Cairo', 'it is stored');
select throws_ok($$ select set_agency_time_zone((select agency_a from fx), 'Mars/Base') $$, 'P0001', 'GP:invalid_input', 'an unknown zone is refused');
select throws_ok($$ select set_agency_time_zone((select agency_b from fx), 'UTC') $$, 'P0001', 'GP:not_allowed', 'not for another agency');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action in ('client.internal_review', 'agency.time_zone') and agency_id = (select agency_a from fx)), 2, 'both settings are audited');

-- Deleting ----------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select delete_client_contact((select id from c)) $$, 'an editor deletes');
select lives_ok($$ select save_client_contact((select client_a from fx), null, 'Second', '', 'en', null, '+201001234567') $$, 'another is added');
select tests.clear_authentication();
delete from clients where id = (select client_a from fx);
select is((select count(*)::int from client_contacts) + (select count(*)::int from client_contact_details), 0, 'contacts go with the client');

select * from finish();
rollback;
