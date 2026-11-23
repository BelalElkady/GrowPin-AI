-- M4b: agency edits to a finished report. The agent's report stays on the run as version 1;
-- each save adds a new version (2, 3, ...) and earlier versions stay readable. Writes go only
-- through save_report_version, which checks the right to edit the client.

create table public.report_versions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs on delete cascade,
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  version int not null check (version >= 2),
  narrative text not null check (char_length(narrative) between 1 and 100000),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  edited_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (run_id, version)
);
create index report_versions_run_idx on public.report_versions (run_id, version desc);

alter table public.report_versions enable row level security;
create policy report_versions_select on public.report_versions for select to authenticated
  using (public.can_access_client(client_id));
grant select on public.report_versions to authenticated;

-- Saves an edited report as the next version. `_base` is the version the editor started from;
-- if someone saved in the meantime the call fails with GP:report_conflict instead of overwriting.
create function public.save_report_version(_run uuid, _base int, _narrative text, _data jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare _r record; _latest int; _next int;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.status, r.result into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _r.result is null or _r.status in ('draft', 'queued', 'running', 'waiting_for_input', 'failed', 'cancelled')
     or _base is null or _base < 1
     or _narrative is null or btrim(_narrative) = '' or char_length(_narrative) > 100000
     or _data is null or jsonb_typeof(_data) <> 'object' or pg_column_size(_data) > 600000 then
    raise exception 'GP:invalid_input';
  end if;
  select coalesce(max(version), 1) into _latest from public.report_versions where run_id = _run;
  if _base <> _latest then raise exception 'GP:report_conflict'; end if;
  _next := _latest + 1;
  insert into public.report_versions (run_id, agency_id, client_id, version, narrative, data, edited_by)
  values (_run, _r.agency_id, _r.client_id, _next, _narrative, _data, auth.uid());
  perform private.log_audit(_r.agency_id, 'report.edited', 'run', _run::text, jsonb_build_object('version', _next));
  return _next;
end $$;

revoke execute on function public.save_report_version(uuid, int, text, jsonb) from public, anon;
grant execute on function public.save_report_version(uuid, int, text, jsonb) to authenticated;
