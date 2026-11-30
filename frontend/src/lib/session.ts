import { create } from "zustand";

/** Ýazgy seansy: localStorage-da saklanýar; 45 min hereketsizlikden soň täze seans başlaýar. */
const KEY = "ses-yazgy-session";
const IDLE_MS = 45 * 60 * 1000;

export interface RecentItem { id: string; d: string; s: "good" | "warn"; txt: string }
interface SessionState {
  start: number; last: number; acc: number; wrn: number; skp: number; seconds: number; recent: RecentItem[];
  add: (kind: "acc" | "wrn" | "skp", seconds?: number, item?: RecentItem) => void;
}

const fresh = () => ({ start: Date.now(), last: Date.now(), acc: 0, wrn: 0, skp: 0, seconds: 0, recent: [] as RecentItem[] });
function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "");
    if (v && Date.now() - v.last < IDLE_MS) return v;
  } catch { /* */ }
  return fresh();
}

export const useSession = create<SessionState>((set, get) => ({
  ...load(),
  add: (kind, seconds = 0, item) => {
    const cur = get();
    const base = Date.now() - cur.last > IDLE_MS ? fresh() : cur;
    const next = {
      start: base.start, last: Date.now(), acc: base.acc + (kind === "acc" ? 1 : 0), wrn: base.wrn + (kind === "wrn" ? 1 : 0),
      skp: base.skp + (kind === "skp" ? 1 : 0), seconds: base.seconds + seconds,
      recent: item ? [item, ...base.recent].slice(0, 3) : base.recent,
    };
    localStorage.setItem(KEY, JSON.stringify(next));
    set(next);
  },
}));

export const fmtClock = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? String(h) + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")) + ":" + String(s).padStart(2, "0");
};
