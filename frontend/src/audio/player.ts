import { create } from "zustand";

/** Bir wagtda bir klip oýnaýan ýönekeý pleýer (/audio/{id}, Range bilen). */
let el: HTMLAudioElement | null = null;
export const usePlayer = create<{ playingId: number | null; play: (id: number) => void; stop: () => void }>((set, get) => ({
  playingId: null,
  play: (id) => {
    if (get().playingId === id) { get().stop(); return; }
    get().stop();
    el = new Audio(`/audio/${id}?t=${Date.now()}`);
    el.onended = () => set({ playingId: null });
    el.onerror = () => set({ playingId: null });
    void el.play().catch(() => set({ playingId: null }));
    set({ playingId: id });
  },
  stop: () => { el?.pause(); el = null; set({ playingId: null }); },
}));
