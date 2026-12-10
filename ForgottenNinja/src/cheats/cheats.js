// Reverse-Engineered Hardware & Game-Genie Cheats for ForgottenNinja (The Legend of Kage)
// Exact verified addresses from 6502 PRG-ROM disassembly:
// - $0013..$0015: Player 1 Live Score / 10 (24-bit little-endian integer; $0010..$0012 = Hi-Score / 10)
// - $002D: Active game flag (0 = Title/Attract, >=1 = Active Gameplay)
// - $002B: Reserve Player Lives (DEC $2B at $82E3, INC $2B on 1UP at $971D)
// - $0033: Current Stage Index (0 = Forest, 1 = Waterfront, 2 = Fortress, 3 = Castle)
// - $0041: Crystal Power Level (0 = Red, 1 = Green, 2 = Max Master Suit: +50% speed & 4x giant shurikens)
// - $0046/$0049/$00D9: Magic Scroll Meditation screen-wipe state ($9A6F)
// - $9B58: OnPlayerHit() subroutine (early RTS = true Game-Genie God Mode Invincibility)

const ON_PLAYER_HIT_OFFSET = 0x9B58 - 0x8000;

export class Cheats {
  constructor() {
    this.godMode = false;
    this.infiniteLives = false;
    this.maxSuit = false;
    this._hookedCpu = null;
  }

  attachCpu(cpu) {
    if (!cpu || this._hookedCpu === cpu) return;
    this._hookedCpu = cpu;
    const orig = cpu.blocks[ON_PLAYER_HIT_OFFSET];
    if (orig) {
      cpu.blocks[ON_PLAYER_HIT_OFFSET] = (c) => {
        if (this.godMode && c.ram[0x2D] > 0) {
          // Exact 6502 RTS: ignore enemy hit completely
          c.pc = (c.pop16() + 1) & 0xFFFF;
          c.tick(6);
          return;
        }
        orig(c);
      };
    }
  }

  setMaxSuit(enabled, cpu) {
    this.maxSuit = !!enabled;
    if (cpu && cpu.ram[0x2D] > 0) {
      cpu.ram[0x41] = this.maxSuit ? 2 : 0;
    }
  }

  castScrollBomb(cpu) {
    if (!cpu || cpu.ram[0x2D] === 0) return false;
    if (cpu.ram[0x51] === 0) {
      // Kage is on ground: trigger meditation & enemy screen-wipe immediately (~8.5s)
      cpu.ram[0x46] = 0x80;
      cpu.ram[0x49] = 0x02;
      cpu.ram[0xD9] = 0x02;
    } else {
      // Kage is mid-air: arm scroll ($80) so meditation + chant start on landing ($9A6F)
      cpu.ram[0x49] = 0x80;
    }
    return true;
  }

  apply(cpu) {
    if (!cpu) return;
    if (this._hookedCpu !== cpu) this.attachCpu(cpu);

    // Only apply RAM cheats during active gameplay ($002D > 0)
    if (cpu.ram[0x2D] === 0) return;

    if (this.infiniteLives && cpu.ram[0x2B] < 8) {
      cpu.ram[0x2B] = 8; // 8 reserve + 1 active = 9 lives
    }

    if (this.maxSuit && cpu.ram[0x41] < 2) {
      cpu.ram[0x41] = 2; // Max Master Suit (+50% speed & 4x giant piercing shurikens)
    }
  }

  readHud(cpu) {
    if (!cpu) return { score: 0, lives: 0, stage: 1 };
    const rawScore = cpu.ram[0x13] | (cpu.ram[0x14] << 8) | (cpu.ram[0x15] << 16);
    const score = rawScore * 10;
    const inGame = cpu.ram[0x2D] > 0;
    const lives = inGame ? (cpu.ram[0x2B] + 1) : 0;
    const stage = inGame ? ((cpu.ram[0x33] || 0) + 1) : 1;
    return { score, lives, stage };
  }
}
