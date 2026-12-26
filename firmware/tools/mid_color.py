"""Colour of the middle light: python mid_color.py cable|green|cyan   (needs: pip install hidapi)
cable = cyan on the cable, green on wireless / green / cyan. Saved in the keyboard.

SPDX-License-Identifier: GPL-2.0-or-later
"""
import sys,hid
v,sel={'cable':(0,0x90),'green':(0,0xFF),'cyan':(1,0xFF)}[sys.argv[1]]  # 0x90: PB0 low = USB power
p=[d for d in hid.enumerate(0x3434,0x0412) if d['usage_page']==0xFF60][0]
h=hid.device(); h.open_path(p['path'])
def q(*b):
    h.write([0]+list(b)+[0]*(32-len(b)))
    for _ in range(20):
        r=h.read(32,1000)
        if r and r[:2]==list(b[:2]): return r
    sys.exit('no reply')
q(0xA8,4,v,sel,0,255); q(0xA8,2)  # set, then save
r=q(0xA8,3); print(sys.argv[1],'OK' if (r[4],r[5])==(v,sel) else 'NG',r[4:8])
