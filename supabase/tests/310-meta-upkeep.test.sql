begin;
select plan(28);

create temp table fx as select
  tests.create_user('mu-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-000000031001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000031ca01'::uuid as c1,
  '00000000-0000-0000-0000-00000031ca02'::uuid as c2;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select c1, agency_a, 'One', owner_a from fx union all
  select c2, agency_a, 'Two', owner_a from fx;

create temp table res(k text primary key, v uuid);
grant all on res to authenticated, anon, service_role;
create temp table del(k text, code text);
grant all on del to anon, authenticated, service_role;
create temp table delid(k text, id uuid);
grant all on delid to anon, authenticated, service_role;

-- Updating a token --------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into res select 'ig', connect_client_account((select c1 from fx), 'instagram', '1', 'one', null, 'meta-up', 'tok-1', now() + interval '5 days');
select tests.clear_authentication();

select tests.authenticate_service();
select throws_ok($$ select worker_update_account_token((select v from res where k = 'ig'), 'tok-2', null) $$,
  'P0001', 'GP:invalid_input', 'a refresh without an expiry is refused');
select tests.clear_authentication();
select is((select token_expires_at > now() + interval '4 days' and token_expires_at < now() + interval '6 days' from client_accounts where id = (select v from res where k = 'ig')),
  true, 'the expiry is untouched');
select is((select d.decrypted_secret from client_accounts a join vault.decrypted_secrets d on d.id = a.secret_id where a.id = (select v from res where k = 'ig')),
  'tok-1', 'and so is the token');

select tests.authenticate_service();
select lives_ok($$ select worker_update_account_token((select v from res where k = 'ig'), 'tok-2', now() + interval '60 days') $$,
  'a refresh with an expiry is stored');
select tests.clear_authentication();
select is((select d.decrypted_secret from client_accounts a join vault.decrypted_secrets d on d.id = a.secret_id where a.id = (select v from res where k = 'ig')),
  'tok-2', 'the new token is in Vault');
select is((select token_expires_at > now() + interval '59 days' from client_accounts where id = (select v from res where k = 'ig')), true, 'with the new expiry');

-- Finishing a deletion request --------------------------------------------------------------------
select tests.authenticate_anon();
insert into del select 'first', request_meta_deletion('a.b');
insert into del select 'second', request_meta_deletion('c.d');
select tests.clear_authentication();
insert into delid select d.k, m.id from del d join private.meta_deletions m on m.code = d.code;

select tests.authenticate_service();
select is((select worker_finish_meta_deletion((select id from delid where k = 'first'), 'meta-up')), 1, 'finishing a pending request deletes the user''s account and reports it');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action = 'account.disconnected' and agency_id = (select agency_a from fx)
            and target_id = (select c1::text from fx)), 1, 'a Meta deletion leaves an audit row for the account it removed');
select is((select metadata from audit_events where action = 'account.disconnected' and agency_id = (select agency_a from fx) and target_id = (select c1::text from fx)),
  '{"platform":"instagram","handle":"one","reason":"meta_deletion"}'::jsonb, 'saying which account and why');

-- The same Meta user connects again before the request is finished a second time.
select tests.authenticate_as(owner_a) from fx;
insert into res select 'ig2', connect_client_account((select c2 from fx), 'instagram', '2', 'two', null, 'meta-up', 'tok-3', now() + interval '60 days');
select tests.clear_authentication();

select tests.authenticate_service();
select is((select worker_finish_meta_deletion((select id from delid where k = 'first'), 'meta-up')), 0, 'finishing it again reports 0');
select tests.clear_authentication();
select is((select count(*)::int from client_accounts where id = (select v from res where k = 'ig2')), 1, 'and deletes nothing');
select is(meta_deletion_status((select code from del where k = 'first')), 'done', 'it stays done');
select is((select count(*)::int from audit_events where action = 'account.disconnected' and agency_id = (select agency_a from fx)), 1, 'finishing it again audits nothing more');

select tests.authenticate_service();
select is((select worker_finish_meta_deletion((select id from delid where k = 'second'), null)), 0, 'an unverifiable request is finished with 0');
select is((select worker_finish_meta_deletion((select id from delid where k = 'second'), 'meta-up')), 0, 'a request that is no longer pending reports 0 for a user');
select tests.clear_authentication();
select is((select count(*)::int from client_accounts where id = (select v from res where k = 'ig2')), 1, 'and deletes nothing');
select is(meta_deletion_status((select code from del where k = 'second')), 'invalid', 'it stays invalid');

select tests.authenticate_service();
select is((select worker_finish_meta_deletion('00000000-0000-0000-0000-000000000000', 'meta-up')), 0, 'an unknown request reports 0');
select tests.clear_authentication();
select is((select count(*)::int from client_accounts where id = (select v from res where k = 'ig2')), 1, 'and deletes nothing');

-- Choices nobody finished ---------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into res select 'live', stage_page_choice((select c2 from fx), 'meta-ch1', '[{"id":"p1","name":"One","token":"t1"},{"id":"p2","name":"Two","token":"t2"}]'::jsonb);
insert into res select 'old', stage_page_choice((select c1 from fx), 'meta-ch2', '[{"id":"p3","name":"Three","token":"t3"},{"id":"p4","name":"Four","token":"t4"}]'::jsonb);
select tests.clear_authentication();
update private.account_choices set expires_at = now() - interval '1 minute' where id = (select v from res where k = 'old');
select is((select count(*)::int from vault.secrets where name like 'account_choice:%'), 2, 'two choices wait, each with its Page tokens in Vault');

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select worker_clear_expired_choices() $$, '42501', null, 'a user cannot clear choices');
select tests.clear_authentication();
select tests.authenticate_service();
select is((select worker_clear_expired_choices()), 1, 'the worker clears the one that expired');
select is((select worker_clear_expired_choices()), 0, 'and has nothing more to clear');
select tests.clear_authentication();
select is((select array_agg(id) from private.account_choices), array[(select v from res where k = 'live')], 'the live choice stays');
select is((select count(*)::int from vault.secrets where name like 'account_choice:%'), 1, 'and only its secret: the expired one''s Page tokens are gone');
select is((select has_function_privilege('anon', 'public.worker_clear_expired_choices()', 'execute') or has_function_privilege('authenticated', 'public.worker_clear_expired_choices()', 'execute')), false, 'not executable by users or visitors');
select is((select has_function_privilege('service_role', 'public.worker_clear_expired_choices()', 'execute')), true, 'the service role may run it');

-- Grants stay as they were -------------------------------------------------------------------------
select is((select count(*)::int from unnest(array['worker_update_account_token(uuid,text,timestamptz)', 'worker_finish_meta_deletion(uuid,text)']) f
   where has_function_privilege('authenticated', 'public.' || f, 'execute') or has_function_privilege('anon', 'public.' || f, 'execute')),
  0, 'neither door is executable by users or visitors');

select * from finish();
rollback;
