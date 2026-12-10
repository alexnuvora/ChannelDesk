-- Canonical Oracle browser queue schema; the generated migration must match this file.
create table public.oracle_browser_jobs (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 user_id uuid not null,
 request jsonb not null check (octet_length(request::text) <= 4096),
 state text not null default 'queued' check (state in ('queued','running','completed','failed','expired')),
 lease_token uuid,
 lease_until timestamptz,
 result jsonb check (octet_length(result::text) <= 1400000),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '3 minutes',
 completed_at timestamptz
);
create index oracle_browser_jobs_queue on public.oracle_browser_jobs(state,created_at);
create index oracle_browser_jobs_user_created on public.oracle_browser_jobs(user_id,created_at);
alter table public.oracle_browser_jobs enable row level security;
revoke all on public.oracle_browser_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.oracle_browser_jobs to service_role;

create function public.enqueue_oracle_browser_job(p_workspace uuid,p_user uuid,p_request jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare jid uuid;
begin
 perform pg_advisory_xact_lock(815290331);
 if jsonb_typeof(p_request) is distinct from 'object'
    or not (p_request ?& array['path','viewport','scrollY'])
    or (p_request - 'path' - 'viewport' - 'scrollY') <> '{}'::jsonb
    or coalesce(p_request->>'path','') not in ('/','/login','/groups','/planner','/connections')
    or coalesce(p_request->>'viewport','') not in ('desktop','mobile')
    or jsonb_typeof(p_request->'scrollY') is distinct from 'number'
    or coalesce(p_request->>'scrollY','') !~ '^[0-9]{1,4}(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_user and role in ('owner','admin')) then
   raise exception 'Browser access requires a workspace owner or administrator';
 end if;
 if exists(select 1 from public.oracle_browser_jobs where user_id=p_user and ((state='queued' and expires_at>now()) or (state='running' and lease_until>now()))) then
   raise exception 'An inspection is already pending';
 end if;
 if (select count(*) from public.oracle_browser_jobs where state='queued' and expires_at>now())>=5 then
   raise exception 'Browser queue is full';
 end if;
 if (select count(*) from public.oracle_browser_jobs where user_id=p_user and created_at>now()-interval '1 hour')>=12 then
   raise exception 'Hourly browser inspection limit reached';
 end if;
 insert into public.oracle_browser_jobs(workspace_id,user_id,request) values(p_workspace,p_user,p_request) returning id into jid;
 return jid;
end $$;

create function public.cleanup_oracle_browser_jobs()
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 update public.oracle_browser_jobs set result=null
 where result is not null and (completed_at<now()-interval '10 minutes'
 or not exists(select 1 from public.workspace_members m where m.workspace_id=oracle_browser_jobs.workspace_id and m.user_id=oracle_browser_jobs.user_id and m.role in ('owner','admin')));
 update public.oracle_browser_jobs set state='expired',lease_token=null,result=null,completed_at=now()
 where state in ('queued','running') and (not exists(select 1 from public.workspace_members m where m.workspace_id=oracle_browser_jobs.workspace_id and m.user_id=oracle_browser_jobs.user_id and m.role in ('owner','admin'))
 or (state='queued' and expires_at<=now()) or (state='running' and lease_until<=now()));
 delete from public.oracle_browser_jobs where created_at<now()-interval '24 hours';
end $$;

create function public.claim_oracle_browser_job()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.oracle_browser_jobs%rowtype;
begin
 perform pg_advisory_xact_lock(815290331);
 update public.oracle_browser_jobs set state='expired',lease_token=null,result=null,completed_at=now()
  where (state='queued' and expires_at<=now()) or (state='running' and lease_until<=now());
 perform public.cleanup_oracle_browser_jobs();
 if exists(select 1 from public.oracle_browser_jobs where state='running') then return null; end if;
 select * into j from public.oracle_browser_jobs q
 where q.state='queued' and q.expires_at>now()
   and exists(select 1 from public.workspace_members m where m.workspace_id=q.workspace_id and m.user_id=q.user_id and m.role in ('owner','admin'))
 order by q.created_at,q.id limit 1 for update skip locked;
 if not found then return null; end if;
 update public.oracle_browser_jobs set state='running',lease_token=gen_random_uuid(),lease_until=now()+interval '150 seconds'
 where id=j.id returning * into j;
 return jsonb_build_object('id',j.id,'leaseToken',j.lease_token,'request',j.request);
end $$;

create function public.finish_oracle_browser_job(p_id uuid,p_lease uuid,p_result jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.oracle_browser_jobs set state=case when p_result->>'ok'='true' then 'completed' else 'failed' end,
  result=p_result,completed_at=now(),lease_token=null
 where id=p_id and lease_token=p_lease and state='running' and lease_until>now()
 and exists(select 1 from public.workspace_members m where m.workspace_id=oracle_browser_jobs.workspace_id and m.user_id=oracle_browser_jobs.user_id and m.role in ('owner','admin'));
 return found;
end $$;

revoke execute on function public.enqueue_oracle_browser_job(uuid,uuid,jsonb),public.claim_oracle_browser_job(),public.cleanup_oracle_browser_jobs(),public.finish_oracle_browser_job(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.enqueue_oracle_browser_job(uuid,uuid,jsonb),public.claim_oracle_browser_job(),public.cleanup_oracle_browser_jobs(),public.finish_oracle_browser_job(uuid,uuid,jsonb) to service_role;

    or (p_request->>'scrollY')::numeric > 4000 then
   raise exception 'Invalid browser inspection request';
 end if;
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_user and role in ('owner','admin')) then
   raise exception 'Browser access requires a workspace owner or administrator';
 end if;
 if exists(select 1 from public.oracle_browser_jobs where user_id=p_user and ((state='queued' and expires_at>now()) or (state='running' and lease_until>now()))) then
   raise exception 'An inspection is already pending';
 end if;
 if (select count(*) from public.oracle_browser_jobs where state='queued' and expires_at>now())>=5 then
   raise exception 'Browser queue is full';
 end if;
 if (select count(*) from public.oracle_browser_jobs where user_id=p_user and created_at>now()-interval '1 hour')>=12 then
   raise exception 'Hourly browser inspection limit reached';
 end if;
 insert into public.oracle_browser_jobs(workspace_id,user_id,request) values(p_workspace,p_user,p_request) returning id into jid;
 return jid;
end $$;

create function public.claim_oracle_browser_job()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.oracle_browser_jobs%rowtype;
begin
 perform pg_advisory_xact_lock(815290331);
 update public.oracle_browser_jobs set state='expired',lease_token=null,result=null,completed_at=now()
  where (state='queued' and expires_at<=now()) or (state='running' and lease_until<=now());
 -- Retain only non-sensitive job metadata for the hourly quota; remove image results promptly.
 update public.oracle_browser_jobs set result=null where result is not null and completed_at<now()-interval '10 minutes';
 delete from public.oracle_browser_jobs where created_at<now()-interval '24 hours';
 if exists(select 1 from public.oracle_browser_jobs where state='running') then return null; end if;
 select * into j from public.oracle_browser_jobs q
 where q.state='queued' and q.expires_at>now()
   and exists(select 1 from public.workspace_members m where m.workspace_id=q.workspace_id and m.user_id=q.user_id and m.role in ('owner','admin'))
 order by q.created_at,q.id limit 1 for update skip locked;
 if not found then return null; end if;
 update public.oracle_browser_jobs set state='running',lease_token=gen_random_uuid(),lease_until=now()+interval '150 seconds'
 where id=j.id returning * into j;
 return jsonb_build_object('id',j.id,'leaseToken',j.lease_token,'request',j.request);
end $$;

create function public.finish_oracle_browser_job(p_id uuid,p_lease uuid,p_result jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.oracle_browser_jobs set state=case when p_result->>'ok'='true' then 'completed' else 'failed' end,
  result=p_result,completed_at=now(),lease_token=null
 where id=p_id and lease_token=p_lease and state='running' and lease_until>now()
 and exists(select 1 from public.workspace_members m where m.workspace_id=oracle_browser_jobs.workspace_id and m.user_id=oracle_browser_jobs.user_id and m.role in ('owner','admin'));
 return found;
end $$;

revoke execute on function public.enqueue_oracle_browser_job(uuid,uuid,jsonb),public.claim_oracle_browser_job(),public.cleanup_oracle_browser_jobs(),public.finish_oracle_browser_job(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.enqueue_oracle_browser_job(uuid,uuid,jsonb),public.claim_oracle_browser_job(),public.cleanup_oracle_browser_jobs(),public.finish_oracle_browser_job(uuid,uuid,jsonb) to service_role;
