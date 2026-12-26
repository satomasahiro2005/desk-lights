@ Extra code for the Keychron J9 (ANSI) firmware v1.0.1.
@ Copyright (C) 2026 nemut.ai
@ SPDX-License-Identifier: GPL-2.0-or-later
@
@ task  replaces the J9's keychron_task_kb(): the three lights at the top right
@       stay on, and going out or blinking is what tells you something.
@ off   turns them off before the keyboard or the PC sleeps.
@ shim  sits in per_key_rgb_solid(): with bit 7 of the settings byte set, the
@       h,s,v of a key are taken as G,R,B and go to the LED as they are.

.syntax unified
.cpu cortex-m3
.thumb
.equ elapsed32,0x08010870
.equ setmode,  0x08013100
.equ hostleds, 0x0801038c
.equ transport,0x08009490
.equ usbpower, 0x080095c8
.section .text
.global task
.thumb_func
task:
  push {r3,r4,r5,lr}
  ldr  r4,=0x20001838      @ +0 bat_low_ind_state, +0x50 power_on timer, +0x854 os_ind_cfg.disable
  mov.w r5,#0x40000000     @ GPIOA; B=+0x400 C=+0x800; IDR +0x10, BSRR +0x18
  ldr  r0,[r4,#0x50]
  cbz  r0,normal
  bl   elapsed32
  movw r3,#3000
  cmp  r0,r3
  itt  hi
  movhi r3,#0
  strhi r3,[r4,#0x50]
  mov  r0,r5
  movs r1,#0x0c
  movs r2,#1
  bl   setmode             @ PA2,PA3 output
  add.w r0,r5,#0x800
  movs r1,#0x20
  movs r2,#1
  bl   setmode             @ PC5 output
normal:
  ldrb r3,[r4]
  cbnz r3,1f
  mov.w r3,#0x1000
  str.w r3,[r5,#0x418]     @ PB12 red on
1:bl   hostleds
  lsls r0,r0,#30
  ite  mi
  movmi.w r3,#0x200000
  movpl r3,#0x20
  str.w r3,[r5,#0x818]     @ PC5 blue on unless caps
  bl   transport
  cmp  r0,#1
  beq  mid
  ldr  r3,=0x200043d4
  ldrb r3,[r3,#14]         @ indicator_config.value
  cbz  r3,mid
  cmp  r0,#2
  itt  eq
  moveq r3,#8
  streq r3,[r5,#0x18]
  pop  {r3,r4,r5,pc}
mid:
  bl   usbpower
  ldrb.w r1,[r4,#0x855]    @ sensor: bit0-3 pin, bit4-5 port, bit7 polarity
  ubfx r2,r1,#4,#2
  add.w r2,r5,r2,lsl #10
  ldr  r3,[r2,#0x10]       @ IDR of the selected port
  strh.w r3,[r4,#0x856]    @ visible to the PC through the settings read command
  ldrb.w r2,[r4,#0x854]    @ setting: 0=auto, else always cyan
  lsls r2,r2,#31           @ bit0 only (bit7 = direct RGB mode)
  bne  cyan
  cmp  r0,#0
  beq  green
  cmp  r1,#255             @ sensor not configured
  beq  green
  and  r2,r1,#15
  lsrs r0,r3,r2
  eor.w r0,r0,r1,lsr #7    @ bit7=1: low means full
  lsls r0,r0,#31
  bmi  cyan
green:
  ldr  r3,=0x00080004
  b    2f
cyan:
  mov.w r3,#0x000c0000
2:str  r3,[r5,#0x18]
  pop  {r3,r4,r5,pc}
.global off
.thumb_func
off:
  mov.w r2,#0x40000000
  movs r3,#0x0c
  str  r3,[r2,#0x18]
  mov.w r3,#0x10000000
  str.w r3,[r2,#0x418]
  mov.w r3,#0x200000
  str.w r3,[r2,#0x818]
  bx   lr
.global shim
.thumb_func
shim:                      @ r0 = per_key_led[i] (3 bytes), r3 = global brightness
  ldr  r1,=0x2000208c
  ldrb r1,[r1]
  lsls r1,r1,#24
  bmi  1f
  bfi  r0,r3,#16,#8        @ normal: same as the original code (v = global brightness)
  b.w  0x0800c684          @ hsv_to_rgb
1:bx   lr                  @ direct: bytes are already G,R,B
.ltorg
