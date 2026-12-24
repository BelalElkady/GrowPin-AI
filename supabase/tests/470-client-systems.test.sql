begin;
select no_plan();

create temp table fx as select
  tests.create_user('cs-owner@x.com') as owner_a,
  tests.create_user('cs-strat@x.com') as strat_a,
  tests.create_user('cs-viewer@x.com') as viewer_a,
  tests.create_user('cs-ownerb@x.com') as owner_b,
  tests.create_user('cs-support@x.com') as support,
  '00000000-0000-0000-0000-000000045001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000045002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000045ca01'::uuid as c1,
  '00000000-0000-0000-0000-00000045ca02'::uuid as c2;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx union all select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select c1, agency_a, 'Sahel Dental', owner_a from fx union all
  select c2, agency_a, 'Doomed', owner_a from fx;
insert into client_members(client_id, user_id, agency_id)
  select c1, strat_a, agency_a from fx union all select c1, viewer_a, agency_a from fx;
insert into support_grants(client_id, agency_id, grantee_id, granted_by, expires_at)
  select c1, agency_a, support, owner_a, now() + interval '1 day' from fx;
-- Other tests' and people's rows must not be claimed here.
update client_systems set next_read_at = null;

create temp table res(k text primary key, v uuid);
grant all on res to authenticated, anon, service_role;
create function pg_temp.sid(_k text) returns uuid language sql as $$ select v from res where k = _k $$;
grant execute on function pg_temp.sid(text) to public;

-- Connecting ---------------------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
insert into res select 'hs', connect_client_system((select c1 from fx), 'hubspot', null, null, null, 'pat-one', null);
insert into res select 'od', connect_client_system((select c1 from fx), 'odoo', 'https://sahel.odoo.com', 'sahel', 'growpin@sahel.com', 'odoo-one', current_date + 80);
select tests.clear_authentication();
select isnt(pg_temp.sid('hs'), null::uuid, 'an assigned strategist connects HubSpot');
select is((select d.decrypted_secret::jsonb from client_systems s join vault.decrypted_secrets d on d.id = s.secret_id where s.id = pg_temp.sid('od')),
          '{"key":"odoo-one","login":"growpin@sahel.com"}'::jsonb, 'the key and the sign-in name sit in Vault');
select is((select status from client_systems where id = pg_temp.sid('hs')), 'checking', 'a new connection waits for its first read');
select is((select count(*)::int from audit_events where action = 'system.connected' and agency_id = (select agency_a from fx)), 2, 'connecting is audited');

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select connect_client_system((select c1 from fx), 'hubspot', null, null, null, 'k', null) $$, 'GP:not_allowed', 'a viewer cannot connect');
select throws_ok($$ select request_system_refresh(pg_temp.sid('hs')) $$, 'GP:not_allowed', 'nor refresh');
select throws_ok($$ select disconnect_client_system(pg_temp.sid('hs')) $$, 'GP:not_allowed', 'nor disconnect');
select is((select count(status)::int from client_systems), 2, 'a viewer sees the connections');
select throws_ok($$ select secret_id from client_systems $$, '42501', null, 'the secret id is not readable');
select throws_ok($$ select address from client_systems $$, '42501', null, 'nor the address');
select throws_ok($$ select database from client_systems $$, '42501', null, 'nor the database name');
select throws_ok($$ select lease_token from client_systems $$, '42501', null, 'nor the lease');
select throws_ok($$ select worker_claim_system(null, 60) $$, '42501', null, 'nor can a browser claim one');
select throws_ok($$ update client_systems set status = 'connected' $$, '42501', null, 'nor write one');
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select connect_client_system((select c1 from fx), 'hubspot', null, null, null, 'k', null) $$, 'GP:not_allowed', 'another agency cannot connect');
select throws_ok($$ select disconnect_client_system(pg_temp.sid('hs')) $$, 'GP:not_allowed', 'nor disconnect');
select is((select count(id)::int from client_systems), 0, 'nor see anything');
select tests.authenticate_as(support) from fx;
select throws_ok($$ select connect_client_system((select c1 from fx), 'hubspot', null, null, null, 'k', null) $$, 'GP:not_allowed', 'support cannot connect');
select throws_ok($$ select request_system_refresh(pg_temp.sid('hs')) $$, 'GP:not_allowed', 'nor refresh');
select tests.authenticate_anon();
select throws_ok($$ select id from client_systems $$, '42501', null, 'a visitor has nothing');
select throws_ok($$ select connect_client_system((select c1 from fx), 'hubspot', null, null, null, 'k', null) $$, '42501', null, 'and connects nothing');

-- What may be entered ---------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
create function pg_temp.try(_provider text, _address text, _database text, _login text, _key text, _expires date) returns uuid
  language sql as $$ select connect_client_system((select c2 from fx), _provider, _address, _database, _login, _key, _expires) $$;
grant execute on function pg_temp.try(text, text, text, text, text, date) to public;
select throws_ok($$ select pg_temp.try('hubspot', 'https://x.com', null, null, 'k', null) $$, 'GP:invalid_input', 'HubSpot takes no address');
select throws_ok($$ select pg_temp.try('odoo', null, 'd', 'l', 'k', null) $$, 'GP:invalid_input', 'Odoo needs an address');
select throws_ok($$ select pg_temp.try('odoo', 'https://x.com', ' ', 'l', 'k', null) $$, 'GP:invalid_input', 'and a database');
select throws_ok($$ select pg_temp.try('odoo', 'https://x.com', 'd', null, 'k', null) $$, 'GP:invalid_input', 'and a sign-in name');
select throws_ok($$ select pg_temp.try('odoo', 'file:///etc', 'd', 'l', 'k', null) $$, 'GP:invalid_input', 'and a web address');
select throws_ok($$ select pg_temp.try('zoho', null, null, null, 'k', null) $$, 'GP:invalid_input', 'an unknown system is refused');
select throws_ok($$ select pg_temp.try('hubspot', null, null, null, '', null) $$, 'GP:invalid_input', 'an empty key is refused');
select throws_ok($$ select pg_temp.try('hubspot', null, null, null, E'a\r\nb', null) $$, 'GP:invalid_input', 'a key with a line break is refused');
select throws_ok($$ select pg_temp.try('hubspot', null, null, null, repeat('a', 4097), null) $$, 'GP:invalid_input', 'a key that is too long is refused');
select throws_ok($$ select pg_temp.try('hubspot', null, null, null, 'k', current_date) $$, 'GP:invalid_input', 'a key that has expired is refused');

-- Reading -----------------------------------------------------------------------------------------
select tests.authenticate_service();
insert into res select 't1', token from worker_claim_system(pg_temp.sid('hs'), 60);
select isnt(pg_temp.sid('t1'), null::uuid, 'the worker claims a connection by id');
select is((select count(*)::int from worker_claim_system(pg_temp.sid('hs'), 60)), 0, 'a claimed one is not claimed twice');
select results_eq($$ select provider, address, database, secret::jsonb ->> 'key' from worker_claim_system(null, 60) $$,
  $$ values ('odoo', 'https://sahel.odoo.com', 'sahel', 'odoo-one') $$, 'the queue gives the other, with its key');
select is((select count(*)::int from worker_claim_system(null, 60)), 0, 'then nothing is due');
select is(worker_finish_system(pg_temp.sid('hs'), gen_random_uuid(), '{"version":1}', null), false, 'a stranger''s token saves nothing');
select is((select figures from client_systems where id = pg_temp.sid('hs')), null::jsonb, 'indeed');
select throws_ok($$ select worker_finish_system(pg_temp.sid('hs'), pg_temp.sid('t1'), null, null) $$, 'GP:invalid_input', 'a read ends with figures or a reason');
select throws_ok($$ select worker_finish_system(pg_temp.sid('hs'), pg_temp.sid('t1'), null, 'made up') $$, '23514', null, 'and with a known reason');
select is(worker_finish_system(pg_temp.sid('hs'), pg_temp.sid('t1'), '{"version":1}', null), true, 'the figures are kept');
select throws_ok($$ select secret_id from client_systems $$, '42501', null, 'the worker reads keys only through its door');
select tests.clear_authentication();
select results_eq($$ select status, error_code, figures, figures_at is not null, next_read_at between now() + interval '23 hours' and now() + interval '25 hours' from client_systems where id = pg_temp.sid('hs') $$,
  $$ values ('connected', null::text, '{"version":1}'::jsonb, true, true) $$, 'a good read connects it and comes back in a day');

-- Ends a read of the HubSpot connection with a reason, starting from the state given.
create function pg_temp.fail(_status text, _error text, _since interval default null) returns void language plpgsql as $$
declare _t uuid;
begin
  update client_systems set status = _status, failing_since = now() - _since, lease_until = null where id = pg_temp.sid('hs');
  select token into _t from worker_claim_system(pg_temp.sid('hs'), 60);
  perform worker_finish_system(pg_temp.sid('hs'), _t, null, _error);
end $$;
create function pg_temp.told(_kind text) returns int language sql as $$
  select count(*)::int from notifications where user_id = (select strat_a from fx) and kind = _kind $$;

select pg_temp.fail('connected', 'timeout');
select results_eq($$ select status, error_code, figures is not null, next_read_at < now() + interval '11 minutes' from client_systems where id = pg_temp.sid('hs') $$,
  $$ values ('connected', 'timeout', true, true) $$, 'a passing failure keeps the figures and is tried again soon');
select is(pg_temp.told('system_attention'), 0, 'and tells nobody');
select pg_temp.fail('connected', 'unreachable', interval '4 days');
select results_eq($$ select status, next_read_at is not null from client_systems where id = pg_temp.sid('hs') $$, $$ values ('attention', true) $$, 'three days of failures need attention');
select is(pg_temp.told('system_attention'), 1, 'and the person who connected it is told');
select is((select metadata from audit_events where action = 'system.attention' and agency_id = (select agency_a from fx)), '{"provider":"hubspot","reason":"unreachable"}'::jsonb, 'and it is audited');
delete from notifications where kind = 'system_attention';
select pg_temp.fail('attention', 'unreachable', interval '4 days');
select is(pg_temp.told('system_attention'), 0, 'still failing is no news');
select pg_temp.fail('checking', 'key_refused');
select is(pg_temp.told('system_attention'), 0, 'nor is a failure of a read someone is watching');

select pg_temp.fail('connected', e) from unnest(array['key_refused']) e;
select results_eq($$ select status, error_code, next_read_at from client_systems where id = pg_temp.sid('hs') $$, $$ values ('attention', 'key_refused', null::timestamptz) $$, 'a refused key is not tried again');
select is(pg_temp.told('system_attention'), 1, 'and is told once');
select pg_temp.fail('connected', 'access_missing');
select is((select next_read_at from client_systems where id = pg_temp.sid('hs')), null::timestamptz, 'nor is missing access');
select pg_temp.fail('connected', 'plan_excluded');
select is((select next_read_at from client_systems where id = pg_temp.sid('hs')), null::timestamptz, 'nor a plan without access');
select pg_temp.fail('connected', 'blocked_address');
select is((select next_read_at from client_systems where id = pg_temp.sid('hs')), null::timestamptz, 'nor an address that is not allowed');
update client_systems set key_expires_on = current_date where id = pg_temp.sid('hs');
select pg_temp.fail('connected', 'key_refused');
select is((select error_code from client_systems where id = pg_temp.sid('hs')), 'key_expired', 'a key refused after its date has expired');
update client_systems set figures = null where id = pg_temp.sid('hs');
select pg_temp.fail('checking', 'timeout');
select is((select status from client_systems where id = pg_temp.sid('hs')), 'attention', 'a first read that fails is shown at once');

-- Refreshing by hand ------------------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select request_system_refresh(pg_temp.sid('hs')) $$, 'an editor asks for a read');
select throws_ok($$ select request_system_refresh(pg_temp.sid('hs')) $$, 'GP:rate_limited', 'not twice within 5 minutes');
select throws_ok($$ select request_system_refresh(gen_random_uuid()) $$, 'GP:not_found', 'nor of nothing');
select tests.clear_authentication();
select results_eq($$ select status, next_read_at <= now() from client_systems where id = pg_temp.sid('hs') $$, $$ values ('checking', true) $$, 'it is due at once');

-- Reminders ---------------------------------------------------------------------------------------
create function pg_temp.remind(_days int) returns int language plpgsql as $$
begin
  update client_systems set key_expires_on = current_date + _days, status = 'connected' where id = pg_temp.sid('od');
  update client_systems set key_expires_on = null where id <> pg_temp.sid('od');
  return worker_system_reminders();
end $$;
select is(pg_temp.remind(15), 0, 'no reminder 15 days before');
select is(pg_temp.remind(14), 1, 'one 14 days before');
select is(pg_temp.remind(10), 0, 'and no other until');
select is(pg_temp.remind(3), 1, '3 days before');
select is(pg_temp.remind(1), 0, 'and that is the last');
select ok(pg_temp.told('system_key_expiring') >= 1, 'whoever connected it is told');
select lives_ok($$ select * from worker_claim_notification_emails(50) $$, 'the email of one is claimed like the others');

-- Replacing and ending ------------------------------------------------------------------------------
create temp table old as select s.id, s.secret_id, c.token from client_systems s, worker_claim_system(pg_temp.sid('hs'), 60) c where s.id = c.id;
grant select on old to authenticated;
select tests.authenticate_as(strat_a) from fx;
insert into res select 'hs2', connect_client_system((select c1 from fx), 'hubspot', null, null, null, 'pat-two', null);
select tests.clear_authentication();
select is((select count(*)::int from vault.secrets where id = (select secret_id from old)), 0, 'a replaced key leaves Vault');
select is((select count(*)::int from audit_events where action = 'system.replaced' and agency_id = (select agency_a from fx)), 1, 'and replacing is audited as such');
select is(worker_finish_system((select id from old), (select token from old), '{"version":1}', null), false, 'a read of the old one saves nothing');
select is((select figures from client_systems where id = pg_temp.sid('hs2')), null::jsonb, 'not over the new one either');
select tests.authenticate_as(owner_a) from fx;
select is((select accounts from project_contents((select c1 from fx))), 2, 'deleting a project says that its connected systems go too');
select tests.clear_authentication();
create temp table secrets as select secret_id from client_systems where client_id = (select c1 from fx);
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select disconnect_client_system(pg_temp.sid('hs2')) $$, 'an editor disconnects');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action = 'system.disconnected' and agency_id = (select agency_a from fx)), 1, 'which is audited');
delete from clients where id = (select c1 from fx);
select is((select count(*)::int from vault.secrets where id in (select secret_id from secrets)), 0, 'no key outlives its connection or its client');
select is((select count(*)::int from audit_events where metadata::text ~ 'pat-|odoo-one|growpin@'), 0, 'no key or sign-in name is audited');

select * from finish();
rollback;
