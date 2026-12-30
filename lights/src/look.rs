// How the owner wants the lights, whatever they show: how bright, which of them, and
// whether the beat moves them. From LIGHTS_LOOK at the start ("level which"),
// then from stdin at any time: sixteen bytes, as four numbers 0, level, which, 1.
// Above the lowest eight bits of which is how much of its white light the bar uses.
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

const KEYS: u32 = 1;
const STRIP: u32 = 2;
const BEAT: u32 = 4;
const BAR: u32 = 8;
static LEVEL: AtomicU32 = AtomicU32::new(100);
static WHICH: AtomicU32 = AtomicU32::new(KEYS | STRIP | BEAT | BAR | 100 << 8);

pub fn set(level: usize, which: usize) {
    LEVEL.store(level.min(100) as u32, Relaxed);
    WHICH.store(which as u32, Relaxed);
}
pub fn begin() {
    let Ok(s) = std::env::var("LIGHTS_LOOK") else { return };
    let v: Vec<usize> = s.split(' ').filter_map(|w| w.parse().ok()).collect();
    if let [level, which] = v[..] { set(level, which); }
}
fn has(what: u32) -> bool { WHICH.load(Relaxed) & what != 0 }
pub fn keys() -> bool { has(KEYS) }
pub fn strip() -> bool { has(STRIP) }
pub fn beat() -> bool { has(BEAT) }
pub fn bar() -> bool { has(BAR) }
pub fn white() -> f32 { (WHICH.load(Relaxed) >> 8).min(100) as f32 / 100. }
// What to multiply linear light by, so that half way looks like half.
pub fn level() -> f32 { (LEVEL.load(Relaxed) as f32 / 100.).powi(2) }
