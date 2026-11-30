import { toDb } from "./wav";

export interface OpenOpts { deviceId?: string; sampleRate: number; channels: number; gainDb: number }
export interface Level { rmsDb: number; peakDb: number; clipEvents: number }
export interface Captured { channels: Float32Array[]; sampleRate: number }

/**
 * Mikrofon motory: getUserMedia (echo/noise/AGC ÖÇÜK) → GainNode → AudioWorklet (ham Float32 PCM).
 * MediaRecorder ulanylmaýar. Dereje ~30 fps ölçelýär.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  stream: MediaStream | null = null;
  private gain: GainNode | null = null;
  private node: AudioWorkletNode | null = null;
  private mon: GainNode | null = null;
  private capturing = false;
  private chunks: Float32Array[][] = [];
  private lastTs = 0;
  private accSq = 0;
  private accN = 0;
  private accPeak = 0;
  private blockLen = 1024;
  clipEvents = 0;
  private inClip = false;
  trackSettings: MediaTrackSettings | null = null;
  deviceLabel = "";

  private levelCbs = new Set<(l: Level) => void>();
  private lostCbs = new Set<(partial: Captured | null) => void>();
  private blockCbs = new Set<(rmsDb: number, peak: number) => void>();
  onLevel(cb: (l: Level) => void) { this.levelCbs.add(cb); return () => { this.levelCbs.delete(cb); }; }
  onLost(cb: (p: Captured | null) => void) { this.lostCbs.add(cb); return () => { this.lostCbs.delete(cb); }; }
  onBlock(cb: (rmsDb: number, peak: number) => void) { this.blockCbs.add(cb); return () => { this.blockCbs.delete(cb); }; }

  get isOpen() { return !!this.ctx; }
  get sampleRate() { return this.ctx?.sampleRate ?? 0; }
  get isCapturing() { return this.capturing; }

  async open(o: OpenOpts) {
    this.close();
    const audio: MediaTrackConstraints = {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      channelCount: o.channels, sampleRate: { ideal: o.sampleRate },
    };
    if (o.deviceId) audio.deviceId = { exact: o.deviceId };
    this.stream = await navigator.mediaDevices.getUserMedia({ audio });
    const track = this.stream.getAudioTracks()[0];
    this.trackSettings = track.getSettings();
    this.deviceLabel = track.label;
    track.addEventListener("ended", () => this.handleLost());
    this.ctx = new AudioContext({ sampleRate: o.sampleRate, latencyHint: "interactive" });
    await this.ctx.audioWorklet.addModule("/recorder-worklet.js");
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.gain = this.ctx.createGain();
    this.gain.gain.value = Math.pow(10, o.gainDb / 20);
    this.node = new AudioWorkletNode(this.ctx, "recorder-processor", { numberOfInputs: 1, numberOfOutputs: 0, channelCount: o.channels, channelCountMode: "explicit" });
    this.node.port.onmessage = (e) => this.handleBlock(e.data);
    this.mon = this.ctx.createGain();
    this.mon.gain.value = 0;
    src.connect(this.gain);
    this.gain.connect(this.node);
    this.gain.connect(this.mon);
    this.mon.connect(this.ctx.destination);
    if (this.ctx.state === "suspended") await this.ctx.resume();
  }

  private handleBlock(d: { ch: Float32Array[]; peak: number; sumSq: number; clip: number }) {
    if (this.capturing) this.chunks.push(d.ch);
    if (d.clip > 0) { if (!this.inClip) this.clipEvents++; this.inClip = true; } else this.inClip = false;
    this.blockLen = d.ch[0].length;
    this.accSq += d.sumSq; this.accN++; this.accPeak = Math.max(this.accPeak, d.peak);
    if (this.blockCbs.size) {
      const r = toDb(Math.sqrt(d.sumSq / this.blockLen));
      this.blockCbs.forEach((cb) => cb(r, d.peak));
    }
    const now = performance.now();
    if (now - this.lastTs >= 33) {
      const rms = toDb(Math.sqrt(this.accSq / this.accN / this.blockLen));
      const l = { rmsDb: rms, peakDb: toDb(this.accPeak), clipEvents: this.clipEvents };
      this.accSq = 0; this.accN = 0; this.accPeak = 0; this.lastTs = now;
      this.levelCbs.forEach((cb) => cb(l));
    }
  }

  setGainDb(db: number) { if (this.gain && this.ctx) this.gain.gain.setTargetAtTime(Math.pow(10, db / 20), this.ctx.currentTime, 0.01); }
  setMonitor(on: boolean, vol: number) { if (this.mon && this.ctx) this.mon.gain.setTargetAtTime(on ? vol / 100 : 0, this.ctx.currentTime, 0.02); }
  resetClip() { this.clipEvents = 0; this.inClip = false; }

  startCapture() { this.chunks = []; this.capturing = true; }
  stopCapture(): Captured {
    this.capturing = false;
    return this.collect();
  }
  private collect(): Captured {
    const nch = this.chunks[0]?.length ?? 1;
    const total = this.chunks.reduce((s, c) => s + c[0].length, 0);
    const out = Array.from({ length: nch }, () => new Float32Array(total));
    let o = 0;
    for (const c of this.chunks) { for (let k = 0; k < nch; k++) out[k].set(c[k], o); o += c[0].length; }
    this.chunks = [];
    return { channels: out, sampleRate: this.sampleRate };
  }

  /** Mikrofon kesilende: ýazga alynýan bolsa şu wagta çenli ýazylan sesi halas edýär. */
  private handleLost() {
    let partial: Captured | null = null;
    if (this.capturing) { partial = this.collect(); this.capturing = false; }
    const cbs = [...this.lostCbs];
    this.close();
    cbs.forEach((cb) => cb(partial));
  }

  close() {
    try { this.node?.port.close(); } catch { /* */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = null; this.stream = null; this.gain = null; this.node = null; this.mon = null;
    this.capturing = false;
  }
}

export const engine = new AudioEngine();
