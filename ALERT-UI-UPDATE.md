# CHATS alert UI and email-link update

This update replaces the emergency-alert browser confirm/alert popups with a dialog rendered inside the CHATS webpage. After sending, the dialog reports whether the email was confirmed and displays the destination returned by the Edge Function.

The notification email now includes an **Open CHATS** button. The frontend sends its current HTTPS page URL (`window.location.href`) to the function; the function validates the URL scheme and adds it to both the HTML and plain-text email.

## Deploy
1. Upload the updated frontend files to the existing GitHub Pages repository (keep your existing `js/config.js` values).
2. Deploy the included function from the project root: `supabase functions deploy chats-notify`.
3. Keep the existing Supabase secrets: `RESEND_API_KEY`, `ALERT_EMAIL`, and `MAIL_FROM`. No new secret is required.
4. Test one alert. A successful response should be HTTP 200 with `{ "ok": true, "to": "..." }`.

The email link points to the exact page URL where the alert was triggered. If that URL requires login, the recipient will need to sign in before viewing the chat.
