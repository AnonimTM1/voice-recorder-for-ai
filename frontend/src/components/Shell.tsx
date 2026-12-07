import { useEffect, useState, type ReactNode } from "react";
import { ROUTES, TITLES, useUI, type Route } from "../store";
import { useLevel, useMic } from "../audio/mic";
import { khz } from "../lib/fmt";
import { useClips } from "../lib/clipsStore";
import { useLong } from "../lib/longStore";
import { useSettings } from "../audio/mic";
import { useProject } from "../lib/live";
import { fmtClock, useSession } from "../lib/session";
import { Icon, type IconName } from "./Icon";

export function useTick(ms: number, active = true) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setT((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms, active]);
  return t;
}

const NAV: { title: string; items: { r: Route; label: string; icon: IconName; right?: ReactNode }[] }[] = [
  { title: "Ýazmak", items: [
    { r: "panel", label: "Panel", icon: "dash" },
    { r: "sozlem", label: "Sözlem ýazgysy", icon: "mic" },
    { r: "uzyn", label: "Uzyn okamak", icon: "book" },
  ] },
  { title: "Maglumat", items: [
    { r: "kitap", label: "Sesli kitap", icon: "book" },
    { r: "toplum", label: "Maglumat toplumy", icon: "db", right: <span className="nav-count">1 732</span> },
    { r: "denles", label: "Deňleşdirme", icon: "align" },
  ] },
  { title: "Enjam", items: [
    { r: "mikrofon", label: "Mikrofon", icon: "sliders" },
    { r: "sazlama", label: "Sazlamalar", icon: "gear" },
  ] },
];

export function Nav() {
  const clipCount = useClips((s) => s.counts.all);
  const fmt = useSettings((x) => x.s);
  const lowCount = useLong((s) => s.chapters.reduce((a, c) => a + (c.low ?? 0), 0));
  const route = useUI((s) => s.route);
  const go = useUI((s) => s.go);
  return (
    <nav className="nav" aria-label="Esasy nawigasiýa">
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 8px" }}>
        <div style={{ boxSizing: "content-box", width: 34, height: 34, borderRadius: 9, background: "var(--surface-4)", border: "1px solid #2c3035", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
          <Icon name="wave" size={18} stroke={2} color="var(--text)" />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
          <span style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>Ses Ýazgy</span>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>Türkmen ses studiýasy</span>
        </div>
      </div>
      {NAV.map((g) => (
        <div className="nav-group" key={g.title}>
          <span className="nav-title">{g.title}</span>
          {g.items.map((it) => (
            <button key={it.r} type="button" className={"nav-link" + (route === it.r ? " on" : "")} aria-current={route === it.r ? "page" : undefined} onClick={() => go(it.r)}>
              <Icon name={it.icon} size={18} />
              <span style={{ flex: 1 }}>{it.label}</span>
              {it.r === "toplum" ? <span className="nav-count">{String(clipCount).replace(/\B(?=(\d{3})+(?!\d))/g, " ")}</span> : it.r === "denles" ? (lowCount > 0 ? <span className="nav-badge">{lowCount}</span> : null) : it.right}
            </button>
          ))}
        </div>
      ))}
      <div className="nav-foot">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>Ýazgy formaty</span>
          <span className="mono" style={{ fontSize: 12, color: "var(--text-2)" }}>WAV · {khz(fmt?.sample_rate ?? 44100)} kHz · {fmt?.bit_depth === "32f" ? "32 bit float" : `${fmt?.bit_depth ?? "16"} bit`} · {(fmt?.channels ?? 1) === 1 ? "mono" : "stereo"}</span>
        </div>
        <div style={{ height: 1, background: "var(--border)" }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>Eksport</span>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12 }}><span style={{ color: "var(--text-3)" }}>Piper (TTS)</span><span className="mono" style={{ color: "var(--text-2)" }}>22,05 kHz</span></div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12 }}><span style={{ color: "var(--text-3)" }}>wav2vec2 (STT)</span><span className="mono" style={{ color: "var(--text-2)" }}>16 kHz</span></div>
        </div>
      </div>
    </nav>
  );
}

export function TopBar({ title, micOn: micOverride, total, session }: { title?: string; micOn?: boolean; total?: string; session?: string }) {
  const route = useUI((s) => s.route);
  const go = useUI((s) => s.go);
  const mic = useMic();
  const lvl = useLevel();
  const projectName = useProject((p) => p.project?.name);
  const totalSec = useClips((c) => c.totalDuration);
  const sStart = useSession((x) => x.start);
  const tick1 = useTick(1000);
  void tick1;
  const totalTxt = total ?? (totalSec < 60 ? `${Math.round(totalSec)} sek` : totalSec < 3600 ? `${Math.round(totalSec / 60)} min` : `${Math.floor(totalSec / 3600)} sag ${Math.round((totalSec % 3600) / 60)} min`);
  const sessTxt = session ?? fmtClock(Date.now() - sStart);
  // micOn berilmese hakyky mikrofon ýagdaýy görkezilýär (dizaýn ýagdaýlary üçin mock mümkin)
  const real = micOverride === undefined;
  const micOn = real ? mic.status === "live" : micOverride;
  const t = useTick(160, !real && micOn);
  const bars = [0, 1, 2, 3, 4, 5].map((i) => {
    let v: number;
    if (real) {
      const base = Math.max(0, (lvl.rmsDb + 60) / 60);
      v = Math.min(1, base * (0.7 + 0.3 * Math.abs(Math.sin(performance.now() / 90 + i * 1.7))) * 1.25);
    } else v = Math.abs(Math.sin(t * 0.55 + i * 0.9)) * (0.55 + 0.45 * Math.abs(Math.sin(t * 0.21)));
    const h = Math.max(2, Math.round(3 + v * 13));
    return { h, c: h > 13 ? "var(--warn)" : "var(--good)" };
  });
  const micName = real ? mic.label || "Mikrofon" : "DJI Mic Mini 2";
  const micRate = real ? (mic.rate ? khz(mic.rate) : "") : "44,1";
  return (
    <header className="topbar">
      <div style={{ display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600, letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>{title ?? TITLES[route]}</h1>
        <span aria-hidden="true" style={{ width: 1, height: 20, background: "var(--border-2)" }} />
        <button type="button" onClick={() => go("toplum", { bos: "1" })} style={{ display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 12px", borderRadius: 8, border: "1px solid var(--border-2)", background: "var(--surface)", color: "var(--text)", fontSize: 13, fontWeight: 500 }}>
          <span style={{ color: "var(--muted)" }}>Taslama</span><span>{projectName ?? "—"}</span>
          <Icon name="chevDown" size={14} stroke={2} color="var(--muted)" />
        </button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        {micOn ? (
          <div className="mic-pill">
            <span className="dot" style={{ width: 8, height: 8, background: "var(--good)" }} />
            <span style={{ fontSize: 13, fontWeight: 500, maxWidth: 220, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{micName}</span>
            <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{micRate} kHz</span>
            <div aria-label="Giriş derejesi" style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 16 }}>
              {bars.map((b, i) => <span key={i} style={{ width: 3, height: b.h, borderRadius: 1, background: b.c }} />)}
            </div>
          </div>
        ) : (
          <div className="mic-pill off">
            <span className="dot" style={{ background: "var(--rec)" }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--rec-soft)" }}>Mikrofon birikdirilmedik</span>
            <div aria-hidden="true" style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 16 }}>
              {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} style={{ width: 3, height: 2, background: "var(--muted-4)" }} />)}
            </div>
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 1, padding: "0 4px 0 8px" }}>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>Jemi ýazgy</span>
          <span className="mono" style={{ fontSize: 13, fontWeight: 500 }}>{totalTxt}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 1, paddingLeft: 12, borderLeft: "1px solid var(--border-2)" }}>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>Seans</span>
          <span className="mono" style={{ fontSize: 13, fontWeight: 500 }}>{sessTxt}</span>
        </div>
      </div>
    </header>
  );
}

/** Her ekranyň daşky gabygy: gapdal menýu + (üst zolak + mazmun). */
export function Shell({
  children, title, micOn, total, session, dimNav = 1, dimTop = 1,
}: { children: ReactNode; title?: string; micOn?: boolean; total?: string; session?: string; dimNav?: number; dimTop?: number }) {
  return (
    <div className="shell">
      <div className="shell-nav" style={{ opacity: dimNav }}><Nav /></div>
      <div className="shell-body">
        <div className="fade" style={{ opacity: dimTop }}><TopBar title={title} micOn={micOn} total={total} session={session} /></div>
        {children}
      </div>
    </div>
  );
}

export { ROUTES };

/* ---------- Dizaýn ýagdaýlaryny çalyşmak üçin kiçi zolak ---------- */
const VARIANTS: Partial<Record<Route, { key: string; label: string; options: [string, string][] }[]>> = {
  panel: [{ key: "bos", label: "Panel", options: [["", "Dolu"], ["1", "Boş"]] }],
  toplum: [{ key: "bos", label: "Toplum", options: [["", "Dolu"], ["1", "Papka ýok"]] }],
  denles: [{ key: "durum", label: "Ýagdaý", options: [["", "Taýýar"], ["isleyar", "Işlenýär"]] }],
};

export function DevBar() {
  const route = useUI((s) => s.route);
  const variant = useUI((s) => s.variant);
  const setVariant = useUI((s) => s.setVariant);
  const defs = VARIANTS[route];
  if (!defs) return null;
  return (
    <div className="devbar" aria-label="Dizaýn ýagdaýlary">
      {defs.map((d) => (
        <span key={d.key} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
          <b>{d.label}</b>
          {d.options.map(([v, l]) => (
            <button key={v} type="button" className={(variant[d.key] ?? "") === v ? "on" : ""} onClick={() => setVariant(d.key, v || null)}>{l}</button>
          ))}
        </span>
      ))}
    </div>
  );
}
