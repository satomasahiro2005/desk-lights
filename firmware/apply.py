"""Applies patch.json to the official firmware. Python only, nothing to install.

    python apply.py j9_ansi_via_v1.0.1_2601160921.bin j9_patched.bin

SPDX-License-Identifier: GPL-2.0-or-later
"""
import hashlib, json, pathlib, sys
if len(sys.argv) != 3: sys.exit(__doc__)
p = json.loads((pathlib.Path(__file__).parent / "patch.json").read_text())
fw = bytearray(open(sys.argv[1], "rb").read())
if hashlib.sha256(fw).hexdigest() != p["from"]: sys.exit("This is not the official J9 ANSI v1.0.1 firmware. Nothing written.")
for at, b in p["writes"]: b = bytes.fromhex(b); fw[at:at + len(b)] = b
if hashlib.sha256(fw).hexdigest() != p["to"]: sys.exit("The result is not what it should be. Nothing written.")
open(sys.argv[2], "wb").write(fw)
print("Wrote", sys.argv[2])
