begin;
select plan(102);

create temp table fx as select
  tests.create_user('ca-owner@x.com') as owner_a,
  tests.create_user('ca-strat@x.com') as strat_a,
  tests.create_user('ca-viewer@x.com') as viewer_a,
  tests.create_user('ca-ownerb@x.com') as owner_b,
  tests.create_user('ca-support@x.com') as support,
  '00000000-0000-0000-0000-000000028001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000028002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000028ca01'::uuid as c1,
  '00000000-0000-0000-0000-00000028ca02'::uuid as c2,
  '00000000-0000-0000-0000-00000028ca03'::uuid as c3,
  '00000000-0000-0000-0000-00000028ca04'::uuid as c4,
  '00000000-0000-0000-0000-00000028ca05'::uuid as c5,
  '00000000-0000-0000-0000-00000028ca06'::uuid as c6;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select c1, agency_a, 'Sahel Dental', owner_a from fx union all
  select c2, agency_a, 'Doomed', owner_a from fx union all
  select c3, agency_a, 'Refresh soon', owner_a from fx union all
  select c4, agency_a, 'Refresh later', owner_a from fx union all
  select c5, agency_a, 'Meta user gone', owner_a from fx union all
  select c6, agency_a, 'Meta user stays', owner_a from fx;
insert into client_members(client_id, user_id, agency_id)
  select c1, strat_a, agency_a from fx union all
  select c1, viewer_a, agency_a from fx;
-- A support person who may look at client 1 (read only).
insert into support_grants(client_id, agency_id, grantee_id, granted_by, expires_at)
  select c1, agency_a, support, owner_a, now() + interval '1 day' from fx;

create temp table res(k text primary key, v uuid);
grant all on res to authenticated, anon, service_role;

-- Connecting -----------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into res select 'ig1', connect_client_account((select c1 from fx), 'instagram', '1784', 'sahel_dental', 'Sahel Dental', 'meta-1', 'token-one', now() + interval '60 days');
select tests.clear_authentication();

select isnt((select v from res where k = 'ig1'), null::uuid, 'connecting returns the account id');
select is((select d.decrypted_secret from client_accounts a join vault.decrypted_secrets d on d.id = a.secret_id where a.id = (select v from res where k = 'ig1')),
          'token-one', 'the token sits in Vault under the row''s secret id');
select is((select count(*)::int from audit_events where action = 'account.connected' and agency_id = (select agency_a from fx) and metadata = '{"platform":"instagram","handle":"sahel_dental"}'::jsonb),
          1, 'connecting is audited with the platform and handle');
select is((select count(*)::int from audit_events where action = 'account.connected' and metadata::text like '%token-one%'), 0, 'the audit never holds the token');

-- Reading ----------------------------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select secret_id from client_accounts $$, '42501', null, 'the secret id is not readable');
select throws_ok($$ select * from client_accounts $$, '42501', null, 'nor is select *');
select throws_ok($$ select meta_user_id from client_accounts $$, '42501', null, 'nor the Meta user');
select is((select handle from client_accounts), 'sahel_dental', 'a client member reads the handle');
select is((select status from client_accounts), 'connected', 'and the status');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is((select count(*)::int from client_accounts), 0, 'another agency sees no accounts');
select tests.clear_authentication();
select tests.authenticate_as(support) from fx;
select is((select count(*)::int from client_accounts), 1, 'support can read the account it was granted');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select handle from client_accounts $$, '42501', null, 'a visitor reads nothing');
select throws_ok($$ select connect_client_account((select c1 from fx), 'instagram', '1', 'h', 'n', 'm', 't', null) $$, '42501', null, 'a visitor cannot connect');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ insert into client_accounts(agency_id, client_id, platform, external_id, handle, meta_user_id, secret_id) select agency_a, c1, 'facebook', '1', 'h', 'm', gen_random_uuid() from fx $$, '42501', null, 'there is no direct write');
select throws_ok($$ update client_accounts set handle = 'x' $$, '42501', null, 'nor a direct update');
select throws_ok($$ delete from client_accounts $$, '42501', null, 'nor a direct delete');
select tests.clear_authentication();

-- Who may connect ----------------------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '9', 'page', 'Page', 'meta-1', 'tok', null) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot connect');
select tests.clear_authentication();
select tests.authenticate_as(support) from fx;
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '9', 'page', 'Page', 'meta-1', 'tok', null) $$, 'P0001', 'GP:not_allowed', 'support cannot connect');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '9', 'page', 'Page', 'meta-1', 'tok', null) $$, 'P0001', 'GP:not_allowed', 'another agency cannot connect');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select connect_client_account((select c1 from fx), 'tiktok', '9', 'page', 'Page', 'meta-1', 'tok', null) $$, 'P0001', 'GP:invalid_input', 'only Instagram and Facebook');
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '9', 'page', 'Page', 'meta-1', '', null) $$, 'P0001', 'GP:invalid_input', 'an empty token');
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '9', 'page', 'Page', 'meta-1', null, null) $$, 'P0001', 'GP:invalid_input', 'a missing token');
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '9', 'page', 'Page', 'meta-1', repeat('t', 4097), null) $$, 'P0001', 'GP:invalid_input', 'a token over 4096 characters');
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '', 'page', 'Page', 'meta-1', 'tok', null) $$, 'P0001', 'GP:invalid_input', 'an empty account id');
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '9', ' ', 'Page', 'meta-1', 'tok', null) $$, 'P0001', 'GP:invalid_input', 'a blank handle');
select throws_ok($$ select connect_client_account((select c1 from fx), 'facebook', '9', 'page', 'Page', '', 'tok', null) $$, 'P0001', 'GP:invalid_input', 'an empty Meta user');
select throws_ok($$ select connect_client_account('00000000-0000-0000-0000-00000000dead', 'facebook', '9', 'page', 'Page', 'meta-1', 'tok', null) $$, 'P0001', 'GP:not_allowed', 'an unknown client');
select tests.clear_authentication();
select is((select count(*)::int from client_accounts where client_id = (select c1 from fx)), 1, 'nothing was stored by the refusals');

-- Connecting again replaces the account and its secret --------------------------------------
create temp table old_secret as select secret_id from client_accounts where id = (select v from res where k = 'ig1');
grant select on old_secret to authenticated, service_role;
select tests.authenticate_as(strat_a) from fx;
insert into res select 'ig1b', connect_client_account((select c1 from fx), 'instagram', '1785', 'sahel_new', null, 'meta-1', 'token-two', now() + interval '60 days');
select tests.clear_authentication();
select is((select count(*)::int from client_accounts where client_id = (select c1 from fx) and platform = 'instagram'), 1, 'connecting again leaves exactly one row');
select is((select handle from client_accounts where client_id = (select c1 from fx) and platform = 'instagram'), 'sahel_new', 'and it is the new one');
select is((select count(*)::int from vault.secrets where id = (select secret_id from old_secret)), 0, 'the old secret is gone');
select is((select d.decrypted_secret from client_accounts a join vault.decrypted_secrets d on d.id = a.secret_id where a.id = (select v from res where k = 'ig1b')), 'token-two', 'the new token is stored');

-- Disconnecting ---------------------------------------------------------------------------
create temp table ig_secret as select secret_id from client_accounts where id = (select v from res where k = 'ig1b');
grant select on ig_secret to authenticated, service_role;
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select disconnect_client_account((select v from res where k = 'ig1b')) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot disconnect');
select tests.clear_authentication();
select tests.authenticate_as(support) from fx;
select throws_ok($$ select disconnect_client_account((select v from res where k = 'ig1b')) $$, 'P0001', 'GP:not_allowed', 'support cannot disconnect');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select disconnect_client_account((select v from res where k = 'ig1b')) $$, 'P0001', 'GP:not_allowed', 'another agency cannot disconnect');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select disconnect_client_account('00000000-0000-0000-0000-00000000dead') $$, 'P0001', 'GP:not_found', 'an unknown account');
select lives_ok($$ select disconnect_client_account((select v from res where k = 'ig1b')) $$, 'the owner disconnects');
select tests.clear_authentication();
select is((select count(*)::int from client_accounts where client_id = (select c1 from fx)), 0, 'the row is gone');
select is((select count(*)::int from vault.secrets where id = (select secret_id from ig_secret)), 0, 'and so is its secret');
select is((select count(*)::int from audit_events where action = 'account.disconnected' and agency_id = (select agency_a from fx)), 1, 'disconnecting is audited');

-- Deleting a client removes its accounts and their secrets --------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into res select 'doomed', connect_client_account((select c2 from fx), 'facebook', '77', 'doomed_page', 'Doomed', 'meta-2', 'token-doomed', null);
select tests.clear_authentication();
create temp table doomed_secret as select secret_id from client_accounts where id = (select v from res where k = 'doomed');
select is((select count(*)::int from vault.secrets where id = (select secret_id from doomed_secret)), 1, 'the other account has a secret');
delete from clients where id = (select c2 from fx);
select is((select count(*)::int from client_accounts where id = (select v from res where k = 'doomed')), 0, 'deleting the client deletes its account');
select is((select count(*)::int from vault.secrets where id = (select secret_id from doomed_secret)), 0, 'and its secret');

-- Choosing a Facebook page ---------------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select stage_page_choice((select c1 from fx), 'meta-3', '[{"id":"p1","name":"One","token":"t1"},{"id":"p2","name":"Two","token":"t2"}]'::jsonb) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot stage a choice');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select stage_page_choice((select c1 from fx), 'meta-3', '[{"id":"p1","name":"One","token":"t1"}]'::jsonb) $$, 'P0001', 'GP:invalid_input', 'one page is not a choice');
select throws_ok($$ select stage_page_choice((select c1 from fx), 'meta-3', '[{"id":"p1","name":"One"},{"id":"p2","name":"Two","token":"t2"}]'::jsonb) $$, 'P0001', 'GP:invalid_input', 'every page needs a token');
select throws_ok($$ select stage_page_choice((select c1 from fx), 'meta-3', '{"id":"p1"}'::jsonb) $$, 'P0001', 'GP:invalid_input', 'pages are a list');
select throws_ok($$ select stage_page_choice((select c1 from fx), 'meta-3', (select jsonb_agg(jsonb_build_object('id', 'p' || g, 'name', 'N', 'token', 't')) from generate_series(1, 51) g)) $$, 'P0001', 'GP:invalid_input', 'more than 50 pages');
insert into res select 'choice', stage_page_choice((select c1 from fx), 'meta-3', '[{"id":"p1","name":"One","token":"t1"},{"id":"p2","name":"Two","token":"t2"}]'::jsonb);
select isnt((select v from res where k = 'choice'), null::uuid, 'staging two pages returns an id');
select is((select jsonb_array_length(pages) from page_choice((select v from res where k = 'choice'))), 2, 'the owner sees both pages');
select is((select client_id from page_choice((select v from res where k = 'choice'))), (select c1 from fx), 'and the client');
select is((select pages::text like '%token%' from page_choice((select v from res where k = 'choice'))), false, 'the pages carry no token');
select tests.clear_authentication();
select is((select count(*)::int from private.account_choices where pages::text like '%t1%' or pages::text like '%t2%'), 0, 'the tokens are not stored with the pages');
select tests.authenticate_as(owner_b) from fx;
select is((select count(*)::int from page_choice((select v from res where k = 'choice'))), 0, 'another user sees nothing');
select throws_ok($$ select choose_page((select v from res where k = 'choice'), 'p2') $$, 'P0001', 'GP:invalid_input', 'and cannot choose');
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
select is((select count(*)::int from page_choice((select v from res where k = 'choice'))), 0, 'a teammate sees nothing either: it is the signer''s own choice');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select choose_page((select v from res where k = 'choice'), 'nope') $$, 'P0001', 'GP:invalid_input', 'a page that was not offered');
insert into res select 'fb', choose_page((select v from res where k = 'choice'), 'p2');
select tests.clear_authentication();
select isnt((select v from res where k = 'fb'), null::uuid, 'choosing connects the page');
select is((select external_id || '/' || handle || '/' || platform from client_accounts where id = (select v from res where k = 'fb')), 'p2/Two/facebook', 'it is the second page');
select is((select token_expires_at from client_accounts where id = (select v from res where k = 'fb')), null::timestamptz, 'a page token does not expire');
select is((select d.decrypted_secret from client_accounts a join vault.decrypted_secrets d on d.id = a.secret_id where a.id = (select v from res where k = 'fb')), 't2', 'with the page''s own token');
select is((select count(*)::int from private.account_choices), 0, 'the choice is deleted');
select is((select count(*)::int from vault.secrets where name like 'account_choice:%'), 0, 'with its secret');

select tests.authenticate_as(owner_a) from fx;
insert into res select 'choice2', stage_page_choice((select c1 from fx), 'meta-3', '[{"id":"p1","name":"One","token":"t1"},{"id":"p2","name":"Two","token":"t2"}]'::jsonb);
select tests.clear_authentication();
update private.account_choices set expires_at = now() - interval '1 minute';
select tests.authenticate_as(owner_a) from fx;
select is((select count(*)::int from page_choice((select v from res where k = 'choice2'))), 0, 'an expired choice shows nothing');
select throws_ok($$ select choose_page((select v from res where k = 'choice2'), 'p1') $$, 'P0001', 'GP:invalid_input', 'and cannot be chosen from');
select tests.clear_authentication();

-- The worker's doors ---------------------------------------------------------------------------
select is((select count(*)::int from unnest(array[
    'worker_account_token(uuid,text)', 'worker_mark_account_expired(uuid)', 'worker_accounts_to_refresh()',
    'worker_update_account_token(uuid,text,timestamptz)', 'worker_claim_meta_deletions(int)', 'worker_finish_meta_deletion(uuid,text)'] ) f
   where has_function_privilege('authenticated', 'public.' || f, 'execute') or has_function_privilege('anon', 'public.' || f, 'execute')),
  0, 'no worker function is executable by signed-in users or visitors');
select is((select count(*)::int from unnest(array[
    'worker_account_token(uuid,text)', 'worker_mark_account_expired(uuid)', 'worker_accounts_to_refresh()',
    'worker_update_account_token(uuid,text,timestamptz)', 'worker_claim_meta_deletions(int)', 'worker_finish_meta_deletion(uuid,text)'] ) f
   where has_function_privilege('service_role', 'public.' || f, 'execute')),
  6, 'the service role may run all of them');
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select * from worker_account_token((select c1 from fx), 'facebook') $$, '42501', null, 'a user cannot read a token');
select tests.clear_authentication();

select tests.authenticate_service();
select is((select token from worker_account_token((select c1 from fx), 'facebook')), 't2', 'the worker reads the token');
select is((select external_id || '/' || handle || '/' || status from worker_account_token((select c1 from fx), 'facebook')), 'p2/Two/connected', 'with the account''s details');
select is((select count(*)::int from worker_account_token((select c1 from fx), 'instagram')), 0, 'nothing for a platform that is not connected');
select lives_ok($$ select worker_mark_account_expired((select v from res where k = 'fb')) $$, 'the worker marks an account expired');
select lives_ok($$ select worker_mark_account_expired((select v from res where k = 'fb')) $$, 'and again');
select is((select status from worker_account_token((select c1 from fx), 'facebook')), 'expired', 'it is expired');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action = 'account.expired' and agency_id = (select agency_a from fx)), 1, 'expiry is audited once');

select tests.authenticate_service();
select lives_ok($$ select worker_update_account_token((select v from res where k = 'fb'), 't2-new', now() + interval '60 days') $$, 'the worker stores a new token');
select is((select token from worker_account_token((select c1 from fx), 'facebook')), 't2-new', 'the decrypted value changed');
select is((select status from worker_account_token((select c1 from fx), 'facebook')), 'connected', 'and the account is connected again');
select tests.clear_authentication();
select is((select token_expires_at > now() + interval '59 days' from client_accounts where id = (select v from res where k = 'fb')), true, 'with the new expiry');

-- Refreshing Instagram tokens -----------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
insert into res select 'soon', connect_client_account((select c3 from fx), 'instagram', '3', 'soon', null, 'meta-4', 'soon-token', now() + interval '5 days');
insert into res select 'later', connect_client_account((select c4 from fx), 'instagram', '4', 'later', null, 'meta-4', 'later-token', now() + interval '30 days');
select tests.clear_authentication();
update client_accounts set token_refreshed_at = now() - interval '2 days';
select tests.authenticate_service();
select is((select count(*)::int from worker_accounts_to_refresh() where account_id = (select v from res where k = 'soon')), 1, 'an Instagram token expiring in 5 days, refreshed 2 days ago, is listed');
select is((select token from worker_accounts_to_refresh() where account_id = (select v from res where k = 'soon')), 'soon-token', 'with its token');
select is((select count(*)::int from worker_accounts_to_refresh() where account_id = (select v from res where k = 'later')), 0, 'one expiring in 30 days is not');
select is((select count(*)::int from worker_accounts_to_refresh() where account_id = (select v from res where k = 'fb')), 0, 'nor is a Facebook page');
select tests.clear_authentication();
update client_accounts set token_refreshed_at = now() - interval '1 hour' where id = (select v from res where k = 'soon');
select tests.authenticate_service();
select is((select count(*)::int from worker_accounts_to_refresh() where account_id = (select v from res where k = 'soon')), 0, 'one refreshed within a day is not');
select tests.clear_authentication();
update client_accounts set token_refreshed_at = now() - interval '2 days';
update client_accounts set status = 'expired' where id = (select v from res where k = 'soon');
select tests.authenticate_service();
select is((select count(*)::int from worker_accounts_to_refresh() where account_id = (select v from res where k = 'soon')), 0, 'nor is an expired account');
select tests.clear_authentication();

-- Meta's data deletion callback ---------------------------------------------------------------------
create temp table del(k text, code text);
grant all on del to anon, authenticated, service_role;
create temp table delid(k text, id uuid);
grant all on delid to anon, authenticated, service_role;
select tests.authenticate_anon();
insert into del select 'first', request_meta_deletion('x.y');
select is((select length(code) from del), 12, 'a deletion request returns a 12 character code');
select is(meta_deletion_status((select code from del where k = 'first')), 'pending', 'it is pending');
select is(meta_deletion_status('nope'), null::text, 'an unknown code has no status');
select throws_ok($$ select request_meta_deletion(repeat('x', 4097)) $$, 'P0001', 'GP:invalid_input', 'a request over 4096 characters');
select tests.clear_authentication();
insert into delid select d.k, m.id from del d join private.meta_deletions m on m.code = d.code;
select is((select signed_request from private.meta_deletions where code = (select code from del where k = 'first')), 'x.y', 'the request is kept for the worker');

select tests.authenticate_as(owner_a) from fx;
insert into res select 'del1', connect_client_account((select c5 from fx), 'instagram', '5', 'gone', null, 'meta-del', 'gone-token', now() + interval '60 days');
insert into res select 'keep1', connect_client_account((select c6 from fx), 'instagram', '6', 'stays', null, 'meta-keep', 'stays-token', now() + interval '60 days');
insert into res select 'choice3', stage_page_choice((select c1 from fx), 'meta-del', '[{"id":"p1","name":"One","token":"t1"},{"id":"p2","name":"Two","token":"t2"}]'::jsonb);
insert into res select 'choice4', stage_page_choice((select c6 from fx), 'meta-keep', '[{"id":"p1","name":"One","token":"t1"},{"id":"p2","name":"Two","token":"t2"}]'::jsonb);
select tests.clear_authentication();
create temp table gone_secrets as select secret_id from client_accounts where id = (select v from res where k = 'del1');
select is((select count(*)::int from private.account_choices where meta_user_id = 'meta-del'), 1, 'a choice waits for the Meta user');

select tests.authenticate_service();
select is((select count(*)::int from worker_claim_meta_deletions(10) where signed_request = 'x.y'), 1, 'the worker claims the pending request');
select tests.clear_authentication();
select is((select worker_finish_meta_deletion((select id from delid where k = 'first'), 'meta-del')), 1, 'finishing deletes that user''s accounts and reports the count');
select is((select count(*)::int from client_accounts where meta_user_id = 'meta-del'), 0, 'they are gone');
select is((select count(*)::int from vault.secrets where id = (select secret_id from gone_secrets)), 0, 'with their secrets');
select is((select count(*)::int from private.account_choices where meta_user_id = 'meta-del'), 0, 'and the user''s waiting choices');
select is((select count(*)::int from private.account_choices), 1, 'another Meta user''s choice stays');
select is((select count(*)::int from vault.secrets where name like 'account_choice:%'), 1, 'and so does its secret');
select is((select count(*)::int from client_accounts where id = (select v from res where k = 'keep1')), 1, 'another Meta user''s account stays');
select is(meta_deletion_status((select code from del where k = 'first')), 'done', 'the status is done');

select tests.authenticate_anon();
insert into del select 'second', request_meta_deletion('not.valid');
select tests.clear_authentication();
insert into delid select d.k, m.id from del d join private.meta_deletions m on m.code = d.code where d.k = 'second';
select tests.authenticate_service();
select is((select worker_finish_meta_deletion((select id from delid where k = 'second'), null)), 0, 'a request Meta could not verify deletes nothing');
select tests.clear_authentication();
select is((select count(*)::int from private.meta_deletions where status = 'invalid'), 1, 'and is marked invalid');

select * from finish();
rollback;
