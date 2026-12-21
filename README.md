# CHATS v2

A private two-person messaging app: static HTML/CSS/JS on the front, Supabase (Postgres, Auth, Realtime, Storage, Edge Functions) on the back. No build step.

- **Deploy / upgrade:** see [DEPLOYMENT.md](DEPLOYMENT.md)
- **What was tested and how:** see [TESTING.md](TESTING.md)

## Project layout

```
index.html                 the app (sign-in + chat + activity + profile)
admin.html                 password-reset admin page (unchanged)
manifest.webmanifest       install-to-home-screen metadata
assets/                    icons
css/app.css                the whole design system (light + dark)
js/config.js               Supabase URL + publishable key (public values only)
js/vendor/                 supabase-js 2.120.1 (bundled, so no CDN is needed)
js/main.js                 boot, session restore, navigation, logout
js/auth.js                 Google-style one-screen sign-in
js/chat.js                 inbox, conversation, composer, message actions, realtime
js/media.js                uploads, signed links, voice recorder and player
js/activity.js             notifications, emergency alerts
js/profile.js              profile, settings, theme, change password
js/devices.js              device registry, remote sign-out, session checks
js/ui.js                   popups, sheets, menus, toasts, banners, media viewer
js/core.js                 shared helpers, icons, state
supabase/migrations/       the single v2 migration (safe to re-run)
supabase/functions/        chats-auth, chats-notify, chats-admin, _shared
supabase/legacy-sql/       the old SQL files, kept for reference only
docs/history/              the old notes, kept for reference only
```

## What was wrong in the old version (root causes)

| Problem | Root cause | Fix |
|---|---|---|
| `paathu` login failing / wrong-account logins | The username was hard-coded to `pathuu@…`, and a second auth user `paathu@…` existed. Different files appended the domain differently. | One table, `app_accounts`, maps each login username to exactly one auth user. The `chats-auth` function resolves usernames on the server. Aliases (`pathu`, `pathuu`, full e-mails) are rejected. |
| Random logouts / "logged out on this device too" | Devices were polled for a shared `logout_token`; signing out another device bumped the token for every device of the user. | Real server-side revocation: each device row holds its own Supabase session id. Signing a device out deletes that session in `auth.sessions`; every policy checks the session still exists. The current device is never touched. |
| Duplicate device rows | Devices were keyed by name. | Rows are keyed by a per-browser id and the previous session of the same browser is replaced. |
| Anyone signed in could read all profiles; any participant could hard-delete messages | Over-broad RLS policies. | Members-only RLS. Clients can no longer UPDATE or DELETE messages directly; edits, deletes, reactions and read receipts go through checked database functions. |
| Media bucket public; anyone signed in could overwrite files | `chat-files` was public with open write policies. | New private `chat-media` bucket, per-user folders, signed links. `chat-files` made private; old media still opens through signed links. |
| View-once could be bypassed | Limits were enforced only in the browser. | `open_media` counts views in the database and issues a 60-second grant. After the last view the file cannot be signed again. |
| "E-mail sent" shown even when it failed | The UI reported success before the provider answered. | The function checks Resend's delivery status and stores it. The UI shows "delivered", "accepted, not confirmed yet", or the exact failure reason. |
| Browser `alert()` / `confirm()` / `prompt()` popups, overlapping dialogs | Several layered patch files. | One popup system, one popup at a time, keyboard and screen-reader support. |
| Four CSS files and four JS files patching each other | Incremental patches. | Rewritten as one module per feature. |

## Features

**Sign-in.** Google-style single screen with CHATS branding: username, password and a Sign in button, inline errors for each field, loading bar. If a start-up problem occurs, the page explains it after 12 seconds instead of loading forever. Only the two accounts in `app_accounts` can sign in. Lock-out after 8 wrong passwords in 15 minutes. Session restored on reload. E-mail on every new sign-in (if e-mail is configured).

**Chat.** Realtime messages with optimistic sending and retry, sent / delivered / seen ticks, unread counts and "New messages" divider, last-message previews, typing indicator, online / last seen, reply (swipe or menu), edit, delete for me / for everyone, reactions (quick bar, full picker, double-click heart), copy, forward, native share where the browser supports it, multi-select (copy / forward / delete), drafts kept per device, paging of older messages, day separators, links, jumbo emoji, empty states and loading skeletons.

**Media and voice.** Photos and videos (picker, paste or drag-and-drop) with caption, progress ring, retry and cancel. Full-screen viewer with zoom (pinch, wheel, double-tap, buttons) and pan, swipe down to close, video controls. Voice messages with live waveform while recording, real waveform on playback, play / pause / seek / 1x-1.5x-2x. Each photo, video or voice message can be sent as **Keep in chat**, **View once** or **View twice**, enforced by the database. The sender sees when it was opened.

**Profile and settings.** Instagram-style profile (picture, name, @username, bio, shared-media grid), edit profile, Light / Dark theme for the whole app (saved to the account), privacy (online status, read receipts, typing), notifications (banners, sound, browser notifications), nickname for your partner, change password (checks the current one, can sign out other devices), devices, log out.

**Devices.** List of signed-in devices with device name, browser, OS and last active, "This device" marked, sign out one device, sign out all other devices. The removed device is signed out within seconds and told why. A new sign-in shows a banner on your other devices.

**Notifications and emergency alert.** In-app notification list (new sign-in, nickname changes, alerts, security), live badge, banners. Emergency button in the chat header and on the Activity page: the partner gets an urgent in-app alert immediately and an e-mail goes to `ALERT_EMAIL` with a link to the app. The result is shown in the page with the destination address only after delivery is confirmed. The partner can reply "I'm checking in", which the sender sees.

**Nicknames.** Set or remove a nickname for your partner from the chat menu or settings. Shown everywhere (inbox, header, notifications), synced live, and the partner is notified.

## Removed on purpose

- Per-chat colour palettes and chat themes (you asked for Light and Dark only).
- Pinned messages and message filters from the patch layer: half-working and not in the requested scope.
- `logout_token` polling (caused the random logouts; replaced by real session revocation).
- The client-side `log_login` function (anyone could write fake login rows; the server writes them now).

## Known limits

- No push notifications while the app is closed: notifications arrive while a tab is open (browser notifications work for background tabs). True push needs a service worker and a push service.
- View-once stops re-opening, downloading and saving. It cannot stop a screenshot or a camera pointed at the screen. No web app can.
- E-mail needs a Resend domain you have verified.
