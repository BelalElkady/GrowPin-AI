-- M5a: an agency's brand kit (name, colours, contact line, footer, light and dark logos).
-- Logos live in a public bucket under <agency_id>/<uuid>.<ext>: they appear on pages shared with
-- the agency's clients, so they are not secret. Only owners and admins write them. The kit row is
-- written through save_brand_kit only.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand-logos', 'brand-logos', true, 524288, array['image/png', 'image/jpeg', 'image/webp'])
on conflict do nothing;

-- True only for a well-formed logo path in the folder of an agency the caller manages.
create function public.brand_logo_allowed(_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if _name is null or _name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' then return false; end if;
  return public.is_agency_manager(split_part(_name, '/', 1)::uuid);
exception when others then
  return false;
end $$;
revoke execute on function public.brand_logo_allowed(text) from public, anon;
grant execute on function public.brand_logo_allowed(text) to authenticated;

create policy brand_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'brand-logos' and public.brand_logo_allowed(name));
create policy brand_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'brand-logos' and public.brand_logo_allowed(name));

create table public.brand_kits (
  agency_id uuid primary key references public.agencies on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 100),
  primary_color text not null check (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  accent_color text not null check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  contact_line text not null default '' check (char_length(contact_line) <= 200),
  footer_text text not null default '' check (char_length(footer_text) <= 300),
  logo_light text check (logo_light ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  logo_dark text check (logo_dark ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.brand_kits enable row level security;
create policy brand_kits_select on public.brand_kits for select to authenticated
  using (public.is_agency_member(agency_id));
grant select on public.brand_kits to authenticated;

-- Saves the kit. A logo path must sit in this agency's folder; null removes the logo.
create function public.save_brand_kit(
  _agency uuid, _display_name text, _primary text, _accent text, _contact text, _footer text,
  _logo_light text, _logo_dark text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  if _display_name is null or btrim(_display_name) = '' or char_length(btrim(_display_name)) > 100
     or _primary is null or _primary !~ '^#[0-9a-fA-F]{6}$'
     or _accent is null or _accent !~ '^#[0-9a-fA-F]{6}$'
     or char_length(coalesce(_contact, '')) > 200 or char_length(coalesce(_footer, '')) > 300
     or (_logo_light is not null and (_logo_light !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' or split_part(_logo_light, '/', 1) <> _agency::text))
     or (_logo_dark is not null and (_logo_dark !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' or split_part(_logo_dark, '/', 1) <> _agency::text)) then
    raise exception 'GP:invalid_input';
  end if;
  insert into public.brand_kits as k (agency_id, display_name, primary_color, accent_color, contact_line, footer_text, logo_light, logo_dark, updated_by)
  values (_agency, btrim(_display_name), lower(_primary), lower(_accent), coalesce(btrim(_contact), ''), coalesce(btrim(_footer), ''), _logo_light, _logo_dark, auth.uid())
  on conflict (agency_id) do update set
    display_name = excluded.display_name, primary_color = excluded.primary_color, accent_color = excluded.accent_color,
    contact_line = excluded.contact_line, footer_text = excluded.footer_text,
    logo_light = excluded.logo_light, logo_dark = excluded.logo_dark,
    updated_by = excluded.updated_by, updated_at = now();
  perform private.log_audit(_agency, 'brand_kit.saved', 'agency', _agency::text, '{}'::jsonb);
end $$;
revoke execute on function public.save_brand_kit(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_brand_kit(uuid, text, text, text, text, text, text, text) to authenticated;
