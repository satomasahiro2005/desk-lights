// ガレリア前面LED（5V ARGB・WS2812 系）を USB シリアルから光らせる。RP2040-Zero 用
//   受信: 'G' 'L' 個数(1) RGB*個数 合計(1)   合計 = 個数と RGB の全バイトの和の下位8ビット
//         'G' 'Q'                            名前と状態を1行で返す
// 起動直後は消灯。1.5秒なにも届かなければ消灯。電流が上限を超える絵は全体を暗くする。
#include <stdio.h>
#include <string.h>
#include "pico/stdlib.h"
#include "hardware/clocks.h"
#include "hardware/pio.h"
#include "ws2812.pio.h"

#define PIN_FRONT 0
#define PIN_BOARD 16
#define MAX_LED 150
#define LIMIT_MA 350
#define QUIET_US 1500000

static uint8_t in[MAX_LED * 3];
static uint32_t frames, bad;

static void put(uint sm, uint8_t r, uint8_t g, uint8_t b) {
    pio_sm_put_blocking(pio0, sm, ((uint32_t)g << 24) | ((uint32_t)r << 16) | ((uint32_t)b << 8));
}

static void show(const uint8_t *rgb, int n) {
    uint32_t sum = 0;
    for (int i = 0; i < n * 3; i++) sum += rgb[i];
    uint32_t ma = sum * 20 / 255; // 1色を最大で光らせて約20mA
    uint32_t k = ma > LIMIT_MA ? LIMIT_MA * 256 / ma : 256;
    for (int i = 0; i < MAX_LED; i++) {
        if (i < n) put(0, rgb[i * 3] * k >> 8, rgb[i * 3 + 1] * k >> 8, rgb[i * 3 + 2] * k >> 8);
        else put(0, 0, 0, 0);
    }
    sleep_us(600); // 送り残しと、LED 側が確定する時間
}

static int next(uint32_t us) { return getchar_timeout_us(us); }

int main(void) {
    uint offset = pio_add_program(pio0, &ws2812_program);
    ws2812_program_init(pio0, 0, offset, PIN_FRONT, 800000);
    ws2812_program_init(pio0, 1, offset, PIN_BOARD, 800000);
    sleep_ms(5);
    put(1, 0, 0, 0);
    for (int i = 0; i < 3; i++) show(in, 0);

    stdio_init_all();
    stdio_set_translate_crlf(&stdio_usb, false);
    absolute_time_t last = get_absolute_time();
    bool lit = false;
    while (true) {
        int c = next(1000);
        if (lit && absolute_time_diff_us(last, get_absolute_time()) > QUIET_US) { show(in, 0); lit = false; }
        if (c != 'G') continue;
        c = next(20000);
        if (c == 'Q') {
            printf("galleria-front 1 max=%d limit=%dmA frames=%lu bad=%lu\n", MAX_LED, LIMIT_MA, (unsigned long)frames, (unsigned long)bad);
            continue;
        }
        if (c != 'L') continue;
        int n = next(20000);
        if (n < 1 || n > MAX_LED) { bad++; continue; }
        uint8_t sum = n;
        int i = 0;
        for (; i < n * 3; i++) {
            c = next(20000);
            if (c < 0) break;
            in[i] = c;
            sum += c;
        }
        if (i < n * 3 || next(20000) != sum) { bad++; continue; }
        show(in, n);
        frames++;
        lit = true;
        last = get_absolute_time();
    }
}
