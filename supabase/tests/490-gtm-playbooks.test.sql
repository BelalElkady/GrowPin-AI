begin;
select plan(8);

select is((select required_inputs from deliverable_types where key = 'go_to_market'),
  '{business_model,plan_period,target,budget,currency,sales_cycle,sales_process}'::text[], 'a go-to-market strategy asks how the client sells');
select is_empty($$ select 1 from deliverable_types where key <> 'go_to_market' and 'business_model' = any (required_inputs) $$, 'nothing else does');
select is(private.run_cost_ceiling_usd('go_to_market'), 4::numeric, 'and may cost more');
select is(private.run_cost_ceiling_usd('sales_plan'), 2::numeric, 'other plans keep the usual ceiling');
select is_empty($$ select a.key from agents a join prompt_versions p on p.agent_key = a.key and p.version = a.active_version
  where (a.kind in ('specialist', 'consolidator')) <> (p.body like '%REPORT STANDARDS v4%') $$, 'everyone who writes a part of a report has room for a playbook, and nobody else is told');

create temp table fx as select
  tests.create_user('gp-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-0000000f4901'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000fca91'::uuid as client_a;
grant select on fx to authenticated;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'A', owner_a from fx;
insert into client_facts(agency_id, client_id, field, source, contributed_by)
  select agency_a, client_a, f, 'missing', owner_a from fx, unnest(array['plan_period', 'target', 'budget', 'currency', 'sales_cycle', 'sales_process']) f;

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select start_run((select client_a from fx), 'go_to_market', 'en', '', '{}') $$, 'P0001', 'GP:inputs_missing', 'it does not start without the business model');
select set_client_fact((select client_a from fx), 'business_model', '"hybrid"'::jsonb, 'client_provided');
select lives_ok($$ select start_run((select client_a from fx), 'go_to_market', 'en', '', '{}') $$, 'then it starts');
select is((select cost_ceiling_usd from runs where type_key = 'go_to_market'), 4.0000, 'with its own ceiling');

select * from finish();
rollback;
