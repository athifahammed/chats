-- Run once. Adds one table; nothing is deleted. Only the Edge Function (service role) can touch it.
create table if not exists public.admin_otps (
  id bigint generated always as identity primary key,
  code_hash text not null, expires_at timestamptz not null,
  attempts int not null default 0, used boolean not null default false,
  created_at timestamptz not null default now());
alter table public.admin_otps enable row level security;
revoke all on public.admin_otps from anon, authenticated;
