-- CHATS: per-browser device tracking and remote logout generation.
-- Run once in Supabase SQL Editor.
alter table public.profiles
  add column if not exists logout_token bigint not null default 0;

create table if not exists public.user_devices (
  user_id uuid not null references auth.users(id) on delete cascade,
  device text not null,
  client_id text not null,
  last_login timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  signed_out_at timestamptz,
  primary key (user_id, client_id)
);

-- Upgrade the earlier (user_id, device) table without losing its history.
alter table public.user_devices add column if not exists client_id text;
alter table public.user_devices add column if not exists last_seen timestamptz not null default now();
alter table public.user_devices add column if not exists signed_out_at timestamptz;
update public.user_devices
set client_id = coalesce(client_id, md5(user_id::text || ':' || device)),
    last_seen = coalesce(last_seen, last_login)
where client_id is null;

do $$
declare pk_name text;
begin
  select conname into pk_name
  from pg_constraint
  where conrelid = 'public.user_devices'::regclass and contype = 'p';
  if pk_name is not null then
    execute format('alter table public.user_devices drop constraint %I', pk_name);
  end if;
  alter table public.user_devices
    alter column client_id set not null;
  alter table public.user_devices
    add constraint user_devices_pkey primary key (user_id, client_id);
end $$;

alter table public.user_devices enable row level security;
drop policy if exists own_devices on public.user_devices;
create policy own_devices on public.user_devices
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists user_devices_user_seen_idx
  on public.user_devices(user_id, last_seen desc);

-- Atomically mark every other browser as revoked and advance the account token.
-- The authenticated user can affect only their own sessions.
create or replace function public.revoke_other_devices(current_client_id text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  next_token bigint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if current_client_id is null or length(current_client_id) < 8 or length(current_client_id) > 128 then
    raise exception 'Invalid current device identifier';
  end if;

  update public.profiles
     set logout_token = coalesce(logout_token, 0) + 1
   where id = auth.uid()
   returning logout_token into next_token;

  if next_token is null then
    raise exception 'Account profile not found';
  end if;

  update public.user_devices
     set signed_out_at = now()
   where user_id = auth.uid()
     and client_id <> current_client_id
     and signed_out_at is null;

  return next_token;
end;
$$;

revoke all on function public.revoke_other_devices(text) from public, anon;
grant execute on function public.revoke_other_devices(text) to authenticated;
