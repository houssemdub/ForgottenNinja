# ForgottenNinja — Technical Documentation

## Architecture

ForgottenNinja separates hardware emulation shims from lifted 6502 game logic:

```
ForgottenNinja/
├── index.html              # Arcade cabinet UI shell & ROM-drop overlay
├── src/
│   ├── main.js             # 60.0988 Hz NTSC loop, state save/load, UI wiring
│   ├── cpu/
│   │   ├── cpu.js          # 6502 core, 2 KB RAM, CNROM ($8000-$FFFF) bus
│   │   └── lifter.js       # In-browser 6502 basic-block lifter (ROMless mode)
│   ├── ppu/
│   │   └── ppu.js          # 2C02 scanline renderer & pre-decoded CHR atlas
│   ├── apu/
│   │   └── apu.js          # 2A03 5-channel synthesizer & 240 Hz frame counter
│   ├── input/
│   │   └── input.js        # $4016/$4017 shift register (AZERTY/QWERTY/Gamepad)
│   └── rebrand/
│       └── rebrand.js      # Title-screen string patcher
└── tools/
    ├── disasm.py           # Recursive-descent 6502 disassembler
    ├── recompile.py        # Offline static basic-block recompiler
    ├── build.mjs           # Standalone offline HTML bundler (local)
    ├── build_pages.mjs     # ROMless GitHub Pages bundler
    └── verify_headless.mjs # Headless 900-frame verification gate
```

## CPU & Recompilation

- **Static Lifting:** `disasm.py` / `recompile.py` (offline) and `lifter.js` (in-browser) trace from `RESET ($FFFC)`, `NMI ($FFFA)`, and `IRQ ($FFFE)`, splitting code at branches, `JSR`, `JMP`, `RTS`, and `RTI` into flat basic blocks.
- **Stack & NMI:** All `JSR`/`RTS` and `NMI`/`RTI` transitions use the real 6502 stack (`$0100-$01FF`), avoiding JS call-stack leaks.
- **Mapper 3 (CNROM):** Writes to `$8000-$FFFF` switch the active 8 KB CHR-ROM bank (`ppu.setChrBank(val & 1)`).

## PPU (2C02)

- Pre-decodes 16 KB CHR-ROM (2x 8 KB banks) into a flat `Uint8Array` tile atlas at startup.
- Implements Loopy `v`/`t`/`x`/`w` scroll latching, Horizontal mirroring, Sprite-0 hit (`$2002` bit 6), 8x8/8x16 sprites, and OAM priority (`sprDrawn`).

## APU (2A03)

- Synthesizes Pulse 1, Pulse 2, Triangle, Noise, and DMC channels with a 240 Hz frame counter (quarter-frame envelopes & linear counter, half-frame length counters & sweeps).
- Uses an inline-Blob `AudioWorkletNode` with automatic `ScriptProcessorNode` fallback, a 14 kHz low-pass filter, and a high-pass DC blocker.
