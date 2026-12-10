// Persistent Storage Cache (IndexedDB for ROM + localStorage for Name, Scoreboard, Keybindings)

const DB_NAME = "ForgottenNinjaDB";
const STORE_NAME = "roms";
const KEY_NAME = "fn_player_name";
const KEY_SCORES = "fn_scoreboard";
const KEY_KEYS = "fn_keybindings";
const KEY_LAYOUT = "fn_layout";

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

export function recordScore(name, score, stage) {
  if (!name || score <= 0) return getScoreboard();
  const list = getScoreboard();
  const existing = list.find((e) => e.name === name);
  if (existing) {
    if (score > existing.score) {
      existing.score = score;
      existing.stage = stage;
    }
  } else {
    list.push({ name, score, stage });
  }
  list.sort((a, b) => b.score - a.score);
  const top = list.slice(0, 10);
  try { localStorage.setItem(KEY_SCORES, JSON.stringify(top)); } catch { /* ignore */ }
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
