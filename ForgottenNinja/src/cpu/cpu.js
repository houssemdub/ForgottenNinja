// 2A03 6502 CPU Core & Memory Bus for ForgottenNinja
// Flat static basic-block dispatcher with authentic 6502 stack, flags, NMI, and CNROM bus.

export const FLAG_C = 0x01;
export const FLAG_Z = 0x02;
export const FLAG_I = 0x04;
export const FLAG_D = 0x08;
export const FLAG_B = 0x10;
export const FLAG_U = 0x20;
export const FLAG_V = 0x40;
export const FLAG_N = 0x80;

export class CPU {
  constructor(prgRom, ppu, apu, input) {
    this.prg = prgRom;
    this.ppu = ppu;
    this.apu = apu;
    this.input = input;
    this.ram = new Uint8Array(2048);

    this.a = 0;
    this.x = 0;
    this.y = 0;
    this.sp = 0xFD;
    this.pc = 0x8000;
    this.p = 0x24;
    this.cycles = 0;

    this.blocks = new Array(32768);
    this.unresolvedJumps = new Set();
  }

  reset() {
    this.ram.fill(0);
    this.a = 0;
    this.x = 0;
    this.y = 0;
    this.sp = 0xFD;
    this.p = 0x24;
    this.pc = this.read16(0xFFFC);
    this.cycles = 0;
    this.unresolvedJumps.clear();
  }

  read(addr) {
    addr &= 0xFFFF;
    if (addr < 0x2000) return this.ram[addr & 0x07FF];
    if (addr < 0x4000) return this.ppu.readRegister(addr);
    if (addr === 0x4015) return this.apu.readStatus();
    if (addr === 0x4016) return this.input.readPort1();
    if (addr === 0x4017) return this.input.readPort2();
    if (addr >= 0x8000) return this.prg[addr - 0x8000];
    return 0;
  }

  write(addr, val) {
    addr &= 0xFFFF;
    val &= 0xFF;
    if (addr < 0x2000) {
      this.ram[addr & 0x07FF] = val;
    } else if (addr < 0x4000) {
      this.ppu.writeRegister(addr, val);
    } else if (addr === 0x4014) {
      this.ppu.oamDma((a) => this.read(a), val);
      this.tick(513 + (this.cycles & 1));
    } else if (addr === 0x4016) {
      this.input.writeStrobe(val);
    } else if (addr >= 0x4000 && addr <= 0x4017) {
      this.apu.writeRegister(addr, val);
    } else if (addr >= 0x8000) {
      // CNROM (Mapper 3): CHR bank switch
      this.ppu.setChrBank(val & 0x01);
    }
  }

  read16(addr) {
    return this.read(addr) | (this.read((addr + 1) & 0xFFFF) << 8);
  }

  read16ZP(addr) {
    return this.ram[addr & 0xFF] | (this.ram[(addr + 1) & 0xFF] << 8);
  }

  push(val) {
    this.ram[0x0100 | this.sp] = val & 0xFF;
    this.sp = (this.sp - 1) & 0xFF;
  }

  pop() {
    this.sp = (this.sp + 1) & 0xFF;
    return this.ram[0x0100 | this.sp];
  }

  push16(val) {
    this.push((val >> 8) & 0xFF);
    this.push(val & 0xFF);
  }

  pop16() {
    const lo = this.pop();
    const hi = this.pop();
    return lo | (hi << 8);
  }

  setZN(val) {
    val &= 0xFF;
    this.p = (this.p & ~(FLAG_Z | FLAG_N)) | (val === 0 ? FLAG_Z : 0) | (val & FLAG_N);
    return val;
  }

  adc(val) {
    const c = (this.p & FLAG_C) ? 1 : 0;
    const sum = this.a + val + c;
    const overflow = (~(this.a ^ val) & (this.a ^ sum) & 0x80) !== 0;
    this.p = (this.p & ~(FLAG_C | FLAG_V)) | (sum > 0xFF ? FLAG_C : 0) | (overflow ? FLAG_V : 0);
    this.a = this.setZN(sum);
  }

  sbc(val) {
    this.adc(val ^ 0xFF);
  }

  cmp(reg, val) {
    const diff = reg - val;
    this.p = (this.p & ~FLAG_C) | (reg >= val ? FLAG_C : 0);
    this.setZN(diff);
  }

  bit(val) {
    this.p = (this.p & ~(FLAG_Z | FLAG_V | FLAG_N))
      | ((this.a & val) === 0 ? FLAG_Z : 0)
      | (val & (FLAG_V | FLAG_N));
  }

  tick(c) {
    this.cycles += c;
    this.ppu.step(c);
    this.apu.step(c);
  }

  stepFrame() {
    this.ppu.frameComplete = false;
    let guard = 0;
    while (!this.ppu.frameComplete && guard++ < 500000) {
      if (this.ppu.nmiPending) {
        this.ppu.nmiPending = false;
        this.push16(this.pc);
        this.push((this.p & ~FLAG_B) | FLAG_U);
        this.p |= FLAG_I;
        this.pc = this.read16(0xFFFA);
        this.tick(7);
      }
      const blk = this.blocks[this.pc - 0x8000];
      if (blk) {
        blk(this);
      } else {
        this.unresolvedJumps.add(this.pc);
        break;
      }
    }
  }
}
