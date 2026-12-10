import { PRG_ROM, CHR_ROM } from "../src/rom_data.js";
import { PPU } from "../src/ppu/ppu.js";
import { APU } from "../src/apu/apu.js";
import { Input, BUTTON } from "../src/input/input.js";
import { CPU } from "../src/cpu/cpu.js";
import { registerSubroutines } from "../src/cpu/recompiled.js";
import { applyRebrand } from "../src/rebrand/rebrand.js";

applyRebrand(PRG_ROM);

const ppu = new PPU(CHR_ROM);
const apu = new APU();
const input = new Input();
const cpu = new CPU(PRG_ROM, ppu, apu, input);
registerSubroutines(cpu);

ppu.reset();
cpu.reset();

let audioNonZero = 0;
let startOamHash = 0;
let movedOamHash = 0;

function hashBytes(arr) {
  let h = 2166136261;
  for (let i = 0; i < arr.length; i++) {
    h ^= arr[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

for (let f = 1; f <= 900; f++) {
  if (f >= 180 && f <= 186) input.state = (1 << BUTTON.START);
  else if (f >= 320 && f <= 460) input.state = (1 << BUTTON.RIGHT) | (1 << BUTTON.A);
  else if (f >= 461 && f <= 520) input.state = (1 << BUTTON.UP) | (1 << BUTTON.RIGHT);
  else if (f >= 521 && f <= 600) input.state = (1 << BUTTON.B);
  else if (f >= 601 && f <= 750) input.state = (1 << BUTTON.LEFT) | (1 << BUTTON.A);
  else input.state = 0;

  cpu.stepFrame();

  if (f === 300) startOamHash = hashBytes(ppu.oam);
  if (f === 500) movedOamHash = hashBytes(ppu.oam);

  // Sample audio activity
  if (apu.buffer[(apu.writePos - 1) & 8191] !== 0) audioNonZero++;
}

const uniqueColors = new Set(ppu.frameBuffer).size;
const cyclesPerFrame = cpu.cycles / 900;

console.log(`900 frames completed.`);
console.log(`CPU cycles: ${cpu.cycles} (${cyclesPerFrame.toFixed(2)} cycles/frame)`);
console.log(`Unresolved jumps: ${cpu.unresolvedJumps.size}`);
console.log(`Unique colors in frame 900: ${uniqueColors}`);
console.log(`OAM changed on gameplay input: ${startOamHash !== movedOamHash}`);
console.log(`Frames with active APU audio: ${audioNonZero} / 900`);

if (cpu.unresolvedJumps.size > 0) {
  console.error("Unresolved jump targets:", [...cpu.unresolvedJumps].map((a) => `0x${a.toString(16)}`));
  process.exit(1);
}
if (uniqueColors < 4 || startOamHash === movedOamHash) {
  console.error("Gameplay verification failed: screen or sprites static.");
  process.exit(1);
}
