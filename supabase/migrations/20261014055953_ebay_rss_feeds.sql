create table public.ebay_feeds (
 id uuid primary key, workspace_id uuid not null references public.workspaces(id) on delete cascade,
 name text not null check(length(name) between 1 and 80), config jsonb not null,
 share_token text not null unique, items jsonb not null default '[]'::jsonb check(jsonb_typeof(items)='array'),
 refreshed_at timestamptz, attempted_at timestamptz not null default 'epoch', last_error text,
 created_at timestamptz not null default now()
);
create index ebay_feeds_workspace_idx on public.ebay_feeds(workspace_id);
alter table public.ebay_feeds enable row level security;
revoke all on public.ebay_feeds from public,anon,authenticated;
grant select on public.ebay_feeds to authenticated;
grant all on public.ebay_feeds to service_role;
create policy ebay_feed_workspace_read on public.ebay_feeds for select to authenticated using (
 exists(select 1 from public.workspace_members m where m.workspace_id=ebay_feeds.workspace_id and m.user_id=(select auth.uid()))
);
