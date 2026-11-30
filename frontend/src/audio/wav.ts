export type BitDepth = "16" | "24" | "32f";

/** Float32 kanallaryny (mono/stereo) WAV baýtlaryna öwürýär. 16/24 bit PCM, ýa-da 32 bit float. */
export function encodeWav(channels: Float32Array[], sampleRate: number, bits: BitDepth = "16"): ArrayBuffer {
  const nch = channels.length;
  const frames = channels[0]?.length ?? 0;
  const bytes = bits === "16" ? 2 : bits === "24" ? 3 : 4;
  const dataLen = frames * nch * bytes;
  const buf = new ArrayBuffer(44 + dataLen);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + dataLen, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, bits === "32f" ? 3 : 1, true); // 1 = PCM, 3 = IEEE float
  v.setUint16(22, nch, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * nch * bytes, true);
  v.setUint16(32, nch * bytes, true);
  v.setUint16(34, bytes * 8, true);
  str(36, "data"); v.setUint32(40, dataLen, true);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      const x = Math.max(-1, Math.min(1, channels[c][i]));
      if (bits === "16") { v.setInt16(o, Math.round(x < 0 ? x * 0x8000 : x * 0x7fff), true); o += 2; }
      else if (bits === "24") {
        const s = Math.round(x < 0 ? x * 0x800000 : x * 0x7fffff);
        v.setUint8(o, s & 255); v.setUint8(o + 1, (s >> 8) & 255); v.setUint8(o + 2, (s >> 16) & 255); o += 3;
      } else { v.setFloat32(o, channels[c][i], true); o += 4; }
    }
  }
  return buf;
}

export const toDb = (x: number) => (x <= 1e-9 ? -120 : 20 * Math.log10(x));

export function rmsDb(channels: Float32Array[], skipFrames = 0): number {
  let s = 0, n = 0;
  for (const ch of channels) for (let i = skipFrames; i < ch.length; i++) { s += ch[i] * ch[i]; n++; }
  return n ? toDb(Math.sqrt(s / n)) : -120;
}

export function peaksOf(ch: Float32Array, bins: number): number[] {
  const out: number[] = [];
  const step = Math.max(1, Math.floor(ch.length / bins));
  for (let b = 0; b < bins; b++) {
    let m = 0;
    for (let i = b * step; i < Math.min(ch.length, (b + 1) * step); i++) m = Math.max(m, Math.abs(ch[i]));
    out.push(m);
  }
  return out;
}
