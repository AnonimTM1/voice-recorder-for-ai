import { create } from "zustand";
import { api, ApiError, type LongDetail, type LongMarker } from "./api";
import { engine } from "../audio/engine";
import { encodeWav, type BitDepth } from "../audio/wav";
import { useSettings } from "../audio/mic";
import { useUI } from "../store";
import { useLong } from "./longStore";

/** Uzyn ýazgy dolandyryjysy: ekrandan aýry ýaşaýar (başga ekrana geçende ýazgy kesilmeýär). */
export type Phase = "idle" | "recording" | "paused" | "finishing";
interface RecState {
  phase: Phase; recId: number | null; sec: number; peaks: number[]; markers: LongMarker[]; paraMarks: { p: number; t: number }[];
  para: number; pending: number; error: string | null; sampleRate: number;
}
export const PEAK_STEP = 0.25;

export const useRec = create<RecState>(() => ({ phase: "idle", recId: null, sec: 0, peaks: [], markers: [], paraMarks: [], para: 0, pending: 0, error: null, sampleRate: 0 }));
const set = useRec.setState, get = useRec.getState;

let baseFrames = 0;         // diske ýazylan (başda bar bolan) kadrlar
let uploadOffset = 0;       // indiki bölegiň offset-i
let queue: { offset: number; body: ArrayBuffer }[] = [];
let uploading = false;
let drained: (() => void)[] = [];
let timer: number | undefined;
let bits: BitDepth = "16";
let acc = 0, accFrames = 0;
let unsubBlock: (() => void) | null = null, unsubLost: (() => void) | null = null;
let saveT: number | undefined;

const toast = (t: string, k: "good" | "warn" | "bad" | "info" = "info") => useUI.getState().toast(t, k);

async function pump() {
  if (uploading) return;
  uploading = true;
  while (queue.length) {
    const job = queue[0];
    const id = get().recId;
    if (id == null) { queue = []; break; }
    try {
      await api.postBytes(`/api/long/${id}/chunk?offset=${job.offset}`, job.body);
      queue.shift();
      set({ pending: queue.length, error: null });
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) { set({ error: "Ýazgy diske ýazylmady: " + e.message }); queue = []; break; }
      set({ error: "Backend bilen aragatnaşyk ýok — bölekler ýadyňyzda saklanýar, gaýtadan synanyşylýar…" });
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  uploading = false;
  if (!queue.length) { drained.forEach((f) => f()); drained = []; }
}
const whenDrained = () => new Promise<void>((res) => { if (!queue.length && !uploading) res(); else drained.push(res); });

function onChunk(ch: Float32Array[], frames: number) {
  const body = encodeWav(ch, engine.sampleRate, bits).slice(44);
  queue.push({ offset: uploadOffset, body });
  uploadOffset += frames;
  set({ pending: queue.length });
  void pump();
}

function saveMarks() {
  window.clearTimeout(saveT);
  saveT = window.setTimeout(() => {
    const s = get();
    if (s.recId != null) void api.put(`/api/long/${s.recId}/markers`, { markers: s.markers, para_marks: s.paraMarks }).catch(() => {});
  }, 400);
}

function tickState() {
  const sr = engine.sampleRate || get().sampleRate || 1;
  set({ sec: (baseFrames + engine.streamFrames) / sr });
}

export const tc = (s: number) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(Math.floor(s % 60)).padStart(2, "0");

export const rec = {
  async start(d: LongDetail, resume: boolean): Promise<boolean> {
    if (get().phase !== "idle") return false;
    const st = useSettings.getState().s;
    if (!engine.isOpen || !st) { toast("Mikrofon birikdirilmedik: ilki mikrofony birikdiriň", "bad"); return false; }
    bits = st.bit_depth;
    const sr = engine.sampleRate;
    try {
      const r = await api.post<{ frames: number; resumed: boolean }>(`/api/long/${d.id}/start`, { sample_rate: sr, channels: st.channels, bit_depth: st.bit_depth, resume });
      baseFrames = r.frames; uploadOffset = r.frames;
      let peaks: number[] = [];
      if (r.frames > 0) {
        const p = await api.get<{ peaks: number[] }>(`/api/long/${d.id}/peaks?n=${Math.max(8, Math.round(r.frames / sr / PEAK_STEP))}`);
        peaks = p.peaks;
      }
      const pm = r.resumed ? d.para_marks : [{ p: get().para, t: 0 }];
      set({ phase: "recording", recId: d.id, sec: r.frames / sr, peaks, markers: r.resumed ? d.marker_list : [], paraMarks: pm, para: r.resumed && pm.length ? pm[pm.length - 1].p : get().para, error: null, sampleRate: sr, pending: 0 });
    } catch (e) { toast((e as Error).message, "bad"); return false; }
    queue = []; acc = 0; accFrames = 0;
    engine.startStream(onChunk, 5);
    unsubBlock = engine.onBlock((_r, peak) => {
      if (engine.streamPaused) return;
      acc = Math.max(acc, peak); accFrames += 1024;
      if (accFrames >= PEAK_STEP * engine.sampleRate) { set({ peaks: [...get().peaks, acc] }); acc = 0; accFrames = 0; }
    });
    unsubLost = engine.onLost(() => {
      if (get().phase === "recording") { engine.pauseStream(); set({ phase: "paused" }); toast("Mikrofon kesildi. Şu wagta çenli ýazylan ses diskde saklandy; mikrofony birikdirip Space bilen dowam ediň", "bad"); }
    });
    timer = window.setInterval(tickState, 100);
    return true;
  },
  pause() { if (get().phase !== "recording") return; engine.pauseStream(); set({ phase: "paused" }); },
  resume() {
    if (get().phase !== "paused") return;
    if (!engine.isOpen) { toast("Mikrofon birikdirilmedik", "bad"); return; }
    engine.resumeStream(); set({ phase: "recording" });
  },
  setPara(p: number) {
    const s = get();
    if (p === s.para) return;
    set({ para: p });
    if (s.phase === "recording" || s.phase === "paused") { set({ paraMarks: [...s.paraMarks, { p, t: s.sec }] }); saveMarks(); }
  },
  addMarker(again: boolean) {
    const s = get();
    if (s.phase === "idle") return;
    const n = s.markers.filter((x) => x.kind === "m").length + 1;
    const m: LongMarker = { id: Date.now(), t: s.sec, kind: again ? "again" : "m", label: again ? `Täzeden okaldy · ${tc(s.sec)}` : `M${n} · ${tc(s.sec)}` };
    set({ markers: [...s.markers, m] });
    saveMarks();
    toast(again ? "«Soňky sözlemi täzeden okadym» belligi goýuldy" : "Marker goşuldy", again ? "warn" : "good");
  },
  async finish(): Promise<LongDetail | null> {
    const s = get();
    if (s.phase === "idle" || s.recId == null) return null;
    set({ phase: "finishing" });
    window.clearInterval(timer); unsubBlock?.(); unsubLost?.();
    engine.endStream();
    await whenDrained();
    const id = s.recId;
    try {
      const d = await api.post<LongDetail>(`/api/long/${id}/finish`, { markers: get().markers, para_marks: get().paraMarks });
      set({ phase: "idle", recId: null, error: null });
      void useLong.getState().fetch();
      return d;
    } catch (e) { toast((e as Error).message, "bad"); set({ phase: "paused" }); return null; }
  },
};

window.addEventListener("beforeunload", (e) => { if (get().phase === "recording" || get().phase === "paused") { e.preventDefault(); e.returnValue = ""; } });
