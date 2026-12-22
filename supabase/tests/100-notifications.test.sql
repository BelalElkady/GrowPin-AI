begin;
select plan(35);

-- Notifications and emails left in the database by other tests must not be picked up here.
update notifications set email_sent_at = now() where email_sent_at is null;

create temp table fx as select
  tests.create_user('nt-ownerA@x.com') as owner_a,
  tests.create_user('nt-strat1@x.com') as strat1,
  tests.create_user('nt-strat2@x.com') as strat2,
  tests.create_user('nt-ownerB@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000a9a01'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000b9a01'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000a9a11'::uuid as client_a,
  gen_random_uuid() as r_wait, gen_random_uuid() as r_done, gen_random_uuid() as r_rev, gen_random_uuid() as r_block,
  gen_random_uuid() as r_fail, gen_random_uuid() as r_cancel, gen_random_uuid() as r_noans, gen_random_uuid() as r_orphan;
grant select on fx to authenticated, service_role;
insert into agencies(id, name, created_by) select agency_a, 'NA', owner_a from fx union all select agency_b, 'NB', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all select agency_a, strat1, 'strategist' from fx
  union all select agency_a, strat2, 'strategist' from fx union all select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'Notif Client', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select client_a, strat1, agency_a from fx;
update user_preferences set locale = 'ar' where user_id = (select strat1 from fx);

insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, created_by)
  select r_wait, agency_a, client_a, 'custom', 'en', 2, strat1 from fx
  union all select r_done, agency_a, client_a, 'custom', 'en', 2, strat1 from fx
  union all select r_rev, agency_a, client_a, 'custom', 'en', 2, strat1 from fx
  union all select r_block, agency_a, client_a, 'custom', 'en', 2, strat1 from fx
  union all select r_fail, agency_a, client_a, 'custom', 'en', 2, strat1 from fx
  union all select r_cancel, agency_a, client_a, 'custom', 'en', 2, strat1 from fx
  union all select r_noans, agency_a, client_a, 'custom', 'en', 2, strat1 from fx
  union all select r_orphan, agency_a, client_a, 'custom', 'en', 2, null from fx;
select is((select count(*)::int from notifications where agency_id = (select agency_a from fx)), 0, 'starting runs notifies nobody');

-- Status changes -------------------------------------------------------------------------------------
update runs set status = 'running' where id in (select r_wait from fx union select r_done from fx union select r_rev from fx);
select is((select count(*)::int from notifications where agency_id = (select agency_a from fx)), 0, 'running is not worth a notification');
update runs set status = 'waiting_for_input', questions = '["Q?"]' where id = (select r_wait from fx);
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, attempt)
  select r_done, agency_a, client_a, 'qa', 'qa_reviewer', 'completed', 1 from fx;
update runs set status = 'completed', qa_verdict = 'pass' where id = (select r_done from fx);
update runs set status = 'needs_revision', qa_verdict = 'needs_revision' where id = (select r_rev from fx);
update runs set status = 'blocked', qa_verdict = 'blocked' where id = (select r_block from fx);
update runs set status = 'failed', error_code = 'credits' where id = (select r_fail from fx);
update runs set status = 'cancelled' where id = (select r_cancel from fx);
update runs set status = 'cancelled', error_code = 'no_answer' where id = (select r_noans from fx);
update runs set status = 'failed', error_code = 'credits' where id = (select r_orphan from fx);

select results_eq($$ select kind from notifications where agency_id = (select agency_a from fx) order by kind $$,
  $$ values ('run_blocked'::text), ('run_cancelled'), ('run_completed'), ('run_failed'), ('run_needs_revision'), ('run_waiting') $$,
  'one notification per meaningful status');
select is((select count(*)::int from notifications where user_id = (select strat1 from fx)), 6, 'all go to the run''s creator');
select is((select count(*)::int from notifications where run_id = (select r_cancel from fx)), 0, 'a user''s own cancel does not notify');
select is((select count(*)::int from notifications where run_id = (select r_orphan from fx)), 0, 'a run with no creator notifies nobody');
select is((select count(*)::int from notifications where run_id = (select r_noans from fx) and kind = 'run_cancelled'), 1, 'an unanswered run that expired does');

-- Someone who lost access hears nothing ---------------------------------------------------------------
create temp table lx as select gen_random_uuid() as r_client_gone, gen_random_uuid() as r_member_gone;
grant select on lx to authenticated, service_role;
insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, created_by)
  select r_client_gone, agency_a, client_a, 'custom', 'en', 2, strat2 from fx, lx
  union all select r_member_gone, agency_a, client_a, 'custom', 'en', 2, strat1 from fx, lx;
-- strat2 was never assigned to the client; strat1 is removed from the agency.
update runs set status = 'failed', error_code = 'credits' where id = (select r_client_gone from lx);
select is((select count(*)::int from notifications where run_id = (select r_client_gone from lx)), 0, 'a creator without access to the client is not notified');
insert into client_members(client_id, user_id, agency_id) select client_a, strat2, agency_a from fx;
insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, created_by)
  select gen_random_uuid(), agency_a, client_a, 'custom', 'en', 2, strat2 from fx;
update runs set status = 'failed', error_code = 'credits' where created_by = (select strat2 from fx) and status = 'queued';
select is((select count(*)::int from notifications where user_id = (select strat2 from fx)), 1, 'once assigned to the client, the creator is notified');
delete from client_members where user_id = (select strat2 from fx);
update notifications set email_last_attempt_at = null, email_attempts = 0 where user_id = (select strat2 from fx);
delete from agency_members where user_id = (select strat1 from fx);
update runs set status = 'failed', error_code = 'credits' where id = (select r_member_gone from lx);
select is((select count(*)::int from notifications where run_id = (select r_member_gone from lx)), 0, 'a creator removed from the agency is not notified');
select tests.authenticate_service();
select is((select count(*)::int from worker_claim_notification_emails(50) where to_email = 'nt-strat2@x.com'), 0, 'no email goes to someone whose access to the client ended');
select tests.clear_authentication();
insert into agency_members(agency_id, user_id, role) select agency_a, strat1, 'strategist' from fx;
update notifications set email_last_attempt_at = null, email_attempts = 0, email_sent_at = null where user_id = (select strat1 from fx);

-- Reading ---------------------------------------------------------------------------------------------
select tests.authenticate_as(strat1) from fx;
select is((select count(*)::int from notifications), 6, 'the creator reads their notifications');
select throws_ok($$ insert into notifications(user_id, agency_id, run_id, kind) select strat1, agency_a, r_done, 'run_failed' from fx $$, '42501', null, 'no direct insert');
select throws_ok($$ update notifications set read_at = now() $$, '42501', null, 'no direct update');
select throws_ok($$ delete from notifications $$, '42501', null, 'no direct delete');
select tests.clear_authentication();
select tests.authenticate_as(strat2) from fx;
select is_empty($$ select 1 from notifications where user_id = (select strat1 from fx) $$, 'another member of the agency reads none of the creator''s');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select is_empty($$ select 1 from notifications $$, 'the agency owner reads none of someone else''s');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from notifications $$, 'another agency reads none');
select lives_ok($$ select mark_notifications_read(array(select id from notifications)) $$, 'marking nothing visible does nothing');
select tests.clear_authentication();
select is((select count(*)::int from notifications where read_at is not null and agency_id = (select agency_a from fx)), 0, 'and changed nothing');

select tests.authenticate_as(strat1) from fx;
select lives_ok($$ select mark_notifications_read(array[(select id from notifications where kind = 'run_failed')]) $$, 'marking one as read');
select is((select count(*)::int from notifications where read_at is not null), 1, 'marks only that one');
select lives_ok($$ select mark_notifications_read(null) $$, 'marking all');
select is((select count(*)::int from notifications where read_at is null), 0, 'marks every one of the user''s');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select mark_notifications_read(null) $$, '42501', null, 'anon cannot mark');
select tests.clear_authentication();

-- Worker: email queue ---------------------------------------------------------------------------------
select tests.authenticate_as(strat1) from fx;
select throws_ok($$ select * from worker_claim_notification_emails(5) $$, '42501', null, 'users cannot claim emails');
select tests.clear_authentication();
select tests.authenticate_service();
create temp table claimed(id uuid, to_email text, locale text, kind text, run_id uuid, type_name_en text, link_id uuid, counted int);
grant all on claimed to service_role;
insert into claimed select c.id, c.to_email, c.locale, c.kind, c.run_id, c.type_name_en, c.link_id, c.approved + c.changes + c.unanswered + c.waiting from worker_claim_notification_emails(10) c;
select results_eq($$ select count(*)::int, min(to_email), min(locale) from claimed $$, $$ values (6, 'nt-strat1@x.com', 'ar') $$, 'all six are claimed with the creator''s email and language');
select is_empty($$ select 1 from claimed where run_id is null or type_name_en is null or link_id is not null or counted <> 0 $$, 'each with its run, and no link or posts to count');
select is((select count(*)::int from worker_claim_notification_emails(10)), 0, 'an immediate second claim returns nothing');
select tests.clear_authentication();
update notifications set email_last_attempt_at = null, email_after = now() + interval '1 second';
select tests.authenticate_service();
select is((select count(*)::int from worker_claim_notification_emails(10)), 0, 'an email is not claimed before its time');
select tests.clear_authentication();
update notifications set email_after = now();
update notifications set email_last_attempt_at = now() - interval '2 minutes';
select tests.authenticate_service();
select is((select count(*)::int from worker_claim_notification_emails(2)), 2, 'after a minute they can be retried, up to the limit');
select lives_ok($$ select worker_mark_notification_emailed((select id from claimed where kind = 'run_failed')) $$, 'marking one emailed');
select tests.clear_authentication();
update notifications set email_last_attempt_at = now() - interval '2 minutes';
select tests.authenticate_service();
select is((select count(*)::int from worker_claim_notification_emails(10) where kind = 'run_failed'), 0, 'an emailed notification is never claimed again');
select tests.clear_authentication();
update notifications set email_attempts = 3, email_last_attempt_at = now() - interval '2 minutes' where email_sent_at is null;
select tests.authenticate_service();
select is((select count(*)::int from worker_claim_notification_emails(10)), 0, 'at most three attempts per notification');
select tests.clear_authentication();
update notifications set email_attempts = 0, email_last_attempt_at = null, created_at = now() - interval '3 days' where email_sent_at is null;
select tests.authenticate_service();
select is((select count(*)::int from worker_claim_notification_emails(10)), 0, 'nothing older than two days is sent');
select tests.clear_authentication();

select * from finish();
rollback;
