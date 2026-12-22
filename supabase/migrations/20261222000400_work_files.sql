-- Designs and links on posts: a private bucket, one row per item and storage per plan. Objects are
-- written by the browser and registered by an RPC; no user deletes one. The worker sweeps objects
-- that no row holds.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('work-files', 'work-files', false, 52428800,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'application/pdf'])
on conflict do nothing;

-- Object paths are <agency_id>/<client_id>/<file_id>.<ext>. As client_file_allowed: any malformed
-- input returns false and never raises.
create function public.work_file_allowed(_name text, _write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare _agency uuid; _client uuid;
begin
  if _name is null or _write is null then return false; end if;
  if _name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp|gif|mp4|pdf)$' then
    return false;
  end if;
  _client := split_part(_name, '/', 2)::uuid;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if _agency is null or _agency <> split_part(_name, '/', 1)::uuid then return false; end if;
  if _write then return public.can_edit_client(_client); end if;
  return public.can_access_client(_client);
exception when others then
  return false;
end $$;

revoke execute on function public.work_file_allowed(text, boolean) from public, anon;
grant execute on function public.work_file_allowed(text, boolean) to authenticated;

create policy work_files_object_select on storage.objects
  for select to authenticated
  using (bucket_id = 'work-files' and public.work_file_allowed(name, false));
create policy work_files_object_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'work-files' and public.work_file_allowed(name, true));

create table public.work_files (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  post_id uuid not null references public.posts on delete cascade,
  kind text not null check (kind in ('file', 'link')),
  name text not null check (char_length(name) between 1 and 255),
  storage_path text unique,
  mime text,
  size_bytes bigint,
  url text check (char_length(url) <= 2000 and url ~ '^https://[^[:space:]]+$'),
  position int not null,
  -- Set instead of deleting when a version of the post holds the file, so what the client saw keeps it.
  removed_at timestamptz,
  uploaded_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (case kind
    when 'file' then storage_path is not null and mime is not null and size_bytes is not null and url is null
    else url is not null and storage_path is null and mime is null and size_bytes is null
  end)
);
create index work_files_post_idx on public.work_files (post_id, position);
create index work_files_agency_idx on public.work_files (agency_id);

alter table public.work_files enable row level security;
create policy work_files_select on public.work_files for select to authenticated
  using (public.can_access_client(client_id));
grant select on public.work_files to authenticated;

-- Storage per plan -----------------------------------------------------------
alter table public.plans add column storage_gb int not null default 5 check (storage_gb between 1 and 10000);

create function public.admin_set_plan_storage(_key text, _gb int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  if _gb is null then raise exception 'GP:invalid_input'; end if;
  update public.plans set storage_gb = _gb, updated_at = now() where key = _key;
  if not found then raise exception 'GP:not_found'; end if;
  perform private.log_audit(null, 'plan.storage_set', 'plan', _key, jsonb_build_object('gb', _gb));
exception when check_violation then
  raise exception 'GP:invalid_input';
end $$;
revoke execute on function public.admin_set_plan_storage(text, int) from public, anon;
grant execute on function public.admin_set_plan_storage(text, int) to authenticated;

-- What the agency's files take, and what the plan in force allows (the grant's, else the trial's).
-- A removed file counts while its row, and so its object, exists.
create function private.agency_storage(_agency uuid) returns table (used_bytes bigint, limit_bytes bigint)
language sql stable security definer set search_path = '' as $$
  select
    (select coalesce(sum(f.size_bytes), 0)::bigint from public.work_files f where f.agency_id = _agency),
    coalesce(
      (select p.storage_gb from public.agency_plan_grants g
         join public.plans p on p.key = g.plan_key
        where g.agency_id = _agency and g.revoked_at is null and g.starts_at <= now()
          and (g.ends_at is null or g.ends_at > now())
        order by g.starts_at desc, g.created_at desc limit 1),
      (select p.storage_gb from public.plans p where p.key = 'trial'),
      5)::bigint * 1073741824
$$;
revoke execute on function private.agency_storage(uuid) from public, anon, authenticated;

create function public.agency_storage(_agency uuid) returns table (used_bytes bigint, limit_bytes bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_agency_member(_agency) then raise exception 'GP:not_allowed'; end if;
  return query select s.used_bytes, s.limit_bytes from private.agency_storage(_agency) s;
end $$;
revoke execute on function public.agency_storage(uuid) from public, anon;
grant execute on function public.agency_storage(uuid) to authenticated;

-- Items of a post ------------------------------------------------------------
-- What every change to a post's items shares with save_post: the post is locked (by the caller),
-- refused while the client has it or once posted, and asks for approval again.
create function private.touch_post_files(_p public.posts) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if _p.status in ('with_client', 'posted') then raise exception 'GP:post_locked'; end if;
  update public.posts
     set status = case when status in ('ready', 'approved') then 'draft' else status end,
         edit_version = edit_version + 1
   where id = _p.id;
end $$;

-- A new item takes the last place; a post holds ten.
create function private.next_file_position(_post uuid) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.work_files f where f.post_id = _post and f.removed_at is null) >= 10 then
    raise exception 'GP:invalid_input';
  end if;
  return (select coalesce(max(f.position), 0) + 1 from public.work_files f where f.post_id = _post);
end $$;
revoke execute on function private.touch_post_files(public.posts), private.next_file_position(uuid)
  from public, anon, authenticated;

-- The browser has uploaded the object; its size is what Storage reports, never what is sent. The
-- app has checked its bytes; the worker checks them again before a client sees the file.
create function public.register_work_file(_post uuid, _path text, _name text, _mime text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  _p public.posts; _text text := btrim(coalesce(_name, '')); _meta jsonb; _size bigint;
  _made timestamptz; _storage record; _position int; _id uuid;
begin
  _p := private.lock_post(_post);
  perform private.touch_post_files(_p);
  if char_length(_text) not between 1 and 255
     or _path is null
     or not public.work_file_allowed(_path, true)
     or split_part(_path, '/', 1) <> _p.agency_id::text
     or split_part(_path, '/', 2) <> _p.client_id::text then
    raise exception 'GP:invalid_input';
  end if;
  if _mime is distinct from (case substring(_path from '\.([a-z0-9]+)$')
       when 'png' then 'image/png' when 'jpg' then 'image/jpeg' when 'webp' then 'image/webp'
       when 'gif' then 'image/gif' when 'mp4' then 'video/mp4' when 'pdf' then 'application/pdf' end) then
    raise exception 'GP:unsupported_type';
  end if;
  select o.metadata, o.created_at into _meta, _made
    from storage.objects o where o.bucket_id = 'work-files' and o.name = _path;
  -- 45 minutes here and 1 hour in worker_orphan_objects belong together: an object old enough to be
  -- swept is already too old to register, so the sweep never deletes a file that is getting its row.
  if not found or _made < now() - interval '45 minutes' then raise exception 'GP:not_found'; end if;
  begin
    _size := (_meta ->> 'size')::bigint;
  exception when others then
    raise exception 'GP:invalid_input';
  end;
  if _size is null or _size < 1 then raise exception 'GP:invalid_input'; end if;
  if _size > 52428800 then raise exception 'GP:file_too_large'; end if;
  if exists (select 1 from public.work_files f where f.storage_path = _path) then
    raise exception 'GP:invalid_input';
  end if;
  _position := private.next_file_position(_post);
  -- The post is locked first, then the agency: two uploads cannot both take the last space.
  perform 1 from public.agencies a where a.id = _p.agency_id for no key update;
  select * into _storage from private.agency_storage(_p.agency_id);
  if _storage.used_bytes + _size > _storage.limit_bytes then raise exception 'GP:limit_storage'; end if;
  -- The same object registered on another post at the same moment is past the check above.
  begin
    insert into public.work_files (agency_id, client_id, post_id, kind, name, storage_path, mime, size_bytes, position, uploaded_by)
    values (_p.agency_id, _p.client_id, _post, 'file', _text, _path, _mime, _size, _position, auth.uid())
    returning id into _id;
  exception when unique_violation then
    raise exception 'GP:invalid_input';
  end;
  return _id;
end $$;

create function public.add_work_link(_post uuid, _url text, _name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _text text := btrim(coalesce(_name, '')); _position int; _id uuid;
begin
  _p := private.lock_post(_post);
  perform private.touch_post_files(_p);
  if char_length(_text) not between 1 and 255
     or _url is null or char_length(_url) > 2000 or _url !~ '^https://[^[:space:]]+$' then
    raise exception 'GP:invalid_input';
  end if;
  _position := private.next_file_position(_post);
  insert into public.work_files (agency_id, client_id, post_id, kind, name, url, position, uploaded_by)
  values (_p.agency_id, _p.client_id, _post, 'link', _text, _url, _position, auth.uid())
  returning id into _id;
  return _id;
end $$;

-- A sent post keeps the row (and so the object); an item of an unsent one goes altogether, and the
-- worker then sweeps its object. 20261222000500_approvals.sql asks the post's versions instead.
create function public.remove_work_file(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _p public.posts; _post uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select f.post_id into _post from public.work_files f where f.id = _id;
  -- An unknown item and someone else's look the same: lock_post refuses both.
  _p := private.lock_post(_post);
  perform private.touch_post_files(_p);
  if _p.revision = 0 then
    delete from public.work_files where id = _id and removed_at is null;
  else
    update public.work_files set removed_at = now() where id = _id and removed_at is null;
  end if;
  if not found then raise exception 'GP:not_found'; end if;
end $$;

revoke execute on function
  public.register_work_file(uuid, text, text, text), public.add_work_link(uuid, text, text), public.remove_work_file(uuid)
from public, anon;
grant execute on function
  public.register_work_file(uuid, text, text, text), public.add_work_link(uuid, text, text), public.remove_work_file(uuid)
to authenticated;

-- Objects the worker may delete: refused uploads and files of deleted posts. An object with a row,
-- removed or not, is never listed; a young one may still be on its way to being registered. The
-- 1 hour here and the 45 minutes in register_work_file belong together.
create function public.worker_orphan_objects(_limit int) returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id = 'work-files' and o.created_at < now() - interval '1 hour'
     and not exists (select 1 from public.work_files f where f.storage_path = o.name)
   order by o.created_at, o.name
   limit least(greatest(coalesce(_limit, 0), 0), 1000)
$$;
revoke execute on function public.worker_orphan_objects(int) from public, anon, authenticated;
grant execute on function public.worker_orphan_objects(int) to service_role;
