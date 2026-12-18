# CHATS — production source audit and update notes

This project remains a lightweight static frontend backed by the existing Supabase project. The update retains the existing Auth, profiles, messages, Storage bucket, notification and nickname flows; it does not replace the backend or delete conversation data.

## Application modules
- `js/app.js`: authentication, profiles, conversations, message CRUD, media uploads, notifications and settings.
- `js/features.js`: reply/edit controls, typing broadcasts, reactions, voice recording/playback, alert history and device tracking.
- `js/ui.js`: shared icon helpers, in-app sheets/toasts, message actions, media interactions and voice capture.
- `js/wa.js`: chat list filtering/pinning, nickname history, message metadata and activity-feed additions.
- `js/stage-a.js`: global palettes, navigation, media viewer and theme initialization.
- `css/production-polish.css`: final responsive, accessible visual layer using the central theme variables.

## Important fixes in this build
- Added the missing `chat_clears` migration. The existing application queried this table when loading and clearing a chat, but the supplied SQL files did not create it.
- Added the `revoke_other_devices(current_client_id)` database function. It atomically increments the account logout generation and marks other registered device rows as signed out.
- The browser now distinguishes the database logout marker from Supabase refresh-session revocation and does not report confirmed token revocation when Supabase returns an error.
- Replaced feature-level browser alert usage with the existing in-app toast system and fixed the action-sheet backdrop dismissal.
- Added an accessible login password visibility control and frontend 6–72 character validation on the admin password editor; server-side validation remains authoritative.
- Added a final theme-aware responsive style layer, including a floating three-item navigation pill, safe-area spacing, focus states and reduced-motion handling.

## Required backend work
Apply the SQL migrations in the exact order in `SETUP.md`. Deploy the `chats-notify` and `chats-admin` Edge Functions with their documented secrets. Disable public sign-ups in Supabase Auth.

## Verification boundary
JavaScript syntax and static source checks can be run locally. Live Supabase authentication, media storage, Resend delivery, database migrations and two-browser remote logout require the configured Supabase project and two authenticated browser sessions. Do not treat the static checks as proof of those external integrations.
