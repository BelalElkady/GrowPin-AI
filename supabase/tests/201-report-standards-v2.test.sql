begin;
select plan(4);

select is((select count(*)::int from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
            where a.key in ('strategy', 'paid_media', 'crm_automation', 'commercial', 'seo', 'content_social', 'b2b_sales', 'analytics', 'cro', 'creative', 'director_consolidate')
              and position('--- REPORT STANDARDS v2 ---' in pv.body) > 0), 11, 'the ten specialists and the consolidation carry the v2 standards in their active prompt');
select is((select count(*)::int from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
            where a.key in ('strategy', 'paid_media', 'crm_automation', 'commercial', 'seo', 'content_social', 'b2b_sales', 'analytics', 'cro', 'creative', 'director_consolidate')
              and position('--- REPORT STANDARDS v1 ---' in pv.body) > 0), 11, 'and still carry v1, which they build on');
select is((select active_version from agents where key = 'strategy'), 3, 'it is a new version on top of v2');
select is((select count(*)::int from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
            where a.key in ('director_plan', 'qa_reviewer', 'digest') and position('REPORT STANDARDS' in pv.body) > 0), 0, 'the planner, QA and digest prompts are untouched');

select * from finish();
rollback;
