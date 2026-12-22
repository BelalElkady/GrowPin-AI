begin;
select plan(77);

-- Notifications left in the database by other tests must not be picked up here.
update notifications set email_sent_at = now() where email_sent_at is null;

create temp table fx as select
  tests.create_user('wn-owner@x.com') as owner_a,
  tests.create_user('wn-admin@x.com') as admin_a,
  tests.create_user('wn-strat@x.com') as strat,
  tests.create_user('wn-gone@x.com') as gone,
  tests.create_user('wn-viewer@x.com') as viewer_a,
  tests.create_user('wn-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-000000038001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000038002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000038ca01'::uuid as client_a,
  '00000000-0000-0000-0000-00000038ca02'::uuid as client_a2;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx union all select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, admin_a, 'admin' from fx union all
  select agency_a, strat, 'strategist' from fx union all
  select agency_a, gone, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a, agency_a, 'Sahel Dental', owner_a from fx union all
  select client_a2, agency_a, 'Nakhla', owner_a from fx;
insert into client_members(client_id, user_id, agency_id)
  select c, u, agency_a from fx, unnest(array[client_a, client_a2]) c, unnest(array[strat, gone, viewer_a]) u;
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;
update user_preferences set locale = 'ar' where user_id = (select strat from fx);

create temp table p(name text primary key, id uuid);
create temp table l(name text primary key, id uuid, token text);
create temp table contact(id uuid);
grant all on p, l, contact to authenticated, anon, service_role;

create function pg_temp.post(_name text) returns uuid language sql as $$ select id from p where name = _name $$;
create function pg_temp.link(_name text) returns uuid language sql as $$ select id from l where name = _name $$;
create function pg_temp.tok(_name text) returns text language sql as $$ select token from l where name = _name $$;
create function pg_temp.make(_client uuid, variadic _names text[]) returns void language sql as $$
  insert into p select n, public.create_post(_client, 'instagram', 'en', jsonb_build_object('topic', n, 'caption_en', 'Hello'), null, null) from unnest(_names) n $$;
create function pg_temp.send(_name text, variadic _posts text[]) returns void language plpgsql as $$
declare _id uuid := public.create_approval_link((select id from contact), array(select pg_temp.post(x) from unnest(_posts) x),
  array(select (select p.edit_version from public.posts p where p.id = pg_temp.post(x)) from unnest(_posts) x));
begin
  insert into l values (_name, _id, public.approval_link_token(_id));
end $$;
create function pg_temp.item(_link text, _post text) returns uuid language sql security definer as
  $$ select i.id from public.approval_items i where i.link_id = (select id from l where name = _link) and i.post_id = (select id from p where name = _post) $$;
-- The client answers one post, as a visitor with no account.
create function pg_temp.answer(_link text, _post text, _decision text default 'approved') returns void language plpgsql as $$
begin
  perform tests.authenticate_anon();
  perform public.decide_approval(pg_temp.tok(_link), array[pg_temp.item(_link, _post)], _decision, case _decision when 'changes' then 'SECRET-NOTE' end);
  perform tests.clear_authentication();
end $$;
create function pg_temp.st(_name text) returns text language sql security definer as
  $$ select status from public.posts where id = (select id from p where name = _name) $$;
-- How many notifications of a link there are.
create function pg_temp.rows(_link text) returns int language sql security definer as
  $$ select count(*)::int from public.notifications where link_id = (select id from l where name = _link) $$;
-- What the worker is given now, one line for each email. The state of the files and the month are
-- there only when the files are not ready and when a post has a date.
create function pg_temp.claim() returns setof text language plpgsql as $$
begin
  perform tests.authenticate_service();
  return query select concat_ws('|', c.to_email, c.locale, c.kind, c.client_name, c.contact_name, c.approved, c.changes, c.unanswered, c.waiting, nullif(c.preview_status, 'ready'), c.month)
    from public.worker_claim_notification_emails(50) c order by 1;
  perform tests.clear_authentication();
end $$;
-- As if the wait before the email were over.
create function pg_temp.due() returns void language sql as
  $$ update public.notifications set email_after = now(), email_last_attempt_at = null where email_sent_at is null $$;
create function pg_temp.settle() returns void language sql as
  $$ update public.notifications set email_sent_at = now() where email_sent_at is null $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- Who can call what, and what a row must have --------------------------------------
select is_empty($$ select r from unnest(array['anon', 'authenticated', 'service_role']) r
  where has_function_privilege(r, 'private.notify_work(uuid, uuid, uuid, uuid, text, interval)', 'execute') $$, 'nobody calls notify_work directly');
select ok(has_function_privilege('service_role', 'public.worker_claim_notification_emails(int)', 'execute'), 'the worker claims emails');
select is_empty($$ select r from unnest(array['anon', 'authenticated']) r
  where has_function_privilege(r, 'public.worker_claim_notification_emails(int)', 'execute') $$, 'and nobody else does');
select ok(has_function_privilege('anon', 'public.decide_approval(text, uuid[], text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.submit_for_review(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.submit_for_review(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.worker_expire_approvals()', 'execute')
  and not has_function_privilege('authenticated', 'public.worker_expire_approvals()', 'execute'), 'the changed functions keep their callers');
select throws_ok($$ insert into notifications(user_id, agency_id, client_id, kind) select owner_a, agency_a, client_a, 'run_failed' from fx $$, '23514', null, 'a run event needs its run');
select throws_ok($$ insert into notifications(user_id, agency_id, client_id, kind) select owner_a, agency_a, client_a, 'approval_answered' from fx $$, '23514', null, 'an approval event needs its link');
select throws_ok($$ insert into notifications(user_id, agency_id, client_id, kind) select owner_a, agency_a, client_a, 'approval_expiring' from fx $$, '23514', null, 'so does an expiry');
select throws_ok($$ insert into notifications(user_id, agency_id, kind) select owner_a, agency_a, 'post_review_needed' from fx $$, '23514', null, 'a review needs its client');
select throws_ok($$ insert into notifications(user_id, agency_id, client_id, kind) select owner_a, agency_a, client_a, 'something' from fx $$, '23514', null, 'no other kinds');

-- Reviews ----------------------------------------------------------------------------
select tests.authenticate_as(strat) from fx;
insert into contact select save_client_contact(client_a, null, 'Mona', '', 'ar', null, null) from fx;
select pg_temp.make(client_a, 'r1', 'r2', 'r3', 'r4') from fx;
select pg_temp.make(client_a2, 'n1') from fx;
select submit_for_review(pg_temp.post('r1'));
select submit_for_review(pg_temp.post('r2'));
select submit_for_review(pg_temp.post('r3'));
select submit_for_review(pg_temp.post('n1'));
select tests.clear_authentication();
select results_eq($$ select u.email::text, c.name, count(*)::int from notifications n join auth.users u on u.id = n.user_id join clients c on c.id = n.client_id
    where n.agency_id = (select agency_a from fx) and n.kind = 'post_review_needed' group by 1, 2 order by 1, 2 $$,
  $$ values ('wn-admin@x.com', 'Nakhla', 1), ('wn-admin@x.com', 'Sahel Dental', 1), ('wn-owner@x.com', 'Nakhla', 1), ('wn-owner@x.com', 'Sahel Dental', 1) $$,
  'each manager gets one notification for each client; the submitter, other members and other agencies none');
select is_empty($$ select 1 from notifications where agency_id = (select agency_a from fx) and email_after <> now() + interval '10 minutes' $$, 'the email waits 10 minutes');
select is_empty($$ select pg_temp.claim() $$, 'and is not claimed before that');

update notifications set read_at = now(), email_after = now() + interval '3 minutes' where agency_id = (select agency_a from fx);
select tests.authenticate_as(owner_a) from fx;
select submit_for_review(pg_temp.post('r4'));
select tests.clear_authentication();
select results_eq($$ select u.email::text, n.read_at is null from notifications n join auth.users u on u.id = n.user_id
    where n.client_id = (select client_a from fx) order by 1 $$,
  $$ values ('wn-admin@x.com', true), ('wn-owner@x.com', false) $$, 'one more post makes it unread again, but not for the manager who submitted it');
select is_empty($$ select 1 from notifications where agency_id = (select agency_a from fx) and email_after <> now() + interval '3 minutes' $$, 'and does not put the email off');

-- The counts are those at the time of the email.
select tests.authenticate_as(admin_a) from fx;
select approve_internal(pg_temp.post('r1'), 1);
select return_to_draft(pg_temp.post('n1'));
select tests.clear_authentication();
select pg_temp.due();
select results_eq($$ select pg_temp.claim() $$,
  $$ values ('wn-admin@x.com|en|post_review_needed|Sahel Dental|0|0|0|3'), ('wn-owner@x.com|en|post_review_needed|Sahel Dental|0|0|0|3') $$,
  'one email for each manager with the posts that wait now, and none where nothing waits');
select is((select count(*)::int from notifications where client_id = (select client_a2 from fx) and email_sent_at is not null), 2, 'what had nothing left to say is handled');
select pg_temp.due();
select is((select count(*)::int from pg_temp.claim()), 2, 'so only the unsent ones are claimed again');
select pg_temp.settle();
select tests.authenticate_as(strat) from fx;
select submit_for_review(pg_temp.post('n1'));
select tests.clear_authentication();
select is((select count(*)::int from notifications where client_id = (select client_a2 from fx)), 4, 'a review asked for after that makes a new notification');
-- An admin who left hears nothing more.
delete from agency_members where user_id = (select admin_a from fx);
select pg_temp.due();
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-owner@x.com|en|post_review_needed|Nakhla|0|0|0|1') $$, 'a manager who left in the meantime gets no email');
select pg_temp.settle();

-- Twelve answers, one message --------------------------------------------------------
select tests.authenticate_as(strat) from fx;
select pg_temp.make(client_a, 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10', 't11', 't12') from fx;
select pg_temp.send('twelve', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10', 't11', 't12');
select tests.clear_authentication();
select is(pg_temp.rows('twelve'), 0, 'sending notifies nobody');
select pg_temp.answer('twelve', 't1');
select results_eq($$ select user_id, kind, client_id, run_id, email_after from notifications where link_id = pg_temp.link('twelve') $$,
  $$ select strat, 'approval_answered', client_a, null::uuid, now() + interval '10 minutes' from fx $$, 'the first answer tells the sender, with an email in 10 minutes');
select pg_temp.answer('twelve', 't' || n) from generate_series(2, 11) n;
select is(pg_temp.rows('twelve'), 1, 'eleven answers make one notification');
select is_empty($$ select pg_temp.claim() $$, 'whose email still waits');
select pg_temp.answer('twelve', 't12');
select is(pg_temp.rows('twelve'), 1, 'so do twelve');
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-strat@x.com|ar|approval_answered|Sahel Dental|Mona|12|0|0|0') $$,
  'and once every post is answered one email goes out at once, with all twelve');
select is_empty($$ select pg_temp.claim() $$, 'once');
select pg_temp.settle();

-- After the email ----------------------------------------------------------------------
select tests.authenticate_as(strat) from fx;
select pg_temp.make(client_a, 'a1', 'a2', 'a3', 'a4', 'a5') from fx;
select pg_temp.send('after', 'a1', 'a2', 'a3', 'a4', 'a5');
select tests.clear_authentication();
select pg_temp.answer('after', 'a1');
select pg_temp.due();
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-strat@x.com|ar|approval_answered|Sahel Dental|Mona|1|0|4|0') $$, 'the first answer is emailed');
-- Claimed but not yet marked: the email may already be on its way without this answer.
select pg_temp.answer('after', 'a2', 'changes');
select is(pg_temp.rows('after'), 2, 'an answer while the email is being sent makes a new notification');
select pg_temp.settle();
select pg_temp.answer('after', 'a3');
select is(pg_temp.rows('after'), 3, 'so does an answer after it was sent');
select pg_temp.due();
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-strat@x.com|ar|approval_answered|Sahel Dental|Mona|2|1|2|0') $$, 'with the counts of both kinds of answer');
select pg_temp.settle();
select pg_temp.answer('after', 'a4');
update notifications set created_at = now() - interval '1 hour' where link_id = pg_temp.link('after') and email_sent_at is null;
select pg_temp.answer('after', 'a5');
select is(pg_temp.rows('after'), 5, 'an hour later a new one is made even if no email went out');
select pg_temp.settle();

-- What the team records -----------------------------------------------------------------
select tests.authenticate_as(strat) from fx;
select pg_temp.make(client_a, 'c1', 'c2', 'c3') from fx;
select pg_temp.send('recorded', 'c1', 'c2');
select record_approval(pg_temp.post('c1'), (select id from contact), 2, 'SECRET-NOTE');
select record_approval(pg_temp.post('c3'), (select id from contact), 1, null);
select tests.clear_authentication();
select is((select count(*)::int from notifications where link_id = pg_temp.link('recorded') or (kind like 'approval%' and email_sent_at is null)), 0, 'a recorded approval notifies nobody');
select pg_temp.answer('recorded', 'c2');
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-strat@x.com|ar|approval_answered|Sahel Dental|Mona|1|0|0|0') $$, 'and is not counted as the client''s answer');
select pg_temp.settle();

-- Senders who are gone -----------------------------------------------------------------
select tests.authenticate_as(gone) from fx;
select pg_temp.make(client_a, 'g1', 'g2', 'g3', 'g4') from fx;
select pg_temp.send('gone', 'g1', 'g2', 'g3', 'g4');
select tests.clear_authentication();
select pg_temp.answer('gone', 'g1');
select is(pg_temp.rows('gone'), 1, 'while the sender has the client they are told');
delete from client_members where user_id = (select gone from fx) and client_id = (select client_a from fx);
select pg_temp.due();
select is_empty($$ select pg_temp.claim() $$, 'removed from the client before the email, they get none');
select tests.authenticate_as(gone) from fx;
select results_eq($$ select n.kind, c.name, a.contact_name, (select count(*)::int from approval_items i where i.link_id = n.link_id),
      (select count(*)::int from posts x where x.client_id = n.client_id)
    from notifications n left join clients c on c.id = n.client_id left join approval_links a on a.id = n.link_id $$,
  $$ values ('approval_answered', null::text, null::text, 0, 0) $$, 'and read no name and no count through their notification');
select tests.clear_authentication();
select pg_temp.settle();
select lives_ok($$ select pg_temp.answer('gone', 'g2') $$, 'the client can still answer');
select is(pg_temp.st('g2') || '|' || pg_temp.rows('gone'), 'approved|1', 'the answer stands and nobody is told');
delete from agency_members where user_id = (select gone from fx);
select lives_ok($$ select pg_temp.answer('gone', 'g3', 'changes') $$, 'also when the sender left the agency');
delete from auth.users where id = (select gone from fx);
select is((select created_by from approval_links where id = pg_temp.link('gone')), null, 'when the sender''s account is deleted');
select lives_ok($$ select pg_temp.answer('gone', 'g4') $$, 'the client can answer');
select is(pg_temp.st('g3') || '|' || pg_temp.st('g4') || '|' || pg_temp.rows('gone'), 'changes_requested|approved|0', 'and nobody is told');

-- Links about to expire ------------------------------------------------------------------
select tests.authenticate_as(strat) from fx;
select pg_temp.make(client_a, 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8') from fx;
select pg_temp.send('soon', 'e1', 'e2', 'e3');
select pg_temp.send('later', 'e4');
select pg_temp.send('answered', 'e5');
select pg_temp.send('withdrawn', 'e6');
select pg_temp.send('over', 'e7');
select pg_temp.send('nobody', 'e8');
select withdraw_approval_link(pg_temp.link('withdrawn'));
select tests.clear_authentication();
select pg_temp.answer('soon', 'e1');
select pg_temp.answer('answered', 'e5');
select pg_temp.settle();
update approval_links set expires_at = now() + interval '2 days' where id in (pg_temp.link('soon'), pg_temp.link('answered'), pg_temp.link('withdrawn'), pg_temp.link('nobody'));
update approval_links set expires_at = now() + interval '2 days 1 second' where id = pg_temp.link('later');
update approval_links set expires_at = now() where id = pg_temp.link('over');
update approval_links set preview_status = 'failed' where id = pg_temp.link('soon');
update approval_links set created_by = null where id = pg_temp.link('nobody');
select tests.authenticate_service();
select is(worker_expire_approvals(), 1, 'one call ends the link that is over, and counts only that');
select tests.clear_authentication();
select results_eq($$ select x.name, n.user_id = (select strat from fx), n.email_after <= now() from notifications n join l x on x.id = n.link_id where n.kind = 'approval_expiring' $$,
  $$ values ('soon', true, true) $$, 'and warns the sender of the live link that ends within 2 days with posts unanswered, whatever its files');
select results_eq($$ select x.name, a.expiring_notified_at is not null, a.expired_at is not null from approval_links a join l x on x.id = a.id
    where x.name in ('soon', 'later', 'answered', 'withdrawn', 'over', 'nobody') order by x.name $$,
  $$ values ('answered', false, false), ('later', false, false), ('nobody', true, false), ('over', false, true), ('soon', true, false), ('withdrawn', false, false) $$,
  'an answered, withdrawn, expired or later link is left alone, and one with no sender is not looked at for ever');
select tests.authenticate_service();
select is(worker_expire_approvals(), 0, 'nothing is over any more');
select tests.clear_authentication();
select is((select count(*)::int from notifications where kind = 'approval_expiring'), 1, 'the warning is made once');
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-strat@x.com|ar|approval_expiring|Sahel Dental|Mona|1|0|2|0|failed') $$, 'its email goes out at once with the posts unanswered');
update approval_links set preview_status = 'ready' where id = pg_temp.link('soon');
select pg_temp.answer('soon', 'e2');
select pg_temp.answer('soon', 'e3');
select results_eq($$ select kind, count(*)::int from notifications where link_id = pg_temp.link('soon') group by 1 order by 1 $$,
  $$ values ('approval_answered', 2), ('approval_expiring', 1) $$, 'answers after a warning are a notification of their own');
select pg_temp.due();
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-strat@x.com|ar|approval_answered|Sahel Dental|Mona|3|0|0|0') $$, 'and the warning is not sent again once all is answered');
select is((select email_sent_at is not null from notifications where kind = 'approval_expiring'), true, 'it is handled');
select pg_temp.settle();

update approval_links set expires_at = now() + interval '1 day' where id = pg_temp.link('later');
select tests.authenticate_service();
select is(worker_expire_approvals(), 0, 'the later link comes up');
select tests.clear_authentication();
update approval_links set expires_at = now() where id = pg_temp.link('later');
select is_empty($$ select pg_temp.claim() $$, 'a link that ended before the email gets no warning, even before it is swept');
select is((select count(*)::int from notifications where email_sent_at is null), 0, 'and is handled');
-- A sender who lost the client is not warned.
update approval_links set expires_at = now() + interval '1 day', expiring_notified_at = null, created_by = (select owner_b from fx) where id = pg_temp.link('later');
select tests.authenticate_service();
select is(worker_expire_approvals(), 0, 'a link whose sender cannot see the client');
select tests.clear_authentication();
select is((select count(*)::int from notifications where user_id = (select owner_b from fx)), 0, 'warns nobody');

-- One email after a pause ---------------------------------------------------------------------
select pg_temp.settle();
select tests.authenticate_as(strat) from fx;
select pg_temp.make(client_a, 'h1', 'h2', 'h3', 'h4', 'h5', 'o1', 'o2') from fx;
select pg_temp.send('pause', 'h1', 'h2', 'h3', 'h4', 'h5');
select pg_temp.send('other', 'o1', 'o2');
select tests.clear_authentication();
create function pg_temp.hours_pass() returns void language sql as
  $$ update public.notifications set created_at = created_at - interval '2 hours', email_after = email_after - interval '2 hours' where email_sent_at is null $$;
select pg_temp.answer('pause', 'h1');
select pg_temp.hours_pass();
select pg_temp.answer('pause', 'h2', 'changes');
select pg_temp.answer('other', 'o1');
select pg_temp.hours_pass();
select pg_temp.answer('pause', 'h3');
select pg_temp.hours_pass();
select is(pg_temp.rows('pause'), 3, 'with no email sent for hours, each hour of answers makes a notification');
select tests.authenticate_service();
create temp table batch as select link_id, approved, changes from worker_claim_notification_emails(1);
insert into batch select link_id, approved, changes from worker_claim_notification_emails(1);
insert into batch select link_id, approved, changes from worker_claim_notification_emails(1);
select tests.clear_authentication();
select results_eq($$ select x.name, b.approved, b.changes from batch b join l x on x.id = b.link_id order by 1 $$,
  $$ values ('other', 1, 0), ('pause', 2, 1) $$, 'one email goes out for each link, with everything, however small the batch');
select results_eq($$ select email_sent_at is null, email_attempts > 0 and email_sent_at is null from notifications where link_id = pg_temp.link('pause') order by created_at $$,
  $$ values (false, false), (false, false), (true, true) $$, 'the newest carries it and the older ones are handled');
update notifications set email_last_attempt_at = now() - interval '2 minutes' where email_sent_at is null;
select is((select count(*)::int from pg_temp.claim()), 2, 'if it is not sent, it is tried again alone');
update notifications set email_last_attempt_at = now() - interval '2 minutes' where email_sent_at is null;
select pg_temp.answer('pause', 'h4');
select results_eq($$ select x from pg_temp.claim() x where x like '%|3|1|1|0' $$, $$ values ('wn-strat@x.com|ar|approval_answered|Sahel Dental|Mona|3|1|1|0') $$, 'an older one that is due does not wait for a newer one');
select is((select count(*)::int from notifications where link_id = pg_temp.link('pause') and email_sent_at is null and email_attempts = 0), 1, 'which keeps its own email');
select pg_temp.settle();
-- Runs are each their own news.
insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, created_by)
  select ('00000000-0000-0000-0000-00000038ee0' || n)::uuid, agency_a, client_a, 'custom', 'en', 2, strat from fx, generate_series(1, 2) n;
insert into notifications(user_id, agency_id, client_id, run_id, kind, created_at)
  select strat, agency_a, client_a, ('00000000-0000-0000-0000-00000038ee0' || n)::uuid, 'run_failed', now() - n * interval '1 minute' from fx, generate_series(1, 2) n;
select is((select count(*)::int from pg_temp.claim()), 2, 'two failed runs are two emails');
select pg_temp.settle();

-- A manager who is one no longer -----------------------------------------------------------------
insert into agency_members(agency_id, user_id, role) select agency_a, admin_a, 'admin' from fx;
select tests.authenticate_as(strat) from fx;
select pg_temp.make(client_a, 'q1') from fx;
select submit_for_review(pg_temp.post('q1'));
select tests.clear_authentication();
update agency_members set role = 'strategist' where user_id = (select admin_a from fx);
insert into client_members(client_id, user_id, agency_id) select client_a, admin_a, agency_a from fx;
select is((select count(*)::int from notifications where user_id = (select admin_a from fx) and email_sent_at is null), 1, 'an admin was told of a review');
select pg_temp.due();
select results_eq($$ select split_part(x, '|', 1) from pg_temp.claim() x $$, $$ values ('wn-owner@x.com') $$, 'made a strategist before the email, they get none, though they still have the client');
select is((select count(*)::int from notifications where user_id = (select admin_a from fx) and email_sent_at is null), 0, 'and it is handled');
select pg_temp.settle();

-- The month a link opens on ------------------------------------------------------------------------
select tests.authenticate_as(strat) from fx;
select pg_temp.make(client_a2, 'd1', 'd2', 'd3') from fx;
select pg_temp.make(client_a, 'd4', 'd5', 'd6', 'd7', 'd8') from fx;
select schedule_post(pg_temp.post(n), d, null) from (values ('d1', '2027-05-10'::date), ('d2', '2027-03-31'), ('d3', '2027-01-01'),
  ('d4', '2027-06-02'), ('d5', '2027-08-01'), ('d6', '2027-04-01'), ('d7', '2027-02-28')) v(n, d);
select submit_for_review(pg_temp.post('d1'));
select submit_for_review(pg_temp.post('d2'));
select pg_temp.send('dated', 'd4', 'd5', 'd6', 'd7', 'd8');
select tests.clear_authentication();
select pg_temp.due();
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-owner@x.com|en|post_review_needed|Nakhla|0|0|0|3|2027-03') $$,
  'a review opens on the month of the earliest dated post that waits, not of a draft');
select pg_temp.settle();
select pg_temp.answer('dated', 'd8');
select pg_temp.due();
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-strat@x.com|ar|approval_answered|Sahel Dental|Mona|1|0|4|0') $$, 'no month when no answered post has a date');
select pg_temp.settle();
select pg_temp.answer('dated', 'd5');
select pg_temp.answer('dated', 'd4', 'changes');
select tests.authenticate_as(strat) from fx;
select record_approval(pg_temp.post('d6'), (select id from contact), 2, null);
select tests.clear_authentication();
update approval_links set expires_at = now() + interval '1 day', preview_status = 'running' where id = pg_temp.link('dated');
select tests.authenticate_service();
select worker_expire_approvals();
select tests.clear_authentication();
select pg_temp.due();
select results_eq($$ select pg_temp.claim() $$, $$ values ('wn-strat@x.com|ar|approval_answered|Sahel Dental|Mona|2|1|1|0|running|2027-06'),
  ('wn-strat@x.com|ar|approval_expiring|Sahel Dental|Mona|2|1|1|0|running|2027-02') $$,
  'answers open on the earliest post the client answered, a warning on the earliest without an answer');

-- Secrets ------------------------------------------------------------------------------------
select is_empty($$ select 1 from notifications n, l where strpos(n::text, l.token) > 0 or strpos(n::text, 'SECRET-NOTE') > 0 $$, 'no notification holds a token or a note');
select is_empty($$ select 1 from audit_events e, l where strpos(e::text, l.token) > 0 or strpos(e::text, 'SECRET-NOTE') > 0 $$, 'nor does an audit row');
select is((select pg_get_function_result('public.worker_claim_notification_emails(int)'::regprocedure)),
  'TABLE(id uuid, to_email text, locale text, kind text, run_id uuid, agency_id uuid, client_name text, type_name_en text, type_name_ar text, run_status text, '
  || 'client_id uuid, link_id uuid, contact_name text, approved integer, changes integer, unanswered integer, waiting integer, preview_status text, month text)', 'nor could an email');

-- Reading ---------------------------------------------------------------------------------------
select tests.authenticate_as(strat) from fx;
select isnt((select count(*)::int from notifications), 0, 'the sender reads their own');
select is((select count(*)::int from notifications where user_id <> (select strat from fx)), 0, 'and nobody else''s');
select throws_ok($$ update notifications set read_at = now() $$, '42501', null, 'nobody changes one directly');
select mark_notifications_read(null);
select is((select count(*)::int from notifications where read_at is null), 0, 'marking all covers the new kinds');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select is_empty($$ select 1 from notifications $$, 'a viewer of the client reads none');
select tests.clear_authentication();

select * from finish();
rollback;
