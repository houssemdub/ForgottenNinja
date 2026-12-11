# ForgottenNinja

[![Live Demo](https://img.shields.io/badge/Play_Online-GitHub_Pages-f43f5e?style=for-the-badge&logo=github)](https://houssemdub.github.io/ForgottenNinja/)
![Platform](https://img.shields.io/badge/Platform-NES_CNROM_(Mapper_3)-38bdf8?style=for-the-badge)
![Architecture](https://img.shields.io/badge/6502-Static_Recompiler-fbbf24?style=for-the-badge)
![ROMless](https://img.shields.io/badge/Build-100%25_ROMless-34d399?style=for-the-badge)
![Leaderboard](https://img.shields.io/badge/Leaderboard-Supabase_RLS-3ecf8e?style=for-the-badge&logo=supabase)

A **ROMless static 6502 recompiler & native HTML5 web port** for *The Legend of Kage* (NES CNROM / Mapper 3), featuring a hardware-accurate 2C02 PPU, 2A03 APU synthesizer, and AZERTY/QWERTY/Gamepad support.

**Live Site:** https://houssemdub.github.io/ForgottenNinja/

> **Note:** This repository contains **zero copyrighted ROM data**. Supply your own legally owned `.nes` ROM in the browser to play.

## Features

- **In-Browser 6502 Block Lifter:** Lifts 32 KB PRG-ROM into flat basic blocks at runtime in ~110 ms with authentic 6502 stack (`$0100-$01FF`), flags, and NMI preemption.
- **2C02 PPU:** Pre-decoded CHR-ROM tile atlas, Loopy scrolling (`$2000/$2005/$2006`), Sprite-0 hit, OAM DMA (`$4014`), 8x8 & 8x16 sprites.
- **2A03 APU:** Web Audio API (`AudioWorkletNode` with `ScriptProcessorNode` fallback), 240 Hz frame counter, envelopes, length counters, sweeps, and DC blocker.
- **Arcade Cabinet UI:** Integer pixel scaling (1x–3x), CRT scanline + vignette toggle, Quick Save (`F5`) / Quick Load (`F8`), Pause (`P`), mute/volume slider.

## Controls

| Action | AZERTY (Default) | QWERTY |
|---|---|---|
| Move / Jump / Crouch | `Z` `Q` `S` `D` or Arrow Keys | `W` `A` `S` `D` or Arrow Keys |
| Sword (B) | `J` / `C` | `J` / `Z` |
| Shuriken (A) | `K` / `X` / `Space` | `K` / `X` / `Space` |
| Start / Select | `Enter` / `Shift` | `Enter` / `Shift` |
| Pause / Save / Load | `P` / `F5` / `F8` | `P` / `F5` / `F8` |

Gamepad API (D-Pad / Analog Stick + A / B / Start) is also supported.

## Local Build (Optional Standalone)

```powershell
# 1. Recompile your local .nes ROM into ForgottenNinja/src/cpu/recompiled.js
python .\ForgottenNinja\tools\recompile.py ".\path\to\rom.nes"

# 2. Bundle standalone offline HTML (ForgottenNinja/dist/ForgottenNinja.html)
node .\ForgottenNinja\tools\build.mjs

# 3. Bundle ROMless GitHub Pages HTML (ForgottenNinja/docs/index.html)
node .\ForgottenNinja\tools\build_pages.mjs
```

See [DOCS.md](./DOCS.md) for architecture details.
