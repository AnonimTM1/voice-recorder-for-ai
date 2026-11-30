import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { useEffect } from "react";
import { useUI } from "../store";
import { Icon } from "./Icon";
import { levelColor } from "../lib/fmt";

/* ---------- Kbd ---------- */
export function Kbd({ children, small, style }: { children: ReactNode; small?: boolean; style?: CSSProperties }) {
  return <kbd className={"kbd" + (small ? " sm" : "")} style={style}>{children}</kbd>;
}

/* ---------- Button ---------- */
type Variant = "primary" | "good" | "outline" | "ghost" | "danger" | "warn";
type Size = "sm" | "md" | "lg" | "xl";
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  kbd?: ReactNode;
  kbdStyle?: CSSProperties;
}
export function Button({ variant = "outline", size, kbd, kbdStyle, className = "", children, ...rest }: BtnProps) {
  return (
    <button type="button" {...rest} className={`btn btn-${variant} ${size ? "btn-" + size : ""} ${className}`}>
      {children}
      {kbd ? <Kbd small={size === "sm"} style={kbdStyle}>{kbd}</Kbd> : null}
    </button>
  );
}

/* ---------- Badge ---------- */
export type ClipStatus = "ok" | "warn" | "bad" | "none";
export const STATUS_LABEL: Record<ClipStatus, string> = { ok: "OK", warn: "Duýduryş", bad: "Ret edildi", none: "Tekstsiz" };
export function Badge({ kind, children, small, dot }: { kind: ClipStatus | "rec" | "idle"; children: ReactNode; small?: boolean; dot?: boolean }) {
  return (
    <span className={`badge ${kind} ${small ? "sm" : ""}`}>
      {dot ? <span style={{ width: 6, height: 6, borderRadius: "50%", background: "currentColor" }} /> : null}
      {children}
    </span>
  );
}
export function StatusBadge({ status }: { status: ClipStatus }) {
  return <Badge kind={status} small dot>{STATUS_LABEL[status]}</Badge>;
}

/* ---------- Card ---------- */
export function Card({ children, style, label, pad }: { children: ReactNode; style?: CSSProperties; label?: string; pad?: boolean }) {
  return (
    <section aria-label={label} className={"card" + (pad ? " card-pad" : "")} style={style}>
      {children}
    </section>
  );
}

/* ---------- Switch / Segmented / Stepper ---------- */
export function Switch({ on, onChange, label, large }: { on: boolean; onChange: (v: boolean) => void; label: string; large?: boolean }) {
  return (
    <button type="button" role="switch" aria-label={label} aria-checked={on} className={`switch ${large ? "lg" : ""} ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

export function Segmented<T extends string>({
  options, value, onChange, mono, full, label,
}: { options: { value: T; label: ReactNode; icon?: ReactNode }[]; value: T; onChange: (v: T) => void; mono?: boolean; full?: boolean; label?: string }) {
  return (
    <div className={`seg ${mono ? "mono" : ""} ${full ? "full" : ""}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ value, onDec, onInc, decLabel, incLabel, suffix, width }: { value: ReactNode; onDec: () => void; onInc: () => void; decLabel: string; incLabel: string; suffix?: string; width?: number }) {
  return (
    <div className="stepper" style={width ? { height: 38 } : undefined}>
      <button type="button" aria-label={decLabel} onClick={onDec} style={width ? { width: 38 } : undefined}>−</button>
      <span style={width ? { flex: "none", width } : undefined}>{value}{suffix}</span>
      <button type="button" aria-label={incLabel} onClick={onInc} style={width ? { width: 38 } : undefined}>+</button>
    </div>
  );
}

/* ---------- LevelMeter: -60..0 dBFS, maksat zolagy -18..-6 ---------- */
const SCALE: [number, string, boolean?][] = [[0, "−60"], [33.3, "−40"], [60, "−24"], [70, "−18", true], [80, "−12"], [90, "−6", true]];
export function LevelMeter({
  db, peakDb, large, idle, showScale, zeroLabel = "0", zoneAlpha = 0.22,
}: { db: number; peakDb?: number | null; large?: boolean; idle?: boolean; showScale?: boolean; zeroLabel?: string; zoneAlpha?: number }) {
  const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
  const c = levelColor(db, idle);
  const pk = peakDb == null ? null : Math.min(99.5, ((peakDb + 60) / 60) * 100);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minWidth: 0 }}>
      <div className={"meter" + (large ? " lg" : "")} role="meter" aria-valuemin={-60} aria-valuemax={0} aria-valuenow={Math.round(db)}>
        <div className="zone" style={{ left: "70%", width: "20%", background: `rgba(61,214,140,${zoneAlpha})` }} />
        <div className="zone" style={{ left: "90%", width: "8.3%", background: "rgba(245,192,74,0.14)" }} />
        <div className="zone" style={{ left: "98.3%", right: 0, background: "rgba(255,94,77,0.32)" }} />
        <div className="fill" style={{ width: `${pct}%`, background: c }} />
        {pk != null ? <div className="peak" style={{ left: `${pk}%`, background: peakDb! > -1 ? "var(--rec)" : "var(--text)" }} /> : null}
      </div>
      {showScale ? (
        <div className="scale" style={large ? { fontSize: 11 } : undefined}>
          {SCALE.map(([x, l, g]) => (
            <span key={l} style={{ left: x + "%", transform: x ? "translateX(-50%)" : undefined, color: g ? "var(--good-soft)" : undefined }}>{l}</span>
          ))}
          <span style={{ right: 0 }}>{zeroLabel}</span>
        </div>
      ) : null}
    </div>
  );
}

/* ---------- Waveform (çubuk görnüşi; peaks massiwinden) ---------- */
export interface Bar { h: number; c: string }
export function Waveform({ bars, height, gap = 1, radius = 1, minWidth, style }: { bars: Bar[]; height: number; gap?: number; radius?: number; minWidth?: number; style?: CSSProperties }) {
  return (
    <div aria-hidden="true" style={{ display: "flex", alignItems: "center", gap, height, ...style }}>
      {bars.map((b, i) => (
        <span key={i} style={{ flex: "1 1 0", minWidth, height: b.h, borderRadius: radius, background: b.c }} />
      ))}
    </div>
  );
}

/* ---------- EmptyState ---------- */
export function EmptyState({ icon, title, text, children, hint }: { icon?: ReactNode; title: string; text?: string; children?: ReactNode; hint?: ReactNode }) {
  return (
    <div style={{ flex: 1, minHeight: 560, boxSizing: "border-box", padding: 40, borderRadius: 20, border: "2px dashed var(--border-4)", background: "#121316", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 20, textAlign: "center" }}>
      {icon ? <span style={{ width: 72, height: 72, borderRadius: 20, background: "var(--surface-3)", border: "1px solid var(--border-2)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{icon}</span> : null}
      <h2 style={{ margin: 0, fontSize: 30, fontWeight: 650, letterSpacing: "-0.02em" }}>{title}</h2>
      {text ? <p style={{ margin: 0, maxWidth: 540, fontSize: 15, lineHeight: 1.6, color: "var(--text-4)" }}>{text}</p> : null}
      {children}
      {hint}
    </div>
  );
}

/* ---------- Modal ---------- */
export function ModalHost() {
  const modal = useUI((s) => s.modal);
  const close = useUI((s) => s.closeModal);
  useEffect(() => {
    if (!modal) return;
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [modal, close]);
  if (!modal) return null;
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={modal.title}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 650 }}>{modal.title}</h2>
        <div style={{ fontSize: 14, lineHeight: 1.6, color: "var(--text-3)" }}>{modal.body}</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          {modal.actions ?? <Button variant="primary" onClick={close}>Bolýar</Button>}
        </div>
      </div>
    </div>
  );
}

/* ---------- Toast ---------- */
export function ToastHost() {
  const toasts = useUI((s) => s.toasts);
  const dismiss = useUI((s) => s.dismiss);
  return (
    <div className="toast-wrap" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} role="status">
          <Icon name={t.kind === "good" ? "check" : t.kind === "bad" ? "x" : "warn"} size={16} color={t.kind === "good" ? "var(--good-soft)" : t.kind === "bad" ? "var(--rec-soft)" : "var(--warn)"} style={{ marginTop: 2 }} />
          <span style={{ flex: 1 }}>{t.text}</span>
          <button type="button" aria-label="Ýap" onClick={() => dismiss(t.id)} style={{ border: "none", background: "transparent", color: "var(--muted)" }}>×</button>
        </div>
      ))}
    </div>
  );
}
