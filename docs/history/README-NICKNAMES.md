# Nickname feature

1. Back up your current Supabase project.
2. Open Supabase Dashboard → SQL Editor.
3. Run `nickname-feature-migration.sql`. It creates two new tables and policies; it does not delete or alter existing chat data.
4. Deploy this project to a staging branch/site and test with both existing accounts.

In a conversation, tap the small pencil button in the header to set, change, or remove the nickname. Nicknames are scoped to the setter and the other account. A change creates a chat activity event.

Note: the event is stored in `chat_nickname_events`; this first UI implementation displays the event immediately to the person who made the change. A subsequent realtime notification listener is needed to display the same event live to the other account without refreshing.
