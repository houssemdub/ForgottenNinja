// Persistent Storage Cache & Two-Way Offline-to-Global Supabase Leaderboard Sync
// - Automatically recovers pre-existing localStorage scores & offline runs to Supabase on boot/reconnect
// - Never overwrites higher local/offline scores before syncing them globally

const SUPABASE_URL = "https://xiixeznkfzhntwdaxosz.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_qIOgK3V7fx4WBv-VnWHcJg_bySkrX4X";

const DB_NAME = "ForgottenNinjaDB";
const STORE_NAME = "roms";
const KEY_NAME = "fn_player_name";
const KEY_SCORES = "fn_scoreboard";
const KEY_UNSYNCED = "fn_unsynced_scores";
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
  } catch { /* ignore */ }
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

function readJsonList(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* ignore */ }
}

export function getScoreboard() {
  return readJsonList(KEY_SCORES);
}

// Merge multiple score arrays keeping highest score per normalized player name
function mergeScores(...lists) {
  const map = new Map();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.name) continue;
      const name = String(item.name).trim().slice(0, 12).toUpperCase();
      const score = Number(item.score) || 0;
      const stage = Math.max(1, Number(item.stage) || 1);
      const cheated = Boolean(item.cheated);
      if (!name || score <= 0) continue;
      const prev = map.get(name);
      if (!prev || score > prev.score) {
        map.set(name, { name, score, stage, cheated: prev ? (prev.cheated || cheated) : cheated });
      } else if (prev && cheated && !prev.cheated && score === prev.score) {
        prev.cheated = true;
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}

function queueUnsyncedScore(entry) {
  const queue = mergeScores(readJsonList(KEY_UNSYNCED), [entry]);
  writeJsonList(KEY_UNSYNCED, queue);
}

async function postScoreRpc(entry) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_score`, {
    method: "POST",
    headers: SB_HEADERS,
    body: JSON.stringify({
      p_name: entry.name,
      p_score: entry.score,
      p_stage: entry.stage || 1,
      p_cheated: Boolean(entry.cheated),
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const scores = await res.json();
  return Array.isArray(scores) ? scores : null;
}

let syncingOffline = false;

export async function fetchGlobalScores() {
  const localBoard = getScoreboard();
  const unsynced = readJsonList(KEY_UNSYNCED);
  const localCandidates = mergeScores(localBoard, unsynced);

  if (typeof fetch !== "function") {
    return { online: false, scores: localCandidates };
  }

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/scores?select=name,score,stage,cheated&order=score.desc,updated_at.asc&limit=10`,
      { headers: SB_HEADERS }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let remoteScores = await res.json();
    if (!Array.isArray(remoteScores)) remoteScores = [];

    // Recover any offline / pre-existing localStorage scores not yet on Supabase (or higher than remote)
    if (!syncingOffline && localCandidates.length > 0) {
      syncingOffline = true;
      try {
        const remoteMap = new Map(remoteScores.map((r) => [String(r.name).toUpperCase(), Number(r.score) || 0]));
        const minTop10 = remoteScores.length >= 10 ? (Number(remoteScores[remoteScores.length - 1].score) || 0) : 0;
        const stillUnsynced = [];

        for (const cand of localCandidates) {
          if (cand.score <= 0 || cand.score % 10 !== 0) continue;
          const remoteBest = remoteMap.get(cand.name) || 0;
          const qualifiesForTop10 = remoteScores.length < 10 || cand.score > minTop10;
          if (cand.score > remoteBest && qualifiesForTop10) {
            try {
              const updated = await postScoreRpc(cand);
              if (updated) remoteScores = updated;
            } catch {
              stillUnsynced.push(cand);
            }
          }
        }
        writeJsonList(KEY_UNSYNCED, stillUnsynced);
      } finally {
        syncingOffline = false;
      }
    }

    const merged = mergeScores(remoteScores, readJsonList(KEY_UNSYNCED));
    writeJsonList(KEY_SCORES, merged);
    return { online: true, scores: merged };
  } catch {
    return { online: false, scores: localCandidates };
  }
}

let pendingSubmit = null;
let submitTimer = null;

async function flushPendingSubmit() {
  if (!pendingSubmit) return;
  const payload = pendingSubmit;
  pendingSubmit = null;

  if (typeof fetch !== "function") return;
  try {
    const remoteScores = await postScoreRpc(payload);
    if (remoteScores) {
      // Remove synced entry from unsynced queue if satisfied
      const remaining = readJsonList(KEY_UNSYNCED).filter(
        (u) => !(u.name === payload.name && u.score <= payload.score)
      );
      writeJsonList(KEY_UNSYNCED, remaining);
      const merged = mergeScores(remoteScores, remaining);
      writeJsonList(KEY_SCORES, merged);
      if (payload.onUpdate) payload.onUpdate(merged, true);
    }
  } catch {
    // Keep queued in KEY_UNSYNCED so next reconnect/poll auto-recovers it!
    if (payload.onUpdate) payload.onUpdate(getScoreboard(), false);
  }
}

export function recordScore(name, score, stage, cheated = false, onUpdate = null) {
  const cleanName = (name || "").trim().slice(0, 12).toUpperCase();
  if (!cleanName || score <= 0) return getScoreboard();

  const entry = { name: cleanName, score, stage: Math.max(1, stage || 1), cheated: Boolean(cheated) };
  queueUnsyncedScore(entry);
  const top = mergeScores(getScoreboard(), [entry]);
  writeJsonList(KEY_SCORES, top);

  if (!pendingSubmit || score >= pendingSubmit.score) {
    pendingSubmit = { ...entry, onUpdate };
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
