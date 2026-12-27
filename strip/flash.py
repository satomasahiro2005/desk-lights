# 作る: cmake -S strip -B strip/build -G Ninja && ninja -C strip/build
#   環境変数 PICO_SDK_PATH に Pico SDK。C++ コンパイラが PATH に無いときは -Dpicotool_DIR=<できあいの picotool>
# RPI-RP2 ドライブが現れたら front.uf2 を書き込み、シリアルで返事を確かめる。要 pyserial
import os, shutil, string, sys, time
import serial, serial.tools.list_ports as lp
UF2 = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build', 'front.uf2')
def port():
    return next((p.device for p in lp.comports() if (p.vid, p.pid) == (0x2E8A, 0x000A)), None)
def ask():
    p = port()
    if not p: return None
    with serial.Serial(p, 115200, timeout=1) as s:
        s.reset_input_buffer(); s.write(b'GQ')
        return p, s.readline().decode('ascii', 'replace').strip()
end = time.time() + float(sys.argv[1] if len(sys.argv) > 1 else 1800)
print('待ち受け中', flush=True)
while time.time() < end:
    for c in string.ascii_uppercase[3:]:
        f = c + ':/INFO_UF2.TXT'
        try: info = open(f).read()
        except OSError: continue
        if 'RPI-RP2' not in info: continue
        print('見つけた', c, info.split('Board-ID:')[-1].strip(), flush=True)
        time.sleep(.5); shutil.copyfile(UF2, c + ':/front.uf2'); print('書き込んだ', flush=True)
        for _ in range(60):
            time.sleep(.25)
            try: r = ask()
            except Exception as e: r = None
            if r: print('返事', *r); sys.exit(0 if 'galleria-front' in r[1] else 2)
        print('書き込んだが返事がない'); sys.exit(3)
    time.sleep(.5)
print('現れなかった'); sys.exit(1)
