begin;
select plan(25);

create temp table fx as select
  tests.create_user('bf-owner@x.com') as owner_a,
  tests.create_user('bf-strat@x.com') as strat_a,
  tests.create_user('bf-ownerb@x.com') as owner_b,
  tests.create_user('bf-padmin@x.com') as padmin,
  '00000000-0000-0000-0000-0000000e1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000e2001'::uuid as agency_b;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into platform_admins(user_id) select padmin from fx;

-- Prices ----------------------------------------------------------------------
select tests.authenticate_as(padmin) from fx;
select lives_ok($$ select admin_set_plan_prices('starter', 49, 2400) $$, 'an admin sets list prices');
select lives_ok($$ select admin_set_plan_prices('agency', 149.5, null) $$, 'a price can be missing');
select results_eq($$ select price_usd, price_egp from plans where key = 'starter' $$, $$ values (49.00::numeric, 2400.00::numeric) $$, 'prices are stored');
select throws_ok($$ select admin_set_plan_prices('starter', -1, null) $$, 'P0001', 'GP:invalid_input', 'a negative price is refused');
select throws_ok($$ select admin_set_plan_prices('nope', 1, 1) $$, 'P0001', 'GP:not_found', 'an unknown plan');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select admin_set_plan_prices('starter', 1, 1) $$, 'P0001', 'GP:not_allowed', 'an agency owner cannot set prices');
select throws_ok($$ select admin_margin_report(30) $$, 'P0001', 'GP:not_allowed', 'nor read the margin report');
select tests.clear_authentication();

-- The worker records and applies --------------------------------------------------
select tests.authenticate_service();
select is((select worker_record_billing_event('paddle', 'evt_1', 'subscription.created', (select agency_a from fx), '{"x":1}')), true, 'a new event is recorded');
select is((select worker_record_billing_event('paddle', 'evt_1', 'subscription.created', (select agency_a from fx), '{"x":1}')), false, 'a resent event is not recorded twice');
create temp table sub(id uuid);
grant all on sub to service_role, authenticated;
insert into sub select worker_apply_subscription('paddle', 'sub_1', (select agency_a from fx), 'starter', 'active', now(), now() + interval '30 days', false, null);
select throws_ok($$ select worker_apply_subscription('paddle', 'sub_1', (select agency_b from fx), 'starter', 'active', now(), now() + interval '30 days', false, null) $$, 'P0001', 'GP:invalid_input', 'a subscription reference cannot move to another agency');
select throws_ok($$ select worker_apply_subscription('paddle', 'sub_2', (select agency_a from fx), 'agency', 'active', now(), now() + interval '30 days', false, null) $$, 'P0001', 'GP:invalid_input', 'an agency has one live subscription');
select throws_ok($$ select worker_apply_subscription('paddle', 'sub_9', (select agency_b from fx), 'trial', 'active', now(), now() + interval '30 days', false, null) $$, 'P0001', 'GP:invalid_input', 'the trial is not a plan to subscribe to');
select throws_ok($$ select worker_apply_subscription('paddle', 'sub_9', (select agency_b from fx), 'starter', 'weird', now(), now() + interval '30 days', false, null) $$, 'P0001', 'GP:invalid_input', 'an unknown status is refused');
select tests.clear_authentication();

select results_eq($$ select plan_key, source from private.agency_entitlements((select agency_a from fx)) $$, $$ values ('starter'::text, 'grant'::text) $$, 'the agency now has the plan');
select is((select ends_at from agency_plan_grants where id = (select grant_id from subscriptions where id = (select id from sub))),
  (select current_period_end + interval '3 days' from subscriptions where id = (select id from sub)), 'the grant runs 3 days past the period');

-- Renewal keeps the same grant and moves its end ---------------------------------------
select tests.authenticate_service();
select worker_apply_subscription('paddle', 'sub_1', (select agency_a from fx), 'starter', 'active', now(), now() + interval '60 days', false, null);
select tests.clear_authentication();
select is((select count(*)::int from agency_plan_grants where agency_id = (select agency_a from fx) and revoked_at is null), 1, 'a renewal does not stack grants');
select is((select ends_at from agency_plan_grants where id = (select grant_id from subscriptions where id = (select id from sub))),
  (select current_period_end + interval '3 days' from subscriptions where id = (select id from sub)), 'the renewal moved the end');

-- Dunning: a failed payment keeps the plan for the grace period -------------------------------
select tests.authenticate_service();
select worker_apply_subscription('paddle', 'sub_1', (select agency_a from fx), 'starter', 'past_due', now(), now() + interval '60 days', false, now() + interval '5 days');
select tests.clear_authentication();
select is((select (ends_at - now()) between interval '4 days 23 hours' and interval '5 days 1 hour' from agency_plan_grants where id = (select grant_id from subscriptions where id = (select id from sub))), true, 'past due: the plan lasts until the grace period ends');
select results_eq($$ select plan_key from private.agency_entitlements((select agency_a from fx)) $$, $$ values ('starter'::text) $$, 'the agency keeps its plan during grace');

-- ...and when the grace is over the plan is gone -------------------------------------------------
select tests.authenticate_service();
select worker_apply_subscription('paddle', 'sub_1', (select agency_a from fx), 'starter', 'past_due', now() - interval '40 days', now() - interval '10 days', false, now() - interval '3 days');
select tests.clear_authentication();
select results_eq($$ select source from private.agency_entitlements((select agency_a from fx)) $$, $$ values ('trial'::text) $$, 'after the grace the agency falls back to the trial rules');
select is((select count(*)::int from agency_plan_grants where agency_id = (select agency_a from fx) and revoked_at is null), 0, 'and the subscription grant is revoked');

-- Who can read -----------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select is((select count(*)::int from subscriptions), 1, 'the agency owner reads their subscription');
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
select is((select count(*)::int from subscriptions), 0, 'a strategist does not');
select throws_ok($$ select * from billing_events $$, '42501', null, 'nobody reads provider events through the API');
select tests.clear_authentication();
select tests.authenticate_as(padmin) from fx;
select is((select (admin_margin_report(30) ->> 'days')::int), 30, 'the platform admin reads the margin report');
select tests.clear_authentication();

select * from finish();
rollback;
