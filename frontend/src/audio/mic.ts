import { create } from "zustand";
import { api, type AppSettings } from "../lib/api";
import { useUI } from "../store";
import { engine, type Captured } from "./engine";
import { encodeWav } from "./wav";

/* ---------- Ayarlar (backend Settings tablosy) ---------- */
interface SettingsStore {
  s: AppSettings | null;
  error: string | null;
  load: () => Promise<void>;
  patch: (p: Partial<AppSettings>) => void;
}
let saveTimer: number | undefined;
let pending: Partial<AppSettings> = {};

export const useSettings = create<SettingsStore>((set, get) => ({
  s: null,
  error: null,
  load: async () => {
    try {
      await api.post("/api/project/ensure-default");
      set({ s: await api.get<AppSettings>("/api/settings"), error: null });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },
  /** Üýtgeşmeler derrew ulanylýar (optimistik), 300 ms soň backend-e ýazylýar. */
  patch: (p) => {
    const cur = get().s;
    if (cur) set({ s: { ...cur, ...p } });
    pending = { ...pending, ...p };
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      const body = pending;
      pending = {};
      try {
        const saved = await api.put<AppSettings>("/api/settings", body);
        // arada täze üýtgeşme bolan bolsa, ony ýok etme
        set({ s: { ...saved, ...pending }, error: null });
      } catch (e) { useUI.getState().toast("Ayar saklanmady: " + (e as Error).message, "bad"); }
    }, 300);
  },
}));

/* ---------- Canly dereje (aýratyn store: diňe şuňa abuna bolanlar täzelenýär) ---------- */
export const useLevel = create<{ rmsDb: number; peakDb: number; clipEvents: number }>(() => ({ rmsDb: -120, peakDb: -120, clipEvents: 0 }));

/* ---------- Mikrofon ýagdaýy ---------- */
export type MicStatus = "idle" | "opening" | "live" | "lost" | "none" | "denied" | "error";
interface MicStore {
  status: MicStatus;
  devices: MediaDeviceInfo[];
  label: string;
  rate: number;
  processing: { echoCancellation?: boolean; noiseSuppression?: boolean; autoGainControl?: boolean };
  error: string;
  lostInfo: { label: string; saved?: string } | null;
  init: () => Promise<void>;
  reopen: () => Promise<void>;
  refreshDevices: () => Promise<void>;
}

let started = false;

export const useMic = create<MicStore>((set, get) => ({
  status: "idle",
  devices: [],
  label: "",
  rate: 0,
  processing: {},
  error: "",
  lostInfo: null,

  refreshDevices: async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    set({ devices: all.filter((d) => d.kind === "audioinput" && d.deviceId !== "communications") });
  },

  reopen: async () => {
    const st = useSettings.getState().s;
    if (!st) return;
    set({ status: "opening", error: "" });
    const open = (deviceId: string) => engine.open({ deviceId, sampleRate: st.sample_rate, channels: st.channels, gainDb: st.input_gain_db });
    try {
      try { await open(st.device_id); }
      catch (e) {
        // saýlanan enjam ýok bolsa, başga enjam bilen synanyş
        if (st.device_id && (e as DOMException).name === "OverconstrainedError") await open("");
        else throw e;
      }
      engine.setMonitor(st.monitor, st.monitor_vol);
      engine.resetClip();
      await get().refreshDevices();
      set({ status: "live", label: engine.deviceLabel, rate: engine.sampleRate, processing: engine.trackSettings ?? {}, lostInfo: null });
    } catch (e) {
      const name = (e as DOMException).name;
      const status: MicStatus = name === "NotAllowedError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" ? "none" : "error";
      set({ status, error: (e as Error).message, label: "" });
    }
  },

  init: async () => {
    if (started) return;
    started = true;
    await useSettings.getState().load();
    if (!useSettings.getState().s) { started = false; return; }

    // HTTP bilen LAN adresinden açylanda brauzer mikrofony bermeýär (navigator.mediaDevices ýok): diňe görmek mümkin
    if (!navigator.mediaDevices) {
      set({ status: "error", error: "Mikrofon diňe localhost ýa-da HTTPS arkaly işleýär" });
      return;
    }

    engine.onLevel((l) => useLevel.setState(l));
    engine.onLost(async (partial: Captured | null) => {
      const label = get().label;
      let saved: string | undefined;
      if (partial && partial.channels[0].length > 0) {
        try {
          const st = useSettings.getState().s!;
          const r = await api.postBytes<{ file: string }>("/api/recordings/recover", encodeWav(partial.channels, partial.sampleRate, st.bit_depth));
          saved = r.file;
        } catch { /* */ }
      }
      useLevel.setState({ rmsDb: -120, peakDb: -120 });
      set({ status: "lost", lostInfo: { label, saved } });
      useUI.getState().toast(saved ? `Mikrofon kesildi. Ýazgy trash/${saved} diýip saklandy` : "Mikrofon kesildi", "bad");
    });

    navigator.mediaDevices.addEventListener("devicechange", async () => {
      await get().refreshDevices();
      const { status } = get();
      if (status === "lost" || status === "none") await get().reopen();
    });
    await get().reopen();
  },
}));

/** Ayar üýtgände motory täzeläp / täzeden açýar. */
let prev: Pick<AppSettings, "device_id" | "sample_rate" | "channels"> | null = null;
useSettings.subscribe((state) => {
  const s = state.s;
  if (!s) return;
  if (engine.isOpen) {
    engine.setGainDb(s.input_gain_db);
    engine.setMonitor(s.monitor, s.monitor_vol);
  }
  const cur = { device_id: s.device_id, sample_rate: s.sample_rate, channels: s.channels };
  if (prev && (prev.device_id !== cur.device_id || prev.sample_rate !== cur.sample_rate || prev.channels !== cur.channels)) {
    void useMic.getState().reopen();
  }
  prev = cur;
});
