-- Health tab (steps): daily step totals, a step goal history, and personal keys for the iPhone Shortcut.
-- Safe to run more than once. Nothing here is ever sent anywhere: rows belong to one user (RLS).

-- 1. Daily steps. The app only READS these. Writes come from our API (service key): the Shortcut and the history import.
create table if not exists public.health_daily (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  date       date not null,
  steps      int  not null check (steps between 0 and 200000),
  source     text not null default 'shortcut' check (source in ('shortcut', 'import')),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.health_daily enable row level security;
drop policy if exists own_read on public.health_daily;
create policy own_read on public.health_daily for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists own_delete on public.health_daily;
create policy own_delete on public.health_daily for delete to authenticated using (user_id = (select auth.uid()));
revoke insert, update on public.health_daily from authenticated, anon;

-- 2. Step goal history: a goal applies from its date onwards, so old months keep the goal they had.
--    No row = the default goal of 10,000 for all history.
create table if not exists public.health_goals (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  from_date  date not null,
  steps_goal int  not null check (steps_goal between 1 and 100000),
  primary key (user_id, from_date)
);
alter table public.health_goals enable row level security;
drop policy if exists own_all on public.health_goals;
create policy own_all on public.health_goals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 3. Personal keys for the Shortcut. Only a SHA-256 hash is stored (the key itself is shown once, in the app).
--    A key can do one thing: post step totals to /api/health/steps.
create table if not exists public.health_keys (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  key_hash     text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  label        text not null default 'iPhone Shortcut' check (char_length(label) between 1 and 40),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists health_keys_user_idx on public.health_keys (user_id);
alter table public.health_keys enable row level security;
drop policy if exists own_read on public.health_keys;
create policy own_read on public.health_keys for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists own_insert on public.health_keys;
create policy own_insert on public.health_keys for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists own_update on public.health_keys;
create policy own_update on public.health_keys for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- The app may only revoke a key. It can never edit the hash, the owner or "last used".
revoke update on public.health_keys from authenticated, anon;
grant update (revoked_at) on public.health_keys to authenticated;

-- At most 5 active keys per person.
create or replace function public.health_keys_cap() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.health_keys where user_id = new.user_id and revoked_at is null) >= 5 then
    raise exception 'TOO_MANY_KEYS';
  end if;
  return new;
end $$;
revoke all on function public.health_keys_cap() from public, anon, authenticated;
drop trigger if exists health_keys_cap on public.health_keys;
create trigger health_keys_cap before insert on public.health_keys for each row execute function public.health_keys_cap();
