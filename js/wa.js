/* Stage 1: chat list, chat screen, saved nickname notices. */
let filter = "all", nickEvents = [], nickLive;
const clock = d => new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayOrTime = d => new Date(d).toDateString() === new Date().toDateString() ? clock(d) : new Date(d).toLocaleDateString([], { day: "numeric", month: "short" });

/* Chat list */
renderUsers = function () {
  const q = userSearch.value.trim().toLowerCase(), pins = store("pins") || [];
  const list = state.users.filter(u => (u.display_name || "").toLowerCase().includes(q) && (filter !== "unread" || u.unreadCount) && (filter !== "pinned" || pins.includes(u.id)))
    .sort((a, b) => pins.includes(b.id) - pins.includes(a.id));
  usersList.replaceChildren(...list.map(u => {
    const m = u.latestMessage, row = el("div", "w-row" + (state.selectedUser?.id === u.id ? " on" : ""));
    row.tabIndex = 0; row.setAttribute("role", "button");
    const pic = el(u.avatar_url ? "img" : "div", "w-pic"); u.avatar_url ? pic.src = u.avatar_url : pic.textContent = getInitial(u.display_name || "?");
    const top = el("div", "w-line"), low = el("div", "w-line");
    top.append(el("strong", "", u.display_name || "User"), el("small", "", m ? dayOrTime(m.created_at) : ""));
    const tick = m && m.sender_id === state.user.id ? (m.read_at ? "✓✓ " : "✓ ") : "";
    const text = !m ? "Say hello" : { image: "📷 Photo", video: "🎥 Video", audio: "🎤 Voice message" }[m.message_type] || m.content;
    low.append(el("span", m?.read_at && tick ? "read" : "", tick + text));
    if (pins.includes(u.id)) low.append(el("small", "", "📌"));
    if (u.unreadCount) low.append(el("b", "", u.unreadCount));
    const info = el("div", "w-info"); info.append(top, low); row.append(pic, info);
    const open = () => openChat(u);
    row.onkeydown = e => e.key === "Enter" && open();
    gestures(row, { tap: open, hold: () => { const s = sheet(btn(pins.includes(u.id) ? "Unpin chat" : "Pin chat", () => { s.remove(); store("pins", pins.includes(u.id) ? pins.filter(x => x !== u.id) : [...pins, u.id]); renderUsers(); }, "x-row-btn")); } });
    return row;
  }));
  if (!list.length) usersList.append(el("p", "w-empty", "No chats here"));
};
handleUserSearch = renderUsers;
userSearch.addEventListener("input", renderUsers);
$$(".w-chips button").forEach(b => b.onclick = () => { filter = b.dataset.f; $$(".w-chips button").forEach(x => x.classList.toggle("on", x === b)); renderUsers(); });

/* Nickname notices come from the database, so they survive reopening */
async function fetchNickEvents(other) {
  const me = state.user.id;
  const { data, error } = await db.from("chat_nickname_events").select("*").or(`and(actor_id.eq.${me},recipient_id.eq.${other}),and(actor_id.eq.${other},recipient_id.eq.${me})`).order("created_at");
  if (error) console.warn(error.message);
  const clear = await db.from("chat_clears").select("cleared_at").eq("user_id", me).eq("other_user_id", other).maybeSingle();
  const since = new Date(clear.data?.cleared_at || 0);
  return (data || []).filter(e => new Date(e.created_at) > since);
}
const noticeText = e => e.actor_id === state.user.id ? e.body.replace(/^.* changed your nickname to /, "You changed their nickname to ").replace(/^.* removed your nickname/, "You removed their nickname") : e.body;
const loadBefore = loadMessages;
loadMessages = async function () {
  const other = state.selectedUser?.id; if (!other) return;
  nickEvents = await fetchNickEvents(other);
  if (state.selectedUser?.id !== other) return;
  await loadBefore();
  nickLive ||= db.channel("w-nick").on("postgres_changes", { event: "INSERT", schema: "public", table: "app_notifications", filter: `user_id=eq.${state.user.id}` }, ({ new: n }) => n.kind === "nickname" && loadMessages()).subscribe();
};
const nickBefore = addNicknameEvent;
addNicknameEvent = async n => { await nickBefore(n); $$(".nickname-system-event").forEach(x => x.remove()); await loadMessages(); };

/* Bubbles: time and ticks inside, notices placed by time */
const renderBefore = renderMessages;
renderMessages = function () {
  renderBefore();
  const nodes = [...messagesContainer.querySelectorAll(":scope > .message")];
  nodes.forEach((node, i) => {
    const m = state.messages[i], meta = node.querySelector(".message-meta"), time = meta?.querySelector(".message-time"), st = meta?.querySelector(".message-status");
    if (time) time.textContent = clock(m.created_at);
    if (st) { st.textContent = m.read_at ? "✓✓" : "✓"; st.title = m.read_at ? `Read ${clock(m.read_at)}` : "Sent"; }
    const bubble = node.querySelector(".message-bubble, .x-voice"); if (bubble && meta) bubble.append(meta);
  });
  if (nickEvents.length) messagesContainer.querySelector(".empty-chat")?.remove();
  nickEvents.forEach(e => {
    const i = state.messages.findIndex(m => new Date(m.created_at) > new Date(e.created_at));
    let before = i < 0 ? null : nodes[i];
    if (before?.previousElementSibling?.classList.contains("x-date")) before = before.previousElementSibling;
    messagesContainer.insertBefore(el("div", "w-notice", `${noticeText(e)} · ${new Date(e.created_at).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`), before);
  });
};

/* Activity also lists nickname changes you made */
const activityBefore = loadActivityNotifications;
loadActivityNotifications = async function () {
  await activityBefore(); if (!state.user) return;
  const { data } = await db.from("chat_nickname_events").select("*").eq("actor_id", state.user.id).order("created_at", { ascending: false }).limit(30);
  $$(".w-mine").forEach(x => x.remove());
  if (data?.length) notificationsList.querySelector(".activity-empty")?.remove();
  (data || []).forEach(e => { const a = el("article", "activity-item w-mine"), c = el("div", "activity-copy"); c.append(el("strong", "", "Nickname changed"), el("p", "", noticeText(e)), el("small", "", new Date(e.created_at).toLocaleString())); a.append(c); notificationsList.append(a); });
};

paint = function () {
  const c = store("color:" + state.selectedUser?.id);
  [["--message-me", c], ["--mine-text", c && "#fff"]].forEach(([k, v]) => v ? chatPanel.style.setProperty(k, v) : chatPanel.style.removeProperty(k));
};
const typed = () => messageForm.classList.toggle("typed", !!messageInput.value.trim());
messageInput.addEventListener("input", typed); setInterval(typed, 400);
