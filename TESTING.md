# CHATS v2: test report

## How it was tested

The live project could not be reached from the build machine, so the full stack was run locally and the real app was driven in real browsers:

- **Database:** a local Supabase stack (Postgres 17, Auth, Realtime, Storage, Edge Runtime) built to look like your live project: the old SQL files run in their original order, then `pathuu@…` (paathu, the real account), `athif@…`, a duplicate `paathu@…` account, 130 old messages, an old image stored the old (public URL) way and an old nickname.
- **Migration:** `20261221000000_chats_v2.sql` applied on top, twice, with no errors. It picked the real paathu account (not the duplicate) and athif.
- **Edge Functions:** served by the Supabase Edge Runtime. E-mail went to a stand-in for the Resend API that can answer "delivered", "rejected: domain not verified" or "sent, not yet delivered", so success and failure paths were both exercised.
- **Browsers:** Google Chrome driven by Playwright, with three separate sessions at the same time: paathu on a desktop (1280×820), athif on an iPhone-sized touch screen (390×844), and paathu again as "Edge on Windows" for device tests. Fake microphone and camera for voice recording.
- The whole run starts from a fresh copy of the old database each time.

The script is in `tests/e2e.js` (it expects the local stack; it is not meant to run against production).

## Result: 32 of 32 steps passed, no browser console errors, no failed network requests

| # | Step | Result |
|---|---|---|
| 1 | Unknown username, alias (`pathuu`) and full private e-mail show "Couldn't find your CHATS account" | Pass |
| 2 | Empty and wrong password show inline errors | Pass |
| 3 | Both authorised accounts sign in | Pass |
| 4 | Session persists after refresh | Pass |
| 5 | Duplicate (non-member) account gets no data and cannot insert messages (RLS) | Pass |
| 6 | Conversation opens with old history; older messages load on scroll (130+); old image displays | Pass |
| 7 | Realtime send/receive, unread badge, delivered then seen ticks | Pass |
| 8 | Typing indicator | Pass |
| 9 | Reply through the message menu | Pass |
| 10 | Reactions add, show on the other side, toggle off | Pass |
| 11 | Edit; other side sees "edited" | Pass |
| 12 | Copy to clipboard | Pass |
| 13 | Delete for everyone | Pass |
| 14 | Forward; multi-select two messages and delete for me only (partner keeps them) | Pass |
| 15 | Photo upload with progress; partner sees it; viewer opens; double-tap zoom 250% | Pass |
| 16 | Video upload and playback with controls | Pass |
| 17 | View once: partner cannot get a file link before opening; opens once; second open refused **by the server**; sender sees "Opened" | Pass |
| 18 | View twice: exactly two opens, third refused | Pass |
| 19 | Voice message: record ~2.6 s, send, duration shown, play, seek on waveform, pause | Pass |
| 20 | Nickname: set; partner gets a live banner and notification | Pass |
| 21 | Dark theme applies to the whole app and survives reload | Pass |
| 22 | Read receipts off: partner no longer sees seen ticks | Pass |
| 23 | Edit profile name and bio; partner sees the new name | Pass |
| 24 | Emergency alert with e-mail delivered: page shows "E-mail delivered to owner@example.com"; partner gets the urgent banner and can acknowledge | Pass |
| 25 | Emergency alert with e-mail rejected: page shows "E-mail was not sent" with the reason; never claims success | Pass |
| 26 | Activity page lists notifications and alert history with e-mail status | Pass |
| 27 | Second device signs in: banner on the first device; device list shows both with browser/OS, current marked; "Sign out" on the other device signs it out within seconds and tells it why; the current device keeps working | Pass |
| 28 | A revoked session's access token is refused by the database immediately (even before it expires) | Pass |
| 29 | "Sign out all other devices" from the Edge device signs out the desktop and keeps the Edge device signed in | Pass |
| 30 | Log out signs out only this device | Pass |
| 31 | Change password: wrong current password refused; change succeeds; the new password is then accepted as the current password (and changed back) | Pass |
| 32 | Mobile layout: inbox, conversation, activity, profile (screenshots reviewed) | Pass |

Also checked: with the sign-in function missing, the page falls back to direct sign-in (still limited to the two accounts); if the app can't start, the page shows the reason after 12 seconds. All JavaScript files parse (`node --check`), the migration re-runs cleanly, and the Edge Functions answer correctly for every sign-in case.

### Bugs found by these tests and fixed

- Back-button history could jump out of the app when a menu closed and a popup opened at the same moment.
- Tapping a photo in the viewer closed the viewer instead of zooming.
- The send button was hidden while recording a voice message.
- The sender saw their own view-once photo as a normal photo instead of the view-once card.
- Expected sign-in errors and the sign-out of an already-revoked device produced console errors.

## Not tested (could not be done from here)

- **Your live Supabase project.** Not reachable from the build machine. Run DEPLOYMENT.md step 6 after deploying.
- **Real e-mail delivery through Resend.** Tested against a stand-in that answers like Resend. Real delivery depends on your Resend domain.
- **Real phones**, in particular iPhone Safari (voice recording formats differ; the app picks a supported one automatically). Tested with Chrome's iPhone-sized touch emulation.
- **Firefox.** Not available on the build machine.
- **Browser notifications permission prompt** (needs a real user click).
- **Push notifications while the app is fully closed:** not part of this app (see README "Known limits").
