// The mic boost: makes quiet speech from across a room loud enough to count, without letting a shout clip.
// Set from the panel (Listening → Mic boost and Sensitivity); used by audio.rs on every chunk and main.rs for its levels.
use std::sync::atomic::{AtomicU32, Ordering};

pub const MIN_GAIN: f32 = 0.5;
pub const MAX_GAIN: f32 = 8.0;
static GAIN: AtomicU32 = AtomicU32::new(0x3f80_0000); // 1.0

pub fn set(gain: f64) -> f32 {
    let g = if gain.is_finite() { (gain as f32).clamp(MIN_GAIN, MAX_GAIN) } else { 1.0 };
    GAIN.store(g.to_bits(), Ordering::Relaxed);
    g
}

pub fn get() -> f32 {
    f32::from_bits(GAIN.load(Ordering::Relaxed))
}

/// Straight up to 0.7, then eased towards 1: loud peaks round off instead of crackling.
pub fn soft(x: f32) -> f32 {
    const KNEE: f32 = 0.7;
    let a = x.abs();
    if a <= KNEE {
        return x;
    }
    let over = (a - KNEE) / (1.0 - KNEE);
    (KNEE + (1.0 - KNEE) * over.tanh()) * x.signum()
}

/// Takes out rumble below speech (fans, desk bumps, traffic), which a boost would otherwise raise with the voice.
#[derive(Default)]
pub struct Rumble {
    rate: u32,
    b: [f32; 3],
    a: [f32; 2],
    z: [f32; 2],
}

impl Rumble {
    pub fn new(rate: u32) -> Rumble {
        // A second-order Butterworth high-pass at 90 Hz.
        let w = 2.0 * std::f64::consts::PI * 90.0 / rate.max(8000) as f64;
        let (sin, cos) = w.sin_cos();
        let alpha = sin / std::f64::consts::SQRT_2;
        let a0 = 1.0 + alpha;
        let b0 = ((1.0 + cos) / 2.0 / a0) as f32;
        Rumble { rate, b: [b0, -2.0 * b0, b0], a: [(-2.0 * cos / a0) as f32, ((1.0 - alpha) / a0) as f32], z: [0.0; 2] }
    }

    pub fn run(&mut self, s: &mut [f32]) {
        if self.rate == 0 {
            return;
        }
        for x in s {
            let y = self.b[0] * *x + self.z[0];
            self.z[0] = self.b[1] * *x - self.a[0] * y + self.z[1];
            self.z[1] = self.b[2] * *x - self.a[1] * y;
            *x = y;
        }
    }
}

/// A chunk with the boost on. At 100% nothing is touched, so an unboosted mic sounds exactly as it did.
pub fn apply(s: &mut [f32], rumble: &mut Rumble, gain: f32) {
    if (gain - 1.0).abs() < 0.01 {
        return;
    }
    rumble.run(s);
    for x in s {
        *x = soft(*x * gain);
    }
}

/// Sensitivity 0 to 100 → what the loudness bars are multiplied by: 50 leaves them, 100 halves them, 0 doubles them.
pub fn bar(sensitivity: f64) -> f64 {
    let s = if sensitivity.is_finite() { sensitivity.clamp(0.0, 100.0) } else { 50.0 };
    2f64.powf(1.0 - s / 50.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f32, amp: f32) -> Vec<f32> {
        (0..16_000).map(|i| (i as f32 * hz * std::f32::consts::TAU / 16_000.0).sin() * amp).collect()
    }
    fn rms(s: &[f32]) -> f32 {
        (s.iter().map(|x| x * x).sum::<f32>() / s.len() as f32).sqrt()
    }

    #[test]
    fn a_boost_makes_quiet_speech_that_much_louder() {
        let mut s = tone(300.0, 0.01);
        let before = rms(&s);
        apply(&mut s, &mut Rumble::new(16_000), 6.0);
        assert!((rms(&s[4000..]) / before - 6.0).abs() < 0.3, "{}", rms(&s) / before);
    }

    #[test]
    fn loud_sound_never_clips() {
        let mut s = tone(300.0, 0.9);
        apply(&mut s, &mut Rumble::new(16_000), 8.0);
        assert!(s.iter().all(|x| x.abs() <= 1.0 && x.is_finite()));
    }

    #[test]
    fn rumble_goes_and_the_voice_stays() {
        let (mut low, mut mid) = (tone(30.0, 0.1), tone(400.0, 0.1));
        let (l0, m0) = (rms(&low), rms(&mid));
        Rumble::new(16_000).run(&mut low);
        Rumble::new(16_000).run(&mut mid);
        assert!(rms(&low[4000..]) < l0 * 0.2);
        assert!(rms(&mid[4000..]) > m0 * 0.95);
    }

    #[test]
    fn full_volume_is_left_alone() {
        let mut s = tone(200.0, 0.3);
        let was = s.clone();
        apply(&mut s, &mut Rumble::new(16_000), 1.0);
        assert_eq!(s, was);
    }

    #[test]
    fn settings_are_kept_in_range() {
        assert_eq!(set(99.0), MAX_GAIN);
        assert_eq!(set(f64::NAN), 1.0);
        assert_eq!((bar(50.0), bar(100.0), bar(0.0)), (1.0, 0.5, 2.0));
        set(1.0);
    }
}
