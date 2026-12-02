-- Reports can be downloaded as files the website builds on the spot (a PowerPoint deck, a content
-- calendar spreadsheet). A file leaves the app like a share link does, so the same rules apply and
-- the database applies them: blocked reports never, an override when QA did not pass (audited), and
-- the brand kit for the deck, which carries it. Every download is audited.

create function public.authorize_report_download(_run uuid, _version int, _format text, _appendices boolean, _override boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _latest int; _meta jsonb;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.result, r.qa_verdict into _r from public.runs r where r.id = _run;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _format is null or _format not in ('pptx', 'xlsx') then raise exception 'GP:invalid_input'; end if;
  if _r.result is null or _r.qa_verdict is null then raise exception 'GP:invalid_input'; end if;
  if _r.qa_verdict = 'blocked' then raise exception 'GP:share_blocked'; end if;
  if _r.qa_verdict <> 'pass' and coalesce(_override, false) is not true then raise exception 'GP:share_needs_override'; end if;
  select coalesce(max(version), 1) into _latest from public.report_versions where run_id = _run;
  if _version is null or _version < 1 or _version > _latest then raise exception 'GP:invalid_input'; end if;
  if _format = 'pptx' and not exists (select 1 from public.brand_kits k where k.agency_id = _r.agency_id) then
    raise exception 'GP:brand_kit_missing';
  end if;
  _meta := jsonb_build_object('format', _format, 'version', _version, 'qa_override', _r.qa_verdict <> 'pass', 'appendices', coalesce(_appendices, false));
  perform private.log_audit(_r.agency_id, 'report.downloaded', 'run', _run::text, _meta);
  if _r.qa_verdict <> 'pass' then
    perform private.log_audit(_r.agency_id, 'report.qa_override', 'run', _run::text, jsonb_build_object('format', _format, 'qa_verdict', _r.qa_verdict));
  end if;
end $$;
revoke execute on function public.authorize_report_download(uuid, int, text, boolean, boolean) from public, anon;
grant execute on function public.authorize_report_download(uuid, int, text, boolean, boolean) to authenticated;
