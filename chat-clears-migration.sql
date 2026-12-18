-- CHATS: per-user chat clearing history. Additive only; never deletes messages.
create table if not exists public.chat_clears (
  user_id uuid not null references auth.users(id) on delete cascade,
  other_user_id uuid not null references auth.users(id) on delete cascade,
  cleared_at timestamptz not null default now(),
  primary key (user_id, other_user_id),
  constraint chat_clears_distinct_users check (user_id <> other_user_id)
);

alter table public.chat_clears enable row level security;
drop policy if exists chat_clears_select_own on public.chat_clears;
create policy chat_clears_select_own on public.chat_clears
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists chat_clears_insert_own on public.chat_clears;
create policy chat_clears_insert_own on public.chat_clears
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists chat_clears_update_own on public.chat_clears;
create policy chat_clears_update_own on public.chat_clears
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists chat_clears_delete_own on public.chat_clears;
create policy chat_clears_delete_own on public.chat_clears
  for delete to authenticated using (auth.uid() = user_id);
