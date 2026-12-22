begin;
select plan(95);

create temp table fx as select
  tests.create_user('po-owner@x.com') as owner_a,
  tests.create_user('po-strat@x.com') as strat_a,
  tests.create_user('po-other@x.com') as strat_other,
  tests.create_user('po-viewer@x.com') as viewer_a,
  tests.create_user('po-support@x.com') as support,
  tests.create_user('po-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000e1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000e2001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000eca01'::uuid as client_a,
  '00000000-0000-0000-0000-0000000ecb01'::uuid as client_b;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, strat_other, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a, agency_a, 'Sahel Dental', owner_a from fx union all
  select client_b, agency_b, 'B', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a, strat_a, agency_a from fx union all
  select client_a, viewer_a, agency_a from fx;
insert into platform_admins(user_id) select support from fx;
create temp table p(id uuid);
grant all on p to authenticated, anon;

-- Creating -------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
insert into p select create_post((select client_a from fx), 'instagram', 'en', '{"topic":"Launch","caption_en":"Hello"}', null, null);
select is(
  (select status || '|' || revision || '|' || edit_version || '|' || agency_id || '|' || created_by from posts),
  (select 'draft|0|1|' || agency_a || '|' || strat_a from fx),
  'an editor creates a draft');

-- Content shape --------------------------------------------------------------
select lives_ok($$ select save_post((select id from p), 1, (
    select jsonb_object_agg(k, 'x') from unnest(array['topic','category','pillar','format','cta','sound','visual_direction','aspect_ratio','image_prompt']
      || (select array_agg(part || '_' || l) from unnest(array['on_screen','caption','hashtags','script','title','meta_description','slug','focus_keyword','body','pinned_comment']) part
          cross join unnest(array['ar','en']) l)) k)) $$, 'every known key is accepted');
select throws_ok($$ select save_post((select id from p), 2, '{"mood":"x"}') $$, 'P0001', 'GP:invalid_input', 'an unknown key is refused');
select throws_ok($$ select save_post((select id from p), 2, '{"topic":5}') $$, 'P0001', 'GP:invalid_input', 'a number value is refused');
select throws_ok($$ select save_post((select id from p), 2, '{"caption_social_en":"x"}') $$, 'P0001', 'GP:invalid_input', 'a legacy social caption is refused');
select throws_ok($$ select save_post((select id from p), 2, '{"caption_linkedin_ar":"x"}') $$, 'P0001', 'GP:invalid_input', 'a legacy LinkedIn caption is refused');
select throws_ok($$ select save_post((select id from p), 2, '["topic"]') $$, 'P0001', 'GP:invalid_input', 'content must be an object');
select throws_ok($$ select save_post((select id from p), 2, jsonb_build_object('body_en', repeat('x', 200000))) $$, 'P0001', 'GP:invalid_input', 'content is at most 200,000 bytes');
select throws_ok($$ select save_post((select id from p), 2, null) $$, 'P0001', 'GP:invalid_input', 'content is required');
select throws_ok($$ select create_post((select client_a from fx), 'instagram', 'en', '{"mood":"x"}', null, null) $$, 'P0001', 'GP:invalid_input', 'creating checks the content too');
select throws_ok($$ select create_post((select client_a from fx), 'myspace', 'en', '{}', null, null) $$, 'P0001', 'GP:invalid_input', 'an unknown channel is refused');
select throws_ok($$ select create_post((select client_a from fx), 'instagram', 'fr', '{}', null, null) $$, 'P0001', 'GP:invalid_input', 'an unknown language is refused');
select throws_ok($$ select create_post((select client_a from fx), 'instagram', 'en', '{}', null, '10:00') $$, 'P0001', 'GP:invalid_input', 'a time needs a date');
select throws_ok($$ select schedule_post((select id from p), null, '10:00') $$, 'P0001', 'GP:invalid_input', 'also when scheduling');

-- Two saves from the same edit -----------------------------------------------
select is(save_post((select id from p), 2, '{"topic":"First"}'), 3, 'a save returns the new edit version');
select throws_ok($$ select save_post((select id from p), 2, '{"topic":"Second"}') $$, 'P0001', 'GP:post_conflict', 'a second save from the same base conflicts');
select throws_ok($$ select save_post((select id from p), null, '{"topic":"Second"}') $$, 'P0001', 'GP:post_conflict', 'so does a save with no base');
select is((select content ->> 'topic' from posts), 'First', 'the first text stays');

-- No direct writes -----------------------------------------------------------
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ update posts set status = 'posted' $$, '42501', null, 'an owner cannot update the status directly');
select throws_ok($$ insert into posts(agency_id, client_id, channel, language, content, status) select agency_a, client_a, 'x', 'en', '{}', 'posted' from fx $$, '42501', null, 'nor insert a post');
select throws_ok($$ delete from posts $$, '42501', null, 'nor delete one');
select throws_ok($$ select private.lock_post((select id from p)) $$, '42501', null, 'the lock helper is not callable');

-- Internal review ------------------------------------------------------------
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select approve_internal((select id from p), 3) $$, 'P0001', 'GP:not_allowed', 'a strategist cannot approve internally, even a draft');
select lives_ok($$ select submit_for_review((select id from p)) $$, 'an editor submits a draft');
select is((select status from posts), 'internal_review', 'it waits for review');
select throws_ok($$ select submit_for_review((select id from p)) $$, 'P0001', 'GP:post_locked', 'it cannot be submitted twice');
select throws_ok($$ select approve_internal((select id from p), 3) $$, 'P0001', 'GP:not_allowed', 'a strategist cannot approve internally');
select is(save_post((select id from p), 3, '{"topic":"Late change"}'), 4, 'a post in review can still be edited');
select is((select status from posts), 'internal_review', 'and stays in review');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select approve_internal((select id from p), 3) $$, 'P0001', 'GP:post_conflict', 'approving an edit the reviewer did not see conflicts');
select lives_ok($$ select approve_internal((select id from p), 4) $$, 'a manager approves');
select is((select status || '|' || edit_version from posts), 'ready|4', 'it is ready');
select throws_ok($$ select approve_internal((select id from p), 4) $$, 'P0001', 'GP:post_locked', 'only a post in review is approved');
select lives_ok($$ select return_to_draft((select id from p)) $$, 'a ready post returns to draft');
select is((select status from posts), 'draft', 'it is a draft');
select throws_ok($$ select return_to_draft((select id from p)) $$, 'P0001', 'GP:post_locked', 'a draft cannot be returned');
select lives_ok($$ select submit_for_review((select id from p)) $$, 'submitted again');
select lives_ok($$ select return_to_draft((select id from p)) $$, 'a post in review returns to draft');
select lives_ok($$ select submit_for_review((select id from p)) $$, 'submitted once more');
select lives_ok($$ select approve_internal((select id from p), 4) $$, 'approved once more');
select is(save_post((select id from p), 4, '{"topic":"After review"}'), 5, 'a ready post can be edited');
select is((select status from posts), 'draft', 'and becomes a draft again');

-- Only an approved post can be posted -----------------------------------------
select throws_ok($$ select mark_posted((select id from p)) $$, 'P0001', 'GP:not_approved', 'a draft cannot be posted');
select tests.clear_authentication();
update posts set status = 'internal_review';
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select mark_posted((select id from p)) $$, 'P0001', 'GP:not_approved', 'nor a post in internal review');
select tests.clear_authentication();
update posts set status = 'ready';
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select mark_posted((select id from p)) $$, 'P0001', 'GP:not_approved', 'nor a ready post');
select tests.clear_authentication();
update posts set status = 'with_client', revision = 1;
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select mark_posted((select id from p)) $$, 'P0001', 'GP:not_approved', 'nor a post with the client');
select throws_ok($$ select save_post((select id from p), 5, '{"topic":"x"}') $$, 'P0001', 'GP:post_locked', 'a post with the client cannot be edited');
select lives_ok($$ select schedule_post((select id from p), '2027-01-04', '18:30') $$, 'but it can be scheduled');
select is((select status || '|' || edit_version || '|' || scheduled_on || '|' || scheduled_time from posts), 'with_client|5|2027-01-04|18:30:00', 'status and edit version unchanged');
select throws_ok($$ select return_to_draft((select id from p)) $$, 'P0001', 'GP:post_locked', 'or taken back to draft');
select tests.clear_authentication();
update posts set status = 'changes_requested';
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select mark_posted((select id from p)) $$, 'P0001', 'GP:not_approved', 'nor a post with changes requested');
select is(save_post((select id from p), 5, '{"topic":"Changed"}'), 6, 'it can be edited');
select is((select status from posts), 'changes_requested', 'and keeps its status');
select lives_ok($$ select submit_for_review((select id from p)) $$, 'and submitted for review');
select tests.clear_authentication();
update posts set status = 'approved';
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select schedule_post((select id from p), '2027-01-05', null) $$, 'an approved post can be rescheduled');
select is((select status from posts), 'approved', 'and stays approved');
select is(save_post((select id from p), 6, '{"topic":"Edited"}'), 7, 'an approved post can be edited');
select is((select status from posts), 'draft', 'which makes it a draft');
select tests.clear_authentication();
update posts set status = 'approved';
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select unmark_posted((select id from p)) $$, 'P0001', 'GP:post_locked', 'only a posted post is unmarked');
select lives_ok($$ select mark_posted((select id from p)) $$, 'an approved post is marked as posted');
select is((select status from posts where posted_at = now()), 'posted', 'with the time');
select throws_ok($$ select mark_posted((select id from p)) $$, 'P0001', 'GP:not_approved', 'nor a posted post again');
select throws_ok($$ select save_post((select id from p), 7, '{}') $$, 'P0001', 'GP:post_locked', 'a posted post cannot be edited');
select throws_ok($$ select schedule_post((select id from p), '2027-01-06', null) $$, 'P0001', 'GP:post_locked', 'or rescheduled');
select throws_ok($$ select return_to_draft((select id from p)) $$, 'P0001', 'GP:post_locked', 'or returned to draft');
select lives_ok($$ select unmark_posted((select id from p)) $$, 'it is unmarked');
select is((select count(*)::int from posts where status = 'approved' and posted_at is null), 1, 'and approved again');

-- Taking an approval away ------------------------------------------------------
select lives_ok($$ select return_to_draft((select id from p)) $$, 'an approved post returns to draft');
select is((select status || '|' || edit_version from posts), 'draft|8', 'in a new edit version');
select throws_ok($$ select mark_posted((select id from p)) $$, 'P0001', 'GP:not_approved', 'a page that still shows it as approved cannot mark it as posted');
select throws_ok($$ select save_post((select id from p), 7, '{"topic":"Stale"}') $$, 'P0001', 'GP:post_conflict', 'or save over it');

-- Comments --------------------------------------------------------------------
select lives_ok($$ select add_post_comment((select id from p), '  Looks good  ') $$, 'an editor comments');
select is((select body from work_comments), 'Looks good', 'trimmed');
select throws_ok($$ select add_post_comment((select id from p), '   ') $$, 'P0001', 'GP:invalid_input', 'a comment is not blank');
select throws_ok($$ select add_post_comment((select id from p), repeat('x', 4001)) $$, 'P0001', 'GP:invalid_input', 'nor longer than 4000');
select throws_ok($$ insert into work_comments(agency_id, client_id, post_id, body) select agency_a, client_a, (select id from p), 'x' from fx $$, '42501', null, 'no direct comment');

-- A sent post is kept
select throws_ok($$ select delete_post((select id from p)) $$, 'P0001', 'GP:post_locked', 'a post that was sent cannot be deleted');
select tests.clear_authentication();

-- Readers without edit rights --------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select is((select count(*)::int from posts) + (select count(*)::int from work_comments), 2, 'a viewer reads posts and comments');
select throws_ok($$ select create_post((select client_a from fx), 'instagram', 'en', '{}', null, null) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot create');
select throws_ok($$ select save_post((select id from p), 7, '{}') $$, 'P0001', 'GP:not_allowed', 'or save');
select throws_ok($$ select add_post_comment((select id from p), 'x') $$, 'P0001', 'GP:not_allowed', 'or comment');
select throws_ok($$ select mark_posted((select id from p)) $$, 'P0001', 'GP:not_allowed', 'or mark as posted');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select grant_support_access((select client_a from fx), 24) from fx;
select tests.clear_authentication();
select tests.authenticate_as(support) from fx;
select is((select count(*)::int from posts) + (select count(*)::int from work_comments), 2, 'support reads posts and comments');
select throws_ok($$ select add_post_comment((select id from p), 'x') $$, 'P0001', 'GP:not_allowed', 'support cannot write');
select tests.clear_authentication();

select tests.authenticate_as(strat_other) from fx;
select is((select count(*)::int from posts) + (select count(*)::int from work_comments), 0, 'an unassigned strategist reads nothing');
select throws_ok($$ select schedule_post((select id from p), null, null) $$, 'P0001', 'GP:not_allowed', 'and cannot write');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is((select count(*)::int from posts) + (select count(*)::int from work_comments), 0, 'another agency reads nothing');
select throws_ok($$ select create_post((select client_a from fx), 'instagram', 'en', '{}', null, null) $$, 'P0001', 'GP:not_allowed', 'cannot create for this client');
select throws_ok($$ select delete_post((select id from p)) $$, 'P0001', 'GP:not_allowed', 'cannot delete its post');
select throws_ok($$ select delete_post(gen_random_uuid()) $$, 'P0001', 'GP:not_allowed', 'an unknown post looks the same');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select * from posts $$, '42501', null, 'anon has no access');
select throws_ok($$ select mark_posted((select id from p)) $$, '42501', null, 'and cannot call the functions');
select tests.clear_authentication();

-- Deleting and the audit log ----------------------------------------------------
update posts set revision = 0;
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select delete_post((select id from p)) $$, 'a post never sent is deleted');
select is((select count(*)::int from posts) + (select count(*)::int from work_comments), 0, 'with its comments');
select tests.clear_authentication();
select results_eq(
  $$ select action, count(*)::int from audit_events where action like 'post.%' and agency_id = (select agency_a from fx) group by action order by action $$,
  $$ values ('post.created', 1), ('post.deleted', 1), ('post.posted', 1), ('post.returned', 3), ('post.review_approved', 2), ('post.review_requested', 4), ('post.unposted', 1) $$,
  'every status action is audited');

select * from finish();
rollback;
