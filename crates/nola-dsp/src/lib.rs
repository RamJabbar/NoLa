//! NoLa Real-Time Audio DSP Engine (Rust -> WebAssembly, zero external deps).
//!
//! Safety & correctness invariants:
//! - Single-threaded WASM execution model; internal state wrapped in `UnsafeCell<DspState>`
//!   (no `static mut` references).
//! - Rejects non-finite / out-of-range sample rates (`-1`) and NaN/Inf PCM samples (`-2`),
//!   clearing output buffers on error so callers never read stale or poisoned metrics.
//! - Flushes denormals and clamps finite input magnitude to prevent floating-point overflow.
//! - Provides: RMS dBFS, clipping ratio, YIN F0 pitch estimator (65–450 Hz, 4–192 kHz SR),
//!   Levinson-Durbin LPC formant tracker (F1/F2/F3 with band-aware peak selection),
//!   and 1024-pt radix-2 Cooley-Tukey FFT magnitude spectrum (512 bins).

#![cfg_attr(all(not(test), target_arch = "wasm32"), no_std)]

use core::cell::UnsafeCell;
use core::f32::consts::PI;

#[cfg(all(not(test), target_arch = "wasm32"))]
#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

pub const MAX_SAMPLES: usize = 4096;
pub const MIN_SAMPLES: usize = 128;
pub const MAX_LPC_ORDER: usize = 16;
pub const MAX_FFT: usize = 1024;
pub const MAX_BINS: usize = MAX_FFT / 2;
const MAX_YIN_LAG: usize = 1024;

#[repr(C)]
struct DspState {
    input: [f32; MAX_SAMPLES],
    work: [f32; MAX_SAMPLES],
    out_metrics: [f32; 8],
    spectrum: [f32; MAX_BINS],
    fft_re: [f32; MAX_FFT],
    fft_im: [f32; MAX_FFT],
}

impl DspState {
    const fn new() -> Self {
        Self {
            input: [0.0; MAX_SAMPLES],
            work: [0.0; MAX_SAMPLES],
            out_metrics: [0.0; 8],
            spectrum: [0.0; MAX_BINS],
            fft_re: [0.0; MAX_FFT],
            fft_im: [0.0; MAX_FFT],
        }
    }

    fn clear_outputs(&mut self) {
        self.out_metrics = [0.0; 8];
        self.spectrum = [0.0; MAX_BINS];
    }
}

struct SyncState(UnsafeCell<DspState>);

// SAFETY: WASM module is strictly single-threaded (no SharedArrayBuffer/atomics/threads).
// Native tests serialize access via mutex inside `mod tests`.
unsafe impl Sync for SyncState {}

static STATE: SyncState = SyncState(UnsafeCell::new(DspState::new()));

/// Returns pointer to the shared f32 input buffer (`MAX_SAMPLES` floats).
#[no_mangle]
pub extern "C" fn nola_input_ptr() -> *mut f32 {
    unsafe { core::ptr::addr_of_mut!((*STATE.0.get()).input).cast::<f32>() }
}

/// Returns pointer to the 8-float output metrics buffer:
/// `[0] rms_db, [1] clipping_ratio, [2] f0_hz, [3] f0_confidence,`
/// `[4] f1_hz, [5] f2_hz, [6] f3_hz, [7] formant_confidence`
#[no_mangle]
pub extern "C" fn nola_output_ptr() -> *const f32 {
    unsafe { core::ptr::addr_of!((*STATE.0.get()).out_metrics).cast::<f32>() }
}

/// Returns pointer to FFT magnitude spectrum buffer (`MAX_BINS` = 512 bins).
#[no_mangle]
pub extern "C" fn nola_spectrum_ptr() -> *const f32 {
    unsafe { core::ptr::addr_of!((*STATE.0.get()).spectrum).cast::<f32>() }
}

/// Returns maximum supported frame length in samples.
#[no_mangle]
pub extern "C" fn nola_max_samples() -> usize {
    MAX_SAMPLES
}

#[inline]
fn fast_log10(x: f32) -> f32 {
    if !x.is_finite() || x <= 1e-12 {
        return -12.0;
    }
    let bits = x.to_bits();
    let exp = ((bits >> 23) & 0xFF) as i32 - 127;
    let m = f32::from_bits((bits & 0x007FFFFF) | 0x3F800000);
    // Normalize m into [sqrt(0.5), sqrt(2)] for rapid atanh convergence (<0.001 dB error)
    let (m_adj, e_adj) = if m > core::f32::consts::SQRT_2 {
        (m * 0.5, exp + 1)
    } else {
        (m, exp)
    };
    let y = (m_adj - 1.0) / (m_adj + 1.0);
    let y2 = y * y;
    let ln_m = 2.0 * y * (1.0 + y2 * (0.333_333_34 + y2 * (0.2 + y2 * 0.142_857_15)));
    let ln_x = ln_m + (e_adj as f32) * core::f32::consts::LN_2;
    ln_x * core::f32::consts::LOG10_E
}

#[inline]
fn fast_cos(x: f32) -> f32 {
    if !x.is_finite() {
        return 0.0;
    }
    let two_pi = 2.0 * PI;
    let scaled = (x + PI) / two_pi;
    let mut k = scaled as i32;
    if scaled < (k as f32) {
        k -= 1;
    }
    let mut t = (x - two_pi * (k as f32)).clamp(-PI, PI);
    // Fold |t| into [0, PI/2] for full f32 precision on Taylor series
    let mut sign = 1.0f32;
    if t < 0.0 {
        t = -t;
    }
    if t > core::f32::consts::FRAC_PI_2 {
        t = PI - t;
        sign = -1.0;
    }
    let x2 = t * t;
    let y =
        1.0 - x2 * (0.5 - x2 * (0.041_666_668 - x2 * (0.001_388_888_9 - x2 * 0.000_024_801_587)));
    (sign * y).clamp(-1.0, 1.0)
}

#[inline]
fn fast_sin(x: f32) -> f32 {
    fast_cos(x - 0.5 * PI)
}

#[inline]
fn sqrt_f32(x: f32) -> f32 {
    if !x.is_finite() || x <= 0.0 {
        return 0.0;
    }
    // Use bit-level initial guess + 4 Newton-Raphson iterations for high accuracy
    let bits = (x.to_bits() >> 1) + 0x1FC0_0000;
    let mut g = f32::from_bits(bits);
    if !g.is_finite() || g <= 0.0 {
        g = x;
    }
    for _ in 0..4 {
        g = 0.5 * (g + x / g);
    }
    if g.is_finite() && g >= 0.0 {
        g
    } else {
        0.0
    }
}

/// Computes YIN fundamental frequency F0 (Hz) and confidence in `[0, 1]`.
pub fn compute_yin_f0(samples: &[f32], sample_rate: f32) -> (f32, f32) {
    let n = samples.len();
    if n < 256 || !sample_rate.is_finite() || sample_rate < 4000.0 {
        return (0.0, 0.0);
    }

    let min_tau = ((sample_rate / 420.0) as usize).max(1);
    let max_tau = ((sample_rate / 65.0) as usize).min(n / 2 - 2);
    let limit = max_tau.min(MAX_YIN_LAG - 2);
    if limit <= min_tau + 2 {
        return (0.0, 0.0);
    }

    let window_len = n - max_tau - 1;
    if window_len < 64 {
        return (0.0, 0.0);
    }

    let mut diff = [0.0f32; MAX_YIN_LAG];
    for (tau, slot) in diff.iter_mut().enumerate().take(limit + 1).skip(1) {
        let mut sum = 0.0f32;
        let mut i = 0usize;
        while i < window_len {
            let delta = samples[i] - samples[i + tau];
            sum += delta * delta;
            i += 2;
        }
        *slot = if sum.is_finite() { sum } else { 0.0 };
    }

    let mut cmnd = [1.0f32; MAX_YIN_LAG];
    let mut running = 0.0f32;
    for tau in 1..=limit {
        running += diff[tau];
        cmnd[tau] = if running > 1e-12 && running.is_finite() {
            let v = diff[tau] * (tau as f32) / running;
            if v.is_finite() {
                v
            } else {
                1.0
            }
        } else {
            1.0
        };
    }

    let threshold = 0.16f32;
    let mut best_tau = 0usize;
    let mut best_val = 1.0f32;
    for tau in min_tau..limit {
        let v = cmnd[tau];
        if v < threshold {
            let mut k = tau;
            while k + 1 < limit && cmnd[k + 1] < cmnd[k] {
                k += 1;
            }
            best_tau = k;
            best_val = cmnd[k];
            break;
        }
        if v < best_val {
            best_val = v;
            best_tau = tau;
        }
    }

    if best_tau == 0 || !best_val.is_finite() || best_val > 0.45 {
        return (0.0, 0.0);
    }

    // Parabolic interpolation with safety clamp
    let tau_f = if best_tau > 1 && best_tau + 1 < limit {
        let s0 = cmnd[best_tau - 1];
        let s1 = cmnd[best_tau];
        let s2 = cmnd[best_tau + 1];
        let denom = 2.0 * (2.0 * s1 - s2 - s0);
        if denom.is_finite() && denom.abs() > 1e-6 {
            let shift = ((s2 - s0) / denom).clamp(-1.0, 1.0);
            (best_tau as f32 + shift).max(1.0)
        } else {
            best_tau as f32
        }
    } else {
        best_tau as f32
    };

    let f0 = sample_rate / tau_f;
    let conf = (1.0 - best_val).clamp(0.0, 1.0);
    if !f0.is_finite() || !(65.0..=450.0).contains(&f0) {
        (0.0, 0.0)
    } else {
        (f0, conf)
    }
}

/// Band-aware LPC formant estimation (F1/F2/F3 + confidence) using pre-emphasis,
/// Hamming windowing, and Levinson-Durbin recursion.
fn compute_lpc_formants_with_work(
    samples: &[f32],
    work: &mut [f32; MAX_SAMPLES],
    sample_rate: f32,
) -> (f32, f32, f32, f32) {
    let n = samples.len().min(MAX_SAMPLES);
    if n < 256 || !sample_rate.is_finite() || sample_rate < 4000.0 {
        return (0.0, 0.0, 0.0, 0.0);
    }

    let order = (((sample_rate / 1000.0) as usize) + 2).clamp(10, MAX_LPC_ORDER);
    let nm1 = (n - 1) as f32;
    for i in 0..n {
        let pre = if i == 0 {
            samples[0]
        } else {
            // Moderate 0.50 pre-emphasis preserves low F1 (~300 Hz) on back vowels (/uː/, /o/)
            // while keeping F2/F3 crisp for Levinson-Durbin LPC peak picking.
            samples[i] - 0.50 * samples[i - 1]
        };
        let w = 0.54 - 0.46 * fast_cos(2.0 * PI * (i as f32) / nm1);
        work[i] = pre * w;
    }

    let mut r = [0.0f32; MAX_LPC_ORDER + 1];
    for (k, r_slot) in r.iter_mut().enumerate().take(order + 1) {
        let mut sum = 0.0f32;
        for i in 0..(n - k) {
            sum += work[i] * work[i + k];
        }
        *r_slot = if sum.is_finite() { sum } else { 0.0 };
    }

    if !r[0].is_finite() || r[0] < 1e-7 {
        return (0.0, 0.0, 0.0, 0.0);
    }

    // Levinson-Durbin recursion with strict stability/finiteness checks
    let mut a = [0.0f32; MAX_LPC_ORDER + 1];
    let mut a_prev = [0.0f32; MAX_LPC_ORDER + 1];
    let mut err = r[0];
    a[0] = 1.0;

    for i in 1..=order {
        let mut acc = r[i];
        for j in 1..i {
            acc += a[j] * r[i - j];
        }
        let k_coef = -acc / err;
        if !k_coef.is_finite() || k_coef.abs() >= 0.999 {
            return (0.0, 0.0, 0.0, 0.0);
        }
        a_prev[..=order].copy_from_slice(&a[..=order]);
        a[i] = k_coef;
        for j in 1..i {
            a[j] = a_prev[j] + k_coef * a_prev[i - j];
        }
        err *= 1.0 - k_coef * k_coef;
        if !err.is_finite() || err <= 1e-10 {
            return (0.0, 0.0, 0.0, 0.0);
        }
    }

    let min_hz = 150.0f32;
    let max_hz = (sample_rate * 0.45).min(3800.0);
    let step_hz = 25.0f32;
    let num_pts = ((max_hz - min_hz) / step_hz) as usize;
    if !(12..=200).contains(&num_pts) {
        return (0.0, 0.0, 0.0, 0.0);
    }

    let mut env = [0.0f32; 200];
    for (p, env_slot) in env.iter_mut().enumerate().take(num_pts) {
        let freq = min_hz + (p as f32) * step_hz;
        let omega = 2.0 * PI * freq / sample_rate;
        let mut re = 1.0f32;
        let mut im = 0.0f32;
        for (k, &ak) in a.iter().enumerate().take(order + 1).skip(1) {
            let ang = omega * (k as f32);
            re += ak * fast_cos(ang);
            im -= ak * fast_sin(ang);
        }
        let denom = re * re + im * im;
        let mag = if denom.is_finite() && denom > 1e-9 {
            1.0 / sqrt_f32(denom)
        } else {
            100.0
        };
        *env_slot = if mag.is_finite() { mag } else { 0.0 };
    }

    // Collect local peaks in [200..3700 Hz]
    let mut peak_f = [0.0f32; 28];
    let mut peak_a = [0.0f32; 28];
    let mut peak_n = 0usize;
    for p in 1..(num_pts - 1) {
        if env[p] > env[p - 1] && env[p] >= env[p + 1] {
            let freq = min_hz + (p as f32) * step_hz;
            if (200.0..=3700.0).contains(&freq) && peak_n < 28 {
                peak_f[peak_n] = freq;
                peak_a[peak_n] = env[p];
                peak_n += 1;
            }
        }
    }
    if peak_n < 2 {
        return (0.0, 0.0, 0.0, 0.0);
    }

    // Band-aware lowest-prominent-peak formant selection:
    // Pre-emphasis boosts F2/F3 by ~8-12 dB over F1, so picking the TALLEST peak in [200..1050 Hz]
    // misclassifies back vowels (/uː/, /ʊ/, /o/) by mistaking F2 (~820 Hz) for F1!
    // Instead, find the global spectral peak amplitude and select the LOWEST prominent peak
    // in each acoustic band (falling back to tallest only if no prominent peak passes threshold).
    let mut max_amp = 0.0f32;
    for i in 0..peak_n {
        if peak_a[i] > max_amp {
            max_amp = peak_a[i];
        }
    }
    let thresh = max_amp * 0.08;
    let f3_thresh = max_amp * 0.06;

    let mut f1 = 0.0f32;
    for i in 0..peak_n {
        if (200.0..=950.0).contains(&peak_f[i]) && peak_a[i] >= thresh {
            f1 = peak_f[i];
            break;
        }
    }
    if f1 <= 0.0 {
        let mut f1_amp = -1.0f32;
        for i in 0..peak_n {
            if (200.0..=1050.0).contains(&peak_f[i]) && peak_a[i] > f1_amp {
                f1 = peak_f[i];
                f1_amp = peak_a[i];
            }
        }
    }
    if f1 <= 0.0 {
        return (0.0, 0.0, 0.0, 0.0);
    }

    let f2_min = (f1 + 250.0).max(620.0);
    let mut f2 = 0.0f32;
    for i in 0..peak_n {
        let f = peak_f[i];
        if f >= f2_min && f <= 2850.0 && peak_a[i] >= thresh {
            f2 = f;
            break;
        }
    }
    if f2 <= 0.0 {
        let mut f2_amp = -1.0f32;
        for i in 0..peak_n {
            let f = peak_f[i];
            if f >= f2_min && f <= 2900.0 && peak_a[i] > f2_amp {
                f2 = f;
                f2_amp = peak_a[i];
            }
        }
    }
    if f2 <= 0.0 {
        return (0.0, 0.0, 0.0, 0.0);
    }

    let f3_min = (f2 + 300.0).max(1900.0);
    let mut f3 = 0.0f32;
    for i in 0..peak_n {
        let f = peak_f[i];
        if f >= f3_min && f <= 3700.0 && peak_a[i] >= f3_thresh {
            f3 = f;
            break;
        }
    }
    if f3 <= 0.0 {
        let mut f3_amp = -1.0f32;
        for i in 0..peak_n {
            let f = peak_f[i];
            if f >= f3_min && f <= 3700.0 && peak_a[i] > f3_amp {
                f3 = f;
                f3_amp = peak_a[i];
            }
        }
    }

    let conf = if f3 > 0.0 { 0.85 } else { 0.68 };
    (f1, f2, f3, conf)
}

/// Computes radix-2 Cooley-Tukey FFT magnitude spectrum over first `min(len, 1024)` samples.
fn compute_fft_magnitude(
    samples: &[f32],
    fft_re: &mut [f32; MAX_FFT],
    fft_im: &mut [f32; MAX_FFT],
    spectrum: &mut [f32; MAX_BINS],
) {
    let n = MAX_FFT;
    let copy_len = samples.len().min(n);
    let nm1 = (copy_len.max(2) - 1) as f32;

    for i in 0..n {
        if i < copy_len {
            let w = 0.54 - 0.46 * fast_cos(2.0 * PI * (i as f32) / nm1);
            fft_re[i] = samples[i] * w;
        } else {
            fft_re[i] = 0.0;
        }
        fft_im[i] = 0.0;
    }

    // Bit-reversal permutation
    let mut j = 0usize;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            fft_re.swap(i, j);
            fft_im.swap(i, j);
        }
    }

    let mut len = 2usize;
    while len <= n {
        let half = len >> 1;
        let ang_step = -2.0 * PI / (len as f32);
        let mut i = 0usize;
        while i < n {
            for k in 0..half {
                let ang = ang_step * (k as f32);
                let wr = fast_cos(ang);
                let wi = fast_sin(ang);
                let u_re = fft_re[i + k];
                let u_im = fft_im[i + k];
                let v_re = fft_re[i + k + half] * wr - fft_im[i + k + half] * wi;
                let v_im = fft_re[i + k + half] * wi + fft_im[i + k + half] * wr;
                fft_re[i + k] = u_re + v_re;
                fft_im[i + k] = u_im + v_im;
                fft_re[i + k + half] = u_re - v_re;
                fft_im[i + k + half] = u_im - v_im;
            }
            i += len;
        }
        len <<= 1;
    }

    let norm = 1.0 / (n as f32);
    for (k, spec_slot) in spectrum.iter_mut().enumerate().take(MAX_BINS) {
        let re = fft_re[k];
        let im = fft_im[k];
        let mag = sqrt_f32(re * re + im * im) * norm;
        *spec_slot = if mag.is_finite() { mag } else { 0.0 };
    }
}

/// Runs full real-time acoustic analysis on `input[..len]`.
/// Returns:
/// - `0`: success
/// - `-1`: invalid length (< 128) or sample rate (non-finite or outside [4000, 192000])
/// - `-2`: non-finite sample (`NaN` or `Infinity`) detected; outputs zeroed safely
#[no_mangle]
pub extern "C" fn nola_analyze_frame(len: usize, sample_rate: f32) -> i32 {
    let state = unsafe { &mut *STATE.0.get() };

    let clamped = len.min(MAX_SAMPLES);
    if clamped < MIN_SAMPLES
        || !sample_rate.is_finite()
        || !(4000.0..=192_000.0).contains(&sample_rate)
    {
        state.clear_outputs();
        return -1;
    }

    // Strict input sanitization pass: reject NaN/Inf, flush denormals, clamp magnitude
    let mut sum_sq = 0.0f32;
    let mut clipped = 0usize;
    for i in 0..clamped {
        let raw = state.input[i];
        if !raw.is_finite() {
            state.clear_outputs();
            return -2;
        }
        let clean = if raw.abs() < 1e-18 {
            0.0
        } else {
            raw.clamp(-10.0, 10.0)
        };
        state.input[i] = clean;
        sum_sq += clean * clean;
        if clean.abs() >= 0.985 {
            clipped += 1;
        }
    }

    let rms = sqrt_f32(sum_sq / (clamped as f32));
    let rms_db = (20.0 * fast_log10(rms.max(1e-6))).clamp(-120.0, 20.0);
    let clip_ratio = ((clipped as f32) / (clamped as f32)).clamp(0.0, 1.0);

    let (f0, f0_conf, f1, f2, f3, f_conf) = if rms_db > -48.0 {
        let slice = &state.input[..clamped];
        let (p, pc) = compute_yin_f0(slice, sample_rate);
        let (v1, v2, v3, fc) = if pc >= 0.35 || rms_db > -38.0 {
            compute_lpc_formants_with_work(slice, &mut state.work, sample_rate)
        } else {
            (0.0, 0.0, 0.0, 0.0)
        };
        (p, pc, v1, v2, v3, fc)
    } else {
        (0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
    };

    compute_fft_magnitude(
        &state.input[..clamped],
        &mut state.fft_re,
        &mut state.fft_im,
        &mut state.spectrum,
    );

    state.out_metrics = [
        if rms_db.is_finite() { rms_db } else { -120.0 },
        clip_ratio,
        if f0.is_finite() { f0 } else { 0.0 },
        if f0_conf.is_finite() { f0_conf } else { 0.0 },
        if f1.is_finite() { f1 } else { 0.0 },
        if f2.is_finite() { f2 } else { 0.0 },
        if f3.is_finite() { f3 } else { 0.0 },
        if f_conf.is_finite() { f_conf } else { 0.0 },
    ];
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static TEST_LOCK: Mutex<()> = Mutex::new(());

    fn run_frame(samples: &[f32], sr: f32) -> (i32, [f32; 8], Vec<f32>) {
        let _g = TEST_LOCK.lock().unwrap();
        let in_ptr = nola_input_ptr();
        unsafe {
            let n = samples.len().min(MAX_SAMPLES);
            for (i, &s) in samples.iter().take(n).enumerate() {
                *in_ptr.add(i) = s;
            }
        }
        let rc = nola_analyze_frame(samples.len(), sr);
        let out_ptr = nola_output_ptr();
        let spec_ptr = nola_spectrum_ptr();
        let mut out = [0.0f32; 8];
        let mut spec = vec![0.0f32; MAX_BINS];
        unsafe {
            for (i, slot) in out.iter_mut().enumerate() {
                *slot = *out_ptr.add(i);
            }
            for (i, slot) in spec.iter_mut().enumerate().take(MAX_BINS) {
                *slot = *spec_ptr.add(i);
            }
        }
        (rc, out, spec)
    }

    #[test]
    fn rejects_invalid_sample_rates_and_short_buffers() {
        let buf = [0.1f32; 512];
        assert_eq!(run_frame(&buf[..64], 16000.0).0, -1);
        assert_eq!(run_frame(&buf, f32::NAN).0, -1);
        assert_eq!(run_frame(&buf, f32::INFINITY).0, -1);
        assert_eq!(run_frame(&buf, 1000.0).0, -1);
        assert_eq!(run_frame(&buf, 500_000.0).0, -1);
    }

    #[test]
    fn rejects_nan_and_infinity_samples_and_clears_outputs() {
        let mut buf = [0.2f32; 512];
        buf[12] = f32::NAN;
        let (rc, out, spec) = run_frame(&buf, 16000.0);
        assert_eq!(rc, -2);
        assert!(out.iter().all(|v| *v == 0.0));
        assert!(spec.iter().all(|v| *v == 0.0));

        buf[12] = f32::NEG_INFINITY;
        assert_eq!(run_frame(&buf, 16000.0).0, -2);
    }

    #[test]
    fn handles_silence_and_denormals_cleanly() {
        let silence = [0.0f32; 1024];
        let (rc, out, spec) = run_frame(&silence, 16000.0);
        assert_eq!(rc, 0);
        assert!(out[0] <= -119.0);
        assert_eq!(out[2], 0.0); // no F0
        assert_eq!(out[4], 0.0); // no F1
        assert!(out.iter().all(|v| v.is_finite()));
        assert!(spec.iter().all(|v| v.is_finite()));

        let denorm = [1e-40f32; 1024];
        let (rc2, out2, _) = run_frame(&denorm, 16000.0);
        assert_eq!(rc2, 0);
        assert!(out2.iter().all(|v| v.is_finite()));
    }

    #[test]
    fn tracks_accuracy_of_log10_and_trig() {
        for &x in &[0.001f32, 0.01, 0.1, 0.5, 1.0, 2.5, 10.0] {
            let err = (fast_log10(x) - x.log10()).abs();
            assert!(err < 0.002, "log10 err too large for {x}: {err}");
        }
        for i in -40..=40 {
            let x = (i as f32) * 0.25;
            assert!((fast_cos(x) - x.cos()).abs() < 0.003);
            assert!((fast_sin(x) - x.sin()).abs() < 0.003);
        }
    }

    #[test]
    fn tracks_pitch_and_high_low_vowels_at_16khz_and_48khz() {
        let sine_16k: Vec<f32> = (0..2048)
            .map(|i| 0.4 * (2.0 * PI * 196.0 * (i as f32) / 16000.0).sin())
            .collect();
        let (rc, out, spec) = run_frame(&sine_16k, 16000.0);
        assert_eq!(rc, 0);
        assert!((out[2] - 196.0).abs() < 4.0, "F0 16kHz got {}", out[2]);
        assert!(out[0] > -12.0 && out[0] < -9.0, "RMS dB got {}", out[0]);
        // FFT peak should land near bin 196 * 1024 / 16000 = 12.5 -> bin 12 or 13
        let (peak_bin, _) = spec
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .unwrap();
        assert!((11..=14).contains(&peak_bin), "FFT peak bin got {peak_bin}");

        let sine_48k: Vec<f32> = (0..4096)
            .map(|i| 0.4 * (2.0 * PI * 110.0 * (i as f32) / 48000.0).sin())
            .collect();
        let (rc48, out48, _) = run_frame(&sine_48k, 48000.0);
        assert_eq!(rc48, 0);
        assert!(
            (out48[2] - 110.0).abs() < 4.0,
            "F0 48kHz low male got {}",
            out48[2]
        );
    }

    #[test]
    fn estimates_distinct_formants_for_i_a_and_back_vowel_u() {
        let synth = |f0: f32, f1: f32, f2: f32, f3: f32| -> Vec<f32> {
            (0..2048)
                .map(|n| {
                    let t = (n as f32) / 16000.0;
                    let mut v = 0.0f32;
                    for h in 1..=30 {
                        let fh = (h as f32) * f0;
                        if fh > 7360.0 {
                            break;
                        }
                        let g1 = (-((fh - f1).powi(2)) / (2.0 * 65.0f32.powi(2))).exp();
                        let g2 = (-((fh - f2).powi(2)) / (2.0 * 95.0f32.powi(2))).exp();
                        let g3 = (-((fh - f3).powi(2)) / (2.0 * 130.0f32.powi(2))).exp();
                        v += (0.01 + g1 + 0.85 * g2 + 0.5 * g3) * (2.0 * PI * fh * t).sin();
                    }
                    v * 0.14
                })
                .collect()
        };
        let (_, oi, _) = run_frame(&synth(140.0, 300.0, 2280.0, 3000.0), 16000.0);
        let (_, oa, _) = run_frame(&synth(140.0, 740.0, 1280.0, 2500.0), 16000.0);
        let (_, ou, _) = run_frame(&synth(140.0, 320.0, 820.0, 2240.0), 16000.0);
        assert!(oi[4] > 200.0 && oi[4] < 420.0 && oi[5] > 1900.0, "/i/ got F1={} F2={}", oi[4], oi[5]);
        assert!(oa[4] > 600.0 && oa[5] < 1600.0, "/a/ got F1={} F2={}", oa[4], oa[5]);
        assert!(ou[4] > 200.0 && ou[4] < 450.0 && ou[5] > 650.0 && ou[5] < 1050.0, "/u/ got F1={} F2={} F3={}", ou[4], ou[5], ou[6]);
        assert!(oa[4] - oi[4] > 300.0);
        assert!(oi[5] - oa[5] > 600.0);
    }

    #[test]
    fn handles_clipped_and_extreme_values_without_overflow() {
        let clipped: Vec<f32> = (0..1024).map(|i| 25.0 * (i as f32 * 0.1).sin()).collect();
        let (rc, out, spec) = run_frame(&clipped, 16000.0);
        assert_eq!(rc, 0);
        assert!(out[1] > 0.9);
        assert!(out.iter().all(|v| v.is_finite()));
        assert!(spec.iter().all(|v| v.is_finite()));
    }
}
