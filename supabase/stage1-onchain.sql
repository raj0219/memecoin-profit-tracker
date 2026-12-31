-- Stage 1: on-chain trade stream tables. Run once in Supabase → SQL Editor. Safe to re-run.
create table if not exists public.tracked_tokens (
  mint text primary key,
  curve_address text,
  pool_address text,
  active boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.token_transactions (
  signature text not null,
  event_index int not null,
  mint text not null,
  venue text not null check (venue in ('pumpfun','pumpswap')),
  side text not null check (side in ('buy','sell')),
  wallet text,
  sol_amount numeric,
  token_amount numeric,
  price_sol numeric,
  reserves_quote numeric,
  reserves_base numeric,
  slot bigint,
  block_time timestamptz,                      -- blockchain event timestamp
  observed_at timestamptz not null default now(), -- backend processing timestamp
  status text not null default 'provisional' check (status in ('provisional','confirmed')),
  source text not null default 'solana-ws',
  primary key (signature, event_index)
);
create index if not exists token_transactions_mint_time on public.token_transactions (mint, block_time desc);

create table if not exists public.provider_health (
  provider text primary key,
  status text not null,
  last_event_at timestamptz,
  details jsonb,
  updated_at timestamptz not null default now()
);

alter table public.tracked_tokens enable row level security;
alter table public.token_transactions enable row level security;
alter table public.provider_health enable row level security;

-- Signed-in users can read the public on-chain data and ask for a token to be tracked. Only the worker (service role) writes trades/health.
drop policy if exists "tracked read" on public.tracked_tokens;
create policy "tracked read" on public.tracked_tokens for select to authenticated using (true);
drop policy if exists "tracked insert" on public.tracked_tokens;
create policy "tracked insert" on public.tracked_tokens for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "tx read" on public.token_transactions;
create policy "tx read" on public.token_transactions for select to authenticated using (true);
drop policy if exists "health read" on public.provider_health;
create policy "health read" on public.provider_health for select to authenticated using (true);
revoke all on public.tracked_tokens, public.token_transactions, public.provider_health from anon;

-- Realtime delivery to the app
do $$ begin
  begin alter publication supabase_realtime add table public.token_transactions; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.provider_health; exception when duplicate_object then null; end;
end $$;

-- Table privileges (newer Supabase projects do not grant these automatically for SQL-created tables)
grant usage on schema public to service_role, authenticated;
grant select, insert, update, delete on public.tracked_tokens, public.token_transactions, public.provider_health to service_role;
grant select on public.token_transactions, public.provider_health to authenticated;
grant select, insert on public.tracked_tokens to authenticated;
