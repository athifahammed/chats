# Nickname feature

1. Back up your current Supabase project.
2. Open Supabase Dashboard → SQL Editor.
3. Run `nickname-feature-migration.sql` before `app-notifications-migration.sql`.
4. Deploy the frontend and test with both existing accounts.

In a conversation, use the pencil button in the header to set, change, or remove the nickname. Nicknames are scoped to the account setting the nickname and the other account. Changes are stored in `chat_nickname_events`; the activity migration mirrors recipient events into `app_notifications`, and the app listens for those updates.

The app also displays the nickname event history inside the conversation. If the event or activity feed is unavailable, verify that both SQL migrations have been applied in the documented order.
