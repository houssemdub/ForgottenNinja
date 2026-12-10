import { PRG_ROM, CHR_ROM } from "./rom_data.js";
import { PPU } from "./ppu/ppu.js";
import { APU } from "./apu/apu.js";
import { Input, BUTTON } from "./input/input.js";
import { CPU } from "./cpu/cpu.js";
import { registerSubroutines } from "./cpu/recompiled.js";
import { liftRom } from "./cpu/lifter.js";
import { applyRebrand } from "./rebrand/rebrand.js";
import { Cheats } from "./cheats/cheats.js";
import { cacheRom, loadCachedRom, clearCachedRom, getPlayerName, setPlayerName, getScoreboard, recordScore, fetchGlobalScores, getSavedKeybindings, saveKeybindings, getSavedLayout } from "./storage/storage.js";

let ppu = null;
const apu = new APU();
const input = new Input();
const cheats = new Cheats();
let cpu = null;
let romLoaded = false;
let playerName = getPlayerName();
let paused = false;
let frames = 0;
let lastFpsTime = performance.now();
let saveSlot = null;
let lastRecordedScore = 0;
let sessionCheated = false;
let prevInGame = false;

// Restore saved keybindings
const savedLayout = getSavedLayout();
const savedKeys = getSavedKeybindings();
if (savedKeys) input.loadCustomMap(savedKeys, savedLayout);
else input.setLayout(savedLayout);

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d", { alpha: false });
const imgData = ctx.createImageData(256, 240);
const imgU32 = new Uint32Array(imgData.data.buffer);

const fpsEl = document.getElementById("fps");
const romBadgeEl = document.getElementById("rom-badge");
const screenWrap = document.getElementById("screen-wrap");
const toastEl = document.getElementById("toast");
const dropEl = document.getElementById("rom-drop");
const fileEl = document.getElementById("rom-file");

function showToast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1500);
}

function setCartStatus(ready) {
  romLoaded = ready;
  if (romBadgeEl) {
    romBadgeEl.textContent = ready ? "CART READY" : "NO CART";
    romBadgeEl.classList.toggle("ready", ready);
  }
  if (dropEl) {
    dropEl.classList.toggle("open", !ready);
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function setNetBadge(online) {
  const el = document.getElementById("net-status");
  if (!el) return;
  el.textContent = online ? "GLOBAL" : "LOCAL";
  el.classList.toggle("online", !!online);
}

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function formatScoreDate(iso) {
  if (!iso) return "----/--/-- --:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "----/--/-- --:--";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function renderScoreboard(list, online) {
  if (online !== undefined) setNetBadge(online);
  const ul = document.getElementById("scoreboard");
  if (!ul) return;
  const rows = list || getScoreboard();
  if (!rows.length) {
    ul.innerHTML = `<li><div class="score-top"><span>NO SCORES YET</span><span class="score-pts">0</span></div></li>`;
    return;
  }
  ul.innerHTML = rows
    .map((r, i) => {
      const safeName = escapeHtml(r.name);
      const stg = Math.max(1, Number(r.stage) || 1);
      const dt = formatScoreDate(r.updated_at);
      return `<li class="${r.name === playerName ? "me" : ""}">` +
        `<div class="score-top"><span><span class="score-rank">#${i + 1}</span>${safeName}</span><span class="score-pts">${Number(r.score) || 0}</span></div>` +
        `<div class="score-meta"><span>STG ${stg}</span><span>${dt}</span></div>` +
        `</li>`;
    })
    .join("");
}

async function refreshGlobalLeaderboard() {
  const { online, scores } = await fetchGlobalScores();
  renderScoreboard(scores, online);
}

function bootRom(prg, chr, usePrecompiled) {
  const prgCopy = prg.slice();
  applyRebrand(prgCopy);
  ppu = new PPU(chr);
  cpu = new CPU(prgCopy, ppu, apu, input);
  if (usePrecompiled && typeof registerSubroutines === "function") {
    registerSubroutines(cpu);
  } else {
    liftRom(prgCopy, cpu);
  }
  ppu.reset();
  cpu.reset();
  cheats.attachCpu(cpu);
  lastRecordedScore = 0;
  setCartStatus(true);
}

async function initBoot() {
  if (typeof PRG_ROM !== "undefined" && PRG_ROM) {
    bootRom(PRG_ROM, CHR_ROM, true);
    return;
  }
  const cached = await loadCachedRom();
  if (cached && cached.length >= 16 + 16384) {
    const prgSize = cached[4] * 16384;
    const chrSize = cached[5] * 8192;
    if (cached.length >= 16 + prgSize) {
      const prg = cached.slice(16, 16 + prgSize);
      const chr = chrSize > 0 ? cached.slice(16 + prgSize, 16 + prgSize + chrSize) : new Uint8Array(16384);
      bootRom(prg, chr, false);
      showToast("CACHED ROM LOADED");
      return;
    }
  }
  setCartStatus(false);
}

// Player Name Gate + Click-to-Rename
const nameModal = document.getElementById("name-modal");
const nameInput = document.getElementById("name-input");

function openNameModal() {
  if (!nameModal) return;
  if (nameInput) nameInput.value = playerName || "";
  nameModal.classList.add("open");
  setTimeout(() => nameInput?.focus(), 30);
}

function applyPlayerName(n) {
  playerName = (n || "KAGE").trim().slice(0, 12).toUpperCase() || "KAGE";
  setPlayerName(playerName);
  const el = document.getElementById("hud-name");
  if (el) el.textContent = playerName;
  renderScoreboard();
}

if (!playerName) {
  renderScoreboard();
  openNameModal();
} else {
  applyPlayerName(playerName);
}

document.getElementById("box-player")?.addEventListener("click", openNameModal);
document.getElementById("btn-name-ok")?.addEventListener("click", () => {
  applyPlayerName(nameInput?.value);
  nameModal?.classList.remove("open");
  apu.initAudio();
});
nameInput?.addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Enter") {
    applyPlayerName(nameInput.value);
    nameModal?.classList.remove("open");
    apu.initAudio();
  }
});

// Keybindings UI
const KEY_LABELS = [
  [BUTTON.UP, "UP / JUMP"],
  [BUTTON.DOWN, "CROUCH"],
  [BUTTON.LEFT, "LEFT"],
  [BUTTON.RIGHT, "RIGHT"],
  [BUTTON.B, "SWORD (B)"],
  [BUTTON.A, "SHURIKEN (A)"],
  [BUTTON.START, "START"],
  [BUTTON.SELECT, "SELECT"],
];

let listeningBtn = null;
function renderKeyList() {
  const listEl = document.getElementById("key-list");
  const layoutBtn = document.getElementById("btn-layout");
  if (layoutBtn) layoutBtn.textContent = input.layout;
  if (!listEl) return;
  listEl.innerHTML = "";
  for (const [btn, label] of KEY_LABELS) {
    const row = document.createElement("div");
    row.className = "key-row";
    const span = document.createElement("span");
    span.textContent = label;
    const b = document.createElement("button");
    b.className = "key-bind" + (listeningBtn === btn ? " listening" : "");
    b.textContent = listeningBtn === btn ? "PRESS KEY" : input.getKeyForButton(btn);
    b.addEventListener("click", () => {
      listeningBtn = listeningBtn === btn ? null : btn;
      renderKeyList();
    });
    row.append(span, b);
    listEl.appendChild(row);
  }
}

window.addEventListener("keydown", (e) => {
  if (nameModal?.classList.contains("open")) return;
  if (listeningBtn !== null) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key !== "Escape") {
      input.bindKey(listeningBtn, e.key);
      saveKeybindings(input.keyMap, input.layout);
      showToast("KEY UPDATED");
    }
    listeningBtn = null;
    renderKeyList();
  }
}, true);

document.getElementById("btn-layout")?.addEventListener("click", () => {
  const next = input.layout === "AZERTY" ? "QWERTY" : "AZERTY";
  input.setLayout(next);
  saveKeybindings(input.keyMap, input.layout);
  renderKeyList();
  showToast(`PRESET: ${next}`);
});
renderKeyList();

// Cheats UI
function isAnyCheatOn() {
  return Boolean(cheats.godMode || cheats.infiniteLives || cheats.maxSuit);
}

function syncScoreLabel() {
  const lbl = document.getElementById("hud-score-label");
  if (!lbl) return;
  lbl.textContent = sessionCheated ? "SCORE [CHEAT]" : "SCORE";
  lbl.classList.toggle("unranked", sessionCheated);
}

function updateHudNow() {
  if (!romLoaded || !cpu || !ppu) return;
  const inGame = cpu.ram[0x2D] > 0;
  if (!prevInGame && inGame) {
    // Fresh game started from Title Screen
    sessionCheated = isAnyCheatOn();
    lastRecordedScore = 0;
  }
  prevInGame = inGame;
  if (isAnyCheatOn() && inGame) sessionCheated = true;
  syncScoreLabel();

  const hud = cheats.readHud(cpu, ppu);
  document.getElementById("hud-score").textContent = hud.score;
  document.getElementById("hud-lives").textContent = hud.lives;
  document.getElementById("hud-stage").textContent = hud.stage;

  // Strictly block cheated runs from entering local or global scoreboard
  if (!sessionCheated && hud.score > lastRecordedScore && playerName) {
    lastRecordedScore = hud.score;
    const optimistic = recordScore(playerName, hud.score, hud.stage, false, (remoteScores, online) => {
      renderScoreboard(remoteScores, online);
    });
    renderScoreboard(optimistic);
  }
}

function bindCheat(id, prop, label, onToggle) {
  const el = document.getElementById(id);
  el?.addEventListener("click", () => {
    const next = !cheats[prop];
    if (next) {
      sessionCheated = true;
      syncScoreLabel();
    }
    if (onToggle) onToggle(next);
    else cheats[prop] = next;
    if (cpu) cheats.apply(cpu);
    updateHudNow();
    el.classList.toggle("active", cheats[prop]);
    el.lastElementChild.textContent = cheats[prop] ? "ON" : "OFF";
    showToast(next ? `${label}: ON (UNRANKED)` : `${label}: OFF`);
  });
}
bindCheat("cheat-god", "godMode", "GOD MODE");
bindCheat("cheat-lives", "infiniteLives", "INF LIVES");
bindCheat("cheat-suit", "maxSuit", "MAX SUIT", (next) => cheats.setMaxSuit(next, cpu));

document.getElementById("cheat-scroll")?.addEventListener("click", () => {
  if (cheats.castScrollBomb(cpu)) {
    sessionCheated = true;
    syncScoreLabel();
    showToast("SCROLL CAST (UNRANKED)");
  } else {
    showToast("START GAME FIRST");
  }
});

document.getElementById("btn-refresh-scores")?.addEventListener("click", () => {
  refreshGlobalLeaderboard();
  showToast("LEADERBOARD SYNCED");
});

// ROM Insert / File Picker / Global Drag & Drop
async function handleRomFile(file) {
  if (!file) return;
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.length < 16 + 16384 || buf[0] !== 0x4E || buf[1] !== 0x45 || buf[2] !== 0x53 || buf[3] !== 0x1A) {
    showToast("INVALID .NES FILE");
    return;
  }
  const prgSize = buf[4] * 16384;
  const chrSize = buf[5] * 8192;
  if (prgSize !== 32768 && prgSize !== 16384) {
    showToast("UNSUPPORTED MAPPER");
    return;
  }
  await cacheRom(buf);
  let prg = buf.slice(16, 16 + prgSize);
  if (prgSize === 16384) {
    // Mirror 16KB NROM-128 to 32KB
    const mirrored = new Uint8Array(32768);
    mirrored.set(prg, 0);
    mirrored.set(prg, 16384);
    prg = mirrored;
  }
  const chr = chrSize > 0 ? buf.slice(16 + prgSize, 16 + prgSize + chrSize) : new Uint8Array(16384);
  bootRom(prg, chr, false);
  apu.initAudio();
  showToast("CARTRIDGE LOADED");
}

document.getElementById("btn-insert-rom")?.addEventListener("click", () => {
  if (fileEl) {
    fileEl.value = "";
    fileEl.click();
  }
});

if (fileEl) {
  fileEl.addEventListener("change", (e) => handleRomFile(e.target.files?.[0]));
}

window.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropEl?.classList.add("drag");
});
window.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) dropEl?.classList.remove("drag");
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dropEl?.classList.remove("drag");
  const file = e.dataTransfer?.files?.[0];
  if (file) handleRomFile(file);
});

document.getElementById("btn-clear-cache")?.addEventListener("click", async () => {
  await clearCachedRom();
  if (typeof PRG_ROM === "undefined" || !PRG_ROM) {
    setCartStatus(false);
    ctx.fillStyle = "#020306";
    ctx.fillRect(0, 0, 256, 240);
  }
  showToast("CARTRIDGE EJECTED");
});

function resetGame() {
  if (!romLoaded) { showToast("INSERT .NES FIRST"); return; }
  ppu.reset();
  cpu.reset();
  lastRecordedScore = 0;
  prevInGame = false;
  sessionCheated = isAnyCheatOn();
  syncScoreLabel();
  showToast("SYSTEM RESET");
}

function saveState() {
  if (!romLoaded) { showToast("INSERT .NES FIRST"); return; }
  saveSlot = {
    sessionCheated,
    cpu: { a: cpu.a, x: cpu.x, y: cpu.y, sp: cpu.sp, pc: cpu.pc, p: cpu.p, cycles: cpu.cycles },
    ram: cpu.ram.slice(),
    ppu: {
      chrBank: ppu.chrBank, ctrl: ppu.ctrl, mask: ppu.mask, status: ppu.status,
      oamAddr: ppu.oamAddr, v: ppu.v, t: ppu.t, x: ppu.x, w: ppu.w,
      readBuffer: ppu.readBuffer, scanline: ppu.scanline, cycle: ppu.cycle,
      nmiPending: ppu.nmiPending,
    },
    vram: ppu.vram.slice(),
    palette: ppu.palette.slice(),
    oam: ppu.oam.slice(),
  };
  showToast("STATE SAVED");
}

function loadState() {
  if (!saveSlot || !romLoaded) { showToast("NO SAVED STATE"); return; }
  sessionCheated = Boolean(sessionCheated || saveSlot.sessionCheated || isAnyCheatOn());
  syncScoreLabel();
  Object.assign(cpu, saveSlot.cpu);
  cpu.ram.set(saveSlot.ram);
  Object.assign(ppu, saveSlot.ppu);
  ppu.vram.set(saveSlot.vram);
  ppu.palette.set(saveSlot.palette);
  ppu.oam.set(saveSlot.oam);
  showToast("STATE LOADED");
}

initBoot();
refreshGlobalLeaderboard();
window.addEventListener("online", () => {
  refreshGlobalLeaderboard();
  showToast("ONLINE — SCORES SYNCED");
});
setInterval(() => {
  if (typeof document === "undefined" || document.visibilityState !== "hidden") {
    refreshGlobalLeaderboard();
  }
}, 15000);
input.attach();

const unlockAudio = () => {
  apu.initAudio();
  window.removeEventListener("keydown", unlockAudio);
  window.removeEventListener("pointerdown", unlockAudio);
};
window.addEventListener("keydown", unlockAudio);
window.addEventListener("pointerdown", unlockAudio);

window.addEventListener("keydown", (e) => {
  if (nameModal?.classList.contains("open") || listeningBtn !== null) return;
  if (e.key === "F5") { e.preventDefault(); saveState(); }
  else if (e.key === "F8") { e.preventDefault(); loadState(); }
  else if (e.key.toLowerCase() === "p") {
    paused = !paused;
    const btn = document.getElementById("btn-pause");
    if (btn) btn.textContent = paused ? "Resume" : "Pause";
    showToast(paused ? "PAUSED" : "RESUMED");
  }
});

document.getElementById("btn-pause")?.addEventListener("click", (e) => {
  paused = !paused;
  e.target.textContent = paused ? "Resume" : "Pause";
});
document.getElementById("btn-reset")?.addEventListener("click", resetGame);
document.getElementById("btn-save")?.addEventListener("click", saveState);
document.getElementById("btn-load")?.addEventListener("click", loadState);
document.getElementById("btn-scanlines")?.addEventListener("click", (e) => {
  const on = screenWrap.classList.toggle("crt");
  e.target.textContent = on ? "CRT: ON" : "CRT: OFF";
});
document.getElementById("btn-fullscreen")?.addEventListener("click", () => {
  const cab = document.getElementById("cabinet");
  if (!document.fullscreenElement) cab.requestFullscreen?.();
  else document.exitFullscreen?.();
});
document.getElementById("btn-mute")?.addEventListener("click", (e) => {
  apu.setMuted(!apu.muted);
  e.target.textContent = apu.muted ? "Unmute" : "Mute";
});
document.getElementById("vol-slider")?.addEventListener("input", (e) => {
  apu.setVolume(parseFloat(e.target.value));
});

const FRAME_MS = 1000 / 60.0988;
let lastTime = performance.now();
let acc = 0;

function loop(now) {
  requestAnimationFrame(loop);
  if (paused || !romLoaded || nameModal?.classList.contains("open")) {
    lastTime = now;
    return;
  }
  acc += Math.min(now - lastTime, FRAME_MS * 3);
  lastTime = now;

  let stepped = false;
  while (acc >= FRAME_MS) {
    acc -= FRAME_MS;
    cheats.apply(cpu);
    cpu.stepFrame();
    stepped = true;
  }

  if (stepped) {
    imgU32.set(ppu.frameBuffer);
    ctx.putImageData(imgData, 0, 0);
    if ((frames & 15) === 0) updateHudNow();
  }

  frames++;
  if (now - lastFpsTime >= 1000) {
    if (fpsEl) fpsEl.textContent = `${frames} FPS`;
    updateHudNow();
    frames = 0;
    lastFpsTime = now;
  }
}

requestAnimationFrame(loop);
