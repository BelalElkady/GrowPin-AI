-- M3c: platform admin functions for plans, manual grants, the agency list and run statistics.
-- Statistics and the list return metadata only (names, counts, statuses, costs): never client
-- data, briefs or outputs (README rule 7).

create function public.admin_save_plan(
  _key text, _name_en text, _name_ar text, _runs int, _clients int, _seats int, _concurrent int, _active boolean
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  if _name_en is null or btrim(_name_en) = '' or _name_ar is null or btrim(_name_ar) = '' or _active is null then
    raise exception 'GP:invalid_input';
  end if;
  update public.plans
     set name_en = btrim(_name_en), name_ar = btrim(_name_ar), runs_per_month = _runs, active_clients = _clients,
         seats = _seats, concurrent_runs = _concurrent, active = _active, updated_at = now()
   where key = _key;
  if not found then raise exception 'GP:not_found'; end if;
  perform private.log_audit(null, 'plan.saved', 'plan', _key,
    jsonb_build_object('runs', _runs, 'clients', _clients, 'seats', _seats, 'concurrent', _concurrent, 'active', _active));
exception when check_violation or not_null_violation then
  raise exception 'GP:invalid_input';
end $$;

create function public.admin_grant_plan(_agency uuid, _plan text, _reason text, _ends_at timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _id uuid; _why text := btrim(coalesce(_reason, '')); _replaced int;
begin
  perform private.require_platform_admin();
  if not exists (select 1 from public.agencies a where a.id = _agency) then raise exception 'GP:not_found'; end if;
  -- The trial is not a plan to hand out: it would give 3 runs per month for ever.
  if _plan = 'trial' or not exists (select 1 from public.plans p where p.key = _plan and p.active)
     or char_length(_why) not between 1 and 500
     or (_ends_at is not null and _ends_at <= now()) then
    raise exception 'GP:invalid_input';
  end if;
  -- A new grant replaces the ones in force, so when it ends the agency does not silently fall
  -- back to an older, more generous grant.
  with ended as (
    update public.agency_plan_grants set revoked_at = now()
     where agency_id = _agency and revoked_at is null and starts_at <= now() and (ends_at is null or ends_at > now())
    returning 1)
  select count(*)::int into _replaced from ended;
  insert into public.agency_plan_grants (agency_id, plan_key, granted_by, reason, ends_at)
  values (_agency, _plan, auth.uid(), _why, _ends_at)
  returning id into _id;
  perform private.log_audit(_agency, 'plan.granted', 'agency', _agency::text,
    jsonb_build_object('plan', _plan, 'ends_at', _ends_at, 'reason', _why, 'replaced', _replaced));
  return _id;
end $$;

create function public.admin_revoke_grant(_grant uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _plan text;
begin
  perform private.require_platform_admin();
  update public.agency_plan_grants set revoked_at = now()
   where id = _grant and revoked_at is null
  returning agency_id, plan_key into _agency, _plan;
  if not found then raise exception 'GP:not_found'; end if;
  perform private.log_audit(_agency, 'plan.revoked', 'agency', _agency::text, jsonb_build_object('plan', _plan));
end $$;

create function public.admin_list_agencies()
returns table (
  agency_id uuid, name text, created_at timestamptz, plan_key text, source text,
  runs_used int, runs_limit int, clients_used int, seats_used int, grant_id uuid
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  return query
    select a.id, a.name, a.created_at, e.plan_key, e.source, e.runs_used, e.runs_limit, e.clients_used, e.seats_used,
           (select g.id from public.agency_plan_grants g
             where g.agency_id = a.id and g.revoked_at is null and g.starts_at <= now()
               and (g.ends_at is null or g.ends_at > now())
             order by g.starts_at desc, g.created_at desc limit 1)
      from public.agencies a
      cross join lateral private.agency_entitlements(a.id) e
     order by a.created_at desc
     limit 500;
end $$;

create function public.admin_run_stats(_days int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _since timestamptz; _total int; _failed int; _cost numeric; _run_cost numeric;
begin
  perform private.require_platform_admin();
  if _days is null or _days not in (7, 30, 90) then raise exception 'GP:invalid_input'; end if;
  _since := now() - make_interval(days => _days);
  select count(*)::int, count(*) filter (where r.status = 'failed')::int into _total, _failed
    from public.runs r where r.created_at >= _since;
  select coalesce(sum(c.cost_usd), 0) into _cost from public.ai_calls c where c.created_at >= _since;
  select coalesce(sum(c.cost_usd), 0) into _run_cost
    from public.ai_calls c join public.runs r on r.id = c.run_id where r.created_at >= _since;
  return jsonb_build_object(
    'days', _days,
    'runs_total', _total,
    'runs_by_status', coalesce((select jsonb_object_agg(x.status, x.n) from
      (select r.status::text as status, count(*)::int as n from public.runs r where r.created_at >= _since group by r.status) x), '{}'::jsonb),
    'qa_verdicts', coalesce((select jsonb_object_agg(x.v, x.n) from
      (select r.qa_verdict::text as v, count(*)::int as n from public.runs r
        where r.created_at >= _since and r.qa_verdict is not null group by r.qa_verdict) x), '{}'::jsonb),
    'failed_rate', case when _total = 0 then 0 else round(_failed::numeric / _total, 4) end,
    'cost_total', round(_cost, 6),
    'avg_cost_per_run', case when _total = 0 then 0 else round(_run_cost / _total, 6) end,
    'cost_by_model', coalesce((select jsonb_agg(jsonb_build_object('model', x.model, 'cost', round(x.cost, 6), 'calls', x.calls) order by x.cost desc)
      from (select c.model, sum(c.cost_usd) as cost, count(*)::int as calls from public.ai_calls c
             where c.created_at >= _since group by c.model order by sum(c.cost_usd) desc nulls last limit 10) x), '[]'::jsonb),
    'cost_by_agency', coalesce((select jsonb_agg(jsonb_build_object('agency', x.name, 'cost', round(x.cost, 6), 'runs', x.runs) order by x.cost desc)
      from (select a.name, sum(c.cost_usd) as cost,
                   (select count(*)::int from public.runs r where r.agency_id = a.id and r.created_at >= _since) as runs
              from public.ai_calls c join public.agencies a on a.id = c.agency_id
             where c.created_at >= _since group by a.id, a.name order by sum(c.cost_usd) desc nulls last limit 10) x), '[]'::jsonb)
  );
end $$;

revoke execute on function
  public.admin_save_plan(text, text, text, int, int, int, int, boolean),
  public.admin_grant_plan(uuid, text, text, timestamptz),
  public.admin_revoke_grant(uuid),
  public.admin_list_agencies(),
  public.admin_run_stats(int)
from public, anon;
grant execute on function
  public.admin_save_plan(text, text, text, int, int, int, int, boolean),
  public.admin_grant_plan(uuid, text, text, timestamptz),
  public.admin_revoke_grant(uuid),
  public.admin_list_agencies(),
  public.admin_run_stats(int)
to authenticated;
