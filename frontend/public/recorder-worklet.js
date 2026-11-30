// Ham Float32 PCM alyar (islenmedik). Her 1024 kadrda bir bolek iberyar: {ch: Float32Array[], peak, sumSq, clip}.
const CLIP = Math.pow(10, -0.5 / 20); // -0,5 dBFS
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 1024;
    this.fill = 0;
    this.buf = null;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const n = input[0].length;
    if (!this.buf || this.buf.length !== input.length) {
      this.buf = input.map(() => new Float32Array(this.size));
      this.fill = 0;
    }
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < input.length; c++) this.buf[c][this.fill] = input[c][i];
      this.fill++;
      if (this.fill === this.size) {
        let peak = 0, sumSq = 0, clip = 0;
        for (let c = 0; c < this.buf.length; c++) {
          const b = this.buf[c];
          for (let k = 0; k < this.size; k++) {
            const a = Math.abs(b[k]);
            if (a > peak) peak = a;
            if (a >= CLIP) clip++;
            sumSq += b[k] * b[k];
          }
        }
        const ch = this.buf;
        this.port.postMessage({ ch, peak, sumSq: sumSq / this.buf.length, clip }, ch.map((b) => b.buffer));
        this.buf = input.map(() => new Float32Array(this.size));
        this.fill = 0;
      }
    }
    return true;
  }
}
registerProcessor("recorder-processor", RecorderProcessor);
