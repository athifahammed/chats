# CHATS UI rebuild — build notes

This build applies a substantial responsive UI redesign to the existing application while retaining its current Supabase client, authentication flow, message handlers, media upload code, nickname handlers, notification queries, and profile/settings handlers.

## What is included in this build
- White, Instagram-DM-inspired visual system for inbox, conversation, activity and profile/settings screens.
- Mobile-first layout: inbox list and conversation become separate full-screen views on narrow screens; opening a conversation uses the existing `chat-open` state; the existing Back control returns to the inbox.
- Responsive desktop two-pane inbox/conversation layout.
- Updated message composer, navigation, activity list, alert control and profile settings styling.
- Existing Google-inspired credential form remains the authentication gate; no Google OAuth is used.

## Important feature status
This is a UI rebuild over the existing app, not a claim that every proposed feature is implemented. Existing project functions are retained. Voice notes, message reactions, editing/forwarding, device-session management, robust screenshot detection, and production email delivery are not implemented by this CSS/UI build. Login/emergency email requires a deployed and verified Edge Function plus an email provider configuration. Apply only migrations that have been reviewed against the live schema, and test with both existing accounts first.

## Local testing
Run from a local web server (not `file://`) so Supabase auth redirects and browser APIs behave correctly. Keep `js/config.js` public anon/publishable key only; never put a service-role key or email-provider secret in frontend files.


## December 18 UI and device-session update
- Added a universal back control in the app header. It closes overlays/viewers first, then returns from Profile/Activity/chat views.
- Replaced the full-width bottom navigation with a floating rounded pill inspired by the supplied reference.
- Expanded each chat palette to include page/panel/input surfaces, text, muted metadata, message bubbles, voice notes, accent controls and media frames.
- Added `device-session-logout-migration.sql`. Apply it in Supabase before using the device manager. The profile `logout_token` is polled by active clients; changing it signs out other devices. Supabase `signOut({scope:"others"})` is also invoked to revoke other refresh sessions.
