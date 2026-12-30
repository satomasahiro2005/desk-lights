# DMX の基板に書き込む・チャンネルを手で動かす。要 pyserial
#   python dmx/dmx.py flash          BOOT を押しながら挿した基板に書き込む（書き込み済みなら挿したままでよい）
#   python dmx/dmx.py                基板の状態
#   python dmx/dmx.py 1=255 3=128    その値を Enter まで流す。書かなかったチャンネルは 0
#   python dmx/dmx.py walk 8         1〜8 を1つずつ 255 にする（Enter で次）。walk 8 1=255 なら 1 は常に 255
import os, shutil, string, sys, threading, time
import serial, serial.tools.list_ports as lp

UF2 = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build', 'dmx.uf2')

def find():
    # 前面LEDの基板も同じ番号なので、名前を聞いて見分ける。使用中のものは開けない
    for p in lp.comports():
        if (p.vid, p.pid) != (0x2E8A, 0x000A): continue
        try:
            s = serial.Serial(p.device, 115200, timeout=.5, write_timeout=.5)
            s.reset_input_buffer(); s.write(b'GQ')
            r = s.readline().decode('ascii', 'replace').strip()
        except (OSError, serial.SerialException): continue
        if r.startswith('desk-lights-dmx'): return s, r
        s.close()
    return None, None

def frame(ch):
    v = bytes(ch.get(i, 0) for i in range(1, max([24, *ch]) + 1))
    b = len(v).to_bytes(2, 'little') + v
    return b'GD' + b + bytes([sum(b) & 255])

def drive():
    for c in string.ascii_uppercase[3:]:
        try:
            if 'RPI-RP2' in open(c + ':/INFO_UF2.TXT').read(): return c
        except OSError: pass

def flash():
    s, r = find()
    if s:
        print('書き直す:', r)
        s.close()
        try: serial.Serial(s.port, 1200).close()   # 1200bps で開くと書き込み待ちになる
        except (OSError, serial.SerialException): pass
    else: print('BOOT を押しながら USB に挿す', flush=True)
    end = time.time() + 1800
    while not (c := drive()):
        if time.time() > end: sys.exit('現れなかった')
        time.sleep(.5)
    time.sleep(.5)
    shutil.copyfile(UF2, c + ':/dmx.uf2')
    print('書き込んだ', c, flush=True)
    for _ in range(40):
        time.sleep(.25)
        s, r = find()
        if s: return print('返事', s.port, r)
    sys.exit('書き込んだが返事がない')

def pairs(a): return {int(k): int(v) for k, v in (x.split('=') for x in a)}

def play(s, steps):
    now, stop = [{}], threading.Event()
    def send():   # 1.5秒途切れると基板が全部 0 にする
        while not stop.is_set(): s.write(frame(now[0])); time.sleep(.05)
    t = threading.Thread(target=send); t.start()
    try:
        for ch in steps:
            now[0] = ch
            input(' '.join(f'{k}={v}' for k, v in sorted(ch.items())) + '  Enter: ')
    except (KeyboardInterrupt, EOFError): pass
    finally:
        stop.set(); t.join()
        s.write(frame({}))

a = sys.argv[1:]
if a[:1] == ['flash']: flash()
else:
    s, r = find()
    if not s: sys.exit('DMX の基板が見つからない（曲や動画に合わせて光っている間は lights.exe が使っている）')
    if not a: print(s.port, r)
    elif a[0] == 'walk': play(s, [{**pairs(a[2:]), i: 255} for i in range(1, int(a[1]) + 1)])
    else: play(s, [pairs(a)])
