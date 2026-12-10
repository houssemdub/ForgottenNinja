import { PRG_ROM, CHR_ROM } from "./rom_data.js";
import { PPU } from "./ppu/ppu.js";
import { APU } from "./apu/apu.js";
import { Input, BUTTON } from "./input/input.js";
import { CPU } from "./cpu/cpu.js";
import { registerSubroutines } from "./cpu/recompiled.js";
import { liftRom } from "./cpu/lifter.js";
import { applyRebrand } from "./rebrand/rebrand.js";
import { Cheats } from "./cheats/cheats.js";
import {
  cacheRom, loadCachedRom, clearCachedRom,
  getPlayerName, setPlayerName,
  getScoreboard, recordScore,
  getSavedKeybindings, saveKeybindings, getSavedLayout,
} from "./storage/storage.js";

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
const screenWrap = document.getElementById("screen-wrap");
const toastEl = document.getElementById("toast");

function showToast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1400);
}

function renderScoreboard(list) {
  const ul = document.getElementById("scoreboard");
  if (!ul) return;
  const rows = list || getScoreboard();
  if (!rows.length) {
    ul.innerHTML = `<li><span>NO SCORES YET</span><span>0</span></li>`;
    return;
  }
  ul.innerHTML = rows
    .map((r, i) => `<li class="${r.name === playerName ? "me" : ""}"><span><span class="score-rank">#${i + 1}</span>${r.name}</span><span>${r.score}</span></li>`)
    .join("");
}

function bootRom(prg, chr, usePrecompiled) {
  applyRebrand(prg);
  ppu = new PPU(chr);
  cpu = new CPU(prg, ppu, apu, input);
  if (usePrecompiled) registerSubroutines(cpu);
  else liftRom(prg, cpu);
  ppu.reset();
  cpu.reset();
  romLoaded = true;
  document.getElementById("rom-drop")?.classList.remove("open");
}

async function initBoot() {
  if (typeof PRG_ROM !== "undefined" && PRG_ROM) {
    bootRom(PRG_ROM, CHR_ROM, true);
    return;
  }
  const cached = await loadCachedRom();
  if (cached && cached.length >= 16 + 32768) {
    const prgSize = cached[4] * 16384;
    const chrSize = cached[5] * 8192;
    const prg = cached.slice(16, 16 + prgSize);
    const chr = chrSize > 0 ? cached.slice(16 + prgSize, 16 + prgSize + chrSize) : new Uint8Array(8192);
    bootRom(prg, chr, false);
    showToast("CACHED ROM LOADED");
  } else {
    document.getElementById("rom-drop")?.classList.add("open");
  }
}

// Player Name Gate
const nameModal = document.getElementById("name-modal");
const nameInput = document.getElementById("name-input");
function applyPlayerName(n) {
  playerName = (n || "KAGE").trim().slice(0, 12).toUpperCase() || "KAGE";
  setPlayerName(playerName);
  const el = document.getElementById("hud-name");
  if (el) el.textContent = playerName;
  renderScoreboard();
}

if (!playerName) {
  nameModal?.classList.add("open");
  nameInput?.focus();
} else {
  applyPlayerName(playerName);
}

document.getElementById("btn-name-ok")?.addEventListener("click", () => {
  applyPlayerName(nameInput?.value);
  nameModal?.classList.remove("open");
  apu.initAudio();
});
nameInput?.addEventListener("keydown", (e) => {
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
    b.textContent = listeningBtn === btn ? "PRESS..." : input.getKeyForButton(btn);
    b.addEventListener("click", () => {
      listeningBtn = btn;
      renderKeyList();
    });
    row.append(span, b);
    listEl.appendChild(row);
  }
}

window.addEventListener("keydown", (e) => {
  if (listeningBtn !== null) {
    e.preventDefault();
    e.stopImmediatePropagation();
    input.bindKey(listeningBtn, e.key);
    saveKeybindings(input.keyMap, input.layout);
    listeningBtn = null;
    renderKeyList();
    showToast("KEY BOUND");
  }
}, true);

document.getElementById("btn-layout")?.addEventListener("click", () => {
  const next = input.layout === "AZERTY" ? "QWERTY" : "AZERTY";
  input.setLayout(next);
  saveKeybindings(input.keyMap, input.layout);
  renderKeyList();
  showToast(`LAYOUT: ${next}`);
});
renderKeyList();

// Cheats UI
function bindCheat(id, prop, label) {
  const el = document.getElementById(id);
  el?.addEventListener("click", () => {
    cheats[prop] = !cheats[prop];
    el.classList.toggle("active", cheats[prop]);
    el.lastElementChild.textContent = cheats[prop] ? "ON" : "OFF";
    showToast(`${label}: ${cheats[prop] ? "ON" : "OFF"}`);
  });
}
bindCheat("cheat-lives", "infiniteLives", "INF LIVES");
bindCheat("cheat-power", "powerScroll", "POWER SCROLL");
bindCheat("cheat-speed", "speedBoost", "SPEED BOOST");

// ROM Drop / File Picker
async function handleRomFile(file) {
  if (!file) return;
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.length < 16 + 32768 || buf[0] !== 0x4E || buf[1] !== 0x45 || buf[2] !== 0x53 || buf[3] !== 0x1A) {
    showToast("INVALID .NES ROM");
    return;
  }
  await cacheRom(buf);
  const prgSize = buf[4] * 16384;
  const chrSize = buf[5] * 8192;
  const prg = buf.slice(16, 16 + prgSize);
  const chr = chrSize > 0 ? buf.slice(16 + prgSize, 16 + prgSize + chrSize) : new Uint8Array(8192);
  bootRom(prg, chr, false);
  apu.initAudio();
  showToast("ROM CACHED & LOADED");
}

const dropEl = document.getElementById("rom-drop");
const fileEl = document.getElementById("rom-file");
if (fileEl) fileEl.addEventListener("change", (e) => handleRomFile(e.target.files?.[0]));
if (dropEl) {
  dropEl.addEventListener("dragover", (e) => { e.preventDefault(); dropEl.classList.add("drag"); });
  dropEl.addEventListener("dragleave", () => dropEl.classList.remove("drag"));
  dropEl.addEventListener("drop", (e) => {
    e.preventDefault();
    dropEl.classList.remove("drag");
    handleRomFile(e.dataTransfer?.files?.[0]);
  });
}

document.getElementById("btn-clear-cache")?.addEventListener("click", async () => {
  await clearCachedRom();
  if (typeof PRG_ROM === "undefined" || !PRG_ROM) {
    romLoaded = false;
    document.getElementById("rom-drop")?.classList.add("open");
  }
  showToast("ROM EJECTED");
});

function resetGame() {
  if (!romLoaded) return;
  ppu.reset();
  cpu.reset();
  showToast("RESET");
}

function saveState() {
  if (!romLoaded) return;
  saveSlot = {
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
  Object.assign(cpu, saveSlot.cpu);
  cpu.ram.set(saveSlot.ram);
  Object.assign(ppu, saveSlot.ppu);
  ppu.vram.set(saveSlot.vram);
  ppu.palette.set(saveSlot.palette);
  ppu.oam.set(saveSlot.oam);
  showToast("STATE LOADED");
}

function fitScale() {
  const maxW = Math.min(512, window.innerWidth - 48);
  const maxH = window.innerHeight - 160;
  const scale = Math.max(1, Math.min(2, Math.floor(Math.min(maxW / 256, maxH / 240))));
  canvas.style.width = `${256 * scale}px`;
  canvas.style.height = `${240 * scale}px`;
}
window.addEventListener("resize", fitScale);
fitScale();

initBoot();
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
  }

  frames++;
  if (now - lastFpsTime >= 1000) {
    if (fpsEl) fpsEl.textContent = `${frames} FPS`;
    const hud = cheats.readHud(cpu, ppu);
    document.getElementById("hud-score").textContent = hud.score;
    document.getElementById("hud-lives").textContent = hud.lives;
    document.getElementById("hud-stage").textContent = hud.stage;
    if (hud.score > lastRecordedScore && playerName) {
      lastRecordedScore = hud.score;
      renderScoreboard(recordScore(playerName, hud.score, hud.stage));
    }
    frames = 0;
    lastFpsTime = now;
  }
}

requestAnimationFrame(loop);
