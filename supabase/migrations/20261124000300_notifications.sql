-- M3c: in-app notifications for run events, plus the email queue the worker sends from.
-- A trigger on runs.status writes them, so every way a status can change is covered, atomically.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid references public.clients on delete cascade,
  run_id uuid not null references public.runs on delete cascade,
  kind text not null check (kind in ('run_waiting', 'run_completed', 'run_needs_revision', 'run_blocked', 'run_failed', 'run_cancelled')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  email_sent_at timestamptz,
  email_attempts int not null default 0,
  email_last_attempt_at timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_email_idx on public.notifications (created_at) where email_sent_at is null;

alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());
grant select on public.notifications to authenticated;

-- Whether a user can still see a client: owners and admins see every client of their agency;
-- strategists and viewers only the clients they are assigned to. (can_access_client reads
-- auth.uid(), which is not the run's creator inside a trigger, so the rule is spelled out here.)
create function private.user_can_see_client(_user uuid, _client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.clients c
      join public.agency_members m on m.agency_id = c.agency_id and m.user_id = _user
     where c.id = _client
       and (m.role in ('owner', 'admin')
            or exists (select 1 from public.client_members cm where cm.client_id = c.id and cm.user_id = _user))
  )
$$;
revoke execute on function private.user_can_see_client(uuid, uuid) from public, anon, authenticated;

create function private.notify_run_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _kind text;
begin
  if new.status is not distinct from old.status or new.created_by is null then return new; end if;
  -- Someone who lost access to the client must not learn its name or how its runs end.
  if not private.user_can_see_client(new.created_by, new.client_id) then return new; end if;
  _kind := case new.status::text
    when 'waiting_for_input' then 'run_waiting'
    when 'completed' then 'run_completed'
    when 'needs_revision' then 'run_needs_revision'
    when 'blocked' then 'run_blocked'
    when 'failed' then 'run_failed'
    when 'cancelled' then case when new.error_code = 'no_answer' then 'run_cancelled' end
  end;
  if _kind is null then return new; end if;
  insert into public.notifications (user_id, agency_id, client_id, run_id, kind)
  values (new.created_by, new.agency_id, new.client_id, new.id, _kind);
  return new;
end $$;
create trigger runs_notify after update of status on public.runs
  for each row execute function private.notify_run_event();

create function public.mark_notifications_read(_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  update public.notifications n set read_at = now()
   where n.user_id = auth.uid() and n.read_at is null and (_ids is null or n.id = any (_ids));
end $$;
revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- Email queue (service role only). A claim counts an attempt; attempts are one minute apart, at
-- most 3, and nothing older than 2 days is sent.
create function public.worker_claim_notification_emails(_limit int)
returns table (
  id uuid, to_email text, locale text, kind text, run_id uuid, agency_id uuid,
  client_name text, type_name_en text, type_name_ar text, run_status text
)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with picked as (
    select n.id from public.notifications n
     where n.email_sent_at is null and n.email_attempts < 3 and n.created_at > now() - interval '2 days'
       and private.user_can_see_client(n.user_id, n.client_id)
       and (n.email_last_attempt_at is null or n.email_last_attempt_at < now() - interval '1 minute')
     order by n.created_at
     limit greatest(least(coalesce(_limit, 5), 50), 1)
     for update skip locked
  ), upd as (
    update public.notifications n
       set email_attempts = n.email_attempts + 1, email_last_attempt_at = now()
      from picked p where n.id = p.id
    returning n.id, n.user_id, n.kind, n.run_id, n.agency_id, n.client_id
  )
  select u.id, au.email::text, coalesce(up.locale, 'en')::text, u.kind, u.run_id, u.agency_id,
         c.name::text, dt.name_en::text, dt.name_ar::text, r.status::text
    from upd u
    join auth.users au on au.id = u.user_id
    left join public.user_preferences up on up.user_id = u.user_id
    left join public.clients c on c.id = u.client_id
    left join public.runs r on r.id = u.run_id
    left join public.deliverable_types dt on dt.key = r.type_key
   where au.email is not null;
end $$;

create function public.worker_mark_notification_emailed(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set email_sent_at = now() where id = _id and email_sent_at is null;
end $$;

revoke execute on function
  public.worker_claim_notification_emails(int),
  public.worker_mark_notification_emailed(uuid)
from public, anon, authenticated;
grant execute on function
  public.worker_claim_notification_emails(int),
  public.worker_mark_notification_emailed(uuid)
to service_role;
