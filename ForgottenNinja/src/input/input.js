// Joypad Shift-Register Shim ($4016 / $4017)
// True AZERTY (Z/Q/S/D) + QWERTY (W/A/S/D) + Arrow keys via e.key, plus Gamepad API.

export const BUTTON = {
  A: 0,      // Shuriken
  B: 1,      // Sword
  SELECT: 2,
  START: 3,
  UP: 4,     // Jump
  DOWN: 5,   // Crouch
  LEFT: 6,
  RIGHT: 7,
};

export const PRESETS = {
  AZERTY: {
    z: BUTTON.UP,
    q: BUTTON.LEFT,
    s: BUTTON.DOWN,
    d: BUTTON.RIGHT,
    arrowup: BUTTON.UP,
    arrowdown: BUTTON.DOWN,
    arrowleft: BUTTON.LEFT,
    arrowright: BUTTON.RIGHT,
    j: BUTTON.B,
    c: BUTTON.B,
    k: BUTTON.A,
    x: BUTTON.A,
    " ": BUTTON.A,
    enter: BUTTON.START,
    shift: BUTTON.SELECT,
  },
  QWERTY: {
    w: BUTTON.UP,
    a: BUTTON.LEFT,
    s: BUTTON.DOWN,
    d: BUTTON.RIGHT,
    arrowup: BUTTON.UP,
    arrowdown: BUTTON.DOWN,
    arrowleft: BUTTON.LEFT,
    arrowright: BUTTON.RIGHT,
    j: BUTTON.B,
    z: BUTTON.B,
    k: BUTTON.A,
    x: BUTTON.A,
    " ": BUTTON.A,
    enter: BUTTON.START,
    shift: BUTTON.SELECT,
  },
};

export class Input {
  constructor() {
    this.state = 0;
    this.shift1 = 0;
    this.shift2 = 0;
    this.strobe = false;
    this.layout = "AZERTY";
    this.keyMap = { ...PRESETS.AZERTY };

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      const btn = this.keyMap[k];
      if (btn !== undefined) {
        e.preventDefault();
        this.state |= (1 << btn);
      }
    };
    this._onKeyUp = (e) => {
      const k = e.key.toLowerCase();
      const btn = this.keyMap[k];
      if (btn !== undefined) {
        e.preventDefault();
        this.state &= ~(1 << btn);
      }
    };
    this._onBlur = () => {
      this.state = 0;
    };
  }

  setLayout(name) {
    if (!PRESETS[name]) return;
    this.layout = name;
    this.keyMap = { ...PRESETS[name] };
    this.state = 0;
  }

  loadCustomMap(map, layout) {
    if (layout && PRESETS[layout]) this.layout = layout;
    if (map && typeof map === "object") this.keyMap = { ...map };
    this.state = 0;
  }

  bindKey(btn, rawKey) {
    const k = rawKey.toLowerCase();
    // Remove previous primary key for this button (keep arrow keys intact)
    for (const [key, val] of Object.entries(this.keyMap)) {
      if (val === btn && !key.startsWith("arrow")) {
        delete this.keyMap[key];
      }
    }
    this.keyMap[k] = btn;
    this.state = 0;
  }

  getKeyForButton(btn) {
    for (const [key, val] of Object.entries(this.keyMap)) {
      if (val === btn && !key.startsWith("arrow")) {
        return key === " " ? "SPACE" : key.toUpperCase();
      }
    }
    return "---";
  }

  attach() {
    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
    window.addEventListener("blur", this._onBlur);
  }

  detach() {
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);
    window.removeEventListener("blur", this._onBlur);
  }

  pollGamepad() {
    if (!navigator.getGamepads) return 0;
    const pads = navigator.getGamepads();
    let gpState = 0;
    for (const pad of pads) {
      if (!pad) continue;
      if (pad.buttons[0]?.pressed) gpState |= (1 << BUTTON.A);
      if (pad.buttons[2]?.pressed || pad.buttons[1]?.pressed) gpState |= (1 << BUTTON.B);
      if (pad.buttons[8]?.pressed) gpState |= (1 << BUTTON.SELECT);
      if (pad.buttons[9]?.pressed) gpState |= (1 << BUTTON.START);
      if (pad.buttons[12]?.pressed || pad.axes[1] < -0.5) gpState |= (1 << BUTTON.UP);
      if (pad.buttons[13]?.pressed || pad.axes[1] > 0.5) gpState |= (1 << BUTTON.DOWN);
      if (pad.buttons[14]?.pressed || pad.axes[0] < -0.5) gpState |= (1 << BUTTON.LEFT);
      if (pad.buttons[15]?.pressed || pad.axes[0] > 0.5) gpState |= (1 << BUTTON.RIGHT);
    }
    return gpState;
  }

  writeStrobe(val) {
    const newStrobe = (val & 1) !== 0;
    if (this.strobe && !newStrobe) {
      this.shift1 = this.state | this.pollGamepad();
      this.shift2 = 0;
    }
    this.strobe = newStrobe;
    if (this.strobe) {
      this.shift1 = this.state | this.pollGamepad();
      this.shift2 = 0;
    }
  }

  readPort1() {
    if (this.strobe) {
      return (this.state | this.pollGamepad()) & 1;
    }
    const bit = this.shift1 & 1;
    this.shift1 = (this.shift1 >> 1) | 0x80;
    return bit;
  }

  readPort2() {
    if (this.strobe) return 0;
    const bit = this.shift2 & 1;
    this.shift2 = (this.shift2 >> 1) | 0x80;
    return bit;
  }
}
