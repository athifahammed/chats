# CHATS deployment and verification

Use `SETUP.md` as the single source of truth for the current migration order, Edge Function configuration and deployment steps. Back up the live Supabase project before applying any SQL migration.

## Recommended staging checks
- Login using both existing accounts and verify session persistence.
- Send and receive text, image, video and voice messages.
- Test reply navigation, edit, delete and reactions.
- Test typing and seen indicators.
- Set, change and remove nicknames; verify the conversation event and Activity feed.
- Clear a chat for one account and confirm the other account's message history remains intact.
- Update profile information, theme and privacy settings.
- Trigger and acknowledge an alert; separately confirm Resend email delivery.
- Open two independent browser sessions, revoke other devices, and verify the second client signs out.
- Test the admin OTP flow and password changes at the 6- and 72-character boundaries.

## Existing limitations that remain
- The `chat-files` bucket is public in the supplied schema. Anyone holding a media URL may be able to retrieve that object. Making media private requires a coordinated signed-URL migration for historical messages and profile images.
- Deleting a message hides its media reference but does not currently delete the corresponding Storage object.
- An already-issued access JWT may remain valid until expiry. The current browser logout-generation poll is not a strict server-side RLS session gate.
- Live integration testing must be completed against the deployed Supabase project and Resend configuration before production release.
