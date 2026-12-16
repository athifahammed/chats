# Setup (test on a copy before replacing the live app)
1. Back up your database.
2. Supabase SQL Editor: run full-features-migration.sql (after the older SQL files).
3. Supabase Auth settings: turn OFF new user sign-ups. Your two accounts keep working.
4. Email: deploy supabase/functions/chats-notify and set RESEND_API_KEY / MAIL_FROM (see SETUP.md).
5. Deploy the files over HTTPS (needed for the microphone).

# Test with both accounts
Login email, send/reply/react/edit/delete, voice, typing, seen, gallery, nickname notice, ALERT + acknowledge, bio, password, logout.

# Known limits
- The chat-files bucket is public: anyone who has a file link can open it.
- Delete hides the message in the app but does not remove the file from storage.
- The device list is a login history; "Log out other devices" signs out all other sessions.
