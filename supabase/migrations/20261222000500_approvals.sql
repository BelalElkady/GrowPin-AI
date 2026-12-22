-- Client approvals. Sending copies each post into a version that never changes, and a decision
-- belongs to one version. The client opens a link with a hard-to-guess token: get_approval_page
-- reads and cannot write, decide_approval is the only public write. The worker copies a link's
-- files to a private bucket and signs them, so the website never needs the service key.
--
-- Lock order of the functions here: the client (key share, where a link or a version is made), the
-- contact, links by id, their items, posts by id, the agency. private.lock_client_work is the way
-- in for every change to a post or its approval. Cascading deletes do not follow all of it. Deleting
-- a client locks its row first and then the rest in the order of the foreign keys, so sending and
-- recording take the client first and simply wait. A function that adds a row for the client while
-- it holds a post or link (a comment, a file, a preview) can still collide with that deletion, and
-- deleting an account clears its references in no set order: Postgres then refuses one of the two,
-- which can be tried again.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('approval-previews', 'approval-previews', false, 52428800,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'application/pdf'])
on conflict do nothing;

create table public.post_revisions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  post_id uuid not null references public.posts on delete cascade,
  number int not null check (number >= 1),
  content jsonb not null,
  scheduled_on date,
  scheduled_time time,
  -- [{ id, kind, name, path, mime, size, url }], in order.
  files jsonb not null default '[]' check (jsonb_typeof(files) = 'array'),
  -- No foreign key: a version never changes, not even when its author's account is deleted.
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (post_id, number)
);
create index post_revisions_client_idx on public.post_revisions (client_id);

create function private.refuse_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'GP:not_allowed';
end $$;
create trigger refuse_update before update on public.post_revisions
  for each row execute function private.refuse_update();

create table public.approval_links (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  contact_id uuid references public.client_contacts on delete set null,
  -- As they were when the link was sent.
  contact_name text not null,
  language text not null check (language in ('ar', 'en')),
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  withdrawn_at timestamptz,
  -- Set when the expiry was acted on; expires_at alone already closes the page.
  expired_at timestamptz,
  preview_status text not null check (preview_status in ('queued', 'running', 'ready', 'failed')),
  attempts int not null default 0,
  -- Held by the worker that copies the files, and later by the one that deletes the copies. A queued
  -- link with no token and a time here is waiting to be retried: nobody takes it before then.
  lease_token uuid,
  lease_until timestamptz,
  previews_deleted_at timestamptz,
  expiring_notified_at timestamptz,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (withdrawn_at is null or expired_at is null)
);
create index approval_links_client_idx on public.approval_links (client_id, created_at desc);
create index approval_links_contact_idx on public.approval_links (contact_id);
create index approval_links_queue_idx on public.approval_links (created_at) where preview_status in ('queued', 'running');
create index approval_links_open_idx on public.approval_links (expires_at) where withdrawn_at is null and expired_at is null;

create table public.approval_items (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  -- Null for an approval recorded without a link.
  link_id uuid references public.approval_links on delete cascade,
  post_id uuid not null references public.posts on delete cascade,
  revision_id uuid not null unique references public.post_revisions on delete cascade,
  position int not null,
  decision text check (decision in ('approved', 'changes')),
  note text check (char_length(note) <= 2000),
  decided_at timestamptz,
  decided_via text check (decided_via in ('link', 'recorded')),
  recorded_by uuid references auth.users on delete set null,
  -- Set when the link ended before an answer.
  closed_at timestamptz,
  check ((decision is null) = (decided_at is null) and (decision is null) = (decided_via is null)),
  check (closed_at is null or decision is null)
);
create index approval_items_link_idx on public.approval_items (link_id, position);
create index approval_items_post_idx on public.approval_items (post_id);
create index approval_items_client_idx on public.approval_items (client_id);
-- A post waits for one answer at a time.
create unique index approval_items_open_idx on public.approval_items (post_id) where decision is null and closed_at is null;

create table public.approval_previews (
  link_id uuid not null references public.approval_links on delete cascade,
  file_id uuid not null,
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  path text not null,
  -- Path and query only: the page adds the address of Storage.
  signed_path text not null,
  primary key (link_id, file_id)
);
create index approval_previews_client_idx on public.approval_previews (client_id);

alter table public.post_revisions enable row level security;
alter table public.approval_links enable row level security;
alter table public.approval_items enable row level security;
alter table public.approval_previews enable row level security;
create policy post_revisions_select on public.post_revisions for select to authenticated
  using (public.can_access_client(client_id));
create policy approval_links_select on public.approval_links for select to authenticated
  using (public.can_access_client(client_id));
create policy approval_items_select on public.approval_items for select to authenticated
  using (public.can_access_client(client_id));
grant select on public.post_revisions, public.approval_items to authenticated;
-- Everything but the token (approval_link_token gives it to editors) and the worker's lease.
grant select (id, agency_id, client_id, contact_id, contact_name, language, expires_at, withdrawn_at, expired_at,
              preview_status, attempts, previews_deleted_at, expiring_notified_at, created_by, created_at)
  on public.approval_links to authenticated;

-- Only an approved post becomes posted, whatever code writes the row. A posted one may be touched
-- (a deleted account or run clears its reference).
create function private.posted_needs_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'posted' and (tg_op = 'INSERT' or old.status not in ('approved', 'posted')) then
    raise exception 'GP:not_approved';
  end if;
  return new;
end $$;
create trigger posted_needs_approval before insert or update on public.posts
  for each row execute function private.posted_needs_approval();

-- Helpers --------------------------------------------------------------------
-- False for text made only of spaces, controls and characters nobody sees (zero-width, direction
-- marks, fillers, variation selectors, tags).
create function private.has_visible_text(_text text) returns boolean
language sql immutable security definer set search_path = '' as $$
  select coalesce(_text ~ '[^[:space:][:cntrl:]\u0085\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB\U000E0000-\U000E0FFF]', false)
$$;

-- Whether a link still opens. The files may not be ready yet.
create function private.link_is_live(_l public.approval_links) returns boolean
language sql stable security definer set search_path = '' as $$
  select _l.withdrawn_at is null and _l.expired_at is null and _l.expires_at > now()
$$;

-- Ends links the caller has locked, as 'withdrawn' or 'expired': their unanswered items close and
-- those posts are ready to send again. The text did not change and there is no approval to lose, so
-- edit_version stays; raising it would refuse the very save that closed an expired link, every time.
-- Also locks _posts, in one pass with its own, so that posts are always locked in id order.
create function private.close_links(_links uuid[], _as text, _posts uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare _open uuid[]; _l record;
begin
  update public.approval_links
     set withdrawn_at = case when _as = 'withdrawn' then now() end,
         expired_at = case when _as = 'expired' then now() end
   where id = any (_links);
  with closed as (
    update public.approval_items set closed_at = now()
     where link_id = any (_links) and decision is null and closed_at is null
    returning post_id
  ) select coalesce(array_agg(post_id), '{}') into _open from closed;
  perform 1 from public.posts where id = any (_open || _posts) order by id for update;
  update public.posts set status = 'ready' where id = any (_open) and status = 'with_client';
  for _l in
    select l.id, l.agency_id, l.contact_name,
           (select count(*) from public.approval_items i where i.link_id = l.id and i.closed_at is not null) as unanswered
      from public.approval_links l where l.id = any (_links) order by l.id
  loop
    -- Nobody did an expiry: whoever's action noticed it is not named.
    insert into public.audit_events (agency_id, actor_id, action, target_type, target_id, metadata)
    values (_l.agency_id, case when _as = 'withdrawn' then auth.uid() end, 'approval.' || _as, 'approval_link', _l.id::text,
            jsonb_build_object('contact', _l.contact_name, 'unanswered', _l.unanswered));
  end loop;
end $$;

-- The way into every change to a client's posts: ends the client's expired links, so a stale
-- 'with_client' blocks nobody, and holds the live links these posts wait in and the posts. Returns
-- the live links it holds.
create function private.lock_client_work(_client uuid, _posts uuid[]) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare _links uuid[]; _expired uuid[];
begin
  select coalesce(array_agg(x.id), '{}') into _links from (
    select l.id from public.approval_links l
     where l.client_id = _client and l.withdrawn_at is null and l.expired_at is null
       and (l.expires_at <= now()
            or exists (select 1 from public.approval_items i
                        where i.link_id = l.id and i.post_id = any (_posts) and i.decision is null and i.closed_at is null))
     order by l.id for update of l) x;
  select coalesce(array_agg(l.id), '{}') into _expired from public.approval_links l
   where l.id = any (_links) and l.expires_at <= now();
  perform 1 from public.approval_items i
   where i.link_id = any (_links) and i.decision is null and i.closed_at is null order by i.id for update;
  perform private.close_links(_expired, 'expired', _posts);
  return array(select unnest(_links) except select unnest(_expired));
end $$;

-- As in 20261222000200_posts.sql, but through lock_client_work.
create or replace function private.lock_post(_id uuid) returns public.posts
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _client uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select p.client_id into _client from public.posts p where p.id = _id;
  if not found or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  perform private.lock_client_work(_client, array[_id]);
  select * into _p from public.posts p where p.id = _id for update;
  if not found then raise exception 'GP:not_allowed'; end if;
  return _p;
end $$;

-- Copies a post the caller has locked into its next version and puts it in its new status. A page
-- opened before this holds an older edit_version, so its save is refused.
create function private.new_revision(_post uuid, _status text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _id uuid;
begin
  update public.posts set status = _status, revision = revision + 1, edit_version = edit_version + 1
   where id = _post returning * into _p;
  insert into public.post_revisions (agency_id, client_id, post_id, number, content, scheduled_on, scheduled_time, files, created_by)
  values (_p.agency_id, _p.client_id, _post, _p.revision, _p.content, _p.scheduled_on, _p.scheduled_time,
    (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'path', f.storage_path,
              'mime', f.mime, 'size', f.size_bytes, 'url', f.url) order by f.position, f.id), '[]'::jsonb)
       from public.work_files f where f.post_id = _post and f.removed_at is null),
    auth.uid())
  returning id into _id;
  return _id;
end $$;

-- Refuses a locked post that may not go to the client: one already there, approved or posted, and
-- one the client's internal review has not passed.
create function private.check_sendable(_p public.posts) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if _p.status in ('with_client', 'approved', 'posted') then raise exception 'GP:post_locked'; end if;
  if _p.status <> 'ready' and (select c.internal_review from public.clients c where c.id = _p.client_id) then
    raise exception 'GP:review_required';
  end if;
  if _p.status = 'internal_review' then raise exception 'GP:post_locked'; end if;
end $$;

-- The stored files of a link's versions; outside links are not copied.
create function private.link_files(_link uuid) returns table (file_id uuid, path text)
language sql stable security definer set search_path = '' as $$
  select (f.value ->> 'id')::uuid, f.value ->> 'path'
    from public.approval_items i
    join public.post_revisions r on r.id = i.revision_id,
         jsonb_array_elements(r.files) with ordinality f(value, place)
   where i.link_id = _link and f.value ->> 'kind' = 'file'
   order by i.position, f.place
$$;

revoke execute on function
  private.refuse_update(), private.posted_needs_approval(), private.has_visible_text(text),
  private.link_is_live(public.approval_links), private.close_links(uuid[], text, uuid[]),
  private.lock_client_work(uuid, uuid[]), private.new_revision(uuid, text),
  private.check_sendable(public.posts), private.link_files(uuid)
from public, anon, authenticated;

-- Sending ----------------------------------------------------------------------
-- _bases holds the edit of each post on the sender's screen, in the order of _posts, so a text
-- changed since then never reaches the client unseen. It also makes the app's check of the
-- channel's limits count: what it read before this call can only be that edit or a later one, and a
-- later one is refused here.
create function public.create_approval_link(_contact uuid, _posts uuid[], _bases int[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _client uuid; _k public.client_contacts; _p public.posts; _link uuid; _rows int; _place int := 0; _post uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select k.client_id into _client from public.client_contacts k where k.id = _contact;
  if not found or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  perform 1 from public.clients c where c.id = _client for key share;
  select * into _k from public.client_contacts k where k.id = _contact for key share;
  -- Deleted in the meantime, alone or with its client.
  if not found then raise exception 'GP:not_allowed'; end if;
  if coalesce(cardinality(_posts), 0) not between 1 and 60
     or cardinality(_bases) is distinct from cardinality(_posts)
     or (select count(distinct x) from unnest(_posts) x) <> cardinality(_posts) then
    raise exception 'GP:invalid_input';
  end if;
  if not exists (select 1 from public.brand_kits b where b.agency_id = _k.agency_id) then raise exception 'GP:brand_kit_missing'; end if;
  -- Checked before the lock, which takes any post it is given; a post never changes client.
  select count(*) into _rows from public.posts p where p.id = any (_posts) and p.client_id = _k.client_id;
  if _rows <> cardinality(_posts) then raise exception 'GP:invalid_input'; end if;
  perform private.lock_client_work(_k.client_id, _posts);
  _rows := 0;
  for _p in select * from public.posts p where p.id = any (_posts) order by p.id loop
    if _p.edit_version is distinct from _bases[array_position(_posts, _p.id)] then raise exception 'GP:post_conflict'; end if;
    perform private.check_sendable(_p);
    _rows := _rows + 1;
  end loop;
  -- One was deleted in the meantime.
  if _rows <> cardinality(_posts) then raise exception 'GP:invalid_input'; end if;

  insert into public.approval_links (agency_id, client_id, contact_id, contact_name, language, token, expires_at, preview_status, created_by)
  values (_k.agency_id, _k.client_id, _k.id, _k.name, _k.language,
          replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), now() + interval '14 days', 'queued', auth.uid())
  returning id into _link;
  foreach _post in array _posts loop
    _place := _place + 1;
    insert into public.approval_items (agency_id, client_id, link_id, post_id, revision_id, position)
    values (_k.agency_id, _k.client_id, _link, _post, private.new_revision(_post, 'with_client'), _place);
  end loop;
  if not exists (select 1 from private.link_files(_link)) then
    update public.approval_links set preview_status = 'ready' where id = _link;
  end if;
  perform private.log_audit(_k.agency_id, 'approval.sent', 'approval_link', _link::text,
    jsonb_build_object('contact', _k.name, 'posts', to_jsonb(_posts)));
  return _link;
end $$;

-- The token is a secret: people who may edit the client get it, to copy or send the link.
create function public.approval_link_token(_link uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare _l public.approval_links;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select * into _l from public.approval_links l where l.id = _link;
  if not found or not public.can_edit_client(_l.client_id) then raise exception 'GP:not_allowed'; end if;
  return _l.token;
end $$;

-- A link that already ended stays as it is; one past its date is recorded as expired.
create function public.withdraw_approval_link(_link uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _l public.approval_links;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select * into _l from public.approval_links l where l.id = _link;
  if not found or not public.can_edit_client(_l.client_id) then raise exception 'GP:not_allowed'; end if;
  select * into _l from public.approval_links l where l.id = _link and l.withdrawn_at is null and l.expired_at is null for update;
  if not found then return; end if;
  perform private.close_links(array[_link], case when _l.expires_at <= now() then 'expired' else 'withdrawn' end, '{}');
end $$;

create function public.retry_approval_previews(_link uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _l public.approval_links;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select * into _l from public.approval_links l where l.id = _link for update;
  if not found or not public.can_edit_client(_l.client_id) then raise exception 'GP:not_allowed'; end if;
  if not private.link_is_live(_l) then raise exception 'GP:link_unavailable'; end if;
  if _l.preview_status <> 'failed' then raise exception 'GP:invalid_input'; end if;
  update public.approval_links set preview_status = 'queued', attempts = 0, lease_token = null, lease_until = null where id = _link;
end $$;

-- An approval the client gave some other way, kept under the name of the person who records it. A
-- post waiting in a live link gets its answer there; any other gets a version of its own. _base is
-- the edit on the person's screen, so a text changed since then is not approved unseen.
create function public.record_approval(_post uuid, _contact uuid, _base int, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _p public.posts; _k public.client_contacts; _i public.approval_items; _client uuid; _held uuid[];
  _text text := case when private.has_visible_text(_note) then btrim(_note) end;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select p.client_id into _client from public.posts p where p.id = _post;
  if not found or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  perform 1 from public.clients c where c.id = _client for key share;
  if not found then raise exception 'GP:not_allowed'; end if;
  select * into _k from public.client_contacts k where k.id = _contact and k.client_id = _client for key share;
  if not found or char_length(_text) > 2000 then raise exception 'GP:invalid_input'; end if;
  _held := private.lock_client_work(_client, array[_post]);
  select * into _p from public.posts p where p.id = _post for update;
  if not found then raise exception 'GP:not_allowed'; end if;
  if _base is distinct from _p.edit_version then raise exception 'GP:post_conflict'; end if;

  if _p.status = 'with_client' then
    select * into _i from public.approval_items i where i.post_id = _post and i.decision is null and i.closed_at is null;
    -- Sent by someone else a moment ago, in a link this call does not hold.
    if not found or not (_i.link_id = any (_held)) then raise exception 'GP:post_conflict'; end if;
    update public.approval_items
       set decision = 'approved', note = _text, decided_at = now(), decided_via = 'recorded', recorded_by = auth.uid()
     where id = _i.id;
    update public.posts set status = 'approved', edit_version = edit_version + 1 where id = _post;
  else
    perform private.check_sendable(_p);
    insert into public.approval_items (agency_id, client_id, post_id, revision_id, position, decision, note, decided_at, decided_via, recorded_by)
    values (_p.agency_id, _p.client_id, _post, private.new_revision(_post, 'approved'), 1, 'approved', _text, now(), 'recorded', auth.uid());
  end if;
  perform private.log_audit(_p.agency_id, 'approval.recorded', 'post', _post::text,
    jsonb_build_object('via', 'recorded', 'decision', 'approved', 'contact', _k.name, 'link', _i.link_id));
end $$;

-- The client's page --------------------------------------------------------------
-- Null for an unknown, withdrawn or expired link, so a visitor cannot tell them apart. Stable, so
-- that opening it, or a chat app previewing it, cannot record anything. The parts left out of the
-- text are INTERNAL_FIELDS in src/lib/posts/content.ts. A note is shown only when the client wrote
-- it: the note on a recorded approval is the team's. `team` is true for a signed-in member of the
-- agency, or support with a grant, whose answer decide_approval refuses; anyone else gets false.
create function public.get_approval_page(_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _l public.approval_links; _k public.brand_kits; _items jsonb := '[]'::jsonb;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into _l from public.approval_links l where l.token = _token;
  if not found or not private.link_is_live(_l) then return null; end if;
  select * into _k from public.brand_kits k where k.agency_id = _l.agency_id;
  if not found then return null; end if;
  if _l.preview_status = 'ready' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id,
        'channel', p.channel,
        'language', p.language,
        'content', r.content - array['category', 'pillar', 'visual_direction', 'aspect_ratio', 'image_prompt'],
        'scheduled_on', r.scheduled_on,
        'scheduled_time', r.scheduled_time,
        'files', (
          select coalesce(jsonb_agg(jsonb_build_object(
              'id', f.value ->> 'id', 'kind', f.value ->> 'kind', 'name', f.value ->> 'name', 'mime', f.value ->> 'mime',
              'url', case f.value ->> 'kind' when 'link' then f.value ->> 'url' else v.signed_path end) order by f.place), '[]'::jsonb)
            from jsonb_array_elements(r.files) with ordinality f(value, place)
            left join public.approval_previews v on v.link_id = _l.id and v.file_id = (f.value ->> 'id')::uuid),
        'decision', i.decision,
        'note', case when i.decided_via = 'link' then i.note end) order by i.position), '[]'::jsonb)
      into _items
      from public.approval_items i
      join public.post_revisions r on r.id = i.revision_id
      join public.posts p on p.id = i.post_id
     where i.link_id = _l.id;
  end if;
  return jsonb_build_object(
    'brand', jsonb_build_object('display_name', _k.display_name, 'primary_color', _k.primary_color, 'accent_color', _k.accent_color,
      'contact_line', _k.contact_line, 'footer_text', _k.footer_text, 'logo_light', _k.logo_light),
    'client_name', (select c.name from public.clients c where c.id = _l.client_id),
    'contact_name', _l.contact_name,
    'language', _l.language,
    'time_zone', coalesce((select a.time_zone from public.agencies a where a.id = _l.agency_id), 'UTC'),
    'preparing', _l.preview_status <> 'ready',
    'team', public.is_agency_member(_l.agency_id) or public.can_access_client(_l.client_id),
    'items', _items
  );
end $$;

-- All or nothing: one item that is not the link's, or already answered, refuses the rest.
create function public.decide_approval(_token text, _items uuid[], _decision text, _note text) returns void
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
end $$;

revoke execute on function
  public.create_approval_link(uuid, uuid[], int[]), public.approval_link_token(uuid), public.withdraw_approval_link(uuid),
  public.retry_approval_previews(uuid), public.record_approval(uuid, uuid, int, text),
  public.get_approval_page(text), public.decide_approval(text, uuid[], text, text)
from public, anon;
grant execute on function
  public.create_approval_link(uuid, uuid[], int[]), public.approval_link_token(uuid), public.withdraw_approval_link(uuid),
  public.retry_approval_previews(uuid), public.record_approval(uuid, uuid, int, text)
to authenticated;
grant execute on function public.get_approval_page(text), public.decide_approval(text, uuid[], text, text) to anon, authenticated;

-- The worker ----------------------------------------------------------------------
-- Takes the next link whose files are to be copied (or one whose worker died), up to 3 attempts. A
-- link waiting to be retried is left until its time.
create function public.worker_claim_previews(_lease_seconds int)
returns table (link_id uuid, lease_token uuid, attempt int, expires_at timestamptz, files jsonb)
language plpgsql security definer set search_path = '' as $$
declare _l public.approval_links; _t uuid := gen_random_uuid();
begin
  update public.approval_links l set preview_status = 'failed', lease_token = null, lease_until = null
   where l.id in (select x.id from public.approval_links x
                   where x.preview_status = 'running' and x.attempts >= 3 and x.lease_until < now()
                   for update skip locked);
  select * into _l from public.approval_links l
   where ((l.preview_status = 'queued' and (l.lease_until is null or l.lease_until <= now()))
          or (l.preview_status = 'running' and l.lease_until < now())) and l.attempts < 3
     and l.withdrawn_at is null and l.expired_at is null and l.expires_at > now()
   order by l.created_at, l.id limit 1 for update skip locked;
  if not found then return; end if;
  update public.approval_links l
     set preview_status = 'running', attempts = l.attempts + 1, lease_token = _t,
         lease_until = now() + make_interval(secs => greatest(coalesce(_lease_seconds, 300), 30))
   where l.id = _l.id;
  return query select _l.id, _t, _l.attempts + 1, _l.expires_at,
    (select coalesce(jsonb_agg(jsonb_build_object('id', f.file_id, 'path', f.path)), '[]'::jsonb) from private.link_files(_l.id) f);
end $$;

create function public.worker_renew_previews(_link uuid, _token uuid, _lease_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.approval_links l
     set lease_until = now() + make_interval(secs => greatest(coalesce(_lease_seconds, 300), 30))
   where l.id = _link and l.lease_token = _token and l.preview_status = 'running'
     and l.withdrawn_at is null and l.expired_at is null and l.expires_at > now();
  return found;
end $$;

-- _files is [{ file_id, path, signed_path }], one for every stored file of the link. False when the
-- lease or the link is gone; a link that ended is then free to be cleaned up.
create function public.worker_finish_previews(_link uuid, _token uuid, _files jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare _l public.approval_links;
begin
  select * into _l from public.approval_links l where l.id = _link and l.lease_token = _token and l.preview_status = 'running' for update;
  if not found then return false; end if;
  if not private.link_is_live(_l) then
    update public.approval_links set lease_token = null, lease_until = null where id = _link;
    return false;
  end if;
  if jsonb_typeof(_files) is distinct from 'array' then raise exception 'GP:invalid_input'; end if;
  if jsonb_array_length(_files) <> (select count(*) from private.link_files(_link))
     or exists (
       select 1 from private.link_files(_link) f
         left join jsonb_array_elements(_files) g on g ->> 'file_id' = f.file_id::text
        where coalesce(g ->> 'path', '') !~ ('^' || _link || '/' || f.file_id || '\.(png|jpg|webp|gif|mp4|pdf)$')
           or coalesce(g ->> 'signed_path', '') !~ '^/[^/[:space:]][^[:space:]]*$'
           or strpos(g ->> 'signed_path', '/approval-previews/' || (g ->> 'path') || '?') = 0) then
    raise exception 'GP:invalid_input';
  end if;
  insert into public.approval_previews (link_id, file_id, agency_id, client_id, path, signed_path)
    select _link, (g ->> 'file_id')::uuid, _l.agency_id, _l.client_id, g ->> 'path', g ->> 'signed_path'
      from jsonb_array_elements(_files) g;
  update public.approval_links set preview_status = 'ready', lease_token = null, lease_until = null where id = _link;
  return true;
end $$;

-- A retry puts the link back in the queue until the 3 attempts are used, to be taken again after 30
-- seconds, then 2 minutes; otherwise it has failed. A worker that is stopping gives the link back
-- instead (_stopped): it is taken again at once and the attempt does not count. Only the holder of
-- the lease can do either.
create function public.worker_fail_previews(_link uuid, _token uuid, _retry boolean, _stopped boolean default false) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.approval_links l
     set preview_status = case when _stopped or (coalesce(_retry, false) and l.attempts < 3) then 'queued' else 'failed' end,
         attempts = case when _stopped then greatest(l.attempts - 1, 0) else l.attempts end,
         lease_token = null,
         lease_until = case when _stopped is not true and _retry and l.attempts < 3
           then now() + case when l.attempts <= 1 then interval '30 seconds' else interval '2 minutes' end end
   where l.id = _link and l.lease_token = _token and l.preview_status = 'running';
  return found;
end $$;

-- Links that ended and whose copies still exist, never one a worker is still copying. A link is
-- listed once; if the worker does not finish, it is listed again after 10 minutes.
create function public.worker_claim_preview_cleanup(_limit int) returns table (link_id uuid)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.approval_links l set lease_token = null, lease_until = now() + interval '10 minutes'
   where l.id in (select x.id from public.approval_links x
                   where (x.withdrawn_at is not null or x.expired_at is not null) and x.previews_deleted_at is null
                     and (x.lease_until is null or x.lease_until < now())
                   order by coalesce(x.withdrawn_at, x.expired_at), x.id
                   limit least(greatest(coalesce(_limit, 0), 0), 100) for update skip locked)
  returning l.id;
end $$;

create function public.worker_finish_preview_cleanup(_link uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.approval_links l set previews_deleted_at = now(), lease_token = null, lease_until = null
   where l.id = _link and (l.withdrawn_at is not null or l.expired_at is not null) and l.previews_deleted_at is null;
  if found then delete from public.approval_previews v where v.link_id = _link; end if;
end $$;

-- Ends links past their date that no one's action has ended yet. Returns how many.
create function public.worker_expire_approvals() returns int
language plpgsql security definer set search_path = '' as $$
declare _links uuid[];
begin
  select coalesce(array_agg(x.id), '{}') into _links from (
    select l.id from public.approval_links l
     where l.withdrawn_at is null and l.expired_at is null and l.expires_at <= now()
     order by l.id limit 200 for update skip locked) x;
  perform private.close_links(_links, 'expired', '{}');
  return cardinality(_links);
end $$;

-- As in 20261222000400_work_files.sql, and the copies of links that no longer exist or were already
-- cleared: a copy that arrived late, from a worker that had lost its lease.
create or replace function public.worker_orphan_objects(_limit int) returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('work-files', 'approval-previews') and o.created_at < now() - interval '1 hour'
     and case o.bucket_id
       when 'work-files' then not exists (select 1 from public.work_files f where f.storage_path = o.name)
       -- A folder that is not an id belongs to no link; only one that is gets cast.
       else not exists (select 1 from public.approval_links l where l.previews_deleted_at is null and l.id =
              case when split_part(o.name, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then split_part(o.name, '/', 1)::uuid end)
     end
   order by o.created_at, o.name
   limit least(greatest(coalesce(_limit, 0), 0), 1000)
$$;

revoke execute on function
  public.worker_claim_previews(int), public.worker_renew_previews(uuid, uuid, int), public.worker_finish_previews(uuid, uuid, jsonb),
  public.worker_fail_previews(uuid, uuid, boolean, boolean), public.worker_claim_preview_cleanup(int),
  public.worker_finish_preview_cleanup(uuid), public.worker_expire_approvals()
from public, anon, authenticated;
grant execute on function
  public.worker_claim_previews(int), public.worker_renew_previews(uuid, uuid, int), public.worker_finish_previews(uuid, uuid, jsonb),
  public.worker_fail_previews(uuid, uuid, boolean, boolean), public.worker_claim_preview_cleanup(int),
  public.worker_finish_preview_cleanup(uuid), public.worker_expire_approvals()
to service_role;

-- Earlier functions, each with one more check or lock -------------------------------
-- A date is a day in the calendar, never 'infinity'.
create or replace function public.create_post(
  _client uuid, _channel text, _language text, _content jsonb, _on date, _time time
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _id uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if _agency is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if not private.valid_post_content(_channel, _content)
     or _language is null or _language not in ('ar', 'en', 'both')
     or (_time is not null and _on is null) or not isfinite(_on)
  then raise exception 'GP:invalid_input'; end if;
  insert into public.posts (agency_id, client_id, channel, language, content, scheduled_on, scheduled_time, created_by)
  values (_agency, _client, _channel, _language, _content, _on, _time, auth.uid())
  returning id into _id;
  perform private.log_audit(_agency, 'post.created', 'post', _id::text);
  return _id;
end $$;

create or replace function public.schedule_post(_post uuid, _on date, _time time) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  _p := private.lock_post(_post);
  if _p.status = 'posted' then raise exception 'GP:post_locked'; end if;
  if (_time is not null and _on is null) or not isfinite(_on) then raise exception 'GP:invalid_input'; end if;
  update public.posts set scheduled_on = _on, scheduled_time = _time where id = _post;
end $$;

create or replace function public.add_calendar_posts(_run uuid, _version int, _positions int[], _override boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare _r record; _calendar jsonb; _language text; _entry jsonb; _channel text; _content jsonb; _pos int; _rows int; _count int := 0;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.result, r.qa_verdict, r.options, r.calendar_version into _r
    from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _version is distinct from _r.calendar_version then raise exception 'GP:report_conflict'; end if;
  if _r.result is null or _r.qa_verdict is null then raise exception 'GP:invalid_input'; end if;
  if _r.qa_verdict = 'blocked' then raise exception 'GP:share_blocked'; end if;
  if _r.qa_verdict <> 'pass' and coalesce(_override, false) is not true then raise exception 'GP:share_needs_override'; end if;

  -- The consolidator's whole answer is saved under "data"; older results hold the calendar one level up.
  _calendar := coalesce(_r.result #> '{data,data,calendar}', _r.result #> '{data,calendar}');
  if jsonb_typeof(_calendar) is distinct from 'array' then raise exception 'GP:invalid_input'; end if;
  if coalesce(cardinality(_positions), 0) = 0
     or exists (select 1 from unnest(_positions) p where p is null or p < 1 or p > jsonb_array_length(_calendar))
  then raise exception 'GP:invalid_input'; end if;
  -- Calendars made before channels mix several platforms, which a post cannot.
  if exists (select 1 from jsonb_array_elements(_calendar) e where not private.valid_post_content(e ->> 'channel_key', '{}')) then
    raise exception 'GP:calendar_mixed';
  end if;
  _language := _r.options ->> 'language';

  for _pos in select distinct p from unnest(_positions) p order by p loop
    _entry := _calendar -> (_pos - 1);
    _channel := _entry ->> 'channel_key';
    -- Only the parts a post has, and only those that say something.
    select coalesce(jsonb_object_agg(e.key, e.value), '{}') into _content
      from jsonb_each(_entry) e
     where jsonb_typeof(e.value) = 'string' and e.value #>> '{}' ~ '\S'
       and private.valid_post_content(_channel, jsonb_build_object(e.key, e.value));
    if not private.valid_post_content(_channel, _content) or not isfinite((_entry ->> 'date')::date) then raise exception 'GP:invalid_input'; end if;
    insert into public.posts (agency_id, client_id, channel, language, content, scheduled_on, source_run_id, source_calendar_version, source_position, created_by)
    values (_r.agency_id, _r.client_id, _channel, _language, _content, (_entry ->> 'date')::date, _run, _r.calendar_version, _pos, auth.uid())
    on conflict (source_run_id, source_calendar_version, source_position) where source_run_id is not null do nothing;
    get diagnostics _rows = row_count;
    _count := _count + _rows;
  end loop;

  if _count > 0 then
    perform private.log_audit(_r.agency_id, 'post.added_from_calendar', 'run', _run::text,
      jsonb_build_object('count', _count, 'calendar_version', _r.calendar_version));
    if _r.qa_verdict <> 'pass' then
      perform private.log_audit(_r.agency_id, 'post.qa_override', 'run', _run::text, jsonb_build_object('qa_verdict', _r.qa_verdict));
    end if;
  end if;
  return _count;
end $$;

-- As in 20261222000400_work_files.sql, but only an item that a version holds keeps its row (and so its
-- object). Anything else goes altogether, which frees its storage; the worker then sweeps the object.
-- Versions are made with the post locked, as it is here, and a link's files are copied from its
-- versions, so nothing that is being copied, or will be, can go.
create or replace function public.remove_work_file(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _post uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select f.post_id into _post from public.work_files f where f.id = _id;
  -- An unknown item and someone else's look the same: lock_post refuses both.
  _p := private.lock_post(_post);
  perform private.touch_post_files(_p);
  if exists (select 1 from public.post_revisions r
              where r.post_id = _p.id and r.files @> jsonb_build_array(jsonb_build_object('id', _id))) then
    update public.work_files set removed_at = now() where id = _id and removed_at is null;
  else
    delete from public.work_files where id = _id and removed_at is null;
  end if;
  if not found then raise exception 'GP:not_found'; end if;
end $$;

-- A comment says something.
create or replace function public.add_post_comment(_post uuid, _body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _text text := btrim(coalesce(_body, '')); _id uuid;
begin
  _p := private.lock_post(_post);
  if char_length(_text) not between 1 and 4000 or not private.has_visible_text(_text) then raise exception 'GP:invalid_input'; end if;
  insert into public.work_comments (agency_id, client_id, post_id, author_id, body)
  values (_p.agency_id, _p.client_id, _post, auth.uid(), _text)
  returning id into _id;
  return _id;
end $$;

-- Deleting a contact clears it from its links, in no order of its own, so they are locked by id first.
create or replace function public.delete_client_contact(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _client uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select k.client_id into _client from public.client_contacts k where k.id = _id for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  perform 1 from public.approval_links l where l.contact_id = _id order by l.id for update;
  delete from public.client_contacts where id = _id;
end $$;
