// What the lights are being sent, for a page that draws them (../server/view.html). On
// stdout sixty times a second for as long as somebody looks: the keys, the strip and the
// parts of the bar, red, green and blue of each, and a byte that says which of the three
// are there. They are square roots of the light, so that the dark ones have steps enough.
use crate::{bar::PARTS, front::{SIDE, TOP}, look, N};
use std::io::Write;
use std::sync::{atomic::{AtomicBool, AtomicU8, Ordering::Relaxed}, Mutex, Once};
use std::time::Duration;

pub const KEYS: usize = 0;
pub const STRIP: usize = 1;
pub const BAR: usize = 2;
const FROM: [usize; 4] = [0, N * 3, (N + SIDE * 2 + TOP) * 3, (N + SIDE * 2 + TOP + PARTS) * 3];

static ON: AtomicBool = AtomicBool::new(false);
static THERE: AtomicU8 = AtomicU8::new(0);
static NOW: Mutex<[u8; FROM[3]]> = Mutex::new([0; FROM[3]]);

pub fn on() -> bool { ON.load(Relaxed) }
pub fn set(on: bool) {
    static START: Once = Once::new();
    ON.store(on, Relaxed);
    if on { START.call_once(|| { std::thread::spawn(tell); }); }
}
fn tell() {
    loop {
        std::thread::sleep(Duration::from_millis(16));
        if !on() { continue; }
        let Ok(now) = NOW.lock().map(|n| *n) else { return };
        let mut out = std::io::stdout().lock();
        if out.write_all(&[&now[..], &[THERE.load(Relaxed)]].concat()).and_then(|_| out.flush()).is_err() { return; }
    }
}

pub fn there(what: usize, is: bool) {
    if is { THERE.fetch_or(1 << what, Relaxed); } else { THERE.fetch_and(!(1 << what), Relaxed); }
}
// lin: r, g, b, linear, 0 to 1, before how bright they are wanted.
pub fn put(what: usize, lin: &[f32]) {
    if !on() { return; }
    let wanted = [look::keys(), look::strip(), look::bar()][what];
    keep(what, lin, if wanted { look::level() } else { 0. });
}
fn keep(what: usize, lin: &[f32], mut by: f32) {
    // The board of the strip holds the current down (../strip/main.c).
    if what == STRIP { by *= (350. / (lin.iter().sum::<f32>() * by * 20.).max(1.)).min(1.); }
    if let Ok(mut now) = NOW.lock() {
        for (to, v) in now[FROM[what]..FROM[what + 1]].iter_mut().zip(lin) { *to = (255. * (v * by).clamp(0., 1.).sqrt()).round() as u8; }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn each_has_its_place() {
        assert_eq!(FROM, [0, 252, 414, 498]);
        keep(KEYS, &[0.25; N * 3], 1.);
        keep(STRIP, &[1.; 162], 1.);
        keep(BAR, &[1.; PARTS * 3], 1.);
        there(BAR, true);
        there(KEYS, true);
        there(KEYS, false);
        let now = *NOW.lock().unwrap();
        assert_eq!((now[251], now[413], now[414], now[497]), (128, 84, 255, 255)); // 350 of 3240 mA
        assert_eq!(THERE.load(Relaxed), 4);
    }
}
