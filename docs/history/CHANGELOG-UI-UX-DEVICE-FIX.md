# CHATS — relaxed UI/UX and device-session repair

## Interface
- Added a consistent global back control in the app header and Escape-key handling for open pages, sheets, and media viewers.
- Refined the floating three-item Chats / Activity / Profile navigation; it uses clean outline icons, a soft active state, and hides on the mobile chat screen.
- Added calmer spacing, rounded message and activity surfaces, responsive notification cards, and reduced-motion support.
- Toasts now appear as compact in-app notices near the bottom instead of full-width banners at the top.
- Added smooth, subtle transitions for messages, sheets, media, navigation, and theme changes.
- The profile theme selector now offers coordinated Sage, Ocean, Lavender, Rose, and Sand palettes in light and dark modes. The selected palette applies across panels, inputs, message bubbles, voice notes, timestamps, status text, nickname notices, and image/video frames.
- Existing per-chat palette and wallpaper choices remain available.

## Device logout repair
- Device records now use a persistent per-browser client ID, not just a browser-name string.
- Device history distinguishes This device, Active now, Offline, and Signed out.
- Active devices update their last-seen timestamp every 30 seconds.
- Log out other devices increments the account logout generation, marks other device records signed out, and revokes other Supabase sessions while keeping the current session connected.
- Other open clients detect the changed generation and sign out locally.

## Required Supabase step
Run `device-session-logout-migration.sql` in the Supabase SQL Editor before using the repaired device history / remote logout. This safely upgrades the earlier `user_devices` table and adds `client_id`, `last_seen`, and `signed_out_at`.

The admin password update endpoint in `supabase/functions/chats-admin/index.ts` accepts 6–72 characters. Supabase Authentication's project-level minimum password length must also be set to 6 if normal password changes/sign-ins are expected to accept 6-character passwords.
