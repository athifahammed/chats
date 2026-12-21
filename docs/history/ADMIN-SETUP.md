# Admin page setup
1. Supabase SQL Editor: run admin-migration.sql.
2. Edge Function secrets: ADMIN_SECRET (random text, 32+ characters), RESEND_API_KEY and MAIL_FROM (a sender address/domain verified in Resend). Recipient is ADMIN_EMAIL if set, otherwise ALERT_EMAIL, otherwise athifahammed2008@gmail.com. Your current project already has ALERT_EMAIL, so it can be used as the recipient.
3. Deploy: supabase functions deploy chats-admin --no-verify-jwt
4. Open https://YOUR-SITE/admin.html, press "Send code", enter the code from your email.
If email sending fails, open chats-admin → Logs. The function now logs the exact Resend rejection reason (for example, an unverified sender or invalid API key) without exposing secrets to the browser.

Limits: 1 code per minute, 5 per hour, 5 wrong tries per code, unlock lasts 15 minutes.
