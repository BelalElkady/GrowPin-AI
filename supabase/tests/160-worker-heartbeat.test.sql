begin;
select plan(8);
create temp table fx as select tests.create_user('wh-admin@x.com') as padmin, tests.create_user('wh-user@x.com') as plain;
grant select on fx to authenticated, service_role;
delete from public.worker_heartbeats;
insert into platform_admins(user_id) select padmin from fx;

select tests.authenticate_as(padmin) from fx;
select is((select admin_worker_status() -> 'last_seen'), 'null'::jsonb, 'before any heartbeat there is no last seen');
select tests.clear_authentication();

select tests.authenticate_service();
select lives_ok($$ select worker_heartbeat('worker-1', now() - interval '1 hour') $$, 'the worker records a heartbeat');
select lives_ok($$ select worker_heartbeat('worker-1', null) $$, 'and again, keeping its start time');
select throws_ok($$ select worker_heartbeat('', now()) $$, 'P0001', 'GP:invalid_input', 'a blank name is refused');
select tests.clear_authentication();

select tests.authenticate_as(padmin) from fx;
select ok((select (admin_worker_status() ->> 'seconds_since_seen')::int between 0 and 5), 'the admin sees a fresh heartbeat');
select ok((select admin_worker_status() ? 'queued_runs' and admin_worker_status() ? 'waiting_pdfs'), 'and the queue sizes');
select tests.clear_authentication();

select tests.authenticate_as(plain) from fx;
select throws_ok($$ select admin_worker_status() $$, 'P0001', 'GP:not_allowed', 'other users cannot read it');
select throws_ok($$ select worker_heartbeat('x', now()) $$, '42501', null, 'and cannot write a heartbeat');
select tests.clear_authentication();
select * from finish();
rollback;
