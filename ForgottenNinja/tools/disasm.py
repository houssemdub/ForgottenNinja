import json
import os
import struct
import sys

# 6502 Opcode table: opcode -> (mnemonic, mode, bytes, cycles)
OPCODES = {
    0x00: ("BRK", "IMP", 1, 7), 0x01: ("ORA", "IZX", 2, 6), 0x05: ("ORA", "ZP0", 2, 3), 0x06: ("ASL", "ZP0", 2, 5),
    0x08: ("PHP", "IMP", 1, 3), 0x09: ("ORA", "IMM", 2, 2), 0x0A: ("ASL", "ACC", 1, 2), 0x0D: ("ORA", "ABS", 3, 4),
    0x0E: ("ASL", "ABS", 3, 6), 0x10: ("BPL", "REL", 2, 2), 0x11: ("ORA", "IZY", 2, 5), 0x15: ("ORA", "ZPX", 2, 4),
    0x16: ("ASL", "ZPX", 2, 6), 0x18: ("CLC", "IMP", 1, 2), 0x19: ("ORA", "ABY", 3, 4), 0x1D: ("ORA", "ABX", 3, 4),
    0x1E: ("ASL", "ABX", 3, 7), 0x20: ("JSR", "ABS", 3, 6), 0x21: ("AND", "IZX", 2, 6), 0x24: ("BIT", "ZP0", 2, 3),
    0x25: ("AND", "ZP0", 2, 3), 0x26: ("ROL", "ZP0", 2, 5), 0x28: ("PLP", "IMP", 1, 4), 0x29: ("AND", "IMM", 2, 2),
    0x2A: ("ROL", "ACC", 1, 2), 0x2C: ("BIT", "ABS", 3, 4), 0x2D: ("AND", "ABS", 3, 4), 0x2E: ("ROL", "ABS", 3, 6),
    0x30: ("BMI", "REL", 2, 2), 0x31: ("AND", "IZY", 2, 5), 0x35: ("AND", "ZPX", 2, 4), 0x36: ("ROL", "ZPX", 2, 6),
    0x38: ("SEC", "IMP", 1, 2), 0x39: ("AND", "ABY", 3, 4), 0x3D: ("AND", "ABX", 3, 4), 0x3E: ("ROL", "ABX", 3, 7),
    0x40: ("RTI", "IMP", 1, 6), 0x41: ("EOR", "IZX", 2, 6), 0x45: ("EOR", "ZP0", 2, 3), 0x46: ("LSR", "ZP0", 2, 5),
    0x48: ("PHA", "IMP", 1, 3), 0x49: ("EOR", "IMM", 2, 2), 0x4A: ("LSR", "ACC", 1, 2), 0x4C: ("JMP", "ABS", 3, 3),
    0x4D: ("EOR", "ABS", 3, 4), 0x4E: ("LSR", "ABS", 3, 6), 0x50: ("BVC", "REL", 2, 2), 0x51: ("EOR", "IZY", 2, 5),
    0x55: ("EOR", "ZPX", 2, 4), 0x56: ("LSR", "ZPX", 2, 6), 0x58: ("CLI", "IMP", 1, 2), 0x59: ("EOR", "ABY", 3, 4),
    0x5D: ("EOR", "ABX", 3, 4), 0x5E: ("LSR", "ABX", 3, 7), 0x60: ("RTS", "IMP", 1, 6), 0x61: ("ADC", "IZX", 2, 6),
    0x65: ("ADC", "ZP0", 2, 3), 0x66: ("ROR", "ZP0", 2, 5), 0x68: ("PLA", "IMP", 1, 4), 0x69: ("ADC", "IMM", 2, 2),
    0x6A: ("ROR", "ACC", 1, 2), 0x6C: ("JMP", "IND", 3, 5), 0x6D: ("ADC", "ABS", 3, 4), 0x6E: ("ROR", "ABS", 3, 6),
    0x70: ("BVS", "REL", 2, 2), 0x71: ("ADC", "IZY", 2, 5), 0x75: ("ADC", "ZPX", 2, 4), 0x76: ("ROR", "ZPX", 2, 6),
    0x78: ("SEI", "IMP", 1, 2), 0x79: ("ADC", "ABY", 3, 4), 0x7D: ("ADC", "ABX", 3, 4), 0x7E: ("ROR", "ABX", 3, 7),
    0x81: ("STA", "IZX", 2, 6), 0x84: ("STY", "ZP0", 2, 3), 0x85: ("STA", "ZP0", 2, 3), 0x86: ("STX", "ZP0", 2, 3),
    0x88: ("DEY", "IMP", 1, 2), 0x8A: ("TXA", "IMP", 1, 2), 0x8C: ("STY", "ABS", 3, 4), 0x8D: ("STA", "ABS", 3, 4),
    0x8E: ("STX", "ABS", 3, 4), 0x90: ("BCC", "REL", 2, 2), 0x91: ("STA", "IZY", 2, 6), 0x94: ("STY", "ZPX", 2, 4),
    0x95: ("STA", "ZPX", 2, 4), 0x96: ("STX", "ZPY", 2, 4), 0x98: ("TYA", "IMP", 1, 2), 0x99: ("STA", "ABY", 3, 5),
    0x9A: ("TXS", "IMP", 1, 2), 0x9D: ("STA", "ABX", 3, 5), 0xA0: ("LDY", "IMM", 2, 2), 0xA1: ("LDA", "IZX", 2, 6),
    0xA2: ("LDX", "IMM", 2, 2), 0xA4: ("LDY", "ZP0", 2, 3), 0xA5: ("LDA", "ZP0", 2, 3), 0xA6: ("LDX", "ZP0", 2, 3),
    0xA8: ("TAY", "IMP", 1, 2), 0xA9: ("LDA", "IMM", 2, 2), 0xAA: ("TAX", "IMP", 1, 2), 0xAC: ("LDY", "ABS", 3, 4),
    0xAD: ("LDA", "ABS", 3, 4), 0xAE: ("LDX", "ABS", 3, 4), 0xB0: ("BCS", "REL", 2, 2), 0xB1: ("LDA", "IZY", 2, 5),
    0xB4: ("LDY", "ZPX", 2, 4), 0xB5: ("LDA", "ZPX", 2, 4), 0xB6: ("LDX", "ZPY", 2, 4), 0xB8: ("CLV", "IMP", 1, 2),
    0xB9: ("LDA", "ABY", 3, 4), 0xBA: ("TSX", "IMP", 1, 2), 0xBC: ("LDY", "ABX", 3, 4), 0xBD: ("LDA", "ABX", 3, 4),
    0xBE: ("LDX", "ABY", 3, 4), 0xC0: ("CPY", "IMM", 2, 2), 0xC1: ("CMP", "IZX", 2, 6), 0xC4: ("CPY", "ZP0", 2, 3),
    0xC5: ("CMP", "ZP0", 2, 3), 0xC6: ("DEC", "ZP0", 2, 5), 0xC8: ("INY", "IMP", 1, 2), 0xC9: ("CMP", "IMM", 2, 2),
    0xCA: ("DEX", "IMP", 1, 2), 0xCC: ("CPY", "ABS", 3, 4), 0xCD: ("CMP", "ABS", 3, 4), 0xCE: ("DEC", "ABS", 3, 6),
    0xD0: ("BNE", "REL", 2, 2), 0xD1: ("CMP", "IZY", 2, 5), 0xD5: ("CMP", "ZPX", 2, 4), 0xD6: ("DEC", "ZPX", 2, 6),
    0xD8: ("CLD", "IMP", 1, 2), 0xD9: ("CMP", "ABY", 3, 4), 0xDD: ("CMP", "ABX", 3, 4), 0xDE: ("DEC", "ABX", 3, 7),
    0xE0: ("CPX", "IMM", 2, 2), 0xE1: ("SBC", "IZX", 2, 6), 0xE4: ("CPX", "ZP0", 2, 3), 0xE5: ("SBC", "ZP0", 2, 3),
    0xE6: ("INC", "ZP0", 2, 5), 0xE8: ("INX", "IMP", 1, 2), 0xE9: ("SBC", "IMM", 2, 2), 0xEA: ("NOP", "IMP", 1, 2),
    0xEC: ("CPX", "ABS", 3, 4), 0xED: ("SBC", "ABS", 3, 4), 0xEE: ("INC", "ABS", 3, 6), 0xF0: ("BEQ", "REL", 2, 2),
    0xF1: ("SBC", "IZY", 2, 5), 0xF5: ("SBC", "ZPX", 2, 4), 0xF6: ("INC", "ZPX", 2, 6), 0xF8: ("SED", "IMP", 1, 2),
    0xF9: ("SBC", "ABY", 3, 4), 0xFD: ("SBC", "ABX", 3, 4), 0xFE: ("INC", "ABX", 3, 7),
}

BRANCH_OPS = {"BPL", "BMI", "BVC", "BVS", "BCC", "BCS", "BNE", "BEQ"}

def analyze(rom_path):
    with open(rom_path, "rb") as f:
        data = f.read()
    prg = data[16:16 + 32768]
    nmi, reset, irq = struct.unpack("<HHH", prg[-6:])

    visited = set()
    code_bytes = set()
    subroutines = {reset, nmi, irq}
    indirect_jumps = []
    illegal_opcodes = []
    queue = [reset, nmi, irq]

    while queue:
        pc = queue.pop()
        if pc in visited or pc < 0x8000 or pc > 0xFFFF:
            continue
        while 0x8000 <= pc <= 0xFFFF and pc not in visited:
            op = prg[pc - 0x8000]
            if op not in OPCODES:
                illegal_opcodes.append((pc, op))
                break
            mnem, mode, size, _ = OPCODES[op]
            for i in range(size):
                visited.add(pc + i)
                code_bytes.add(pc + i)
            if mnem in ("RTS", "RTI", "BRK"):
                break
            elif mnem == "JMP":
                target = struct.unpack("<H", prg[pc - 0x8000 + 1 : pc - 0x8000 + 3])[0]
                if mode == "ABS":
                    queue.append(target)
                else:
                    indirect_jumps.append((pc, target))
                break
            elif mnem == "JSR":
                target = struct.unpack("<H", prg[pc - 0x8000 + 1 : pc - 0x8000 + 3])[0]
                subroutines.add(target)
                queue.append(target)
                pc += size
            elif mnem in BRANCH_OPS:
                offset = struct.unpack("<b", prg[pc - 0x8000 + 1 : pc - 0x8000 + 2])[0]
                target = (pc + size + offset) & 0xFFFF
                queue.append(target)
                pc += size
            else:
                pc += size

    print(f"Code bytes: {len(code_bytes)} / {len(prg)} ({len(code_bytes)*100/len(prg):.1f}%)")
    print(f"Subroutines discovered: {len(subroutines)}")
    print(f"Indirect jumps (JMP ($xxxx)): {len(indirect_jumps)}")
    for pc, target in indirect_jumps:
        print(f"  0x{pc:04X}: JMP (0x{target:04X})")
    print(f"Illegal opcodes hit: {len(illegal_opcodes)}")
    for pc, op in illegal_opcodes[:10]:
        print(f"  0x{pc:04X}: 0x{op:02X}")

if __name__ == "__main__":
    rom = sys.argv[1] if len(sys.argv) > 1 else r".\The Legend of Kage\Legend of Kage, The (USA).nes"
    analyze(rom)
