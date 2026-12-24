begin;
select plan(8);

-- The account analyst ---------------------------------------------------------------
select is((select kind::text from agents where key = 'account_analyst'), 'analyst', 'the account analyst exists, of its own kind');
select is((select name_en || '|' || name_ar from agents where key = 'account_analyst'), 'Account analyst|محلل الحساب', 'named in both languages');
select ok((select a.active and a.active_version = 1 and a.max_tokens = 3000 and a.temperature = 0.2
             and a.model = (select model from agents where key = 'content_social')
           from agents a where a.key = 'account_analyst'), 'active, on the content model, with its limits');
select ok((select length(pv.body) > 1000 from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
  where a.key = 'account_analyst'), 'with an active prompt version');
select ok((select position('<account_data>' in pv.body) > 0 and position('Never invent' in pv.body) > 0
  from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
  where a.key = 'account_analyst'), 'the prompt has the injection and evidence rules');
select ok((select position('worked out by code' in pv.body) > 0 and position('how often the account posts' in pv.body) = 0 and position('which formats earn more engagement' in pv.body) = 0
  from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
  where a.key = 'account_analyst'), 'the prompt leaves the posting rate and the format ranking to code, and does not ask for them in findings');
select ok((select sort_order from agents where key = 'account_analyst') > (select sort_order from agents where key = 'content_social'), 'listed after the specialists');
select is((select count(*)::int from agents where kind = 'analyst'), 1, 'the only analyst');

select * from finish();
rollback;
