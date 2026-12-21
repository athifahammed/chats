/* CHATS — inbox, conversation, realtime, composer, voice, media, selection. */
import {
  db, state, $, h, icon, on, emit, fmtTime, fmtDay, fmtShort, fmtAgo, fmtDuration, sameDate, debounce, uuid,
  displayName, friendlyError, isTouch, initial,
} from "./core.js?v=20261221b";
import { toast, banner, modal, confirmDialog, promptDialog, popMenu, closeMenu, openViewer, pushBack, busy } from "./ui.js?v=20261221b";
import {
  messageMediaUrl, openLimitedMedia, avatarNode, uploadFile, mediaPathFor, mimeBase, readMediaSize,
  startRecording, voicePlayer, pauseAllAudio, signedUrl,
} from "./media.js?v=20261221b";
import { applyChatTheme, openThemePicker, themeName } from "./themes.js?v=20261221b";

const PAGE = 40;
const QUICK = ["❤️", "😂", "😮", "😢", "🙏", "👍"];
const MORE_EMOJI = ["😀", "😁", "😊", "🥰", "😍", "😘", "😎", "🤩", "🥺", "😭", "😤", "😡", "🤯", "😴", "🤔", "🙄", "😅", "🤣", "😇", "🤗",
  "👏", "🙌", "💪", "👌", "✌️", "🤞", "👀", "🔥", "✨", "🎉", "💯", "💔", "💕", "💖", "🌹", "🌙", "☀️", "⭐", "🍫", "☕"];
const IMAGE_MAX = 15 * 1024 * 1024;
const VIDEO_MAX = 50 * 1024 * 1024;

const C = {
  msgs: new Map(),       // key -> message
  order: [],             // keys, oldest → newest
  nodes: new Map(),      // key -> element
  mediaBlocks: new Map(),// key -> { sig, node, player }
  hides: new Set(),
  views: new Map(),      // message id -> views (limited media)
  clearedAt: null,
  hasMore: false,
  loadingOlder: false,
  replyTo: null,
  editing: null,
  selecting: false,
  selected: new Set(),
  uploads: new Map(),    // key -> { abort, retry }
  dbChannel: null,
  room: null,
  otherOnline: false,
  otherTyping: false,
  typingTimer: null,
  lastTypingSent: 0,
  stopTypingTimer: null,
  newBelow: 0,
  firstUnreadKey: null,
  subscribedOnce: false,
  releaseConvBack: null,
  events: [],            // nickname-change events shown as lines in the chat
};

const els = {};
const keyOf = (m) => (m.client_id ? `c:${m.client_id}` : `i:${m.id}`);
const isMine = (m) => m.sender_id === state.me?.id;
const pairFilter = () => {
  const me = state.me.id, other = state.other.id;
  return `and(sender_id.eq.${me},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${me})`;
};

/* =================================================================== init */
export function initChat() {
  ["inbox-list", "inbox-search", "conversation", "conv-back", "conv-avatar", "conv-name", "conv-status", "conv-info",
   "btn-alert", "btn-conv-menu", "select-bar", "sel-cancel", "sel-count", "sel-copy", "sel-forward", "sel-delete",
   "messages", "messages-inner", "older-sentinel", "typing-row", "scroll-down", "scroll-down-badge", "reply-bar",
   "composer", "btn-attach", "file-input", "msg-input", "btn-send", "btn-mic", "rec-bar", "conv-header", "net-status"]
    .forEach((id) => { els[id] = document.getElementById(id); });
  on("chat-theme-changed", () => placeEvents());

  els["inbox-search"].addEventListener("input", renderInbox);
  els["conv-back"].addEventListener("click", () => closeConversation());
  els["conv-info"].addEventListener("click", openChatInfo);
  els["btn-conv-menu"].addEventListener("click", (e) => conversationMenu(e.currentTarget));
  els["btn-alert"].addEventListener("click", () => emit("emergency"));
  els["sel-cancel"].addEventListener("click", () => setSelecting(false));
  els["sel-copy"].addEventListener("click", copySelected);
  els["sel-forward"].addEventListener("click", forwardSelected);
  els["sel-delete"].addEventListener("click", deleteSelected);
  els["scroll-down"].addEventListener("click", () => scrollToBottom(true));
  els["messages"].addEventListener("scroll", onScroll, { passive: true });

  // composer
  const input = els["msg-input"];
  input.addEventListener("input", () => { autosize(); updateComposer(); sendTyping(); saveDraft(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !isTouch() && !e.isComposing) { e.preventDefault(); submitComposer(); }
    if (e.key === "Escape" && (C.replyTo || C.editing)) { e.preventDefault(); clearReplyEdit(); }
    if (e.key === "ArrowUp" && !input.value) { const last = [...C.order].reverse().map((k) => C.msgs.get(k)).find((m) => isMine(m) && m.id && m.message_type === "text" && !m.deleted_at); if (last) { e.preventDefault(); startEdit(last); } }
  });
  input.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => /^(image|video)\//.test(f.type));
    if (files.length) { e.preventDefault(); openMediaComposer(files); }
  });
  els["btn-send"].addEventListener("click", submitComposer);
  els["btn-attach"].addEventListener("click", () => els["file-input"].click());
  els["file-input"].addEventListener("change", () => {
    const files = [...els["file-input"].files];
    els["file-input"].value = "";
    if (files.length) openMediaComposer(files);
  });
  els["btn-mic"].addEventListener("click", startVoice);

  // drag & drop
  els["conversation"].addEventListener("dragover", (e) => { if (state.conversationOpen && [...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); els["conversation"].classList.add("drop"); } });
  els["conversation"].addEventListener("dragleave", (e) => { if (e.target === els["conversation"]) els["conversation"].classList.remove("drop"); });
  els["conversation"].addEventListener("drop", (e) => {
    els["conversation"].classList.remove("drop");
    const files = [...(e.dataTransfer?.files || [])].filter((f) => /^(image|video)\//.test(f.type));
    if (files.length) { e.preventDefault(); openMediaComposer(files); }
  });

  // older messages
  new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) loadOlder();
  }, { root: els["messages"], rootMargin: "300px 0px 0px 0px" }).observe(els["older-sentinel"]);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.me) { resync(); markReadSoon(); }
  });
  window.addEventListener("online", () => { if (state.me) resync(); setNet(); });
  window.addEventListener("offline", setNet);

  on("profile-updated", () => { renderHeader(); renderInbox(); syncPresenceTracking(); });
  on("open-conversation", () => openConversation());
}

/* ============================================================ data load */
export async function startChat() {
  const [{ data: overview, error }, { data: hides }] = await Promise.all([
    db.rpc("chat_overview"),
    db.from("message_hides").select("message_id").eq("user_id", state.me.id).limit(10000),
  ]);
  if (error) throw error;
  C.hides = new Set((hides || []).map((r) => r.message_id));
  if (!overview) { state.other = null; renderInbox(); return; }
  const { data: other } = await db.from("profiles").select("*").eq("id", overview.other_id).maybeSingle();
  state.other = { ...(other || { id: overview.other_id, display_name: overview.username }), username: overview.username, nickname: overview.nickname };
  state.overview = overview;
  const { data: clear } = await db.from("chat_clears").select("cleared_at").eq("user_id", state.me.id).eq("other_user_id", state.other.id).maybeSingle();
  C.clearedAt = clear?.cleared_at || null;
  setUnread(overview.unread || 0);
  renderInbox();
  renderHeader();
  applyChatTheme();
  subscribe();
  joinRoom();
  db.rpc("mark_delivered").then(() => {});
  loadDraft();
  loadEvents();
}

export function stopChat() {
  if (C.dbChannel) db.removeChannel(C.dbChannel);
  if (C.room) db.removeChannel(C.room);
  C.dbChannel = null; C.room = null; C.subscribedOnce = false;
  C.uploads.forEach((u) => u.abort?.());
  [C.msgs, C.nodes, C.mediaBlocks, C.uploads, C.views].forEach((m) => m.clear());
  C.order = []; C.hides.clear(); C.replyTo = null; C.editing = null; C.selecting = false; C.selected.clear(); C.events = [];
  els["messages-inner"]?.replaceChildren();
  document.getElementById("conversation")?.removeAttribute("data-chat-theme");
  document.getElementById("conversation")?.removeAttribute("style");
  state.conversationOpen = false;
  document.body.classList.remove("conv-open");
}

const refreshOverview = debounce(async () => {
  const { data } = await db.rpc("chat_overview");
  if (!data) return;
  state.overview = data;
  if (state.other) state.other.nickname = data.nickname;
  setUnread(data.unread || 0);
  renderInbox();
}, 350);

function setUnread(n) {
  state.unreadMessages = n;
  emit("badges");
}

/* ================================================================ inbox */
function renderInbox() {
  const list = els["inbox-list"];
  if (!state.other) {
    list.replaceChildren(h("div.empty-state",
      emptyArt("chat"), h("h3", "No conversation yet"),
      h("p", "Your private chat appears here once both CHATS accounts are set up.")));
    return;
  }
  const q = els["inbox-search"].value.trim().toLowerCase();
  const o = state.other;
  const hay = [o.nickname, o.display_name, o.username].filter(Boolean).join(" ").toLowerCase();
  if (q && !hay.includes(q)) {
    list.replaceChildren(h("div.empty-state.small", icon("search"), h("p", `No results for “${els["inbox-search"].value.trim()}”`)));
    return;
  }
  const last = state.overview?.last;
  const unread = state.unreadMessages;
  let preview = "Say hello 👋";
  if (last) {
    const prefix = last.sender_id === state.me.id ? "You: " : "";
    if (last.deleted_at) preview = `${prefix}Message deleted`;
    else if (last.message_type === "image") preview = `${prefix}${last.view_limit ? "View-once photo" : "Photo"}`;
    else if (last.message_type === "video") preview = `${prefix}${last.view_limit ? "View-once video" : "Video"}`;
    else if (last.message_type === "audio") preview = `${prefix}Voice message`;
    else preview = prefix + (last.content || "");
  }
  const typing = C.otherTyping;
  const row = h(`button.chat-row${state.conversationOpen ? ".active" : ""}${unread ? ".unread" : ""}`, { type: "button", "aria-label": `Open chat with ${displayName(o)}` },
    h("span.chat-row-avatar", avatarNode(o, "lg"), C.otherOnline && o.show_online !== false ? h("span.online-dot") : null),
    h("span.chat-row-main",
      h("span.chat-row-top", h("strong", displayName(o)), h("small", last ? fmtShort(last.created_at) : "")),
      h("span.chat-row-bottom",
        h(`span.chat-row-preview${typing ? ".typing" : ""}`,
          !typing && last && last.sender_id === state.me.id && !last.deleted_at ? tickIcon(last) : null,
          typing ? "typing…" : preview),
        unread ? h("span.badge.pop", unread > 99 ? "99+" : String(unread)) : null)));
  row.addEventListener("click", () => openConversation());
  list.replaceChildren(row);
}

function tickIcon(m) {
  const seen = m.read_at && state.other?.read_receipts !== false;
  if (seen) return h("span.tick.seen", { title: "Seen" }, icon("checks"));
  if (m.delivered_at || m.read_at) return h("span.tick", { title: "Delivered" }, icon("checks"));
  return h("span.tick", { title: "Sent" }, icon("check"));
}

function emptyArt(kind) {
  const art = {
    chat: `<svg viewBox="0 0 160 120" class="empty-art" aria-hidden="true"><defs><linearGradient id="ga" x1="0" x2="1"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent-2)"/></linearGradient></defs>
      <circle cx="80" cy="60" r="52" fill="var(--accent-soft)"/><rect x="34" y="30" width="62" height="40" rx="16" fill="url(#ga)"/><path d="M48 70l-6 12 16-12z" fill="var(--accent)"/>
      <rect x="66" y="52" width="60" height="36" rx="15" fill="var(--surface)" stroke="var(--line)"/><path d="M112 88l8 10-16-10z" fill="var(--surface)"/>
      <path d="M93 66.5c-3.3-2.6-7-5.5-7-8.4a3.6 3.6 0 0 1 7-1.2 3.6 3.6 0 0 1 7 1.2c0 2.9-3.7 5.8-7 8.4z" fill="var(--accent-2)"/>
      <circle cx="52" cy="50" r="3" fill="#fff"/><circle cx="64" cy="50" r="3" fill="#fff" opacity=".8"/><circle cx="76" cy="50" r="3" fill="#fff" opacity=".6"/></svg>`,
  };
  return h("div", { html: art[kind] || art.chat });
}

/* ========================================================= conversation */
export async function openConversation() {
  if (!state.other) return;
  emit("navigate", "chats");
  if (!state.conversationOpen) {
    state.conversationOpen = true;
    document.body.classList.add("conv-open");
    C.releaseConvBack = pushBack(() => closeConversation(true));
    renderInbox();
    renderHeader();
    els["conversation"].classList.add("is-open");
    requestAnimationFrame(autosize);
    await loadInitial();
  }
  if (!isTouch()) els["msg-input"].focus({ preventScroll: true });
}

export function closeConversation(fromBack) {
  if (!state.conversationOpen) return;
  state.conversationOpen = false;
  document.body.classList.remove("conv-open");
  els["conversation"].classList.remove("is-open");
  setSelecting(false);
  pauseAllAudio();
  closeMenu();
  if (!fromBack && C.releaseConvBack) C.releaseConvBack();
  C.releaseConvBack = null;
  sendTyping(true);
  renderInbox();
}

function renderHeader() {
  const o = state.other;
  if (!o) return;
  els["conv-avatar"].replaceChildren(...[avatarNode(o, "md"), C.otherOnline && o.show_online !== false ? h("span.online-dot") : null].filter(Boolean));
  els["conv-name"].textContent = displayName(o);
  let status = "";
  if (C.otherTyping) status = "typing…";
  else if (C.otherOnline && o.show_online !== false) status = "Online";
  else if (o.show_online !== false && o.last_seen) status = `Last seen ${fmtAgo(o.last_seen)}`;
  else status = o.username ? `@${o.username}` : "";
  els["conv-status"].textContent = status;
  els["conv-status"].classList.toggle("is-typing", C.otherTyping);
  els["conv-status"].classList.toggle("is-online", !C.otherTyping && C.otherOnline);
}
setInterval(() => { if (state.other && !C.otherOnline) renderHeader(); }, 60000);

async function loadInitial() {
  C.msgs.clear(); C.nodes.clear(); C.mediaBlocks.clear(); C.order = []; C.newBelow = 0;
  els["messages-inner"].replaceChildren(skeleton());
  let q = db.from("messages").select("*").or(pairFilter()).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE);
  if (C.clearedAt) q = q.gt("created_at", C.clearedAt);
  const { data, error } = await q;
  if (error) {
    els["messages-inner"].replaceChildren(h("div.empty-state.small", icon("info"), h("p", friendlyError(error)),
      h("button.btn.btn-ghost", { type: "button", on: { click: loadInitial } }, "Try again")));
    return;
  }
  const rows = (data || []).reverse().filter((m) => !C.hides.has(m.id));
  C.hasMore = (data || []).length === PAGE;
  els["messages-inner"].replaceChildren();
  rows.forEach((m) => { const k = keyOf(m); C.msgs.set(k, m); C.order.push(k); });
  await loadViews(rows);
  const firstUnread = rows.find((m) => !isMine(m) && !m.read_at && !m.deleted_at);
  C.firstUnreadKey = firstUnread ? keyOf(firstUnread) : null;
  renderAll();
  requestAnimationFrame(() => {
    const target = C.firstUnreadKey && C.nodes.get(C.firstUnreadKey);
    if (target && target.offsetTop > els["messages"].clientHeight) target.scrollIntoView({ block: "center" });
    else scrollToBottom(false);
  });
  markReadSoon();
}

function skeleton() {
  return h("div.msg-skeleton", ...[0.55, 0.35, 0.7, 0.4, 0.6].map((w, i) => h(`div.skel-bubble${i % 2 ? ".mine" : ""}`, { style: { width: `${w * 100}%` } })));
}

async function loadOlder() {
  if (!state.conversationOpen || !C.hasMore || C.loadingOlder || !C.order.length) return;
  C.loadingOlder = true;
  els["older-sentinel"].classList.add("loading");
  const oldest = C.msgs.get(C.order.find((k) => C.msgs.get(k).id));
  let q = db.from("messages").select("*").or(pairFilter()).lt("created_at", oldest.created_at)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE);
  if (C.clearedAt) q = q.gt("created_at", C.clearedAt);
  const { data, error } = await q;
  C.loadingOlder = false;
  els["older-sentinel"].classList.remove("loading");
  if (error) return toast(friendlyError(error), { kind: "error" });
  C.hasMore = (data || []).length === PAGE;
  const rows = (data || []).reverse().filter((m) => !C.hides.has(m.id) && !C.msgs.has(keyOf(m)));
  if (!rows.length) return;
  await loadViews(rows);
  const scroller = els["messages"];
  const before = scroller.scrollHeight - scroller.scrollTop;
  C.order = [...rows.map(keyOf), ...C.order];
  rows.forEach((m) => C.msgs.set(keyOf(m), m));
  renderAll();
  scroller.scrollTop = scroller.scrollHeight - before;
}

async function loadViews(rows) {
  const ids = rows.filter((m) => m.view_limit && m.id).map((m) => m.id);
  if (!ids.length) return;
  const { data } = await db.from("media_views").select("message_id,viewer_id,views").in("message_id", ids);
  const totals = new Map();
  (data || []).forEach((v) => totals.set(v.message_id, (totals.get(v.message_id) || 0) + v.views));
  ids.forEach((id) => C.views.set(id, totals.get(id) || 0));
}

/* Re-fetch after reconnecting so nothing is missed. */
const resync = debounce(async () => {
  if (!state.me || !state.other) return;
  refreshOverview();
  db.rpc("mark_delivered").then(() => {});
  if (!state.conversationOpen) return;
  let q = db.from("messages").select("*").or(pairFilter()).order("created_at", { ascending: false }).limit(PAGE);
  if (C.clearedAt) q = q.gt("created_at", C.clearedAt);
  const { data } = await q;
  if (!data) return;
  await loadViews(data);
  data.reverse().forEach((m) => upsertMessage(m, { quiet: true }));
  markReadSoon();
}, 300);

/* =============================================================== render */
function renderAll() {
  const inner = els["messages-inner"];
  inner.replaceChildren();
  C.nodes.clear();
  if (!C.order.length) {
    inner.append(h("div.empty-state.conv-empty-state", emptyArt("chat"),
      h("h3", "This is your private space"), h("p", `Messages between you and ${displayName(state.other)} appear here.`)));
    placeEvents();
    return;
  }
  C.order.forEach((k) => inner.append(buildNode(C.msgs.get(k))));
  regroup();
}

/* ------------------------------------------- system lines (nickname, theme) */
async function loadEvents() {
  if (!state.me || !state.other) return;
  const me = state.me.id, other = state.other.id;
  const { data } = await db.from("chat_nickname_events").select("id,actor_id,recipient_id,body,created_at")
    .or(`and(actor_id.eq.${me},recipient_id.eq.${other}),and(actor_id.eq.${other},recipient_id.eq.${me})`)
    .order("created_at", { ascending: true }).limit(300);
  C.events = data || [];
  if (state.conversationOpen) placeEvents();
}

function nicknameText(e) {
  const o = state.other || {};
  const theirName = o.display_name || o.username || "them";
  if (e.actor_id !== state.me?.id) return e.body;
  const m = /to\s*[“"](.*)[”"]\.?\s*$/s.exec(e.body || "");
  if (m) return `You set ${theirName}'s nickname to “${m[1]}”.`;
  if (/removed/i.test(e.body || "")) return `You removed ${theirName}'s nickname.`;
  return e.body;
}

function themeEvents() {
  const list = [];
  const add = (p, mine) => {
    const t = p?.notify_prefs?.chat_theme;
    if (!t?.at || !t.id) return;
    const who = mine ? "You" : (state.other?.display_name || state.other?.username || "They");
    list.push({ created_at: t.at, text: `${who} changed the chat theme to ${themeName(t.id)}.` });
  };
  add(state.profile, true);
  add(state.other, false);
  return list;
}

function placeEvents() {
  const inner = els["messages-inner"];
  if (!inner) return;
  inner.querySelectorAll(".sys-event").forEach((n) => n.remove());
  if (!state.conversationOpen) return;
  const all = [...C.events.map((e) => ({ created_at: e.created_at, text: nicknameText(e) })), ...themeEvents()]
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const loaded = C.order.map((k) => C.msgs.get(k)).filter((m) => m && !m._pending);
  const oldest = loaded[0]?.created_at;
  all.forEach((e) => {
    const t = new Date(e.created_at);
    if (C.clearedAt && t <= new Date(C.clearedAt)) return;
    if (oldest && C.hasMore && t < new Date(oldest)) return; // older than what's loaded
    const node = h("div.sys-event", h("span", e.text));
    const next = loaded.find((m) => new Date(m.created_at) > t);
    const target = next && C.nodes.get(keyOf(next));
    if (!target) {
      const pending = C.order.map((k) => C.msgs.get(k)).find((m) => m?._pending);
      const pNode = pending && C.nodes.get(keyOf(pending));
      if (pNode) pNode.before(node); else inner.append(node);
      return;
    }
    let anchor = target;
    while (anchor.previousElementSibling && anchor.previousElementSibling.matches(".day-sep, .unread-sep") && !sameDate(e.created_at, next.created_at)) anchor = anchor.previousElementSibling;
    anchor.before(node);
  });
}

function regroup() {
  const inner = els["messages-inner"];
  inner.querySelectorAll(".day-sep, .unread-sep, .sys-event").forEach((n) => n.remove());
  inner.querySelector(".conv-empty-state")?.remove();
  if (!C.order.length) { renderAll(); return; }
  let prev = null;
  C.order.forEach((k, i) => {
    const m = C.msgs.get(k), node = C.nodes.get(k);
    if (!node) return;
    if (!prev || !sameDate(prev.created_at, m.created_at)) node.before(h("div.day-sep", h("span", fmtDay(m.created_at))));
    if (k === C.firstUnreadKey) node.before(h("div.unread-sep", h("span", "New messages")));
    const next = C.msgs.get(C.order[i + 1]);
    const joinPrev = prev && prev.sender_id === m.sender_id && sameDate(prev.created_at, m.created_at) && (new Date(m.created_at) - new Date(prev.created_at)) < 5 * 60000 && k !== C.firstUnreadKey;
    const joinNext = next && next.sender_id === m.sender_id && sameDate(next.created_at, m.created_at) && (new Date(next.created_at) - new Date(m.created_at)) < 5 * 60000 && C.order[i + 1] !== C.firstUnreadKey;
    node.classList.toggle("g-first", !joinPrev);
    node.classList.toggle("g-last", !joinNext);
    prev = m;
  });
  placeEvents();
}

function buildNode(m) {
  const k = keyOf(m);
  const node = h("div.msg", { dataset: { key: k } });
  fillNode(node, m);
  attachGestures(node, k);
  C.nodes.set(k, node);
  return node;
}

function fillNode(node, m) {
  const mine = isMine(m);
  const k = keyOf(m);
  node.className = `msg ${mine ? "mine" : "theirs"}${node.classList.contains("g-first") ? " g-first" : ""}${node.classList.contains("g-last") ? " g-last" : ""}`;
  if (C.selected.has(k)) node.classList.add("selected");
  if (m._pending) node.classList.add("pending");
  if (m._failed) node.classList.add("failed");
  const deleted = !!m.deleted_at;
  const wrap = h("div.bubble-wrap");
  if (m.forwarded && !deleted) wrap.append(h("div.fwd-label", icon("forward"), "Forwarded"));
  if (m.reply_to && !deleted) wrap.append(replyQuote(m.reply_to));

  const bubble = h("div.bubble");
  const meta = h("span.meta",
    m.edited_at && !deleted ? h("span.edited", "edited") : null,
    h("time", { datetime: m.created_at }, fmtTime(m.created_at)),
    mine && !deleted ? statusIcon(m, node) : null);

  if (deleted) {
    bubble.classList.add("is-deleted");
    bubble.append(icon("trash"), h("span", mine ? "You deleted this message" : "This message was deleted"), meta);
  } else if (m.message_type === "text") {
    const text = m.content || "";
    if (/^(\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s){1,8}$/u.test(text) && [...text.trim()].length <= 6) bubble.classList.add("jumbo");
    bubble.append(h("span.text", linkify(text)), meta);
  } else {
    bubble.classList.add(`is-${m.message_type}`);
    bubble.append(mediaBlock(m, k));
    if (m.content) bubble.append(h("span.text.caption", linkify(m.content)));
    bubble.append(meta);
  }
  wrap.append(bubble);

  const reactions = Object.entries(m.reactions || {});
  if (reactions.length && !deleted) {
    const groups = {};
    reactions.forEach(([uid, e]) => { (groups[e] ||= []).push(uid); });
    wrap.append(h("div.reactions", ...Object.entries(groups).map(([e, uids]) =>
      h(`button.reaction${uids.includes(state.me.id) ? ".mine" : ""}`, {
        type: "button", "aria-label": `${e} reaction${uids.length > 1 ? `, ${uids.length}` : ""}`,
        on: { click: (ev) => { ev.stopPropagation(); react(m, e); } },
      }, e, uids.length > 1 ? h("small", String(uids.length)) : null))));
  }

  const check = h("span.sel-check", { "aria-hidden": "true" }, icon("check"));
  const actions = (!deleted || mine) && m.id ? h("div.msg-actions",
    !deleted ? h("button.msg-act", { type: "button", "aria-label": "React", on: { click: (e) => { e.stopPropagation(); openMessageMenu(k, e.currentTarget, true); } } }, icon("smile")) : null,
    !deleted ? h("button.msg-act", { type: "button", "aria-label": "Reply", on: { click: (e) => { e.stopPropagation(); startReply(m); } } }, icon("reply")) : null,
    h("button.msg-act", { type: "button", "aria-label": "More actions", on: { click: (e) => { e.stopPropagation(); openMessageMenu(k, e.currentTarget); } } }, icon("more"))) : null;
  node.replaceChildren(check, wrap, actions || "");
}

function statusIcon(m, node) {
  if (m._failed) {
    const b = h("button.retry", { type: "button", "aria-label": "Failed to send. Retry", title: "Failed — tap to retry" }, icon("info"));
    b.addEventListener("click", (e) => { e.stopPropagation(); retry(keyOf(m)); });
    return b;
  }
  if (m._pending) return h("span.tick.pending", { title: "Sending" }, icon("clock"));
  return tickIcon(m);
}

function replyQuote(id) {
  const target = [...C.msgs.values()].find((x) => x.id === id);
  const quote = h("button.quote", { type: "button" });
  const fill = (t) => {
    if (!t) { quote.replaceChildren(h("strong", "Original message"), h("span", "Not loaded")); return; }
    const who = isMine(t) ? "You" : displayName(state.other);
    quote.replaceChildren(h("strong", who), h("span", snippet(t)));
  };
  if (target) fill(target);
  else {
    fill(null);
    db.from("messages").select("id,sender_id,content,message_type,deleted_at,view_limit").eq("id", id).maybeSingle().then(({ data }) => fill(data));
  }
  quote.addEventListener("click", (e) => {
    e.stopPropagation();
    const k = [...C.msgs.entries()].find(([, x]) => x.id === id)?.[0];
    const node = k && C.nodes.get(k);
    if (node) { node.scrollIntoView({ block: "center", behavior: "smooth" }); node.classList.remove("flash"); void node.offsetWidth; node.classList.add("flash"); }
    else toast("That message is further back in the chat.");
  });
  return quote;
}

function snippet(m) {
  if (!m) return "";
  if (m.deleted_at) return "Deleted message";
  if (m.message_type === "image") return m.view_limit ? "View-once photo" : "Photo";
  if (m.message_type === "video") return m.view_limit ? "View-once video" : "Video";
  if (m.message_type === "audio") return "Voice message";
  return (m.content || "").slice(0, 120);
}

function linkify(text) {
  const frag = document.createDocumentFragment();
  const re = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/gi;
  let last = 0, match;
  while ((match = re.exec(text))) {
    if (match.index > last) frag.append(text.slice(last, match.index));
    const a = h("a", { href: match[0], target: "_blank", rel: "noopener noreferrer nofollow" }, match[0]);
    a.addEventListener("click", (e) => e.stopPropagation());
    frag.append(a);
    last = match.index + match[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

/* ---------------------------------------------------------- media blocks */
function limitLabel(n) { return n === 1 ? "View once" : n === 2 ? "View twice" : ""; }

function mediaSig(m) {
  const views = C.views.get(m.id) || 0;
  return [m.media_path || m.file_url || m._localUrl, m.view_limit, m.media_expired_at ? 1 : 0, views, m._pending ? 1 : 0, m._failed ? 1 : 0].join("|");
}

function mediaBlock(m, k) {
  const cached = C.mediaBlocks.get(k);
  const sig = mediaSig(m);
  if (cached && cached.sig === sig) return cached.node;
  cached?.player?.destroy?.();
  let node, player = null;
  const mine = isMine(m);
  // Limited (view once / twice) media shows as a card for both people; the
  // sender only sees the local preview while the upload is in progress.
  if (m.view_limit && !(m._localUrl && (m._pending || m._failed))) node = limitedCard(m, mine);
  else if (m.message_type === "audio") {
    player = voicePlayer({ message: m, mine, getUrl: async () => m._localUrl || (await messageMediaUrl(m)) });
    node = player.node;
  } else node = visualMedia(m);
  if (m._pending || m._failed) node = withUpload(node, m, k);
  C.mediaBlocks.set(k, { sig, node, player });
  return node;
}

function visualMedia(m) {
  const isVideo = m.message_type === "video";
  const box = h(`button.media${isVideo ? ".video" : ""}`, { type: "button", "aria-label": isVideo ? "Open video" : "Open photo" });
  const set = (url) => {
    if (!url) { box.classList.add("missing"); box.replaceChildren(icon(isVideo ? "video" : "image"), h("span", "Media unavailable")); return; }
    if (isVideo) {
      const v = h("video", { src: `${url}#t=0.1`, muted: true, playsInline: true, preload: "metadata" });
      v.addEventListener("loadedmetadata", () => { box.classList.add("ready"); if (Number.isFinite(v.duration)) dur.textContent = fmtDuration(v.duration * 1000); box.style.aspectRatio = `${v.videoWidth || 4} / ${v.videoHeight || 3}`; });
      const dur = h("span.media-dur");
      box.replaceChildren(v, h("span.media-play", icon("play")), dur);
    } else {
      const img = h("img", { alt: m.file_name || "Photo", loading: "lazy", decoding: "async", draggable: false });
      img.addEventListener("load", () => { box.classList.add("ready"); if (img.naturalWidth) box.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`; });
      img.addEventListener("error", () => set(null));
      img.src = url;
      box.replaceChildren(img);
    }
  };
  box.classList.add("loading");
  if (m._localUrl) set(m._localUrl);
  else messageMediaUrl(m).then(set);
  box.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (C.selecting || m._pending) return;
    const url = m._localUrl || (await messageMediaUrl(m));
    if (!url) return toast("This file is no longer available.", { kind: "error" });
    openViewer({
      type: isVideo ? "video" : "image", src: url, caption: `${isMine(m) ? "You" : displayName(state.other)} · ${fmtDay(m.created_at)} ${fmtTime(m.created_at)}`,
      allowDownload: true, onDownload: () => downloadMedia(m),
    });
  });
  return box;
}

function limitedCard(m, mine) {
  const views = C.views.get(m.id) || 0;
  const limit = m.view_limit;
  const expired = !!m.media_expired_at || (!mine && views >= limit);
  const kind = m.message_type === "image" ? "Photo" : m.message_type === "video" ? "Video" : "Voice message";
  let status;
  if (mine) status = m.media_expired_at ? "Opened" : views > 0 ? `Opened ${views} of ${limit}` : "Not opened yet";
  else status = expired ? "Opened" : limit - views === 1 && limit === 2 ? "1 view left" : "Tap to view";
  const card = h(`button.limited${expired ? ".expired" : ""}`, { type: "button", "aria-label": `${limitLabel(limit)} ${kind}. ${status}` },
    h("span.limited-icon", icon(limit === 1 ? "once" : "twice")),
    h("span.limited-copy", h("strong", kind), h("small", `${limitLabel(limit)} · ${status}`)));
  card.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (C.selecting) return;
    if (expired && !mine) return toast(`This ${kind.toLowerCase()} has been opened and is no longer available.`);
    if (mine && m.media_expired_at) return toast(`Your ${kind.toLowerCase()} was opened and has expired.`);
    if (!mine) {
      const ok = await confirmDialog({
        title: `${limitLabel(limit)} ${kind.toLowerCase()}`,
        message: limit - views === 1 ? `You can open this ${kind.toLowerCase()} one time. It disappears when you close it.` : `You can open this ${kind.toLowerCase()} ${limit - views} more times.`,
        confirmLabel: "Open", iconName: limit === 1 ? "once" : "twice",
      });
      if (!ok) return;
    }
    card.classList.add("loading");
    try {
      let url, remaining = null;
      if (mine) url = await messageMediaUrl(m);
      else {
        const r = await openLimitedMedia(m);
        if (!r.ok) { card.classList.remove("loading"); C.views.set(m.id, limit); refreshNode(keyOf(m)); return toast(`This ${kind.toLowerCase()} is no longer available.`); }
        url = r.url; remaining = r.remaining;
        C.views.set(m.id, limit - (remaining ?? 0));
      }
      card.classList.remove("loading");
      if (!url) return toast("This file is no longer available.", { kind: "error" });
      const badge = mine ? limitLabel(limit) : remaining === 0 ? "Last view — it disappears when you close it" : `${remaining} view left`;
      if (m.message_type === "audio") return playLimitedAudio(m, url, badge, () => refreshNode(keyOf(m)));
      openViewer({ type: m.message_type === "video" ? "video" : "image", src: url, caption: kind, badge, allowDownload: false, onClose: () => refreshNode(keyOf(m)) });
    } catch (err) {
      card.classList.remove("loading");
      toast(friendlyError(err), { kind: "error" });
    }
  });
  return card;
}

function playLimitedAudio(m, url, badge, onDone) {
  const player = voicePlayer({ message: m, mine: isMine(m), getUrl: async () => url });
  modal({
    title: "Voice message", subtitle: badge, iconName: m.view_limit === 1 ? "once" : "twice",
    body: [player.node], actions: [{ label: "Close", kind: "primary" }],
    onClose: () => { player.destroy(); onDone(); },
  });
  setTimeout(() => player.node.querySelector(".voice-play")?.click(), 120);
}

function withUpload(node, m, k) {
  const wrap = h("div.upload-wrap", node);
  if (m._failed) {
    wrap.append(h("div.upload-overlay.failed",
      h("button.btn.btn-small.btn-light", { type: "button", on: { click: (e) => { e.stopPropagation(); retry(k); } } }, icon("refresh"), "Retry"),
      h("button.btn.btn-small.btn-ghost-light", { type: "button", on: { click: (e) => { e.stopPropagation(); removeLocal(k); } } }, "Remove")));
  } else {
    const ring = h("div.progress-ring", { style: { "--p": String(m._progress || 0) } }, h("span", `${Math.round((m._progress || 0) * 100)}%`));
    const cancel = h("button.upload-cancel", { type: "button", "aria-label": "Cancel upload", on: { click: (e) => { e.stopPropagation(); C.uploads.get(k)?.abort?.(); removeLocal(k); } } }, icon("close"));
    wrap.append(h("div.upload-overlay", ring, cancel));
  }
  return wrap;
}

function setProgress(k, p) {
  const m = C.msgs.get(k);
  if (!m) return;
  m._progress = p;
  const ring = C.nodes.get(k)?.querySelector(".progress-ring");
  if (ring) { ring.style.setProperty("--p", String(p)); ring.firstChild.textContent = `${Math.round(p * 100)}%`; }
}

async function downloadMedia(m) {
  try {
    const url = await messageMediaUrl(m);
    const blob = await (await fetch(url)).blob();
    const a = h("a", { href: URL.createObjectURL(blob), download: m.file_name || `chats-${m.id}.${(blob.type.split("/")[1] || "bin").split(";")[0]}` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch {
    toast("Couldn't download the file.", { kind: "error" });
  }
}

/* ======================================================== state updates */
function insertKey(k) {
  const m = C.msgs.get(k);
  const t = new Date(m.created_at).getTime();
  let i = C.order.length;
  if (!m._pending) {
    while (i > 0) {
      const p = C.msgs.get(C.order[i - 1]);
      if (p._pending || new Date(p.created_at).getTime() > t || (p.created_at === m.created_at && (p.id || 0) > (m.id || 0))) i--;
      else break;
    }
  }
  C.order.splice(i, 0, k);
  const node = buildNode(m);
  node.classList.add("enter");
  const inner = els["messages-inner"];
  inner.querySelector(".conv-empty-state")?.remove();
  const nextNode = C.nodes.get(C.order[i + 1]);
  if (nextNode) nextNode.before(node); else inner.append(node);
  regroup();
}

function upsertMessage(m, { quiet = false } = {}) {
  if (C.hides.has(m.id)) return;
  if (C.clearedAt && new Date(m.created_at) <= new Date(C.clearedAt)) return;
  let k = keyOf(m);
  if (!C.msgs.has(k) && m.id) {
    const existing = [...C.msgs.entries()].find(([, x]) => x.id === m.id);
    if (existing) k = existing[0];
  }
  const prev = C.msgs.get(k);
  if (prev) {
    if (prev._localUrl && !m._localUrl) m._localUrl = prev._localUrl;
    const moved = prev._pending && !m._pending;
    C.msgs.set(k, m);
    if (moved) {
      C.order = C.order.filter((x) => x !== k);
      C.nodes.get(k)?.remove();
      C.nodes.delete(k);
      insertKey(k);
    } else refreshNode(k);
    return;
  }
  C.msgs.set(k, m);
  const atBottom = isAtBottom();
  insertKey(k);
  if (isMine(m) || atBottom) scrollToBottom(!quiet);
  else if (!quiet) { C.newBelow++; updateScrollButton(); }
}

function refreshNode(k) {
  const node = C.nodes.get(k), m = C.msgs.get(k);
  if (!node || !m) return;
  fillNode(node, m);
}

function removeKey(k) {
  const node = C.nodes.get(k);
  C.msgs.delete(k);
  C.order = C.order.filter((x) => x !== k);
  C.nodes.delete(k);
  C.mediaBlocks.get(k)?.player?.destroy?.();
  C.mediaBlocks.delete(k);
  C.selected.delete(k);
  if (node) { node.classList.add("leave"); setTimeout(() => { node.remove(); regroup(); }, 180); }
  updateSelectionBar();
}

function removeLocal(k) {
  const m = C.msgs.get(k);
  if (m?._localUrl) URL.revokeObjectURL(m._localUrl);
  C.uploads.delete(k);
  removeKey(k);
}

/* ============================================================ scrolling */
function isAtBottom() {
  const s = els["messages"];
  return s.scrollHeight - s.scrollTop - s.clientHeight < 140;
}
function scrollToBottom(smooth) {
  const s = els["messages"];
  s.scrollTo({ top: s.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  C.newBelow = 0;
  updateScrollButton();
}
function onScroll() {
  if (isAtBottom()) { C.newBelow = 0; markReadSoon(); }
  updateScrollButton();
}
function updateScrollButton() {
  const show = state.conversationOpen && !isAtBottom();
  els["scroll-down"].classList.toggle("show", show);
  els["scroll-down-badge"].textContent = C.newBelow ? String(C.newBelow) : "";
  els["scroll-down-badge"].hidden = !C.newBelow;
}

/* ======================================================= read / delivered */
const markReadSoon = debounce(async () => {
  if (!state.conversationOpen || document.visibilityState !== "visible" || !state.other) return;
  const hasUnread = [...C.msgs.values()].some((m) => !isMine(m) && !m.read_at);
  if (!hasUnread && !state.unreadMessages) return;
  const { error } = await db.rpc("mark_read", { p_other: state.other.id });
  if (!error) {
    const now = new Date().toISOString();
    C.msgs.forEach((m) => { if (!isMine(m) && !m.read_at && m.id) m.read_at = now; });
    setUnread(0);
    refreshOverview();
    emit("messages-read");
  }
}, 250);

const markDeliveredSoon = debounce(() => db.rpc("mark_delivered").then(() => {}), 300);

/* ============================================================== realtime */
function subscribe() {
  if (C.dbChannel) db.removeChannel(C.dbChannel);
  const me = state.me.id;
  C.dbChannel = db.channel(`db:${me}:${Date.now()}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `receiver_id=eq.${me}` }, onMessageChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `sender_id=eq.${me}` }, onMessageChange)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "message_hides", filter: `user_id=eq.${me}` }, ({ new: r }) => {
      C.hides.add(r.message_id);
      const k = [...C.msgs.entries()].find(([, x]) => x.id === r.message_id)?.[0];
      if (k) removeKey(k);
      refreshOverview();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "chat_nicknames", filter: `set_by=eq.${me}` }, ({ new: r }) => {
      if (!state.other || !r || r.owner_id !== state.other.id) return;
      state.other.nickname = r.nickname;
      renderHeader(); renderInbox(); emit("nickname-changed");
      loadEvents();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "chat_nicknames", filter: `owner_id=eq.${me}` }, () => loadEvents())
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "profiles" }, ({ new: p }) => {
      if (!p) return;
      if (p.id === me) { state.profile = { ...state.profile, ...p }; emit("my-profile-remote", p); applyChatTheme(); placeEvents(); return; }
      if (state.other && p.id === state.other.id) {
        state.other = { ...state.other, ...p };
        renderHeader(); renderInbox(); applyChatTheme(); placeEvents();
        C.order.forEach((k) => { const m = C.msgs.get(k); if (isMine(m) && m.read_at) refreshNode(k); });
      }
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "app_notifications", filter: `user_id=eq.${me}` }, ({ new: n }) => emit("notification", n))
    .on("postgres_changes", { event: "*", schema: "public", table: "user_alerts" }, (p) => emit("alert-change", p))
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        setNet(true);
        if (C.subscribedOnce) resync();
        C.subscribedOnce = true;
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setNet(false);
    });
}

function setNet(connected) {
  const el = els["net-status"];
  if (!el) return;
  const offline = !navigator.onLine;
  if (offline) { el.textContent = "Offline — waiting for network"; el.hidden = false; return; }
  if (connected === false) { el.textContent = "Reconnecting…"; el.hidden = false; return; }
  if (connected === true) el.hidden = true;
}

function onMessageChange(payload) {
  const m = payload.new;
  if (!m || !state.other) return;
  const other = state.other.id, me = state.me.id;
  const inPair = (m.sender_id === me && m.receiver_id === other) || (m.sender_id === other && m.receiver_id === me);
  if (!inPair) return;
  if (payload.eventType === "INSERT") {
    if (m.receiver_id === me) {
      markDeliveredSoon();
      const viewing = state.conversationOpen && document.visibilityState === "visible" && state.page === "chats";
      if (!viewing) emit("incoming-message", m);
      else if (!isAtBottom()) { /* counted by upsert */ }
      if (C.otherTyping) { C.otherTyping = false; renderHeader(); hideTyping(); }
    }
    if (state.conversationOpen) { upsertMessage(m); if (m.receiver_id === me) markReadSoon(); }
    refreshOverview();
  } else if (payload.eventType === "UPDATE") {
    if (m.view_limit && m.media_expired_at && isMine(m)) C.views.set(m.id, m.view_limit);
    if (m.view_limit && isMine(m) && !m.media_expired_at) {
      db.from("media_views").select("views").eq("message_id", m.id).then(({ data }) => {
        const v = (data || []).reduce((a, r) => a + r.views, 0);
        C.views.set(m.id, v);
        const k = [...C.msgs.entries()].find(([, x]) => x.id === m.id)?.[0];
        if (k) refreshNode(k);
      });
    }
    if (state.conversationOpen) {
      const k = [...C.msgs.entries()].find(([, x]) => x.id === m.id)?.[0];
      if (k) {
        const prev = C.msgs.get(k);
        C.msgs.set(k, { ...m, _localUrl: prev?._localUrl });
        refreshNode(k);
        if (m.deleted_at && !prev?.deleted_at) C.mediaBlocks.get(k)?.player?.destroy?.();
      }
    }
    refreshOverview();
  }
}

/* typing + presence (broadcast channel shared by the two accounts) */
function joinRoom() {
  if (C.room) db.removeChannel(C.room);
  const ids = [state.me.id, state.other.id].sort();
  C.room = db.channel(`room:${ids[0]}:${ids[1]}`, { config: { presence: { key: state.me.id }, broadcast: { self: false } } });
  C.room
    .on("presence", { event: "sync" }, () => {
      const online = Object.keys(C.room.presenceState()).includes(state.other.id);
      if (online !== C.otherOnline) { C.otherOnline = online; renderHeader(); renderInbox(); }
    })
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      if (payload?.from !== state.other.id) return;
      clearTimeout(C.typingTimer);
      if (payload.typing) {
        C.otherTyping = true; showTyping();
        C.typingTimer = setTimeout(() => { C.otherTyping = false; hideTyping(); renderHeader(); renderInbox(); }, 5000);
      } else { C.otherTyping = false; hideTyping(); }
      renderHeader(); renderInbox();
    })
    .subscribe((status) => { if (status === "SUBSCRIBED") syncPresenceTracking(); });
}

function syncPresenceTracking() {
  if (!C.room) return;
  if (state.profile?.show_online !== false && document.visibilityState === "visible") C.room.track({ at: Date.now() }).catch(() => {});
  else C.room.untrack().catch(() => {});
}
document.addEventListener("visibilitychange", syncPresenceTracking);

function showTyping() {
  const row = els["typing-row"];
  row.hidden = false;
  row.classList.add("show");
  if (isAtBottom()) requestAnimationFrame(() => scrollToBottom(true));
}
function hideTyping() {
  els["typing-row"].classList.remove("show");
  els["typing-row"].hidden = true;
}

function sendTyping(stop = false) {
  if (!C.room || state.profile?.show_typing === false) return;
  clearTimeout(C.stopTypingTimer);
  if (stop || !els["msg-input"].value.trim()) {
    if (C.lastTypingSent) C.room.send({ type: "broadcast", event: "typing", payload: { from: state.me.id, typing: false } });
    C.lastTypingSent = 0;
    return;
  }
  const now = Date.now();
  if (now - C.lastTypingSent > 2500) {
    C.lastTypingSent = now;
    C.room.send({ type: "broadcast", event: "typing", payload: { from: state.me.id, typing: true } });
  }
  C.stopTypingTimer = setTimeout(() => sendTyping(true), 3500);
}

/* ============================================================ composer */
function autosize() {
  const t = els["msg-input"];
  if (!t.offsetParent) { t.style.height = ""; return; }
  t.style.height = "auto";
  t.style.height = `${Math.min(t.scrollHeight, 140)}px`;
}
function updateComposer() {
  const has = !!els["msg-input"].value.trim();
  els["composer"].classList.toggle("has-text", has || !!C.editing);
}
const draftKey = () => `chats_draft_${state.me?.id}`;
const saveDraft = debounce(() => { if (state.me && !C.editing) localStorage.setItem(draftKey(), els["msg-input"].value); }, 300);
function loadDraft() {
  const v = localStorage.getItem(draftKey()) || "";
  els["msg-input"].value = v;
  autosize(); updateComposer();
}

function startReply(m) {
  if (!m?.id) return;
  C.editing = null;
  C.replyTo = m;
  showBar("reply", isMine(m) ? "You" : displayName(state.other), snippet(m));
  els["msg-input"].focus();
}
function startEdit(m) {
  C.replyTo = null;
  C.editing = m;
  showBar("edit", "Edit message", snippet(m));
  els["msg-input"].value = m.content;
  autosize(); updateComposer();
  els["msg-input"].focus();
  els["msg-input"].setSelectionRange(m.content.length, m.content.length);
}
function showBar(kind, title, text) {
  els["reply-bar"].replaceChildren(
    h("span.reply-bar-icon", icon(kind === "edit" ? "edit" : "reply")),
    h("div.reply-bar-copy", h("strong", kind === "edit" ? title : `Replying to ${title}`), h("span", text)),
    h("button.icon-btn.small", { type: "button", "aria-label": "Cancel", on: { click: clearReplyEdit } }, icon("close")));
  els["reply-bar"].hidden = false;
  requestAnimationFrame(() => els["reply-bar"].classList.add("show"));
}
function clearReplyEdit() {
  const wasEditing = !!C.editing;
  C.replyTo = null; C.editing = null;
  els["reply-bar"].classList.remove("show");
  els["reply-bar"].hidden = true;
  if (wasEditing) { els["msg-input"].value = localStorage.getItem(draftKey()) || ""; autosize(); }
  updateComposer();
}

async function submitComposer() {
  const input = els["msg-input"];
  const text = input.value.trim();
  if (!text || !state.other) return;
  if (text.length > 4000) return toast("Messages can be up to 4000 characters.", { kind: "error" });
  if (C.editing) {
    const m = C.editing;
    if (text === m.content) { clearReplyEdit(); input.value = ""; return; }
    busy(els["btn-send"], true);
    const { error } = await db.rpc("edit_message", { mid: m.id, body: text });
    busy(els["btn-send"], false);
    els["btn-send"].replaceChildren(icon("send"));
    if (error) return toast(friendlyError(error), { kind: "error" });
    const k = keyOf(m);
    C.msgs.set(k, { ...C.msgs.get(k), content: text, edited_at: new Date().toISOString() });
    refreshNode(k);
    input.value = ""; clearReplyEdit(); autosize(); localStorage.removeItem(draftKey());
    return;
  }
  const row = { client_id: uuid(), sender_id: state.me.id, receiver_id: state.other.id, content: text, message_type: "text", reply_to: C.replyTo?.id || null };
  input.value = ""; autosize(); clearReplyEdit(); updateComposer(); localStorage.removeItem(draftKey());
  sendTyping(true);
  await sendRow(row);
}

async function sendRow(row, local = {}) {
  const k = `c:${row.client_id}`;
  const temp = { ...row, id: null, created_at: new Date().toISOString(), reactions: {}, _pending: true, ...local };
  if (!state.conversationOpen) await openConversation();
  upsertMessage(temp);
  const { data, error } = await db.from("messages").insert(row).select().single();
  if (error) {
    // The insert may have succeeded on the server before the network dropped.
    const { data: existing } = await db.from("messages").select("*").eq("client_id", row.client_id).maybeSingle();
    if (existing) { upsertMessage({ ...existing, _localUrl: local._localUrl }); return true; }
    const m = C.msgs.get(k);
    if (m) { m._pending = false; m._failed = true; m._row = row; refreshNode(k); }
    toast(friendlyError(error, "Message not sent."), { kind: "error" });
    return false;
  }
  upsertMessage({ ...data, _localUrl: local._localUrl });
  refreshOverview();
  return true;
}

async function retry(k) {
  const m = C.msgs.get(k);
  if (!m) return;
  const up = C.uploads.get(k);
  m._failed = false; m._pending = true; refreshNode(k);
  if (up?.retry) return up.retry();
  const row = m._row || { client_id: m.client_id, sender_id: m.sender_id, receiver_id: m.receiver_id, content: m.content, message_type: m.message_type, reply_to: m.reply_to };
  const { data, error } = await db.from("messages").insert(row).select().single();
  if (error) { m._pending = false; m._failed = true; refreshNode(k); return toast(friendlyError(error, "Message not sent."), { kind: "error" }); }
  upsertMessage(data);
}

/* --------------------------------------------------------- media send */
const VIEW_OPTS = [
  { v: null, ic: "infinity", label: "Keep in chat", short: "Keep", desc: "Stays in the chat" },
  { v: 1, ic: "once", label: "View once", short: "Once", desc: "Opens one time, then it's gone" },
  { v: 2, ic: "twice", label: "View twice", short: "Twice", desc: "Opens two times, then it's gone" },
];

function viewLimitPicker(initialValue = null) {
  let value = initialValue;
  const group = h("div.vl-picker", { role: "radiogroup", "aria-label": "Viewing option" });
  const render = () => group.replaceChildren(...VIEW_OPTS.map((o) => {
    const on = value === o.v;
    const b = h(`button.vl-opt${on ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(on) },
      h("span.vl-ic", icon(o.ic)),
      h("span.vl-copy", h("strong", o.label), h("small", o.desc)),
      h("span.vl-check", icon("check")));
    b.addEventListener("click", () => { value = o.v; render(); });
    return b;
  }));
  render();
  return { node: group, get value() { return value; } };
}

async function openMediaComposer(files) {
  const valid = [];
  for (const f of files.slice(0, 10)) {
    const type = mimeBase(f.type);
    if (!/^(image|video)\//.test(type)) { toast(`${f.name}: only photos and videos can be sent.`, { kind: "error" }); continue; }
    const max = type.startsWith("image/") ? IMAGE_MAX : VIDEO_MAX;
    if (f.size > max) { toast(`${f.name} is too large (${type.startsWith("image/") ? "15" : "50"} MB max).`, { kind: "error" }); continue; }
    valid.push(f);
  }
  if (!valid.length) return;
  const previews = await Promise.all(valid.map(readMediaSize));
  const grid = h(`div.media-preview-grid.n${Math.min(valid.length, 4)}`, ...valid.map((f, i) =>
    f.type.startsWith("video/") ? h("div.mp-item", h("video", { src: previews[i].url, muted: true, playsInline: true, preload: "metadata" }), h("span.media-play.small", icon("play")))
      : h("div.mp-item", h("img", { src: previews[i].url, alt: f.name }))));
  const caption = h("textarea.field-input.caption-input", { rows: 1, maxLength: 1000, placeholder: "Add a caption…" });
  const picker = viewLimitPicker(null);
  modal({
    title: valid.length > 1 ? `Send ${valid.length} items` : valid[0].type.startsWith("video/") ? "Send video" : "Send photo",
    className: "media-compose",
    body: [grid, caption, h("div.field-label-static", "How long can they see it?"), picker.node],
    actions: [
      { label: "Cancel", kind: "ghost", onClick: () => previews.forEach((p) => URL.revokeObjectURL(p.url)) },
      { label: "Send", kind: "primary", onClick: () => { valid.forEach((f, i) => sendMedia(f, previews[i].url, i === 0 ? caption.value.trim() : "", picker.value)); } },
    ],
  });
}

function sendMedia(file, localUrl, caption, viewLimit) {
  const type = mimeBase(file.type);
  const kind = type.startsWith("video/") ? "video" : "image";
  const row = {
    client_id: uuid(), sender_id: state.me.id, receiver_id: state.other.id, content: caption || "", message_type: kind,
    media_bucket: "chat-media", file_name: file.name?.slice(0, 200) || null, file_size: file.size, mime_type: type,
    view_limit: viewLimit, reply_to: C.replyTo?.id || null,
  };
  clearReplyEdit();
  uploadAndSend(row, file, localUrl, kind);
}

async function uploadAndSend(row, file, localUrl, kind, extra = {}) {
  const k = `c:${row.client_id}`;
  const controller = new AbortController();
  const run = async () => {
    const m = C.msgs.get(k);
    if (!m) {
      if (!state.conversationOpen) await openConversation();
      upsertMessage({ ...row, id: null, created_at: new Date().toISOString(), reactions: {}, _pending: true, _progress: 0, _localUrl: localUrl, ...extra });
    }
    try {
      const path = row.media_path || mediaPathFor(file, kind);
      if (!row.media_path) {
        await uploadFile("chat-media", path, file, { contentType: row.mime_type, signal: controller.signal, onProgress: (p) => setProgress(k, p * 0.97) });
        row.media_path = path;
      }
      setProgress(k, 0.99);
      const { data, error } = await db.from("messages").insert(row).select().single();
      if (error) throw error;
      C.uploads.delete(k);
      upsertMessage({ ...data, _localUrl: localUrl });
      refreshOverview();
    } catch (e) {
      if (controller.signal.aborted) return;
      const cur = C.msgs.get(k);
      if (cur) { cur._pending = false; cur._failed = true; refreshNode(k); }
      toast(friendlyError(e, "Upload failed."), { kind: "error" });
    }
  };
  C.uploads.set(k, { abort: () => controller.abort(), retry: run });
  await run();
}

/* --------------------------------------------------------------- voice */
async function startVoice() {
  if (!state.other || els["composer"].classList.contains("recording")) return;
  let rec;
  const timer = h("span.rec-time", "0:00");
  const canvas = h("canvas.rec-wave", { width: 600, height: 64 });
  const picker = { value: null };
  const modeBtn = h("button.rec-mode", { type: "button", "aria-haspopup": "menu" });
  const setMode = (o) => {
    picker.value = o.v;
    modeBtn.replaceChildren(icon(o.ic), h("span", o.short), icon("chevronDown", "rec-mode-caret"));
    modeBtn.setAttribute("aria-label", `Viewing: ${o.label}. Change`);
    modeBtn.title = o.label;
    modeBtn.classList.toggle("on", o.v !== null);
  };
  setMode(VIEW_OPTS[0]);
  modeBtn.addEventListener("click", () => popMenu({
    anchor: modeBtn,
    header: h("div.pop-head", "Voice message can be"),
    items: VIEW_OPTS.map((o) => ({ label: `${o.label}${picker.value === o.v ? "  ✓" : ""}`, icon: o.ic, onClick: () => setMode(o) })),
  }));
  const cancelBtn = h("button.icon-btn.danger", { type: "button", "aria-label": "Discard recording" }, icon("trash"));
  const sendBtn = h("button.send-btn.rec-send", { type: "button", "aria-label": "Send voice message" }, icon("send"));
  els["rec-bar"].replaceChildren(cancelBtn, h("span.rec-dot"), timer, canvas, modeBtn, sendBtn);

  const levels = [];
  const ctx = canvas.getContext("2d");
  const draw = () => {
    const w = canvas.width, hgt = canvas.height, bars = 60, gap = 4, bw = (w - gap * bars) / bars;
    ctx.clearRect(0, 0, w, hgt);
    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--accent").trim() || "#5b5bf7";
    const list = levels.slice(-bars);
    list.forEach((v, i) => {
      const bh = Math.max(6, v * hgt);
      const x = (bars - list.length + i) * (bw + gap);
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, (hgt - bh) / 2, bw, bh, bw / 2) : ctx.rect(x, (hgt - bh) / 2, bw, bh);
      ctx.fill();
    });
  };
  let lastPush = 0;
  try {
    rec = await startRecording({
      onTick: (ms, level) => {
        timer.textContent = fmtDuration(ms);
        if (ms - lastPush > 80) { levels.push(level); lastPush = ms; draw(); }
        if (ms > 5 * 60 * 1000) finish(true);
      },
    });
  } catch (e) {
    const msg = /denied|allowed|permission/i.test(e.message || e.name) ? "Allow microphone access in your browser settings to record voice messages." : friendlyError(e);
    return toast(msg, { kind: "error", timeout: 5000 });
  }
  els["composer"].classList.add("recording");
  els["rec-bar"].hidden = false;
  sendTyping(true);
  let done = false;
  async function finish(send) {
    if (done) return; done = true;
    els["composer"].classList.remove("recording");
    els["rec-bar"].hidden = true;
    if (!send) { rec.cancel(); return; }
    const out = await rec.stop();
    if (out.durationMs < 700 || out.blob.size < 1200) return toast("Voice message too short.");
    const ext = out.mime.includes("mp4") ? "m4a" : out.mime.includes("ogg") ? "ogg" : "webm";
    const file = new File([out.blob], `voice-${Date.now()}.${ext}`, { type: out.mime });
    const row = {
      client_id: uuid(), sender_id: state.me.id, receiver_id: state.other.id, content: "", message_type: "audio",
      media_bucket: "chat-media", file_name: file.name, file_size: file.size, mime_type: out.mime,
      duration_ms: out.durationMs, waveform: out.waveform, view_limit: picker.value, reply_to: C.replyTo?.id || null,
    };
    clearReplyEdit();
    uploadAndSend(row, file, URL.createObjectURL(out.blob), "audio");
  }
  cancelBtn.addEventListener("click", () => finish(false));
  sendBtn.addEventListener("click", () => finish(true));
  const onKey = (e) => { if (e.key === "Escape" && !done) { finish(false); document.removeEventListener("keydown", onKey); } };
  document.addEventListener("keydown", onKey);
}

/* ============================================================ gestures */
function attachGestures(node, k) {
  let timer = null, sx = 0, sy = 0, dx = 0, longPressed = false, tracking = false;
  node.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".msg-actions, .reaction, .voice, a, .quote, .retry, .upload-overlay")) return;
    sx = e.clientX; sy = e.clientY; dx = 0; longPressed = false; tracking = true;
    if (e.pointerType !== "mouse") {
      timer = setTimeout(() => {
        longPressed = true;
        navigator.vibrate?.(12);
        openMessageMenu(k, null, false, { x: sx, y: sy });
      }, 430);
    }
  });
  node.addEventListener("pointermove", (e) => {
    if (!tracking) return;
    const mx = e.clientX - sx, my = e.clientY - sy;
    if (Math.abs(mx) > 8 || Math.abs(my) > 8) clearTimeout(timer);
    if (e.pointerType !== "mouse" && !C.selecting && mx > 10 && Math.abs(mx) > Math.abs(my) * 1.5) {
      dx = Math.min(mx, 90);
      node.style.transform = `translateX(${dx}px)`;
      node.classList.toggle("swipe-ready", dx > 60);
    }
  });
  const end = () => {
    clearTimeout(timer);
    if (!tracking) return;
    tracking = false;
    if (dx) {
      node.style.transform = "";
      node.classList.remove("swipe-ready");
      if (dx > 60) { const m = C.msgs.get(k); if (m && !m.deleted_at) startReply(m); }
    }
  };
  node.addEventListener("pointerup", end);
  node.addEventListener("pointercancel", end);
  node.addEventListener("click", (e) => {
    if (longPressed) { e.preventDefault(); return; }
    if (C.selecting && !e.target.closest("a")) { toggleSelect(k); }
  });
  node.addEventListener("contextmenu", (e) => {
    if (e.target.closest("a")) return;
    e.preventDefault();
    if (!longPressed) openMessageMenu(k, null, false, { x: e.clientX, y: e.clientY });
  });
  node.addEventListener("dblclick", (e) => {
    if (isTouch() || C.selecting || e.target.closest(".media, .voice, .limited, a")) return;
    const m = C.msgs.get(k);
    if (m?.id && !m.deleted_at) react(m, "❤️");
  });
}

/* ========================================================= message menu */
function openMessageMenu(k, anchor, reactOnly = false, point = null) {
  const m = C.msgs.get(k);
  if (!m || !m.id || C.selecting) return;
  const mine = isMine(m);
  const deleted = !!m.deleted_at;
  const node = C.nodes.get(k);
  const rect = anchor ? null : node.querySelector(".bubble").getBoundingClientRect();
  const header = deleted ? null : h("div.react-bar",
    ...QUICK.map((e) => h(`button.react-btn${m.reactions?.[state.me.id] === e ? ".on" : ""}`, {
      type: "button", "aria-label": `React ${e}`, on: { click: () => { closeMenu(); react(m, e); } },
    }, e)),
    h("button.react-btn.more", { type: "button", "aria-label": "More reactions", on: { click: () => { closeMenu(); emojiPicker(m); } } }, icon("plus")));
  const textual = m.message_type === "text" && !deleted;
  const mediaOk = !deleted && m.message_type !== "text" && !m.view_limit;
  node.classList.add("menu-open");
  const items = reactOnly ? [] : [
    { label: "Reply", icon: "reply", hidden: deleted, onClick: () => startReply(m) },
    { label: "Copy", icon: "copy", hidden: !textual && !(m.content && !deleted), onClick: () => copyText(m.content) },
    { label: "Edit", icon: "edit", hidden: !(mine && textual), onClick: () => startEdit(m) },
    { label: "Forward", icon: "forward", hidden: !(textual || mediaOk), onClick: () => forwardMessages([m]) },
    { label: "Share", icon: "share", hidden: !navigator.share || !(textual || mediaOk), onClick: () => shareMessage(m) },
    { label: "Save", icon: "download", hidden: !mediaOk || m.message_type === "audio" && !m.media_path && !m.file_url, onClick: () => downloadMedia(m) },
    { label: "Select", icon: "select", onClick: () => { setSelecting(true); toggleSelect(k); } },
    { separator: true },
    { label: "Delete", icon: "trash", danger: true, onClick: () => deleteMessages([k]) },
  ];
  if (reactOnly && deleted) return;
  const menu = popMenu({
    anchor: anchor || null,
    point: point || (rect ? { x: mine ? rect.right - 220 : rect.left, y: rect.bottom } : { x: 0, y: 0 }),
    items, header, className: reactOnly ? "react-only" : "",
  });
  const obs = new MutationObserver(() => { if (!menu.layer.isConnected) { node.classList.remove("menu-open"); obs.disconnect(); } });
  obs.observe(menu.layer.parentElement, { childList: true });
}

function emojiPicker(m) {
  modal({
    title: "React", sheet: true, className: "emoji-sheet",
    body: h("div.emoji-grid", ...[...QUICK, ...MORE_EMOJI].map((e) =>
      h("button.emoji-cell", { type: "button", "aria-label": e, on: { click: (ev) => { react(m, e); ev.currentTarget.closest(".modal-layer")?.querySelector(".modal-backdrop")?.click(); } } }, e))),
  });
}

async function react(m, emoji) {
  const k = keyOf(m);
  const cur = C.msgs.get(k);
  if (!cur?.id) return;
  const before = { ...(cur.reactions || {}) };
  const next = { ...before };
  if (next[state.me.id] === emoji) delete next[state.me.id]; else next[state.me.id] = emoji;
  cur.reactions = next; refreshNode(k);
  const node = C.nodes.get(k)?.querySelector(".reactions");
  node?.classList.add("bump");
  const { data, error } = await db.rpc("react_message", { mid: cur.id, emoji });
  if (error) { cur.reactions = before; refreshNode(k); return toast(friendlyError(error), { kind: "error" }); }
  cur.reactions = data || {}; refreshNode(k);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text || ""); toast("Copied", { kind: "success", timeout: 1600 }); }
  catch { toast("Couldn't copy to the clipboard.", { kind: "error" }); }
}

async function shareMessage(m) {
  try {
    if (m.message_type === "text") return await navigator.share({ text: m.content });
    const url = await messageMediaUrl(m);
    const blob = await (await fetch(url)).blob();
    const file = new File([blob], m.file_name || `chats-${m.id}.${(blob.type.split("/")[1] || "bin").split(";")[0]}`, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: m.content || undefined });
    else await navigator.share({ text: m.content || "Shared from CHATS" });
  } catch (e) {
    if (e?.name !== "AbortError") toast("Sharing isn't available for this item.", { kind: "error" });
  }
}

async function forwardMessages(list) {
  const items = list.filter((m) => !m.deleted_at && (m.message_type === "text" || !m.view_limit));
  if (!items.length) return toast("These messages can't be forwarded.");
  const ok = await confirmDialog({
    title: `Forward ${items.length > 1 ? `${items.length} messages` : "message"}?`,
    message: `${items.length > 1 ? "They" : "It"} will be sent again to ${displayName(state.other)}, marked as forwarded.`,
    confirmLabel: "Forward", iconName: "forward",
  });
  if (!ok) return;
  setSelecting(false);
  for (const m of items) {
    const base = { client_id: uuid(), sender_id: state.me.id, receiver_id: state.other.id, forwarded: true, content: m.content || "", message_type: m.message_type };
    if (m.message_type === "text") { await sendRow(base); continue; }
    if (m.media_path && isMine(m)) {
      await sendRow({ ...base, media_bucket: m.media_bucket, media_path: m.media_path, mime_type: m.mime_type, file_name: m.file_name, file_size: m.file_size, duration_ms: m.duration_ms, waveform: m.waveform });
      continue;
    }
    if (m.file_url && !m.media_path) { await sendRow({ ...base, file_url: m.file_url, file_name: m.file_name, file_size: m.file_size }); continue; }
    try {
      const url = await messageMediaUrl(m);
      const blob = await (await fetch(url)).blob();
      const type = mimeBase(blob.type || m.mime_type);
      const file = new File([blob], m.file_name || `forward.${type.split("/")[1] || "bin"}`, { type });
      const kind = m.message_type;
      uploadAndSend({ ...base, media_bucket: "chat-media", mime_type: type, file_name: file.name, file_size: file.size, duration_ms: m.duration_ms, waveform: m.waveform }, file, URL.createObjectURL(blob), kind);
    } catch {
      toast("Couldn't forward that file.", { kind: "error" });
    }
  }
}

async function deleteMessages(keys) {
  const list = keys.map((k) => C.msgs.get(k)).filter((m) => m?.id);
  if (!list.length) return;
  const allMineLive = list.every((m) => isMine(m) && !m.deleted_at);
  const n = list.length;
  const what = n > 1 ? `${n} messages` : "message";
  const choice = await new Promise((resolve) => {
    let picked = null;
    modal({
      title: `Delete ${what}?`, iconName: "trash", tone: "danger",
      body: h("p.modal-text", allMineLive ? "Delete for everyone removes it for both of you. Delete for me only hides it on your devices." : "This hides it on your devices. The other person can still see it."),
      actions: [
        { label: "Cancel", kind: "ghost" },
        { label: "Delete for me", kind: allMineLive ? "ghost-danger" : "danger", onClick: () => { picked = "me"; } },
        ...(allMineLive ? [{ label: "Delete for everyone", kind: "danger", onClick: () => { picked = "everyone"; } }] : []),
      ],
      onClose: () => resolve(picked),
    });
  });
  if (!choice) return;
  setSelecting(false);
  if (choice === "me") {
    const { error } = await db.rpc("hide_messages", { mids: list.map((m) => m.id) });
    if (error) return toast(friendlyError(error), { kind: "error" });
    list.forEach((m) => { C.hides.add(m.id); removeKey(keyOf(m)); });
    toast(n > 1 ? `${n} messages deleted for you` : "Deleted for you", { kind: "success" });
  } else {
    let failed = 0;
    for (const m of list) {
      const { data, error } = await db.rpc("delete_message", { mid: m.id });
      if (error) { failed++; continue; }
      const k = keyOf(m);
      C.msgs.set(k, { ...C.msgs.get(k), deleted_at: new Date().toISOString(), content: "", media_path: null, file_url: null, reactions: {} });
      refreshNode(k);
      if (data?.path) db.storage.from(data.bucket || "chat-media").remove([data.path]).then(() => {});
    }
    toast(failed ? `${failed} couldn't be deleted` : n > 1 ? `${n} messages deleted` : "Message deleted", { kind: failed ? "error" : "success" });
  }
  refreshOverview();
}

/* ============================================================ selection */
function setSelecting(on) {
  C.selecting = on;
  if (!on) { C.selected.forEach((k) => C.nodes.get(k)?.classList.remove("selected")); C.selected.clear(); }
  els["conversation"].classList.toggle("selecting", on);
  els["select-bar"].hidden = !on;
  els["conv-header"].classList.toggle("hide-for-select", on);
  updateSelectionBar();
}
function toggleSelect(k) {
  const m = C.msgs.get(k);
  if (!m?.id) return;
  if (C.selected.has(k)) C.selected.delete(k); else C.selected.add(k);
  C.nodes.get(k)?.classList.toggle("selected", C.selected.has(k));
  if (!C.selected.size) setSelecting(false); else updateSelectionBar();
}
function updateSelectionBar() {
  const n = C.selected.size;
  els["sel-count"].textContent = n === 1 ? "1 selected" : `${n} selected`;
  const list = [...C.selected].map((k) => C.msgs.get(k)).filter(Boolean);
  els["sel-copy"].disabled = !list.some((m) => m.message_type === "text" && !m.deleted_at);
  els["sel-forward"].disabled = !list.some((m) => !m.deleted_at && (m.message_type === "text" || !m.view_limit));
  els["sel-delete"].disabled = !n;
}
function copySelected() {
  const list = C.order.filter((k) => C.selected.has(k)).map((k) => C.msgs.get(k)).filter((m) => m.message_type === "text" && !m.deleted_at);
  copyText(list.map((m) => m.content).join("\n"));
  setSelecting(false);
}
function forwardSelected() { forwardMessages(C.order.filter((k) => C.selected.has(k)).map((k) => C.msgs.get(k))); }
function deleteSelected() { deleteMessages(C.order.filter((k) => C.selected.has(k))); }

/* ============================================================ chat menus */
function conversationMenu(anchor) {
  popMenu({
    anchor,
    items: [
      { label: "Chat info", icon: "info", onClick: openChatInfo },
      { label: state.other?.nickname ? "Change nickname" : "Set nickname", icon: "tag", onClick: editNickname },
      { label: "Theme", icon: "palette", onClick: openThemePicker },
      { label: "Shared media", icon: "image", onClick: openSharedMedia },
      { label: "Select messages", icon: "select", onClick: () => setSelecting(true) },
      { separator: true },
      { label: "Clear chat", icon: "trash", danger: true, onClick: clearChat },
    ],
  });
}

export async function editNickname() {
  const o = state.other;
  if (!o) return;
  const value = await promptDialog({
    title: o.nickname ? "Change nickname" : "Set a nickname",
    message: `Only you see this nickname. ${o.display_name || o.username} will be notified when it changes. Leave empty to remove it.`,
    label: "Nickname", value: o.nickname || "", maxLength: 40, confirmLabel: "Save",
  });
  if (value === null) return;
  const { data, error } = await db.rpc("set_nickname", { p_nickname: value });
  if (error) return toast(friendlyError(error), { kind: "error" });
  state.other.nickname = data?.nickname || null;
  renderHeader(); renderInbox(); emit("nickname-changed");
  if (data?.changed) loadEvents();
  if (data?.changed) toast(value ? `Nickname saved. ${o.display_name || "They"} ${o.display_name ? "was" : "were"} notified.` : "Nickname removed.", { kind: "success" });
}

async function clearChat() {
  const ok = await confirmDialog({
    title: "Clear this chat?", message: "Messages are hidden for you only. They stay available to the other person.",
    confirmLabel: "Clear chat", danger: true, iconName: "trash",
  });
  if (!ok) return;
  const now = new Date().toISOString();
  const { error } = await db.from("chat_clears").upsert({ user_id: state.me.id, other_user_id: state.other.id, cleared_at: now }, { onConflict: "user_id,other_user_id" });
  if (error) return toast(friendlyError(error), { kind: "error" });
  C.clearedAt = now;
  C.msgs.clear(); C.order = []; C.nodes.clear(); C.mediaBlocks.clear();
  renderAll();
  await db.rpc("mark_read", { p_other: state.other.id });
  refreshOverview();
  toast("Chat cleared for you", { kind: "success" });
}

function openChatInfo() {
  const o = state.other;
  if (!o) return;
  const big = avatarNode(o, "xl");
  modal({
    title: displayName(o),
    subtitle: o.nickname ? `${o.display_name} · @${o.username}` : `@${o.username}`,
    className: "chat-info",
    body: [h("div.info-avatar", big),
      o.bio ? h("p.info-bio", o.bio) : null,
      h("div.info-actions",
        h("button.info-act", { type: "button", on: { click: editNickname } }, icon("tag"), h("span", "Nickname")),
        h("button.info-act", { type: "button", on: { click: openThemePicker } }, icon("palette"), h("span", "Theme")),
        h("button.info-act", { type: "button", on: { click: openSharedMedia } }, icon("image"), h("span", "Media")),
        h("button.info-act.danger", { type: "button", on: { click: () => emit("emergency") } }, icon("shield"), h("span", "Alert")))],
    actions: [{ label: "Close", kind: "ghost" }],
  });
}

export async function fetchSharedMedia(limit = 60) {
  if (!state.other) return [];
  let q = db.from("messages").select("*").or(pairFilter()).in("message_type", ["image", "video"]).is("deleted_at", null).is("view_limit", null)
    .order("created_at", { ascending: false }).limit(limit);
  if (C.clearedAt) q = q.gt("created_at", C.clearedAt);
  const { data } = await q;
  return (data || []).filter((m) => !C.hides.has(m.id));
}

export function mediaTile(m) {
  const tile = h(`button.tile${m.message_type === "video" ? ".video" : ""}`, { type: "button", "aria-label": m.message_type === "video" ? "Video" : "Photo" });
  messageMediaUrl(m).then((url) => {
    if (!url) { tile.classList.add("missing"); return; }
    tile.append(m.message_type === "video" ? h("video", { src: `${url}#t=0.1`, muted: true, preload: "metadata", playsInline: true }) : h("img", { src: url, alt: "", loading: "lazy" }));
    if (m.message_type === "video") tile.append(h("span.media-play.small", icon("play")));
    tile.addEventListener("click", () => openViewer({ type: m.message_type === "video" ? "video" : "image", src: url, caption: `${isMine(m) ? "You" : displayName(state.other)} · ${fmtDay(m.created_at)}`, allowDownload: true, onDownload: () => downloadMedia(m) }));
  });
  return tile;
}

async function openSharedMedia() {
  const grid = h("div.tile-grid", h("div.skel-tile"), h("div.skel-tile"), h("div.skel-tile"));
  modal({ title: "Shared media", className: "media-modal", body: grid, actions: [{ label: "Close", kind: "ghost" }] });
  const list = await fetchSharedMedia(90);
  grid.replaceChildren(...(list.length ? list.map(mediaTile) : [h("div.empty-state.small", icon("image"), h("p", "Photos and videos you share appear here."))]));
}

export { initial };
