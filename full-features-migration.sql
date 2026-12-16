-- Run once, AFTER the three existing SQL files. Keeps all users, messages and media.
alter table public.messages add column if not exists reply_to bigint references public.messages(id) on delete set null,
  add column if not exists edited_at timestamptz, add column if not exists deleted_at timestamptz,
  add column if not exists reactions jsonb not null default '{}';
alter table public.profiles add column if not exists bio text check (char_length(bio) <= 150);

-- Direct updates may only mark messages as read; everything else goes through the functions below.
revoke update on public.messages from anon, authenticated;
grant update (read_at) on public.messages to authenticated;

create or replace function public.edit_message(mid bigint, body text) returns void language sql security definer set search_path=public as $$
  update messages set content=body, edited_at=now() where id=mid and sender_id=auth.uid() and message_type='text' and deleted_at is null $$;
create or replace function public.delete_message(mid bigint) returns void language sql security definer set search_path=public as $$
  update messages set content='Message deleted', message_type='text', file_url=null, file_name=null, reactions='{}', deleted_at=now()
  where id=mid and sender_id=auth.uid() $$;
create or replace function public.react_message(mid bigint, emoji text) returns void language sql security definer set search_path=public as $$
  update messages set reactions = case when reactions->>auth.uid()::text = emoji then reactions - auth.uid()::text
    else reactions || jsonb_build_object(auth.uid()::text, left(emoji,8)) end
  where id=mid and auth.uid() in (sender_id,receiver_id) and deleted_at is null $$;

create table if not exists public.user_devices (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  device text not null, last_login timestamptz not null default now(), primary key (user_id, device));
alter table public.user_devices enable row level security;
drop policy if exists own_devices on public.user_devices;
create policy own_devices on public.user_devices for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);

create or replace function public.log_login(device text) returns void language sql security definer set search_path=public as $$
  insert into app_notifications(user_id,actor_id,kind,title,body) select auth.uid(),auth.uid(),'login','New login',left(device,200) where auth.uid() is not null $$;

do $$ declare t text; begin foreach t in array array['app_notifications','user_alerts'] loop
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename=t) then
    execute format('alter publication supabase_realtime add table public.%I', t); end if; end loop; end $$;
