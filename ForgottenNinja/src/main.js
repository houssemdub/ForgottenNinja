import { PRG_ROM, CHR_ROM } from "./rom_data.js";
import { PPU } from "./ppu/ppu.js";
import { APU } from "./apu/apu.js";
import { Input } from "./input/input.js";
import { CPU } from "./cpu/cpu.js";
import { registerSubroutines } from "./cpu/recompiled.js";
import { liftRom } from "./cpu/lifter.js";
import { applyRebrand } from "./rebrand/rebrand.js";

let ppu = null;
const apu = new APU();
const input = new Input();
let cpu = null;
let romLoaded = false;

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

if (typeof PRG_ROM !== "undefined" && PRG_ROM) {
  bootRom(PRG_ROM, CHR_ROM, true);
} else {
  document.getElementById("rom-drop")?.classList.add("open");
}

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d", { alpha: false });
const imgData = ctx.createImageData(256, 240);
const imgU32 = new Uint32Array(imgData.data.buffer);

let paused = false;
let frames = 0;
let lastFpsTime = performance.now();
let saveSlot = null;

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

function resetGame() {
  if (!romLoaded) return;
  ppu.reset();
  cpu.reset();
  showToast("RESET");
}

async function handleRomFile(file) {
  if (!file) return;
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.length < 16 + 32768 || buf[0] !== 0x4E || buf[1] !== 0x45 || buf[2] !== 0x53 || buf[3] !== 0x1A) {
    showToast("INVALID .NES ROM");
    return;
  }
  const prgSize = buf[4] * 16384;
  const chrSize = buf[5] * 8192;
  const prg = buf.slice(16, 16 + prgSize);
  const chr = chrSize > 0 ? buf.slice(16 + prgSize, 16 + prgSize + chrSize) : new Uint8Array(8192);
  bootRom(prg, chr, false);
  apu.initAudio();
  showToast("ROM LOADED");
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

function saveState() {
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
  if (!saveSlot) {
    showToast("NO SAVED STATE");
    return;
  }
  Object.assign(cpu, saveSlot.cpu);
  cpu.ram.set(saveSlot.ram);
  Object.assign(ppu, saveSlot.ppu);
  ppu.vram.set(saveSlot.vram);
  ppu.palette.set(saveSlot.palette);
  ppu.oam.set(saveSlot.oam);
  showToast("STATE LOADED");
}

// Crisp integer scaling
function fitScale() {
  const maxW = window.innerWidth - 64;
  const maxH = window.innerHeight - 170;
  const scale = Math.max(1, Math.min(3, Math.floor(Math.min(maxW / 256, maxH / 240))));
  canvas.style.width = `${256 * scale}px`;
  canvas.style.height = `${240 * scale}px`;
}
window.addEventListener("resize", fitScale);
fitScale();

resetGame();
input.attach();

// Unlock Web Audio on first user gesture
const unlockAudio = () => {
  apu.initAudio();
  window.removeEventListener("keydown", unlockAudio);
  window.removeEventListener("pointerdown", unlockAudio);
};
window.addEventListener("keydown", unlockAudio);
window.addEventListener("pointerdown", unlockAudio);

// Global hotkeys (Pause, Save/Load State)
window.addEventListener("keydown", (e) => {
  if (e.key === "F5") { e.preventDefault(); saveState(); }
  else if (e.key === "F8") { e.preventDefault(); loadState(); }
  else if (e.key.toLowerCase() === "p") {
    paused = !paused;
    const btn = document.getElementById("btn-pause");
    if (btn) btn.textContent = paused ? "Resume" : "Pause";
    showToast(paused ? "PAUSED" : "RESUMED");
  }
});

// UI Controls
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

document.getElementById("btn-layout")?.addEventListener("click", (e) => {
  const next = input.layout === "AZERTY" ? "QWERTY" : "AZERTY";
  input.setLayout(next);
  e.target.textContent = next === "AZERTY" ? "AZERTY: ZQSD" : "QWERTY: WASD";
  showToast(`LAYOUT: ${next}`);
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

const modal = document.getElementById("controls-modal");
document.getElementById("btn-controls")?.addEventListener("click", () => {
  modal.classList.toggle("open");
});
document.getElementById("btn-close-modal")?.addEventListener("click", () => {
  modal.classList.remove("open");
});

// 60.0988 Hz NTSC pacing
const FRAME_MS = 1000 / 60.0988;
let lastTime = performance.now();
let acc = 0;

function loop(now) {
  requestAnimationFrame(loop);
  if (paused || !romLoaded) {
    lastTime = now;
    return;
  }
  acc += Math.min(now - lastTime, FRAME_MS * 3);
  lastTime = now;

  let stepped = false;
  while (acc >= FRAME_MS) {
    acc -= FRAME_MS;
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
    frames = 0;
    lastFpsTime = now;
  }
}

requestAnimationFrame(loop);
