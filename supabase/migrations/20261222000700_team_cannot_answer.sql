-- No member of the agency answers a client's link, assigned to the client or not: a colleague's tap is
-- not the client's answer. The team has record_approval. `create or replace` keeps the grants.

-- As in 20261222000500_approvals.sql, but `team` is true for every signed-in member of the agency, and
-- for support with a grant; anyone else gets false.
create or replace function public.get_approval_page(_token text) returns jsonb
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

-- As in 20261222000600_work_notifications.sql, but refuses the same people. Anyone else signed in
-- answers like a signed-out visitor.
create or replace function public.decide_approval(_token text, _items uuid[], _decision text, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _l public.approval_links; _found int; _answered int; _posts uuid[];
  _text text := case when private.has_visible_text(_note) then btrim(_note) end;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then raise exception 'GP:link_unavailable'; end if;
  select * into _l from public.approval_links l where l.token = _token for update;
  if not found or not private.link_is_live(_l) or _l.preview_status <> 'ready' then raise exception 'GP:link_unavailable'; end if;
  if public.is_agency_member(_l.agency_id) or public.can_access_client(_l.client_id) then raise exception 'GP:not_allowed'; end if;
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
