"""Assembles patch.s and writes patch.json. Needs arm-none-eabi binutils and the official .bin.

    python build.py j9_ansi_via_v1.0.1_2601160921.bin

SPDX-License-Identifier: GPL-2.0-or-later
"""
import hashlib, json, re, struct, subprocess, sys, tempfile, pathlib
BASE, CODE, SLOT = 0x08000000, 0x08015F50, 0x0800A340
SHA = "1a959bd19c335f55235b7d53fc2415028e53f476237252181b8e78da713a141b"
OSIND = 0x2000208C
fw = open(sys.argv[1], "rb").read()
assert hashlib.sha256(fw).hexdigest() == SHA, "not the official v1.0.1"

def bl(at, to, link=True):
    o = to - (at + 4); s, i1, i2 = (o >> 24) & 1, (o >> 23) & 1, (o >> 22) & 1
    return struct.pack("<HH", 0xF000 | s << 10 | (o >> 12) & 0x3FF, (0xD000 if link else 0x9000) | (1 ^ i1 ^ s) << 13 | (1 ^ i2 ^ s) << 11 | (o >> 1) & 0x7FF)

with tempfile.TemporaryDirectory() as t:
    o, e, r = (str(pathlib.Path(t) / n) for n in ("p.o", "p.elf", "p.bin"))
    here = pathlib.Path(__file__).parent
    run = lambda *a: subprocess.run(["arm-none-eabi-" + a[0], *a[1:]], check=True, stdout=subprocess.PIPE, text=True).stdout
    run("as", "--defsym", f"OSIND={OSIND}", str(here / "patch.s"), "-o", o)
    run("ld", "-Ttext", hex(CODE), "-e", "task", o, "-o", e)
    run("objcopy", "-O", "binary", "-j", ".text", e, r)
    code, names = open(r, "rb").read(), run("nm", e)
sym = lambda n: int(re.search(rf"(\w+) T {n}\b", names)[1], 16) & ~1
code += bytes(-(CODE - BASE + len(code)) % 8)
writes = [
    (SLOT, bl(SLOT, sym("task"), link=False)),        # keychron_task_kb
    (0x08009652, bl(0x08009652, sym("off"))),         # before wireless sleep
    (0x08004F4E, bl(0x08004F4E, sym("off"))),         # USB suspend
    (0x080065DE, bytes.fromhex("aff30080")),          # keep the key's own third byte
    (0x080065E4, bl(0x080065E4, sym("shim"))),        # hsv_to_rgb
    (BASE + len(fw), bytes(CODE - BASE - len(fw)) + code),
]
out = bytearray(fw)
for at, b in writes: out[at - BASE:at - BASE + len(b)] = b
json.dump({"from": SHA, "to": hashlib.sha256(out).hexdigest(), "writes": [[at - BASE, b.hex()] for at, b in sorted(writes)]}, open(here / "patch.json", "w", newline="\n"), indent=1)
print("patch.json", hashlib.sha256(out).hexdigest())
