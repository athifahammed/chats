const { chromium } = require('playwright-core');
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');

const URL = 'http://127.0.0.1:8080/';
const SB = 'http://127.0.0.1:54321';
const KEY = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const SHOTS = '/tmp/work/shots/';
const results = [];
const PAGES = {};
const logs = { A: [], B: [], C: [] };
const only = process.argv[2] ? process.argv[2].split(',') : null;

async function step(name, fn) {
  if (only && !only.some((o) => name.toLowerCase().includes(o))) return;
  const t = Date.now();
  try { await fn(); results.push(['PASS', name, Date.now() - t]); console.log('PASS', name); }
  catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); console.log('FAIL', name, '-', e.message.split('\n').slice(0, 3).join(' | '));
    const slug = name.replace(/[^a-z0-9]+/gi, '-').slice(0, 30);
    for (const [w, p] of Object.entries(PAGES)) { try { await p.screenshot({ path: SHOTS + 'fail-' + slug + '-' + w + '.png' }); for (let i = 0; i < 3; i++) { if (await p.$('.modal, .pop-menu, .viewer, .sheet, .emoji-picker')) await p.keyboard.press('Escape'); await p.waitForTimeout(250); } } catch {} } }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

async function newPage(browser, who, opts) {
  const ctx = await browser.newContext({ permissions: ['microphone', 'clipboard-read', 'clipboard-write'], ...opts });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs[who].push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => logs[who].push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) logs[who].push('HTTP ' + r.status() + ' ' + r.request().method() + ' ' + r.url().slice(0, 140)); });
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) logs[who].push('NAV: ' + f.url()); });
  page.on('crash', () => logs[who].push('CRASH'));
  page.on('close', () => logs[who].push('CLOSED'));
  return page;
}

async function login(page, user, pass) {
  await page.goto(URL);
  await page.waitForSelector('#auth-view:not([hidden])', { timeout: 15000 });
  await page.fill('#g-username', user);
  await page.click('#g-next-1');
  await page.waitForSelector('#g-password-form:not([hidden])', { timeout: 10000 });
  await page.fill('#g-password', pass);
  await page.click('#g-next-2');
  await page.waitForSelector('#app-view:not([hidden])', { timeout: 20000 });
  await page.waitForTimeout(800);
}

const lastMsgText = (page) => page.$$eval('#messages-inner .msg .text', (n) => n.length ? n[n.length - 1].textContent : '');

(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
  const A = await newPage(browser, 'A', { viewport: { width: 1280, height: 820 } });
  const B = await newPage(browser, 'B', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  PAGES.A = A; PAGES.B = B;
  let C;

  await step('Login: unknown username shows inline error', async () => {
    await A.goto(URL);
    await A.waitForSelector('#auth-view:not([hidden])');
    await A.click('#g-next-1');
    expect((await A.textContent('#g-user-error')).includes('Enter your username'), 'empty username error');
    for (const bad of ['pathu', 'pathuu', 'nobody', 'paathu@your-private-login.local']) {
      await A.fill('#g-username', bad);
      await A.click('#g-next-1');
      await A.waitForFunction(() => document.querySelector('#g-user-error').textContent.includes("Couldn't find"), null, { timeout: 8000 });
    }
    expect(await A.$eval('#g-user-field', (n) => n.classList.contains('has-error')), 'field error state');
  });

  await step('Login: wrong password shows inline error', async () => {
    await A.fill('#g-username', 'Paathu');
    await A.click('#g-next-1');
    await A.waitForSelector('#g-password-form:not([hidden])');
    expect((await A.textContent('#g-chip-name')) === 'paathu', 'chip shows normalised username');
    await A.click('#g-next-2');
    expect((await A.textContent('#g-pass-error')).includes('Enter a password'), 'empty password error');
    await A.fill('#g-password', 'nope-nope');
    await A.click('#g-next-2');
    await A.waitForFunction(() => document.querySelector('#g-pass-error').textContent.includes('Wrong password'), null, { timeout: 10000 });
    await A.check('#g-show');
    expect((await A.getAttribute('#g-password', 'type')) === 'text', 'show password toggle');
    await A.screenshot({ path: SHOTS + 'a-wrong-password.png' });
  });

  await step('Login: both authorised accounts sign in', async () => {
    await A.fill('#g-password', 'paathu123');
    await A.click('#g-next-2');
    await A.waitForSelector('#app-view:not([hidden])', { timeout: 20000 });
    await login(B, 'athif', 'athif123');
    expect(await A.textContent('#inbox-list'), 'inbox');
    await A.waitForSelector('.chat-row');
    await B.waitForSelector('.chat-row');
  });

  await step('Session persists after refresh', async () => {
    await A.reload();
    await A.waitForSelector('#app-view:not([hidden])', { timeout: 15000 });
    await A.waitForSelector('.chat-row');
  });

  await step('Duplicate / non-member account cannot read data (RLS)', async () => {
    const dup = createClient(SB, KEY, { auth: { persistSession: false } });
    const { error: e1 } = await dup.auth.signInWithPassword({ email: 'paathu@your-private-login.local', password: 'dup12345' });
    expect(!e1, 'dup sign in at auth level');
    const { data: msgs } = await dup.from('messages').select('id').limit(5);
    expect((msgs || []).length === 0, 'dup sees no messages');
    const { data: profs } = await dup.from('profiles').select('id');
    expect((profs || []).length === 0, 'dup sees no profiles');
    const { error: insErr } = await dup.from('messages').insert({ sender_id: (await dup.auth.getUser()).data.user.id, receiver_id: fs.readFileSync('/tmp/work/ids', 'utf8').split(' ')[0], content: 'x' });
    expect(insErr, 'dup cannot insert');
    const { data: acc } = await dup.rpc('my_account');
    expect(!acc, 'dup is not a member');
  });

  await step('Open conversation, history + pagination + legacy image', async () => {
    await A.click('.chat-row');
    await A.waitForSelector('#messages-inner .msg');
    const n1 = await A.$$eval('#messages-inner .msg', (n) => n.length);
    expect(n1 >= 40 && n1 <= 41, `first page ~40 messages (got ${n1})`);
    await A.waitForFunction(() => { const i = document.querySelector('.media img'); return i && i.naturalWidth > 0; }, null, { timeout: 10000 });
    for (let i = 0; i < 6; i++) { await A.$eval('#messages', (s) => { s.scrollTop = 0; }); await A.waitForTimeout(700); }
    const n2 = await A.$$eval('#messages-inner .msg', (n) => n.length);
    expect(n2 >= 120, `older messages loaded (got ${n2})`);
    await A.screenshot({ path: SHOTS + 'a-conversation.png' });
  });

  await step('Realtime send/receive, unread badge, delivered + seen ticks', async () => {
    await A.fill('#msg-input', 'Hello from A 👋');
    await A.press('#msg-input', 'Enter');
    await A.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.mine .text')].some((n) => n.textContent.includes('Hello from A')), null, { timeout: 8000 });
    await B.waitForFunction(() => document.querySelector('.chat-row .badge')?.textContent === '1', null, { timeout: 10000 });
    await B.waitForFunction(() => document.querySelector('.chat-row-preview')?.textContent.includes('Hello from A'), null, { timeout: 5000 });
    await A.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.mine')].pop(); return m && m.querySelector('.tick') && !m.querySelector('.tick.seen') && m.querySelector('.tick [d], .tick svg path:nth-child(2)'); }, null, { timeout: 8000 });
    await B.screenshot({ path: SHOTS + 'b-inbox-unread.png' });
    await B.click('.chat-row');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs .text')].some((n) => n.textContent.includes('Hello from A')), null, { timeout: 8000 });
    await A.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.mine')].pop(); return m?.querySelector('.tick.seen'); }, null, { timeout: 10000 });
    await B.waitForFunction(() => document.querySelector('#badge-chats').hidden, null, { timeout: 5000 });
  });

  await step('Typing indicator', async () => {
    await A.type('#msg-input', 'typing something', { delay: 30 });
    await B.waitForFunction(() => !document.querySelector('#typing-row').hidden, null, { timeout: 6000 });
    expect((await B.textContent('#conv-status')).includes('typing'), 'header shows typing');
    await A.fill('#msg-input', '');
  });

  await step('Reply (B replies to A)', async () => {
    const target = await B.$('#messages-inner .msg.theirs:last-of-type .bubble');
    const box = await target.boundingBox();
    await B.dispatchEvent('#messages-inner .msg.theirs:last-of-type', 'contextmenu', { clientX: box.x + 20, clientY: box.y + 10 });
    await B.waitForSelector('.pop-menu');
    await B.screenshot({ path: SHOTS + 'b-context-menu.png' });
    await B.click('.pop-item:has-text("Reply")');
    await B.waitForSelector('#reply-bar:not([hidden])');
    await B.fill('#msg-input', 'Replying to you');
    await B.click('#btn-send');
    await A.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.theirs')].pop(); return m?.querySelector('.quote')?.textContent.includes('Hello from A') && m.textContent.includes('Replying to you'); }, null, { timeout: 8000 });
  });

  await step('Reactions (A reacts ❤️, B sees it; toggle off)', async () => {
    await A.hover('#messages-inner .msg.theirs:last-of-type .bubble');
    await A.click('#messages-inner .msg.theirs:last-of-type .msg-act[aria-label="React"]');
    await A.click('.react-btn[aria-label="React ❤️"]');
    await B.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.mine')].pop(); return m?.querySelector('.reaction')?.textContent.includes('❤️'); }, null, { timeout: 8000 });
    await A.click('#messages-inner .msg.theirs:last-of-type .reaction');
    await B.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.mine')].pop(); return !m?.querySelector('.reaction'); }, null, { timeout: 8000 });
    await A.hover('#messages-inner .msg.theirs:last-of-type .bubble');
    await A.click('#messages-inner .msg.theirs:last-of-type .msg-act[aria-label="React"]');
    await A.click('.react-btn[aria-label="React 😂"]');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.mine')].pop()?.querySelector('.reaction')?.textContent.includes('😂'), null, { timeout: 8000 });
  });

  await step('Edit message (A edits, B sees "edited")', async () => {
    await A.fill('#msg-input', 'Original text');
    await A.press('#msg-input', 'Enter');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs .text')].some((n) => n.textContent === 'Original text'), null, { timeout: 8000 });
    await A.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.mine')].pop(); return m && !m.classList.contains('pending'); });
    await A.hover('#messages-inner .msg.mine:last-of-type .bubble');
    await A.click('#messages-inner .msg.mine:last-of-type .msg-act[aria-label="More actions"]');
    await A.click('.pop-item:has-text("Edit")');
    await A.fill('#msg-input', 'Edited text ✏️');
    await A.press('#msg-input', 'Enter');
    await B.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.theirs')].pop(); return m?.textContent.includes('Edited text') && m.querySelector('.edited'); }, null, { timeout: 8000 });
  });

  await step('Copy message to clipboard', async () => {
    await A.hover('#messages-inner .msg.mine:last-of-type .bubble');
    await A.click('#messages-inner .msg.mine:last-of-type .msg-act[aria-label="More actions"]');
    await A.click('.pop-item:has-text("Copy")');
    const clip = await A.evaluate(() => navigator.clipboard.readText());
    expect(clip === 'Edited text ✏️', `clipboard has text (${clip})`);
  });

  await step('Delete for everyone (B sees deleted)', async () => {
    await A.hover('#messages-inner .msg.mine:last-of-type .bubble');
    await A.click('#messages-inner .msg.mine:last-of-type .msg-act[aria-label="More actions"]');
    await A.click('.pop-item:has-text("Delete")');
    await A.click('.modal-actions .btn:has-text("Delete for everyone")');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs')].pop()?.textContent.includes('This message was deleted'), null, { timeout: 8000 });
  });

  await step('Forward message + multi-select delete for me', async () => {
    await A.fill('#msg-input', 'Forward me');
    await A.press('#msg-input', 'Enter');
    await A.waitForTimeout(800);
    await A.hover('#messages-inner .msg.mine:last-of-type .bubble');
    await A.click('#messages-inner .msg.mine:last-of-type .msg-act[aria-label="More actions"]');
    await A.click('.pop-item:has-text("Forward")');
    await A.click('.modal-actions .btn:has-text("Forward")');
    await B.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.theirs')].pop(); return m?.querySelector('.fwd-label') && m.textContent.includes('Forward me'); }, null, { timeout: 8000 });
    // select 2 messages on A and delete for me
    await A.click('#btn-conv-menu');
    await A.click('.pop-item:has-text("Select messages")');
    const mine = await A.$$('#messages-inner .msg.mine');
    await mine[mine.length - 1].click();
    await mine[mine.length - 2].click();
    expect((await A.textContent('#sel-count')) === '2 selected', 'selection count');
    await A.screenshot({ path: SHOTS + 'a-selection.png' });
    await A.click('#sel-delete');
    await A.click('.modal-actions .btn:has-text("Delete for me")');
    await A.waitForFunction(() => ![...document.querySelectorAll('#messages-inner .msg.mine .text')].some((n) => n.textContent === 'Forward me'), null, { timeout: 6000 });
    await B.waitForTimeout(500);
    const stillB = await B.$$eval('#messages-inner .msg.theirs .text', (n) => n.filter((x) => x.textContent === 'Forward me').length);
    expect(stillB === 2, `B still has both (delete for me only) got ${stillB}`);
  });

  await step('Photo upload (unlimited) with progress, B sees image', async () => {
    await A.setInputFiles('#file-input', '/tmp/work/photo.png');
    await A.waitForSelector('.media-compose');
    await A.screenshot({ path: SHOTS + 'a-media-compose.png' });
    await A.fill('.caption-input', 'Nice photo');
    await A.click('.modal-actions .btn:has-text("Send")');
    await B.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.theirs')].pop(); const i = m?.querySelector('.media img'); return i && i.naturalWidth === 800 && m.textContent.includes('Nice photo'); }, null, { timeout: 15000 });
    await B.click('#messages-inner .msg.theirs:last-of-type .media');
    await B.waitForSelector('.viewer.in');
    await B.waitForTimeout(400);
    await B.dblclick('.viewer-stage img');
    await B.waitForTimeout(400);
    const zoom = await B.textContent('.viewer-zoom-label');
    expect(zoom === '250%', `double-tap zoom (${zoom})`);
    await B.screenshot({ path: SHOTS + 'b-viewer.png' });
    await B.keyboard.press('Escape');
    await B.waitForSelector('.viewer', { state: 'detached' });
  });

  await step('Video upload + playback controls', async () => {
    await A.setInputFiles('#file-input', '/tmp/work/clip.mp4');
    await A.click('.modal-actions .btn:has-text("Send")');
    await B.waitForFunction(() => { const m = [...document.querySelectorAll('#messages-inner .msg.theirs')].pop(); return m?.querySelector('.media.video.ready'); }, null, { timeout: 20000 });
    await B.click('#messages-inner .msg.theirs:last-of-type .media');
    await B.waitForSelector('.viewer video');
    await B.waitForFunction(() => { const v = document.querySelector('.viewer video'); return v && v.currentTime > 0.3; }, null, { timeout: 10000 });
    expect(await B.$eval('.viewer video', (v) => v.controls), 'video has controls');
    await B.keyboard.press('Escape');
  });

  await step('View-once photo: enforced on the server', async () => {
    await A.setInputFiles('#file-input', '/tmp/work/secret.png');
    await A.click('.seg:has-text("View once")');
    await A.click('.modal-actions .btn:has-text("Send")');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs')].pop()?.querySelector('.limited:not(.expired)'), null, { timeout: 15000 });
    // Before opening, B cannot fetch the file directly.
    const sess = await B.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.includes('auth-token')))));
    const bClient = createClient(SB, KEY, { auth: { persistSession: false } });
    await bClient.auth.setSession({ access_token: sess.access_token, refresh_token: sess.refresh_token });
    const { data: row } = await bClient.from('messages').select('id,media_path').eq('view_limit', 1).order('id', { ascending: false }).limit(1).single();
    const pre = await bClient.storage.from('chat-media').createSignedUrl(row.media_path, 60);
    expect(pre.error, 'receiver cannot sign URL before opening');
    await B.click('#messages-inner .msg.theirs:last-of-type .limited');
    await B.click('.modal-actions .btn:has-text("Open")');
    await B.waitForSelector('.viewer img');
    await B.waitForFunction(() => document.querySelector('.viewer img')?.naturalWidth === 600, null, { timeout: 8000 });
    expect((await B.textContent('.viewer-badge')).includes('Last view'), 'last view badge');
    expect(!(await B.$('.viewer-btn[aria-label="Download"]')), 'no download for view-once');
    await B.keyboard.press('Escape');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs')].pop()?.querySelector('.limited.expired'), null, { timeout: 5000 });
    const again = await bClient.rpc('open_media', { mid: row.id });
    expect(again.data && again.data.ok === false && again.data.reason === 'expired', 'second open rejected by server');
    await A.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.mine')].pop()?.textContent.includes('Opened'), null, { timeout: 8000 });
  });

  await step('View-twice photo: exactly two views', async () => {
    await A.setInputFiles('#file-input', '/tmp/work/secret.png');
    await A.click('.seg:has-text("View twice")');
    await A.click('.modal-actions .btn:has-text("Send")');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs')].pop()?.textContent.includes('View twice'), null, { timeout: 15000 });
    for (let i = 0; i < 2; i++) {
      await B.click('#messages-inner .msg.theirs:last-of-type .limited');
      await B.click('.modal-actions .btn:has-text("Open")');
      await B.waitForSelector('.viewer img');
      await B.keyboard.press('Escape');
      await B.waitForSelector('.viewer', { state: 'detached' });
    }
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs')].pop()?.querySelector('.limited.expired'), null, { timeout: 5000 });
  });

  await step('Voice message: record, send, play, seek', async () => {
    await A.click('#btn-mic');
    await A.waitForSelector('#rec-bar:not([hidden])');
    await A.waitForTimeout(2600);
    await A.screenshot({ path: SHOTS + 'a-recording.png' });
    await A.click('.rec-send');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs')].pop()?.querySelector('.voice'), null, { timeout: 15000 });
    const dur = await B.textContent('#messages-inner .msg.theirs:last-of-type .voice-time');
    expect(/^0:0[2-3]$/.test(dur), `duration shown (${dur})`);
    await B.click('#messages-inner .msg.theirs:last-of-type .voice-play');
    await B.waitForFunction(() => [...document.querySelectorAll('#messages-inner .msg.theirs')].pop()?.querySelector('.voice.playing'), null, { timeout: 8000 });
    await B.waitForTimeout(700);
    const box = await (await B.$('#messages-inner .msg.theirs:last-of-type .voice-wave')).boundingBox();
    await B.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
    await B.waitForTimeout(300);
    const on = await B.$$eval('#messages-inner .msg.theirs:last-of-type .voice-wave i.on', (n) => n.length);
    expect(on >= 20, `seek moved progress (${on} bars)`);
    await B.click('#messages-inner .msg.theirs:last-of-type .voice-play');
    await B.screenshot({ path: SHOTS + 'b-voice.png' });
  });

  await step('Nickname: set, notify other user in realtime', async () => {
    await A.click('#btn-conv-menu');
    await A.click('.pop-item:has-text("nickname")');
    await A.fill('#prompt-input', 'Sunshine');
    await A.click('.modal-actions .btn:has-text("Save")');
    await A.waitForFunction(() => document.querySelector('#conv-name').textContent === 'Sunshine', null, { timeout: 6000 });
    await A.waitForFunction(() => document.querySelector('.chat-row strong').textContent === 'Sunshine');
    await B.waitForFunction(() => [...document.querySelectorAll('.banner')].some((b) => b.textContent.includes('Nickname')), null, { timeout: 8000 });
    await B.screenshot({ path: SHOTS + 'b-nickname-banner.png' });
    await B.waitForFunction(() => !document.querySelector('#badge-activity').hidden, null, { timeout: 5000 });
  });

  await step('Theme: dark applies globally and persists', async () => {
    await A.click('.dock-item[data-page="profile"]');
    await A.waitForSelector('.profile-head');
    await A.click('.theme-seg .seg:has-text("Dark")');
    expect((await A.getAttribute('html', 'data-theme')) === 'dark', 'dark applied');
    await A.waitForTimeout(600);
    await A.screenshot({ path: SHOTS + 'a-profile-dark.png' });
    await A.reload();
    await A.waitForSelector('#app-view:not([hidden])');
    expect((await A.getAttribute('html', 'data-theme')) === 'dark', 'dark persists');
    await A.click('.chat-row');
    await A.waitForSelector('#messages-inner .msg');
    await A.waitForTimeout(800);
    await A.screenshot({ path: SHOTS + 'a-conversation-dark.png' });
  });

  await step('Privacy: read receipts off hides seen ticks', async () => {
    await B.click('#conv-back');
    await B.click('.dock-item[data-page="profile"]');
    await B.waitForSelector('#pv-receipts');
    await B.click('label[for="pv-receipts"]');
    await B.waitForTimeout(800);
    await B.screenshot({ path: SHOTS + 'b-profile.png', fullPage: true });
    await A.waitForFunction(() => !document.querySelector('#messages-inner .msg.mine .tick.seen'), null, { timeout: 8000 });
    await B.click('label[for="pv-receipts"]');
    await A.waitForFunction(() => !!document.querySelector('#messages-inner .msg.mine .tick.seen'), null, { timeout: 8000 });
  });

  await step('Edit profile: name + bio saved, other user sees new name', async () => {
    await B.click('button:has-text("Edit profile")');
    await B.fill('#ep-name', 'Athif A');
    await B.fill('#ep-bio', 'Hello there ☀️');
    await B.click('.modal-actions .btn:has-text("Save")');
    await B.waitForFunction(() => document.querySelector('.profile-id h1')?.textContent === 'Athif A', null, { timeout: 6000 });
    await A.click('#btn-conv-menu'); await A.click('.pop-item:has-text("Change nickname")');
    await A.fill('#prompt-input', ''); await A.click('.modal-actions .btn:has-text("Save")');
    await A.waitForFunction(() => document.querySelector('#conv-name').textContent === 'Athif A', null, { timeout: 8000 });
  });

  await step('Emergency alert: delivered e-mail shows destination', async () => {
    fs.writeFileSync('/tmp/work/mock/mode', 'ok');
    await A.click('#btn-alert');
    await A.click('.modal-actions .btn:has-text("Send alert")');
    await A.waitForFunction(() => document.querySelector('.emergency-modal')?.textContent.includes('E-mail delivered to owner@example.com'), null, { timeout: 25000 });
    await A.screenshot({ path: SHOTS + 'a-alert-delivered.png' });
    await A.click('.modal-actions .btn:has-text("Done")');
    await B.waitForSelector('#open-alert-banner:not([hidden])', { timeout: 8000 });
    await B.screenshot({ path: SHOTS + 'b-alert-banner.png' });
    await B.click('#open-alert-banner .btn');
    await B.waitForSelector('#open-alert-banner', { state: 'hidden', timeout: 8000 });
    await A.waitForFunction(() => [...document.querySelectorAll('.banner')].some((b) => b.textContent.includes('acknowledged')), null, { timeout: 8000 });
  });

  await step('Emergency alert: failed e-mail is reported honestly', async () => {
    fs.writeFileSync('/tmp/work/mock/mode', 'reject');
    await A.click('#btn-alert');
    await A.click('.modal-actions .btn:has-text("Send alert")');
    await A.waitForFunction(() => document.querySelector('.emergency-modal')?.textContent.includes('E-mail was not sent'), null, { timeout: 25000 });
    const t = await A.textContent('.emergency-modal');
    expect(t.includes('not verified'), 'provider reason shown');
    await A.screenshot({ path: SHOTS + 'a-alert-failed.png' });
    await A.click('.modal-actions .btn:has-text("Done")');
    fs.writeFileSync('/tmp/work/mock/mode', 'pending');
    await A.click('#btn-alert');
    await A.click('.modal-actions .btn:has-text("Send alert")');
    await A.waitForFunction(() => document.querySelector('.emergency-modal')?.textContent.includes("Delivery isn't confirmed"), null, { timeout: 25000 });
    await A.click('.modal-actions .btn:has-text("Done")');
    fs.writeFileSync('/tmp/work/mock/mode', 'ok');
    await B.click('#open-alert-banner .btn').catch(() => {});
  });

  await step('Activity page lists notifications + alert history', async () => {
    await A.click('.dock-item[data-page="activity"]');
    await A.waitForSelector('.activity-row');
    await A.waitForFunction(() => document.querySelector('#alert-history').textContent.includes('E-mail delivered'), null, { timeout: 6000 });
    await A.screenshot({ path: SHOTS + 'a-activity-dark.png' });
    await A.click('.dock-item[data-page="chats"]');
  });

  await step('Devices: second login, list, remote sign-out of one device', async () => {
    C = await newPage(browser, 'C', { viewport: { width: 1024, height: 768 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0' }); PAGES.C = C;
    await login(C, 'paathu', 'paathu123');
    await A.waitForFunction(() => [...document.querySelectorAll('.banner')].some((b) => b.textContent.includes('New sign-in')), null, { timeout: 8000 });
    await A.click('.dock-item[data-page="profile"]');
    await A.click('.page-head button[aria-label="Devices"]');
    await A.waitForSelector('.device-row');
    const rows = await A.$$eval('.device-row', (n) => n.map((x) => x.textContent));
    expect(rows.length === 2, `two devices listed (${rows.length}): ${rows.join(' / ')}`);
    expect(rows[0].includes('This device'), 'current device first');
    expect(rows.some((r) => r.includes('Edge')), 'Edge on Windows listed');
    await A.screenshot({ path: SHOTS + 'a-devices.png' });
    await A.click('.device-row:not(.current) .btn');
    await C.waitForSelector('#auth-view:not([hidden])', { timeout: 25000 });
    expect((await C.textContent('#g-notice')).includes('signed out'), 'remote device told why');
    await A.waitForFunction(() => document.querySelectorAll('.device-row').length === 1, null, { timeout: 6000 });
    await A.keyboard.press('Escape');
    // A still works
    await A.click('.dock-item[data-page="chats"]');
    await A.fill('#msg-input', 'Still signed in');
    await A.press('#msg-input', 'Enter');
    await B.waitForFunction(() => document.querySelector('.chat-row-preview')?.textContent.includes('Still signed in') || [...document.querySelectorAll('#messages-inner .text')].some((n) => n.textContent === 'Still signed in'), null, { timeout: 8000 });
  });

  await step('Revoked token is rejected by the database immediately', async () => {
    // Sign in as a throwaway session, capture its token, revoke from A, then use token.
    const t = createClient(SB, KEY, { auth: { persistSession: false } });
    const r = await fetch(`${SB}/functions/v1/chats-auth`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY }, body: JSON.stringify({ action: 'sign_in', username: 'paathu', password: 'paathu123' }) }).then((x) => x.json());
    await t.auth.setSession(r.session);
    await t.rpc('register_device', { p_client_id: '9f1c2b7a-0000-4000-8000-00000000abcd', p_device: 'Test runner', p_browser: 'Node', p_os: 'Linux', p_is_login: true });
    const before = await t.from('messages').select('id').limit(1);
    expect(before.data?.length === 1, 'token works before revoke');
    await A.click('.dock-item[data-page="profile"]');
    await A.click('.page-head button[aria-label="Devices"]');
    await A.waitForFunction(() => document.querySelectorAll('.device-row').length === 2, null, { timeout: 6000 });
    await A.click('.device-row:not(.current) .btn');
    await A.waitForFunction(() => document.querySelectorAll('.device-row').length === 1, null, { timeout: 6000 });
    await A.keyboard.press('Escape');
    const raw = await fetch(`${SB}/rest/v1/messages?select=id&limit=1`, { headers: { apikey: KEY, Authorization: `Bearer ${r.session.access_token}` } }).then((x) => x.json());
    expect(Array.isArray(raw) && raw.length === 0, `revoked access token gets no data (${JSON.stringify(raw).slice(0, 80)})`);
    const hb = await fetch(`${SB}/rest/v1/rpc/device_heartbeat`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${r.session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_client_id: '9f1c2b7a-0000-4000-8000-00000000abcd' }) }).then((x) => x.json());
    expect(hb === 'revoked', `heartbeat says revoked (${hb})`);
  });

  await step('Sign out all other devices keeps current device', async () => {
    await login(C, 'paathu', 'paathu123');
    await C.click('.dock-item[data-page="profile"]');
    await C.click('.page-head button[aria-label="Devices"]');
    await C.waitForSelector('.device-row:not(.current)');
    await C.click('button:has-text("Sign out all other devices")');
    await C.click('.modal-actions .btn:has-text("Sign out others")');
    await A.waitForSelector('#auth-view:not([hidden])', { timeout: 25000 });
    await C.waitForSelector('.device-row');
    await C.waitForTimeout(800);
    const n = await C.$$eval('.device-row', (x) => x.length);
    expect(n === 1, `only current device remains (${n})`);
    expect(await C.$('#app-view:not([hidden])'), 'C still in app');
    await C.keyboard.press('Escape');
    await C.click('.dock-item[data-page="chats"]');
    await C.click('.chat-row');
    await C.fill('#msg-input', 'C still works');
    await C.press('#msg-input', 'Enter');
    await B.waitForFunction(() => document.body.textContent.includes('C still works'), null, { timeout: 8000 });
  });

  await step('Log out current device only', async () => {
    await login(A, 'paathu', 'paathu123');
    await B.click('.dock-item[data-page="profile"]');
    await B.click('.set-row:has-text("Log out")');
    await B.click('.modal-actions .btn:has-text("Log out")');
    await B.waitForSelector('#auth-view:not([hidden])', { timeout: 8000 });
    await B.reload();
    await B.waitForSelector('#auth-view:not([hidden])', { timeout: 8000 });
    // A + C (paathu) unaffected
    await A.waitForTimeout(1500);
    expect(await A.$('#app-view:not([hidden])'), 'A still signed in');
    expect(await C.$('#app-view:not([hidden])'), 'C still signed in');
  });

  await step('Change password (wrong current rejected, then success)', async () => {
    await login(B, 'athif', 'athif123');
    await B.click('.dock-item[data-page="profile"]');
    await B.click('.set-row:has-text("Change password")');
    await B.fill('#pw-current', 'wrong-one');
    await B.fill('#pw-new', 'athif456');
    await B.fill('#pw-again', 'athif456');
    await B.click('.modal-actions .btn:has-text("Change password")');
    await B.waitForFunction(() => document.body.textContent.includes('Wrong password.'), null, { timeout: 8000 });
    await B.fill('#pw-current', 'athif123');
    await B.click('.modal-actions .btn:has-text("Change password")');
    await B.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Password changed'), null, { timeout: 8000 });
    // change back
    await B.click('.set-row:has-text("Change password")');
    await B.fill('#pw-current', 'athif456'); await B.fill('#pw-new', 'athif123'); await B.fill('#pw-again', 'athif123');
    await B.click('.modal-actions .btn:has-text("Change password")');
    await B.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Password changed')), null, { timeout: 8000 });
  });

  await step('Mobile layout screenshots', async () => {
    await B.click('.dock-item[data-page="chats"]');
    await B.waitForTimeout(500);
    await B.screenshot({ path: SHOTS + 'b-mobile-inbox.png' });
    await B.click('.chat-row');
    await B.waitForTimeout(1200);
    await B.screenshot({ path: SHOTS + 'b-mobile-conv.png' });
    await B.click('.dock-item[data-page="activity"]').catch(() => {});
    await B.click('#conv-back');
    await B.click('.dock-item[data-page="activity"]');
    await B.waitForTimeout(600);
    await B.screenshot({ path: SHOTS + 'b-mobile-activity.png' });
  });

  console.log('\n===== RESULTS =====');
  results.forEach((r) => console.log(r.join('  ')));
  for (const k of Object.keys(logs)) {
    const l = logs[k].filter((x) => !/favicon|Download the React/i.test(x));
    console.log(`\n--- console ${k} (${l.length}) ---\n` + l.slice(0, 30).join('\n'));
  }
  await browser.close();
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
