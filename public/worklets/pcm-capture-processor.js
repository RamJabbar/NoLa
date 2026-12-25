/**
 * NoLa AudioWorkletProcessor — Low-overhead local PCM capture.
 * Downsamples incoming hardware audio (e.g. 48 kHz / 44.1 kHz) to 16 kHz mono
 * Float32 frames of 512 samples off the main thread. Zero audio ever leaves the device.
 */
class NolaPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.targetRate = (options?.processorOptions?.targetSampleRate) || 16000;
    this.frameSize = (options?.processorOptions?.frameSize) || 512;
    this.ratio = sampleRate / this.targetRate;
    if (!Number.isFinite(this.ratio) || this.ratio <= 0) this.ratio = 1;
    this.accum = new Float32Array(this.frameSize);
    this.accumIndex = 0;
    this.phase = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) return true;
    const ch = input[0];

    // Linear decimation to targetRate with non-finite sample guard
    while (this.phase < ch.length) {
      const idx = Math.floor(this.phase);
      const frac = this.phase - idx;
      const raw0 = ch[idx];
      const raw1 = ch[Math.min(idx + 1, ch.length - 1)];
      const s0 = Number.isFinite(raw0) ? raw0 : 0;
      const s1 = Number.isFinite(raw1) ? raw1 : s0;
      this.accum[this.accumIndex++] = s0 + (s1 - s0) * frac;

      if (this.accumIndex >= this.frameSize) {
        const frame = this.accum.slice();
        this.port.postMessage(frame.buffer, [frame.buffer]);
        this.accumIndex = 0;
      }
      this.phase += this.ratio;
    }
    this.phase -= ch.length;
    return true;
  }
}

registerProcessor('nola-pcm-capture', NolaPcmCaptureProcessor);
