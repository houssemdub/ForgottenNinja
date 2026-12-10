// RAM-Freeze Cheats & Live HUD Reader for ForgottenNinja

export class Cheats {
  constructor() {
    this.infiniteLives = false;
    this.powerScroll = false;
    this.speedBoost = false;
  }

  apply(cpu) {
    if (!cpu) return;
    if (this.infiniteLives && cpu.ram[0x36] < 3) {
      cpu.ram[0x36] = 3;
    }
    if (this.powerScroll) {
      // Keep crystal/scroll power-up active
      cpu.ram[0x39] |= 0x10;
    }
    if (this.speedBoost) {
      cpu.ram[0x27] = Math.max(cpu.ram[0x27], 2);
    }
  }

  readHud(cpu, ppu) {
    if (!cpu || !ppu) return { score: 0, lives: 0, stage: 1 };
    // Read P1 score from NT0 Row 3 (cols 2..10)
    let digits = "";
    for (let c = 2; c <= 10; c++) {
      const ch = ppu.vram[3 * 32 + c];
      if (ch >= 0x30 && ch <= 0x39) digits += String.fromCharCode(ch);
    }
    const score = digits.length ? parseInt(digits, 10) : 0;
    const lives = cpu.ram[0x36] || 0;
    const stage = (cpu.ram[0x2D] || 0) + 1;
    return { score, lives, stage };
  }
}
