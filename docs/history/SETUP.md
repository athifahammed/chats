# CHATS refresh — setup and deployment

This is a separate, additive refresh built from the supplied `chats-main.zip` and the nickname-feature project. It does not replace the live GitHub site or delete existing messages.

## Included in this build
- Mobile-first green/white messaging layout and bottom navigation: Messages, Activity, Profile.
- Google-inspired sign-in appearance with all visible CHATS branding removed from the sign-in screen. This is **not** Google OAuth; existing Supabase email/password authentication is used.
- Existing conversation, text messaging, photo/video upload, profile/settings, theme controls and nickname implementation retained.
- Nickname activity is mirrored into the Activity feed after applying the migrations.
- Universal back navigation and a floating rounded bottom tab bar.
- Coordinated per-chat palettes that recolor app surfaces, message bubbles, voice notes, timestamps, nickname notices and media borders.
- Device-session invalidation: “Log out other devices” revokes other Supabase sessions and makes already-open clients sign out on their next security check.
- Emergency alert button writes an alert to Supabase; a database trigger creates an in-app activity notification for the other profile.
- Supabase Edge Function source for login and emergency-alert email notifications to `athifahammed2008@gmail.com`.

## 1. Keep the existing backend
`js/config.js` still points at the Supabase project from the uploaded source. Do not replace its publishable key with a service-role key. Keep your existing `profiles`, `messages`, storage buckets and policies.

## 2. Run SQL migrations
In Supabase Dashboard → SQL Editor, run these files in order:
1. `nickname-feature-migration.sql` (if not already applied; safe to run again)
2. `app-notifications-migration.sql`
3. `device-session-logout-migration.sql` (required for device history and remote sign-out)

The migrations create additional nickname/activity/alert tables and triggers. They do not drop or rewrite existing message records.

## 3. Configure email (one-time setup)
Email cannot be sent directly from a static browser app securely. Deploy the Edge Function in `supabase/functions/chats-notify/index.ts` using the Supabase CLI or Dashboard. Configure these function secrets:
- `RESEND_API_KEY` — Resend API key
- `ALERT_EMAIL` — `athifahammed2008@gmail.com`
- `MAIL_FROM` — a sender address on a domain verified with Resend (Resend may restrict free testing to the account owner's verified address until a domain is verified)

The function uses the caller's Supabase session and keeps the Resend key and service-role key server-side. Without the function and provider secrets, login/alert emails are **not sent**; the app logs the configuration issue and keeps normal messaging available.

## 5. Restrict accounts
In Supabase → Authentication → Settings, disable public sign-ups. Hiding the signup UI is not security by itself. Keep only the two intended user accounts and review RLS policies on all existing tables. The browser app cannot safely enforce an exact two-user allowlist on its own.

## 6. Test before publishing
- Test both existing accounts on a staging copy of the static site.
- Verify text, photo and video messages and existing history.
- Verify nickname set/change/remove and Activity feed.
- Trigger an alert and confirm the other account sees it in Activity.
- Configure and test the email function before relying on login/emergency emails.
- Only after all checks pass, publish these files to GitHub Pages.

## Device-session behavior and limitations
- The device manager lists browsers/devices that have logged in and provides a **Log out other devices** action.
- Supabase revokes other refresh sessions, and the `logout_token` migration/poll makes already-open clients sign out shortly afterward.
- This build does not offer a separate revoke button for one specific device; the action signs out all other sessions while keeping the current device connected.
- Browser screenshot detection is not reliably available on the web, so screenshot alerts cannot be guaranteed.
