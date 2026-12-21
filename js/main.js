/* CHATS — application shell: boot, session lifecycle, navigation, badges. */
import { db, configured, state, $, $$, h, icon, on, emit, friendlyError } from "./core.js?v=20261221b";
import { toast, confirmDialog, closeModal, closeMenu } from "./ui.js?v=20261221b";
import { initAuth, showAuth } from "./auth.js?v=20261221b";
import { initDevices, registerDevice, startDeviceWatch, stopDeviceWatch, endThisDevice, checkSession } from "./devices.js?v=20261221b";
import { initChat, startChat, stopChat, closeConversation, openConversation } from "./chat.js?v=20261221b";
import { initActivity, startActivity, stopActivity } from "./activity.js?v=20261221b";
import { initProfile, applyTheme, renderProfile } from "./profile.js?v=20261221b";
import { avatarNode } from "./media.js?v=20261221b";

let starting = null;

function showView(view) {
  document.body.dataset.view = view;
  $("#boot").hidden = view !== "boot";
  $("#auth-view").hidden = view !== "auth";
  $("#app-view").hidden = view !== "app";
}

/* --------------------------------------------------------- navigation */
function navigate(page) {
  if (!["chats", "activity", "profile"].includes(page)) page = "chats";
  if (page !== "chats" && state.conversationOpen && innerWidth < 900) closeConversation();
  state.page = page;
  document.body.dataset.page = page;
  $$(".dock-item").forEach((b) => {
    const on_ = b.dataset.page === page;
    b.classList.toggle("on", on_);
    b.setAttribute("aria-current", on_ ? "page" : "false");
  });
  $$(".page").forEach((p) => p.classList.toggle("on", p.id === `page-${page}`));
  emit("page", page);
}

function renderBadges() {
  const set = (id, n) => {
    const b = $(`#${id}`);
    if (!b) return;
    const txt = n > 99 ? "99+" : n ? String(n) : "";
    if (b.textContent !== txt) { b.textContent = txt; b.classList.remove("pop"); void b.offsetWidth; if (n) b.classList.add("pop"); }
    b.hidden = !n;
  };
  set("badge-chats", state.unreadMessages);
  set("badge-activity", state.unreadActivity);
  const total = state.unreadMessages + state.unreadActivity;
  document.title = total ? `(${total}) CHATS` : "CHATS";
}

function renderMyAvatar() {
  const slot = $("#dock-avatar");
  if (slot && state.profile) slot.replaceChildren(avatarNode(state.profile, "xs"));
  const inboxMe = $("#inbox-me");
  if (inboxMe && state.profile) inboxMe.replaceChildren(avatarNode(state.profile, "sm"));
}

/* ------------------------------------------------------------ lifecycle */
async function startApp({ isLogin = false } = {}) {
  if (starting) return starting;
  starting = (async () => {
    const { data: { session } } = await db.auth.getSession();
    if (!session) { showView("auth"); showAuth(); return; }
    state.me = session.user;

    const { data: account, error: accErr } = await db.rpc("my_account");
    if (accErr) {
      if (/schema cache|could not find the function/i.test(accErr.message)) {
        showView("auth");
        showAuth("CHATS needs its database update. Run the v2 SQL migration in Supabase, then reload.");
        return;
      }
      throw accErr;
    }
    if (!account) {
      // A session for an account that isn't one of the two CHATS accounts
      // (e.g. an accidental duplicate). Never let it in.
      await db.auth.signOut({ scope: "local" });
      state.me = null;
      showView("auth");
      showAuth("That account isn't allowed to use CHATS. Sign in with your CHATS username.");
      return;
    }
    if (account.session_ok === false) return forcedLogout("This device was signed out from another device.");
    state.account = account;

    const { data: profile, error: pErr } = await db.from("profiles").select("*").eq("id", state.me.id).maybeSingle();
    if (pErr) throw pErr;
    state.profile = profile || { id: state.me.id, display_name: account.username };
    if (!profile) {
      const { data: created } = await db.from("profiles").insert({ id: state.me.id, display_name: account.username }).select().single();
      if (created) state.profile = created;
    }
    const localTheme = localStorage.getItem("chats_theme");
    if (isLogin && localTheme && localTheme !== state.profile.theme) applyTheme(localTheme);
    else applyTheme(state.profile.theme || "light", false);

    const ok = await registerDevice(isLogin).catch((e) => { console.warn("Device registration:", e.message); return true; });
    if (ok === false) return;

    showView("app");
    navigate("chats");
    renderMyAvatar();
    startDeviceWatch();
    await Promise.all([startChat(), startActivity()]);
    state.started = true;
    if (isLogin) toast(`Signed in as @${account.username}`, { kind: "success" });
  })().catch((e) => {
    console.error("Start failed:", e);
    showView("auth");
    showAuth(friendlyError(e, "Couldn't open CHATS. Please sign in again."));
  }).finally(() => { starting = null; });
  return starting;
}

function teardown() {
  closeModal(); closeMenu();
  stopDeviceWatch();
  stopChat();
  stopActivity();
  db.removeAllChannels();
  state.me = null; state.account = null; state.profile = null; state.other = null; state.started = false;
  state.unreadActivity = 0; state.unreadMessages = 0;
  renderBadges();
}

let forcing = false;
async function forcedLogout(message) {
  if (forcing) return;
  forcing = true;
  teardown();
  // The server already ended this session, so a sign-out request would only
  // be rejected (403). Clear the stored session locally instead.
  try {
    if (typeof db.auth._removeSession === "function") await db.auth._removeSession();
    else await db.auth.signOut({ scope: "local" });
  } catch { /* already gone */ }
  showView("auth");
  showAuth(message);
  forcing = false;
}

async function logout() {
  const ok = await confirmDialog({
    title: "Log out of CHATS?", message: "Only this device is signed out. Your other devices stay signed in.",
    confirmLabel: "Log out", danger: true, iconName: "logout",
  });
  if (!ok) return;
  await endThisDevice();
  teardown();
  const { error } = await db.auth.signOut({ scope: "local" });
  if (error) console.warn("Sign-out:", error.message);
  showView("auth");
  showAuth("You've been logged out.");
}

/* ------------------------------------------------------------------ boot */
async function boot() {
  applyTheme(localStorage.getItem("chats_theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"), false);
  if (!configured) {
    showView("auth");
    initAuth({ signedIn: () => {} });
    showAuth("Add your Supabase URL and publishable key in js/config.js.");
    return;
  }
  initAuth({ signedIn: ({ isLogin }) => startApp({ isLogin }) });
  initDevices({ revoked: forcedLogout });
  initChat();
  initActivity();
  initProfile({ logout });

  $$(".dock-item").forEach((b) => b.addEventListener("click", () => navigate(b.dataset.page)));
  on("navigate", navigate);
  on("badges", renderBadges);
  on("profile-updated", renderMyAvatar);
  on("my-profile-remote", renderMyAvatar);

  db.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      if (state.me) forcedLogout("Your session ended. Please sign in again.");
      return;
    }
    if (event === "SIGNED_IN" && session && state.me && session.user.id !== state.me.id) {
      // Another tab signed in as the other account: never mix two accounts.
      location.reload();
    }
  });

  await startApp();
  if (!state.me && document.body.dataset.view !== "auth") { showView("auth"); showAuth(); }
}

boot().catch((e) => {
  console.error("CHATS start-up failed:", e);
  showView("auth");
  showAuth(friendlyError(e, "CHATS couldn't start. Reload the page."));
});

// Exposed for debugging in the console only.
window.CHATS = { state, checkSession, openConversation, renderProfile };
