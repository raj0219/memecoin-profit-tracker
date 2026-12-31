-- Stage 2: discovery, token state, watchlist. Run once in Supabase → SQL Editor (after stage1-onchain.sql). Safe to re-run.
alter table public.tracked_tokens add column if not exists source text not null default 'user';

create table if not exists public.tokens (
  mint text primary key,
  name text,
  symbol text,
  uri text,
  creator text,
  curve_address text,
  pool_address text,
  created_at timestamptz not null default now(),
  created_signature text,
  history_complete boolean not null default false, -- true only when the worker saw the token from its creation
  discovered_via text not null default 'stream'
);
create index if not exists tokens_created_at on public.tokens (created_at desc);

create table if not exists public.token_state (
  mint text primary key,
  venue text not null,
  creator text,
  price_sol double precision,
  mcap_sol double precision,
  progress_pct double precision,
  remaining_tokens text,
  liquidity_sol double precision,
  vq text,
  vt text,
  supply text,
  fee_bps double precision,
  complete boolean not null default false,
  quote_unsupported boolean not null default false,
  top10_pct double precision,
  creator_pct double precision,
  holders_at timestamptz,
  metrics jsonb not null default '{}'::jsonb,
  state_at timestamptz not null default now()
);

create table if not exists public.watchlist (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mint text not null,
  added_at timestamptz not null default now(),
  primary key (user_id, mint)
);

alter table public.tokens enable row level security;
alter table public.token_state enable row level security;
alter table public.watchlist enable row level security;

drop policy if exists "tokens read" on public.tokens;
create policy "tokens read" on public.tokens for select to authenticated using (true);
drop policy if exists "state read" on public.token_state;
create policy "state read" on public.token_state for select to authenticated using (true);
drop policy if exists "watch own select" on public.watchlist;
create policy "watch own select" on public.watchlist for select to authenticated using (user_id = auth.uid());
drop policy if exists "watch own insert" on public.watchlist;
create policy "watch own insert" on public.watchlist for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "watch own delete" on public.watchlist;
create policy "watch own delete" on public.watchlist for delete to authenticated using (user_id = auth.uid());
revoke all on public.tokens, public.token_state, public.watchlist from anon;

grant usage on schema public to service_role, authenticated;
grant select, insert, update, delete on public.tokens, public.token_state, public.watchlist, public.tracked_tokens to service_role;
grant select on public.tokens, public.token_state to authenticated;
grant select, insert, delete on public.watchlist to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.token_state; exception when duplicate_object then null; end;
end $$;
