begin;
select plan(5);

select is((select count(*)::int from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
            where a.key in ('strategy', 'paid_media', 'crm_automation', 'commercial', 'seo', 'content_social', 'b2b_sales', 'analytics', 'cro', 'creative', 'director_consolidate')
              and position('--- REPORT STANDARDS v1 ---' in pv.body) > 0), 11, 'the ten specialists and the consolidation carry the report standards in their active prompt');
select is((select count(*)::int from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
            where a.key in ('director_plan', 'qa_reviewer', 'digest') and position('REPORT STANDARDS' in pv.body) > 0), 0, 'the planner, QA and digest prompts are untouched');
select ok((select active_version from agents where key = 'strategy') >= 2, 'it is a new version');
select ok((select body from prompt_versions where agent_key = 'strategy' and version = 1) not like '%REPORT STANDARDS%', 'and version 1 is still there, unchanged, for rollback');
select ok((select body from prompt_versions where agent_key = 'strategy' and version = 2) like (select left(body, 200) from prompt_versions where agent_key = 'strategy' and version = 1) || '%', 'the new version keeps the original prompt text');

select * from finish();
rollback;
