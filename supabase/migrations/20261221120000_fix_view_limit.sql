-- CHATS v2 fix: the old schema had messages.view_limit NOT NULL DEFAULT 0
-- (0 = normal message). CHATS v2 uses NULL for a normal message, so every
-- text message and every normal photo/video/voice insert failed.
-- Undo: update public.messages set view_limit = 0 where view_limit is null;
--       alter table public.messages alter column view_limit set default 0, alter column view_limit set not null;
begin;
alter table public.messages drop constraint if exists messages_view_limit_check;
alter table public.messages alter column view_limit drop not null;
alter table public.messages alter column view_limit drop default;
update public.messages set view_limit = null where view_limit = 0;
alter table public.messages add constraint messages_view_limit_check
  check (view_limit is null or view_limit in (1, 2));
commit;
