# Private messaging app

Mobile-first private messaging app using the existing Supabase Auth and database. The sign-in screen is Google-inspired but uses the app's existing Supabase email/password accounts, not Google OAuth.

See [SETUP.md](SETUP.md) before deploying. Apply the additive SQL migrations, configure the optional secure email Edge Function, disable public sign-ups, and test with both existing accounts. Never place a Supabase service-role key or email-provider API key in frontend files.
