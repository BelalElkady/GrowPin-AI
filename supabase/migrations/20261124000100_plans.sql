-- M3c: plans, manual plan grants, entitlements, limits, usage refunds and plan-based concurrency.
-- Limits are before-insert triggers, so no code path can skip them. They apply only when a user
-- is signed in (auth.uid() is not null): migrations, fixtures and the worker are never limited.

create table public.plans (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name_en text not null check (char_length(name_en) between 1 and 80),
  name_ar text not null check (char_length(name_ar) between 1 and 80),
  runs_per_month int not null check (runs_per_month between 1 and 1000000),
  active_clients int not null check (active_clients between 1 and 1000000),
  seats int not null check (seats between 1 and 1000000),
  concurrent_runs int not null check (concurrent_runs between 1 and 100),
  trial_days int check (trial_days is null or trial_days between 1 and 365),
  active boolean not null default true,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.plans (key, name_en, name_ar, runs_per_month, active_clients, seats, concurrent_runs, trial_days, sort_order) values
  ('trial', 'Free trial', 'تجربة مجانية', 3, 5, 5, 1, 14, 1),
  ('starter', 'Starter', 'المبتدئ', 30, 5, 3, 1, null, 2),
  ('agency', 'Agency', 'الوكالة', 150, 25, 10, 2, null, 3),
  ('pilot', 'Pilot', 'تجريبي للشركاء', 1000, 100, 50, 2, null, 4);

create table public.agency_plan_grants (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  plan_key text not null references public.plans,
  granted_by uuid references auth.users on delete set null,
  reason text not null check (char_length(reason) between 1 and 500),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index agency_plan_grants_agency_idx on public.agency_plan_grants (agency_id, starts_at desc);

alter table public.plans enable row level security;
alter table public.agency_plan_grants enable row level security;
create policy plans_select on public.plans for select to authenticated using (true);
create policy agency_plan_grants_select on public.agency_plan_grants for select to authenticated using (public.is_platform_admin());
grant select on public.plans, public.agency_plan_grants to authenticated;

-- Agencies that exist now keep working: they are given the pilot plan.
insert into public.agency_plan_grants (agency_id, plan_key, reason)
select a.id, 'pilot', 'Existing agency before plans' from public.agencies a;

alter table public.runs add column counts_toward_usage boolean not null default true;
create index runs_agency_idx on public.runs (agency_id, created_at);

-- Usage ledger. Runs are deleted with their client (and the client with its agency), but the
-- agency's usage must not shrink when a client is deleted, so usage is counted here: one row per
-- run ever started, tied to the agency only.
create table private.run_usage (
  run_id uuid primary key,
  agency_id uuid not null references public.agencies on delete cascade,
  created_at timestamptz not null,
  counts boolean not null default true
);
create index run_usage_agency_idx on private.run_usage (agency_id, created_at);
revoke all on private.run_usage from public, anon, authenticated;
insert into private.run_usage (run_id, agency_id, created_at, counts)
select r.id, r.agency_id, r.created_at, r.counts_toward_usage from public.runs r;

create function private.record_run_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.run_usage (run_id, agency_id, created_at, counts)
  values (new.id, new.agency_id, new.created_at, new.counts_toward_usage);
  return new;
end $$;
create trigger runs_record_usage after insert on public.runs
  for each row execute function private.record_run_usage();

-- The effective plan and usage of an agency ---------------------------------------------------------
create function private.agency_entitlements(_agency uuid)
returns table (
  plan_key text, source text, runs_limit int, clients_limit int, seats_limit int, concurrent_limit int,
  period_start timestamptz, period_end timestamptz, trial_ends_at timestamptz,
  runs_used int, clients_used int, seats_used int
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  _a record; _g record; _p record; _t record;
  _start timestamptz; _end timestamptz; _src text; _trial_end timestamptz;
begin
  select a.id, a.created_at into _a from public.agencies a where a.id = _agency;
  if not found then return; end if;
  select * into _t from public.plans p where p.key = 'trial';
  _trial_end := _a.created_at + make_interval(days => coalesce(_t.trial_days, 14));
  select g.plan_key into _g from public.agency_plan_grants g
   where g.agency_id = _agency and g.revoked_at is null and g.starts_at <= now()
     and (g.ends_at is null or g.ends_at > now())
   order by g.starts_at desc, g.created_at desc
   limit 1;
  if found then
    select * into _p from public.plans p where p.key = _g.plan_key;
    _src := 'grant';
    _start := date_trunc('month', now(), 'UTC');
    _end := _start + interval '1 month';
  else
    _p := _t;
    _src := case when now() < _trial_end then 'trial' else 'none' end;
    _start := _a.created_at;
    _end := _trial_end;
  end if;
  return query select
    _p.key::text, _src,
    case when _src = 'none' then 0 else _p.runs_per_month end,
    _p.active_clients, _p.seats, _p.concurrent_runs,
    _start, _end, _trial_end,
    (select count(*)::int from private.run_usage u
      where u.agency_id = _agency and u.counts and u.created_at >= _start
        and (_src <> 'grant' or u.created_at < _end)),
    (select count(*)::int from public.clients c where c.agency_id = _agency),
    (select count(*)::int from public.agency_members m where m.agency_id = _agency)
      + (select count(*)::int from public.invitations i
          where i.agency_id = _agency and i.accepted_at is null and i.revoked_at is null and i.expires_at > now());
end $$;
revoke execute on function private.agency_entitlements(uuid) from public, anon, authenticated;

create function public.agency_entitlements(_agency uuid)
returns table (
  plan_key text, source text, runs_limit int, clients_limit int, seats_limit int, concurrent_limit int,
  period_start timestamptz, period_end timestamptz, trial_ends_at timestamptz,
  runs_used int, clients_used int, seats_used int
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_agency_member(_agency) then raise exception 'GP:not_allowed'; end if;
  return query select e.* from private.agency_entitlements(_agency) e;
end $$;
revoke execute on function public.agency_entitlements(uuid) from public, anon;
grant execute on function public.agency_entitlements(uuid) to authenticated;

-- The plan's concurrent runs: the grant in force, else the trial's. Cheap on purpose: the worker's
-- claim asks it for every candidate run.
create function private.agency_concurrency(_agency uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.concurrent_runs from public.agency_plan_grants g
       join public.plans p on p.key = g.plan_key
      where g.agency_id = _agency and g.revoked_at is null and g.starts_at <= now()
        and (g.ends_at is null or g.ends_at > now())
      order by g.starts_at desc, g.created_at desc limit 1),
    (select p.concurrent_runs from public.plans p where p.key = 'trial'),
    1)
$$;
revoke execute on function private.agency_concurrency(uuid) from public, anon, authenticated;

-- Limits -----------------------------------------------------------------------------------------
-- A per-agency advisory lock keeps two simultaneous inserts from both slipping under a limit.
create function private.enforce_run_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _e record;
begin
  if auth.uid() is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('limit:' || new.agency_id::text, 0));
  select * into _e from private.agency_entitlements(new.agency_id);
  if _e.source = 'none' then raise exception 'GP:trial_ended'; end if;
  if _e.runs_used >= _e.runs_limit then raise exception 'GP:limit_runs'; end if;
  return new;
end $$;
create trigger runs_limit before insert on public.runs
  for each row execute function private.enforce_run_limit();

create function private.enforce_client_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _e record;
begin
  if auth.uid() is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('limit:' || new.agency_id::text, 0));
  select * into _e from private.agency_entitlements(new.agency_id);
  if _e.clients_used >= _e.clients_limit then raise exception 'GP:limit_clients'; end if;
  return new;
end $$;
create trigger clients_limit before insert on public.clients
  for each row execute function private.enforce_client_limit();

create function private.enforce_seat_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _e record;
begin
  if auth.uid() is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('limit:' || new.agency_id::text, 0));
  select * into _e from private.agency_entitlements(new.agency_id);
  if _e.seats_used >= _e.seats_limit then raise exception 'GP:limit_seats'; end if;
  return new;
end $$;
create trigger invitations_limit before insert on public.invitations
  for each row execute function private.enforce_seat_limit();

-- Refund: a run that fails or is cancelled before any specialist completes does not count.
create function private.refund_unworked_run() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('failed', 'cancelled') and old.status is distinct from new.status and new.counts_toward_usage
     and not exists (select 1 from public.run_steps s where s.run_id = new.id and s.step_key like 'spec:%' and s.status = 'completed') then
    new.counts_toward_usage := false;
    update private.run_usage set counts = false where run_id = new.id;
  end if;
  return new;
end $$;
create trigger runs_refund before update of status on public.runs
  for each row execute function private.refund_unworked_run();

-- The worker leases at most the plan's concurrent runs per agency.
create or replace function public.worker_claim_run(_lease_seconds int) returns table (run_id uuid, lease_token uuid)
language plpgsql security definer set search_path = '' as $$
declare _id uuid; _token uuid := gen_random_uuid();
begin
  perform pg_advisory_xact_lock(727001);
  select r.id into _id from public.runs r
   where r.status in ('queued', 'running')
     and (r.lease_until is null or r.lease_until < now())
     and (r.not_before is null or r.not_before <= now())
     and (select count(*) from public.runs o
           where o.agency_id = r.agency_id and o.status in ('queued', 'running') and o.lease_until > now())
         < private.agency_concurrency(r.agency_id)
   order by r.created_at, r.id
   limit 1
   for update skip locked;
  if _id is null then return; end if;
  update public.runs
     set lease_until = now() + make_interval(secs => greatest(coalesce(_lease_seconds, 120), 10)), lease_token = _token
   where id = _id;
  return query select _id, _token;
end $$;
