// 2C02 PPU Shim — Pre-decoded CHR-ROM Tile Atlas, Exact Sprite Priority, Loopy Scrolling
// Supports CNROM (Mapper 3) 16KB CHR-ROM (2x 8KB banks) and Horizontal Mirroring.

const NES_PALETTE = new Uint32Array([
  0xFF545454, 0xFF741E00, 0xFF901008, 0xFF880030, 0xFF640044, 0xFF30005C, 0xFF000454, 0xFF00183C,
  0xFF002A20, 0xFF003A08, 0xFF004000, 0xFF003C00, 0xFF3C3200, 0xFF000000, 0xFF000000, 0xFF000000,
  0xFF989698, 0xFFC44C08, 0xFFEC3230, 0xFFE41E5C, 0xFFB01488, 0xFF6414A0, 0xFF202298, 0xFF003C78,
  0xFF005A54, 0xFF007228, 0xFF007C08, 0xFF287600, 0xFF786600, 0xFF000000, 0xFF000000, 0xFF000000,
  0xFFECEEEC, 0xFFEC9A4C, 0xFFEC7C78, 0xFFEC62B0, 0xFFEC54E4, 0xFFB458EC, 0xFF646AEC, 0xFF2088D4,
  0xFF00AAA0, 0xFF00C474, 0xFF20D04C, 0xFF6CCC38, 0xFFCCB438, 0xFF3C3C3C, 0xFF000000, 0xFF000000,
  0xFFECEEEC, 0xFFECCCA8, 0xFFECBCBC, 0xFFECB2D4, 0xFFECAEE4, 0xFFD4AEE4, 0xFFB4B8EC, 0xFF98C4E4,
  0xFF80D4DC, 0xFF80E0B8, 0xFF98E4A8, 0xFFB4E498, 0xFFE4D898, 0xFFA0A0A0, 0xFF000000, 0xFF000000,
]);

export class PPU {
  constructor(chrRom) {
    this.chr = chrRom; // 16384 bytes (2 x 8KB banks)
    this.chrBank = 0;

    // Pre-decode 16KB CHR-ROM into fast tile atlas: 2 banks * 512 tiles * 64 pixels
    this.tileAtlas = new Uint8Array(2 * 512 * 64);
    this.decodeChrAtlas();

    this.vram = new Uint8Array(2048); // 2KB nametable RAM
    this.palette = new Uint8Array(32);
    this.oam = new Uint8Array(256);

    this.frameBuffer = new Uint32Array(256 * 240);
    this.bgOpaque = new Uint8Array(256);
    this.sprDrawn = new Uint8Array(256);

    // Registers
    this.ctrl = 0;
    this.mask = 0;
    this.status = 0;
    this.oamAddr = 0;

    // Loopy internal registers
    this.v = 0;
    this.t = 0;
    this.x = 0;
    this.w = 0;
    this.readBuffer = 0;

    // Timing
    this.scanline = 0;
    this.cycle = 0;
    this.nmiPending = false;
    this.frameComplete = false;
  }

  decodeChrAtlas() {
    for (let bank = 0; bank < 2; bank++) {
      const bankBase = bank * 8192;
      const atlasBankBase = bank * 512 * 64;
      for (let tile = 0; tile < 512; tile++) {
        const tAddr = bankBase + (tile << 4);
        const dstBase = atlasBankBase + (tile << 6);
        for (let row = 0; row < 8; row++) {
          const lo = this.chr[tAddr + row];
          const hi = this.chr[tAddr + row + 8];
          const rowDst = dstBase + (row << 3);
          for (let col = 0; col < 8; col++) {
            const bit = 7 - col;
            this.tileAtlas[rowDst + col] = (((hi >> bit) & 1) << 1) | ((lo >> bit) & 1);
          }
        }
      }
    }
  }

  reset() {
    this.vram.fill(0);
    this.palette.fill(0);
    this.oam.fill(0);
    this.frameBuffer.fill(0xFF000000);
    this.chrBank = 0;
    this.ctrl = 0;
    this.mask = 0;
    this.status = 0;
    this.oamAddr = 0;
    this.v = 0;
    this.t = 0;
    this.x = 0;
    this.w = 0;
    this.readBuffer = 0;
    this.scanline = 0;
    this.cycle = 0;
    this.nmiPending = false;
    this.frameComplete = false;
  }

  setChrBank(bank) {
    this.chrBank = bank & 1;
  }

  mirrorNametableAddr(addr) {
    const a = (addr - 0x2000) & 0x0FFF;
    // Horizontal mirroring: $2000/$2400 -> 0..1023, $2800/$2C00 -> 1024..2047
    return (a >= 0x0800 ? 1024 : 0) + (a & 0x03FF);
  }

  mirrorPaletteAddr(addr) {
    let a = addr & 0x1F;
    if ((a & 0x13) === 0x10) a -= 0x10;
    return a;
  }

  readChr(addr) {
    return this.chr[(this.chrBank * 8192) + (addr & 0x1FFF)];
  }

  readRegister(addr) {
    switch (addr & 7) {
      case 2: {
        const res = this.status;
        this.status &= ~0x80;
        this.w = 0;
        return res;
      }
      case 4:
        return this.oam[this.oamAddr];
      case 7: {
        let data = this.readBuffer;
        const v = this.v & 0x3FFF;
        if (v < 0x2000) {
          this.readBuffer = this.readChr(v);
        } else if (v < 0x3F00) {
          this.readBuffer = this.vram[this.mirrorNametableAddr(v)];
        } else {
          data = this.palette[this.mirrorPaletteAddr(v)];
          this.readBuffer = this.vram[this.mirrorNametableAddr(v)];
        }
        this.v = (this.v + ((this.ctrl & 0x04) ? 32 : 1)) & 0x7FFF;
        return data;
      }
      default:
        return 0;
    }
  }

  writeRegister(addr, val) {
    val &= 0xFF;
    switch (addr & 7) {
      case 0: {
        const prevNmi = (this.ctrl & 0x80) !== 0;
        this.ctrl = val;
        this.t = (this.t & 0xF3FF) | ((val & 0x03) << 10);
        if (!prevNmi && (val & 0x80) && (this.status & 0x80)) {
          this.nmiPending = true;
        }
        break;
      }
      case 1:
        this.mask = val;
        break;
      case 3:
        this.oamAddr = val;
        break;
      case 4:
        this.oam[this.oamAddr] = val;
        this.oamAddr = (this.oamAddr + 1) & 0xFF;
        break;
      case 5:
        if (this.w === 0) {
          this.t = (this.t & 0xFFE0) | (val >> 3);
          this.x = val & 0x07;
          this.w = 1;
        } else {
          this.t = (this.t & 0x8FFF) | ((val & 0x07) << 12);
          this.t = (this.t & 0xFC1F) | ((val & 0xF8) << 2);
          this.w = 0;
        }
        break;
      case 6:
        if (this.w === 0) {
          this.t = (this.t & 0x00FF) | ((val & 0x3F) << 8);
          this.w = 1;
        } else {
          this.t = (this.t & 0xFF00) | val;
          this.v = this.t;
          this.w = 0;
        }
        break;
      case 7: {
        const v = this.v & 0x3FFF;
        if (v >= 0x2000 && v < 0x3F00) {
          this.vram[this.mirrorNametableAddr(v)] = val;
        } else if (v >= 0x3F00) {
          this.palette[this.mirrorPaletteAddr(v)] = val & 0x3F;
        }
        this.v = (this.v + ((this.ctrl & 0x04) ? 32 : 1)) & 0x7FFF;
        break;
      }
    }
  }

  oamDma(cpuRead, page) {
    const base = (page & 0xFF) << 8;
    for (let i = 0; i < 256; i++) {
      this.oam[(this.oamAddr + i) & 0xFF] = cpuRead(base + i);
    }
  }

  renderScanline(y) {
    if (y < 0 || y >= 240) return;
    const bgEnabled = (this.mask & 0x08) !== 0;
    const sprEnabled = (this.mask & 0x10) !== 0;
    const universalBg = NES_PALETTE[this.palette[0] & 0x3F];
    const rowOffset = y * 256;
    const atlasBankBase = this.chrBank * 512 * 64;

    this.bgOpaque.fill(0);

    if (!bgEnabled) {
      this.frameBuffer.fill(universalBg, rowOffset, rowOffset + 256);
    } else {
      const bgTileBase = (this.ctrl & 0x10) ? 256 : 0;
      const fineY = (this.v >> 12) & 7;
      const coarseY = (this.v >> 5) & 31;
      const ntY = (this.v >> 11) & 1;

      let coarseX = this.v & 31;
      let ntX = (this.v >> 10) & 1;
      let fineX = this.x;

      for (let px = 0; px < 256; px++) {
        if (px < 8 && !(this.mask & 0x02)) {
          this.frameBuffer[rowOffset + px] = universalBg;
        } else {
          const ntBase = 0x2000 | (ntY << 11) | (ntX << 10);
          const tileIdx = this.vram[this.mirrorNametableAddr(ntBase + (coarseY << 5) + coarseX)];
          const attrAddr = ntBase + 0x03C0 + ((coarseY >> 2) << 3) + (coarseX >> 2);
          const attrByte = this.vram[this.mirrorNametableAddr(attrAddr)];
          const attrShift = ((coarseY & 2) << 1) | (coarseX & 2);
          const palIdx = (attrByte >> attrShift) & 3;

          const colorIdx = this.tileAtlas[atlasBankBase + ((bgTileBase + tileIdx) << 6) + (fineY << 3) + fineX];
          if (colorIdx === 0) {
            this.frameBuffer[rowOffset + px] = universalBg;
          } else {
            this.bgOpaque[px] = 1;
            const c = this.palette[(palIdx << 2) | colorIdx] & 0x3F;
            this.frameBuffer[rowOffset + px] = NES_PALETTE[c];
          }
        }

        fineX++;
        if (fineX === 8) {
          fineX = 0;
          coarseX++;
          if (coarseX === 32) {
            coarseX = 0;
            ntX ^= 1;
          }
        }
      }
    }

    if (sprEnabled) {
      this.sprDrawn.fill(0);
      const sprHeight = (this.ctrl & 0x20) ? 16 : 8;
      const sprTileBase = (this.ctrl & 0x08) ? 256 : 0;
      let count = 0;

      for (let i = 0; i < 64; i++) {
        const sy = this.oam[i * 4] + 1;
        if (y < sy || y >= sy + sprHeight) continue;
        if (count >= 8) {
          this.status |= 0x20;
          break;
        }
        count++;

        const tile = this.oam[i * 4 + 1];
        const attr = this.oam[i * 4 + 2];
        const sx = this.oam[i * 4 + 3];
        const flipH = (attr & 0x40) !== 0;
        const flipV = (attr & 0x80) !== 0;
        const behindBg = (attr & 0x20) !== 0;
        const palIdx = attr & 0x03;

        let row = y - sy;
        if (flipV) row = sprHeight - 1 - row;

        let fullTile;
        if (sprHeight === 16) {
          const bankBase = (tile & 1) ? 256 : 0;
          fullTile = bankBase + (tile & 0xFE) + (row >= 8 ? 1 : 0);
          row &= 7;
        } else {
          fullTile = sprTileBase + tile;
        }

        const tileRowBase = atlasBankBase + (fullTile << 6) + (row << 3);

        for (let col = 0; col < 8; col++) {
          const px = sx + col;
          if (px < 0 || px >= 256) continue;
          if (px < 8 && !(this.mask & 0x04)) continue;

          const colorIdx = this.tileAtlas[tileRowBase + (flipH ? (7 - col) : col)];
          if (colorIdx === 0) continue;

          if (i === 0 && bgEnabled && this.bgOpaque[px] && px < 255) {
            this.status |= 0x40;
          }

          if (this.sprDrawn[px]) continue;
          this.sprDrawn[px] = 1;

          if (!behindBg || !this.bgOpaque[px]) {
            const c = this.palette[0x10 | (palIdx << 2) | colorIdx] & 0x3F;
            this.frameBuffer[rowOffset + px] = NES_PALETTE[c];
          }
        }
      }
    }
  }

  step(cpuCycles) {
    let dots = cpuCycles * 3;
    while (dots-- > 0) {
      if (this.scanline < 240 && this.cycle === 256) {
        this.renderScanline(this.scanline);
        if ((this.mask & 0x18) !== 0) {
          if ((this.v & 0x7000) !== 0x7000) {
            this.v += 0x1000;
          } else {
            this.v &= ~0x7000;
            let y = (this.v & 0x03E0) >> 5;
            if (y === 29) { y = 0; this.v ^= 0x0800; }
            else if (y === 31) { y = 0; }
            else { y++; }
            this.v = (this.v & ~0x03E0) | (y << 5);
          }
        }
      } else if (this.scanline < 240 && this.cycle === 257) {
        if ((this.mask & 0x18) !== 0) {
          this.v = (this.v & ~0x041F) | (this.t & 0x041F);
        }
      } else if (this.scanline === 241 && this.cycle === 1) {
        this.status |= 0x80;
        if (this.ctrl & 0x80) this.nmiPending = true;
      } else if (this.scanline === 261 && this.cycle === 1) {
        this.status &= ~0xE0;
        this.frameComplete = true;
      } else if (this.scanline === 261 && this.cycle >= 280 && this.cycle <= 304) {
        if ((this.mask & 0x18) !== 0) {
          this.v = (this.v & ~0x7BE0) | (this.t & 0x7BE0);
        }
      }

      this.cycle++;
      if (this.cycle >= 341) {
        this.cycle = 0;
        this.scanline++;
        if (this.scanline >= 262) {
          this.scanline = 0;
        }
      }
    }
  }
}
