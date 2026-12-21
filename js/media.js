/* CHATS — media: signed URLs, uploads with progress, voice recorder/player. */
import { db, state, h, icon, fmtDuration, SUPABASE_URL, SUPABASE_KEY, uuid } from "./core.js?v=20261221b";

/* ------------------------------------------------------- signed URLs */
const urlCache = new Map(); // key bucket/path -> { url, exp }
const pending = new Map();  // bucket -> Map(path -> [resolve])
let flushTimer = null;

/** Parse a legacy public URL (…/object/public/chat-files/<path>) into bucket/path. */
export function parseStorageUrl(url) {
  if (!url) return null;
  const m = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/([^?]+)/.exec(url);
  return m ? { bucket: decodeURIComponent(m[1]), path: decodeURIComponent(m[2]) } : null;
}

/** Resolve a (bucket, path) to a short-lived signed URL; batched per tick. */
export function signedUrl(bucket, path, ttl = 3600) {
  const key = `${bucket}/${path}`;
  const hit = urlCache.get(key);
  if (hit && hit.exp > Date.now() + 60000) return Promise.resolve(hit.url);
  if (ttl < 3600) return single(bucket, path, ttl);
  return new Promise((resolve) => {
    if (!pending.has(bucket)) pending.set(bucket, new Map());
    const map = pending.get(bucket);
    if (!map.has(path)) map.set(path, []);
    map.get(path).push(resolve);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 15);
  });
}

async function single(bucket, path, ttl) {
  const { data, error } = await db.storage.from(bucket).createSignedUrl(path, ttl);
  if (error) return null;
  return data.signedUrl;
}

async function flush() {
  const batches = [...pending.entries()];
  pending.clear();
  for (const [bucket, map] of batches) {
    const paths = [...map.keys()];
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { data, error } = await db.storage.from(bucket).createSignedUrls(chunk, 3600);
      chunk.forEach((p) => {
        const item = !error && data?.find((d) => d.path === p);
        const url = item && !item.error && item.signedUrl ? item.signedUrl : null;
        if (url) urlCache.set(`${bucket}/${p}`, { url, exp: Date.now() + 3600 * 1000 });
        map.get(p).forEach((r) => r(url));
      });
    }
  }
}

/** URL for any stored image reference (legacy public URL, or bucket path). */
export async function resolveUrl(ref) {
  if (!ref) return null;
  const parsed = parseStorageUrl(ref);
  if (!parsed) return ref;
  return (await signedUrl(parsed.bucket, parsed.path)) || null;
}

/** Media URL for a message the viewer is allowed to see without consuming a view. */
export async function messageMediaUrl(m) {
  if (m.media_path) return signedUrl(m.media_bucket || "chat-media", m.media_path);
  return resolveUrl(m.file_url);
}

/** Consume one view (server-enforced) and return a 60-second URL. */
export async function openLimitedMedia(m) {
  const { data, error } = await db.rpc("open_media", { mid: m.id });
  if (error) throw error;
  if (!data?.ok) return { ok: false, reason: data?.reason || "unavailable" };
  const url = await single(data.bucket, data.path, 60);
  if (!url) return { ok: false, reason: "unavailable" };
  return { ok: true, url, remaining: data.remaining };
}

export function avatarNode(profile, size = "md") {
  const node = h(`span.avatar.avatar-${size}`, { "aria-hidden": "true" });
  const name = profile?.display_name || profile?.username || "?";
  node.textContent = name.trim().charAt(0).toUpperCase() || "?";
  node.dataset.hue = String([...(profile?.id || name)].reduce((a, c) => a + c.charCodeAt(0), 0) % 6);
  if (profile?.avatar_url) {
    resolveUrl(profile.avatar_url).then((url) => {
      if (!url) return;
      const img = new Image();
      img.alt = "";
      img.decoding = "async";
      img.onload = () => { node.textContent = ""; node.append(img); node.classList.add("has-img"); };
      img.src = url;
    });
  }
  return node;
}

/* ------------------------------------------------- upload with progress */
export function mimeBase(type) {
  return String(type || "").split(";")[0].trim().toLowerCase();
}

export function uploadFile(bucket, path, file, { contentType, onProgress, signal } = {}) {
  return new Promise(async (resolve, reject) => {
    const { data: { session } } = await db.auth.getSession();
    if (!session) return reject(new Error("Not signed in"));
    const xhr = new XMLHttpRequest();
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    xhr.open("POST", `${SUPABASE_URL}/storage/v1/object/${bucket}/${encoded}`);
    xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
    xhr.setRequestHeader("apikey", SUPABASE_KEY);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.setRequestHeader("Content-Type", contentType || mimeBase(file.type) || "application/octet-stream");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve({ path });
      let msg = `Upload failed (HTTP ${xhr.status})`;
      try { const j = JSON.parse(xhr.responseText); msg = j.message || j.error || msg; } catch { /* keep */ }
      if (/mime type/i.test(msg)) msg = "This file type isn't supported.";
      if (/maximum allowed size|payload too large/i.test(msg) || xhr.status === 413) msg = "This file is too large (50 MB max).";
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("Network error while uploading."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(file);
  });
}

export function mediaPathFor(file, kind) {
  const ext = (file.name?.split(".").pop() || (kind === "audio" ? "webm" : "bin")).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  return `${state.me.id}/${kind}/${new Date().toISOString().slice(0, 7)}/${uuid()}.${ext}`;
}

/* -------------------------------------------- image/video dimensions */
export function readMediaSize(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    if (file.type.startsWith("image/")) {
      const img = new Image();
      img.onload = () => { resolve({ w: img.naturalWidth, h: img.naturalHeight, url }); };
      img.onerror = () => resolve({ w: 0, h: 0, url });
      img.src = url;
    } else {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => resolve({ w: v.videoWidth, h: v.videoHeight, duration: v.duration, url });
      v.onerror = () => resolve({ w: 0, h: 0, url });
      v.src = url;
    }
  });
}

/* ---------------------------------------------------- voice recorder */
function pickAudioMime() {
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return options.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported?.(t)) || "";
}

/**
 * startRecording({ onTick(ms, level) }) → { stop(): Promise<{blob, mime, durationMs, waveform}>, cancel() }
 */
export async function startRecording({ onTick } = {}) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    throw new Error("Voice recording isn't supported in this browser.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mime = pickAudioMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  const levels = [];
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const started = performance.now();
  let raf = 0, stopped = false;
  const loop = () => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
    const level = Math.min(1, Math.sqrt(sum / buf.length) * 3.2);
    levels.push(level);
    onTick?.(performance.now() - started, level);
    raf = requestAnimationFrame(loop);
  };
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  rec.start(250);
  loop();

  const cleanup = () => {
    stopped = true;
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
  };

  return {
    stop: () => new Promise((resolve) => {
      if (stopped) return;
      const durationMs = Math.round(performance.now() - started);
      rec.onstop = () => {
        cleanup();
        const type = mimeBase(rec.mimeType || mime || "audio/webm");
        resolve({ blob: new Blob(chunks, { type }), mime: type, durationMs, waveform: downsample(levels, 48) });
      };
      rec.stop();
    }),
    cancel: () => { if (stopped) return; rec.onstop = cleanup; try { rec.stop(); } catch { cleanup(); } },
  };
}

function downsample(values, n) {
  if (!values.length) return Array(n).fill(0.08);
  const out = [];
  const size = values.length / n;
  for (let i = 0; i < n; i++) {
    const slice = values.slice(Math.floor(i * size), Math.max(Math.floor(i * size) + 1, Math.floor((i + 1) * size)));
    out.push(Math.max(...slice));
  }
  const max = Math.max(...out, 0.05);
  return out.map((v) => Math.round(Math.max(0.06, v / max) * 100) / 100);
}

/** Real waveform from audio data (used for older voice notes without one). */
async function computeWaveform(url, n = 48) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    const audio = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
    const data = audio.getChannelData(0);
    const size = Math.floor(data.length / n) || 1;
    const out = [];
    for (let i = 0; i < n; i++) {
      let max = 0;
      for (let j = i * size; j < Math.min(data.length, (i + 1) * size); j += 16) max = Math.max(max, Math.abs(data[j]));
      out.push(max);
    }
    ctx.close().catch(() => {});
    const peak = Math.max(...out, 0.01);
    return { waveform: out.map((v) => Math.max(0.06, v / peak)), duration: audio.duration * 1000 };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------- voice player */
let activePlayer = null;

/**
 * voicePlayer({ message, getUrl: async () => url|null, onConsumed })
 * getUrl is called on first play (it may consume a limited view).
 */
export function voicePlayer({ message, getUrl, mine }) {
  const bars = (message.waveform && Array.isArray(message.waveform) && message.waveform.length) ? message.waveform : Array(48).fill(0.14);
  const wave = h("div.voice-wave", { role: "slider", "aria-label": "Seek voice message", tabindex: "0", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "0" });
  const drawBars = (list) => wave.replaceChildren(...list.map((v) => h("i", { style: { height: `${Math.round(10 + v * 90)}%` } })));
  drawBars(bars);
  const playBtn = h("button.voice-play", { type: "button", "aria-label": "Play voice message" }, icon("play"));
  const time = h("span.voice-time", fmtDuration(message.duration_ms || 0));
  const speed = h("button.voice-speed", { type: "button", "aria-label": "Playback speed" }, "1×");
  const node = h(`div.voice${mine ? ".mine" : ""}`, playBtn, h("div.voice-body", wave, h("div.voice-meta", time, speed)));

  let audio = null, duration = (message.duration_ms || 0) / 1000, loading = false, rate = 1;
  const setProgress = (p) => {
    node.style.setProperty("--p", String(p));
    const count = Math.round(p * wave.children.length);
    [...wave.children].forEach((b, i) => b.classList.toggle("on", i < count));
    wave.setAttribute("aria-valuenow", String(Math.round(p * 100)));
  };

  async function ensure() {
    if (audio) return true;
    if (loading) return false;
    loading = true;
    node.classList.add("loading");
    try {
      const url = await getUrl();
      if (!url) return false;
      audio = new Audio();
      audio.preload = "auto";
      audio.src = url;
      audio.playbackRate = rate;
      audio.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) duration = audio.duration;
        else {
          // Chrome reports Infinity for MediaRecorder WebM until it seeks.
          audio.currentTime = 1e7;
          audio.addEventListener("timeupdate", function fix() {
            audio.removeEventListener("timeupdate", fix);
            if (Number.isFinite(audio.duration)) duration = audio.duration;
            audio.currentTime = 0;
          });
        }
      });
      audio.addEventListener("timeupdate", () => {
        if (!duration) return;
        setProgress(Math.min(1, audio.currentTime / duration));
        time.textContent = fmtDuration(audio.currentTime * 1000);
      });
      audio.addEventListener("play", () => { playBtn.replaceChildren(icon("pause")); node.classList.add("playing"); playBtn.setAttribute("aria-label", "Pause voice message"); });
      audio.addEventListener("pause", () => { playBtn.replaceChildren(icon("play")); node.classList.remove("playing"); playBtn.setAttribute("aria-label", "Play voice message"); });
      audio.addEventListener("ended", () => { setProgress(0); time.textContent = fmtDuration(duration * 1000); });
      if (!message.waveform) computeWaveform(url).then((r) => { if (r) { drawBars(r.waveform); if (!duration) duration = r.duration / 1000; } });
      return true;
    } finally {
      loading = false;
      node.classList.remove("loading");
    }
  }

  async function toggle() {
    if (!(await ensure())) return;
    if (audio.paused) {
      if (activePlayer && activePlayer !== api) activePlayer.pause();
      activePlayer = api;
      try { await audio.play(); } catch { /* user gesture issues */ }
    } else audio.pause();
  }
  async function seekTo(p) {
    if (!(await ensure())) return;
    if (!duration) return;
    audio.currentTime = Math.max(0, Math.min(duration - 0.05, p * duration));
    setProgress(p);
    time.textContent = fmtDuration(audio.currentTime * 1000);
  }

  playBtn.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });
  speed.addEventListener("click", (e) => {
    e.stopPropagation();
    rate = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    speed.textContent = `${rate}×`;
    if (audio) audio.playbackRate = rate;
  });
  let dragging = false;
  const seekFromEvent = (e) => { const r = wave.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  wave.addEventListener("pointerdown", (e) => { e.stopPropagation(); dragging = true; wave.setPointerCapture(e.pointerId); seekTo(seekFromEvent(e)); });
  wave.addEventListener("pointermove", (e) => { if (dragging) { setProgress(seekFromEvent(e)); } });
  wave.addEventListener("pointerup", (e) => { if (dragging) { dragging = false; seekTo(seekFromEvent(e)); } });
  wave.addEventListener("keydown", (e) => {
    if (!audio || !duration) return;
    if (e.key === "ArrowRight") { e.preventDefault(); seekTo(Math.min(1, audio.currentTime / duration + 0.05)); }
    if (e.key === "ArrowLeft") { e.preventDefault(); seekTo(Math.max(0, audio.currentTime / duration - 0.05)); }
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); }
  });

  const api = { node, pause: () => audio?.pause(), destroy: () => { audio?.pause(); audio = null; } };
  return api;
}

export function pauseAllAudio() { activePlayer?.pause(); }
