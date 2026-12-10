// Persistent Storage Cache & Global Supabase Leaderboard Sync
// - IndexedDB: caches user's .nes ROM locally
// - Supabase REST API: global Top 10 multiplayer scoreboard (zero external SDK, offline fallback)
// - localStorage: player name, keybindings, and offline scoreboard cache

const SUPABASE_URL = "https://xiixeznkfzhntwdaxosz.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_qIOgK3V7fx4WBv-VnWHcJg_bySkrX4X";

const DB_NAME = "ForgottenNinjaDB";
const STORE_NAME = "roms";
const KEY_NAME = "fn_player_name";
const KEY_SCORES = "fn_scoreboard";
const KEY_KEYS = "fn_keybindings";
const KEY_LAYOUT = "fn_layout";

const SB_HEADERS = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  "Content-Type": "application/json",
};

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("No IndexedDB"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheRom(bytes) {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(bytes, "last_rom");
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  } catch { /* ignore in restricted contexts */ }
}

export async function loadCachedRom() {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get("last_rom");
    return await new Promise((res, rej) => { req.onsuccess = () => res(req.result || null); req.onerror = rej; });
  } catch {
    return null;
  }
}

export async function clearCachedRom() {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete("last_rom");
  } catch { /* ignore */ }
}

export function getPlayerName() {
  try { return localStorage.getItem(KEY_NAME) || ""; } catch { return ""; }
}

export function setPlayerName(name) {
  try { localStorage.setItem(KEY_NAME, name.trim().slice(0, 12).toUpperCase()); } catch { /* ignore */ }
}

export function getScoreboard() {
  try {
    const raw = localStorage.getItem(KEY_SCORES);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function saveLocalScoreboard(list) {
  try { localStorage.setItem(KEY_SCORES, JSON.stringify(list.slice(0, 10))); } catch { /* ignore */ }
}

export async function fetchGlobalScores() {
  if (typeof fetch !== "function") {
    return { online: false, scores: getScoreboard() };
  }
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/scores?select=name,score,stage,cheated&order=score.desc,updated_at.asc&limit=10`,
      { headers: SB_HEADERS }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const scores = await res.json();
    if (Array.isArray(scores)) {
      saveLocalScoreboard(scores);
      return { online: true, scores };
    }
  } catch {
    // Offline or blocked: fall back to cached scoreboard
  }
  return { online: false, scores: getScoreboard() };
}

let pendingSubmit = null;
let submitTimer = null;

async function flushPendingSubmit() {
  if (!pendingSubmit || typeof fetch !== "function") return;
  const payload = pendingSubmit;
  pendingSubmit = null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_score`, {
      method: "POST",
      headers: SB_HEADERS,
      body: JSON.stringify({
        p_name: payload.name,
        p_score: payload.score,
        p_stage: payload.stage,
        p_cheated: payload.cheated,
      }),
    });
    if (!res.ok) return;
    const scores = await res.json();
    if (Array.isArray(scores)) {
      saveLocalScoreboard(scores);
      if (payload.onUpdate) payload.onUpdate(scores, true);
    }
  } catch {
    // Offline fallback already saved locally
  }
}

export function recordScore(name, score, stage, cheated = false, onUpdate = null) {
  const cleanName = (name || "").trim().slice(0, 12).toUpperCase();
  if (!cleanName || score <= 0) return getScoreboard();

  // Optimistic local update
  const list = getScoreboard();
  const existing = list.find((e) => e.name === cleanName);
  if (existing) {
    if (score > existing.score) {
      existing.score = score;
      existing.stage = stage;
      existing.cheated = Boolean(existing.cheated || cheated);
    }
  } else {
    list.push({ name: cleanName, score, stage, cheated: Boolean(cheated) });
  }
  list.sort((a, b) => b.score - a.score);
  const top = list.slice(0, 10);
  saveLocalScoreboard(top);

  // Debounced global Supabase sync (1.2s)
  if (!pendingSubmit || score >= pendingSubmit.score) {
    pendingSubmit = { name: cleanName, score, stage, cheated: Boolean(cheated), onUpdate };
  }
  clearTimeout(submitTimer);
  submitTimer = setTimeout(flushPendingSubmit, 1200);

  return top;
}

export function getSavedKeybindings() {
  try {
    const raw = localStorage.getItem(KEY_KEYS);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function saveKeybindings(map, layout) {
  try {
    localStorage.setItem(KEY_KEYS, JSON.stringify(map));
    localStorage.setItem(KEY_LAYOUT, layout);
  } catch { /* ignore */ }
}

export function getSavedLayout() {
  try { return localStorage.getItem(KEY_LAYOUT) || "AZERTY"; } catch { return "AZERTY"; }
}
