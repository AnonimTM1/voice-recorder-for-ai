import { create } from "zustand";
import { api } from "./api";
import { onEvent } from "./live";

export type ClipStatus = "ok" | "warn" | "bad" | "none";
export interface ClipItem {
  id: number; file: string; text: string | null; duration: number; sample_rate: number;
  peak_db: number; rms_db: number; lufs: number | null; clip_samples: number; clip_events: number;
  lead_silence: number; tail_silence: number; noise_db: number | null;
  status: ClipStatus; quality: ClipStatus; override: string | null;
  reasons: { sev: string; text: string; code: string }[]; deleted: boolean; is_new: boolean;
  url: string; mini: number[]; mtime: number; has_orig: boolean;
}
interface Query { q: string; status: "all" | ClipStatus; sort: string; min_dur?: number; max_dur?: number; page: number; page_size: number }
interface Store {
  items: ClipItem[]; total: number; pages: number; counts: Record<string, number>; totalDuration: number;
  query: Query; loading: boolean; error: string | null; lastAdded: { file: string; at: number } | null;
  setQuery: (p: Partial<Query>) => void;
  fetch: () => Promise<void>;
}

let timer: number | undefined;
export const useClips = create<Store>((set, get) => ({
  items: [], total: 0, pages: 1, counts: { all: 0, ok: 0, warn: 0, bad: 0, none: 0 }, totalDuration: 0,
  query: { q: "", status: "all", sort: "new", page: 1, page_size: 50 }, loading: false, error: null, lastAdded: null,
  setQuery: (p) => { set({ query: { ...get().query, page: 1, ...p } }); void get().fetch(); },
  fetch: async () => {
    const { query } = get();
    const qs = new URLSearchParams();
    qs.set("q", query.q); qs.set("status", query.status); qs.set("sort", query.sort);
    qs.set("page", String(query.page)); qs.set("page_size", String(query.page_size));
    if (query.min_dur != null) qs.set("min_dur", String(query.min_dur));
    if (query.max_dur != null) qs.set("max_dur", String(query.max_dur));
    set({ loading: true });
    try {
      const r = await api.get<{ items: ClipItem[]; total: number; pages: number; counts: Record<string, number>; total_duration: number }>("/api/clips?" + qs);
      set({ items: r.items, total: r.total, pages: r.pages, counts: r.counts, totalDuration: r.total_duration, loading: false, error: null });
    } catch (e) { set({ loading: false, error: (e as Error).message }); }
  },
}));

const refetch = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void useClips.getState().fetch(), 150); };
onEvent("clip.changed", (d: ClipItem) => { if (d.is_new) useClips.setState({ lastAdded: { file: d.file, at: Date.now() } }); refetch(); });
onEvent("clip.removed", refetch);
onEvent("clips.scanned", refetch);
onEvent("project.changed", refetch);
