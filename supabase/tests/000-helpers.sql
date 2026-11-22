create extension if not exists pgtap with schema extensions;
create schema if not exists tests;

create or replace function tests.create_user(_email text, _confirmed boolean default true, _full_name text default null)
returns uuid language plpgsql set search_path = '' as $$
declare _id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', _id, 'authenticated', 'authenticated', _email, '',
    case when _confirmed then now() else null end,
    '{"provider":"email","providers":["email"]}'::jsonb,
    case when _full_name is null then '{}'::jsonb else jsonb_build_object('full_name', _full_name) end,
    now(), now());
  return _id;
end $$;

create or replace function tests.authenticate_as(_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.set_config('role', 'authenticated', true);
  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.json_build_object('sub', _user, 'role', 'authenticated')::text, true);
end $$;

create or replace function tests.authenticate_anon() returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.set_config('role', 'anon', true);
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('role', 'anon')::text, true);
end $$;

create or replace function tests.clear_authentication() returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.set_config('role', 'postgres', true);
  perform pg_catalog.set_config('request.jwt.claims', '', true);
end $$;

-- The worker's role: bypasses RLS, but holds only the grants the migrations give it.
create or replace function tests.authenticate_service() returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.set_config('role', 'service_role', true);
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('role', 'service_role')::text, true);
end $$;

grant usage on schema tests to anon, authenticated, service_role;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select plan(1);
select pass('helpers installed');
select * from finish();
