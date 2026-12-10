-- Service-only, short-lived encrypted transport for a human-controlled Facebook login.
create table public.facebook_setup_sessions (
 id uuid primary key,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 user_id uuid not null,
 state text not null check(state in ('queued','running','ready','saved','failed','revoked','expired')),
 seq integer not null default 0 check(seq between 0 and 500),
 kind text check(kind in ('start','step','save')),
 wrapped_key text check(wrapped_key is null or length(wrapped_key)=512),
 command text check(command is null or length(command)<=16000),
 frame text check(frame is null or length(frame)<=1200000),
 lease uuid,
 lease_until timestamptz,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '15 minutes',
 updated_at timestamptz not null default now()
);
alter table public.facebook_setup_sessions enable row level security;
revoke all on public.facebook_setup_sessions from public,anon,authenticated;
grant select,insert,update,delete on public.facebook_setup_sessions to service_role;
create unique index facebook_setup_one_active on public.facebook_setup_sessions ((true)) where state in ('queued','running','ready');
create index facebook_setup_owner on public.facebook_setup_sessions(user_id,workspace_id,created_at);

create function public.cleanup_facebook_setup() returns void language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 update public.facebook_setup_sessions s set state='expired',wrapped_key=null,command=null,frame=null,lease=null,kind=null,updated_at=now()
 where state in ('queued','running','ready','saved') and
 (expires_at<=now() or (state='ready' and updated_at<now()-interval '3 minutes') or (state='running' and lease_until<=now())
 or not exists(select 1 from public.workspace_members m where m.user_id=s.user_id and m.workspace_id=s.workspace_id and m.role='owner'));
 delete from public.facebook_setup_sessions where state in ('failed','expired','revoked') and updated_at<now()-interval '24 hours';
end $$;
create function public.start_facebook_setup(p_id uuid,p_workspace uuid,p_user uuid,p_wrapped text)
returns uuid language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 perform public.cleanup_facebook_setup();
 perform public.cleanup_oracle_browser_jobs();
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_user and role='owner') then raise exception 'Owner required';end if;
 if p_wrapped is null or length(p_wrapped)<>512 or p_wrapped !~ '^[A-Za-z0-9+/]+ then raise exception 'Invalid key envelope';end if;
 if exists(select 1 from public.facebook_setup_sessions where state in ('queued','running','ready')) or exists(select 1 from public.oracle_browser_jobs where state='running') then raise exception 'Browser busy';end if;
 if (select count(*) from public.facebook_setup_sessions where user_id=p_user and created_at>now()-interval '1 hour')>=4 then raise exception 'Setup limit reached';end if;
 -- Replacing a saved connection revokes it; the host removes its vault entry on poll.
 update public.facebook_setup_sessions set state='revoked',updated_at=now(),frame=null,command=null,wrapped_key=null,kind=null where user_id=p_user and workspace_id=p_workspace and state='saved';
 insert into public.facebook_setup_sessions(id,workspace_id,user_id,state,kind,wrapped_key) values(p_id,p_workspace,p_user,'queued','start',p_wrapped);
 return p_id;
end $$;
create function public.queue_facebook_setup_step(p_id uuid,p_workspace uuid,p_user uuid,p_seq integer,p_kind text,p_command text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 perform public.cleanup_facebook_setup();
 if p_kind not in ('step','save') or p_command is null or length(p_command)>16000 or p_command !~ '^[A-Za-z0-9+/]+={0,2}$' then return false;end if;
 update public.facebook_setup_sessions s set state='queued',seq=p_seq,kind=p_kind,command=p_command,frame=null,updated_at=now()
 where id=p_id and workspace_id=p_workspace and user_id=p_user and state='ready' and seq=p_seq-1 and p_seq between 1 and 500 and expires_at>now()
 and exists(select 1 from public.workspace_members m where m.workspace_id=s.workspace_id and m.user_id=s.user_id and m.role='owner');
 return found;
end $$;
create function public.revoke_facebook_setup(p_id uuid,p_workspace uuid,p_user uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 update public.facebook_setup_sessions s set state='revoked',wrapped_key=null,command=null,frame=null,kind=null,lease=null,updated_at=now()
 where id=p_id and workspace_id=p_workspace and user_id=p_user and state in ('queued','running','ready','saved')
 and exists(select 1 from public.workspace_members m where m.workspace_id=s.workspace_id and m.user_id=s.user_id and m.role='owner');
 return found;
end $$;
create function public.claim_facebook_setup() returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.facebook_setup_sessions%rowtype; job jsonb:=null; active_id uuid; retained jsonb;
begin
 perform pg_advisory_xact_lock(815290331);
 perform public.cleanup_facebook_setup();
 select id into active_id from public.facebook_setup_sessions where state in ('queued','running','ready') limit 1;
 select coalesce(jsonb_agg(id),'[]'::jsonb) into retained from public.facebook_setup_sessions where state='saved' and expires_at>now();
 select * into j from public.facebook_setup_sessions where state='queued' and expires_at>now() limit 1 for update;
 if found then
  update public.facebook_setup_sessions set state='running',lease=gen_random_uuid(),lease_until=now()+interval '60 seconds',wrapped_key=null,command=null,updated_at=now() where id=j.id returning lease into j.lease;
  job=jsonb_build_object('id',j.id,'workspace',j.workspace_id,'owner',j.user_id,'seq',j.seq,'kind',j.kind,'wrappedKey',j.wrapped_key,'command',j.command,'lease',j.lease,'expiresAt',j.expires_at);
 end if;
 return jsonb_build_object('job',job,'activeId',active_id,'retained',retained);
end $$;
create function public.finish_facebook_setup(p_id uuid,p_lease uuid,p_seq integer,p_state text,p_frame text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 if p_state not in ('ready','saved','failed') or (p_state='ready' and (p_frame is null or length(p_frame)>1200000 or p_frame !~ '^[A-Za-z0-9+/]+={0,2}$')) or (p_state<>'ready' and p_frame is not null) then return false;end if;
 update public.facebook_setup_sessions s set state=p_state,frame=p_frame,lease=null,lease_until=null,kind=null,updated_at=now(),expires_at=case when p_state='saved' then now()+interval '24 hours' else expires_at end
 where id=p_id and state='running' and lease=p_lease and seq=p_seq and lease_until>now() and expires_at>now()
 and (p_state<>'saved' or kind='save')
 and exists(select 1 from public.workspace_members m where m.workspace_id=s.workspace_id and m.user_id=s.user_id and m.role='owner');
 return found;
end $$;
-- The existing public browser must not start during the private setup on the 1 GiB host.
create or replace function public.claim_oracle_browser_job()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.oracle_browser_jobs%rowtype;
begin
 perform pg_advisory_xact_lock(815290331);
 perform public.cleanup_oracle_browser_jobs();
 perform public.cleanup_facebook_setup();
 if exists(select 1 from public.facebook_setup_sessions where state in ('queued','running','ready')) or exists(select 1 from public.oracle_browser_jobs where state='running') then return null; end if;
 select * into j from public.oracle_browser_jobs q where q.state='queued' and q.expires_at>now()
 and exists(select 1 from public.workspace_members m where m.workspace_id=q.workspace_id and m.user_id=q.user_id and m.role in ('owner','admin'))
 order by q.created_at,q.id limit 1 for update skip locked;
 if not found then return null;end if;
 update public.oracle_browser_jobs set state='running',lease_token=gen_random_uuid(),lease_until=now()+interval '150 seconds' where id=j.id returning * into j;
 return jsonb_build_object('id',j.id,'leaseToken',j.lease_token,'request',j.request);
end $$;
revoke execute on function public.cleanup_facebook_setup(),public.start_facebook_setup(uuid,uuid,uuid,text),public.queue_facebook_setup_step(uuid,uuid,uuid,integer,text,text),public.revoke_facebook_setup(uuid,uuid,uuid),public.claim_facebook_setup(),public.finish_facebook_setup(uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.cleanup_facebook_setup(),public.start_facebook_setup(uuid,uuid,uuid,text),public.queue_facebook_setup_step(uuid,uuid,uuid,integer,text,text),public.revoke_facebook_setup(uuid,uuid,uuid),public.claim_facebook_setup(),public.finish_facebook_setup(uuid,uuid,integer,text,text) to service_role;
 then raise exception 'Invalid key envelope';end if;
 if exists(select 1 from public.facebook_setup_sessions where state in ('queued','running','ready')) or exists(select 1 from public.oracle_browser_jobs where state='running') then raise exception 'Browser busy';end if;
 if (select count(*) from public.facebook_setup_sessions where user_id=p_user and created_at>now()-interval '1 hour')>=4 then raise exception 'Setup limit reached';end if;
 -- Replacing a saved connection revokes it; the host removes its vault entry on poll.
 update public.facebook_setup_sessions set state='revoked',updated_at=now(),frame=null,command=null,wrapped_key=null,kind=null where user_id=p_user and workspace_id=p_workspace and state='saved';
 insert into public.facebook_setup_sessions(id,workspace_id,user_id,state,kind,wrapped_key) values(p_id,p_workspace,p_user,'queued','start',p_wrapped);
 return p_id;
end $$;
create function public.queue_facebook_setup_step(p_id uuid,p_workspace uuid,p_user uuid,p_seq integer,p_kind text,p_command text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 perform public.cleanup_facebook_setup();
 if p_kind not in ('step','save') or p_command is null or length(p_command)>16000 or p_command !~ '^[A-Za-z0-9+/]+={0,2}$' then return false;end if;
 update public.facebook_setup_sessions s set state='queued',seq=p_seq,kind=p_kind,command=p_command,frame=null,updated_at=now()
 where id=p_id and workspace_id=p_workspace and user_id=p_user and state='ready' and seq=p_seq-1 and p_seq between 1 and 500 and expires_at>now()
 and exists(select 1 from public.workspace_members m where m.workspace_id=s.workspace_id and m.user_id=s.user_id and m.role='owner');
 return found;
end $$;
create function public.revoke_facebook_setup(p_id uuid,p_workspace uuid,p_user uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 update public.facebook_setup_sessions s set state='revoked',wrapped_key=null,command=null,frame=null,kind=null,lease=null,updated_at=now()
 where id=p_id and workspace_id=p_workspace and user_id=p_user and state in ('queued','running','ready','saved')
 and exists(select 1 from public.workspace_members m where m.workspace_id=s.workspace_id and m.user_id=s.user_id and m.role='owner');
 return found;
end $$;
create function public.claim_facebook_setup() returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.facebook_setup_sessions%rowtype; job jsonb:=null; active_id uuid; retained jsonb;
begin
 perform pg_advisory_xact_lock(815290331);
 perform public.cleanup_facebook_setup();
 select id into active_id from public.facebook_setup_sessions where state in ('queued','running','ready') limit 1;
 select coalesce(jsonb_agg(id),'[]'::jsonb) into retained from public.facebook_setup_sessions where state='saved' and expires_at>now();
 select * into j from public.facebook_setup_sessions where state='queued' and expires_at>now() limit 1 for update;
 if found then
  update public.facebook_setup_sessions set state='running',lease=gen_random_uuid(),lease_until=now()+interval '60 seconds',wrapped_key=null,command=null,updated_at=now() where id=j.id returning lease into j.lease;
  job=jsonb_build_object('id',j.id,'workspace',j.workspace_id,'owner',j.user_id,'seq',j.seq,'kind',j.kind,'wrappedKey',j.wrapped_key,'command',j.command,'lease',j.lease,'expiresAt',j.expires_at);
 end if;
 return jsonb_build_object('job',job,'activeId',active_id,'retained',retained);
end $$;
create function public.finish_facebook_setup(p_id uuid,p_lease uuid,p_seq integer,p_state text,p_frame text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(815290331);
 if p_state not in ('ready','saved','failed') or (p_state='ready' and (p_frame is null or length(p_frame)>1200000 or p_frame !~ '^[A-Za-z0-9+/]+={0,2}$')) or (p_state<>'ready' and p_frame is not null) then return false;end if;
 update public.facebook_setup_sessions s set state=p_state,frame=p_frame,lease=null,lease_until=null,kind=null,updated_at=now(),expires_at=case when p_state='saved' then now()+interval '24 hours' else expires_at end
 where id=p_id and state='running' and lease=p_lease and seq=p_seq and lease_until>now() and expires_at>now()
 and (p_state<>'saved' or kind='save')
 and exists(select 1 from public.workspace_members m where m.workspace_id=s.workspace_id and m.user_id=s.user_id and m.role='owner');
 return found;
end $$;
-- The existing public browser must not start during the private setup on the 1 GiB host.
create or replace function public.claim_oracle_browser_job()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.oracle_browser_jobs%rowtype;
begin
 perform pg_advisory_xact_lock(815290331);
 perform public.cleanup_oracle_browser_jobs();
 perform public.cleanup_facebook_setup();
 if exists(select 1 from public.facebook_setup_sessions where state in ('queued','running','ready')) or exists(select 1 from public.oracle_browser_jobs where state='running') then return null; end if;
 select * into j from public.oracle_browser_jobs q where q.state='queued' and q.expires_at>now()
 and exists(select 1 from public.workspace_members m where m.workspace_id=q.workspace_id and m.user_id=q.user_id and m.role in ('owner','admin'))
 order by q.created_at,q.id limit 1 for update skip locked;
 if not found then return null;end if;
 update public.oracle_browser_jobs set state='running',lease_token=gen_random_uuid(),lease_until=now()+interval '150 seconds' where id=j.id returning * into j;
 return jsonb_build_object('id',j.id,'leaseToken',j.lease_token,'request',j.request);
end $$;
revoke execute on function public.cleanup_facebook_setup(),public.start_facebook_setup(uuid,uuid,uuid,text),public.queue_facebook_setup_step(uuid,uuid,uuid,integer,text,text),public.revoke_facebook_setup(uuid,uuid,uuid),public.claim_facebook_setup(),public.finish_facebook_setup(uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.cleanup_facebook_setup(),public.start_facebook_setup(uuid,uuid,uuid,text),public.queue_facebook_setup_step(uuid,uuid,uuid,integer,text,text),public.revoke_facebook_setup(uuid,uuid,uuid),public.claim_facebook_setup(),public.finish_facebook_setup(uuid,uuid,integer,text,text) to service_role;
