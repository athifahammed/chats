# Private messaging app

Mobile-first private messaging app using the existing Supabase Auth and database. The sign-in screen uses CHATS branding and the existing Supabase email/password accounts; it does not use Google OAuth or public registration.

See [SETUP.md](SETUP.md) before deploying. Apply the additive SQL migrations, configure the optional secure email Edge Function, disable public sign-ups, and test with both existing accounts. Never place a Supabase service-role key or email-provider API key in frontend files.


## UI/UX and device session update
This build adds the floating pill navigation, context-aware back navigation, coordinated application themes, and a device-session revocation path. Read the verification limits in `VALIDATION.md` and `SETUP.md` before production deployment. Before testing, apply the additive SQL migrations in the exact order in `SETUP.md`. That includes the `chat-clears-migration.sql` dependency and the device-session RPC. See `SETUP.md` for deployment requirements and known remote-session limitations.
