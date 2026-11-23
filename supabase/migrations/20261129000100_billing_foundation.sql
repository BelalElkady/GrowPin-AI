-- M6a: the billing foundation that does not depend on a payment provider.
--  * list prices on plans (USD and EGP), set by platform admins;
--  * subscriptions and the log of provider events (idempotent by provider event id);
--  * one provider-neutral RPC the worker calls with a normalized subscription state: it records the
--    subscription and keeps the agency's plan grant in step (dunning: a failed payment keeps the
--    plan during a grace period, then the grant simply ends);
--  * an estimated cost and margin report for the platform owner (metadata only, README rule 7).

alter table public.plans
  add column price_usd numeric(10, 2) check (price_usd is null or price_usd >= 0),
  add column price_egp numeric(10, 2) check (price_egp is null or price_egp >= 0);

create function public.admin_set_plan_prices(_key text, _usd numeric, _egp numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  update public.plans set price_usd = _usd, price_egp = _egp, updated_at = now() where key = _key;
  if not found then raise exception 'GP:not_found'; end if;
  perform private.log_audit(null, 'plan.prices_set', 'plan', _key, jsonb_build_object('usd', _usd, 'egp', _egp));
exception when check_violation or numeric_value_out_of_range then
  raise exception 'GP:invalid_input';
end $$;
revoke execute on function public.admin_set_plan_prices(text, numeric, numeric) from public, anon;
grant execute on function public.admin_set_plan_prices(text, numeric, numeric) to authenticated;

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  plan_key text not null references public.plans,
  provider text not null check (provider in ('paddle', 'paymob', 'manual')),
  provider_ref text not null check (char_length(provider_ref) between 1 and 200),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled')),
  current_period_start timestamptz,
  current_period_end timestamptz not null,
  cancel_at_period_end boolean not null default false,
  grace_ends_at timestamptz,
  grant_id uuid references public.agency_plan_grants on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_ref)
);
-- An agency has at most one subscription that is not cancelled.
create unique index subscriptions_one_live_idx on public.subscriptions (agency_id) where status <> 'canceled';

alter table public.subscriptions enable row level security;
create policy subscriptions_select on public.subscriptions for select to authenticated
  using (public.is_agency_manager(agency_id) or public.is_platform_admin());
grant select on public.subscriptions to authenticated;

-- What each provider told us. The payload is kept for support and replays; card data never reaches
-- us (providers host the payment pages). Nobody reads this through the API.
create table public.billing_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('paddle', 'paymob', 'manual')),
  event_id text not null check (char_length(event_id) between 1 and 200),
  event_type text not null check (char_length(event_type) between 1 and 200),
  agency_id uuid references public.agencies on delete set null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);
alter table public.billing_events enable row level security;

-- True when the event is new, false when it was already recorded (providers resend).
create function public.worker_record_billing_event(_provider text, _event_id text, _type text, _agency uuid, _payload jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.billing_events (provider, event_id, event_type, agency_id, payload)
  values (_provider, _event_id, _type, _agency, coalesce(_payload, '{}'::jsonb))
  on conflict (provider, event_id) do nothing;
  return found;
exception when check_violation or foreign_key_violation then
  raise exception 'GP:invalid_input';
end $$;

-- Applies one normalized subscription state. The agency's plan grant follows it:
--   active / trialing  the plan until the period ends, plus 3 days for a late renewal notice;
--   past_due           the plan until the grace period ends (default 7 days from the period end);
--   canceled           the plan until the period already paid for ends.
-- A grant that would already be over is revoked, so the agency falls back to what it had.
create function public.worker_apply_subscription(
  _provider text, _ref text, _agency uuid, _plan text, _status text,
  _period_start timestamptz, _period_end timestamptz, _cancel_at_period_end boolean, _grace_ends_at timestamptz
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _sub public.subscriptions; _ends timestamptz; _grant uuid; _live boolean;
begin
  if _status not in ('trialing', 'active', 'past_due', 'canceled') or _period_end is null
     or not exists (select 1 from public.agencies a where a.id = _agency)
     or not exists (select 1 from public.plans p where p.key = _plan and p.active and p.key <> 'trial') then
    raise exception 'GP:invalid_input';
  end if;
  insert into public.subscriptions as s (agency_id, plan_key, provider, provider_ref, status, current_period_start, current_period_end, cancel_at_period_end, grace_ends_at)
  values (_agency, _plan, _provider, _ref, _status, _period_start, _period_end, coalesce(_cancel_at_period_end, false), _grace_ends_at)
  on conflict (provider, provider_ref) do update set
    plan_key = excluded.plan_key, status = excluded.status, current_period_start = excluded.current_period_start,
    current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end,
    grace_ends_at = excluded.grace_ends_at, updated_at = now()
  where s.agency_id = excluded.agency_id
  returning * into _sub;
  if _sub.id is null then raise exception 'GP:invalid_input'; end if; -- the reference belongs to another agency

  _ends := case _sub.status
    when 'past_due' then coalesce(_sub.grace_ends_at, _sub.current_period_end + interval '7 days')
    when 'canceled' then _sub.current_period_end
    else _sub.current_period_end + interval '3 days' end;

  select g.id, (g.revoked_at is null and g.starts_at <= now() and (g.ends_at is null or g.ends_at > now()))
    into _grant, _live from public.agency_plan_grants g where g.id = _sub.grant_id;
  if _ends <= now() then
    if _grant is not null then update public.agency_plan_grants set revoked_at = now() where id = _grant and revoked_at is null; end if;
  elsif _grant is not null and _live then
    update public.agency_plan_grants set plan_key = _sub.plan_key, ends_at = _ends where id = _grant;
  else
    -- Like a manual grant, it replaces the grants in force, so an older generous one cannot come back.
    update public.agency_plan_grants set revoked_at = now()
     where agency_id = _agency and revoked_at is null and starts_at <= now() and (ends_at is null or ends_at > now());
    insert into public.agency_plan_grants (agency_id, plan_key, reason, ends_at)
    values (_agency, _sub.plan_key, left('Subscription (' || _sub.provider || ')', 500), _ends)
    returning id into _grant;
    update public.subscriptions set grant_id = _grant where id = _sub.id;
  end if;
  perform private.log_audit(_agency, 'subscription.updated', 'agency', _agency::text,
    jsonb_build_object('plan', _sub.plan_key, 'status', _sub.status, 'provider', _sub.provider, 'period_end', _sub.current_period_end));
  return _sub.id;
exception when unique_violation then
  raise exception 'GP:invalid_input';
end $$;

revoke execute on function public.worker_record_billing_event(text, text, text, uuid, jsonb), public.worker_apply_subscription(text, text, uuid, text, text, timestamptz, timestamptz, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.worker_record_billing_event(text, text, text, uuid, jsonb), public.worker_apply_subscription(text, text, uuid, text, text, timestamptz, timestamptz, boolean, timestamptz)
  to service_role;

-- Estimated cost and margin per agency over 7, 30 or 90 days. Revenue is estimated from the plan's
-- list price (in USD) for agencies on a paid plan grant, prorated to the period; trials and free
-- pilots count as zero. It becomes exact once real payments are recorded.
create function public.admin_margin_report(_days int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _since timestamptz; _rows jsonb; _cost numeric; _rev numeric;
begin
  perform private.require_platform_admin();
  if _days is null or _days not in (7, 30, 90) then raise exception 'GP:invalid_input'; end if;
  _since := now() - make_interval(days => _days);
  with m as (
    select a.name as agency, e.plan_key as plan, e.source as source,
           coalesce((select sum(c.cost_usd) from public.ai_calls c where c.agency_id = a.id and c.created_at >= _since), 0) as cost,
           (select count(*)::int from public.runs r where r.agency_id = a.id and r.created_at >= _since) as runs,
           case when e.source = 'grant' then coalesce((select p.price_usd from public.plans p where p.key = e.plan_key), 0) * _days / 30.0 else 0 end as revenue
      from public.agencies a cross join lateral private.agency_entitlements(a.id) e
  ), top as (select * from m where cost > 0 or revenue > 0 order by cost desc limit 200)
  select (select coalesce(sum(cost), 0) from m), (select coalesce(sum(revenue), 0) from m),
         (select coalesce(jsonb_agg(jsonb_build_object('agency', t.agency, 'plan', t.plan, 'runs', t.runs, 'cost', round(t.cost, 4),
            'revenue', round(t.revenue, 2), 'margin', round(t.revenue - t.cost, 2)) order by t.cost desc), '[]'::jsonb) from top t)
    into _cost, _rev, _rows;
  return jsonb_build_object('days', _days, 'cost', round(_cost, 4), 'revenue', round(_rev, 2), 'margin', round(_rev - _cost, 2), 'rows', _rows);
end $$;
revoke execute on function public.admin_margin_report(int) from public, anon;
grant execute on function public.admin_margin_report(int) to authenticated;
