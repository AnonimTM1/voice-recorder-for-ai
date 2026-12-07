import { create } from "zustand";
import { api, type LongChapter, type LongDetail } from "./api";
import { onEvent } from "./live";
import { useUI } from "../store";

interface Store {
  source: { id: number; filename: string; pages: number; kind: string } | null;
  chapters: LongChapter[];
  loaded: boolean;
  selected: number | null;
  detail: LongDetail | null;
  select: (id: number | null) => void;
  fetch: () => Promise<void>;
  fetchDetail: () => Promise<void>;
}

export const useLong = create<Store>((set, get) => ({
  source: null, chapters: [], loaded: false, selected: null, detail: null,
  select: (id) => { set({ selected: id, detail: null }); void get().fetchDetail(); },
  fetch: async () => {
    try {
      const r = await api.get<{ source: Store["source"]; chapters: LongChapter[] }>("/api/long");
      const sel = get().selected;
      const keep = sel != null && r.chapters.some((c) => c.id === sel);
      // ilkinji gezek: ýazylýan ýa-da ilkinji ýazylmadyk bap saýlanýar
      const mine = r.chapters.filter((c) => c.origin !== "import");
      const pick = keep && mine.some((c) => c.id === sel) ? sel : (mine.find((c) => c.status === "recording") ?? mine.find((c) => c.status === "todo") ?? mine[0])?.id ?? null;
      set({ source: r.source, chapters: r.chapters, loaded: true, selected: pick });
      if (pick !== sel || !get().detail) await get().fetchDetail();
    } catch { set({ loaded: true }); }
  },
  fetchDetail: async () => {
    const id = get().selected;
    if (id == null) { set({ detail: null }); return; }
    try { const d = await api.get<LongDetail>(`/api/long/${id}`); if (get().selected === id) set({ detail: d }); } catch { /* */ }
  },
}));

let t: number | undefined;
const refetch = () => { window.clearTimeout(t); t = window.setTimeout(() => { void useLong.getState().fetch(); void useLong.getState().fetchDetail(); }, 120); };
onEvent("long.changed", refetch);
onEvent("project.changed", () => { useLong.setState({ selected: null, detail: null }); refetch(); });

// deňleşdirme gutarandygy barada umumy habar (haýsy ekranda bolsaňyz hem)
onEvent("align.progress", (d: { id: number; state: string; error?: string }) => {
  const name = useLong.getState().chapters.find((c) => c.id === d.id)?.title || "Bap";
  if (d.state === "done") useUI.getState().toast(`${name}: deňleşdirme gutardy`, "good");
  else if (d.state === "error") useUI.getState().toast(`${name}: deňleşdirme şowsuz — ${d.error ?? ""}`, "bad");
});
