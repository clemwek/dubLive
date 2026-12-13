/**
 * AudioWorkletProcessor that downsamples incoming audio from the AudioContext's
 * native sampleRate (e.g. 24 kHz or 48 kHz) to 16 kHz mono 16-bit signed PCM,
 * emitting 100ms chunks (1600 samples = 3200 bytes).
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._chunkSize = 1600; // 100ms at 16 kHz
    this._outBuffer = new Int16Array(this._chunkSize);
    this._outOffset = 0;
    this._sumSq = 0;
    this._ratio = sampleRate / this._targetRate;
    this._resamplePos = 0;
    this._prevSample = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) {
      return true;
    }

    const ch0 = input[0];
    const ch1 = input.length > 1 ? input[1] : null;
    const len = ch0.length;

    // Mix down to mono
    const mono = new Float32Array(len);
    if (ch1) {
      for (let i = 0; i < len; i++) {
        mono[i] = (ch0[i] + ch1[i]) * 0.5;
      }
    } else {
      mono.set(ch0);
    }

    // Linear-interpolation resampling from `sampleRate` to 16,000 Hz
    let pos = this._resamplePos;
    while (pos < len) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = idx === 0 && pos < 1 ? this._prevSample : mono[idx];
      const s1 = idx + 1 < len ? mono[idx + 1] : mono[len - 1];
      const sample = s0 + (s1 - s0) * frac;

      const clamped = Math.max(-1, Math.min(1, sample));
      this._sumSq += clamped * clamped;
      this._outBuffer[this._outOffset++] =
        clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      if (this._outOffset >= this._chunkSize) {
        const rms = Math.sqrt(this._sumSq / this._chunkSize);
        const pcm = this._outBuffer.buffer;
        this.port.postMessage({ pcm, rms }, [pcm]);
        this._outBuffer = new Int16Array(this._chunkSize);
        this._outOffset = 0;
        this._sumSq = 0;
      }

      pos += this._ratio;
    }

    this._resamplePos = pos - len;
    this._prevSample = mono[len - 1];

    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
