// WS2812 を出す PIO プログラム（pico-examples の ws2812.pio と同じ命令）。1ビット10クロック
#pragma once
#include "hardware/pio.h"
#include "hardware/clocks.h"
static const uint16_t ws2812_program_instructions[] = {
    0x6221, // out x, 1    side 0 [2]
    0x1123, // jmp !x, 3   side 1 [1]
    0x1400, // jmp 0       side 1 [4]
    0xa442, // nop         side 0 [4]
};
static const struct pio_program ws2812_program = { .instructions = ws2812_program_instructions, .length = 4, .origin = -1 };
static inline void ws2812_program_init(PIO pio, uint sm, uint offset, uint pin, float freq) {
    pio_gpio_init(pio, pin);
    pio_sm_set_consecutive_pindirs(pio, sm, pin, 1, true);
    pio_sm_config c = pio_get_default_sm_config();
    sm_config_set_wrap(&c, offset, offset + 3);
    sm_config_set_sideset(&c, 1, false, false);
    sm_config_set_sideset_pins(&c, pin);
    sm_config_set_out_shift(&c, false, true, 24);
    sm_config_set_fifo_join(&c, PIO_FIFO_JOIN_TX);
    sm_config_set_clkdiv(&c, clock_get_hz(clk_sys) / (freq * 10));
    pio_sm_init(pio, sm, offset, &c);
    pio_sm_set_enabled(pio, sm, true);
}
