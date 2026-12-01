import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import RegionsPlugin from "wavesurfer.js/dist/plugins/regions.esm.js";

export interface TrimHandle { toggle: () => void; reset: () => void; stop: () => void }
export interface Range { start: number; end: number }

/** Shadow DOM içindäki region tutawaçlaryny tasarymdaky ýaly (ak, ensiz çyzyk + tutawaç) bezeýär. */
const REGION_CSS = `
  [part~="region"] { border: none !important; background: transparent !important; }
  [part~="region-handle"] { width: 3px !important; background: #ECEDEE !important; border: none !important; opacity: 1 !important; overflow: visible; }
  [part~="region-handle"]::after { content: ""; position: absolute; top: 50%; left: -5px; width: 13px; height: 28px; margin-top: -14px; border-radius: 4px; background: #ECEDEE; box-shadow: 0 2px 6px rgba(0,0,0,0.5); }
`;

/** wavesurfer.js (regions): baş/soňky kesgiç tutawaçlary süýşürilýär. */
export const TrimWave = forwardRef<TrimHandle, {
  clipId: number; version: number; duration: number; onRange: (r: Range) => void; onPlaying?: (v: boolean) => void;
}>(function TrimWave({ clipId, version, duration, onRange, onPlaying }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const ws = useRef<WaveSurfer | null>(null);
  const region = useRef<ReturnType<RegionsPlugin["addRegion"]> | null>(null);
  const [range, setRange] = useState<Range>({ start: 0, end: duration });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    setReady(false);
    const regions = RegionsPlugin.create();
    const w = WaveSurfer.create({
      container: box.current, height: 120, waveColor: "#C9CDD2", progressColor: "#C9CDD2", cursorColor: "#FF5E4D", cursorWidth: 2,
      barWidth: 2, barGap: 1, barRadius: 1, normalize: true, interact: true, plugins: [regions],
      url: `/audio/${clipId}?v=${version}`,
    });
    ws.current = w;
    w.on("ready", () => {
      const d = w.getDuration();
      const root = w.getWrapper().getRootNode();
      if (root instanceof ShadowRoot && !root.querySelector("style[data-trim]")) {
        const st = document.createElement("style"); st.dataset.trim = "1"; st.textContent = REGION_CSS; root.appendChild(st);
      }
      const r = regions.addRegion({ start: 0, end: d, drag: false, resize: true, color: "rgba(0,0,0,0)", minLength: 0.2, id: "keep" });
      region.current = r;
      setRange({ start: 0, end: d }); onRange({ start: 0, end: d });
      setReady(true);
    });
    regions.on("region-updated", (r) => { const v = { start: r.start, end: r.end }; setRange(v); onRange(v); });
    w.on("play", () => onPlaying?.(true));
    w.on("pause", () => onPlaying?.(false));
    w.on("finish", () => onPlaying?.(false));
    return () => { w.destroy(); ws.current = null; region.current = null; onPlaying?.(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipId, version]);

  useImperativeHandle(ref, () => ({
    toggle: () => {
      const w = ws.current;
      if (!w) return;
      if (w.isPlaying()) w.pause(); else if (region.current) region.current.play(true); else void w.play();
    },
    stop: () => { ws.current?.pause(); },
    reset: () => {
      const d = ws.current?.getDuration() ?? duration;
      region.current?.setOptions({ start: 0, end: d });
      setRange({ start: 0, end: d }); onRange({ start: 0, end: d });
    },
  }));

  const d = ws.current?.getDuration() || duration || 1;
  return (
    <div style={{ position: "relative", height: 120, borderRadius: "var(--r-lg)", background: "var(--surface-2)", border: "1px solid var(--border)", overflow: "hidden" }}>
      <div ref={box} style={{ position: "absolute", inset: "0 8px" }} />
      {ready ? (
        <>
          <div style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: `calc(8px + (100% - 16px) * ${range.start / d})`, background: "rgba(14,15,17,0.72)", pointerEvents: "none" }} />
          <div style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: `calc(8px + (100% - 16px) * ${(d - range.end) / d})`, background: "rgba(14,15,17,0.72)", pointerEvents: "none" }} />
        </>
      ) : <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "var(--muted)" }}>Ýüklenýär…</span>}
    </div>
  );
});
