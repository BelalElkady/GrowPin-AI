-- Core schema: tables, triggers, grants. Policies and RPCs arrive in later migrations.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (char_length(full_name) <= 120),
  created_at timestamptz not null default now()
);

create table public.agencies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  country text check (country ~ '^[A-Z]{2}$'),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.agency_members (
  agency_id uuid not null references public.agencies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'strategist', 'viewer')),
  joined_at timestamptz not null default now(),
  primary key (agency_id, user_id)
);
create index agency_members_user_id_idx on public.agency_members (user_id);

create table public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  locale text not null default 'en' check (locale in ('en', 'ar')),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  last_agency_id uuid references public.agencies (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete cascade,
  email text not null check (email = lower(btrim(email))),
  role text not null check (role in ('admin', 'strategist', 'viewer')),
  token uuid not null unique default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create unique index invitations_open_unique
  on public.invitations (agency_id, email)
  where accepted_at is null and revoked_at is null;

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  website text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index clients_agency_id_idx on public.clients (agency_id);

create table public.client_members (
  client_id uuid not null references public.clients (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  agency_id uuid not null references public.agencies (id),
  created_at timestamptz not null default now(),
  primary key (client_id, user_id)
);
create index client_members_user_id_idx on public.client_members (user_id);

create table public.support_grants (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  agency_id uuid not null references public.agencies (id),
  grantee_id uuid not null references auth.users (id),
  granted_by uuid not null references auth.users (id),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at <= created_at + interval '7 days')
);

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  agency_id uuid,
  actor_id uuid,
  action text not null,
  target_type text,
  target_id text,
  outcome text not null default 'allowed',
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- Triggers --------------------------------------------------------------

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name');
  insert into public.user_preferences (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end $$;

create trigger touch_updated_at before update on public.agencies
  for each row execute function public.touch_updated_at();
create trigger touch_updated_at before update on public.user_preferences
  for each row execute function public.touch_updated_at();
create trigger touch_updated_at before update on public.clients
  for each row execute function public.touch_updated_at();

create function public.prevent_agency_move() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.agency_id is distinct from old.agency_id then
    raise exception 'GP:not_allowed';
  end if;
  return new;
end $$;

create trigger prevent_agency_move before update on public.clients
  for each row execute function public.prevent_agency_move();
create trigger prevent_agency_move before update on public.client_members
  for each row execute function public.prevent_agency_move();
create trigger prevent_agency_move before update on public.support_grants
  for each row execute function public.prevent_agency_move();

create function public.client_members_consistency() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.clients c where c.id = new.client_id and c.agency_id = new.agency_id
  ) then
    raise exception 'GP:invalid_input';
  end if;
  if not exists (
    select 1 from public.agency_members m
    where m.agency_id = new.agency_id and m.user_id = new.user_id
  ) then
    raise exception 'GP:invalid_input';
  end if;
  return new;
end $$;

create trigger client_members_consistency before insert or update on public.client_members
  for each row execute function public.client_members_consistency();

create function public.support_grants_consistency() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.clients c where c.id = new.client_id and c.agency_id = new.agency_id
  ) then
    raise exception 'GP:invalid_input';
  end if;
  return new;
end $$;

create trigger support_grants_consistency before insert or update on public.support_grants
  for each row execute function public.support_grants_consistency();

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.client_members_consistency() from public, anon, authenticated;
revoke execute on function public.support_grants_consistency() from public, anon, authenticated;

-- RLS (deny-all until policies land) and grants --------------------------

alter table public.profiles enable row level security;
alter table public.agencies enable row level security;
alter table public.agency_members enable row level security;
alter table public.user_preferences enable row level security;
alter table public.invitations enable row level security;
alter table public.clients enable row level security;
alter table public.client_members enable row level security;
alter table public.support_grants enable row level security;
alter table public.platform_admins enable row level security;
alter table public.audit_events enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
grant update on public.clients, public.profiles, public.user_preferences to authenticated;
grant delete on public.clients to authenticated;
