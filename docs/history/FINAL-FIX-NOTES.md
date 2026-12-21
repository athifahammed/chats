# CHATS final targeted fixes

- Device logout no longer increments the account-wide `profiles.logout_token`, which was causing the current browser to invalidate itself.
- Other device rows are marked `signed_out_at`; active device view filters revoked rows.
- Remote browser checks its own `user_devices` row and signs out locally only when that row is revoked.
- Supabase `auth.signOut({scope:"others"})` is called to revoke other refresh sessions while preserving the current local session.
- Theme selector is limited to Light and Dark. Per-chat color palette no longer overrides the global palette.
- Login accepts `paathu` via the account's existing legacy auth email mapping; rejects `pathu` and direct `pathuu` alias.
- Added compact dialog, alert-row and device-row styling with reduced-motion support.

## Important deployment note
The app uses existing `user_devices` columns from `device-session-logout-migration.sql`. If that migration has not already been run, run it once in Supabase SQL Editor. No account/message/storage rows are deleted by this update.

## Verification
JavaScript syntax checked with `node --check` for `js/app.js`, `js/features.js`, and `js/stage-a.js`. A live Supabase two-browser session test cannot be performed from this build environment; verify with two separate browser profiles before production deployment.
