import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { onEvent } from "../lib/live";
import { comma, fmtN } from "../lib/fmt";
import { Button, Segmented, Switch } from "./ui";
import { Icon } from "./Icon";

export type ExportKind = "piper" | "stt" | "stats";
const TITLES: Record<ExportKind, string> = { piper: "Piper formaty (TTS)", stt: "STT formaty (wav2vec2)", stats: "Statistika hasabaty" };
const DESC: Record<ExportKind, string> = {
  piper: "exports/piper_<sene>/wavs/*.wav (22,05 kHz, mono, 16 bit, loudness normalize) + metadata.csv (dosya.wav|tekst). Asyl klipler üýtgemeýär.",
  stt: "exports/stt_<sene>/wavs/*.wav (16 kHz, mono, 16 bit) + train.csv / val.csv (path,text).",
  stats: "Jemi wagt, klip sany, uzynlyk paýlanyşy we her Türkmen harpynyň gurşawy (JSON + CSV).",
};
const TK = "abçdeäfghijžklmnňoöprsştuüwyýz".split("");

interface Result {
  dir: string; name: string; count: number; duration: number; sample_rate?: number; train?: number; val?: number; max_peak_db?: number;
  by_status?: Record<string, number>; histogram?: Record<string, number>; char_coverage?: Record<string, number>; missing_letters?: string[];
}
interface Progress { stage: string; pct: number; done: number; total: number; status: string }

export function ExportDialog({ kind, onClose, onToast }: { kind: ExportKind; onClose: () => void; onToast: (t: string, k?: "good" | "warn" | "bad") => void }) {
  const [includeWarn, setIncludeWarn] = useState(false);
  const [val, setVal] = useState(10);
  const [dn, setDn] = useState<"none" | "light" | "medium">("none");
  const [preview, setPreview] = useState<{ selected: number; duration: number; total: number } | null>(null);
  const [job, setJob] = useState<string | null>(null);
  const [prog, setProg] = useState<Progress | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = !!job && !result && !error;

  useEffect(() => { api.get<typeof preview>(`/api/export-preview?include_warn=${includeWarn}`).then(setPreview).catch(() => {}); }, [includeWarn]);
  useEffect(() => {
    const a = onEvent("export.progress", (d: Progress & { id: string }) => setProg(d));
    const b = onEvent("export.done", (d: Result & { id: string }) => setResult(d));
    const c = onEvent("export.error", (d: { error: string }) => setError(d.error));
    return () => { a(); b(); c(); };
  }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape" && !running) onClose(); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [running, onClose]);

  const start = async () => {
    setError(null); setResult(null); setProg({ stage: "Başlaýar", pct: 0, done: 0, total: 0, status: "running" });
    try { const j = await api.post<{ id: string }>("/api/export", { kind, include_warn: includeWarn, val_percent: val, denoise: dn === "none" ? null : dn }); setJob(j.id); }
    catch (e) { setError((e as Error).message); setProg(null); }
  };
  const openDir = async () => { try { await api.post("/api/open-folder", { path: result!.dir }); } catch (e) { onToast((e as Error).message, "bad"); } };
  const hours = (s: number) => (s >= 3600 ? `${comma(s / 3600, 2)} sag` : s >= 60 ? `${comma(s / 60, 1)} min` : `${Math.round(s)} sek`);
  const noData = kind !== "stats" && preview != null && preview.selected === 0;

  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget && !running) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={TITLES[kind]} style={{ maxWidth: 600 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 650 }}>{TITLES[kind]}</h2>
          <button type="button" aria-label="Ýap" className="icon-btn sm" disabled={running} onClick={onClose}><Icon name="x" size={16} stroke={2} /></button>
        </div>

        {!job && !error ? (
          <>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--text-4)" }}>{DESC[kind]}</p>
            {kind !== "stats" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 14 }}>Duýduryşly kliplary hem goş</span><span className="sub">Ret edilen we tekstsiz kliplar hiç haçan goşulmaýar</span></div>
                  <Switch large on={includeWarn} onChange={setIncludeWarn} label="Duýduryşly kliplary hem goş" />
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 14 }}>Gürültüni azalt</span><span className="sub">Diňe eksport nusgasyna; clips/ içindäki klipler üýtgemeýär</span></div>
                  <Segmented label="Gürültüni azalt" value={dn} onChange={setDn} options={[{ value: "none", label: "Ýok" }, { value: "light", label: "Hafif" }, { value: "medium", label: "Orta" }]} />
                </div>
                {kind === "stt" ? (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 14 }}>Val bölegi</span><span className="sub">Hash boýunça kesgitleýji bölünme (hemişe şol bir netije)</span></div>
                    <div className="stepper" style={{ width: 130 }}><button type="button" aria-label="Azalt" onClick={() => setVal(Math.max(5, val - 5))}>−</button><span>{val}%</span><button type="button" aria-label="Köpelt" onClick={() => setVal(Math.min(30, val + 5))}>+</button></div>
                  </div>
                ) : null}
                <div style={{ padding: "12px 14px", borderRadius: "var(--r-lg)", background: "var(--surface-2)", border: "1px solid var(--border)", fontSize: 13, color: "var(--text-3)" }}>
                  {preview ? <>Eksporta girýär: <b className="mono" style={{ color: "var(--text)" }}>{fmtN(preview.selected)}</b> klip · <b className="mono" style={{ color: "var(--text)" }}>{hours(preview.duration)}</b> <span style={{ color: "var(--muted)" }}>({fmtN(preview.total)} klipden)</span></> : "Hasaplanýar…"}
                  {noData ? <div style={{ marginTop: 6, color: "var(--warn)" }}>Eksport üçin tekstli OK klip ýok.</div> : null}
                </div>
              </div>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <Button variant="outline" onClick={onClose}>Ýatyr</Button>
              <Button variant="primary" disabled={noData} onClick={() => void start()}>Eksport et</Button>
            </div>
          </>
        ) : null}

        {running && prog ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
              <span style={{ fontSize: 14 }}>{prog.stage}</span>
              <span className="mono" style={{ fontSize: 13, color: "var(--text-4)" }}>{prog.total ? `${prog.done} / ${prog.total} · ` : ""}{Math.round(prog.pct)}%</span>
            </div>
            <div role="progressbar" aria-valuenow={Math.round(prog.pct)} aria-valuemin={0} aria-valuemax={100} style={{ height: 10, borderRadius: 5, background: "var(--border)", overflow: "hidden" }}>
              <div style={{ width: prog.pct + "%", height: "100%", borderRadius: 5, background: "var(--text)", transition: "width .2s linear" }} />
            </div>
          </div>
        ) : null}

        {error ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div role="alert" style={{ padding: "12px 14px", borderRadius: "var(--r-lg)", background: "var(--bad-bg)", border: "1px solid var(--bad-bd)", color: "var(--rec-soft)", fontSize: 13 }}>{error}</div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}><Button variant="outline" onClick={onClose}>Ýap</Button></div>
          </div>
        ) : null}

        {result ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--good-soft)", fontSize: 14, fontWeight: 600 }}><Icon name="check" size={16} stroke={2.4} />Eksport tamamlandy</div>
            <div className="mono" style={{ padding: "10px 12px", borderRadius: "var(--r-lg)", background: "var(--surface-2)", border: "1px solid var(--border)", fontSize: 12, color: "var(--text-2)", wordBreak: "break-all" }}>{result.dir}</div>
            <div className="grid-metrics">
              <div><span style={{ fontSize: 11, color: "var(--muted)" }}>Klip</span><span className="mono" style={{ fontSize: 14 }}>{fmtN(result.count)}</span></div>
              <div><span style={{ fontSize: 11, color: "var(--muted)" }}>Jemi wagt</span><span className="mono" style={{ fontSize: 14 }}>{hours(result.duration)}</span></div>
              {result.train != null ? <div><span style={{ fontSize: 11, color: "var(--muted)" }}>train / val</span><span className="mono" style={{ fontSize: 14 }}>{result.train} / {result.val}</span></div> : null}
              {result.max_peak_db != null ? <div><span style={{ fontSize: 11, color: "var(--muted)" }}>Iň ýokary peak</span><span className="mono" style={{ fontSize: 14 }}>{comma(result.max_peak_db, 1).replace("-", "−")} dB</span></div> : null}
              {result.sample_rate ? <div><span style={{ fontSize: 11, color: "var(--muted)" }}>Nusga ýygylygy</span><span className="mono" style={{ fontSize: 14 }}>{String(result.sample_rate / 1000).replace(".", ",")} kHz</span></div> : null}
            </div>
            {result.char_coverage ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="sub">Harp gurşawy {result.missing_letters?.length ? `· ýok: ${result.missing_letters.join(" ")}` : "· ähli harplar bar"}</span>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(10, minmax(0, 1fr))", gap: 4 }}>
                  {TK.map((ch) => {
                    const n = result.char_coverage![ch] ?? 0;
                    return <div key={ch} title={`${ch}: ${n}`} style={{ padding: "4px 0", borderRadius: 6, textAlign: "center", background: n === 0 ? "var(--bad-bg)" : n < 20 ? "var(--warn-bg)" : "var(--surface-2)", border: `1px solid ${n === 0 ? "var(--bad-bd)" : n < 20 ? "var(--warn-bd)" : "var(--border)"}` }}><div style={{ fontSize: 14, fontWeight: 600 }}>{ch}</div><div className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>{n}</div></div>;
                  })}
                </div>
              </div>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <Button variant="outline" onClick={() => void openDir()}>Papkany aç</Button>
              <Button variant="primary" onClick={onClose}>Bolýar</Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
