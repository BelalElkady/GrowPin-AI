begin;
select plan(16);

create temp table fx as select
  tests.create_user('bk-owner@x.com') as owner_a,
  tests.create_user('bk-admin@x.com') as admin_a,
  tests.create_user('bk-strat@x.com') as strat_a,
  tests.create_user('bk-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000b1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000b2001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000b3001'::uuid as logo_id;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, admin_a, 'admin' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_b, owner_b, 'owner' from fx;

select tests.authenticate_as(admin_a) from fx;
select lives_ok($$ select save_brand_kit((select agency_a from fx), 'Nile Studio', '#112233', '#FFAA00', 'hello@nile.test', 'Thanks', null, null) $$, 'an admin saves the kit');
select results_eq($$ select display_name, primary_color, accent_color from brand_kits $$,
  $$ values ('Nile Studio'::text, '#112233'::text, '#ffaa00'::text) $$, 'colours are stored lower-case');
select lives_ok($$ select save_brand_kit((select agency_a from fx), 'Nile Studio 2', '#112233', '#ffaa00', '', '', (select agency_a::text || '/' || logo_id::text || '.png' from fx), null) $$, 'saving again updates the same row, with a logo in the agency folder');
select is((select count(*)::int from brand_kits), 1, 'one kit per agency');
select throws_ok($$ select save_brand_kit((select agency_a from fx), 'X', 'red', '#ffaa00', '', '', null, null) $$, 'P0001', 'GP:invalid_input', 'bad colour rejected');
select throws_ok($$ select save_brand_kit((select agency_a from fx), '  ', '#112233', '#ffaa00', '', '', null, null) $$, 'P0001', 'GP:invalid_input', 'blank name rejected');
select throws_ok($$ select save_brand_kit((select agency_a from fx), 'X', '#112233', '#ffaa00', '', '', (select agency_b::text || '/' || logo_id::text || '.png' from fx), null) $$, 'P0001', 'GP:invalid_input', 'a logo from another agency folder rejected');
select throws_ok($$ select save_brand_kit((select agency_a from fx), 'X', '#112233', '#ffaa00', '', '', '../x.png', null) $$, 'P0001', 'GP:invalid_input', 'a malformed logo path rejected');
select throws_ok($$ insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'x', '#000000', '#000000' from fx $$, '42501', null, 'no direct insert');
select throws_ok($$ update brand_kits set display_name = 'x' $$, '42501', null, 'no direct update');
select is((select public.brand_logo_allowed((select agency_a::text || '/' || logo_id::text || '.png' from fx))), true, 'a manager may write a logo into their agency folder');
select is((select public.brand_logo_allowed((select agency_b::text || '/' || logo_id::text || '.png' from fx))), false, 'not into another agency folder');
select tests.clear_authentication();

select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select save_brand_kit((select agency_a from fx), 'X', '#112233', '#ffaa00', '', '', null, null) $$, 'P0001', 'GP:not_allowed', 'a strategist cannot save the kit');
select is((select count(*)::int from brand_kits), 1, 'any member reads the kit');
select is((select public.brand_logo_allowed((select agency_a::text || '/' || logo_id::text || '.png' from fx))), false, 'a strategist may not write logos');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select is((select count(*)::int from brand_kits), 0, 'another agency sees nothing');
select tests.clear_authentication();

select * from finish();
rollback;
