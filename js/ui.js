/* Interface layer: gestures, sheets, themes, voice, toasts. */
const ICON = { mic:"M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3", send:"M3 11 21 3l-8 18-2-8-8-2Z", play:"M7 4v16l13-8Z", pause:"M8 5v14M16 5v14", out:"M10 4H5v16h5M14 8l4 4-4 4M8 12h10", chat:"M4 5h16v11H9l-5 4Z", bell:"M6 17V10a6 6 0 0 1 12 0v7H4h16M10 20h4", user:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0" };
const icon = k => `<svg class="ic" viewBox="0 0 24 24"><path d="${ICON[k]}"/></svg>`;
const store = (k, v) => v === undefined ? JSON.parse(localStorage.getItem("chats:" + k) || "null") : localStorage.setItem("chats:" + k, JSON.stringify(v));

/* Toasts and dialogs inside the page */
function toast(text) { const t = el("div", "x-toast", String(text)); document.body.append(t); setTimeout(() => t.remove(), 3500); }
window.alert = toast;
sendBrowserNotification = async (...a) => toast(a.filter(x => typeof x === "string").join(": ") || "New message");
function sheet(...nodes) {
  const back = el("div", "x-back"), box = el("div", "x-sheet");
  const head = el("div", "x-sheet-head"), grip = el("i", "x-grip"), close = btn("×", () => back.remove(), "x-sheet-close");
  close.setAttribute("aria-label", "Back / close panel");
  head.append(grip, close); box.append(head, ...nodes); back.append(box); document.body.append(back);
  back.addEventListener("click", e => e.target === back && back.remove());
  return back;
}
function ask(message, value) {
  return new Promise(done => {
    const input = el("input"), isText = value !== undefined; input.value = value || "";
    const end = v => { s.remove(); done(v); };
    const s = sheet(el("p", "", message), ...(isText ? [input] : []), btn(isText ? "Save" : "Confirm", () => end(isText ? input.value : true), "x-primary"), btn("Cancel", () => end(isText ? null : false), "x-row-btn"));
    s.addEventListener("click", e => e.target === s && done(isText ? null : false));
  });
}
const baseNick = addNicknameEvent;
addNicknameEvent = async n => { await baseNick(n); toast("Nickname updated and notification sent"); };

/* Tap, hold, swipe */
function gestures(node, { tap, hold, swipe }) {
  let x, y, dx, timer, used;
  node.onpointerdown = e => { if (e.target.closest("button,.x-voice")) { if (!e.target.closest(".x-voice")) return; } x = e.clientX; y = e.clientY; dx = 0; used = false; timer = setTimeout(() => { used = true; navigator.vibrate?.(15); hold(); }, 450); };
  node.onpointermove = e => {
    if (x === undefined) return;
    const mx = e.clientX - x;
    if (Math.abs(mx) > 8 || Math.abs(e.clientY - y) > 8) clearTimeout(timer);
    if (swipe && mx > 8 && mx > Math.abs(e.clientY - y)) { dx = Math.min(mx, 80); node.style.translate = `${dx}px`; }
  };
  node.onpointerup = node.onpointercancel = e => {
    clearTimeout(timer); node.style.translate = "";
    if (x !== undefined && e.type === "pointerup" && !used) { if (dx > 50) swipe(); else if (!dx && !e.target.closest("button,audio,video,img,a")) tap?.(); }
    x = undefined;
  };
  node.oncontextmenu = e => { e.preventDefault(); if (!used) { clearTimeout(timer); hold(); } };
}

/* Messages */
const emojis = () => store("emojis") || ["❤️", "😂", "😮", "😢", "🔥", "👍"];
async function react(m, r) { if (check(await db.rpc("react_message", { mid: m.id, emoji: r }))) loadMessages(); }
function actions(m, node, full) {
  const open = node.querySelector(".x-pick"); $$(".x-pick").forEach(n => n.remove()); if (open && !full) return;
  const pick = el("div", "x-pick");
  emojis().forEach(r => pick.append(btn(r, () => react(m, r))));
  pick.append(btn("＋", async () => { const v = await ask("Your reaction emojis, separated by spaces", emojis().join(" ")); if (v?.trim()) store("emojis", v.trim().split(/\s+/).slice(0, 8)); }));
  if (!full) return node.append(pick);
  const mine = m.sender_id === state.user.id, row = (t, f) => btn(t, () => { s.remove(); f(); }, "x-row-btn");
  const list = [row("↩ Reply", () => setMode(m))];
  if (m.content && m.message_type === "text") list.push(row("⧉ Copy", () => navigator.clipboard.writeText(m.content).then(() => toast("Copied"))));
  if (m.file_url) list.push(row("⤓ Save", () => saveFile(m)));
  if (mine && m.message_type === "text") list.push(row("✎ Edit", () => setMode(null, m)));
  if (mine) list.push(row("🗑 Delete", async () => await ask("Delete for both of you?") && check(await db.rpc("delete_message", { mid: m.id })) && loadMessages()));
  const s = sheet(pick, ...list); pick.addEventListener("click", () => s.remove());
}
function voice(url) {
  const box = el("div", "x-voice"), a = new Audio(url), line = el("progress"), duration = el("small", "x-voice-time", "0:00 / --:--");
  line.max = 1; line.value = 0; a.preload = "metadata";
  const stamp = value => { if (!Number.isFinite(value)) return "--:--"; const n = Math.max(0, Math.floor(value)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
  const b = btn("", async () => { try { if (a.paused) await a.play(); else a.pause(); } catch { toast("This voice message could not be played."); } });
  b.innerHTML = icon("play"); b.setAttribute("aria-label", "Play voice message");
  a.onplay = () => { b.innerHTML = icon("pause"); b.setAttribute("aria-label", "Pause voice message"); };
  a.onpause = () => { b.innerHTML = icon("play"); b.setAttribute("aria-label", "Play voice message"); };
  a.onloadedmetadata = () => duration.textContent = `0:00 / ${stamp(a.duration)}`;
  a.ontimeupdate = () => { line.value = Number.isFinite(a.duration) && a.duration > 0 ? a.currentTime / a.duration : 0; duration.textContent = `${stamp(a.currentTime)} / ${stamp(a.duration)}`; };
  a.onerror = () => toast("This voice message is unavailable.");
  box.append(b, line, duration); return box;
}
const seenIds = new Set();
const oldRender = renderMessages;
renderMessages = function () {
  oldRender();
  const nodes = messagesContainer.querySelectorAll(":scope > .message");
  const lastMine = state.messages.filter(m => m.sender_id === state.user.id).at(-1);
  let prev = 0;
  state.messages.forEach((m, i) => {
    const node = nodes[i]; if (!node) return;
    const at = new Date(m.created_at);
    if (at - prev > 3600000) node.before(el("div", "x-date", at.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })));
    prev = at;
    if (!seenIds.has(m.id)) { node.classList.add("x-new"); seenIds.add(m.id); }
    if (m.message_type === "audio") node.querySelector(".message-bubble")?.replaceWith(voice(m.file_url));
    const q = state.messages.find(x => x.id === m.reply_to);
    if (q) {
      const quote = el("div", "x-quote", q.content || (q.message_type === "image" ? "Photo" : q.message_type === "video" ? "Video" : "Voice message"));
      quote.tabIndex = 0; quote.setAttribute("role", "button"); quote.setAttribute("aria-label", "Jump to replied message");
      const jump = () => { const target = document.getElementById(`message-${q.id}`); if (!target) { toast("Original message is not in the loaded conversation."); return; } target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }); target.classList.add("x-highlight"); setTimeout(() => target.classList.remove("x-highlight"), 1400); };
      quote.addEventListener("click", jump); quote.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); jump(); } });
      node.prepend(quote);
    }
    const st = node.querySelector(".message-status");
    if (st) st.textContent = m !== lastMine ? "" : m.read_at ? `Seen ${formatMessageTime(m.read_at)}` : "Sent";
    if (m.edited_at && !m.deleted_at) node.querySelector(".message-meta")?.append(" edited");
    const r = Object.values(m.reactions || {}); if (r.length) node.append(el("div", "x-reacts", r.join(" ")));
    if (!m.deleted_at) gestures(node, { tap: () => actions(m, node), hold: () => actions(m, node, true), swipe: () => setMode(m) });
  });
};

/* Voice recording with a local preview before upload. */
let rec, tick;
const mic = btn("", async () => {
  if (!state.selectedUser || rec) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { toast("Voice recording is not supported in this browser."); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), to = state.selectedUser.id, parts = [];
    rec = new MediaRecorder(stream); let keep = false, sec = 0;
    const time = el("span", "", "0:00"), recordingBar = el("div", "x-rec"), wave = el("div", "x-wave");
    for (let i = 0; i < 24; i++) { const w = el("i"); w.style.animationDelay = `${i * -0.13}s`; wave.append(w); }
    const stop = btn("Stop", () => { keep = true; if (rec?.state === "recording") rec.stop(); }, "x-primary");
    const cancel = btn("✕", () => { keep = false; if (rec?.state === "recording") rec.stop(); }, "x-row-btn");
    recordingBar.append(cancel, time, wave, stop); messageForm.before(recordingBar); messageForm.classList.add("hidden");
    tick = setInterval(() => { sec++; time.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; }, 1000);
    rec.ondataavailable = e => { if (e.data?.size) parts.push(e.data); };
    rec.onstop = () => {
      clearInterval(tick); stream.getTracks().forEach(t => t.stop());
      const type = rec?.mimeType || parts[0]?.type || "audio/webm";
      const blob = new Blob(parts, { type }); rec = null;
      if (!keep || !blob.size) { recordingBar.remove(); messageForm.classList.remove("hidden"); return; }
      const previewUrl = URL.createObjectURL(blob), preview = el("audio");
      preview.src = previewUrl; preview.controls = true; preview.preload = "metadata";
      const discard = btn("Discard", () => { URL.revokeObjectURL(previewUrl); recordingBar.remove(); messageForm.classList.remove("hidden"); }, "x-row-btn");
      const send = btn("Send voice note", async () => {
        send.disabled = true; send.textContent = "Sending…";
        let uploadedPath = null;
        const files = db.storage.from("chat-files");
        try {
          const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
          uploadedPath = `${state.user.id}/voice-${Date.now()}.${ext}`;
          const uploaded = await files.upload(uploadedPath, blob, { contentType: type, upsert: false });
          if (uploaded.error) throw uploaded.error;
          const url = files.getPublicUrl(uploadedPath).data.publicUrl;
          const saved = await db.from("messages").insert({ sender_id: state.user.id, receiver_id: to, message_type: "audio", content: "Voice message", file_url: url, file_size: blob.size });
          if (saved.error) throw saved.error;
          URL.revokeObjectURL(previewUrl); recordingBar.remove(); messageForm.classList.remove("hidden"); await loadMessages();
        } catch (error) {
          if (uploadedPath) { try { await files.remove([uploadedPath]); } catch { /* Keep the primary send error visible. */ } }
          send.disabled = false; send.textContent = "Try again"; toast(error.message || "Voice message upload failed.");
        }
      }, "x-primary");
      recordingBar.replaceChildren(el("strong", "", "Preview voice message"), preview, discard, send);
    };
    rec.start();
  } catch (error) { toast(error?.message?.includes("Permission") ? "Allow microphone access to record." : "Could not start voice recording."); }
});
mic.innerHTML = icon("mic"); mic.setAttribute("aria-label", "Record voice message"); sendButton.before(mic); sendButton.innerHTML = icon("send");

/* Pin chats (hold a chat) */
const oldUsers = renderUsers;
renderUsers = function () {
  oldUsers();
  const items = [...usersList.children], list = state.filteredUsers.length ? state.filteredUsers : state.users, pins = store("pins") || [];
  const toggle = id => { const p = store("pins") || []; store("pins", p.includes(id) ? p.filter(x => x !== id) : [...p, id]); renderUsers(); };
  items.forEach((n, i) => { const u = list[i]; if (u) gestures(n, { hold: () => { const s = sheet(btn(pins.includes(u.id) ? "Unpin chat" : "📌 Pin chat", () => { s.remove(); toggle(u.id); }, "x-row-btn")); } }); });
  items.filter((n, i) => pins.includes(list[i]?.id)).reverse().forEach(n => { n.classList.add("x-pinned"); usersList.prepend(n); });
};

/* Chat theme (saved on this device) and chat info */
const SWATCH = ["#3797f0", "#7b4dff", "#e1306c", "#12a57a", "#f26b21"];
function paint() { const c = store("color:" + state.selectedUser?.id); c ? chatPanel.style.setProperty("--message-me", c) : chatPanel.style.removeProperty("--message-me"); }
const oldOpen = openChat;
openChat = async u => { await oldOpen(u); paint(); };
$(".chat-user-info").addEventListener("click", async () => {
  const u = state.selectedUser; if (!u) return;
  const [p, n] = await Promise.all([db.from("profiles").select("*").eq("id", u.id).single(), db.from("chat_nicknames").select("nickname").eq("owner_id", u.id).eq("set_by", state.user.id).maybeSingle()]);
  const pic = el(p.data?.avatar_url ? "img" : "div", "x-avatar"); p.data?.avatar_url ? pic.src = p.data.avatar_url : pic.textContent = getInitial(p.data?.display_name || "?");
  const colors = picker(u.id);
  const row = (t, f) => btn(t, () => { s.remove(); f(); }, "x-row-btn");
  const s = sheet(pic, el("h2", "", n.data?.nickname || p.data?.display_name), el("p", "x-row", `Name: ${p.data?.display_name}`), el("p", "x-row", `Nickname: ${n.data?.nickname || "none"}`),
    colors, el("p", "x-row", lastOut(p.data)), row("✎ Change nickname", () => nicknameButton.click()), row("🖼 Shared media", openGallery), row("🗑 Clear chat", () => clearChatButton.click()));
});
function openGallery() {
  const grid = el("div", "x-grid");
  state.messages.filter(m => m.file_url && ["image", "video"].includes(m.message_type)).forEach(m => { const n = el(m.message_type === "image" ? "img" : "video"); n.src = m.file_url; n.onclick = () => openMedia(m); grid.append(n); });
  sheet(el("h2", "", "Shared media"), grid.children.length ? grid : el("p", "", "No photos or videos yet."));
}

/* Two themes, nav icons, movable logout */
themeSelect.replaceChildren(new Option("Light", "light"), new Option("Dark", "dark"));
const theme = localStorage.getItem("chats_theme") === "light" ? "light" : "dark";
localStorage.setItem("chats_theme", theme); themeSelect.value = theme; applyTheme(theme);
[["#nav-messages", "chat", "Chats"], ["#nav-notifications", "bell", "Activity"], ["#nav-profile", "user", "Profile"]].forEach(([id, k, t]) => $(id).innerHTML = `${icon(k)}<span>${t}</span>`);
const fab = btn("", () => {}, "x-fab hidden"); fab.innerHTML = icon("out"); fab.ariaLabel = "Log out"; document.body.append(fab);
let moved = false, start;
fab.onpointerdown = e => { start = [e.clientX, e.clientY]; moved = false; fab.setPointerCapture(e.pointerId); };
fab.onpointermove = e => { if (!start || (!moved && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 8)) return; moved = true; Object.assign(fab.style, { left: `${Math.max(0, Math.min(innerWidth - 46, e.clientX - 23))}px`, top: `${Math.max(0, Math.min(innerHeight - 46, e.clientY - 23))}px`, right: "auto", bottom: "auto" }); };
fab.onpointerup = () => start = null;
fab.onclick = () => !moved && logoutButton.click();
setInterval(() => fab.classList.toggle("hidden", !state.user), 800);
