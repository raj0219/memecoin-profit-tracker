-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Each signed-in user can read and write ONLY their own rows (row-level security).

create table if not exists public.user_data (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  kind       text        not null check (kind in ('tabs', 'highs', 'history', 'wallet')),
  value      jsonb       not null check (pg_column_size(value) < 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

alter table public.user_data enable row level security;

drop policy if exists "own select" on public.user_data;
drop policy if exists "own insert" on public.user_data;
drop policy if exists "own update" on public.user_data;
drop policy if exists "own delete" on public.user_data;

create policy "own select" on public.user_data for select to authenticated using (auth.uid() = user_id);
create policy "own insert" on public.user_data for insert to authenticated with check (auth.uid() = user_id);
create policy "own update" on public.user_data for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own delete" on public.user_data for delete to authenticated using (auth.uid() = user_id);

-- Nobody who is not signed in can touch the table at all.
revoke all on public.user_data from anon;
grant select, insert, update, delete on public.user_data to authenticated;
