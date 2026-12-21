/* CHATS — shared core: Supabase client, state, events, DOM + format helpers. */

const URL_ = window.SUPABASE_URL;
const KEY_ = window.SUPABASE_ANON_KEY;

export const configured = Boolean(URL_ && KEY_ && !String(URL_).includes("PASTE_") && !String(KEY_).includes("PASTE_"));

export const db = configured
  ? window.supabase.createClient(URL_, KEY_, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 20 } },
    })
  : null;

export const SUPABASE_URL = URL_;
export const SUPABASE_KEY = KEY_;

/* ------------------------------------------------------------------ state */
export const state = {
  me: null,            // auth user
  account: null,       // { username, user_id }
  profile: null,       // my profile row
  other: null,         // partner profile row + username + nickname
  started: false,
  page: "chats",
  conversationOpen: false,
  unreadMessages: 0,
  unreadActivity: 0,
};

/* ----------------------------------------------------------------- events */
const bus = new EventTarget();
export const on = (name, fn) => {
  const handler = (e) => fn(e.detail);
  bus.addEventListener(name, handler);
  return () => bus.removeEventListener(name, handler);
};
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

/* -------------------------------------------------------------------- DOM */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/**
 * h("div.cls#id", { attrs, on: {click}, dataset }, ...children)
 */
export function h(tag, props, ...children) {
  const [, name = "div", rest = ""] = /^([a-z0-9-]+)?(.*)$/i.exec(tag) || [];
  const node = document.createElement(name || "div");
  rest.replace(/([.#])([^.#]+)/g, (_, type, value) => {
    if (type === ".") node.classList.add(value);
    else node.id = value;
  });
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "on") Object.entries(v).forEach(([ev, fn]) => node.addEventListener(ev, fn));
      else if (k === "dataset") Object.assign(node.dataset, v);
      else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
      else if (k === "class") node.className += (node.className ? " " : "") + v;
      else if (k === "html") node.innerHTML = v;
      else if (k in node && !k.startsWith("aria") && k !== "role") node[k] = v;
      else node.setAttribute(k, v === true ? "" : String(v));
    }
  }
  append(node, children);
  return node;
}
function append(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/* ------------------------------------------------------------------ icons */
const P = {
  chat: '<path d="M20 11.5a7.5 7.5 0 0 1-11.2 6.53L4 19.5l1.47-4.3A7.5 7.5 0 1 1 20 11.5Z"/>',
  bell: '<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15L6 16.5Z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  send: '<path d="M4.5 12 3 4.5 21 12 3 19.5 4.5 12Zm0 0H11"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4.5 3.5"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="m16 10.5 5-3v9l-5-3"/>',
  play: '<path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor"/>',
  pause: '<rect x="7" y="5.5" width="3.5" height="13" rx="1" fill="currentColor"/><rect x="13.5" y="5.5" width="3.5" height="13" rx="1" fill="currentColor"/>',
  reply: '<path d="M9.5 7 4.5 12l5 5"/><path d="M5 12h9a5.5 5.5 0 0 1 5.5 5.5V19"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
  edit: '<path d="M4.5 19.5h4l10-10a2.83 2.83 0 0 0-4-4l-10 10v4Z"/><path d="m13 7 4 4"/>',
  trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5h9l1-12.5M9 7V4.5h6V7"/>',
  forward: '<path d="M14.5 7l5 5-5 5"/><path d="M19 12h-9A5.5 5.5 0 0 0 4.5 17.5V19"/>',
  share: '<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M5 12.5V18a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 18v-5.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  checks: '<path d="m2.5 12.5 4.5 4.5L16.5 7.5"/><path d="m11.5 16.5.5.5 9.5-9.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  alert: '<path d="M12 3.5 2.5 20h19L12 3.5Z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  shield: '<path d="M12 3 5 6v5.5c0 4.5 3 7.8 7 9.5 4-1.7 7-5 7-9.5V6l-7-3Z"/><path d="M12 8.5v4M12 15.3v.2"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
  moreV: '<circle cx="12" cy="5.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="18.5" r="1.3" fill="currentColor"/>',
  smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9.3 9.8v.2M14.7 9.8v.2"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 6.1A9.9 9.9 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.3 7.6A16.6 16.6 0 0 0 2.5 12S6 18 12 18a9.4 9.4 0 0 0 4.5-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  once: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.6"/><path d="M10.5 9.5 12 8.3V16"/>',
  twice: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.6"/><path d="M9.6 9.6a2.4 2.4 0 1 1 3.6 2.1L9.5 15.6h5"/>',
  infinity: '<path d="M7 9.5a2.5 2.5 0 1 0 0 5c2.5 0 7.5-5 10-5a2.5 2.5 0 1 1 0 5c-2.5 0-7.5-5-10-5Z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  device: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20"/>',
  logout: '<path d="M14 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14"/><path d="M10.5 12H21M17 8l4 4-4 4"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8L10 4h4l1.7 2h1.8A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-8Z"/><circle cx="12" cy="12.5" r="3.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7L21 12.3 12.3 21 3.5 12.2Z"/><circle cx="8" cy="8" r="1.4"/>',
  select: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8.5 12.3 2.4 2.4 4.6-5"/>',
  chevron: '<path d="m9.5 6 6 6-6 6"/>',
  chevronDown: '<path d="m6 9.5 6 6 6-6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/>',
  error: '<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="M12 7.5v5.5M12 16v.3" stroke="#fff"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9"/><path d="M19.5 4v5h-5"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z"/>',
  mail: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  sparkle: '<path d="M12 3.5 13.8 10.2 20.5 12l-6.7 1.8L12 20.5l-1.8-6.7L3.5 12l6.7-1.8L12 3.5Z"/>',
  zoomIn: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M11 8.5v5M8.5 11h5"/>',
  zoomOut: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M8.5 11h5"/>',
  key: '<circle cx="8" cy="14.5" r="4.5"/><path d="M11.2 11.3 20 2.5M17 5.5l2.5 2.5M14.5 8l2 2"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-1 1.6-2.1-.5-1.3.3-2.4 1.7-2.4H18a2.5 2.5 0 0 0 2.5-2.5A8.5 8.5 0 0 0 12 3.5Z"/><circle cx="7.8" cy="11" r="1.1"/><circle cx="11" cy="7.5" r="1.1"/><circle cx="15.5" cy="8.6" r="1.1"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2.5" fill="currentColor"/>',
};

export function icon(name, cls = "") {
  const span = document.createElement("span");
  span.className = `ic ${cls}`.trim();
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name] || ""}</svg>`;
  return span;
}

/* ------------------------------------------------------------------- time */
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
export function fmtDay(d) {
  const date = new Date(d), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(date, now)) return "Today";
  if (sameDay(date, y)) return "Yesterday";
  const diff = (now - date) / 86400000;
  if (diff < 6) return date.toLocaleDateString([], { weekday: "long" });
  return date.toLocaleDateString([], { day: "numeric", month: "long", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}
export function fmtShort(d) {
  if (!d) return "";
  const date = new Date(d), now = new Date();
  if (sameDay(date, now)) return fmtTime(date);
  const diff = (now - date) / 86400000;
  if (diff < 6) return date.toLocaleDateString([], { weekday: "short" });
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}
export function fmtAgo(d) {
  if (!d) return "";
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(d).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}
export const fmtDuration = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export const sameDate = (a, b) => sameDay(new Date(a), new Date(b));

/* ------------------------------------------------------------------ misc */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export const uuid = () =>
  crypto.randomUUID ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

export const initial = (name) => (String(name || "?").trim().charAt(0) || "?").toUpperCase();
export const displayName = (p) => p?.nickname || p?.display_name || p?.username || "User";

export function friendlyError(error, fallback = "Something went wrong. Please try again.") {
  const msg = String(error?.message || error || "");
  if (!msg) return fallback;
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "You're offline or the server can't be reached.";
  if (/jwt expired|invalid jwt|not_authorised|session_not_found/i.test(msg)) return "Your session has ended. Please sign in again.";
  if (/row-level security|permission denied/i.test(msg)) return "You don't have permission to do that.";
  if (/schema cache|could not find the function/i.test(msg)) return "The database is missing the latest migration. Run the CHATS v2 SQL migration.";
  return msg.length > 160 ? fallback : msg;
}

/* --------------------------------------------------------------- devices */
export const clientId = (() => {
  let id = localStorage.getItem("chats_device_id");
  if (!id || id.length < 8) {
    id = uuid();
    localStorage.setItem("chats_device_id", id);
  }
  return id;
})();

export function deviceInfo() {
  const ua = navigator.userAgent;
  const uaData = navigator.userAgentData;
  let browser = "Browser";
  if (/SamsungBrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Firefox|FxiOS/i.test(ua)) browser = "Firefox";
  else if (/CriOS|Chrome/i.test(ua)) browser = "Chrome";
  else if (/Safari/i.test(ua)) browser = "Safari";

  let os = "Unknown OS";
  const platform = uaData?.platform || "";
  if (/iPhone/i.test(ua)) os = "iOS";
  else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) os = "iPadOS";
  else if (/Android/i.test(ua) || /Android/i.test(platform)) os = "Android";
  else if (/Windows/i.test(ua) || /Windows/i.test(platform)) os = "Windows";
  else if (/CrOS/i.test(ua) || /Chrome OS/i.test(platform)) os = "ChromeOS";
  else if (/Mac OS X|Macintosh/i.test(ua) || /macOS/i.test(platform)) os = "macOS";
  else if (/Linux/i.test(ua) || /Linux/i.test(platform)) os = "Linux";

  const mobile = uaData?.mobile ?? /Mobi|iPhone|Android.+Mobile/i.test(ua);
  let device;
  if (os === "iOS") device = "iPhone";
  else if (os === "iPadOS") device = "iPad";
  else if (os === "Android") device = mobile ? "Android phone" : "Android tablet";
  else if (os === "macOS") device = "Mac";
  else if (os === "Windows") device = "Windows PC";
  else if (os === "ChromeOS") device = "Chromebook";
  else if (os === "Linux") device = "Linux computer";
  else device = mobile ? "Phone" : "Computer";
  return { browser, os, device, label: `${browser} on ${device}` };
}

export const isTouch = () => window.matchMedia("(pointer: coarse)").matches;
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
