# CHATS — UI/UX, functionality and device-session update

## Interface
- Refined the three-item Chats / Activity / Profile navigation into a floating pill with outline icons, a restrained active state and mobile safe-area spacing.
- Kept the navigation available while a conversation is open on mobile.
- Added a final responsive style layer for message widths, media sizing, settings surfaces, focus visibility and reduced-motion preferences.
- Centralized component styling around the theme variables populated by the existing palette system. The ten Sage, Ocean, Lavender, Rose and Sand light/dark palettes remain available.
- Added a CHATS-branded login password visibility control.
- Improved the in-app action-sheet dismissal and replaced the feature-level native alert call with an in-app toast.

## Device logout
- Added a database function that atomically advances `profiles.logout_token` and marks every other registered device row as signed out.
- The browser requests Supabase `signOut({ scope: "others" })` separately and reports when that refresh-session revocation could not be confirmed.
- Already-open clients use the logout-generation check and sign out locally on their next security poll.
- This is not a claim that an already-issued JWT is immediately rejected by every Supabase endpoint. Strict immediate server-side invalidation requires session-aware RLS on every protected table and storage policy, plus live multi-session testing.

## Missing dependency repaired
- Added `chat-clears-migration.sql` because the supplied frontend reads and writes `public.chat_clears`, but the uploaded SQL migrations did not create that table.

## Deployment
Use the exact migration sequence in `SETUP.md`. Back up the live Supabase database before applying migrations and test with both existing accounts before replacing the deployed frontend.
