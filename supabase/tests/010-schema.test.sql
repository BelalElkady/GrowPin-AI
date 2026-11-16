begin;
select plan(21);

select has_table('public', t, t) from unnest(array['profiles','agencies','agency_members','user_preferences','invitations','clients','client_members','support_grants','platform_admins','audit_events']) t;
select is_empty($$ select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and not c.relrowsecurity $$, 'RLS enabled on every public table');

create temp table fx as select
  tests.create_user('new@x.com', true, 'Sara') as uid,
  tests.create_user('owner@x.com') as owner_id,
  tests.create_user('outsider@x.com') as outsider_id,
  gen_random_uuid() as agency_a, gen_random_uuid() as agency_b, gen_random_uuid() as client_id;

select results_eq($$ select full_name from profiles where id = (select uid from fx) $$, $$ values ('Sara'::text) $$, 'profile created from metadata');
select results_eq($$ select locale, theme from user_preferences where user_id = (select uid from fx) $$, $$ values ('en'::text,'dark'::text) $$, 'default preferences');

insert into agencies(id, name, created_by) select agency_a, 'A', owner_id from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_id from fx;
insert into clients(id, agency_id, name, created_by) select client_id, agency_a, 'C', owner_id from fx;

select throws_ok($$ update clients set agency_id = (select agency_b from fx) where id = (select client_id from fx) $$, 'GP:not_allowed', 'client cannot move agencies');
select throws_ok($$ insert into client_members(client_id,user_id,agency_id) select client_id, outsider_id, agency_a from fx $$, 'GP:invalid_input', 'non-member cannot be assigned');

-- UPDATE-path consistency and support_grants consistency
insert into agency_members(agency_id,user_id,role) select agency_a, uid, 'viewer' from fx;
insert into client_members(client_id,user_id,agency_id) select client_id, uid, agency_a from fx;
select throws_ok($$ update client_members set user_id = (select outsider_id from fx) where client_id = (select client_id from fx) $$, 'GP:invalid_input', 'client_members update to non-member rejected');
select throws_ok($$ insert into support_grants(client_id,agency_id,grantee_id,granted_by,expires_at) select client_id, agency_b, owner_id, owner_id, now() + interval '1 day' from fx $$, 'GP:invalid_input', 'support_grants agency mismatch rejected');

-- Privileges
select is_empty($$ select table_name, privilege_type from information_schema.role_table_grants where table_schema='public' and grantee='anon' $$, 'anon has no table privileges');
select results_eq($$ select table_name::text, privilege_type::text from information_schema.role_table_grants
  where table_schema='public' and grantee='authenticated' and not (privilege_type='SELECT'
    or (privilege_type='UPDATE' and table_name in ('clients','profiles','user_preferences'))
    or (privilege_type='DELETE' and table_name='clients')) $$, $$ select null::text, null::text where false $$, 'authenticated has only the intended privileges');
select is((select count(*)::int from information_schema.role_table_grants where table_schema='public' and grantee='authenticated' and privilege_type='SELECT'), 10, 'authenticated selects all 10 tables');
create table public.zz_default_priv_probe(id int);
select is_empty($$ select 1 from information_schema.role_table_grants where table_name='zz_default_priv_probe' and grantee in ('anon','authenticated') $$, 'new tables get no anon/authenticated privileges');

select * from finish();
rollback;
