// A stage light of 28 parts in a row, each of them red, green, blue and white, behind a
// board (../dmx) that takes its channels over USB serial and puts them on the wire. The
// light has to be set to 112 channels, beginning at 1. The board puts all of it out when
// nothing has come for a while.
//
// This has a thread of its own, so the light can be plugged in at any time.
use crate::{front::board, look, view, Spot};
use serialport::SerialPort;
use std::io::Write;
use std::sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex};
use std::thread::{sleep, spawn, JoinHandle};
use std::time::{Duration, Instant};

pub const PARTS: usize = 28;
const NAME: &str = "desk-lights-dmx";

pub struct Bar { pub found: bool, want: Arc<Mutex<Vec<u8>>>, quit: Arc<AtomicBool>, hand: Option<JoinHandle<()>> }

impl Bar {
    // After the strip has been opened: until then its board would be asked too.
    pub fn new() -> Self {
        let port = if look::bar() { board(NAME) } else { None };
        let (found, want, quit) = (port.is_some(), Arc::new(Mutex::new(vec![0; PARTS * 4])), Arc::new(AtomicBool::new(false)));
        let hand = spawn({ let (want, quit) = (want.clone(), quit.clone()); move || run(port, &want, &quit) });
        Bar { found, want, quit, hand: Some(hand) }
    }
    // r, g, b of every part from the left, linear, 0 to 1.
    pub fn show(&self, lin: &[f32]) {
        let v = parts(lin, look::white());
        view::put(view::BAR, &v.iter().flat_map(|[r, g, b, w]| [r + w, g + w, b + w]).collect::<Vec<_>>());
        let level = look::level();
        if let Ok(mut to) = self.want.lock() { *to = v.iter().flatten().map(|v| (255. * level * v).round() as u8).collect(); }
    }
}

impl Drop for Bar {
    fn drop(&mut self) {
        self.quit.store(true, Ordering::Relaxed);
        if let Some(h) = self.hand.take() { let _ = h.join(); }
    }
}

fn run(mut port: Option<Box<dyn SerialPort>>, want: &Mutex<Vec<u8>>, quit: &AtomicBool) {
    let off = frame(&[0; PARTS * 4]);
    let (mut last, mut sent, mut again) = (vec![], Instant::now(), Instant::now() + Duration::from_secs(3));
    while !quit.load(Ordering::Relaxed) {
        sleep(Duration::from_millis(5));
        view::there(view::BAR, port.is_some());
        if !look::bar() {
            // Let go of it as well, for dmx.py.
            if let Some(mut p) = port.take() { let _ = p.write_all(&off); }
            continue;
        }
        let Some(p) = &mut port else {
            if Instant::now() > again {
                port = board(NAME);
                again = Instant::now() + Duration::from_secs(3);
                last.clear();
            }
            continue;
        };
        let v = want.lock().map(|w| w.clone()).unwrap_or_default();
        if v.is_empty() || v == last && sent.elapsed() < Duration::from_millis(500) { continue; }
        if let Err(e) = p.write_all(&frame(&v)) {
            eprintln!("bar: {e}");
            port = None;
            continue;
        }
        (last, sent) = (v, Instant::now());
    }
    if let Some(mut p) = port { let _ = p.write_all(&off); }
}

// What is in all three of them is white, and it has a light for that, which is stronger
// than the others. white: how much of it to use.
fn parts(lin: &[f32], white: f32) -> Vec<[f32; 4]> {
    lin.chunks(3).map(|c| {
        let w = c[0].min(c[1]).min(c[2]);
        [c[0] - w, c[1] - w, c[2] - w, w * white]
    }).collect()
}

fn frame(v: &[u8]) -> Vec<u8> {
    let n = (v.len() as u16).to_le_bytes();
    let sum = n.iter().chain(v).fold(0u8, |a, b| a.wrapping_add(*b));
    [&b"GD"[..], &n, v, &[sum]].concat()
}

// Every part, as a place in what is looked at of a picture (CROP): side by side along the
// top of it, which of a window is from 10 to 20 in 100 of its height.
pub fn spots() -> Vec<Spot> {
    let n = PARTS as f32;
    (0..PARTS).map(|i| Spot { x: (i as f32 + 0.5) / n, y: 1. / 16., w: 0.5 / n, h: 1. / 16. }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn white_has_its_own_light() {
        assert_eq!(parts(&[1., 0., 0., 1., 1., 1., 0.75, 0.25, 0.5], 0.5), [[1., 0., 0., 0.], [0., 0., 0., 0.5], [0.5, 0., 0.25, 0.125]]);
    }
    #[test]
    fn frame_adds_up() {
        let f = frame(&[250; 112]);
        assert_eq!((&f[..4], f.len()), (&[b'G', b'D', 112, 0][..], 117));
        assert_eq!(f[116], ((112 + 250 * 112) % 256) as u8);
    }
    #[test]
    fn side_by_side_along_the_top() {
        let s = spots();
        assert!((s[0].x - s[0].w).abs() < 1e-5 && (s[27].x + s[27].w - 1.).abs() < 1e-5);
        assert!(s.windows(2).all(|p| (p[0].x + p[0].w - p[1].x + p[1].w).abs() < 1e-5));
        // White from 10 to 20 in 100 of the height, on the left half, and nowhere else.
        let (w, h) = (400usize, 200usize);
        let d: Vec<u8> = (0..w * h).flat_map(|i| [if (20..40).contains(&(i / w)) && i % w < 200 { 255 } else { 0 }; 4]).collect();
        let v = crate::average(&d, w * 4, w, h, &s, &crate::View { x: 0.5, y: 0.5, w: crate::CROP, h: crate::CROP });
        for (i, c) in v.chunks(3).enumerate() { assert!((c[0] - if i < 14 { 1. } else { 0. }).abs() < 0.01, "{i} {}", c[0]); }
    }
}
