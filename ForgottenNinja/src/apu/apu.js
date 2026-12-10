// 2A03 APU Synthesizer ($4000-$4017)
// Authentic 240Hz Frame Counter (Envelopes, Length Counters, Sweep Units, Linear Counter)
// AudioWorkletNode (inline Blob) with automatic ScriptProcessorNode fallback.

const DUTY_TABLE = [
  [0, 1, 0, 0, 0, 0, 0, 0],
  [0, 1, 1, 0, 0, 0, 0, 0],
  [0, 1, 1, 1, 1, 0, 0, 0],
  [1, 0, 0, 1, 1, 1, 1, 1],
];

const TRIANGLE_SEQ = [
  15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0,
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
];

const NOISE_PERIOD = [
  4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068,
];

const LENGTH_TABLE = [
  10, 254, 20, 2, 40, 4, 80, 6, 160, 8, 60, 10, 14, 12, 26, 14,
  12, 16, 24, 18, 48, 20, 96, 22, 192, 24, 72, 26, 16, 28, 32, 30,
];

function createPulse(isPulse1) {
  return {
    isPulse1,
    enabled: false,
    duty: 0,
    halt: false,
    constVol: false,
    vol: 0,
    envStart: false,
    envDiv: 0,
    envDecay: 0,
    sweepEn: false,
    sweepPeriod: 0,
    sweepNeg: false,
    sweepShift: 0,
    sweepReload: false,
    sweepDiv: 0,
    timer: 0,
    period: 0,
    phase: 0,
    len: 0,
  };
}

export class APU {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.gainNode = null;
    this.muted = false;
    this.volume = 0.45;

    this.pulse1 = createPulse(true);
    this.pulse2 = createPulse(false);
    this.tri = {
      enabled: false, control: false, linearLoad: 0, linear: 0, linearReload: false,
      timer: 0, period: 0, phase: 0, len: 0,
    };
    this.noise = {
      enabled: false, halt: false, constVol: false, vol: 0,
      envStart: false, envDiv: 0, envDecay: 0,
      mode: false, period: 4, timer: 0, shift: 1, len: 0,
    };
    this.dmc = { enabled: false, level: 0 };

    this.sampleRate = 44100;
    this.cpuFreq = 1789773;
    this.cyclesPerSample = this.cpuFreq / this.sampleRate;
    this.cycleAcc = 0;

    // 240 Hz Frame Counter
    this.frameCycleAcc = 0;
    this.frameStep = 0;
    this.frameMode5 = false;

    // Ring buffer + DC blocker
    this.buffer = new Float32Array(8192);
    this.writePos = 0;
    this.readPos = 0;
    this.workletPort = null;
    this.workletBatch = new Float32Array(256);
    this.workletIdx = 0;
    this.hpPrevIn = 0;
    this.hpPrevOut = 0;
  }

  async initAudio() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.sampleRate = this.ctx.sampleRate;
    this.cyclesPerSample = this.cpuFreq / this.sampleRate;

    this.gainNode = this.ctx.createGain();
    this.gainNode.gain.value = this.muted ? 0 : this.volume;

    // Warm NES low-pass filter
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 14000;
    lp.connect(this.gainNode);
    this.gainNode.connect(this.ctx.destination);

    // Prefer AudioWorkletNode via inline Blob URL; fallback to ScriptProcessorNode
    if (this.ctx.audioWorklet && typeof Blob !== "undefined") {
      try {
        const procCode = `
          class NesAudioProc extends AudioWorkletProcessor {
            constructor() {
              super();
              this.buf = new Float32Array(16384);
              this.r = 0; this.w = 0;
              this.port.onmessage = (e) => {
                const d = e.data;
                for (let i = 0; i < d.length; i++) {
                  const next = (this.w + 1) & 16383;
                  if (next !== this.r) { this.buf[this.w] = d[i]; this.w = next; }
                }
              };
            }
            process(_, outputs) {
              const out = outputs[0][0];
              for (let i = 0; i < out.length; i++) {
                if (this.r !== this.w) { out[i] = this.buf[this.r]; this.r = (this.r + 1) & 16383; }
                else { out[i] = 0; }
              }
              return true;
            }
          }
          registerProcessor("nes-apu", NesAudioProc);
        `;
        const url = URL.createObjectURL(new Blob([procCode], { type: "application/javascript" }));
        await this.ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        this.node = new AudioWorkletNode(this.ctx, "nes-apu");
        this.workletPort = this.node.port;
        this.node.connect(lp);
        return;
      } catch {
        // Fallback below
      }
    }

    this.node = this.ctx.createScriptProcessor(1024, 0, 1);
    this.node.onaudioprocess = (e) => {
      const out = e.outputBuffer.getChannelData(0);
      for (let i = 0; i < out.length; i++) {
        if (this.readPos !== this.writePos) {
          out[i] = this.buffer[this.readPos];
          this.readPos = (this.readPos + 1) & 8191;
        } else {
          out[i] = 0;
        }
      }
    };
    this.node.connect(lp);
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.gainNode) this.gainNode.gain.value = this.muted ? 0 : this.volume;
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.gainNode) this.gainNode.gain.value = this.muted ? 0 : this.volume;
  }

  writeRegister(addr, val) {
    val &= 0xFF;
    switch (addr) {
      case 0x4000:
        this.pulse1.duty = (val >> 6) & 3;
        this.pulse1.halt = (val & 0x20) !== 0;
        this.pulse1.constVol = (val & 0x10) !== 0;
        this.pulse1.vol = val & 0x0F;
        break;
      case 0x4001:
        this.pulse1.sweepEn = (val & 0x80) !== 0;
        this.pulse1.sweepPeriod = (val >> 4) & 7;
        this.pulse1.sweepNeg = (val & 0x08) !== 0;
        this.pulse1.sweepShift = val & 7;
        this.pulse1.sweepReload = true;
        break;
      case 0x4002:
        this.pulse1.period = (this.pulse1.period & 0x0700) | val;
        break;
      case 0x4003:
        this.pulse1.period = (this.pulse1.period & 0x00FF) | ((val & 0x07) << 8);
        if (this.pulse1.enabled) this.pulse1.len = LENGTH_TABLE[(val >> 3) & 0x1F];
        this.pulse1.phase = 0;
        this.pulse1.envStart = true;
        break;

      case 0x4004:
        this.pulse2.duty = (val >> 6) & 3;
        this.pulse2.halt = (val & 0x20) !== 0;
        this.pulse2.constVol = (val & 0x10) !== 0;
        this.pulse2.vol = val & 0x0F;
        break;
      case 0x4005:
        this.pulse2.sweepEn = (val & 0x80) !== 0;
        this.pulse2.sweepPeriod = (val >> 4) & 7;
        this.pulse2.sweepNeg = (val & 0x08) !== 0;
        this.pulse2.sweepShift = val & 7;
        this.pulse2.sweepReload = true;
        break;
      case 0x4006:
        this.pulse2.period = (this.pulse2.period & 0x0700) | val;
        break;
      case 0x4007:
        this.pulse2.period = (this.pulse2.period & 0x00FF) | ((val & 0x07) << 8);
        if (this.pulse2.enabled) this.pulse2.len = LENGTH_TABLE[(val >> 3) & 0x1F];
        this.pulse2.phase = 0;
        this.pulse2.envStart = true;
        break;

      case 0x4008:
        this.tri.control = (val & 0x80) !== 0;
        this.tri.linearLoad = val & 0x7F;
        break;
      case 0x400A:
        this.tri.period = (this.tri.period & 0x0700) | val;
        break;
      case 0x400B:
        this.tri.period = (this.tri.period & 0x00FF) | ((val & 0x07) << 8);
        if (this.tri.enabled) this.tri.len = LENGTH_TABLE[(val >> 3) & 0x1F];
        this.tri.linearReload = true;
        break;

      case 0x400C:
        this.noise.halt = (val & 0x20) !== 0;
        this.noise.constVol = (val & 0x10) !== 0;
        this.noise.vol = val & 0x0F;
        break;
      case 0x400E:
        this.noise.mode = (val & 0x80) !== 0;
        this.noise.period = NOISE_PERIOD[val & 0x0F];
        break;
      case 0x400F:
        if (this.noise.enabled) this.noise.len = LENGTH_TABLE[(val >> 3) & 0x1F];
        this.noise.envStart = true;
        break;

      case 0x4011:
        this.dmc.level = val & 0x7F;
        break;

      case 0x4015:
        this.pulse1.enabled = (val & 0x01) !== 0;
        this.pulse2.enabled = (val & 0x02) !== 0;
        this.tri.enabled = (val & 0x04) !== 0;
        this.noise.enabled = (val & 0x08) !== 0;
        this.dmc.enabled = (val & 0x10) !== 0;
        if (!this.pulse1.enabled) this.pulse1.len = 0;
        if (!this.pulse2.enabled) this.pulse2.len = 0;
        if (!this.tri.enabled) this.tri.len = 0;
        if (!this.noise.enabled) this.noise.len = 0;
        break;

      case 0x4017:
        this.frameMode5 = (val & 0x80) !== 0;
        if (this.frameMode5) {
          this.clockQuarterFrame();
          this.clockHalfFrame();
        }
        break;
    }
  }

  readStatus() {
    let s = 0;
    if (this.pulse1.len > 0) s |= 0x01;
    if (this.pulse2.len > 0) s |= 0x02;
    if (this.tri.len > 0) s |= 0x04;
    if (this.noise.len > 0) s |= 0x08;
    return s;
  }

  clockEnvelope(ch) {
    if (ch.envStart) {
      ch.envStart = false;
      ch.envDecay = 15;
      ch.envDiv = ch.vol;
    } else if (ch.envDiv > 0) {
      ch.envDiv--;
    } else {
      ch.envDiv = ch.vol;
      if (ch.envDecay > 0) ch.envDecay--;
      else if (ch.halt) ch.envDecay = 15;
    }
  }

  clockSweep(ch) {
    const change = ch.period >> ch.sweepShift;
    const target = ch.sweepNeg
      ? ch.period - change - (ch.isPulse1 ? 1 : 0)
      : ch.period + change;
    const mute = ch.period < 8 || target > 0x7FF;

    if (ch.sweepDiv === 0 && ch.sweepEn && ch.sweepShift > 0 && !mute) {
      ch.period = Math.max(0, target);
    }
    if (ch.sweepDiv === 0 || ch.sweepReload) {
      ch.sweepDiv = ch.sweepPeriod;
      ch.sweepReload = false;
    } else {
      ch.sweepDiv--;
    }
  }

  clockQuarterFrame() {
    this.clockEnvelope(this.pulse1);
    this.clockEnvelope(this.pulse2);
    this.clockEnvelope(this.noise);
    if (this.tri.linearReload) this.tri.linear = this.tri.linearLoad;
    else if (this.tri.linear > 0) this.tri.linear--;
    if (!this.tri.control) this.tri.linearReload = false;
  }

  clockHalfFrame() {
    if (!this.pulse1.halt && this.pulse1.len > 0) this.pulse1.len--;
    if (!this.pulse2.halt && this.pulse2.len > 0) this.pulse2.len--;
    if (!this.tri.control && this.tri.len > 0) this.tri.len--;
    if (!this.noise.halt && this.noise.len > 0) this.noise.len--;
    this.clockSweep(this.pulse1);
    this.clockSweep(this.pulse2);
  }

  step(cpuCycles) {
    // 240 Hz frame counter (~7457 cycles per quarter-frame)
    this.frameCycleAcc += cpuCycles;
    while (this.frameCycleAcc >= 7457) {
      this.frameCycleAcc -= 7457;
      this.frameStep = (this.frameStep + 1) % (this.frameMode5 ? 5 : 4);
      if (this.frameStep !== 4) {
        this.clockQuarterFrame();
        if (this.frameStep === 1 || this.frameStep === 3) {
          this.clockHalfFrame();
        }
      }
    }

    this.cycleAcc += cpuCycles;
    while (this.cycleAcc >= this.cyclesPerSample) {
      this.cycleAcc -= this.cyclesPerSample;
      const raw = this.mixSample(this.cyclesPerSample);
      // High-pass DC blocker
      const out = raw - this.hpPrevIn + 0.995 * this.hpPrevOut;
      this.hpPrevIn = raw;
      this.hpPrevOut = out;

      if (this.workletPort) {
        this.workletBatch[this.workletIdx++] = out;
        if (this.workletIdx >= this.workletBatch.length) {
          this.workletPort.postMessage(this.workletBatch.slice());
          this.workletIdx = 0;
        }
      } else {
        const next = (this.writePos + 1) & 8191;
        if (next !== this.readPos) {
          this.buffer[this.writePos] = out;
          this.writePos = next;
        }
      }
    }
  }

  mixSample(dtCycles) {
    let p1 = 0, p2 = 0, t = 0, n = 0;

    if (this.pulse1.enabled && this.pulse1.len > 0 && this.pulse1.period >= 8 && this.pulse1.period <= 0x7FF) {
      this.pulse1.timer -= dtCycles * 0.5;
      if (this.pulse1.timer <= 0) {
        this.pulse1.timer += this.pulse1.period + 1;
        this.pulse1.phase = (this.pulse1.phase + 1) & 7;
      }
      if (DUTY_TABLE[this.pulse1.duty][this.pulse1.phase]) {
        p1 = this.pulse1.constVol ? this.pulse1.vol : this.pulse1.envDecay;
      }
    }

    if (this.pulse2.enabled && this.pulse2.len > 0 && this.pulse2.period >= 8 && this.pulse2.period <= 0x7FF) {
      this.pulse2.timer -= dtCycles * 0.5;
      if (this.pulse2.timer <= 0) {
        this.pulse2.timer += this.pulse2.period + 1;
        this.pulse2.phase = (this.pulse2.phase + 1) & 7;
      }
      if (DUTY_TABLE[this.pulse2.duty][this.pulse2.phase]) {
        p2 = this.pulse2.constVol ? this.pulse2.vol : this.pulse2.envDecay;
      }
    }

    if (this.tri.enabled && this.tri.len > 0 && this.tri.linear > 0 && this.tri.period >= 2) {
      this.tri.timer -= dtCycles;
      if (this.tri.timer <= 0) {
        this.tri.timer += this.tri.period + 1;
        this.tri.phase = (this.tri.phase + 1) & 31;
      }
      t = TRIANGLE_SEQ[this.tri.phase];
    }

    if (this.noise.enabled && this.noise.len > 0) {
      this.noise.timer -= dtCycles;
      if (this.noise.timer <= 0) {
        this.noise.timer += this.noise.period;
        const bit = this.noise.mode ? 6 : 1;
        const fb = (this.noise.shift & 1) ^ ((this.noise.shift >> bit) & 1);
        this.noise.shift = (this.noise.shift >> 1) | (fb << 14);
      }
      if ((this.noise.shift & 1) === 0) {
        n = this.noise.constVol ? this.noise.vol : this.noise.envDecay;
      }
    }

    const pulseOut = (p1 + p2) === 0 ? 0 : 95.88 / ((8128 / (p1 + p2)) + 100);
    const tndOut = (t === 0 && n === 0 && this.dmc.level === 0)
      ? 0
      : 159.79 / ((1 / (t / 8227 + n / 12241 + this.dmc.level / 22638)) + 100);
    return (pulseOut + tndOut) * 0.85;
  }
}
