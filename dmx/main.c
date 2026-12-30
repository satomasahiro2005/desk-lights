// DMX512 の灯体を USB シリアルから動かす。RP2040-Zero と MAX485 モジュール用
//   受信: 'G' 'D' 個数(2・下位が先) 値*個数 合計(1)
//             値の先頭がチャンネル1。合計 = 個数の2バイトと値の和の下位8ビット
//         'G' 'Q'   名前と状態を1行で返す
// 信号は電源が入ってから流し続ける。止めると勝手に光り出す灯体があるため。
// 起動直後と、1.5秒なにも届かないときは、全チャンネル0。
//
// つなぎ方: 5V→VCC  GND→GND  GP0→DI  GP1→DE  GP2→RE  （RO は 5V が出るのでつながない）
//           A→XLR 3番  B→XLR 2番  GND→XLR 1番
#include <stdio.h>
#include <string.h>
#include "pico/stdlib.h"
#include "hardware/clocks.h"
#include "hardware/dma.h"
#include "hardware/pio.h"
#include "dmx.pio.h"

#define PIN_DI 0
#define PIN_DE 1
#define PIN_RE 2
#define MAX_CH 512
#define MIN_CH 24        // これより短いフレームは規格の外
#define EVERY_US 15000   // フレームの始まりの間隔。長いフレームなら終わりしだい次
#define QUIET_US 1500000

static uint8_t line[1 + MAX_CH]; // 流している最中のもの。先頭はスタートコード 0
static uint8_t want[MAX_CH], in[MAX_CH];
static int count = MIN_CH;
static uint offset, dma;
static uint32_t frames, bad;
static absolute_time_t next_frame, last;

static void tick(void) {
    if (absolute_time_diff_us(last, get_absolute_time()) > QUIET_US) memset(want, 0, sizeof want);
    if (!time_reached(next_frame) || dma_channel_is_busy(dma)) return;
    memcpy(line + 1, want, count);
    pio_sm_set_enabled(pio0, 0, false);
    pio_sm_clear_fifos(pio0, 0);
    pio_sm_restart(pio0, 0);
    pio_sm_exec(pio0, 0, pio_encode_jmp(offset));
    dma_channel_transfer_from_buffer_now(dma, line, count + 1);
    pio_sm_set_enabled(pio0, 0, true);
    uint32_t us = 189 + 44 * (count + 1) + 100;
    next_frame = make_timeout_time_us(us > EVERY_US ? us : EVERY_US);
    frames++;
}

static int next(uint32_t us) {
    absolute_time_t end = make_timeout_time_us(us);
    do {
        tick();
        int c = getchar_timeout_us(0);
        if (c >= 0) return c;
    } while (!time_reached(end));
    return -1;
}

int main(void) {
    offset = pio_add_program(pio0, &dmx_program);
    dmx_program_init(pio0, 0, offset, PIN_DI);
    for (int p = PIN_DE; p <= PIN_RE; p++) { gpio_init(p); gpio_put(p, 1); gpio_set_dir(p, GPIO_OUT); }
    dma = dma_claim_unused_channel(true);
    dma_channel_config c = dma_channel_get_default_config(dma);
    channel_config_set_transfer_data_size(&c, DMA_SIZE_8);
    channel_config_set_dreq(&c, pio_get_dreq(pio0, 0, true));
    dma_channel_configure(dma, &c, &pio0->txf[0], line, 0, false);

    stdio_init_all();
    stdio_set_translate_crlf(&stdio_usb, false);
    next_frame = last = get_absolute_time();
    while (true) {
        if (next(1000) != 'G') continue;
        int c = next(20000);
        if (c == 'Q') {
            printf("desk-lights-dmx 1 max=%d count=%d frames=%lu bad=%lu\n", MAX_CH, count, (unsigned long)frames, (unsigned long)bad);
            continue;
        }
        if (c != 'D') continue;
        int lo = next(20000), hi = next(20000), n = lo | hi << 8;
        if (lo < 0 || hi < 0 || n < 1 || n > MAX_CH) { bad++; continue; }
        uint8_t sum = lo + hi;
        int i = 0;
        for (; i < n; i++) {
            c = next(20000);
            if (c < 0) break;
            in[i] = c;
            sum += c;
        }
        if (i < n || next(20000) != sum) { bad++; continue; }
        memset(want, 0, sizeof want);
        memcpy(want, in, n);
        count = n > MIN_CH ? n : MIN_CH;
        last = get_absolute_time();
    }
}
