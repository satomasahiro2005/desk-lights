// DMX512 の1フレームを出す PIO プログラム。1命令 = 1us。先頭から始めると BREAK が出て、
// あとは FIFO に来たバイトを 250kbps・8ビット・ストップ2ビットで流す。来ない間は high のまま
#pragma once
#include "hardware/pio.h"
#include "hardware/clocks.h"
static const uint16_t dmx_program_instructions[] = {
    0xf035, // set x, 21    side 0
    0x0741, // jmp x--, 1          [7]   BREAK 177us
    0xbf42, // nop          side 1 [7]
    0xa342, // nop                 [3]   MAB 12us
    0x9fa0, // pull         side 1 [7]   ストップビット（1バイト目の前では MAB の続き）
    0xf327, // set x, 7     side 0 [3]   スタートビット
    0x6201, // out pins, 1         [2]
    0x0046, // jmp x--, 6
};
static const struct pio_program dmx_program = { .instructions = dmx_program_instructions, .length = 8, .origin = -1 };
static inline void dmx_program_init(PIO pio, uint sm, uint offset, uint pin) {
    pio_sm_config c = pio_get_default_sm_config();
    sm_config_set_wrap(&c, offset + 4, offset + 7);
    sm_config_set_sideset(&c, 2, true, false);
    sm_config_set_sideset_pins(&c, pin);
    sm_config_set_out_pins(&c, pin, 1);
    sm_config_set_out_shift(&c, true, false, 8);
    sm_config_set_fifo_join(&c, PIO_FIFO_JOIN_TX);
    sm_config_set_clkdiv_int_frac(&c, clock_get_hz(clk_sys) / 1000000, 0);
    pio_sm_set_pins_with_mask(pio, sm, 1u << pin, 1u << pin); // 始まるまで high
    pio_sm_set_consecutive_pindirs(pio, sm, pin, 1, true);
    pio_gpio_init(pio, pin);
    pio_sm_init(pio, sm, offset, &c);
}
