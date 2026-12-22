-- Notifications about posts and approvals, next to the ones about runs: a post waits for a manager's
-- review, the client answered a link, a link is about to expire. Events of one client or one link
-- are grouped into one notification and one email. Neither holds a count: both read it when they are
-- shown or sent, so it is current.

alter table public.notifications
  alter column run_id drop not null,
  add column link_id uuid references public.approval_links on delete cascade,
  -- The email is not sent before this, so that what follows shortly goes into the same one.
  add column email_after timestamptz not null default now(),
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in (
    'run_waiting', 'run_completed', 'run_needs_revision', 'run_blocked', 'run_failed', 'run_cancelled',
    'post_review_needed', 'approval_answered', 'approval_expiring')),
  add constraint notifications_subject_check check (
    (run_id is not null) = starts_with(kind, 'run_')
    and (link_id is not null) = starts_with(kind, 'approval_')
    and (client_id is not null or starts_with(kind, 'run_')));
create index notifications_link_idx on public.notifications (link_id) where link_id is not null;

-- What a notification about posts says now. approved and changes are the client's own answers, not
-- what the team recorded; unanswered is 0 once the link ended. Without a link, waiting is the
-- client's posts in internal review.
create function private.work_counts(_client uuid, _link uuid)
returns table (approved int, changes int, unanswered int, waiting int)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where i.decision = 'approved' and i.decided_via = 'link')::int,
         count(*) filter (where i.decision = 'changes' and i.decided_via = 'link')::int,
         count(*) filter (where i.decision is null and i.closed_at is null and private.link_is_live(l))::int,
         case when _link is null then
           (select count(*)::int from public.posts p where p.client_id = _client and p.status = 'internal_review') else 0 end
    from public.approval_items i join public.approval_links l on l.id = i.link_id
   where i.link_id = _link
$$;

-- Tells one person, unless they cannot see the client (any more). A notification for the same thing
-- that is under an hour old and whose email was not tried yet is used again; once it was tried, the
-- email may be on its way without the news, so a new one is made.
--
-- Called last, after every other lock (the order is in 20261222000500_approvals.sql), and with
-- several people in the order of their ids. The account and the client are taken without waiting:
-- only their deletion, or a change of the client's internal review, holds them against this, and
-- then nobody is told. Waiting for a deletion that itself waits for the caller's rows would fail the
-- client's answer.
create function private.notify_work(_user uuid, _agency uuid, _client uuid, _link uuid, _kind text, _email_delay interval) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.user_can_see_client(_user, _client) then return; end if;
  perform 1 from auth.users u where u.id = _user for key share skip locked;
  if not found then return; end if;
  perform 1 from public.clients c where c.id = _client for key share skip locked;
  if not found then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':', 'notify_work', _user, _kind, coalesce(_link, _client)), 0));
  update public.notifications n
     set read_at = null, email_after = least(n.email_after, now() + _email_delay)
   where n.user_id = _user and n.kind = _kind and n.client_id = _client and n.link_id is not distinct from _link
     and n.email_sent_at is null and n.email_attempts = 0 and n.created_at > now() - interval '1 hour';
  if found then return; end if;
  insert into public.notifications (user_id, agency_id, client_id, link_id, kind, email_after)
  values (_user, _agency, _client, _link, _kind, now() + _email_delay);
end $$;

revoke execute on function private.work_counts(uuid, uuid), private.notify_work(uuid, uuid, uuid, uuid, text, interval)
from public, anon, authenticated;

-- Earlier functions, each as it was and with its notifications ---------------------
-- As in 20261222000200_posts.sql; tells the managers, except the one who submits it.
create or replace function public.submit_for_review(_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _manager uuid;
begin
  _p := private.lock_post(_post);
  if _p.status not in ('draft', 'changes_requested') then raise exception 'GP:post_locked'; end if;
  update public.posts set status = 'internal_review' where id = _post;
  perform private.log_audit(_p.agency_id, 'post.review_requested', 'post', _post::text);
  for _manager in
    select m.user_id from public.agency_members m
     where m.agency_id = _p.agency_id and m.role in ('owner', 'admin') and m.user_id <> auth.uid()
     order by m.user_id
  loop
    perform private.notify_work(_manager, _p.agency_id, _p.client_id, null, 'post_review_needed', interval '10 minutes');
  end loop;
end $$;

-- As in 20261222000500_approvals.sql; tells the person who sent the link.
create or replace function public.decide_approval(_token text, _items uuid[], _decision text, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _l public.approval_links; _found int; _answered int; _posts uuid[];
  _text text := case when private.has_visible_text(_note) then btrim(_note) end;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then raise exception 'GP:link_unavailable'; end if;
  select * into _l from public.approval_links l where l.token = _token for update;
  if not found or not private.link_is_live(_l) or _l.preview_status <> 'ready' then raise exception 'GP:link_unavailable'; end if;
  if _decision is null or _decision not in ('approved', 'changes')
     or coalesce(cardinality(_items), 0) = 0
     or (select count(distinct x) from unnest(_items) x) <> cardinality(_items)
     or char_length(_text) > 2000
     or (_decision = 'changes' and (_text is null or cardinality(_items) <> 1)) then
    raise exception 'GP:invalid_input';
  end if;
  perform 1 from public.approval_items i where i.link_id = _l.id and i.id = any (_items) order by i.id for update;
  select count(*), count(*) filter (where i.decision is not null), array_agg(i.post_id) into _found, _answered, _posts
    from public.approval_items i where i.link_id = _l.id and i.id = any (_items);
  if _found <> cardinality(_items) then raise exception 'GP:link_unavailable'; end if;
  if _answered > 0 then raise exception 'GP:already_answered'; end if;
  perform 1 from public.posts where id = any (_posts) order by id for update;
  update public.approval_items set decision = _decision, note = _text, decided_at = now(), decided_via = 'link' where id = any (_items);
  update public.posts
     set status = case _decision when 'approved' then 'approved' else 'changes_requested' end, edit_version = edit_version + 1
   where id = any (_posts);
  perform private.log_audit(_l.agency_id, 'approval.decided', 'approval_link', _l.id::text,
    jsonb_build_object('via', 'link', 'decision', _decision, 'contact', _l.contact_name, 'posts', to_jsonb(_posts)));
  -- At once when this was the last post to answer.
  perform private.notify_work(_l.created_by, _l.agency_id, _l.client_id, _l.id, 'approval_answered',
    case when (select w.unanswered from private.work_counts(_l.client_id, _l.id) w) = 0 then interval '0' else interval '10 minutes' end);
end $$;

-- As in 20261222000500_approvals.sql; also tells the senders of links that end within 2 days with
-- posts unanswered, once for each link. Still returns how many it ended.
create or replace function public.worker_expire_approvals() returns int
language plpgsql security definer set search_path = '' as $$
declare _links uuid[]; _l record;
begin
  select coalesce(array_agg(x.id), '{}') into _links from (
    select l.id from public.approval_links l
     where l.withdrawn_at is null and l.expired_at is null and l.expires_at <= now()
     order by l.id limit 200 for update skip locked) x;
  perform private.close_links(_links, 'expired', '{}');
  -- A link or client that is busy is left for the next call.
  for _l in
    select l.id, l.agency_id, l.client_id, l.created_by
      from public.approval_links l join public.clients c on c.id = l.client_id
     where l.withdrawn_at is null and l.expired_at is null and l.expiring_notified_at is null
       and l.expires_at > now() and l.expires_at <= now() + interval '2 days'
       and exists (select 1 from public.approval_items i where i.link_id = l.id and i.decision is null and i.closed_at is null)
     order by l.created_by, l.id limit 200
     for update of l skip locked for key share of c skip locked
  loop
    -- Answered before the lock was taken.
    continue when (select w.unanswered from private.work_counts(_l.client_id, _l.id) w) = 0;
    update public.approval_links set expiring_notified_at = now() where id = _l.id;
    perform private.notify_work(_l.created_by, _l.agency_id, _l.client_id, _l.id, 'approval_expiring', interval '0');
  end loop;
  return cardinality(_links);
end $$;

-- The email queue: as in 20261124000300_notifications.sql, and with what the emails about posts say.
-- One with nothing left to say is marked as sent.
drop function public.worker_claim_notification_emails(int);
create function public.worker_claim_notification_emails(_limit int)
returns table (
  id uuid, to_email text, locale text, kind text, run_id uuid, agency_id uuid,
  client_name text, type_name_en text, type_name_ar text, run_status text,
  client_id uuid, link_id uuid, contact_name text, approved int, changes int, unanswered int, waiting int
)
language plpgsql security definer set search_path = '' as $$
declare _ids uuid[];
begin
  select coalesce(array_agg(x.id), '{}') into _ids from (
    select n.id from public.notifications n
     where n.email_sent_at is null and n.email_attempts < 3 and n.created_at > now() - interval '2 days'
       and n.email_after <= now()
       and private.user_can_see_client(n.user_id, n.client_id)
       and (n.email_last_attempt_at is null or n.email_last_attempt_at < now() - interval '1 minute')
     order by n.created_at
     limit greatest(least(coalesce(_limit, 5), 50), 1)
     for update skip locked) x;
  -- A statement of its own, so that it counts every answer that joined a notification before it was
  -- picked; a later one makes a new notification. The rows are written once: a second update in the
  -- same transaction checks their references again, which waits for a link that an answer holds while
  -- that answer waits for the notification.
  return query
  with counted as materialized (
    select n.*, w.approved, w.changes, w.unanswered, w.waiting,
           case n.kind when 'post_review_needed' then w.waiting = 0
                       when 'approval_answered' then w.approved + w.changes = 0
                       when 'approval_expiring' then w.unanswered = 0
                       else false end as done
      from public.notifications n cross join lateral private.work_counts(n.client_id, n.link_id) w
     where n.id = any (_ids)
  ), written as (
    update public.notifications n
       set email_attempts = n.email_attempts + 1, email_last_attempt_at = now(), email_sent_at = case when d.done then now() end
      from counted d where n.id = d.id
  )
  select u.id, au.email::text, coalesce(up.locale, 'en')::text, u.kind, u.run_id, u.agency_id,
         c.name::text, dt.name_en::text, dt.name_ar::text, r.status::text,
         u.client_id, u.link_id, l.contact_name, u.approved, u.changes, u.unanswered, u.waiting
    from counted u
    join auth.users au on au.id = u.user_id
    left join public.user_preferences up on up.user_id = u.user_id
    left join public.clients c on c.id = u.client_id
    left join public.runs r on r.id = u.run_id
    left join public.deliverable_types dt on dt.key = r.type_key
    left join public.approval_links l on l.id = u.link_id
   where au.email is not null and not u.done;
end $$;
revoke execute on function public.worker_claim_notification_emails(int) from public, anon, authenticated;
grant execute on function public.worker_claim_notification_emails(int) to service_role;
