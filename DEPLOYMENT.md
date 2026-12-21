# CHATS v2: setup and deployment

This guide upgrades your existing CHATS project (Supabase project `grnlccsmrbkzinrdqwua`) to v2.
It keeps every user account, message, nickname and file. Do the steps in order and do not skip the backup.

Time needed: about 20 minutes.

---

## 0. What you need

- Access to the Supabase dashboard of the project.
- The Supabase CLI (`npm i -g supabase` or `npx supabase`), logged in with `supabase login`.
- A [Resend](https://resend.com) account with a **verified sending domain** for e-mails (emergency alerts and login alerts). Without a verified domain Resend only delivers to your own Resend account address, and the app will honestly show "E-mail was not sent".
- Wherever you host the static files today (Netlify, Vercel, GitHub Pages, etc.).

---

## 1. Back up first

Dashboard → **Database → Backups** and confirm there is a recent backup, or run:

```bash
supabase db dump --linked -f backup-before-v2.sql
supabase db dump --linked --data-only -f backup-data-before-v2.sql
```

The migration never deletes messages, users, nicknames or files, but a backup costs nothing.

---

## 2. Run the database migration

1. Dashboard → **SQL Editor → New query**.
2. Paste the whole of `supabase/migrations/20261221000000_chats_v2.sql` and press **Run**.
3. The last result row says `CHATS v2 migration finished` and lists the two accounts it registered, for example:

   ```
   [{"username":"paathu","user_id":"…"}, {"username":"athif","user_id":"…"}]
   ```

The migration is safe to run more than once. It works whether or not the older SQL files (`supabase/legacy-sql/`) were run before.

Or with the CLI: `supabase link --project-ref grnlccsmrbkzinrdqwua` then `supabase db push`.

### 2a. Check the two authorised accounts

Only accounts listed in `public.app_accounts` can use CHATS. The migration fills it once:

- `paathu` = the auth user whose e-mail is `paathu@your-private-login.local` or `pathuu@your-private-login.local` and who has the most messages (this picks the real account even if a duplicate exists).
- The second account = the person paathu has messaged most. Its username is the part of its e-mail before `@`.

Check it:

```sql
select a.username, a.user_id, u.email,
       (select count(*) from messages m where m.sender_id = a.user_id) as sent
from app_accounts a join auth.users u on u.id = a.user_id;
```

If anything is wrong (for example you want the second username to be something else), fix it by hand:

```sql
-- change the second person's login username
update app_accounts set username = 'newname' where user_id = '<their user id>';

-- or register an account manually
insert into app_accounts(username, user_id) values ('paathu', '<user id>')
on conflict (username) do update set user_id = excluded.user_id;
```

Usernames are lower-case letters, digits, `.`, `_` or `-`. A duplicate auth user that is **not** in `app_accounts` cannot sign in or read any data. You can leave it, or delete it from **Authentication → Users** once you have confirmed it has no messages.

---

## 3. Deploy the Edge Functions

From the project folder (the one that contains `supabase/`):

```bash
supabase link --project-ref grnlccsmrbkzinrdqwua

supabase functions deploy chats-auth   --no-verify-jwt
supabase functions deploy chats-notify --no-verify-jwt
supabase functions deploy chats-admin  --no-verify-jwt
```

`--no-verify-jwt` is intentional: each function checks the caller itself (`chats-notify` verifies the user's session and membership; `chats-auth` is the sign-in endpoint; `chats-admin` uses its own admin secret). The `_shared` folder is bundled automatically.

### 3a. Set the secrets

Dashboard → **Edge Functions → Secrets**, or:

```bash
supabase secrets set \
  RESEND_API_KEY="re_xxxxxxxxx" \
  MAIL_FROM="CHATS <alerts@your-verified-domain.com>" \
  ALERT_EMAIL="the-address-that-gets-emergency-alerts@example.com" \
  APP_URL="https://your-chats-site.example.com" \
  ADMIN_SECRET="a-long-random-string-of-at-least-24-characters"
```

| Secret | Required | Used for |
|---|---|---|
| `RESEND_API_KEY` | yes, for e-mail | Sending alert and login e-mails |
| `MAIL_FROM` | yes, for e-mail | Sender. Must be on a domain verified in Resend |
| `ALERT_EMAIL` | yes, for e-mail | Where emergency alerts and new sign-in e-mails go |
| `APP_URL` | recommended | Link placed in e-mails. If missing, the site address the request came from is used |
| `ADMIN_SECRET` | for admin.html | Same as before |
| `ADMIN_EMAIL` | optional | Same as before (admin.html) |

`SUPABASE_URL` and the service key are provided to functions automatically. **Never** put the service key or the Resend key in any file in `js/`.

---

## 4. Auth settings (dashboard)

- **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up". CHATS never creates accounts; this stops anyone else from making one.
- Password minimum length: leave it at 6 or higher. The change-password screen requires 6 to 72 characters.
- Nothing else changes. Your existing passwords keep working.

---

## 5. Upload the website

Replace **all** the old website files with the files in this folder:

```
index.html  admin.html  manifest.webmanifest
assets/  css/  js/
```

`js/config.js` is already filled in with your project URL and publishable key (the same as before). Keep it.

Delete the old `css/style.css`, `css/features.css`, `css/wa.css`, `css/stage-a.css`, `js/app.js`, `js/features.js`, `js/wa.js`, `js/stage-a.js` from your host if they are still there. They are not used any more.

The old and the new site must not run side by side: the old site expects the `chat-files` bucket to be public, and v2 makes it private (see "Security changes" below). Update the site right after running the migration.

The app uses ES modules, so it must be served over `http(s)://`. Double-clicking `index.html` does not work; the page will say so after 12 seconds. To try it on your own computer, run `npx http-server -p 8080 -c-1` in this folder and open http://localhost:8080.

---

## 6. Test on your phone and computer

1. Open the site. You see the Google-style sign-in page.
2. Type `paathu` and the password, then press Sign in. The chat opens.
3. Sign in as the other account on another device. Send messages both ways.
4. Profile → laptop icon (top right) shows both devices. Try "Sign out" on the other device.
5. Press the red shield in the chat header to send a test emergency alert. The result window shows "E-mail delivered to …" only when Resend confirms delivery.

If the sign-in page says "CHATS needs its database update", step 2 was not run on this project.

---

## Troubleshooting

| What you see | Cause and fix |
|---|---|
| "Couldn't find your CHATS account" for a real user | The username is not in `app_accounts`. See step 2a. |
| "E-mail was not sent: The from address domain is not verified" | Verify your domain in Resend and set `MAIL_FROM` on that domain. |
| "E-mail was accepted… delivery isn't confirmed yet" | Resend accepted it but had not confirmed delivery within ~6 seconds. Activity → alert history re-checks the status. |
| "That account isn't allowed to use CHATS" | Signed in with an account not in `app_accounts` (for example the duplicate). |
| Old photos show "Media unavailable" | The file was deleted from Storage before the upgrade. Other old media keeps working through signed links. |
| Sign-in works but no login e-mails and no lock-out after wrong passwords | `chats-auth` is not deployed. The app falls back to direct sign-in (still limited to the two accounts), but deploy it for rate limiting and login e-mails. |
