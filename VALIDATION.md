# CHATS validation record

Validation performed against the supplied project source and the updated working copy.

## Passed local static checks
- `node --check` passed for all six frontend JavaScript files (`app.js`, `config.js`, `features.js`, `stage-a.js`, `ui.js`, `wa.js`).
- `node --check` passed for the inline JavaScript extracted from `admin.html`.
- HTML inspection found no duplicate element IDs in `index.html` or `admin.html`.
- All local script and stylesheet references in the HTML resolve to files included in this project.
- CSS parsing found no stylesheet parse errors in the project CSS files.
- Static JavaScript selector inspection found no references to missing static element IDs.
- SQL source inspection found no `DELETE`, `TRUNCATE`, or `DROP TABLE` statements in the supplied or added migrations. Existing data tables and storage objects are not intentionally deleted by these changes.

## Not verified in this environment
- Browser-driven interaction tests could not be run because the execution environment blocked local browser navigation.
- SQL migrations were not applied to the live Supabase project; schema compatibility must be confirmed against the actual deployed schema.
- Existing-account authentication and session persistence were not tested with the real Supabase Auth service.
- Message delivery, Realtime, image/video/voice upload and playback were not tested against live Storage and database policies.
- The `chats-notify` and `chats-admin` Edge Functions were not deployed or exercised against Resend.
- Remote sign-out was not tested with two authenticated browser sessions. Supabase refresh-token revocation and the browser logout-generation check must be validated after deployment.

## Known existing security / product constraints
- The supplied `supabase-schema.sql` configures the `chat-files` bucket as public. Anyone holding a media URL may be able to retrieve that object. This was not changed because converting an existing public bucket to private requires a coordinated migration to signed URLs for all historical messages and profile images; changing only the bucket would break existing media.
- Already-issued Supabase access JWTs may remain valid until expiry even after refresh-session revocation. The client logout-generation poll is a user-interface/session safety mechanism, not a full server-side RLS session gate.
- Resend email delivery requires valid deployed Edge Function secrets and a verified sender domain.

This record distinguishes local source checks from integrations that require the live deployment. Do not interpret the passed static checks as a claim that external services have been tested.
