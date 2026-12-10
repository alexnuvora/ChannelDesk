-- Read-only verification: no user records, credentials or tokens are emitted.
do $$
declare t text;
begin
 if to_regclass('public.ebay_feeds') is null then raise exception 'eBay feed migration missing';end if;
 if not exists(select 1 from pg_class where oid='public.ebay_feeds'::regclass and relrowsecurity) or has_table_privilege('anon','public.ebay_feeds','select') or has_table_privilege('authenticated','public.ebay_feeds','insert') then raise exception 'eBay feeds must be workspace isolated and server managed';end if;
 if has_function_privilege('authenticated','public.claim_image_publication(uuid,uuid,uuid,uuid,jsonb,text,text)','execute') then raise exception 'Immediate publication claims must be server only';end if;
 if to_regprocedure('public.exchange_mcp_oauth_code(text,text,text,text,text,text,text)') is null then raise exception 'OAuth exchange migration missing'; end if;
 if to_regprocedure('public.rotate_mcp_oauth_token(text,text,text,text,text,text)') is null then raise exception 'OAuth refresh migration missing'; end if;
 if has_function_privilege('anon','public.exchange_mcp_oauth_code(text,text,text,text,text,text,text)','execute') or has_function_privilege('authenticated','public.exchange_mcp_oauth_code(text,text,text,text,text,text,text)','execute') then raise exception 'OAuth exchange must be server-only'; end if;
 if has_function_privilege('authenticated','public.issue_mcp_oauth_code(text,text,text,text,text,text,timestamptz)','execute') then raise exception 'Legacy grant issuance must be disabled'; end if;
 if has_column_privilege('authenticated','public.social_connections','token_ciphertext','select') then raise exception 'Channel token column is exposed'; end if;
 if not has_function_privilege('service_role','public.claim_youtube_publication(uuid,uuid,uuid,jsonb,text,text)','execute') then raise exception 'Publishing RPC grant missing'; end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('workspaces','workspace_members','social_connections','media_assets','publications','publication_targets','publication_media','audit_events','mcp_oauth_codes','mcp_oauth_tokens') and not c.relrowsecurity) then raise exception 'RLS must be enabled'; end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='social_connections' and qual like '%social_connections.workspace_id%') then raise exception 'Connection workspace predicate missing'; end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='publications' and qual like '%publications.workspace_id%') then raise exception 'Publication workspace predicate missing'; end if;
 foreach t in array array['content_templates','approval_requests','inbox_threads','analytics_snapshots','competitors','smart_links','automation_flows','saved_reports'] loop
  if not exists(select 1 from pg_policies where schemaname='public' and tablename=t and policyname='workspace members read' and qual like '%'||t||'.workspace_id%') then raise exception 'Workspace predicate missing: %',t;end if;
  if not has_table_privilege('service_role','public.'||t,'select,insert,update,delete') then raise exception 'Server grant missing: %',t;end if;
 end loop;
 if has_table_privilege('authenticated','public.approval_requests','update') or has_table_privilege('authenticated','public.analytics_snapshots','insert') then raise exception 'Provider/approval writes must be server controlled';end if;
 if has_function_privilege('authenticated','public.schedule_planner_publication(uuid,uuid,uuid,uuid,jsonb,timestamptz,text,text)','execute') or has_function_privilege('anon','public.consume_scheduler_ticket(text)','execute') then raise exception 'Planner functions must be server only';end if;
 if not exists(select 1 from pg_class where oid='public.scheduler_tickets'::regclass and relrowsecurity) then raise exception 'Scheduler tickets need RLS';end if;
 if to_regclass('public.oracle_browser_jobs') is null then raise exception 'Oracle browser queue migration missing'; end if;
 if not exists(select 1 from pg_class where oid='public.oracle_browser_jobs'::regclass and relrowsecurity) then raise exception 'Oracle browser queue must use RLS';end if;
 foreach t in array array['anon','authenticated'] loop
  if has_table_privilege(t,'public.oracle_browser_jobs','select,insert,update,delete') or has_function_privilege(t,'public.enqueue_oracle_browser_job(uuid,uuid,jsonb)','execute') or has_function_privilege(t,'public.claim_oracle_browser_job()','execute') or has_function_privilege(t,'public.cleanup_oracle_browser_jobs()','execute') or has_function_privilege(t,'public.finish_oracle_browser_job(uuid,uuid,jsonb)','execute') then raise exception 'Browser queue must remain server-only';end if;
 end loop;
 if not has_table_privilege('service_role','public.oracle_browser_jobs','select,insert,update,delete') or not has_function_privilege('service_role','public.enqueue_oracle_browser_job(uuid,uuid,jsonb)','execute') or not has_function_privilege('service_role','public.claim_oracle_browser_job()','execute') or not has_function_privilege('service_role','public.finish_oracle_browser_job(uuid,uuid,jsonb)','execute') or not has_function_privilege('service_role','public.cleanup_oracle_browser_jobs()','execute') then raise exception 'Oracle browser server grants missing';end if;
 if not exists(select 1 from pg_class where oid='public.facebook_setup_sessions'::regclass and relrowsecurity) then raise exception 'Private setup must have RLS';end if;
 foreach t in array array['anon','authenticated'] loop
  if has_table_privilege(t,'public.facebook_setup_sessions','select,insert,update,delete') or has_function_privilege(t,'public.start_facebook_setup(uuid,uuid,uuid,text)','execute') or has_function_privilege(t,'public.claim_facebook_setup()','execute') or has_function_privilege(t,'public.queue_facebook_setup_step(uuid,uuid,uuid,integer,text,text)','execute') or has_function_privilege(t,'public.finish_facebook_setup(uuid,uuid,integer,text,text)','execute') or has_function_privilege(t,'public.revoke_facebook_setup(uuid,uuid,uuid)','execute') or has_function_privilege(t,'public.cleanup_facebook_setup()','execute') then raise exception 'Facebook setup queue must be server only';end if;
 end loop;
 if not has_table_privilege('service_role','public.facebook_setup_sessions','select,insert,update,delete') or not has_function_privilege('service_role','public.claim_facebook_setup()','execute') then raise exception 'Private setup service grants missing';end if;
end $$;
select 'ChannelDesk schema and access checks passed' as verification;
