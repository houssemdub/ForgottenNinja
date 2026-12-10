// ForgottenNinja Rebranding Layer
// Cleanly patches title-screen PPU string tables in PRG-ROM without altering
// any game physics, stage layouts, enemy AI, power-ups, or gameplay mechanics.

function encodeNesAscii(str, length) {
  const out = new Uint8Array(length);
  const padded = str.padEnd(length, " ").slice(0, length);
  for (let i = 0; i < length; i++) {
    const ch = padded.charCodeAt(i);
    out[i] = ch === 32 ? 0x00 : ch;
  }
  return out;
}

export function applyRebrand(prgRom) {
  // $8534 (18 bytes): "© TAITO CORP. 1986" -> "  FORGOTTEN NINJA "
  prgRom.set(encodeNesAscii("  FORGOTTEN NINJA ", 18), 0x8534 - 0x8000);

  // $8560 (12 bytes): "LICENSED  BY" -> "STATIC  PORT"
  prgRom.set(encodeNesAscii("STATIC  PORT", 12), 0x8560 - 0x8000);

  // $856F (24 bytes): "NINTENDO OF AMERICA INC." -> "  NATIVE HTML5 EDITION  "
  prgRom.set(encodeNesAscii("  NATIVE HTML5 EDITION  ", 24), 0x856F - 0x8000);
}
