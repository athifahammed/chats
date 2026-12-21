/* CHATS — profile page (Instagram-inspired) and settings. */
import { db, state, $, h, icon, on, emit, friendlyError, displayName } from "./core.js";
import { modal, toast, toggleRow, linkRow, busy, confirmDialog } from "./ui.js";
import { avatarNode, uploadFile, mimeBase } from "./media.js";
import { openDevices } from "./devices.js";
import { fetchSharedMedia, mediaTile, editNickname } from "./chat.js";

const els = {};
let onLogout = null;

export function initProfile({ logout }) {
  onLogout = logout;
  els.page = document.getElementById("profile-content");
  on("page", (p) => { if (p === "profile") renderProfile(); });
  on("my-profile-remote", (p) => { if (p.theme) applyTheme(p.theme, false); if (state.page === "profile") renderProfile(); });
  on("nickname-changed", () => { if (state.page === "profile") renderProfile(); });
}

/* ---------------------------------------------------------------- theme */
export function applyTheme(theme, persist = true) {
  const t = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0c0d12" : "#f5f6fa");
  localStorage.setItem("chats_theme", t);
  if (persist && state.me && state.profile?.theme !== t) {
    state.profile.theme = t;
    db.from("profiles").update({ theme: t }).eq("id", state.me.id).then(({ error }) => { if (error) console.warn("Theme not saved:", error.message); });
  }
}

/* ------------------------------------------------------------- profile */
export async function renderProfile() {
  const p = state.profile;
  if (!p || !els.page) return;
  const username = state.account?.username || "";
  const avatarWrap = h("button.profile-avatar", { type: "button", "aria-label": "Change profile picture", on: { click: editProfile } }, avatarNode({ ...p, id: p.id }, "xxl"));
  const header = h("section.profile-head",
    avatarWrap,
    h("div.profile-id",
      h("h1", p.display_name || username),
      h("p.handle", `@${username}`),
      p.bio ? h("p.bio", p.bio) : h("p.bio.muted", "No bio yet.")),
    h("div.profile-buttons",
      h("button.btn.btn-soft", { type: "button", on: { click: editProfile } }, "Edit profile"),
      h("button.btn.btn-soft", { type: "button", on: { click: () => emit("open-conversation") } }, "Message")));

  const grid = h("div.tile-grid.profile-grid", h("div.skel-tile"), h("div.skel-tile"), h("div.skel-tile"));
  const mediaSection = h("section.profile-media", h("div.tabs", h("span.tab.on", icon("image"), "Shared media")), grid);
  fetchSharedMedia(30).then((list) => {
    grid.replaceChildren(...(list.length ? list.map(mediaTile) : [h("div.empty-state.small", icon("camera"), h("p", "Photos and videos from your chat appear here."))]));
  });

  const prefs = { messages: true, sound: true, browser: false, ...(p.notify_prefs || {}) };
  const themeSeg = h("div.segmented.theme-seg", { role: "radiogroup", "aria-label": "Theme" },
    ...[["light", "sun", "Light"], ["dark", "moon", "Dark"]].map(([v, ic, label]) => {
      const b = h(`button.seg${(document.documentElement.dataset.theme || "light") === v ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(document.documentElement.dataset.theme === v) }, icon(ic), h("span", label));
      b.addEventListener("click", () => { applyTheme(v); [...themeSeg.children].forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); }); });
      return b;
    }));

  const save = async (patch, label) => {
    const { error } = await db.from("profiles").update(patch).eq("id", state.me.id);
    if (error) { toast(friendlyError(error), { kind: "error" }); return false; }
    Object.assign(state.profile, patch);
    emit("profile-updated");
    if (label) toast(label, { kind: "success", timeout: 1600 });
    return true;
  };

  const settings = h("section.settings",
    group("Appearance", h("div.set-row.static", h("span.set-icon", icon("palette")), h("span.set-copy", h("strong", "Theme"), h("small", "Applies to the whole app on all your devices")), themeSeg)),
    group("Privacy",
      toggleRow({ id: "pv-online", label: "Show online status", hint: "Let them see when you're online and your last seen time", checked: p.show_online !== false, iconName: "eye",
        onChange: (v, el) => save({ show_online: v }).then((ok) => { if (!ok) el.checked = !v; }) }),
      toggleRow({ id: "pv-receipts", label: "Read receipts", hint: "Show blue ticks when you've seen messages", checked: p.read_receipts !== false, iconName: "checks",
        onChange: (v, el) => save({ read_receipts: v }).then((ok) => { if (!ok) el.checked = !v; }) }),
      toggleRow({ id: "pv-typing", label: "Typing indicator", hint: "Show when you're typing", checked: p.show_typing !== false, iconName: "edit",
        onChange: (v, el) => save({ show_typing: v }).then((ok) => { if (!ok) el.checked = !v; }) })),
    group("Notifications",
      toggleRow({ id: "nt-msg", label: "Message alerts", hint: "Banner when a new message arrives", checked: prefs.messages, iconName: "chat",
        onChange: (v, el) => save({ notify_prefs: { ...prefs, messages: (prefs.messages = v) } }).then((ok) => { if (!ok) el.checked = !v; }) }),
      toggleRow({ id: "nt-sound", label: "Sounds", hint: "Play a soft sound for new messages", checked: prefs.sound, iconName: "bell",
        onChange: (v, el) => save({ notify_prefs: { ...prefs, sound: (prefs.sound = v) } }).then((ok) => { if (!ok) el.checked = !v; }) }),
      toggleRow({ id: "nt-browser", label: "Browser notifications", hint: "Notify when CHATS is in a background tab", checked: prefs.browser && "Notification" in window && Notification.permission === "granted", iconName: "sparkle",
        onChange: async (v, el) => {
          if (v) {
            if (!("Notification" in window)) { el.checked = false; return toast("This browser doesn't support notifications.", { kind: "error" }); }
            const perm = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
            if (perm !== "granted") { el.checked = false; return toast("Notifications are blocked in your browser settings.", { kind: "error" }); }
          }
          const ok = await save({ notify_prefs: { ...prefs, browser: (prefs.browser = v) } });
          if (!ok) el.checked = !v;
        } })),
    group("Chat",
      linkRow({ label: "Nickname for your partner", hint: state.other ? (state.other.nickname || "Not set") : "No partner yet", iconName: "tag", onClick: editNickname })),
    group("Security",
      linkRow({ label: "Change password", hint: "Requires your current password", iconName: "key", onClick: changePassword }),
      linkRow({ label: "Devices", hint: "See where you're signed in and sign devices out", iconName: "laptop", onClick: openDevices })),
    group("", linkRow({ label: "Log out", iconName: "logout", danger: true, onClick: () => onLogout() })));

  els.page.replaceChildren(
    h("header.page-head", h("h2", `@${username}`), h("button.icon-btn", { type: "button", "aria-label": "Devices", title: "Devices", on: { click: openDevices } }, icon("laptop"))),
    header, mediaSection, settings,
    h("p.app-version", "CHATS · private messaging"));
}

function group(title, ...rows) {
  return h("div.set-group", title ? h("h3.list-title", title) : null, h("div.set-card", ...rows));
}

/* ---------------------------------------------------------- edit profile */
async function editProfile() {
  const p = state.profile;
  let newFile = null, removeAvatar = false, previewUrl = null;
  const avatarBox = h("div.edit-avatar", avatarNode(p, "xl"));
  const fileInput = h("input", { type: "file", accept: "image/*", hidden: true });
  const name = h("input.field-input", { id: "ep-name", value: p.display_name || "", maxLength: 40, placeholder: " ", autocomplete: "nickname" });
  const bio = h("textarea.field-input", { id: "ep-bio", maxLength: 150, rows: 3, placeholder: " " }, p.bio || "");
  bio.value = p.bio || "";
  const bioCount = h("span.field-counter", `${bio.value.length}/150`);
  const nameErr = h("p.field-error", { role: "alert" });
  const formErr = h("p.form-error", { role: "alert" });
  bio.addEventListener("input", () => { bioCount.textContent = `${bio.value.length}/150`; });
  name.addEventListener("input", () => { nameErr.textContent = ""; name.parentElement.classList.remove("has-error"); });
  fileInput.addEventListener("change", () => {
    const f = fileInput.files[0];
    fileInput.value = "";
    if (!f) return;
    if (!mimeBase(f.type).startsWith("image/")) return (formErr.textContent = "Choose an image file.");
    if (f.size > 5 * 1024 * 1024) return (formErr.textContent = "Profile pictures can be up to 5 MB.");
    newFile = f; removeAvatar = false; formErr.textContent = "";
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(f);
    avatarBox.replaceChildren(h("span.avatar.avatar-xl.has-img", h("img", { src: previewUrl, alt: "" })));
    removeBtn.hidden = false;
  });
  const changeBtn = h("button.btn.btn-soft.btn-small", { type: "button", on: { click: () => fileInput.click() } }, icon("camera"), "Change photo");
  const removeBtn = h("button.btn.btn-ghost-danger.btn-small", { type: "button", hidden: !p.avatar_url, on: { click: () => {
    removeAvatar = true; newFile = null;
    avatarBox.replaceChildren(avatarNode({ ...p, avatar_url: null }, "xl"));
    removeBtn.hidden = true;
  } } }, "Remove");

  modal({
    title: "Edit profile",
    className: "edit-profile",
    body: [h("div.edit-avatar-row", avatarBox, h("div.edit-avatar-actions", changeBtn, removeBtn), fileInput),
      h("label.field", { for: "ep-name" }, name, h("span.field-label", "Display name")), nameErr,
      h("div.field-static", h("span.field-label-static", "Username"), h("span", `@${state.account?.username || ""}`), h("small.muted", "Your sign-in username can be changed by the account owner on the admin page.")),
      h("label.field.textarea", { for: "ep-bio" }, bio, h("span.field-label", "Bio"), bioCount), formErr],
    actions: [
      { label: "Cancel", kind: "ghost", onClick: () => { if (previewUrl) URL.revokeObjectURL(previewUrl); } },
      { label: "Save", kind: "primary", onClick: async (m, btn) => {
        const display = name.value.trim();
        if (!display) { nameErr.textContent = "Enter a display name."; name.parentElement.classList.add("has-error"); name.focus(); return false; }
        busy(btn, true, "Saving");
        try {
          const patch = { display_name: display, bio: bio.value.trim() || null, updated_at: new Date().toISOString() };
          if (newFile) {
            const ext = (newFile.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
            const path = `avatars/${state.me.id}-${Date.now()}.${ext}`;
            await uploadFile("chat-files", path, newFile, { contentType: mimeBase(newFile.type) });
            patch.avatar_url = `${window.SUPABASE_URL}/storage/v1/object/public/chat-files/${path}`;
          } else if (removeAvatar) patch.avatar_url = null;
          const { data, error } = await db.from("profiles").update(patch).eq("id", state.me.id).select().single();
          if (error) throw error;
          state.profile = data;
          emit("profile-updated");
          renderProfile();
          toast("Profile updated", { kind: "success" });
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          return true;
        } catch (e) {
          busy(btn, false);
          formErr.textContent = friendlyError(e, "Couldn't save your profile.");
          return false;
        }
      } },
    ],
  });
}

/* ------------------------------------------------------- change password */
async function changePassword() {
  const field = (id, label, auto) => {
    const input = h("input.field-input", { id, type: "password", placeholder: " ", autocomplete: auto, maxLength: 72 });
    const toggle = h("button.field-eye", { type: "button", "aria-label": "Show password" }, icon("eye"));
    toggle.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.replaceChildren(icon(show ? "eyeOff" : "eye"));
      toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });
    const err = h("p.field-error", { role: "alert" });
    input.addEventListener("input", () => { err.textContent = ""; input.parentElement.classList.remove("has-error"); });
    return { input, err, node: [h("label.field.has-eye", { for: id }, input, h("span.field-label", label), toggle), err] };
  };
  const cur = field("pw-current", "Current password", "current-password");
  const next = field("pw-new", "New password", "new-password");
  const again = field("pw-again", "Confirm new password", "new-password");
  const others = h("input", { type: "checkbox", id: "pw-others", checked: true });
  const formErr = h("p.form-error", { role: "alert" });
  const fail = (f, msg) => { f.err.textContent = msg; f.input.parentElement.classList.add("has-error"); f.input.focus(); return false; };

  modal({
    title: "Change password",
    iconName: "key",
    body: [h("input", { type: "text", autocomplete: "username", value: state.account?.username || "", hidden: true, readOnly: true }),
      ...cur.node, ...next.node, ...again.node,
      h("label.check-row", { for: "pw-others" }, others, h("span", "Sign out of all other devices")), formErr],
    actions: [
      { label: "Cancel", kind: "ghost" },
      { label: "Change password", kind: "primary", onClick: async (m, btn) => {
        formErr.textContent = "";
        const c = cur.input.value, n = next.input.value, a = again.input.value;
        if (!c) return fail(cur, "Enter your current password.");
        if (n.length < 6) return fail(next, "Use at least 6 characters.");
        if (n.length > 72) return fail(next, "Use 72 characters or fewer.");
        if (n === c) return fail(next, "Choose a password you haven't used here.");
        if (a !== n) return fail(again, "Passwords don't match.");
        busy(btn, true, "Saving");
        try {
          const { data: ok, error: vErr } = await db.rpc("verify_password", { p_password: c });
          if (vErr) throw vErr;
          if (!ok) { busy(btn, false); return fail(cur, "Wrong password."); }
          const { error } = await db.auth.updateUser({ password: n });
          if (error) throw error;
          if (others.checked) await db.rpc("revoke_other_devices");
          toast(others.checked ? "Password changed. Other devices were signed out." : "Password changed.", { kind: "success" });
          return true;
        } catch (e) {
          busy(btn, false);
          formErr.textContent = /weak|short|at least/i.test(e.message || "") ? `Password rejected: ${e.message}` : friendlyError(e, "Couldn't change the password.");
          return false;
        }
      } },
    ],
  });
}

export { confirmDialog };
