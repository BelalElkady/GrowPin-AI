-- M7a: is the background worker alive? The worker writes a heartbeat every 30 seconds; the platform
-- admin sees how long ago it was and how much work is waiting (counts and ages only, README rule 7).

create table public.worker_heartbeats (
  name text primary key check (char_length(name) between 1 and 80),
  started_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
alter table public.worker_heartbeats enable row level security;

create function public.worker_heartbeat(_name text, _started_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.worker_heartbeats as h (name, started_at, seen_at)
  values (_name, coalesce(_started_at, now()), now())
  on conflict (name) do update set seen_at = now(), started_at = coalesce(excluded.started_at, h.started_at);
exception when check_violation then
  raise exception 'GP:invalid_input';
end $$;
revoke execute on function public.worker_heartbeat(text, timestamptz) from public, anon, authenticated;
grant execute on function public.worker_heartbeat(text, timestamptz) to service_role;

create function public.admin_worker_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _seen timestamptz; _started timestamptz;
begin
  perform private.require_platform_admin();
  select h.seen_at, h.started_at into _seen, _started from public.worker_heartbeats h order by h.seen_at desc limit 1;
  return jsonb_build_object(
    'last_seen', _seen,
    'seconds_since_seen', case when _seen is null then null else extract(epoch from now() - _seen)::int end,
    'started_at', _started,
    'queued_runs', (select count(*)::int from public.runs where status = 'queued'),
    'running_runs', (select count(*)::int from public.runs where status = 'running'),
    'oldest_queued_seconds', (select extract(epoch from now() - min(created_at))::int from public.runs where status = 'queued'),
    'pending_digests', (select count(*)::int from public.digests where status = 'pending'),
    'waiting_pdfs', (select count(*)::int from public.pdf_exports where status in ('queued', 'running'))
  );
end $$;
revoke execute on function public.admin_worker_status() from public, anon;
grant execute on function public.admin_worker_status() to authenticated;
