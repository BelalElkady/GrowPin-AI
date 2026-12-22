-- Posts and their internal comments. Both are readable by anyone who can see the client and are
-- changed only through the RPCs below, which lock the post and check its status. A post becomes
-- 'posted' only from 'approved'.

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  channel text not null check (channel in ('instagram', 'facebook', 'linkedin', 'tiktok', 'snapchat', 'x', 'youtube', 'blog')),
  language text not null check (language in ('ar', 'en', 'both')),
  content jsonb not null,
  -- The agency's wall clock, so changing its time zone never moves a post.
  scheduled_on date,
  scheduled_time time,
  status text not null default 'draft'
    check (status in ('draft', 'internal_review', 'ready', 'with_client', 'changes_requested', 'approved', 'posted')),
  -- How many times the post was sent to the client.
  revision int not null default 0,
  -- Goes up on every save, so a save or an approval from an old copy is refused.
  edit_version int not null default 1,
  source_run_id uuid references public.runs on delete set null,
  source_calendar_version int,
  source_position int,
  created_by uuid references auth.users on delete set null,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (scheduled_time is null or scheduled_on is not null)
);
create index posts_client_idx on public.posts (client_id, scheduled_on);
create index posts_agency_idx on public.posts (agency_id, scheduled_on);
create unique index posts_source_idx on public.posts (source_run_id, source_calendar_version, source_position)
  where source_run_id is not null;
create trigger touch_updated_at before update on public.posts
  for each row execute function public.touch_updated_at();

create table public.work_comments (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  post_id uuid not null references public.posts on delete cascade,
  author_id uuid references auth.users on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index work_comments_post_idx on public.work_comments (post_id, created_at);

alter table public.posts enable row level security;
alter table public.work_comments enable row level security;
create policy posts_select on public.posts for select to authenticated
  using (public.can_access_client(client_id));
create policy work_comments_select on public.work_comments for select to authenticated
  using (public.can_access_client(client_id));
grant select on public.posts, public.work_comments to authenticated;

-- A post's text: the topic and the parts a written calendar post has, without the two caption parts
-- only calendars older than channels had. The keys must stay in step with ALL_FIELDS in
-- src/lib/reports/calendar-options.ts. Each channel's text limits are checked by the app.
create function private.valid_post_content(_channel text, _content jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    _channel in ('instagram', 'facebook', 'linkedin', 'tiktok', 'snapchat', 'x', 'youtube', 'blog')
    and jsonb_typeof(_content) = 'object'
    and octet_length(_content::text) <= 200000
    and not exists (
      select 1
        from jsonb_each(case when jsonb_typeof(_content) = 'object' then _content else '{}'::jsonb end) e
       where jsonb_typeof(e.value) <> 'string'
          or (e.key not in ('topic', 'category', 'pillar', 'format', 'cta', 'sound', 'visual_direction', 'aspect_ratio', 'image_prompt')
              and e.key !~ '^(on_screen|caption|hashtags|script|title|meta_description|slug|focus_keyword|body|pinned_comment)_(ar|en)$')
    ), false)
$$;

-- The way into every change to an existing post: the caller may edit its client and holds the row.
-- An unknown post and someone else's look the same.
create function private.lock_post(_id uuid) returns public.posts
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select * into _p from public.posts p where p.id = _id for update;
  if not found or not public.can_edit_client(_p.client_id) then raise exception 'GP:not_allowed'; end if;
  return _p;
end $$;

revoke execute on function private.valid_post_content(text, jsonb), private.lock_post(uuid) from public, anon, authenticated;

create function public.create_post(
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
     or (_time is not null and _on is null)
  then raise exception 'GP:invalid_input'; end if;
  insert into public.posts (agency_id, client_id, channel, language, content, scheduled_on, scheduled_time, created_by)
  values (_agency, _client, _channel, _language, _content, _on, _time, auth.uid())
  returning id into _id;
  perform private.log_audit(_agency, 'post.created', 'post', _id::text);
  return _id;
end $$;

-- Changing the text of a post that was approved, internally or by the client, asks for it again.
create function public.save_post(_post uuid, _base int, _content jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _version int;
begin
  _p := private.lock_post(_post);
  if _p.status in ('with_client', 'posted') then raise exception 'GP:post_locked'; end if;
  if _base is distinct from _p.edit_version then raise exception 'GP:post_conflict'; end if;
  if not private.valid_post_content(_p.channel, _content) then raise exception 'GP:invalid_input'; end if;
  update public.posts
     set content = _content,
         status = case when status in ('ready', 'approved') then 'draft' else status end,
         edit_version = edit_version + 1
   where id = _post
  returning edit_version into _version;
  return _version;
end $$;

create function public.schedule_post(_post uuid, _on date, _time time) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  _p := private.lock_post(_post);
  if _p.status = 'posted' then raise exception 'GP:post_locked'; end if;
  if _time is not null and _on is null then raise exception 'GP:invalid_input'; end if;
  update public.posts set scheduled_on = _on, scheduled_time = _time where id = _post;
end $$;

create function public.submit_for_review(_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  _p := private.lock_post(_post);
  if _p.status not in ('draft', 'changes_requested') then raise exception 'GP:post_locked'; end if;
  update public.posts set status = 'internal_review' where id = _post;
  perform private.log_audit(_p.agency_id, 'post.review_requested', 'post', _post::text);
end $$;

-- _base is the edit the reviewer saw, so a change made in the meantime is not approved unseen.
create function public.approve_internal(_post uuid, _base int) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  _p := private.lock_post(_post);
  if not public.is_agency_manager(_p.agency_id) then raise exception 'GP:not_allowed'; end if;
  if _p.status <> 'internal_review' then raise exception 'GP:post_locked'; end if;
  if _base is distinct from _p.edit_version then raise exception 'GP:post_conflict'; end if;
  update public.posts set status = 'ready' where id = _post;
  perform private.log_audit(_p.agency_id, 'post.review_approved', 'post', _post::text);
end $$;

-- Also takes the client's approval away. That is a new edit, so a page that still shows the approved
-- post cannot save, send or record over it.
create function public.return_to_draft(_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  _p := private.lock_post(_post);
  if _p.status not in ('internal_review', 'ready', 'approved') then raise exception 'GP:post_locked'; end if;
  update public.posts
     set status = 'draft', edit_version = edit_version + case when status = 'approved' then 1 else 0 end
   where id = _post;
  perform private.log_audit(_p.agency_id, 'post.returned', 'post', _post::text);
end $$;

-- Only what the client approved can be marked as posted. There is no override.
create function public.mark_posted(_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  _p := private.lock_post(_post);
  if _p.status <> 'approved' then raise exception 'GP:not_approved'; end if;
  update public.posts set status = 'posted', posted_at = now() where id = _post;
  perform private.log_audit(_p.agency_id, 'post.posted', 'post', _post::text);
end $$;

create function public.unmark_posted(_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  _p := private.lock_post(_post);
  if _p.status <> 'posted' then raise exception 'GP:post_locked'; end if;
  update public.posts set status = 'approved', posted_at = null where id = _post;
  perform private.log_audit(_p.agency_id, 'post.unposted', 'post', _post::text);
end $$;

-- A post that was sent is kept: the client's decisions on it are a record.
create function public.delete_post(_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts;
begin
  _p := private.lock_post(_post);
  if _p.revision <> 0 then raise exception 'GP:post_locked'; end if;
  delete from public.posts where id = _post;
  perform private.log_audit(_p.agency_id, 'post.deleted', 'post', _post::text, jsonb_build_object('client', _p.client_id));
end $$;

create function public.add_post_comment(_post uuid, _body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _text text := btrim(coalesce(_body, '')); _id uuid;
begin
  _p := private.lock_post(_post);
  if char_length(_text) not between 1 and 4000 then raise exception 'GP:invalid_input'; end if;
  insert into public.work_comments (agency_id, client_id, post_id, author_id, body)
  values (_p.agency_id, _p.client_id, _post, auth.uid(), _text)
  returning id into _id;
  return _id;
end $$;

revoke execute on function
  public.create_post(uuid, text, text, jsonb, date, time), public.save_post(uuid, int, jsonb),
  public.schedule_post(uuid, date, time), public.submit_for_review(uuid), public.approve_internal(uuid, int),
  public.return_to_draft(uuid), public.mark_posted(uuid), public.unmark_posted(uuid), public.delete_post(uuid),
  public.add_post_comment(uuid, text)
from public, anon;
grant execute on function
  public.create_post(uuid, text, text, jsonb, date, time), public.save_post(uuid, int, jsonb),
  public.schedule_post(uuid, date, time), public.submit_for_review(uuid), public.approve_internal(uuid, int),
  public.return_to_draft(uuid), public.mark_posted(uuid), public.unmark_posted(uuid), public.delete_post(uuid),
  public.add_post_comment(uuid, text)
to authenticated;
